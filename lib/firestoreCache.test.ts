import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isLocalStorageUsable,
  probeFirestoreStorageEnv,
  resolveFirestoreCacheMode,
} from './firestoreCache.ts';

test('resolveFirestoreCacheMode falls back to memory when localStorage or IndexedDB is unavailable', () => {
  assert.equal(
    resolveFirestoreCacheMode({
      hasWindow: false,
      hasEventListeners: false,
      hasIndexedDB: false,
      canUseLocalStorage: false,
    }),
    'memory'
  );

  assert.equal(
    resolveFirestoreCacheMode({
      hasWindow: true,
      hasEventListeners: true,
      hasIndexedDB: true,
      canUseLocalStorage: false,
    }),
    'memory'
  );

  assert.equal(
    resolveFirestoreCacheMode({
      hasWindow: true,
      hasEventListeners: true,
      hasIndexedDB: false,
      canUseLocalStorage: true,
    }),
    'memory'
  );

  assert.equal(
    resolveFirestoreCacheMode({
      hasWindow: true,
      hasEventListeners: true,
      hasIndexedDB: true,
      canUseLocalStorage: true,
    }),
    'persistent_multi_tab'
  );
});

test('isLocalStorageUsable and probeFirestoreStorageEnv handle throwing or blocked storage safely', () => {
  const throwingWin = {
    addEventListener: () => {},
    removeEventListener: () => {},
    get indexedDB() {
      return {};
    },
    get localStorage() {
      throw new Error('SecurityError: blocked in sandboxed iframe');
    },
  };

  assert.equal(isLocalStorageUsable(throwingWin), false);
  const env = probeFirestoreStorageEnv(throwingWin);
  assert.equal(env.canUseLocalStorage, false);
  assert.equal(resolveFirestoreCacheMode(env), 'memory');

  const backing = new Map<string, string>();
  const workingWin = {
    addEventListener: () => {},
    removeEventListener: () => {},
    indexedDB: {},
    localStorage: {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => backing.set(k, v),
      removeItem: (k: string) => backing.delete(k),
    },
  };

  assert.equal(isLocalStorageUsable(workingWin), true);
  assert.equal(resolveFirestoreCacheMode(probeFirestoreStorageEnv(workingWin)), 'persistent_multi_tab');
});
