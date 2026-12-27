import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalizeHttpUrl,
  CORE_GEMINI_MODEL,
  DEFAULT_BAZAARLINK_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_GROQ_STT_MODEL,
  getAiEventLogs,
  getAiServicesStatus,
  isUnsafePublicUrlHostname,
  recordAiEvent,
  resolveBazaarlinkApiKey,
  resolveBazaarlinkModel,
  resolveGroqApiKey,
  resolveGroqModel,
  resolveGroqSttModel,
  validateExternalHttpUrl,
} from './aiProviders.ts';
import {
  buildInteractionInput,
  DEFAULT_GEMINI_MODEL,
  extractGroundingEvidence,
  hasDisallowedTranscriptScript,
  IncrementalReplyStreamExtractor,
  MUTATION_ACTION_TYPES,
  parseStructuredAssistantOutput,
  resolveTaskThinkingLevel,
  runAssistant,
  runAssistantStream,
  shouldPreFetchTavily,
  shouldPreferSearchModel,
  shouldUseFastLiteModel,
  shouldUseStrictResponseSchema,
  synthesizeAssistantSpeech,
  synthesizeAssistantSpeechStream,
  transcribeAssistantAudio,
  type AssistantStreamEvent,
  type TtsStreamEvent,
} from './assistantService.ts';

test('assistant: النموذج الافتراضي هو gemini-4-hydrogen', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-4-hydrogen');
  assert.equal(CORE_GEMINI_MODEL, 'gemini-4-hydrogen');
});

test('assistant: يميّز الأوامر السريعة والتحيات والبحث بالعربي والإنجليزي', () => {
  assert.equal(shouldPreferSearchModel('ازيك'), false);
  assert.equal(shouldPreferSearchModel('السلام عليكم'), false);
  assert.equal(shouldPreferSearchModel('hi'), false);
  assert.equal(shouldPreferSearchModel('افتح صفحة المخزون'), false);
  assert.equal(shouldPreferSearchModel('open inventory'), false);
  assert.equal(shouldPreferSearchModel('add customer Ahmed frame 1200'), false);
  assert.equal(shouldPreferSearchModel('search blue cut lens prices in Egypt'), true);
  assert.equal(shouldPreferSearchModel('analyze monthly sales and suggest offers'), true);
  assert.equal(shouldPreferSearchModel('حلل السوق وأداء المحل'), true);
  assert.equal(shouldPreferSearchModel('حلل سوق سمنود'), true);
  assert.equal(shouldPreferSearchModel('حليلي سوق مصر'), true);
  assert.equal(shouldPreferSearchModel('حليلي المبيعات'), true);
  assert.equal(shouldPreferSearchModel('حلّيلي سوق مصر'), true);
});

test('assistant: يستخرج المصادر واستعلامات البحث الموثقة من خطوات Google Search', () => {
  const evidence = extractGroundingEvidence([
    {
      type: 'google_search_call',
      arguments: { queries: ['أسعار عدسات بلوكت في مصر 2026', 'سوق النظارات الطبية مصر'] },
    },
    {
      type: 'google_search_result',
      result: [
        { url: 'https://www.essilor.com/eg-en/lenses', title: 'Essilor Egypt Lenses' },
        { url: 'javascript:alert(1)', title: 'Unsafe URL' },
      ],
    },
    {
      type: 'model_output',
      content: [
        {
          type: 'text',
          text: 'ملخص البحث',
          annotations: [
            {
              type: 'url_citation',
              url: 'https://www.zeiss.com/vision-care/int/home.html',
              title: 'ZEISS Vision Care',
            },
            {
              type: 'url_citation',
              url: 'https://www.essilor.com/eg-en/lenses',
              title: 'Duplicate URL',
            },
          ],
        },
      ],
    },
  ]);

  assert.deepEqual(evidence.searchQueries, [
    'أسعار عدسات بلوكت في مصر 2026',
    'سوق النظارات الطبية مصر',
  ]);
  assert.equal(evidence.sources.length, 2);
  assert.equal(evidence.sources[0].domain, 'essilor.com');
  assert.equal(evidence.sources[1].domain, 'zeiss.com');
  assert.equal(evidence.sources[1].title, 'ZEISS Vision Care');
});

test('assistant: يضمّن ملخص المحادثات السابقة في مدخل النموذج', () => {
  const withMemory = buildInteractionInput(
    [
      { role: 'user', text: 'سعر الشمبر التيتانيوم' },
      { role: 'assistant', text: 'سعره 800 ج.م' },
      { role: 'user', text: 'ضيفه لعلي' },
    ],
    '- المستخدم: علي رقم تليفونه 01012345678',
  );
  assert.match(withMemory, /ملخص من محادثات سابقة:/);
  assert.match(withMemory, /علي رقم تليفونه 01012345678/);
  assert.match(withMemory, /سجل المحادثة السابق:/);
  assert.match(withMemory, /الطلب الحالي:\nضيفه لعلي/);
});

