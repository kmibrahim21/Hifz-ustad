import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImageDown,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import { getSurahMeta } from '../data/quranMeta';
import {
  playArabicSpokenWord,
  playQuranAyahAudio,
  stopQuranAudio,
} from '../services/quranAudioService';
import type { RecitationEvaluation, EvaluatedWord } from '../types/hifz';
import { buildWordLetterDiff } from '../utils/arabicAlign';
import {
  buildStudentRecitationWhatsAppReport,
  buildWhatsAppShareUrl,
  toArabicDigits,
  toBnDigits,
} from '../utils/bangla';
import { generateCertificatePngBlob } from '../utils/certificateCanvas';

interface RecitationResultCardProps {
  surahId: number;
  surahNameBn?: string;
  ayahFrom?: number;
  ayahTo?: number;
  studentName?: string;
  madrasaName?: string;
  sabakTypeLabel?: string;
  evaluation: RecitationEvaluation;
  submitted: boolean;
  onRetry: () => void;
  onSubmit: () => void;
  submitButtonLabel?: string;
  submittedButtonLabel?: string;
}

interface SelectedWordInfo {
  ayahNumber: number;
  wordIndex: number;
  word: EvaluatedWord;
}

function getWordStatusLabelBn(word: EvaluatedWord): string {
  switch (word.status) {
    case 'wrong':
      return 'ভুল শব্দ';
    case 'missed':
      return 'ছুটে যাওয়া শব্দ';
    case 'harakat':
      return word.harakatNoteBn ? `হরকত ভুল — ${word.harakatNoteBn}` : 'হরকত ভুল';
    case 'repeated':
      return 'পুনরাবৃত্তি হয়েছে';
    default:
      return 'সঠিক শব্দ';
  }
}

