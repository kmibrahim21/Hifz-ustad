export interface SurahMeta {
  id: number;
  nameBn: string;
  nameAr: string;
  totalVerses: number;
}

export interface JuzMeta {
  juz: number;
  nameBn: string;
  startSurah: number;
  startAyah: number;
  endSurah: number;
  endAyah: number;
}

export const ALL_SURAHS: SurahMeta[] = [
  { id: 1, nameBn: 'সূরা ফাতিহা', nameAr: 'الفاتحة', totalVerses: 7 },
  { id: 2, nameBn: 'সূরা বাকারা', nameAr: 'البقرة', totalVerses: 286 },
  { id: 3, nameBn: 'সূরা আলে ইমরান', nameAr: 'آل عمران', totalVerses: 200 },
  { id: 4, nameBn: 'সূরা নিসা', nameAr: 'النساء', totalVerses: 176 },
  { id: 5, nameBn: 'সূরা মায়িদা', nameAr: 'المائدة', totalVerses: 120 },
  { id: 6, nameBn: 'সূরা আনআম', nameAr: 'الأنعام', totalVerses: 165 },
  { id: 7, nameBn: 'সূরা আরাফ', nameAr: 'الأعراف', totalVerses: 206 },
  { id: 8, nameBn: 'সূরা আনফাল', nameAr: 'الأنفال', totalVerses: 75 },
  { id: 9, nameBn: 'সূরা তাওবা', nameAr: 'التوبة', totalVerses: 129 },
  { id: 10, nameBn: 'সূরা ইউনুস', nameAr: 'يونس', totalVerses: 109 },
  { id: 11, nameBn: 'সূরা হুদ', nameAr: 'هود', totalVerses: 123 },
  { id: 12, nameBn: 'সূরা ইউসুফ', nameAr: 'يوسف', totalVerses: 111 },
  { id: 13, nameBn: 'সূরা রাদ', nameAr: 'الرعد', totalVerses: 43 },
  { id: 14, nameBn: 'সূরা ইবরাহীম', nameAr: 'إبراهيم', totalVerses: 52 },
  { id: 15, nameBn: 'সূরা হিজর', nameAr: 'الحجر', totalVerses: 99 },
  { id: 16, nameBn: 'সূরা নাহল', nameAr: 'النحل', totalVerses: 128 },
  { id: 17, nameBn: 'সূরা বনী ইসরাঈল', nameAr: 'الإسراء', totalVerses: 111 },
  { id: 18, nameBn: 'সূরা কাহফ', nameAr: 'الكهف', totalVerses: 110 },
  { id: 19, nameBn: 'সূরা মারইয়াম', nameAr: 'مريم', totalVerses: 98 },
  { id: 20, nameBn: 'সূরা ত্ব-হা', nameAr: 'طه', totalVerses: 135 },
  { id: 21, nameBn: 'সূরা আম্বিয়া', nameAr: 'الأنبياء', totalVerses: 112 },
  { id: 22, nameBn: 'সূরা হজ্জ', nameAr: 'الحج', totalVerses: 78 },
  { id: 23, nameBn: 'সূরা মুমিনুন', nameAr: 'المؤمنون', totalVerses: 118 },
  { id: 24, nameBn: 'সূরা নূর', nameAr: 'النور', totalVerses: 64 },
  { id: 25, nameBn: 'সূরা ফুরকান', nameAr: 'الفرقان', totalVerses: 77 },
  { id: 26, nameBn: 'সূরা শুআরা', nameAr: 'الشعراء', totalVerses: 227 },
  { id: 27, nameBn: 'সূরা নামল', nameAr: 'النمل', totalVerses: 93 },
  { id: 28, nameBn: 'সূরা কাসাস', nameAr: 'القصص', totalVerses: 88 },
  { id: 29, nameBn: 'সূরা আনকাবুত', nameAr: 'العنكبوت', totalVerses: 69 },
  { id: 30, nameBn: 'সূরা রূম', nameAr: 'الروم', totalVerses: 60 },
  { id: 31, nameBn: 'সূরা লুকমান', nameAr: 'لقمان', totalVerses: 34 },
  { id: 32, nameBn: 'সূরা সাজদাহ', nameAr: 'السجدة', totalVerses: 30 },
  { id: 33, nameBn: 'সূরা আহযাব', nameAr: 'الأحزاب', totalVerses: 73 },
  { id: 34, nameBn: 'সূরা সাবা', nameAr: 'سبإ', totalVerses: 54 },
  { id: 35, nameBn: 'সূরা ফাতির', nameAr: 'فاطر', totalVerses: 45 },
  { id: 36, nameBn: 'সূরা ইয়াসীন', nameAr: 'يس', totalVerses: 83 },
  { id: 37, nameBn: 'সূরা সাফফাত', nameAr: 'الصافات', totalVerses: 182 },
  { id: 38, nameBn: 'সূরা ছোয়াদ', nameAr: 'ص', totalVerses: 88 },
  { id: 39, nameBn: 'সূরা যুমার', nameAr: 'الزمر', totalVerses: 75 },
  { id: 40, nameBn: 'সূরা মুমিন (গাফির)', nameAr: 'غافر', totalVerses: 85 },
  { id: 41, nameBn: 'সূরা হা-মীম সাজদাহ', nameAr: 'فصلت', totalVerses: 54 },
  { id: 42, nameBn: 'সূরা শূরা', nameAr: 'الشورى', totalVerses: 53 },
  { id: 43, nameBn: 'সূরা যুখরুফ', nameAr: 'الزخرف', totalVerses: 89 },
  { id: 44, nameBn: 'সূরা দুখান', nameAr: 'الدخان', totalVerses: 59 },
  { id: 45, nameBn: 'সূরা জাসিয়া', nameAr: 'الجاثية', totalVerses: 37 },
  { id: 46, nameBn: 'সূরা আহকাফ', nameAr: 'الأحقاف', totalVerses: 35 },
  { id: 47, nameBn: 'সূরা মুহাম্মাদ', nameAr: 'محمد', totalVerses: 38 },
  { id: 48, nameBn: 'সূরা ফাতহ', nameAr: 'الفتح', totalVerses: 29 },
  { id: 49, nameBn: 'সূরা হুজুরাত', nameAr: 'الحجرات', totalVerses: 18 },
  { id: 50, nameBn: 'সূরা ক্বাফ', nameAr: 'ق', totalVerses: 45 },
  { id: 51, nameBn: 'সূরা যারিয়াত', nameAr: 'الذاريات', totalVerses: 60 },
  { id: 52, nameBn: 'সূরা তূর', nameAr: 'الطور', totalVerses: 49 },
  { id: 53, nameBn: 'সূরা নাজম', nameAr: 'النجم', totalVerses: 62 },
  { id: 54, nameBn: 'সূরা ক্বামার', nameAr: 'القمر', totalVerses: 55 },
  { id: 55, nameBn: 'সূরা রহমান', nameAr: 'الرحمن', totalVerses: 78 },
  { id: 56, nameBn: 'সূরা ওয়াকিয়া', nameAr: 'الواقعة', totalVerses: 96 },
  { id: 57, nameBn: 'সূরা হাদীদ', nameAr: 'الحديد', totalVerses: 29 },
  { id: 58, nameBn: 'সূরা মুজাদালাহ', nameAr: 'المجادلة', totalVerses: 22 },
  { id: 59, nameBn: 'সূরা হাশর', nameAr: 'الحشر', totalVerses: 24 },
  { id: 60, nameBn: 'সূরা মুমতাহিনাহ', nameAr: 'الممتحنة', totalVerses: 13 },
  { id: 61, nameBn: 'সূরা ছফ', nameAr: 'الصف', totalVerses: 14 },
  { id: 62, nameBn: 'সূরা জুমুআ', nameAr: 'الجمعة', totalVerses: 11 },
  { id: 63, nameBn: 'সূরা মুনাফিকুন', nameAr: 'المنافقون', totalVerses: 11 },
  { id: 64, nameBn: 'সূরা তাগাবুন', nameAr: 'التغابن', totalVerses: 18 },
  { id: 65, nameBn: 'সূরা তালাক', nameAr: 'الطلاق', totalVerses: 12 },
  { id: 66, nameBn: 'সূরা তাহরীম', nameAr: 'التحريم', totalVerses: 12 },
  { id: 67, nameBn: 'সূরা মুলক', nameAr: 'الملك', totalVerses: 30 },
  { id: 68, nameBn: 'সূরা ক্বলাম', nameAr: 'القلم', totalVerses: 52 },
  { id: 69, nameBn: 'সূরা হাক্কাহ', nameAr: 'الحاقة', totalVerses: 52 },
  { id: 70, nameBn: 'সূরা মাআরিজ', nameAr: 'المعارج', totalVerses: 44 },
  { id: 71, nameBn: 'সূরা নূহ', nameAr: 'نوح', totalVerses: 28 },
  { id: 72, nameBn: 'সূরা জিন', nameAr: 'الجن', totalVerses: 28 },
  { id: 73, nameBn: 'সূরা মুযযাম্মিল', nameAr: 'المزمل', totalVerses: 20 },
  { id: 74, nameBn: 'সূরা মুদ্দাসসির', nameAr: 'المدثر', totalVerses: 56 },
  { id: 75, nameBn: 'সূরা ক্বিয়ামাহ', nameAr: 'القيامة', totalVerses: 40 },
  { id: 76, nameBn: 'সূরা দাহর (ইনসান)', nameAr: 'الإنسان', totalVerses: 31 },
  { id: 77, nameBn: 'সূরা মুরসালাত', nameAr: 'المرسلات', totalVerses: 50 },
  { id: 78, nameBn: 'সূরা নাবা', nameAr: 'النبإ', totalVerses: 40 },
  { id: 79, nameBn: 'সূরা নাযিআত', nameAr: 'النازعات', totalVerses: 46 },
  { id: 80, nameBn: 'সূরা আবাসা', nameAr: 'عبس', totalVerses: 42 },
  { id: 81, nameBn: 'সূরা তাকবীর', nameAr: 'التكوير', totalVerses: 29 },
  { id: 82, nameBn: 'সূরা ইনফিতার', nameAr: 'الإنفطار', totalVerses: 19 },
  { id: 83, nameBn: 'সূরা মুতাফফিফীন', nameAr: 'المطففين', totalVerses: 36 },
  { id: 84, nameBn: 'সূরা ইনশিকাক', nameAr: 'الإنشقاق', totalVerses: 25 },
  { id: 85, nameBn: 'সূরা বুরূজ', nameAr: 'البروج', totalVerses: 22 },
  { id: 86, nameBn: 'সূরা তারিক', nameAr: 'الطارق', totalVerses: 17 },
  { id: 87, nameBn: 'সূরা আলা', nameAr: 'الأعلى', totalVerses: 19 },
  { id: 88, nameBn: 'সূরা গাশিয়াহ', nameAr: 'الغاشية', totalVerses: 26 },
  { id: 89, nameBn: 'সূরা ফাজর', nameAr: 'الفجر', totalVerses: 30 },
  { id: 90, nameBn: 'সূরা বালাদ', nameAr: 'البلد', totalVerses: 20 },
  { id: 91, nameBn: 'সূরা শামস', nameAr: 'الشمس', totalVerses: 15 },
  { id: 92, nameBn: 'সূরা লাইল', nameAr: 'الليل', totalVerses: 21 },
  { id: 93, nameBn: 'সূরা দুহা', nameAr: 'الضحى', totalVerses: 11 },
  { id: 94, nameBn: 'সূরা ইনশিরাহ', nameAr: 'الشرح', totalVerses: 8 },
  { id: 95, nameBn: 'সূরা তীন', nameAr: 'التين', totalVerses: 8 },
  { id: 96, nameBn: 'সূরা আলাক', nameAr: 'العلق', totalVerses: 19 },
  { id: 97, nameBn: 'সূরা ক্বদর', nameAr: 'القدر', totalVerses: 5 },
  { id: 98, nameBn: 'সূরা বাইয়িনাহ', nameAr: 'البينة', totalVerses: 8 },
  { id: 99, nameBn: 'সূরা যিলযাল', nameAr: 'الزلزلة', totalVerses: 8 },
  { id: 100, nameBn: 'সূরা আদিয়াত', nameAr: 'العاديات', totalVerses: 11 },
  { id: 101, nameBn: 'সূরা কারিআহ', nameAr: 'القارعة', totalVerses: 11 },
  { id: 102, nameBn: 'সূরা তাকাসুর', nameAr: 'التكاثر', totalVerses: 8 },
  { id: 103, nameBn: 'সূরা আসর', nameAr: 'العصر', totalVerses: 3 },
  { id: 104, nameBn: 'সূরা হুমাযাহ', nameAr: 'الهمزة', totalVerses: 9 },
  { id: 105, nameBn: 'সূরা ফীল', nameAr: 'الفيل', totalVerses: 5 },
  { id: 106, nameBn: 'সূরা কুরাইশ', nameAr: 'قريش', totalVerses: 4 },
  { id: 107, nameBn: 'সূরা মাঊন', nameAr: 'الماعون', totalVerses: 7 },
  { id: 108, nameBn: 'সূরা কাউসার', nameAr: 'الكوثر', totalVerses: 3 },
  { id: 109, nameBn: 'সূরা কাফিরুন', nameAr: 'الكافرون', totalVerses: 6 },
  { id: 110, nameBn: 'সূরা নাসর', nameAr: 'النصر', totalVerses: 3 },
  { id: 111, nameBn: 'সূরা লাহাব', nameAr: 'المسد', totalVerses: 5 },
  { id: 112, nameBn: 'সূরা ইখলাস', nameAr: 'الإخلاص', totalVerses: 4 },
  { id: 113, nameBn: 'সূরা ফালাক', nameAr: 'الفلق', totalVerses: 5 },
  { id: 114, nameBn: 'সূরা নাস', nameAr: 'الناس', totalVerses: 6 },
];

