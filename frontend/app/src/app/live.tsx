import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import {
  DEFAULT_LIVE_PREFERENCES, LIVE_ASSISTANT, LIVE_LANGUAGES, LIVE_MODES, LIVE_VOICES, MAX_LIVE_CONTEXT, checkedLivePreferences,
  liveLanguageLabel, liveLanguageSwap, liveSocketUrl, liveVoiceLabel,
  type LivePreferences, type LiveSpeech,
} from '../../../shared/live';
import { LiveRecordings } from '../../../shared/live-recordings';
import { LiveSession, type LiveSessionState } from '../../../shared/live-session';
import { Action, Circle, Glass, Icon, Label, Section } from '../components/ui';
import { Page } from '../components/layout';
import PlaybackBar from '../components/PlaybackBar';
import Sheet from '../components/Sheet';
import { useStudio } from '../state/Studio';
import { usePlayback } from '../state/Playback';
import { API_BASE, DEMO } from '../lib/api';
import { createLiveAudio } from '../lib/live-audio';

const STORAGE_KEY = 'tts.live.v1';
const BAR_COUNT = 9;
const LEVEL_FLOOR = 0.012;
const initialState: LiveSessionState = {
  phase: 'idle', turns: [], muted: false, speaking: false, remaining: null, error: '', notice: '', ended: '',
};

type Picker = 'source' | 'target' | 'options' | null;

