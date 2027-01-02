import { jsPDF } from 'jspdf';
import { InvLabelPreset, InvVariant } from '../types';
import { renderQrCodeToCanvas } from './barcode';

export type LabelFooterStyle = 'wordmark' | 'monogram';

export type QrLabelThemeId =
  | 'minimal_black'
  | 'classic_gold'
  | 'modern_navy'
  | 'sky_pearl'
  | 'ivory_editorial';

export interface QrLabelThemeSpec {
  id: QrLabelThemeId;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  swatchPrimary: string;
  swatchAccent: string;
  cardBg: string;
  borderOuter: string;
  borderInner?: string;
  dividerColor: string;
  nameColor: string;
  priceColor: string;
  priceBg?: string;
  priceBorder?: string;
  priceStyle: 'plain' | 'band' | 'pill';
  footerColor: string;
  footerRuleColor: string;
}

export const QR_LABEL_THEMES: Record<QrLabelThemeId, QrLabelThemeSpec> = {
  minimal_black: {
    id: 'minimal_black',
    nameAr: 'أسود بوتيك',
    nameEn: 'Minimal Black',
    descAr: 'أبيض نقي بإطار أسود — مثالي للحراري',
    descEn: 'Pure black on white — thermal ready',
    swatchPrimary: '#FFFFFF',
    swatchAccent: '#000000',
    cardBg: '#FFFFFF',
    borderOuter: '#000000',
    dividerColor: '#000000',
    nameColor: '#000000',
    priceColor: '#000000',
    priceStyle: 'plain',
    footerColor: '#000000',
    footerRuleColor: '#000000',
  },
  classic_gold: {
    id: 'classic_gold',
    nameAr: 'ذهبي كلاسيك',
    nameEn: 'Classic Gold',
    descAr: 'أبيض فاخر بإطار ذهبي مزدوج',
    descEn: 'Crisp white with double gold frame',
    swatchPrimary: '#FFFFFF',
    swatchAccent: '#C9A24B',
    cardBg: '#FFFFFF',
    borderOuter: '#C9A24B',
    borderInner: '#E6CD8B',
    dividerColor: '#E6CD8B',
    nameColor: '#0F172A',
    priceColor: '#0F172A',
    priceBg: '#FBF6EA',
    priceBorder: '#E6CD8B',
    priceStyle: 'band',
    footerColor: '#B88F32',
    footerRuleColor: '#C9A24B',
  },
  modern_navy: {
    id: 'modern_navy',
    nameAr: 'كحلي مودرن',
    nameEn: 'Modern Navy',
    descAr: 'إطار كحلي ملكي مع شريط سعر كحلي',
    descEn: 'Royal navy frame with dark price pill',
    swatchPrimary: '#0F1E33',
    swatchAccent: '#D4AF5A',
    cardBg: '#FFFFFF',
    borderOuter: '#0F1E33',
    borderInner: '#D4AF5A',
    dividerColor: '#CBD5E1',
    nameColor: '#0F1E33',
    priceColor: '#FFFFFF',
    priceBg: '#0F1E33',
    priceBorder: '#0F1E33',
    priceStyle: 'pill',
    footerColor: '#0F1E33',
    footerRuleColor: '#D4AF5A',
  },
  sky_pearl: {
    id: 'sky_pearl',
    nameAr: 'لبني لؤلؤي',
    nameEn: 'Sky Pearl',
    descAr: 'هوية MIDO اللبني النقي مع ذهب ناعم',
    descEn: 'Signature sky-pearl with subtle gold',
    swatchPrimary: '#E0F2FE',
    swatchAccent: '#0284C7',
    cardBg: '#F0F9FF',
    borderOuter: '#0EA5E9',
    borderInner: '#D4AF5A',
    dividerColor: '#7DD3FC',
    nameColor: '#0F172A',
    priceColor: '#0C4A6E',
    priceBg: '#E0F2FE',
    priceBorder: '#7DD3FC',
    priceStyle: 'pill',
    footerColor: '#0C4A6E',
    footerRuleColor: '#0284C7',
  },
  ivory_editorial: {
    id: 'ivory_editorial',
    nameAr: 'عاجي ملكي',
    nameEn: 'Ivory Editorial',
    descAr: 'ورق عاجي دافئ مع إطار برونزي ذهبي',
    descEn: 'Warm ivory paper with bronze gold',
    swatchPrimary: '#FBF6EA',
    swatchAccent: '#A67C2E',
    cardBg: '#FBF6EA',
    borderOuter: '#A67C2E',
    borderInner: '#DFC487',
    dividerColor: '#DFC487',
    nameColor: '#1E293B',
    priceColor: '#5C4010',
    priceBg: '#FFFFFF',
    priceBorder: '#C9A24B',
    priceStyle: 'band',
    footerColor: '#8B651E',
    footerRuleColor: '#A67C2E',
  },
};

export const QR_LABEL_THEME_LIST: QrLabelThemeSpec[] = [
  QR_LABEL_THEMES.minimal_black,
  QR_LABEL_THEMES.classic_gold,
  QR_LABEL_THEMES.modern_navy,
  QR_LABEL_THEMES.sky_pearl,
  QR_LABEL_THEMES.ivory_editorial,
];

const QR_LABEL_THEME_STORAGE_KEY = 'mido_qr_label_theme_v1';

export function getQrLabelTheme(themeId?: QrLabelThemeId | string): QrLabelThemeSpec {
  if (themeId && Object.prototype.hasOwnProperty.call(QR_LABEL_THEMES, themeId)) {
    return QR_LABEL_THEMES[themeId as QrLabelThemeId];
  }
  return QR_LABEL_THEMES.minimal_black;
}

export function loadQrLabelThemeId(): QrLabelThemeId {
  if (typeof window === 'undefined' || !window.localStorage) return 'minimal_black';
  try {
    const raw = window.localStorage.getItem(QR_LABEL_THEME_STORAGE_KEY) || '';
    if (Object.prototype.hasOwnProperty.call(QR_LABEL_THEMES, raw)) {
      return raw as QrLabelThemeId;
    }
  } catch {
    // ignore storage access issues
  }
  return 'minimal_black';
}

export function saveQrLabelThemeId(themeId: QrLabelThemeId): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(QR_LABEL_THEME_STORAGE_KEY, themeId);
  } catch {
    // ignore quota errors
  }
}

export interface QrLabelSizePresetSpec {
  id: 'standard_40x26' | 'thermal_50x30' | 'compact_40x20' | 'portrait_40x60';
  presetKey: InvLabelPreset;
  labelAr: string;
  labelEn: string;
  widthMm: number;
  heightMm: number;
  qrSizeMm: number;
  borderInsetMm: number;
}

export const QR_LABEL_SIZE_PRESETS: QrLabelSizePresetSpec[] = [
  {
    id: 'standard_40x26',
    presetKey: 'thermal_40x26',
    labelAr: 'قياسي (40×26)',
    labelEn: 'Standard (40×26)',
    widthMm: 40,
    heightMm: 26,
    qrSizeMm: 20,
    borderInsetMm: 0.9,
  },
  {
    id: 'thermal_50x30',
    presetKey: 'thermal_50x30',
    labelAr: 'حراري (50×30)',
    labelEn: 'Thermal (50×30)',
    widthMm: 50,
    heightMm: 30,
    qrSizeMm: 24,
    borderInsetMm: 0.95,
  },
  {
    id: 'compact_40x20',
    presetKey: 'thermal_40x20',
    labelAr: 'مضغوط (40×20)',
    labelEn: 'Compact (40×20)',
    widthMm: 40,
    heightMm: 20,
    qrSizeMm: 16.5,
    borderInsetMm: 0.7,
  },
  {
    id: 'portrait_40x60',
    presetKey: 'thermal_40x60',
    labelAr: 'رأسي (40×60)',
    labelEn: 'Portrait (40×60)',
    widthMm: 40,
    heightMm: 60,
    qrSizeMm: 30,
    borderInsetMm: 1.2,
  },
];

export interface QrLabelCustomConfig {
  qrSizeMm: number;
  borderInsetMm: number;
  textScalePct: number;
}

export const DEFAULT_QR_LABEL_CONFIG: QrLabelCustomConfig = {
  qrSizeMm: 20,
  borderInsetMm: 0.9,
  textScalePct: 100,
};

const QR_LABEL_CONFIG_STORAGE_KEY = 'mido_qr_label_config_v1';

export function getMaxDrawableLabelQrMm(
  widthMm: number,
  heightMm: number,
  borderInsetMm = 0.9
): number {
  const safeInset = Math.max(0, Math.min(8, borderInsetMm));
  const isPortrait = heightMm > widthMm;
  const maxAllowed = isPortrait
    ? Math.min(widthMm - safeInset * 2, heightMm * 0.74)
    : Math.min(heightMm - safeInset * 2 - 1.2, widthMm * 0.58);
  return Math.max(6, Math.round(maxAllowed * 100) / 100);
}

export function normalizeQrLabelConfig(
  raw: Partial<QrLabelCustomConfig> | null | undefined
): QrLabelCustomConfig {
  const qrSize = Number(raw?.qrSizeMm);
  const borderInset = Number(raw?.borderInsetMm);
  const textScale = Number(raw?.textScalePct);
  return {
    qrSizeMm:
      Number.isFinite(qrSize) && qrSize > 0
        ? Math.round(Math.min(120, Math.max(6, qrSize)) * 100) / 100
        : DEFAULT_QR_LABEL_CONFIG.qrSizeMm,
    borderInsetMm:
      Number.isFinite(borderInset) && borderInset >= 0
        ? Math.round(Math.min(8, Math.max(0, borderInset)) * 100) / 100
        : DEFAULT_QR_LABEL_CONFIG.borderInsetMm,
    textScalePct:
      Number.isFinite(textScale) && textScale > 0
        ? Math.round(Math.min(140, Math.max(70, textScale)))
        : DEFAULT_QR_LABEL_CONFIG.textScalePct,
  };
}

export function loadQrLabelConfig(): QrLabelCustomConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_QR_LABEL_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(QR_LABEL_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_QR_LABEL_CONFIG };
    return normalizeQrLabelConfig(JSON.parse(raw) as Partial<QrLabelCustomConfig>);
  } catch {
    return { ...DEFAULT_QR_LABEL_CONFIG };
  }
}

export function saveQrLabelConfig(cfg: QrLabelCustomConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      QR_LABEL_CONFIG_STORAGE_KEY,
      JSON.stringify(normalizeQrLabelConfig(cfg))
    );
  } catch {
    // ignore quota errors
  }
}

