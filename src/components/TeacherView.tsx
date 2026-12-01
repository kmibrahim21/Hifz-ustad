import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cloud,
  Copy,
  Download,
  Loader2,
  MessageCircle,
  Minus,
  Pencil,
  Phone,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { ALL_JUZ } from '../data/quranMeta';
import { createBackupJson, parseBackupJson } from '../services/storageService';
import type { MadrasaSettings, PersonalKhatamState, SabakRecord, Student } from '../types/hifz';
import {
  buildDailyWhatsAppReport,
  buildWeeklyWhatsAppReport,
  buildWhatsAppShareUrl,
  formatBnDate,
  getLocalDateKey,
  getOffsetDateKey,
  SABAK_TYPE_LABELS,
  toBnDigits,
} from '../utils/bangla';
import type { AuthUserSummary, CloudSyncStatus } from './Header';
import { ProgressChart } from './ProgressChart';
import type { PracticePreset } from './StudentView';

type DashboardFilter = 'all' | 'gave_today' | 'missed_today' | 'weak' | 'needs_manzil';

interface TeacherViewProps {
  students: Student[];
  records: SabakRecord[];
  settings: MadrasaSettings;
  khatamState?: PersonalKhatamState;
  onAddStudent: (student: Omit<Student, 'id' | 'createdAt'>) => void;
  onUpdateStudent: (student: Student) => void;
  onDeleteStudent: (studentId: string) => void;
  onUpdateSettings: (settings: MadrasaSettings) => void;
  onClearAllData: () => void;
  onRestoreBackup: (backup: {
    students: Student[];
    records: SabakRecord[];
    settings?: MadrasaSettings;
    personalKhatam?: PersonalKhatamState;
  }) => void;
  onStartPractice: (preset: PracticePreset) => void;
  isFirebaseConfigured?: boolean;
  authUser?: AuthUserSummary | null;
  authLoading?: boolean;
  syncStatus?: CloudSyncStatus;
  lastSyncedAt?: string | null;
  onGoogleLogin?: () => void;
  onManualSync?: () => void;
  onRequireLogin?: (reason: string) => void;
}

