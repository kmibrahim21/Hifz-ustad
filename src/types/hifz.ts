export type AccountType = 'personal' | 'madrasa';

export type SabakType = 'sabak' | 'sabqi' | 'manzil';

export type WordStatus = 'correct' | 'missed' | 'wrong' | 'repeated' | 'harakat';

export interface QuranAyah {
  number: number;
  text: string;
}

export interface QuranSurahData {
  id: number;
  nameArabic: string;
  totalVerses: number;
  verses: QuranAyah[];
}

export interface EvaluatedWord {
  expected: string;
  spoken?: string;
  status: WordStatus;
  harakatNoteBn?: string;
  spokenAudioStartSec?: number;
  spokenAudioEndSec?: number;
}

export interface EvaluatedAyah {
  ayahNumber: number;
  originalText: string;
  words: EvaluatedWord[];
  correctCount: number;
  missedCount: number;
  wrongCount: number;
  repeatedCount: number;
  harakatCount: number;
  feedbackBn: string;
}

export interface TajweedHint {
  rule: string;
  word: string;
  ayahNumber: number;
  noteBn: string;
}

export interface MakhrajHint {
  ayahNumber: number;
  expectedWord: string;
  spokenWord: string;
  expectedLetter: string;
  spokenLetter: string;
  noteBn: string;
}

export interface AcousticAnalysis {
  durationSeconds: number;
  activeVoiceSeconds: number;
  wordsPerMinute: number;
  longestStretchSeconds: number;
  hasMaddInTarget: boolean;
  hasGhunnahInTarget: boolean;
  paceStatus: 'good' | 'too_fast' | 'too_slow';
  maddCheckStatus: 'good' | 'needs_stretch' | 'not_applicable';
  usedWebAudio: boolean;
  summaryBn: string;
  tipsBn: string[];
}

export interface RecitationEvaluation {
  score: number;
  stars: number;
  totalWords: number;
  correctWords: number;
  missedWords: number;
  wrongWords: number;
  repeatedWords: number;
  harakatWords: number;
  mistakesCount: number;
  transcribedArabic: string;
  ayahs: EvaluatedAyah[];
  tajweedHints: TajweedHint[];
  makhrajHints?: MakhrajHint[];
  overallFeedbackBn: string;
  source: 'cloud' | 'quran-ai' | 'offline' | 'gemini' | 'whisper-harakat';
  weakAyahNumbers: number[];
  acoustic?: AcousticAnalysis;
  userAudioUrl?: string;
  userAudioDurationSec?: number;
}

export interface Student {
  id: string;
  name: string;
  jamaat: string;
  currentPara: number;
  completedParas: number;
  guardianPhone?: string;
  createdAt: string;
}

export interface SabakRecord {
  id: string;
  date: string; // YYYY-MM-DD local date
  timestamp: string;
  studentId: string;
  studentName: string;
  para: number;
  surahId: number;
  surahNameBn: string;
  ayahFrom: number;
  ayahTo: number;
  sabakType: SabakType;
  score: number;
  mistakesCount: number;
  weakAyahs: number[];
}

export interface MadrasaSettings {
  madrasaName: string;
  teacherName: string;
  includeAppSignature?: boolean;
}

export type KhatamGoalMode = 'daily' | 'weekly';

export interface KhatamSessionLog {
  id: string;
  date: string; // YYYY-MM-DD local date
  timestamp: string;
  para: number;
  surahId: number;
  surahNameBn: string;
  ayahFrom: number;
  ayahTo: number;
  ayahCount: number;
  score?: number;
  mistakesCount?: number;
  source: 'recitation' | 'manual';
}

export interface PersonalKhatamState {
  readerName: string;
  currentSurahId: number;
  currentAyah: number;
  hasStarted: boolean;
  goalMode: KhatamGoalMode;
  dailyAyahGoal: number;
  weeklyAyahGoal: number;
  dailyLog: Record<string, number>;
  history: KhatamSessionLog[];
  updatedAt: string;
}

