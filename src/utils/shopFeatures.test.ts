import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CustomerProfile,
  CustomerRecord,
  DEFAULT_REFERRAL_WA_TEMPLATE,
  DEFAULT_RENEWAL_WA_TEMPLATE,
  DEFAULT_WINBACK_WA_TEMPLATE,
  RepairRecord,
} from '../types/optics';
import { InvVariant } from '../inventory/types';
import {
  calculateReferralDiscount,
  collectExamRenewalCandidates,
  collectWinbackCandidates,
  computeReferralLeaderboard,
  decodeReceiptQrPayload,
  deriveCustomerReferralCode,
  extractTrackingTokenOrCode,
  findReferrerByCode,
  normalizePhoneDigits,
  renderReferralInviteWhatsApp,
  renderRenewalWhatsAppDispatch,
  renderWinbackWhatsAppDispatch,
  searchAcrossApp,
  suggestLensForPrescription,
  validateAndCheckPhoneDuplicate,
} from './shopFeatures';
import { resolveUiLanguage, t } from './i18n';

const TEST_SETTINGS = {
  shopName: 'Mido Optics',
  renewalWaTemplate: DEFAULT_RENEWAL_WA_TEMPLATE,
  winbackWaTemplate: DEFAULT_WINBACK_WA_TEMPLATE,
  referralWaTemplate: DEFAULT_REFERRAL_WA_TEMPLATE,
  referralDiscountAmount: 50,
  referralDiscountPercent: 0,
  referralPointsReward: 100,
};

function makeCustomer(overrides: Partial<CustomerRecord> = {}): CustomerRecord {
  return {
    id: 'c_1',
    name: 'أحمد علي',
    phone: '01012345678',
    frame: 'RayBan 3025',
    lens: 'Blue Cut 1.56',
    framePrice: 800,
    lensPrice: 400,
    total: 1200,
    paid: 600,
    photo: '',
    date: '2025-01-10T10:00:00.000Z',
    status: 4,
    hist: [Date.parse('2025-01-10T10:00:00.000Z'), null],
    delivered: false,
    tok: 'tok_ahmed_1',
    pickupDate: '',
    r: ['-1.00', '-0.50', '90'],
    l: ['-1.25', '-0.25', '85'],
    ...overrides,
  };
}

function makeRepair(overrides: Partial<RepairRecord> = {}): RepairRecord {
  return {
    id: 'rep_1',
    name: 'سعيد محمود',
    phone: '01198765432',
    glassesType: 'معدن',
    weldingType: 'لحام ليزر',
    representativeName: '',
    notes: '',
    pickupDate: '',
    cost: 150,
    paid: 50,
    date: '2025-06-01T12:00:00.000Z',
    status: 1,
    hist: [Date.parse('2025-06-01T12:00:00.000Z'), null],
    delivered: false,
    tok: 'rtok_saeed_1',
    ...overrides,
  };
}

function makeVariant(overrides: Partial<InvVariant> = {}): InvVariant {
  return {
    id: 'var_1',
    ownerId: 'owner_1',
    modelId: 'mod_1',
    sku: 'RB-3025-BLK',
    barcode: 'BAR-9901',
    brand: 'RayBan',
    modelName: 'Aviator',
    colorName: 'أسود',
    categoryId: 'cat_1',
    size: '54-18-140',
    price: 950,
    qty: 5,
    lowStockThreshold: 2,
    status: 'active',
    ...overrides,
  };
}

test('normalizePhoneDigits handles Arabic digits and +20 prefixes', () => {
  assert.equal(normalizePhoneDigits('٠١٠١٢٣٤٥٦٧٨'), '01012345678');
  assert.equal(normalizePhoneDigits('+20 10 1234 5678'), '01012345678');
  assert.equal(normalizePhoneDigits('00201198765432'), '01198765432');
  assert.equal(normalizePhoneDigits('1234567890'), '01234567890');
});