export function TeacherView({
  students,
  records,
  settings,
  khatamState,
  onAddStudent,
  onUpdateStudent,
  onDeleteStudent,
  onUpdateSettings,
  onClearAllData,
  onRestoreBackup,
  onStartPractice,
  isFirebaseConfigured = false,
  authUser = null,
  authLoading = false,
  syncStatus = 'idle',
  lastSyncedAt = null,
  onGoogleLogin,
  onManualSync,
  onRequireLogin,
}: TeacherViewProps) {
  const needsLoginGuard = isFirebaseConfigured && !authUser;
  const requireLoginForPersonalization = (
    reason = 'আপনার নাম বা প্রতিষ্ঠানের নাম যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
  ) => {
    onRequireLogin?.(reason);
  };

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

  // Edit & Delete student state
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editJamaat, setEditJamaat] = useState('');
  const [editPara, setEditPara] = useState(1);
  const [editPhone, setEditPhone] = useState('');
  const [editError, setEditError] = useState('');
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null);

  // Data management (Clear Demo / Backup & Restore) state
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [dataNotice, setDataNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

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
    const alreadyExists = students.some(
      (s) => s.name.trim() === trimmedName && s.jamaat.trim() === trimmedJamaat,
    );
    if (alreadyExists) {
      setFormError('এই নামে ও জামাতে ছাত্র ইতিমধ্যে যুক্ত আছে।');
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

  const handleStartEditStudent = (student: Student) => {
    if (needsLoginGuard) {
      requireLoginForPersonalization('ছাত্রের তথ্য সম্পাদনা ও সংরক্ষণ করতে Google দিয়ে লগইন করুন।');
      return;
    }
    setConfirmDeleteStudentId(null);
    setEditingStudentId(student.id);
    setEditName(student.name);
    setEditJamaat(student.jamaat);
    setEditPara(student.currentPara);
    setEditPhone(student.guardianPhone ?? '');
    setEditError('');
  };

  const handleSaveEditStudent = (e: React.FormEvent, original: Student) => {
    e.preventDefault();
    const trimmedName = editName.trim();
    const trimmedJamaat = editJamaat.trim();
    if (!trimmedName) {
      setEditError('ছাত্রের নাম লিখুন।');
      return;
    }
    if (!trimmedJamaat) {
      setEditError('শ্রেণি বা জামাত লিখুন।');
      return;
    }
    const duplicate = students.some(
      (s) =>
        s.id !== original.id &&
        s.name.trim() === trimmedName &&
        s.jamaat.trim() === trimmedJamaat,
    );
    if (duplicate) {
      setEditError('এই নামে ও জামাতে আরেকজন ছাত্র ইতিমধ্যে আছে।');
      return;
    }
    onUpdateStudent({
      ...original,
      name: trimmedName,
      jamaat: trimmedJamaat,
      currentPara: editPara,
      guardianPhone: editPhone.trim() || undefined,
    });
    setEditingStudentId(null);
    setEditError('');
  };

  const handleConfirmDeleteStudent = (studentId: string) => {
    onDeleteStudent(studentId);
    setConfirmDeleteStudentId(null);
    if (editingStudentId === studentId) {
      setEditingStudentId(null);
    }
    if (selectedStudentId === studentId) {
      const next = students.find((s) => s.id !== studentId);
      setSelectedStudentId(next?.id ?? '');
    }
  };

  const handleExportBackup = () => {
    const json = createBackupJson({
      students,
      records,
      settings,
      personalKhatam: khatamState,
    });
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hifz-ustad-backup-${getLocalDateKey()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setDataNotice({
      type: 'success',
      text: 'সব তথ্য JSON ব্যাকআপ হিসেবে ডাউনলোড হয়েছে।',
    });
  };

  const handleRestoreFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      onRestoreBackup(parsed);
      setSelectedStudentId(parsed.students[0]?.id ?? '');
      setConfirmClearAll(false);
      setDataNotice({
        type: 'success',
        text: `সফলভাবে রিস্টোর হয়েছে (${toBnDigits(parsed.students.length)} জন ছাত্র, ${toBnDigits(parsed.records.length)}টি রেকর্ড)।`,
      });
    } catch {
      setDataNotice({
        type: 'error',
        text: 'ব্যাকআপ ফাইলটি পড়া যায়নি। সঠিক Hifz Ustad JSON ফাইল নির্বাচন করুন।',
      });
    }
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
    <div className="space-y-4 sm:space-y-5">
      {needsLoginGuard && (
        <div className="rounded-2xl border border-[#E7D8B1] bg-[#FCF9F0] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#0B3D2E]">
              মাদ্রাসা ড্যাশবোর্ড প্রিভিউ মোড
            </p>
            <p className="text-xs text-[#556E63] mt-0.5">
              প্রতিষ্ঠানের নাম, ছাত্র তালিকা ও সবক রেকর্ড সংরক্ষণ করতে Google দিয়ে লগইন করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              requireLoginForPersonalization(
                'মাদ্রাসার নাম ও ছাত্র তালিকা যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
              )
            }
            className="min-h-[40px] px-4 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold shrink-0 transition-all duration-200 cursor-pointer"
          >
            গুগল লগইন করুন
          </button>
        </div>
      )}

      {/* 4 Clickable Dashboard Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={() => setFilter(filter === 'gave_today' ? 'all' : 'gave_today')}
          className={`p-3.5 sm:p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer shadow-[0_2px_10px_rgba(11,61,46,0.04)] ${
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
          className={`p-3.5 sm:p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer shadow-[0_2px_10px_rgba(11,61,46,0.04)] ${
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
          className={`p-3.5 sm:p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer shadow-[0_2px_10px_rgba(11,61,46,0.04)] ${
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
          className={`p-3.5 sm:p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer shadow-[0_2px_10px_rgba(11,61,46,0.04)] ${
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

      {/* Main Split: Left Student List + Settings | Right Selected Student Details */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
        {/* Left Column on Desktop (contents on mobile so Settings sits below Student Details) */}
        <div className="contents lg:block lg:col-span-5 lg:space-y-4">
          <section className="order-1 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] overflow-hidden transition-all duration-200">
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
                onClick={() => {
                  if (needsLoginGuard) {
                    requireLoginForPersonalization(
                      'নতুন ছাত্র যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
                    );
                    return;
                  }
                  setShowAddForm((v) => !v);
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-all duration-200 cursor-pointer"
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
                <div className="p-6 text-center space-y-2.5">
                  <p className="text-sm text-[#556E63]">
                    {students.length === 0
                      ? 'এখনো কোনো ছাত্র যুক্ত করা হয়নি।'
                      : 'এই বিভাগে কোনো ছাত্র নেই।'}
                  </p>
                  {students.length === 0 && !showAddForm && (
                    <button
                      type="button"
                      onClick={() => {
                        if (needsLoginGuard) {
                          requireLoginForPersonalization(
                            'নতুন ছাত্র যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
                          );
                          return;
                        }
                        setShowAddForm(true);
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-all duration-200 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>প্রথম ছাত্র যুক্ত করুন</span>
                    </button>
                  )}
                </div>
              ) : (
                filteredSummaries.map((item) => {
                  const isSelected = selectedSummary?.student.id === item.student.id;
                  const isEditing = editingStudentId === item.student.id;
                  const isDeleting = confirmDeleteStudentId === item.student.id;

                  return (
                    <div
                      key={item.student.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-[#F1F7F4]' : 'hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <div className="px-4 py-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentId(item.student.id);
                            if (window.innerWidth < 1024) {
                              window.setTimeout(() => {
                                document
                                  .getElementById('teacher-student-detail')
                                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }, 40);
                            }
                          }}
                          className="min-w-0 flex-1 text-left cursor-pointer py-0.5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-base text-[#11261E] truncate">
                              {item.student.name}
                            </span>
                            <span className="text-xs text-[#556E63] shrink-0">
                              · পারা {toBnDigits(item.student.currentPara)}
                            </span>
                          </div>
                          <p className="text-xs text-[#556E63] mt-0.5 truncate">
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
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {item.latestScore !== null ? (
                            <span
                              className={`text-sm sm:text-base font-bold tabular-nums mr-1 ${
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
                            <span className="text-xs text-[#7A8F86] mr-1">নতুন</span>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              if (needsLoginGuard) {
                                requireLoginForPersonalization(
                                  'ছাত্রের তথ্য সম্পাদনা করতে Google দিয়ে লগইন করুন।',
                                );
                                return;
                              }
                              if (isEditing) setEditingStudentId(null);
                              else handleStartEditStudent(item.student);
                            }}
                            aria-label={`${item.student.name}-এর তথ্য সম্পাদনা`}
                            title="তথ্য সম্পাদনা"
                            className="w-9 h-9 rounded-lg text-[#476357] hover:text-[#0B3D2E] hover:bg-[#E4EFE9] flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (needsLoginGuard) {
                                requireLoginForPersonalization(
                                  'ছাত্রের তালিকা পরিবর্তন করতে Google দিয়ে লগইন করুন।',
                                );
                                return;
                              }
                              setEditingStudentId(null);
                              setConfirmDeleteStudentId(isDeleting ? null : item.student.id);
                            }}
                            aria-label={`${item.student.name}-কে মুছুন`}
                            title="ছাত্র মুছুন"
                            className="w-9 h-9 rounded-lg text-[#7A8F86] hover:text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>

                          <ChevronRight className="w-4 h-4 text-[#7A8F86] hidden sm:block" />
                        </div>
                      </div>

                      {/* Inline Delete Confirmation */}
                      {isDeleting && (
                        <div className="mx-4 mb-3 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#991B1B]">
                            &ldquo;{item.student.name}&rdquo; ও তার সব রেকর্ড মুছে ফেলবেন?
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleConfirmDeleteStudent(item.student.id)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                            >
                              হ্যাঁ, মুছুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStudentId(null)}
                              className="min-h-[36px] px-3 rounded-lg border border-[#D4E2DB] bg-white text-[#17352A] text-xs font-semibold cursor-pointer"
                            >
                              না
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Inline Edit Student Form */}
                      {isEditing && (
                        <form
                          onSubmit={(e) => handleSaveEditStudent(e, item.student)}
                          className="mx-4 mb-3 p-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] space-y-2.5"
                        >
                          <p className="text-xs font-bold text-[#0B3D2E]">ছাত্রের তথ্য সম্পাদনা</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] text-[#476357] mb-1">
                                ছাত্রের নাম *
                              </label>
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                className="w-full min-h-[40px] px-3 rounded-lg bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#476357] mb-1">
                                শ্রেণি / জামাত *
                              </label>
                              <input
                                type="text"
                                value={editJamaat}
                                onChange={(e) => setEditJamaat(e.target.value)}
                                className="w-full min-h-[40px] px-3 rounded-lg bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#476357] mb-1">
                                বর্তমান পারা
                              </label>
                              <select
                                value={editPara}
                                onChange={(e) => setEditPara(Number(e.target.value))}
                                className="w-full min-h-[40px] px-3 rounded-lg bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                              >
                                {ALL_JUZ.map((j) => (
                                  <option key={j.juz} value={j.juz}>
                                    পারা {toBnDigits(j.juz)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#476357] mb-1">
                                অভিভাবকের ফোন
                              </label>
                              <input
                                type="tel"
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                                placeholder="017XX-XXXXXX"
                                className="w-full min-h-[40px] px-3 rounded-lg bg-white border border-[#CAD9D1] text-sm focus:outline-none focus:border-[#0B3D2E]"
                              />
                            </div>
                          </div>

                          {editError && (
                            <p className="text-xs text-[#C62828] font-medium">{editError}</p>
                          )}

                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="submit"
                              className="flex-1 min-h-[40px] rounded-lg bg-[#0B3D2E] hover:bg-[#093024] text-white text-xs font-semibold cursor-pointer"
                            >
                              সংরক্ষণ করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStudentId(null);
                                setEditError('');
                              }}
                              className="min-h-[40px] px-4 rounded-lg border border-[#CAD9D1] bg-white text-[#476357] text-xs font-semibold cursor-pointer"
                            >
                              বাতিল
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Madrasa & Teacher Settings + Backup & Clear Data Card */}
          <section className="order-3 lg:order-none bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 space-y-3.5 transition-all duration-200">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#0B3D2E]">
                <Settings className="w-4 h-4 text-[#B88A2E]" />
                <h3 className="text-sm font-bold">মাদ্রাসা ও উস্তাদ সেটিংস</h3>
              </div>
              {needsLoginGuard && (
                <button
                  type="button"
                  onClick={() => requireLoginForPersonalization()}
                  className="text-[11px] font-semibold text-[#7A5912] hover:underline cursor-pointer"
                >
                  লগইন করে সম্পাদনা করুন
                </button>
              )}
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
                  readOnly={needsLoginGuard}
                  onClick={() => {
                    if (needsLoginGuard) requireLoginForPersonalization();
                  }}
                  onChange={(e) => {
                    if (needsLoginGuard) {
                      requireLoginForPersonalization();
                      return;
                    }
                    onUpdateSettings({ ...settings, madrasaName: e.target.value });
                  }}
                  placeholder={needsLoginGuard ? 'লগইন করে মাদ্রাসার নাম যুক্ত করুন' : 'মাদ্রাসার নাম লিখুন'}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm focus:outline-none ${
                    needsLoginGuard
                      ? 'bg-[#F4F8F5] border-[#DCE7E1] text-[#556E63] cursor-pointer'
                      : 'bg-[#F7FAF8] border-[#CAD9D1] focus:border-[#0B3D2E]'
                  }`}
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
                  readOnly={needsLoginGuard}
                  onClick={() => {
                    if (needsLoginGuard) requireLoginForPersonalization();
                  }}
                  onChange={(e) => {
                    if (needsLoginGuard) {
                      requireLoginForPersonalization();
                      return;
                    }
                    onUpdateSettings({ ...settings, teacherName: e.target.value });
                  }}
                  placeholder={needsLoginGuard ? 'লগইন করে উস্তাদের নাম যুক্ত করুন' : 'উস্তাদের নাম লিখুন'}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-sm focus:outline-none ${
                    needsLoginGuard
                      ? 'bg-[#F4F8F5] border-[#DCE7E1] text-[#556E63] cursor-pointer'
                      : 'bg-[#F7FAF8] border-[#CAD9D1] focus:border-[#0B3D2E]'
                  }`}
                />
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.includeAppSignature !== false}
                  onChange={(e) => {
                    if (needsLoginGuard) {
                      requireLoginForPersonalization();
                      return;
                    }
                    onUpdateSettings({
                      ...settings,
                      includeAppSignature: e.target.checked,
                    });
                  }}
                  className="w-4 h-4 rounded border-[#CAD9D1] accent-[#0B3D2E] cursor-pointer"
                />
                <span className="text-xs text-[#476357]">রিপোর্টে অ্যাপের লিংক যুক্ত রাখুন</span>
              </label>
            </div>

            {/* Optional Cloud Sync inside Madrasa & Teacher Settings */}
            {isFirebaseConfigured && (
              <div className="pt-3.5 border-t border-[#E8F0EC] space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B3D2E]">
                  <Cloud className="w-3.5 h-3.5 text-[#B88A2E]" />
                  <span>ক্লাউড সিঙ্ক (Google অ্যাকাউন্ট)</span>
                </div>

                {!authUser ? (
                  <div className="p-3 rounded-xl bg-[#F7FAF8] border border-[#DDE7E2] space-y-2.5">
                    <p className="text-xs text-[#476357] leading-relaxed">
                      আপনার সবক ও ছাত্র তালিকা ক্লাউডে নিরাপদ রাখতে এবং অন্য ফোনে পেতে Google দিয়ে লগইন করুন।
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (onRequireLogin) {
                          requireLoginForPersonalization(
                            'আপনার মাদ্রাসা ও ছাত্র তালিকা ক্লাউডে সংরক্ষণ করতে Google দিয়ে লগইন করুন।',
                          );
                        } else {
                          onGoogleLogin?.();
                        }
                      }}
                      disabled={authLoading}
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-all duration-200"
                    >
                      {authLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8C56E]" />
                      ) : (
                        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                          <path
                            fill="#EA4335"
                            d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.08H12z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 22c2.7 0 4.96-.9 6.62-2.42l-3.3-2.56c-.91.61-2.08.98-3.32.98-2.55 0-4.71-1.72-5.48-4.04H3.1v2.64A9.99 9.99 0 0 0 12 22z"
                          />
                          <path
                            fill="#4A90E2"
                            d="M6.52 13.96A5.98 5.98 0 0 1 6.2 12c0-.68.12-1.34.32-1.96V7.4H3.1A9.99 9.99 0 0 0 2 12c0 1.61.39 3.13 1.1 4.6l3.42-2.64z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M12 6c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.95 2.99 14.7 2 12 2A9.99 9.99 0 0 0 3.1 7.4l3.42 2.64C7.29 7.72 9.45 6 12 6z"
                          />
                        </svg>
                      )}
                      <span>Google দিয়ে লগইন করুন</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-[#F4F8F5] border border-[#D4E2DB] space-y-2">
                    <p className="text-xs font-semibold text-[#0B3D2E] break-all">
                      ক্লাউড সিঙ্ক চালু আছে ({authUser.email || authUser.displayName || 'লগইনকৃত'})
                    </p>
                    <p className="text-[11px] text-[#556E63]">
                      সর্বশেষ সিঙ্ক:{' '}
                      {syncStatus === 'syncing'
                        ? 'সিঙ্ক হচ্ছে...'
                        : lastSyncedAt
                          ? new Date(lastSyncedAt).toLocaleString('bn-BD', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'সম্পন্ন'}
                    </p>
                    <button
                      type="button"
                      onClick={onManualSync}
                      disabled={syncStatus === 'syncing'}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#BFD0C7] bg-white hover:bg-[#EDF4F0] disabled:opacity-60 text-[#0B3D2E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      {syncStatus === 'syncing' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>এখনই সিঙ্ক করুন</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Backup & Restore + Clear Demo Data */}
            <div className="pt-3.5 border-t border-[#E8F0EC] space-y-2.5">
              <p className="text-xs font-bold text-[#0B3D2E]">তথ্য ব্যাকআপ ও রিসেট</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-[#BFD0C7] bg-[#F4F8F5] hover:bg-[#E7F0EB] text-[#0B3D2E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>ব্যাকআপ নিন (JSON)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (needsLoginGuard) {
                      requireLoginForPersonalization(
                        'ব্যাকআপ রিস্টোর করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
                      );
                      return;
                    }
                    restoreInputRef.current?.click();
                  }}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-[#BFD0C7] bg-white hover:bg-[#F4F8F5] text-[#0B3D2E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>ব্যাকআপ রিস্টোর করুন</span>
                </button>
                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleRestoreFileChange}
                  className="hidden"
                />
              </div>

              {!confirmClearAll ? (
                <button
                  type="button"
                  onClick={() => {
                    if (needsLoginGuard) {
                      requireLoginForPersonalization(
                        'ডেটা রিসেট করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
                      );
                      return;
                    }
                    setConfirmClearAll(true);
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>ডেমো ডেটা মুছুন / নতুন করে শুরু করুন</span>
                </button>
              ) : (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] space-y-2">
                  <p className="text-xs font-semibold text-[#991B1B]">
                    সব ছাত্র ও সবক রেকর্ড স্থায়ীভাবে মুছে নতুন করে শুরু করবেন?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllData();
                        setSelectedStudentId('');
                        setConfirmClearAll(false);
                        setDataNotice({
                          type: 'success',
                          text: 'সব ছাত্র ও সবক রেকর্ড মুছে ফেলা হয়েছে। এখন নতুন করে শুরু করতে পারেন।',
                        });
                      }}
                      className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                    >
                      হ্যাঁ, সব মুছুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="min-h-[38px] px-3 rounded-lg border border-[#D4E2DB] bg-white text-[#17352A] text-xs font-semibold cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                </div>
              )}

              {dataNotice && (
                <p
                  className={`text-xs font-medium px-3 py-2 rounded-xl border ${
                    dataNotice.type === 'success'
                      ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                  }`}
                >
                  {dataNotice.text}
                </p>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Selected Student Deep View */}
        <div id="teacher-student-detail" className="order-2 lg:order-none lg:col-span-7 space-y-4 scroll-mt-16">
          {selectedSummary ? (
            <>
              {/* Student Profile + Completed Paras Counter */}
              <section className="bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 transition-all duration-200">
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
                  <div className="flex items-center gap-2 bg-[#F7FAF8] border border-[#DDE7E2] rounded-xl px-3 py-2 w-full sm:w-auto justify-between sm:justify-start">
                    <span className="text-xs font-medium text-[#476357]">মোট সম্পন্ন পারা:</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="সম্পন্ন পারা কমান"
                        onClick={() => {
                          if (needsLoginGuard) {
                            requireLoginForPersonalization(
                              'ছাত্রের পারা আপডেট করতে Google দিয়ে লগইন করুন।',
                            );
                            return;
                          }
                          onUpdateStudent({
                            ...selectedSummary.student,
                            completedParas: Math.max(0, selectedSummary.student.completedParas - 1),
                          });
                        }}
                        className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg bg-white border border-[#CAD9D1] flex items-center justify-center text-[#0B3D2E] hover:bg-[#EDF4F0] cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="text-base font-bold text-[#0B3D2E] min-w-[44px] text-center tabular-nums">
                        {toBnDigits(selectedSummary.student.completedParas)}/৩০
                      </span>
                      <button
                        type="button"
                        aria-label="সম্পন্ন পারা বাড়ান"
                        onClick={() => {
                          if (needsLoginGuard) {
                            requireLoginForPersonalization(
                              'ছাত্রের পারা আপডেট করতে Google দিয়ে লগইন করুন।',
                            );
                            return;
                          }
                          onUpdateStudent({
                            ...selectedSummary.student,
                            completedParas: Math.min(30, selectedSummary.student.completedParas + 1),
                          });
                        }}
                        className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg bg-white border border-[#CAD9D1] flex items-center justify-center text-[#0B3D2E] hover:bg-[#EDF4F0] cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 30-Para Visual Hifz Progress Map */}
                <div className="mt-5 pt-4 border-t border-[#EEF3F0]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <h3 className="text-xs sm:text-sm font-bold text-[#0B3D2E]">
                      ৩০ পারা হিফজ মানচিত্র
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#4C665B]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#0B3D2E]" aria-hidden="true" />
                        <span>সম্পন্ন ({toBnDigits(selectedSummary.student.completedParas)})</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-xs bg-[#FCF6E6] border-2 border-[#C99A3B]"
                          aria-hidden="true"
                        />
                        <span>বর্তমান ({toBnDigits(selectedSummary.student.currentPara)})</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-xs bg-[#F7FAF8] border border-[#CAD9D1]"
                          aria-hidden="true"
                        />
                        <span>বাকি</span>
                      </span>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-10 gap-1.5"
                    role="list"
                    aria-label="৩০ পারা হিফজ অগ্রগতি মানচিত্র"
                  >
                    {ALL_JUZ.map((juzMeta) => {
                      const para = juzMeta.juz;
                      const isCompleted = para <= selectedSummary.student.completedParas;
                      const isCurrent = para === selectedSummary.student.currentPara;
                      const statusLabel =
                        isCompleted && isCurrent
                          ? 'সম্পন্ন ও বর্তমান'
                          : isCompleted
                            ? 'সম্পন্ন'
                            : isCurrent
                              ? 'বর্তমান'
                              : 'বাকি';

                      return (
                        <div
                          key={para}
                          role="listitem"
                          title={`পারা ${toBnDigits(para)} (${juzMeta.nameBn}) — ${statusLabel}`}
                          className={`min-h-[36px] rounded-lg px-1 flex items-center justify-center text-xs font-semibold tabular-nums select-none transition-colors ${
                            isCompleted && isCurrent
                              ? 'bg-[#0B3D2E] text-white border-2 border-[#C99A3B] ring-2 ring-[#C99A3B]/25'
                              : isCompleted
                                ? 'bg-[#0B3D2E] text-white border border-[#0B3D2E]'
                                : isCurrent
                                  ? 'bg-[#FCF6E6] text-[#7A5912] border-2 border-[#C99A3B] font-bold'
                                  : 'bg-[#F7FAF8] text-[#556E63] border border-[#DDE7E2]'
                          }`}
                        >
                          {toBnDigits(para)}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 7-Day Progress Chart */}
                <div className="mt-5 pt-4 border-t border-[#EEF3F0]">
                  <ProgressChart records={selectedSummary.studentRecs} />
                </div>
              </section>

              {/* WhatsApp Guardian Report Card */}
              <section className="bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 space-y-3 transition-all duration-200">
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleCopyText(reportText, `report-${selectedSummary.student.id}`)}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {copiedId === `report-${selectedSummary.student.id}` ? (
                      <>
                        <Check className="w-4 h-4 text-[#E8C56E]" />
                        <span>কপি হয়েছে!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>কপি করুন</span>
                      </>
                    )}
                  </button>

                  <a
                    href={buildWhatsAppShareUrl(
                      reportText,
                      selectedSummary.student.guardianPhone,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>হোয়াটসঅ্যাপে পাঠান</span>
                  </a>
                </div>
              </section>

              {/* Weak Ayahs List */}
              <section className="bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 transition-all duration-200">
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
              <section className="bg-white rounded-2xl border border-[#E2ECE7] shadow-[0_2px_10px_rgba(11,61,46,0.04)] p-4 sm:p-6 transition-all duration-200">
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
