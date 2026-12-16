import type { InvMovement, InvVariant } from '../inventory/types';
import type {
  CustomerRecord,
  LensInventorySnapshot,
  RepairRecord,
} from '../types/optics';
import {
  calculateRemaining,
  checkEyeLensAvailability,
  detectSheetPolarity,
} from './optics';
import type {
  BusinessIntelligenceSnapshot,
  LensSearchCellResult,
} from './midoAiTypes';

function extractSheetTags(sheetId: string, sheetName: string): string[] {
  const combined = `${sheetId} ${sheetName}`.toLowerCase();
  const tags: string[] = [];
  if (/(?:b\.?n|bn|blue\s*cut|بلو\s*كت)/.test(combined)) tags.push('B.N.');
  if (/(?:ph\.?g|phg|photo|فوتو)/.test(combined)) tags.push('PH.G');
  const pol = detectSheetPolarity(sheetId, sheetName);
  if (pol === 'plus') tags.push('Positive (+)');
  else if (pol === 'minus') tags.push('Negative (-)');
  else if (pol === 'mix') tags.push('Mix (+/-)');
  return tags;
}

function normalizePowerSearchToken(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/^0+(?=\d)/, '');
  if (!clean) return '';
  if (clean === '0' || clean === '0.00' || clean === 'plano' || clean === 'بلانو') return 'plano';
  const stripped = clean.replace(/^[+-]/, '');
  const n = Number(stripped);
  if (Number.isFinite(n)) {
    return n === 0 ? 'plano' : Math.abs(n).toFixed(2);
  }
  return stripped;
}

const KNOWN_REFRACTIVE_INDICES = new Set(['1.49', '1.5', '1.50', '1.56', '1.59', '1.6', '1.60', '1.61', '1.67', '1.74']);

function extractQueryPowerTokens(q: string): { sphToken: string; cylToken: string } {
  const explicitSph = /\bsph\s*[:=]?\s*(plano|بلانو|[+-]?\d+(?:\.\d{1,2})?)/i.exec(q);
  const explicitCyl = /\bcyl\s*[:=]?\s*(plano|بلانو|[+-]?\d+(?:\.\d{1,2})?)/i.exec(q);

  const rawTokens = q.match(/\bplano\b|بلانو|[+-]?\d+(?:\.\d{1,2})?/gi) || [];
  const filteredPowers: string[] = [];

  for (const tok of rawTokens) {
    const lower = tok.toLowerCase();
    if (lower === 'plano' || lower === 'بلانو') {
      filteredPowers.push('plano');
      continue;
    }
    const hasSign = /^[+-]/.test(tok);
    const num = Number(tok.replace(/^[+-]/, ''));
    if (!Number.isFinite(num)) continue;
    // Ignore 4-digit years or huge integers (e.g., 2026) and unsigned refractive indices (1.56, 1.61, 1.67, 1.74)
    if (!hasSign && num >= 30) continue;
    if (!hasSign && KNOWN_REFRACTIVE_INDICES.has(tok)) continue;
    if (Math.abs(num) > 30) continue;
    filteredPowers.push(tok);
  }

  return {
    sphToken: explicitSph
      ? normalizePowerSearchToken(explicitSph[1])
      : filteredPowers[0]
        ? normalizePowerSearchToken(filteredPowers[0])
        : '',
    cylToken: explicitCyl
      ? normalizePowerSearchToken(explicitCyl[1])
      : filteredPowers[1]
        ? normalizePowerSearchToken(filteredPowers[1])
        : '',
  };
}

