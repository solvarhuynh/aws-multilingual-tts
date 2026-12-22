export const EMBEDDED_APP = '/mobile/index.html';
export const LAYOUT_MESSAGE = 'tts:browser-layout';

export const appScreens = {
  dashboard: '/',
  studio: '/compose?mode=speech',
  translation: '/compose?mode=translation',
  live: '/live',
  voices: '/voices',
  library: '/library',
  audiobooks: '/audiobooks',
  settings: '/settings',
  help: '/help',
} as const;

export function webPage(path: string): string | undefined {
  if (path === '/recording') return 'library';
  if (path === '/tools') return 'dashboard';
  return Object.entries(appScreens).find(([, route]) => route === path)?.[0];
}

export function appScreen(hash: string) {
  const page = hash.slice(1);
  return page === 'documents' ? appScreens.studio :
    Object.hasOwn(appScreens, page) ? appScreens[page as keyof typeof appScreens] : undefined;
}
