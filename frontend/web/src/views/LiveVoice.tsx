import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  DEFAULT_LIVE_PREFERENCES, LIVE_ASSISTANT, LIVE_LANGUAGES, LIVE_MODES, LIVE_VOICES, MAX_LIVE_CONTEXT, checkedLivePreferences,
  liveLanguageLabel, liveLanguageSwap, liveSocketUrl, liveVoiceLabel, type LivePreferences, type LiveSpeech,
} from "../../../shared/live";
import { LiveSession, type LiveSessionState } from "../../../shared/live-session";
import { API_BASE, DEMO, getDemoToken } from "../lib/api";
import { readStored, storeValue } from "../lib/data";
import { createLiveAudio } from "../lib/live-audio";
import { LiveRecordings } from "../../../shared/live-recordings";
import type { HistoryItem } from "../lib/types";
import Select from "../components/Select";
import { Button, Icon, Spinner } from "../components/ui";

const STORAGE_KEY = "voxa.live.v1";
const BAR_COUNT = 9;
const LEVEL_FLOOR = 0.012;

const initialState: LiveSessionState = {
  phase: "idle", turns: [], muted: false, speaking: false, remaining: null, error: "", notice: "", ended: "",
};

function storedPreferences(): LivePreferences {
  return checkedLivePreferences(readStored<unknown>(STORAGE_KEY, null) ?? DEFAULT_LIVE_PREFERENCES);
}

