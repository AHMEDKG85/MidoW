import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from 'lucide-react';
import {
  computeA4EyewearTagLayout,
  EyewearTagConfig,
  EyewearTagRecord,
  getEyewearTagTheme,
  groupPlacementsByPage,
  resolveEffectiveTagConfig,
} from '../lib/eyewearTag';
import { EyewearTagPreview } from './EyewearTagPreview';

interface EyewearTagA4PreviewProps {
  tags: EyewearTagRecord[];
  config: EyewearTagConfig;
  lang: 'ar' | 'en';
  headerTitle?: string;
  onDownloadPdf?: () => void;
  busy?: boolean;
}

/**
 * Interactive exact-proportion A4 (210 × 297 mm) sheet preview rendered live before downloading PDF.
 * Displays real tag artwork, exact placement coordinates, remaining empty grid slots,
 * crop ticks, FOLD labels, and the 50 mm scale check ruler.
 */
export const EyewearTagA4Preview: React.FC<EyewearTagA4PreviewProps> = ({
  tags,
  config,
  lang,
  headerTitle,
  onDownloadPdf,
  busy = false,
}) => {
  const isEn = lang === 'en';
  const [pageIdx, setPageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);

  const layout = useMemo(() => computeA4EyewearTagLayout(tags.length, config), [tags.length, config]);
  const pages = useMemo(() => groupPlacementsByPage(tags, layout), [tags, layout]);
  const resolvedConfigs = useMemo(
    () => tags.map((item, idx) => resolveEffectiveTagConfig(config, item, idx)),
    [config, tags]
  );
  const distinctThemeIds = useMemo(
    () => Array.from(new Set(resolvedConfigs.map((c) => c.themeId))),
    [resolvedConfigs]
  );
  const isMixedTheme = distinctThemeIds.length > 1;
  const headerThemeLabel = isMixedTheme
    ? `Auto by Category · ${distinctThemeIds.length} styles`
    : getEyewearTagTheme(distinctThemeIds[0] ?? config.themeId).nameEn;

  const safePageIdx = Math.min(Math.max(0, pageIdx), Math.max(0, pages.length - 1));
  const currentEntries = pages[safePageIdx] ?? [];
  const pageOffset = useMemo(
    () => pages.slice(0, safePageIdx).reduce((sum, p) => sum + p.length, 0),
    [pages, safePageIdx]
  );
  const dims = layout.dims;

  // Build all empty slot coordinates for the current page so users can clearly see full A4 capacity
  const emptySlots = useMemo(() => {
    const occupied = new Set(currentEntries.map((e) => `${e.placement.row}_${e.placement.col}`));
    const list: Array<{ row: number; col: number; xMm: number; yMm: number }> = [];
    for (let r = 0; r < layout.rows; r++) {
      for (let c = 0; c < layout.cols; c++) {
        if (occupied.has(`${r}_${c}`)) continue;
        list.push({
          row: r,
          col: c,
          xMm: layout.marginXMm + c * (dims.totalWidthMm + layout.gapXMm),
          yMm: layout.marginYMm + r * (dims.totalHeightMm + layout.gapYMm),
        });
      }
    }
    return list;
  }, [currentEntries, dims.totalHeightMm, dims.totalWidthMm, layout.cols, layout.gapXMm, layout.gapYMm, layout.marginXMm, layout.marginYMm, layout.rows]);

  // Helper to convert mm to percentage of A4 dimensions (210 × 297 mm) for razor-sharp responsive scaling
  const pctX = (mm: number) => `${(mm / layout.pageWidthMm) * 100}%`;
  const pctY = (mm: number) => `${(mm / layout.pageHeightMm) * 100}%`;

  const displayHeader = headerTitle
    ? `MIDO OPTICS | ${headerTitle} (${headerThemeLabel})`
    : `MIDO OPTICS Eyewear Tags (${headerThemeLabel})`;

  return (
    <div className="space-y-3" dir={isEn ? 'ltr' : 'rtl'}>
      {/* Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-[#fbf6ea] dark:bg-[#1a2936] border border-[#c9a24b]/40 font-bold text-[#8f6c1e] dark:text-[#e8cf8b] tabular-nums">
            {isEn
              ? `Sheet ${safePageIdx + 1}/${layout.pageCount} · ${currentEntries.length}/${layout.perPage} tags`
              : `صفحة ${safePageIdx + 1} من ${layout.pageCount} · ${currentEntries.length} من ${layout.perPage} تاج`}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            {layout.cols}×{layout.rows} = {layout.perPage} / A4
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num" dir="ltr">
            {dims.frontWidthMm}×{dims.frontHeightMm}mm · Bridge {dims.bridgeWidthMm}×{dims.bridgeHeightMm}mm · QR {dims.qrSizeMm}mm
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {layout.pageCount > 1 && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] overflow-hidden">
              <button
                type="button"
                disabled={safePageIdx <= 0}
                onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                className="px-2 py-1 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label={isEn ? 'Previous page' : 'الصفحة السابقة'}
              >
                {isEn ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
              <span className="px-2 text-[11px] font-bold tabular-nums">
                {safePageIdx + 1}/{layout.pageCount}
              </span>
              <button
                type="button"
                disabled={safePageIdx >= layout.pageCount - 1}
                onClick={() => setPageIdx((p) => Math.min(layout.pageCount - 1, p + 1))}
                className="px-2 py-1 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label={isEn ? 'Next page' : 'الصفحة التالية'}
              >
                {isEn ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="min-h-[30px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
            <span>{zoomed ? (isEn ? 'Fit' : 'تصغير') : (isEn ? 'Zoom' : 'تكبير')}</span>
          </button>

          {onDownloadPdf && (
            <button
              type="button"
              disabled={busy || tags.length === 0}
              onClick={onDownloadPdf}
              className="min-h-[30px] px-3 rounded-lg bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isEn ? `Download PDF (${tags.length})` : `تحميل PDF (${tags.length})`}</span>
            </button>
          )}
        </div>
      </div>

      {/* Exact 210:297 A4 Sheet Canvas */}
      <div
        dir="ltr"
        className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-200/70 dark:bg-[#0a131c] p-3 sm:p-6 overflow-auto flex justify-center"
      >
        <div
          className={`lg-paper-exempt relative bg-white shadow-xl border border-slate-300 shrink-0 transition-[width] duration-200 ${
            zoomed ? 'w-[760px]' : 'w-full max-w-[560px]'
          }`}
          style={{ aspectRatio: '210 / 297' }}
          aria-label={`A4 Print Preview Page ${safePageIdx + 1} of ${layout.pageCount}`}
        >
          {/* Header Line (exact PDF position) */}
          <div
            className="absolute flex items-center justify-between text-slate-600 pointer-events-none select-none"
            style={{
              left: pctX(layout.marginXMm),
              right: pctX(layout.marginXMm),
              top: pctY(5.8),
              fontSize: zoomed ? '8.5px' : '6.6px',
            }}
          >
            <strong className="truncate font-bold">{displayHeader}</strong>
            <span className="truncate opacity-80 ms-2 font-mono-num">
              100% Actual Size · {dims.frontWidthMm}×{dims.frontHeightMm} · Bridge {dims.bridgeWidthMm}×{dims.bridgeHeightMm} · QR {dims.qrSizeMm} · P{safePageIdx + 1}/{layout.pageCount}
            </span>
          </div>

          {/* Faint Dashed Outlines for Remaining Free Slots */}
          {emptySlots.map((slot) => (
            <div
              key={`${slot.row}_${slot.col}`}
              className="absolute border border-dashed border-slate-200/90 pointer-events-none"
              style={{
                left: pctX(slot.xMm),
                top: pctY(slot.yMm),
                width: pctX(dims.totalWidthMm),
                height: pctY(dims.totalHeightMm),
              }}
            />
          ))}

          {/* Live Rendered Tags at Exact Millimeter Positions */}
          {currentEntries.map(({ item, placement }, idx) => {
            const itemConfig = resolvedConfigs[pageOffset + idx] ?? config;
            return (
              <div
                key={`${item.variantId}_${safePageIdx}_${idx}`}
                className="absolute"
                style={{
                  left: pctX(placement.xMm),
                  top: pctY(placement.yMm),
                  width: pctX(placement.widthMm),
                  height: pctY(placement.heightMm),
                }}
                title={`${item.brand} · ${item.colorName} · ${item.priceFormatted} · ${item.qrPayload}`}
              >
                {/* Subtle corner crop ticks preview */}
                {itemConfig.showCutMarks && (
                  <div className="absolute inset-0 border border-slate-300/60 pointer-events-none" />
                )}
                <EyewearTagPreview
                  tag={item}
                  config={itemConfig}
                  mode="spread"
                  showDimensions={false}
                  showFoldLine={itemConfig.showFoldLine}
                  showShadow={false}
                  className="w-full h-full"
                />
              </div>
            );
          })}

          {/* Exact 50 mm Scale Check Ruler at bottom */}
          {config.showScaleCheck ? (
            <div
              className="absolute flex flex-col items-center pointer-events-none select-none"
              style={{
                left: pctX((210 - 50) / 2),
                width: pctX(50),
                bottom: pctY(4.8),
              }}
            >
              <span
                className="text-slate-500 font-medium mb-0.5 whitespace-nowrap"
                style={{ fontSize: zoomed ? '7.5px' : '6px' }}
              >
                Scale check: 50 mm
              </span>
              <div className="relative w-full h-[1px] bg-slate-500">
                <span className="absolute left-0 -top-[2.5px] w-[1px] h-[6px] bg-slate-500" />
                <span className="absolute right-0 -top-[2.5px] w-[1px] h-[6px] bg-slate-500" />
              </div>
            </div>
          ) : (
            <div
              className="absolute w-full text-center text-slate-400 pointer-events-none select-none"
              style={{ bottom: pctY(4.8), fontSize: zoomed ? '7.5px' : '6px' }}
            >
              Page {safePageIdx + 1} of {layout.pageCount} · {currentEntries.length} tag(s)
            </div>
          )}
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
        {isEn
          ? 'This exact A4 preview mirrors the downloaded PDF millimeter-for-millimeter. Remaining dashed outlines show free space on the sheet.'
          : 'هذه المعاينة تطابق صفحة PDF التي سيتم تحميلها بالمليمتر. المربعات المتقطعة الفارغة توضح الأماكن المتاحة الإضافية في نفس الورقة.'}
      </p>
    </div>
  );
};
