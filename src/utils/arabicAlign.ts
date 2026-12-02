import type {
  AcousticAnalysis,
  EvaluatedAyah,
  EvaluatedWord,
  MakhrajHint,
  QuranAyah,
  RecitationEvaluation,
  TajweedHint,
} from '../types/hifz';
import { toBnDigits } from './bangla';

/**
 * Strips Uthmani diacritics, pause marks, and normalizes Arabic letter variants
 * ONLY for deterministic word-by-word comparison. Never used to alter displayed Quran text.
 */
export function normalizeArabicWord(word: string): string {
  return (
    word
      // Normalize Uthmani small high yeh (\u06E7, e.g. إِبۡرَٰهِـۧمَ / ٱلنَّبِيِّـۧنَ) -> standard yeh
      .replace(/\u06E7/g, '\u064A')
      // Remove Quranic annotation signs, rub el hizb, sajdah, small high/low marks
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u08D3-\u08FF]/g, '')
      // Remove punctuation & non-Arabic symbols
      .replace(/[^\u0621-\u064A\u0671]/g, '')
      // Normalize Alef Wasla, Alef with Hamza/Madda -> plain Alef
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
      // Normalize Uthmani standalone Hamza + Alef (ءَا, e.g. ءَامَنُواْ / ءَادَمَ) -> plain Alef (matches آمنوا / آدم)
      .replace(/\u0621\u0627/g, '\u0627')
      // Normalize Ya / Alef Maqsura
      .replace(/\u0649/g, '\u064A')
      // Normalize Teh Marbuta -> Heh
      .replace(/\u0629/g, '\u0647')
      // Normalize Waw/Yeh with hamza
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0626/g, '\u064A')
      .trim()
  );
}

const _levBuf = new Uint16Array(128);

function isUthmaniOrthographicEquivalent(
  a: string,
  b: string,
  expectedHasDaggerAlif: boolean,
): boolean {
  // Accept Uthmani dagger-alif (\u0670) differences only when the Quranic word actually has \u0670
  if (expectedHasDaggerAlif) {
    const stripAlef = (s: string) => s.replace(/\u0627/g, '');
    if (stripAlef(a) === stripAlef(b)) {
      return true;
    }
    // Uthmani وٰ as Alef: e.g. ٱلصَّلَوٰةَ/الصلاة, ٱلزَّكَوٰةَ/الزكاة, ٱلۡحَيَوٰةَ/الحياة, ٱلرِّبَوٰاْ/الربا
    const uthmaniWawAsAlef = a.replace(/\u0648(?=\u0647|\u062A|\u0627|$)/g, '\u0627');
    if (stripAlef(uthmaniWawAsAlef) === stripAlef(b)) {
      return true;
    }
  }

  // Explicit Uthmani vs standard Arabic equivalents
  if (a === 'بسم' && b === 'باسم') return true;
  if (
    (a === 'ابرهم' && b === 'ابراهيم') ||
    (a.endsWith('ابرهم') && b === `${a.slice(0, -5)}ابراهيم`) ||
    (a === 'ابرهيم' && b === 'ابراهيم') ||
    (a.endsWith('ابرهيم') && b === `${a.slice(0, -6)}ابراهيم`)
  ) {
    return true;
  }
  if ((a === 'الرحمن' && b === 'الرحمان') || (a === 'الرحمان' && b === 'الرحمن')) {
    return true;
  }
  if (a === 'الصلوه' && b === 'الصلاه') {
    return true;
  }
  if (
    (a === 'هولاء' || a === 'هاولاء') &&
    (b === 'هولاء' || b === 'هاولاء')
  ) {
    return true;
  }

  return false;
}

function arabicWordSimilarityNormalized(
  a: string,
  b: string,
  expectedHasDaggerAlif: boolean,
): number {
  if (!a || !b) return 0;
  if (a === b) return 1;

  if (isUthmaniOrthographicEquivalent(a, b, expectedHasDaggerAlif)) {
    return 0.96;
  }

  const m = a.length;
  const n = b.length;
  const maxLen = m > n ? m : n;
  if (maxLen === 0) return 0;

  // Fast length-difference bound: any consonant difference is capped at <= 0.65
  const lenDiff = m > n ? m - n : n - m;
  if (lenDiff >= 4) {
    return Math.min(1 - lenDiff / maxLen, 0.65);
  }

  const dp = n + 1 <= _levBuf.length ? _levBuf : new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = dp[j] + 1;
      const ins = dp[j - 1] + 1;
      const sub = prev + cost;
      dp[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
      prev = temp;
    }
  }

  const dist = dp[n];
  const rawSim = 1 - dist / maxLen;
  // Strict rule: ANY consonant difference (dist >= 1) on words of ANY length MUST return <= 0.65
  // so it is always caught as 'wrong' and never falsely marked 'correct'.
  if (dist >= 1) {
    return rawSim < 0.65 ? rawSim : 0.65;
  }
  return rawSim;
}

/**
 * Computes strict Quranic Arabic word similarity (0 to 1):
 * - Catches real 1-letter Hifz mistakes on words of ANY length (<= 0.65, below the 0.72 match threshold)
 * - Accurately accepts genuine Uthmani vs standard Arabic ASR orthography differences:
 *   e.g., dagger alif (\u0670) in مَٰلِكِ/مالك, ٱلرَّحۡمَٰنِ/الرحمن, ٱلصَّلَوٰةَ/الصلاة,
 *   بِسۡمِ/باسم, إِبۡرَٰهِـۧمَ/ابراهيم, and هَٰٓؤُلَآءِ/هؤلاء.
 */
export function arabicWordSimilarity(expectedRaw: string, spokenRaw: string): number {
  return arabicWordSimilarityNormalized(
    normalizeArabicWord(expectedRaw),
    normalizeArabicWord(spokenRaw),
    expectedRaw.includes('\u0670'),
  );
}

type CoreHarakat = 'fatha' | 'kasra' | 'damma' | 'fathatan' | 'dammatan' | 'kasratan' | 'sukun';

const HARAKAT_LABEL_BN: Record<CoreHarakat, string> = {
  fatha: 'যবর',
  kasra: 'যের',
  damma: 'পেশ',
  fathatan: 'দুই যবর',
  dammatan: 'দুই পেশ',
  kasratan: 'দুই যের',
  sukun: 'জযম (সাকিন)',
};

interface LetterWithHarakat {
  letter: string;
  vowel: CoreHarakat | null;
}

function extractLettersWithHarakat(word: string): LetterWithHarakat[] {
  const result: LetterWithHarakat[] = [];

  for (const ch of word) {
    if (ch === '\u064E') {
      if (result.length > 0) result[result.length - 1].vowel = 'fatha';
      continue;
    }
    if (ch === '\u0650') {
      if (result.length > 0) result[result.length - 1].vowel = 'kasra';
      continue;
    }
    if (ch === '\u064F') {
      if (result.length > 0) result[result.length - 1].vowel = 'damma';
      continue;
    }
    if (ch === '\u064B') {
      if (result.length > 0) result[result.length - 1].vowel = 'fathatan';
      continue;
    }
    if (ch === '\u064C') {
      if (result.length > 0) result[result.length - 1].vowel = 'dammatan';
      continue;
    }
    if (ch === '\u064D') {
      if (result.length > 0) result[result.length - 1].vowel = 'kasratan';
      continue;
    }
    if (ch === '\u0652' || ch === '\u06E1') {
      if (result.length > 0 && result[result.length - 1].vowel === null) {
        result[result.length - 1].vowel = 'sukun';
      }
      continue;
    }

    const norm = normalizeArabicWord(ch);
    if (norm.length === 1) {
      result.push({ letter: norm, vowel: null });
    }
  }

  return result;
}

function isExplicitVowel(v: CoreHarakat | null): v is Exclude<CoreHarakat, 'sukun'> {
  return v !== null && v !== 'sukun';
}

