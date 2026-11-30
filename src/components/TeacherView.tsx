import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Minus,
  Phone,
  Play,
  Plus,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import { ALL_JUZ } from '../data/quranMeta';
import type { MadrasaSettings, SabakRecord, Student } from '../types/hifz';
import {
  buildDailyWhatsAppReport,
  buildWeeklyWhatsAppReport,
  formatBnDate,
  getLocalDateKey,
  getOffsetDateKey,
  SABAK_TYPE_LABELS,
  toBnDigits,
} from '../utils/bangla';
import { ProgressChart } from './ProgressChart';
import type { PracticePreset } from './StudentView';

type DashboardFilter = 'all' | 'gave_today' | 'missed_today' | 'weak' | 'needs_manzil';

interface TeacherViewProps {
  students: Student[];
  records: SabakRecord[];
  settings: MadrasaSettings;
  onAddStudent: (student: Omit<Student, 'id' | 'createdAt'>) => void;
  onUpdateStudent: (student: Student) => void;
  onUpdateSettings: (settings: MadrasaSettings) => void;
  onStartPractice: (preset: PracticePreset) => void;
}

export function TeacherView({
  students,
  records,
  settings,
  onAddStudent,
  onUpdateStudent,
  onUpdateSettings,
  onStartPractice,
}: TeacherViewProps) {
  const [filter, setFilter] = useState<DashboardFilter>('all');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id ?? '');
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [reportMode, setReportMode] = useState<'daily' | 'weekly'>('daily');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add student form state
  const [newName, setNewName] = useState('');
  const [newJamaat, setNewJamaat] = useState('হিফজ ক');
  const [newPara, setNewPara] = useState(30);
  const [newCompletedParas, setNewCompletedParas] = useState(0);
  const [newPhone, setNewPhone] = useState('');
  const [formError, setFormError] = useState('');

  const todayKey = getLocalDateKey();
  const recentManzilWindow = useMemo(
    () => new Set([getOffsetDateKey(0), getOffsetDateKey(1), getOffsetDateKey(2)]),
    [],
  );

  // Compute live status for every student
  const studentSummaries = useMemo(() => {
    return students.map((student) => {
      const studentRecs = records.filter((r) => r.studentId === student.id);
      const todayRecs = studentRecs.filter((r) => r.date === todayKey);
      const latestRec = studentRecs[0];
      const latestScore = latestRec ? latestRec.score : null;
      const gaveToday = todayRecs.length > 0;
      const isWeak =
        todayRecs.some((r) => r.score < 70) ||
        (latestScore !== null && latestScore < 70);
      const hasRecentManzil = studentRecs.some(
        (r) => r.sabakType === 'manzil' && recentManzilWindow.has(r.date),
      );
      const needsManzil = !hasRecentManzil;

      return {
        student,
        studentRecs,
        todayRecs,
        latestRec,
        latestScore,
        gaveToday,
        isWeak,
        needsManzil,
      };
    });
  }, [students, records, todayKey, recentManzilWindow]);

  const counts = useMemo(() => {
    let gaveToday = 0;
    let missedToday = 0;
    let weak = 0;
    let needsManzil = 0;
    for (const s of studentSummaries) {
      if (s.gaveToday) gaveToday++;
      else missedToday++;
      if (s.isWeak) weak++;
      if (s.needsManzil) needsManzil++;
    }
    return { gaveToday, missedToday, weak, needsManzil };
  }, [studentSummaries]);

  const filteredSummaries = useMemo(() => {
    switch (filter) {
      case 'gave_today':
        return studentSummaries.filter((s) => s.gaveToday);
      case 'missed_today':
        return studentSummaries.filter((s) => !s.gaveToday);
      case 'weak':
        return studentSummaries.filter((s) => s.isWeak);
      case 'needs_manzil':
        return studentSummaries.filter((s) => s.needsManzil);
      default:
        return studentSummaries;
    }
  }, [studentSummaries, filter]);

  const selectedSummary = useMemo(
    () =>
      studentSummaries.find((s) => s.student.id === selectedStudentId) ??
      studentSummaries[0] ??
      null,
    [studentSummaries, selectedStudentId],
  );

  // Extract weak ayahs for the selected student
  const weakAyahItems = useMemo(() => {
    if (!selectedSummary) return [];
    const items: Array<{
      key: string;
      surahId: number;
      surahNameBn: string;
      ayahNumber: number;
      score: number;
      date: string;
    }> = [];
    const seen = new Set<string>();

    for (const rec of selectedSummary.studentRecs) {
      for (const ayahNum of rec.weakAyahs) {
        const key = `${rec.surahId}-${ayahNum}`;
        if (!seen.has(key)) {
          seen.add(key);
          items.push({
            key,
            surahId: rec.surahId,
            surahNameBn: rec.surahNameBn,
            ayahNumber: ayahNum,
            score: rec.score,
            date: rec.date,
          });
        }
      }
    }
    return items.slice(0, 8);
  }, [selectedSummary]);

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      // Fallback textarea copy for older Android WebViews
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    }
  };

  const handleCreateStudent = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const trimmedJamaat = newJamaat.trim();
    if (!trimmedName) {
      setFormError('ছাত্রের নাম লিখুন।');
      return;
    }
    if (!trimmedJamaat) {
      setFormError('শ্রেণি বা জামাত লিখুন।');
      return;
    }
    onAddStudent({
      name: trimmedName,
      jamaat: trimmedJamaat,
      currentPara: newPara,
      completedParas: Math.max(0, Math.min(30, newCompletedParas)),
      guardianPhone: newPhone.trim() || undefined,
    });
    setNewName('');
    setNewPhone('');
    setNewCompletedParas(0);
    setFormError('');
    setShowAddForm(false);
  };

  const reportText = useMemo(() => {
    if (!selectedSummary) return '';
    if (reportMode === 'daily') {
      const todayOrLatest = selectedSummary.todayRecs[0] ?? selectedSummary.latestRec;
      return buildDailyWhatsAppReport(selectedSummary.student, todayOrLatest, settings);
    }
    return buildWeeklyWhatsAppReport(
      selectedSummary.student,
      selectedSummary.studentRecs,
      settings,
    );
  }, [selectedSummary, reportMode, settings]);

  return (
    <div className="space-y-5">
      {/* 4 Clickable Dashboard Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setFilter(filter === 'gave_today' ? 'all' : 'gave_today')}
          className={`p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            filter === 'gave_today'
              ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
              : 'bg-white text-[#11261E] border-[#DDE7E2] hover:bg-[#F4F8F5]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                filter === 'gave_today' ? 'text-[#E8D7A8]' : 'text-[#476357]'
              }`}
            >
              আজ সবক দিয়েছে
            </span>
            <CheckCircle2
              className={`w-4 h-4 ${
                filter === 'gave_today' ? 'text-[#E8C56E]' : 'text-[#15803D]'
              }`}
            />
          </div>
          <p className="text-2xl sm:text-3xl font-bold mt-2 tabular-nums">
            {toBnDigits(counts.gaveToday)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter(filter === 'missed_today' ? 'all' : 'missed_today')}
          className={`p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            filter === 'missed_today'
              ? 'bg-[#7A5912] text-white border-[#7A5912]'
              : 'bg-white text-[#11261E] border-[#DDE7E2] hover:bg-[#FCF9F0]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                filter === 'missed_today' ? 'text-[#FDE68A]' : 'text-[#7A5912]'
              }`}
            >
              আজ বাকি আছে
            </span>
            <Clock
              className={`w-4 h-4 ${
                filter === 'missed_today' ? 'text-[#FDE68A]' : 'text-[#B88A2E]'
              }`}
            />
          </div>
          <p className="text-2xl sm:text-3xl font-bold mt-2 tabular-nums">
            {toBnDigits(counts.missedToday)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter(filter === 'weak' ? 'all' : 'weak')}
          className={`p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            filter === 'weak'
              ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
              : 'bg-white text-[#11261E] border-[#FECACA] hover:bg-[#FEF2F2]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                filter === 'weak' ? 'text-red-100' : 'text-[#B91C1C]'
              }`}
            >
              দুর্বল (৭০-এর নিচে)
            </span>
            <AlertTriangle
              className={`w-4 h-4 ${filter === 'weak' ? 'text-red-100' : 'text-[#DC2626]'}`}
            />
          </div>
          <p
            className={`text-2xl sm:text-3xl font-bold mt-2 tabular-nums ${
              filter === 'weak' ? 'text-white' : 'text-[#C62828]'
            }`}
          >
            {toBnDigits(counts.weak)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter(filter === 'needs_manzil' ? 'all' : 'needs_manzil')}
          className={`p-4 rounded-2xl border text-left transition-colors cursor-pointer ${
            filter === 'needs_manzil'
              ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
              : 'bg-white text-[#11261E] border-[#DDE7E2] hover:bg-[#F4F8F5]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                filter === 'needs_manzil' ? 'text-[#E8D7A8]' : 'text-[#476357]'
              }`}
            >
              মানযিল প্রয়োজন
            </span>
            <BookMarked
              className={`w-4 h-4 ${
                filter === 'needs_manzil' ? 'text-[#E8C56E]' : 'text-[#0B3D2E]'
              }`}
            />
          </div>
          <p className="text-2xl sm:text-3xl font-bold mt-2 tabular-nums">
            {toBnDigits(counts.needsManzil)}
          </p>
        </button>
      </div>

      {/* Main Split: Left Student List + Add Form | Right Selected Student Details + Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Roster & Add Student */}
        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white rounded-2xl border border-[#DDE7E2] overflow-hidden">
            <div className="p-4 border-b border-[#EEF3F0] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0B3D2E]">
                  ছাত্র তালিকা ({toBnDigits(filteredSummaries.length)})
                </h2>
                {filter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="text-xs font-medium text-[#B88A2E] hover:underline mt-0.5 cursor-pointer"
                  >
                    সব ছাত্র দেখুন
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {showAddForm ? <X className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                <span>{showAddForm ? 'বন্ধ করুন' : 'নতুন ছাত্র'}</span>
              </button>
            </div>

            {/* Add Student Collapsible Form */}
            {showAddForm && (
              <form
                onSubmit={handleCreateStudent}
                className="p-4 bg-[#F7FAF8] border-b border-[#DDE7E2] space-y-3"
              >
                <p className="text-xs font-bold text-[#0B3D2E]">নতুন ছাত্র যুক্ত করুন</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="st-name" className="block text-xs text-[#476357] mb-1">
                      ছাত্রের নাম *
                    </label>
                    <input
                      id="st-name"
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="যেমন: ওমর ফারুক"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                    />
                  </div>

                  <div>
                    <label htmlFor="st-jamaat" className="block text-xs text-[#476357] mb-1">
                      শ্রেণি / জামাত *
                    </label>
                    <input
                      id="st-jamaat"
                      type="text"
                      value={newJamaat}
                      onChange={(e) => setNewJamaat(e.target.value)}
                      placeholder="যেমন: হিফজ ক"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                    />
                  </div>

                  <div>
                    <label htmlFor="st-para" className="block text-xs text-[#476357] mb-1">
                      বর্তমান পারা
                    </label>
                    <select
                      id="st-para"
                      value={newPara}
                      onChange={(e) => setNewPara(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                    >
                      {ALL_JUZ.map((j) => (
                        <option key={j.juz} value={j.juz}>
                          পারা {toBnDigits(j.juz)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="st-phone" className="block text-xs text-[#476357] mb-1">
                      অভিভাবকের ফোন (ঐচ্ছিক)
                    </label>
                    <input
                      id="st-phone"
                      type="tel"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="017XX-XXXXXX"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                    />
                  </div>
                </div>

                {formError && <p className="text-xs text-[#C62828] font-medium">{formError}</p>}

                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-sm font-semibold cursor-pointer"
                >
                  ছাত্র সংরক্ষণ করুন
                </button>
              </form>
            )}

            {/* Student Rows */}
            <div className="divide-y divide-[#EEF3F0]">
              {filteredSummaries.length === 0 ? (
                <p className="p-6 text-center text-sm text-[#556E63]">
                  এই বিভাগে কোনো ছাত্র নেই।
                </p>
              ) : (
                filteredSummaries.map((item) => {
                  const isSelected = selectedSummary?.student.id === item.student.id;
                  return (
                    <button
                      key={item.student.id}
                      type="button"
                      onClick={() => setSelectedStudentId(item.student.id)}
                      className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#F1F7F4]' : 'hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-base text-[#11261E] truncate">
                            {item.student.name}
                          </span>
                          <span className="text-xs text-[#556E63]">
                            · পারা {toBnDigits(item.student.currentPara)}
                          </span>
                        </div>
                        <p className="text-xs text-[#556E63] mt-0.5">
                          {item.student.jamaat}
                          {' · '}
                          <span
                            className={
                              item.isWeak
                                ? 'text-[#C62828] font-semibold'
                                : item.gaveToday
                                  ? 'text-[#15803D] font-medium'
                                  : 'text-[#B88A2E] font-medium'
                            }
                          >
                            {item.isWeak
                              ? 'দুর্বল (<৭০)'
                              : item.gaveToday
                                ? 'আজ সবক দিয়েছে'
                                : 'আজ বাকি'}
                          </span>
                          {item.needsManzil && (
                            <span className="text-[#7A5912]"> · মানযিল বাকি</span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {item.latestScore !== null ? (
                          <span
                            className={`text-base font-bold tabular-nums ${
                              item.latestScore < 70
                                ? 'text-[#C62828]'
                                : item.latestScore >= 85
                                  ? 'text-[#15803D]'
                                  : 'text-[#B88A2E]'
                            }`}
                          >
                            {toBnDigits(item.latestScore)}/১০০
                          </span>
                        ) : (
                          <span className="text-xs text-[#7A8F86]">নতুন</span>
                        )}
                        <ChevronRight className="w-4 h-4 text-[#7A8F86]" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Madrasa & Teacher Settings Card */}
          <section className="bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-[#0B3D2E]">
              <Settings className="w-4 h-4 text-[#B88A2E]" />
              <h3 className="text-sm font-bold">মাদ্রাসা ও উস্তাদ সেটিংস</h3>
            </div>
            <p className="text-xs text-[#556E63]">
              এখানে দেওয়া নাম অভিভাবকের হোয়াটসঅ্যাপ রিপোর্টে স্বয়ংক্রিয়ভাবে যুক্ত হবে।
            </p>
            <div className="space-y-3">
              <div>
                <label htmlFor="set-madrasa" className="block text-xs font-medium text-[#476357] mb-1">
                  মাদ্রাসার নাম
                </label>
                <input
                  id="set-madrasa"
                  type="text"
                  value={settings.madrasaName}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, madrasaName: e.target.value })
                  }
                  placeholder="মাদ্রাসার নাম লিখুন"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                />
              </div>

              <div>
                <label htmlFor="set-teacher" className="block text-xs font-medium text-[#476357] mb-1">
                  উস্তাদের নাম
                </label>
                <input
                  id="set-teacher"
                  type="text"
                  value={settings.teacherName}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, teacherName: e.target.value })
                  }
                  placeholder="উস্তাদের নাম লিখুন"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right Column: Selected Student Deep View */}
        <div className="lg:col-span-7 space-y-4">
          {selectedSummary ? (
            <>
              {/* Student Profile + Completed Paras Counter */}
              <section className="bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-[#0B3D2E]">
                      {selectedSummary.student.name}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#4C665B] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{selectedSummary.student.jamaat}</span>
                      <span>·</span>
                      <span>বর্তমান পারা {toBnDigits(selectedSummary.student.currentPara)}</span>
                      {selectedSummary.student.guardianPhone && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Phone className="w-3.5 h-3.5" />
                            {selectedSummary.student.guardianPhone}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {/* Completed Paras Stepper */}
                  <div className="flex items-center gap-2 bg-[#F7FAF8] border border-[#DDE7E2] rounded-xl px-3 py-2">
                    <span className="text-xs font-medium text-[#476357]">মোট সম্পন্ন পারা:</span>
                    <button
                      type="button"
                      aria-label="সম্পন্ন পারা কমান"
                      onClick={() =>
                        onUpdateStudent({
                          ...selectedSummary.student,
                          completedParas: Math.max(0, selectedSummary.student.completedParas - 1),
                        })
                      }
                      className="w-8 h-8 rounded-lg bg-white border border-[#CAD9D1] flex items-center justify-center text-[#0B3D2E] hover:bg-[#EDF4F0] cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-base font-bold text-[#0B3D2E] min-w-[44px] text-center tabular-nums">
                      {toBnDigits(selectedSummary.student.completedParas)}/৩০
                    </span>
                    <button
                      type="button"
                      aria-label="সম্পন্ন পারা বাড়ান"
                      onClick={() =>
                        onUpdateStudent({
                          ...selectedSummary.student,
                          completedParas: Math.min(30, selectedSummary.student.completedParas + 1),
                        })
                      }
                      className="w-8 h-8 rounded-lg bg-white border border-[#CAD9D1] flex items-center justify-center text-[#0B3D2E] hover:bg-[#EDF4F0] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* 7-Day Progress Chart */}
                <div className="mt-5 pt-4 border-t border-[#EEF3F0]">
                  <ProgressChart records={selectedSummary.studentRecs} />
                </div>
              </section>

              {/* WhatsApp Guardian Report Card */}
              <section className="bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-[#0B3D2E]">
                    অভিভাবকের রিপোর্ট (হোয়াটসঅ্যাপ)
                  </h3>
                  <div className="flex items-center p-0.5 bg-[#EFF5F1] rounded-lg border border-[#D8E5DE]">
                    <button
                      type="button"
                      onClick={() => setReportMode('daily')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        reportMode === 'daily'
                          ? 'bg-white text-[#0B3D2E] shadow-2xs'
                          : 'text-[#556E63]'
                      }`}
                    >
                      আজকের রিপোর্ট
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportMode('weekly')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                        reportMode === 'weekly'
                          ? 'bg-white text-[#0B3D2E] shadow-2xs'
                          : 'text-[#556E63]'
                      }`}
                    >
                      সাপ্তাহিক রিপোর্ট
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F4F8F5] border border-[#DDE7E2] text-sm text-[#17352A] whitespace-pre-line leading-relaxed">
                  {reportText}
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyText(reportText, `report-${selectedSummary.student.id}`)}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {copiedId === `report-${selectedSummary.student.id}` ? (
                    <>
                      <Check className="w-4 h-4 text-[#E8C56E]" />
                      <span>হোয়াটসঅ্যাপের জন্য কপি হয়েছে!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>হোয়াটসঅ্যাপের জন্য কপি করুন</span>
                    </>
                  )}
                </button>
              </section>

              {/* Weak Ayahs List */}
              <section className="bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-5">
                <h3 className="text-sm sm:text-base font-bold text-[#0B3D2E] mb-3">
                  দুর্বল আয়াতসমূহ (আবার দোহরানো প্রয়োজন)
                </h3>
                {weakAyahItems.length === 0 ? (
                  <p className="text-sm text-[#556E63]">
                    মাশাআল্লাহ! এই ছাত্রের কোনো দুর্বল আয়াত চিহ্নিত হয়নি।
                  </p>
                ) : (
                  <div className="divide-y divide-[#EEF3F0]">
                    {weakAyahItems.map((item) => (
                      <div
                        key={item.key}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#11261E]">
                            {item.surahNameBn} — আয়াত {toBnDigits(item.ayahNumber)}
                          </p>
                          <p className="text-xs text-[#556E63]">
                            {formatBnDate(item.date)} · নম্বর {toBnDigits(item.score)}/১০০
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onStartPractice({
                              studentId: selectedSummary.student.id,
                              surahId: item.surahId,
                              ayahFrom: item.ayahNumber,
                              ayahTo: item.ayahNumber,
                              sabakType: 'sabqi',
                            })
                          }
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#FCF6E6] hover:bg-[#F7ECCD] border border-[#E8D5A3] text-[#7A5912] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>অনুশীলন করাও</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Full Sabak History List */}
              <section className="bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm sm:text-base font-bold text-[#0B3D2E]">
                    সম্পূর্ণ সবক ইতিহাস
                  </h3>
                  <span className="text-xs text-[#556E63] tabular-nums">
                    মোট {toBnDigits(selectedSummary.studentRecs.length)}টি
                  </span>
                </div>

                {selectedSummary.studentRecs.length === 0 ? (
                  <p className="text-sm text-[#556E63]">এখনো কোনো সবক জমা দেওয়া হয়নি।</p>
                ) : (
                  <div className="divide-y divide-[#EEF3F0]">
                    {selectedSummary.studentRecs.map((rec) => (
                      <div
                        key={rec.id}
                        className="py-3 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#11261E] truncate">
                            {rec.surahNameBn} ({toBnDigits(rec.ayahFrom)}–{toBnDigits(rec.ayahTo)}{' '}
                            আয়াত)
                          </p>
                          <p className="text-xs text-[#556E63] mt-0.5">
                            {formatBnDate(rec.date)} · {SABAK_TYPE_LABELS[rec.sabakType].label} ·
                            পারা {toBnDigits(rec.para)} · ভুল {toBnDigits(rec.mistakesCount)}টি
                          </p>
                        </div>
                        <span
                          className={`text-base font-bold tabular-nums shrink-0 ${
                            rec.score < 70
                              ? 'text-[#C62828]'
                              : rec.score >= 85
                                ? 'text-[#15803D]'
                                : 'text-[#B88A2E]'
                          }`}
                        >
                          {toBnDigits(rec.score)}/১০০
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <div className="bg-white rounded-2xl border border-[#DDE7E2] p-8 text-center text-sm text-[#556E63]">
              বিস্তারিত দেখতে বাম তালিকা থেকে একজন ছাত্র নির্বাচন করুন।
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
