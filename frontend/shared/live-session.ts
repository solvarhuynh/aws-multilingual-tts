import {
  finalizeLiveTurn, liveEndMessage, liveLanguageSwap, liveStartMessage, parseLiveEvent, upsertLiveTurn,
  type LiveEvent, type LivePreferences, type LiveSpeech, type LiveTurn,
} from "./live";
import { decodeBase64, encodeBase64 } from "./live-pcm";
import type { LiveAudio, LiveAudioCallbacks } from "./live-web-audio";

export type LivePhase = "idle" | "connecting" | "live";

export type LiveSessionState = {
  phase: LivePhase;
  turns: LiveTurn[];
  muted: boolean;
  speaking: boolean;
  remaining: number | null;
  error: string;
  notice: string;
  ended: string;
};

export type LiveSessionCallbacks = LiveAudioCallbacks;

export type LiveSessionOptions = {
  preferences: LivePreferences;
  /** URL WebSocket mới; gọi lại mỗi lần mở/nối lại để lấy token hiện tại. */
  endpoint: () => string;
  accessCode?: () => string;
  createAudio: (callbacks: LiveSessionCallbacks) => LiveAudio;
  turns?: LiveTurn[];
  onChange: (patch: Partial<LiveSessionState>) => void;
  onTargetLanguage?: (targetLang: string) => void;
  onSpeech?: (speech: LiveSpeech) => void;
  onLevel?: (level: number) => void;
  WebSocketImpl?: typeof WebSocket;
};

const MAX_RECONNECTS = 2;

/**
 * Điều khiển một phiên Live: mở WebSocket tới backend local, chuyển PCM và sự kiện,
 * tự nối lại khi Gemini yêu cầu làm mới phiên, và luôn dọn micro/âm thanh khi đóng.
 */
export class LiveSession {
  private ws: WebSocket | null = null;
  private audio: LiveAudio | null = null;
  private phase: LivePhase = "idle";
  private ready = false;
  private prefs: LivePreferences;
  private turns: LiveTurn[];
  private muted = false;
  private closing = false;
  private reconnecting = false;
  private attempts = 0;
  private session = 0;
  private disposed = false;
  private playbackActive = false;

  constructor(private readonly options: LiveSessionOptions) {
    this.prefs = options.preferences;
    this.turns = options.turns ?? [];
  }

  get active() {
    return this.phase !== "idle";
  }

  updatePreferences(preferences: LivePreferences) {
    this.prefs = preferences;
  }

  start() {
    if (this.disposed) return;
    this.attempts = 0;
    this.reconnecting = false;
    this.muted = false;
    this.turns = [];
    this.options.onChange({ turns: [], remaining: null, muted: false, error: "", notice: "", ended: "" });
    void this.open();
  }

  stop(message = "Đã kết thúc phiên Live.") {
    this.closing = true;
    const ws = this.ws;
    if (ws?.readyState === 1) {
      try { ws.send(JSON.stringify({ type: "finish" })); } catch { /* kết nối đã đóng */ }
    }
    this.teardown();
    this.setPhase("idle");
    this.options.onChange({ ended: message });
  }

  /** Âm lượng giọng trả lời đang phát, đọc theo từng khung hình. */
  outputLevel() {
    return this.audio?.outputLevel?.() ?? 0;
  }

  toggleMute() {
    if (this.phase === "idle") return;
    this.muted = !this.muted;
    this.audio?.mute(this.muted);
    if (this.muted) this.options.onLevel?.(0);
    this.options.onChange({ muted: this.muted });
  }

  setPlaybackActive(playing: boolean) {
    this.playbackActive = playing;
    if (!playing || !this.active) return;
    if (!this.muted) this.toggleMute();
    this.audio?.interrupt?.();
  }

  /** Đổi ngôn ngữ đích giữa phiên: giữ nguyên ngữ cảnh hội thoại. */
  updateTargetLanguage(code: string) {
    if (this.prefs.mode !== "interpret") return;
    const next = liveLanguageSwap(this.prefs, "target", code);
    if (next === this.prefs) return;
    this.prefs = next;
    if (this.phase !== "idle") {
      this.send({ type: "update", targetLang: next.targetLang });
    }
  }

  dispose() {
    this.disposed = true;
    this.closing = true;
    this.session += 1;
    this.teardown();
    this.phase = "idle";
  }

  private setPhase(phase: LivePhase) {
    this.phase = phase;
    this.options.onChange({ phase });
  }

