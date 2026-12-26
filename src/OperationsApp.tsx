import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertCircle,
  Copy,
  ExternalLink,
  Glasses,
  Lock,
  LogIn,
  LogOut,
  MessageCircle,
  MessageSquare,
  Moon,
  Printer,
  Share2,
  ShieldAlert,
  Star,
  Sun,
} from 'lucide-react';
import { Header } from './components/Header';
import { AssistantPanel } from './components/AssistantPanel';
import type { AssistantActionPayload } from '../server/assistantService';
import { playOkSound } from './utils/soundEffects';
import { CustomersPage } from './components/CustomersPage';
import {
  OrdersWhatsAppPage,
  type WhatsAppDispatchItem,
} from './components/OrdersWhatsAppPage';
import type { RepairWhatsAppDispatchItem } from './components/RepairOrdersWhatsAppPage';
import { SettingsPage } from './components/SettingsPage';
import { CustomerFormModal } from './components/CustomerFormModal';
import { CustomerProfileModal } from './components/CustomerProfileModal';
import { RepairFormModal } from './components/RepairFormModal';
import { OrderDetailModal } from './components/OrderDetailModal';
import { InvoiceModal } from './components/InvoiceModal';
import { CustomerTrackView } from './components/CustomerTrackView';
import { CustomerInput, RepairInput, useOpticsStore } from './hooks/useOpticsStore';
import { useLensInventory } from './hooks/useLensInventory';
import { LensEyeDeductionModal } from './components/LensEyeDeductionModal';
import {
  didCustomerLensInputsChange,
  getLensEyeDeductionSummary,
  hasActiveDeductedLenses,
  LensDeductionEyeMode,
  LensEyeDeductionSummary,
  shouldSyncOrderLensDeductions,
} from './utils/lensOrders';
import { usePickupNotifications } from './hooks/usePickupNotifications';
import { useInventoryStore } from './inventory/hooks/useInventoryStore';
import { InvSaleLine, InvVariant } from './inventory/types';
import { applyDocumentLanguage, resolveUiLanguage, t } from './utils/i18n';
import type { ProductShareCardInput } from './utils/productShareCard';
import { lazyWithChunkRetry } from './utils/chunkRecovery';
import { ShortcutsCheatSheetModal } from './components/ShortcutsCheatSheetModal';
import { useShortcutPreferences } from './hooks/useShortcutPreferences';
import {
  dispatchShortcutAction,
  focusPrimarySearchInput,
  hasOpenDialogOverlay,
  matchShortcutEvent,
} from './utils/shortcuts';

