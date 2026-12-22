import { LIVE_INPUT_RATE, LIVE_OUTPUT_RATE } from "./live";
import { MicSignal, levelAt, levelTrack, replySamples } from "./live-pcm";

export type LiveAudioCallbacks = {
  microphone: (pcm: Uint8Array, rate: number) => void;
  level: (rms: number) => void;
  speaking: (playing: boolean) => void;
  issue: (message: string) => void;
};

export type LiveAudio = {
  start: () => Promise<void>;
  mute: (muted: boolean) => void;
  play: (pcm: Uint8Array) => void;
  /** Web phát ngay từng gói; native gom đoạn rồi phát khi nhận đủ. */
  flush?: () => void;
  interrupt?: () => void;
  /** Âm lượng câu trả lời tại thời điểm đang phát. */
  outputLevel?: () => number;
  close: () => void;
};

const MIC_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

// Gom mẫu micro thành khung PCM 16 kHz mono, 40 ms mỗi gói (1280 byte).
const processorSource = `
class TtsLiveMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = 0;
    this.total = 0;
    this.count = 0;
    this.offset = 0;
    this.frame = new ArrayBuffer(1280);
    this.view = new DataView(this.frame);
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    for (const sample of input) {
      this.total += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const value = Math.max(-1, Math.min(1, this.total / this.count));
      this.view.setInt16(this.offset, value * (value < 0 ? 32768 : 32767), true);
      this.total = 0;
      this.count = 0;
      this.offset += 2;
      if (this.offset === this.frame.byteLength) {
        this.port.postMessage(this.frame, [this.frame]);
        this.frame = new ArrayBuffer(1280);
        this.view = new DataView(this.frame);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('tts-live-mic', TtsLiveMic);`;

export function createLiveWebAudio(callbacks: LiveAudioCallbacks): LiveAudio {
  if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Để dùng micro trên web, mở ứng dụng bằng localhost hoặc HTTPS.");
  }
  const context = new AudioContext();
  const signal = new MicSignal();
  const sources = new Map<AudioBufferSourceNode, { start: number; levels: Float32Array }>();
  let stream: MediaStream | undefined;
  let input: MediaStreamAudioSourceNode | undefined;
  let worklet: AudioWorkletNode | undefined;
  let closed = false;
  let muted = false;
  let playAt = 0;
  let pendingBytes = 0;

  function interrupt() {
    for (const node of sources.keys()) {
      node.onended = null;
      try { node.stop(); } catch { /* nguồn đã kết thúc */ }
      node.disconnect();
    }
    sources.clear();
    playAt = 0;
    callbacks.speaking(false);
  }

  async function captureMicrophone() {
    const captured = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS }).catch(() => {
      throw new Error("Chưa mở được micro. Cho phép truy cập micro trong trình duyệt rồi thử lại.");
    });
    // Phiên có thể đã đóng do lỗi AudioContext trong lúc chờ quyền micro.
    if (closed) captured.getTracks().forEach((track) => track.stop());
    else stream = captured;
  }

  async function loadProcessor() {
    const script = URL.createObjectURL(new Blob([processorSource], { type: "text/javascript" }));
    try {
      await context.audioWorklet.addModule(script);
    } finally {
      URL.revokeObjectURL(script);
    }
  }

  return {
    async start() {
      if (!context.audioWorklet) throw new Error("Trình duyệt chưa hỗ trợ xử lý micro cho Live.");
      await Promise.all([context.resume(), loadProcessor(), captureMicrophone()]);
      if (closed || !stream) return;
      for (const track of stream.getAudioTracks()) {
        track.enabled = !muted;
        track.addEventListener("ended", () => {
          if (!closed && !muted) callbacks.issue("Micro đã bị ngắt. Cấp lại quyền micro rồi thử lại.");
        });
      }
      input = context.createMediaStreamSource(stream);
      worklet = new AudioWorkletNode(context, "tts-live-mic", { outputChannelCount: [1] });
      worklet.port.onmessage = (event) => {
        if (closed || muted) return;
        const frame = signal.process(new Uint8Array(event.data as ArrayBuffer), LIVE_INPUT_RATE);
        callbacks.level(frame.rms);
        callbacks.microphone(frame.pcm, LIVE_INPUT_RATE);
      };
      input.connect(worklet);
      // Worklet phát PCM qua port; nối đầu ra im lặng để đồ thị vẫn chạy giữa các câu.
      worklet.connect(context.destination);
    },
    mute(value) {
      muted = value;
      stream?.getAudioTracks().forEach((track) => {
        track.enabled = !value;
      });
      if (value) callbacks.level(0);
    },
    play(pcm) {
      if (closed || pcm.length < 2) return;
      // Giới hạn tổng đệm trả lời để không giữ âm thanh vô hạn nếu gói về quá nhanh.
      pendingBytes += pcm.length;
      if (pendingBytes > LIVE_OUTPUT_RATE * 2 * 180) {
        pendingBytes = 0;
        callbacks.issue("Bản trả lời quá dài nên đã bỏ phần âm thanh dư.");
        return;
      }
      const frame = replySamples(pcm, LIVE_OUTPUT_RATE);
      if (!frame.length) return;
      const buffer = context.createBuffer(1, frame.length, LIVE_OUTPUT_RATE);
      buffer.getChannelData(0).set(frame);
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      node.onended = () => {
        node.disconnect();
        sources.delete(node);
        if (!sources.size) {
          playAt = 0;
          pendingBytes = 0;
          callbacks.speaking(false);
        }
      };
      const start = Math.max(playAt, context.currentTime + 0.03);
      sources.set(node, { start, levels: levelTrack(frame.length, (index) => frame[index]) });
      node.start(start);
      playAt = start + buffer.duration;
      callbacks.speaking(true);
    },
    interrupt,
    outputLevel() {
      const now = context.currentTime;
      let level = 0;
      for (const { start, levels } of sources.values()) level = Math.max(level, levelAt(levels, now - start));
      return level;
    },
    close() {
      if (closed) return;
      closed = true;
      interrupt();
      if (worklet) {
        worklet.port.onmessage = null;
        worklet.port.close();
        worklet.disconnect();
      }
      input?.disconnect();
      stream?.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
    },
  };
}
