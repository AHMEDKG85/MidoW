import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Printer,
  Scissors,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import { InvLanguage, InvModel, InvVariant } from '../types';
import {
  A4_TAG_SHEET,
  buildEyewearTagBatch,
  computeA4EyewearTagLayout,
  EyewearTagRecord,
  EyewearTagRegistry,
  filterEyewearTags,
  getEyewearTagStatus,
  groupPlacementsByPage,
  loadEyewearTagRegistry,
  markTagsGenerated,
  saveEyewearTagRegistry,
  TAG_DIMS,
} from '../lib/eyewearTag';
import {
  downloadEyewearTagsA4Pdf,
  openEyewearTagsPdfPreview,
  renderEyewearTagSpreadDataUrl,
} from '../lib/eyewearTagPdf';
import { EyewearTagPreview, EyewearTagPreviewMode } from './EyewearTagPreview';

interface EyewearTagsViewProps {
  lang: InvLanguage;
  models: InvModel[];
  variants: InvVariant[];
  initialFocusVariantId?: string | null;
  onClearInitialFocus?: () => void;
  onToast: (msg: string) => void;
}

type StatusFilter = 'all' | 'pending' | 'outdated' | 'generated' | 'needs_tag' | 'selected';

export const EyewearTagsView: React.FC<EyewearTagsViewProps> = ({
  lang,
  models,
  variants,
  initialFocusVariantId,
  onClearInitialFocus,
  onToast,
}) => {
  const isEn = lang === 'en';
  const activeVariants = useMemo(
    () => variants.filter((v) => v.status === 'active'),
    [variants]
  );

  const allTags = useMemo(
    () => buildEyewearTagBatch(activeVariants, models),
    [activeVariants, models]
  );

  const [registry, setRegistry] = useState<EyewearTagRegistry>(() => loadEyewearTagRegistry());
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(
    () => initialFocusVariantId || allTags[0]?.variantId || null
  );
  const [previewMode, setPreviewMode] = useState<EyewearTagPreviewMode>('spread');
  const [showCutMarks, setShowCutMarks] = useState(true);
  const [showFoldLine, setShowFoldLine] = useState(true);
  const [busyAction, setBusyAction] = useState<'pdf' | 'print' | 'preview' | null>(null);
  const [printPayload, setPrintPayload] = useState<
    Array<{ tag: EyewearTagRecord; dataUrl: string }>
  >([]);

  // Sync focus when navigated directly from a product row or post-add banner
  useEffect(() => {
    if (!initialFocusVariantId) return;
    setPreviewVariantId(initialFocusVariantId);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(initialFocusVariantId);
      return next;
    });
    onClearInitialFocus?.();
  }, [initialFocusVariantId, onClearInitialFocus]);

  // Keep preview pointed at a valid live item
  useEffect(() => {
    if (!previewVariantId && allTags.length > 0) {
      setPreviewVariantId(allTags[0].variantId);
      return;
    }
    if (previewVariantId && !allTags.some((t) => t.variantId === previewVariantId)) {
      setPreviewVariantId(allTags[0]?.variantId ?? null);
    }
  }, [allTags, previewVariantId]);

  const counts = useMemo(() => {
    let generated = 0;
    let pending = 0;
    let outdated = 0;
    for (const tag of allTags) {
      const st = getEyewearTagStatus(tag, registry);
      if (st === 'generated') generated += 1;
      else if (st === 'outdated') outdated += 1;
      else pending += 1;
    }
    return { total: allTags.length, generated, pending, outdated, needsTag: pending + outdated };
  }, [allTags, registry]);

  const filteredTags = useMemo(
    () =>
      filterEyewearTags({
        tags: allTags,
        query: searchQuery,
        statusFilter,
        registry,
        selectedIds,
      }),
    [allTags, searchQuery, statusFilter, registry, selectedIds]
  );

  const selectedTags = useMemo(
    () => allTags.filter((t) => selectedIds.has(t.variantId)),
    [allTags, selectedIds]
  );

  const previewTag = useMemo(
    () => allTags.find((t) => t.variantId === previewVariantId) || allTags[0] || null,
    [allTags, previewVariantId]
  );

  const selectedPageCount = selectedTags.length > 0
    ? computeA4EyewearTagLayout(selectedTags.length).pageCount
    : 0;

  const persistGenerated = (targets: EyewearTagRecord[]) => {
    if (targets.length === 0) return;
    setRegistry((prev) => {
      const next = markTagsGenerated(prev, targets);
      saveEyewearTagRegistry(next);
      return next;
    });
  };

  const toggleSelect = (variantId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(variantId)) next.delete(variantId);
      else next.add(variantId);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds(new Set(filteredTags.map((t) => t.variantId)));
  };

  const selectAllInventory = () => {
    setSelectedIds(new Set(allTags.map((t) => t.variantId)));
  };

  const selectAllUntagged = () => {
    const ids = allTags
      .filter((t) => getEyewearTagStatus(t, registry) !== 'generated')
      .map((t) => t.variantId);
    setSelectedIds(new Set(ids));
    setStatusFilter(ids.length > 0 ? 'needs_tag' : 'all');
    if (ids.length === 0) {
      onToast(
        isEn
          ? 'Every eyewear item already has an up-to-date tag.'
          : 'كل النظارات تم إنشاء تاج محدّث لها بالفعل.'
      );
    } else {
      setPreviewVariantId(ids[0]);
      onToast(
        isEn
          ? `Selected ${ids.length} item(s) needing a tag.`
          : `تم تحديد ${ids.length} نظارة تحتاج إنشاء أو تحديث التاج.`
      );
    }
  };

  const clearSelection = () => setSelectedIds(new Set());

  const getTargetsOrToast = (): EyewearTagRecord[] | null => {
    const targets = selectedTags.length > 0 ? selectedTags : previewTag ? [previewTag] : [];
    if (targets.length === 0) {
      onToast(isEn ? 'Select at least one eyewear item.' : 'اختر نظارة واحدة على الأقل.');
      return null;
    }
    return targets;
  };

  const handleGenerateTags = (overrideTargets?: EyewearTagRecord[]) => {
    const targets = overrideTargets ?? getTargetsOrToast();
    if (!targets || targets.length === 0) return;
    persistGenerated(targets);
    setPreviewVariantId(targets[0].variantId);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const t of targets) next.add(t.variantId);
      return next;
    });
    onToast(
      isEn
        ? `Generated ${targets.length} unique eyewear tag(s) from live inventory.`
        : `تم إنشاء ${targets.length} تاج فريد من بيانات المخزون الحقيقية بنجاح.`
    );
  };

  const handleDownloadPdf = async (overrideTargets?: EyewearTagRecord[]) => {
    const targets = overrideTargets ?? getTargetsOrToast();
    if (!targets || targets.length === 0) return;
    setBusyAction('pdf');
    try {
      await new Promise((r) => setTimeout(r, 20));
      const res = downloadEyewearTagsA4Pdf(targets, {
        showCutMarks,
        showFoldLine,
      });
      persistGenerated(targets);
      onToast(
        isEn
          ? `Downloaded A4 PDF: ${res.tagCount} unique tag(s) across ${res.pageCount} page(s).`
          : `تم تحميل PDF مقاس A4: ${res.tagCount} تاج مختلف في ${res.pageCount} صفحة (100% Actual Size).`
      );
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Failed to generate PDF.'
          : 'تعذر إنشاء ملف PDF.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenPdfTab = async (overrideTargets?: EyewearTagRecord[]) => {
    const targets = overrideTargets ?? getTargetsOrToast();
    if (!targets || targets.length === 0) return;
    setBusyAction('preview');
    try {
      await new Promise((r) => setTimeout(r, 20));
      openEyewearTagsPdfPreview(targets, { showCutMarks, showFoldLine });
      persistGenerated(targets);
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Failed to open PDF preview.'
          : 'تعذر فتح معاينة PDF.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDirectPrint = async (overrideTargets?: EyewearTagRecord[]) => {
    const targets = overrideTargets ?? getTargetsOrToast();
    if (!targets || targets.length === 0) return;
    setBusyAction('print');
    try {
      await new Promise((r) => setTimeout(r, 20));
      const rendered = targets.map((tag) => ({
        tag,
        dataUrl: renderEyewearTagSpreadDataUrl(tag, {
          pxPerMm: 22,
          showFoldLine,
          showCutContour: showCutMarks,
          format: 'png',
        }),
      }));
      setPrintPayload(rendered);
      persistGenerated(targets);

      await new Promise((r) => setTimeout(r, 120));
      document.body.classList.add('printing-eyewear-tags');
      const cleanup = () => {
        document.body.classList.remove('printing-eyewear-tags');
        window.removeEventListener('afterprint', cleanup);
        setPrintPayload([]);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      // Fallback cleanup in case a browser doesn't fire afterprint reliably
      window.setTimeout(cleanup, 4000);
    } catch (err) {
      document.body.classList.remove('printing-eyewear-tags');
      onToast(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Failed to prepare print view.'
          : 'تعذر تجهيز صفحة الطباعة المباشرة.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintAllUntagged = () => {
    const untagged = allTags.filter((t) => getEyewearTagStatus(t, registry) !== 'generated');
    if (untagged.length === 0) {
      onToast(
        isEn
          ? 'No pending or updated eyewear items left to print.'
          : 'لا توجد نظارات بدون تاج أو محدّثة بانتظار الطباعة.'
      );
      return;
    }
    void handleDirectPrint(untagged);
  };

  const printPages = useMemo(() => {
    if (printPayload.length === 0) return [];
    const layout = computeA4EyewearTagLayout(printPayload.length);
    return groupPlacementsByPage(printPayload, layout);
  }, [printPayload]);

  const statusBadge = (status: 'pending' | 'generated' | 'outdated') => {
    if (status === 'generated') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3" />
          <span>{isEn ? 'Ready' : 'تم إنشاؤه'}</span>
        </span>
      );
    }
    if (status === 'outdated') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[11px] font-bold whitespace-nowrap">
          <AlertCircle className="w-3 h-3" />
          <span>{isEn ? 'Updated' : 'محدّث'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[11px] font-bold whitespace-nowrap">
        <Clock className="w-3 h-3" />
        <span>{isEn ? 'Pending' : 'بدون تاج'}</span>
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Tag className="w-5 h-5 text-[#c9a24b] shrink-0" />
              <span>Eyewear Tags – ملصقات النظارات</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Individual luxury horizontal tags linked directly to real inventory records (Front 30×20 mm · Bridge 25×7 mm · Back 30×20 mm).'
                : 'تاج مستقل وفريد لكل نظارة مرتبط مباشرةً بقاعدة بيانات المخزون (أمامي 30×20 مم · جسر 25×7 مم · خلفي 30×20 مم).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] font-bold tabular-nums">
              {isEn ? `Total: ${counts.total}` : `الكل: ${counts.total}`}
            </span>
            <span className="px-2.5 py-1 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-bold tabular-nums">
              {isEn ? `Generated: ${counts.generated}` : `منشأ: ${counts.generated}`}
            </span>
            <span className="px-2.5 py-1 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-bold tabular-nums">
              {isEn ? `Needs Tag: ${counts.needsTag}` : `بانتظار التاج: ${counts.needsTag}`}
            </span>
          </div>
        </div>

        {/* Exact Specs & Windows Print Hint */}
        <div className="rounded-xl border border-[#c9a24b]/35 bg-[#fbf6ea] dark:bg-[#1a2936] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#785610] dark:text-[#e8cf8b]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
            <span>الوجه الأمامي: {TAG_DIMS.frontWidthMm}×{TAG_DIMS.frontHeightMm} مم</span>
            <span>·</span>
            <span>الجسر: {TAG_DIMS.bridgeWidthMm}×{TAG_DIMS.bridgeHeightMm} مم (خط طي بالمنتصف)</span>
            <span>·</span>
            <span>الوجه الخلفي: {TAG_DIMS.backWidthMm}×{TAG_DIMS.backHeightMm} مم</span>
            <span>·</span>
            <span>A4: تاجان بكل صف ({A4_TAG_SHEET.perPage} تاج/صفحة)</span>
          </div>
          <span className="font-bold">
            {isEn
              ? 'Print Setting: A4 · 100% Actual Size'
              : 'إعداد الطباعة: A4 · 100% Actual Size (بدون تصغير)'}
          </span>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null || allTags.length === 0}
            onClick={() => handleGenerateTags()}
            className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {isEn
                ? `Generate Tag${selectedTags.length > 1 ? `s (${selectedTags.length})` : ''}`
                : `إنشاء التاج${selectedTags.length > 0 ? ` (${selectedTags.length})` : ''}`}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || allTags.length === 0}
            onClick={() => void handleDownloadPdf()}
            className="min-h-[40px] px-4 rounded-xl border border-[#c9a24b] bg-white dark:bg-[#0d1722] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 hover:bg-[#fbf6ea] dark:hover:bg-[#1a2936]"
          >
            <Download className="w-4 h-4" />
            <span>
              {busyAction === 'pdf'
                ? isEn
                  ? 'Building PDF...'
                  : 'جاري تجهيز PDF...'
                : isEn
                ? `Download A4 PDF${selectedTags.length > 0 ? ` (${selectedTags.length} · ${selectedPageCount}p)` : ''}`
                : `تحميل PDF${selectedTags.length > 0 ? ` (${selectedTags.length} · ${selectedPageCount} ص)` : ''}`}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || allTags.length === 0}
            onClick={() => void handleDirectPrint()}
            className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>
              {busyAction === 'print'
                ? isEn
                  ? 'Preparing...'
                  : 'جاري التجهيز...'
                : isEn
                ? 'Print Directly'
                : 'طباعة مباشرة'}
            </span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || allTags.length === 0}
            onClick={() => void handleOpenPdfTab()}
            title={isEn ? 'Open A4 PDF in new tab' : 'فتح معاينة PDF في تبويب جديد'}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 hover:border-[#c9a24b]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isEn ? 'Open PDF' : 'فتح PDF'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || counts.needsTag === 0}
            onClick={handlePrintAllUntagged}
            className="min-h-[40px] px-3.5 rounded-xl border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>
              {isEn
                ? `Print Untagged (${counts.needsTag})`
                : `طباعة التي بدون تاج (${counts.needsTag})`}
            </span>
          </button>

          <div className="flex items-center gap-3 ms-auto text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showCutMarks}
                onChange={(e) => setShowCutMarks(e.target.checked)}
              />
              <Scissors className="w-3.5 h-3.5 text-slate-400" />
              <span>{isEn ? 'Cut marks' : 'علامات القص'}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showFoldLine}
                onChange={(e) => setShowFoldLine(e.target.checked)}
              />
              <span>{isEn ? 'Fold line' : 'خط الطي'}</span>
            </label>
          </div>
        </div>
      </div>

      {/* Live Preview Panel */}
      {previewTag && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Eye className="w-4 h-4 text-[#c9a24b] shrink-0" />
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold truncate">
                  {isEn ? 'Live Tag Preview' : 'معاينة التاج الحقيقية'} · {previewTag.brand} {previewTag.modelName}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num truncate">
                  SKU: {previewTag.sku} · QR: {previewTag.qrPayload} · {previewTag.colorName} · {previewTag.priceFormatted}
                </p>
              </div>
              {statusBadge(getEyewearTagStatus(previewTag, registry))}
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0d1722] p-0.5 text-xs font-bold">
              {(
                [
                  ['spread', isEn ? 'Full Spread (85×20)' : 'متصل كامل (85×20)'],
                  ['front', isEn ? 'Front (30×20)' : 'الأمامي (30×20)'],
                  ['back', isEn ? 'Back (30×20)' : 'الخلفي (30×20)'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPreviewMode(m)}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                    previewMode === m
                      ? 'bg-[#c9a24b] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            dir="ltr"
            className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-[#f8fafc] dark:bg-[#0d1722] p-4 sm:p-6 flex items-center justify-center overflow-x-auto"
          >
            <div
              className={`w-full ${
                previewMode === 'spread' ? 'max-w-[780px]' : 'max-w-[340px]'
              }`}
            >
              <EyewearTagPreview
                tag={previewTag}
                mode={previewMode}
                showDimensions
                showFoldLine={showFoldLine}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {isEn
                ? 'Back face is identical & fixed across all glasses. Front face updates automatically from inventory.'
                : 'الوجه الخلفي موحد وثابت لجميع النظارات. الوجه الأمامي يتغير تلقائياً حسب بيانات كل نظارة في المخزون.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleGenerateTags([previewTag])}
                className="px-2.5 py-1 rounded-lg border border-[#c9a24b] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold cursor-pointer"
              >
                {isEn ? 'Generate This Tag' : 'إنشاء هذا التاج'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPdf([previewTag])}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
              >
                PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search, Filter & Selection Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#c9a24b] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isEn
                    ? 'Search by SKU, barcode, model name, brand, or color...'
                    : 'ابحث بكود SKU أو الباركود أو اسم النظارة أو الموديل أو اللون...'
                }
                className="w-full min-h-[40px] pr-9 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/60 dark:bg-[#0d1722] text-xs sm:text-sm focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={selectAllVisible}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer hover:border-[#c9a24b]"
              >
                {isEn ? 'Select Visible' : 'تحديد الظاهر'}
              </button>
              <button
                type="button"
                onClick={selectAllInventory}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer hover:border-[#c9a24b]"
              >
                {isEn ? `All (${allTags.length})` : `كل المخزون (${allTags.length})`}
              </button>
              <button
                type="button"
                onClick={selectAllUntagged}
                className="min-h-[36px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-bold cursor-pointer"
              >
                {isEn ? `Untagged (${counts.needsTag})` : `بدون تاج (${counts.needsTag})`}
              </button>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer"
                >
                  {isEn ? `Clear (${selectedIds.size})` : `مسح (${selectedIds.size})`}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
            {(
              [
                ['all', isEn ? `All (${counts.total})` : `الكل (${counts.total})`],
                ['needs_tag', isEn ? `Needs Tag (${counts.needsTag})` : `يحتاج تاج (${counts.needsTag})`],
                ['pending', isEn ? `Pending (${counts.pending})` : `بدون تاج (${counts.pending})`],
                ['outdated', isEn ? `Updated (${counts.outdated})` : `محدّث (${counts.outdated})`],
                ['generated', isEn ? `Generated (${counts.generated})` : `تم إنشاؤه (${counts.generated})`],
                ['selected', isEn ? `Selected (${selectedIds.size})` : `المحدد (${selectedIds.size})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`min-h-[32px] px-3 rounded-lg border font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  statusFilter === key
                    ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Eyewear Table */}
        {allTags.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Tag className="w-10 h-10 text-[#c9a24b] mx-auto opacity-75" />
            <p className="text-sm font-bold">
              {isEn ? 'No eyewear items in inventory yet' : 'لا توجد نظارات مسجلة في المخزون بعد'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Add frames in Products & Colors and their unique tags will appear here automatically.'
                : 'أضف النظارات من قسم المنتجات والألوان وستظهر هنا تلقائياً لتوليد وطباعة التاج الخاص بكل نظارة.'}
            </p>
          </div>
        ) : filteredTags.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {isEn ? 'No matching eyewear items for this filter.' : 'لا توجد نظارات مطابقة للبحث أو الفلتر الحالي.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-[#f3f9fd] dark:bg-[#1b3042]/75 text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                  <th className="px-3 py-2.5 text-center w-10">
                    <input
                      type="checkbox"
                      aria-label={isEn ? 'Select all visible' : 'تحديد كل الظاهر'}
                      checked={
                        filteredTags.length > 0 &&
                        filteredTags.every((t) => selectedIds.has(t.variantId))
                      }
                      onChange={(e) => {
                        if (e.target.checked) selectAllVisible();
                        else clearSelection();
                      }}
                    />
                  </th>
                  <th className="px-3 py-2.5 text-start">{isEn ? 'Brand / Model' : 'الماركة / الموديل'}</th>
                  <th className="px-3 py-2.5 text-start">{isEn ? 'Color' : 'اللون'}</th>
                  <th className="px-3 py-2.5 text-start">SKU</th>
                  <th className="px-3 py-2.5 text-start">QR Code</th>
                  <th className="px-3 py-2.5 text-center">{isEn ? 'Price' : 'السعر'}</th>
                  <th className="px-3 py-2.5 text-center">{isEn ? 'Qty' : 'الكمية'}</th>
                  <th className="px-3 py-2.5 text-center">{isEn ? 'Tag Status' : 'حالة التاج'}</th>
                  <th className="px-3 py-2.5 text-end">{isEn ? 'Actions' : 'إجراءات'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTags.map((tag) => {
                  const checked = selectedIds.has(tag.variantId);
                  const isActivePreview = previewTag?.variantId === tag.variantId;
                  const status = getEyewearTagStatus(tag, registry);
                  return (
                    <tr
                      key={tag.variantId}
                      onClick={() => setPreviewVariantId(tag.variantId)}
                      className={`cursor-pointer transition-colors ${
                        isActivePreview
                          ? 'bg-[#fbf6ea] dark:bg-[#1a2936]'
                          : checked
                          ? 'bg-[#f3f9fd]/70 dark:bg-[#172838]'
                          : 'hover:bg-slate-50 dark:hover:bg-[#1b3042]/35'
                      }`}
                    >
                      <td
                        className="px-3 py-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`${tag.modelName} ${tag.colorName}`}
                          onChange={() => toggleSelect(tag.variantId)}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-extrabold text-slate-900 dark:text-white">{tag.modelName}</p>
                        <p className="text-[11px] text-[#9a7422] dark:text-[#e8cf8b] font-semibold">
                          {tag.brand}
                          {tag.size ? ` · ${tag.size}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 font-semibold">{tag.colorName}</td>
                      <td className="px-3 py-2.5 font-mono-num font-bold" dir="ltr">
                        {tag.sku}
                        {tag.skuAutoGenerated && (
                          <span className="ms-1 text-[10px] text-sky-600 dark:text-sky-400">
                            ({isEn ? 'auto' : 'تلقائي'})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-slate-600 dark:text-slate-300" dir="ltr">
                        {tag.qrPayload}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono-num font-extrabold" dir="ltr">
                        {tag.priceFormatted}
                      </td>
                      <td className="px-3 py-2.5 text-center tabular-nums font-bold">{tag.qty}</td>
                      <td className="px-3 py-2.5 text-center">{statusBadge(status)}</td>
                      <td
                        className="px-3 py-2.5 text-end whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewVariantId(tag.variantId);
                              setPreviewMode('spread');
                            }}
                            title={isEn ? 'Preview Tag' : 'معاينة التاج'}
                            className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#c9a24b] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleGenerateTags([tag])}
                            title={isEn ? 'Generate Tag' : 'إنشاء التاج'}
                            className="min-h-[30px] px-2 rounded-lg border border-[#c9a24b]/60 bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadPdf([tag])}
                            title={isEn ? 'Download PDF' : 'تحميل PDF'}
                            className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDirectPrint([tag])}
                            title={isEn ? 'Print Direct' : 'طباعة مباشرة'}
                            className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Hidden A4 Direct-Print Root (rendered via portal directly under body so @media print isolates it cleanly) */}
      {printPages.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="eyewear-tags-print-root" dir="ltr" aria-hidden="true">
            {printPages.map((pageEntries, pageIdx) => (
              <section key={pageIdx} className="eyewear-tags-a4-page">
                <div className="eyewear-tags-a4-header">
                  <strong>MIDO OPTICS | Eyewear Tags</strong>
                  <span>Front 30×20mm · Bridge 25×7mm · Back 30×20mm · 100% Actual Size</span>
                </div>
                <div className="eyewear-tags-a4-grid">
                  {pageEntries.map(({ item, placement }) => (
                    <div
                      key={item.tag.variantId}
                      className="eyewear-tag-print-slot"
                      style={{
                        left: `${placement.xMm}mm`,
                        top: `${placement.yMm}mm`,
                        width: `${placement.widthMm}mm`,
                        height: `${placement.heightMm}mm`,
                      }}
                    >
                      <img
                        src={item.dataUrl}
                        alt=""
                        className="eyewear-tag-print-img"
                      />
                    </div>
                  ))}
                </div>
                <div className="eyewear-tags-a4-footer">
                  Page {pageIdx + 1} of {printPages.length} · {pageEntries.length} tag(s)
                </div>
              </section>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};
