import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  LocalizedText,
  OpticalUsageCategory,
  OrderStepKey,
  PublicTrackedOrder,
  TrackingHealthResponse,
  TrackingTimelineStep,
  TrackingVerifyResponse,
  VerificationSourceMode,
} from '../src/tracking/types.js';

export interface StoredTrackingOrderRecord {
  orderNumber: string;
  orderDate: string;
  expectedPickupDate: string;
  status?: OrderStepKey;
  statusIndex?: number;
  delivered?: boolean;
  branchName?: Partial<LocalizedText> | string;
  product?: {
    category?: OpticalUsageCategory | string;
    frameName?: string;
    frameColor?: Partial<LocalizedText> | string;
    lensType?: Partial<LocalizedText> | string;
    usageType?: 'distance' | 'reading' | '' | string;
    quantity?: number;
    orderNote?: Partial<LocalizedText> | string;
  };
  timeline?: Array<{
    step?: string;
    completedAt?: number | null;
  }>;
  pinHash: string;
  [extraKey: string]: unknown;
}

const ORDERED_STEPS: Array<Exclude<OrderStepKey, 'delivered'>> = [
  'received',
  'lenses_ordered',
  'lenses_arrived',
  'fitting',
  'ready',
];

export function normalizeTrackingCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9-]{4,24}$/.test(cleaned)) return null;
  return cleaned;
}

export function normalizeVerificationPin(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const cleaned = String(raw).trim();
  if (!/^[A-Za-z0-9]{4,12}$/.test(cleaned)) return null;
  return cleaned;
}

export function hashTrackingPin(pin: string, saltHex?: string): string {
  const cleanPin = normalizeVerificationPin(pin);
  if (!cleanPin) {
    throw new Error('Invalid PIN format for hashing');
  }
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const cost = 16384;
  const blockSize = 8;
  const parallelization = 1;
  const derived = crypto.scryptSync(cleanPin, salt, 32, {
    N: cost,
    r: blockSize,
    p: parallelization,
  });
  return `scrypt$${cost}$${blockSize}$${parallelization}$${salt}$${derived.toString('hex')}`;
}

export function verifyPinAgainstHash(pin: string, storedHash: unknown): boolean {
  if (typeof storedHash !== 'string' || !storedHash) return false;
  const cleanPin = normalizeVerificationPin(pin);
  if (!cleanPin) return false;

  try {
    if (storedHash.startsWith('scrypt$')) {
      const parts = storedHash.split('$');
      if (parts.length !== 6) return false;
      const cost = Number(parts[1]);
      const blockSize = Number(parts[2]);
      const parallelization = Number(parts[3]);
      const salt = parts[4];
      const expectedHex = parts[5];
      if (
        !Number.isInteger(cost) ||
        cost < 1024 ||
        cost > 65536 ||
        !Number.isInteger(blockSize) ||
        !Number.isInteger(parallelization) ||
        !/^[a-f0-9]{16,64}$/i.test(salt) ||
        !/^[a-f0-9]{64,128}$/i.test(expectedHex)
      ) {
        return false;
      }
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const derivedBuf = crypto.scryptSync(cleanPin, salt, expectedBuf.length, {
        N: cost,
        r: blockSize,
        p: parallelization,
      });
      if (derivedBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, expectedBuf);
    }

    if (storedHash.startsWith('sha256$')) {
      const parts = storedHash.split('$');
      if (parts.length !== 3) return false;
      const salt = parts[1];
      const expectedHex = parts[2];
      if (!salt || !/^[a-f0-9]{64}$/i.test(expectedHex)) return false;
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const derivedBuf = crypto
        .createHash('sha256')
        .update(`${salt}:${cleanPin}`, 'utf8')
        .digest();
      if (derivedBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, expectedBuf);
    }

    if (/^[a-f0-9]{64}$/i.test(storedHash)) {
      const expectedBuf = Buffer.from(storedHash, 'hex');
      const derivedBuf = crypto.createHash('sha256').update(cleanPin, 'utf8').digest();
      if (derivedBuf.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, expectedBuf);
    }

    return false;
  } catch {
    return false;
  }
}

interface RateBucket {
  failures: number;
  resetAtMs: number;
}

