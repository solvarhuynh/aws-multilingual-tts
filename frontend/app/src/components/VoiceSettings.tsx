import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { DEFAULT_SPEED, MAX_SPEED, MIN_SPEED, type EditorMode } from '../lib/model';
import { useStudio } from '../state/Studio';
import { DEFAULT_VOICE_CLONE } from '../../../shared/voice-clone';
import { providerName } from '../../../shared/voices';
import ProviderPicker from './ProviderPicker';
import VoiceCloneControls from './VoiceCloneControls';
import { Icon, Label } from './ui';
import { GlassSlider, GlassSwitch } from './GlassControls';

function Rate({ label, value, min, max, step, onChange }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void;
}) {
  const { colors } = useStudio();
  return <View style={styles.rate}>
    <View style={styles.line}>
      <Label size={15} weight="500" style={styles.fill}>{label}</Label>
      <Label size={14} weight="600" style={{ color: colors.blue, fontVariant: ['tabular-nums'] }}>{value.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}×</Label>
    </View>
    <GlassSlider label={label} value={value} min={min} max={max} step={step} onChange={onChange} />
  </View>;
}

export default function VoiceSettings({ mode, checkSpelling, setCheckSpelling }: {
  mode: EditorMode; checkSpelling: boolean; setCheckSpelling: (enabled: boolean) => void;
}) {
  const studio = useStudio();
  const { colors, voiceClone, setVoiceClone, updateVoice } = studio;
  const translation = mode === 'translation';
  const provider = translation ? studio.translationProvider : studio.provider;
  const providers = translation ? studio.translationProviders : studio.providers;
  const { lang, voice, speed, style, intensity, styles: tones, language } = translation ? studio.translation : studio.speech;
  const intensityRange = language?.voices.find(item => item.id === voice)?.styleIntensityRange;
  const clone = !translation && provider === 'vieneu';
  const [expandedFor, setExpandedFor] = useState('');
  const expanded = expandedFor === provider;
  const panel = [styles.panel, { backgroundColor: colors.surface, borderColor: colors.line }];
  const divider = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line };
  const reset = () => {
    updateVoice(mode, { speed: DEFAULT_SPEED, style: 'neutral', intensity: 1 });
    if (clone) setVoiceClone(DEFAULT_VOICE_CLONE);
    setExpandedFor('');
  };

  return <View style={styles.groups}>
    {provider !== '' && <View style={styles.group}>
      <Label size={13} weight="600" muted style={styles.caption}>{translation ? 'Giọng sau khi dịch' : 'Nguồn giọng đọc'}</Label>
      {providers.length > 1 ? <ProviderPicker translation={translation} /> :
        <View style={[panel, styles.line, styles.row]}><Icon name="mic" size={18} color={colors.blue} /><Label size={15}>{providerName(provider)}</Label></View>}
    </View>}
    <View style={styles.group}>
      <Label size={13} weight="600" muted style={styles.caption}>Cách đọc</Label>
      <View style={panel}>
        <Rate label="Tốc độ đọc" value={speed} min={MIN_SPEED} max={MAX_SPEED} step={0.05} onChange={speed => updateVoice(mode, { speed })} />
        {clone && <View style={[styles.extra, divider]}><VoiceCloneControls value={voiceClone} onChange={setVoiceClone} /></View>}
        {tones.length > 1 && <View style={divider}>
          <Pressable accessibilityRole="button" accessibilityLabel="Sắc thái" aria-expanded={expanded}
            onPress={() => setExpandedFor(expanded ? '' : provider)}
            style={({ pressed }) => [styles.line, styles.row, pressed && { backgroundColor: colors.raised }]}>
            <Label size={15} weight="500" style={styles.fill}>Sắc thái</Label>
            <Label size={14} muted>{tones.find(item => item.value === style)?.label}</Label>
            <View style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}><Icon name="next" color={colors.secondary} size={14} /></View>
          </Pressable>
          {expanded && <View accessibilityRole="radiogroup" accessibilityLabel="Sắc thái">{tones.map(item =>
            <Pressable key={item.value} accessibilityRole="radio" aria-checked={item.value === style}
              onPress={() => {
                if (item.value !== style) updateVoice(mode, { lang, voice, style: item.value, intensity: 1 });
                setExpandedFor('');
              }}
              style={[styles.line, styles.option, { backgroundColor: item.value === style ? colors.blueSoft : colors.raised }]}>
              <Label size={14} style={styles.fill}>{item.label}</Label>
              {item.value === style && <Icon name="check" color={colors.blue} size={16} />}
            </Pressable>)}</View>}
          {style === 'auto' && provider !== 'gemini' && <Label size={12} muted style={styles.notice}>Gửi đoạn đọc cho Gemini để chọn sắc thái.</Label>}
          {style !== 'neutral' && intensityRange && <View style={divider}>
            <Rate label="Cường độ sắc thái" value={intensity} min={intensityRange[0]} max={intensityRange[1]} step={0.1}
              onChange={intensity => updateVoice(mode, { lang, voice, intensity })} />
          </View>}
        </View>}
        {!translation && <View style={[styles.row, styles.line, divider]}>
          <Label size={15} style={styles.fill}>Kiểm tra chính tả bằng AI</Label>
          <GlassSwitch label="Kiểm tra chính tả bằng AI" value={checkSpelling} onChange={setCheckSpelling} />
        </View>}
      </View>
    </View>
    <Pressable accessibilityRole="button" onPress={reset} style={styles.reset}><Label size={14} weight="500" style={{ color: colors.blue }}>Đặt lại cách đọc</Label></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  groups: { gap: 16 },
  group: { gap: 8 },
  caption: { paddingHorizontal: 4 },
  panel: { borderRadius: 18, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fill: { flex: 1, minWidth: 0 },
  row: { minHeight: 50, paddingHorizontal: 14, paddingVertical: 8 },
  option: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 8 },
  rate: { paddingHorizontal: 14, paddingTop: 13 },
  extra: { paddingHorizontal: 14 },
  notice: { paddingHorizontal: 14, paddingBottom: 12 },
  reset: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 4 },
});
