import { CustomerRecord, USAGE_TYPE_LABELS } from '../types/optics';
import type { OrderStepKey } from '../tracking/types';

export const LEGACY_PLACEHOLDER_TRACKING_PORTAL_URL =
  'https://mido-optics-tracking.vercel.app';

export const LEGACY_VERCEL_PIN_PORTAL_URL =
  'https://mido-optics-servies-czf492mtx-ahmed-b7cd.vercel.app';

export const DEFAULT_SUGGESTED_TRACKING_PORTAL_URL =
  'https://mido-rho.vercel.app';

const ORDERED_STEP_KEYS: Array<Exclude<OrderStepKey, 'delivered'>> = [
  'received',
  'ready',
];

export interface TrackingSyncPayload {
  trackingCode: string;
  orderNumber: string;
  orderDate: string;
  expectedPickupDate: string;
  status: OrderStepKey;
  statusIndex: number;
  delivered: boolean;
  branchName: { ar: string; en: string };
  product: {
    category: 'distance' | 'reading';
    frameName: string;
    frameColor: { ar: string; en: string };
    lensType: { ar: string; en: string };
    usageType: 'distance' | 'reading' | 'distance_reading' | '';
    quantity: number;
    orderNote: { ar: string; en: string };
  };
  timeline: Array<{
    step: Exclude<OrderStepKey, 'delivered'>;
    completedAt: number | null;
  }>;
  pinHash: string;
}

export function sanitizeTrackingPortalUrl(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().slice(0, 200);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocal) {
      return '';
    }
    const cleanPath =
      parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export function resolveEffectiveTrackingPortalUrl(raw: unknown): string {
  const cleaned = sanitizeTrackingPortalUrl(raw);
  if (
    !cleaned ||
    cleaned === LEGACY_PLACEHOLDER_TRACKING_PORTAL_URL ||
    cleaned === LEGACY_VERCEL_PIN_PORTAL_URL
  ) {
    return DEFAULT_SUGGESTED_TRACKING_PORTAL_URL;
  }
  return cleaned;
}