export class TrackingRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();
  private readonly windowMs: number;
  private readonly maxPerCode: number;
  private readonly maxPerIp: number;
  private readonly nowFn: () => number;

  constructor(options?: {
    windowMs?: number;
    maxPerCode?: number;
    maxPerIp?: number;
    nowFn?: () => number;
  }) {
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
    this.maxPerCode = options?.maxPerCode ?? 6;
    this.maxPerIp = options?.maxPerIp ?? 20;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  private pruneExpired(now: number): void {
    if (this.buckets.size < 1500) return;
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.resetAtMs <= now) {
        this.buckets.delete(key);
      }
    }
  }

  private checkBucket(key: string, limit: number, now: number): number {
    const existing = this.buckets.get(key);
    if (!existing) return 0;
    if (existing.resetAtMs <= now) {
      this.buckets.delete(key);
      return 0;
    }
    if (existing.failures >= limit) {
      return Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000));
    }
    return 0;
  }

  check(ip: string, code: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const now = this.nowFn();
    this.pruneExpired(now);
    const safeIp = ip || 'unknown';
    const ipWait = this.checkBucket(`ip:${safeIp}`, this.maxPerIp, now);
    const codeWait = this.checkBucket(`code:${safeIp}::${code}`, this.maxPerCode, now);
    const retryAfterSeconds = Math.max(ipWait, codeWait);
    if (retryAfterSeconds > 0) {
      return { allowed: false, retryAfterSeconds };
    }
    return { allowed: true };
  }

  recordFailure(ip: string, code: string): void {
    const now = this.nowFn();
    const safeIp = ip || 'unknown';
    for (const key of [`ip:${safeIp}`, `code:${safeIp}::${code}`]) {
      const existing = this.buckets.get(key);
      if (!existing || existing.resetAtMs <= now) {
        this.buckets.set(key, { failures: 1, resetAtMs: now + this.windowMs });
      } else {
        existing.failures += 1;
      }
    }
  }

  recordSuccess(ip: string, code: string): void {
    const safeIp = ip || 'unknown';
    this.buckets.delete(`code:${safeIp}::${code}`);
  }
}

const defaultRateLimiter = new TrackingRateLimiter();

function resolveLocalized(
  raw: unknown,
  fallbackAr: string,
  fallbackEn: string
): LocalizedText {
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim().slice(0, 180);
    return { ar: trimmed, en: trimmed };
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const ar = typeof obj.ar === 'string' && obj.ar.trim() ? obj.ar.trim().slice(0, 180) : '';
    const en = typeof obj.en === 'string' && obj.en.trim() ? obj.en.trim().slice(0, 180) : '';
    if (ar || en) {
      return { ar: ar || en, en: en || ar };
    }
  }
  return { ar: fallbackAr, en: fallbackEn };
}

function clampStatusIndex(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(4, Math.trunc(num)));
}

function resolveStatusStep(record: StoredTrackingOrderRecord): {
  status: OrderStepKey;
  statusIndex: number;
  delivered: boolean;
} {
  const delivered = Boolean(record.delivered || record.status === 'delivered');
  if (delivered) {
    return { status: 'delivered', statusIndex: 4, delivered: true };
  }
  if (typeof record.status === 'string') {
    const idx = ORDERED_STEPS.indexOf(record.status as Exclude<OrderStepKey, 'delivered'>);
    if (idx !== -1) {
      return { status: ORDERED_STEPS[idx], statusIndex: idx, delivered: false };
    }
  }
  const idx = clampStatusIndex(record.statusIndex ?? 0);
  return { status: ORDERED_STEPS[idx], statusIndex: idx, delivered: false };
}

function normalizeTimeline(
  rawTimeline: StoredTrackingOrderRecord['timeline'],
  statusIndex: number
): TrackingTimelineStep[] {
  const incomingByStep = new Map<string, number | null>();
  if (Array.isArray(rawTimeline)) {
    for (const item of rawTimeline) {
      if (!item || typeof item !== 'object') continue;
      const step = typeof item.step === 'string' ? item.step : '';
      const ts =
        typeof item.completedAt === 'number' && Number.isFinite(item.completedAt)
          ? Math.trunc(item.completedAt)
          : null;
      if (step) {
        incomingByStep.set(step, ts);
      }
    }
  }

  return ORDERED_STEPS.map((step, idx) => ({
    step,
    completedAt: idx <= statusIndex ? (incomingByStep.get(step) ?? null) : null,
  }));
}

/**
 * Projects a raw RTDB order record onto a strict public tracking payload.
 * Intentionally strips any customer PII (phone, email, address, Rx, billing).
 */
