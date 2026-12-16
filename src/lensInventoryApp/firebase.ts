import { GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer } from 'firebase/firestore';
import {
  auth as mainAuth,
  db as mainDb,
  handleFirestoreError as mainHandleFirestoreError,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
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
    await Promise.race([
      getDocFromServer(doc(db, 'test', 'connection')),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('network-timeout')), 5000),
      ),
    ]);
    return true;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return false;
    }
    if (
      error instanceof Error &&
      (error.message.includes('the client is offline') ||
        error.message.includes('network-timeout'))
    ) {
      return false;
    }
    return true;
  }
}
