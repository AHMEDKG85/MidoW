import {
  PRICE_CATEGORY_LABELS,
  REPAIR_STAGES,
  USAGE_TYPE_LABELS,
} from '../types/optics';
import type {
  CustomerRecord,
  LensInventorySnapshot,
  OrderFeedbackRecord,
  PriceItem,
  RepairRecord,
} from '../types/optics';
import type { InvMovement, InvVariant } from '../inventory/types';
import {
  calculateRemaining,
  detectSheetPolarity,
  getOrderStageLabel,
  getPickupUrgency,
  summarizeLensInventory,
} from './optics';
import { searchLensInventoryCells } from './midoAiBi';
import { deriveTrackingCode } from './trackingSync';

const MAX_ACTIVE_ORDERS = 45;
const MAX_DELIVERED_ORDERS = 8;
const MAX_REPAIRS = 25;
const MAX_LOW_STOCK = 15;
const MAX_VARIANTS = 20;
const MAX_PRICES = 25;
const MAX_MOVEMENTS = 12;

const stage = (list: readonly string[], i: number) =>
  list[Math.min(Math.max(i, 0), list.length - 1)] ?? '';

export interface AssistantContextExtras {
  priceItems?: PriceItem[];
  variants?: InvVariant[];
  lowStockAlerts?: InvVariant[];
  movements?: InvMovement[];
  lensInventory?: LensInventorySnapshot | null;
  orderFeedbacks?: OrderFeedbackRecord[];
  query?: string;
  compact?: boolean;
  speedMode?: 'fast' | 'balanced';
}

