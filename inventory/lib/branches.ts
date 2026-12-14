import {
  ALL_BRANCHES_ID,
  DEFAULT_INV_BRANCH,
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvLanguage,
  InvVariant,
} from '../types';
import { makeBranchStockId } from './inventoryDb';

export function buildDefaultBranch(ownerId = 'local'): InvBranch {
  return {
    ...DEFAULT_INV_BRANCH,
    ownerId,
    status: 'active',
  };
}

export function getBranchDisplayName(
  branch: Pick<InvBranch, 'name' | 'nameAr' | 'code'> | undefined,
  lang: InvLanguage = 'ar'
): string {
  if (!branch) return lang === 'en' ? 'Main Branch' : 'الفرع الرئيسي';
  return lang === 'en' ? branch.name || branch.nameAr || branch.code : branch.nameAr || branch.name || branch.code;
}

export function resolveEffectiveBranch(
  branches: InvBranch[],
  selectedBranchId: string | undefined,
  lang: InvLanguage = 'ar'
): { branch: InvBranch; isConsolidatedAll: boolean } {
  const active = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const fallback =
    active.find((b) => b.isDefault || b.id === DEFAULT_MAIN_BRANCH_ID) ||
    active[0] ||
    buildDefaultBranch();

  if (selectedBranchId === ALL_BRANCHES_ID) {
    return { branch: fallback, isConsolidatedAll: true };
  }
  const matched = active.find((b) => b.id === selectedBranchId);
  if (matched) {
    return { branch: matched, isConsolidatedAll: false };
  }
  return {
    branch: {
      ...fallback,
      nameAr: fallback.nameAr || getBranchDisplayName(fallback, lang),
    },
    isConsolidatedAll: false,
  };
}

export function resolveVariantBranchQty(params: {
  variant: InvVariant;
  branchId: string;
  branchStock: InvBranchStock[];
}): number {
  const { variant, branchId, branchStock } = params;
  const rowsForVariant = branchStock.filter((s) => s.variantId === variant.id);

  if (branchId === ALL_BRANCHES_ID) {
    if (rowsForVariant.length === 0) return Math.max(0, Math.trunc(variant.qty));
    return rowsForVariant.reduce((sum, row) => sum + Math.max(0, Math.trunc(row.qty)), 0);
  }

  const exactId = makeBranchStockId(branchId, variant.id);
  const exact = rowsForVariant.find((s) => s.id === exactId || s.branchId === branchId);
  if (exact) {
    return Math.max(0, Math.trunc(exact.qty));
  }

  // Legacy single-branch fallback before branchStock rows were created
  if (branchId === DEFAULT_MAIN_BRANCH_ID && rowsForVariant.length === 0) {
    return Math.max(0, Math.trunc(variant.qty));
  }

  return 0;
}

export function resolveVariantBranchThreshold(params: {
  variant: InvVariant;
  branchId: string;
  branchStock: InvBranchStock[];
}): number {
  const { variant, branchId, branchStock } = params;
  if (branchId === ALL_BRANCHES_ID) {
    return Math.max(0, Math.trunc(variant.lowStockThreshold));
  }
  const exactId = makeBranchStockId(branchId, variant.id);
  const exact = branchStock.find(
    (s) => s.id === exactId || (s.branchId === branchId && s.variantId === variant.id)
  );
  return exact ? Math.max(0, Math.trunc(exact.lowStockThreshold)) : Math.max(0, Math.trunc(variant.lowStockThreshold));
}

export function computeVariantConsolidatedQty(params: {
  variant: InvVariant;
  branchStock: InvBranchStock[];
}): number {
  const rows = params.branchStock.filter((s) => s.variantId === params.variant.id);
  if (rows.length === 0) return Math.max(0, Math.trunc(params.variant.qty));
  return rows.reduce((sum, r) => sum + Math.max(0, Math.trunc(r.qty)), 0);
}

export function projectVariantsForBranch(params: {
  variants: InvVariant[];
  branchId: string;
  branchStock: InvBranchStock[];
}): InvVariant[] {
  const { variants, branchId, branchStock } = params;
  if (branchStock.length === 0 && (branchId === ALL_BRANCHES_ID || branchId === DEFAULT_MAIN_BRANCH_ID)) {
    return variants;
  }

  const rowsByVariant = new Map<string, InvBranchStock[]>();
  for (const row of branchStock) {
    const list = rowsByVariant.get(row.variantId) || [];
    list.push(row);
    rowsByVariant.set(row.variantId, list);
  }

  return variants.map((v) => {
    const rows = rowsByVariant.get(v.id) || [];
    if (branchId === ALL_BRANCHES_ID) {
      const consolidatedQty =
        rows.length > 0
          ? rows.reduce((sum, r) => sum + Math.max(0, Math.trunc(r.qty)), 0)
          : Math.max(0, Math.trunc(v.qty));
      return { ...v, qty: consolidatedQty };
    }

    const exact = rows.find((r) => r.branchId === branchId);
    if (exact) {
      return {
        ...v,
        qty: Math.max(0, Math.trunc(exact.qty)),
        lowStockThreshold: Math.max(0, Math.trunc(exact.lowStockThreshold)),
      };
    }

    if (branchId === DEFAULT_MAIN_BRANCH_ID && rows.length === 0) {
      return v;
    }

    return {
      ...v,
      qty: 0,
    };
  });
}

export function getVariantBranchBreakdown(params: {
  variant: InvVariant;
  branches: InvBranch[];
  branchStock: InvBranchStock[];
}): Array<{ branch: InvBranch; qty: number; threshold: number }> {
  const activeBranches = params.branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return activeBranches.map((branch) => ({
    branch,
    qty: resolveVariantBranchQty({
      variant: params.variant,
      branchId: branch.id,
      branchStock: params.branchStock,
    }),
    threshold: resolveVariantBranchThreshold({
      variant: params.variant,
      branchId: branch.id,
      branchStock: params.branchStock,
    }),
  }));
}
