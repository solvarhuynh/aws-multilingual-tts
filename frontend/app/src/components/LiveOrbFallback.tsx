import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { LiveOrbState } from '../../../shared/live-orb';

export const ORB_SIZE = 300;
export type LiveOrbProps = { state: LiveOrbState; level: () => number };

/** Quả cầu tĩnh khi thiết bị không dựng được WebGL. */
export function OrbFallback() {
  return <View style={styles.orb}>
    <LinearGradient colors={['#05070d', '#131a2b', '#3f7f96']} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
    <LinearGradient colors={['#5fb4ff00', '#ffffff', '#5fb4ff00']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.beam} />
  </View>;
}

const styles = StyleSheet.create({
  orb: { position: 'absolute', left: ORB_SIZE * 0.17, top: ORB_SIZE * 0.17, width: ORB_SIZE * 0.66, height: ORB_SIZE * 0.66,
    borderRadius: ORB_SIZE * 0.33, overflow: 'hidden', borderWidth: 1, borderColor: '#ffffff38', justifyContent: 'center' },
  beam: { height: 3, marginHorizontal: 22 },
});
