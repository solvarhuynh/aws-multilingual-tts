import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { router, useNavigation, type Href } from 'expo-router';
import { Page } from '../../components/layout';
import { Action, Icon, Label, Section, type IconName } from '../../components/ui';
import CreateCard from '../../components/CreateCard';
import { useStudio } from '../../state/Studio';
import { usePlayback } from '../../state/Playback';
import { date, languageNames, recordingStatus, samples } from '../../lib/model';

const tools: { title: string; icon: IconName; route: Href }[] = [
  { title: 'Dịch và đọc', icon: 'translate', route: { pathname: '/compose', params: { mode: 'translation' } } },
  { title: 'Chọn giọng đọc', icon: 'mic', route: '/voices' },
  { title: 'Audio Truyện', icon: 'book', route: '/audiobooks' },
];

export default function Home() {
  const navigation = useNavigation();
  const { colors, isDark, history, historyState, refresh, refreshing, setDraft } = useStudio();
  const { play } = usePlayback();
  return <Page tabs title="Trang chủ">
    <View style={styles.brand} accessibilityLabel="HCMUTE hợp tác cùng AWS">
      <Image source={require('../../../assets/brand/hcmute.png')} style={styles.hcmute} resizeMode="contain" />
      <View style={{ width: 1, height: 26, backgroundColor: colors.line }} />
      <View style={styles.aws}>
        <Image source={require('../../../assets/brand/aws.webp')} style={styles.aws} resizeMode="contain" />
        {isDark && <View pointerEvents="none" style={styles.awsWord}><Image source={require('../../../assets/brand/aws.webp')}
          style={[styles.aws, { tintColor: '#F4F6F8' }]} resizeMode="contain" /></View>}
      </View>
      <View style={{ flex: 1 }} /><Label size={13} weight="500" muted>Nhóm 5</Label>
    </View>
    <CreateCard />

    <View style={styles.group}>
      <Section title="Công cụ" />
      <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {tools.map(({ title, icon, route }, index) =>
          <Pressable key={title} accessibilityRole="button" onPress={() => router.navigate(route)}
            style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent',
              borderColor: colors.line, borderTopWidth: index ? StyleSheet.hairlineWidth : 0 }]}>
            <Icon name={icon} color={route === '/audiobooks' ? colors.orange : colors.blue} size={20} />
            <Label weight="500" style={styles.rowText}>{title}</Label>
            <Icon name="next" size={13} color={colors.secondary} />
          </Pressable>)}
      </View>
    </View>

    <View style={styles.group}>
      <Section title="Bản thu gần đây" action="Xem tất cả" onPress={() => router.navigate('/library')} />
      <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {history.length > 0 ? history.slice(0, 3).map((record, index) => {
          const title = record.title || record.text;
          const playable = record.status === 'DONE';
          return <Pressable key={record.jobId} accessibilityRole={playable ? 'button' : undefined}
            accessibilityLabel={playable ? `Phát: ${title}` : undefined} disabled={!playable}
            onPress={() => { void play(record).then(opened => { if (opened && navigation.isFocused()) router.push('/recording'); }); }}
            style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.raised : 'transparent',
              borderColor: colors.line, borderTopWidth: index ? StyleSheet.hairlineWidth : 0 }]}>
            <Icon name={playable ? 'play' : record.status === 'FAILED' ? 'alert' : 'clock'} size={17}
              color={playable ? colors.blue : record.status === 'FAILED' ? colors.danger : colors.orange} />
            <View style={styles.rowText}>
              <Label weight="600" lines={1}>{title}</Label>
              <Label size={12} muted lines={1}>{languageNames[record.lang] ?? record.lang}</Label>
            </View>
            <Label size={12} muted style={styles.recordMeta}>{record.status === 'DONE' ? date(record.createdAt) : recordingStatus[record.status]}</Label>
          </Pressable>;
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
      <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {samples.map((sample, index) => <Pressable key={sample.title} accessibilityRole="button"
          onPress={() => { setDraft(sample.text); router.push('/compose'); }}
          style={({ pressed }) => [styles.row, { borderColor: colors.line, borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
            backgroundColor: pressed ? colors.raised : 'transparent' }]}>
          <Icon name={sample.icon} color={colors.blue} size={20} />
          <Label weight="500" style={styles.rowText}>{sample.title}</Label>
          <Icon name="next" size={13} color={colors.secondary} />
        </Pressable>)}
      </View>
    </View>}
  </Page>;
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: -6 },
  hcmute: { width: 39, height: 49 }, aws: { width: 60, height: 38 },
  awsWord: { position: 'absolute', top: 0, left: 0, right: 0, height: 22, overflow: 'hidden' },
  group: { gap: 8 },
  panel: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { minHeight: 52, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  recordMeta: { maxWidth: '36%', textAlign: 'right' },
  placeholder: { minHeight: 84, justifyContent: 'center', alignItems: 'center', gap: 8, padding: 12 },
});
