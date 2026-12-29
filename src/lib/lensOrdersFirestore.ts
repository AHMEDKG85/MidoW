import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { SHARED_LENS_INVENTORY_ID } from '../lensInventoryApp/utils/inventory/constants';
import {
  db,
  handleFirestoreWriteError,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
  OperationType,
} from './firebase';
import { LensInventorySnapshot } from '../types/optics';
import { normalizeLensInventorySnapshot } from '../utils/optics';
import {
  LensCellAllocation,
  LensMovementRecord,
  LensOrderLedgerEntry,
} from '../utils/lensOrders';
import { isFirestorePermissionDeniedError } from '../utils/firestoreWriteGuard';

export const LENS_LEDGERS_COLLECTION = 'inv_lensLedgers';
export const LENS_MOVEMENTS_COLLECTION = 'inv_lensMovements';
export const LENS_SNAPSHOTS_COLLECTION = 'inv_lensSnapshots';

function sanitizeLedgerAllocations(raw: unknown): LensCellAllocation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const sheetId = String(obj.sheetId || '').trim().slice(0, 64);
      const sheetName = String(obj.sheetName || '').trim().slice(0, 80);
      const cellKey = String(obj.cellKey || '').trim().slice(0, 32);
      const qty = Math.max(0, Math.trunc(Number(obj.qty) || 0));
      if (!sheetId || !cellKey || qty <= 0) return null;
      return { sheetId, sheetName: sheetName || sheetId, cellKey, qty };
    })
    .filter((x): x is LensCellAllocation => x !== null)
    .slice(0, 30);
}

