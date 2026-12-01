import type {
  MadrasaSettings,
  RecitationEvaluation,
  SabakRecord,
  SabakType,
  Student,
} from '../types/hifz';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toBnDigits(input: number | string): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function toArabicDigits(input: number | string): string {
  return String(input).replace(/\d/g, (d) => AR_DIGITS[Number(d)] ?? d);
}

export const SABAK_TYPE_LABELS: Record<SabakType, { label: string; subtitle: string }> = {
  sabak: { label: 'সবক', subtitle: 'নতুন পড়া' },
  sabqi: { label: 'সবক্বী', subtitle: 'সদ্য মুখস্থ দোহরানো' },
  manzil: { label: 'মানযিল', subtitle: 'পুরনো পারা দোহরানো' },
};

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOffsetDateKey(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalDateKey(d);
}

export function getLastNDaysKeys(n: number): string[] {
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    keys.push(getOffsetDateKey(i));
  }
  return keys;
}

const BN_MONTHS = [
  'জানু',
  'ফেব্রু',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টে',
  'অক্টো',
  'নভে',
  'ডিসে',
];

const BN_WEEKDAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

export function formatBnDate(dateKey: string): string {
  const today = getLocalDateKey();
  const yesterday = getOffsetDateKey(1);
  if (dateKey === today) return 'আজ';
  if (dateKey === yesterday) return 'গতকাল';

  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return toBnDigits(dateKey);
  const [, m, d] = parts;
  return `${toBnDigits(d)} ${BN_MONTHS[(m - 1) % 12] ?? ''}`;
}

export function formatBnShortWeekday(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return BN_WEEKDAYS_SHORT[dt.getDay()] ?? '';
}

export function calculateStreak(records: SabakRecord[], studentId: string): number {
  const dates = new Set(records.filter((r) => r.studentId === studentId).map((r) => r.date));
  if (dates.size === 0) return 0;

  let streak = 0;
  let offset = 0;
  // If student hasn't submitted today yet, allow streak to count up to yesterday
  if (!dates.has(getOffsetDateKey(0))) {
    offset = 1;
  }
  while (dates.has(getOffsetDateKey(offset))) {
    streak++;
    offset++;
  }
  return streak;
}

export function calculateWeeklyActiveDays(records: SabakRecord[], studentId: string): number {
  const last7 = new Set(getLastNDaysKeys(7));
  const studentDates = new Set(
    records
      .filter((r) => r.studentId === studentId && last7.has(r.date))
      .map((r) => r.date),
  );
  return studentDates.size;
}

const APP_REPORT_SIGNATURE = '\n— হিফজ এআই উস্তাদ · tech.deenora.app';

export function buildDailyWhatsAppReport(
  student: Student,
  record: SabakRecord | undefined,
  settings: MadrasaSettings,
): string {
  const madrasa = settings.madrasaName.trim() || 'হিফজ মাদ্রাসা';
  const teacher = settings.teacherName.trim() || 'উস্তাদ';
  const signature = settings.includeAppSignature !== false ? APP_REPORT_SIGNATURE : '';

  if (!record) {
    return `আসসালামু আলাইকুম, আপনার সন্তান ${student.name} আজ এখনো সবক জমা দেয়নি। বাসায় একটু তিলাওয়াতের তাগিদ দেওয়ার অনুরোধ রইল।\n— ${teacher}, ${madrasa}${signature}`;
  }

  const sabakLabel = SABAK_TYPE_LABELS[record.sabakType].label;
  const ayahRange =
    record.ayahFrom === record.ayahTo
      ? `${toBnDigits(record.ayahFrom)} নং আয়াত`
      : `${toBnDigits(record.ayahFrom)}-${toBnDigits(record.ayahTo)} আয়াত`;

  const remark =
    record.score >= 85
      ? 'মাশাআল্লাহ, পড়া খুব ভালো হয়েছে।'
      : record.score >= 70
        ? 'পড়া মোটামুটি ভালো, আরও একটু অনুশীলন করলে সুন্দর হবে।'
        : 'এই অংশে কিছু ভুল হয়েছে, বাসায় আবার দোহরানো প্রয়োজন।';

  return `আসসালামু আলাইকুম, আপনার সন্তান ${student.name} আজ ${record.surahNameBn} ${ayahRange} ${sabakLabel} দিয়েছে, নম্বর ${toBnDigits(record.score)}/১০০। ${remark}\n— ${teacher}, ${madrasa}${signature}`;
}

