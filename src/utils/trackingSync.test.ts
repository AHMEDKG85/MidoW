import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStandaloneTrackingUrl,
  buildTrackingSyncPayload,
  DEFAULT_SUGGESTED_TRACKING_PORTAL_URL,
  deriveTrackingCode,
  generateTrackingPin,
  hashPinSha256Salted,
  LEGACY_PLACEHOLDER_TRACKING_PORTAL_URL,
  resolveEffectiveTrackingPortalUrl,
  sanitizeTrackingPin,
  sanitizeTrackingPortalUrl,
} from './trackingSync';
import type { CustomerRecord } from '../types/optics';

const SAMPLE_CUSTOMER: CustomerRecord = {
  id: 'c_1795651001_ab12',
  date: '2026-12-05T10:30:00.000Z',
  name: 'خالد سامي',
  phone: '01099887766',
  frame: 'Ray-Ban Clubmaster',
  lens: 'Zeiss BlueGuard 1.6',
  total: 3200,
  paid: 1500,
  photo: 'data:image/jpeg;base64,abc',
  r: ['-1.50', '-0.50', '90'],
  l: ['-1.25', '-0.25', '85'],
  add: '+1.50',
  ipd: '64',
  usageType: 'reading',
  status: 2,
  hist: [1796119200000, 1796194800000, 1796281200000],
  tok: 'k8m9n2p4q7',
  trackingPin: '4921',
  pickupDate: '2026-12-09',
  delivered: false,
};

test('deriveTrackingCode produces consistent short uppercase MDO-XXXX code', () => {
  assert.equal(deriveTrackingCode(SAMPLE_CUSTOMER), 'MDO-K8M9');
  assert.equal(deriveTrackingCode({ id: 'c_1234', tok: 'ab-c_12' }), 'MDO-ABC1');
});

test('sanitizeTrackingPortalUrl and resolveEffectiveTrackingPortalUrl accept valid https and upgrade legacy URLs', () => {
  assert.equal(DEFAULT_SUGGESTED_TRACKING_PORTAL_URL, 'https://mido-rho.vercel.app');
  assert.equal(
    sanitizeTrackingPortalUrl('https://mido-rho.vercel.app/'),
    'https://mido-rho.vercel.app'
  );
  assert.equal(
    sanitizeTrackingPortalUrl('http://localhost:5173/track/'),
    'http://localhost:5173/track'
  );
  assert.equal(sanitizeTrackingPortalUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeTrackingPortalUrl('http://192.168.1.10'), '');

  assert.equal(resolveEffectiveTrackingPortalUrl(''), DEFAULT_SUGGESTED_TRACKING_PORTAL_URL);
  assert.equal(
    resolveEffectiveTrackingPortalUrl(LEGACY_PLACEHOLDER_TRACKING_PORTAL_URL),
    DEFAULT_SUGGESTED_TRACKING_PORTAL_URL
  );
  assert.equal(
    resolveEffectiveTrackingPortalUrl('https://mido-optics-servies-czf492mtx-ahmed-b7cd.vercel.app/'),
    DEFAULT_SUGGESTED_TRACKING_PORTAL_URL
  );
  assert.equal(
    resolveEffectiveTrackingPortalUrl('https://custom-portal.vercel.app/'),
    'https://custom-portal.vercel.app'
  );
});

test('generateTrackingPin produces 4-digit PIN and hashPinSha256Salted formats correctly', async () => {
  const pin = generateTrackingPin();
  assert.match(pin, /^\d{4}$/);
  assert.equal(sanitizeTrackingPin('4921'), '4921');
  assert.equal(sanitizeTrackingPin('12'), '');

  const hashed = await hashPinSha256Salted(pin);
  assert.match(hashed, /^sha256\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
});

test('buildStandaloneTrackingUrl attaches ?code query cleanly', () => {
  assert.equal(
    buildStandaloneTrackingUrl(
      'https://mido-optics-servies-czf492mtx-ahmed-b7cd.vercel.app/',
      'MDO-K8M9'
    ),
    'https://mido-optics-servies-czf492mtx-ahmed-b7cd.vercel.app/?code=MDO-K8M9'
  );
  assert.equal(buildStandaloneTrackingUrl('', 'MDO-K8M9'), '');
});

test('buildTrackingSyncPayload omits customer PII (phone, name, pricing, Rx)', () => {
  const payload = buildTrackingSyncPayload({
    customer: SAMPLE_CUSTOMER,
    shopName: 'Mido Optics',
    pinHash: 'sha256$001122$abcdef',
  });
  const json = JSON.stringify(payload);
  assert.equal(payload.trackingCode, 'MDO-K8M9');
  assert.equal(payload.status, 'received');
  assert.equal(payload.statusIndex, 0);
  assert.equal(payload.timeline.length, 2);
  assert.equal(payload.expectedPickupDate, '2026-12-09');
  assert.equal(payload.product.category, 'reading');
  assert.equal(json.includes(SAMPLE_CUSTOMER.phone), false);
  assert.equal(json.includes(SAMPLE_CUSTOMER.name), false);
  assert.equal(json.includes('3200'), false);
  assert.equal(json.includes('-1.50'), false);
});

test('resolveInvoiceQrUrl defaults to https://linktr.ee/ahmeddres66 and rejects unsafe URLs', async () => {
  const mod = await import('./trackingSync');
  assert.equal(mod.DEFAULT_INVOICE_QR_URL, 'https://linktr.ee/ahmeddres66');
  assert.equal(mod.resolveInvoiceQrUrl(), 'https://linktr.ee/ahmeddres66');
  assert.equal(mod.resolveInvoiceQrUrl(''), 'https://linktr.ee/ahmeddres66');
  assert.equal(mod.resolveInvoiceQrUrl('javascript:alert(1)'), 'https://linktr.ee/ahmeddres66');
  assert.equal(mod.resolveInvoiceQrUrl('http://insecure.example.com'), 'https://linktr.ee/ahmeddres66');
  assert.equal(mod.resolveInvoiceQrUrl('https://linktr.ee/ahmeddres66'), 'https://linktr.ee/ahmeddres66');
});

test('isValidPinHashFormat and verifyPinSha256Salted verify matching and reject wrong or malformed hashes', async () => {
  const mod = await import('./trackingSync');
  const hashed = await hashPinSha256Salted('4921');
  assert.equal(mod.isValidPinHashFormat(hashed), true);
  assert.equal(mod.isValidPinHashFormat('not-a-hash'), false);
  assert.equal(await mod.verifyPinSha256Salted('4921', hashed), true);
  assert.equal(await mod.verifyPinSha256Salted('0000', hashed), false);
  assert.equal(await mod.verifyPinSha256Salted('4921', 'bad-hash'), false);
});