export function subscribeToLensOrdersFirestore(
  uid: string,
  callbacks: {
    onLedgers: (ledgers: Record<string, LensOrderLedgerEntry>) => void;
    onMovements: (movements: LensMovementRecord[]) => void;
    onSnapshotDoc?: (snapshot: LensInventorySnapshot | null) => void;
    onError?: (err: Error) => void;
  },
  options?: { sharedScopeId?: string }
): () => void {
  const { onLedgers, onMovements, onSnapshotDoc, onError } = callbacks;
  const scopeId = options?.sharedScopeId || SHARED_LENS_INVENTORY_ID;
  const scopeOwners = scopeId !== uid ? [scopeId, uid] : [scopeId];

  let stopped = false;
  let unsubLedgers = () => {};
  let unsubMovements = () => {};
  let unsubSnapshot = () => {};
  const stopAll = () => {
    stopped = true;
    unsubLedgers();
    unsubMovements();
    unsubSnapshot();
  };
  const reportError = (err: unknown) => {
    if (isFirestoreQuotaError(err)) {
      markFirestoreQuotaExceeded();
      stopAll();
    }
    if (onError) onError(err instanceof Error ? err : new Error(String(err)));
  };

  const attachLedgersListener = (useOwnedFilter: boolean) => {
    const ledgersQ = useOwnedFilter
      ? query(
          collection(db, LENS_LEDGERS_COLLECTION),
          where('ownerId', 'in', scopeOwners),
          limit(200)
        )
      : query(collection(db, LENS_LEDGERS_COLLECTION), limit(200));
    unsubLedgers = onSnapshot(
      ledgersQ,
      (snap) => {
        const map: Record<string, LensOrderLedgerEntry> = {};
        for (const d of snap.docs) {
          const data = d.data() || {};
          const customerId = String(data.customerId || d.id).trim();
          if (!customerId) continue;
          const allocations = sanitizeLedgerAllocations(data.allocations);
          const state = data.state === 'restored' ? 'restored' : 'deducted';
          map[customerId] = {
            customerId,
            ownerId: typeof data.ownerId === 'string' ? data.ownerId : scopeId,
            state,
            allocations,
            ...(typeof data.deductedAtMs === 'number' ? { deductedAtMs: data.deductedAtMs } : {}),
            ...(typeof data.restoredAtMs === 'number' ? { restoredAtMs: data.restoredAtMs } : {}),
            updatedAtMs: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : Date.now(),
          };
        }
        onLedgers(map);
      },
      (err) => {
        if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !stopped) {
          unsubLedgers();
          attachLedgersListener(true);
          return;
        }
        reportError(err);
      }
    );
  };
  attachLedgersListener(false);

  const loadMovementsOnce = async (useOwnedFilter: boolean) => {
    const syncKey = `mido_lens_movements_sync_v1_${scopeId}`;
    const movementsQ = useOwnedFilter
      ? query(
          collection(db, LENS_MOVEMENTS_COLLECTION),
          where('ownerId', 'in', scopeOwners),
          limit(50)
        )
      : query(collection(db, LENS_MOVEMENTS_COLLECTION), limit(50));
    try {
      const lastMs = (() => {
        try {
          const raw = window.localStorage.getItem(syncKey);
          return raw ? Number(raw) : null;
        } catch {
          return null;
        }
      })();
      let snap;
      if (lastMs && Date.now() - lastMs < 24 * 60 * 60 * 1000) {
        try {
          const cached = await getDocsFromCache(movementsQ);
          if (!cached.empty) snap = cached;
        } catch {
          // fallback to server read
        }
      }
      if (!snap) {
        snap = await getDocs(movementsQ);
        try {
          window.localStorage.setItem(syncKey, String(Date.now()));
        } catch {
          // ignore storage errors
        }
      }
      if (stopped) return;
      const list: LensMovementRecord[] = [];
      for (const d of snap.docs) {
        const data = d.data() || {};
        const id = String(data.id || d.id).trim();
        const customerId = String(data.customerId || '').trim();
        const sheetId = String(data.sheetId || '').trim();
        const cellKey = String(data.cellKey || '').trim();
        if (!id || !customerId || !sheetId || !cellKey) continue;
        list.push({
          id,
          ownerId: typeof data.ownerId === 'string' ? data.ownerId : scopeId,
          type: data.type === 'sale_restore' ? 'sale_restore' : 'sale_out',
          customerId,
          customerName: String(data.customerName || '').slice(0, 120),
          sheetId,
          sheetName: String(data.sheetName || sheetId).slice(0, 80),
          cellKey,
          qtyBefore: Math.max(0, Math.trunc(Number(data.qtyBefore) || 0)),
          qtyAfter: Math.max(0, Math.trunc(Number(data.qtyAfter) || 0)),
          delta: Math.trunc(Number(data.delta) || 0),
          reason: String(data.reason || '').slice(0, 240),
          createdAtMs: typeof data.createdAtMs === 'number' ? data.createdAtMs : 0,
        });
      }
      list.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onMovements(list);
    } catch (err) {
      if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !stopped) {
        void loadMovementsOnce(true);
        return;
      }
      reportError(err);
    }
  };
  void loadMovementsOnce(false);

  const parseSnapshotDoc = (rawData: Record<string, unknown> | undefined) => {
    const data = rawData || {};
    if (!data.sheets || typeof data.sheets !== 'object') {
      return null;
    }
    return normalizeLensInventorySnapshot(
      {
        sheets: data.sheets,
        sheetOrder: data.sheetOrder,
        lowThresholds: data.lowThresholds,
        _t: typeof data.updatedAtMs === 'number' ? data.updatedAtMs : Date.now(),
      },
      data.source === 'cloud' ? 'cloud' : 'json'
    );
  };

  if (onSnapshotDoc) {
    let checkedLegacySnapshot = false;
    const attachSnapshotListener = (targetDocId: string, allowFallback: boolean) => {
      unsubSnapshot = onSnapshot(
        doc(db, LENS_SNAPSHOTS_COLLECTION, targetDocId),
        (snap) => {
          if (!snap.exists()) {
            if (allowFallback && !checkedLegacySnapshot && uid && uid !== scopeId) {
              checkedLegacySnapshot = true;
              void getDoc(doc(db, LENS_SNAPSHOTS_COLLECTION, uid))
                .then((legacySnap) => {
                  if (stopped) return;
                  if (legacySnap.exists()) {
                    onSnapshotDoc(parseSnapshotDoc(legacySnap.data()));
                  } else {
                    onSnapshotDoc(null);
                  }
                })
                .catch(() => {
                  if (!stopped) onSnapshotDoc(null);
                });
              return;
            }
            onSnapshotDoc(null);
            return;
          }
          onSnapshotDoc(parseSnapshotDoc(snap.data()));
        },
        (err) => {
          if (
            allowFallback &&
            uid &&
            uid !== targetDocId &&
            isFirestorePermissionDeniedError(err) &&
            !stopped
          ) {
            unsubSnapshot();
            attachSnapshotListener(uid, false);
            return;
          }
          reportError(err);
        }
      );
    };
    attachSnapshotListener(scopeId, true);
  }

  return stopAll;
}

export async function saveShopLensSnapshotToFirestore(
  uid: string,
  snapshot: LensInventorySnapshot
): Promise<void> {
  if (!uid) return;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, LENS_SNAPSHOTS_COLLECTION, uid);
      const existing = await tx.get(ref);
      const payload = {
        ownerId: uid,
        sheets: snapshot.sheets,
        sheetOrder: snapshot.sheetOrder,
        lowThresholds: snapshot.lowThresholds,
        updatedAtMs: snapshot.updatedAt || Date.now(),
        source: snapshot.source,
        updatedAt: serverTimestamp(),
      };
      if (existing.exists()) {
        tx.update(ref, payload);
      } else {
        tx.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.WRITE, `${LENS_SNAPSHOTS_COLLECTION}/${uid}`);
  }
}

export async function clearShopLensSnapshotFromFirestore(uid: string): Promise<void> {
  if (!uid) return;
  try {
    await deleteDoc(doc(db, LENS_SNAPSHOTS_COLLECTION, uid));
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.DELETE, `${LENS_SNAPSHOTS_COLLECTION}/${uid}`);
  }
}