export interface PrintableLabelItem {
  variantId: string;
  modelName: string; // retained for compatibility with existing callers
  brand?: string;
  colorName: string;
  barcode: string;
  sku: string;
  price?: number;
  copies?: number;
  /** Optional custom payload encoded inside the QR matrix (overrides barcode/sku). */
  qrPayload?: string;
  /** Optional single-line highlight text replacing the price slot (e.g. lens powers "-1.25 / -0.50"). */
  badgeText?: string;
  /** Optional footer code text shown beneath MIDO OPTICS / MO (defaults to QR payload). */
  codeText?: string;
  /** When true, omits the small monospace code line beneath MIDO OPTICS / MO. */
  hideCodeText?: boolean;
  /** Optional clean vertical lens sticker layout (sheet title, optional subtitle, SPH/CYL boxes, QR). */
  lensCard?: {
    sheetTitle: string;
    sheetSubtitle: string;
    sphValue: string;
    cylValue: string;
    backgroundImageUrl?: string;
  };
}

export const DEFAULT_LENS_QR_BG_URL = '/assets/aistudio/1798836731846_f1e8c16e.jpg';

const _labelImgCache = new Map<string, HTMLImageElement>();
const _labelImgFailed = new Set<string>();
const _labelImgInflight = new Map<string, Promise<HTMLImageElement | null>>();

/** Synchronous lookup for a previously preloaded label background image. */
export function getCachedLabelImageSync(url?: string | null): HTMLImageElement | null {
  if (!url) return null;
  const cached = _labelImgCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) return cached;
  return null;
}

/** Preloads a label background image once and caches it for synchronous canvas rendering. */
export function preloadLabelImage(url?: string | null): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  const cached = getCachedLabelImageSync(url);
  if (cached) return Promise.resolve(cached);
  if (_labelImgFailed.has(url)) return Promise.resolve(null);
  const existing = _labelImgInflight.get(url);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';
    img.onload = () => {
      _labelImgInflight.delete(url);
      if (img.naturalWidth > 0) {
        _labelImgCache.set(url, img);
        resolve(img);
      } else {
        _labelImgFailed.add(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      _labelImgInflight.delete(url);
      _labelImgFailed.add(url);
      resolve(null);
    };
    img.src = url;
  });

  _labelImgInflight.set(url, promise);
  return promise;
}

export interface LabelDimensions {
  widthMm: number;
  heightMm: number;
}

export interface A4GridPlacement {
  pageIndex: number;
  row: number;
  col: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotated?: boolean;
  isExtraStrip?: boolean;
}

export interface A4GridLayoutOptions {
  /** Tight margins, minimal cut gaps, and optimal rotation/strip packing to maximize labels per A4 page. */
  maxDensity?: boolean;
}

/**
 * Exact millimeter geometry for the MIDO OPTICS Minimal Luxury 40 × 26 mm thermal QR label.
 * Left square QR is strictly 20 × 20 mm (black on white with ISO quiet zone).
 * Right column stacks: Product Name → Price → Brand Identity (MIDO OPTICS / MO).
 */
export const MIDO_QR_LABEL_SPEC = {
  widthMm: 40,
  heightMm: 26,
  borderInsetMm: 0.9,
  borderRadiusMm: 0.85,
  borderWidthMm: 0.28,
  qrSizeMm: 20,
  qrXMm: 2.0,
  qrYMm: 3.0, // (26 - 20) / 2 = exact vertical center
  dividerXMm: 22.8,
  dividerTopMm: 3.4,
  dividerBottomMm: 22.6,
  dividerWidthMm: 0.16,
  textXMm: 23.8,
  textRightPadMm: 1.9,
  textWidthMm: 14.3, // 40 - 23.8 - 1.9
  textCenterXMm: 30.95, // 23.8 + 14.3 / 2
  nameCenterYMm: 6.3,
  priceCenterYMm: 12.2,
  footerRuleYMm: 16.2,
  footerRuleHalfWidthMm: 4.8,
  footerCenterYMm: 18.8,
  codeCenterYMm: 21.85,
} as const;

export const LABEL_PRINT_PX_PER_MM = 24; // ~610 DPI for razor-sharp thermal & A4 QR modules

export function isExact40x26Label(widthMm: number, heightMm: number): boolean {
  return Math.abs(widthMm - 40) < 0.05 && Math.abs(heightMm - 26) < 0.05;
}

export function getLabelPresetDimensions(
  preset: InvLabelPreset,
  customWidthMm = 40,
  customHeightMm = 26
): LabelDimensions {
  switch (preset) {
    case 'thermal_40x26':
      return { widthMm: 40, heightMm: 26 };
    case 'thermal_40x60':
      return { widthMm: 40, heightMm: 60 };
    case 'thermal_40x20':
      return { widthMm: 40, heightMm: 20 };
    case 'thermal_50x30':
      return { widthMm: 50, heightMm: 30 };
    case 'a4_grid':
      return {
        widthMm: Math.max(25, Math.min(95, customWidthMm || 40)),
        heightMm: Math.max(15, Math.min(70, customHeightMm || 26)),
      };
    case 'custom':
    default:
      return {
        widthMm: Math.max(20, Math.min(200, customWidthMm || 40)),
        heightMm: Math.max(12, Math.min(150, customHeightMm || 26)),
      };
  }
}

interface A4SlotTemplate {
  row: number;
  col: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotated: boolean;
  isExtraStrip: boolean;
}

interface A4CandidatePack {
  cols: number;
  rows: number;
  extraCount: number;
  mainRotated: boolean;
  perPage: number;
  marginXMm: number;
  marginYMm: number;
  gapXMm: number;
  gapYMm: number;
  slots: A4SlotTemplate[];
}

function buildMaxDensityCandidate(
  pageWidthMm: number,
  pageHeightMm: number,
  minMarginX: number,
  minMarginY: number,
  gap: number,
  mainW: number,
  mainH: number,
  mainRotated: boolean,
  stripMode: 'none' | 'bottom' | 'right'
): A4CandidatePack | null {
  const usableW = pageWidthMm - minMarginX * 2;
  const usableH = pageHeightMm - minMarginY * 2;
  const cols = Math.floor((usableW + gap) / (mainW + gap));
  const rows = Math.floor((usableH + gap) / (mainH + gap));
  if (cols <= 0 || rows <= 0) return null;

  const mainGridW = cols * mainW + (cols - 1) * gap;
  const mainGridH = rows * mainH + (rows - 1) * gap;

  let extraCols = 0;
  let extraRows = 0;
  const stripW = mainH;
  const stripH = mainW;
  let useStrip: 'none' | 'bottom' | 'right' = 'none';

  if (stripMode === 'bottom' && Math.abs(mainW - mainH) > 0.05) {
    const remH = usableH - mainGridH - gap;
    if (remH >= stripH) {
      extraRows = Math.floor((remH + gap) / (stripH + gap));
      extraCols = Math.floor((usableW + gap) / (stripW + gap));
      if (extraRows > 0 && extraCols > 0) useStrip = 'bottom';
    }
  } else if (stripMode === 'right' && Math.abs(mainW - mainH) > 0.05) {
    const remW = usableW - mainGridW - gap;
    if (remW >= stripW) {
      extraCols = Math.floor((remW + gap) / (stripW + gap));
      extraRows = Math.floor((usableH + gap) / (stripH + gap));
      if (extraRows > 0 && extraCols > 0) useStrip = 'right';
    }
  }

  const extraGridW =
    useStrip === 'none' ? 0 : extraCols * stripW + (extraCols - 1) * gap;
  const extraGridH =
    useStrip === 'none' ? 0 : extraRows * stripH + (extraRows - 1) * gap;

  const totalW =
    useStrip === 'right'
      ? mainGridW + gap + extraGridW
      : Math.max(mainGridW, extraGridW);
  const totalH =
    useStrip === 'bottom'
      ? mainGridH + gap + extraGridH
      : Math.max(mainGridH, extraGridH);

  const blockX = Math.max(minMarginX, (pageWidthMm - totalW) / 2);
  const blockY = Math.max(minMarginY, (pageHeightMm - totalH) / 2);

  const mainStartX =
    useStrip === 'bottom' ? blockX + (totalW - mainGridW) / 2 : blockX;
  const mainStartY =
    useStrip === 'right' ? blockY + (totalH - mainGridH) / 2 : blockY;

  const slots: A4SlotTemplate[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      slots.push({
        row: r,
        col: c,
        xMm: Math.round((mainStartX + c * (mainW + gap)) * 100) / 100,
        yMm: Math.round((mainStartY + r * (mainH + gap)) * 100) / 100,
        widthMm: mainW,
        heightMm: mainH,
        rotated: mainRotated,
        isExtraStrip: false,
      });
    }
  }

  let extraCount = 0;
  if (useStrip === 'bottom') {
    const stripStartX = blockX + (totalW - extraGridW) / 2;
    const stripStartY = mainStartY + mainGridH + gap;
    for (let r = 0; r < extraRows; r++) {
      for (let c = 0; c < extraCols; c++) {
        slots.push({
          row: rows + r,
          col: c,
          xMm: Math.round((stripStartX + c * (stripW + gap)) * 100) / 100,
          yMm: Math.round((stripStartY + r * (stripH + gap)) * 100) / 100,
          widthMm: stripW,
          heightMm: stripH,
          rotated: !mainRotated,
          isExtraStrip: true,
        });
        extraCount += 1;
      }
    }
  } else if (useStrip === 'right') {
    const stripStartX = mainStartX + mainGridW + gap;
    const stripStartY = blockY + (totalH - extraGridH) / 2;
    for (let r = 0; r < extraRows; r++) {
      for (let c = 0; c < extraCols; c++) {
        slots.push({
          row: r,
          col: cols + c,
          xMm: Math.round((stripStartX + c * (stripW + gap)) * 100) / 100,
          yMm: Math.round((stripStartY + r * (stripH + gap)) * 100) / 100,
          widthMm: stripW,
          heightMm: stripH,
          rotated: !mainRotated,
          isExtraStrip: true,
        });
        extraCount += 1;
      }
    }
  }

  return {
    cols,
    rows,
    extraCount,
    mainRotated,
    perPage: slots.length,
    marginXMm: Math.round(blockX * 100) / 100,
    marginYMm: Math.round(blockY * 100) / 100,
    gapXMm: gap,
    gapYMm: gap,
    slots,
  };
}

