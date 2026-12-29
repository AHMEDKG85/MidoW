export type EyeTuple = [string, string, string];

export type UsageType = 'distance' | 'reading' | 'distance_reading' | '';

export const USAGE_TYPE_LABELS: Record<Exclude<UsageType, ''>, string> = {
  distance: 'مسافات',
  reading: 'قراءة',
  distance_reading: 'مسافات وقراءة',
};

export type FamilyRelationship = 'father' | 'mother' | 'brother' | 'sister' | 'son';

export const FAMILY_RELATIONSHIP_LABELS: Record<FamilyRelationship, string> = {
  father: 'أب',
  mother: 'أم',
  brother: 'أخ',
  sister: 'أخت',
  son: 'ابن',
};

export interface InvoiceGlassesItem {
  id: string;
  frame: string;
  lens: string;
  framePrice: number;
  lensPrice: number;
  usageType: UsageType;
  r: EyeTuple;
  l: EyeTuple;
  readingR?: EyeTuple | null;
  readingL?: EyeTuple | null;
  add?: string;
  ipd?: string;
  invVariantId?: string;
  invQty?: number;
  qrFrameScanned?: boolean;
  qrLensRScanned?: boolean;
  qrLensLScanned?: boolean;
  qrLensRSheetId?: string;
  qrLensLSheetId?: string;
}

export interface CustomerProfileDefaultRx {
  usageType: UsageType;
  r: EyeTuple;
  l: EyeTuple;
  readingR?: EyeTuple | null;
  readingL?: EyeTuple | null;
  add?: string;
  ipd?: string;
}

export interface CustomerProfile {
  id: string;
  ownerId?: string;
  name: string;
  phone: string;
  birthday: string;
  familyId?: string;
  familyRole?: FamilyRelationship | '';
  defaultRx?: CustomerProfileDefaultRx | null;
  notes?: string;
  referralCode?: string;
  referralPoints?: number;
  referralCount?: number;
  createdAtMs: number;
  updatedAtMs: number;
  isVirtual?: boolean;
}

export interface FamilyMemberLink {
  customerId: string;
  role: FamilyRelationship;
  addedAtMs: number;
}

