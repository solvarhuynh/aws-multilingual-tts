import { useLayoutEffect, useState } from "react";
import type { ThemeMode } from "../lib/types";

export function setBrowserTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#000000" : "#edf4f9");
}

export function useTheme(mode: ThemeMode, visible = true) {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");
  useLayoutEffect(() => {
    if (!visible) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const next = mode === "dark" || (mode === "system" && media.matches);
      setBrowserTheme(next);
      setDark(next);
    };
    update();
    if (mode === "system") media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [mode, visible]);
  return dark;
}
