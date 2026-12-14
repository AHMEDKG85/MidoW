import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Cake,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  Image as ImageIcon,
  KeyRound,
  MessageCircle,
  MessageSquare,
  PackageCheck,
  Printer,
  QrCode,
  Search,
  Share2,
} from 'lucide-react';
import {
  CustomerRecord,
  DEFAULT_BIRTHDAY_WA_TEMPLATE,
  LensInventorySnapshot,
  ORDER_STAGES,
  ShopSettings,
  USAGE_TYPE_LABELS,
} from '../types/optics';
import {
  buildBirthdayWhatsAppDispatch,
  buildStageWhatsAppDispatch,
  buildWhatsAppUrl,
  collectTodaysBirthdays,
  formatArabicBirthday,
  formatArabicDateTime,
  formatArabicPickupDate,
  getPickupUrgency,
  resolveCustomerTrackingUrl,
} from '../utils/optics';
import { deriveTrackingCode, sanitizeTrackingPin } from '../utils/trackingSync';
import {
  copyReceiptImageToClipboard,
  shareReceiptImageWithLink,
  triggerImageDownload,
} from '../utils/receiptImage';
import { EyeLensStatusBadge } from './EyeLensStatusBadge';

export interface WhatsAppDispatchItem {
  customer: CustomerRecord;
  trackingUrl: string;
  waUrl: string;
  smsUrl?: string;
  message: string;
  isReadyNotification?: boolean;
  triggeredAt: number;
  receiptImageUrl?: string;
  receiptImageFile?: File;
  receiptImageBlob?: Blob;
  receiptFilename?: string;
}

interface OrdersWhatsAppPageProps {
  customers: CustomerRecord[];
  settings: ShopSettings;
  isCloudSignedIn: boolean;
  pendingDispatch: WhatsAppDispatchItem | null;
  lensInventory: LensInventorySnapshot | null;
  onClearDispatch: () => void;
  onAdvanceStage: (customerId: string, nextStage: number) => void;
  onMarkDelivered: (customerId: string) => void | Promise<boolean | void>;
  deliveringCustomerIds?: string[];
  onOpenOrderModal: (customer: CustomerRecord) => void;
  onOpenInvoice: (customer: CustomerRecord) => void;
  pendingAdjustmentCount?: number;
  onOpenReviews?: () => void;
  onToast: (msg: string) => void;
}

