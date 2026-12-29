import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  authenticatedOperationsFetch,
  clearFirestoreQuotaExceeded,
  db,
  FIRESTORE_QUOTA_CLEARED_EVENT,
  handleFirestoreError,
  handleFirestoreWriteError,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  isFirestoreUnavailableError,
  markFirestoreQuotaExceeded,
  OperationType,
  testConnection,
} from '../lib/firebase';
import {
  deleteStorefrontCatalogItem,
  fetchPublicStorefrontCatalog,
  fetchStorefrontOrdersOnce,
  onStorefrontAuthChanged,
  signInStorefrontAdmin,
  signOutStorefrontAdmin,
  subscribeStorefrontOrders,
  updateStorefrontOrderStatus,
  upsertStorefrontCatalogItem,
} from '../lib/storefrontFirebase';
import {
  CustomerProfile,
  CustomerRecord,
  DEFAULT_BIRTHDAY_WA_TEMPLATE,
  DEFAULT_FEEDBACK_WA_TEMPLATE,
  DEFAULT_READY_WA_TEMPLATE,
  DEFAULT_REFERRAL_WA_TEMPLATE,
  DEFAULT_RENEWAL_WA_TEMPLATE,
  DEFAULT_WA_TEMPLATE,
  DEFAULT_WINBACK_WA_TEMPLATE,
  FamilyGroup,
  FamilyRelationship,
  FirestoreConnectionCheck,
  InvoiceGlassesItem,
  LEGACY_DEFAULT_READY_WA_TEMPLATE,
  LEGACY_DEFAULT_WA_TEMPLATE,
  PREVIOUS_CODE_PIN_READY_WA_TEMPLATE,
  PREVIOUS_CODE_PIN_WA_TEMPLATE,
  PREVIOUS_DIRECT_READY_WA_TEMPLATE,
  PREVIOUS_DIRECT_WA_TEMPLATE,
  PREVIOUS_PORTAL_READY_WA_TEMPLATE,
  PREVIOUS_PORTAL_WA_TEMPLATE,
  OrderFeedbackInput,
  OrderFeedbackRecord,
  PendingCustomerProfileSyncOp,
  PendingFamilySyncOp,
  PendingPriceSyncOp,
  PendingRepairSyncOp,
  PendingSyncOp,
  PendingSyncSummaryItem,
  PendingWebOrderSyncOp,
  PendingWebProductSyncOp,
  PriceItem,
  PriceItemCategory,
  RepairRecord,
  ShopSettings,
  SyncCollectionKey,
  SyncErrorLogEntry,
  SyncState,
  UsageType,
  WebOrder,
  WebOrderStatus,
  WebProduct,
  WebProductCategory,
} from '../types/optics';
import {
  advanceHist,
  applyCustomerDeliverySettlement,
  applyRepairDeliverySettlement,
  buildStorefrontSlug,
  clampNumber,
  classifyFirestoreSyncError,
  DEFAULT_STOREFRONT_WEBSITE_URL,
  generateCustomerId,
  generatePriceItemId,
  generateRepairId,
  generateToken,
  generateWebProductId,
  mapWebOrderToCustomerInput,
  mapWebProductToStorefrontLens,
  mapWebProductToStorefrontProduct,
  normalizeCustomerFamilyRole,
  normalizeCustomerRecord,
  normalizeCustomerStageValue,
  normalizeGlassesItems,
  normalizeOrderFeedbackRecord,
  normalizePriceCategory,
  normalizePriceItem,
  normalizeRepairRecord,
  normalizeUsageType,
  normalizeWebOrder,
  normalizeWebOrderStatus,
  normalizeWebProduct,
  normalizeWebProductCategory,
  SAMPLE_CUSTOMERS,
  SAMPLE_REPAIRS,
  sanitizeAddPower,
  sanitizeBirthday,
  sanitizeEyeTuple,
  sanitizeFeedbackRating,
  sanitizeFramePhoto,
  sanitizeId,
  sanitizeIpd,
  sanitizeOptionalEyeTuple,
  sanitizePickupDate,
  sanitizeProductColors,
  sanitizeToken,
  sanitizeWebsiteUrl,
  STARTER_PRICE_ITEMS,
} from '../utils/optics';
import { deriveCustomerReferralCode } from '../utils/shopFeatures';
import {
  createFamilyGroupState,
  deriveCustomerProfilesView,
  generateCustomerProfileId,
  linkCustomerToFamilyState,
  normalizeCustomerProfile,
  normalizeFamilyGroup,
  normalizeFamilyRelationship,
  sanitizeProfileDefaultRx,
  setFamilyPrimaryCustomerState,
  unlinkCustomerFromFamilyState,
} from '../utils/family';
import {
  buildTrackingSyncPayload,
  DEFAULT_SUGGESTED_TRACKING_PORTAL_URL,
  deriveTrackingCode,
  generateTrackingPin,
  hashPinSha256Salted,
  isValidPinHashFormat,
  resolveEffectiveTrackingPortalUrl,
  sanitizeLinktreeUrl,
  sanitizeTrackingPin,
  sanitizeTrackingPortalUrl,
} from '../utils/trackingSync';
import {
  customerSyncRecordsMatch,
  deleteOwnedEntitySafely,
  InFlightUpsertEntry,
  isFirestorePermissionDeniedError,
  mergeSnapshotWithPendingAndInFlight,
  prepareImportedCustomerForOwner,
  probeOwnedDocExistence,
  reconcileRekeyedEntityList,
  recoverCustomerWriteAfterPermissionDenied,
  rekeyCustomerForOwner,
  releaseConfirmedInFlightEntries,
  repairSyncRecordsMatch,
  resolvePublicTrackOwnership,
  shouldDropForeignMigrationOp,
  shouldFetchSecondaryFromServer,
  shouldRunEmptyServerMigration,
  shouldSkipInFlightDuringFlush,
  shouldSkipSupersededCommit,
} from '../utils/firestoreWriteGuard';
import { useOnlineStatus } from './useOnlineStatus';

export interface TrackingSyncStatus {
  state: 'idle' | 'syncing' | 'ok' | 'partial' | 'error';
  message: string;
  syncedCount?: number;
  lastSyncedAt?: number;
  remoteOk?: boolean;
}

const STORAGE_CUSTOMERS_KEY = 'mido_customers_v2';
const LEGACY_CUSTOMERS_KEY = 'mido_customers';
const STORAGE_PENDING_KEY = 'mido_pending_ops_v1';
const STORAGE_CUSTOMER_PROFILES_KEY = 'mido_customer_profiles_v1';
const STORAGE_PENDING_CUSTOMER_PROFILES_KEY = 'mido_pending_customer_profile_ops_v1';
const STORAGE_FAMILIES_KEY = 'mido_families_v1';
const STORAGE_PENDING_FAMILIES_KEY = 'mido_pending_family_ops_v1';
const STORAGE_PRICES_KEY = 'mido_prices_v1';
const STORAGE_PENDING_PRICES_KEY = 'mido_pending_price_ops_v1';
const STORAGE_REPAIRS_KEY = 'mido_repairs_v1';
const STORAGE_PENDING_REPAIRS_KEY = 'mido_pending_repair_ops_v1';
const STORAGE_WEB_PRODUCTS_KEY = 'mido_web_products_v1';
const STORAGE_PENDING_WEB_PRODUCTS_KEY = 'mido_pending_web_product_ops_v1';
const STORAGE_WEB_ORDERS_KEY = 'mido_web_orders_v1';
const STORAGE_PENDING_WEB_ORDERS_KEY = 'mido_pending_web_order_ops_v1';
const STORAGE_ORDER_FEEDBACKS_KEY = 'mido_order_feedbacks_v1';
const STORAGE_SETTINGS_KEY = 'mido_settings_v1';
const STORAGE_SYNC_ERROR_LOGS_KEY = 'mido_sync_error_logs_v1';
const STORAGE_LAST_SYNC_AT_KEY = 'mido_last_sync_at_v1';

function readSyncErrorLogs(): SyncErrorLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_SYNC_ERROR_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
  } catch {
    return [];
  }
}

