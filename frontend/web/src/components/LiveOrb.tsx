import { useEffect, useRef, useState } from "react";
import { createLiveOrb, type LiveOrb as Orb, type LiveOrbState } from "../../../shared/live-orb";

function pageAppearance() {
  const { theme, motion } = document.documentElement.dataset;
  return {
    dark: theme === "dark",
    still: motion === "reduced" || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  };
}

export default function LiveOrb({ live, connecting, speaking, level, onPress }: {
  live: boolean; connecting: boolean; speaking: boolean; level: () => number; onPress?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const orbRef = useRef<Orb | null>(null);
  const levelRef = useRef(level);
  levelRef.current = level;
  const [appearance, setAppearance] = useState(pageAppearance);
  const [ready, setReady] = useState(false);
  const state: LiveOrbState = { live, connecting, speaking, ...appearance, paused: false };
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const refresh = () => setAppearance(pageAppearance());
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const observer = new MutationObserver(refresh);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-motion"] });
    media.addEventListener("change", refresh);
    refresh();
    return () => { observer.disconnect(); media.removeEventListener("change", refresh); };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const size = Math.round((canvas.clientWidth || 320) * Math.min(2, window.devicePixelRatio || 1));
      if (canvas.width === size) return;
      canvas.width = canvas.height = size;
      orbRef.current?.update(stateRef.current);
    };
    const release = () => { orbRef.current?.dispose(); orbRef.current = null; };
    const build = () => {
      release();
      resize();
      const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false });
      try {
        orbRef.current = gl && createLiveOrb(gl, stateRef.current, () => levelRef.current());
      } catch (error) {
        console.warn("Live dùng quả cầu tĩnh vì không dựng được WebGL.", error);
      }
      setReady(Boolean(orbRef.current));
    };
    const lost = (event: Event) => { event.preventDefault(); release(); setReady(false); };
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", build);
    window.addEventListener("resize", resize);
    build();
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", build);
      window.removeEventListener("resize", resize);
      release();
    };
  }, []);

  useEffect(() => {
    orbRef.current?.update(stateRef.current);
  }, [live, connecting, speaking, appearance]);

  return <div className={`live-orb ${ready ? "is-ready" : ""}`} aria-hidden="true">
    <canvas ref={canvasRef} />
    {onPress && <span className="live-orb-hit" onClick={onPress} />}
  </div>;
}
