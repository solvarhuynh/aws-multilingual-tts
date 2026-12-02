import { useLayoutEffect } from "react";
import type { ThemeMode } from "../lib/types";

export function setBrowserTheme(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#000000" : "#edf4f9");
}

export function useTheme(mode: ThemeMode, visible = true) {
  useLayoutEffect(() => {
    if (!visible) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setBrowserTheme(mode === "dark" || (mode === "system" && media.matches));
    update();
    if (mode === "system") media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [mode, visible]);
}