export function projectPublicTrackedOrder(
  code: string,
  record: StoredTrackingOrderRecord
): PublicTrackedOrder {
  const { status, statusIndex, delivered } = resolveStatusStep(record);
  const rawProduct = (record.product && typeof record.product === 'object'
    ? record.product
    : {}) as NonNullable<StoredTrackingOrderRecord['product']>;

  const rawCategory = String(rawProduct.category || 'distance');
  const category: OpticalUsageCategory =
    rawCategory === 'reading' ||
    rawCategory === 'sunglasses' ||
    rawCategory === 'accessory' ||
    rawCategory === 'other'
      ? rawCategory
      : 'distance';

  const usageType =
    rawProduct.usageType === 'distance' ||
    rawProduct.usageType === 'reading' ||
    rawProduct.usageType === 'distance_reading'
      ? rawProduct.usageType
      : '';

  const quantityRaw = Number(rawProduct.quantity);
  const quantity =
    Number.isFinite(quantityRaw) && quantityRaw >= 1 && quantityRaw <= 20
      ? Math.trunc(quantityRaw)
      : 1;

  return {
    orderNumber:
      typeof record.orderNumber === 'string' && record.orderNumber.trim()
        ? record.orderNumber.trim().slice(0, 32)
        : code,
    orderDate:
      typeof record.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(record.orderDate)
        ? record.orderDate.slice(0, 10)
        : '',
    expectedPickupDate:
      typeof record.expectedPickupDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}/.test(record.expectedPickupDate)
        ? record.expectedPickupDate.slice(0, 10)
        : '',
    status,
    statusIndex,
    delivered,
    branchName: resolveLocalized(
      record.branchName,
      'MIDO OPTICS — الفرع الرئيسي',
      'MIDO OPTICS — Main Boutique'
    ),
    product: {
      category,
      frameName:
        typeof rawProduct.frameName === 'string' && rawProduct.frameName.trim()
          ? rawProduct.frameName.trim().slice(0, 120)
          : 'MIDO Signature Optical Frame',
      frameColor: resolveLocalized(rawProduct.frameColor, 'أسود × ذهبي', 'Black & Gold'),
      lensType: resolveLocalized(
        rawProduct.lensType,
        'عدسات طبية عالية النقاء',
        'Precision Optical Lenses'
      ),
      usageType,
      quantity,
      orderNote: resolveLocalized(rawProduct.orderNote, '', ''),
    },
    timeline: normalizeTimeline(record.timeline, statusIndex),
  };
}

// Deterministic preview sandbox records used ONLY when FIREBASE_DATABASE_URL is not configured.
// Every record stores a real scrypt PIN hash verified identically to live RTDB records.
const PREVIEW_SANDBOX_ORDERS: Record<string, StoredTrackingOrderRecord> = {
  'MDO-2048': {
    orderNumber: 'MDO-2048',
    orderDate: '2026-12-01',
    expectedPickupDate: '2026-12-07',
    status: 'fitting',
    statusIndex: 3,
    delivered: false,
    branchName: {
      ar: 'بوتيك MIDO OPTICS الرئيسي',
      en: 'MIDO OPTICS Main Boutique',
    },
    product: {
      category: 'distance',
      frameName: 'Tom Ford FT5634-B Acetate',
      frameColor: { ar: 'أسود لامع × ذراع ذهبي', en: 'Gloss Black & Brushed Gold' },
      lensType: {
        ar: 'عدسات بلو كات ألماني طبقة حماية مضادة للانعكاس',
        en: 'German Blue-Cut Anti-Reflective 1.67 Lenses',
      },
      usageType: 'distance',
      quantity: 1,
      orderNote: {
        ar: 'تركيب ومعايرة دقيقة لمركز الإبصار',
        en: 'Precision optical edging and pupillary calibration',
      },
    },
    timeline: [
      { step: 'received', completedAt: 1796119200000 },
      { step: 'lenses_ordered', completedAt: 1796194800000 },
      { step: 'lenses_arrived', completedAt: 1796281200000 },
      { step: 'fitting', completedAt: 1796367600000 },
      { step: 'ready', completedAt: null },
    ],
    pinHash: hashTrackingPin('4829', '9e3f01a8b42c7712d5e9114a32f04b7c'),
  },
  'MDO-3190': {
    orderNumber: 'MDO-3190',
    orderDate: '2026-11-28',
    expectedPickupDate: '2026-12-06',
    status: 'ready',
    statusIndex: 4,
    delivered: false,
    branchName: {
      ar: 'بوتيك MIDO OPTICS الرئيسي',
      en: 'MIDO OPTICS Main Boutique',
    },
    product: {
      category: 'sunglasses',
      frameName: 'Cartier CT0287S Aviator Gold',
      frameColor: { ar: 'ذهبي شامبين × عدسة زرقاء متدرجة', en: 'Champagne Gold & Ice Blue Gradient' },
      lensType: {
        ar: 'عدسات شمسية بولارايزد UV400 طبية',
        en: 'Polarized UV400 Prescription Sun Lenses',
      },
      usageType: 'distance',
      quantity: 1,
      orderNote: {
        ar: 'تم اجتياز فحص الجودة النهائي والتعقيم',
        en: 'Passed final optical inspection & ultrasonic cleaning',
      },
    },
    timeline: [
      { step: 'received', completedAt: 1795860000000 },
      { step: 'lenses_ordered', completedAt: 1795946400000 },
      { step: 'lenses_arrived', completedAt: 1796032800000 },
      { step: 'fitting', completedAt: 1796119200000 },
      { step: 'ready', completedAt: 1796205600000 },
    ],
    pinHash: hashTrackingPin('7315', '3a71c5f9e0248b116d4c903e2f8a1d55'),
  },
  'MDO-1904': {
    orderNumber: 'MDO-1904',
    orderDate: '2026-12-04',
    expectedPickupDate: '2026-12-09',
    status: 'lenses_ordered',
    statusIndex: 1,
    delivered: false,
    branchName: {
      ar: 'بوتيك MIDO OPTICS الرئيسي',
      en: 'MIDO OPTICS Main Boutique',
    },
    product: {
      category: 'reading',
      frameName: 'Montblanc MB0129O Rimless Titanium',
      frameColor: { ar: 'تيتانيوم فضي × لمسة ذهبية', en: 'Brushed Titanium & Gold Bridge' },
      lensType: {
        ar: 'عدسات قراءة مالتي كوت فائقة الخفة',
        en: 'Ultra-Light Multi-Coat Reading Lenses',
      },
      usageType: 'reading',
      quantity: 1,
      orderNote: {
        ar: 'تجهيز خاص لإطار تيتانيوم بدون برواز',
        en: 'Custom rimless titanium drill-mount lens crafting',
      },
    },
    timeline: [
      { step: 'received', completedAt: 1796378400000 },
      { step: 'lenses_ordered', completedAt: 1796457600000 },
      { step: 'lenses_arrived', completedAt: null },
      { step: 'fitting', completedAt: null },
      { step: 'ready', completedAt: null },
    ],
    pinHash: hashTrackingPin('2026', '7c22d4a90b813e6f512904ac77b3e118'),
  },
};

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
}

