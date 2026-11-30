import type { QuranSurahData } from '../types/hifz';

const CACHE_PREFIX = 'hifz_ustad_surah_v1_';
const memoryCache = new Map<number, QuranSurahData>();

export async function fetchVerifiedSurah(surahId: number): Promise<QuranSurahData | null> {
  if (!Number.isInteger(surahId) || surahId < 1 || surahId > 114) {
    return null;
  }

  const mem = memoryCache.get(surahId);
  if (mem) return mem;

  // Check localStorage cache first for instant offline-friendly loading
  try {
    const cachedRaw = localStorage.getItem(`${CACHE_PREFIX}${surahId}`);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as QuranSurahData;
      if (parsed && parsed.id === surahId && Array.isArray(parsed.verses) && parsed.verses.length > 0) {
        memoryCache.set(surahId, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  // Fetch verified Tanzil Uthmani text from local server endpoint
  try {
    const response = await fetch(`/api/quran/surah/${surahId}`);
    if (!response.ok) return null;
    const data = (await response.json()) as QuranSurahData;
    if (!data || !Array.isArray(data.verses) || data.verses.length === 0) {
      return null;
    }

    memoryCache.set(surahId, data);
    try {
      localStorage.setItem(`${CACHE_PREFIX}${surahId}`, JSON.stringify(data));
    } catch {
      // Ignore quota exceeded on low-end phones
    }
    return data;
  } catch {
    return null;
  }
}
