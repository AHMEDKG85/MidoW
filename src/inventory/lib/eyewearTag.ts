import type { InvCategory, InvModel, InvVariant } from '../types';
import { normalizeSearchText, normalizeSku } from './search';

export type EyewearTagThemeId =
  | 'classic_gold'
  | 'modern_navy'
  | 'minimal_black'
  | 'sky_pearl'
  | 'ivory_editorial'
  | 'rose_glam'
  | 'kids_sky'
  | 'kids_pink';

export type EyewearTagOrientation =
  | 'front_bottom_upright' // Matches attached PDFs: Back 180° on top, Front upright on bottom
  | 'back_bottom_upright'; // Matches hand-drawn sketch: Front 180° on top, Back upright on bottom

export interface EyewearTagThemeSpec {
  id: EyewearTagThemeId;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  swatchPrimary: string;
  swatchAccent: string;
  // Back face styling
  backBg: string;
  backBorderOuter: string;
  backBorderInner: string;
  backCornerAccent: string;
  backCornerStyle: 'dots' | 'corners' | 'double';
  glassesFill: string;
  glassesStroke: string;
  glassesBridge: string;
  wordmarkColor: string;
  taglineColor: string;
  backDividerColor: string;
  // Front face styling
  frontBg: string;
  frontBorderOuter: string;
  frontBorderInner: string;
  qrCornerColor: string;
  brandColor: string;
  modelColor: string;
  colorTextColor: string;
  priceBg: string;
  priceBorder: string;
  priceTextColor: string;
  priceStyle: 'band' | 'pill';
  codeColor: string;
  // Bridge & fold styling
  bridgeBg: string;
  bridgeBorder: string;
  foldLineColor: string;
  // Optional special decorative motif for modern women's & playful kids themes
  backMotif?:
    | 'classic'
    | 'atelier_gold'
    | 'estate_obsidian'
    | 'metal_pearl'
    | 'royal_ivory'
    | 'mens_aviator'
    | 'women_chic'
    | 'kids_cars'
    | 'kids_flowers';
  // Category-specific bespoke glasses silhouette & edition identity
  frameSilhouette?: 'acetate_square' | 'estate_bold' | 'wire_round' | 'tr_oval' | 'aviator' | 'cateye' | 'kids_round';
  editionLabel?: string;
  backBgTop?: string;
  backBgBottom?: string;
  frontAccentBar?: string;
  backFrameStyle?: 'classic' | 'notched' | 'beveled' | 'pearl' | 'architectural' | 'arch' | 'playful';
}

