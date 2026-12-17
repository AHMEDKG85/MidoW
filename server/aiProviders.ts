import { GoogleGenAI } from '@google/genai';
import net from 'node:net';

export const CORE_GEMINI_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_CHAT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const LIVE_VOICE_GEMINI_MODEL = 'gemini-4-live';
export const TRANSCRIBE_GEMINI_MODEL = 'gemini-3.5-transcribe';
export const TTS_GEMINI_MODEL = 'gemini-3.8-flash-lite-tts';
export const TTS_FLASH_GEMINI_MODEL = 'gemini-3.8-flash-tts';
export const DEFAULT_NVIDIA_MODEL = 'meta/llama-3.3-70b-instruct';
export const DEFAULT_BAZAARLINK_MODEL = 'qwen/qwen3.7-flash:free';
export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
export const DEFAULT_GROQ_STT_MODEL = 'whisper-large-v3-turbo';

export const ALLOWED_CHAT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

export type AllowedChatModel = (typeof ALLOWED_CHAT_MODELS)[number];

export const ALLOWED_LIVE_VOICES = ['Kore', 'Zephyr', 'Aoede', 'Puck'] as const;
export type AllowedLiveVoice = (typeof ALLOWED_LIVE_VOICES)[number];

export interface WebSearchResultCard {
  id: string;
  title: string;
  snippet: string;
  siteName: string;
  domain: string;
  url: string;
  publishedDate?: string;
  thumbnailUrl?: string;
  provider: 'tavily' | 'google_search';
  score?: number;
}

export interface WebSearchResponse {
  ok: boolean;
  configured: boolean;
  provider: 'tavily' | 'google_search' | 'none';
  query: string;
  answer?: string;
  results: WebSearchResultCard[];
  notice?: string;
  error?: string;
}

export interface ExtractedPagePreview {
  ok: boolean;
  url: string;
  domain: string;
  title: string;
  summaryText: string;
  wordCount: number;
  publishedDate?: string;
  provider: 'tavily' | 'direct_fetch';
  error?: string;
}

export interface ProductImageCard {
  id: string;
  title: string;
  queryTag: string;
  imageUrl: string;
  thumbnailUrl: string;
  photographer: string;
  sourceName: 'Pexels';
  sourceUrl: string;
  width: number;
  height: number;
}

export interface ImageSearchResponse {
  ok: boolean;
  configured: boolean;
  query: string;
  images: ProductImageCard[];
  notice?: string;
  error?: string;
}

export interface AiEventLogEntry {
  id: string;
  atMs: number;
  level: 'info' | 'warn' | 'error';
  area: 'core' | 'live' | 'search' | 'images' | 'fashion' | 'tools';
  message: string;
}

export interface ProviderHealthStatus {
  id:
    | 'gemini_core'
    | 'gemini_live'
    | 'groq'
    | 'bazaarlink'
    | 'nvidia_nim'
    | 'tavily_search'
    | 'pexels_images';
  labelAr: string;
  labelEn: string;
  configured: boolean;
  activeModel?: string;
  status: 'ready' | 'unconfigured' | 'degraded';
  detailAr: string;
  detailEn: string;
}

export interface AiUsageSummary {
  minuteCount: number;
  minuteLimit: number;
  dailyCount: number;
  dailyLimit: number;
}

const MAX_LOG_ENTRIES = 80;
const aiEventLogs: AiEventLogEntry[] = [];
const dailyUsageByRateKey = new Map<string, { dayKey: string; count: number }>();
const minuteBucketsByRateKey = new Map<string, number[]>();

const DAILY_LIMIT_DEFAULT = 250;
const MINUTE_LIMIT_DEFAULT = 20;

let cachedStandardAiKey = '';
let cachedStandardAi: GoogleGenAI | null = null;
let cachedV1BetaAiKey = '';
let cachedV1BetaAi: GoogleGenAI | null = null;
let cachedFastAudioAiKey = '';
let cachedFastAudioAi: GoogleGenAI | null = null;

export function resolveGeminiApiKey(): string {
  return String(
    process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      '',
  ).trim();
}

export function resolveTavilyApiKey(): string {
  return String(process.env.TAVILY_API_KEY || '').trim();
}

export function resolvePexelsApiKey(): string {
  return String(process.env.PEXELS_API_KEY || '').trim();
}

export function resolveNvidiaApiKey(): string {
  return String(process.env.NVIDIA_API_KEY || process.env.NVAPI_KEY || '').trim();
}

export function resolveNvidiaModel(): string {
  return String(process.env.NVIDIA_MODEL || '').trim() || DEFAULT_NVIDIA_MODEL;
}

export function resolveBazaarlinkApiKey(): string {
  return String(process.env.BAZAARLINK_API_KEY || '').trim();
}

export function resolveBazaarlinkModel(): string {
  return String(process.env.BAZAARLINK_MODEL || '').trim() || DEFAULT_BAZAARLINK_MODEL;
}

export function resolveGroqApiKey(): string {
  return String(process.env.GROQ_API_KEY || '').trim();
}

export function resolveGroqModel(): string {
  return String(process.env.GROQ_MODEL || '').trim() || DEFAULT_GROQ_MODEL;
}

export function resolveGroqSttModel(): string {
  return String(process.env.GROQ_STT_MODEL || '').trim() || DEFAULT_GROQ_STT_MODEL;
}

export function resolveChatModel(preferred?: unknown): AllowedChatModel {
  const pref = typeof preferred === 'string' ? preferred.trim() : '';
  if ((ALLOWED_CHAT_MODELS as readonly string[]).includes(pref)) {
    return pref as AllowedChatModel;
  }
  const envModel = String(process.env.GEMINI_MODEL || '').trim();
  if ((ALLOWED_CHAT_MODELS as readonly string[]).includes(envModel)) {
    return envModel as AllowedChatModel;
  }
  return CORE_GEMINI_MODEL;
}

export function resolveVoiceName(preferred?: unknown): AllowedLiveVoice {
  const pref = typeof preferred === 'string' ? preferred.trim() : '';
  if ((ALLOWED_LIVE_VOICES as readonly string[]).includes(pref)) {
    return pref as AllowedLiveVoice;
  }
  return 'Kore';
}

