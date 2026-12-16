import type { IncomingMessage, ServerResponse } from 'node:http';
import { verifyTrackingOrder } from '../../server/trackingService.js';

type VercelLikeRequest = IncomingMessage & {
  body?: unknown;
};

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_BYTES = 16 * 1024;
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

function sendJson(res: ServerResponse, statusCode: number, payload: unknown, retryAfter?: number): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (retryAfter && retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
  }
  res.end(JSON.stringify(payload));
}

function extractClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return String(forwarded[0]).split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export default async function handler(
  req: VercelLikeRequest,
  res: ServerResponse
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
      return;
    }

    let parsedBody: Record<string, unknown> = {};
    if (req.body && typeof req.body === 'object') {
      parsedBody = req.body as Record<string, unknown>;
    } else if (typeof req.body === 'string' && req.body.trim()) {
      try {
        parsedBody = JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid JSON request body' });
        return;
      }
    } else {
      try {
        const raw = await readRawBody(req);
        if (raw.trim()) {
          parsedBody = JSON.parse(raw) as Record<string, unknown>;
        }
      } catch {
        sendJson(res, 400, { ok: false, error: 'Invalid request body' });
        return;
      }
    }

    const result = await verifyTrackingOrder({
      trackingCode: parsedBody.trackingCode,
      pin: parsedBody.pin,
      clientIp: extractClientIp(req),
    });

    const retryAfter =
      !result.body.ok && 'retryAfterSeconds' in result.body
        ? result.body.retryAfterSeconds
        : undefined;

    sendJson(res, result.httpStatus, result.body, retryAfter);
  } catch (err) {
    console.error('[/api/track/verify] unexpected error:', err instanceof Error ? err.message : err);
    if (!res.writableEnded) {
      sendJson(res, 500, {
        ok: false,
        error: 'تعذر التحقق من حالة الطلب حالياً.',
      });
    }
  }
}