export const EYEWEAR_TAG_THEMES: Record<EyewearTagThemeId, EyewearTagThemeSpec> = {
  classic_gold: {
    id: 'classic_gold',
    nameAr: 'ذهبي كلاسيك',
    nameEn: 'Classic Gold',
    descAr: 'هوية فاشون بلاستيك: عاجي دافئ وإطار ذهبي ملكي',
    descEn: 'Fashion Plastic: warm cream with gilded crest',
    swatchPrimary: '#FAF3E0',
    swatchAccent: '#B89242',
    backBg: '#FCF8EC',
    backBgTop: '#FFFEFA',
    backBgBottom: '#F5EAD0',
    backBorderOuter: '#B89242',
    backBorderInner: '#E4CE9B',
    backCornerAccent: '#A67F2D',
    backCornerStyle: 'dots',
    backMotif: 'atelier_gold',
    backFrameStyle: 'arch',
    frameSilhouette: 'acetate_square',
    editionLabel: 'FASHION PLASTIC',
    glassesFill: 'rgba(184, 146, 66, 0.2)',
    glassesStroke: '#8F6A20',
    glassesBridge: '#A67F2D',
    wordmarkColor: '#8A641B',
    taglineColor: '#69542C',
    backDividerColor: '#D6B97A',
    frontBg: '#FFFFFF',
    frontBorderOuter: '#B89242',
    frontBorderInner: '#E9D8B0',
    frontAccentBar: '#C5A059',
    qrCornerColor: '#A67F2D',
    brandColor: '#8A641B',
    modelColor: '#1E293B',
    colorTextColor: '#3B3022',
    priceBg: '#FAF5E8',
    priceBorder: '#B89242',
    priceTextColor: '#2B2010',
    priceStyle: 'band',
    codeColor: '#5B4E3B',
    bridgeBg: '#FEFCF5',
    bridgeBorder: '#D4BC85',
    foldLineColor: '#A67F2D',
  },
  modern_navy: {
    id: 'modern_navy',
    nameAr: 'كحلي مودرن',
    nameEn: 'Modern Navy',
    descAr: 'هوية شمس رجالي: كحلي سهرة مع أفياتور شامبين',
    descEn: "Men's Sunglasses: midnight navy & aviator gold",
    swatchPrimary: '#0E1D33',
    swatchAccent: '#D4AF5A',
    backBg: '#0D1B2F',
    backBgTop: '#162C4A',
    backBgBottom: '#081221',
    backBorderOuter: '#C9A75C',
    backBorderInner: '#5E5338',
    backCornerAccent: '#E2C680',
    backCornerStyle: 'corners',
    backMotif: 'mens_aviator',
    backFrameStyle: 'architectural',
    frameSilhouette: 'aviator',
    editionLabel: "MEN'S SUN",
    glassesFill: 'rgba(15, 23, 42, 0.45)',
    glassesStroke: '#E2C680',
    glassesBridge: '#C9A75C',
    wordmarkColor: '#F0DAA0',
    taglineColor: '#CBD5E1',
    backDividerColor: '#C9A75C',
    frontBg: '#FFFFFF',
    frontBorderOuter: '#172A45',
    frontBorderInner: '#C9A75C',
    frontAccentBar: '#172A45',
    qrCornerColor: '#172A45',
    brandColor: '#0D1B2F',
    modelColor: '#1E293B',
    colorTextColor: '#334155',
    priceBg: '#0E1D33',
    priceBorder: '#C9A75C',
    priceTextColor: '#FFFFFF',
    priceStyle: 'pill',
    codeColor: '#475569',
    bridgeBg: '#F8FAFC',
    bridgeBorder: '#94A3B8',
    foldLineColor: '#A68336',
  },
  minimal_black: {
    id: 'minimal_black',
    nameAr: 'أسود بوتيك',
    nameEn: 'Minimal Black',
    descAr: 'هوية فاشون إستيت: أسود أوبسيديان وحواف بوتيك ذهبية',
    descEn: 'Fashion Estate: obsidian matte & beveled gold',
    swatchPrimary: '#11141B',
    swatchAccent: '#DFC380',
    backBg: '#10131A',
    backBgTop: '#1D222D',
    backBgBottom: '#080A0F',
    backBorderOuter: '#DFC380',
    backBorderInner: '#464136',
    backCornerAccent: '#E7CFA0',
    backCornerStyle: 'double',
    backMotif: 'estate_obsidian',
    backFrameStyle: 'beveled',
    frameSilhouette: 'estate_bold',
    editionLabel: 'ESTATE EDITION',
    glassesFill: 'rgba(223, 195, 128, 0.16)',
    glassesStroke: '#E7CFA0',
    glassesBridge: '#C9A75C',
    wordmarkColor: '#F3E5BE',
    taglineColor: '#B1B7C4',
    backDividerColor: '#C9A75C',
    frontBg: '#FFFFFF',
    frontBorderOuter: '#161A22',
    frontBorderInner: '#C9A75C',
    frontAccentBar: '#161A22',
    qrCornerColor: '#161A22',
    brandColor: '#10131A',
    modelColor: '#1F2937',
    colorTextColor: '#4B5563',
    priceBg: '#11141B',
    priceBorder: '#DFC380',
    priceTextColor: '#FFFFFF',
    priceStyle: 'pill',
    codeColor: '#4B5563',
    bridgeBg: '#FAFAFA',
    bridgeBorder: '#9CA3AF',
    foldLineColor: '#9A7830',
  },
  sky_pearl: {
    id: 'sky_pearl',
    nameAr: 'لبني لؤلؤي',
    nameEn: 'Sky Pearl',
    descAr: 'هوية فاشون معدن: لؤلؤي نقي بإطار تيتانيوم رفيع',
    descEn: 'Fashion Metal: pearl sky & fine titanium wire',
    swatchPrimary: '#E3F3FE',
    swatchAccent: '#0369A1',
    backBg: '#F1F9FF',
    backBgTop: '#FFFFFF',
    backBgBottom: '#DFEFFC',
    backBorderOuter: '#0369A1',
    backBorderInner: '#C5A059',
    backCornerAccent: '#0284C7',
    backCornerStyle: 'dots',
    backMotif: 'metal_pearl',
    backFrameStyle: 'pearl',
    frameSilhouette: 'wire_round',
    editionLabel: 'METAL CRAFT',
    glassesFill: 'rgba(14, 165, 233, 0.14)',
    glassesStroke: '#0369A1',
    glassesBridge: '#0C4A6E',
    wordmarkColor: '#0C4A6E',
    taglineColor: '#5B5136',
    backDividerColor: '#7DD3FC',
    frontBg: '#FFFFFF',
    frontBorderOuter: '#0369A1',
    frontBorderInner: '#BAE6FD',
    frontAccentBar: '#0369A1',
    qrCornerColor: '#0369A1',
    brandColor: '#0C4A6E',
    modelColor: '#0F172A',
    colorTextColor: '#334155',
    priceBg: '#F0F9FF',
    priceBorder: '#0284C7',
    priceTextColor: '#0C4A6E',
    priceStyle: 'pill',
    codeColor: '#475569',
    bridgeBg: '#F8FCFF',
    bridgeBorder: '#93C5FD',
    foldLineColor: '#0369A1',
  },
  ivory_editorial: {
    id: 'ivory_editorial',
    nameAr: 'عاجي ملكي',
    nameEn: 'Ivory Editorial',
    descAr: 'هوية TR: ورق قطني عاجي مع إطار برونزي محفور',
    descEn: 'TR Flex: archival ivory & notched bronze frame',
    swatchPrimary: '#F8F0DD',
    swatchAccent: '#9A7028',
    backBg: '#FAF4E6',
    backBgTop: '#FFFCF4',
    backBgBottom: '#F1E4C6',
    backBorderOuter: '#8F6520',
    backBorderInner: '#D9C28E',
    backCornerAccent: '#8F6520',
    backCornerStyle: 'corners',
    backMotif: 'royal_ivory',
    backFrameStyle: 'notched',
    frameSilhouette: 'tr_oval',
    editionLabel: 'TR · FLEX SERIES',
    glassesFill: 'rgba(143, 101, 32, 0.12)',
    glassesStroke: '#7C5416',
    glassesBridge: '#9A7028',
    wordmarkColor: '#6F490F',
    taglineColor: '#634E2B',
    backDividerColor: '#CEB279',
    frontBg: '#FFFEFB',
    frontBorderOuter: '#8F6520',
    frontBorderInner: '#E5D3AD',
    frontAccentBar: '#9A7028',
    qrCornerColor: '#8F6520',
    brandColor: '#6F490F',
    modelColor: '#1E293B',
    colorTextColor: '#475569',
    priceBg: '#F8F0DC',
    priceBorder: '#A67E32',
    priceTextColor: '#442C07',
    priceStyle: 'band',
    codeColor: '#5C5242',
    bridgeBg: '#FBF7EE',
    bridgeBorder: '#CEB279',
    foldLineColor: '#8F6520',
  },
  rose_glam: {
    id: 'rose_glam',
    nameAr: 'روز حديث',
    nameEn: 'Rose Glam',
    descAr: 'هوية شمس حريمي: روز جولد ناعم وكات آي عصري',
    descEn: "Women's Sunglasses: rose gold & chic cat-eye",
    swatchPrimary: '#FCEEF1',
    swatchAccent: '#B76E79',
    backBg: '#FDF5F7',
    backBgTop: '#FFFBFD',
    backBgBottom: '#F7E2E7',
    backBorderOuter: '#B76E79',
    backBorderInner: '#E7C1C8',
    backCornerAccent: '#C07480',
    backCornerStyle: 'double',
    backFrameStyle: 'arch',
    frameSilhouette: 'cateye',
    editionLabel: "WOMEN'S SUN",
    glassesFill: 'rgba(183, 110, 121, 0.22)',
    glassesStroke: '#9E4D5B',
    glassesBridge: '#B76E79',
    wordmarkColor: '#7D3746',
    taglineColor: '#6F4A52',
    backDividerColor: '#E2BAC1',
    frontBg: '#FFFDFE',
    frontBorderOuter: '#B76E79',
    frontBorderInner: '#E8C5CB',
    frontAccentBar: '#C07480',
    qrCornerColor: '#B76E79',
    brandColor: '#8B3E4E',
    modelColor: '#3A1E26',
    colorTextColor: '#5C3841',
    priceBg: '#FDF1F4',
    priceBorder: '#C07480',
    priceTextColor: '#3A1E26',
    priceStyle: 'pill',
    codeColor: '#684750',
    bridgeBg: '#FFFDFE',
    bridgeBorder: '#DEB3BB',
    foldLineColor: '#B76E79',
    backMotif: 'women_chic',
  },
  kids_sky: {
    id: 'kids_sky',
    nameAr: 'أطفالي لبني',
    nameEn: 'Kids Sky',
    descAr: 'لبني مبهج بعربيات ونجوم لنظارات الأطفال',
    descEn: 'Playful sky blue with little cars & stars',
    swatchPrimary: '#E0F2FE',
    swatchAccent: '#0284C7',
    backBg: '#EDF8FF',
    backBgTop: '#F7FCFF',
    backBgBottom: '#D6EEFE',
    backBorderOuter: '#0284C7',
    backBorderInner: '#7DD3FC',
    backCornerAccent: '#0284C7',
    backCornerStyle: 'dots',
    backFrameStyle: 'playful',
    frameSilhouette: 'kids_round',
    editionLabel: 'KIDS EDITION',
    glassesFill: 'rgba(14, 165, 233, 0.24)',
    glassesStroke: '#0284C7',
    glassesBridge: '#F59E0B',
    wordmarkColor: '#0369A1',
    taglineColor: '#2B5B7C',
    backDividerColor: '#7DD3FC',
    frontBg: '#FFFFFF',
    frontBorderOuter: '#0EA5E9',
    frontBorderInner: '#BAE6FD',
    frontAccentBar: '#0EA5E9',
    qrCornerColor: '#0284C7',
    brandColor: '#0369A1',
    modelColor: '#0C4A6E',
    colorTextColor: '#1E4E6D',
    priceBg: '#E6F5FE',
    priceBorder: '#0EA5E9',
    priceTextColor: '#0C4A6E',
    priceStyle: 'pill',
    codeColor: '#335C7A',
    bridgeBg: '#FFFFFF',
    bridgeBorder: '#7DD3FC',
    foldLineColor: '#0284C7',
    backMotif: 'kids_cars',
  },
  kids_pink: {
    id: 'kids_pink',
    nameAr: 'أطفالي بينك',
    nameEn: 'Kids Pink',
    descAr: 'بينك ناعم بورد ونجوم لنظارات الأطفال',
    descEn: 'Playful pastel pink with cute flowers',
    swatchPrimary: '#FCE7F3',
    swatchAccent: '#DB2777',
    backBg: '#FFF1F7',
    backBgTop: '#FFF9FC',
    backBgBottom: '#FBD7E8',
    backBorderOuter: '#DB2777',
    backBorderInner: '#F9A8D4',
    backCornerAccent: '#EC4899',
    backCornerStyle: 'dots',
    backFrameStyle: 'playful',
    frameSilhouette: 'kids_round',
    editionLabel: 'KIDS EDITION',
    glassesFill: 'rgba(236, 72, 153, 0.2)',
    glassesStroke: '#DB2777',
    glassesBridge: '#F472B6',
    wordmarkColor: '#9D174D',
    taglineColor: '#7E3D58',
    backDividerColor: '#F9A8D4',
    frontBg: '#FFFFFF',
    frontBorderOuter: '#EC4899',
    frontBorderInner: '#FBCFE8',
    frontAccentBar: '#EC4899',
    qrCornerColor: '#DB2777',
    brandColor: '#BE185D',
    modelColor: '#701A3B',
    colorTextColor: '#832F4F',
    priceBg: '#FDF2F8',
    priceBorder: '#EC4899',
    priceTextColor: '#831843',
    priceStyle: 'pill',
    codeColor: '#7E3D58',
    bridgeBg: '#FFFFFF',
    bridgeBorder: '#F9A8D4',
    foldLineColor: '#DB2777',
    backMotif: 'kids_flowers',
  },
};