export function searchLensInventoryCells(
  snapshot: LensInventorySnapshot | null | undefined,
  params: {
    query?: string;
    sph?: string;
    cyl?: string;
    polarity?: 'plus' | 'minus' | 'mix' | 'any';
    onlyLowStock?: boolean;
    limit?: number;
  } = {},
): LensSearchCellResult[] {
  if (!snapshot || !snapshot.sheets) return [];

  const q = String(params.query || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(80, params.limit ?? 30));

  const requestedPolarities = new Set<'plus' | 'minus' | 'mix'>();
  if (params.polarity && params.polarity !== 'any') {
    requestedPolarities.add(params.polarity);
  }
  if (q) {
    if (/(?:positive|plus|\(\+\)|موجب|بوزيتيف)/.test(q)) requestedPolarities.add('plus');
    if (/(?:negative|minus|\(-\)|سالب|نيجاتيف)/.test(q)) requestedPolarities.add('minus');
    if (/(?:\bmix\b|ميكس|مختلط)/.test(q)) requestedPolarities.add('mix');
  }

  const wantsBn = /(?:b\.?n|bn|بلو\s*كت|blue)/.test(q);
  const wantsPhg = /(?:ph\.?g|phg|فوتو|photo)/.test(q);

  const extracted = extractQueryPowerTokens(q);
  const sphToken = params.sph ? normalizePowerSearchToken(params.sph) : extracted.sphToken;
  const cylToken = params.cyl ? normalizePowerSearchToken(params.cyl) : extracted.cylToken;

  // Sheet-specific words (such as custom sheet names or index numbers like 1.56)
  const genericLensWords = new Set([
    'عدسة', 'عدسات', 'العدسات', 'مخزن', 'المخزن', 'مخزون', 'المخزون', 'متاح', 'متوفرة', 'المتوفرة',
    'موجود', 'موجودة', 'الموجودة', 'ابحث', 'بحث', 'اعرض', 'وريني', 'شوف', 'هل', 'عن', 'في', 'من',
    'سالب', 'موجب', 'ميكس', 'مختلط', 'نواقص', 'خلصان', 'خلصانة', 'مقاس', 'مقاسات', 'lens', 'lenses',
    'stock', 'inventory', 'search', 'check', 'show', 'plus', 'minus', 'mix', 'sph', 'cyl', 'plano',
    'بلانو', 'سلندر', 'اسفير', 'او', 'أو', 'مع', 'كل', 'جميع', 'حالة', 'ملخص', 'جرد',
  ]);
  const sheetQueryWords = q
    .split(/[\s،,.;:!?؟()[\]{}"'\/\\|]+/)
    .map((w) => w.trim())
    .filter((w) => {
      if (w.length < 2) return false;
      if (genericLensWords.has(w)) return false;
      const normW = normalizePowerSearchToken(w);
      if (sphToken && normW === sphToken) return false;
      if (cylToken && normW === cylToken) return false;
      return true;
    });

  const anySheetMatchesCustomWord =
    sheetQueryWords.length > 0 &&
    snapshot.sheetOrder.some((id) => {
      const s = snapshot.sheets[id];
      if (!s) return false;
      const hay = `${id} ${s.name}`.toLowerCase();
      return sheetQueryWords.some((w) => hay.includes(w));
    });

  const results: LensSearchCellResult[] = [];
  for (const sheetId of snapshot.sheetOrder) {
    const sheet = snapshot.sheets[sheetId];
    if (!sheet) continue;
    const pol = detectSheetPolarity(sheetId, sheet.name);
    if (requestedPolarities.size > 0 && pol !== 'any' && !requestedPolarities.has(pol)) {
      continue;
    }
    const tags = extractSheetTags(sheetId, sheet.name);
    const hay = `${sheetId} ${sheet.name} ${tags.join(' ')}`.toLowerCase();
    if ((wantsBn || wantsPhg) && !(wantsBn && /(?:b\.?n|bn|blue|بلو)/.test(hay)) && !(wantsPhg && /(?:ph\.?g|phg|photo|فوتو)/.test(hay))) {
      // Only skip if neither requested coating matches AND no custom sheet word matched
      if (!anySheetMatchesCustomWord || !sheetQueryWords.some((w) => hay.includes(w))) {
        continue;
      }
    } else if (anySheetMatchesCustomWord && !sheetQueryWords.some((w) => hay.includes(w))) {
      continue;
    }

    const threshold = snapshot.lowThresholds?.[sheetId] ?? 2;
    for (const [cellKey, rawQty] of Object.entries(sheet.q || {})) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0) continue;
      const [rawSph = '', rawCyl = ''] = cellKey.split('|');
      const normSph = normalizePowerSearchToken(rawSph);
      const normCyl = normalizePowerSearchToken(rawCyl);
      if (sphToken && normSph !== sphToken) continue;
      if (cylToken && normCyl !== cylToken) continue;
      const isLowStock = qty <= threshold;
      if (params.onlyLowStock && !isLowStock) continue;

      results.push({
        sheetId,
        sheetName: sheet.name,
        polarity: pol,
        sph: rawSph,
        cyl: rawCyl,
        qty,
        threshold,
        isLowStock,
        tags,
      });
    }
  }

  results.sort((a, b) => {
    if (params.onlyLowStock) return a.qty - b.qty;
    return b.qty - a.qty;
  });

  return results.slice(0, limit);
}

export function inspectEyeRxAvailability(
  snapshot: LensInventorySnapshot | null | undefined,
  rTuple: [string, string, string],
  lTuple: [string, string, string],
  preferredLensName = '',
) {
  return {
    right: checkEyeLensAvailability('R', rTuple, snapshot ?? null, preferredLensName),
    left: checkEyeLensAvailability('L', lTuple, snapshot ?? null, preferredLensName),
  };
}

