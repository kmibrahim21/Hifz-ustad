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

  // Load verified Tanzil Uthmani JSON from static /public/quran first (works with zero backend),
  // then fall back to /api/quran/surah/:id if needed.
  const endpoints = [`/quran/${surahId}.json`, `/api/quran/surah/${surahId}`];

  for (const url of endpoints) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) continue;

      const data = (await response.json()) as QuranSurahData;
      if (!data || !Array.isArray(data.verses) || data.verses.length === 0) {
        continue;
      }

      memoryCache.set(surahId, data);
      try {
        localStorage.setItem(`${CACHE_PREFIX}${surahId}`, JSON.stringify(data));
      } catch {
        // Ignore quota exceeded on low-end phones
      }
      return data;
    } catch {
      // Try next source
    }
  }

  return null;
}