let cachedServiceToken: CachedAccessToken | null = null;

interface ServiceAccountShape {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function parseServiceAccountFromEnv(): ServiceAccountShape | null {
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const jsonString = raw.startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonString) as Partial<ServiceAccountShape>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri:
          typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
            ? parsed.token_uri
            : 'https://oauth2.googleapis.com/token',
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function getGoogleOAuthAccessToken(sa: ServiceAccountShape): Promise<string> {
  if (cachedServiceToken && cachedServiceToken.expiresAtMs > Date.now() + 60_000) {
    return cachedServiceToken.token;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope:
        'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/firebase.database',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      exp: nowSeconds + 3600,
      iat: nowSeconds,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claimSet}`);
  signer.end();
  const signature = signer.sign(sa.private_key).toString('base64url');
  const assertion = `${header}.${claimSet}.${signature}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`OAuth token exchange failed (${response.status})`);
    }
    const payload = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!payload.access_token) {
      throw new Error('OAuth token missing access_token');
    }
    cachedServiceToken = {
      token: payload.access_token,
      expiresAtMs: Date.now() + Math.max(120, Number(payload.expires_in) || 3600) * 1000,
    };
    return cachedServiceToken.token;
  } finally {
    clearTimeout(timer);
  }
}

function getNormalizedRtdbBaseUrl(): string | null {
  const rawUrl = String(process.env.FIREBASE_DATABASE_URL || '').trim();
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    const isLocalEmulator =
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
    if (parsed.protocol !== 'https:' && !isLocalEmulator) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getTrackingVerificationMode(): {
  source: VerificationSourceMode;
  sandboxEnabled: boolean;
} {
  const rtdbUrl = getNormalizedRtdbBaseUrl();
  if (rtdbUrl) {
    return { source: 'firebase-rtdb', sandboxEnabled: false };
  }
  const sandboxDisabled = String(process.env.DISABLE_TRACKING_SANDBOX || '').trim() === 'true';
  return { source: 'preview-sandbox', sandboxEnabled: !sandboxDisabled };
}

export function getTrackingHealthStatus(): TrackingHealthResponse {
  const mode = getTrackingVerificationMode();
  return {
    ok: true,
    service: 'mido-optics-tracking',
    source: mode.source,
    sandboxEnabled: mode.sandboxEnabled,
  };
}

async function fetchTrackingOrderFromFirebaseRtdb(
  rtdbBaseUrl: string,
  code: string
): Promise<StoredTrackingOrderRecord | null> {
  const encodedCode = encodeURIComponent(code);
  const serviceAccount = parseServiceAccountFromEnv();
  const dbSecret = String(process.env.FIREBASE_DATABASE_SECRET || '').trim();

  let requestUrl = `${rtdbBaseUrl}/trackingOrders/${encodedCode}.json`;
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (serviceAccount) {
    const accessToken = await getGoogleOAuthAccessToken(serviceAccount);
    headers.Authorization = `Bearer ${accessToken}`;
  } else if (dbSecret) {
    requestUrl += `?auth=${encodeURIComponent(dbSecret)}`;
  } else {
    throw new Error('Missing Firebase RTDB server credentials');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(requestUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`RTDB lookup failed (${response.status})`);
    }
    const data = (await response.json()) as unknown;
    if (!data || typeof data !== 'object') return null;
    return data as StoredTrackingOrderRecord;
  } finally {
    clearTimeout(timer);
  }
}

export interface VerifyTrackingDependencies {
  rateLimiter?: TrackingRateLimiter;
  fetchOrder?: (code: string) => Promise<StoredTrackingOrderRecord | null>;
  modeOverride?: VerificationSourceMode;
}

export interface VerifyTrackingResult {
  httpStatus: number;
  body: TrackingVerifyResponse;
}

