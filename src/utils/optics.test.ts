import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceHist,
  applyCustomerDeliverySettlement,
  applyRepairDeliverySettlement,
  buildBirthdayWhatsAppDispatch,
  buildFeedbackWhatsAppDispatch,
  buildReceiptImageFilename,
  buildReceiptShareSummary,
  buildRepairStageWhatsAppDispatch,
  buildRepairTrackingUrl,
  buildReviewReplyWhatsAppUrl,
  buildSinglePagePdfFromJpeg,
  buildSmsUrl,
  buildStageWhatsAppDispatch,
  buildStorefrontSlug,
  buildTrackingUrl,
  buildWhatsAppUrl,
  calculateAutoTotal,
  calculateMonthlyCustomerGrowth,
  calculateOrderReadinessStats,
  calculateRemaining,
  calculateRepairStats,
  checkEyeLensAvailability,
  classifyFirestoreSyncError,
  collectPickupReminders,
  collectTodaysBirthdays,
  countUnreadOrPendingFeedbacks,
  filterArchivedOrders,
  filterOrderFeedbacks,
  filterPriceItems,
  filterRepairs,
  filterWebOrders,
  filterWebProducts,
  formatEgyptianWhatsAppPhone,
  formatFirebaseAuthError,
  formatSyncRelativeAge,
  getPickupUrgency,
  inferExpectedPolarity,
  isBirthdayToday,
  mapWebOrderToCustomerInput,
  mapWebProductToStorefrontLens,
  mapWebProductToStorefrontProduct,
  normalizeAdjustmentStatus,
  normalizeCustomerRecord,
  normalizeLensPowerValue,
  normalizeOrderFeedbackRecord,
  normalizePriceCategory,
  normalizePriceItem,
  normalizeRepairRecord,
  normalizeUsageType,
  normalizeWebOrder,
  normalizeWebProduct,
  normalizeWebProductCategory,
  parseLensInventoryBackupJson,
  renderBirthdayWhatsAppMessage,
  renderFeedbackWhatsAppMessage,
  renderReadyPickupMessage,
  renderWhatsAppMessage,
  resolveCustomerTrackingUrl,
  summarizeGlassesItems,
  SAMPLE_REPAIRS,
  sanitizeBirthday,
  sanitizeFeedbackRating,
  sanitizeFramePhoto,
  sanitizePickupDate,
  sanitizeProductColors,
  sanitizeWebsiteUrl,
  STARTER_PRICE_ITEMS,
  summarizeOrderFeedbacks,
} from './optics';
import type { CustomerRecord, PriceItem, RepairRecord, WebOrder, WebProduct } from '../types/optics';
import {
  extractCustomerBackupRecords,
  extractRepairBackupRecords,
  parseBackupJsonText,
  prepareCustomerBackupRecords,
} from './customerBackup';
import { parseInventoryBackupPayload } from '../inventory/lib/backup';

test('calculateRemaining computes total minus paid accurately', () => {
  assert.equal(calculateRemaining(1200, 500), 700);
  assert.equal(calculateRemaining(1200, 1200), 0);
  assert.equal(calculateRemaining(-50, 100), -100);
});

test('formatEgyptianWhatsAppPhone normalizes Egyptian and international numbers', () => {
  assert.equal(formatEgyptianWhatsAppPhone('01012345678'), '201012345678');
  assert.equal(formatEgyptianWhatsAppPhone('011-2233-4455'), '201122334455');
  assert.equal(formatEgyptianWhatsAppPhone('+20 101 234 5678'), '201012345678');
  assert.equal(formatEgyptianWhatsAppPhone('00966501234567'), '966501234567');
  assert.equal(formatEgyptianWhatsAppPhone(''), '');
});

test('buildTrackingUrl produces clean hash tracking link and converts ais-dev to ais-pre', () => {
  assert.equal(
    buildTrackingUrl('https://mido-optics.web.app/', '/', 'abc12345'),
    'https://mido-optics.web.app/#track-abc12345'
  );
  assert.equal(
    buildTrackingUrl('https://ais-dev-xyz.run.app', '/', 'abc12345'),
    'https://ais-pre-xyz.run.app/#track-abc12345'
  );
  assert.equal(
    buildTrackingUrl('https://ais-dev-xyz.run.app', '/', 'abc12345', 'https://custom.web.app/'),
    'https://custom.web.app/#track-abc12345'
  );
  assert.equal(
    buildTrackingUrl('https://mido-optics.web.app', '/admin', 'abc12345'),
    'https://mido-optics.web.app/#track-abc12345'
  );
  assert.equal(
    buildRepairTrackingUrl('https://mido-optics.web.app', '/admin', 'rep12345'),
    'https://mido-optics.web.app/#rtrack-rep12345'
  );
});

