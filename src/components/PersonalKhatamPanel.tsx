import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  Calendar,
  CheckCircle2,
  Edit3,
  Flame,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  ALL_JUZ,
  ALL_SURAHS,
  getFullQuranCompletion,
  getJuzForSurahAyah,
  getJuzMeta,
  getNextKhatamRange,
  getSurahMeta,
} from '../data/quranMeta';
import type { KhatamGoalMode, PersonalKhatamState } from '../types/hifz';
import {
  getLastNDaysKeys,
  getLocalDateKey,
  toBnDigits,
} from '../utils/bangla';
import {
  calculateKhatamStreak,
  getActiveStreakMilestone,
  type StreakMilestone,
} from '../utils/khatamStreak';

interface PersonalKhatamPanelProps {
  khatam: PersonalKhatamState;
  isLoggedIn?: boolean;
  onRequireLogin?: (reason: string) => void;
  onCelebrateMilestone?: (milestone: StreakMilestone) => void;
  onJumpToRange: (para: number, surahId: number, ayahFrom: number, ayahTo: number) => void;
  onUpdateGoal: (goalMode: KhatamGoalMode, dailyGoal: number, weeklyGoal: number) => void;
  onUpdateReaderName: (name: string) => void;
  onUpdateManualPosition: (surahId: number, ayah: number) => void;
  onResetKhatam: () => void;
}

const DAILY_GOAL_PRESETS = [10, 20, 30, 50];
const WEEKLY_GOAL_PRESETS = [70, 140, 210, 350];