export async function verifyTrackingOrder(
  input: { trackingCode: unknown; pin: unknown; clientIp?: string },
  deps?: VerifyTrackingDependencies
): Promise<VerifyTrackingResult> {
  const code = normalizeTrackingCode(input.trackingCode);
  const pin = normalizeVerificationPin(input.pin);

  if (!code || !pin) {
    return {
      httpStatus: 400,
      body: {
        ok: false,
        code: 'INVALID_INPUT',
        error: {
          ar: 'يرجى إدخال رمز تتبع صحيح (4 أحرف أو أرقام على الأقل) ورمز تحقق PIN مكون من 4 إلى 12 خانة.',
          en: 'Please enter a valid order tracking code (4+ characters) and a 4–12 character verification PIN.',
        },
      },
    };
  }

  const limiter = deps?.rateLimiter ?? defaultRateLimiter;
  const clientIp = (input.clientIp || 'unknown').slice(0, 64);
  const rateCheck = limiter.check(clientIp, code);
  if (!rateCheck.allowed) {
    return {
      httpStatus: 429,
      body: {
        ok: false,
        code: 'RATE_LIMITED',
        retryAfterSeconds: rateCheck.retryAfterSeconds,
        error: {
          ar: 'تم تجاوز عدد محاولات التحقق المسموح بها مؤقتاً. يرجى الانتظار عدة دقائق ثم المحاولة مجدداً.',
          en: 'Too many verification attempts. Please wait a few minutes before trying again.',
        },
      },
    };
  }

  const rtdbBaseUrl = getNormalizedRtdbBaseUrl();
  const mode: VerificationSourceMode =
    deps?.modeOverride ?? (rtdbBaseUrl ? 'firebase-rtdb' : 'preview-sandbox');

  let record: StoredTrackingOrderRecord | null = null;
  try {
    if (deps?.fetchOrder) {
      record = await deps.fetchOrder(code);
    } else if (rtdbBaseUrl) {
      record = await fetchTrackingOrderFromFirebaseRtdb(rtdbBaseUrl, code);
    } else if (String(process.env.DISABLE_TRACKING_SANDBOX || '').trim() !== 'true') {
      record = PREVIEW_SANDBOX_ORDERS[code] ?? null;
    } else {
      return {
        httpStatus: 503,
        body: {
          ok: false,
          code: 'SERVICE_UNAVAILABLE',
          error: {
            ar: 'خدمة التحقق السحابي غير مهيأة حالياً.',
            en: 'Order verification service is not configured yet.',
          },
        },
      };
    }
  } catch {
    return {
      httpStatus: 503,
      body: {
        ok: false,
        code: 'SERVICE_UNAVAILABLE',
        error: {
          ar: 'تعذر الاتصال بقاعدة بيانات التتبع حالياً. حاول مرة أخرى بعد قليل.',
          en: 'Unable to reach the tracking database right now. Please try again shortly.',
        },
      },
    };
  }

  // Always run PIN comparison against a dummy scrypt hash when record doesn't exist
  // to equalize timing and return identical error payload (prevents order code enumeration).
  const DUMMY_HASH =
    'scrypt$16384$8$1$00112233445566778899aabbccddeeff$0000000000000000000000000000000000000000000000000000000000000000';
  const candidateHash = record?.pinHash || DUMMY_HASH;
  const pinMatches = verifyPinAgainstHash(pin, candidateHash);

  if (!record || !pinMatches) {
    limiter.recordFailure(clientIp, code);
    return {
      httpStatus: 401,
      body: {
        ok: false,
        code: 'INVALID_CREDENTIALS',
        error: {
          ar: 'رمز التتبع أو رمز التحقق (PIN) غير صحيح. تأكد من البيانات الموجودة في إيصال الطلب.',
          en: 'Invalid tracking code or verification PIN. Please double-check your order receipt.',
        },
      },
    };
  }

  limiter.recordSuccess(clientIp, code);
  const publicOrder = projectPublicTrackedOrder(code, record);

  return {
    httpStatus: 200,
    body: {
      ok: true,
      source: mode,
      order: publicOrder,
    },
  };
}

function resolveDefaultStoreFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: unknown };
      if (typeof raw?.projectId === 'string' && raw.projectId.trim()) {
        return raw.projectId.trim();
      }
    }
  } catch {
    // ignore fs read errors and fall back to current project id
  }
  return 'mythic-math-hlvvl';
}

function resolveDefaultStoreFirestoreDatabaseId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        firestoreDatabaseId?: unknown;
      };
      if (typeof raw?.firestoreDatabaseId === 'string' && raw.firestoreDatabaseId.trim()) {
        return raw.firestoreDatabaseId.trim();
      }
    }
  } catch {
    // ignore fs read errors and fall back to configured database id
  }
  return 'mido-optics-db2';
}

const DEFAULT_STORE_FIREBASE_PROJECT_ID = resolveDefaultStoreFirebaseProjectId();
const DEFAULT_STORE_FIRESTORE_DATABASE_ID = resolveDefaultStoreFirestoreDatabaseId();
const DEFAULT_SYNC_ADMIN_EMAILS = [
  'ahmeddres66@gmail.com',
  'ah429034@gmail.com',
];
const allowedAccountLookupCache = new Map<string, { allowed: boolean; expiresAtMs: number }>();

