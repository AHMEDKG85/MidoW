import {
  ALL_BRANCHES_ID,
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvCountSession,
  InvModel,
  InvMovement,
  InvPurchase,
  InvVariant,
} from '../types';
import {
  buildDefaultBranch,
  projectVariantsForBranch,
  resolveVariantBranchQty,
  resolveVariantBranchThreshold,
} from './branches';
import { normalizeSearchText } from './search';

export interface ReportFilter {
  dateFrom?: string;
  dateTo?: string;
  categoryId?: string;
  modelId?: string;
  branchId?: string;
  colorQuery?: string;
  barcodeQuery?: string;
}

export interface BranchStockSummary {
  branchId: string;
  code: string;
  branchName: string;
  branchNameAr: string;
  isDefault: boolean;
  variantsWithStock: number;
  totalQty: number;
  outOfStockCount: number;
  lowStockCount: number;
  sellingValue: number;
  soldQty: number;
  purchasedQty: number;
}

export interface CategoryStockSummary {
  categoryId: string;
  categoryName: string;
  categoryNameAr: string;
  modelsCount: number;
  variantsCount: number;
  totalQty: number;
  outOfStockCount: number;
  lowStockCount: number;
  sellingValue: number;
}

export interface ModelSalesSummary {
  modelId: string;
  sku: string;
  modelName: string;
  brand: string;
  soldQty: number;
  currentQty: number;
}

export interface InventoryReportsData {
  filteredVariants: InvVariant[];
  filteredMovements: InvMovement[];
  filteredPurchases: InvPurchase[];
  totalModels: number;
  totalVariants: number;
  totalQty: number;
  totalSellingValue: number;
  totalSoldQty: number;
  totalPurchasedQty: number;
  outOfStockVariants: InvVariant[];
  lowStockVariants: InvVariant[];
  bestSellingModels: ModelSalesSummary[];
  fastMovingModels: ModelSalesSummary[];
  slowMovingModels: ModelSalesSummary[];
  byCategory: CategoryStockSummary[];
  byBranch: BranchStockSummary[];
  byModel: Array<{
    modelId: string;
    sku: string;
    modelName: string;
    brand: string;
    categoryId: string;
    variantsCount: number;
    totalQty: number;
    sellingValue: number;
  }>;
  byColor: Array<{
    colorName: string;
    variantsCount: number;
    totalQty: number;
  }>;
  shortages: {
    countSessionShortageUnits: number;
    damagedUnits: number;
    missingUnits: number;
    shortageMovements: InvMovement[];
  };
  surpluses: {
    countSessionSurplusUnits: number;
    surplusMovements: InvMovement[];
  };
}

