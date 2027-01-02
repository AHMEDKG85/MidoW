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

const configuredDatabaseId =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? firebaseConfig.firestoreDatabaseId
    : undefined;

const isBrowserEnv = typeof window !== 'undefined';
const transportOptions = isBrowserEnv
  ? { experimentalAutoDetectLongPolling: true }
  : {};

let firestoreInstance: Firestore;
try {
  firestoreInstance = configuredDatabaseId
    ? initializeFirestore(
        app,
        {
          ...transportOptions,
          localCache: buildSafeFirestoreLocalCache(),
        },
        configuredDatabaseId
      )
    : initializeFirestore(app, {
        ...transportOptions,
        localCache: buildSafeFirestoreLocalCache(),
      });
} catch {
  firestoreInstance = configuredDatabaseId
    ? getFirestore(app, configuredDatabaseId)
    : getFirestore(app);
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
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExceeded();
    console.warn(
      'Firestore quota exceeded:',
      operationType,
      path,
      error instanceof Error ? error.message : String(error)
    );
    throw error instanceof Error ? error : new Error(String(error));
  }
  if (isFirestoreUnavailableError(error)) {
    console.warn(
      'Firestore unavailable/offline:',
      operationType,
      path,
      error instanceof Error ? error.message : String(error)
    );
    throw error instanceof Error ? error : new Error(String(error));
  }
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

const QUOTA_COOLDOWN_STORAGE_KEY = 'mido_firestore_quota_hit_v1';

function getCurrentPacificDayKey(nowMs = Date.now()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(
      new Date(nowMs)
    );
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function markFirestoreQuotaExceeded(nowMs = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      QUOTA_COOLDOWN_STORAGE_KEY,
      JSON.stringify({ atMs: nowMs, pacificDay: getCurrentPacificDayKey(nowMs) })
    );
  } catch {
    // ignore storage errors
  }
}

export const FIRESTORE_QUOTA_CLEARED_EVENT = 'mido-firestore-quota-cleared';

export function clearFirestoreQuotaExceeded(options?: { notify?: boolean }): void {
  if (typeof window === 'undefined') return;
  let hadCooldown = false;
  try {
    hadCooldown = window.localStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY) !== null;
    window.localStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (hadCooldown || options?.notify) {
    try {
      window.dispatchEvent(new CustomEvent(FIRESTORE_QUOTA_CLEARED_EVENT));
    } catch {
      // ignore event dispatch errors
    }
  }
}

export function isFirestoreQuotaCooldownActive(nowMs = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { atMs?: unknown; pacificDay?: unknown };
    const atMs = typeof parsed.atMs === 'number' ? parsed.atMs : 0;
    const day = typeof parsed.pacificDay === 'string' ? parsed.pacificDay : '';
    if (!atMs || day !== getCurrentPacificDayKey(nowMs)) {
      window.localStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function handleFirestoreWriteError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    markFirestoreQuotaExceeded();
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
    msg.includes('free daily read units') ||
    msg.includes('free daily write units')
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
    msg.includes('network-timeout') ||
    msg.includes('انتهت مهلة فحص الاتصال')
  );
}

export function isFirestoreServiceDeniedError(error: unknown): boolean {
  if (!error) return false;
  const obj = typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : {};
  const msg = (
    error instanceof Error
      ? error.message
      : typeof obj.message === 'string'
      ? obj.message
      : String(error)
  ).toLowerCase();
  return (
    msg.includes('permission denied on the service') ||
    msg.includes('cloud firestore api has not been used') ||
    msg.includes('firestore.googleapis.com')
  );
}

export interface ConnectionTestResult {
  status: 'connected' | 'offline' | 'error';
  checkedAt: number;
  latencyMs: number;
  message: string;
}

let inFlightConnectionTest: Promise<ConnectionTestResult> | null = null;

export async function testConnection(options?: { force?: boolean }): Promise<ConnectionTestResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'offline',
      checkedAt: Date.now(),
      latencyMs: 0,
      message: 'العميل يعمل بالوضع المحلي حتى يعود الاتصال بخادم Firestore.',
    };
  }
  if (!options?.force && isFirestoreQuotaCooldownActive()) {
    return {
      status: 'error',
      checkedAt: Date.now(),
      latencyMs: 0,
      message: 'تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ البيانات محفوظة محلياً.',
    };
  }
  if (!options?.force && inFlightConnectionTest) {
    return inFlightConnectionTest;
  }

  const runProbe = async (): Promise<ConnectionTestResult> => {
    const startedAt = Date.now();
    try {
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new Error('انتهت مهلة فحص الاتصال بخادم Firestore'));
        }, 12000);
      });
      try {
        await Promise.race([
          getDocFromServer(doc(db, 'test', 'connection')),
          timeoutPromise,
        ]);
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
      }
      clearFirestoreQuotaExceeded();
      return {
        status: 'connected',
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'تم الاتصال بخادم Cloud Firestore بنجاح.',
      };
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return {
        status: 'error',
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: 'تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ البيانات محفوظة محلياً.',
      };
    }
    if (isFirestoreServiceDeniedError(error)) {
      return {
        status: 'error',
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        message: `خدمة Cloud Firestore غير مفعّلة أو قاعدة البيانات غير مُنشأة في مشروع Firebase (${firebaseConfig.projectId}). افتح Firebase Console > Firestore Database وأنشئ قاعدة البيانات وفعّل Cloud Firestore API ثم انشر firestore.rules.`,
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
  };

  const probe = runProbe().finally(() => {
    if (inFlightConnectionTest === probe) {
      inFlightConnectionTest = null;
    }
  });
  inFlightConnectionTest = probe;
  return probe;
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

