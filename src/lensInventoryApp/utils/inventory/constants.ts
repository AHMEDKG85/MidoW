import type { LowThresholds, MovementKind, SaleRecord, SheetId } from '../../types/inventory';

export const LOCAL_STORAGE_KEY = 'lens_inventory_v1';
export const THEME_STORAGE_KEY = 'lens_theme';
export const LAST_CLOUD_UID_KEY = 'lens_last_cloud_uid';
export const SHARED_LENS_INVENTORY_ID = 'mido_shop_shared';
export const SALES_LIVE_WINDOW_DAYS = 90;
export const SHEET_IDS: SheetId[] = ['minus', 'plus', 'mix'];
export const CORE_SHEET_IDS: readonly string[] = ['minus', 'plus', 'mix'];
export const RESERVED_TAB_IDS: readonly string[] = ['fin', 'search', 'stats', 'cloud', 'qr', 'audit'];
export const MAX_SHEETS = 30;
export const MAX_QUANTITIES_PER_SHEET = 2500;
export const MAX_CELL_QTY = 1_000_000;
export const DEFAULT_SHEET_THRESHOLD = 2;
export const DEFAULT_LOW_THRESHOLDS: LowThresholds = {
  minus: 2,
  plus: 2,
  mix: 2,
};

export const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function normalizeArabicDigits(raw: string): string {
  return raw.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export function getMovementKind(record: Pick<SaleRecord, 'kind'>): MovementKind {
  return record.kind ?? 'sale';
}

export function cellKey(sph: string, cyl: string): string {
  return `${sph}|${cyl}`;
}

export function finishedDocId(sheetId: SheetId, sph: string, cyl: string): string {
  const clean = (v: string) => v.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${sheetId}__${clean(sph)}__${clean(cyl)}`.slice(0, 128);
}

export function formatLensName(sheetName: string, sph: string, cyl: string): string {
  return `${sheetName} — SPH ${sph} / CYL ${cyl}`;
}

export function applyPowerSign(power: string, sign: '+' | '-'): string {
  const clean = power.trim();
  if (!clean) return '';
  if (clean.toLowerCase() === 'plano') return 'plano';
  if (clean.startsWith('+') || clean.startsWith('-')) return clean;
  const num = Number.parseFloat(clean);
  if (Number.isFinite(num) && num === 0) return clean;
  return `${sign}${clean}`;
}

export function getSignedLensPowers(
  sheetId: SheetId,
  sheetName: string,
  sph: string,
  cyl: string,
): { sph: string; cyl: string } {
  const name = sheetName.trim();
  if (sheetId === 'minus' || /\(\s*-\s*\)|-\s*b[.-]?n|\bminus\b|سالب/i.test(name)) {
    return {
      sph: applyPowerSign(sph, '-'),
      cyl: applyPowerSign(cyl, '-'),
    };
  }
  if (sheetId === 'plus' || /\(\s*\+\s*\)|\+\s*b[.-]?n|\bplus\b|موجب/i.test(name)) {
    return {
      sph: applyPowerSign(sph, '+'),
      cyl: applyPowerSign(cyl, '+'),
    };
  }
  if (sheetId === 'mix' || /\bmix\b|مختلط/i.test(name)) {
    return {
      sph: applyPowerSign(sph, '+'),
      cyl: applyPowerSign(cyl, '-'),
    };
  }
  return {
    sph: sph.trim(),
    cyl: cyl.trim(),
  };
}

export function normalizePower(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[٫,،]/g, '.');
  if (!cleaned) return '';
  if (cleaned.toLowerCase() === 'plano') return 'plano';
  const parsed = Number.parseFloat(cleaned);
  if (!Number.isNaN(parsed) && Number.isFinite(parsed)) {
    return parsed.toFixed(2);
  }
  return cleaned;
}

export function powerOrder(value: string): number {
  if (value === 'plano') return -1;
  const parsed = Number.parseFloat(value);
  return Number.isNaN(parsed) ? 1e9 : parsed;
}

export function toLocalYearMonth(epochMs: number): string {
  const d = new Date(epochMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function toLocalDateKey(epochMs: number): string {
  const d = new Date(epochMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
