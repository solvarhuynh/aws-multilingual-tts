import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, Appearance, AppState, Platform, useColorScheme } from 'react-native';
import * as Haptics from 'expo-haptics';
import { ApiError, api, configureSubmissionStore, DEMO, setDemoToken } from '../lib/api';
import { demoLanguages, isRecording, type EditorMode, type Input, type Language, type Preferences, type Recording } from '../lib/model';
import { HISTORY_SYNC_INTERVAL, mergeHistoryPage } from '../../../shared/history';
import { providerOptions } from '../../../shared/voices';
import { readVoiceSettings, resolveProvider, resolveVoiceSettings, updateVoiceSettings, type VoiceSettings } from '../../../shared/voice-settings';
import { DEFAULT_VOICE_CLONE, type VoiceCloneSettings } from '../../../shared/voice-clone';
import { DEMO_TOKEN_STORAGE, readDemoToken, writeDemoToken } from '../../../shared/demo-access';

const KEYS = { voiceSettings: 'tts.app.voice-settings.v1', preferences: 'tts.app.preferences.v1', recordings: 'tts.app.recordings.v1', draft: 'tts.app.draft.v1', translationDraft: 'tts.app.draft.translation.v1', submissions: 'tts.app.submissions.v1' };
const defaults: Preferences = { theme: 'system', reducedMotion: false, haptics: true, favorites: [], demoToken: '' };
const light = {
  bg: '#F2F6FA', surface: '#F9FBFF', raised: '#EAF2FA', text: '#232F3E', secondary: '#536171',
  screenTint: ['#DFECFA', '#F4F8FC', '#FBF1E5'] as readonly [string, string, string],
  faint: '#708095', line: '#D4E1EB', blue: '#0072BC', blueSoft: '#E4F2FC', glass: 'rgba(255,255,255,0.66)',
  glassLine: 'rgba(255,255,255,0.88)', danger: '#B7283D', orange: '#905000', orangeSoft: '#FFF1DF', invert: '#FFFFFF',
};
const dark: typeof light = {
  bg: '#000000', surface: '#141416', raised: '#202124', text: '#F5F5F7', secondary: '#BAC1CB',
  screenTint: ['#0D151D', '#000000', '#100C08'],
  faint: '#9BA3AE', line: '#303338', blue: '#77C8FF', blueSoft: '#17232D', glass: 'rgba(20,22,25,0.42)',
  glassLine: 'rgba(255,255,255,0.15)', danger: '#FF8F9D', orange: '#FFC06F', orangeSoft: '#292016', invert: '#07131B',
};
async function read(key: string): Promise<unknown> {
  const raw = await AsyncStorage.getItem(key);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function useStudioState(visible: boolean) {
  const system = useColorScheme();
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [systemReduce, setSystemReduce] = useState(false);
  const [foreground, setForeground] = useState(true);
  const active = visible && foreground;
  const [ready, setReady] = useState(false);
  const [history, setHistory] = useState<Recording[]>([]);
  const [catalog, setLanguages] = useState<Language[]>(DEMO ? demoLanguages : []);
  const [selectedProvider, setProvider] = useState('');
  const provider = resolveProvider(catalog, selectedProvider);
  const languages = useMemo(() => catalog.filter(l => DEMO || l.provider === provider), [catalog, provider]);
  const providers = useMemo(() => providerOptions(catalog), [catalog]);
  const [chosenTranslationProvider, setTranslationProvider] = useState('');
  const translationCatalog = useMemo(() => catalog.filter(item => item.provider !== 'vieneu'), [catalog]);
  const translationProvider = resolveProvider(translationCatalog, chosenTranslationProvider);
  const translationLanguages = useMemo(() => translationCatalog.filter(item => DEMO || item.provider === translationProvider),
    [translationCatalog, translationProvider]);
  const translationProviders = useMemo(() => providerOptions(translationCatalog), [translationCatalog]);
  // Tạo giọng đọc và Dịch và đọc giữ bản nháp riêng; bản nháp cũ trước khi tách thuộc về Tạo giọng đọc.
  const [draft, setDraft] = useState('');
  const [translationDraft, setTranslationDraft] = useState('');
  const translationPreviews = useRef(new Map<string, string>());
  const translationApproved = useRef(new Map<string, Input>());
  const translationCompleted = useRef(new Set<string>());
  useEffect(() => {
    translationPreviews.current.clear(); translationApproved.current.clear(); translationCompleted.current.clear();
  }, [translationDraft]);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>({});
  const [autoSpeech, setAutoSpeech] = useState(true);
  const [translationLang, setTranslationLang] = useState('vi-VN');
  const [autoTranslation, setAutoTranslation] = useState(true);
  const speech = resolveVoiceSettings(languages, voiceSettings['speech/' + provider]);
  const translation = resolveVoiceSettings(translationLanguages, voiceSettings['translation/' + translationProvider], 'en-US');
  const updateVoice = useCallback((mode: EditorMode, patch: VoiceSettings[string]) => {
    const key = mode + '/' + (mode === 'translation' ? translationProvider : provider);
    setVoiceSettings(current => updateVoiceSettings(current, key, patch));
  }, [provider, translationProvider]);
  const selectVoice = useCallback((lang: string, voice: string, automatic = false) => {
    if (!automatic) setAutoSpeech(false);
    updateVoice('speech', { lang, voice });
  }, [updateVoice]);
  const [loadingVoices, setLoadingVoices] = useState(!DEMO);
  const [voiceError, setVoiceError] = useState('');
  const [accessRequired, setAccessRequired] = useState(false);
  const voiceRequest = useRef(0);
  const [voiceClone, setVoiceClone] = useState<VoiceCloneSettings>(DEFAULT_VOICE_CLONE);
  const [cursor, setCursor] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'error'>(DEMO ? 'ready' : 'loading');
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);
  const loading = useRef(false);
  const historyRef = useRef(history);
  const cursorRef = useRef<string | null>(null);
  const historyRequest = useRef(0);
  const voicesLoading = useRef(false);
  const connected = useRef(false);
  const storageQueue = useRef(Promise.resolve());
  const isDark = preferences.theme === 'system' ? system === 'dark' : preferences.theme === 'dark';
  const reducedMotion = preferences.reducedMotion || systemReduce;
  const colors = isDark ? dark : light;

  const persist = useCallback((key: string, value: unknown) => {
    const write = storageQueue.current.then(() => AsyncStorage.setItem(key, JSON.stringify(value)));
    storageQueue.current = write
      .catch(() => { if (mounted.current) setNotice('Không lưu được trên máy. Hãy kiểm tra dung lượng trống.'); });
    return write.then(() => true, () => false);
  }, []);
  useEffect(() => {
    mounted.current = true;
    let alive = true;
    Promise.all([read(KEYS.preferences), read(KEYS.recordings), read(KEYS.draft), read(KEYS.translationDraft), read(KEYS.submissions), read(KEYS.voiceSettings)]).then(([p, items, text, translationText, pending, voice]) => {
      if (!alive) return;
      const value = p && typeof p === 'object' ? p as Partial<Preferences> : {};
      const previous = typeof value.demoToken === 'string' ? value.demoToken : '';
      const saved = Platform.OS === 'web' ? readDemoToken() : null;
      const demoToken = saved ?? previous;
      if (Platform.OS === 'web' && saved === null && previous) writeDemoToken(previous);
      setPreferences({
        theme: ['system', 'light', 'dark'].includes(value.theme ?? '') ? value.theme! : 'system',
        reducedMotion: value.reducedMotion === true, haptics: value.haptics !== false,
        favorites: Array.isArray(value.favorites) ? value.favorites.filter(v => typeof v === 'string') : [],
        demoToken,
      });
      setDemoToken(demoToken);
      if (voice && typeof voice === 'object') {
        const saved = voice as { provider?: unknown; translationProvider?: unknown; settings?: unknown; autoSpeech?: unknown; autoTranslation?: unknown; translationLang?: unknown };
        if (typeof saved.provider === 'string') setProvider(saved.provider);
        if (typeof saved.translationProvider === 'string') setTranslationProvider(saved.translationProvider);
        setVoiceSettings(readVoiceSettings(saved.settings));
        setAutoSpeech(saved.autoSpeech !== false);
        setAutoTranslation(saved.autoTranslation !== false);
        if (typeof saved.translationLang === 'string') setTranslationLang(saved.translationLang);
      }
      if (DEMO && Array.isArray(items)) {
        const valid = items.filter(isRecording).map(item => ({ ...item, local: item.local ?? !item.audioUrl }));
        historyRef.current = valid; setHistory(valid);
      }
      if (typeof text === 'string') setDraft(text);
      if (typeof translationText === 'string') setTranslationDraft(translationText);
      configureSubmissionStore(pending, async records => { await AsyncStorage.setItem(KEYS.submissions, JSON.stringify(records)); });
    }).catch(() => { if (alive) setNotice('Chưa đọc được dữ liệu lưu trên máy.'); })
      .finally(() => { if (alive) setReady(true); });
    AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setSystemReduce(v); }).catch(() => {});
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystemReduce);
    const state = AppState.addEventListener('change', value => setForeground(value === 'active'));
    return () => { alive = false; mounted.current = false; motion.remove(); state.remove(); };
  }, []);
  useEffect(() => {
    if (ready) void persist(KEYS.preferences, Platform.OS === 'web' ? { ...preferences, demoToken: undefined } : preferences);
  }, [ready, preferences, persist]);
  useEffect(() => {
    if (ready) void persist(KEYS.voiceSettings, { provider: selectedProvider, translationProvider: chosenTranslationProvider, settings: voiceSettings, autoSpeech, autoTranslation, translationLang });
  }, [ready, selectedProvider, chosenTranslationProvider, voiceSettings, autoSpeech, autoTranslation, translationLang, persist]);
  useEffect(() => { Appearance.setColorScheme?.(preferences.theme === 'system' ? 'unspecified' : preferences.theme); }, [preferences.theme]);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => { void persist(KEYS.draft, draft); }, 400);
    return () => clearTimeout(timer);
  }, [ready, draft, persist]);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => { void persist(KEYS.translationDraft, translationDraft); }, 400);
    return () => clearTimeout(timer);
  }, [ready, translationDraft, persist]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const refresh = useCallback(async (more = false, background = false) => {
    if (DEMO || loading.current) return;
    const request = ++historyRequest.current;
    loading.current = true;
    if (!background) setRefreshing(true);
    try {
      const result = await api.history(more ? cursorRef.current ?? undefined : undefined);
      if (!mounted.current || request !== historyRequest.current) return;
      const next = mergeHistoryPage({ items: historyRef.current, nextCursor: cursorRef.current }, result, more, background);
      cursorRef.current = next.nextCursor; setCursor(next.nextCursor);
      historyRef.current = next.items; setHistory(next.items); setHistoryState('ready');
    } catch (error) {
      if (!mounted.current || request !== historyRequest.current) return;
      if (!historyRef.current.length) setHistoryState('error');
      else if (!background) setNotice(error instanceof Error ? error.message : 'Chưa tải được bản thu.');
    } finally {
      if (mounted.current && request === historyRequest.current) { loading.current = false; setRefreshing(false); }
    }
  }, []);
  const reloadVoices = useCallback(async (background = false) => {
    if (DEMO || background && voicesLoading.current) return false;
    const request = ++voiceRequest.current;
    voicesLoading.current = true;
    if (!background) { setLoadingVoices(true); setVoiceError(''); }
    try {
      const result = await api.voices();
      if (!mounted.current || request !== voiceRequest.current) return false;
      const first = result.find(l => l.lang === 'vi-VN' && l.voices.length) ?? result.find(l => l.voices.length);
      if (!first) throw new Error('Máy chủ chưa có giọng đọc. Hãy tải lại sau.');
      connected.current = true;
      setAccessRequired(false);
      setLanguages(result); setVoiceError('');
      return true;
    } catch (error) {
      if (mounted.current && request === voiceRequest.current) {
        connected.current = false;
        const unauthorized = error instanceof ApiError && error.code === 'UNAUTHORIZED';
        setAccessRequired(unauthorized);
        setVoiceError(unauthorized ? 'Hãy nhập mã truy cập trong Cài đặt.' :
          error instanceof Error ? error.message : 'Chưa tải được giọng đọc.');
      }
      return false;
    } finally {
      if (mounted.current && request === voiceRequest.current) { voicesLoading.current = false; setLoadingVoices(false); }
    }
  }, []);
  useEffect(() => {
    if (DEMO || !ready || !active) return;
    const initialSync = setTimeout(() => {
      void reloadVoices(true);
      void refresh(false, true);
    }, 0);
    const timer = setInterval(() => { if (connected.current) void refresh(false, true); }, HISTORY_SYNC_INTERVAL);
    return () => { clearTimeout(initialSync); clearInterval(timer); };
  }, [ready, active, preferences.demoToken, refresh, reloadVoices]);
  const changeToken = useCallback((demoToken: string) => {
    setDemoToken(demoToken);
    translationPreviews.current.clear(); translationApproved.current.clear(); translationCompleted.current.clear();
    voiceRequest.current++; historyRequest.current++;
    voicesLoading.current = false; loading.current = false; connected.current = false;
    historyRef.current = []; cursorRef.current = null;
    setHistory([]); setHistoryState('loading'); setCursor(null); setLanguages([]); setVoiceError(''); setLoadingVoices(true); setRefreshing(false);
    setPreferences(p => ({ ...p, demoToken }));
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || DEMO || !ready) return;
    const syncToken = (event: StorageEvent) => {
      if (event.key !== DEMO_TOKEN_STORAGE && event.key !== null) return;
      const token = readDemoToken() ?? '';
      if (token !== preferences.demoToken) changeToken(token);
    };
    window.addEventListener('storage', syncToken);
    return () => window.removeEventListener('storage', syncToken);
  }, [ready, preferences.demoToken, changeToken]);
  const updatePreferences = ({ demoToken, ...patch }: Partial<Preferences>) => {
    if (demoToken !== undefined && demoToken.trim() !== preferences.demoToken) {
      if (Platform.OS === 'web' && !writeDemoToken(demoToken)) {
        setNotice('Không lưu được mã truy cập trong trình duyệt.');
        return;
      }
      changeToken(demoToken.trim());
    }
    if (Object.keys(patch).length) setPreferences(p => ({ ...p, ...patch }));
  };
  const saveRecording = async (recording: Recording) => {
    const next = [recording, ...historyRef.current.filter(r => r.jobId !== recording.jobId)].slice(0, 200);
    if (DEMO && !await persist(KEYS.recordings, next)) throw new Error('Chưa lưu được bản thu. Hãy kiểm tra dung lượng máy rồi thử lại.');
    historyRequest.current++; loading.current = false; setRefreshing(false);
    historyRef.current = next; setHistory(next); setHistoryState('ready');
  };
  const removeRecording = async (id: string) => {
    if (!DEMO) await api.remove(id);
    const next = historyRef.current.filter(r => r.jobId !== id);
    if (DEMO && !await persist(KEYS.recordings, next)) throw new Error('Chưa xóa được bản thu trong bộ nhớ.');
    historyRequest.current++; loading.current = false; setRefreshing(false);
    historyRef.current = next; setHistory(next); setHistoryState('ready');
  };
  const haptic = () => {
    if (preferences.haptics) void Haptics.selectionAsync().catch(() => {});
  };
  return { colors, isDark, preferences, updatePreferences, reducedMotion, active, ready, history, languages, allLanguages: catalog, provider, providers, setProvider, translationProvider, translationProviders, translationLanguages, setTranslationProvider, draft, setDraft, translationDraft, setTranslationDraft,
    translationPreviews, translationApproved, translationCompleted,
    lang: speech.lang, voice: speech.voice, speech, translation, updateVoice,
    autoSpeech, setAutoSpeech, autoTranslation, setAutoTranslation, translationLang, setTranslationLang, voiceClone, setVoiceClone, selectVoice, loadingVoices, voiceError, accessRequired, reloadVoices, saveRecording, removeRecording, refresh, refreshing, historyState, cursor,
    notice, setNotice, haptic };
}
const StudioContext = createContext<ReturnType<typeof useStudioState> | null>(null);
export function StudioProvider({ children, visible = true }: PropsWithChildren<{ visible?: boolean }>) {
  const value = useStudioState(visible);
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}
export function useStudio() {
  const value = useContext(StudioContext);
  if (!value) throw new Error('Thiếu StudioProvider');
  return value;
}
