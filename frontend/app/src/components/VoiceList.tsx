import { useIsFocused } from 'expo-router';
import { geminiVoiceSampleHint, unavailableVoiceSample, VOICE_SAMPLE_MAX_SECONDS, voiceSampleUrl } from '../../../shared/voice-preview';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { Action, Icon, Label, Empty, SearchField } from './ui';
import { useStudio } from '../state/Studio';
import { useTheme } from '../state/Theme';
import { useGrowingList } from './layout';
import { usePlayback } from '../state/Playback';
import { languageNames, normalize } from '../lib/model';
import { API_BASE, DEMO } from '../lib/api';
import ProviderPicker from './ProviderPicker';
import VoiceCloneManager from './VoiceCloneManager';
import { voiceGender, type CatalogVoice } from '../../../shared/voices';
import { useLayout } from '../hooks/useLayout';
import { Touch } from './Touch';

type Voice = CatalogVoice & { lang: string };
type VoiceActions = { choose: (voice: Voice) => void; preview: (voice: Voice, previewing: boolean) => void; save: (voice: Voice, saved: boolean) => void };
const VoiceRow = memo(function VoiceRow({ voice: v, compact, saved, selected, waiting, previewing, playable, actions }: {
  voice: Voice; compact: boolean; saved: boolean; selected: boolean; waiting: boolean; previewing: boolean; playable: boolean; actions: RefObject<VoiceActions>;
}) {
  const { colors } = useTheme();
  const name = v.name ?? v.id;
  const language = languageNames[v.lang] ?? v.lang;
  return <View style={[styles.voice, { backgroundColor: selected ? colors.blueSoft : colors.surface }]}>
    <Touch accessibilityRole="button" accessibilityLabel={`Chọn giọng ${name}, ${language}`} aria-pressed={selected} accessibilityState={{ selected }}
      onPress={() => actions.current.choose(v)} style={styles.voiceSelect}>
      <View style={[styles.avatar, { backgroundColor: selected ? colors.surface : colors.raised }]}>
        <Label size={17} weight="600" style={{ color: selected ? colors.blue : colors.secondary }}>{name.charAt(0)}</Label>
      </View>
      <View style={styles.voiceText}>
        <Label size={16} weight="600" lines={2}>{name}</Label>
        <Label size={12} muted lines={2}>{language} · {v.description ?? voiceGender(v.gender)}{v.styles?.length ? ' · Có sắc thái' : ''}</Label>
      </View>
      {selected && <Icon name="check" color={colors.blue} size={15} />}
    </Touch>
    <View style={[styles.voiceActions, compact && { flexDirection: 'column' }]}>
      {playable && <Touch accessibilityRole="button" onPress={() => actions.current.preview(v, previewing)} style={styles.voiceAction}
        accessibilityLabel={waiting ? `Dừng chờ giọng ${name}` : previewing ? `Dừng nghe giọng ${name}` : `Nghe thử giọng ${name}`}>
        {waiting ? <ActivityIndicator color={colors.blue} /> : <Icon name={previewing ? 'stop' : 'play'} size={16} color={colors.blue} />}</Touch>}
      <Touch accessibilityRole="button" aria-pressed={saved} accessibilityLabel={saved ? `Bỏ lưu giọng ${name}` : `Lưu giọng ${name}`} style={styles.voiceAction}
        onPress={() => actions.current.save(v, saved)}>
        <Icon name={saved ? 'heartFill' : 'heart'} size={20} color={saved ? colors.blue : colors.secondary} /></Touch>
    </View>
  </View>;
});

