import type { IncomingMessage, ServerResponse } from 'node:http';
import { transcribeAssistantAudio } from '../../server/assistantService.js';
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
    const result = await transcribeAssistantAudio(body, (check as { uid?: string }).uid || 'admin');
    send(res, result.status, result.json);
  } catch (err) {
    console.error('[api/assistant/transcribe] unexpected error:', err instanceof Error ? err.message : err);
    if (!res.writableEnded) {
      send(res, 500, { ok: false, error: 'تعذر تحويل الصوت لنص حالياً، جرّب تاني.' });
    }
  }
}
