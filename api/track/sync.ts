import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  authorizeTrackingSyncRequest,
  removeTrackingOrder,
  syncTrackingOrders,
} from '../../server/trackingService.js';

type VercelLikeRequest = IncomingMessage & {
  body?: unknown;
};

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_BYTES = 512 * 1024;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function resolveAllowedOrigin(req: IncomingMessage): string | null {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return null;
  const configured = String(process.env.TRACKING_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (configured.includes(cleanOrigin)) return cleanOrigin;
  try {
    const parsed = new URL(cleanOrigin);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.run.app') || parsed.hostname.endsWith('.vercel.app'))
    ) {
      return cleanOrigin;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return cleanOrigin;
    }
  } catch {
    return null;
  }
  return null;
}

function sendJson(
  req: IncomingMessage,
  res: ServerResponse,
  statusCode: number,
  payload: unknown
): void {
  const allowedOrigin = resolveAllowedOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-mido-sync-secret'
  );
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

async function parseJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }
  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

export default async function handler(
  req: VercelLikeRequest,
  res: ServerResponse
): Promise<void> {
  try {
    if (req.method === 'OPTIONS') {
      const allowedOrigin = resolveAllowedOrigin(req);
      if (allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Vary', 'Origin');
      }
      res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, x-mido-sync-secret'
      );
      res.statusCode = 204;
      res.end();
      return;
    }

    if (req.method !== 'POST' && req.method !== 'DELETE') {
      res.setHeader('Allow', 'POST, DELETE, OPTIONS');
      sendJson(req, res, 405, { ok: false, error: 'Method Not Allowed' });
      return;
    }

    const authCheck = await authorizeTrackingSyncRequest({
      syncSecretHeader:
        typeof req.headers['x-mido-sync-secret'] === 'string'
          ? req.headers['x-mido-sync-secret']
          : undefined,
      authorizationHeader:
        typeof req.headers.authorization === 'string'
          ? req.headers.authorization
          : undefined,
      allowDevFallback: false,
    });

    if (!authCheck.authorized) {
      sendJson(req, res, 401, {
        ok: false,
        error: 'Unauthorized tracking sync request',
      });
      return;
    }

    let body: Record<string, unknown>;
    try {
      body = await parseJsonBody(req);
    } catch {
      sendJson(req, res, 400, { ok: false, error: 'Invalid JSON request body' });
      return;
    }

    if (req.method === 'DELETE' || body.action === 'delete') {
      const result = await removeTrackingOrder(body.trackingCode ?? body.orderNumber);
      sendJson(req, res, result.httpStatus, result.body);
      return;
    }

    const orderList = Array.isArray(body.orders)
      ? body.orders
      : 'order' in body && body.order
        ? [body.order]
        : [body];

    const result = await syncTrackingOrders(orderList);
    sendJson(req, res, result.httpStatus, result.body);
  } catch (err) {
    console.error('[/api/track/sync] unexpected error:', err instanceof Error ? err.message : err);
    if (!res.writableEnded) {
      sendJson(req, res, 500, {
        ok: false,
        error: 'تعذر مزامنة طلبات التتبع حالياً.',
      });
    }
  }
}