/**
 * Compares core Arabic vowels (যবর/যের/পেশ/তানভীন/জযম) between verified Uthmani Quran word
 * and diacritized ASR output (e.g. whisper-base-ar-quran).
 * Respects Quranic waqf (final sukun) and Uthmani dagger-alif / hamzatul-wasl conventions.
 */
export function compareWordHarakat(
  expectedRaw: string,
  spokenRaw: string,
): { isMatch: boolean; noteBn?: string } {
  // Only compare when the spoken word actually carries Arabic vowel diacritics
  if (!/[\u064B-\u0650]/.test(spokenRaw)) {
    return { isMatch: true };
  }

  let exp = extractLettersWithHarakat(expectedRaw);
  let spk = extractLettersWithHarakat(spokenRaw);
  if (exp.length === 0 || spk.length === 0) {
    return { isMatch: true };
  }

  // Ignore unvoweled ASR orthography that only adds a lone trailing fathatan (e.g. أحداً / شيئاً)
  const explicitSpkVowels = spk.filter((item) => isExplicitVowel(item.vowel)).length;
  if (
    spk.length >= 3 &&
    explicitSpkVowels === 1 &&
    spk[spk.length - 1].vowel === 'fathatan'
  ) {
    return { isMatch: true };
  }

  // If lengths differ because of Uthmani dagger alif (\u0670) vs standard written Alef, strip unvoweled Alef
  if (exp.length !== spk.length && /\u0670/.test(expectedRaw)) {
    const stripSilentAlef = (arr: LetterWithHarakat[]) =>
      arr.filter((item, idx) => !(item.letter === '\u0627' && item.vowel === null && idx > 0));
    exp = stripSilentAlef(exp);
    spk = stripSilentAlef(spk);
  }

  // Align matching base letters greedily with small lookahead
  const pairs: Array<{
    exp: LetterWithHarakat;
    spk: LetterWithHarakat;
    expIdx: number;
  }> = [];

  let i = 0;
  let j = 0;
  while (i < exp.length && j < spk.length) {
    if (exp[i].letter === spk[j].letter) {
      pairs.push({ exp: exp[i], spk: spk[j], expIdx: i });
      i++;
      j++;
    } else if (i + 1 < exp.length && exp[i + 1].letter === spk[j].letter) {
      i++;
    } else if (j + 1 < spk.length && exp[i].letter === spk[j + 1].letter) {
      j++;
    } else {
      i++;
      j++;
    }
  }

  const lastExpIdx = exp.length - 1;
  const startsWithAl = exp.length >= 2 && exp[0].letter === '\u0627' && exp[1].letter === '\u0644';
  const hasRichDiacritization = explicitSpkVowels >= 2 || spk.length <= 2;

  for (const pair of pairs) {
    const { exp: e, spk: s, expIdx } = pair;
    const isLast = expIdx === lastExpIdx;

    // Skip Hamzatul-Wasl / definite article Alef and silent Alef seats
    if (expIdx === 0 && startsWithAl) continue;
    if (e.letter === '\u0627' && (!isExplicitVowel(e.vowel) || !isExplicitVowel(s.vowel))) continue;

    // Allow valid Quranic Waqf on the final letter (final vowel dropped to sukun, or fathatan -> fatha)
    if (isLast) {
      if (s.vowel === null || s.vowel === 'sukun') continue;
      if (e.vowel === 'fathatan' && s.vowel === 'fatha') continue;
    }

    // 1. Explicit vowel mismatch (e.g., fatha vs kasra, damma vs fatha, tanween mismatch)
    if (isExplicitVowel(e.vowel) && isExplicitVowel(s.vowel) && e.vowel !== s.vowel) {
      return {
        isMatch: false,
        noteBn: `${HARAKAT_LABEL_BN[e.vowel]}-এর বদলে ${HARAKAT_LABEL_BN[s.vowel]}`,
      };
    }

    // 2. Non-final sukun vs explicit vowel mismatch only on richly diacritized ASR output
    const isMaddOrLam =
      e.letter === '\u0627' ||
      e.letter === '\u0648' ||
      e.letter === '\u064A' ||
      e.letter === '\u0644';
    if (
      hasRichDiacritization &&
      !isLast &&
      !isMaddOrLam &&
      e.vowel !== null &&
      s.vowel !== null &&
      e.vowel !== s.vowel
    ) {
      if (
        (e.vowel === 'sukun' && isExplicitVowel(s.vowel)) ||
        (isExplicitVowel(e.vowel) && s.vowel === 'sukun')
      ) {
        return {
          isMatch: false,
          noteBn: `${HARAKAT_LABEL_BN[e.vowel]}-এর বদলে ${HARAKAT_LABEL_BN[s.vowel]}`,
        };
      }
    }
  }

  return { isMatch: true };
}

export function splitArabicWords(text: string): string[] {
  return text
    .replace(/[\u2009\u200A]/g, '')
    .trim()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => normalizeArabicWord(w).length > 0);
}

export interface WordAudioRange {
  startSec: number;
  endSec: number;
}

function arabicPhoneticWeight(word: string, isFirst: boolean): number {
  const norm = normalizeArabicWord(word);
  let w = Math.max(1.5, norm.length);
  const maddMatches = word.match(/[\u0627\u0648\u064A\u0649\u0670\u0653]/g);
  if (maddMatches) w += maddMatches.length * 0.65;
  const shaddahMatches = word.match(/\u0651/g);
  if (shaddahMatches) w += shaddahMatches.length * 0.55;
  if (!isFirst && norm.startsWith('\u0627\u0644')) {
    w -= 0.55;
  }
  return Math.max(1.2, w);
}

/**
 * Computes tight, sample-accurate per-word [startSec, endSec] intervals in pcm16k[startSample..endSample]
 * using 10ms RMS energy envelopes, phonetic duration weighting, and local energy-valley snapping
 * so each word starts/ends cleanly at inter-word dips without neighbor word bleed.
 */
function assignWordsInsideFrameSpan(
  rms: Float32Array,
  firstFrame: number,
  speechStart: number,
  speechEnd: number,
  words: string[],
  noiseFloor: number,
  dynRange: number,
  voicedThreshold: number,
  tailThreshold: number,
): WordAudioRange[] {
  const FRAME_SIZE = 160;
  if (words.length === 0) return [];
  if (words.length === 1) {
    const startSec = ((firstFrame + speechStart) * FRAME_SIZE) / 16000;
    const endSec = Math.max(
      startSec + 0.18,
      ((firstFrame + speechEnd + 1) * FRAME_SIZE) / 16000,
    );
    return [{ startSec, endSec }];
  }

  const spanCount = Math.max(1, speechEnd - speechStart + 1);
  const cumSpeech = new Float64Array(spanCount + 1);
  for (let i = 0; i < spanCount; i++) {
    const e = rms[speechStart + i];
    const step =
      e >= voicedThreshold
        ? Math.max(0.45, Math.min(1.5, (e - noiseFloor) / dynRange))
        : 0.02;
    cumSpeech[i + 1] = cumSpeech[i] + step;
  }
  const totalSpeechActivity = cumSpeech[spanCount] || spanCount;

  const weights = words.map((w, idx) => arabicPhoneticWeight(w, idx === 0));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || words.length;

  const minWordFrames = Math.max(
    6,
    Math.min(18, Math.floor(spanCount / Math.max(2, words.length * 1.8))),
  );
  const avgSpan = spanCount / words.length;
  const searchHalf = Math.max(10, Math.round(avgSpan * 0.65));

  const boundaries = new Int32Array(words.length + 1);
  boundaries[0] = speechStart;
  boundaries[words.length] = speechEnd + 1;

  let accWeight = 0;
  let speechCursor = 0;
  for (let k = 1; k < words.length; k++) {
    accWeight += weights[k - 1];
    const targetActivity = (accWeight / totalWeight) * totalSpeechActivity;
    while (speechCursor < spanCount && cumSpeech[speechCursor] < targetActivity) {
      speechCursor++;
    }
    const anchor = speechStart + Math.min(spanCount - 1, speechCursor);

    const lo = Math.max(boundaries[k - 1] + minWordFrames, anchor - searchHalf);
    const hi = Math.min(
      speechEnd + 1 - (words.length - k) * minWordFrames,
      anchor + searchHalf,
    );

    if (lo >= hi) {
      boundaries[k] = Math.min(speechEnd, Math.max(boundaries[k - 1] + 1, lo));
      continue;
    }

    let bestFrame = anchor;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let f = lo; f <= hi; f++) {
      const normEnergy = Math.max(0, (rms[f] - noiseFloor) / dynRange);
      const isPauseDip = rms[f] < voicedThreshold ? -0.25 : 0;
      const distNorm = (f - anchor) / Math.max(1, searchHalf);
      const cost = normEnergy + isPauseDip + distNorm * distNorm * 0.16;
      if (cost < bestCost) {
        bestCost = cost;
        bestFrame = f;
      }
    }
    boundaries[k] = bestFrame;
  }

  const ranges: WordAudioRange[] = [];
  for (let k = 0; k < words.length; k++) {
    const slotStart = boundaries[k];
    const slotEnd = Math.max(slotStart, boundaries[k + 1] - 1);

    let wStart = slotStart;
    let wEnd = slotEnd;
    while (wStart < wEnd && rms[wStart] < voicedThreshold) wStart++;
    while (wEnd > wStart && rms[wEnd] < voicedThreshold) wEnd--;

    if (wEnd - wStart < 3) {
      wStart = slotStart;
      wEnd = slotEnd;
    } else {
      while (wStart > slotStart && rms[wStart - 1] >= tailThreshold) wStart--;
      while (wEnd < slotEnd && rms[wEnd + 1] >= tailThreshold) wEnd++;
    }

    const minGuardStart = Math.max(speechStart, slotStart - 2);
    const maxGuardEnd = Math.min(speechEnd, slotEnd + 2);
    wStart = Math.max(minGuardStart, wStart - 4);
    wEnd = Math.min(maxGuardEnd, wEnd + 6);

    const startSec = ((firstFrame + wStart) * FRAME_SIZE) / 16000;
    const endSec = Math.max(
      startSec + 0.14,
      ((firstFrame + wEnd + 1) * FRAME_SIZE) / 16000,
    );
    ranges.push({ startSec, endSec });
  }

  return ranges;
}

