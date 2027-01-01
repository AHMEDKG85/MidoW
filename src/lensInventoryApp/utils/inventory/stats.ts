import type {
  DailySalesPoint,
  DepletionStatus,
  InventoryData,
  MonthlyFastItem,
  MonthlySlowItem,
  MonthlyStatsResult,
  MonthlySummary,
  SaleRecord,
  SalesTrend30DaysResult,
  SheetId,
} from '../../types/inventory';
import { getMovementKind, powerOrder, toLocalDateKey, toLocalYearMonth } from './constants';
import { getOrderedSheetIds } from './sheets';

const DAY_MS = 24 * 60 * 60 * 1000;

function computeRecentWindowSalesByLens(
  sales: SaleRecord[],
  windowDays: number,
  referenceNowMs = Date.now(),
): Map<string, number> {
  const cutoffMs = referenceNowMs - windowDays * DAY_MS;
  const netByKey = new Map<string, number>();

  for (const sale of sales) {
    if (sale.t < cutoffMs || sale.t > referenceNowMs + 60_000) continue;
    const kind = getMovementKind(sale);
    if (kind !== 'sale' && kind !== 'return') continue;
    const qty = Math.max(0, Math.floor(Number(sale.n) || 0));
    if (qty <= 0) continue;
    const key = `${sale.s}|${sale.r}|${sale.c}`;
    const delta = kind === 'sale' ? qty : -qty;
    netByKey.set(key, (netByKey.get(key) || 0) + delta);
  }

  const positive = new Map<string, number>();
  for (const [key, net] of netByKey.entries()) {
    if (net > 0) positive.set(key, net);
  }
  return positive;
}

function resolveDepletionStatus(
  currentQty: number,
  coverageDays: number | null,
): DepletionStatus {
  if (currentQty <= 0) return 'out';
  if (coverageDays !== null && coverageDays <= 7) return 'critical';
  if (coverageDays !== null && coverageDays <= 14) return 'warning';
  return 'ok';
}

function buildFastItem(
  data: InventoryData,
  key: string,
  sold: number,
  sales30dByLens: Map<string, number>,
  sales7dByLens: Map<string, number>,
  lastSaleByKey: Map<string, number>,
): MonthlyFastItem {
  const [s, r, c] = key.split('|');
  const sheetId = s as SheetId;
  const rawQty = data.sheets[sheetId]?.q[`${r}|${c}`];
  const currentQty = Math.max(0, Math.floor(Number(rawQty) || 0));
  const sold30d = sales30dByLens.get(key) ?? 0;
  const sold7d = sales7dByLens.get(key) ?? 0;
  const dailyRate = sold30d > 0 ? sold30d / 30 : 0;
  const coverageDays = estimateCoverageDays(currentQty, sold30d);
  return {
    sheetId,
    sph: r,
    cyl: c,
    sold,
    currentQty,
    sold30d,
    sold7d,
    dailyRate,
    lastSaleAt: lastSaleByKey.get(key) ?? null,
    coverageDays,
    depletionStatus: resolveDepletionStatus(currentQty, coverageDays),
  };
}

export function computeLast30DaysSalesTrend(
  sales: SaleRecord[],
  referenceNowMs = Date.now(),
): SalesTrend30DaysResult {
  const endDate = new Date(referenceNowMs);
  endDate.setHours(0, 0, 0, 0);

  const dayMap = new Map<string, DailySalesPoint>();
  const orderedKeys: string[] = [];

  for (let offset = 29; offset >= 0; offset -= 1) {
    const d = new Date(endDate);
    d.setDate(endDate.getDate() - offset);
    const key = toLocalDateKey(d.getTime());
    const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    const point: DailySalesPoint = {
      dateKey: key,
      label,
      total: 0,
      minus: 0,
      plus: 0,
      mix: 0,
      bySheet: {},
    };
    dayMap.set(key, point);
    orderedKeys.push(key);
  }

  let total30Days = 0;
  for (const sale of sales) {
    const kind = getMovementKind(sale);
    if (kind !== 'sale' && kind !== 'return') continue;
    const qty = Math.max(0, Math.floor(Number(sale.n) || 0));
    if (qty <= 0) continue;
    const key = toLocalDateKey(sale.t);
    const bucket = dayMap.get(key);
    if (!bucket) continue;
    const delta = kind === 'sale' ? qty : -qty;
    bucket.total = Math.max(0, bucket.total + delta);
    bucket.bySheet[sale.s] = Math.max(0, (bucket.bySheet[sale.s] || 0) + delta);
    if (sale.s === 'minus') bucket.minus = Math.max(0, bucket.minus + delta);
    else if (sale.s === 'plus') bucket.plus = Math.max(0, bucket.plus + delta);
    else if (sale.s === 'mix') bucket.mix = Math.max(0, bucket.mix + delta);
    total30Days = Math.max(0, total30Days + delta);
  }

  const days = orderedKeys.map((k) => dayMap.get(k)!);
  let peakDay: DailySalesPoint | null = null;
  for (const day of days) {
    if (day.total > 0 && (!peakDay || day.total > peakDay.total)) {
      peakDay = day;
    }
  }

  return { days, total30Days, peakDay };
}

