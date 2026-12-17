import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  extractWebPageSafely,
  getAiEventLogs,
  getAiServicesStatus,
  resolveBazaarlinkApiKey,
  resolveGeminiApiKey,
  resolveGroqApiKey,
  resolveNvidiaApiKey,
  resolveVoiceName,
  runAiConnectionTests,
  searchEyewearImagesWithPexels,
  searchWebWithTavily,
} from '../../server/aiProviders.js';
import { runFashionIntelligence } from '../../server/assistantService.js';
import { verifyStoreFirebaseIdToken } from '../../server/trackingService.js';

type VercelLikeRequest = IncomingMessage & {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

function readJson(req: VercelLikeRequest): Promise<unknown> {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      total += buf.length;
      if (total > 512 * 1024) {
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

function resolveAction(req: VercelLikeRequest): string {
  const fromQuery = req.query?.action;
  if (typeof fromQuery === 'string' && fromQuery) return fromQuery;
  if (Array.isArray(fromQuery) && fromQuery[0]) return fromQuery[0];
  const urlPath = (req.url || '').split('?')[0];
  const match = /\/api\/assistant\/([^/]+)/.exec(urlPath);
  return match?.[1] || '';
}

export default async function handler(req: VercelLikeRequest, res: ServerResponse): Promise<void> {
  try {
    const action = resolveAction(req);
    const authHeader = String(req.headers.authorization || '').trim();
    const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const check = token ? await verifyStoreFirebaseIdToken(token) : { valid: false };
    if (!check.valid) {
      send(res, 401, { ok: false, error: 'يلزم تسجيل الدخول بحساب إدارة المحل المعتمد.' });
      return;
    }
    const rateKey = (check as { uid?: string }).uid || 'admin';

    if (action === 'status' && req.method === 'GET') {
      send(res, 200, getAiServicesStatus(rateKey));
      return;
    }

    if (action === 'logs' && req.method === 'GET') {
      const rawLimit = typeof req.query?.limit === 'string' ? Number(req.query.limit) : 25;
      send(res, 200, { ok: true, logs: getAiEventLogs(Number.isFinite(rawLimit) ? rawLimit : 25) });
      return;
    }

    if (req.method !== 'POST') {
      send(res, 405, { ok: false, error: 'Method Not Allowed' });
      return;
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await readJson(req);
      body = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    } catch {
      send(res, 400, { ok: false, error: 'طلب غير صالح.' });
      return;
    }

    if (action === 'test') {
      const report = await runAiConnectionTests();
      send(res, 200, report);
      return;
    }

    if (action === 'search') {
      const result = await searchWebWithTavily({
        query: String(body.query || ''),
        maxResults: typeof body.maxResults === 'number' ? body.maxResults : 6,
        searchDepth: body.searchDepth === 'advanced' ? 'advanced' : 'basic',
      });
      send(res, result.ok || !result.configured ? 200 : 502, result);
      return;
    }

    if (action === 'extract') {
      const preview = await extractWebPageSafely(body.url);
      send(res, preview.ok ? 200 : 400, preview);
      return;
    }

    if (action === 'images') {
      const result = await searchEyewearImagesWithPexels({
        query: String(body.query || ''),
        perPage: typeof body.perPage === 'number' ? body.perPage : 8,
      });
      send(res, result.ok || !result.configured ? 200 : 502, result);
      return;
    }

    if (action === 'fashion') {
      const result = await runFashionIntelligence(body, rateKey);
      send(res, result.status, result.json);
      return;
    }

    if (action === 'live-ticket') {
      const hasGemini = Boolean(resolveGeminiApiKey());
      const hasAnyChatModel =
        hasGemini ||
        Boolean(resolveGroqApiKey()) ||
        Boolean(resolveBazaarlinkApiKey()) ||
        Boolean(resolveNvidiaApiKey());
      if (!hasAnyChatModel) {
        send(res, 503, {
          ok: false,
          error: 'يلزم ضبط مفتاح الذكاء الاصطناعي على الخادم لتفعيل المحادثة الصوتية.',
        });
        return;
      }
      send(res, 200, {
        ok: true,
        mode: 'turn_based',
        voiceName: resolveVoiceName(body.voiceName),
        hasGemini,
      });
      return;
    }

    send(res, 404, { ok: false, error: 'مسار المساعد غير معروف.' });
  } catch (err) {
    console.error('[api/assistant/[action]] unexpected error:', err instanceof Error ? err.message : err);
    if (!res.writableEnded) {
      send(res, 500, { ok: false, error: 'حدث خطأ غير متوقع في خادم المساعد، جرّب تاني.' });
    }
  }
}