export async function commitLensLedgerAndMovementsTx(params: {
  ownerId: string;
  ledgerEntry: LensOrderLedgerEntry;
  movementRecords: LensMovementRecord[];
  updatedSnapshot?: LensInventorySnapshot | null;
}): Promise<void> {
  const { ownerId, ledgerEntry, movementRecords, updatedSnapshot } = params;
  if (!ownerId || !ledgerEntry.customerId) return;

  try {
    await runTransaction(db, async (tx) => {
      const ledgerRef = doc(db, LENS_LEDGERS_COLLECTION, ledgerEntry.customerId);
      const movRefs = movementRecords.map((m) => doc(db, LENS_MOVEMENTS_COLLECTION, m.id));
      const snapRef = updatedSnapshot ? doc(db, LENS_SNAPSHOTS_COLLECTION, ownerId) : null;

      // Phase 1: ALL reads first
      const [ledgerSnap, movSnaps, invSnap] = await Promise.all([
        tx.get(ledgerRef),
        Promise.all(movRefs.map((ref) => tx.get(ref))),
        snapRef ? tx.get(snapRef) : Promise.resolve(null),
      ]);

      // Phase 2 & 3: Atomic writes
      const cleanAllocations = ledgerEntry.allocations.slice(0, 30).map((a) => ({
        sheetId: String(a.sheetId).slice(0, 64),
        sheetName: String(a.sheetName || a.sheetId).slice(0, 80),
        cellKey: String(a.cellKey).slice(0, 32),
        qty: Math.max(1, Math.trunc(Number(a.qty) || 1)),
      }));

      const ledgerPayload = {
        customerId: ledgerEntry.customerId,
        ownerId,
        state: ledgerEntry.state === 'restored' ? 'restored' : 'deducted',
        allocations: cleanAllocations,
        ...(typeof ledgerEntry.deductedAtMs === 'number'
          ? { deductedAtMs: ledgerEntry.deductedAtMs }
          : {}),
        ...(typeof ledgerEntry.restoredAtMs === 'number'
          ? { restoredAtMs: ledgerEntry.restoredAtMs }
          : {}),
        updatedAtMs: ledgerEntry.updatedAtMs || Date.now(),
        updatedAt: serverTimestamp(),
      };

      if (ledgerSnap.exists()) {
        tx.update(ledgerRef, ledgerPayload);
      } else {
        tx.set(ledgerRef, {
          ...ledgerPayload,
          createdAt: serverTimestamp(),
        });
      }

      movementRecords.forEach((mov, idx) => {
        if (movSnaps[idx]?.exists()) return;
        tx.set(movRefs[idx], {
          id: mov.id,
          ownerId,
          type: mov.type,
          customerId: mov.customerId,
          customerName: (mov.customerName || 'عميل').slice(0, 120),
          sheetId: mov.sheetId.slice(0, 64),
          sheetName: (mov.sheetName || mov.sheetId).slice(0, 80),
          cellKey: mov.cellKey.slice(0, 32),
          qtyBefore: Math.max(0, Math.trunc(mov.qtyBefore)),
          qtyAfter: Math.max(0, Math.trunc(mov.qtyAfter)),
          delta: Math.trunc(mov.delta),
          reason: (mov.reason || '').slice(0, 240),
          createdAtMs: mov.createdAtMs || Date.now(),
          createdAt: serverTimestamp(),
        });
      });

      if (snapRef && updatedSnapshot) {
        const snapPayload = {
          ownerId,
          sheets: updatedSnapshot.sheets,
          sheetOrder: updatedSnapshot.sheetOrder,
          lowThresholds: updatedSnapshot.lowThresholds,
          updatedAtMs: updatedSnapshot.updatedAt || Date.now(),
          source: updatedSnapshot.source,
          updatedAt: serverTimestamp(),
        };
        if (invSnap && invSnap.exists()) {
          tx.update(snapRef, snapPayload);
        } else {
          tx.set(snapRef, {
            ...snapPayload,
            createdAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.WRITE, LENS_LEDGERS_COLLECTION);
  }
}

export async function upsertLensLedgerEntrySimple(
  ownerId: string,
  entry: LensOrderLedgerEntry
): Promise<void> {
  const customerId = String(entry.customerId || '').trim().slice(0, 64);
  if (!ownerId || !customerId) return;
  const ref = doc(db, LENS_LEDGERS_COLLECTION, customerId);
  const payload: Record<string, unknown> = {
    customerId,
    ownerId,
    state: entry.state === 'restored' ? 'restored' : 'deducted',
    allocations: Array.isArray(entry.allocations) ? entry.allocations.slice(0, 30) : [],
    updatedAtMs:
      typeof entry.updatedAtMs === 'number' && Number.isFinite(entry.updatedAtMs)
        ? Math.trunc(entry.updatedAtMs)
        : Date.now(),
    updatedAt: serverTimestamp(),
  };
  if (typeof entry.deductedAtMs === 'number' && Number.isFinite(entry.deductedAtMs)) {
    payload.deductedAtMs = Math.trunc(entry.deductedAtMs);
  }
  if (typeof entry.restoredAtMs === 'number' && Number.isFinite(entry.restoredAtMs)) {
    payload.restoredAtMs = Math.trunc(entry.restoredAtMs);
  }
  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists()) {
        tx.update(ref, payload);
      } else {
        tx.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.WRITE, LENS_LEDGERS_COLLECTION);
  }
}
