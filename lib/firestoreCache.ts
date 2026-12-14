import {
  FirestoreLocalCache,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

export type FirestoreCacheMode = 'persistent_multi_tab' | 'memory';

export interface FirestoreStorageProbeEnv {
  hasWindow: boolean;
  hasEventListeners: boolean;
  hasIndexedDB: boolean;
  canUseLocalStorage: boolean;
}

const STORAGE_PROBE_KEY = '__mido_firestore_storage_probe__';

export function isLocalStorageUsable(win: unknown): boolean {
  if (!win || typeof win !== 'object') return false;
  try {
    const candidate = (win as { localStorage?: Storage }).localStorage;
    if (!candidate) return false;
    if (
      typeof candidate.getItem !== 'function' ||
      typeof candidate.setItem !== 'function' ||
      typeof candidate.removeItem !== 'function'
    ) {
      return false;
    }
    candidate.setItem(STORAGE_PROBE_KEY, '1');
    const readBack = candidate.getItem(STORAGE_PROBE_KEY);
    candidate.removeItem(STORAGE_PROBE_KEY);
    return readBack === '1';
  } catch {
    return false;
  }
}

export function probeFirestoreStorageEnv(
  win: unknown = typeof window !== 'undefined' ? window : undefined
): FirestoreStorageProbeEnv {
  if (!win || typeof win !== 'object') {
    return {
      hasWindow: false,
      hasEventListeners: false,
      hasIndexedDB: false,
      canUseLocalStorage: false,
    };
  }

  const w = win as Partial<Window>;
  let hasIndexedDB = false;
  try {
    hasIndexedDB = Boolean(w.indexedDB);
  } catch {
    hasIndexedDB = false;
  }

  return {
    hasWindow: true,
    hasEventListeners:
      typeof w.addEventListener === 'function' &&
      typeof w.removeEventListener === 'function',
    hasIndexedDB,
    canUseLocalStorage: isLocalStorageUsable(w),
  };
}

export function resolveFirestoreCacheMode(
  env: FirestoreStorageProbeEnv = probeFirestoreStorageEnv()
): FirestoreCacheMode {
  if (!env.hasWindow || !env.hasEventListeners || !env.hasIndexedDB || !env.canUseLocalStorage) {
    return 'memory';
  }
  return 'persistent_multi_tab';
}

export function buildSafeFirestoreLocalCache(
  env: FirestoreStorageProbeEnv = probeFirestoreStorageEnv()
): FirestoreLocalCache {
  const mode = resolveFirestoreCacheMode(env);
  if (mode === 'persistent_multi_tab') {
    try {
      return persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      });
    } catch {
      return memoryLocalCache();
    }
  }
  return memoryLocalCache();
}