test('assistant: تحليل المخرجات المنظمة لرسائل واتساب والإجراءات', () => {
  const raw = JSON.stringify({
    reply: 'تم تجهيز ملخص طلب أحمد.',
    whatsappDrafts: [
      {
        customerName: 'أحمد علي',
        targetType: 'customer',
        recordId: 'cust_123',
        title: 'ملخص جاهزية النظارة',
        message: 'أهلاً أحمد، نظارتك جاهزة للاستلام.',
      },
      {
        customerName: '',
        targetType: 'customer',
        recordId: '',
        title: 'فارغة',
        message: '   ',
      },
    ],
    suggestedActions: [
      {
        type: 'advance_stage',
        autoExecute: true,
        label: 'تحديث لجاهز للاستلام',
        recordId: 'cust_123',
        targetPage: '',
        nextStage: 9,
      },
      {
        type: 'create_customer',
        autoExecute: true,
        label: 'إضافة العميل كريم سامي',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: {
          name: 'كريم سامي',
          phone: '01012345678',
          frame: 'تيتانيوم',
          framePrice: 800,
          lens: 'بلوكت',
          lensPrice: 400,
          paid: 500,
          rSph: '-1.50',
          rCyl: '-0.50',
          rAxis: '90',
          pickupDate: '2026-12-20',
        },
      },
      {
        type: 'create_repair',
        autoExecute: true,
        label: 'ناقص الاسم',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: { glassesType: 'معدن' },
      },
      {
        type: 'navigate',
        autoExecute: false,
        label: 'مسار غير مسموح',
        recordId: '',
        targetPage: 'bad_page',
        nextStage: 0,
      },
      {
        type: 'open_order',
        autoExecute: false,
        label: 'ناقص المعرف',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    ],
  });

  const parsed = parseStructuredAssistantOutput(`\`\`\`json\n${raw}\n\`\`\``);
  assert.equal(parsed.reply, 'تم تجهيز ملخص طلب أحمد.');
  assert.equal(parsed.whatsappDrafts.length, 1);
  assert.equal(parsed.whatsappDrafts[0].recordId, 'cust_123');
  assert.equal(parsed.suggestedActions.length, 2);
  assert.equal(parsed.suggestedActions[0].nextStage, 4);
  // Mandatory confirmation gate: even if the model returned autoExecute: true, mutations must require confirmation
  assert.equal(parsed.suggestedActions[0].requiresConfirmation, true);
  assert.equal(parsed.suggestedActions[0].autoExecute, false);
  assert.equal(parsed.suggestedActions[1].type, 'create_customer');
  assert.equal(parsed.suggestedActions[1].requiresConfirmation, true);
  assert.equal(parsed.suggestedActions[1].autoExecute, false);
  assert.equal(parsed.suggestedActions[1].payload?.name, 'كريم سامي');
  assert.equal(parsed.suggestedActions[1].payload?.total, 1200);
  assert.deepEqual(parsed.suggestedActions[1].payload?.r, ['-1.50', '-0.50', '90']);
  assert.equal(parsed.suggestedActions[1].payload?.pickupDate, '2026-12-20');

  const navAndWaRaw = JSON.stringify({
    reply: 'تم فتح الصفحة وواتساب العميل.',
    whatsappDrafts: [],
    suggestedActions: [
      {
        type: 'navigate',
        autoExecute: false,
        label: 'مسار غير مفعل',
        recordId: '',
        targetPage: 'web-orders',
        nextStage: 0,
      },
      {
        type: 'navigate',
        autoExecute: true,
        label: 'فتح صفحة واتساب الزباين',
        recordId: '',
        targetPage: 'orders',
        nextStage: 0,
      },
      {
        type: 'navigate',
        autoExecute: true,
        label: 'فتح مخزن العدسات',
        recordId: '',
        targetPage: 'lens-inventory',
        nextStage: 0,
      },
      {
        type: 'open_whatsapp',
        autoExecute: true,
        label: 'فتح واتساب أحمد علي',
        recordId: 'cust_123',
        targetPage: '',
        nextStage: 0,
      },
      {
        type: 'open_whatsapp',
        autoExecute: true,
        label: 'بدون معرف أو اسم',
        recordId: '',
        targetPage: '',
        nextStage: 0,
      },
    ],
  });
  const parsedNavAndWa = parseStructuredAssistantOutput(navAndWaRaw);
  assert.equal(parsedNavAndWa.suggestedActions.length, 3);
  assert.equal(parsedNavAndWa.suggestedActions[0].type, 'navigate');
  assert.equal(parsedNavAndWa.suggestedActions[0].targetPage, 'orders');
  assert.equal(parsedNavAndWa.suggestedActions[0].autoExecute, true);
  assert.equal(parsedNavAndWa.suggestedActions[1].type, 'navigate');
  assert.equal(parsedNavAndWa.suggestedActions[1].targetPage, 'lens-inventory');
  assert.equal(parsedNavAndWa.suggestedActions[2].type, 'open_whatsapp');
  assert.equal(parsedNavAndWa.suggestedActions[2].recordId, 'cust_123');
  assert.equal(parsedNavAndWa.suggestedActions[2].autoExecute, true);

  const plain = parseStructuredAssistantOutput('رد نصي مباشر بدون JSON');
  assert.equal(plain.reply, 'رد نصي مباشر بدون JSON');
  assert.deepEqual(plain.whatsappDrafts, []);
  assert.deepEqual(plain.suggestedActions, []);

  const wrappedJson = parseStructuredAssistantOutput(
    'تفضل الملخص:\n{"reply":"أهلاً بك في Mido Optics!","whatsappDrafts":[],"suggestedActions":[]}\nبالتوفيق.',
  );
  assert.equal(wrappedJson.reply, 'أهلاً بك في Mido Optics!');
  assert.deepEqual(wrappedJson.suggestedActions, []);
});

test('assistant: بدون مفتاح يرجّع 503 برسالة واضحة', async () => {
  const saved = {
    a: process.env.GEMINI_API_KEY,
    b: process.env.GOOGLE_API_KEY,
    c: process.env.API_KEY,
    d: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    e: process.env.NVIDIA_API_KEY,
    f: process.env.NVAPI_KEY,
    g: process.env.BAZAARLINK_API_KEY,
    h: process.env.GROQ_API_KEY,
  };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.NVIDIA_API_KEY;
  delete process.env.NVAPI_KEY;
  delete process.env.BAZAARLINK_API_KEY;
  delete process.env.GROQ_API_KEY;
  const r = await runAssistant({ messages: [{ role: 'user', text: 'hi' }] }, 't1');
  assert.equal(r.status, 503);
  assert.match(r.json.error ?? '', /المساعد الذكي/);
  if (saved.a) process.env.GEMINI_API_KEY = saved.a;
  if (saved.b) process.env.GOOGLE_API_KEY = saved.b;
  if (saved.c) process.env.API_KEY = saved.c;
  if (saved.d) process.env.GOOGLE_GENERATIVE_AI_API_KEY = saved.d;
  if (saved.e) process.env.NVIDIA_API_KEY = saved.e;
  if (saved.f) process.env.NVAPI_KEY = saved.f;
  if (saved.g) process.env.BAZAARLINK_API_KEY = saved.g;
  if (saved.h) process.env.GROQ_API_KEY = saved.h;
});

test('assistant: رسائل غير صالحة ترجع 400', async () => {
  process.env.GEMINI_API_KEY = 'test-key';
  for (const body of [
    null,
    {},
    { messages: [] },
    { messages: [{ role: 'assistant', text: 'x' }] },
    { messages: [{ role: 'user', text: 5 }] },
  ]) {
    const r = await runAssistant(body, 't2');
    assert.equal(r.status, 400);
  }
  delete process.env.GEMINI_API_KEY;
});

test('assistant: حد المعدل بعد 20 رسالة في الدقيقة', async () => {
  process.env.GEMINI_API_KEY = 'test-key';
  let last = 0;
  for (let i = 0; i < 21; i++) {
    const r = await runAssistant({ messages: [{ role: 'user', text: 'hi' }] }, 'rate-user');
    last = r.status;
    if (i < 20) assert.notEqual(r.status, 429);
  }
  assert.equal(last, 429);
  delete process.env.GEMINI_API_KEY;
});

test('assistant: التحقق من مدخلات تحويل الصوت والنطق الصوتي', async () => {
  const saved = {
    a: process.env.GEMINI_API_KEY,
    b: process.env.GOOGLE_API_KEY,
    c: process.env.API_KEY,
    d: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    e: process.env.GROQ_API_KEY,
  };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.GROQ_API_KEY;

  const missingKeyAudio = await transcribeAssistantAudio({ audioBase64: 'AAAA' }, 'voice-1');
  assert.equal(missingKeyAudio.status, 503);

  const missingKeyTts = await synthesizeAssistantSpeech({ text: 'Hello' }, 'tts-1');
  assert.equal(missingKeyTts.status, 503);

  process.env.GEMINI_API_KEY = 'test-key';
  const badAudio = await transcribeAssistantAudio({ audioBase64: '' }, 'voice-2');
  assert.equal(badAudio.status, 400);

  const badTts = await synthesizeAssistantSpeech({ text: '   ' }, 'tts-2');
  assert.equal(badTts.status, 400);

  delete process.env.GEMINI_API_KEY;
  if (saved.a) process.env.GEMINI_API_KEY = saved.a;
  if (saved.b) process.env.GOOGLE_API_KEY = saved.b;
  if (saved.c) process.env.API_KEY = saved.c;
  if (saved.d) process.env.GOOGLE_GENERATIVE_AI_API_KEY = saved.d;
  if (saved.e) process.env.GROQ_API_KEY = saved.e;
});

test('assistant: يفرض بوابة التأكيد على تعديل الهاتف وإضافة منتج للمخزون', () => {
  assert.equal(MUTATION_ACTION_TYPES.has('update_customer_phone'), true);
  assert.equal(MUTATION_ACTION_TYPES.has('create_inventory_product'), true);
  assert.equal(MUTATION_ACTION_TYPES.has('deliver_customer'), true);
  assert.equal(MUTATION_ACTION_TYPES.has('search_customers'), false);
  assert.equal(MUTATION_ACTION_TYPES.has('navigate'), false);

  const raw = JSON.stringify({
    reply: 'يرجى تأكيد التعديل والمخزون.',
    whatsappDrafts: [],
    suggestedActions: [
      {
        type: 'update_customer_phone',
        autoExecute: true,
        label: 'تعديل هاتف أحمد',
        recordId: 'cust_5',
        targetPage: '',
        nextStage: 0,
        payload: { name: 'أحمد', phone: '01099887766' },
      },
      {
        type: 'create_inventory_product',
        autoExecute: true,
        label: 'إضافة Ray-Ban Aviator للمخزون',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: {
          name: 'Aviator',
          brand: 'Ray-Ban',
          colorName: 'ذهبي',
          qty: 6,
          total: 2400,
        },
      },
    ],
  });

  const parsed = parseStructuredAssistantOutput(raw);
  assert.equal(parsed.suggestedActions.length, 2);
  for (const act of parsed.suggestedActions) {
    assert.equal(act.requiresConfirmation, true);
    assert.equal(act.autoExecute, false);
  }
  assert.equal(parsed.suggestedActions[0].payload?.phone, '01099887766');
  assert.equal(parsed.suggestedActions[1].payload?.brand, 'Ray-Ban');
  assert.equal(parsed.suggestedActions[1].payload?.qty, 6);
});

test('aiProviders: يحظر روابط الشبكة الداخلية وSSRF ويسمح بالروابط العامة الآمنة', () => {
  assert.equal(isUnsafePublicUrlHostname('localhost'), true);
  assert.equal(isUnsafePublicUrlHostname('127.0.0.1'), true);
  assert.equal(isUnsafePublicUrlHostname('169.254.169.254'), true);
  assert.equal(isUnsafePublicUrlHostname('10.0.0.5'), true);
  assert.equal(isUnsafePublicUrlHostname('192.168.1.10'), true);
  assert.equal(isUnsafePublicUrlHostname('example.com'), false);

  assert.equal(validateExternalHttpUrl('http://localhost:3000/secret'), null);
  assert.equal(validateExternalHttpUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(validateExternalHttpUrl('javascript:alert(1)'), null);
  const safe = validateExternalHttpUrl('https://www.essilor.com/en/products/');
  assert.ok(safe);
  assert.equal(safe?.domain, 'essilor.com');
});

test('assistant: يتعافى من خطأ 400 (Schema/Config) بالتدرج النظيف دون العودة لإرسال schema المعقدة', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const fakeAiClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        calls.push(params);
        if (params.response_format) {
          const err = new Error('Nested schema is too complex') as Error & { statusCode?: number };
          err.statusCode = 400;
          throw err;
        }
        if (params.generation_config || params.store === false) {
          const err = new Error('Unsupported config field') as Error & { statusCode?: number };
          err.statusCode = 400;
          throw err;
        }
        return {
          status: 'completed',
          output_text: JSON.stringify({
            reply: 'أهلاً بك يا فندم، كله تمام!',
            whatsappDrafts: [],
            suggestedActions: [],
          }),
        };
      },
    },
  };

  const result = await runAssistant(
    {
      messages: [{ role: 'user', text: 'ازيك' }],
      allowWebSearch: false,
    },
    'fallback-schema-user',
    { aiClient: fakeAiClient },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.equal(result.json.reply, 'أهلاً بك يا فندم، كله تمام!');
  assert.equal(calls.length, 3);
  assert.ok(calls[0].response_format);
  assert.equal(calls[1].response_format, undefined);
  assert.ok(calls[1].generation_config);
  assert.equal(calls[2].response_format, undefined);
  assert.equal(calls[2].generation_config, undefined);
  assert.equal(calls[2].store, undefined);
});

