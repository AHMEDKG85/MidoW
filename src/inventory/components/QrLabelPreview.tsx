import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from 'lucide-react';
import {
  computeA4GridLayout,
  getCachedLabelImageSync,
  getMaxDrawableLabelQrMm,
  isExact40x26Label,
  LabelFooterStyle,
  MIDO_QR_LABEL_SPEC,
  preloadLabelImage,
  PrintableLabelItem,
  QrLabelThemeId,
  renderQrLabelDataUrl,
  renderQrLabelRotated90DataUrl,
} from '../lib/labelPdf';

interface QrLabelPreviewProps {
  item: PrintableLabelItem;
  widthMm: number;
  heightMm: number;
  footerStyle?: LabelFooterStyle;
  themeId?: QrLabelThemeId;
  qrSizeMm?: number;
  borderInsetMm?: number;
  textScalePct?: number;
  showPrice?: boolean;
  showDimensions?: boolean;
  pxPerMm?: number;
  className?: string;
}

/**
 * Exact-proportion live preview mirroring the exported thermal/A4 PDF pixel-for-pixel.
 * Optionally overlays subtle millimeter engineering guides (40 mm, 26 mm, QR 20×20 mm).
 */
export const QrLabelPreview: React.FC<QrLabelPreviewProps> = ({
  item,
  widthMm,
  heightMm,
  footerStyle = 'wordmark',
  themeId = 'minimal_black',
  qrSizeMm,
  borderInsetMm,
  textScalePct,
  showPrice = true,
  showDimensions = false,
  pxPerMm = 20,
  className = '',
}) => {
  const safeW = Math.max(20, widthMm || 40);
  const safeH = Math.max(12, heightMm || 26);
  const exact40x26 = isExact40x26Label(safeW, safeH);
  const effectiveInsetMm =
    borderInsetMm != null && Number.isFinite(borderInsetMm)
      ? Math.max(0, Math.min(8, borderInsetMm))
      : MIDO_QR_LABEL_SPEC.borderInsetMm;
  const maxSafeQrMm = getMaxDrawableLabelQrMm(safeW, safeH, effectiveInsetMm);
  const bgUrl = item.lensCard?.backgroundImageUrl || '';
  const [imgReadyTick, setImgReadyTick] = useState(0);

  useEffect(() => {
    if (!bgUrl || getCachedLabelImageSync(bgUrl)) return;
    let active = true;
    void preloadLabelImage(bgUrl).then((loaded) => {
      if (active && loaded) {
        setImgReadyTick((t) => t + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [bgUrl]);

  const hasLoadedBg = Boolean(bgUrl && getCachedLabelImageSync(bgUrl));
  const isBgAutoCard =
    hasLoadedBg &&
    safeH >= safeW * 0.95 &&
    (qrSizeMm == null || !Number.isFinite(qrSizeMm) || qrSizeMm >= safeW - 0.5);

  const effectiveQrMm = isBgAutoCard
    ? Math.round(safeW * 0.5 * 100) / 100
    : qrSizeMm != null && Number.isFinite(qrSizeMm)
    ? Math.max(6, Math.min(qrSizeMm, hasLoadedBg ? safeW - 2 : maxSafeQrMm))
    : exact40x26
    ? MIDO_QR_LABEL_SPEC.qrSizeMm
    : maxSafeQrMm;
  const isDefault40x26Qr =
    exact40x26 && !hasLoadedBg && Math.abs(effectiveQrMm - MIDO_QR_LABEL_SPEC.qrSizeMm) < 0.05;

  const dataUrl = useMemo(() => {
    try {
      return renderQrLabelDataUrl(item, safeW, safeH, {
        showPrice,
        footerStyle,
        themeId,
        qrSizeMm,
        borderInsetMm,
        textScalePct,
        pxPerMm,
      });
    } catch {
      return '';
    }
  }, [
    item.variantId,
    item.barcode,
    item.sku,
    item.brand,
    item.colorName,
    item.modelName,
    item.price,
    item.qrPayload,
    item.badgeText,
    item.codeText,
    item.hideCodeText,
    item.lensCard?.sheetTitle,
    item.lensCard?.sheetSubtitle,
    item.lensCard?.sphValue,
    item.lensCard?.cylValue,
    item.lensCard?.backgroundImageUrl,
    imgReadyTick,
    safeW,
    safeH,
    showPrice,
    footerStyle,
    themeId,
    qrSizeMm,
    borderInsetMm,
    textScalePct,
    pxPerMm,
  ]);

  const imgEl = dataUrl ? (
    <img
      src={dataUrl}
      alt={`QR Label ${item.brand || ''} ${item.colorName} ${item.badgeText || item.codeText || item.barcode || item.sku}`.trim()}
      className="block w-full h-full object-contain bg-white"
      style={{ imageRendering: hasLoadedBg ? 'auto' : 'pixelated' }}
    />
  ) : (
    <div className="w-full h-full bg-white border border-slate-300 flex items-center justify-center text-[10px] text-slate-500">
      No QR code
    </div>
  );

  if (!showDimensions) {
    return (
      <div
        dir="ltr"
        className={`relative bg-white overflow-hidden select-none ${className}`}
        style={{ aspectRatio: `${safeW} / ${safeH}` }}
      >
        {imgEl}
      </div>
    );
  }

  const isPortrait = safeH > safeW;
  const qrDisplayMm = Math.round(effectiveQrMm * 100) / 100;
  const qrPctWidth = (effectiveQrMm / safeW) * 100;
  const qrPctLeft = isPortrait
    ? (100 - qrPctWidth) / 2
    : isDefault40x26Qr
    ? (MIDO_QR_LABEL_SPEC.qrXMm / safeW) * 100
    : ((effectiveInsetMm + (exact40x26 ? 0.9 : 1.0)) / safeW) * 100;

  return (
    <div dir="ltr" className={`relative select-none pt-7 pb-8 px-10 ${className}`}>
      {/* Top overall width guide */}
      <div className="absolute top-1 left-10 right-10 flex flex-col items-center pointer-events-none">
        <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums mb-0.5">
          {safeW} mm
        </span>
        <div className="relative w-full h-[1px] bg-slate-400 dark:bg-slate-500">
          <span className="absolute left-0 -top-[3px] w-[1px] h-[7px] bg-slate-400 dark:bg-slate-500" />
          <span className="absolute right-0 -top-[3px] w-[1px] h-[7px] bg-slate-400 dark:bg-slate-500" />
        </div>
      </div>

      {/* Left overall height guide */}
      <div className="absolute left-1 top-7 bottom-8 flex items-center pointer-events-none">
        <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums -rotate-90 whitespace-nowrap w-6 text-center">
          {safeH} mm
        </span>
        <div className="relative h-full w-[1px] bg-slate-400 dark:bg-slate-500">
          <span className="absolute top-0 -left-[3px] h-[1px] w-[7px] bg-slate-400 dark:bg-slate-500" />
          <span className="absolute bottom-0 -left-[3px] h-[1px] w-[7px] bg-slate-400 dark:bg-slate-500" />
        </div>
      </div>

      {/* Actual label artwork frame */}
      <div
        className="relative w-full bg-white shadow-md"
        style={{ aspectRatio: `${safeW} / ${safeH}` }}
      >
        {imgEl}
      </div>

      {/* Bottom QR square dimension guide */}
      <div className="absolute bottom-1 left-10 right-10 h-6 pointer-events-none">
        <div
          className="absolute top-0 flex flex-col items-center"
          style={{ left: `${qrPctLeft}%`, width: `${qrPctWidth}%` }}
        >
          <div className="relative w-full h-[1px] bg-slate-900 dark:bg-slate-200">
            <span className="absolute left-0 -top-[3px] w-[1px] h-[7px] bg-slate-900 dark:bg-slate-200" />
            <span className="absolute right-0 -top-[3px] w-[1px] h-[7px] bg-slate-900 dark:bg-slate-200" />
          </div>
          <span className="text-[11px] font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 whitespace-nowrap">
            {`QR ${qrDisplayMm}×${qrDisplayMm} mm`}
          </span>
        </div>
      </div>
    </div>
  );
};

interface QrLabelA4SheetPreviewProps {
  items: PrintableLabelItem[];
  widthMm: number;
  heightMm: number;
  footerStyle: LabelFooterStyle;
  themeId?: QrLabelThemeId;
  qrSizeMm?: number;
  borderInsetMm?: number;
  textScalePct?: number;
  lang: 'ar' | 'en';
  headerTitle?: string;
  maxDensity?: boolean;
  onDownloadA4Pdf?: () => void;
}

/**
 * Interactive exact-proportion A4 (210 × 297 mm) sheet preview showing auto-packed QR labels
 * before exporting or printing (e.g. 4 × 9 = 36 labels per sheet for 40 × 26 mm).
 */
export const QrLabelA4SheetPreview: React.FC<QrLabelA4SheetPreviewProps> = ({
  items,
  widthMm,
  heightMm,
  footerStyle,
  themeId = 'minimal_black',
  qrSizeMm,
  borderInsetMm,
  textScalePct,
  lang,
  headerTitle = 'MIDO OPTICS — QR Product Labels',
  maxDensity = false,
  onDownloadA4Pdf,
}) => {
  const isEn = lang === 'en';
  const [pageIdx, setPageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [imgReadyTick, setImgReadyTick] = useState(0);

  const uniqueBgUrlsKey = useMemo(() => {
    const urls = new Set<string>();
    for (const item of items) {
      const u = item.lensCard?.backgroundImageUrl;
      if (u) urls.add(u);
    }
    return [...urls].sort().join('\n');
  }, [items]);

  useEffect(() => {
    if (!uniqueBgUrlsKey) return;
    const urls = uniqueBgUrlsKey.split('\n').filter((u) => u && !getCachedLabelImageSync(u));
    if (urls.length === 0) return;
    let active = true;
    void Promise.all(urls.map((u) => preloadLabelImage(u))).then((results) => {
      if (active && results.some(Boolean)) {
        setImgReadyTick((t) => t + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [uniqueBgUrlsKey]);

  const layout = useMemo(
    () => computeA4GridLayout(items.length, widthMm, heightMm, { maxDensity }),
    [items.length, widthMm, heightMm, maxDensity]
  );
  const safePageIdx = Math.min(Math.max(0, pageIdx), Math.max(0, layout.pageCount - 1));

  const pageEntries = useMemo(() => {
    const out: Array<{ item: PrintableLabelItem; xMm: number; yMm: number; wMm: number; hMm: number; row: number; col: number; rotated: boolean; idx: number }> = [];
    items.forEach((item, idx) => {
      const p = layout.placements[idx];
      if (!p || p.pageIndex !== safePageIdx) return;
      out.push({
        item,
        xMm: p.xMm,
        yMm: p.yMm,
        wMm: p.widthMm,
        hMm: p.heightMm,
        row: p.row,
        col: p.col,
        rotated: Boolean(p.rotated),
        idx,
      });
    });
    return out;
  }, [items, layout.placements, safePageIdx]);

  const emptySlots = useMemo(() => {
    if (maxDensity) return [];
    const occupied = new Set(pageEntries.map((e) => `${e.row}_${e.col}`));
    const list: Array<{ row: number; col: number; xMm: number; yMm: number }> = [];
    for (let r = 0; r < layout.rows; r++) {
      for (let c = 0; c < layout.cols; c++) {
        if (occupied.has(`${r}_${c}`)) continue;
        list.push({
          row: r,
          col: c,
          xMm: layout.marginXMm + c * (widthMm + layout.gapXMm),
          yMm: layout.marginYMm + r * (heightMm + layout.gapYMm),
        });
      }
    }
    return list;
  }, [maxDensity, pageEntries, layout.rows, layout.cols, layout.marginXMm, layout.marginYMm, layout.gapXMm, layout.gapYMm, widthMm, heightMm]);

  const pctX = (mm: number) => `${(mm / layout.pageWidthMm) * 100}%`;
  const pctY = (mm: number) => `${(mm / layout.pageHeightMm) * 100}%`;

  const configKey = `${qrSizeMm ?? ''}|${borderInsetMm ?? ''}|${textScalePct ?? ''}`;

  // Cache rendered data URLs per unique label payload & orientation on this sheet for smooth performance
  const renderedMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of pageEntries) {
      const key = `${e.item.variantId}|${e.item.barcode}|${e.item.brand || ''}|${e.item.colorName}|${e.item.price ?? ''}|${e.item.qrPayload || ''}|${e.item.badgeText || ''}|${e.item.codeText || ''}|${e.item.hideCodeText ? 1 : 0}|${e.item.lensCard ? `${e.item.lensCard.sheetTitle}~${e.item.lensCard.sheetSubtitle}~${e.item.lensCard.sphValue}~${e.item.lensCard.cylValue}~${e.item.lensCard.backgroundImageUrl || ''}` : ''}|${footerStyle}|${themeId}|${configKey}|${e.rotated ? 'r90' : 'r0'}`;
      if (!map.has(key)) {
        try {
          const opts = {
            showPrice: true,
            footerStyle,
            themeId,
            qrSizeMm,
            borderInsetMm,
            textScalePct,
            pxPerMm: 12,
          };
          map.set(
            key,
            e.rotated
              ? renderQrLabelRotated90DataUrl(e.item, widthMm, heightMm, opts)
              : renderQrLabelDataUrl(e.item, widthMm, heightMm, opts)
          );
        } catch {
          map.set(key, '');
        }
      }
    }
    return map;
  }, [pageEntries, widthMm, heightMm, footerStyle, themeId, qrSizeMm, borderInsetMm, textScalePct, configKey, imgReadyTick]);

  return (
    <div className="space-y-3" dir={isEn ? 'ltr' : 'rtl'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300 tabular-nums">
          <span className="font-bold text-slate-900 dark:text-white">
            {isEn
              ? `Sheet ${safePageIdx + 1}/${layout.pageCount} · ${pageEntries.length}/${layout.perPage} labels`
              : `صفحة ${safePageIdx + 1} من ${layout.pageCount} · ${pageEntries.length} من ${layout.perPage} ملصق`}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {(layout.extraCount ?? 0) > 0
              ? `${layout.cols}×${layout.rows} + ${layout.extraCount} (${layout.perPage})`
              : `${layout.cols}×${layout.rows}`}{' '}
            ({widthMm}×{heightMm} mm)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {layout.pageCount > 1 && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] overflow-hidden">
              <button
                type="button"
                disabled={safePageIdx <= 0}
                onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                className="px-2 py-1.5 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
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
                className="px-2 py-1.5 disabled:opacity-40 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                aria-label={isEn ? 'Next page' : 'الصفحة التالية'}
              >
                {isEn ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {zoomed ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
            <span>{zoomed ? (isEn ? 'Fit' : 'تصغير') : (isEn ? 'Zoom' : 'تكبير')}</span>
          </button>

          {onDownloadA4Pdf && (
            <button
              type="button"
              disabled={items.length === 0}
              onClick={onDownloadA4Pdf}
              className="min-h-[32px] px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isEn ? `Download A4 (${items.length})` : `تحميل A4 (${items.length})`}</span>
            </button>
          )}
        </div>
      </div>

      <div
        dir="ltr"
        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#0a131c] p-3 sm:p-5 overflow-auto flex justify-center"
      >
        <div
          className={`lg-paper-exempt relative bg-white shadow-lg border border-slate-300 shrink-0 transition-[width] duration-200 ${
            zoomed ? 'w-[740px]' : 'w-full max-w-[540px]'
          }`}
          style={{ aspectRatio: '210 / 297' }}
          aria-label={`A4 QR Labels Sheet ${safePageIdx + 1} of ${layout.pageCount}`}
        >
          {(!maxDensity || layout.marginYMm >= 6.5) && (
            <div
              className="absolute flex items-center justify-between text-slate-600 pointer-events-none select-none"
              style={{
                left: pctX(layout.marginXMm),
                right: pctX(layout.marginXMm),
                top: pctY(maxDensity ? Math.max(2.0, (layout.marginYMm - 3.0) / 2) : 5.2),
                fontSize: zoomed ? '8.5px' : '6.5px',
              }}
            >
              <strong className="font-bold">{headerTitle}</strong>
              <span className="font-mono tabular-nums">
                {widthMm}×{heightMm} mm · {layout.perPage}/sheet · 100% · P{safePageIdx + 1}/{layout.pageCount}
              </span>
            </div>
          )}

          {emptySlots.map((slot) => (
            <div
              key={`${slot.row}_${slot.col}`}
              className="absolute border border-dashed border-slate-200 pointer-events-none"
              style={{
                left: pctX(slot.xMm),
                top: pctY(slot.yMm),
                width: pctX(widthMm),
                height: pctY(heightMm),
              }}
            />
          ))}

          {pageEntries.map((entry) => {
            const key = `${entry.item.variantId}|${entry.item.barcode}|${entry.item.brand || ''}|${entry.item.colorName}|${entry.item.price ?? ''}|${entry.item.qrPayload || ''}|${entry.item.badgeText || ''}|${entry.item.codeText || ''}|${entry.item.hideCodeText ? 1 : 0}|${entry.item.lensCard ? `${entry.item.lensCard.sheetTitle}~${entry.item.lensCard.sheetSubtitle}~${entry.item.lensCard.sphValue}~${entry.item.lensCard.cylValue}~${entry.item.lensCard.backgroundImageUrl || ''}` : ''}|${footerStyle}|${themeId}|${configKey}|${entry.rotated ? 'r90' : 'r0'}`;
            const url = renderedMap.get(key) || '';
            const hasBgArt = Boolean(entry.item.lensCard?.backgroundImageUrl);
            return (
              <div
                key={`${entry.item.variantId}_${entry.idx}`}
                className={`absolute bg-white ${maxDensity ? 'border border-slate-300/90' : ''}`}
                style={{
                  left: pctX(entry.xMm),
                  top: pctY(entry.yMm),
                  width: pctX(entry.wMm),
                  height: pctY(entry.hMm),
                }}
              >
                {url && (
                  <img
                    src={url}
                    alt={`${entry.item.brand || ''} ${entry.item.colorName}`}
                    className="w-full h-full object-contain block"
                    style={{ imageRendering: hasBgArt ? 'auto' : 'pixelated' }}
                  />
                )}
              </div>
            );
          })}

          {/* Exact 50 mm Calibration Line (hidden if tight max-density margins leave no bottom strip) */}
          {(!maxDensity || layout.marginYMm >= 7.0) && (
            <div
              className="absolute flex flex-col items-center pointer-events-none select-none"
              style={{
                left: pctX((210 - 50) / 2),
                width: pctX(50),
                bottom: pctY(maxDensity ? 1.8 : 4.4),
              }}
            >
              <span
                className="text-slate-500 font-medium mb-0.5 whitespace-nowrap"
                style={{ fontSize: zoomed ? '7.5px' : '5.8px' }}
              >
                Scale check: 50 mm
              </span>
              <div className="relative w-full h-[1px] bg-slate-500">
                <span className="absolute left-0 -top-[2.5px] w-[1px] h-[6px] bg-slate-500" />
                <span className="absolute right-0 -top-[2.5px] w-[1px] h-[6px] bg-slate-500" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
