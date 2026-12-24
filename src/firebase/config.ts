import { initializeApp } from 'firebase/app';
import { Auth, getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, Firestore, getDocFromServer, getFirestore } from 'firebase/firestore';
import localFirebaseConfig from 'virtual:firebase-config';
import { BusinessRuleError } from '../types/crm';

function cleanEnv(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

const resolvedConfig = {
  apiKey: cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY) || localFirebaseConfig?.apiKey || '',
  authDomain:
    cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN) || localFirebaseConfig?.authDomain || '',
  projectId:
    cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID) || localFirebaseConfig?.projectId || '',
  storageBucket:
    cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET) ||
    localFirebaseConfig?.storageBucket ||
    '',
  messagingSenderId:
    cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID) ||
    localFirebaseConfig?.messagingSenderId ||
    '',
  appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID) || localFirebaseConfig?.appId || '',
  firestoreDatabaseId:
    cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_ID) ||
    localFirebaseConfig?.firestoreDatabaseId ||
    '',
};

export const isFirebaseConfigured = Boolean(
  resolvedConfig.apiKey &&
    resolvedConfig.authDomain &&
    resolvedConfig.projectId &&
    resolvedConfig.appId
);

const app = isFirebaseConfigured
  ? initializeApp({
      apiKey: resolvedConfig.apiKey,
      authDomain: resolvedConfig.authDomain,
      projectId: resolvedConfig.projectId,
      storageBucket: resolvedConfig.storageBucket,
      messagingSenderId: resolvedConfig.messagingSenderId,
      appId: resolvedConfig.appId,
    })
  : null;

export const db: Firestore | null = app
  ? resolvedConfig.firestoreDatabaseId
    ? getFirestore(app, resolvedConfig.firestoreDatabaseId)
    : getFirestore(app)
  : null;

export const auth: Auth | null = app ? getAuth(app) : null;

export const googleProvider: GoogleAuthProvider | null = app
  ? (() => {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return provider;
    })()
  : null;

export function requireDb(): Firestore {
  if (!db) {
    throw new Error('Cloud database is not configured in this environment.');
  }
  return db;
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
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore operation failed:', operationType);
  throw new Error(JSON.stringify(errInfo));
}

export function toSafeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof BusinessRuleError) {
    return err.message;
  }
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;

  const lower = raw.toLowerCase();
  const currentHost =
    typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : 'this domain';

  if (lower.includes('unauthorized-domain')) {
    return `Domain "${currentHost}" is not authorized for Google sign-in. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (lower.includes('operation-not-allowed')) {
    return 'Google sign-in is disabled for this project. Enable Google under Firebase Console → Authentication → Sign-in method.';
  }
  if (lower.includes('invalid-api-key') || lower.includes('app-not-authorized') || lower.includes('configuration-not-found')) {
    return 'Firebase Web configuration is missing or invalid. Check your VITE_FIREBASE_* environment variables and redeploy.';
  }
  if (lower.includes('database') && (lower.includes('not_found') || lower.includes('does not exist'))) {
    return 'Cloud Firestore database not found. Verify VITE_FIREBASE_DATABASE_ID matches your Firestore database ID.';
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'You do not have permission to perform this action with your current role.';
  }
  if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
    return 'Sign-in was cancelled before completion.';
  }
  if (lower.includes('popup-blocked')) {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (lower.includes('account-exists-with-different-credential')) {
    return 'An account already exists with this email using a different sign-in method.';
  }
  if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Unable to reach Google/Firebase servers. Please check your connection and try again.';
  }
  if (lower.includes('quota')) {
    return 'Database usage quota reached. Please try again later.';
  }
  // Never expose raw FirestoreErrorInfo JSON, internal stack details, or PII in the UI.
  if (raw.trim().startsWith('{') || lower.includes('authinfo') || lower.includes('firebase')) {
    return fallback;
  }
  return raw;
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested || !db) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Unable to connect to the cloud database.');
    }
  }
}
