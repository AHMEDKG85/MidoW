import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  Copy,
  Eye,
  Glasses,
  Printer,
  Search,
  Share2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { CustomerRecord, RepairRecord, UiLanguage } from '../types/optics';
import { InvVariant } from '../inventory/types';
import { QuickSearchResultItem, searchAcrossApp } from '../utils/shopFeatures';

interface GlobalQuickSearchModalProps {
  isOpen: boolean;
  lang: UiLanguage;
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  variants: InvVariant[];
  onClose: () => void;
  onOpenCustomerOrder: (customer: CustomerRecord) => void;
  onOpenCustomerInvoice: (customer: CustomerRecord) => void;
  onMarkCustomerDelivered?: (customerId: string) => void | Promise<boolean>;
  onOpenRepairInvoice: (repair: RepairRecord) => void;
  onOpenRepairsPage?: () => void;
  onOpenInventoryWithQuery?: (query: string) => void;
  onCreateOrderForVariant?: (variant: InvVariant) => void;
  onShareVariantCard?: (variant: InvVariant) => void;
  onToast: (msg: string) => void;
}

type FilterKind = 'all' | 'customer' | 'repair' | 'variant';

export const GlobalQuickSearchModal: React.FC<GlobalQuickSearchModalProps> = ({
  isOpen,
  lang,
  customers,
  repairs,
  variants,
  onClose,
  onOpenCustomerOrder,
  onOpenCustomerInvoice,
  onMarkCustomerDelivered,
  onOpenRepairInvoice,
  onOpenRepairsPage,
  onOpenInventoryWithQuery,
  onCreateOrderForVariant,
  onShareVariantCard,
  onToast,
}) => {
  const isEn = lang === 'en';
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<FilterKind>('all');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const rawResults = useMemo<QuickSearchResultItem[]>(() => {
    if (!query.trim()) {
      const recentCustomers: QuickSearchResultItem[] = customers.slice(0, 6).map((c) => ({
        kind: 'customer',
        id: c.id,
        title: `${c.name}`,
        subtitle: `${c.phone || '—'} · ${c.frame || c.lens || '—'}`,
        badge: c.delivered
          ? isEn
            ? 'Delivered'
            : 'تم التسليم'
          : c.status >= 4
          ? isEn
            ? 'Ready'
            : 'جاهزة'
          : isEn
          ? 'Active'
          : 'جاري التجهيز',
        customer: c,
      }));
      return recentCustomers;
    }
    return searchAcrossApp({
      query,
      customers,
      repairs,
      variants,
      lang,
      limit: 24,
    });
  }, [query, customers, repairs, variants, lang, isEn]);

  const filtered = useMemo(() => {
    if (kindFilter === 'all') return rawResults;
    return rawResults.filter((item) => item.kind === kindFilter);
  }, [rawResults, kindFilter]);

  if (!isOpen) return null;

  const tabs: Array<{ id: FilterKind; label: string }> = [
    { id: 'all', label: isEn ? `All (${rawResults.length})` : `الكل (${rawResults.length})` },
    {
      id: 'customer',
      label: isEn
        ? `Customers (${rawResults.filter((r) => r.kind === 'customer').length})`
        : `عملاء (${rawResults.filter((r) => r.kind === 'customer').length})`,
    },
    {
      id: 'repair',
      label: isEn
        ? `Repairs (${rawResults.filter((r) => r.kind === 'repair').length})`
        : `تصليحات (${rawResults.filter((r) => r.kind === 'repair').length})`,
    },
    {
      id: 'variant',
      label: isEn
        ? `Stock (${rawResults.filter((r) => r.kind === 'variant').length})`
        : `مخزون (${rawResults.filter((r) => r.kind === 'variant').length})`,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-quick-search-title"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-6 pt-10 sm:pt-16"
      onClick={onClose}
    >
      <div
        dir={isEn ? 'ltr' : 'rtl'}
        className="w-full max-w-2xl rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[84vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Search className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 id="global-quick-search-title" className="text-base font-extrabold truncate">
                {isEn ? 'Global Quick Search' : 'بحث سريع شامل من أي صفحة'}
              </h2>
              <p className="text-[11px] opacity-90 truncate">
                {isEn
                  ? 'Search by customer name, phone, order code, SKU, or barcode (Ctrl+K)'
                  : 'ابحث بالاسم أو رقم الموبايل أو كود الطلب أو باركود الشمبر (Ctrl+K)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close quick search' : 'إغلاق البحث السريع'}
            className="min-h-[36px] min-w-[36px] rounded-xl bg-white/20 hover:bg-white/30 text-white grid place-items-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input & Filter Tabs */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-[#f8fbfd] dark:bg-[#101c28]">
          <div className="relative">
            <Search className="w-4 h-4 text-[#c9a24b] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isEn
                  ? 'Type customer name, 010..., MDO-..., barcode, or SKU...'
                  : 'اكتب اسم العميل، 010...، كود الطلب MDO-...، أو باركود الشمبر...'
              }
              className="w-full min-h-[46px] ps-10 pe-4 rounded-2xl border-2 border-[#c9a24b]/60 bg-white dark:bg-[#0d1722] text-sm font-semibold focus:outline-none focus:border-[#c9a24b]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKindFilter(tab.id)}
                className={`min-h-[32px] px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  kindFilter === tab.id
                    ? 'border-[#c9a24b] bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Results */}
        <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
          {!query.trim() && filtered.length > 0 && (
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-1">
              {isEn ? 'Recent customers:' : 'أحدث العملاء:'}
            </p>
          )}

          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-1.5">
              <Search className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {isEn ? 'No matching results found' : 'لا توجد نتائج مطابقة لبحثك'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Try another phone digit, part of the name, or frame SKU/barcode.'
                  : 'جرّب البحث بجزء من رقم الموبايل أو الاسم أو كود الباركود.'}
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              if (item.kind === 'customer') {
                return (
                  <div
                    key={`cust-${item.id}`}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/75 p-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-[#c9a24b]/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Glasses className="w-4 h-4 text-[#c9a24b] shrink-0" />
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                          {item.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#fbf6ea] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenCustomerOrder(item.customer);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Order' : 'الطلب'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenCustomerInvoice(item.customer);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#c9a24b]" />
                        <span>{isEn ? 'Invoice' : 'الفاتورة'}</span>
                      </button>
                      {!item.customer.delivered && onMarkCustomerDelivered && (
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await onMarkCustomerDelivered(item.customer.id);
                            if (ok) onClose();
                          }}
                          className="min-h-[34px] px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Deliver' : 'تسليم'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              if (item.kind === 'repair') {
                return (
                  <div
                    key={`rep-${item.id}`}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/75 p-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-[#c9a24b]/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                          {item.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenRepairInvoice(item.repair);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#c9a24b]" />
                        <span>{isEn ? 'Receipt' : 'الوصل'}</span>
                      </button>
                      {onOpenRepairsPage && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenRepairsPage();
                          }}
                          className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
                        >
                          {isEn ? 'Repairs' : 'صفحة التصليحات'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={`var-${item.id}`}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/75 p-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-[#c9a24b]/70 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Barcode className="w-4 h-4 text-[#c9a24b] shrink-0" />
                      <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                        {item.title}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                        {item.badge}
                      </span>
                    </div>
                    <p className="text-xs font-mono-num text-slate-500 dark:text-slate-400 truncate">
                      {item.subtitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(item.variant.barcode).catch(() => {});
                        onToast(
                          isEn
                            ? `Copied barcode: ${item.variant.barcode}`
                            : `تم نسخ الباركود: ${item.variant.barcode}`
                        );
                      }}
                      className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
                      <span>{isEn ? 'Barcode' : 'باركود'}</span>
                    </button>

                    {onShareVariantCard && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onShareVariantCard(item.variant);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl border border-[#c9a24b]/60 bg-[#fbf6ea] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Card' : 'كارت'}</span>
                      </button>
                    )}

                    {onOpenInventoryWithQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenInventoryWithQuery(item.variant.barcode);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        {isEn ? 'Stock' : 'المخزون'}
                      </button>
                    )}

                    {onCreateOrderForVariant && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onCreateOrderForVariant(item.variant);
                        }}
                        className="min-h-[34px] px-2.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{isEn ? 'New Order' : 'فاتورة'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
