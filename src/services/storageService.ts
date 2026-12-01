import type { MadrasaSettings, PersonalKhatamState, SabakRecord, Student } from '../types/hifz';

const KEYS = {
  STUDENTS: 'hifz_ustad_students_v1',
  RECORDS: 'hifz_ustad_records_v1',
  SETTINGS: 'hifz_ustad_settings_v1',
  ACTIVE_STUDENT: 'hifz_ustad_active_student_v1',
  DEMO_CLEANED: 'hifz_ustad_demo_cleaned_v1',
  DEMO_CLEARED: 'hifz_ustad_demo_cleared_v1',
  PERSONAL_KHATAM: 'hifz_ustad_personal_khatam_v1',
  APP_TAB: 'hifz_ustad_app_tab_v1',
};

const LEGACY_DEMO_STUDENT_IDS = new Set([
  'st-abdullah',
  'st-yusuf',
  'st-hamza',
  'st-bilal',
  'st-ayesha',
]);

const LEGACY_DEMO_RECORD_IDS = new Set(
  Array.from({ length: 21 }, (_, idx) => `rec-${idx + 1}`),
);

const LEGACY_DEMO_MADRASA = 'দারুল উলূম হিফজুল কুরআন মাদ্রাসা';
const LEGACY_DEMO_TEACHER = 'হাফেজ মাওলানা মাহমুদুল হাসান';

export const DEFAULT_SETTINGS: MadrasaSettings = {
  madrasaName: '',
  teacherName: '',
  includeAppSignature: true,
};

function deduplicateStudents(list: Student[]): Student[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const unique: Student[] = [];

  for (const st of list) {
    if (!st || typeof st.id !== 'string' || typeof st.name !== 'string') continue;
    const trimmedName = st.name.trim();
    if (!trimmedName) continue;
    const nameKey = `${trimmedName}|${(st.jamaat ?? '').trim()}`;
    if (seenIds.has(st.id) || seenKeys.has(nameKey)) continue;
    seenIds.add(st.id);
    seenKeys.add(nameKey);
    unique.push({
      ...st,
      name: trimmedName,
      jamaat: (st.jamaat ?? '').trim(),
      currentPara:
        typeof st.currentPara === 'number' && st.currentPara >= 1 && st.currentPara <= 30
          ? Math.floor(st.currentPara)
          : 1,
      completedParas:
        typeof st.completedParas === 'number' && st.completedParas >= 0 && st.completedParas <= 30
          ? Math.floor(st.completedParas)
          : 0,
      guardianPhone: typeof st.guardianPhone === 'string' && st.guardianPhone.trim() ? st.guardianPhone.trim() : undefined,
      createdAt: typeof st.createdAt === 'string' ? st.createdAt : new Date().toISOString(),
    });
  }
  return unique;
}

function deduplicateRecords(list: SabakRecord[]): SabakRecord[] {
  const seenIds = new Set<string>();
  const unique: SabakRecord[] = [];
  for (const rec of list) {
    if (!rec || typeof rec.id !== 'string' || typeof rec.studentId !== 'string') continue;
    if (seenIds.has(rec.id)) continue;
    seenIds.add(rec.id);
    unique.push(rec);
  }
  return unique;
}

/**
 * One-time cleanup removing legacy pre-loaded dummy students, dummy sabak records,
 * and dummy default names while preserving any real user-created entries.
 */