function writeSyncErrorLogs(logs: SyncErrorLogEntry[]): void {
  try {
    localStorage.setItem(STORAGE_SYNC_ERROR_LOGS_KEY, JSON.stringify(logs.slice(0, 50)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLastSyncAt(): number | null {
  try {
    const raw = localStorage.getItem(STORAGE_LAST_SYNC_AT_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

function writeLastSyncAt(ts: number | null): void {
  try {
    if (ts && Number.isFinite(ts)) {
      localStorage.setItem(STORAGE_LAST_SYNC_AT_KEY, String(ts));
    } else {
      localStorage.removeItem(STORAGE_LAST_SYNC_AT_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

function resolveUpgradedWaTemplate(raw: unknown): string {
  const val = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (
    !val ||
    val === LEGACY_DEFAULT_WA_TEMPLATE ||
    val === PREVIOUS_PORTAL_WA_TEMPLATE ||
    val === PREVIOUS_DIRECT_WA_TEMPLATE ||
    val === PREVIOUS_CODE_PIN_WA_TEMPLATE
  ) {
    return DEFAULT_WA_TEMPLATE;
  }
  return val.slice(0, 600);
}

function resolveUpgradedReadyWaTemplate(raw: unknown): string {
  const val = String(raw || '').replace(/\r\n/g, '\n').trim();
  if (
    !val ||
    val === LEGACY_DEFAULT_READY_WA_TEMPLATE ||
    val === PREVIOUS_PORTAL_READY_WA_TEMPLATE ||
    val === PREVIOUS_DIRECT_READY_WA_TEMPLATE ||
    val === PREVIOUS_CODE_PIN_READY_WA_TEMPLATE
  ) {
    return DEFAULT_READY_WA_TEMPLATE;
  }
  return val.slice(0, 600);
}

function generateUniqueTrackingToken(existing: CustomerRecord[]): string {
  const usedShortCodes = new Set(existing.map((c) => deriveTrackingCode(c)));
  const usedTokens = new Set(existing.map((c) => c.tok));
  for (let i = 0; i < 20; i += 1) {
    const candidate = generateToken(16);
    const shortCode = deriveTrackingCode({ id: '', tok: candidate });
    if (!usedShortCodes.has(shortCode) && !usedTokens.has(candidate)) {
      return candidate;
    }
  }
  return generateToken(16);
}

const DEFAULT_SETTINGS: ShopSettings = {
  shopName: 'Mido Optics',
  autoWhatsApp: true,
  waTemplate: DEFAULT_WA_TEMPLATE,
  readyWaTemplate: DEFAULT_READY_WA_TEMPLATE,
  feedbackWaTemplate: DEFAULT_FEEDBACK_WA_TEMPLATE,
  birthdayWaTemplate: DEFAULT_BIRTHDAY_WA_TEMPLATE,
  publicBaseUrl: '',
  trackingPortalUrl: DEFAULT_SUGGESTED_TRACKING_PORTAL_URL,
  websiteUrl: DEFAULT_STOREFRONT_WEBSITE_URL,
  linktreeUrl: '',
  autoTransferWebOrdersToWhatsApp: true,
  uiLanguage: 'ar',
  examRenewalEnabled: true,
  examRenewalMonths: 12,
  renewalWaTemplate: DEFAULT_RENEWAL_WA_TEMPLATE,
  winbackEnabled: true,
  winbackInactiveMonths: 6,
  winbackWaTemplate: DEFAULT_WINBACK_WA_TEMPLATE,
  referralEnabled: true,
  referralDiscountAmount: 50,
  referralDiscountPercent: 0,
  referralPointsReward: 100,
  referralWaTemplate: DEFAULT_REFERRAL_WA_TEMPLATE,
  lensSuggestionEnabled: true,
  phoneValidationEnabled: true,
};

function readLocalCustomers(): CustomerRecord[] {
  try {
    const raw =
      localStorage.getItem(STORAGE_CUSTOMERS_KEY) ||
      localStorage.getItem(LEGACY_CUSTOMERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeCustomerRecord)
      .filter((x): x is CustomerRecord => x !== null)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  } catch {
    return [];
  }
}

function writeLocalCustomers(list: CustomerRecord[]): void {
  try {
    localStorage.setItem(STORAGE_CUSTOMERS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingOps(): PendingSyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingOps(ops: PendingSyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalSettings(): ShopSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const savedUrl = sanitizeWebsiteUrl(parsed.websiteUrl);
    return {
      shopName: String(parsed.shopName || 'Mido Optics').slice(0, 80),
      autoWhatsApp: typeof parsed.autoWhatsApp === 'boolean' ? parsed.autoWhatsApp : true,
      waTemplate: resolveUpgradedWaTemplate(parsed.waTemplate),
      readyWaTemplate: resolveUpgradedReadyWaTemplate(parsed.readyWaTemplate),
      feedbackWaTemplate: String(
        parsed.feedbackWaTemplate || DEFAULT_FEEDBACK_WA_TEMPLATE
      ).slice(0, 600),
      birthdayWaTemplate: String(
        parsed.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE
      ).slice(0, 600),
      publicBaseUrl: String(parsed.publicBaseUrl || '').trim().slice(0, 200),
      trackingPortalUrl: resolveEffectiveTrackingPortalUrl(parsed.trackingPortalUrl),
      websiteUrl: savedUrl || DEFAULT_STOREFRONT_WEBSITE_URL,
      linktreeUrl: sanitizeLinktreeUrl(parsed.linktreeUrl),
      autoTransferWebOrdersToWhatsApp:
        typeof parsed.autoTransferWebOrdersToWhatsApp === 'boolean'
          ? parsed.autoTransferWebOrdersToWhatsApp
          : true,
      uiLanguage: parsed.uiLanguage === 'en' ? 'en' : 'ar',
      examRenewalEnabled:
        typeof parsed.examRenewalEnabled === 'boolean' ? parsed.examRenewalEnabled : true,
      examRenewalMonths: Math.min(60, Math.max(1, Number(parsed.examRenewalMonths) || 12)),
      renewalWaTemplate: String(
        parsed.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE
      ).slice(0, 600),
      winbackEnabled:
        typeof parsed.winbackEnabled === 'boolean' ? parsed.winbackEnabled : true,
      winbackInactiveMonths: Math.min(60, Math.max(1, Number(parsed.winbackInactiveMonths) || 6)),
      winbackWaTemplate: String(
        parsed.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE
      ).slice(0, 600),
      referralEnabled:
        typeof parsed.referralEnabled === 'boolean' ? parsed.referralEnabled : true,
      referralDiscountAmount: Math.max(0, Number(parsed.referralDiscountAmount ?? 50) || 0),
      referralDiscountPercent: Math.min(
        100,
        Math.max(0, Number(parsed.referralDiscountPercent ?? 0) || 0)
      ),
      referralPointsReward: Math.max(0, Number(parsed.referralPointsReward ?? 100) || 0),
      referralWaTemplate: String(
        parsed.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE
      ).slice(0, 600),
      lensSuggestionEnabled:
        typeof parsed.lensSuggestionEnabled === 'boolean' ? parsed.lensSuggestionEnabled : true,
      phoneValidationEnabled:
        typeof parsed.phoneValidationEnabled === 'boolean' ? parsed.phoneValidationEnabled : true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function readLocalOrderFeedbacks(): OrderFeedbackRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_ORDER_FEEDBACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeOrderFeedbackRecord)
      .filter((x): x is OrderFeedbackRecord => x !== null)
      .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
  } catch {
    return [];
  }
}

function writeLocalOrderFeedbacks(list: OrderFeedbackRecord[]): void {
  try {
    localStorage.setItem(STORAGE_ORDER_FEEDBACKS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function writeLocalSettings(settings: ShopSettings): void {
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalPriceItems(): PriceItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_PRICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizePriceItem)
      .filter((x): x is PriceItem => x !== null)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

function writeLocalPriceItems(list: PriceItem[]): void {
  try {
    localStorage.setItem(STORAGE_PRICES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingPriceOps(): PendingPriceSyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_PRICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingPriceOps(ops: PendingPriceSyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_PRICES_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalRepairs(): RepairRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_REPAIRS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeRepairRecord)
      .filter((x): x is RepairRecord => x !== null)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  } catch {
    return [];
  }
}

function writeLocalRepairs(list: RepairRecord[]): void {
  try {
    localStorage.setItem(STORAGE_REPAIRS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingRepairOps(): PendingRepairSyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_REPAIRS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingRepairOps(ops: PendingRepairSyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_REPAIRS_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalWebProducts(): WebProduct[] {
  try {
    const raw = localStorage.getItem(STORAGE_WEB_PRODUCTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeWebProduct)
      .filter((x): x is WebProduct => x !== null)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

function writeLocalWebProducts(list: WebProduct[]): void {
  try {
    localStorage.setItem(STORAGE_WEB_PRODUCTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingWebProductOps(): PendingWebProductSyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_WEB_PRODUCTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingWebProductOps(ops: PendingWebProductSyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_WEB_PRODUCTS_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalWebOrders(): WebOrder[] {
  try {
    const raw = localStorage.getItem(STORAGE_WEB_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeWebOrder(item, 'webhook'))
      .filter((x): x is WebOrder => x !== null)
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

function writeLocalWebOrders(list: WebOrder[]): void {
  try {
    localStorage.setItem(STORAGE_WEB_ORDERS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingWebOrderOps(): PendingWebOrderSyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_WEB_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingWebOrderOps(ops: PendingWebOrderSyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_WEB_ORDERS_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalCustomerProfiles(): CustomerProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOMER_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeCustomerProfile)
      .filter((x): x is CustomerProfile => x !== null)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

function writeLocalCustomerProfiles(list: CustomerProfile[]): void {
  try {
    localStorage.setItem(STORAGE_CUSTOMER_PROFILES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingCustomerProfileOps(): PendingCustomerProfileSyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_CUSTOMER_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingCustomerProfileOps(ops: PendingCustomerProfileSyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_CUSTOMER_PROFILES_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readLocalFamilies(): FamilyGroup[] {
  try {
    const raw = localStorage.getItem(STORAGE_FAMILIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeFamilyGroup)
      .filter((x): x is FamilyGroup => x !== null)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

function writeLocalFamilies(list: FamilyGroup[]): void {
  try {
    localStorage.setItem(STORAGE_FAMILIES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function readPendingFamilyOps(): PendingFamilySyncOp[] {
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_FAMILIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingFamilyOps(ops: PendingFamilySyncOp[]): void {
  try {
    localStorage.setItem(STORAGE_PENDING_FAMILIES_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export interface CustomerInput {
  id?: string;
  name: string;
  phone: string;
  frame: string;
  lens: string;
  framePrice?: number;
  lensPrice?: number;
  total: number;
  paid: number;
  photo: string;
  r: [string, string, string];
  l: [string, string, string];
  readingR?: [string, string, string] | null;
  readingL?: [string, string, string] | null;
  glassesItems?: InvoiceGlassesItem[];
  customerProfileId?: string;
  familyId?: string;
  familyRole?: FamilyRelationship | '';
  add?: string;
  ipd?: string;
  birthday?: string;
  usageType?: UsageType;
  trackingPin?: string;
  pickupDate: string;
  completeImmediately?: boolean;
  referredByCode?: string;
  referredByCustomerId?: string;
  referralDiscountApplied?: number;
}

export interface PriceItemInput {
  id?: string;
  name: string;
  category: PriceItemCategory;
  price: number;
  notes?: string;
  photo?: string;
}

export interface RepairInput {
  id?: string;
  name: string;
  phone: string;
  glassesType: string;
  weldingType: string;
  representativeName: string;
  cost: number;
  paid: number;
  notes?: string;
  pickupDate: string;
}

export interface WebProductInput {
  id?: string;
  name: string;
  category: WebProductCategory;
  price: number;
  colors: string[];
  available: boolean;
  notes?: string;
  photo?: string;
}

export function useOpticsStore() {
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [customers, setCustomers] = useState<CustomerRecord[]>(() => readLocalCustomers());
  const [pendingOps, setPendingOps] = useState<PendingSyncOp[]>(() => readPendingOps());
  const [priceItems, setPriceItems] = useState<PriceItem[]>(() => readLocalPriceItems());
  const [pendingPriceOps, setPendingPriceOps] = useState<PendingPriceSyncOp[]>(() =>
    readPendingPriceOps()
  );
  const [repairs, setRepairs] = useState<RepairRecord[]>(() => readLocalRepairs());
  const [pendingRepairOps, setPendingRepairOps] = useState<PendingRepairSyncOp[]>(() =>
    readPendingRepairOps()
  );
  const [webProducts, setWebProducts] = useState<WebProduct[]>(() => readLocalWebProducts());
  const [pendingWebProductOps, setPendingWebProductOps] = useState<PendingWebProductSyncOp[]>(() =>
    readPendingWebProductOps()
  );
  const [webOrders, setWebOrders] = useState<WebOrder[]>(() => readLocalWebOrders());
  const [pendingWebOrderOps, setPendingWebOrderOps] = useState<PendingWebOrderSyncOp[]>(() =>
    readPendingWebOrderOps()
  );
  const [persistedProfiles, setPersistedProfiles] = useState<CustomerProfile[]>(() =>
    readLocalCustomerProfiles()
  );
  const [pendingProfileOps, setPendingProfileOps] = useState<PendingCustomerProfileSyncOp[]>(() =>
    readPendingCustomerProfileOps()
  );
  const [families, setFamilies] = useState<FamilyGroup[]>(() => readLocalFamilies());
  const [pendingFamilyOps, setPendingFamilyOps] = useState<PendingFamilySyncOp[]>(() =>
    readPendingFamilyOps()
  );
  const [orderFeedbacks, setOrderFeedbacks] = useState<OrderFeedbackRecord[]>(() =>
    readLocalOrderFeedbacks()
  );
  const [settings, setSettings] = useState<ShopSettings>(() => readLocalSettings());
  const [firestorePendingWrites, setFirestorePendingWrites] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSuccessfulSyncAt, setLastSuccessfulSyncAt] = useState<number | null>(() =>
    readLastSyncAt()
  );
  const [connectionCheck, setConnectionCheck] = useState<FirestoreConnectionCheck>({
    status: 'unknown',
    checkedAt: null,
    latencyMs: null,
    message: '',
  });
  const [syncErrorLogs, setSyncErrorLogs] = useState<SyncErrorLogEntry[]>(() =>
    readSyncErrorLogs()
  );

  // Storefront integration live status
  const [storefrontUser, setStorefrontUser] = useState<User | null>(null);
  const [storefrontSyncStatus, setStorefrontSyncStatus] = useState<{
    state: 'idle' | 'syncing' | 'ok' | 'partial' | 'error';
    message: string;
    publicProductsCount?: number;
    publicLensesCount?: number;
    lastSyncedAt?: number;
  }>({ state: 'idle', message: '' });

  const [trackingSyncStatus, setTrackingSyncStatus] = useState<TrackingSyncStatus>({
    state: 'idle',
    message: '',
  });

  const knownServerCustomerIds = useRef<Set<string>>(new Set());
  const knownServerProfileIds = useRef<Set<string>>(new Set());
  const knownServerFamilyIds = useRef<Set<string>>(new Set());
  const knownServerPriceIds = useRef<Set<string>>(new Set());
  const knownServerRepairIds = useRef<Set<string>>(new Set());
  const knownServerWebProductIds = useRef<Set<string>>(new Set());
  const knownServerWebOrderIds = useRef<Set<string>>(new Set());
  const autoConvertedOrderIds = useRef<Set<string>>(new Set());
  const isFlushing = useRef(false);
  const quotaPausedRef = useRef(false);
  const permissionPausedRef = useRef(false);
  const quotaWarnedRef = useRef(false);
  const unavailableWarnedRef = useRef(false);
  const recentFailedCustomerRetryAtRef = useRef<Map<string, number>>(new Map());
  const settingsExistsOnServerRef = useRef<boolean | null>(null);
  const settingsCreatedAtRef = useRef<unknown>(null);
  const settingsDocIdRef = useRef<string>('mido_shop_shared');

  const customersRef = useRef<CustomerRecord[]>(customers);
  const pendingOpsRef = useRef<PendingSyncOp[]>(pendingOps);
  const repairsRef = useRef<RepairRecord[]>(repairs);
  const pendingRepairOpsRef = useRef<PendingRepairSyncOp[]>(pendingRepairOps);
  const pendingProfileOpsRef = useRef<PendingCustomerProfileSyncOp[]>(pendingProfileOps);
  const pendingFamilyOpsRef = useRef<PendingFamilySyncOp[]>(pendingFamilyOps);
  const pendingPriceOpsRef = useRef<PendingPriceSyncOp[]>(pendingPriceOps);
  const pendingWebProductOpsRef = useRef<PendingWebProductSyncOp[]>(pendingWebProductOps);
  const pendingWebOrderOpsRef = useRef<PendingWebOrderSyncOp[]>(pendingWebOrderOps);
  const settingsRef = useRef<ShopSettings>(settings);
  const [listenerReconnectTick, setListenerReconnectTick] = useState(0);

  const inFlightCustomerUpsertsRef = useRef<Map<string, InFlightUpsertEntry<CustomerRecord>>>(
    new Map()
  );
  const customerSeqRef = useRef<Map<string, number>>(new Map());
  const customerCommitChainsRef = useRef<Map<string, Promise<void>>>(new Map());

  const inFlightRepairUpsertsRef = useRef<Map<string, InFlightUpsertEntry<RepairRecord>>>(
    new Map()
  );
  const repairSeqRef = useRef<Map<string, number>>(new Map());
  const repairCommitChainsRef = useRef<Map<string, Promise<void>>>(new Map());

  customersRef.current = customers;
  pendingOpsRef.current = pendingOps;
  repairsRef.current = repairs;
  pendingRepairOpsRef.current = pendingRepairOps;
  pendingProfileOpsRef.current = pendingProfileOps;
  pendingFamilyOpsRef.current = pendingFamilyOps;
  pendingPriceOpsRef.current = pendingPriceOps;
  pendingWebProductOpsRef.current = pendingWebProductOps;
  pendingWebOrderOpsRef.current = pendingWebOrderOps;
  settingsRef.current = settings;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onQuotaCleared = () => {
      quotaPausedRef.current = false;
      permissionPausedRef.current = false;
      quotaWarnedRef.current = false;
      unavailableWarnedRef.current = false;
      setListenerReconnectTick((t) => t + 1);
    };
    window.addEventListener(FIRESTORE_QUOTA_CLEARED_EVENT, onQuotaCleared);
    return () => window.removeEventListener(FIRESTORE_QUOTA_CLEARED_EVENT, onQuotaCleared);
  }, []);

  const applyCustomersUpdate = useCallback(
    (updater: CustomerRecord[] | ((prev: CustomerRecord[]) => CustomerRecord[])) => {
      const next =
        typeof updater === 'function' ? updater(customersRef.current) : updater;
      customersRef.current = next;
      writeLocalCustomers(next);
      setCustomers(next);
    },
    []
  );

  const applyPendingOpsUpdate = useCallback(
    (updater: PendingSyncOp[] | ((prev: PendingSyncOp[]) => PendingSyncOp[])) => {
      const next =
        typeof updater === 'function' ? updater(pendingOpsRef.current) : updater;
      pendingOpsRef.current = next;
      writePendingOps(next);
      setPendingOps(next);
    },
    []
  );

  const applyRepairsUpdate = useCallback(
    (updater: RepairRecord[] | ((prev: RepairRecord[]) => RepairRecord[])) => {
      const next =
        typeof updater === 'function' ? updater(repairsRef.current) : updater;
      repairsRef.current = next;
      writeLocalRepairs(next);
      setRepairs(next);
    },
    []
  );

  const applyPendingRepairOpsUpdate = useCallback(
    (
      updater:
        | PendingRepairSyncOp[]
        | ((prev: PendingRepairSyncOp[]) => PendingRepairSyncOp[])
    ) => {
      const next =
        typeof updater === 'function' ? updater(pendingRepairOpsRef.current) : updater;
      pendingRepairOpsRef.current = next;
      writePendingRepairOps(next);
      setPendingRepairOps(next);
    },
    []
  );

  const appendSyncErrorLog = useCallback(
    (params: {
      source: SyncErrorLogEntry['source'];
      operationType: string;
      path: string | null;
      error: unknown;
      rawJson?: string;
    }) => {
      const currentUser = auth.currentUser;
      const classified = classifyFirestoreSyncError(
        params.error,
        currentUser?.emailVerified ?? null
      );
      const entry: SyncErrorLogEntry = {
        id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        source: params.source,
        operationType: params.operationType,
        path: params.path,
        code: classified.code,
        message: classified.message,
        diagnosis: classified.diagnosis,
        authEmail: currentUser?.email ?? null,
        authUid: currentUser?.uid ?? null,
        emailVerified: currentUser ? currentUser.emailVerified : null,
        rawJson: params.rawJson,
      };
      setSyncErrorLogs((prev) => [entry, ...prev].slice(0, 50));
    },
    []
  );

  const markSyncSuccess = useCallback(() => {
    quotaPausedRef.current = false;
    permissionPausedRef.current = false;
    quotaWarnedRef.current = false;
    unavailableWarnedRef.current = false;
    setSyncError(null);
    setLastSuccessfulSyncAt(Date.now());
  }, []);

  // Persist local mirror whenever collections/pendingOps/settings change
  useEffect(() => {
    writeSyncErrorLogs(syncErrorLogs);
  }, [syncErrorLogs]);

  useEffect(() => {
    writeLastSyncAt(lastSuccessfulSyncAt);
  }, [lastSuccessfulSyncAt]);
  useEffect(() => {
    writeLocalCustomers(customers);
  }, [customers]);

  useEffect(() => {
    writePendingOps(pendingOps);
  }, [pendingOps]);

  useEffect(() => {
    writeLocalPriceItems(priceItems);
  }, [priceItems]);

  useEffect(() => {
    writePendingPriceOps(pendingPriceOps);
  }, [pendingPriceOps]);

  useEffect(() => {
    writeLocalRepairs(repairs);
  }, [repairs]);

  useEffect(() => {
    writePendingRepairOps(pendingRepairOps);
  }, [pendingRepairOps]);

  useEffect(() => {
    writeLocalWebProducts(webProducts);
  }, [webProducts]);

  useEffect(() => {
    writePendingWebProductOps(pendingWebProductOps);
  }, [pendingWebProductOps]);

  useEffect(() => {
    writeLocalWebOrders(webOrders);
  }, [webOrders]);

  useEffect(() => {
    writePendingWebOrderOps(pendingWebOrderOps);
  }, [pendingWebOrderOps]);

  useEffect(() => {
    writeLocalOrderFeedbacks(orderFeedbacks);
  }, [orderFeedbacks]);

  useEffect(() => {
    writeLocalCustomerProfiles(persistedProfiles);
  }, [persistedProfiles]);

  useEffect(() => {
    writePendingCustomerProfileOps(pendingProfileOps);
  }, [pendingProfileOps]);

  useEffect(() => {
    writeLocalFamilies(families);
  }, [families]);

  useEffect(() => {
    writePendingFamilyOps(pendingFamilyOps);
  }, [pendingFamilyOps]);

  useEffect(() => {
    writeLocalSettings(settings);
  }, [settings]);

  // Watch primary Firebase auth state & secondary Storefront Firebase auth state
  useEffect(() => {
    const unsubMain = onAuthStateChanged(auth, (nextUser) => {
      permissionPausedRef.current = false;
      setUser(nextUser);
      setAuthReady(true);
    });
    const unsubStorefront = onStorefrontAuthChanged((nextSfUser) => {
      setStorefrontUser(nextSfUser);
    });
    return () => {
      unsubMain();
      unsubStorefront();
    };
  }, []);

  const commitUpsertToFirestore = useCallback(
    async (
      record: CustomerRecord,
      uid: string,
      shopName: string,
      options?: { isAutoMigration?: boolean }
    ): Promise<CustomerRecord | null> => {
      let effectiveRecord = record;
      let id = sanitizeId(effectiveRecord.id);
      let tok = sanitizeToken(effectiveRecord.tok);
      let customerRef = doc(db, 'customers', id);
      let trackRef = doc(db, 'track', tok);

      const customerProbe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerCustomerIds.current,
        fetchSnap: () => getDoc(customerRef),
        uid,
        allowSharedShopOwner: true,
      });

      let existsOnServer = customerProbe === 'owned';

      if (customerProbe === 'foreign') {
        if (options?.isAutoMigration) {
          return null;
        }
        // Pre-existing/imported ID belongs to another owner on Firestore: clone safely under fresh ID & token for this user.
        effectiveRecord = rekeyCustomerForOwner(effectiveRecord, {
          uid,
          generateId: generateCustomerId,
          generateTok: () => generateToken(16),
        });
        id = sanitizeId(effectiveRecord.id);
        tok = sanitizeToken(effectiveRecord.tok);
        customerRef = doc(db, 'customers', id);
        trackRef = doc(db, 'track', tok);
        existsOnServer = false;
      }

      let skipTrackInBatch = false;
      let trackProbeUnknown = false;
      let trackExists = existsOnServer;
      let probedTrackData: Record<string, unknown> | undefined;
      const trackProbe = await resolvePublicTrackOwnership({
        fetchSnap: async () => {
          const s = await getDoc(trackRef);
          probedTrackData = s.exists() ? (s.data() as Record<string, unknown>) : undefined;
          return s;
        },
        uid,
        expectedRefField: 'customerId',
        expectedRefId: id,
        allowSharedShopOwner: true,
      });

      if (trackProbe === 'foreign') {
        if (!existsOnServer) {
          const freshTok = generateToken(16);
          effectiveRecord = { ...effectiveRecord, tok: freshTok };
          tok = sanitizeToken(freshTok);
          trackRef = doc(db, 'track', tok);
          trackExists = false;
          probedTrackData = undefined;
        } else {
          // Existing customer is owned by uid, but its track token collides with another customer/owner.
          skipTrackInBatch = true;
        }
      } else if (trackProbe === 'unknown') {
        // Probe failed transiently; write customer in batch first, then probe/write track explicitly after.
        skipTrackInBatch = true;
        trackProbeUnknown = true;
      } else {
        trackExists = trackProbe === 'owned';
      }

      const initialPinValue = sanitizeTrackingPin(effectiveRecord.trackingPin);
      const initialPinHash = initialPinValue
        ? await hashPinSha256Salted(initialPinValue).catch(() => '')
        : '';
      const hasCustomerCustomPin = Boolean(
        probedTrackData?.pinCustomSet === true && isValidPinHashFormat(probedTrackData?.pinHash)
      );
      const effectiveLinktreeUrl = sanitizeLinktreeUrl(settingsRef.current.linktreeUrl);

      const buildCustomerPayloads = (
        rec: CustomerRecord,
        targetId: string,
        targetTok: string,
        preserveCustomPin = hasCustomerCustomPin
      ) => {
        const safeFramePrice = clampNumber(rec.framePrice);
        const safeLensPrice = clampNumber(rec.lensPrice);
        const safeTotal = clampNumber(rec.total);
        const safePaid = clampNumber(rec.paid);
        const safePhoto =
          rec.photo &&
          rec.photo.startsWith('data:image/') &&
          rec.photo.length <= 350_000
            ? rec.photo
            : '';
        const safeR = sanitizeEyeTuple(rec.r);
        const safeL = sanitizeEyeTuple(rec.l);
        const safeReadingR = sanitizeOptionalEyeTuple(rec.readingR);
        const safeReadingL = sanitizeOptionalEyeTuple(rec.readingL);
        const safeGlassesItems = normalizeGlassesItems(rec.glassesItems);
        const safeCustomerProfileId = rec.customerProfileId
          ? sanitizeId(rec.customerProfileId, 'cp').slice(0, 64)
          : '';
        const safeFamilyId = rec.familyId
          ? sanitizeId(rec.familyId, 'fam').slice(0, 64)
          : '';
        const safeFamilyRole = normalizeCustomerFamilyRole(rec.familyRole);
        const safeAdd = sanitizeAddPower(rec.add);
        const safeIpd = sanitizeIpd(rec.ipd);
        const safeBirthday = sanitizeBirthday(rec.birthday);
        const safeUsageType = normalizeUsageType(rec.usageType);
        const safeStatus = normalizeCustomerStageValue(rec.status);
        const rawHist = Array.isArray(rec.hist)
          ? rec.hist.slice(0, 5)
          : [Date.now()];
        const safeHist = rawHist.map((item, idx) => {
          if (typeof item === 'number' && Number.isFinite(item) && item >= 0) {
            return Math.trunc(item);
          }
          return idx === 0 ? Date.now() : null;
        });
        if (safeHist.length === 0) {
          safeHist.push(Date.now());
        }
        const rawDate = String(rec.date || '').trim().slice(0, 40);
        const safeDate = rawDate.length >= 10 ? rawDate : new Date().toISOString();
        const safeName = (rec.name || '').trim().slice(0, 120) || 'عميل';
        const safePhone = (rec.phone || '').trim().slice(0, 30);
        const safeFrame = (rec.frame || '').trim().slice(0, 120);
        const safeLens = (rec.lens || '').trim().slice(0, 120);
        const safePickupDate = sanitizePickupDate(rec.pickupDate);
        const safeDelivered = Boolean(rec.delivered);
        const safeTrackingPin = sanitizeTrackingPin(rec.trackingPin);
        const safeShopName = (shopName || '').trim().slice(0, 80) || 'Mido Optics';

        const safeReferralCode = rec.referralCode
          ? String(rec.referralCode).trim().toUpperCase().slice(0, 32)
          : '';
        const safeReferredByCode = rec.referredByCode
          ? String(rec.referredByCode).trim().toUpperCase().slice(0, 32)
          : '';
        const safeReferredByCustomerId = rec.referredByCustomerId
          ? sanitizeId(rec.referredByCustomerId, 'cp').slice(0, 64)
          : '';
        const safeReferralDiscount = clampNumber(rec.referralDiscountApplied, 0, 1_000_000);

        const updatePayload = {
          name: safeName,
          phone: safePhone,
          frame: safeFrame,
          lens: safeLens,
          framePrice: safeFramePrice,
          lensPrice: safeLensPrice,
          total: safeTotal,
          paid: safePaid,
          photo: safePhoto,
          r: safeR,
          l: safeL,
          readingR: safeReadingR,
          readingL: safeReadingL,
          glassesItems: safeGlassesItems,
          customerProfileId: safeCustomerProfileId,
          familyId: safeFamilyId,
          familyRole: safeFamilyRole,
          add: safeAdd,
          ipd: safeIpd,
          birthday: safeBirthday,
          usageType: safeUsageType,
          status: safeStatus,
          hist: safeHist,
          ...(safeTrackingPin ? { trackingPin: safeTrackingPin } : {}),
          ...(safeReferralCode ? { referralCode: safeReferralCode } : {}),
          ...(safeReferredByCode ? { referredByCode: safeReferredByCode } : {}),
          ...(safeReferredByCustomerId ? { referredByCustomerId: safeReferredByCustomerId } : {}),
          ...(safeReferralDiscount > 0 ? { referralDiscountApplied: safeReferralDiscount } : {}),
          pickupDate: safePickupDate,
          delivered: safeDelivered,
          updatedAt: serverTimestamp(),
        };

        const createPayload = {
          id: targetId,
          ownerId: uid,
          date: safeDate,
          name: safeName,
          phone: safePhone,
          frame: safeFrame,
          lens: safeLens,
          framePrice: safeFramePrice,
          lensPrice: safeLensPrice,
          total: safeTotal,
          paid: safePaid,
          photo: safePhoto,
          r: safeR,
          l: safeL,
          readingR: safeReadingR,
          readingL: safeReadingL,
          glassesItems: safeGlassesItems,
          customerProfileId: safeCustomerProfileId,
          familyId: safeFamilyId,
          familyRole: safeFamilyRole,
          add: safeAdd,
          ipd: safeIpd,
          birthday: safeBirthday,
          usageType: safeUsageType,
          status: safeStatus,
          hist: safeHist,
          tok: targetTok,
          ...(safeTrackingPin ? { trackingPin: safeTrackingPin } : {}),
          ...(safeReferralCode ? { referralCode: safeReferralCode } : {}),
          ...(safeReferredByCode ? { referredByCode: safeReferredByCode } : {}),
          ...(safeReferredByCustomerId ? { referredByCustomerId: safeReferredByCustomerId } : {}),
          ...(safeReferralDiscount > 0 ? { referralDiscountApplied: safeReferralDiscount } : {}),
          pickupDate: safePickupDate,
          delivered: safeDelivered,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        const trackBasePayload = {
          shopName: safeShopName,
          n: safeName,
          frame: safeFrame,
          lens: safeLens,
          total: safeTotal,
          paid: safePaid,
          ph: safePhoto,
          r: safeR,
          l: safeL,
          readingR: safeReadingR,
          readingL: safeReadingL,
          glassesItems: safeGlassesItems,
          add: safeAdd,
          ipd: safeIpd,
          usageType: safeUsageType,
          s: safeStatus,
          h: safeHist,
          pickupDate: safePickupDate,
          delivered: safeDelivered,
          linktreeUrl: effectiveLinktreeUrl,
          updatedAt: serverTimestamp(),
        };

        const trackUpdatePayload =
          !preserveCustomPin && initialPinHash
            ? {
                ...trackBasePayload,
                pinHash: initialPinHash,
                pinCustomSet: false,
              }
            : trackBasePayload;

        const trackCreatePayload = {
          tok: targetTok,
          ownerId: uid,
          customerId: targetId,
          ...trackBasePayload,
          ...(initialPinHash ? { pinHash: initialPinHash, pinCustomSet: false } : {}),
          createdAt: serverTimestamp(),
        };

        return { updatePayload, createPayload, trackUpdatePayload, trackCreatePayload };
      };

      const {
        updatePayload: customerUpdatePayload,
        createPayload: customerCreatePayload,
        trackUpdatePayload,
        trackCreatePayload,
      } = buildCustomerPayloads(effectiveRecord, id, tok, hasCustomerCustomPin);

      const batch = writeBatch(db);
      if (existsOnServer) {
        batch.update(customerRef, customerUpdatePayload);
      } else {
        batch.set(customerRef, customerCreatePayload);
      }

      if (!skipTrackInBatch) {
        if (trackExists) {
          batch.update(trackRef, trackUpdatePayload);
        } else {
          batch.set(trackRef, trackCreatePayload);
        }
      }

      const ensureTrackDocSynced = async (
        targetId: string,
        targetTok: string,
        recForPayloads: CustomerRecord
      ) => {
        const targetTrackRef = doc(db, 'track', targetTok);
        let latestTrackData: Record<string, unknown> | undefined;
        const latestProbe = await resolvePublicTrackOwnership({
          fetchSnap: async () => {
            const s = await getDoc(targetTrackRef);
            latestTrackData = s.exists() ? (s.data() as Record<string, unknown>) : undefined;
            return s;
          },
          uid,
          expectedRefField: 'customerId',
          expectedRefId: targetId,
          allowSharedShopOwner: true,
        });
        if (latestProbe === 'foreign') {
          throw new Error(`Track document token collision for ${targetTok}`);
        }
        const latestHasCustomPin = Boolean(
          latestTrackData?.pinCustomSet === true && isValidPinHashFormat(latestTrackData?.pinHash)
        );
        const payloads = buildCustomerPayloads(
          recForPayloads,
          targetId,
          targetTok,
          latestHasCustomPin
        );
        if (latestProbe === 'owned') {
          try {
            await updateDoc(targetTrackRef, payloads.trackUpdatePayload);
          } catch (updErr) {
            if (isFirestorePermissionDeniedError(updErr)) {
              let recoveredWithCustomPin = false;
              try {
                const serverTrackSnap = await getDocFromServer(targetTrackRef);
                const serverTrackData = serverTrackSnap.exists()
                  ? (serverTrackSnap.data() as Record<string, unknown>)
                  : undefined;
                if (
                  serverTrackData &&
                  serverTrackData.pinCustomSet === true &&
                  isValidPinHashFormat(serverTrackData.pinHash)
                ) {
                  const preservePayloads = buildCustomerPayloads(
                    recForPayloads,
                    targetId,
                    targetTok,
                    true
                  );
                  await updateDoc(targetTrackRef, preservePayloads.trackUpdatePayload);
                  recoveredWithCustomPin = true;
                }
              } catch {
                // Fall through to clean recreate if server probe/update fails
              }
              if (!recoveredWithCustomPin) {
                // Legacy track doc may have mismatched fields; recreate cleanly for the verified owner
                await deleteDoc(targetTrackRef).catch(() => {});
                await setDoc(targetTrackRef, payloads.trackCreatePayload);
              }
            } else {
              throw updErr;
            }
          }
        } else {
          // missing or unknown -> attempt create first, then update if doc already exists
          try {
            await setDoc(targetTrackRef, payloads.trackCreatePayload);
          } catch (createErr) {
            if (isFirestorePermissionDeniedError(createErr)) {
              await updateDoc(targetTrackRef, payloads.trackUpdatePayload);
            } else {
              throw createErr;
            }
          }
        }
      };

      const attemptPermissionRecovery = async (
        permissionErr: unknown
      ): Promise<CustomerRecord> => {
        return recoverCustomerWriteAfterPermissionDenied({
          record: effectiveRecord,
          uid,
          existsOnServerAttempted: existsOnServer,
          knownIds: knownServerCustomerIds.current,
          originalError: permissionErr,
          fetchServerSnap: (targetId) => getDocFromServer(doc(db, 'customers', targetId)),
          allowSharedShopOwner: true,
          updateExistingCustomer: async (targetId) => {
            await updateDoc(doc(db, 'customers', targetId), customerUpdatePayload);
            await ensureTrackDocSynced(targetId, tok, effectiveRecord);
          },
          createRekeyedCustomer: async (rekeyed) => {
            const freshId = sanitizeId(rekeyed.id);
            const freshTok = sanitizeToken(rekeyed.tok);
            const freshPayloads = buildCustomerPayloads(rekeyed, freshId, freshTok, false);
            const freshCustRef = doc(db, 'customers', freshId);
            const freshTrackRef = doc(db, 'track', freshTok);
            const recoveryBatch = writeBatch(db);
            recoveryBatch.set(freshCustRef, freshPayloads.createPayload);
            recoveryBatch.set(freshTrackRef, freshPayloads.trackCreatePayload);
            try {
              await recoveryBatch.commit();
            } catch {
              await setDoc(freshCustRef, freshPayloads.createPayload);
              try {
                await setDoc(freshTrackRef, freshPayloads.trackCreatePayload);
              } catch (trackErr) {
                await deleteDoc(freshCustRef).catch(() => {});
                throw trackErr;
              }
            }
          },
          deleteBrokenOwnedCustomer: async (oldId, oldTok) => {
            const cleanOldId = sanitizeId(oldId);
            await deleteDoc(doc(db, 'customers', cleanOldId));
            if (oldTok) {
              await deleteDoc(doc(db, 'track', sanitizeToken(oldTok))).catch(() => {});
            }
          },
          generateId: generateCustomerId,
          generateTok: () => generateToken(16),
        });
      };

      try {
        await batch.commit();
        knownServerCustomerIds.current.add(id);
        if (trackProbeUnknown) {
          await ensureTrackDocSynced(id, tok, effectiveRecord);
        }
        return { ...effectiveRecord, ownerId: uid };
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return null;
        }
        let primaryErr: unknown = err;
        // Persist primary customer first, then ensure track/{tok} exists/updates rather than silently dropping track.
        try {
          if (existsOnServer) {
            await updateDoc(customerRef, customerUpdatePayload);
          } else {
            await setDoc(customerRef, customerCreatePayload);
          }
          knownServerCustomerIds.current.add(id);
          if (!skipTrackInBatch || trackProbeUnknown) {
            await ensureTrackDocSynced(id, tok, effectiveRecord);
          }
          return { ...effectiveRecord, ownerId: uid };
        } catch (standaloneErr) {
          primaryErr = standaloneErr;
          if (
            String((standaloneErr as { code?: unknown })?.code ?? '').includes('not-found')
          ) {
            knownServerCustomerIds.current.delete(id);
          }
          if (options?.isAutoMigration && isFirestorePermissionDeniedError(standaloneErr)) {
            return null;
          }
        }
        if (isFirestorePermissionDeniedError(primaryErr)) {
          try {
            return await attemptPermissionRecovery(primaryErr);
          } catch (recoveryErr) {
            handleFirestoreWriteError(recoveryErr, OperationType.WRITE, `customers/${id}`);
          }
        }
        if (String((primaryErr as { code?: unknown })?.code ?? '').includes('not-found')) {
          knownServerCustomerIds.current.delete(id);
        }
        handleFirestoreWriteError(primaryErr, OperationType.WRITE, `customers/${id}`);
      }
    },
    []
  );

  const commitDeleteToFirestore = useCallback(async (customerId: string, tok?: string) => {
    const id = sanitizeId(customerId);
    const cleanTok = tok ? sanitizeToken(tok) : '';
    const custRef = doc(db, 'customers', id);
    const trackRef = cleanTok ? doc(db, 'track', cleanTok) : null;
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: async () => {
          const batch = writeBatch(db);
          batch.delete(custRef);
          if (trackRef) batch.delete(trackRef);
          await batch.commit();
        },
        fetchPrimarySnap: () => getDoc(custRef),
        deletePrimaryStandalone: () => deleteDoc(custRef),
        deleteSecondaryBestEffort: trackRef ? () => deleteDoc(trackRef) : undefined,
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerCustomerIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `customers/${id}`);
    }
  }, []);

  const commitCustomerProfileUpsertToFirestore = useCallback(
    async (profile: CustomerProfile, uid: string, options?: { isAutoMigration?: boolean }) => {
      const id = sanitizeId(profile.id, 'cp').slice(0, 64);
      const profileRef = doc(db, 'customerProfiles', id);

      const probe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerProfileIds.current,
        fetchSnap: () => getDoc(profileRef),
        uid,
        allowSharedShopOwner: true,
      });
      if (probe === 'foreign' && options?.isAutoMigration) {
        return;
      }
      const existsOnServer = probe === 'owned';

      const safeName = profile.name.trim().slice(0, 120) || 'عميل';
      const safePhone = (profile.phone || '').trim().slice(0, 30);
      const safeBirthday = sanitizeBirthday(profile.birthday);
      const safeFamilyId = profile.familyId
        ? sanitizeId(profile.familyId, 'fam').slice(0, 64)
        : '';
      const safeFamilyRole = normalizeFamilyRelationship(profile.familyRole);
      const safeDefaultRx = sanitizeProfileDefaultRx(profile.defaultRx) ?? null;
      const safeNotes = String(profile.notes ?? '').trim().slice(0, 400);
      const safeCreatedAtMs = Math.max(0, Math.trunc(profile.createdAtMs || Date.now()));
      const safeUpdatedAtMs = Math.max(0, Math.trunc(profile.updatedAtMs || Date.now()));
      const safeReferralCode = profile.referralCode
        ? String(profile.referralCode).trim().toUpperCase().slice(0, 32)
        : '';
      const safeReferralPoints =
        typeof profile.referralPoints === 'number' && Number.isFinite(profile.referralPoints)
          ? Math.max(0, Math.trunc(profile.referralPoints))
          : undefined;
      const safeReferralCount =
        typeof profile.referralCount === 'number' && Number.isFinite(profile.referralCount)
          ? Math.max(0, Math.trunc(profile.referralCount))
          : undefined;

      try {
        if (existsOnServer) {
          await updateDoc(profileRef, {
            name: safeName,
            phone: safePhone,
            birthday: safeBirthday,
            familyId: safeFamilyId,
            familyRole: safeFamilyRole,
            defaultRx: safeDefaultRx,
            notes: safeNotes,
            ...(safeReferralCode ? { referralCode: safeReferralCode } : {}),
            ...(safeReferralPoints !== undefined ? { referralPoints: safeReferralPoints } : {}),
            ...(safeReferralCount !== undefined ? { referralCount: safeReferralCount } : {}),
            updatedAtMs: safeUpdatedAtMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(profileRef, {
            id,
            ownerId: uid,
            name: safeName,
            phone: safePhone,
            birthday: safeBirthday,
            familyId: safeFamilyId,
            familyRole: safeFamilyRole,
            defaultRx: safeDefaultRx,
            notes: safeNotes,
            ...(safeReferralCode ? { referralCode: safeReferralCode } : {}),
            ...(safeReferralPoints !== undefined ? { referralPoints: safeReferralPoints } : {}),
            ...(safeReferralCount !== undefined ? { referralCount: safeReferralCount } : {}),
            createdAtMs: safeCreatedAtMs,
            updatedAtMs: safeUpdatedAtMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        knownServerProfileIds.current.add(id);
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return;
        }
        handleFirestoreWriteError(err, OperationType.WRITE, `customerProfiles/${id}`);
      }
    },
    []
  );

  const commitCustomerProfileDeleteToFirestore = useCallback(async (profileId: string) => {
    const id = sanitizeId(profileId, 'cp').slice(0, 64);
    const ref = doc(db, 'customerProfiles', id);
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: () => deleteDoc(ref),
        fetchPrimarySnap: () => getDoc(ref),
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerProfileIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `customerProfiles/${id}`);
    }
  }, []);

  const commitFamilyUpsertToFirestore = useCallback(
    async (family: FamilyGroup, uid: string, options?: { isAutoMigration?: boolean }) => {
      const id = sanitizeId(family.id, 'fam').slice(0, 64);
      const familyRef = doc(db, 'families', id);

      const probe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerFamilyIds.current,
        fetchSnap: () => getDoc(familyRef),
        uid,
        allowSharedShopOwner: true,
      });
      if (probe === 'foreign' && options?.isAutoMigration) {
        return;
      }
      const existsOnServer = probe === 'owned';

      const safeName = family.name.trim().slice(0, 120) || 'عائلة';
      const safePrimaryId = family.primaryCustomerId
        ? sanitizeId(family.primaryCustomerId, 'cp').slice(0, 64)
        : '';
      const safeMembers = (family.members || []).slice(0, 30).map((m) => ({
        customerId: sanitizeId(m.customerId, 'cp').slice(0, 64),
        role: normalizeFamilyRelationship(m.role) || 'son',
        addedAtMs: Math.max(0, Math.trunc(m.addedAtMs || Date.now())),
      }));
      const safeNotes = String(family.notes ?? '').trim().slice(0, 400);
      const safeCreatedAtMs = Math.max(0, Math.trunc(family.createdAtMs || Date.now()));
      const safeUpdatedAtMs = Math.max(0, Math.trunc(family.updatedAtMs || Date.now()));

      try {
        if (existsOnServer) {
          await updateDoc(familyRef, {
            name: safeName,
            primaryCustomerId: safePrimaryId,
            members: safeMembers,
            notes: safeNotes,
            updatedAtMs: safeUpdatedAtMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(familyRef, {
            id,
            ownerId: uid,
            name: safeName,
            primaryCustomerId: safePrimaryId,
            members: safeMembers,
            notes: safeNotes,
            createdAtMs: safeCreatedAtMs,
            updatedAtMs: safeUpdatedAtMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        knownServerFamilyIds.current.add(id);
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return;
        }
        handleFirestoreWriteError(err, OperationType.WRITE, `families/${id}`);
      }
    },
    []
  );

  const commitFamilyDeleteToFirestore = useCallback(async (familyId: string) => {
    const id = sanitizeId(familyId, 'fam').slice(0, 64);
    const ref = doc(db, 'families', id);
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: () => deleteDoc(ref),
        fetchPrimarySnap: () => getDoc(ref),
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerFamilyIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `families/${id}`);
    }
  }, []);

  const commitPriceUpsertToFirestore = useCallback(
    async (item: PriceItem, uid: string, options?: { isAutoMigration?: boolean }) => {
      let id = sanitizeId(item.id, 'p');
      let priceRef = doc(db, 'prices', id);

      const probe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerPriceIds.current,
        fetchSnap: () => getDoc(priceRef),
        uid,
        allowSharedShopOwner: true,
      });
      if (probe === 'foreign') {
        if (options?.isAutoMigration) {
          return;
        }
        id = generatePriceItemId();
        priceRef = doc(db, 'prices', id);
      }
      const existsOnServer = probe === 'owned';

      const safeName = item.name.trim().slice(0, 120) || 'صنف';
      const safeCategory = normalizePriceCategory(item.category);
      const safePrice = clampNumber(item.price);
      const safeNotes = (item.notes || '').trim().slice(0, 240);
      const safePhoto = safeCategory === 'frame' ? sanitizeFramePhoto(item.photo) : '';
      const safeCreatedAtMs = Math.max(0, Math.trunc(item.createdAtMs || Date.now()));
      const safeUpdatedAtMs = Math.max(0, Math.trunc(item.updatedAtMs || Date.now()));

      try {
        if (existsOnServer) {
          await updateDoc(priceRef, {
            name: safeName,
            category: safeCategory,
            price: safePrice,
            notes: safeNotes,
            photo: safePhoto,
            updatedAtMs: safeUpdatedAtMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(priceRef, {
            id,
            ownerId: uid,
            name: safeName,
            category: safeCategory,
            price: safePrice,
            notes: safeNotes,
            photo: safePhoto,
            createdAtMs: safeCreatedAtMs,
            updatedAtMs: safeUpdatedAtMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        knownServerPriceIds.current.add(id);
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return;
        }
        handleFirestoreWriteError(err, OperationType.WRITE, `prices/${id}`);
      }
    },
    []
  );

  const commitPriceDeleteToFirestore = useCallback(async (priceId: string) => {
    const id = sanitizeId(priceId, 'p');
    const ref = doc(db, 'prices', id);
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: () => deleteDoc(ref),
        fetchPrimarySnap: () => getDoc(ref),
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerPriceIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `prices/${id}`);
    }
  }, []);

  const commitRepairUpsertToFirestore = useCallback(
    async (
      record: RepairRecord,
      uid: string,
      shopName: string,
      options?: { isAutoMigration?: boolean }
    ): Promise<RepairRecord | null> => {
      let id = sanitizeId(record.id, 'r');
      let tok = sanitizeToken(record.tok);
      let repairRef = doc(db, 'repairs', id);
      let trackRef = doc(db, 'repairTrack', tok);

      const repairProbe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerRepairIds.current,
        fetchSnap: () => getDoc(repairRef),
        uid,
        allowSharedShopOwner: true,
      });

      let existsOnServer = repairProbe === 'owned';
      if (repairProbe === 'foreign') {
        if (options?.isAutoMigration) {
          return null;
        }
        id = generateRepairId();
        tok = generateToken(16);
        repairRef = doc(db, 'repairs', id);
        trackRef = doc(db, 'repairTrack', tok);
        existsOnServer = false;
      }

      let skipTrackInBatch = false;
      let trackProbeUnknown = false;
      let trackExists = existsOnServer;
      const trackProbe = await resolvePublicTrackOwnership({
        fetchSnap: () => getDoc(trackRef),
        uid,
        expectedRefField: 'repairId',
        expectedRefId: id,
        allowSharedShopOwner: true,
      });
      if (trackProbe === 'foreign') {
        if (!existsOnServer) {
          tok = generateToken(16);
          trackRef = doc(db, 'repairTrack', tok);
          trackExists = false;
        } else {
          skipTrackInBatch = true;
        }
      } else if (trackProbe === 'unknown') {
        skipTrackInBatch = true;
        trackProbeUnknown = true;
      } else {
        trackExists = trackProbe === 'owned';
      }

      const committedRecord: RepairRecord = {
        ...record,
        id,
        tok,
        ownerId: uid,
      };

      const batch = writeBatch(db);
      const safeCost = clampNumber(record.cost);
      const safePaid = clampNumber(record.paid);
      const safeStatus = Math.max(0, Math.min(4, Math.trunc(record.status || 0)));
      const rawHist = Array.isArray(record.hist) ? record.hist.slice(0, 5) : [Date.now()];
      const safeHist = rawHist.map((item, idx) => {
        if (typeof item === 'number' && Number.isFinite(item) && item >= 0) {
          return Math.trunc(item);
        }
        return idx === 0 ? Date.now() : null;
      });
      if (safeHist.length === 0) {
        safeHist.push(Date.now());
      }
      const rawDate = String(record.date || '').trim().slice(0, 40);
      const safeDate = rawDate.length >= 10 ? rawDate : new Date().toISOString();
      const safeName = record.name.trim().slice(0, 120) || 'عميل';
      const safePhone = (record.phone || '').trim().slice(0, 30);
      const safeGlasses = (record.glassesType || '').trim().slice(0, 120);
      const safeWelding = (record.weldingType || '').trim().slice(0, 120);
      const safeRep = (record.representativeName || '').trim().slice(0, 120);
      const safeNotes = (record.notes || '').trim().slice(0, 240);
      const safePickupDate = sanitizePickupDate(record.pickupDate);
      const safeDelivered = Boolean(record.delivered);

      const repairUpdatePayload = {
        name: safeName,
        phone: safePhone,
        glassesType: safeGlasses,
        weldingType: safeWelding,
        representativeName: safeRep,
        cost: safeCost,
        paid: safePaid,
        notes: safeNotes,
        status: safeStatus,
        hist: safeHist,
        pickupDate: safePickupDate,
        delivered: safeDelivered,
        updatedAt: serverTimestamp(),
      };

      const repairCreatePayload = {
        id,
        ownerId: uid,
        date: safeDate,
        name: safeName,
        phone: safePhone,
        glassesType: safeGlasses,
        weldingType: safeWelding,
        representativeName: safeRep,
        cost: safeCost,
        paid: safePaid,
        notes: safeNotes,
        status: safeStatus,
        hist: safeHist,
        tok,
        pickupDate: safePickupDate,
        delivered: safeDelivered,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const repairTrackUpdatePayload = {
        shopName: shopName.slice(0, 80) || 'Mido Optics',
        n: safeName,
        glassesType: safeGlasses,
        weldingType: safeWelding,
        representativeName: safeRep,
        cost: safeCost,
        paid: safePaid,
        s: safeStatus,
        h: safeHist,
        pickupDate: safePickupDate,
        delivered: safeDelivered,
        updatedAt: serverTimestamp(),
      };

      const repairTrackCreatePayload = {
        tok,
        ownerId: uid,
        repairId: id,
        ...repairTrackUpdatePayload,
        createdAt: serverTimestamp(),
      };

      const ensureRepairTrackDocSynced = async () => {
        const latestProbe = await resolvePublicTrackOwnership({
          fetchSnap: () => getDoc(trackRef),
          uid,
          expectedRefField: 'repairId',
          expectedRefId: id,
          allowSharedShopOwner: true,
        });
        if (latestProbe === 'foreign') {
          throw new Error(`Repair track collision for ${tok}`);
        }
        if (latestProbe === 'owned') {
          try {
            await updateDoc(trackRef, repairTrackUpdatePayload);
          } catch (updErr) {
            if (isFirestorePermissionDeniedError(updErr)) {
              await deleteDoc(trackRef).catch(() => {});
              await setDoc(trackRef, repairTrackCreatePayload);
            } else {
              throw updErr;
            }
          }
        } else {
          try {
            await setDoc(trackRef, repairTrackCreatePayload);
          } catch (createErr) {
            if (isFirestorePermissionDeniedError(createErr)) {
              await updateDoc(trackRef, repairTrackUpdatePayload);
            } else {
              throw createErr;
            }
          }
        }
      };

      if (existsOnServer) {
        batch.update(repairRef, repairUpdatePayload);
      } else {
        batch.set(repairRef, repairCreatePayload);
      }

      if (!skipTrackInBatch) {
        if (trackExists) {
          batch.update(trackRef, repairTrackUpdatePayload);
        } else {
          batch.set(trackRef, repairTrackCreatePayload);
        }
      }

      try {
        await batch.commit();
        knownServerRepairIds.current.add(id);
        if (trackProbeUnknown) {
          await ensureRepairTrackDocSynced();
        }
        return committedRecord;
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return null;
        }
        try {
          if (existsOnServer) {
            await updateDoc(repairRef, repairUpdatePayload);
          } else {
            await setDoc(repairRef, repairCreatePayload);
          }
          knownServerRepairIds.current.add(id);
          if (!skipTrackInBatch || trackProbeUnknown) {
            await ensureRepairTrackDocSynced();
          }
          return committedRecord;
        } catch (standaloneErr) {
          if (
            String((standaloneErr as { code?: unknown })?.code ?? '').includes('not-found')
          ) {
            knownServerRepairIds.current.delete(id);
          }
          if (options?.isAutoMigration && isFirestorePermissionDeniedError(standaloneErr)) {
            return null;
          }
          handleFirestoreWriteError(standaloneErr, OperationType.WRITE, `repairs/${id}`);
        }
      }
    },
    []
  );

  const commitRepairDeleteToFirestore = useCallback(async (repairId: string, tok?: string) => {
    const id = sanitizeId(repairId, 'r');
    const cleanTok = tok ? sanitizeToken(tok) : '';
    const repairRef = doc(db, 'repairs', id);
    const trackRef = cleanTok ? doc(db, 'repairTrack', cleanTok) : null;
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: async () => {
          const batch = writeBatch(db);
          batch.delete(repairRef);
          if (trackRef) batch.delete(trackRef);
          await batch.commit();
        },
        fetchPrimarySnap: () => getDoc(repairRef),
        deletePrimaryStandalone: () => deleteDoc(repairRef),
        deleteSecondaryBestEffort: trackRef ? () => deleteDoc(trackRef) : undefined,
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerRepairIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `repairs/${id}`);
    }
  }, []);

  const commitWebProductUpsertToFirestore = useCallback(
    async (product: WebProduct, uid: string, options?: { isAutoMigration?: boolean }) => {
      let id = sanitizeId(product.id, 'wp');
      let productRef = doc(db, 'webProducts', id);

      const probe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerWebProductIds.current,
        fetchSnap: () => getDoc(productRef),
        uid,
        allowSharedShopOwner: true,
      });
      if (probe === 'foreign') {
        if (options?.isAutoMigration) {
          return;
        }
        id = generateWebProductId();
        productRef = doc(db, 'webProducts', id);
      }
      const existsOnServer = probe === 'owned';

      const safeName = product.name.trim().slice(0, 120) || 'منتج';
      const safeCategory = normalizeWebProductCategory(product.category);
      const safePrice = clampNumber(product.price);
      const safeColors = sanitizeProductColors(product.colors);
      const safeAvailable = Boolean(product.available);
      const safeNotes = (product.notes || '').trim().slice(0, 240);
      const safePhoto = sanitizeFramePhoto(product.photo);
      const safeCreatedAtMs = Math.max(0, Math.trunc(product.createdAtMs || Date.now()));
      const safeUpdatedAtMs = Math.max(0, Math.trunc(product.updatedAtMs || Date.now()));

      try {
        if (existsOnServer) {
          await updateDoc(productRef, {
            name: safeName,
            category: safeCategory,
            price: safePrice,
            colors: safeColors,
            available: safeAvailable,
            notes: safeNotes,
            photo: safePhoto,
            updatedAtMs: safeUpdatedAtMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(productRef, {
            id,
            ownerId: uid,
            name: safeName,
            category: safeCategory,
            price: safePrice,
            colors: safeColors,
            available: safeAvailable,
            notes: safeNotes,
            photo: safePhoto,
            createdAtMs: safeCreatedAtMs,
            updatedAtMs: safeUpdatedAtMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        knownServerWebProductIds.current.add(id);
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return;
        }
        handleFirestoreWriteError(err, OperationType.WRITE, `webProducts/${id}`);
      }
    },
    []
  );

  const commitWebProductDeleteToFirestore = useCallback(async (productId: string) => {
    const id = sanitizeId(productId, 'wp');
    const ref = doc(db, 'webProducts', id);
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: () => deleteDoc(ref),
        fetchPrimarySnap: () => getDoc(ref),
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerWebProductIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `webProducts/${id}`);
    }
  }, []);

  const commitWebOrderUpsertToFirestore = useCallback(
    async (order: WebOrder, uid: string, options?: { isAutoMigration?: boolean }) => {
      const id = sanitizeId(order.id, 'wo');
      const orderRef = doc(db, 'webOrders', id);

      const probe = await probeOwnedDocExistence({
        id,
        knownIds: knownServerWebOrderIds.current,
        fetchSnap: () => getDoc(orderRef),
        uid,
        allowSharedShopOwner: true,
      });
      if (probe === 'foreign' && options?.isAutoMigration) {
        return;
      }
      const existsOnServer = probe === 'owned';

      const rawWebSource = String(order.source || '');
      const safeWebSource =
        rawWebSource === 'storefront_firebase' ||
        rawWebSource === 'webhook' ||
        rawWebSource === 'api' ||
        rawWebSource === 'manual'
          ? rawWebSource
          : 'webhook';
      const payload = {
        orderCode: String(order.orderCode || id).slice(0, 64),
        invoiceNumber: String(order.invoiceNumber || order.orderCode || id).slice(0, 64),
        orderType: order.orderType === 'preorder' ? 'preorder' : 'standard',
        customerName: order.customerName.trim().slice(0, 120) || 'عميل موقع',
        customerPhone: (order.customerPhone || '').trim().slice(0, 30),
        customerAddress: (order.customerAddress || '').trim().slice(0, 240),
        notes: (order.notes || '').trim().slice(0, 400),
        items: (order.items || []).slice(0, 50),
        prescription: order.prescription ?? null,
        frameSubtotal: clampNumber(order.frameSubtotal),
        lensSubtotal: clampNumber(order.lensSubtotal),
        total: clampNumber(order.total),
        status: normalizeWebOrderStatus(order.status),
        source: safeWebSource,
        ...(order.convertedCustomerId
          ? { convertedCustomerId: sanitizeId(order.convertedCustomerId, 'c') }
          : {}),
        updatedAtMs: Math.max(0, Math.trunc(order.updatedAtMs || Date.now())),
        updatedAt: serverTimestamp(),
      };

      try {
        if (existsOnServer) {
          await updateDoc(orderRef, payload);
        } else {
          await setDoc(orderRef, {
            id,
            ownerId: uid,
            ...payload,
            createdAtMs: Math.max(0, Math.trunc(order.createdAtMs || Date.now())),
            createdAt: serverTimestamp(),
          });
        }
        knownServerWebOrderIds.current.add(id);
      } catch (err) {
        if (options?.isAutoMigration && isFirestorePermissionDeniedError(err)) {
          return;
        }
        handleFirestoreWriteError(err, OperationType.WRITE, `webOrders/${id}`);
      }
    },
    []
  );

  const commitWebOrderDeleteToFirestore = useCallback(async (orderId: string) => {
    const id = sanitizeId(orderId, 'wo');
    const ref = doc(db, 'webOrders', id);
    try {
      await deleteOwnedEntitySafely({
        commitBatchOrDocDelete: () => deleteDoc(ref),
        fetchPrimarySnap: () => getDoc(ref),
        uid: auth.currentUser?.uid,
        isQuotaOrOffline: (e) => isFirestoreQuotaError(e) || isFirestoreUnavailableError(e),
        allowSharedShopOwner: true,
      });
      knownServerWebOrderIds.current.delete(id);
    } catch (err) {
      handleFirestoreWriteError(err, OperationType.DELETE, `webOrders/${id}`);
    }
  }, []);

  // Flush queued offline/pre-login ops when authenticated & online
  const flushPendingOps = useCallback(async (options?: { force?: boolean }) => {
    if (
      !user ||
      !user.emailVerified ||
      !isOnline ||
      isFlushing.current ||
      (!options?.force && (quotaPausedRef.current || isFirestoreQuotaCooldownActive())) ||
      (!options?.force && permissionPausedRef.current)
    ) {
      return;
    }
    if (options?.force) {
      permissionPausedRef.current = false;
      recentFailedCustomerRetryAtRef.current.clear();
    }
    if (
      pendingOpsRef.current.length === 0 &&
      pendingProfileOpsRef.current.length === 0 &&
      pendingFamilyOpsRef.current.length === 0 &&
      pendingPriceOpsRef.current.length === 0 &&
      pendingRepairOpsRef.current.length === 0 &&
      pendingWebProductOpsRef.current.length === 0 &&
      pendingWebOrderOpsRef.current.length === 0
    ) {
      return;
    }

    isFlushing.current = true;
    const isPermissionError = (err: unknown): boolean => {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      return (
        msg.toLowerCase().includes('permission') ||
        msg.toLowerCase().includes('insufficient permissions')
      );
    };
    const parseErrMeta = (
      err: unknown,
      fallbackPath: string,
      fallbackOp: OperationType
    ): { path: string; operationType: OperationType; message: string; rawJson?: string } => {
      const msg = err instanceof Error ? err.message : String(err ?? 'تعذر المزامنة');
      if (msg.startsWith('{')) {
        try {
          const parsed = JSON.parse(msg) as {
            path?: string;
            operationType?: OperationType;
            error?: string;
          };
          return {
            path: parsed.path || fallbackPath,
            operationType: parsed.operationType || fallbackOp,
            message: parsed.error || msg,
            rawJson: msg,
          };
        } catch {
          // ignore JSON parse errors
        }
      }
      return { path: fallbackPath, operationType: fallbackOp, message: msg };
    };

    let firstFailure: {
      err: unknown;
      path: string;
      operationType: OperationType;
      rawJson?: string;
      message: string;
    } | null = null;
    let droppedStaleCrossAccountCount = 0;

    let haltFlush = false;
    const recordOpFailure = (
      opId: string,
      err: unknown,
      fallbackPath: string,
      fallbackOp: OperationType,
      doneSet: Set<string>
    ) => {
      // If an auto-migration op from a previous user's localStorage collides with another owner's doc in Firestore,
      // remove it from the retry queue so it never permanently stalls syncing for valid records.
      if (opId.startsWith('migrate_') && isPermissionError(err)) {
        doneSet.add(opId);
        droppedStaleCrossAccountCount += 1;
        return;
      }
      if (isFirestoreQuotaError(err)) {
        quotaPausedRef.current = true;
        haltFlush = true;
      } else if (isFirestoreUnavailableError(err)) {
        haltFlush = true;
      } else if (isPermissionError(err)) {
        permissionPausedRef.current = true;
        haltFlush = true;
      }
      const meta = parseErrMeta(err, fallbackPath, fallbackOp);
      if (!firstFailure) {
        firstFailure = {
          err,
          ...meta,
          ...(isPermissionError(err)
            ? {
                message:
                  'صلاحيات الكتابة في Firestore مرفوضة على قاعدة البيانات الحالية (يلزم نشر firestore.rules على المشروع). البيانات محفوظة محلياً.',
              }
            : {}),
        };
      }
    };

    try {
      const nowMs = Date.now();
      const opsToRun = [...pendingOpsRef.current];
      const doneCustomerIds = new Set<string>();
      const rekeyedCustomers = new Map<string, CustomerRecord>();
      for (const op of opsToRun) {
        if (haltFlush) break;
        if (
          shouldSkipInFlightDuringFlush(inFlightCustomerUpsertsRef.current.get(op.customerId), {
            force: options?.force,
            nowMs,
          })
        ) {
          continue;
        }
        const lastFailedAt = recentFailedCustomerRetryAtRef.current.get(op.customerId);
        if (!options?.force && typeof lastFailedAt === 'number' && nowMs - lastFailedAt < 15_000) {
          continue;
        }
        if (shouldDropForeignMigrationOp(op.id, op.record?.ownerId, user.uid)) {
          doneCustomerIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.record) {
            const committed = await commitUpsertToFirestore(
              op.record,
              user.uid,
              settingsRef.current.shopName,
              { isAutoMigration: op.id.startsWith('migrate_') }
            );
            recentFailedCustomerRetryAtRef.current.delete(op.customerId);
            if (!committed && op.id.startsWith('migrate_')) {
              droppedStaleCrossAccountCount += 1;
            } else if (committed && (committed.id !== op.record.id || committed.tok !== op.record.tok)) {
              rekeyedCustomers.set(op.record.id, committed);
              inFlightCustomerUpsertsRef.current.delete(op.record.id);
              const nextSeq = (customerSeqRef.current.get(committed.id) ?? 0) + 1;
              customerSeqRef.current.set(committed.id, nextSeq);
              inFlightCustomerUpsertsRef.current.set(committed.id, {
                seq: nextSeq,
                record: { ...committed, ownerId: user.uid },
                committedAtMs: Date.now(),
              });
            } else if (committed) {
              const nextSeq = (customerSeqRef.current.get(committed.id) ?? 0) + 1;
              customerSeqRef.current.set(committed.id, nextSeq);
              inFlightCustomerUpsertsRef.current.set(committed.id, {
                seq: nextSeq,
                record: { ...committed, ownerId: user.uid },
                committedAtMs: Date.now(),
              });
            }
          } else if (op.type === 'delete') {
            await commitDeleteToFirestore(op.customerId, op.tok);
            recentFailedCustomerRetryAtRef.current.delete(op.customerId);
          }
          doneCustomerIds.add(op.id);
        } catch (err) {
          recentFailedCustomerRetryAtRef.current.set(op.customerId, Date.now());
          recordOpFailure(
            op.id,
            err,
            `customers/${op.customerId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            doneCustomerIds
          );
        }
      }
      if (rekeyedCustomers.size > 0) {
        applyCustomersUpdate((prev) => {
          const map = new Map<string, CustomerRecord>();
          for (const c of prev) {
            const next = rekeyedCustomers.get(c.id) || c;
            map.set(next.id, next);
          }
          return Array.from(map.values()).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
        });
      }
      if (doneCustomerIds.size > 0) {
        applyPendingOpsUpdate((prev) => prev.filter((op) => !doneCustomerIds.has(op.id)));
      }

      const profileOpsToRun = haltFlush ? [] : [...pendingProfileOpsRef.current];
      const doneProfileIds = new Set<string>();
      for (const op of profileOpsToRun) {
        if (haltFlush) break;
        if (shouldDropForeignMigrationOp(op.id, op.profile?.ownerId, user.uid)) {
          doneProfileIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.profile) {
            await commitCustomerProfileUpsertToFirestore(op.profile, user.uid, {
              isAutoMigration: op.id.startsWith('migrate_'),
            });
          } else if (op.type === 'delete') {
            await commitCustomerProfileDeleteToFirestore(op.profileId);
          }
          doneProfileIds.add(op.id);
        } catch (err) {
          recordOpFailure(
            op.id,
            err,
            `customerProfiles/${op.profileId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            doneProfileIds
          );
        }
      }
      if (doneProfileIds.size > 0) {
        setPendingProfileOps((prev) => prev.filter((op) => !doneProfileIds.has(op.id)));
      }

      const familyOpsToRun = haltFlush ? [] : [...pendingFamilyOpsRef.current];
      const doneFamilyIds = new Set<string>();
      for (const op of familyOpsToRun) {
        if (haltFlush) break;
        if (shouldDropForeignMigrationOp(op.id, op.family?.ownerId, user.uid)) {
          doneFamilyIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.family) {
            await commitFamilyUpsertToFirestore(op.family, user.uid, {
              isAutoMigration: op.id.startsWith('migrate_'),
            });
          } else if (op.type === 'delete') {
            await commitFamilyDeleteToFirestore(op.familyId);
          }
          doneFamilyIds.add(op.id);
        } catch (err) {
          recordOpFailure(
            op.id,
            err,
            `families/${op.familyId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            doneFamilyIds
          );
        }
      }
      if (doneFamilyIds.size > 0) {
        setPendingFamilyOps((prev) => prev.filter((op) => !doneFamilyIds.has(op.id)));
      }

      const priceOpsToRun = haltFlush ? [] : [...pendingPriceOpsRef.current];
      const donePriceOpIds = new Set<string>();
      for (const op of priceOpsToRun) {
        if (haltFlush) break;
        if (shouldDropForeignMigrationOp(op.id, op.item?.ownerId, user.uid)) {
          donePriceOpIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.item) {
            await commitPriceUpsertToFirestore(op.item, user.uid, {
              isAutoMigration: op.id.startsWith('migrate_'),
            });
          } else if (op.type === 'delete') {
            await commitPriceDeleteToFirestore(op.priceId);
          }
          donePriceOpIds.add(op.id);
        } catch (err) {
          recordOpFailure(
            op.id,
            err,
            `prices/${op.priceId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            donePriceOpIds
          );
        }
      }
      if (donePriceOpIds.size > 0) {
        setPendingPriceOps((prev) => prev.filter((op) => !donePriceOpIds.has(op.id)));
      }

      const repairOpsToRun = haltFlush ? [] : [...pendingRepairOpsRef.current];
      const doneRepairOpIds = new Set<string>();
      const rekeyedRepairs = new Map<string, RepairRecord>();
      for (const op of repairOpsToRun) {
        if (haltFlush) break;
        if (
          shouldSkipInFlightDuringFlush(inFlightRepairUpsertsRef.current.get(op.repairId), {
            force: options?.force,
            nowMs,
          })
        ) {
          continue;
        }
        if (shouldDropForeignMigrationOp(op.id, op.record?.ownerId, user.uid)) {
          doneRepairOpIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.record) {
            const committed = await commitRepairUpsertToFirestore(
              op.record,
              user.uid,
              settingsRef.current.shopName,
              {
                isAutoMigration: op.id.startsWith('migrate_'),
              }
            );
            if (!committed && op.id.startsWith('migrate_')) {
              droppedStaleCrossAccountCount += 1;
            } else if (committed && (committed.id !== op.record.id || committed.tok !== op.record.tok)) {
              rekeyedRepairs.set(op.record.id, committed);
              inFlightRepairUpsertsRef.current.delete(op.record.id);
              const nextSeq = (repairSeqRef.current.get(committed.id) ?? 0) + 1;
              repairSeqRef.current.set(committed.id, nextSeq);
              inFlightRepairUpsertsRef.current.set(committed.id, {
                seq: nextSeq,
                record: { ...committed, ownerId: user.uid },
                committedAtMs: Date.now(),
              });
            } else if (committed) {
              const nextSeq = (repairSeqRef.current.get(committed.id) ?? 0) + 1;
              repairSeqRef.current.set(committed.id, nextSeq);
              inFlightRepairUpsertsRef.current.set(committed.id, {
                seq: nextSeq,
                record: { ...committed, ownerId: user.uid },
                committedAtMs: Date.now(),
              });
            }
          } else if (op.type === 'delete') {
            await commitRepairDeleteToFirestore(op.repairId, op.tok);
          }
          doneRepairOpIds.add(op.id);
        } catch (err) {
          recordOpFailure(
            op.id,
            err,
            `repairs/${op.repairId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            doneRepairOpIds
          );
        }
      }
      if (rekeyedRepairs.size > 0) {
        applyRepairsUpdate((prev) =>
          reconcileRekeyedEntityList(
            prev,
            rekeyedRepairs,
            (a, b) => Date.parse(b.date) - Date.parse(a.date)
          )
        );
      }
      if (doneRepairOpIds.size > 0) {
        applyPendingRepairOpsUpdate((prev) =>
          prev.filter((op) => !doneRepairOpIds.has(op.id))
        );
      }

      const webProductOpsToRun = haltFlush ? [] : [...pendingWebProductOpsRef.current];
      const doneWebProductOpIds = new Set<string>();
      for (const op of webProductOpsToRun) {
        if (haltFlush) break;
        if (shouldDropForeignMigrationOp(op.id, op.product?.ownerId, user.uid)) {
          doneWebProductOpIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.product) {
            await commitWebProductUpsertToFirestore(op.product, user.uid, {
              isAutoMigration: op.id.startsWith('migrate_'),
            });
          } else if (op.type === 'delete') {
            await commitWebProductDeleteToFirestore(op.productId);
          }
          doneWebProductOpIds.add(op.id);
        } catch (err) {
          recordOpFailure(
            op.id,
            err,
            `webProducts/${op.productId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            doneWebProductOpIds
          );
        }
      }
      if (doneWebProductOpIds.size > 0) {
        setPendingWebProductOps((prev) =>
          prev.filter((op) => !doneWebProductOpIds.has(op.id))
        );
      }

      const webOrderOpsToRun = haltFlush ? [] : [...pendingWebOrderOpsRef.current];
      const doneWebOrderOpIds = new Set<string>();
      for (const op of webOrderOpsToRun) {
        if (haltFlush) break;
        if (shouldDropForeignMigrationOp(op.id, op.order?.ownerId, user.uid)) {
          doneWebOrderOpIds.add(op.id);
          droppedStaleCrossAccountCount += 1;
          continue;
        }
        try {
          if (op.type === 'upsert' && op.order) {
            await commitWebOrderUpsertToFirestore(op.order, user.uid, {
              isAutoMigration: op.id.startsWith('migrate_'),
            });
          } else if (op.type === 'delete') {
            await commitWebOrderDeleteToFirestore(op.orderId);
          }
          doneWebOrderOpIds.add(op.id);
        } catch (err) {
          recordOpFailure(
            op.id,
            err,
            `webOrders/${op.orderId}`,
            op.type === 'delete' ? OperationType.DELETE : OperationType.WRITE,
            doneWebOrderOpIds
          );
        }
      }
      if (doneWebOrderOpIds.size > 0) {
        setPendingWebOrderOps((prev) =>
          prev.filter((op) => !doneWebOrderOpIds.has(op.id))
        );
      }

      if (firstFailure) {
        const failure = firstFailure as {
          err: unknown;
          path: string;
          operationType: OperationType;
          rawJson?: string;
          message: string;
        };
        setSyncError(failure.message);
        appendSyncErrorLog({
          source: 'flush',
          operationType: failure.operationType,
          path: failure.path,
          error: failure.err,
          rawJson: failure.rawJson,
        });
      } else {
        if (droppedStaleCrossAccountCount > 0) {
          console.info(
            `Skipped ${droppedStaleCrossAccountCount} cached record(s) belonging to another account.`
          );
        }
        markSyncSuccess();
      }
    } finally {
      isFlushing.current = false;
    }
  }, [
    user,
    isOnline,
    pendingOps,
    pendingProfileOps,
    pendingFamilyOps,
    pendingPriceOps,
    pendingRepairOps,
    pendingWebProductOps,
    pendingWebOrderOps,
    settings.shopName,
    commitUpsertToFirestore,
    commitDeleteToFirestore,
    commitCustomerProfileUpsertToFirestore,
    commitCustomerProfileDeleteToFirestore,
    commitFamilyUpsertToFirestore,
    commitFamilyDeleteToFirestore,
    commitPriceUpsertToFirestore,
    commitPriceDeleteToFirestore,
    commitRepairUpsertToFirestore,
    commitRepairDeleteToFirestore,
    commitWebProductUpsertToFirestore,
    commitWebProductDeleteToFirestore,
    commitWebOrderUpsertToFirestore,
    commitWebOrderDeleteToFirestore,
    appendSyncErrorLog,
    markSyncSuccess,
    applyCustomersUpdate,
    applyPendingOpsUpdate,
    applyPendingRepairOpsUpdate,
  ]);

  useEffect(() => {
    void flushPendingOps();
  }, [flushPendingOps]);

  const listenerUserUid = user?.uid || null;
  const listenerEmailVerified = Boolean(user?.emailVerified);

  const handleListenerFailure = useCallback(
    (err: unknown, operationType: OperationType, path: string) => {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncError(msg);
      appendSyncErrorLog({
        source: 'listener',
        operationType,
        path,
        error: err,
      });
      if (isFirestoreQuotaError(err)) {
        quotaPausedRef.current = true;
        markFirestoreQuotaExceeded();
        if (!quotaWarnedRef.current) {
          quotaWarnedRef.current = true;
          console.warn(
            'Firestore daily free-tier read quota exceeded; running in offline-first local cache mode until quota resets or database is upgraded.'
          );
        }
        return;
      }
      if (isFirestoreUnavailableError(err)) {
        if (!unavailableWarnedRef.current) {
          unavailableWarnedRef.current = true;
          console.warn(
            'Firestore backend temporarily unavailable; continuing in offline-first local cache mode until connection recovers.'
          );
        }
        return;
      }
      try {
        handleFirestoreError(err, operationType, path);
      } catch {
        // Structured error logged in handleFirestoreError; keep app running offline-first
      }
    },
    [appendSyncErrorLog]
  );

  const loadSecondaryCollections = useCallback(
    async (
      uid: string,
      cancelledRef?: { current: boolean },
      options?: { force?: boolean }
    ) => {
      if (
        quotaPausedRef.current ||
        (!options?.force && isFirestoreQuotaCooldownActive()) ||
        (typeof navigator !== 'undefined' && !navigator.onLine)
      ) {
        return;
      }

      const secondarySyncKey = `mido_secondary_sync_at_v1_${uid}`;
      const lastSecondaryMs = (() => {
        try {
          const raw = window.localStorage.getItem(secondarySyncKey);
          return raw ? Number(raw) : null;
        } catch {
          return null;
        }
      })();
      const shouldHitServer = shouldFetchSecondaryFromServer(lastSecondaryMs, {
        force: options?.force,
      });

      const fetchCollectionCacheFirst = async (
        q: ReturnType<typeof query>,
        hasLocalMirror: boolean
      ) => {
        if (!shouldHitServer) {
          try {
            const cached = await getDocsFromCache(q);
            if (!cached.empty || hasLocalMirror) {
              return cached;
            }
          } catch {
            // Fall through to server read if cache is unavailable
          }
        }
        return getDocs(q);
      };

      const fetchSharedOrOwned = async (
        colName: string,
        maxRows: number,
        hasLocalMirror: boolean
      ) => {
        try {
          return await fetchCollectionCacheFirst(
            query(collection(db, colName), limit(maxRows)),
            hasLocalMirror
          );
        } catch (err) {
          if (isFirestorePermissionDeniedError(err)) {
            return await fetchCollectionCacheFirst(
              query(collection(db, colName), where('ownerId', '==', uid), limit(maxRows)),
              hasLocalMirror
            );
          }
          throw err;
        }
      };

      // Read settings first so a quota/429 failure short-circuits remaining reads immediately.
      let activeSettingsPath = 'settings/mido_shop_shared';
      try {
        let snap;
        let usedSharedSettings = false;
        let fallbackToOwnerDoc = false;
        try {
          const sharedSnap = await getDoc(doc(db, 'settings', 'mido_shop_shared'));
          if (cancelledRef?.current) return;
          settingsDocIdRef.current = 'mido_shop_shared';
          usedSharedSettings = sharedSnap.exists();
          if (usedSharedSettings) {
            snap = sharedSnap;
          } else {
            activeSettingsPath = `settings/${uid}`;
            snap = await getDoc(doc(db, 'settings', uid));
          }
        } catch (sharedErr) {
          if (!isFirestorePermissionDeniedError(sharedErr)) {
            throw sharedErr;
          }
          // Older owner-isolated Firestore rules are still deployed; fall back transparently to settings/{uid}.
          fallbackToOwnerDoc = true;
          settingsDocIdRef.current = uid;
          activeSettingsPath = `settings/${uid}`;
          snap = await getDoc(doc(db, 'settings', uid));
        }
        if (cancelledRef?.current) return;
        if (!snap.metadata.fromCache) {
          markSyncSuccess();
        }
        settingsExistsOnServerRef.current = fallbackToOwnerDoc ? snap.exists() : usedSharedSettings;
        if (snap.exists()) {
          const d = snap.data();
          settingsCreatedAtRef.current =
            usedSharedSettings || fallbackToOwnerDoc ? (d.createdAt ?? null) : null;
          const savedUrl = sanitizeWebsiteUrl(d.websiteUrl);
          const currentLocal = settingsRef.current;
          setSettings({
            shopName: String(d.shopName || 'Mido Optics').slice(0, 80),
            autoWhatsApp: typeof d.autoWhatsApp === 'boolean' ? d.autoWhatsApp : true,
            waTemplate: resolveUpgradedWaTemplate(d.waTemplate),
            readyWaTemplate: resolveUpgradedReadyWaTemplate(d.readyWaTemplate),
            feedbackWaTemplate: String(
              d.feedbackWaTemplate || DEFAULT_FEEDBACK_WA_TEMPLATE
            ).slice(0, 600),
            birthdayWaTemplate: String(
              d.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE
            ).slice(0, 600),
            publicBaseUrl: String(d.publicBaseUrl || '').trim().slice(0, 200),
            trackingPortalUrl: resolveEffectiveTrackingPortalUrl(d.trackingPortalUrl),
            websiteUrl: savedUrl || DEFAULT_STOREFRONT_WEBSITE_URL,
            linktreeUrl: sanitizeLinktreeUrl(d.linktreeUrl),
            autoTransferWebOrdersToWhatsApp:
              typeof d.autoTransferWebOrdersToWhatsApp === 'boolean'
                ? d.autoTransferWebOrdersToWhatsApp
                : true,
            uiLanguage:
              d.uiLanguage === 'en' || d.uiLanguage === 'ar'
                ? d.uiLanguage
                : currentLocal.uiLanguage || 'ar',
            examRenewalEnabled:
              typeof d.examRenewalEnabled === 'boolean'
                ? d.examRenewalEnabled
                : currentLocal.examRenewalEnabled ?? true,
            examRenewalMonths:
              typeof d.examRenewalMonths === 'number'
                ? Math.min(60, Math.max(1, d.examRenewalMonths))
                : currentLocal.examRenewalMonths ?? 12,
            renewalWaTemplate: String(
              d.renewalWaTemplate || currentLocal.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE
            ).slice(0, 600),
            winbackEnabled:
              typeof d.winbackEnabled === 'boolean'
                ? d.winbackEnabled
                : currentLocal.winbackEnabled ?? true,
            winbackInactiveMonths:
              typeof d.winbackInactiveMonths === 'number'
                ? Math.min(60, Math.max(1, d.winbackInactiveMonths))
                : currentLocal.winbackInactiveMonths ?? 6,
            winbackWaTemplate: String(
              d.winbackWaTemplate || currentLocal.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE
            ).slice(0, 600),
            referralEnabled:
              typeof d.referralEnabled === 'boolean'
                ? d.referralEnabled
                : currentLocal.referralEnabled ?? true,
            referralDiscountAmount:
              typeof d.referralDiscountAmount === 'number'
                ? Math.max(0, d.referralDiscountAmount)
                : currentLocal.referralDiscountAmount ?? 50,
            referralDiscountPercent:
              typeof d.referralDiscountPercent === 'number'
                ? Math.min(100, Math.max(0, d.referralDiscountPercent))
                : currentLocal.referralDiscountPercent ?? 0,
            referralPointsReward:
              typeof d.referralPointsReward === 'number'
                ? Math.max(0, d.referralPointsReward)
                : currentLocal.referralPointsReward ?? 100,
            referralWaTemplate: String(
              d.referralWaTemplate || currentLocal.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE
            ).slice(0, 600),
            lensSuggestionEnabled:
              typeof d.lensSuggestionEnabled === 'boolean'
                ? d.lensSuggestionEnabled
                : currentLocal.lensSuggestionEnabled ?? true,
            phoneValidationEnabled:
              typeof d.phoneValidationEnabled === 'boolean'
                ? d.phoneValidationEnabled
                : currentLocal.phoneValidationEnabled ?? true,
            quickSearchEnabled:
              typeof d.quickSearchEnabled === 'boolean'
                ? d.quickSearchEnabled
                : currentLocal.quickSearchEnabled ?? true,
            qrQuickDeliverEnabled:
              typeof d.qrQuickDeliverEnabled === 'boolean'
                ? d.qrQuickDeliverEnabled
                : currentLocal.qrQuickDeliverEnabled ?? true,
          });
        }
      } catch (err) {
        handleListenerFailure(err, OperationType.GET, activeSettingsPath);
        if (quotaPausedRef.current || cancelledRef?.current) return;
      }

      if (quotaPausedRef.current || cancelledRef?.current) return;

      const loadPrices = async () => {
        try {
          const snapshot = await fetchSharedOrOwned(
            'prices',
            300,
            readLocalPriceItems().length > 0
          );
          if (cancelledRef?.current) return;
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }
          const serverPrices: PriceItem[] = [];
          const nextKnownPrices = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizePriceItem(docSnap.data());
            if (normalized) {
              serverPrices.push(normalized);
              nextKnownPrices.add(normalized.id);
            }
          }
          knownServerPriceIds.current = nextKnownPrices;

          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: true,
              serverCount: serverPrices.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyPrices = readLocalPriceItems().filter(
              (item) => !item.ownerId || item.ownerId === 'local' || item.ownerId === uid
            );
            if (localOnlyPrices.length > 0) {
              setPendingPriceOps((prev) => {
                const existingPriceIds = new Set(prev.map((p) => p.priceId));
                const additions: PendingPriceSyncOp[] = localOnlyPrices
                  .filter((item) => !existingPriceIds.has(item.id))
                  .map((item) => ({
                    id: `migrate_price_${item.id}_${Date.now()}`,
                    type: 'upsert',
                    priceId: item.id,
                    item: { ...item, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }

          const currentPendingPrices = readPendingPriceOps();
          const pendingDeletes = new Set(
            currentPendingPrices.filter((op) => op.type === 'delete').map((op) => op.priceId)
          );
          const pendingUpserts = new Map<string, PriceItem>();
          for (const op of currentPendingPrices) {
            if (op.type === 'upsert' && op.item) {
              pendingUpserts.set(op.priceId, op.item);
            }
          }

          const mergedPrices = new Map<string, PriceItem>();
          for (const item of serverPrices) {
            if (!pendingDeletes.has(item.id)) {
              mergedPrices.set(item.id, item);
            }
          }
          for (const [id, item] of pendingUpserts.entries()) {
            mergedPrices.set(id, item);
          }

          setPriceItems(
            Array.from(mergedPrices.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs)
          );
        } catch (err) {
          handleListenerFailure(err, OperationType.LIST, 'prices');
        }
      };

      const loadWebProducts = async () => {
        try {
          const snapshot = await fetchSharedOrOwned(
            'webProducts',
            250,
            readLocalWebProducts().length > 0
          );
          if (cancelledRef?.current) return;
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }
          const serverProducts: WebProduct[] = [];
          const nextKnownProducts = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeWebProduct(docSnap.data());
            if (normalized) {
              serverProducts.push(normalized);
              nextKnownProducts.add(normalized.id);
            }
          }
          knownServerWebProductIds.current = nextKnownProducts;

          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: true,
              serverCount: serverProducts.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyProducts = readLocalWebProducts().filter(
              (item) => !item.ownerId || item.ownerId === 'local' || item.ownerId === uid
            );
            if (localOnlyProducts.length > 0) {
              setPendingWebProductOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.productId));
                const additions: PendingWebProductSyncOp[] = localOnlyProducts
                  .filter((item) => !existingIds.has(item.id))
                  .map((item) => ({
                    id: `migrate_wp_${item.id}_${Date.now()}`,
                    type: 'upsert',
                    productId: item.id,
                    product: { ...item, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }

          const currentPendingProducts = readPendingWebProductOps();
          const pendingDeletes = new Set(
            currentPendingProducts.filter((op) => op.type === 'delete').map((op) => op.productId)
          );
          const pendingUpserts = new Map<string, WebProduct>();
          for (const op of currentPendingProducts) {
            if (op.type === 'upsert' && op.product) {
              pendingUpserts.set(op.productId, op.product);
            }
          }

          const mergedProducts = new Map<string, WebProduct>();
          for (const item of serverProducts) {
            if (!pendingDeletes.has(item.id)) {
              mergedProducts.set(item.id, item);
            }
          }
          for (const [id, item] of pendingUpserts.entries()) {
            mergedProducts.set(id, item);
          }

          setWebProducts(
            Array.from(mergedProducts.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs)
          );
        } catch (err) {
          handleListenerFailure(err, OperationType.LIST, 'webProducts');
        }
      };

      const loadOrderFeedbacks = async () => {
        try {
          const snapshot = await fetchSharedOrOwned('orderFeedback', 300, true);
          if (cancelledRef?.current) return;
          const serverFeedbacks: OrderFeedbackRecord[] = [];
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeOrderFeedbackRecord(docSnap.data());
            if (normalized) {
              serverFeedbacks.push(normalized);
            }
          }
          const fromServer = !snapshot.metadata.fromCache;
          setOrderFeedbacks((prev) => {
            const merged = new Map<string, OrderFeedbackRecord>();
            for (const localItem of prev) {
              if (!fromServer || !localItem.ownerId) {
                merged.set(localItem.tok, localItem);
              }
            }
            for (const srv of serverFeedbacks) {
              merged.set(srv.tok, srv);
            }
            return Array.from(merged.values()).sort(
              (a, b) => b.submittedAtMs - a.submittedAtMs
            );
          });
        } catch (err) {
          appendSyncErrorLog({
            source: 'listener',
            operationType: OperationType.LIST,
            path: 'orderFeedback',
            error: err,
          });
        }
      };

      const loadCustomerProfiles = async () => {
        try {
          const snapshot = await fetchSharedOrOwned(
            'customerProfiles',
            500,
            readLocalCustomerProfiles().length > 0
          );
          if (cancelledRef?.current) return;
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }
          const serverProfiles: CustomerProfile[] = [];
          const nextKnownProfiles = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeCustomerProfile(docSnap.data());
            if (normalized) {
              serverProfiles.push(normalized);
              nextKnownProfiles.add(normalized.id);
            }
          }
          knownServerProfileIds.current = nextKnownProfiles;

          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: true,
              serverCount: serverProfiles.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyProfiles = readLocalCustomerProfiles().filter(
              (p) => !p.ownerId || p.ownerId === 'local' || p.ownerId === uid
            );
            if (localOnlyProfiles.length > 0) {
              setPendingProfileOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.profileId));
                const additions: PendingCustomerProfileSyncOp[] = localOnlyProfiles
                  .filter((p) => !existingIds.has(p.id))
                  .map((p) => ({
                    id: `migrate_cp_${p.id}_${Date.now()}`,
                    type: 'upsert',
                    profileId: p.id,
                    profile: { ...p, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }

          const currentPendingProfiles = readPendingCustomerProfileOps();
          const pendingDeletes = new Set(
            currentPendingProfiles.filter((op) => op.type === 'delete').map((op) => op.profileId)
          );
          const pendingUpserts = new Map<string, CustomerProfile>();
          for (const op of currentPendingProfiles) {
            if (op.type === 'upsert' && op.profile) {
              pendingUpserts.set(op.profileId, op.profile);
            }
          }

          const mergedProfiles = new Map<string, CustomerProfile>();
          for (const item of serverProfiles) {
            if (!pendingDeletes.has(item.id)) {
              mergedProfiles.set(item.id, item);
            }
          }
          for (const [id, item] of pendingUpserts.entries()) {
            mergedProfiles.set(id, item);
          }

          setPersistedProfiles(
            Array.from(mergedProfiles.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs)
          );
        } catch (err) {
          handleListenerFailure(err, OperationType.LIST, 'customerProfiles');
        }
      };

      const loadFamilies = async () => {
        try {
          const snapshot = await fetchSharedOrOwned(
            'families',
            300,
            readLocalFamilies().length > 0
          );
          if (cancelledRef?.current) return;
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }
          const serverFamilies: FamilyGroup[] = [];
          const nextKnownFamilies = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeFamilyGroup(docSnap.data());
            if (normalized) {
              serverFamilies.push(normalized);
              nextKnownFamilies.add(normalized.id);
            }
          }
          knownServerFamilyIds.current = nextKnownFamilies;

          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: true,
              serverCount: serverFamilies.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyFamilies = readLocalFamilies().filter(
              (f) => !f.ownerId || f.ownerId === 'local' || f.ownerId === uid
            );
            if (localOnlyFamilies.length > 0) {
              setPendingFamilyOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.familyId));
                const additions: PendingFamilySyncOp[] = localOnlyFamilies
                  .filter((f) => !existingIds.has(f.id))
                  .map((f) => ({
                    id: `migrate_fam_${f.id}_${Date.now()}`,
                    type: 'upsert',
                    familyId: f.id,
                    family: { ...f, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }

          const currentPendingFamilies = readPendingFamilyOps();
          const pendingDeletes = new Set(
            currentPendingFamilies.filter((op) => op.type === 'delete').map((op) => op.familyId)
          );
          const pendingUpserts = new Map<string, FamilyGroup>();
          for (const op of currentPendingFamilies) {
            if (op.type === 'upsert' && op.family) {
              pendingUpserts.set(op.familyId, op.family);
            }
          }

          const mergedFamilies = new Map<string, FamilyGroup>();
          for (const item of serverFamilies) {
            if (!pendingDeletes.has(item.id)) {
              mergedFamilies.set(item.id, item);
            }
          }
          for (const [id, item] of pendingUpserts.entries()) {
            mergedFamilies.set(id, item);
          }

          setFamilies(
            Array.from(mergedFamilies.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs)
          );
        } catch (err) {
          handleListenerFailure(err, OperationType.LIST, 'families');
        }
      };

      await Promise.allSettled([
        loadPrices(),
        loadWebProducts(),
        loadOrderFeedbacks(),
        loadCustomerProfiles(),
        loadFamilies(),
      ]);
      if (shouldHitServer && !quotaPausedRef.current && !cancelledRef?.current) {
        try {
          window.localStorage.setItem(secondarySyncKey, String(Date.now()));
        } catch {
          // ignore storage errors
        }
      }
    },
    [appendSyncErrorLog, handleListenerFailure, markSyncSuccess]
  );

  // Attach real-time Firestore listeners once authenticated (high-churn collections only)
  useEffect(() => {
    if (!authReady || !listenerUserUid || !listenerEmailVerified) {
      knownServerCustomerIds.current.clear();
      knownServerProfileIds.current.clear();
      knownServerFamilyIds.current.clear();
      knownServerPriceIds.current.clear();
      knownServerRepairIds.current.clear();
      knownServerWebProductIds.current.clear();
      settingsDocIdRef.current = 'mido_shop_shared';
      settingsExistsOnServerRef.current = null;
      settingsCreatedAtRef.current = null;
      setFirestorePendingWrites(false);
      return;
    }

    if (isFirestoreQuotaCooldownActive()) {
      quotaPausedRef.current = true;
      return;
    }

    const uid = listenerUserUid;
    const cancelledRef = { current: false };
    let unsubCustomers = () => {};
    let unsubRepairs = () => {};
    let unsubWebOrders = () => {};
    let unsubSettings = () => {};
    let unsubPrices = () => {};
    let unsubWebProducts = () => {};
    let unsubOrderFeedback = () => {};
    let unsubProfiles = () => {};
    let unsubFamilies = () => {};
    const stopAllListenersOnQuota = (err: unknown) => {
      if (isFirestoreQuotaError(err)) {
        try {
          unsubCustomers();
          unsubRepairs();
          unsubWebOrders();
          unsubSettings();
          unsubPrices();
          unsubWebProducts();
          unsubOrderFeedback();
          unsubProfiles();
          unsubFamilies();
        } catch {
          // ignore cleanup errors
        }
      }
    };

    const attachCustomersListener = (useOwnedFilter: boolean) => {
      const q = useOwnedFilter
        ? query(collection(db, 'customers'), where('ownerId', '==', uid), limit(500))
        : query(collection(db, 'customers'), limit(500));
      let isFirstSnapshot = true;

      unsubCustomers = onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snapshot) => {
          setFirestorePendingWrites(snapshot.metadata.hasPendingWrites);
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }

          const serverList: CustomerRecord[] = [];
          const nextKnown = new Set<string>();

          for (const docSnap of snapshot.docs) {
            const normalized = normalizeCustomerRecord(docSnap.data());
            if (normalized) {
              serverList.push(normalized);
              nextKnown.add(normalized.id);
            }
          }

          knownServerCustomerIds.current = nextKnown;

          // If cloud is genuinely empty on first server-confirmed snapshot and device has local records, queue them for upload!
          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot,
              serverCount: serverList.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnly = readLocalCustomers().filter(
              (c) => !c.ownerId || c.ownerId === 'local' || c.ownerId === uid
            );
            if (localOnly.length > 0) {
              isFirstSnapshot = false;
              applyPendingOpsUpdate((prev) => {
                const existingCustIds = new Set(prev.map((p) => p.customerId));
                const additions: PendingSyncOp[] = localOnly
                  .filter((c) => !existingCustIds.has(c.id))
                  .map((c) => ({
                    id: `migrate_${c.id}_${Date.now()}`,
                    type: 'upsert',
                    customerId: c.id,
                    record: { ...c, ownerId: uid },
                    tok: c.tok,
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstSnapshot = false;
          }

          releaseConfirmedInFlightEntries({
            inFlightUpserts: inFlightCustomerUpsertsRef.current,
            serverList,
            snapshotFromCache: snapshot.metadata.fromCache,
            snapshotHasPendingWrites: snapshot.metadata.hasPendingWrites,
            matchesServer: customerSyncRecordsMatch,
          });

          // Merge any un-flushed local pending operations AND active in-flight optimistic updates
          // on top of the Firestore snapshot so stages and deliveries never revert mid-sync.
          const currentPending = pendingOpsRef.current;
          const pendingDeletes = new Set(
            currentPending.filter((op) => op.type === 'delete').map((op) => op.customerId)
          );
          const pendingUpserts = new Map<string, CustomerRecord>();
          for (const op of currentPending) {
            if (
              op.type === 'upsert' &&
              op.record &&
              (!op.id.startsWith('migrate_') ||
                !op.record.ownerId ||
                op.record.ownerId === 'local' ||
                op.record.ownerId === uid)
            ) {
              pendingUpserts.set(op.customerId, op.record);
            }
          }

          const sorted = mergeSnapshotWithPendingAndInFlight<CustomerRecord>({
            serverList,
            pendingDeletes,
            pendingUpserts,
            inFlightUpserts: inFlightCustomerUpsertsRef.current,
            sortFn: (a, b) => Date.parse(b.date) - Date.parse(a.date),
          });
          applyCustomersUpdate(sorted);
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubCustomers();
            attachCustomersListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'customers');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachCustomersListener(false);

    const attachRepairsListener = (useOwnedFilter: boolean) => {
      const repairsQuery = useOwnedFilter
        ? query(collection(db, 'repairs'), where('ownerId', '==', uid), limit(300))
        : query(collection(db, 'repairs'), limit(300));
      let isFirstRepairSnapshot = true;

      unsubRepairs = onSnapshot(
        repairsQuery,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }
          const serverRepairs: RepairRecord[] = [];
          const nextKnownRepairs = new Set<string>();

          for (const docSnap of snapshot.docs) {
            const normalized = normalizeRepairRecord(docSnap.data());
            if (normalized) {
              serverRepairs.push(normalized);
              nextKnownRepairs.add(normalized.id);
            }
          }

          knownServerRepairIds.current = nextKnownRepairs;

          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: isFirstRepairSnapshot,
              serverCount: serverRepairs.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyRepairs = readLocalRepairs().filter(
              (r) => !r.ownerId || r.ownerId === 'local' || r.ownerId === uid
            );
            if (localOnlyRepairs.length > 0) {
              isFirstRepairSnapshot = false;
              applyPendingRepairOpsUpdate((prev) => {
                const existingRepairIds = new Set(prev.map((p) => p.repairId));
                const additions: PendingRepairSyncOp[] = localOnlyRepairs
                  .filter((r) => !existingRepairIds.has(r.id))
                  .map((r) => ({
                    id: `migrate_rep_${r.id}_${Date.now()}`,
                    type: 'upsert',
                    repairId: r.id,
                    record: { ...r, ownerId: uid },
                    tok: r.tok,
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstRepairSnapshot = false;
          }

          releaseConfirmedInFlightEntries({
            inFlightUpserts: inFlightRepairUpsertsRef.current,
            serverList: serverRepairs,
            snapshotFromCache: snapshot.metadata.fromCache,
            snapshotHasPendingWrites: snapshot.metadata.hasPendingWrites,
            matchesServer: repairSyncRecordsMatch,
          });

          const currentPendingRepairs = pendingRepairOpsRef.current;
          const pendingDeletes = new Set(
            currentPendingRepairs.filter((op) => op.type === 'delete').map((op) => op.repairId)
          );
          const pendingUpserts = new Map<string, RepairRecord>();
          for (const op of currentPendingRepairs) {
            if (
              op.type === 'upsert' &&
              op.record &&
              (!op.id.startsWith('migrate_') ||
                !op.record.ownerId ||
                op.record.ownerId === 'local' ||
                op.record.ownerId === uid)
            ) {
              pendingUpserts.set(op.repairId, op.record);
            }
          }

          const sortedRepairs = mergeSnapshotWithPendingAndInFlight<RepairRecord>({
            serverList: serverRepairs,
            pendingDeletes,
            pendingUpserts,
            inFlightUpserts: inFlightRepairUpsertsRef.current,
            sortFn: (a, b) => Date.parse(b.date) - Date.parse(a.date),
          });
          applyRepairsUpdate(sortedRepairs);
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubRepairs();
            attachRepairsListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'repairs');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachRepairsListener(false);

    const attachWebOrdersListener = (useOwnedFilter: boolean) => {
      const webOrdersQuery = useOwnedFilter
        ? query(collection(db, 'webOrders'), where('ownerId', '==', uid), limit(250))
        : query(collection(db, 'webOrders'), limit(250));
      let isFirstWebOrderSnapshot = true;

      unsubWebOrders = onSnapshot(
        webOrdersQuery,
        (snapshot) => {
          if (!snapshot.metadata.fromCache) {
            markSyncSuccess();
          }
          const serverOrders: WebOrder[] = [];
          const nextKnownOrders = new Set<string>();

          for (const docSnap of snapshot.docs) {
            const normalized = normalizeWebOrder(docSnap.data(), 'webhook');
            if (normalized) {
              serverOrders.push(normalized);
              nextKnownOrders.add(normalized.id);
            }
          }

          knownServerWebOrderIds.current = nextKnownOrders;

          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: isFirstWebOrderSnapshot,
              serverCount: serverOrders.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyOrders = readLocalWebOrders().filter(
              (item) => !item.ownerId || item.ownerId === 'local' || item.ownerId === uid
            );
            if (localOnlyOrders.length > 0) {
              isFirstWebOrderSnapshot = false;
              setPendingWebOrderOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.orderId));
                const additions: PendingWebOrderSyncOp[] = localOnlyOrders
                  .filter((item) => !existingIds.has(item.id))
                  .map((item) => ({
                    id: `migrate_wo_${item.id}_${Date.now()}`,
                    type: 'upsert',
                    orderId: item.id,
                    order: { ...item, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstWebOrderSnapshot = false;
          }

          const currentPendingOrders = readPendingWebOrderOps();
          const pendingDeletes = new Set(
            currentPendingOrders.filter((op) => op.type === 'delete').map((op) => op.orderId)
          );
          const pendingUpserts = new Map<string, WebOrder>();
          for (const op of currentPendingOrders) {
            if (op.type === 'upsert' && op.order) {
              pendingUpserts.set(op.orderId, op.order);
            }
          }

          const mergedOrders = new Map<string, WebOrder>();
          for (const item of serverOrders) {
            if (!pendingDeletes.has(item.id)) {
              mergedOrders.set(item.id, item);
            }
          }
          for (const [id, item] of pendingUpserts.entries()) {
            mergedOrders.set(id, item);
          }

          setWebOrders(
            Array.from(mergedOrders.values()).sort((a, b) => b.createdAtMs - a.createdAtMs)
          );
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubWebOrders();
            attachWebOrdersListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'webOrders');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachWebOrdersListener(false);

    // Real-time shared settings listener (1 document — instant sync across all authorized accounts)
    const attachSettingsListener = (targetDocId: string) => {
      unsubSettings = onSnapshot(
        doc(db, 'settings', targetDocId),
        (snap) => {
          if (!snap.metadata.fromCache) {
            markSyncSuccess();
          }
          settingsDocIdRef.current = targetDocId;
          settingsExistsOnServerRef.current = snap.exists();
          if (!snap.exists()) {
            settingsCreatedAtRef.current = null;
            return;
          }
          const d = snap.data();
          settingsCreatedAtRef.current = d.createdAt ?? null;
          const savedUrl = sanitizeWebsiteUrl(d.websiteUrl);
          const currentLocal = settingsRef.current;
          setSettings({
            shopName: String(d.shopName || 'Mido Optics').slice(0, 80),
            autoWhatsApp: typeof d.autoWhatsApp === 'boolean' ? d.autoWhatsApp : true,
            waTemplate: resolveUpgradedWaTemplate(d.waTemplate),
            readyWaTemplate: resolveUpgradedReadyWaTemplate(d.readyWaTemplate),
            feedbackWaTemplate: String(
              d.feedbackWaTemplate || DEFAULT_FEEDBACK_WA_TEMPLATE
            ).slice(0, 600),
            birthdayWaTemplate: String(
              d.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE
            ).slice(0, 600),
            publicBaseUrl: String(d.publicBaseUrl || '').trim().slice(0, 200),
            trackingPortalUrl: resolveEffectiveTrackingPortalUrl(d.trackingPortalUrl),
            websiteUrl: savedUrl || DEFAULT_STOREFRONT_WEBSITE_URL,
            linktreeUrl: sanitizeLinktreeUrl(d.linktreeUrl),
            autoTransferWebOrdersToWhatsApp:
              typeof d.autoTransferWebOrdersToWhatsApp === 'boolean'
                ? d.autoTransferWebOrdersToWhatsApp
                : true,
            uiLanguage:
              d.uiLanguage === 'en' || d.uiLanguage === 'ar'
                ? d.uiLanguage
                : currentLocal.uiLanguage || 'ar',
            examRenewalEnabled:
              typeof d.examRenewalEnabled === 'boolean'
                ? d.examRenewalEnabled
                : currentLocal.examRenewalEnabled ?? true,
            examRenewalMonths:
              typeof d.examRenewalMonths === 'number'
                ? Math.min(60, Math.max(1, d.examRenewalMonths))
                : currentLocal.examRenewalMonths ?? 12,
            renewalWaTemplate: String(
              d.renewalWaTemplate || currentLocal.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE
            ).slice(0, 600),
            winbackEnabled:
              typeof d.winbackEnabled === 'boolean'
                ? d.winbackEnabled
                : currentLocal.winbackEnabled ?? true,
            winbackInactiveMonths:
              typeof d.winbackInactiveMonths === 'number'
                ? Math.min(60, Math.max(1, d.winbackInactiveMonths))
                : currentLocal.winbackInactiveMonths ?? 6,
            winbackWaTemplate: String(
              d.winbackWaTemplate || currentLocal.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE
            ).slice(0, 600),
            referralEnabled:
              typeof d.referralEnabled === 'boolean'
                ? d.referralEnabled
                : currentLocal.referralEnabled ?? true,
            referralDiscountAmount:
              typeof d.referralDiscountAmount === 'number'
                ? Math.max(0, d.referralDiscountAmount)
                : currentLocal.referralDiscountAmount ?? 50,
            referralDiscountPercent:
              typeof d.referralDiscountPercent === 'number'
                ? Math.min(100, Math.max(0, d.referralDiscountPercent))
                : currentLocal.referralDiscountPercent ?? 0,
            referralPointsReward:
              typeof d.referralPointsReward === 'number'
                ? Math.max(0, d.referralPointsReward)
                : currentLocal.referralPointsReward ?? 100,
            referralWaTemplate: String(
              d.referralWaTemplate || currentLocal.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE
            ).slice(0, 600),
            lensSuggestionEnabled:
              typeof d.lensSuggestionEnabled === 'boolean'
                ? d.lensSuggestionEnabled
                : currentLocal.lensSuggestionEnabled ?? true,
            phoneValidationEnabled:
              typeof d.phoneValidationEnabled === 'boolean'
                ? d.phoneValidationEnabled
                : currentLocal.phoneValidationEnabled ?? true,
            quickSearchEnabled:
              typeof d.quickSearchEnabled === 'boolean'
                ? d.quickSearchEnabled
                : currentLocal.quickSearchEnabled ?? true,
            qrQuickDeliverEnabled:
              typeof d.qrQuickDeliverEnabled === 'boolean'
                ? d.qrQuickDeliverEnabled
                : currentLocal.qrQuickDeliverEnabled ?? true,
          });
        },
        (err) => {
          if (
            targetDocId === 'mido_shop_shared' &&
            isFirestorePermissionDeniedError(err) &&
            !cancelledRef.current
          ) {
            unsubSettings();
            attachSettingsListener(uid);
            return;
          }
          handleListenerFailure(err, OperationType.GET, `settings/${targetDocId}`);
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachSettingsListener('mido_shop_shared');

    const attachPricesListener = (useOwnedFilter: boolean) => {
      const pricesQ = useOwnedFilter
        ? query(collection(db, 'prices'), where('ownerId', '==', uid), limit(300))
        : query(collection(db, 'prices'), limit(300));
      let isFirstPrices = true;
      unsubPrices = onSnapshot(
        pricesQ,
        (snapshot) => {
          if (!snapshot.metadata.fromCache) markSyncSuccess();
          const serverPrices: PriceItem[] = [];
          const nextKnownPrices = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizePriceItem(docSnap.data());
            if (normalized) {
              serverPrices.push(normalized);
              nextKnownPrices.add(normalized.id);
            }
          }
          knownServerPriceIds.current = nextKnownPrices;
          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: isFirstPrices,
              serverCount: serverPrices.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyPrices = readLocalPriceItems().filter(
              (item) => !item.ownerId || item.ownerId === 'local' || item.ownerId === uid
            );
            if (localOnlyPrices.length > 0) {
              isFirstPrices = false;
              setPendingPriceOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.priceId));
                const additions: PendingPriceSyncOp[] = localOnlyPrices
                  .filter((item) => !existingIds.has(item.id))
                  .map((item) => ({
                    id: `migrate_price_${item.id}_${Date.now()}`,
                    type: 'upsert',
                    priceId: item.id,
                    item: { ...item, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstPrices = false;
          }
          const pending = readPendingPriceOps();
          const pendingDeletes = new Set(pending.filter((op) => op.type === 'delete').map((op) => op.priceId));
          const merged = new Map<string, PriceItem>();
          for (const item of serverPrices) {
            if (!pendingDeletes.has(item.id)) merged.set(item.id, item);
          }
          for (const op of pending) {
            if (op.type === 'upsert' && op.item) merged.set(op.priceId, op.item);
          }
          setPriceItems(Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubPrices();
            attachPricesListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'prices');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachPricesListener(false);

    const attachWebProductsListener = (useOwnedFilter: boolean) => {
      const wpQ = useOwnedFilter
        ? query(collection(db, 'webProducts'), where('ownerId', '==', uid), limit(250))
        : query(collection(db, 'webProducts'), limit(250));
      let isFirstWp = true;
      unsubWebProducts = onSnapshot(
        wpQ,
        (snapshot) => {
          if (!snapshot.metadata.fromCache) markSyncSuccess();
          const serverProducts: WebProduct[] = [];
          const nextKnownProducts = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeWebProduct(docSnap.data());
            if (normalized) {
              serverProducts.push(normalized);
              nextKnownProducts.add(normalized.id);
            }
          }
          knownServerWebProductIds.current = nextKnownProducts;
          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: isFirstWp,
              serverCount: serverProducts.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyProducts = readLocalWebProducts().filter(
              (item) => !item.ownerId || item.ownerId === 'local' || item.ownerId === uid
            );
            if (localOnlyProducts.length > 0) {
              isFirstWp = false;
              setPendingWebProductOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.productId));
                const additions: PendingWebProductSyncOp[] = localOnlyProducts
                  .filter((item) => !existingIds.has(item.id))
                  .map((item) => ({
                    id: `migrate_wp_${item.id}_${Date.now()}`,
                    type: 'upsert',
                    productId: item.id,
                    product: { ...item, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstWp = false;
          }
          const pending = readPendingWebProductOps();
          const pendingDeletes = new Set(pending.filter((op) => op.type === 'delete').map((op) => op.productId));
          const merged = new Map<string, WebProduct>();
          for (const item of serverProducts) {
            if (!pendingDeletes.has(item.id)) merged.set(item.id, item);
          }
          for (const op of pending) {
            if (op.type === 'upsert' && op.product) merged.set(op.productId, op.product);
          }
          setWebProducts(Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubWebProducts();
            attachWebProductsListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'webProducts');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachWebProductsListener(false);

    const attachOrderFeedbackListener = (useOwnedFilter: boolean) => {
      const fbQ = useOwnedFilter
        ? query(collection(db, 'orderFeedback'), where('ownerId', '==', uid), limit(300))
        : query(collection(db, 'orderFeedback'), limit(300));
      unsubOrderFeedback = onSnapshot(
        fbQ,
        (snapshot) => {
          const serverFeedbacks: OrderFeedbackRecord[] = [];
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeOrderFeedbackRecord(docSnap.data());
            if (normalized) serverFeedbacks.push(normalized);
          }
          const fromServer = !snapshot.metadata.fromCache;
          setOrderFeedbacks((prev) => {
            const merged = new Map<string, OrderFeedbackRecord>();
            for (const localItem of prev) {
              if (!fromServer || !localItem.ownerId) {
                merged.set(localItem.tok, localItem);
              }
            }
            for (const srv of serverFeedbacks) merged.set(srv.tok, srv);
            return Array.from(merged.values()).sort((a, b) => b.submittedAtMs - a.submittedAtMs);
          });
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubOrderFeedback();
            attachOrderFeedbackListener(true);
            return;
          }
          appendSyncErrorLog({
            source: 'listener',
            operationType: OperationType.LIST,
            path: 'orderFeedback',
            error: err,
          });
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachOrderFeedbackListener(false);

    const attachProfilesListener = (useOwnedFilter: boolean) => {
      const profQ = useOwnedFilter
        ? query(collection(db, 'customerProfiles'), where('ownerId', '==', uid), limit(500))
        : query(collection(db, 'customerProfiles'), limit(500));
      let isFirstProfiles = true;
      unsubProfiles = onSnapshot(
        profQ,
        (snapshot) => {
          if (!snapshot.metadata.fromCache) markSyncSuccess();
          const serverProfiles: CustomerProfile[] = [];
          const nextKnown = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeCustomerProfile(docSnap.data());
            if (normalized) {
              serverProfiles.push(normalized);
              nextKnown.add(normalized.id);
            }
          }
          knownServerProfileIds.current = nextKnown;
          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: isFirstProfiles,
              serverCount: serverProfiles.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyProfiles = readLocalCustomerProfiles().filter(
              (p) => !p.ownerId || p.ownerId === 'local' || p.ownerId === uid
            );
            if (localOnlyProfiles.length > 0) {
              isFirstProfiles = false;
              setPendingProfileOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.profileId));
                const additions: PendingCustomerProfileSyncOp[] = localOnlyProfiles
                  .filter((p) => !existingIds.has(p.id))
                  .map((p) => ({
                    id: `migrate_cp_${p.id}_${Date.now()}`,
                    type: 'upsert',
                    profileId: p.id,
                    profile: { ...p, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstProfiles = false;
          }
          const pending = readPendingCustomerProfileOps();
          const pendingDeletes = new Set(pending.filter((op) => op.type === 'delete').map((op) => op.profileId));
          const merged = new Map<string, CustomerProfile>();
          for (const item of serverProfiles) {
            if (!pendingDeletes.has(item.id)) merged.set(item.id, item);
          }
          for (const op of pending) {
            if (op.type === 'upsert' && op.profile) merged.set(op.profileId, op.profile);
          }
          setPersistedProfiles(Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubProfiles();
            attachProfilesListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'customerProfiles');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachProfilesListener(false);

    const attachFamiliesListener = (useOwnedFilter: boolean) => {
      const famQ = useOwnedFilter
        ? query(collection(db, 'families'), where('ownerId', '==', uid), limit(300))
        : query(collection(db, 'families'), limit(300));
      let isFirstFamilies = true;
      unsubFamilies = onSnapshot(
        famQ,
        (snapshot) => {
          if (!snapshot.metadata.fromCache) markSyncSuccess();
          const serverFamilies: FamilyGroup[] = [];
          const nextKnown = new Set<string>();
          for (const docSnap of snapshot.docs) {
            const normalized = normalizeFamilyGroup(docSnap.data());
            if (normalized) {
              serverFamilies.push(normalized);
              nextKnown.add(normalized.id);
            }
          }
          knownServerFamilyIds.current = nextKnown;
          if (
            shouldRunEmptyServerMigration({
              isFirstSnapshot: isFirstFamilies,
              serverCount: serverFamilies.length,
              fromCache: snapshot.metadata.fromCache,
            })
          ) {
            const localOnlyFamilies = readLocalFamilies().filter(
              (f) => !f.ownerId || f.ownerId === 'local' || f.ownerId === uid
            );
            if (localOnlyFamilies.length > 0) {
              isFirstFamilies = false;
              setPendingFamilyOps((prev) => {
                const existingIds = new Set(prev.map((p) => p.familyId));
                const additions: PendingFamilySyncOp[] = localOnlyFamilies
                  .filter((f) => !existingIds.has(f.id))
                  .map((f) => ({
                    id: `migrate_fam_${f.id}_${Date.now()}`,
                    type: 'upsert',
                    familyId: f.id,
                    family: { ...f, ownerId: uid },
                    queuedAt: Date.now(),
                  }));
                return additions.length ? [...prev, ...additions] : prev;
              });
              return;
            }
          }
          if (!snapshot.metadata.fromCache) {
            isFirstFamilies = false;
          }
          const pending = readPendingFamilyOps();
          const pendingDeletes = new Set(pending.filter((op) => op.type === 'delete').map((op) => op.familyId));
          const merged = new Map<string, FamilyGroup>();
          for (const item of serverFamilies) {
            if (!pendingDeletes.has(item.id)) merged.set(item.id, item);
          }
          for (const op of pending) {
            if (op.type === 'upsert' && op.family) merged.set(op.familyId, op.family);
          }
          setFamilies(Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs));
        },
        (err) => {
          if (!useOwnedFilter && isFirestorePermissionDeniedError(err) && !cancelledRef.current) {
            unsubFamilies();
            attachFamiliesListener(true);
            return;
          }
          handleListenerFailure(err, OperationType.LIST, 'families');
          stopAllListenersOnQuota(err);
        }
      );
    };
    attachFamiliesListener(false);

    return () => {
      cancelledRef.current = true;
      unsubCustomers();
      unsubRepairs();
      unsubWebOrders();
      unsubSettings();
      unsubPrices();
      unsubWebProducts();
      unsubOrderFeedback();
      unsubProfiles();
      unsubFamilies();
    };
  }, [
    authReady,
    listenerUserUid,
    listenerEmailVerified,
    listenerReconnectTick,
    appendSyncErrorLog,
    handleListenerFailure,
    markSyncSuccess,
    applyCustomersUpdate,
    applyPendingOpsUpdate,
    applyRepairsUpdate,
    applyPendingRepairOpsUpdate,
  ]);

  const customerProfiles = useMemo(
    () => deriveCustomerProfilesView(persistedProfiles, customers),
    [persistedProfiles, customers]
  );

  const queueOrSyncUpsert = useCallback(
    (record: CustomerRecord) => {
      const nextSeq = (customerSeqRef.current.get(record.id) ?? 0) + 1;
      customerSeqRef.current.set(record.id, nextSeq);
      inFlightCustomerUpsertsRef.current.set(record.id, { seq: nextSeq, record });

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          applyPendingOpsUpdate((prev) => [
            ...prev.filter((op) => op.customerId !== record.id),
            {
              id: `op_${record.id}_${Date.now()}`,
              type: 'upsert',
              customerId: record.id,
              record,
              tok: record.tok,
              queuedAt: Date.now(),
            },
          ]);
          if (inFlightCustomerUpsertsRef.current.get(record.id)?.seq === nextSeq) {
            inFlightCustomerUpsertsRef.current.delete(record.id);
          }
          return;
        }

        // Replace any stale queued op for this customer while starting a fresh serialized sync.
        applyPendingOpsUpdate((prev) => prev.filter((op) => op.customerId !== record.id));

        const prevChain = customerCommitChainsRef.current.get(record.id) ?? Promise.resolve();
        const runTask = prevChain
          .catch(() => {})
          .then(async () => {
            if (shouldSkipSupersededCommit(customerSeqRef.current.get(record.id), nextSeq)) {
              return;
            }
            if (!customersRef.current.some((c) => c.id === record.id)) {
              if (inFlightCustomerUpsertsRef.current.get(record.id)?.seq === nextSeq) {
                inFlightCustomerUpsertsRef.current.delete(record.id);
              }
              return;
            }
            try {
              const committed = await commitUpsertToFirestore(
                record,
                user.uid,
                settingsRef.current.shopName
              );
              const curInFlight = inFlightCustomerUpsertsRef.current.get(record.id);
              if (committed && (committed.id !== record.id || committed.tok !== record.tok)) {
                applyCustomersUpdate((prev) => {
                  const map = new Map<string, CustomerRecord>();
                  for (const c of prev) {
                    const next = c.id === record.id ? committed : c;
                    map.set(next.id, next);
                  }
                  return Array.from(map.values()).sort(
                    (a, b) => Date.parse(b.date) - Date.parse(a.date)
                  );
                });
                if (curInFlight?.seq === nextSeq) {
                  inFlightCustomerUpsertsRef.current.delete(record.id);
                  const freshSeq = (customerSeqRef.current.get(committed.id) ?? 0) + 1;
                  customerSeqRef.current.set(committed.id, freshSeq);
                  inFlightCustomerUpsertsRef.current.set(committed.id, {
                    seq: freshSeq,
                    record: { ...committed, ownerId: user.uid },
                    committedAtMs: Date.now(),
                  });
                }
              } else if (curInFlight?.seq === nextSeq) {
                inFlightCustomerUpsertsRef.current.set(record.id, {
                  seq: nextSeq,
                  record: { ...(committed || record), ownerId: user.uid },
                  committedAtMs: Date.now(),
                });
              }
              recentFailedCustomerRetryAtRef.current.delete(record.id);
              markSyncSuccess();
            } catch (err) {
              if (!shouldSkipSupersededCommit(customerSeqRef.current.get(record.id), nextSeq)) {
                recentFailedCustomerRetryAtRef.current.set(record.id, Date.now());
                if (isFirestorePermissionDeniedError(err)) {
                  permissionPausedRef.current = true;
                }
                if (isFirestoreQuotaError(err)) {
                  quotaPausedRef.current = true;
                }
                setSyncError(
                  isFirestorePermissionDeniedError(err)
                    ? 'صلاحيات الكتابة في Firestore مرفوضة على قاعدة البيانات الحالية (يلزم نشر firestore.rules على المشروع). البيانات محفوظة محلياً.'
                    : err instanceof Error
                      ? err.message
                      : 'تعذر المزامنة'
                );
                appendSyncErrorLog({
                  source: 'firestore',
                  operationType: OperationType.WRITE,
                  path: `customers/${record.id}`,
                  error: err,
                });
                applyPendingOpsUpdate((prev) => [
                  ...prev.filter((op) => op.customerId !== record.id),
                  {
                    id: `op_${record.id}_${Date.now()}`,
                    type: 'upsert',
                    customerId: record.id,
                    record,
                    tok: record.tok,
                    queuedAt: Date.now(),
                  },
                ]);
              }
              if (inFlightCustomerUpsertsRef.current.get(record.id)?.seq === nextSeq) {
                inFlightCustomerUpsertsRef.current.delete(record.id);
              }
            }
          });
        customerCommitChainsRef.current.set(record.id, runTask);
        return;
      }

      // Not signed in yet: store in pending queue so it syncs automatically after sign-in
      applyPendingOpsUpdate((prev) => [
        ...prev.filter((op) => op.customerId !== record.id),
        {
          id: `op_${record.id}_${Date.now()}`,
          type: 'upsert',
          customerId: record.id,
          record,
          tok: record.tok,
          queuedAt: Date.now(),
        },
      ]);
      if (inFlightCustomerUpsertsRef.current.get(record.id)?.seq === nextSeq) {
        inFlightCustomerUpsertsRef.current.delete(record.id);
      }
    },
    [
      user,
      isOnline,
      commitUpsertToFirestore,
      applyCustomersUpdate,
      applyPendingOpsUpdate,
      appendSyncErrorLog,
      markSyncSuccess,
    ]
  );

  const queueOrSyncProfileUpsert = useCallback(
    (profile: CustomerProfile) => {
      const cleanProfile: CustomerProfile = { ...profile, isVirtual: false };
      const enqueue = () => {
        setPendingProfileOps((prev) => [
          ...prev.filter((op) => op.profileId !== cleanProfile.id),
          {
            id: `op_cp_${cleanProfile.id}_${Date.now()}`,
            type: 'upsert',
            profileId: cleanProfile.id,
            profile: cleanProfile,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueue();
          return;
        }
        void commitCustomerProfileUpsertToFirestore(cleanProfile, user.uid)
          .then(() => {
            setPendingProfileOps((prev) => prev.filter((op) => op.profileId !== cleanProfile.id));
            markSyncSuccess();
          })
          .catch((err) => {
            if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
            if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
            setSyncError(err instanceof Error ? err.message : 'تعذر مزامنة ملف العميل');
            appendSyncErrorLog({
              source: 'firestore',
              operationType: OperationType.WRITE,
              path: `customerProfiles/${cleanProfile.id}`,
              error: err,
            });
            enqueue();
          });
        return;
      }

      enqueue();
    },
    [user, isOnline, commitCustomerProfileUpsertToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const queueOrSyncFamilyUpsert = useCallback(
    (family: FamilyGroup) => {
      const enqueue = () => {
        setPendingFamilyOps((prev) => [
          ...prev.filter((op) => op.familyId !== family.id),
          {
            id: `op_fam_${family.id}_${Date.now()}`,
            type: 'upsert',
            familyId: family.id,
            family,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueue();
          return;
        }
        void commitFamilyUpsertToFirestore(family, user.uid)
          .then(() => {
            setPendingFamilyOps((prev) => prev.filter((op) => op.familyId !== family.id));
            markSyncSuccess();
          })
          .catch((err) => {
            if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
            if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
            setSyncError(err instanceof Error ? err.message : 'تعذر مزامنة مجموعة العائلة');
            appendSyncErrorLog({
              source: 'firestore',
              operationType: OperationType.WRITE,
              path: `families/${family.id}`,
              error: err,
            });
            enqueue();
          });
        return;
      }

      enqueue();
    },
    [user, isOnline, commitFamilyUpsertToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const syncCustomersToTrackingPortal = useCallback(
    async (
      records: CustomerRecord[],
      portalUrlOverride?: string
    ): Promise<{ ok: boolean; syncedCount: number; remoteOk: boolean; message: string }> => {
      const validRecords = records.filter((rec) => sanitizeTrackingPin(rec.trackingPin).length >= 4);
      if (validRecords.length === 0) {
        return { ok: true, syncedCount: 0, remoteOk: false, message: 'لا توجد طلبات تحتوي على رمز PIN للمزامنة' };
      }

      const rawPortal =
        portalUrlOverride !== undefined
          ? portalUrlOverride
          : settings.trackingPortalUrl || '';
      const cleanPortalUrl = sanitizeTrackingPortalUrl(rawPortal);

      try {
        const payloads = await Promise.all(
          validRecords.map(async (rec) => {
            const cleanPin = sanitizeTrackingPin(rec.trackingPin);
            const pinHash = await hashPinSha256Salted(cleanPin);
            return buildTrackingSyncPayload({
              customer: rec,
              shopName: settings.shopName,
              pinHash,
            });
          })
        );

        if (!auth.currentUser) {
          const msg = 'يلزم تسجيل الدخول بحساب المتجر لمزامنة طلبات التتبع.';
          setTrackingSyncStatus({ state: 'error', message: msg });
          return { ok: false, syncedCount: 0, remoteOk: false, message: msg };
        }

        let idToken = '';
        try {
          idToken = await auth.currentUser.getIdToken();
        } catch {
          idToken = '';
        }
        if (!idToken) {
          const msg = 'يلزم تسجيل الدخول بحساب المتجر لمزامنة طلبات التتبع.';
          setTrackingSyncStatus({ state: 'error', message: msg });
          return { ok: false, syncedCount: 0, remoteOk: false, message: msg };
        }

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        };

        const res = await fetch('/api/track/relay-sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'upsert',
            orders: payloads,
            trackingPortalUrl: cleanPortalUrl,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          syncedCount?: number;
          remote?: { attempted?: boolean; ok?: boolean; mode?: string; error?: string };
          error?: string;
        };

        if (!res.ok || !data.ok) {
          const msg = data.error || 'تعذر مزامنة طلبات التتبع';
          setTrackingSyncStatus({ state: 'error', message: msg });
          return { ok: false, syncedCount: 0, remoteOk: false, message: msg };
        }

        const syncedCount = data.syncedCount ?? payloads.length;
        const remoteAttempted = Boolean(cleanPortalUrl);
        const remoteOk = Boolean(data.remote?.ok);
        const remoteErr = data.remote?.error;

        if (remoteAttempted && !remoteOk) {
          const msg = remoteErr
            ? `تمت المزامنة السحابية لـ ${syncedCount} طلب، وتعذر إشعار البوابة الخارجية (${remoteErr})`
            : `تمت المزامنة السحابية لـ ${syncedCount} طلب، لم يكتمل الاتصال بموقع التتبع الخارجي بعد`;
          setTrackingSyncStatus({
            state: 'partial',
            message: msg,
            syncedCount,
            lastSyncedAt: Date.now(),
            remoteOk: false,
          });
          return { ok: true, syncedCount, remoteOk: false, message: msg };
        }

        const msg = remoteOk
          ? `تمت مزامنة ${syncedCount} طلب مع موقع التتبع وقاعدة البيانات السحابية بنجاح`
          : `تم تحديث ${syncedCount} طلب في صفحة التتبع`;
        setTrackingSyncStatus({
          state: 'ok',
          message: msg,
          syncedCount,
          lastSyncedAt: Date.now(),
          remoteOk,
        });
        return { ok: true, syncedCount, remoteOk, message: msg };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر الاتصال بخادم المزامنة';
        setTrackingSyncStatus({ state: 'error', message: msg });
        return { ok: false, syncedCount: 0, remoteOk: false, message: msg };
      }
    },
    [settings.shopName, settings.trackingPortalUrl]
  );

  const deleteCustomerFromTrackingPortal = useCallback(
    async (customer: CustomerRecord | undefined) => {
      if (!customer || !auth.currentUser) return;
      const trackingCode = deriveTrackingCode(customer);
      const cleanPortalUrl = sanitizeTrackingPortalUrl(settings.trackingPortalUrl || '');
      try {
        const idToken = await auth.currentUser.getIdToken();
        if (!idToken) return;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        };
        await fetch('/api/track/relay-sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'delete',
            trackingCode,
            trackingPortalUrl: cleanPortalUrl,
          }),
        });
      } catch {
        // ignore network errors during background cleanup
      }
    },
    [settings.trackingPortalUrl]
  );

  const syncAllTrackingOrders = useCallback(
    async (portalUrlOverride?: string) => {
      setTrackingSyncStatus((prev) => ({
        ...prev,
        state: 'syncing',
        message: 'جاري مزامنة جميع روابط التتبع مع Cloud Firestore وموقع التتبع...',
      }));

      const currentCustomers = customersRef.current;
      const backfilledRecords: CustomerRecord[] = [];
      let changedCount = 0;
      const nextCustomers = currentCustomers.map((c) => {
        const existingPin = sanitizeTrackingPin(c.trackingPin);
        if (existingPin) {
          backfilledRecords.push(c);
          return c;
        }
        changedCount += 1;
        const updated: CustomerRecord = { ...c, trackingPin: generateTrackingPin() };
        backfilledRecords.push(updated);
        return updated;
      });

      if (changedCount > 0) {
        applyCustomersUpdate(nextCustomers);
      }

      // Directly ensure EVERY customer's track/{tok} and repair's repairTrack/{tok} is synced in Firestore
      let firestoreSyncedCount = 0;
      let firestoreFailedCount = 0;
      if (user && user.emailVerified && isOnline) {
        for (const rec of backfilledRecords) {
          try {
            await commitUpsertToFirestore(rec, user.uid, settingsRef.current.shopName);
            firestoreSyncedCount += 1;
          } catch (err) {
            firestoreFailedCount += 1;
            appendSyncErrorLog({
              source: 'flush',
              operationType: OperationType.WRITE,
              path: `track/${sanitizeToken(rec.tok)}`,
              error: err,
            });
          }
        }
        for (const rep of repairsRef.current) {
          try {
            await commitRepairUpsertToFirestore(rep, user.uid, settingsRef.current.shopName);
            firestoreSyncedCount += 1;
          } catch (err) {
            firestoreFailedCount += 1;
            appendSyncErrorLog({
              source: 'flush',
              operationType: OperationType.WRITE,
              path: `repairTrack/${sanitizeToken(rep.tok)}`,
              error: err,
            });
          }
        }
      } else if (changedCount > 0) {
        for (const rec of backfilledRecords) {
          const prev = currentCustomers.find((c) => c.id === rec.id);
          if (prev && prev.trackingPin !== rec.trackingPin) {
            queueOrSyncUpsert(rec);
          }
        }
      }

      const relayRes = await syncCustomersToTrackingPortal(backfilledRecords, portalUrlOverride);
      if (firestoreFailedCount > 0) {
        const msg = `تمت مزامنة ${firestoreSyncedCount} طلب، وتعذر رفع ${firestoreFailedCount} رابط تتبع إلى Cloud Firestore`;
        setTrackingSyncStatus({
          state: 'partial',
          message: msg,
          syncedCount: firestoreSyncedCount,
          lastSyncedAt: Date.now(),
          remoteOk: relayRes.remoteOk,
        });
        return { ...relayRes, ok: false, syncedCount: firestoreSyncedCount, message: msg };
      }

      if (user && user.emailVerified && isOnline && firestoreSyncedCount > 0) {
        markSyncSuccess();
        const msg = `تمت مزامنة ${firestoreSyncedCount} رابط تتبع مع Cloud Firestore وموقع التتبع بنجاح`;
        setTrackingSyncStatus({
          state: 'ok',
          message: msg,
          syncedCount: firestoreSyncedCount,
          lastSyncedAt: Date.now(),
          remoteOk: true,
        });
        return { ok: true, syncedCount: firestoreSyncedCount, remoteOk: true, message: msg };
      }

      return relayRes;
    },
    [
      user,
      isOnline,
      applyCustomersUpdate,
      commitUpsertToFirestore,
      commitRepairUpsertToFirestore,
      queueOrSyncUpsert,
      syncCustomersToTrackingPortal,
      appendSyncErrorLog,
      markSyncSuccess,
    ]
  );

  const saveCustomer = useCallback(
    (input: CustomerInput): { record: CustomerRecord; isNew: boolean } => {
      const currentCustomers = customersRef.current;
      const existing = input.id ? currentCustomers.find((c) => c.id === input.id) : undefined;
      const isNew = !existing;
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const preservedOrNewPin =
        sanitizeTrackingPin(input.trackingPin) ||
        sanitizeTrackingPin(existing?.trackingPin) ||
        generateTrackingPin();

      const safeReadingR = sanitizeOptionalEyeTuple(input.readingR);
      const safeReadingL = sanitizeOptionalEyeTuple(input.readingL);
      const safeGlassesItems = normalizeGlassesItems(input.glassesItems);
      const cleanName = input.name.trim().slice(0, 120);
      const cleanPhone = input.phone.trim().slice(0, 30);
      const cleanBirthday = sanitizeBirthday(input.birthday);
      const cleanUsage = normalizeUsageType(input.usageType);
      const safeR = sanitizeEyeTuple(input.r);
      const safeL = sanitizeEyeTuple(input.l);
      const safeAdd = sanitizeAddPower(input.add);
      const safeIpd = sanitizeIpd(input.ipd);

      // Resolve or create isolated individual profile WITHOUT ever merging distinct customers
      const incomingProfileId = String(input.customerProfileId ?? existing?.customerProfileId ?? '').trim();
      const matchedViewProfile = incomingProfileId
        ? customerProfiles.find((p) => p.id === incomingProfileId)
        : undefined;

      let resolvedProfileId = '';
      let resolvedFamilyId = String(input.familyId ?? existing?.familyId ?? '').trim();
      let resolvedFamilyRole: FamilyRelationship | '' = normalizeCustomerFamilyRole(
        input.familyRole ?? existing?.familyRole
      );

      if (matchedViewProfile && !matchedViewProfile.isVirtual) {
        resolvedProfileId = matchedViewProfile.id;
        resolvedFamilyId = resolvedFamilyId || matchedViewProfile.familyId || '';
        resolvedFamilyRole =
          resolvedFamilyRole || normalizeCustomerFamilyRole(matchedViewProfile.familyRole);
        const updatedProfile: CustomerProfile = {
          ...matchedViewProfile,
          name: cleanName || matchedViewProfile.name,
          phone: cleanPhone || matchedViewProfile.phone,
          birthday: cleanBirthday || matchedViewProfile.birthday,
          familyId: resolvedFamilyId,
          familyRole: resolvedFamilyRole,
          defaultRx:
            sanitizeProfileDefaultRx({
              usageType: cleanUsage,
              r: safeR,
              l: safeL,
              readingR: safeReadingR,
              readingL: safeReadingL,
              add: safeAdd,
              ipd: safeIpd,
            }) || matchedViewProfile.defaultRx || null,
          updatedAtMs: nowMs,
          isVirtual: false,
        };
        setPersistedProfiles((prev) =>
          prev.some((p) => p.id === updatedProfile.id)
            ? prev.map((p) => (p.id === updatedProfile.id ? updatedProfile : p))
            : [updatedProfile, ...prev]
        );
        queueOrSyncProfileUpsert(updatedProfile);
      } else {
        const newProfileId =
          incomingProfileId && !incomingProfileId.startsWith('legacy_')
            ? sanitizeId(incomingProfileId, 'cp').slice(0, 64)
            : generateCustomerProfileId();
        resolvedProfileId = newProfileId;
        resolvedFamilyId = resolvedFamilyId || matchedViewProfile?.familyId || '';
        resolvedFamilyRole =
          resolvedFamilyRole || normalizeCustomerFamilyRole(matchedViewProfile?.familyRole);
        const createdProfile: CustomerProfile = {
          id: newProfileId,
          ownerId: user?.uid,
          name: cleanName || matchedViewProfile?.name || 'عميل',
          phone: cleanPhone || matchedViewProfile?.phone || '',
          birthday: cleanBirthday || matchedViewProfile?.birthday || '',
          familyId: resolvedFamilyId,
          familyRole: resolvedFamilyRole,
          defaultRx: sanitizeProfileDefaultRx({
            usageType: cleanUsage,
            r: safeR,
            l: safeL,
            readingR: safeReadingR,
            readingL: safeReadingL,
            add: safeAdd,
            ipd: safeIpd,
          }),
          createdAtMs: matchedViewProfile?.createdAtMs || nowMs,
          updatedAtMs: nowMs,
          isVirtual: false,
        };
        setPersistedProfiles((prev) =>
          prev.some((p) => p.id === createdProfile.id)
            ? prev.map((p) => (p.id === createdProfile.id ? createdProfile : p))
            : [createdProfile, ...prev]
        );
        queueOrSyncProfileUpsert(createdProfile);
      }

      const ownedReferralCode = deriveCustomerReferralCode({
        customerProfileId: resolvedProfileId,
        id: existing?.id,
        tok: existing?.tok,
        phone: cleanPhone,
        name: cleanName,
        referralCode: existing?.referralCode,
      });
      const safeReferredByCode = String(
        input.referredByCode ?? existing?.referredByCode ?? ''
      )
        .trim()
        .toUpperCase()
        .slice(0, 32);
      const safeReferredByCustomerId = String(
        input.referredByCustomerId ?? existing?.referredByCustomerId ?? ''
      )
        .trim()
        .slice(0, 64);
      const safeReferralDiscountApplied = clampNumber(
        input.referralDiscountApplied ?? existing?.referralDiscountApplied ?? 0
      );

      const baseRecord: CustomerRecord = existing
        ? {
            ...existing,
            name: cleanName,
            phone: cleanPhone,
            frame: input.frame.trim().slice(0, 120),
            lens: input.lens.trim().slice(0, 120),
            framePrice: clampNumber(input.framePrice),
            lensPrice: clampNumber(input.lensPrice),
            total: clampNumber(input.total),
            paid: clampNumber(input.paid),
            photo: input.photo || '',
            r: safeR,
            l: safeL,
            readingR: safeReadingR,
            readingL: safeReadingL,
            glassesItems: safeGlassesItems,
            customerProfileId: resolvedProfileId,
            familyId: resolvedFamilyId,
            familyRole: resolvedFamilyRole,
            add: safeAdd,
            ipd: safeIpd,
            birthday: cleanBirthday,
            usageType: cleanUsage,
            trackingPin: preservedOrNewPin,
            pickupDate: sanitizePickupDate(input.pickupDate),
            referralCode: ownedReferralCode,
            ...(safeReferredByCode ? { referredByCode: safeReferredByCode } : {}),
            ...(safeReferredByCustomerId ? { referredByCustomerId: safeReferredByCustomerId } : {}),
            ...(safeReferralDiscountApplied > 0
              ? { referralDiscountApplied: safeReferralDiscountApplied }
              : {}),
          }
        : {
            id: input.id ? sanitizeId(input.id, 'cust').slice(0, 64) : generateCustomerId(),
            ownerId: user?.uid,
            date: nowIso,
            name: cleanName,
            phone: cleanPhone,
            frame: input.frame.trim().slice(0, 120),
            lens: input.lens.trim().slice(0, 120),
            framePrice: clampNumber(input.framePrice),
            lensPrice: clampNumber(input.lensPrice),
            total: clampNumber(input.total),
            paid: clampNumber(input.paid),
            photo: input.photo || '',
            r: safeR,
            l: safeL,
            readingR: safeReadingR,
            readingL: safeReadingL,
            glassesItems: safeGlassesItems,
            customerProfileId: resolvedProfileId,
            familyId: resolvedFamilyId,
            familyRole: resolvedFamilyRole,
            add: safeAdd,
            ipd: safeIpd,
            birthday: cleanBirthday,
            usageType: cleanUsage,
            status: 0,
            hist: [nowMs],
            tok: generateUniqueTrackingToken(currentCustomers),
            trackingPin: preservedOrNewPin,
            pickupDate: sanitizePickupDate(input.pickupDate),
            delivered: false,
            referralCode: ownedReferralCode,
            ...(safeReferredByCode ? { referredByCode: safeReferredByCode } : {}),
            ...(safeReferredByCustomerId ? { referredByCustomerId: safeReferredByCustomerId } : {}),
            ...(safeReferralDiscountApplied > 0
              ? { referralDiscountApplied: safeReferralDiscountApplied }
              : {}),
          };

      const record: CustomerRecord = input.completeImmediately
        ? {
            ...applyCustomerDeliverySettlement(baseRecord, nowMs),
            ownerId: user?.uid || baseRecord.ownerId,
          }
        : baseRecord;

      const legacyPatchesToSync: CustomerRecord[] = [];
      applyCustomersUpdate((prev) => {
        const mapped = prev.map((c) => {
          if (matchedViewProfile?.isVirtual && existing?.id !== c.id) {
            const legacySame =
              !c.customerProfileId &&
              c.name.trim().toLowerCase() === matchedViewProfile.name.trim().toLowerCase() &&
              Boolean(matchedViewProfile.phone.trim()) &&
              c.phone.replace(/\D/g, '') === matchedViewProfile.phone.replace(/\D/g, '');
            if (legacySame) {
              const patched = { ...c, customerProfileId: resolvedProfileId };
              legacyPatchesToSync.push(patched);
              return patched;
            }
          }
          return c.id === record.id ? record : c;
        });
        if (existing) {
          return mapped;
        }
        return [record, ...mapped];
      });

      // Reward referrer profile points on newly created referred order
      if (isNew && (safeReferredByCustomerId || safeReferredByCode)) {
        const ptsReward = Math.max(0, Number(settingsRef.current.referralPointsReward ?? 100) || 100);
        const targetReferrer = customerProfiles.find(
          (p) =>
            p.id === safeReferredByCustomerId ||
            (safeReferredByCode &&
              deriveCustomerReferralCode({
                customerProfileId: p.id,
                phone: p.phone,
                name: p.name,
                referralCode: p.referralCode,
              }) === safeReferredByCode)
        );
        if (targetReferrer && !targetReferrer.isVirtual) {
          const rewardedProfile: CustomerProfile = {
            ...targetReferrer,
            referralCode: deriveCustomerReferralCode({
              customerProfileId: targetReferrer.id,
              phone: targetReferrer.phone,
              name: targetReferrer.name,
              referralCode: targetReferrer.referralCode,
            }),
            referralPoints: (Number(targetReferrer.referralPoints) || 0) + ptsReward,
            referralCount: (Number(targetReferrer.referralCount) || 0) + 1,
            updatedAtMs: nowMs,
          };
          setPersistedProfiles((prev) =>
            prev.map((p) => (p.id === rewardedProfile.id ? rewardedProfile : p))
          );
          queueOrSyncProfileUpsert(rewardedProfile);
        }
      }

      for (const patched of legacyPatchesToSync) {
        queueOrSyncUpsert(patched);
      }
      queueOrSyncUpsert(record);
      void syncCustomersToTrackingPortal([record]);
      return { record, isNew };
    },
    [
      customerProfiles,
      user,
      applyCustomersUpdate,
      queueOrSyncUpsert,
      queueOrSyncProfileUpsert,
      syncCustomersToTrackingPortal,
    ]
  );

  const createNewCustomerProfile = useCallback(
    (input: {
      name: string;
      phone?: string;
      birthday?: string;
      notes?: string;
      familyId?: string;
      familyRole?: FamilyRelationship | '';
    }): CustomerProfile => {
      const nowMs = Date.now();
      const profile: CustomerProfile = {
        id: generateCustomerProfileId(),
        ownerId: user?.uid,
        name: input.name.trim().slice(0, 120) || 'عميل جديد',
        phone: String(input.phone ?? '').trim().slice(0, 30),
        birthday: sanitizeBirthday(input.birthday),
        familyId: input.familyId ? sanitizeId(input.familyId, 'fam').slice(0, 64) : '',
        familyRole: normalizeFamilyRelationship(input.familyRole),
        defaultRx: null,
        notes: String(input.notes ?? '').trim().slice(0, 400),
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
        isVirtual: false,
      };
      setPersistedProfiles((prev) => [profile, ...prev]);
      queueOrSyncProfileUpsert(profile);
      return profile;
    },
    [user, queueOrSyncProfileUpsert]
  );

  const updateCustomerProfileDetails = useCallback(
    (
      profileId: string,
      patch: Partial<Pick<CustomerProfile, 'name' | 'phone' | 'birthday' | 'notes'>>
    ): CustomerProfile | null => {
      const target = customerProfiles.find((p) => p.id === profileId);
      if (!target) return null;
      const nowMs = Date.now();
      const nextId = target.isVirtual ? generateCustomerProfileId() : target.id;
      const updated: CustomerProfile = {
        ...target,
        id: nextId,
        ownerId: target.ownerId || user?.uid,
        name: patch.name !== undefined ? patch.name.trim().slice(0, 120) || target.name : target.name,
        phone: patch.phone !== undefined ? patch.phone.trim().slice(0, 30) : target.phone,
        birthday: patch.birthday !== undefined ? sanitizeBirthday(patch.birthday) : target.birthday,
        notes: patch.notes !== undefined ? patch.notes.trim().slice(0, 400) : target.notes,
        updatedAtMs: nowMs,
        isVirtual: false,
      };
      setPersistedProfiles((prev) =>
        prev.some((p) => p.id === updated.id)
          ? prev.map((p) => (p.id === updated.id ? updated : p))
          : [updated, ...prev]
      );
      queueOrSyncProfileUpsert(updated);
      return updated;
    },
    [customerProfiles, user, queueOrSyncProfileUpsert]
  );

  const createFamilyGroup = useCallback(
    (params: {
      familyName: string;
      primaryProfile: CustomerProfile;
      primaryRole: FamilyRelationship;
      additionalMembers?: Array<{ profile: CustomerProfile; role: FamilyRelationship }>;
      notes?: string;
    }): FamilyGroup => {
      const result = createFamilyGroupState({
        families,
        profiles: customerProfiles,
        customers: customersRef.current,
        familyName: params.familyName,
        primaryProfile: params.primaryProfile,
        primaryRole: params.primaryRole,
        additionalMembers: params.additionalMembers,
        notes: params.notes,
        ownerId: user?.uid,
      });

      setFamilies(result.nextFamilies);
      setPersistedProfiles(result.nextProfiles.filter((p) => !p.isVirtual || result.touchedProfiles.some((tp) => tp.id === p.id)));
      applyCustomersUpdate(result.nextCustomers);

      queueOrSyncFamilyUpsert(result.touchedFamily);
      for (const prof of result.touchedProfiles) {
        queueOrSyncProfileUpsert(prof);
      }
      for (const cust of result.touchedCustomers) {
        queueOrSyncUpsert(cust);
      }
      return result.touchedFamily;
    },
    [
      families,
      customerProfiles,
      user,
      applyCustomersUpdate,
      queueOrSyncFamilyUpsert,
      queueOrSyncProfileUpsert,
      queueOrSyncUpsert,
    ]
  );

  const linkExistingCustomerToFamily = useCallback(
    (params: {
      familyId: string;
      profile: CustomerProfile;
      role: FamilyRelationship;
      makePrimary?: boolean;
    }): FamilyGroup => {
      const result = linkCustomerToFamilyState({
        families,
        profiles: customerProfiles,
        customers: customersRef.current,
        familyId: params.familyId,
        profile: params.profile,
        role: params.role,
        makePrimary: params.makePrimary,
        ownerId: user?.uid,
      });

      setFamilies(result.nextFamilies);
      setPersistedProfiles(result.nextProfiles.filter((p) => !p.isVirtual || result.touchedProfiles.some((tp) => tp.id === p.id)));
      applyCustomersUpdate(result.nextCustomers);

      queueOrSyncFamilyUpsert(result.touchedFamily);
      for (const prof of result.touchedProfiles) {
        queueOrSyncProfileUpsert(prof);
      }
      for (const cust of result.touchedCustomers) {
        queueOrSyncUpsert(cust);
      }
      return result.touchedFamily;
    },
    [
      families,
      customerProfiles,
      user,
      applyCustomersUpdate,
      queueOrSyncFamilyUpsert,
      queueOrSyncProfileUpsert,
      queueOrSyncUpsert,
    ]
  );

  const addNewFamilyMember = useCallback(
    (params: {
      familyId: string;
      name: string;
      phone?: string;
      birthday?: string;
      role: FamilyRelationship;
      notes?: string;
      makePrimary?: boolean;
    }): { profile: CustomerProfile; family: FamilyGroup } => {
      const newProfile = createNewCustomerProfile({
        name: params.name,
        phone: params.phone,
        birthday: params.birthday,
        notes: params.notes,
        familyId: params.familyId,
        familyRole: params.role,
      });
      const result = linkCustomerToFamilyState({
        families,
        profiles: [newProfile, ...customerProfiles],
        customers: customersRef.current,
        familyId: params.familyId,
        profile: newProfile,
        role: params.role,
        makePrimary: params.makePrimary,
        ownerId: user?.uid,
      });

      setFamilies(result.nextFamilies);
      setPersistedProfiles(result.nextProfiles.filter((p) => !p.isVirtual || result.touchedProfiles.some((tp) => tp.id === p.id)));
      applyCustomersUpdate(result.nextCustomers);

      queueOrSyncFamilyUpsert(result.touchedFamily);
      for (const prof of result.touchedProfiles) {
        queueOrSyncProfileUpsert(prof);
      }
      return {
        profile: result.touchedProfiles[0] || newProfile,
        family: result.touchedFamily,
      };
    },
    [
      createNewCustomerProfile,
      families,
      customerProfiles,
      user,
      applyCustomersUpdate,
      queueOrSyncFamilyUpsert,
      queueOrSyncProfileUpsert,
    ]
  );

  const setFamilyPrimaryCustomer = useCallback(
    (familyId: string, primaryCustomerId: string) => {
      const result = setFamilyPrimaryCustomerState({
        families,
        profiles: customerProfiles,
        customers,
        familyId,
        primaryCustomerId,
      });
      setFamilies(result.nextFamilies);
      queueOrSyncFamilyUpsert(result.touchedFamily);
    },
    [families, customerProfiles, customers, queueOrSyncFamilyUpsert]
  );

  const updateFamilyMemberRole = useCallback(
    (familyId: string, profileId: string, role: FamilyRelationship) => {
      const target = customerProfiles.find((p) => p.id === profileId);
      if (!target) return;
      linkExistingCustomerToFamily({ familyId, profile: target, role });
    },
    [customerProfiles, linkExistingCustomerToFamily]
  );

  const unlinkCustomerFromFamily = useCallback(
    (familyId: string, profileId: string) => {
      const result = unlinkCustomerFromFamilyState({
        families,
        profiles: customerProfiles,
        customers: customersRef.current,
        familyId,
        profileId,
      });
      setFamilies(result.nextFamilies);
      setPersistedProfiles((prev) =>
        prev.map((p) => result.touchedProfiles.find((tp) => tp.id === p.id) || p)
      );
      applyCustomersUpdate(result.nextCustomers);
      queueOrSyncFamilyUpsert(result.touchedFamily);
      for (const prof of result.touchedProfiles) {
        queueOrSyncProfileUpsert(prof);
      }
      for (const cust of result.touchedCustomers) {
        queueOrSyncUpsert(cust);
      }
    },
    [
      families,
      customerProfiles,
      applyCustomersUpdate,
      queueOrSyncFamilyUpsert,
      queueOrSyncProfileUpsert,
      queueOrSyncUpsert,
    ]
  );

  const updateOrderStage = useCallback(
    (customerId: string, nextStage: number): CustomerRecord | null => {
      const target = customersRef.current.find((c) => c.id === customerId);
      if (!target) return null;
      const clampedStage = normalizeCustomerStageValue(nextStage);
      const updated: CustomerRecord = {
        ...target,
        ownerId: user?.uid || target.ownerId,
        trackingPin: sanitizeTrackingPin(target.trackingPin) || generateTrackingPin(),
        status: clampedStage,
        hist: advanceHist(target.hist, clampedStage, Date.now()),
      };
      applyCustomersUpdate((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
      queueOrSyncUpsert(updated);
      void syncCustomersToTrackingPortal([updated]);
      return updated;
    },
    [user?.uid, applyCustomersUpdate, queueOrSyncUpsert, syncCustomersToTrackingPortal]
  );

  const markCustomerDelivered = useCallback(
    (customerId: string): CustomerRecord | null => {
      const target = customersRef.current.find((c) => c.id === customerId);
      if (!target) return null;
      const settled = applyCustomerDeliverySettlement(target, Date.now());
      const updated: CustomerRecord = {
        ...settled,
        ownerId: user?.uid || settled.ownerId,
        trackingPin: sanitizeTrackingPin(settled.trackingPin) || generateTrackingPin(),
      };
      applyCustomersUpdate((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
      queueOrSyncUpsert(updated);
      void syncCustomersToTrackingPortal([updated]);
      return updated;
    },
    [user?.uid, applyCustomersUpdate, queueOrSyncUpsert, syncCustomersToTrackingPortal]
  );

  const restoreCustomerOrder = useCallback(
    (customerId: string): CustomerRecord | null => {
      const target = customersRef.current.find((c) => c.id === customerId);
      if (!target) return null;
      const updated: CustomerRecord = {
        ...target,
        ownerId: user?.uid || target.ownerId,
        trackingPin: sanitizeTrackingPin(target.trackingPin) || generateTrackingPin(),
        delivered: false,
      };
      applyCustomersUpdate((prev) => prev.map((c) => (c.id === customerId ? updated : c)));
      queueOrSyncUpsert(updated);
      void syncCustomersToTrackingPortal([updated]);
      return updated;
    },
    [user?.uid, applyCustomersUpdate, queueOrSyncUpsert, syncCustomersToTrackingPortal]
  );

  const deleteCustomer = useCallback(
    (customerId: string) => {
      const target = customersRef.current.find((c) => c.id === customerId);
      const delSeq = (customerSeqRef.current.get(customerId) ?? 0) + 1;
      customerSeqRef.current.set(customerId, delSeq);
      inFlightCustomerUpsertsRef.current.delete(customerId);
      applyCustomersUpdate((prev) => prev.filter((c) => c.id !== customerId));

      if (user && user.emailVerified && isOnline) {
        applyPendingOpsUpdate((prev) => prev.filter((op) => op.customerId !== customerId));
        const prevChain = customerCommitChainsRef.current.get(customerId) ?? Promise.resolve();
        const delTask = prevChain
          .catch(() => {})
          .then(async () => {
            if (shouldSkipSupersededCommit(customerSeqRef.current.get(customerId), delSeq)) {
              return;
            }
            try {
              await commitDeleteToFirestore(customerId, target?.tok);
              markSyncSuccess();
            } catch (err) {
              setSyncError(err instanceof Error ? err.message : 'تعذر الحذف من السحابة');
              appendSyncErrorLog({
                source: 'firestore',
                operationType: OperationType.DELETE,
                path: `customers/${customerId}`,
                error: err,
              });
              applyPendingOpsUpdate((prev) => [
                ...prev.filter((op) => op.customerId !== customerId),
                {
                  id: `del_${customerId}_${Date.now()}`,
                  type: 'delete',
                  customerId,
                  tok: target?.tok,
                  queuedAt: Date.now(),
                },
              ]);
            }
          });
        customerCommitChainsRef.current.set(customerId, delTask);
      } else {
        applyPendingOpsUpdate((prev) => [
          ...prev.filter((op) => op.customerId !== customerId),
          {
            id: `del_${customerId}_${Date.now()}`,
            type: 'delete',
            customerId,
            tok: target?.tok,
            queuedAt: Date.now(),
          },
        ]);
      }

      void deleteCustomerFromTrackingPortal(target);
    },
    [
      user,
      isOnline,
      applyCustomersUpdate,
      applyPendingOpsUpdate,
      commitDeleteToFirestore,
      deleteCustomerFromTrackingPortal,
      appendSyncErrorLog,
      markSyncSuccess,
    ]
  );

  const importCustomers = useCallback(
    (rawArray: unknown[], options?: { forceFreshIds?: boolean }): number => {
      const currentCustomers = customersRef.current;
      const existingOwnedIds = new Set(currentCustomers.map((c) => c.id));
      const usedTokens = new Set(currentCustomers.map((c) => c.tok));
      const normalized = rawArray
        .map(normalizeCustomerRecord)
        .filter((x): x is CustomerRecord => x !== null)
        .map((rec) =>
          sanitizeTrackingPin(rec.trackingPin)
            ? rec
            : { ...rec, trackingPin: generateTrackingPin() }
        )
        .map((rec) =>
          prepareImportedCustomerForOwner(rec, {
            currentUid: user?.uid,
            existingOwnedIds,
            usedTokens,
            forceFreshIds: options?.forceFreshIds,
            generateId: generateCustomerId,
            generateTok: () => generateToken(16),
          })
        );
      if (normalized.length === 0) return 0;

      applyCustomersUpdate((prev) => {
        const map = new Map<string, CustomerRecord>();
        for (const c of prev) map.set(c.id, c);
        for (const c of normalized) map.set(c.id, c);
        return Array.from(map.values()).sort(
          (a, b) => Date.parse(b.date) - Date.parse(a.date)
        );
      });

      for (const rec of normalized) {
        queueOrSyncUpsert(rec);
      }
      void syncCustomersToTrackingPortal(normalized);
      return normalized.length;
    },
    [user?.uid, applyCustomersUpdate, queueOrSyncUpsert, syncCustomersToTrackingPortal]
  );

  const loadSampleData = useCallback(() => {
    return importCustomers(SAMPLE_CUSTOMERS, { forceFreshIds: true });
  }, [importCustomers]);

  const updateSettings = useCallback(
    async (patch: Partial<ShopSettings>) => {
      const next: ShopSettings = {
        ...settings,
        ...patch,
        shopName: String(patch.shopName ?? settings.shopName).slice(0, 80) || 'Mido Optics',
        waTemplate: String(patch.waTemplate ?? settings.waTemplate).slice(0, 600),
        readyWaTemplate: String(
          patch.readyWaTemplate ??
            settings.readyWaTemplate ??
            DEFAULT_READY_WA_TEMPLATE
        ).slice(0, 600),
        feedbackWaTemplate: String(
          patch.feedbackWaTemplate ??
            settings.feedbackWaTemplate ??
            DEFAULT_FEEDBACK_WA_TEMPLATE
        ).slice(0, 600),
        birthdayWaTemplate: String(
          patch.birthdayWaTemplate ??
            settings.birthdayWaTemplate ??
            DEFAULT_BIRTHDAY_WA_TEMPLATE
        ).slice(0, 600),
        publicBaseUrl: String(patch.publicBaseUrl ?? settings.publicBaseUrl).trim().slice(0, 200),
        trackingPortalUrl: resolveEffectiveTrackingPortalUrl(
          patch.trackingPortalUrl !== undefined
            ? patch.trackingPortalUrl
            : settings.trackingPortalUrl
        ),
        websiteUrl: sanitizeWebsiteUrl(patch.websiteUrl ?? settings.websiteUrl),
        linktreeUrl: sanitizeLinktreeUrl(
          patch.linktreeUrl !== undefined ? patch.linktreeUrl : settings.linktreeUrl
        ),
        autoTransferWebOrdersToWhatsApp:
          typeof patch.autoTransferWebOrdersToWhatsApp === 'boolean'
            ? patch.autoTransferWebOrdersToWhatsApp
            : settings.autoTransferWebOrdersToWhatsApp ?? true,
        uiLanguage:
          patch.uiLanguage === 'en' || patch.uiLanguage === 'ar'
            ? patch.uiLanguage
            : settings.uiLanguage || 'ar',
        examRenewalEnabled:
          typeof patch.examRenewalEnabled === 'boolean'
            ? patch.examRenewalEnabled
            : settings.examRenewalEnabled ?? true,
        examRenewalMonths: Math.min(
          60,
          Math.max(1, Number(patch.examRenewalMonths ?? settings.examRenewalMonths ?? 12) || 12)
        ),
        renewalWaTemplate: String(
          patch.renewalWaTemplate ?? settings.renewalWaTemplate ?? DEFAULT_RENEWAL_WA_TEMPLATE
        ).slice(0, 600),
        winbackEnabled:
          typeof patch.winbackEnabled === 'boolean'
            ? patch.winbackEnabled
            : settings.winbackEnabled ?? true,
        winbackInactiveMonths: Math.min(
          60,
          Math.max(1, Number(patch.winbackInactiveMonths ?? settings.winbackInactiveMonths ?? 6) || 6)
        ),
        winbackWaTemplate: String(
          patch.winbackWaTemplate ?? settings.winbackWaTemplate ?? DEFAULT_WINBACK_WA_TEMPLATE
        ).slice(0, 600),
        referralEnabled:
          typeof patch.referralEnabled === 'boolean'
            ? patch.referralEnabled
            : settings.referralEnabled ?? true,
        referralDiscountAmount: Math.max(
          0,
          Number(patch.referralDiscountAmount ?? settings.referralDiscountAmount ?? 50) || 0
        ),
        referralDiscountPercent: Math.min(
          100,
          Math.max(0, Number(patch.referralDiscountPercent ?? settings.referralDiscountPercent ?? 0) || 0)
        ),
        referralPointsReward: Math.max(
          0,
          Number(patch.referralPointsReward ?? settings.referralPointsReward ?? 100) || 0
        ),
        referralWaTemplate: String(
          patch.referralWaTemplate ?? settings.referralWaTemplate ?? DEFAULT_REFERRAL_WA_TEMPLATE
        ).slice(0, 600),
        lensSuggestionEnabled:
          typeof patch.lensSuggestionEnabled === 'boolean'
            ? patch.lensSuggestionEnabled
            : settings.lensSuggestionEnabled ?? true,
        phoneValidationEnabled:
          typeof patch.phoneValidationEnabled === 'boolean'
            ? patch.phoneValidationEnabled
            : settings.phoneValidationEnabled ?? true,
        quickSearchEnabled:
          typeof patch.quickSearchEnabled === 'boolean'
            ? patch.quickSearchEnabled
            : settings.quickSearchEnabled ?? true,
        qrQuickDeliverEnabled:
          typeof patch.qrQuickDeliverEnabled === 'boolean'
            ? patch.qrQuickDeliverEnabled
            : settings.qrQuickDeliverEnabled ?? true,
      };
      settingsRef.current = next;
      setSettings(next);

      if (user && user.emailVerified) {
        if (quotaPausedRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          setSyncError(
            quotaPausedRef.current
              ? 'تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ تم حفظ الإعدادات محلياً.'
              : 'العميل غير متصل؛ تم حفظ الإعدادات محلياً.'
          );
          return;
        }
        let activeSettingsDocId = settingsDocIdRef.current || 'mido_shop_shared';
        let activeSettingsRefDoc = doc(db, 'settings', activeSettingsDocId);
        const buildCorePayload = (ownerIdValue: string) => ({
          ownerId: ownerIdValue,
          shopName: next.shopName,
          autoWhatsApp: next.autoWhatsApp,
          waTemplate: next.waTemplate,
          readyWaTemplate: next.readyWaTemplate || DEFAULT_READY_WA_TEMPLATE,
          feedbackWaTemplate: next.feedbackWaTemplate || DEFAULT_FEEDBACK_WA_TEMPLATE,
          birthdayWaTemplate: next.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE,
          publicBaseUrl: next.publicBaseUrl,
          trackingPortalUrl: next.trackingPortalUrl || '',
          websiteUrl: next.websiteUrl || '',
          linktreeUrl: next.linktreeUrl || '',
          autoTransferWebOrdersToWhatsApp: Boolean(next.autoTransferWebOrdersToWhatsApp),
          updatedAt: serverTimestamp(),
        });
        const buildExtendedPayload = (core: ReturnType<typeof buildCorePayload>) => ({
          ...core,
          uiLanguage: next.uiLanguage || 'ar',
          examRenewalEnabled: Boolean(next.examRenewalEnabled ?? true),
          examRenewalMonths: Number(next.examRenewalMonths ?? 12),
          renewalWaTemplate: next.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE,
          winbackEnabled: Boolean(next.winbackEnabled ?? true),
          winbackInactiveMonths: Number(next.winbackInactiveMonths ?? 6),
          winbackWaTemplate: next.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE,
          referralEnabled: Boolean(next.referralEnabled ?? true),
          referralDiscountAmount: Number(next.referralDiscountAmount ?? 50),
          referralDiscountPercent: Number(next.referralDiscountPercent ?? 0),
          referralPointsReward: Number(next.referralPointsReward ?? 100),
          referralWaTemplate: next.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE,
          lensSuggestionEnabled: Boolean(next.lensSuggestionEnabled ?? true),
          phoneValidationEnabled: Boolean(next.phoneValidationEnabled ?? true),
          quickSearchEnabled: Boolean(next.quickSearchEnabled ?? true),
          qrQuickDeliverEnabled: Boolean(next.qrQuickDeliverEnabled ?? true),
        });
        const writeSettingsPayload = async (
          targetRef: typeof activeSettingsRefDoc,
          payloadToWrite: Record<string, unknown>
        ) => {
          if (settingsExistsOnServerRef.current === true) {
            await updateDoc(targetRef, payloadToWrite);
          } else if (settingsExistsOnServerRef.current === false) {
            await setDoc(targetRef, {
              ...payloadToWrite,
              createdAt: serverTimestamp(),
            });
            settingsExistsOnServerRef.current = true;
          } else {
            const snap = await getDoc(targetRef);
            settingsExistsOnServerRef.current = snap.exists();
            if (snap.exists()) {
              settingsCreatedAtRef.current = snap.data().createdAt ?? null;
              await updateDoc(targetRef, payloadToWrite);
            } else {
              await setDoc(targetRef, {
                ...payloadToWrite,
                createdAt: serverTimestamp(),
              });
              settingsExistsOnServerRef.current = true;
            }
          }
        };
        const writeWithFieldFallback = async (docId: string) => {
          const targetRef = doc(db, 'settings', docId);
          activeSettingsDocId = docId;
          activeSettingsRefDoc = targetRef;
          const corePayload = buildCorePayload(docId);
          const extendedPayload = buildExtendedPayload(corePayload);
          try {
            await writeSettingsPayload(targetRef, extendedPayload);
          } catch (extErr) {
            // If older Firestore security rules are still deployed, fallback to writing core settings cleanly
            if (isFirestorePermissionDeniedError(extErr)) {
              await writeSettingsPayload(targetRef, corePayload);
            } else {
              throw extErr;
            }
          }
        };
        try {
          try {
            await writeWithFieldFallback(activeSettingsDocId);
          } catch (writeErr) {
            if (
              activeSettingsDocId === 'mido_shop_shared' &&
              isFirestorePermissionDeniedError(writeErr)
            ) {
              settingsDocIdRef.current = user.uid;
              settingsExistsOnServerRef.current = null;
              settingsCreatedAtRef.current = null;
              await writeWithFieldFallback(user.uid);
            } else {
              throw writeErr;
            }
          }
          markSyncSuccess();
        } catch (err) {
          if (isFirestoreQuotaError(err)) {
            quotaPausedRef.current = true;
            setSyncError('تم تجاوز الحصة اليومية المجانية لقراءات Firestore مؤقتاً؛ تم حفظ الإعدادات محلياً.');
            appendSyncErrorLog({
              source: 'settings',
              operationType: OperationType.WRITE,
              path: `settings/${activeSettingsDocId}`,
              error: err,
            });
            return;
          }
          if (isFirestoreUnavailableError(err)) {
            setSyncError('تعذر الاتصال بخادم Firestore؛ تم حفظ الإعدادات محلياً.');
            return;
          }
          const msg = err instanceof Error ? err.message : 'تعذر حفظ الإعدادات سحابياً';
          setSyncError(msg);
          appendSyncErrorLog({
            source: 'settings',
            operationType: OperationType.WRITE,
            path: `settings/${activeSettingsDocId}`,
            error: err,
          });
          handleFirestoreWriteError(err, OperationType.WRITE, `settings/${activeSettingsDocId}`);
        }
      }
    },
    [settings, user, appendSyncErrorLog, markSyncSuccess]
  );

  const queueOrSyncPriceUpsert = useCallback(
    (item: PriceItem) => {
      const enqueue = () => {
        setPendingPriceOps((prev) => [
          ...prev.filter((op) => op.priceId !== item.id),
          {
            id: `price_op_${item.id}_${Date.now()}`,
            type: 'upsert',
            priceId: item.id,
            item,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueue();
          return;
        }
        void commitPriceUpsertToFirestore(item, user.uid)
          .then(() => {
            setPendingPriceOps((prev) => prev.filter((op) => op.priceId !== item.id));
            markSyncSuccess();
          })
          .catch((err) => {
            if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
            if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
            setSyncError(err instanceof Error ? err.message : 'تعذر المزامنة');
            appendSyncErrorLog({
              source: 'firestore',
              operationType: OperationType.WRITE,
              path: `prices/${item.id}`,
              error: err,
            });
            enqueue();
          });
        return;
      }

      enqueue();
    },
    [user, isOnline, commitPriceUpsertToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const savePriceItem = useCallback(
    (input: PriceItemInput): { item: PriceItem; isNew: boolean } => {
      const existing = input.id ? priceItems.find((p) => p.id === input.id) : undefined;
      const isNew = !existing;
      const nowMs = Date.now();

      const safeCategory = normalizePriceCategory(input.category);
      const safePhoto = safeCategory === 'frame' ? sanitizeFramePhoto(input.photo) : '';

      const item: PriceItem = existing
        ? {
            ...existing,
            name: input.name.trim().slice(0, 120),
            category: safeCategory,
            price: clampNumber(input.price),
            notes: (input.notes || '').trim().slice(0, 240),
            photo: safePhoto,
            updatedAtMs: nowMs,
          }
        : {
            id: generatePriceItemId(),
            ownerId: user?.uid,
            name: input.name.trim().slice(0, 120),
            category: safeCategory,
            price: clampNumber(input.price),
            notes: (input.notes || '').trim().slice(0, 240),
            photo: safePhoto,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          };

      setPriceItems((prev) => {
        if (existing) {
          return prev
            .map((p) => (p.id === item.id ? item : p))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        }
        return [item, ...prev];
      });

      queueOrSyncPriceUpsert(item);
      return { item, isNew };
    },
    [priceItems, user, queueOrSyncPriceUpsert]
  );

  const deletePriceItem = useCallback(
    (priceId: string) => {
      setPriceItems((prev) => prev.filter((p) => p.id !== priceId));

      const enqueueDelete = () => {
        setPendingPriceOps((prev) => [
          ...prev.filter((op) => op.priceId !== priceId),
          {
            id: `del_price_${priceId}_${Date.now()}`,
            type: 'delete',
            priceId,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueueDelete();
          return;
        }
        void commitPriceDeleteToFirestore(priceId)
          .then(() => {
            setPendingPriceOps((prev) => prev.filter((op) => op.priceId !== priceId));
            markSyncSuccess();
          })
          .catch((err) => {
            if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
            if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
            setSyncError(err instanceof Error ? err.message : 'تعذر الحذف من السحابة');
            appendSyncErrorLog({
              source: 'firestore',
              operationType: OperationType.DELETE,
              path: `prices/${priceId}`,
              error: err,
            });
            enqueueDelete();
          });
      } else {
        enqueueDelete();
      }
    },
    [user, isOnline, commitPriceDeleteToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const loadStarterPriceItems = useCallback((): number => {
    const existingNames = new Set(
      priceItems.map((item) => `${item.category}::${item.name.trim().toLowerCase()}`)
    );
    const additions = STARTER_PRICE_ITEMS.filter(
      (item) => !existingNames.has(`${item.category}::${item.name.trim().toLowerCase()}`)
    ).map((item) => ({
      ...item,
      ownerId: user?.uid,
    }));

    if (additions.length === 0) return 0;

    setPriceItems((prev) =>
      [...additions, ...prev].sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    );
    for (const item of additions) {
      queueOrSyncPriceUpsert(item);
    }
    return additions.length;
  }, [priceItems, user, queueOrSyncPriceUpsert]);

  const queueOrSyncRepairUpsert = useCallback(
    (record: RepairRecord) => {
      const nextSeq = (repairSeqRef.current.get(record.id) ?? 0) + 1;
      repairSeqRef.current.set(record.id, nextSeq);
      inFlightRepairUpsertsRef.current.set(record.id, { seq: nextSeq, record });

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          applyPendingRepairOpsUpdate((prev) => [
            ...prev.filter((op) => op.repairId !== record.id),
            {
              id: `rep_op_${record.id}_${Date.now()}`,
              type: 'upsert',
              repairId: record.id,
              record,
              tok: record.tok,
              queuedAt: Date.now(),
            },
          ]);
          if (inFlightRepairUpsertsRef.current.get(record.id)?.seq === nextSeq) {
            inFlightRepairUpsertsRef.current.delete(record.id);
          }
          return;
        }

        applyPendingRepairOpsUpdate((prev) =>
          prev.filter((op) => op.repairId !== record.id)
        );

        const prevChain = repairCommitChainsRef.current.get(record.id) ?? Promise.resolve();
        const runTask = prevChain
          .catch(() => {})
          .then(async () => {
            if (shouldSkipSupersededCommit(repairSeqRef.current.get(record.id), nextSeq)) {
              return;
            }
            if (!repairsRef.current.some((r) => r.id === record.id)) {
              if (inFlightRepairUpsertsRef.current.get(record.id)?.seq === nextSeq) {
                inFlightRepairUpsertsRef.current.delete(record.id);
              }
              return;
            }
            try {
              const committed = await commitRepairUpsertToFirestore(
                record,
                user.uid,
                settingsRef.current.shopName
              );
              const curInFlight = inFlightRepairUpsertsRef.current.get(record.id);
              if (committed && (committed.id !== record.id || committed.tok !== record.tok)) {
                applyRepairsUpdate((prev) =>
                  reconcileRekeyedEntityList(
                    prev,
                    new Map([[record.id, committed]]),
                    (a, b) => Date.parse(b.date) - Date.parse(a.date)
                  )
                );
                if (curInFlight?.seq === nextSeq) {
                  inFlightRepairUpsertsRef.current.delete(record.id);
                  const freshSeq = (repairSeqRef.current.get(committed.id) ?? 0) + 1;
                  repairSeqRef.current.set(committed.id, freshSeq);
                  inFlightRepairUpsertsRef.current.set(committed.id, {
                    seq: freshSeq,
                    record: { ...committed, ownerId: user.uid },
                    committedAtMs: Date.now(),
                  });
                }
              } else if (curInFlight?.seq === nextSeq) {
                inFlightRepairUpsertsRef.current.set(record.id, {
                  seq: nextSeq,
                  record: { ...(committed || record), ownerId: user.uid },
                  committedAtMs: Date.now(),
                });
              }
              markSyncSuccess();
            } catch (err) {
              if (!shouldSkipSupersededCommit(repairSeqRef.current.get(record.id), nextSeq)) {
                if (isFirestorePermissionDeniedError(err)) {
                  permissionPausedRef.current = true;
                }
                if (isFirestoreQuotaError(err)) {
                  quotaPausedRef.current = true;
                }
                setSyncError(
                  isFirestorePermissionDeniedError(err)
                    ? 'صلاحيات الكتابة في Firestore مرفوضة على قاعدة البيانات الحالية (يلزم نشر firestore.rules على المشروع). البيانات محفوظة محلياً.'
                    : err instanceof Error
                      ? err.message
                      : 'تعذر المزامنة'
                );
                appendSyncErrorLog({
                  source: 'firestore',
                  operationType: OperationType.WRITE,
                  path: `repairs/${record.id}`,
                  error: err,
                });
                applyPendingRepairOpsUpdate((prev) => [
                  ...prev.filter((op) => op.repairId !== record.id),
                  {
                    id: `rep_op_${record.id}_${Date.now()}`,
                    type: 'upsert',
                    repairId: record.id,
                    record,
                    tok: record.tok,
                    queuedAt: Date.now(),
                  },
                ]);
              }
              if (inFlightRepairUpsertsRef.current.get(record.id)?.seq === nextSeq) {
                inFlightRepairUpsertsRef.current.delete(record.id);
              }
            }
          });
        repairCommitChainsRef.current.set(record.id, runTask);
        return;
      }

      applyPendingRepairOpsUpdate((prev) => [
        ...prev.filter((op) => op.repairId !== record.id),
        {
          id: `rep_op_${record.id}_${Date.now()}`,
          type: 'upsert',
          repairId: record.id,
          record,
          tok: record.tok,
          queuedAt: Date.now(),
        },
      ]);
      if (inFlightRepairUpsertsRef.current.get(record.id)?.seq === nextSeq) {
        inFlightRepairUpsertsRef.current.delete(record.id);
      }
    },
    [
      user,
      isOnline,
      commitRepairUpsertToFirestore,
      applyRepairsUpdate,
      applyPendingRepairOpsUpdate,
      appendSyncErrorLog,
      markSyncSuccess,
    ]
  );

  const saveRepair = useCallback(
    (input: RepairInput): { record: RepairRecord; isNew: boolean } => {
      const existing = input.id
        ? repairsRef.current.find((r) => r.id === input.id)
        : undefined;
      const isNew = !existing;
      const nowIso = new Date().toISOString();

      const record: RepairRecord = existing
        ? {
            ...existing,
            name: input.name.trim().slice(0, 120),
            phone: input.phone.trim().slice(0, 30),
            glassesType: input.glassesType.trim().slice(0, 120),
            weldingType: input.weldingType.trim().slice(0, 120),
            representativeName: input.representativeName.trim().slice(0, 120),
            cost: clampNumber(input.cost),
            paid: clampNumber(input.paid),
            notes: (input.notes || '').trim().slice(0, 240),
            pickupDate: sanitizePickupDate(input.pickupDate),
          }
        : {
            id: generateRepairId(),
            ownerId: user?.uid,
            date: nowIso,
            name: input.name.trim().slice(0, 120),
            phone: input.phone.trim().slice(0, 30),
            glassesType: input.glassesType.trim().slice(0, 120),
            weldingType: input.weldingType.trim().slice(0, 120),
            representativeName: input.representativeName.trim().slice(0, 120),
            cost: clampNumber(input.cost),
            paid: clampNumber(input.paid),
            notes: (input.notes || '').trim().slice(0, 240),
            status: 0,
            hist: [Date.now()],
            tok: generateToken(16),
            pickupDate: sanitizePickupDate(input.pickupDate),
            delivered: false,
          };

      applyRepairsUpdate((prev) => {
        if (existing) {
          return prev.map((item) => (item.id === record.id ? record : item));
        }
        return [record, ...prev];
      });

      queueOrSyncRepairUpsert(record);
      return { record, isNew };
    },
    [user, applyRepairsUpdate, queueOrSyncRepairUpsert]
  );

  const updateRepairStage = useCallback(
    (repairId: string, nextStage: number): RepairRecord | null => {
      const target = repairsRef.current.find((r) => r.id === repairId);
      if (!target) return null;
      const clampedStage = Math.max(0, Math.min(4, Math.trunc(nextStage)));
      const updated: RepairRecord = {
        ...target,
        ownerId: user?.uid || target.ownerId,
        status: clampedStage,
        hist: advanceHist(target.hist, clampedStage, Date.now()),
      };
      applyRepairsUpdate((prev) => prev.map((r) => (r.id === repairId ? updated : r)));
      queueOrSyncRepairUpsert(updated);
      return updated;
    },
    [user?.uid, applyRepairsUpdate, queueOrSyncRepairUpsert]
  );

  const markRepairDelivered = useCallback(
    (repairId: string): RepairRecord | null => {
      const target = repairsRef.current.find((r) => r.id === repairId);
      if (!target) return null;
      const settled = applyRepairDeliverySettlement(target, Date.now());
      const updated: RepairRecord = {
        ...settled,
        ownerId: user?.uid || settled.ownerId,
      };
      applyRepairsUpdate((prev) => prev.map((r) => (r.id === repairId ? updated : r)));
      queueOrSyncRepairUpsert(updated);
      return updated;
    },
    [user?.uid, applyRepairsUpdate, queueOrSyncRepairUpsert]
  );

  const restoreRepairOrder = useCallback(
    (repairId: string): RepairRecord | null => {
      const target = repairsRef.current.find((r) => r.id === repairId);
      if (!target) return null;
      const updated: RepairRecord = {
        ...target,
        ownerId: user?.uid || target.ownerId,
        delivered: false,
      };
      applyRepairsUpdate((prev) => prev.map((r) => (r.id === repairId ? updated : r)));
      queueOrSyncRepairUpsert(updated);
      return updated;
    },
    [user?.uid, applyRepairsUpdate, queueOrSyncRepairUpsert]
  );

  const deleteRepair = useCallback(
    (repairId: string) => {
      const target = repairsRef.current.find((r) => r.id === repairId);
      const delSeq = (repairSeqRef.current.get(repairId) ?? 0) + 1;
      repairSeqRef.current.set(repairId, delSeq);
      inFlightRepairUpsertsRef.current.delete(repairId);
      applyRepairsUpdate((prev) => prev.filter((r) => r.id !== repairId));

      if (user && user.emailVerified && isOnline) {
        applyPendingRepairOpsUpdate((prev) =>
          prev.filter((op) => op.repairId !== repairId)
        );
        const prevChain = repairCommitChainsRef.current.get(repairId) ?? Promise.resolve();
        const delTask = prevChain
          .catch(() => {})
          .then(async () => {
            if (shouldSkipSupersededCommit(repairSeqRef.current.get(repairId), delSeq)) {
              return;
            }
            try {
              await commitRepairDeleteToFirestore(repairId, target?.tok);
              markSyncSuccess();
            } catch (err) {
              setSyncError(err instanceof Error ? err.message : 'تعذر الحذف من السحابة');
              appendSyncErrorLog({
                source: 'firestore',
                operationType: OperationType.DELETE,
                path: `repairs/${repairId}`,
                error: err,
              });
              applyPendingRepairOpsUpdate((prev) => [
                ...prev.filter((op) => op.repairId !== repairId),
                {
                  id: `del_rep_${repairId}_${Date.now()}`,
                  type: 'delete',
                  repairId,
                  tok: target?.tok,
                  queuedAt: Date.now(),
                },
              ]);
            }
          });
        repairCommitChainsRef.current.set(repairId, delTask);
      } else {
        applyPendingRepairOpsUpdate((prev) => [
          ...prev.filter((op) => op.repairId !== repairId),
          {
            id: `del_rep_${repairId}_${Date.now()}`,
            type: 'delete',
            repairId,
            tok: target?.tok,
            queuedAt: Date.now(),
          },
        ]);
      }
    },
    [
      user,
      isOnline,
      applyRepairsUpdate,
      applyPendingRepairOpsUpdate,
      commitRepairDeleteToFirestore,
      appendSyncErrorLog,
      markSyncSuccess,
    ]
  );

  const importRepairs = useCallback(
    (rawArray: unknown[], options?: { forceFreshIds?: boolean }): number => {
      const currentRepairs = repairsRef.current;
      const existingOwnedIds = new Set(currentRepairs.map((r) => r.id));
      const usedTokens = new Set(currentRepairs.map((r) => r.tok));
      const normalized = rawArray
        .map(normalizeRepairRecord)
        .filter((x): x is RepairRecord => x !== null)
        .map((rec) => {
          const foreignOwner =
            Boolean(user?.uid) &&
            Boolean(rec.ownerId) &&
            rec.ownerId !== 'local' &&
            rec.ownerId !== user?.uid;
          const shouldRekey =
            Boolean(options?.forceFreshIds) ||
            (foreignOwner && !existingOwnedIds.has(rec.id)) ||
            rec.id.startsWith('demo_');
          const nextId = shouldRekey ? generateRepairId() : rec.id;
          const nextTok =
            shouldRekey || usedTokens.has(rec.tok) ? generateToken(16) : rec.tok;
          usedTokens.add(nextTok);
          return {
            ...rec,
            id: nextId,
            tok: nextTok,
            ...(user?.uid ? { ownerId: user.uid } : {}),
          };
        });
      if (normalized.length === 0) return 0;

      applyRepairsUpdate((prev) => {
        const map = new Map<string, RepairRecord>();
        for (const r of prev) map.set(r.id, r);
        for (const r of normalized) map.set(r.id, r);
        return Array.from(map.values()).sort(
          (a, b) => Date.parse(b.date) - Date.parse(a.date)
        );
      });

      for (const rec of normalized) {
        queueOrSyncRepairUpsert(rec);
      }
      return normalized.length;
    },
    [user?.uid, applyRepairsUpdate, queueOrSyncRepairUpsert]
  );

  const loadSampleRepairs = useCallback(() => {
    return importRepairs(SAMPLE_REPAIRS, { forceFreshIds: true });
  }, [importRepairs]);

  const queueOrSyncWebProductUpsert = useCallback(
    (product: WebProduct) => {
      const enqueue = () => {
        setPendingWebProductOps((prev) => [
          ...prev.filter((op) => op.productId !== product.id),
          {
            id: `wp_op_${product.id}_${Date.now()}`,
            type: 'upsert',
            productId: product.id,
            product,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueue();
          return;
        }
        void commitWebProductUpsertToFirestore(product, user.uid)
          .then(() => {
            setPendingWebProductOps((prev) => prev.filter((op) => op.productId !== product.id));
            markSyncSuccess();
          })
          .catch((err) => {
            if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
            if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
            setSyncError(err instanceof Error ? err.message : 'تعذر المزامنة');
            appendSyncErrorLog({
              source: 'firestore',
              operationType: OperationType.WRITE,
              path: `webProducts/${product.id}`,
              error: err,
            });
            enqueue();
          });
        return;
      }

      enqueue();
    },
    [user, isOnline, commitWebProductUpsertToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const pushSingleProductToStorefront = useCallback(
    async (product: WebProduct): Promise<{ synced: boolean; note: string }> => {
      const targetUrl = sanitizeWebsiteUrl(settings.websiteUrl);
      let firebaseOk = false;
      let restOk = false;
      let notes: string[] = [];

      if (storefrontUser) {
        try {
          const sfRes = await upsertStorefrontCatalogItem(product);
          if (sfRes.ok) {
            firebaseOk = true;
            if (sfRes.imageTrimmed) {
              notes.push('تمت المزامنة مع الموقع (بدون الصورة المحلية الكبيرة)');
            }
          }
        } catch (err) {
          notes.push(
            err instanceof Error
              ? `تعذر تحديث قاعدة الموقع: ${err.message}`
              : 'تعذر تحديث قاعدة بيانات الموقع'
          );
        }
      }

      if (targetUrl) {
        try {
          const isLens = product.category === 'lenses';
          const payload = isLens
            ? mapWebProductToStorefrontLens(product)
            : mapWebProductToStorefrontProduct(product);
          const slugId = isLens
            ? buildStorefrontSlug(product.id, 'lens')
            : buildStorefrontSlug(product.id, 'prod');
          const res = await authenticatedOperationsFetch('/api/storefront/proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              websiteUrl: targetUrl,
              path: isLens ? `/api/external/lenses/${slugId}` : `/api/external/products/${slugId}`,
              method: 'PUT',
              payload,
            }),
          });
          if (res.ok) {
            const data = (await res.json()) as { ok?: boolean; upstreamStatus?: number };
            if (data.ok) restOk = true;
          }
        } catch {
          // ignore network errors silently when REST bridge is unavailable
        }
      }

      if (firebaseOk || restOk) {
        const msg =
          notes[0] || `تمت مزامنة «${product.name}» تلقائياً مع الموقع`;
        setStorefrontSyncStatus((prev) => ({
          ...prev,
          state: 'ok',
          message: msg,
          lastSyncedAt: Date.now(),
        }));
        return { synced: true, note: msg };
      }

      if (!storefrontUser) {
        const msg = 'اربط حساب إدارة المتجر من أعلى الصفحة لدفع التحديثات مباشرة لموقع الويب';
        setStorefrontSyncStatus((prev) => ({
          ...prev,
          state: 'partial',
          message: msg,
        }));
        return { synced: false, note: msg };
      }

      const fallbackMsg = notes[0] || 'تعذر الوصول الفوري لموقع الويب';
      setStorefrontSyncStatus((prev) => ({
        ...prev,
        state: 'error',
        message: fallbackMsg,
      }));
      return { synced: false, note: fallbackMsg };
    },
    [settings.websiteUrl, storefrontUser]
  );

  const saveWebProduct = useCallback(
    (input: WebProductInput): { product: WebProduct; isNew: boolean } => {
      const existing = input.id ? webProducts.find((p) => p.id === input.id) : undefined;
      const isNew = !existing;
      const nowMs = Date.now();

      const product: WebProduct = existing
        ? {
            ...existing,
            name: input.name.trim().slice(0, 120),
            category: normalizeWebProductCategory(input.category),
            price: clampNumber(input.price),
            colors: sanitizeProductColors(input.colors),
            available: Boolean(input.available),
            notes: (input.notes || '').trim().slice(0, 240),
            photo: sanitizeFramePhoto(input.photo),
            updatedAtMs: nowMs,
          }
        : {
            id: generateWebProductId(),
            ownerId: user?.uid,
            name: input.name.trim().slice(0, 120),
            category: normalizeWebProductCategory(input.category),
            price: clampNumber(input.price),
            colors: sanitizeProductColors(input.colors),
            available: Boolean(input.available),
            notes: (input.notes || '').trim().slice(0, 240),
            photo: sanitizeFramePhoto(input.photo),
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          };

      setWebProducts((prev) => {
        if (existing) {
          return prev
            .map((p) => (p.id === product.id ? product : p))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        }
        return [product, ...prev];
      });

      queueOrSyncWebProductUpsert(product);
      void pushSingleProductToStorefront(product);
      return { product, isNew };
    },
    [webProducts, user, queueOrSyncWebProductUpsert, pushSingleProductToStorefront]
  );

  const toggleWebProductAvailability = useCallback(
    (productId: string, nextAvailable?: boolean): WebProduct | null => {
      const target = webProducts.find((p) => p.id === productId);
      if (!target) return null;
      const next = typeof nextAvailable === 'boolean' ? nextAvailable : !target.available;
      const nowMs = Date.now();
      const updated: WebProduct = {
        ...target,
        available: next,
        updatedAtMs: nowMs,
      };

      setWebProducts((prev) =>
        prev
          .map((p) => (p.id === productId ? updated : p))
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      );

      if (user && user.emailVerified && knownServerWebProductIds.current.has(sanitizeId(productId, 'wp'))) {
        const id = sanitizeId(productId, 'wp');
        void updateDoc(doc(db, 'webProducts', id), {
          available: next,
          updatedAtMs: nowMs,
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          try {
            handleFirestoreWriteError(err, OperationType.UPDATE, `webProducts/${id}`);
          } catch {
            // fallback error state
          }
          setSyncError(err instanceof Error ? err.message : 'تعذر تحديث حالة المنتج');
        });
      } else {
        queueOrSyncWebProductUpsert(updated);
      }

      void pushSingleProductToStorefront(updated);
      return updated;
    },
    [webProducts, user, queueOrSyncWebProductUpsert, pushSingleProductToStorefront]
  );

  const deleteWebProduct = useCallback(
    (productId: string) => {
      const target = webProducts.find((p) => p.id === productId);
      setWebProducts((prev) => prev.filter((p) => p.id !== productId));

      const enqueueDelete = () => {
        setPendingWebProductOps((prev) => [
          ...prev.filter((op) => op.productId !== productId),
          {
            id: `del_wp_${productId}_${Date.now()}`,
            type: 'delete',
            productId,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueueDelete();
        } else {
          void commitWebProductDeleteToFirestore(productId)
            .then(() => {
              setPendingWebProductOps((prev) => prev.filter((op) => op.productId !== productId));
              markSyncSuccess();
            })
            .catch((err) => {
              if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
              if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
              setSyncError(err instanceof Error ? err.message : 'تعذر الحذف من السحابة');
              appendSyncErrorLog({
                source: 'firestore',
                operationType: OperationType.DELETE,
                path: `webProducts/${productId}`,
                error: err,
              });
              enqueueDelete();
            });
        }
      } else {
        enqueueDelete();
      }

      if (target && storefrontUser) {
        void deleteStorefrontCatalogItem(target).catch(() => {});
      }
    },
    [
      webProducts,
      user,
      isOnline,
      storefrontUser,
      commitWebProductDeleteToFirestore,
      appendSyncErrorLog,
      markSyncSuccess,
    ]
  );

  const syncAllProductsToStorefront = useCallback(async (): Promise<{
    synced: number;
    total: number;
    message: string;
  }> => {
    if (!storefrontUser) {
      const msg = 'سجّل الدخول أولاً بحساب إدارة الموقع للمزامنة المباشرة مع المتجر';
      setStorefrontSyncStatus({ state: 'partial', message: msg });
      return { synced: 0, total: webProducts.length, message: msg };
    }
    setStorefrontSyncStatus((prev) => ({
      ...prev,
      state: 'syncing',
      message: 'جاري مزامنة جميع المنتجات والعدسات مع الموقع...',
    }));
    let synced = 0;
    for (const product of webProducts) {
      const res = await pushSingleProductToStorefront(product);
      if (res.synced) synced += 1;
    }
    try {
      const publicCounts = await fetchPublicStorefrontCatalog();
      const msg = `تمت مزامنة ${synced} من ${webProducts.length} منتج مع الموقع بنجاح`;
      setStorefrontSyncStatus({
        state: synced === webProducts.length ? 'ok' : 'partial',
        message: msg,
        publicProductsCount: publicCounts.publishedProductsCount,
        publicLensesCount: publicCounts.publishedLensesCount,
        lastSyncedAt: Date.now(),
      });
      return { synced, total: webProducts.length, message: msg };
    } catch {
      const msg = `تمت مزامنة ${synced} من ${webProducts.length} منتج مع الموقع`;
      setStorefrontSyncStatus({ state: 'ok', message: msg, lastSyncedAt: Date.now() });
      return { synced, total: webProducts.length, message: msg };
    }
  }, [storefrontUser, webProducts, pushSingleProductToStorefront]);

  // WebOrders CRUD + Auto-ingestion from Storefront Firebase & Webhook server + Transfer to WhatsApp Follow-Up
  const queueOrSyncWebOrderUpsert = useCallback(
    (order: WebOrder) => {
      const enqueue = () => {
        setPendingWebOrderOps((prev) => [
          ...prev.filter((op) => op.orderId !== order.id),
          {
            id: `wo_op_${order.id}_${Date.now()}`,
            type: 'upsert',
            orderId: order.id,
            order,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueue();
          return;
        }
        void commitWebOrderUpsertToFirestore(order, user.uid)
          .then(() => {
            setPendingWebOrderOps((prev) => prev.filter((op) => op.orderId !== order.id));
            markSyncSuccess();
          })
          .catch((err) => {
            if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
            if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
            setSyncError(err instanceof Error ? err.message : 'تعذر مزامنة طلبات الموقع');
            appendSyncErrorLog({
              source: 'firestore',
              operationType: OperationType.WRITE,
              path: `webOrders/${order.id}`,
              error: err,
            });
            enqueue();
          });
        return;
      }

      enqueue();
    },
    [user, isOnline, commitWebOrderUpsertToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const upsertIncomingWebOrders = useCallback(
    (incoming: WebOrder[]): number => {
      if (!incoming.length) return 0;

      const normalizedIncoming = incoming
        .map((item) => normalizeWebOrder(item, item.source || 'webhook'))
        .filter((x): x is WebOrder => x !== null);
      if (normalizedIncoming.length === 0) return 0;

      const existingMap = new Map<string, WebOrder>(webOrders.map((o) => [o.id, o]));
      const nextToPersist: WebOrder[] = [];

      for (const order of normalizedIncoming) {
        const prev = existingMap.get(order.id);
        let merged: WebOrder = prev
          ? {
              ...order,
              ownerId: prev.ownerId ?? user?.uid,
              convertedCustomerId: prev.convertedCustomerId || order.convertedCustomerId,
              // Preserve local status progression if locally modified more recently
              status:
                prev.updatedAtMs > order.updatedAtMs ? prev.status : order.status,
              updatedAtMs: Math.max(prev.updatedAtMs, order.updatedAtMs),
            }
          : {
              ...order,
              ownerId: user?.uid,
            };

        if (
          settings.autoTransferWebOrdersToWhatsApp !== false &&
          !merged.convertedCustomerId &&
          !autoConvertedOrderIds.current.has(merged.id) &&
          merged.status !== 'cancelled'
        ) {
          autoConvertedOrderIds.current.add(merged.id);
          const { record } = saveCustomer(mapWebOrderToCustomerInput(merged));
          merged = {
            ...merged,
            convertedCustomerId: record.id,
            updatedAtMs: Date.now(),
          };
        }

        const changed =
          !prev ||
          prev.status !== merged.status ||
          prev.total !== merged.total ||
          prev.convertedCustomerId !== merged.convertedCustomerId ||
          prev.items.length !== merged.items.length;

        if (changed) {
          nextToPersist.push(merged);
        }
        existingMap.set(merged.id, merged);
      }

      if (nextToPersist.length > 0) {
        setWebOrders(
          Array.from(existingMap.values()).sort((a, b) => b.createdAtMs - a.createdAtMs)
        );
        for (const item of nextToPersist) {
          queueOrSyncWebOrderUpsert(item);
        }
      }

      return nextToPersist.length;
    },
    [
      webOrders,
      user?.uid,
      settings.autoTransferWebOrdersToWhatsApp,
      saveCustomer,
      queueOrSyncWebOrderUpsert,
    ]
  );

  const convertWebOrderToCustomer = useCallback(
    (orderId: string): { customer: CustomerRecord; isNew: boolean } | null => {
      const target = webOrders.find((o) => o.id === orderId);
      if (!target) return null;

      if (target.convertedCustomerId) {
        const existingCust = customers.find((c) => c.id === target.convertedCustomerId);
        if (existingCust) {
          return { customer: existingCust, isNew: false };
        }
      }

      autoConvertedOrderIds.current.add(target.id);
      const { record } = saveCustomer(mapWebOrderToCustomerInput(target));
      const updatedOrder: WebOrder = {
        ...target,
        convertedCustomerId: record.id,
        status: target.status === 'pending' ? 'confirmed' : target.status,
        updatedAtMs: Date.now(),
      };
      setWebOrders((prev) =>
        prev.map((o) => (o.id === target.id ? updatedOrder : o))
      );
      queueOrSyncWebOrderUpsert(updatedOrder);

      if (storefrontUser && target.status === 'pending') {
        void updateStorefrontOrderStatus(target.orderCode, 'confirmed').catch(() => {});
      }

      return { customer: record, isNew: true };
    },
    [webOrders, customers, saveCustomer, queueOrSyncWebOrderUpsert, storefrontUser]
  );

  const updateWebOrderStatus = useCallback(
    (orderId: string, nextStatus: WebOrderStatus): WebOrder | null => {
      const target = webOrders.find((o) => o.id === orderId);
      if (!target) return null;
      const updated: WebOrder = {
        ...target,
        status: nextStatus,
        updatedAtMs: Date.now(),
      };
      setWebOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      queueOrSyncWebOrderUpsert(updated);

      if (storefrontUser) {
        void updateStorefrontOrderStatus(target.orderCode, nextStatus).catch(() => {});
      }

      const targetUrl = sanitizeWebsiteUrl(settings.websiteUrl);
      if (targetUrl) {
        void authenticatedOperationsFetch('/api/storefront/proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteUrl: targetUrl,
            path: `/api/external/orders/${encodeURIComponent(target.orderCode)}/status`,
            method: 'PATCH',
            payload: { status: nextStatus },
          }),
        }).catch(() => {});
      }

      return updated;
    },
    [webOrders, queueOrSyncWebOrderUpsert, storefrontUser, settings.websiteUrl]
  );

  const deleteWebOrder = useCallback(
    (orderId: string) => {
      setWebOrders((prev) => prev.filter((o) => o.id !== orderId));

      const enqueueDelete = () => {
        setPendingWebOrderOps((prev) => [
          ...prev.filter((op) => op.orderId !== orderId),
          {
            id: `del_wo_${orderId}_${Date.now()}`,
            type: 'delete',
            orderId,
            queuedAt: Date.now(),
          },
        ]);
      };

      if (user && user.emailVerified) {
        if (!isOnline || quotaPausedRef.current || permissionPausedRef.current) {
          enqueueDelete();
        } else {
          void commitWebOrderDeleteToFirestore(orderId)
            .then(() => {
              setPendingWebOrderOps((prev) => prev.filter((op) => op.orderId !== orderId));
              markSyncSuccess();
            })
            .catch((err) => {
              if (isFirestorePermissionDeniedError(err)) permissionPausedRef.current = true;
              if (isFirestoreQuotaError(err)) quotaPausedRef.current = true;
              setSyncError(err instanceof Error ? err.message : 'تعذر حذف طلب الموقع');
              appendSyncErrorLog({
                source: 'firestore',
                operationType: OperationType.DELETE,
                path: `webOrders/${orderId}`,
                error: err,
              });
              enqueueDelete();
            });
        }
      } else {
        enqueueDelete();
      }
      void authenticatedOperationsFetch(`/api/storefront/webhook-orders/${encodeURIComponent(orderId)}`, {
        method: 'DELETE',
      }).catch(() => {});
    },
    [user, isOnline, commitWebOrderDeleteToFirestore, appendSyncErrorLog, markSyncSuccess]
  );

  const pullOrdersFromStorefrontNow = useCallback(async (): Promise<{
    importedCount: number;
    webhookCount: number;
    firebaseCount: number;
    apiReachable: boolean;
    note: string;
  }> => {
    let webhookCount = 0;
    let firebaseCount = 0;
    let apiReachable = false;
    const gathered: WebOrder[] = [];

    // 1. Pull from local Express webhook ingestion queue
    try {
      const res = await authenticatedOperationsFetch('/api/storefront/webhook-orders');
      if (res.ok) {
        const data = (await res.json()) as { orders?: unknown[] };
        if (Array.isArray(data.orders)) {
          for (const raw of data.orders) {
            const norm = normalizeWebOrder(raw, 'webhook');
            if (norm) {
              gathered.push(norm);
              webhookCount += 1;
            }
          }
        }
      }
    } catch {
      // ignore offline webhook poll
    }

    // 2. Pull from Storefront Firebase if admin connected
    if (storefrontUser) {
      try {
        const sfOrders = await fetchStorefrontOrdersOnce();
        firebaseCount = sfOrders.length;
        gathered.push(...sfOrders);
      } catch {
        // handled below via state
      }
    }

    // 3. Probe Storefront REST API /api/external/orders via server-side proxy
    const targetUrl = sanitizeWebsiteUrl(settings.websiteUrl);
    if (targetUrl) {
      try {
        const proxyRes = await authenticatedOperationsFetch('/api/storefront/proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteUrl: targetUrl,
            path: '/api/external/orders',
            method: 'GET',
          }),
        });
        if (proxyRes.ok) {
          const data = (await proxyRes.json()) as {
            ok?: boolean;
            upstreamStatus?: number;
            data?: { orders?: unknown[] } | unknown[];
          };
          if (data.ok) {
            apiReachable = true;
            const list = Array.isArray(data.data)
              ? data.data
              : data.data && typeof data.data === 'object' && Array.isArray(data.data.orders)
              ? data.data.orders
              : [];
            for (const raw of list) {
              const norm = normalizeWebOrder(raw, 'api');
              if (norm) gathered.push(norm);
            }
          }
        }
      } catch {
        // ignore network error
      }
    }

    const importedCount = upsertIncomingWebOrders(gathered);
    const note = storefrontUser
      ? `تمت المزامنة: ${firebaseCount} طلب من قاعدة الموقع و${webhookCount} عبر Webhook`
      : apiReachable
      ? `تمت المزامنة مع API الموقع (${gathered.length} طلب)`
      : `تم فحص الطلبات الواردة (${webhookCount} عبر Webhook) — اربط حساب إدارة المتجر لمزامنة Firebase المباشرة`;

    return { importedCount, webhookCount, firebaseCount, apiReachable, note };
  }, [storefrontUser, settings.websiteUrl, upsertIncomingWebOrders]);

  // Keep a ref to latest upsertIncomingWebOrders so polling & Storefront snapshot never churn
  const upsertIncomingWebOrdersRef = useRef(upsertIncomingWebOrders);
  useEffect(() => {
    upsertIncomingWebOrdersRef.current = upsertIncomingWebOrders;
  }, [upsertIncomingWebOrders]);

  // Live subscription to Storefront Firebase `orders` when Storefront Admin is signed in
  useEffect(() => {
    if (!storefrontUser) return;
    const unsub = subscribeStorefrontOrders(
      (orders) => {
        upsertIncomingWebOrdersRef.current(orders);
      },
      (err) => {
        setStorefrontSyncStatus((prev) => ({
          ...prev,
          state: 'error',
          message: `تنبيه قراءة طلبات الموقع: ${err.message}`,
        }));
      }
    );
    return unsub;
  }, [storefrontUser]);

  // Poll local webhook receiver every 15s (plus on mount) so orders posted from storefront appear automatically
  useEffect(() => {
    if (!user || !user.emailVerified) return;
    let active = true;
    const pollWebhook = async () => {
      try {
        const res = await authenticatedOperationsFetch('/api/storefront/webhook-orders');
        if (!res.ok || !active) return;
        const data = (await res.json()) as { orders?: unknown[] };
        if (Array.isArray(data.orders) && data.orders.length > 0 && active) {
          const normalized = data.orders
            .map((raw) => normalizeWebOrder(raw, 'webhook'))
            .filter((x): x is WebOrder => x !== null);
          if (normalized.length > 0) {
            upsertIncomingWebOrdersRef.current(normalized);
          }
        }
      } catch {
        // ignore transient poll failures
      }
    };
    void pollWebhook();
    const timer = window.setInterval(() => void pollWebhook(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user]);

  const signInStorefront = useCallback(async () => {
    const signedUser = await signInStorefrontAdmin();
    setStorefrontUser(signedUser);
    return signedUser;
  }, []);

  const signOutStorefront = useCallback(async () => {
    await signOutStorefrontAdmin();
    setStorefrontUser(null);
  }, []);

  const checkCloudConnection = useCallback(
    async (options?: { force?: boolean }): Promise<FirestoreConnectionCheck> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offlineState: FirestoreConnectionCheck = {
          status: 'offline',
          checkedAt: Date.now(),
          latencyMs: 0,
          message: 'الجهاز غير متصل بالإنترنت حالياً؛ العمل مستمر في الوضع المحلي.',
        };
        setConnectionCheck(offlineState);
        return offlineState;
      }
      setConnectionCheck((prev) => ({ ...prev, status: 'checking' }));
      const res = await testConnection(options);
      const next: FirestoreConnectionCheck = {
        status: res.status,
        checkedAt: res.checkedAt,
        latencyMs: res.latencyMs,
        message: res.message,
      };
      setConnectionCheck(next);
      if (res.status === 'connected') {
        markSyncSuccess();
      } else if (res.status === 'error') {
        if (isFirestoreQuotaError(res.message) || res.message.includes('الحصة اليومية')) {
          quotaPausedRef.current = true;
        }
        appendSyncErrorLog({
          source: 'connection',
          operationType: OperationType.GET,
          path: 'test/connection',
          error: new Error(res.message),
        });
      }
      return next;
    },
    [appendSyncErrorLog, markSyncSuccess]
  );

  useEffect(() => {
    if (isOnline && !isFirestoreQuotaCooldownActive()) {
      recentFailedCustomerRetryAtRef.current.clear();
      void checkCloudConnection();
    }
  }, [isOnline, checkCloudConnection]);

  const manualSync = useCallback(async () => {
    clearFirestoreQuotaExceeded({ notify: true });
    quotaPausedRef.current = false;
    permissionPausedRef.current = false;
    quotaWarnedRef.current = false;
    unavailableWarnedRef.current = false;
    const res = await checkCloudConnection({ force: true });
    if (res.status === 'connected' || (res.status !== 'error' && user && user.emailVerified)) {
      await flushPendingOps({ force: true });
    }
  }, [checkCloudConnection, flushPendingOps, user]);

  const clearSyncErrorLogs = useCallback(() => {
    setSyncErrorLogs([]);
    setSyncError(null);
  }, []);

  const removePendingSyncOp = useCallback(
    (collectionName: SyncCollectionKey, opId: string) => {
      switch (collectionName) {
        case 'customers':
          applyPendingOpsUpdate((prev) => prev.filter((op) => op.id !== opId));
          break;
        case 'customerProfiles':
          setPendingProfileOps((prev) => prev.filter((op) => op.id !== opId));
          break;
        case 'families':
          setPendingFamilyOps((prev) => prev.filter((op) => op.id !== opId));
          break;
        case 'prices':
          setPendingPriceOps((prev) => prev.filter((op) => op.id !== opId));
          break;
        case 'repairs':
          applyPendingRepairOpsUpdate((prev) => prev.filter((op) => op.id !== opId));
          break;
        case 'webProducts':
          setPendingWebProductOps((prev) => prev.filter((op) => op.id !== opId));
          break;
        case 'webOrders':
          setPendingWebOrderOps((prev) => prev.filter((op) => op.id !== opId));
          break;
      }
    },
    [applyPendingOpsUpdate, applyPendingRepairOpsUpdate]
  );

  const pendingSyncBreakdown = useMemo(() => {
    const counts: Record<SyncCollectionKey, number> = {
      customers: pendingOps.length,
      customerProfiles: pendingProfileOps.length,
      families: pendingFamilyOps.length,
      prices: pendingPriceOps.length,
      repairs: pendingRepairOps.length,
      webProducts: pendingWebProductOps.length,
      webOrders: pendingWebOrderOps.length,
    };
    const items: PendingSyncSummaryItem[] = [
      ...pendingOps.map((op) => ({
        id: op.id,
        collection: 'customers' as const,
        type: op.type,
        docId: op.customerId,
        label: op.record?.name || op.customerId,
        queuedAt: op.queuedAt,
      })),
      ...pendingProfileOps.map((op) => ({
        id: op.id,
        collection: 'customerProfiles' as const,
        type: op.type,
        docId: op.profileId,
        label: op.profile?.name || op.profileId,
        queuedAt: op.queuedAt,
      })),
      ...pendingFamilyOps.map((op) => ({
        id: op.id,
        collection: 'families' as const,
        type: op.type,
        docId: op.familyId,
        label: op.family?.name || op.familyId,
        queuedAt: op.queuedAt,
      })),
      ...pendingPriceOps.map((op) => ({
        id: op.id,
        collection: 'prices' as const,
        type: op.type,
        docId: op.priceId,
        label: op.item?.name || op.priceId,
        queuedAt: op.queuedAt,
      })),
      ...pendingRepairOps.map((op) => ({
        id: op.id,
        collection: 'repairs' as const,
        type: op.type,
        docId: op.repairId,
        label: op.record?.name || op.repairId,
        queuedAt: op.queuedAt,
      })),
      ...pendingWebProductOps.map((op) => ({
        id: op.id,
        collection: 'webProducts' as const,
        type: op.type,
        docId: op.productId,
        label: op.product?.name || op.productId,
        queuedAt: op.queuedAt,
      })),
      ...pendingWebOrderOps.map((op) => ({
        id: op.id,
        collection: 'webOrders' as const,
        type: op.type,
        docId: op.orderId,
        label: op.order?.customerName || op.order?.orderCode || op.orderId,
        queuedAt: op.queuedAt,
      })),
    ].sort((a, b) => b.queuedAt - a.queuedAt);

    return {
      total:
        counts.customers +
        counts.customerProfiles +
        counts.families +
        counts.prices +
        counts.repairs +
        counts.webProducts +
        counts.webOrders,
      counts,
      items,
    };
  }, [
    pendingOps,
    pendingProfileOps,
    pendingFamilyOps,
    pendingPriceOps,
    pendingRepairOps,
    pendingWebProductOps,
    pendingWebOrderOps,
  ]);

  const totalPendingCount = pendingSyncBreakdown.total;

  const syncState: SyncState = useMemo(() => {
    if (syncError) return 'error';
    if (!isOnline) return 'offline';
    if (!user) return 'local-only';
    if (firestorePendingWrites || totalPendingCount > 0) {
      return 'syncing';
    }
    return 'synced';
  }, [syncError, isOnline, user, firestorePendingWrites, totalPendingCount]);

  const submitCustomerFeedback = useCallback(
    async (
      tok: string,
      input: OrderFeedbackInput,
      meta?: { ownerId?: string; customerId?: string; customerName?: string }
    ): Promise<OrderFeedbackRecord | null> => {
      const cleanTok = sanitizeToken(tok);
      if (!cleanTok || cleanTok.length < 8) return null;

      const localCustomer = customers.find((c) => c.tok === cleanTok);
      const nowMs = Date.now();
      const needsAdjustment = Boolean(input.needsAdjustment);
      const record: OrderFeedbackRecord = {
        tok: cleanTok,
        ownerId: meta?.ownerId || localCustomer?.ownerId || user?.uid,
        customerId: meta?.customerId || localCustomer?.id || cleanTok,
        customerName:
          String(meta?.customerName || localCustomer?.name || 'عميل').trim().slice(0, 120) ||
          'عميل',
        serviceRating: sanitizeFeedbackRating(input.serviceRating),
        glassesRating: sanitizeFeedbackRating(input.glassesRating),
        needsAdjustment,
        adjustmentDetails: needsAdjustment
          ? String(input.adjustmentDetails || '').trim().slice(0, 500)
          : '',
        comment: String(input.comment || '').trim().slice(0, 500),
        adjustmentStatus: needsAdjustment ? 'pending' : 'none',
        submittedAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      setOrderFeedbacks((prev) => {
        const next = [record, ...prev.filter((item) => item.tok !== cleanTok)];
        return next.sort((a, b) => b.submittedAtMs - a.submittedAtMs);
      });

      if (record.ownerId) {
        try {
          await setDoc(doc(db, 'orderFeedback', cleanTok), {
            tok: record.tok,
            ownerId: record.ownerId,
            customerId: sanitizeId(record.customerId),
            customerName: record.customerName,
            serviceRating: record.serviceRating,
            glassesRating: record.glassesRating,
            needsAdjustment: record.needsAdjustment,
            adjustmentDetails: record.adjustmentDetails,
            comment: record.comment,
            adjustmentStatus: record.adjustmentStatus,
            submittedAtMs: record.submittedAtMs,
            updatedAtMs: record.updatedAtMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          if (!user) {
            throw err;
          }
          // Keeps local feedback record intact on shop device when track doc isn't synced yet
        }
      }

      return record;
    },
    [customers, user]
  );

  const resolveOrderFeedbackAdjustment = useCallback(
    async (tok: string): Promise<OrderFeedbackRecord | null> => {
      const cleanTok = sanitizeToken(tok);
      const target = orderFeedbacks.find((item) => item.tok === cleanTok);
      if (!target) return null;
      const nowMs = Date.now();
      const updated: OrderFeedbackRecord = {
        ...target,
        adjustmentStatus: 'resolved',
        updatedAtMs: nowMs,
      };
      setOrderFeedbacks((prev) =>
        prev.map((item) => (item.tok === cleanTok ? updated : item))
      );

      if (user && user.emailVerified) {
        try {
          await updateDoc(doc(db, 'orderFeedback', cleanTok), {
            adjustmentStatus: 'resolved',
            updatedAtMs: nowMs,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Local update already applied cleanly
        }
      }

      return updated;
    },
    [orderFeedbacks, user]
  );

  const deleteOrderFeedback = useCallback(
    async (tok: string): Promise<OrderFeedbackRecord | null> => {
      const cleanTok = sanitizeToken(tok);
      if (!cleanTok) return null;
      const target = orderFeedbacks.find((item) => item.tok === cleanTok) ?? null;
      if (!target) return null;

      setOrderFeedbacks((prev) => prev.filter((item) => item.tok !== cleanTok));

      if (user && user.emailVerified) {
        try {
          await deleteDoc(doc(db, 'orderFeedback', cleanTok));
        } catch (err) {
          appendSyncErrorLog({
            source: 'firestore',
            operationType: OperationType.DELETE,
            path: `orderFeedback/${cleanTok}`,
            error: err,
          });
          try {
            handleFirestoreWriteError(err, OperationType.DELETE, `orderFeedback/${cleanTok}`);
          } catch {
            // Structured error logged while local deletion stays responsive
          }
        }
      }

      return target;
    },
    [orderFeedbacks, user, appendSyncErrorLog]
  );

  return {
    user,
    authReady,
    isOnline,
    syncState,
    syncError,
    pendingCount: totalPendingCount,
    firestorePendingWrites,
    lastSuccessfulSyncAt,
    connectionCheck,
    pendingSyncBreakdown,
    syncErrorLogs,
    customers,
    customerProfiles,
    families,
    priceItems,
    repairs,
    webProducts,
    webOrders,
    orderFeedbacks,
    storefrontUser,
    storefrontSyncStatus,
    trackingSyncStatus,
    settings,
    saveCustomer,
    createNewCustomerProfile,
    updateCustomerProfileDetails,
    createFamilyGroup,
    linkExistingCustomerToFamily,
    addNewFamilyMember,
    setFamilyPrimaryCustomer,
    updateFamilyMemberRole,
    unlinkCustomerFromFamily,
    updateOrderStage,
    markCustomerDelivered,
    restoreCustomerOrder,
    deleteCustomer,
    importCustomers,
    loadSampleData,
    syncAllTrackingOrders,
    savePriceItem,
    deletePriceItem,
    loadStarterPriceItems,
    saveRepair,
    updateRepairStage,
    markRepairDelivered,
    restoreRepairOrder,
    deleteRepair,
    importRepairs,
    loadSampleRepairs,
    saveWebProduct,
    toggleWebProductAvailability,
    deleteWebProduct,
    syncAllProductsToStorefront,
    signInStorefront,
    signOutStorefront,
    upsertIncomingWebOrders,
    convertWebOrderToCustomer,
    updateWebOrderStatus,
    deleteWebOrder,
    pullOrdersFromStorefrontNow,
    updateSettings,
    submitCustomerFeedback,
    resolveOrderFeedbackAdjustment,
    deleteOrderFeedback,
    flushPendingOps,
    manualSync,
    checkCloudConnection,
    clearSyncErrorLogs,
    removePendingSyncOp,
  };
}