function mapWordsToVoicedRange(
  pcm16k: Float32Array,
  startSample: number,
  endSample: number,
  words: string[],
): WordAudioRange[] {
  if (words.length === 0) return [];
  const FRAME_SIZE = 160; // 10ms at 16kHz for crisp word boundary precision
  const clampedStart = Math.max(0, Math.min(pcm16k.length, startSample));
  const clampedEnd = Math.max(clampedStart, Math.min(pcm16k.length, endSample));
  const firstFrame = Math.floor(clampedStart / FRAME_SIZE);
  const lastFrame = Math.max(firstFrame, Math.floor(clampedEnd / FRAME_SIZE) - 1);
  const frameCount = lastFrame - firstFrame + 1;

  if (frameCount <= 1) {
    const t = clampedStart / 16000;
    return words.map(() => ({ startSec: t, endSec: t + 0.32 }));
  }

  const rawRms = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    const sIdx = (firstFrame + i) * FRAME_SIZE;
    const eIdx = Math.min(pcm16k.length, sIdx + FRAME_SIZE);
    let sumSq = 0;
    const len = Math.max(1, eIdx - sIdx);
    for (let k = sIdx; k < eIdx; k++) {
      const v = pcm16k[k];
      sumSq += v * v;
    }
    rawRms[i] = Math.sqrt(sumSq / len);
  }

  // Light 3-frame smoothing preserves 10ms inter-word valleys while smoothing pitch ripples
  const rms = new Float32Array(frameCount);
  let peakRms = 0;
  for (let i = 0; i < frameCount; i++) {
    const prev = i > 0 ? rawRms[i - 1] : rawRms[i];
    const next = i + 1 < frameCount ? rawRms[i + 1] : rawRms[i];
    const val = prev * 0.25 + rawRms[i] * 0.5 + next * 0.25;
    rms[i] = val;
    if (val > peakRms) peakRms = val;
  }

  const sortedRms = Float32Array.from(rms).sort();
  const noiseFloor = sortedRms[Math.floor(frameCount * 0.12)] ?? 0;
  const speechRef = sortedRms[Math.floor(frameCount * 0.88)] ?? peakRms;
  const dynRange = Math.max(1e-5, speechRef - noiseFloor);

  const voicedThreshold =
    speechRef > noiseFloor * 1.25
      ? Math.max(0.006, Math.min(0.042, noiseFloor + dynRange * 0.16))
      : peakRms * 0.32;
  const tailThreshold =
    speechRef > noiseFloor * 1.25
      ? Math.max(0.0035, Math.min(0.024, noiseFloor + dynRange * 0.06))
      : peakRms * 0.16;

  // Detect distinct voiced speech islands separated by >= 50ms silence (5 frames)
  const rawIslands: Array<{ start: number; end: number; voicedFrames: number }> = [];
  let inIsland = false;
  let islandStart = 0;
  let lastVoiced = 0;
  let islandVoicedCount = 0;
  let silenceRun = 0;

  for (let i = 0; i < frameCount; i++) {
    if (rms[i] >= voicedThreshold) {
      if (!inIsland) {
        inIsland = true;
        islandStart = i;
        islandVoicedCount = 0;
      }
      lastVoiced = i;
      islandVoicedCount++;
      silenceRun = 0;
    } else if (inIsland) {
      silenceRun++;
      if (silenceRun >= 5) {
        if (islandVoicedCount >= 4) {
          rawIslands.push({
            start: islandStart,
            end: lastVoiced,
            voicedFrames: islandVoicedCount,
          });
        }
        inIsland = false;
        silenceRun = 0;
      }
    }
  }
  if (inIsland && islandVoicedCount >= 4) {
    rawIslands.push({
      start: islandStart,
      end: lastVoiced,
      voicedFrames: islandVoicedCount,
    });
  }

  // Expand each island cleanly through its soft consonant onset and trailing vowel tail
  const islands = rawIslands.map((isl, idx) => {
    const prevLimit = idx > 0 ? Math.floor((rawIslands[idx - 1].end + isl.start) / 2) : 0;
    const nextLimit =
      idx + 1 < rawIslands.length
        ? Math.ceil((isl.end + rawIslands[idx + 1].start) / 2)
        : frameCount - 1;
    let s = isl.start;
    let e = isl.end;
    while (s > prevLimit && rms[s - 1] >= tailThreshold) s--;
    while (e < nextLimit && rms[e + 1] >= tailThreshold) e++;
    s = Math.max(prevLimit, s - 4);
    e = Math.min(nextLimit, e + 6);
    return { start: s, end: e, voicedFrames: isl.voicedFrames };
  });

  if (islands.length > 1 && islands.length === words.length) {
    return islands.map((isl) => {
      const startSec = ((firstFrame + isl.start) * FRAME_SIZE) / 16000;
      const endSec = Math.max(
        startSec + 0.16,
        ((firstFrame + isl.end + 1) * FRAME_SIZE) / 16000,
      );
      return { startSec, endSec };
    });
  }

  if (islands.length > 1 && islands.length < words.length) {
    // Allocate >=1 word to each speech island proportionally to its voiced duration
    const totalIslFrames = islands.reduce((acc, isl) => acc + isl.voicedFrames, 0) || 1;
    const remainingWords = words.length - islands.length;
    const counts = new Array<number>(islands.length).fill(1);
    const remainders: Array<{ idx: number; frac: number }> = [];
    let assignedExtra = 0;
    for (let idx = 0; idx < islands.length; idx++) {
      const exactExtra = (islands[idx].voicedFrames / totalIslFrames) * remainingWords;
      const wholeExtra = Math.floor(exactExtra);
      counts[idx] += wholeExtra;
      assignedExtra += wholeExtra;
      remainders.push({ idx, frac: exactExtra - wholeExtra });
    }
    remainders.sort((a, b) => b.frac - a.frac);
    for (let r = 0; r < remainingWords - assignedExtra; r++) {
      counts[remainders[r].idx]++;
    }

    const out: WordAudioRange[] = [];
    let wordCursor = 0;
    for (let idx = 0; idx < islands.length; idx++) {
      const isl = islands[idx];
      const sliceWords = words.slice(wordCursor, wordCursor + counts[idx]);
      wordCursor += counts[idx];
      out.push(
        ...assignWordsInsideFrameSpan(
          rms,
          firstFrame,
          isl.start,
          isl.end,
          sliceWords,
          noiseFloor,
          dynRange,
          voicedThreshold,
          tailThreshold,
        ),
      );
    }
    return out;
  }

  const outerStart = islands.length > 0 ? islands[0].start : 0;
  const outerEnd = islands.length > 0 ? islands[islands.length - 1].end : frameCount - 1;
  return assignWordsInsideFrameSpan(
    rms,
    firstFrame,
    outerStart,
    outerEnd,
    words,
    noiseFloor,
    dynRange,
    voicedThreshold,
    tailThreshold,
  );
}

