import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Printer,
  RotateCcw,
  Ruler,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  computeA4GridLayout,
  DEFAULT_LENS_QR_BG_URL,
  downloadBarcodeLabelsPdf,
  expandPrintableLabels,
  getLabelPresetDimensions,
  getMaxDrawableLabelQrMm,
  normalizeQrLabelConfig,
  openBarcodeLabelsPrintWindow,
  preloadLabelImage,
  QR_LABEL_SIZE_PRESETS,
  type PrintableLabelItem,
  type QrLabelCustomConfig,
  type QrLabelSizePresetSpec,
  type QrLabelThemeId,
} from '../../inventory/lib/labelPdf';
import { resolvePresetAfterDimensionChange } from '../../inventory/lib/settings';
import type { InvLabelPreset } from '../../inventory/types';
import { QrLabelA4SheetPreview, QrLabelPreview } from '../../inventory/components/QrLabelPreview';
import type { InventoryData, SheetId } from '../types/inventory';
import { getLensQrCatalogItems, getOrderedSheetIds } from '../utils/inventoryLogic';
import {
  computeLensQrStatusCounts,
  DEFAULT_LENS_QR_LABEL_SETTINGS,
  formatLensBadgeText,
  getLensDisplaySheetName,
  getLensQrStatusInfo,
  getSignedLensPowers,
  lensItemToPrintableLabel,
  loadLensQrLabelSettings,
  loadLensQrRegistry,
  markLensQrItemsGenerated,
  resolveLensQrBgUrl,
  SAMPLE_LENS_PREVIEW_ITEM,
  saveLensQrLabelSettings,
  saveLensQrRegistry,
  sortLensQrItemsByCyl,
  type LensQrBgMode,
  type LensQrCatalogItem,
  type LensQrLabelSettings,
  type LensQrRegistry,
  type LensQrStatusFilter,
} from '../utils/lensQrLabels';

interface QrCatalogViewProps {
  data: InventoryData;
}

const QR_LABEL_DIM_LIMITS = {
  widthMm: { min: 20, max: 200 },
  heightMm: { min: 12, max: 150 },
  qrSizeMm: { min: 6, max: 120 },
  borderInsetMm: { min: 0, max: 8 },
  textScalePct: { min: 70, max: 140 },
} as const;

type QrDimField = keyof typeof QR_LABEL_DIM_LIMITS;

const INITIAL_VISIBLE_CARDS = 48;
const LOAD_MORE_STEP = 48;
const LENS_PDF_HEADER = 'MIDO OPTICS — Lens QR Labels';
const LENS_PDF_PREFIX = 'mido-optics-lens-qr-labels';