test('assistant: يتعافى من رفض أداة google_search إلى الرد النصي بدون 400', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const fakeAiClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        calls.push(params);
        if (Array.isArray(params.tools) && params.tools.length > 0) {
          const err = new Error('google_search tool rejected') as Error & { statusCode?: number };
          err.statusCode = 400;
          throw err;
        }
        return {
          status: 'completed',
          output_text: JSON.stringify({
            reply: 'سوق البصريات في مصر يشهد إقبالاً على عدسات البلوكت والفوتوكروميك.',
            whatsappDrafts: [],
            suggestedActions: [],
          }),
        };
      },
    },
  };

  const result = await runAssistant(
    {
      messages: [{ role: 'user', text: 'حليلي سوق مصر' }],
      allowWebSearch: true,
    },
    'fallback-search-user',
    { aiClient: fakeAiClient },
  );

  assert.equal(result.status, 200);
  assert.equal(result.json.ok, true);
  assert.match(result.json.reply ?? '', /سوق البصريات في مصر/);
  assert.equal(calls.length, 2);
  assert.ok(Array.isArray(calls[0].tools));
  assert.equal(calls[1].tools, undefined);
});

test('assistant: ينظف الـ surrogate المنفصل ويمرر statusCode 403 فوراً بدون التباس', async () => {
  let capturedInput = '';
  const fakeSanitizeClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        capturedInput = String(params.input || '') + String(params.system_instruction || '');
        return {
          status: 'completed',
          output_text: '{"reply":"تم تنظيف النص بنجاح.","whatsappDrafts":[],"suggestedActions":[]}',
        };
      },
    },
  };

  const brokenText = `عميل \uD83D من الملاحظات`;
  const okRes = await runAssistant(
    {
      messages: [{ role: 'user', text: 'ازيك' }],
      context: brokenText,
      memory: `ذاكرة \uDC00 سابقة`,
      allowWebSearch: false,
    },
    'sanitize-user',
    { aiClient: fakeSanitizeClient },
  );
  assert.equal(okRes.status, 200);
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(capturedInput), false);

  let authCalls = 0;
  const fakeAuthClient = {
    interactions: {
      create: async () => {
        authCalls++;
        const err = new Error('Access denied') as Error & { statusCode?: number };
        err.statusCode = 403;
        throw err;
      },
    },
  };

  const forbiddenRes = await runAssistant(
    {
      messages: [{ role: 'user', text: 'ازيك' }],
      allowWebSearch: false,
    },
    'forbidden-user',
    { aiClient: fakeAuthClient },
  );
  assert.equal(forbiddenRes.status, 403);
  assert.equal(authCalls, 1);
});

