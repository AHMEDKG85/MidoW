import { GoogleAuthProvider } from 'firebase/auth';
import {
  auth as mainAuth,
  db as mainDb,
  handleFirestoreError as mainHandleFirestoreError,
  isFirestoreQuotaCooldownActive,
  OperationType as MainOperationType,
  testConnection as mainTestConnection,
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
  const result = await mainTestConnection();
  return result.status === 'connected';
}