export function QrCatalogView({ data }: QrCatalogViewProps) {
  const [labelSettings, setLabelSettings] = useState<LensQrLabelSettings>(() =>
    loadLensQrLabelSettings()
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copiesById, setCopiesById] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [sheetFilter, setSheetFilter] = useState<SheetId | 'all'>('all');
  const [registry, setRegistry] = useState<LensQrRegistry>(() => loadLensQrRegistry());
  const [statusFilter, setStatusFilter] = useState<LensQrStatusFilter>('all');
  const [confirmResetRegistry, setConfirmResetRegistry] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_CARDS);
  const [dimDrafts, setDimDrafts] = useState<Record<QrDimField, string>>(() => {
    const initial = loadLensQrLabelSettings();
    return {
      widthMm: String(initial.labelWidthMm || 40),
      heightMm: String(initial.labelHeightMm || 26),
      qrSizeMm: String(initial.qrConfig.qrSizeMm),
      borderInsetMm: String(initial.qrConfig.borderInsetMm),
      textScalePct: String(initial.qrConfig.textScalePct),
    };
  });
  const [previewMode, setPreviewMode] = useState<'single' | 'a4'>('single');
  const [a4Scope, setA4Scope] = useState<'selection' | 'all_stock'>('selection');
  const [showDimensions, setShowDimensions] = useState(true);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    labelPreset,
    labelWidthMm,
    labelHeightMm,
    footerStyle,
    qrConfig,
    bgMode,
    customBgDataUrl,
  } = labelSettings;
  const themeId: QrLabelThemeId = 'minimal_black';
  const activeBgUrl = useMemo(
    () => resolveLensQrBgUrl({ bgMode, customBgDataUrl }),
    [bgMode, customBgDataUrl]
  );

  useEffect(() => {
    if (activeBgUrl) {
      void preloadLabelImage(activeBgUrl);
    }
  }, [activeBgUrl]);

  const handleUploadCustomBg = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatusMessage('اختر ملف صورة صالح (JPG / PNG / WebP)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result.startsWith('data:image/')) {
        setStatusMessage('تعذّر قراءة الصورة');
        return;
      }
      updateSettings({ bgMode: 'custom', customBgDataUrl: result });
      setStatusMessage('تم تطبيق الخلفية المخصصة على ملصقات QR');
    };
    reader.readAsDataURL(file);
  };

  const setBgMode = (mode: LensQrBgMode) => {
    if (mode === 'custom' && !customBgDataUrl) {
      bgFileInputRef.current?.click();
      return;
    }
    updateSettings({ bgMode: mode });
  };

  const updateSettings = (patch: Partial<LensQrLabelSettings>) => {
    setLabelSettings((prev) => {
      const next: LensQrLabelSettings = { ...prev, ...patch };
      saveLensQrLabelSettings(next);
      return next;
    });
  };

  useEffect(() => {
    setDimDrafts((prev) => ({
      ...prev,
      widthMm: String(labelWidthMm || 40),
      heightMm: String(labelHeightMm || 26),
    }));
  }, [labelWidthMm, labelHeightMm]);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(''), 4200);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const sheetIds = useMemo(() => getOrderedSheetIds(data), [data]);

  const items = useMemo<LensQrCatalogItem[]>(
    () => getLensQrCatalogItems({ sheets: data.sheets, sheetOrder: data.sheetOrder }),
    [data.sheets, data.sheetOrder]
  );

  useEffect(() => {
    if (sheetFilter !== 'all' && !sheetIds.includes(sheetFilter)) {
      setSheetFilter('all');
    }
  }, [sheetFilter, sheetIds]);

  const sheetCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      map.set(item.sheetId, (map.get(item.sheetId) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const itemsInActiveSheet = useMemo(
    () =>
      sheetFilter === 'all'
        ? items
        : items.filter((item) => item.sheetId === sheetFilter),
    [items, sheetFilter]
  );

  const statusCounts = useMemo(
    () => computeLensQrStatusCounts(itemsInActiveSheet, registry),
    [itemsInActiveSheet, registry]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    return itemsInActiveSheet.filter((item) => {
      if (statusFilter === 'selected') {
        if (!selectedIdSet.has(item.key)) return false;
      } else if (statusFilter !== 'all') {
        const info = getLensQrStatusInfo(item, registry);
        if (statusFilter === 'needs_qr' && info.status === 'generated') return false;
        if (statusFilter === 'pending' && info.status !== 'pending') return false;
        if (statusFilter === 'outdated' && info.status !== 'outdated') return false;
        if (statusFilter === 'generated' && info.status !== 'generated') return false;
      }
      if (tokens.length === 0) return true;
      const signed = getSignedLensPowers(item);
      const displaySheet = getLensDisplaySheetName(item.sheetId, item.sheetName);
      const hay = `${displaySheet} ${item.sheetName} ${item.sph} ${item.cyl} ${signed.sph} ${signed.cyl}`.toLocaleLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [itemsInActiveSheet, searchQuery, statusFilter, registry, selectedIdSet]);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_CARDS);
  }, [searchQuery, sheetFilter, statusFilter]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const updateQrConfig = (patch: Partial<QrLabelCustomConfig>) => {
    setLabelSettings((prev) => {
      const nextConfig = normalizeQrLabelConfig({ ...prev.qrConfig, ...patch });
      const next: LensQrLabelSettings = { ...prev, qrConfig: nextConfig };
      saveLensQrLabelSettings(next);
      return next;
    });
  };

  const parseLiveDim = (field: 'widthMm' | 'heightMm', fallback: number): number => {
    const raw = dimDrafts[field].trim();
    if (!raw || raw.endsWith('.')) return fallback;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    const { min, max } = QR_LABEL_DIM_LIMITS[field];
    return Math.round(Math.min(max, Math.max(min, num)) * 100) / 100;
  };

  const baseDims = useMemo(
    () => getLabelPresetDimensions(labelPreset, labelWidthMm, labelHeightMm),
    [labelPreset, labelWidthMm, labelHeightMm]
  );

  const effectiveDims = useMemo(
    () => ({
      widthMm: parseLiveDim('widthMm', baseDims.widthMm),
      heightMm: parseLiveDim('heightMm', baseDims.heightMm),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dimDrafts.widthMm, dimDrafts.heightMm, baseDims.widthMm, baseDims.heightMm]
  );

  const maxDrawableQrMm = useMemo(
    () =>
      getMaxDrawableLabelQrMm(
        effectiveDims.widthMm,
        effectiveDims.heightMm,
        qrConfig.borderInsetMm
      ),
    [effectiveDims.widthMm, effectiveDims.heightMm, qrConfig.borderInsetMm]
  );

  const applySizePreset = (preset: QrLabelSizePresetSpec) => {
    const isPortraitPreset = preset.id === 'portrait_40x60';
    const nextQrSizeMm = isPortraitPreset
      ? bgMode === 'none'
        ? preset.widthMm
        : 20
      : preset.qrSizeMm;
    const nextBorderInsetMm = isPortraitPreset ? 0 : preset.borderInsetMm;
    const nextConfig = normalizeQrLabelConfig({
      ...qrConfig,
      qrSizeMm: nextQrSizeMm,
      borderInsetMm: nextBorderInsetMm,
    });
    setDimDrafts((prev) => ({
      ...prev,
      widthMm: String(preset.widthMm),
      heightMm: String(preset.heightMm),
      qrSizeMm: String(nextQrSizeMm),
      borderInsetMm: String(nextBorderInsetMm),
    }));
    updateSettings({
      labelPreset: preset.presetKey,
      labelWidthMm: preset.widthMm,
      labelHeightMm: preset.heightMm,
      qrConfig: nextConfig,
    });
  };

  const resetLabelConfig = () => {
    const defaults = { ...DEFAULT_LENS_QR_LABEL_SETTINGS.qrConfig };
    setDimDrafts({
      widthMm: String(DEFAULT_LENS_QR_LABEL_SETTINGS.labelWidthMm),
      heightMm: String(DEFAULT_LENS_QR_LABEL_SETTINGS.labelHeightMm),
      qrSizeMm: String(defaults.qrSizeMm),
      borderInsetMm: String(defaults.borderInsetMm),
      textScalePct: String(defaults.textScalePct),
    });
    updateSettings({
      ...DEFAULT_LENS_QR_LABEL_SETTINGS,
      qrConfig: defaults,
    });
    setStatusMessage('تم إرجاع إعدادات ومقاسات الملصق إلى الافتراضي (40×60 مم)');
  };

  const toggleItem = (key: string) => {
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]
    );
  };

  const selectAllVisible = () => {
    setSelectedIds(filteredItems.map((item) => item.key));
  };

  const selectByQty = () => {
    const map: Record<string, number> = {};
    const ids: string[] = [];
    for (const item of filteredItems) {
      if (item.qty > 0) {
        ids.push(item.key);
        map[item.key] = Math.min(200, item.qty);
      }
    }
    setSelectedIds(ids);
    setCopiesById((prev) => ({ ...prev, ...map }));
  };

  const selectAllInventory = () => {
    setSelectedIds(itemsInActiveSheet.map((item) => item.key));
  };

  const selectAllNeedsQr = () => {
    const ids: string[] = [];
    const nextCopies: Record<string, number> = {};
    for (const item of itemsInActiveSheet) {
      const info = getLensQrStatusInfo(item, registry);
      if (info.status !== 'generated') {
        ids.push(item.key);
        const suggestedQty =
          info.status === 'outdated' && info.addedQty > 0 ? info.addedQty : item.qty;
        nextCopies[item.key] = Math.min(200, Math.max(1, suggestedQty));
      }
    }
    if (ids.length === 0) {
      setStatusMessage('كل العدسات في هذه الصفحة تم إنشاء كود QR محدّث لها بالفعل');
      return;
    }
    setSelectedIds(ids);
    setCopiesById((prev) => ({ ...prev, ...nextCopies }));
    setStatusFilter('needs_qr');
    setStatusMessage(`تم تحديد ${ids.length} مقاس يحتاج QR جديد أو محدّث`);
  };

  const markItemsAsGenerated = (exportedItems: readonly LensQrCatalogItem[]) => {
    if (exportedItems.length === 0) return;
    setRegistry((prev) => {
      const next = markLensQrItemsGenerated(prev, exportedItems);
      saveLensQrRegistry(next);
      return next;
    });
  };

  const handleResetRegistry = () => {
    setRegistry({});
    saveLensQrRegistry({});
    setConfirmResetRegistry(false);
    setStatusMessage('تم تصفير سجل QR؛ أصبحت جميع العدسات بانتظار إنشاء جديد');
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIdSet.has(item.key)),
    [items, selectedIdSet]
  );

  const focusedItem = useMemo(() => {
    if (focusedKey) {
      const found = items.find((item) => item.key === focusedKey);
      if (found) return found;
    }
    if (selectedItems.length > 0) return selectedItems[0];
    return filteredItems[0] || items[0] || null;
  }, [focusedKey, items, selectedItems, filteredItems]);

  const focusedLabelItem: PrintableLabelItem = useMemo(
    () =>
      focusedItem
        ? lensItemToPrintableLabel(focusedItem, 1, activeBgUrl)
        : activeBgUrl
        ? {
            ...SAMPLE_LENS_PREVIEW_ITEM,
            lensCard: SAMPLE_LENS_PREVIEW_ITEM.lensCard
              ? { ...SAMPLE_LENS_PREVIEW_ITEM.lensCard, backgroundImageUrl: activeBgUrl }
              : undefined,
          }
        : SAMPLE_LENS_PREVIEW_ITEM,
    [focusedItem, activeBgUrl]
  );

  const targetItemsForBatch = useMemo(() => {
    const raw = selectedItems.length > 0 ? selectedItems : focusedItem ? [focusedItem] : [];
    return sortLensQrItemsByCyl(raw, sheetIds);
  }, [selectedItems, focusedItem, sheetIds]);

  const expandedPreviewItems = useMemo(() => {
    if (targetItemsForBatch.length === 0) return [focusedLabelItem];
    return expandPrintableLabels(
      targetItemsForBatch.map((item) =>
        lensItemToPrintableLabel(item, copiesById[item.key] ?? 1, activeBgUrl)
      )
    );
  }, [targetItemsForBatch, copiesById, activeBgUrl, focusedLabelItem]);

  const a4StockItems = useMemo(
    () =>
      sortLensQrItemsByCyl(
        filteredItems.filter((item) => item.qty > 0),
        sheetIds
      ),
    [filteredItems, sheetIds]
  );

  const expandedAllStockItems = useMemo(() => {
    if (a4StockItems.length === 0) return expandedPreviewItems;
    return expandPrintableLabels(
      a4StockItems.map((item) =>
        lensItemToPrintableLabel(item, Math.min(200, Math.max(1, item.qty)), activeBgUrl)
      )
    );
  }, [a4StockItems, expandedPreviewItems, activeBgUrl]);

  const activeA4PreviewItems =
    a4Scope === 'all_stock' ? expandedAllStockItems : expandedPreviewItems;

  const a4GridMeta = useMemo(
    () =>
      computeA4GridLayout(
        activeA4PreviewItems.length,
        effectiveDims.widthMm,
        effectiveDims.heightMm,
        { maxDensity: true }
      ),
    [activeA4PreviewItems.length, effectiveDims.widthMm, effectiveDims.heightMm]
  );

  const handleDownloadPdf = async (
    overridePreset?: InvLabelPreset,
    overrideItems?: PrintableLabelItem[],
    exportedLensItems?: readonly LensQrCatalogItem[]
  ) => {
    const isAllStockA4 =
      overridePreset === 'a4_grid' && previewMode === 'a4' && a4Scope === 'all_stock';
    const sourceItems =
      overrideItems ??
      (isAllStockA4
        ? activeA4PreviewItems
        : targetItemsForBatch.map((item) =>
            lensItemToPrintableLabel(item, copiesById[item.key] ?? 1, activeBgUrl)
          ));
    if (sourceItems.length === 0) {
      setStatusMessage('اختر عدسة واحدة على الأقل');
      return;
    }
    if (activeBgUrl) {
      await preloadLabelImage(activeBgUrl);
    }
    const chosenPreset = overridePreset ?? labelPreset;
    const res = downloadBarcodeLabelsPdf({
      items: sourceItems,
      preset: chosenPreset,
      labelWidthMm: effectiveDims.widthMm,
      labelHeightMm: effectiveDims.heightMm,
      showPrice: true,
      footerStyle,
      themeId,
      qrSizeMm: qrConfig.qrSizeMm,
      borderInsetMm: qrConfig.borderInsetMm,
      textScalePct: qrConfig.textScalePct,
      headerTitle: LENS_PDF_HEADER,
      filenamePrefix: LENS_PDF_PREFIX,
      maxDensity: true,
    });
    const itemsToMark =
      exportedLensItems ?? (isAllStockA4 ? a4StockItems : targetItemsForBatch);
    markItemsAsGenerated(itemsToMark);
    setStatusMessage(
      `تم تحميل ${res.labelCount} ملصق في ${res.pageCount} صفحة PDF (${effectiveDims.widthMm}×${effectiveDims.heightMm} مم)`
    );
  };

  const handleOpenPrintPreview = async (overridePreset?: InvLabelPreset) => {
    if (targetItemsForBatch.length === 0) {
      setStatusMessage('اختر عدسة واحدة على الأقل');
      return;
    }
    if (activeBgUrl) {
      await preloadLabelImage(activeBgUrl);
    }
    const batch = targetItemsForBatch.map((item) =>
      lensItemToPrintableLabel(item, copiesById[item.key] ?? 1, activeBgUrl)
    );
    openBarcodeLabelsPrintWindow({
      items: batch,
      preset: overridePreset ?? labelPreset,
      labelWidthMm: effectiveDims.widthMm,
      labelHeightMm: effectiveDims.heightMm,
      showPrice: true,
      footerStyle,
      themeId,
      qrSizeMm: qrConfig.qrSizeMm,
      borderInsetMm: qrConfig.borderInsetMm,
      textScalePct: qrConfig.textScalePct,
      headerTitle: LENS_PDF_HEADER,
      filenamePrefix: LENS_PDF_PREFIX,
      maxDensity: true,
    });
    markItemsAsGenerated(targetItemsForBatch);
  };

  const totalSelectedCount = selectedItems.reduce(
    (sum, item) => sum + Math.max(1, Math.min(200, Math.trunc(copiesById[item.key] ?? 1))),
    0
  );

  return (
    <div className="space-y-4">
      {statusMessage && (
        <div
          role="status"
          className="rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] px-4 py-2.5 text-xs font-bold text-[#6f5213] dark:text-[#e8cf8b] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#c9a24b]" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Studio Controls Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              ملصقات QR
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              تصميم حراري فاخر بسيط · {effectiveDims.widthMm}×{effectiveDims.heightMm} مم · أقصى سعة A4:{' '}
              {a4GridMeta.perPage} ملصق/صفحة
              {(a4GridMeta.extraCount ?? 0) > 0
                ? ` (${a4GridMeta.cols}×${a4GridMeta.rows} + ${a4GridMeta.extraCount})`
                : ` (${a4GridMeta.cols}×${a4GridMeta.rows})`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-semibold tabular-nums">
              المحدد: {selectedItems.length} ({totalSelectedCount || 0} ملصق)
            </span>
          </div>
        </div>

        {/* Size Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label
              htmlFor="lens-qr-preset"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
            >
              قالب المقاس والطباعة
            </label>
            <select
              id="lens-qr-preset"
              value={labelPreset}
              onChange={(e) => {
                const nextPreset = e.target.value as InvLabelPreset;
                const dims =
                  nextPreset === 'thermal_40x26'
                    ? { labelWidthMm: 40, labelHeightMm: 26 }
                    : nextPreset === 'thermal_40x60'
                    ? { labelWidthMm: 40, labelHeightMm: 60 }
                    : nextPreset === 'thermal_50x30'
                    ? { labelWidthMm: 50, labelHeightMm: 30 }
                    : nextPreset === 'thermal_40x20'
                    ? { labelWidthMm: 40, labelHeightMm: 20 }
                    : nextPreset === 'a4_grid'
                    ? { labelWidthMm: effectiveDims.widthMm, labelHeightMm: effectiveDims.heightMm }
                    : {};
                updateSettings({ labelPreset: nextPreset, ...dims });
                if (nextPreset === 'a4_grid') setPreviewMode('a4');
              }}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-semibold"
            >
              <option value="thermal_40x60">Thermal 40 × 60 mm (4×6 سم — افتراضي)</option>
              <option value="a4_grid">
                صفحة A4 متعددة ({effectiveDims.widthMm}×{effectiveDims.heightMm} مم)
              </option>
              <option value="thermal_50x30">Thermal 50 × 30 mm</option>
              <option value="thermal_40x26">Thermal 40 × 26 mm</option>
              <option value="thermal_40x20">Thermal 40 × 20 mm</option>
              <option value="custom">مقاس مخصص (مم)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="lens-qr-width"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
            >
              العرض (مم)
            </label>
            <input
              id="lens-qr-width"
              type="number"
              min="20"
              max="200"
              value={labelWidthMm}
              onChange={(e) =>
                updateSettings({
                  labelWidthMm: Math.max(20, Math.min(200, Number(e.target.value) || 40)),
                })
              }
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="lens-qr-height"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1"
            >
              الارتفاع (مم)
            </label>
            <input
              id="lens-qr-height"
              type="number"
              min="12"
              max="150"
              value={labelHeightMm}
              onChange={(e) =>
                updateSettings({
                  labelHeightMm: Math.max(12, Math.min(150, Number(e.target.value) || 60)),
                })
              }
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono tabular-nums"
            />
          </div>
        </div>

        {/* Export & Print Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={targetItemsForBatch.length === 0}
            onClick={() =>
              handleDownloadPdf(
                labelPreset === 'thermal_40x26'
                  ? 'thermal_40x26'
                  : labelPreset === 'a4_grid'
                  ? 'custom'
                  : labelPreset
              )
            }
            className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>
              PDF حراري {effectiveDims.widthMm}×{effectiveDims.heightMm} مم (
              {expandedPreviewItems.length})
            </span>
          </button>

          <button
            type="button"
            disabled={targetItemsForBatch.length === 0}
            onClick={() => handleDownloadPdf('a4_grid')}
            className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 hover:border-slate-900 dark:hover:border-slate-400 whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>PDF صفحة A4 ({a4GridMeta.pageCount} ص)</span>
          </button>

          <button
            type="button"
            disabled={targetItemsForBatch.length === 0}
            onClick={() => handleOpenPrintPreview()}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 hover:border-slate-400 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>فتح معاينة الطباعة</span>
          </button>

          {labelWidthMm !== 40 || labelHeightMm !== 60 ? (
            <button
              type="button"
              onClick={resetLabelConfig}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:border-slate-400 whitespace-nowrap"
            >
              إرجاع 40×60 مم
            </button>
          ) : null}

          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            الترتيب في PDF: حسب CYL ثم SPH
          </span>
        </div>
      </div>

      {/* Custom Label Dimensions & Presets (single unified label style) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
              <Ruler className="w-4 h-4 text-[#c9a24b]" />
              <span>التحكم في مقاسات الملصق (بالمليمتر)</span>
            </h3>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {QR_LABEL_SIZE_PRESETS.map((preset) => {
                const expectedQr =
                  preset.id === 'portrait_40x60'
                    ? bgMode === 'none'
                      ? preset.widthMm
                      : 20
                    : preset.qrSizeMm;
                const expectedInset = preset.id === 'portrait_40x60' ? 0 : preset.borderInsetMm;
                const isMatch =
                  Math.abs(effectiveDims.widthMm - preset.widthMm) < 0.05 &&
                  Math.abs(effectiveDims.heightMm - preset.heightMm) < 0.05 &&
                  Math.abs(qrConfig.qrSizeMm - expectedQr) < 0.05 &&
                  Math.abs(qrConfig.borderInsetMm - expectedInset) < 0.05;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applySizePreset(preset)}
                    className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer transition-colors ${
                      isMatch
                        ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                    }`}
                  >
                    {preset.labelAr}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={resetLabelConfig}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
                title="إرجاع الافتراضي"
              >
                <RotateCcw className="w-3 h-3" />
                <span>افتراضي</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            {(
              [
                ['widthMm', 'عرض الملصق (مم)'],
                ['heightMm', 'ارتفاع الملصق (مم)'],
                ['qrSizeMm', 'حجم QR (مم)'],
                ['borderInsetMm', 'هامش الإطار (مم)'],
                ['textScalePct', 'حجم الخط (%)'],
              ] as const
            ).map(([field, label]) => {
              const limits = QR_LABEL_DIM_LIMITS[field];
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
                      if (!Number.isFinite(num)) return;
                      if (field === 'borderInsetMm' ? num < 0 : num <= 0) return;
                      if (
                        field === 'qrSizeMm' ||
                        field === 'borderInsetMm' ||
                        field === 'textScalePct'
                      ) {
                        updateQrConfig({ [field]: num });
                      }
                    }}
                    onBlur={() => {
                      const raw = dimDrafts[field].trim();
                      const num = Number(raw);
                      const invalid =
                        raw === '' ||
                        !Number.isFinite(num) ||
                        (field === 'borderInsetMm' ? num < 0 : num <= 0);
                      if (invalid) {
                        const fallbackVal =
                          field === 'widthMm'
                            ? effectiveDims.widthMm
                            : field === 'heightMm'
                            ? effectiveDims.heightMm
                            : qrConfig[field];
                        setDimDrafts((prev) => ({ ...prev, [field]: String(fallbackVal) }));
                        return;
                      }
                      const clamped = Math.min(limits.max, Math.max(limits.min, num));
                      const rounded =
                        field === 'textScalePct'
                          ? Math.round(clamped)
                          : Math.round(clamped * 100) / 100;
                      setDimDrafts((prev) => ({ ...prev, [field]: String(rounded) }));
                      if (field === 'widthMm' || field === 'heightMm') {
                        const nextW = field === 'widthMm' ? rounded : effectiveDims.widthMm;
                        const nextH = field === 'heightMm' ? rounded : effectiveDims.heightMm;
                        const nextPreset = resolvePresetAfterDimensionChange(
                          labelPreset,
                          nextW,
                          nextH
                        );
                        updateSettings({
                          labelPreset: nextPreset,
                          labelWidthMm: nextW,
                          labelHeightMm: nextH,
                        });
                      } else {
                        updateQrConfig({ [field]: rounded });
                      }
                    }}
                    className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fafc] dark:bg-[#0d1722] font-mono-num font-bold text-xs focus:outline-none focus:border-[#c9a24b]"
                  />
                  {field === 'qrSizeMm' && (
                    <div className="space-y-1 pt-0.5">
                      <input
                        type="range"
                        aria-label="شريط تكبير وتصغير QR"
                        min={6}
                        max={Math.max(6, Math.round(maxDrawableQrMm * 10) / 10)}
                        step={0.5}
                        dir="ltr"
                        value={Math.min(maxDrawableQrMm, Math.max(6, qrConfig.qrSizeMm))}
                        onChange={(e) => {
                          const next = Math.round(Number(e.target.value) * 100) / 100;
                          setDimDrafts((prev) => ({ ...prev, qrSizeMm: String(next) }));
                          updateQrConfig({ qrSizeMm: next });
                        }}
                        className="w-full accent-[#c9a24b] cursor-pointer h-1.5"
                      />
                      {qrConfig.qrSizeMm > maxDrawableQrMm && (
                        <span className="block text-[10px] text-amber-600 dark:text-amber-400 leading-tight">
                          يتناسب داخل الملصق حتى {maxDrawableQrMm} مم
                        </span>
                      )}
                    </div>
                  )}
                  {field === 'borderInsetMm' && (
                    <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                      0 = بدون هوامش
                    </span>
                  )}
                </label>
              );
            })}

            <div className="rounded-xl border border-[#c9a24b]/40 bg-[#fbf6ea] dark:bg-[#1a2936] px-3 py-2 flex flex-col justify-center">
              <span className="text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                السعة التلقائية A4
              </span>
              <span
                className="text-sm font-extrabold font-mono-num text-slate-900 dark:text-white"
                dir="ltr"
              >
                {(a4GridMeta.extraCount ?? 0) > 0
                  ? `${a4GridMeta.cols}×${a4GridMeta.rows}+${a4GridMeta.extraCount} = ${a4GridMeta.perPage}`
                  : `${a4GridMeta.cols}×${a4GridMeta.rows} = ${a4GridMeta.perPage}`}
              </span>
              <span
                className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num"
                dir="ltr"
              >
                {effectiveDims.widthMm}×{effectiveDims.heightMm} mm
              </span>
            </div>
          </div>

          {/* Background artwork controls for lens QR cards */}
          <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <ImageIcon className="w-4 h-4 text-[#c9a24b] shrink-0" />
              <div className="min-w-0">
                <span className="font-extrabold text-slate-900 dark:text-white">
                  خلفية ملصق QR للعدسات
                </span>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  تظهر في المعاينة والطباعة وملفات PDF
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleUploadCustomBg(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => setBgMode('bluenano')}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg border font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  bgMode === 'bluenano'
                    ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]'
                }`}
              >
                <img
                  src={DEFAULT_LENS_QR_BG_URL}
                  alt=""
                  className="w-4 h-5 rounded-[3px] object-cover border border-white/60 shrink-0"
                />
                <span>بلونانو (الافتراضي)</span>
              </button>

              <button
                type="button"
                onClick={() => setBgMode('none')}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg border font-bold cursor-pointer transition-colors ${
                  bgMode === 'none'
                    ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]'
                }`}
              >
                أبيض بدون خلفية
              </button>

              <button
                type="button"
                onClick={() => bgFileInputRef.current?.click()}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg border font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  bgMode === 'custom'
                    ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]'
                }`}
              >
                {customBgDataUrl ? (
                  <img
                    src={customBgDataUrl}
                    alt=""
                    className="w-4 h-5 rounded-[3px] object-cover border border-white/60 shrink-0"
                  />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{customBgDataUrl ? 'تغيير الصورة' : 'رفع خلفية أخرى'}</span>
              </button>

              {customBgDataUrl && (
                <button
                  type="button"
                  onClick={() => updateSettings({ bgMode: 'bluenano', customBgDataUrl: null })}
                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  title="حذف الصورة المخصصة والرجوع لبلونانو"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Live Actual-Proportion Preview Panel */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-[#c9a24b] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {previewMode === 'a4'
                  ? 'معاينة صفحة A4 قبل التحميل'
                  : 'المعاينة الفعلية للملصق قبل الطباعة'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {focusedLabelItem.brand || 'عدسات'} ·{' '}
                <span dir="ltr" className="font-mono">
                  {focusedLabelItem.badgeText || focusedLabelItem.barcode}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {previewMode === 'single' && (
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showDimensions}
                  onChange={(e) => setShowDimensions(e.target.checked)}
                />
                <span>إظهار المقاسات</span>
              </label>
            )}
            <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0d1722] p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setPreviewMode('single')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  previewMode === 'single'
                    ? 'bg-[#c9a24b] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                ملصق {effectiveDims.widthMm}×{effectiveDims.heightMm}
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('a4')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  previewMode === 'a4'
                    ? 'bg-[#c9a24b] text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                صفحة A4 كاملة
              </button>
            </div>
          </div>
        </div>

        {previewMode === 'a4' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-50 dark:bg-[#0d1722]">
                <button
                  type="button"
                  onClick={() => setA4Scope('selection')}
                  className={`px-3 py-1 font-bold cursor-pointer ${
                    a4Scope === 'selection'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  المحدد ({expandedPreviewItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setA4Scope('all_stock')}
                  className={`px-3 py-1 font-bold cursor-pointer ${
                    a4Scope === 'all_stock'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  كل المتاح حسب الكمية ({expandedAllStockItems.length})
                </button>
              </div>

              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                تأكد عند الطباعة من اختيار A4 بنسبة 100% Actual Size ومراجعة مسطرة الـ 50 مم.
              </span>
            </div>

            <QrLabelA4SheetPreview
              items={activeA4PreviewItems}
              widthMm={effectiveDims.widthMm}
              heightMm={effectiveDims.heightMm}
              footerStyle={footerStyle}
              themeId={themeId}
              qrSizeMm={qrConfig.qrSizeMm}
              borderInsetMm={qrConfig.borderInsetMm}
              textScalePct={qrConfig.textScalePct}
              lang="ar"
              headerTitle={LENS_PDF_HEADER}
              maxDensity
              onDownloadA4Pdf={() =>
                handleDownloadPdf(
                  'a4_grid',
                  activeA4PreviewItems,
                  a4Scope === 'all_stock' ? a4StockItems : targetItemsForBatch
                )
              }
            />
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0a131c] py-6 px-3 flex flex-col items-center justify-center gap-3 overflow-x-auto">
            <div
              className={`w-full ${
                effectiveDims.heightMm >= effectiveDims.widthMm ? 'max-w-[320px]' : 'max-w-[460px]'
              }`}
            >
              <QrLabelPreview
                item={focusedLabelItem}
                widthMm={effectiveDims.widthMm}
                heightMm={effectiveDims.heightMm}
                footerStyle={footerStyle}
                themeId={themeId}
                qrSizeMm={qrConfig.qrSizeMm}
                borderInsetMm={qrConfig.borderInsetMm}
                textScalePct={qrConfig.textScalePct}
                showPrice
                showDimensions={showDimensions}
                pxPerMm={24}
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center tabular-nums">
              يتم التصدير بصيغة PNG عالية الدقة (610 DPI) وبالمقاس الحقيقي بالمليمتر. يُنصح بالطباعة
              على 100% Actual Size.
            </p>
          </div>
        )}
      </div>

      {/* Lens Filter, Status Bar & Dynamic Pages Tabs */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالمقاس أو نوع العدسة..."
              className="w-full min-h-[38px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fafc] dark:bg-[#0d1722] text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={selectAllVisible}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] font-semibold cursor-pointer hover:border-[#c9a24b] whitespace-nowrap"
            >
              تحديد الظاهر
            </button>
            <button
              type="button"
              onClick={selectAllInventory}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] font-semibold cursor-pointer hover:border-[#c9a24b] whitespace-nowrap"
            >
              كل المخزون ({itemsInActiveSheet.length})
            </button>
            <button
              type="button"
              onClick={selectAllNeedsQr}
              className="min-h-[36px] px-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-bold cursor-pointer whitespace-nowrap"
            >
              بدون QR ({statusCounts.needsQr})
            </button>
            <button
              type="button"
              onClick={selectByQty}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] font-semibold cursor-pointer hover:border-slate-400 whitespace-nowrap"
            >
              حسب الكمية
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer whitespace-nowrap"
              >
                مسح ({selectedIds.length})
              </button>
            )}
            {statusCounts.generated > 0 &&
              (confirmResetRegistry ? (
                <span className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleResetRegistry}
                    className="min-h-[36px] px-2.5 rounded-xl bg-rose-600 text-white font-bold cursor-pointer whitespace-nowrap"
                  >
                    تأكيد التصفير
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetRegistry(false)}
                    className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer whitespace-nowrap"
                  >
                    إلغاء
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetRegistry(true)}
                  className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="تصفير سجل الأكواد المُنشأة"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>تصفير السجل</span>
                </button>
              ))}
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
          {(
            [
              ['all', `الكل (${statusCounts.total})`],
              ['needs_qr', `يحتاج QR (${statusCounts.needsQr})`],
              ['pending', `بدون QR (${statusCounts.pending})`],
              ['outdated', `محدّث (${statusCounts.outdated})`],
              ['generated', `تم إنشاؤه (${statusCounts.generated})`],
              ['selected', `المحدد (${selectedIds.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[32px] px-3 rounded-lg border font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                statusFilter === key
                  ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Dynamic Pages / Sheets Tab Bar */}
        <div
          role="tablist"
          aria-label="تصفية حسب الصفحة"
          className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs"
        >
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 me-1">
            الصفحة:
          </span>
          <button
            type="button"
            role="tab"
            aria-selected={sheetFilter === 'all'}
            onClick={() => setSheetFilter('all')}
            className={`min-h-[30px] px-3 rounded-lg border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              sheetFilter === 'all'
                ? 'bg-slate-900 dark:bg-[#e8cf8b] border-slate-900 dark:border-[#c9a24b] text-white dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
            }`}
          >
            كل الصفحات ({items.length})
          </button>
          {sheetIds.map((sId) => {
            const rawName = data.sheets[sId]?.name?.trim() || getLensDisplaySheetName(sId, sId);
            const count = sheetCounts.get(sId) ?? 0;
            const active = sheetFilter === sId;
            return (
              <button
                key={sId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSheetFilter(sId)}
                className={`min-h-[30px] px-3 rounded-lg border font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 dark:bg-[#e8cf8b] border-slate-900 dark:border-[#c9a24b] text-white dark:text-slate-900'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                }`}
              >
                {rawName} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Individual Dynamic Lens Labels Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-8 text-center text-xs text-slate-500">
          {statusFilter === 'needs_qr' && itemsInActiveSheet.length > 0 && !searchQuery.trim()
            ? 'كل العدسات في هذه الصفحة تم إنشاء كود QR محدّث لها بالفعل.'
            : statusFilter === 'selected'
            ? 'لم تقم بتحديد أي عدسات بعد.'
            : 'لا توجد عدسات متوفرة مطابقة للبحث أو التصفية الحالية.'}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleItems.map((item) => {
              const checked = selectedIdSet.has(item.key);
              const isFocused = focusedItem?.key === item.key;
              const copies = copiesById[item.key] ?? 1;
              const itemData = lensItemToPrintableLabel(item, copies, activeBgUrl);
              const displaySheet = getLensDisplaySheetName(item.sheetId, item.sheetName);
              const badge = formatLensBadgeText(item);
              const statusInfo = getLensQrStatusInfo(item, registry);
              return (
                <div
                  key={item.key}
                  className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
                    checked || isFocused
                      ? 'border-slate-900 dark:border-slate-300 bg-slate-50/70 dark:bg-[#1a2936]'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2 cursor-pointer min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(item.key)}
                        className="mt-1"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            {displaySheet}
                          </p>
                          {statusInfo.status === 'pending' && (
                            <span className="px-1.5 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-[10px] font-bold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                              بدون QR
                            </span>
                          )}
                          {statusInfo.status === 'outdated' && (
                            <span className="px-1.5 py-0.5 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-[10px] font-bold text-sky-700 dark:text-sky-300 whitespace-nowrap tabular-nums">
                              {statusInfo.addedQty > 0
                                ? `محدّث (+${statusInfo.addedQty})`
                                : 'محدّث'}
                            </span>
                          )}
                          {statusInfo.status === 'generated' && (
                            <span className="px-1.5 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                              تم إنشاؤه
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                          <span dir="ltr">{badge}</span> · الكمية {item.qty}
                        </p>
                      </div>
                    </label>

                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-slate-500">النسخ</span>
                      <input
                        type="number"
                        min="1"
                        max="200"
                        aria-label={`عدد نسخ ${displaySheet} ${badge}`}
                        value={copies}
                        onChange={(e) => {
                          const val = Math.max(
                            1,
                            Math.min(200, Math.trunc(Number(e.target.value) || 1))
                          );
                          setCopiesById((prev) => ({ ...prev, [item.key]: val }));
                        }}
                        className="w-14 min-h-[30px] px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs text-center tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Exact miniature preview of THIS lens's unique label */}
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedKey(item.key);
                      setPreviewMode('single');
                    }}
                    className="w-full block rounded-xl bg-slate-100/80 dark:bg-[#0a131c] p-2 cursor-pointer hover:ring-1 hover:ring-slate-400 transition-shadow"
                    title="تكبير المعاينة"
                  >
                    <div className="mx-auto max-w-[260px]">
                      <QrLabelPreview
                        item={itemData}
                        widthMm={effectiveDims.widthMm}
                        heightMm={effectiveDims.heightMm}
                        footerStyle={footerStyle}
                        themeId={themeId}
                        qrSizeMm={qrConfig.qrSizeMm}
                        borderInsetMm={qrConfig.borderInsetMm}
                        textScalePct={qrConfig.textScalePct}
                        showPrice
                        pxPerMm={14}
                      />
                    </div>
                  </button>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedKey(item.key);
                        setPreviewMode('single');
                      }}
                      className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer hover:border-slate-400 whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadPdf(
                          labelPreset === 'a4_grid' ? 'a4_grid' : labelPreset,
                          [itemData],
                          [item]
                        )
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>تحميل PDF</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredItems.length > visibleCount && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + LOAD_MORE_STEP)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer hover:border-[#c9a24b]"
              >
                عرض المزيد ({filteredItems.length - visibleCount} متبقي)
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(filteredItems.length)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-slate-400"
              >
                عرض الكل ({filteredItems.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