test('assistant: يوجّه استفسارات المحل الداخلية للنموذج السريع دون تشغيل بحث الويب', () => {
  assert.equal(shouldPreferSearchModel('العميل أحمد عليه كام؟'), false);
  assert.equal(shouldPreferSearchModel('فواتير النهاردة كام؟'), false);
  assert.equal(shouldPreferSearchModel('ابحث عن العميل أحمد'), false);
  assert.equal(shouldPreferSearchModel('اعرض العدسات المتوفرة سالب -1.25'), false);

  assert.equal(
    shouldUseFastLiteModel('العميل أحمد عليه كام؟', { shouldSearch: false, attachmentsCount: 0 }),
    true,
  );
  assert.equal(
    shouldUseFastLiteModel('حليلي سوق مصر', { shouldSearch: true, attachmentsCount: 0 }),
    false,
  );
  assert.equal(
    shouldUseFastLiteModel('تحليل استراتيجي لمبيعات الربع القادم', {
      shouldSearch: false,
      attachmentsCount: 0,
    }),
    false,
  );
  assert.equal(
    shouldUseFastLiteModel('اقرأ الروشتة', { shouldSearch: false, attachmentsCount: 1 }),
    false,
  );
});

test('assistant: يستخرج حقل reply تدريجياً من تدفق JSON وأحداث البث اللحظي', async () => {
  const extractor = new IncrementalReplyStreamExtractor();
  const chunks = [
    '{"reply":"أهل',
    'اً \\u0628ك\\nسعر ',
    'العدسة \\"بلوكت\\" 400 ج.م"',
    ',"whatsappDrafts":[],"suggestedActions":[]}',
  ];
  const emitted = chunks.map((c) => extractor.push(c)).join('');
  assert.equal(emitted, 'أهلاً بك\nسعر العدسة "بلوكت" 400 ج.م');

  const plainExtractor = new IncrementalReplyStreamExtractor();
  assert.equal(plainExtractor.push('مرحباً '), 'مرحباً ');
  assert.equal(plainExtractor.push('بك'), 'بك');

  const capturedCalls: Array<Record<string, unknown>> = [];
  const fakeStreamClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        capturedCalls.push(params);
        async function* gen() {
          yield { event_type: 'step.delta', delta: { type: 'text', text: '{"reply":"أهلاً ' } };
          yield { event_type: 'step.delta', delta: { type: 'text', text: 'يا فندم"' } };
          yield {
            event_type: 'step.delta',
            delta: { type: 'text', text: ',"whatsappDrafts":[],"suggestedActions":[]}' },
          };
          yield {
            event_type: 'interaction.completed',
            interaction: { status: 'completed' },
          };
        }
        return gen() as unknown as Promise<{ status?: string; output_text?: string | null }>;
      },
    },
  };

  const events: AssistantStreamEvent[] = [];
  const res = await runAssistantStream(
    {
      messages: [{ role: 'user', text: 'أحمد حسن عليه كام؟' }],
      allowWebSearch: false,
    },
    'stream-fast-user',
    (ev) => events.push(ev),
    { aiClient: fakeStreamClient },
  );

  assert.equal(res.status, 200);
  assert.equal(capturedCalls[0]?.model, 'gemini-3.5-flash-lite');
  assert.equal(capturedCalls[0]?.stream, true);
  assert.deepEqual(capturedCalls[0]?.generation_config, { thinking_level: 'minimal' });
  const deltaText = events
    .filter((e): e is Extract<AssistantStreamEvent, { type: 'delta' }> => e.type === 'delta')
    .map((e) => e.text)
    .join('');
  assert.equal(deltaText, 'أهلاً يا فندم');
  const doneEvt = events.find((e) => e.type === 'done');
  assert.ok(doneEvt && doneEvt.type === 'done');
  assert.equal(doneEvt.payload.reply, 'أهلاً يا فندم');
});

test('assistant: يدعم مزود BazaarLink AI البديل مع إخفاء المفتاح في السجلات', async () => {
  const saved = {
    gemini: process.env.GEMINI_API_KEY,
    google: process.env.GOOGLE_API_KEY,
    api: process.env.API_KEY,
    gen: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    blKey: process.env.BAZAARLINK_API_KEY,
    blModel: process.env.BAZAARLINK_MODEL,
  };
  const originalFetch = globalThis.fetch;

  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.BAZAARLINK_MODEL;

    process.env.BAZAARLINK_API_KEY = 'sk-bl-testplaceholderkey123456';
    assert.equal(resolveBazaarlinkApiKey(), 'sk-bl-testplaceholderkey123456');
    assert.equal(resolveBazaarlinkModel(), DEFAULT_BAZAARLINK_MODEL);
    assert.equal(DEFAULT_BAZAARLINK_MODEL, 'qwen/qwen3.7-flash:free');

    const status = getAiServicesStatus('bl-status-test');
    const blCard = status.providers.find((p) => p.id === 'bazaarlink');
    assert.ok(blCard);
    assert.equal(blCard.configured, true);
    assert.equal(blCard.status, 'ready');
    assert.equal(blCard.activeModel, 'qwen/qwen3.7-flash:free');

    recordAiEvent('error', 'core', 'Token leaked: sk-bl-secretvalue987654321 AQ.TestSyntheticKeyValue1234567890');
    const logs = getAiEventLogs(5);
    assert.equal(logs[0]?.message.includes('sk-bl-secretvalue987654321'), false);
    assert.equal(logs[0]?.message.includes('AQ.TestSyntheticKeyValue1234567890'), false);
    assert.match(logs[0]?.message ?? '', /\[redacted-key\]/);

    let capturedUrl = '';
    let capturedAuth = '';
    let capturedModel = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedAuth = headers.Authorization || '';
      const parsedBody = JSON.parse(String(init?.body || '{}')) as { model?: string };
      capturedModel = parsedBody.model || '';
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  reply: 'أهلاً بك من محرك BazaarLink!',
                  whatsappDrafts: [],
                  suggestedActions: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const res = await runAssistant(
      {
        messages: [{ role: 'user', text: 'ازيك' }],
        allowWebSearch: false,
      },
      'bl-fallback-user',
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.modelUsed, 'bazaarlink:qwen/qwen3.7-flash:free');
    assert.equal(res.json.reply, 'أهلاً بك من محرك BazaarLink!');
    assert.equal(capturedUrl, 'https://api.bazaarlink.ai/v1/chat/completions');
    assert.equal(capturedAuth, 'Bearer sk-bl-testplaceholderkey123456');
    assert.equal(capturedModel, 'qwen/qwen3.7-flash:free');
  } finally {
    globalThis.fetch = originalFetch;
    if (saved.gemini !== undefined) process.env.GEMINI_API_KEY = saved.gemini;
    else delete process.env.GEMINI_API_KEY;
    if (saved.google !== undefined) process.env.GOOGLE_API_KEY = saved.google;
    else delete process.env.GOOGLE_API_KEY;
    if (saved.api !== undefined) process.env.API_KEY = saved.api;
    else delete process.env.API_KEY;
    if (saved.gen !== undefined) process.env.GOOGLE_GENERATIVE_AI_API_KEY = saved.gen;
    else delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (saved.blKey !== undefined) process.env.BAZAARLINK_API_KEY = saved.blKey;
    else delete process.env.BAZAARLINK_API_KEY;
    if (saved.blModel !== undefined) process.env.BAZAARLINK_MODEL = saved.blModel;
    else delete process.env.BAZAARLINK_MODEL;
  }
});

test('assistant: shouldPreFetchTavily يتجنب تأخير البحث الخارجي في تحليلات المحل الداخلية', () => {
  assert.equal(shouldPreFetchTavily('حليلي المبيعات'), false);
  assert.equal(shouldPreFetchTavily('analyze monthly sales and suggest offers'), false);
  assert.equal(shouldPreFetchTavily('حليلي سوق مصر للنظارات'), true);
  assert.equal(shouldPreFetchTavily('search blue cut lens prices in Egypt'), true);
});

