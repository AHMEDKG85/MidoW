import React, { useEffect, useState } from 'react';
import {
  Cake,
  Download,
  Edit3,
  Eye,
  Glasses,
  MessageCircle,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { WhatsAppBroadcastModal } from './WhatsAppBroadcastModal';
import {
  CustomerProfile,
  CustomerRecord,
  FamilyGroup,
  FamilyRelationship,
  ORDER_READY_STAGE,
  ORDER_STAGE_ITEMS,
  USAGE_TYPE_LABELS,
} from '../types/optics';
import { InvBackupPayload, InvSaleLink } from '../inventory/types';
import { parseInventoryBackupPayload } from '../inventory/lib/backup';
import {
  calculateRemaining,
  formatArabicBirthday,
  formatArabicDateTime,
  formatArabicPickupDate,
  isBirthdayToday,
  normalizeCustomerStageValue,
} from '../utils/optics';
import {
  extractCustomerBackupRecords,
  parseBackupJsonText,
  prepareCustomerBackupRecords,
  readUploadedTextFile,
} from '../utils/customerBackup';
import {
  formatFamilyRelationshipLabel,
  hasRxTupleValues,
  normalizeFamilyRelationship,
  resolveInvoiceProfileId,
} from '../utils/family';
import {
  getDeductedLensesCount,
  hasActiveDeductedLenses,
  LensOrderLedgerEntry,
} from '../utils/lensOrders';

interface CustomersPageProps {
  customers: CustomerRecord[];
  customerProfiles?: CustomerProfile[];
  families?: FamilyGroup[];
  saleLinksByCustomerId?: Map<string, InvSaleLink>;
  lensLedgers?: Record<string, LensOrderLedgerEntry>;
  onAddCustomer: (triggerEl?: HTMLElement | null) => void;
  onEditCustomer: (customer: CustomerRecord) => void;
  onDeleteCustomer: (id: string) => void | Promise<void>;
  onReturnLensesToStock?: (customerId: string) => void | Promise<void>;
  onCancelSaleAndDeleteCustomer?: (id: string) => void;
  onChangeStage: (customerId: string, nextStage: number) => void;
  onOpenOrder: (customer: CustomerRecord) => void;
  onOpenInvoice: (customer: CustomerRecord) => void;
  onOpenCustomerProfile?: (
    profileId: string,
    initialTab?: 'info' | 'invoices' | 'family' | 'family-history'
  ) => void;
  onOpenFamiliesHub?: () => void;
  onImportCustomers: (rawList: unknown[]) => number;
  onCreateInventoryBackup?: () => Promise<{ payload: InvBackupPayload }>;
  onRestoreInventoryBackup?: (payload: InvBackupPayload) => Promise<void>;
  onLoadSampleData: () => number;
  onToast: (msg: string) => void;
}

export const CustomersPage: React.FC<CustomersPageProps> = ({
  customers,
  customerProfiles = [],
  families = [],
  saleLinksByCustomerId,
  lensLedgers,
  onAddCustomer,
  onEditCustomer,
  onDeleteCustomer,
  onReturnLensesToStock,
  onCancelSaleAndDeleteCustomer,
  onChangeStage,
  onOpenOrder,
  onOpenInvoice,
  onOpenCustomerProfile,
  onOpenFamiliesHub,
  onImportCustomers,
  onCreateInventoryBackup,
  onRestoreInventoryBackup,
  onLoadSampleData,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const [armedReturnLensId, setArmedReturnLensId] = useState<string | null>(null);
  const [returningLensId, setReturningLensId] = useState<string | null>(null);
  const [deductedDeleteChoiceCustomer, setDeductedDeleteChoiceCustomer] =
    useState<CustomerRecord | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);

  useEffect(() => {
    if (!armedDeleteId) return;
    const timer = window.setTimeout(() => setArmedDeleteId(null), 3200);
    return () => window.clearTimeout(timer);
  }, [armedDeleteId]);

  useEffect(() => {
    if (!armedReturnLensId) return;
    const timer = window.setTimeout(() => setArmedReturnLensId(null), 5000);
    return () => window.clearTimeout(timer);
  }, [armedReturnLensId]);

  const handleConfirmReturnLenses = async (customerId: string) => {
    if (!onReturnLensesToStock || returningLensId === customerId) return;
    setReturningLensId(customerId);
    try {
      await onReturnLensesToStock(customerId);
      setArmedReturnLensId(null);
    } finally {
      setReturningLensId(null);
    }
  };

  const profileById = new Map(customerProfiles.map((p) => [p.id, p]));
  const familyById = new Map(families.map((f) => [f.id, f]));

  const resolveCustomerFamilyMeta = (c: CustomerRecord) => {
    const profileId = resolveInvoiceProfileId(c);
    const prof = profileById.get(profileId);
    const familyId = c.familyId || prof?.familyId || '';
    const family = familyId ? familyById.get(familyId) : undefined;
    const role: FamilyRelationship | '' = normalizeFamilyRelationship(
      c.familyRole ||
        family?.members.find((m) => m.customerId === profileId)?.role ||
        prof?.familyRole
    );
    return { profileId, family, role };
  };

  const trimmed = query.trim().toLowerCase();
  const filtered = customers.filter((c) => {
    if (!trimmed) return true;
    const { family } = resolveCustomerFamilyMeta(c);
    return (
      c.name.toLowerCase().includes(trimmed) ||
      c.phone.toLowerCase().includes(trimmed) ||
      c.frame.toLowerCase().includes(trimmed) ||
      (family ? family.name.toLowerCase().includes(trimmed) : false)
    );
  });

  const handleExport = async () => {
    try {
      const inventoryBackup = onCreateInventoryBackup
        ? (await onCreateInventoryBackup()).payload
        : null;
      const backup = {
        format: 'mido-optics-full-backup',
        version: 2,
        exportedAtMs: Date.now(),
        customers,
        inventoryBackup,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `mido-optics-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onToast(`تم حفظ نسخة تشمل ${customers.length} عميل ومخزون النظارات (${inventoryBackup?.variants.length ?? 0} لون/مقاس)`);
    } catch (error) {
      console.error('Customer and inventory backup export failed:', error);
      onToast('تعذر حفظ النسخة الاحتياطية');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const rawText = await readUploadedTextFile(file);
      const parsed: unknown = parseBackupJsonText(rawText);
      const records = extractCustomerBackupRecords(parsed);
      const wrapper = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      const inventoryBackup = wrapper?.inventoryBackup
        ? parseInventoryBackupPayload(JSON.stringify(wrapper.inventoryBackup))
        : parseInventoryBackupPayload(rawText);

      if (!records && !inventoryBackup) {
        onToast('الملف لا يحتوي على قائمة عملاء أو نسخة مخزون معروفة');
        return;
      }

      let inventoryRestored = false;
      let inventoryError: string | null = null;
      if (inventoryBackup && onRestoreInventoryBackup) {
        try {
          await onRestoreInventoryBackup(inventoryBackup);
          inventoryRestored = true;
        } catch (invErr) {
          console.error('Inventory backup restore failed:', invErr);
          inventoryError =
            invErr instanceof Error && invErr.message
              ? invErr.message
              : 'تعذر استرجاع مخزون النظارات';
        }
      }

      const preparedRecords = records ? prepareCustomerBackupRecords(records) : [];
      const count = preparedRecords.length > 0 ? onImportCustomers(preparedRecords) : 0;

      if (count > 0 && inventoryRestored && inventoryBackup) {
        onToast(
          `تم استرجاع ${count} عميل ومخزون النظارات (${inventoryBackup.variants.length} لون/مقاس)`
        );
      } else if (count > 0 && inventoryError) {
        onToast(`تم استرجاع ${count} عميل، لكن تعذر استرجاع المخزون: ${inventoryError}`);
      } else if (count > 0) {
        onToast(`تم استرجاع ${count} عميل بنجاح`);
      } else if (inventoryRestored && inventoryBackup) {
        onToast(`تم استرجاع مخزون النظارات (${inventoryBackup.variants.length} لون/مقاس)`);
      } else if (inventoryError) {
        onToast(inventoryError);
      } else {
        onToast('لم يتم العثور على بيانات صالحة داخل النسخة الاحتياطية');
      }
    } catch (error) {
      console.error('Customer backup import failed:', error);
      onToast('تعذر قراءة الملف: تأكد أنه ملف JSON سليم');
    } finally {
      input.value = '';
    }
  };

  const handleDeleteClick = (id: string) => {
    const link = saleLinksByCustomerId?.get(id);
    if (link && link.state === 'deducted') {
      const cust = customers.find((c) => c.id === id) || null;
      setDeductedDeleteChoiceCustomer(cust);
      return;
    }
    if (armedDeleteId === id) {
      void onDeleteCustomer(id);
      setArmedDeleteId(null);
    } else {
      setArmedDeleteId(id);
    }
  };

  return (
    <section aria-label="إدارة العملاء" className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#c9a24b] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم أو الهاتف أو نوع الشمبر..."
            aria-label="بحث في العملاء"
            className="lg-glass w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#c9a24b]"
          />
        </div>

        <div className="lg-actions">
          <button
            type="button"
            onClick={() => setBroadcastOpen(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 backdrop-blur-2xl shadow-[0_8px_24px_rgba(16,185,129,0.12)] text-sm font-bold inline-flex items-center justify-center gap-2 transition-all duration-300 ease-out hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>تهنئة واتساب</span>
          </button>

          {onOpenFamiliesHub && (
            <button
              type="button"
              onClick={onOpenFamiliesHub}
              className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-white/50 dark:border-white/10 bg-white/55 dark:bg-white/[0.07] backdrop-blur-2xl shadow-[0_8px_24px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-[#c9a24b]/70 hover:bg-white/75 dark:hover:bg-white/[0.11] text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all duration-300 ease-out hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0 text-[#8f6c1e] dark:text-[#e8cf8b]"
            >
              <Users className="w-4 h-4 text-[#c9a24b]" />
              <span>العائلات والملفات</span>
              {families.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#c9a24b] text-white text-[10px] font-extrabold tabular-nums">
                  {families.length}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-white/50 dark:border-white/10 bg-white/55 dark:bg-white/[0.07] backdrop-blur-2xl shadow-[0_8px_24px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-[#c9a24b]/70 hover:bg-white/75 dark:hover:bg-white/[0.11] text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all duration-300 ease-out hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-[#c9a24b]" />
            <span>حفظ نسخة</span>
          </button>

          <label className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-white/50 dark:border-white/10 bg-white/55 dark:bg-white/[0.07] backdrop-blur-2xl shadow-[0_8px_24px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-[#c9a24b]/70 hover:bg-white/75 dark:hover:bg-white/[0.11] text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all duration-300 ease-out hover:-translate-y-0.5 active:scale-[0.97] cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-4 h-4 text-[#c9a24b]" />
            <span>استرجاع</span>
            <input
              type="file"
              accept=".json,.txt,application/json,text/plain,application/octet-stream"
              onChange={(e) => void handleImportFile(e)}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center">
          <Glasses className="w-12 h-12 text-[#c9a24b] mx-auto mb-3 opacity-80" />
          <h2 className="text-base font-bold mb-1">
            {customers.length === 0 ? 'لا يوجد عملاء مسجلين بعد' : 'لا توجد نتائج مطابقة للبحث'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
            {customers.length === 0
              ? 'أضف أول عميل لحفظ مقاسات النظارة وإرسال رابط المتابعة عبر واتساب.'
              : 'جرّب البحث باسم آخر أو رقم هاتف مختلف.'}
          </p>
          {customers.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={(e) => onAddCustomer(e.currentTarget)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة عميل جديد</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const n = onLoadSampleData();
                  onToast(`تم إضافة ${n} عملاء للتجربة`);
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium cursor-pointer"
              >
                تحميل بيانات تجريبية
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Desktop & Tablet Data Table (>= md) */}
          <div className="hidden md:block rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-x-auto">
            <table className="w-full border-collapse text-xs lg:text-sm">
              <thead>
                <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold">
                  <th className="px-2 py-3 text-right whitespace-nowrap">التاريخ</th>
                  <th className="px-2 py-3 text-right whitespace-nowrap">العميل</th>
                  <th className="px-2 py-3 text-right whitespace-nowrap">الهاتف</th>
                  <th className="px-2 py-3 text-right whitespace-nowrap">الشمبر · العدسات</th>
                  <th className="px-1.5 py-3 text-right whitespace-nowrap">الكلي</th>
                  <th className="px-1.5 py-3 text-right whitespace-nowrap">المدفوع</th>
                  <th className="px-1.5 py-3 text-right whitespace-nowrap">الباقي</th>
                  <th className="px-2 py-3 text-center whitespace-nowrap">المقاس (R / L)</th>
                  <th className="px-2 py-3 text-right whitespace-nowrap">الحالة</th>
                  <th className="lg-sticky-actions-col px-2 py-3 text-center whitespace-nowrap">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((c) => {
                  const rest = calculateRemaining(c.total, c.paid);
                  const isArmed = armedDeleteId === c.id;
                  const lensLedger = lensLedgers?.[c.id];
                  const hasDeductedLenses = hasActiveDeductedLenses(lensLedger);
                  const deductedLensesCount = getDeductedLensesCount(lensLedger);
                  const isReturnArmed = armedReturnLensId === c.id;
                  const isReturningLenses = returningLensId === c.id;
                  const { profileId, family, role } = resolveCustomerFamilyMeta(c);
                  const hasReadingRx =
                    hasRxTupleValues(c.readingR) || hasRxTupleValues(c.readingL);
                  const glassesCount = Array.isArray(c.glassesItems)
                    ? c.glassesItems.length
                    : 0;
                  return (
                    <tr
                      key={c.id}
                      className="group hover:bg-[#e3f2fb]/40 dark:hover:bg-[#1b3042]/45 transition-colors"
                    >
                      <td className="px-2 py-3 text-[11px] leading-tight text-slate-500 dark:text-slate-400 tabular-nums min-w-[82px] max-w-[98px]">
                        {formatArabicDateTime(c.date)}
                      </td>
                      <td className="px-2 py-3 font-semibold whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {c.photo ? (
                            <img
                              src={c.photo}
                              alt={`شمبر ${c.name}`}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : null}
                          <div>
                            <span className="max-w-[122px] truncate block">{c.name}</span>
                            {family && (
                              <button
                                type="button"
                                onClick={() => onOpenCustomerProfile?.(profileId, 'family')}
                                className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] bg-[#f3f9fd] dark:bg-[#1b3042] px-1.5 py-0.5 rounded-md border border-[#c9a24b]/40 hover:border-[#c9a24b] cursor-pointer"
                              >
                                <Users className="w-3 h-3 shrink-0" />
                                <span className="truncate max-w-[110px]">
                                  {family.name}
                                  {role ? ` · ${formatFamilyRelationshipLabel(role)}` : ''}
                                </span>
                              </button>
                            )}
                            {c.birthday && (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] mt-0.5 ${
                                  isBirthdayToday(c.birthday)
                                    ? 'font-bold text-[#a8832f] dark:text-[#e8cf8b]'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                <Cake className="w-3 h-3 shrink-0" />
                                <span>
                                  {isBirthdayToday(c.birthday)
                                    ? 'عيد ميلاده اليوم'
                                    : formatArabicBirthday(c.birthday)}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td
                        className="px-2 py-3 text-right text-slate-700 dark:text-slate-300 font-mono-num text-[11px] whitespace-nowrap"
                        dir="ltr"
                      >
                        {c.phone || '—'}
                      </td>
                      <td className="px-2 py-3 text-slate-700 dark:text-slate-300 max-w-[160px]">
                        <div className="truncate">
                          {[c.frame, c.lens].filter(Boolean).join(' · ') || '—'}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                          {c.usageType && (
                            <span className="text-[11px] font-semibold text-[#8f6c1e] dark:text-[#e8cf8b]">
                              {USAGE_TYPE_LABELS[c.usageType]}
                            </span>
                          )}
                          {glassesCount > 1 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#e3f2fb] dark:bg-[#1b3042] text-sky-900 dark:text-sky-200 tabular-nums">
                              {glassesCount} نظارات
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-1.5 py-3 tabular-nums font-medium whitespace-nowrap">
                        {c.total}
                      </td>
                      <td className="px-1.5 py-3 tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {c.paid}
                      </td>
                      <td
                        className={`px-1.5 py-3 tabular-nums font-semibold whitespace-nowrap ${
                          rest > 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {rest > 0 ? `${rest} ج` : 'خالص'}
                      </td>
                      <td
                        className="px-2 py-3 text-center font-mono-num text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap leading-snug"
                        dir="ltr"
                      >
                        {hasReadingRx && (
                          <div className="text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                            DISTANCE
                          </div>
                        )}
                        <div>
                          <span className="text-[#a8832f] dark:text-[#e8cf8b] font-bold">R: </span>
                          {c.r.join(' / ')}
                        </div>
                        <div>
                          <span className="text-[#a8832f] dark:text-[#e8cf8b] font-bold">L: </span>
                          {c.l.join(' / ')}
                        </div>
                        {hasReadingRx && (
                          <div className="mt-1 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                            <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              READING
                            </div>
                            {c.readingR && (
                              <div>
                                <span className="text-sky-700 dark:text-sky-300 font-bold">R: </span>
                                {c.readingR.join(' / ')}
                              </div>
                            )}
                            {c.readingL && (
                              <div>
                                <span className="text-sky-700 dark:text-sky-300 font-bold">L: </span>
                                {c.readingL.join(' / ')}
                              </div>
                            )}
                          </div>
                        )}
                        {(c.add || c.ipd) && (
                          <div className="text-[10px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 mt-0.5">
                            {c.add && <span>ADD: {c.add}</span>}
                            {c.ipd && <span>IPD: {c.ipd}</span>}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3 text-xs font-medium whitespace-nowrap">
                        <div className="space-y-1">
                          {c.delivered ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                              تم استلام النظارة
                            </span>
                          ) : (
                            <select
                              aria-label={`تغيير حالة ${c.name}`}
                              value={normalizeCustomerStageValue(c.status)}
                              onChange={(e) => onChangeStage(c.id, Number(e.target.value))}
                              className={`min-h-[32px] max-w-[126px] px-2 py-1 rounded-lg border text-xs font-semibold bg-white dark:bg-[#0d1722] cursor-pointer focus:outline-none focus:border-[#c9a24b] ${
                                normalizeCustomerStageValue(c.status) === ORDER_READY_STAGE
                                  ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400'
                                  : 'border-slate-200 dark:border-slate-700 text-[#8f6c1e] dark:text-[#e8cf8b]'
                              }`}
                            >
                              {ORDER_STAGE_ITEMS.map((item) => (
                                <option key={item.value} value={item.value}>
                                  {item.label}
                                </option>
                              ))}
                            </select>
                          )}
                          {c.pickupDate && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              التسليم: {formatArabicPickupDate(c.pickupDate)}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="lg-sticky-actions-col px-2 py-2.5 whitespace-nowrap">
                        <div className="flex flex-col items-center gap-1.5 min-w-[122px]">
                          <div className="flex items-center justify-center gap-1">
                            {onOpenCustomerProfile && (
                              <button
                                type="button"
                                onClick={() => onOpenCustomerProfile(profileId, 'info')}
                                aria-label={`ملف وعائلة ${c.name}`}
                                title="الملف الشخصي والعائلة"
                                className="min-h-[30px] min-w-[32px] px-2 rounded-xl border border-[#c9a24b]/50 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.96] cursor-pointer"
                              >
                                <Users className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenInvoice(c)}
                              aria-label={`فاتورة ${c.name}`}
                              title="طباعة كاشير / حفظ صورة الوصل"
                              className="min-h-[30px] min-w-[32px] px-2 rounded-xl border border-slate-200/80 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.96] cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenOrder(c)}
                              aria-label={`متابعة وواتساب ${c.name}`}
                              title="متابعة الطلب وواتساب"
                              className="min-h-[30px] min-w-[32px] px-2 rounded-xl border border-sky-200/80 dark:border-slate-700 bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.96] cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center justify-center gap-1 w-full">
                            <button
                              type="button"
                              onClick={() => onEditCustomer(c)}
                              aria-label={`تعديل ${c.name}`}
                              title="تعديل بيانات العميل"
                              className="flex-1 min-h-[30px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100 hover:border-[#c9a24b] text-[11px] font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.96] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 shrink-0" />
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteClick(c.id)}
                              aria-label={isArmed ? `تأكيد حذف ${c.name}` : `حذف ${c.name}`}
                              title={isArmed ? 'اضغط للتأكيد' : 'حذف العميل'}
                              className={`flex-1 min-h-[30px] px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.96] cursor-pointer ${
                                isArmed
                                  ? 'bg-rose-600 text-white'
                                  : 'border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{isArmed ? 'تأكيد؟' : 'حذف'}</span>
                            </button>
                          </div>
                          {hasDeductedLenses && onReturnLensesToStock && (
                            isReturnArmed ? (
                              <div className="flex items-center gap-1 w-full">
                                <button
                                  type="button"
                                  disabled={isReturningLenses}
                                  onClick={() => void handleConfirmReturnLenses(c.id)}
                                  aria-label={`تأكيد إرجاع العدسات للاستوك للعميل ${c.name}`}
                                  className="flex-1 min-h-[28px] px-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-[10px] font-bold inline-flex items-center justify-center gap-1 shadow-xs cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3 shrink-0" />
                                  <span>
                                    {isReturningLenses
                                      ? 'جاري الإرجاع...'
                                      : 'تأكيد إرجاع العدسات للاستوك'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setArmedReturnLensId(null)}
                                  className="min-h-[28px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-semibold cursor-pointer"
                                >
                                  تراجع
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setArmedReturnLensId(c.id)}
                                aria-label={`إرجاع العدسات للاستوك للعميل ${c.name}`}
                                className="w-full min-h-[28px] px-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:border-amber-500 text-[10px] font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3 shrink-0" />
                                <span>إرجاع العدسات للاستوك ({deductedLensesCount})</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Touch Cards (< md) */}
          <div className="md:hidden space-y-3">
            {filtered.map((c) => {
              const rest = calculateRemaining(c.total, c.paid);
              const isArmed = armedDeleteId === c.id;
              const lensLedger = lensLedgers?.[c.id];
              const hasDeductedLenses = hasActiveDeductedLenses(lensLedger);
              const deductedLensesCount = getDeductedLensesCount(lensLedger);
              const isReturnArmed = armedReturnLensId === c.id;
              const isReturningLenses = returningLensId === c.id;
              const { profileId, family, role } = resolveCustomerFamilyMeta(c);
              const hasReadingRx =
                hasRxTupleValues(c.readingR) || hasRxTupleValues(c.readingL);
              const glassesCount = Array.isArray(c.glassesItems)
                ? c.glassesItems.length
                : 0;
              return (
                <article
                  key={c.id}
                  className="lg-customer-card rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {c.photo ? (
                        <img
                          src={c.photo}
                          alt={`شمبر ${c.name}`}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-[#e3f2fb] dark:bg-[#1b3042] text-[#c9a24b] grid place-items-center shrink-0">
                          <Glasses className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="font-bold text-base truncate">{c.name}</h3>
                        {family && (
                          <button
                            type="button"
                            onClick={() => onOpenCustomerProfile?.(profileId, 'family')}
                            className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] bg-[#f3f9fd] dark:bg-[#1b3042] px-2 py-0.5 rounded-lg border border-[#c9a24b]/40 cursor-pointer"
                          >
                            <Users className="w-3 h-3 shrink-0" />
                            <span>
                              {family.name}
                              {role ? ` · ${formatFamilyRelationshipLabel(role)}` : ''}
                            </span>
                          </button>
                        )}
                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span dir="ltr" className="font-mono-num">
                            {c.phone || 'بدون رقم'}
                          </span>
                          <span>·</span>
                          <span className="tabular-nums">{formatArabicDateTime(c.date)}</span>
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <span>الشمبر: {c.frame || '—'}</span>
                    <span>·</span>
                    <span>العدسات: {c.lens || '—'}</span>
                    {c.usageType && (
                      <>
                        <span>·</span>
                        <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                          {USAGE_TYPE_LABELS[c.usageType]}
                        </span>
                      </>
                    )}
                    {glassesCount > 1 && (
                      <>
                        <span>·</span>
                        <span className="font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                          {glassesCount} نظارات
                        </span>
                      </>
                    )}
                    {c.pickupDate && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">
                          التسليم: {formatArabicPickupDate(c.pickupDate)}
                        </span>
                      </>
                    )}
                    {c.birthday && (
                      <>
                        <span>·</span>
                        <span
                          className={`inline-flex items-center gap-1 tabular-nums ${
                            isBirthdayToday(c.birthday)
                              ? 'font-bold text-[#a8832f] dark:text-[#e8cf8b]'
                              : ''
                          }`}
                        >
                          <Cake className="w-3 h-3 shrink-0" />
                          <span>
                            {isBirthdayToday(c.birthday)
                              ? 'عيد ميلاده اليوم'
                              : `الميلاد: ${formatArabicBirthday(c.birthday)}`}
                          </span>
                        </span>
                      </>
                    )}
                    {c.delivered ? (
                      <>
                        <span>·</span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          تم التسليم
                        </span>
                      </>
                    ) : (
                      <div className="w-full pt-1">
                        <select
                          aria-label={`تغيير حالة ${c.name}`}
                          value={normalizeCustomerStageValue(c.status)}
                          onChange={(e) => onChangeStage(c.id, Number(e.target.value))}
                          className={`w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-bold bg-[#f3f9fd] dark:bg-[#0d1722] cursor-pointer focus:outline-none focus:border-[#c9a24b] ${
                            normalizeCustomerStageValue(c.status) === ORDER_READY_STAGE
                              ? 'border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400'
                              : 'border-slate-200 dark:border-slate-700 text-[#8f6c1e] dark:text-[#e8cf8b]'
                          }`}
                        >
                          {ORDER_STAGE_ITEMS.map((item) => (
                            <option key={item.value} value={item.value}>
                              الحالة: {item.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="lg-tile grid grid-cols-3 gap-2 rounded-xl bg-[#f3f9fd] dark:bg-[#1b3042]/70 p-2.5 text-center text-xs tabular-nums">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">الكلي</div>
                      <div className="font-bold text-sm mt-0.5">{c.total}</div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">المدفوع</div>
                      <div className="font-bold text-sm mt-0.5 text-emerald-700 dark:text-emerald-400">
                        {c.paid}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">الباقي</div>
                      <div
                        className={`font-bold text-sm mt-0.5 ${
                          rest > 0
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {rest > 0 ? rest : 'خالص'}
                      </div>
                    </div>
                  </div>

                  <div
                    className="grid grid-cols-2 gap-2 text-xs font-mono-num text-center"
                    dir="ltr"
                  >
                    <div className="lg-tile rounded-lg border border-slate-200 dark:border-slate-700 py-1.5 px-2">
                      {hasReadingRx && (
                        <div className="text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                          DISTANCE
                        </div>
                      )}
                      <div>
                        <span className="text-[#a8832f] dark:text-[#e8cf8b] font-bold">R: </span>
                        {c.r.join(' / ')}
                      </div>
                    </div>
                    <div className="lg-tile rounded-lg border border-slate-200 dark:border-slate-700 py-1.5 px-2">
                      {hasReadingRx && (
                        <div className="text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                          DISTANCE
                        </div>
                      )}
                      <div>
                        <span className="text-[#a8832f] dark:text-[#e8cf8b] font-bold">L: </span>
                        {c.l.join(' / ')}
                      </div>
                      {(c.add || c.ipd) && (
                        <div className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mt-0.5 flex items-center justify-center gap-2">
                          {c.add && <span>ADD: {c.add}</span>}
                          {c.ipd && <span>IPD: {c.ipd}</span>}
                        </div>
                      )}
                    </div>
                  </div>

                  {hasReadingRx && (
                    <div
                      className="grid grid-cols-2 gap-2 text-xs font-mono-num text-center"
                      dir="ltr"
                    >
                      <div className="lg-tile rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 py-1.5 px-2">
                        <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          READING
                        </div>
                        <span className="text-sky-700 dark:text-sky-300 font-bold">R: </span>
                        {(c.readingR || ['-', '-', '-']).join(' / ')}
                      </div>
                      <div className="lg-tile rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 py-1.5 px-2">
                        <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                          READING
                        </div>
                        <span className="text-sky-700 dark:text-sky-300 font-bold">L: </span>
                        {(c.readingL || ['-', '-', '-']).join(' / ')}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {onOpenCustomerProfile && (
                      <button
                        type="button"
                        onClick={() => onOpenCustomerProfile(profileId, 'info')}
                        aria-label={`ملف وعائلة ${c.name}`}
                        className="min-h-[44px] px-3 rounded-xl border border-[#c9a24b]/50 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold text-xs inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] cursor-pointer"
                      >
                        <Users className="w-4 h-4" />
                        <span>الملف والعائلة</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenInvoice(c)}
                      aria-label={`فاتورة ${c.name}`}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold text-xs inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>فاتورة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenOrder(c)}
                      className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold text-xs inline-flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                      <span>متابعة وواتساب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditCustomer(c)}
                      aria-label={`تعديل ${c.name}`}
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteClick(c.id)}
                      aria-label={isArmed ? `تأكيد حذف ${c.name}` : `حذف ${c.name}`}
                      className={`min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.98] cursor-pointer ${
                        isArmed
                          ? 'bg-rose-600 text-white'
                          : 'border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {isArmed ? 'تأكيد؟' : <Trash2 className="w-4 h-4" />}
                    </button>
                  </div>
                  {hasDeductedLenses && onReturnLensesToStock && (
                    <div className="pt-1">
                      {isReturnArmed ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isReturningLenses}
                            onClick={() => void handleConfirmReturnLenses(c.id)}
                            aria-label={`تأكيد إرجاع العدسات للاستوك للعميل ${c.name}`}
                            className="flex-1 min-h-[42px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4 shrink-0" />
                            <span>
                              {isReturningLenses
                                ? 'جاري إرجاع العدسات...'
                                : `تأكيد إرجاع العدسات للاستوك (${deductedLensesCount})`}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setArmedReturnLensId(null)}
                            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            تراجع
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setArmedReturnLensId(c.id)}
                          aria-label={`إرجاع العدسات للاستوك للعميل ${c.name}`}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4 shrink-0" />
                          <span>إرجاع العدسات للاستوك ({deductedLensesCount})</span>
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {deductedDeleteChoiceCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="خيارات حذف عميل مرتبط بالمخزون"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setDeductedDeleteChoiceCustomer(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              حذف العميل: {deductedDeleteChoiceCustomer.name}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هذا الطلب تم تسليمه وخصم شمبره من المخزون.
              {hasActiveDeductedLenses(lensLedgers?.[deductedDeleteChoiceCustomer.id])
                ? ' سيتم إرجاع العدسات المخصومة للاستوك تلقائياً عند الحذف، ويمكنك اختيار مصير الشمبر:'
                : ' حذف سجل العميل وحده لا يسترجع الشمبر تلقائياً. اختر الإجراء المطلوب:'}
            </p>
            <div className="space-y-2">
              {onCancelSaleAndDeleteCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    onCancelSaleAndDeleteCustomer(deductedDeleteChoiceCustomer.id);
                    setDeductedDeleteChoiceCustomer(null);
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  إلغاء البيع واسترجاع المخزون ثم حذف السجل
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void onDeleteCustomer(deductedDeleteChoiceCustomer.id);
                  setDeductedDeleteChoiceCustomer(null);
                }}
                className="w-full min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {hasActiveDeductedLenses(lensLedgers?.[deductedDeleteChoiceCustomer.id])
                  ? 'حذف العميل وإرجاع العدسات تلقائياً (بدون استرجاع الشمبر)'
                  : 'حذف سجل العميل فقط (بدون استرجاع المخزون)'}
              </button>
              <button
                type="button"
                onClick={() => setDeductedDeleteChoiceCustomer(null)}
                className="w-full min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      <WhatsAppBroadcastModal
        isOpen={broadcastOpen}
        customers={customers}
        customerProfiles={customerProfiles}
        onClose={() => setBroadcastOpen(false)}
        onToast={onToast}
      />
    </section>
  );
};
