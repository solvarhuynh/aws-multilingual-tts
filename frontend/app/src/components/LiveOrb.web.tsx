import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { createLiveOrb, type LiveOrb as Orb } from '../../../shared/live-orb';
import { ORB_SIZE, OrbFallback, type LiveOrbProps } from './LiveOrbFallback';

export default function LiveOrb({ state, level }: LiveOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const orbRef = useRef<Orb | null>(null);
  const latest = useRef({ state, level });
  const [ready, setReady] = useState(true);
  useLayoutEffect(() => {
    latest.current = { state, level };
    orbRef.current?.update(state);
  }, [state, level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const release = () => { orbRef.current?.dispose(); orbRef.current = null; };
    const build = () => {
      release();
      const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false });
      try {
        orbRef.current = gl && createLiveOrb(gl, latest.current.state, () => latest.current.level());
      } catch (error) {
        console.warn('Live dùng quả cầu tĩnh vì không dựng được WebGL.', error);
      }
      setReady(Boolean(orbRef.current));
    };
    const lost = (event: Event) => { event.preventDefault(); release(); setReady(false); };
    canvas.width = canvas.height = Math.round(ORB_SIZE * Math.min(3, window.devicePixelRatio || 1));
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', build);
    build();
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', build);
      release();
    };
  }, []);

  return <View style={styles.box}>
    {!ready && <OrbFallback />}
    <canvas ref={canvasRef} aria-hidden style={{ width: ORB_SIZE, height: ORB_SIZE, opacity: ready ? 1 : 0 }} />
  </View>;
}

const styles = StyleSheet.create({ box: { width: ORB_SIZE, height: ORB_SIZE } });
