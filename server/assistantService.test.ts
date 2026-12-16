import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildInteractionInput,
  DEFAULT_GEMINI_MODEL,
  extractGroundingEvidence,
  parseStructuredAssistantOutput,
  runAssistant,
  shouldPreferSearchModel,
  synthesizeAssistantSpeech,
  transcribeAssistantAudio,
} from './assistantService.ts';

test('assistant: النموذج الافتراضي هو gemini-3.5-flash-lite', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
});

test('assistant: يميّز الأوامر السريعة والبحث بالعربي والإنجليزي', () => {
  assert.equal(shouldPreferSearchModel('افتح صفحة المخزون'), false);
  assert.equal(shouldPreferSearchModel('open inventory'), false);
  assert.equal(shouldPreferSearchModel('add customer Ahmed frame 1200'), false);
  assert.equal(shouldPreferSearchModel('search blue cut lens prices in Egypt'), true);
  assert.equal(shouldPreferSearchModel('analyze monthly sales and suggest offers'), true);
  assert.equal(shouldPreferSearchModel('حلل السوق وأداء المحل'), true);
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
  assert.equal(parsed.suggestedActions[0].autoExecute, true);
  assert.equal(parsed.suggestedActions[1].type, 'create_customer');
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
  assert.equal(parsedNavAndWa.suggestedActions.length, 2);
  assert.equal(parsedNavAndWa.suggestedActions[0].type, 'navigate');
  assert.equal(parsedNavAndWa.suggestedActions[0].targetPage, 'orders');
  assert.equal(parsedNavAndWa.suggestedActions[0].autoExecute, true);
  assert.equal(parsedNavAndWa.suggestedActions[1].type, 'open_whatsapp');
  assert.equal(parsedNavAndWa.suggestedActions[1].recordId, 'cust_123');
  assert.equal(parsedNavAndWa.suggestedActions[1].autoExecute, true);

  const plain = parseStructuredAssistantOutput('رد نصي مباشر بدون JSON');
  assert.equal(plain.reply, 'رد نصي مباشر بدون JSON');
  assert.deepEqual(plain.whatsappDrafts, []);
  assert.deepEqual(plain.suggestedActions, []);
});

test('assistant: بدون مفتاح يرجّع 503 برسالة واضحة', async () => {
  const saved = {
    a: process.env.GEMINI_API_KEY,
    b: process.env.GOOGLE_API_KEY,
    c: process.env.API_KEY,
    d: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const r = await runAssistant({ messages: [{ role: 'user', text: 'hi' }] }, 't1');
  assert.equal(r.status, 503);
  assert.match(r.json.error ?? '', /المساعد الذكي/);
  if (saved.a) process.env.GEMINI_API_KEY = saved.a;
  if (saved.b) process.env.GOOGLE_API_KEY = saved.b;
  if (saved.c) process.env.API_KEY = saved.c;
  if (saved.d) process.env.GOOGLE_GENERATIVE_AI_API_KEY = saved.d;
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
  };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.API_KEY;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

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
});