export const OrdersWhatsAppPage: React.FC<OrdersWhatsAppPageProps> = ({
  customers,
  settings,
  isCloudSignedIn,
  pendingDispatch,
  lensInventory,
  onClearDispatch,
  onAdvanceStage,
  onMarkDelivered,
  deliveringCustomerIds = [],
  onOpenOrderModal,
  onOpenInvoice,
  pendingAdjustmentCount = 0,
  onOpenReviews,
  onToast,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'ready' | 'due'>('all');
  const [search, setSearch] = useState('');
  const dispatchCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pendingDispatch?.isReadyNotification && dispatchCardRef.current) {
      dispatchCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [pendingDispatch?.triggeredAt, pendingDispatch?.isReadyNotification]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';

  // Orders page only lists non-delivered orders; delivered customers remain in Customers page
  const activeOrders = customers.filter((c) => !c.delivered);

  // Birthday reminders apply across all saved customers (active & past delivered)
  const todaysBirthdays = collectTodaysBirthdays(customers);

  const urgentOrders = activeOrders.filter((c) => {
    const u = getPickupUrgency(c.pickupDate, c.delivered);
    return u.level === 'overdue' || u.level === 'today' || u.level === 'soon';
  });

  const trimmed = search.trim().toLowerCase();
  const filtered = activeOrders.filter((c) => {
    if (filter === 'active' && c.status >= 4) return false;
    if (filter === 'ready' && c.status < 4) return false;
    if (filter === 'due') {
      const u = getPickupUrgency(c.pickupDate, c.delivered);
      if (u.level !== 'overdue' && u.level !== 'today' && u.level !== 'soon') {
        return false;
      }
    }
    if (!trimmed) return true;
    return (
      c.name.toLowerCase().includes(trimmed) ||
      c.phone.toLowerCase().includes(trimmed)
    );
  });

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(label);
    } catch {
      onToast('تعذر النسخ، يمكنك تحديد النص ونسخه يدوياً');
    }
  };

  return (
    <section aria-label="متابعة الطلبات وإرسال واتساب تلقائي" className="space-y-5">

      {/* Pending Customer Adjustment Requests Alert */}
      {pendingAdjustmentCount > 0 && (
        <div
          role="alert"
          aria-label="طلبات ضبط بعد التسليم"
          className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/35 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-xl bg-amber-500 text-white grid place-items-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                يوجد {pendingAdjustmentCount}{' '}
                {pendingAdjustmentCount === 1
                  ? 'عميل طلب ضبطاً بعد الاستلام'
                  : 'عملاء طلبوا ضبطاً بعد الاستلام'}
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                افتح صفحة التقييمات لمراجعة رسالة العميل وتفاصيل الضبط المطلوب.
              </p>
            </div>
          </div>
          {onOpenReviews && (
            <button
              type="button"
              onClick={onOpenReviews}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              مراجعة طلبات الضبط
            </button>
          )}
        </div>
      )}

      {/* Customer Birthdays Today (only shown when a customer has a birthday today) */}
      {todaysBirthdays.length > 0 && (
        <div
          role="region"
          aria-label="تهنئة أعياد ميلاد العملاء اليوم"
          className="rounded-2xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1a2936] p-4 sm:p-5 space-y-3"
        >
          <div className="space-y-1">
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <Cake className="w-5 h-5 text-[#c9a24b]" />
              <span>
                أعياد ميلاد العملاء اليوم ({todaysBirthdays.length})
              </span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {`يوجد ${todaysBirthdays.length} ${todaysBirthdays.length === 1 ? 'عميل عيد ميلاده اليوم' : 'عملاء عيد ميلادهم اليوم'} — أرسل التهنئة المخصصة عبر واتساب بضغطة واحدة.`}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            {todaysBirthdays.map((c) => {
              const dispatch = buildBirthdayWhatsAppDispatch({
                customer: c,
                template: settings.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE,
                shopName: settings.shopName,
              });
              return (
                <div
                  key={`bday-${c.id}`}
                  className="rounded-xl border border-[#e3cc92] dark:border-[#6e5621] bg-white dark:bg-[#15232f] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{c.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap mt-0.5">
                        <span dir="ltr" className="font-mono-num">
                          {c.phone || 'بدون رقم هاتف'}
                        </span>
                        {c.birthday && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">
                              تاريخ الميلاد: {formatArabicBirthday(c.birthday)}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 bg-[#f3f9fd] dark:bg-[#0d1722] rounded-xl p-2.5 whitespace-pre-line leading-relaxed">
                    {dispatch.message}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={dispatch.waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-w-[140px] min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>إرسال تهنئة واتساب</span>
                    </a>
                    <a
                      href={dispatch.smsUrl}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>SMS</span>
                    </a>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(dispatch.message, `تم نسخ تهنئة عيد ميلاد ${c.name}`)
                      }
                      aria-label={`نسخ تهنئة ${c.name}`}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Auto-Prepared Customer Phone Dispatch Card */}
      {pendingDispatch && (
        <div
          ref={dispatchCardRef}
          role="region"
          aria-label="إشعار جاهز للإرسال على هاتف العميل"
          className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
            pendingDispatch.isReadyNotification
              ? 'border-emerald-400 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/45 shadow-sm'
              : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/35'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex-1 min-w-[220px]">
              <p className="text-xs sm:text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5 flex-wrap">
                <span>
                  {pendingDispatch.isReadyNotification
                    ? `تم تجهيز إشعار جاهزية الاستلام للعميل: ${pendingDispatch.customer.name}`
                    : `تم حفظ صورة الوصل وتجهيز رابط المتابعة للعميل: ${pendingDispatch.customer.name}`}
                </span>
                {pendingDispatch.customer.phone && (
                  <span dir="ltr" className="font-mono-num text-xs bg-white/80 dark:bg-slate-900/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                    {pendingDispatch.customer.phone}
                  </span>
                )}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      deriveTrackingCode(pendingDispatch.customer),
                      `تم نسخ رمز الطلب ${deriveTrackingCode(pendingDispatch.customer)}`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white/90 dark:bg-slate-900/70 px-2.5 py-1 text-xs font-bold text-emerald-900 dark:text-emerald-200 hover:border-[#c9a24b] cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5 text-[#c9a24b]" />
                  <span>رمز الطلب:</span>
                  <span dir="ltr" className="font-mono-num">
                    {deriveTrackingCode(pendingDispatch.customer)}
                  </span>
                </button>
                {sanitizeTrackingPin(pendingDispatch.customer.trackingPin) && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        sanitizeTrackingPin(pendingDispatch.customer.trackingPin),
                        `تم نسخ رمز الدخول (PIN): ${sanitizeTrackingPin(pendingDispatch.customer.trackingPin)}`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white/90 dark:bg-slate-900/70 px-2.5 py-1 text-xs font-bold text-emerald-900 dark:text-emerald-200 hover:border-[#c9a24b] cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#c9a24b]" />
                    <span>رمز الدخول (PIN):</span>
                    <span dir="ltr" className="font-mono-num tracking-widest">
                      {sanitizeTrackingPin(pendingDispatch.customer.trackingPin)}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void handleCopy(
                      pendingDispatch.trackingUrl,
                      'تم نسخ رابط المتابعة'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white/90 dark:bg-slate-900/70 px-2.5 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:border-[#c9a24b] cursor-pointer max-w-full"
                >
                  <Copy className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
                  <span dir="ltr" className="font-mono-num truncate max-w-[230px]">
                    {pendingDispatch.trackingUrl}
                  </span>
                </button>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200 mt-1.5 whitespace-pre-line leading-relaxed">
                {pendingDispatch.message}
              </p>
            </div>
            <div className="flex items-start gap-2">
              {pendingDispatch.receiptImageUrl && (
                <button
                  type="button"
                  onClick={() => onOpenInvoice(pendingDispatch.customer)}
                  title="معاينة وطباعة وصل الكاشير"
                  className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white p-1 shadow-xs hover:border-[#c9a24b] transition-colors cursor-pointer shrink-0"
                >
                  <img
                    src={pendingDispatch.receiptImageUrl}
                    alt={`صورة وصل ${pendingDispatch.customer.name}`}
                    className="w-20 h-28 object-cover object-top rounded-lg"
                  />
                </button>
              )}
              <button
                type="button"
                onClick={onClearDispatch}
                aria-label="إغلاق إشعار العميل"
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
              >
                إغلاق ✕
              </button>
            </div>
          </div>
          {!pendingDispatch.customer.phone && (
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl px-3 py-2">
              ملاحظة: لم يتم تسجيل رقم هاتف لهذا العميل، يمكنك إضافة رقمه أو اختيار جهة الاتصال عند الإرسال.
            </p>
          )}
          {!isCloudSignedIn && (
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl px-3 py-2">
              تنبيه: لم يتم ربط حساب Google حالياً، لذلك يرجى ربط الحساب من الشريط العلوي حتى تُرفع حالة الطلب تلقائياً ويتمكن العميل من متابعة طلبه عبر الرابط المباشر.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {pendingDispatch.receiptImageFile && pendingDispatch.receiptImageBlob && (
              <button
                type="button"
                onClick={() => {
                  if (!pendingDispatch.receiptImageFile || !pendingDispatch.receiptImageBlob) return;
                  void shareReceiptImageWithLink({
                    file: pendingDispatch.receiptImageFile,
                    blob: pendingDispatch.receiptImageBlob,
                    filename: pendingDispatch.receiptFilename || 'receipt.png',
                    title: `وصل ${pendingDispatch.customer.name} — ${settings.shopName || 'Mido Optics'}`,
                    message: pendingDispatch.message,
                  }).then((res) => {
                    if (res === 'shared-file') {
                      onToast('تم إرسال صورة الوصل مع رابط المتابعة للعميل');
                    } else if (res === 'copied-and-downloaded') {
                      onToast('تم تنزيل ونسخ صورة الوصل — الصقها في محادثة واتساب مع الرابط');
                    }
                  });
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>إرسال صورة الوصل + الرابط</span>
              </button>
            )}
            <a
              href={pendingDispatch.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (!pendingDispatch.receiptImageBlob) return;
                void copyReceiptImageToClipboard(pendingDispatch.receiptImageBlob).then((copied) => {
                  if (copied) {
                    onToast('تم نسخ صورة الوصل — الصقها (Ctrl+V / لصق) داخل واتساب مع الرابط');
                  }
                });
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>
                {pendingDispatch.isReadyNotification
                  ? 'إرسال إشعار واتساب للعميل'
                  : 'فتح واتساب (صورة + رابط)'}
              </span>
            </a>
            {pendingDispatch.receiptImageBlob && (
              <button
                type="button"
                onClick={() => {
                  if (!pendingDispatch.receiptImageBlob) return;
                  triggerImageDownload(
                    pendingDispatch.receiptImageBlob,
                    pendingDispatch.receiptFilename || 'receipt.png'
                  );
                  onToast('تم تنزيل صورة الوصل (PNG)');
                }}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 hover:border-[#c9a24b] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#c9a24b]" />
                <span>تنزيل الصورة</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenInvoice(pendingDispatch.customer)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 hover:border-[#c9a24b] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4 text-[#c9a24b]" />
              <span>طباعة كاشير</span>
            </button>
            {pendingDispatch.smsUrl && (
              <a
                href={pendingDispatch.smsUrl}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <MessageSquare className="w-4 h-4" />
                <span>SMS</span>
              </a>
            )}
            <button
              type="button"
              onClick={() =>
                void handleCopy(pendingDispatch.message, 'تم نسخ نص الإشعار والرابط')
              }
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>نسخ الرسالة</span>
            </button>
          </div>
          {pendingDispatch.receiptImageUrl && (
            <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>تم تنزيل صورة الوصل تلقائياً على جهازك ونسخها للحافظة لسهولة إرسالها للعميل مع رابط المتابعة.</span>
            </p>
          )}
        </div>
      )}

      {/* Visual Alert Banner for Approaching / Overdue Pickup Dates */}
      {urgentOrders.length > 0 && (
        <div
          role="alert"
          aria-label="تنبيه مواعيد التسليم القريبة"
          className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/35 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-xl bg-amber-500 text-white grid place-items-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
                تنبيه موعد التسليم: {urgentOrders.length}{' '}
                {urgentOrders.length === 1 ? 'نظارة اقترب أو حان موعد تسليمها' : 'نظارات اقترب أو حان موعد تسليمها'}
              </p>
              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                {urgentOrders
                  .slice(0, 3)
                  .map(
                    (o) =>
                      `${o.name} (${getPickupUrgency(o.pickupDate, o.delivered).label})`
                  )
                  .join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFilter(filter === 'due' ? 'all' : 'due')}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            {filter === 'due' ? 'عرض جميع الطلبات' : 'عرض الطلبات العاجلة'}
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="تصفية الطلبات"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800"
        >
          {[
            ['all', `الكل (${activeOrders.length})`],
            ['active', `قيد التجهيز (${activeOrders.filter((c) => c.status < 4).length})`],
            ['ready', `جاهز للاستلام (${activeOrders.filter((c) => c.status >= 4).length})`],
            ['due', `قرب التسليم (${urgentOrders.length})`],
          ].map(([key, label]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key as 'all' | 'active' | 'ready' | 'due')}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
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

        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-[#c9a24b] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في الطلبات..."
            aria-label="بحث في الطلبات"
            className="w-full min-h-[42px] pr-10 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b]"
          />
        </div>
      </div>

      {/* Orders List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {activeOrders.length === 0
            ? 'لا توجد طلبات قيد المتابعة حالياً.'
            : 'لا توجد طلبات في هذا التصنيف حالياً.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((c) => {
            const stage = Math.max(0, Math.min(4, c.status || 0));
            const trackingUrl = resolveCustomerTrackingUrl({
              origin,
              pathname,
              customer: c,
              publicBaseUrl: settings.publicBaseUrl,
              trackingPortalUrl: settings.trackingPortalUrl,
            });
            const trackingCode = deriveTrackingCode(c);
            const trackingPin = sanitizeTrackingPin(c.trackingPin);
            const waUrl = buildWhatsAppUrl({
              customer: c,
              trackingUrl,
              template: settings.waTemplate,
              readyTemplate: settings.readyWaTemplate,
              shopName: settings.shopName,
            });
            const isReady = stage === 4;
            const lastTimestamp = c.hist?.[stage];
            const urgency = getPickupUrgency(c.pickupDate, c.delivered);
            const isUrgentRed = urgency.level === 'overdue' || urgency.level === 'today';
            const isUrgentAmber = urgency.level === 'soon';

            return (
              <article
                key={c.id}
                className={`rounded-2xl border bg-white dark:bg-[#15232f] p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  isUrgentRed
                    ? 'border-rose-400 dark:border-rose-700'
                    : isUrgentAmber
                    ? 'border-amber-400 dark:border-amber-700'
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
                          {[
                            c.frame,
                            c.lens,
                            c.usageType ? USAGE_TYPE_LABELS[c.usageType] : '',
                            Array.isArray(c.glassesItems) && c.glassesItems.length > 1
                              ? `${c.glassesItems.length} نظارات`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' / ') || 'طلب نظارة'}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-bold whitespace-nowrap shrink-0 ${
                        isReady
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-[#a8832f] dark:text-[#e8cf8b]'
                      }`}
                    >
                      {ORDER_STAGES[stage]}
                    </span>
                  </div>

                  {/* 5-step progress bars */}
                  <div className="grid grid-cols-5 gap-1.5" aria-label={`المرحلة ${stage + 1} من 5`}>
                    {ORDER_STAGES.map((label, idx) => (
                      <button
                        key={label}
                        type="button"
                        title={label}
                        onClick={() => onAdvanceStage(c.id, idx)}
                        className={`h-2 rounded-full transition-colors cursor-pointer ${
                          idx <= stage
                            ? isReady
                              ? 'bg-emerald-500'
                              : 'bg-[#c9a24b]'
                            : 'bg-slate-200 dark:bg-slate-700 hover:bg-[#c9a24b]/50'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
                    <span>
                      الخطوة {stage + 1} من 5
                      {lastTimestamp ? ` · ${formatArabicDateTime(lastTimestamp)}` : ''}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span dir="ltr" className="font-mono-num text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                        {trackingCode}
                        {trackingPin ? ` · PIN: ${trackingPin}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(trackingUrl, `تم نسخ رابط متابعة ${c.name}`)}
                        title={trackingUrl}
                        className="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-[11px] font-mono-num text-slate-600 dark:text-slate-300 hover:border-[#c9a24b] truncate max-w-[180px] cursor-pointer"
                        dir="ltr"
                      >
                        {trackingUrl.replace(/^https?:\/\//, '')}
                      </button>
                    </div>
                  </div>

                  {c.pickupDate && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                        isUrgentRed
                          ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 font-bold'
                          : isUrgentAmber
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 font-bold'
                          : 'bg-[#f3f9fd] dark:bg-[#1b3042]/70 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {isUrgentRed || isUrgentAmber ? (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Calendar className="w-3.5 h-3.5 shrink-0 text-[#c9a24b]" />
                        )}
                        <span>
                          موعد التسليم: {formatArabicPickupDate(c.pickupDate)}
                        </span>
                      </span>
                      {urgency.label && <span>{urgency.label}</span>}
                    </div>
                  )}

                  {lensInventory && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <EyeLensStatusBadge
                        eye="R"
                        tuple={c.r}
                        inventory={lensInventory}
                        preferredLensName={c.lens}
                        compact
                      />
                      <EyeLensStatusBadge
                        eye="L"
                        tuple={c.l}
                        inventory={lensInventory}
                        preferredLensName={c.lens}
                        compact
                      />
                    </div>
                  )}
                </div>

                {/* Quick Actions: Prev Stage + Next Stage + Mark Delivered + WhatsApp + Copy + QR */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {stage > 0 && (
                    <button
                      type="button"
                      onClick={() => onAdvanceStage(c.id, stage - 1)}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>المرحلة السابقة</span>
                    </button>
                  )}

                  {stage < 4 ? (
                    <button
                      type="button"
                      onClick={() => onAdvanceStage(c.id, stage + 1)}
                      className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>المرحلة التالية</span>
                    </button>
                  ) : (
                    <span className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>جاهزة</span>
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={deliveringCustomerIds.includes(c.id)}
                    onClick={() => void onMarkDelivered(c.id)}
                    className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed text-xs font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>
                      {deliveringCustomerIds.includes(c.id) ? 'جاري التسليم...' : 'استلام النظارة'}
                    </span>
                  </button>

                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[70px] min-h-[40px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1 shadow-xs transition-all active:scale-[0.98] whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>واتساب</span>
                  </a>

                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        buildStageWhatsAppDispatch({
                          customer: c,
                          trackingUrl,
                          template: settings.waTemplate,
                          readyTemplate: settings.readyWaTemplate,
                          shopName: settings.shopName,
                        }).message,
                        'تم نسخ رسالة المتابعة والرابط'
                      )
                    }
                    aria-label={`نسخ رابط متابعة ${c.name}`}
                    title="نسخ الرسالة والرابط"
                    className="min-h-[40px] min-w-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.98] cursor-pointer shrink-0"
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenInvoice(c)}
                    aria-label={`فاتورة ${c.name}`}
                    title="طباعة كاشير / حفظ صورة الوصل"
                    className="min-h-[40px] min-w-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.98] cursor-pointer shrink-0"
                  >
                    <Printer className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenOrderModal(c)}
                    aria-label={`تفاصيل و QR ${c.name}`}
                    title="تفاصيل الطلب و QR"
                    className="min-h-[40px] min-w-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center justify-center shadow-xs transition-all active:scale-[0.98] cursor-pointer shrink-0"
                  >
                    <QrCode className="w-4 h-4" />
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
