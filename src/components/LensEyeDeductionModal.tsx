import React, { useEffect } from 'react';
import { Eye, Glasses, X } from 'lucide-react';
import {
  LensDeductionEyeMode,
  LensEyeDeductionSummary,
  LensEyeOptionInfo,
} from '../utils/lensOrders';

interface LensEyeDeductionModalProps {
  isOpen: boolean;
  customerName: string;
  summary: LensEyeDeductionSummary | null;
  lang?: 'ar' | 'en';
  onSelect: (mode: LensDeductionEyeMode) => void;
  onCancel: () => void;
}

function formatEyeMeta(items: LensEyeOptionInfo[], lang: 'ar' | 'en'): {
  powerLine: string;
  stockBadge: string;
  isAvailable: boolean;
} {
  if (items.length === 0) {
    return {
      powerLine: '-',
      stockBadge: lang === 'en' ? 'N/A' : 'غير محدد',
      isAvailable: false,
    };
  }
  const first = items[0];
  const powerLine =
    items.length === 1
      ? `${first.lensType} · SPH ${first.sph} / CYL ${first.cyl}`
      : items
          .map((item) => `SPH ${item.sph} / CYL ${item.cyl}`)
          .join(' · ');
  const allAvailable = items.every(
    (item) =>
      (item.status === 'in-stock' || item.status === 'low-stock') &&
      item.availableQty >= item.qty
  );
  const totalAvail = items.reduce((sum, item) => sum + item.availableQty, 0);
  const stockBadge = allAvailable
    ? lang === 'en'
      ? `In stock: ${totalAvail}`
      : `متوفر: ${totalAvail}`
    : lang === 'en'
      ? 'Shortage / missing'
      : totalAvail > 0
        ? `متوفر: ${totalAvail} (ناقص)`
        : 'غير متوفر (نواقص)';

  return { powerLine, stockBadge, isAvailable: allAvailable };
}

export const LensEyeDeductionModal: React.FC<LensEyeDeductionModalProps> = ({
  isOpen,
  customerName,
  summary,
  lang = 'ar',
  onSelect,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onCancel]);

  if (!isOpen || !summary) return null;

  const isEn = lang === 'en';
  const rightMeta = formatEyeMeta(summary.rightItems, lang);
  const leftMeta = formatEyeMeta(summary.leftItems, lang);
  const totalRightQty = summary.rightItems.reduce((sum, item) => sum + item.qty, 0);
  const totalLeftQty = summary.leftItems.reduce((sum, item) => sum + item.qty, 0);
  const totalBothQty = totalRightQty + totalLeftQty;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Select Eyes to Deduct' : 'اختيار العين لخصم العدسات'}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white dark:bg-[#142130] border border-[#c9a24b]/45 shadow-2xl"
        style={{ backgroundImage: 'none' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Glasses className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-extrabold leading-tight">
                {isEn ? 'Deduct Lenses from Stock' : 'خصم العدسات من الاستوك'}
              </h2>
              {customerName && (
                <p className="text-xs font-medium text-white/90 truncate mt-0.5">
                  {customerName}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={isEn ? 'Close' : 'إغلاق'}
            className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 grid place-items-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3 bg-white dark:bg-[#142130]">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100 leading-relaxed">
            {isEn
              ? 'Before deducting from stock, which eye(s) would you like to deduct?'
              : 'قبل خصم العدسات من الاستوك، تحب تخصم أي عين؟'}
          </p>

          <div className="space-y-2.5">
            <button
              type="button"
              data-lens-eye-choice="both"
              onClick={() => onSelect('both')}
              className="w-full text-start p-3.5 rounded-2xl border border-[#c9a24b]/60 bg-[#faf2dc] dark:bg-[#2c2618] hover:border-[#c9a24b] transition cursor-pointer flex items-center justify-between gap-3"
              style={{ backgroundImage: 'none', boxShadow: 'none' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#c9a24b]/20 dark:bg-[#c9a24b]/30 text-[#7d5d16] dark:text-[#f5df94] grid place-items-center shrink-0">
                  <Glasses className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#6d5010] dark:text-[#f7e39c]">
                    {isEn ? 'Both eyes (Right & Left)' : 'الاثنين معاً (يمين وشمال)'}
                  </div>
                  <div className="text-[11px] font-semibold text-[#8c6b1f] dark:text-[#e5cf86] mt-0.5">
                    {isEn
                      ? `Deduct ${totalBothQty} lens(es) — R & L`
                      : `خصم ${totalBothQty} عدسة (العين اليمين والشمال)`}
                  </div>
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-white/80 dark:bg-[#1a1811] text-[#7d5d16] dark:text-[#f5df94] border border-[#c9a24b]/40">
                R + L
              </span>
            </button>

            <button
              type="button"
              data-lens-eye-choice="R"
              onClick={() => onSelect('R')}
              className="w-full text-start p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1a293a] hover:border-[#c9a24b]/70 transition cursor-pointer flex items-start justify-between gap-3"
              style={{ backgroundImage: 'none', boxShadow: 'none' }}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 grid place-items-center shrink-0">
                  <Eye className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isEn ? 'Right eye only (R)' : 'عين يمين فقط (R)'}
                  </div>
                  <div
                    dir="ltr"
                    className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5 truncate"
                  >
                    {rightMeta.powerLine}
                  </div>
                  <span
                    className={`inline-block mt-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      rightMeta.isAvailable
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {rightMeta.stockBadge}
                  </span>
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-white dark:bg-[#111c29] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600">
                R · {totalRightQty}
              </span>
            </button>

            <button
              type="button"
              data-lens-eye-choice="L"
              onClick={() => onSelect('L')}
              className="w-full text-start p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1a293a] hover:border-[#c9a24b]/70 transition cursor-pointer flex items-start justify-between gap-3"
              style={{ backgroundImage: 'none', boxShadow: 'none' }}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 grid place-items-center shrink-0">
                  <Eye className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isEn ? 'Left eye only (L)' : 'عين شمال فقط (L)'}
                  </div>
                  <div
                    dir="ltr"
                    className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5 truncate"
                  >
                    {leftMeta.powerLine}
                  </div>
                  <span
                    className={`inline-block mt-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      leftMeta.isAvailable
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {leftMeta.stockBadge}
                  </span>
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-white dark:bg-[#111c29] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600">
                L · {totalLeftQty}
              </span>
            </button>
          </div>

          <div className="pt-1">
            <button
              type="button"
              data-lens-eye-choice="cancel"
              onClick={onCancel}
              className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192839] text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f3145] transition cursor-pointer"
              style={{ backgroundImage: 'none', boxShadow: 'none' }}
            >
              {isEn ? 'Skip lens deduction (Cancel)' : 'تخطي خصم العدسات الآن (إلغاء)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
