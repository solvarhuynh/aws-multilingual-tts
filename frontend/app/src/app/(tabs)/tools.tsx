import { Page } from '../../components/layout';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Icon, Label, type IconName } from '../../components/ui';
import { useStudio } from '../../state/Studio';

const tools: { title: string; icon: IconName; mode: string }[] = [
  { title: 'Tạo giọng đọc', icon: 'wave', mode: 'speech' },
  { title: 'Dịch và đọc', icon: 'translate', mode: 'translation' },
];
export default function Tools() {
  const { colors } = useStudio();
  return <Page tabs title="Công cụ">
    {tools.map(tool => <Pressable key={tool.mode} accessibilityRole="button" onPress={() => router.push({ pathname: '/compose', params: { mode: tool.mode } })}
      style={[styles.tool, { backgroundColor: colors.surface }]}>
      <View style={[styles.art, { backgroundColor: colors.blueSoft }]}><Icon name={tool.icon} color={colors.blue} size={27} /></View>
      <View style={{ flex: 1 }}><Label size={19} weight="600">{tool.title}</Label></View>
      <Icon name="next" size={17} color={colors.secondary} />
    </Pressable>)}
    <Pressable accessibilityRole="button" onPress={() => router.push('/live')}
      style={[styles.tool, { backgroundColor: colors.surface }]}>
      <View style={[styles.art, { backgroundColor: colors.blueSoft }]}><Icon name="mic" color={colors.blue} size={27} /></View>
      <View style={{ flex: 1 }}><Label size={19} weight="600">Live</Label><Label size={13} muted>Phiên dịch và trò chuyện bằng giọng nói trực tiếp</Label></View>
      <Icon name="next" size={17} color={colors.secondary} />
    </Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/audiobooks')}
      style={[styles.tool, { backgroundColor: colors.surface }]}>
      <View style={[styles.art, { backgroundColor: colors.blueSoft }]}><Icon name="book" color={colors.blue} size={27} /></View>
      <View style={{ flex: 1 }}><Label size={19} weight="600">Audio Truyện</Label></View>
      <Icon name="next" size={17} color={colors.secondary} />
    </Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push('/help')} style={styles.row}>
      <Icon name="help" size={25} color={colors.secondary} /><Label style={{ flex: 1 }} weight="500">Hướng dẫn</Label><Icon name="next" size={16} color={colors.secondary} /></Pressable>
  </Page>;
}
const styles = StyleSheet.create({
  tool: { minHeight: 72, borderRadius: 22, borderCurve: 'continuous', flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12 },
  art: { width: 46, height: 46, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 54, paddingHorizontal: 12 },
});