export const EYEWEAR_TAG_THEME_LIST: EyewearTagThemeSpec[] = [
  EYEWEAR_TAG_THEMES.classic_gold,
  EYEWEAR_TAG_THEMES.minimal_black,
  EYEWEAR_TAG_THEMES.sky_pearl,
  EYEWEAR_TAG_THEMES.ivory_editorial,
  EYEWEAR_TAG_THEMES.modern_navy,
  EYEWEAR_TAG_THEMES.rose_glam,
  EYEWEAR_TAG_THEMES.kids_sky,
  EYEWEAR_TAG_THEMES.kids_pink,
];

/** Uniform tagline printed on the back face of every MIDO OPTICS eyewear tag. */
export const EYEWEAR_TAG_TAGLINE_LINES: readonly [string, string] = [
  'If you want to stand out,',
  'talk to a professional',
];

export interface EyewearTagConfig {
  themeId: EyewearTagThemeId;
  orientation: EyewearTagOrientation;
  frontWidthMm: number;
  faceHeightMm: number;
  bridgeWidthMm: number;
  bridgeHeightMm: number;
  qrSizeMm: number;
  showCutMarks: boolean;
  showFoldLine: boolean;
  showFoldLabel: boolean;
  showScaleCheck: boolean;
  showModelName: boolean;
  autoThemeByCategory: boolean;
}

export interface EyewearTagDimensions {
  frontWidthMm: number;
  frontHeightMm: number;
  bridgeWidthMm: number;
  bridgeHeightMm: number;
  backWidthMm: number;
  backHeightMm: number;
  totalWidthMm: number;
  totalHeightMm: number;
  bridgeXStartMm: number;
  bridgeXEndMm: number;
  bridgeYStartMm: number;
  bridgeYEndMm: number;
  backYStartMm: number;
  foldYMm: number;
  qrSizeMm: number;
}

export interface EyewearTagSizePreset {
  id: 'compact' | 'standard' | 'large_qr' | 'wide_card';
  labelAr: string;
  labelEn: string;
  frontWidthMm: number;
  faceHeightMm: number;
  bridgeWidthMm: number;
  bridgeHeightMm: number;
  qrSizeMm: number;
}

