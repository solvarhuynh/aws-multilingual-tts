import { expressionOptions } from './expression';
import type { CatalogLanguage } from './voices';

export const DEFAULT_READING_SPEED = 0.9;
export const MIN_READING_SPEED = 0.7;
export const MAX_READING_SPEED = 1.2;

type VoicePreference = {
  lang?: string;
  voice?: string;
  speed?: number;
  style?: string;
  intensity?: number;
};
export type VoiceSettings = Record<string, VoicePreference>;

export function readVoiceSettings(input: unknown): VoiceSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return Object.fromEntries(Object.entries(input).flatMap(([key, value]) => {
    if (!/^(speech|translation)\/[a-z]*$/.test(key) || !value || typeof value !== 'object') return [];
    const { lang, voice, speed, style, intensity } = value as VoicePreference;
    return [[key, {
      lang: typeof lang === 'string' ? lang : undefined,
      voice: typeof voice === 'string' ? voice : undefined,
      speed: validRange(speed, MIN_READING_SPEED, MAX_READING_SPEED, DEFAULT_READING_SPEED),
      style: typeof style === 'string' ? style : undefined,
      intensity: validRange(intensity, 0.1, 2, 1),
    }]];
  }));
}

function validRange(value: number | undefined, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export function resolveProvider(catalog: CatalogLanguage[], requested: string) {
  const usable = (item: CatalogLanguage) => item.available !== false && item.voices.length > 0;
  if (catalog.some(item => item.provider === requested)) return requested;
  return catalog.find(usable)?.provider ?? catalog[0]?.provider ?? '';
}

export function resolveVoiceSettings(languages: CatalogLanguage[], preferred: VoicePreference = {}, defaultLang = 'vi-VN') {
  const lang = preferred.lang || defaultLang;
  const available = languages.filter(item => item.voices.length > 0);
  const language = available.find(item => item.lang === lang) ?? available.find(item => item.lang === defaultLang) ?? available[0];
  const savedVoice = language?.lang === preferred.lang ? language?.voices.find(item => item.id === preferred.voice) : undefined;
  const voice = savedVoice ?? language?.voices[0];
  const styles = expressionOptions(voice?.styles, language?.autoEmotionEnabled);
  const style = savedVoice && styles.some(item => item.value === preferred.style) ? preferred.style! : 'neutral';
  return {
    lang: language?.lang ?? lang,
    language, voice: voice?.id ?? '', styles, style,
    speed: validRange(preferred.speed, MIN_READING_SPEED, MAX_READING_SPEED, DEFAULT_READING_SPEED),
    intensity: style !== 'neutral' && voice?.styleIntensityRange ? validRange(preferred.intensity, 0.1, 2, 1) : 1,
  };
}

export function updateVoiceSettings(settings: VoiceSettings, key: string, patch: VoicePreference): VoiceSettings {
  const previous = settings[key] ?? {};
  const changedVoice = (patch.voice !== undefined && patch.voice !== previous.voice) || (patch.lang !== undefined && patch.lang !== previous.lang);
  return { ...settings, [key]: { ...previous, ...(changedVoice ? { style: 'neutral', intensity: 1 } : {}), ...patch } };
}