test('assistant: speedMode يوسّع المسار السريع في الوضع السريع ويسمح بالتفكير الأعمق في الوضع المتوازن', () => {
  const longRoutinePrompt = 'احسب لي صافي الإيراد والخصم للعميل أحمد حسن على الشمبر الجديد والعدسات '.repeat(4);
  assert.ok(longRoutinePrompt.length > 240 && longRoutinePrompt.length < 650);
  assert.equal(
    shouldUseFastLiteModel(longRoutinePrompt, {
      shouldSearch: false,
      attachmentsCount: 0,
      speedMode: 'fast',
    }),
    true,
  );
  assert.equal(
    shouldUseFastLiteModel(longRoutinePrompt, {
      shouldSearch: false,
      attachmentsCount: 0,
      speedMode: 'balanced',
    }),
    false,
  );
});

test('assistant: synthesizeAssistantSpeechStream يبث مقاطع الصوت PCM16 ثم يختم بـ done بدون معلمات زائدة', async () => {
  const events: TtsStreamEvent[] = [];
  let capturedParams: Record<string, unknown> | null = null;
  const fakeAudioClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        capturedParams = params;
        assert.equal(params.stream, true);
        assert.equal(typeof params.input, 'string');
        assert.deepEqual(
          (params.generation_config as { speech_config?: unknown } | undefined)?.speech_config,
          [{ voice: 'Aoede' }],
        );
        async function* gen() {
          yield {
            event_type: 'step.delta',
            delta: { type: 'audio', data: 'AAAA', mime_type: 'audio/l16;rate=24000' },
          };
          yield {
            event_type: 'step.delta',
            delta: { type: 'audio', data: 'BBBB', mime_type: 'audio/l16;rate=24000' },
          };
          yield { event_type: 'interaction.completed', interaction: { status: 'completed' } };
        }
        return gen();
      },
    },
  };

  const res = await synthesizeAssistantSpeechStream(
    { text: 'أهلاً بك يا ميدو، الطلب جاهز للتسليم.', voiceName: 'Aoede' },
    'tts-stream-test-user',
    (evt) => events.push(evt),
    { audioAiClient: fakeAudioClient },
  );

  assert.equal(res.status, 200);
  assert.equal(res.ok, true);
  assert.ok(capturedParams);
  assert.equal(events.length, 3);
  assert.deepEqual(events[0], { type: 'audio', data: 'AAAA', mimeType: 'audio/l16;rate=24000' });
  assert.deepEqual(events[1], { type: 'audio', data: 'BBBB', mimeType: 'audio/l16;rate=24000' });
  assert.deepEqual(events[2], { type: 'done' });

  const badEvents: TtsStreamEvent[] = [];
  const badRes = await synthesizeAssistantSpeechStream(
    { text: '   ' },
    'tts-stream-test-user-empty',
    (evt) => badEvents.push(evt),
    { audioAiClient: fakeAudioClient },
  );
  assert.equal(badRes.status, 400);
  assert.equal(badRes.ok, false);
  assert.equal(badEvents[0]?.type, 'error');
});

test('assistant: يمرّر توجيه الإيجاز في speedMode fast لتقليل زمن التوليد والنطق', async () => {
  let capturedSystem = '';
  const fakeFastClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        capturedSystem = String(params.system_instruction || '');
        return {
          status: 'completed',
          output_text: '{"reply":"متبقي 800 ج.م.","whatsappDrafts":[],"suggestedActions":[]}',
        };
      },
    },
  };

  const res = await runAssistant(
    {
      messages: [{ role: 'user', text: 'باقي على أحمد كام؟' }],
      speedMode: 'fast',
      allowWebSearch: false,
    },
    'speed-hint-test-user',
    { aiClient: fakeFastClient },
  );

  assert.equal(res.status, 200);
  assert.match(capturedSystem, /Speed mode:/);
});