export function buildInventoryReports(params: {
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  movements: InvMovement[];
  purchases: InvPurchase[];
  counts: InvCountSession[];
  filter: ReportFilter;
}): InventoryReportsData {
  const {
    branches,
    branchStock = [],
    categories,
    models,
    variants,
    movements,
    purchases,
    counts,
    filter,
  } = params;

  const activeCategories = categories.filter((c) => c.status === 'active');
  const activeModels = models.filter((m) => m.status === 'active');
  const rawActiveVariants = variants.filter((v) => v.status === 'active');

  const selectedBranchId = filter.branchId && filter.branchId !== ALL_BRANCHES_ID ? filter.branchId : ALL_BRANCHES_ID;
  const activeVariants =
    branches || branchStock.length > 0 || selectedBranchId !== ALL_BRANCHES_ID
      ? projectVariantsForBranch({
          variants: rawActiveVariants,
          branchId: selectedBranchId,
          branchStock,
        })
      : rawActiveVariants;

  const colorNorm = normalizeSearchText(filter.colorQuery || '');
  const barcodeNorm = (filter.barcodeQuery || '').trim().toUpperCase();

  const fromMs = filter.dateFrom ? new Date(`${filter.dateFrom}T00:00:00`).getTime() : 0;
  const toMs = filter.dateTo ? new Date(`${filter.dateTo}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;

  const filteredVariants = activeVariants.filter((v) => {
    if (filter.categoryId && filter.categoryId !== 'all' && v.categoryId !== filter.categoryId) {
      return false;
    }
    if (filter.modelId && filter.modelId !== 'all' && v.modelId !== filter.modelId) {
      return false;
    }
    if (colorNorm && !normalizeSearchText(v.colorName).includes(colorNorm)) {
      return false;
    }
    if (barcodeNorm && !v.barcode.toUpperCase().includes(barcodeNorm)) {
      return false;
    }
    return true;
  });

  const variantIdSet = new Set(filteredVariants.map((v) => v.id));
  const hasVariantFilter =
    Boolean(filter.categoryId && filter.categoryId !== 'all') ||
    Boolean(filter.modelId && filter.modelId !== 'all') ||
    Boolean(colorNorm) ||
    Boolean(barcodeNorm);

  const filteredMovements = movements.filter((m) => {
    if (m.createdAtMs < fromMs || m.createdAtMs > toMs) return false;
    if (selectedBranchId !== ALL_BRANCHES_ID) {
      const mBranch = m.branchId || DEFAULT_MAIN_BRANCH_ID;
      if (mBranch !== selectedBranchId) return false;
    }
    if (hasVariantFilter && !variantIdSet.has(m.variantId)) return false;
    return true;
  });

  const filteredPurchases = purchases.filter((p) => {
    if (p.createdAtMs < fromMs || p.createdAtMs > toMs) return false;
    if (selectedBranchId !== ALL_BRANCHES_ID) {
      const pBranch = p.branchId || DEFAULT_MAIN_BRANCH_ID;
      if (pBranch !== selectedBranchId) return false;
    }
    if (hasVariantFilter && !p.lines.some((line) => variantIdSet.has(line.variantId))) return false;
    return true;
  });

  const totalModels = new Set(filteredVariants.map((v) => v.modelId)).size;
  const totalVariants = filteredVariants.length;
  let totalQty = 0;
  let totalSellingValue = 0;

  const outOfStockVariants: InvVariant[] = [];
  const lowStockVariants: InvVariant[] = [];

  for (const v of filteredVariants) {
    totalQty += v.qty;
    totalSellingValue += v.qty * (Number(v.price) || 0);
    if (v.qty <= 0) {
      outOfStockVariants.push(v);
    } else if (v.qty <= v.lowStockThreshold) {
      lowStockVariants.push(v);
    }
  }

  // Sales quantities (sale_out minus sale_restore)
  let totalSoldQty = 0;
  const soldByModelId = new Map<string, number>();
  for (const m of filteredMovements) {
    if (m.type === 'sale_out') {
      const units = Math.abs(m.delta);
      totalSoldQty += units;
      soldByModelId.set(m.modelId, (soldByModelId.get(m.modelId) || 0) + units);
    } else if (m.type === 'sale_restore') {
      const units = Math.abs(m.delta);
      totalSoldQty = Math.max(0, totalSoldQty - units);
      soldByModelId.set(m.modelId, Math.max(0, (soldByModelId.get(m.modelId) || 0) - units));
    }
  }

  // Purchase quantities (NO purchase prices!)
  let totalPurchasedQty = 0;
  for (const m of filteredMovements) {
    if (m.type === 'purchase_in') {
      totalPurchasedQty += Math.max(0, m.delta);
    }
  }

  // By Model & Sales ranking
  const modelMap = new Map(activeModels.map((m) => [m.id, m]));
  const qtyByModel = new Map<string, { count: number; qty: number; value: number }>();
  for (const v of filteredVariants) {
    const prev = qtyByModel.get(v.modelId) || { count: 0, qty: 0, value: 0 };
    qtyByModel.set(v.modelId, {
      count: prev.count + 1,
      qty: prev.qty + v.qty,
      value: prev.value + v.qty * (Number(v.price) || 0),
    });
  }

  const byModel = Array.from(qtyByModel.entries()).map(([modelId, agg]) => {
    const model = modelMap.get(modelId);
    return {
      modelId,
      sku: model?.sku || '',
      modelName: model?.name || filteredVariants.find((v) => v.modelId === modelId)?.modelName || modelId,
      brand: model?.brand || '',
      categoryId: model?.categoryId || '',
      variantsCount: agg.count,
      totalQty: agg.qty,
      sellingValue: Math.round(agg.value * 100) / 100,
    };
  });

  const modelSalesSummaries: ModelSalesSummary[] = byModel.map((m) => ({
    modelId: m.modelId,
    sku: m.sku,
    modelName: m.modelName,
    brand: m.brand,
    soldQty: soldByModelId.get(m.modelId) || 0,
    currentQty: m.totalQty,
  }));

  const bestSellingModels = [...modelSalesSummaries]
    .filter((m) => m.soldQty > 0)
    .sort((a, b) => b.soldQty - a.soldQty);

  const fastMovingModels = [...modelSalesSummaries]
    .filter((m) => m.soldQty > 0)
    .sort((a, b) => b.soldQty - a.soldQty)
    .slice(0, 10);

  const slowMovingModels = [...modelSalesSummaries]
    .filter((m) => m.currentQty > 0)
    .sort((a, b) => a.soldQty - b.soldQty || b.currentQty - a.currentQty)
    .slice(0, 10);

  // By Category
  const byCategory: CategoryStockSummary[] = activeCategories.map((cat) => {
    const catVariants = filteredVariants.filter((v) => v.categoryId === cat.id);
    const catModels = new Set(catVariants.map((v) => v.modelId));
    return {
      categoryId: cat.id,
      categoryName: cat.name,
      categoryNameAr: cat.nameAr,
      modelsCount: catModels.size,
      variantsCount: catVariants.length,
      totalQty: catVariants.reduce((sum, v) => sum + v.qty, 0),
      outOfStockCount: catVariants.filter((v) => v.qty <= 0).length,
      lowStockCount: catVariants.filter((v) => v.qty > 0 && v.qty <= v.lowStockThreshold).length,
      sellingValue: Math.round(catVariants.reduce((sum, v) => sum + v.qty * v.price, 0) * 100) / 100,
    };
  });

  // By Branch
  const effectiveBranches =
    branches && branches.filter((b) => b.status === 'active').length > 0
      ? branches.filter((b) => b.status === 'active').sort((a, b) => a.sortOrder - b.sortOrder)
      : [buildDefaultBranch()];

  const baseVariantsForBranches = rawActiveVariants.filter((v) => variantIdSet.has(v.id));
  const byBranch: BranchStockSummary[] = effectiveBranches.map((br) => {
    let brQty = 0;
    let brValue = 0;
    let variantsWithStock = 0;
    let outCount = 0;
    let lowCount = 0;

    for (const v of baseVariantsForBranches) {
      const q = resolveVariantBranchQty({ variant: v, branchId: br.id, branchStock });
      const th = resolveVariantBranchThreshold({ variant: v, branchId: br.id, branchStock });
      brQty += q;
      brValue += q * (Number(v.price) || 0);
      if (q > 0) variantsWithStock += 1;
      if (q <= 0) outCount += 1;
      else if (q <= th) lowCount += 1;
    }

    let brSold = 0;
    let brPurchased = 0;
    for (const m of movements) {
      if (m.createdAtMs < fromMs || m.createdAtMs > toMs) continue;
      if (hasVariantFilter && !variantIdSet.has(m.variantId)) continue;
      if ((m.branchId || DEFAULT_MAIN_BRANCH_ID) !== br.id) continue;
      if (m.type === 'sale_out') brSold += Math.abs(m.delta);
      else if (m.type === 'sale_restore') brSold = Math.max(0, brSold - Math.abs(m.delta));
      else if (m.type === 'purchase_in') brPurchased += Math.max(0, m.delta);
    }

    return {
      branchId: br.id,
      code: br.code,
      branchName: br.name,
      branchNameAr: br.nameAr,
      isDefault: br.isDefault,
      variantsWithStock,
      totalQty: brQty,
      outOfStockCount: outCount,
      lowStockCount: lowCount,
      sellingValue: Math.round(brValue * 100) / 100,
      soldQty: brSold,
      purchasedQty: brPurchased,
    };
  });

  // By Color
  const colorAgg = new Map<string, { variantsCount: number; totalQty: number }>();
  for (const v of filteredVariants) {
    const label = v.colorName.trim();
    const prev = colorAgg.get(label) || { variantsCount: 0, totalQty: 0 };
    colorAgg.set(label, {
      variantsCount: prev.variantsCount + 1,
      totalQty: prev.totalQty + v.qty,
    });
  }
  const byColor = Array.from(colorAgg.entries())
    .map(([colorName, agg]) => ({ colorName, ...agg }))
    .sort((a, b) => b.totalQty - a.totalQty);

  // Shortages & surpluses
  const approvedCounts = counts.filter(
    (c) =>
      c.status === 'approved' &&
      (selectedBranchId === ALL_BRANCHES_ID || (c.branchId || DEFAULT_MAIN_BRANCH_ID) === selectedBranchId) &&
      (c.approvedAtMs ?? c.startedAtMs) >= fromMs &&
      (c.approvedAtMs ?? c.startedAtMs) <= toMs
  );
  const countSessionShortageUnits = approvedCounts.reduce((s, c) => s + c.totalShortage, 0);
  const countSessionSurplusUnits = approvedCounts.reduce((s, c) => s + c.totalSurplus, 0);

  const damagedUnits = filteredMovements
    .filter((m) => m.type === 'damaged')
    .reduce((s, m) => s + Math.abs(m.delta), 0);
  const missingUnits = filteredMovements
    .filter((m) => m.type === 'missing')
    .reduce((s, m) => s + Math.abs(m.delta), 0);

  const shortageMovements = filteredMovements.filter(
    (m) =>
      m.type === 'damaged' ||
      m.type === 'missing' ||
      (m.type === 'count_adjust' && m.delta < 0)
  );
  const surplusMovements = filteredMovements.filter(
    (m) => m.type === 'count_adjust' && m.delta > 0
  );

  return {
    filteredVariants,
    filteredMovements,
    filteredPurchases,
    totalModels,
    totalVariants,
    totalQty,
    totalSellingValue: Math.round(totalSellingValue * 100) / 100,
    totalSoldQty,
    totalPurchasedQty,
    outOfStockVariants,
    lowStockVariants,
    bestSellingModels,
    fastMovingModels,
    slowMovingModels,
    byCategory,
    byBranch,
    byModel,
    byColor,
    shortages: {
      countSessionShortageUnits,
      damagedUnits,
      missingUnits,
      shortageMovements,
    },
    surpluses: {
      countSessionSurplusUnits,
      surplusMovements,
    },
  };
}
