import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { createLiveOrb, type LiveOrb as Orb } from '../../../shared/live-orb';
import { ORB_SIZE, OrbFallback, type LiveOrbProps } from './LiveOrbFallback';

export default function LiveOrb({ state, level }: LiveOrbProps) {
  const orbRef = useRef<Orb | null>(null);
  const latest = useRef({ state, level });
  const mounted = useRef(true);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    latest.current = { state, level };
    orbRef.current?.update(state);
  }, [state, level]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; orbRef.current?.dispose(); orbRef.current = null; };
  }, []);

  const start = useCallback((gl: ExpoWebGLRenderingContext) => {
    if (!mounted.current) return;
    orbRef.current?.dispose();
    try {
      orbRef.current = createLiveOrb(gl, latest.current.state, () => latest.current.level(), () => gl.endFrameEXP());
    } catch (error) {
      console.warn('Live dùng quả cầu tĩnh vì không dựng được WebGL.', error);
      setFailed(true);
    }
  }, []);

  return <View style={styles.box}>
    {failed ? <OrbFallback /> : <GLView style={styles.box} msaaSamples={0} onContextCreate={start} />}
  </View>;
}

const styles = StyleSheet.create({ box: { width: ORB_SIZE, height: ORB_SIZE } });