export function getStandardAiClient(apiKey: string): GoogleGenAI {
  if (cachedStandardAi && cachedStandardAiKey === apiKey) {
    return cachedStandardAi;
  }
  cachedStandardAiKey = apiKey;
  cachedStandardAi = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 18_000,
      retryOptions: { attempts: 1 },
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return cachedStandardAi;
}

export function getV1BetaAiClient(apiKey: string): GoogleGenAI {
  if (cachedV1BetaAi && cachedV1BetaAiKey === apiKey) {
    return cachedV1BetaAi;
  }
  cachedV1BetaAiKey = apiKey;
  cachedV1BetaAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 18_000,
      retryOptions: { attempts: 1 },
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return cachedV1BetaAi;
}

export function getFastAudioAiClient(apiKey: string): GoogleGenAI {
  if (cachedFastAudioAi && cachedFastAudioAiKey === apiKey) {
    return cachedFastAudioAi;
  }
  cachedFastAudioAiKey = apiKey;
  cachedFastAudioAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      timeout: 9_000,
      retryOptions: { attempts: 1 },
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return cachedFastAudioAi;
}

export function recordAiEvent(
  level: AiEventLogEntry['level'],
  area: AiEventLogEntry['area'],
  message: string,
): void {
  const cleanMsg = String(message || '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]')
    .replace(/AQ\.[0-9A-Za-z_.-]{20,}/g, '[redacted-key]')
    .replace(/tvly-[0-9A-Za-z_-]{12,}/gi, '[redacted-key]')
    .replace(/nvapi-[0-9A-Za-z_-]{12,}/gi, '[redacted-key]')
    .replace(/sk-bl-[0-9A-Za-z_-]{12,}/gi, '[redacted-key]')
    .replace(/gsk_[0-9A-Za-z_-]{12,}/gi, '[redacted-key]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [redacted]')
    .trim()
    .slice(0, 320);
  if (!cleanMsg) return;
  aiEventLogs.unshift({
    id: `ailog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    atMs: Date.now(),
    level,
    area,
    message: cleanMsg,
  });
  if (aiEventLogs.length > MAX_LOG_ENTRIES) {
    aiEventLogs.length = MAX_LOG_ENTRIES;
  }
}

export function getAiEventLogs(limit = 30): AiEventLogEntry[] {
  const safeLimit = Math.max(1, Math.min(80, Math.trunc(limit)));
  return aiEventLogs.slice(0, safeLimit);
}

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function consumeAiQuota(
  rateKey: string,
  minuteLimit = MINUTE_LIMIT_DEFAULT,
  dailyLimit = DAILY_LIMIT_DEFAULT,
): { allowed: boolean; reason?: 'minute' | 'daily'; usage: AiUsageSummary } {
  const now = Date.now();
  const safeMinuteLimit = Math.max(1, Math.min(60, Math.trunc(minuteLimit)));
  const safeDailyLimit = Math.max(10, Math.min(2000, Math.trunc(dailyLimit)));
  const bucketKey = rateKey || 'admin';

  const recent = (minuteBucketsByRateKey.get(bucketKey) ?? []).filter((t) => now - t < 60_000);
  const dayKey = getTodayKey();
  const existingDaily = dailyUsageByRateKey.get(bucketKey);
  const currentDaily = existingDaily && existingDaily.dayKey === dayKey ? existingDaily.count : 0;

  if (recent.length >= safeMinuteLimit) {
    minuteBucketsByRateKey.set(bucketKey, recent);
    return {
      allowed: false,
      reason: 'minute',
      usage: {
        minuteCount: recent.length,
        minuteLimit: safeMinuteLimit,
        dailyCount: currentDaily,
        dailyLimit: safeDailyLimit,
      },
    };
  }

  if (currentDaily >= safeDailyLimit) {
    return {
      allowed: false,
      reason: 'daily',
      usage: {
        minuteCount: recent.length,
        minuteLimit: safeMinuteLimit,
        dailyCount: currentDaily,
        dailyLimit: safeDailyLimit,
      },
    };
  }

  recent.push(now);
  minuteBucketsByRateKey.set(bucketKey, recent);
  dailyUsageByRateKey.set(bucketKey, { dayKey, count: currentDaily + 1 });

  if (minuteBucketsByRateKey.size > 400) {
    for (const [k, v] of minuteBucketsByRateKey) {
      if (!v.some((t) => now - t < 60_000)) minuteBucketsByRateKey.delete(k);
    }
  }

  return {
    allowed: true,
    usage: {
      minuteCount: recent.length,
      minuteLimit: safeMinuteLimit,
      dailyCount: currentDaily + 1,
      dailyLimit: safeDailyLimit,
    },
  };
}

export function getAiUsageSummary(rateKey: string): AiUsageSummary {
  const now = Date.now();
  const bucketKey = rateKey || 'admin';
  const recent = (minuteBucketsByRateKey.get(bucketKey) ?? []).filter((t) => now - t < 60_000);
  const dayKey = getTodayKey();
  const existingDaily = dailyUsageByRateKey.get(bucketKey);
  const currentDaily = existingDaily && existingDaily.dayKey === dayKey ? existingDaily.count : 0;
  return {
    minuteCount: recent.length,
    minuteLimit: MINUTE_LIMIT_DEFAULT,
    dailyCount: currentDaily,
    dailyLimit: DAILY_LIMIT_DEFAULT,
  };
}

export function isUnsafePublicUrlHostname(hostname: string): boolean {
  const clean = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;
  if (
    clean === 'localhost' ||
    clean === '0.0.0.0' ||
    clean === '::1' ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.localhost')
  ) {
    return true;
  }

  const ipType = net.isIP(clean);
  if (ipType === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  } else if (ipType === 6) {
    if (
      clean === '::' ||
      clean === '::1' ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('fe80') ||
      clean.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

export function validateExternalHttpUrl(rawUrl: unknown): { url: string; domain: string } | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    if (isUnsafePublicUrlHostname(parsed.hostname)) return null;
    return {
      url: parsed.toString(),
      domain: parsed.hostname.replace(/^www\./i, ''),
    };
  } catch {
    return null;
  }
}

export function canonicalizeHttpUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hostname = parsed.hostname.toLowerCase();
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (
        /^utm_/i.test(key) ||
        key === 'fbclid' ||
        key === 'gclid' ||
        key === 'mc_cid' ||
        key === 'mc_eid'
      ) {
        parsed.searchParams.delete(key);
      }
    }
    if (parsed.pathname.length > 1) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    }
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

const tavilyCache = new Map<string, { expiresAt: number; value: WebSearchResponse }>();
const pexelsCache = new Map<string, { expiresAt: number; value: ImageSearchResponse }>();
const extractPageCache = new Map<string, { expiresAt: number; value: ExtractedPagePreview }>();

export async function searchWebWithTavily(params: {
  query: string;
  maxResults?: number;
  searchDepth?: 'basic' | 'advanced';
  includeAnswer?: boolean;
  includeImages?: boolean;
  timeoutMs?: number;
}): Promise<WebSearchResponse> {
  const cleanQuery = String(params.query || '').trim().slice(0, 320);
  if (!cleanQuery) {
    return {
      ok: false,
      configured: Boolean(resolveTavilyApiKey()),
      provider: 'none',
      query: '',
      results: [],
      error: 'يرجى إدخال عبارة بحث صالحة.',
    };
  }

  const tavilyKey = resolveTavilyApiKey();
  if (!tavilyKey) {
    return {
      ok: false,
      configured: false,
      provider: 'none',
      query: cleanQuery,
      results: [],
      notice: 'مفتاح Tavily غير مضاف على الخادم حالياً (TAVILY_API_KEY). سيتم الاعتماد على بحث Gemini عند الحاجة.',
    };
  }

  const cacheKey = `${cleanQuery.toLowerCase()}|${params.searchDepth || 'basic'}|${params.maxResults ?? 6}|${params.includeImages !== false}`;
  const cached = tavilyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const timeoutMs =
    typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs)
      ? Math.max(900, Math.min(15_000, Math.trunc(params.timeoutMs)))
      : 11_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        api_key: tavilyKey,
        query: cleanQuery,
        search_depth: params.searchDepth || 'basic',
        max_results: Math.max(1, Math.min(8, params.maxResults ?? 6)),
        include_answer: params.includeAnswer !== false,
        include_images: params.includeImages !== false,
        include_raw_content: false,
      }),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      answer?: string;
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
        published_date?: string;
        score?: number;
      }>;
      images?: Array<string | { url?: string }>;
      detail?: { error?: string };
      error?: string;
    };

    if (!response.ok) {
      const errMsg = data?.detail?.error || data?.error || `HTTP ${response.status}`;
      recordAiEvent('error', 'search', `Tavily search failed (${response.status}): ${errMsg}`);
      return {
        ok: false,
        configured: true,
        provider: 'tavily',
        query: cleanQuery,
        results: [],
        error: `تعذر إتمام البحث عبر Tavily (${response.status}).`,
      };
    }

    const rawImages = Array.isArray(data.images)
      ? data.images
          .map((img) => (typeof img === 'string' ? img : img?.url))
          .map((u) => validateExternalHttpUrl(u)?.url || '')
          .filter(Boolean)
      : [];

    const cards: WebSearchResultCard[] = [];
    const seenUrls = new Set<string>();
    const rawResults = Array.isArray(data.results) ? data.results : [];

    for (let i = 0; i < rawResults.length; i++) {
      const item = rawResults[i];
      const safe = validateExternalHttpUrl(item?.url);
      if (!safe) continue;
      const canonical = canonicalizeHttpUrl(safe.url);
      if (seenUrls.has(canonical)) continue;
      seenUrls.add(canonical);
      const title = String(item?.title || safe.domain).trim().slice(0, 180);
      const snippet = String(item?.content || '').replace(/\s+/g, ' ').trim().slice(0, 460);
      const publishedDate =
        typeof item?.published_date === 'string' && item.published_date.trim()
          ? item.published_date.trim().slice(0, 40)
          : undefined;
      cards.push({
        id: `tav_${i}_${safe.domain}`,
        title,
        snippet,
        siteName: safe.domain,
        domain: safe.domain,
        url: safe.url,
        ...(publishedDate ? { publishedDate } : {}),
        ...(rawImages[i] ? { thumbnailUrl: rawImages[i] } : {}),
        provider: 'tavily',
        ...(typeof item?.score === 'number' ? { score: Math.round(item.score * 100) / 100 } : {}),
      });
    }

    const result: WebSearchResponse = {
      ok: true,
      configured: true,
      provider: 'tavily',
      query: cleanQuery,
      ...(typeof data.answer === 'string' && data.answer.trim()
        ? { answer: data.answer.trim().slice(0, 1400) }
        : {}),
      results: cards,
    };
    if (tavilyCache.size > 40) tavilyCache.clear();
    tavilyCache.set(cacheKey, { expiresAt: Date.now() + 120_000, value: result });
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordAiEvent('error', 'search', `Tavily request error: ${msg}`);
    return {
      ok: false,
      configured: true,
      provider: 'tavily',
      query: cleanQuery,
      results: [],
      error: 'تعذر الاتصال بخدمة البحث حالياً.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function stripHtmlToReadableText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? titleMatch[1].replace(/\s+/g, ' ').replace(/&amp;/g, '&').trim().slice(0, 180)
    : '';
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(?:p|div|li|br|h[1-6]|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: cleaned.slice(0, 6000) };
}

export async function extractWebPageSafely(rawUrl: unknown): Promise<ExtractedPagePreview> {
  const safe = validateExternalHttpUrl(rawUrl);
  if (!safe) {
    return {
      ok: false,
      url: '',
      domain: '',
      title: '',
      summaryText: '',
      wordCount: 0,
      provider: 'direct_fetch',
      error: 'الرابط غير صالح أو غير مسموح بفتحه.',
    };
  }

  const canonicalUrl = canonicalizeHttpUrl(safe.url);
  const cachedPage = extractPageCache.get(canonicalUrl);
  if (cachedPage && cachedPage.expiresAt > Date.now()) {
    return cachedPage.value;
  }

  const setCachedPage = (preview: ExtractedPagePreview): ExtractedPagePreview => {
    if (preview.ok) {
      if (extractPageCache.size >= 30) extractPageCache.clear();
      extractPageCache.set(canonicalUrl, { expiresAt: Date.now() + 120_000, value: preview });
    }
    return preview;
  };

  const tavilyKey = resolveTavilyApiKey();
  if (tavilyKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11_000);
    try {
      const resp = await fetch('https://api.tavily.com/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ api_key: tavilyKey, urls: [safe.url] }),
        signal: controller.signal,
      });
      if (resp.ok) {
        const json = (await resp.json().catch(() => ({}))) as {
          results?: Array<{ url?: string; raw_content?: string; title?: string }>;
        };
        const first = Array.isArray(json.results) ? json.results[0] : undefined;
        const content = String(first?.raw_content || '').trim();
        if (content) {
          const clipped = content.slice(0, 5000);
          const wordCount = clipped.split(/\s+/).filter(Boolean).length;
          return setCachedPage({
            ok: true,
            url: safe.url,
            domain: safe.domain,
            title: String(first?.title || safe.domain).trim().slice(0, 180),
            summaryText: clipped,
            wordCount,
            provider: 'tavily',
          });
        }
      }
    } catch (err) {
      recordAiEvent('warn', 'search', `Tavily extract fallback for ${safe.domain}: ${String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  // Safe direct fetch fallback (HTTPS/HTTP public hosts only, no redirects to private hosts)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const resp = await fetch(safe.url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mido-Optics-Reader/1.0',
        Accept: 'text/html,text/plain;q=0.9',
      },
      redirect: 'manual',
      signal: controller.signal,
    });
    if (resp.status >= 300 && resp.status < 400) {
      return {
        ok: false,
        url: safe.url,
        domain: safe.domain,
        title: safe.domain,
        summaryText: '',
        wordCount: 0,
        provider: 'direct_fetch',
        error: 'هذا الرابط يقوم بإعادة توجيه، يرجى فتح المصدر الأصلي في نافذة آمنة.',
      };
    }
    if (!resp.ok) {
      return {
        ok: false,
        url: safe.url,
        domain: safe.domain,
        title: safe.domain,
        summaryText: '',
        wordCount: 0,
        provider: 'direct_fetch',
        error: `تعذر قراءة الصفحة (${resp.status}).`,
      };
    }
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      return {
        ok: false,
        url: safe.url,
        domain: safe.domain,
        title: safe.domain,
        summaryText: '',
        wordCount: 0,
        provider: 'direct_fetch',
        error: 'نوع الملف غير مدعوم للمعاينة النصية داخل التطبيق.',
      };
    }
    const rawBody = (await resp.text()).slice(0, 250_000);
    const extracted = contentType.includes('text/html')
      ? stripHtmlToReadableText(rawBody)
      : { title: safe.domain, text: rawBody.slice(0, 5000) };
    const wordCount = extracted.text.split(/\s+/).filter(Boolean).length;
    return setCachedPage({
      ok: true,
      url: safe.url,
      domain: safe.domain,
      title: extracted.title || safe.domain,
      summaryText: extracted.text,
      wordCount,
      provider: 'direct_fetch',
    });
  } catch (err) {
    recordAiEvent('warn', 'search', `Safe reader error for ${safe.domain}: ${String(err)}`);
    return {
      ok: false,
      url: safe.url,
      domain: safe.domain,
      title: safe.domain,
      summaryText: '',
      wordCount: 0,
      provider: 'direct_fetch',
      error: 'تعذر تحميل معاينة الصفحة حالياً.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchEyewearImagesWithPexels(params: {
  query: string;
  perPage?: number;
  timeoutMs?: number;
}): Promise<ImageSearchResponse> {
  const cleanQuery = String(params.query || '').trim().slice(0, 140);
  if (!cleanQuery) {
    return {
      ok: false,
      configured: Boolean(resolvePexelsApiKey()),
      query: '',
      images: [],
      error: 'اكتب اسم الموديل أو نوع النظارة للبحث عن صور.',
    };
  }

  const pexelsKey = resolvePexelsApiKey();
  if (!pexelsKey) {
    return {
      ok: false,
      configured: false,
      query: cleanQuery,
      images: [],
      notice:
        'مفتاح Pexels غير مضاف على الخادم حالياً (PEXELS_API_KEY). أضفه في إعدادات البيئة لتفعيل معرض الصور الحقيقية.',
    };
  }

  const cacheKey = `${cleanQuery.toLowerCase()}|${params.perPage ?? 8}`;
  const cached = pexelsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const normalizedQuery = /glasses|eyewear|sunglasses|frames|opti|نظار/i.test(cleanQuery)
    ? cleanQuery
    : `${cleanQuery} eyewear sunglasses`;

  const timeoutMs =
    typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs)
      ? Math.max(1000, Math.min(12_000, Math.trunc(params.timeoutMs)))
      : 10_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(normalizedQuery)}&per_page=${Math.max(
      1,
      Math.min(12, params.perPage ?? 8),
    )}&orientation=landscape`;

    const resp = await fetch(url, {
      headers: {
        Authorization: pexelsKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!resp.ok) {
      recordAiEvent('error', 'images', `Pexels HTTP ${resp.status}`);
      return {
        ok: false,
        configured: true,
        query: cleanQuery,
        images: [],
        error: `تعذر جلب الصور من Pexels (${resp.status}).`,
      };
    }

    const json = (await resp.json().catch(() => ({}))) as {
      photos?: Array<{
        id?: number;
        width?: number;
        height?: number;
        url?: string;
        photographer?: string;
        alt?: string;
        src?: {
          large?: string;
          medium?: string;
          original?: string;
        };
      }>;
    };

    const images: ProductImageCard[] = [];
    for (const p of json.photos ?? []) {
      const imageUrl = validateExternalHttpUrl(p?.src?.large || p?.src?.original)?.url;
      const thumbnailUrl = validateExternalHttpUrl(p?.src?.medium || p?.src?.large)?.url;
      const sourceUrl = validateExternalHttpUrl(p?.url)?.url || 'https://www.pexels.com';
      if (!imageUrl || !thumbnailUrl) continue;
      images.push({
        id: `px_${p.id ?? Math.random().toString(36).slice(2, 8)}`,
        title: String(p.alt || cleanQuery).trim().slice(0, 140),
        queryTag: cleanQuery,
        imageUrl,
        thumbnailUrl,
        photographer: String(p.photographer || 'Pexels Creator').trim().slice(0, 80),
        sourceName: 'Pexels',
        sourceUrl,
        width: Number(p.width) || 1200,
        height: Number(p.height) || 800,
      });
    }

    const result: ImageSearchResponse = {
      ok: true,
      configured: true,
      query: cleanQuery,
      images,
    };
    if (pexelsCache.size > 40) pexelsCache.clear();
    pexelsCache.set(cacheKey, { expiresAt: Date.now() + 300_000, value: result });
    return result;
  } catch (err) {
    recordAiEvent('error', 'images', `Pexels request error: ${String(err)}`);
    return {
      ok: false,
      configured: true,
      query: cleanQuery,
      images: [],
      error: 'تعذر الاتصال بخدمة الصور حالياً.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiCompatibleChatCompletion(params: {
  providerName: string;
  endpointUrl: string;
  apiKey: string;
  missingKeyError: string;
  modelUsed: string;
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
  onDelta?: (deltaText: string) => void;
}): Promise<{
  ok: boolean;
  text?: string;
  modelUsed: string;
  status?: number;
  error?: string;
}> {
  const { providerName, endpointUrl, apiKey, missingKeyError, modelUsed, onDelta } = params;
  if (!apiKey) {
    return {
      ok: false,
      modelUsed,
      status: 503,
      error: missingKeyError,
    };
  }

  const runRequest = async (useJsonFormat: boolean, allowStream: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 15_000);
    try {
      const response = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: allowStream ? 'text/event-stream, application/json' : 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelUsed,
          messages: [
            { role: 'system', content: params.systemInstruction },
            { role: 'user', content: params.userPrompt },
          ],
          temperature: 0.25,
          max_tokens: params.maxTokens ?? 1800,
          ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
          ...(allowStream ? { stream: true } : {}),
        }),
        signal: controller.signal,
      });

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (response.ok && allowStream && contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let fullText = '';

        const consumeLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) return;
          const payloadStr = trimmed.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') return;
          try {
            const parsed = JSON.parse(payloadStr) as {
              choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
            };
            const piece =
              parsed?.choices?.[0]?.delta?.content ??
              parsed?.choices?.[0]?.message?.content ??
              '';
            if (piece) {
              fullText += piece;
              onDelta?.(piece);
            }
          } catch {
            // ignore partial/malformed SSE chunk
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let newlineIdx = buffer.indexOf('\n');
          while (newlineIdx !== -1) {
            const line = buffer.slice(0, newlineIdx);
            buffer = buffer.slice(newlineIdx + 1);
            consumeLine(line);
            newlineIdx = buffer.indexOf('\n');
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) consumeLine(buffer);

        const cleanStreamText = fullText.trim();
        if (!cleanStreamText) {
          return {
            ok: false,
            modelUsed,
            status: 502,
            error: `Empty ${providerName} response.`,
          };
        }
        return { ok: true, text: cleanStreamText, modelUsed };
      }

      const payload = (await response.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
        detail?: string;
      };
      if (!response.ok) {
        return {
          ok: false,
          modelUsed,
          status: response.status,
          error:
            payload?.error?.message ||
            payload?.detail ||
            `${providerName} HTTP ${response.status}`,
        };
      }
      const text = String(payload?.choices?.[0]?.message?.content || '').trim();
      if (!text) {
        return {
          ok: false,
          modelUsed,
          status: 502,
          error: `Empty ${providerName} response.`,
        };
      }
      if (allowStream && onDelta) {
        onDelta(text);
      }
      return { ok: true, text, modelUsed };
    } catch (err) {
      return {
        ok: false,
        modelUsed,
        status: 502,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await runRequest(Boolean(params.expectJson), Boolean(onDelta));
  if (!res.ok && params.expectJson && res.status === 400) {
    res = await runRequest(false, Boolean(onDelta));
  }
  if (!res.ok) {
    recordAiEvent('error', 'core', `${providerName} (${modelUsed}) error: ${res.error || 'unknown'}`);
  }
  return res;
}

export async function callGroqChatCompletion(params: {
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  maxTokens?: number;
  onDelta?: (deltaText: string) => void;
}): Promise<{
  ok: boolean;
  text?: string;
  modelUsed: string;
  status?: number;
  error?: string;
}> {
  return callOpenAiCompatibleChatCompletion({
    providerName: 'Groq AI',
    endpointUrl: 'https://api.groq.com/openai/v1/chat/completions',
    apiKey: resolveGroqApiKey(),
    missingKeyError: 'GROQ_API_KEY is not configured.',
    modelUsed: resolveGroqModel(),
    timeoutMs: 12_000,
    ...params,
  });
}

function extensionForAudioMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('aac')) return 'aac';
  if (lower.includes('flac')) return 'flac';
  return 'webm';
}

export async function transcribeAudioWithGroq(params: {
  audioBase64: string;
  mimeType: string;
  prompt?: string;
  language?: unknown;
}): Promise<{
  ok: boolean;
  transcript?: string;
  modelUsed: string;
  status?: number;
  error?: string;
}> {
  const apiKey = resolveGroqApiKey();
  const modelUsed = resolveGroqSttModel();
  if (!apiKey) {
    return {
      ok: false,
      modelUsed,
      status: 503,
      error: 'GROQ_API_KEY is not configured.',
    };
  }

  const ext = extensionForAudioMime(params.mimeType);
  const audioBuffer = Buffer.from(params.audioBase64, 'base64');
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type: params.mimeType || 'audio/webm' }), `voice.${ext}`);
  form.append('model', modelUsed);
  form.append('response_format', 'json');
  if (params.prompt) {
    form.append('prompt', params.prompt.slice(0, 400));
  }
  if (params.language === 'ar' || params.language === 'en') {
    form.append('language', params.language);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as {
      text?: string;
      error?: { message?: string };
      detail?: string;
    };
    if (!response.ok) {
      const errMsg = payload?.error?.message || payload?.detail || `Groq Whisper HTTP ${response.status}`;
      recordAiEvent('error', 'live', `Groq Whisper (${modelUsed}) error: ${errMsg}`);
      return {
        ok: false,
        modelUsed,
        status: response.status,
        error: errMsg,
      };
    }
    const transcript = String(payload?.text || '').trim();
    if (!transcript) {
      return {
        ok: false,
        modelUsed,
        status: 422,
        error: 'Empty Groq transcript.',
      };
    }
    return { ok: true, transcript, modelUsed };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordAiEvent('error', 'live', `Groq Whisper (${modelUsed}) error: ${msg}`);
    return {
      ok: false,
      modelUsed,
      status: 502,
      error: msg,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function callNvidiaChatCompletion(params: {
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  maxTokens?: number;
  onDelta?: (deltaText: string) => void;
}): Promise<{
  ok: boolean;
  text?: string;
  modelUsed: string;
  status?: number;
  error?: string;
}> {
  return callOpenAiCompatibleChatCompletion({
    providerName: 'NVIDIA NIM',
    endpointUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    apiKey: resolveNvidiaApiKey(),
    missingKeyError: 'NVIDIA_API_KEY is not configured.',
    modelUsed: resolveNvidiaModel(),
    ...params,
  });
}

export async function callBazaarlinkChatCompletion(params: {
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  maxTokens?: number;
  onDelta?: (deltaText: string) => void;
}): Promise<{
  ok: boolean;
  text?: string;
  modelUsed: string;
  status?: number;
  error?: string;
}> {
  return callOpenAiCompatibleChatCompletion({
    providerName: 'BazaarLink AI',
    endpointUrl: 'https://api.bazaarlink.ai/v1/chat/completions',
    apiKey: resolveBazaarlinkApiKey(),
    missingKeyError: 'BAZAARLINK_API_KEY is not configured.',
    modelUsed: resolveBazaarlinkModel(),
    ...params,
  });
}

export function getAiServicesStatus(rateKey = 'admin'): {
  ok: boolean;
  defaultModel: AllowedChatModel;
  liveModel: string;
  transcribeModel: string;
  ttsModel: string;
  availableModels: readonly AllowedChatModel[];
  availableVoices: readonly AllowedLiveVoice[];
  usage: AiUsageSummary;
  providers: ProviderHealthStatus[];
} {
  const hasGemini = Boolean(resolveGeminiApiKey());
  const hasGroq = Boolean(resolveGroqApiKey());
  const hasBazaarlink = Boolean(resolveBazaarlinkApiKey());
  const hasNvidia = Boolean(resolveNvidiaApiKey());
  const hasTavily = Boolean(resolveTavilyApiKey());
  const hasPexels = Boolean(resolvePexelsApiKey());
  const activeChatModel = resolveChatModel();
  const groqModel = resolveGroqModel();
  const groqSttModel = resolveGroqSttModel();
  const bazaarlinkModel = resolveBazaarlinkModel();
  const nvidiaModel = resolveNvidiaModel();
  const hasTextFallback = hasGroq || hasBazaarlink || hasNvidia;
  const fallbackNamesList = [
    ...(hasGroq ? ['Groq AI'] : []),
    ...(hasBazaarlink ? ['BazaarLink AI'] : []),
    ...(hasNvidia ? ['NVIDIA NIM'] : []),
  ];
  const fallbackNamesAr = fallbackNamesList.join(' / ');
  const fallbackNamesEn = fallbackNamesList.join(' / ');

  const providers: ProviderHealthStatus[] = [
    {
      id: 'gemini_core',
      labelAr: 'العقل الأساسي (Gemini Core)',
      labelEn: 'AI Core (Gemini)',
      configured: hasGemini,
      activeModel: activeChatModel,
      status: hasGemini ? 'ready' : hasTextFallback ? 'degraded' : 'unconfigured',
      detailAr: hasGemini
        ? `مفعّل ويعمل بالنموذج ${activeChatModel}`
        : hasTextFallback
          ? `غير مضبوط؛ يعمل المساعد نصياً عبر ${fallbackNamesAr} لحين إضافة GEMINI_API_KEY.`
          : 'أضف GEMINI_API_KEY على الخادم لتفعيل المساعد.',
      detailEn: hasGemini
        ? `Active with ${activeChatModel}`
        : hasTextFallback
          ? `Not set; text chat is using ${fallbackNamesEn} until GEMINI_API_KEY is added.`
          : 'Configure GEMINI_API_KEY on server secrets.',
    },
    {
      id: 'gemini_live',
      labelAr: 'الصوت المباشر (Gemini Live + Flash Voice)',
      labelEn: 'Live & Flash Voice (Gemini)',
      configured: hasGemini,
      activeModel: LIVE_VOICE_GEMINI_MODEL,
      status: hasGemini ? 'ready' : 'unconfigured',
      detailAr: hasGemini
        ? `مفعّل للاتصال المباشر والاستماع والنطق الفوري (${LIVE_VOICE_GEMINI_MODEL} + ${TTS_GEMINI_MODEL})`
        : 'يعتمد على GEMINI_API_KEY على الخادم.',
      detailEn: hasGemini
        ? `Primary voice ready (${LIVE_VOICE_GEMINI_MODEL} + ${TTS_GEMINI_MODEL})`
        : 'Requires GEMINI_API_KEY on server.',
    },
    {
      id: 'groq',
      labelAr: 'البديل السريع (Groq + Whisper)',
      labelEn: 'Fast Fallback (Groq + Whisper)',
      configured: hasGroq,
      activeModel: groqModel,
      status: hasGroq ? 'ready' : 'unconfigured',
      detailAr: hasGroq
        ? `مفعّل كبديل نصي سريع (${groqModel}) واحتياطي لتفريغ الصوت (${groqSttModel})`
        : 'اختياري: أضف GROQ_API_KEY في متغيرات الخادم كبديل احتياطي للردود والصوت.',
      detailEn: hasGroq
        ? `Active fallback for fast chat (${groqModel}) & backup Whisper STT (${groqSttModel})`
        : 'Optional: add GROQ_API_KEY on server for fallback chat & backup STT.',
    },
    {
      id: 'bazaarlink',
      labelAr: 'محرك بديل (BazaarLink AI)',
      labelEn: 'Fallback LLM (BazaarLink)',
      configured: hasBazaarlink,
      activeModel: bazaarlinkModel,
      status: hasBazaarlink ? 'ready' : 'unconfigured',
      detailAr: hasBazaarlink
        ? `مفعّل بنموذج ${bazaarlinkModel} كمحرك نصي وتحليل بديل`
        : 'اختياري: أضف BAZAARLINK_API_KEY كبديل نصي عند غياب Gemini.',
      detailEn: hasBazaarlink
        ? `Active fallback via ${bazaarlinkModel}`
        : 'Optional: add BAZAARLINK_API_KEY as fallback chat engine.',
    },
    {
      id: 'nvidia_nim',
      labelAr: 'محرك احتياطي (NVIDIA NIM)',
      labelEn: 'Fallback LLM (NVIDIA NIM)',
      configured: hasNvidia,
      activeModel: nvidiaModel,
      status: hasNvidia ? 'ready' : 'unconfigured',
      detailAr: hasNvidia
        ? `مفعّل بنموذج ${nvidiaModel} كمحرك نصي وتحليل بديل`
        : 'اختياري: أضف NVIDIA_API_KEY كبديل نصي عند غياب Gemini.',
      detailEn: hasNvidia
        ? `Active fallback via ${nvidiaModel}`
        : 'Optional: add NVIDIA_API_KEY as fallback chat engine.',
    },
    {
      id: 'tavily_search',
      labelAr: 'بحث الإنترنت (Tavily Search)',
      labelEn: 'Web Search (Tavily)',
      configured: hasTavily,
      status: hasTavily ? 'ready' : 'unconfigured',
      detailAr: hasTavily
        ? 'مفعّل لنتائج الويب واستخراج المقالات'
        : 'اختياري: أضف TAVILY_API_KEY لبطاقات بحث متقدمة (بحث Gemini متاح كبديل).',
      detailEn: hasTavily
        ? 'Configured for structured web search & page extract'
        : 'Optional: add TAVILY_API_KEY for rich search cards.',
    },
    {
      id: 'pexels_images',
      labelAr: 'معرض الصور (Pexels Gallery)',
      labelEn: 'Image Gallery (Pexels)',
      configured: hasPexels,
      status: hasPexels ? 'ready' : 'unconfigured',
      detailAr: hasPexels
        ? 'مفعّل لجلب صور النظارات الحقيقية مع حفظ حقوق المصدر'
        : 'أضف PEXELS_API_KEY على الخادم لتفعيل معرض صور النظارات.',
      detailEn: hasPexels
        ? 'Configured for licensed eyewear photography'
        : 'Add PEXELS_API_KEY on server for real eyewear photos.',
    },
  ];

  return {
    ok: true,
    defaultModel: activeChatModel,
    liveModel: LIVE_VOICE_GEMINI_MODEL,
    transcribeModel: TRANSCRIBE_GEMINI_MODEL,
    ttsModel: TTS_GEMINI_MODEL,
    availableModels: ALLOWED_CHAT_MODELS,
    availableVoices: ALLOWED_LIVE_VOICES,
    usage: getAiUsageSummary(rateKey),
    providers,
  };
}

export async function runAiConnectionTests(): Promise<{
  ok: boolean;
  testedAtMs: number;
  results: Array<{
    id: ProviderHealthStatus['id'];
    ok: boolean;
    latencyMs: number;
    messageAr: string;
    messageEn: string;
  }>;
}> {
  type TestResultEntry = {
    id: ProviderHealthStatus['id'];
    ok: boolean;
    latencyMs: number;
    messageAr: string;
    messageEn: string;
  };

  const geminiKey = resolveGeminiApiKey();
  const chatModel = resolveChatModel();

  const testGemini = async (): Promise<TestResultEntry[]> => {
    const t0 = Date.now();
    if (!geminiKey) {
      return [
        {
          id: 'gemini_core',
          ok: false,
          latencyMs: 0,
          messageAr: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.',
          messageEn: 'GEMINI_API_KEY is missing on server.',
        },
        {
          id: 'gemini_live',
          ok: false,
          latencyMs: 0,
          messageAr: 'يلزم ضبط GEMINI_API_KEY لتفعيل Gemini Live.',
          messageEn: 'GEMINI_API_KEY required for Live Voice.',
        },
      ];
    }
    try {
      const ai = getStandardAiClient(geminiKey);
      let interaction;
      try {
        interaction = await ai.interactions.create({
          model: chatModel,
          input: 'Reply with OK only.',
          store: false,
          generation_config: {
            thinking_level: chatModel === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          },
        });
      } catch (primaryErr) {
        const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (/401|403|API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(primaryMsg)) {
          throw primaryErr;
        }
        interaction = await ai.interactions.create({
          model: chatModel,
          input: 'Reply with OK only.',
        });
      }
      const text = (interaction.output_text || '').trim();
      const latencyMs = Date.now() - t0;
      const ok = Boolean(text);
      return [
        {
          id: 'gemini_core',
          ok,
          latencyMs,
          messageAr: ok ? `متصل بنجاح (${chatModel}) — ${latencyMs}ms` : 'استجابة فارغة من Gemini',
          messageEn: ok ? `Connected (${chatModel}) in ${latencyMs}ms` : 'Empty Gemini response',
        },
        {
          id: 'gemini_live',
          ok,
          latencyMs,
          messageAr: ok
            ? `مصادقة Live جاهزة (${LIVE_VOICE_GEMINI_MODEL})`
            : 'تعذر التحقق من صلاحية Live',
          messageEn: ok
            ? `Live auth ready (${LIVE_VOICE_GEMINI_MODEL})`
            : 'Live check failed',
        },
      ];
    } catch (err) {
      const latencyMs = Date.now() - t0;
      const msg = err instanceof Error ? err.message : String(err);
      recordAiEvent('error', 'core', `Connection test failed: ${msg}`);
      return [
        {
          id: 'gemini_core',
          ok: false,
          latencyMs,
          messageAr: 'فشل الاتصال بنموذج Gemini. تحقق من صلاحية المفتاح.',
          messageEn: 'Gemini connection failed. Verify server key.',
        },
        {
          id: 'gemini_live',
          ok: false,
          latencyMs,
          messageAr: 'تعذر التحقق من قناة الصوت المباشر.',
          messageEn: 'Live voice check failed.',
        },
      ];
    }
  };

  const testGroq = async (): Promise<TestResultEntry> => {
    const tGroq = Date.now();
    if (!resolveGroqApiKey()) {
      return {
        id: 'groq',
        ok: false,
        latencyMs: 0,
        messageAr: 'غير مفعّل (GROQ_API_KEY اختياري غير موجود).',
        messageEn: 'Not configured (optional GROQ_API_KEY missing).',
      };
    }
    const grRes = await callGroqChatCompletion({
      systemInstruction: 'Reply with OK only.',
      userPrompt: 'OK',
      expectJson: false,
      maxTokens: 12,
    });
    const latencyMs = Date.now() - tGroq;
    return {
      id: 'groq',
      ok: grRes.ok,
      latencyMs,
      messageAr: grRes.ok
        ? `متصل بنجاح (${grRes.modelUsed}) — ${latencyMs}ms`
        : grRes.error || 'فشل الاتصال بـ Groq AI',
      messageEn: grRes.ok
        ? `Connected (${grRes.modelUsed}) in ${latencyMs}ms`
        : grRes.error || 'Groq AI failed',
    };
  };

  const testBazaarlink = async (): Promise<TestResultEntry> => {
    const tBazaarlink = Date.now();
    if (!resolveBazaarlinkApiKey()) {
      return {
        id: 'bazaarlink',
        ok: false,
        latencyMs: 0,
        messageAr: 'غير مفعّل (BAZAARLINK_API_KEY اختياري غير موجود).',
        messageEn: 'Not configured (optional BAZAARLINK_API_KEY missing).',
      };
    }
    const blRes = await callBazaarlinkChatCompletion({
      systemInstruction: 'Reply with OK only.',
      userPrompt: 'Say hello in one sentence.',
      expectJson: false,
      maxTokens: 24,
    });
    const latencyMs = Date.now() - tBazaarlink;
    return {
      id: 'bazaarlink',
      ok: blRes.ok,
      latencyMs,
      messageAr: blRes.ok
        ? `متصل بنجاح (${blRes.modelUsed}) — ${latencyMs}ms`
        : blRes.error || 'فشل الاتصال بـ BazaarLink AI',
      messageEn: blRes.ok
        ? `Connected (${blRes.modelUsed}) in ${latencyMs}ms`
        : blRes.error || 'BazaarLink AI failed',
    };
  };

  const testNvidia = async (): Promise<TestResultEntry> => {
    const tNvidia = Date.now();
    if (!resolveNvidiaApiKey()) {
      return {
        id: 'nvidia_nim',
        ok: false,
        latencyMs: 0,
        messageAr: 'غير مفعّل (NVIDIA_API_KEY اختياري غير موجود).',
        messageEn: 'Not configured (optional NVIDIA_API_KEY missing).',
      };
    }
    const nvRes = await callNvidiaChatCompletion({
      systemInstruction: 'Reply with OK only.',
      userPrompt: 'OK',
      expectJson: false,
      maxTokens: 16,
    });
    const latencyMs = Date.now() - tNvidia;
    return {
      id: 'nvidia_nim',
      ok: nvRes.ok,
      latencyMs,
      messageAr: nvRes.ok
        ? `متصل بنجاح (${nvRes.modelUsed}) — ${latencyMs}ms`
        : nvRes.error || 'فشل الاتصال بـ NVIDIA NIM',
      messageEn: nvRes.ok
        ? `Connected (${nvRes.modelUsed}) in ${latencyMs}ms`
        : nvRes.error || 'NVIDIA NIM failed',
    };
  };

  const testTavily = async (): Promise<TestResultEntry> => {
    const t1 = Date.now();
    if (!resolveTavilyApiKey()) {
      return {
        id: 'tavily_search',
        ok: false,
        latencyMs: 0,
        messageAr: 'غير مفعّل (TAVILY_API_KEY غير موجود في البيئة).',
        messageEn: 'Not configured (TAVILY_API_KEY missing).',
      };
    }
    const searchRes = await searchWebWithTavily({
      query: 'Ray-Ban optical frames',
      maxResults: 1,
      includeAnswer: false,
    });
    const latencyMs = Date.now() - t1;
    return {
      id: 'tavily_search',
      ok: searchRes.ok,
      latencyMs,
      messageAr: searchRes.ok ? `متصل بنجاح — ${latencyMs}ms` : searchRes.error || 'فشل الاتصال بـ Tavily',
      messageEn: searchRes.ok ? `Connected in ${latencyMs}ms` : searchRes.error || 'Tavily failed',
    };
  };

  const testPexels = async (): Promise<TestResultEntry> => {
    const t2 = Date.now();
    if (!resolvePexelsApiKey()) {
      return {
        id: 'pexels_images',
        ok: false,
        latencyMs: 0,
        messageAr: 'غير مفعّل (PEXELS_API_KEY غير موجود في البيئة).',
        messageEn: 'Not configured (PEXELS_API_KEY missing).',
      };
    }
    const imgRes = await searchEyewearImagesWithPexels({ query: 'eyeglasses', perPage: 1 });
    const latencyMs = Date.now() - t2;
    return {
      id: 'pexels_images',
      ok: imgRes.ok,
      latencyMs,
      messageAr: imgRes.ok ? `متصل بنجاح — ${latencyMs}ms` : imgRes.error || 'فشل الاتصال بـ Pexels',
      messageEn: imgRes.ok ? `Connected in ${latencyMs}ms` : imgRes.error || 'Pexels failed',
    };
  };

  const [geminiResults, groqResult, bazaarlinkResult, nvidiaResult, tavilyResult, pexelsResult] =
    await Promise.all([
      testGemini(),
      testGroq(),
      testBazaarlink(),
      testNvidia(),
      testTavily(),
      testPexels(),
    ]);

  const results: TestResultEntry[] = [
    ...geminiResults,
    groqResult,
    bazaarlinkResult,
    nvidiaResult,
    tavilyResult,
    pexelsResult,
  ];

  return {
    ok: results.some((r) => r.ok),
    testedAtMs: Date.now(),
    results,
  };
}
