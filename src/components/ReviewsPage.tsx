import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCheck,
  CheckCircle2,
  Eye,
  MessageCircle,
  MessageSquareText,
  Search,
  Star,
  Trash2,
  Wrench,
} from 'lucide-react';
import { CustomerRecord, OrderFeedbackRecord } from '../types/optics';
import {
  buildReviewReplyWhatsAppUrl,
  countUnreadOrPendingFeedbacks,
  filterOrderFeedbacks,
  formatArabicDateTime,
  ReviewFilterMode,
  summarizeOrderFeedbacks,
} from '../utils/optics';

interface ReviewsPageProps {
  feedbacks: OrderFeedbackRecord[];
  customers: CustomerRecord[];
  shopName: string;
  lastSeenAtMs: number;
  onResolveAdjustment: (tok: string) => void;
  onDeleteFeedback: (tok: string) => void;
  onMarkAllRead: () => void;
  onOpenCustomerOrder: (customer: CustomerRecord) => void;
  onOpenArchive: () => void;
}

const FILTER_TABS: Array<{ id: ReviewFilterMode; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'unread', label: 'جديد / معلق' },
  { id: 'needs_adjustment', label: 'يحتاج ضبط' },
  { id: 'with_message', label: 'رسائل العملاء' },
  { id: 'top_rated', label: 'تقييم 4★+' },
];

function renderStarRow(rating: number) {
  const safe = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`w-3.5 h-3.5 ${
            star <= safe
              ? 'fill-[#c9a24b] text-[#c9a24b]'
              : 'text-slate-300 dark:text-slate-600'
          }`}
        />
      ))}
    </span>
  );
}

