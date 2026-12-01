import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';

interface AppletFirebaseConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
}

const appletConfigModules = import.meta.glob<{ default: AppletFirebaseConfig }>(
  '../../firebase-applet-config.json',
  { eager: true },
);

function readEnvValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isRealValue(value: string): boolean {
  return Boolean(
    value &&
      value !== 'remixed-project-id' &&
      !value.startsWith('MY_') &&
      !value.includes('YOUR_'),
  );
}

function resolveFirebaseConfig(): {
  config: FirebaseOptions | null;
  databaseId?: string;
} {
  const envApiKey = readEnvValue(import.meta.env.VITE_FIREBASE_API_KEY);
  const envProjectId = readEnvValue(import.meta.env.VITE_FIREBASE_PROJECT_ID);

  if (isRealValue(envApiKey) && isRealValue(envProjectId)) {
    const envAuthDomain = readEnvValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN);
    const envStorageBucket = readEnvValue(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET);
    const envMessagingSenderId = readEnvValue(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID);
    const envAppId = readEnvValue(import.meta.env.VITE_FIREBASE_APP_ID);
    const envDatabaseId = readEnvValue(import.meta.env.VITE_FIREBASE_DATABASE_ID);

    return {
      config: {
        apiKey: envApiKey,
        projectId: envProjectId,
        ...(envAuthDomain ? { authDomain: envAuthDomain } : {}),
        ...(envStorageBucket ? { storageBucket: envStorageBucket } : {}),
        ...(envMessagingSenderId ? { messagingSenderId: envMessagingSenderId } : {}),
        ...(envAppId ? { appId: envAppId } : {}),
      },
      databaseId: envDatabaseId || undefined,
    };
  }

  const appletModule = Object.values(appletConfigModules)[0];
  const appletConfig = appletModule?.default;
  if (
    appletConfig &&
    isRealValue(readEnvValue(appletConfig.apiKey)) &&
    isRealValue(readEnvValue(appletConfig.projectId))
  ) {
    return {
      config: {
        apiKey: appletConfig.apiKey,
        authDomain: appletConfig.authDomain,
        projectId: appletConfig.projectId,
        storageBucket: appletConfig.storageBucket,
        messagingSenderId: appletConfig.messagingSenderId,
        appId: appletConfig.appId,
      },
      databaseId: readEnvValue(appletConfig.firestoreDatabaseId) || undefined,
    };
  }

  return { config: null };
}

const resolved = resolveFirebaseConfig();

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let googleProviderInstance: GoogleAuthProvider | null = null;

if (resolved.config) {
  try {
    appInstance = getApps().length > 0 ? getApp() : initializeApp(resolved.config);
    authInstance = getAuth(appInstance);
    googleProviderInstance = new GoogleAuthProvider();
    googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
    dbInstance = resolved.databaseId
      ? getFirestore(appInstance, resolved.databaseId)
      : getFirestore(appInstance);

    const activeDb = dbInstance;
    void (async function testConnection() {
      try {
        await getDocFromServer(doc(activeDb, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error('Please check your Firebase configuration.');
        }
      }
    })();
  } catch (error) {
    console.warn('Firebase initialization skipped:', error);
    appInstance = null;
    authInstance = null;
    dbInstance = null;
    googleProviderInstance = null;
  }
}

export const isFirebaseConfigured: boolean = Boolean(appInstance && authInstance && dbInstance);
export const firebaseApp: FirebaseApp | null = appInstance;
export const auth: Auth | null = authInstance;
export const db: Firestore | null = dbInstance;
export const googleProvider: GoogleAuthProvider | null = googleProviderInstance;
