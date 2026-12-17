import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildTtsClientCacheKey,
  cleanTextForSpeech,
  clearClientTtsCache,
  decodeBase64Pcm16ToFloat32,
  extractSpeakableSentencePrefix,
  getClientCachedTts,
  getClientTtsCacheStats,
  setClientCachedTts,
  splitSpeechChunks,
  StreamingSpeechController,
} from './speechPipeline.ts';

test('speechPipeline: ينظف النص من الروابط والماركداون والإيموجي لتسريع النطق', () => {
  const cleaned = cleanTextForSpeech(
    'أهلاً بك! **السعر 450 ج.م** [تفاصيل](https://example.com) 😎\n```json\n{"a":1}\n```',
  );
  assert.equal(cleaned.includes('https://'), false);
  assert.equal(cleaned.includes('```'), false);
  assert.equal(cleaned.includes('**'), false);
  assert.match(cleaned, /أهلاً بك!/);
  assert.match(cleaned, /تفاصيل/);
});

test('speechPipeline: يقسم الردود الطويلة بحيث يكون الجزء الأول قصيراً وسريع التوليد', () => {
  const longReply =
    'العميل أحمد حسن طلبه جاهز للاستلام ومتبقي عليه 800 جنيه فقط. ' +
    'الإطار المختار هو Ray-Ban Clubmaster بسعر 1200 جنيه والعدسات بلوكت بسعر 600 جنيه وموعد التسليم المحدد يوم 19 ديسمبر. ' +
    'تقدر تبعتله رسالة تأكيد على الواتساب مباشرة من الزر اللي تحت أو تفتح الفاتورة للمراجعة.';

  const chunks = splitSpeechChunks(longReply, {
    firstChunkMaxChars: 90,
    nextChunkMaxChars: 200,
  });
  assert.ok(chunks.length >= 2);
  assert.ok(chunks[0].length <= 90);
  assert.match(chunks[0], /أحمد حسن/);
});

test('speechPipeline: يستخرج أول جملة كاملة فورياً أثناء بث النص من الذكاء الاصطناعي', () => {
  const buffer1 = 'أهلاً يا فندم، طلب أحمد';
  assert.equal(extractSpeakableSentencePrefix(buffer1, 0), null);

  const buffer2 = 'أهلاً يا فندم، طلب أحمد حسن جاهز للاستلام! وكمان المتبقي عليه 400 جنيه';
  const first = extractSpeakableSentencePrefix(buffer2, 0, 20, 120);
  assert.ok(first);
  assert.match(first.chunk, /^أهلاً يا فندم/);
  assert.ok(first.nextOffset > 20);

  // No duplicate extraction on unread tail until complete
  assert.equal(extractSpeakableSentencePrefix(buffer2, first.nextOffset, 40, 120), null);
});

test('speechPipeline: يفك تشفير PCM16 24kHz إلى Float32 بدقة', () => {
  const samples = new Int16Array([0, 16384, -16384, 32767]);
  const base64 = Buffer.from(samples.buffer).toString('base64');
  const decoded = decodeBase64Pcm16ToFloat32(base64);
  assert.equal(decoded.length, 4);
  assert.equal(decoded[0], 0);
  assert.ok(Math.abs(decoded[1] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[2] + 0.5) < 0.001);
});

test('speechPipeline: الكاش المحلي للعميل يمنع إعادة التحميل والمقاطع تُجلب بالتوازي', async () => {
  clearClientTtsCache();
  const key = buildTtsClientCacheKey('Aoede', 'أهلاً بك يا فندم');
  setClientCachedTts(key, { kind: 'pcm', chunks: ['AAAA'], mimeType: 'audio/l16;rate=24000' });
  assert.equal(getClientTtsCacheStats().size, 1);
  assert.equal(getClientCachedTts(key)?.kind, 'pcm');
  clearClientTtsCache();

  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;

  class MockAudioContext {
    state = 'running';
    currentTime = 0;
    destination = {};
    async resume() {}
    async close() {}
    createBuffer(_ch: number, len: number, _sr: number) {
      return {
        duration: 0.05,
        getChannelData: () => new Float32Array(len),
      };
    }
    createBufferSource() {
      const node: {
        buffer: unknown;
        connect: () => void;
        onended: (() => void) | null;
        start: () => void;
        stop: () => void;
      } = {
        buffer: null,
        connect: () => {},
        onended: null,
        start: () => {
          setTimeout(() => {
            node.onended?.();
          }, 15);
        },
        stop: () => {},
      };
      return node;
    }
  }

  const pcmBase64 = Buffer.from(new Int16Array([1000, -1000]).buffer).toString('base64');
  const fetchedTexts: string[] = [];

  (globalThis as { window?: unknown }).window = {
    AudioContext: MockAudioContext,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };

  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body || '{}')) as { text?: string };
    fetchedTexts.push(parsed.text || '');
    const line = `${JSON.stringify({ type: 'audio', data: pcmBase64, mimeType: 'audio/l16;rate=24000' })}\n${JSON.stringify({ type: 'done' })}\n`;
    return new Response(line, {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    const ctrl1 = new StreamingSpeechController();
    ctrl1.warmup();
    let startedCount = 0;
    const opts = {
      getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
      voiceName: 'Aoede',
      onAudioStart: () => {
        startedCount += 1;
      },
    };
    ctrl1.enqueueSegment('أول جملة سريعة جداً.', opts);
    ctrl1.enqueueSegment('تاني جملة بتتحمل في الخلفية فوراً.', opts);
    await ctrl1.waitUntilIdle();

    assert.equal(startedCount, 1);
    assert.deepEqual(fetchedTexts, ['أول جملة سريعة جداً.', 'تاني جملة بتتحمل في الخلفية فوراً.']);

    // Replay same first sentence with a new controller -> 0 network fetches via LRU cache
    const countBeforeReplay = fetchedTexts.length;
    const ctrl2 = new StreamingSpeechController();
    ctrl2.warmup();
    ctrl2.enqueueSegment('أول جملة سريعة جداً.', opts);
    await ctrl2.waitUntilIdle();
    assert.equal(fetchedTexts.length, countBeforeReplay);
  } finally {
    clearClientTtsCache();
    globalThis.fetch = origFetch;
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});

