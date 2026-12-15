import {
  ORDER_STAGES,
  PRICE_CATEGORY_LABELS,
  REPAIR_STAGES,
  USAGE_TYPE_LABELS,
} from '../types/optics';
import type {
  CustomerRecord,
  OrderFeedbackRecord,
  PriceItem,
  RepairRecord,
} from '../types/optics';
import type { InvVariant } from '../inventory/types';
import { calculateRemaining, getPickupUrgency } from './optics';

const MAX_ACTIVE_ORDERS = 70;
const MAX_DELIVERED_ORDERS = 15;
const MAX_REPAIRS = 45;
const MAX_LOW_STOCK = 25;
const MAX_VARIANTS = 35;
const MAX_PRICES = 40;

const stage = (list: readonly string[], i: number) =>
  list[Math.min(Math.max(i, 0), list.length - 1)] ?? '';

export interface AssistantContextExtras {
  priceItems?: PriceItem[];
  variants?: InvVariant[];
  lowStockAlerts?: InvVariant[];
  orderFeedbacks?: OrderFeedbackRecord[];
}

/**
 * ملخص عملي مضغوط لحالة المحل يُرسل مع كل سؤال للمساعد.
 * يتضمن المعرفات [id:...] لربط الاقتراحات ورسائل واتساب بالعميل الصحيح في الواجهة،
 * دون إرسال أرقام الهواتف الحساسة للنموذج.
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
  const pendingAdjustments = (extras.orderFeedbacks ?? []).filter(
    (f) => f.needsAdjustment && f.adjustmentStatus === 'pending',
  );

  const lines: string[] = [
    `المحل: ${shopName || 'Mido Optics'} | تاريخ اليوم: ${todayIso}`,
    `الملخص: طلبات نشطة=${activeOrders.length} (جاهز للاستلام=${readyOrders.length}، متأخر=${overdueOrders.length}، باقي مستحق=${totalActiveRemaining} ج.م) | طلبات مسلّمة=${deliveredOrders.length} | تصليحات نشطة=${activeRepairs.length} (باقي=${totalRepairRemaining} ج.م) | نواقص مخزون=${lowStock.length} | طلبات ضبط معلقة=${pendingAdjustments.length}`,
    '',
    'الطلبات النشطة ([id] الاسم | المرحلة(رقم/5) | موعد التسليم | الكلي/المدفوع/الباقي ج.م | الإطار / العدسة | الاستخدام):',
  ];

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
    lines.push(
      `- [id:${c.id}] ${c.name} | ${stage(ORDER_STAGES, c.status)}(${c.status}/4) | ${c.pickupDate || 'بدون موعد'}${u.label ? ` (${u.label})` : ''} | ${c.total}/${c.paid}/${remaining} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}${usage ? ` | ${usage}` : ''}${rx ? ` | ${rx}` : ''}`,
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
      lines.push(
        `- [id:${c.id}] ${c.name} | ${(c.date || '').slice(0, 10) || '-'} | ${c.total}/${c.paid} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}`,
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