test('assistant: يدعم Groq AI للمحادثة السريعة وتفريغ الصوت Whisper مع إخفاء gsk_ في السجلات', async () => {
  const saved = {
    gemini: process.env.GEMINI_API_KEY,
    google: process.env.GOOGLE_API_KEY,
    api: process.env.API_KEY,
    gen: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    groqKey: process.env.GROQ_API_KEY,
    groqModel: process.env.GROQ_MODEL,
    groqSttModel: process.env.GROQ_STT_MODEL,
  };
  const originalFetch = globalThis.fetch;

  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GROQ_MODEL;
    delete process.env.GROQ_STT_MODEL;

    process.env.GROQ_API_KEY = 'gsk_testplaceholderkey987654321';
    assert.equal(resolveGroqApiKey(), 'gsk_testplaceholderkey987654321');
    assert.equal(resolveGroqModel(), DEFAULT_GROQ_MODEL);
    assert.equal(resolveGroqSttModel(), DEFAULT_GROQ_STT_MODEL);
    assert.equal(DEFAULT_GROQ_MODEL, 'llama-3.3-70b-versatile');
    assert.equal(DEFAULT_GROQ_STT_MODEL, 'whisper-large-v3-turbo');

    const status = getAiServicesStatus('groq-status-test');
    const groqCard = status.providers.find((p) => p.id === 'groq');
    assert.ok(groqCard);
    assert.equal(groqCard.configured, true);
    assert.equal(groqCard.status, 'ready');
    assert.equal(groqCard.activeModel, 'llama-3.3-70b-versatile');

    recordAiEvent('error', 'core', 'Groq failure with gsk_secretplaceholder1234567890abcd');
    const logs = getAiEventLogs(5);
    assert.equal(logs[0]?.message.includes('gsk_secretplaceholder1234567890abcd'), false);
    assert.match(logs[0]?.message ?? '', /\[redacted-key\]/);

    // 1. Test streaming SSE Groq chat
    let capturedChatUrl = '';
    let capturedChatAuth = '';
    let capturedChatModel = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedChatUrl = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedChatAuth = headers.Authorization || '';
      const parsedBody = JSON.parse(String(init?.body || '{}')) as { model?: string; stream?: boolean };
      capturedChatModel = parsedBody.model || '';
      assert.equal(parsedBody.stream, true);

      const encoder = new TextEncoder();
      const sseChunks = [
        'data: {"choices":[{"delta":{"content":"{\\"reply\\":\\"رد سريع "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"من Groq!\\",\\"whatsappDrafts\\":[],\\"suggestedActions\\":[]}"}}]}\n\n',
        'data: [DONE]\n\n',
      ];
      const stream = new ReadableStream({
        start(controller) {
          for (const c of sseChunks) controller.enqueue(encoder.encode(c));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }) as typeof fetch;

    const streamEvents: AssistantStreamEvent[] = [];
    const chatRes = await runAssistantStream(
      {
        messages: [{ role: 'user', text: 'ازيك' }],
        speedMode: 'fast',
        allowWebSearch: false,
      },
      'groq-stream-user',
      (ev) => streamEvents.push(ev),
    );
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.json.ok, true);
    assert.equal(chatRes.json.modelUsed, 'groq:llama-3.3-70b-versatile');
    assert.equal(chatRes.json.reply, 'رد سريع من Groq!');
    assert.equal(capturedChatUrl, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(capturedChatAuth, 'Bearer gsk_testplaceholderkey987654321');
    assert.equal(capturedChatModel, 'llama-3.3-70b-versatile');
    const streamedDelta = streamEvents
      .filter((e): e is Extract<AssistantStreamEvent, { type: 'delta' }> => e.type === 'delta')
      .map((e) => e.text)
      .join('');
    assert.equal(streamedDelta, 'رد سريع من Groq!');

    // 2. Test Groq Whisper audio transcription
    let capturedSttUrl = '';
    let capturedSttAuth = '';
    let capturedFormModel = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedSttUrl = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedSttAuth = headers.Authorization || '';
      const form = init?.body as FormData;
      assert.ok(form instanceof FormData);
      capturedFormModel = String(form.get('model') || '');
      assert.ok(form.get('file'));
      return new Response(
        JSON.stringify({ text: 'عميل أحمد عاوز عدسات بلوكت -1.50' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const sttRes = await transcribeAssistantAudio(
      { audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEA', mimeType: 'audio/webm' },
      'groq-stt-user',
    );
    assert.equal(sttRes.status, 200);
    assert.equal(sttRes.json.ok, true);
    assert.equal(sttRes.json.transcript, 'عميل أحمد عاوز عدسات بلوكت -1.50');
    assert.equal(capturedSttUrl, 'https://api.groq.com/openai/v1/audio/transcriptions');
    assert.equal(capturedSttAuth, 'Bearer gsk_testplaceholderkey987654321');
    assert.equal(capturedFormModel, 'whisper-large-v3-turbo');
  } finally {
    globalThis.fetch = originalFetch;
    if (saved.gemini !== undefined) process.env.GEMINI_API_KEY = saved.gemini;
    else delete process.env.GEMINI_API_KEY;
    if (saved.google !== undefined) process.env.GOOGLE_API_KEY = saved.google;
    else delete process.env.GOOGLE_API_KEY;
    if (saved.api !== undefined) process.env.API_KEY = saved.api;
    else delete process.env.API_KEY;
    if (saved.gen !== undefined) process.env.GOOGLE_GENERATIVE_AI_API_KEY = saved.gen;
    else delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (saved.groqKey !== undefined) process.env.GROQ_API_KEY = saved.groqKey;
    else delete process.env.GROQ_API_KEY;
    if (saved.groqModel !== undefined) process.env.GROQ_MODEL = saved.groqModel;
    else delete process.env.GROQ_MODEL;
    if (saved.groqSttModel !== undefined) process.env.GROQ_STT_MODEL = saved.groqSttModel;
    else delete process.env.GROQ_STT_MODEL;
  }
});

test('assistant: يوقف المخطط الصارم في الوضع السريع للدردشة ويفعّله لأوامر الكتابة والتعديل', async () => {
  assert.equal(shouldUseStrictResponseSchema('ازيك', 'fast'), false);
  assert.equal(shouldUseStrictResponseSchema('مبيعات الشهر كام', 'fast'), false);
  assert.equal(shouldUseStrictResponseSchema('ضيف عميل أحمد حسن', 'fast'), true);
  assert.equal(shouldUseStrictResponseSchema('عدل تليفون سارة', 'fast'), true);
  assert.equal(shouldUseStrictResponseSchema('add repair for Karim', 'fast'), true);
  assert.equal(shouldUseStrictResponseSchema('ازيك', 'balanced'), true);

  const capturedPayloads: Array<Record<string, unknown>> = [];
  const fakeClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        capturedPayloads.push(params);
        return {
          status: 'completed',
          output_text: '{"reply":"كله تمام!","whatsappDrafts":[],"suggestedActions":[]}',
        };
      },
    },
  };

  // Fast non-mutation chat -> response_format without heavy schema
  await runAssistant(
    {
      messages: [{ role: 'user', text: 'ازيك' }],
      speedMode: 'fast',
      allowWebSearch: false,
    },
    'schema-gate-fast-chat',
    { aiClient: fakeClient },
  );
  const fastFmt = capturedPayloads[0]?.response_format as Record<string, unknown> | undefined;
  assert.ok(fastFmt);
  assert.equal(fastFmt.mime_type, 'application/json');
  assert.equal(fastFmt.schema, undefined);

  // Fast mutation command -> strict schema included
  await runAssistant(
    {
      messages: [{ role: 'user', text: 'ضيف عميل جديد كريم سامي' }],
      speedMode: 'fast',
      allowWebSearch: false,
    },
    'schema-gate-fast-write',
    { aiClient: fakeClient },
  );
  const writeFmt = capturedPayloads[1]?.response_format as Record<string, unknown> | undefined;
  assert.ok(writeFmt?.schema);

  // Internal shop analysis ('حليلي المبيعات') -> skips google_search tool; external market ('حليلي سوق مصر') -> uses google_search
  await runAssistant(
    {
      messages: [{ role: 'user', text: 'حليلي المبيعات' }],
      speedMode: 'fast',
      allowWebSearch: true,
    },
    'internal-analysis-no-search',
    { aiClient: fakeClient },
  );
  assert.equal(capturedPayloads[2]?.tools, undefined);

  await runAssistant(
    {
      messages: [{ role: 'user', text: 'حليلي سوق مصر' }],
      speedMode: 'fast',
      allowWebSearch: true,
    },
    'external-market-search',
    { aiClient: fakeClient },
  );
  assert.deepEqual(capturedPayloads[3]?.tools, [{ type: 'google_search' }]);
});

test('assistant: لا يعيد المحاولة تلقائياً على أخطاء timeout ويحفظ زمن الفشل السريع', async () => {
  let callCount = 0;
  const fakeTimeoutClient = {
    interactions: {
      create: async () => {
        callCount += 1;
        const err = new Error('Request timed out (ETIMEDOUT)') as Error & { statusCode?: number };
        err.statusCode = 504;
        throw err;
      },
    },
  };

  const res = await runAssistant(
    {
      messages: [{ role: 'user', text: 'ازيك' }],
      model: 'gemini-3.5-flash-lite',
      strictModel: true,
      allowWebSearch: false,
    },
    'timeout-no-retry-user',
    { aiClient: fakeTimeoutClient },
  );
  assert.equal(res.status, 504);
  // strictModel + secondary fallback means at most 2 model calls (1 primary + 1 secondary), no extra sleep+retry loop on the last model
  assert.equal(callCount, 2);
});

test('assistant: يبث أحداث delta عبر BazaarLink AI عند تفعيل البث', async () => {
  const saved = {
    gemini: process.env.GEMINI_API_KEY,
    google: process.env.GOOGLE_API_KEY,
    api: process.env.API_KEY,
    gen: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    groqKey: process.env.GROQ_API_KEY,
    blKey: process.env.BAZAARLINK_API_KEY,
  };
  const originalFetch = globalThis.fetch;

  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GROQ_API_KEY;
    process.env.BAZAARLINK_API_KEY = 'sk-bl-streamtestkey123456';

    globalThis.fetch = (async () => {
      const encoder = new TextEncoder();
      const chunks = [
        'data: {"choices":[{"delta":{"content":"{\\"reply\\":\\"بث مباشر "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"BazaarLink\\",\\"whatsappDrafts\\":[],\\"suggestedActions\\":[]}"}}]}\n\n',
        'data: [DONE]\n\n',
      ];
      const stream = new ReadableStream({
        start(controller) {
          for (const c of chunks) controller.enqueue(encoder.encode(c));
          controller.close();
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }) as typeof fetch;

    const events: AssistantStreamEvent[] = [];
    const res = await runAssistantStream(
      {
        messages: [{ role: 'user', text: 'ازيك' }],
        allowWebSearch: false,
      },
      'bl-stream-user',
      (ev) => events.push(ev),
    );
    assert.equal(res.status, 200);
    assert.equal(res.json.modelUsed?.startsWith('bazaarlink:'), true);
    const streamed = events
      .filter((e): e is Extract<AssistantStreamEvent, { type: 'delta' }> => e.type === 'delta')
      .map((e) => e.text)
      .join('');
    assert.equal(streamed, 'بث مباشر BazaarLink');
  } finally {
    globalThis.fetch = originalFetch;
    if (saved.gemini !== undefined) process.env.GEMINI_API_KEY = saved.gemini;
    else delete process.env.GEMINI_API_KEY;
    if (saved.google !== undefined) process.env.GOOGLE_API_KEY = saved.google;
    else delete process.env.GOOGLE_API_KEY;
    if (saved.api !== undefined) process.env.API_KEY = saved.api;
    else delete process.env.API_KEY;
    if (saved.gen !== undefined) process.env.GOOGLE_GENERATIVE_AI_API_KEY = saved.gen;
    else delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (saved.groqKey !== undefined) process.env.GROQ_API_KEY = saved.groqKey;
    else delete process.env.GROQ_API_KEY;
    if (saved.blKey !== undefined) process.env.BAZAARLINK_API_KEY = saved.blKey;
    else delete process.env.BAZAARLINK_API_KEY;
  }
});

test('assistant: resolveTaskThinkingLevel يختار عمق التفكير حسب المهمة والموديل', () => {
  assert.equal(resolveTaskThinkingLevel('gemini-3.5-flash-lite', 'حلل المبيعات'), 'minimal');
  assert.equal(resolveTaskThinkingLevel('gemini-4-hydrogen', 'افتح المخزون'), 'low');
  assert.equal(resolveTaskThinkingLevel('gemini-4-hydrogen', 'حلل سوق النظارات والمنافسين'), 'medium');
  assert.equal(
    resolveTaskThinkingLevel('gemini-4-hydrogen', 'اقرأ الروشتة', { attachmentsCount: 1 }),
    'medium',
  );
  assert.equal(
    resolveTaskThinkingLevel('gemini-4-hydrogen', 'أحمد حسن', { speedMode: 'balanced' }),
    'medium',
  );
});

test('assistant: canonicalizeHttpUrl يوحد الروابط ويزيل معاملات التتبع', () => {
  assert.equal(
    canonicalizeHttpUrl('https://EXAMPLE.com/glasses/?utm_source=fb&fbclid=123#top'),
    'https://example.com/glasses',
  );
  assert.equal(
    canonicalizeHttpUrl('https://example.com/glasses/'),
    'https://example.com/glasses',
  );
});

test('assistant: runAssistantStream يبث status عند التفكير والانتقال للنموذج البديل', async () => {
  const fakeAi = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        if (params.model === 'gemini-4-hydrogen') {
          const err = new Error('503 Service Unavailable') as Error & { statusCode?: number };
          err.statusCode = 503;
          throw err;
        }
        return {
          status: 'completed',
          output_text: JSON.stringify({
            reply: 'رد من النموذج البديل السريع.',
            whatsappDrafts: [],
            suggestedActions: [],
          }),
        };
      },
    },
  };

  const events: AssistantStreamEvent[] = [];
  const res = await runAssistantStream(
    {
      messages: [{ role: 'user', text: 'حلل أداء المحل الشهري' }],
      allowWebSearch: false,
      speedMode: 'balanced',
    },
    'status-failover-test-user',
    (ev) => events.push(ev),
    { aiClient: fakeAi },
  );

  assert.equal(res.status, 200);
  assert.equal(res.json.modelUsed, 'gemini-3.5-flash-lite');
  const statusEvents = events.filter(
    (e): e is Extract<AssistantStreamEvent, { type: 'status' }> => e.type === 'status',
  );
  assert.ok(statusEvents.some((e) => e.phase === 'thinking'));
  assert.ok(statusEvents.some((e) => e.phase === 'fallback' && e.detail === 'gemini-3.5-flash-lite'));
});