async function checkEmailInFirestoreAllowedAccounts(params: {
  email: string;
  rawIdToken: string;
  projectId: string;
  databaseId: string;
}): Promise<boolean> {
  const email = params.email.trim().toLowerCase();
  const cacheKey = `${params.projectId}:${params.databaseId}:${email}`;
  const cached = allowedAccountLookupCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.allowed;
  }

  const emailHash = crypto.createHash('sha256').update(email, 'utf8').digest('hex');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId
  )}/databases/${encodeURIComponent(params.databaseId)}/documents/allowedAccounts/${emailHash}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${params.rawIdToken}` },
      signal: controller.signal,
    });
    if (!resp.ok) {
      allowedAccountLookupCache.set(cacheKey, {
        allowed: false,
        expiresAtMs: Date.now() + 30_000,
      });
      return false;
    }
    const payload = (await resp.json()) as {
      fields?: {
        email?: { stringValue?: string };
        enabled?: { booleanValue?: boolean };
      };
    };
    const docEmail = String(payload.fields?.email?.stringValue || '').trim().toLowerCase();
    const enabled = payload.fields?.enabled?.booleanValue === true;
    const allowed = docEmail === email && enabled;
    allowedAccountLookupCache.set(cacheKey, {
      allowed,
      expiresAtMs: Date.now() + 60_000,
    });
    return allowed;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let cachedFirebaseCerts: Record<string, string> = {};
let cachedFirebaseCertsExpireAt = 0;

async function fetchFirebaseX509Certificates(): Promise<Record<string, string>> {
  if (Date.now() < cachedFirebaseCertsExpireAt && Object.keys(cachedFirebaseCerts).length > 0) {
    return cachedFirebaseCerts;
  }
  const response = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!response.ok) {
    throw new Error('Unable to fetch Firebase signing certificates');
  }
  const certs = (await response.json()) as Record<string, string>;
  const maxAge = Number(
    /max-age=(\d+)/i.exec(response.headers.get('cache-control') || '')?.[1] || 3600
  );
  cachedFirebaseCerts = certs;
  cachedFirebaseCertsExpireAt = Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000;
  return certs;
}

export async function verifyStoreFirebaseIdToken(
  rawToken: string,
  options?: {
    projectId?: string;
    allowedEmails?: Set<string>;
    certificatesOverride?: Record<string, string>;
  }
): Promise<{ valid: boolean; email?: string; uid?: string }> {
  try {
    const parts = rawToken.split('.');
    if (parts.length !== 3 || rawToken.length > 10_000) return { valid: false };
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      exp?: number;
      iat?: number;
    };
    const expectedProjectId =
      (options?.projectId ||
        String(process.env.STORE_FIREBASE_PROJECT_ID || '').trim() ||
        DEFAULT_STORE_FIREBASE_PROJECT_ID);
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      header.alg !== 'RS256' ||
      !header.kid ||
      claims.aud !== expectedProjectId ||
      claims.iss !== `https://securetoken.google.com/${expectedProjectId}` ||
      !claims.sub ||
      claims.sub.length > 128 ||
      claims.email_verified !== true ||
      !claims.email ||
      !claims.exp ||
      claims.exp <= nowSec ||
      !claims.iat ||
      claims.iat > nowSec + 60
    ) {
      return { valid: false };
    }

    const certs = options?.certificatesOverride ?? (await fetchFirebaseX509Certificates());
    const cert = certs[header.kid];
    if (!cert) return { valid: false };
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    if (!verifier.verify(cert, Buffer.from(parts[2], 'base64url'))) {
      return { valid: false };
    }

    const email = claims.email.trim().toLowerCase();
    const configuredAdminEmails = String(process.env.TRACKING_SYNC_ADMIN_EMAILS || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const allowAllVerified =
      String(process.env.TRACKING_ALLOW_ANY_VERIFIED_STORE_USER || '').trim() === 'true';

    if (!allowAllVerified) {
      const allowedSet =
        options?.allowedEmails ??
        new Set(
          configuredAdminEmails.length > 0 ? configuredAdminEmails : DEFAULT_SYNC_ADMIN_EMAILS
        );
      if (!allowedSet.has(email)) {
        if (options?.allowedEmails || configuredAdminEmails.length > 0) {
          return { valid: false };
        }
        const databaseId =
          String(process.env.STORE_FIRESTORE_DATABASE_ID || '').trim() ||
          DEFAULT_STORE_FIRESTORE_DATABASE_ID;
        const dynamicallyAllowed = await checkEmailInFirestoreAllowedAccounts({
          email,
          rawIdToken: rawToken,
          projectId: expectedProjectId,
          databaseId,
        });
        if (!dynamicallyAllowed) {
          return { valid: false };
        }
      }
    }

    return { valid: true, email, uid: claims.sub };
  } catch {
    return { valid: false };
  }
}

