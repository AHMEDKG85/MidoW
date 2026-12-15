import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { buildSafeFirestoreLocalCache } from './firestoreCache';

const app = initializeApp(firebaseConfig);

let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      localCache: buildSafeFirestoreLocalCache(),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;
export const auth = getAuth(app);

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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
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

export const FIRESTORE_QUOTA_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

export function handleFirestoreWriteError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    const quotaErr = new Error(
      'تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يعمل التطبيق محلياً حتى إعادة تعيين الحصة.'
    ) as Error & { code?: string };
    quotaErr.code = 'resource-exhausted';
    throw quotaErr;
  }
  if (isFirestoreUnavailableError(error)) {
    const offlineErr = new Error(
      'تعذر الوصول إلى خادم Firestore حالياً؛ تم حفظ التغييرات محلياً.'
    ) as Error & { code?: string };
    offlineErr.code = 'unavailable';
    throw offlineErr;
  }
  handleFirestoreError(error, operationType, path);
}

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const obj = typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const code = String(obj.code ?? '').toLowerCase();
  const msg = (
    error instanceof Error
      ? error.message
      : typeof obj.message === 'string'
      ? obj.message
      : String(error)
  ).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code.endsWith('/resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily read units')
  );
}

export function isFirestoreUnavailableError(error: unknown): boolean {
  if (!error) return false;
  const obj = typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const code = String(obj.code ?? '').toLowerCase();
  const msg = (
    error instanceof Error
      ? error.message
      : typeof obj.message === 'string'
      ? obj.message
      : String(error)
  ).toLowerCase();
  return (
    code === 'unavailable' ||
    code.endsWith('/unavailable') ||
    msg.includes('[code=unavailable]') ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('انتهت مهلة فحص الاتصال')
  );
}

export interface ConnectionTestResult {
  status: 'connected' | 'offline' | 'error';
  checkedAt: number;
  latencyMs: number;
  message: string;
}

export async function testConnection(): Promise<ConnectionTestResult> {
  const startedAt = Date.now();
  try {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = setTimeout(() => {
        reject(new Error('انتهت مهلة فحص الاتصال بخادم Firestore'));
      }, 6000);
    });
    try {
      await Promise.race([
        getDocFromServer(doc(db, 'test', 'connection')),
        timeoutPromise,
      ]);
    } finally {
      if (timerId !== undefined) clearTimeout(timerId);
    }
    return {
      status: 'connected',
      checkedAt: Date.now(),
      latencyMs: Math.max(0, Date.now() - startedAt),
      message: 'تم الاتصال بخادم Cloud Firestore بنجاح.',
    };
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    if (isFirestoreQuotaError(error)) {
      return {
        status: 'error',
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ البيانات محفوظة محلياً.',
      };
    }
    if (isFirestoreUnavailableError(error)) {
      console.warn('Firestore connection check: operating in offline mode until backend responds.');
      return {
        status: 'offline',
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'العميل يعمل بالوضع المحلي حتى يعود الاتصال بخادم Firestore.',
      };
    }
    return {
      status: 'error',
      checkedAt: Date.now(),
      latencyMs: Math.max(0, Date.now() - startedAt),
      message: rawMsg,
    };
  }
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function authenticatedOperationsFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const user = auth.currentUser;
  const headers = new Headers(init.headers);
  if (user) {
    try {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers.set('Authorization', `Bearer ${idToken}`);
      }
    } catch {
      // Fall through cleanly; server rejects missing credentials with 401
    }
  }
  return fetch(input, { ...init, headers });
}