function runDemoDataCleanupOnce(): void {
  try {
    if (localStorage.getItem(KEYS.DEMO_CLEANED) === 'true') return;

    const rawStudents = localStorage.getItem(KEYS.STUDENTS);
    if (rawStudents) {
      const parsed = JSON.parse(rawStudents) as Student[];
      if (Array.isArray(parsed)) {
        const cleaned = deduplicateStudents(
          parsed.filter((s) => s && !LEGACY_DEMO_STUDENT_IDS.has(s.id)),
        );
        localStorage.setItem(KEYS.STUDENTS, JSON.stringify(cleaned));
      }
    }

    const rawRecords = localStorage.getItem(KEYS.RECORDS);
    if (rawRecords) {
      const parsed = JSON.parse(rawRecords) as SabakRecord[];
      if (Array.isArray(parsed)) {
        const cleaned = deduplicateRecords(
          parsed.filter(
            (r) =>
              r &&
              !LEGACY_DEMO_RECORD_IDS.has(r.id) &&
              !LEGACY_DEMO_STUDENT_IDS.has(r.studentId),
          ),
        );
        localStorage.setItem(KEYS.RECORDS, JSON.stringify(cleaned));
      }
    }

    const rawSettings = localStorage.getItem(KEYS.SETTINGS);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings) as MadrasaSettings;
      if (parsed && typeof parsed === 'object') {
        const nextSettings: MadrasaSettings = {
          madrasaName:
            parsed.madrasaName === LEGACY_DEMO_MADRASA ? '' : (parsed.madrasaName ?? ''),
          teacherName:
            parsed.teacherName === LEGACY_DEMO_TEACHER ? '' : (parsed.teacherName ?? ''),
          includeAppSignature:
            typeof parsed.includeAppSignature === 'boolean' ? parsed.includeAppSignature : true,
        };
        localStorage.setItem(KEYS.SETTINGS, JSON.stringify(nextSettings));
      }
    }

    const activeId = localStorage.getItem(KEYS.ACTIVE_STUDENT);
    if (activeId && LEGACY_DEMO_STUDENT_IDS.has(activeId)) {
      localStorage.removeItem(KEYS.ACTIVE_STUDENT);
    }

    localStorage.setItem(KEYS.DEMO_CLEANED, 'true');
  } catch {
    // Ignore storage errors
  }
}

export function loadStudents(): Student[] {
  runDemoDataCleanupOnce();
  try {
    if (localStorage.getItem(KEYS.DEMO_CLEARED) === 'true' && !localStorage.getItem(KEYS.STUDENTS)) {
      return [];
    }
    const raw = localStorage.getItem(KEYS.STUDENTS);
    if (raw) {
      const parsed = JSON.parse(raw) as Student[];
      if (Array.isArray(parsed)) {
        return deduplicateStudents(parsed);
      }
    }
  } catch {
    // Fallback to empty list
  }
  return [];
}