export function computeLast30DaysSalesByLens(
  sales: SaleRecord[],
  referenceNowMs = Date.now(),
): Map<string, number> {
  return computeRecentWindowSalesByLens(sales, 30, referenceNowMs);
}

export function estimateCoverageDays(currentQty: number, sold30Days: number): number | null {
  if (sold30Days <= 0) return null;
  if (currentQty <= 0) return 0;
  const dailyRate = sold30Days / 30;
  // Never round a stocked item down to 0 days (which wrongly signals "out of stock")
  return Math.max(1, Math.round(currentQty / dailyRate));
}

export function computeMonthlyStats(
  data: InventoryData,
  yearMonth: string,
  slowDays = 60,
  referenceNowMs = Date.now(),
): MonthlyStatsResult {
  const agg = new Map<string, number>();
  const lastSaleByKey = new Map<string, number>();
  let totalSoldUnits = 0;

  for (const sale of data.sales) {
    const kind = getMovementKind(sale);
    const qty = Math.max(0, Math.floor(Number(sale.n) || 0));
    if (qty <= 0) continue;

    const key = `${sale.s}|${sale.r}|${sale.c}`;
    if (kind === 'sale') {
      const prevLast = lastSaleByKey.get(key) ?? 0;
      if (sale.t > prevLast) lastSaleByKey.set(key, sale.t);
    }

    if (kind !== 'sale' && kind !== 'return') continue;
    const localMonth = toLocalYearMonth(sale.t);
    if (localMonth !== yearMonth) continue;
    const delta = kind === 'sale' ? qty : -qty;
    agg.set(key, (agg.get(key) || 0) + delta);
    totalSoldUnits += delta;
  }

  totalSoldUnits = Math.max(0, totalSoldUnits);
  const netPositiveEntries = Array.from(agg.entries()).filter(([, sold]) => sold > 0);
  const sales30dByLens = computeRecentWindowSalesByLens(data.sales, 30, referenceNowMs);
  const sales7dByLens = computeRecentWindowSalesByLens(data.sales, 7, referenceNowMs);

  let totalSold30d = 0;
  for (const v of sales30dByLens.values()) totalSold30d += v;
  let totalSold7d = 0;
  for (const v of sales7dByLens.values()) totalSold7d += v;

  const fastMoving: MonthlyFastItem[] = netPositiveEntries
    .slice()
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return (lastSaleByKey.get(b[0]) ?? 0) - (lastSaleByKey.get(a[0]) ?? 0);
    })
    .slice(0, 20)
    .map(([key, sold]) =>
      buildFastItem(data, key, sold, sales30dByLens, sales7dByLens, lastSaleByKey),
    );

  const rolling30dItems: MonthlyFastItem[] = Array.from(sales30dByLens.entries()).map(
    ([key, sold30d]) =>
      buildFastItem(data, key, sold30d, sales30dByLens, sales7dByLens, lastSaleByKey),
  );

  // Sorted by soonest to run out (out of stock / lowest coverageDays first), then velocity
  const runningOutFast: MonthlyFastItem[] = rolling30dItems
    .slice()
    .sort((a, b) => {
      const covA = a.coverageDays ?? Number.POSITIVE_INFINITY;
      const covB = b.coverageDays ?? Number.POSITIVE_INFINITY;
      if (covA !== covB) return covA - covB;
      const sold30Diff = (b.sold30d ?? 0) - (a.sold30d ?? 0);
      if (sold30Diff !== 0) return sold30Diff;
      const sold7Diff = (b.sold7d ?? 0) - (a.sold7d ?? 0);
      if (sold7Diff !== 0) return sold7Diff;
      return (a.currentQty ?? 0) - (b.currentQty ?? 0);
    })
    .slice(0, 30);

  // Sorted by highest rolling 30-day sales velocity (what sold fast)
  const fastSold30d: MonthlyFastItem[] = rolling30dItems
    .slice()
    .sort((a, b) => {
      const sold30Diff = (b.sold30d ?? 0) - (a.sold30d ?? 0);
      if (sold30Diff !== 0) return sold30Diff;
      const sold7Diff = (b.sold7d ?? 0) - (a.sold7d ?? 0);
      if (sold7Diff !== 0) return sold7Diff;
      return (b.lastSaleAt ?? 0) - (a.lastSaleAt ?? 0);
    })
    .slice(0, 20);

  const normalizedSlowDays = Math.max(1, Math.min(365, Math.floor(slowDays) || 60));
  const slowCutoffMs = referenceNowMs - normalizedSlowDays * DAY_MS;
  const orderedIds = getOrderedSheetIds(data);
  const slowCandidates: MonthlySlowItem[] = [];

  for (const sheetId of orderedIds) {
    const sheet = data.sheets[sheetId];
    if (!sheet) continue;
    for (const [cell, rawQty] of Object.entries(sheet.q)) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0) continue;
      const [sph, cyl] = cell.split('|');
      if (!sph || !cyl) continue;
      const key = `${sheetId}|${sph}|${cyl}`;
      const lastSaleAt = lastSaleByKey.get(key) ?? null;
      if (lastSaleAt !== null && lastSaleAt >= slowCutoffMs) continue;
      slowCandidates.push({
        sheetId,
        sph,
        cyl,
        qty,
        lastSaleAt,
        sold: Math.max(0, agg.get(key) || 0),
      });
    }
  }

  slowCandidates.sort((a, b) => {
    const aTime = a.lastSaleAt ?? 0;
    const bTime = b.lastSaleAt ?? 0;
    if (aTime !== bTime) return aTime - bTime;
    if (b.qty !== a.qty) return b.qty - a.qty;
    const sheetDiff = orderedIds.indexOf(a.sheetId) - orderedIds.indexOf(b.sheetId);
    if (sheetDiff !== 0) return sheetDiff;
    const sphDiff = powerOrder(a.sph) - powerOrder(b.sph);
    if (sphDiff !== 0) return sphDiff;
    return powerOrder(a.cyl) - powerOrder(b.cyl);
  });

  const slowMoving = slowCandidates.slice(0, 30);

  if (netPositiveEntries.length === 0 && data.monthlySummaries?.[yearMonth]) {
    const summary = data.monthlySummaries[yearMonth];
    return {
      fastMoving: [],
      runningOutFast,
      fastSold30d,
      slowMoving,
      totalSoldUnits: summary.totalSoldUnits,
      totalSold30d,
      totalSold7d,
      distinctSoldCount: summary.distinctSoldCount,
      slowDays: normalizedSlowDays,
      fromSummary: true,
    };
  }

  return {
    fastMoving,
    runningOutFast,
    fastSold30d,
    slowMoving,
    totalSoldUnits,
    totalSold30d,
    totalSold7d,
    distinctSoldCount: netPositiveEntries.length,
    slowDays: normalizedSlowDays,
  };
}

