import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  finishedDocId,
  makeSafeId,
  SHARED_LENS_INVENTORY_ID,
} from '../lensInventoryApp/utils/inventory/constants';
import { ensureSharedInventoryFromLegacy } from '../lensInventoryApp/services/cloudSync';
import { createInitialInventory } from '../lensInventoryApp/utils/inventory/sheets';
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
import { shouldFetchSecondaryFromServer } from '../utils/firestoreWriteGuard';

export const LENS_INVENTORY_SITE_URL = 'https://lens-inventory.vercel.app/';
export { MIDO_LENS_GITHUB_URL, SHARED_LENS_INVENTORY_ID };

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
  scopeId: string,
  onSnapshotData: (snapshot: LensInventorySnapshot) => void,
  onError: (err: Error) => void,
  options?: { legacyUserUid?: string | null },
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

  let stopped = false;
  let unsubMeta = () => {};
  let unsubSheets = () => {};
  let unsubBarcodes = () => {};
  const stopAll = () => {
    stopped = true;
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

  // Trigger legacy migration only once if the live meta snapshot confirms the shared root doc is missing.
  const legacyCheckedKey = `mido_lens_legacy_checked_v1_${scopeId}`;
  let checkedLegacy = false;
  try {
    checkedLegacy = typeof window !== 'undefined' && window.localStorage.getItem(legacyCheckedKey) === '1';
  } catch {
    checkedLegacy = false;
  }

  unsubMeta = onSnapshot(
    doc(lensDb, 'inventories', scopeId),
    (snap) => {
      if (snap.exists()) {
        if (!checkedLegacy) {
          checkedLegacy = true;
          try {
            window.localStorage.setItem(legacyCheckedKey, '1');
          } catch {
            // ignore storage errors
          }
        }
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
      } else if (
        !snap.metadata.fromCache &&
        !checkedLegacy &&
        options?.legacyUserUid &&
        options.legacyUserUid !== scopeId
      ) {
        checkedLegacy = true;
        try {
          window.localStorage.setItem(legacyCheckedKey, '1');
        } catch {
          // ignore storage errors
        }
        void ensureSharedInventoryFromLegacy(
          scopeId,
          options.legacyUserUid,
          createInitialInventory(),
        ).catch((err) => {
          if (!stopped && isFirestoreQuotaError(err)) {
            reportError(err);
          }
        });
      }
      emitCombined();
    },
    reportError
  );

  const sheetsQuery = query(
    collection(lensDb, 'inventories', scopeId, 'sheets'),
    where('ownerId', '==', scopeId),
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
    collection(lensDb, 'inventories', scopeId, 'barcodes'),
    where('ownerId', '==', scopeId),
    limit(250)
  );
  const barcodesSyncKey = `mido_lens_barcodes_sync_v1_${scopeId}`;
  const loadBarcodesCacheFirst = async () => {
    try {
      const lastMs = (() => {
        try {
          const raw = window.localStorage.getItem(barcodesSyncKey);
          return raw ? Number(raw) : null;
        } catch {
          return null;
        }
      })();
      const needServer = shouldFetchSecondaryFromServer(lastMs);
      let snap;
      if (!needServer) {
        try {
          const cached = await getDocsFromCache(barcodesQuery);
          if (!cached.empty) {
            snap = cached;
          }
        } catch {
          // fall back to server read
        }
      }
      if (!snap) {
        snap = await getDocs(barcodesQuery);
        try {
          window.localStorage.setItem(barcodesSyncKey, String(Date.now()));
        } catch {
          // ignore storage errors
        }
      }
      if (stopped) return;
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
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        reportError(err);
        return;
      }
      console.warn('[lensInventory] barcodes cache-first load warning:', err);
    }
  };
  void loadBarcodesCacheFirst();

  return stopAll;
}

