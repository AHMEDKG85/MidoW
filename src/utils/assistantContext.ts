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
}

/**
 * ملخص عملي مضغوط لحالة المحل يُرسل مع كل سؤال للمساعد.
 * يتضمن المعرفات [id:...] والعدسات وحركات المخزون دون إرسال أرقام الهواتف الحساسة للنموذج.
 */
export function buildAssistantContext(
  shopName: string,
  customers: CustomerRecord[],
  repairs: RepairRecord[],
  extras: AssistantContextExtras = {},
): string {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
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
  const lowStockLenses = searchLensInventoryCells(extras.lensInventory, {
    onlyLowStock: true,
    limit: 10,
  });

  const lines: string[] = [
    `المحل: ${shopName || 'Mido Optics'} | تاريخ اليوم: ${todayIso}`,
    `الملخص: طلبات نشطة=${activeOrders.length} (جاهز للاستلام=${readyOrders.length}، متأخر=${overdueOrders.length}، باقي مستحق=${totalActiveRemaining} ج.م) | طلبات مسلّمة=${deliveredOrders.length} | تصليحات نشطة=${activeRepairs.length} (باقي=${totalRepairRemaining} ج.م) | نواقص مخزون=${lowStock.length} | طلبات ضبط معلقة=${pendingAdjustments.length}`,
    `مبيعات اليوم (${todayIso}): ${todayCustomers.length} فاتورة بإجمالي ${todayRevenue} ج.م${lastAddedCustomer ? ` | آخر عميل مضاف: [id:${lastAddedCustomer.id}] ${lastAddedCustomer.name} (${lastAddedCustomer.total} ج.م)` : ''}`,
    `تحليلات الأداء والسوق: إجمالي الفواتير=${allCustomersCount} (مبيعات=${totalSales} ج.م، تحصيل=${collectionPct}%، متوسط الفاتورة=${avgTicket} ج.م) | هذا الشهر(${thisMonthKey})=${thisMonthOrders} طلب/${thisMonthRevenue} ج.م مقابل الشهر السابق(${prevMonthKey})=${prevMonthOrders} طلب/${prevMonthRevenue} ج.م | عملاء متكررون=${repeatCustomers}/${uniqueCustomers} | تصليحات إجمالية=${repairs.length} (${totalRepairSales} ج.م)`,
    `الطلب حسب النوع: مسافات=${usageCounts.distance}، قراءة=${usageCounts.reading}، مسافات+قراءة=${usageCounts.distance_reading}${topFrames.length ? ` | أكثر الشمبرات طلباً: ${topFrames.join('، ')}` : ''}${topLenses.length ? ` | أكثر العدسات طلباً: ${topLenses.join('، ')}` : ''}`,
    `المخزون والتقييمات: أصناف منتهية=${outOfStockVariants} | أصناف بكميات كبيرة للترويج=${highStockVariants.join('، ') || 'لا يوجد'}${feedbacks.length ? ` | تقييمات(${feedbacks.length}): خدمة=${avgServiceRating}/5، نظارة=${avgGlassesRating}/5` : ' | لا توجد تقييمات مسجلة بعد'}`,
  ];

  if (extras.lensInventory && lensSummary.sheetCount > 0) {
    const sheetDetails = extras.lensInventory.sheetOrder
      .map((id) => {
        const s = extras.lensInventory?.sheets[id];
        if (!s) return '';
        const pol = detectSheetPolarity(id, s.name);
        const units = Object.values(s.q || {}).reduce((acc, q) => acc + Math.max(0, Number(q) || 0), 0);
        return `${s.name}[${pol}]: ${units}ق`;
      })
      .filter(Boolean)
      .join(' | ');
    lines.push(
      `مخزون العدسات (Positive/Negative/Mix/SPH/CYL/B.N./PH.G): صفحات=${lensSummary.sheetCount} | مقاسات متوفرة=${lensSummary.stockedPowersCount} | إجمالي الوحدات=${lensSummary.totalUnits}${sheetDetails ? ` (${sheetDetails})` : ''}`,
    );
    if (lowStockLenses.length > 0) {
      lines.push(
        `نواقص العدسات: ${lowStockLenses.map((l) => `${l.sheetName}(${l.sph}/${l.cyl}:${l.qty})`).join('، ')}`,
      );
    }
  }

  lines.push(
    '',
    'الطلبات النشطة ([id] الكود | الاسم | المرحلة | موعد التسليم | الكلي/المدفوع/الباقي ج.م | الإطار / العدسة | الاستخدام):',
  );

  const byUrgency = [...activeOrders].sort((a, b) =>
    (a.pickupDate || '9999').localeCompare(b.pickupDate || '9999'),
  );
  for (const c of byUrgency.slice(0, MAX_ACTIVE_ORDERS)) {
    const u = getPickupUrgency(c.pickupDate, c.delivered, now);
    const remaining = calculateRemaining(c.total, c.paid);
    const usage = c.usageType ? USAGE_TYPE_LABELS[c.usageType] : '';
    const rx =
      c.r.some((v) => v && v !== '-') || c.l.some((v) => v && v !== '-')
        ? `R(${c.r.join('/')}) L(${c.l.join('/')})`
        : '';
    const code = deriveTrackingCode(c);
    lines.push(
      `- [id:${c.id}] ${code ? `#${code} ` : ''}${c.name} | ${getOrderStageLabel(c.status)}(${c.status >= 4 ? '4' : '0'}/4) | ${c.pickupDate || 'بدون موعد'}${u.label ? ` (${u.label})` : ''} | ${c.total}/${c.paid}/${remaining} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}${usage ? ` | ${usage}` : ''}${rx ? ` | ${rx}` : ''}`,
    );
  }
  if (activeOrders.length > MAX_ACTIVE_ORDERS) {
    lines.push(`... و${activeOrders.length - MAX_ACTIVE_ORDERS} طلب نشط آخر غير معروض`);
  }

  if (deliveredOrders.length > 0) {
    lines.push('', 'أحدث الطلبات المُسلّمة ([id] الاسم | التاريخ | الكلي/المدفوع | الإطار / العدسة):');
    const recentDelivered = [...deliveredOrders]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, MAX_DELIVERED_ORDERS);
    for (const c of recentDelivered) {
      const code = deriveTrackingCode(c);
      lines.push(
        `- [id:${c.id}] ${code ? `#${code} ` : ''}${c.name} | ${(c.date || '').slice(0, 10) || '-'} | ${c.total}/${c.paid} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}`,
      );
    }
  }

  lines.push('', 'التصليحات النشطة ([id] الاسم | المرحلة | موعد التسليم | التكلفة/المدفوع/الباقي | النوع):');
  for (const r of activeRepairs.slice(0, MAX_REPAIRS)) {
    const rem = calculateRemaining(r.cost, r.paid);
    lines.push(
      `- [id:${r.id}] ${r.name} | ${stage(REPAIR_STAGES, r.status)}(${r.status}/4) | ${r.pickupDate || 'بدون موعد'} | ${r.cost}/${r.paid}/${rem} | ${[r.glassesType, r.weldingType, r.notes].filter(Boolean).join(' / ') || '-'}`,
    );
  }
  if (activeRepairs.length > MAX_REPAIRS) {
    lines.push(`... و${activeRepairs.length - MAX_REPAIRS} تصليح آخر غير معروض`);
  }

  if (lowStock.length > 0) {
    lines.push('', 'تنبيهات انخفاض المخزون (الموديل | اللون | الكمية المتبقية | السعر):');
    for (const v of lowStock.slice(0, MAX_LOW_STOCK)) {
      lines.push(`- ${v.brand ? `${v.brand} ` : ''}${v.modelName} (${v.colorName || 'أساسي'}) | متبقي=${v.qty} | ${v.price} ج.م`);
    }
  }

  if (variants.length > 0) {
    const inStock = variants.filter((v) => v.status === 'active' && v.qty > 0).slice(0, MAX_VARIANTS);
    if (inStock.length > 0) {
      lines.push('', 'عينة من مخزون الشمبرات المتاح (الموديل | SKU | اللون | المتاح | السعر):');
      for (const v of inStock) {
        lines.push(`- ${v.brand ? `${v.brand} ` : ''}${v.modelName} | ${v.sku} | ${v.colorName || '-'} | كمية=${v.qty} | ${v.price} ج.م`);
      }
    }
  }

  if (extras.movements && extras.movements.length > 0) {
    const latestMovs = [...extras.movements]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, MAX_MOVEMENTS);
    lines.push('', 'أحدث حركات المخزون:');
    for (const m of latestMovs) {
      lines.push(
        `- ${new Date(m.createdAtMs).toISOString().slice(0, 10)} | ${m.modelName} (${m.colorName || '-'}) | ${m.type} (${m.delta > 0 ? `+${m.delta}` : m.delta}) | بعد=${m.qtyAfter}`,
      );
    }
  }

  if (priceItems.length > 0) {
    lines.push('', 'قائمة الأسعار (الفئة | الصنف | السعر ج.م):');
    for (const p of priceItems.slice(0, MAX_PRICES)) {
      lines.push(`- ${PRICE_CATEGORY_LABELS[p.category] || p.category} | ${p.name} | ${p.price} ج.م${p.notes ? ` (${p.notes})` : ''}`);
    }
  }

  if (pendingAdjustments.length > 0) {
    lines.push('', 'طلبات ضبط/تعديل معلقة من التقييمات:');
    for (const f of pendingAdjustments.slice(0, 15)) {
      lines.push(`- ${f.customerName}: ${f.adjustmentDetails || f.comment || 'يحتاج ضبط'}`);
    }
  }

  return lines.join('\n');
}