export const TAG_SIZE_PRESETS: EyewearTagSizePreset[] = [
  {
    id: 'compact',
    labelAr: 'مضغوط (18×28)',
    labelEn: 'Compact (18×28)',
    frontWidthMm: 18,
    faceHeightMm: 28,
    bridgeWidthMm: 6,
    bridgeHeightMm: 22,
    qrSizeMm: 13.5,
  },
  {
    id: 'standard',
    labelAr: 'قياسي (20×30)',
    labelEn: 'Standard (20×30)',
    frontWidthMm: 20,
    faceHeightMm: 30,
    bridgeWidthMm: 8,
    bridgeHeightMm: 25,
    qrSizeMm: 15,
  },
  {
    id: 'large_qr',
    labelAr: 'QR مكبر (22×32)',
    labelEn: 'Large QR (22×32)',
    frontWidthMm: 22,
    faceHeightMm: 32,
    bridgeWidthMm: 7,
    bridgeHeightMm: 25,
    qrSizeMm: 17,
  },
  {
    id: 'wide_card',
    labelAr: 'عريض (28×38)',
    labelEn: 'Wide Card (28×38)',
    frontWidthMm: 28,
    faceHeightMm: 38,
    bridgeWidthMm: 10,
    bridgeHeightMm: 26,
    qrSizeMm: 20,
  },
];

export const DEFAULT_TAG_CONFIG: EyewearTagConfig = {
  themeId: 'classic_gold',
  orientation: 'front_bottom_upright',
  frontWidthMm: 20,
  faceHeightMm: 30,
  bridgeWidthMm: 8,
  bridgeHeightMm: 25,
  qrSizeMm: 15,
  showCutMarks: true,
  showFoldLine: true,
  showFoldLabel: true,
  showScaleCheck: true,
  showModelName: false,
  autoThemeByCategory: true,
};

/** Exact default dimensions matching the MIDO OPTICS vertical connected tag (all values in mm). */
export const TAG_DIMS = {
  frontWidthMm: 20,
  frontHeightMm: 30,
  bridgeWidthMm: 8,
  bridgeHeightMm: 25,
  backWidthMm: 20,
  backHeightMm: 30,
  totalWidthMm: 20,
  totalHeightMm: 85, // 30 + 25 + 30
  bridgeXStartMm: 6, // (20 - 8) / 2
  bridgeXEndMm: 14,
  bridgeYStartMm: 30,
  bridgeYEndMm: 55,
  backYStartMm: 55,
  foldYMm: 42.5, // exact horizontal middle of the 25mm bridge (30 + 12.5)
  qrSizeMm: 15,
} as const;

/** Default A4 portrait sheet geometry for the standard 20×85 mm tag (8×3 = 24 tags/page). */
export const A4_TAG_SHEET = {
  pageWidthMm: 210,
  pageHeightMm: 297,
  cols: 8,
  rows: 3,
  perPage: 24,
  gapXMm: 4,
  gapYMm: 6,
  marginXMm: 11, // (210 - (8 * 20 + 7 * 4)) / 2 = 11
  marginYMm: 15, // (297 - (3 * 85 + 2 * 6)) / 2 = 15
} as const;

export const EYEWEAR_TAG_REGISTRY_KEY = 'mido_eyewear_tags_registry_v1';
export const EYEWEAR_TAG_CONFIG_KEY = 'mido_eyewear_tags_config_v1';

function normalizePositiveMm(
  value: unknown,
  fallback: number,
  min = 0.5,
  max = 200
): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.round(Math.min(max, Math.max(min, num)) * 100) / 100;
}

/** Validates any custom tag configuration while preserving arbitrary positive numbers typed by the user. */
export function normalizeEyewearTagConfig(
  input?: Partial<EyewearTagConfig> | null
): EyewearTagConfig {
  const base = DEFAULT_TAG_CONFIG;
  const themeId: EyewearTagThemeId =
    input?.themeId && Object.prototype.hasOwnProperty.call(EYEWEAR_TAG_THEMES, input.themeId)
      ? input.themeId
      : base.themeId;

  const orientation: EyewearTagOrientation =
    input?.orientation === 'back_bottom_upright' || input?.orientation === 'front_bottom_upright'
      ? input.orientation
      : base.orientation;

  const frontWidthMm = normalizePositiveMm(input?.frontWidthMm, base.frontWidthMm, 1, 190);
  const faceHeightMm = normalizePositiveMm(input?.faceHeightMm, base.faceHeightMm, 1, 130);
  const bridgeWidthMm = normalizePositiveMm(input?.bridgeWidthMm, base.bridgeWidthMm, 0.5, 190);
  const bridgeHeightMm = normalizePositiveMm(input?.bridgeHeightMm, base.bridgeHeightMm, 0.5, 200);
  // Renderers use getMaxDrawableQrSizeMm() to keep oversized QR codes inside the card boundary.
  const qrSizeMm = normalizePositiveMm(input?.qrSizeMm, base.qrSizeMm, 0.5, 200);

  return {
    themeId,
    orientation,
    frontWidthMm,
    faceHeightMm,
    bridgeWidthMm,
    bridgeHeightMm,
    qrSizeMm,
    showCutMarks: typeof input?.showCutMarks === 'boolean' ? input.showCutMarks : base.showCutMarks,
    showFoldLine: typeof input?.showFoldLine === 'boolean' ? input.showFoldLine : base.showFoldLine,
    showFoldLabel: typeof input?.showFoldLabel === 'boolean' ? input.showFoldLabel : base.showFoldLabel,
    showScaleCheck: typeof input?.showScaleCheck === 'boolean' ? input.showScaleCheck : base.showScaleCheck,
    showModelName: typeof input?.showModelName === 'boolean' ? input.showModelName : base.showModelName,
    autoThemeByCategory:
      typeof input?.autoThemeByCategory === 'boolean'
        ? input.autoThemeByCategory
        : base.autoThemeByCategory,
  };
}

