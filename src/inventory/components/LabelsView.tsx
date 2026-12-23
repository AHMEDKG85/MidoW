import React, { useEffect, useMemo, useState } from 'react';
import { Download, Eye, FileText, Palette, Printer, RotateCcw, Ruler, Search } from 'lucide-react';
import {
  computeA4GridLayout,
  DEFAULT_QR_LABEL_CONFIG,
  downloadBarcodeLabelsPdf,
  expandPrintableLabels,
  getLabelPresetDimensions,
  getMaxDrawableLabelQrMm,
  getQrLabelTheme,
  LabelFooterStyle,
  loadQrLabelConfig,
  loadQrLabelThemeId,
  normalizeQrLabelConfig,
  openBarcodeLabelsPrintWindow,
  PrintableLabelItem,
  QR_LABEL_SIZE_PRESETS,
  QR_LABEL_THEME_LIST,
  QrLabelCustomConfig,
  QrLabelSizePresetSpec,
  QrLabelThemeId,
  saveQrLabelConfig,
  saveQrLabelThemeId,
  variantsToPrintableLabels,
} from '../lib/labelPdf';
import { normalizeSearchText } from '../lib/search';
import { resolvePresetAfterDimensionChange } from '../lib/settings';
import { InvLabelPreset, InvLanguage, InvSettings, InvVariant } from '../types';
import { QrLabelA4SheetPreview, QrLabelPreview } from './QrLabelPreview';

const QR_LABEL_DIM_LIMITS = {
  widthMm: { min: 20, max: 200 },
  heightMm: { min: 12, max: 150 },
  qrSizeMm: { min: 6, max: 120 },
  borderInsetMm: { min: 0, max: 8 },
  textScalePct: { min: 70, max: 140 },
} as const;

type QrDimField = keyof typeof QR_LABEL_DIM_LIMITS;

interface LabelsViewProps {
  lang: InvLanguage;
  variants: InvVariant[];
  settings: InvSettings;
  onUpdateSettings: (patch: Partial<InvSettings>) => Promise<void>;
  onToast: (msg: string) => void;
}

const SAMPLE_PREVIEW_ITEM: PrintableLabelItem = {
  variantId: 'sample_mido_black',
  modelName: 'MIDO BLACK',
  brand: 'MIDO',
  colorName: 'BLACK',
  barcode: 'MO00000120',
  sku: 'MD-120',
  price: 1200,
  copies: 1,
};

