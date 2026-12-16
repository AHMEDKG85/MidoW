import type { IncomingMessage, ServerResponse } from 'node:http';
import { runAssistant, runAssistantStream } from '../../server/assistantService.js';
import { verifyStoreFirebaseIdToken } from '../../server/trackingService.js';

type VercelLikeRequest = IncomingMessage & { body?: unknown };

function readJson(req: VercelLikeRequest): Promise<unknown> {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      total += buf.length;
      if (total > 4 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

export default async function handler(req: VercelLikeRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    send(res, 405, { ok: false, error: 'Method Not Allowed' });
    return;
  }
  try {
    const authHeader = String(req.headers.authorization || '').trim();
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const check = token ? await verifyStoreFirebaseIdToken(token) : { valid: false };
    if (!check.valid) {
      send(res, 401, { ok: false, error: 'يلزم تسجيل الدخول بحساب إدارة المحل المعتمد.' });
      return;
    }
    let body: unknown;
    try {
      body = await readJson(req);
    } catch {
      send(res, 400, { ok: false, error: 'طلب غير صالح.' });
      return;
    }
    const wantsStream =
      String(req.headers.accept || '').includes('text/event-stream') ||
      Boolean(body && typeof body === 'object' && (body as Record<string, unknown>).stream === true);

    if (wantsStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      await runAssistantStream(body, (check as { uid?: string }).uid || 'admin', (event) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        }
      });
      if (!res.writableEnded) res.end();
      return;
    }

    const result = await runAssistant(body, (check as { uid?: string }).uid || 'admin');
    send(res, result.status, result.json);
  } catch (err) {
    console.error('[api/assistant/chat] unexpected error:', err instanceof Error ? err.message : err);
    if (!res.writableEnded) {
      send(res, 500, { ok: false, error: 'حدث خطأ غير متوقع في خادم المساعد، جرّب تاني.' });
    }
  }
}
