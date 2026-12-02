import { View } from 'react-native';
import { Label } from './ui';
import { GlassSlider, GlassSwitch } from './GlassControls';
import { useStudio } from '../state/Studio';
import { stabilityFromTemperature, temperatureFromStability, type VoiceCloneSettings } from '../../../shared/voice-clone';

export default function VoiceCloneControls({ value, onChange }: { value: VoiceCloneSettings; onChange: (next: VoiceCloneSettings) => void }) {
  const { colors } = useStudio();
  const toggle = (key: 'denoise' | 'useRefCodes', label: string) => <View style={{ minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Label size={14} style={{ flex: 1 }}>{label}</Label>
    <GlassSwitch label={label} value={value[key]} onChange={checked => onChange({ ...value, [key]: checked })} />
  </View>;
  const stability = stabilityFromTemperature(value.temperature);
  return <View style={{ gap: 2, paddingVertical: 4 }}>
    {toggle('useRefCodes', 'Giữ ngữ điệu mẫu')}
    {toggle('denoise', 'Lọc tiếng nền')}
    <View style={{ gap: 4, paddingVertical: 8 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Label size={14} weight="500">Độ ổn định</Label><Label size={13} style={{ color: colors.blue }}>{stability}%</Label></View>
      <GlassSlider label="Độ ổn định" min={0} max={100} step={5} value={stability}
        onChange={next => onChange({ ...value, temperature: temperatureFromStability(next) })} />
    </View>
  </View>;
}
