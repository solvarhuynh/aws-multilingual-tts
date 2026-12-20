import { useCallback, useEffect, useRef } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useStudio } from '../state/Studio';
import { useLayout } from '../hooks/useLayout';
import { LinearGradient } from 'expo-linear-gradient';
import { languageNames } from '../lib/model';
import { Icon, Label, Wave } from './ui';

export default function CreateCard() {
  const { colors, isDark, reducedMotion, active, haptic, languages, voice, lang, draft } = useStudio();
  const { compact, fontScale, contentWidth } = useLayout();
  const focused = useIsFocused();
  const locked = useRef(false);
  const press = useSharedValue(0);
  const opening = useSharedValue(0);
  const reset = useCallback(() => {
    cancelAnimation(press); cancelAnimation(opening);
    press.set(0); opening.set(0); locked.current = false;
  }, [press, opening]);
  useEffect(() => { reset(); return reset; }, [focused, active, reducedMotion, reset]);
  const navigate = () => { if (locked.current) router.push('/compose'); };
  const create = () => {
    if (locked.current) return;
    locked.current = true; haptic();
    if (reducedMotion) { navigate(); return; }
    opening.set(withTiming(1, { duration: 160, easing: Easing.out(Easing.cubic) }, done => {
      if (done) runOnJS(navigate)();
    }));
  };
  const card = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.get() * 0.018 }], opacity: 1 - opening.get() * 0.08 }));
  const art = useAnimatedStyle(() => ({ transform: [{ scale: 1 + press.get() * 0.04 + opening.get() * 0.12 }, { translateY: -opening.get() * 5 }] }));
  const stacked = fontScale > 1.35 || contentWidth < 276;
  const diameter = Math.min(282, Math.round(contentWidth * 0.58));
  const title = draft.trim() ? 'Tiếp tục' : 'Tạo bản thu';
  const selected = languages.find(item => item.lang === lang)?.voices.find(item => item.id === voice);
  return <Animated.View style={[styles.card, { backgroundColor: colors.surface }, card]}>
    <Pressable testID="create-recording-wave" accessibilityRole="button" accessibilityLabel="Tạo giọng đọc" accessibilityHint="Mở trình soạn thảo bản thu"
      onPress={create} onPressIn={() => { if (!reducedMotion) press.set(withSpring(1, { damping: 22, stiffness: 360 })); }}
      onPressOut={() => press.set(reducedMotion ? 0 : withSpring(0, { damping: 22, stiffness: 360 }))}
      style={[styles.content, compact && { padding: 16 }, stacked && { paddingBottom: diameter * 0.65 + 12 }]}>
      <View style={[styles.copy, !stacked && { width: '60%' }]}>
        <View style={styles.aws} accessibilityLabel="AWS">
          <Image source={require('../../assets/brand/aws.webp')} style={styles.aws} resizeMode="contain" />
          {isDark && <View style={styles.awsWord}><Image source={require('../../assets/brand/aws.webp')}
            style={[styles.aws, { tintColor: colors.text }]} resizeMode="contain" /></View>}
        </View>
        <Label size={compact || contentWidth < 338 || fontScale > 1.15 ? 22 : 26} weight="700" style={styles.title}>Tạo giọng đọc</Label>
        <Label muted size={14} lines={1}>{selected ? (selected.name || selected.id) + ' · ' : ''}{languageNames[lang] || lang}</Label>
        <View style={[styles.open, { backgroundColor: colors.raised }]}>
          <Label size={14} weight="600">{title}</Label><Icon name="next" size={12} />
        </View>
      </View>
      <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.disc, { width: diameter, height: diameter, borderRadius: diameter / 2, right: -diameter * 0.24 },
          stacked && { bottom: -diameter * 0.35, right: 0 }, art]}>
        <LinearGradient colors={['#43C0FF', '#087BD1', '#07489D', '#249FFF', '#003C8B']} start={{ x: 0.15, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
        {Array.from({ length: 15 }, (_, i) => <View key={i} style={[styles.groove, { inset: diameter * (i + 1) / 85, borderRadius: diameter / 2 }]} />)}
        <View style={[styles.center, { borderRadius: diameter / 2 }]} />
        <Wave size={diameter * 0.44} moving={focused} pearl />
      </Animated.View>
    </Pressable>
  </Animated.View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 29, borderCurve: 'continuous', overflow: 'hidden' },
  content: { minHeight: 178, padding: 20, justifyContent: 'center' },
  copy: { alignItems: 'flex-start', gap: 3 },
  aws: { width: 37, height: 23 },
  awsWord: { position: 'absolute', top: 0, height: 13.5, overflow: 'hidden' },
  title: { letterSpacing: -0.9, lineHeight: 33 },
  open: { marginTop: 12, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 38, paddingVertical: 8, paddingHorizontal: 13 },
  disc: { position: 'absolute', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  groove: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth, borderColor: '#C5ECFF45' },
  center: { position: 'absolute', width: '62%', height: '62%', backgroundColor: '#00387988', borderWidth: 1, borderColor: '#BBE7FF66' },
});
