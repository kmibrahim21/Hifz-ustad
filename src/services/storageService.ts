import type { MadrasaSettings, SabakRecord, Student } from '../types/hifz';
import { getOffsetDateKey } from '../utils/bangla';

const KEYS = {
  STUDENTS: 'hifz_ustad_students_v1',
  RECORDS: 'hifz_ustad_records_v1',
  SETTINGS: 'hifz_ustad_settings_v1',
  ACTIVE_STUDENT: 'hifz_ustad_active_student_v1',
};

export const DEFAULT_SETTINGS: MadrasaSettings = {
  madrasaName: 'দারুল উলূম হিফজুল কুরআন মাদ্রাসা',
  teacherName: 'হাফেজ মাওলানা মাহমুদুল হাসান',
};

function createDemoStudents(): Student[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'st-abdullah',
      name: 'আব্দুল্লাহ',
      jamaat: 'হিফজ ক',
      currentPara: 30,
      completedParas: 3,
      guardianPhone: '01711-234567',
      createdAt: now,
    },
    {
      id: 'st-yusuf',
      name: 'ইউসুফ',
      jamaat: 'হিফজ ক',
      currentPara: 29,
      completedParas: 5,
      guardianPhone: '01819-876543',
      createdAt: now,
    },
    {
      id: 'st-hamza',
      name: 'হামজা',
      jamaat: 'হিফজ খ',
      currentPara: 1,
      completedParas: 1,
      guardianPhone: '01912-345678',
      createdAt: now,
    },
    {
      id: 'st-bilal',
      name: 'বিলাল',
      jamaat: 'হিফজ খ',
      currentPara: 2,
      completedParas: 2,
      guardianPhone: '01611-456789',
      createdAt: now,
    },
    {
      id: 'st-ayesha',
      name: 'আয়েশা',
      jamaat: 'বালিকা হিফজ',
      currentPara: 30,
      completedParas: 4,
      guardianPhone: '01755-998877',
      createdAt: now,
    },
  ];
}

