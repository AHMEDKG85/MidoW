import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  Firestore,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { LensInventorySnapshot, LensSheet } from '../types/optics';
import { normalizeLensInventorySnapshot } from '../utils/optics';
import { LensCellDelta, MIDO_LENS_GITHUB_URL } from '../utils/lensOrders';
import { buildSafeFirestoreLocalCache } from './firestoreCache';

export const LENS_INVENTORY_SITE_URL = 'https://lens-inventory.vercel.app/';
export { MIDO_LENS_GITHUB_URL };

export const LENS_INVENTORY_FIREBASE_CONFIG = {
  projectId: 'mesmerizing-incentive-b4cnq',
  appId: '1:698432660237:web:4b71878521725a879a0644',
  apiKey: 'AIzaSyCQXvtUjRvmFsCUFAinLdw_b7LXl2DK8Ck',
  authDomain: 'mesmerizing-incentive-b4cnq.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-1dac0968-81ba-4327-aa56-c6971b36cef6',
  storageBucket: 'mesmerizing-incentive-b4cnq.firebasestorage.app',
  messagingSenderId: '698432660237',
};

const LENS_APP_NAME = 'lens-inventory-bridge';

const existingApp = getApps().find((a) => a.name === LENS_APP_NAME);
const lensApp = existingApp || initializeApp(LENS_INVENTORY_FIREBASE_CONFIG, LENS_APP_NAME);

let lensFirestore: Firestore;
try {
  lensFirestore = initializeFirestore(
    lensApp,
    {
      localCache: buildSafeFirestoreLocalCache(),
    },
    LENS_INVENTORY_FIREBASE_CONFIG.firestoreDatabaseId
  );
} catch {
  lensFirestore = getFirestore(
    lensApp,
    LENS_INVENTORY_FIREBASE_CONFIG.firestoreDatabaseId
  );
}

export const lensAuth = getAuth(lensApp);
export const lensDb = lensFirestore;

export async function signInToLensInventory(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(lensAuth, provider);
  return result.user;
}

export async function signOutLensInventory(): Promise<void> {
  await signOut(lensAuth);
}

export function subscribeToLensInventoryCloud(
  uid: string,
  onSnapshotData: (snapshot: LensInventorySnapshot) => void,
  onError: (err: Error) => void
): () => void {
  let metaDoc: {
    sheetOrder?: string[];
    lowThresholds?: Record<string, number>;
  } = {};
  let sheetDocs: Record<string, LensSheet> = {};
  let hasSheets = false;

  const emitCombined = () => {
    if (!hasSheets) return;
    const normalized = normalizeLensInventorySnapshot(
      {
        sheets: sheetDocs,
        sheetOrder: metaDoc.sheetOrder,
        lowThresholds: metaDoc.lowThresholds,
        _t: Date.now(),
      },
      'cloud'
    );
    onSnapshotData(normalized);
  };

  const unsubMeta = onSnapshot(
    doc(lensDb, 'inventories', uid),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        metaDoc = {
          sheetOrder: Array.isArray(d.sheetOrder)
            ? d.sheetOrder.map((s) => String(s))
            : undefined,
          lowThresholds:
            d.lowThresholds && typeof d.lowThresholds === 'object'
              ? (d.lowThresholds as Record<string, number>)
              : undefined,
        };
      }
      emitCombined();
    },
    (err) => {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  );

  const sheetsQuery = query(
    collection(lensDb, 'inventories', uid, 'sheets'),
    where('ownerId', '==', uid),
    limit(50)
  );

  const unsubSheets = onSnapshot(
    sheetsQuery,
    (snap) => {
      hasSheets = true;
      const nextSheets: Record<string, LensSheet> = {};
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const rawQ =
          d.quantities && typeof d.quantities === 'object'
            ? (d.quantities as Record<string, unknown>)
            : {};
        const q: Record<string, number> = {};
        for (const [k, v] of Object.entries(rawQ)) {
          const num = Math.floor(Number(v) || 0);
          if (num > 0 && k.includes('|')) {
            q[k] = num;
          }
        }
        nextSheets[docSnap.id] = {
          id: docSnap.id,
          name: String(d.name || docSnap.id).slice(0, 60),
          rows: Array.isArray(d.rows) ? d.rows.map((r) => String(r)) : [],
          cols: Array.isArray(d.cols) ? d.cols.map((c) => String(c)) : [],
          q,
        };
      }
      sheetDocs = nextSheets;
      emitCombined();
    },
    (err) => {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  );

  return () => {
    unsubMeta();
    unsubSheets();
  };
}

export async function commitLensCellDeltasTx(
  uid: string,
  deltas: LensCellDelta[]
): Promise<void> {
  if (!uid || deltas.length === 0) return;

  const groupedBySheet = new Map<string, LensCellDelta[]>();
  for (const item of deltas) {
    if (!item.sheetId || !item.cellKey || item.delta === 0) continue;
    const list = groupedBySheet.get(item.sheetId) || [];
    list.push(item);
    groupedBySheet.set(item.sheetId, list);
  }
  if (groupedBySheet.size === 0) return;

  await runTransaction(lensDb, async (tx) => {
    const sheetRefs = Array.from(groupedBySheet.keys()).map((sheetId) => ({
      sheetId,
      ref: doc(lensDb, 'inventories', uid, 'sheets', sheetId),
      deltas: groupedBySheet.get(sheetId)!,
    }));

    // Phase 1: All reads first
    const snaps = await Promise.all(
      sheetRefs.map(async (entry) => ({
        ...entry,
        snap: await tx.get(entry.ref),
      }))
    );

    // Phase 2: Validate & prepare next quantities map (never use dotted paths for decimals)
    const pendingUpdates: Array<{
      ref: ReturnType<typeof doc>;
      nextQuantities: Record<string, number>;
    }> = [];

    for (const entry of snaps) {
      if (!entry.snap.exists()) {
        const hasDeduction = entry.deltas.some((d) => d.delta < 0);
        if (hasDeduction) {
          throw new Error(`صفحة العدسات غير موجودة في السحابة (${entry.sheetId})`);
        }
        continue;
      }
      const data = entry.snap.data() || {};
      const rawQ =
        data.quantities && typeof data.quantities === 'object'
          ? (data.quantities as Record<string, unknown>)
          : {};
      const nextQuantities: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawQ)) {
        const num = Math.floor(Number(v) || 0);
        if (num > 0 && k.includes('|')) {
          nextQuantities[k] = num;
        }
      }

      for (const d of entry.deltas) {
        const current = Math.floor(Number(nextQuantities[d.cellKey]) || 0);
        const updated = current + Math.trunc(d.delta);
        if (updated < 0) {
          throw new Error(
            `رصيد العدسة (${d.cellKey}) في صفحة ${d.sheetName} غير كافٍ للخصم`
          );
        }
        if (updated > 0) {
          nextQuantities[d.cellKey] = updated;
        } else {
          delete nextQuantities[d.cellKey];
        }
      }

      pendingUpdates.push({ ref: entry.ref, nextQuantities });
    }

    // Phase 3: All writes
    for (const upd of pendingUpdates) {
      tx.update(upd.ref, {
        quantities: upd.nextQuantities,
        updatedAt: serverTimestamp(),
      });
    }
  });
}
