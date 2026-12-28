import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Palette,
  Printer,
  RotateCcw,
  Ruler,
  Scissors,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import { InvCategory, InvLanguage, InvModel, InvVariant } from '../types';
import {
  buildEyewearTagBatch,
  computeA4EyewearTagLayout,
  DEFAULT_TAG_CONFIG,
  deriveTagDimensions,
  expandEyewearTagsByQty,
  EYEWEAR_TAG_THEME_LIST,
  EyewearTagConfig,
  EyewearTagRecord,
  EyewearTagRegistry,
  filterEyewearTags,
  getEyewearTagStatus,
  getEyewearTagTheme,
  getMaxDrawableQrSizeMm,
  groupPlacementsByPage,
  loadEyewearTagConfig,
  loadEyewearTagRegistry,
  markTagsGenerated,
  normalizeEyewearTagConfig,
  resolveEffectiveTagConfig,
  saveEyewearTagConfig,
  saveEyewearTagRegistry,
  TAG_SIZE_PRESETS,
} from '../lib/eyewearTag';
import {
  downloadEyewearTagsA4Pdf,
  openEyewearTagsPdfPreview,
  renderEyewearTagSpreadDataUrl,
} from '../lib/eyewearTagPdf';
import { EyewearTagA4Preview } from './EyewearTagA4Preview';
import { EyewearTagPreview, EyewearTagPreviewMode } from './EyewearTagPreview';

interface EyewearTagsViewProps {
  lang: InvLanguage;
  categories?: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  initialFocusVariantId?: string | null;
  onClearInitialFocus?: () => void;
  onToast: (msg: string) => void;
}

type StatusFilter = 'all' | 'pending' | 'outdated' | 'generated' | 'needs_tag' | 'selected';
type StudioPreviewTab = EyewearTagPreviewMode | 'a4_sheet';
type TagDimField =
  | 'frontWidthMm'
  | 'faceHeightMm'
  | 'bridgeWidthMm'
  | 'bridgeHeightMm'
  | 'qrSizeMm';

const TAG_DIM_LIMITS: Record<TagDimField, { min: number; max: number }> = {
  frontWidthMm: { min: 1, max: 190 },
  faceHeightMm: { min: 1, max: 130 },
  bridgeWidthMm: { min: 0.5, max: 190 },
  bridgeHeightMm: { min: 0.5, max: 200 },
  qrSizeMm: { min: 0.5, max: 200 },
};

function configToDimDrafts(cfg: EyewearTagConfig): Record<TagDimField, string> {
  return {
    frontWidthMm: String(cfg.frontWidthMm),
    faceHeightMm: String(cfg.faceHeightMm),
    bridgeWidthMm: String(cfg.bridgeWidthMm),
    bridgeHeightMm: String(cfg.bridgeHeightMm),
    qrSizeMm: String(cfg.qrSizeMm),
  };
}

