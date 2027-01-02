import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBroadcastWhatsAppUrl,
  buildUniqueBroadcastRecipients,
  DEFAULT_NEW_YEAR_GREETING_MESSAGE,
  formatBroadcastCsv,
  renderBroadcastMessage,
} from './whatsappBroadcast';

test('buildUniqueBroadcastRecipients merges customers and profiles, deduplicates Egyptian numbers, and skips invalid phones', () => {
  const result = buildUniqueBroadcastRecipients(
    [
      { name: 'أحمد', phone: '01012345678' },
      { name: 'أحمد محمود', phone: '+20 101 234 5678' },
      { name: 'بدون رقم', phone: '' },
      { name: 'رقم قصير', phone: '12345' },
    ],
    [
      { name: 'منى علي', phone: '01298765432' },
      { name: 'منى علي', phone: '00201298765432' },
    ]
  );

  assert.equal(result.totalScanned, 6);
  assert.equal(result.skippedCount, 2);
  assert.equal(result.recipients.length, 2);

  const ahmed = result.recipients.find((r) => r.waPhone === '201012345678');
  assert.ok(ahmed);
  assert.equal(ahmed.name, 'أحمد محمود');
  assert.equal(ahmed.sourcesCount, 2);

  const mona = result.recipients.find((r) => r.waPhone === '201298765432');
  assert.ok(mona);
  assert.equal(mona.sourcesCount, 2);
});

test('renderBroadcastMessage preserves exact greeting by default and supports optional personalization', () => {
  const plain = renderBroadcastMessage(DEFAULT_NEW_YEAR_GREETING_MESSAGE, {
    personalize: false,
    name: 'أحمد',
  });
  assert.equal(plain, DEFAULT_NEW_YEAR_GREETING_MESSAGE.trim());
  assert.ok(plain.includes('MIDO OPTICS'));
  assert.ok(plain.includes('See the Beauty in Every Moment.'));

  const personalized = renderBroadcastMessage('كل سنة وأنت طيب', {
    personalize: true,
    name: 'أحمد',
  });
  assert.equal(personalized, 'أهلاً أ/ أحمد،\n\nكل سنة وأنت طيب');

  const fallbackName = renderBroadcastMessage('كل سنة وأنت طيب', {
    personalize: true,
    name: 'عميل MIDO OPTICS',
  });
  assert.equal(fallbackName, 'كل سنة وأنت طيب');
});

test('buildBroadcastWhatsAppUrl and formatBroadcastCsv produce valid WhatsApp link and UTF-8 BOM CSV', () => {
  const url = buildBroadcastWhatsAppUrl('01012345678', 'عام جديد سعيد');
  assert.ok(url.startsWith('https://wa.me/201012345678?text='));
  assert.equal(decodeURIComponent(url.split('?text=')[1]), 'عام جديد سعيد');

  const csv = formatBroadcastCsv([
    { waPhone: '201012345678', rawPhone: '01012345678', name: 'أحمد, علي', sourcesCount: 1 },
  ]);
  assert.ok(csv.startsWith('\uFEFFالاسم,رقم الهاتف,رقم واتساب'));
  assert.ok(csv.includes('"أحمد, علي",01012345678,+201012345678'));
});