test('validateAndCheckPhoneDuplicate detects invalid format and cross-entity duplicates', () => {
  const existingCustomer = makeCustomer({ id: 'c_1', name: 'محمود', phone: '01012345678' });
  const existingRepair = makeRepair({ id: 'rep_1', name: 'كريم', phone: '01222334455' });

  const badShort = validateAndCheckPhoneDuplicate({
    phone: '010123',
    customers: [existingCustomer],
  });
  assert.equal(badShort.isFormatValid, false);
  assert.equal(badShort.status, 'invalid');

  const badDummy = validateAndCheckPhoneDuplicate({
    phone: '01000000000',
    customers: [existingCustomer],
  });
  assert.equal(badDummy.isFormatValid, false);

  const dupCust = validateAndCheckPhoneDuplicate({
    phone: '+20 1012345678',
    customers: [existingCustomer],
    repairs: [existingRepair],
  });
  assert.equal(dupCust.isFormatValid, true);
  assert.equal(dupCust.hasDuplicate, true);
  assert.equal(dupCust.status, 'warning');
  assert.equal(dupCust.duplicates[0]?.name, 'محمود');

  const clean = validateAndCheckPhoneDuplicate({
    phone: '01555667788',
    customers: [existingCustomer],
    repairs: [existingRepair],
    excludeCustomerId: 'c_999',
  });
  assert.equal(clean.isFormatValid, true);
  assert.equal(clean.hasDuplicate, false);
  assert.equal(clean.status, 'valid');
});

test('suggestLensForPrescription recommends appropriate lens index and lab check', () => {
  const light = suggestLensForPrescription({
    r: ['-1.00', '-0.50', '90'],
    l: ['-0.75', '', ''],
  });
  assert.equal(light.indexValue, '1.56');
  assert.equal(light.needsLabOrderCheck, false);

  const mid = suggestLensForPrescription({
    r: ['-3.00', '-0.50', '90'],
    l: ['-2.50', '', ''],
  });
  assert.equal(mid.indexValue, '1.61');

  const high = suggestLensForPrescription({
    r: ['-4.75', '-0.50', '90'],
    l: ['-4.00', '', ''],
  });
  assert.equal(high.indexValue, '1.67');

  const ultraHighWithCyl = suggestLensForPrescription({
    r: ['-6.50', '-2.25', '180'],
    l: ['-5.00', '', ''],
    add: '+2.00',
    usageType: 'distance_reading',
  });
  assert.equal(ultraHighWithCyl.indexValue, '1.74');
  assert.equal(ultraHighWithCyl.needsLabOrderCheck, true);
  assert.match(ultraHighWithCyl.recommendedLabelEn, /Progressive/);
});

test('searchAcrossApp searches customers, repairs, and barcode/SKU variants', () => {
  const customers = [makeCustomer()];
  const repairs = [makeRepair()];
  const variants = [makeVariant()];

  assert.equal(
    searchAcrossApp({ query: '0101234', customers, repairs, variants })[0]?.kind,
    'customer'
  );
  assert.equal(
    searchAcrossApp({ query: 'سعيد', customers, repairs, variants })[0]?.kind,
    'repair'
  );
  assert.equal(
    searchAcrossApp({ query: 'BAR-9901', customers, repairs, variants })[0]?.kind,
    'variant'
  );
});

test('extractTrackingTokenOrCode & decodeReceiptQrPayload match receipts accurately', () => {
  const cust = makeCustomer({ tok: 'tok_abc123' });
  const rep = makeRepair({ tok: 'rtok_xyz789' });

  assert.equal(
    extractTrackingTokenOrCode('https://mido-70dfc.web.app/#track-tok_abc123'),
    'tok_abc123'
  );
  assert.equal(
    extractTrackingTokenOrCode('https://mido-70dfc.web.app/#rtrack-rtok_xyz789'),
    'rtok_xyz789'
  );

  const custMatch = decodeReceiptQrPayload({
    rawPayload: 'https://mido-70dfc.web.app/#track-tok_abc123',
    customers: [cust],
    repairs: [rep],
  });
  assert.equal(custMatch.kind, 'customer');

  const repairMatch = decodeReceiptQrPayload({
    rawPayload: 'https://mido-70dfc.web.app/#rtrack-rtok_xyz789',
    customers: [cust],
    repairs: [rep],
  });
  assert.equal(repairMatch.kind, 'repair');
});

