import { InvCountItem, InvVariant } from '../types';

export interface CountDiffSummary {
  totalExpected: number;
  totalCounted: number;
  totalShortage: number;
  totalSurplus: number;
  itemsWithDiff: number;
}

export function applyCountScan(params: {
  items: Map<string, InvCountItem>;
  variant: InvVariant;
  sessionId: string;
  ownerId: string;
  branchId?: string;
  delta?: number;
  setExactCount?: number;
  nowMs?: number;
}): { nextMap: Map<string, InvCountItem>; item: InvCountItem } {
  const { variant, sessionId, ownerId, branchId, nowMs = Date.now() } = params;
  const nextMap = new Map(params.items);
  const existing = nextMap.get(variant.id);
  const baseQty = existing ? existing.baseQty : variant.qty;
  const prevCounted = existing ? existing.countedQty : 0;

  const countedQty =
    params.setExactCount !== undefined
      ? Math.max(0, Math.trunc(params.setExactCount))
      : Math.max(0, prevCounted + (params.delta ?? 1));

  const item: InvCountItem = {
    variantId: variant.id,
    ownerId,
    sessionId,
    modelId: variant.modelId,
    sku: variant.sku,
    modelName: variant.modelName,
    colorName: variant.colorName,
    barcode: variant.barcode,
    baseQty,
    countedQty,
    delta: countedQty - baseQty,
    ...(branchId ? { branchId } : {}),
    updatedAtMs: nowMs,
  };

  nextMap.set(variant.id, item);
  return { nextMap, item };
}

export function summarizeCountItems(items: InvCountItem[]): CountDiffSummary {
  let totalExpected = 0;
  let totalCounted = 0;
  let totalShortage = 0;
  let totalSurplus = 0;
  let itemsWithDiff = 0;

  for (const item of items) {
    totalExpected += item.baseQty;
    totalCounted += item.countedQty;
    const diff = item.countedQty - item.baseQty;
    if (diff < 0) {
      totalShortage += Math.abs(diff);
      itemsWithDiff += 1;
    } else if (diff > 0) {
      totalSurplus += diff;
      itemsWithDiff += 1;
    }
  }

  return {
    totalExpected,
    totalCounted,
    totalShortage,
    totalSurplus,
    itemsWithDiff,
  };
}