export function computeA4GridLayout(
  totalLabels: number,
  labelWidthMm: number,
  labelHeightMm: number,
  options?: A4GridLayoutOptions
): {
  cols: number;
  rows: number;
  perPage: number;
  extraCount?: number;
  mainRotated?: boolean;
  marginXMm: number;
  marginYMm: number;
  gapXMm: number;
  gapYMm: number;
  pageWidthMm: number;
  pageHeightMm: number;
  pageCount: number;
  placements: A4GridPlacement[];
} {
  const pageWidthMm = 210;
  const pageHeightMm = 297;

  if (options?.maxDensity) {
    const minMarginX = 2.5;
    const minMarginY = 2.0;
    const gap = 0.5;
    const candidates: A4CandidatePack[] = [];
    for (const rotated of [false, true] as const) {
      const mw = rotated ? labelHeightMm : labelWidthMm;
      const mh = rotated ? labelWidthMm : labelHeightMm;
      for (const strip of ['none', 'bottom', 'right'] as const) {
        const cand = buildMaxDensityCandidate(
          pageWidthMm,
          pageHeightMm,
          minMarginX,
          minMarginY,
          gap,
          mw,
          mh,
          rotated,
          strip
        );
        if (cand) candidates.push(cand);
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (b.perPage !== a.perPage) return b.perPage - a.perPage;
        // Prefer pure unmixed grid on ties (easier straight cuts)
        const aMixed = a.extraCount > 0 ? 1 : 0;
        const bMixed = b.extraCount > 0 ? 1 : 0;
        if (aMixed !== bMixed) return aMixed - bMixed;
        // Prefer upright on ties
        const aRot = a.mainRotated ? 1 : 0;
        const bRot = b.mainRotated ? 1 : 0;
        return aRot - bRot;
      });
      const best = candidates[0];
      const placements: A4GridPlacement[] = [];
      for (let i = 0; i < totalLabels; i++) {
        const pageIndex = Math.floor(i / best.perPage);
        const slot = best.slots[i % best.perPage];
        placements.push({
          pageIndex,
          row: slot.row,
          col: slot.col,
          xMm: slot.xMm,
          yMm: slot.yMm,
          widthMm: slot.widthMm,
          heightMm: slot.heightMm,
          rotated: slot.rotated,
          isExtraStrip: slot.isExtraStrip,
        });
      }
      return {
        cols: best.cols,
        rows: best.rows,
        perPage: best.perPage,
        extraCount: best.extraCount,
        mainRotated: best.mainRotated,
        marginXMm: best.marginXMm,
        marginYMm: best.marginYMm,
        gapXMm: best.gapXMm,
        gapYMm: best.gapYMm,
        pageWidthMm,
        pageHeightMm,
        pageCount: Math.max(1, Math.ceil(totalLabels / best.perPage)),
        placements,
      };
    }
  }

  const minMarginX = 8;
  const minMarginY = 12; // clean header & bottom 50 mm scale check clearance
  const gapXMm = 3;
  const gapYMm = 3;

  const usableW = pageWidthMm - minMarginX * 2;
  const usableH = pageHeightMm - minMarginY * 2;

  const cols = Math.max(1, Math.floor((usableW + gapXMm) / (labelWidthMm + gapXMm)));
  const rows = Math.max(1, Math.floor((usableH + gapYMm) / (labelHeightMm + gapYMm)));
  const perPage = cols * rows;

  const gridW = cols * labelWidthMm + (cols - 1) * gapXMm;
  const gridH = rows * labelHeightMm + (rows - 1) * gapYMm;
  const marginXMm = Math.max(minMarginX, Math.round(((pageWidthMm - gridW) / 2) * 100) / 100);
  const marginYMm = Math.max(minMarginY, Math.round(((pageHeightMm - gridH) / 2) * 100) / 100);

  const placements: A4GridPlacement[] = [];
  for (let i = 0; i < totalLabels; i++) {
    const pageIndex = Math.floor(i / perPage);
    const indexOnPage = i % perPage;
    const row = Math.floor(indexOnPage / cols);
    const col = indexOnPage % cols;
    placements.push({
      pageIndex,
      row,
      col,
      xMm: Math.round((marginXMm + col * (labelWidthMm + gapXMm)) * 100) / 100,
      yMm: Math.round((marginYMm + row * (labelHeightMm + gapYMm)) * 100) / 100,
      widthMm: labelWidthMm,
      heightMm: labelHeightMm,
    });
  }

  return {
    cols,
    rows,
    perPage,
    marginXMm,
    marginYMm,
    gapXMm,
    gapYMm,
    pageWidthMm,
    pageHeightMm,
    pageCount: Math.max(1, Math.ceil(totalLabels / perPage)),
    placements,
  };
}

export function expandPrintableLabels(items: PrintableLabelItem[]): PrintableLabelItem[] {
  const out: PrintableLabelItem[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.min(200, Math.trunc(item.copies ?? 1)));
    for (let i = 0; i < copies; i++) {
      out.push({ ...item, copies: 1 });
    }
  }
  return out;
}

export function variantsToPrintableLabels(
  variants: InvVariant[],
  copiesByVariantId?: Record<string, number>
): PrintableLabelItem[] {
  return variants.map((v) => ({
    variantId: v.id,
    modelName: v.modelName,
    brand: v.brand,
    colorName: v.colorName,
    barcode: v.barcode,
    sku: v.sku,
    price: v.price,
    copies: copiesByVariantId?.[v.id] ?? 1,
  }));
}

/**
 * Formats the dynamic product name printed on the Minimal Luxury label (e.g. "MIDO BLACK").
 * Combines brand + color cleanly without duplicating repeated words, falling back to modelName / sku.
 */
export function formatLabelProductName(item: Pick<PrintableLabelItem, 'brand' | 'colorName' | 'modelName' | 'sku'>): string {
  const brand = String(item.brand || '').trim();
  const color = String(item.colorName || '').trim();
  const model = String(item.modelName || '').trim();
  const sku = String(item.sku || '').trim();

  if (brand && color) {
    const brandLower = brand.toLowerCase();
    const colorLower = color.toLowerCase();
    if (brandLower.includes(colorLower)) return brand;
    if (colorLower.includes(brandLower)) return color;
    return `${brand} ${color}`;
  }
  return brand || color || model || sku || 'MIDO OPTICS';
}

/** Returns the existing product code (or explicit qrPayload) for QR encoding without mutating database records. */
export function resolveLabelQrPayload(
  item: Pick<PrintableLabelItem, 'barcode' | 'sku' | 'qrPayload'>
): string {
  const explicit = String(item.qrPayload || '').trim();
  if (explicit) return explicit;
  return String(item.barcode || item.sku || '').trim();
}

export function formatLabelPriceParts(price?: number): { amount: string; currency: string; full: string } {
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
    return { amount: '', currency: '', full: '' };
  }
  const hasDecimals = Math.round(price * 100) % 100 !== 0;
  const amount = price.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
  return { amount, currency: 'EGP', full: `${amount} EGP` };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  preferredSize: number,
  minSize: number,
  weight = 700,
  family = '"Cairo", "Segoe UI", Arial, sans-serif'
): number {
  let size = preferredSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 0.75;
  }
  const finalSize = Math.max(minSize, size);
  ctx.font = `${weight} ${finalSize}px ${family}`;
  return finalSize;
}

/** Splits a product name into at most 2 balanced lines when it won't read cleanly on a single line. */
export function splitProductNameLines(
  brand: string | undefined,
  colorName: string | undefined,
  fullName: string,
  isSingleLineTooTight: boolean
): string[] {
  const b = String(brand || '').trim();
  const c = String(colorName || '').trim();
  if (!isSingleLineTooTight) return [fullName];

  if (b && c && !b.toLowerCase().includes(c.toLowerCase()) && !c.toLowerCase().includes(b.toLowerCase())) {
    return [b, c];
  }

  const words = fullName.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const mid = Math.ceil(words.length / 2);
    return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
  }
  return [fullName];
}

export interface QrLabelLayout {
  isPortrait?: boolean;
  isExact40x26?: boolean;
  qrSize: number;
  qrX: number;
  qrY: number;
  dividerX?: number;
  dividerY?: number;
  textX: number;
  textCenterX: number;
  textWidth: number;
  brandY: number;
  colorY: number;
  priceY: number;
  codeY: number;
  footerRuleY?: number;
  footerY?: number;
}

/**
 * Computes QR label layout:
 * - Exact 40×26 mm Minimal Luxury spec (when dimensions match 40×26 mm):
 *   20×20 mm square QR on LEFT + right column stacked vertically (Product Name → Price → MIDO OPTICS/MO)
 * - Other landscape sizes (e.g. 50×30 mm, 40×20 mm): large square QR on LEFT, stacked details on RIGHT
 * - Portrait (height > width, e.g. 40×60 mm): centered QR on TOP, details stacked BELOW
 */
