import { languageNames } from "./languages";

/** Các ngôn ngữ Live hỗ trợ; khớp LIVE_LANGUAGES trong deployment/local/runtime/live.py. */
export const LIVE_LANGUAGE_CODES = [
  "vi-VN", "en-US", "en-GB", "ja-JP", "ko-KR", "zh-CN", "zh-TW", "fr-FR", "de-DE", "es-ES",
  "pt-BR", "it-IT", "ru-RU", "th-TH", "id-ID", "ms-MY", "hi-IN", "ar-SA", "tr-TR", "nl-NL",
  "pl-PL", "uk-UA", "sv-SE", "fil-PH",
] as const;

export const LIVE_LANGUAGES = LIVE_LANGUAGE_CODES.map((code) => ({
  code: code as string,
  label: languageNames[code] ?? code,
}));

/** Giọng có sẵn của Gemini Live; mô tả theo nhãn chính thức. Khớp LIVE_VOICES trong live.py. */
export const LIVE_VOICES: { id: string; tone: string }[] = [
  { id: "Erinome", tone: "Rõ ràng" },
  { id: "Iapetus", tone: "Trong trẻo" },
  { id: "Kore", tone: "Dứt khoát" },
  { id: "Puck", tone: "Vui tươi" },
  { id: "Aoede", tone: "Nhẹ nhàng" },
  { id: "Charon", tone: "Trầm ổn" },
  { id: "Sulafat", tone: "Ấm áp" },
  { id: "Achird", tone: "Thân thiện" },
  { id: "Zephyr", tone: "Tươi sáng" },
  { id: "Fenrir", tone: "Sôi nổi" },
  { id: "Leda", tone: "Trẻ trung" },
  { id: "Orus", tone: "Điềm tĩnh" },
];

export type LiveMode = "interpret" | "assistant";

export const LIVE_ASSISTANT = "Trợ lý TTS";

export const LIVE_MODES: { id: LiveMode; label: string }[] = [
  { id: "interpret", label: "Phiên dịch" },
  { id: "assistant", label: LIVE_ASSISTANT },
];

export const MAX_LIVE_CONTEXT = 600;
export const MAX_LIVE_HISTORY = 12;
export const MAX_LIVE_HISTORY_CHARS = 600;
export const MAX_LIVE_TURNS = 60;
export const LIVE_INPUT_RATE = 16_000;
export const LIVE_OUTPUT_RATE = 24_000;
export const DEFAULT_LIVE_VOICE = "Erinome";

export type LivePreferences = {
  mode: LiveMode;
  assistantLang: string;
  sourceLang: string;
  targetLang: string;
  voice: string;
  context: string;
};

export const DEFAULT_LIVE_PREFERENCES: LivePreferences = {
  mode: "interpret",
  assistantLang: "vi-VN",
  sourceLang: "vi-VN",
  targetLang: "en-US",
  voice: DEFAULT_LIVE_VOICE,
  context: "",
};

function knownLanguage(code: unknown): code is string {
  return typeof code === "string" && (LIVE_LANGUAGE_CODES as readonly string[]).includes(code);
}

export function checkedLivePreferences(value: unknown): LivePreferences {
  const input = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const mode: LiveMode = input.mode === "assistant" ? "assistant" : "interpret";
  const sourceLang = knownLanguage(input.sourceLang) ? input.sourceLang : DEFAULT_LIVE_PREFERENCES.sourceLang;
  const assistantLang = knownLanguage(input.assistantLang) ? input.assistantLang : sourceLang;
  let targetLang = knownLanguage(input.targetLang) ? input.targetLang : DEFAULT_LIVE_PREFERENCES.targetLang;
  if (targetLang === sourceLang) {
    targetLang = sourceLang === "en-US" ? "vi-VN" : "en-US";
  }
  const voice = LIVE_VOICES.some((item) => item.id === input.voice) ? (input.voice as string) : DEFAULT_LIVE_VOICE;
  const context = typeof input.context === "string" ? input.context.replace(/\s+/g, " ").trim().slice(0, MAX_LIVE_CONTEXT) : "";
  return { mode, assistantLang, sourceLang, targetLang, voice, context };
}