  private send(payload: unknown) {
    const ws = this.ws;
    if (ws?.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private teardown() {
    this.ready = false;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      if (ws.readyState === 0 || ws.readyState === 1) {
        try { ws.close(); } catch { /* kết nối đã đóng */ }
      }
    }
    this.audio?.close();
    this.audio = null;
    this.options.onChange({ speaking: false });
  }

  private fail(message: string) {
    this.closing = true;
    this.teardown();
    this.setPhase("idle");
    this.options.onChange({ error: message });
  }

  private async open() {
    const session = ++this.session;
    let url: string;
    try {
      url = this.options.endpoint();
    } catch {
      this.fail("Chưa cấu hình địa chỉ máy chủ để mở Live.");
      return;
    }
    this.closing = false;
    this.setPhase("connecting");
    this.options.onChange({ error: "", notice: "", ended: "" });

    let audio: LiveAudio;
    try {
      audio = this.options.createAudio({
        microphone: (pcm, rate) => {
          if (session !== this.session || this.muted || !this.ready || this.phase !== "live") return;
          this.send({ type: "audio", data: encodeBase64(pcm), rate });
        },
        level: (rms) => this.options.onLevel?.(rms),
        speaking: (playing) => {
          if (this.phase !== "idle") this.options.onChange({ speaking: playing });
        },
        issue: (message) => this.options.onChange({ notice: message }),
      });
    } catch (error) {
      this.fail(error instanceof Error ? error.message : "Không mở được âm thanh.");
      return;
    }
    this.audio = audio;
    if (this.muted) audio.mute(true);

    const Socket = this.options.WebSocketImpl ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new Socket(url);
    } catch {
      this.fail("Không tạo được kết nối Live tới máy chủ.");
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (session !== this.session) return;
      const history = this.reconnecting ? this.turns : [];
      ws.send(liveStartMessage(this.prefs, history, this.options.accessCode?.()));
    };
    ws.onmessage = (message: MessageEvent) => {
      if (session !== this.session || typeof message.data !== "string") return;
      const event = parseLiveEvent(message.data);
      if (!event) return;
      if ("turnId" in event && event.turnId) event.turnId = `${session}/${event.turnId}`;
      this.handleEvent(event);
    };
    ws.onerror = () => {
      if (session !== this.session || this.closing) return;
      if (this.phase === "connecting") {
        this.fail("Không kết nối được tới máy chủ Live. Hãy kiểm tra kết nối rồi thử lại.");
      }
    };
    ws.onclose = () => {
      if (session !== this.session || this.closing) return;
      if (this.phase !== "idle") this.fail("Phiên Live đã mất kết nối. Nhấn để thử lại.");
    };
    try {
      await audio.start();
    } catch (error) {
      if (session === this.session && this.phase !== "idle") {
        this.fail(error instanceof Error ? error.message : "Chưa mở được micro.");
      }
    }
  }

  private handleEvent(event: LiveEvent) {
    switch (event.type) {
      case "ready":
        this.ready = true;
        this.setPhase("live");
        this.reconnecting = false;
        this.options.onChange({ remaining: event.remainingSeconds, error: "", notice: "", ended: "" });
        break;
      case "audio": {
        const pcm = decodeBase64(event.data);
        if (pcm && !this.playbackActive) this.audio?.play(pcm);
        break;
      }
      case "audio_end":
        this.audio?.flush?.();
        break;
      case "transcript":
        this.turns = upsertLiveTurn(this.turns, event);
        this.options.onChange({ turns: this.turns });
        break;
      case "interrupted":
        this.audio?.interrupt?.();
        if (event.turnId) this.turns = finalizeLiveTurn(this.turns, event.turnId);
        this.options.onChange({ turns: this.turns, speaking: false });
        break;
      case "turn_end":
        this.turns = finalizeLiveTurn(this.turns, event.turnId);
        this.options.onChange({ turns: this.turns });
        break;
      case "config":
        this.prefs = { ...this.prefs, targetLang: event.targetLang };
        this.options.onTargetLanguage?.(event.targetLang);
        break;
      case "speech":
        this.options.onSpeech?.(event);
        break;
      case "notice":
        this.options.onChange({ notice: event.message });
        break;
      case "ended":
        this.handleEnded(event.reason);
        break;
      case "error":
        // Relay cũ kiểm tra cặp ngôn ngữ ngay cả khi trợ lý chỉ gửi lang.
        if (!this.ready && this.prefs.mode === "assistant" && event.code === "LIVE_BAD_REQUEST" &&
            event.message === "Ngôn ngữ nguồn hoặc ngôn ngữ đích chưa được hỗ trợ.") {
          this.fail("Máy chủ Live đang chạy bản cũ. Khởi động lại npm run dev rồi mở lại Trợ lý TTS.");
        } else {
          this.fail(event.message);
        }
        break;
      default:
        break;
    }
  }

  private handleEnded(reason: string) {
    if (this.closing) {
      this.closing = false;
      return;
    }
    if (reason === "provider_restart" && this.attempts < MAX_RECONNECTS) {
      this.attempts += 1;
      this.reconnecting = true;
      const phase = this.phase;
      this.teardown();
      if (phase !== "idle") void this.open();
      return;
    }
    this.teardown();
    this.setPhase("idle");
    this.options.onChange({ ended: liveEndMessage(reason) });
  }
}