export const ALL_JUZ: JuzMeta[] = [
  { juz: 1, nameBn: 'আলিফ-লাম-মীম', startSurah: 1, startAyah: 1, endSurah: 2, endAyah: 141 },
  { juz: 2, nameBn: 'সায়াকূলু', startSurah: 2, startAyah: 142, endSurah: 2, endAyah: 252 },
  { juz: 3, nameBn: 'তিলকার রুসুলু', startSurah: 2, startAyah: 253, endSurah: 3, endAyah: 92 },
  { juz: 4, nameBn: 'লান তানালু', startSurah: 3, startAyah: 93, endSurah: 4, endAyah: 23 },
  { juz: 5, nameBn: 'ওয়াল মুহসানাত', startSurah: 4, startAyah: 24, endSurah: 4, endAyah: 147 },
  { juz: 6, nameBn: 'লা ইউহিব্বুল্লাহু', startSurah: 4, startAyah: 148, endSurah: 5, endAyah: 81 },
  { juz: 7, nameBn: 'ওয়া ইযা সামিউ', startSurah: 5, startAyah: 82, endSurah: 6, endAyah: 110 },
  { juz: 8, nameBn: 'ওয়া লাউ আন্নানা', startSurah: 6, startAyah: 111, endSurah: 7, endAyah: 87 },
  { juz: 9, nameBn: 'কালাল মালাউ', startSurah: 7, startAyah: 88, endSurah: 8, endAyah: 40 },
  { juz: 10, nameBn: 'ওয়ালামু', startSurah: 8, startAyah: 41, endSurah: 9, endAyah: 92 },
  { juz: 11, nameBn: 'ইয়াতাজিরূন', startSurah: 9, startAyah: 93, endSurah: 11, endAyah: 5 },
  { juz: 12, nameBn: 'ওয়া মা মিন দাব্বাহ', startSurah: 11, startAyah: 6, endSurah: 12, endAyah: 52 },
  { juz: 13, nameBn: 'ওয়া মা উবাররিউ', startSurah: 12, startAyah: 53, endSurah: 14, endAyah: 52 },
  { juz: 14, nameBn: 'রুবামা', startSurah: 15, startAyah: 1, endSurah: 16, endAyah: 128 },
  { juz: 15, nameBn: 'সুবহানাল্লাযী', startSurah: 17, startAyah: 1, endSurah: 18, endAyah: 74 },
  { juz: 16, nameBn: 'কালা আলাম', startSurah: 18, startAyah: 75, endSurah: 20, endAyah: 135 },
  { juz: 17, nameBn: 'ইক্বতারাবা', startSurah: 21, startAyah: 1, endSurah: 22, endAyah: 78 },
  { juz: 18, nameBn: 'ক্বাদ আফলাহা', startSurah: 23, startAyah: 1, endSurah: 25, endAyah: 20 },
  { juz: 19, nameBn: 'ওয়া কালাল্লাযীনা', startSurah: 25, startAyah: 21, endSurah: 27, endAyah: 55 },
  { juz: 20, nameBn: 'আম্মান খালাক্বা', startSurah: 27, startAyah: 56, endSurah: 29, endAyah: 45 },
  { juz: 21, nameBn: 'উতলু মা উহিয়া', startSurah: 29, startAyah: 46, endSurah: 33, endAyah: 30 },
  { juz: 22, nameBn: 'ওয়া মাইয়াক্বনুত', startSurah: 33, startAyah: 31, endSurah: 36, endAyah: 27 },
  { juz: 23, nameBn: 'ওয়া মা লিইয়া', startSurah: 36, startAyah: 28, endSurah: 39, endAyah: 31 },
  { juz: 24, nameBn: 'ফামান আযলামু', startSurah: 39, startAyah: 32, endSurah: 41, endAyah: 46 },
  { juz: 25, nameBn: 'ইলাইহি ইউরাদ্দু', startSurah: 41, startAyah: 47, endSurah: 45, endAyah: 37 },
  { juz: 26, nameBn: 'হা-মীম', startSurah: 46, startAyah: 1, endSurah: 51, endAyah: 30 },
  { juz: 27, nameBn: 'কালা ফামা খাত্ববুকুম', startSurah: 51, startAyah: 31, endSurah: 57, endAyah: 29 },
  { juz: 28, nameBn: 'ক্বাদ সামিআ', startSurah: 58, startAyah: 1, endSurah: 66, endAyah: 12 },
  { juz: 29, nameBn: 'তাবারাকাল্লাযী', startSurah: 67, startAyah: 1, endSurah: 77, endAyah: 50 },
  { juz: 30, nameBn: 'আম্মা ইয়াতাসাআলূন', startSurah: 78, startAyah: 1, endSurah: 114, endAyah: 6 },
];

