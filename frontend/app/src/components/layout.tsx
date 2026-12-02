import { useEffect, useRef, type ComponentRef, type PropsWithChildren, type ReactNode, type Ref } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useBlurScene } from './BlurScene';
import { SafeAreaProvider, useSafeAreaFrame } from 'react-native-safe-area-context';
import { router, useIsFocused } from 'expo-router';
import { Circle, Icon, Label } from './ui';
import { useLayout } from '../hooks/useLayout';
import { useKeyboardState } from '../hooks/useKeyboard';
import { useStudio } from '../state/Studio';
import { usePlayback } from '../state/Playback';

function FrameBody({ children, bottom = true }: PropsWithChildren<{ bottom?: boolean }>) {
  const { colors } = useStudio();
  const { insets } = useLayout();
  const focused = useIsFocused();
  return <View testID="screen-frame" pointerEvents={focused ? 'auto' : 'none'} style={[{ flex: 1, minHeight: 0, backgroundColor: colors.bg,
    paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: bottom ? insets.bottom : 0 }]}>
    <LinearGradient pointerEvents="none" colors={colors.screenTint} locations={[0, 0.6, 1]}
      start={{ x: 0.12, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
    {children}
  </View>;
}
export function ScreenFrame(props: PropsWithChildren<{ bottom?: boolean }>) {
  // Mỗi màn hình/modal là một gốc native riêng; không lấy padding từ SafeAreaView ở gốc app.
  return <SafeAreaProvider style={{ flex: 1 }}><FrameBody {...props} /></SafeAreaProvider>;
}
export function KeyboardArea({ children }: PropsWithChildren) {
  const frame = useSafeAreaFrame();
  const { insets } = useLayout();
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    keyboardVerticalOffset={Platform.OS === 'ios' ? frame.y + insets.top : 0} style={{ flex: 1, minHeight: 0 }}>{children}</KeyboardAvoidingView>;
}
export function Header({ title, left, right }: { title: string; left?: ReactNode; right?: ReactNode }) {
  const { gutter, usableHeight } = useLayout();
  const short = usableHeight < 440;
  return <View testID="page-header" style={[styles.header, { paddingHorizontal: gutter, minHeight: short ? 54 : 64, paddingVertical: short ? 4 : 10 }]}>
    <View style={styles.headerSide}>{left}</View><Label size={19} weight="600" lines={2} maxScale={1.4} style={styles.headerTitle}>{title}</Label>
    <View style={styles.headerSide}>{right}</View>
  </View>;
}
export function PageScroll({ children, tabs = false, blurTarget = false, style, contentContainerStyle, ...props }: PropsWithChildren<ScrollViewProps & { tabs?: boolean; blurTarget?: boolean; ref?: Ref<ComponentRef<typeof ScrollView>> }>) {
  const { gutter, dockClearance } = useLayout();
  const { current } = usePlayback();
  const keyboard = useKeyboardState();
  const focused = useIsFocused();
  const target = useRef<ComponentRef<typeof View>>(null);
  const { register } = useBlurScene();
  useEffect(() => {
    if (Platform.OS === 'android' && (tabs || blurTarget) && focused) return register?.(target);
  }, [tabs, blurTarget, focused, register]);
  const content = <ScrollView {...props} style={[{ flex: 1, minHeight: 0 }, style]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
    contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false} automaticallyAdjustKeyboardInsets={false}
    showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content,
      { paddingHorizontal: gutter, paddingBottom: tabs && !keyboard.visible ? dockClearance + (current ? 78 : 0) : 24 }, contentContainerStyle]}>
    {children}
  </ScrollView>;
  return Platform.OS === 'android' && (tabs || blurTarget) ? <BlurTargetView ref={target} style={{ flex: 1, minHeight: 0 }}>{content}</BlurTargetView> : content;
}
export function Page({ children, title, tabs = false, close = false, onClose, footer, ...scrollProps }: PropsWithChildren<ScrollViewProps & {
  title: string; tabs?: boolean; blurTarget?: boolean; close?: boolean; onClose?: () => void; footer?: ReactNode; ref?: Ref<ComponentRef<typeof ScrollView>>;
}>) {
  const keyboard = useKeyboardState();
  const { colors, accessRequired } = useStudio();
  return <ScreenFrame bottom={!tabs && !keyboard.visible}><KeyboardArea>
    {close ? <Header title={title} left={<Circle name="back" label={`Quay lại từ ${title.toLowerCase()}`} onPress={onClose ?? (() => router.canGoBack() ? router.back() : router.replace('/'))} />} /> : null}
    <PageScroll tabs={tabs} {...scrollProps}>
      {!close && <View style={styles.heading}><Label size={32} weight="700" style={{ flex: 1, minWidth: 0 }}>{title}</Label>
        <Circle name="settings" label="Mở cài đặt" onPress={() => router.push('/settings')} /></View>}
      {tabs && accessRequired && <Pressable accessibilityRole="button" onPress={() => router.push('/settings')}
        style={[styles.access, { backgroundColor: colors.blueSoft, borderColor: colors.line }]}>
        <Label weight="600" style={{ color: colors.blue, flex: 1 }}>Nhập mã truy cập</Label>
        <Icon name="next" size={16} color={colors.blue} />
      </Pressable>}
      {children}
    </PageScroll>
    {!keyboard.visible && footer}
  </KeyboardArea></ScreenFrame>;
}
const styles = StyleSheet.create({
  access: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderWidth: 1, borderRadius: 16 },
  content: { width: '100%', maxWidth: 1016, alignSelf: 'center', paddingTop: 12, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', maxWidth: 1016, alignSelf: 'center' },
  headerSide: { width: 46, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, minWidth: 0, textAlign: 'center', lineHeight: 25 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0, paddingVertical: 8 },
});