test('renderWhatsAppMessage and buildWhatsAppUrl interpolate stage, name, and tracking link', () => {
  const customer = {
    name: 'أحمد محمود',
    phone: '01012345678',
    frame: 'Ray-Ban',
    lens: 'Blue Cut',
    total: 1500,
    paid: 500,
    status: 4,
  };
  const trackingUrl = 'https://mido.app/#track-tok123456';
  const msg = renderWhatsAppMessage({
    template: 'مرحباً {name}، الحالة: {status}، الباقي: {rest}، الرابط: {link}',
    customer,
    trackingUrl,
    shopName: 'Mido Optics',
  });
  assert.match(msg, /أحمد محمود/);
  assert.match(msg, /النظارة جاهزة للاستلام/);
  assert.match(msg, /1000/);
  assert.match(msg, /https:\/\/mido\.app\/#track-tok123456/);

  const waUrl = buildWhatsAppUrl({ customer, trackingUrl });
  assert.ok(waUrl.startsWith('https://wa.me/201012345678?text='));
  assert.ok(decodeURIComponent(waUrl).includes(trackingUrl));
});

test('calculateAutoTotal sums framePrice and lensPrice safely', () => {
  assert.equal(calculateAutoTotal(450, 350), 800);
  assert.equal(calculateAutoTotal('1200', ''), 1200);
  assert.equal(calculateAutoTotal('', '550.5'), 550.5);
  assert.equal(calculateAutoTotal('-100', '300'), 300);
});

test('renderReadyPickupMessage, buildStageWhatsAppDispatch, and buildSmsUrl handle Stage 4 vs earlier stages', () => {
  const readyCustomer = {
    name: 'يوسف كريم',
    phone: '01012345678',
    frame: 'Ray-Ban',
    lens: 'Blue Cut',
    total: 1500,
    paid: 1000,
    status: 4,
  };
  const msg = renderReadyPickupMessage({
    customer: readyCustomer,
    trackingUrl: 'https://mido.app/#track-abc12345',
    shopName: 'Mido Optics',
  });
  assert.match(msg, /يوسف كريم/);
  assert.match(msg, /Ray-Ban · Blue Cut/);
  assert.match(msg, /جاهزة للاستلام/);
  assert.match(msg, /توجّه إلى الفرع/);
  assert.match(msg, /500/);

  const stage4Dispatch = buildStageWhatsAppDispatch({
    customer: readyCustomer,
    trackingUrl: 'https://mido.app/#track-abc12345',
    shopName: 'Mido Optics',
  });
  assert.equal(stage4Dispatch.isReadyNotification, true);
  assert.ok(stage4Dispatch.waUrl.startsWith('https://wa.me/201012345678?text='));
  assert.ok(decodeURIComponent(stage4Dispatch.waUrl).includes('توجّه إلى الفرع'));

  const initialStageDispatch = buildStageWhatsAppDispatch({
    customer: { ...readyCustomer, status: 0 },
    trackingUrl: 'https://mido.app/#track-abc12345',
    shopName: 'Mido Optics',
  });
  assert.equal(initialStageDispatch.isReadyNotification, false);
  assert.ok(decodeURIComponent(initialStageDispatch.waUrl).includes('تم استلام الطلب'));

  const directStage4WaUrl = buildWhatsAppUrl({
    customer: readyCustomer,
    trackingUrl: 'https://mido.app/#track-abc12345',
    shopName: 'Mido Optics',
  });
  assert.ok(decodeURIComponent(directStage4WaUrl).includes('جاهزة للاستلام'));

  const smsUrl = buildSmsUrl('01012345678', msg);
  assert.ok(smsUrl.startsWith('sms:+201012345678?body='));
  assert.ok(decodeURIComponent(smsUrl).includes('توجّه إلى الفرع'));
});

test('calculateOrderReadinessStats and calculateMonthlyCustomerGrowth compute dashboard metrics', () => {
  const sample: CustomerRecord[] = [
    {
      id: '1',
      date: '2026-01-10T10:00:00Z',
      name: 'A',
      phone: '010',
      frame: '',
      lens: '',
      total: 1000,
      paid: 400,
      photo: '',
      r: ['-', '-', '-'],
      l: ['-', '-', '-'],
      status: 2,
      hist: [1],
      tok: 'tok1111111',
      pickupDate: '',
      delivered: false,
    },
    {
      id: '2',
      date: '2026-01-15T10:00:00Z',
      name: 'B',
      phone: '011',
      frame: '',
      lens: '',
      total: 1500,
      paid: 1500,
      photo: '',
      r: ['-', '-', '-'],
      l: ['-', '-', '-'],
      status: 4,
      hist: [1],
      tok: 'tok2222222',
      pickupDate: '',
      delivered: false,
    },
    {
      id: '3',
      date: '2026-02-05T10:00:00Z',
      name: 'C',
      phone: '012',
      frame: '',
      lens: '',
      total: 2000,
      paid: 1000,
      photo: '',
      r: ['-', '-', '-'],
      l: ['-', '-', '-'],
      status: 4,
      hist: [1],
      tok: 'tok3333333',
      pickupDate: '',
      delivered: false,
    },
    {
      id: '4',
      date: '2026-02-12T10:00:00Z',
      name: 'D',
      phone: '015',
      frame: '',
      lens: '',
      total: 800,
      paid: 800,
      photo: '',
      r: ['-', '-', '-'],
      l: ['-', '-', '-'],
      status: 1,
      hist: [1],
      tok: 'tok4444444',
      pickupDate: '',
      delivered: false,
    },
    {
      id: '5',
      date: '2026-02-20T10:00:00Z',
      name: 'E',
      phone: '0101',
      frame: '',
      lens: '',
      total: 700,
      paid: 300,
      photo: '',
      r: ['-', '-', '-'],
      l: ['-', '-', '-'],
      status: 4,
      hist: [1],
      tok: 'tok5555555',
      pickupDate: '',
      delivered: false,
    },
  ];

  const stats = calculateOrderReadinessStats(sample);
  assert.equal(stats.totalOrders, 5);
  assert.equal(stats.readyCount, 3);
  assert.equal(stats.inProgressCount, 2);
  assert.equal(stats.totalRevenue, 6000);
  assert.equal(stats.totalCollected, 4000);
  assert.equal(stats.totalRemaining, 2000);

  const growth = calculateMonthlyCustomerGrowth(sample);
  assert.equal(growth.length, 2);
  assert.equal(growth[0].monthKey, '2026-01');
  assert.equal(growth[0].count, 2);
  assert.equal(growth[0].growthPercent, null);
  assert.equal(growth[1].monthKey, '2026-02');
  assert.equal(growth[1].count, 3);
  assert.equal(growth[1].growthPercent, 50);
});

test('normalizeCustomerRecord safely upgrades legacy backup records', () => {
  const legacy = {
    id: 1711111111111,
    date: '2025-05-01T12:00:00.000Z',
    name: 'عميل قديم',
    phone: '01000000000',
    frame: 'Metal',
    lens: 'Clear',
    total: '900',
    paid: '400',
    r: ['-1.00', '-', '-'],
    l: ['-1.25'],
  };
  const normalized = normalizeCustomerRecord(legacy);
  assert.ok(normalized);
  assert.equal(normalized.id, '1711111111111');
  assert.equal(normalized.total, 900);
  assert.equal(normalized.paid, 400);
  assert.deepEqual(normalized.l, ['-1.25', '-', '-']);
  assert.ok(normalized.tok.length >= 8);
  assert.equal(normalizeCustomerRecord({ name: '' }), null);
});

test('advanceHist records target stage timestamp, preserves prior stages, and supports stepping backward', () => {
  const next = advanceHist([1000], 2, 5000);
  assert.deepEqual(next, [1000, null, 5000]);

  const steppedBack = advanceHist([1000, 2000, 3000, 4000], 2, 6000);
  assert.deepEqual(steppedBack, [1000, 2000, 6000]);
});

test('sanitizePickupDate and getPickupUrgency classify overdue, today, soon, upcoming, and delivered', () => {
  assert.equal(sanitizePickupDate('2026-11-28'), '2026-11-28');
  assert.equal(sanitizePickupDate('2026-02-31'), '');
  assert.equal(sanitizePickupDate('invalid'), '');

  const refNow = new Date(2026, 10, 26, 14, 30, 0); // 2026-11-26 local time
  assert.equal(getPickupUrgency('', false, refNow).level, 'none');
  assert.equal(getPickupUrgency('2026-11-26', true, refNow).level, 'none');
  assert.equal(getPickupUrgency('2026-11-24', false, refNow).level, 'overdue');
  assert.equal(getPickupUrgency('2026-11-26', false, refNow).level, 'today');
  assert.equal(getPickupUrgency('2026-11-27', false, refNow).level, 'soon');
  assert.equal(getPickupUrgency('2026-11-28', false, refNow).level, 'soon');
  assert.equal(getPickupUrgency('2026-12-03', false, refNow).level, 'upcoming');
});

test('formatFirebaseAuthError surfaces clear actionable messages for auth failures', () => {
  const unauth = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain', message: 'Firebase: Error (auth/unauthorized-domain).' },
    'mido-optics.web.app'
  );
  assert.equal(unauth.isUnauthorizedDomain, true);
  assert.equal(unauth.hostname, 'mido-optics.web.app');
  assert.match(unauth.details, /mido-optics\.web\.app/);

  const blocked = formatFirebaseAuthError({ code: 'auth/popup-blocked' });
  assert.equal(blocked.isUnauthorizedDomain, false);
  assert.match(blocked.title, /منع/);

  const notAllowed = formatFirebaseAuthError({ code: 'auth/operation-not-allowed' });
  assert.match(notAllowed.details, /Sign-in method/);

  const unknown = formatFirebaseAuthError({ code: 'auth/internal-error' });
  assert.match(unknown.details, /auth\/internal-error/);
});

test('collectPickupReminders groups overdue and due-today active orders accurately', () => {
  const refNow = new Date(2026, 10, 26, 10, 0, 0); // 2026-11-26
  const base: Omit<CustomerRecord, 'id' | 'name' | 'pickupDate' | 'delivered'> = {
    date: '2026-11-20T10:00:00Z',
    phone: '010',
    frame: 'Frame',
    lens: 'Lens',
    total: 1000,
    paid: 500,
    photo: '',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
    status: 2,
    hist: [1],
    tok: 'tok1234567',
  };
  const list: CustomerRecord[] = [
    { ...base, id: 'c1', name: 'متأخر', pickupDate: '2026-11-24', delivered: false },
    { ...base, id: 'c2', name: 'اليوم', pickupDate: '2026-11-26', delivered: false },
    { ...base, id: 'c3', name: 'مُسلّم', pickupDate: '2026-11-24', delivered: true },
    { ...base, id: 'c4', name: 'غداً', pickupDate: '2026-11-27', delivered: false },
  ];

  const summary = collectPickupReminders(list, refNow, 'Mido Optics');
  assert.equal(summary.overdue.length, 1);
  assert.equal(summary.today.length, 1);
  assert.equal(summary.soon.length, 1);
  assert.equal(summary.totalDueCount, 2);
  assert.match(summary.body, /متأخر/);
  assert.match(summary.body, /اليوم/);
  assert.equal(summary.signature, '2026-11-26|o:c1|t:c2');
});