export function getSurahMeta(id: number): SurahMeta {
  return ALL_SURAHS.find((s) => s.id === id) ?? ALL_SURAHS[0];
}

export function getJuzMeta(juz: number): JuzMeta {
  return ALL_JUZ.find((j) => j.juz === juz) ?? ALL_JUZ[0];
}

export function getSurahsInJuz(juz: number): SurahMeta[] {
  const meta = getJuzMeta(juz);
  return ALL_SURAHS.filter((s) => s.id >= meta.startSurah && s.id <= meta.endSurah);
}

export function getJuzForSurahAyah(surahId: number, ayahNum: number): number {
  for (const j of ALL_JUZ) {
    const afterStart =
      surahId > j.startSurah || (surahId === j.startSurah && ayahNum >= j.startAyah);
    const beforeEnd =
      surahId < j.endSurah || (surahId === j.endSurah && ayahNum <= j.endAyah);
    if (afterStart && beforeEnd) return j.juz;
  }
  return 30;
}

export interface QuranProgressCompletion {
  completedAyahs: number;
  totalAyahs: number;
  percent: number;
}

export function getJuzTotalAyahs(juz: number): number {
  const meta = getJuzMeta(juz);
  let total = 0;
  for (let s = meta.startSurah; s <= meta.endSurah; s++) {
    const surah = getSurahMeta(s);
    const startAyah = s === meta.startSurah ? meta.startAyah : 1;
    const endAyah = s === meta.endSurah ? meta.endAyah : surah.totalVerses;
    total += Math.max(0, endAyah - startAyah + 1);
  }
  return total;
}

