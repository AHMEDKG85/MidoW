import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_GEMINI_MODEL,
  parseStructuredAssistantOutput,
  runAssistant,
} from './assistantService.ts';

test('assistant: النموذج الافتراضي هو gemini-4-hydrogen', () => {
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-4-hydrogen');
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
        label: 'تحديث لجاهز للاستلام',
        recordId: 'cust_123',
        targetPage: '',
        nextStage: 9,
      },
      {
        type: 'navigate',
        label: 'مسار غير مسموح',
        recordId: '',
        targetPage: 'bad_page',
        nextStage: 0,
      },
      {
        type: 'open_order',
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
  assert.equal(parsed.suggestedActions.length, 1);
  assert.equal(parsed.suggestedActions[0].nextStage, 4);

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
