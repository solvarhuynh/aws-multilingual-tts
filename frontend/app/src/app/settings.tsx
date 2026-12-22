import { Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { router } from 'expo-router';
import { useLayout } from '../hooks/useLayout';
import { Action, Icon, Label, Section, type IconName } from '../components/ui';
import { GlassSwitch } from '../components/GlassControls';
import { Page } from '../components/layout';
import { useStudio } from '../state/Studio';
import { type ThemeMode } from '../lib/model';
import { API_BASE, DEMO } from '../lib/api';
import { Touch } from '../components/Touch';

export default function Settings() {
  const { colors, preferences, reducedMotion, updatePreferences, reloadVoices, refresh, loadingVoices, voiceError } = useStudio();
  const { contentWidth, fontScale } = useLayout();
  const showThemeIcons = contentWidth >= 320 * Math.min(1.2, fontScale);
  const [draftCode, setDraftCode] = useState<string>();
  const accessCode = draftCode ?? preferences.demoToken;
  const code = accessCode.trim();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [editingCode, setEditingCode] = useState(false);
  const fieldTop = useRef(0);
  useEffect(() => {
    if (!editingCode) return;
    const reveal = () => scroll.current?.scrollTo({ y: Math.max(0, fieldTop.current - 12), animated: true });
    if (Keyboard.isVisible()) reveal();
    const shown = Keyboard.addListener('keyboardDidShow', reveal);
    return () => shown.remove();
  }, [editingCode]);
  const connect = () => {
    Keyboard.dismiss();
    if (code === preferences.demoToken) void reloadVoices().then(ok => { if (ok) void refresh(); });
    else {
      updatePreferences({ demoToken: code });
      setDraftCode(undefined);
    }
  };
  const options: { title: string; value: ThemeMode; icon: IconName }[] = [
    { title: 'Hệ thống', value: 'system', icon: 'phone' }, { title: 'Sáng', value: 'light', icon: 'sun' }, { title: 'Tối', value: 'dark', icon: 'moon' },
  ];
  return <Page close title="Cài đặt" ref={scroll}>
      <Section title="Giao diện" />
      <View accessibilityRole="radiogroup" accessibilityLabel="Giao diện"
        style={[styles.themes, { backgroundColor: colors.surface }]}>
        {options.map(item => {
          const selected = preferences.theme === item.value;
          const tint = selected ? colors.blue : colors.secondary;
          return <Touch key={item.value} accessibilityRole="radio" accessibilityLabel={`Giao diện ${item.title.toLowerCase()}`}
            aria-checked={selected} onPress={() => updatePreferences({ theme: item.value })}
            style={[styles.theme, selected && { backgroundColor: colors.blueSoft }]}>
            {showThemeIcons && <Icon name={item.icon} color={tint} size={16} />}
            <Label weight="600" size={13} lines={1} maxScale={1.2} style={{ color: tint, textAlign: 'center' }}>{item.title}</Label>
          </Touch>;
        })}
      </View>
      <Section title="Trải nghiệm" />
      <View style={[styles.group, { backgroundColor: colors.surface }]}>
        <View style={[styles.row, { borderColor: colors.line }]}><View style={{ flex: 1 }}><Label weight="500">Giảm chuyển động</Label></View>
          <GlassSwitch label="Giảm chuyển động" value={preferences.reducedMotion} onChange={v => updatePreferences({ reducedMotion: v })} /></View>
        <View style={[styles.row, { borderBottomWidth: 0 }]}><View style={{ flex: 1 }}><Label weight="500">Phản hồi khi chạm</Label></View>
          <GlassSwitch label="Phản hồi khi chạm" value={preferences.haptics} onChange={v => updatePreferences({ haptics: v })} /></View>
      </View>
      {reducedMotion && !preferences.reducedMotion && <Label size={13} muted>Chuyển động đang được giảm theo cài đặt của thiết bị.</Label>}
      <Section title="Kết nối" />
      <View style={[styles.connection, { backgroundColor: colors.surface }]}><Icon name={DEMO ? 'phone' : 'globe'} color={colors.blue} size={27} />
        <View style={{ flex: 1, minWidth: 0, gap: 7 }}><Label weight="600">{DEMO ? 'Nghe trên thiết bị' : loadingVoices ? 'Đang kết nối…' : voiceError ? 'Chưa kết nối' : 'Đã kết nối'}</Label>
          <Label size={13} muted style={{ lineHeight: 20, textAlign: 'left' }}>{DEMO ? 'Chưa có dịch tự động và MP3.' : API_BASE.replace(/\//g, '/\u200b')}</Label></View></View>
      {!DEMO && <>
        <View onLayout={event => { fieldTop.current = event.nativeEvent.layout.y; }} style={styles.codeField}>
        <Label size={14} weight="500">Mã truy cập</Label>
        <TextInput accessibilityLabel="Mã truy cập" placeholder="Nhập mã truy cập" placeholderTextColor={colors.faint} secureTextEntry
          autoCapitalize="none" autoCorrect={false} autoComplete="off" textContentType="none" returnKeyType="done" onSubmitEditing={connect}
          value={accessCode} onChangeText={setDraftCode}
          onFocus={() => setEditingCode(true)} onBlur={() => setEditingCode(false)}
          style={[styles.codeInput, { color: colors.text, backgroundColor: colors.raised, borderColor: colors.line }]} />
        </View>
        {!!voiceError && <Label size={13} style={{ color: colors.danger }}>{voiceError}</Label>}
        <Action primary disabled={loadingVoices && code === preferences.demoToken}
          onPress={connect}>{!code && preferences.demoToken ? 'Xóa mã truy cập' : 'Làm mới kết nối'}</Action>
      </>}
      <Touch accessibilityRole="button" onPress={() => router.push('/help')} row style={[styles.help, { borderColor: colors.line }]}><Icon name="help" color={colors.secondary} />
        <Label style={{ flex: 1 }}>Hướng dẫn sử dụng</Label><Icon name="next" size={15} color={colors.secondary} /></Touch>
      <Label size={12} muted style={{ textAlign: 'center' }}>TTS Studio · HCMUTE | AWS</Label>
  </Page>;
}
const styles = StyleSheet.create({
  themes: { flexDirection: 'row', padding: 4, gap: 4, borderRadius: 18 },
  theme: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4, paddingVertical: 10, gap: 4, borderRadius: 14 },
  group: { borderCurve: 'continuous', borderRadius: 22, paddingHorizontal: 14 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  connection: { padding: 18, borderRadius: 22, borderCurve: 'continuous', flexDirection: 'row', gap: 14, alignItems: 'center', minWidth: 0 },
  codeField: { gap: 9, alignSelf: 'stretch', minWidth: 0 },
  codeInput: { minHeight: 54, fontSize: 17, lineHeight: 24, borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, textAlign: 'left', textAlignVertical: 'center', includeFontPadding: false },
  help: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 19, borderBottomWidth: 1 },
});
