import type { CatalogLanguage } from './voices';

export function greeting(hour: number) {
  if (hour >= 5 && hour < 12) return 'Chào buổi sáng';
  return hour >= 12 && hour < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
}

export function catalogCounts(catalog: CatalogLanguage[]) {
  if (!catalog.length) return {};
  const languages = new Set<string>();
  const voices = new Set<string>();
  for (const item of catalog) {
    if (item.available === false || !item.voices.length) continue;
    languages.add(item.lang);
    // Một giọng Gemini có thể đọc ở nhiều vùng ngôn ngữ.
    for (const voice of item.voices) voices.add(item.provider + ':' + voice.id);
  }
  return { languages: languages.size, voices: voices.size };
}