test('normalizeLensPowerValue, parseLensInventoryBackupJson, and checkEyeLensAvailability match R/L stock accurately', () => {
  assert.equal(normalizeLensPowerValue('-١٫٢٥').magnitudeKey, '1.25');
  assert.equal(normalizeLensPowerValue('-١٫٢٥').sign, '-');
  assert.equal(normalizeLensPowerValue('0.00').magnitudeKey, 'plano');
  assert.equal(inferExpectedPolarity('+', '-'), 'mix');
  assert.equal(inferExpectedPolarity('-', '0'), 'minus');
  assert.equal(inferExpectedPolarity('+', '+'), 'plus');

  const backupJson = JSON.stringify({
    sheets: {
      minus: {
        name: '(-) B-N',
        rows: ['plano', '1.25', '2.00'],
        cols: ['plano', '0.50'],
        q: {
          '1.25|0.50': 5,
          '2.00|plano': 1,
        },
      },
      plus: {
        name: '(+) B-N',
        rows: ['plano', '1.50', '2.00'],
        cols: ['plano', '0.50', '0.75'],
        q: {
          '1.50|0.50': 4,
          '2.00|0.75': 3,
        },
      },
      mix: {
        name: 'Mix',
        rows: ['plano', '1.00'],
        cols: ['plano', '0.75'],
        q: {
          '1.00|0.75': 6,
        },
      },
    },
    sheetOrder: ['minus', 'plus', 'mix'],
    lowThresholds: { minus: 2, plus: 2, mix: 2 },
    _t: 1700000000000,
  });

  const inventory = parseLensInventoryBackupJson(backupJson);

  const inStockMinus = checkEyeLensAvailability('R', ['-1.25', '-0.50', '90'], inventory);
  assert.equal(inStockMinus.status, 'in-stock');
  assert.equal(inStockMinus.qty, 5);
  assert.equal(inStockMinus.sheetName, '(-) B-N');

  const lowStockMinus = checkEyeLensAvailability('L', ['-2.00', '-', '-'], inventory);
  assert.equal(lowStockMinus.status, 'low-stock');
  assert.equal(lowStockMinus.qty, 1);

  const inStockMix = checkEyeLensAvailability('R', ['+1.00', '-0.75', '180'], inventory);
  assert.equal(inStockMix.status, 'in-stock');
  assert.equal(inStockMix.sheetName, 'Mix');

  // +2.00 / -0.50 is not in mix, but transposed (+1.50 / +0.50) IS in plus!
  const transposedPlus = checkEyeLensAvailability('L', ['+2.00', '-0.50', '90'], inventory);
  assert.equal(transposedPlus.status, 'in-stock');
  assert.equal(transposedPlus.transposed, true);
  assert.equal(transposedPlus.sheetName, '(+) B-N');

  const missing = checkEyeLensAvailability('R', ['-5.75', '-1.25', '10'], inventory);
  assert.equal(missing.status, 'order-needed');
  assert.match(missing.message, /اطلبها من الشركة/);

  const multiSheetJson = JSON.stringify({
    sheets: {
      minus_bn: {
        name: '(-) B.N',
        rows: ['plano', '1.25'],
        cols: ['plano', '0.50'],
        q: { '1.25|0.50': 9 },
      },
      minus_phg: {
        name: '(-) PH.G',
        rows: ['plano', '1.25'],
        cols: ['plano', '0.50'],
        q: { '1.25|0.50': 3 },
      },
    },
    sheetOrder: ['minus_bn', 'minus_phg'],
    lowThresholds: { minus_bn: 2, minus_phg: 2 },
  });
  const multiSheetInv = parseLensInventoryBackupJson(multiSheetJson);
  const phgPreferred = checkEyeLensAvailability('R', ['-1.25', '-0.50', '90'], multiSheetInv, 'PH.G');
  assert.equal(phgPreferred.sheetName, '(-) PH.G');
  assert.equal(phgPreferred.qty, 3);

  const mixBnMatch = checkEyeLensAvailability('R', ['+1.00', '-0.75', '180'], inventory, 'B.N');
  assert.equal(mixBnMatch.status, 'in-stock');
  assert.equal(mixBnMatch.sheetId, 'mix');
  assert.equal(mixBnMatch.matchedCellKey, '1.00|0.75');
});

