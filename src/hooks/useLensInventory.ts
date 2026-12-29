import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  FIRESTORE_QUOTA_CLEARED_EVENT,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  isFirestoreUnavailableError,
  markFirestoreQuotaExceeded,
} from '../lib/firebase';
import {
  commitLensCellDeltasTx,
  LENS_INVENTORY_FIREBASE_CONFIG,
  lensAuth,
  SHARED_LENS_INVENTORY_ID,
  signInToLensInventory,
  signOutLensInventory,
  subscribeToLensInventoryCloud,
} from '../lib/lensInventory';
import { isAuthorizedAdminUser } from '../utils/adminAuth';
import {
  clearShopLensSnapshotFromFirestore,
  commitLensLedgerAndMovementsTx,
  saveShopLensSnapshotToFirestore,
  subscribeToLensOrdersFirestore,
} from '../lib/lensOrdersFirestore';
import { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import {
  AuthErrorSummary,
  formatFirebaseAuthError,
  normalizeLensInventorySnapshot,
  parseLensInventoryBackupJson,
  summarizeLensInventory,
} from '../utils/optics';
import {
  applyLensCellDeltasToSnapshot,
  buildRestoreLensDeltas,
  buildRestoreLensMovementRecords,
  evaluateAndPlanCustomerLensDeduction,
  LensDeductionEyeMode,
  LensDeductionPlan,
  LensMissingOrder,
  LensMissingOrderStatus,
  LensMovementRecord,
  LensOrderLedgerEntry,
  LensOrdersState,
  mergeMissingLensOrdersForCustomer,
} from '../utils/lensOrders';

const LENS_STORAGE_KEY = 'mido_lens_inventory_v1';
const LENS_APP_STORAGE_KEY = 'lens_inventory_v1';
const LENS_ORDERS_STORAGE_KEY = 'mido_lens_orders_v1';

const EMPTY_LENS_ORDERS_STATE: LensOrdersState = {
  ledgerByCustomerId: {},
  missingOrders: [],
  movements: [],
};

function parseSnapshotFromStorageKey(key: string): LensInventorySnapshot | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const snap = normalizeLensInventorySnapshot(
      parsed,
      parsed?.source === 'cloud' ? 'cloud' : 'json'
    );
    const hasCustomSheets = snap.sheetOrder.some(
      (id) => id !== 'minus' && id !== 'plus' && id !== 'mix'
    );
    const summary = summarizeLensInventory(snap);
    const rawTs = typeof parsed?._t === 'number' ? parsed._t : 0;
    if (key === LENS_APP_STORAGE_KEY && summary.totalUnits === 0 && !hasCustomSheets && rawTs === 0) {
      return null;
    }
    return snap;
  } catch {
    return null;
  }
}

function readCachedInventory(): LensInventorySnapshot | null {
  const mainSnap = parseSnapshotFromStorageKey(LENS_STORAGE_KEY);
  const lensAppSnap = parseSnapshotFromStorageKey(LENS_APP_STORAGE_KEY);
  if (!mainSnap) return lensAppSnap;
  if (!lensAppSnap) return mainSnap;
  const mainUnits = summarizeLensInventory(mainSnap).totalUnits;
  const appUnits = summarizeLensInventory(lensAppSnap).totalUnits;
  if (appUnits > 0 && mainUnits === 0) return lensAppSnap;
  if (mainUnits > 0 && appUnits === 0) return mainSnap;
  return lensAppSnap.updatedAt > mainSnap.updatedAt ? lensAppSnap : mainSnap;
}

