import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Switch, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { useStudio } from '../state/Studio';
import { Glass } from './ui';

const transparent = 'transparent';
const travel = 17;
const railInset = 16;
const absoluteFill = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 } as const;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function GlassThumb({ wide = false }: { wide?: boolean }) {
  const { isDark } = useStudio();
  return <Glass clear style={[styles.thumb, wide && styles.wideThumb, {
    borderColor: isDark ? '#FFFFFF80' : '#FFFFFF',
  }]} />;
}

type SwitchProps = { label: string; value: boolean; onChange: (value: boolean) => void };

export function GlassSwitch(props: SwitchProps) {
  const { colors, haptic } = useStudio();
  if (Platform.OS === 'web') return <BrowserSwitch {...props} />;
  return <View style={styles.switchHit}>
    <Switch accessibilityLabel={props.label} value={props.value}
      trackColor={Platform.OS === 'ios' ? undefined : { false: colors.line, true: '#34C759' }}
      onValueChange={next => { haptic(); props.onChange(next); }} />
  </View>;
}

function BrowserSwitch({ label, value, onChange }: SwitchProps) {
  const { colors, isDark, haptic, reducedMotion } = useStudio();
  const [position] = useState(() => new Animated.Value(value ? travel : 0));
  const [focused, setFocused] = useState(false);
  const pointerStart = useRef<number | null>(null);
  const settle = useCallback((enabled: boolean) => {
    const next = enabled ? travel : 0;
    if (reducedMotion) position.setValue(next);
    else Animated.spring(position, { toValue: next, stiffness: 340, damping: 25, mass: 0.72, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [position, reducedMotion]);
  useEffect(() => {
    settle(value);
    return () => position.stopAnimation();
  }, [position, settle, value]);
  const change = (next: boolean) => {
    if (next === value) { settle(value); return; }
    haptic();
    onChange(next);
  };
  const initial = value ? travel : 0;
  const release = (delta: number) => change(initial + delta >= travel / 2);
  const track = <View pointerEvents="none" style={[styles.track, {
    backgroundColor: value ? isDark ? '#30D158' : '#34C759' : isDark ? '#46464B' : '#78788040',
  }]}>
    <Animated.View testID="glass-switch-thumb" style={[styles.switchThumb, { transform: [{ translateX: position }] }]}><GlassThumb wide /></Animated.View>
  </View>;
  return <button type="button" role="switch" aria-label={label} aria-checked={value}
    style={{ display: 'grid', placeItems: 'center', width: 59, height: 44, flexShrink: 0, padding: 0, borderRadius: 22,
      border: `1px solid ${focused ? colors.blue : transparent}`, background: transparent, touchAction: 'pan-y', cursor: 'pointer' }}
    onFocus={event => setFocused(event.currentTarget.matches(':focus-visible'))} onBlur={() => setFocused(false)}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      pointerStart.current = event.clientX;
      position.stopAnimation();
    }}
    onPointerMove={event => {
      if (pointerStart.current !== null) position.setValue(clamp(initial + event.clientX - pointerStart.current, 0, travel));
    }}
    onPointerUp={event => {
      if (pointerStart.current === null) return;
      const delta = event.clientX - pointerStart.current;
      pointerStart.current = null;
      if (Math.abs(delta) > 5) release(delta);
      else change(!value);
    }}
    onLostPointerCapture={() => {
      if (pointerStart.current === null) return;
      pointerStart.current = null;
      settle(value);
    }}
    onClick={event => { if (event.detail === 0) change(!value); }}>{track}</button>;

}

export function GlassSlider({ label, value, min, max, step = 0, disabled = false, onChange, onCommit }: {
  label: string; value: number; min: number; max: number; step?: number; disabled?: boolean;
  onChange?: (value: number) => void; onCommit?: (value: number) => void;
}) {
  const { colors, reducedMotion } = useStudio();
  const [drag, setDrag] = useState<{ start: number; value: number } | null>(null);
  const [focused, setFocused] = useState(false);
  const dragging = useRef(false);
  const fraction = max > min ? clamp(((drag?.value ?? value) - min) / (max - min), 0, 1) : 0;
  const offset = `${fraction * 100}%` as const;
  const snapped = (next: number) => step
    ? clamp(Number((min + Math.round((next - min) / step) * step).toFixed(6)), min, max)
    : next;
  const begin = (next: number) => {
    dragging.current = true;
    setDrag({ start: value, value: next });
  };
  const move = (next: number) => {
    if (dragging.current) setDrag(previous => previous && { ...previous, value: next });
    const adjusted = snapped(next);
    if (adjusted !== value) onChange?.(adjusted);
    if (!dragging.current) onCommit?.(adjusted);
  };
  const cancel = () => {
    dragging.current = false;
    setDrag(null);
  };
  const finish = (next: number) => {
    cancel();
    const adjusted = snapped(next);
    onChange?.(adjusted);
    onCommit?.(adjusted);
  };
  const atPointer = (input: HTMLInputElement, clientX: number) => {
    const { left, width } = input.getBoundingClientRect();
    return min + clamp((clientX - left - railInset) / Math.max(1, width - railInset * 2), 0, 1) * (max - min);
  };
  // UIKit owns the thumb and touch animation; adding a glass overlay renders two thumbs.
  if (Platform.OS !== 'web') return <Slider accessibilityLabel={label} accessibilityRole="adjustable" disabled={disabled}
    value={drag?.start ?? value} minimumValue={min} maximumValue={max} tapToSeek
    minimumTrackTintColor={colors.blue} maximumTrackTintColor={colors.line}
    style={styles.slider} onSlidingStart={begin} onValueChange={move} onSlidingComplete={finish} />;
  return <View style={[styles.slider, disabled && styles.disabled]}>
    <View pointerEvents="none" style={styles.rail}>
      <View style={[styles.railFill, { backgroundColor: colors.line }]} />
      <View style={[styles.railFill, { backgroundColor: colors.blue, width: offset, right: 'auto' }]} />
      <View testID="glass-slider-thumb" style={[styles.sliderThumb, { left: offset, transform: [{ scale: drag !== null && !reducedMotion ? 1.13 : 1 }] }]}>
        <GlassThumb />
      </View>
    </View>
    {focused && <View pointerEvents="none" style={[styles.focusRing, { borderColor: colors.blue }]} />}
    {<input type="range" aria-label={label} disabled={disabled}
      value={drag?.value ?? value} min={min} max={max} step="any"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, touchAction: 'pan-y' }}
      onFocus={event => setFocused(event.currentTarget.matches(':focus-visible'))} onBlur={() => setFocused(false)}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        const next = atPointer(event.currentTarget, event.clientX);
        begin(next);
        move(next);
      }}
      onPointerMove={event => {
        if (dragging.current) move(atPointer(event.currentTarget, event.clientX));
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onPointerUp={event => {
        if (!dragging.current) return;
        const next = atPointer(event.currentTarget, event.clientX);
        move(next);
        finish(next);
      }}
      onChange={event => move(event.currentTarget.valueAsNumber)}
      onKeyDown={event => {
        const unit = step || (max - min) / 20;
        const keys: Record<string, number> = { ArrowLeft: value - unit, ArrowDown: value - unit, ArrowRight: value + unit,
          ArrowUp: value + unit, Home: min, End: max, PageUp: value + unit * 5, PageDown: value - unit * 5 };
        if (!Object.hasOwn(keys, event.key)) return;
        event.preventDefault();
        move(clamp(keys[event.key], min, max));
      }} />}
  </View>;
}

const styles = StyleSheet.create({
  switchHit: { width: 59, height: 44, flexShrink: 0, justifyContent: 'center', alignItems: 'center', borderRadius: 22 },
  track: { width: 52, height: 30, borderRadius: 15, justifyContent: 'center' },
  switchThumb: { position: 'absolute', left: 3, width: 29, height: 24 },
  thumb: { width: 32, height: 24, borderRadius: 16, boxShadow: '0 2px 5px #00000026' },
  wideThumb: { width: 29, height: 24, borderRadius: 16, backgroundColor: '#FFF' },
  slider: { width: '100%', height: 44, justifyContent: 'center' },
  focusRing: { ...absoluteFill, borderWidth: 1, borderRadius: 10 },
  disabled: { opacity: 0.55 },
  rail: { ...absoluteFill, left: railInset, right: railInset, justifyContent: 'center' },
  railFill: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 4 },
  sliderThumb: { position: 'absolute', marginLeft: -16, width: 32, height: 24 },
});
