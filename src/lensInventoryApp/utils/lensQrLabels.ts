import type { InvLabelPreset } from '../../inventory/types';
import {
  DEFAULT_LENS_QR_BG_URL,
  DEFAULT_QR_LABEL_CONFIG,
  normalizeQrLabelConfig,
  QR_LABEL_THEMES,
  type LabelFooterStyle,
  type PrintableLabelItem,
  type QrLabelCustomConfig,
  type QrLabelThemeId,
} from '../../inventory/lib/labelPdf';
import type { SheetId } from '../types/inventory';
import { buildLensQRPayload } from './inventory/barcode';
import { powerOrder } from './inventory/constants';

export interface LensQrCatalogItem {
  key: string;
  sheetId: SheetId;
  sheetName: string;
  sph: string;
  cyl: string;
  qty: number;
}

export type LensQrBgMode = 'bluenano' | 'none' | 'custom';

export interface LensQrLabelSettings {
  labelPreset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  footerStyle: LabelFooterStyle;
  themeId: QrLabelThemeId;
  qrConfig: QrLabelCustomConfig;
  bgMode: LensQrBgMode;
  customBgDataUrl: string | null;
}

export const LENS_QR_LABEL_SETTINGS_STORAGE_KEY = 'mido_lens_qr_label_settings_v4';

const VALID_PRESETS: ReadonlySet<InvLabelPreset> = new Set([
  'thermal_40x26',
  'a4_grid',
  'thermal_50x30',
  'thermal_40x20',
  'thermal_40x60',
  'custom',
]);

export const DEFAULT_LENS_QR_LABEL_SETTINGS: LensQrLabelSettings = {
  labelPreset: 'thermal_40x60',
  labelWidthMm: 40,
  labelHeightMm: 60,
  footerStyle: 'wordmark',
  themeId: 'minimal_black',
  qrConfig: {
    ...DEFAULT_QR_LABEL_CONFIG,
    qrSizeMm: 40,
    borderInsetMm: 0,
    textScalePct: 100,
  },
  bgMode: 'bluenano',
  customBgDataUrl: null,
};

export function resolveLensQrBgUrl(
  settings: Pick<LensQrLabelSettings, 'bgMode' | 'customBgDataUrl'>
): string | null {
  if (settings.bgMode === 'none') return null;
  if (settings.bgMode === 'custom' && settings.customBgDataUrl) {
    return settings.customBgDataUrl;
  }
  return DEFAULT_LENS_QR_BG_URL;
}

function applyPowerSign(power: string, sign: '+' | '-'): string {
  const clean = power.trim();
  if (!clean) return '';
  if (clean.toLowerCase() === 'plano') return 'plano';
  if (clean.startsWith('+') || clean.startsWith('-')) return clean;
  const num = Number.parseFloat(clean);
  if (Number.isFinite(num) && num === 0) return clean;
  return `${sign}${clean}`;
}

/**
 * Returns signed SPH and CYL powers based on sheet type (`minus`, `plus`, `mix`, or sheet name hints).
 */
export function getSignedLensPowers(
  item: Pick<LensQrCatalogItem, 'sheetId' | 'sheetName' | 'sph' | 'cyl'>
): { sph: string; cyl: string } {
  const name = item.sheetName.trim();
  if (item.sheetId === 'minus' || /\(\s*-\s*\)|-\s*b[.-]?n|\bminus\b|سالب/i.test(name)) {
    return {
      sph: applyPowerSign(item.sph, '-'),
      cyl: applyPowerSign(item.cyl, '-'),
    };
  }
  if (item.sheetId === 'plus' || /\(\s*\+\s*\)|\+\s*b[.-]?n|\bplus\b|موجب/i.test(name)) {
    return {
      sph: applyPowerSign(item.sph, '+'),
      cyl: applyPowerSign(item.cyl, '+'),
    };
  }
  if (item.sheetId === 'mix' || /\bmix\b|مختلط/i.test(name)) {
    return {
      sph: applyPowerSign(item.sph, '+'),
      cyl: applyPowerSign(item.cyl, '-'),
    };
  }
  return {
    sph: item.sph.trim(),
    cyl: item.cyl.trim(),
  };
}

