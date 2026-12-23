import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();
import ExcelJS from 'exceljs';
import {
  authorizeTrackingSyncRequest,
  getTrackingHealthStatus,
  removeTrackingOrder,
  syncTrackingOrders,
  verifyStoreFirebaseIdToken,
  verifyTrackingOrder,
} from './server/trackingService';
import {
  runAssistant,
  runAssistantStream,
  runFashionIntelligence,
  synthesizeAssistantSpeech,
  synthesizeAssistantSpeechStream,
  transcribeAssistantAudio,
} from './server/assistantService';
import {
  extractWebPageSafely,
  getAiEventLogs,
  getAiServicesStatus,
  runAiConnectionTests,
  searchEyewearImagesWithPexels,
  searchWebWithTavily,
} from './server/aiProviders';
import {
  attachLiveVoiceWebSocket,
  issueLiveVoiceTicket,
} from './server/liveVoiceBridge';
import {
  extractCategoriesFromTypesTs,
  parseGitHubInventoryText,
  parseGitHubRepoUrl,
  rankGitHubInventoryFiles,
  sanitizeGitHubRelativePath,
  type GitHubCatalogCandidateItem,
} from './src/inventory/lib/githubImport';
import type { InvBackupPayload } from './src/inventory/types';

function readCliFlag(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const parsedCliPort = Number(readCliFlag('--port'));
const PORT =
  Number.isInteger(parsedCliPort) && parsedCliPort > 0 && parsedCliPort <= 65535
    ? parsedCliPort
    : Number(process.env.PORT) || 3000;
const HOST = (readCliFlag('--host') || process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.cwd(), '.data');
const WEBHOOK_ORDERS_FILE = path.resolve(DATA_DIR, 'webhook-orders.json');
const WEBHOOK_DELETED_CODES_FILE = path.resolve(DATA_DIR, 'deleted-web-order-codes.json');
const STOREFRONT_CATALOG_FILE = path.resolve(DATA_DIR, 'storefront-catalog.json');
const STOREFRONT_PROJECT_ID = 'gen-lang-client-0748882445';
const STOREFRONT_DATABASE_ID = 'ai-studio-midooptics-b2b8b67a-82b2-4742-970e-5fe3b0f6abca';
const STOREFRONT_PRIMARY_ADMIN_EMAILS = new Set([
  'a3972098@gmail.com',
  'ah429034@gmail.com',
  'ahmeddres66@gmail.com',
  'm43688481@gmail.com',
  'm64152228@gmail.com',
]);
const STOREFRONT_ALLOWED_HOSTS = new Set([
  'mido-web-site.vercel.app',
  ...String(process.env.MIDO_STOREFRONT_ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
]);

let firebaseSigningCertificates: Record<string, string> = {};
let firebaseSigningCertificatesExpireAt = 0;
const verifiedStorefrontAdmins = new Map<string, number>();

interface IncomingOrderRecord {
  id: string;
  orderCode: string;
  invoiceNumber: string;
  orderType: 'standard' | 'preorder';
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  items: unknown[];
  prescription: Record<string, unknown> | null;
  frameSubtotal: number;
  lensSubtotal: number;
  total: number;
  status: string;
  source: 'webhook';
  createdAtMs: number;
  updatedAtMs: number;
}

function clampNum(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(10_000_000, num);
}

function cleanOrderId(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned ? `wo_${cleaned}`.slice(0, 64) : `wo_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
}

function readPersistedOrders(): IncomingOrderRecord[] {
  try {
    if (!fs.existsSync(WEBHOOK_ORDERS_FILE)) return [];
    const raw = fs.readFileSync(WEBHOOK_ORDERS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as IncomingOrderRecord[]) : [];
  } catch {
    return [];
  }
}

function writePersistedOrders(orders: IncomingOrderRecord[]): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(WEBHOOK_ORDERS_FILE, JSON.stringify(orders.slice(0, 200), null, 2), 'utf8');
  } catch {
    // Keep serving in-memory even if filesystem is read-only
  }
}

function readDeletedOrderCodes(): string[] {
  try {
    if (!fs.existsSync(WEBHOOK_DELETED_CODES_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(WEBHOOK_DELETED_CODES_FILE, 'utf8'));
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.map((code) => String(code || '').trim().toUpperCase()).filter(Boolean)))
      : [];
  } catch {
    return [];
  }
}

function writeDeletedOrderCodes(codes: Set<string>): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(
      WEBHOOK_DELETED_CODES_FILE,
      JSON.stringify(Array.from(codes), null, 2),
      'utf8'
    );
  } catch {
    // Keep the in-memory tombstones active when the filesystem is read-only.
  }
}

interface LocalCatalogProduct {
  id: string;
  name: string;
  category: 'medical_glasses' | 'sunglasses' | 'lenses' | 'contact_lenses' | 'accessories';
  price: number;
  brand?: string;
  discountPrice?: number;
  featured?: boolean;
  newArrival?: boolean;
  colors: string[];
  available: boolean;
  notes: string;
  photo: string;
  createdAtMs: number;
  updatedAtMs: number;
}

function normalizeLocalCatalogProduct(raw: unknown): LocalCatalogProduct | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name ?? '').trim().slice(0, 120);
  if (!name) return null;
  const rawCategory = String(obj.category ?? 'medical_glasses');
  const category: LocalCatalogProduct['category'] =
    rawCategory === 'sunglasses' ||
    rawCategory === 'lenses' ||
    rawCategory === 'contact_lenses' ||
    rawCategory === 'accessories'
      ? rawCategory
      : 'medical_glasses';
  const rawId = String(obj.id ?? '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64);
  const id = rawId || `wp_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const price = clampNum(obj.price, 0);
  const discountRaw = Number(obj.discountPrice);
  const discountPrice = Number.isFinite(discountRaw) && discountRaw > 0 && discountRaw < price ? discountRaw : undefined;
  const rawColors = Array.isArray(obj.colors) ? obj.colors : [];
  const colors = Array.from(
    new Set(rawColors.map((c) => String(c ?? '').trim().slice(0, 40)).filter(Boolean))
  ).slice(0, 15);
  const photoRaw = String(obj.photo ?? '').trim();
  const photo =
    (photoRaw.startsWith('data:image/') && photoRaw.length <= 350_000) ||
    (/^https?:\/\//i.test(photoRaw) && photoRaw.length <= 1500) ||
    (photoRaw.startsWith('/') && !photoRaw.startsWith('//') && photoRaw.length <= 500)
      ? photoRaw
      : '';
  const createdAtMs = typeof obj.createdAtMs === 'number' && Number.isFinite(obj.createdAtMs) ? Math.trunc(obj.createdAtMs) : Date.now();
  const updatedAtMs = typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs) ? Math.trunc(obj.updatedAtMs) : createdAtMs;

  return {
    id,
    name,
    category,
    price,
    ...(typeof obj.brand === 'string' && obj.brand.trim() ? { brand: obj.brand.trim().slice(0, 100) } : {}),
    ...(discountPrice !== undefined ? { discountPrice } : {}),
    featured: obj.featured === true,
    newArrival: obj.newArrival === true,
    colors: colors.length > 0 ? colors : ['أساسي'],
    available: typeof obj.available === 'boolean' ? obj.available : true,
    notes: String(obj.notes ?? '').trim().slice(0, 240),
    photo,
    createdAtMs,
    updatedAtMs,
  };
}

function readPersistedCatalog(): LocalCatalogProduct[] {
  try {
    if (!fs.existsSync(STOREFRONT_CATALOG_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(STOREFRONT_CATALOG_FILE, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeLocalCatalogProduct)
      .filter((item): item is LocalCatalogProduct => item !== null)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return [];
  }
}

function writePersistedCatalog(items: LocalCatalogProduct[]): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STOREFRONT_CATALOG_FILE, JSON.stringify(items.slice(0, 500), null, 2), 'utf8');
  } catch {
    // Keep serving in-memory even if filesystem is read-only
  }
}

let webhookOrders: IncomingOrderRecord[] = readPersistedOrders();
let deletedWebhookOrderCodes = new Set(readDeletedOrderCodes());
let localCatalogProducts: LocalCatalogProduct[] = readPersistedCatalog();

function verifyIncomingSecret(req: Request): boolean {
  const expected = String(process.env.MIDO_SYNC_SECRET || '').trim();
  if (!expected) {
    return !IS_PROD;
  }
  const headerSecret = String(req.headers['x-mido-sync-secret'] || '').trim();
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const provided = headerSecret || bearerToken;
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function getFirebaseSigningCertificates(): Promise<Record<string, string>> {
  if (Date.now() < firebaseSigningCertificatesExpireAt && Object.keys(firebaseSigningCertificates).length > 0) {
    return firebaseSigningCertificates;
  }
  const response = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!response.ok) throw new Error('Firebase signing certificates are unavailable');
  const certificates = (await response.json()) as Record<string, string>;
  const maxAge = Number(/max-age=(\d+)/i.exec(response.headers.get('cache-control') || '')?.[1] || 3600);
  firebaseSigningCertificates = certificates;
  firebaseSigningCertificatesExpireAt = Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000;
  return certificates;
}

async function verifyStorefrontAdminToken(rawToken: string): Promise<boolean> {
  try {
    const parts = rawToken.split('.');
    if (parts.length !== 3 || rawToken.length > 10000) return false;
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
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (
      header.alg !== 'RS256' || !header.kid ||
      claims.aud !== STOREFRONT_PROJECT_ID ||
      claims.iss !== `https://securetoken.google.com/${STOREFRONT_PROJECT_ID}` ||
      !claims.sub || claims.sub.length > 128 ||
      claims.email_verified !== true || !claims.email ||
      !claims.exp || claims.exp <= nowSeconds ||
      !claims.iat || claims.iat > nowSeconds + 60
    ) return false;

    const certificates = await getFirebaseSigningCertificates();
    const certificate = certificates[header.kid];
    if (!certificate) return false;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    if (!verifier.verify(certificate, Buffer.from(parts[2], 'base64url'))) return false;

    const uid = claims.sub;
    const email = claims.email.trim().toLowerCase();
    const cachedUntil = verifiedStorefrontAdmins.get(uid) || 0;
    if (cachedUntil > Date.now()) return true;
    if (STOREFRONT_PRIMARY_ADMIN_EMAILS.has(email)) {
      verifiedStorefrontAdmins.set(uid, Date.now() + 5 * 60 * 1000);
      return true;
    }

    const adminUrl = `https://firestore.googleapis.com/v1/projects/${STOREFRONT_PROJECT_ID}/databases/${STOREFRONT_DATABASE_ID}/documents/admins/${encodeURIComponent(uid)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const adminDoc = await fetch(adminUrl, {
      headers: { Authorization: `Bearer ${rawToken}` },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!adminDoc.ok) return false;
    verifiedStorefrontAdmins.set(uid, Date.now() + 5 * 60 * 1000);
    return true;
  } catch {
    return false;
  }
}

function hasValidConfiguredSyncSecret(req: Request): boolean {
  const expected = String(process.env.MIDO_SYNC_SECRET || '').trim();
  if (!expected) return false;
  const headerSecret = String(req.headers['x-mido-sync-secret'] || '').trim();
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const provided = headerSecret || bearerToken;
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearerToken(req: Request): string {
  const authorization = String(req.headers.authorization || '').trim();
  return authorization.toLowerCase().startsWith('bearer ')
    ? authorization.slice(7).trim()
    : '';
}

async function requireOperationsAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (hasValidConfiguredSyncSecret(req)) {
      (req as Request & { adminRateKey?: string }).adminRateKey = `secret:${req.ip || 'admin'}`;
      next();
      return;
    }
    const idToken = extractBearerToken(req);
    if (idToken) {
      const check = await verifyStoreFirebaseIdToken(idToken);
      if (check.valid) {
        (req as Request & { adminRateKey?: string }).adminRateKey =
          check.uid || check.email || String(req.ip || 'admin');
        next();
        return;
      }
    }
    res.status(401).json({ ok: false, error: 'يلزم تسجيل الدخول بحساب إدارة المحل المعتمد.' });
  } catch (err) {
    next(err);
  }
}

async function requireStorefrontOrOperationsAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (hasValidConfiguredSyncSecret(req)) {
      next();
      return;
    }
    const idToken = extractBearerToken(req);
    if (idToken) {
      const opsCheck = await verifyStoreFirebaseIdToken(idToken);
      if (opsCheck.valid) {
        next();
        return;
      }
      if (await verifyStorefrontAdminToken(idToken)) {
        next();
        return;
      }
    }
    res.status(401).json({ ok: false, error: 'يلزم تسجيل الدخول بحساب إدارة المحل أو المتجر الموثق.' });
  } catch (err) {
    next(err);
  }
}

function isDisallowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === '0.0.0.0' || host === '::1') return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  // IPv4 private/loopback/link-local ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function normalizeIncomingOrder(body: unknown): IncomingOrderRecord | null {
  if (!body || typeof body !== 'object') return null;
  const obj = body as Record<string, unknown>;
  const customerName = String(obj.customerName ?? obj.name ?? '').trim().slice(0, 120);
  if (!customerName) return null;

  const orderCode =
    String(obj.orderCode ?? obj.code ?? '').trim().slice(0, 64) ||
    `WEB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const invoiceNumber = String(obj.invoiceNumber ?? '').trim().slice(0, 64) || orderCode;
  const items = Array.isArray(obj.items) ? obj.items.slice(0, 50) : [];
  const prescription =
    obj.prescription && typeof obj.prescription === 'object'
      ? (obj.prescription as Record<string, unknown>)
      : null;

  const frameSubtotal = clampNum(obj.frameSubtotal);
  const lensSubtotal = clampNum(obj.lensSubtotal);
  const total = obj.total !== undefined ? clampNum(obj.total) : frameSubtotal + lensSubtotal;
  const now = Date.now();

  return {
    id: cleanOrderId(orderCode),
    orderCode,
    invoiceNumber,
    orderType: obj.orderType === 'preorder' ? 'preorder' : 'standard',
    customerName,
    customerPhone: String(obj.customerPhone ?? obj.phone ?? '').trim().slice(0, 30),
    customerAddress: String(obj.customerAddress ?? obj.address ?? '').trim().slice(0, 240),
    notes: String(obj.notes ?? '').trim().slice(0, 400),
    items,
    prescription,
    frameSubtotal,
    lensSubtotal,
    total,
    status: String(obj.status || 'pending').trim().slice(0, 30) || 'pending',
    source: 'webhook',
    createdAtMs: typeof obj.createdAtMs === 'number' ? obj.createdAtMs : now,
    updatedAtMs: now,
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const geminiConfigured = Boolean(
      String(
        process.env.GEMINI_API_KEY ||
          process.env.GOOGLE_API_KEY ||
          process.env.API_KEY ||
          process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
          '',
      ).trim(),
    );
    const groqConfigured = Boolean(String(process.env.GROQ_API_KEY || '').trim());
    const fallbackLlmConfigured = Boolean(
      groqConfigured ||
        String(process.env.BAZAARLINK_API_KEY || '').trim() ||
        String(process.env.NVIDIA_API_KEY || process.env.NVAPI_KEY || '').trim(),
    );
    res.json({
      ok: true,
      service: 'mido-optics-dashboard',
      webhookSecretConfigured: Boolean(String(process.env.MIDO_SYNC_SECRET || '').trim()),
      assistantConfigured: geminiConfigured || fallbackLlmConfigured,
      ttsConfigured: geminiConfigured,
      groqConfigured,
      tavilyConfigured: Boolean(String(process.env.TAVILY_API_KEY || '').trim()),
      pexelsConfigured: Boolean(String(process.env.PEXELS_API_KEY || '').trim()),
      pendingWebhookOrders: webhookOrders.length,
    });
  });

  app.get('/api/track/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getTrackingHealthStatus());
  });

  app.post('/api/track/verify', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await verifyTrackingOrder({
        trackingCode: body.trackingCode,
        pin: body.pin,
        clientIp: req.ip || req.socket.remoteAddress || 'unknown',
      });
      res.setHeader('Cache-Control', 'no-store');
      if (!result.body.ok && 'retryAfterSeconds' in result.body && result.body.retryAfterSeconds) {
        res.setHeader('Retry-After', String(result.body.retryAfterSeconds));
      }
      res.status(result.httpStatus).json(result.body);
    } catch (err) {
      console.error('[/api/track/verify] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر التحقق من حالة الطلب حالياً.',
      });
    }
  });

  // Syncs sanitized tracking records into local/RTDB tracker store AND optionally relays to external Vercel portal URL
  app.post('/api/track/relay-sync', async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const authHeader = String(req.headers.authorization || '').trim();
      const secretHeader = String(req.headers['x-mido-sync-secret'] || '').trim();
      const authCheck = await authorizeTrackingSyncRequest({
        syncSecretHeader: secretHeader,
        authorizationHeader: authHeader,
        allowDevFallback: false,
      });

      if (!authCheck.authorized) {
        res.status(401).setHeader('Cache-Control', 'no-store').json({
          ok: false,
          error: 'يلزم تسجيل الدخول بحساب المتجر لمزامنة طلبات التتبع.',
        });
        return;
      }

      const action = body.action === 'delete' ? 'delete' : 'upsert';
      const orderList = Array.isArray(body.orders)
        ? body.orders
        : 'order' in body && body.order
          ? [body.order]
          : [body];

      const localResult =
        action === 'delete'
          ? await removeTrackingOrder(body.trackingCode)
          : await syncTrackingOrders(orderList);

      const rawPortalUrl = String(body.trackingPortalUrl || '').trim();
      let remoteStatus: { attempted: boolean; ok: boolean; status?: number; error?: string } = {
        attempted: false,
        ok: false,
      };

      if (rawPortalUrl) {
        try {
          const parsedPortal = new URL(rawPortalUrl);
          if (parsedPortal.protocol !== 'https:' || isDisallowedHost(parsedPortal.hostname)) {
            remoteStatus = {
              attempted: false,
              ok: false,
              error: 'رابط موقع التتبع يجب أن يكون HTTPS عاماً وصالحاً.',
            };
          } else {
            const cleanPath =
              parsedPortal.pathname === '/' ? '' : parsedPortal.pathname.replace(/\/+$/, '');
            const endpoint = `${parsedPortal.origin}${cleanPath}/api/track/sync`;
            const headers: Record<string, string> = {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            };
            if (authHeader) {
              headers.Authorization = authHeader;
            }
            const envSecret = String(process.env.MIDO_SYNC_SECRET || '').trim();
            if (envSecret) {
              headers['x-mido-sync-secret'] = envSecret;
            }

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 8000);
            try {
              const upstream = await fetch(endpoint, {
                method: action === 'delete' ? 'DELETE' : 'POST',
                headers,
                redirect: 'manual',
                body: JSON.stringify(
                  action === 'delete'
                    ? { action: 'delete', trackingCode: body.trackingCode }
                    : { orders: orderList }
                ),
                signal: controller.signal,
              });
              if (upstream.ok) {
                remoteStatus = {
                  attempted: true,
                  ok: true,
                  status: upstream.status,
                };
              } else {
                // If the portal hosts the #track- Firestore app without RTDB write-relay secret,
                // check its /api/track/health — if it runs on Firestore direct (preview-sandbox), do not surface a bogus 401.
                let firestoreDirectOk = false;
                if (upstream.status === 401 || upstream.status === 404 || upstream.status === 503) {
                  try {
                    const healthResp = await fetch(
                      `${parsedPortal.origin}${cleanPath}/api/track/health`,
                      { signal: controller.signal }
                    );
                    if (healthResp.ok) {
                      const healthData = (await healthResp.json().catch(() => ({}))) as {
                        source?: string;
                      };
                      if (healthData?.source && healthData.source !== 'firebase-rtdb') {
                        firestoreDirectOk = true;
                      }
                    }
                  } catch {
                    // Ignore health probe error and report upstream status below
                  }
                }
                remoteStatus = firestoreDirectOk
                  ? {
                      attempted: true,
                      ok: true,
                      status: 200,
                    }
                  : {
                      attempted: true,
                      ok: false,
                      status: upstream.status,
                      error: `Remote portal responded (${upstream.status})`,
                    };
              }
            } finally {
              clearTimeout(timer);
            }
          }
        } catch (err) {
          remoteStatus = {
            attempted: true,
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to reach remote tracking portal',
          };
        }
      }

      res.setHeader('Cache-Control', 'no-store');
      res.status(localResult.httpStatus).json({
        ...localResult.body,
        remote: remoteStatus,
      });
    } catch (err) {
      console.error('[/api/track/relay-sync] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر مزامنة طلبات التتبع حالياً.',
      });
    }
  });

  // Receives automatic checkout notifications from mido-web-site.vercel.app
  const handleWebhookOrder = (req: Request, res: Response) => {
    if (!verifyIncomingSecret(req)) {
      res.status(401).json({ ok: false, error: 'Unauthorized sync secret' });
      return;
    }

    const payload =
      req.body && typeof req.body === 'object' && 'order' in req.body
        ? (req.body as { order: unknown }).order
        : req.body;

    const record = normalizeIncomingOrder(payload);
    if (!record) {
      res.status(400).json({ ok: false, error: 'Invalid order payload: customerName is required' });
      return;
    }

    if (deletedWebhookOrderCodes.has(record.orderCode.toUpperCase())) {
      res.status(410).json({ ok: false, error: 'هذا الطلب حُذف مسبقاً ولن تتم إعادة استيراده.' });
      return;
    }

    webhookOrders = [
      record,
      ...webhookOrders.filter((item) => item.id !== record.id && item.orderCode !== record.orderCode),
    ].slice(0, 200);
    writePersistedOrders(webhookOrders);

    res.status(201).json({
      ok: true,
      externalSyncStatus: 'synced',
      orderId: record.id,
      orderCode: record.orderCode,
    });
  };

  app.post('/api/webhook/storefront-order', handleWebhookOrder);
  app.post('/api/external/orders', handleWebhookOrder);

  app.get('/api/storefront/local-catalog', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      products: localCatalogProducts,
    });
  });

  app.post('/api/storefront/local-catalog', requireStorefrontOrOperationsAdmin, (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (Array.isArray(body.products)) {
      const merged = new Map<string, LocalCatalogProduct>(
        localCatalogProducts.map((item) => [item.id, item])
      );
      for (const raw of body.products) {
        const normalized = normalizeLocalCatalogProduct(raw);
        if (!normalized) continue;
        const prev = merged.get(normalized.id);
        if (!prev || normalized.updatedAtMs >= prev.updatedAtMs) {
          merged.set(normalized.id, normalized);
        }
      }
      localCatalogProducts = Array.from(merged.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      writePersistedCatalog(localCatalogProducts);
      res.json({ ok: true, products: localCatalogProducts });
      return;
    }

    const candidate = 'product' in body ? body.product : body;
    const normalized = normalizeLocalCatalogProduct(candidate);
    if (!normalized) {
      res.status(400).json({ ok: false, error: 'اسم المنتج مطلوب لإضافته إلى المتجر.' });
      return;
    }
    localCatalogProducts = [
      normalized,
      ...localCatalogProducts.filter((item) => item.id !== normalized.id),
    ].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    writePersistedCatalog(localCatalogProducts);
    res.status(201).json({ ok: true, product: normalized, products: localCatalogProducts });
  });

  app.delete('/api/storefront/local-catalog/:id', requireStorefrontOrOperationsAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    localCatalogProducts = localCatalogProducts.filter((item) => item.id !== id);
    writePersistedCatalog(localCatalogProducts);
    res.json({ ok: true, products: localCatalogProducts });
  });

  // Direct customer checkout endpoint for /shop storefront -> lands immediately in #web-orders & #orders
  app.post('/api/shop/orders', (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const customerName = String(body.customerName ?? body.name ?? '').trim().slice(0, 120);
    const customerPhone = String(body.customerPhone ?? body.phone ?? '').trim().slice(0, 30);
    if (customerName.length < 2) {
      res.status(400).json({ ok: false, error: 'أدخل اسم العميل لإتمام الطلب.' });
      return;
    }
    if (customerPhone.length < 7) {
      res.status(400).json({ ok: false, error: 'أدخل رقم هاتف صحيحاً للتواصل.' });
      return;
    }
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
    if (rawItems.length === 0) {
      res.status(400).json({ ok: false, error: 'حقيبة التسوق فارغة.' });
      return;
    }

    const normalizedItems = rawItems.map((raw, index) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const quantity = Math.max(1, Math.min(99, Math.trunc(Number(item.quantity) || 1)));
      const unitPrice = clampNum(item.unitPrice ?? item.framePrice ?? 0);
      const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
      return {
        id: String(item.id ?? index + 1),
        productId: String(item.productId ?? ''),
        productName: String(item.productName || item.name || 'منتج').trim().slice(0, 140),
        colorName: String(item.colorName || '').trim().slice(0, 60),
        colorHex: String(item.colorHex || '#c9a24b').trim().slice(0, 20),
        imageUrl: String(item.imageUrl || '').trim().slice(0, 350_000),
        framePrice: unitPrice,
        lensPrice: clampNum(item.lensPrice ?? 0),
        unitPrice,
        lineTotal,
        quantity,
      };
    });

    const computedSubtotal = normalizedItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const total = body.total !== undefined ? clampNum(body.total, computedSubtotal) : computedSubtotal;
    const depositAmount = Math.round(total * 0.3);
    const balanceAmount = Math.max(0, Math.round((total - depositAmount) * 100) / 100);
    const orderCode =
      String(body.orderCode || '').trim().slice(0, 64) ||
      `MDO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const invoiceNumber =
      String(body.invoiceNumber || '').trim().slice(0, 64) ||
      `INV-${orderCode.replace(/^MDO-/, '')}`;
    const now = Date.now();
    const paymentMethod = String(body.paymentMethod || 'cash_on_delivery').trim().slice(0, 40);

    const record: IncomingOrderRecord = {
      id: cleanOrderId(orderCode),
      orderCode,
      invoiceNumber,
      orderType: 'standard',
      customerName,
      customerPhone,
      customerAddress: String(body.customerAddress || '').trim().slice(0, 240),
      notes: [
        String(body.notes || '').trim(),
        paymentMethod ? `طريقة الدفع: ${paymentMethod}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 400),
      items: normalizedItems,
      prescription: null,
      frameSubtotal: computedSubtotal,
      lensSubtotal: 0,
      total,
      status: 'pending',
      source: 'webhook',
      createdAtMs: now,
      updatedAtMs: now,
    };

    deletedWebhookOrderCodes.delete(orderCode.toUpperCase());
    webhookOrders = [
      record,
      ...webhookOrders.filter((item) => item.id !== record.id && item.orderCode !== record.orderCode),
    ].slice(0, 200);
    writePersistedOrders(webhookOrders);

    res.status(201).json({
      ok: true,
      order: {
        id: record.id,
        orderCode: record.orderCode,
        invoiceNumber: record.invoiceNumber,
        customerName: record.customerName,
        customerPhone: record.customerPhone,
        items: normalizedItems.map((it) => ({
          productName: it.productName,
          colorName: it.colorName,
          colorHex: it.colorHex,
          imageUrl: it.imageUrl,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          lineTotal: it.lineTotal,
        })),
        subtotal: computedSubtotal,
        total,
        depositAmount,
        balanceAmount,
        status: 'new',
        paymentStatus: paymentMethod === 'cash_on_delivery' ? 'awaiting_deposit' : 'awaiting_deposit',
        paymentMethod,
        createdAtMs: now,
      },
    });
  });

  app.get('/api/storefront/webhook-orders', requireStorefrontOrOperationsAdmin, (_req: Request, res: Response) => {
    res.json({
      ok: true,
      webhookSecretConfigured: Boolean(String(process.env.MIDO_SYNC_SECRET || '').trim()),
      orders: webhookOrders.filter((item) => !deletedWebhookOrderCodes.has(item.orderCode.toUpperCase())),
    });
  });

  app.delete('/api/storefront/webhook-orders/:id', requireStorefrontOrOperationsAdmin, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const removed = webhookOrders.filter((item) => item.id === id || item.orderCode === id);
    for (const item of removed) deletedWebhookOrderCodes.add(item.orderCode.toUpperCase());
    writeDeletedOrderCodes(deletedWebhookOrderCodes);
    webhookOrders = webhookOrders.filter((item) => item.id !== id && item.orderCode !== id);
    writePersistedOrders(webhookOrders);
    res.json({ ok: true });
  });

  // Server-side relay for external REST API routes on https://mido-web-site.vercel.app/api/external/*
  app.post('/api/storefront/proxy', requireStorefrontOrOperationsAdmin, async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawWebsiteUrl = String(body.websiteUrl || 'https://mido-web-site.vercel.app').trim();
    const rawPath = String(body.path || '/api/external/orders').trim();
    const rawMethod = String(body.method || 'GET').trim().toUpperCase();

    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(rawMethod)) {
      res.status(400).json({ ok: false, error: 'Unsupported HTTP method' });
      return;
    }
    if (!rawPath.startsWith('/api/external/')) {
      res.status(400).json({ ok: false, error: 'Proxy only allows /api/external/* endpoints' });
      return;
    }

    let targetUrl: URL;
    try {
      const base = new URL(rawWebsiteUrl);
      if (base.protocol !== 'https:') {
        res.status(400).json({ ok: false, error: 'Only HTTPS storefront URLs are permitted' });
        return;
      }
      if (isDisallowedHost(base.hostname)) {
        res.status(400).json({ ok: false, error: 'Target host is not permitted' });
        return;
      }
      if (!STOREFRONT_ALLOWED_HOSTS.has(base.hostname.toLowerCase())) {
        res.status(400).json({ ok: false, error: 'Storefront host is not on the allowlist' });
        return;
      }
      targetUrl = new URL(rawPath, base.origin);
      if (targetUrl.origin !== base.origin || !targetUrl.pathname.startsWith('/api/external/')) {
        res.status(400).json({ ok: false, error: 'Proxy only allows /api/external/* endpoints' });
        return;
      }
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid websiteUrl or endpoint path' });
      return;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const secret = String(process.env.MIDO_SYNC_SECRET || '').trim();
    if (secret) {
      headers['x-mido-sync-secret'] = secret;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const upstream = await fetch(targetUrl.toString(), {
        method: rawMethod,
        headers,
        redirect: 'manual',
        body:
          rawMethod === 'GET' || rawMethod === 'DELETE'
            ? undefined
            : JSON.stringify(body.payload ?? {}),
        signal: controller.signal,
      });

      const contentType = upstream.headers.get('content-type') || '';
      const text = await upstream.text();
      clearTimeout(timer);
      let parsed: unknown = null;
      if (contentType.includes('application/json')) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }

      res.status(200).json({
        ok: upstream.ok,
        upstreamStatus: upstream.status,
        endpoint: targetUrl.toString(),
        data: parsed,
        rawText: parsed ? undefined : text.slice(0, 300),
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        upstreamStatus: 502,
        endpoint: targetUrl.toString(),
        error: err instanceof Error ? err.message : 'Network error reaching storefront API',
      });
    }
  });

  // مساعد Mido AI الذكي (عربي/إنجليزي + بحث + صور + صوت مباشر): المفاتيح على السيرفر فقط
  const getAdminRateKey = (req: Request) =>
    (req as Request & { adminRateKey?: string }).adminRateKey || String(req.ip || 'admin');

  app.post('/api/assistant/chat', requireOperationsAdmin, async (req: Request, res: Response) => {
    const wantsStream =
      String(req.headers.accept || '').includes('text/event-stream') ||
      Boolean(req.body && typeof req.body === 'object' && (req.body as Record<string, unknown>).stream === true);

    if (wantsStream) {
      req.socket?.setNoDelay?.(true);
      res.socket?.setNoDelay?.(true);
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      try {
        await runAssistantStream(req.body, getAdminRateKey(req), (event) => {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify(event)}\n\n`);
          }
        });
      } catch (err) {
        console.error('[/api/assistant/chat:stream] unexpected error:', err instanceof Error ? err.message : err);
        if (!res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              type: 'done',
              status: 500,
              payload: { ok: false, error: 'حدث خطأ غير متوقع في خادم المساعد، جرّب تاني.' },
            })}\n\n`,
          );
        }
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    try {
      const result = await runAssistant(req.body, getAdminRateKey(req));
      res.status(result.status).setHeader('Cache-Control', 'no-store').json(result.json);
    } catch (err) {
      console.error('[/api/assistant/chat] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'حدث خطأ غير متوقع في خادم المساعد، جرّب تاني.',
      });
    }
  });

  app.post('/api/assistant/transcribe', requireOperationsAdmin, async (req: Request, res: Response) => {
    try {
      const result = await transcribeAssistantAudio(req.body, getAdminRateKey(req));
      res.status(result.status).setHeader('Cache-Control', 'no-store').json(result.json);
    } catch (err) {
      console.error('[/api/assistant/transcribe] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر تحويل الصوت لنص حالياً، جرّب تاني.',
      });
    }
  });

  app.post('/api/assistant/tts', requireOperationsAdmin, async (req: Request, res: Response) => {
    const wantsStream =
      String(req.headers.accept || '').includes('application/x-ndjson') ||
      Boolean(req.body && typeof req.body === 'object' && (req.body as Record<string, unknown>).stream === true);

    if (wantsStream) {
      req.socket?.setNoDelay?.(true);
      res.socket?.setNoDelay?.(true);
      res.status(200);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
      try {
        await synthesizeAssistantSpeechStream(req.body, getAdminRateKey(req), (event) => {
          if (!res.writableEnded) {
            res.write(`${JSON.stringify(event)}\n`);
          }
        });
      } catch (err) {
        console.error('[/api/assistant/tts:stream] unexpected error:', err instanceof Error ? err.message : err);
        if (!res.writableEnded) {
          res.write(
            `${JSON.stringify({ type: 'error', status: 500, error: 'تعذر تشغيل الرد الصوتي حالياً.' })}\n`,
          );
        }
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    try {
      const result = await synthesizeAssistantSpeech(req.body, getAdminRateKey(req));
      res.status(result.status).setHeader('Cache-Control', 'no-store').json(result.json);
    } catch (err) {
      console.error('[/api/assistant/tts] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر تشغيل الرد الصوتي حالياً.',
      });
    }
  });

  app.get('/api/assistant/status', requireOperationsAdmin, (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getAiServicesStatus(getAdminRateKey(req)));
  });

  app.post('/api/assistant/test', requireOperationsAdmin, async (_req: Request, res: Response) => {
    try {
      const report = await runAiConnectionTests();
      res.setHeader('Cache-Control', 'no-store');
      res.json(report);
    } catch (err) {
      console.error('[/api/assistant/test] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر اختبار الاتصال بالخدمات الذكية.',
      });
    }
  });

  app.get('/api/assistant/logs', requireOperationsAdmin, (req: Request, res: Response) => {
    const limit = Number(req.query.limit) || 25;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, logs: getAiEventLogs(limit) });
  });

  app.post('/api/assistant/search', requireOperationsAdmin, async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await searchWebWithTavily({
        query: String(body.query || ''),
        maxResults: typeof body.maxResults === 'number' ? body.maxResults : 6,
        searchDepth: body.searchDepth === 'advanced' ? 'advanced' : 'basic',
      });
      res.status(result.ok || !result.configured ? 200 : 502).setHeader('Cache-Control', 'no-store').json(result);
    } catch (err) {
      console.error('[/api/assistant/search] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر إتمام بحث الويب حالياً.',
      });
    }
  });

  app.post('/api/assistant/extract', requireOperationsAdmin, async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const preview = await extractWebPageSafely(body.url);
      res.status(preview.ok ? 200 : 400).setHeader('Cache-Control', 'no-store').json(preview);
    } catch (err) {
      console.error('[/api/assistant/extract] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر قراءة الصفحة المطلوبة.',
      });
    }
  });

  app.post('/api/assistant/images', requireOperationsAdmin, async (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const result = await searchEyewearImagesWithPexels({
        query: String(body.query || ''),
        perPage: typeof body.perPage === 'number' ? body.perPage : 8,
      });
      res.status(result.ok || !result.configured ? 200 : 502).setHeader('Cache-Control', 'no-store').json(result);
    } catch (err) {
      console.error('[/api/assistant/images] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر جلب الصور حالياً.',
      });
    }
  });

  app.post('/api/assistant/fashion', requireOperationsAdmin, async (req: Request, res: Response) => {
    try {
      const result = await runFashionIntelligence(req.body, getAdminRateKey(req));
      res.status(result.status).setHeader('Cache-Control', 'no-store').json(result.json);
    } catch (err) {
      console.error('[/api/assistant/fashion] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر إكمال تقرير موضة النظارات حالياً، جرّب تاني.',
      });
    }
  });

  app.post('/api/assistant/live-ticket', requireOperationsAdmin, (req: Request, res: Response) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const hasGemini = Boolean(
        String(
          process.env.GEMINI_API_KEY ||
            process.env.GOOGLE_API_KEY ||
            process.env.API_KEY ||
            process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
            '',
        ).trim(),
      );
      if (!hasGemini) {
        const hasFallbackAi = Boolean(
          String(process.env.GROQ_API_KEY || '').trim() ||
            String(process.env.BAZAARLINK_API_KEY || '').trim() ||
            String(process.env.NVIDIA_API_KEY || process.env.NVAPI_KEY || '').trim(),
        );
        if (!hasFallbackAi) {
          res.status(503).setHeader('Cache-Control', 'no-store').json({
            ok: false,
            error: 'يلزم ضبط مفتاح الذكاء الاصطناعي على الخادم لتفعيل المحادثة الصوتية.',
          });
          return;
        }
        res.setHeader('Cache-Control', 'no-store').json({
          ok: true,
          mode: 'turn_based',
          hasGemini: false,
        });
        return;
      }

      const issued = issueLiveVoiceTicket({
        rateKey: getAdminRateKey(req),
        voiceName: body.voiceName,
        language: body.language,
        allowWebSearch: body.allowWebSearch !== false,
        contextSnapshot: typeof body.context === 'string' ? body.context : '',
        historySummary: typeof body.memory === 'string' ? body.memory : '',
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, mode: 'websocket', ...issued });
    } catch (err) {
      console.error('[/api/assistant/live-ticket] unexpected error:', err instanceof Error ? err.message : err);
      res.status(500).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: 'تعذر بدء جلسة الصوت المباشر حالياً.',
      });
    }
  });

  // Safe GitHub repository inspector & eyewear inventory importer (allows only github.com public repos)
  app.post('/api/inventory/github-inspect', requireOperationsAdmin, async (req: Request, res: Response) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawRepoUrl = String(
      body.repoUrl || 'https://github.com/AHMEDKG85/Mido-Optics-Glasses.git'
    ).trim();
    const parsedRepo = parseGitHubRepoUrl(rawRepoUrl);
    if (!parsedRepo) {
      res.status(400).json({
        ok: false,
        error: 'رابط مستودع GitHub غير صالح. مثال: https://github.com/AHMEDKG85/Mido-Optics-Glasses.git',
      });
      return;
    }

    const requestedBranch = String(body.branch || parsedRepo.branchHint || '').trim();
    if (
      requestedBranch &&
      (!/^[a-zA-Z0-9._/-]{1,100}$/.test(requestedBranch) || requestedBranch.includes('..'))
    ) {
      res.status(400).json({ ok: false, error: 'اسم الفرع (branch) غير صالح' });
      return;
    }

    const requestedFile =
      typeof body.filePath === 'string' && body.filePath.trim()
        ? sanitizeGitHubRelativePath(body.filePath)
        : parsedRepo.filePathHint
          ? sanitizeGitHubRelativePath(parsedRepo.filePathHint)
          : null;

    if (typeof body.filePath === 'string' && body.filePath.trim() && !requestedFile) {
      res.status(400).json({ ok: false, error: 'مسار الملف داخل المستودع غير صالح' });
      return;
    }

    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Mido-Optics-Inventory-Importer/1.0',
    };
    const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
    if (ghToken) {
      ghHeaders.Authorization = `Bearer ${ghToken}`;
    }

    const fetchWithTimeout = async (url: string, headers: Record<string, string>) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        return await fetch(url, { headers, redirect: 'follow', signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const repoApiUrl = `https://api.github.com/repos/${encodeURIComponent(
        parsedRepo.owner
      )}/${encodeURIComponent(parsedRepo.repo)}`;
      const repoResp = await fetchWithTimeout(repoApiUrl, ghHeaders);
      if (!repoResp.ok) {
        const msg =
          repoResp.status === 404
            ? 'لم يتم العثور على مستودع GitHub أو أنه خاص'
            : `تعذر الوصول إلى GitHub (${repoResp.status})`;
        res.status(200).json({ ok: false, error: msg });
        return;
      }

      const repoMeta = (await repoResp.json()) as {
        full_name?: string;
        html_url?: string;
        description?: string | null;
        default_branch?: string;
        updated_at?: string;
        stargazers_count?: number;
      };

      const targetBranch = requestedBranch || repoMeta.default_branch || 'main';
      const treeApiUrl = `https://api.github.com/repos/${encodeURIComponent(
        parsedRepo.owner
      )}/${encodeURIComponent(parsedRepo.repo)}/git/trees/${encodeURIComponent(
        targetBranch
      )}?recursive=1`;

      const treeResp = await fetchWithTimeout(treeApiUrl, ghHeaders);
      if (!treeResp.ok) {
        res.status(200).json({
          ok: false,
          error: `تعذر قراءة ملفات الفرع "${targetBranch}" من GitHub (${treeResp.status})`,
        });
        return;
      }

      const treeData = (await treeResp.json()) as {
        tree?: Array<{ path?: string; type?: string; size?: number }>;
      };
      const allBlobPaths = (treeData.tree || [])
        .filter((e) => e.type === 'blob' && typeof e.path === 'string')
        .map((e) => e.path as string);

      const candidateFiles = rankGitHubInventoryFiles(allBlobPaths);
      const selectedFilePath =
        requestedFile && allBlobPaths.includes(requestedFile)
          ? requestedFile
          : candidateFiles[0] || null;

      let detectedSchemaCategories: Array<{ id: string; name: string; nameAr: string }> = [];
      if (allBlobPaths.includes('src/inventory/types.ts')) {
        const typesUrl = `https://raw.githubusercontent.com/${encodeURIComponent(
          parsedRepo.owner
        )}/${encodeURIComponent(parsedRepo.repo)}/${encodeURIComponent(
          targetBranch
        )}/src/inventory/types.ts`;
        const typesResp = await fetchWithTimeout(typesUrl, {
          'User-Agent': 'Mido-Optics-Inventory-Importer/1.0',
        });
        if (typesResp.ok) {
          const tsText = await typesResp.text();
          detectedSchemaCategories = extractCategoriesFromTypesTs(tsText);
        }
      }

      let parsedKind: 'backup' | 'catalog' | 'none' = 'none';
      let items: GitHubCatalogCandidateItem[] = [];
      let backupPayload: InvBackupPayload | undefined;
      let parseWarning: string | undefined;

      if (selectedFilePath) {
        const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(
          parsedRepo.owner
        )}/${encodeURIComponent(parsedRepo.repo)}/${encodeURIComponent(
          targetBranch
        )}/${selectedFilePath
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/')}`;
        const rawResp = await fetchWithTimeout(rawUrl, {
          'User-Agent': 'Mido-Optics-Inventory-Importer/1.0',
        });

        if (!rawResp.ok) {
          parseWarning = `تعذر تنزيل الملف "${selectedFilePath}" (${rawResp.status})`;
        } else if (selectedFilePath.toLowerCase().endsWith('.xlsx')) {
          const arrBuf = await rawResp.arrayBuffer();
          if (arrBuf.byteLength > 2 * 1024 * 1024) {
            parseWarning = 'حجم ملف Excel يتجاوز الحد المسموح (2 ميجابايت)';
          } else {
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(arrBuf);
            const ws = wb.worksheets[0];
            if (ws) {
              const headerRow = ws.getRow(1);
              const headers: string[] = [];
              headerRow.eachCell((cell, col) => {
                headers[col] = String(cell.value ?? '').trim();
              });
              const rowsAsObjects: Array<Record<string, unknown>> = [];
              ws.eachRow((row, rowNum) => {
                if (rowNum === 1) return;
                const obj: Record<string, unknown> = {};
                let hasData = false;
                headers.forEach((h, col) => {
                  if (!h) return;
                  const val = row.getCell(col).value;
                  const normalized =
                    val && typeof val === 'object' && 'text' in val
                      ? String((val as { text?: unknown }).text ?? '')
                      : val;
                  if (normalized !== null && normalized !== undefined && String(normalized).trim() !== '') {
                    hasData = true;
                  }
                  obj[h] = normalized ?? '';
                });
                if (hasData) rowsAsObjects.push(obj);
              });
              const converted = parseGitHubInventoryText(
                'imported.json',
                JSON.stringify(rowsAsObjects)
              );
              if (converted) {
                parsedKind = 'catalog';
                items = converted.items;
              } else {
                parseWarning = `الملف "${selectedFilePath}" لا يحتوي على صفوف منتجات صالحة`;
              }
            }
          }
        } else {
          const rawText = await rawResp.text();
          if (rawText.length > 2 * 1024 * 1024) {
            parseWarning = 'حجم الملف يتجاوز الحد المسموح (2 ميجابايت)';
          } else {
            const converted = parseGitHubInventoryText(selectedFilePath, rawText);
            if (converted) {
              parsedKind = converted.kind;
              items = converted.items;
              if (converted.kind === 'backup') {
                backupPayload = converted.backupPayload;
              }
            } else {
              parseWarning = `تعذر قراءة بيانات نظارات صالحة من الملف "${selectedFilePath}"`;
            }
          }
        }
      }

      res.status(200).json({
        ok: true,
        repo: {
          owner: parsedRepo.owner,
          repo: parsedRepo.repo,
          fullName: repoMeta.full_name || `${parsedRepo.owner}/${parsedRepo.repo}`,
          htmlUrl: repoMeta.html_url || parsedRepo.cleanRepoUrl,
          description: repoMeta.description || '',
          branch: targetBranch,
          defaultBranch: repoMeta.default_branch || 'main',
          updatedAt: repoMeta.updated_at || '',
          totalFilesCount: allBlobPaths.length,
        },
        candidateFiles,
        selectedFilePath,
        detectedSchemaCategories,
        parsedKind,
        items,
        backupPayload,
        parseWarning,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر الاتصال بخدمة GitHub حالياً',
      });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).setHeader('Cache-Control', 'no-store').json({
      ok: false,
      error: 'مسار API غير موجود.',
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = (err && typeof err === 'object' ? err : {}) as {
      status?: unknown;
      statusCode?: unknown;
      type?: unknown;
    };
    const isJsonSyntaxError =
      err instanceof SyntaxError || errObj.type === 'entity.parse.failed';
    const isPayloadTooLarge = errObj.type === 'entity.too.large' || errObj.status === 413;
    const status = isPayloadTooLarge
      ? 413
      : isJsonSyntaxError
        ? 400
        : typeof errObj.status === 'number' && errObj.status >= 400 && errObj.status < 600
          ? errObj.status
          : typeof errObj.statusCode === 'number' && errObj.statusCode >= 400 && errObj.statusCode < 600
            ? errObj.statusCode
            : 500;

    if (req.path.startsWith('/api')) {
      res.status(status).setHeader('Cache-Control', 'no-store').json({
        ok: false,
        error: isPayloadTooLarge
          ? 'حجم البيانات المرسلة أكبر من الحد المسموح.'
          : isJsonSyntaxError
            ? 'صيغة JSON غير صالحة.'
            : 'حدث خطأ غير متوقع في الخادم.',
      });
      return;
    }
    next(err);
  });

  let viteServer: { close: () => Promise<void> } | null = null;
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        forwardConsole: false,
        ...(hmrDisabled ? { hmr: false, ws: false } : { ws: { server: httpServer } }),
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      }),
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/assets/')) {
        res.status(404).end('Not Found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[server] Port ${PORT} is already in use.`);
    } else {
      console.error('[server] HTTP server error:', err);
    }
    process.exit(1);
  });

  const shutdown = async () => {
    try {
      if (viteServer) {
        await viteServer.close();
      }
    } catch {
      // ignore close errors
    }
    httpServer.close(() => process.exit(0));
    httpServer.closeAllConnections?.();
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  attachLiveVoiceWebSocket(httpServer);

  httpServer.listen(PORT, HOST, () => {
    console.log(`[server] Mido Optics listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