test('buildSinglePagePdfFromJpeg outputs valid PDF 1.4 structure with XRef offsets', () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdf = buildSinglePagePdfFromJpeg({
    jpegBytes: fakeJpeg,
    imageWidth: 1240,
    imageHeight: 1754,
  });
  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/Subtype /Image'));
  assert.ok(text.includes('/Filter /DCTDecode'));
  assert.ok(text.includes('xref\n0 6\n'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});

test('filterArchivedOrders returns only delivered customers, supports multi-field search, and sorts newest first', () => {
  const base: Omit<CustomerRecord, 'id' | 'date' | 'name' | 'phone' | 'frame' | 'lens' | 'tok' | 'delivered'> = {
    total: 1200,
    paid: 1200,
    photo: '',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
    status: 4,
    hist: [1000, 2000, 3000, 4000, 5000],
    pickupDate: '2026-11-20',
  };

  const records: CustomerRecord[] = [
    {
      ...base,
      id: 'active-1',
      date: '2026-11-25T10:00:00Z',
      name: 'نشط',
      phone: '01099998888',
      frame: 'Ray-Ban',
      lens: 'Clear',
      tok: 'tok_active',
      delivered: false,
    },
    {
      ...base,
      id: 'arch-old',
      date: '2026-11-10T10:00:00Z',
      name: 'سمير علي',
      phone: '01011112222',
      frame: 'Carrera',
      lens: 'Blue Cut',
      tok: 'tok_old_11',
      delivered: true,
    },
    {
      ...base,
      id: 'arch-new',
      date: '2026-11-24T10:00:00Z',
      name: 'نور الهدى',
      phone: '01233334444',
      frame: 'Gucci',
      lens: 'Photochromic',
      tok: 'tok_new_22',
      delivered: true,
    },
  ];

  const all = filterArchivedOrders(records);
  assert.equal(all.length, 2);
  assert.equal(all[0].id, 'arch-new');
  assert.equal(all[1].id, 'arch-old');

  assert.equal(filterArchivedOrders(records, 'سمير').length, 1);
  assert.equal(filterArchivedOrders(records, '0123333')[0]?.id, 'arch-new');
  assert.equal(filterArchivedOrders(records, 'carrera')[0]?.id, 'arch-old');
  assert.equal(filterArchivedOrders(records, 'photochromic')[0]?.id, 'arch-new');
  assert.equal(filterArchivedOrders(records, 'tok_old_11')[0]?.id, 'arch-old');
  assert.equal(filterArchivedOrders(records, 'نشط').length, 0);
});

test('normalizePriceItem, filterPriceItems, and STARTER_PRICE_ITEMS handle categories and search cleanly', () => {
  assert.equal(normalizePriceCategory('lens'), 'lens');
  assert.equal(normalizePriceCategory('unknown'), 'frame');
  assert.equal(normalizePriceItem({ name: '   ', price: 100 }), null);

  const normalized = normalizePriceItem({
    id: 'price 1',
    name: 'عدسات بلو كت',
    category: 'lens',
    price: '-250',
    notes: 'حماية من الأشعة',
    createdAtMs: 1000,
    updatedAtMs: 2000,
  });
  assert.ok(normalized);
  assert.equal(normalized.id, 'price_1');
  assert.equal(normalized.price, 0);
  assert.equal(normalized.category, 'lens');

  const items: PriceItem[] = [
    ...STARTER_PRICE_ITEMS,
    {
      id: 'custom_1',
      name: 'تنظيف التراسونيك للنظارة',
      category: 'service',
      price: 40,
      notes: 'تنظيف عميق بالموجات',
      createdAtMs: 9000,
      updatedAtMs: 9999999999999,
    },
  ];

  const lensesOnly = filterPriceItems(items, 'lens', '');
  assert.ok(lensesOnly.length >= 3);
  assert.ok(lensesOnly.every((item) => item.category === 'lens'));

  const servicesMatch = filterPriceItems(items, 'service', 'التراسونيك');
  assert.equal(servicesMatch.length, 1);
  assert.equal(servicesMatch[0].id, 'custom_1');

  const allSorted = filterPriceItems(items, 'all', '');
  assert.equal(allSorted[0].id, 'custom_1');
});

test('sanitizeFramePhoto and normalizePriceItem preserve valid compressed frame photos only for frame category', () => {
  const validDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
  assert.equal(sanitizeFramePhoto(validDataUrl), validDataUrl);
  assert.equal(sanitizeFramePhoto('https://example.com/photo.jpg'), '');
  assert.equal(sanitizeFramePhoto('data:image/jpeg;base64,' + 'A'.repeat(350_000)), '');

  const frameWithPhoto = normalizePriceItem({
    id: 'frame_with_photo',
    name: 'شمبر كاريرا ذهبي',
    category: 'frame',
    price: 950,
    photo: validDataUrl,
  });
  assert.ok(frameWithPhoto);
  assert.equal(frameWithPhoto.photo, validDataUrl);

  const lensIgnoringPhoto = normalizePriceItem({
    id: 'lens_no_photo',
    name: 'عدسات بلو كت',
    category: 'lens',
    price: 450,
    photo: validDataUrl,
  });
  assert.ok(lensIgnoringPhoto);
  assert.equal(lensIgnoringPhoto.photo, '');
});

test('normalizeCustomerRecord preserves add power, ipd, and distance/reading usageType', () => {
  const rec = normalizeCustomerRecord({
    id: 'cust_add_1',
    name: 'ماجد سمير',
    total: 1200,
    paid: 500,
    r: ['-1.00', '-', '-'],
    l: ['-1.25', '-0.50', '90'],
    add: '+2.00',
    ipd: '63',
    usageType: 'reading',
  });
  assert.ok(rec);
  assert.equal(rec.add, '+2.00');
  assert.equal(rec.ipd, '63');
  assert.equal(rec.usageType, 'reading');

  const fallback = normalizeCustomerRecord({
    id: 'cust_add_2',
    name: 'عميل آخر',
    usageType: 'invalid-mode',
  });
  assert.ok(fallback);
  assert.equal(fallback.usageType, '');
  assert.equal(fallback.add, '');
  assert.equal(fallback.ipd, '');
});

test('applyCustomerDeliverySettlement settles remaining balance to خالص and updates stats revenue', () => {
  const unsettled: CustomerRecord = {
    id: 'c_settle',
    date: '2026-11-26T10:00:00Z',
    name: 'سالم فتحي',
    phone: '01012345678',
    frame: 'TR90',
    lens: 'Blue Cut',
    total: 1400,
    paid: 500,
    photo: '',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
    status: 2,
    hist: [1000, 2000, 3000],
    tok: 'settle1234',
    pickupDate: '2026-11-27',
    delivered: false,
  };

  const beforeStats = calculateOrderReadinessStats([unsettled]);
  assert.equal(beforeStats.totalCollected, 500);
  assert.equal(beforeStats.totalRemaining, 900);

  const settled = applyCustomerDeliverySettlement(unsettled, 9000);
  assert.equal(settled.delivered, true);
  assert.equal(settled.status, 4);
  assert.equal(settled.paid, 1400);
  assert.equal(calculateRemaining(settled.total, settled.paid), 0);

  const afterStats = calculateOrderReadinessStats([settled]);
  assert.equal(afterStats.totalCollected, 1400);
  assert.equal(afterStats.totalRemaining, 0);
});

test('repair normalization, search, WhatsApp ready dispatch, delivery settlement, and stats work together', () => {
  const rec = normalizeRepairRecord({
    id: 'rep 99',
    name: 'كامل حسن',
    phone: '01199887766',
    glassesType: 'شمبر معدن',
    weldingType: 'لحام ليزر',
    representativeName: 'أحمد المندوب',
    cost: 300,
    paid: 100,
    status: 4,
  });
  assert.ok(rec);
  assert.equal(rec.id, 'rep_99');
  assert.equal(calculateRemaining(rec.cost, rec.paid), 200);

  const trackUrl = buildRepairTrackingUrl('https://mido-optics.web.app', '/', rec.tok);
  assert.equal(trackUrl, `https://mido-optics.web.app/#rtrack-${rec.tok}`);

  const dispatch = buildRepairStageWhatsAppDispatch({
    repair: rec,
    trackingUrl: trackUrl,
    shopName: 'Mido Optics',
  });
  assert.equal(dispatch.isReadyNotification, true);
  assert.match(dispatch.message, /كامل حسن/);
  assert.match(dispatch.message, /لحام ليزر/);
  assert.match(dispatch.message, /200/);

  const filteredByWelding = filterRepairs([rec, ...SAMPLE_REPAIRS], 'ليزر');
  assert.ok(filteredByWelding.some((r) => r.id === rec.id));
  const filteredByRep = filterRepairs([rec], 'أحمد المندوب');
  assert.equal(filteredByRep.length, 1);

  const settled = applyRepairDeliverySettlement(rec, 12345);
  assert.equal(settled.delivered, true);
  assert.equal(settled.paid, 300);
  assert.equal(calculateRemaining(settled.cost, settled.paid), 0);

  const stats = calculateRepairStats([settled] as RepairRecord[]);
  assert.equal(stats.totalRepairs, 1);
  assert.equal(stats.deliveredCount, 1);
  assert.equal(stats.totalCollected, 300);
  assert.equal(stats.totalRemaining, 0);
});

test('buildSinglePagePdfFromJpeg supports 80mm thermal cashier roll format', () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdf = buildSinglePagePdfFromJpeg({
    jpegBytes: fakeJpeg,
    imageWidth: 576,
    imageHeight: 1120,
    paperFormat: 'thermal-80mm',
  });
  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.includes('/MediaBox [0 0 226.77'));
});

test('buildReceiptImageFilename generates clean PNG filenames for customers and repairs', () => {
  const custFile = buildReceiptImageFilename('customer', 'أحمد علي', 'cust_98765');
  assert.equal(custFile, 'receipt-أحمد_علي-98765.png');
  assert.ok(!custFile.endsWith('.pdf'));

  const repFile = buildReceiptImageFilename('repair', 'كريم', 'rep_12345');
  assert.equal(repFile, 'repair-receipt-كريم-12345.png');
});