export function alignSpokenWordsToPcmRanges(
  pcm16k: Float32Array,
  spokenTokens: string[],
  chunkSegments?: Array<{ startSample: number; endSample: number; text: string }>,
): WordAudioRange[] {
  if (spokenTokens.length === 0 || pcm16k.length === 0) return [];

  if (chunkSegments && chunkSegments.length > 0) {
    const chunkRanges: WordAudioRange[] = [];
    for (const seg of chunkSegments) {
      const words = splitArabicWords(seg.text);
      if (words.length === 0) continue;
      chunkRanges.push(...mapWordsToVoicedRange(pcm16k, seg.startSample, seg.endSample, words));
    }
    if (chunkRanges.length === spokenTokens.length) {
      return chunkRanges;
    }
  }

  return mapWordsToVoicedRange(pcm16k, 0, pcm16k.length, spokenTokens);
}

/**
 * Merges split Arabic vocative particle ("يا" + next word) when the target Uthmani text
 * writes it joined (e.g. يَٰٓأَيُّهَا -> "يا أيها", يَٰقَوۡمِ -> "يا قوم").
 */
function normalizeSpokenForTarget(
  spokenRaw: string[],
  targetNorms: string[],
  rawRanges?: WordAudioRange[],
): { tokens: string[]; ranges: Array<WordAudioRange | undefined> } {
  const targetSet = new Set(targetNorms);
  const merged: string[] = [];
  const mergedRanges: Array<WordAudioRange | undefined> = [];

  for (let i = 0; i < spokenRaw.length; i++) {
    const currNorm = normalizeArabicWord(spokenRaw[i]);
    const rCurr = rawRanges?.[i];
    if (
      (currNorm === 'يا' || currNorm === 'ها') &&
      i + 1 < spokenRaw.length
    ) {
      const combinedNorm = currNorm + normalizeArabicWord(spokenRaw[i + 1]);
      const combinedNoAlef = 'ي' + normalizeArabicWord(spokenRaw[i + 1]);
      if (targetSet.has(combinedNorm) || targetSet.has(combinedNoAlef)) {
        const rNext = rawRanges?.[i + 1];
        merged.push(spokenRaw[i] + spokenRaw[i + 1]);
        mergedRanges.push(
          rCurr && rNext
            ? { startSec: rCurr.startSec, endSec: Math.max(rCurr.endSec, rNext.endSec) }
            : rCurr ?? rNext,
        );
        i++;
        continue;
      }
    }
    merged.push(spokenRaw[i]);
    mergedRanges.push(rCurr);
  }
  return { tokens: merged, ranges: mergedRanges };
}

interface FlatTargetToken {
  ayahIndex: number;
  ayahNumber: number;
  raw: string;
  norm: string;
}

/**
 * Detects immediately repeated / stuck words in the spoken stream
 * while preserving genuine consecutive duplicates present in the Quran (e.g., دَكًّا دَكًّا, صَفًّا صَفًّا).
 */
function preprocessSpokenTokens(
  spokenRaw: string[],
  expectedConsecutivePairs: Set<string>,
  rawRanges?: Array<WordAudioRange | undefined>,
): {
  tokens: string[];
  ranges: Array<WordAudioRange | undefined>;
  repeatedAt: Set<number>;
} {
  const tokens: string[] = [];
  const ranges: Array<WordAudioRange | undefined> = [];
  const repeatedAt = new Set<number>();

  for (let i = 0; i < spokenRaw.length; i++) {
    const curr = spokenRaw[i];
    const currRange = rawRanges?.[i];
    const prev = tokens.length > 0 ? tokens[tokens.length - 1] : null;
    if (prev && arabicWordSimilarity(prev, curr) >= 0.9) {
      const pairKey = `${normalizeArabicWord(prev)}|${normalizeArabicWord(curr)}`;
      if (!expectedConsecutivePairs.has(pairKey)) {
        const prevIdx = tokens.length - 1;
        repeatedAt.add(prevIdx);
        if (currRange && ranges[prevIdx]) {
          ranges[prevIdx] = {
            startSec: ranges[prevIdx]!.startSec,
            endSec: Math.max(ranges[prevIdx]!.endSec, currRange.endSec),
          };
        }
        continue;
      }
    }
    tokens.push(curr);
    ranges.push(currRange);
  }

  return { tokens, ranges, repeatedAt };
}

export function buildAyahFeedbackBn(
  missed: number,
  wrong: number,
  repeated: number,
  total: number,
  harakat = 0,
): string {
  if (total === 0) return 'যাচাই করা যায়নি।';
  if (missed === 0 && wrong === 0 && repeated === 0 && harakat === 0) {
    return 'মাশাআল্লাহ! এই আয়াতটি সম্পূর্ণ শুদ্ধ হয়েছে।';
  }
  if (missed === total) {
    return 'এই আয়াতটি পড়া হয়নি বা শোনা যায়নি, আবার পড়ো।';
  }

  const parts: string[] = [];
  if (missed > 0) parts.push(`${toBnDigits(missed)}টি শব্দ ছুটে গেছে`);
  if (wrong > 0) parts.push(`${toBnDigits(wrong)}টি শব্দ ভুল হয়েছে`);
  if (harakat > 0) parts.push(`${toBnDigits(harakat)}টি শব্দে হরকত ভুল হয়েছে`);
  if (repeated > 0) parts.push(`${toBnDigits(repeated)}টি শব্দে আটকে/পুনরাবৃত্তি হয়েছে`);

  return `এই আয়াতে ${parts.join(' এবং ')}, আবার পড়ো।`;
}

export function buildOverallFeedbackBn(score: number, mistakesCount: number): string {
  if (score >= 95 && mistakesCount === 0) {
    return 'মাশাআল্লাহ! অসাধারণ ও নির্ভুল তিলাওয়াত হয়েছে। আল্লাহ তোমার হিফজে বরকত দিন।';
  }
  if (score >= 85) {
    return 'খুব সুন্দর তিলাওয়াত হয়েছে! ছোট যে দু-একটি ভুল আছে তা একবার দেখে নিলেই একদম পাকা হয়ে যাবে।';
  }
  if (score >= 70) {
    return 'ভালো চেষ্টা করেছ! কমলা ও লাল রঙের শব্দগুলো কয়েকবার দেখে নিয়ে আবার তিলাওয়াত করো।';
  }
  if (score >= 40) {
    return 'এই অংশটি এখনো পুরোপুরি মুখস্থ হয়নি। আয়াতগুলো ধীরে ধীরে দেখে কয়েকবার পড়ে আবার চেষ্টা করো।';
  }
  return 'তিলাওয়াত স্পষ্ট শোনা যায়নি বা অনেক শব্দ ছুটে গেছে। শান্ত পরিবেশে স্পষ্ট কণ্ঠে আবার চেষ্টা করো।';
}

export function scoreToStars(score: number): number {
  if (score >= 92) return 5;
  if (score >= 80) return 4;
  if (score >= 65) return 3;
  if (score >= 45) return 2;
  return 1;
}