function createDemoRecords(): SabakRecord[] {
  const mk = (
    id: string,
    daysAgo: number,
    studentId: string,
    studentName: string,
    para: number,
    surahId: number,
    surahNameBn: string,
    ayahFrom: number,
    ayahTo: number,
    sabakType: 'sabak' | 'sabqi' | 'manzil',
    score: number,
    mistakesCount: number,
    weakAyahs: number[] = [],
  ): SabakRecord => ({
    id,
    date: getOffsetDateKey(daysAgo),
    timestamp: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    studentId,
    studentName,
    para,
    surahId,
    surahNameBn,
    ayahFrom,
    ayahTo,
    sabakType,
    score,
    mistakesCount,
    weakAyahs,
  });

  return [
    // আব্দুল্লাহ — পারা ৩০ (আজ সূরা মুলক ১-১০, নম্বর ৮৫)
    mk('rec-1', 0, 'st-abdullah', 'আব্দুল্লাহ', 29, 67, 'সূরা মুলক', 1, 10, 'sabak', 85, 2, [4, 8]),
    mk('rec-2', 1, 'st-abdullah', 'আব্দুল্লাহ', 30, 78, 'সূরা নাবা', 1, 15, 'sabqi', 90, 1, [12]),
    mk('rec-3', 2, 'st-abdullah', 'আব্দুল্লাহ', 30, 87, 'সূরা আলা', 1, 19, 'manzil', 88, 2, [9]),
    mk('rec-4', 3, 'st-abdullah', 'আব্দুল্লাহ', 30, 88, 'সূরা গাশিয়াহ', 1, 16, 'sabak', 79, 3, [6, 11]),
    mk('rec-5', 4, 'st-abdullah', 'আব্দুল্লাহ', 30, 93, 'সূরা দুহা', 1, 11, 'sabqi', 94, 0, []),
    mk('rec-6', 5, 'st-abdullah', 'আব্দুল্লাহ', 30, 97, 'সূরা ক্বদর', 1, 5, 'manzil', 96, 0, []),

    // ইউসুফ — পারা ২৯ (আজ দুর্বল স্কোর ৬২)
    mk('rec-7', 0, 'st-yusuf', 'ইউসুফ', 29, 68, 'সূরা ক্বলাম', 1, 12, 'sabak', 62, 6, [3, 7, 10]),
    mk('rec-8', 1, 'st-yusuf', 'ইউসুফ', 29, 67, 'সূরা মুলক', 15, 25, 'sabqi', 68, 5, [19, 22]),
    mk('rec-9', 2, 'st-yusuf', 'ইউসুফ', 29, 71, 'সূরা নূহ', 1, 10, 'sabak', 74, 3, [5]),
    mk('rec-10', 4, 'st-yusuf', 'ইউসুফ', 30, 79, 'সূরা নাযিআত', 1, 14, 'manzil', 65, 5, [8, 12]),

    // হামজা — পারা ১ (আজ অনুপস্থিত — গতকাল সবক দিয়েছে)
    mk('rec-11', 1, 'st-hamza', 'হামজা', 1, 2, 'সূরা বাকারা', 1, 7, 'sabak', 82, 2, [5]),
    mk('rec-12', 2, 'st-hamza', 'হামজা', 1, 1, 'সূরা ফাতিহা', 1, 7, 'manzil', 95, 0, []),
    mk('rec-13', 3, 'st-hamza', 'হামজা', 1, 2, 'সূরা বাকারা', 8, 14, 'sabak', 76, 3, [11]),

    // বিলাল — পারা ২ (আজ সবক দিয়েছে, কিন্তু মানযিল ৫ দিন আগে ছিল — মানযিল প্রয়োজন!)
    mk('rec-14', 0, 'st-bilal', 'বিলাল', 2, 2, 'সূরা বাকারা', 142, 148, 'sabak', 91, 1, [145]),
    mk('rec-15', 1, 'st-bilal', 'বিলাল', 2, 2, 'সূরা বাকারা', 150, 155, 'sabqi', 87, 2, [152]),
    mk('rec-16', 5, 'st-bilal', 'বিলাল', 1, 2, 'সূরা বাকারা', 25, 32, 'manzil', 84, 2, [29]),

    // আয়েশা — পারা ৩০ (নিয়মিত ও ভালো ফলাফল)
    mk('rec-17', 0, 'st-ayesha', 'আয়েশা', 30, 78, 'সূরা নাবা', 1, 12, 'sabak', 94, 1, [10]),
    mk('rec-18', 1, 'st-ayesha', 'আয়েশা', 30, 80, 'সূরা আবাসা', 1, 16, 'sabqi', 92, 1, []),
    mk('rec-19', 2, 'st-ayesha', 'আয়েশা', 30, 91, 'সূরা শামস', 1, 15, 'manzil', 96, 0, []),
    mk('rec-20', 3, 'st-ayesha', 'আয়েশা', 30, 92, 'সূরা লাইল', 1, 12, 'sabak', 89, 1, []),
    mk('rec-21', 4, 'st-ayesha', 'আয়েশা', 30, 100, 'সূরা আদিয়াত', 1, 11, 'sabqi', 95, 0, []),
  ];
}

export function loadStudents(): Student[] {
  try {
    const raw = localStorage.getItem(KEYS.STUDENTS);
    if (raw) {
      const parsed = JSON.parse(raw) as Student[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback to demo data
  }
  const demo = createDemoStudents();
  saveStudents(demo);
  return demo;
}

export function saveStudents(students: Student[]): void {
  try {
    localStorage.setItem(KEYS.STUDENTS, JSON.stringify(students));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSabakRecords(): SabakRecord[] {
  try {
    const raw = localStorage.getItem(KEYS.RECORDS);
    if (raw) {
      const parsed = JSON.parse(raw) as SabakRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback to demo data
  }
  const demo = createDemoRecords();
  saveSabakRecords(demo);
  return demo;
}

export function saveSabakRecords(records: SabakRecord[]): void {
  try {
    localStorage.setItem(KEYS.RECORDS, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSettings(): MadrasaSettings {
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    if (raw) {
      const parsed = JSON.parse(raw) as MadrasaSettings;
      if (parsed && typeof parsed.madrasaName === 'string') {
        return {
          madrasaName: parsed.madrasaName,
          teacherName: parsed.teacherName ?? DEFAULT_SETTINGS.teacherName,
        };
      }
    }
  } catch {
    // Fallback to defaults
  }
  saveSettings(DEFAULT_SETTINGS);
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
    localStorage.setItem(KEYS.ACTIVE_STUDENT, studentId);
  } catch {
    // Ignore
  }
}
