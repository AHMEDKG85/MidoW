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

export function isDefaultMainBranch(
  branch: Pick<InvBranch, 'id' | 'isDefault'> | null | undefined
): boolean {
  if (!branch) return false;
  return Boolean(branch.isDefault) || branch.id === DEFAULT_MAIN_BRANCH_ID;
}

export function buildSanitizedBranchPayload(branch: InvBranch): InvBranch {
  const code = String(branch.code || 'BR').trim().toUpperCase().slice(0, 24) || 'BR';
  const name = String(branch.name || branch.nameAr || code).trim().slice(0, 80) || code;
  const nameAr = String(branch.nameAr || branch.name || code).trim().slice(0, 80) || name;
  const payload: InvBranch = {
    id: String(branch.id || '').trim().slice(0, 64),
    ownerId: String(branch.ownerId || '').trim(),
    code,
    name,
    nameAr,
    address: String(branch.address || '').trim().slice(0, 200),
    phone: String(branch.phone || '').trim().slice(0, 40),
    isDefault: Boolean(branch.isDefault),
    sortOrder: Math.min(10000, Math.max(0, Math.trunc(Number(branch.sortOrder) || 0))),
    status: branch.status === 'trashed' ? 'trashed' : 'active',
  };
  if (payload.status === 'trashed') {
    payload.deletedAtMs =
      typeof branch.deletedAtMs === 'number' && Number.isFinite(branch.deletedAtMs) && branch.deletedAtMs >= 0
        ? Math.trunc(branch.deletedAtMs)
        : Date.now();
  }
  return payload;
}

export interface PlannedBranchStockTransfer {
  variant: InvVariant;
  qty: number;
  stockDocIds: string[];
}

export function planBranchStockTransfers(params: {
  branchId: string;
  activeVariants: InvVariant[];
  branchStock: InvBranchStock[];
}): { items: PlannedBranchStockTransfer[]; totalUnits: number } {
  const { branchId, activeVariants, branchStock } = params;
  const rowsByVariant = new Map<string, InvBranchStock[]>();
  for (const row of branchStock) {
    if (row.branchId !== branchId) continue;
    const list = rowsByVariant.get(row.variantId) || [];
    list.push(row);
    rowsByVariant.set(row.variantId, list);
  }

  const items: PlannedBranchStockTransfer[] = [];
  let totalUnits = 0;

  for (const variant of activeVariants) {
    if (variant.status !== 'active') continue;
    const rows = rowsByVariant.get(variant.id) || [];
    let qty = 0;
    const stockDocIds: string[] = [];

    if (rows.length > 0) {
      for (const row of rows) {
        const rowQty = Math.max(0, Math.trunc(Number(row.qty) || 0));
        if (rowQty > 0) {
          qty += rowQty;
        }
        if (row.id) {
          stockDocIds.push(row.id);
        }
      }
    } else if (branchId === DEFAULT_MAIN_BRANCH_ID) {
      const hasAnyBranchRow = branchStock.some((s) => s.variantId === variant.id);
      if (!hasAnyBranchRow) {
        qty = Math.max(0, Math.trunc(Number(variant.qty) || 0));
      }
    }

    if (qty > 0) {
      items.push({ variant, qty, stockDocIds });
      totalUnits += qty;
    }
  }

  return { items, totalUnits };
}

export function formatBranchActionError(err: unknown, lang: InvLanguage = 'ar'): string {
  const isAr = lang === 'ar';
  const fallback = isAr ? 'تعذر حذف الفرع' : 'Could not delete branch';
  if (!err) return fallback;
  const raw = err instanceof Error ? err.message : String(err);
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  let extracted = trimmed;
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        extracted = parsed.error.trim();
      }
    } catch {
      // keep raw message
    }
  }

  const lower = extracted.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied') || lower.includes('permission_denied')) {
    return isAr
      ? 'صلاحيات Firestore مرفوضة لحذف الفرع. تأكد من تسجيل الدخول بحساب الإدارة ونشر قواعد قاعدة البيانات.'
      : 'Firestore permission denied while deleting branch. Ensure you are signed in as admin and rules are deployed.';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return isAr
      ? 'تم تجاوز الحصة اليومية المجانية لـ Firestore مؤقتاً. حاول لاحقاً.'
      : 'Firestore daily quota temporarily exceeded. Please try again later.';
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('could not reach')) {
    return isAr
      ? 'لا يوجد اتصال بـ Firestore حالياً. تحقق من الإنترنت وحاول مرة أخرى.'
      : 'Could not reach Firestore right now. Check your connection and try again.';
  }
  return extracted;
}

