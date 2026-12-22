import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { router, useIsFocused, useNavigation, type Href } from 'expo-router';
import { catalogCounts, greeting } from '../../../../shared/overview';
import { Page } from '../../components/layout';
import { Action, Circle, Icon, Label, Section, type IconName } from '../../components/ui';
import CreateCard from '../../components/CreateCard';
import { useStudio } from '../../state/Studio';
import { useTheme } from '../../state/Theme';
import { usePlayback } from '../../state/Playback';
import { useLayout } from '../../hooks/useLayout';
import { date, languageNames, number, recordingStatus, samples } from '../../lib/model';
import { Touch } from '../../components/Touch';

const tools: { title: string; icon: IconName; route: Href }[] = [
  { title: 'Dịch và đọc', icon: 'translate', route: { pathname: '/compose', params: { mode: 'translation' } } },
  { title: 'Live', icon: 'live', route: '/live' },
  { title: 'Chọn giọng đọc', icon: 'mic', route: '/voices' },
  { title: 'Audio Truyện', icon: 'book', route: '/audiobooks' },
];

function HomeHeading() {
  const { colors, isDark, updatePreferences, active } = useStudio();
  const { compact, fontScale } = useLayout();
  const [hour, setHour] = useState(() => new Date().getHours());
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || !active) return;
    const update = () => setHour(new Date().getHours());
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [focused, active]);
  const small = compact || fontScale > 1.15;
  return <View style={styles.brand}>
    <Image accessibilityLabel="HCMUTE" source={require('../../../assets/brand/hcmute.png')} style={styles.logo} resizeMode="contain" />
    <View style={styles.fill}>
      <Label weight="800" size={small ? 22 : 26} maxScale={1.25} style={styles.wordmark}>TTS <Text style={{ color: colors.blue }}>Studio</Text></Label>
      <Label size={small ? 12 : 14} muted>{greeting(hour)}, <Text style={{ color: colors.text, fontWeight: '600' }}>Nhóm 4</Text></Label>
    </View>
    <Circle size={44} name={isDark ? 'sun' : 'moon'} label={isDark ? 'Bật chế độ sáng' : 'Bật chế độ tối'}
      onPress={() => updatePreferences({ theme: isDark ? 'light' : 'dark' })} />
    <Circle size={44} name="settings" label="Mở cài đặt" onPress={() => router.push('/settings')} />
  </View>;
}

function Totals() {
  const { colors, history, cursor, historyState, allLanguages } = useStudio();
  const counts = useMemo(() => catalogCounts(allLanguages), [allLanguages]);
  const metrics = [
    { title: 'Bản thu', value: history.length || historyState === 'ready' ? number(history.length) + (cursor ? '+' : '') : '—' },
    { title: 'Giọng đọc', value: counts.voices === undefined ? '—' : number(counts.voices) },
    { title: 'Ngôn ngữ', value: counts.languages === undefined ? '—' : number(counts.languages), accent: true },
  ];
  return <View style={styles.metrics}>
    {metrics.map(({ title, value, accent }) => <View key={title} style={styles.fill}>
      <Label muted size={14} weight="500">{title}</Label>
      <Label weight="700" size={26} style={[styles.value, accent && { color: colors.blue }]}>{value}</Label>
    </View>)}
  </View>;
}

function Shortcuts({ items }: { items: { title: string; icon: IconName; open: () => void }[] }) {
  const { colors } = useTheme();
  return <View style={[styles.panel, { backgroundColor: colors.surface }]}>
    {items.map(({ title, icon, open }, index) =>
      <Touch key={title} accessibilityRole="button" onPress={open}
        row style={styles.row}>
        <View style={[styles.tile, { backgroundColor: colors.blueSoft }]}><Icon name={icon} color={colors.blue} size={19} /></View>
        <View style={[styles.line, { borderColor: colors.line, borderTopWidth: index ? StyleSheet.hairlineWidth : 0 }]}>
          <Label weight="600" style={styles.fill}>{title}</Label><Icon name="next" size={14} color={colors.faint} />
        </View>
      </Touch>)}
  </View>;
}

export default function Home() {
  const navigation = useNavigation();
  const { colors, history, historyState, refresh, refreshing, setDraft } = useStudio();
  const { play } = usePlayback();
  return <Page tabs title="Trang chủ" heading={<HomeHeading />}>
    <CreateCard />
    <Totals />
    <View style={styles.group}>
      <Section title="Công cụ" />
      <Shortcuts items={tools.map(tool => ({ ...tool, open: () => router.navigate(tool.route) }))} />
    </View>
    <View style={styles.group}>
      <Section title="Bản thu gần đây" action="Xem tất cả" onPress={() => router.navigate('/library')} />
      <View style={[styles.panel, { backgroundColor: colors.surface }]}>
        {history.length > 0 ? history.slice(0, 3).map((record, index) => {
          const title = record.title || record.text;
          const playable = record.status === 'DONE';
          return <Touch key={record.jobId} accessibilityRole={playable ? 'button' : undefined}
            accessibilityLabel={playable ? `Phát: ${title}` : undefined} disabled={!playable}
            onPress={() => { void play(record).then(opened => { if (opened && navigation.isFocused()) router.push('/recording'); }); }}
            row style={styles.row}>
            <View style={[styles.tile, { borderRadius: 18, backgroundColor: playable ? colors.blueSoft : colors.raised }]}>
              <Icon name={playable ? 'play' : record.status === 'FAILED' ? 'alert' : 'clock'} size={16}
                color={playable ? colors.blue : record.status === 'FAILED' ? colors.danger : colors.orange} />
            </View>
            <View style={[styles.line, { borderColor: colors.line, borderTopWidth: index ? StyleSheet.hairlineWidth : 0 }]}>
              <View style={styles.fill}>
                <Label weight="600" lines={1}>{title}</Label>
                <Label size={13} muted lines={1}>{languageNames[record.lang] ?? record.lang}</Label>
              </View>
              <Label size={12} muted style={styles.recordMeta}>{record.status === 'DONE' ? date(record.createdAt) : recordingStatus[record.status]}</Label>
            </View>
          </Touch>;
        }) : (
          <View style={styles.placeholder} accessibilityLiveRegion="polite">
            {(historyState === 'loading' || refreshing) && <ActivityIndicator color={colors.blue} />}
            <Label muted size={14}>{historyState === 'loading' || refreshing ? 'Đang tải bản thu…'
              : historyState === 'error' ? 'Chưa tải được bản thu.' : 'Chưa có bản thu'}</Label>
            {historyState === 'error' && !refreshing && <Action onPress={() => void refresh()}>Thử lại</Action>}
          </View>
        )}
      </View>
    </View>
    {!history.length && historyState === 'ready' && <View style={styles.group}>
      <Section title="Văn bản mẫu" />
      <Shortcuts items={samples.map(sample => ({ ...sample, open: () => { setDraft(sample.text); router.push('/compose'); } }))} />
    </View>}
  </Page>;
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10, paddingBottom: 6 },
  logo: { width: 38, height: 48 },
  wordmark: { letterSpacing: -1, lineHeight: 34 },
  fill: { flex: 1, minWidth: 0 },
  metrics: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 4, gap: 8 },
  value: { letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  group: { gap: 10 },
  panel: { borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden' },
  row: { paddingLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flex: 1, minWidth: 0, minHeight: 57, paddingVertical: 10, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  tile: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  recordMeta: { maxWidth: '36%', textAlign: 'right' },
  placeholder: { minHeight: 78, justifyContent: 'center', alignItems: 'center', gap: 8, padding: 12 },
});
