import React from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Copy,
  Database,
  ExternalLink,
  GitBranch,
  PackageCheck,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  LENS_INVENTORY_SITE_URL,
  MIDO_LENS_GITHUB_URL,
} from '../lib/lensInventory';
import { LensInventorySnapshot } from '../types/optics';
import {
  formatMissingLensOrderSummary,
  LensMissingOrder,
  LensMissingOrderStatus,
} from '../utils/lensOrders';
import { readUploadedTextFile } from '../utils/customerBackup';

interface LensInventoryPanelProps {
  lensUser: User | null;
  inventory: LensInventorySnapshot | null;
  summary: { sheetCount: number; stockedPowersCount: number; totalUnits: number };
  syncError: string | null;
  missingOrders?: LensMissingOrder[];
  onImportJsonText: (jsonText: string) => LensInventorySnapshot;
  onClearInventory: () => void;
  onUpdateMissingOrderStatus?: (
    orderId: string,
    status: LensMissingOrderStatus
  ) => void;
  onRemoveMissingOrder?: (orderId: string) => void;
  onDismissError: () => void;
  onToast: (msg: string) => void;
}

const MISSING_STATUS_LABELS: Record<LensMissingOrderStatus, string> = {
  pending: 'معلق للطلب',
  ordered: 'تم الطلب من الشركة',
  fulfilled: 'تم الاستلام',
  cancelled: 'ملغي',
};

