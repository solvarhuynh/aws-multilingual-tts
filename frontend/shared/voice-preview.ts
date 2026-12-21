const sampleProviders = new Set(['azure', 'gemini', 'polly']);
const sampleSegment = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const unavailableVoiceSample = 'Giọng này chưa có mẫu nghe thử hoặc không tải được mẫu.';

export function voiceSampleUrl(apiBase: string, provider: string, lang: string, voice: string) {
  if (!sampleProviders.has(provider) || !sampleSegment.test(lang) || !sampleSegment.test(voice)) return null;
  const path = `/voice-samples/v1/${provider}/${lang}/${voice}.mp3`;
  // Local Vite serves assets at the web root while /api is proxied separately.
  if (apiBase.startsWith('/') && !apiBase.startsWith('//')) return path;
  try {
    const url = new URL(apiBase);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin + path : null;
  } catch {
    return null;
  }
}
