import { AudioLines, CheckCircle2, RotateCcw, Send, Sparkles, Star } from 'lucide-react';
import type { RecitationEvaluation } from '../types/hifz';
import { toArabicDigits, toBnDigits } from '../utils/bangla';

interface RecitationResultCardProps {
  evaluation: RecitationEvaluation;
  submitted: boolean;
  onRetry: () => void;
  onSubmit: () => void;
}

export function RecitationResultCard({
  evaluation,
  submitted,
  onRetry,
  onSubmit,
}: RecitationResultCardProps) {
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
              {evaluation.source === 'offline' ? ' · তাৎক্ষণিক যাচাই' : ' · এআই উস্তাদ যাচাই'}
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
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#7E22CE]" aria-hidden="true" />
            <span>বেগুনি: পুনরাবৃত্তি ({toBnDigits(evaluation.repeatedWords)})</span>
          </span>
        </div>
      </div>

      {/* Ayah-by-Ayah Word Breakdown & Bangla Feedback */}
      <div className="divide-y divide-[#E7EFEA]">
        {evaluation.ayahs.map((ayah) => (
          <div key={ayah.ayahNumber} className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-[#0B3D2E] tabular-nums">
                আয়াত {toBnDigits(ayah.ayahNumber)}
              </span>
              <span className="text-xs text-[#556E63] tabular-nums">
                সঠিক {toBnDigits(ayah.correctCount)} · ছুটে গেছে {toBnDigits(ayah.missedCount)} · ভুল{' '}
                {toBnDigits(ayah.wrongCount)}
              </span>
            </div>

            {/* Highlighted Uthmani Words */}
            <div
              dir="rtl"
              className="font-quran text-2xl sm:text-3xl leading-[2.45] flex flex-wrap gap-x-2 gap-y-2 items-baseline text-right"
            >
              {ayah.words.map((w, idx) => {
                if (w.status === 'correct') {
                  return (
                    <span
                      key={`${ayah.ayahNumber}-${idx}`}
                      className="text-[#15803D] px-1 rounded-md bg-[#15803D]/8"
                    >
                      {w.expected}
                    </span>
                  );
                }
                if (w.status === 'missed') {
                  return (
                    <span
                      key={`${ayah.ayahNumber}-${idx}`}
                      title="ছুটে যাওয়া শব্দ"
                      className="text-[#B45309] px-1.5 rounded-md bg-[#FEF3C7] border border-[#F59E0B]/50 underline decoration-dashed decoration-[#D97706] underline-offset-8"
                    >
                      {w.expected}
                    </span>
                  );
                }
                if (w.status === 'wrong') {
                  return (
                    <span
                      key={`${ayah.ayahNumber}-${idx}`}
                      title={w.spoken ? `শোনা গেছে: ${w.spoken}` : 'ভুল উচ্চারণ'}
                      className="inline-flex flex-col items-center px-1.5 rounded-md bg-[#FEE2E2] border border-[#DC2626]/40 text-[#B91C1C]"
                    >
                      <span>{w.expected}</span>
                      {w.spoken && (
                        <span className="font-bangla text-[11px] leading-tight text-[#991B1B] pb-0.5">
                          ({w.spoken})
                        </span>
                      )}
                    </span>
                  );
                }
                // repeated
                return (
                  <span
                    key={`${ayah.ayahNumber}-${idx}`}
                    title="পুনরাবৃত্তি / আটকে গেছে"
                    className="inline-flex flex-col items-center px-1.5 rounded-md bg-[#F3E8FF] border border-[#9333EA]/40 text-[#6B21A8]"
                  >
                    <span>{w.expected}</span>
                    <span className="font-bangla text-[10px] leading-tight text-[#6B21A8] pb-0.5">
                      পুনরাবৃত্তি
                    </span>
                  </span>
                );
              })}
              <span className="text-[#B88A2E] text-xl select-none mr-1">
                ﴿{toArabicDigits(ayah.ayahNumber)}﴾
              </span>
            </div>

            {/* Line-by-line Bangla feedback */}
            <p
              className={`mt-3 text-sm leading-relaxed ${
                ayah.missedCount === 0 && ayah.wrongCount === 0 && ayah.repeatedCount === 0
                  ? 'text-[#15803D] font-medium'
                  : 'text-[#8A2C2C] font-medium'
              }`}
            >
              {ayah.feedbackBn}
            </p>
          </div>
        ))}
      </div>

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
      <div className="p-4 sm:p-5 bg-[#FAFBF9] border-t border-[#DDE7E2] grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <span>সবক জমা হয়েছে</span>
            </>
          ) : (
            <>
              <Send className="w-5 h-5" />
              <span>সবক জমা দাও</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
