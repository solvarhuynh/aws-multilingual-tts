import Slider from '@react-native-community/slider';
import { Switch, View } from 'react-native';
import { Label } from './ui';
import { useStudio } from '../state/Studio';
import { stabilityFromTemperature, temperatureFromStability, type VoiceCloneSettings } from '../../../shared/voice-clone';

export default function VoiceCloneControls({ value, onChange }: { value: VoiceCloneSettings; onChange: (next: VoiceCloneSettings) => void }) {
  const { colors } = useStudio();
  const toggle = (key: 'denoise' | 'useRefCodes', label: string) => <View style={{ minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Label size={14} style={{ flex: 1 }}>{label}</Label>
    <Switch accessibilityLabel={label} value={value[key]} trackColor={{ true: colors.blue }}
      onValueChange={checked => onChange({ ...value, [key]: checked })} />
  </View>;
  const stability = stabilityFromTemperature(value.temperature);
  return <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderColor: colors.line }}>
    {toggle('useRefCodes', 'Giữ ngữ điệu mẫu')}
    {toggle('denoise', 'Lọc tiếng nền')}
    <View style={{ gap: 4, paddingVertical: 8 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Label size={14} weight="500">Độ ổn định</Label><Label size={13} style={{ color: colors.blue }}>{stability}%</Label></View>
      <Slider accessibilityLabel="Độ ổn định" minimumValue={0} maximumValue={100} step={5} value={stability} minimumTrackTintColor={colors.blue} maximumTrackTintColor={colors.line}
        thumbTintColor={colors.blue} onValueChange={next => onChange({ ...value, temperature: temperatureFromStability(next) })} />
    </View>
  </View>;
}
