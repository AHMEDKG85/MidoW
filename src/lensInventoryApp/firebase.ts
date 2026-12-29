import { GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import {
  auth as mainAuth,
  db as mainDb,
  handleFirestoreError as mainHandleFirestoreError,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  isFirestoreUnavailableError,
  markFirestoreQuotaExceeded,
  OperationType as MainOperationType,
} from '../lib/firebase';

export const db = mainDb;
export const auth = mainAuth;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const OperationType = MainOperationType;
export type OperationType = MainOperationType;
export type { FirestoreErrorInfo } from '../lib/firebase';

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  return mainHandleFirestoreError(error, operationType, path);
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (isFirestoreQuotaCooldownActive()) {
    return false;
  }
  try {
    const rawLastSync = typeof window !== 'undefined' ? window.localStorage.getItem('mido_last_sync_at_v1') : null;
    const lastSyncMs = rawLastSync ? Number(rawLastSync) : 0;
    if (lastSyncMs > 0 && Date.now() - lastSyncMs < 30 * 60 * 1000) {
      return true;
    }
  } catch {
    // ignore storage errors
  }
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      getDocFromServer(doc(db, 'test', 'connection')),
      new Promise<never>((_, reject) => {
        timerId = setTimeout(() => reject(new Error('network-timeout')), 10000);
      }),
    ]);
    return true;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return false;
    }
    if (isFirestoreUnavailableError(error)) {
      return false;
    }
    return true;
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}