/**
 * Returns a clean single-row power label (e.g. "-1.25 / -0.50") without verbose "SPH:" / "CYL:" text.
 */
export function formatLensBadgeText(
  item: Pick<LensQrCatalogItem, 'sheetId' | 'sheetName' | 'sph' | 'cyl'>
): string {
  const signed = getSignedLensPowers(item);
  if (signed.sph && signed.cyl) return `${signed.sph} / ${signed.cyl}`;
  return signed.sph || signed.cyl || 'plano';
}

/**
 * Strips "-B.N" / "B-N" noise from sheet names for display on printed QR stickers
 * while keeping the raw sheetName untouched inside the QR payload JSON.
 */
export function getLensDisplaySheetName(sheetId: SheetId, sheetName: string): string {
  const raw = sheetName.trim();
  if (sheetId === 'minus' || /^\(\s*-\s*\)\s*b[.-]?n$/i.test(raw) || /^-\s*b[.-]?n$/i.test(raw)) {
    return 'عدسات (-)';
  }
  if (sheetId === 'plus' || /^\(\s*\+\s*\)\s*b[.-]?n$/i.test(raw) || /^\+\s*b[.-]?n$/i.test(raw)) {
    return 'عدسات (+)';
  }
  if (sheetId === 'mix' || /^mix$/i.test(raw)) {
    return 'عدسات Mix';
  }
  const cleaned = raw
    .replace(/\(\s*[-+]\s*\)\s*b[.-]?n/gi, '')
    .replace(/[-+]?\s*b[.-]?n/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || raw || 'عدسات';
}

/**
 * Returns the Arabic subtitle shown in blue beneath the sheet name on lens QR stickers.
 */
export function getLensTypeSubtitle(sheetId: SheetId, sheetName: string): string {
  const name = sheetName.trim();
  if (sheetId === 'minus' || /\(\s*-\s*\)|-\s*b[.-]?n|\bminus\b|سالب/i.test(name)) {
    return '';
  }
  if (sheetId === 'plus' || /\(\s*\+\s*\)|\+\s*b[.-]?n|\bplus\b|موجب/i.test(name)) {
    return '';
  }
  if (sheetId === 'mix' || /\bmix\b|مختلط/i.test(name)) {
    return '';
  }
  return 'صفحة إضافية';
}

function getLensSortPower(raw: string): number {
  const clean = raw.trim().toLowerCase();
  if (!clean || clean === 'plano' || clean === 'pl') return -1;
  const num = Number.parseFloat(clean);
  if (Number.isFinite(num) && num === 0) return -1;
  return powerOrder(raw.trim());
}

/**
 * Sorts lens QR items so exported PDFs group stickers together by sheet,
 * then by CYL ascending (plano/0.00 first), then by SPH ascending within each CYL group.
 */
export function sortLensQrItemsByCyl<T extends LensQrCatalogItem>(
  items: readonly T[],
  sheetOrder?: readonly SheetId[]
): T[] {
  const orderMap = new Map<string, number>();
  if (sheetOrder) {
    sheetOrder.forEach((id, idx) => {
      if (!orderMap.has(id)) orderMap.set(id, idx);
    });
  }

  return [...items].sort((a, b) => {
    const sheetOrderA = orderMap.get(a.sheetId) ?? Number.MAX_SAFE_INTEGER;
    const sheetOrderB = orderMap.get(b.sheetId) ?? Number.MAX_SAFE_INTEGER;
    if (sheetOrderA !== sheetOrderB) return sheetOrderA - sheetOrderB;
    if (a.sheetId !== b.sheetId) {
      return a.sheetName.localeCompare(b.sheetName, 'ar');
    }

    const cylDiff = getLensSortPower(a.cyl) - getLensSortPower(b.cyl);
    if (cylDiff !== 0) return cylDiff;

    const sphDiff = getLensSortPower(a.sph) - getLensSortPower(b.sph);
    if (sphDiff !== 0) return sphDiff;

    return a.key.localeCompare(b.key);
  });
}

/**
 * Converts a lens inventory item into the shared PrintableLabelItem structure used by
 * QrLabelPreview, QrLabelA4SheetPreview, and buildBarcodeLabelsPdf.
 */
export function lensItemToPrintableLabel(
  item: LensQrCatalogItem,
  copies = 1,
  backgroundImageUrl?: string | null
): PrintableLabelItem {
  const safeCopies = Math.max(1, Math.min(200, Math.trunc(Number(copies) || 1)));
  const badgeText = formatLensBadgeText(item);
  const displaySheet = getLensDisplaySheetName(item.sheetId, item.sheetName);
  const qrPayload = buildLensQRPayload(item.sheetId, item.sph, item.cyl, item.sheetName);
  const sheetTitle = item.sheetName.trim() || displaySheet;
  const sheetSubtitle = getLensTypeSubtitle(item.sheetId, item.sheetName);
  const signed = getSignedLensPowers(item);
  const bgUrl = backgroundImageUrl ? backgroundImageUrl.trim() : '';

  return {
    variantId: item.key,
    modelName: `${displaySheet} ${badgeText}`.trim(),
    brand: displaySheet,
    colorName: '',
    barcode: badgeText,
    sku: badgeText,
    qrPayload,
    badgeText,
    hideCodeText: true,
    copies: safeCopies,
    lensCard: {
      sheetTitle,
      sheetSubtitle,
      sphValue: signed.sph || item.sph.trim() || 'plano',
      cylValue: signed.cyl || item.cyl.trim() || 'plano',
      ...(bgUrl ? { backgroundImageUrl: bgUrl } : {}),
    },
  };
}

export function normalizeLensQrLabelSettings(
  raw: Partial<LensQrLabelSettings> | null | undefined
): LensQrLabelSettings {
  const preset =
    raw?.labelPreset && VALID_PRESETS.has(raw.labelPreset)
      ? raw.labelPreset
      : DEFAULT_LENS_QR_LABEL_SETTINGS.labelPreset;
  const widthRaw = Number(raw?.labelWidthMm);
  const heightRaw = Number(raw?.labelHeightMm);
  const widthMm =
    Number.isFinite(widthRaw) && widthRaw > 0
      ? Math.round(Math.min(200, Math.max(20, widthRaw)) * 100) / 100
      : DEFAULT_LENS_QR_LABEL_SETTINGS.labelWidthMm;
  const heightMm =
    Number.isFinite(heightRaw) && heightRaw > 0
      ? Math.round(Math.min(150, Math.max(12, heightRaw)) * 100) / 100
      : DEFAULT_LENS_QR_LABEL_SETTINGS.labelHeightMm;
  const footerStyle: LabelFooterStyle =
    raw?.footerStyle === 'monogram' ? 'monogram' : 'wordmark';
  const themeId: QrLabelThemeId =
    raw?.themeId && Object.prototype.hasOwnProperty.call(QR_LABEL_THEMES, raw.themeId)
      ? raw.themeId
      : DEFAULT_LENS_QR_LABEL_SETTINGS.themeId;

  const customBgDataUrl =
    typeof raw?.customBgDataUrl === 'string' && raw.customBgDataUrl.startsWith('data:image/')
      ? raw.customBgDataUrl
      : null;
  const bgMode: LensQrBgMode =
    raw?.bgMode === 'none'
      ? 'none'
      : raw?.bgMode === 'custom' && customBgDataUrl
      ? 'custom'
      : 'bluenano';

  return {
    labelPreset: preset,
    labelWidthMm: widthMm,
    labelHeightMm: heightMm,
    footerStyle,
    themeId,
    qrConfig: normalizeQrLabelConfig(raw?.qrConfig),
    bgMode,
    customBgDataUrl,
  };
}

export function loadLensQrLabelSettings(): LensQrLabelSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {
      ...DEFAULT_LENS_QR_LABEL_SETTINGS,
      qrConfig: { ...DEFAULT_QR_LABEL_CONFIG },
    };
  }
  try {
    const raw = window.localStorage.getItem(LENS_QR_LABEL_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_LENS_QR_LABEL_SETTINGS,
        qrConfig: { ...DEFAULT_QR_LABEL_CONFIG },
      };
    }
    return normalizeLensQrLabelSettings(JSON.parse(raw) as Partial<LensQrLabelSettings>);
  } catch {
    return {
      ...DEFAULT_LENS_QR_LABEL_SETTINGS,
      qrConfig: { ...DEFAULT_QR_LABEL_CONFIG },
    };
  }
}

