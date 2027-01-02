import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  InventoryData,
  LowStockAlertItem,
  MonthlyFastItem,
  SheetId,
} from '../types/inventory';
import { getOrderedSheetIds, makeSafeId, normalizeArabicDigits } from '../utils/inventoryLogic';
import {
  buildOrderItemsFromInventory,
  createEmptyOrderDraft,
  formatOrderQtyLabel,
  formatOrderSlipText,
  groupOrderItemsForSlip,
  loadOrderDraft,
  normalizeManualSlipPower,
  renderOrderSlipToCanvas,
  saveOrderDraft,
  type LensOrderItem,
  type OrderItemSource,
  type OrderSlipDraft,
  type OrderSlipFractionEntry,
} from '../utils/lensOrderSlip';
import {
  loadSignatureConfig,
  loadSignatureImage,
  resolveActiveSignature,
  setActiveSignerId,
  type SignerSlotId,
} from '../../utils/signature';
import { SignerPickerBar } from '../../components/SignerPickerBar';

interface LensOrderModalProps {
  open: boolean;
  onClose: () => void;
  data: InventoryData;
  lowAlerts: LowStockAlertItem[];
  fastDepleting: MonthlyFastItem[];
  defaultIncludeFast?: boolean;
}

function SlipFractionView({ entry }: { entry: OrderSlipFractionEntry }) {
  if (entry.bottomText === null) {
    return (
      <span
        dir="ltr"
        className="inline-block font-mono font-bold text-xl sm:text-2xl tracking-tight text-[#1e3a8a] tabular-nums [unicode-bidi:isolate]"
      >
        {entry.topText}
      </span>
    );
  }
  return (
    <span
      dir="ltr"
      className="inline-flex flex-col items-center leading-none font-mono font-bold text-lg sm:text-xl text-[#1e3a8a] tabular-nums [unicode-bidi:isolate]"
    >
      <span className="px-2 pb-1">{entry.topText}</span>
      <span className="w-full h-[2.5px] bg-[#1e3a8a] rounded-full" aria-hidden="true" />
      <span className="px-2 pt-1">{entry.bottomText}</span>
    </span>
  );
}

