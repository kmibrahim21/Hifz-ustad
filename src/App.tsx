import { useCallback, useState } from 'react';
import { Header, MobileBottomNav, type AppTab } from './components/Header';
import { HelpGuide } from './components/HelpGuide';
import { StudentView, type PracticePreset } from './components/StudentView';
import { TeacherView } from './components/TeacherView';
import {
  getJuzForSurahAyah,
  getQuranCumulativeAyahIndex,
  getSurahMeta,
} from './data/quranMeta';
import {
  clearAllMadrasaData,
  loadActiveStudentId,
  loadPersonalKhatam,
  loadSabakRecords,
  loadSavedAppTab,
  loadSettings,
  loadStudents,
  saveActiveStudentId,
  saveAppTab,
  savePersonalKhatam,
  saveSabakRecords,
  saveSettings,
  saveStudents,
} from './services/storageService';
import type {
  KhatamGoalMode,
  KhatamSessionLog,
  MadrasaSettings,
  PersonalKhatamState,
  SabakRecord,
  Student,
} from './types/hifz';
import { getLocalDateKey } from './utils/bangla';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => loadSavedAppTab());
  const [students, setStudents] = useState<Student[]>(() => loadStudents());
  const [records, setRecords] = useState<SabakRecord[]>(() => loadSabakRecords());
  const [settings, setSettings] = useState<MadrasaSettings>(() => loadSettings());
  const [activeStudentId, setActiveStudentId] = useState<string>(() =>
    loadActiveStudentId(students),
  );
  const [practicePreset, setPracticePreset] = useState<PracticePreset | null>(null);
  const [khatamState, setKhatamState] = useState<PersonalKhatamState>(() =>
    loadPersonalKhatam(),
  );

  const handleTabChange = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    saveAppTab(tab);
  }, []);

  const handleSelectStudent = useCallback((id: string) => {
    setActiveStudentId(id);
    saveActiveStudentId(id);
  }, []);

  const handleSaveRecord = useCallback((record: SabakRecord) => {
    setRecords((prev) => {
      const next = [record, ...prev];
      saveSabakRecords(next);
      return next;
    });
  }, []);

  const handleAddStudent = useCallback((data: Omit<Student, 'id' | 'createdAt'>) => {
    const trimmedName = data.name.trim();
    const trimmedJamaat = data.jamaat.trim();
    if (!trimmedName) return;

    const created: Student = {
      ...data,
      name: trimmedName,
      jamaat: trimmedJamaat,
      id: `st-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setStudents((prev) => {
      const duplicate = prev.find(
        (s) => s.name.trim() === trimmedName && s.jamaat.trim() === trimmedJamaat,
      );
      if (duplicate) {
        setActiveStudentId(duplicate.id);
        saveActiveStudentId(duplicate.id);
        return prev;
      }
      const next = [...prev, created];
      saveStudents(next);
      setActiveStudentId(created.id);
      saveActiveStudentId(created.id);
      return next;
    });
  }, []);

  const handleUpdateStudent = useCallback((updated: Student) => {
    setStudents((prev) => {
      const next = prev.map((s) => (s.id === updated.id ? updated : s));
      saveStudents(next);
      return next;
    });
  }, []);

  const handleDeleteStudent = useCallback(
    (studentId: string) => {
      const nextStudents = students.filter((s) => s.id !== studentId);
      saveStudents(nextStudents);
      setStudents(nextStudents);
      if (activeStudentId === studentId) {
        const fallbackId = nextStudents[0]?.id ?? '';
        setActiveStudentId(fallbackId);
        saveActiveStudentId(fallbackId);
      }
      setRecords((prev) => {
        const next = prev.filter((r) => r.studentId !== studentId);
        saveSabakRecords(next);
        return next;
      });
    },
    [students, activeStudentId],
  );

  const handleClearAllData = useCallback(() => {
    clearAllMadrasaData();
    setStudents([]);
    setRecords([]);
    setActiveStudentId('');
  }, []);

  const handleRestoreBackup = useCallback(
    (backup: {
      students: Student[];
      records: SabakRecord[];
      settings?: MadrasaSettings;
      personalKhatam?: PersonalKhatamState;
    }) => {
      saveStudents(backup.students);
      saveSabakRecords(backup.records);
      setStudents(backup.students);
      setRecords(backup.records);
      const nextActiveId = loadActiveStudentId(backup.students);
      setActiveStudentId(nextActiveId);
      saveActiveStudentId(nextActiveId);

      if (backup.settings) {
        saveSettings(backup.settings);
        setSettings(backup.settings);
      }
      if (backup.personalKhatam) {
        savePersonalKhatam(backup.personalKhatam);
        setKhatamState(backup.personalKhatam);
      }
    },
    [],
  );

  const handleUpdateSettings = useCallback((next: MadrasaSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleMadrasaNameChange = useCallback((madrasaName: string) => {
    setSettings((prev) => {
      const next = { ...prev, madrasaName };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleStartPractice = useCallback((preset: PracticePreset) => {
    setPracticePreset(preset);
    setActiveTab('student');
    saveAppTab('student');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleConsumePreset = useCallback(() => {
    setPracticePreset(null);
  }, []);

  const handleLogKhatamSession = useCallback(
    (entry: {
      para: number;
      surahId: number;
      surahNameBn: string;
      ayahFrom: number;
      ayahTo: number;
      score?: number;
      mistakesCount?: number;
      source: 'recitation' | 'manual';
    }) => {
      const todayKey = getLocalDateKey();
      const nowIso = new Date().toISOString();
      const ayahCount = Math.max(1, entry.ayahTo - entry.ayahFrom + 1);

      setKhatamState((prev) => {
        const prevIndex = prev.hasStarted
          ? getQuranCumulativeAyahIndex(prev.currentSurahId, prev.currentAyah)
          : 0;
        const newIndex = getQuranCumulativeAyahIndex(entry.surahId, entry.ayahTo);
        const shouldAdvance = !prev.hasStarted || newIndex >= prevIndex;

        const sessionLog: KhatamSessionLog = {
          id: `kh-${Date.now()}`,
          date: todayKey,
          timestamp: nowIso,
          para: entry.para,
          surahId: entry.surahId,
          surahNameBn: entry.surahNameBn,
          ayahFrom: entry.ayahFrom,
          ayahTo: entry.ayahTo,
          ayahCount,
          score: entry.score,
          mistakesCount: entry.mistakesCount,
          source: entry.source,
        };

        const next: PersonalKhatamState = {
          ...prev,
          currentSurahId: shouldAdvance ? entry.surahId : prev.currentSurahId,
          currentAyah: shouldAdvance ? entry.ayahTo : prev.currentAyah,
          hasStarted: true,
          dailyLog: {
            ...prev.dailyLog,
            [todayKey]: (prev.dailyLog[todayKey] ?? 0) + ayahCount,
          },
          history: [sessionLog, ...prev.history].slice(0, 120),
          updatedAt: nowIso,
        };
        savePersonalKhatam(next);
        return next;
      });
    },
    [],
  );

  const handleUpdateKhatamGoal = useCallback(
    (goalMode: KhatamGoalMode, dailyAyahGoal: number, weeklyAyahGoal: number) => {
      setKhatamState((prev) => {
        const next: PersonalKhatamState = {
          ...prev,
          goalMode,
          dailyAyahGoal: Math.max(1, Math.min(6236, Math.floor(dailyAyahGoal))),
          weeklyAyahGoal: Math.max(1, Math.min(6236, Math.floor(weeklyAyahGoal))),
          updatedAt: new Date().toISOString(),
        };
        savePersonalKhatam(next);
        return next;
      });
    },
    [],
  );

  const handleUpdateKhatamReaderName = useCallback((readerName: string) => {
    setKhatamState((prev) => {
      const next: PersonalKhatamState = {
        ...prev,
        readerName,
        updatedAt: new Date().toISOString(),
      };
      savePersonalKhatam(next);
      return next;
    });
  }, []);

  const handleUpdateKhatamManualPosition = useCallback((surahId: number, ayah: number) => {
    const surahMeta = getSurahMeta(surahId);
    const clampedAyah = Math.max(1, Math.min(surahMeta.totalVerses, Math.floor(ayah)));
    const para = getJuzForSurahAyah(surahMeta.id, clampedAyah);
    const todayKey = getLocalDateKey();
    const nowIso = new Date().toISOString();

    setKhatamState((prev) => {
      const bookmarkLog: KhatamSessionLog = {
        id: `kh-${Date.now()}`,
        date: todayKey,
        timestamp: nowIso,
        para,
        surahId: surahMeta.id,
        surahNameBn: surahMeta.nameBn,
        ayahFrom: clampedAyah,
        ayahTo: clampedAyah,
        ayahCount: 0,
        source: 'manual',
      };
      const next: PersonalKhatamState = {
        ...prev,
        currentSurahId: surahMeta.id,
        currentAyah: clampedAyah,
        hasStarted: true,
        history: [bookmarkLog, ...prev.history].slice(0, 120),
        updatedAt: nowIso,
      };
      savePersonalKhatam(next);
      return next;
    });
  }, []);

  const handleResetKhatam = useCallback(() => {
    setKhatamState((prev) => {
      const next: PersonalKhatamState = {
        ...prev,
        currentSurahId: 1,
        currentAyah: 0,
        hasStarted: false,
        updatedAt: new Date().toISOString(),
      };
      savePersonalKhatam(next);
      return next;
    });
  }, []);

  return (
    <div className="min-h-dvh flex flex-col bg-[#FAFBF9] text-[#11261E] overflow-x-clip">
      <Header
        activeTab={activeTab}
        onTabChange={handleTabChange}
        madrasaName={settings.madrasaName}
        onMadrasaNameChange={handleMadrasaNameChange}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {activeTab === 'teacher' ? (
          <TeacherView
            students={students}
            records={records}
            settings={settings}
            khatamState={khatamState}
            onAddStudent={handleAddStudent}
            onUpdateStudent={handleUpdateStudent}
            onDeleteStudent={handleDeleteStudent}
            onUpdateSettings={handleUpdateSettings}
            onClearAllData={handleClearAllData}
            onRestoreBackup={handleRestoreBackup}
            onStartPractice={handleStartPractice}
          />
        ) : (
          <StudentView
            mode={activeTab === 'khatam' ? 'khatam' : 'student'}
            madrasaName={settings.madrasaName}
            students={students}
            activeStudentId={activeStudentId}
            onSelectStudent={handleSelectStudent}
            onAddStudent={handleAddStudent}
            records={records}
            onSaveRecord={handleSaveRecord}
            practicePreset={practicePreset}
            onConsumePreset={handleConsumePreset}
            khatamState={khatamState}
            onLogKhatamSession={handleLogKhatamSession}
            onUpdateKhatamGoal={handleUpdateKhatamGoal}
            onUpdateKhatamReaderName={handleUpdateKhatamReaderName}
            onUpdateKhatamManualPosition={handleUpdateKhatamManualPosition}
            onResetKhatam={handleResetKhatam}
          />
        )}

        <HelpGuide />
      </main>

      <footer className="border-t border-[#E5EFEA] pt-4 pb-24 md:pb-5 px-4 text-center text-xs text-[#556E63]">
        <span>হিফজ এআই উস্তাদ</span>
        <span aria-hidden="true"> · </span>
        <span>
          <a
            href="https://tech.deenora.app"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#0B3D2E] hover:text-[#B88A2E] font-medium underline decoration-[#0B3D2E]/25 underline-offset-2 transition-colors"
          >
            Deenora Tech
          </a>
          -এর একটি ফ্রি প্রোডাক্ট
        </span>
        {settings.madrasaName.trim() && (
          <>
            <span aria-hidden="true"> · </span>
            <span>{settings.madrasaName.trim()}</span>
          </>
        )}
      </footer>

      <MobileBottomNav activeTab={activeTab} onTabChange={handleTabChange} />
    </div>
  );
}
