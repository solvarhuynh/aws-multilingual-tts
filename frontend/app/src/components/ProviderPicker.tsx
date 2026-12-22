import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useStudio } from '../state/Studio';
import { Icon, Label } from './ui';
import { Touch } from './Touch';

export default function ProviderPicker({ disabled = false, translation = false }: { disabled?: boolean; translation?: boolean }) {
  const studio = useStudio();
  const { colors, haptic } = studio;
  const [provider, providers, setProvider, languages] = translation
    ? [studio.translationProvider, studio.translationProviders, studio.setTranslationProvider, studio.translationLanguages] as const
    : [studio.provider, studio.providers, studio.setProvider, studio.languages] as const;
  const [expanded, setExpanded] = useState(false);
  if (providers.length < 2) return null;
  return <View style={{ gap: 8 }}>
    <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <Touch accessibilityRole="button" accessibilityLabel="Chọn nguồn giọng đọc" aria-expanded={expanded} disabled={disabled}
        onPress={() => setExpanded(!expanded)} row style={[styles.option, { opacity: disabled ? 0.5 : 1 }]}>
        <Icon name="wave" size={20} color={colors.blue} />
        <Label size={15} weight="500" style={styles.fill}>{providers.find(item => item.value === provider)?.label}</Label>
        <View style={{ transform: [{ rotate: expanded ? '90deg' : '0deg' }] }}><Icon name="next" size={14} color={colors.secondary} /></View>
      </Touch>
      {expanded && <View accessibilityRole="radiogroup" accessibilityLabel="Nguồn giọng đọc">
        {providers.map(item => <Touch key={item.value} accessibilityRole="radio" accessibilityLabel={item.label}
          aria-checked={provider === item.value} disabled={disabled}
          onPress={() => { if (provider !== item.value) { haptic(); setProvider(item.value); } setExpanded(false); }}
          row style={[styles.option, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line,
            backgroundColor: provider === item.value ? colors.blueSoft : 'transparent' }]}>
          <Label size={15} style={styles.fill}>{item.label}</Label>
          {provider === item.value && <Icon name="check" size={18} color={colors.blue} />}
        </Touch>)}
      </View>}
    </View>
    {languages[0]?.available === false && <Label size={12} muted>Nguồn giọng này chưa được bật trên máy chủ.</Label>}
  </View>;
}
const styles = StyleSheet.create({
  group: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 12 },
  fill: { flex: 1, minWidth: 0 },
});