export function computeMonthlySummariesFromSales(
  sales: SaleRecord[],
  existingSummaries?: Record<string, MonthlySummary>,
  nowMs = Date.now(),
): Record<string, MonthlySummary> {
  const grouped = new Map<
    string,
    {
      byPower: Map<string, number>;
      bySheet: Record<SheetId, number>;
      returnUnits: number;
      totalNet: number;
    }
  >();

  for (const sale of sales) {
    const kind = getMovementKind(sale);
    if (kind !== 'sale' && kind !== 'return') continue;
    const qty = Math.max(0, Math.floor(Number(sale.n) || 0));
    if (qty <= 0) continue;
    const ym = toLocalYearMonth(sale.t);
    let bucket = grouped.get(ym);
    if (!bucket) {
      bucket = {
        byPower: new Map(),
        bySheet: {},
        returnUnits: 0,
        totalNet: 0,
      };
      grouped.set(ym, bucket);
    }
    const delta = kind === 'sale' ? qty : -qty;
    const key = `${sale.s}|${sale.r}|${sale.c}`;
    bucket.byPower.set(key, (bucket.byPower.get(key) || 0) + delta);
    bucket.bySheet[sale.s] = Math.max(0, (bucket.bySheet[sale.s] || 0) + delta);
    if (kind === 'return') bucket.returnUnits += qty;
    bucket.totalNet += delta;
  }

  const next: Record<string, MonthlySummary> = { ...(existingSummaries || {}) };
  for (const [ym, bucket] of grouped.entries()) {
    const prev = next[ym];
    const distinctSold = Array.from(bucket.byPower.values()).filter((v) => v > 0).length;
    const mergedBySheet: Record<SheetId, number> = { ...(prev?.bySheet || {}) };
    for (const [sId, units] of Object.entries(bucket.bySheet)) {
      mergedBySheet[sId] = Math.max(0, (mergedBySheet[sId] || 0) + units);
    }
    next[ym] = {
      yearMonth: ym,
      totalSoldUnits: Math.max(0, (prev?.totalSoldUnits || 0) + Math.max(0, bucket.totalNet)),
      returnUnits: (prev?.returnUnits || 0) + bucket.returnUnits,
      distinctSoldCount: Math.max(prev?.distinctSoldCount || 0, distinctSold),
      bySheet: mergedBySheet,
      updatedAtMs: nowMs,
    };
  }
  return next;
}