test('assistant: الصوت يبدأ بـ Gemini ويستخدم Gemini Flash السريع قبل أي بديل خارجي', async () => {
  const savedGroq = process.env.GROQ_API_KEY;
  const originalFetch = globalThis.fetch;
  let groqFetchCalled = false;
  const calledModels: string[] = [];

  try {
    process.env.GROQ_API_KEY = 'gsk_testshouldnotrunwhen_gemini_succeeds';
    globalThis.fetch = (async () => {
      groqFetchCalled = true;
      return new Response(JSON.stringify({ text: 'from-groq' }), { status: 200 });
    }) as typeof fetch;

    const fakeAudioAi = {
      interactions: {
        create: async (params: Record<string, unknown>) => {
          calledModels.push(String(params.model || ''));
          throw new Error('temporary transcribe failure');
        },
      },
    };
    const fakeStandardAi = {
      interactions: {
        create: async (params: Record<string, unknown>) => {
          calledModels.push(String(params.model || ''));
          assert.equal(params.model, 'gemini-3.5-flash-lite');
          assert.deepEqual(params.generation_config, { thinking_level: 'minimal' });
          return { output_text: 'احجز نظارة للعميل طارق' };
        },
      },
    };

    const res = await transcribeAssistantAudio(
      { audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEA', mimeType: 'audio/webm' },
      'gemini-voice-priority-user',
      { audioAiClient: fakeAudioAi, aiClient: fakeStandardAi },
    );

    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.transcript, 'احجز نظارة للعميل طارق');
    assert.deepEqual(calledModels, ['gemini-3.5-transcribe', 'gemini-3.5-flash-lite']);
    assert.equal(groqFetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (savedGroq !== undefined) process.env.GROQ_API_KEY = savedGroq;
    else delete process.env.GROQ_API_KEY;
  }
});

test('assistant: transcribeAssistantAudio يرفض نصوص الهندية/الديفاناجاري ويعيد المحاولة للعربية أو يرجع 422', async () => {
  const retryRes = await transcribeAssistantAudio(
    {
      audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEA',
      mimeType: 'audio/webm',
      language: 'ar',
    },
    'hindi-reject-retry',
    {
      audioAiClient: {
        interactions: {
          create: async () => ({ output_text: 'जय कामले' }),
        },
      },
      aiClient: {
        interactions: {
          create: async () => ({ output_text: 'طيب أكثر مبيعنا' }),
        },
      },
    },
  );
  assert.equal(retryRes.status, 200);
  assert.equal(retryRes.json.ok, true);
  assert.equal(retryRes.json.transcript, 'طيب أكثر مبيعنا');

  const allBadRes = await transcribeAssistantAudio(
    {
      audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEA',
      mimeType: 'audio/webm',
      language: 'ar',
    },
    'hindi-reject-all',
    {
      audioAiClient: {
        interactions: {
          create: async () => ({ output_text: 'जय कामले' }),
        },
      },
      aiClient: {
        interactions: {
          create: async () => ({ output_text: 'जय कामले' }),
        },
      },
    },
  );
  assert.equal(allBadRes.status, 422);
  assert.equal(allBadRes.json.ok, false);
  assert.match(allBadRes.json.error || '', /العربية أو الإنجليزية/);
});

test('assistant: synthesizeAssistantSpeechStream ينتقل تلقائياً إلى gemini-3.8-flash-tts عند تعثر lite-tts', async () => {
  const modelsTried: string[] = [];
  const events: TtsStreamEvent[] = [];
  const fakeAudioClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        const model = String(params.model || '');
        modelsTried.push(model);
        if (model === 'gemini-3.8-flash-lite-tts') {
          throw new Error('503 Service Unavailable');
        }
        async function* gen() {
          yield {
            event_type: 'step.delta',
            delta: { type: 'audio', data: 'CCCC', mime_type: 'audio/l16;rate=24000' },
          };
          yield { event_type: 'interaction.completed', interaction: { status: 'completed' } };
        }
        return gen();
      },
    },
  };

  const res = await synthesizeAssistantSpeechStream(
    { text: 'اختبار التحويل لنموذج فلاش الصوتي.', voiceName: 'Kore' },
    'tts-flash-fallback-user',
    (evt) => events.push(evt),
    { audioAiClient: fakeAudioClient },
  );

  assert.equal(res.status, 200);
  assert.equal(res.ok, true);
  assert.deepEqual(modelsTried, ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']);
  assert.deepEqual(events[0], { type: 'audio', data: 'CCCC', mimeType: 'audio/l16;rate=24000' });
  assert.deepEqual(events[1], { type: 'done' });
});