export default function VoiceList({ onSelect, selected, onlyLanguage, showProvider = true, translation = false }: { onSelect?: (lang: string, id: string) => void; selected?: { lang: string; voice: string }; onlyLanguage?: string; showProvider?: boolean; translation?: boolean }) {
  const studio = useStudio();
  const { compact } = useLayout();
  const { colors } = useTheme();
  const { active, lang, voice, selectVoice, preferences, updatePreferences, haptic, loadingVoices, voiceError, reloadVoices } = studio;
  const [languages, provider] = translation
    ? [studio.translationLanguages, studio.translationProvider] : [studio.languages, studio.provider];
  const { current, playing, loading, play, stop } = usePlayback();
  const samplePlayer = useAudioPlayer(null);
  const sampleStatus = useAudioPlayerStatus(samplePlayer);
  const [sampleKey, setSampleKey] = useState('');
  const [devicePreview, setDevicePreview] = useState('');
  const [error, setError] = useState('');
  const focused = useIsFocused();
  const stopSample = useCallback(() => { samplePlayer.pause(); samplePlayer.replace(null); }, [samplePlayer]);
  useEffect(() => () => {
    stopSample();
    setSampleKey('');
    setDevicePreview('');
    setError('');
  }, [provider, focused, active, stopSample]);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      stopSample();
      setSampleKey('');
    }, 0);
    return () => clearTimeout(timer);
  }, [playing, stopSample]);
  useEffect(() => {
    if (!sampleKey) return;
    const finished = sampleStatus.error || sampleStatus.didJustFinish || sampleStatus.currentTime >= VOICE_SAMPLE_MAX_SECONDS;
    if (!finished && sampleStatus.isLoaded) return;
    const timer = setTimeout(() => {
      stopSample();
      setSampleKey('');
      if (sampleStatus.error || !finished) setError(unavailableVoiceSample);
    }, finished ? 0 : 8000);
    return () => clearTimeout(timer);
  }, [sampleKey, sampleStatus.error, sampleStatus.didJustFinish, sampleStatus.currentTime, sampleStatus.isLoaded, stopSample]);

  function listen(key: string, lang: string, voice: string) {
    if (!focused || !active) return;
    stopSample();
    setError('');
    setSampleKey('');
    if (sampleKey === key) return;
    const url = voiceSampleUrl(API_BASE, provider, lang, voice);
    if (!url) return;
    stop();
    try {
      samplePlayer.replace(url);
      samplePlayer.play();
      setSampleKey(key);
    } catch {
      setError(unavailableVoiceSample);
    }
  }
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState({ provider, value: 'all' });
  const filter = selection.provider === provider ? selection.value : 'all';
  const setFilter = (value: string) => setSelection({ provider, value });
  const all = useMemo(() => languages.filter(l => l.provider === provider && (!onlyLanguage || l.lang === onlyLanguage) &&
    (provider !== 'gemini' || filter === 'saved' || l.lang === (filter === 'all' ? onlyLanguage ?? lang : filter)))
    .flatMap(l => l.voices.map(v => ({ ...v, lang: l.lang }))),
    [languages, provider, onlyLanguage, filter, lang]);
  const filtered = all.filter(v => (filter === 'all' || (filter === 'saved' ? preferences.favorites.includes(`${v.lang}/${v.id}`) : v.lang === filter)) &&
    normalize(`${v.name ?? v.id} ${v.description ?? ''} ${languageNames[v.lang] ?? v.lang} ${voiceGender(v.gender)}`).includes(normalize(query)));
  const actions = useRef<VoiceActions>({ choose: () => {}, preview: () => {}, save: () => {} });
  useLayoutEffect(() => {
    actions.current = {
      choose: v => { if (!selected) selectVoice(v.lang, v.id); haptic(); onSelect?.(v.lang, v.id); },
      preview: (v, previewing) => {
        const key = `${v.lang}/${v.id}`;
        if (!DEMO) { listen(key, v.lang, v.id); return; }
        if (previewing) { stop(); return; }
        const text = v.lang.startsWith('vi') ? 'Xin chào, chúc bạn một ngày tốt lành.' : 'Hello. Welcome to the library.';
        setDevicePreview(key);
        void play({ jobId: `preview-${key}`, text, lang: v.lang, voice: v.id, speed: 1, status: 'DONE', audioUrl: null,
          charCount: text.length, createdAt: new Date().toISOString(), local: true });
      },
      save: (v, saved) => {
        const key = `${v.lang}/${v.id}`;
        updatePreferences({ favorites: saved ? preferences.favorites.filter(id => id !== key) : [...preferences.favorites, key] });
      },
    };
  });
  const visible = useGrowingList(filtered, 10, 20, `${provider}|${filter}|${query}`);
  if (showProvider && provider === 'vieneu' && !onlyLanguage && !DEMO) return <>
    <ProviderPicker />
    <VoiceCloneManager onChanged={reloadVoices} />
  </>;
  const filters = [{ id: 'all', title: 'Tất cả' }, { id: 'saved', title: 'Đã lưu' },
    ...languages.filter(l => !onlyLanguage || l.lang === onlyLanguage).map(l => ({ id: l.lang, title: languageNames[l.lang] ?? l.lang }))];
  return <>
    {showProvider && <ProviderPicker />}
    <SearchField label="Tìm giọng đọc" placeholder="Tìm tên giọng, ngôn ngữ…" value={query} onChange={setQuery} />
    <FlatList testID="voice-filters" horizontal data={filters} keyExtractor={item => item.id} initialNumToRender={8} extraData={filter}
      style={{ flexGrow: 0, flexShrink: 0 }} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      renderItem={({ item }) => <Touch accessibilityRole="button" aria-pressed={filter === item.id} accessibilityState={{ selected: filter === item.id }} onPress={() => setFilter(item.id)}
        style={[styles.chip, { backgroundColor: filter === item.id ? colors.text : colors.raised }]}><Label size={14} weight="500"
        style={{ color: filter === item.id ? colors.bg : colors.secondary }}>{item.title}</Label></Touch>} />
    {DEMO && <Label muted size={12}>Nghe thử bằng giọng trên thiết bị.</Label>}
    {!DEMO && provider === 'gemini' && <Label muted size={12}>{geminiVoiceSampleHint}</Label>}
    {loadingVoices && <View style={{ alignItems: 'center', gap: 12, padding: 24 }}><ActivityIndicator color={colors.blue} /><Label muted>Đang tải giọng đọc…</Label></View>}
    {!!voiceError && <><Empty icon="mic" title="Chưa tải được giọng đọc" detail={voiceError} /><Action onPress={() => void reloadVoices()}>Tải lại giọng đọc</Action></>}
    {!loadingVoices && !voiceError && filtered.length === 0 && <Empty icon="mic" title="Không tìm thấy giọng" detail={filter === 'saved' ? 'Chạm trái tim để lưu giọng.' : 'Thử tên hoặc ngôn ngữ khác.'} />}
    {!!error && <Label style={{ color: colors.danger }}>{error}</Label>}
    <View style={styles.list}>{visible.map(v => {
      const key = `${v.lang}/${v.id}`;
      const previewing = sampleKey === key || (devicePreview === key && current?.jobId === `preview-${key}` && (playing || loading));
      return <VoiceRow key={key} voice={v} compact={compact} saved={preferences.favorites.includes(key)}
        selected={(selected?.lang ?? lang) === v.lang && (selected?.voice ?? voice) === v.id}
        waiting={sampleKey === key && !sampleStatus.isLoaded} previewing={previewing}
        playable={DEMO || !!voiceSampleUrl(API_BASE, provider, v.lang, v.id)} actions={actions} />;
    })}</View>
  </>;
}
const styles = StyleSheet.create({
  list: { gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', borderRadius: 22, paddingHorizontal: 17, paddingVertical: 12 },
  voice: { borderCurve: 'continuous', borderRadius: 19, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 2 },
  voiceSelect: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 60, paddingVertical: 8 },
  voiceText: { flex: 1, minWidth: 0, gap: 3 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  voiceActions: { flexDirection: 'row', flexShrink: 0 },
  voiceAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
