import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanTextForSpeech,
  decodeBase64Pcm16ToFloat32,
  extractSpeakableSentencePrefix,
  splitSpeechChunks,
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
