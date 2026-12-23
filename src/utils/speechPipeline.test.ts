import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AudioAutoplayBlockedError,
  buildTtsClientCacheKey,
  cleanTextForSpeech,
  clearClientTtsCache,
  computeScheduledStartTime,
  decodeBase64Pcm16ToFloat32,
  DEFAULT_PCM_JITTER_BUFFER_SEC,
  extractSpeakableSentencePrefix,
  getClientCachedTts,
  getClientTtsCacheStats,
  parsePcmSampleRate,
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

test('speechPipeline: يفك تشفير PCM16 24kHz إلى Float32 بدقة ويستخرج تردد العينة', () => {
  const samples = new Int16Array([0, 16384, -16384, 32767]);
  const base64 = Buffer.from(samples.buffer).toString('base64');
  const decoded = decodeBase64Pcm16ToFloat32(base64);
  assert.equal(decoded.length, 4);
  assert.equal(decoded[0], 0);
  assert.ok(Math.abs(decoded[1] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[2] + 0.5) < 0.001);
  assert.equal(parsePcmSampleRate('audio/l16;rate=16000'), 16000);
  assert.equal(parsePcmSampleRate('audio/l16'), 24000);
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

test('speechPipeline: يتجاوز رفض تردد العينة في AudioContext ويشغل WAV via decodeAudioData', async () => {
  clearClientTtsCache();
  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;

  let decodedViaAudioCtx = false;
  class StrictRateAudioContext {
    state = 'suspended';
    currentTime = 0;
    sampleRate = 48000;
    destination = {};
    constructor(opts?: { sampleRate?: number }) {
      if (opts?.sampleRate === 24000) {
        throw new Error('NotSupportedError: sampleRate 24000 unsupported');
      }
    }
    async resume() {
      this.state = 'running';
    }
    async close() {}
    async decodeAudioData(_ab: ArrayBuffer) {
      decodedViaAudioCtx = true;
      return { duration: 0.04 };
    }
    createBuffer(_ch: number, len: number, _sr: number) {
      return { duration: 0.01, getChannelData: () => new Float32Array(len) };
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
          setTimeout(() => node.onended?.(), 5);
        },
        stop: () => {},
      };
      return node;
    }
  }

  (globalThis as { window?: unknown }).window = {
    AudioContext: StrictRateAudioContext,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };

  const wavBase64 = Buffer.from('RIFFtestWAV').toString('base64');
  globalThis.fetch = (async () => {
    const line = `${JSON.stringify({ type: 'wav', data: wavBase64, mimeType: 'audio/wav' })}\n${JSON.stringify({ type: 'done' })}\n`;
    return new Response(line, {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    const ctrl = new StreamingSpeechController();
    ctrl.warmup();
    let started = false;
    ctrl.enqueueSegment('اختبار WAV مع تردد بديل.', {
      getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
      voiceName: 'Kore',
      onAudioStart: () => {
        started = true;
      },
    });
    await ctrl.waitUntilIdle();
    assert.equal(decodedViaAudioCtx, true);
    assert.equal(started, true);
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

test('speechPipeline: يتحول تلقائياً إلى نطق المتصفح عند غياب GEMINI_API_KEY (503) بدون تكرار الطلبات', async () => {
  clearClientTtsCache();
  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;
  const origUtt = (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;

  const spokenTexts: string[] = [];
  let ttsFetches = 0;

  class MockUtterance {
    text: string;
    lang = '';
    voice: unknown = null;
    volume = 1;
    rate = 1;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor(t: string) {
      this.text = t;
    }
  }

  (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance = MockUtterance;
  (globalThis as { window?: unknown }).window = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    speechSynthesis: {
      speaking: false,
      pending: false,
      getVoices: () => [{ lang: 'ar-EG', name: 'Arabic Egypt' }],
      resume: () => {},
      cancel: () => {},
      speak: (utt: MockUtterance) => {
        spokenTexts.push(utt.text);
        setTimeout(() => {
          utt.onstart?.();
          utt.onend?.();
        }, 5);
      },
    },
  };

  globalThis.fetch = (async () => {
    ttsFetches += 1;
    return new Response(
      JSON.stringify({ ok: false, error: 'خدمة الصوت غير مفعّلة' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const ctrl = new StreamingSpeechController();
    let started = false;
    const opts = {
      getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
      voiceName: 'Kore',
      allowBrowserFallback: true,
      onAudioStart: () => {
        if (!started) {
          started = true;
          ctrl.enqueueSegment('والرسالة التانية بدون طلب شبكة مكرر.', opts);
        }
      },
    };
    ctrl.enqueueSegment('الرسالة الأولى بصوت المتصفح.', opts);
    await ctrl.waitUntilIdle();

    assert.equal(started, true);
    assert.equal(ttsFetches, 1);
    assert.deepEqual(spokenTexts, [
      'الرسالة الأولى بصوت المتصفح.',
      'والرسالة التانية بدون طلب شبكة مكرر.',
    ]);
  } finally {
    clearClientTtsCache();
    globalThis.fetch = origFetch;
    if (origUtt === undefined) {
      delete (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
    } else {
      (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance = origUtt;
    }
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});

test('speechPipeline: clearPlayback يوقف الدور الحالي دون إغلاق AudioContext المفتوح', () => {
  const origWindow = (globalThis as { window?: unknown }).window;
  let closeCalls = 0;

  class MockUnlockedCtx {
    state: AudioContextState = 'running';
    currentTime = 1.5;
    sampleRate = 24000;
    destination = {};
    async resume() {
      this.state = 'running';
    }
    async close() {
      closeCalls += 1;
      this.state = 'closed';
    }
    createBuffer(_ch: number, len: number, _sr: number) {
      return { duration: 0.01, getChannelData: () => new Float32Array(len) };
    }
    createBufferSource() {
      return { buffer: null, connect: () => {}, start: () => {}, stop: () => {}, onended: null };
    }
  }

  (globalThis as { window?: unknown }).window = {
    AudioContext: MockUnlockedCtx,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };

  try {
    const ctrl = new StreamingSpeechController();
    ctrl.warmup();
    assert.equal(ctrl.isAudioUnlocked(), true);
    ctrl.clearPlayback();
    assert.equal(closeCalls, 0);
    assert.equal(ctrl.isAudioUnlocked(), true);
    ctrl.stop();
    assert.equal(closeCalls, 1);
    assert.equal(ctrl.isAudioUnlocked(), false);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = origWindow;
    }
  }
});

test('speechPipeline: لا يعلق إذا حظر المتصفح AudioContext ويرسل AudioAutoplayBlockedError بوضوح', async () => {
  clearClientTtsCache();
  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;

  class LockedAudioCtx {
    state: AudioContextState = 'suspended';
    currentTime = 0;
    sampleRate = 24000;
    destination = {};
    async resume() {
      // remains suspended (autoplay blocked)
    }
    async close() {
      this.state = 'closed';
    }
    createBuffer(_ch: number, len: number, _sr: number) {
      return { duration: 0.5, getChannelData: () => new Float32Array(len) };
    }
    createBufferSource() {
      return { buffer: null, connect: () => {}, start: () => {}, stop: () => {}, onended: null };
    }
  }

  (globalThis as { window?: unknown }).window = {
    AudioContext: LockedAudioCtx,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };

  const samplePcmBase64 = Buffer.from(new Uint8Array(64)).toString('base64');
  globalThis.fetch = (async () => {
    const line = `${JSON.stringify({ type: 'audio', data: samplePcmBase64, mimeType: 'audio/l16;rate=24000' })}\n${JSON.stringify({ type: 'done' })}\n`;
    return new Response(line, {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    const ctrl = new StreamingSpeechController();
    let capturedErr: unknown = null;
    ctrl.enqueueSegment('اختبار حظر التشغيل التلقائي.', {
      getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
      voiceName: 'Kore',
      allowBrowserFallback: false,
      onError: (err) => {
        capturedErr = err;
      },
    });
    await ctrl.waitUntilIdle();
    assert.ok(capturedErr instanceof AudioAutoplayBlockedError);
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

test('speechPipeline: لا يقطع الجمل القصيرة على الفاصلة ولا يسبب وقفات كلمة بكلمة', () => {
  const shortComma = 'أهلاً، يا فندم، طلب أحمد، جاهز.';
  assert.equal(extractSpeakableSentencePrefix(shortComma, 0), null);

  const chunks = splitSpeechChunks(
    'العميل أحمد حسن طلبه جاهز للاستلام اليوم ومتبقي عليه 400 جنيه فقط وتقدر تبعتله رسالة تأكيد على الواتساب مباشرة من الزر اللي تحت.',
  );
  assert.equal(chunks.length, 1);

  const longFullSentence =
    'أهلاً يا فندم، طلب العميل أحمد حسن جاهز للاستلام في فرع المعادي اليوم ومتبقي عليه 450 جنيه فقط بعد الخصم المعتمد. كمان تقدر تبعتله رسالة تأكيد مباشرة من هنا.';
  const extracted = extractSpeakableSentencePrefix(longFullSentence, 0);
  assert.ok(extracted);
  assert.match(extracted.chunk, /المعتمد\.$/);
});

test('speechPipeline: يضيف jitter cushion عند بداية البث ويربط المقاطع المتتالية بدون فجوات', async () => {
  assert.equal(
    computeScheduledStartTime(1.0, 0),
    1.0 + DEFAULT_PCM_JITTER_BUFFER_SEC,
  );
  assert.equal(
    computeScheduledStartTime(1.0, 0.99),
    1.0 + DEFAULT_PCM_JITTER_BUFFER_SEC,
  );
  assert.equal(computeScheduledStartTime(1.0, 1.35), 1.35);

  clearClientTtsCache();
  const origWindow = (globalThis as { window?: unknown }).window;
  const origFetch = globalThis.fetch;

  const startTimes: number[] = [];
  const sampleCounts: number[] = [];
  class TimingAudioContext {
    state: AudioContextState = 'running';
    currentTime = 2.0;
    sampleRate = 24000;
    destination = {};
    async resume() {}
    async close() {}
    createBuffer(_ch: number, len: number, _sr: number) {
      return { duration: 0.2, getChannelData: () => new Float32Array(len) };
    }
    createBufferSource() {
      const node: {
        buffer: { duration: number; getChannelData: () => Float32Array } | null;
        connect: () => void;
        onended: (() => void) | null;
        start: (when?: number) => void;
        stop: () => void;
      } = {
        buffer: null,
        connect: () => {},
        onended: null,
        start: (when = 0) => {
          if (when > 0 && node.buffer) {
            startTimes.push(when);
            sampleCounts.push(node.buffer.getChannelData().length);
          }
          setTimeout(() => node.onended?.(), 5);
        },
        stop: () => {},
      };
      return node;
    }
  }

  (globalThis as { window?: unknown }).window = {
    AudioContext: TimingAudioContext,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  };

  // Split 2 PCM16 samples (4 bytes) into odd chunks: 3 bytes + 1 byte
  const allBytes = Buffer.from(new Int16Array([1200, -1200]).buffer);
  const chunk1 = allBytes.subarray(0, 3).toString('base64');
  const chunk2 = allBytes.subarray(3, 4).toString('base64');
  globalThis.fetch = (async () => {
    const body = [
      JSON.stringify({ type: 'audio', data: chunk1, mimeType: 'audio/l16;rate=24000' }),
      JSON.stringify({ type: 'audio', data: chunk2, mimeType: 'audio/l16;rate=24000' }),
      JSON.stringify({ type: 'done' }),
    ].join('\n');
    return new Response(`${body}\n`, {
      status: 200,
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    const ctrl = new StreamingSpeechController();
    ctrl.warmup();
    ctrl.enqueueSegment('اختبار تتابع الصوت بدون تقطيع.', {
      getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
      voiceName: 'Aoede',
    });
    await ctrl.waitUntilIdle();
    assert.equal(startTimes.length, 2);
    assert.ok(Math.abs(startTimes[0] - (2.0 + DEFAULT_PCM_JITTER_BUFFER_SEC)) < 1e-6);
    assert.ok(Math.abs(startTimes[1] - (startTimes[0] + 0.2)) < 1e-6);
    assert.deepEqual(sampleCounts, [1, 1]);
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