function writeCachedInventory(snapshot: LensInventorySnapshot | null): void {
  try {
    if (!snapshot) {
      localStorage.removeItem(LENS_STORAGE_KEY);
      return;
    }
    localStorage.setItem(LENS_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota error
  }
}

function syncDeltasToLensAppStorage(
  deltas: Array<{ sheetId: string; sheetName: string; cellKey: string; delta: number }>,
  updatedSnapshot: LensInventorySnapshot,
  nowMs: number
): number {
  if (typeof window === 'undefined' || deltas.length === 0) return nowMs;
  try {
    const raw = localStorage.getItem(LENS_APP_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const prevTs = typeof parsed?._t === 'number' && Number.isFinite(parsed._t) ? parsed._t : 0;
    const nextTs = Math.max(nowMs, prevTs + 1);
    const baseSheets: Record<
      string,
      { name: string; rows: string[]; cols: string[]; q: Record<string, number> }
    > = {};

    const existingSheets =
      parsed?.sheets && typeof parsed.sheets === 'object'
        ? (parsed.sheets as Record<string, Record<string, unknown>>)
        : {};

    for (const sheetId of updatedSnapshot.sheetOrder) {
      const snapSheet = updatedSnapshot.sheets[sheetId];
      if (!snapSheet) continue;
      const existing = existingSheets[sheetId];
      baseSheets[sheetId] = {
        name: snapSheet.name,
        rows:
          Array.isArray(existing?.rows) && existing.rows.length > 0
            ? (existing.rows as string[])
            : [...snapSheet.rows],
        cols:
          Array.isArray(existing?.cols) && existing.cols.length > 0
            ? (existing.cols as string[])
            : [...snapSheet.cols],
        q: { ...snapSheet.q },
      };
    }

    const finishedList: Array<{ id?: string; s: string; r: string; c: string; t: number }> =
      Array.isArray(parsed?.finished)
        ? (parsed.finished as Array<{ id?: string; s: string; r: string; c: string; t: number }>)
            .filter((f) => Boolean(f && typeof f === 'object' && f.s && f.r && f.c))
            .map((f) => ({ ...f }))
        : [];

    const salesList: Array<{
      id?: string;
      s: string;
      r: string;
      c: string;
      n: number;
      t: number;
      kind?: string;
    }> = Array.isArray(parsed?.sales)
      ? (
          parsed.sales as Array<{
            id?: string;
            s: string;
            r: string;
            c: string;
            n: number;
            t: number;
            kind?: string;
          }>
        ).filter((s) => Boolean(s && typeof s === 'object' && s.s && s.r && s.c))
      : [];

    for (const item of deltas) {
      const [sph = '', cyl = ''] = item.cellKey.split('|');
      if (!sph || !cyl) continue;
      const sheet = baseSheets[item.sheetId];
      const nextQty = sheet ? Math.floor(Number(sheet.q[item.cellKey]) || 0) : 0;

      const existingFinIdx = finishedList.findIndex(
        (f) => f.s === item.sheetId && f.r === sph && f.c === cyl
      );
      if (nextQty <= 0 && item.delta < 0) {
        if (existingFinIdx === -1) {
          finishedList.push({ s: item.sheetId, r: sph, c: cyl, t: nowMs });
        }
      } else if (nextQty > 0 && existingFinIdx !== -1) {
        finishedList.splice(existingFinIdx, 1);
      }

      const absQty = Math.abs(Math.trunc(item.delta));
      if (absQty > 0) {
        salesList.push({
          id: `sale_${nowMs}_${Math.random().toString(36).slice(2, 8)}`,
          s: item.sheetId,
          r: sph,
          c: cyl,
          n: absQty,
          t: nowMs,
          kind: item.delta < 0 ? 'sale' : 'return',
        });
      }
    }

    const nextAppData = {
      sheets: baseSheets,
      sheetOrder: [...updatedSnapshot.sheetOrder],
      finished: finishedList,
      sales: salesList,
      saleMode: typeof parsed?.saleMode === 'boolean' ? parsed.saleMode : true,
      lowThresholds: { ...updatedSnapshot.lowThresholds },
      barcodes:
        parsed?.barcodes && typeof parsed.barcodes === 'object'
          ? parsed.barcodes
          : updatedSnapshot.barcodes || {},
      ...(parsed?.monthlySummaries && typeof parsed.monthlySummaries === 'object'
        ? { monthlySummaries: parsed.monthlySummaries }
        : {}),
      ...(Array.isArray(parsed?.audits) && parsed.audits.length > 0
        ? { audits: parsed.audits }
        : {}),
      _t: nextTs,
    };

    localStorage.setItem(LENS_APP_STORAGE_KEY, JSON.stringify(nextAppData));
    window.dispatchEvent(
      new CustomEvent('mido-lens-app-external-sync', { detail: nextAppData })
    );
    return nextTs;
  } catch {
    return nowMs;
  }
}

function readLensOrdersState(): LensOrdersState {
  try {
    const raw = localStorage.getItem(LENS_ORDERS_STORAGE_KEY);
    if (!raw) return EMPTY_LENS_ORDERS_STATE;
    const parsed = JSON.parse(raw) as Partial<LensOrdersState>;
    const ledgerByCustomerId: Record<string, LensOrderLedgerEntry> =
      parsed?.ledgerByCustomerId && typeof parsed.ledgerByCustomerId === 'object'
        ? parsed.ledgerByCustomerId
        : {};
    const missingOrders: LensMissingOrder[] = Array.isArray(parsed?.missingOrders)
      ? parsed.missingOrders.filter((o) => Boolean(o && typeof o === 'object' && o.id))
      : [];
    const movements: LensMovementRecord[] = Array.isArray(parsed?.movements)
      ? parsed.movements.filter((m) => Boolean(m && typeof m === 'object' && m.id))
      : [];
    return { ledgerByCustomerId, missingOrders, movements };
  } catch {
    return EMPTY_LENS_ORDERS_STATE;
  }
}

function writeLensOrdersState(state: LensOrdersState): void {
  try {
    localStorage.setItem(LENS_ORDERS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota error
  }
}

export function useLensInventory(shopUser: User | null = null) {
  const [lensUser, setLensUser] = useState<User | null>(() => shopUser || lensAuth.currentUser);
  const [inventory, setInventory] = useState<LensInventorySnapshot | null>(() =>
    readCachedInventory()
  );
  const [ordersState, setOrdersState] = useState<LensOrdersState>(() =>
    readLensOrdersState()
  );
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<AuthErrorSummary | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const inventoryRef = useRef<LensInventorySnapshot | null>(inventory);
  inventoryRef.current = inventory;

  const ordersStateRef = useRef<LensOrdersState>(ordersState);
  ordersStateRef.current = ordersState;

  const lensUserRef = useRef<User | null>(lensUser);
  lensUserRef.current = lensUser;

  const shopUserRef = useRef<User | null>(shopUser);
  shopUserRef.current = shopUser;

  const syncQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const runSerialized = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const next = syncQueueRef.current.then(task, task);
    syncQueueRef.current = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(lensAuth, (user) => {
      setLensUser(user);
    });
    return unsub;
  }, []);

  // Keep bridge snapshot synchronized in real time with LensInventoryPage edits & storage updates
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLensAppUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<unknown>).detail;
      if (!detail || typeof detail !== 'object') return;
      try {
        const cur = inventoryRef.current;
        const normalized = normalizeLensInventorySnapshot(
          detail,
          cur?.source === 'cloud' ? 'cloud' : 'json'
        );
        const hasCustomSheets = normalized.sheetOrder.some(
          (id) => id !== 'minus' && id !== 'plus' && id !== 'mix'
        );
        const summary = summarizeLensInventory(normalized);
        const rawTs = typeof (detail as { _t?: unknown })._t === 'number'
          ? (detail as { _t: number })._t
          : 0;
        if (!cur && summary.totalUnits === 0 && !hasCustomSheets && rawTs === 0) {
          return;
        }
        inventoryRef.current = normalized;
        setInventory(normalized);
        writeCachedInventory(normalized);
      } catch {
        // ignore invalid snapshot event
      }
    };

    const onStorageSync = (e: StorageEvent) => {
      if (e.key !== LENS_APP_STORAGE_KEY && e.key !== LENS_STORAGE_KEY) return;
      const latest = readCachedInventory();
      if (latest) {
        inventoryRef.current = latest;
        setInventory(latest);
      }
    };

    window.addEventListener('mido-lens-inventory-updated', onLensAppUpdated);
    window.addEventListener('storage', onStorageSync);
    return () => {
      window.removeEventListener('mido-lens-inventory-updated', onLensAppUpdated);
      window.removeEventListener('storage', onStorageSync);
    };
  }, []);

  const [reconnectTick, setReconnectTick] = useState(0);
  const syncErrorRef = useRef(syncError);
  syncErrorRef.current = syncError;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      if (syncErrorRef.current) {
        setReconnectTick((t) => t + 1);
      }
    };
    const handleQuotaCleared = () => {
      setSyncError(null);
      setReconnectTick((t) => t + 1);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener(FIRESTORE_QUOTA_CLEARED_EVENT, handleQuotaCleared);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener(FIRESTORE_QUOTA_CLEARED_EVENT, handleQuotaCleared);
    };
  }, []);

  const lensUserUid = lensUser?.uid || null;
  const lensUserAuthorized = isAuthorizedAdminUser(lensUser);
  useEffect(() => {
    if (!lensUserUid || !lensUserAuthorized) return;
    if (isFirestoreQuotaCooldownActive()) {
      setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يتم استخدام مخزن العدسات المحلي.');
      return;
    }
    setSyncError(null);

    const unsub = subscribeToLensInventoryCloud(
      SHARED_LENS_INVENTORY_ID,
      (snapshot) => {
        inventoryRef.current = snapshot;
        setInventory(snapshot);
        writeCachedInventory(snapshot);
        setSyncError(null);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          markFirestoreQuotaExceeded();
          setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يتم استخدام مخزن العدسات المحلي.');
          return;
        }
        setSyncError(err.message || 'تعذر قراءة بيانات مخزن العدسات');
      },
      { legacyUserUid: lensUserUid },
    );

    return unsub;
  }, [lensUserUid, lensUserAuthorized, reconnectTick]);

  // Subscribe to persistent shop Firestore lens ledgers, movements, and JSON-mode snapshot
  const shopUserUid = shopUser?.uid || null;
  const shopUserAuthorized = isAuthorizedAdminUser(shopUser);
  useEffect(() => {
    if (!shopUserUid || !shopUserAuthorized) return;
    if (isFirestoreQuotaCooldownActive()) {
      setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يتم حفظ حركات العدسات محلياً.');
      return;
    }
    const unsub = subscribeToLensOrdersFirestore(
      shopUserUid,
      {
        onLedgers: (cloudLedgers) => {
          const next: LensOrdersState = {
            ...ordersStateRef.current,
            ledgerByCustomerId: {
              ...ordersStateRef.current.ledgerByCustomerId,
              ...cloudLedgers,
            },
          };
          ordersStateRef.current = next;
          setOrdersState(next);
          writeLensOrdersState(next);
        },
        onMovements: (cloudMovements) => {
          const mergedMap = new Map<string, LensMovementRecord>();
          for (const m of cloudMovements) mergedMap.set(m.id, m);
          for (const m of ordersStateRef.current.movements || []) {
            if (!mergedMap.has(m.id)) mergedMap.set(m.id, m);
          }
          const merged = Array.from(mergedMap.values()).sort(
            (a, b) => b.createdAtMs - a.createdAtMs
          );
          const next: LensOrdersState = {
            ...ordersStateRef.current,
            movements: merged,
          };
          ordersStateRef.current = next;
          setOrdersState(next);
          writeLensOrdersState(next);
        },
        onSnapshotDoc: (cloudSnapshot) => {
          const cur = inventoryRef.current;
          if (cur && cur.source === 'cloud' && cur.sheetOrder.length > 0) return;
          if (cloudSnapshot && cloudSnapshot.source === 'json') {
            if (!cur || cloudSnapshot.updatedAt >= cur.updatedAt) {
              inventoryRef.current = cloudSnapshot;
              setInventory(cloudSnapshot);
              writeCachedInventory(cloudSnapshot);
            }
          }
        },
        onError: (err) => {
          if (isFirestoreQuotaError(err)) {
            markFirestoreQuotaExceeded();
            setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يتم حفظ حركات العدسات محلياً.');
            return;
          }
          setSyncError(err.message || 'تعذر مزامنة سجل خصم العدسات');
        },
      },
      { sharedScopeId: SHARED_LENS_INVENTORY_ID },
    );
    return unsub;
  }, [shopUserUid, shopUserAuthorized, reconnectTick]);

  const connectCloud = useCallback(async (): Promise<boolean> => {
    setConnecting(true);
    setAuthError(null);
    setSyncError(null);
    try {
      await signInToLensInventory();
      return true;
    } catch (err) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      const summary = formatFirebaseAuthError(err, hostname);
      setAuthError(summary);
      return false;
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnectCloud = useCallback(async () => {
    setAuthError(null);
    setSyncError(null);
    await signOutLensInventory();
  }, []);

  const importJsonText = useCallback((jsonText: string): LensInventorySnapshot => {
    const parsed = parseLensInventoryBackupJson(jsonText);
    inventoryRef.current = parsed;
    setInventory(parsed);
    writeCachedInventory(parsed);
    setSyncError(null);
    const activeShopUser = shopUserRef.current;
    if (isAuthorizedAdminUser(activeShopUser)) {
      void saveShopLensSnapshotToFirestore(SHARED_LENS_INVENTORY_ID, parsed).catch(() => {});
    }
    return parsed;
  }, []);

  const clearInventory = useCallback(() => {
    inventoryRef.current = null;
    setInventory(null);
    writeCachedInventory(null);
    const activeShopUser = shopUserRef.current;
    if (isAuthorizedAdminUser(activeShopUser)) {
      void clearShopLensSnapshotFromFirestore(SHARED_LENS_INVENTORY_ID).catch(() => {});
    }
  }, []);

  const commitOrdersState = useCallback((next: LensOrdersState) => {
    ordersStateRef.current = next;
    setOrdersState(next);
    writeLensOrdersState(next);
  }, []);

  const validateOrderLensAvailability = useCallback(
    (customer: CustomerRecord): LensDeductionPlan => {
      const currentInv = inventoryRef.current;
      const previousLedger = ordersStateRef.current.ledgerByCustomerId[customer.id] || null;
      return evaluateAndPlanCustomerLensDeduction({
        customer,
        inventory: currentInv,
        previousLedgerEntry: previousLedger,
        strictStockCheck: true,
        ownerId: shopUserRef.current ? SHARED_LENS_INVENTORY_ID : undefined,
      });
    },
    []
  );

  const syncOrderLensDeductions = useCallback(
    async (
      customer: CustomerRecord,
      options?: {
        strictStockCheck?: boolean;
        requirePreferredSheetMatch?: boolean;
        qrScannedOnly?: boolean;
        eyeMode?: LensDeductionEyeMode;
      }
    ): Promise<{
      deductedCount: number;
      restoredCount: number;
      missingOrders: LensMissingOrder[];
      netDeltasCount: number;
      skippedReason?: string;
    }> =>
      runSerialized(async () => {
        const currentInv = inventoryRef.current;
        const currentOrders = ordersStateRef.current;
        const previousLedger = currentOrders.ledgerByCustomerId[customer.id] || null;
        const activeShopUser = shopUserRef.current;
        const sharedOwnerId = activeShopUser ? SHARED_LENS_INVENTORY_ID : undefined;
        const nowMs = Date.now();

        const plan = evaluateAndPlanCustomerLensDeduction({
          customer,
          inventory: currentInv,
          previousLedgerEntry: previousLedger,
          strictStockCheck: options?.strictStockCheck ?? true,
          requirePreferredSheetMatch: options?.requirePreferredSheetMatch ?? false,
          qrScannedOnly: options?.qrScannedOnly ?? false,
          eyeMode: options?.eyeMode ?? 'both',
          ownerId: sharedOwnerId,
          nowMs,
        });

        if (plan.skippedReason === 'no-inventory') {
          return {
            deductedCount: 0,
            restoredCount: 0,
            missingOrders: [],
            netDeltasCount: 0,
            skippedReason: 'no-inventory',
          };
        }

        if (plan.blocked) {
          throw new Error(plan.shortageMessage || 'رصيد العدسات غير كافٍ لإتمام البيع');
        }

        let updatedInv = currentInv;
        if (plan.netDeltas.length > 0 && currentInv) {
          const activeLensUser = lensUserRef.current;
          if (
            currentInv.source === 'cloud' &&
            isAuthorizedAdminUser(activeLensUser) &&
            !isFirestoreQuotaCooldownActive()
          ) {
            try {
              await commitLensCellDeltasTx(SHARED_LENS_INVENTORY_ID, plan.netDeltas);
            } catch (err) {
              if (isFirestoreQuotaError(err)) {
                markFirestoreQuotaExceeded();
                setSyncError('تم خصم العدسات محلياً لأن الحصة اليومية للسحابة ممتلئة مؤقتاً.');
              } else if (isFirestoreUnavailableError(err)) {
                setSyncError('تم خصم العدسات محلياً لأن الاتصال بالسحابة متوقف مؤقتاً.');
              } else {
                throw err;
              }
            }
          }
          updatedInv = applyLensCellDeltasToSnapshot(currentInv, plan.netDeltas, nowMs);
          const syncedTs = syncDeltasToLensAppStorage(plan.netDeltas, updatedInv, nowMs);
          if (syncedTs !== updatedInv.updatedAt) {
            updatedInv = { ...updatedInv, updatedAt: syncedTs };
          }
          inventoryRef.current = updatedInv;
          setInventory(updatedInv);
          writeCachedInventory(updatedInv);
        }

        const nextLedgerEntry: LensOrderLedgerEntry | null =
          plan.allocations.length > 0
            ? {
                customerId: customer.id,
                ownerId: sharedOwnerId,
                state: 'deducted',
                allocations: plan.allocations,
                deductedAtMs: previousLedger?.deductedAtMs || nowMs,
                updatedAtMs: nowMs,
              }
            : previousLedger
              ? {
                  customerId: customer.id,
                  ownerId: sharedOwnerId,
                  state: 'restored',
                  allocations: [],
                  restoredAtMs: nowMs,
                  updatedAtMs: nowMs,
                }
              : null;

        if (
          isAuthorizedAdminUser(activeShopUser) &&
          nextLedgerEntry &&
          (plan.netDeltas.length > 0 || !previousLedger)
        ) {
          try {
            await commitLensLedgerAndMovementsTx({
              ownerId: SHARED_LENS_INVENTORY_ID,
              ledgerEntry: nextLedgerEntry,
              movementRecords: plan.movementRecords,
              updatedSnapshot:
                updatedInv && updatedInv.source === 'json' && plan.netDeltas.length > 0
                  ? updatedInv
                  : undefined,
            });
          } catch (err) {
            if (isFirestoreQuotaError(err) || isFirestoreUnavailableError(err)) {
              setSyncError('تم حفظ خصم العدسات محلياً لأن الحصة اليومية أو الاتصال متوقف مؤقتاً.');
            } else {
              throw err;
            }
          }
        }

        const nextLedger = { ...currentOrders.ledgerByCustomerId };
        if (nextLedgerEntry && nextLedgerEntry.state === 'deducted') {
          nextLedger[customer.id] = nextLedgerEntry;
        } else {
          delete nextLedger[customer.id];
        }

        const nextMissingOrders = mergeMissingLensOrdersForCustomer(
          currentOrders.missingOrders,
          customer.id,
          plan.missingOrders,
          nowMs
        );

        const existingMovIds = new Set((currentOrders.movements || []).map((m) => m.id));
        const addedMovs = plan.movementRecords.filter((m) => !existingMovIds.has(m.id));
        const nextMovements =
          addedMovs.length > 0
            ? [...addedMovs, ...(currentOrders.movements || [])]
            : currentOrders.movements || [];

        commitOrdersState({
          ledgerByCustomerId: nextLedger,
          missingOrders: nextMissingOrders,
          movements: nextMovements,
        });

        return {
          deductedCount: plan.deductedCount,
          restoredCount: plan.restoredCount,
          missingOrders: plan.missingOrders,
          netDeltasCount: plan.netDeltas.length,
          skippedReason: plan.skippedReason,
        };
      }),
    [commitOrdersState, runSerialized]
  );

  const restoreOrderLensDeductions = useCallback(
    async (
      customerId: string,
      customerName = '',
      reason?: string
    ): Promise<{ restoredCount: number }> =>
      runSerialized(async () => {
        const currentInv = inventoryRef.current;
        const currentOrders = ordersStateRef.current;
        const prevLedger = currentOrders.ledgerByCustomerId[customerId];
        const deltas = buildRestoreLensDeltas(prevLedger);
        const restoredCount = deltas.reduce((s, d) => s + d.delta, 0);
        const activeShopUser = shopUserRef.current;
        const sharedOwnerId = activeShopUser ? SHARED_LENS_INVENTORY_ID : undefined;
        const nowMs = Date.now();

        const restoreMovements = buildRestoreLensMovementRecords({
          customerId,
          customerName,
          ledgerEntry: prevLedger,
          inventory: currentInv,
          ownerId: sharedOwnerId,
          reason,
          nowMs,
        });

        let updatedInv = currentInv;
        if (deltas.length > 0 && currentInv) {
          const activeLensUser = lensUserRef.current;
          if (
            currentInv.source === 'cloud' &&
            isAuthorizedAdminUser(activeLensUser) &&
            !isFirestoreQuotaCooldownActive()
          ) {
            try {
              await commitLensCellDeltasTx(SHARED_LENS_INVENTORY_ID, deltas);
            } catch (err) {
              if (isFirestoreQuotaError(err)) {
                markFirestoreQuotaExceeded();
                setSyncError('تم استعادة رصيد العدسات محلياً لأن الحصة اليومية للسحابة ممتلئة مؤقتاً.');
              } else if (isFirestoreUnavailableError(err)) {
                setSyncError('تم استعادة رصيد العدسات محلياً لأن الاتصال بالسحابة متوقف مؤقتاً.');
              } else {
                throw err;
              }
            }
          }
          updatedInv = applyLensCellDeltasToSnapshot(currentInv, deltas, nowMs);
          const syncedTs = syncDeltasToLensAppStorage(deltas, updatedInv, nowMs);
          if (syncedTs !== updatedInv.updatedAt) {
            updatedInv = { ...updatedInv, updatedAt: syncedTs };
          }
          inventoryRef.current = updatedInv;
          setInventory(updatedInv);
          writeCachedInventory(updatedInv);
        }

        if (isAuthorizedAdminUser(activeShopUser) && prevLedger) {
          try {
            await commitLensLedgerAndMovementsTx({
              ownerId: SHARED_LENS_INVENTORY_ID,
              ledgerEntry: {
                customerId,
                ownerId: SHARED_LENS_INVENTORY_ID,
                state: 'restored',
                allocations: [],
                restoredAtMs: nowMs,
                updatedAtMs: nowMs,
              },
              movementRecords: restoreMovements,
              updatedSnapshot:
                updatedInv && updatedInv.source === 'json' && deltas.length > 0
                  ? updatedInv
                  : undefined,
            });
          } catch (err) {
            if (isFirestoreQuotaError(err) || isFirestoreUnavailableError(err)) {
              setSyncError('تم استعادة رصيد العدسات محلياً لأن الحصة اليومية أو الاتصال متوقف مؤقتاً.');
            } else {
              throw err;
            }
          }
        }

        const nextLedger = { ...currentOrders.ledgerByCustomerId };
        delete nextLedger[customerId];
        const nextMissing = currentOrders.missingOrders.filter(
          (o) => !(o.customerId === customerId && o.status === 'pending')
        );
        const existingMovIds = new Set((currentOrders.movements || []).map((m) => m.id));
        const addedMovs = restoreMovements.filter((m) => !existingMovIds.has(m.id));
        const nextMovements =
          addedMovs.length > 0
            ? [...addedMovs, ...(currentOrders.movements || [])]
            : currentOrders.movements || [];

        commitOrdersState({
          ledgerByCustomerId: nextLedger,
          missingOrders: nextMissing,
          movements: nextMovements,
        });

        return { restoredCount };
      }),
    [commitOrdersState, runSerialized]
  );

  const updateMissingOrderStatus = useCallback(
    (orderId: string, status: LensMissingOrderStatus) => {
      const current = ordersStateRef.current;
      const nextMissing = current.missingOrders.map((o) =>
        o.id === orderId ? { ...o, status, updatedAtMs: Date.now() } : o
      );
      commitOrdersState({
        ...current,
        missingOrders: nextMissing,
      });
    },
    [commitOrdersState]
  );

  const removeMissingOrder = useCallback(
    (orderId: string) => {
      const current = ordersStateRef.current;
      const nextMissing = current.missingOrders.filter((o) => o.id !== orderId);
      commitOrdersState({
        ...current,
        missingOrders: nextMissing,
      });
    },
    [commitOrdersState]
  );

  const adjustLensCellStock = useCallback(
    async (params: {
      sheetId?: string;
      sheetName?: string;
      sph: string;
      cyl?: string;
      delta?: number;
      qty?: number;
      reason?: string;
    }): Promise<{ sheetName: string; cellKey: string; qtyBefore: number; qtyAfter: number; delta: number }> =>
      runSerialized(async () => {
        const currentInv = inventoryRef.current;
        if (!currentInv || !currentInv.sheets || Object.keys(currentInv.sheets).length === 0) {
          throw new Error('مخزن العدسات غير محمل حالياً.');
        }

        const needleId = (params.sheetId || '').trim();
        const needleName = (params.sheetName || '').trim().toLowerCase();
        const targetSheet =
          (needleId && currentInv.sheets[needleId]) ||
          (needleName
            ? Object.values(currentInv.sheets).find((s) =>
                s.name.toLowerCase().includes(needleName),
              )
            : undefined) ||
          currentInv.sheets[currentInv.sheetOrder[0]];

        if (!targetSheet) {
          throw new Error('لم يتم العثور على صفحة العدسات المطلوبة.');
        }

        const normalizeDiopter = (raw: string | undefined): string => {
          const clean = String(raw ?? '0').trim().replace(',', '.');
          const num = Number.parseFloat(clean);
          if (!Number.isFinite(num)) return '0.00';
          const rounded = Math.round(num * 4) / 4;
          if (Math.abs(rounded) < 0.001) return '0.00';
          return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}`;
        };

        const normSph = normalizeDiopter(params.sph);
        const normCyl = normalizeDiopter(params.cyl || '0');
        const cellKey = `${normSph}|${normCyl}`;
        const existingKey =
          Object.keys(targetSheet.q || {}).find((k) => {
            const [sPart, cPart] = k.split('|');
            return normalizeDiopter(sPart) === normSph && normalizeDiopter(cPart) === normCyl;
          }) || cellKey;

        const qtyBefore = Math.max(0, Math.floor(Number(targetSheet.q?.[existingKey]) || 0));
        const rawDelta =
          params.delta !== undefined
            ? Math.trunc(params.delta)
            : params.qty !== undefined
              ? Math.max(0, Math.trunc(params.qty)) - qtyBefore
              : 0;
        const qtyAfter = Math.max(0, qtyBefore + rawDelta);
        const effectiveDelta = qtyAfter - qtyBefore;

        if (effectiveDelta !== 0) {
          const deltas = [
            {
              sheetId: targetSheet.id,
              sheetName: targetSheet.name,
              cellKey: existingKey,
              delta: effectiveDelta,
            },
          ];
          const nowMs = Date.now();
          const activeLensUser = lensUserRef.current;
          if (
            currentInv.source === 'cloud' &&
            isAuthorizedAdminUser(activeLensUser) &&
            !isFirestoreQuotaCooldownActive()
          ) {
            try {
              await commitLensCellDeltasTx(SHARED_LENS_INVENTORY_ID, deltas);
            } catch (err) {
              if (isFirestoreQuotaError(err)) {
                markFirestoreQuotaExceeded();
                setSyncError('تم تعديل رصيد العدسات محلياً لأن الحصة اليومية للسحابة ممتلئة مؤقتاً.');
              } else if (isFirestoreUnavailableError(err)) {
                setSyncError('تم تعديل رصيد العدسات محلياً لأن الاتصال بالسحابة متوقف مؤقتاً.');
              } else {
                throw err;
              }
            }
          }
          let updatedInv = applyLensCellDeltasToSnapshot(currentInv, deltas, nowMs);
          const syncedTs = syncDeltasToLensAppStorage(deltas, updatedInv, nowMs);
          if (syncedTs !== updatedInv.updatedAt) {
            updatedInv = { ...updatedInv, updatedAt: syncedTs };
          }
          inventoryRef.current = updatedInv;
          setInventory(updatedInv);
          writeCachedInventory(updatedInv);
        }

        return {
          sheetName: targetSheet.name,
          cellKey: existingKey,
          qtyBefore,
          qtyAfter,
          delta: effectiveDelta,
        };
      }),
    [runSerialized]
  );

  const summary = summarizeLensInventory(inventory);
  const pendingMissingOrdersCount = ordersState.missingOrders.filter(
    (o) => o.status === 'pending'
  ).length;

  return {
    lensUser,
    inventory,
    summary,
    connecting,
    authError,
    syncError,
    firebaseProjectId: LENS_INVENTORY_FIREBASE_CONFIG.projectId,
    missingOrders: ordersState.missingOrders,
    pendingMissingOrdersCount,
    ledgerByCustomerId: ordersState.ledgerByCustomerId,
    lensMovements: ordersState.movements || [],
    connectCloud,
    disconnectCloud,
    importJsonText,
    clearInventory,
    validateOrderLensAvailability,
    syncOrderLensDeductions,
    restoreOrderLensDeductions,
    adjustLensCellStock,
    updateMissingOrderStatus,
    removeMissingOrder,
    dismissError: () => {
      setAuthError(null);
      setSyncError(null);
    },
  };
}

export type LensInventoryBridge = ReturnType<typeof useLensInventory>;
