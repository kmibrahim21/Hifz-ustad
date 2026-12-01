import type { QuranSurahData } from '../types/hifz';

const LEGACY_SURAH_CACHE_PREFIX = 'hifz_ustad_surah_v1_';
const memoryCache = new Map<number, QuranSurahData>();
let legacySurahCacheCleaned = false;

/**
 * Removes legacy full-surah localStorage entries to prevent 5MB quota overflow
 * that could block saving student sabak records.
 */
function cleanupLegacySurahLocalStorage(): void {
  if (legacySurahCacheCleaned || typeof window === 'undefined') return;
  legacySurahCacheCleaned = true;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LEGACY_SURAH_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

export async function fetchVerifiedSurah(surahId: number): Promise<QuranSurahData | null> {
  cleanupLegacySurahLocalStorage();

  if (!Number.isInteger(surahId) || surahId < 1 || surahId > 114) {
    return null;
  }

  const mem = memoryCache.get(surahId);
  if (mem) return mem;

  // Fetch directly from static /public/quran/${surahId}.json (relies on browser HTTP cache)
  try {
    const response = await fetch(`/quran/${surahId}.json`);
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;

    const data = (await response.json()) as QuranSurahData;
    if (!data || !Array.isArray(data.verses) || data.verses.length === 0) {
      return null;
    }

    memoryCache.set(surahId, data);
    return data;
  } catch {
    return null;
  }
}
