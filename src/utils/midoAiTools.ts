import type { InvBranch, InvCategory, InvMovement, InvVariant } from '../inventory/types';
import type {
  CustomerRecord,
  LensInventorySnapshot,
  NavPage,
  PriceItem,
  RepairRecord,
} from '../types/optics';
import type { LensMissingOrder } from './lensOrders';
import { calculateRemaining, getOrderStageLabel } from './optics';
import { buildBusinessIntelligence, searchLensInventoryCells } from './midoAiBi';
import {
  CLIENT_MUTATION_ACTION_TYPES,
  type AssistantSuggestedAction,
  type PendingConfirmationItem,
} from './midoAiTypes';
import { deriveTrackingCode } from './trackingSync';

export interface MidoRouteEntry {
  id: NavPage;
  labelAr: string;
  labelEn: string;
  aliases: string[];
}

export const MIDO_ROUTE_REGISTRY: MidoRouteEntry[] = [
  { id: 'customers', labelAr: 'العملاء والفواتير', labelEn: 'Customers & Invoices', aliases: ['customers', 'home', 'العملاء', 'الرئيسية', 'الفواتير', 'الزباين'] },
  { id: 'orders', labelAr: 'متابعة وواتساب الطلبات', labelEn: 'Orders & WhatsApp', aliases: ['orders', 'الطلبات', 'واتساب', 'متابعة'] },
  { id: 'inventory', labelAr: 'المخزون', labelEn: 'Inventory', aliases: ['inventory', 'stock', 'المخزون', 'المخزن', 'الشمبرات', 'الإطارات'] },
  { id: 'lens-inventory', labelAr: 'مخزن العدسات', labelEn: 'Lens Inventory', aliases: ['lens-inventory', 'lenses', 'lens inventory', 'مخزن العدسات', 'مخزن عدسات', 'صفحة العدسات', 'صفحة مخزن العدسات', 'العدسات', 'عدسات', 'جرد العدسات'] },
  { id: 'repairs', labelAr: 'التصليحات واللحام', labelEn: 'Repairs', aliases: ['repairs', 'التصليحات', 'اللحام'] },
  { id: 'repair-orders', labelAr: 'واتساب التصليحات', labelEn: 'Repair WhatsApp', aliases: ['repair-orders', 'واتساب التصليحات'] },
  { id: 'archive', labelAr: 'الأرشيف', labelEn: 'Archive', aliases: ['archive', 'الأرشيف'] },
  { id: 'prices', labelAr: 'قائمة الأسعار', labelEn: 'Price List', aliases: ['prices', 'الأسعار'] },
  { id: 'stats', labelAr: 'الإحصائيات والتقارير', labelEn: 'Reports & Stats', aliases: ['stats', 'reports', 'الإحصائيات', 'التقارير'] },
  { id: 'settings', labelAr: 'الإعدادات', labelEn: 'Settings', aliases: ['settings', 'الإعدادات'] },
  { id: 'sync-status', labelAr: 'حالة المزامنة', labelEn: 'Sync Status', aliases: ['sync-status', 'sync', 'المزامنة'] },
];

const VALID_NAV_SET = new Set<string>(MIDO_ROUTE_REGISTRY.map((r) => r.id));

export function resolveRegisteredRoute(rawPage: string): NavPage | null {
  const clean = String(rawPage || '').trim().toLowerCase();
  if (!clean) return null;
  if (VALID_NAV_SET.has(clean)) return clean as NavPage;
  const matched = MIDO_ROUTE_REGISTRY.find((r) =>
    r.aliases.some((a) => a.toLowerCase() === clean),
  );
  return matched ? matched.id : null;
}

export function isConfirmationRequiredAction(action: AssistantSuggestedAction): boolean {
  return CLIENT_MUTATION_ACTION_TYPES.has(action.type) || Boolean(action.requiresConfirmation);
}