/** Derives exact contour & fold coordinates from any normalized EyewearTagConfig. */
export function deriveTagDimensions(
  config?: Partial<EyewearTagConfig> | null
): EyewearTagDimensions {
  const norm = normalizeEyewearTagConfig(config);
  const fW = norm.frontWidthMm;
  const fH = norm.faceHeightMm;
  // Clamp drawn bridge width to card width so contour paths never invert when editing freely
  const bW = Math.min(norm.bridgeWidthMm, fW);
  const bH = norm.bridgeHeightMm;
  const bridgeXStartMm = Math.round(((fW - bW) / 2) * 100) / 100;
  const bridgeXEndMm = Math.round((bridgeXStartMm + bW) * 100) / 100;
  const bridgeYStartMm = fH;
  const bridgeYEndMm = Math.round((fH + bH) * 100) / 100;
  const totalHeightMm = Math.round((fH + bH + fH) * 100) / 100;
  const foldYMm = Math.round((fH + bH / 2) * 100) / 100;

  return {
    frontWidthMm: fW,
    frontHeightMm: fH,
    bridgeWidthMm: bW,
    bridgeHeightMm: bH,
    backWidthMm: fW,
    backHeightMm: fH,
    totalWidthMm: fW,
    totalHeightMm,
    bridgeXStartMm,
    bridgeXEndMm,
    bridgeYStartMm,
    bridgeYEndMm,
    backYStartMm: bridgeYEndMm,
    foldYMm,
    qrSizeMm: norm.qrSizeMm,
  };
}

/** Computes the maximum QR side length (mm) that physically fits inside the tag face without clipping text. */
export function getMaxDrawableQrSizeMm(
  dims: Pick<EyewearTagDimensions, 'frontWidthMm' | 'frontHeightMm'>,
  showModelName = false
): number {
  const maxByWidth = dims.frontWidthMm - 0.4;
  const maxByHeight = dims.frontHeightMm - (showModelName ? 10.6 : 9.6);
  return Math.round(Math.max(2, Math.min(maxByWidth, maxByHeight)) * 100) / 100;
}

export function getEyewearTagTheme(
  themeId?: EyewearTagThemeId | null
): EyewearTagThemeSpec {
  if (themeId && Object.prototype.hasOwnProperty.call(EYEWEAR_TAG_THEMES, themeId)) {
    return EYEWEAR_TAG_THEMES[themeId];
  }
  return EYEWEAR_TAG_THEMES.classic_gold;
}

/**
 * Automatic category → tag theme mapping requested by MIDO OPTICS:
 * - Fashion Plastic (فاشون بلاستيك) → classic_gold
 * - Fashion Estate / Acetate (فاشون إستيت) → minimal_black
 * - Fashion Metal (فاشون معدن) → sky_pearl
 * - TR → ivory_editorial
 * - Men's Sunglasses (شمس رجالي) → modern_navy
 * - Women's Sunglasses (شمس حريمي) → rose_glam
 * - Kids (أطفال) → kids_pink (flowers) or kids_sky (cars), auto-detecting color/label hints or alternating
 */
export function resolveCategoryTagThemeId(
  tag: Pick<EyewearTagRecord, 'categoryId' | 'categoryName' | 'colorName' | 'modelName' | 'brand'>,
  fallbackThemeId: EyewearTagThemeId = DEFAULT_TAG_CONFIG.themeId,
  occurrenceIndex = 0
): EyewearTagThemeId {
  const catId = String(tag.categoryId || '').trim().toLowerCase();
  const catText = normalizeSearchText(`${catId} ${tag.categoryName || ''}`);

  // Kids categories: detect pink/girl/flower vs blue/boy/car hints, else alternate playfully
  if (
    catId.includes('kid') ||
    catId.includes('child') ||
    catId.includes('baby') ||
    /\b(kids?|children|child|baby|junior)\b/.test(catText) ||
    catText.includes('اطفال') ||
    catText.includes('طفل') ||
    catText.includes('اولادي') ||
    catText.includes('بناتي')
  ) {
    const hintText = normalizeSearchText(`${tag.colorName || ''} ${tag.modelName || ''} ${tag.brand || ''}`);
    const wantsPink =
      hintText.includes('بينك') ||
      hintText.includes('بمبي') ||
      hintText.includes('وردي') ||
      hintText.includes('زهري') ||
      hintText.includes('فوشيا') ||
      hintText.includes('ورد') ||
      hintText.includes('بناتي') ||
      /\b(pink|rose|magenta|fuchsia|girl|girls|flower|floral)\b/.test(hintText);
    const wantsSky =
      hintText.includes('لبني') ||
      hintText.includes('ازرق') ||
      hintText.includes('سماوي') ||
      hintText.includes('كحلي') ||
      hintText.includes('اولادي') ||
      hintText.includes('عربي') ||
      hintText.includes('سيار') ||
      /\b(blue|sky|navy|cyan|boy|boys|car|cars|auto)\b/.test(hintText);

    if (wantsPink && !wantsSky) return 'kids_pink';
    if (wantsSky && !wantsPink) return 'kids_sky';
    return Math.abs(Math.trunc(occurrenceIndex)) % 2 === 0 ? 'kids_sky' : 'kids_pink';
  }

  // Exact IDs first
  if (catId === 'cat_fashion_plastic') return 'classic_gold';
  if (catId === 'cat_fashion_estate' || catId === 'cat_fashion_acetate') return 'minimal_black';
  if (catId === 'cat_fashion_metal') return 'sky_pearl';
  if (catId === 'cat_tr') return 'ivory_editorial';
  if (catId === 'cat_mens_sunglasses') return 'modern_navy';
  if (catId === 'cat_womens_sunglasses') return 'rose_glam';

  // Flexible Arabic & English name matching for custom-created categories
  if (catText.includes('بلاستيك') || catText.includes('plastic')) return 'classic_gold';
  if (catText.includes('استيت') || catText.includes('acetate') || catText.includes('estate')) {
    return 'minimal_black';
  }
  if (catText.includes('معدن') || catText.includes('metal')) return 'sky_pearl';
  if (/\btr\b/.test(catText) || catText.includes('تي ار')) return 'ivory_editorial';
  if (
    catText.includes('حريمي') ||
    catText.includes('نسائي') ||
    catText.includes('women') ||
    catText.includes('woman') ||
    catText.includes('ladies') ||
    catText.includes('female')
  ) {
    return 'rose_glam';
  }
  if (
    catText.includes('رجالي') ||
    catText.includes('men') ||
    catText.includes('male')
  ) {
    return 'modern_navy';
  }

  return fallbackThemeId;
}

/** Returns a tag-specific EyewearTagConfig applying automatic category theming when enabled. */
export function resolveEffectiveTagConfig(
  baseConfig: Partial<EyewearTagConfig> | EyewearTagConfig | null | undefined,
  tag: Pick<EyewearTagRecord, 'categoryId' | 'categoryName' | 'colorName' | 'modelName' | 'brand'>,
  occurrenceIndex = 0
): EyewearTagConfig {
  const norm = normalizeEyewearTagConfig(baseConfig);
  if (!norm.autoThemeByCategory) return norm;
  const themeId = resolveCategoryTagThemeId(tag, norm.themeId, occurrenceIndex);
  if (themeId === norm.themeId) return norm;
  return { ...norm, themeId };
}

