export type InvLanguage = 'ar' | 'en';
export type InvStatus = 'active' | 'trashed';
export type InvSource = 'inventory_website' | 'mido_app';

export type InvMovementType =
  | 'opening'
  | 'purchase_in'
  | 'add'
  | 'deduct'
  | 'adjust'
  | 'damaged'
  | 'missing'
  | 'transfer_out'
  | 'transfer_in'
  | 'sale_out'
  | 'sale_restore'
  | 'count_adjust'
  | 'restore_backup';

export type InvRefType = 'manual' | 'sale' | 'count' | 'purchase' | 'transfer' | 'backup';

export type InvSaleLinkState = 'pending' | 'deducted' | 'cancelled' | 'shortfall';

export type InvLabelPreset =
  | 'thermal_40x26'
  | 'thermal_40x60'
  | 'thermal_50x30'
  | 'thermal_40x20'
  | 'a4_grid'
  | 'custom';

export type InvSectionTab =
  | 'dashboard'
  | 'products'
  | 'branches'
  | 'categories'
  | 'movements'
  | 'counting'
  | 'labels'
  | 'eyewear_tags'
  | 'excel'
  | 'reports'
  | 'trash'
  | 'backup'
  | 'settings';

export const ALL_BRANCHES_ID = 'all';
export const DEFAULT_MAIN_BRANCH_ID = 'branch_main';

export interface InvBranch {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  nameAr: string;
  address?: string;
  phone?: string;
  isDefault: boolean;
  sortOrder: number;
  status: InvStatus;
  deletedAtMs?: number;
}

export interface InvBranchStock {
  id: string;
  ownerId: string;
  branchId: string;
  variantId: string;
  modelId: string;
  qty: number;
  lowStockThreshold: number;
  lastMovementId?: string;
}

export interface InvCategory {
  id: string;
  ownerId: string;
  name: string;
  nameAr: string;
  slug: string;
  sortOrder: number;
  isDefault: boolean;
  status: InvStatus;
  deletedAtMs?: number;
}

export interface InvModel {
  id: string;
  ownerId: string;
  sku: string;
  skuNormalized: string;
  name: string;
  brand: string;
  categoryId: string;
  size: string;
  notes: string;
  attributesText?: string;
  imageId?: string;
  status: InvStatus;
  deletedAtMs?: number;
  variantCount: number;
  searchText: string;
}

export interface InvVariant {
  id: string;
  ownerId: string;
  modelId: string;
  colorName: string;
  qty: number;
  price: number;
  barcode: string;
  lowStockThreshold: number;
  imageId?: string;
  status: InvStatus;
  deletedAtMs?: number;
  lastMovementId?: string;
  sku: string;
  modelName: string;
  brand: string;
  categoryId: string;
  size: string;
}

export interface InvImage {
  id: string;
  ownerId: string;
  dataUrl: string;
  kind: 'model' | 'variant';
}

export interface InvMovement {
  id: string;
  ownerId: string;
  type: InvMovementType;
  variantId: string;
  modelId: string;
  modelName: string;
  colorName: string;
  sku: string;
  barcode: string;
  qtyBefore: number;
  qtyAfter: number;
  delta: number;
  reason: string;
  source: InvSource;
  refType: InvRefType;
  refId: string;
  transferPeerVariantId?: string;
  branchId?: string;
  branchName?: string;
  transferPeerBranchId?: string;
  transferPeerBranchName?: string;
  createdAtMs: number;
}

export interface InvSaleLine {
  lineId: string;
  variantId: string;
  modelId: string;
  sku: string;
  modelName: string;
  colorName: string;
  barcode: string;
  qty: number;
  unitPrice: number;
}

export interface InvSaleLink {
  customerId: string;
  ownerId: string;
  lines: InvSaleLine[];
  state: InvSaleLinkState;
  branchId?: string;
  branchName?: string;
  deductedAtMs?: number;
  restoredAtMs?: number;
  cancelReason?: string;
  shortfallNote?: string;
}

export interface InvPurchaseLine {
  variantId: string;
  modelId: string;
  modelName: string;
  colorName: string;
  barcode: string;
  qty: number;
}

export interface InvPurchase {
  id: string;
  ownerId: string;
  date: string;
  supplier: string;
  lines: InvPurchaseLine[];
  note: string;
  branchId?: string;
  branchName?: string;
  createdAtMs: number;
}

export interface InvCountSession {
  id: string;
  ownerId: string;
  title: string;
  status: 'draft' | 'approved' | 'cancelled';
  startedAtMs: number;
  approvedAtMs?: number;
  totalExpected: number;
  totalCounted: number;
  totalShortage: number;
  totalSurplus: number;
  note: string;
  branchId?: string;
  branchName?: string;
}

