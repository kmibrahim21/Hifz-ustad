import type {
  AcousticAnalysis,
  EvaluatedAyah,
  EvaluatedWord,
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
      // Remove Quranic annotation signs, rub el hizb, sajdah, small high/low marks
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u08D3-\u08FF]/g, '')
      // Remove punctuation & non-Arabic symbols
      .replace(/[^\u0621-\u064A\u0671]/g, '')
      // Normalize Alef Wasla, Alef with Hamza/Madda -> plain Alef
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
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

/**
 * Computes strict Quranic Arabic word similarity (0 to 1):
 * - Catches real 1-letter Hifz mistakes like قل vs قال, يعلمون vs تعلمون, عليم vs عظيم (< 0.72)
 * - Accurately accepts genuine Uthmani vs standard Arabic ASR orthography differences:
 *   e.g., dagger alif (\u0670) in مَٰلِكِ/مالك, ٱلرَّحۡمَٰنِ/الرحمن, and Uthmani وٰ in ٱلصَّلَوٰةَ/الصلاة.
 */
export function arabicWordSimilarity(expectedRaw: string, spokenRaw: string): number {
  const a = normalizeArabicWord(expectedRaw);
  const b = normalizeArabicWord(spokenRaw);
  if (!a || !b) return 0;
  if (a === b) return 1;

  // Accept Uthmani dagger-alif (\u0670) differences only when the Quranic word actually has \u0670
  if (/\u0670/.test(expectedRaw)) {
    const stripAlef = (s: string) => s.replace(/\u0627/g, '');
    if (stripAlef(a) === stripAlef(b)) {
      return 0.96;
    }
    // Handle Uthmani وٰ -> ا (e.g., الصلوة -> الصلاة, الحيوة -> الحياة, الزكوة -> الزكاة)
    const uthmaniWawAsAlef = a.replace(/\u0648(\u0647?)$/g, '\u0627$1');
    if (stripAlef(uthmaniWawAsAlef) === stripAlef(b)) {
      return 0.96;
    }
  }

  // Handle بِسۡمِ -> باسم and Uthmani إِبۡرَٰهِـۧمَ -> ابراهيم
  if ((a === 'بسم' && b === 'باسم') || (a === 'ابرهم' && b === 'ابراهيم')) {
    return 0.96;
  }

  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }

  const dist = dp[n];
  const maxLen = Math.max(m, n);
  if (maxLen === 0) return 0;

  // Strict Hifz check: any consonant difference on words <= 9 chars (e.g. الضالين vs الظالمين,
  // المؤمنون vs المؤمنين, يعلمون vs تعلمون, عليم vs عظيم, قل vs قال) must be caught as wrong.
  const rawSim = 1 - dist / maxLen;
  if (dist >= 1 && maxLen <= 9) {
    return Math.min(rawSim, 0.65);
  }
  return rawSim;
}

export function splitArabicWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => normalizeArabicWord(w).length > 0);
}

/**
 * Merges split Arabic vocative particle ("يا" + next word) when the target Uthmani text
 * writes it joined (e.g. يَٰٓأَيُّهَا -> "يا أيها", يَٰقَوۡمِ -> "يا قوم").
 */
function normalizeSpokenForTarget(
  spokenRaw: string[],
  targetNorms: string[],
): string[] {
  const targetSet = new Set(targetNorms);
  const merged: string[] = [];

  for (let i = 0; i < spokenRaw.length; i++) {
    const currNorm = normalizeArabicWord(spokenRaw[i]);
    if (
      (currNorm === 'يا' || currNorm === 'ها') &&
      i + 1 < spokenRaw.length
    ) {
      const combinedNorm = currNorm + normalizeArabicWord(spokenRaw[i + 1]);
      const combinedNoAlef = 'ي' + normalizeArabicWord(spokenRaw[i + 1]);
      if (targetSet.has(combinedNorm) || targetSet.has(combinedNoAlef)) {
        merged.push(spokenRaw[i] + spokenRaw[i + 1]);
        i++;
        continue;
      }
    }
    merged.push(spokenRaw[i]);
  }
  return merged;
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
): {
  tokens: string[];
  repeatedAt: Set<number>;
} {
  const tokens: string[] = [];
  const repeatedAt = new Set<number>();

  for (let i = 0; i < spokenRaw.length; i++) {
    const curr = spokenRaw[i];
    const prev = tokens.length > 0 ? tokens[tokens.length - 1] : null;
    if (prev && arabicWordSimilarity(prev, curr) >= 0.9) {
      const pairKey = `${normalizeArabicWord(prev)}|${normalizeArabicWord(curr)}`;
      if (!expectedConsecutivePairs.has(pairKey)) {
        repeatedAt.add(tokens.length - 1);
        continue;
      }
    }
    tokens.push(curr);
  }

  return { tokens, repeatedAt };
}

