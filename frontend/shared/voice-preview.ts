import azureSamples from './azure-voice-samples.json';

const sampleProviders = new Set(['azure', 'gemini', 'polly']);
const sampleSegment = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const geminiVoices = new Set([
  'Kore', 'Puck', 'Zephyr', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe',
  'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi',
  'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi',
  'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
]);
const azureFilenames: Readonly<Record<string, string>> = azureSamples;

export const unavailableVoiceSample = 'Giọng này chưa có mẫu nghe thử hoặc không tải được mẫu.';
export const geminiVoiceSampleHint = 'Mẫu nghe thử Gemini bằng tiếng Anh.';
export const VOICE_SAMPLE_MAX_SECONDS = 8;

export function voiceSampleUrl(apiBase: string, provider: string, lang: string, voice: string) {
  if (!sampleProviders.has(provider) || !sampleSegment.test(lang) || !sampleSegment.test(voice)) return null;
  // Official Gemini samples are shared across locales and do not use the TTS API.
  if (provider === 'gemini') return geminiVoices.has(voice)
    ? `https://www.gstatic.com/aistudio/voices/samples/${voice}.wav` : null;
  // Filenames (including case) come from Microsoft's public Voice Gallery, not a naming guess.
  const azureLocale = lang === 'cmn-CN' ? 'zh-CN' : lang;
  if (provider === 'azure' && voice.startsWith(`${azureLocale}-`) && Object.hasOwn(azureFilenames, voice)) {
    return `https://ai.azure.com/speechassetscache/ttsvoice/Masterpieces/${azureFilenames[voice]}`;
  }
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