export function loadEyewearTagConfig(): EyewearTagConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_TAG_CONFIG };
    const raw = localStorage.getItem(EYEWEAR_TAG_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_TAG_CONFIG };
    const parsed = JSON.parse(raw) as Partial<EyewearTagConfig>;
    return normalizeEyewearTagConfig(parsed);
  } catch {
    return { ...DEFAULT_TAG_CONFIG };
  }
}

export function saveEyewearTagConfig(config: EyewearTagConfig): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(EYEWEAR_TAG_CONFIG_KEY, JSON.stringify(normalizeEyewearTagConfig(config)));
  } catch {
    // ignore storage quota / privacy errors
  }
}

export type EyewearTagStatus = 'pending' | 'generated' | 'outdated';

export interface EyewearTagRecord {
  variantId: string;
  modelId: string;
  sku: string;
  qrPayload: string;
  brand: string;
  modelName: string;
  colorName: string;
  price: number;
  priceFormatted: string;
  size: string;
  qty: number;
  /** Deterministic fingerprint of printed fields so edits to price/color/brand trigger 'outdated'. */
  dataHash: string;
  skuAutoGenerated: boolean;
  qrAutoGenerated: boolean;
  categoryId?: string;
  categoryName?: string;
}

export interface EyewearTagRegistryEntry {
  variantId: string;
  sku: string;
  qrPayload: string;
  dataHash: string;
  generatedAtMs: number;
}

export type EyewearTagRegistry = Record<string, EyewearTagRegistryEntry>;

export interface A4EyewearTagPlacement {
  pageIndex: number;
  row: number;
  col: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  foldYAbsMm: number;
  bridgeStartXAbsMm: number;
  bridgeEndXAbsMm: number;
  bridgeStartYAbsMm: number;
  bridgeEndYAbsMm: number;
  backStartYAbsMm: number;
}

export interface A4EyewearTagLayout {
  pageWidthMm: number;
  pageHeightMm: number;
  cols: number;
  rows: number;
  perPage: number;
  gapXMm: number;
  gapYMm: number;
  marginXMm: number;
  marginYMm: number;
  pageCount: number;
  dims: EyewearTagDimensions;
  placements: A4EyewearTagPlacement[];
}