export function isSurahAyahRangeInJuz(
  juz: number,
  surahId: number,
  ayahFrom: number,
  ayahTo: number,
): boolean {
  const meta = getJuzMeta(juz);
  const safeFrom = Math.min(ayahFrom, ayahTo);
  const safeTo = Math.max(ayahFrom, ayahTo);
  const startsBeforeOrAtJuzEnd =
    surahId < meta.endSurah || (surahId === meta.endSurah && safeFrom <= meta.endAyah);
  const endsAfterOrAtJuzStart =
    surahId > meta.startSurah || (surahId === meta.startSurah && safeTo >= meta.startAyah);
  return startsBeforeOrAtJuzEnd && endsAfterOrAtJuzStart;
}

export function getSurahCompletionFromSabak(
  surahId: number,
  ayahTo: number,
): QuranProgressCompletion {
  const surah = getSurahMeta(surahId);
  const totalAyahs = surah.totalVerses;
  const completedAyahs = Math.max(0, Math.min(totalAyahs, Math.floor(ayahTo)));
  const percent = totalAyahs > 0 ? Math.min(100, Math.round((completedAyahs / totalAyahs) * 100)) : 0;
  return { completedAyahs, totalAyahs, percent };
}

export function getJuzCompletionFromSabak(
  juz: number,
  surahId: number,
  ayahTo: number,
): QuranProgressCompletion {
  const meta = getJuzMeta(juz);
  const totalAyahs = getJuzTotalAyahs(juz);
  if (totalAyahs <= 0) {
    return { completedAyahs: 0, totalAyahs: 0, percent: 0 };
  }

  const safeAyahTo = Math.max(0, Math.floor(ayahTo));
  const beforeJuzStart =
    surahId < meta.startSurah || (surahId === meta.startSurah && safeAyahTo < meta.startAyah);
  if (beforeJuzStart) {
    return { completedAyahs: 0, totalAyahs, percent: 0 };
  }

  const atOrAfterJuzEnd =
    surahId > meta.endSurah || (surahId === meta.endSurah && safeAyahTo >= meta.endAyah);
  if (atOrAfterJuzEnd) {
    return { completedAyahs: totalAyahs, totalAyahs, percent: 100 };
  }

  let completedAyahs = 0;
  for (let s = meta.startSurah; s <= surahId; s++) {
    const surah = getSurahMeta(s);
    const startAyah = s === meta.startSurah ? meta.startAyah : 1;
    const maxEndAyah = s === meta.endSurah ? meta.endAyah : surah.totalVerses;
    const effectiveEnd = s === surahId ? Math.min(maxEndAyah, safeAyahTo) : maxEndAyah;
    completedAyahs += Math.max(0, effectiveEnd - startAyah + 1);
  }

  const clampedCompleted = Math.min(totalAyahs, completedAyahs);
  const percent = Math.min(100, Math.round((clampedCompleted / totalAyahs) * 100));
  return { completedAyahs: clampedCompleted, totalAyahs, percent };
}