function extractQueryTokens(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .toLowerCase()
    .split(/[\s،,.;:!?؟()[\]{}"'\/\\]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function scoreMatch(haystack: string, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const tok of tokens) {
    if (lower.includes(tok)) score += 1;
  }
  return score;
}

/**
 * ملخص عملي مضغوط لحالة المحل يُرسل مع كل سؤال للمساعد.
 * يتضمن المعرفات [id:...] والعدسات وحركات المخزون دون إرسال أرقام الهواتف الحساسة للنموذج،
 * ويقوم بتقليص البيانات تلقائياً حسب السؤال لتسريع زمن الاستجابة.
 */
export function buildAssistantContext(
  shopName: string,
  customers: CustomerRecord[],
  repairs: RepairRecord[],
  extras: AssistantContextExtras = {},
): string {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const queryClean = (extras.query || '').trim();
  const queryTokens = extractQueryTokens(queryClean);
  const hasQuery = queryClean.length > 0;
  const isBroadOrAnalysis =
    !hasQuery ||
    /(?:تحليل|حلل|حلّل|حليلي|تقرير|مؤشرات|ملخص|مبيعات|أداء|سوق|موضة|كل\s+ال|جميع\s+ال)/.test(
      queryClean,
    ) ||
    /\b(?:analyze|analyse|analysis|report|summary|sales|monthly|all|fashion|trend|trends)\b/i.test(
      queryClean,
    );
  const mentionsRxOrLens =
    !hasQuery ||
    /(?:مقاس|كشف|روشتة|عدس|موجب|سالب|ميكس|مختلط|خلصان|سلندر|اسفير|بلانو|فوتو|بلو|sph|cyl|axis|ipd|add|b\.?n|ph\.?g|mix|lens|lenses|minus|plus|plano|rx|[\+\-]\d)/i.test(
      queryClean,
    );
  const mentionsRepairs =
    !hasQuery ||
    isBroadOrAnalysis ||
    /(?:تصليح|صيانة|لحام|كسر|repair|weld)/i.test(queryClean);
  const mentionsInventory =
    !hasQuery ||
    isBroadOrAnalysis ||
    /(?:مخزون|مخزن|شمبر|إطار|اطار|نواقص|حرك|موديل|كمية|stock|inventory|frame|variant|sku|ray|oakley|gucci)/i.test(
      queryClean,
    );
  const mentionsPrices =
    !hasQuery ||
    isBroadOrAnalysis ||
    /(?:سعر|أسعار|اسعار|قائمة|تكلفة|بكام|كام|price|cost|quote)/i.test(queryClean);

  const activeOrders = customers.filter((c) => !c.delivered);
  const deliveredOrders = customers.filter((c) => c.delivered);
  const readyOrders = activeOrders.filter((c) => c.status >= 4);
  const overdueOrders = activeOrders.filter(
    (c) => getPickupUrgency(c.pickupDate, c.delivered, now).level === 'overdue',
  );
  const totalActiveRemaining = activeOrders.reduce(
    (sum, c) => sum + calculateRemaining(c.total, c.paid),
    0,
  );
  const activeRepairs = repairs.filter((r) => !r.delivered);
  const totalRepairRemaining = activeRepairs.reduce(
    (sum, r) => sum + calculateRemaining(r.cost, r.paid),
    0,
  );

  const variants = extras.variants ?? [];
  const lowStock =
    extras.lowStockAlerts ??
    variants.filter((v) => v.status === 'active' && v.qty <= (v.lowStockThreshold ?? 3));
  const priceItems = extras.priceItems ?? [];
  const feedbacks = extras.orderFeedbacks ?? [];
  const pendingAdjustments = feedbacks.filter(
    (f) => f.needsAdjustment && f.adjustmentStatus === 'pending',
  );

  const allCustomersCount = customers.length;
  const totalSales = customers.reduce((sum, c) => sum + Math.max(0, Number(c.total) || 0), 0);
  const totalCollected = customers.reduce((sum, c) => sum + Math.max(0, Number(c.paid) || 0), 0);
  const avgTicket = allCustomersCount > 0 ? Math.round(totalSales / allCustomersCount) : 0;
  const collectionPct = totalSales > 0 ? Math.round((totalCollected / totalSales) * 100) : 0;

  const todayCustomers = customers.filter((c) => (c.date || '').slice(0, 10) === todayIso);
  const todayRevenue = todayCustomers.reduce((s, c) => s + Math.max(0, Number(c.total) || 0), 0);

  const thisMonthKey = todayIso.slice(0, 7);
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthKey = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;
  let thisMonthOrders = 0;
  let thisMonthRevenue = 0;
  let prevMonthOrders = 0;
  let prevMonthRevenue = 0;

  const frameCounts = new Map<string, number>();
  const lensCounts = new Map<string, number>();
  const usageCounts: Record<string, number> = { distance: 0, reading: 0, distance_reading: 0 };
  const customerVisitCounts = new Map<string, number>();

  for (const c of customers) {
    const mKey = (c.date || '').slice(0, 7);
    const amt = Math.max(0, Number(c.total) || 0);
    if (mKey === thisMonthKey) {
      thisMonthOrders += 1;
      thisMonthRevenue += amt;
    } else if (mKey === prevMonthKey) {
      prevMonthOrders += 1;
      prevMonthRevenue += amt;
    }
    const f = (c.frame || '').trim();
    if (f) frameCounts.set(f, (frameCounts.get(f) ?? 0) + 1);
    const l = (c.lens || '').trim();
    if (l) lensCounts.set(l, (lensCounts.get(l) ?? 0) + 1);
    if (c.usageType && c.usageType in usageCounts) usageCounts[c.usageType] += 1;
    const identityKey = (c.customerProfileId || c.phone || '').trim();
    if (identityKey) customerVisitCounts.set(identityKey, (customerVisitCounts.get(identityKey) ?? 0) + 1);
  }

  const lastAddedCustomer = [...customers].sort(
    (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0),
  )[0];

  const uniqueCustomers = customerVisitCounts.size;
  const repeatCustomers = Array.from(customerVisitCounts.values()).filter((n) => n > 1).length;
  const topFrames = [...frameCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, n]) => `${k}(${n})`);
  const topLenses = [...lensCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, n]) => `${k}(${n})`);

  const totalRepairSales = repairs.reduce((sum, r) => sum + Math.max(0, Number(r.cost) || 0), 0);
  const outOfStockVariants = variants.filter((v) => v.status === 'active' && v.qty <= 0).length;
  const highStockVariants = variants
    .filter((v) => v.status === 'active' && v.qty >= 5)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5)
    .map((v) => `${v.modelName}(${v.qty}ق/${v.price}ج)`);

  const avgServiceRating =
    feedbacks.length > 0
      ? (feedbacks.reduce((s, f) => s + (Number(f.serviceRating) || 0), 0) / feedbacks.length).toFixed(1)
      : '';
  const avgGlassesRating =
    feedbacks.length > 0
      ? (feedbacks.reduce((s, f) => s + (Number(f.glassesRating) || 0), 0) / feedbacks.length).toFixed(1)
      : '';

  const lensSummary = summarizeLensInventory(extras.lensInventory ?? null);
  const lowStockLenses = mentionsRxOrLens
    ? searchLensInventoryCells(extras.lensInventory, {
        onlyLowStock: true,
        limit: extras.compact || hasQuery ? 6 : 10,
      })
    : [];

  const lines: string[] = [
    `المحل: ${shopName || 'Mido Optics'} | تاريخ اليوم: ${todayIso}`,
    `الملخص: طلبات نشطة=${activeOrders.length} (جاهز للاستلام=${readyOrders.length}، متأخر=${overdueOrders.length}، باقي مستحق=${totalActiveRemaining} ج.م) | طلبات مسلّمة=${deliveredOrders.length} | تصليحات نشطة=${activeRepairs.length} (باقي=${totalRepairRemaining} ج.م) | نواقص مخزون=${lowStock.length} | طلبات ضبط معلقة=${pendingAdjustments.length}`,
    `مبيعات اليوم (${todayIso}): ${todayCustomers.length} فاتورة بإجمالي ${todayRevenue} ج.م${lastAddedCustomer ? ` | آخر عميل مضاف: [id:${lastAddedCustomer.id}] ${lastAddedCustomer.name} (${lastAddedCustomer.total} ج.م)` : ''}`,
    `تحليلات الأداء والسوق: إجمالي الفواتير=${allCustomersCount} (مبيعات=${totalSales} ج.م، تحصيل=${collectionPct}%، متوسط الفاتورة=${avgTicket} ج.م) | هذا الشهر(${thisMonthKey})=${thisMonthOrders} طلب/${thisMonthRevenue} ج.م مقابل الشهر السابق(${prevMonthKey})=${prevMonthOrders} طلب/${prevMonthRevenue} ج.م | عملاء متكررون=${repeatCustomers}/${uniqueCustomers} | تصليحات إجمالية=${repairs.length} (${totalRepairSales} ج.م)`,
    `الطلب حسب النوع: مسافات=${usageCounts.distance}، قراءة=${usageCounts.reading}، مسافات+قراءة=${usageCounts.distance_reading}${topFrames.length ? ` | أكثر الشمبرات طلباً: ${topFrames.join('، ')}` : ''}${topLenses.length ? ` | أكثر العدسات طلباً: ${topLenses.join('، ')}` : ''}`,
    `المخزون والتقييمات: أصناف منتهية=${outOfStockVariants} | أصناف بكميات كبيرة للترويج=${highStockVariants.join('، ') || 'لا يوجد'}${feedbacks.length ? ` | تقييمات(${feedbacks.length}): خدمة=${avgServiceRating}/5، نظارة=${avgGlassesRating}/5` : ' | لا توجد تقييمات مسجلة بعد'}`,
  ];

  if (extras.lensInventory && lensSummary.sheetCount > 0) {
    if (mentionsRxOrLens || isBroadOrAnalysis) {
      const sheetDetails = extras.lensInventory.sheetOrder
        .map((id) => {
          const s = extras.lensInventory?.sheets[id];
          if (!s) return '';
          const pol = detectSheetPolarity(id, s.name);
          const entries = Object.values(s.q || {});
          const stocked = entries.filter((q) => Math.floor(Number(q) || 0) > 0).length;
          const units = entries.reduce((acc, q) => acc + Math.max(0, Math.floor(Number(q) || 0)), 0);
          const thr = extras.lensInventory?.lowThresholds?.[id] ?? 2;
          return `${s.name}[id:${id}|${pol}]: ${units}ق في ${stocked} مقاس (حد التنبيه=${thr})`;
        })
        .filter(Boolean)
        .join(' | ');
      lines.push(
        `مخزون العدسات (Positive/Negative/Mix/SPH/CYL/B.N./PH.G): صفحات=${lensSummary.sheetCount} | مقاسات متوفرة=${lensSummary.stockedPowersCount} | إجمالي الوحدات=${lensSummary.totalUnits}${sheetDetails ? ` (${sheetDetails})` : ''}`,
      );
      const matchedStockedLenses = searchLensInventoryCells(extras.lensInventory, {
        query: queryClean,
        limit: extras.compact ? 10 : 20,
      });
      if (matchedStockedLenses.length > 0) {
        lines.push(
          `عدسات متوفرة في مخزن العدسات: ${matchedStockedLenses.map((l) => `${l.sheetName}(SPH ${l.sph}/CYL ${l.cyl}: ${l.qty}ق)`).join('، ')}`,
        );
      } else if (lensSummary.stockedPowersCount > 0) {
        const sampleStocked = searchLensInventoryCells(extras.lensInventory, {
          limit: extras.compact ? 6 : 10,
        });
        if (sampleStocked.length > 0) {
          lines.push(
            `لم تطابق استعلام البحث عدسات محددة؛ أعلى المقاسات المتوفرة حالياً: ${sampleStocked.map((l) => `${l.sheetName}(SPH ${l.sph}/CYL ${l.cyl}: ${l.qty}ق)`).join('، ')}`,
          );
        }
      }
      if (lowStockLenses.length > 0) {
        lines.push(
          `نواقص العدسات: ${lowStockLenses.map((l) => `${l.sheetName}(${l.sph}/${l.cyl}:${l.qty})`).join('، ')}`,
        );
      }
    }
  } else if (mentionsRxOrLens || isBroadOrAnalysis) {
    lines.push('مخزن العدسات: غير محمّل أو لا توجد صفحات عدسات ببيانات مضافة حالياً.');
  }

  const isFastFocused = hasQuery && !isBroadOrAnalysis && extras.speedMode !== 'balanced';
  const activeLimit = extras.compact ? 12 : isFastFocused ? 8 : MAX_ACTIVE_ORDERS;
  const deliveredLimit = extras.compact ? 3 : isFastFocused ? 2 : MAX_DELIVERED_ORDERS;
  const repairLimit = extras.compact ? 6 : isFastFocused ? 4 : MAX_REPAIRS;
  const lowStockLimit = extras.compact ? 5 : isFastFocused ? 4 : MAX_LOW_STOCK;
  const variantLimit = extras.compact ? 6 : isFastFocused ? 5 : MAX_VARIANTS;
  const movementLimit = extras.compact ? 4 : isFastFocused ? 3 : MAX_MOVEMENTS;
  const priceLimit = extras.compact ? 8 : isFastFocused ? 6 : MAX_PRICES;

  lines.push(
    '',
    'الطلبات النشطة ([id] الكود | الاسم | المرحلة | موعد التسليم | الكلي/المدفوع/الباقي ج.م | الإطار / العدسة | الاستخدام):',
  );

  const byUrgencyAndQuery = [...activeOrders].sort((a, b) => {
    if (queryTokens.length > 0) {
      const codeA = deriveTrackingCode(a);
      const codeB = deriveTrackingCode(b);
      const sA = scoreMatch(`${a.id} ${codeA} ${a.name} ${a.frame} ${a.lens}`, queryTokens);
      const sB = scoreMatch(`${b.id} ${codeB} ${b.name} ${b.frame} ${b.lens}`, queryTokens);
      if (sA !== sB) return sB - sA;
    }
    return (a.pickupDate || '9999').localeCompare(b.pickupDate || '9999');
  });

  for (const c of byUrgencyAndQuery.slice(0, activeLimit)) {
    const u = getPickupUrgency(c.pickupDate, c.delivered, now);
    const remaining = calculateRemaining(c.total, c.paid);
    const usage = c.usageType ? USAGE_TYPE_LABELS[c.usageType] : '';
    const code = deriveTrackingCode(c);
    const includeRx =
      mentionsRxOrLens ||
      (queryTokens.length > 0 && scoreMatch(`${c.id} ${code} ${c.name}`, queryTokens) > 0);
    const rx =
      includeRx && (c.r.some((v) => v && v !== '-') || c.l.some((v) => v && v !== '-'))
        ? `R(${c.r.join('/')}) L(${c.l.join('/')})`
        : '';
    lines.push(
      `- [id:${c.id}] ${code ? `#${code} ` : ''}${c.name} | ${getOrderStageLabel(c.status)}(${c.status >= 4 ? '4' : '0'}/4) | ${c.pickupDate || 'بدون موعد'}${u.label ? ` (${u.label})` : ''} | ${c.total}/${c.paid}/${remaining} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}${usage ? ` | ${usage}` : ''}${rx ? ` | ${rx}` : ''}`,
    );
  }
  if (activeOrders.length > activeLimit) {
    lines.push(`... و${activeOrders.length - activeLimit} طلب نشط آخر غير معروض`);
  }

  if (deliveredOrders.length > 0) {
    const scoredDelivered = deliveredOrders.map((c) => {
      const code = deriveTrackingCode(c);
      return {
        c,
        score:
          queryTokens.length > 0
            ? scoreMatch(`${c.id} ${code} ${c.name} ${c.frame} ${c.lens}`, queryTokens)
            : 0,
      };
    });
    const hasMatchedDelivered = scoredDelivered.some((item) => item.score > 0);
    if (!isFastFocused || hasMatchedDelivered) {
      lines.push('', 'أحدث الطلبات المُسلّمة ([id] الاسم | التاريخ | الكلي/المدفوع | الإطار / العدسة):');
      const recentDelivered = scoredDelivered
        .sort((a, b) => {
          if (a.score !== b.score) return b.score - a.score;
          return (b.c.date || '').localeCompare(a.c.date || '');
        })
        .slice(0, deliveredLimit)
        .map((item) => item.c);
      for (const c of recentDelivered) {
        const code = deriveTrackingCode(c);
        lines.push(
          `- [id:${c.id}] ${code ? `#${code} ` : ''}${c.name} | ${(c.date || '').slice(0, 10) || '-'} | ${c.total}/${c.paid} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}`,
        );
      }
    }
  }

  if (activeRepairs.length > 0 && (mentionsRepairs || queryTokens.length > 0)) {
    const scoredRepairs = activeRepairs.map((r) => ({
      r,
      score:
        queryTokens.length > 0
          ? scoreMatch(`${r.id} ${r.name} ${r.glassesType} ${r.weldingType}`, queryTokens)
          : 0,
    }));
    const relevantRepairs = mentionsRepairs
      ? scoredRepairs.sort((a, b) => b.score - a.score).map((x) => x.r)
      : scoredRepairs.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map((x) => x.r);

    if (relevantRepairs.length > 0) {
      lines.push('', 'التصليحات النشطة ([id] الاسم | المرحلة | موعد التسليم | التكلفة/المدفوع/الباقي | النوع):');
      for (const r of relevantRepairs.slice(0, repairLimit)) {
        const rem = calculateRemaining(r.cost, r.paid);
        lines.push(
          `- [id:${r.id}] ${r.name} | ${stage(REPAIR_STAGES, r.status)}(${r.status}/4) | ${r.pickupDate || 'بدون موعد'} | ${r.cost}/${r.paid}/${rem} | ${[r.glassesType, r.weldingType, r.notes].filter(Boolean).join(' / ') || '-'}`,
        );
      }
      if (relevantRepairs.length > repairLimit) {
        lines.push(`... و${relevantRepairs.length - repairLimit} تصليح آخر غير معروض`);
      }
    }
  }

  if (lowStock.length > 0 && mentionsInventory) {
    lines.push('', 'تنبيهات انخفاض المخزون (الموديل | اللون | الكمية المتبقية | السعر):');
    for (const v of lowStock.slice(0, lowStockLimit)) {
      lines.push(`- ${v.brand ? `${v.brand} ` : ''}${v.modelName} (${v.colorName || 'أساسي'}) | متبقي=${v.qty} | ${v.price} ج.م`);
    }
  }

  if (variants.length > 0 && mentionsInventory) {
    const inStock = variants
      .filter((v) => v.status === 'active' && v.qty > 0)
      .sort((a, b) => {
        if (queryTokens.length > 0) {
          const sA = scoreMatch(`${a.brand} ${a.modelName} ${a.sku} ${a.colorName}`, queryTokens);
          const sB = scoreMatch(`${b.brand} ${b.modelName} ${b.sku} ${b.colorName}`, queryTokens);
          if (sA !== sB) return sB - sA;
        }
        return 0;
      })
      .slice(0, variantLimit);
    if (inStock.length > 0) {
      lines.push('', 'عينة من مخزون الشمبرات المتاح (الموديل | SKU | اللون | المتاح | السعر):');
      for (const v of inStock) {
        lines.push(`- ${v.brand ? `${v.brand} ` : ''}${v.modelName} | ${v.sku} | ${v.colorName || '-'} | كمية=${v.qty} | ${v.price} ج.م`);
      }
    }
  }

  if (extras.movements && extras.movements.length > 0 && mentionsInventory) {
    const latestMovs = [...extras.movements]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, movementLimit);
    lines.push('', 'أحدث حركات المخزون:');
    for (const m of latestMovs) {
      lines.push(
        `- ${new Date(m.createdAtMs).toISOString().slice(0, 10)} | ${m.modelName} (${m.colorName || '-'}) | ${m.type} (${m.delta > 0 ? `+${m.delta}` : m.delta}) | بعد=${m.qtyAfter}`,
      );
    }
  }

  if (priceItems.length > 0 && mentionsPrices) {
    lines.push('', 'قائمة الأسعار (الفئة | الصنف | السعر ج.م):');
    for (const p of priceItems.slice(0, priceLimit)) {
      lines.push(`- ${PRICE_CATEGORY_LABELS[p.category] || p.category} | ${p.name} | ${p.price} ج.م${p.notes ? ` (${p.notes})` : ''}`);
    }
  }

  if (pendingAdjustments.length > 0 && (!hasQuery || isBroadOrAnalysis)) {
    lines.push('', 'طلبات ضبط/تعديل معلقة من التقييمات:');
    for (const f of pendingAdjustments.slice(0, 10)) {
      lines.push(`- ${f.customerName}: ${f.adjustmentDetails || f.comment || 'يحتاج ضبط'}`);
    }
  }

  return lines.join('\n');
}
