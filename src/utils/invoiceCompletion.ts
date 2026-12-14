import { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import { resolveVariantBranchQty } from '../inventory/lib/branches';
import {
  buildSaleLinesFromVariantSelection,
  computeSaleDeduction,
} from '../inventory/lib/saleIntegration';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvMovement,
  InvSaleLine,
  InvSaleLink,
  InvSource,
  InvVariant,
} from '../inventory/types';
import {
  applyLensCellDeltasToSnapshot,
  evaluateAndPlanCustomerLensDeduction,
  LensDeductionPlan,
  LensMovementRecord,
  LensOrderLedgerEntry,
} from './lensOrders';
import { applyCustomerDeliverySettlement } from './optics';

export interface FrameAvailabilityCheckResult {
  ok: boolean;
  lines: InvSaleLine[];
  alreadyDeducted: boolean;
  shortageMessage?: string;
}

export interface InvoiceCompletionValidationResult {
  ok: boolean;
  frameCheck: FrameAvailabilityCheckResult;
  lensPlan: LensDeductionPlan;
  errors: string[];
}

export function deriveSaleLinesForCustomer(params: {
  customer: CustomerRecord;
  variants: InvVariant[];
  explicitLines?: InvSaleLine[];
  existingSaleLink?: InvSaleLink;
}): InvSaleLine[] {
  const { customer, variants, explicitLines, existingSaleLink } = params;
  if (explicitLines && explicitLines.length > 0) {
    return explicitLines;
  }

  const varMap = new Map(variants.map((v) => [v.id, v]));
  const items = Array.isArray(customer.glassesItems) ? customer.glassesItems : [];
  const selections: Array<{ variant: InvVariant; qty: number }> = [];
  for (const item of items) {
    if (!item.invVariantId) continue;
    const v = varMap.get(item.invVariantId);
    if (!v) continue;
    selections.push({
      variant: v,
      qty: Math.max(1, Math.trunc(Number(item.invQty) || 1)),
    });
  }
  if (selections.length > 0) {
    return buildSaleLinesFromVariantSelection(selections);
  }
  if (existingSaleLink && existingSaleLink.state !== 'cancelled' && existingSaleLink.lines.length > 0) {
    return existingSaleLink.lines;
  }
  return [];
}

export function validateFrameLinesAvailability(params: {
  customer: CustomerRecord;
  variants: InvVariant[];
  branchStock: InvBranchStock[];
  branchId?: string;
  branches?: InvBranch[];
  explicitLines?: InvSaleLine[];
  existingSaleLink?: InvSaleLink;
}): FrameAvailabilityCheckResult {
  const {
    customer,
    variants,
    branchStock,
    branchId = DEFAULT_MAIN_BRANCH_ID,
    branches = [],
    explicitLines,
    existingSaleLink,
  } = params;

  const lines = deriveSaleLinesForCustomer({
    customer,
    variants,
    explicitLines,
    existingSaleLink,
  });

  if (lines.length === 0) {
    return {
      ok: true,
      lines: [],
      alreadyDeducted: existingSaleLink?.state === 'deducted',
    };
  }

  const resolvedBranchId = branchId || existingSaleLink?.branchId || DEFAULT_MAIN_BRANCH_ID;
  const branchObj = branches.find((b) => b.id === resolvedBranchId);
  const branchLabel = branchObj ? branchObj.nameAr || branchObj.name : '';
  const varMap = new Map(variants.map((v) => [v.id, v]));

  const requestedByVariant = new Map<string, number>();
  const lineLabels = new Map<string, string>();
  for (const line of lines) {
    const q = Math.max(1, Math.trunc(Number(line.qty) || 1));
    requestedByVariant.set(line.variantId, (requestedByVariant.get(line.variantId) || 0) + q);
    if (!lineLabels.has(line.variantId)) {
      lineLabels.set(line.variantId, `${line.modelName}${line.colorName ? ` (${line.colorName})` : ''}`);
    }
  }

  const alreadyDeductedOnSameBranch = new Map<string, number>();
  if (
    existingSaleLink?.state === 'deducted' &&
    (existingSaleLink.branchId || DEFAULT_MAIN_BRANCH_ID) === resolvedBranchId
  ) {
    for (const prevLine of existingSaleLink.lines) {
      const q = Math.max(1, Math.trunc(Number(prevLine.qty) || 1));
      alreadyDeductedOnSameBranch.set(
        prevLine.variantId,
        (alreadyDeductedOnSameBranch.get(prevLine.variantId) || 0) + q
      );
    }
  }

  const errors: string[] = [];
  for (const [vid, needQty] of requestedByVariant.entries()) {
    const v = varMap.get(vid);
    if (!v || v.status !== 'active') {
      errors.push(`الصنف (${lineLabels.get(vid) || vid}) غير موجود أو غير نشط في المخزون`);
      continue;
    }
    const branchQty = resolveVariantBranchQty({
      variant: v,
      branchId: resolvedBranchId,
      branchStock,
    });
    const maxAllowed = branchQty + (alreadyDeductedOnSameBranch.get(vid) || 0);
    if (needQty > maxAllowed) {
      const brTxt = branchLabel ? ` في ${branchLabel}` : '';
      errors.push(
        `الرصيد غير كافٍ للصنف ${v.modelName} (${v.colorName})${brTxt}: المتوفر ${maxAllowed} والمطلوب ${needQty}`
      );
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      lines,
      alreadyDeducted: false,
      shortageMessage: errors.join(' | '),
    };
  }

  const isSameAsAlreadyDeducted =
    existingSaleLink?.state === 'deducted' &&
    (existingSaleLink.branchId || DEFAULT_MAIN_BRANCH_ID) === resolvedBranchId &&
    lines.length === existingSaleLink.lines.length &&
    lines.every((l) => {
      const prev = existingSaleLink.lines.find((p) => p.variantId === l.variantId);
      return prev && prev.qty === l.qty;
    });

  return {
    ok: true,
    lines,
    alreadyDeducted: isSameAsAlreadyDeducted,
  };
}