export function saveLensQrLabelSettings(settings: LensQrLabelSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      LENS_QR_LABEL_SETTINGS_STORAGE_KEY,
      JSON.stringify(normalizeLensQrLabelSettings(settings))
    );
  } catch {
    // ignore storage quota / privacy errors
  }
}

export const SAMPLE_LENS_PREVIEW_ITEM: PrintableLabelItem = lensItemToPrintableLabel({
  key: 'sample_minus_plano_plano',
  sheetId: 'minus',
  sheetName: '-B.N',
  sph: 'plano',
  cyl: 'plano',
  qty: 4,
});

export type LensQrTagStatus = 'pending' | 'outdated' | 'generated';

export type LensQrStatusFilter =
  | 'all'
  | 'needs_qr'
  | 'pending'
  | 'outdated'
  | 'generated'
  | 'selected';

export interface LensQrRegistryEntry {
  sheetName: string;
  qty: number;
  generatedAt: number;
}

export type LensQrRegistry = Record<string, LensQrRegistryEntry>;

export const LENS_QR_REGISTRY_STORAGE_KEY = 'mido_lens_qr_registry_v1';

export function getLensQrStatusInfo(
  item: Pick<LensQrCatalogItem, 'key' | 'sheetName' | 'qty'>,
  registry: LensQrRegistry
): { status: LensQrTagStatus; addedQty: number } {
  const entry = registry[item.key];
  if (!entry) {
    return { status: 'pending', addedQty: Math.max(0, item.qty) };
  }
  const sheetRenamed = entry.sheetName !== item.sheetName;
  const qtyIncreased = item.qty > entry.qty;
  if (sheetRenamed || qtyIncreased) {
    return {
      status: 'outdated',
      addedQty: qtyIncreased ? item.qty - entry.qty : 0,
    };
  }
  return { status: 'generated', addedQty: 0 };
}

