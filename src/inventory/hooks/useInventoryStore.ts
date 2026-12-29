import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  deleteField,
  documentId,
  getDoc,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  FIRESTORE_QUOTA_CLEARED_EVENT,
  handleFirestoreError,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  isFirestoreUnavailableError,
  markFirestoreQuotaExceeded,
  OperationType,
} from '../../lib/firebase';
import {
  isFirestorePermissionDeniedError,
  shouldFetchSecondaryFromServer,
} from '../../utils/firestoreWriteGuard';
import {
  ALL_BRANCHES_ID,
  CreateModelWithVariantsInput,
  DEFAULT_INVENTORY_CATEGORIES,
  DEFAULT_INV_SETTINGS,
  DEFAULT_MAIN_BRANCH_ID,
  InvBackupPayload,
  InvBackupRecord,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvCountItem,
  InvCountSession,
  InvImage,
  InvModel,
  InvMovement,
  InvPurchase,
  InvPurchaseLine,
  InvSaleLine,
  InvSaleLink,
  InvSaleOutboxJob,
  InvSettings,
  InvSource,
  InvVariant,
  StockAdjustmentInput,
  TransferStockInput,
  UpdateModelInput,
} from '../types';
import { getInvDict } from '../i18n';
import { allocateUniqueBarcodes, sanitizeBarcodeValue } from '../lib/barcode';
import { buildInventoryBackupPayload } from '../lib/backup';
import {
  buildDefaultBranch,
  getBranchDisplayName,
  getVariantBranchBreakdown,
  isDefaultMainBranch,
  planBranchStockTransfers,
  projectVariantsForBranch,
  resolveEffectiveBranch,
  resolveVariantBranchQty,
} from '../lib/branches';
import { applyCountScan } from '../lib/counting';
import { ExcelImportValidatedRow } from '../lib/excel';
import { generateInvId, invCol, invCountItemsCol, invDoc, makeBarcodeDocId, makeBranchStockId, makeSkuDocId } from '../lib/inventoryDb';
import { chunkImageIds, collectMissingImageIds, mergeInvImages } from '../lib/imageSync';
import {
  addVariantToModelTx,
  adjustVariantStockTx,
  applySaleDeductionTx,
  applySaleRestoreTx,
  approveCountSessionTx,
  cancelCountSessionInFirestore,
  createCountSessionInFirestore,
  createModelWithVariantsTx,
  ensureDefaultBranchInFirestore,
  ensureDefaultCategoriesInFirestore,
  moveModelsCategoryInFirestore,
  permanentlyDeleteBranchInFirestore,
  permanentlyDeleteCategoryInFirestore,
  permanentlyDeleteModelInFirestore,
  permanentlyDeleteVariantInFirestore,
  recordPurchaseTx,
  reconcileSaleLinkTx,
  saveBackupMetadataInFirestore,
  saveBranchInFirestore,
  saveCategoryInFirestore,
  saveCountItemInFirestore,
  saveInvSettingsInFirestore,
  setModelTrashStatusInFirestore,
  setVariantTrashStatusInFirestore,
  transferStockTx,
  updateModelInFirestore,
  updateVariantInFirestore,
  upsertSaleLinkInFirestore,
} from '../lib/inventoryOps';
import {
  computeSaleDeduction,
  computeSaleReconciliation,
  computeSaleRestore,
  loadSaleOutbox,
  SaleReconciliationResult,
  saveSaleOutbox,
} from '../lib/saleIntegration';
import { buildModelSearchText, normalizeSearchText, normalizeSku, toFirestoreSafeId } from '../lib/search';
import { normalizeInvSettings } from '../lib/settings';

const LOCAL_STATE_KEY = 'mido_inv_local_state_v1';
const ACTIVE_BRANCH_KEY = 'mido_inv_active_branch_v1';
const BROADCAST_CHANNEL_NAME = 'mido_inventory_sync_v1';
const INV_SECONDARY_SYNC_KEY_PREFIX = 'mido_inv_secondary_sync_at_v1_';

interface LocalInventoryState {
  branches: InvBranch[];
  branchStock: InvBranchStock[];
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  images: InvImage[];
  movements: InvMovement[];
  saleLinks: InvSaleLink[];
  purchases: InvPurchase[];
  counts: InvCountSession[];
  countItems: Record<string, InvCountItem[]>;
  settings: InvSettings;
  backups: InvBackupRecord[];
  barcodeCounter: number;
  updatedAtMs: number;
}

function buildInitialDefaultCategories(ownerId = 'local'): InvCategory[] {
  return DEFAULT_INVENTORY_CATEGORIES.map((c) => ({
    ...c,
    ownerId,
    status: 'active',
  }));
}

function createInitialLocalState(): LocalInventoryState {
  return {
    branches: [buildDefaultBranch('local')],
    branchStock: [],
    categories: buildInitialDefaultCategories('local'),
    models: [],
    variants: [],
    images: [],
    movements: [],
    saleLinks: [],
    purchases: [],
    counts: [],
    countItems: {},
    settings: {
      ownerId: 'local',
      ...DEFAULT_INV_SETTINGS,
    },
    backups: [],
    barcodeCounter: 1,
    updatedAtMs: Date.now(),
  };
}

function readStoredActiveBranchId(): string {
  if (typeof window === 'undefined') return DEFAULT_MAIN_BRANCH_ID;
  try {
    return localStorage.getItem(ACTIVE_BRANCH_KEY) || DEFAULT_MAIN_BRANCH_ID;
  } catch {
    return DEFAULT_MAIN_BRANCH_ID;
  }
}

const LEGACY_REMOVED_LENS_CATEGORY_SLUGS = new Set(['bn', 'phg', 'mix']);
const LEGACY_REMOVED_LENS_CATEGORY_IDS = new Set([
  'cat_lens_bn',
  'cat_lens_phg',
  'cat_lens_mix',
]);

function isLegacyRemovedLensCategory(
  cat: Pick<InvCategory, 'id' | 'slug' | 'isDefault'>,
  referencedCategoryIds: Set<string>
): boolean {
  if (referencedCategoryIds.has(cat.id)) return false;
  const cleanId = String(cat.id || '').trim();
  const cleanSlug = String(cat.slug || '').trim().toLowerCase();
  if (LEGACY_REMOVED_LENS_CATEGORY_IDS.has(cleanId)) return true;
  if (cleanId.startsWith('cat_lens_')) return true;
  if (cat.isDefault && LEGACY_REMOVED_LENS_CATEGORY_SLUGS.has(cleanSlug)) return true;
  return false;
}

function readLocalState(): LocalInventoryState {
  if (typeof window === 'undefined') return createInitialLocalState();
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (!raw) {
      const init = createInitialLocalState();
      localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw) as Partial<LocalInventoryState>;
    const branches =
      Array.isArray(parsed.branches) && parsed.branches.length > 0
        ? parsed.branches
        : [buildDefaultBranch('local')];
    const models = Array.isArray(parsed.models) ? parsed.models : [];
    const referencedCatIds = new Set(models.map((m) => m.categoryId).filter(Boolean));
    const rawCategories =
      Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories
        : buildInitialDefaultCategories('local');
    const categories = rawCategories.filter(
      (c) => !isLegacyRemovedLensCategory(c, referencedCatIds)
    );
    return {
      branches,
      branchStock: Array.isArray(parsed.branchStock) ? parsed.branchStock : [],
      categories:
        categories.length > 0 ? categories : buildInitialDefaultCategories('local'),
      models,
      variants: Array.isArray(parsed.variants) ? parsed.variants : [],
      images: Array.isArray(parsed.images) ? parsed.images : [],
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      saleLinks: Array.isArray(parsed.saleLinks) ? parsed.saleLinks : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      counts: Array.isArray(parsed.counts) ? parsed.counts : [],
      countItems: parsed.countItems && typeof parsed.countItems === 'object' ? parsed.countItems : {},
      settings: parsed.settings
        ? { ...DEFAULT_INV_SETTINGS, ...parsed.settings, ownerId: 'local' }
        : { ownerId: 'local', ...DEFAULT_INV_SETTINGS },
      backups: Array.isArray(parsed.backups) ? parsed.backups : [],
      barcodeCounter: Math.max(1, Number(parsed.barcodeCounter) || 1),
      updatedAtMs: Number(parsed.updatedAtMs) || Date.now(),
    };
  } catch {
    return createInitialLocalState();
  }
}

export interface UseInventoryStoreOptions {
  loadHeavyHistory?: boolean;
}