export const TOTAL_QURAN_AYAHS = ALL_SURAHS.reduce((sum, s) => sum + s.totalVerses, 0);

export function getQuranCumulativeAyahIndex(surahId: number, ayah: number): number {
  const safeSurah = Math.max(1, Math.min(114, Math.floor(surahId)));
  const surahMeta = getSurahMeta(safeSurah);
  const safeAyah = Math.max(0, Math.min(surahMeta.totalVerses, Math.floor(ayah)));
  let total = 0;
  for (const s of ALL_SURAHS) {
    if (s.id < safeSurah) {
      total += s.totalVerses;
    } else if (s.id === safeSurah) {
      total += safeAyah;
      break;
    }
  }
  return Math.max(0, Math.min(TOTAL_QURAN_AYAHS, total));
}

export function getFullQuranCompletion(
  surahId: number,
  ayah: number,
  hasStarted: boolean,
): QuranProgressCompletion {
  if (!hasStarted || (surahId <= 1 && ayah <= 0)) {
    return { completedAyahs: 0, totalAyahs: TOTAL_QURAN_AYAHS, percent: 0 };
  }
  const completedAyahs = getQuranCumulativeAyahIndex(surahId, ayah);
  const percent =
    TOTAL_QURAN_AYAHS > 0
      ? Math.min(100, Math.round((completedAyahs / TOTAL_QURAN_AYAHS) * 100))
      : 0;
  return { completedAyahs, totalAyahs: TOTAL_QURAN_AYAHS, percent };
}