export function buildAyahFeedbackBn(
  missed: number,
  wrong: number,
  repeated: number,
  total: number,
): string {
  if (total === 0) return 'যাচাই করা যায়নি।';
  if (missed === 0 && wrong === 0 && repeated === 0) {
    return 'মাশাআল্লাহ! এই আয়াতটি সম্পূর্ণ শুদ্ধ হয়েছে।';
  }
  if (missed === total) {
    return 'এই আয়াতটি পড়া হয়নি বা শোনা যায়নি, আবার পড়ো।';
  }

  const parts: string[] = [];
  if (missed > 0) parts.push(`${toBnDigits(missed)}টি শব্দ ছুটে গেছে`);
  if (wrong > 0) parts.push(`${toBnDigits(wrong)}টি শব্দ ভুল হয়েছে`);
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

/**
 * Deterministic Needleman-Wunsch word alignment between verified Quran ayahs
 * and a spoken Arabic transcription.
 */
export function evaluateRecitationDeterministic(
  targetAyahs: QuranAyah[],
  transcribedArabic: string,
  source: 'gemini' | 'offline' = 'offline',
): RecitationEvaluation {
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

  const spokenRaw = normalizeSpokenForTarget(
    splitArabicWords(transcribedArabic),
    flatTargets.map((t) => t.norm),
  );
  const { tokens: spokenTokens, repeatedAt } = preprocessSpokenTokens(
    spokenRaw,
    expectedConsecutivePairs,
  );

  const m = flatTargets.length;
  const n = spokenTokens.length;

  // DP alignment: dp[i][j] = best score aligning first i target words with first j spoken words
  const MATCH_SCORE = 3;
  const SUB_PENALTY = -1.5;
  const GAP_TARGET = -2; // missed word
  const GAP_SPOKEN = -1.5; // extra spoken word

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  const trace: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  // trace: 1 = diag (align), 2 = up (target missed), 3 = left (extra spoken)

  for (let i = 1; i <= m; i++) {
    dp[i][0] = i * GAP_TARGET;
    trace[i][0] = 2;
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = j * GAP_SPOKEN;
    trace[0][j] = 3;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const sim = arabicWordSimilarity(flatTargets[i - 1].raw, spokenTokens[j - 1]);
      const diagScore =
        dp[i - 1][j - 1] + (sim >= 0.72 ? MATCH_SCORE * sim : SUB_PENALTY + sim);
      const upScore = dp[i - 1][j] + GAP_TARGET;
      const leftScore = dp[i][j - 1] + GAP_SPOKEN;

      if (diagScore >= upScore && diagScore >= leftScore) {
        dp[i][j] = diagScore;
        trace[i][j] = 1;
      } else if (upScore >= leftScore) {
        dp[i][j] = upScore;
        trace[i][j] = 2;
      } else {
        dp[i][j] = leftScore;
        trace[i][j] = 3;
      }
    }
  }

  // Backtrack to assign status for each target token
  const alignedWords: EvaluatedWord[] = new Array(m);
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    const dir = trace[i][j];
    if (i > 0 && j > 0 && dir === 1) {
      const expected = flatTargets[i - 1].raw;
      const spoken = spokenTokens[j - 1];
      const sim = arabicWordSimilarity(expected, spoken);
      const wasRepeated = repeatedAt.has(j - 1);

      if (sim >= 0.72) {
        alignedWords[i - 1] = {
          expected,
          spoken,
          status: wasRepeated ? 'repeated' : 'correct',
        };
      } else {
        alignedWords[i - 1] = {
          expected,
          spoken,
          status: 'wrong',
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
  });

  let correctWords = 0;
  let missedWords = 0;
  let wrongWords = 0;
  let repeatedWords = 0;
  const weakAyahNumbers: number[] = [];

  for (const ayah of ayahs) {
    correctWords += ayah.correctCount;
    missedWords += ayah.missedCount;
    wrongWords += ayah.wrongCount;
    repeatedWords += ayah.repeatedCount;
    ayah.feedbackBn = buildAyahFeedbackBn(
      ayah.missedCount,
      ayah.wrongCount,
      ayah.repeatedCount,
      ayah.words.length,
    );
    const ayahErrors = ayah.missedCount + ayah.wrongCount;
    if (ayahErrors > 0 || ayah.repeatedCount > 1) {
      weakAyahNumbers.push(ayah.ayahNumber);
    }
  }

  const totalWords = flatTargets.length;
  // Repeated words get partial credit (0.65) since the student eventually recalled the word
  const weightedCorrect = correctWords + repeatedWords * 0.65;
  const score = totalWords > 0 ? Math.max(0, Math.min(100, Math.round((weightedCorrect / totalWords) * 100))) : 0;
  const mistakesCount = missedWords + wrongWords + repeatedWords;

  return {
    score,
    stars: scoreToStars(score),
    totalWords,
    correctWords,
    missedWords,
    wrongWords,
    repeatedWords,
    mistakesCount,
    transcribedArabic: transcribedArabic.trim(),
    ayahs,
    tajweedHints: detectConfidentTajweedHints(targetAyahs),
    overallFeedbackBn: buildOverallFeedbackBn(score, mistakesCount),
    source,
    weakAyahNumbers,
  };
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
