import { ORDER_STAGES, REPAIR_STAGES } from '../types/optics';
import type { CustomerRecord, RepairRecord } from '../types/optics';
import { calculateRemaining, getPickupUrgency } from './optics';

const MAX_ORDERS = 80;
const MAX_REPAIRS = 50;

const stage = (list: readonly string[], i: number) => list[Math.min(Math.max(i, 0), list.length - 1)] ?? '';

/**
 * ملخص نصي مضغوط لحالة المحل يُرسل مع كل سؤال للمساعد.
 * لا يتضمن أرقام الهواتف ولا روشتات النظر؛ فقط ما يلزم للإجابة عن المتابعة والأرصدة.
 */
export function buildAssistantContext(
  shopName: string,
  customers: CustomerRecord[],
  repairs: RepairRecord[],
): string {
  const now = new Date();
  const activeOrders = customers.filter((c) => !c.delivered);
  const activeRepairs = repairs.filter((r) => !r.delivered);
  const lines: string[] = [
    `المحل: ${shopName || 'Mido Optics'} | تاريخ اليوم: ${now.toISOString().slice(0, 10)}`,
    `طلبات نشطة: ${activeOrders.length} | طلبات مسلّمة: ${customers.length - activeOrders.length} | تصليحات نشطة: ${activeRepairs.length}`,
    '',
    'الطلبات النشطة (الاسم | المرحلة | موعد التسليم | الكلي/المدفوع/الباقي ج.م | الإطار / العدسة):',
  ];

  const byUrgency = [...activeOrders].sort((a, b) => (a.pickupDate || '9999').localeCompare(b.pickupDate || '9999'));
  for (const c of byUrgency.slice(0, MAX_ORDERS)) {
    const u = getPickupUrgency(c.pickupDate, c.delivered, now);
    const remaining = calculateRemaining(c.total, c.paid);
    lines.push(
      `- ${c.name} | ${stage(ORDER_STAGES, c.status)} | ${c.pickupDate || 'بدون موعد'}${u.label ? ` (${u.label})` : ''} | ${c.total}/${c.paid}/${remaining} | ${[c.frame, c.lens].filter(Boolean).join(' / ') || '-'}`,
    );
  }
  if (activeOrders.length > MAX_ORDERS) lines.push(`... و${activeOrders.length - MAX_ORDERS} طلب آخر غير معروض`);

  lines.push('', 'التصليحات النشطة (الاسم | المرحلة | موعد التسليم | التكلفة/المدفوع | النوع):');
  for (const r of activeRepairs.slice(0, MAX_REPAIRS)) {
    lines.push(
      `- ${r.name} | ${stage(REPAIR_STAGES, r.status)} | ${r.pickupDate || 'بدون موعد'} | ${r.cost}/${r.paid} | ${[r.glassesType, r.weldingType].filter(Boolean).join(' / ') || '-'}`,
    );
  }
  if (activeRepairs.length > MAX_REPAIRS) lines.push(`... و${activeRepairs.length - MAX_REPAIRS} تصليح آخر غير معروض`);

  return lines.join('\n');
}