export const LabelsView: React.FC<LabelsViewProps> = ({
  lang,
  variants,
  settings,
  onUpdateSettings,
  onToast,
}) => {
  const isEn = lang === 'en';
  const activeVariants = useMemo(
    () => variants.filter((v) => v.status === 'active'),
    [variants]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copiesById, setCopiesById] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [footerStyle, setFooterStyle] = useState<LabelFooterStyle>('wordmark');
  const [themeId, setThemeId] = useState<QrLabelThemeId>(() => loadQrLabelThemeId());
  const [qrConfig, setQrConfig] = useState<QrLabelCustomConfig>(() => loadQrLabelConfig());
  const [dimDrafts, setDimDrafts] = useState<Record<QrDimField, string>>(() => {
    const initialCfg = loadQrLabelConfig();
    return {
      widthMm: String(settings.labelWidthMm || 40),
      heightMm: String(settings.labelHeightMm || 26),
      qrSizeMm: String(initialCfg.qrSizeMm),
      borderInsetMm: String(initialCfg.borderInsetMm),
      textScalePct: String(initialCfg.textScalePct),
    };
  });
  const [previewMode, setPreviewMode] = useState<'single' | 'a4'>('single');
  const [a4Scope, setA4Scope] = useState<'selection' | 'all_stock'>('selection');
  const [showDimensions, setShowDimensions] = useState(true);
  const [focusedVariantId, setFocusedVariantId] = useState<string | null>(null);

  useEffect(() => {
    setDimDrafts((prev) => ({
      ...prev,
      widthMm: String(settings.labelWidthMm || 40),
      heightMm: String(settings.labelHeightMm || 26),
    }));
  }, [settings.labelWidthMm, settings.labelHeightMm]);

  const activeTheme = useMemo(() => getQrLabelTheme(themeId), [themeId]);

  const handleSelectTheme = (nextThemeId: QrLabelThemeId) => {
    setThemeId(nextThemeId);
    saveQrLabelThemeId(nextThemeId);
  };

  const updateQrConfig = (patch: Partial<QrLabelCustomConfig>) => {
    setQrConfig((prev) => {
      const next = normalizeQrLabelConfig({ ...prev, ...patch });
      saveQrLabelConfig(next);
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
    () =>
      getLabelPresetDimensions(
        settings.labelPreset,
        settings.labelWidthMm,
        settings.labelHeightMm
      ),
    [settings.labelPreset, settings.labelWidthMm, settings.labelHeightMm]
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
    () => getMaxDrawableLabelQrMm(effectiveDims.widthMm, effectiveDims.heightMm, qrConfig.borderInsetMm),
    [effectiveDims.widthMm, effectiveDims.heightMm, qrConfig.borderInsetMm]
  );

  const applySizePreset = (preset: QrLabelSizePresetSpec) => {
    updateQrConfig({
      qrSizeMm: preset.qrSizeMm,
      borderInsetMm: preset.borderInsetMm,
    });
    setDimDrafts((prev) => ({
      ...prev,
      widthMm: String(preset.widthMm),
      heightMm: String(preset.heightMm),
      qrSizeMm: String(preset.qrSizeMm),
      borderInsetMm: String(preset.borderInsetMm),
    }));
    void onUpdateSettings({
      labelPreset: preset.presetKey,
      labelWidthMm: preset.widthMm,
      labelHeightMm: preset.heightMm,
    });
  };

  const resetLabelConfig = () => {
    const defaults = { ...DEFAULT_QR_LABEL_CONFIG };
    setQrConfig(defaults);
    saveQrLabelConfig(defaults);
    setThemeId('minimal_black');
    saveQrLabelThemeId('minimal_black');
    setFooterStyle('wordmark');
    setDimDrafts({
      widthMm: '40',
      heightMm: '26',
      qrSizeMm: String(defaults.qrSizeMm),
      borderInsetMm: String(defaults.borderInsetMm),
      textScalePct: String(defaults.textScalePct),
    });
    void onUpdateSettings({
      labelPreset: 'thermal_40x26',
      labelWidthMm: 40,
      labelHeightMm: 26,
    });
    onToast(
      isEn
        ? 'Reset label settings to 40×26 mm defaults'
        : 'تم إرجاع إعدادات ومقاسات الملصق إلى الافتراضي (40×26 مم)'
    );
  };

  const filteredVariants = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    if (!q) return activeVariants;
    const tokens = q.split(' ').filter(Boolean);
    return activeVariants.filter((v) => {
      const hay = normalizeSearchText(
        [v.brand, v.modelName, v.colorName, v.sku, v.barcode].join(' ')
      );
      return tokens.every((t) => hay.includes(t));
    });
  }, [activeVariants, searchQuery]);

  const toggleVariant = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllAvailable = () => {
    setSelectedIds(filteredVariants.map((v) => v.id));
  };

  const selectByQty = () => {
    const map: Record<string, number> = {};
    const ids: string[] = [];
    for (const v of activeVariants) {
      if (v.qty > 0) {
        ids.push(v.id);
        map[v.id] = Math.min(200, v.qty);
      }
    }
    setSelectedIds(ids);
    setCopiesById(map);
  };

  const selectedVariants = useMemo(
    () => activeVariants.filter((v) => selectedIds.includes(v.id)),
    [activeVariants, selectedIds]
  );

  const focusedVariant = useMemo(() => {
    if (focusedVariantId) {
      const found = activeVariants.find((v) => v.id === focusedVariantId);
      if (found) return found;
    }
    if (selectedVariants.length > 0) return selectedVariants[0];
    return activeVariants[0] || null;
  }, [focusedVariantId, activeVariants, selectedVariants]);

  const focusedLabelItem: PrintableLabelItem = useMemo(
    () =>
      focusedVariant
        ? variantsToPrintableLabels([focusedVariant])[0]
        : SAMPLE_PREVIEW_ITEM,
    [focusedVariant]
  );

  const targetVariantsForBatch = useMemo(
    () => (selectedVariants.length > 0 ? selectedVariants : focusedVariant ? [focusedVariant] : []),
    [selectedVariants, focusedVariant]
  );

  const expandedPreviewItems = useMemo(() => {
    if (targetVariantsForBatch.length === 0) return [SAMPLE_PREVIEW_ITEM];
    return expandPrintableLabels(variantsToPrintableLabels(targetVariantsForBatch, copiesById));
  }, [targetVariantsForBatch, copiesById]);

  const expandedAllStockItems = useMemo(() => {
    const inStock = activeVariants.filter((v) => v.qty > 0);
    if (inStock.length === 0) return expandedPreviewItems;
    const qtyMap: Record<string, number> = {};
    for (const v of inStock) {
      qtyMap[v.id] = Math.min(200, Math.max(1, v.qty));
    }
    return expandPrintableLabels(variantsToPrintableLabels(inStock, qtyMap));
  }, [activeVariants, expandedPreviewItems]);

  const activeA4PreviewItems =
    a4Scope === 'all_stock' ? expandedAllStockItems : expandedPreviewItems;

  const a4GridMeta = useMemo(
    () => computeA4GridLayout(activeA4PreviewItems.length, effectiveDims.widthMm, effectiveDims.heightMm),
    [activeA4PreviewItems.length, effectiveDims.widthMm, effectiveDims.heightMm]
  );

  const handleDownloadPdf = (overridePreset?: InvLabelPreset, overrideItems?: PrintableLabelItem[]) => {
    const sourceItems =
      overrideItems ??
      (overridePreset === 'a4_grid' && previewMode === 'a4' && a4Scope === 'all_stock'
        ? activeA4PreviewItems
        : variantsToPrintableLabels(targetVariantsForBatch, copiesById));
    if (sourceItems.length === 0) {
      onToast(isEn ? 'Select at least one product' : 'اختر منتجاً واحداً على الأقل');
      return;
    }
    const chosenPreset = overridePreset ?? settings.labelPreset;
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
    });
    onToast(
      isEn
        ? `Downloaded ${res.labelCount} label(s) across ${res.pageCount} page(s)`
        : `تم تحميل ${res.labelCount} ملصق في ${res.pageCount} صفحة PDF (${effectiveDims.widthMm}×${effectiveDims.heightMm} مم)`
    );
  };

  const handleOpenPrintPreview = (overridePreset?: InvLabelPreset) => {
    if (targetVariantsForBatch.length === 0) {
      onToast(isEn ? 'Select at least one product' : 'اختر منتجاً واحداً على الأقل');
      return;
    }
    const items = variantsToPrintableLabels(targetVariantsForBatch, copiesById);
    openBarcodeLabelsPrintWindow({
      items,
      preset: overridePreset ?? settings.labelPreset,
      labelWidthMm: effectiveDims.widthMm,
      labelHeightMm: effectiveDims.heightMm,
      showPrice: true,
      footerStyle,
      themeId,
      qrSizeMm: qrConfig.qrSizeMm,
      borderInsetMm: qrConfig.borderInsetMm,
      textScalePct: qrConfig.textScalePct,
    });
  };

  const totalSelectedCount = selectedVariants.reduce(
    (sum, v) => sum + Math.max(1, Math.min(200, Math.trunc(copiesById[v.id] ?? 1))),
    0
  );

  return (
    <div className="space-y-4">
      {/* Studio Controls Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isEn ? 'MIDO OPTICS QR Labels' : 'ملصقات QR لمنتجات MIDO OPTICS'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {isEn
                ? `Thermal Minimal Luxury · ${effectiveDims.widthMm}×${effectiveDims.heightMm} mm · ${a4GridMeta.cols}×${a4GridMeta.rows} = ${a4GridMeta.perPage}/A4`
                : `تصميم حراري فاخر بسيط · ${effectiveDims.widthMm}×${effectiveDims.heightMm} مم · سعة A4: ${a4GridMeta.cols}×${a4GridMeta.rows} (${a4GridMeta.perPage} ملصق/صفحة)`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-semibold tabular-nums">
              {isEn
                ? `Selected: ${selectedVariants.length} (${totalSelectedCount || 0} pcs)`
                : `المحدد: ${selectedVariants.length} (${totalSelectedCount || 0} ملصق)`}
            </span>
          </div>
        </div>

        {/* Size & Style Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              {isEn ? 'Label Preset' : 'قالب المقاس والطباعة'}
            </label>
            <select
              value={settings.labelPreset}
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
                void onUpdateSettings({ labelPreset: nextPreset, ...dims });
                if (nextPreset === 'a4_grid') setPreviewMode('a4');
              }}
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-semibold"
            >
              <option value="thermal_40x26">Thermal 40 × 26 mm (MIDO Luxury QR)</option>
              <option value="a4_grid">
                {isEn
                  ? `A4 Sheet Grid (${effectiveDims.widthMm}×${effectiveDims.heightMm} mm)`
                  : `صفحة A4 متعددة (${effectiveDims.widthMm}×${effectiveDims.heightMm} مم)`}
              </option>
              <option value="thermal_50x30">Thermal 50 × 30 mm</option>
              <option value="thermal_40x20">Thermal 40 × 20 mm</option>
              <option value="thermal_40x60">Thermal 40 × 60 mm (4×6 سم)</option>
              <option value="custom">{isEn ? 'Custom Size (mm)' : 'مقاس مخصص (مم)'}</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              {isEn ? 'Width (mm)' : 'العرض (مم)'}
            </label>
            <input
              type="number"
              min="20"
              max="200"
              value={settings.labelWidthMm}
              onChange={(e) =>
                void onUpdateSettings({
                  labelWidthMm: Math.max(20, Math.min(200, Number(e.target.value) || 40)),
                })
              }
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              {isEn ? 'Height (mm)' : 'الارتفاع (مم)'}
            </label>
            <input
              type="number"
              min="12"
              max="150"
              value={settings.labelHeightMm}
              onChange={(e) =>
                void onUpdateSettings({
                  labelHeightMm: Math.max(12, Math.min(150, Number(e.target.value) || 26)),
                })
              }
              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              {isEn ? 'Bottom Identity' : 'الهوية أسفل الملصق'}
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0d1722] min-h-[40px]">
              <button
                type="button"
                onClick={() => setFooterStyle('wordmark')}
                className={`rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  footerStyle === 'wordmark'
                    ? 'bg-white dark:bg-[#15232f] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                MIDO OPTICS
              </button>
              <button
                type="button"
                onClick={() => setFooterStyle('monogram')}
                className={`rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  footerStyle === 'monogram'
                    ? 'bg-white dark:bg-[#15232f] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isEn ? 'MO Logo' : 'شعار MO'}
              </button>
            </div>
          </div>
        </div>

        {/* Export & Print Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={targetVariantsForBatch.length === 0}
            onClick={() => handleDownloadPdf('thermal_40x26' === settings.labelPreset ? 'thermal_40x26' : settings.labelPreset === 'a4_grid' ? 'custom' : settings.labelPreset)}
            className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>
              {isEn
                ? `Thermal PDF ${effectiveDims.widthMm}×${effectiveDims.heightMm} (${expandedPreviewItems.length})`
                : `PDF حراري ${effectiveDims.widthMm}×${effectiveDims.heightMm} مم (${expandedPreviewItems.length})`}
            </span>
          </button>

          <button
            type="button"
            disabled={targetVariantsForBatch.length === 0}
            onClick={() => handleDownloadPdf('a4_grid')}
            className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 hover:border-slate-900 dark:hover:border-slate-400 whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>
              {isEn
                ? `A4 Grid PDF (${a4GridMeta.pageCount}p)`
                : `PDF صفحة A4 (${a4GridMeta.pageCount} ص)`}
            </span>
          </button>

          <button
            type="button"
            disabled={targetVariantsForBatch.length === 0}
            onClick={() => handleOpenPrintPreview()}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 hover:border-slate-400 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>{isEn ? 'Print Preview' : 'فتح معاينة الطباعة'}</span>
          </button>

          {settings.labelWidthMm !== 40 || settings.labelHeightMm !== 26 ? (
            <button
              type="button"
              onClick={() =>
                void onUpdateSettings({
                  labelPreset: 'thermal_40x26',
                  labelWidthMm: 40,
                  labelHeightMm: 26,
                })
              }
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:border-slate-400 whitespace-nowrap"
            >
              {isEn ? 'Reset 40×26 mm' : 'إرجاع 40×26 مم'}
            </button>
          ) : null}
        </div>
      </div>

      {/* Design Style Picker (same 5 luxury styles as Eyewear Tags) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <Palette className="w-4 h-4 text-[#c9a24b]" />
            <span>{isEn ? 'Choose QR Label Style' : 'اختر شكل وتصميم الملصق'}</span>
          </h3>
          <span className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
            {isEn ? `Selected: ${activeTheme.nameEn}` : `التصميم المختار: ${activeTheme.nameAr}`}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {QR_LABEL_THEME_LIST.map((t) => {
            const selected = themeId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTheme(t.id)}
                className={`rounded-xl border p-2.5 text-start transition-all cursor-pointer flex flex-col gap-2 ${
                  selected
                    ? 'border-[#c9a24b] ring-2 ring-[#c9a24b]/35 bg-[#fbf6ea] dark:bg-[#1a2936]'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0d1722] hover:border-[#c9a24b]/60'
                }`}
              >
                <div
                  className="flex items-center justify-center bg-white/80 dark:bg-slate-900/50 rounded-lg p-1.5 border border-slate-100 dark:border-slate-800"
                  dir="ltr"
                >
                  <div className="w-full max-w-[140px]">
                    <QrLabelPreview
                      item={focusedLabelItem}
                      widthMm={effectiveDims.widthMm}
                      heightMm={effectiveDims.heightMm}
                      footerStyle={footerStyle}
                      themeId={t.id}
                      qrSizeMm={qrConfig.qrSizeMm}
                      borderInsetMm={qrConfig.borderInsetMm}
                      textScalePct={qrConfig.textScalePct}
                      showPrice
                      pxPerMm={12}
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

        {/* 2. Custom Label Dimensions & Presets (matching Eyewear Tags Studio) */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
              <Ruler className="w-4 h-4 text-[#c9a24b]" />
              <span>
                {isEn
                  ? 'Customize Label Dimensions (mm)'
                  : 'التحكم في مقاسات الملصق (بالمليمتر)'}
              </span>
            </h3>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {QR_LABEL_SIZE_PRESETS.map((preset) => {
                const isMatch =
                  Math.abs(effectiveDims.widthMm - preset.widthMm) < 0.05 &&
                  Math.abs(effectiveDims.heightMm - preset.heightMm) < 0.05 &&
                  Math.abs(qrConfig.qrSizeMm - preset.qrSizeMm) < 0.05 &&
                  Math.abs(qrConfig.borderInsetMm - preset.borderInsetMm) < 0.05;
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
                    {isEn ? preset.labelEn : preset.labelAr}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={resetLabelConfig}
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
                ['widthMm', isEn ? 'Width (mm)' : 'عرض الملصق (مم)'],
                ['heightMm', isEn ? 'Height (mm)' : 'ارتفاع الملصق (مم)'],
                ['qrSizeMm', isEn ? 'QR Size (mm)' : 'حجم QR (مم)'],
                ['borderInsetMm', isEn ? 'Border Inset (mm)' : 'هامش الإطار (مم)'],
                ['textScalePct', isEn ? 'Text Scale (%)' : 'حجم الخط (%)'],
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
                      if (field === 'qrSizeMm' || field === 'borderInsetMm' || field === 'textScalePct') {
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
                          settings.labelPreset,
                          nextW,
                          nextH
                        );
                        void onUpdateSettings({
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
                  {field === 'qrSizeMm' && qrConfig.qrSizeMm > maxDrawableQrMm && (
                    <span className="block text-[10px] text-amber-600 dark:text-amber-400 leading-tight">
                      {isEn
                        ? `Fits up to ${maxDrawableQrMm} mm inside label`
                        : `يتناسب داخل الملصق حتى ${maxDrawableQrMm} مم`}
                    </span>
                  )}
                </label>
              );
            })}

            <div className="rounded-xl border border-[#c9a24b]/40 bg-[#fbf6ea] dark:bg-[#1a2936] px-3 py-2 flex flex-col justify-center">
              <span className="text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                {isEn ? 'A4 Auto-Fit' : 'السعة التلقائية A4'}
              </span>
              <span
                className="text-sm font-extrabold font-mono-num text-slate-900 dark:text-white"
                dir="ltr"
              >
                {a4GridMeta.cols}×{a4GridMeta.rows} = {a4GridMeta.perPage}
              </span>
              <span
                className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num"
                dir="ltr"
              >
                {effectiveDims.widthMm}×{effectiveDims.heightMm} mm
              </span>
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
                  ? isEn
                    ? 'A4 Sheet Preview (Before Download)'
                    : 'معاينة صفحة A4 قبل التحميل'
                  : isEn
                  ? 'Live Label Preview'
                  : 'المعاينة الفعلية للملصق قبل الطباعة'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {isEn ? activeTheme.nameEn : activeTheme.nameAr} · {focusedLabelItem.brand || 'MIDO'} ·{' '}
                {focusedLabelItem.colorName} · {(focusedLabelItem.price ?? 0).toLocaleString('en-US')} EGP ·{' '}
                {focusedLabelItem.barcode || focusedLabelItem.sku}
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
                <span>{isEn ? 'Show mm guides' : 'إظهار المقاسات'}</span>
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
                {isEn ? `${effectiveDims.widthMm}×${effectiveDims.heightMm} Label` : `ملصق ${effectiveDims.widthMm}×${effectiveDims.heightMm}`}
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
                {isEn ? 'A4 Sheet' : 'صفحة A4 كاملة'}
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
                  {isEn
                    ? `Selected (${expandedPreviewItems.length})`
                    : `المحدد (${expandedPreviewItems.length})`}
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
                  {isEn
                    ? `All In-Stock × Qty (${expandedAllStockItems.length})`
                    : `كل المتاح حسب الكمية (${expandedAllStockItems.length})`}
                </button>
              </div>

              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Tip: Print A4 at 100% Actual Size and verify the 50 mm bar with a ruler.'
                  : 'تأكد عند الطباعة من اختيار A4 بنسبة 100% Actual Size ومراجعة مسطرة الـ 50 مم.'}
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
              lang={lang}
              onDownloadA4Pdf={() => handleDownloadPdf('a4_grid', activeA4PreviewItems)}
            />
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0a131c] py-6 px-3 flex flex-col items-center justify-center gap-3 overflow-x-auto">
            <div className="w-full max-w-[460px]">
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
              {isEn
                ? 'Actual PDF export renders lossless PNG (~610 DPI) at 100% real millimeter scale. Print without “Fit to Page”.'
                : 'يتم التصدير بصيغة PNG عالية الدقة (610 DPI) وبالمقاس الحقيقي بالمليمتر. يُنصح بالطباعة على 100% Actual Size.'}
            </p>
          </div>
        )}
      </div>

      {/* Product Filter & Batch Selection Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isEn ? 'Search brand, color, SKU, or QR code...' : 'ابحث بالماركة أو اللون أو SKU أو كود QR...'}
            className="w-full min-h-[40px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectAllAvailable}
            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold cursor-pointer hover:border-slate-400 whitespace-nowrap"
          >
            {isEn ? 'Select Visible (1)' : 'تحديد المعروض (نسخة)'}
          </button>
          <button
            type="button"
            onClick={selectByQty}
            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold cursor-pointer hover:border-slate-400 whitespace-nowrap"
          >
            {isEn ? 'Match Stock Qty' : 'تحديد حسب الكمية'}
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {isEn ? 'Clear' : 'مسح'}
          </button>
        </div>
      </div>

      {/* Individual Dynamic Product Labels Grid */}
      {filteredVariants.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-8 text-center text-xs text-slate-500">
          {isEn ? 'No matching products found.' : 'لا توجد منتجات مطابقة للبحث.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredVariants.map((v) => {
            const checked = selectedIds.includes(v.id);
            const isFocused = focusedVariant?.id === v.id;
            const copies = copiesById[v.id] ?? 1;
            const itemData = variantsToPrintableLabels([v], { [v.id]: copies })[0];
            return (
              <div
                key={v.id}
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
                      onChange={() => toggleVariant(v.id)}
                      className="mt-1"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {v.brand || v.modelName} · {v.colorName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                        {v.sku || v.barcode} · {v.price.toLocaleString('en-US')} EGP · Qty {v.qty}
                      </p>
                    </div>
                  </label>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] text-slate-500">
                      {isEn ? 'Qty' : 'النسخ'}
                    </span>
                    <input
                      type="number"
                      min="1"
                      max="200"
                      value={copies}
                      onChange={(e) => {
                        const val = Math.max(
                          1,
                          Math.min(200, Math.trunc(Number(e.target.value) || 1))
                        );
                        setCopiesById((prev) => ({ ...prev, [v.id]: val }));
                      }}
                      className="w-14 min-h-[30px] px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs text-center tabular-nums"
                    />
                  </div>
                </div>

                {/* Exact miniature preview of THIS product's unique label */}
                <button
                  type="button"
                  onClick={() => {
                    setFocusedVariantId(v.id);
                    setPreviewMode('single');
                  }}
                  className="w-full block rounded-xl bg-slate-100/80 dark:bg-[#0a131c] p-2 cursor-pointer hover:ring-1 hover:ring-slate-400 transition-shadow"
                  title={isEn ? 'Preview large' : 'تكبير المعاينة'}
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
                      setFocusedVariantId(v.id);
                      setPreviewMode('single');
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer hover:border-slate-400 whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Preview' : 'معاينة'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadBarcodeLabelsPdf({
                        items: [itemData],
                        preset: settings.labelPreset === 'a4_grid' ? 'a4_grid' : settings.labelPreset,
                        labelWidthMm: effectiveDims.widthMm,
                        labelHeightMm: effectiveDims.heightMm,
                        showPrice: true,
                        footerStyle,
                        themeId,
                        qrSizeMm: qrConfig.qrSizeMm,
                        borderInsetMm: qrConfig.borderInsetMm,
                        textScalePct: qrConfig.textScalePct,
                      })
                    }
                    className="min-h-[34px] px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isEn ? 'PDF' : 'تحميل PDF'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