export function validateInvoiceStockForCompletion(params: {
  customer: CustomerRecord;
  variants: InvVariant[];
  branchStock: InvBranchStock[];
  branchId?: string;
  branches?: InvBranch[];
  explicitLines?: InvSaleLine[];
  existingSaleLink?: InvSaleLink;
  lensInventory: LensInventorySnapshot | null;
  previousLensLedger?: LensOrderLedgerEntry | null;
  ownerId?: string;
  nowMs?: number;
  skipLenses?: boolean;
}): InvoiceCompletionValidationResult {
  const {
    customer,
    variants,
    branchStock,
    branchId,
    branches,
    explicitLines,
    existingSaleLink,
    lensInventory,
    previousLensLedger = null,
    ownerId,
    nowMs = Date.now(),
    skipLenses = false,
  } = params;

  const frameCheck = validateFrameLinesAvailability({
    customer,
    variants,
    branchStock,
    branchId,
    branches,
    explicitLines,
    existingSaleLink,
  });

  const lensPlan: LensDeductionPlan = skipLenses
    ? {
        shortages: [],
        requirements: [],
        allocations: [],
        netDeltas: [],
        movementRecords: [],
        missingOrders: [],
        deductedCount: 0,
        restoredCount: 0,
        blocked: false,
        skippedReason: 'no-inventory',
      }
    : evaluateAndPlanCustomerLensDeduction({
        customer,
        inventory: lensInventory,
        previousLedgerEntry: previousLensLedger,
        strictStockCheck: true,
        ownerId,
        nowMs,
      });

  const errors: string[] = [];
  if (!frameCheck.ok && frameCheck.shortageMessage) {
    errors.push(frameCheck.shortageMessage);
  }
  if (!skipLenses && lensPlan.blocked && lensPlan.shortageMessage) {
    errors.push(lensPlan.shortageMessage);
  }

  return {
    ok: errors.length === 0,
    frameCheck,
    lensPlan,
    errors,
  };
}

export interface InMemoryInventoryWorld {
  customers: CustomerRecord[];
  variants: InvVariant[];
  branchStock: InvBranchStock[];
  movements: InvMovement[];
  saleLinks: InvSaleLink[];
  lensInventory: LensInventorySnapshot | null;
  lensLedgers: Record<string, LensOrderLedgerEntry>;
  lensMovements: LensMovementRecord[];
}

