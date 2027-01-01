import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLensBadgeText,
  getLensDisplaySheetName,
  getSignedLensPowers,
  computeLensQrStatusCounts,
  getLensQrStatusInfo,
  lensItemToPrintableLabel,
  markLensQrItemsGenerated,
  normalizeLensQrLabelSettings,
  sortLensQrItemsByCyl,
} from './lensQrLabels';
import { buildLensQRPayload } from './inventory/barcode';
import { resolveLabelQrPayload } from '../../inventory/lib/labelPdf';

test('getSignedLensPowers applies minus, plus, and mix signs without touching plano', () => {
  assert.deepEqual(
    getSignedLensPowers({ sheetId: 'minus', sheetName: '(-) B-N', sph: '1.25', cyl: '0.50' }),
    { sph: '-1.25', cyl: '-0.50' }
  );
  assert.deepEqual(
    getSignedLensPowers({ sheetId: 'plus', sheetName: '(+) B-N', sph: '2.00', cyl: '0.75' }),
    { sph: '+2.00', cyl: '+0.75' }
  );
  assert.deepEqual(
    getSignedLensPowers({ sheetId: 'mix', sheetName: 'Mix', sph: '1.50', cyl: '1.00' }),
    { sph: '+1.50', cyl: '-1.00' }
  );
  assert.deepEqual(
    getSignedLensPowers({ sheetId: 'minus', sheetName: '(-) B-N', sph: 'plano', cyl: '0.25' }),
    { sph: 'plano', cyl: '-0.25' }
  );
});

test('formatLensBadgeText formats a single compact row with no SPH/CYL text', () => {
  assert.equal(
    formatLensBadgeText({ sheetId: 'minus', sheetName: '(-) B-N', sph: '1.25', cyl: '0.50' }),
    '-1.25 / -0.50'
  );
  assert.equal(
    formatLensBadgeText({ sheetId: 'plus', sheetName: '(+) B-N', sph: 'plano', cyl: '1.00' }),
    'plano / +1.00'
  );
});

test('getLensDisplaySheetName removes -B.N/B-N noise cleanly', () => {
  assert.equal(getLensDisplaySheetName('minus', '(-) B-N'), 'عدسات (-)');
  assert.equal(getLensDisplaySheetName('plus', '(+) B-N'), 'عدسات (+)');
  assert.equal(getLensDisplaySheetName('mix', 'Mix'), 'عدسات Mix');
  assert.equal(getLensDisplaySheetName('blue_cut', 'Blue Cut -B.N'), 'Blue Cut');
});

test('lensItemToPrintableLabel preserves exact QR JSON payload and hides raw JSON code text', () => {
  const item = {
    key: 'minus|1.25|0.50',
    sheetId: 'minus' as const,
    sheetName: '(-) B-N',
    sph: '1.25',
    cyl: '0.50',
    qty: 6,
  };
  const label = lensItemToPrintableLabel(item, 3);
  const expectedPayload = buildLensQRPayload('minus', '1.25', '0.50', '(-) B-N');

  assert.equal(label.qrPayload, expectedPayload);
  assert.equal(resolveLabelQrPayload(label), expectedPayload);
  assert.equal(label.badgeText, '-1.25 / -0.50');
  assert.equal(label.hideCodeText, true);
  assert.equal(label.brand, 'عدسات (-)');
  assert.equal(label.copies, 3);
  assert.deepEqual(label.lensCard, {
    sheetTitle: '(-) B-N',
    sheetSubtitle: '',
    sphValue: '-1.25',
    cylValue: '-0.50',
  });

  const plusLabel = lensItemToPrintableLabel({
    key: 'plus|2.00|0.50',
    sheetId: 'plus',
    sheetName: '(+) B-N',
    sph: '2.00',
    cyl: '0.50',
    qty: 4,
  });
  assert.deepEqual(plusLabel.lensCard, {
    sheetTitle: '(+) B-N',
    sheetSubtitle: '',
    sphValue: '+2.00',
    cylValue: '+0.50',
  });

  const mixLabel = lensItemToPrintableLabel({
    key: 'mix|1.00|1.75',
    sheetId: 'mix',
    sheetName: 'Mix',
    sph: '1.00',
    cyl: '1.75',
    qty: 2,
  });
  assert.deepEqual(mixLabel.lensCard, {
    sheetTitle: 'Mix',
    sheetSubtitle: '',
    sphValue: '+1.00',
    cylValue: '-1.75',
  });
});