export function buildConfirmationSummary(
  action: AssistantSuggestedAction,
  customers: CustomerRecord[],
  lang: 'ar' | 'en' = 'ar',
): PendingConfirmationItem {
  const lines: Array<{ label: string; value: string }> = [];
  const p = action.payload || {};
  const matchedCustomer = action.recordId
    ? customers.find((c) => c.id === action.recordId)
    : p.name
      ? customers.find((c) => c.name.toLowerCase().includes(p.name!.toLowerCase()))
      : undefined;

  if (action.type === 'create_customer') {
    if (p.name) lines.push({ label: lang === 'en' ? 'Customer Name' : 'اسم العميل', value: p.name });
    if (p.phone) lines.push({ label: lang === 'en' ? 'Phone' : 'الهاتف', value: p.phone });
    if (p.frame) lines.push({ label: lang === 'en' ? 'Frame' : 'الإطار', value: p.frame });
    if (p.lens) lines.push({ label: lang === 'en' ? 'Lens' : 'العدسة', value: p.lens });
    if (p.total !== undefined) lines.push({ label: lang === 'en' ? 'Total' : 'الإجمالي', value: `${p.total} ج.م` });
    if (p.paid !== undefined) lines.push({ label: lang === 'en' ? 'Paid' : 'المدفوع', value: `${p.paid} ج.م` });
    if (p.pickupDate) lines.push({ label: lang === 'en' ? 'Pickup Date' : 'موعد التسليم', value: p.pickupDate });
  } else if (action.type === 'update_customer_phone') {
    lines.push({
      label: lang === 'en' ? 'Customer' : 'العميل',
      value: matchedCustomer?.name || p.name || action.recordId,
    });
    if (matchedCustomer?.phone) {
      lines.push({ label: lang === 'en' ? 'Current Phone' : 'الهاتف الحالي', value: matchedCustomer.phone });
    }
    if (p.phone) {
      lines.push({ label: lang === 'en' ? 'New Phone' : 'الهاتف الجديد', value: p.phone });
    }
  } else if (action.type === 'update_customer') {
    lines.push({
      label: lang === 'en' ? 'Customer' : 'العميل',
      value: matchedCustomer?.name || p.name || action.recordId,
    });
    if (p.phone) lines.push({ label: lang === 'en' ? 'Phone' : 'الهاتف', value: p.phone });
    if (p.frame) lines.push({ label: lang === 'en' ? 'Frame' : 'الإطار', value: p.frame });
    if (p.lens) lines.push({ label: lang === 'en' ? 'Lens' : 'العدسة', value: p.lens });
    if (p.total !== undefined) lines.push({ label: lang === 'en' ? 'Total' : 'الإجمالي', value: `${p.total} ج.م` });
    if (p.paid !== undefined) lines.push({ label: lang === 'en' ? 'Paid' : 'المدفوع', value: `${p.paid} ج.م` });
    if (p.pickupDate) lines.push({ label: lang === 'en' ? 'Pickup Date' : 'موعد التسليم', value: p.pickupDate });
    if (p.birthday) lines.push({ label: lang === 'en' ? 'Birthday' : 'تاريخ الميلاد', value: p.birthday });
  } else if (action.type === 'delete_customer') {
    lines.push({
      label: lang === 'en' ? 'Delete Customer Order' : 'حذف طلب/فاتورة العميل',
      value: matchedCustomer?.name || p.name || action.recordId,
    });
    if (matchedCustomer) {
      lines.push({
        label: lang === 'en' ? 'Invoice Total' : 'إجمالي الفاتورة',
        value: `${matchedCustomer.total} ج.م`,
      });
    }
    lines.push({
      label: lang === 'en' ? 'Warning' : 'تنبيه',
      value: lang === 'en' ? 'This permanently deletes the order.' : 'سيتم حذف الطلب واستعادة أي عدسات مخصومة.',
    });
  } else if (action.type === 'restore_customer_order') {
    lines.push({
      label: lang === 'en' ? 'Restore Order' : 'استعادة الطلب من الأرشيف',
      value: matchedCustomer?.name || p.name || action.recordId,
    });
  } else if (action.type === 'create_inventory_product') {
    if (p.name || p.frame) lines.push({ label: lang === 'en' ? 'Model' : 'الموديل', value: p.name || p.frame || '' });
    if (p.brand) lines.push({ label: lang === 'en' ? 'Brand' : 'الماركة', value: p.brand });
    if (p.colorName) lines.push({ label: lang === 'en' ? 'Color' : 'اللون', value: p.colorName });
    if (p.qty !== undefined) lines.push({ label: lang === 'en' ? 'Quantity' : 'الكمية', value: String(p.qty) });
    if (p.total !== undefined) lines.push({ label: lang === 'en' ? 'Price' : 'السعر', value: `${p.total} ج.م` });
  } else if (action.type === 'update_inventory_product') {
    lines.push({
      label: lang === 'en' ? 'Product' : 'المنتج',
      value: p.name || p.frame || p.modelId || p.variantId || action.recordId,
    });
    if (p.brand) lines.push({ label: lang === 'en' ? 'Brand' : 'الماركة', value: p.brand });
    if (p.colorName) lines.push({ label: lang === 'en' ? 'Color' : 'اللون', value: p.colorName });
    if (p.total !== undefined) lines.push({ label: lang === 'en' ? 'Price' : 'السعر', value: `${p.total} ج.م` });
    if (p.lowStockThreshold !== undefined) {
      lines.push({ label: lang === 'en' ? 'Low Stock Threshold' : 'حد التنبيه', value: String(p.lowStockThreshold) });
    }
  } else if (action.type === 'adjust_inventory_stock') {
    lines.push({
      label: lang === 'en' ? 'Frame / Variant' : 'الموديل / اللون',
      value: p.name || p.frame || p.variantId || action.recordId,
    });
    if (p.delta !== undefined) {
      lines.push({
        label: lang === 'en' ? 'Change' : 'التعديل',
        value: `${p.delta > 0 ? `+${p.delta}` : p.delta} ${lang === 'en' ? 'pcs' : 'قطعة'}`,
      });
    } else if (p.qty !== undefined) {
      lines.push({
        label: lang === 'en' ? 'Set Qty To' : 'تعيين الكمية إلى',
        value: `${p.qty} ${lang === 'en' ? 'pcs' : 'قطعة'}`,
      });
    }
    if (p.branchName) lines.push({ label: lang === 'en' ? 'Branch' : 'الفرع', value: p.branchName });
    if (p.notes) lines.push({ label: lang === 'en' ? 'Reason' : 'السبب', value: p.notes });
  } else if (action.type === 'delete_inventory_product') {
    lines.push({
      label: lang === 'en' ? 'Delete from Inventory' : 'حذف من مخزن الشمبرات',
      value: p.name || p.frame || p.variantId || p.modelId || action.recordId,
    });
    lines.push({
      label: lang === 'en' ? 'Scope' : 'النطاق',
      value:
        p.deleteTarget === 'model'
          ? lang === 'en'
            ? 'Entire model'
            : 'الموديل بالكامل'
          : lang === 'en'
            ? 'Selected color/variant'
            : 'اللون / الصنف المحدد',
    });
  } else if (action.type === 'add_inventory_branch') {
    lines.push({ label: lang === 'en' ? 'New Branch' : 'الفرع الجديد', value: p.branchName || p.name || '' });
    if (p.branchCode) lines.push({ label: lang === 'en' ? 'Code' : 'الكود', value: p.branchCode });
    if (p.phone) lines.push({ label: lang === 'en' ? 'Phone' : 'الهاتف', value: p.phone });
  } else if (action.type === 'delete_inventory_branch') {
    lines.push({
      label: lang === 'en' ? 'Delete Branch' : 'حذف الفرع',
      value: p.branchName || p.branchId || action.recordId,
    });
  } else if (action.type === 'add_inventory_category') {
    lines.push({ label: lang === 'en' ? 'New Category' : 'التصنيف الجديد', value: p.categoryName || p.name || '' });
  } else if (action.type === 'adjust_lens_stock') {
    if (p.sheetName || p.sheetId) {
      lines.push({ label: lang === 'en' ? 'Lens Sheet' : 'نوع العدسة', value: p.sheetName || p.sheetId || '' });
    }
    lines.push({
      label: lang === 'en' ? 'Power (SPH / CYL)' : 'المقاس (SPH / CYL)',
      value: `${p.sph || '0.00'} / ${p.cyl || '0.00'}`,
    });
    if (p.delta !== undefined) {
      lines.push({
        label: lang === 'en' ? 'Change' : 'التعديل',
        value: `${p.delta > 0 ? `+${p.delta}` : p.delta} ${lang === 'en' ? 'pcs' : 'عدسة'}`,
      });
    } else if (p.qty !== undefined) {
      lines.push({
        label: lang === 'en' ? 'Set Qty To' : 'تعيين الرصيد إلى',
        value: `${p.qty} ${lang === 'en' ? 'pcs' : 'عدسة'}`,
      });
    }
  } else if (action.type === 'deliver_customer' || action.type === 'advance_stage') {
    lines.push({
      label: lang === 'en' ? 'Customer / Invoice' : 'العميل / الفاتورة',
      value: matchedCustomer?.name || action.recordId,
    });
    if (matchedCustomer) {
      const rem = calculateRemaining(matchedCustomer.total, matchedCustomer.paid);
      lines.push({
        label: lang === 'en' ? 'Total / Paid / Remaining' : 'الكلي / المدفوع / الباقي',
        value: `${matchedCustomer.total} / ${matchedCustomer.paid} / ${rem} ج.م`,
      });
    }
    lines.push({
      label: lang === 'en' ? 'Operation' : 'العملية',
      value:
        action.type === 'deliver_customer'
          ? lang === 'en'
            ? 'Mark as Delivered'
            : 'تأكيد تسليم النظارة للعميل'
          : `${lang === 'en' ? 'Move to stage' : 'تحديث المرحلة إلى'}: ${getOrderStageLabel(action.nextStage)}`,
    });
  } else if (action.type === 'create_repair' || action.type === 'update_repair') {
    if (p.name) lines.push({ label: lang === 'en' ? 'Customer' : 'العميل', value: p.name });
    if (p.glassesType || p.weldingType) {
      lines.push({
        label: lang === 'en' ? 'Repair Details' : 'التفاصيل',
        value: [p.glassesType, p.weldingType].filter(Boolean).join(' — '),
      });
    }
    if (p.total !== undefined) lines.push({ label: lang === 'en' ? 'Cost' : 'التكلفة', value: `${p.total} ج.م` });
    if (p.paid !== undefined) lines.push({ label: lang === 'en' ? 'Paid' : 'المدفوع', value: `${p.paid} ج.م` });
    if (p.pickupDate) lines.push({ label: lang === 'en' ? 'Pickup Date' : 'موعد التسليم', value: p.pickupDate });
  } else if (action.type === 'delete_repair') {
    lines.push({
      label: lang === 'en' ? 'Delete Repair' : 'حذف التصليح',
      value: p.name || action.recordId,
    });
  } else if (action.type === 'restore_repair_order') {
    lines.push({
      label: lang === 'en' ? 'Restore Repair' : 'استعادة التصليح من الأرشيف',
      value: p.name || action.recordId,
    });
  } else if (action.type === 'add_price_item' || action.type === 'update_price_item') {
    if (p.name) lines.push({ label: lang === 'en' ? 'Item' : 'الصنف', value: p.name });
    if (p.total !== undefined) lines.push({ label: lang === 'en' ? 'Price' : 'السعر', value: `${p.total} ج.م` });
    if (p.category) lines.push({ label: lang === 'en' ? 'Category' : 'الفئة', value: p.category });
  } else if (action.type === 'delete_price_item') {
    lines.push({
      label: lang === 'en' ? 'Delete Price Item' : 'حذف صنف من قائمة الأسعار',
      value: p.name || action.recordId,
    });
  } else if (action.type === 'update_settings') {
    if (p.shopName) lines.push({ label: lang === 'en' ? 'Shop Name' : 'اسم المحل', value: p.shopName });
    if (p.phone) lines.push({ label: lang === 'en' ? 'Phone' : 'الهاتف', value: p.phone });
    if (p.address) lines.push({ label: lang === 'en' ? 'Address' : 'العنوان', value: p.address });
    if (p.publicBaseUrl) lines.push({ label: lang === 'en' ? 'Tracking URL' : 'رابط التتبع', value: p.publicBaseUrl });
    if (p.uiLanguage) {
      lines.push({
        label: lang === 'en' ? 'Language' : 'اللغة',
        value: p.uiLanguage === 'en' ? 'English' : 'العربية',
      });
    }
    if (typeof p.autoWhatsApp === 'boolean') {
      lines.push({
        label: lang === 'en' ? 'Auto WhatsApp' : 'واتساب تلقائي',
        value: p.autoWhatsApp ? (lang === 'en' ? 'Enabled' : 'مفعّل') : lang === 'en' ? 'Disabled' : 'معطّل',
      });
    }
  } else {
    lines.push({ label: lang === 'en' ? 'Action' : 'الإجراء', value: action.label });
    if (action.recordId) lines.push({ label: 'ID', value: action.recordId });
  }

  return {
    id: `conf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    action,
    title: action.label,
    summaryLines: lines,
    createdAtMs: Date.now(),
  };
}

export interface MidoReadToolInput {
  operation: string;
  query?: string;
  recordId?: string;
  sph?: string;
  cyl?: string;
  polarity?: 'plus' | 'minus' | 'mix' | 'any';
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  priceItems?: PriceItem[];
  variants: InvVariant[];
  branches?: InvBranch[];
  categories?: InvCategory[];
  movements?: InvMovement[];
  lensInventory?: LensInventorySnapshot | null;
  missingLensOrders?: LensMissingOrder[];
}

export function executeMidoReadTool(input: MidoReadToolInput): {
  ok: boolean;
  summaryText: string;
  matchedRecordId?: string;
  data?: Record<string, unknown>;
} {
  const q = String(input.query || '').trim().toLowerCase();
  const op = input.operation;

  if (op === 'search_customers') {
    const matches = input.customers
      .filter((c) => {
        if (!q) return true;
        const code = deriveTrackingCode(c).toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').includes(q) ||
          code.includes(q) ||
          (c.frame || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 10);

    if (matches.length === 0) {
      return { ok: true, summaryText: q ? `لم يتم العثور على عملاء مطابقين لـ "${input.query}".` : 'لا يوجد عملاء مسجلون بعد.', data: { count: 0, customers: [] } };
    }
    const text = matches
      .map(
        (c) =>
          `• [id:${c.id}] ${c.name} | هاتف: ${c.phone || '-'} | ${c.delivered ? 'تم التسليم' : getOrderStageLabel(c.status)} | الإجمالي ${c.total} / الباقي ${calculateRemaining(c.total, c.paid)} ج.م`,
      )
      .join('\n');
    return {
      ok: true,
      matchedRecordId: matches[0].id,
      summaryText: `نتائج البحث عن العملاء (${matches.length}):\n${text}`,
      data: {
        count: matches.length,
        customers: matches.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          frame: c.frame,
          lens: c.lens,
          total: c.total,
          paid: c.paid,
          remaining: calculateRemaining(c.total, c.paid),
          delivered: c.delivered,
          trackingCode: deriveTrackingCode(c),
        })),
      },
    };
  }

  if (op === 'get_last_customer') {
    if (input.customers.length === 0) {
      return { ok: true, summaryText: 'لا يوجد عملاء مسجلون حالياً.' };
    }
    const sorted = [...input.customers].sort(
      (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0),
    );
    const last = sorted[0];
    return {
      ok: true,
      matchedRecordId: last.id,
      summaryText: `آخر عميل مضاف: ${last.name} | الهاتف: ${last.phone || '-'} | الإطار: ${last.frame || '-'} | العدسة: ${last.lens || '-'} | الإجمالي: ${last.total} ج.م | المدفوع: ${last.paid} ج.م | الباقي: ${calculateRemaining(last.total, last.paid)} ج.م`,
      data: { customer: { id: last.id, name: last.name, phone: last.phone, frame: last.frame, lens: last.lens, total: last.total, paid: last.paid, date: last.date } },
    };
  }

  if (op === 'get_customer_history') {
    const target = input.recordId
      ? input.customers.find((c) => c.id === input.recordId)
      : input.customers.find((c) => c.name.toLowerCase().includes(q) || (c.phone || '').includes(q));
    if (!target) {
      return { ok: false, summaryText: 'لم يتم العثور على العميل المطلوب لعرض تاريخ مشترياته.' };
    }
    const history = input.customers.filter(
      (c) =>
        (target.customerProfileId && c.customerProfileId === target.customerProfileId) ||
        (target.phone && c.phone === target.phone) ||
        c.name.trim().toLowerCase() === target.name.trim().toLowerCase(),
    );
    const totalSpent = history.reduce((s, c) => s + (Number(c.total) || 0), 0);
    const lines = history
      .slice(0, 10)
      .map(
        (h) =>
          `• ${(h.date || '').slice(0, 10) || '-'} | ${h.frame || '-'} / ${h.lens || '-'} | ${h.total} ج.م (${h.delivered ? 'مُسلّم' : 'نشط'})`,
      )
      .join('\n');
    return {
      ok: true,
      matchedRecordId: target.id,
      summaryText: `تاريخ مشتريات "${target.name}" (${history.length} فواتير، إجمالي ${totalSpent} ج.م):\n${lines}`,
      data: { customerName: target.name, ordersCount: history.length, totalSpent },
    };
  }

  if (op === 'list_undelivered_customers') {
    const pending = input.customers.filter((c) => !c.delivered);
    const summary = pending
      .slice(0, 12)
      .map(
        (c) =>
          `• ${c.name} | ${getOrderStageLabel(c.status)} | تسليم: ${c.pickupDate || 'بدون موعد'} | باقي: ${calculateRemaining(c.total, c.paid)} ج.م`,
      )
      .join('\n');
    return {
      ok: true,
      summaryText:
        pending.length === 0
          ? 'جميع الطلبات الحالية تم تسليمها.'
          : `العملاء الذين لم يستلموا طلباتهم (${pending.length}):\n${summary}`,
      data: { count: pending.length },
    };
  }

  if (op === 'search_inventory') {
    const active = input.variants.filter((v) => v.status === 'active');
    const matches = active
      .filter((v) => {
        if (!q) return true;
        const hay = `${v.brand} ${v.modelName} ${v.sku} ${v.colorName} ${v.barcode}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
    if (matches.length === 0) {
      return { ok: true, summaryText: `لم يتم العثور على موديلات مطابقة لـ "${input.query || ''}" في المخزون.` };
    }
    const lines = matches
      .map(
        (v) => `• ${v.brand ? `${v.brand} ` : ''}${v.modelName} (${v.colorName || 'أساسي'}) | SKU: ${v.sku} | الكمية: ${v.qty} | السعر: ${v.price} ج.م`,
      )
      .join('\n');
    return {
      ok: true,
      summaryText: `نتائج المخزون (${matches.length}):\n${lines}`,
      data: { count: matches.length, variants: matches.map((v) => ({ id: v.id, brand: v.brand, modelName: v.modelName, colorName: v.colorName, qty: v.qty, price: v.price })) },
    };
  }

  if (op === 'get_low_stock_items') {
    const bi = buildBusinessIntelligence({
      customers: input.customers,
      repairs: input.repairs,
      variants: input.variants,
      movements: input.movements,
      lensInventory: input.lensInventory,
    });
    const frameLines = bi.lowStockFrames
      .map((f) => `• [إطار] ${f.brand ? `${f.brand} ` : ''}${f.name} (${f.colorName}) — متبقي: ${f.qty}`)
      .join('\n');
    const lensLines = bi.lowStockLenses
      .slice(0, 8)
      .map((l) => `• [عدسة] ${l.sheetName} (SPH ${l.sph} / CYL ${l.cyl}) — متبقي: ${l.qty}`)
      .join('\n');
    return {
      ok: true,
      summaryText: [
        `الأصناف التي قاربت على النفاد:`,
        frameLines || 'لا توجد نواقص في الشمبرات.',
        lensLines ? `\nنواقص مخزون العدسات:\n${lensLines}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      data: { lowFramesCount: bi.lowStockFrames.length, lowLensesCount: bi.lowStockLenses.length },
    };
  }

  if (op === 'get_top_selling_products') {
    const bi = buildBusinessIntelligence({
      customers: input.customers,
      repairs: input.repairs,
      variants: input.variants,
      movements: input.movements,
      lensInventory: input.lensInventory,
    });
    const lines = bi.topSellingFrames
      .map((f, idx) => `${idx + 1}. ${f.name} — ${f.count} مرة (${f.revenue} ج.م)`)
      .join('\n');
    return {
      ok: true,
      summaryText: lines ? `أكثر الموديلات مبيعاً:\n${lines}` : 'لا توجد بيانات مبيعات كافية بعد.',
      data: { topSellingFrames: bi.topSellingFrames },
    };
  }

  if (op === 'get_inventory_movements') {
    const movs = (input.movements ?? [])
      .filter((m) =>
        q
          ? `${m.modelName} ${m.sku} ${m.colorName} ${m.reason}`.toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, 12);
    if (movs.length === 0) {
      return { ok: true, summaryText: 'لا توجد حركات مخزون مطابقة مسجلة.' };
    }
    const lines = movs
      .map(
        (m) =>
          `• ${new Date(m.createdAtMs).toISOString().slice(0, 10)} | ${m.modelName} (${m.colorName}) | ${m.type} (${m.delta > 0 ? `+${m.delta}` : m.delta}) | بعد: ${m.qtyAfter}${m.reason ? ` — ${m.reason}` : ''}`,
      )
      .join('\n');
    return { ok: true, summaryText: `حركات المخزون (${movs.length}):\n${lines}` };
  }

  if (op === 'search_lenses') {
    if (!input.lensInventory || !input.lensInventory.sheets || Object.keys(input.lensInventory.sheets).length === 0) {
      return { ok: false, summaryText: 'مخزون العدسات غير مربوط أو غير محمل حالياً.' };
    }
    const sheetSummaries = input.lensInventory.sheetOrder
      .map((id) => {
        const s = input.lensInventory?.sheets[id];
        if (!s) return '';
        const vals = Object.values(s.q || {});
        const units = vals.reduce((sum, qv) => sum + Math.max(0, Math.floor(Number(qv) || 0)), 0);
        const stocked = vals.filter((qv) => Math.floor(Number(qv) || 0) > 0).length;
        return `• ${s.name}: ${units} قطعة (${stocked} مقاس متاح)`;
      })
      .filter(Boolean);
    const matches = searchLensInventoryCells(input.lensInventory, {
      query: input.query,
      sph: input.sph,
      cyl: input.cyl,
      polarity: input.polarity,
      limit: 15,
    });
    if (matches.length === 0) {
      const searchDesc = input.query || `${input.sph || ''} ${input.cyl || ''}`.trim();
      return {
        ok: true,
        summaryText: searchDesc
          ? `لا توجد عدسات متوفرة مطابقة للبحث "${searchDesc}".\n\nصفحات مخزن العدسات:\n${sheetSummaries.join('\n')}`
          : `صفحات مخزن العدسات الحالية:\n${sheetSummaries.join('\n')}\n\n(لا توجد كميات مضافة حالياً).`,
        data: { count: 0, matches: [], sheetSummaries },
      };
    }
    const lines = matches
      .map(
        (m) =>
          `• ${m.sheetName}${m.tags.length ? ` [${m.tags.join(', ')}]` : ''} | SPH: ${m.sph} | CYL: ${m.cyl} | المتاح: ${m.qty}${m.isLowStock ? ' (منخفض)' : ''}`,
      )
      .join('\n');
    return {
      ok: true,
      summaryText: `ملخص صفحات مخزن العدسات:\n${sheetSummaries.join('\n')}\n\nنتائج مخزون العدسات (${matches.length}):\n${lines}`,
      data: { count: matches.length, matches, sheetSummaries },
    };
  }

  if (op === 'get_today_invoices') {
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayList = input.customers.filter((c) => (c.date || '').slice(0, 10) === todayIso);
    const totalToday = todayList.reduce((s, c) => s + (Number(c.total) || 0), 0);
    if (todayList.length === 0) {
      return { ok: true, summaryText: `لا توجد فواتير مسجلة اليوم (${todayIso}).` };
    }
    const lines = todayList
      .map((c) => `• [id:${c.id}] ${c.name} | ${c.total} ج.م (مدفوع ${c.paid})`)
      .join('\n');
    return {
      ok: true,
      summaryText: `فواتير اليوم (${todayIso}): ${todayList.length} فاتورة بإجمالي ${totalToday} ج.م\n${lines}`,
      data: { count: todayList.length, totalToday },
    };
  }

  if (op === 'lookup_invoice') {
    const needle = String(input.recordId || input.query || '').trim().toLowerCase();
    const match = input.customers.find(
      (c) =>
        c.id.toLowerCase() === needle ||
        deriveTrackingCode(c).toLowerCase() === needle ||
        c.id.toLowerCase().endsWith(needle) ||
        c.name.toLowerCase().includes(needle),
    );
    if (!match) {
      return { ok: false, summaryText: `لم يتم العثور على فاتورة مطابقة لـ "${input.query || input.recordId || ''}".` };
    }
    const rem = calculateRemaining(match.total, match.paid);
    const code = deriveTrackingCode(match);
    return {
      ok: true,
      matchedRecordId: match.id,
      summaryText: `فاتورة ${match.name} (${code || match.id}): الإطار ${match.frame || '-'} | العدسة ${match.lens || '-'} | الإجمالي ${match.total} ج.م | المدفوع ${match.paid} ج.م | الباقي ${rem} ج.م`,
      data: { customerId: match.id, name: match.name, total: match.total, paid: match.paid, remaining: rem },
    };
  }

  if (op === 'get_monthly_sales_summary' || op === 'show_bi_report') {
    const bi = buildBusinessIntelligence({
      customers: input.customers,
      repairs: input.repairs,
      variants: input.variants,
      movements: input.movements,
      lensInventory: input.lensInventory,
    });
    const growthTxt =
      bi.monthGrowthPct === null
        ? ''
        : ` (${bi.monthGrowthPct >= 0 ? `+${bi.monthGrowthPct}%` : `${bi.monthGrowthPct}%`} عن الشهر السابق)`;
    return {
      ok: true,
      summaryText: `مبيعات شهر ${bi.thisMonthKey}: ${bi.thisMonthOrders} فاتورة بإجمالي ${bi.thisMonthRevenue} ج.م${growthTxt} | متوسط الفاتورة: ${bi.avgInvoiceValue} ج.م | نسبة التحصيل: ${bi.collectionRatePct}% | إجمالي المبيعات الكلي: ${bi.totalSales} ج.م.`,
      data: { bi },
    };
  }

  if (op === 'search_repairs') {
    const matches = input.repairs
      .filter((r) => {
        if (!q) return true;
        const hay = `${r.name} ${r.phone || ''} ${r.glassesType || ''} ${r.weldingType || ''} ${r.notes || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
    if (matches.length === 0) {
      return {
        ok: true,
        summaryText: q ? `لم يتم العثور على تصليحات مطابقة لـ "${input.query}".` : 'لا توجد تصليحات مسجلة حالياً.',
        data: { count: 0, repairs: [] },
      };
    }
    const text = matches
      .map(
        (r) =>
          `• [id:${r.id}] ${r.name} | ${[r.glassesType, r.weldingType].filter(Boolean).join(' / ') || 'تصليح'} | ${r.delivered ? 'تم التسليم' : 'نشط'} | التكلفة ${r.cost} / الباقي ${calculateRemaining(r.cost, r.paid)} ج.م`,
      )
      .join('\n');
    return {
      ok: true,
      matchedRecordId: matches[0].id,
      summaryText: `نتائج التصليحات (${matches.length}):\n${text}`,
      data: { count: matches.length, repairs: matches },
    };
  }

  if (op === 'search_prices') {
    const items = input.priceItems ?? [];
    const matches = items
      .filter((item) => {
        if (!q) return true;
        return `${item.name} ${item.category} ${item.notes || ''}`.toLowerCase().includes(q);
      })
      .slice(0, 15);
    if (matches.length === 0) {
      return {
        ok: true,
        summaryText: q ? `لم يتم العثور على أصناف أسعار مطابقة لـ "${input.query}".` : 'قائمة الأسعار فارغة حالياً.',
        data: { count: 0, items: [] },
      };
    }
    const lines = matches
      .map((item) => `• [id:${item.id}] ${item.name} (${item.category}) — ${item.price} ج.م${item.notes ? ` | ${item.notes}` : ''}`)
      .join('\n');
    return {
      ok: true,
      matchedRecordId: matches[0].id,
      summaryText: `نتائج قائمة الأسعار (${matches.length}):\n${lines}`,
      data: { count: matches.length, items: matches },
    };
  }

  if (op === 'list_branches') {
    const activeBranches = (input.branches ?? []).filter((b) => b.status === 'active');
    const activeCats = (input.categories ?? []).filter((c) => c.status === 'active');
    const branchText = activeBranches.length
      ? activeBranches.map((b) => `• [id:${b.id}] ${b.nameAr || b.name} (${b.code})`).join('\n')
      : 'لا توجد فروع مسجلة.';
    const catText = activeCats.length
      ? activeCats.map((c) => `• ${c.nameAr || c.name}`).join('\n')
      : '';
    return {
      ok: true,
      summaryText: [`الفروع (${activeBranches.length}):`, branchText, catText ? `\nالتصنيفات (${activeCats.length}):\n${catText}` : '']
        .filter(Boolean)
        .join('\n'),
      data: { branchesCount: activeBranches.length, categoriesCount: activeCats.length },
    };
  }

  if (op === 'get_missing_lenses') {
    const pending = (input.missingLensOrders ?? []).filter((o) => o.status === 'pending');
    if (pending.length === 0) {
      return {
        ok: true,
        summaryText: 'لا توجد نواقص عدسات مطلوبة من الموردين حالياً.',
        data: { count: 0, orders: [] },
      };
    }
    const lines = pending
      .slice(0, 15)
      .map((o) => `• ${o.customerName} | عين ${o.eye} | ${o.lensType || '-'} | SPH ${o.sph} / CYL ${o.cyl} | ناقص: ${o.qty}`)
      .join('\n');
    return {
      ok: true,
      summaryText: `طلبات العدسات الناقصة (${pending.length}):\n${lines}`,
      data: { count: pending.length },
    };
  }

  return { ok: false, summaryText: `الأداة "${op}" غير معروفة.` };
}

export interface InstantLocalCommandMatch {
  reply: string;
  action: AssistantSuggestedAction;
  directNavigatePage?: NavPage;
  openModal?: 'add_customer' | 'add_repair' | 'qr_deliver' | 'quick_search' | 'shortcuts_guide';
  systemAction?: 'toggle_theme' | 'trigger_cloud_sync';
  readResult?: {
    matchedRecordId?: string;
    summaryText: string;
  };
}

export function tryInstantLocalAssistantCommand(
  rawText: string,
  data: {
    customers: CustomerRecord[];
    repairs: RepairRecord[];
    priceItems?: PriceItem[];
    variants: InvVariant[];
    branches?: InvBranch[];
    categories?: InvCategory[];
    movements?: InvMovement[];
    lensInventory?: LensInventorySnapshot | null;
    missingLensOrders?: LensMissingOrder[];
  },
): InstantLocalCommandMatch | null {
  const clean = rawText.trim();
  if (!clean || clean.length > 90) return null;

  // Skip compound commands ("Open inventory and check Ray-Ban stock") or analysis questions
  if (
    /\b(?:and|then|also|check|analyze|analyse|suggest|compare|why|how)\b/i.test(clean) ||
    /(?:\sو(?:افحص|شوف|ابحث|حلل|احسب|قولي|اعرض)|تحليل|حلل|حليلي|اقترح|ليه|ازاي|مقارنة)/.test(clean)
  ) {
    return null;
  }

  const normalized = clean.replace(/[؟?!.,،]+$/g, '').trim();
  const lower = normalized.toLowerCase();

  if (
    /^(?:افتح|اعرض)\s+(?:إضافة|اضافة|تسجيل)\s+(?:عميل|زبون|فاتورة)(?:\s+جديد)?$/.test(normalized) ||
    /^(?:open|new)\s+add\s+customer$/i.test(lower)
  ) {
    return {
      reply: 'تم فتح نافذة إضافة عميل جديد.',
      openModal: 'add_customer',
      action: {
        type: 'open_add_customer',
        autoExecute: true,
        label: 'إضافة عميل جديد',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    };
  }

  if (
    /^(?:افتح|اعرض)\s+(?:إضافة|اضافة|تسجيل)\s+(?:تصليح|صيانة)(?:\s+جديد)?$/.test(normalized) ||
    /^(?:open|new)\s+add\s+repair$/i.test(lower)
  ) {
    return {
      reply: 'تم فتح نافذة إضافة تصليح جديد.',
      openModal: 'add_repair',
      action: {
        type: 'open_add_repair',
        autoExecute: true,
        label: 'إضافة تصليح جديد',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    };
  }

  if (
    /^(?:افتح|اعرض|شغل|شغّل)\s+(?:التسليم\s+السريع|ماسح\s+qr|سكانر\s+qr|الباركود\s+لتسليم)$/i.test(normalized) ||
    /^(?:open\s+qr\s+deliver|qr\s+scanner)$/i.test(lower)
  ) {
    return {
      reply: 'تم فتح نافذة التسليم السريع بالـ QR.',
      openModal: 'qr_deliver',
      action: {
        type: 'open_qr_deliver',
        autoExecute: true,
        label: 'فتح التسليم بالـ QR',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    };
  }

  if (
    /^(?:افتح\s+)?البحث\s+السريع$/.test(normalized) ||
    /^(?:open\s+)?quick\s+search$/i.test(lower)
  ) {
    return {
      reply: 'تم فتح البحث السريع.',
      openModal: 'quick_search',
      action: {
        type: 'open_quick_search',
        autoExecute: true,
        label: 'فتح البحث السريع',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    };
  }

  if (
    /^(?:افتح|اعرض|وريني)?\s*(?:الاختصارات|اختصارات\s+لوحة\s+المفاتيح|دليل\s+الاختصارات)$/.test(normalized) ||
    /^(?:open\s+|show\s+)?(?:keyboard\s+)?shortcuts$/i.test(lower)
  ) {
    return {
      reply: 'تم فتح دليل اختصارات البرنامج.',
      openModal: 'shortcuts_guide',
      action: {
        type: 'open_shortcuts_guide',
        autoExecute: true,
        label: 'دليل الاختصارات',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    };
  }

  if (
    /^(?:غيّر|غير|بدّل|بدل|فعل|فعّل|شغل|شغّل)\s+(?:الوضع\s+الليلي|الوضع\s+الفاتح|الوضع\s+المظلم|الوضع|الثيم|الدارك\s+مود)$/.test(normalized) ||
    /^(?:toggle|switch)\s+theme$/i.test(lower)
  ) {
    const requestedTheme: 'light' | 'dark' | 'toggle' = /ليلي|مظلم|دارك|dark/i.test(normalized)
      ? 'dark'
      : /فاتح|نهاري|light/i.test(normalized)
        ? 'light'
        : 'toggle';
    return {
      reply: 'تم تغيير مظهر البرنامج.',
      systemAction: 'toggle_theme',
      action: {
        type: 'toggle_theme',
        autoExecute: true,
        label: 'تبديل المظهر',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: { theme: requestedTheme },
      },
    };
  }

  if (
    /^(?:اعمل\s+|ابدأ\s+|نفذ\s+)?(?:مزامنة|تحديث\s+السحابة|مزامنة\s+فورية|زامن)$/.test(normalized) ||
    /^(?:sync\s+now|trigger\s+sync|cloud\s+sync)$/i.test(lower)
  ) {
    return {
      reply: 'جارٍ تشغيل المزامنة الفورية مع السحابة.',
      systemAction: 'trigger_cloud_sync',
      action: {
        type: 'trigger_cloud_sync',
        autoExecute: true,
        label: 'مزامنة فورية',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    };
  }

  // Pure navigation commands
  const navAr = /^(?:افتح|روح|وديني|اعرض)\s+(?:صفحة\s+|قسم\s+)?(.+)$/.exec(normalized);
  const navEn = /^(?:open|go\s+to|navigate\s+to|show)\s+(?:the\s+)?(.+?)(?:\s+page)?$/i.exec(normalized);
  const navTargetRaw = (navAr?.[1] || navEn?.[1] || '').trim();
  if (navTargetRaw) {
    const extraAliases: Record<string, NavPage> = {
      'متابعة وواتساب الزباين': 'orders',
      'متابعة الطلبات': 'orders',
      'واتساب الزباين': 'orders',
      'العملاء والفواتير': 'customers',
      'التصليحات واللحام': 'repairs',
      'قائمة الأسعار': 'prices',
      'قائمة الاسعار': 'prices',
      'الإحصائيات والتقارير': 'stats',
      'الاحصائيات والتقارير': 'stats',
      'حالة المزامنة': 'sync-status',
      'المخزن': 'inventory',
      'مخزن العدسات': 'lens-inventory',
      'صفحة العدسات': 'lens-inventory',
      'صفحة مخزن العدسات': 'lens-inventory',
      'مخزن عدسات': 'lens-inventory',
      'العدسات': 'lens-inventory',
    };
    const matchedPage =
      resolveRegisteredRoute(navTargetRaw) ||
      extraAliases[navTargetRaw] ||
      extraAliases[navTargetRaw.toLowerCase()] ||
      null;
    if (matchedPage) {
      const entry = MIDO_ROUTE_REGISTRY.find((r) => r.id === matchedPage);
      const label = entry?.labelAr || matchedPage;
      return {
        reply: `تم فتح صفحة ${label}.`,
        directNavigatePage: matchedPage,
        action: {
          type: 'navigate',
          autoExecute: true,
          label: `فتح ${label}`,
          recordId: '',
          targetPage: matchedPage,
          nextStage: 0,
        },
      };
    }
  }

  // Direct unambiguous read-only commands
  const readOps: Array<{ test: boolean; op: AssistantSuggestedAction['type']; label: string }> = [
    {
      test:
        /^(?:من|مين|ايه|ما\s+هو|اعرض|وريني)?\s*(?:آخر|اخر)\s+عميل(?:\s+مضاف)?$/.test(normalized) ||
        /^(?:last|latest)\s+customer$/i.test(lower),
      op: 'get_last_customer',
      label: 'آخر عميل مضاف',
    },
    {
      test:
        /^(?:فواتير|طلبات|مبيعات)\s+(?:النهاردة|اليوم)$/.test(normalized) ||
        /^(?:today(?:'s)?\s+(?:invoices|orders|sales))$/.test(lower),
      op: 'get_today_invoices',
      label: 'فواتير اليوم',
    },
    {
      test:
        /^(?:النواقص|نواقص\s+المخزون|نواقص\s+مخزن\s+العدسات|نواقص\s+العدسات|العدسات\s+الناقصة|الأصناف\s+الناقصة|الاصناف\s+الناقصة)$/.test(normalized) ||
        /^(?:low\s+stock(?:\s+(?:items|lenses))?)$/i.test(lower),
      op: 'get_low_stock_items',
      label: 'نواقص المخزون',
    },
    {
      test:
        /^(?:ملخص\s+|حالة\s+|جرد\s+)?مخزن\s+العدسات$/.test(normalized) ||
        /^(?:lens\s+inventory(?:\s+summary)?|lenses\s+stock)$/i.test(lower),
      op: 'search_lenses',
      label: 'فحص مخزن العدسات',
    },
    {
      test:
        /^(?:أكثر|اكثر)\s+(?:الموديلات|الشمبرات|الأصناف)\s+مبيعاً|^(?:الأكثر|الاكثر)\s+مبيعاً$/.test(normalized) ||
        /^(?:top\s+selling(?:\s+products|\s+frames)?)$/.test(lower),
      op: 'get_top_selling_products',
      label: 'الأكثر مبيعاً',
    },
    {
      test:
        /^(?:العملاء\s+اللي\s+مستلموش|طلبات\s+غير\s+مسلمة|الطلبات\s+غير\s+المسلمة)$/.test(normalized) ||
        /^(?:undelivered\s+(?:customers|orders))$/.test(lower),
      op: 'list_undelivered_customers',
      label: 'طلبات لم تُسلّم بعد',
    },
    {
      test:
        /^(?:ملخص\s+)?(?:مبيعات|أرباح)\s+الشهر(?:\s+ده|\s+الحالي)?$/.test(normalized) ||
        /^(?:monthly\s+sales(?:\s+summary)?)$/.test(lower),
      op: 'get_monthly_sales_summary',
      label: 'ملخص مبيعات الشهر',
    },
    {
      test:
        /^(?:طلبات\s+العدسات\s+الناقصة|العدسات\s+المطلوبة|نواقص\s+الموردين)$/.test(normalized) ||
        /^(?:missing\s+lenses(?:\s+orders)?)$/.test(lower),
      op: 'get_missing_lenses',
      label: 'العدسات الناقصة المطلوبة',
    },
    {
      test:
        /^(?:الفروع|عرض\s+الفروع|قائمة\s+الفروع)$/.test(normalized) ||
        /^(?:list\s+branches|branches)$/i.test(lower),
      op: 'list_branches',
      label: 'قائمة الفروع والتصنيفات',
    },
  ];

  // Zero-latency local repair status queries
  if (
    /^(?:من|مين|ايه|ما\s+هو|اعرض|وريني)?\s*(?:آخر|اخر)\s+تصليح(?:\s+مضاف)?$/.test(normalized) ||
    /^(?:last|latest)\s+repair$/i.test(lower)
  ) {
    if (data.repairs.length === 0) {
      return {
        reply: 'لا توجد تصليحات مسجلة حالياً.',
        readResult: { summaryText: 'لا توجد تصليحات مسجلة حالياً.' },
        action: {
          type: 'navigate',
          autoExecute: false,
          label: 'فتح صفحة التصليحات',
          recordId: '',
          targetPage: 'repairs',
          nextStage: 0,
        },
      };
    }
    const sortedRepairs = [...data.repairs].sort(
      (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0),
    );
    const lastRep = sortedRepairs[0];
    const rem = calculateRemaining(lastRep.cost, lastRep.paid);
    const summary = `آخر تصليح مضاف: ${lastRep.name} | الهاتف: ${lastRep.phone || '-'} | النوع: ${[lastRep.glassesType, lastRep.weldingType].filter(Boolean).join(' / ') || '-'} | التكلفة: ${lastRep.cost} ج.م | المدفوع: ${lastRep.paid} ج.م | الباقي: ${rem} ج.م`;
    return {
      reply: summary,
      readResult: { matchedRecordId: lastRep.id, summaryText: summary },
      action: {
        type: 'navigate',
        autoExecute: false,
        label: 'عرض التصليحات',
        recordId: lastRep.id,
        targetPage: 'repairs',
        nextStage: 0,
      },
    };
  }

  if (
    /^(?:التصليحات\s+(?:النشطة|الحالية|اللي\s+مستلمتش|غير\s+المسلمة)|حالة\s+التصليحات)$/.test(normalized) ||
    /^(?:active|pending|undelivered)\s+repairs$/i.test(lower)
  ) {
    const activeReps = data.repairs.filter((r) => !r.delivered);
    const summary =
      activeReps.length === 0
        ? 'جميع التصليحات تم تسليمها حالياً.'
        : `التصليحات النشطة (${activeReps.length}):\n${activeReps
            .slice(0, 10)
            .map(
              (r) =>
                `• ${r.name} | ${[r.glassesType, r.weldingType].filter(Boolean).join(' / ') || 'تصليح'} | موعد: ${r.pickupDate || 'بدون موعد'} | باقي: ${calculateRemaining(r.cost, r.paid)} ج.م`,
            )
            .join('\n')}`;
    return {
      reply: summary,
      readResult: { summaryText: summary },
      action: {
        type: 'navigate',
        autoExecute: false,
        label: 'فتح صفحة التصليحات',
        recordId: '',
        targetPage: 'repairs',
        nextStage: 0,
      },
    };
  }

  for (const candidate of readOps) {
    if (candidate.test) {
      const res = executeMidoReadTool({
        operation: candidate.op,
        customers: data.customers,
        repairs: data.repairs,
        priceItems: data.priceItems,
        variants: data.variants,
        branches: data.branches,
        categories: data.categories,
        movements: data.movements,
        lensInventory: data.lensInventory,
        missingLensOrders: data.missingLensOrders,
      });
      return {
        reply: res.summaryText,
        readResult: {
          matchedRecordId: res.matchedRecordId,
          summaryText: res.summaryText,
        },
        action: {
          type: candidate.op,
          autoExecute: true,
          label: candidate.label,
          recordId: res.matchedRecordId || '',
          targetPage: '',
          nextStage: 0,
        },
      };
    }
  }

  // Zero-latency local parameterized searches (skip LLM round-trip for straightforward lookups)
  const customerSearchMatch =
    /^(?:ابحث|دور|بحث|هات|وريني|اعرض)\s+(?:عن\s+)?(?:العميل|الزبون|عميل|زبون)\s+(.+)$/.exec(
      normalized,
    ) ||
    /^(?:بيانات|رقم|تليفون|موبايل|حالة|طلب)\s+(?:العميل|الزبون)\s+(.+)$/.exec(normalized) ||
    /^(?:search|find|lookup)\s+(?:for\s+)?(?:customer|client)\s+(.+)$/i.exec(normalized);
  if (customerSearchMatch?.[1]) {
    const query = customerSearchMatch[1].trim();
    if (query.length >= 2) {
      const res = executeMidoReadTool({
        operation: 'search_customers',
        query,
        customers: data.customers,
        repairs: data.repairs,
        variants: data.variants,
        movements: data.movements,
        lensInventory: data.lensInventory,
      });
      return {
        reply: res.summaryText,
        readResult: {
          matchedRecordId: res.matchedRecordId,
          summaryText: res.summaryText,
        },
        action: {
          type: 'search_customers',
          autoExecute: true,
          label: `بحث عن العميل: ${query}`,
          recordId: res.matchedRecordId || '',
          targetPage: '',
          nextStage: 0,
          payload: { query },
        },
      };
    }
  }

  const inventorySearchMatch =
    /^(?:ابحث|دور|بحث)\s+(?:في\s+)?(?:المخزون|المخزن)\s+(?:عن\s+)?(.+)$/.exec(normalized) ||
    /^(?:عندنا|هل\s+يوجد|متاح|متوفر)\s+(?:شمبر|إطار|اطار|موديل)\s+(.+)$/.exec(normalized) ||
    /^(?:search|find)\s+(?:inventory|stock)\s+(?:for\s+)?(.+)$/i.exec(normalized);
  if (inventorySearchMatch?.[1]) {
    const query = inventorySearchMatch[1].trim();
    if (query.length >= 2) {
      const res = executeMidoReadTool({
        operation: 'search_inventory',
        query,
        customers: data.customers,
        repairs: data.repairs,
        variants: data.variants,
        movements: data.movements,
        lensInventory: data.lensInventory,
      });
      return {
        reply: res.summaryText,
        readResult: {
          matchedRecordId: res.matchedRecordId,
          summaryText: res.summaryText,
        },
        action: {
          type: 'search_inventory',
          autoExecute: true,
          label: `بحث في المخزون: ${query}`,
          recordId: '',
          targetPage: '',
          nextStage: 0,
          payload: { query },
        },
      };
    }
  }

  const lensSearchMatch =
    /^(?:ابحث|دور|بحث|شوف)\s+(?:عن\s+|في\s+)?(?:عدسة|عدسات|مقاس)\s+(.+)$/.exec(normalized) ||
    /^(?:عندنا|هل\s+متاح|متاح|متوفر)\s+(?:عدسة|عدسات)\s+(.+)$/.exec(normalized) ||
    /^(?:search|find)\s+lenses?\s+(?:for\s+)?(.+)$/i.exec(normalized);
  if (
    lensSearchMatch?.[1] &&
    data.lensInventory &&
    Object.keys(data.lensInventory.sheets || {}).length > 0
  ) {
    const query = lensSearchMatch[1].trim();
    if (query.length >= 2) {
      const res = executeMidoReadTool({
        operation: 'search_lenses',
        query,
        customers: data.customers,
        repairs: data.repairs,
        variants: data.variants,
        movements: data.movements,
        lensInventory: data.lensInventory,
      });
      return {
        reply: res.summaryText,
        readResult: {
          matchedRecordId: res.matchedRecordId,
          summaryText: res.summaryText,
        },
        action: {
          type: 'search_lenses',
          autoExecute: true,
          label: `فحص عدسات: ${query}`,
          recordId: '',
          targetPage: '',
          nextStage: 0,
          payload: { query },
        },
      };
    }
  }

  const invoiceLookupMatch =
    /^(?:فاتورة|تفاصيل\s+فاتورة|ابحث\s+عن\s+فاتورة)\s+(?:العميل\s+)?(.+)$/.exec(normalized) ||
    /^(?:lookup\s+invoice|find\s+invoice)\s+(?:for\s+)?(.+)$/i.exec(normalized);
  if (invoiceLookupMatch?.[1]) {
    const query = invoiceLookupMatch[1].trim();
    if (query.length >= 2) {
      const res = executeMidoReadTool({
        operation: 'lookup_invoice',
        query,
        customers: data.customers,
        repairs: data.repairs,
        variants: data.variants,
        movements: data.movements,
        lensInventory: data.lensInventory,
      });
      if (res.ok) {
        return {
          reply: res.summaryText,
          readResult: {
            matchedRecordId: res.matchedRecordId,
            summaryText: res.summaryText,
          },
          action: {
            type: 'lookup_invoice',
            autoExecute: true,
            label: `تفاصيل الفاتورة: ${query}`,
            recordId: res.matchedRecordId || '',
            targetPage: '',
            nextStage: 0,
            payload: { query },
          },
        };
      }
    }
  }

  return null;
}