export function PersonalKhatamPanel({
  khatam,
  isLoggedIn = true,
  onRequireLogin,
  onCelebrateMilestone,
  onJumpToRange,
  onUpdateGoal,
  onUpdateReaderName,
  onUpdateManualPosition,
  onResetKhatam,
}: PersonalKhatamPanelProps) {
  const [editingPosition, setEditingPosition] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const [editSurahId, setEditSurahId] = useState<number>(khatam.currentSurahId);
  const [editAyah, setEditAyah] = useState<number>(
    khatam.hasStarted ? Math.max(1, khatam.currentAyah) : 1,
  );
  const [goalInput, setGoalInput] = useState<string>(
    String(khatam.goalMode === 'daily' ? khatam.dailyAyahGoal : khatam.weeklyAyahGoal),
  );

  const completion = useMemo(
    () =>
      getFullQuranCompletion(
        khatam.currentSurahId,
        khatam.currentAyah,
        khatam.hasStarted,
      ),
    [khatam.currentSurahId, khatam.currentAyah, khatam.hasStarted],
  );

  const currentSurahMeta = useMemo(
    () => getSurahMeta(khatam.currentSurahId),
    [khatam.currentSurahId],
  );
  const currentPara = useMemo(
    () =>
      getJuzForSurahAyah(
        khatam.currentSurahId,
        khatam.hasStarted ? Math.max(1, khatam.currentAyah) : 1,
      ),
    [khatam.currentSurahId, khatam.currentAyah, khatam.hasStarted],
  );
  const currentJuzMeta = useMemo(() => getJuzMeta(currentPara), [currentPara]);

  const nextRange = useMemo(
    () => getNextKhatamRange(khatam.currentSurahId, khatam.currentAyah, khatam.hasStarted, 5),
    [khatam.currentSurahId, khatam.currentAyah, khatam.hasStarted],
  );
  const nextSurahMeta = useMemo(
    () => getSurahMeta(nextRange.surahId),
    [nextRange.surahId],
  );

  const todayKey = getLocalDateKey();
  const todayAyahs = khatam.dailyLog[todayKey] ?? 0;
  const last7Keys = useMemo(() => getLastNDaysKeys(7), []);
  const weeklyAyahs = useMemo(
    () => last7Keys.reduce((sum, key) => sum + (khatam.dailyLog[key] ?? 0), 0),
    [last7Keys, khatam.dailyLog],
  );
  const weeklyActiveDays = useMemo(
    () => last7Keys.filter((k) => (khatam.dailyLog[k] ?? 0) > 0).length,
    [last7Keys, khatam.dailyLog],
  );
  const streakDays = useMemo(
    () => calculateKhatamStreak(khatam.dailyLog),
    [khatam.dailyLog],
  );
  const activeMilestone = useMemo(
    () => getActiveStreakMilestone(streakDays),
    [streakDays],
  );

  const activeGoalTarget =
    khatam.goalMode === 'daily'
      ? Math.max(1, khatam.dailyAyahGoal)
      : Math.max(1, khatam.weeklyAyahGoal);
  const activeGoalAchieved = khatam.goalMode === 'daily' ? todayAyahs : weeklyAyahs;
  const goalPercent = Math.min(
    100,
    Math.round((activeGoalAchieved / activeGoalTarget) * 100),
  );
  const goalRemaining = Math.max(0, activeGoalTarget - activeGoalAchieved);

  const effectiveDailyPace =
    khatam.goalMode === 'daily'
      ? khatam.dailyAyahGoal
      : Math.max(1, Math.round(khatam.weeklyAyahGoal / 7));
  const remainingQuranAyahs = Math.max(0, completion.totalAyahs - completion.completedAyahs);
  const estimatedDaysToKhatam =
    remainingQuranAyahs > 0 ? Math.ceil(remainingQuranAyahs / effectiveDailyPace) : 0;

  const isKhatamCompleted =
    khatam.hasStarted &&
    khatam.currentSurahId === 114 &&
    khatam.currentAyah >= currentSurahMeta.totalVerses;

  const editSurahMeta = useMemo(() => getSurahMeta(editSurahId), [editSurahId]);

  const handleOpenEditPosition = () => {
    setEditSurahId(khatam.currentSurahId);
    setEditAyah(khatam.hasStarted ? Math.max(1, khatam.currentAyah) : 1);
    setConfirmReset(false);
    setEditingPosition((prev) => !prev);
  };

  const handleSaveManualPosition = (e: React.FormEvent) => {
    e.preventDefault();
    const clampedAyah = Math.max(1, Math.min(editSurahMeta.totalVerses, editAyah));
    onUpdateManualPosition(editSurahId, clampedAyah);
    setEditingPosition(false);
  };

  const handleGoalModeSwitch = (mode: KhatamGoalMode) => {
    onUpdateGoal(mode, khatam.dailyAyahGoal, khatam.weeklyAyahGoal);
    setGoalInput(
      String(mode === 'daily' ? khatam.dailyAyahGoal : khatam.weeklyAyahGoal),
    );
  };

  const handlePresetGoalClick = (val: number) => {
    if (khatam.goalMode === 'daily') {
      onUpdateGoal('daily', val, val * 7);
    } else {
      onUpdateGoal('weekly', Math.max(1, Math.round(val / 7)), val);
    }
    setGoalInput(String(val));
    setEditingGoal(false);
  };

  const handleCustomGoalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.max(1, Math.min(6236, Math.floor(Number(goalInput) || 20)));
    if (khatam.goalMode === 'daily') {
      onUpdateGoal('daily', num, num * 7);
    } else {
      onUpdateGoal('weekly', Math.max(1, Math.round(num / 7)), num);
    }
    setGoalInput(String(num));
    setEditingGoal(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Left Card: Personal Khatam Bookmark + Full Quran Completion */}
      <div className="lg:col-span-7 rounded-2xl border border-[#E2ECE7] bg-white shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 flex flex-col justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B3D2E]">
                <BookmarkCheck className="w-3.5 h-3.5 shrink-0" />
                <span>আমার খতম বুকমার্ক</span>
              </span>
              <span aria-hidden="true" className="text-[#CAD9D1]">
                ·
              </span>
              {isLoggedIn ? (
                <input
                  type="text"
                  value={khatam.readerName}
                  onChange={(e) => onUpdateReaderName(e.target.value)}
                  placeholder="আপনার নাম (ঐচ্ছিক)..."
                  aria-label="পাঠকের নাম"
                  className="text-xs font-medium text-[#476357] bg-transparent border-b border-[#DDE7E2] hover:border-[#0B3D2E]/50 focus:border-[#0B3D2E] focus:outline-none py-1 min-w-[130px] max-w-[180px]"
                />
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onRequireLogin?.(
                      'আপনার নাম যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
                    )
                  }
                  className="text-xs font-medium text-[#556E63] hover:text-[#0B3D2E] border-b border-dashed border-[#CAD9D1] py-0.5 cursor-pointer"
                >
                  {khatam.readerName.trim() || 'নাম যুক্ত করতে লগইন করুন'}
                </button>
              )}
            </div>

            {isKhatamCompleted ? (
              <p className="text-base sm:text-lg font-bold text-[#15803D] mt-2">
                মাশাআল্লাহ! পূর্ণ কুরআন খতম সম্পন্ন হয়েছে
              </p>
            ) : khatam.hasStarted ? (
              <p className="text-base sm:text-lg font-bold text-[#11261E] mt-2 leading-snug">
                সর্বশেষ পড়া: {currentSurahMeta.nameBn}, আয়াত{' '}
                {toBnDigits(khatam.currentAyah)}{' '}
                <span className="text-xs font-semibold text-[#4C665B] whitespace-nowrap">
                  (পারা {toBnDigits(currentPara)} · {currentJuzMeta.nameBn})
                </span>
              </p>
            ) : (
              <p className="text-base sm:text-lg font-bold text-[#11261E] mt-2 leading-snug">
                নতুন কুরআন খতম শুরু করুন (সূরা ফাতিহা, আয়াত ১)
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenEditPosition}
              className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border border-[#BFD0C7] bg-[#F7FAF8] hover:bg-[#EAF2EE] text-[#0B3D2E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 shrink-0" />
              <span>{editingPosition ? 'বন্ধ করুন' : 'পড়া আপডেট করুন'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onJumpToRange(
                  nextRange.para,
                  nextRange.surahId,
                  nextRange.ayahFrom,
                  nextRange.ayahTo,
                )
              }
              className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
            >
              <span className="truncate">
                {khatam.hasStarted && !isKhatamCompleted
                  ? `পরের অংশ (${nextSurahMeta.nameBn} ${toBnDigits(nextRange.ayahFrom)}–${toBnDigits(nextRange.ayahTo)})`
                  : 'তিলাওয়াত লোড করুন'}
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Full Quran Progress Bar (6236 Ayahs) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#476357] tabular-nums">
            <span>
              পূর্ণ কুরআন খতম অগ্রগতি: {toBnDigits(completion.completedAyahs)} /{' '}
              {toBnDigits(completion.totalAyahs)} আয়াত
            </span>
            <span className="text-sm font-bold text-[#0B3D2E]">
              {toBnDigits(completion.percent)}%
            </span>
          </div>
          <div
            className="w-full h-3 rounded-full bg-[#EAF1ED] overflow-hidden"
            role="progressbar"
            aria-valuenow={completion.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="পূর্ণ কুরআন খতম অগ্রগতি"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isKhatamCompleted ? 'bg-[#15803D]' : 'bg-[#0B3D2E]'
              }`}
              style={{ width: `${completion.percent}%` }}
            />
          </div>
          <p className="text-[11px] text-[#556E63] tabular-nums">
            {isKhatamCompleted
              ? 'আলহামদুলিল্লাহ! চাইলে নিচে থেকে নতুন খতম শুরু করতে পারেন।'
              : `দৈনিক গড়ে ${toBnDigits(effectiveDailyPace)} আয়াত পড়লে আনুমানিক ${toBnDigits(estimatedDaysToKhatam)} দিনে খতম পূর্ণ হবে`}
          </p>
        </div>

        {/* Manual Position Editor Drawer */}
        {editingPosition && (
          <form
            onSubmit={handleSaveManualPosition}
            className="p-3.5 rounded-xl bg-[#F4F8F5] border border-[#CAD9D1] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0B3D2E]">
                সর্বশেষ পড়া সূরা ও আয়াত
              </p>

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="min-h-[36px] px-2 text-[11px] font-semibold text-[#991B1B] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>খতম রিসেট করুন</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#991B1B] font-semibold">নতুন খতম?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetKhatam();
                      setConfirmReset(false);
                      setEditingPosition(false);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[#991B1B] text-white font-semibold cursor-pointer"
                  >
                    হ্যাঁ
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="min-h-[36px] px-3 rounded-lg border border-[#CAD9D1] bg-white text-[#476357] cursor-pointer"
                  >
                    না
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
              <div className="col-span-2 sm:col-span-4">
                <label
                  htmlFor="khatam-edit-para"
                  className="block text-[11px] font-semibold text-[#476357] mb-1"
                >
                  পারা দিয়ে বাছুন
                </label>
                <select
                  id="khatam-edit-para"
                  value={getJuzForSurahAyah(editSurahId, editAyah)}
                  onChange={(e) => {
                    const juz = getJuzMeta(Number(e.target.value));
                    setEditSurahId(juz.startSurah);
                    setEditAyah(juz.startAyah);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-xs sm:text-sm font-medium text-[#11261E]"
                >
                  {ALL_JUZ.map((j) => (
                    <option key={j.juz} value={j.juz}>
                      পারা {toBnDigits(j.juz)} — {j.nameBn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-2 sm:col-span-4">
                <label
                  htmlFor="khatam-edit-surah"
                  className="block text-[11px] font-semibold text-[#476357] mb-1"
                >
                  সূরা
                </label>
                <select
                  id="khatam-edit-surah"
                  value={editSurahId}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    setEditSurahId(nextId);
                    setEditAyah(1);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-xs sm:text-sm font-medium text-[#11261E]"
                >
                  {ALL_SURAHS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {toBnDigits(s.id)}. {s.nameBn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-span-1 sm:col-span-2">
                <label
                  htmlFor="khatam-edit-ayah"
                  className="block text-[11px] font-semibold text-[#476357] mb-1"
                >
                  আয়াত পর্যন্ত
                </label>
                <select
                  id="khatam-edit-ayah"
                  value={editAyah}
                  onChange={(e) => setEditAyah(Number(e.target.value))}
                  className="w-full min-h-[44px] px-2.5 rounded-xl bg-white border border-[#CAD9D1] text-xs sm:text-sm font-semibold text-[#11261E] tabular-nums"
                >
                  {Array.from({ length: editSurahMeta.totalVerses }, (_, i) => i + 1).map(
                    (n) => (
                      <option key={n} value={n}>
                        {toBnDigits(n)}
                      </option>
                    ),
                  )}
                </select>
              </div>

              <div className="col-span-1 sm:col-span-2">
                <button
                  type="submit"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  সেভ
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Right Card: Daily / 7-Day Goal + Streak */}
      <div className="lg:col-span-5 rounded-2xl border border-[#E2ECE7] bg-white shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 flex flex-col justify-between gap-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex rounded-xl bg-[#F0F5F2] p-1 border border-[#D4E2DB]">
            <button
              type="button"
              onClick={() => handleGoalModeSwitch('daily')}
              aria-pressed={khatam.goalMode === 'daily'}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                khatam.goalMode === 'daily'
                  ? 'bg-[#0B3D2E] text-white'
                  : 'text-[#476357] hover:text-[#0B3D2E]'
              }`}
            >
              দৈনিক গোল
            </button>
            <button
              type="button"
              onClick={() => handleGoalModeSwitch('weekly')}
              aria-pressed={khatam.goalMode === 'weekly'}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                khatam.goalMode === 'weekly'
                  ? 'bg-[#0B3D2E] text-white'
                  : 'text-[#476357] hover:text-[#0B3D2E]'
              }`}
            >
              ৭ দিনের গোল
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setGoalInput(String(activeGoalTarget));
              setEditingGoal((prev) => !prev);
            }}
            className="min-h-[38px] px-2 text-xs font-semibold text-[#0B3D2E] hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Target className="w-3.5 h-3.5 shrink-0" />
            <span>{editingGoal ? 'বন্ধ করুন' : 'গোল সেট করুন'}</span>
          </button>
        </div>

        {/* Active Goal Progress */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#476357] tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#0B3D2E]" />
              <span>
                {khatam.goalMode === 'daily' ? 'আজকের লক্ষ্য' : 'গত ৭ দিনের লক্ষ্য'}
              </span>
            </span>
            <span className="font-bold text-[#0B3D2E]">
              {toBnDigits(activeGoalAchieved)} / {toBnDigits(activeGoalTarget)} আয়াত (
              {toBnDigits(goalPercent)}%)
            </span>
          </div>

          <div
            className="w-full h-3 rounded-full bg-[#EAF1ED] overflow-hidden"
            role="progressbar"
            aria-valuenow={goalPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="খতম গোল অগ্রগতি"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                goalPercent >= 100 ? 'bg-[#15803D]' : 'bg-[#C99A3B]'
              }`}
              style={{ width: `${goalPercent}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#556E63] tabular-nums pt-0.5">
            {goalRemaining === 0 ? (
              <span className="inline-flex items-center gap-1 text-[#15803D] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  মাশাআল্লাহ!{' '}
                  {khatam.goalMode === 'daily' ? 'আজকের' : 'সাপ্তাহিক'} গোল পূর্ণ হয়েছে
                </span>
              </span>
            ) : (
              <span>আরো {toBnDigits(goalRemaining)} আয়াত বাকি</span>
            )}

            <span className="inline-flex items-center gap-1.5 font-semibold text-[#9A5B13]">
              <Flame className="w-3.5 h-3.5 text-[#C99A3B]" />
              <span>
                ধারা: {toBnDigits(streakDays)} দিন · সপ্তাহে {toBnDigits(weeklyActiveDays)}/৭ দিন
              </span>
              {activeMilestone && onCelebrateMilestone && (
                <button
                  type="button"
                  onClick={() => onCelebrateMilestone(activeMilestone)}
                  title={`${toBnDigits(activeMilestone)} দিনের ধারা উদযাপন দেখুন`}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FCF6E6] hover:bg-[#F6E8C3] border border-[#E5CE91] text-[#7A5912] text-[10px] font-bold transition-colors cursor-pointer"
                >
                  <Sparkles className="w-2.5 h-2.5 text-[#C99A3B]" />
                  <span>{toBnDigits(activeMilestone)} দিন</span>
                </button>
              )}
            </span>
          </div>
        </div>

        {/* Goal Settings Drawer */}
        {editingGoal && (
          <div className="p-3 rounded-xl bg-[#F4F8F5] border border-[#CAD9D1] space-y-2.5">
            <p className="text-[11px] font-bold text-[#0B3D2E]">
              {khatam.goalMode === 'daily'
                ? 'প্রতিদিন কত আয়াত পড়ার লক্ষ্য?'
                : '৭ দিনে মোট কত আয়াত পড়ার লক্ষ্য?'}
            </p>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
              {(khatam.goalMode === 'daily' ? DAILY_GOAL_PRESETS : WEEKLY_GOAL_PRESETS).map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handlePresetGoalClick(preset)}
                    className={`min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer ${
                      activeGoalTarget === preset
                        ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
                        : 'bg-white text-[#17352A] border-[#CAD9D1] hover:bg-[#EAF2EE]'
                    }`}
                  >
                    {toBnDigits(preset)} আয়াত
                  </button>
                ),
              )}
            </div>
            <form onSubmit={handleCustomGoalSubmit} className="flex gap-2">
              <input
                type="number"
                min={1}
                max={6236}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                aria-label="কাস্টম আয়াত লক্ষ্য"
                className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-sm font-semibold text-[#11261E] tabular-nums"
              />
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-[#0B3D2E] text-white text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                সেভ করুন
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