const InventorySection = lazyWithChunkRetry(() =>
  import('./inventory/InventorySection').then((m) => ({ default: m.InventorySection }))
);
const LensInventoryPage = lazyWithChunkRetry(() =>
  import('./lensInventoryApp/App').then((m) => ({ default: m.LensInventoryPage }))
);
const StatsDashboardPage = lazyWithChunkRetry(() =>
  import('./components/StatsDashboardPage').then((m) => ({ default: m.StatsDashboardPage }))
);
const PriceListPage = lazyWithChunkRetry(() =>
  import('./components/PriceListPage').then((m) => ({ default: m.PriceListPage }))
);
const ArchivePage = lazyWithChunkRetry(() =>
  import('./components/ArchivePage').then((m) => ({ default: m.ArchivePage }))
);
const SyncStatusPage = lazyWithChunkRetry(() =>
  import('./components/SyncStatusPage').then((m) => ({ default: m.SyncStatusPage }))
);
const RepairsPage = lazyWithChunkRetry(() =>
  import('./components/RepairsPage').then((m) => ({ default: m.RepairsPage }))
);
const RepairOrdersWhatsAppPage = lazyWithChunkRetry(() =>
  import('./components/RepairOrdersWhatsAppPage').then((m) => ({
    default: m.RepairOrdersWhatsAppPage,
  }))
);
const GlobalQuickSearchModal = lazyWithChunkRetry(() =>
  import('./components/GlobalQuickSearchModal').then((m) => ({
    default: m.GlobalQuickSearchModal,
  }))
);
const QuickQrDeliverModal = lazyWithChunkRetry(() =>
  import('./components/QuickQrDeliverModal').then((m) => ({
    default: m.QuickQrDeliverModal,
  }))
);
const ProductShareCardModal = lazyWithChunkRetry(() =>
  import('./components/ProductShareCardModal').then((m) => ({
    default: m.ProductShareCardModal,
  }))
);
import firebaseConfig from '../firebase-applet-config.json';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  CustomerProfile,
  CustomerRecord,
  NavPage,
  ORDER_READY_STAGE,
  RepairRecord,
} from './types/optics';
import { resolveInvoiceProfileId } from './utils/family';
import { useAuthorizedAdminStatus } from './lib/allowedAccounts';
import { parseOperationsRoute } from './utils/adminAuth';
import { isEditorPreviewHost } from './utils/appRoutes';
import { validateInvoiceStockForCompletion } from './utils/invoiceCompletion';
import {
  AuthErrorSummary,
  buildFeedbackWhatsAppDispatch,
  buildRepairStageWhatsAppDispatch,
  buildRepairTrackingUrl,
  buildStageWhatsAppDispatch,
  formatFirebaseAuthError,
  generateCustomerId,
  normalizeCustomerStageValue,
  resolveCustomerTrackingUrl,
  sanitizeId,
} from './utils/optics';
import {
  copyReceiptImageToClipboard,
  generateReceiptImageAsset,
  shareReceiptImageWithLink,
  ThermalRollWidth,
  triggerImageDownload,
} from './utils/receiptImage';

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('mido_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage errors
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

interface MidoOpticsAppProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function MidoOpticsApp({ theme, onToggleTheme }: MidoOpticsAppProps) {
  const store = useOpticsStore();

  const [routeState, setRouteState] = useState(() =>
    parseOperationsRoute(typeof window !== 'undefined' ? window.location.hash : '')
  );
  const [ordersTopSlot, setOrdersTopSlot] = useState<HTMLDivElement | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [customerModalTrigger, setCustomerModalTrigger] = useState<HTMLElement | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [preselectedProfile, setPreselectedProfile] = useState<CustomerProfile | null>(null);
  const [profileModalState, setProfileModalState] = useState<{
    open: boolean;
    profileId: string | null;
    tab: 'info' | 'invoices' | 'family' | 'family-history';
  }>({ open: false, profileId: null, tab: 'info' });
  const [preselectedVariantForNewCustomer, setPreselectedVariantForNewCustomer] =
    useState<InvVariant | null>(null);
  const [repairFormOpen, setRepairFormOpen] = useState(false);
  const [editingRepair, setEditingRepair] = useState<RepairRecord | null>(null);
  const [orderModalCustomerId, setOrderModalCustomerId] = useState<string | null>(null);
  const [invoiceCustomerId, setInvoiceCustomerId] = useState<string | null>(null);
  const [invoiceRepairId, setInvoiceRepairId] = useState<string | null>(null);
  const [pendingDispatch, setPendingDispatch] = useState<WhatsAppDispatchItem | null>(null);
  const [pendingFeedbackDispatch, setPendingFeedbackDispatch] = useState<{
    customer: CustomerRecord;
    trackingUrl: string;
    message: string;
    waUrl: string;
    smsUrl: string;
  } | null>(null);
  const [pendingRepairDispatch, setPendingRepairDispatch] =
    useState<RepairWhatsAppDispatchItem | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [authError, setAuthError] = useState<AuthErrorSummary | null>(null);
  const previousPageRef = useRef<NavPage>('customers');
  const deliveringIdsRef = useRef<Set<string>>(new Set());
  const [deliveringCustomerIds, setDeliveringCustomerIds] = useState<string[]>([]);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [qrDeliverOpen, setQrDeliverOpen] = useState(false);
  const [shortcutsGuideOpen, setShortcutsGuideOpen] = useState(false);
  const [shareCardInput, setShareCardInput] = useState<ProductShareCardInput | null>(null);
  const [lensEyePrompt, setLensEyePrompt] = useState<{
    customerName: string;
    summary: LensEyeDeductionSummary;
  } | null>(null);
  const lensEyeResolverRef = useRef<((mode: LensDeductionEyeMode | null) => void) | null>(null);
  const { prefs: shortcutPrefs } = useShortcutPreferences();

  useEffect(() => {
    return () => {
      if (lensEyeResolverRef.current) {
        lensEyeResolverRef.current(null);
        lensEyeResolverRef.current = null;
      }
    };
  }, []);

  const settleLensEyePrompt = useCallback((choice: LensDeductionEyeMode | null) => {
    const resolver = lensEyeResolverRef.current;
    lensEyeResolverRef.current = null;
    setLensEyePrompt(null);
    if (resolver) {
      resolver(choice);
    }
  }, []);

  const formatLensDeductionNote = (
    deductedCount: number,
    eyeMode: LensDeductionEyeMode,
    missingCount: number
  ): string => {
    const eyeSuffix =
      eyeMode === 'R'
        ? ' (عين يمين فقط)'
        : eyeMode === 'L'
          ? ' (عين شمال فقط)'
          : '';
    if (missingCount > 0) {
      return ` · تم خصم ${deductedCount} عدسة${eyeSuffix} من الاستوك وتسجيل ${missingCount} طلب ناقص`;
    }
    if (eyeMode === 'R') {
      return ' · تم خصم عدسة العين اليمين فقط من الاستوك';
    }
    if (eyeMode === 'L') {
      return ' · تم خصم عدسة العين الشمال فقط من الاستوك';
    }
    return ` · تم خصم ${deductedCount} عدسة من الاستوك`;
  };

  const uiLanguage = resolveUiLanguage(store.settings.uiLanguage);

  const lensBridge = useLensInventory(store.user);
  const requestLensEyeMode = useCallback(
    (
      customer: CustomerRecord,
      options: { requirePreferredSheetMatch?: boolean; shouldAsk: boolean }
    ): Promise<LensDeductionEyeMode | null> => {
      if (!options.shouldAsk) {
        return Promise.resolve('both');
      }
      const summary = getLensEyeDeductionSummary({
        customer,
        inventory: lensBridge.inventory,
        requirePreferredSheetMatch: options.requirePreferredSheetMatch ?? true,
      });
      if (!summary.shouldPrompt) {
        return Promise.resolve('both');
      }
      if (lensEyeResolverRef.current) {
        lensEyeResolverRef.current(null);
      }
      return new Promise<LensDeductionEyeMode | null>((resolve) => {
        lensEyeResolverRef.current = resolve;
        setLensEyePrompt({
          customerName: customer.name || '',
          summary,
        });
      });
    },
    [lensBridge.inventory]
  );
  const inventoryStore = useInventoryStore('mido_app', {
    loadHeavyHistory: routeState.page === 'inventory',
  });

  const saleLinksByCustomerId = new Map(
    inventoryStore.saleLinks.map((link) => [link.customerId, link])
  );

  // Sync HTML lang/dir with persisted UI language
  useEffect(() => {
    applyDocumentLanguage(uiLanguage);
  }, [uiLanguage]);

  // Listen to hash routing
  useEffect(() => {
    const onHashChange = () => {
      const nextRoute = parseOperationsRoute(window.location.hash);
      setRouteState((prev) => {
        if (prev.page !== 'track' && prev.page !== 'rtrack') {
          previousPageRef.current = prev.page;
        }
        return nextRoute;
      });
      setFormOpen(false);
      setRepairFormOpen(false);
      setOrderModalCustomerId(null);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const navigate = useCallback((page: NavPage) => {
    previousPageRef.current = page;
    window.location.hash = `#${page}`;
    setRouteState({ page, trackToken: null, isPublicTrack: false });
  }, []);

  usePickupNotifications({
    customers: store.customers,
    shopName: store.settings.shopName,
    onNavigateToOrders: () => navigate('orders'),
  });

  const getPreferredRollWidth = (): ThermalRollWidth => {
    try {
      return localStorage.getItem('mido_thermal_width') === '58mm' ? '58mm' : '80mm';
    } catch {
      return '80mm';
    }
  };

  const prepareWhatsAppDispatch = useCallback(
    (
      record: CustomerRecord,
      options?: { readyPickup?: boolean; autoDownloadImage?: boolean; copyImage?: boolean }
    ) => {
      const origin = window.location.origin;
      const pathname = window.location.pathname;
      const trackingUrl = resolveCustomerTrackingUrl({
        origin,
        pathname,
        customer: record,
        publicBaseUrl: store.settings.publicBaseUrl,
        trackingPortalUrl: store.settings.trackingPortalUrl,
      });
      const dispatch = buildStageWhatsAppDispatch({
        customer: record,
        trackingUrl,
        template: store.settings.waTemplate,
        readyTemplate: store.settings.readyWaTemplate,
        shopName: store.settings.shopName,
        forceReadyMessage: options?.readyPickup,
      });

      const triggeredAt = Date.now();
      setPendingDispatch({
        customer: record,
        trackingUrl,
        waUrl: dispatch.waUrl,
        smsUrl: dispatch.smsUrl,
        message: dispatch.message,
        isReadyNotification: dispatch.isReadyNotification,
        triggeredAt,
      });

      void generateReceiptImageAsset({
        customer: record,
        shopName: store.settings.shopName || 'Mido Optics',
        trackingUrl,
        rollWidth: getPreferredRollWidth(),
      })
        .then((asset) => {
          setPendingDispatch((prev) =>
            prev && prev.triggeredAt === triggeredAt
              ? {
                  ...prev,
                  receiptImageUrl: asset.dataUrl,
                  receiptImageFile: asset.file,
                  receiptImageBlob: asset.blob,
                  receiptFilename: asset.filename,
                }
              : prev
          );
          if (options?.autoDownloadImage) {
            triggerImageDownload(asset.file, asset.filename);
          }
          if (options?.copyImage || options?.autoDownloadImage) {
            void copyReceiptImageToClipboard(asset.blob);
          }
        })
        .catch(() => {
          // ignore silent background canvas fallback errors
        });

      return dispatch;
    },
    [
      store.settings.waTemplate,
      store.settings.readyWaTemplate,
      store.settings.shopName,
      store.settings.publicBaseUrl,
      store.settings.trackingPortalUrl,
    ]
  );

  const prepareRepairWhatsAppDispatch = useCallback(
    (
      record: RepairRecord,
      options?: { readyPickup?: boolean; autoDownloadImage?: boolean; copyImage?: boolean }
    ) => {
      const origin = window.location.origin;
      const pathname = window.location.pathname;
      const trackingUrl = buildRepairTrackingUrl(
        origin,
        pathname,
        record.tok,
        store.settings.publicBaseUrl
      );
      const dispatch = buildRepairStageWhatsAppDispatch({
        repair: record,
        trackingUrl,
        shopName: store.settings.shopName,
        forceReadyMessage: options?.readyPickup,
      });

      const triggeredAt = Date.now();
      setPendingRepairDispatch({
        repair: record,
        trackingUrl,
        waUrl: dispatch.waUrl,
        smsUrl: dispatch.smsUrl,
        message: dispatch.message,
        isReadyNotification: dispatch.isReadyNotification,
        triggeredAt,
      });

      void generateReceiptImageAsset({
        repair: record,
        shopName: store.settings.shopName || 'Mido Optics',
        trackingUrl,
        rollWidth: getPreferredRollWidth(),
      })
        .then((asset) => {
          setPendingRepairDispatch((prev) =>
            prev && prev.triggeredAt === triggeredAt
              ? {
                  ...prev,
                  receiptImageUrl: asset.dataUrl,
                  receiptImageFile: asset.file,
                  receiptImageBlob: asset.blob,
                  receiptFilename: asset.filename,
                }
              : prev
          );
          if (options?.autoDownloadImage) {
            triggerImageDownload(asset.file, asset.filename);
          }
          if (options?.copyImage || options?.autoDownloadImage) {
            void copyReceiptImageToClipboard(asset.blob);
          }
        })
        .catch(() => {
          // ignore silent background canvas fallback errors
        });

      return dispatch;
    },
    [store.settings.shopName, store.settings.publicBaseUrl]
  );

  const handleOpenAdd = (triggerEl?: HTMLElement | null) => {
    setCustomerModalTrigger(
      triggerEl ||
        (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null)
    );
    setEditingCustomer(null);
    setPreselectedProfile(null);
    setPreselectedVariantForNewCustomer(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (customer: CustomerRecord) => {
    setCustomerModalTrigger(
      typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
    );
    setPreselectedProfile(null);
    setPreselectedVariantForNewCustomer(null);
    setEditingCustomer(customer);
    setFormOpen(true);
  };

  const handleSaveCustomer = async (
    input: CustomerInput,
    inventoryLines?: InvSaleLine[],
    branchId?: string
  ) => {
    const branch = inventoryStore.branches.find((b) => b.id === branchId);
    const branchName = branch ? branch.nameAr || branch.name : undefined;
    const targetCustomerId = input.id
      ? sanitizeId(input.id, 'cust').slice(0, 64)
      : generateCustomerId();
    const existingCustomer = input.id
      ? store.customers.find((c) => c.id === input.id)
      : undefined;
    const shouldCompleteNow = Boolean(
      input.completeImmediately && !existingCustomer?.delivered
    );
    const isAlreadyDelivered = Boolean(existingCustomer?.delivered);
    const existingSaleLink = existingCustomer
      ? saleLinksByCustomerId.get(existingCustomer.id)
      : undefined;

    const candidateCustomer: CustomerRecord = {
      id: targetCustomerId,
      name: input.name,
      phone: input.phone,
      frame: input.frame,
      lens: input.lens,
      framePrice: input.framePrice,
      lensPrice: input.lensPrice,
      total: input.total,
      paid: input.paid,
      photo: input.photo || existingCustomer?.photo || '',
      date: existingCustomer?.date || new Date().toISOString(),
      status: existingCustomer?.status ?? 0,
      hist: existingCustomer?.hist || [],
      delivered: Boolean(existingCustomer?.delivered),
      tok: existingCustomer?.tok || 'pending',
      pickupDate: input.pickupDate || existingCustomer?.pickupDate || '',
      r: input.r,
      l: input.l,
      readingR: input.readingR ?? null,
      readingL: input.readingL ?? null,
      glassesItems: input.glassesItems,
      usageType: input.usageType || '',
    };

    if (shouldCompleteNow || isAlreadyDelivered) {
      const validation = validateInvoiceStockForCompletion({
        customer: candidateCustomer,
        variants: inventoryStore.variants,
        branchStock: inventoryStore.branchStock,
        branchId,
        branches: inventoryStore.branches,
        explicitLines: inventoryLines,
        existingSaleLink,
        lensInventory: null,
        previousLensLedger: null,
        ownerId: store.user?.uid,
        skipLenses: true,
      });
      if (!validation.ok) {
        const msg = validation.errors[0] || 'رصيد المخزون غير كافٍ لإتمام الفاتورة';
        showToast(msg);
        throw new Error(msg);
      }
    }

    if (inventoryLines !== undefined) {
      try {
        await inventoryStore.reconcileSaleForCustomer(
          targetCustomerId,
          inventoryLines,
          branchId,
          branchName
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'تعذر تحديث ربط الشمبر بالمخزون العام';
        showToast(msg);
        throw err;
      }
    }

    if (shouldCompleteNow) {
      if (inventoryLines && inventoryLines.length > 0) {
        const frameRes = await inventoryStore.deductSaleForCustomer(targetCustomerId);
        if (frameRes.status === 'shortfall') {
          const msg = frameRes.message || 'رصيد الشمبر غير كافٍ لإتمام الفاتورة';
          showToast(msg);
          throw new Error(msg);
        }
      }
    }

    const { record, isNew } = store.saveCustomer({
      ...input,
      id: targetCustomerId,
    });

    const prevStage = existingCustomer
      ? normalizeCustomerStageValue(existingCustomer.status)
      : 0;
    const hasExistingLensLedger = hasActiveDeductedLenses(
      lensBridge.ledgerByCustomerId[record.id]
    );
    const stageJustBecameReady =
      shouldCompleteNow && prevStage < ORDER_READY_STAGE;
    const orderLensInputsChanged =
      !isNew && didCustomerLensInputsChange(existingCustomer, record);
    let lensSyncNote = '';
    if (
      shouldSyncOrderLensDeductions({
        status: record.status,
        delivered: record.delivered,
        isNewCustomer: isNew,
        stageJustBecameReady,
        hasExistingLensLedger,
        orderLensInputsChanged,
      })
    ) {
      try {
        const shouldAsk =
          isNew || stageJustBecameReady || orderLensInputsChanged || !hasExistingLensLedger;
        const selectedEyeMode = await requestLensEyeMode(record, {
          requirePreferredSheetMatch: true,
          shouldAsk,
        });
        if (!selectedEyeMode) {
          lensSyncNote = ' · تم تخطي خصم العدسات من الاستوك';
        } else {
          const lensSyncRes = await lensBridge.syncOrderLensDeductions(record, {
            strictStockCheck: false,
            requirePreferredSheetMatch: true,
            eyeMode: selectedEyeMode,
          });
          if (lensSyncRes.netDeltasCount > 0 && lensSyncRes.deductedCount > 0) {
            lensSyncNote = formatLensDeductionNote(
              lensSyncRes.deductedCount,
              selectedEyeMode,
              lensSyncRes.missingOrders.length
            );
          } else if (lensSyncRes.netDeltasCount > 0 && lensSyncRes.restoredCount > 0) {
            lensSyncNote = ` · تم استرجاع ${lensSyncRes.restoredCount} عدسة إلى المخزن`;
          } else if (
            lensSyncRes.missingOrders.length > 0 &&
            (isNew || stageJustBecameReady || orderLensInputsChanged)
          ) {
            lensSyncNote = ' · مقاس العدسة غير متوفر بالمخزن (أُضيف لقائمة النواقص)';
          }
        }
      } catch (err) {
        lensSyncNote =
          err instanceof Error
            ? ` · تعذر تحديث مخزن العدسات: ${err.message}`
            : ' · تعذر تحديث مخزن العدسات';
      }
    }

    setFormOpen(false);
    setEditingCustomer(null);
    setPreselectedProfile(null);
    setPreselectedVariantForNewCustomer(null);

    if (shouldCompleteNow) {
      showToast(`تم إتمام فاتورة ${record.name} وخصم المخزون بنجاح${lensSyncNote}`);
      return;
    }

    if (isNew) {
      if (store.settings.autoWhatsApp) {
        prepareWhatsAppDispatch(record, { autoDownloadImage: true, copyImage: true });
        navigate('orders');
        showToast(
          `تم حفظ العميل وتنزيل صورة الوصل وتجهيزها للإرسال مع رابط المتابعة${lensSyncNote}`
        );
      } else {
        const trackingUrl = resolveCustomerTrackingUrl({
          origin: window.location.origin,
          pathname: window.location.pathname,
          customer: record,
          publicBaseUrl: store.settings.publicBaseUrl,
          trackingPortalUrl: store.settings.trackingPortalUrl,
        });
        void generateReceiptImageAsset({
          customer: record,
          shopName: store.settings.shopName || 'Mido Optics',
          trackingUrl,
          rollWidth: getPreferredRollWidth(),
        })
          .then((asset) => {
            triggerImageDownload(asset.file, asset.filename);
            void copyReceiptImageToClipboard(asset.blob);
          })
          .catch(() => {});
        setOrderModalCustomerId(record.id);
        showToast(`تم حفظ العميل وتنزيل صورة الفاتورة (PNG) على جهازك${lensSyncNote}`);
      }
    } else {
      showToast(`تم حفظ التعديلات بنجاح${lensSyncNote}`);
    }
  };

  const handleAdvanceStage = async (customerId: string, nextStage: number) => {
    const previous = store.customers.find((c) => c.id === customerId);
    const updated = store.updateOrderStage(customerId, nextStage);
    if (!updated) return;
    const prevStage = previous ? normalizeCustomerStageValue(previous.status) : 0;
    const nextNormStage = normalizeCustomerStageValue(updated.status);
    const isMovingBack = previous ? nextNormStage < prevStage : false;
    const stageJustBecameReady =
      prevStage < ORDER_READY_STAGE && nextNormStage === ORDER_READY_STAGE;
    const hasExistingLensLedger = hasActiveDeductedLenses(
      lensBridge.ledgerByCustomerId[updated.id]
    );

    if (nextNormStage === ORDER_READY_STAGE) {
      const dispatch = prepareWhatsAppDispatch(updated, {
        readyPickup: true,
        copyImage: true,
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(dispatch.message).catch(() => {});
      }

      let lensSyncNote = '';
      if (
        shouldSyncOrderLensDeductions({
          status: updated.status,
          delivered: updated.delivered,
          stageJustBecameReady,
          hasExistingLensLedger,
        })
      ) {
        try {
          const selectedEyeMode = await requestLensEyeMode(updated, {
            requirePreferredSheetMatch: true,
            shouldAsk: stageJustBecameReady || !hasExistingLensLedger,
          });
          if (!selectedEyeMode) {
            lensSyncNote = ' · تم تخطي خصم العدسات من الاستوك';
          } else {
            const lensSyncRes = await lensBridge.syncOrderLensDeductions(updated, {
              strictStockCheck: false,
              requirePreferredSheetMatch: true,
              eyeMode: selectedEyeMode,
            });
            if (lensSyncRes.deductedCount > 0) {
              lensSyncNote = formatLensDeductionNote(
                lensSyncRes.deductedCount,
                selectedEyeMode,
                lensSyncRes.missingOrders.length
              );
            } else if (lensSyncRes.missingOrders.length > 0) {
              lensSyncNote = ' · مقاس العدسة غير متوفر بالاستوك (أُضيف لقائمة النواقص)';
            }
          }
        } catch (err) {
          lensSyncNote =
            err instanceof Error
              ? ` · تعذر خصم العدسات: ${err.message}`
              : ' · تعذر خصم العدسات من الاستوك';
        }
      }

      showToast(
        `النظارة جاهزة للاستلام — تم تجهيز إشعار واتساب التلقائي للعميل${lensSyncNote}`
      );
      return;
    }

    const activeDeductedNote =
      isMovingBack && hasActiveDeductedLenses(lensBridge.ledgerByCustomerId[updated.id])
        ? ' · يمكنك تأكيد إرجاع العدسات للاستوك من زر الإرجاع'
        : '';

    if (store.settings.autoWhatsApp) {
      prepareWhatsAppDispatch(updated, { copyImage: true });
      showToast(
        (isMovingBack
          ? 'تم الرجوع للمرحلة السابقة وتحديث رسالة المتابعة'
          : 'تم تحديث الحالة وتجهيز رسالة واتساب') + activeDeductedNote
      );
    } else {
      showToast(
        (isMovingBack ? 'تم الرجوع للمرحلة السابقة' : 'تم تحديث حالة النظارة') +
          activeDeductedNote
      );
    }
  };

  const executeInventoryDeductionForCustomer = useCallback(
    async (
      target: CustomerRecord,
      options?: { branchId?: string }
    ): Promise<{
      ok: boolean;
      frameDeductedCount: number;
      lensDeductedCount: number;
      message: string;
    }> => {
      const existingLink = saleLinksByCustomerId.get(target.id);
      const resolvedBranchId =
        options?.branchId || existingLink?.branchId || inventoryStore.effectiveBranchId;

      const validation = validateInvoiceStockForCompletion({
        customer: target,
        variants: inventoryStore.variants,
        branchStock: inventoryStore.branchStock,
        branchId: resolvedBranchId,
        branches: inventoryStore.branches,
        existingSaleLink: existingLink,
        lensInventory: null,
        previousLensLedger: null,
        ownerId: store.user?.uid,
        skipLenses: true,
      });

      if (!validation.ok) {
        return {
          ok: false,
          frameDeductedCount: 0,
          lensDeductedCount: 0,
          message: validation.errors[0] || 'رصيد المخزون غير كافٍ لإتمام الخصم',
        };
      }

      let frameDeductedCount = 0;

      if (
        validation.frameCheck.lines.length > 0 &&
        !validation.frameCheck.alreadyDeducted
      ) {
        if (!existingLink || existingLink.state === 'cancelled') {
          await inventoryStore.reconcileSaleForCustomer(
            target.id,
            validation.frameCheck.lines,
            resolvedBranchId
          );
        }
        const frameRes = await inventoryStore.deductSaleForCustomer(target.id);
        if (frameRes.status === 'shortfall') {
          return {
            ok: false,
            frameDeductedCount: 0,
            lensDeductedCount: 0,
            message: frameRes.message || 'رصيد الشمبر غير كافٍ لإتمام الخصم',
          };
        }
        if (frameRes.status === 'deducted') {
          frameDeductedCount = validation.frameCheck.lines.reduce(
            (sum, l) => sum + Math.max(1, Math.trunc(l.qty || 1)),
            0
          );
        }
      }

      return {
        ok: true,
        frameDeductedCount,
        lensDeductedCount: 0,
        message:
          frameDeductedCount > 0
            ? `تم خصم النظارة (${frameDeductedCount}) للعميل ${target.name} بنجاح`
            : `تم التحقق من فاتورة ${target.name} (مخصومة مسبقاً بدون تكرار)`,
      };
    },
    [
      inventoryStore,
      saleLinksByCustomerId,
      store.user?.uid,
    ]
  );

  const handleMarkDelivered = async (customerId: string): Promise<boolean> => {
    if (deliveringIdsRef.current.has(customerId)) return false;
    const target = store.customers.find((c) => c.id === customerId);
    if (!target) return false;
    if (target.delivered) {
      showToast('تم تسليم هذه الفاتورة مسبقاً');
      return true;
    }

    deliveringIdsRef.current.add(customerId);
    setDeliveringCustomerIds((prev) =>
      prev.includes(customerId) ? prev : [...prev, customerId]
    );

    try {
      const deductionRes = await executeInventoryDeductionForCustomer(target);
      if (!deductionRes.ok) {
        showToast(deductionRes.message);
        return false;
      }

      const updated = store.markCustomerDelivered(customerId);
      if (!updated) return false;

      const prevStage = normalizeCustomerStageValue(target.status);
      const hadActiveLensLedger = hasActiveDeductedLenses(
        lensBridge.ledgerByCustomerId[updated.id]
      );
      const hadPendingMissingOrder = lensBridge.missingOrders.some(
        (o) => o.customerId === updated.id && o.status === 'pending'
      );
      let lensDeductedCount = 0;
      let lensSyncNote = '';
      if (
        shouldSyncOrderLensDeductions({
          status: updated.status,
          delivered: updated.delivered,
          stageJustBecameReady:
            prevStage < ORDER_READY_STAGE || hadPendingMissingOrder,
          hasExistingLensLedger: hadActiveLensLedger,
        })
      ) {
        try {
          const selectedEyeMode = await requestLensEyeMode(updated, {
            requirePreferredSheetMatch: true,
            shouldAsk:
              prevStage < ORDER_READY_STAGE || hadPendingMissingOrder || !hadActiveLensLedger,
          });
          if (!selectedEyeMode) {
            lensSyncNote = ' · تم تخطي خصم العدسات من الاستوك';
          } else {
            const lensSyncRes = await lensBridge.syncOrderLensDeductions(updated, {
              strictStockCheck: false,
              requirePreferredSheetMatch: true,
              eyeMode: selectedEyeMode,
            });
            if (lensSyncRes.netDeltasCount > 0 && lensSyncRes.deductedCount > 0) {
              lensDeductedCount = lensSyncRes.deductedCount;
              lensSyncNote = formatLensDeductionNote(
                lensSyncRes.deductedCount,
                selectedEyeMode,
                lensSyncRes.missingOrders.length
              );
            } else if (lensSyncRes.missingOrders.length > 0) {
              lensSyncNote = ' · مقاس العدسة غير متوفر بالاستوك (أُضيف لقائمة النواقص)';
            }
          }
        } catch (err) {
          lensSyncNote =
            err instanceof Error
              ? ` · تعذر خصم العدسات: ${err.message}`
              : ' · تعذر خصم العدسات من الاستوك';
        }
      }

      if (pendingDispatch?.customer.id === customerId) {
        setPendingDispatch(null);
      }
      const trackingUrl = resolveCustomerTrackingUrl({
        origin: window.location.origin,
        pathname: window.location.pathname,
        customer: updated,
        publicBaseUrl: store.settings.publicBaseUrl,
        trackingPortalUrl: store.settings.trackingPortalUrl,
      });
      const feedbackDispatch = buildFeedbackWhatsAppDispatch({
        customer: updated,
        trackingUrl,
        template: store.settings.feedbackWaTemplate,
        shopName: store.settings.shopName,
      });
      setPendingFeedbackDispatch({
        customer: updated,
        trackingUrl,
        message: feedbackDispatch.message,
        waUrl: feedbackDispatch.waUrl,
        smsUrl: feedbackDispatch.smsUrl,
      });

      const deductedInfo =
        deductionRes.frameDeductedCount > 0 || lensDeductedCount > 0
          ? ` — ${deductionRes.frameDeductedCount > 0 ? deductionRes.message : ''}`
          : '';
      showToast(
        `تم استلام نظارة ${updated.name} وتجهيز رسالة التقييم${deductedInfo}${lensSyncNote}`
      );
      return true;
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر إتمام تسليم النظارة وخصم المخزون'
      );
      return false;
    } finally {
      deliveringIdsRef.current.delete(customerId);
      setDeliveringCustomerIds((prev) => prev.filter((id) => id !== customerId));
    }
  };

  const handleConfirmHistoricalDeduction = useCallback(
    async (customerId: string): Promise<{ ok: boolean; message: string }> => {
      const target = store.customers.find((c) => c.id === customerId);
      if (!target) {
        return { ok: false, message: 'الفاتورة غير موجودة' };
      }
      return executeInventoryDeductionForCustomer(target);
    },
    [store.customers, executeInventoryDeductionForCustomer]
  );

  const handleCancelSale = (customerId: string) => {
    const target = store.customers.find((c) => c.id === customerId);
    void inventoryStore
      .cancelSaleForCustomer(customerId, 'إلغاء فاتورة البيع')
      .then((res) => {
        if (res.status === 'restored') {
          showToast('تم إلغاء فاتورة البيع واسترجاع الشمبر للمخزون');
        } else if (res.status === 'cancelled_pending') {
          showToast('تم إلغاء ربط الفاتورة بالمخزون');
        } else if (res.status === 'already_cancelled') {
          showToast('هذه الفاتورة ملغاة مسبقاً');
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'تعذر إلغاء البيع'));
    void lensBridge
      .restoreOrderLensDeductions(customerId, target?.name || '', 'إلغاء فاتورة البيع')
      .then((res) => {
        if (res.restoredCount > 0) {
          showToast(`تم استرجاع ${res.restoredCount} عدسة إلى مخزن العدسات`);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'تعذر استرجاع العدسات للمخزون'));
  };

  const clearDeletedCustomerUiRefs = (customerId: string) => {
    if (pendingDispatch?.customer.id === customerId) {
      setPendingDispatch(null);
    }
    if (pendingFeedbackDispatch?.customer.id === customerId) {
      setPendingFeedbackDispatch(null);
    }
    if (orderModalCustomerId === customerId) {
      setOrderModalCustomerId(null);
    }
  };

  const handleDeleteCustomer = async (customerId: string) => {
    const target = store.customers.find((c) => c.id === customerId);
    let restoredLensesCount = 0;
    try {
      const res = await lensBridge.restoreOrderLensDeductions(
        customerId,
        target?.name || '',
        'حذف العميل وإرجاع العدسات للاستوك تلقائياً'
      );
      restoredLensesCount = res.restoredCount;
    } catch (err) {
      showToast(
        err instanceof Error
          ? `تعذر إرجاع العدسات للاستوك: ${err.message}`
          : 'تعذر إرجاع العدسات للاستوك'
      );
    }
    store.deleteCustomer(customerId);
    clearDeletedCustomerUiRefs(customerId);
    if (restoredLensesCount > 0) {
      showToast(
        `تم حذف العميل وإرجاع ${restoredLensesCount} عدسة إلى الاستوك تلقائياً`
      );
    } else {
      showToast('تم حذف العميل');
    }
  };

  const handleConfirmReturnLensesToStock = async (customerId: string) => {
    const target = store.customers.find((c) => c.id === customerId);
    try {
      const res = await lensBridge.restoreOrderLensDeductions(
        customerId,
        target?.name || '',
        'تأكيد إرجاع العدسات إلى الاستوك'
      );
      if (res.restoredCount > 0) {
        showToast(`تم إرجاع ${res.restoredCount} عدسة إلى الاستوك بنجاح`);
      } else {
        showToast('لا توجد عدسات مخصومة لهذا العميل لإرجاعها');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? `تعذر إرجاع العدسات للاستوك: ${err.message}`
          : 'تعذر إرجاع العدسات للاستوك'
      );
    }
  };

  const handleCancelSaleAndDeleteCustomer = (customerId: string) => {
    const target = store.customers.find((c) => c.id === customerId);
    void inventoryStore
      .cancelSaleForCustomer(customerId, 'إلغاء فاتورة البيع وحذف السجل')
      .then(async () => {
        await lensBridge.restoreOrderLensDeductions(
          customerId,
          target?.name || '',
          'إلغاء فاتورة البيع وحذف السجل'
        );
        store.deleteCustomer(customerId);
        clearDeletedCustomerUiRefs(customerId);
        showToast('تم إلغاء البيع واسترجاع المخزون وحذف سجل العميل');
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'تعذر الإلغاء'));
  };

  const handleRestoreOrder = (customerId: string) => {
    const updated = store.restoreCustomerOrder(customerId);
    if (!updated) return;
    void inventoryStore
      .cancelSaleForCustomer(customerId, 'استرجاع الطلب للطلبات النشطة')
      .catch(() => {});
    void lensBridge
      .restoreOrderLensDeductions(
        customerId,
        updated.name,
        'استرجاع الطلب للطلبات النشطة'
      )
      .then((res) => {
        if (res.restoredCount > 0) {
          showToast(`تم استرجاع ${res.restoredCount} عدسة إلى مخزن العدسات`);
        }
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'تعذر استرجاع العدسات للمخزون'));
    if (pendingFeedbackDispatch?.customer.id === customerId) {
      setPendingFeedbackDispatch(null);
    }
    showToast(`تم استرجاع طلب ${updated.name} إلى الطلبات النشطة`);
  };

  // Repair Handlers
  const handleOpenAddRepair = () => {
    setEditingRepair(null);
    setRepairFormOpen(true);
  };

  const handleOpenEditRepair = (repair: RepairRecord) => {
    setEditingRepair(repair);
    setRepairFormOpen(true);
  };

  const handleSaveRepair = (input: RepairInput) => {
    const { record, isNew } = store.saveRepair(input);
    setRepairFormOpen(false);
    setEditingRepair(null);

    if (isNew) {
      if (store.settings.autoWhatsApp) {
        prepareRepairWhatsAppDispatch(record, { autoDownloadImage: true, copyImage: true });
        navigate('repair-orders');
        showToast('تم تسجيل التصليح وتنزيل صورة الوصل وتجهيزها للإرسال مع رابط المتابعة');
      } else {
        const trackingUrl = buildRepairTrackingUrl(
          window.location.origin,
          window.location.pathname,
          record.tok,
          store.settings.publicBaseUrl
        );
        void generateReceiptImageAsset({
          repair: record,
          shopName: store.settings.shopName || 'Mido Optics',
          trackingUrl,
          rollWidth: getPreferredRollWidth(),
        })
          .then((asset) => {
            triggerImageDownload(asset.file, asset.filename);
            void copyReceiptImageToClipboard(asset.blob);
          })
          .catch(() => {});
        showToast('تم تسجيل التصليح وتنزيل صورة الوصل (PNG) على جهازك');
      }
    } else {
      showToast('تم تحديث بيانات التصليح بنجاح');
    }
  };

  const handleAdvanceRepairStage = (repairId: string, nextStage: number) => {
    const previous = store.repairs.find((r) => r.id === repairId);
    const updated = store.updateRepairStage(repairId, nextStage);
    if (!updated) return;
    const isMovingBack = previous ? updated.status < previous.status : false;

    if (updated.status === 4) {
      const dispatch = prepareRepairWhatsAppDispatch(updated, {
        readyPickup: true,
        copyImage: true,
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(dispatch.message).catch(() => {});
      }
      showToast('التصليح جاهز للاستلام — تم تجهيز إشعار واتساب التلقائي للعميل');
      return;
    }

    if (store.settings.autoWhatsApp) {
      prepareRepairWhatsAppDispatch(updated, { copyImage: true });
      showToast(
        isMovingBack
          ? 'تم الرجوع للمرحلة السابقة وتحديث رسالة متابعة التصليح'
          : 'تم تحديث مرحلة التصليح وتجهيز رسالة واتساب'
      );
    } else {
      showToast(isMovingBack ? 'تم الرجوع للمرحلة السابقة' : 'تم تحديث حالة التصليح');
    }
  };

  const handleMarkRepairDelivered = (repairId: string) => {
    const updated = store.markRepairDelivered(repairId);
    if (!updated) return;
    if (pendingRepairDispatch?.repair.id === repairId) {
      setPendingRepairDispatch(null);
    }
    showToast(`تم تسليم تصليح ${updated.name} وتسوية الحساب إلى خالص في الإحصائيات`);
  };

  const handleRestoreRepair = (repairId: string) => {
    const updated = store.restoreRepairOrder(repairId);
    if (!updated) return;
    showToast(`تم استرجاع تصليح ${updated.name} إلى المتابعة النشطة`);
  };

  const handleOpenRepairFollowUp = (repair: RepairRecord) => {
    prepareRepairWhatsAppDispatch(repair);
    navigate('repair-orders');
  };

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
      showToast('تم ربط الحساب بنجاح، جاري المزامنة...');
    } catch (err) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      const summary = formatFirebaseAuthError(err, hostname);
      setAuthError(summary);
      showToast(summary.title);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOutUser();
    showToast('تم تسجيل الخروج');
  };

  const handleToggleLanguage = useCallback(() => {
    const nextLang = uiLanguage === 'en' ? 'ar' : 'en';
    void store.updateSettings({ uiLanguage: nextLang });
    showToast(
      nextLang === 'en'
        ? 'Interface switched to English'
        : 'تم تحويل الواجهة إلى اللغة العربية'
    );
  }, [uiLanguage, store, showToast]);

  // Unified customizable keyboard shortcut dispatcher covering the entire app
  useEffect(() => {
    if (routeState.isPublicTrack) return;

    const onGlobalShortcut = (e: KeyboardEvent) => {
      const anyModalOpen =
        hasOpenDialogOverlay() ||
        formOpen ||
        repairFormOpen ||
        Boolean(orderModalCustomerId) ||
        Boolean(invoiceCustomerId) ||
        Boolean(invoiceRepairId) ||
        profileModalState.open ||
        quickSearchOpen ||
        qrDeliverOpen ||
        shortcutsGuideOpen ||
        Boolean(shareCardInput);

      const matched = matchShortcutEvent(e, shortcutPrefs, { isModalOpen: anyModalOpen });
      if (!matched) return;

      const id = matched.id;
      const notify = () => {
        if (shortcutPrefs.showToastOnTrigger) {
          showToast(uiLanguage === 'en' ? matched.labelEn : matched.labelAr);
        }
      };

      if (id === 'action.closeActive') {
        if (shortcutsGuideOpen) {
          e.preventDefault();
          setShortcutsGuideOpen(false);
        }
        return;
      }

      if (id === 'action.shortcutsGuide') {
        e.preventDefault();
        setShortcutsGuideOpen((v) => !v);
        return;
      }

      if (id === 'action.jumpShortcutsSettings') {
        e.preventDefault();
        setShortcutsGuideOpen(false);
        navigate('settings');
        window.setTimeout(() => {
          document
            .getElementById('keyboard-shortcuts-settings')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
        notify();
        return;
      }

      if (id.startsWith('nav.')) {
        e.preventDefault();
        const page = id.slice('nav.'.length) as NavPage;
        navigate(page);
        notify();
        return;
      }

      if (id === 'action.quickSearch') {
        e.preventDefault();
        if (store.settings.quickSearchEnabled !== false) {
          setQuickSearchOpen(true);
          notify();
        }
        return;
      }

      if (id === 'action.qrDeliver') {
        e.preventDefault();
        if (store.settings.qrQuickDeliverEnabled !== false) {
          setQrDeliverOpen(true);
          notify();
        }
        return;
      }

      if (id === 'action.addCustomer') {
        e.preventDefault();
        setEditingCustomer(null);
        setPreselectedProfile(null);
        setPreselectedVariantForNewCustomer(null);
        setFormOpen(true);
        notify();
        return;
      }

      if (id === 'action.addRepair') {
        e.preventDefault();
        setEditingRepair(null);
        setRepairFormOpen(true);
        notify();
        return;
      }

      if (id === 'action.addPriceItem') {
        e.preventDefault();
        navigate('prices');
        window.setTimeout(() => {
          window.dispatchEvent(new Event('mido:add-price-item'));
        }, 120);
        notify();
        return;
      }

      if (id === 'action.toggleAssistant') {
        e.preventDefault();
        window.dispatchEvent(new Event('mido:toggle-assistant'));
        return;
      }

      if (id === 'action.openFamilies') {
        e.preventDefault();
        setProfileModalState({
          open: true,
          profileId: store.customerProfiles[0]?.id || null,
          tab: 'family',
        });
        notify();
        return;
      }

      if (id === 'action.focusSearch') {
        e.preventDefault();
        focusPrimarySearchInput();
        return;
      }

      if (id === 'action.toggleMenu') {
        e.preventDefault();
        window.dispatchEvent(new Event('mido:toggle-more-menu'));
        return;
      }

      if (id === 'system.toggleTheme') {
        e.preventDefault();
        onToggleTheme();
        notify();
        return;
      }

      if (id === 'system.toggleLang') {
        e.preventDefault();
        handleToggleLanguage();
        return;
      }

      if (id === 'system.syncNow') {
        e.preventDefault();
        void store.manualSync();
        notify();
        return;
      }

      if (id === 'system.print') {
        e.preventDefault();
        window.print();
        return;
      }

      if (id === 'system.openStandaloneInv') {
        e.preventDefault();
        window.location.href = '/inventory';
        return;
      }

      if (id === 'system.scrollTop') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (id === 'system.scrollBottom') {
        e.preventDefault();
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
        return;
      }

      if (id.startsWith('inv.')) {
        e.preventDefault();
        if (routeState.page !== 'inventory') {
          navigate('inventory');
          dispatchShortcutAction(id, { queueIfUnmounted: true });
        } else {
          dispatchShortcutAction(id);
        }
        notify();
        return;
      }

      if (id.startsWith('lens.')) {
        e.preventDefault();
        if (routeState.page !== 'lens-inventory') {
          navigate('lens-inventory');
          dispatchShortcutAction(id, { queueIfUnmounted: true });
        } else {
          dispatchShortcutAction(id);
        }
        notify();
      }
    };

    window.addEventListener('keydown', onGlobalShortcut);
    return () => window.removeEventListener('keydown', onGlobalShortcut);
  }, [
    routeState.isPublicTrack,
    shortcutPrefs,
    formOpen,
    repairFormOpen,
    orderModalCustomerId,
    invoiceCustomerId,
    invoiceRepairId,
    profileModalState.open,
    quickSearchOpen,
    qrDeliverOpen,
    shortcutsGuideOpen,
    shareCardInput,
    routeState.page,
    store,
    uiLanguage,
    navigate,
    onToggleTheme,
    handleToggleLanguage,
    showToast,
  ]);

  // Admin Preview of Customer/Repair Tracking Route (#track-<tok> / #rtrack-<tok>)
  if (routeState.isPublicTrack) {
    const matchedFeedback = routeState.trackToken
      ? store.orderFeedbacks.find((fb) => fb.tok === routeState.trackToken) ?? null
      : null;
    return (
      <CustomerTrackView
        token={routeState.trackToken || ''}
        mode={routeState.page === 'rtrack' ? 'repair' : 'customer'}
        localCustomers={store.customers}
        localRepairs={store.repairs}
        localFeedback={matchedFeedback}
        allowAdminBack={true}
        onSubmitFeedback={store.submitCustomerFeedback}
        onBack={() => navigate(previousPageRef.current)}
      />
    );
  }

  const orderModalCustomer = orderModalCustomerId
    ? store.customers.find((c) => c.id === orderModalCustomerId) ?? null
    : null;
  const invoiceCustomer = invoiceCustomerId
    ? store.customers.find((c) => c.id === invoiceCustomerId) ?? null
    : null;
  const invoiceRepair = invoiceRepairId
    ? store.repairs.find((r) => r.id === invoiceRepairId) ?? null
    : null;

  return (
    <div
      dir={uiLanguage === 'en' ? 'ltr' : 'rtl'}
      className="app-print-root min-h-screen flex flex-col bg-[#f3f9fd] dark:bg-[#0d1722] text-[#1d2733] dark:text-[#eef3f8] pb-20 md:pb-8"
    >
      <div className="app-shell-print-hide flex-1 flex flex-col">
        <Header
          activePage={routeState.page}
          onNavigate={navigate}
          onAddCustomer={handleOpenAdd}
          onAddRepair={handleOpenAddRepair}
          onOpenQuickSearch={
            store.settings.quickSearchEnabled !== false
              ? () => setQuickSearchOpen(true)
              : undefined
          }
          onOpenQrDeliver={
            store.settings.qrQuickDeliverEnabled !== false
              ? () => setQrDeliverOpen(true)
              : undefined
          }
          onOpenShortcutsGuide={() => setShortcutsGuideOpen(true)}
          lang={uiLanguage}
          onToggleLang={handleToggleLanguage}
          shopName={store.settings.shopName}
          syncIssuesCount={store.syncErrorLogs.length + store.pendingCount}
          inventoryLowStockCount={inventoryStore.lowStockAlerts.length}
        />

        <div ref={setOrdersTopSlot} className="empty:hidden w-full max-w-7xl mx-auto px-4 sm:px-6 pt-3" />

        <main
          className={`flex-1 w-full ${
            routeState.page === 'lens-inventory'
              ? 'max-w-[1440px] px-2 sm:px-4'
              : 'max-w-7xl px-4 sm:px-6'
          } mx-auto pb-5 sm:pb-6 ${
            routeState.page === 'orders' ? 'pt-2 sm:pt-3' : 'pt-5 sm:pt-6'
          }`}
        >
          {pendingDispatch?.isReadyNotification &&
            routeState.page !== 'orders' &&
            !orderModalCustomer && (
              <div
                role="region"
                aria-label="إشعار واتساب جاهز للعميل"
                className="mb-4 rounded-2xl border border-emerald-400 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/45 p-4 space-y-3 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 flex-wrap">
                      <span>
                        النظارة جاهزة للاستلام — إشعار واتساب للعميل: {pendingDispatch.customer.name}
                      </span>
                      {pendingDispatch.customer.phone && (
                        <span
                          dir="ltr"
                          className="font-mono-num text-xs bg-white/80 dark:bg-slate-900/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800"
                        >
                          {pendingDispatch.customer.phone}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 whitespace-pre-line leading-relaxed">
                      {pendingDispatch.message}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDispatch(null)}
                    aria-label="إغلاق إشعار العميل"
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
                  >
                    إغلاق ✕
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pendingDispatch.receiptImageFile && pendingDispatch.receiptImageBlob && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!pendingDispatch.receiptImageFile || !pendingDispatch.receiptImageBlob) return;
                        void shareReceiptImageWithLink({
                          file: pendingDispatch.receiptImageFile,
                          blob: pendingDispatch.receiptImageBlob,
                          filename: pendingDispatch.receiptFilename || 'receipt.png',
                          title: `وصل ${pendingDispatch.customer.name}`,
                          message: pendingDispatch.message,
                        }).then((res) => {
                          if (res === 'shared-file') {
                            showToast('تم إرسال صورة الوصل مع رابط المتابعة');
                          } else if (res === 'copied-and-downloaded') {
                            showToast('تم تنزيل ونسخ صورة الوصل — الصقها في واتساب مع الرابط');
                          }
                        });
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>إرسال الصورة + الرابط</span>
                    </button>
                  )}
                  <a
                    href={pendingDispatch.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (!pendingDispatch.receiptImageBlob) return;
                      void copyReceiptImageToClipboard(pendingDispatch.receiptImageBlob).then((ok) => {
                        if (ok) showToast('تم نسخ صورة الوصل — الصقها في واتساب مع الرابط');
                      });
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>إرسال إشعار واتساب للعميل</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceRepairId(null);
                      setInvoiceCustomerId(pendingDispatch.customer.id);
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-[#c9a24b]" />
                    <span>طباعة كاشير</span>
                  </button>
                  {pendingDispatch.smsUrl && (
                    <a
                      href={pendingDispatch.smsUrl}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>إرسال SMS</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(pendingDispatch.message).catch(() => {});
                      showToast('تم نسخ رسالة الجاهزية');
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>نسخ الرسالة</span>
                  </button>
                </div>
              </div>
            )}

          {pendingFeedbackDispatch && (
            <div
              role="region"
              aria-label="إرسال رسالة تقييم الخدمة والنظارة للعميل"
              className="mb-4 rounded-2xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1a2936] p-4 space-y-3 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs sm:text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5 flex-wrap">
                    <Star className="w-4 h-4 fill-[#c9a24b] text-[#c9a24b]" />
                    <span>
                      رسالة تقييم الخدمة والنظارة جاهزة للعميل: {pendingFeedbackDispatch.customer.name}
                    </span>
                    {pendingFeedbackDispatch.customer.phone && (
                      <span
                        dir="ltr"
                        className="font-mono-num text-xs bg-white/80 dark:bg-slate-900/60 px-2 py-0.5 rounded-lg border border-[#e3cc92] dark:border-[#6e5621]"
                      >
                        {pendingFeedbackDispatch.customer.phone}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 whitespace-pre-line leading-relaxed">
                    {pendingFeedbackDispatch.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingFeedbackDispatch(null)}
                  aria-label="إغلاق إشعار التقييم"
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
                >
                  إغلاق ✕
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={pendingFeedbackDispatch.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>إرسال تقييم واتساب للعميل</span>
                </a>
                {pendingFeedbackDispatch.smsUrl && (
                  <a
                    href={pendingFeedbackDispatch.smsUrl}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>إرسال SMS</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(pendingFeedbackDispatch.message)
                      .catch(() => {});
                    showToast('تم نسخ رسالة التقييم والرابط');
                  }}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-4 h-4" />
                  <span>نسخ الرسالة</span>
                </button>
                <a
                  href={`#track-${pendingFeedbackDispatch.customer.tok}`}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>معاينة رابط التقييم</span>
                </a>
              </div>
            </div>
          )}

          {pendingRepairDispatch?.isReadyNotification &&
            routeState.page !== 'repair-orders' && (
              <div
                role="region"
                aria-label="إشعار واتساب جاهز لتصليح العميل"
                className="mb-4 rounded-2xl border border-emerald-400 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/45 p-4 space-y-3 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 flex-wrap">
                      <span>
                        التصليح جاهز للاستلام — إشعار واتساب للعميل:{' '}
                        {pendingRepairDispatch.repair.name}
                      </span>
                      {pendingRepairDispatch.repair.phone && (
                        <span
                          dir="ltr"
                          className="font-mono-num text-xs bg-white/80 dark:bg-slate-900/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800"
                        >
                          {pendingRepairDispatch.repair.phone}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 whitespace-pre-line leading-relaxed">
                      {pendingRepairDispatch.message}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingRepairDispatch(null)}
                    aria-label="إغلاق إشعار التصليح"
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
                  >
                    إغلاق ✕
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pendingRepairDispatch.receiptImageFile && pendingRepairDispatch.receiptImageBlob && (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          !pendingRepairDispatch.receiptImageFile ||
                          !pendingRepairDispatch.receiptImageBlob
                        )
                          return;
                        void shareReceiptImageWithLink({
                          file: pendingRepairDispatch.receiptImageFile,
                          blob: pendingRepairDispatch.receiptImageBlob,
                          filename:
                            pendingRepairDispatch.receiptFilename || 'repair-receipt.png',
                          title: `إيصال تصليح ${pendingRepairDispatch.repair.name}`,
                          message: pendingRepairDispatch.message,
                        }).then((res) => {
                          if (res === 'shared-file') {
                            showToast('تم إرسال صورة الوصل مع رابط المتابعة');
                          } else if (res === 'copied-and-downloaded') {
                            showToast('تم تنزيل ونسخ صورة الوصل — الصقها في واتساب مع الرابط');
                          }
                        });
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>إرسال الصورة + الرابط</span>
                    </button>
                  )}
                  <a
                    href={pendingRepairDispatch.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (!pendingRepairDispatch.receiptImageBlob) return;
                      void copyReceiptImageToClipboard(
                        pendingRepairDispatch.receiptImageBlob
                      ).then((ok) => {
                        if (ok) showToast('تم نسخ صورة الوصل — الصقها في واتساب مع الرابط');
                      });
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>إرسال إشعار واتساب للعميل</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceCustomerId(null);
                      setInvoiceRepairId(pendingRepairDispatch.repair.id);
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-[#c9a24b]" />
                    <span>طباعة كاشير</span>
                  </button>
                  {pendingRepairDispatch.smsUrl && (
                    <a
                      href={pendingRepairDispatch.smsUrl}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>إرسال SMS</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(pendingRepairDispatch.message)
                        .catch(() => {});
                      showToast('تم نسخ رسالة جاهزية التصليح');
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>نسخ الرسالة</span>
                  </button>
                </div>
              </div>
            )}

          {routeState.page === 'customers' && (
            <CustomersPage
              customers={store.customers}
              customerProfiles={store.customerProfiles}
              families={store.families}
              saleLinksByCustomerId={saleLinksByCustomerId}
              lensLedgers={lensBridge.ledgerByCustomerId}
              onAddCustomer={handleOpenAdd}
              onEditCustomer={handleOpenEdit}
              onDeleteCustomer={handleDeleteCustomer}
              onReturnLensesToStock={handleConfirmReturnLensesToStock}
              onCancelSaleAndDeleteCustomer={handleCancelSaleAndDeleteCustomer}
              onChangeStage={handleAdvanceStage}
              onOpenOrder={(c) => {
                if (store.settings.autoWhatsApp) {
                  prepareWhatsAppDispatch(c);
                  navigate('orders');
                } else {
                  setOrderModalCustomerId(c.id);
                }
              }}
              onOpenInvoice={(c) => {
                setInvoiceRepairId(null);
                setInvoiceCustomerId(c.id);
              }}
              onOpenCustomerProfile={(profileId, tab = 'info') =>
                setProfileModalState({ open: true, profileId, tab })
              }
              onOpenFamiliesHub={() =>
                setProfileModalState({
                  open: true,
                  profileId: store.customerProfiles[0]?.id || null,
                  tab: 'family',
                })
              }
              onImportCustomers={store.importCustomers}
              onCreateInventoryBackup={async () => inventoryStore.createBackup('manual')}
              onRestoreInventoryBackup={inventoryStore.restoreFromBackupPayload}
              onLoadSampleData={store.loadSampleData}
              onToast={showToast}
            />
          )}

          {routeState.page === 'inventory' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <InventorySection
                store={inventoryStore}
                customers={store.customers}
                lensInventory={lensBridge.inventory}
                lensLedgers={lensBridge.ledgerByCustomerId}
                lensMovements={lensBridge.lensMovements}
                shopName={store.settings.shopName}
                lang={uiLanguage}
                onShareProductCard={setShareCardInput}
                onConfirmHistoricalDeduction={handleConfirmHistoricalDeduction}
                onToast={showToast}
              />
            </Suspense>
          )}

          {routeState.page === 'lens-inventory' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <LensInventoryPage theme={theme} onToggleTheme={onToggleTheme} />
            </Suspense>
          )}

          {routeState.page === 'orders' && (
            <OrdersWhatsAppPage
              topSlot={routeState.page === 'orders' ? ordersTopSlot : null}
              customers={store.customers}
              settings={store.settings}
              isCloudSignedIn={Boolean(store.user && store.user.emailVerified)}
              pendingDispatch={pendingDispatch}
              lensInventory={lensBridge.inventory}
              lensLedgers={lensBridge.ledgerByCustomerId}
              onClearDispatch={() => setPendingDispatch(null)}
              onAdvanceStage={handleAdvanceStage}
              onMarkDelivered={handleMarkDelivered}
              onReturnLensesToStock={handleConfirmReturnLensesToStock}
              deliveringCustomerIds={deliveringCustomerIds}
              onOpenOrderModal={(c) => setOrderModalCustomerId(c.id)}
              onOpenInvoice={(c) => {
                setInvoiceRepairId(null);
                setInvoiceCustomerId(c.id);
              }}
              onToast={showToast}
            />
          )}

          {routeState.page === 'repairs' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <RepairsPage
                repairs={store.repairs}
                onAddRepair={handleOpenAddRepair}
                onEditRepair={handleOpenEditRepair}
                onDeleteRepair={store.deleteRepair}
                onChangeStage={handleAdvanceRepairStage}
                onOpenRepairFollowUp={handleOpenRepairFollowUp}
                onOpenInvoice={(r) => {
                  setInvoiceCustomerId(null);
                  setInvoiceRepairId(r.id);
                }}
                onLoadSampleRepairs={store.loadSampleRepairs}
                onToast={showToast}
              />
            </Suspense>
          )}

          {routeState.page === 'repair-orders' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <RepairOrdersWhatsAppPage
                repairs={store.repairs}
                settings={store.settings}
                isCloudSignedIn={Boolean(store.user && store.user.emailVerified)}
                pendingDispatch={pendingRepairDispatch}
                onClearDispatch={() => setPendingRepairDispatch(null)}
                onUpdateSettings={store.updateSettings}
                onAdvanceStage={handleAdvanceRepairStage}
                onMarkDelivered={handleMarkRepairDelivered}
                onRestoreRepair={handleRestoreRepair}
                onOpenInvoice={(r) => {
                  setInvoiceCustomerId(null);
                  setInvoiceRepairId(r.id);
                }}
                onToast={showToast}
              />
            </Suspense>
          )}

          {routeState.page === 'archive' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <ArchivePage
                customers={store.customers}
                settings={store.settings}
                orderFeedbacks={store.orderFeedbacks}
                onResolveAdjustment={(tok) => {
                  void store.resolveOrderFeedbackAdjustment(tok).then((res) => {
                    if (res) {
                      showToast(`تم تسجيل إتمام الضبط لطلب ${res.customerName}`);
                    }
                  });
                }}
                onRestoreOrder={handleRestoreOrder}
                onOpenOrderModal={(c) => setOrderModalCustomerId(c.id)}
                onOpenInvoice={(c) => {
                  setInvoiceRepairId(null);
                  setInvoiceCustomerId(c.id);
                }}
                onToast={showToast}
              />
            </Suspense>
          )}

          {routeState.page === 'prices' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <PriceListPage
                items={store.priceItems}
                shopName={store.settings.shopName}
                lang={uiLanguage}
                onShareProductCard={setShareCardInput}
                onSaveItem={store.savePriceItem}
                onDeleteItem={store.deletePriceItem}
                onLoadStarterPrices={store.loadStarterPriceItems}
                onToast={showToast}
              />
            </Suspense>
          )}

          {routeState.page === 'stats' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <StatsDashboardPage customers={store.customers} repairs={store.repairs} />
            </Suspense>
          )}

          {routeState.page === 'settings' && (
            <SettingsPage
              userId={store.user?.uid ?? null}
              settings={store.settings}
              lensBridge={lensBridge}
              trackingSyncStatus={store.trackingSyncStatus}
              customers={store.customers}
              customerProfiles={store.customerProfiles}
              repairs={store.repairs}
              variants={inventoryStore.activeVariants}
              priceItems={store.priceItems}
              onOpenQuickSearch={() => setQuickSearchOpen(true)}
              onOpenQrDeliver={() => setQrDeliverOpen(true)}
              onOpenShortcutsGuide={() => setShortcutsGuideOpen(true)}
              onOpenCustomerOrder={(c) => setOrderModalCustomerId(c.id)}
              onOpenProfile={(pid) =>
                setProfileModalState({ open: true, profileId: pid, tab: 'info' })
              }
              accountSync={{
                user: store.user,
                syncState: store.syncState,
                syncError: store.syncError,
                authError,
                pendingCount: store.pendingCount,
                errorLogsCount: store.syncErrorLogs.length,
                theme,
                onToggleTheme,
                onSignIn: handleSignIn,
                onSignOut: handleSignOut,
                onManualSync: store.manualSync,
                onOpenSyncStatus: () => navigate('sync-status'),
                onDismissAuthError: () => setAuthError(null),
              }}
              onUpdateSettings={store.updateSettings}
              onSyncTrackingOrders={store.syncAllTrackingOrders}
              onToast={showToast}
            />
          )}

          {routeState.page === 'sync-status' && (
            <Suspense
              fallback={
                <div className="p-8 text-center text-sm font-bold text-slate-500">
                  {t(uiLanguage, 'loadingPage')}
                </div>
              }
            >
              <SyncStatusPage
                firebaseProjectId={firebaseConfig.projectId}
                firestoreDatabaseId={firebaseConfig.firestoreDatabaseId}
                user={store.user}
                isOnline={store.isOnline}
                syncState={store.syncState}
                syncError={store.syncError}
                firestorePendingWrites={store.firestorePendingWrites}
                lastSuccessfulSyncAt={store.lastSuccessfulSyncAt}
                connectionCheck={store.connectionCheck}
                pendingSyncBreakdown={store.pendingSyncBreakdown}
                syncErrorLogs={store.syncErrorLogs}
                onManualSync={store.manualSync}
                onCheckConnection={store.checkCloudConnection}
                onClearErrorLogs={store.clearSyncErrorLogs}
                onRemovePendingOp={store.removePendingSyncOp}
                onSignIn={handleSignIn}
                onToast={showToast}
              />
            </Suspense>
          )}
        </main>

        <AssistantPanel
          userId={store.user?.uid ?? null}
          shopName={store.settings.shopName}
          customers={store.customers}
          repairs={store.repairs}
          priceItems={store.priceItems}
          variants={inventoryStore.activeVariants}
          models={inventoryStore.activeModels}
          branches={inventoryStore.activeBranches}
          categories={inventoryStore.activeCategories}
          movements={inventoryStore.movements}
          lowStockAlerts={inventoryStore.lowStockAlerts}
          orderFeedbacks={store.orderFeedbacks}
          lensInventory={lensBridge.inventory}
          missingLensOrders={lensBridge.missingOrders}
          settings={store.settings}
          theme={theme}
          onNavigate={navigate}
          onAddCustomer={() => handleOpenAdd()}
          onAddRepair={handleOpenAddRepair}
          onOpenQrDeliver={() => setQrDeliverOpen(true)}
          onOpenQuickSearch={() => setQuickSearchOpen(true)}
          onOpenShortcutsGuide={() => setShortcutsGuideOpen(true)}
          onToggleTheme={(mode) => {
            if (!mode || mode === 'toggle' || mode !== theme) {
              onToggleTheme();
            }
          }}
          onTriggerSync={async () => {
            await store.manualSync();
            showToast('تم تشغيل المزامنة الفورية');
          }}
          onSwitchBranch={(branchIdOrName) => {
            const needle = branchIdOrName.trim().toLowerCase();
            const match = inventoryStore.activeBranches.find(
              (b) =>
                b.id.toLowerCase() === needle ||
                b.code.toLowerCase() === needle ||
                b.name.toLowerCase().includes(needle) ||
                (b.nameAr || '').toLowerCase().includes(needle),
            );
            if (!match) return false;
            inventoryStore.setActiveBranchId(match.id);
            showToast(`تم التبديل إلى فرع: ${match.nameAr || match.name}`);
            return true;
          }}
          onOpenCustomerProfile={(profileIdOrCustomerId) => {
            const cust = store.customers.find(
              (c) =>
                c.id === profileIdOrCustomerId ||
                c.customerProfileId === profileIdOrCustomerId,
            );
            const targetPid = cust?.customerProfileId || profileIdOrCustomerId;
            if (targetPid) {
              setProfileModalState({ open: true, profileId: targetPid, tab: 'info' });
            }
          }}
          onUpdateCustomer={(customerId, payload) => {
            const target = store.customers.find((c) => c.id === customerId);
            if (!target) return null;
            const nextFramePrice = payload.framePrice ?? target.framePrice ?? 0;
            const nextLensPrice = payload.lensPrice ?? target.lensPrice ?? 0;
            const nextTotal =
              payload.total !== undefined
                ? payload.total
                : payload.framePrice !== undefined || payload.lensPrice !== undefined
                  ? nextFramePrice + nextLensPrice
                  : target.total;
            const nextPaid = payload.paid ?? target.paid;
            store.saveCustomer({
              id: target.id,
              name: payload.name || target.name,
              phone: payload.phone ?? target.phone,
              frame: payload.frame ?? target.frame,
              lens: payload.lens ?? target.lens,
              framePrice: nextFramePrice,
              lensPrice: nextLensPrice,
              total: nextTotal,
              paid: nextTotal > 0 ? Math.min(nextPaid, nextTotal) : nextPaid,
              photo: target.photo,
              r: payload.r ?? target.r,
              l: payload.l ?? target.l,
              readingR: target.readingR ?? null,
              readingL: target.readingL ?? null,
              glassesItems: target.glassesItems,
              customerProfileId: target.customerProfileId,
              familyId: target.familyId,
              familyRole: target.familyRole,
              add: payload.add ?? target.add,
              ipd: payload.ipd ?? target.ipd,
              birthday: payload.birthday ?? target.birthday,
              usageType: payload.usageType || target.usageType,
              trackingPin: target.trackingPin,
              pickupDate: payload.pickupDate ?? target.pickupDate,
            });
            playOkSound();
            showToast(`تم تعديل بيانات العميل "${payload.name || target.name}"`);
            return {
              id: target.id,
              label: `تعديل عميل: ${payload.name || target.name}`,
              kind: 'update',
            };
          }}
          onDeleteCustomer={async (customerId) => {
            const target = store.customers.find((c) => c.id === customerId);
            if (!target) return null;
            try {
              await lensBridge.restoreOrderLensDeductions(target.id, target.name, 'حذف عبر المساعد الذكي');
            } catch {
              // continue deleting even if lens restore is offline
            }
            store.deleteCustomer(target.id);
            playOkSound();
            showToast(`تم حذف طلب العميل "${target.name}"`);
            return { id: target.id, label: `تم حذف: ${target.name}`, kind: 'update' };
          }}
          onRestoreCustomer={(customerId) => {
            const target = store.customers.find((c) => c.id === customerId);
            if (!target) return null;
            store.restoreCustomerOrder(target.id);
            playOkSound();
            showToast(`تمت استعادة طلب العميل "${target.name}"`);
            return { id: target.id, label: `استعادة: ${target.name}`, kind: 'customer' };
          }}
          onUpdateCustomerPhone={(customerId, phone) => {
            const target = store.customers.find((c) => c.id === customerId);
            if (!target) return null;
            store.saveCustomer({
              id: target.id,
              name: target.name,
              phone,
              frame: target.frame,
              lens: target.lens,
              framePrice: target.framePrice,
              lensPrice: target.lensPrice,
              total: target.total,
              paid: target.paid,
              photo: target.photo,
              r: target.r,
              l: target.l,
              readingR: target.readingR ?? null,
              readingL: target.readingL ?? null,
              glassesItems: target.glassesItems,
              customerProfileId: target.customerProfileId,
              familyId: target.familyId,
              familyRole: target.familyRole,
              add: target.add,
              ipd: target.ipd,
              birthday: target.birthday,
              usageType: target.usageType,
              trackingPin: target.trackingPin,
              pickupDate: target.pickupDate,
            });
            if (target.customerProfileId) {
              store.updateCustomerProfileDetails(target.customerProfileId, { phone });
            }
            playOkSound();
            showToast(`تم تحديث رقم هاتف "${target.name}" بنجاح`);
            return {
              id: target.id,
              label: `هاتف ${target.name}: ${phone}`,
              kind: 'update',
            };
          }}
          onCreateInventoryProduct={async (payload: AssistantActionPayload) => {
            const name = (payload.name || payload.frame || '').trim();
            if (!name) return null;
            const fallbackCatId =
              inventoryStore.activeCategories[0]?.id || 'cat_fashion_metal';
            const sku = (
              payload.sku || `MIDO-${Date.now().toString(36).toUpperCase().slice(-5)}`
            ).trim();
            const res = await inventoryStore.createModelWithVariants({
              sku,
              name,
              brand: (payload.brand || '').trim(),
              categoryId: payload.categoryId || fallbackCatId,
              size: (payload.size || '').trim(),
              notes: (payload.notes || '').trim(),
              variants: [
                {
                  colorName: (payload.colorName || 'أساسي').trim(),
                  qty: Math.max(0, Math.trunc(Number(payload.qty ?? 1))),
                  price: Math.max(0, Number(payload.total ?? payload.framePrice ?? 0)),
                  lowStockThreshold: Math.max(
                    1,
                    Math.trunc(Number(payload.lowStockThreshold ?? 2)),
                  ),
                },
              ],
            });
            playOkSound();
            showToast(`تمت إضافة "${res.model.name}" للمخزون بنجاح`);
            return {
              id: res.variants[0]?.id || res.model.id,
              label: `مخزون: ${res.model.name}`,
              kind: 'inventory',
            };
          }}
          onUpdateInventoryProduct={async (action) => {
            const p = action.payload || {};
            const needle = (p.name || p.frame || '').trim().toLowerCase();
            const targetVariant = inventoryStore.activeVariants.find(
              (v) =>
                (p.variantId && v.id === p.variantId) ||
                (action.recordId && v.id === action.recordId) ||
                (needle && `${v.brand} ${v.modelName} ${v.sku} ${v.colorName}`.toLowerCase().includes(needle)),
            );
            const targetModel = inventoryStore.activeModels.find(
              (m) =>
                (p.modelId && m.id === p.modelId) ||
                (action.recordId && m.id === action.recordId) ||
                (targetVariant && m.id === targetVariant.modelId) ||
                (needle && `${m.brand} ${m.name} ${m.sku}`.toLowerCase().includes(needle)),
            );
            if (!targetVariant && !targetModel) {
              showToast('لم يتم العثور على المنتج في المخزون');
              return null;
            }
            if (targetModel && (p.name || p.brand || p.sku || p.size || p.categoryId || p.notes)) {
              await inventoryStore.updateModel({
                id: targetModel.id,
                sku: p.sku || targetModel.sku,
                name: p.name || targetModel.name,
                brand: p.brand ?? targetModel.brand,
                categoryId: p.categoryId || targetModel.categoryId,
                size: p.size ?? targetModel.size,
                notes: p.notes ?? targetModel.notes,
              });
            }
            if (
              targetVariant &&
              (p.colorName !== undefined || p.total !== undefined || p.lowStockThreshold !== undefined)
            ) {
              await inventoryStore.updateVariant({
                variantId: targetVariant.id,
                colorName: p.colorName || targetVariant.colorName,
                price: p.total ?? targetVariant.price,
                lowStockThreshold: p.lowStockThreshold ?? targetVariant.lowStockThreshold,
              });
            }
            playOkSound();
            const label = targetModel?.name || targetVariant?.modelName || 'منتج';
            showToast(`تم تعديل "${label}" في المخزون`);
            return { id: targetVariant?.id || targetModel?.id, label: `تعديل مخزون: ${label}`, kind: 'inventory' };
          }}
          onAdjustInventoryStock={async (action) => {
            const p = action.payload || {};
            const needle = (p.name || p.frame || '').trim().toLowerCase();
            const targetVariant = inventoryStore.activeVariants.find(
              (v) =>
                (p.variantId && v.id === p.variantId) ||
                (action.recordId && v.id === action.recordId) ||
                (needle && `${v.brand} ${v.modelName} ${v.sku} ${v.colorName}`.toLowerCase().includes(needle)),
            );
            if (!targetVariant) {
              showToast('لم يتم العثور على الصنف لتعديل كميته');
              return null;
            }
            const branchObj = p.branchId || p.branchName
              ? inventoryStore.activeBranches.find(
                  (b) =>
                    (p.branchId && b.id === p.branchId) ||
                    (p.branchName &&
                      (b.name.toLowerCase().includes(p.branchName.toLowerCase()) ||
                        (b.nameAr || '').toLowerCase().includes(p.branchName.toLowerCase()))),
                )
              : undefined;
            const operation: 'add' | 'deduct' | 'adjust' =
              p.delta !== undefined ? (p.delta >= 0 ? 'add' : 'deduct') : 'adjust';
            const quantity = p.delta !== undefined ? Math.abs(Math.trunc(p.delta)) : Math.max(0, Math.trunc(p.qty ?? 0));
            const mov = await inventoryStore.adjustStock({
              variantId: targetVariant.id,
              operation,
              quantity,
              reason: p.notes || 'تعديل عبر المساعد الذكي',
              branchId: branchObj?.id,
              branchName: branchObj?.nameAr || branchObj?.name,
            });
            playOkSound();
            showToast(`تم تحديث كمية "${targetVariant.modelName}" إلى ${mov.qtyAfter}`);
            return {
              id: targetVariant.id,
              label: `${targetVariant.modelName}: ${mov.qtyAfter} قطعة`,
              kind: 'inventory',
            };
          }}
          onDeleteInventoryProduct={async (action) => {
            const p = action.payload || {};
            const needle = (p.name || p.frame || '').trim().toLowerCase();
            if (p.deleteTarget === 'model' || p.modelId) {
              const targetModel = inventoryStore.activeModels.find(
                (m) =>
                  (p.modelId && m.id === p.modelId) ||
                  (action.recordId && m.id === action.recordId) ||
                  (needle && `${m.brand} ${m.name} ${m.sku}`.toLowerCase().includes(needle)),
              );
              if (!targetModel) {
                showToast('لم يتم العثور على الموديل للحذف');
                return null;
              }
              await inventoryStore.softDeleteModel(targetModel.id);
              playOkSound();
              showToast(`تم حذف الموديل "${targetModel.name}"`);
              return { id: targetModel.id, label: `حذف موديل: ${targetModel.name}`, kind: 'update' };
            }
            const targetVariant = inventoryStore.activeVariants.find(
              (v) =>
                (p.variantId && v.id === p.variantId) ||
                (action.recordId && v.id === action.recordId) ||
                (needle && `${v.brand} ${v.modelName} ${v.sku} ${v.colorName}`.toLowerCase().includes(needle)),
            );
            if (!targetVariant) {
              showToast('لم يتم العثور على الصنف للحذف');
              return null;
            }
            await inventoryStore.softDeleteVariant(targetVariant.id);
            playOkSound();
            showToast(`تم حذف "${targetVariant.modelName} (${targetVariant.colorName})"`);
            return { id: targetVariant.id, label: `حذف صنف: ${targetVariant.modelName}`, kind: 'update' };
          }}
          onAddBranch={async (payload) => {
            const name = (payload.branchName || payload.name || '').trim();
            if (!name) return null;
            const code = (
              payload.branchCode ||
              `BR-${Date.now().toString(36).toUpperCase().slice(-4)}`
            ).trim();
            const branch = await inventoryStore.addBranch({
              code,
              name,
              nameAr: name,
              phone: payload.phone,
              address: payload.address,
            });
            playOkSound();
            showToast(`تمت إضافة فرع "${branch.nameAr || branch.name}"`);
            return { id: branch.id, label: `فرع: ${branch.nameAr || branch.name}`, kind: 'inventory' };
          }}
          onDeleteBranch={async (action) => {
            const p = action.payload || {};
            const needle = (p.branchName || p.name || '').trim().toLowerCase();
            const branch = inventoryStore.activeBranches.find(
              (b) =>
                (p.branchId && b.id === p.branchId) ||
                (action.recordId && b.id === action.recordId) ||
                (needle &&
                  (b.name.toLowerCase().includes(needle) ||
                    (b.nameAr || '').toLowerCase().includes(needle))),
            );
            if (!branch) {
              showToast('لم يتم العثور على الفرع للحذف');
              return null;
            }
            await inventoryStore.softDeleteBranch(branch.id);
            playOkSound();
            showToast(`تم حذف فرع "${branch.nameAr || branch.name}"`);
            return { id: branch.id, label: `حذف فرع: ${branch.nameAr || branch.name}`, kind: 'update' };
          }}
          onAddCategory={async (payload) => {
            const name = (payload.categoryName || payload.name || '').trim();
            if (!name) return null;
            const cat = await inventoryStore.addCategory(name, name);
            playOkSound();
            showToast(`تمت إضافة التصنيف "${cat.nameAr || cat.name}"`);
            return { id: cat.id, label: `تصنيف: ${cat.nameAr || cat.name}`, kind: 'inventory' };
          }}
          onAdjustLensStock={async (payload) => {
            const res = await lensBridge.adjustLensCellStock({
              sheetId: payload.sheetId,
              sheetName: payload.sheetName,
              sph: payload.sph || '0.00',
              cyl: payload.cyl || '0.00',
              delta: payload.delta,
              qty: payload.qty,
              reason: payload.notes,
            });
            playOkSound();
            showToast(`تم تعديل ${res.sheetName} (${res.cellKey}) إلى ${res.qtyAfter}`);
            return {
              id: res.cellKey,
              label: `${res.sheetName} (${res.cellKey}): ${res.qtyAfter}`,
              kind: 'inventory',
            };
          }}
          onCreateCustomer={(payload: AssistantActionPayload) => {
            const name = (payload.name || '').trim();
            if (!name) return null;
            const framePrice = payload.framePrice ?? 0;
            const lensPrice = payload.lensPrice ?? 0;
            const total =
              payload.total !== undefined && payload.total > 0
                ? payload.total
                : framePrice + lensPrice;
            const rawPaid = payload.paid ?? 0;
            const paid = total > 0 ? Math.min(rawPaid, total) : rawPaid;
            const { record } = store.saveCustomer({
              id: generateCustomerId(),
              name,
              phone: payload.phone || '',
              frame: payload.frame || '',
              lens: payload.lens || '',
              framePrice,
              lensPrice,
              total,
              paid,
              photo: '',
              r: payload.r || ['', '', ''],
              l: payload.l || ['', '', ''],
              add: payload.add || '',
              ipd: payload.ipd || '',
              usageType: payload.usageType || '',
              pickupDate: payload.pickupDate || '',
            });
            playOkSound();
            showToast(`تمت إضافة العميل "${record.name}" بنجاح`);
            return { id: record.id, label: `عميل: ${record.name}`, kind: 'customer' };
          }}
          onCreateRepair={(payload: AssistantActionPayload) => {
            const name = (payload.name || '').trim();
            if (!name) return null;
            const cost = payload.total ?? 0;
            const rawPaid = payload.paid ?? 0;
            const paid = cost > 0 ? Math.min(rawPaid, cost) : rawPaid;
            const { record } = store.saveRepair({
              name,
              phone: payload.phone || '',
              glassesType: payload.glassesType || payload.frame || '',
              weldingType: payload.weldingType || '',
              representativeName: payload.representativeName || '',
              cost,
              paid,
              notes: payload.notes || '',
              pickupDate: payload.pickupDate || '',
            });
            playOkSound();
            showToast(`تم تسجيل تصليح "${record.name}" بنجاح`);
            return { id: record.id, label: `تصليح: ${record.name}`, kind: 'repair' };
          }}
          onUpdateRepair={(repairId, payload) => {
            const target = store.repairs.find((r) => r.id === repairId);
            if (!target) return null;
            const nextCost = payload.total ?? target.cost;
            const nextPaid = payload.paid ?? target.paid;
            store.saveRepair({
              id: target.id,
              name: payload.name || target.name,
              phone: payload.phone ?? target.phone,
              glassesType: payload.glassesType ?? payload.frame ?? target.glassesType,
              weldingType: payload.weldingType ?? target.weldingType,
              representativeName: payload.representativeName ?? target.representativeName,
              cost: nextCost,
              paid: nextCost > 0 ? Math.min(nextPaid, nextCost) : nextPaid,
              notes: payload.notes ?? target.notes,
              pickupDate: payload.pickupDate ?? target.pickupDate,
            });
            playOkSound();
            showToast(`تم تعديل تصليح "${payload.name || target.name}"`);
            return { id: target.id, label: `تعديل تصليح: ${payload.name || target.name}`, kind: 'update' };
          }}
          onDeleteRepair={(repairId) => {
            const target = store.repairs.find((r) => r.id === repairId);
            if (!target) return null;
            store.deleteRepair(target.id);
            playOkSound();
            showToast(`تم حذف تصليح "${target.name}"`);
            return { id: target.id, label: `حذف تصليح: ${target.name}`, kind: 'update' };
          }}
          onRestoreRepair={(repairId) => {
            const target = store.repairs.find((r) => r.id === repairId);
            if (!target) return null;
            store.restoreRepairOrder(target.id);
            playOkSound();
            showToast(`تمت استعادة تصليح "${target.name}"`);
            return { id: target.id, label: `استعادة تصليح: ${target.name}`, kind: 'repair' };
          }}
          onAddPriceItem={(payload: AssistantActionPayload) => {
            const name = (payload.name || '').trim();
            if (!name) return null;
            const price = payload.total ?? payload.framePrice ?? payload.lensPrice ?? 0;
            const { item } = store.savePriceItem({
              name,
              category: payload.category || 'frame',
              price,
              notes: payload.notes || '',
            });
            playOkSound();
            showToast(`تمت إضافة "${item.name}" إلى قائمة الأسعار`);
            return { id: item.id, label: `سعر: ${item.name}`, kind: 'price' };
          }}
          onUpdatePriceItem={(priceId, payload) => {
            const target = store.priceItems.find((p) => p.id === priceId);
            if (!target) return null;
            const nextPrice = payload.total ?? payload.framePrice ?? payload.lensPrice ?? target.price;
            const { item } = store.savePriceItem({
              id: target.id,
              name: payload.name || target.name,
              category: payload.category || target.category,
              price: nextPrice,
              notes: payload.notes ?? target.notes,
              photo: target.photo,
            });
            playOkSound();
            showToast(`تم تعديل سعر "${item.name}" إلى ${item.price} ج.م`);
            return { id: item.id, label: `تعديل سعر: ${item.name}`, kind: 'price' };
          }}
          onDeletePriceItem={(priceId) => {
            const target = store.priceItems.find((p) => p.id === priceId);
            if (!target) return null;
            store.deletePriceItem(target.id);
            playOkSound();
            showToast(`تم حذف "${target.name}" من قائمة الأسعار`);
            return { id: target.id, label: `حذف سعر: ${target.name}`, kind: 'update' };
          }}
          onUpdateSettings={async (payload) => {
            const patch: Parameters<typeof store.updateSettings>[0] = {};
            if (payload.shopName) patch.shopName = payload.shopName;
            if (payload.publicBaseUrl) patch.publicBaseUrl = payload.publicBaseUrl;
            if (typeof payload.autoWhatsApp === 'boolean') patch.autoWhatsApp = payload.autoWhatsApp;
            if (payload.uiLanguage) patch.uiLanguage = payload.uiLanguage;
            if (Object.keys(patch).length === 0) {
              showToast('لا توجد إعدادات قابلة للتعديل في هذا الطلب');
              return null;
            }
            await store.updateSettings(patch);
            playOkSound();
            showToast('تم تحديث إعدادات البرنامج بنجاح');
            return { id: 'settings', label: 'تم تحديث الإعدادات', kind: 'update' };
          }}
          onOpenOrder={(customerId) => setOrderModalCustomerId(customerId)}
          onOpenInvoice={({ customerId, repairId }) => {
            setInvoiceCustomerId(customerId ?? null);
            setInvoiceRepairId(repairId ?? null);
          }}
          onOpenCustomerWhatsApp={({ customer, repair }) => {
            if (customer) {
              prepareWhatsAppDispatch(customer);
              navigate('orders');
              showToast(`تم فتح صفحة واتساب للعميل "${customer.name}"`);
            } else if (repair) {
              prepareRepairWhatsAppDispatch(repair);
              navigate('repair-orders');
              showToast(`تم فتح صفحة واتساب التصليح للعميل "${repair.name}"`);
            }
          }}
          onAdvanceStage={(customerId, nextStage) => {
            handleAdvanceStage(customerId, nextStage);
            playOkSound();
          }}
          onDeliverCustomer={async (customerId) => {
            const ok = await handleMarkDelivered(customerId);
            if (ok) playOkSound();
            return ok;
          }}
          onAdvanceRepairStage={(repairId, nextStage) => {
            handleAdvanceRepairStage(repairId, nextStage);
            playOkSound();
          }}
          onDeliverRepair={(repairId) => {
            handleMarkRepairDelivered(repairId);
            playOkSound();
          }}
          onToast={showToast}
        />

        <CustomerFormModal
          isOpen={formOpen}
          editingCustomer={editingCustomer}
          customerProfiles={store.customerProfiles}
          families={store.families}
          allCustomers={store.customers}
          repairs={store.repairs}
          settings={store.settings}
          preselectedProfile={preselectedProfile}
          lensInventory={lensBridge.inventory}
          priceItems={store.priceItems}
          inventoryVariants={inventoryStore.activeVariants}
          branches={inventoryStore.activeBranches}
          branchStock={inventoryStore.branchStock}
          defaultBranchId={inventoryStore.effectiveBranchId}
          inventoryImages={inventoryStore.imageMap}
          existingSaleLink={
            editingCustomer ? saleLinksByCustomerId.get(editingCustomer.id) : undefined
          }
          initialInventoryVariant={preselectedVariantForNewCustomer}
          triggerEl={customerModalTrigger}
          onOpenPriceList={() => {
            setFormOpen(false);
            setEditingCustomer(null);
            setPreselectedProfile(null);
            setPreselectedVariantForNewCustomer(null);
            navigate('prices');
          }}
          onOpenProfileModal={(profileId) => {
            setFormOpen(false);
            setEditingCustomer(null);
            setPreselectedProfile(null);
            setProfileModalState({ open: true, profileId, tab: 'family' });
          }}
          onClose={() => {
            setFormOpen(false);
            setEditingCustomer(null);
            setPreselectedProfile(null);
            setPreselectedVariantForNewCustomer(null);
          }}
          onSave={handleSaveCustomer}
          onToast={showToast}
        />

        <CustomerProfileModal
          isOpen={profileModalState.open}
          initialProfileId={profileModalState.profileId}
          initialTab={profileModalState.tab}
          profiles={store.customerProfiles}
          families={store.families}
          customers={store.customers}
          settings={store.settings}
          lang={uiLanguage}
          onClose={() => setProfileModalState((prev) => ({ ...prev, open: false }))}
          onSelectProfileId={(pid) =>
            setProfileModalState((prev) => ({ ...prev, profileId: pid }))
          }
          onUpdateProfileDetails={store.updateCustomerProfileDetails}
          onCreateFamilyGroup={store.createFamilyGroup}
          onLinkExistingToFamily={store.linkExistingCustomerToFamily}
          onAddNewFamilyMember={store.addNewFamilyMember}
          onSetFamilyPrimary={store.setFamilyPrimaryCustomer}
          onUpdateMemberRole={store.updateFamilyMemberRole}
          onUnlinkMember={store.unlinkCustomerFromFamily}
          onCreateInvoiceForProfile={(prof) => {
            setCustomerModalTrigger(
              typeof document !== 'undefined'
                ? (document.activeElement as HTMLElement | null)
                : null
            );
            setProfileModalState((prev) => ({ ...prev, open: false }));
            setEditingCustomer(null);
            setPreselectedVariantForNewCustomer(null);
            setPreselectedProfile(prof);
            setFormOpen(true);
          }}
          onOpenInvoice={(c) => {
            setProfileModalState((prev) => ({ ...prev, open: false }));
            setInvoiceRepairId(null);
            setInvoiceCustomerId(c.id);
          }}
          onOpenOrder={(c) => {
            setProfileModalState((prev) => ({ ...prev, open: false }));
            setOrderModalCustomerId(c.id);
          }}
          onEditCustomerInvoice={(c) => {
            setProfileModalState((prev) => ({ ...prev, open: false }));
            handleOpenEdit(c);
          }}
          onToast={showToast}
        />

        <RepairFormModal
          isOpen={repairFormOpen}
          editingRepair={editingRepair}
          lang={uiLanguage}
          phoneValidationEnabled={store.settings.phoneValidationEnabled !== false}
          customers={store.customers}
          repairs={store.repairs}
          profiles={store.customerProfiles}
          onClose={() => {
            setRepairFormOpen(false);
            setEditingRepair(null);
          }}
          onSave={handleSaveRepair}
          onToast={showToast}
        />

        <OrderDetailModal
          customer={orderModalCustomer}
          settings={store.settings}
          lensInventory={lensBridge.inventory}
          lensLedger={
            orderModalCustomer
              ? lensBridge.ledgerByCustomerId[orderModalCustomer.id] ?? null
              : null
          }
          lensMissingOrders={
            orderModalCustomer
              ? lensBridge.missingOrders.filter((o) => o.customerId === orderModalCustomer.id)
              : []
          }
          families={store.families}
          saleLink={
            orderModalCustomer ? saleLinksByCustomerId.get(orderModalCustomer.id) : undefined
          }
          onClose={() => setOrderModalCustomerId(null)}
          onReturnLensesToStock={handleConfirmReturnLensesToStock}
          onSetStage={handleAdvanceStage}
          onMarkDelivered={handleMarkDelivered}
          isDelivering={
            orderModalCustomer
              ? deliveringCustomerIds.includes(orderModalCustomer.id)
              : false
          }
          onRestoreOrder={handleRestoreOrder}
          onCancelSale={handleCancelSale}
          onEditCustomer={(c) => {
            setOrderModalCustomerId(null);
            handleOpenEdit(c);
          }}
          onOpenInvoice={(c) => {
            setInvoiceRepairId(null);
            setInvoiceCustomerId(c.id);
          }}
          onOpenProfile={(c) => {
            setOrderModalCustomerId(null);
            setProfileModalState({
              open: true,
              profileId: resolveInvoiceProfileId(c),
              tab: 'family',
            });
          }}
          onToast={showToast}
        />
      </div>

      <Suspense fallback={null}>
        {quickSearchOpen && (
          <GlobalQuickSearchModal
            isOpen={quickSearchOpen}
            lang={uiLanguage}
            customers={store.customers}
            repairs={store.repairs}
            variants={inventoryStore.activeVariants}
            onClose={() => setQuickSearchOpen(false)}
            onOpenCustomerOrder={(c) => setOrderModalCustomerId(c.id)}
            onOpenCustomerInvoice={(c) => {
              setInvoiceRepairId(null);
              setInvoiceCustomerId(c.id);
            }}
            onMarkCustomerDelivered={handleMarkDelivered}
            onOpenRepairInvoice={(r) => {
              setInvoiceCustomerId(null);
              setInvoiceRepairId(r.id);
            }}
            onOpenRepairsPage={() => navigate('repairs')}
            onOpenInventoryWithQuery={() => navigate('inventory')}
            onCreateOrderForVariant={(variant) => {
              setEditingCustomer(null);
              setPreselectedProfile(null);
              setPreselectedVariantForNewCustomer(variant);
              setFormOpen(true);
            }}
            onShareVariantCard={(variant) => {
              const parentModel = inventoryStore.models.find((m) => m.id === variant.modelId);
              const imgId = variant.imageId || parentModel?.imageId;
              const firstImg = imgId ? inventoryStore.imageMap.get(imgId) || '' : '';
              setShareCardInput({
                title:
                  [variant.brand, variant.modelName || variant.colorName]
                    .filter(Boolean)
                    .join(' — ') || variant.sku,
                brand: variant.brand || '',
                colorOrCategory: variant.colorName || '',
                price: variant.price || 0,
                skuOrBarcode: variant.barcode || variant.sku,
                imageUrl: firstImg,
                shopName: store.settings.shopName || 'Mido Optics',
                lang: uiLanguage,
              });
            }}
            onToast={showToast}
          />
        )}

        {qrDeliverOpen && (
          <QuickQrDeliverModal
            isOpen={qrDeliverOpen}
            lang={uiLanguage}
            customers={store.customers}
            repairs={store.repairs}
            onClose={() => setQrDeliverOpen(false)}
            onDeliverCustomer={handleMarkDelivered}
            onDeliverRepair={handleMarkRepairDelivered}
            onOpenCustomerOrder={(c) => setOrderModalCustomerId(c.id)}
            onOpenCustomerInvoice={(c) => {
              setInvoiceRepairId(null);
              setInvoiceCustomerId(c.id);
            }}
            onOpenRepairInvoice={(r) => {
              setInvoiceCustomerId(null);
              setInvoiceRepairId(r.id);
            }}
            onToast={showToast}
          />
        )}

        {shareCardInput && (
          <ProductShareCardModal
            input={shareCardInput}
            lang={uiLanguage}
            onClose={() => setShareCardInput(null)}
            onToast={showToast}
          />
        )}
      </Suspense>

      <InvoiceModal
        customer={invoiceCustomer}
        repair={invoiceRepair}
        settings={store.settings}
        onClose={() => {
          setInvoiceCustomerId(null);
          setInvoiceRepairId(null);
        }}
        onToast={showToast}
      />

      <ShortcutsCheatSheetModal
        isOpen={shortcutsGuideOpen}
        uiLanguage={uiLanguage}
        onClose={() => setShortcutsGuideOpen(false)}
        onOpenSettings={() => {
          navigate('settings');
          window.setTimeout(() => {
            document
              .getElementById('keyboard-shortcuts-settings')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 120);
        }}
      />

      <LensEyeDeductionModal
        isOpen={Boolean(lensEyePrompt)}
        customerName={lensEyePrompt?.customerName || ''}
        summary={lensEyePrompt?.summary || null}
        lang={uiLanguage}
        onSelect={(mode) => settleLensEyePrompt(mode)}
        onCancel={() => settleLensEyePrompt(null)}
      />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="print:hidden fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-semibold shadow-lg text-center leading-snug"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export function OperationsApp() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [route, setRoute] = useState(() =>
    parseOperationsRoute(typeof window !== 'undefined' ? window.location.hash : '')
  );
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [gateBusy, setGateBusy] = useState(false);
  const [confirmGateSignOut, setConfirmGateSignOut] = useState(false);
  const [gateAuthError, setGateAuthError] = useState<AuthErrorSummary | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('mido_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseOperationsRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleGateSignIn = async () => {
    setGateBusy(true);
    setGateAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
      setGateAuthError(formatFirebaseAuthError(err, hostname));
    } finally {
      setGateBusy(false);
    }
  };

  const handleGateSignOut = async () => {
    setGateBusy(true);
    setGateAuthError(null);
    try {
      await signOutUser();
      setConfirmGateSignOut(false);
    } finally {
      setGateBusy(false);
    }
  };

  const adminStatus = useAuthorizedAdminStatus(authUser);
  const isAuthorizedAdmin = adminStatus.allowed;
  const authCheckPending = !authReady || adminStatus.checking;

  // Strict Public Customer/Repair Tracking Isolation:
  // If not signed in as an authorized shop admin, NEVER mount MidoOpticsApp, admin stores, or admin navigation.
  if (route.isPublicTrack) {
    if (!authCheckPending && isAuthorizedAdmin) {
      return <MidoOpticsApp theme={theme} onToggleTheme={toggleTheme} />;
    }
    return (
      <CustomerTrackView
        token={route.trackToken || ''}
        mode={route.page === 'rtrack' ? 'repair' : 'customer'}
        allowAdminBack={false}
      />
    );
  }

  // Admin routes (#customers, #inventory, #orders, #settings, etc.) require verified shop admin login
  if (authCheckPending) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3f9fd] dark:bg-[#0d1722] text-[#1d2733] dark:text-[#eef3f8]">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-6 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#e8cf8b] to-[#a8832f] text-white grid place-items-center mx-auto">
            <Glasses className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold">Mido Optics</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جاري التحقق من صلاحية الدخول...
          </p>
        </div>
      </div>
    );
  }

  const isDevLocalAutostart =
    import.meta.env.DEV &&
    !authUser &&
    typeof window !== 'undefined' &&
    isEditorPreviewHost(window.location.hostname) &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  if (isAuthorizedAdmin || isDevLocalAutostart) {
    return <MidoOpticsApp theme={theme} onToggleTheme={toggleTheme} />;
  }

  const isWrongOrUnverifiedAccount = Boolean(authUser);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3f9fd] dark:bg-[#0d1722] text-[#1d2733] dark:text-[#eef3f8]">
      <main className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-6 sm:p-7 shadow-sm space-y-5 text-center">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold tracking-wide text-[#a8832f] dark:text-[#e8cf8b]">
            Mido Optics · الإدارة
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
            className="min-h-[38px] w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] grid place-items-center cursor-pointer hover:border-[#c9a24b]"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-[#e8cf8b]" />
            ) : (
              <Moon className="w-4 h-4 text-[#8f6c1e]" />
            )}
          </button>
        </div>

        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white grid place-items-center mx-auto shadow-sm">
          {isWrongOrUnverifiedAccount ? (
            <ShieldAlert className="w-7 h-7" />
          ) : (
            <Lock className="w-7 h-7" />
          )}
        </div>

        <div className="space-y-2">
          <h1 className="text-lg sm:text-xl font-extrabold">
            {isWrongOrUnverifiedAccount
              ? 'غير مصرح لهذا الحساب بالوصول للوحة إدارة ميدو أوبتكس'
              : 'تسجيل دخول إدارة المحل'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isWrongOrUnverifiedAccount ? (
              authUser && !authUser.emailVerified ? (
                'بريد الحساب الحالي غير مُفعّل. يرجى تسجيل الدخول بحساب Google المعتمد لإدارة المحل.'
              ) : (
                <>
                  الحساب{' '}
                  <span dir="ltr" className="font-mono-num font-bold">
                    {authUser?.email || 'الحالي'}
                  </span>{' '}
                  لا يملك صلاحية الوصول إلى بيانات المحل أو المخزون.
                </>
              )
            ) : (
              'هذا القسم مخصص لإدارة محل ميدو أوبتكس فقط. يرجى تسجيل الدخول بحساب الإدارة المعتمد للمتابعة.'
            )}
          </p>
        </div>

        {gateAuthError && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 p-3.5 text-right text-xs text-rose-900 dark:text-rose-200 space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold">{gateAuthError.title}</p>
                <p className="opacity-90 break-words">{gateAuthError.details}</p>
              </div>
            </div>
            {gateAuthError.isUnauthorizedDomain && (
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-bold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح إعدادات Firebase</span>
                </a>
                {gateAuthError.hostname && (
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(gateAuthError.hostname).catch(() => {})}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ النطاق</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          {isWrongOrUnverifiedAccount ? (
            <>
              <button
                type="button"
                disabled={gateBusy}
                onClick={() => void handleGateSignIn()}
                className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                <span>{gateBusy ? 'جاري التحويل...' : 'تبديل الحساب والدخول بحساب الإدارة'}</span>
              </button>
              {!confirmGateSignOut ? (
                <button
                  type="button"
                  disabled={gateBusy}
                  onClick={() => setConfirmGateSignOut(true)}
                  className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <LogOut className="w-4 h-4" />
                  <span>تسجيل الخروج</span>
                </button>
              ) : (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 p-3 space-y-2">
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    هل تريد تأكيد تسجيل الخروج من هذا الحساب؟
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={gateBusy}
                      onClick={() => void handleGateSignOut()}
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{gateBusy ? 'جاري تسجيل الخروج...' : 'تأكيد تسجيل الخروج'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={gateBusy}
                      onClick={() => setConfirmGateSignOut(false)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              disabled={gateBusy}
              onClick={() => void handleGateSignIn()}
              className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>{gateBusy ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول بحساب Google المعتمد'}</span>
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