export const ReviewsPage: React.FC<ReviewsPageProps> = ({
  feedbacks,
  customers,
  shopName,
  lastSeenAtMs,
  onResolveAdjustment,
  onDeleteFeedback,
  onMarkAllRead,
  onOpenCustomerOrder,
  onOpenArchive,
}) => {
  const [filter, setFilter] = useState<ReviewFilterMode>('all');
  const [search, setSearch] = useState('');
  const [armedDeleteTok, setArmedDeleteTok] = useState<string | null>(null);

  const customerByTok = useMemo(() => {
    const map = new Map<string, CustomerRecord>();
    for (const c of customers) {
      if (c.tok) map.set(c.tok, c);
    }
    return map;
  }, [customers]);

  const customerById = useMemo(() => {
    const map = new Map<string, CustomerRecord>();
    for (const c of customers) {
      if (c.id) map.set(c.id, c);
    }
    return map;
  }, [customers]);

  const summary = useMemo(() => summarizeOrderFeedbacks(feedbacks), [feedbacks]);
  const unreadTotal = useMemo(
    () => feedbacks.filter((fb) => fb.submittedAtMs > lastSeenAtMs).length,
    [feedbacks, lastSeenAtMs]
  );
  const unreadOrPendingCount = useMemo(
    () => countUnreadOrPendingFeedbacks(feedbacks, lastSeenAtMs),
    [feedbacks, lastSeenAtMs]
  );
  const withMessageCount = useMemo(
    () =>
      feedbacks.filter(
        (fb) => fb.comment.trim().length > 0 || fb.adjustmentDetails.trim().length > 0
      ).length,
    [feedbacks]
  );

  const visibleFeedbacks = useMemo(
    () => filterOrderFeedbacks(feedbacks, filter, search, lastSeenAtMs),
    [feedbacks, filter, search, lastSeenAtMs]
  );

  const countForTab = (tab: ReviewFilterMode): number => {
    if (tab === 'all') return feedbacks.length;
    if (tab === 'unread') return unreadOrPendingCount;
    if (tab === 'needs_adjustment') return summary.pendingAdjustmentCount;
    if (tab === 'with_message') return withMessageCount;
    return feedbacks.filter((fb) => fb.glassesRating >= 4 && fb.serviceRating >= 4).length;
  };

  return (
    <section aria-label="تقييمات ورسائل العملاء" className="space-y-5">
      {/* Header & 4 Tabular KPIs */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
              <Star className="w-5 h-5 text-[#c9a24b] fill-[#c9a24b]" />
              <span>تقييمات ورسائل العملاء</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              تصل هنا تلقائياً تقييمات الخدمة والنظارة ورسائل العملاء وطلبات الضبط فور إرسال العميل لها.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unreadTotal > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#101c28] text-slate-800 dark:text-slate-100 hover:border-[#c9a24b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <CheckCheck className="w-4 h-4 text-[#c9a24b]" />
                <span>تحديد الكل كمقروء</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenArchive}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Archive className="w-4 h-4 text-[#c9a24b]" />
              <span>أرشيف الطلبات</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#101c28] px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              إجمالي التقييمات
            </div>
            <div className="mt-1 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {summary.totalCount}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#101c28] px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              متوسط تقييم النظارة
            </div>
            <div className="mt-1 text-lg sm:text-xl font-extrabold text-[#a8832f] dark:text-[#e8cf8b] tabular-nums">
              {summary.totalCount > 0 ? (
                <span dir="ltr" className="inline-block">
                  {summary.avgGlassesRating} / 5
                </span>
              ) : (
                '—'
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#101c28] px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              متوسط تقييم الخدمة
            </div>
            <div className="mt-1 text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {summary.totalCount > 0 ? (
                <span dir="ltr" className="inline-block">
                  {summary.avgServiceRating} / 5
                </span>
              ) : (
                '—'
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#101c28] px-3.5 py-2.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              طلبات ضبط معلقة
            </div>
            <div
              className={`mt-1 text-lg sm:text-xl font-extrabold tabular-nums ${
                summary.pendingAdjustmentCount > 0
                  ? 'text-amber-600 dark:text-amber-300'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {summary.pendingAdjustmentCount}
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="تصفية التقييمات">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            const count = countForTab(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#c9a24b] text-white'
                    : 'bg-[#f3f9fd] dark:bg-[#101c28] text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`tabular-nums text-[11px] ${active ? 'text-white/90' : 'text-slate-400'}`}>
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم العميل أو نص الرسالة..."
            aria-label="ابحث في التقييمات"
            className="w-full min-h-[38px] pr-9 pl-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#101c28] text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#c9a24b]"
          />
        </div>
      </div>

      {/* Empty States or Inbox List */}
      {feedbacks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-8 sm:p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#fbf6ea] dark:bg-[#1e2d3b] text-[#c9a24b] grid place-items-center mx-auto">
            <MessageSquareText className="w-6 h-6" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            لا توجد تقييمات أو رسائل من العملاء حتى الآن
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            عند تسليم أي نظارة للعميل وإرسال رابط التقييم له، سيصل تقييمه للخدمة والنظارة مع رسالته وطلب أي ضبط هنا مباشرة.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenArchive}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Archive className="w-4 h-4" />
              <span>فتح أرشيف الطلبات المُسلّمة</span>
            </button>
          </div>
        </div>
      ) : visibleFeedbacks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-8 text-center space-y-3">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            لا توجد نتائج مطابقة للتصفية أو البحث الحالي
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setSearch('');
            }}
            className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
          >
            عرض كل التقييمات ({feedbacks.length})
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleFeedbacks.map((fb) => {
            const matchedCustomer =
              customerByTok.get(fb.tok) || customerById.get(fb.customerId) || null;
            const isUnread = fb.submittedAtMs > lastSeenAtMs;
            const hasPendingAdjustment =
              fb.needsAdjustment && fb.adjustmentStatus === 'pending';
            const replyWaUrl = buildReviewReplyWhatsAppUrl({
              customerName: fb.customerName || matchedCustomer?.name || 'عميلنا العزيز',
              phone: matchedCustomer?.phone || '',
              needsAdjustment: hasPendingAdjustment,
              shopName,
            });
            const frameOrLens = [matchedCustomer?.frame, matchedCustomer?.lens]
              .filter(Boolean)
              .join(' · ');

            return (
              <article
                key={fb.tok}
                aria-label={`تقييم ${fb.customerName}`}
                className={`rounded-2xl border bg-white dark:bg-[#15232f] p-4 sm:p-5 flex flex-col justify-between gap-3.5 ${
                  hasPendingAdjustment
                    ? 'border-amber-300 dark:border-amber-700'
                    : isUnread
                    ? 'border-[#c9a24b]'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="space-y-3">
                  {/* Top Row: Customer Identity & Unboxed Metadata */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                          {fb.customerName}
                        </h3>
                        {isUnread && (
                          <span className="text-[11px] font-extrabold text-[#a8832f] dark:text-[#e8cf8b]">
                            · رسالة جديدة
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap tabular-nums">
                        <span>{formatArabicDateTime(fb.submittedAtMs)}</span>
                        {matchedCustomer?.phone && (
                          <>
                            <span>·</span>
                            <span dir="ltr" className="font-mono-num">
                              {matchedCustomer.phone}
                            </span>
                          </>
                        )}
                        {frameOrLens && (
                          <>
                            <span>·</span>
                            <span className="truncate">{frameOrLens}</span>
                          </>
                        )}
                      </p>
                    </div>

                    {hasPendingAdjustment ? (
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>يحتاج ضبط</span>
                      </span>
                    ) : fb.needsAdjustment && fb.adjustmentStatus === 'resolved' ? (
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم الضبط</span>
                      </span>
                    ) : null}
                  </div>

                  {/* Ratings Breakdown */}
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#f3f9fd] dark:bg-[#101c28] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        النظارة
                      </span>
                      <div className="flex items-center gap-1.5">
                        {renderStarRow(fb.glassesRating)}
                        <span className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {fb.glassesRating}/5
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-r border-slate-200 dark:border-slate-800 pr-2.5">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        الخدمة
                      </span>
                      <div className="flex items-center gap-1.5">
                        {renderStarRow(fb.serviceRating)}
                        <span className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {fb.serviceRating}/5
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Customer Message Content */}
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-[#f8fbfe] dark:bg-[#0d1722] p-3 space-y-1">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <MessageSquareText className="w-3.5 h-3.5 text-[#c9a24b]" />
                      <span>رسالة العميل</span>
                    </div>
                    {fb.comment.trim() ? (
                      <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                        {fb.comment}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        أرسل العميل التقييم بدون رسالة نصية إضافية.
                      </p>
                    )}
                  </div>

                  {/* Adjustment Request Details */}
                  {fb.needsAdjustment && (
                    <div
                      className={`rounded-xl border p-3 space-y-2 ${
                        hasPendingAdjustment
                          ? 'border-amber-200 dark:border-amber-800 bg-amber-50/75 dark:bg-amber-950/30'
                          : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-extrabold inline-flex items-center gap-1.5 ${
                            hasPendingAdjustment
                              ? 'text-amber-800 dark:text-amber-200'
                              : 'text-emerald-800 dark:text-emerald-200'
                          }`}
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>
                            {hasPendingAdjustment
                              ? 'طلب ضبط للنظارة أو الخدمة'
                              : 'تم تنفيذ الضبط وحل الملاحظة'}
                          </span>
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        {fb.adjustmentDetails.trim()
                          ? fb.adjustmentDetails
                          : 'طلب العميل مراجعة أو ضبط النظارة بعد الاستلام.'}
                      </p>
                    </div>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {hasPendingAdjustment && (
                    <button
                      type="button"
                      onClick={() => onResolveAdjustment(fb.tok)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تم حل الضبط</span>
                    </button>
                  )}

                  <a
                    href={replyWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>رد عبر واتساب</span>
                  </a>

                  {matchedCustomer && (
                    <button
                      type="button"
                      onClick={() => onOpenCustomerOrder(matchedCustomer)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#c9a24b]" />
                      <span>عرض الطلب</span>
                    </button>
                  )}

                  {armedDeleteTok === fb.tok ? (
                    <div className="inline-flex items-center gap-1.5 mr-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setArmedDeleteTok(null);
                          onDeleteFeedback(fb.tok);
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>تأكيد الحذف</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setArmedDeleteTok(null)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setArmedDeleteTok(fb.tok)}
                      aria-label={`حذف تقييم ${fb.customerName}`}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-[#101c28] text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/35 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap mr-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
