import React, { useEffect, useMemo, useState } from 'react';
import { Camera, CheckCircle2, ClipboardCheck, Keyboard, Minus, Plus, XCircle } from 'lucide-react';
import { getInvDict } from '../i18n';
import { getBranchDisplayName, projectVariantsForBranch } from '../lib/branches';
import { summarizeCountItems } from '../lib/counting';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvCountItem,
  InvCountSession,
  InvLanguage,
  InvVariant,
} from '../types';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface CountingViewProps {
  lang: InvLanguage;
  counts: InvCountSession[];
  countItemsBySession: Record<string, InvCountItem[]>;
  activeCountSessionId: string | null;
  onSelectSession: (id: string | null) => void;
  variants: InvVariant[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  effectiveBranchId?: string;
  onStartSession: (title: string, note: string, branchId?: string) => Promise<InvCountSession>;
  onScanOrUpdateItem: (params: {
    sessionId: string;
    variant: InvVariant;
    delta?: number;
    setExactCount?: number;
  }) => Promise<unknown>;
  onApproveSession: (sessionId: string) => Promise<unknown>;
  onCancelSession: (sessionId: string) => Promise<void>;
  onToast: (msg: string) => void;
}

export const CountingView: React.FC<CountingViewProps> = ({
  lang,
  counts,
  countItemsBySession,
  activeCountSessionId,
  onSelectSession,
  variants,
  branches = [],
  branchStock = [],
  effectiveBranchId = DEFAULT_MAIN_BRANCH_ID,
  onStartSession,
  onScanOrUpdateItem,
  onApproveSession,
  onCancelSession,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const activeBranches = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const [newTitle, setNewTitle] = useState('');
  const [newNote, setNewNote] = useState('');
  const [sessionBranchId, setSessionBranchId] = useState(effectiveBranchId);
  const [scanCode, setScanCode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeCountSessionId && counts.length > 0) {
      const draft = counts.find((c) => c.status === 'draft') || counts[0];
      onSelectSession(draft.id);
    }
  }, [activeCountSessionId, counts, onSelectSession]);

  const currentSession = counts.find((c) => c.id === activeCountSessionId) || null;
  const targetSessionBranchId = currentSession?.branchId || sessionBranchId || DEFAULT_MAIN_BRANCH_ID;

  const activeVariants = useMemo(() => {
    const rawActive = variants.filter((v) => v.status === 'active');
    if (activeBranches.length === 0) return rawActive;
    return projectVariantsForBranch({
      variants: rawActive,
      branchId: targetSessionBranchId,
      branchStock,
    });
  }, [variants, activeBranches.length, targetSessionBranchId, branchStock]);

  const [manualVariantId, setManualVariantId] = useState(activeVariants[0]?.id || '');

  useEffect(() => {
    if (!manualVariantId && activeVariants[0]) {
      setManualVariantId(activeVariants[0].id);
    }
  }, [activeVariants, manualVariantId]);

  const currentItems = currentSession ? countItemsBySession[currentSession.id] || [] : [];
  const summary = summarizeCountItems(currentItems);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await onStartSession(newTitle, newNote, sessionBranchId);
      onSelectSession(created.id);
      setNewTitle('');
      setNewNote('');
      onToast(lang === 'en' ? 'Draft counting session started' : 'تم بدء جلسة جرد مسودة');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleBarcodeHit = async (code: string) => {
    if (!currentSession || currentSession.status !== 'draft') return;
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    const matched = activeVariants.find(
      (v) => v.barcode.toUpperCase() === clean || v.sku.toUpperCase() === clean
    );
    if (!matched) {
      onToast(
        lang === 'en' ? `No active variant matches: ${clean}` : `لا يوجد صنف نشط مطابق للباركود: ${clean}`
      );
      return;
    }
    try {
      await onScanOrUpdateItem({ sessionId: currentSession.id, variant: matched, delta: 1 });
      onToast(
        lang === 'en'
          ? `Counted +1: ${matched.modelName} (${matched.colorName})`
          : `تم تسجيل +1: ${matched.modelName} (${matched.colorName})`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanCode.trim()) return;
    void handleBarcodeHit(scanCode);
    setScanCode('');
  };

  return (
    <div className="space-y-5">
      {/* Start New Counting Session */}
      <form
        onSubmit={(e) => void handleCreateSession(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#c9a24b]" />
            <span>
              {lang === 'en'
                ? 'Smart Stock Counting (Safe Draft Mode)'
                : 'الجرد الذكي للمخزون (مسودة آمنة قبل الاعتماد)'}
            </span>
          </h2>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {lang === 'en'
              ? 'Official stock only changes when you click Approve'
              : 'لا يتغير المخزون الفعلي إلا بعد الضغط على اعتماد الجرد'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {activeBranches.length > 0 && (
            <select
              value={sessionBranchId}
              onChange={(e) => setSessionBranchId(e.target.value)}
              aria-label="Target branch for counting"
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-semibold"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  [{b.code}] {getBranchDisplayName(b, lang)}
                </option>
              ))}
            </select>
          )}
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={lang === 'en' ? 'Session title (e.g. Weekly Count)' : 'اسم الجلسة (مثال: جرد أسبوعي)'}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
          />
          <input
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder={lang === 'en' ? 'Notes (optional)' : 'ملاحظات (اختياري)'}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{dict.quickActions.startCounting}</span>
          </button>
        </div>
      </form>

      {/* Sessions Selector */}
      {counts.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {counts.map((s) => {
            const active = s.id === currentSession?.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSession(s.id)}
                className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-bold whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300'
                }`}
              >
                {s.title}
                {s.branchName ? ` [${s.branchName}]` : ''}
                {' · '}
                {s.status === 'draft'
                  ? lang === 'en'
                    ? 'Draft'
                    : 'مسودة'
                  : s.status === 'approved'
                  ? lang === 'en'
                    ? 'Approved'
                    : 'معتمد'
                  : lang === 'en'
                  ? 'Cancelled'
                  : 'ملغي'}
              </button>
            );
          })}
        </div>
      )}

      {/* Active Session Workspace */}
      {currentSession && (
        <div className="space-y-4">
          {currentSession.status === 'draft' && (
            <div className="rounded-2xl border border-[#c9a24b]/60 bg-white dark:bg-[#15232f] p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Barcode Scan Input (USB & Manual) */}
                <form onSubmit={handleScanSubmit} className="flex gap-2">
                  <div className="relative flex-1">
                    <Keyboard className="w-4 h-4 text-[#c9a24b] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      dir="ltr"
                      value={scanCode}
                      onChange={(e) => setScanCode(e.target.value)}
                      placeholder={
                        lang === 'en'
                          ? 'Scan barcode (USB) or enter code...'
                          : 'امسح الباركود بماسح USB أو اكتبه...'
                      }
                      className="w-full min-h-[42px] pr-9 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-mono-num"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[42px] px-4 rounded-xl bg-[#c9a24b] text-white text-xs font-bold cursor-pointer"
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span className="hidden sm:inline">{dict.scanBarcode}</span>
                  </button>
                </form>

                {/* Manual Variant Picker */}
                <div className="flex gap-2">
                  <select
                    value={manualVariantId}
                    onChange={(e) => setManualVariantId(e.target.value)}
                    className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                  >
                    {activeVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.modelName} · {v.colorName} ({v.barcode})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!manualVariantId}
                    onClick={() => {
                      const v = activeVariants.find((item) => item.id === manualVariantId);
                      if (v) {
                        void onScanOrUpdateItem({
                          sessionId: currentSession.id,
                          variant: v,
                          delta: 1,
                        });
                      }
                    }}
                    className="min-h-[42px] px-4 rounded-xl border border-[#c9a24b] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    +{lang === 'en' ? 'Add Manual' : 'إضافة للجرد'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: lang === 'en' ? 'System Expected' : 'الرصيد المتوقع', val: summary.totalExpected, cls: 'text-slate-900 dark:text-white' },
              { label: lang === 'en' ? 'Actual Counted' : 'الجرد الفعلي', val: summary.totalCounted, cls: 'text-sky-700 dark:text-sky-300' },
              { label: lang === 'en' ? 'Total Shortage' : 'إجمالي العجز', val: summary.totalShortage, cls: 'text-rose-700 dark:text-rose-400' },
              { label: lang === 'en' ? 'Total Surplus' : 'إجمالي الزيادة', val: summary.totalSurplus, cls: 'text-emerald-700 dark:text-emerald-400' },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3.5"
              >
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{s.label}</p>
                <p className={`text-xl font-extrabold tabular-nums mt-0.5 ${s.cls}`}>{s.val}</p>
              </div>
            ))}
          </div>

          {/* Items Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-x-auto">
            {currentItems.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                {lang === 'en'
                  ? 'Scan barcodes or select items manually to populate this count sheet.'
                  : 'امسح الباركود أو اختر الأصناف يدوياً لبدء تسجيل الكميات.'}
              </p>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                    <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Product · Color' : 'المنتج · اللون'}</th>
                    <th className="px-3 py-2.5 text-start">{dict.fields.barcode}</th>
                    <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Expected' : 'المتوقع'}</th>
                    <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Counted' : 'الفعلي'}</th>
                    <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Difference' : 'الفرق'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {currentItems.map((item) => {
                    const liveVariant = activeVariants.find((v) => v.id === item.variantId);
                    const diff = item.countedQty - item.baseQty;
                    return (
                      <tr key={item.variantId}>
                        <td className="px-3 py-2.5 font-bold">
                          {item.modelName} · {item.colorName}
                        </td>
                        <td dir="ltr" className="px-3 py-2.5 font-mono-num">
                          {item.barcode}
                        </td>
                        <td className="px-3 py-2.5 text-center tabular-nums">{item.baseQty}</td>
                        <td className="px-3 py-2.5 text-center">
                          {currentSession.status === 'draft' && liveVariant ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={
                                  lang === 'en'
                                    ? `Decrease ${item.modelName} ${item.colorName}`
                                    : `إنقاص ${item.modelName} ${item.colorName}`
                                }
                                onClick={() =>
                                  void onScanOrUpdateItem({
                                    sessionId: currentSession.id,
                                    variant: liveVariant,
                                    delta: -1,
                                  })
                                }
                                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 grid place-items-center cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                min="0"
                                aria-label={
                                  lang === 'en'
                                    ? `Counted qty ${item.modelName} ${item.colorName}`
                                    : `العدد الفعلي ${item.modelName} ${item.colorName}`
                                }
                                value={item.countedQty}
                                onChange={(e) =>
                                  void onScanOrUpdateItem({
                                    sessionId: currentSession.id,
                                    variant: liveVariant,
                                    setExactCount: Math.max(0, Math.trunc(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-14 min-h-[30px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-center font-bold tabular-nums"
                              />
                              <button
                                type="button"
                                aria-label={
                                  lang === 'en'
                                    ? `Increase ${item.modelName} ${item.colorName}`
                                    : `زيادة ${item.modelName} ${item.colorName}`
                                }
                                onClick={() =>
                                  void onScanOrUpdateItem({
                                    sessionId: currentSession.id,
                                    variant: liveVariant,
                                    delta: 1,
                                  })
                                }
                                className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 grid place-items-center cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="font-bold tabular-nums">{item.countedQty}</span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-center tabular-nums font-extrabold ${
                            diff < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : diff > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Approve / Cancel Buttons */}
          {currentSession.status === 'draft' && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={busy || currentItems.length === 0}
                onClick={() => {
                  setBusy(true);
                  void onApproveSession(currentSession.id)
                    .then(() =>
                      onToast(
                        lang === 'en'
                          ? 'Count approved and stock quantities updated'
                          : 'تم اعتماد الجرد وتحديث كميات المخزون الرسمية'
                      )
                    )
                    .catch((err) => onToast(err instanceof Error ? err.message : 'Error'))
                    .finally(() => setBusy(false));
                }}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{dict.actions.approveCount}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void onCancelSession(currentSession.id)
                    .then(() => onToast(lang === 'en' ? 'Count cancelled' : 'تم إلغاء جلسة الجرد'))
                    .catch((err) => onToast(err instanceof Error ? err.message : 'Error'))
                    .finally(() => setBusy(false));
                }}
                className="min-h-[44px] px-5 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>{dict.actions.cancelCount}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <BarcodeScannerModal
        isOpen={scannerOpen}
        lang={lang}
        onDetected={(code) => void handleBarcodeHit(code)}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
};