export function computeQrLabelLayout(
  widthPx: number,
  heightPx: number,
  options?: { widthMm?: number; heightMm?: number; qrSizeMm?: number; borderInsetMm?: number }
): QrLabelLayout {
  if (heightPx > widthPx) {
    const padX =
      options?.borderInsetMm != null && options?.widthMm
        ? Math.max(12, Math.round(((options.borderInsetMm + 1.2) / options.widthMm) * widthPx))
        : Math.max(16, Math.round(widthPx * 0.05));
    const padY = Math.max(16, Math.round(heightPx * 0.035));
    const maxQrW = Math.max(96, widthPx - padX * 2);
    const maxQrH = Math.max(96, Math.round(heightPx * 0.52));
    const desiredQrPx =
      options?.qrSizeMm != null && options?.widthMm
        ? Math.round(options.qrSizeMm * (widthPx / options.widthMm))
        : Math.min(maxQrW, maxQrH);
    const qrSize = Math.max(96, Math.min(desiredQrPx, maxQrW, maxQrH));
    const qrX = Math.round((widthPx - qrSize) / 2);
    const qrY = padY;

    const gap = Math.max(10, Math.round(heightPx * 0.018));
    const dividerY = qrY + qrSize + gap;
    const textAreaTop = dividerY + gap;
    const textAreaBottom = heightPx - padY;
    const textAreaH = Math.max(100, textAreaBottom - textAreaTop);
    const textWidth = Math.max(80, widthPx - padX * 2);

    return {
      isPortrait: true,
      isExact40x26: false,
      qrSize,
      qrX,
      qrY,
      textX: padX,
      textCenterX: Math.round(widthPx / 2),
      textWidth,
      dividerY,
      brandY: Math.round(textAreaTop + textAreaH * 0.165),
      colorY: Math.round(textAreaTop + textAreaH * 0.29),
      priceY: Math.round(textAreaTop + textAreaH * 0.48),
      codeY: Math.round(textAreaTop + textAreaH * 0.9),
      footerRuleY: Math.round(textAreaTop + textAreaH * 0.66),
      footerY: Math.round(textAreaTop + textAreaH * 0.78),
    };
  }

  const exact40x26 =
    options?.widthMm != null && options?.heightMm != null
      ? isExact40x26Label(options.widthMm, options.heightMm)
      : false;

  if (exact40x26) {
    const pxPerMmX = widthPx / MIDO_QR_LABEL_SPEC.widthMm;
    const pxPerMmY = heightPx / MIDO_QR_LABEL_SPEC.heightMm;
    const pxPerMmMin = Math.min(pxPerMmX, pxPerMmY);
    const maxSafeQrMm = getMaxDrawableLabelQrMm(
      MIDO_QR_LABEL_SPEC.widthMm,
      MIDO_QR_LABEL_SPEC.heightMm,
      options?.borderInsetMm ?? MIDO_QR_LABEL_SPEC.borderInsetMm
    );
    const effectiveQrMm =
      options?.qrSizeMm != null
        ? Math.max(6, Math.min(options.qrSizeMm, maxSafeQrMm))
        : MIDO_QR_LABEL_SPEC.qrSizeMm;
    const isDefaultQr = Math.abs(effectiveQrMm - MIDO_QR_LABEL_SPEC.qrSizeMm) < 0.05;
    const qrSize = Math.round(effectiveQrMm * pxPerMmMin);
    const insetMm = options?.borderInsetMm ?? MIDO_QR_LABEL_SPEC.borderInsetMm;
    const qrX = isDefaultQr
      ? Math.round(MIDO_QR_LABEL_SPEC.qrXMm * pxPerMmX)
      : Math.round((insetMm + 0.9) * pxPerMmX);
    const qrY = Math.round((heightPx - qrSize) / 2);
    const dividerX = isDefaultQr
      ? Math.round(MIDO_QR_LABEL_SPEC.dividerXMm * pxPerMmX)
      : Math.round(qrX + qrSize + 0.8 * pxPerMmX);
    const textX = isDefaultQr
      ? Math.round(MIDO_QR_LABEL_SPEC.textXMm * pxPerMmX)
      : Math.round(dividerX + 1.0 * pxPerMmX);
    const rightPadPx = Math.round(Math.max(1.2, insetMm + 1.0) * pxPerMmX);
    const textWidth = isDefaultQr
      ? Math.round(MIDO_QR_LABEL_SPEC.textWidthMm * pxPerMmX)
      : Math.max(64, widthPx - textX - rightPadPx);
    const textCenterX = isDefaultQr
      ? Math.round(MIDO_QR_LABEL_SPEC.textCenterXMm * pxPerMmX)
      : Math.round(textX + textWidth / 2);
    const nameY = Math.round(MIDO_QR_LABEL_SPEC.nameCenterYMm * pxPerMmY);
    const priceY = Math.round(MIDO_QR_LABEL_SPEC.priceCenterYMm * pxPerMmY);
    const footerRuleY = Math.round(MIDO_QR_LABEL_SPEC.footerRuleYMm * pxPerMmY);
    const footerY = Math.round(MIDO_QR_LABEL_SPEC.footerCenterYMm * pxPerMmY);
    const codeY = Math.round(MIDO_QR_LABEL_SPEC.codeCenterYMm * pxPerMmY);

    return {
      isPortrait: false,
      isExact40x26: true,
      qrSize,
      qrX,
      qrY,
      dividerX,
      textX,
      textCenterX,
      textWidth,
      brandY: nameY,
      colorY: Math.round((nameY + priceY) / 2),
      priceY,
      codeY,
      footerRuleY,
      footerY,
    };
  }

  const padX =
    options?.borderInsetMm != null && options?.widthMm
      ? Math.max(8, Math.round(((options.borderInsetMm + 1.0) / options.widthMm) * widthPx))
      : Math.max(8, Math.round(widthPx * 0.04));
  const padY = Math.max(6, Math.round(heightPx * 0.065));
  const qrMaxH = Math.max(96, heightPx - padY * 2);
  const qrMaxW = Math.max(96, Math.round(widthPx * 0.56));
  const desiredQrPx =
    options?.qrSizeMm != null && options?.widthMm && options?.heightMm
      ? Math.round(options.qrSizeMm * Math.min(widthPx / options.widthMm, heightPx / options.heightMm))
      : Math.min(qrMaxH, qrMaxW);
  const qrSize = Math.max(96, Math.min(desiredQrPx, qrMaxH, qrMaxW));
  const qrX = padX;
  const qrY = Math.round((heightPx - qrSize) / 2);

  const gap = Math.max(8, Math.round(widthPx * 0.032));
  const textX = qrX + qrSize + gap;
  const rightPad = padX;
  const textWidth = Math.max(64, widthPx - textX - rightPad);
  const textCenterX = textX + Math.round(textWidth / 2);
  const dividerX = Math.round((qrX + qrSize + textX) / 2);

  return {
    isPortrait: false,
    isExact40x26: false,
    qrSize,
    qrX,
    qrY,
    dividerX,
    textX,
    textCenterX,
    textWidth,
    brandY: Math.round(heightPx * 0.21),
    colorY: Math.round(heightPx * 0.33),
    priceY: Math.round(heightPx * 0.485),
    codeY: Math.round(heightPx * 0.86),
    footerRuleY: Math.round(heightPx * 0.645),
    footerY: Math.round(heightPx * 0.75),
  };
}

/**
 * Renders a razor-sharp, pure black-on-white Minimal Luxury MIDO OPTICS QR label canvas
 * ready for thermal printing (203/300/600 DPI) or lossless A4 PDF export.
 */