function isLeadingBismillahMatch(tokens: string[]): boolean {
  if (tokens.length < 4) return false;
  const w0 = normalizeArabicWord(tokens[0]);
  const w1 = normalizeArabicWord(tokens[1]);
  const w2 = normalizeArabicWord(tokens[2]);
  const w3 = normalizeArabicWord(tokens[3]);

  return (
    (w0 === 'بسم' || w0 === 'باسم') &&
    w1 === 'الله' &&
    (w2 === 'الرحمن' || w2 === 'الرحمان') &&
    w3 === 'الرحيم'
  );
}

/**
 * Deterministic Needleman-Wunsch word alignment between verified Quran ayahs
 * and a spoken Arabic transcription.
 */
export function evaluateRecitationDeterministic(
  targetAyahs: QuranAyah[],
  transcribedArabic: string,
  source: RecitationEvaluation['source'] = 'offline',
  optionsOrAllowBismillah?:
    | boolean
    | {
        checkHarakat?: boolean;
        spokenWordRanges?: WordAudioRange[];
        allowLeadingBismillah?: boolean;
      },
): RecitationEvaluation {
  const options =
    typeof optionsOrAllowBismillah === 'boolean'
      ? { allowLeadingBismillah: optionsOrAllowBismillah }
      : optionsOrAllowBismillah;
  const shouldCheckHarakat = Boolean(
    options?.checkHarakat || source === 'whisper-harakat' || source === 'quran-ai',
  );
  const flatTargets: FlatTargetToken[] = [];
  targetAyahs.forEach((ayah, ayahIndex) => {
    const words = splitArabicWords(ayah.text);
    for (const raw of words) {
      flatTargets.push({
        ayahIndex,
        ayahNumber: ayah.number,
        raw,
        norm: normalizeArabicWord(raw),
      });
    }
  });

  const expectedConsecutivePairs = new Set<string>();
  for (let k = 1; k < flatTargets.length; k++) {
    if (flatTargets[k].norm === flatTargets[k - 1].norm) {
      expectedConsecutivePairs.add(`${flatTargets[k - 1].norm}|${flatTargets[k].norm}`);
    }
  }

  const normalizedSpoken = normalizeSpokenForTarget(
    splitArabicWords(transcribedArabic),
    flatTargets.map((t) => t.norm),
    options?.spokenWordRanges,
  );
  let spokenRaw = normalizedSpoken.tokens;
  let normalizedRanges = normalizedSpoken.ranges;

  if (options?.allowLeadingBismillah && isLeadingBismillahMatch(spokenRaw)) {
    spokenRaw = spokenRaw.slice(4);
    normalizedRanges = normalizedRanges.slice(4);
  }

  const { tokens: spokenTokens, ranges: spokenRanges, repeatedAt } = preprocessSpokenTokens(
    spokenRaw,
    expectedConsecutivePairs,
    normalizedRanges,
  );

  const m = flatTargets.length;
  const n = spokenTokens.length;

  // Compact Banded Needleman-Wunsch DP:
  // Exact full alignment for up to ~350 words (m*n <= 120,000), and fast banded DP for half-para / multi-page passages.
  const MATCH_SCORE = 3;
  const SUB_PENALTY = -1.5;
  const GAP_TARGET = -2; // missed word
  const GAP_SPOKEN = -1.5; // extra spoken word

  const useExact = m * n <= 120_000;
  const halfBand = useExact ? Math.max(m, n) : Math.max(90, Math.abs(m - n) + 70);
  const bandWidth = halfBand * 2 + 1;
  const rowCenter = new Int32Array(m + 1);
  for (let r = 0; r <= m; r++) {
    rowCenter[r] = m > 0 ? Math.round((r * n) / m) : 0;
  }

  // trace: 1 = diag (align), 2 = up (target missed), 3 = left (extra spoken)
  const trace = new Uint8Array((m + 1) * bandWidth);
  let prevDp = new Float32Array(bandWidth).fill(Number.NEGATIVE_INFINITY);
  let currDp = new Float32Array(bandWidth).fill(Number.NEGATIVE_INFINITY);

  // Initialize row 0
  const row0Start = Math.max(0, rowCenter[0] - halfBand);
  const row0End = Math.min(n, rowCenter[0] + halfBand);
  for (let jIdx = row0Start; jIdx <= row0End; jIdx++) {
    const col = jIdx - (rowCenter[0] - halfBand);
    prevDp[col] = jIdx * GAP_SPOKEN;
    trace[col] = jIdx === 0 ? 0 : 3;
  }

  const spokenNorms = spokenTokens.map((t) => normalizeArabicWord(t));
  const targetHasDagger = flatTargets.map((t) => t.raw.includes('\u0670'));

  for (let iIdx = 1; iIdx <= m; iIdx++) {
    currDp.fill(Number.NEGATIVE_INFINITY);
    const center = rowCenter[iIdx];
    const prevCenter = rowCenter[iIdx - 1];
    const jStart = Math.max(0, center - halfBand);
    const jEnd = Math.min(n, center + halfBand);
    const rowOffset = iIdx * bandWidth;
    const expectedNorm = flatTargets[iIdx - 1].norm;
    const expectedDagger = targetHasDagger[iIdx - 1];

    for (let jIdx = jStart; jIdx <= jEnd; jIdx++) {
      const col = jIdx - (center - halfBand);

      if (jIdx === 0) {
        currDp[col] = iIdx * GAP_TARGET;
        trace[rowOffset + col] = 2;
        continue;
      }

      const prevDiagCol = jIdx - 1 - (prevCenter - halfBand);
      const prevUpCol = jIdx - (prevCenter - halfBand);

      const diagBase =
        prevDiagCol >= 0 && prevDiagCol < bandWidth ? prevDp[prevDiagCol] : Number.NEGATIVE_INFINITY;
      const upBase =
        prevUpCol >= 0 && prevUpCol < bandWidth ? prevDp[prevUpCol] : Number.NEGATIVE_INFINITY;
      const leftBase = col > 0 ? currDp[col - 1] : Number.NEGATIVE_INFINITY;

      let diagScore = Number.NEGATIVE_INFINITY;
      if (diagBase > Number.NEGATIVE_INFINITY) {
        const sim = arabicWordSimilarityNormalized(
          expectedNorm,
          spokenNorms[jIdx - 1],
          expectedDagger,
        );
        diagScore = diagBase + (sim >= 0.72 ? MATCH_SCORE * sim : SUB_PENALTY + sim);
      }
      const upScore = upBase > Number.NEGATIVE_INFINITY ? upBase + GAP_TARGET : Number.NEGATIVE_INFINITY;
      const leftScore =
        leftBase > Number.NEGATIVE_INFINITY ? leftBase + GAP_SPOKEN : Number.NEGATIVE_INFINITY;

      if (diagScore >= upScore && diagScore >= leftScore) {
        currDp[col] = diagScore;
        trace[rowOffset + col] = 1;
      } else if (upScore >= leftScore) {
        currDp[col] = upScore;
        trace[rowOffset + col] = 2;
      } else {
        currDp[col] = leftScore;
        trace[rowOffset + col] = 3;
      }
    }

    const swap = prevDp;
    prevDp = currDp;
    currDp = swap;
  }

  // Backtrack to assign status for each target token
  const alignedWords: EvaluatedWord[] = new Array(m);
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    const col = j - (rowCenter[i] - halfBand);
    const dir = col >= 0 && col < bandWidth ? trace[i * bandWidth + col] : i > 0 ? 2 : 3;

    if (i > 0 && j > 0 && dir === 1) {
      const expected = flatTargets[i - 1].raw;
      const spoken = spokenTokens[j - 1];
      const range = spokenRanges[j - 1];
      const audioFields = range
        ? {
            spokenAudioStartSec: range.startSec,
            spokenAudioEndSec: range.endSec,
          }
        : {};
      const sim = arabicWordSimilarity(expected, spoken);
      const wasRepeated = repeatedAt.has(j - 1);

      if (sim >= 0.72) {
        if (shouldCheckHarakat && /[\u064B-\u0650]/.test(spoken)) {
          const harakatCheck = compareWordHarakat(expected, spoken);
          if (!harakatCheck.isMatch) {
            alignedWords[i - 1] = {
              expected,
              spoken,
              status: 'harakat',
              harakatNoteBn: harakatCheck.noteBn,
              ...audioFields,
            };
          } else {
            alignedWords[i - 1] = {
              expected,
              spoken,
              status: wasRepeated ? 'repeated' : 'correct',
              ...audioFields,
            };
          }
        } else {
          alignedWords[i - 1] = {
            expected,
            spoken,
            status: wasRepeated ? 'repeated' : 'correct',
            ...audioFields,
          };
        }
      } else {
        alignedWords[i - 1] = {
          expected,
          spoken,
          status: 'wrong',
          ...audioFields,
        };
      }
      i--;
      j--;
    } else if (i > 0 && (j === 0 || dir === 2)) {
      alignedWords[i - 1] = {
        expected: flatTargets[i - 1].raw,
        status: 'missed',
      };
      i--;
    } else {
      // Extra spoken word: skip
      j--;
    }
  }

  // Group back by ayah
  const ayahs: EvaluatedAyah[] = targetAyahs.map((ayah) => ({
    ayahNumber: ayah.number,
    originalText: ayah.text,
    words: [],
    correctCount: 0,
    missedCount: 0,
    wrongCount: 0,
    repeatedCount: 0,
    harakatCount: 0,
    feedbackBn: '',
  }));

  flatTargets.forEach((tok, idx) => {
    const w = alignedWords[idx] ?? { expected: tok.raw, status: 'missed' as const };
    const bucket = ayahs[tok.ayahIndex];
    bucket.words.push(w);
    if (w.status === 'correct') bucket.correctCount++;
    else if (w.status === 'missed') bucket.missedCount++;
    else if (w.status === 'wrong') bucket.wrongCount++;
    else if (w.status === 'repeated') bucket.repeatedCount++;
    else if (w.status === 'harakat') bucket.harakatCount++;
  });

  let correctWords = 0;
  let missedWords = 0;
  let wrongWords = 0;
  let repeatedWords = 0;
  let harakatWords = 0;
  const weakAyahNumbers: number[] = [];

  for (const ayah of ayahs) {
    correctWords += ayah.correctCount;
    missedWords += ayah.missedCount;
    wrongWords += ayah.wrongCount;
    repeatedWords += ayah.repeatedCount;
    harakatWords += ayah.harakatCount;
    ayah.feedbackBn = buildAyahFeedbackBn(
      ayah.missedCount,
      ayah.wrongCount,
      ayah.repeatedCount,
      ayah.words.length,
      ayah.harakatCount,
    );
    const ayahErrors = ayah.missedCount + ayah.wrongCount + ayah.harakatCount;
    if (ayahErrors > 0 || ayah.repeatedCount > 1) {
      weakAyahNumbers.push(ayah.ayahNumber);
    }
  }

  const totalWords = flatTargets.length;
  // Repeated words get 0.65 credit; harakat-only mistakes get 0.45 credit so they clearly lower score
  const weightedCorrect = correctWords + repeatedWords * 0.65 + harakatWords * 0.45;
  const score =
    totalWords > 0
      ? Math.max(0, Math.min(100, Math.round((weightedCorrect / totalWords) * 100)))
      : 0;
  const mistakesCount = missedWords + wrongWords + repeatedWords + harakatWords;

  const makhrajHints = detectMakhrajHints(ayahs);

  return {
    score,
    stars: scoreToStars(score),
    totalWords,
    correctWords,
    missedWords,
    wrongWords,
    repeatedWords,
    harakatWords,
    mistakesCount,
    transcribedArabic: transcribedArabic.trim(),
    ayahs,
    tajweedHints: detectConfidentTajweedHints(targetAyahs),
    makhrajHints: makhrajHints.length > 0 ? makhrajHints : undefined,
    overallFeedbackBn: buildOverallFeedbackBn(score, mistakesCount),
    source,
    weakAyahNumbers,
  };
}

