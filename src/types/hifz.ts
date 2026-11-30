export type SabakType = 'sabak' | 'sabqi' | 'manzil';

export type WordStatus = 'correct' | 'missed' | 'wrong' | 'repeated';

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
}

export interface EvaluatedAyah {
  ayahNumber: number;
  originalText: string;
  words: EvaluatedWord[];
  correctCount: number;
  missedCount: number;
  wrongCount: number;
  repeatedCount: number;
  feedbackBn: string;
}

export interface TajweedHint {
  rule: string;
  word: string;
  ayahNumber: number;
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
  mistakesCount: number;
  transcribedArabic: string;
  ayahs: EvaluatedAyah[];
  tajweedHints: TajweedHint[];
  overallFeedbackBn: string;
  source: 'gemini' | 'offline';
  weakAyahNumbers: number[];
  acoustic?: AcousticAnalysis;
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
}