export interface InvCountItem {
  variantId: string;
  ownerId: string;
  sessionId: string;
  modelId: string;
  sku: string;
  modelName: string;
  colorName: string;
  barcode: string;
  baseQty: number;
  countedQty: number;
  delta: number;
  branchId?: string;
  updatedAtMs: number;
}

export interface InvSettings {
  ownerId: string;
  defaultLowStockThreshold: number;
  labelPreset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  language: InvLanguage;
  activeBranchId?: string;
}

export interface InvBackupRecord {
  id: string;
  ownerId: string;
  kind: 'manual' | 'auto_daily';
  createdAtMs: number;
  categoriesCount: number;
  modelsCount: number;
  variantsCount: number;
  movementsCount: number;
  totalQty: number;
  hash: string;
  note: string;
  payloadJson?: string;
}

export interface InvBackupPayload {
  version: 1;
  exportedAtMs: number;
  hash: string;
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  images: InvImage[];
  movements: InvMovement[];
  purchases: InvPurchase[];
  saleLinks: InvSaleLink[];
  settings?: InvSettings | null;
}

export interface InvSaleOutboxJob {
  id: string;
  action: 'deduct' | 'restore';
  customerId: string;
  cancelReason?: string;
  source: InvSource;
  queuedAtMs: number;
}

export interface CreateVariantInput {
  colorName: string;
  qty: number;
  price: number;
  barcode?: string;
  lowStockThreshold: number;
  imageDataUrl?: string;
}

export interface CreateModelWithVariantsInput {
  sku: string;
  name: string;
  brand: string;
  categoryId: string;
  size: string;
  notes: string;
  attributesText?: string;
  imageDataUrl?: string;
  branchId?: string;
  branchName?: string;
  variants: CreateVariantInput[];
}

export interface UpdateModelInput {
  id: string;
  sku: string;
  name: string;
  brand: string;
  categoryId: string;
  size: string;
  notes: string;
  attributesText?: string;
  imageDataUrl?: string | null;
}

export interface StockAdjustmentInput {
  variantId: string;
  operation: 'add' | 'deduct' | 'adjust' | 'damaged' | 'missing';
  quantity: number;
  reason: string;
  source: InvSource;
  branchId?: string;
  branchName?: string;
  operationId?: string;
}

export interface TransferStockInput {
  fromVariantId: string;
  toVariantId: string;
  quantity: number;
  reason: string;
  source: InvSource;
  fromBranchId?: string;
  toBranchId?: string;
  fromBranchName?: string;
  toBranchName?: string;
  operationId?: string;
}

export const DEFAULT_INV_BRANCH: Pick<
  InvBranch,
  'id' | 'code' | 'name' | 'nameAr' | 'address' | 'phone' | 'isDefault' | 'sortOrder'
> = {
  id: DEFAULT_MAIN_BRANCH_ID,
  code: 'MAIN',
  name: 'Main Branch',
  nameAr: 'الفرع الرئيسي',
  address: '',
  phone: '',
  isDefault: true,
  sortOrder: 1,
};

export const DEFAULT_INVENTORY_CATEGORIES: Array<
  Pick<InvCategory, 'id' | 'name' | 'nameAr' | 'slug' | 'sortOrder' | 'isDefault'>
> = [
  {
    id: 'cat_fashion_metal',
    name: 'Fashion Metal',
    nameAr: 'فاشون معدن',
    slug: 'fashion-metal',
    sortOrder: 1,
    isDefault: true,
  },
  {
    id: 'cat_fashion_plastic',
    name: 'Fashion Plastic',
    nameAr: 'فاشون بلاستيك',
    slug: 'fashion-plastic',
    sortOrder: 2,
    isDefault: true,
  },
  {
    id: 'cat_fashion_estate',
    name: 'Fashion Estate',
    nameAr: 'فاشون إستيت',
    slug: 'fashion-estate',
    sortOrder: 3,
    isDefault: true,
  },
  {
    id: 'cat_tr',
    name: 'TR',
    nameAr: 'TR',
    slug: 'tr',
    sortOrder: 4,
    isDefault: true,
  },
  {
    id: 'cat_mens_sunglasses',
    name: "Men's Sunglasses",
    nameAr: 'نظارات شمس رجالي',
    slug: 'mens-sunglasses',
    sortOrder: 5,
    isDefault: true,
  },
  {
    id: 'cat_womens_sunglasses',
    name: "Women's Sunglasses",
    nameAr: 'نظارات شمس حريمي',
    slug: 'womens-sunglasses',
    sortOrder: 6,
    isDefault: true,
  },
];

export const DEFAULT_INV_SETTINGS: Omit<InvSettings, 'ownerId'> = {
  defaultLowStockThreshold: 3,
  labelPreset: 'thermal_40x26',
  labelWidthMm: 40,
  labelHeightMm: 26,
  language: 'ar',
  activeBranchId: DEFAULT_MAIN_BRANCH_ID,
};
