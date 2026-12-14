import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranchStock,
  InvMovement,
  InvSaleLine,
  InvSaleLink,
  InvSaleOutboxJob,
  InvSource,
  InvVariant,
} from '../types';
import { makeBranchStockId } from './inventoryDb';

export const INV_SALE_OUTBOX_STORAGE_KEY = 'mido_inv_sale_outbox_v1';

export function buildSaleOutMovementId(customerId: string, lineId: string): string {
  return `sale_${customerId}_${lineId}_out`.slice(0, 96);
}

export function buildSaleRestoreMovementId(customerId: string, lineId: string): string {
  return `sale_${customerId}_${lineId}_in`.slice(0, 96);
}

export interface LocalSaleApplyResult {
  applied: boolean;
  alreadyDone?: boolean;
  shortfall?: boolean;
  shortfallMessage?: string;
  nextLink: InvSaleLink;
  nextVariants: InvVariant[];
  nextBranchStock?: InvBranchStock[];
  newMovements: InvMovement[];
}

function getBranchRowQtyForCompute(
  variant: InvVariant,
  branchId: string,
  branchStockMap: Map<string, InvBranchStock>,
  hasAnyBranchRow: boolean
): number {
  const stockId = makeBranchStockId(branchId, variant.id);
  const existing = branchStockMap.get(stockId);
  if (existing) return Math.max(0, Math.trunc(existing.qty));
  if (branchId === DEFAULT_MAIN_BRANCH_ID && !hasAnyBranchRow) {
    return Math.max(0, Math.trunc(variant.qty));
  }
  return 0;
}

/**
 * Pure, idempotent stock deduction for a completed sales invoice.
 * Ensures:
 * - Never deducts twice if state === 'deducted' or movement ID already exists.
 * - Never deducts if link is 'cancelled' or has no inventory-controlled lines.
 * - Never lets stock go negative; marks link as 'shortfall' if insufficient qty.
 * - When branchStock is provided, checks and deducts from the invoice's branchId and keeps consolidated variant.qty in sync.
 */
