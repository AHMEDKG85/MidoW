import { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  handleFirestoreWriteError,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import { LensInventorySnapshot, LensSheet } from '../types/optics';
import { normalizeLensInventorySnapshot } from '../utils/optics';
import { LensCellDelta, MIDO_LENS_GITHUB_URL } from '../utils/lensOrders';

export const LENS_INVENTORY_SITE_URL = 'https://lens-inventory.vercel.app/';
export { MIDO_LENS_GITHUB_URL };

export const LENS_INVENTORY_FIREBASE_CONFIG = firebaseConfig;

export const lensAuth = auth;
export const lensDb = db;

export async function signInToLensInventory(): Promise<User> {
  return signInWithGoogle();
}

export async function signOutLensInventory(): Promise<void> {
  await signOutUser();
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
  let barcodeDocs: Record<string, { code: string; sheetId: string; sph: string; cyl: string }> = {};
  let hasSheets = false;

  const emitCombined = () => {
    if (!hasSheets || Object.keys(sheetDocs).length === 0) return;
    const normalized = normalizeLensInventorySnapshot(
      {
        sheets: sheetDocs,
        sheetOrder: metaDoc.sheetOrder,
        lowThresholds: metaDoc.lowThresholds,
        barcodes: barcodeDocs,
        _t: Date.now(),
      },
      'cloud'
    );
    onSnapshotData(normalized);
  };

  let unsubMeta = () => {};
  let unsubSheets = () => {};
  let unsubBarcodes = () => {};
  const stopAll = () => {
    unsubMeta();
    unsubSheets();
    unsubBarcodes();
  };
  const reportError = (err: unknown) => {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExceeded();
      stopAll();
    }
    onError(err instanceof Error ? err : new Error(String(err)));
  };

  unsubMeta = onSnapshot(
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
    reportError
  );

  const sheetsQuery = query(
    collection(lensDb, 'inventories', uid, 'sheets'),
    where('ownerId', '==', uid),
    limit(50)
  );

  unsubSheets = onSnapshot(
    sheetsQuery,
    (snap) => {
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
      hasSheets = Object.keys(nextSheets).length > 0;
      sheetDocs = nextSheets;
      emitCombined();
    },
    reportError
  );

  const barcodesQuery = query(
    collection(lensDb, 'inventories', uid, 'barcodes'),
    where('ownerId', '==', uid),
    limit(500)
  );

  unsubBarcodes = onSnapshot(
    barcodesQuery,
    (snap) => {
      const nextBarcodes: Record<
        string,
        { code: string; sheetId: string; sph: string; cyl: string }
      > = {};
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const code = String(d.code || '').trim();
        const sheetId = String(d.sheetId || '').trim();
        const sph = String(d.sph || '').trim();
        const cyl = String(d.cyl || '').trim();
        if (code && sheetId && sph && cyl) {
          nextBarcodes[code] = { code, sheetId, sph, cyl };
        }
      }
      barcodeDocs = nextBarcodes;
      emitCombined();
    },
    (err) => {
      if (isFirestoreQuotaError(err)) {
        reportError(err);
        return;
      }
      console.warn('[lensInventory] barcodes listener warning:', err);
    }
  );

  return stopAll;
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

  const firstSheetId = Array.from(groupedBySheet.keys())[0];
  const txPath = `inventories/${uid}/sheets/${firstSheetId}`;

  try {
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
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('صفحة العدسات غير موجودة') ||
        error.message.includes('غير كافٍ للخصم'))
    ) {
      throw error;
    }
    handleFirestoreWriteError(error, OperationType.WRITE, txPath);
  }
}