test('assistant: ينتقل تلقائياً إلى gemini-helium إذا أعاد النموذجان الأساسي والبديل خطأ 400', async () => {
  const modelsTried = new Set<string>();
  const fakeAiClient = {
    interactions: {
      create: async (params: Record<string, unknown>) => {
        const model = String(params.model || '');
        modelsTried.add(model);
        if (model !== 'gemini-helium') {
          const err = new Error('INVALID_ARGUMENT: model rejected') as Error & { statusCode?: number };
          err.statusCode = 400;
          throw err;
        }
        return {
          status: 'completed',
          output_text: JSON.stringify({
            reply: 'أهلاً بك يا فندم، كله جاهز للمساعدة!',
            whatsappDrafts: [],
            suggestedActions: [],
          }),
        };
      },
    },
  };

  const res = await runAssistant(
    {
      messages: [{ role: 'user', text: 'ازيك' }],
      allowWebSearch: false,
    },
    'helium-fallback-user',
    { aiClient: fakeAiClient },
  );

  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.modelUsed, 'gemini-helium');
  assert.equal(res.json.reply, 'أهلاً بك يا فندم، كله جاهز للمساعدة!');
  assert.ok(modelsTried.has('gemini-helium'));
});

test('assistant: يوضح سبب خطأ المنطقة الجغرافية (FAILED_PRECONDITION) بدلاً من رسالة صيغة الطلب العامة', async () => {
  const fakeAiClient = {
    interactions: {
      create: async () => {
        const err = new Error('FAILED_PRECONDITION: User location is not supported for the API use.') as Error & {
          statusCode?: number;
        };
        err.statusCode = 400;
        throw err;
      },
    },
  };

  const res = await runAssistant(
    {
      messages: [{ role: 'user', text: 'حليلي سوق مصر' }],
      allowWebSearch: false,
    },
    'region-error-user',
    { aiClient: fakeAiClient },
  );

  assert.equal(res.status, 400);
  assert.equal(res.json.ok, false);
  assert.match(String(res.json.error || ''), /منطقة الخادم/);
});

test('parseStructuredAssistantOutput: accepts full-app actions and forces confirmation gate on all mutations/deletions', () => {
  const raw = JSON.stringify({
    reply: 'تم تجهيز التعديلات للموافقة.',
    whatsappDrafts: [],
    suggestedActions: [
      {
        type: 'adjust_inventory_stock',
        autoExecute: true,
        label: 'خصم 2 من Ray-Ban',
        recordId: 'var_1',
        targetPage: '',
        nextStage: 0,
        payload: { name: 'Ray-Ban', delta: -2, branchName: 'الرئيسي', notes: 'جرد' },
      },
      {
        type: 'adjust_lens_stock',
        autoExecute: true,
        label: 'إضافة 5 عدسات -1.50',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: { sheetName: 'B.N.', sph: '-1.50', cyl: '-0.50', delta: 5 },
      },
      {
        type: 'delete_customer',
        autoExecute: true,
        label: 'حذف عميل تجريبي',
        recordId: 'cust_9',
        targetPage: '',
        nextStage: 0,
        payload: { name: 'أحمد' },
      },
      {
        type: 'update_settings',
        autoExecute: true,
        label: 'تحديث اسم المحل',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: { shopName: 'ميدو للبصريات', autoWhatsApp: true, uiLanguage: 'ar' },
      },
      {
        type: 'toggle_theme',
        autoExecute: true,
        label: 'الوضع الليلي',
        recordId: '',
        targetPage: '',
        nextStage: 0,
        payload: { theme: 'dark' },
      },
    ],
  });

  const parsed = parseStructuredAssistantOutput(raw);
  assert.equal(parsed.suggestedActions.length, 5);

  for (let i = 0; i < 4; i++) {
    assert.equal(parsed.suggestedActions[i].autoExecute, false);
    assert.equal(parsed.suggestedActions[i].requiresConfirmation, true);
  }
  assert.equal(parsed.suggestedActions[0].payload?.delta, -2);
  assert.equal(parsed.suggestedActions[1].payload?.sph, '-1.50');
  assert.equal(parsed.suggestedActions[1].payload?.delta, 5);
  assert.equal(parsed.suggestedActions[3].payload?.shopName, 'ميدو للبصريات');
  assert.equal(parsed.suggestedActions[3].payload?.autoWhatsApp, true);

  assert.equal(parsed.suggestedActions[4].type, 'toggle_theme');
  assert.equal(parsed.suggestedActions[4].autoExecute, true);
  assert.equal(parsed.suggestedActions[4].requiresConfirmation, false);
});

test('assistant: hasDisallowedTranscriptScript يسمح بالعربية والإنجليزية فقط ويرفض باقي الأبجديات', () => {
  assert.equal(hasDisallowedTranscriptScript('عايز عدسة Blue Cut مقاس -1.50'), false);
  assert.equal(hasDisallowedTranscriptScript('Check customer Ahmed SPH -2.00 CYL -0.75'), false);
  assert.equal(hasDisallowedTranscriptScript('Mido Optics 2026 — تمام'), false);

  // Disallowed scripts: Hindi/Devanagari, Urdu/Persian-exclusive Arabic-block letters, Cyrillic, Chinese, Korean
  assert.equal(hasDisallowedTranscriptScript('जय कामले'), true);
  assert.equal(hasDisallowedTranscriptScript('سلام چطورید'), true);
  assert.equal(hasDisallowedTranscriptScript('مجھے چشمہ چاہیے'), true);
  assert.equal(hasDisallowedTranscriptScript('Привет мир'), true);
  assert.equal(hasDisallowedTranscriptScript('你好世界'), true);
  assert.equal(hasDisallowedTranscriptScript('안녕하세요'), true);
});