function OrderSlipPaper({
  groups,
  ruledPaper,
  signerId,
}: {
  groups: ReturnType<typeof groupOrderItemsForSlip>;
  ruledPaper: boolean;
  signerId: SignerSlotId | 'none';
}) {
  if (groups.length === 0) {
    return (
      <div className="lg-paper-exempt bg-white border border-slate-200 rounded-xl min-h-[260px] flex items-center justify-center p-8 text-center text-sm text-slate-500">
        لا توجد عدسات في الطلب حاليًا. فعّل العدسات الخلصانة أو أضف مقاسًا جديدًا من القائمة.
      </div>
    );
  }

  return (
    <div
      className={`lg-paper-exempt bg-white border border-slate-300 rounded-xl px-6 sm:px-9 py-7 text-[#1e3a8a] shadow-xs space-y-8 print:border-0 print:shadow-none print:rounded-none print:px-4 print:py-2 ${
        ruledPaper
          ? 'bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_33px,#cbd5e1_33px,#cbd5e1_34px)]'
          : ''
      }`}
    >
      {groups.map((group) => {
        // Chunk inline singles by 3 per horizontal row just like the handwritten slip
        const inlineRows: OrderSlipFractionEntry[][] = [];
        for (let i = 0; i < group.inlineSingles.length; i += 3) {
          inlineRows.push(group.inlineSingles.slice(i, i + 3));
        }

        return (
          <div key={group.groupTitle} className="space-y-6 break-inside-avoid">
            {/* Centered underlined group heading (e.g. بلوكت) */}
            <div className="text-center">
              <h3 className="inline-block text-2xl sm:text-3xl font-bold pb-1 border-b-[2.5px] border-[#1e3a8a] px-3">
                {group.groupTitle}
              </h3>
            </div>

            {/* Inline single-piece fractions separated by '/' */}
            {inlineRows.map((row, rIdx) => (
              <div
                key={`${group.groupTitle}-inline-${rIdx}`}
                dir="ltr"
                className="flex flex-wrap items-center justify-center gap-x-4 sm:gap-x-6 gap-y-4 py-1"
              >
                {row.map((entry, idx) => (
                  <div key={entry.item.id} className="flex items-center gap-4 sm:gap-6">
                    <SlipFractionView entry={entry} />
                    {idx < row.length - 1 && (
                      <span
                        className="text-4xl font-light text-[#1e3a8a] select-none leading-none -mt-1"
                        aria-hidden="true"
                      >
                        /
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ))}

            {/* Multi-quantity rows (جوز, جوزين, ...) with double underline */}
            {group.multiQtyRows.length > 0 && (
              <div className="space-y-5">
                {group.multiQtyRows.map((entry) => (
                  <div
                    key={entry.item.id}
                    dir="ltr"
                    className="flex items-center justify-between gap-4 px-2 sm:px-6"
                  >
                    <SlipFractionView entry={entry} />
                    <span
                      dir="rtl"
                      className="text-xl sm:text-2xl font-bold text-[#1e3a8a] border-b-[4px] border-double border-[#1e3a8a] pb-0.5 px-2 whitespace-nowrap"
                    >
                      {entry.qtyLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Single spherical rows (+2.0   فردة) */}
            {group.singleSphericals.length > 0 && (
              <div className="space-y-4">
                {group.singleSphericals.map((entry) => (
                  <div
                    key={entry.item.id}
                    dir="ltr"
                    className="flex items-center justify-between gap-4 px-2 sm:px-6"
                  >
                    <SlipFractionView entry={entry} />
                    <span
                      dir="rtl"
                      className="text-xl sm:text-2xl font-bold text-[#1e3a8a] px-2 whitespace-nowrap"
                    >
                      {entry.qtyLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {(() => {
        const sig = resolveActiveSignature({ signerId });
        if (!sig.enabled) return null;
        return (
          <div className="pt-4 border-t border-dashed border-slate-400 flex items-center justify-between gap-4 px-2 sm:px-6 break-inside-avoid">
            <div className="text-right space-y-0.5">
              <span className="block text-sm font-bold text-[#1e3a8a]">التوقيع</span>
              {sig.signerName && (
                <span className="block text-sm font-bold text-slate-900">{sig.signerName}</span>
              )}
            </div>
            {sig.hasImage ? (
              <img
                src={sig.imageUrl}
                alt={sig.signerName ? `توقيع ${sig.signerName}` : 'التوقيع'}
                className="h-12 sm:h-14 w-auto max-w-[170px] object-contain"
              />
            ) : (
              <span className="inline-block w-32 border-b border-dashed border-slate-400 mt-5" />
            )}
          </div>
        );
      })()}
    </div>
  );
}

const SOURCE_BADGE: Record<OrderItemSource, { label: string; cls: string }> = {
  finished: {
    label: 'خلصت',
    cls: 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300',
  },
  low: {
    label: 'منخفضة',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  },
  fast: {
    label: 'بتخلص بسرعة',
    cls: 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300',
  },
  manual: {
    label: 'إضافي',
    cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
  },
};

export function LensOrderModal({
  open,
  onClose,
  data,
  lowAlerts,
  fastDepleting,
  defaultIncludeFast = false,
}: LensOrderModalProps) {
  const orderedSheetIds = useMemo(() => getOrderedSheetIds(data), [data]);
  const [draft, setDraft] = useState<OrderSlipDraft>(() => loadOrderDraft());
  const [groupInput, setGroupInput] = useState<string>(() => {
    const first = orderedSheetIds[0];
    return first ? data.sheets[first]?.name || first : 'بلوكت';
  });
  const [sphInput, setSphInput] = useState('');
  const [cylInput, setCylInput] = useState('');
  const [qtyInput, setQtyInput] = useState<number>(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [selectedSignerId, setSelectedSignerId] = useState<SignerSlotId | 'none'>(
    () => loadSignatureConfig().activeSignerId,
  );

  // Sync defaultIncludeFast when opened from the fast-depleting stats view
  useEffect(() => {
    if (!open) return;
    setDraft((prev) => {
      if (defaultIncludeFast && !prev.includeFast) {
        return { ...prev, includeFast: true };
      }
      return prev;
    });
  }, [open, defaultIncludeFast]);

  useEffect(() => {
    saveOrderDraft(draft);
  }, [draft]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const showNotice = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 2800);
  };

  const finishedAvailableCount = useMemo(
    () =>
      data.finished.filter((fin) => {
        const sheet = data.sheets[fin.s];
        if (!sheet) return false;
        return Math.floor(Number(sheet.q[`${fin.r}|${fin.c}`]) || 0) <= 0;
      }).length,
    [data],
  );

  const fastUrgentCount = useMemo(
    () => fastDepleting.filter((item) => item.depletionStatus !== 'ok').length,
    [fastDepleting],
  );

  const items = useMemo(
    () => buildOrderItemsFromInventory(data, lowAlerts, fastDepleting, draft),
    [data, lowAlerts, fastDepleting, draft],
  );

  const slipGroups = useMemo(() => groupOrderItemsForSlip(items), [items]);
  const totalPieces = useMemo(
    () => items.reduce((acc, item) => acc + Math.max(1, item.qty), 0),
    [items],
  );

  // Matched sheet (if user picked an existing sheet name in the manual add input)
  const matchedSheetId = useMemo<SheetId | undefined>(() => {
    const clean = groupInput.trim().toLowerCase();
    if (!clean) return undefined;
    return orderedSheetIds.find(
      (id) => (data.sheets[id]?.name || id).trim().toLowerCase() === clean,
    );
  }, [groupInput, orderedSheetIds, data.sheets]);

  const matchedCurrentStock = useMemo<number | null>(() => {
    if (!matchedSheetId || !sphInput.trim()) return null;
    const rawSph = normalizeManualSlipPower(sphInput).replace(/^[+-]/, '');
    const rawCyl = cylInput.trim() ? normalizeManualSlipPower(cylInput).replace(/^[+-]/, '') : 'plano';
    const sheet = data.sheets[matchedSheetId];
    if (!sheet) return null;
    const qty = sheet.q[`${rawSph}|${rawCyl}`];
    if (typeof qty !== 'number') return null;
    return qty;
  }, [matchedSheetId, sphInput, cylInput, data.sheets]);

  const handleAddManualItem = (e?: React.FormEvent) => {
    e?.preventDefault();
    const title = groupInput.trim() || 'بلوكت';
    const rawSph = normalizeArabicDigits(sphInput).trim();
    if (!rawSph) {
      setFormError('اكتب مقاس SPH الأول (مثال: +2.75 أو plano)');
      return;
    }
    const cleanSph = normalizeManualSlipPower(rawSph);
    const cleanCyl = cylInput.trim() ? normalizeManualSlipPower(cylInput) : 'plano';
    const qty = Math.max(1, Math.min(200, Math.floor(Number(qtyInput) || 1)));
    const id = makeSafeId('ord');
    const newItem: LensOrderItem = {
      id,
      key: `manual:${id}`,
      groupTitle: title,
      sheetId: matchedSheetId,
      sph: cleanSph,
      cyl: cleanCyl,
      qty,
      currentQty: matchedCurrentStock ?? undefined,
      source: 'manual',
    };
    setDraft((prev) => ({
      ...prev,
      manualItems: [...prev.manualItems, newItem],
    }));
    setSphInput('');
    setCylInput('');
    setQtyInput(1);
    setFormError(null);
    showNotice('تمت إضافة العدسة إلى الطلب');
  };

  const handleUpdateQty = (item: LensOrderItem, nextQty: number) => {
    const clamped = Math.max(1, Math.min(200, Math.floor(nextQty) || 1));
    setDraft((prev) => {
      if (item.source === 'manual') {
        return {
          ...prev,
          manualItems: prev.manualItems.map((m) => (m.id === item.id ? { ...m, qty: clamped } : m)),
          qtyOverrides: { ...prev.qtyOverrides, [item.key]: clamped },
        };
      }
      return {
        ...prev,
        qtyOverrides: { ...prev.qtyOverrides, [item.key]: clamped },
      };
    });
  };

  const handleRemoveItem = (item: LensOrderItem) => {
    setDraft((prev) => {
      if (item.source === 'manual') {
        return {
          ...prev,
          manualItems: prev.manualItems.filter((m) => m.id !== item.id),
        };
      }
      if (prev.excludedKeys.includes(item.key)) return prev;
      return {
        ...prev,
        excludedKeys: [...prev.excludedKeys, item.key],
      };
    });
  };

  const handleRenameSheetGroup = (sheetId: SheetId, title: string) => {
    setDraft((prev) => ({
      ...prev,
      groupTitleOverrides: {
        ...prev.groupTitleOverrides,
        [sheetId]: title,
      },
    }));
  };

  const handleResetDraft = () => {
    setDraft(createEmptyOrderDraft());
    showNotice('تمت إعادة ضبط قائمة الطلب');
  };

  const handleDownloadPng = async () => {
    if (slipGroups.length === 0) return;
    const sig = resolveActiveSignature({ signerId: selectedSignerId });
    const sigImg = sig.enabled && sig.hasImage ? await loadSignatureImage(sig.imageUrl) : null;
    const canvas = renderOrderSlipToCanvas(slipGroups, {
      ruledPaper: draft.ruledPaper,
      signature: sig.enabled
        ? { enabled: true, signerName: sig.signerName, image: sigImg }
        : undefined,
    });
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    const dateSlug = new Date().toISOString().slice(0, 10);
    a.href = dataUrl;
    a.download = `lens-order-${dateSlug}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showNotice('تم تحميل صورة الطلب');
  };

  const handleCopyText = async () => {
    const text = formatOrderSlipText(slipGroups);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showNotice('تم نسخ نص الطلب');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showNotice('تعذّر النسخ التلقائي — جرّب تحميل الصورة');
    }
  };

  const handleShareImage = async () => {
    if (slipGroups.length === 0) return;
    const sig = resolveActiveSignature({ signerId: selectedSignerId });
    const sigImg = sig.enabled && sig.hasImage ? await loadSignatureImage(sig.imageUrl) : null;
    const canvas = renderOrderSlipToCanvas(slipGroups, {
      ruledPaper: draft.ruledPaper,
      signature: sig.enabled
        ? { enabled: true, signerName: sig.signerName, image: sigImg }
        : undefined,
    });
    const text = formatOrderSlipText(slipGroups);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (
        blob &&
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function'
      ) {
        const file = new File([blob], `lens-order-${new Date().toISOString().slice(0, 10)}.png`, {
          type: 'image/png',
        });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'طلب عدسات',
            text,
          });
          return;
        }
      }
      // Safe fallback without window.open: download PNG + copy text
      await handleDownloadPng();
      await navigator.clipboard?.writeText(text).catch(() => {});
      showNotice('تم تحميل الصورة ونسخ النص للإرسال عبر واتساب');
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      await handleDownloadPng();
    }
  };

  const handlePrint = () => {
    if (slipGroups.length === 0) return;
    window.print();
  };

  // Unique editable groups for the left-column list
  const editableGroups = useMemo(() => {
    const map = new Map<string, { displayTitle: string; sheetId?: SheetId; items: LensOrderItem[] }>();
    for (const item of items) {
      const bucketKey = item.sheetId ? `sheet:${item.sheetId}` : `title:${item.groupTitle}`;
      const existing = map.get(bucketKey);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(bucketKey, {
          displayTitle: item.groupTitle,
          sheetId: item.sheetId,
          items: [item],
        });
      }
    }
    return Array.from(map.entries());
  }, [items]);

  if (!open) return null;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lens-order-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-[2px] print:hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          dir="rtl"
          className="w-full max-w-6xl max-h-[92vh] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
            <div className="space-y-0.5">
              <h2
                id="lens-order-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100"
              >
                طلب عدسات
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {items.length}
                </strong>{' '}
                مقاس · إجمالي{' '}
                <strong className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                  {totalPieces}
                </strong>{' '}
                فردة
              </p>
            </div>

            <div className="flex items-center gap-2">
              {feedback && (
                <span
                  role="status"
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {feedback}
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="إغلاق نافذة طلب العدسات"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Body: Editor + Live Slip Preview */}
          <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] gap-0">
            {/* Editor Column */}
            <div className="p-4 sm:p-5 space-y-4 lg:border-l border-slate-200 dark:border-slate-800">
              {/* Source Toggles */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 ml-1">
                  تضمين تلقائي:
                </span>
                <button
                  type="button"
                  aria-pressed={draft.includeFinished}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, includeFinished: !prev.includeFinished }))
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                    draft.includeFinished
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  الخلصانة ({finishedAvailableCount})
                </button>
                <button
                  type="button"
                  aria-pressed={draft.includeLow}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, includeLow: !prev.includeLow }))
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                    draft.includeLow
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  المنخفضة ({lowAlerts.length})
                </button>
                <button
                  type="button"
                  aria-pressed={draft.includeFast}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, includeFast: !prev.includeFast }))
                  }
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                    draft.includeFast
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  بتخلص بسرعة ({fastUrgentCount})
                </button>

                {(draft.excludedKeys.length > 0 ||
                  draft.manualItems.length > 0 ||
                  Object.keys(draft.qtyOverrides).length > 0) && (
                  <button
                    type="button"
                    onClick={handleResetDraft}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mr-auto"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    إعادة ضبط
                  </button>
                )}
              </div>

              {/* Manual Add Any Lens Form */}
              <form
                onSubmit={handleAddManualItem}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    إضافة عدسة أخرى للطلب (حتى لو متوفرة بالمخزن)
                  </h3>
                  {matchedCurrentStock !== null && (
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      المتوفر:{' '}
                      <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {matchedCurrentStock}
                      </strong>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="order-group-input"
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      النوع / العنوان
                    </label>
                    <input
                      id="order-group-input"
                      list="order-sheet-options"
                      type="text"
                      value={groupInput}
                      onChange={(e) => setGroupInput(e.target.value)}
                      placeholder="مثال: بلوكت"
                      className="w-full px-2.5 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                    <datalist id="order-sheet-options">
                      {orderedSheetIds.map((id) => (
                        <option key={id} value={data.sheets[id]?.name || id} />
                      ))}
                      <option value="بلوكت" />
                    </datalist>
                  </div>

                  <div>
                    <label
                      htmlFor="order-sph-input"
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      SPH (أو plano)
                    </label>
                    <input
                      id="order-sph-input"
                      type="text"
                      dir="ltr"
                      value={sphInput}
                      onChange={(e) => {
                        setSphInput(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="+2.75"
                      className="w-full px-2.5 py-1.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="order-cyl-input"
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      CYL (فارغ لو سفير فقط)
                    </label>
                    <input
                      id="order-cyl-input"
                      type="text"
                      dir="ltr"
                      value={cylInput}
                      onChange={(e) => setCylInput(e.target.value)}
                      placeholder="+0.50"
                      className="w-full px-2.5 py-1.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-slate-500 dark:text-slate-400">الكمية:</span>
                    {(
                      [
                        { q: 1, label: 'فردة' },
                        { q: 2, label: 'جوز' },
                        { q: 4, label: 'جوزين' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.q}
                        type="button"
                        aria-pressed={qtyInput === opt.q}
                        onClick={() => setQtyInput(opt.q)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                          qtyInput === opt.q
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={200}
                      inputMode="numeric"
                      aria-label="عدد العدسات المخصص"
                      value={qtyInput}
                      onChange={(e) =>
                        setQtyInput(Math.max(1, Math.min(200, Number.parseInt(e.target.value, 10) || 1)))
                      }
                      className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-center bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>إضافة للطلب</span>
                  </button>
                </div>

                {formError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {formError}
                  </p>
                )}
              </form>

              {/* Editable Order Items List */}
              {draft.excludedKeys.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <span>تم استبعاد {draft.excludedKeys.length} عدسة من القائمة التلقائية.</span>
                  <button
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, excludedKeys: [] }))}
                    className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                  >
                    إرجاع المستبعد
                  </button>
                </div>
              )}

              <div className="space-y-3">
                {editableGroups.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    اختر العدسات الخلصانة أو المنخفضة من الأعلى، أو أضف أي عدسة يدويًا لتظهر في كشف الطلب.
                  </div>
                ) : (
                  editableGroups.map(([bucketKey, group]) => (
                    <div
                      key={bucketKey}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                    >
                      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                        {group.sheetId ? (
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                              عنوان الكشف:
                            </span>
                            <input
                              type="text"
                              aria-label="عنوان المجموعة في كشف الطلب"
                              value={
                                draft.groupTitleOverrides[group.sheetId] ??
                                data.sheets[group.sheetId]?.name ??
                                group.displayTitle
                              }
                              onChange={(e) =>
                                handleRenameSheetGroup(group.sheetId!, e.target.value)
                              }
                              className="w-full max-w-[180px] px-2 py-0.5 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-blue-500"
                            />
                          </div>
                        ) : (
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            {group.displayTitle}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {group.items.length} مقاس
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {group.items.map((item) => {
                          const badge = SOURCE_BADGE[item.source];
                          return (
                            <div
                              key={item.id}
                              className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  dir="ltr"
                                  className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap [unicode-bidi:isolate]"
                                >
                                  {item.sph} / {item.cyl}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <div className="inline-flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5">
                                  {(
                                    [
                                      { q: 1, label: 'فردة' },
                                      { q: 2, label: 'جوز' },
                                      { q: 4, label: 'جوزين' },
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.q}
                                      type="button"
                                      onClick={() => handleUpdateQty(item, opt.q)}
                                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                                        item.qty === opt.q
                                          ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>

                                <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                                  <button
                                    type="button"
                                    aria-label="تقليل الكمية"
                                    onClick={() => handleUpdateQty(item, item.qty - 1)}
                                    className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <Minus className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                  <span
                                    title={formatOrderQtyLabel(item.qty)}
                                    className="px-1.5 text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 min-w-[24px] text-center"
                                  >
                                    {item.qty}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="زيادة الكمية"
                                    onClick={() => handleUpdateQty(item, item.qty + 1)}
                                    className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <Plus className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  aria-label={`إزالة ${item.sph} / ${item.cyl} من الطلب`}
                                  onClick={() => handleRemoveItem(item)}
                                  className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Live Slip Preview Column */}
            <div className="p-4 sm:p-5 space-y-3 bg-slate-100/70 dark:bg-slate-900/50">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100">
                  معاينة شكل الطلب
                </h3>
                <button
                  type="button"
                  aria-pressed={draft.ruledPaper}
                  onClick={() => setDraft((prev) => ({ ...prev, ruledPaper: !prev.ruledPaper }))}
                  className="px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-blue-500 transition-colors"
                >
                  {draft.ruledPaper ? 'ورقة مسطّرة ✓' : 'ورقة بيضاء سادة'}
                </button>
              </div>

              <SignerPickerBar
                selectedSignerId={selectedSignerId}
                onSelect={(id) => {
                  setSelectedSignerId(id);
                  if (id !== 'none') setActiveSignerId(id);
                }}
                label="الموقّع:"
                compact
              />

              <OrderSlipPaper
                groups={slipGroups}
                ruledPaper={draft.ruledPaper}
                signerId={selectedSignerId}
              />

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={slipGroups.length === 0}
                  onClick={() => void handleDownloadPng()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-xl transition-colors"
                >
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>تحميل صورة PNG</span>
                </button>
                <button
                  type="button"
                  disabled={slipGroups.length === 0}
                  onClick={() => void handleShareImage()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl transition-colors"
                >
                  <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>إرسال / مشاركة</span>
                </button>
                <button
                  type="button"
                  disabled={slipGroups.length === 0}
                  onClick={() => void handleCopyText()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:border-blue-500 disabled:opacity-40 rounded-xl transition-colors"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
                </button>
                <button
                  type="button"
                  disabled={slipGroups.length === 0}
                  onClick={handlePrint}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 hover:border-blue-500 disabled:opacity-40 rounded-xl transition-colors"
                >
                  <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>طباعة الكشف</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated Print-Only Copy of the Order Slip */}
      <div className="hidden print:block bg-white text-[#1e3a8a] p-6">
        <OrderSlipPaper
          groups={slipGroups}
          ruledPaper={draft.ruledPaper}
          signerId={selectedSignerId}
        />
      </div>
    </>
  );
}