export function completeInvoiceInMemory(params: {
  world: InMemoryInventoryWorld;
  customerId: string;
  branchId?: string;
  source?: InvSource;
  nowMs?: number;
  skipLenses?: boolean;
}): {
  ok: boolean;
  alreadyCompleted?: boolean;
  errorMessage?: string;
  world: InMemoryInventoryWorld;
  frameDeductedCount: number;
  lensDeductedCount: number;
} {
  const {
    world,
    customerId,
    branchId = DEFAULT_MAIN_BRANCH_ID,
    source = 'mido_app',
    nowMs = Date.now(),
    skipLenses = false,
  } = params;

  const customer = world.customers.find((c) => c.id === customerId);
  if (!customer) {
    return {
      ok: false,
      errorMessage: 'الفاتورة غير موجودة',
      world,
      frameDeductedCount: 0,
      lensDeductedCount: 0,
    };
  }

  const existingLink = world.saleLinks.find((l) => l.customerId === customerId);
  const existingLensLedger = world.lensLedgers[customerId] || null;

  // Idempotency guard: if invoice is already completed AND its inventory items are already deducted, do nothing
  const frameDone =
    !deriveSaleLinesForCustomer({ customer, variants: world.variants, existingSaleLink: existingLink })
      .length || existingLink?.state === 'deducted';
  const lensDone = skipLenses
    ? true
    : (() => {
        const lensPlanCheck = evaluateAndPlanCustomerLensDeduction({
          customer,
          inventory: world.lensInventory,
          previousLedgerEntry: existingLensLedger,
          strictStockCheck: true,
          nowMs,
        });
        return (
          !world.lensInventory ||
          lensPlanCheck.requirements.length === 0 ||
          (existingLensLedger?.state !== 'restored' &&
            Boolean(existingLensLedger?.allocations.length) &&
            lensPlanCheck.netDeltas.length === 0)
        );
      })();

  if (customer.delivered && frameDone && lensDone) {
    return {
      ok: true,
      alreadyCompleted: true,
      world,
      frameDeductedCount: 0,
      lensDeductedCount: 0,
    };
  }

  const validation = validateInvoiceStockForCompletion({
    customer,
    variants: world.variants,
    branchStock: world.branchStock,
    branchId: existingLink?.branchId || branchId,
    existingSaleLink: existingLink,
    lensInventory: world.lensInventory,
    previousLensLedger: existingLensLedger,
    nowMs,
    skipLenses,
  });

  if (!validation.ok) {
    return {
      ok: false,
      errorMessage: validation.errors.join(' | '),
      world,
      frameDeductedCount: 0,
      lensDeductedCount: 0,
    };
  }

  let nextVariants = world.variants;
  let nextBranchStock = world.branchStock;
  let nextMovements = world.movements;
  let nextSaleLinks = world.saleLinks;
  let frameDeductedCount = 0;

  if (validation.frameCheck.lines.length > 0 && !validation.frameCheck.alreadyDeducted) {
    const linkToDeduct: InvSaleLink = existingLink || {
      customerId,
      ownerId: customer.ownerId || 'owner_local',
      lines: validation.frameCheck.lines,
      state: 'pending',
      branchId: branchId || DEFAULT_MAIN_BRANCH_ID,
    };

    const frameRes = computeSaleDeduction({
      link: linkToDeduct,
      variants: nextVariants,
      branchStock: nextBranchStock,
      existingMovements: nextMovements,
      source,
      nowMs,
    });

    if (frameRes.shortfall || !frameRes.applied) {
      return {
        ok: false,
        errorMessage: frameRes.shortfallMessage || 'تعذر خصم الشمبر من المخزون',
        world,
        frameDeductedCount: 0,
        lensDeductedCount: 0,
      };
    }

    nextVariants = frameRes.nextVariants;
    nextBranchStock = frameRes.nextBranchStock ?? nextBranchStock;
    nextMovements = [...frameRes.newMovements, ...nextMovements];
    const hasLink = nextSaleLinks.some((l) => l.customerId === customerId);
    nextSaleLinks = hasLink
      ? nextSaleLinks.map((l) => (l.customerId === customerId ? frameRes.nextLink : l))
      : [frameRes.nextLink, ...nextSaleLinks];
    frameDeductedCount = frameRes.newMovements.reduce((s, m) => s + Math.abs(m.delta), 0);
  }

  let nextLensInventory = world.lensInventory;
  let nextLensLedgers = world.lensLedgers;
  let nextLensMovements = world.lensMovements;
  let lensDeductedCount = 0;

  if (nextLensInventory && validation.lensPlan.netDeltas.length > 0) {
    nextLensInventory = applyLensCellDeltasToSnapshot(
      nextLensInventory,
      validation.lensPlan.netDeltas,
      nowMs
    );
    nextLensLedgers = {
      ...nextLensLedgers,
      [customerId]: {
        customerId,
        ownerId: customer.ownerId,
        state: 'deducted',
        allocations: validation.lensPlan.allocations,
        deductedAtMs: nowMs,
        updatedAtMs: nowMs,
      },
    };
    const existingIds = new Set(nextLensMovements.map((m) => m.id));
    const freshLensMovs = validation.lensPlan.movementRecords.filter(
      (m) => !existingIds.has(m.id)
    );
    nextLensMovements = [...freshLensMovs, ...nextLensMovements];
    lensDeductedCount = validation.lensPlan.deductedCount;
  }

  const settledCustomer = applyCustomerDeliverySettlement(customer, nowMs);
  const nextCustomers = world.customers.map((c) =>
    c.id === customerId ? settledCustomer : c
  );

  return {
    ok: true,
    alreadyCompleted: false,
    world: {
      customers: nextCustomers,
      variants: nextVariants,
      branchStock: nextBranchStock,
      movements: nextMovements,
      saleLinks: nextSaleLinks,
      lensInventory: nextLensInventory,
      lensLedgers: nextLensLedgers,
      lensMovements: nextLensMovements,
    },
    frameDeductedCount,
    lensDeductedCount,
  };
}