/** Đổi một phía ngôn ngữ, tự đảo phía kia nếu trùng để hai ngôn ngữ luôn khác nhau. */
export function liveLanguageSwap(preferences: LivePreferences, side: "source" | "target", code: string): LivePreferences {
  if (!knownLanguage(code)) return preferences;
  if (preferences.mode === "assistant") {
    return side === "source" && code !== preferences.assistantLang ? { ...preferences, assistantLang: code } : preferences;
  }
  if (side === "source") {
    if (code === preferences.sourceLang) return preferences;
    return {
      ...preferences,
      sourceLang: code,
      targetLang: code === preferences.targetLang ? preferences.sourceLang : preferences.targetLang,
    };
  }
  if (code === preferences.targetLang) return preferences;
  return {
    ...preferences,
    targetLang: code,
    sourceLang: code === preferences.sourceLang ? preferences.targetLang : preferences.sourceLang,
  };
}

export function liveLanguageLabel(code: string): string {
  return languageNames[code] ?? code;
}

export function liveVoiceLabel(voice: string): string {
  const found = LIVE_VOICES.find((item) => item.id === voice);
  return found ? `${found.id} · ${found.tone}` : voice;
}

export type LiveTurn = {
  turnId: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
};

export type LiveTranscriptUpdate = {
  turnId: string;
  role: "user" | "assistant";
  text: string;
  final: boolean;
};

/** Cập nhật bản chụp từng phần của lượt nói; trả mảng mới nếu có thay đổi. */
export function upsertLiveTurn(turns: LiveTurn[], update: LiveTranscriptUpdate): LiveTurn[] {
  const text = update.text.trim();
  const index = turns.findIndex((item) => item.turnId === update.turnId && item.role === update.role);
  if (!text) {
    if (!update.final || index < 0) return turns;
    const next = turns.slice();
    next.splice(index, 1);
    return next;
  }
  if (index >= 0) {
    const current = turns[index];
    if (current.text === text && current.final === update.final) return turns;
    return turns.map((item, i) => (i === index ? { ...item, text, final: update.final } : item));
  }
  const next: LiveTurn = { turnId: update.turnId, role: update.role, text, final: update.final };
  if (update.role === "user") {
    const assistant = turns.findIndex((item) => item.turnId === update.turnId && item.role === "assistant");
    if (assistant >= 0) {
      const copy = turns.slice();
      copy.splice(assistant, 0, next);
      return capTurns(copy);
    }
  }
  return capTurns([...turns, next]);
}

function capTurns(turns: LiveTurn[]): LiveTurn[] {
  return turns.length > MAX_LIVE_TURNS ? turns.slice(-MAX_LIVE_TURNS) : turns;
}

export function finalizeLiveTurn(turns: LiveTurn[], turnId: string): LiveTurn[] {
  let changed = false;
  const next = turns.map((item) => {
    if (item.turnId === turnId && !item.final) {
      changed = true;
      return { ...item, final: true };
    }
    return item;
  });
  return changed ? next : turns;
}

/** Chỉ giữ các lượt đã chốt để gửi làm ngữ cảnh khi mở lại phiên. */
export function liveHistoryTurns(turns: LiveTurn[], limit = MAX_LIVE_HISTORY): { role: LiveTurn["role"]; text: string }[] {
  return turns
    .filter((item) => item.final && item.text.trim())
    .slice(-limit)
    .map((item) => ({ role: item.role, text: item.text.trim().slice(0, MAX_LIVE_HISTORY_CHARS) }));
}

export function liveStartMessage(preferences: LivePreferences, turns: LiveTurn[], token?: string): string {
  return JSON.stringify({
    type: "start",
    ...(token ? { token } : {}),
    mode: preferences.mode,
    ...(preferences.mode === "assistant"
      ? { lang: preferences.assistantLang }
      : { sourceLang: preferences.sourceLang, targetLang: preferences.targetLang }),
    voice: preferences.voice,
    context: preferences.context.replace(/\s+/g, " ").trim().slice(0, MAX_LIVE_CONTEXT),
    history: liveHistoryTurns(turns),
  });
}