export function renderQrLabelCanvas(
  item: PrintableLabelItem,
  widthMm: number,
  heightMm: number,
  options?: {
    showPrice?: boolean;
    footerStyle?: LabelFooterStyle;
    themeId?: QrLabelThemeId;
    qrSizeMm?: number;
    borderInsetMm?: number;
    textScalePct?: number;
    pxPerMm?: number;
  }
): HTMLCanvasElement {
  const showPrice = options?.showPrice ?? true;
  const footerStyle: LabelFooterStyle = options?.footerStyle ?? 'wordmark';
  const theme = getQrLabelTheme(options?.themeId);
  const textScale = Math.max(0.7, Math.min(1.4, (options?.textScalePct ?? 100) / 100));
  const basePxPerMm = Math.max(12, options?.pxPerMm ?? LABEL_PRINT_PX_PER_MM);
  const effectivePxPerMm = Math.max(
    basePxPerMm,
    400 / Math.max(1, widthMm),
    240 / Math.max(1, heightMm)
  );
  const widthPx = Math.round(widthMm * effectivePxPerMm);
  const heightPx = Math.round(heightMm * effectivePxPerMm);
  const mmX = (v: number) => (v / widthMm) * widthPx;
  const mmY = (v: number) => (v / heightMm) * heightPx;
  const mmMin = (v: number) => v * Math.min(widthPx / widthMm, heightPx / heightMm);

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (item.lensCard) {
    renderLensCardCanvas(ctx, item, widthPx, heightPx, widthMm, heightMm, {
      qrSizeMm: options?.qrSizeMm,
      borderInsetMm: options?.borderInsetMm,
      textScale,
    });
    return canvas;
  }

  // 1. Label background (QR area always keeps a pure #FFFFFF quiet zone below)
  ctx.fillStyle = theme.cardBg;
  ctx.fillRect(0, 0, widthPx, heightPx);

  const isExact = isExact40x26Label(widthMm, heightMm);
  const borderInset =
    options?.borderInsetMm != null
      ? Math.max(0, Math.min(8, options.borderInsetMm))
      : isExact
      ? MIDO_QR_LABEL_SPEC.borderInsetMm
      : Math.max(0.7, Math.min(1.4, Math.min(widthMm, heightMm) * 0.032));
  const borderRadius = isExact
    ? MIDO_QR_LABEL_SPEC.borderRadiusMm
    : Math.max(0.6, Math.min(1.6, Math.min(widthMm, heightMm) * 0.032));
  const borderWidth = isExact
    ? MIDO_QR_LABEL_SPEC.borderWidthMm
    : Math.max(0.22, Math.min(0.4, Math.min(widthMm, heightMm) * 0.011));

  // 2. Outer frame wrapping the entire label (+ optional subtle luxury inner frame)
  ctx.save();
  drawRoundedRectPath(
    ctx,
    mmX(borderInset),
    mmY(borderInset),
    widthPx - mmX(borderInset * 2),
    heightPx - mmY(borderInset * 2),
    mmMin(borderRadius)
  );
  ctx.strokeStyle = theme.borderOuter;
  ctx.lineWidth = Math.max(1.5, mmMin(borderWidth));
  ctx.stroke();
  if (theme.borderInner) {
    const innerInset = borderInset + 0.55;
    drawRoundedRectPath(
      ctx,
      mmX(innerInset),
      mmY(innerInset),
      widthPx - mmX(innerInset * 2),
      heightPx - mmY(innerInset * 2),
      mmMin(Math.max(0.3, borderRadius - 0.25))
    );
    ctx.strokeStyle = theme.borderInner;
    ctx.lineWidth = Math.max(0.9, mmMin(0.12));
    ctx.stroke();
  }
  ctx.restore();

  const layout = computeQrLabelLayout(widthPx, heightPx, {
    widthMm,
    heightMm,
    qrSizeMm: options?.qrSizeMm,
    borderInsetMm: borderInset,
  });
  const isPortrait = Boolean(layout.isPortrait);
  const qrPayload = resolveLabelQrPayload(item);

  // 3. Left square pure black-on-white QR code (strictly square, zero distortion, full quiet zone)
  if (qrPayload) {
    const qrCanvas = document.createElement('canvas');
    // ISO 4-module white quiet zone keeps mobile cameras & 2D scanners locking instantly.
    renderQrCodeToCanvas(qrCanvas, qrPayload, { size: layout.qrSize, margin: 4 });
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(layout.qrX, layout.qrY, layout.qrSize, layout.qrSize);
    ctx.drawImage(qrCanvas, layout.qrX, layout.qrY, layout.qrSize, layout.qrSize);
    ctx.restore();
  }

  // 4. Subtle crisp divider strictly outside the QR quiet zone
  ctx.save();
  ctx.strokeStyle = theme.dividerColor;
  ctx.lineWidth = Math.max(1, mmMin(isExact ? MIDO_QR_LABEL_SPEC.dividerWidthMm : 0.16));
  ctx.beginPath();
  if (isPortrait && layout.dividerY) {
    ctx.moveTo(mmX(borderInset + 2), layout.dividerY);
    ctx.lineTo(widthPx - mmX(borderInset + 2), layout.dividerY);
  } else {
    const dx = layout.dividerX ?? Math.round((layout.qrX + layout.qrSize + layout.textX) / 2);
    const dyTop = isExact ? mmY(MIDO_QR_LABEL_SPEC.dividerTopMm) : Math.round(heightPx * 0.14);
    const dyBot = isExact ? mmY(MIDO_QR_LABEL_SPEC.dividerBottomMm) : Math.round(heightPx * 0.86);
    ctx.moveTo(dx, dyTop);
    ctx.lineTo(dx, dyBot);
  }
  ctx.stroke();
  ctx.restore();

  // 5. Right section (or bottom section for portrait): Luxury theme typography
  const rawName = formatLabelProductName(item);
  const isNameArabic = /[\u0600-\u06FF]/.test(rawName);
  const displayName = isNameArabic ? rawName : rawName.toUpperCase();
  const priceParts = formatLabelPriceParts(item.price);

  const availW = layout.textWidth;
  const centerX = layout.textCenterX;
  const refScale = (isPortrait ? Math.round(widthPx * 0.62) : heightPx) * textScale;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.nameColor;

  // (a) Product Name — always place color (e.g. BLACK) on a new row beneath the brand name
  const bClean = String(item.brand || '').trim();
  const cClean = String(item.colorName || '').trim();
  const hasDistinctBrandAndColor = Boolean(
    bClean &&
      cClean &&
      !bClean.toLowerCase().includes(cClean.toLowerCase()) &&
      !cClean.toLowerCase().includes(bClean.toLowerCase())
  );
  const preferredNamePx = (isExact ? mmMin(2.4) : Math.round(refScale * 0.115)) * (isExact ? textScale : 1);
  const minSingleLinePx = isExact ? mmMin(1.7) : Math.round(refScale * 0.082);
  ctx.font = `800 ${preferredNamePx}px "Cairo", "Segoe UI", Arial, sans-serif`;
  const singleFits = ctx.measureText(displayName).width <= availW;
  const nameLines = splitProductNameLines(
    item.brand,
    item.colorName,
    displayName,
    hasDistinctBrandAndColor || (!singleFits && displayName.length > 10)
  );

  if (nameLines.length === 1) {
    ctx.direction = isNameArabic ? 'rtl' : 'ltr';
    fitCanvasText(
      ctx,
      nameLines[0],
      availW,
      preferredNamePx,
      Math.max(10, minSingleLinePx * 0.82),
      800,
      '"Cairo", "Segoe UI", Arial, sans-serif'
    );
    ctx.fillText(nameLines[0], centerX, layout.brandY, availW);
  } else {
    const line1 = isNameArabic ? nameLines[0] : nameLines[0].toUpperCase();
    const line2 = isNameArabic ? nameLines[1] : nameLines[1].toUpperCase();
    const f1 = fitCanvasText(
      ctx,
      line1,
      availW,
      isExact ? mmMin(2.25) : Math.round(refScale * 0.105),
      Math.max(9, mmMin(1.35)),
      800,
      '"Cairo", "Segoe UI", Arial, sans-serif'
    );
    const f2 = fitCanvasText(
      ctx,
      line2,
      availW,
      isExact ? mmMin(2.1) : Math.round(refScale * 0.095),
      Math.max(9, mmMin(1.28)),
      700,
      '"Cairo", "Segoe UI", Arial, sans-serif'
    );
    const lineGap = Math.max(f1, f2) * 1.18;
    const topY = layout.brandY - lineGap * 0.45;
    ctx.direction = /[\u0600-\u06FF]/.test(line1) ? 'rtl' : 'ltr';
    ctx.font = `800 ${f1}px "Cairo", "Segoe UI", Arial, sans-serif`;
    ctx.fillText(line1, centerX, topY, availW);
    ctx.direction = /[\u0600-\u06FF]/.test(line2) ? 'rtl' : 'ltr';
    ctx.font = `700 ${f2}px "Cairo", "Segoe UI", Arial, sans-serif`;
    ctx.fillText(line2, centerX, topY + lineGap, availW);
  }

  // (b) Selling Price OR custom single-line badge (e.g. signed lens powers "-1.25 / -0.50")
  const customBadgeText = String(item.badgeText || '').trim();
  const hasCenterSlot = showPrice && Boolean(customBadgeText || priceParts.amount);
  if (hasCenterSlot) {
    ctx.direction = 'ltr';
    const isFramedPrice = theme.priceStyle === 'band' || theme.priceStyle === 'pill';
    const priceAvailW = isFramedPrice ? availW * 0.88 : availW;
    const primaryText = customBadgeText || priceParts.amount;
    const secondaryText = customBadgeText ? '' : priceParts.currency;
    const amtTarget =
      (isExact
        ? mmMin(isFramedPrice ? (customBadgeText ? 2.65 : 2.95) : customBadgeText ? 2.95 : 3.45)
        : Math.round(
            refScale * (isFramedPrice ? (customBadgeText ? 0.132 : 0.145) : customBadgeText ? 0.145 : 0.165)
          )) * (isExact ? textScale : 1);
    let amtSize = amtTarget;
    let curSize = amtSize * 0.56;
    const gapPx = secondaryText ? mmMin(0.42) : 0;

    while (amtSize > Math.max(10, mmMin(1.25))) {
      ctx.font = `900 ${amtSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
      const wAmt = ctx.measureText(primaryText).width;
      ctx.font = `800 ${curSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
      const wCur = secondaryText ? ctx.measureText(secondaryText).width : 0;
      if (wAmt + gapPx + wCur <= priceAvailW) break;
      amtSize *= 0.94;
      curSize = amtSize * 0.56;
    }

    ctx.font = `900 ${amtSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
    const finalAmtW = ctx.measureText(primaryText).width;
    ctx.font = `800 ${curSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
    const finalCurW = secondaryText ? ctx.measureText(secondaryText).width : 0;
    const totalW = finalAmtW + gapPx + finalCurW;
    const startX = centerX - totalW / 2;

    if (isFramedPrice && theme.priceBg) {
      const boxW = Math.min(availW, Math.max(totalW + mmMin(2.4), availW * 0.82));
      const boxH = isExact
        ? Math.max(amtSize * 1.5, mmMin(4.6))
        : isPortrait
        ? Math.min(Math.round(refScale * 0.24), Math.max(amtSize * 1.5, mmMin(5.2)))
        : Math.min(Math.round(heightPx * 0.175), Math.max(amtSize * 1.48, mmMin(4.5)));
      const boxX = centerX - boxW / 2;
      const boxY = layout.priceY - boxH / 2;
      const radius = theme.priceStyle === 'pill' ? boxH / 2 : mmMin(0.65);
      ctx.save();
      drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, radius);
      ctx.fillStyle = theme.priceBg;
      ctx.fill();
      if (theme.priceBorder) {
        ctx.strokeStyle = theme.priceBorder;
        ctx.lineWidth = Math.max(1, mmMin(0.16));
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.priceColor;
    ctx.font = `900 ${amtSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
    ctx.fillText(primaryText, startX, layout.priceY);
    if (secondaryText) {
      ctx.font = `800 ${curSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
      ctx.fillText(secondaryText, startX + finalAmtW + gapPx, layout.priceY + amtSize * 0.08);
    }
    ctx.restore();
  }

  // (c) Minimal hairline separator above bottom brand mark
  const ruleY = layout.footerRuleY ?? Math.round(heightPx * 0.65);
  const ruleHalfW = isExact
    ? mmX(MIDO_QR_LABEL_SPEC.footerRuleHalfWidthMm)
    : Math.round(availW * 0.34);
  ctx.save();
  ctx.strokeStyle = theme.footerRuleColor;
  ctx.lineWidth = Math.max(1, mmMin(0.14));
  ctx.beginPath();
  ctx.moveTo(centerX - ruleHalfW, ruleY);
  ctx.lineTo(centerX + ruleHalfW, ruleY);
  ctx.stroke();
  ctx.restore();

  // (d) Bottom Identity: MIDO OPTICS wordmark OR minimal MO monogram
  const displayCodeText = item.hideCodeText ? '' : String(item.codeText || qrPayload).trim();
  const hasQrText = Boolean(displayCodeText);
  const baseFooterY = layout.footerY ?? Math.round(heightPx * 0.73);
  const footerY =
    isExact && footerStyle === 'monogram' && hasQrText
      ? mmY(18.55)
      : isExact && !hasQrText
      ? mmY(20.1)
      : isPortrait && footerStyle === 'monogram' && hasQrText
      ? baseFooterY - Math.round(refScale * 0.03)
      : baseFooterY;
  ctx.direction = 'ltr';
  ctx.fillStyle = theme.footerColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (footerStyle === 'monogram') {
    const boxSize = isExact
      ? mmMin(hasQrText ? 3.5 : 4.8)
      : isPortrait && hasQrText
      ? Math.round(refScale * 0.14)
      : Math.round(refScale * (hasQrText ? 0.175 : 0.24));
    ctx.save();
    ctx.strokeStyle = theme.footerColor;
    ctx.lineWidth = Math.max(1.2, mmMin(0.18));
    drawRoundedRectPath(
      ctx,
      centerX - boxSize * 0.68,
      footerY - boxSize * 0.48,
      boxSize * 1.36,
      boxSize * 0.96,
      mmMin(0.4)
    );
    ctx.stroke();
    ctx.font = `700 ${boxSize * 0.56}px Georgia, "Times New Roman", serif`;
    ctx.fillText('MO', centerX, footerY + mmMin(0.06));
    ctx.restore();
  } else {
    const wordmark = 'MIDO OPTICS';
    const wordFont = isExact ? mmMin(hasQrText ? 1.62 : 1.78) : Math.round(refScale * (hasQrText ? 0.082 : 0.088));
    fitCanvasText(
      ctx,
      wordmark,
      availW,
      wordFont,
      Math.max(8, mmMin(1.0)),
      700,
      'Georgia, "Times New Roman", serif'
    );
    ctx.fillText(wordmark, centerX, footerY, availW);
  }

  // (e) QR code payload text directly beneath MIDO OPTICS / MO
  if (hasQrText) {
    const codeY = isExact
      ? mmY(footerStyle === 'monogram' ? 22.05 : 21.65)
      : Math.min(
          heightPx - mmY(borderInset + (theme.borderInner ? 1.35 : 0.95)),
          layout.codeY ?? Math.round(heightPx * 0.845)
        );
    const preferredCodePx = isExact
      ? mmMin(1.52) * Math.min(1.12, textScale)
      : Math.round(refScale * 0.082);
    ctx.save();
    ctx.direction = 'ltr';
    ctx.fillStyle = theme.nameColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitCanvasText(
      ctx,
      displayCodeText,
      availW,
      preferredCodePx,
      Math.max(8, mmMin(0.95)),
      700,
      '"JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, monospace'
    );
    ctx.fillText(displayCodeText, centerX, codeY, availW);
    ctx.restore();
  }

  return canvas;
}

/**
 * Renders the clean vertical lens QR sticker layout:
 * centered sheet name, blue lens-type subtitle (سالب / موجب / مختلط),
 * two side-by-side rounded SPH & CYL boxes, and a large centered QR code.
 * Adapts smoothly to landscape dimensions if the user overrides width/height.
 */
function renderLensCardCanvas(
  ctx: CanvasRenderingContext2D,
  item: PrintableLabelItem,
  widthPx: number,
  heightPx: number,
  widthMm: number,
  heightMm: number,
  opts: {
    qrSizeMm?: number;
    borderInsetMm?: number;
    textScale: number;
  }
): void {
  const card = item.lensCard!;
  const mmX = (v: number) => (v / widthMm) * widthPx;
  const mmY = (v: number) => (v / heightMm) * heightPx;
  const mmMin = (v: number) => v * Math.min(widthPx / widthMm, heightPx / heightMm);
  const qrPayload = resolveLabelQrPayload(item);
  const fontFamily = '"Cairo", "Segoe UI", Arial, sans-serif';
  const textScale = opts.textScale;

  // Clean pure white sticker surface
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  const bgImage = getCachedLabelImageSync(card.backgroundImageUrl);
  const hasBg = Boolean(bgImage);

  const borderInset =
    opts.borderInsetMm != null && Number.isFinite(opts.borderInsetMm)
      ? Math.max(0, Math.min(8, opts.borderInsetMm))
      : 1.0;

  // Optional subtle outer border only when user sets a margin > 0
  const drawOuterBorder = () => {
    if (borderInset <= 0) return;
    const bx = mmX(Math.max(0.25, borderInset * 0.45));
    const by = mmY(Math.max(0.25, borderInset * 0.45));
    ctx.save();
    drawRoundedRectPath(ctx, bx, by, widthPx - bx * 2, heightPx - by * 2, mmMin(1.6));
    ctx.strokeStyle = hasBg ? 'rgba(203, 213, 225, 0.85)' : '#E2E8F0';
    ctx.lineWidth = Math.max(1, mmMin(0.18));
    ctx.stroke();
    ctx.restore();
  };

  const drawPowerPillBox = (
    x: number,
    y: number,
    w: number,
    h: number,
    prefix: string,
    value: string,
    maxFontPx: number
  ) => {
    ctx.save();
    drawRoundedRectPath(ctx, x, y, w, h, Math.min(h * 0.36, mmMin(2.0)));
    ctx.fillStyle = hasBg ? '#FFFFFF' : '#F8FAFC';
    if (hasBg) {
      ctx.shadowColor = 'rgba(15, 23, 42, 0.06)';
      ctx.shadowBlur = Math.max(2, mmMin(0.7));
      ctx.shadowOffsetY = Math.max(1, mmMin(0.2));
    }
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = Math.max(1, mmMin(0.18));
    ctx.stroke();

    const innerPad = Math.max(6, w * 0.08);
    const maxW = Math.max(12, w - innerPad * 2);
    const fullText = `${prefix} ${value}`;
    const size = fitCanvasText(
      ctx,
      fullText,
      maxW,
      maxFontPx,
      Math.max(8, mmMin(1.05)),
      800,
      fontFamily
    );
    ctx.direction = 'ltr';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    ctx.font = `700 ${size}px ${fontFamily}`;
    const prefixW = ctx.measureText(`${prefix} `).width;
    ctx.font = `800 ${size}px ${fontFamily}`;
    const valW = ctx.measureText(value).width;
    const totalW = prefixW + valW;
    const startX = x + (w - totalW) / 2;
    const centerY = y + h / 2 + size * 0.03;

    ctx.fillStyle = '#475569';
    ctx.font = `700 ${size}px ${fontFamily}`;
    ctx.fillText(`${prefix} `, startX, centerY);

    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${size}px ${fontFamily}`;
    ctx.fillText(value, startX + prefixW, centerY);
    ctx.restore();
  };

  /**
   * Renders an iOS-26 Liquid Glass backing plate behind QR codes on artwork stickers:
   * frosted/refracted backdrop capture, pearl-translucent glaze (high contrast for instant scanning),
   * cool/warm chromatic dispersion edge bounce, glossy top specular sheen, and crisp glass rim.
   */
  const drawLiquidGlassQrBacking = (
    cardX: number,
    cardY: number,
    cardSide: number,
    cardRadius: number
  ) => {
    // 1. Sample & frost the exact artwork pixels behind the card (downscale/upscale works identically in all browsers)
    let frostedCanvas: HTMLCanvasElement | null = null;
    try {
      const sampleW = Math.max(16, Math.min(34, Math.round(cardSide / 14)));
      const sampleH = Math.max(16, Math.min(34, Math.round(cardSide / 14)));
      const padSrc = Math.max(2, Math.round(cardSide * 0.04));
      const sx = Math.max(0, cardX - padSrc);
      const sy = Math.max(0, cardY - padSrc);
      const sw = Math.min(widthPx - sx, cardSide + padSrc * 2);
      const sh = Math.min(heightPx - sy, cardSide + padSrc * 2);
      if (sw > 4 && sh > 4) {
        const tiny = document.createElement('canvas');
        tiny.width = sampleW;
        tiny.height = sampleH;
        const tCtx = tiny.getContext('2d');
        if (tCtx) {
          tCtx.imageSmoothingEnabled = true;
          tCtx.imageSmoothingQuality = 'high';
          tCtx.drawImage(ctx.canvas, sx, sy, sw, sh, 0, 0, sampleW, sampleH);
          // Second soft pass smooths edges into a silky Gaussian-like frost
          const smooth = document.createElement('canvas');
          smooth.width = Math.max(12, Math.round(sampleW * 0.62));
          smooth.height = Math.max(12, Math.round(sampleH * 0.62));
          const sCtx = smooth.getContext('2d');
          if (sCtx) {
            sCtx.imageSmoothingEnabled = true;
            sCtx.imageSmoothingQuality = 'high';
            sCtx.drawImage(tiny, 0, 0, smooth.width, smooth.height);
            frostedCanvas = smooth;
          } else {
            frostedCanvas = tiny;
          }
        }
      }
    } catch {
      frostedCanvas = null;
    }

    // 2. Soft cool-tinted floating glass drop shadow outside the rounded plate
    ctx.save();
    drawRoundedRectPath(ctx, cardX, cardY, cardSide, cardSide, cardRadius);
    ctx.shadowColor = 'rgba(16, 42, 90, 0.20)';
    ctx.shadowBlur = Math.max(8, mmMin(2.4));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(2, mmMin(0.75));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();
    ctx.restore();

    // 3. Clipped optical glass interior
    ctx.save();
    drawRoundedRectPath(ctx, cardX, cardY, cardSide, cardSide, cardRadius);
    ctx.clip();

    if (frostedCanvas) {
      // Slight magnification (1.07x) emulates convex liquid-glass edge refraction
      const zoom = 1.07;
      const drawW = cardSide * zoom;
      const drawH = cardSide * zoom;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        frostedCanvas,
        cardX - (drawW - cardSide) / 2,
        cardY - (drawH - cardSide) / 2,
        drawW,
        drawH
      );
    }

    // Translucent pearl veil: shows frosted art underneath while preserving instant QR scan contrast
    const veilGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardSide, cardY + cardSide);
    veilGrad.addColorStop(0, 'rgba(255, 255, 255, 0.64)');
    veilGrad.addColorStop(0.45, 'rgba(238, 246, 255, 0.42)');
    veilGrad.addColorStop(1, 'rgba(255, 255, 255, 0.56)');
    ctx.fillStyle = veilGrad;
    ctx.fillRect(cardX, cardY, cardSide, cardSide);

    // Chromatic dispersion bounce (cool sky-blue left/top-right, warm amber bottom-left/right)
    const coolGlow = ctx.createRadialGradient(
      cardX + cardSide * 0.94,
      cardY + cardSide * 0.08,
      cardSide * 0.02,
      cardX + cardSide * 0.94,
      cardY + cardSide * 0.08,
      cardSide * 0.68
    );
    coolGlow.addColorStop(0, 'rgba(82, 174, 255, 0.30)');
    coolGlow.addColorStop(1, 'rgba(82, 174, 255, 0)');
    ctx.fillStyle = coolGlow;
    ctx.fillRect(cardX, cardY, cardSide, cardSide);

    const warmGlow = ctx.createRadialGradient(
      cardX + cardSide * 0.08,
      cardY + cardSide * 0.94,
      cardSide * 0.02,
      cardX + cardSide * 0.08,
      cardY + cardSide * 0.94,
      cardSide * 0.62
    );
    warmGlow.addColorStop(0, 'rgba(255, 194, 118, 0.22)');
    warmGlow.addColorStop(1, 'rgba(255, 194, 118, 0)');
    ctx.fillStyle = warmGlow;
    ctx.fillRect(cardX, cardY, cardSide, cardSide);

    const coolRimGlow = ctx.createRadialGradient(
      cardX + cardSide * 0.04,
      cardY + cardSide * 0.18,
      cardSide * 0.01,
      cardX + cardSide * 0.04,
      cardY + cardSide * 0.18,
      cardSide * 0.45
    );
    coolRimGlow.addColorStop(0, 'rgba(130, 200, 255, 0.24)');
    coolRimGlow.addColorStop(1, 'rgba(130, 200, 255, 0)');
    ctx.fillStyle = coolRimGlow;
    ctx.fillRect(cardX, cardY, cardSide, cardSide);

    // Top curved liquid specular sheen ribbon
    const sheenGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardSide * 0.46);
    sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
    sheenGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.12)');
    sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.beginPath();
    ctx.moveTo(cardX, cardY);
    ctx.lineTo(cardX + cardSide, cardY);
    ctx.lineTo(cardX + cardSide, cardY + cardSide * 0.28);
    ctx.quadraticCurveTo(
      cardX + cardSide * 0.5,
      cardY + cardSide * 0.44,
      cardX,
      cardY + cardSide * 0.34
    );
    ctx.closePath();
    ctx.fillStyle = sheenGrad;
    ctx.fill();

    // Inner bevel highlight (top luminous inset + cool/warm side refraction rim)
    const insetPad = Math.max(1.2, mmMin(0.28));
    drawRoundedRectPath(
      ctx,
      cardX + insetPad,
      cardY + insetPad,
      cardSide - insetPad * 2,
      cardSide - insetPad * 2,
      Math.max(2, cardRadius - insetPad)
    );
    const innerRimGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardSide, cardY + cardSide);
    innerRimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    innerRimGrad.addColorStop(0.35, 'rgba(120, 195, 255, 0.46)');
    innerRimGrad.addColorStop(0.68, 'rgba(255, 255, 255, 0.62)');
    innerRimGrad.addColorStop(1, 'rgba(255, 200, 130, 0.42)');
    ctx.strokeStyle = innerRimGrad;
    ctx.lineWidth = Math.max(1.4, mmMin(0.32));
    ctx.stroke();

    ctx.restore();

    // 4. Crisp outer optical glass edge stroke
    ctx.save();
    drawRoundedRectPath(ctx, cardX, cardY, cardSide, cardSide, cardRadius);
    const borderGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardSide, cardY + cardSide);
    borderGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    borderGrad.addColorStop(0.5, 'rgba(176, 212, 255, 0.72)');
    borderGrad.addColorStop(1, 'rgba(255, 255, 255, 0.92)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = Math.max(1.1, mmMin(0.22));
    ctx.stroke();
    ctx.restore();
  };

  const isPortraitLike = heightMm >= widthMm * 0.95;

  if (isPortraitLike) {
    const textPadX = mmX(Math.max(1.8, borderInset + 0.8));
    const innerW = widthPx - textPadX * 2;
    const centerX = widthPx / 2;
    const subText = card.sheetSubtitle.trim();

    const boxGap = mmX(1.6);
    const boxW = (innerW - boxGap) / 2;
    const boxH = Math.max(mmY(5.0), heightPx * 0.098);
    const boxY = subText ? heightPx * 0.205 : heightPx * 0.132;
    const boxMaxFont = mmMin(2.25) * textScale;

    // Draw background artwork cleanly beneath the header / pill zone
    if (bgImage) {
      const imgAspect = bgImage.naturalHeight / Math.max(1, bgImage.naturalWidth);
      const artW = widthPx;
      const artH = artW * imgAspect;
      const clipTop = Math.max(0, boxY + boxH - mmY(2.2));
      const desiredY = heightPx - artH;
      const drawY = desiredY >= clipTop ? desiredY : clipTop;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, clipTop, widthPx, heightPx - clipTop);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (desiredY < clipTop) {
        // Shorter sticker ratio (e.g. 40×50 or 40×40): top-aligned cover fit keeps headline crisp
        const availH = Math.max(1, heightPx - clipTop);
        const srcScale = Math.max(widthPx / bgImage.naturalWidth, availH / bgImage.naturalHeight);
        const drawScaledW = bgImage.naturalWidth * srcScale;
        const drawScaledH = bgImage.naturalHeight * srcScale;
        const drawX = (widthPx - drawScaledW) / 2;
        ctx.drawImage(bgImage, drawX, clipTop, drawScaledW, drawScaledH);
      } else {
        ctx.drawImage(bgImage, 0, drawY, artW, artH);
      }
      ctx.restore();

      // Gentle white top feather so header & pills blend seamlessly into the artwork
      const fadeEnd = Math.min(heightPx, boxY + boxH + mmY(2.0));
      const grad = ctx.createLinearGradient(0, clipTop, 0, fadeEnd);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.85)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(0, clipTop, widthPx, fadeEnd - clipTop);
      ctx.restore();
    }

    // 1. Sheet name at top center (e.g. "-B.N" / "Mix")
    const titleText = card.sheetTitle.trim() || 'Lens';
    const isTitleAr = /[\u0600-\u06FF]/.test(titleText);
    const titleY = subText ? heightPx * 0.085 : heightPx * 0.072;
    const titleMaxPx = mmMin(3.55) * textScale;
    ctx.save();
    ctx.direction = isTitleAr ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F172A';
    fitCanvasText(ctx, titleText, innerW, titleMaxPx, Math.max(10, mmMin(1.5)), 800, fontFamily);
    ctx.fillText(titleText, centerX, titleY, innerW);
    ctx.restore();

    // 2. Blue lens-type subtitle centered beneath title (when provided)
    if (subText) {
      const subY = heightPx * 0.148;
      const subMaxPx = mmMin(2.45) * textScale;
      ctx.save();
      ctx.direction = /[\u0600-\u06FF]/.test(subText) ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#2563EB';
      fitCanvasText(ctx, subText, innerW, subMaxPx, Math.max(9, mmMin(1.15)), 700, fontFamily);
      ctx.fillText(subText, centerX, subY, innerW);
      ctx.restore();
    }

    // 3. Side-by-side rounded SPH & CYL boxes
    drawPowerPillBox(textPadX, boxY, boxW, boxH, 'SPH:', card.sphValue, boxMaxFont);
    drawPowerPillBox(textPadX + boxW + boxGap, boxY, boxW, boxH, 'CYL:', card.cylValue, boxMaxFont);

    // 4. Square QR code: floating white rounded card on artwork, or margin-free max QR on white
    if (qrPayload) {
      if (hasBg) {
        const bottomGap = Math.max(mmY(1.8), heightPx * 0.056);
        const topLimit = boxY + boxH + mmY(1.4);
        const maxAvailH = Math.max(24, heightPx - topLimit - bottomGap);
        const maxAvailW = Math.max(24, widthPx - mmX(borderInset * 2 + 2.0));
        const maxCardSide = Math.min(maxAvailW, maxAvailH);
        const mockupCardSide = widthPx * 0.505;
        const hasExplicitQrSize =
          opts.qrSizeMm != null && Number.isFinite(opts.qrSizeMm);

        const targetCardSide = hasExplicitQrSize
          ? Math.min(maxCardSide, Math.max(mmMin(8), mmMin(opts.qrSizeMm!)))
          : Math.min(maxCardSide, mockupCardSide);
        const cardSide = Math.round(targetCardSide);
        const cardPad = Math.max(4, Math.round(cardSide * 0.052));
        const qrSize = Math.max(16, cardSide - cardPad * 2);
        const cardX = Math.round((widthPx - cardSide) / 2);
        const cardY = Math.round(heightPx - bottomGap - cardSide);
        const cardRadius = Math.max(6, Math.round(cardSide * 0.08));

        // Liquid Glass translucent frosted card backing over artwork
        drawLiquidGlassQrBacking(cardX, cardY, cardSide, cardRadius);

        const qrCanvas = document.createElement('canvas');
        renderQrCodeToCanvas(qrCanvas, qrPayload, {
          size: qrSize,
          margin: 0,
          background: 'transparent',
        });
        const qrX = cardX + Math.round((cardSide - qrSize) / 2);
        const qrY = cardY + Math.round((cardSide - qrSize) / 2);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
        ctx.restore();
      } else {
        const qrPadX = mmX(borderInset);
        const qrTopGap = mmY(borderInset > 0 ? Math.min(2.0, borderInset + 0.6) : 0.6);
        const qrTop = boxY + boxH + qrTopGap;
        const qrBottomPad = mmY(borderInset);
        const maxQrH = Math.max(24, heightPx - qrTop - qrBottomPad);
        const maxQrW = Math.max(24, widthPx - qrPadX * 2);
        const maxAllowedPx = Math.min(maxQrW, maxQrH);
        const requestedPx =
          opts.qrSizeMm != null && Number.isFinite(opts.qrSizeMm)
            ? Math.max(mmMin(6), mmMin(opts.qrSizeMm))
            : maxAllowedPx;
        const qrSize = Math.round(Math.min(maxAllowedPx, requestedPx));
        const qrX = Math.round((widthPx - qrSize) / 2);
        const qrY = Math.round(qrTop + (maxQrH - qrSize) / 2);

        const qrCanvas = document.createElement('canvas');
        renderQrCodeToCanvas(qrCanvas, qrPayload, { size: qrSize, margin: 0 });
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(qrX, qrY, qrSize, qrSize);
        ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
        ctx.restore();
      }
    }

    drawOuterBorder();
    return;
  }

  // Landscape responsive variant (if user selects 40×26 or 50×30)
  if (bgImage) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    const scale = Math.max(widthPx / bgImage.naturalWidth, heightPx / bgImage.naturalHeight);
    const drawW = bgImage.naturalWidth * scale;
    const drawH = bgImage.naturalHeight * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bgImage, (widthPx - drawW) / 2, (heightPx - drawH) / 2, drawW, drawH);
    ctx.restore();
  }

  const padX = mmX(Math.max(hasBg ? 1.2 : 0, borderInset));
  const padY = mmY(Math.max(hasBg ? 1.2 : 0, borderInset));
  const maxQrSide = Math.max(20, Math.min(heightPx - padY * 2, widthPx * (hasBg ? 0.52 : 0.58)));
  const requestedQrPx =
    opts.qrSizeMm != null && Number.isFinite(opts.qrSizeMm)
      ? Math.max(mmMin(6), mmMin(opts.qrSizeMm))
      : maxQrSide;
  const qrSize = Math.round(Math.min(maxQrSide, requestedQrPx));
  const qrX = Math.round(padX);
  const qrY = Math.round((heightPx - qrSize) / 2);

  if (qrPayload) {
    const qrCardPad = hasBg ? Math.max(3, Math.round(qrSize * 0.06)) : 0;
    const innerQrSize = Math.max(16, qrSize - qrCardPad * 2);
    const qrCanvas = document.createElement('canvas');
    renderQrCodeToCanvas(qrCanvas, qrPayload, {
      size: innerQrSize,
      margin: 0,
      background: hasBg ? 'transparent' : '#ffffff',
    });
    if (hasBg) {
      drawLiquidGlassQrBacking(qrX, qrY, qrSize, Math.max(4, mmMin(1.4)));
    } else {
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qrX, qrY, qrSize, qrSize);
      ctx.restore();
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, qrX + qrCardPad, qrY + qrCardPad, innerQrSize, innerQrSize);
    ctx.restore();
  }

  const infoX = qrX + qrSize + mmX(1.6);
  const infoW = Math.max(20, widthPx - infoX - padX);
  const infoCenterX = infoX + infoW / 2;

  const subText = card.sheetSubtitle.trim();
  const titleText = card.sheetTitle.trim() || 'Lens';
  ctx.save();
  ctx.direction = /[\u0600-\u06FF]/.test(titleText) ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0F172A';
  fitCanvasText(ctx, titleText, infoW, mmMin(2.7) * textScale, Math.max(9, mmMin(1.25)), 800, fontFamily);
  ctx.fillText(titleText, infoCenterX, subText ? heightPx * 0.22 : heightPx * 0.26, infoW);
  ctx.restore();

  if (subText) {
    ctx.save();
    ctx.direction = /[\u0600-\u06FF]/.test(subText) ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2563EB';
    fitCanvasText(ctx, subText, infoW, mmMin(2.0) * textScale, Math.max(8, mmMin(1.05)), 700, fontFamily);
    ctx.fillText(subText, infoCenterX, heightPx * 0.37, infoW);
    ctx.restore();
  }

  const boxH = Math.max(mmY(4.2), heightPx * 0.17);
  const boxGap = mmY(1.2);
  const sphY = subText ? heightPx * 0.49 : heightPx * 0.41;
  const cylY = sphY + boxH + boxGap;
  drawPowerPillBox(infoX, sphY, infoW, boxH, 'SPH:', card.sphValue, mmMin(1.9) * textScale);
  drawPowerPillBox(infoX, cylY, infoW, boxH, 'CYL:', card.cylValue, mmMin(1.9) * textScale);

  drawOuterBorder();
}

/** Lossless PNG data URL for crisp artifact-free QR modules in PDF export & preview. */
export function renderQrLabelDataUrl(
  item: PrintableLabelItem,
  widthMm: number,
  heightMm: number,
  options?: {
    showPrice?: boolean;
    footerStyle?: LabelFooterStyle;
    themeId?: QrLabelThemeId;
    qrSizeMm?: number;
    borderInsetMm?: number;
    textScalePct?: number;
    pxPerMm?: number;
  }
): string {
  if (typeof document === 'undefined') return '';
  const canvas = renderQrLabelCanvas(item, widthMm, heightMm, options);
  return canvas.toDataURL('image/png');
}

function drawPdfScaleCheckRuler(pdf: jsPDF, pageWidthMm: number, pageHeightMm: number): void {
  const barWidthMm = 50;
  const startX = (pageWidthMm - barWidthMm) / 2;
  const endX = startX + barWidthMm;
  const barY = pageHeightMm - 6.0;

  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.2);
  pdf.line(startX, barY, endX, barY);
  pdf.line(startX, barY - 1.3, startX, barY + 1.3);
  pdf.line(endX, barY - 1.3, endX, barY + 1.3);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Scale check: 50 mm (Print at 100% Actual Size)', pageWidthMm / 2, barY - 1.8, {
    align: 'center',
  });
}

export function renderQrLabelRotated90DataUrl(
  item: PrintableLabelItem,
  widthMm: number,
  heightMm: number,
  options?: {
    showPrice?: boolean;
    footerStyle?: LabelFooterStyle;
    themeId?: QrLabelThemeId;
    qrSizeMm?: number;
    borderInsetMm?: number;
    textScalePct?: number;
    pxPerMm?: number;
  }
): string {
  if (typeof document === 'undefined') return '';
  const srcCanvas = renderQrLabelCanvas(item, widthMm, heightMm, options);
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = srcCanvas.height;
  rotCanvas.height = srcCanvas.width;
  const rctx = rotCanvas.getContext('2d');
  if (!rctx) return '';
  rctx.imageSmoothingEnabled = false;
  rctx.translate(rotCanvas.width, 0);
  rctx.rotate(Math.PI / 2);
  rctx.drawImage(srcCanvas, 0, 0);
  return rotCanvas.toDataURL('image/png');
}

export function buildBarcodeLabelsPdf(params: {
  items: PrintableLabelItem[];
  preset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  showPrice?: boolean;
  footerStyle?: LabelFooterStyle;
  themeId?: QrLabelThemeId;
  qrSizeMm?: number;
  borderInsetMm?: number;
  textScalePct?: number;
  headerTitle?: string;
  filenamePrefix?: string;
  maxDensity?: boolean;
}): { pdf: jsPDF; filename: string; pageCount: number; labelCount: number } {
  const expanded = expandPrintableLabels(params.items);
  const dims = getLabelPresetDimensions(params.preset, params.labelWidthMm, params.labelHeightMm);
  const showPrice = params.showPrice ?? true;
  const footerStyle: LabelFooterStyle = params.footerStyle ?? 'wordmark';
  const themeId: QrLabelThemeId = params.themeId ?? 'minimal_black';
  const headerTitle = params.headerTitle || 'MIDO OPTICS — QR Product Labels';
  const filenamePrefix = params.filenamePrefix || 'mido-optics-qr-labels';
  const cache = new Map<string, string>();

  const getOrRenderPng = (item: PrintableLabelItem, rotated = false): string => {
    const key = [
      item.variantId,
      item.barcode,
      item.sku,
      item.brand || '',
      item.colorName,
      item.modelName,
      item.price ?? '',
      item.qrPayload || '',
      item.badgeText || '',
      item.codeText || '',
      item.hideCodeText ? 1 : 0,
      item.lensCard
        ? `${item.lensCard.sheetTitle}~${item.lensCard.sheetSubtitle}~${item.lensCard.sphValue}~${item.lensCard.cylValue}~${item.lensCard.backgroundImageUrl || ''}`
        : '',
      dims.widthMm,
      dims.heightMm,
      showPrice ? 1 : 0,
      footerStyle,
      themeId,
      params.qrSizeMm ?? '',
      params.borderInsetMm ?? '',
      params.textScalePct ?? '',
      rotated ? 'r90' : 'r0',
    ].join('|');
    const cached = cache.get(key);
    if (cached) return cached;
    const opts = {
      showPrice,
      footerStyle,
      themeId,
      qrSizeMm: params.qrSizeMm,
      borderInsetMm: params.borderInsetMm,
      textScalePct: params.textScalePct,
      pxPerMm: LABEL_PRINT_PX_PER_MM,
    };
    const url = rotated
      ? renderQrLabelRotated90DataUrl(item, dims.widthMm, dims.heightMm, opts)
      : renderQrLabelDataUrl(item, dims.widthMm, dims.heightMm, opts);
    cache.set(key, url);
    return url;
  };

  if (params.preset === 'a4_grid') {
    const pdf = new jsPDF({
      compress: true,
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const layout = computeA4GridLayout(expanded.length, dims.widthMm, dims.heightMm, {
      maxDensity: Boolean(params.maxDensity),
    });
    for (let p = 1; p < layout.pageCount; p++) {
      pdf.addPage('a4', 'portrait');
    }

    for (let p = 0; p < layout.pageCount; p++) {
      pdf.setPage(p + 1);
      if (!params.maxDensity || layout.marginYMm >= 6.5) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(params.maxDensity ? 6.2 : 7.2);
        pdf.setTextColor(30, 41, 59);
        const headerY = params.maxDensity ? Math.max(3.6, layout.marginYMm - 2.4) : 8.2;
        pdf.text(headerTitle, layout.marginXMm, headerY);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(params.maxDensity ? 5.6 : 6.2);
        pdf.setTextColor(100, 116, 139);
        pdf.text(
          `${dims.widthMm}×${dims.heightMm} mm · ${layout.perPage}/sheet · Actual Size 100% · Page ${p + 1}/${layout.pageCount}`,
          layout.pageWidthMm - layout.marginXMm,
          headerY,
          { align: 'right' }
        );
      }
      if (!params.maxDensity || layout.marginYMm >= 7.0) {
        drawPdfScaleCheckRuler(pdf, layout.pageWidthMm, layout.pageHeightMm);
      }
    }

    expanded.forEach((item, index) => {
      const place = layout.placements[index];
      pdf.setPage(place.pageIndex + 1);
      const dataUrl = getOrRenderPng(item, Boolean(place.rotated));
      if (dataUrl) {
        pdf.addImage(
          dataUrl,
          'PNG',
          place.xMm,
          place.yMm,
          place.widthMm,
          place.heightMm,
          undefined,
          'FAST'
        );
      }
      if (params.maxDensity) {
        pdf.setDrawColor(203, 213, 225);
        pdf.setLineWidth(0.12);
        pdf.rect(place.xMm, place.yMm, place.widthMm, place.heightMm);
      }
    });

    return {
      pdf,
      filename: `${filenamePrefix}-${dims.widthMm}x${dims.heightMm}mm-a4-${new Date().toISOString().slice(0, 10)}.pdf`,
      pageCount: layout.pageCount,
      labelCount: expanded.length,
    };
  }

  // Thermal label printer: exact real-size 1 label per page (default 40 × 26 mm Landscape)
  const orientation = dims.widthMm >= dims.heightMm ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    compress: true,
    orientation,
    unit: 'mm',
    format: [dims.widthMm, dims.heightMm],
  });

  expanded.forEach((item, index) => {
    if (index > 0) {
      pdf.addPage([dims.widthMm, dims.heightMm], orientation);
    }
    const dataUrl = getOrRenderPng(item);
    if (dataUrl) {
      pdf.addImage(dataUrl, 'PNG', 0, 0, dims.widthMm, dims.heightMm, undefined, 'FAST');
    }
  });

  return {
    pdf,
    filename: `${filenamePrefix}-${dims.widthMm}x${dims.heightMm}mm-${new Date().toISOString().slice(0, 10)}.pdf`,
    pageCount: Math.max(1, expanded.length),
    labelCount: expanded.length,
  };
}

export function downloadBarcodeLabelsPdf(params: {
  items: PrintableLabelItem[];
  preset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  showPrice?: boolean;
  footerStyle?: LabelFooterStyle;
  themeId?: QrLabelThemeId;
  qrSizeMm?: number;
  borderInsetMm?: number;
  textScalePct?: number;
  headerTitle?: string;
  filenamePrefix?: string;
  maxDensity?: boolean;
}): { filename: string; pageCount: number; labelCount: number } {
  const built = buildBarcodeLabelsPdf(params);
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const blob = built.pdf.output('blob');
      if (blob instanceof Blob) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = built.filename;
        link.rel = 'noopener';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        window.setTimeout(() => link.remove(), 1000);
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return {
          filename: built.filename,
          pageCount: built.pageCount,
          labelCount: built.labelCount,
        };
      }
    } catch {
      // Fallback to jsPDF built-in save
    }
  }
  built.pdf.save(built.filename);
  return {
    filename: built.filename,
    pageCount: built.pageCount,
    labelCount: built.labelCount,
  };
}

export function openBarcodeLabelsPrintWindow(params: {
  items: PrintableLabelItem[];
  preset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  showPrice?: boolean;
  footerStyle?: LabelFooterStyle;
  themeId?: QrLabelThemeId;
  qrSizeMm?: number;
  borderInsetMm?: number;
  textScalePct?: number;
  headerTitle?: string;
  filenamePrefix?: string;
  maxDensity?: boolean;
}): boolean {
  const built = buildBarcodeLabelsPdf(params);
  const blobUrl = built.pdf.output('bloburl');
  const link = document.createElement('a');
  link.href = String(blobUrl);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
}