export function RecitationResultCard({
  surahId,
  surahNameBn,
  ayahFrom,
  ayahTo,
  studentName,
  madrasaName,
  sabakTypeLabel,
  evaluation,
  submitted,
  onRetry,
  onSubmit,
  submitButtonLabel = 'সবক জমা দাও',
  submittedButtonLabel = 'সবক জমা হয়েছে',
}: RecitationResultCardProps) {
  const [selectedWord, setSelectedWord] = useState<SelectedWordInfo | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState<boolean>(false);
  const [generatingCard, setGeneratingCard] = useState<boolean>(false);
  const [cardNotice, setCardNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const sequenceTokenRef = useRef<number>(0);

  useEffect(() => {
    sequenceTokenRef.current++;
    setSelectedWord(null);
    setPlayingKey(null);
    setShowTranscript(false);
    setCardNotice(null);
    stopQuranAudio();
  }, [evaluation]);

  useEffect(() => {
    return () => {
      sequenceTokenRef.current++;
      stopQuranAudio();
    };
  }, []);

  const handleToggleSelectWord = (
    ayahNumber: number,
    wordIndex: number,
    word: EvaluatedWord,
  ) => {
    setSelectedWord((prev) => {
      if (prev && prev.ayahNumber === ayahNumber && prev.wordIndex === wordIndex) {
        return null;
      }
      return { ayahNumber, wordIndex, word };
    });
  };

  const handlePlaySingleWordTts = async (key: string, arabicText: string) => {
    sequenceTokenRef.current++;
    if (playingKey === key) {
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    try {
      await playArabicSpokenWord(arabicText, 0.72);
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handlePlayAyah = async (ayahNumber: number, originalText: string) => {
    sequenceTokenRef.current++;
    const key = `ayah-${ayahNumber}`;
    if (playingKey === key) {
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    try {
      await playQuranAyahAudio(surahId, ayahNumber, originalText);
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const scoreTone =
    evaluation.score >= 85
      ? 'text-[#15803D]'
      : evaluation.score >= 70
        ? 'text-[#B88A2E]'
        : 'text-[#C62828]';

  return (
    <section
      aria-label="তিলাওয়াতের ফলাফল"
      className="bg-white rounded-2xl border border-[#DDE7E2] shadow-xs overflow-hidden"
    >
      {/* Score Header */}
      <div className="p-4 sm:p-6 bg-[#F4F8F5] border-b border-[#DDE7E2]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#476357]">
              তিলাওয়াত মূল্যায়ন
              {evaluation.source === 'quran-ai' || evaluation.source === 'whisper-harakat'
                ? ' · অফলাইন এআই মোড'
                : ' · নরমাল মোড'}
            </p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className={`text-4xl sm:text-5xl font-bold tabular-nums ${scoreTone}`}>
                {toBnDigits(evaluation.score)}
              </span>
              <span className="text-lg font-semibold text-[#5C746A] tabular-nums">/১০০</span>
            </div>
          </div>

          {/* Stars */}
          <div className="flex flex-col items-end gap-1.5">
            <div
              className="flex items-center gap-1"
              aria-label={`${toBnDigits(evaluation.stars)}টি তারকা`}
            >
              {[1, 2, 3, 4, 5].map((starNum) => (
                <Star
                  key={starNum}
                  className={`w-6 h-6 ${
                    starNum <= evaluation.stars
                      ? 'fill-[#C99A3B] text-[#C99A3B]'
                      : 'text-[#D3DDD8]'
                  }`}
                />
              ))}
            </div>
            <p className="text-xs text-[#476357] tabular-nums">
              সঠিক {toBnDigits(evaluation.correctWords)}/{toBnDigits(evaluation.totalWords)} শব্দ · ভুল{' '}
              {toBnDigits(evaluation.mistakesCount)}টি
            </p>
          </div>
        </div>

        <p className="mt-3 text-sm sm:text-base text-[#17352A] leading-relaxed font-medium">
          {evaluation.overallFeedbackBn}
        </p>

        {/* Native Full Un-chopped Recording Audio Player */}
        {evaluation.userAudioUrl && (
          <div className="mt-3 rounded-xl bg-white border border-[#DDE7E2] px-3.5 py-2.5 space-y-1.5">
            <p className="text-xs font-semibold text-[#0B3D2E] flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#0B3D2E] shrink-0" />
              <span>
                আপনার সম্পূর্ণ রেকর্ড শুনুন
                {evaluation.userAudioDurationSec
                  ? ` (${toBnDigits(evaluation.userAudioDurationSec)} সে.)`
                  : ''}
              </span>
            </p>
            <audio
              controls
              preload="metadata"
              src={evaluation.userAudioUrl}
              onPlay={() => {
                stopQuranAudio();
                setPlayingKey(null);
              }}
              className="w-full h-10"
            />
          </div>
        )}

        {/* Accessible Text + Color Legend */}
        <div className="mt-4 pt-3 border-t border-[#DDE7E2] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#3D574C]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#15803D]" aria-hidden="true" />
            <span>সবুজ: সঠিক ({toBnDigits(evaluation.correctWords)})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" aria-hidden="true" />
            <span>কমলা: ছুটে গেছে ({toBnDigits(evaluation.missedWords)})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626]" aria-hidden="true" />
            <span>লাল: ভুল শব্দ ({toBnDigits(evaluation.wrongWords)})</span>
          </span>
          {(evaluation.harakatWords > 0 ||
            evaluation.source === 'whisper-harakat' ||
            evaluation.source === 'quran-ai') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#BE185D]" aria-hidden="true" />
              <span>গোলাপি: হরকত ভুল ({toBnDigits(evaluation.harakatWords ?? 0)})</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#7E22CE]" aria-hidden="true" />
            <span>বেগুনি: পুনরাবৃত্তি ({toBnDigits(evaluation.repeatedWords)})</span>
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[#0B3D2E] flex items-center gap-1.5 font-medium">
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
            <span>যেকোনো শব্দে ক্লিক করলে অক্ষরভিত্তিক তুলনা ও স্পষ্ট উচ্চারণ শোনা যাবে।</span>
          </p>

          {evaluation.transcribedArabic && evaluation.transcribedArabic.trim().length > 0 && (
            <button
              type="button"
              aria-expanded={showTranscript}
              onClick={() => setShowTranscript((prev) => !prev)}
              className="min-h-[34px] px-3 py-1 rounded-lg border border-[#CAD9D1] bg-white hover:bg-[#EEF4F0] text-[#0B3D2E] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <span>মাইকে যা শোনা গেছে দেখুন</span>
              {showTranscript ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          )}
        </div>

        {showTranscript &&
          evaluation.transcribedArabic &&
          evaluation.transcribedArabic.trim().length > 0 && (
            <div className="mt-2.5 rounded-xl bg-white border border-[#DDE7E2] px-3.5 py-2.5">
              <p className="text-[11px] font-semibold text-[#476357] mb-1">
                মাইকে শনাক্তকৃত আরবি তিলাওয়াত:
              </p>
              <p
                dir="rtl"
                className="font-quran text-lg sm:text-xl leading-relaxed text-[#17352A] text-right break-words"
              >
                {evaluation.transcribedArabic}
              </p>
            </div>
          )}
      </div>

      {/* Ayah-by-Ayah Word Breakdown & Bangla Feedback */}
      <div className="divide-y divide-[#E7EFEA]">
        {evaluation.ayahs.map((ayah) => {
          const ayahAudioKey = `ayah-${ayah.ayahNumber}`;
          const isAyahPlaying = playingKey === ayahAudioKey;
          const activeWordHere =
            selectedWord && selectedWord.ayahNumber === ayah.ayahNumber ? selectedWord : null;

          return (
            <div key={ayah.ayahNumber} className="p-3.5 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-semibold text-[#0B3D2E] tabular-nums">
                    আয়াত {toBnDigits(ayah.ayahNumber)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePlayAyah(ayah.ayahNumber, ayah.originalText)}
                    className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isAyahPlaying
                        ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
                        : 'bg-[#F4F8F5] hover:bg-[#E7F0EB] text-[#0B3D2E] border-[#CAD9D1]'
                    }`}
                  >
                    {isAyahPlaying ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span>থামান</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>আয়াত শুনুন</span>
                      </>
                    )}
                  </button>
                </div>
                <span className="text-xs text-[#556E63] tabular-nums">
                  সঠিক {toBnDigits(ayah.correctCount)} · ছুটে গেছে {toBnDigits(ayah.missedCount)} ·
                  ভুল {toBnDigits(ayah.wrongCount)}
                  {(ayah.harakatCount ?? 0) > 0 && (
                    <> · হরকত {toBnDigits(ayah.harakatCount)}</>
                  )}
                </span>
              </div>

              {/* Highlighted Uthmani Words (Click to inspect character-level diff & accurate audio) */}
              <div
                dir="rtl"
                className="font-quran text-2xl sm:text-3xl leading-[2.35] sm:leading-[2.45] flex flex-wrap gap-x-2 gap-y-2.5 items-baseline text-right"
              >
                {ayah.words.map((w, idx) => {
                  const wordKey = `word-${ayah.ayahNumber}-${idx}`;
                  const isSelected =
                    activeWordHere !== null && activeWordHere.wordIndex === idx;
                  const ringCls = isSelected
                    ? 'ring-2 ring-[#0B3D2E] ring-offset-1'
                    : 'hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]/40';

                  if (w.status === 'correct') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        aria-expanded={isSelected}
                        onClick={() => handleToggleSelectWord(ayah.ayahNumber, idx, w)}
                        title="শব্দটির বিস্তারিত ও উচ্চারণ দেখতে ক্লিক করুন"
                        className={`text-[#15803D] px-1.5 rounded-md bg-[#15803D]/8 cursor-pointer transition ${ringCls}`}
                      >
                        {w.expected}
                      </button>
                    );
                  }
                  if (w.status === 'missed') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        aria-expanded={isSelected}
                        onClick={() => handleToggleSelectWord(ayah.ayahNumber, idx, w)}
                        title="ছুটে যাওয়া শব্দ — বিস্তারিত দেখতে ক্লিক করুন"
                        className={`inline-flex flex-col items-center text-[#B45309] px-1.5 rounded-md bg-[#FEF3C7] border border-[#F59E0B]/60 cursor-pointer transition ${ringCls}`}
                      >
                        <span className="underline decoration-dashed decoration-[#D97706] underline-offset-8">
                          {w.expected}
                        </span>
                        <span className="font-bangla text-[10px] leading-tight text-[#92400E] pb-0.5">
                          ছুটে গেছে
                        </span>
                      </button>
                    );
                  }
                  if (w.status === 'wrong') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        aria-expanded={isSelected}
                        onClick={() => handleToggleSelectWord(ayah.ayahNumber, idx, w)}
                        title={
                          w.spoken
                            ? `আপনি বলেছেন: ${w.spoken} — তুলনা দেখতে ক্লিক করুন`
                            : 'ভুল শব্দ — তুলনা দেখতে ক্লিক করুন'
                        }
                        className={`inline-flex flex-col items-center px-1.5 rounded-md bg-[#FEE2E2] border border-[#DC2626]/45 text-[#B91C1C] cursor-pointer transition ${ringCls}`}
                      >
                        <span>{w.expected}</span>
                        {w.spoken && (
                          <span dir="rtl" className="font-quran text-sm leading-snug text-[#991B1B] pb-0.5">
                            ({w.spoken})
                          </span>
                        )}
                      </button>
                    );
                  }
                  if (w.status === 'harakat') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        aria-expanded={isSelected}
                        onClick={() => handleToggleSelectWord(ayah.ayahNumber, idx, w)}
                        title={
                          w.harakatNoteBn
                            ? `হরকত ভুল: ${w.harakatNoteBn} — তুলনা দেখতে ক্লিক করুন`
                            : 'হরকত ভুল — তুলনা দেখতে ক্লিক করুন'
                        }
                        className={`inline-flex flex-col items-center px-1.5 rounded-md bg-[#FCE7F3] border border-[#BE185D]/50 text-[#9D174D] cursor-pointer transition ${ringCls}`}
                      >
                        <span>{w.expected}</span>
                        <span className="font-bangla text-[10px] leading-tight text-[#9D174D] pb-0.5">
                          {w.harakatNoteBn ? w.harakatNoteBn : 'হরকত ভুল'}
                        </span>
                      </button>
                    );
                  }
                  // repeated
                  return (
                    <button
                      type="button"
                      key={wordKey}
                      aria-expanded={isSelected}
                      onClick={() => handleToggleSelectWord(ayah.ayahNumber, idx, w)}
                      title="পুনরাবৃত্তি — বিস্তারিত দেখতে ক্লিক করুন"
                      className={`inline-flex flex-col items-center px-1.5 rounded-md bg-[#F3E8FF] border border-[#9333EA]/45 text-[#6B21A8] cursor-pointer transition ${ringCls}`}
                    >
                      <span>{w.expected}</span>
                      <span className="font-bangla text-[10px] leading-tight text-[#6B21A8] pb-0.5">
                        পুনরাবৃত্তি
                      </span>
                    </button>
                  );
                })}
                <span className="text-[#B88A2E] text-xl select-none mr-1">
                  ﴿{toArabicDigits(ayah.ayahNumber)}﴾
                </span>
              </div>

              {/* Crystal-Clear Side-by-Side Word Comparison & Accurate Audio Panel */}
              {activeWordHere && (() => {
                const word = activeWordHere.word;
                const diff = buildWordLetterDiff(
                  word.expected,
                  word.spoken ?? '',
                  word.status,
                  word.harakatNoteBn,
                );
                const expectedTtsKey = `expected-tts-${activeWordHere.ayahNumber}-${activeWordHere.wordIndex}`;
                const spokenTtsKey = `spoken-tts-${activeWordHere.ayahNumber}-${activeWordHere.wordIndex}`;
                const isExpectedTtsPlaying = playingKey === expectedTtsKey;
                const isSpokenTtsPlaying = playingKey === spokenTtsKey;
                const canHearSpokenContrast = Boolean(
                  word.spoken && (word.status === 'wrong' || word.status === 'harakat'),
                );
                const isCorrectWord = word.status === 'correct';

                return (
                  <div className="mt-3 p-3.5 sm:p-4 rounded-xl bg-[#F4F8F5] border border-[#BFD0C7] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0B3D2E]">
                        শব্দ তুলনা · {getWordStatusLabelBn(word)}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          stopQuranAudio();
                          setPlayingKey(null);
                          setSelectedWord(null);
                        }}
                        aria-label="তুলনা প্যানেল বন্ধ করুন"
                        className="min-w-[34px] min-h-[34px] rounded-lg text-[#476357] hover:bg-[#E3ECE7] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* 2-Box Side-by-Side Comparison Card */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Box 1: Green tint — সঠিক শব্দ */}
                      <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] p-3.5 space-y-2">
                        <p className="text-[11px] font-bold text-[#15803D]">সঠিক শব্দ</p>
                        <p
                          dir="rtl"
                          className="font-quran text-3xl text-[#0B3D2E] text-right leading-relaxed"
                        >
                          {word.expected}
                        </p>
                        {diff.expectedChars.length > 0 && (
                          <div
                            dir="rtl"
                            aria-label="সঠিক শব্দের অক্ষর বিশ্লেষণ"
                            className="pt-1.5 border-t border-[#DCFCE7] flex flex-wrap gap-1.5 items-center justify-start"
                          >
                            {diff.expectedChars.map((item, cIdx) => (
                              <span
                                key={`exp-c-${cIdx}`}
                                className={`font-quran text-xl leading-none px-1 py-0.5 rounded ${
                                  item.isDiff
                                    ? 'font-bold text-[#065F46] bg-[#DCFCE7] underline decoration-2 decoration-[#15803D] underline-offset-4'
                                    : 'text-[#166534]/85'
                                }`}
                              >
                                {item.char}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Box 2: Red tint (or emerald if correct) — আপনি বলেছেন */}
                      <div
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          isCorrectWord
                            ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                            : 'bg-[#FEF2F2] border-[#FECACA]'
                        }`}
                      >
                        <p
                          className={`text-[11px] font-bold ${
                            isCorrectWord ? 'text-[#15803D]' : 'text-[#B91C1C]'
                          }`}
                        >
                          আপনি বলেছেন
                        </p>
                        {word.spoken ? (
                          <>
                            <p
                              dir="rtl"
                              className={`font-quran text-3xl text-right leading-relaxed ${
                                isCorrectWord ? 'text-[#0B3D2E]' : 'text-[#991B1B]'
                              }`}
                            >
                              {word.spoken}
                            </p>
                            {diff.spokenChars.length > 0 && (
                              <div
                                dir="rtl"
                                aria-label="আপনার পড়া শব্দের অক্ষর বিশ্লেষণ"
                                className={`pt-1.5 border-t flex flex-wrap gap-1.5 items-center justify-start ${
                                  isCorrectWord ? 'border-[#DCFCE7]' : 'border-[#FEE2E2]'
                                }`}
                              >
                                {diff.spokenChars.map((item, cIdx) => (
                                  <span
                                    key={`spk-c-${cIdx}`}
                                    className={`font-quran text-xl leading-none px-1 py-0.5 rounded ${
                                      item.isDiff
                                        ? 'font-bold bg-red-200 text-red-900'
                                        : isCorrectWord
                                          ? 'text-[#166534]/85'
                                          : 'text-[#7F1D1D]/80'
                                    }`}
                                  >
                                    {item.char}
                                  </span>
                                ))}
                              </div>
                            )}
                          </>
                        ) : (
                          <p className="text-base font-semibold text-[#B91C1C] py-2">
                            পড়া হয়নি
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Clear 1-line Bangla explanation */}
                    <p
                      className={`text-xs sm:text-sm font-medium rounded-lg px-3 py-2 border ${
                        isCorrectWord
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                          : 'bg-white border-[#E5D3D3] text-[#7F1D1D]'
                      }`}
                    >
                      {diff.explanationBn}
                    </p>

                    {/* 3 Crystal-Clear, 100%-Accurate Audio Buttons */}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handlePlaySingleWordTts(expectedTtsKey, word.expected)
                        }
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {isExpectedTtsPlaying ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>থামান</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>সঠিক শব্দ শুনুন</span>
                          </>
                        )}
                      </button>

                      {canHearSpokenContrast && word.spoken && (
                        <button
                          type="button"
                          onClick={() =>
                            void handlePlaySingleWordTts(spokenTtsKey, word.spoken!)
                          }
                          className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                            isSpokenTtsPlaying
                              ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                              : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
                          }`}
                        >
                          {isSpokenTtsPlaying ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>থামান</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>আমি যা বলেছি শুনুন</span>
                            </>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handlePlayAyah(ayah.ayahNumber, ayah.originalText)}
                        className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          isAyahPlaying
                            ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
                            : 'border-[#BFD0C7] bg-white hover:bg-[#EEF4F0] text-[#0B3D2E]'
                        }`}
                      >
                        {isAyahPlaying ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>থামান</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>এই আয়াতের কারী তিলাওয়াত</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Line-by-line Bangla feedback */}
              {(() => {
                const ayahHasErrors =
                  ayah.missedCount > 0 ||
                  ayah.wrongCount > 0 ||
                  ayah.repeatedCount > 0 ||
                  (ayah.harakatCount ?? 0) > 0;

                return (
                  <p
                    className={`mt-3 text-sm leading-relaxed ${
                      ayahHasErrors
                        ? 'text-[#8A2C2C] font-medium'
                        : 'text-[#15803D] font-medium'
                    }`}
                  >
                    {ayah.feedbackBn}
                  </p>
                );
              })()}
            </div>
          );
        })}
      </div>

      {/* Deterministic Makhraj Confusion Hints */}
      {evaluation.makhrajHints && evaluation.makhrajHints.length > 0 && (
        <div className="p-4 sm:p-5 bg-[#FEF7F5] border-t border-[#F4D5CC]">
          <div className="flex items-center gap-2 text-[#9A3412] font-semibold text-sm mb-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>মাখরাজ সতর্কতা</span>
          </div>
          <ul className="space-y-3">
            {evaluation.makhrajHints.map((hint, index) => (
              <li
                key={`${hint.ayahNumber}-${hint.expectedLetter}-${hint.spokenLetter}-${index}`}
                className="text-sm text-[#431407] space-y-1"
              >
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="text-xs font-semibold text-[#9A3412] tabular-nums">
                    আয়াত {toBnDigits(hint.ayahNumber)}:
                  </span>
                  <span className="text-xs text-[#476357]">
                    মূল শব্দ:{' '}
                    <span dir="rtl" className="font-quran text-xl text-[#0B3D2E] font-medium">
                      {hint.expectedWord}
                    </span>
                  </span>
                  <span className="text-xs text-[#991B1B]">
                    শোনা গেছে:{' '}
                    <span dir="rtl" className="font-quran text-xl text-[#991B1B]">
                      {hint.spokenWord}
                    </span>
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-white border border-[#F0C8BD] text-[#7C2D12]">
                    <span className="font-quran text-base text-[#0B3D2E]">{hint.expectedLetter}</span>
                    {' বনাম '}
                    <span className="font-quran text-base text-[#B91C1C]">{hint.spokenLetter}</span>
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#5B352A] leading-relaxed">
                  {hint.noteBn}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Confident Tajweed Hints (Only shown when confident hints exist) */}
      {evaluation.tajweedHints.length > 0 && (
        <div className="p-4 sm:p-5 bg-[#FCF9F0] border-t border-[#EADCB6]">
          <div className="flex items-center gap-2 text-[#7A5912] font-semibold text-sm mb-2.5">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>তাজবীদ নির্দেশনা</span>
          </div>
          <ul className="space-y-2.5">
            {evaluation.tajweedHints.map((hint, index) => (
              <li
                key={`${hint.ayahNumber}-${hint.rule}-${index}`}
                className="text-sm text-[#3F3113] flex flex-wrap items-baseline gap-x-2 gap-y-1"
              >
                <span className="font-semibold text-[#7A5912]">{hint.rule}</span>
                <span aria-hidden="true" className="text-[#B88A2E]">
                  ·
                </span>
                <span className="font-quran text-xl text-[#0B3D2E]">{hint.word}</span>
                <span className="text-xs text-[#73623A] tabular-nums">
                  (আয়াত {toBnDigits(hint.ayahNumber)})
                </span>
                <span className="w-full text-[#3D4B44] text-sm">{hint.noteBn}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Free Web Audio API Pace & Stretch Analysis */}
      {evaluation.acoustic && (
        <div className="p-4 sm:p-5 bg-[#F4F8F5] border-t border-[#DDE7E2]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 text-[#0B3D2E] font-semibold text-sm">
              <AudioLines className="w-4 h-4 text-[#0B3D2E] shrink-0" />
              <span>পড়ার গতি ও টান বিশ্লেষণ</span>
            </div>
            <span className="text-xs text-[#4C665B] tabular-nums">
              সময় {toBnDigits(evaluation.acoustic.durationSeconds)} সে.
              {evaluation.acoustic.wordsPerMinute > 0 && (
                <> · গতি {toBnDigits(evaluation.acoustic.wordsPerMinute)} শব্দ/মি.</>
              )}
              {evaluation.acoustic.usedWebAudio &&
                evaluation.acoustic.longestStretchSeconds > 0 && (
                  <> · সর্বোচ্চ টান {toBnDigits(evaluation.acoustic.longestStretchSeconds)} সে.</>
                )}
            </span>
          </div>
          <p className="text-sm font-medium text-[#17352A]">
            {evaluation.acoustic.summaryBn}
          </p>
          {evaluation.acoustic.tipsBn.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs sm:text-sm text-[#476357]">
              {evaluation.acoustic.tipsBn.map((tip, idx) => (
                <li key={idx}>• {tip}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Action Buttons */}
      {(() => {
        const surahMeta = getSurahMeta(surahId);
        const resolvedSurahName = surahNameBn || surahMeta.nameBn;
        const resolvedAyahFrom = ayahFrom ?? evaluation.ayahs[0]?.ayahNumber;
        const resolvedAyahTo =
          ayahTo ?? evaluation.ayahs[evaluation.ayahs.length - 1]?.ayahNumber;
        const studentWhatsAppText = buildStudentRecitationWhatsAppReport({
          studentName,
          surahNameBn: resolvedSurahName,
          ayahFrom: resolvedAyahFrom,
          ayahTo: resolvedAyahTo,
          sabakTypeLabel,
          evaluation,
        });
        const whatsappHref = buildWhatsAppShareUrl(studentWhatsAppText);

        const handleDownloadCertificateCard = async () => {
          if (generatingCard) return;
          setGeneratingCard(true);
          setCardNotice(null);
          try {
            const blob = await generateCertificatePngBlob({
              madrasaName,
              studentName,
              surahNameBn: resolvedSurahName,
              surahNameAr: surahMeta.nameAr,
              ayahFrom: resolvedAyahFrom,
              ayahTo: resolvedAyahTo,
              sabakTypeLabel,
              evaluation,
            });
            const filename = `hifz-report-card-${surahId}-${evaluation.score}.png`;
            const file = new File([blob], filename, { type: 'image/png' });

            const canShareFile =
              typeof navigator !== 'undefined' &&
              typeof navigator.share === 'function' &&
              typeof navigator.canShare === 'function' &&
              navigator.canShare({ files: [file] });

            if (canShareFile) {
              try {
                await navigator.share({
                  files: [file],
                  title: `${resolvedSurahName} — হিফজ রিপোর্ট কার্ড`,
                });
                setCardNotice({ type: 'success', text: 'রিপোর্ট কার্ড শেয়ার করা হয়েছে।' });
                return;
              } catch (shareErr) {
                if (shareErr instanceof Error && shareErr.name === 'AbortError') {
                  return;
                }
              }
            }

            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.setTimeout(() => URL.revokeObjectURL(url), 1500);
            setCardNotice({ type: 'success', text: 'রিপোর্ট কার্ড ছবি হিসেবে ডাউনলোড হয়েছে।' });
          } catch {
            setCardNotice({
              type: 'error',
              text: 'রিপোর্ট কার্ড তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
            });
          } finally {
            setGeneratingCard(false);
          }
        };

        return (
          <div className="p-4 sm:p-5 bg-[#FAFBF9] border-t border-[#DDE7E2] space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[50px] px-5 py-3 rounded-xl border border-[#BFD0C7] bg-white hover:bg-[#F1F6F3] active:scale-[0.99] text-[#0B3D2E] font-semibold text-base flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                <span>আবার চেষ্টা করো</span>
              </button>

              <button
                type="button"
                onClick={onSubmit}
                disabled={submitted}
                className={`min-h-[50px] px-5 py-3 rounded-xl font-semibold text-base flex items-center justify-center gap-2 transition-all ${
                  submitted
                    ? 'bg-[#15803D]/15 text-[#15803D] border border-[#15803D]/30 cursor-default'
                    : 'bg-[#0B3D2E] hover:bg-[#093024] active:scale-[0.99] text-white shadow-xs cursor-pointer'
                }`}
              >
                {submitted ? (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{submittedButtonLabel}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-5 h-5" />
                    <span>{submitButtonLabel}</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={generatingCard}
                onClick={() => void handleDownloadCertificateCard()}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#C99A3B]/60 bg-[#FCF9F0] hover:bg-[#F6EBD0] text-[#7A5912] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {generatingCard ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>ছবি তৈরি হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <ImageDown className="w-4 h-4 shrink-0" />
                    <span>রিপোর্ট কার্ড ডাউনলোড (ছবি)</span>
                  </>
                )}
              </button>

              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#16A34A]/35 bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#15803D] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>উস্তাদকে হোয়াটসঅ্যাপে পাঠাও</span>
              </a>
            </div>

            {cardNotice && (
              <p
                className={`text-xs font-medium flex items-center justify-center gap-1.5 pt-0.5 ${
                  cardNotice.type === 'success' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                }`}
              >
                {cardNotice.type === 'success' && <Check className="w-3.5 h-3.5 shrink-0" />}
                <span>{cardNotice.text}</span>
              </p>
            )}
          </div>
        );
      })()}
    </section>
  );
}