export async function authorizeTrackingSyncRequest(params: {
  syncSecretHeader?: string;
  authorizationHeader?: string;
  allowDevFallback?: boolean;
}): Promise<{ authorized: boolean; method: 'secret' | 'firebase-id-token' | 'dev' | 'none' }> {
  const configuredSecret = String(process.env.MIDO_SYNC_SECRET || '').trim();
  const headerSecret = String(params.syncSecretHeader || '').trim();
  if (configuredSecret && headerSecret) {
    const a = Buffer.from(headerSecret, 'utf8');
    const b = Buffer.from(configuredSecret, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { authorized: true, method: 'secret' };
    }
  }

  const authHeader = String(params.authorizationHeader || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (bearerToken) {
    if (configuredSecret) {
      const a = Buffer.from(bearerToken, 'utf8');
      const b = Buffer.from(configuredSecret, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return { authorized: true, method: 'secret' };
      }
    }
    const tokenCheck = await verifyStoreFirebaseIdToken(bearerToken);
    if (tokenCheck.valid) {
      return { authorized: true, method: 'firebase-id-token' };
    }
  }

  if (params.allowDevFallback) {
    return { authorized: true, method: 'dev' };
  }

  return { authorized: false, method: 'none' };
}

function isValidStoredPinHash(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (/^scrypt\$[0-9]+\$[0-9]+\$[0-9]+\$[a-f0-9]{16,64}\$[a-f0-9]{64,128}$/i.test(raw)) {
    return true;
  }
  if (/^sha256\$[a-f0-9]{16,64}\$[a-f0-9]{64}$/i.test(raw)) {
    return true;
  }
  return false;
}

export function sanitizeSyncTrackingRecord(
  raw: unknown
): { code: string; record: StoredTrackingOrderRecord } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const code = normalizeTrackingCode(obj.trackingCode ?? obj.orderNumber);
  if (!code) return null;

  let pinHash = '';
  if (isValidStoredPinHash(obj.pinHash)) {
    pinHash = obj.pinHash;
  } else {
    const rawPin = normalizeVerificationPin(obj.pin);
    if (!rawPin) return null;
    pinHash = hashTrackingPin(rawPin);
  }

  const rawStatusIdx = clampStatusIndex(obj.statusIndex ?? 0);
  const delivered = Boolean(obj.delivered || obj.status === 'delivered');
  const status: OrderStepKey = delivered
    ? 'delivered'
    : typeof obj.status === 'string' &&
        ORDERED_STEPS.includes(obj.status as Exclude<OrderStepKey, 'delivered'>)
      ? (obj.status as Exclude<OrderStepKey, 'delivered'>)
      : ORDERED_STEPS[rawStatusIdx];
  const statusIndex = delivered
    ? 4
    : ORDERED_STEPS.indexOf(status as Exclude<OrderStepKey, 'delivered'>);

  const rawProduct =
    obj.product && typeof obj.product === 'object'
      ? (obj.product as Record<string, unknown>)
      : {};
  const rawCategory = String(rawProduct.category || 'distance');
  const category: OpticalUsageCategory =
    rawCategory === 'reading' ||
    rawCategory === 'sunglasses' ||
    rawCategory === 'accessory' ||
    rawCategory === 'other'
      ? rawCategory
      : 'distance';
  const usageType =
    rawProduct.usageType === 'distance' || rawProduct.usageType === 'reading'
      ? rawProduct.usageType
      : '';
  const qtyNum = Number(rawProduct.quantity);
  const quantity = Number.isFinite(qtyNum) && qtyNum >= 1 && qtyNum <= 20 ? Math.trunc(qtyNum) : 1;

  const orderDate =
    typeof obj.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(obj.orderDate)
      ? obj.orderDate.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const expectedPickupDate =
    typeof obj.expectedPickupDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(obj.expectedPickupDate)
      ? obj.expectedPickupDate.slice(0, 10)
      : '';

  return {
    code,
    record: {
      orderNumber: code,
      orderDate,
      expectedPickupDate,
      status,
      statusIndex,
      delivered,
      branchName: resolveLocalized(
        obj.branchName,
        'MIDO OPTICS — الفرع الرئيسي',
        'MIDO OPTICS — Main Boutique'
      ),
      product: {
        category,
        frameName:
          typeof rawProduct.frameName === 'string' && rawProduct.frameName.trim()
            ? rawProduct.frameName.trim().slice(0, 120)
            : 'MIDO Signature Optical Frame',
        frameColor: resolveLocalized(rawProduct.frameColor, 'أسود × ذهبي', 'Black & Gold'),
        lensType: resolveLocalized(
          rawProduct.lensType,
          'عدسات طبية عالية النقاء',
          'Precision Optical Lenses'
        ),
        usageType,
        quantity,
        orderNote: resolveLocalized(rawProduct.orderNote, '', ''),
      },
      timeline: normalizeTimeline(
        obj.timeline as StoredTrackingOrderRecord['timeline'],
        statusIndex
      ),
      pinHash,
    },
  };
}

