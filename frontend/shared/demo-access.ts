export const DEMO_TOKEN_STORAGE = 'voxa.demoToken.v1';

export function readDemoToken(): string | null {
  try {
    const token: unknown = JSON.parse(window.localStorage.getItem(DEMO_TOKEN_STORAGE) ?? 'null');
    return typeof token === 'string' ? token : null;
  } catch {
    return null;
  }
}

export function writeDemoToken(token: string): boolean {
  try {
    window.localStorage.setItem(DEMO_TOKEN_STORAGE, JSON.stringify(token.trim()));
    return true;
  } catch {
    return false;
  }
}