export function useInventoryStore(source: InvSource, options?: UseInventoryStoreOptions) {
  const loadHeavyHistory = options?.loadHeavyHistory ?? true;
  const [user, setUser] = useState<User | null>(() => auth.currentUser);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [localState, setLocalState] = useState<LocalInventoryState>(() => readLocalState());
  const localStateRef = useRef<LocalInventoryState>(localState);
  localStateRef.current = localState;

  // Cloud state
  const [cloudBranches, setCloudBranches] = useState<InvBranch[]>([]);
  const [cloudBranchStock, setCloudBranchStock] = useState<InvBranchStock[]>([]);
  const [cloudCategories, setCloudCategories] = useState<InvCategory[]>([]);
  const [cloudModels, setCloudModels] = useState<InvModel[]>([]);
  const [cloudVariants, setCloudVariants] = useState<InvVariant[]>([]);
  const [cloudImages, setCloudImages] = useState<InvImage[]>([]);
  const [cloudMovements, setCloudMovements] = useState<InvMovement[]>([]);
  const [cloudSaleLinks, setCloudSaleLinks] = useState<InvSaleLink[]>([]);
  const [cloudPurchases, setCloudPurchases] = useState<InvPurchase[]>([]);
  const [cloudCounts, setCloudCounts] = useState<InvCountSession[]>([]);
  const [cloudCountItems, setCloudCountItems] = useState<Record<string, InvCountItem[]>>({});
  const [cloudSettings, setCloudSettings] = useState<InvSettings | null>(null);
  const [cloudBackups, setCloudBackups] = useState<InvBackupRecord[]>([]);

  const [activeBranchIdState, setActiveBranchIdState] = useState<string>(() => readStoredActiveBranchId());
  const [activeCountSessionId, setActiveCountSessionId] = useState<string | null>(null);
  const [outboxJobs, setOutboxJobs] = useState<InvSaleOutboxJob[]>(() => loadSaleOutbox());
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number>(() => Date.now());
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudLoaded, setCloudLoaded] = useState(false);
  const [imagesBootstrappedForUid, setImagesBootstrappedForUid] = useState<string | null>(null);
  const [missingImageSweepTick, setMissingImageSweepTick] = useState(0);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const seededDefaultCategoriesForUidRef = useRef<string | null>(null);
  const seededDefaultBranchForUidRef = useRef<string | null>(null);
  const dailyBackupCheckedRef = useRef<string | null>(null);
  const quotaPausedRef = useRef<boolean>(false);
  const invSettingsExistOnServerRef = useRef<boolean | null>(null);
  const invSettingsDocIdRef = useRef<string>('mido_shop_shared');
  const activeCloudUnsubsRef = useRef<Array<() => void>>([]);
  const heavyHistoryLoadedForUidRef = useRef<string | null>(null);
  const attemptedMissingImageIdsRef = useRef<Set<string>>(new Set());
  const missingImageFetchInFlightRef = useRef<boolean>(false);

  const isCloudActive = Boolean(user && user.emailVerified);
  const ownerId = user?.uid || 'local';

  // Auth subscription
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      quotaPausedRef.current = false;
      invSettingsExistOnServerRef.current = null;
      attemptedMissingImageIdsRef.current = new Set();
      missingImageFetchInFlightRef.current = false;
      setImagesBootstrappedForUid(null);
      invSettingsDocIdRef.current = 'mido_shop_shared';
      if (!u || !u.emailVerified) {
        setCloudLoaded(false);
        seededDefaultCategoriesForUidRef.current = null;
        seededDefaultBranchForUidRef.current = null;
      }
    });
    return () => unsub();
  }, []);

  const [listenerReconnectTick, setListenerReconnectTick] = useState(0);

  // Online/offline detection & quota-recovery listener wake-up
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (quotaPausedRef.current) {
        quotaPausedRef.current = false;
        setListenerReconnectTick((t) => t + 1);
      }
    };
    const onOffline = () => setIsOnline(false);
    const onQuotaCleared = () => {
      quotaPausedRef.current = false;
      setSyncError(null);
      setListenerReconnectTick((t) => t + 1);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(FIRESTORE_QUOTA_CLEARED_EVENT, onQuotaCleared);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(FIRESTORE_QUOTA_CLEARED_EVENT, onQuotaCleared);
    };
  }, []);

  // Cross-tab & same-origin BroadcastChannel + storage sync
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (evt) => {
        if (evt.data?.type === 'INV_LOCAL_UPDATED') {
          setLocalState(readLocalState());
          setLastSyncedAtMs(Date.now());
        } else if (evt.data?.type === 'INV_OUTBOX_UPDATED') {
          setOutboxJobs(loadSaleOutbox());
        } else if (evt.data?.type === 'INV_BRANCH_UPDATED' && typeof evt.data.branchId === 'string') {
          setActiveBranchIdState(evt.data.branchId);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_STATE_KEY) {
        setLocalState(readLocalState());
        setLastSyncedAtMs(Date.now());
      } else if (e.key === ACTIVE_BRANCH_KEY && e.newValue) {
        setActiveBranchIdState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, []);

  const commitLocalState = useCallback(
    (updater: (prev: LocalInventoryState) => LocalInventoryState) => {
      const prev = localStateRef.current;
      const next = updater(prev);
      const stamped: LocalInventoryState = { ...next, updatedAtMs: Date.now() };
      localStateRef.current = stamped;
      try {
        localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(stamped));
        channelRef.current?.postMessage({ type: 'INV_LOCAL_UPDATED', at: stamped.updatedAtMs });
      } catch {
        // ignore storage quota errors
      }
      setLocalState(stamped);
      setLastSyncedAtMs(stamped.updatedAtMs);
    },
    []
  );

  // Cloud Firestore listeners (core live collections) + one-time fetches for low-churn/heavy collections
  const userUid = user?.uid || null;
  useEffect(() => {
    if (!isCloudActive || !userUid) return;
    const uid = userUid;
    let cancelled = false;
    const unsubs: Array<() => void> = [];
    activeCloudUnsubsRef.current = unsubs;

    const cleanupListeners = () => {
      while (unsubs.length > 0) {
        const u = unsubs.pop();
        try {
          u?.();
        } catch {
          // ignore unsubscribe errors
        }
      }
    };

    const pauseCloudForQuota = () => {
      markFirestoreQuotaExceeded();
      if (quotaPausedRef.current) return;
      quotaPausedRef.current = true;
      cleanupListeners();
      setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يعمل المخزن محلياً.');
    };

    const markSynced = () => {
      if (cancelled) return;
      quotaPausedRef.current = false;
      setLastSyncedAtMs(Date.now());
      setSyncError(null);
      setCloudLoaded(true);
    };

    const handleErr = (label: string) => (err: unknown) => {
      if (cancelled) return;
      if (isFirestoreQuotaError(err)) {
        pauseCloudForQuota();
        return;
      }
      if (isFirestoreUnavailableError(err)) {
        setSyncError('جاري إعادة الاتصال بخادم Firestore؛ المخزن يعمل محلياً.');
        return;
      }
      if (isFirestorePermissionDeniedError(err)) {
        try {
          handleFirestoreError(err, OperationType.LIST, label);
        } catch {
          // Structured error logged for diagnostics; keep local inventory operational
        }
        setSyncError('صلاحيات Firestore مرفوضة للمخزن؛ تأكد من نشر firestore.rules على قاعدة البيانات.');
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      setSyncError(`${label}: ${msg}`);
    };

    const readSecondarySyncAt = (): number => {
      try {
        const raw = localStorage.getItem(`${INV_SECONDARY_SYNC_KEY_PREFIX}${uid}`);
        const num = raw ? Number(raw) : 0;
        return Number.isFinite(num) ? num : 0;
      } catch {
        return 0;
      }
    };

    const writeSecondarySyncAt = (atMs = Date.now()) => {
      try {
        localStorage.setItem(`${INV_SECONDARY_SYNC_KEY_PREFIX}${uid}`, String(atMs));
      } catch {
        // ignore storage errors
      }
    };

    const bootstrapCloud = async () => {
      if (quotaPausedRef.current || isFirestoreQuotaCooldownActive()) {
        quotaPausedRef.current = true;
        setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يعمل المخزن محلياً.');
        return;
      }

      // 1. Real-time shared inventory settings listener (1 doc — instant sync across all authorized accounts)
      let settingsUnsub = () => {};
      const attachSettingsListener = (targetDocId: string) => {
        settingsUnsub = onSnapshot(
          invDoc('settings', targetDocId),
          (settingsSnap) => {
            if (cancelled) return;
            invSettingsDocIdRef.current = targetDocId;
            invSettingsExistOnServerRef.current = settingsSnap.exists();
            if (settingsSnap.exists()) {
              const mergedSettings: InvSettings = {
                ...DEFAULT_INV_SETTINGS,
                ...(settingsSnap.data() as Partial<InvSettings>),
                ownerId: uid,
              };
              setCloudSettings(mergedSettings);
              commitLocalState((prev) => ({
                ...prev,
                settings: { ...mergedSettings, ownerId: 'local' },
              }));
            } else {
              setCloudSettings({ ...localStateRef.current.settings, ownerId: uid });
            }
            if (!settingsSnap.metadata.fromCache) {
              markSynced();
            }
          },
          (err) => {
            if (
              targetDocId === 'mido_shop_shared' &&
              isFirestorePermissionDeniedError(err) &&
              !cancelled
            ) {
              settingsUnsub();
              attachSettingsListener(uid);
              return;
            }
            handleErr(`inv_settings/${targetDocId}`)(err);
          }
        );
      };
      attachSettingsListener('mido_shop_shared');
      unsubs.push(() => settingsUnsub());

      if (cancelled || quotaPausedRef.current) return;

      // 2. Real-time listeners for all live inventory collections (models, variants, branchStock, saleLinks, branches, categories)
      const attachSharedOrOwnedListener = (
        colName: 'models' | 'variants' | 'branchStock' | 'saleLinks',
        maxRows: number,
        onDocs: (docs: Array<{ data: () => unknown }>) => void,
        errLabel: string
      ) => {
        let activeUnsub = () => {};
        const attach = (useOwnedFilter: boolean) => {
          const q = useOwnedFilter
            ? query(invCol(colName), where('ownerId', '==', uid), limit(maxRows))
            : query(invCol(colName), limit(maxRows));
          activeUnsub = onSnapshot(
            q,
            (snap) => {
              onDocs(snap.docs);
              markSynced();
            },
            (err) => {
              if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelled) {
                activeUnsub();
                attach(true);
                return;
              }
              handleErr(errLabel)(err);
            }
          );
        };
        attach(false);
        unsubs.push(() => activeUnsub());
      };

      attachSharedOrOwnedListener(
        'models',
        300,
        (docs) => setCloudModels(docs.map((d) => d.data() as InvModel)),
        'inv_models'
      );

      attachSharedOrOwnedListener(
        'variants',
        400,
        (docs) => setCloudVariants(docs.map((d) => d.data() as InvVariant)),
        'inv_variants'
      );

      attachSharedOrOwnedListener(
        'branchStock',
        500,
        (docs) => setCloudBranchStock(docs.map((d) => d.data() as InvBranchStock)),
        'inv_branchStock'
      );

      attachSharedOrOwnedListener(
        'saleLinks',
        250,
        (docs) => setCloudSaleLinks(docs.map((d) => d.data() as InvSaleLink)),
        'inv_saleLinks'
      );

      // Real-time branches listener (keeps branch creation/edit/deletion synced instantly across authorized accounts)
      let branchesUnsub = () => {};
      const attachBranchesListener = (useOwnedFilter: boolean) => {
        const q = useOwnedFilter
          ? query(invCol('branches'), where('ownerId', '==', uid), limit(50))
          : query(invCol('branches'), limit(50));
        branchesUnsub = onSnapshot(
          q,
          (snap) => {
            if (cancelled) return;
            const list = snap.docs
              .map((d) => d.data() as InvBranch)
              .sort((a, b) => a.sortOrder - b.sortOrder);
            setCloudBranches(list);
            if (!snap.metadata.fromCache) markSynced();
            if (
              !snap.metadata.fromCache &&
              !quotaPausedRef.current &&
              seededDefaultBranchForUidRef.current !== uid
            ) {
              seededDefaultBranchForUidRef.current = uid;
              void ensureDefaultBranchInFirestore(uid, list)
                .then((seeded) => {
                  if (seeded && !cancelled) {
                    setCloudBranches((prev) =>
                      prev.some((b) => b.id === seeded.id) ? prev : [...prev, seeded]
                    );
                  }
                })
                .catch((err) => {
                  if (isFirestoreQuotaError(err)) {
                    pauseCloudForQuota();
                  } else if (isFirestorePermissionDeniedError(err)) {
                    setSyncError('صلاحيات الكتابة في Firestore مرفوضة للفروع؛ تأكد من نشر firestore.rules.');
                  } else if (!isFirestoreUnavailableError(err)) {
                    setSyncError(`inv_branches seed: ${err instanceof Error ? err.message : String(err)}`);
                  }
                });
            }
          },
          (err) => {
            if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelled) {
              branchesUnsub();
              attachBranchesListener(true);
              return;
            }
            handleErr('inv_branches')(err);
          }
        );
      };
      attachBranchesListener(false);
      unsubs.push(() => branchesUnsub());

      // Real-time categories listener
      let categoriesUnsub = () => {};
      const attachCategoriesListener = (useOwnedFilter: boolean) => {
        const q = useOwnedFilter
          ? query(invCol('categories'), where('ownerId', '==', uid), limit(100))
          : query(invCol('categories'), limit(100));
        categoriesUnsub = onSnapshot(
          q,
          (snap) => {
            if (cancelled) return;
            const list = snap.docs
              .map((d) => d.data() as InvCategory)
              .sort((a, b) => a.sortOrder - b.sortOrder);
            setCloudCategories(list);
            if (!snap.metadata.fromCache) markSynced();
            if (
              !snap.metadata.fromCache &&
              !quotaPausedRef.current &&
              seededDefaultCategoriesForUidRef.current !== uid
            ) {
              seededDefaultCategoriesForUidRef.current = uid;
              void ensureDefaultCategoriesInFirestore(uid, list)
                .then((added) => {
                  if (added.length > 0 && !cancelled) {
                    setCloudCategories((prev) => {
                      const seen = new Set(prev.map((c) => c.id));
                      const merged = [...prev, ...added.filter((c) => !seen.has(c.id))];
                      return merged.sort((a, b) => a.sortOrder - b.sortOrder);
                    });
                  }
                })
                .catch((err) => {
                  if (isFirestoreQuotaError(err)) {
                    pauseCloudForQuota();
                  } else if (isFirestorePermissionDeniedError(err)) {
                    setSyncError('صلاحيات الكتابة في Firestore مرفوضة للتصنيفات؛ تأكد من نشر firestore.rules.');
                  } else if (!isFirestoreUnavailableError(err)) {
                    setSyncError(`inv_categories seed: ${err instanceof Error ? err.message : String(err)}`);
                  }
                });
            }
          },
          (err) => {
            if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelled) {
              categoriesUnsub();
              attachCategoriesListener(true);
              return;
            }
            handleErr('inv_categories')(err);
          }
        );
      };
      attachCategoriesListener(false);
      unsubs.push(() => categoriesUnsub());

      // 3. Initial images bootstrap (cache-first within 6-hour TTL; targeted missing-image sync handles new uploads live)
      const fetchSecondaryFromServer = shouldFetchSecondaryFromServer(readSecondarySyncAt());
      const useSecondaryCacheOnly = !fetchSecondaryFromServer;

      const getImagesOnce = async () => {
        const sharedQ = query(invCol('images'), limit(80));
        if (useSecondaryCacheOnly) {
          return getDocsFromCache(sharedQ);
        }
        try {
          return await getDocs(sharedQ);
        } catch (err) {
          if (isFirestorePermissionDeniedError(err)) {
            return await getDocs(query(invCol('images'), where('ownerId', '==', uid), limit(80)));
          }
          throw err;
        }
      };

      const loadImagesOnce = async () => {
        if (cancelled || quotaPausedRef.current) return;
        try {
          const snap = await getImagesOnce();
          if (!cancelled && (!snap.empty || !useSecondaryCacheOnly)) {
            const loaded = snap.docs.map((d) => d.data() as InvImage);
            setCloudImages((prev) => mergeInvImages(prev, loaded));
          }
        } catch (err) {
          if (!useSecondaryCacheOnly) handleErr('inv_images')(err);
        } finally {
          if (!cancelled) {
            setImagesBootstrappedForUid(uid);
          }
        }
      };

      if (!cancelled && !quotaPausedRef.current) {
        await loadImagesOnce();
      } else if (!cancelled) {
        setImagesBootstrappedForUid(uid);
      }
      if (!cancelled && !quotaPausedRef.current && fetchSecondaryFromServer) {
        writeSecondarySyncAt(Date.now());
      }
    };

    void bootstrapCloud();

    return () => {
      cancelled = true;
      cleanupListeners();
      activeCloudUnsubsRef.current = [];
    };
  }, [commitLocalState, isCloudActive, userUid, listenerReconnectTick]);

  // Targeted missing-image fetch: bypasses the 80-doc bootstrap cap and 6-hour secondary cache TTL
  // for any model or variant imageId that isn't currently loaded in memory (e.g. >80 total images,
  // newly uploaded on another device/account, or cleared local cache).
  const latestImageSyncDataRef = useRef({ cloudModels, cloudVariants, cloudImages });
  latestImageSyncDataRef.current = { cloudModels, cloudVariants, cloudImages };

  useEffect(() => {
    if (!isCloudActive || !userUid || imagesBootstrappedForUid !== userUid) return;
    if (quotaPausedRef.current || isFirestoreQuotaCooldownActive()) return;
    if (missingImageFetchInFlightRef.current) return;

    const loadedImageIds = new Set(cloudImages.map((img) => img.id));
    const missingIds = collectMissingImageIds({
      models: cloudModels,
      variants: cloudVariants,
      loadedImageIds,
      attemptedIds: attemptedMissingImageIdsRef.current,
    });
    if (missingIds.length === 0) return;

    let unmountedForUser = false;
    let hadUnavailableError = false;
    missingImageFetchInFlightRef.current = true;
    const activeUid = userUid;

    const fetchMissingImages = async () => {
      try {
        const chunks = chunkImageIds(missingIds, 30);
        for (const chunk of chunks) {
          if (unmountedForUser || quotaPausedRef.current || user?.uid !== activeUid) break;

          const foundInCache: InvImage[] = [];
          const foundIds = new Set<string>();
          const chunkQ = query(invCol('images'), where(documentId(), 'in', chunk), limit(chunk.length));

          try {
            const cacheSnap = await getDocsFromCache(chunkQ);
            for (const d of cacheSnap.docs) {
              const data = d.data() as InvImage;
              if (data?.id && data.dataUrl) {
                foundInCache.push(data);
                foundIds.add(data.id);
              }
            }
          } catch {
            // Cache miss or unavailable; fall through to server query
          }

          if (foundInCache.length > 0 && !unmountedForUser) {
            setCloudImages((prev) => mergeInvImages(prev, foundInCache));
          }

          const stillMissing = chunk.filter((id) => !foundIds.has(id));
          if (stillMissing.length === 0) continue;

          try {
            const serverQ = query(
              invCol('images'),
              where(documentId(), 'in', stillMissing),
              limit(stillMissing.length)
            );
            const serverSnap = await getDocs(serverQ);
            const foundOnServer = serverSnap.docs
              .map((d) => d.data() as InvImage)
              .filter((img) => Boolean(img?.id && img.dataUrl));
            if (foundOnServer.length > 0 && !unmountedForUser) {
              setCloudImages((prev) => mergeInvImages(prev, foundOnServer));
            }
            for (const id of stillMissing) {
              attemptedMissingImageIdsRef.current.add(id);
            }
          } catch (err) {
            if (isFirestoreQuotaError(err)) {
              quotaPausedRef.current = true;
              markFirestoreQuotaExceeded();
              break;
            }
            if (isFirestoreUnavailableError(err)) {
              hadUnavailableError = true;
              break;
            }
            // Fallback to individual getDoc reads if `in` list query is restricted
            const fallbackFound: InvImage[] = [];
            for (const id of stillMissing) {
              if (unmountedForUser || quotaPausedRef.current) break;
              try {
                const snap = await getDoc(invDoc('images', id));
                if (snap.exists()) {
                  const data = snap.data() as InvImage;
                  if (data?.id && data.dataUrl) {
                    fallbackFound.push(data);
                  }
                }
                attemptedMissingImageIdsRef.current.add(id);
              } catch (singleErr) {
                if (isFirestoreQuotaError(singleErr)) {
                  quotaPausedRef.current = true;
                  markFirestoreQuotaExceeded();
                  break;
                }
                if (isFirestoreUnavailableError(singleErr)) {
                  hadUnavailableError = true;
                  break;
                }
                attemptedMissingImageIdsRef.current.add(id);
              }
            }
            if (fallbackFound.length > 0 && !unmountedForUser) {
              setCloudImages((prev) => mergeInvImages(prev, fallbackFound));
            }
            if (hadUnavailableError) break;
          }
        }
      } finally {
        missingImageFetchInFlightRef.current = false;
        if (
          !unmountedForUser &&
          !hadUnavailableError &&
          !quotaPausedRef.current &&
          !isFirestoreQuotaCooldownActive()
        ) {
          const latest = latestImageSyncDataRef.current;
          const latestLoaded = new Set(latest.cloudImages.map((img) => img.id));
          const remaining = collectMissingImageIds({
            models: latest.cloudModels,
            variants: latest.cloudVariants,
            loadedImageIds: latestLoaded,
            attemptedIds: attemptedMissingImageIdsRef.current,
          });
          if (remaining.length > 0) {
            setMissingImageSweepTick((t) => t + 1);
          }
        }
      }
    };

    void fetchMissingImages();

    return () => {
      unmountedForUser = true;
    };
    // Intentionally omit cloudImages/user object identity so transient writes don't abort in-flight sweeps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudModels, cloudVariants, imagesBootstrappedForUid, isCloudActive, missingImageSweepTick, userUid]);

  // Deferred fetch of heavy audit/purchase/count/backup collections ONLY when Inventory/Catalog is needed
  useEffect(() => {
    if (
      !loadHeavyHistory ||
      !isCloudActive ||
      !userUid ||
      quotaPausedRef.current ||
      isFirestoreQuotaCooldownActive() ||
      heavyHistoryLoadedForUidRef.current === userUid
    ) {
      return;
    }
    heavyHistoryLoadedForUidRef.current = userUid;
    let cancelled = false;
    const uid = userUid;

    const readSecondarySyncAt = (): number => {
      try {
        const raw = localStorage.getItem(`${INV_SECONDARY_SYNC_KEY_PREFIX}${uid}`);
        const num = raw ? Number(raw) : 0;
        return Number.isFinite(num) ? num : 0;
      } catch {
        return 0;
      }
    };
    const fetchSecondaryFromServer = shouldFetchSecondaryFromServer(readSecondarySyncAt());
    const useCacheOnly = !fetchSecondaryFromServer;

    const fetchHeavy = async <T extends { createdAtMs?: number; startedAtMs?: number }>(
      colName: 'movements' | 'purchases' | 'counts' | 'backups',
      orderField: 'createdAtMs' | 'startedAtMs',
      maxRows: number,
      setter: (rows: T[]) => void
    ) => {
      if (cancelled || quotaPausedRef.current) return;
      const orderedQ = query(invCol(colName), orderBy(orderField, 'desc'), limit(maxRows));
      if (useCacheOnly) {
        try {
          const cachedSnap = await getDocsFromCache(orderedQ);
          if (!cancelled && !cachedSnap.empty) {
            setter(cachedSnap.docs.map((d) => d.data() as T));
            return;
          }
        } catch {
          // ignore cache miss
        }
      }
      try {
        const snap = await getDocs(orderedQ);
        if (!cancelled) setter(snap.docs.map((d) => d.data() as T));
      } catch {
        try {
          const fallbackSnap = await getDocs(query(invCol(colName), limit(maxRows)));
          if (!cancelled) {
            const items = fallbackSnap.docs.map((d) => d.data() as T);
            items.sort((a, b) => ((b[orderField] as number) || 0) - ((a[orderField] as number) || 0));
            setter(items);
          }
        } catch (fallbackErr) {
          if (isFirestorePermissionDeniedError(fallbackErr)) {
            try {
              const ownedSnap = await getDocs(
                query(invCol(colName), where('ownerId', '==', uid), limit(maxRows))
              );
              if (!cancelled) {
                const items = ownedSnap.docs.map((d) => d.data() as T);
                items.sort(
                  (a, b) => ((b[orderField] as number) || 0) - ((a[orderField] as number) || 0)
                );
                setter(items);
              }
            } catch {
              // keep local/cached fallback silently
            }
          }
        }
      }
    };

    void Promise.allSettled([
      fetchHeavy<InvMovement>('movements', 'createdAtMs', 40, setCloudMovements),
      fetchHeavy<InvPurchase>('purchases', 'createdAtMs', 20, setCloudPurchases),
      fetchHeavy<InvCountSession>('counts', 'startedAtMs', 20, setCloudCounts),
      fetchHeavy<InvBackupRecord>('backups', 'createdAtMs', 3, setCloudBackups),
    ]);

    return () => {
      cancelled = true;
    };
  }, [loadHeavyHistory, isCloudActive, userUid]);

  // Active counting session items listener when cloud-active
  useEffect(() => {
    if (!isCloudActive || !userUid || !activeCountSessionId || quotaPausedRef.current || isFirestoreQuotaCooldownActive()) return;
    let cancelled = false;
    let activeUnsub = () => {};
    const attachItemsListener = (useOwnedFilter: boolean) => {
      const q = useOwnedFilter
        ? query(invCountItemsCol(activeCountSessionId), where('ownerId', '==', userUid), limit(500))
        : query(invCountItemsCol(activeCountSessionId), limit(500));
      activeUnsub = onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as InvCountItem);
          setCloudCountItems((prev) => ({ ...prev, [activeCountSessionId]: rows }));
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelled) {
            activeUnsub();
            attachItemsListener(true);
            return;
          }
          if (isFirestoreQuotaError(err)) {
            markFirestoreQuotaExceeded();
            quotaPausedRef.current = true;
            setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ يعمل المخزن محلياً.');
            activeUnsub();
            return;
          }
          if (isFirestoreUnavailableError(err)) {
            setSyncError('جاري إعادة الاتصال بخادم Firestore؛ المخزن يعمل محلياً.');
            return;
          }
          setSyncError(`inv_countItems: ${err.message}`);
        }
      );
    };
    attachItemsListener(false);
    return () => {
      cancelled = true;
      activeUnsub();
    };
  }, [isCloudActive, userUid, activeCountSessionId]);

  const branches = isCloudActive
    ? cloudBranches.length > 0
      ? cloudBranches
      : [buildDefaultBranch(ownerId)]
    : localState.branches;
  const branchStock = isCloudActive ? cloudBranchStock : localState.branchStock;

  const models = isCloudActive ? cloudModels : localState.models;
  const referencedCategoryIds = useMemo(
    () => new Set(models.map((m) => m.categoryId).filter(Boolean)),
    [models]
  );

  const rawCategories = isCloudActive
    ? cloudCategories.length > 0
      ? cloudCategories
      : buildInitialDefaultCategories(ownerId)
    : localState.categories;

  const categories = useMemo(
    () => rawCategories.filter((c) => !isLegacyRemovedLensCategory(c, referencedCategoryIds)),
    [rawCategories, referencedCategoryIds]
  );
  const variants = isCloudActive ? cloudVariants : localState.variants;
  const images = isCloudActive ? cloudImages : localState.images;
  const movements = isCloudActive ? cloudMovements : localState.movements;
  const saleLinks = isCloudActive ? cloudSaleLinks : localState.saleLinks;
  const purchases = isCloudActive ? cloudPurchases : localState.purchases;
  const counts = isCloudActive ? cloudCounts : localState.counts;
  const countItemsBySession = isCloudActive ? cloudCountItems : localState.countItems;
  const settings: InvSettings = isCloudActive
    ? cloudSettings || { ...localState.settings, ownerId }
    : localState.settings;
  const backups = isCloudActive ? cloudBackups : localState.backups;

  const imageMap = useMemo(() => new Map(images.map((img) => [img.id, img.dataUrl])), [images]);
  const existingBarcodesSet = useMemo(
    () => new Set(variants.map((v) => v.barcode.toUpperCase())),
    [variants]
  );

  const activeBranches = useMemo(
    () => branches.filter((b) => b.status === 'active').sort((a, b) => a.sortOrder - b.sortOrder),
    [branches]
  );

  const activeBranchId = useMemo(() => {
    if (activeBranchIdState === ALL_BRANCHES_ID) return ALL_BRANCHES_ID;
    const exists = activeBranches.some((b) => b.id === activeBranchIdState);
    if (exists) return activeBranchIdState;
    return activeBranches[0]?.id || DEFAULT_MAIN_BRANCH_ID;
  }, [activeBranchIdState, activeBranches]);

  const { branch: effectiveBranch, isConsolidatedAll } = useMemo(
    () => resolveEffectiveBranch(branches, activeBranchId, settings.language),
    [activeBranchId, branches, settings.language]
  );
  const effectiveBranchId = effectiveBranch.id;

  const setActiveBranchId = useCallback((nextBranchId: string) => {
    const clean = nextBranchId || DEFAULT_MAIN_BRANCH_ID;
    try {
      localStorage.setItem(ACTIVE_BRANCH_KEY, clean);
      channelRef.current?.postMessage({ type: 'INV_BRANCH_UPDATED', branchId: clean });
    } catch {
      // ignore storage quota errors
    }
    setActiveBranchIdState(clean);
  }, []);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.status === 'active').sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );
  const activeModels = useMemo(() => models.filter((m) => m.status === 'active'), [models]);
  const activeVariants = useMemo(() => variants.filter((v) => v.status === 'active'), [variants]);

  const branchVariants = useMemo(
    () =>
      projectVariantsForBranch({
        variants,
        branchId: activeBranchId,
        branchStock,
      }),
    [activeBranchId, branchStock, variants]
  );
  const activeBranchVariants = useMemo(
    () => branchVariants.filter((v) => v.status === 'active'),
    [branchVariants]
  );

  const lowStockAlerts = useMemo(
    () =>
      activeBranchVariants
        .filter((v) => v.qty <= v.lowStockThreshold)
        .sort((a, b) => a.qty - b.qty),
    [activeBranchVariants]
  );

  const getVariantBranchQty = useCallback(
    (variantId: string, branchId: string = effectiveBranchId): number => {
      const target = variants.find((v) => v.id === variantId);
      if (!target) return 0;
      return resolveVariantBranchQty({ variant: target, branchId, branchStock });
    },
    [branchStock, effectiveBranchId, variants]
  );

  const getVariantBranchesSummary = useCallback(
    (variant: InvVariant) =>
      getVariantBranchBreakdown({
        variant,
        branches,
        branchStock,
      }),
    [branchStock, branches]
  );

  const assertOnlineForCloudMutation = useCallback(() => {
    if (isCloudActive && !isOnline) {
      const dict = getInvDict(settings.language);
      throw new Error(dict.offlineMutationBlocked);
    }
  }, [isCloudActive, isOnline, settings.language]);

  // --- Branches ---
  const addBranch = useCallback(
    async (params: {
      code: string;
      name: string;
      nameAr?: string;
      address?: string;
      phone?: string;
    }): Promise<InvBranch> => {
      assertOnlineForCloudMutation();
      const cleanName = params.name.trim().slice(0, 60);
      const cleanAr = (params.nameAr || params.name).trim().slice(0, 60);
      const cleanCode = params.code
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 16);
      if (!cleanName || !cleanCode) {
        throw new Error('اسم الفرع وكود الفرع مطلوبان');
      }
      const dup = branches.find(
        (b) =>
          b.status === 'active' &&
          (b.code.toUpperCase() === cleanCode ||
            normalizeSearchText(b.name) === normalizeSearchText(cleanName) ||
            normalizeSearchText(b.nameAr) === normalizeSearchText(cleanAr))
      );
      if (dup) throw new Error('يوجد فرع نشط بنفس الاسم أو الكود بالفعل');

      const slug = toFirestoreSafeId(cleanCode) || generateInvId('br');
      const newBranch: InvBranch = {
        id: `br_${slug}_${Date.now().toString(36).slice(-4)}`.slice(0, 56),
        ownerId,
        code: cleanCode,
        name: cleanName,
        nameAr: cleanAr,
        address: (params.address || '').trim().slice(0, 160),
        phone: (params.phone || '').trim().slice(0, 32),
        isDefault: false,
        sortOrder: branches.reduce((m, b) => Math.max(m, b.sortOrder), 0) + 1,
        status: 'active',
      };

      if (isCloudActive) {
        await saveBranchInFirestore(newBranch);
        setCloudBranches((prev) => [...prev, newBranch]);
      } else {
        commitLocalState((prev) => ({
          ...prev,
          branches: [...prev.branches, newBranch],
        }));
      }
      return newBranch;
    },
    [assertOnlineForCloudMutation, branches, commitLocalState, isCloudActive, ownerId]
  );

  const updateBranch = useCallback(
    async (
      branchId: string,
      patch: { code?: string; name: string; nameAr?: string; address?: string; phone?: string }
    ): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = branches.find((b) => b.id === branchId);
      if (!target) throw new Error('الفرع غير موجود');
      const cleanName = patch.name.trim().slice(0, 60);
      const cleanAr = (patch.nameAr || patch.name).trim().slice(0, 60);
      const cleanCode = (patch.code || target.code)
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 16);
      if (!cleanName || !cleanCode) throw new Error('اسم الفرع وكود الفرع مطلوبان');

      const updated: InvBranch = {
        ...target,
        code: cleanCode,
        name: cleanName,
        nameAr: cleanAr,
        address: (patch.address ?? target.address ?? '').trim().slice(0, 160),
        phone: (patch.phone ?? target.phone ?? '').trim().slice(0, 32),
      };
      if (isCloudActive) {
        await saveBranchInFirestore(updated);
        setCloudBranches((prev) => prev.map((b) => (b.id === branchId ? updated : b)));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          branches: prev.branches.map((b) => (b.id === branchId ? updated : b)),
        }));
      }
    },
    [assertOnlineForCloudMutation, branches, commitLocalState, isCloudActive]
  );

  const softDeleteBranch = useCallback(
    async (branchId: string, _options?: { skipActiveStockCheck?: boolean }): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = branches.find((b) => b.id === branchId);
      if (!target) throw new Error('الفرع غير موجود');

      const wasDefault = Boolean(target.isDefault) || isDefaultMainBranch(target);
      const remainingActive = branches
        .filter((b) => b.status === 'active' && b.id !== branchId)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const promotedBranch = wasDefault ? remainingActive[0] : undefined;

      const updated: InvBranch = {
        ...target,
        isDefault: false,
        status: 'trashed',
        deletedAtMs: Date.now(),
      };
      const promotedUpdated = promotedBranch
        ? { ...promotedBranch, isDefault: true }
        : undefined;

      if (isCloudActive) {
        await saveBranchInFirestore(updated);
        if (promotedUpdated) {
          await saveBranchInFirestore(promotedUpdated);
        }
        setCloudBranches((prev) =>
          prev.map((b) => {
            if (b.id === branchId) return updated;
            if (promotedUpdated && b.id === promotedUpdated.id) return promotedUpdated;
            return b;
          })
        );
      } else {
        commitLocalState((prev) => ({
          ...prev,
          branches: prev.branches.map((b) => {
            if (b.id === branchId) return updated;
            if (promotedUpdated && b.id === promotedUpdated.id) return promotedUpdated;
            return b;
          }),
        }));
      }
      if (activeBranchIdState === branchId) {
        const fallbackBranch =
          remainingActive.find((b) => b.isDefault || b.id === DEFAULT_MAIN_BRANCH_ID) ||
          remainingActive[0];
        setActiveBranchId(fallbackBranch ? fallbackBranch.id : ALL_BRANCHES_ID);
      }
    },
    [
      activeBranchIdState,
      assertOnlineForCloudMutation,
      branches,
      commitLocalState,
      isCloudActive,
      setActiveBranchId,
    ]
  );

  const restoreBranch = useCallback(
    async (branchId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = branches.find((b) => b.id === branchId);
      if (!target) return;
      const updated: InvBranch = { ...target, status: 'active', deletedAtMs: undefined };
      if (isCloudActive) {
        await saveBranchInFirestore(updated);
        setCloudBranches((prev) => prev.map((b) => (b.id === branchId ? updated : b)));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          branches: prev.branches.map((b) => (b.id === branchId ? updated : b)),
        }));
      }
    },
    [assertOnlineForCloudMutation, branches, commitLocalState, isCloudActive]
  );

  const permanentDeleteBranch = useCallback(
    async (
      branchId: string,
      options?: { skipActiveStockCheck?: boolean; extraStockIds?: string[] }
    ): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = branches.find((b) => b.id === branchId);
      if (!target) return;
      const wasDefault = Boolean(target.isDefault) || isDefaultMainBranch(target);
      const remainingActive = branches
        .filter((b) => b.status === 'active' && b.id !== branchId)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const promotedBranch =
        wasDefault && remainingActive.length > 0 && !remainingActive.some((b) => b.isDefault)
          ? remainingActive[0]
          : undefined;
      const promotedUpdated = promotedBranch
        ? { ...promotedBranch, isDefault: true }
        : undefined;

      const stockRows = branchStock.filter((s) => s.branchId === branchId);
      const stockIdsToDelete = Array.from(
        new Set([
          ...stockRows.map((s) => s.id),
          ...(options?.extraStockIds || []),
        ])
      );
      if (isCloudActive) {
        if (promotedUpdated) {
          await saveBranchInFirestore(promotedUpdated);
        }
        await permanentlyDeleteBranchInFirestore(branchId, stockIdsToDelete);
        setCloudBranches((prev) =>
          prev
            .filter((b) => b.id !== branchId)
            .map((b) => (promotedUpdated && b.id === promotedUpdated.id ? promotedUpdated : b))
        );
        setCloudBranchStock((prev) => prev.filter((s) => s.branchId !== branchId));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          branches: prev.branches
            .filter((b) => b.id !== branchId)
            .map((b) => (promotedUpdated && b.id === promotedUpdated.id ? promotedUpdated : b)),
          branchStock: prev.branchStock.filter((s) => s.branchId !== branchId),
        }));
      }
      if (activeBranchIdState === branchId) {
        const fallbackBranch =
          remainingActive.find((b) => isDefaultMainBranch(b)) || remainingActive[0];
        setActiveBranchId(fallbackBranch ? fallbackBranch.id : ALL_BRANCHES_ID);
      }
    },
    [
      activeBranchIdState,
      assertOnlineForCloudMutation,
      branchStock,
      branches,
      commitLocalState,
      isCloudActive,
      setActiveBranchId,
    ]
  );

  // --- Categories ---
  const addCategory = useCallback(
    async (name: string, nameAr?: string): Promise<InvCategory> => {
      assertOnlineForCloudMutation();
      const cleanName = name.trim().slice(0, 60);
      const cleanAr = (nameAr || name).trim().slice(0, 60);
      if (!cleanName) throw new Error('اسم التصنيف مطلوب');

      const slug = toFirestoreSafeId(cleanName) || generateInvId('cat');
      const dup = categories.find(
        (c) =>
          c.status === 'active' &&
          (normalizeSearchText(c.name) === normalizeSearchText(cleanName) ||
            normalizeSearchText(c.nameAr) === normalizeSearchText(cleanAr))
      );
      if (dup) throw new Error('يوجد تصنيف بنفس الاسم بالفعل');

      const newCat: InvCategory = {
        id: `cat_${slug}_${Date.now().toString(36)}`.slice(0, 56),
        ownerId,
        name: cleanName,
        nameAr: cleanAr,
        slug,
        sortOrder: categories.reduce((m, c) => Math.max(m, c.sortOrder), 0) + 1,
        isDefault: false,
        status: 'active',
      };

      if (isCloudActive) {
        await saveCategoryInFirestore(newCat);
        setCloudCategories((prev) => [...prev, newCat]);
      } else {
        commitLocalState((prev) => ({
          ...prev,
          categories: [...prev.categories, newCat],
        }));
      }
      return newCat;
    },
    [assertOnlineForCloudMutation, categories, commitLocalState, isCloudActive, ownerId]
  );

  const renameCategory = useCallback(
    async (categoryId: string, nextName: string, nextNameAr?: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = categories.find((c) => c.id === categoryId);
      if (!target) throw new Error('التصنيف غير موجود');
      const cleanName = nextName.trim().slice(0, 60);
      const cleanAr = (nextNameAr || nextName).trim().slice(0, 60);
      if (!cleanName) throw new Error('اسم التصنيف مطلوب');

      const updated: InvCategory = {
        ...target,
        name: cleanName,
        nameAr: cleanAr,
        slug: toFirestoreSafeId(cleanName) || target.slug,
      };
      if (isCloudActive) {
        await saveCategoryInFirestore(updated);
        setCloudCategories((prev) => prev.map((c) => (c.id === categoryId ? updated : c)));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          categories: prev.categories.map((c) => (c.id === categoryId ? updated : c)),
        }));
      }
    },
    [assertOnlineForCloudMutation, categories, commitLocalState, isCloudActive]
  );

  const moveModelsToCategory = useCallback(
    async (modelIds: string[], targetCategoryId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const targetCat = categories.find((c) => c.id === targetCategoryId && c.status === 'active');
      if (!targetCat) throw new Error('التصنيف المستهدف غير موجود');
      const idSet = new Set(modelIds);
      const targetModels = models.filter((m) => idSet.has(m.id));
      const targetVariants = variants.filter((v) => idSet.has(v.modelId));
      if (targetModels.length === 0) return;

      if (isCloudActive) {
        await moveModelsCategoryInFirestore({
          models: targetModels,
          variants: targetVariants,
          targetCategory: targetCat,
        });
      } else {
        commitLocalState((prev) => ({
          ...prev,
          models: prev.models.map((m) =>
            idSet.has(m.id)
              ? {
                  ...m,
                  categoryId: targetCat.id,
                  searchText: buildModelSearchText({
                    sku: m.sku,
                    name: m.name,
                    brand: m.brand,
                    size: m.size,
                    categoryName: targetCat.name,
                    categoryNameAr: targetCat.nameAr,
                    notes: m.notes,
                  }),
                }
              : m
          ),
          variants: prev.variants.map((v) =>
            idSet.has(v.modelId) ? { ...v, categoryId: targetCat.id } : v
          ),
        }));
      }
    },
    [assertOnlineForCloudMutation, categories, commitLocalState, isCloudActive, models, variants]
  );

  const softDeleteCategory = useCallback(
    async (categoryId: string, moveProductsToCategoryId?: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = categories.find((c) => c.id === categoryId);
      if (!target) throw new Error('التصنيف غير موجود');
      const linkedModels = models.filter((m) => m.categoryId === categoryId && m.status === 'active');
      if (linkedModels.length > 0) {
        if (!moveProductsToCategoryId || moveProductsToCategoryId === categoryId) {
          throw new Error('انقل المنتجات إلى تصنيف آخر أولاً قبل حذف هذا التصنيف');
        }
        await moveModelsToCategory(
          linkedModels.map((m) => m.id),
          moveProductsToCategoryId
        );
      }

      const updated: InvCategory = { ...target, status: 'trashed', deletedAtMs: Date.now() };
      if (isCloudActive) {
        await saveCategoryInFirestore(updated);
        setCloudCategories((prev) => prev.map((c) => (c.id === categoryId ? updated : c)));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          categories: prev.categories.map((c) => (c.id === categoryId ? updated : c)),
        }));
      }
    },
    [assertOnlineForCloudMutation, categories, commitLocalState, isCloudActive, models, moveModelsToCategory]
  );

  const restoreCategory = useCallback(
    async (categoryId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const target = categories.find((c) => c.id === categoryId);
      if (!target) return;
      const updated: InvCategory = { ...target, status: 'active', deletedAtMs: undefined };
      if (isCloudActive) {
        await saveCategoryInFirestore(updated);
        setCloudCategories((prev) => prev.map((c) => (c.id === categoryId ? updated : c)));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          categories: prev.categories.map((c) => (c.id === categoryId ? updated : c)),
        }));
      }
    },
    [assertOnlineForCloudMutation, categories, commitLocalState, isCloudActive]
  );

  const permanentDeleteCategory = useCallback(
    async (categoryId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const hasAnyModels = models.some((m) => m.categoryId === categoryId);
      if (hasAnyModels) {
        throw new Error('لا يمكن حذف التصنيف نهائياً لوجود موديلات مرتبطة به');
      }
      if (isCloudActive) {
        await permanentlyDeleteCategoryInFirestore(categoryId);
        setCloudCategories((prev) => prev.filter((c) => c.id !== categoryId));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          categories: prev.categories.filter((c) => c.id !== categoryId),
        }));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive, models]
  );

  // --- Models & Variants ---
  const createModelWithVariants = useCallback(
    async (input: CreateModelWithVariantsInput) => {
      assertOnlineForCloudMutation();
      const category = categories.find((c) => c.id === input.categoryId);
      const targetBranchId = input.branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === targetBranchId) || effectiveBranch;
      const targetBranchName =
        input.branchName || getBranchDisplayName(targetBranchObj, settings.language);

      if (isCloudActive) {
        const res = await createModelWithVariantsTx({
          ownerId,
          input: {
            ...input,
            branchId: targetBranchId,
            branchName: targetBranchName,
          },
          category,
          source,
          existingBarcodes: existingBarcodesSet,
        });
        if (res.images.length > 0) {
          for (const img of res.images) {
            attemptedMissingImageIdsRef.current.delete(img.id);
          }
          setCloudImages((prev) => mergeInvImages(prev, res.images));
        }
        if (res.movements.length > 0) {
          setCloudMovements((prev) => [...res.movements, ...prev].slice(0, 50));
        }
        return res;
      }

      const curLocal = localStateRef.current;
      const sku = input.sku.trim();
      const skuNormalized = normalizeSku(sku);
      if (!skuNormalized) throw new Error('SKU مطلوب');
      if (!input.name.trim()) throw new Error('اسم الموديل مطلوب');
      if (input.variants.length === 0) throw new Error('أضف لوناً واحداً على الأقل');

      if (curLocal.models.some((m) => m.skuNormalized === skuNormalized)) {
        throw new Error(`SKU موجود بالفعل: ${sku}`);
      }

      const liveBarcodes = new Set(
        curLocal.variants.map((v) => v.barcode.trim().toUpperCase()).filter(Boolean)
      );
      const requestedCodes = input.variants.map((v) => v.barcode);
      for (const req of requestedCodes) {
        const clean = req ? sanitizeBarcodeValue(req) : '';
        if (clean && liveBarcodes.has(clean)) {
          throw new Error(`الباركود مسجل مسبقاً: ${clean}`);
        }
      }

      const { codes, nextCounter } = allocateUniqueBarcodes({
        count: input.variants.length,
        existingBarcodes: liveBarcodes,
        startCounter: curLocal.barcodeCounter,
        requestedCodes,
        reuseGaps: true,
      });

      const modelId = generateInvId('mod');
      const modelImgId = input.imageDataUrl ? generateInvId('img') : '';
      const nowMs = Date.now();
      const newImages: InvImage[] = [];
      if (modelImgId && input.imageDataUrl) {
        newImages.push({ id: modelImgId, ownerId, dataUrl: input.imageDataUrl, kind: 'model' });
      }

      const newModel: InvModel = {
        id: modelId,
        ownerId,
        sku,
        skuNormalized,
        name: input.name.trim().slice(0, 120),
        brand: input.brand.trim().slice(0, 80),
        categoryId: input.categoryId,
        size: input.size.trim().slice(0, 40),
        notes: input.notes.trim().slice(0, 500),
        ...(input.attributesText?.trim() ? { attributesText: input.attributesText.trim() } : {}),
        ...(modelImgId ? { imageId: modelImgId } : {}),
        status: 'active',
        variantCount: input.variants.length,
        searchText: buildModelSearchText({
          sku,
          name: input.name,
          brand: input.brand,
          size: input.size,
          categoryName: category?.name,
          categoryNameAr: category?.nameAr,
          notes: input.notes,
        }),
      };

      const newVariants: InvVariant[] = [];
      const newBranchStock: InvBranchStock[] = [];
      const newMovements: InvMovement[] = [];

      input.variants.forEach((vIn, idx) => {
        const varId = generateInvId('var');
        const vImgId = vIn.imageDataUrl ? generateInvId('img') : '';
        if (vImgId && vIn.imageDataUrl) {
          newImages.push({ id: vImgId, ownerId, dataUrl: vIn.imageDataUrl, kind: 'variant' });
        }
        const qty = Math.max(0, Math.trunc(Number(vIn.qty) || 0));
        const threshold = Math.max(0, Math.trunc(Number(vIn.lowStockThreshold) || 0));
        const movId = generateInvId('mov');
        const vObj: InvVariant = {
          id: varId,
          ownerId,
          modelId,
          colorName: vIn.colorName.trim().slice(0, 60),
          qty,
          price: Math.max(0, Number(vIn.price) || 0),
          barcode: codes[idx],
          lowStockThreshold: threshold,
          ...(vImgId ? { imageId: vImgId } : {}),
          status: 'active',
          lastMovementId: qty > 0 ? movId : '',
          sku,
          modelName: newModel.name,
          brand: newModel.brand,
          categoryId: newModel.categoryId,
          size: newModel.size,
        };
        newVariants.push(vObj);

        newBranchStock.push({
          id: makeBranchStockId(targetBranchId, varId),
          ownerId,
          branchId: targetBranchId,
          variantId: varId,
          modelId,
          qty,
          lowStockThreshold: threshold,
          lastMovementId: qty > 0 ? movId : '',
        });
        if (targetBranchId !== DEFAULT_MAIN_BRANCH_ID) {
          newBranchStock.push({
            id: makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, varId),
            ownerId,
            branchId: DEFAULT_MAIN_BRANCH_ID,
            variantId: varId,
            modelId,
            qty: 0,
            lowStockThreshold: threshold,
            lastMovementId: '',
          });
        }

        if (qty > 0) {
          newMovements.push({
            id: movId,
            ownerId,
            type: 'opening',
            variantId: varId,
            modelId,
            modelName: newModel.name,
            colorName: vObj.colorName,
            sku,
            barcode: vObj.barcode,
            qtyBefore: 0,
            qtyAfter: qty,
            delta: qty,
            reason: 'رصيد افتتاحي عند إضافة المنتج',
            source,
            refType: 'manual',
            refId: modelId,
            branchId: targetBranchId,
            branchName: targetBranchName,
            createdAtMs: nowMs + idx,
          });
        }
      });

      commitLocalState((prev) => ({
        ...prev,
        models: [newModel, ...prev.models],
        variants: [...newVariants, ...prev.variants],
        branchStock: [...newBranchStock, ...prev.branchStock],
        images: [...newImages, ...prev.images],
        movements: [...newMovements, ...prev.movements],
        barcodeCounter: Math.max(prev.barcodeCounter, nextCounter),
      }));

      return { model: newModel, variants: newVariants, images: newImages, movements: newMovements };
    },
    [
      assertOnlineForCloudMutation,
      branches,
      categories,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      existingBarcodesSet,
      isCloudActive,
      ownerId,
      settings.language,
      source,
    ]
  );

  const updateModel = useCallback(
    async (input: UpdateModelInput): Promise<void> => {
      assertOnlineForCloudMutation();
      const existingModel = models.find((m) => m.id === input.id);
      if (!existingModel) throw new Error('الموديل غير موجود');
      const category = categories.find((c) => c.id === input.categoryId);
      const modelVariants = variants.filter((v) => v.modelId === existingModel.id);

      if (isCloudActive) {
        const addedImg = await updateModelInFirestore({
          ownerId,
          existingModel,
          input,
          category,
          modelVariants,
        });
        if (addedImg) {
          attemptedMissingImageIdsRef.current.delete(addedImg.id);
          setCloudImages((prev) => mergeInvImages(prev, [addedImg]));
        }
        return;
      }

      const nextSku = input.sku.trim();
      const nextSkuNorm = normalizeSku(nextSku);
      if (!nextSkuNorm) throw new Error('SKU مطلوب');
      if (
        nextSkuNorm !== existingModel.skuNormalized &&
        models.some((m) => m.id !== existingModel.id && m.skuNormalized === nextSkuNorm)
      ) {
        throw new Error(`SKU موجود بالفعل: ${nextSku}`);
      }

      let nextImgId = existingModel.imageId || '';
      let addedImage: InvImage | null = null;
      if (input.imageDataUrl === null) {
        nextImgId = '';
      } else if (typeof input.imageDataUrl === 'string' && input.imageDataUrl.startsWith('data:')) {
        nextImgId = generateInvId('img');
        addedImage = { id: nextImgId, ownerId, dataUrl: input.imageDataUrl, kind: 'model' };
      }

      const searchText = buildModelSearchText({
        sku: nextSku,
        name: input.name,
        brand: input.brand,
        size: input.size,
        categoryName: category?.name,
        categoryNameAr: category?.nameAr,
        notes: input.notes,
      });

      commitLocalState((prev) => ({
        ...prev,
        images: addedImage ? [addedImage, ...prev.images] : prev.images,
        models: prev.models.map((m) =>
          m.id === existingModel.id
            ? {
                ...m,
                sku: nextSku,
                skuNormalized: nextSkuNorm,
                name: input.name.trim().slice(0, 120),
                brand: input.brand.trim().slice(0, 80),
                categoryId: input.categoryId,
                size: input.size.trim().slice(0, 40),
                notes: input.notes.trim().slice(0, 500),
                attributesText: (input.attributesText || '').trim().slice(0, 400),
                imageId: nextImgId || undefined,
                searchText,
              }
            : m
        ),
        variants: prev.variants.map((v) =>
          v.modelId === existingModel.id
            ? {
                ...v,
                sku: nextSku,
                modelName: input.name.trim().slice(0, 120),
                brand: input.brand.trim().slice(0, 80),
                categoryId: input.categoryId,
                size: input.size.trim().slice(0, 40),
              }
            : v
        ),
      }));
    },
    [assertOnlineForCloudMutation, categories, commitLocalState, isCloudActive, models, ownerId, variants]
  );

  const addVariantToModel = useCallback(
    async (params: {
      modelId: string;
      colorName: string;
      qty: number;
      price: number;
      barcode?: string;
      lowStockThreshold: number;
      imageDataUrl?: string;
      branchId?: string;
      branchName?: string;
    }) => {
      assertOnlineForCloudMutation();
      const model = models.find((m) => m.id === params.modelId);
      if (!model) throw new Error('الموديل غير موجود');

      const targetBranchId = params.branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === targetBranchId) || effectiveBranch;
      const targetBranchName =
        params.branchName || getBranchDisplayName(targetBranchObj, settings.language);

      if (isCloudActive) {
        const res = await addVariantToModelTx({
          ownerId,
          model,
          colorName: params.colorName,
          qty: params.qty,
          price: params.price,
          barcode: params.barcode,
          lowStockThreshold: params.lowStockThreshold,
          imageDataUrl: params.imageDataUrl,
          branchId: targetBranchId,
          branchName: targetBranchName,
          source,
          existingBarcodes: existingBarcodesSet,
        });
        if (res.image) {
          attemptedMissingImageIdsRef.current.delete(res.image.id);
          setCloudImages((prev) => mergeInvImages(prev, [res.image!]));
        }
        if (res.movement) {
          setCloudMovements((prev) => [res.movement!, ...prev].slice(0, 50));
        }
        return res;
      }

      const cleanReq = params.barcode ? sanitizeBarcodeValue(params.barcode) : '';
      if (cleanReq && existingBarcodesSet.has(cleanReq)) {
        throw new Error(`الباركود مسجل مسبقاً: ${cleanReq}`);
      }
      const { codes, nextCounter } = allocateUniqueBarcodes({
        count: 1,
        existingBarcodes: existingBarcodesSet,
        startCounter: localStateRef.current.barcodeCounter,
        requestedCodes: [params.barcode],
        reuseGaps: true,
      });

      const varId = generateInvId('var');
      const imgId = params.imageDataUrl ? generateInvId('img') : '';
      const qty = Math.max(0, Math.trunc(Number(params.qty) || 0));
      const threshold = Math.max(0, Math.trunc(Number(params.lowStockThreshold) || 0));
      const movId = generateInvId('mov');

      const variant: InvVariant = {
        id: varId,
        ownerId,
        modelId: model.id,
        colorName: params.colorName.trim().slice(0, 60),
        qty,
        price: Math.max(0, Number(params.price) || 0),
        barcode: codes[0],
        lowStockThreshold: threshold,
        ...(imgId ? { imageId: imgId } : {}),
        status: 'active',
        lastMovementId: qty > 0 ? movId : '',
        sku: model.sku,
        modelName: model.name,
        brand: model.brand,
        categoryId: model.categoryId,
        size: model.size,
      };

      const newBranchStocks: InvBranchStock[] = [
        {
          id: makeBranchStockId(targetBranchId, varId),
          ownerId,
          branchId: targetBranchId,
          variantId: varId,
          modelId: model.id,
          qty,
          lowStockThreshold: threshold,
          lastMovementId: qty > 0 ? movId : '',
        },
      ];
      if (targetBranchId !== DEFAULT_MAIN_BRANCH_ID) {
        newBranchStocks.push({
          id: makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, varId),
          ownerId,
          branchId: DEFAULT_MAIN_BRANCH_ID,
          variantId: varId,
          modelId: model.id,
          qty: 0,
          lowStockThreshold: threshold,
          lastMovementId: '',
        });
      }

      const image: InvImage | undefined =
        imgId && params.imageDataUrl
          ? { id: imgId, ownerId, dataUrl: params.imageDataUrl, kind: 'variant' }
          : undefined;

      const movement: InvMovement | undefined =
        qty > 0
          ? {
              id: movId,
              ownerId,
              type: 'opening',
              variantId: varId,
              modelId: model.id,
              modelName: model.name,
              colorName: variant.colorName,
              sku: model.sku,
              barcode: variant.barcode,
              qtyBefore: 0,
              qtyAfter: qty,
              delta: qty,
              reason: 'رصيد افتتاحي للون جديد',
              source,
              refType: 'manual',
              refId: varId,
              branchId: targetBranchId,
              branchName: targetBranchName,
              createdAtMs: Date.now(),
            }
          : undefined;

      commitLocalState((prev) => ({
        ...prev,
        variants: [variant, ...prev.variants],
        branchStock: [...newBranchStocks, ...prev.branchStock],
        models: prev.models.map((m) =>
          m.id === model.id ? { ...m, variantCount: (m.variantCount || 0) + 1 } : m
        ),
        images: image ? [image, ...prev.images] : prev.images,
        movements: movement ? [movement, ...prev.movements] : prev.movements,
        barcodeCounter: Math.max(prev.barcodeCounter, nextCounter),
      }));

      return { variant, image, movement };
    },
    [
      assertOnlineForCloudMutation,
      branches,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      existingBarcodesSet,
      isCloudActive,
      models,
      ownerId,
      settings.language,
      source,
    ]
  );

  const updateVariant = useCallback(
    async (params: {
      variantId: string;
      colorName: string;
      price: number;
      lowStockThreshold: number;
      imageDataUrl?: string | null;
    }): Promise<void> => {
      assertOnlineForCloudMutation();
      const existingVariant = variants.find((v) => v.id === params.variantId);
      if (!existingVariant) throw new Error('اللون غير موجود');
      const cleanThreshold = Math.max(0, Math.trunc(Number(params.lowStockThreshold) || 0));

      if (isCloudActive) {
        const addedImg = await updateVariantInFirestore({
          ownerId,
          existingVariant,
          colorName: params.colorName,
          price: params.price,
          lowStockThreshold: cleanThreshold,
          imageDataUrl: params.imageDataUrl,
          branchStockIdsToUpdateThreshold: branchStock
            .filter((s) => s.variantId === existingVariant.id)
            .map((s) => s.id),
        });
        if (addedImg) {
          attemptedMissingImageIdsRef.current.delete(addedImg.id);
          setCloudImages((prev) => mergeInvImages(prev, [addedImg]));
        }
        return;
      }

      let nextImgId = existingVariant.imageId || '';
      let addedImg: InvImage | null = null;
      if (params.imageDataUrl === null) {
        nextImgId = '';
      } else if (typeof params.imageDataUrl === 'string' && params.imageDataUrl.startsWith('data:')) {
        nextImgId = generateInvId('img');
        addedImg = { id: nextImgId, ownerId, dataUrl: params.imageDataUrl, kind: 'variant' };
      }

      commitLocalState((prev) => ({
        ...prev,
        images: addedImg ? [addedImg, ...prev.images] : prev.images,
        variants: prev.variants.map((v) =>
          v.id === existingVariant.id
            ? {
                ...v,
                colorName: params.colorName.trim().slice(0, 60),
                price: Math.max(0, Number(params.price) || 0),
                lowStockThreshold: cleanThreshold,
                imageId: nextImgId || undefined,
              }
            : v
        ),
        branchStock: prev.branchStock.map((s) =>
          s.variantId === existingVariant.id ? { ...s, lowStockThreshold: cleanThreshold } : s
        ),
      }));
    },
    [assertOnlineForCloudMutation, branchStock, commitLocalState, isCloudActive, ownerId, variants]
  );

  const softDeleteModel = useCallback(
    async (modelId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const model = models.find((m) => m.id === modelId);
      if (!model) return;
      const modelVariants = variants.filter((v) => v.modelId === modelId);

      if (isCloudActive) {
        await setModelTrashStatusInFirestore({ model, variants: modelVariants, status: 'trashed' });
      } else {
        const now = Date.now();
        commitLocalState((prev) => ({
          ...prev,
          models: prev.models.map((m) =>
            m.id === modelId ? { ...m, status: 'trashed', deletedAtMs: now } : m
          ),
          variants: prev.variants.map((v) =>
            v.modelId === modelId ? { ...v, status: 'trashed', deletedAtMs: now } : v
          ),
        }));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive, models, variants]
  );

  const restoreModel = useCallback(
    async (modelId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const model = models.find((m) => m.id === modelId);
      if (!model) return;
      const modelVariants = variants.filter((v) => v.modelId === modelId);

      if (isCloudActive) {
        await setModelTrashStatusInFirestore({ model, variants: modelVariants, status: 'active' });
      } else {
        commitLocalState((prev) => ({
          ...prev,
          models: prev.models.map((m) =>
            m.id === modelId ? { ...m, status: 'active', deletedAtMs: undefined } : m
          ),
          variants: prev.variants.map((v) =>
            v.modelId === modelId ? { ...v, status: 'active', deletedAtMs: undefined } : v
          ),
        }));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive, models, variants]
  );

  const isVariantReferencedInSales = useCallback(
    (variantId: string) => saleLinks.some((link) => link.lines.some((l) => l.variantId === variantId)),
    [saleLinks]
  );

  const permanentDeleteModel = useCallback(
    async (modelId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const model = models.find((m) => m.id === modelId);
      if (!model) return;
      const modelVariants = variants.filter((v) => v.modelId === modelId);
      if (modelVariants.some((v) => isVariantReferencedInSales(v.id))) {
        throw new Error('لا يمكن الحذف النهائي لموديل مرتبط بفواتير مبيعات');
      }
      const varIds = new Set(modelVariants.map((v) => v.id));
      const relatedStockIds = branchStock.filter((s) => varIds.has(s.variantId)).map((s) => s.id);

      if (isCloudActive) {
        await permanentlyDeleteModelInFirestore(ownerId, model, modelVariants, relatedStockIds);
      } else {
        commitLocalState((prev) => ({
          ...prev,
          models: prev.models.filter((m) => m.id !== modelId),
          variants: prev.variants.filter((v) => !varIds.has(v.id)),
          branchStock: prev.branchStock.filter((s) => !varIds.has(s.variantId)),
        }));
      }
    },
    [assertOnlineForCloudMutation, branchStock, commitLocalState, isCloudActive, isVariantReferencedInSales, models, ownerId, variants]
  );

  const softDeleteVariant = useCallback(
    async (variantId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const variant = variants.find((v) => v.id === variantId);
      if (!variant) return;
      if (isCloudActive) {
        await setVariantTrashStatusInFirestore({ variant, status: 'trashed' });
      } else {
        const now = Date.now();
        commitLocalState((prev) => ({
          ...prev,
          variants: prev.variants.map((v) =>
            v.id === variantId ? { ...v, status: 'trashed', deletedAtMs: now } : v
          ),
        }));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive, variants]
  );

  const restoreVariant = useCallback(
    async (variantId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const variant = variants.find((v) => v.id === variantId);
      if (!variant) return;
      if (isCloudActive) {
        await setVariantTrashStatusInFirestore({ variant, status: 'active' });
      } else {
        commitLocalState((prev) => ({
          ...prev,
          variants: prev.variants.map((v) =>
            v.id === variantId ? { ...v, status: 'active', deletedAtMs: undefined } : v
          ),
        }));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive, variants]
  );

  const permanentDeleteVariant = useCallback(
    async (variantId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      const variant = variants.find((v) => v.id === variantId);
      if (!variant) return;
      if (isVariantReferencedInSales(variantId)) {
        throw new Error('لا يمكن الحذف النهائي لصنف مرتبط بفاتورة مبيعات');
      }
      const relatedStockIds = branchStock.filter((s) => s.variantId === variantId).map((s) => s.id);
      if (isCloudActive) {
        await permanentlyDeleteVariantInFirestore(variant, relatedStockIds);
      } else {
        commitLocalState((prev) => ({
          ...prev,
          variants: prev.variants.filter((v) => v.id !== variantId),
          branchStock: prev.branchStock.filter((s) => s.variantId !== variantId),
        }));
      }
    },
    [assertOnlineForCloudMutation, branchStock, commitLocalState, isCloudActive, isVariantReferencedInSales, variants]
  );

  // --- Stock Mutations ---
  const adjustStock = useCallback(
    async (input: Omit<StockAdjustmentInput, 'source'>): Promise<InvMovement> => {
      assertOnlineForCloudMutation();
      const targetBranchId = input.branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === targetBranchId) || effectiveBranch;
      const targetBranchName =
        input.branchName || getBranchDisplayName(targetBranchObj, settings.language);
      const fullInput: StockAdjustmentInput = {
        ...input,
        branchId: targetBranchId,
        branchName: targetBranchName,
        source,
      };
      if (isCloudActive) {
        const mov = await adjustVariantStockTx({ ownerId, input: fullInput });
        setCloudMovements((prev) => [mov, ...prev].slice(0, 50));
        return mov;
      }

      const curLocal = localStateRef.current;
      const opId = (fullInput.operationId || generateInvId('mov')).slice(0, 96);
      const existing = curLocal.movements.find((m) => m.id === opId);
      if (existing) return existing;

      const v = curLocal.variants.find((item) => item.id === fullInput.variantId);
      if (!v) throw new Error('الصنف غير موجود');
      const qtyBefore = resolveVariantBranchQty({
        variant: v,
        branchId: targetBranchId,
        branchStock: curLocal.branchStock,
      });
      const amount = Math.max(0, Math.trunc(Number(fullInput.quantity) || 0));
      let qtyAfter = qtyBefore;
      if (fullInput.operation === 'add') qtyAfter = qtyBefore + amount;
      else if (fullInput.operation === 'adjust') qtyAfter = amount;
      else qtyAfter = qtyBefore - amount;

      if (qtyAfter < 0) {
        throw new Error(`لا يمكن أن يصبح المخزون سالباً (المتوفر: ${qtyBefore})`);
      }
      const delta = qtyAfter - qtyBefore;
      if (delta === 0) {
        throw new Error('الكمية الجديدة مطابقة للكمية الحالية');
      }

      const mov: InvMovement = {
        id: opId,
        ownerId,
        type: fullInput.operation,
        variantId: v.id,
        modelId: v.modelId,
        modelName: v.modelName,
        colorName: v.colorName,
        sku: v.sku,
        barcode: v.barcode,
        qtyBefore,
        qtyAfter,
        delta,
        reason: fullInput.reason.trim().slice(0, 240) || fullInput.operation,
        source,
        refType: 'manual',
        refId: opId,
        branchId: targetBranchId,
        branchName: targetBranchName,
        createdAtMs: Date.now(),
      };

      const stockId = makeBranchStockId(targetBranchId, v.id);
      const consolidatedAfter = Math.max(0, Math.trunc(v.qty) + delta);

      commitLocalState((prev) => {
        const hasStockRow = prev.branchStock.some((s) => s.id === stockId);
        const nextBranchStock: InvBranchStock[] = hasStockRow
          ? prev.branchStock.map((s) =>
              s.id === stockId ? { ...s, qty: qtyAfter, lastMovementId: opId } : s
            )
          : [
              ...prev.branchStock,
              {
                id: stockId,
                ownerId,
                branchId: targetBranchId,
                variantId: v.id,
                modelId: v.modelId,
                qty: qtyAfter,
                lowStockThreshold: v.lowStockThreshold,
                lastMovementId: opId,
              },
            ];
        return {
          ...prev,
          variants: prev.variants.map((item) =>
            item.id === v.id ? { ...item, qty: consolidatedAfter, lastMovementId: opId } : item
          ),
          branchStock: nextBranchStock,
          movements: [mov, ...prev.movements],
        };
      });
      return mov;
    },
    [
      assertOnlineForCloudMutation,
      branches,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      isCloudActive,
      ownerId,
      settings.language,
      source,
    ]
  );

  const transferStock = useCallback(
    async (
      input: Omit<TransferStockInput, 'source'>,
      options?: { legacyFromStockIds?: string[] }
    ): Promise<[InvMovement, InvMovement]> => {
      assertOnlineForCloudMutation();
      const fromBranchId = input.fromBranchId || effectiveBranchId;
      const toBranchId = input.toBranchId || effectiveBranchId;
      const fromBranchObj = branches.find((b) => b.id === fromBranchId) || effectiveBranch;
      const toBranchObj = branches.find((b) => b.id === toBranchId) || effectiveBranch;
      const fromBranchName =
        input.fromBranchName || getBranchDisplayName(fromBranchObj, settings.language);
      const toBranchName =
        input.toBranchName || getBranchDisplayName(toBranchObj, settings.language);

      const fullInput: TransferStockInput = {
        ...input,
        fromBranchId,
        toBranchId,
        fromBranchName,
        toBranchName,
        source,
      };
      if (isCloudActive) {
        const movs = await transferStockTx({
          ownerId,
          input: fullInput,
          legacyFromStockIds: options?.legacyFromStockIds,
        });
        setCloudMovements((prev) => [movs[1], movs[0], ...prev].slice(0, 50));
        return movs;
      }

      const curLocal = localStateRef.current;
      const qty = Math.max(1, Math.trunc(Number(fullInput.quantity) || 0));
      const sameVariant = fullInput.fromVariantId === fullInput.toVariantId;
      if (sameVariant && fromBranchId === toBranchId) {
        throw new Error('اختر فرعاً مختلفاً أو صنفاً مختلفاً للتحويل');
      }
      const fromV = curLocal.variants.find((v) => v.id === fullInput.fromVariantId);
      const toV = curLocal.variants.find((v) => v.id === fullInput.toVariantId);
      if (!fromV || !toV) throw new Error('أحد الصنفين غير موجود');
      if (fromV.status !== 'active' || toV.status !== 'active') {
        throw new Error('التحويل مسموح بين الأصناف النشطة فقط');
      }

      const legacyIdSet = new Set(options?.legacyFromStockIds || []);
      const fromRows = curLocal.branchStock.filter(
        (s) => s.branchId === fromBranchId && s.variantId === fromV.id
      );
      const fromQtyBefore =
        fromRows.length > 0
          ? fromRows.reduce((sum, r) => sum + Math.max(0, Math.trunc(Number(r.qty) || 0)), 0)
          : resolveVariantBranchQty({
              variant: fromV,
              branchId: fromBranchId,
              branchStock: curLocal.branchStock,
            });
      const toQtyBefore = resolveVariantBranchQty({
        variant: toV,
        branchId: toBranchId,
        branchStock: curLocal.branchStock,
      });

      if (fromQtyBefore < qty) {
        throw new Error(`الكمية المتوفرة غير كافية في المصدر (${fromQtyBefore} < ${qty})`);
      }

      const fromAfter = fromQtyBefore - qty;
      const toAfter = toQtyBefore + qty;

      const refId = (fullInput.operationId || generateInvId('trf')).slice(0, 80);
      const outMovId = `${refId}_out`.slice(0, 96);
      const inMovId = `${refId}_in`.slice(0, 96);
      const nowMs = Date.now();
      const defaultReason =
        fromBranchId !== toBranchId
          ? `تحويل بين الفروع (${fromBranchName} → ${toBranchName})`
          : `تحويل مخزون (${fromV.colorName} → ${toV.colorName})`;
      const reason = fullInput.reason.trim().slice(0, 240) || defaultReason;

      const outMov: InvMovement = {
        id: outMovId,
        ownerId,
        type: 'transfer_out',
        variantId: fromV.id,
        modelId: fromV.modelId,
        modelName: fromV.modelName,
        colorName: fromV.colorName,
        sku: fromV.sku,
        barcode: fromV.barcode,
        qtyBefore: fromQtyBefore,
        qtyAfter: fromAfter,
        delta: -qty,
        reason,
        source,
        refType: 'transfer',
        refId,
        transferPeerVariantId: toV.id,
        branchId: fromBranchId,
        branchName: fromBranchName,
        transferPeerBranchId: toBranchId,
        transferPeerBranchName: toBranchName,
        createdAtMs: nowMs,
      };
      const inMov: InvMovement = {
        id: inMovId,
        ownerId,
        type: 'transfer_in',
        variantId: toV.id,
        modelId: toV.modelId,
        modelName: toV.modelName,
        colorName: toV.colorName,
        sku: toV.sku,
        barcode: toV.barcode,
        qtyBefore: toQtyBefore,
        qtyAfter: toAfter,
        delta: qty,
        reason,
        source,
        refType: 'transfer',
        refId,
        transferPeerVariantId: fromV.id,
        branchId: toBranchId,
        branchName: toBranchName,
        transferPeerBranchId: fromBranchId,
        transferPeerBranchName: fromBranchName,
        createdAtMs: nowMs + 1,
      };

      const fromStockId = makeBranchStockId(fromBranchId, fromV.id);
      const toStockId = makeBranchStockId(toBranchId, toV.id);

      commitLocalState((prev) => {
        const stockMap = new Map<string, InvBranchStock>(prev.branchStock.map((s) => [s.id, s]));
        for (const legacyId of legacyIdSet) {
          if (legacyId !== fromStockId) {
            stockMap.delete(legacyId);
          }
        }
        stockMap.set(fromStockId, {
          id: fromStockId,
          ownerId,
          branchId: fromBranchId,
          variantId: fromV.id,
          modelId: fromV.modelId,
          qty: fromAfter,
          lowStockThreshold: stockMap.get(fromStockId)?.lowStockThreshold ?? fromV.lowStockThreshold,
          lastMovementId: outMovId,
        });
        stockMap.set(toStockId, {
          id: toStockId,
          ownerId,
          branchId: toBranchId,
          variantId: toV.id,
          modelId: toV.modelId,
          qty: toAfter,
          lowStockThreshold: stockMap.get(toStockId)?.lowStockThreshold ?? toV.lowStockThreshold,
          lastMovementId: inMovId,
        });

        return {
          ...prev,
          variants: prev.variants.map((v) => {
            if (sameVariant && v.id === fromV.id) {
              return { ...v, lastMovementId: inMovId };
            }
            if (!sameVariant && v.id === fromV.id) {
              return { ...v, qty: Math.max(0, Math.trunc(v.qty) - qty), lastMovementId: outMovId };
            }
            if (!sameVariant && v.id === toV.id) {
              return { ...v, qty: Math.max(0, Math.trunc(v.qty)) + qty, lastMovementId: inMovId };
            }
            return v;
          }),
          branchStock: Array.from(stockMap.values()),
          movements: [inMov, outMov, ...prev.movements],
        };
      });

      return [outMov, inMov];
    },
    [
      assertOnlineForCloudMutation,
      branches,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      isCloudActive,
      ownerId,
      settings.language,
      source,
    ]
  );

  const transferAndDeleteBranch = useCallback(
    async (
      branchId: string,
      targetBranchId: string,
      options?: { permanent?: boolean }
    ): Promise<{ movedUnits: number }> => {
      assertOnlineForCloudMutation();
      const sourceBranch = branches.find((b) => b.id === branchId);
      if (!sourceBranch) throw new Error('الفرع غير موجود');
      const destBranch = branches.find((b) => b.id === targetBranchId && b.status === 'active');
      if (!destBranch || destBranch.id === branchId) {
        throw new Error('يرجى اختيار فرع بديل صالح لنقل المخزون إليه');
      }

      const sourceName = getBranchDisplayName(sourceBranch, settings.language);
      const destName = getBranchDisplayName(destBranch, settings.language);
      const activeVariantsList = (isCloudActive ? variants : localStateRef.current.variants).filter(
        (v) => v.status === 'active'
      );
      const stockSource = isCloudActive ? branchStock : localStateRef.current.branchStock;
      const { items: plannedTransfers } = planBranchStockTransfers({
        branchId,
        activeVariants: activeVariantsList,
        branchStock: stockSource,
      });

      let movedUnits = 0;
      const touchedCanonicalStockIds: string[] = [];
      for (const item of plannedTransfers) {
        await transferStock(
          {
            fromVariantId: item.variant.id,
            toVariantId: item.variant.id,
            fromBranchId: branchId,
            toBranchId: destBranch.id,
            fromBranchName: sourceName,
            toBranchName: destName,
            quantity: item.qty,
            reason: `نقل تلقائي قبل حذف فرع (${sourceName} → ${destName})`,
          },
          { legacyFromStockIds: item.stockDocIds }
        );
        touchedCanonicalStockIds.push(makeBranchStockId(branchId, item.variant.id));
        movedUnits += item.qty;
      }

      if (options?.permanent) {
        await permanentDeleteBranch(branchId, {
          skipActiveStockCheck: true,
          extraStockIds: touchedCanonicalStockIds,
        });
      } else {
        await softDeleteBranch(branchId, { skipActiveStockCheck: true });
      }
      return { movedUnits };
    },
    [
      assertOnlineForCloudMutation,
      branchStock,
      branches,
      isCloudActive,
      permanentDeleteBranch,
      settings.language,
      softDeleteBranch,
      transferStock,
      variants,
    ]
  );

  const recordPurchase = useCallback(
    async (params: {
      date: string;
      supplier: string;
      note: string;
      branchId?: string;
      branchName?: string;
      lines: Array<{ variantId: string; qty: number }>;
    }): Promise<{ purchase: InvPurchase; movements: InvMovement[] }> => {
      assertOnlineForCloudMutation();
      const targetBranchId = params.branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === targetBranchId) || effectiveBranch;
      const targetBranchName =
        params.branchName || getBranchDisplayName(targetBranchObj, settings.language);

      if (isCloudActive) {
        const res = await recordPurchaseTx({
          ownerId,
          ...params,
          branchId: targetBranchId,
          branchName: targetBranchName,
          source,
        });
        setCloudPurchases((prev) => [res.purchase, ...prev].slice(0, 25));
        if (res.movements.length > 0) {
          setCloudMovements((prev) => [...res.movements, ...prev].slice(0, 50));
        }
        return res;
      }

      const curLocal = localStateRef.current;
      const cleanLines = params.lines.filter((l) => l.qty > 0);
      if (!params.supplier.trim()) throw new Error('اسم المورد مطلوب');
      if (cleanLines.length === 0) throw new Error('أضف صنفاً واحداً على الأقل');

      const purchaseId = generateInvId('pur');
      const nowMs = Date.now();
      const movs: InvMovement[] = [];
      const purchaseLines: InvPurchaseLine[] = [];
      const runningBranchQty = new Map<string, number>();
      const totalAdded = new Map<string, number>();
      const lastMovMap = new Map<string, string>();

      cleanLines.forEach((line, idx) => {
        const v = curLocal.variants.find((item) => item.id === line.variantId);
        if (!v) throw new Error('أحد الأصناف المحددة غير موجود');
        const initialBranchQty = resolveVariantBranchQty({
          variant: v,
          branchId: targetBranchId,
          branchStock: curLocal.branchStock,
        });
        const prevQty = runningBranchQty.get(v.id) ?? initialBranchQty;
        const addQty = Math.max(1, Math.trunc(line.qty));
        const qtyAfter = prevQty + addQty;
        const movId = `${purchaseId}_m${idx}`.slice(0, 96);
        runningBranchQty.set(v.id, qtyAfter);
        totalAdded.set(v.id, (totalAdded.get(v.id) || 0) + addQty);
        lastMovMap.set(v.id, movId);

        purchaseLines.push({
          variantId: v.id,
          modelId: v.modelId,
          modelName: v.modelName,
          colorName: v.colorName,
          barcode: v.barcode,
          qty: addQty,
        });
        movs.push({
          id: movId,
          ownerId,
          type: 'purchase_in',
          variantId: v.id,
          modelId: v.modelId,
          modelName: v.modelName,
          colorName: v.colorName,
          sku: v.sku,
          barcode: v.barcode,
          qtyBefore: prevQty,
          qtyAfter,
          delta: addQty,
          reason: `توريد من المورد: ${params.supplier.trim()}`,
          source,
          refType: 'purchase',
          refId: purchaseId,
          branchId: targetBranchId,
          branchName: targetBranchName,
          createdAtMs: nowMs + idx,
        });
      });

      const purchase: InvPurchase = {
        id: purchaseId,
        ownerId,
        date: params.date.slice(0, 40),
        supplier: params.supplier.trim().slice(0, 120),
        lines: purchaseLines,
        note: params.note.trim().slice(0, 400),
        branchId: targetBranchId,
        branchName: targetBranchName,
        createdAtMs: nowMs,
      };

      commitLocalState((prev) => {
        const stockMap = new Map<string, InvBranchStock>(prev.branchStock.map((s) => [s.id, s]));
        for (const [vid, finalQty] of runningBranchQty.entries()) {
          const v = prev.variants.find((item) => item.id === vid);
          if (!v) continue;
          const sid = makeBranchStockId(targetBranchId, vid);
          stockMap.set(sid, {
            id: sid,
            ownerId,
            branchId: targetBranchId,
            variantId: vid,
            modelId: v.modelId,
            qty: finalQty,
            lowStockThreshold: stockMap.get(sid)?.lowStockThreshold ?? v.lowStockThreshold,
            lastMovementId: lastMovMap.get(vid) || '',
          });
        }
        return {
          ...prev,
          variants: prev.variants.map((v) => {
            const added = totalAdded.get(v.id);
            return added
              ? { ...v, qty: Math.max(0, Math.trunc(v.qty)) + added, lastMovementId: lastMovMap.get(v.id) || '' }
              : v;
          }),
          branchStock: Array.from(stockMap.values()),
          movements: [...movs, ...prev.movements],
          purchases: [purchase, ...prev.purchases],
        };
      });

      return { purchase, movements: movs };
    },
    [
      assertOnlineForCloudMutation,
      branches,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      isCloudActive,
      ownerId,
      settings.language,
      source,
    ]
  );

  // --- Smart Counting ---
  const startCountSession = useCallback(
    async (title: string, note = '', branchId?: string): Promise<InvCountSession> => {
      assertOnlineForCloudMutation();
      const targetBranchId = branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === targetBranchId) || effectiveBranch;
      const targetBranchName = getBranchDisplayName(targetBranchObj, settings.language);

      const session: InvCountSession = {
        id: generateInvId('cnt'),
        ownerId,
        title: title.trim().slice(0, 120) || `جرد ${new Date().toISOString().slice(0, 10)}`,
        status: 'draft',
        startedAtMs: Date.now(),
        totalExpected: 0,
        totalCounted: 0,
        totalShortage: 0,
        totalSurplus: 0,
        note: note.trim().slice(0, 300),
        branchId: targetBranchId,
        branchName: targetBranchName,
      };

      if (isCloudActive) {
        await createCountSessionInFirestore(session);
        setCloudCounts((prev) => [session, ...prev].slice(0, 25));
        setCloudCountItems((prev) => ({ ...prev, [session.id]: [] }));
      } else {
        commitLocalState((prev) => ({
          ...prev,
          counts: [session, ...prev.counts],
          countItems: { ...prev.countItems, [session.id]: [] },
        }));
      }
      setActiveCountSessionId(session.id);
      return session;
    },
    [
      assertOnlineForCloudMutation,
      branches,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      isCloudActive,
      ownerId,
      settings.language,
    ]
  );

  const scanOrUpdateCountItem = useCallback(
    async (params: {
      sessionId: string;
      variant: InvVariant;
      delta?: number;
      setExactCount?: number;
    }): Promise<InvCountItem> => {
      assertOnlineForCloudMutation();
      const session = counts.find((c) => c.id === params.sessionId);
      const sessionBranchId = session?.branchId || effectiveBranchId;
      const baseVariant = variants.find((v) => v.id === params.variant.id) || params.variant;
      const branchQty = resolveVariantBranchQty({
        variant: baseVariant,
        branchId: sessionBranchId,
        branchStock,
      });

      const existingList = countItemsBySession[params.sessionId] || [];
      const currentMap = new Map(existingList.map((i) => [i.variantId, i]));
      const { nextMap, item } = applyCountScan({
        items: currentMap,
        variant: { ...baseVariant, qty: branchQty },
        sessionId: params.sessionId,
        ownerId,
        branchId: sessionBranchId,
        delta: params.delta,
        setExactCount: params.setExactCount,
      });

      if (isCloudActive) {
        await saveCountItemInFirestore(item);
      } else {
        commitLocalState((prev) => ({
          ...prev,
          countItems: {
            ...prev.countItems,
            [params.sessionId]: Array.from(nextMap.values()),
          },
        }));
      }
      return item;
    },
    [
      assertOnlineForCloudMutation,
      branchStock,
      commitLocalState,
      countItemsBySession,
      counts,
      effectiveBranchId,
      isCloudActive,
      ownerId,
      variants,
    ]
  );

  const approveCountSession = useCallback(
    async (sessionId: string): Promise<InvMovement[]> => {
      assertOnlineForCloudMutation();
      const session = counts.find((c) => c.id === sessionId);
      if (!session) throw new Error('جلسة الجرد غير موجودة');
      const items = countItemsBySession[sessionId] || [];
      if (items.length === 0) throw new Error('لا توجد أصناف مجرودة في هذه الجلسة');

      if (isCloudActive) {
        const movs = await approveCountSessionTx({ ownerId, session, items, source });
        setCloudCounts((prev) =>
          prev.map((c) => (c.id === sessionId ? { ...c, status: 'approved', approvedAtMs: Date.now() } : c))
        );
        if (movs.length > 0) {
          setCloudMovements((prev) => [...movs, ...prev].slice(0, 50));
        }
        return movs;
      }

      if (session.status !== 'draft') throw new Error('تم اعتماد أو إلغاء الجرد مسبقاً');
      const curLocal = localStateRef.current;
      const sessionBranchId = session.branchId || DEFAULT_MAIN_BRANCH_ID;
      const sessionBranchObj = curLocal.branches.find((b) => b.id === sessionBranchId);
      const sessionBranchName =
        session.branchName || getBranchDisplayName(sessionBranchObj, settings.language);

      let totalExpected = 0;
      let totalCounted = 0;
      let totalShortage = 0;
      let totalSurplus = 0;
      const nowMs = Date.now();
      const movs: InvMovement[] = [];
      const qtyUpdates = new Map<string, { qtyAfter: number; delta: number; movId: string }>();

      items.forEach((item, idx) => {
        const v = curLocal.variants.find((x) => x.id === item.variantId);
        if (!v) return;
        const qtyBefore = resolveVariantBranchQty({
          variant: v,
          branchId: sessionBranchId,
          branchStock: curLocal.branchStock,
        });
        const qtyAfter = Math.max(0, Math.trunc(item.countedQty));
        const delta = qtyAfter - qtyBefore;

        totalExpected += qtyBefore;
        totalCounted += qtyAfter;
        if (delta < 0) totalShortage += Math.abs(delta);
        if (delta > 0) totalSurplus += delta;

        if (delta !== 0) {
          const movId = `cnt_${session.id}_${v.id}`.slice(0, 96);
          qtyUpdates.set(v.id, { qtyAfter, delta, movId });
          movs.push({
            id: movId,
            ownerId,
            type: 'count_adjust',
            variantId: v.id,
            modelId: v.modelId,
            modelName: v.modelName,
            colorName: v.colorName,
            sku: v.sku,
            barcode: v.barcode,
            qtyBefore,
            qtyAfter,
            delta,
            reason: `تسوية جرد: ${session.title}`,
            source,
            refType: 'count',
            refId: session.id,
            branchId: sessionBranchId,
            branchName: sessionBranchName,
            createdAtMs: nowMs + idx,
          });
        }
      });

      commitLocalState((prev) => {
        const stockMap = new Map<string, InvBranchStock>(prev.branchStock.map((s) => [s.id, s]));
        for (const [vid, upd] of qtyUpdates.entries()) {
          const v = prev.variants.find((x) => x.id === vid);
          if (!v) continue;
          const sid = makeBranchStockId(sessionBranchId, vid);
          stockMap.set(sid, {
            id: sid,
            ownerId,
            branchId: sessionBranchId,
            variantId: vid,
            modelId: v.modelId,
            qty: upd.qtyAfter,
            lowStockThreshold: stockMap.get(sid)?.lowStockThreshold ?? v.lowStockThreshold,
            lastMovementId: upd.movId,
          });
        }
        return {
          ...prev,
          variants: prev.variants.map((v) => {
            const upd = qtyUpdates.get(v.id);
            return upd
              ? { ...v, qty: Math.max(0, Math.trunc(v.qty) + upd.delta), lastMovementId: upd.movId }
              : v;
          }),
          branchStock: Array.from(stockMap.values()),
          movements: [...movs, ...prev.movements],
          counts: prev.counts.map((c) =>
            c.id === sessionId
              ? {
                  ...c,
                  status: 'approved',
                  approvedAtMs: nowMs,
                  totalExpected,
                  totalCounted,
                  totalShortage,
                  totalSurplus,
                }
              : c
          ),
        };
      });

      return movs;
    },
    [assertOnlineForCloudMutation, commitLocalState, countItemsBySession, counts, isCloudActive, ownerId, settings.language, source]
  );

  const cancelCountSession = useCallback(
    async (sessionId: string): Promise<void> => {
      assertOnlineForCloudMutation();
      if (isCloudActive) {
        await cancelCountSessionInFirestore(sessionId);
        setCloudCounts((prev) =>
          prev.map((c) => (c.id === sessionId ? { ...c, status: 'cancelled' } : c))
        );
      } else {
        commitLocalState((prev) => ({
          ...prev,
          counts: prev.counts.map((c) => (c.id === sessionId ? { ...c, status: 'cancelled' } : c)),
        }));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive]
  );

  // --- Excel Import ---
  const importValidatedExcelRows = useCallback(
    async (
      rows: ExcelImportValidatedRow[],
      branchId?: string
    ): Promise<{ modelsCreated: number; variantsCreated: number }> => {
      assertOnlineForCloudMutation();
      const valid = rows.filter((r) => r.isValid && r.matchedCategoryId);
      if (valid.length === 0) throw new Error('لا توجد صفوف صالحة للاستيراد');

      const targetBranchId = branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === targetBranchId) || effectiveBranch;
      const targetBranchName = getBranchDisplayName(targetBranchObj, settings.language);

      const grouped = new Map<string, ExcelImportValidatedRow[]>();
      for (const row of valid) {
        const list = grouped.get(row.skuNormalized) || [];
        list.push(row);
        grouped.set(row.skuNormalized, list);
      }

      let modelsCreated = 0;
      let variantsCreated = 0;

      for (const [, groupRows] of grouped.entries()) {
        const first = groupRows[0];
        await createModelWithVariants({
          sku: first.sku,
          name: first.modelName,
          brand: first.brand,
          categoryId: first.matchedCategoryId!,
          size: first.size,
          notes: first.notes,
          branchId: targetBranchId,
          branchName: targetBranchName,
          variants: groupRows.map((r) => ({
            colorName: r.colorName,
            qty: r.qty,
            price: r.price,
            barcode: r.barcode || undefined,
            lowStockThreshold: r.lowStockThreshold,
          })),
        });
        modelsCreated += 1;
        variantsCreated += groupRows.length;
      }

      return { modelsCreated, variantsCreated };
    },
    [assertOnlineForCloudMutation, branches, createModelWithVariants, effectiveBranch, effectiveBranchId, settings.language]
  );

  // --- Backup & Restore ---
  const createBackup = useCallback(
    async (kind: 'manual' | 'auto_daily' = 'manual', note = ''): Promise<{ record: InvBackupRecord; payload: InvBackupPayload }> => {
      const payload = buildInventoryBackupPayload({
        branches,
        branchStock,
        categories,
        models,
        variants,
        images,
        movements,
        purchases,
        saleLinks,
        settings,
      });

      const record: InvBackupRecord = {
        id: generateInvId(kind === 'auto_daily' ? 'bka' : 'bkm'),
        ownerId,
        kind,
        createdAtMs: payload.exportedAtMs,
        categoriesCount: categories.length,
        modelsCount: models.length,
        variantsCount: variants.length,
        movementsCount: movements.length,
        totalQty: variants.filter((v) => v.status === 'active').reduce((s, v) => s + v.qty, 0),
        hash: payload.hash,
        note: note || (kind === 'auto_daily' ? 'نسخة احتياطية يومية تلقائية' : 'نسخة احتياطية يدوية'),
        payloadJson: JSON.stringify(payload),
      };

      if (isCloudActive && isOnline && !quotaPausedRef.current) {
        const { payloadJson, ...baseRecord } = record;
        const cloudMeta: InvBackupRecord =
          payloadJson && payloadJson.length < 350000
            ? { ...baseRecord, payloadJson }
            : baseRecord;
        try {
          await saveBackupMetadataInFirestore(cloudMeta);
          setCloudBackups((prev) => [cloudMeta, ...prev].slice(0, 5));
        } catch (err) {
          if (isFirestoreQuotaError(err) || isFirestoreUnavailableError(err)) {
            if (isFirestoreQuotaError(err)) {
              quotaPausedRef.current = true;
              setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ تم حفظ النسخة محلياً.');
            }
            commitLocalState((prev) => ({
              ...prev,
              backups: [record, ...prev.backups].slice(0, 30),
            }));
            setCloudBackups((prev) => [cloudMeta, ...prev].slice(0, 5));
          } else {
            throw err;
          }
        }
      } else {
        commitLocalState((prev) => ({
          ...prev,
          backups: [record, ...prev.backups].slice(0, 30),
        }));
        if (isCloudActive) {
          setCloudBackups((prev) => [record, ...prev].slice(0, 5));
        }
      }

      return { record, payload };
    },
    [branchStock, branches, categories, commitLocalState, images, isCloudActive, isOnline, models, movements, ownerId, purchases, saleLinks, settings, variants]
  );

  // Daily automatic backup check (once per calendar day when there is inventory data)
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    if (dailyBackupCheckedRef.current === today) return;
    if (models.length === 0 && variants.length === 0) return;
    if (isCloudActive && (!cloudLoaded || quotaPausedRef.current)) return;

    dailyBackupCheckedRef.current = today;
    const hasTodayAuto = backups.some(
      (b) => b.kind === 'auto_daily' && new Date(b.createdAtMs).toISOString().slice(0, 10) === today
    );
    if (!hasTodayAuto) {
      void createBackup('auto_daily', `نسخة يومية تلقائية ${today}`).catch(() => {});
    }
  }, [backups, cloudLoaded, createBackup, isCloudActive, models.length, variants.length]);

  const restoreFromBackupPayload = useCallback(
    async (payload: InvBackupPayload): Promise<void> => {
      assertOnlineForCloudMutation();
      const restoredBranches =
        Array.isArray(payload.branches) && payload.branches.length > 0
          ? payload.branches
          : [buildDefaultBranch(ownerId)];
      const restoredBranchStock = Array.isArray(payload.branchStock) ? payload.branchStock : [];

      if (!isCloudActive) {
        commitLocalState((prev) => ({
          ...prev,
          branches: restoredBranches.map((b) => ({ ...b, ownerId: 'local' })),
          branchStock: restoredBranchStock.map((s) => ({ ...s, ownerId: 'local' })),
          categories: payload.categories.map((c) => ({ ...c, ownerId: 'local' })),
          models: payload.models.map((m) => ({ ...m, ownerId: 'local' })),
          variants: payload.variants.map((v) => ({ ...v, ownerId: 'local' })),
          images: payload.images.map((i) => ({ ...i, ownerId: 'local' })),
          movements: payload.movements.map((mv) => ({ ...mv, ownerId: 'local' })),
          purchases: payload.purchases.map((p) => ({ ...p, ownerId: 'local' })),
          saleLinks: payload.saleLinks.map((s) => ({ ...s, ownerId: 'local' })),
          settings: payload.settings ? { ...payload.settings, ownerId: 'local' } : prev.settings,
        }));
        return;
      }

      // Cloud restore: probe existence in parallel chunks so large restores complete quickly and satisfy rules
      const probeExistingStatus = async (
        ref: ReturnType<typeof invDoc>
      ): Promise<'create' | 'update' | 'skip'> => {
        try {
          const snap = await getDoc(ref);
          if (!snap.exists()) return 'create';
          const docOwner = String(snap.data()?.ownerId ?? '');
          return !docOwner || docOwner === ownerId ? 'update' : 'skip';
        } catch {
          return 'skip';
        }
      };

      const probeMany = async (
        refs: Array<ReturnType<typeof invDoc>>
      ): Promise<Array<'create' | 'update' | 'skip'>> => {
        const results: Array<'create' | 'update' | 'skip'> = new Array(refs.length);
        const CHUNK_SIZE = 25;
        for (let i = 0; i < refs.length; i += CHUNK_SIZE) {
          const slice = refs.slice(i, i + CHUNK_SIZE);
          const chunkResults = await Promise.all(slice.map((r) => probeExistingStatus(r)));
          chunkResults.forEach((res, offset) => {
            results[i + offset] = res;
          });
        }
        return results;
      };

      const branchItems = restoredBranches.map((br) => {
        const cleanBranchId = toFirestoreSafeId(br.id, 'br').slice(0, 56);
        return { br, cleanBranchId, ref: invDoc('branches', cleanBranchId) };
      });
      const stockItems = restoredBranchStock.map((bs) => {
        const cleanBranchId = toFirestoreSafeId(bs.branchId, 'br').slice(0, 56);
        const cleanVariantId = toFirestoreSafeId(bs.variantId, 'var').slice(0, 56);
        const cleanStockId = makeBranchStockId(cleanBranchId, cleanVariantId);
        return { bs, cleanBranchId, cleanVariantId, cleanStockId, ref: invDoc('branchStock', cleanStockId) };
      });
      const catItems = payload.categories.map((c) => {
        const cleanCatId = toFirestoreSafeId(c.id, 'cat').slice(0, 56);
        return { c, cleanCatId, ref: invDoc('categories', cleanCatId) };
      });
      const validImages = payload.images.filter((img) => Boolean(img.dataUrl && img.dataUrl.length <= 200_000));
      const imageItems = validImages.map((img) => {
        const cleanImgId = toFirestoreSafeId(img.id, 'img').slice(0, 64);
        return { img, cleanImgId, ref: invDoc('images', cleanImgId) };
      });
      const modelItems = payload.models.map((m) => {
        const cleanModelId = toFirestoreSafeId(m.id, 'mod').slice(0, 64);
        const cleanSku = String(m.sku || cleanModelId).trim().slice(0, 64) || cleanModelId;
        const cleanSkuNorm = normalizeSku(m.skuNormalized || cleanSku).slice(0, 64) || cleanModelId;
        const skuDocId = makeSkuDocId(ownerId, cleanSkuNorm);
        return {
          m,
          cleanModelId,
          cleanSku,
          cleanSkuNorm,
          skuDocId,
          ref: invDoc('models', cleanModelId),
          skuRef: invDoc('skus', skuDocId),
        };
      });
      const variantItems = payload.variants.map((v, idx) => {
        const cleanVariantId = toFirestoreSafeId(v.id, 'var').slice(0, 56);
        const cleanModelId = toFirestoreSafeId(v.modelId, 'mod').slice(0, 64);
        const sanitizedBc = sanitizeBarcodeValue(v.barcode || '');
        const cleanBarcode =
          sanitizedBc.length >= 3
            ? sanitizedBc.slice(0, 64)
            : `MO${Date.now().toString().slice(-6)}${String(idx + 1).padStart(2, '0')}`;
        const barcodeDocId = makeBarcodeDocId(ownerId, cleanBarcode);
        return {
          v,
          cleanVariantId,
          cleanModelId,
          cleanBarcode,
          barcodeDocId,
          varRef: invDoc('variants', cleanVariantId),
          barcodeRef: invDoc('barcodes', barcodeDocId),
        };
      });

      const [
        branchModes,
        stockModes,
        catModes,
        imageModes,
        modelModes,
        skuModes,
        variantModes,
        barcodeModes,
      ] = await Promise.all([
        probeMany(branchItems.map((x) => x.ref)),
        probeMany(stockItems.map((x) => x.ref)),
        probeMany(catItems.map((x) => x.ref)),
        probeMany(imageItems.map((x) => x.ref)),
        probeMany(modelItems.map((x) => x.ref)),
        probeMany(modelItems.map((x) => x.skuRef)),
        probeMany(variantItems.map((x) => x.varRef)),
        probeMany(variantItems.map((x) => x.barcodeRef)),
      ]);

      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      const seenDocPaths = new Set<string>();
      const pushUniqueOp = (pathKey: string, fn: (batch: ReturnType<typeof writeBatch>) => void) => {
        if (seenDocPaths.has(pathKey)) return;
        seenDocPaths.add(pathKey);
        ops.push(fn);
      };

      branchItems.forEach(({ br, cleanBranchId, ref }, idx) => {
        const mode = branchModes[idx];
        if (mode === 'skip') return;
        const baseFields = {
          code: String(br.code || 'MAIN').trim().slice(0, 24) || 'MAIN',
          name: String(br.name || 'Main').trim().slice(0, 80) || 'Main',
          nameAr: String(br.nameAr || br.name || 'رئيسي').trim().slice(0, 80) || 'رئيسي',
          address: String(br.address || '').trim().slice(0, 200),
          phone: String(br.phone || '').trim().slice(0, 40),
          sortOrder: Math.min(10000, Math.max(0, Math.trunc(Number(br.sortOrder) || 0))),
          updatedAt: serverTimestamp(),
        };
        if (mode === 'update') {
          pushUniqueOp(ref.path, (b) => b.update(ref, baseFields));
        } else {
          pushUniqueOp(ref.path, (b) =>
            b.set(ref, {
              id: cleanBranchId,
              ownerId,
              ...baseFields,
              isDefault: Boolean(br.isDefault),
              status: br.status === 'trashed' ? 'trashed' : 'active',
              ...(typeof br.deletedAtMs === 'number' && br.deletedAtMs >= 0
                ? { deletedAtMs: br.deletedAtMs }
                : {}),
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      stockItems.forEach(({ bs, cleanBranchId, cleanVariantId, cleanStockId, ref }, idx) => {
        const mode = stockModes[idx];
        if (mode === 'skip') return;
        const qty = Math.min(1_000_000, Math.max(0, Math.trunc(Number(bs.qty) || 0)));
        const lowStockThreshold = Math.min(
          100_000,
          Math.max(0, Math.trunc(Number(bs.lowStockThreshold) || 0))
        );
        const lastMovementId = String(bs.lastMovementId || '').slice(0, 96);
        if (mode === 'update') {
          pushUniqueOp(ref.path, (b) =>
            b.update(ref, {
              qty,
              lowStockThreshold,
              lastMovementId,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          pushUniqueOp(ref.path, (b) =>
            b.set(ref, {
              id: cleanStockId,
              ownerId,
              branchId: cleanBranchId,
              variantId: cleanVariantId,
              modelId: toFirestoreSafeId(bs.modelId, 'mod').slice(0, 64),
              qty,
              lowStockThreshold,
              lastMovementId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      });

      catItems.forEach(({ c, cleanCatId, ref }, idx) => {
        const mode = catModes[idx];
        if (mode === 'skip') return;
        const updateFields = {
          name: String(c.name || 'Category').trim().slice(0, 80) || 'Category',
          nameAr: String(c.nameAr || c.name || 'تصنيف').trim().slice(0, 80) || 'تصنيف',
          slug: String(c.slug || cleanCatId).trim().slice(0, 80) || cleanCatId,
          sortOrder: Math.min(10000, Math.max(0, Math.trunc(Number(c.sortOrder) || 0))),
          status: c.status === 'trashed' ? 'trashed' : 'active',
          ...(typeof c.deletedAtMs === 'number' && c.deletedAtMs >= 0
            ? { deletedAtMs: c.deletedAtMs }
            : c.status === 'trashed'
            ? {}
            : mode === 'update'
            ? { deletedAtMs: deleteField() }
            : {}),
          updatedAt: serverTimestamp(),
        };
        if (mode === 'update') {
          pushUniqueOp(ref.path, (b) => b.update(ref, updateFields));
        } else {
          pushUniqueOp(ref.path, (b) =>
            b.set(ref, {
              id: cleanCatId,
              ownerId,
              ...updateFields,
              isDefault: Boolean(c.isDefault),
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      imageItems.forEach(({ img, cleanImgId, ref }, idx) => {
        if (imageModes[idx] !== 'create') return; // inv_images allows create/delete only
        pushUniqueOp(ref.path, (b) =>
          b.set(ref, {
            id: cleanImgId,
            ownerId,
            dataUrl: img.dataUrl,
            kind: img.kind === 'variant' ? 'variant' : 'model',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      });

      modelItems.forEach(({ m, cleanModelId, cleanSku, cleanSkuNorm, skuDocId, ref, skuRef }, idx) => {
        const mode = modelModes[idx];
        if (mode !== 'skip') {
          const cleanCategoryId = toFirestoreSafeId(m.categoryId, 'cat').slice(0, 56);
          const nextStatus = m.status === 'trashed' ? 'trashed' : 'active';
          const commonFields = {
            sku: cleanSku,
            skuNormalized: cleanSkuNorm,
            name: String(m.name || cleanSku).trim().slice(0, 120) || cleanSku,
            brand: String(m.brand || '').trim().slice(0, 80),
            categoryId: cleanCategoryId,
            size: String(m.size || '').trim().slice(0, 40),
            notes: String(m.notes || '').trim().slice(0, 500),
            ...(m.attributesText ? { attributesText: String(m.attributesText).trim().slice(0, 400) } : {}),
            ...(m.imageId ? { imageId: toFirestoreSafeId(m.imageId, 'img').slice(0, 64) } : {}),
            status: nextStatus,
            ...(typeof m.deletedAtMs === 'number' && m.deletedAtMs >= 0
              ? { deletedAtMs: m.deletedAtMs }
              : nextStatus === 'active' && mode === 'update'
              ? { deletedAtMs: deleteField() }
              : {}),
            variantCount: Math.min(500, Math.max(0, Math.trunc(Number(m.variantCount) || 0))),
            searchText: String(m.searchText || `${cleanSku} ${m.name || ''}`).slice(0, 400),
            updatedAt: serverTimestamp(),
          };
          if (mode === 'update') {
            pushUniqueOp(ref.path, (b) => b.update(ref, commonFields));
          } else {
            pushUniqueOp(ref.path, (b) =>
              b.set(ref, {
                id: cleanModelId,
                ownerId,
                ...commonFields,
                createdAt: serverTimestamp(),
              })
            );
          }
        }
        if (skuModes[idx] === 'create') {
          pushUniqueOp(skuRef.path, (b) =>
            b.set(skuRef, {
              id: skuDocId,
              skuNormalized: cleanSkuNorm,
              ownerId,
              modelId: cleanModelId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      });

      variantItems.forEach(
        ({ v, cleanVariantId, cleanModelId, cleanBarcode, varRef, barcodeRef }, idx) => {
          const cleanCategoryId = toFirestoreSafeId(v.categoryId, 'cat').slice(0, 56);
          const rawPrice = Number(v.price);
          const qty = Math.min(1_000_000, Math.max(0, Math.trunc(Number(v.qty) || 0)));
          const price = Math.min(10_000_000, Math.max(0, Number.isFinite(rawPrice) ? rawPrice : 0));
          const lowStockThreshold = Math.min(
            100_000,
            Math.max(0, Math.trunc(Number(v.lowStockThreshold) || 0))
          );
          const lastMovementId = String(v.lastMovementId || '').slice(0, 96);
          const varMode = variantModes[idx];
          const nextStatus = v.status === 'trashed' ? 'trashed' : 'active';
          if (varMode === 'update') {
            pushUniqueOp(varRef.path, (b) =>
              b.update(varRef, {
                colorName: String(v.colorName || 'افتراضي').trim().slice(0, 60) || 'افتراضي',
                qty,
                price,
                lowStockThreshold,
                lastMovementId,
                status: nextStatus,
                ...(typeof v.deletedAtMs === 'number' && v.deletedAtMs >= 0
                  ? { deletedAtMs: v.deletedAtMs }
                  : nextStatus === 'active'
                  ? { deletedAtMs: deleteField() }
                  : {}),
                ...(v.imageId ? { imageId: toFirestoreSafeId(v.imageId, 'img').slice(0, 64) } : {}),
                updatedAt: serverTimestamp(),
              })
            );
          } else if (varMode === 'create') {
            pushUniqueOp(varRef.path, (b) =>
              b.set(varRef, {
                id: cleanVariantId,
                ownerId,
                modelId: cleanModelId,
                colorName: String(v.colorName || 'افتراضي').trim().slice(0, 60) || 'افتراضي',
                qty,
                price,
                barcode: cleanBarcode,
                lowStockThreshold,
                ...(v.imageId ? { imageId: toFirestoreSafeId(v.imageId, 'img').slice(0, 64) } : {}),
                status: nextStatus,
                ...(typeof v.deletedAtMs === 'number' && v.deletedAtMs >= 0
                  ? { deletedAtMs: v.deletedAtMs }
                  : {}),
                lastMovementId,
                sku: String(v.sku || cleanModelId).trim().slice(0, 64) || cleanModelId,
                modelName: String(v.modelName || v.sku || 'Model').trim().slice(0, 120) || 'Model',
                brand: String(v.brand || '').trim().slice(0, 80),
                categoryId: cleanCategoryId,
                size: String(v.size || '').trim().slice(0, 40),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
          if (barcodeModes[idx] === 'create') {
            pushUniqueOp(barcodeRef.path, (b) =>
              b.set(barcodeRef, {
                barcode: cleanBarcode,
                ownerId,
                variantId: cleanVariantId,
                modelId: cleanModelId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        }
      );

      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach((fn) => fn(batch));
        await batch.commit();
      }

      // Sync one-time fetched categories/branches/images immediately in state
      setCloudCategories(payload.categories.map((c) => ({ ...c, ownerId })));
      setCloudBranches(restoredBranches.map((b) => ({ ...b, ownerId })));
      if (payload.images.length > 0) {
        setCloudImages(payload.images.map((i) => ({ ...i, ownerId })));
      }
    },
    [assertOnlineForCloudMutation, commitLocalState, isCloudActive, ownerId]
  );

  // --- Settings ---
  const updateSettings = useCallback(
    async (patch: Partial<InvSettings>): Promise<void> => {
      const next: InvSettings = {
        ...normalizeInvSettings({ ...settings, ...patch }, settings),
        ownerId,
      };
      // Always persist locally and update UI state immediately so settings work offline or under quota limits
      commitLocalState((prev) => ({
        ...prev,
        settings: { ...next, ownerId: 'local' },
      }));
      if (isCloudActive) {
        const prevCloud = cloudSettings;
        setCloudSettings(next);
        if (!isOnline || quotaPausedRef.current) {
          setSyncError(
            quotaPausedRef.current
              ? 'تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ تم حفظ الإعدادات محلياً.'
              : 'العميل غير متصل؛ تم حفظ الإعدادات محلياً.'
          );
          return;
        }
        const targetSettingsDocId = invSettingsDocIdRef.current || 'mido_shop_shared';
        try {
          try {
            await saveInvSettingsInFirestore(
              next,
              invSettingsExistOnServerRef.current,
              targetSettingsDocId
            );
          } catch (saveErr) {
            if (
              targetSettingsDocId === 'mido_shop_shared' &&
              isFirestorePermissionDeniedError(saveErr)
            ) {
              invSettingsDocIdRef.current = ownerId;
              invSettingsExistOnServerRef.current = null;
              await saveInvSettingsInFirestore(next, null, ownerId);
            } else {
              throw saveErr;
            }
          }
          invSettingsExistOnServerRef.current = true;
          setLastSyncedAtMs(Date.now());
          setSyncError(null);
        } catch (err) {
          if (isFirestoreQuotaError(err)) {
            quotaPausedRef.current = true;
            while (activeCloudUnsubsRef.current.length > 0) {
              const u = activeCloudUnsubsRef.current.pop();
              try {
                u?.();
              } catch {
                // ignore
              }
            }
            setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ تم حفظ الإعدادات محلياً.');
            return;
          }
          if (isFirestoreUnavailableError(err)) {
            setSyncError('تعذر الاتصال بخادم Firestore؛ تم حفظ الإعدادات محلياً.');
            return;
          }
          if (prevCloud) setCloudSettings(prevCloud);
          throw err;
        }
      }
    },
    [cloudSettings, commitLocalState, isCloudActive, isOnline, ownerId, settings]
  );

  // --- Sales Invoice Integration ---
  const getSaleLinkForCustomer = useCallback(
    (customerId: string): InvSaleLink | undefined =>
      saleLinks.find((l) => l.customerId === customerId),
    [saleLinks]
  );

  const upsertSaleLink = useCallback(
    async (
      customerId: string,
      lines: InvSaleLine[],
      branchId?: string,
      branchName?: string
    ): Promise<void> => {
      const resolvedBranchId = branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === resolvedBranchId) || effectiveBranch;
      const resolvedBranchName =
        branchName || getBranchDisplayName(targetBranchObj, settings.language);

      if (isCloudActive) {
        if (!isOnline) {
          commitLocalState((prev) => {
            const exists = prev.saleLinks.find((l) => l.customerId === customerId);
            if (exists && exists.state !== 'pending') return prev;
            const nextLink: InvSaleLink = {
              customerId,
              ownerId,
              lines,
              state: 'pending',
              branchId: resolvedBranchId,
              branchName: resolvedBranchName,
            };
            return {
              ...prev,
              saleLinks: exists
                ? prev.saleLinks.map((l) => (l.customerId === customerId ? nextLink : l))
                : [nextLink, ...prev.saleLinks],
            };
          });
          return;
        }
        await upsertSaleLinkInFirestore({
          ownerId,
          customerId,
          lines,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
        });
        return;
      }

      commitLocalState((prev) => {
        const existing = prev.saleLinks.find((l) => l.customerId === customerId);
        if (existing && existing.state !== 'pending') return prev;
        if (lines.length === 0 && !existing) return prev;
        const nextLink: InvSaleLink = {
          customerId,
          ownerId,
          lines,
          state: 'pending',
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
        };
        return {
          ...prev,
          saleLinks: existing
            ? prev.saleLinks.map((l) => (l.customerId === customerId ? nextLink : l))
            : [nextLink, ...prev.saleLinks],
        };
      });
    },
    [branches, commitLocalState, effectiveBranch, effectiveBranchId, isCloudActive, isOnline, ownerId, settings.language]
  );

  const queueSaleOutboxJob = useCallback((job: Omit<InvSaleOutboxJob, 'id' | 'queuedAtMs'>) => {
    const current = loadSaleOutbox();
    const deduped = current.filter(
      (j) => !(j.customerId === job.customerId && j.action === job.action)
    );
    const next = [
      ...deduped,
      { ...job, id: `${job.action}_${job.customerId}`, queuedAtMs: Date.now() },
    ];
    saveSaleOutbox(next);
    setOutboxJobs(next);
    channelRef.current?.postMessage({ type: 'INV_OUTBOX_UPDATED' });
  }, []);

  const clearSaleOutboxForCustomer = useCallback((customerId: string) => {
    const current = loadSaleOutbox();
    const next = current.filter((j) => j.customerId !== customerId);
    if (next.length !== current.length) {
      saveSaleOutbox(next);
      setOutboxJobs(next);
      channelRef.current?.postMessage({ type: 'INV_OUTBOX_UPDATED' });
    }
  }, []);

  const reconcileSaleForCustomer = useCallback(
    async (
      customerId: string,
      lines: InvSaleLine[],
      branchId?: string,
      branchName?: string
    ): Promise<{ status: SaleReconciliationResult['status']; state?: InvSaleLink['state'] }> => {
      const resolvedBranchId = branchId || effectiveBranchId;
      const targetBranchObj = branches.find((b) => b.id === resolvedBranchId) || effectiveBranch;
      const resolvedBranchName =
        branchName || getBranchDisplayName(targetBranchObj, settings.language);

      if (isCloudActive) {
        const existingLocalLink = saleLinks.find((l) => l.customerId === customerId);
        if (!isOnline) {
          if (existingLocalLink?.state === 'deducted') {
            throw new Error(
              'يتطلب تعديل فاتورة مصروفة من المخزون اتصالاً بالإنترنت لتحديث الرصيد بأمان'
            );
          }
          await upsertSaleLink(customerId, lines, resolvedBranchId, resolvedBranchName);
          return { status: lines.length > 0 ? 'updated' : 'no_change', state: existingLocalLink?.state };
        }

        const variantsWithBranchRowsHint = Array.from(
          new Set(branchStock.map((s) => s.variantId))
        );
        const res = await reconcileSaleLinkTx({
          ownerId,
          customerId,
          lines,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          variantsWithBranchRowsHint,
          source,
        });
        if (res.status === 'reconciled' || res.status === 'cancelled') {
          clearSaleOutboxForCustomer(customerId);
        }
        return res;
      }

      const curLocal = localStateRef.current;
      const existingLink = curLocal.saleLinks.find((l) => l.customerId === customerId);
      const res = computeSaleReconciliation({
        existingLink,
        customerId,
        ownerId,
        nextLines: lines,
        nextBranchId: resolvedBranchId,
        nextBranchName: resolvedBranchName,
        variants: curLocal.variants,
        branchStock: curLocal.branchStock,
        existingMovements: curLocal.movements,
        source,
      });

      if (res.status === 'no_change' || res.status === 'unchanged' || !res.nextLink) {
        return { status: res.status, state: res.nextLink?.state };
      }

      commitLocalState((prev) => {
        const hasLink = prev.saleLinks.some((l) => l.customerId === customerId);
        const nextSaleLinks = hasLink
          ? prev.saleLinks.map((l) => (l.customerId === customerId ? res.nextLink! : l))
          : [res.nextLink!, ...prev.saleLinks];
        return {
          ...prev,
          variants: res.nextVariants,
          branchStock: res.nextBranchStock ?? prev.branchStock,
          movements:
            res.newMovements.length > 0 ? [...res.newMovements, ...prev.movements] : prev.movements,
          saleLinks: nextSaleLinks,
        };
      });

      if (res.status === 'reconciled' || res.status === 'cancelled') {
        clearSaleOutboxForCustomer(customerId);
      }

      return { status: res.status, state: res.nextLink.state };
    },
    [
      branchStock,
      branches,
      clearSaleOutboxForCustomer,
      commitLocalState,
      effectiveBranch,
      effectiveBranchId,
      isCloudActive,
      isOnline,
      ownerId,
      saleLinks,
      settings.language,
      source,
      upsertSaleLink,
    ]
  );

  const deductSaleForCustomer = useCallback(
    async (
      customerId: string
    ): Promise<{ status: 'deducted' | 'already_deducted' | 'no_link' | 'shortfall' | 'queued'; message?: string }> => {
      if (isCloudActive) {
        if (!isOnline) {
          queueSaleOutboxJob({ action: 'deduct', customerId, source });
          return { status: 'queued', message: 'تم جدولة خصم المخزون لحين عودة الاتصال' };
        }
        return applySaleDeductionTx({ customerId, source });
      }

      const curLocal = localStateRef.current;
      const link = curLocal.saleLinks.find((l) => l.customerId === customerId);
      if (!link) return { status: 'no_link' };
      const res = computeSaleDeduction({
        link,
        variants: curLocal.variants,
        branchStock: curLocal.branchStock,
        existingMovements: curLocal.movements,
        source,
      });

      if (res.alreadyDone) return { status: 'already_deducted' };
      if (res.shortfall) {
        commitLocalState((prev) => ({
          ...prev,
          saleLinks: prev.saleLinks.map((l) => (l.customerId === customerId ? res.nextLink : l)),
        }));
        return { status: 'shortfall', message: res.shortfallMessage };
      }
      if (!res.applied) return { status: 'no_link' };

      commitLocalState((prev) => ({
        ...prev,
        variants: res.nextVariants,
        branchStock: res.nextBranchStock ?? prev.branchStock,
        movements: [...res.newMovements, ...prev.movements],
        saleLinks: prev.saleLinks.map((l) => (l.customerId === customerId ? res.nextLink : l)),
      }));
      return { status: 'deducted' };
    },
    [commitLocalState, isCloudActive, isOnline, queueSaleOutboxJob, source]
  );

  const cancelSaleForCustomer = useCallback(
    async (
      customerId: string,
      cancelReason?: string
    ): Promise<{ status: 'restored' | 'cancelled_pending' | 'already_cancelled' | 'no_link' | 'queued' }> => {
      if (isCloudActive) {
        if (!isOnline) {
          queueSaleOutboxJob({ action: 'restore', customerId, cancelReason, source });
          return { status: 'queued' };
        }
        return applySaleRestoreTx({ customerId, source, cancelReason });
      }

      const curLocal = localStateRef.current;
      const link = curLocal.saleLinks.find((l) => l.customerId === customerId);
      if (!link) return { status: 'no_link' };
      const res = computeSaleRestore({
        link,
        variants: curLocal.variants,
        branchStock: curLocal.branchStock,
        existingMovements: curLocal.movements,
        source,
        cancelReason,
      });
      if (res.alreadyDone) return { status: 'already_cancelled' };
      if (!res.applied) return { status: 'no_link' };

      commitLocalState((prev) => ({
        ...prev,
        variants: res.nextVariants,
        branchStock: res.nextBranchStock ?? prev.branchStock,
        movements: [...res.newMovements, ...prev.movements],
        saleLinks: prev.saleLinks.map((l) => (l.customerId === customerId ? res.nextLink : l)),
      }));
      return { status: res.newMovements.length > 0 ? 'restored' : 'cancelled_pending' };
    },
    [commitLocalState, isCloudActive, isOnline, queueSaleOutboxJob, source]
  );

  // Flush queued sale outbox when online & cloud-active
  const flushSaleOutbox = useCallback(async () => {
    if (!isCloudActive || !isOnline) return;
    const jobs = loadSaleOutbox();
    if (jobs.length === 0) return;

    const remaining: InvSaleOutboxJob[] = [];
    for (const job of jobs) {
      try {
        if (job.action === 'deduct') {
          await applySaleDeductionTx({ customerId: job.customerId, source: job.source });
        } else {
          await applySaleRestoreTx({
            customerId: job.customerId,
            source: job.source,
            cancelReason: job.cancelReason,
          });
        }
      } catch {
        remaining.push(job);
      }
    }
    saveSaleOutbox(remaining);
    setOutboxJobs(remaining);
  }, [isCloudActive, isOnline]);

  useEffect(() => {
    if (isCloudActive && isOnline && outboxJobs.length > 0) {
      void flushSaleOutbox();
    }
  }, [flushSaleOutbox, isCloudActive, isOnline, outboxJobs.length]);

  return {
    user,
    ownerId,
    isOnline,
    isCloudActive,
    source,
    lastSyncedAtMs,
    syncError,
    outboxCount: outboxJobs.length,
    branches,
    activeBranches,
    branchStock,
    activeBranchId,
    setActiveBranchId,
    effectiveBranch,
    effectiveBranchId,
    isConsolidatedAll,
    branchVariants,
    activeBranchVariants,
    getVariantBranchQty,
    getVariantBranchesSummary,
    categories,
    activeCategories,
    models,
    activeModels,
    variants,
    activeVariants,
    images,
    imageMap,
    movements,
    saleLinks,
    purchases,
    counts,
    countItemsBySession,
    activeCountSessionId,
    setActiveCountSessionId,
    settings,
    backups,
    lowStockAlerts,
    // Actions
    addBranch,
    updateBranch,
    softDeleteBranch,
    transferAndDeleteBranch,
    restoreBranch,
    permanentDeleteBranch,
    addCategory,
    renameCategory,
    moveModelsToCategory,
    softDeleteCategory,
    restoreCategory,
    permanentDeleteCategory,
    createModelWithVariants,
    updateModel,
    addVariantToModel,
    updateVariant,
    softDeleteModel,
    restoreModel,
    permanentDeleteModel,
    softDeleteVariant,
    restoreVariant,
    permanentDeleteVariant,
    isVariantReferencedInSales,
    adjustStock,
    transferStock,
    recordPurchase,
    startCountSession,
    scanOrUpdateCountItem,
    approveCountSession,
    cancelCountSession,
    importValidatedExcelRows,
    createBackup,
    restoreFromBackupPayload,
    updateSettings,
    getSaleLinkForCustomer,
    upsertSaleLink,
    reconcileSaleForCustomer,
    deductSaleForCustomer,
    cancelSaleForCustomer,
    flushSaleOutbox,
  };
}

export type InventoryStore = ReturnType<typeof useInventoryStore>;