function secondsLabel(total: number) {
  const value = Math.max(0, Math.round(total));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function socketEndpoint() {
  const absolute = API_BASE.startsWith("http") ? API_BASE : `${location.origin}${API_BASE}`;
  return liveSocketUrl(absolute, getDemoToken() ?? "");
}

export default function LiveVoice({ history = [], playingJobId, showRecording, pausePlayback, refreshHistory }: {
  history?: HistoryItem[];
  playingJobId?: string | null;
  showRecording?: (item: HistoryItem) => void;
  pausePlayback?: () => void;
  refreshHistory?: () => void;
} = {}) {
  const [preferences, setPreferences] = useState<LivePreferences>(storedPreferences);
  const [session, setSession] = useState<LiveSessionState>(initialState);
  const [recordings] = useState(() => new LiveRecordings());
  const [speechUpdate, setSpeechUpdate] = useState<{ jobId: string; message: string }>();
  const recordingCallbacks = useRef({ showRecording, refreshHistory });
  recordingCallbacks.current = { showRecording, refreshHistory };
  const [micLevel, setMicLevel] = useState(0);
  const [showOptions, setShowOptions] = useState(false);

  const sessionRef = useRef<LiveSession | null>(null);
  const prefsRef = useRef(preferences);
  const levelFrame = useRef(0);
  const pendingLevel = useRef(0);
  const listRef = useRef<HTMLOListElement>(null);
  const followThread = useRef(true);

  prefsRef.current = preferences;

  useEffect(() => {
    storeValue(STORAGE_KEY, preferences);
    sessionRef.current?.updatePreferences(preferences);
  }, [preferences]);

  useEffect(() => () => {
    sessionRef.current?.dispose();
    sessionRef.current = null;
    cancelAnimationFrame(levelFrame.current);
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (list && (preferences.mode === "interpret" || followThread.current)) list.scrollTop = list.scrollHeight;
  }, [session.turns, preferences.mode]);

  useEffect(() => {
    sessionRef.current?.setPlaybackActive(preferences.mode === "assistant" && Boolean(playingJobId));
  }, [playingJobId, session.phase, preferences.mode]);

  useEffect(() => {
    const readyRecording = recordings.recover(history);
    if (readyRecording) recordingCallbacks.current.showRecording?.(readyRecording);
  }, [history, recordings]);

  function onSpeech(item: LiveSpeech) {
    const update = recordings.accept(item);
    if (!update) return;
    setSpeechUpdate({ jobId: item.jobId, message: update.message });
    if (update.ready) recordingCallbacks.current.showRecording?.(update.ready);
    if (item.status !== "accepted") recordingCallbacks.current.refreshHistory?.();
  }

  const showLevel = useCallback((value: number) => {
    pendingLevel.current = Math.max(pendingLevel.current * 0.6, value);
    if (levelFrame.current) return;
    levelFrame.current = requestAnimationFrame(() => {
      levelFrame.current = 0;
      const next = pendingLevel.current;
      pendingLevel.current = 0;
      setMicLevel(next);
    });
  }, []);

  function ensureSession() {
    if (!sessionRef.current) {
      sessionRef.current = new LiveSession({
        preferences: prefsRef.current,
        endpoint: socketEndpoint,
        accessCode: () => getDemoToken() ?? "",
        createAudio: createLiveAudio,
        onChange: (patch) => setSession((previous) => ({ ...previous, ...patch })),
        onTargetLanguage: (targetLang) => setPreferences((previous) => (previous.targetLang === targetLang ? previous : { ...previous, targetLang })),
        onSpeech,
        onLevel: showLevel,
      });
    }
    return sessionRef.current;
  }

  function startLive() {
    if (DEMO) {
      setSession((previous) => ({ ...previous, phase: "idle", error: "Live cần kết nối backend local. Giao diện đang ở chế độ demo nên chưa có máy chủ Live." }));
      return;
    }
    pausePlayback?.();
    followThread.current = true;
    const current = checkedLivePreferences(prefsRef.current);
    if (current !== prefsRef.current) setPreferences(current);
    const live = ensureSession();
    live.updatePreferences(current);
    live.start();
  }

  function changeLanguage(side: "source" | "target", code: string) {
    const next = liveLanguageSwap(prefsRef.current, side, code);
    if (next === prefsRef.current) return;
    if (side === "target" && sessionRef.current?.active) {
      sessionRef.current.updateTargetLanguage(code);
    }
    setPreferences(next);
  }

  const changePreference = useCallback(<K extends keyof LivePreferences>(key: K, value: LivePreferences[K]) => {
    setPreferences((previous) => ({ ...previous, [key]: value }));
  }, []);

  const live = session.phase === "live";
  const speechStatus = recordings.status(speechUpdate, history);
  const busy = session.phase !== "idle";
  const interpreting = preferences.mode === "interpret";
  const sourceCaption = interpreting ? "Ngôn ngữ nói" : "Ngôn ngữ giao tiếp";
  const targetLabel = liveLanguageLabel(preferences.targetLang);
  const inputLang = interpreting ? preferences.sourceLang : preferences.assistantLang;
  const sourceLabel = liveLanguageLabel(inputLang);
  const statusText = session.phase === "connecting"
    ? "Đang kết nối…"
    : live
      ? session.speaking ? "Đang nói…" : micLevel >= LEVEL_FLOOR ? "Đang nghe bạn nói…" : "Đang lắng nghe — cứ nói tự nhiên"
      : session.ended || "Chạm để bắt đầu phiên Live";

  const modePicker = (
        <div className="live-stage-top">
          <div className="live-segmented" role="tablist" aria-label="Chế độ Live">
            {LIVE_MODES.map((item) => (
              <Button key={item.id} role="tab" aria-selected={preferences.mode === item.id} disabled={busy}
                className={preferences.mode === item.id ? "active" : ""}
                onClick={() => {
                  if (preferences.mode === item.id) return;
                  setSession(initialState);
                  followThread.current = true;
                  changePreference("mode", item.id);
                }}>
                {item.label}
              </Button>
            ))}
          </div>
          {session.remaining !== null && live && <span className="live-budget">Còn {secondsLabel(session.remaining)}</span>}
        </div>

  );
  const languages = (
          <div className={interpreting ? "live-pair" : "live-pair live-language"}>
            <label>
              <span>{sourceCaption}</span>
              <Select id="live-source-lang" label={sourceCaption} value={inputLang} disabled={busy}
                onValueChange={(value) => changeLanguage("source", value)}
                options={LIVE_LANGUAGES.map((item) => ({ value: item.code, label: item.label }))} />
            </label>
            {interpreting && <>
              <Button className="icon-button live-swap" aria-label="Đảo ngôn ngữ nói và ngôn ngữ đích" disabled={busy}
                onClick={() => setPreferences((previous) => ({ ...previous, sourceLang: previous.targetLang, targetLang: previous.sourceLang }))}>
                <Icon name="live" size={18} />
              </Button>
              <label>
                <span>Ngôn ngữ đích</span>
                <Select id="live-target-lang" label="Ngôn ngữ đích" value={preferences.targetLang}
                  onValueChange={(value) => changeLanguage("target", value)}
                  options={LIVE_LANGUAGES.map((item) => ({ value: item.code, label: item.label }))} />
              </label>
            </>}
          </div>
  );
  const controls = (
    <>
        <div className="live-actions">
          {live ? (
            <>
              <Button className="secondary-button live-action" onClick={() => sessionRef.current?.toggleMute()} aria-pressed={session.muted}>
                <Icon name={session.muted ? "muted" : "mic"} size={18} />{session.muted ? "Bật micro" : "Tắt micro"}
              </Button>
              <Button className="primary-button live-action destructive" onClick={() => sessionRef.current?.stop()}>
                <Icon name="close" size={16} />Kết thúc
              </Button>
            </>
          ) : (
            <Button className="primary-button live-action live-start" disabled={session.phase === "connecting"} onClick={startLive}>
              {session.phase === "connecting" ? <Spinner /> : <Icon name="mic" size={18} />}
              {session.phase === "connecting" ? "Đang kết nối…" : "Bắt đầu Live"}
            </Button>
          )}
        </div>

        {session.error && (
          <div className="live-error" role="alert">
            <Icon name="alert" size={18} />
            <p>{session.error}</p>
            {session.phase === "idle" && !DEMO && <Button className="text-button" onClick={startLive}>Thử lại</Button>}
          </div>
        )}
    </>
  );
  const options = (
        <details className="live-options" open={showOptions} onToggle={(event) => setShowOptions((event.currentTarget as HTMLDetailsElement).open)}>
          <summary>Tùy chọn giọng và ngữ cảnh</summary>
          <div className="live-options-grid">
            <label>
              <span>Giọng Gemini Live {busy && <small>· đổi sau khi kết thúc</small>}</span>
              <Select id="live-voice" label="Giọng Gemini Live" value={preferences.voice} disabled={busy}
                onValueChange={(value) => changePreference("voice", value)}
                options={LIVE_VOICES.map((item) => ({ value: item.id, label: liveVoiceLabel(item.id) }))} />
            </label>
            <label className="live-context">
              <span>Ngữ cảnh cho phiên <small>{preferences.context.length}/{MAX_LIVE_CONTEXT}</small></span>
              <textarea value={preferences.context} maxLength={MAX_LIVE_CONTEXT} rows={3} disabled={busy}
                placeholder="Ví dụ: Cuộc họp về kế hoạch ra mắt sản phẩm; tên riêng: Minh, HCMUTE, Shopee…"
                onChange={(event) => changePreference("context", event.target.value.slice(0, MAX_LIVE_CONTEXT))} />
            </label>
          </div>
          <p className="live-context-hint">Ngữ cảnh giúp {LIVE_ASSISTANT} hiểu tên riêng và thuật ngữ.</p>
        </details>
  );

  return (
    <div className="live-page">
      <section className={`live-stage surface ${live ? "is-live" : ""} ${session.speaking ? "is-speaking" : ""}`} aria-label="Phiên Live">
        {modePicker}
        <div className="live-orb-wrap">
          <div className={`live-orb ${live ? "is-live" : ""} ${session.speaking ? "is-speaking" : ""}
            ${live && !session.speaking && micLevel >= LEVEL_FLOOR ? "is-hearing" : ""}`}
            style={{ "--live-level": Math.min(1, micLevel * 9).toFixed(3) } as CSSProperties} aria-hidden="true">
            <span className="live-orb-halo" />
            <span className="live-orb-core" />
            <span className="live-bars">
              {Array.from({ length: BAR_COUNT }, (_, index) => {
                const middle = Math.abs(index - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
                const amplitude = live && !session.speaking ? Math.max(0.12, Math.min(1, micLevel * 11) * (1 - middle * 0.55)) : 0.12;
                return <span key={index} className="live-bar" style={{ "--bar": amplitude.toFixed(3) } as CSSProperties} />;
              })}
            </span>
          </div>
          <p className={`live-status ${live ? "live" : ""}`} role="status" aria-live="polite">{statusText}</p>
          {languages}
        </div>
        {controls}
        {options}
      </section>

      <section className={interpreting ? "live-transcript surface" : "live-transcript live-chat surface"} aria-label="Lời thoại Live">
        <header className="section-title">
          <h2>Lời thoại</h2>
          {session.turns.length > 0 && !busy && (
            <Button className="text-button" onClick={() => {
              setSession(previous => ({ ...previous, turns: [] }));
              followThread.current = true;
            }}>Xóa lời thoại</Button>
          )}
        </header>
        {(session.notice || (!interpreting && speechStatus)) &&
          <p className="live-notice" role="status">{session.notice || speechStatus}</p>}
        {session.turns.length ? (
          <ol className="live-turns" ref={listRef} onScroll={event => {
            const list = event.currentTarget;
            followThread.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
          }}>
            {session.turns.map(turn => (
              <li key={`${turn.turnId}-${turn.role}`} className={`live-turn ${turn.role} ${turn.final ? "" : "partial"}`}>
                <span className="live-turn-role">{turn.role === "user"
                  ? (interpreting ? `Bạn nói · ${sourceLabel}` : "Bạn")
                  : (interpreting ? `Bản dịch · ${targetLabel}` : LIVE_ASSISTANT)}</span>
                <p>{turn.text}</p>
              </li>
            ))}
          </ol>
        ) : (
          <div className="live-empty">
            <Icon name={interpreting ? "translate" : "wave"} size={26} />
            <p>{interpreting ? `Nói bằng ${sourceLabel} để nghe bản dịch bằng ${targetLabel}.` : "Bạn có thể trò chuyện, yêu cầu dịch hoặc tạo giọng đọc."}</p>
          </div>
        )}
      </section>
    </div>
  );
}