export const EyewearTagsView: React.FC<EyewearTagsViewProps> = ({
  lang,
  categories = [],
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

  const activeCategories = useMemo(
    () =>
      categories
        .filter((c) => c.status === 'active')
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [categories]
  );

  const categoryMap = useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const allTags = useMemo(
    () => buildEyewearTagBatch(activeVariants, models, activeCategories),
    [activeVariants, models, activeCategories]
  );

  const [registry, setRegistry] = useState<EyewearTagRegistry>(() => loadEyewearTagRegistry());
  const [tagConfig, setTagConfig] = useState<EyewearTagConfig>(() => loadEyewearTagConfig());
  const [dimDrafts, setDimDrafts] = useState<Record<TagDimField, string>>(() =>
    configToDimDrafts(loadEyewearTagConfig())
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [useStockQty, setUseStockQty] = useState(true);
  const [customCopies, setCustomCopies] = useState<Record<string, number>>({});
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(
    () => initialFocusVariantId || allTags[0]?.variantId || null
  );
  const [previewTab, setPreviewTab] = useState<StudioPreviewTab>('spread');
  const [a4PreviewScope, setA4PreviewScope] = useState<'selection' | 'model'>('selection');
  const [busyAction, setBusyAction] = useState<'pdf' | 'print' | 'preview' | null>(null);
  const [printPayload, setPrintPayload] = useState<
    Array<{ tag: EyewearTagRecord; dataUrl: string; themeId: EyewearTagConfig['themeId'] }>
  >([]);

  const dims = useMemo(() => deriveTagDimensions(tagConfig), [tagConfig]);
  const maxDrawableQrMm = useMemo(
    () => getMaxDrawableQrSizeMm(dims, tagConfig.showModelName),
    [dims, tagConfig.showModelName]
  );
  const activeTheme = useMemo(() => getEyewearTagTheme(tagConfig.themeId), [tagConfig.themeId]);
  const singlePageLayout = useMemo(() => computeA4EyewearTagLayout(1, tagConfig), [tagConfig]);

  useEffect(() => {
    setDimDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      (Object.keys(TAG_DIM_LIMITS) as TagDimField[]).forEach((field) => {
        const cur = prev[field];
        const parsed = Number(cur);
        if (cur.trim() === '' || cur.endsWith('.')) return;
        if (Number.isFinite(parsed) && Math.abs(parsed - tagConfig[field]) < 0.001) return;
        next[field] = String(tagConfig[field]);
        changed = true;
      });
      return changed ? next : prev;
    });
  }, [
    tagConfig.frontWidthMm,
    tagConfig.faceHeightMm,
    tagConfig.bridgeWidthMm,
    tagConfig.bridgeHeightMm,
    tagConfig.qrSizeMm,
  ]);

  const updateTagConfig = (patch: Partial<EyewearTagConfig>) => {
    setTagConfig((prev) => {
      const next = normalizeEyewearTagConfig({ ...prev, ...patch });
      saveEyewearTagConfig(next);
      return next;
    });
  };

  const resetTagConfig = () => {
    const next = normalizeEyewearTagConfig(DEFAULT_TAG_CONFIG);
    setTagConfig(next);
    setDimDrafts(configToDimDrafts(next));
    saveEyewearTagConfig(next);
    onToast(isEn ? 'Reset tag design & dimensions to default.' : 'تمت استعادة التصميم والمقاسات الافتراضية.');
  };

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

  const categoryCounts = useMemo(() => {
    const countsById = new Map<string, number>();
    let uncategorized = 0;
    for (const tag of allTags) {
      const catId = (tag.categoryId || '').trim();
      if (!catId || !categoryMap.has(catId)) {
        uncategorized += 1;
      } else {
        countsById.set(catId, (countsById.get(catId) ?? 0) + 1);
      }
    }
    return { countsById, uncategorized };
  }, [allTags, categoryMap]);

  const getCategoryDisplayName = (tag: EyewearTagRecord): string => {
    const catId = (tag.categoryId || '').trim();
    const cat = catId ? categoryMap.get(catId) : undefined;
    if (cat) return isEn ? cat.name || cat.nameAr : cat.nameAr || cat.name;
    return tag.categoryName || '';
  };

  const filteredTags = useMemo(
    () =>
      filterEyewearTags({
        tags: allTags,
        query: searchQuery,
        statusFilter,
        registry,
        selectedIds,
        categoryFilter,
      }),
    [allTags, searchQuery, statusFilter, registry, selectedIds, categoryFilter]
  );

  const selectedTags = useMemo(
    () => allTags.filter((t) => selectedIds.has(t.variantId)),
    [allTags, selectedIds]
  );

  const previewTag = useMemo(
    () => allTags.find((t) => t.variantId === previewVariantId) || allTags[0] || null,
    [allTags, previewVariantId]
  );

  const previewModelTags = useMemo(() => {
    if (!previewTag) return [];
    return allTags.filter((t) => t.modelId === previewTag.modelId);
  }, [allTags, previewTag]);

  const previewModelExpanded = useMemo(
    () => expandEyewearTagsByQty(previewModelTags),
    [previewModelTags]
  );

  const resolveEffectiveCopies = (tag: EyewearTagRecord): number => {
    if (Object.prototype.hasOwnProperty.call(customCopies, tag.variantId)) {
      return Math.max(0, Math.min(200, Math.trunc(customCopies[tag.variantId] || 0)));
    }
    return useStockQty ? Math.max(1, tag.qty || 1) : 1;
  };

  const expandTargets = (targets: EyewearTagRecord[]): EyewearTagRecord[] => {
    const map: Record<string, number> = {};
    for (const t of targets) {
      map[t.variantId] = resolveEffectiveCopies(t);
    }
    const expanded = expandEyewearTagsByQty(targets, map);
    return expanded.length > 0 ? expanded : targets;
  };

  const expandedSelectedTags = useMemo(() => {
    if (selectedTags.length === 0) return [];
    const map: Record<string, number> = {};
    for (const t of selectedTags) {
      map[t.variantId] = Object.prototype.hasOwnProperty.call(customCopies, t.variantId)
        ? Math.max(0, Math.min(200, Math.trunc(customCopies[t.variantId] || 0)))
        : useStockQty
        ? Math.max(1, t.qty || 1)
        : 1;
    }
    const out = expandEyewearTagsByQty(selectedTags, map);
    return out.length > 0 ? out : selectedTags;
  }, [selectedTags, customCopies, useStockQty]);

  const a4PreviewTags = useMemo(() => {
    if (a4PreviewScope === 'model' && previewModelExpanded.length > 0) {
      return previewModelExpanded;
    }
    if (expandedSelectedTags.length > 0) return expandedSelectedTags;
    return previewTag ? [previewTag] : [];
  }, [a4PreviewScope, previewModelExpanded, expandedSelectedTags, previewTag]);

  const a4PreviewHeaderTitle = useMemo(() => {
    if (a4PreviewScope === 'model' && previewTag) {
      const baseSku = models.find((m) => m.id === previewTag.modelId)?.sku || previewTag.sku;
      return `${previewTag.brand} (${baseSku}) — ${a4PreviewTags.length} pcs`;
    }
    return undefined;
  }, [a4PreviewScope, previewTag, models, a4PreviewTags.length]);

  const selectedPageCount =
    expandedSelectedTags.length > 0
      ? computeA4EyewearTagLayout(expandedSelectedTags.length, tagConfig).pageCount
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

  const selectAllVisible = () => setSelectedIds(new Set(filteredTags.map((t) => t.variantId)));
  const selectAllInventory = () => setSelectedIds(new Set(allTags.map((t) => t.variantId)));
  const clearSelection = () => setSelectedIds(new Set());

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
      tagConfig.autoThemeByCategory
        ? isEn
          ? `Generated ${targets.length} unique eyewear tag(s) (Auto by category).`
          : `تم إنشاء ${targets.length} تاج فريد بتصميم تلقائي حسب كل تصنيف.`
        : isEn
        ? `Generated ${targets.length} unique eyewear tag(s) (${activeTheme.nameEn}).`
        : `تم إنشاء ${targets.length} تاج فريد بشكل «${activeTheme.nameAr}».`
    );
  };

  const handleDownloadPdf = async (
    overrideTargets?: EyewearTagRecord[],
    pdfMeta?: { filenamePrefix?: string; headerTitle?: string; skipExpand?: boolean }
  ) => {
    const rawTargets = overrideTargets ?? getTargetsOrToast();
    if (!rawTargets || rawTargets.length === 0) return;
    const targets = pdfMeta?.skipExpand ? rawTargets : expandTargets(rawTargets);
    const distinctThemes = new Set(
      targets.map((t, idx) => resolveEffectiveTagConfig(tagConfig, t, idx).themeId)
    );
    const themeSummaryEn =
      distinctThemes.size > 1
        ? `Auto · ${distinctThemes.size} styles`
        : getEyewearTagTheme(Array.from(distinctThemes)[0] ?? tagConfig.themeId).nameEn;
    const themeSummaryAr =
      distinctThemes.size > 1
        ? `تلقائي · ${distinctThemes.size} تصاميم`
        : getEyewearTagTheme(Array.from(distinctThemes)[0] ?? tagConfig.themeId).nameAr;
    setBusyAction('pdf');
    try {
      await new Promise((r) => setTimeout(r, 20));
      const res = downloadEyewearTagsA4Pdf(targets, {
        config: tagConfig,
        filenamePrefix: pdfMeta?.filenamePrefix,
        headerTitle: pdfMeta?.headerTitle,
      });
      persistGenerated(rawTargets);
      onToast(
        isEn
          ? `Downloaded A4 PDF (${themeSummaryEn}): ${res.tagCount} tag(s) · ${res.pageCount} page(s).`
          : `تم تحميل PDF (${themeSummaryAr}): ${res.tagCount} تاج في ${res.pageCount} صفحة A4 (100% Actual Size).`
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

  const handleDownloadDedicatedModelPdf = async (modelTags: EyewearTagRecord[]) => {
    if (modelTags.length === 0) return;
    const expanded = expandEyewearTagsByQty(modelTags);
    const first = modelTags[0];
    const baseSku = models.find((m) => m.id === first.modelId)?.sku || first.sku;
    await handleDownloadPdf(expanded, {
      filenamePrefix: baseSku || first.brand,
      headerTitle: `${first.brand} (${baseSku}) — ${expanded.length} pcs`,
      skipExpand: true,
    });
  };

  const handleOpenPdfTab = async (overrideTargets?: EyewearTagRecord[]) => {
    const rawTargets = overrideTargets ?? getTargetsOrToast();
    if (!rawTargets || rawTargets.length === 0) return;
    const targets = expandTargets(rawTargets);
    setBusyAction('preview');
    try {
      await new Promise((r) => setTimeout(r, 20));
      openEyewearTagsPdfPreview(targets, { config: tagConfig });
      persistGenerated(rawTargets);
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
    const rawTargets = overrideTargets ?? getTargetsOrToast();
    if (!rawTargets || rawTargets.length === 0) return;
    const targets = expandTargets(rawTargets);
    setBusyAction('print');
    try {
      await new Promise((r) => setTimeout(r, 20));
      const dataUrlCache = new Map<string, string>();
      const rendered = targets.map((tag, idx) => {
        const itemConfig = resolveEffectiveTagConfig(tagConfig, tag, idx);
        const cacheKey = `${tag.variantId}:${tag.dataHash}:${itemConfig.themeId}`;
        let dataUrl = dataUrlCache.get(cacheKey);
        if (!dataUrl) {
          dataUrl = renderEyewearTagSpreadDataUrl(tag, {
            pxPerMm: 22,
            showFoldLine: itemConfig.showFoldLine,
            showCutContour: itemConfig.showCutMarks,
            format: 'png',
            config: itemConfig,
          });
          dataUrlCache.set(cacheKey, dataUrl);
        }
        return { tag, dataUrl, themeId: itemConfig.themeId };
      });
      setPrintPayload(rendered);
      persistGenerated(rawTargets);

      await new Promise((r) => setTimeout(r, 120));
      document.body.classList.add('printing-eyewear-tags');
      const cleanup = () => {
        document.body.classList.remove('printing-eyewear-tags');
        window.removeEventListener('afterprint', cleanup);
        setPrintPayload([]);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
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
    const layout = computeA4EyewearTagLayout(printPayload.length, tagConfig);
    return groupPlacementsByPage(printPayload, layout);
  }, [printPayload, tagConfig]);

  const statusBadge = (status: 'pending' | 'generated' | 'outdated') => {
    if (status === 'generated') {
      return (
        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'Ready' : 'تم إنشاؤه'}</span>
        </span>
      );
    }
    if (status === 'outdated') {
      return (
        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 text-[11px] font-semibold whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'Updated' : 'محدّث'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 text-[11px] font-medium whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{isEn ? 'Pending' : 'بدون تاج'}</span>
      </span>
    );
  };

  const samplePreviewTag: EyewearTagRecord = previewTag || {
    variantId: 'sample_preview',
    modelId: 'sample_model',
    sku: 'TR-3209',
    qrPayload: 'MO00000903',
    brand: 'MIDO ROUND',
    modelName: 'Classic Frame',
    colorName: 'Black',
    price: 450,
    priceFormatted: '450 EGP',
    size: '50-20-145',
    qty: 1,
    dataHash: 'sample00',
    skuAutoGenerated: false,
    qrAutoGenerated: false,
  };

  const samplePreviewIndex = useMemo(() => {
    const idx = allTags.findIndex((t) => t.variantId === samplePreviewTag.variantId);
    return idx >= 0 ? idx : 0;
  }, [allTags, samplePreviewTag.variantId]);
  const samplePreviewConfig = useMemo(
    () => resolveEffectiveTagConfig(tagConfig, samplePreviewTag, samplePreviewIndex),
    [tagConfig, samplePreviewTag, samplePreviewIndex]
  );
  const samplePreviewTheme = useMemo(
    () => getEyewearTagTheme(samplePreviewConfig.themeId),
    [samplePreviewConfig.themeId]
  );
  const printHeaderThemeLabel = useMemo(() => {
    const ids = Array.from(new Set(printPayload.map((p) => p.themeId)));
    if (ids.length > 1) return `Auto by Category · ${ids.length} styles`;
    return getEyewearTagTheme(ids[0] ?? tagConfig.themeId).nameEn;
  }, [printPayload, tagConfig.themeId]);

  return (
    <div className="space-y-4">
      {/* Header & Main Actions */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Tag className="w-5 h-5 text-[#c9a24b] shrink-0" />
              <span>Eyewear Tags – ملصقات النظارات</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Choose from 8 luxury & kids tag styles — auto-assigned per category in a single A4 PDF with full stock quantities.'
                : '8 تصاميم فاخرة وأطفالي — يُخصّص شكل كل تاج تلقائياً حسب تصنيفه في ملف PDF واحد مع تكرار كل لون حسب كميته.'}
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
            onClick={() => {
              setA4PreviewScope('selection');
              setPreviewTab('a4_sheet');
            }}
            className="min-h-[40px] px-4 rounded-xl border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FileText className="w-4 h-4" />
            <span>{isEn ? 'Preview A4 Sheet' : 'معاينة صفحة A4'}</span>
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
                ? `Download A4 PDF${expandedSelectedTags.length > 0 ? ` (${expandedSelectedTags.length} · ${selectedPageCount}p)` : ''}`
                : `تحميل PDF${expandedSelectedTags.length > 0 ? ` (${expandedSelectedTags.length} تاج · ${selectedPageCount} ص)` : ''}`}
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
            className="min-h-[40px] px-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>
              {isEn
                ? `Print Untagged (${counts.needsTag})`
                : `طباعة بدون تاج (${counts.needsTag})`}
            </span>
          </button>
        </div>
      </div>

      {/* Design Style Picker & Custom Dimensions Studio */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-5">
        {/* 1. Theme / Shape Picker */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
              <Palette className="w-4 h-4 text-[#c9a24b]" />
              <span>{isEn ? 'Choose Tag Style' : 'اختر شكل وتصميم التاج'}</span>
            </h3>
            <span className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
              {tagConfig.autoThemeByCategory
                ? isEn
                  ? `Auto by Category (Fallback: ${activeTheme.nameEn})`
                  : `تلقائي حسب التصنيف (الافتراضي: ${activeTheme.nameAr})`
                : isEn
                ? `Selected: ${activeTheme.nameEn}`
                : `التصميم المختار: ${activeTheme.nameAr}`}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {EYEWEAR_TAG_THEME_LIST.map((t) => {
              const selected = tagConfig.themeId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updateTagConfig({ themeId: t.id })}
                  className={`rounded-xl border p-2.5 text-start transition-all cursor-pointer flex flex-col gap-2 ${
                    selected
                      ? 'border-[#c9a24b] ring-2 ring-[#c9a24b]/35 bg-[#fbf6ea] dark:bg-[#1a2936]'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0d1722] hover:border-[#c9a24b]/60'
                  }`}
                >
                  {/* Real mini SVG back/front dual swatch */}
                  <div className="flex items-center justify-center gap-1.5 bg-white/80 dark:bg-slate-900/50 rounded-lg p-1.5 border border-slate-100 dark:border-slate-800" dir="ltr">
                    <div className="w-8">
                      <EyewearTagPreview
                        tag={samplePreviewTag}
                        config={{ ...tagConfig, themeId: t.id }}
                        mode="back"
                        showDimensions={false}
                        showShadow={false}
                      />
                    </div>
                    <div className="w-8">
                      <EyewearTagPreview
                        tag={samplePreviewTag}
                        config={{ ...tagConfig, themeId: t.id }}
                        mode="front"
                        showDimensions={false}
                        showShadow={false}
                      />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full border shrink-0"
                        style={{ backgroundColor: t.swatchPrimary, borderColor: t.swatchAccent }}
                      />
                      <span className="text-xs font-extrabold truncate text-slate-900 dark:text-white">
                        {isEn ? t.nameEn : t.nameAr}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug line-clamp-1">
                      {isEn ? t.descEn : t.descAr}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Custom Tag Dimensions & Presets */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
              <Ruler className="w-4 h-4 text-[#c9a24b]" />
              <span>{isEn ? 'Customize Tag Dimensions (mm)' : 'التحكم في مقاسات التاج (بالمليمتر)'}</span>
            </h3>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {TAG_SIZE_PRESETS.map((preset) => {
                const isMatch =
                  Math.abs(tagConfig.frontWidthMm - preset.frontWidthMm) < 0.05 &&
                  Math.abs(tagConfig.faceHeightMm - preset.faceHeightMm) < 0.05 &&
                  Math.abs(tagConfig.bridgeWidthMm - preset.bridgeWidthMm) < 0.05 &&
                  Math.abs(tagConfig.bridgeHeightMm - preset.bridgeHeightMm) < 0.05 &&
                  Math.abs(tagConfig.qrSizeMm - preset.qrSizeMm) < 0.05;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      updateTagConfig({
                        frontWidthMm: preset.frontWidthMm,
                        faceHeightMm: preset.faceHeightMm,
                        bridgeWidthMm: preset.bridgeWidthMm,
                        bridgeHeightMm: preset.bridgeHeightMm,
                        qrSizeMm: preset.qrSizeMm,
                      });
                      setDimDrafts({
                        frontWidthMm: String(preset.frontWidthMm),
                        faceHeightMm: String(preset.faceHeightMm),
                        bridgeWidthMm: String(preset.bridgeWidthMm),
                        bridgeHeightMm: String(preset.bridgeHeightMm),
                        qrSizeMm: String(preset.qrSizeMm),
                      });
                    }}
                    className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer transition-colors ${
                      isMatch
                        ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                    }`}
                  >
                    {isEn ? preset.labelEn : preset.labelAr}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={resetTagConfig}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                title={isEn ? 'Reset defaults' : 'إرجاع الافتراضي'}
              >
                <RotateCcw className="w-3 h-3" />
                <span>{isEn ? 'Reset' : 'افتراضي'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            {(
              [
                ['frontWidthMm', isEn ? 'Width (mm)' : 'عرض التاج (مم)'],
                ['faceHeightMm', isEn ? 'Face Height (mm)' : 'ارتفاع الوجه (مم)'],
                ['bridgeWidthMm', isEn ? 'Bridge Width (mm)' : 'عرض الجسر (مم)'],
                ['bridgeHeightMm', isEn ? 'Bridge Length (mm)' : 'طول الجسر (مم)'],
                ['qrSizeMm', isEn ? 'QR Size (mm)' : 'حجم QR (مم)'],
              ] as const
            ).map(([field, label]) => {
              const limits = TAG_DIM_LIMITS[field];
              return (
                <label key={field} className="block space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    {label}
                  </span>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    dir="ltr"
                    value={dimDrafts[field]}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDimDrafts((prev) => ({ ...prev, [field]: raw }));
                      const trimmed = raw.trim();
                      if (!trimmed || trimmed.endsWith('.')) return;
                      const num = Number(trimmed);
                      if (!Number.isFinite(num) || num <= 0) return;
                      updateTagConfig({ [field]: num });
                    }}
                    onBlur={() => {
                      const raw = dimDrafts[field].trim();
                      const num = Number(raw);
                      if (raw === '' || !Number.isFinite(num) || num <= 0) {
                        setDimDrafts((prev) => ({ ...prev, [field]: String(tagConfig[field]) }));
                      } else {
                        const rounded =
                          Math.round(Math.min(limits.max, Math.max(limits.min, num)) * 100) / 100;
                        updateTagConfig({ [field]: rounded });
                        setDimDrafts((prev) => ({ ...prev, [field]: String(rounded) }));
                      }
                    }}
                    className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fafc] dark:bg-[#0d1722] font-mono-num font-bold text-xs focus:outline-none focus:border-[#c9a24b]"
                  />
                  {field === 'bridgeWidthMm' && tagConfig.bridgeWidthMm > tagConfig.frontWidthMm && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400 leading-tight">
                      {isEn
                        ? `Fits up to ${tagConfig.frontWidthMm} mm inside card`
                        : `يتناسب داخل البطاقة حتى ${tagConfig.frontWidthMm} مم`}
                    </span>
                  )}
                  {field === 'qrSizeMm' && tagConfig.qrSizeMm > maxDrawableQrMm && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400 leading-tight">
                      {isEn
                        ? `Fits up to ${maxDrawableQrMm} mm inside card`
                        : `يتناسب داخل البطاقة حتى ${maxDrawableQrMm} مم`}
                    </span>
                  )}
                </label>
              );
            })}

            <div className="rounded-xl border border-[#c9a24b]/40 bg-[#fbf6ea] dark:bg-[#1a2936] px-3 py-2 flex flex-col justify-center">
              <span className="text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                {isEn ? 'A4 Auto-Fit' : 'السعة التلقائية A4'}
              </span>
              <span className="text-sm font-extrabold font-mono-num text-slate-900 dark:text-white" dir="ltr">
                {singlePageLayout.cols}×{singlePageLayout.rows} = {singlePageLayout.perPage}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num" dir="ltr">
                {dims.totalWidthMm}×{dims.totalHeightMm} mm
              </span>
            </div>
          </div>

          {/* Orientation & Print Options */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs">
            <label className="inline-flex items-center gap-1.5 font-semibold">
              <span className="text-slate-500 dark:text-slate-400">
                {isEn ? 'Orientation:' : 'الاتجاه:'}
              </span>
              <select
                value={tagConfig.orientation}
                onChange={(e) =>
                  updateTagConfig({
                    orientation: e.target.value as EyewearTagConfig['orientation'],
                  })
                }
                className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold"
              >
                <option value="front_bottom_upright">
                  {isEn ? 'Front upright (Bottom) · Back 180° (Top)' : 'الأمامي معدول بالأسفل · الخلفي مقلوب بالأعلى'}
                </option>
                <option value="back_bottom_upright">
                  {isEn ? 'Back upright (Bottom) · Front 180° (Top)' : 'الخلفي معدول بالأسفل · الأمامي مقلوب بالأعلى'}
                </option>
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
              <input
                type="checkbox"
                checked={tagConfig.autoThemeByCategory}
                onChange={(e) => updateTagConfig({ autoThemeByCategory: e.target.checked })}
              />
              <span>{isEn ? 'Auto theme by category' : 'تصميم تلقائي حسب التصنيف'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-bold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={useStockQty}
                onChange={(e) => {
                  setUseStockQty(e.target.checked);
                  setCustomCopies({});
                }}
              />
              <span>{isEn ? 'Copies = Stock Qty' : 'تكرار حسب الكمية'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tagConfig.showModelName}
                onChange={(e) => updateTagConfig({ showModelName: e.target.checked })}
              />
              <span>{isEn ? 'Show model name' : 'إظهار اسم الموديل'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tagConfig.showCutMarks}
                onChange={(e) => updateTagConfig({ showCutMarks: e.target.checked })}
              />
              <Scissors className="w-3.5 h-3.5 text-slate-400" />
              <span>{isEn ? 'Cut marks' : 'علامات القص'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tagConfig.showFoldLine}
                onChange={(e) => updateTagConfig({ showFoldLine: e.target.checked })}
              />
              <span>{isEn ? 'Fold line' : 'خط الطي'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tagConfig.showFoldLabel}
                onChange={(e) => updateTagConfig({ showFoldLabel: e.target.checked })}
              />
              <span>{isEn ? 'FOLD label' : 'كلمة FOLD'}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tagConfig.showScaleCheck}
                onChange={(e) => updateTagConfig({ showScaleCheck: e.target.checked })}
              />
              <span>{isEn ? '50mm ruler' : 'مسطرة 50 مم'}</span>
            </label>
          </div>
        </div>
      </div>

      {/* Live Preview Panel (Full A4 Sheet Preview + Single Tag Close-up Views) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Eye className="w-4 h-4 text-[#c9a24b] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold truncate">
                {previewTab === 'a4_sheet'
                  ? isEn
                    ? 'A4 Sheet Preview (Before Download)'
                    : 'معاينة صفحة A4 قبل التحميل'
                  : `${isEn ? 'Live Tag Preview' : 'معاينة التاج'} · ${samplePreviewTag.brand} ${samplePreviewTag.colorName}`}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num truncate">
                {isEn ? samplePreviewTheme.nameEn : samplePreviewTheme.nameAr}
                {tagConfig.autoThemeByCategory ? (isEn ? ' (Auto)' : ' (تلقائي)') : ''}
                {' · '}
                {dims.frontWidthMm}×{dims.frontHeightMm}mm · Bridge {dims.bridgeWidthMm}×{dims.bridgeHeightMm}mm · QR {dims.qrSizeMm}×{dims.qrSizeMm}mm
              </p>
            </div>
            {previewTag && statusBadge(getEyewearTagStatus(previewTag, registry))}
          </div>

          <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0d1722] p-0.5 text-xs font-bold">
            {(
              [
                ['spread', isEn ? `Strip (${dims.totalWidthMm}×${dims.totalHeightMm})` : 'متصل للطي'],
                ['a4_sheet', isEn ? 'A4 Sheet' : 'صفحة A4 كاملة'],
                ['front', isEn ? 'Front' : 'الأمامي'],
                ['back', isEn ? 'Back' : 'الخلفي'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setPreviewTab(m)}
                className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                  previewTab === m
                    ? 'bg-[#c9a24b] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {previewTab === 'a4_sheet' ? (
          <div className="space-y-3">
            {/* Scope toggle: Current selection vs Previewed Model (all colors × qty) */}
            {previewTag && previewModelTags.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-[#0d1722]">
                  <button
                    type="button"
                    onClick={() => setA4PreviewScope('selection')}
                    className={`px-3 py-1 font-bold cursor-pointer ${
                      a4PreviewScope === 'selection'
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isEn
                      ? `Selected (${expandedSelectedTags.length || 1})`
                      : `المحدد (${expandedSelectedTags.length || 1})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setA4PreviewScope('model')}
                    className={`px-3 py-1 font-bold cursor-pointer ${
                      a4PreviewScope === 'model'
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isEn
                      ? `This Model × Qty (${previewModelExpanded.length})`
                      : `هذا الموديل حسب الكمية (${previewModelExpanded.length})`}
                  </button>
                </div>

                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Tip: Print A4 at 100% Actual Size and verify the 50 mm bar with a ruler.'
                    : 'تأكد عند الطباعة من اختيار A4 بنسبة 100% Actual Size ومراجعة مسطرة الـ 50 مم.'}
                </span>
              </div>
            )}

            <EyewearTagA4Preview
              tags={a4PreviewTags.length > 0 ? a4PreviewTags : [samplePreviewTag]}
              config={tagConfig}
              lang={lang}
              headerTitle={a4PreviewHeaderTitle}
              busy={busyAction !== null}
              onDownloadPdf={() => {
                if (a4PreviewScope === 'model' && previewModelTags.length > 0) {
                  void handleDownloadDedicatedModelPdf(previewModelTags);
                } else if (a4PreviewTags.length > 0) {
                  void handleDownloadPdf(a4PreviewTags, { skipExpand: true });
                }
              }}
            />
          </div>
        ) : (
          <>
            <div
              dir="ltr"
              className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-[#f8fafc] dark:bg-[#0d1722] p-4 sm:p-6 flex items-center justify-center overflow-x-auto"
            >
              <div
                className={`w-full ${
                  previewTab === 'spread' ? 'max-w-[350px]' : 'max-w-[340px]'
                }`}
              >
                <EyewearTagPreview
                  tag={samplePreviewTag}
                  config={samplePreviewConfig}
                  mode={previewTab}
                  showDimensions
                  showFoldLine={samplePreviewConfig.showFoldLine}
                />
              </div>
            </div>

            {previewTag && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {isEn
                    ? 'Back face is uniform across all glasses. Changes to style or dimensions update every preview & PDF instantly.'
                    : 'الوجه الخلفي موحد لكل النظارات. أي تغيير في التصميم أو المقاسات يُطبق فوراً على المعاينة وملف PDF.'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {previewModelTags.length > 0 && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleDownloadDedicatedModelPdf(previewModelTags)}
                      className="px-3 py-1.5 rounded-lg bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {isEn
                          ? `Model PDF (${previewModelExpanded.length} tags)`
                          : `PDF مخصص للموديل (${previewModelExpanded.length} تاج)`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleGenerateTags([previewTag])}
                    className="px-2.5 py-1.5 rounded-lg border border-[#c9a24b] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold cursor-pointer"
                  >
                    {isEn ? 'Generate This Tag' : 'إنشاء هذا التاج'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf([previewTag], { skipExpand: true })}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
                  >
                    {isEn ? '1 Tag PDF' : 'تاج واحد PDF'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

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
                    ? 'Search by SKU, barcode, model name, brand, category, or color...'
                    : 'ابحث بكود SKU أو الباركود أو اسم النظارة أو الموديل أو التصنيف أو اللون...'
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

          {activeCategories.length > 0 && (
            <div
              role="tablist"
              aria-label={isEn ? 'Filter by category' : 'تصفية حسب التصنيف'}
              className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-1 border-t border-slate-100 dark:border-slate-800/80 text-xs"
            >
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 me-1">
                {isEn ? 'Category:' : 'التصنيف:'}
              </span>
              <button
                type="button"
                role="tab"
                aria-selected={categoryFilter === 'all'}
                onClick={() => setCategoryFilter('all')}
                className={`min-h-[30px] px-3 rounded-lg border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-slate-900 dark:bg-[#e8cf8b] border-slate-900 dark:border-[#c9a24b] text-white dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                }`}
              >
                {isEn ? `All Categories (${allTags.length})` : `كل التصنيفات (${allTags.length})`}
              </button>
              {activeCategories.map((cat) => {
                const count = categoryCounts.countsById.get(cat.id) ?? 0;
                const active = categoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[30px] px-3 rounded-lg border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-[#e8cf8b] border-slate-900 dark:border-[#c9a24b] text-white dark:text-slate-900'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                    }`}
                  >
                    {isEn ? cat.name || cat.nameAr : cat.nameAr || cat.name} ({count})
                  </button>
                );
              })}
              {categoryCounts.uncategorized > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={categoryFilter === '__uncategorized__'}
                  onClick={() => setCategoryFilter('__uncategorized__')}
                  className={`min-h-[30px] px-3 rounded-lg border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    categoryFilter === '__uncategorized__'
                      ? 'bg-slate-900 dark:bg-[#e8cf8b] border-slate-900 dark:border-[#c9a24b] text-white dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-500 dark:text-slate-400 hover:border-[#c9a24b]'
                  }`}
                >
                  {isEn
                    ? `Uncategorized (${categoryCounts.uncategorized})`
                    : `بدون تصنيف (${categoryCounts.uncategorized})`}
                </button>
              )}
            </div>
          )}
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
                  <th className="px-3 py-2.5 text-start whitespace-nowrap">{isEn ? 'Category' : 'التصنيف'}</th>
                  <th className="px-3 py-2.5 text-start">SKU</th>
                  <th className="px-3 py-2.5 text-start">QR Code</th>
                  <th className="px-3 py-2.5 text-center">{isEn ? 'Price' : 'السعر'}</th>
                  <th className="px-3 py-2.5 text-center">{isEn ? 'Qty' : 'الكمية'}</th>
                  <th className="px-3 py-2.5 text-center">{isEn ? 'Copies' : 'عدد النسخ'}</th>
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
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {(() => {
                          const catLabel = getCategoryDisplayName(tag);
                          const rowTheme = getEyewearTagTheme(
                            resolveEffectiveTagConfig(tagConfig, tag, filteredTags.indexOf(tag)).themeId
                          );
                          return (
                            <div className="space-y-0.5">
                              {catLabel ? (
                                <span className="block text-slate-700 dark:text-slate-200 font-semibold">
                                  {catLabel}
                                </span>
                              ) : (
                                <span className="block text-slate-400 dark:text-slate-500">
                                  {isEn ? '—' : 'بدون تصنيف'}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                <span
                                  className="w-2 h-2 rounded-full border shrink-0"
                                  style={{
                                    backgroundColor: rowTheme.swatchPrimary,
                                    borderColor: rowTheme.swatchAccent,
                                  }}
                                />
                                <span>{isEn ? rowTheme.nameEn : rowTheme.nameAr}</span>
                              </span>
                            </div>
                          );
                        })()}
                      </td>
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
                      <td
                        className="px-3 py-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="number"
                          min={0}
                          max={200}
                          aria-label={`${isEn ? 'Copies for' : 'عدد نسخ'} ${tag.colorName}`}
                          value={resolveEffectiveCopies(tag)}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(200, Math.trunc(Number(e.target.value) || 0)));
                            setCustomCopies((prev) => ({ ...prev, [tag.variantId]: val }));
                          }}
                          className="w-14 min-h-[28px] px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-center font-mono-num text-xs font-bold"
                        />
                      </td>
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
                              setPreviewTab('spread');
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

      {/* Dedicated Hidden A4 Direct-Print Root */}
      {printPages.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="eyewear-tags-print-root" dir="ltr" aria-hidden="true">
            {printPages.map((pageEntries, pageIdx) => (
              <section key={pageIdx} className="eyewear-tags-a4-page">
                <div className="eyewear-tags-a4-header">
                  <strong>MIDO OPTICS Eyewear Tags ({printHeaderThemeLabel})</strong>
                  <span>
                    {dims.frontWidthMm}×{dims.frontHeightMm}mm · Bridge {dims.bridgeWidthMm}×{dims.bridgeHeightMm}mm · QR {dims.qrSizeMm}×{dims.qrSizeMm}mm · 100% Actual Size
                  </span>
                </div>
                <div className="eyewear-tags-a4-grid">
                  {pageEntries.map(({ item, placement }, idx) => (
                    <div
                      key={`${item.tag.variantId}_${pageIdx}_${idx}`}
                      className="eyewear-tag-print-slot"
                      style={{
                        left: `${placement.xMm}mm`,
                        top: `${placement.yMm}mm`,
                        width: `${placement.widthMm}mm`,
                        height: `${placement.heightMm}mm`,
                      }}
                    >
                      <img src={item.dataUrl} alt="" className="eyewear-tag-print-img" />
                    </div>
                  ))}
                </div>
                <div className="eyewear-tags-a4-footer">
                  {tagConfig.showScaleCheck
                    ? 'Scale check: 50 mm  ·  '
                    : ''}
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