export interface FamilyGroup {
  id: string;
  ownerId?: string;
  name: string;
  primaryCustomerId: string;
  members: FamilyMemberLink[];
  notes?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CustomerRecord {
  id: string;
  ownerId?: string;
  date: string;
  name: string;
  phone: string;
  frame: string;
  lens: string;
  framePrice?: number;
  lensPrice?: number;
  total: number;
  paid: number;
  photo: string;
  r: EyeTuple;
  l: EyeTuple;
  readingR?: EyeTuple | null;
  readingL?: EyeTuple | null;
  glassesItems?: InvoiceGlassesItem[];
  customerProfileId?: string;
  familyId?: string;
  familyRole?: FamilyRelationship | '';
  add?: string;
  ipd?: string;
  birthday?: string;
  usageType?: UsageType;
  status: number;
  hist: Array<number | null>;
  tok: string;
  trackingPin?: string;
  pickupDate: string;
  delivered: boolean;
  referralCode?: string;
  referredByCode?: string;
  referredByCustomerId?: string;
  referralDiscountApplied?: number;
}

export interface TrackOrderRecord {
  tok: string;
  ownerId: string;
  customerId: string;
  shopName: string;
  n: string;
  frame: string;
  lens: string;
  total: number;
  paid: number;
  ph: string;
  r: EyeTuple;
  l: EyeTuple;
  readingR?: EyeTuple | null;
  readingL?: EyeTuple | null;
  glassesItems?: InvoiceGlassesItem[];
  add?: string;
  ipd?: string;
  usageType?: UsageType;
  s: number;
  h: Array<number | null>;
  pickupDate: string;
  delivered: boolean;
  pinHash?: string;
  pinCustomSet?: boolean;
  linktreeUrl?: string;
}

export interface RepairRecord {
  id: string;
  ownerId?: string;
  date: string;
  name: string;
  phone: string;
  glassesType: string;
  weldingType: string;
  representativeName: string;
  cost: number;
  paid: number;
  notes: string;
  status: number;
  hist: Array<number | null>;
  tok: string;
  pickupDate: string;
  delivered: boolean;
}

export interface RepairTrackRecord {
  tok: string;
  ownerId: string;
  repairId: string;
  shopName: string;
  n: string;
  glassesType: string;
  weldingType: string;
  representativeName: string;
  cost: number;
  paid: number;
  s: number;
  h: Array<number | null>;
  pickupDate: string;
  delivered: boolean;
}

export type UiLanguage = 'ar' | 'en';

export interface ShopSettings {
  shopName: string;
  autoWhatsApp: boolean;
  waTemplate: string;
  readyWaTemplate?: string;
  feedbackWaTemplate?: string;
  birthdayWaTemplate?: string;
  publicBaseUrl: string;
  trackingPortalUrl?: string;
  websiteUrl?: string;
  linktreeUrl?: string;
  autoTransferWebOrdersToWhatsApp?: boolean;
  uiLanguage?: UiLanguage;
  examRenewalEnabled?: boolean;
  examRenewalMonths?: number;
  renewalWaTemplate?: string;
  winbackEnabled?: boolean;
  winbackInactiveMonths?: number;
  winbackWaTemplate?: string;
  referralEnabled?: boolean;
  referralDiscountAmount?: number;
  referralDiscountPercent?: number;
  referralPointsReward?: number;
  referralWaTemplate?: string;
  lensSuggestionEnabled?: boolean;
  phoneValidationEnabled?: boolean;
  quickSearchEnabled?: boolean;
  qrQuickDeliverEnabled?: boolean;
}

export type AdjustmentStatus = 'none' | 'pending' | 'resolved';

export interface OrderFeedbackRecord {
  tok: string;
  ownerId?: string;
  customerId: string;
  customerName: string;
  serviceRating: number;
  glassesRating: number;
  needsAdjustment: boolean;
  adjustmentDetails: string;
  comment: string;
  adjustmentStatus: AdjustmentStatus;
  submittedAtMs: number;
  updatedAtMs: number;
}

export interface OrderFeedbackInput {
  serviceRating: number;
  glassesRating: number;
  needsAdjustment: boolean;
  adjustmentDetails?: string;
  comment?: string;
}

export type PriceItemCategory = 'frame' | 'lens' | 'service';

export const PRICE_CATEGORY_LABELS: Record<PriceItemCategory, string> = {
  frame: 'شمبر',
  lens: 'عدسات',
  service: 'خدمات وإصلاحات',
};

export interface PriceItem {
  id: string;
  ownerId?: string;
  name: string;
  category: PriceItemCategory;
  price: number;
  notes: string;
  photo?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PendingSyncOp {
  id: string;
  type: 'upsert' | 'delete';
  customerId: string;
  record?: CustomerRecord;
  tok?: string;
  queuedAt: number;
}

export interface PendingPriceSyncOp {
  id: string;
  type: 'upsert' | 'delete';
  priceId: string;
  item?: PriceItem;
  queuedAt: number;
}

export interface PendingRepairSyncOp {
  id: string;
  type: 'upsert' | 'delete';
  repairId: string;
  record?: RepairRecord;
  tok?: string;
  queuedAt: number;
}

export interface PendingCustomerProfileSyncOp {
  id: string;
  type: 'upsert' | 'delete';
  profileId: string;
  profile?: CustomerProfile;
  queuedAt: number;
}

export interface PendingFamilySyncOp {
  id: string;
  type: 'upsert' | 'delete';
  familyId: string;
  family?: FamilyGroup;
  queuedAt: number;
}

export type WebProductCategory =
  | 'medical_glasses'
  | 'sunglasses'
  | 'lenses'
  | 'contact_lenses'
  | 'accessories';

export const WEB_PRODUCT_CATEGORY_LABELS: Record<WebProductCategory, string> = {
  medical_glasses: 'نظارة طبية',
  sunglasses: 'نظارات شمسية',
  lenses: 'عدسات',
  contact_lenses: 'عدسات لاصقة',
  accessories: 'إكسسوارات',
};

export interface WebProduct {
  id: string;
  ownerId?: string;
  name: string;
  category: WebProductCategory;
  price: number;
  colors: string[];
  available: boolean;
  notes: string;
  photo: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PendingWebProductSyncOp {
  id: string;
  type: 'upsert' | 'delete';
  productId: string;
  product?: WebProduct;
  queuedAt: number;
}

export type WebOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export const WEB_ORDER_STATUS_LABELS: Record<WebOrderStatus, string> = {
  pending: 'طلب جديد',
  confirmed: 'تم التأكيد',
  preparing: 'جاري التجهيز',
  ready: 'جاهز للاستلام',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
};

export interface WebOrderItem {
  id: string;
  productId?: string;
  productSlug?: string;
  productName: string;
  category: string;
  variantId?: string;
  colorName: string;
  colorHex: string;
  imageUrl: string;
  framePrice: number;
  lensId?: string;
  lensName: string;
  lensPrice: number;
  quantity: number;
  orderType: 'standard' | 'preorder';
}

export interface WebOrderPrescriptionEye {
  sph: string;
  cyl: string;
  axis: string;
  add?: string;
}

export interface WebOrderPrescription {
  mode: string;
  od: WebOrderPrescriptionEye;
  os: WebOrderPrescriptionEye;
  ipd: string;
  imageUrl: string;
}

export type WebOrderSource = 'storefront_firebase' | 'webhook' | 'api' | 'manual';

export interface WebOrder {
  id: string;
  ownerId?: string;
  orderCode: string;
  invoiceNumber: string;
  orderType: 'standard' | 'preorder';
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  items: WebOrderItem[];
  prescription: WebOrderPrescription | null;
  frameSubtotal: number;
  lensSubtotal: number;
  total: number;
  status: WebOrderStatus;
  source: WebOrderSource;
  convertedCustomerId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PendingWebOrderSyncOp {
  id: string;
  type: 'upsert' | 'delete';
  orderId: string;
  order?: WebOrder;
  queuedAt: number;
}

export type NavPage =
  | 'customers'
  | 'orders'
  | 'inventory'
  | 'lens-inventory'
  | 'web-orders'
  | 'repairs'
  | 'repair-orders'
  | 'archive'
  | 'prices'
  | 'stats'
  | 'settings'
  | 'sync-status'
  | 'web-control';

export type AppPage = NavPage | 'track' | 'rtrack';

export type SyncState = 'synced' | 'syncing' | 'offline' | 'local-only' | 'error';

export type SyncCollectionKey =
  | 'customers'
  | 'customerProfiles'
  | 'families'
  | 'prices'
  | 'repairs'
  | 'webProducts'
  | 'webOrders';

export interface FirestoreConnectionCheck {
  status: 'unknown' | 'checking' | 'connected' | 'offline' | 'error';
  checkedAt?: number | null;
  latencyMs?: number | null;
  message?: string;
}

export interface PendingSyncSummaryItem {
  id: string;
  collection: SyncCollectionKey;
  type: 'upsert' | 'delete';
  docId: string;
  label: string;
  queuedAt: number;
}

export interface SyncErrorLogEntry {
  id: string;
  timestamp: number;
  source: 'flush' | 'firestore' | 'listener' | 'settings' | 'connection' | 'storefront';
  operationType: string;
  path: string | null;
  code: string;
  message: string;
  diagnosis: string;
  authEmail?: string | null;
  authUid?: string | null;
  emailVerified?: boolean | null;
  rawJson?: string;
}

export const ORDER_READY_STAGE = 4;

export const ORDER_STAGE_ITEMS = [
  { value: 0, label: 'تم استلام الطلب' },
  { value: ORDER_READY_STAGE, label: 'النظارة جاهزة للاستلام' },
] as const;

export const ORDER_STAGES = [
  'تم استلام الطلب',
  'النظارة جاهزة للاستلام',
] as const;

export const REPAIR_STAGES = [
  'تم استلام النظارة للتصليح',
  'جاري الفحص والتجهيز',
  'تحت التصليح واللحام',
  'جاري التلميع والمراجعة',
  'التصليح جاهز للاستلام',
] as const;

export const LEGACY_DEFAULT_WA_TEMPLATE =
  'أهلاً {name}، طلب نظارتك في {shop} وصل الآن لمرحلة: «{status}».\nتابع حالة نظارتك خطوة بخطوة من هنا:\n{link}';

export const LEGACY_DEFAULT_READY_WA_TEMPLATE =
  'أهلاً {name}، يسعدنا إبلاغك بأن نظارتك في {shop} أصبحت جاهزة للاستلام الآن!{details}\nمن فضلك توجّه إلى الفرع لاستلام نظارتك.{payment}\nرابط المتابعة:\n{link}';

export const PREVIOUS_PORTAL_WA_TEMPLATE =
  'أهلاً {name}، طلب نظارتك في {shop} وصل الآن لمرحلة: «{status}».\nالشمبر: {frame} | العدسات: {lens}\nالمتبقي: {rest} جنيه\nرمز التتبع: {code}\nكلمة المرور (PIN): {pin}\nرابط المتابعة:\n{link}';

export const PREVIOUS_PORTAL_READY_WA_TEMPLATE =
  'أهلاً {name}، يسعدنا إبلاغك بأن نظارتك في {shop} أصبحت جاهزة للاستلام الآن!{details}\nمن فضلك توجّه إلى الفرع لاستلام نظارتك.{payment}\nرمز التتبع: {code}\nكلمة المرور (PIN): {pin}\nرابط المتابعة:\n{link}';

export const PREVIOUS_DIRECT_WA_TEMPLATE =
  'أهلاً {name}، طلب نظارتك في {shop} وصل الآن لمرحلة: «{status}».\nالشمبر: {frame} | العدسات: {lens}\nالمتبقي: {rest} جنيه\nتابع حالة نظارتك خطوة بخطوة من هنا:\n{link}';

export const PREVIOUS_DIRECT_READY_WA_TEMPLATE =
  'أهلاً {name}، يسعدنا إبلاغك بأن نظارتك في {shop} أصبحت جاهزة للاستلام الآن!{details}\nمن فضلك توجّه إلى الفرع لاستلام نظارتك.{payment}\nرابط المتابعة:\n{link}';

export const PREVIOUS_CODE_PIN_WA_TEMPLATE =
  'أهلاً {name}، طلب نظارتك في {shop} وصل الآن لمرحلة: «{status}».\nالشمبر: {frame} | العدسات: {lens}\nالمتبقي: {rest} جنيه\nرمز الطلب: {code}\nرمز الدخول (PIN): {pin}\nتابع حالة نظارتك خطوة بخطوة من هنا:\n{link}';

export const PREVIOUS_CODE_PIN_READY_WA_TEMPLATE =
  'أهلاً {name}، يسعدنا إبلاغك بأن نظارتك في {shop} أصبحت جاهزة للاستلام الآن!{details}\nمن فضلك توجّه إلى الفرع لاستلام نظارتك.{payment}\nرمز الطلب: {code}\nرمز الدخول (PIN): {pin}\nرابط المتابعة:\n{link}';

export const DEFAULT_WA_TEMPLATE =
  'أهلاً {name}، طلب نظارتك في {shop} وصل الآن لمرحلة: «{status}».\nالشمبر: {frame} | العدسات: {lens}\nالمتبقي: {rest} جنيه\nتابع حالة نظارتك خطوة بخطوة من هنا:\n{link}';

export const DEFAULT_READY_WA_TEMPLATE =
  'أهلاً {name}، يسعدنا إبلاغك بأن نظارتك في {shop} أصبحت جاهزة للاستلام الآن!{details}\nمن فضلك توجّه إلى الفرع لاستلام نظارتك.{payment}\nرابط المتابعة:\n{link}';

export const DEFAULT_FEEDBACK_WA_TEMPLATE =
  'أهلاً {name}، سعدنا بتسليم نظارتك من {shop} ونتمنى لك رؤية مريحة دائماً!\nيهمنا رأيك جداً: يمكنك تقييم النظارة والخدمة أو إبلاغنا إذا كان هناك أي شيء يحتاج ضبط أو تعديل من هنا:\n{link}';

export const DEFAULT_BIRTHDAY_WA_TEMPLATE =
  'كل سنة وأنت طيب يا {name}! بمناسبة عيد ميلادك، يتمنى لك {shop} عاماً مليئاً بالسعادة والصحة، ويسعدنا دائماً خدمتك بعروضنا المميزة.';

export const DEFAULT_RENEWAL_WA_TEMPLATE =
  'أهلاً {name}، حابين نطمن على نظرك في {shop}! مرّ حوالي {months} شهور على آخر كشف نظارة بتاريخ {date}. بننصح بفحص دوري للنظر — نورنا في أي وقت وهنجهز لك أفضل عروض العدسات والشمبرات!';

export const DEFAULT_WINBACK_WA_TEMPLATE =
  'أهلاً {name}، وحشتنا زيارتك في {shop}! بقى لنا فترة مش شايفينك ({months} شهور). يسعدنا تقديم خصم {discount} على فحصك أو نظارتك الجديدة عند زيارتك هذا الأسبوع!';

export const DEFAULT_REFERRAL_WA_TEMPLATE =
  'أهلاً {name}! خصم خاص من {shop} لك ولأصحابك ضمن برنامج «هات صاحبك»: شارك كود الإحالة الخاص بك ({code}) مع أصحابك، ولو حد منهم اشترى نظارة هياخد خصم {friendDiscount} وأنت هتاخد {points} نقطة مكافأة!';

export interface LensSheet {
  id: string;
  name: string;
  rows: string[];
  cols: string[];
  q: Record<string, number>;
}

export interface LensBarcodeEntry {
  code: string;
  sheetId: string;
  sph: string;
  cyl: string;
}

export interface LensInventorySnapshot {
  sheets: Record<string, LensSheet>;
  sheetOrder: string[];
  lowThresholds: Record<string, number>;
  barcodes?: Record<string, LensBarcodeEntry>;
  updatedAt: number;
  source: 'cloud' | 'json';
}

export type EyeLensMatchStatus =
  | 'empty'
  | 'invalid'
  | 'no-inventory'
  | 'in-stock'
  | 'low-stock'
  | 'order-needed';

export interface EyeLensAvailability {
  eye: 'R' | 'L';
  status: EyeLensMatchStatus;
  sph: string;
  cyl: string;
  sheetId?: string;
  sheetName?: string;
  matchedCellKey?: string;
  qty: number;
  threshold: number;
  transposed?: boolean;
  message: string;
}

export interface PickupReminderSummary {
  overdue: CustomerRecord[];
  today: CustomerRecord[];
  soon: CustomerRecord[];
  totalDueCount: number;
  title: string;
  body: string;
  signature: string;
}

