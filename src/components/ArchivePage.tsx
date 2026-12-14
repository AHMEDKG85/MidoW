import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  Copy,
  Eye,
  MessageCircle,
  Printer,
  RotateCcw,
  Search,
  Star,
  Wrench,
} from 'lucide-react';
import {
  CustomerRecord,
  OrderFeedbackRecord,
  ShopSettings,
} from '../types/optics';
import {
  buildFeedbackWhatsAppDispatch,
  calculateRemaining,
  filterArchivedOrders,
  formatArabicDateTime,
  formatArabicPickupDate,
  resolveCustomerTrackingUrl,
  summarizeOrderFeedbacks,
} from '../utils/optics';

interface ArchivePageProps {
  customers: CustomerRecord[];
  settings: ShopSettings;
  orderFeedbacks: OrderFeedbackRecord[];
  onResolveAdjustment: (tok: string) => void;
  onRestoreOrder: (customerId: string) => void;
  onOpenOrderModal: (customer: CustomerRecord) => void;
  onOpenInvoice: (customer: CustomerRecord) => void;
  onToast: (msg: string) => void;
}

type FeedbackFilter = 'all' | 'needs_adjustment' | 'rated' | 'pending_feedback';

export const ArchivePage: React.FC<ArchivePageProps> = ({
  customers,
  settings,
  orderFeedbacks,
  onResolveAdjustment,
  onRestoreOrder,
  onOpenOrderModal,
  onOpenInvoice,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>('all');

  const allArchived = filterArchivedOrders(customers, '');
  const searchMatched = filterArchivedOrders(customers, search);
  const feedbackMap = new Map<string, OrderFeedbackRecord>(
    orderFeedbacks.map((item) => [item.tok, item])
  );
  const archivedFeedbacks = allArchived
    .map((c) => feedbackMap.get(c.tok))
    .filter((fb): fb is OrderFeedbackRecord => Boolean(fb));
  const summary = summarizeOrderFeedbacks(archivedFeedbacks);

  const filtered = searchMatched.filter((c) => {
    const fb = feedbackMap.get(c.tok);
    if (feedbackFilter === 'needs_adjustment') {
      return Boolean(fb && fb.adjustmentStatus === 'pending');
    }
    if (feedbackFilter === 'rated') {
      return Boolean(fb);
    }
    if (feedbackFilter === 'pending_feedback') {
      return !fb;
    }
    return true;
  });

  const totalCollected = allArchived.reduce((sum, c) => sum + (Number(c.paid) || 0), 0);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  const handleCopyFeedback = async (msg: string, name: string) => {
    try {
      await navigator.clipboard.writeText(msg);
      onToast(`تم نسخ رسالة التقييم لـ ${name}`);
    } catch {
      onToast('تعذر النسخ، حدد النص وانسخه');
    }
  };

  return (
    <section aria-label="أرشيف الطلبات المسلمة" className="space-y-5">
      {/* Summary Header Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
            <Archive className="w-5 h-5 text-[#c9a24b]" />
            <span>أرشيف الطلبات المُسلّمة وتقييمات العملاء</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            يتم حفظ الطلبات المُسلّمة هنا مع إمكانية إرسال رسالة التقييم وطلب الضبط عبر واتساب ومتابعة تقييمات العملاء وحل أي ملاحظات ضبط.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2.5 w-full sm:w-auto">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042]/80 px-3.5 py-2 text-center">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              المؤرشفة
            </div>
            <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
              {allArchived.length}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2 text-center">
            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              تقييمات ({summary.totalCount})
            </div>
            <div className="text-base sm:text-lg font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
              {summary.totalCount > 0 ? `${summary.avgGlassesRating} ★` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 px-3.5 py-2 text-center">
            <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
              يحتاج ضبط
            </div>
            <div className="text-base sm:text-lg font-extrabold text-rose-700 dark:text-rose-300 tabular-nums">
              {summary.pendingAdjustmentCount}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/35 px-3.5 py-2 text-center">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              إجمالي المحصل
            </div>
            <div className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {totalCollected.toLocaleString('en-US')} ج.م
            </div>
          </div>
        </div>
      </div>

      {/* Pending Adjustments Alert Banner */}
      {summary.pendingAdjustmentCount > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/35 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-xl bg-amber-500 text-white grid place-items-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                يوجد {summary.pendingAdjustmentCount}{' '}
                {summary.pendingAdjustmentCount === 1
                  ? 'طلب يحتاج إلى ضبط أو تعديل بعد الاستلام'
                  : 'طلبات تحتاج إلى ضبط أو تعديل بعد الاستلام'}
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                راجع ملاحظات العميل واضغط «تم الضبط» بعد حلها.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setFeedbackFilter(
                feedbackFilter === 'needs_adjustment' ? 'all' : 'needs_adjustment'
              )
            }
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            {feedbackFilter === 'needs_adjustment' ? 'عرض جميع الطلبات' : 'عرض طلبات الضبط'}
          </button>
        </div>
      )}

      {/* Search Bar & Feedback Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="تصفية تقييمات الأرشيف"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800"
        >
          {[
            ['all', `الكل (${allArchived.length})`],
            ['needs_adjustment', `يحتاج ضبط (${summary.pendingAdjustmentCount})`],
            ['rated', `تم التقييم (${summary.totalCount})`],
            ['pending_feedback', `بانتظار التقييم (${Math.max(0, allArchived.length - summary.totalCount)})`],
          ].map(([key, label]) => {
            const active = feedbackFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFeedbackFilter(key as FeedbackFilter)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#c9a24b] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-[#c9a24b] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في الأرشيف بالاسم، الهاتف، الشمبر، العدسة أو الكود..."
            aria-label="بحث في أرشيف الطلبات"
            className="w-full min-h-[42px] pr-10 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b]"
          />
        </div>
      </div>

      {/* Empty States or Archived Orders Grid */}
      {allArchived.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center space-y-2">
          <Archive className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-600" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            لا توجد طلبات مؤرشفة حتى الآن
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            عند الضغط على «استلام النظارة» لأي طلب في صفحة الطلبات، سينتقل إلى الأرشيف تلقائياً وتُجهّز رسالة التقييم للعميل.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center space-y-2">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            لا توجد طلبات مطابقة للتصفية أو البحث الحالي
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setFeedbackFilter('all');
            }}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] cursor-pointer"
          >
            إعادة ضبط التصفية
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((c) => {
            const remaining = calculateRemaining(c.total, c.paid);
            const deliveredAt = c.hist?.[4];
            const feedback = feedbackMap.get(c.tok);
            const trackingUrl = resolveCustomerTrackingUrl({
              origin,
              pathname,
              customer: c,
              publicBaseUrl: settings.publicBaseUrl,
              trackingPortalUrl: settings.trackingPortalUrl,
            });
            const feedbackDispatch = buildFeedbackWhatsAppDispatch({
              customer: c,
              trackingUrl,
              template: settings.feedbackWaTemplate,
              shopName: settings.shopName,
            });
            const hasPendingAdjustment = feedback?.adjustmentStatus === 'pending';

            return (
              <article
                key={c.id}
                className={`rounded-2xl border bg-white dark:bg-[#15232f] p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  hasPendingAdjustment
                    ? 'border-amber-400 dark:border-amber-600'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-bold text-base truncate">{c.name}</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap mt-0.5">
                        <span dir="ltr" className="font-mono-num">
                          {c.phone || 'بدون رقم'}
                        </span>
                        <span>·</span>
                        <span>
                          {[c.frame, c.lens].filter(Boolean).join(' / ') || 'طلب نظارة'}
                        </span>
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تم التسليم</span>
                    </span>
                  </div>

                  {/* Financial Summary */}
                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#f3f9fd] dark:bg-[#1b3042]/70 border border-slate-200/80 dark:border-slate-700/70 p-2.5 text-center text-xs tabular-nums">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">الكلي</div>
                      <div className="font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {c.total} ج.م
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">المدفوع</div>
                      <div className="font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        {c.paid} ج.م
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">الباقي</div>
                      <div
                        className={`font-extrabold mt-0.5 ${
                          remaining > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {remaining > 0 ? `${remaining} ج.م` : 'خالص'}
                      </div>
                    </div>
                  </div>

                  {/* Customer Feedback & Adjustment Details */}
                  {feedback && (
                    <div
                      className={`rounded-xl border p-3 text-xs space-y-2 ${
                        hasPendingAdjustment
                          ? 'border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30'
                          : 'border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-3 font-bold text-[#8f6c1e] dark:text-[#e8cf8b] tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Star className="w-3.5 h-3.5 fill-[#c9a24b] text-[#c9a24b]" />
                            <span>النظارة: {feedback.glassesRating}/5</span>
                          </span>
                          <span>·</span>
                          <span>الخدمة: {feedback.serviceRating}/5</span>
                        </div>
                        {feedback.needsAdjustment && (
                          <span
                            className={`font-extrabold inline-flex items-center gap-1 ${
                              hasPendingAdjustment
                                ? 'text-amber-800 dark:text-amber-300'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>
                              {hasPendingAdjustment ? 'يحتاج ضبط' : 'تم الضبط ✓'}
                            </span>
                          </span>
                        )}
                      </div>

                      {feedback.needsAdjustment && feedback.adjustmentDetails && (
                        <p className="text-slate-800 dark:text-slate-100 font-semibold leading-relaxed">
                          مطلوب ضبطه: {feedback.adjustmentDetails}
                        </p>
                      )}

                      {feedback.comment && (
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          رأي العميل: {feedback.comment}
                        </p>
                      )}

                      {hasPendingAdjustment && (
                        <button
                          type="button"
                          onClick={() => onResolveAdjustment(c.tok)}
                          className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>تم الضبط ✓</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Dates & Tracking Token */}
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
                      <span>
                        تسجيل: {formatArabicDateTime(c.date)}
                        {c.pickupDate ? ` · استلام: ${formatArabicPickupDate(c.pickupDate)}` : ''}
                        {deliveredAt ? ` · سُلّمت: ${formatArabicDateTime(deliveredAt)}` : ''}
                      </span>
                    </span>
                    <a
                      href={`#track-${c.tok}`}
                      dir="ltr"
                      className="font-mono-num truncate max-w-[160px] hover:text-[#c9a24b] underline decoration-dotted"
                    >
                      #track-{c.tok}
                    </a>
                  </div>
                </div>

                {/* Archive Actions */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <a
                    href={feedbackDispatch.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[140px] min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-[0.98] whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>إرسال تقييم واتساب</span>
                  </a>

                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyFeedback(feedbackDispatch.message, c.name)
                    }
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>نسخ التقييم</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRestoreOrder(c.id)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>استرجاع للطلبات</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenOrderModal(c)}
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-4 h-4 shrink-0" />
                    <span>التفاصيل</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenInvoice(c)}
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4 shrink-0" />
                    <span>فاتورة</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