export function markLensQrItemsGenerated(
  registry: LensQrRegistry,
  items: readonly Pick<LensQrCatalogItem, 'key' | 'sheetName' | 'qty'>[],
  now = Date.now()
): LensQrRegistry {
  if (items.length === 0) return registry;
  const next: LensQrRegistry = { ...registry };
  for (const item of items) {
    next[item.key] = {
      sheetName: item.sheetName,
      qty: Math.max(0, Math.trunc(item.qty)),
      generatedAt: now,
    };
  }
  return next;
}

export function loadLensQrRegistry(): LensQrRegistry {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(LENS_QR_REGISTRY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: LensQrRegistry = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const obj = val as Record<string, unknown>;
      const qty = Number(obj.qty);
      const generatedAt = Number(obj.generatedAt);
      clean[key] = {
        sheetName: typeof obj.sheetName === 'string' ? obj.sheetName : '',
        qty: Number.isFinite(qty) && qty >= 0 ? Math.trunc(qty) : 0,
        generatedAt: Number.isFinite(generatedAt) && generatedAt > 0 ? generatedAt : 0,
      };
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLensQrRegistry(registry: LensQrRegistry): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LENS_QR_REGISTRY_STORAGE_KEY, JSON.stringify(registry));
  } catch {
    // ignore storage quota / privacy errors
  }
}

export function computeLensQrStatusCounts(
  items: readonly Pick<LensQrCatalogItem, 'key' | 'sheetName' | 'qty'>[],
  registry: LensQrRegistry
): { total: number; pending: number; outdated: number; needsQr: number; generated: number } {
  let pending = 0;
  let outdated = 0;
  let generated = 0;
  for (const item of items) {
    const { status } = getLensQrStatusInfo(item, registry);
    if (status === 'pending') pending += 1;
    else if (status === 'outdated') outdated += 1;
    else generated += 1;
  }
  return {
    total: items.length,
    pending,
    outdated,
    needsQr: pending + outdated,
    generated,
  };
}

