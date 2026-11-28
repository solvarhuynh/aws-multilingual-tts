import { inspectReferenceWav, VOICE_RECORDING_SECONDS, VOICE_SAMPLE_RATE } from '../../../shared/voice-clone';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SECONDS = 60;

function writeAscii(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
}

function fileDuration(file: File) {
  return new Promise<number | null>((resolve) => {
    const url = URL.createObjectURL(file), player = new Audio();
    const finish = (duration?: number) => {
      window.clearTimeout(timer); player.onloadedmetadata = null; player.onerror = null;
      player.removeAttribute('src'); player.load(); URL.revokeObjectURL(url);
      resolve(duration ?? null);
    };
    const timer = window.setTimeout(() => finish(), 10_000);
    player.preload = 'metadata';
    player.onloadedmetadata = () => finish(Number.isFinite(player.duration) ? player.duration : undefined);
    player.onerror = () => finish();
    player.src = url;
    player.load();
  });
}

function encodeMonoWav(audio: AudioBuffer, maxSeconds: number) {
  const count = Math.min(audio.length, maxSeconds * VOICE_SAMPLE_RATE);
  const bytes = new Uint8Array(44 + count * 2);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, VOICE_SAMPLE_RATE, true); view.setUint32(28, VOICE_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); writeAscii(view, 36, 'data');
  view.setUint32(40, count * 2, true);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
  for (let index = 0; index < count; index++) {
    const value = channels.reduce((sum, channel) => sum + channel[index], 0) / channels.length;
    view.setInt16(44 + index * 2, Math.round(Math.max(-1, Math.min(1, value)) * (value < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}

async function decodeVoiceAudio(blob: Blob, maxSeconds: number) {
  const Context = window.OfflineAudioContext;
  if (!Context) throw new Error('Trình duyệt này chưa hỗ trợ đọc âm thanh.');
  const context = new Context(1, 1, VOICE_SAMPLE_RATE);
  let audio: AudioBuffer;
  try { audio = await context.decodeAudioData(await blob.arrayBuffer()); }
  catch { throw new Error('Không đọc được mẫu âm thanh.'); }
  if (audio.duration > MAX_SECONDS)
    throw new Error('Tệp âm thanh vượt quá thời lượng tối đa 60 giây.');
  const wav = encodeMonoWav(audio, maxSeconds);
  inspectReferenceWav(wav);
  return wav;
}

export async function prepareVoiceSample(file: File) {
  if (file.size > MAX_BYTES) throw new Error('Tệp âm thanh tối đa 10 MiB.');
  if (!/\.(mp3|wav)$/i.test(file.name)) throw new Error('Chọn tệp MP3 hoặc WAV.');
  const duration = await fileDuration(file);
  if (duration !== null && duration < 3) throw new Error('Tệp âm thanh cần dài ít nhất 3 giây.');
  if (duration !== null && duration > MAX_SECONDS) throw new Error('Tệp âm thanh vượt quá thời lượng tối đa 60 giây.');
  return decodeVoiceAudio(file, MAX_SECONDS);
}

export function canRecordVoice() {
  return !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

export async function recordVoiceSample(signal: AbortSignal, onStart: (stop: () => void) => void) {
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false }); }
  catch (reason) {
    if (reason instanceof DOMException && reason.name === 'NotAllowedError')
      throw new Error('Cho phép dùng micro trong trình duyệt rồi thử lại.');
    throw new Error('Không mở được micro. Hãy kiểm tra kết nối và quyền truy cập.');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  let recording: Blob;
  try {
    signal.throwIfAborted();
    recording = await new Promise<Blob>((resolve, reject) => {
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => reject(new Error('Không thu được âm thanh. Hãy thử lại.'));
      recorder.onstop = () => {
        if (chunks.length) resolve(new Blob(chunks, { type: recorder.mimeType }));
        else reject(new Error('Mẫu giọng cần dài ít nhất 3 giây.'));
      };
      const stop = () => { if (recorder.state === 'recording') recorder.stop(); };
      abort = () => { stop(); reject(signal.reason); };
      signal.addEventListener('abort', abort, { once: true });
      recorder.start();
      timer = setTimeout(stop, VOICE_RECORDING_SECONDS * 1000);
      onStart(stop);
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener('abort', abort);
    stream.getTracks().forEach(track => track.stop());
  }
  signal.throwIfAborted();
  return decodeVoiceAudio(recording, VOICE_RECORDING_SECONDS);
}