export async function commitLensCellDeltasTx(
  scopeId: string,
  deltas: LensCellDelta[]
): Promise<void> {
  if (!scopeId || deltas.length === 0) return;

  const groupedBySheet = new Map<string, LensCellDelta[]>();
  for (const item of deltas) {
    if (!item.sheetId || !item.cellKey || item.delta === 0) continue;
    const list = groupedBySheet.get(item.sheetId) || [];
    list.push(item);
    groupedBySheet.set(item.sheetId, list);
  }
  if (groupedBySheet.size === 0) return;

  const firstSheetId = Array.from(groupedBySheet.keys())[0];
  const txPath = `inventories/${scopeId}/sheets/${firstSheetId}`;
  const nowMs = Date.now();

  try {
    await runTransaction(lensDb, async (tx) => {
      const sheetRefs = Array.from(groupedBySheet.keys()).map((sheetId) => ({
        sheetId,
        ref: doc(lensDb, 'inventories', scopeId, 'sheets', sheetId),
        deltas: groupedBySheet.get(sheetId)!,
      }));

      // Phase 1a: Read all affected sheets
      const snaps = await Promise.all(
        sheetRefs.map(async (entry) => ({
          ...entry,
          snap: await tx.get(entry.ref),
        }))
      );

      // Phase 2: Validate & prepare sheet updates, sales records, and finished checks
      const pendingUpdates: Array<{
        ref: ReturnType<typeof doc>;
        nextQuantities: Record<string, number>;
      }> = [];

      const salesToCreate: Array<{
        sheetId: string;
        sph: string;
        cyl: string;
        qty: number;
        kind: 'sale' | 'return';
      }> = [];

      const finishedChecks = new Map<
        string,
        {
          id: string;
          sheetId: string;
          sph: string;
          cyl: string;
          action: 'add' | 'remove';
        }
      >();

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

        const touchedKeys = new Set<string>();
        const hadDeductionKeys = new Set<string>();

        for (const d of entry.deltas) {
          const intDelta = Math.trunc(d.delta);
          if (intDelta === 0) continue;
          const current = Math.floor(Number(nextQuantities[d.cellKey]) || 0);
          const updated = current + intDelta;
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
          touchedKeys.add(d.cellKey);
          if (intDelta < 0) hadDeductionKeys.add(d.cellKey);

          const [sph = '', cyl = ''] = d.cellKey.split('|');
          if (sph && cyl) {
            salesToCreate.push({
              sheetId: entry.sheetId,
              sph: sph.slice(0, 20),
              cyl: cyl.slice(0, 20),
              qty: Math.max(1, Math.min(100000, Math.abs(intDelta))),
              kind: intDelta < 0 ? 'sale' : 'return',
            });
          }
        }

        for (const cell of touchedKeys) {
          const [sph = '', cyl = ''] = cell.split('|');
          if (!sph || !cyl) continue;
          const finalQty = Math.floor(Number(nextQuantities[cell]) || 0);
          const fId = finishedDocId(entry.sheetId, sph, cyl);
          if (finalQty <= 0 && hadDeductionKeys.has(cell)) {
            finishedChecks.set(fId, {
              id: fId,
              sheetId: entry.sheetId,
              sph: sph.slice(0, 20),
              cyl: cyl.slice(0, 20),
              action: 'add',
            });
          } else if (finalQty > 0) {
            finishedChecks.set(fId, {
              id: fId,
              sheetId: entry.sheetId,
              sph: sph.slice(0, 20),
              cyl: cyl.slice(0, 20),
              action: 'remove',
            });
          }
        }

        pendingUpdates.push({ ref: entry.ref, nextQuantities });
      }

      // Phase 1b: Read finished docs before any writes
      const finishedEntries = Array.from(finishedChecks.values());
      const finishedSnaps = await Promise.all(
        finishedEntries.map(async (item) => {
          const ref = doc(lensDb, 'inventories', scopeId, 'finished', item.id);
          return {
            item,
            ref,
            snap: await tx.get(ref),
          };
        })
      );

      // Phase 3: All writes
      for (const upd of pendingUpdates) {
        tx.update(upd.ref, {
          quantities: upd.nextQuantities,
          updatedAt: serverTimestamp(),
        });
      }

      for (const sale of salesToCreate) {
        const saleId = makeSafeId('sale');
        tx.set(doc(lensDb, 'inventories', scopeId, 'sales', saleId), {
          ownerId: scopeId,
          sheetId: sale.sheetId,
          sph: sale.sph,
          cyl: sale.cyl,
          qty: sale.qty,
          kind: sale.kind,
          recordedAtMs: nowMs,
          createdAt: serverTimestamp(),
        });
      }

      for (const { item, ref, snap } of finishedSnaps) {
        if (item.action === 'add' && !snap.exists()) {
          tx.set(ref, {
            ownerId: scopeId,
            sheetId: item.sheetId,
            sph: item.sph,
            cyl: item.cyl,
            recordedAtMs: nowMs,
            createdAt: serverTimestamp(),
          });
        } else if (item.action === 'remove' && snap.exists()) {
          tx.delete(ref);
        }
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

