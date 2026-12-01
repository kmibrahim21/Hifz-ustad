import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { AlertCircle, X } from 'lucide-react';
import {
  Header,
  MobileBottomNav,
  type AppTab,
  type CloudSyncStatus,
} from './components/Header';
import { HelpGuide } from './components/HelpGuide';
import { StudentView, type PracticePreset } from './components/StudentView';
import { TeacherView } from './components/TeacherView';
import {
  getJuzForSurahAyah,
  getQuranCumulativeAyahIndex,
  getSurahMeta,
} from './data/quranMeta';
import {
  fetchUserCloudData,
  formatFirebaseAuthErrorBn,
  saveUserCloudData,
  type UserCloudData,
} from './services/cloudSyncService';
import { auth, googleProvider, isFirebaseConfigured } from './services/firebase';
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

  // Optional Firebase Auth & Cloud Sync state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const hydratedUidRef = useRef<string | null>(null);
  const suppressNextAutoSaveRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastLoginAtRef = useRef<string>(new Date().toISOString());

  const latestWorkspaceRef = useRef({
    settings,
    students,
    records,
    activeStudentId,
    khatamState,
  });
  latestWorkspaceRef.current = {
    settings,
    students,
    records,
    activeStudentId,
    khatamState,
  };

  const buildCurrentPayload = useCallback(
    (user: User, updatedAt?: string): UserCloudData => {
      const nowIso = updatedAt ?? new Date().toISOString();
      const ws = latestWorkspaceRef.current;
      return {
        profile: {
          uid: user.uid,
          displayName: user.displayName ?? null,
          email: user.email ?? null,
          photoURL: user.photoURL ?? null,
          lastLoginAt: lastLoginAtRef.current,
          updatedAt: nowIso,
        },
        settings: ws.settings,
        students: ws.students,
        records: ws.records,
        activeStudentId: ws.activeStudentId,
        personalKhatam: ws.khatamState,
      };
    },
    [],
  );

  // Mount Firebase redirect check + auth state observer
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) return;

    let cancelled = false;

    void getRedirectResult(auth).catch((error) => {
      if (cancelled) return;
      setCloudNotice({
        type: 'error',
        text: formatFirebaseAuthErrorBn(error),
      });
    });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (cancelled) return;

      if (!nextUser) {
        if (debounceTimerRef.current) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        hydratedUidRef.current = null;
        suppressNextAutoSaveRef.current = false;
        setAuthUser(null);
        setSyncStatus('idle');
        return;
      }

      setAuthUser(nextUser);
      lastLoginAtRef.current = new Date().toISOString();

      if (hydratedUidRef.current === nextUser.uid) {
        return;
      }

      setSyncStatus('syncing');
      void (async () => {
        try {
          const cloudData = await fetchUserCloudData(nextUser.uid);
          if (cancelled) return;

          if (cloudData) {
            // Existing cloud account -> load cloud data into app state & localStorage
            suppressNextAutoSaveRef.current = true;
            saveSettings(cloudData.settings);
            saveStudents(cloudData.students);
            saveSabakRecords(cloudData.records);
            saveActiveStudentId(cloudData.activeStudentId);
            setSettings(cloudData.settings);
            setStudents(cloudData.students);
            setRecords(cloudData.records);
            setActiveStudentId(cloudData.activeStudentId);
            if (cloudData.personalKhatam) {
              savePersonalKhatam(cloudData.personalKhatam);
              setKhatamState(cloudData.personalKhatam);
            }
            hydratedUidRef.current = nextUser.uid;
            setSyncStatus('synced');
            setLastSyncedAt(cloudData.profile.updatedAt || new Date().toISOString());
          } else {
            // First-time cloud login -> upload current local workspace so nothing is lost
            const nowIso = new Date().toISOString();
            const payload = buildCurrentPayload(nextUser, nowIso);
            await saveUserCloudData(nextUser.uid, payload);
            if (cancelled) return;
            hydratedUidRef.current = nextUser.uid;
            setSyncStatus('synced');
            setLastSyncedAt(nowIso);
          }
        } catch (error) {
          if (cancelled) return;
          // Allow future edits/manual sync without crashing; keep local data untouched
          hydratedUidRef.current = nextUser.uid;
          setSyncStatus('error');
          setCloudNotice({
            type: 'error',
            text: formatFirebaseAuthErrorBn(error),
          });
        }
      })();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [buildCurrentPayload]);

  // Debounced (1500ms) automatic cloud save whenever logged-in user edits data
  useEffect(() => {
    if (!isFirebaseConfigured || !authUser) return;
    if (hydratedUidRef.current !== authUser.uid) return;

    if (suppressNextAutoSaveRef.current) {
      suppressNextAutoSaveRef.current = false;
      return;
    }

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      const nowIso = new Date().toISOString();
      setSyncStatus('syncing');
      const payload = buildCurrentPayload(authUser, nowIso);
      void saveUserCloudData(authUser.uid, payload)
        .then(() => {
          setSyncStatus('synced');
          setLastSyncedAt(nowIso);
        })
        .catch((error) => {
          setSyncStatus('error');
          setCloudNotice({
            type: 'error',
            text: formatFirebaseAuthErrorBn(error),
          });
        });
    }, 1500);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [
    authUser,
    settings,
    students,
    records,
    activeStudentId,
    khatamState,
    buildCurrentPayload,
  ]);

  const handleGoogleLogin = useCallback(async () => {
    if (!isFirebaseConfigured || !auth || !googleProvider) return;
    setCloudNotice(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError) {
          setCloudNotice({
            type: 'error',
            text: formatFirebaseAuthErrorBn(redirectError),
          });
        }
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setCloudNotice({
          type: 'error',
          text: formatFirebaseAuthErrorBn(error),
        });
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    if (!auth) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    try {
      await signOut(auth);
      setCloudNotice(null);
    } catch (error) {
      setCloudNotice({
        type: 'error',
        text: formatFirebaseAuthErrorBn(error),
      });
    }
  }, []);

  const handleManualSync = useCallback(async () => {
    if (!isFirebaseConfigured || !authUser) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setCloudNotice(null);
    setSyncStatus('syncing');
    const nowIso = new Date().toISOString();
    try {
      const payload = buildCurrentPayload(authUser, nowIso);
      await saveUserCloudData(authUser.uid, payload);
      setSyncStatus('synced');
      setLastSyncedAt(nowIso);
    } catch (error) {
      setSyncStatus('error');
      setCloudNotice({
        type: 'error',
        text: formatFirebaseAuthErrorBn(error),
      });
    }
  }, [authUser, buildCurrentPayload]);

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
        isFirebaseConfigured={isFirebaseConfigured}
        authUser={
          authUser
            ? {
                uid: authUser.uid,
                displayName: authUser.displayName,
                email: authUser.email,
                photoURL: authUser.photoURL,
              }
            : null
        }
        authLoading={authLoading}
        syncStatus={syncStatus}
        onGoogleLogin={() => void handleGoogleLogin()}
        onLogout={() => void handleLogout()}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {cloudNotice && (
          <div
            role="status"
            className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-xs sm:text-sm text-[#991B1B]"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{cloudNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setCloudNotice(null)}
              aria-label="বার্তা বন্ধ করুন"
              className="shrink-0 p-1 rounded-lg hover:bg-rose-100 text-[#991B1B] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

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
            isFirebaseConfigured={isFirebaseConfigured}
            authUser={
              authUser
                ? {
                    uid: authUser.uid,
                    displayName: authUser.displayName,
                    email: authUser.email,
                    photoURL: authUser.photoURL,
                  }
                : null
            }
            authLoading={authLoading}
            syncStatus={syncStatus}
            lastSyncedAt={lastSyncedAt}
            onGoogleLogin={() => void handleGoogleLogin()}
            onManualSync={() => void handleManualSync()}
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
