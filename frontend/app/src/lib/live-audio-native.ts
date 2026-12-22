import { AudioModule, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';

import { File, Paths } from 'expo-file-system';
import { LIVE_INPUT_RATE, LIVE_OUTPUT_RATE } from '../../../shared/live';
import { MicSignal, levelAt, levelTrack, pcmLevel, pcmToWav } from '../../../shared/live-pcm';
import type { LiveAudio, LiveAudioCallbacks } from '../../../shared/live-web-audio';

type NativeStream = {
  addListener: (event: 'audioStreamBuffer', listener: (packet: { data: ArrayBuffer; sampleRate: number; channels: number }) => void) => { remove: () => void };
  start: () => Promise<void>;
  stop: () => void;
  release: () => void;
};
type StreamConstructor = new (options: { sampleRate: number; channels: number; encoding: 'int16' }) => NativeStream;

const MAX_PLAYBACK_SECONDS = 120;
const BYTES_PER_SECOND = LIVE_OUTPUT_RATE * 2;
const PLAYBACK_STALL_MS = 2600;
const WAV_HEADER = 44;

type Clip = { file: File; ready: Promise<void>; bytes: number; levels: Float32Array };
type Playback = {
  clip: Clip;
  player?: ReturnType<typeof createAudioPlayer>;
  listener?: { remove: () => void };
  timer?: ReturnType<typeof setTimeout>;
  retried: boolean;
  position: number;
};

function uniqueName() {
  return `tts-live-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`;
}

export function createLiveNativeAudio(callbacks: LiveAudioCallbacks): LiveAudio {
  // Module native khai báo AudioStream ở kiểu; ép kiểu để ESLint namespace không báo nhầm.
  const Stream = (AudioModule as unknown as { AudioStream?: StreamConstructor }).AudioStream;
  if (!Stream) {
    throw new Error('Bản app này chưa hỗ trợ micro Live. Cập nhật Expo Go hoặc mở bằng web.');
  }
  const stream = new Stream({ sampleRate: LIVE_INPUT_RATE, channels: 1, encoding: 'int16' });
  const signal = new MicSignal();
  let current: Playback | undefined;
  const queue: Clip[] = [];
  let closed = false, muted = false, playing = false, capturing = false, configured = false;
  let playbackMode = false;
  let queuedBytes = 0, bufferedBytes = 0, replyOverflow = false, receivingReply = false;
  let buffer = new Uint8Array(BYTES_PER_SECOND * 4);
  let work: Promise<void> = Promise.resolve();

  function serial(task: () => Promise<void>) {
    work = work.then(task, task).catch(() => {});
    return work;
  }

  // Micro và loa native dùng chung audio session: dừng thu khi đang phát để tránh vòng lặp tiếng.
  const mic = stream.addListener('audioStreamBuffer', (packet) => {
    if (closed || muted || playing || receivingReply || packet.channels !== 1) return;
    const raw = new Uint8Array(packet.data);
    const frameBytes = Math.max(2, Math.round(packet.sampleRate * 0.02) * 2);
    for (let offset = 0; frameBytes > 0 && offset + 1 < raw.length; offset += frameBytes) {
      if (closed || muted || playing || receivingReply) break;
      const end = Math.min(offset + frameBytes, raw.length & ~1);
      if (end - offset < 4) continue;
      const frame = signal.process(raw.subarray(offset, end), packet.sampleRate);
      callbacks.level(frame.rms);
      callbacks.microphone(frame.pcm, packet.sampleRate);
    }
  });

  function removeFile(file: File | undefined) {
    try { file?.delete(); } catch { /* tệp có thể chưa kịp tạo hoặc đã bị xóa */ }
  }

  function releasePlayback(attempt: Playback) {
    clearTimeout(attempt.timer);
    attempt.listener?.remove();
    attempt.listener = undefined;
    if (attempt.player) {
      try { attempt.player.release(); } catch { /* media service có thể đã reset */ }
      attempt.player = undefined;
    }
  }

  function disposeClip(clip: Clip) {
    queuedBytes -= clip.bytes;
    void clip.ready.finally(() => removeFile(clip.file)).catch(() => {});
  }

  function finishClip(attempt: Playback, missedAudio = false) {
    if (current !== attempt) return;
    current = undefined;
    releasePlayback(attempt);
    disposeClip(attempt.clip);
    if (missedAudio) callbacks.issue('Một đoạn âm thanh Live không phát được. Bạn có thể nghe lại câu tiếp theo.');
    playNext();
  }

  function nearClipEnd(attempt: Playback, position: number) {
    return position > 0 && position >= attempt.clip.bytes / BYTES_PER_SECOND - 0.025;
  }

  function watchPlayback(attempt: Playback, player: NonNullable<Playback['player']>) {
    const previous = attempt.position;
    attempt.timer = setTimeout(() => {
      if (current !== attempt || attempt.player !== player) return;
      const position = Math.max(attempt.position, player.currentTime || 0);
      if (nearClipEnd(attempt, position)) { finishClip(attempt); return; }
      if (position > previous + 0.02) {
        attempt.position = position;
        watchPlayback(attempt, player);
        return;
      }
      if (!attempt.retried) {
        attempt.retried = true;
        releasePlayback(attempt);
        void startPlayback(attempt);
      } else {
        finishClip(attempt, true);
      }
    }, PLAYBACK_STALL_MS);
  }

  async function startPlayback(attempt: Playback) {
    let player: Playback['player'];
    try {
      await Promise.all([syncCapture(), attempt.clip.ready]);
      if (current !== attempt || closed) return;
      const opened = (player = attempt.player = createAudioPlayer(attempt.clip.file.uri, {
        keepAudioSessionActive: true, updateInterval: 80,
      }));
      opened.shouldCorrectPitch = true;
      attempt.listener = opened.addListener('playbackStatusUpdate', (status) => {
        if (current !== attempt || attempt.player !== opened) return;
        attempt.position = Math.max(attempt.position, status.currentTime || 0);
        if (status.didJustFinish || (!status.playing && !status.isBuffering && nearClipEnd(attempt, status.currentTime))) {
          finishClip(attempt);
        }
      });
      watchPlayback(attempt, opened);
      if (attempt.position > 0) await opened.seekTo(attempt.position, 0, 0);
      if (current === attempt && attempt.player === opened) opened.play();
    } catch {
      if (attempt.player === player) finishClip(attempt, true);
    }
  }

  function playNext() {
    if (closed || current) return;
    const clip = queue.shift();
    if (!clip) {
      if (receivingReply) return;
      if (playing) {
        playing = false;
        callbacks.speaking(false);
      }
      void syncCapture();
      return;
    }
    const attempt = (current = { clip, retried: false, position: 0 });
    if (!playing) {
      playing = true;
      callbacks.speaking(true);
    }
    void startPlayback(attempt);
  }

  function enqueue(size: number) {
    const chunk = pcmToWav(buffer.subarray(0, size), LIVE_OUTPUT_RATE);
    bufferedBytes = 0;
    const file = new File(Paths.cache, uniqueName());
    const ready = Promise.resolve().then(() => file.write(chunk));
    void ready.catch(() => {});
    queuedBytes += size;
    const samples = new DataView(chunk.buffer, chunk.byteOffset + WAV_HEADER);
    queue.push({ file, ready, bytes: size, levels: levelTrack(samples.byteLength >> 1, index => samples.getInt16(index * 2, true) / 32768) });
    playNext();
  }

  function syncCapture() {
    return serial(async () => {
      if (closed || !configured) return;
      if ((muted || playing) && capturing) {
        stream.stop();
        capturing = false;
      }
      if (playing && !playbackMode) {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldRouteThroughEarpiece: false });
        playbackMode = true;
      } else if (!muted && !playing && !capturing) {
        await stream.start();
        capturing = true;
        playbackMode = false;
      }
    });
  }

  function interrupt() {
    const attempt = current;
    current = undefined;
    if (attempt) {
      releasePlayback(attempt);
      disposeClip(attempt.clip);
    }
    for (const clip of queue.splice(0)) disposeClip(clip);
    bufferedBytes = 0;
    replyOverflow = false;
    receivingReply = false;
    playing = false;
    callbacks.speaking(false);
    if (!closed) void syncCapture();
  }

  return {
    async start() {
      if (closed) return;
      const permission = await requestRecordingPermissionsAsync();
      if (closed) return;
      if (!permission.granted) {
        throw new Error(permission.canAskAgain ? 'Cho phép dùng micro để mở phiên Live.' : 'Bật quyền micro cho ứng dụng trong Cài đặt.');
      }
      configured = true;
      await syncCapture();
    },
    mute(value) {
      muted = value;
      if (value) callbacks.level(0);
      void syncCapture();
    },
    play(pcm) {
      if (closed || pcm.length < 2) return;
      receivingReply = true;
      if (replyOverflow) return;
      const nextSize = bufferedBytes + pcm.length;
      if (queuedBytes + nextSize > BYTES_PER_SECOND * MAX_PLAYBACK_SECONDS) {
        replyOverflow = true;
        callbacks.issue('Bản trả lời quá dài nên đã bỏ phần âm thanh dư.');
        return;
      }
      if (nextSize > buffer.length) {
        const larger = new Uint8Array(Math.max(buffer.length * 2, nextSize));
        larger.set(buffer.subarray(0, bufferedBytes));
        buffer = larger;
      }
      buffer.set(pcm, bufferedBytes);
      bufferedBytes = nextSize;
    },
    flush() {
      if (!receivingReply && !bufferedBytes) return;
      receivingReply = false;
      replyOverflow = false;
      if (bufferedBytes) enqueue(bufferedBytes);
      else playNext();
    },
    interrupt,
    outputLevel() {
      if (!current?.player) return 0;
      try { return levelAt(current.clip.levels, current.player.currentTime || 0); } catch { return 0; }
    },
    close() {
      if (closed) return;
      closed = true;
      interrupt();
      mic.remove();
      void serial(async () => {
        if (capturing) {
          stream.stop();
          capturing = false;
        }
        stream.release();
        if (configured) await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      });
    },
  };
}

export { pcmLevel };