export function buildWeeklyWhatsAppReport(
  student: Student,
  records: SabakRecord[],
  settings: MadrasaSettings,
): string {
  const madrasa = settings.madrasaName.trim() || 'হিফজ মাদ্রাসা';
  const teacher = settings.teacherName.trim() || 'উস্তাদ';
  const signature = settings.includeAppSignature !== false ? APP_REPORT_SIGNATURE : '';
  const last7 = new Set(getLastNDaysKeys(7));
  const weekRecords = records.filter((r) => r.studentId === student.id && last7.has(r.date));

  if (weekRecords.length === 0) {
    return `আসসালামু আলাইকুম, ${madrasa} থেকে সাপ্তাহিক রিপোর্ট:\nছাত্র: ${student.name} (${student.jamaat})\nগত ৭ দিনে কোনো সবক জমা পড়েনি। অনুগ্রহ করে নিয়মিত পড়ার খোঁজ নেবেন।\n— ${teacher}${signature}`;
  }

  const avgScore = Math.round(
    weekRecords.reduce((sum, r) => sum + r.score, 0) / weekRecords.length,
  );
  const activeDays = new Set(weekRecords.map((r) => r.date)).size;
  const latest = weekRecords[0];
  const latestRange =
    latest.ayahFrom === latest.ayahTo
      ? `${toBnDigits(latest.ayahFrom)} নং আয়াত`
      : `${toBnDigits(latest.ayahFrom)}-${toBnDigits(latest.ayahTo)} আয়াত`;

  return [
    `আসসালামু আলাইকুম, আপনার সন্তান ${student.name}-এর সাপ্তাহিক হিফজ রিপোর্ট:`,
    `• বর্তমান পারা: ${toBnDigits(student.currentPara)} (সম্পন্ন: ${toBnDigits(student.completedParas)} পারা)`,
    `• গত ৭ দিনে উপস্থিতি: ${toBnDigits(activeDays)}/৭ দিন (মোট ${toBnDigits(weekRecords.length)}টি পড়া)`,
    `• গড় নম্বর: ${toBnDigits(avgScore)}/১০০`,
    `• সর্বশেষ পড়া: ${latest.surahNameBn} ${latestRange} (${SABAK_TYPE_LABELS[latest.sabakType].label}, নম্বর ${toBnDigits(latest.score)}/১০০)`,
    `— ${teacher}, ${madrasa}`,
  ].join('\n') + signature;
}

export function formatBangladeshWhatsAppPhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01')) {
    return `88${digits}`;
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `880${digits}`;
  }
  return digits;
}

export function buildWhatsAppShareUrl(message: string, phone?: string): string {
  const formattedPhone = formatBangladeshWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return formattedPhone
    ? `https://wa.me/${formattedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildStudentRecitationWhatsAppReport(params: {
  studentName?: string;
  surahNameBn: string;
  ayahFrom?: number;
  ayahTo?: number;
  sabakTypeLabel?: string;
  evaluation: RecitationEvaluation;
}): string {
  const { studentName, surahNameBn, ayahFrom, ayahTo, sabakTypeLabel, evaluation } = params;
  const ayahRange =
    typeof ayahFrom === 'number' && typeof ayahTo === 'number'
      ? ayahFrom === ayahTo
        ? `${toBnDigits(ayahFrom)} নং আয়াত`
        : `${toBnDigits(ayahFrom)}–${toBnDigits(ayahTo)} আয়াত`
      : '';
  const weakList =
    evaluation.weakAyahNumbers.length > 0
      ? evaluation.weakAyahNumbers.map((n) => `${toBnDigits(n)}`).join(', ') + ' নং আয়াত'
      : 'নেই';

  const lines = [
    'আসসালামু আলাইকুম উস্তাদ,',
    studentName ? `ছাত্র: ${studentName}` : '',
    `তিলাওয়াত: ${surahNameBn}${ayahRange ? ` (${ayahRange})` : ''}${sabakTypeLabel ? ` · ${sabakTypeLabel}` : ''}`,
    `নম্বর: ${toBnDigits(evaluation.score)}/১০০ (সঠিক ${toBnDigits(evaluation.correctWords)}/${toBnDigits(evaluation.totalWords)} শব্দ, ভুল ${toBnDigits(evaluation.mistakesCount)}টি)`,
    `দুর্বল আয়াত: ${weakList}`,
  ].filter(Boolean);

  return lines.join('\n');
}