/** WebSocket URL cho /live; apiBase có thể là '/api' (Vite proxy) hoặc 'http://IP:8000'. */
export function liveSocketUrl(apiBase: string, token: string, origin = ""): string {
  const base = apiBase.trim();
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(base)
    ? base
    : `${origin.replace(/\/+$/, "")}${base.startsWith("/") || !base ? base : `/${base}`}`;
  const raw = absolute.replace(/\/+$/, "");
  const match = /^(https?|wss?):\/\/([^/?#]+)(\/[^?#]*)?$/i.exec(raw);
  if (!match) throw new Error("URL máy chủ không hợp lệ.");
  const scheme = /^(https|wss)$/i.test(match[1]) ? "wss" : "ws";
  const path = `${(match[3] ?? "").replace(/\/+$/, "")}/live`;
  const query = token && scheme === "ws" ? `?token=${encodeURIComponent(token)}` : "";
  return `${scheme}://${match[2]}${path}${query}`;
}

export type LiveSpeech = {
  jobId: string;
  status: "accepted" | "DONE" | "FAILED";
  text: string;
  lang: string;
  voice: string;
  voiceName: string;
  provider: string;
  audioUrl?: string;
  message?: string;
};

export type LiveEvent =
  | { type: "ready"; model: string; mode: LiveMode; sourceLang: string; targetLang: string; voice: string; remainingSeconds: number }
  | { type: "audio"; data: string }
  | { type: "audio_end"; turnId?: string }
  | ({ type: "transcript" } & LiveTranscriptUpdate)
  | { type: "interrupted"; turnId?: string }
  | { type: "turn_end"; turnId: string }
  | { type: "config"; targetLang: string }
  | ({ type: "speech" } & LiveSpeech)
  | { type: "notice"; code: string; message: string }
  | { type: "ended"; reason: string }
  | { type: "error"; code: string; message: string; retryable?: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseLiveEvent(raw: unknown): LiveEvent | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isRecord(value) || typeof value.type !== "string") return null;
  switch (value.type) {
    case "ready":
      if (typeof value.sourceLang !== "string" || typeof value.targetLang !== "string") return null;
      return {
        type: "ready",
        model: typeof value.model === "string" ? value.model : "",
        mode: value.mode === "assistant" ? "assistant" : "interpret",
        sourceLang: value.sourceLang,
        targetLang: value.targetLang,
        voice: typeof value.voice === "string" ? value.voice : DEFAULT_LIVE_VOICE,
        remainingSeconds: typeof value.remainingSeconds === "number" && Number.isFinite(value.remainingSeconds) ? value.remainingSeconds : 0,
      };
    case "audio":
      return typeof value.data === "string" && value.data.length > 0 && value.data.length <= 1_500_000
        ? { type: "audio", data: value.data }
        : null;
    case "audio_end":
      return { type: "audio_end", turnId: typeof value.turnId === "string" ? value.turnId : undefined };
    case "transcript":
      if ((value.role !== "user" && value.role !== "assistant") || typeof value.text !== "string") return null;
      if (value.text.length > 8_000 || typeof value.turnId !== "string" || !value.turnId) return null;
      return {
        type: "transcript",
        turnId: value.turnId,
        role: value.role,
        text: value.text,
        final: value.final === true,
      };
    case "interrupted":
      return { type: "interrupted", turnId: typeof value.turnId === "string" ? value.turnId : undefined };
    case "turn_end":
      if (typeof value.turnId !== "string" || !value.turnId) return null;
      return { type: "turn_end", turnId: value.turnId };
    case "config":
      if (!knownLanguage(value.targetLang)) return null;
      return { type: "config", targetLang: value.targetLang };
    case "speech": {
      const { jobId, status, text, lang, voice, voiceName, provider, audioUrl, message } = value;
      if (typeof jobId !== "string" || !jobId || typeof text !== "string" || typeof lang !== "string"
          || typeof voice !== "string" || typeof voiceName !== "string" || typeof provider !== "string"
          || (status !== "accepted" && status !== "DONE" && status !== "FAILED")) return null;
      const playable = typeof audioUrl === "string" && /^https?:\/\//.test(audioUrl) ? audioUrl : undefined;
      if (status === "DONE" && !playable) return null;
      return { type: "speech", jobId, status, text, lang, voice, voiceName, provider, audioUrl: playable,
        message: typeof message === "string" ? message : undefined };
    }
    case "notice":
      return { type: "notice", code: typeof value.code === "string" ? value.code : "NOTICE", message: typeof value.message === "string" ? value.message : "" };
    case "ended":
      return { type: "ended", reason: typeof value.reason === "string" ? value.reason : "ended" };
    case "error":
      if (typeof value.message !== "string") return null;
      return {
        type: "error",
        code: typeof value.code === "string" ? value.code : "ERROR",
        message: value.message,
        retryable: value.retryable === true,
      };
    default:
      return null;
  }
}

export function liveEndMessage(reason: string): string {
  switch (reason) {
    case "finished":
      return "Đã kết thúc phiên Live.";
    case "expired":
      return "Phiên Live đã hết thời lượng. Nhấn để mở phiên mới.";
    case "provider_restart":
      return "Phiên Live đang được làm mới.";
    case "provider_closed":
      return "Gemini Live đã đóng kết nối. Nhấn để mở lại.";
    default:
      return "Phiên Live đã dừng.";
  }
}
