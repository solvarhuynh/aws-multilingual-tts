import { useCallback, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, type GestureResponderEvent, type LayoutChangeEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useTheme } from '../state/Theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
// Tắt dần tới hạn: đi vào nhanh, trở ra êm và không nảy quá đà.
const down = { duration: 90, easing: Easing.out(Easing.quad) };
const up = { mass: 0.5, damping: 24, stiffness: 280 };

/** Lún theo ngón tay rồi trở lại êm. Nút nhỏ co nhiều hơn thẻ lớn để cảm giác như nhau. */
export function usePress() {
  const { reducedMotion } = useTheme();
  const pressed = useSharedValue(0);
  const width = useSharedValue(120);
  const pressIn = useCallback(() => pressed.set(reducedMotion ? withTiming(1, { duration: 60 }) : withTiming(1, down)), [pressed, reducedMotion]);
  const pressOut = useCallback(() => pressed.set(reducedMotion ? withTiming(0, { duration: 160 }) : withSpring(0, up)), [pressed, reducedMotion]);
  const measure = useCallback((event: LayoutChangeEvent) => { width.set(event.nativeEvent.layout.width); }, [width]);
  const scale = useAnimatedStyle(() => ({
    transform: [{ scale: reducedMotion ? 1 : 1 - pressed.get() * Math.max(0.015, Math.min(0.08, 6 / Math.max(1, width.get()))) }],
  }));
  return { pressed, pressIn, pressOut, measure, scale };
}

type TouchProps = PropsWithChildren<Omit<PressableProps, 'style' | 'children' | 'onLayout'> & {
  style?: StyleProp<ViewStyle>;
  /** Dòng trong danh sách: tô nền khi chạm thay vì co lại. */
  row?: boolean;
}>;

/** Vùng chạm chuẩn của app. Mọi nút tự vẽ dùng thành phần này để có cùng phản hồi. */
export function Touch({ children, style, row = false, onPressIn, onPressOut, ...props }: TouchProps) {
  const { colors } = useTheme();
  const press = usePress();
  const { pressed } = press;
  const opacity = Number(StyleSheet.flatten(style)?.opacity ?? 1);
  const dim = useAnimatedStyle(() => ({ opacity: opacity * (1 - Math.max(0, Math.min(1, pressed.get())) * 0.16) }));
  const highlight = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, pressed.get())) * 0.07 }));
  return <AnimatedPressable {...props} onLayout={press.measure} unstable_pressDelay={row ? 45 : 0}
    onPressIn={(event: GestureResponderEvent) => { press.pressIn(); onPressIn?.(event); }}
    onPressOut={(event: GestureResponderEvent) => { press.pressOut(); onPressOut?.(event); }}
    style={[style, !row && press.scale, !row && dim]}>
    {row && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.text }, highlight]} />}
    {children}
  </AnimatedPressable>;
}
