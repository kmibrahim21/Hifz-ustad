import { doc, getDoc, setDoc } from 'firebase/firestore';
import type {
  AccountType,
  MadrasaSettings,
  PersonalKhatamState,
  SabakRecord,
  Student,
} from '../types/hifz';
import { auth, db, isFirebaseConfigured } from './firebase';
import { DEFAULT_PERSONAL_KHATAM, DEFAULT_SETTINGS } from './storageService';

export const MAX_CLOUD_RECORDS = 500;
export const MAX_CLOUD_STUDENTS = 500;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface UserCloudProfile {
  uid: string;
  accountType: AccountType;
  fullName: string;
  institutionName: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  lastLoginAt: string;
  updatedAt: string;
}

export interface UserCloudData {
  profile: UserCloudProfile;
  settings: MadrasaSettings;
  students: Student[];
  records: SabakRecord[];
  activeStudentId: string;
  personalKhatam?: PersonalKhatamState;
}

export function isProfileSetupComplete(profile: UserCloudProfile | null | undefined): boolean {
  if (!profile) return false;
  if (profile.accountType === 'madrasa') {
    return Boolean(profile.institutionName.trim() && profile.fullName.trim());
  }
  return Boolean(profile.fullName.trim());
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefinedDeep(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

function sanitizeSettingsForCloud(settings?: Partial<MadrasaSettings> | null): MadrasaSettings {
  return {
    madrasaName:
      typeof settings?.madrasaName === 'string'
        ? settings.madrasaName.slice(0, 200)
        : DEFAULT_SETTINGS.madrasaName,
    teacherName:
      typeof settings?.teacherName === 'string'
        ? settings.teacherName.slice(0, 200)
        : DEFAULT_SETTINGS.teacherName,
    includeAppSignature:
      typeof settings?.includeAppSignature === 'boolean'
        ? settings.includeAppSignature
        : true,
  };
}

function sanitizeStudentsForCloud(students?: Student[] | null): Student[] {
  if (!Array.isArray(students)) return [];
  const seenIds = new Set<string>();
  const result: Student[] = [];
  for (const st of students) {
    if (!st || typeof st.id !== 'string' || !st.id.trim() || typeof st.name !== 'string') {
      continue;
    }
    const id = st.id.trim().slice(0, 128);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    result.push(
      stripUndefinedDeep({
        id,
        name: st.name.trim(),
        jamaat: typeof st.jamaat === 'string' ? st.jamaat.trim() : '',
        currentPara:
          typeof st.currentPara === 'number' && st.currentPara >= 1 && st.currentPara <= 30
            ? Math.floor(st.currentPara)
            : 1,
        completedParas:
          typeof st.completedParas === 'number' && st.completedParas >= 0 && st.completedParas <= 30
            ? Math.floor(st.completedParas)
            : 0,
        ...(typeof st.guardianPhone === 'string' && st.guardianPhone.trim()
          ? { guardianPhone: st.guardianPhone.trim() }
          : {}),
        createdAt: typeof st.createdAt === 'string' ? st.createdAt : new Date().toISOString(),
      }),
    );
    if (result.length >= MAX_CLOUD_STUDENTS) break;
  }
  return result;
}

function sanitizeRecordsForCloud(records?: SabakRecord[] | null): SabakRecord[] {
  if (!Array.isArray(records)) return [];
  const seenIds = new Set<string>();
  const result: SabakRecord[] = [];
  for (const rec of records) {
    if (!rec || typeof rec.id !== 'string' || !rec.id.trim() || typeof rec.studentId !== 'string') {
      continue;
    }
    const id = rec.id.trim().slice(0, 128);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    result.push(stripUndefinedDeep({ ...rec, id }));
    if (result.length >= MAX_CLOUD_RECORDS) break;
  }
  return result;
}

function sanitizeKhatamForCloud(
  khatam?: Partial<PersonalKhatamState> | null,
): PersonalKhatamState | undefined {
  if (!khatam || typeof khatam !== 'object') return undefined;
  return stripUndefinedDeep({
    readerName:
      typeof khatam.readerName === 'string' ? khatam.readerName.slice(0, 200) : '',
    currentSurahId:
      typeof khatam.currentSurahId === 'number' &&
      khatam.currentSurahId >= 1 &&
      khatam.currentSurahId <= 114
        ? Math.floor(khatam.currentSurahId)
        : DEFAULT_PERSONAL_KHATAM.currentSurahId,
    currentAyah:
      typeof khatam.currentAyah === 'number' && khatam.currentAyah >= 0
        ? Math.min(300, Math.floor(khatam.currentAyah))
        : 0,
    hasStarted: Boolean(khatam.hasStarted),
    goalMode: khatam.goalMode === 'weekly' ? 'weekly' : 'daily',
    dailyAyahGoal:
      typeof khatam.dailyAyahGoal === 'number' && khatam.dailyAyahGoal >= 1
        ? Math.min(6236, Math.floor(khatam.dailyAyahGoal))
        : 20,
    weeklyAyahGoal:
      typeof khatam.weeklyAyahGoal === 'number' && khatam.weeklyAyahGoal >= 1
        ? Math.min(6236, Math.floor(khatam.weeklyAyahGoal))
        : 140,
    dailyLog:
      khatam.dailyLog && typeof khatam.dailyLog === 'object' ? khatam.dailyLog : {},
    history: Array.isArray(khatam.history) ? khatam.history.slice(0, 120) : [],
    updatedAt:
      typeof khatam.updatedAt === 'string'
        ? khatam.updatedAt.slice(0, 64)
        : new Date().toISOString(),
  });
}

export function buildCloudPayload(uid: string, data: UserCloudData): UserCloudData {
  const nowIso = new Date().toISOString();
  const accountType: AccountType = data.profile.accountType === 'madrasa' ? 'madrasa' : 'personal';
  const fullName = (data.profile.fullName ?? '').trim().slice(0, 200);
  const institutionName =
    accountType === 'madrasa'
      ? (data.profile.institutionName ?? '').trim().slice(0, 200)
      : '';

  const profile: UserCloudProfile = {
    uid,
    accountType,
    fullName,
    institutionName,
    displayName: data.profile.displayName ? data.profile.displayName.slice(0, 200) : null,
    email: data.profile.email ? data.profile.email.slice(0, 200) : null,
    photoURL: data.profile.photoURL ? data.profile.photoURL.slice(0, 1024) : null,
    lastLoginAt: (data.profile.lastLoginAt || nowIso).slice(0, 64),
    updatedAt: (data.profile.updatedAt || nowIso).slice(0, 64),
  };

  const payload: UserCloudData = {
    profile,
    settings: sanitizeSettingsForCloud(data.settings),
    students: sanitizeStudentsForCloud(data.students),
    records: sanitizeRecordsForCloud(data.records),
    activeStudentId:
      typeof data.activeStudentId === 'string' ? data.activeStudentId.slice(0, 128) : '',
  };

  const sanitizedKhatam = sanitizeKhatamForCloud(data.personalKhatam);
  if (sanitizedKhatam) {
    payload.personalKhatam = sanitizedKhatam;
  }

  return stripUndefinedDeep(payload);
}

export async function fetchUserCloudData(uid: string): Promise<UserCloudData | null> {
  if (!isFirebaseConfigured || !db || !uid) return null;

  const docPath = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;

    const raw = snap.data() as Partial<UserCloudData>;
    const nowIso = new Date().toISOString();
    const students = sanitizeStudentsForCloud(raw.students);
    const records = sanitizeRecordsForCloud(raw.records);
    const settings = sanitizeSettingsForCloud(raw.settings);
    const activeStudentId =
      typeof raw.activeStudentId === 'string' && students.some((s) => s.id === raw.activeStudentId)
        ? raw.activeStudentId
        : (students[0]?.id ?? '');

    const rawAccountType = raw.profile?.accountType;
    const inferredAccountType: AccountType =
      rawAccountType === 'madrasa' || rawAccountType === 'personal'
        ? rawAccountType
        : settings.madrasaName.trim() || students.length > 0
          ? 'madrasa'
          : 'personal';

    const rawFullName =
      typeof raw.profile?.fullName === 'string' ? raw.profile.fullName.trim() : '';
    const fallbackFullName =
      inferredAccountType === 'madrasa'
        ? settings.teacherName.trim() || (typeof raw.profile?.displayName === 'string' ? raw.profile.displayName.trim() : '')
        : (raw.personalKhatam?.readerName?.trim() ?? '') ||
          (typeof raw.profile?.displayName === 'string' ? raw.profile.displayName.trim() : '');

    const rawInstitutionName =
      typeof raw.profile?.institutionName === 'string'
        ? raw.profile.institutionName.trim()
        : '';
    const institutionName =
      inferredAccountType === 'madrasa'
        ? rawInstitutionName || settings.madrasaName.trim()
        : '';

    return {
      profile: {
        uid,
        accountType: inferredAccountType,
        fullName: rawFullName || fallbackFullName,
        institutionName,
        displayName: typeof raw.profile?.displayName === 'string' ? raw.profile.displayName : null,
        email: typeof raw.profile?.email === 'string' ? raw.profile.email : null,
        photoURL: typeof raw.profile?.photoURL === 'string' ? raw.profile.photoURL : null,
        lastLoginAt: typeof raw.profile?.lastLoginAt === 'string' ? raw.profile.lastLoginAt : nowIso,
        updatedAt: typeof raw.profile?.updatedAt === 'string' ? raw.profile.updatedAt : nowIso,
      },
      settings,
      students,
      records,
      activeStudentId,
      ...(raw.personalKhatam ? { personalKhatam: sanitizeKhatamForCloud(raw.personalKhatam) } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveUserCloudData(uid: string, payload: UserCloudData): Promise<void> {
  if (!isFirebaseConfigured || !db || !uid) return;

  const docPath = `users/${uid}`;
  const cleanPayload = buildCloudPayload(uid, payload);

  try {
    await setDoc(doc(db, 'users', uid), cleanPayload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export function formatFirebaseAuthErrorBn(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : String(error ?? '');

  if (code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain')) {
    return 'এই ডোমেইনটি Firebase Console-এর Authorized domains তালিকায় যুক্ত নেই।';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'গুগল লগইন সম্পন্ন হওয়ার আগেই পপআপ বন্ধ হয়ে গেছে।';
  }
  if (code === 'auth/network-request-failed' || message.includes('network')) {
    return 'ইন্টারনেট সংযোগের সমস্যার কারণে গুগল লগইন বা ক্লাউড সিঙ্ক ব্যর্থ হয়েছে।';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Firebase প্রজেক্টে Google Sign-In সক্রিয় করা হয়নি।';
  }
  if (message.includes('Quota exceeded')) {
    return 'দৈনিক ক্লাউড সিঙ্ক সীমা পূর্ণ হয়েছে। আপনার সব তথ্য ফোনের স্থানীয় মেমোরিতে নিরাপদ আছে।';
  }
  if (message.includes('Missing or insufficient permissions') || message.includes('PERMISSION_DENIED')) {
    return 'ক্লাউড ডেটা অ্যাক্সেসের অনুমতি মেলেনি। অনুগ্রহ করে পুনরায় লগইন করে চেষ্টা করুন।';
  }
  return 'গুগল লগইন বা ক্লাউড সিঙ্কে সমস্যা হয়েছে। আপনার সব তথ্য স্থানীয়ভাবে সংরক্ষিত আছে।';
}
