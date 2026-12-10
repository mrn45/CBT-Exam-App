import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  Firestore,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db: Firestore = (() => {
  try {
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
})();

export const auth = getAuth(app);

export const ACTIVE_FIREBASE_CONFIG = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
};

// Previous database configuration (imported repo source) for one-click migration
export const LEGACY_FIREBASE_CONFIG = {
  projectId: 'balmy-simplicity-c8gvj',
  appId: '1:983351224519:web:15247b21788925941db6e2',
  apiKey: 'AIzaSyAcVQjkuoNs7l6pp5CoocquyE94sKEvXPA',
  authDomain: 'balmy-simplicity-c8gvj.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-1b6df4a6-59f0-4e31-ba5c-cbb301835a73',
  storageBucket: 'balmy-simplicity-c8gvj.firebasestorage.app',
  messagingSenderId: '983351224519',
  measurementId: '',
};

let legacyDbInstance: Firestore | null = null;

/**
 * Lazily initializes a read-only connection to the legacy Firestore database
 * only when the administrator explicitly runs the migration tool.
 */
export function getLegacyDb(): Firestore {
  if (legacyDbInstance) return legacyDbInstance;
  const appName = 'legacy-migration-source';
  const existing = getApps().find((a) => a.name === appName);
  const legacyApp: FirebaseApp = existing || initializeApp(LEGACY_FIREBASE_CONFIG, appName);
  try {
    legacyDbInstance = initializeFirestore(
      legacyApp,
      { experimentalAutoDetectLongPolling: true },
      LEGACY_FIREBASE_CONFIG.firestoreDatabaseId
    );
  } catch {
    legacyDbInstance = getFirestore(legacyApp, LEGACY_FIREBASE_CONFIG.firestoreDatabaseId);
  }
  return legacyDbInstance;
}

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