const MAKHRAJ_CONFUSION_GROUPS: Array<{
  letters: string[];
  noteBn: string;
}> = [
  {
    letters: ['\u0633', '\u0635', '\u062B'], // س ↔ ص ↔ ث
    noteBn: 'সিন / ছোয়াদ / ছা — জিহ্বার আগা ও শিস ধ্বনি ঠিক রাখুন।',
  },
  {
    letters: ['\u062A', '\u0637'], // ت ↔ ط
    noteBn: 'তা / ত্বোয়া — পাতলা \'ত\' এবং মোটা \'ত্ব\' আলাদা করে উচ্চারণ করুন।',
  },
  {
    letters: ['\u062F', '\u0636', '\u0630', '\u0638', '\u0632'], // د ↔ ض ↔ ذ ↔ ظ ↔ ز
    noteBn: 'দাল / দোয়াদ / যাল / যোয়া / যা — মাখরাজের পার্থক্য খেয়াল রাখুন।',
  },
  {
    letters: ['\u062D', '\u0647'], // ح ↔ ه
    noteBn: 'বড় \'হা\' কণ্ঠনালীর মধ্যভাগ থেকে এবং ছোট \'হা\' নিচের ভাগ থেকে স্পষ্ট করুন।',
  },
  {
    letters: ['\u0642', '\u0643'], // ق ↔ ك
    noteBn: 'ক্বফ জিহ্বার গোড়া থেকে মোটা করে, আর কাফ একটু সামনে থেকে পাতলা করে পড়ুন।',
  },
  {
    letters: ['\u0639', '\u0627'], // ع ↔ ا
    noteBn: 'আইন কণ্ঠনালীর মধ্যভাগ থেকে স্পষ্টভাবে আদায় করুন।',
  },
];

function findMakhrajGroup(letterA: string, letterB: string): string | null {
  if (!letterA || !letterB || letterA === letterB) return null;
  for (const group of MAKHRAJ_CONFUSION_GROUPS) {
    if (group.letters.includes(letterA) && group.letters.includes(letterB)) {
      return group.noteBn;
    }
  }
  return null;
}

function findConfusedLetterPair(
  expNorm: string,
  spkNorm: string,
): { expectedLetter: string; spokenLetter: string; noteBn: string } | null {
  if (!expNorm || !spkNorm) return null;
  const lenDiff = Math.abs(expNorm.length - spkNorm.length);
  if (lenDiff > 1) return null;

  if (lenDiff === 0) {
    const mismatches: Array<{ expChar: string; spkChar: string }> = [];
    for (let i = 0; i < expNorm.length; i++) {
      if (expNorm[i] !== spkNorm[i]) {
        mismatches.push({ expChar: expNorm[i], spkChar: spkNorm[i] });
      }
    }
    if (mismatches.length === 0 || mismatches.length > 2) return null;
    if (expNorm.length <= 2 && mismatches.length > 1) return null;

    for (const mm of mismatches) {
      const noteBn = findMakhrajGroup(mm.expChar, mm.spkChar);
      if (noteBn) {
        return {
          expectedLetter: mm.expChar,
          spokenLetter: mm.spkChar,
          noteBn,
        };
      }
    }
    return null;
  }

  // lenDiff === 1: allow 1 inserted/omitted char and check whether the remaining aligned chars show a Makhraj substitution
  const expLonger = expNorm.length > spkNorm.length;
  const longer = expLonger ? expNorm : spkNorm;
  const shorter = expLonger ? spkNorm : expNorm;
  if (shorter.length < 2) return null;

  for (let skipIdx = 0; skipIdx < longer.length; skipIdx++) {
    const reduced = longer.slice(0, skipIdx) + longer.slice(skipIdx + 1);
    const mismatches: Array<{ expChar: string; spkChar: string }> = [];
    for (let i = 0; i < shorter.length; i++) {
      const cExp = expLonger ? reduced[i] : shorter[i];
      const cSpk = expLonger ? shorter[i] : reduced[i];
      if (cExp !== cSpk) {
        mismatches.push({ expChar: cExp, spkChar: cSpk });
      }
    }
    if (mismatches.length === 1) {
      const noteBn = findMakhrajGroup(mismatches[0].expChar, mismatches[0].spkChar);
      if (noteBn) {
        return {
          expectedLetter: mismatches[0].expChar,
          spokenLetter: mismatches[0].spkChar,
          noteBn,
        };
      }
    }
  }

  return null;
}

