import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, Label } from './ui';
import { usePlayback, usePlaybackProgress } from '../state/Playback';
import { useTheme } from '../state/Theme';
import { time } from '../lib/model';
import { Touch } from './Touch';

export default function PlaybackBar({ nativeAccessory = false, inline = false }: { nativeAccessory?: boolean; inline?: boolean }) {
  const { colors } = useTheme();
  const playback = usePlayback();
  const progress = usePlaybackProgress();
  if (!playback.current) return null;
  const content = <>
    {!inline && <Touch accessibilityRole="button" accessibilityLabel="Mở trình phát bản thu" onPress={() => router.push('/recording')}
      style={{ flex: 1, minWidth: 0, flexDirection: 'row', gap: 10, alignItems: 'center', padding: 4 }}>
      <View style={{ width: nativeAccessory ? 32 : 40, height: nativeAccessory ? 32 : 40, borderRadius: 12, backgroundColor: colors.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={playback.current.storyChapterId ? 'book' : 'wave'} size={21} color={colors.blue} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Label size={14} weight="600" lines={1} maxScale={1.2}>{playback.current.title || playback.current.text}</Label>
        <Label size={12} muted maxScale={1.2}>{time(progress.position)}{progress.total > 0 ? ` / ${time(progress.total)}` : ''}</Label>
      </View>
    </Touch>}
    <Touch accessibilityRole="button" accessibilityLabel={playback.playing ? 'Tạm dừng âm thanh' : 'Phát âm thanh'}
      disabled={playback.loading} onPress={() => void playback.toggle()} style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}>
      {playback.loading ? <ActivityIndicator color={colors.blue} /> : <Icon name={playback.playing ? 'pause' : 'play'} size={23} />}
    </Touch>
    {!nativeAccessory && <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: 25, right: 25, height: 2, backgroundColor: colors.line }}>
      <View style={{ height: 2, width: `${progress.total ? Math.min(100, progress.position / progress.total * 100) : 0}%`, backgroundColor: colors.blue }} />
    </View>}
  </>;
  // iOS owns the accessory height and glass; a second capsule overflows its frame.
  return nativeAccessory
    ? <View style={{ flex: 1, minHeight: 0, overflow: 'hidden', paddingHorizontal: inline ? 0 : 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>{content}</View>
    : <Glass style={{ borderRadius: 30, overflow: 'hidden', padding: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>{content}</Glass>;
}
