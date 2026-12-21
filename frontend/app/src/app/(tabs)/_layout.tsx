import { Tabs } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import TabBar from '../../components/TabBar';
import { useStudio } from '../../state/Studio';
import { BlurScene } from '../../components/BlurScene';
import PlaybackBar from '../../components/PlaybackBar';
import { usePlayback } from '../../state/Playback';

const routes = [
  ['index', 'Trang chủ', 'house.fill'],
  ['voices', 'Giọng đọc', 'waveform'],
  ['tools', 'Công cụ', 'square.grid.2x2.fill'],
  ['library', 'Bản thu', 'rectangle.stack.fill'],
] as const;

function NativePlaybackBar() {
  const placement = NativeTabs.BottomAccessory.usePlacement();
  return <PlaybackBar nativeAccessory inline={placement === 'inline'} />;
}

export default function TabLayout() {
  const { colors, reducedMotion, isDark } = useStudio();
  const { current } = usePlayback();
  if (Platform.OS === 'ios') return <NativeTabs
    tintColor={colors.blue}
    iconColor={{ default: colors.text, selected: colors.blue }}
    labelStyle={{ default: { color: colors.text }, selected: { color: colors.blue } }}
    backgroundColor={reducedMotion ? colors.surface : colors.dock}
    blurEffect={reducedMotion ? 'none' : isDark ? 'systemMaterialDark' : 'systemMaterialLight'}
    shadowColor={colors.glassLine}
    indicatorColor={colors.indicator}
    disableTransparentOnScrollEdge>
    {routes.map(([name, label, icon]) => <NativeTabs.Trigger key={name} name={name}
      contentStyle={{ backgroundColor: colors.bg }}>
      <NativeTabs.Trigger.Icon sf={icon} />
      <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
    </NativeTabs.Trigger>)}
    {current && <NativeTabs.BottomAccessory><NativePlaybackBar /></NativeTabs.BottomAccessory>}
  </NativeTabs>;
  return <BlurScene><Tabs tabBar={props => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg }, animation: reducedMotion ? 'none' : 'fade' }}>
    <Tabs.Screen name="index" options={{ title: 'Trang chủ' }} />
    <Tabs.Screen name="voices" options={{ title: 'Giọng đọc' }} />
    <Tabs.Screen name="tools" options={{ title: 'Công cụ' }} />
    <Tabs.Screen name="library" options={{ title: 'Bản thu' }} />
  </Tabs></BlurScene>;
}