test('Bring-a-Friend referral codes, self-referral blocking, discounts, and leaderboard', () => {
  const referrerProfile: CustomerProfile = {
    id: 'prof_mona',
    name: 'منى حسن',
    phone: '01099887766',
    birthday: '',
    referralCode: 'FR-MONA1',
    referralPoints: 100,
    referralCount: 1,
    createdAtMs: Date.parse('2025-01-01T00:00:00.000Z'),
    updatedAtMs: Date.parse('2025-01-01T00:00:00.000Z'),
  };

  const friendCust = makeCustomer({
    id: 'c_friend',
    name: 'هدى سالم',
    phone: '01122334455',
    referredByCode: 'FR-MONA1',
    referredByCustomerId: 'prof_mona',
    referralDiscountApplied: 50,
  });

  const code = deriveCustomerReferralCode({ name: 'Test User', phone: '01000011122' });
  assert.match(code, /^FR-[A-Z0-9]+$/);

  const selfAttempt = findReferrerByCode({
    codeInput: 'FR-MONA1',
    customers: [friendCust],
    profiles: [referrerProfile],
    excludePhone: '01099887766',
  });
  assert.equal(selfAttempt.isSelfReferral, true);
  assert.equal(selfAttempt.match, null);

  const validAttempt = findReferrerByCode({
    codeInput: 'fr-mona1',
    customers: [friendCust],
    profiles: [referrerProfile],
    excludePhone: '01200009999',
  });
  assert.equal(validAttempt.isSelfReferral, false);
  assert.equal(validAttempt.match?.referrerName, 'منى حسن');

  const discount = calculateReferralDiscount({
    subtotal: 1000,
    settings: {
      referralEnabled: true,
      referralDiscountAmount: 50,
      referralDiscountPercent: 10,
    },
  });
  assert.equal(discount, 100);

  const leaderboard = computeReferralLeaderboard({
    customers: [friendCust],
    profiles: [referrerProfile],
    pointsPerReferral: 100,
  });
  assert.equal(leaderboard.length, 1);
  assert.equal(leaderboard[0]?.referralsCount, 1);
  assert.equal(leaderboard[0]?.points, 200);

  const invite = renderReferralInviteWhatsApp({
    name: 'منى حسن',
    phone: '01099887766',
    code: 'FR-MONA1',
    settings: TEST_SETTINGS,
  });
  assert.match(invite.message, /FR-MONA1/);
  assert.ok(invite.waUrl?.includes('201099887766'));
});

test('Exam renewal & win-back campaigns identify eligible customers & render messages', () => {
  const nowMs = Date.parse('2026-12-16T00:00:00.000Z');
  const oldDelivered = makeCustomer({
    id: 'c_old',
    name: 'طارق نبيل',
    phone: '01044556677',
    date: '2025-09-01T10:00:00.000Z',
    delivered: true,
    total: 1800,
  });
  const recentOrder = makeCustomer({
    id: 'c_recent',
    name: 'يوسف',
    phone: '01077889900',
    date: '2026-11-20T10:00:00.000Z',
    delivered: true,
    total: 900,
  });

  const renewalDue = collectExamRenewalCandidates({
    customers: [oldDelivered, recentOrder],
    monthsThreshold: 12,
    nowMs,
  });
  assert.equal(renewalDue.length, 1);
  assert.equal(renewalDue[0]?.latestCustomer.name, 'طارق نبيل');

  const renewalMsg = renderRenewalWhatsAppDispatch({
    candidate: renewalDue[0]!,
    settings: TEST_SETTINGS,
  });
  assert.match(renewalMsg.message, /طارق نبيل/);
  assert.ok(renewalMsg.waUrl?.includes('201044556677'));

  const winbackDue = collectWinbackCandidates({
    customers: [oldDelivered, recentOrder],
    inactiveMonths: 6,
    nowMs,
  });
  assert.equal(winbackDue.length, 1);
  const winbackMsg = renderWinbackWhatsAppDispatch({
    candidate: winbackDue[0]!,
    discountText: 'خصم 20%',
    settings: TEST_SETTINGS,
  });
  assert.match(winbackMsg.message, /خصم 20%/);
});

test('i18n resolves AR/EN cleanly', () => {
  assert.equal(resolveUiLanguage('en'), 'en');
  assert.equal(resolveUiLanguage('unknown'), 'ar');
  assert.equal(t('en', 'quickSearch'), 'Quick Search');
  assert.equal(t('ar', 'quickSearch'), 'بحث سريع');
});