export function saveStudents(students: Student[]): void {
  try {
    localStorage.setItem(KEYS.STUDENTS, JSON.stringify(deduplicateStudents(students)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSabakRecords(): SabakRecord[] {
  runDemoDataCleanupOnce();
  try {
    const raw = localStorage.getItem(KEYS.RECORDS);
    if (raw) {
      const parsed = JSON.parse(raw) as SabakRecord[];
      if (Array.isArray(parsed)) {
        return deduplicateRecords(parsed);
      }
    }
  } catch {
    // Fallback to empty list
  }
  return [];
}

export function saveSabakRecords(records: SabakRecord[]): void {
  try {
    localStorage.setItem(KEYS.RECORDS, JSON.stringify(deduplicateRecords(records)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSettings(): MadrasaSettings {
  runDemoDataCleanupOnce();
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    if (raw) {
      const parsed = JSON.parse(raw) as MadrasaSettings;
      if (parsed && typeof parsed.madrasaName === 'string') {
        return {
          madrasaName: parsed.madrasaName,
          teacherName: parsed.teacherName ?? '',
          includeAppSignature:
            typeof parsed.includeAppSignature === 'boolean' ? parsed.includeAppSignature : true,
        };
      }
    }
  } catch {
    // Fallback to empty defaults
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(settings: MadrasaSettings): void {
  try {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function loadActiveStudentId(students: Student[]): string {
  try {
    const saved = localStorage.getItem(KEYS.ACTIVE_STUDENT);
    if (saved && students.some((s) => s.id === saved)) return saved;
  } catch {
    // Ignore
  }
  return students[0]?.id ?? '';
}

export function saveActiveStudentId(studentId: string): void {
  try {
    if (!studentId) {
      localStorage.removeItem(KEYS.ACTIVE_STUDENT);
    } else {
      localStorage.setItem(KEYS.ACTIVE_STUDENT, studentId);
    }
  } catch {
    // Ignore
  }
}

export const DEFAULT_PERSONAL_KHATAM: PersonalKhatamState = {
  readerName: '',
  currentSurahId: 1,
  currentAyah: 0,
  hasStarted: false,
  goalMode: 'daily',
  dailyAyahGoal: 20,
  weeklyAyahGoal: 140,
  dailyLog: {},
  history: [],
  updatedAt: new Date().toISOString(),
};

function sanitizePersonalKhatam(parsed: Partial<PersonalKhatamState>): PersonalKhatamState {
  return {
    readerName: typeof parsed.readerName === 'string' ? parsed.readerName : '',
    currentSurahId:
      typeof parsed.currentSurahId === 'number' &&
      parsed.currentSurahId >= 1 &&
      parsed.currentSurahId <= 114
        ? Math.floor(parsed.currentSurahId)
        : 1,
    currentAyah:
      typeof parsed.currentAyah === 'number' && parsed.currentAyah >= 0
        ? Math.floor(parsed.currentAyah)
        : 0,
    hasStarted: Boolean(parsed.hasStarted),
    goalMode: parsed.goalMode === 'weekly' ? 'weekly' : 'daily',
    dailyAyahGoal:
      typeof parsed.dailyAyahGoal === 'number' && parsed.dailyAyahGoal >= 1
        ? Math.floor(parsed.dailyAyahGoal)
        : 20,
    weeklyAyahGoal:
      typeof parsed.weeklyAyahGoal === 'number' && parsed.weeklyAyahGoal >= 1
        ? Math.floor(parsed.weeklyAyahGoal)
        : 140,
    dailyLog: parsed.dailyLog && typeof parsed.dailyLog === 'object' ? parsed.dailyLog : {},
    history: Array.isArray(parsed.history) ? parsed.history : [],
    updatedAt:
      typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
  };
}

export function loadPersonalKhatam(): PersonalKhatamState {
  try {
    const raw = localStorage.getItem(KEYS.PERSONAL_KHATAM);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersonalKhatamState>;
      if (parsed && typeof parsed === 'object') {
        return sanitizePersonalKhatam(parsed);
      }
    }
  } catch {
    // Fallback to default
  }
  return { ...DEFAULT_PERSONAL_KHATAM, updatedAt: new Date().toISOString() };
}

export function savePersonalKhatam(state: PersonalKhatamState): void {
  try {
    localStorage.setItem(KEYS.PERSONAL_KHATAM, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedAppTab(): 'student' | 'teacher' | 'khatam' {
  try {
    const raw = localStorage.getItem(KEYS.APP_TAB);
    if (raw === 'student' || raw === 'teacher' || raw === 'khatam') {
      return raw;
    }
  } catch {
    // Ignore
  }
  return 'student';
}

export function saveAppTab(tab: 'student' | 'teacher' | 'khatam'): void {
  try {
    localStorage.setItem(KEYS.APP_TAB, tab);
  } catch {
    // Ignore
  }
}

export function clearAllMadrasaData(): void {
  try {
    localStorage.setItem(KEYS.STUDENTS, JSON.stringify([]));
    localStorage.setItem(KEYS.RECORDS, JSON.stringify([]));
    localStorage.removeItem(KEYS.ACTIVE_STUDENT);
    localStorage.setItem(KEYS.DEMO_CLEANED, 'true');
    localStorage.setItem(KEYS.DEMO_CLEARED, 'true');
  } catch {
    // Ignore storage errors
  }
}

export interface HifzBackupPayload {
  version: number;
  exportedAt: string;
  students: Student[];
  records: SabakRecord[];
  settings: MadrasaSettings;
  personalKhatam?: PersonalKhatamState;
}

export function createBackupJson(payload: Omit<HifzBackupPayload, 'version' | 'exportedAt'>): string {
  const backup: HifzBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    students: deduplicateStudents(payload.students),
    records: deduplicateRecords(payload.records),
    settings: payload.settings,
    personalKhatam: payload.personalKhatam,
  };
  return JSON.stringify(backup, null, 2);
}

export function parseBackupJson(rawText: string): {
  students: Student[];
  records: SabakRecord[];
  settings?: MadrasaSettings;
  personalKhatam?: PersonalKhatamState;
} {
  const parsed = JSON.parse(rawText) as Partial<HifzBackupPayload>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.students) || !Array.isArray(parsed.records)) {
    throw new Error('অবৈধ ব্যাকআপ ফাইল');
  }

  const students = deduplicateStudents(parsed.students);
  const records = deduplicateRecords(parsed.records);
  const settings: MadrasaSettings | undefined =
    parsed.settings && typeof parsed.settings === 'object'
      ? {
          madrasaName: typeof parsed.settings.madrasaName === 'string' ? parsed.settings.madrasaName : '',
          teacherName: typeof parsed.settings.teacherName === 'string' ? parsed.settings.teacherName : '',
          includeAppSignature:
            typeof parsed.settings.includeAppSignature === 'boolean'
              ? parsed.settings.includeAppSignature
              : true,
        }
      : undefined;
  const personalKhatam =
    parsed.personalKhatam && typeof parsed.personalKhatam === 'object'
      ? sanitizePersonalKhatam(parsed.personalKhatam)
      : undefined;

  return { students, records, settings, personalKhatam };
}