export function deriveTrackingCode(
  customer: Pick<CustomerRecord, 'id' | 'tok'>
): string {
  const fromTok = String(customer.tok || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (fromTok.length >= 4) {
    return `MDO-${fromTok.slice(0, 4)}`;
  }
  const fromId = String(customer.id || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const suffix = (fromId || 'ORDER').slice(-4).padStart(4, '0');
  return `MDO-${suffix}`;
}

export const DEFAULT_INVOICE_QR_URL = 'https://linktr.ee/ahmeddres66';

export const PIN_HASH_REGEX = /^sha256\$[a-f0-9]{32}\$[a-f0-9]{64}$/;

export function isValidPinHashFormat(raw: unknown): boolean {
  return typeof raw === 'string' && PIN_HASH_REGEX.test(raw.trim());
}

export function sanitizeLinktreeUrl(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().slice(0, 200);
  if (!trimmed) return '';
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate =
    !hasScheme && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString().slice(0, 200);
  } catch {
    return '';
  }
}

export function resolveInvoiceQrUrl(customUrl?: unknown): string {
  const clean = sanitizeLinktreeUrl(customUrl);
  return clean || DEFAULT_INVOICE_QR_URL;
}

export function sanitizeTrackingPin(raw: unknown): string {
  const cleaned = String(raw ?? '').trim();
  if (!/^[A-Za-z0-9]{4,12}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function generateTrackingPin(): string {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    const num = 1000 + (buf[0] % 9000);
    return String(num);
  }
  return String(1000 + Math.floor(Math.random() * 9000));
}

export async function hashPinSha256Salted(pin: string): Promise<string> {
  const cleanPin = sanitizeTrackingPin(pin);
  if (!cleanPin) {
    throw new Error('Invalid tracking PIN');
  }
  const saltBytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(saltBytes);
  } else {
    for (let i = 0; i < saltBytes.length; i += 1) {
      saltBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const saltHex = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable');
  }
  const encoded = new TextEncoder().encode(`${saltHex}:${cleanPin}`);
  const digestBuffer = await subtle.digest('SHA-256', encoded);
  const hashHex = Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `sha256$${saltHex}$${hashHex}`;
}

export async function verifyPinSha256Salted(
  pin: string,
  pinHash: string
): Promise<boolean> {
  const cleanPin = sanitizeTrackingPin(pin);
  const cleanHash = String(pinHash ?? '').trim();
  if (!cleanPin || !isValidPinHashFormat(cleanHash)) {
    return false;
  }
  const [, saltHex, expectedHex] = cleanHash.split('$');
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable');
  }
  const encoded = new TextEncoder().encode(`${saltHex}:${cleanPin}`);
  const digestBuffer = await subtle.digest('SHA-256', encoded);
  const actualHex = Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (actualHex.length !== expectedHex.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < actualHex.length; i += 1) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

export function buildStandaloneTrackingUrl(
  portalBaseUrl: string,
  trackingCode: string
): string {
  const cleanPortal = sanitizeTrackingPortalUrl(portalBaseUrl);
  const cleanCode = trackingCode.trim().toUpperCase();
  if (!cleanPortal) return '';
  return `${cleanPortal}/?code=${encodeURIComponent(cleanCode)}`;
}

export function buildTrackingSyncPayload(params: {
  customer: CustomerRecord;
  shopName?: string;
  pinHash: string;
}): TrackingSyncPayload {
  const { customer, shopName = 'MIDO OPTICS', pinHash } = params;
  const trackingCode = deriveTrackingCode(customer);
  const isReady = Math.trunc(Number(customer.status) || 0) >= 4;
  const statusIndex = isReady ? 4 : 0;
  const delivered = Boolean(customer.delivered);
  const status: OrderStepKey = delivered
    ? 'delivered'
    : isReady
      ? 'ready'
      : 'received';

  const orderDateRaw = String(customer.date || '').trim();
  const orderDate = /^\d{4}-\d{2}-\d{2}/.test(orderDateRaw)
    ? orderDateRaw.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const pickupRaw = String(customer.pickupDate || '').trim();
  const expectedPickupDate = /^\d{4}-\d{2}-\d{2}$/.test(pickupRaw)
    ? pickupRaw
    : '';

  const usageType =
    customer.usageType === 'distance' ||
    customer.usageType === 'reading' ||
    customer.usageType === 'distance_reading'
      ? customer.usageType
      : '';
  const category = usageType === 'reading' ? 'reading' : 'distance';
  const cleanShop = String(shopName || 'MIDO OPTICS').trim().slice(0, 80) || 'MIDO OPTICS';
  const glassesCount = Array.isArray(customer.glassesItems) && customer.glassesItems.length > 0
    ? customer.glassesItems.length
    : 1;

  const timeline = ORDERED_STEP_KEYS.map((step) => {
    const histIdx = step === 'ready' ? 4 : 0;
    const rawTs = Array.isArray(customer.hist) ? customer.hist[histIdx] : null;
    const completedAt =
      histIdx <= statusIndex && typeof rawTs === 'number' && Number.isFinite(rawTs)
        ? Math.trunc(rawTs)
        : null;
    return { step, completedAt };
  });

  const usageNoteAr = usageType
    ? `تجهيز نظارة ${USAGE_TYPE_LABELS[usageType]}`
    : 'تجهيز ومعايرة دقيقة للعدسات الطبية';
  const usageNoteEn =
    usageType === 'reading'
      ? 'Precision reading lens crafting & optical check'
      : usageType === 'distance_reading'
      ? 'Precision distance & reading optical crafting'
      : 'Precision optical edging and calibration';

  return {
    trackingCode,
    orderNumber: trackingCode,
    orderDate,
    expectedPickupDate,
    status,
    statusIndex,
    delivered,
    branchName: {
      ar: `${cleanShop} — متابعة الطلبات`,
      en: `${cleanShop} — Order Boutique`,
    },
    product: {
      category,
      frameName:
        String(customer.frame || '').trim().slice(0, 120) ||
        'MIDO Signature Optical Frame',
      frameColor: {
        ar: 'اختيار العميل',
        en: 'Custom Selected Finish',
      },
      lensType: {
        ar:
          String(customer.lens || '').trim().slice(0, 180) ||
          'عدسات طبية عالية النقاء',
        en:
          String(customer.lens || '').trim().slice(0, 180) ||
          'Precision Optical Lenses',
      },
      usageType,
      quantity: Math.max(1, Math.min(20, glassesCount)),
      orderNote: {
        ar: usageNoteAr,
        en: usageNoteEn,
      },
    },
    timeline,
    pinHash,
  };
}
