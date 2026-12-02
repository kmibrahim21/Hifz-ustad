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
import { AuthRoleModal, type AuthModalStep } from './components/AuthRoleModal';
import {
  Header,
  MobileBottomNav,
  type AppTab,
  type CloudSyncStatus,
} from './components/Header';
import { HelpGuide } from './components/HelpGuide';
import { StreakCelebration } from './components/StreakCelebration';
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
  isProfileSetupComplete,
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
  AccountType,
  KhatamGoalMode,
  KhatamSessionLog,
  MadrasaSettings,
  PersonalKhatamState,
  SabakRecord,
  Student,
} from './types/hifz';
import { getLocalDateKey } from './utils/bangla';
import {
  claimStreakMilestoneCelebration,
  type StreakMilestone,
} from './utils/khatamStreak';

const PENDING_LOGIN_ROLE_KEY = 'hifz_ustad_pending_role_v1';

interface ProfileState {
  accountType: AccountType;
  fullName: string;
  institutionName: string;
}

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

  // Firebase Auth, Role & Cloud Profile state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const [profileState, setProfileState] = useState<ProfileState>({
    accountType: 'personal',
    fullName: '',
    institutionName: '',
  });

  // Role Selection / Onboarding / Edit Profile Modal state
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalStep, setAuthModalStep] = useState<AuthModalStep>('role-select');
  const [authModalInitialRole, setAuthModalInitialRole] = useState<AccountType>('personal');
  const [authModalPrompt, setAuthModalPrompt] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [authModalError, setAuthModalError] = useState<string | null>(null);
  const [celebrationState, setCelebrationState] = useState<{
    milestone: StreakMilestone | null;
    triggerId: number;
  }>({ milestone: null, triggerId: 0 });

  const hydratedUidRef = useRef<string | null>(null);
  const suppressNextAutoSaveRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastLoginAtRef = useRef<string>(new Date().toISOString());
  const pendingRoleRef = useRef<AccountType>('personal');

  const latestWorkspaceRef = useRef({
    profileState,
    settings,
    students,
    records,
    activeStudentId,
    khatamState,
  });
  latestWorkspaceRef.current = {
    profileState,
    settings,
    students,
    records,
    activeStudentId,
    khatamState,
  };

  const isLoggedIn = Boolean(authUser);

  // Strict role-based tab isolation
  const effectiveTab: AppTab = (() => {
    if (isLoggedIn) {
      if (profileState.accountType === 'personal') {
        return activeTab === 'khatam' ? 'khatam' : 'student';
      }
      return activeTab === 'teacher' ? 'teacher' : 'student';
    }
    return activeTab === 'teacher' ? 'teacher' : 'student';
  })();

  const triggerStreakCelebration = useCallback((milestone: StreakMilestone) => {
    setCelebrationState((prev) => ({
      milestone,
      triggerId: prev.triggerId + 1,
    }));
  }, []);

  const dismissStreakCelebration = useCallback(() => {
    setCelebrationState((prev) => ({
      ...prev,
      milestone: null,
    }));
  }, []);

  // Automatically celebrate 7-day (confetti) and 30-day (fireworks) Personal Khatam streaks once per streak cycle
  useEffect(() => {
    if (!isLoggedIn || profileState.accountType !== 'personal') return;
    const claimed = claimStreakMilestoneCelebration(khatamState.dailyLog);
    if (claimed) {
      triggerStreakCelebration(claimed);
    }
  }, [isLoggedIn, profileState.accountType, khatamState.dailyLog, triggerStreakCelebration]);

  const buildCurrentPayload = useCallback(
    (
      user: User,
      updatedAt?: string,
      overrides?: {
        profile?: ProfileState;
        settings?: MadrasaSettings;
        khatamState?: PersonalKhatamState;
      },
    ): UserCloudData => {
      const nowIso = updatedAt ?? new Date().toISOString();
      const ws = latestWorkspaceRef.current;
      const prof = overrides?.profile ?? ws.profileState;
      return {
        profile: {
          uid: user.uid,
          accountType: prof.accountType,
          fullName: prof.fullName,
          institutionName: prof.accountType === 'madrasa' ? prof.institutionName : '',
          displayName: user.displayName ?? null,
          email: user.email ?? null,
          photoURL: user.photoURL ?? null,
          lastLoginAt: lastLoginAtRef.current,
          updatedAt: nowIso,
        },
        settings: overrides?.settings ?? ws.settings,
        students: ws.students,
        records: ws.records,
        activeStudentId: ws.activeStudentId,
        personalKhatam: overrides?.khatamState ?? ws.khatamState,
      };
    },
    [],
  );

  const openAuthModal = useCallback((promptMessage?: string) => {
    setAuthModalError(null);
    setAuthModalPrompt(promptMessage ?? null);
    setAuthModalStep('role-select');
    setAuthModalInitialRole('personal');
    setAuthModalOpen(true);
  }, []);

  const handleRequireLogin = useCallback(
    (reason: string) => {
      if (!isFirebaseConfigured) return;
      openAuthModal(reason);
    },
    [openAuthModal],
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
        setProfileState({
          accountType: 'personal',
          fullName: '',
          institutionName: '',
        });
        return;
      }

      setAuthUser(nextUser);
      lastLoginAtRef.current = new Date().toISOString();

      if (hydratedUidRef.current === nextUser.uid) {
        return;
      }

      let storedPendingRole: AccountType | null = null;
      try {
        const rawRole = sessionStorage.getItem(PENDING_LOGIN_ROLE_KEY);
        if (rawRole === 'personal' || rawRole === 'madrasa') {
          storedPendingRole = rawRole;
        }
        sessionStorage.removeItem(PENDING_LOGIN_ROLE_KEY);
      } catch {
        // ignore storage access issues
      }

      setSyncStatus('syncing');
      void (async () => {
        try {
          const cloudData = await fetchUserCloudData(nextUser.uid);
          if (cancelled) return;

          if (cloudData) {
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

            const hydratedProfile: ProfileState = {
              accountType: cloudData.profile.accountType,
              fullName: cloudData.profile.fullName,
              institutionName: cloudData.profile.institutionName,
            };
            setProfileState(hydratedProfile);

            hydratedUidRef.current = nextUser.uid;
            setSyncStatus('synced');
            setLastSyncedAt(cloudData.profile.updatedAt || new Date().toISOString());

            if (!isProfileSetupComplete(cloudData.profile)) {
              const onboardingRole = storedPendingRole ?? cloudData.profile.accountType;
              setAuthModalInitialRole(onboardingRole);
              setAuthModalStep('onboarding');
              setAuthModalPrompt(null);
              setAuthModalError(null);
              setAuthModalOpen(true);
            } else {
              setAuthModalOpen(false);
            }
          } else {
            // Brand-new account -> open 1-step onboarding modal with chosen role
            const chosenRole = storedPendingRole ?? pendingRoleRef.current ?? 'personal';
            const initialProfile: ProfileState = {
              accountType: chosenRole,
              fullName: nextUser.displayName?.trim() || '',
              institutionName: '',
            };
            suppressNextAutoSaveRef.current = true;
            setProfileState(initialProfile);
            hydratedUidRef.current = nextUser.uid;
            setSyncStatus('idle');
            setAuthModalInitialRole(chosenRole);
            setAuthModalStep('onboarding');
            setAuthModalPrompt(null);
            setAuthModalError(null);
            setAuthModalOpen(true);
          }
        } catch (error) {
          if (cancelled) return;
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
    profileState,
    settings,
    students,
    records,
    activeStudentId,
    khatamState,
    buildCurrentPayload,
  ]);

  const handleSelectRoleAndLogin = useCallback(async (role: AccountType) => {
    if (!isFirebaseConfigured || !auth || !googleProvider) return;
    pendingRoleRef.current = role;
    try {
      sessionStorage.setItem(PENDING_LOGIN_ROLE_KEY, role);
    } catch {
      // ignore storage access issues
    }
    setCloudNotice(null);
    setAuthModalError(null);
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
          setAuthModalError(formatFirebaseAuthErrorBn(redirectError));
        }
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthModalError(formatFirebaseAuthErrorBn(error));
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSaveProfile = useCallback(
    async (data: { accountType: AccountType; fullName: string; institutionName: string }) => {
      if (!authUser) return;
      setSavingProfile(true);
      setAuthModalError(null);

      const nextProfile: ProfileState = {
        accountType: data.accountType,
        fullName: data.fullName.trim(),
        institutionName: data.accountType === 'madrasa' ? data.institutionName.trim() : '',
      };

      let nextSettings = latestWorkspaceRef.current.settings;
      let nextKhatam = latestWorkspaceRef.current.khatamState;

      if (nextProfile.accountType === 'madrasa') {
        nextSettings = {
          ...nextSettings,
          madrasaName: nextProfile.institutionName,
          teacherName: nextProfile.fullName,
        };
        saveSettings(nextSettings);
        setSettings(nextSettings);
        if (activeTab === 'khatam') {
          setActiveTab('student');
          saveAppTab('student');
        }
      } else {
        nextKhatam = {
          ...nextKhatam,
          readerName: nextProfile.fullName,
          updatedAt: new Date().toISOString(),
        };
        savePersonalKhatam(nextKhatam);
        setKhatamState(nextKhatam);
        if (activeTab === 'teacher') {
          setActiveTab('student');
          saveAppTab('student');
        }
      }

      suppressNextAutoSaveRef.current = true;
      setProfileState(nextProfile);

      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const nowIso = new Date().toISOString();
      setSyncStatus('syncing');
      try {
        const payload = buildCurrentPayload(authUser, nowIso, {
          profile: nextProfile,
          settings: nextSettings,
          khatamState: nextKhatam,
        });
        await saveUserCloudData(authUser.uid, payload);
        hydratedUidRef.current = authUser.uid;
        setSyncStatus('synced');
        setLastSyncedAt(nowIso);
        setAuthModalOpen(false);
        setAuthModalPrompt(null);
      } catch (error) {
        setSyncStatus('error');
        setAuthModalError(formatFirebaseAuthErrorBn(error));
      } finally {
        setSavingProfile(false);
      }
    },
    [authUser, activeTab, buildCurrentPayload],
  );

  const handleEditProfile = useCallback(() => {
    setAuthModalError(null);
    setAuthModalPrompt(null);
    setAuthModalInitialRole(profileState.accountType);
    setAuthModalStep('edit-profile');
    setAuthModalOpen(true);
  }, [profileState.accountType]);

  const handleSwitchAccountType = useCallback(() => {
    const targetRole: AccountType =
      profileState.accountType === 'madrasa' ? 'personal' : 'madrasa';
    setAuthModalError(null);
    setAuthModalPrompt(
      targetRole === 'madrasa'
        ? 'মাদ্রাসা / উস্তাদ প্যানেল ব্যবহার করতে প্রতিষ্ঠান ও উস্তাদের নাম যুক্ত করুন।'
        : 'ব্যক্তিগত মোডে যেতে আপনার নাম নিশ্চিত করে সংরক্ষণ করুন।',
    );
    setAuthModalInitialRole(targetRole);
    setAuthModalStep('edit-profile');
    setAuthModalOpen(true);
  }, [profileState.accountType]);

  const handleLogout = useCallback(async () => {
    if (!auth) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    try {
      await signOut(auth);
      setCloudNotice(null);
      setAuthModalOpen(false);
      setActiveTab('student');
      saveAppTab('student');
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

  const handleTabChange = useCallback(
    (tab: AppTab) => {
      if (isLoggedIn) {
        if (profileState.accountType === 'personal' && tab === 'teacher') return;
        if (profileState.accountType === 'madrasa' && tab === 'khatam') return;
      } else if (tab === 'khatam') {
        return;
      }
      setActiveTab(tab);
      saveAppTab(tab);
    },
    [isLoggedIn, profileState.accountType],
  );

  const handleSelectStudent = useCallback((id: string) => {
    setActiveStudentId(id);
    saveActiveStudentId(id);
  }, []);

  const handleSaveRecord = useCallback(
    (record: SabakRecord) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('সবক জমা ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
      setRecords((prev) => {
        const next = [record, ...prev];
        saveSabakRecords(next);
        return next;
      });
    },
    [authUser, handleRequireLogin],
  );

  const handleAddStudent = useCallback(
    (data: Omit<Student, 'id' | 'createdAt'>) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('নতুন ছাত্র যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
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
    },
    [authUser, handleRequireLogin],
  );

  const handleUpdateStudent = useCallback(
    (updated: Student) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('ছাত্রের তথ্য পরিবর্তন করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
      setStudents((prev) => {
        const next = prev.map((s) => (s.id === updated.id ? updated : s));
        saveStudents(next);
        return next;
      });
    },
    [authUser, handleRequireLogin],
  );

  const handleDeleteStudent = useCallback(
    (studentId: string) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('ছাত্রের তালিকা পরিবর্তন করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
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
    [authUser, students, activeStudentId, handleRequireLogin],
  );

  const handleClearAllData = useCallback(() => {
    if (isFirebaseConfigured && !authUser) {
      handleRequireLogin('ডেটা রিসেট করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
      return;
    }
    clearAllMadrasaData();
    setStudents([]);
    setRecords([]);
    setActiveStudentId('');
  }, [authUser, handleRequireLogin]);

  const handleRestoreBackup = useCallback(
    (backup: {
      students: Student[];
      records: SabakRecord[];
      settings?: MadrasaSettings;
      personalKhatam?: PersonalKhatamState;
    }) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('ব্যাকআপ রিস্টোর করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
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
    [authUser, handleRequireLogin],
  );

  const handleUpdateSettings = useCallback(
    (next: MadrasaSettings) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin(
          'আপনার নাম বা প্রতিষ্ঠানের নাম যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
        );
        return;
      }
      setSettings(next);
      saveSettings(next);
      if (profileState.accountType === 'madrasa') {
        setProfileState((prev) => ({
          ...prev,
          fullName: next.teacherName.trim() || prev.fullName,
          institutionName: next.madrasaName.trim(),
        }));
      }
    },
    [authUser, profileState.accountType, handleRequireLogin],
  );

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
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('আপনার তিলাওয়াত ও খতম অগ্রগতি সংরক্ষণ করতে Google দিয়ে লগইন করুন।');
        return;
      }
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
    [authUser, handleRequireLogin],
  );

  const handleUpdateKhatamGoal = useCallback(
    (goalMode: KhatamGoalMode, dailyAyahGoal: number, weeklyAyahGoal: number) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('খতম লক্ষ্য পরিবর্তন ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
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
    [authUser, handleRequireLogin],
  );

  const handleUpdateKhatamReaderName = useCallback(
    (readerName: string) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin(
          'আপনার নাম বা প্রতিষ্ঠানের নাম যুক্ত ও সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।',
        );
        return;
      }
      setKhatamState((prev) => {
        const next: PersonalKhatamState = {
          ...prev,
          readerName,
          updatedAt: new Date().toISOString(),
        };
        savePersonalKhatam(next);
        return next;
      });
    },
    [authUser, handleRequireLogin],
  );

  const handleUpdateKhatamManualPosition = useCallback(
    (surahId: number, ayah: number) => {
      if (isFirebaseConfigured && !authUser) {
        handleRequireLogin('খতম অবস্থান সংরক্ষণ করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
        return;
      }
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
    },
    [authUser, handleRequireLogin],
  );

  const handleResetKhatam = useCallback(() => {
    if (isFirebaseConfigured && !authUser) {
      handleRequireLogin('খতম রিসেট করতে অনুগ্রহ করে Google দিয়ে লগইন করুন।');
      return;
    }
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
  }, [authUser, handleRequireLogin]);

  const authUserSummary = authUser
    ? {
        uid: authUser.uid,
        displayName: authUser.displayName,
        email: authUser.email,
        photoURL: authUser.photoURL,
      }
    : null;

  const isPersonalStudentView = !isLoggedIn || profileState.accountType === 'personal';
  const footerInstitution =
    isLoggedIn && profileState.accountType === 'madrasa'
      ? (profileState.institutionName.trim() || settings.madrasaName.trim())
      : '';

  return (
    <div className="min-h-dvh flex flex-col bg-[#FAFBF9] text-[#11261E] overflow-x-clip">
      <Header
        activeTab={effectiveTab}
        onTabChange={handleTabChange}
        madrasaName={settings.madrasaName}
        isFirebaseConfigured={isFirebaseConfigured}
        authUser={authUserSummary}
        accountType={isLoggedIn ? profileState.accountType : null}
        fullName={profileState.fullName}
        institutionName={profileState.institutionName}
        authLoading={authLoading}
        syncStatus={syncStatus}
        onOpenAuthModal={() => openAuthModal()}
        onEditProfile={handleEditProfile}
        onSwitchAccountType={handleSwitchAccountType}
        onManualSync={() => void handleManualSync()}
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

        {effectiveTab === 'teacher' ? (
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
            authUser={authUserSummary}
            authLoading={authLoading}
            syncStatus={syncStatus}
            lastSyncedAt={lastSyncedAt}
            onGoogleLogin={() => openAuthModal()}
            onManualSync={() => void handleManualSync()}
            onRequireLogin={handleRequireLogin}
          />
        ) : (
          <StudentView
            mode={effectiveTab === 'khatam' ? 'khatam' : 'student'}
            personalMode={isPersonalStudentView}
            isLoggedIn={isLoggedIn}
            onRequireLogin={handleRequireLogin}
            madrasaName={
              isLoggedIn && profileState.accountType === 'madrasa'
                ? profileState.institutionName.trim() || settings.madrasaName
                : ''
            }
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
            onCelebrateMilestone={triggerStreakCelebration}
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
        {footerInstitution && (
          <>
            <span aria-hidden="true"> · </span>
            <span>{footerInstitution}</span>
          </>
        )}
      </footer>

      <MobileBottomNav
        activeTab={effectiveTab}
        onTabChange={handleTabChange}
        isLoggedIn={isLoggedIn}
        accountType={isLoggedIn ? profileState.accountType : null}
      />

      <AuthRoleModal
        open={authModalOpen}
        step={authModalStep}
        initialRole={authModalInitialRole}
        initialFullName={profileState.fullName || authUser?.displayName || ''}
        initialInstitutionName={
          profileState.institutionName ||
          (authModalInitialRole === 'madrasa' ? settings.madrasaName : '')
        }
        promptMessage={authModalPrompt}
        authLoading={authLoading}
        savingProfile={savingProfile}
        errorText={authModalError}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthModalPrompt(null);
          setAuthModalError(null);
        }}
        onSelectRoleAndLogin={(role) => void handleSelectRoleAndLogin(role)}
        onSaveProfile={(data) => void handleSaveProfile(data)}
      />

      <StreakCelebration
        milestone={celebrationState.milestone}
        triggerId={celebrationState.triggerId}
        onDismiss={dismissStreakCelebration}
      />
    </div>
  );
}
