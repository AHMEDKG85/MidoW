import React, { useState } from 'react';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import type { PendingConfirmationItem } from '../../utils/midoAiTypes';

interface ActionConfirmationCardProps {
  item: PendingConfirmationItem;
  onConfirm: (item: PendingConfirmationItem) => Promise<void>;
  onCancel: (id: string) => void;
}

export const ActionConfirmationCard: React.FC<ActionConfirmationCardProps> = ({
  item,
  onConfirm,
  onCancel,
}) => {
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(item);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="تأكيد تنفيذ العملية"
      className="mx-3 mt-2 rounded-2xl border border-amber-400/70 bg-amber-50/95 dark:bg-[#231d12]/95 p-3 shadow-sm space-y-2"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-extrabold text-amber-950 dark:text-amber-100 truncate">
              تأكيد قبل الحفظ والتنفيذ: {item.title}
            </h4>
            <p className="text-[11px] text-amber-800/85 dark:text-amber-300/85">
              راجع الملخص التالي ثم اضغط «تأكيد وتنفيذ» لإتمام العملية في قاعدة البيانات.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={() => onCancel(item.id)}
          aria-label="إلغاء العملية"
          className="w-7 h-7 rounded-full border border-amber-300/60 text-amber-800 dark:text-amber-200 grid place-items-center cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {item.summaryLines.length > 0 && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-xl bg-white/80 dark:bg-[#141a24]/85 p-2.5 border border-amber-200/70 dark:border-amber-800/40 text-xs">
          {item.summaryLines.map((row, idx) => (
            <div key={idx} className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/60 pb-1 last:border-0 last:pb-0">
              <dt className="text-slate-500 dark:text-slate-400 font-semibold">{row.label}:</dt>
              <dd className="font-bold text-slate-900 dark:text-slate-100 tabular-nums text-end" dir="auto">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => onCancel(item.id)}
          className="min-h-[36px] px-3 py-1 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          إلغاء
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleConfirm()}
          className="min-h-[36px] px-4 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          <span>تأكيد وتنفيذ</span>
        </button>
      </div>
    </div>
  );
};