async function writeTrackingOrderToFirebaseRtdb(
  rtdbBaseUrl: string,
  code: string,
  record: StoredTrackingOrderRecord | null
): Promise<void> {
  const encodedCode = encodeURIComponent(code);
  const serviceAccount = parseServiceAccountFromEnv();
  const dbSecret = String(process.env.FIREBASE_DATABASE_SECRET || '').trim();

  let requestUrl = `${rtdbBaseUrl}/trackingOrders/${encodedCode}.json`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  if (serviceAccount) {
    const accessToken = await getGoogleOAuthAccessToken(serviceAccount);
    headers.Authorization = `Bearer ${accessToken}`;
  } else if (dbSecret) {
    requestUrl += `?auth=${encodeURIComponent(dbSecret)}`;
  } else {
    throw new Error('Missing Firebase RTDB server credentials');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(requestUrl, {
      method: record ? 'PUT' : 'DELETE',
      headers,
      body: record ? JSON.stringify(record) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`RTDB write failed (${response.status})`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function syncTrackingOrders(
  inputs: unknown[],
  deps?: {
    writeOrder?: (code: string, record: StoredTrackingOrderRecord) => Promise<void>;
    modeOverride?: VerificationSourceMode;
  }
): Promise<{
  httpStatus: number;
  body: {
    ok: boolean;
    source: VerificationSourceMode;
    syncedCodes: string[];
    skippedCount: number;
    error?: string;
  };
}> {
  const normalizedList = inputs
    .slice(0, 150)
    .map(sanitizeSyncTrackingRecord)
    .filter(
      (item): item is { code: string; record: StoredTrackingOrderRecord } => item !== null
    );

  if (normalizedList.length === 0) {
    return {
      httpStatus: 400,
      body: {
        ok: false,
        source: deps?.modeOverride ?? getTrackingVerificationMode().source,
        syncedCodes: [],
        skippedCount: inputs.length,
        error: 'No valid tracking order payload provided.',
      },
    };
  }

  const rtdbBaseUrl = getNormalizedRtdbBaseUrl();
  const mode: VerificationSourceMode =
    deps?.modeOverride ?? (rtdbBaseUrl ? 'firebase-rtdb' : 'preview-sandbox');
  const syncedCodes: string[] = [];

  try {
    for (const item of normalizedList) {
      if (deps?.writeOrder) {
        await deps.writeOrder(item.code, item.record);
      } else if (rtdbBaseUrl) {
        await writeTrackingOrderToFirebaseRtdb(rtdbBaseUrl, item.code, item.record);
      } else if (String(process.env.DISABLE_TRACKING_SANDBOX || '').trim() !== 'true') {
        PREVIEW_SANDBOX_ORDERS[item.code] = item.record;
      } else {
        throw new Error('Tracking database is not configured');
      }
      syncedCodes.push(item.code);
    }

    return {
      httpStatus: 200,
      body: {
        ok: true,
        source: mode,
        syncedCodes,
        skippedCount: inputs.length - normalizedList.length,
      },
    };
  } catch (err) {
    return {
      httpStatus: 503,
      body: {
        ok: false,
        source: mode,
        syncedCodes,
        skippedCount: inputs.length - syncedCodes.length,
        error: err instanceof Error ? err.message : 'Unable to sync tracking order',
      },
    };
  }
}

export async function removeTrackingOrder(
  rawCode: unknown,
  deps?: {
    deleteOrder?: (code: string) => Promise<void>;
    modeOverride?: VerificationSourceMode;
  }
): Promise<{
  httpStatus: number;
  body: { ok: boolean; source: VerificationSourceMode; deletedCode?: string; error?: string };
}> {
  const code = normalizeTrackingCode(rawCode);
  if (!code) {
    return {
      httpStatus: 400,
      body: {
        ok: false,
        source: deps?.modeOverride ?? getTrackingVerificationMode().source,
        error: 'Invalid trackingCode',
      },
    };
  }

  const rtdbBaseUrl = getNormalizedRtdbBaseUrl();
  const mode: VerificationSourceMode =
    deps?.modeOverride ?? (rtdbBaseUrl ? 'firebase-rtdb' : 'preview-sandbox');

  try {
    if (deps?.deleteOrder) {
      await deps.deleteOrder(code);
    } else if (rtdbBaseUrl) {
      await writeTrackingOrderToFirebaseRtdb(rtdbBaseUrl, code, null);
    } else if (String(process.env.DISABLE_TRACKING_SANDBOX || '').trim() !== 'true') {
      delete PREVIEW_SANDBOX_ORDERS[code];
    } else {
      throw new Error('Tracking database is not configured');
    }

    return {
      httpStatus: 200,
      body: {
        ok: true,
        source: mode,
        deletedCode: code,
      },
    };
  } catch (err) {
    return {
      httpStatus: 503,
      body: {
        ok: false,
        source: mode,
        error: err instanceof Error ? err.message : 'Unable to delete tracking order',
      },
    };
  }
}

