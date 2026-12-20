import { useIsFocused } from 'expo-router';
import { previewNotice, voicePreview } from '../../../shared/voice-preview';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Action, Icon, Label, Empty, SearchField } from './ui';
import { useStudio } from '../state/Studio';
import { usePlayback } from '../state/Playback';
import { languageNames, normalize } from '../lib/model';
import { api, DEMO } from '../lib/api';
import ProviderPicker from './ProviderPicker';
import VoiceCloneManager from './VoiceCloneManager';
import { voiceGender } from '../../../shared/voices';
import { useLayout } from '../hooks/useLayout';

export default function VoiceList({ onSelect, selected, onlyLanguage, showProvider = true, translation = false }: { onSelect?: (lang: string, id: string) => void; selected?: { lang: string; voice: string }; onlyLanguage?: string; showProvider?: boolean; translation?: boolean }) {
  const studio = useStudio();
  const { compact } = useLayout();
  const { colors, lang, voice, selectVoice, preferences, updatePreferences, haptic, loadingVoices, voiceError, reloadVoices } = studio;
  const [languages, provider] = translation
    ? [studio.translationLanguages, studio.translationProvider] : [studio.languages, studio.provider];
  const { current, playing, loading, play, stop } = usePlayback();
  const pending = useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<{ key: string; id?: string }>();
  const [error, setError] = useState('');
  const focused = useIsFocused();
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
    setPreview(undefined);
    setError('');
  }, [provider, focused]);

  function listen(key: string, lang: string, voice: string) {
    if (pending.current) return;
    const start = async () => {
      const request = pending.current = new AbortController();
      setError('');
      setPreview({ key });
      try {
        const record = await voicePreview(api, { lang, voice, provider }, request.signal);
        if (!record || request.signal.aborted) return;
        setPreview({ key, id: record.jobId });
        await play(record);
      } catch (cause) {
        if (!request.signal.aborted) {
          setPreview(undefined);
          setError(cause instanceof Error ? cause.message : 'Không thể nghe thử.');
        }
      } finally {
        if (pending.current === request) pending.current = null;
      }
    };
    if (Platform.OS === 'web') { if (window.confirm(previewNotice)) void start(); }
    else Alert.alert('Nghe thử', previewNotice, [{ text: 'Hủy', style: 'cancel' }, { text: 'Tạo và nghe', onPress: () => void start() }]);
  }
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState({ provider, value: 'all' });
  const filter = selection.provider === provider ? selection.value : 'all';
  const setFilter = (value: string) => setSelection({ provider, value });
  const all = languages.filter(l => l.provider === provider && (!onlyLanguage || l.lang === onlyLanguage) &&
    (provider !== 'gemini' || filter === 'saved' || l.lang === (filter === 'all' ? onlyLanguage ?? lang : filter)))
    .flatMap(l => l.voices.map(v => ({ ...v, lang: l.lang })));
  const filtered = all.filter(v => (filter === 'all' || (filter === 'saved' ? preferences.favorites.includes(`${v.lang}/${v.id}`) : v.lang === filter)) &&
    normalize(`${v.name ?? v.id} ${v.description ?? ''} ${languageNames[v.lang] ?? v.lang} ${voiceGender(v.gender)}`).includes(normalize(query)));
  if (showProvider && provider === 'vieneu' && !onlyLanguage && !DEMO) return <>
    <ProviderPicker />
    <VoiceCloneManager onChanged={reloadVoices} />
  </>;
  return <>
    {showProvider && <ProviderPicker />}
    <SearchField label="Tìm giọng đọc" placeholder="Tìm tên giọng, ngôn ngữ…" value={query} onChange={setQuery} />
    <ScrollView testID="voice-filters" horizontal style={{ flexGrow: 0, flexShrink: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
      {[{ id: 'all', title: 'Tất cả' }, { id: 'saved', title: 'Đã lưu' }, ...languages.filter(l => !onlyLanguage || l.lang === onlyLanguage).map(l => ({ id: l.lang, title: languageNames[l.lang] ?? l.lang }))].map(item =>
        <Pressable key={item.id} accessibilityRole="button" aria-pressed={filter === item.id} accessibilityState={{ selected: filter === item.id }} onPress={() => setFilter(item.id)}
          style={[styles.chip, { backgroundColor: filter === item.id ? colors.text : colors.raised }]}><Label size={14} weight="500"
          style={{ color: filter === item.id ? colors.bg : colors.secondary }}>{item.title}</Label></Pressable>)}
    </ScrollView>
    {DEMO && <Label muted size={12}>Nghe thử bằng giọng trên thiết bị.</Label>}
    {loadingVoices && <View style={{ alignItems: 'center', gap: 12, padding: 24 }}><ActivityIndicator color={colors.blue} /><Label muted>Đang tải giọng đọc…</Label></View>}
    {!!voiceError && <><Empty icon="mic" title="Chưa tải được giọng đọc" detail={voiceError} /><Action onPress={() => void reloadVoices()}>Tải lại giọng đọc</Action></>}
    {!loadingVoices && !voiceError && filtered.length === 0 && <Empty icon="mic" title="Không tìm thấy giọng" detail={filter === 'saved' ? 'Chạm trái tim để lưu giọng.' : 'Thử tên hoặc ngôn ngữ khác.'} />}
    {!!error && <Label style={{ color: colors.danger }}>{error}</Label>}
    <View style={styles.list}>{filtered.map(v => {
      const key = `${v.lang}/${v.id}`;
      const name = v.name ?? v.id;
      const saved = preferences.favorites.includes(key);
      const isSelected = (selected?.lang ?? lang) === v.lang && (selected?.voice ?? voice) === v.id;
      const waiting = preview?.key === key && !preview.id;
      const previewing = preview?.key === key && !!preview.id && current?.jobId === preview.id && (playing || loading);
      const language = languageNames[v.lang] ?? v.lang;
      return <View key={key} style={[styles.voice, { backgroundColor: isSelected ? colors.blueSoft : colors.surface }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Chọn giọng ${name}, ${language}`} aria-pressed={isSelected} accessibilityState={{ selected: isSelected }}
          onPress={() => { if (!selected) selectVoice(v.lang, v.id); haptic(); onSelect?.(v.lang, v.id); }} style={styles.voiceSelect}>
          <View style={[styles.avatar, { backgroundColor: isSelected ? colors.surface : colors.raised }]}>
            <Label size={17} weight="600" style={{ color: isSelected ? colors.blue : colors.secondary }}>{name.charAt(0)}</Label>
          </View>
          <View style={styles.voiceText}>
            <Label size={16} weight="600" lines={2}>{name}</Label>
            <Label size={12} muted lines={2}>{language} · {v.description ?? voiceGender(v.gender)}{v.styles?.length ? ' · Có sắc thái' : ''}</Label>
          </View>
          {isSelected && <Icon name="check" color={colors.blue} size={15} />}
        </Pressable>
        <View style={[styles.voiceActions, compact && { flexDirection: 'column' }]}>
          {provider !== 'vieneu' && <Pressable accessibilityRole="button"
            accessibilityLabel={waiting ? `Dừng chờ giọng ${name}` : previewing ? `Dừng nghe giọng ${name}` : `Nghe thử giọng ${name}`} onPress={() => {
            if (previewing) { stop(); return; }
            if (waiting) { pending.current?.abort(); pending.current = null; setPreview(undefined); return; }
            if (!DEMO) { listen(key, v.lang, v.id); return; }
            const text = v.lang.startsWith('vi') ? 'Xin chào, chúc bạn một ngày tốt lành.' : 'Hello. Welcome to the library.';
            setPreview({ key, id: `preview-${key}` });
            void play({ jobId: `preview-${key}`, text, lang: v.lang, voice: v.id, speed: 1, status: 'DONE', audioUrl: null,
              charCount: text.length, createdAt: new Date().toISOString(), local: true });
          }} disabled={!!preview && !preview.id && !waiting} style={styles.voiceAction}>
            {waiting ? <ActivityIndicator color={colors.blue} /> : <Icon name={previewing ? 'stop' : 'play'} size={16} color={colors.blue} />}</Pressable>}
          <Pressable accessibilityRole="button" aria-pressed={saved} accessibilityLabel={saved ? `Bỏ lưu giọng ${name}` : `Lưu giọng ${name}`} style={styles.voiceAction}
            onPress={() => updatePreferences({ favorites: saved ? preferences.favorites.filter(id => id !== key) : [...preferences.favorites, key] })}>
            <Icon name={saved ? 'heartFill' : 'heart'} size={20} color={saved ? colors.blue : colors.secondary} /></Pressable>
        </View>
      </View>;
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