export const LensInventoryPanel: React.FC<LensInventoryPanelProps> = ({
  lensUser,
  inventory,
  summary,
  syncError,
  missingOrders = [],
  onImportJsonText,
  onClearInventory,
  onUpdateMissingOrderStatus,
  onRemoveMissingOrder,
  onDismissError,
  onToast,
}) => {

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const rawText = (await readUploadedTextFile(file)).replace(/^\uFEFF/, '');
      const parsed = onImportJsonText(rawText);
      onToast(
        `تم استيراد بيانات مخزن العدسات (${Object.keys(parsed.sheets).length} صفحات)`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ملف مخزن العدسات غير صالح');
    } finally {
      input.value = '';
    }
  };

  const handleCopyText = async (text: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(toastMsg);
    } catch {
      onToast('تعذر النسخ التلقائي');
    }
  };

  const pendingOrders = missingOrders.filter((o) => o.status === 'pending');

  return (
    <section
      aria-label="ربط مخزن العدسات"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <Database className="w-5 h-5 text-[#c9a24b]" />
            <span>الربط التلقائي مع مخزن العدسات (Lens Inventory)</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            يتحقق البرنامج تلقائياً من العين اليمين (R) والشمال (L) كلٍ على حدة — يخصم المتوفر فقط ويُنشئ طلب شركة للعدسة الناقصة فقط.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={LENS_INVENTORY_SITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#c9a24b]" />
            <span>فتح موقع مخزن العدسات</span>
          </a>

          <a
            href={MIDO_LENS_GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <GitBranch className="w-3.5 h-3.5 text-[#c9a24b]" />
            <span>مستودع GitHub للعدسات</span>
          </a>
        </div>
      </div>

      {/* Status + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#f3f9fd] dark:bg-[#1b3042]/70 border border-slate-200/80 dark:border-slate-700/70 px-3.5 py-3">
        <div className="text-xs sm:text-sm space-y-0.5">
          {inventory ? (
            <div className="flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {inventory.source === 'cloud' && lensUser
                  ? `متصل سحابياً تلقائياً (${lensUser.email || 'حساب الإدارة'})`
                  : 'مربوط عبر نسخة مخزن العدسات'}
              </span>
            </div>
          ) : (
            <div className="font-bold text-slate-700 dark:text-slate-200">
              {lensUser
                ? `متصل بنفس حساب الإدارة (${lensUser.email || 'حساب المحل'}) — بانتظار بيانات العدسات`
                : 'المخزن غير مربوط بعد'}
            </div>
          )}
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {inventory
              ? `${summary.sheetCount} صفحات عدسات · ${summary.stockedPowersCount} مقاس متوفر · ${summary.totalUnits} قطعة`
              : 'تتم المزامنة تلقائياً عبر حساب البرنامج الموحد أو عبر استيراد ملف النسخة الاحتياطية (.json).'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-[#c9a24b]" />
            <span>استيراد ملف المخزن (.json)</span>
            <input
              type="file"
              accept=".json,.txt,application/json,text/plain,application/octet-stream"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
            />
          </label>

          {inventory && !lensUser && (
            <button
              type="button"
              onClick={() => {
                onClearInventory();
                onToast('تم مسح نسخة المخزن المحلية');
              }}
              aria-label="مسح نسخة مخزن العدسات"
              title="مسح نسخة المخزن"
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 inline-flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Actionable Error Banner for Lens Inventory */}
      {syncError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <p className="font-bold">تعذر مزامنة مخزن العدسات السحابي</p>
              <p className="opacity-90 break-words">{syncError}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismissError}
            aria-label="إغلاق التنبيه"
            className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-rose-200/60 dark:hover:bg-rose-900/50 grid place-items-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Missing-Eye Factory Orders Section */}
      <div
        aria-label="طلبات عدسات الشركة — الكمية الناقصة فقط"
        className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-[#f8fbfd] dark:bg-[#101c28] p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#c9a24b]" />
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
              طلبات عدسات الشركة — الكمية الناقصة فقط
            </h3>
            {pendingOrders.length > 0 && (
              <span className="text-xs font-bold tabular-nums text-rose-700 dark:text-rose-400">
                ({pendingOrders.length} قيد الانتظار)
              </span>
            )}
          </div>

          {pendingOrders.length > 0 && (
            <button
              type="button"
              onClick={() =>
                void handleCopyText(
                  pendingOrders.map((o) => formatMissingLensOrderSummary(o)).join('\n---\n'),
                  `تم نسخ ${pendingOrders.length} طلب عدسات ناقصة`
                )
              }
              className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span>نسخ جميع الطلبات المعلقة</span>
            </button>
          )}
        </div>

        {missingOrders.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            لا توجد عدسات ناقصة مسجلة حالياً — عند تسليم أي فاتورة بمقاس غير متوفر لإحدى العينين سيظهر هنا طلب للعين الناقصة فقط (qty = 1).
          </p>
        ) : (
          <div className="space-y-2">
            {missingOrders.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-100">
                    <span>{order.customerName}</span>
                    <span className="text-[#8f6c1e] dark:text-[#e8cf8b]">
                      · العين {order.eye === 'R' ? 'اليمين (R)' : 'الشمال (L)'} (
                      {order.usageRole === 'reading' ? 'قراءة' : 'مسافات'})
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-semibold">
                      · {order.lensType}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span dir="ltr" className="font-mono-num font-bold">
                      SPH {order.sph} | CYL {order.cyl} | AXIS {order.axis}
                    </span>
                    <span className="font-bold text-rose-700 dark:text-rose-400">
                      · الكمية: {order.qty} ({order.sourceNote})
                    </span>
                    <span
                      className={`font-bold ${
                        order.status === 'fulfilled'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : order.status === 'ordered'
                          ? 'text-sky-700 dark:text-sky-400'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      · {MISSING_STATUS_LABELS[order.status]}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        formatMissingLensOrderSummary(order),
                        'تم نسخ بيانات العدسة الناقصة للشركة'
                      )
                    }
                    className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3 text-[#c9a24b]" />
                    <span>نسخ</span>
                  </button>
                  {onUpdateMissingOrderStatus && order.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateMissingOrderStatus(order.id, 'ordered');
                        onToast('تم تحديث الحالة إلى: تم الطلب من الشركة');
                      }}
                      className="min-h-[32px] px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>تم الطلب</span>
                    </button>
                  )}
                  {onUpdateMissingOrderStatus &&
                    (order.status === 'pending' || order.status === 'ordered') && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateMissingOrderStatus(order.id, 'fulfilled');
                          onToast('تم تسجيل استلام العدسة الناقصة');
                        }}
                        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <PackageCheck className="w-3 h-3" />
                        <span>تم الاستلام</span>
                      </button>
                    )}
                  {onRemoveMissingOrder && (
                    <button
                      type="button"
                      aria-label={`حذف طلب ${order.customerName}`}
                      onClick={() => {
                        onRemoveMissingOrder(order.id);
                        onToast('تم حذف الطلب من قائمة النواقص');
                      }}
                      className="min-h-[32px] min-w-[32px] rounded-lg bg-rose-50 dark:bg-rose-950/45 text-rose-700 dark:text-rose-400 grid place-items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