export function getNextKhatamRange(
  lastSurahId: number,
  lastAyah: number,
  hasStarted: boolean,
  batchSize = 5,
): { para: number; surahId: number; ayahFrom: number; ayahTo: number } {
  const safeBatch = Math.max(1, Math.min(20, Math.floor(batchSize)));
  if (!hasStarted || (lastSurahId <= 1 && lastAyah <= 0)) {
    const first = getSurahMeta(1);
    return {
      para: 1,
      surahId: 1,
      ayahFrom: 1,
      ayahTo: Math.min(safeBatch, first.totalVerses),
    };
  }

  const safeSurahId = Math.max(1, Math.min(114, Math.floor(lastSurahId)));
  const currentSurah = getSurahMeta(safeSurahId);
  const safeAyah = Math.max(0, Math.min(currentSurah.totalVerses, Math.floor(lastAyah)));

  if (safeAyah < currentSurah.totalVerses) {
    const ayahFrom = safeAyah + 1;
    const ayahTo = Math.min(currentSurah.totalVerses, ayahFrom + safeBatch - 1);
    return {
      para: getJuzForSurahAyah(safeSurahId, ayahFrom),
      surahId: safeSurahId,
      ayahFrom,
      ayahTo,
    };
  }

  if (safeSurahId < 114) {
    const nextSurah = getSurahMeta(safeSurahId + 1);
    const ayahFrom = 1;
    const ayahTo = Math.min(nextSurah.totalVerses, safeBatch);
    return {
      para: getJuzForSurahAyah(nextSurah.id, ayahFrom),
      surahId: nextSurah.id,
      ayahFrom,
      ayahTo,
    };
  }

  // Already reached end of Surah An-Nas (114:6): start fresh from Surah Fatiha
  const first = getSurahMeta(1);
  return {
    para: 1,
    surahId: 1,
    ayahFrom: 1,
    ayahTo: Math.min(safeBatch, first.totalVerses),
  };
}