/**
 * Inspects wrong words and detects classic Quranic Makhraj letter mix-ups
 * common among Bengali Hifz learners (returns up to 4 unique, high-confidence hints).
 */
export function detectMakhrajHints(ayahs: EvaluatedAyah[]): MakhrajHint[] {
  const hints: MakhrajHint[] = [];
  const seenPairs = new Set<string>();

  for (const ayah of ayahs) {
    for (const w of ayah.words) {
      if (hints.length >= 4) return hints;
      if (w.status !== 'wrong' || !w.spoken || !w.spoken.trim()) continue;

      const expNorm = normalizeArabicWord(w.expected);
      const spkNorm = normalizeArabicWord(w.spoken);
      const match = findConfusedLetterPair(expNorm, spkNorm);
      if (!match) continue;

      const pairKey = `${match.expectedLetter}|${match.spokenLetter}|${ayah.ayahNumber}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      hints.push({
        ayahNumber: ayah.ayahNumber,
        expectedWord: w.expected,
        spokenWord: w.spoken,
        expectedLetter: match.expectedLetter,
        spokenLetter: match.spokenLetter,
        noteBn: match.noteBn,
      });
    }
  }

  return hints;
}

/**
 * Extracts up to 3 unmistakable, 100%-certain Tajweed reminders directly from Uthmani script markers:
 * 1) Maddah sign (U+0653) -> মাদ
 * 2) Nun or Mim with Shaddah (U+0651) -> গুন্নাহ
 * 3) Qalqalah letters (ق ط ب ج د) carrying Uthmani sukun (U+06E1 or U+0652) -> ক্বলক্বলাহ
 */
function detectConfidentTajweedHints(targetAyahs: QuranAyah[]): TajweedHint[] {
  const hints: TajweedHint[] = [];
  const seenRules = new Set<string>();

  for (const ayah of targetAyahs) {
    const words = splitArabicWords(ayah.text);
    for (const word of words) {
      if (hints.length >= 3) return hints;

      // Maddah sign (ٓ)
      if (!seenRules.has('মাদ') && /\u0653/.test(word)) {
        seenRules.add('মাদ');
        hints.push({
          rule: 'মাদ',
          word,
          ayahNumber: ayah.number,
          noteBn: 'এই শব্দে মাদ্দের চিহ্ন আছে — টেনে পড়তে হবে।',
        });
        continue;
      }

      // Nun or Mim mushaddad (نّ or مّ — optional vowel before/after shaddah)
      if (!seenRules.has('গুন্নাহ') && /[\u0646\u0645]\u0651/.test(word)) {
        seenRules.add('গুন্নাহ');
        hints.push({
          rule: 'গুন্নাহ',
          word,
          ayahNumber: ayah.number,
          noteBn: 'নূন বা মীম তাশদীদযুক্ত — নাকের বাঁশি দিয়ে এক আলিফ পরিমাণ গুন্নাহ করে পড়ুন।',
        });
        continue;
      }

      // Qalqalah letters with Uthmani sukun (ۡ U+06E1 or ْ U+0652)
      if (!seenRules.has('ক্বলক্বলাহ') && /[\u0642\u0637\u0628\u062C\u062F][\u06E1\u0652]/.test(word)) {
        seenRules.add('ক্বলক্বলাহ');
        hints.push({
          rule: 'ক্বলক্বলাহ',
          word,
          ayahNumber: ayah.number,
          noteBn: 'সাকিনযুক্ত ক্বলক্বলার হরফ আছে — স্পষ্ট প্রতিধ্বনিসহ উচ্চারণ করুন।',
        });
      }
    }
  }

  return hints;
}

export interface AcousticMetricsInput {
  durationSeconds: number;
  activeVoiceSeconds: number;
  longestStretchSeconds: number;
  usedWebAudio: boolean;
  spokenWordCount: number;
  targetAyahs: QuranAyah[];
}

export function buildAcousticAnalysis(input: AcousticMetricsInput): AcousticAnalysis {
  const durationSeconds = Math.max(1, Number(input.durationSeconds.toFixed(1)));
  const activeVoiceSeconds = Math.max(0, Number(input.activeVoiceSeconds.toFixed(1)));
  const longestStretchSeconds = Math.max(0, Number(input.longestStretchSeconds.toFixed(1)));

  const effectiveMinutes =
    (input.usedWebAudio && activeVoiceSeconds >= 1.5 ? activeVoiceSeconds : durationSeconds) / 60;
  const wordsPerMinute =
    input.spokenWordCount > 0 && effectiveMinutes > 0
      ? Math.round(input.spokenWordCount / effectiveMinutes)
      : 0;

  const hasMaddInTarget = input.targetAyahs.some((a) => /\u0653/.test(a.text));
  const hasGhunnahInTarget = input.targetAyahs.some((a) => /[\u0646\u0645]\u0651/.test(a.text));

  let paceStatus: AcousticAnalysis['paceStatus'] = 'good';
  const tipsBn: string[] = [];

  if (input.spokenWordCount >= 4 && durationSeconds >= 3) {
    if (wordsPerMinute > 130) {
      paceStatus = 'too_fast';
      tipsBn.push(
        `পড়ার গতি একটু দ্রুত (${toBnDigits(wordsPerMinute)} শব্দ/মিনিট) — প্রতিটি হরফ ও তাজবীদ স্পষ্ট করতে আরেকটু ধীরে পড়ো।`,
      );
    } else if (wordsPerMinute > 0 && wordsPerMinute < 28) {
      paceStatus = 'too_slow';
      tipsBn.push(
        'মাঝে মাঝে দীর্ঘ বিরতি পড়েছে — আয়াতগুলো ভালোভাবে স্মরণ করে আরও সাবলীলভাবে পড়ার চেষ্টা করো।',
      );
    } else {
      tipsBn.push(
        `পড়ার গতি সুন্দর ও ভারসাম্যপূর্ণ (${toBnDigits(wordsPerMinute)} শব্দ/মিনিট)।`,
      );
    }
  } else {
    tipsBn.push(`মোট তিলাওয়াতের সময়: ${toBnDigits(durationSeconds)} সেকেন্ড।`);
  }

  let maddCheckStatus: AcousticAnalysis['maddCheckStatus'] = 'not_applicable';
  if (hasMaddInTarget && input.usedWebAudio && activeVoiceSeconds >= 1) {
    if (longestStretchSeconds >= 1.05) {
      maddCheckStatus = 'good';
      tipsBn.push(
        `মাদ্দের স্থানে কণ্ঠ সুন্দরভাবে টেনে ধরা হয়েছে (সর্বোচ্চ টান ${toBnDigits(longestStretchSeconds)} সেকেন্ড)।`,
      );
    } else {
      maddCheckStatus = 'needs_stretch';
      tipsBn.push(
        `এই অংশে বড় মাদ্দ (ٓ) আছে, কিন্তু কণ্ঠের একটানা টান কম ছিল (সর্বোচ্চ ${toBnDigits(longestStretchSeconds)} সেকেন্ড) — মাদ ৪ আলিফ টেনে পড়ো।`,
      );
    }
  }

  if (hasGhunnahInTarget && paceStatus === 'too_fast') {
    tipsBn.push('তাশদীদযুক্ত নূন/মীমে (نّ/مّ) তাড়াহুড়ো না করে ১ আলিফ গুন্নাহ ধরে রাখো।');
  }

  const summaryBn =
    maddCheckStatus === 'needs_stretch'
      ? 'মাদ্দের টান আরও একটু দীর্ঘ করা প্রয়োজন।'
      : paceStatus === 'too_fast'
        ? 'পড়ার গতি কিছুটা দ্রুত ছিল, একটু ধীরে পড়লে আরও সুন্দর হবে।'
        : paceStatus === 'too_slow'
          ? 'মাঝে বিরতি বেশি হয়েছে, আরও সাবলীলভাবে পড়ো।'
          : 'পড়ার গতি ও সময়ের ভারসাম্য খুব ভালো ছিল।';

  return {
    durationSeconds,
    activeVoiceSeconds,
    wordsPerMinute,
    longestStretchSeconds,
    hasMaddInTarget,
    hasGhunnahInTarget,
    paceStatus,
    maddCheckStatus,
    usedWebAudio: input.usedWebAudio,
    summaryBn,
    tipsBn,
  };
}

export interface DiffCharItem {
  char: string;
  isDiff: boolean;
}

export interface WordLetterDiff {
  expectedChars: DiffCharItem[];
  spokenChars: DiffCharItem[];
  explanationBn: string;
}

const ARABIC_LETTER_NAME_BN: Record<string, string> = {
  '\u0627': 'আলিফ',
  '\u0621': 'হামযা',
  '\u0628': 'বা',
  '\u062A': 'তা',
  '\u062B': 'ছা',
  '\u062C': 'জীম',
  '\u062D': 'বড় হা',
  '\u062E': 'খ',
  '\u062F': 'দাল',
  '\u0630': 'যাল',
  '\u0631': 'রা',
  '\u0632': 'যা',
  '\u0633': 'সীন',
  '\u0634': 'শীন',
  '\u0635': 'ছোয়াদ',
  '\u0636': 'দোয়াদ',
  '\u0637': 'ত্বোয়া',
  '\u0638': 'যোয়া',
  '\u0639': 'আইন',
  '\u063A': 'গইন',
  '\u0641': 'ফা',
  '\u0642': 'ক্বফ',
  '\u0643': 'কাফ',
  '\u0644': 'লাম',
  '\u0645': 'মীম',
  '\u0646': 'নূন',
  '\u0647': 'হা',
  '\u0648': 'ওয়াও',
  '\u064A': 'ইয়া',
};

function formatArabicLetterBn(ch: string): string {
  const name = ARABIC_LETTER_NAME_BN[ch];
  return name ? `‘${ch}’ (${name})` : `‘${ch}’`;
}

/**
 * Aligns normalized Arabic characters of expectedRaw and spokenRaw via exact Levenshtein backtracking
 * and returns character-level diff highlights plus a concise, specific Bangla mistake explanation.
 */
export function buildWordLetterDiff(
  expectedRaw: string,
  spokenRaw = '',
  status?: EvaluatedWord['status'],
  harakatNoteBn?: string,
): WordLetterDiff {
  const expLetters = Array.from(normalizeArabicWord(expectedRaw));
  const spkLetters = Array.from(normalizeArabicWord(spokenRaw));

  if (status === 'missed' || spkLetters.length === 0) {
    return {
      expectedChars: expLetters.map((char) => ({ char, isDiff: true })),
      spokenChars: [],
      explanationBn: 'এই শব্দটি তিলাওয়াতে ছুটে গেছে।',
    };
  }

  if (status === 'repeated') {
    return {
      expectedChars: expLetters.map((char) => ({ char, isDiff: false })),
      spokenChars: spkLetters.map((char) => ({ char, isDiff: false })),
      explanationBn: 'এই শব্দটি পরপর দুইবার (পুনরাবৃত্তি) পড়া হয়েছে।',
    };
  }

  const m = expLetters.length;
  const n = spkLetters.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = expLetters[i - 1] === spkLetters[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  const expectedChars: DiffCharItem[] = [];
  const spokenChars: DiffCharItem[] = [];
  const substitutions: Array<{ exp: string; spk: string }> = [];
  const deletedChars: string[] = [];
  const insertedChars: string[] = [];

  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && expLetters[i - 1] === spkLetters[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      expectedChars.push({ char: expLetters[i - 1], isDiff: false });
      spokenChars.push({ char: spkLetters[j - 1], isDiff: false });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      expectedChars.push({ char: expLetters[i - 1], isDiff: true });
      spokenChars.push({ char: spkLetters[j - 1], isDiff: true });
      substitutions.push({ exp: expLetters[i - 1], spk: spkLetters[j - 1] });
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      expectedChars.push({ char: expLetters[i - 1], isDiff: true });
      deletedChars.push(expLetters[i - 1]);
      i--;
    } else {
      spokenChars.push({ char: spkLetters[j - 1], isDiff: true });
      insertedChars.push(spkLetters[j - 1]);
      j--;
    }
  }

  expectedChars.reverse();
  spokenChars.reverse();
  substitutions.reverse();
  deletedChars.reverse();
  insertedChars.reverse();

  if (status === 'harakat') {
    return {
      expectedChars,
      spokenChars,
      explanationBn: harakatNoteBn
        ? `হরকতের ভুল: ${harakatNoteBn} শোনা গেছে।`
        : 'শব্দটির হরকত (যবর/যের/পেশ) ভিন্ন শোনা গেছে।',
    };
  }

  let explanationBn = 'মাশাআল্লাহ! শব্দটি সঠিকভাবে পড়া হয়েছে।';

  if (substitutions.length > 0 && deletedChars.length === 0 && insertedChars.length === 0) {
    if (substitutions.length === 1) {
      const s = substitutions[0];
      explanationBn = `${formatArabicLetterBn(s.exp)}-এর বদলে ${formatArabicLetterBn(s.spk)} শোনা গেছে।`;
    } else if (substitutions.length === 2) {
      const [s1, s2] = substitutions;
      explanationBn = `${formatArabicLetterBn(s1.exp)}-এর বদলে ${formatArabicLetterBn(s1.spk)} এবং ${formatArabicLetterBn(s2.exp)}-এর বদলে ${formatArabicLetterBn(s2.spk)} শোনা গেছে।`;
    } else {
      explanationBn = `শব্দটিতে ${toBnDigits(substitutions.length)}টি অক্ষর ভিন্ন শোনা গেছে।`;
    }
  } else if (deletedChars.length > 0 && substitutions.length === 0 && insertedChars.length === 0) {
    explanationBn =
      deletedChars.length === 1
        ? `শব্দটিতে ১টি অক্ষর ${formatArabicLetterBn(deletedChars[0])} বাদ পড়েছে।`
        : `শব্দটিতে ${toBnDigits(deletedChars.length)}টি অক্ষর বাদ পড়েছে।`;
  } else if (insertedChars.length > 0 && substitutions.length === 0 && deletedChars.length === 0) {
    explanationBn =
      insertedChars.length === 1
        ? `শব্দটিতে অতিরিক্ত ১টি অক্ষর ${formatArabicLetterBn(insertedChars[0])} যোগ হয়েছে।`
        : `শব্দটিতে অতিরিক্ত ${toBnDigits(insertedChars.length)}টি অক্ষর যোগ হয়েছে।`;
  } else if (substitutions.length > 0 || deletedChars.length > 0 || insertedChars.length > 0) {
    if (substitutions.length > 0) {
      const s = substitutions[0];
      explanationBn = `${formatArabicLetterBn(s.exp)}-এর বদলে ${formatArabicLetterBn(s.spk)} শোনা গেছে এবং অক্ষরের সংখ্যাও ভিন্ন ছিল।`;
    } else {
      explanationBn = `শব্দটিতে ${toBnDigits(deletedChars.length)}টি অক্ষর বাদ পড়েছে ও ${toBnDigits(insertedChars.length)}টি অতিরিক্ত অক্ষর যোগ হয়েছে।`;
    }
  } else if (status === 'wrong') {
    explanationBn = 'শব্দটির উচ্চারণ মূল আয়াতের সাথে মেলেনি।';
  }

  return {
    expectedChars,
    spokenChars,
    explanationBn,
  };
}