export function buildBusinessIntelligence(params: {
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  variants: InvVariant[];
  movements?: InvMovement[];
  lensInventory?: LensInventorySnapshot | null;
  now?: Date;
}): BusinessIntelligenceSnapshot {
  const now = params.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const thisMonthKey = todayIso.slice(0, 7);
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  let todayOrdersCount = 0;
  let todayRevenue = 0;
  let todayCollected = 0;
  let thisMonthOrders = 0;
  let thisMonthRevenue = 0;
  let prevMonthOrders = 0;
  let prevMonthRevenue = 0;
  let totalSales = 0;
  let totalCollected = 0;
  let totalRemaining = 0;
  let activeOrdersCount = 0;
  let readyForPickupCount = 0;
  let undeliveredCount = 0;

  const newCustomerIdentitiesThisMonth = new Set<string>();
  const allIdentities = new Map<string, number>();
  const firstOrderMonthByIdentity = new Map<string, string>();
  const frameAgg = new Map<string, { count: number; revenue: number }>();
  const lensAgg = new Map<string, { count: number; revenue: number }>();
  const monthBuckets = new Map<string, { orders: number; revenue: number; collected: number }>();

  for (const c of params.customers) {
    const dateStr = (c.date || '').slice(0, 10);
    const mKey = dateStr.slice(0, 7);
    const total = Math.max(0, Number(c.total) || 0);
    const paid = Math.max(0, Number(c.paid) || 0);
    const rem = calculateRemaining(total, paid);

    totalSales += total;
    totalCollected += paid;
    totalRemaining += rem;

    if (!c.delivered) {
      activeOrdersCount += 1;
      undeliveredCount += 1;
      if (c.status >= 4) readyForPickupCount += 1;
    }

    if (dateStr === todayIso) {
      todayOrdersCount += 1;
      todayRevenue += total;
      todayCollected += paid;
    }

    if (mKey === thisMonthKey) {
      thisMonthOrders += 1;
      thisMonthRevenue += total;
    } else if (mKey === prevMonthKey) {
      prevMonthOrders += 1;
      prevMonthRevenue += total;
    }

    if (mKey) {
      const mb = monthBuckets.get(mKey) || { orders: 0, revenue: 0, collected: 0 };
      mb.orders += 1;
      mb.revenue += total;
      mb.collected += paid;
      monthBuckets.set(mKey, mb);
    }

    const identity = (c.customerProfileId || c.phone || c.name || c.id).trim().toLowerCase();
    if (identity) {
      allIdentities.set(identity, (allIdentities.get(identity) ?? 0) + 1);
      const existingFirst = firstOrderMonthByIdentity.get(identity);
      if (mKey && (!existingFirst || mKey < existingFirst)) {
        firstOrderMonthByIdentity.set(identity, mKey);
      }
    }

    const frameName = (c.frame || '').trim();
    if (frameName) {
      const cur = frameAgg.get(frameName) || { count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += Math.max(0, Number(c.framePrice) || 0) || Math.round(total * 0.55);
      frameAgg.set(frameName, cur);
    }

    const lensName = (c.lens || '').trim();
    if (lensName) {
      const cur = lensAgg.get(lensName) || { count: 0, revenue: 0 };
      cur.count += 1;
      cur.revenue += Math.max(0, Number(c.lensPrice) || 0) || Math.round(total * 0.45);
      lensAgg.set(lensName, cur);
    }
  }

  for (const [identity, firstMonth] of firstOrderMonthByIdentity) {
    if (firstMonth === thisMonthKey) newCustomerIdentitiesThisMonth.add(identity);
  }

  const totalInvoicesCount = params.customers.length;
  const avgInvoiceValue = totalInvoicesCount > 0 ? Math.round(totalSales / totalInvoicesCount) : 0;
  const collectionRatePct = totalSales > 0 ? Math.round((totalCollected / totalSales) * 100) : 0;
  const monthGrowthPct =
    prevMonthRevenue > 0
      ? Math.round(((thisMonthRevenue - prevMonthRevenue) / prevMonthRevenue) * 100)
      : null;

  const activeRepairsCount = params.repairs.filter((r) => !r.delivered).length;
  const repairTotalSales = params.repairs.reduce(
    (sum, r) => sum + Math.max(0, Number(r.cost) || 0),
    0,
  );
  const repeatCustomersCount = Array.from(allIdentities.values()).filter((n) => n > 1).length;

  const topSellingFrames = Array.from(frameAgg.entries())
    .map(([name, s]) => ({ name, count: s.count, revenue: Math.round(s.revenue) }))
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    .slice(0, 6);

  const topSellingLenses = Array.from(lensAgg.entries())
    .map(([name, s]) => ({ name, count: s.count, revenue: Math.round(s.revenue) }))
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    .slice(0, 6);

  const activeVariants = params.variants.filter((v) => v.status === 'active');

  // Identify recent sale movements so slow-moving high-stock detection is grounded in real data
  const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  const recentSoldVariantIds = new Set<string>();
  for (const m of params.movements ?? []) {
    if ((m.type === 'sale_out' || m.type === 'deduct') && m.createdAtMs >= thirtyDaysAgoMs) {
      recentSoldVariantIds.add(m.variantId);
    }
  }

  const slowMovingFrames = activeVariants
    .filter(
      (v) =>
        v.qty >= 4 &&
        !recentSoldVariantIds.has(v.id) &&
        !topSellingFrames.some((tf) => tf.name.toLowerCase().includes(v.modelName.toLowerCase())),
    )
    .sort((a, b) => b.qty * b.price - a.qty * a.price)
    .slice(0, 8)
    .map((v) => ({
      id: v.id,
      name: v.modelName,
      brand: v.brand,
      colorName: v.colorName,
      qty: v.qty,
      price: v.price,
      stockValue: Math.round(v.qty * v.price),
    }));

  const lowStockFrames = activeVariants
    .filter((v) => v.qty <= Math.max(1, v.lowStockThreshold ?? 3))
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 12)
    .map((v) => ({
      id: v.id,
      name: v.modelName,
      brand: v.brand,
      colorName: v.colorName,
      qty: v.qty,
      threshold: v.lowStockThreshold ?? 3,
      price: v.price,
    }));

  const lowStockLenses = searchLensInventoryCells(params.lensInventory, {
    onlyLowStock: true,
    limit: 12,
  });

  // Last 6 months series
  const monthlySeries: BusinessIntelligenceSnapshot['monthlySeries'] = [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const b = monthBuckets.get(mKey) || { orders: 0, revenue: 0, collected: 0 };
    monthlySeries.push({
      month: mKey,
      label: mKey.slice(2),
      orders: b.orders,
      revenue: Math.round(b.revenue),
      collected: Math.round(b.collected),
    });
  }

  const reorderSuggestions: BusinessIntelligenceSnapshot['reorderSuggestions'] = [];
  for (const f of lowStockFrames.slice(0, 6)) {
    const targetQty = Math.max(f.threshold * 2, 6);
    reorderSuggestions.push({
      kind: 'frame',
      title: `${f.brand ? `${f.brand} ` : ''}${f.name} (${f.colorName || 'أساسي'})`,
      detail: `متبقي ${f.qty} — الحد الأدنى ${f.threshold}`,
      currentQty: f.qty,
      suggestedOrderQty: Math.max(2, targetQty - f.qty),
      priority: f.qty <= 1 ? 'urgent' : 'soon',
    });
  }
  for (const l of lowStockLenses.slice(0, 6)) {
    const targetQty = Math.max(l.threshold * 2, 4);
    reorderSuggestions.push({
      kind: 'lens',
      title: `${l.sheetName} (${l.sph}/${l.cyl})`,
      detail: `متبقي ${l.qty} عدسة — الحد الأدنى ${l.threshold}`,
      currentQty: l.qty,
      suggestedOrderQty: Math.max(2, targetQty - l.qty),
      priority: l.qty <= 1 ? 'urgent' : 'soon',
    });
  }

  return {
    generatedAtIso: now.toISOString(),
    todayIso,
    todayOrdersCount,
    todayRevenue: Math.round(todayRevenue),
    todayCollected: Math.round(todayCollected),
    newCustomersThisMonth: newCustomerIdentitiesThisMonth.size,
    thisMonthKey,
    thisMonthOrders,
    thisMonthRevenue: Math.round(thisMonthRevenue),
    prevMonthKey,
    prevMonthOrders,
    prevMonthRevenue: Math.round(prevMonthRevenue),
    monthGrowthPct,
    totalInvoicesCount,
    totalSales: Math.round(totalSales),
    totalCollected: Math.round(totalCollected),
    totalRemaining: Math.round(totalRemaining),
    avgInvoiceValue,
    collectionRatePct,
    activeOrdersCount,
    readyForPickupCount,
    undeliveredCount,
    activeRepairsCount,
    repairTotalSales: Math.round(repairTotalSales),
    repeatCustomersCount,
    uniqueCustomersCount: allIdentities.size,
    topSellingFrames,
    topSellingLenses,
    slowMovingFrames,
    lowStockFrames,
    lowStockLenses,
    monthlySeries,
    reorderSuggestions,
  };
}