function clock(total: number) {
  const value = Math.max(0, Math.round(total));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function LiveOrb({ live, speaking, hearing, level, reducedMotion, active }: {
  live: boolean; speaking: boolean; hearing: boolean; level: number; reducedMotion: boolean; active: boolean;
}) {
  const { isDark } = useStudio();
  const [phase] = useState(() => new Animated.Value(0));
  const moving = live && !reducedMotion && active;
  useEffect(() => {
    if (!moving) { phase.setValue(0.4); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(phase, { toValue: 1, duration: speaking ? 520 : 900, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(phase, { toValue: 0, duration: speaking ? 520 : 900, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [phase, moving, speaking]);
  const amplitude = hearing ? Math.min(1, Math.max(0.14, level * 11)) : 0.12;
  const halo = live ? (speaking ? 1 : 0.72) : 0.4;
  const gradient: [string, string, string] = isDark
    ? ['#35516a', '#16324a', '#07141f']
    : speaking ? ['#ffffff', '#cfe9ff', '#7fa8ff'] : ['#ffffff', '#e3f2ff', '#a9cdea'];
  const haloColors: [string, string, string, string] = speaking
    ? ['#7cc7f5', '#8f86ff', '#ffb45e', '#6ee7c8'] : ['#7cc7f5', '#b7a6ff', '#ffc786', '#7cf0d1'];
  return <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.orbWrap, { opacity: active ? 1 : 0.7 }]}>
    <Animated.View style={[styles.halo, { opacity: halo, transform: [{ scale: phase.interpolate({ inputRange: [0, 1], outputRange: speaking ? [0.98, 1.08] : [0.96, 1.03] }) }] }]}>
      <LinearGradient colors={haloColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fill} />
    </Animated.View>
    <View style={[styles.orb, { borderColor: isDark ? '#ffffff22' : '#ffffffcc' }]}>
      <LinearGradient colors={gradient} start={{ x: 0.2, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View style={styles.bars}>
        {Array.from({ length: BAR_COUNT }, (_, index) => {
          const middle = Math.abs(index - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
          const shape = 1 - middle * 0.48;
          const scale = moving
            ? phase.interpolate({ inputRange: [0, 1], outputRange: index % 2 ? [0.28 * shape, 1.05 * shape] : [1.05 * shape, 0.28 * shape] })
            : speaking ? 0.9 : Math.max(0.16, amplitude * shape);
          return <Animated.View key={index} style={[styles.bar, { backgroundColor: isDark ? '#9ad7ff' : '#0b5c98',
            transform: [{ scaleY: scale as unknown as number }] }]} />;
        })}
      </View>
    </View>
  </View>;
}

export default function Live() {
  const studio = useStudio();
  const { colors, preferences: appPreferences, reducedMotion, active, haptic } = studio;
  const playback = usePlayback();
  const [preferences, setPreferences] = useState<LivePreferences>(DEFAULT_LIVE_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<LiveSessionState>(initialState);
  const [recordings] = useState(() => new LiveRecordings());
  const [speechUpdate, setSpeechUpdate] = useState<{ jobId: string; message: string }>();
  const { prepare } = playback;
  const { history, refresh } = studio;
  const [micLevel, setMicLevel] = useState(0);
  const [picker, setPicker] = useState<Picker>(null);
  const [contextDraft, setContextDraft] = useState('');

  const sessionRef = useRef<LiveSession | null>(null);
  const prefsRef = useRef(preferences);
  const tokenRef = useRef(appPreferences.demoToken);
  const levelFrame = useRef(0);
  const pendingLevel = useRef(0);
  useEffect(() => {
    prefsRef.current = preferences;
  }, [preferences]);

  useEffect(() => {
    tokenRef.current = appPreferences.demoToken;
  }, [appPreferences.demoToken]);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      if (!alive) return;
      try { setPreferences(checkedLivePreferences(raw ? JSON.parse(raw) : null)); } catch { /* dữ liệu hỏng: dùng mặc định */ }
    }).catch(() => {}).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(preferences)).catch(() => {});
    sessionRef.current?.updatePreferences(preferences);
  }, [ready, preferences]);

  useEffect(() => () => {
    sessionRef.current?.dispose();
    sessionRef.current = null;
    cancelAnimationFrame(levelFrame.current);
  }, []);

  useEffect(() => {
    if (!active && sessionRef.current?.active) {
      sessionRef.current.stop('Đã dừng Live vì ứng dụng chuyển sang nền.');
    }
  }, [active]);

  useEffect(() => {
    sessionRef.current?.setPlaybackActive(preferences.mode === 'assistant' && playback.playing);
  }, [playback.playing, session.phase, preferences.mode]);

  useEffect(() => {
    const readyRecording = recordings.recover(history);
    if (readyRecording) prepare(readyRecording);
  }, [history, prepare, recordings]);

  function onSpeech(item: LiveSpeech) {
    const update = recordings.accept(item);
    if (!update) return;
    setSpeechUpdate({ jobId: item.jobId, message: update.message });
    if (update.ready) prepare(update.ready);
    if (item.status !== 'accepted') void refresh(false, true);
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

  const endpoint = useCallback(() => liveSocketUrl(API_BASE, tokenRef.current ?? '',
    Platform.OS === 'web' ? window.location.origin : ''), []);

  function ensureSession() {
    if (!sessionRef.current) {
      sessionRef.current = new LiveSession({
        preferences: prefsRef.current,
        endpoint,
        accessCode: () => tokenRef.current,
        createAudio: createLiveAudio,
        onChange: (patch) => setSession(previous => ({ ...previous, ...patch })),
        onTargetLanguage: (targetLang) => setPreferences(previous => previous.targetLang === targetLang ? previous : { ...previous, targetLang }),
        onSpeech,
        onLevel: showLevel,
      });
    }
    return sessionRef.current;
  }

  function startLive() {
    if (DEMO || !API_BASE) {
      setSession(previous => ({ ...previous, phase: 'idle', error: 'Live cần kết nối backend. Nhập mã và địa chỉ máy chủ ở Cài đặt rồi thử lại.' }));
      return;
    }
    playback.stop();
    haptic();
    const current = checkedLivePreferences(prefsRef.current);
    if (current !== prefsRef.current) setPreferences(current);
    const live = ensureSession();
    live.updatePreferences(current);
    live.start();
  }

  function changeLanguage(side: 'source' | 'target', code: string) {
    const next = liveLanguageSwap(prefsRef.current, side, code);
    if (next === prefsRef.current) return;
    if (side === 'target' && sessionRef.current?.active) sessionRef.current.updateTargetLanguage(code);
    setPreferences(next);
  }

  function swapLanguages() {
    if (sessionRef.current?.active) return;
    haptic();
    setPreferences(previous => ({ ...previous, sourceLang: previous.targetLang, targetLang: previous.sourceLang }));
  }

  const live = session.phase === 'live';
  const speechStatus = recordings.status(speechUpdate, history);
  const busy = session.phase !== 'idle';
  const interpreting = preferences.mode === 'interpret';
  const sourceCaption = interpreting ? 'Ngôn ngữ bạn nói' : 'Ngôn ngữ giao tiếp';
  const targetLabel = liveLanguageLabel(preferences.targetLang);
  const inputLang = interpreting ? preferences.sourceLang : preferences.assistantLang;
  const sourceLabel = liveLanguageLabel(inputLang);
  const statusText = session.phase === 'connecting'
    ? 'Đang kết nối…'
    : live
      ? session.speaking ? 'Đang nói…' : micLevel >= LEVEL_FLOOR ? 'Đang nghe bạn nói…' : 'Đang lắng nghe — cứ nói tự nhiên'
      : session.ended || 'Chạm để bắt đầu phiên Live';

  const pickerTitle = picker === 'source' ? sourceCaption : picker === 'target' ? 'Ngôn ngữ đích' : 'Giọng và ngữ cảnh';

  const modePicker = (
      <View style={styles.segment} accessibilityRole="tablist" accessibilityLabel="Chế độ Live">
        {LIVE_MODES.map(item => {
          const selected = preferences.mode === item.id;
          return <Pressable key={item.id} accessibilityRole="tab" accessibilityLabel={item.label} aria-selected={selected}
            disabled={busy} onPress={() => {
              if (selected) return;
              haptic();
              setSession(initialState);
              setPreferences(previous => ({ ...previous, mode: item.id }));
            }}
            style={[styles.segmentItem, selected && { backgroundColor: colors.blueSoft }, busy && !selected && styles.disabled]}>
            <Label size={14} weight={selected ? '600' : '500'} style={{ color: selected ? colors.blue : colors.secondary, textAlign: 'center' }}>{item.label}</Label>
          </Pressable>;
        })}
      </View>

  );
  const languages = (
      <View style={styles.pair}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${sourceCaption}: ${sourceLabel}`} disabled={busy}
          onPress={() => { haptic(); setPicker('source'); }}
          style={[styles.langChip, { backgroundColor: colors.raised, borderColor: colors.line, opacity: busy ? 0.5 : 1 }]}>
          <Label size={11} muted weight="500">{interpreting ? "Bạn nói" : sourceCaption}</Label>
          <Label size={15} weight="600" lines={1}>{sourceLabel}</Label>
        </Pressable>
        {interpreting && <>
          <Circle name="repeat" label="Đảo hai ngôn ngữ" size={42} onPress={swapLanguages} disabled={busy} />
          <Pressable accessibilityRole="button" accessibilityLabel={`Ngôn ngữ đích: ${targetLabel}`}
            onPress={() => { haptic(); setPicker('target'); }}
            style={[styles.langChip, { backgroundColor: colors.blueSoft, borderColor: colors.line }]}>
            <Label size={11} weight="500" style={{ color: colors.blue }}>Ngôn ngữ đích</Label>
            <Label size={15} weight="600" lines={1}>{targetLabel}</Label>
          </Pressable>
        </>}
      </View>

  );
  const controls = <>
      <View style={styles.actions}>
        {live ? <>
          <Action icon={session.muted ? 'muted' : 'mic'} onPress={() => sessionRef.current?.toggleMute()} style={styles.action}>
            {session.muted ? 'Bật micro' : 'Tắt micro'}
          </Action>
          <Action primary icon="stop" onPress={() => { haptic(); sessionRef.current?.stop(); }} style={styles.action}>Kết thúc</Action>
        </> : <Action primary icon="mic" disabled={session.phase === 'connecting'} onPress={startLive} style={styles.action}>
          {session.phase === 'connecting' ? 'Đang kết nối…' : 'Bắt đầu Live'}
        </Action>}
        {session.phase === 'connecting' && <ActivityIndicator color={colors.blue} />}
      </View>

      {!!session.error && <View style={[styles.error, { borderColor: colors.danger + '55', backgroundColor: colors.danger + '14' }]}>
        <Icon name="alert" size={18} color={colors.danger} />
        <Label size={14} style={{ flex: 1, minWidth: 0 }}>{session.error}</Label>
        {!busy && !DEMO && <Pressable accessibilityRole="button" hitSlop={8} onPress={startLive}><Label size={14} weight="600" style={{ color: colors.blue }}>Thử lại</Label></Pressable>}
      </View>}

  </>;
  const options = (
      <Pressable accessibilityRole="button" onPress={() => { haptic(); setContextDraft(preferences.context); setPicker('options'); }} disabled={busy}
        style={[styles.optionsRow, { borderColor: colors.line, opacity: busy ? 0.5 : 1 }]}>
        <Icon name="settings" size={17} color={colors.blue} />
        <Label size={14} weight="500" style={{ flex: 1 }}>Giọng {liveVoiceLabel(preferences.voice)}{preferences.context ? ' · có ngữ cảnh' : ''}</Label>
        <Icon name="next" size={14} color={colors.faint} />
      </Pressable>
  );
  const footer = !interpreting && playback.current ? <View style={styles.playback}><PlaybackBar /></View> : undefined;

  return <Page close title="Live" footer={footer}>
    <Glass style={[styles.stage, { backgroundColor: colors.glass }]}>
      {modePicker}
      <LiveOrb live={live} speaking={session.speaking} hearing={live && !session.speaking && micLevel >= LEVEL_FLOOR}
        level={micLevel} reducedMotion={reducedMotion} active={active} />

      <View style={styles.statusRow}>
        <Label size={15} weight="500" muted style={{ textAlign: 'center', flex: 1 }}>{statusText}</Label>
        {live && session.remaining !== null && <Label size={12} muted style={styles.budget}>Còn {clock(session.remaining)}</Label>}
      </View>

      {languages}
      {controls}
      {options}
    </Glass>

    <View style={styles.transcriptHead}>
      <Section title="Lời thoại" action={!busy && session.turns.length ? 'Xóa' : undefined}
        onPress={() => setSession(previous => ({ ...previous, turns: [] }))} />
    </View>
    {!!(session.notice || (!interpreting && speechStatus)) && <Label size={13}
      style={[styles.notice, { backgroundColor: colors.blueSoft, color: colors.blue }]}>{session.notice || speechStatus}</Label>}

    {session.turns.length ? <View style={styles.turns}>
      {session.turns.map(turn => {
        const user = turn.role === 'user';
        return <View key={`${turn.turnId}-${turn.role}`} style={[
          styles.turn, { backgroundColor: (interpreting ? !user : user) ? colors.blueSoft : colors.surface, borderColor: colors.line },
          !interpreting && (user ? styles.chatUser : styles.chatAssistant), !turn.final && styles.partial,
        ]}>
          <Label size={11} weight="600" muted>{user ? (interpreting ? `Bạn nói · ${sourceLabel}` : 'Bạn')
            : (interpreting ? `Bản dịch · ${targetLabel}` : LIVE_ASSISTANT)}</Label>
          <Label size={16} style={{ lineHeight: 23, opacity: turn.final ? 1 : 0.82 }}>{turn.text}</Label>
        </View>;
      })}
      {live && session.speaking && <Label size={12} muted style={{ textAlign: 'center' }}>Đang phát giọng trả lời…</Label>}
    </View> : <View style={[styles.empty, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Icon name="translate" size={26} color={colors.blue} />
      <Label size={16} weight="600">{interpreting ? 'Phiên dịch trực tiếp' : LIVE_ASSISTANT}</Label>
      <Label size={14} muted style={{ textAlign: 'center', lineHeight: 21 }}>
        {interpreting ? `Nói bằng ${sourceLabel} để nghe bản dịch bằng ${targetLabel}.`
          : 'Bạn có thể trò chuyện, yêu cầu dịch hoặc tạo giọng đọc.'}
      </Label>
    </View>}

    <Sheet visible={picker !== null} close={() => setPicker(null)} title={pickerTitle}>
      {picker === 'options' ? <>
        <Label size={12} muted>Giọng Gemini Live · đổi sau khi kết thúc phiên</Label>
        <View style={[styles.optionList, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {LIVE_VOICES.map(item => <Pressable key={item.id} accessibilityRole="radio" aria-checked={preferences.voice === item.id}
            accessibilityLabel={liveVoiceLabel(item.id)} onPress={() => { haptic(); setPreferences(previous => ({ ...previous, voice: item.id })); setPicker(null); }}
            style={[styles.option, preferences.voice === item.id && { backgroundColor: colors.blueSoft }]}>
            <Label size={15} style={{ flex: 1 }}>{liveVoiceLabel(item.id)}</Label>
            {preferences.voice === item.id && <Icon name="check" size={18} color={colors.blue} />}
          </Pressable>)}
        </View>
        <Label size={13} weight="600">Ngữ cảnh cho phiên</Label>
        <TextInput multiline value={contextDraft} maxLength={MAX_LIVE_CONTEXT} onChangeText={setContextDraft}
          accessibilityLabel="Ngữ cảnh cho phiên Live" placeholder="Cuộc họp về…; tên riêng: Minh, HCMUTE, Shopee…" placeholderTextColor={colors.faint}
          style={[styles.contextInput, { backgroundColor: colors.raised, borderColor: colors.line, color: colors.text }]} />
        <Label size={12} muted>{contextDraft.length}/{MAX_LIVE_CONTEXT} · Giúp {LIVE_ASSISTANT} hiểu tên riêng và thuật ngữ. Ngữ cảnh được gửi khi mở phiên kế tiếp.</Label>
        <Action primary disabled={busy} onPress={() => {
          setPreferences(previous => ({ ...previous, context: contextDraft.replace(/\s+/g, ' ').trim().slice(0, MAX_LIVE_CONTEXT) }));
          setPicker(null);
        }}>Lưu ngữ cảnh</Action>
      </> : <>
        <Label size={12} muted>{picker === 'target' && live ? 'Có thể đổi giữa phiên; ngữ cảnh cuộc trò chuyện vẫn được giữ.' : 'Chọn một ngôn ngữ.'}</Label>
        <View style={[styles.optionList, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          {LIVE_LANGUAGES.map(item => {
            const waiting = picker === 'source' && live;
            const selected = picker === 'source' ? inputLang === item.code : preferences.targetLang === item.code;
            return <Pressable key={item.code} accessibilityRole="radio" aria-checked={selected} accessibilityLabel={item.label} disabled={waiting}
              onPress={() => {
                haptic();
                if (picker === 'source' || picker === 'target') changeLanguage(picker, item.code);
                setPicker(null);
              }}
              style={[styles.option, selected && { backgroundColor: colors.blueSoft }]}>
              <Label size={15} style={{ flex: 1 }}>{item.label}</Label>
              {selected && <Icon name="check" size={18} color={colors.blue} />}
            </Pressable>;
          })}
        </View>
      </>}
    </Sheet>
  </Page>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stage: { borderRadius: 28, padding: 16, gap: 14, alignItems: 'stretch' },
  segment: { flexDirection: 'row', padding: 4, borderRadius: 999, gap: 4,
    backgroundColor: 'rgba(120,140,160,0.12)' },
  segmentItem: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  disabled: { opacity: 0.55 },
  orbWrap: { alignItems: 'center', justifyContent: 'center', height: 208, marginVertical: 2 },
  halo: { position: 'absolute', width: 214, height: 214, borderRadius: 107, overflow: 'hidden', opacity: 0.5 },
  orb: { width: 172, height: 172, borderRadius: 86, overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderCurve: 'continuous', shadowColor: '#1d5d8e', shadowOpacity: 0.25, shadowRadius: 22, shadowOffset: { width: 0, height: 12 } },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 76 },
  bar: { width: 6, height: 64, borderRadius: 999, opacity: 0.88 },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 22 },
  budget: { position: 'absolute', right: 2, fontVariant: ['tabular-nums'] },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  langChip: { flex: 1, minWidth: 0, minHeight: 56, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center', gap: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  action: { flex: 1, maxWidth: 240 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, borderWidth: 1 },
  optionsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  transcriptHead: { marginTop: 4 },
  notice: { padding: 10, borderRadius: 14, overflow: 'hidden' },
  turns: { gap: 10 },
  turn: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 4 },
  chatUser: { alignSelf: 'flex-end', maxWidth: '86%', borderBottomRightRadius: 6 },
  chatAssistant: { alignSelf: 'flex-start', maxWidth: '86%', borderBottomLeftRadius: 6 },
  playback: { width: '100%', maxWidth: 1016, alignSelf: 'center', paddingHorizontal: 12, paddingBottom: 6 },
  partial: { borderStyle: 'dashed' },
  empty: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 22, gap: 10, alignItems: 'center' },
  optionList: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 10 },
  contextInput: { minHeight: 96, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 12, fontSize: 15, textAlignVertical: 'top' },
});
