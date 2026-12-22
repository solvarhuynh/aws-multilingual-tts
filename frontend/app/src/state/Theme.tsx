import { createContext, useContext } from 'react';

export const light = {
  bg: '#F2F2F7', surface: '#FFFFFF', raised: '#E8E9EF', text: '#16171B', secondary: '#5B5F69',
  faint: '#707480', line: '#DCDDE4', blue: '#006EBB', blueSoft: '#E1F1FF', glass: '#ffffffce', dock: '#fffffff0', indicator: '#eaeaef',
  glassLine: '#17172219', danger: '#B7283D', orange: '#905000', orangeSoft: '#FFF1DF', invert: '#FFFFFF',
};
export const dark: typeof light = {
  bg: '#000000', surface: '#1C1C1E', raised: '#2C2C2E', text: '#F8F8FA', secondary: '#B7B7C0',
  faint: '#9B9BA5', line: '#38383A', blue: '#60BCFF', blueSoft: '#103451', glass: '#252528ce', dock: '#1c1c1eeb', indicator: '#38383a',
  glassLine: '#ffffff19', danger: '#FF8F9D', orange: '#FFC06F', orangeSoft: '#392815', invert: '#061721',
};

export type Theme = { colors: typeof light; isDark: boolean; reducedMotion: boolean; active: boolean; haptic: () => void };
export const ThemeContext = createContext<Theme | null>(null);

/** Nút, chữ và icon chỉ đọc giao diện ở đây, nên không vẽ lại khi lịch sử, giọng hay bản nháp đổi. */
export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('Thiếu ThemeContext');
  return value;
}
