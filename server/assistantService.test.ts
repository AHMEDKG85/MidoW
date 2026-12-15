import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runAssistant } from './assistantService.ts';

test('assistant: بدون مفتاح يرجّع 503 برسالة واضحة', async () => {
  const saved = { a: process.env.GEMINI_API_KEY, b: process.env.GOOGLE_API_KEY };
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const r = await runAssistant({ messages: [{ role: 'user', text: 'hi' }] }, 't1');
  assert.equal(r.status, 503);
  assert.match(r.json.error ?? '', /GEMINI_API_KEY/);
  if (saved.a) process.env.GEMINI_API_KEY = saved.a;
  if (saved.b) process.env.GOOGLE_API_KEY = saved.b;
});

test('assistant: رسائل غير صالحة ترجع 400', async () => {
  process.env.GEMINI_API_KEY = 'test-key';
  for (const body of [null, {}, { messages: [] }, { messages: [{ role: 'assistant', text: 'x' }] }, { messages: [{ role: 'user', text: 5 }] }]) {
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