test('buildReceiptShareSummary includes tracking link and totals for customers and repairs', () => {
  const custSummary = buildReceiptShareSummary({
    customer: {
      id: 'cust_abc12',
      date: '2026-11-26T10:00:00.000Z',
      name: 'سارة محمود',
      phone: '01001122334',
      frame: 'تيتانيوم',
      lens: 'بلو كت',
      total: 1200,
      paid: 700,
      photo: '',
      r: ['-1.50', '-', '-'],
      l: ['-1.25', '-', '-'],
      usageType: 'distance',
      status: 0,
      hist: [1],
      tok: 'tok99881',
      pickupDate: '',
      delivered: false,
    },
    shopName: 'Mido Optics',
    trackingUrl: 'https://mido-optics.web.app/#track-tok99881',
  });
  assert.match(custSummary, /سارة محمود/);
  assert.match(custSummary, /المتبقي: 500 جنيه/);
  assert.match(custSummary, /https:\/\/mido-optics\.web\.app\/#track-tok99881/);

  const repSummary = buildReceiptShareSummary({
    repair: {
      id: 'rep_xyz99',
      date: '2026-11-26T10:00:00.000Z',
      name: 'حسن طارق',
      phone: '01112233445',
      glassesType: 'معدن',
      weldingType: 'ليزر',
      representativeName: 'يوسف',
      cost: 200,
      paid: 200,
      notes: '',
      status: 0,
      hist: [1],
      tok: 'rtok1122',
      pickupDate: '',
      delivered: false,
    },
    shopName: 'Mido Optics',
    trackingUrl: 'https://mido-optics.web.app/#rtrack-rtok1122',
  });
  assert.match(repSummary, /حسن طارق/);
  assert.match(repSummary, /المتبقي: خالص/);
  assert.match(repSummary, /https:\/\/mido-optics\.web\.app\/#rtrack-rtok1122/);
});

test('normalizeWebProduct, sanitizeProductColors, sanitizeWebsiteUrl, and filterWebProducts support all 5 storefront categories and availability state', () => {
  assert.equal(normalizeWebProductCategory('medical_glasses'), 'medical_glasses');
  assert.equal(normalizeWebProductCategory('sunglasses'), 'sunglasses');
  assert.equal(normalizeWebProductCategory('lenses'), 'lenses');
  assert.equal(normalizeWebProductCategory('contact_lenses'), 'contact_lenses');
  assert.equal(normalizeWebProductCategory('accessories'), 'accessories');
  assert.equal(normalizeWebProductCategory('other'), 'medical_glasses');

  assert.deepEqual(sanitizeProductColors(['أسود', 'ذهبي', 'أسود', '  فضي  ']), [
    'أسود',
    'ذهبي',
    'فضي',
  ]);
  assert.deepEqual(sanitizeProductColors('أزرق، بني | شفاف'), ['أزرق', 'بني', 'شفاف']);

  assert.equal(sanitizeWebsiteUrl('https://mido-store.com/ '), 'https://mido-store.com/');
  assert.equal(sanitizeWebsiteUrl('javascript:alert(1)'), '');

  const normalized = normalizeWebProduct({
    id: 'wp item 1',
    name: 'نظارة تيتانيوم أصلية',
    category: 'medical_glasses',
    price: 1450,
    colors: ['أسود', 'ذهبي'],
    available: false,
    notes: 'إطار خفيف',
    createdAtMs: 1000,
    updatedAtMs: 2000,
  });
  assert.ok(normalized);
  assert.equal(normalized.id, 'wp_item_1');
  assert.equal(normalized.available, false);
  assert.deepEqual(normalized.colors, ['أسود', 'ذهبي']);

  const products: WebProduct[] = [
    normalized,
    {
      id: 'wp_sun_2',
      name: 'راي بان بولاريزد',
      category: 'sunglasses',
      price: 1900,
      colors: ['بني', 'هافان'],
      available: true,
      notes: 'حماية UV400',
      photo: '',
      createdAtMs: 2000,
      updatedAtMs: 3000,
    },
    {
      id: 'wp_acc_3',
      name: 'جراب جلد فاخر',
      category: 'accessories',
      price: 120,
      colors: ['أسود'],
      available: true,
      notes: '',
      photo: '',
      createdAtMs: 2500,
      updatedAtMs: 4000,
    },
  ];

  assert.equal(filterWebProducts(products, 'all', 'unavailable').length, 1);
  assert.equal(filterWebProducts(products, 'all', 'available').length, 2);
  assert.equal(filterWebProducts(products, 'sunglasses', 'all').length, 1);
  assert.equal(filterWebProducts(products, 'all', 'all', 'هافان')[0]?.id, 'wp_sun_2');
  assert.equal(filterWebProducts(products, 'all', 'all', '')[0]?.id, 'wp_acc_3');
});

test('mapWebProductToStorefrontProduct and mapWebProductToStorefrontLens produce valid storefront schemas including unavailable stock=0', () => {
  const unavailableGlasses: WebProduct = {
    id: 'wp_176400_med1',
    name: 'نظارة تيتانيوم دائرية',
    category: 'medical_glasses',
    price: 1350,
    colors: ['أسود', 'ذهبي'],
    available: false,
    notes: 'إطار خفيف الوزن',
    photo: '',
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };

  const mappedProd = mapWebProductToStorefrontProduct(unavailableGlasses);
  assert.equal(mappedProd.category, 'prescription');
  assert.equal(mappedProd.slug, buildStorefrontSlug('wp_176400_med1'));
  assert.equal(mappedProd.published, true);
  assert.equal(mappedProd.allowPreorder, false);
  assert.equal(mappedProd.variants.length, 2);
  assert.equal(mappedProd.variants[0].stock, 0);
  assert.equal(mappedProd.variants[0].colorHex, '#111827');
  assert.equal(mappedProd.variants[1].colorHex, '#c9a24b');

  const activeLens: WebProduct = {
    id: 'wp_lens_99',
    name: 'عدسات بلو كت ألماني',
    category: 'lenses',
    price: 550,
    colors: [],
    available: true,
    notes: 'حماية الشاشات • ضد الانعكاس',
    photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    createdAtMs: 1000,
    updatedAtMs: 2000,
  };
  const mappedLens = mapWebProductToStorefrontLens(activeLens);
  assert.equal(mappedLens.published, true);
  assert.equal(mappedLens.price, 550);
  assert.deepEqual(mappedLens.details, ['حماية الشاشات', 'ضد الانعكاس']);
  assert.ok(!mappedLens.imageUrl.startsWith('data:'));
});

test('normalizeWebOrder, filterWebOrders, and mapWebOrderToCustomerInput preserve storefront items and Rx specs', () => {
  const rawOrder = {
    orderCode: 'MDO-2045',
    invoiceNumber: 'INV-2045',
    orderType: 'standard',
    customerName: 'طارق جمال الدين',
    customerPhone: '01099881122',
    customerAddress: 'مدينة نصر، القاهرة',
    notes: 'التواصل قبل المندوب',
    items: [
      {
        id: 1,
        productId: 12,
        productSlug: 'titan-01',
        productName: 'نظارة تيتانيوم',
        category: 'prescription',
        colorName: 'أسود',
        colorHex: '#111827',
        framePrice: 950,
        lensName: 'Blue Cut 1.56',
        lensPrice: 450,
        quantity: 1,
      },
    ],
    prescription: {
      mode: 'manual',
      od: { sph: '-1.50', cyl: '-0.50', axis: '90', add: '+1.50' },
      os: { sph: '-1.75', cyl: '-0.25', axis: '85', add: '+1.50' },
      ipd: '63',
    },
    frameSubtotal: 950,
    lensSubtotal: 450,
    total: 1400,
    status: 'pending',
    createdAt: { seconds: 1764200000 },
  };

  const normalized = normalizeWebOrder(rawOrder, 'storefront_firebase');
  assert.ok(normalized);
  assert.equal(normalized.id, 'wo_MDO-2045');
  assert.equal(normalized.source, 'storefront_firebase');
  assert.equal(normalized.createdAtMs, 1764200000000);
  assert.equal(normalized.items.length, 1);
  assert.equal(normalized.prescription?.od.sph, '-1.50');

  const custInput = mapWebOrderToCustomerInput(normalized);
  assert.equal(custInput.name, 'طارق جمال الدين');
  assert.equal(custInput.phone, '01099881122');
  assert.equal(custInput.frame, 'نظارة تيتانيوم (أسود)');
  assert.equal(custInput.lens, 'Blue Cut 1.56');
  assert.equal(custInput.framePrice, 950);
  assert.equal(custInput.lensPrice, 450);
  assert.equal(custInput.total, 1400);
  assert.deepEqual(custInput.r, ['-1.50', '-0.50', '90']);
  assert.deepEqual(custInput.l, ['-1.75', '-0.25', '85']);
  assert.equal(custInput.add, '+1.50');
  assert.equal(custInput.ipd, '63');
  assert.equal(custInput.usageType, 'reading');

  const secondOrder: WebOrder = {
    ...normalized,
    id: 'wo_MDO-2046',
    orderCode: 'MDO-2046',
    customerName: 'نهى السيد',
    status: 'confirmed',
    createdAtMs: 1764300000000,
  };

  assert.equal(filterWebOrders([normalized, secondOrder], 'pending').length, 1);
  assert.equal(filterWebOrders([normalized, secondOrder], 'all', 'نهى')[0]?.orderCode, 'MDO-2046');
  assert.equal(filterWebOrders([normalized, secondOrder], 'all', '')[0]?.orderCode, 'MDO-2046');
});

test('formatSyncRelativeAge formats Arabic relative sync timestamps across seconds, minutes, hours, and days', () => {
  const now = 1_764_000_000_000;
  assert.equal(formatSyncRelativeAge(0, now), 'غير معروف');
  assert.equal(formatSyncRelativeAge(now - 5_000, now), 'الآن');
  assert.equal(formatSyncRelativeAge(now - 30_000, now), 'منذ 30 ثانية');
  assert.equal(formatSyncRelativeAge(now - 60_000, now), 'منذ دقيقة');
  assert.equal(formatSyncRelativeAge(now - 5 * 60_000, now), 'منذ 5 دقائق');
  assert.equal(formatSyncRelativeAge(now - 3_600_000, now), 'منذ ساعة');
  assert.equal(formatSyncRelativeAge(now - 2 * 86_400_000, now), 'منذ يومين');
});

test('classifyFirestoreSyncError identifies unverified email, permission-denied, offline, and invalid-argument failures', () => {
  const unverified = classifyFirestoreSyncError({ code: 'permission-denied', message: 'Missing permissions' }, false);
  assert.equal(unverified.code, 'permission-denied');
  assert.match(unverified.diagnosis, /emailVerified = false/);

  const denied = classifyFirestoreSyncError(
    new Error(JSON.stringify({ error: 'Missing or insufficient permissions.' })),
    true
  );
  assert.equal(denied.code, 'permission-denied');
  assert.match(denied.diagnosis, /Firestore Rules/);

  const offline = classifyFirestoreSyncError({ message: 'Failed to get document because the client is offline.' }, true);
  assert.equal(offline.code, 'unavailable');
  assert.match(offline.diagnosis, /محلياً/);

  const tooLarge = classifyFirestoreSyncError({ code: 'invalid-argument', message: 'exceeds the maximum size' }, true);
  assert.equal(tooLarge.code, 'invalid-argument');
  assert.match(tooLarge.diagnosis, /حجم الصورة/);

  const quota = classifyFirestoreSyncError({ code: 'resource-exhausted', message: 'Quota limit exceeded.' }, true);
  assert.equal(quota.code, 'resource-exhausted');
  assert.match(quota.diagnosis, /الحصة اليومية/);
});

test('sanitizeBirthday, isBirthdayToday, collectTodaysBirthdays, and buildBirthdayWhatsAppDispatch handle birthdays cleanly', () => {
  assert.equal(sanitizeBirthday('1994-12-05'), '1994-12-05');
  assert.equal(sanitizeBirthday('2025-02-30'), '');
  assert.equal(sanitizeBirthday('not-a-date'), '');

  const normalizedWithBday = normalizeCustomerRecord({
    id: 'cust_bday_1',
    name: 'كريم عادل',
    phone: '01099887766',
    birthday: '1995-12-05',
  });
  assert.ok(normalizedWithBday);
  assert.equal(normalizedWithBday.birthday, '1995-12-05');

  const todayRef = new Date(2026, 11, 5, 10, 0, 0); // 2026-12-05
  assert.equal(isBirthdayToday('1995-12-05', todayRef), true);
  assert.equal(isBirthdayToday('1995-12-06', todayRef), false);
  // Leap-day birthday celebrated on Feb 28 in non-leap year 2026
  assert.equal(isBirthdayToday('2000-02-29', new Date(2026, 1, 28, 9, 0, 0)), true);
  assert.equal(isBirthdayToday('2000-02-29', new Date(2024, 1, 28, 9, 0, 0)), false);

  const pastDeliveredBirthday: CustomerRecord = {
    ...normalizedWithBday,
    id: 'cust_bday_delivered',
    name: 'ليلى حسن',
    phone: '01112223334',
    birthday: '1990-12-05',
    delivered: true,
  };
  const otherDayCustomer: CustomerRecord = {
    ...normalizedWithBday,
    id: 'cust_bday_other',
    name: 'محمود',
    birthday: '1992-05-10',
    delivered: false,
  };

  const matched = collectTodaysBirthdays(
    [normalizedWithBday, pastDeliveredBirthday, otherDayCustomer],
    todayRef
  );
  assert.equal(matched.length, 2);
  assert.deepEqual(
    matched.map((c) => c.id),
    ['cust_bday_1', 'cust_bday_delivered']
  );

  const customMsg = renderBirthdayWhatsAppMessage({
    template: 'عيد ميلاد سعيد يا {name} — خصم خاص لك من {shop}!',
    customer: pastDeliveredBirthday,
    shopName: 'Mido Optics',
  });
  assert.equal(customMsg, 'عيد ميلاد سعيد يا ليلى حسن — خصم خاص لك من Mido Optics!');

  const dispatch = buildBirthdayWhatsAppDispatch({
    customer: pastDeliveredBirthday,
    template: 'عيد ميلاد سعيد يا {name} من {shop}',
    shopName: 'Mido Optics',
  });
  assert.ok(dispatch.waUrl.startsWith('https://wa.me/201112223334?text='));
  assert.ok(decodeURIComponent(dispatch.waUrl).includes('ليلى حسن'));
  assert.ok(dispatch.smsUrl.startsWith('sms:+201112223334?body='));
});

test('custom readyWaTemplate, feedbackWaTemplate, feedback normalization, and adjustment summary work end to end', () => {
  const readyCustomer = {
    name: 'سيف الدين',
    phone: '01099887766',
    frame: 'Carrera Gold',
    lens: 'Crizal',
    total: 2000,
    paid: 1500,
    status: 4,
  };
  const trackingUrl = 'https://mido-optics.web.app/#track-tokready99';

  const customReadyMsg = renderReadyPickupMessage({
    template: 'يا {name} نظارتك ({frame}) جاهزة في {shop}! الباقي {rest} ج — الرابط {link}',
    customer: readyCustomer,
    trackingUrl,
    shopName: 'Mido Pro',
  });
  assert.equal(
    customReadyMsg,
    'يا سيف الدين نظارتك (Carrera Gold) جاهزة في Mido Pro! الباقي 500 ج — الرابط https://mido-optics.web.app/#track-tokready99'
  );

  const stage4Custom = buildStageWhatsAppDispatch({
    customer: readyCustomer,
    trackingUrl,
    readyTemplate: 'أهلاً {name}، تعال استلم نظارتك من {shop}',
    shopName: 'Mido Pro',
  });
  assert.equal(stage4Custom.isReadyNotification, true);
  assert.ok(decodeURIComponent(stage4Custom.waUrl).includes('أهلاً سيف الدين، تعال استلم نظارتك من Mido Pro'));

  const directCustomWa = buildWhatsAppUrl({
    customer: readyCustomer,
    trackingUrl,
    readyTemplate: 'استلم نظارتك يا {name} من {shop}',
    shopName: 'Mido Pro',
  });
  assert.ok(decodeURIComponent(directCustomWa).includes('استلم نظارتك يا سيف الدين من Mido Pro'));

  const feedbackMsg = renderFeedbackWhatsAppMessage({
    template: 'شكراً يا {name} على ثقتك في {shop}، قيّم {frame} عبر {link}',
    customer: readyCustomer,
    trackingUrl,
    shopName: 'Mido Pro',
  });
  assert.equal(
    feedbackMsg,
    `شكراً يا سيف الدين على ثقتك في Mido Pro، قيّم Carrera Gold عبر ${trackingUrl}`
  );

  const feedbackDispatch = buildFeedbackWhatsAppDispatch({
    customer: readyCustomer,
    trackingUrl,
    template: 'قيّم تجربتك يا {name}: {link}',
    shopName: 'Mido Pro',
  });
  assert.ok(feedbackDispatch.waUrl.startsWith('https://wa.me/201099887766?text='));
  assert.ok(feedbackDispatch.smsUrl.startsWith('sms:+201099887766?body='));
  assert.ok(decodeURIComponent(feedbackDispatch.waUrl).includes(trackingUrl));

  assert.equal(sanitizeFeedbackRating(7), 5);
  assert.equal(sanitizeFeedbackRating(0), 5);
  assert.equal(sanitizeFeedbackRating(3.6), 4);
  assert.equal(normalizeAdjustmentStatus('pending', false), 'none');
  assert.equal(normalizeAdjustmentStatus('resolved', true), 'resolved');
  assert.equal(normalizeAdjustmentStatus('other', true), 'pending');

  const fbPending = normalizeOrderFeedbackRecord({
    tok: 'tokready99',
    customerId: 'c_1',
    customerName: 'سيف الدين',
    serviceRating: 4,
    glassesRating: 5,
    needsAdjustment: true,
    adjustmentDetails: 'ضبط استقامة الشمبر',
    adjustmentStatus: 'pending',
    comment: 'عدسات ممتازة',
  });
  const fbResolved = normalizeOrderFeedbackRecord({
    tok: 'tokdone888',
    customerId: 'c_2',
    customerName: 'مريم',
    serviceRating: 5,
    glassesRating: 5,
    needsAdjustment: true,
    adjustmentDetails: 'مخدات الأنف',
    adjustmentStatus: 'resolved',
  });
  assert.ok(fbPending);
  assert.ok(fbResolved);
  assert.equal(normalizeOrderFeedbackRecord({ tok: 'short' }), null);

  const summary = summarizeOrderFeedbacks([fbPending, fbResolved]);
  assert.equal(summary.totalCount, 2);
  assert.equal(summary.avgServiceRating, 4.5);
  assert.equal(summary.avgGlassesRating, 5);
  assert.equal(summary.pendingAdjustmentCount, 1);
  assert.equal(summary.resolvedAdjustmentCount, 1);
});

test('countUnreadOrPendingFeedbacks, filterOrderFeedbacks, and buildReviewReplyWhatsAppUrl support Reviews inbox workflows', () => {
  const fbOldResolved = normalizeOrderFeedbackRecord({
    tok: 'tokold0001',
    customerId: 'c_old',
    customerName: 'طارق علي',
    serviceRating: 5,
    glassesRating: 5,
    needsAdjustment: true,
    adjustmentDetails: 'ضبط الأذرع',
    adjustmentStatus: 'resolved',
    comment: 'ممتاز جداً',
    submittedAtMs: 1_000_000,
  });
  const fbNewMessage = normalizeOrderFeedbackRecord({
    tok: 'toknew0002',
    customerId: 'c_new',
    customerName: 'منى عادل',
    serviceRating: 3,
    glassesRating: 4,
    needsAdjustment: false,
    comment: 'التعامل راقٍ وسريع',
    submittedAtMs: 3_000_000,
  });
  const fbOldPending = normalizeOrderFeedbackRecord({
    tok: 'tokpend003',
    customerId: 'c_pend',
    customerName: 'حسن كريم',
    serviceRating: 4,
    glassesRating: 3,
    needsAdjustment: true,
    adjustmentDetails: 'تعديل مخدات الأنف',
    adjustmentStatus: 'pending',
    comment: 'تحتاج ضبط بسيط',
    submittedAtMs: 1_500_000,
  });
  assert.ok(fbOldResolved && fbNewMessage && fbOldPending);

  const list = [fbOldResolved, fbNewMessage, fbOldPending];
  const lastSeenAtMs = 2_000_000;

  // fbNewMessage is unread (3M > 2M), fbOldPending has pending adjustment -> 2
  assert.equal(countUnreadOrPendingFeedbacks(list, lastSeenAtMs), 2);

  // Sorted newest first
  assert.deepEqual(
    filterOrderFeedbacks(list, 'all', '', lastSeenAtMs).map((f) => f.tok),
    ['toknew0002', 'tokpend003', 'tokold0001']
  );

  // Unread or pending adjustment
  assert.deepEqual(
    filterOrderFeedbacks(list, 'unread', '', lastSeenAtMs).map((f) => f.tok),
    ['toknew0002', 'tokpend003']
  );

  // Needs adjustment filter
  assert.deepEqual(
    filterOrderFeedbacks(list, 'needs_adjustment', '', lastSeenAtMs).map((f) => f.tok),
    ['tokpend003']
  );

  // Top rated filter (>= 4 on both ratings)
  assert.deepEqual(
    filterOrderFeedbacks(list, 'top_rated', '', lastSeenAtMs).map((f) => f.tok),
    ['tokold0001']
  );

  // Search by customer comment / adjustment details
  assert.deepEqual(
    filterOrderFeedbacks(list, 'all', 'مخدات الأنف', lastSeenAtMs).map((f) => f.tok),
    ['tokpend003']
  );

  const adjReplyUrl = buildReviewReplyWhatsAppUrl({
    customerName: 'حسن كريم',
    phone: '01012345678',
    needsAdjustment: true,
    shopName: 'Mido Pro',
  });
  assert.ok(adjReplyUrl.startsWith('https://wa.me/201012345678?text='));
  assert.ok(decodeURIComponent(adjReplyUrl).includes('لتنسيق الضبط المطلوب'));

  const thankReplyUrl = buildReviewReplyWhatsAppUrl({
    customerName: 'طارق علي',
    phone: '01099998888',
    needsAdjustment: false,
    shopName: 'Mido Pro',
  });
  assert.ok(decodeURIComponent(thankReplyUrl).includes('شكراً جزيلاً لتقييمك الرائع'));
});

test('resolveCustomerTrackingUrl restores #track-<tok> format on https://mido-rho.vercel.app and upgrades legacy portal URLs', () => {
  const customer = normalizeCustomerRecord({
    id: 'cust_sync_101',
    name: 'رامي نبيل',
    phone: '01055556666',
    frame: 'Ray-Ban Clubmaster',
    lens: 'Blue Cut 1.61',
    total: 2200,
    paid: 1200,
    status: 2,
    tok: 'ab12cd34ef',
    trackingPin: '4829',
  });
  assert.ok(customer);
  assert.equal(customer.trackingPin, '4829');

  // Invalid PINs are stripped cleanly on normalization
  const invalidPinCustomer = normalizeCustomerRecord({
    id: 'cust_sync_badpin',
    name: 'عميل آخر',
    trackingPin: '12!',
  });
  assert.ok(invalidPinCustomer);
  assert.equal(invalidPinCustomer.trackingPin, undefined);

  // Legacy Vercel portal URL automatically upgrades to https://mido-rho.vercel.app/#track-<tok>
  const upgradedHashUrl = resolveCustomerTrackingUrl({
    origin: 'https://mido-optics.web.app',
    pathname: '/',
    customer,
    publicBaseUrl: 'https://custom-store.web.app',
    trackingPortalUrl: 'https://mido-optics-servies-czf492mtx-ahmed-b7cd.vercel.app/',
  });
  assert.equal(
    upgradedHashUrl,
    'https://mido-rho.vercel.app/#track-ab12cd34ef'
  );

  // Custom portal URL uses hash #track-<tok>
  const customPortalUrl = resolveCustomerTrackingUrl({
    origin: 'https://mido-optics.web.app',
    pathname: '/',
    customer,
    trackingPortalUrl: 'https://mido-rho.vercel.app/',
  });
  assert.equal(customPortalUrl, 'https://mido-rho.vercel.app/#track-ab12cd34ef');

  // When trackingPortalUrl is unset, uses publicBaseUrl or defaults to https://mido-rho.vercel.app/#track-<tok>
  const customFallbackUrl = resolveCustomerTrackingUrl({
    origin: 'https://mido-optics.web.app',
    pathname: '/',
    customer,
    publicBaseUrl: 'https://custom-store.web.app',
    trackingPortalUrl: '',
  });
  assert.equal(customFallbackUrl, 'https://custom-store.web.app/#track-ab12cd34ef');

  const defaultHashUrl = resolveCustomerTrackingUrl({
    origin: 'https://mido-optics.web.app',
    pathname: '/',
    customer,
  });
  assert.equal(defaultHashUrl, 'https://mido-rho.vercel.app/#track-ab12cd34ef');

  // Default templates include frame, lens, remaining balance, and direct #track-<tok> link without code/PIN lines
  const defaultMsg = renderWhatsAppMessage({
    customer,
    trackingUrl: defaultHashUrl,
    shopName: 'Mido Optics',
  });
  assert.match(defaultMsg, /Ray-Ban Clubmaster/);
  assert.match(defaultMsg, /Blue Cut 1\.61/);
  assert.match(defaultMsg, /1000/);
  assert.ok(defaultMsg.includes('https://mido-rho.vercel.app/#track-ab12cd34ef'));
  assert.equal(defaultMsg.includes('رمز الطلب'), false);
  assert.equal(defaultMsg.includes('رمز الدخول'), false);

  const readyMsg = renderReadyPickupMessage({
    customer,
    trackingUrl: defaultHashUrl,
    shopName: 'Mido Optics',
  });
  assert.ok(readyMsg.includes('https://mido-rho.vercel.app/#track-ab12cd34ef'));
  assert.equal(readyMsg.includes('رمز الطلب'), false);
  assert.equal(readyMsg.includes('رمز الدخول'), false);

  // Receipt share summary carries direct #track-<tok> link without code/PIN lines
  const summary = buildReceiptShareSummary({
    customer,
    shopName: 'Mido Optics',
    trackingUrl: defaultHashUrl,
  });
  assert.ok(summary.includes('https://mido-rho.vercel.app/#track-ab12cd34ef'));
  assert.equal(summary.includes('رمز الطلب'), false);
  assert.equal(summary.includes('رمز الدخول'), false);
});

test('3-mode glasses usage types store separate distance & reading Rx and summarize multi-glasses invoices', () => {
  assert.equal(normalizeUsageType('distance'), 'distance');
  assert.equal(normalizeUsageType('reading'), 'reading');
  assert.equal(normalizeUsageType('distance_reading'), 'distance_reading');
  assert.equal(normalizeUsageType('invalid_mode'), '');

  const normalized = normalizeCustomerRecord({
    id: 'cust_dr_multi',
    name: 'طارق فؤاد',
    phone: '01055443322',
    frame: 'Mont Blanc + Silhouette',
    lens: 'Blue Cut + Reading 1.56',
    framePrice: 1800,
    lensPrice: 900,
    total: 2700,
    paid: 1700,
    usageType: 'distance_reading',
    r: ['-1.25', '-0.50', '90'],
    l: ['-1.50', '-0.25', '85'],
    readingR: ['+1.25', '-0.50', '90'],
    readingL: ['+1.00', '-0.25', '85'],
    customerProfileId: 'cp_tarek_1',
    familyId: 'fam_tarek',
    familyRole: 'father',
    glassesItems: [
      {
        id: 'gl_1',
        frame: 'Mont Blanc',
        lens: 'Blue Cut',
        framePrice: 1100,
        lensPrice: 500,
        usageType: 'distance',
        r: ['-1.25', '-0.50', '90'],
        l: ['-1.50', '-0.25', '85'],
      },
      {
        id: 'gl_2',
        frame: 'Silhouette',
        lens: 'Reading 1.56',
        framePrice: 700,
        lensPrice: 400,
        usageType: 'reading',
        r: ['+1.25', '-0.50', '90'],
        l: ['+1.00', '-0.25', '85'],
      },
    ],
  });

  assert.ok(normalized);
  assert.equal(normalized.usageType, 'distance_reading');
  assert.deepEqual(normalized.readingR, ['+1.25', '-0.50', '90']);
  assert.deepEqual(normalized.readingL, ['+1.00', '-0.25', '85']);
  assert.equal(normalized.customerProfileId, 'cp_tarek_1');
  assert.equal(normalized.familyId, 'fam_tarek');
  assert.equal(normalized.familyRole, 'father');
  assert.equal(normalized.glassesItems?.length, 2);

  const summary = summarizeGlassesItems(normalized.glassesItems!);
  assert.equal(summary.framePrice, 1800);
  assert.equal(summary.lensPrice, 900);
  assert.equal(summary.usageType, 'distance_reading');
  assert.match(summary.frame, /Mont Blanc \+ Silhouette/);

  const shareText = buildReceiptShareSummary({
    customer: normalized,
    shopName: 'Mido Optics',
    trackingUrl: 'https://mido-optics.web.app/#track-12345678',
  });
  assert.match(shareText, /مسافات وقراءة/);
  assert.match(shareText, /1\. Mont Blanc/);
  assert.match(shareText, /2\. Silhouette/);
});













test('customer backup import accepts legacy arrays and wrapped customer backups', () => {
  const customer = { id: 'c1', name: 'عميل تجريبي' };
  assert.deepEqual(extractCustomerBackupRecords([customer]), [customer]);
  assert.deepEqual(extractCustomerBackupRecords({ customers: [customer] }), [customer]);
  assert.deepEqual(extractCustomerBackupRecords({ data: { customers: [customer] } }), [customer]);
  assert.deepEqual(extractCustomerBackupRecords({ backup: { payload: { clients: [customer] } } }), [customer]);
  assert.equal(extractCustomerBackupRecords({ models: [customer] }), null);
  assert.equal(extractCustomerBackupRecords({ customers: 'invalid' }), null);
  assert.deepEqual(prepareCustomerBackupRecords([{ customerName: 'عميل قديم', phoneNumber: '0100', stage: 2 }]), [
    { customerName: 'عميل قديم', phoneNumber: '0100', stage: 2, id: undefined, name: 'عميل قديم', phone: '0100', frame: undefined, lens: undefined, date: undefined, status: 2, hist: undefined, tok: undefined, pickupDate: undefined, delivered: undefined },
  ]);
});

test('backup parsing strips UTF-8 BOM and extracts wrapped repair and inventory backups', () => {
  const repair = { id: 'rep_1', name: 'عميل تصليح' };
  const bomJson = `\uFEFF${JSON.stringify({ data: { repairs: [repair] } })}`;
  const parsed = parseBackupJsonText(bomJson);
  assert.deepEqual(extractRepairBackupRecords(parsed), [repair]);
  assert.deepEqual(extractRepairBackupRecords([repair]), [repair]);
  assert.equal(extractRepairBackupRecords({ customers: [repair] }), null);

  const invJson = `\uFEFF${JSON.stringify({
    version: 1,
    exportedAtMs: 1700000000000,
    categories: [{ id: 'cat_1', name: 'Frames', nameAr: 'إطارات', status: 'active' }],
    models: [{ id: 'mod_1', sku: 'RB1', name: 'RayBan', status: 'active' }],
    variants: [{ id: 'var_1', modelId: 'mod_1', colorName: 'Black', qty: 3, price: 500, barcode: '123456', status: 'active' }],
  })}`;
  const inv = parseInventoryBackupPayload(invJson);
  assert.ok(inv);
  assert.equal(inv.models.length, 1);
  assert.equal(inv.variants.length, 1);
});
