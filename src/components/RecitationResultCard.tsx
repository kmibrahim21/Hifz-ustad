import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  CheckCircle2,
  ImageDown,
  Loader2,
  MessageCircle,
  Mic,
  Play,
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
  playQuranWordAudio,
  playRecordedAudioClip,
  stopQuranAudio,
} from '../services/quranAudioService';
import type { RecitationEvaluation, EvaluatedWord } from '../types/hifz';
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
  const [generatingCard, setGeneratingCard] = useState<boolean>(false);
  const [cardNotice, setCardNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const sequenceTokenRef = useRef<number>(0);

  useEffect(() => {
    sequenceTokenRef.current++;
    setSelectedWord(null);
    setPlayingKey(null);
    setCardNotice(null);
    stopQuranAudio();
  }, [evaluation]);

  useEffect(() => {
    return () => {
      sequenceTokenRef.current++;
      stopQuranAudio();
    };
  }, []);

  const handlePlayWord = async (
    ayahNumber: number,
    wordIndex: number,
    word: EvaluatedWord,
  ) => {
    sequenceTokenRef.current++;
    const key = `word-${ayahNumber}-${wordIndex}`;
    setSelectedWord({ ayahNumber, wordIndex, word });
    setPlayingKey(key);
    try {
      await playQuranWordAudio(surahId, ayahNumber, wordIndex + 1, word.expected);
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handlePlayUserWordSlice = async (
    ayahNumber: number,
    wordIndex: number,
    word: EvaluatedWord,
  ) => {
    if (
      !evaluation.userAudioUrl ||
      typeof word.spokenAudioStartSec !== 'number' ||
      typeof word.spokenAudioEndSec !== 'number' ||
      word.spokenAudioEndSec <= word.spokenAudioStartSec
    ) {
      return;
    }
    const key = `user-word-${ayahNumber}-${wordIndex}`;
    sequenceTokenRef.current++;
    if (playingKey === key) {
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    try {
      await playRecordedAudioClip(
        evaluation.userAudioUrl,
        word.spokenAudioStartSec,
        word.spokenAudioEndSec,
        { exact: true, allowFullRecording: false },
      );
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handlePlayExactMistakeWords = async (
    ayahNumber: number,
    mistakeWords: EvaluatedWord[],
  ) => {
    const validMistakes = mistakeWords.filter(
      (w) =>
        typeof w.spokenAudioStartSec === 'number' &&
        typeof w.spokenAudioEndSec === 'number' &&
        w.spokenAudioEndSec > w.spokenAudioStartSec,
    );
    if (!evaluation.userAudioUrl || validMistakes.length === 0) return;
    const key = `user-mistakes-${ayahNumber}`;
    if (playingKey === key) {
      sequenceTokenRef.current++;
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    const seqToken = ++sequenceTokenRef.current;
    setPlayingKey(key);
    try {
      for (let i = 0; i < validMistakes.length; i++) {
        if (sequenceTokenRef.current !== seqToken) break;
        const w = validMistakes[i];
        await playRecordedAudioClip(
          evaluation.userAudioUrl,
          w.spokenAudioStartSec,
          w.spokenAudioEndSec,
          { exact: true, allowFullRecording: false },
        );
        if (sequenceTokenRef.current !== seqToken) break;
        if (i + 1 < validMistakes.length) {
          await new Promise((r) => window.setTimeout(r, 240));
        }
      }
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handlePlaySpokenTts = async (
    ayahNumber: number,
    wordIndex: number,
    spokenText: string,
  ) => {
    sequenceTokenRef.current++;
    const key = `spoken-tts-${ayahNumber}-${wordIndex}`;
    if (playingKey === key) {
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    try {
      await playArabicSpokenWord(spokenText);
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handlePlayFullUserAudio = async () => {
    if (!evaluation.userAudioUrl) return;
    sequenceTokenRef.current++;
    const key = 'user-full';
    if (playingKey === key) {
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    try {
      await playRecordedAudioClip(evaluation.userAudioUrl, undefined, undefined, {
        exact: false,
        allowFullRecording: true,
      });
    } finally {
      setPlayingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handlePlayUserAyahSlice = async (
    ayahNumber: number,
    startSec?: number,
    endSec?: number,
  ) => {
    if (
      !evaluation.userAudioUrl ||
      typeof startSec !== 'number' ||
      typeof endSec !== 'number' ||
      !Number.isFinite(startSec) ||
      !Number.isFinite(endSec) ||
      endSec <= startSec
    ) {
      return;
    }
    sequenceTokenRef.current++;
    const key = `user-ayah-${ayahNumber}`;
    if (playingKey === key) {
      stopQuranAudio();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(key);
    try {
      await playRecordedAudioClip(evaluation.userAudioUrl, startSec, endSec, {
        exact: false,
        allowFullRecording: false,
      });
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

        <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm sm:text-base text-[#17352A] leading-relaxed font-medium flex-1 min-w-0">
            {evaluation.overallFeedbackBn}
          </p>

          {evaluation.userAudioUrl && (
            <button
              type="button"
              onClick={() => void handlePlayFullUserAudio()}
              aria-label="অডিও প্লেয়ার — আপনার রেকর্ড করা তিলাওয়াত শুনুন"
              className={`w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ${
                playingKey === 'user-full'
                  ? 'bg-[#991B1B] text-white border-[#991B1B]'
                  : evaluation.mistakesCount > 0
                    ? 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
                    : 'bg-white hover:bg-[#F1F6F3] text-[#0B3D2E] border-[#BFD0C7]'
              }`}
            >
              {playingKey === 'user-full' ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>অডিও থামান</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    অডিও প্লেয়ার: আমার তিলাওয়াত শুনুন
                    {evaluation.userAudioDurationSec
                      ? ` (${toBnDigits(evaluation.userAudioDurationSec)} সে.)`
                      : ''}
                  </span>
                </>
              )}
            </button>
          )}
        </div>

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

        <p className="mt-2.5 text-xs text-[#0B3D2E] flex items-center gap-1.5 font-medium">
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span>যেকোনো ভুল বা চিহ্নিত শব্দে ক্লিক করলে সঠিক উচ্চারণ ও আপনার পড়া শোনা যাবে।</span>
        </p>

        {evaluation.transcribedArabic && evaluation.transcribedArabic.trim().length > 0 && (
          <div className="mt-3 rounded-xl bg-white/85 border border-[#DDE7E2] px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-[#476357] mb-1">
              যা শোনা গেছে (শনাক্তকৃত তিলাওয়াত):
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

              {/* Highlighted Uthmani Words (Clickable for Authentic Qari Pronunciation) */}
              <div
                dir="rtl"
                className="font-quran text-2xl sm:text-3xl leading-[2.35] sm:leading-[2.45] flex flex-wrap gap-x-2 gap-y-2.5 items-baseline text-right"
              >
                {ayah.words.map((w, idx) => {
                  const wordKey = `word-${ayah.ayahNumber}-${idx}`;
                  const isSelected =
                    activeWordHere !== null && activeWordHere.wordIndex === idx;
                  const isWordPlaying = playingKey === wordKey;
                  const ringCls = isSelected
                    ? 'ring-2 ring-[#0B3D2E] ring-offset-1'
                    : 'hover:brightness-95 focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]/40';

                  if (w.status === 'correct') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        onClick={() => void handlePlayWord(ayah.ayahNumber, idx, w)}
                        title="শব্দটির সঠিক উচ্চারণ শুনতে ক্লিক করুন"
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
                        onClick={() => void handlePlayWord(ayah.ayahNumber, idx, w)}
                        title="ছুটে যাওয়া শব্দ — সঠিক উচ্চারণ শুনতে ক্লিক করুন"
                        className={`inline-flex flex-col items-center text-[#B45309] px-1.5 rounded-md bg-[#FEF3C7] border border-[#F59E0B]/60 cursor-pointer transition ${ringCls}`}
                      >
                        <span className="underline decoration-dashed decoration-[#D97706] underline-offset-8">
                          {w.expected}
                        </span>
                        <span className="font-bangla text-[10px] leading-tight text-[#92400E] pb-0.5 inline-flex items-center gap-0.5">
                          <Volume2 className={`w-2.5 h-2.5 ${isWordPlaying ? 'animate-pulse' : ''}`} />
                          <span>শুনুন</span>
                        </span>
                      </button>
                    );
                  }
                  if (w.status === 'wrong') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        onClick={() => void handlePlayWord(ayah.ayahNumber, idx, w)}
                        title={
                          w.spoken
                            ? `শোনা গেছে: ${w.spoken} — সঠিক উচ্চারণ শুনতে ক্লিক করুন`
                            : 'ভুল উচ্চারণ — সঠিক উচ্চারণ শুনতে ক্লিক করুন'
                        }
                        className={`inline-flex flex-col items-center px-1.5 rounded-md bg-[#FEE2E2] border border-[#DC2626]/45 text-[#B91C1C] cursor-pointer transition ${ringCls}`}
                      >
                        <span>{w.expected}</span>
                        {w.spoken && (
                          <span dir="rtl" className="font-quran text-sm leading-snug text-[#991B1B]">
                            ({w.spoken})
                          </span>
                        )}
                        <span className="font-bangla text-[10px] leading-tight text-[#991B1B] pb-0.5 inline-flex items-center gap-0.5">
                          <Volume2 className={`w-2.5 h-2.5 ${isWordPlaying ? 'animate-pulse' : ''}`} />
                          <span>শুনুন</span>
                        </span>
                      </button>
                    );
                  }
                  if (w.status === 'harakat') {
                    return (
                      <button
                        type="button"
                        key={wordKey}
                        onClick={() => void handlePlayWord(ayah.ayahNumber, idx, w)}
                        title={
                          w.harakatNoteBn
                            ? `হরকত ভুল: ${w.harakatNoteBn} — সঠিক উচ্চারণ শুনতে ক্লিক করুন`
                            : 'হরকত ভুল — সঠিক উচ্চারণ শুনতে ক্লিক করুন'
                        }
                        className={`inline-flex flex-col items-center px-1.5 rounded-md bg-[#FCE7F3] border border-[#BE185D]/50 text-[#9D174D] cursor-pointer transition ${ringCls}`}
                      >
                        <span>{w.expected}</span>
                        <span className="font-bangla text-[10px] leading-tight text-[#9D174D]">
                          {w.harakatNoteBn ? `হরকত: ${w.harakatNoteBn}` : 'হরকত ভুল'}
                        </span>
                        {w.spoken && (
                          <span className="font-quran text-sm leading-snug text-[#831843]">
                            ({w.spoken})
                          </span>
                        )}
                        <span className="font-bangla text-[10px] leading-tight text-[#831843] pb-0.5 inline-flex items-center gap-0.5">
                          <Volume2 className={`w-2.5 h-2.5 ${isWordPlaying ? 'animate-pulse' : ''}`} />
                          <span>শুনুন</span>
                        </span>
                      </button>
                    );
                  }
                  // repeated
                  return (
                    <button
                      type="button"
                      key={wordKey}
                      onClick={() => void handlePlayWord(ayah.ayahNumber, idx, w)}
                      title="পুনরাবৃত্তি — সঠিক উচ্চারণ শুনতে ক্লিক করুন"
                      className={`inline-flex flex-col items-center px-1.5 rounded-md bg-[#F3E8FF] border border-[#9333EA]/45 text-[#6B21A8] cursor-pointer transition ${ringCls}`}
                    >
                      <span>{w.expected}</span>
                      <span className="font-bangla text-[10px] leading-tight text-[#6B21A8] pb-0.5 inline-flex items-center gap-0.5">
                        <Volume2 className={`w-2.5 h-2.5 ${isWordPlaying ? 'animate-pulse' : ''}`} />
                        <span>পুনরাবৃত্তি</span>
                      </span>
                    </button>
                  );
                })}
                <span className="text-[#B88A2E] text-xl select-none mr-1">
                  ﴿{toArabicDigits(ayah.ayahNumber)}﴾
                </span>
              </div>

              {/* Inline Pronunciation & Correction Panel when a word is clicked */}
              {activeWordHere && (() => {
                const hasRecordedSlice = Boolean(
                  evaluation.userAudioUrl &&
                    typeof activeWordHere.word.spokenAudioStartSec === 'number' &&
                    typeof activeWordHere.word.spokenAudioEndSec === 'number',
                );
                const userWordKey = `user-word-${activeWordHere.ayahNumber}-${activeWordHere.wordIndex}`;
                const spokenTtsKey = `spoken-tts-${activeWordHere.ayahNumber}-${activeWordHere.wordIndex}`;
                const isUserWordPlaying = playingKey === userWordKey;
                const isSpokenTtsPlaying = playingKey === spokenTtsKey;
                const hasSpokenWrongWord = Boolean(
                  activeWordHere.word.spoken && activeWordHere.word.status !== 'correct',
                );

                return (
                  <div className="mt-3 p-3.5 rounded-xl bg-[#F4F8F5] border border-[#BFD0C7] space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs font-semibold text-[#476357]">
                          সঠিক উচ্চারণ বনাম আপনার পড়া · {getWordStatusLabelBn(activeWordHere.word)}
                        </p>
                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                          <span className="text-xs text-[#0B3D2E] font-medium">
                            সহীহ:{' '}
                            <span
                              dir="rtl"
                              className="font-quran text-3xl sm:text-4xl text-[#0B3D2E] leading-relaxed"
                            >
                              {activeWordHere.word.expected}
                            </span>
                          </span>
                          {activeWordHere.word.spoken && (
                            <span className="text-xs text-[#8A2C2C] font-medium">
                              আপনার পড়া:{' '}
                              <span
                                dir="rtl"
                                className="font-quran text-2xl sm:text-3xl text-[#991B1B]"
                              >
                                {activeWordHere.word.spoken}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          stopQuranAudio();
                          setPlayingKey(null);
                          setSelectedWord(null);
                        }}
                        aria-label="উচ্চারণ প্যানেল বন্ধ করুন"
                        className="min-w-[36px] min-h-[36px] rounded-lg text-[#476357] hover:bg-[#E3ECE7] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void handlePlayWord(
                            activeWordHere.ayahNumber,
                            activeWordHere.wordIndex,
                            activeWordHere.word,
                          )
                        }
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {playingKey ===
                        `word-${activeWordHere.ayahNumber}-${activeWordHere.wordIndex}` ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>সহীহ উচ্চারণ বাজছে...</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>সহীহ উচ্চারণ শুনুন</span>
                          </>
                        )}
                      </button>

                      {hasRecordedSlice ? (
                        <button
                          type="button"
                          onClick={() =>
                            void handlePlayUserWordSlice(
                              activeWordHere.ayahNumber,
                              activeWordHere.wordIndex,
                              activeWordHere.word,
                            )
                          }
                          className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                            isUserWordPlaying
                              ? 'bg-[#991B1B] text-white border-[#991B1B]'
                              : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
                          }`}
                        >
                          {isUserWordPlaying ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>থামান</span>
                            </>
                          ) : (
                            <>
                              <Mic className="w-3.5 h-3.5" />
                              <span>শুধু এই শব্দটি শুনুন (আমার কণ্ঠ)</span>
                            </>
                          )}
                        </button>
                      ) : (
                        hasSpokenWrongWord &&
                        activeWordHere.word.spoken && (
                          <button
                            type="button"
                            onClick={() =>
                              void handlePlaySpokenTts(
                                activeWordHere.ayahNumber,
                                activeWordHere.wordIndex,
                                activeWordHere.word.spoken!,
                              )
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
                                <span>ভুল উচ্চারণ শুনুন</span>
                              </>
                            )}
                          </button>
                        )
                      )}

                      <button
                        type="button"
                        onClick={() => void handlePlayAyah(ayah.ayahNumber, ayah.originalText)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#BFD0C7] bg-white hover:bg-[#EEF4F0] text-[#0B3D2E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isAyahPlaying ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>আয়াত থামান</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>সম্পূর্ণ আয়াত শুনুন</span>
                          </>
                        )}
                      </button>
                    </div>

                    {!evaluation.userAudioUrl &&
                      activeWordHere.word.status !== 'missed' && (
                        <p className="text-[11px] text-[#556E63]">
                          নিজের আসল কণ্ঠ রেকর্ডসহ শুনতে চাইলে তিলাওয়াতের আগে &ldquo;অফলাইন এআই মোড&rdquo; বেছে নিয়ে পড়ুন।
                        </p>
                      )}
                  </div>
                );
              })()}

              {/* Line-by-line Bangla feedback + Inline Exact Mistake / Ayah Audio Player */}
              {(() => {
                const ayahHasErrors =
                  ayah.missedCount > 0 ||
                  ayah.wrongCount > 0 ||
                  ayah.repeatedCount > 0 ||
                  (ayah.harakatCount ?? 0) > 0;
                const timedWords = ayah.words.filter(
                  (w) =>
                    typeof w.spokenAudioStartSec === 'number' &&
                    typeof w.spokenAudioEndSec === 'number' &&
                    w.spokenAudioEndSec > w.spokenAudioStartSec,
                );
                const mistakeWordsWithAudio = timedWords.filter((w) => w.status !== 'correct');
                const ayahStartSec =
                  timedWords.length > 0
                    ? Math.min(...timedWords.map((w) => w.spokenAudioStartSec!))
                    : undefined;
                const ayahEndSec =
                  timedWords.length > 0
                    ? Math.max(...timedWords.map((w) => w.spokenAudioEndSec!))
                    : undefined;
                const hasAyahAudioSlice = Boolean(
                  evaluation.userAudioUrl &&
                    ayahStartSec !== undefined &&
                    ayahEndSec !== undefined &&
                    ayahEndSec > ayahStartSec,
                );
                const ayahSliceSec = hasAyahAudioSlice
                  ? Math.max(0.4, Number((ayahEndSec! - ayahStartSec!).toFixed(1)))
                  : undefined;
                const userMistakesKey = `user-mistakes-${ayah.ayahNumber}`;
                const isUserMistakesPlaying = playingKey === userMistakesKey;
                const userAyahKey = `user-ayah-${ayah.ayahNumber}`;
                const isUserAyahPlaying = playingKey === userAyahKey;
                const ayahSpokenMistakes = ayah.words
                  .filter((w) => w.status !== 'correct' && w.spoken)
                  .map((w) => w.spoken!)
                  .join(' ');
                const ayahTtsKey = `spoken-tts-${ayah.ayahNumber}--1`;
                const isAyahTtsPlaying = playingKey === ayahTtsKey;

                return (
                  <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <p
                      className={`text-sm leading-relaxed flex-1 min-w-0 ${
                        ayahHasErrors
                          ? 'text-[#8A2C2C] font-medium'
                          : 'text-[#15803D] font-medium'
                      }`}
                    >
                      {ayah.feedbackBn}
                    </p>

                    {ayahHasErrors && hasAyahAudioSlice ? (
                      <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                        {mistakeWordsWithAudio.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void handlePlayExactMistakeWords(
                                ayah.ayahNumber,
                                mistakeWordsWithAudio,
                              )
                            }
                            aria-label={`আয়াত ${toBnDigits(ayah.ayahNumber)} — শুধু ভুল শব্দটি শুনুন`}
                            className={`flex-1 sm:flex-initial min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                              isUserMistakesPlaying
                                ? 'bg-[#991B1B] text-white border-[#991B1B]'
                                : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
                            }`}
                          >
                            {isUserMistakesPlaying ? (
                              <>
                                <Square className="w-3 h-3 fill-current" />
                                <span>থামান</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3 h-3 fill-current" />
                                <span>
                                  {mistakeWordsWithAudio.length === 1
                                    ? 'শুধু ভুল শব্দটি শুনুন'
                                    : 'শুধু ভুল শব্দগুলো শুনুন'}
                                </span>
                              </>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void handlePlayUserAyahSlice(
                              ayah.ayahNumber,
                              ayahStartSec,
                              ayahEndSec,
                            )
                          }
                          aria-label={`আয়াত ${toBnDigits(ayah.ayahNumber)} — শুধু এই আয়াতের নিজের রেকর্ড শুনুন`}
                          className={`flex-1 sm:flex-initial min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                            isUserAyahPlaying
                              ? 'bg-[#7F1D1D] text-white border-[#7F1D1D]'
                              : 'bg-white hover:bg-[#FEF2F2] text-[#7F1D1D] border-[#FECACA]'
                          }`}
                        >
                          {isUserAyahPlaying ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>থামান</span>
                            </>
                          ) : (
                            <>
                              <Mic className="w-3 h-3" />
                              <span>
                                এই আয়াত (আমার কণ্ঠ)
                                {ayahSliceSec !== undefined
                                  ? ` (${toBnDigits(ayahSliceSec)} সে.)`
                                  : ''}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    ) : ayahHasErrors && evaluation.userAudioUrl ? (
                      <span className="text-xs text-[#7C5353] bg-[#FDF4F4] border border-[#F3D7D7] px-2.5 py-1.5 rounded-lg shrink-0">
                        {ayah.missedCount === ayah.words.length
                          ? 'এই আয়াতটি পড়া হয়নি — কণ্ঠ রেকর্ড নেই'
                          : 'এই আয়াতের আলাদা কণ্ঠ অংশ শনাক্ত হয়নি'}
                      </span>
                    ) : (
                      ayahHasErrors &&
                      ayahSpokenMistakes && (
                        <button
                          type="button"
                          onClick={() =>
                            void handlePlaySpokenTts(
                              ayah.ayahNumber,
                              -1,
                              ayahSpokenMistakes,
                            )
                          }
                          aria-label={`আয়াত ${toBnDigits(ayah.ayahNumber)} — ভুল উচ্চারণ শুনুন`}
                          className={`w-full sm:w-auto min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                            isAyahTtsPlaying
                              ? 'bg-[#991B1B] text-white border-[#991B1B]'
                              : 'bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
                          }`}
                        >
                          {isAyahTtsPlaying ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>থামান</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3 h-3 fill-current" />
                              <span>অডিও প্লেয়ার · শুধু ভুল পড়া শুনুন</span>
                            </>
                          )}
                        </button>
                      )
                    )}
                  </div>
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