test('normalizeLensQrLabelSettings clamps invalid values safely', () => {
  const normalized = normalizeLensQrLabelSettings({
    labelPreset: 'thermal_50x30',
    labelWidthMm: 999,
    labelHeightMm: 2,
    footerStyle: 'monogram',
    themeId: 'classic_gold',
    qrConfig: { qrSizeMm: 22, borderInsetMm: 1, textScalePct: 110 },
  });
  assert.equal(normalized.labelPreset, 'thermal_50x30');
  assert.equal(normalized.labelWidthMm, 200);
  assert.equal(normalized.labelHeightMm, 12);
  assert.equal(normalized.footerStyle, 'monogram');
  assert.equal(normalized.themeId, 'classic_gold');
  assert.equal(normalized.qrConfig.qrSizeMm, 22);
});

test('sortLensQrItemsByCyl groups by sheet, then CYL ascending (plano first), then SPH ascending', () => {
  const input = [
    { key: 'm|2.00|1.00', sheetId: 'minus' as const, sheetName: '-B.N', sph: '2.00', cyl: '1.00', qty: 2 },
    { key: 'p|1.00|0.25', sheetId: 'plus' as const, sheetName: '+B.N', sph: '1.00', cyl: '0.25', qty: 1 },
    { key: 'm|1.00|plano', sheetId: 'minus' as const, sheetName: '-B.N', sph: '1.00', cyl: 'plano', qty: 3 },
    { key: 'm|0.50|1.00', sheetId: 'minus' as const, sheetName: '-B.N', sph: '0.50', cyl: '1.00', qty: 1 },
    { key: 'm|plano|0.50', sheetId: 'minus' as const, sheetName: '-B.N', sph: 'plano', cyl: '0.50', qty: 4 },
    { key: 'm|1.50|0.50', sheetId: 'minus' as const, sheetName: '-B.N', sph: '1.50', cyl: '0.50', qty: 2 },
    { key: 'm|0.25|0.00', sheetId: 'minus' as const, sheetName: '-B.N', sph: '0.25', cyl: '0.00', qty: 1 },
  ];

  const sorted = sortLensQrItemsByCyl(input, ['minus', 'plus']);
  assert.deepEqual(
    sorted.map((x) => `${x.sheetId}:${x.cyl}:${x.sph}`),
    [
      'minus:0.00:0.25',
      'minus:plano:1.00',
      'minus:0.50:plano',
      'minus:0.50:1.50',
      'minus:1.00:0.50',
      'minus:1.00:2.00',
      'plus:0.25:1.00',
    ]
  );
  // Original array must not be mutated
  assert.equal(input[0].key, 'm|2.00|1.00');
});

test('lens QR registry tracks pending, generated, renamed, and restocked items accurately', () => {
  const a = { key: 'minus|1.00|0.50', sheetId: 'minus' as const, sheetName: '-B.N', sph: '1.00', cyl: '0.50', qty: 3 };
  const b = { key: 'plus|2.00|0.25', sheetId: 'plus' as const, sheetName: '+B.N', sph: '2.00', cyl: '0.25', qty: 2 };
  const c = { key: 'custom1|0.50|0.25', sheetId: 'custom1' as const, sheetName: 'Blue Cut', sph: '0.50', cyl: '0.25', qty: 5 };

  // Initially all are pending (new)
  assert.deepEqual(computeLensQrStatusCounts([a, b, c], {}), {
    total: 3,
    pending: 3,
    outdated: 0,
    needsQr: 3,
    generated: 0,
  });

  // Mark a & b generated
  const reg = markLensQrItemsGenerated({}, [a, b], 1_700_000_000_000);
  assert.deepEqual(getLensQrStatusInfo(a, reg), { status: 'generated', addedQty: 0 });
  // Decreasing stock after sale stays generated (no wasted reprint)
  assert.deepEqual(getLensQrStatusInfo({ ...a, qty: 2 }, reg), { status: 'generated', addedQty: 0 });
  // Increasing stock marks outdated with exact addedQty delta
  assert.deepEqual(getLensQrStatusInfo({ ...a, qty: 6 }, reg), { status: 'outdated', addedQty: 3 });
  // Renaming sheet marks outdated
  assert.deepEqual(getLensQrStatusInfo({ ...b, sheetName: '(+) B-N' }, reg), { status: 'outdated', addedQty: 0 });
  // Newly added custom page item stays pending
  assert.deepEqual(getLensQrStatusInfo(c, reg), { status: 'pending', addedQty: 5 });

  assert.deepEqual(computeLensQrStatusCounts([{ ...a, qty: 6 }, b, c], reg), {
    total: 3,
    pending: 1,
    outdated: 1,
    needsQr: 2,
    generated: 1,
  });
});