/** Simple deterministic FNV-1a 32-bit hex hash of the fields printed on the tag (no model name). */
export function computeTagDataHash(fields: {
  sku: string;
  qrPayload: string;
  brand: string;
  colorName: string;
  price: number;
}): string {
  const canonical = [
    fields.sku.trim().toUpperCase(),
    fields.qrPayload.trim().toUpperCase(),
    fields.brand.trim(),
    fields.colorName.trim(),
    String(Math.round((Number(fields.price) || 0) * 100) / 100),
  ].join('|');

  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function formatTagPrice(price: number): string {
  const safe = Number.isFinite(price) && price >= 0 ? price : 0;
  const hasDecimals = Math.round(safe * 100) % 100 !== 0;
  const numStr = safe.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
  return `${numStr} EGP`;
}

/** Splits a formatted price like "450 EGP" into distinct amount and currency parts for refined badge typography. */
export function splitPriceParts(priceFormatted: string): { amount: string; currency: string } {
  const clean = String(priceFormatted || '').trim();
  const match = clean.match(/^([0-9.,]+)\s*(.*)$/);
  if (!match) return { amount: clean, currency: '' };
  return { amount: match[1], currency: match[2].trim() };
}

function sanitizeCodeToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

/** Ensures a clean, non-empty, unique SKU for display/QR fallback without mutating the source inventory item. */
export function resolveUniqueTagSku(params: {
  variant: InvVariant;
  model?: InvModel;
  usedSkus: Set<string>;
  sequenceIndex: number;
}): { sku: string; autoGenerated: boolean } {
  const { variant, model, usedSkus, sequenceIndex } = params;
  const rawSku = (variant.sku || model?.sku || '').trim();
  const normalizedBase = normalizeSku(rawSku);

  if (normalizedBase && !usedSkus.has(normalizedBase)) {
    usedSkus.add(normalizedBase);
    return { sku: rawSku.toUpperCase(), autoGenerated: false };
  }

  if (normalizedBase) {
    const colorSuffix = sanitizeCodeToken(variant.colorName).slice(0, 4);
    const preferred = colorSuffix ? `${normalizedBase}-${colorSuffix}` : `${normalizedBase}-V${sequenceIndex + 1}`;
    if (!usedSkus.has(preferred)) {
      usedSkus.add(preferred);
      return { sku: preferred, autoGenerated: false };
    }
    let counter = 2;
    let candidate = `${normalizedBase}-${counter}`;
    while (usedSkus.has(candidate)) {
      counter += 1;
      candidate = `${normalizedBase}-${counter}`;
    }
    usedSkus.add(candidate);
    return { sku: candidate, autoGenerated: false };
  }

  let seq = Math.max(1, sequenceIndex + 1);
  let fallback = `MIDO-${String(seq).padStart(4, '0')}`;
  while (usedSkus.has(fallback)) {
    seq += 1;
    fallback = `MIDO-${String(seq).padStart(4, '0')}`;
  }
  usedSkus.add(fallback);
  return { sku: fallback, autoGenerated: true };
}

/**
 * Ensures every eyewear tag gets a unique, scanner-compatible QR payload.
 * Prefers the item's existing `barcode` so existing MIDO camera & 2D USB scanners match immediately.
 */
export function resolveUniqueTagQrPayload(params: {
  variant: InvVariant;
  resolvedSku: string;
  usedQrPayloads: Set<string>;
  sequenceIndex: number;
}): { qrPayload: string; autoGenerated: boolean } {
  const { variant, resolvedSku, usedQrPayloads, sequenceIndex } = params;
  const rawBarcode = String(variant.barcode || '').trim().toUpperCase();

  if (rawBarcode && !usedQrPayloads.has(rawBarcode)) {
    usedQrPayloads.add(rawBarcode);
    return { qrPayload: rawBarcode, autoGenerated: false };
  }

  const skuCandidate = sanitizeCodeToken(resolvedSku);
  if (skuCandidate && !usedQrPayloads.has(skuCandidate)) {
    usedQrPayloads.add(skuCandidate);
    return { qrPayload: skuCandidate, autoGenerated: true };
  }

  let seq = Math.max(1, sequenceIndex + 1);
  let candidate = `MO${String(seq).padStart(8, '0')}`;
  while (usedQrPayloads.has(candidate)) {
    seq += 1;
    candidate = `MO${String(seq).padStart(8, '0')}`;
  }
  usedQrPayloads.add(candidate);
  return { qrPayload: candidate, autoGenerated: true };
}

/** Builds individual EyewearTagRecord objects directly from live inventory variants & models. */
export function buildEyewearTagBatch(
  variants: InvVariant[],
  models: InvModel[],
  categories?: InvCategory[]
): EyewearTagRecord[] {
  const modelMap = new Map(models.map((m) => [m.id, m]));
  const categoryMap = new Map((categories ?? []).map((c) => [c.id, c]));
  const usedSkus = new Set<string>();
  const usedQrPayloads = new Set<string>();

  return variants.map((variant, index) => {
    const model = modelMap.get(variant.modelId);
    const skuRes = resolveUniqueTagSku({
      variant,
      model,
      usedSkus,
      sequenceIndex: index,
    });
    const qrRes = resolveUniqueTagQrPayload({
      variant,
      resolvedSku: skuRes.sku,
      usedQrPayloads,
      sequenceIndex: index,
    });

    const brand = (model?.brand || variant.brand || 'MIDO').trim();
    const modelName = (model?.name || variant.modelName || skuRes.sku).trim();
    const colorName = (variant.colorName || 'افتراضي').trim();
    const rawPrice = Number(variant.price);
    const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
    const size = (model?.size || variant.size || '').trim();
    const qty = Math.max(0, Math.trunc(Number(variant.qty) || 0));
    const categoryId = (model?.categoryId || variant.categoryId || '').trim();
    const matchedCat = categoryId ? categoryMap.get(categoryId) : undefined;
    const categoryName = (matchedCat?.nameAr || matchedCat?.name || '').trim();

    const dataHash = computeTagDataHash({
      sku: skuRes.sku,
      qrPayload: qrRes.qrPayload,
      brand,
      colorName,
      price,
    });

    return {
      variantId: variant.id,
      modelId: variant.modelId,
      sku: skuRes.sku,
      qrPayload: qrRes.qrPayload,
      brand,
      modelName,
      colorName,
      price,
      priceFormatted: formatTagPrice(price),
      size,
      qty,
      dataHash,
      skuAutoGenerated: skuRes.autoGenerated,
      qrAutoGenerated: qrRes.autoGenerated,
      categoryId,
      categoryName,
    };
  });
}

/** Determines whether a tag is ungenerated ('pending'), changed since last generation ('outdated'), or current ('generated'). */
export function getEyewearTagStatus(
  tag: EyewearTagRecord,
  registry: EyewearTagRegistry
): EyewearTagStatus {
  const entry = registry[tag.variantId];
  if (!entry) return 'pending';
  return entry.dataHash === tag.dataHash ? 'generated' : 'outdated';
}

export function markTagsGenerated(
  registry: EyewearTagRegistry,
  tags: EyewearTagRecord[],
  nowMs = Date.now()
): EyewearTagRegistry {
  const next: EyewearTagRegistry = { ...registry };
  for (const tag of tags) {
    next[tag.variantId] = {
      variantId: tag.variantId,
      sku: tag.sku,
      qrPayload: tag.qrPayload,
      dataHash: tag.dataHash,
      generatedAtMs: nowMs,
    };
  }
  return next;
}

export function loadEyewearTagRegistry(): EyewearTagRegistry {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(EYEWEAR_TAG_REGISTRY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: EyewearTagRegistry = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Partial<EyewearTagRegistryEntry>;
      if (typeof entry.dataHash === 'string' && typeof entry.generatedAtMs === 'number') {
        out[key] = {
          variantId: typeof entry.variantId === 'string' ? entry.variantId : key,
          sku: typeof entry.sku === 'string' ? entry.sku : '',
          qrPayload: typeof entry.qrPayload === 'string' ? entry.qrPayload : '',
          dataHash: entry.dataHash,
          generatedAtMs: entry.generatedAtMs,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveEyewearTagRegistry(registry: EyewearTagRegistry): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(EYEWEAR_TAG_REGISTRY_KEY, JSON.stringify(registry));
  } catch {
    // ignore storage quota / privacy errors
  }
}

export function filterEyewearTags(params: {
  tags: EyewearTagRecord[];
  query: string;
  statusFilter: 'all' | 'pending' | 'outdated' | 'generated' | 'selected' | 'needs_tag';
  registry: EyewearTagRegistry;
  selectedIds: Set<string>;
  categoryFilter?: string;
}): EyewearTagRecord[] {
  const { tags, query, statusFilter, registry, selectedIds, categoryFilter = 'all' } = params;
  const normalizedQuery = normalizeSearchText(query);
  const tokens = normalizedQuery ? normalizedQuery.split(' ').filter(Boolean) : [];

  return tags.filter((tag) => {
    if (categoryFilter && categoryFilter !== 'all') {
      if (categoryFilter === '__uncategorized__') {
        if ((tag.categoryId || '').trim()) return false;
      } else if ((tag.categoryId || '').trim() !== categoryFilter) {
        return false;
      }
    }

    const status = getEyewearTagStatus(tag, registry);
    if (statusFilter === 'pending' && status !== 'pending') return false;
    if (statusFilter === 'outdated' && status !== 'outdated') return false;
    if (statusFilter === 'generated' && status !== 'generated') return false;
    if (statusFilter === 'needs_tag' && status === 'generated') return false;
    if (statusFilter === 'selected' && !selectedIds.has(tag.variantId)) return false;

    if (tokens.length > 0) {
      const haystack = normalizeSearchText(
        [
          tag.sku,
          tag.qrPayload,
          tag.brand,
          tag.modelName,
          tag.colorName,
          tag.size,
          tag.categoryName || '',
        ].join(' ')
      );
      if (!tokens.every((t) => haystack.includes(t))) return false;
    }
    return true;
  });
}

/**
 * Expands a list of eyewear tags by each color variant's stock quantity (or explicit copy overrides).
 * Example: Black qty 3 + Gray qty 4 → 7 tag records (3 Black + 4 Gray).
 * If every variant in the batch has qty 0 and no override is provided, emits 1 copy per variant so
 * the generated dedicated PDF is never empty.
 */
export function expandEyewearTagsByQty(
  tags: EyewearTagRecord[],
  copiesByVariantId?: Record<string, number>,
  options?: { maxCopiesPerVariant?: number }
): EyewearTagRecord[] {
  if (tags.length === 0) return [];
  const maxPerVariant = Math.max(1, options?.maxCopiesPerVariant ?? 200);
  const allZeroQty =
    !copiesByVariantId && tags.every((t) => Math.max(0, Math.trunc(Number(t.qty) || 0)) === 0);

  const expanded: EyewearTagRecord[] = [];
  for (const tag of tags) {
    const rawCopies =
      copiesByVariantId && Object.prototype.hasOwnProperty.call(copiesByVariantId, tag.variantId)
        ? copiesByVariantId[tag.variantId]
        : allZeroQty
        ? 1
        : tag.qty;
    const count = Math.min(maxPerVariant, Math.max(0, Math.trunc(Number(rawCopies) || 0)));
    for (let i = 0; i < count; i++) {
      expanded.push(tag);
    }
  }
  return expanded;
}

/** Sanitizes a model SKU or brand label into a safe PDF filename token. */
export function sanitizeTagFilenameToken(raw: string): string {
  return (
    String(raw || 'model')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'model'
  );
}

/**
 * Dynamically computes optimal A4 portrait packing (210 × 297 mm) for ANY custom tag dimensions.
 * Guarantees safe printer margins, zero overlap, room for header & 50 mm scale check ruler,
 * and exact 8×3 = 24 packing for the default 20×85 mm tag.
 */
export function computeA4EyewearTagLayout(
  tagCount: number,
  configOrDims?: Partial<EyewearTagConfig> | EyewearTagDimensions | null
): A4EyewearTagLayout {
  const count = Math.max(0, Math.trunc(tagCount));
  const pageWidthMm = 210;
  const pageHeightMm = 297;

  const dims: EyewearTagDimensions =
    configOrDims && 'totalWidthMm' in configOrDims && 'totalHeightMm' in configOrDims
      ? configOrDims
      : deriveTagDimensions(configOrDims as Partial<EyewearTagConfig> | null | undefined);

  const isStandardDefault =
    Math.abs(dims.totalWidthMm - TAG_DIMS.totalWidthMm) < 0.01 &&
    Math.abs(dims.totalHeightMm - TAG_DIMS.totalHeightMm) < 0.01;

  let cols: number;
  let rows: number;
  let gapXMm: number;
  let gapYMm: number;
  let marginXMm: number;
  let marginYMm: number;

  if (isStandardDefault) {
    cols = A4_TAG_SHEET.cols;
    rows = A4_TAG_SHEET.rows;
    gapXMm = A4_TAG_SHEET.gapXMm;
    gapYMm = A4_TAG_SHEET.gapYMm;
    marginXMm = A4_TAG_SHEET.marginXMm;
    marginYMm = A4_TAG_SHEET.marginYMm;
  } else {
    const minMarginX = 9;
    const minMarginY = 14; // leaves crisp room for sheet header & 50 mm scale check bar
    const usableW = pageWidthMm - minMarginX * 2;
    const usableH = pageHeightMm - minMarginY * 2;
    const minGapX = 4;
    const minGapY = 6;

    cols = Math.max(1, Math.floor((usableW + minGapX) / (dims.totalWidthMm + minGapX)));
    rows = Math.max(1, Math.floor((usableH + minGapY) / (dims.totalHeightMm + minGapY)));

    gapXMm = minGapX;
    gapYMm = minGapY;
    const gridW = cols * dims.totalWidthMm + (cols - 1) * gapXMm;
    const gridH = rows * dims.totalHeightMm + (rows - 1) * gapYMm;
    marginXMm = Math.max(0, Math.round(((pageWidthMm - gridW) / 2) * 100) / 100);
    marginYMm = Math.max(0, Math.round(((pageHeightMm - gridH) / 2) * 100) / 100);
  }

  const perPage = cols * rows;
  const placements: A4EyewearTagPlacement[] = [];

  for (let i = 0; i < count; i++) {
    const pageIndex = Math.floor(i / perPage);
    const indexOnPage = i % perPage;
    const row = Math.floor(indexOnPage / cols);
    const col = indexOnPage % cols;
    const xMm = Math.round((marginXMm + col * (dims.totalWidthMm + gapXMm)) * 100) / 100;
    const yMm = Math.round((marginYMm + row * (dims.totalHeightMm + gapYMm)) * 100) / 100;

    placements.push({
      pageIndex,
      row,
      col,
      xMm,
      yMm,
      widthMm: dims.totalWidthMm,
      heightMm: dims.totalHeightMm,
      foldYAbsMm: Math.round((yMm + dims.foldYMm) * 100) / 100,
      bridgeStartXAbsMm: Math.round((xMm + dims.bridgeXStartMm) * 100) / 100,
      bridgeEndXAbsMm: Math.round((xMm + dims.bridgeXEndMm) * 100) / 100,
      bridgeStartYAbsMm: Math.round((yMm + dims.bridgeYStartMm) * 100) / 100,
      bridgeEndYAbsMm: Math.round((yMm + dims.bridgeYEndMm) * 100) / 100,
      backStartYAbsMm: Math.round((yMm + dims.backYStartMm) * 100) / 100,
    });
  }

  return {
    pageWidthMm,
    pageHeightMm,
    cols,
    rows,
    perPage,
    gapXMm,
    gapYMm,
    marginXMm,
    marginYMm,
    pageCount: Math.max(1, Math.ceil(count / perPage)),
    dims,
    placements,
  };
}

/** Splits placements into per-page arrays for rendering/printing. */
export function groupPlacementsByPage<T>(
  items: T[],
  layout: A4EyewearTagLayout
): Array<Array<{ item: T; placement: A4EyewearTagPlacement }>> {
  const pages: Array<Array<{ item: T; placement: A4EyewearTagPlacement }>> = Array.from(
    { length: layout.pageCount },
    () => []
  );
  items.forEach((item, index) => {
    const placement = layout.placements[index];
    if (!placement) return;
    pages[placement.pageIndex].push({ item, placement });
  });
  return pages;
}