export function computeSaleDeduction(params: {
  link: InvSaleLink;
  variants: InvVariant[];
  branchStock?: InvBranchStock[];
  existingMovements: InvMovement[];
  source: InvSource;
  nowMs?: number;
}): LocalSaleApplyResult {
  const { link, variants, branchStock, existingMovements, source, nowMs = Date.now() } = params;

  if (link.state === 'deducted') {
    return {
      applied: false,
      alreadyDone: true,
      nextLink: link,
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  if (link.state === 'cancelled' || link.lines.length === 0) {
    return {
      applied: false,
      nextLink: link,
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  const branchId = link.branchId || DEFAULT_MAIN_BRANCH_ID;
  const useBranchLedger = Array.isArray(branchStock);
  const branchStockMap = new Map((branchStock || []).map((s) => [s.id, { ...s }]));
  const variantsWithBranchRows = new Set((branchStock || []).map((s) => s.variantId));

  const existingMovementIds = new Set(existingMovements.map((m) => m.id));
  const variantMap = new Map(variants.map((v) => [v.id, { ...v }]));
  const newMovements: InvMovement[] = [];

  for (const line of link.lines) {
    const movId = buildSaleOutMovementId(link.customerId, line.lineId);
    if (existingMovementIds.has(movId)) {
      continue;
    }
    const target = variantMap.get(line.variantId);
    if (!target) {
      return {
        applied: false,
        shortfall: true,
        shortfallMessage: `الصنف (${line.modelName} - ${line.colorName}) غير موجود في المخزون`,
        nextLink: {
          ...link,
          state: 'shortfall',
          shortfallNote: `Missing variant ${line.variantId}`,
        },
        nextVariants: variants,
        nextBranchStock: branchStock,
        newMovements: [],
      };
    }

    const qtyToDeduct = Math.max(1, Math.trunc(line.qty));
    const availableBranchQty = useBranchLedger
      ? getBranchRowQtyForCompute(target, branchId, branchStockMap, variantsWithBranchRows.has(target.id))
      : target.qty;

    if (availableBranchQty < qtyToDeduct) {
      const branchLabel = link.branchName ? ` في ${link.branchName}` : '';
      return {
        applied: false,
        shortfall: true,
        shortfallMessage: `الرصيد غير كافٍ للصنف ${target.modelName} (${target.colorName})${branchLabel}: المتوفر ${availableBranchQty} والمطلوب ${qtyToDeduct}`,
        nextLink: {
          ...link,
          state: 'shortfall',
          shortfallNote: `Insufficient stock (${branchId}) for ${target.modelName} (${target.colorName}): ${availableBranchQty} < ${qtyToDeduct}`,
        },
        nextVariants: variants,
        nextBranchStock: branchStock,
        newMovements: [],
      };
    }

    const qtyBefore = availableBranchQty;
    const qtyAfter = qtyBefore - qtyToDeduct;

    if (useBranchLedger) {
      const stockId = makeBranchStockId(branchId, target.id);
      const prevRow = branchStockMap.get(stockId);
      branchStockMap.set(stockId, {
        id: stockId,
        ownerId: link.ownerId,
        branchId,
        variantId: target.id,
        modelId: target.modelId,
        qty: qtyAfter,
        lowStockThreshold: prevRow?.lowStockThreshold ?? target.lowStockThreshold,
        lastMovementId: movId,
      });
      variantsWithBranchRows.add(target.id);
    }

    target.qty = Math.max(0, target.qty - qtyToDeduct);
    target.lastMovementId = movId;
    variantMap.set(target.id, target);

    newMovements.push({
      id: movId,
      ownerId: link.ownerId,
      type: 'sale_out',
      variantId: target.id,
      modelId: target.modelId,
      modelName: target.modelName,
      colorName: target.colorName,
      sku: target.sku,
      barcode: target.barcode,
      qtyBefore,
      qtyAfter,
      delta: -qtyToDeduct,
      reason: `صرف فاتورة بيع #${link.customerId}`,
      source,
      refType: 'sale',
      refId: link.customerId,
      branchId,
      ...(link.branchName ? { branchName: link.branchName } : {}),
      createdAtMs: nowMs,
    });
  }

  return {
    applied: true,
    nextLink: {
      ...link,
      branchId,
      state: 'deducted',
      deductedAtMs: nowMs,
      shortfallNote: undefined,
    },
    nextVariants: variants.map((v) => variantMap.get(v.id) ?? v),
    nextBranchStock: useBranchLedger ? Array.from(branchStockMap.values()) : undefined,
    newMovements,
  };
}

/**
 * Pure, idempotent stock restoration for a cancelled sales invoice.
 * Ensures:
 * - Never restores twice if state === 'cancelled' or movement ID already exists.
 * - If link was 'pending' or 'shortfall' (never deducted), transitions to 'cancelled' with 0 stock change.
 * - Restores to the invoice's branchId and keeps consolidated variant.qty in sync.
 */
export function computeSaleRestore(params: {
  link: InvSaleLink;
  variants: InvVariant[];
  branchStock?: InvBranchStock[];
  existingMovements: InvMovement[];
  source: InvSource;
  cancelReason?: string;
  nowMs?: number;
}): LocalSaleApplyResult {
  const {
    link,
    variants,
    branchStock,
    existingMovements,
    source,
    cancelReason = 'إلغاء فاتورة البيع',
    nowMs = Date.now(),
  } = params;

  if (link.state === 'cancelled') {
    return {
      applied: false,
      alreadyDone: true,
      nextLink: link,
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  if (link.state !== 'deducted') {
    return {
      applied: true,
      nextLink: {
        ...link,
        state: 'cancelled',
        restoredAtMs: nowMs,
        cancelReason,
      },
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  const branchId = link.branchId || DEFAULT_MAIN_BRANCH_ID;
  const useBranchLedger = Array.isArray(branchStock);
  const branchStockMap = new Map((branchStock || []).map((s) => [s.id, { ...s }]));
  const variantsWithBranchRows = new Set((branchStock || []).map((s) => s.variantId));

  const existingMovementIds = new Set(existingMovements.map((m) => m.id));
  const variantMap = new Map(variants.map((v) => [v.id, { ...v }]));
  const newMovements: InvMovement[] = [];

  for (const line of link.lines) {
    const outId = buildSaleOutMovementId(link.customerId, line.lineId);
    const restoreId = buildSaleRestoreMovementId(link.customerId, line.lineId);
    if (existingMovementIds.has(restoreId)) {
      continue;
    }
    // Only restore lines that actually have a deduction or were part of the deducted link
    const wasDeducted = existingMovements.length === 0 || existingMovementIds.has(outId);
    if (!wasDeducted) continue;

    const target = variantMap.get(line.variantId);
    if (!target) continue;

    const qtyToRestore = Math.max(1, Math.trunc(line.qty));
    const qtyBefore = useBranchLedger
      ? getBranchRowQtyForCompute(target, branchId, branchStockMap, variantsWithBranchRows.has(target.id))
      : target.qty;
    const qtyAfter = qtyBefore + qtyToRestore;

    if (useBranchLedger) {
      const stockId = makeBranchStockId(branchId, target.id);
      const prevRow = branchStockMap.get(stockId);
      branchStockMap.set(stockId, {
        id: stockId,
        ownerId: link.ownerId,
        branchId,
        variantId: target.id,
        modelId: target.modelId,
        qty: qtyAfter,
        lowStockThreshold: prevRow?.lowStockThreshold ?? target.lowStockThreshold,
        lastMovementId: restoreId,
      });
      variantsWithBranchRows.add(target.id);
    }

    target.qty = target.qty + qtyToRestore;
    target.lastMovementId = restoreId;
    variantMap.set(target.id, target);

    newMovements.push({
      id: restoreId,
      ownerId: link.ownerId,
      type: 'sale_restore',
      variantId: target.id,
      modelId: target.modelId,
      modelName: target.modelName,
      colorName: target.colorName,
      sku: target.sku,
      barcode: target.barcode,
      qtyBefore,
      qtyAfter,
      delta: qtyToRestore,
      reason: cancelReason || `استرجاع إلغاء فاتورة #${link.customerId}`,
      source,
      refType: 'sale',
      refId: link.customerId,
      branchId,
      ...(link.branchName ? { branchName: link.branchName } : {}),
      createdAtMs: nowMs,
    });
  }

  return {
    applied: true,
    nextLink: {
      ...link,
      branchId,
      state: 'cancelled',
      restoredAtMs: nowMs,
      cancelReason,
    },
    nextVariants: variants.map((v) => variantMap.get(v.id) ?? v),
    nextBranchStock: useBranchLedger ? Array.from(branchStockMap.values()) : undefined,
    newMovements,
  };
}

export function aggregateSaleLinesByVariant(
  lines: InvSaleLine[]
): Map<string, { qty: number; template: InvSaleLine; lineIds: string[] }> {
  const map = new Map<string, { qty: number; template: InvSaleLine; lineIds: string[] }>();
  for (const line of lines) {
    if (!line.variantId) continue;
    const qty = Math.max(1, Math.trunc(Number(line.qty) || 0));
    const existing = map.get(line.variantId);
    if (existing) {
      existing.qty += qty;
      existing.lineIds.push(line.lineId);
    } else {
      map.set(line.variantId, {
        qty,
        template: { ...line, qty },
        lineIds: [line.lineId],
      });
    }
  }
  return map;
}

export function buildSaleLinesSignature(lines: InvSaleLine[], branchId: string): string {
  const grouped = aggregateSaleLinesByVariant(lines);
  const parts = Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([vid, entry]) => `${vid}:${entry.qty}`);
  return `${branchId || DEFAULT_MAIN_BRANCH_ID}|${parts.join(',')}`;
}

export interface SaleReconciliationResult {
  status: 'created' | 'updated' | 'reconciled' | 'cancelled' | 'unchanged' | 'no_change';
  nextLink: InvSaleLink | null;
  nextVariants: InvVariant[];
  nextBranchStock?: InvBranchStock[];
  newMovements: InvMovement[];
}

export function computeSaleReconciliation(params: {
  existingLink?: InvSaleLink;
  customerId: string;
  ownerId: string;
  nextLines: InvSaleLine[];
  nextBranchId?: string;
  nextBranchName?: string;
  variants: InvVariant[];
  branchStock?: InvBranchStock[];
  existingMovements: InvMovement[];
  variantsWithBranchRowsHint?: string[];
  source: InvSource;
  nowMs?: number;
}): SaleReconciliationResult {
  const {
    existingLink,
    customerId,
    ownerId,
    nextLines,
    nextBranchName = '',
    variants,
    branchStock,
    existingMovements,
    variantsWithBranchRowsHint = [],
    source,
    nowMs = Date.now(),
  } = params;
  const resolvedNextBranchId = params.nextBranchId || DEFAULT_MAIN_BRANCH_ID;
  const cleanNextLines = nextLines
    .filter((l) => l.variantId && Math.trunc(Number(l.qty) || 0) > 0)
    .map((l) => ({ ...l, qty: Math.max(1, Math.trunc(Number(l.qty) || 0)) }));

  if (!existingLink) {
    if (cleanNextLines.length === 0) {
      return {
        status: 'no_change',
        nextLink: null,
        nextVariants: variants,
        nextBranchStock: branchStock,
        newMovements: [],
      };
    }
    return {
      status: 'created',
      nextLink: {
        customerId,
        ownerId,
        lines: cleanNextLines,
        state: 'pending',
        branchId: resolvedNextBranchId,
        ...(nextBranchName ? { branchName: nextBranchName } : {}),
      },
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  if (existingLink.state !== 'deducted') {
    if (existingLink.state === 'cancelled' && cleanNextLines.length === 0) {
      return {
        status: 'unchanged',
        nextLink: existingLink,
        nextVariants: variants,
        nextBranchStock: branchStock,
        newMovements: [],
      };
    }
    if (cleanNextLines.length === 0) {
      return {
        status: 'cancelled',
        nextLink: {
          ...existingLink,
          lines: [],
          state: 'cancelled',
          restoredAtMs: nowMs,
          cancelReason: 'إزالة ربط الشمبر عند تعديل الفاتورة',
        },
        nextVariants: variants,
        nextBranchStock: branchStock,
        newMovements: [],
      };
    }
    return {
      status: 'updated',
      nextLink: {
        ...existingLink,
        lines: cleanNextLines,
        state: 'pending',
        branchId: resolvedNextBranchId,
        ...(nextBranchName ? { branchName: nextBranchName } : {}),
        shortfallNote: '',
        restoredAtMs: undefined,
        cancelReason: undefined,
      },
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  // Existing link is already 'deducted': check if unchanged
  const oldBranchId = existingLink.branchId || DEFAULT_MAIN_BRANCH_ID;
  const oldBranchName = existingLink.branchName || '';
  if (
    buildSaleLinesSignature(existingLink.lines, oldBranchId) ===
    buildSaleLinesSignature(cleanNextLines, resolvedNextBranchId)
  ) {
    return {
      status: 'unchanged',
      nextLink: existingLink,
      nextVariants: variants,
      nextBranchStock: branchStock,
      newMovements: [],
    };
  }

  const useBranchLedger = Array.isArray(branchStock);
  const branchStockMap = new Map((branchStock || []).map((s) => [s.id, { ...s }]));
  const variantsWithBranchRows = new Set([
    ...(branchStock || []).map((s) => s.variantId),
    ...variantsWithBranchRowsHint,
  ]);
  const variantMap = new Map(variants.map((v) => [v.id, { ...v }]));
  const existingMovementIds = new Set(existingMovements.map((m) => m.id));

  const oldGrouped = aggregateSaleLinesByVariant(existingLink.lines);
  const newGrouped = aggregateSaleLinesByVariant(cleanNextLines);
  const revTag = nowMs.toString(36);
  const sameBranch = oldBranchId === resolvedNextBranchId;

  // Validate stock availability BEFORE mutating anything
  if (sameBranch) {
    for (const [vid, newEntry] of newGrouped.entries()) {
      const target = variantMap.get(vid);
      if (!target) {
        throw new Error(`الصنف (${newEntry.template.modelName}) غير موجود في المخزون`);
      }
      const oldQty = oldGrouped.get(vid)?.qty || 0;
      const additionalNeeded = newEntry.qty - oldQty;
      if (additionalNeeded > 0) {
        const available = useBranchLedger
          ? getBranchRowQtyForCompute(
              target,
              resolvedNextBranchId,
              branchStockMap,
              variantsWithBranchRows.has(vid)
            )
          : target.qty;
        if (available < additionalNeeded) {
          const brLabel = nextBranchName ? ` في ${nextBranchName}` : '';
          throw new Error(
            `الرصيد غير كافٍ للصنف ${target.modelName} (${target.colorName})${brLabel}: المتوفر ${available} والمطلوب الإضافي ${additionalNeeded}`
          );
        }
      }
    }
  } else {
    for (const [vid, newEntry] of newGrouped.entries()) {
      const target = variantMap.get(vid);
      if (!target) {
        throw new Error(`الصنف (${newEntry.template.modelName}) غير موجود في المخزون`);
      }
      const available = useBranchLedger
        ? getBranchRowQtyForCompute(
            target,
            resolvedNextBranchId,
            branchStockMap,
            variantsWithBranchRows.has(vid)
          )
        : target.qty;
      if (available < newEntry.qty) {
        const brLabel = nextBranchName ? ` في ${nextBranchName}` : '';
        throw new Error(
          `الرصيد غير كافٍ للصنف ${target.modelName} (${target.colorName})${brLabel}: المتوفر ${available} والمطلوب ${newEntry.qty}`
        );
      }
    }
  }

  const newMovements: InvMovement[] = [];
  let movSeq = 0;

  const applyStockDelta = (paramsDelta: {
    vid: string;
    branchId: string;
    branchName: string;
    delta: number;
    movId: string;
    type: 'sale_out' | 'sale_restore';
    reason: string;
  }) => {
    const target = variantMap.get(paramsDelta.vid);
    if (!target || paramsDelta.delta === 0) return;

    const qtyBefore = useBranchLedger
      ? getBranchRowQtyForCompute(
          target,
          paramsDelta.branchId,
          branchStockMap,
          variantsWithBranchRows.has(target.id)
        )
      : target.qty;
    const qtyAfter = Math.max(0, qtyBefore + paramsDelta.delta);

    if (useBranchLedger) {
      const stockId = makeBranchStockId(paramsDelta.branchId, target.id);
      const prevRow = branchStockMap.get(stockId);
      branchStockMap.set(stockId, {
        id: stockId,
        ownerId,
        branchId: paramsDelta.branchId,
        variantId: target.id,
        modelId: target.modelId,
        qty: qtyAfter,
        lowStockThreshold: prevRow?.lowStockThreshold ?? target.lowStockThreshold,
        lastMovementId: paramsDelta.movId,
      });
      variantsWithBranchRows.add(target.id);
    }

    target.qty = Math.max(0, target.qty + paramsDelta.delta);
    target.lastMovementId = paramsDelta.movId;
    variantMap.set(target.id, target);

    newMovements.push({
      id: paramsDelta.movId,
      ownerId,
      type: paramsDelta.type,
      variantId: target.id,
      modelId: target.modelId,
      modelName: target.modelName,
      colorName: target.colorName,
      sku: target.sku,
      barcode: target.barcode,
      qtyBefore,
      qtyAfter,
      delta: paramsDelta.delta,
      reason: paramsDelta.reason,
      source,
      refType: 'sale',
      refId: customerId,
      branchId: paramsDelta.branchId,
      ...(paramsDelta.branchName ? { branchName: paramsDelta.branchName } : {}),
      createdAtMs: nowMs + movSeq++,
    });
  };

  if (cleanNextLines.length === 0) {
    // Full restore of all old lines -> cancel sale link cleanly
    for (const line of existingLink.lines) {
      const candidateRestoreId = buildSaleRestoreMovementId(customerId, line.lineId);
      const movId = existingMovementIds.has(candidateRestoreId)
        ? `sale_${customerId}_${revTag}_${movSeq}_in`.slice(0, 96)
        : candidateRestoreId;
      existingMovementIds.add(movId);
      applyStockDelta({
        vid: line.variantId,
        branchId: oldBranchId,
        branchName: oldBranchName,
        delta: Math.max(1, Math.trunc(line.qty)),
        movId,
        type: 'sale_restore',
        reason: `تعديل الفاتورة — إزالة الشمبر #${customerId}`,
      });
    }
    return {
      status: 'cancelled',
      nextLink: {
        ...existingLink,
        lines: [],
        state: 'cancelled',
        restoredAtMs: nowMs,
        cancelReason: 'تعديل الفاتورة — إزالة الشمبر من الفاتورة',
      },
      nextVariants: variants.map((v) => variantMap.get(v.id) ?? v),
      nextBranchStock: useBranchLedger ? Array.from(branchStockMap.values()) : undefined,
      newMovements,
    };
  }

  const finalLines: InvSaleLine[] = [];

  if (sameBranch) {
    // Determine which old entries can keep their single existing lineId (exact 1:1 out movement & not yet restored)
    const reusableLineIdByVariant = new Map<string, string>();
    for (const [vid, oldEntry] of oldGrouped.entries()) {
      const canReuse =
        oldEntry.lineIds.length === 1 &&
        existingMovementIds.has(buildSaleOutMovementId(customerId, oldEntry.lineIds[0])) &&
        !existingMovementIds.has(buildSaleRestoreMovementId(customerId, oldEntry.lineIds[0]));
      if (canReuse && newGrouped.has(vid)) {
        reusableLineIdByVariant.set(vid, oldEntry.lineIds[0]);
      }
    }

    // 1) Process restores first (removed/reduced variants, or non-reusable split lines when still needed)
    for (const [vid, oldEntry] of oldGrouped.entries()) {
      const newEntry = newGrouped.get(vid);
      const newQty = newEntry?.qty || 0;
      const canReuse = reusableLineIdByVariant.has(vid);

      if (canReuse) {
        const restoreDelta = oldEntry.qty - newQty;
        if (restoreDelta > 0) {
          const movId = `sale_${customerId}_${revTag}_${movSeq}_in`.slice(0, 96);
          existingMovementIds.add(movId);
          applyStockDelta({
            vid,
            branchId: oldBranchId,
            branchName: oldBranchName,
            delta: restoreDelta,
            movId,
            type: 'sale_restore',
            reason: `تعديل فاتورة بيع — استرجاع للمخزون #${customerId}`,
          });
        }
      } else {
        // Restore each non-reusable line independently so every new line gets a clean buildSaleOutMovementId
        const matchingOldLines = existingLink.lines.filter((l) => l.variantId === vid);
        for (const oldLine of matchingOldLines) {
          const restoreId = buildSaleRestoreMovementId(customerId, oldLine.lineId);
          if (existingMovementIds.has(restoreId)) continue;
          const outId = buildSaleOutMovementId(customerId, oldLine.lineId);
          const wasDeducted = existingMovements.length === 0 || existingMovementIds.has(outId);
          if (!wasDeducted) continue;

          const movId = !existingMovementIds.has(restoreId)
            ? restoreId
            : `sale_${customerId}_${revTag}_${movSeq}_in`.slice(0, 96);
          existingMovementIds.add(movId);
          applyStockDelta({
            vid,
            branchId: oldBranchId,
            branchName: oldBranchName,
            delta: Math.max(1, Math.trunc(oldLine.qty)),
            movId,
            type: 'sale_restore',
            reason: `تعديل فاتورة بيع — استرجاع للمخزون #${customerId}`,
          });
        }
      }
    }

    // 2) Process new / increased / replaced lines
    let lineIdx = 0;
    for (const [vid, newEntry] of newGrouped.entries()) {
      lineIdx += 1;
      const reusedLineId = reusableLineIdByVariant.get(vid);
      const oldQty = reusedLineId ? oldGrouped.get(vid)?.qty || 0 : 0;

      let lineId =
        reusedLineId || `l${lineIdx}_${revTag}_${vid.slice(-4)}`.slice(0, 32);

      if (!reusedLineId) {
        const candidateOut = buildSaleOutMovementId(customerId, lineId);
        if (existingMovementIds.has(candidateOut)) {
          lineId = `l${lineIdx}_${revTag}_${movSeq}`.slice(0, 32);
        }
      }

      const extraNeed = newEntry.qty - oldQty;
      if (extraNeed > 0) {
        const outId =
          oldQty === 0
            ? buildSaleOutMovementId(customerId, lineId)
            : `sale_${customerId}_${revTag}_${movSeq}_out`.slice(0, 96);
        existingMovementIds.add(outId);
        applyStockDelta({
          vid,
          branchId: resolvedNextBranchId,
          branchName: nextBranchName,
          delta: -extraNeed,
          movId: outId,
          type: 'sale_out',
          reason: `تعديل فاتورة بيع — صرف #${customerId}`,
        });
      }

      finalLines.push({
        ...newEntry.template,
        lineId,
        qty: newEntry.qty,
      });
    }
  } else {
    // Different branch: restore all old lines on oldBranchId, deduct all new lines on nextBranchId
    for (const line of existingLink.lines) {
      const candidateRestore = buildSaleRestoreMovementId(customerId, line.lineId);
      const movId = existingMovementIds.has(candidateRestore)
        ? `sale_${customerId}_${revTag}_${movSeq}_in`.slice(0, 96)
        : candidateRestore;
      existingMovementIds.add(movId);
      applyStockDelta({
        vid: line.variantId,
        branchId: oldBranchId,
        branchName: oldBranchName,
        delta: Math.max(1, Math.trunc(line.qty)),
        movId,
        type: 'sale_restore',
        reason: `تعديل فرع الفاتورة — استرجاع #${customerId}`,
      });
    }

    let lineIdx = 0;
    for (const [vid, newEntry] of newGrouped.entries()) {
      lineIdx += 1;
      const lineId = `l${lineIdx}_${revTag}_${vid.slice(-4)}`.slice(0, 32);
      const movId = buildSaleOutMovementId(customerId, lineId);
      existingMovementIds.add(movId);
      applyStockDelta({
        vid,
        branchId: resolvedNextBranchId,
        branchName: nextBranchName,
        delta: -newEntry.qty,
        movId,
        type: 'sale_out',
        reason: `تعديل فرع الفاتورة — صرف #${customerId}`,
      });
      finalLines.push({
        ...newEntry.template,
        lineId,
        qty: newEntry.qty,
      });
    }
  }

  return {
    status: 'reconciled',
    nextLink: {
      ...existingLink,
      lines: finalLines,
      branchId: resolvedNextBranchId,
      ...(nextBranchName ? { branchName: nextBranchName } : {}),
      shortfallNote: '',
    },
    nextVariants: variants.map((v) => variantMap.get(v.id) ?? v),
    nextBranchStock: useBranchLedger ? Array.from(branchStockMap.values()) : undefined,
    newMovements,
  };
}

export function buildSaleLinesFromVariantSelection(
  selections: Array<{ variant: InvVariant; qty: number }>
): InvSaleLine[] {
  const merged = new Map<string, { variant: InvVariant; qty: number }>();
  for (const s of selections) {
    const qty = Math.max(0, Math.trunc(Number(s.qty) || 0));
    if (!s.variant?.id || qty <= 0) continue;
    const prev = merged.get(s.variant.id);
    if (prev) {
      prev.qty += qty;
    } else {
      merged.set(s.variant.id, { variant: s.variant, qty });
    }
  }
  return Array.from(merged.values()).map((s, idx) => ({
    lineId: `l${idx + 1}_${s.variant.id.slice(-8)}`,
    variantId: s.variant.id,
    modelId: s.variant.modelId,
    sku: s.variant.sku,
    modelName: s.variant.modelName,
    colorName: s.variant.colorName,
    barcode: s.variant.barcode,
    qty: s.qty,
    unitPrice: Number(s.variant.price) || 0,
  }));
}

export function loadSaleOutbox(): InvSaleOutboxJob[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(INV_SALE_OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSaleOutbox(jobs: InvSaleOutboxJob[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(INV_SALE_OUTBOX_STORAGE_KEY, JSON.stringify(jobs));
  } catch {
    // ignore storage errors
  }
}
