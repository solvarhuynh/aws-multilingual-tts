import { createContext, startTransition, useCallback, useContext, useDeferredValue, useEffect, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode, type Ref } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, runOnJS, type SharedValue } from 'react-native-reanimated';
import { useBlurScene } from './BlurScene';
import { SafeAreaProvider, useSafeAreaFrame } from 'react-native-safe-area-context';
import { router, useIsFocused } from 'expo-router';
import { Circle, Icon, Label } from './ui';
import { useLayout } from '../hooks/useLayout';
import { useKeyboardState } from '../hooks/useKeyboard';
import { useStudio } from '../state/Studio';
import { ThemeContext, useTheme } from '../state/Theme';
import { usePlayback } from '../state/Playback';
import { Touch } from './Touch';

function FrameBody({ children, bottom = true }: PropsWithChildren<{ bottom?: boolean }>) {
  const { colors } = useTheme();
  const { insets } = useLayout();
  const focused = useIsFocused();
  return <View testID="screen-frame" pointerEvents={focused ? 'auto' : 'none'} style={[{ flex: 1, minHeight: 0, backgroundColor: colors.bg,
    paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: bottom ? insets.bottom : 0 }]}>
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
  const { gutter, usableHeight, insets } = useLayout();
  const short = usableHeight < 440;
  return <View testID="page-header" style={[styles.header, { paddingHorizontal: gutter,
    paddingTop: short ? 4 : insets.top > 0 ? 12 : 18, paddingBottom: short ? 4 : 12 }]}>
    <View style={styles.headerSide}>{left}</View><Label size={17} weight="600" lines={2} maxScale={1.4} style={styles.headerTitle}>{title}</Label>
    <View style={styles.headerSide}>{right}</View>
  </View>;
}
/** Nội dung tan dần vào nền ở mép trên khi cuộn; trang chính có thêm tiêu đề nhỏ khi tiêu đề lớn trôi đi. */
function ScrollEdge({ offset, title }: { offset: SharedValue<number>; title?: string }) {
  const { colors } = useTheme();
  const start = title ? 34 : 2;
  const edge = useAnimatedStyle(() => ({ opacity: interpolate(offset.get(), [start, start + 18], [0, 1], Extrapolation.CLAMP) }));
  const label = useAnimatedStyle(() => {
    const shown = interpolate(offset.get(), [start + 4, start + 24], [0, 1], Extrapolation.CLAMP);
    return { opacity: shown, transform: [{ translateY: (1 - shown) * 6 }] };
  });
  return <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={[styles.edge, edge]}>
    {!!title && <View style={[styles.edgeTitle, { backgroundColor: colors.bg }]}>
      <Animated.View style={label}><Label size={17} weight="600" lines={1} maxScale={1.3}>{title}</Label></Animated.View>
    </View>}
    <LinearGradient colors={[colors.bg, `${colors.bg}B3`, `${colors.bg}00`]} locations={[0, 0.45, 1]} style={styles.edgeFade} />
  </Animated.View>;
}
/** Trang đang mở đổi sáng/tối ngay; các tab nằm sau vẽ lại khi máy rảnh để nút bấm không bị khựng. */
function ScreenTheme({ children }: PropsWithChildren) {
  const theme = useTheme();
  const later = useDeferredValue(theme);
  return <ThemeContext.Provider value={useIsFocused() ? theme : later}>{children}</ThemeContext.Provider>;
}
const NearEnd = createContext<((grow: () => void) => () => void) | null>(null);
/** Hiện vài dòng đầu ngay, điền tiếp khi máy rảnh rồi dựng thêm theo từng đợt khi cuộn gần cuối. */
export function useGrowingList<T>(items: T[], first: number, batch: number, resetKey = '') {
  const [shown, setShown] = useState({ key: resetKey, count: first });
  const count = shown.key === resetKey ? shown.count : first;
  const subscribe = useContext(NearEnd);
  const more = count < items.length;
  useEffect(() => {
    if (more && count === first) startTransition(() => setShown({ key: resetKey, count: first + batch }));
  }, [more, count, first, batch, resetKey]);
  useEffect(() => {
    if (more) return subscribe?.(() => setShown({ key: resetKey, count: count + batch }));
  }, [subscribe, more, resetKey, count, batch]);
  // Ngoài Page không có tín hiệu cuộn: hiện đủ thay vì kẹt ở vài dòng đầu.
  return more && subscribe ? items.slice(0, count) : items;
}
export function PageScroll({ children, tabs = false, blurTarget = false, edge = true, collapsedTitle, style, contentContainerStyle, ref, refreshControl, followEnd = false, ...props }: PropsWithChildren<Omit<ScrollViewProps, 'onScroll'> & { tabs?: boolean; followEnd?: boolean; blurTarget?: boolean; edge?: boolean; collapsedTitle?: string; ref?: Ref<ComponentRef<typeof ScrollView>> }>) {
  const { gutter, dockClearance } = useLayout();
  const { current } = usePlayback();
  const keyboard = useKeyboardState();
  const focused = useIsFocused();
  const target = useRef<ComponentRef<typeof View>>(null);
  const { register } = useBlurScene();
  useEffect(() => {
    if (Platform.OS === 'android' && (tabs || blurTarget) && focused) return register?.(target);
  }, [tabs, blurTarget, focused, register]);
  const offset = useSharedValue(0);
  const growers = useRef(new Set<() => void>());
  const subscribe = useCallback((grow: () => void) => { growers.current.add(grow); return () => { growers.current.delete(grow); }; }, []);
  const grow = useCallback(() => { for (const run of [...growers.current]) run(); }, []);
  const grownAt = useSharedValue(0);
  const atEnd = useSharedValue(false);
  const inner = useRef<ComponentRef<typeof ScrollView>>(null);
  const onScroll = useAnimatedScrollHandler(event => {
    offset.set(event.contentOffset.y);
    const height = event.contentSize.height;
    const left = height - event.contentOffset.y - event.layoutMeasurement.height;
    atEnd.set(left < 90);
    if (left < 1200 && grownAt.get() !== height) {
      grownAt.set(height);
      runOnJS(grow)();
    }
  });
  // RefreshControl không có tác dụng trên web.
  const scroll = <Animated.ScrollView {...props} refreshControl={Platform.OS === 'web' ? undefined : refreshControl} ref={(ref ?? inner) as Ref<Animated.ScrollView>} onScroll={onScroll}
    onContentSizeChange={followEnd ? () => { if (atEnd.get()) inner.current?.scrollToEnd({ animated: true }); } : undefined} scrollEventThrottle={16} style={[{ flex: 1, minHeight: 0 }, style]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
    contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false} automaticallyAdjustKeyboardInsets={false}
    showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content,
      { paddingHorizontal: gutter, paddingBottom: tabs && !keyboard.visible ? dockClearance + (current ? 78 : 0) : 24 }, contentContainerStyle]}>
    <NearEnd.Provider value={subscribe}>{children}</NearEnd.Provider>
  </Animated.ScrollView>;
  const content = edge ? <View style={{ flex: 1, minHeight: 0 }}>{scroll}<ScrollEdge offset={offset} title={collapsedTitle} /></View> : scroll;
  return Platform.OS === 'android' && (tabs || blurTarget) ? <BlurTargetView ref={target} style={{ flex: 1, minHeight: 0 }}>{content}</BlurTargetView> : content;
}
export function Page(props: PageProps) { return <ScreenTheme><PageBody {...props} /></ScreenTheme>; }
type PageProps = PropsWithChildren<ScrollViewProps & {
  title: string; heading?: ReactNode; tabs?: boolean; followEnd?: boolean; blurTarget?: boolean; close?: boolean; onClose?: () => void; footer?: ReactNode; ref?: Ref<ComponentRef<typeof ScrollView>>;
}>;
function PageBody({ children, title, heading, tabs = false, close = false, onClose, footer, ...scrollProps }: PageProps) {
  const keyboard = useKeyboardState();
  const { colors } = useTheme();
  const { accessRequired } = useStudio();
  return <ScreenFrame bottom={!tabs && !keyboard.visible}><KeyboardArea>
    {close ? <Header title={title} left={<Circle name="back" label={`Quay lại từ ${title.toLowerCase()}`} onPress={onClose ?? (() => router.canGoBack() ? router.back() : router.replace('/'))} />} /> : null}
    <PageScroll tabs={tabs} collapsedTitle={close ? undefined : title} {...scrollProps}>
      {!close && (heading ?? <View style={styles.heading}><Label size={32} weight="700" style={{ flex: 1, minWidth: 0, letterSpacing: -1 }}>{title}</Label>
        <Circle name="settings" label="Mở cài đặt" onPress={() => router.push('/settings')} /></View>)}
      {tabs && accessRequired && <Touch accessibilityRole="button" onPress={() => router.push('/settings')}
        style={[styles.access, { backgroundColor: colors.blueSoft, borderColor: colors.line }]}>
        <Label weight="600" style={{ color: colors.blue, flex: 1 }}>Nhập mã truy cập</Label>
        <Icon name="next" size={16} color={colors.blue} />
      </Touch>}
      {children}
    </PageScroll>
    {!keyboard.visible && footer}
  </KeyboardArea></ScreenFrame>;
}
const styles = StyleSheet.create({
  access: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderWidth: 1, borderRadius: 16 },
  content: { width: '100%', maxWidth: 1016, alignSelf: 'center', paddingTop: 8, gap: 16 },
  edge: { position: 'absolute', top: 0, left: 0, right: 0 },
  edgeTitle: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  edgeFade: { height: 22 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', maxWidth: 1016, alignSelf: 'center' },
  headerSide: { width: 46, minHeight: 46, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, minWidth: 0, textAlign: 'center', lineHeight: 25 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0, paddingTop: 10, paddingBottom: 4 },
});
