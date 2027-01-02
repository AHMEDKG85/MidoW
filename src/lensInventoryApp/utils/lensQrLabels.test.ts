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
  resolveLensQrBgUrl,
  sortLensQrItemsByCyl,
} from './lensQrLabels';
import { DEFAULT_LENS_QR_BG_URL } from '../../inventory/lib/labelPdf';
import { buildLensQRPayload } from './inventory/barcode';
import { computeA4GridLayout, resolveLabelQrPayload } from '../../inventory/lib/labelPdf';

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

test('maxDensity A4 packing fits significantly more lens QR stickers with zero overlap', () => {
  // Default frames layout stays unchanged (40x26 -> 36/sheet, 40x60 -> 16/sheet)
  assert.equal(computeA4GridLayout(40, 40, 26).perPage, 36);
  assert.equal(computeA4GridLayout(40, 40, 60).perPage, 16);

  // Max-density packing maximizes every common sticker size
  const cases: Array<[number, number, number]> = [
    [40, 60, 23], // 5x4 upright + 3 rotated strip = 23 (vs 16)
    [40, 50, 29], // 5x5 upright + 4 rotated strip = 29 (vs 20)
    [40, 40, 35], // 5x7 = 35 (vs 24)
    [40, 26, 55], // 5x11 = 55 (vs 36)
    [50, 30, 36], // 4x9 = 36
  ];

  for (const [w, h, expectedMin] of cases) {
    const packed = computeA4GridLayout(expectedMin + 2, w, h, { maxDensity: true });
    assert.ok(
      packed.perPage >= expectedMin,
      `Expected ${w}x${h} maxDensity >= ${expectedMin}, got ${packed.perPage}`
    );
    const page0 = packed.placements.filter((p) => p.pageIndex === 0);
    assert.equal(page0.length, packed.perPage);
    for (let i = 0; i < page0.length; i++) {
      const a = page0[i];
      assert.ok(a.xMm >= 0 && a.xMm + a.widthMm <= 210 + 0.01, `${w}x${h} slot ${i} X out of bounds`);
      assert.ok(a.yMm >= 0 && a.yMm + a.heightMm <= 297 + 0.01, `${w}x${h} slot ${i} Y out of bounds`);
      for (let j = i + 1; j < page0.length; j++) {
        const b = page0[j];
        const overlapsX = a.xMm < b.xMm + b.widthMm - 0.01 && a.xMm + a.widthMm > b.xMm + 0.01;
        const overlapsY = a.yMm < b.yMm + b.heightMm - 0.01 && a.yMm + a.heightMm > b.yMm + 0.01;
        assert.equal(
          overlapsX && overlapsY,
          false,
          `${w}x${h} slots ${i} and ${j} overlap`
        );
      }
    }
  }
});

test('lens QR background settings resolve Bluenano default, none, and custom data URLs safely', () => {
  const def = normalizeLensQrLabelSettings(null);
  assert.equal(def.bgMode, 'bluenano');
  assert.equal(def.customBgDataUrl, null);
  assert.equal(resolveLensQrBgUrl(def), DEFAULT_LENS_QR_BG_URL);

  const none = normalizeLensQrLabelSettings({ bgMode: 'none' });
  assert.equal(none.bgMode, 'none');
  assert.equal(resolveLensQrBgUrl(none), null);

  const badCustom = normalizeLensQrLabelSettings({
    bgMode: 'custom',
    customBgDataUrl: 'javascript:alert(1)',
  });
  assert.equal(badCustom.bgMode, 'bluenano');
  assert.equal(badCustom.customBgDataUrl, null);
  assert.equal(resolveLensQrBgUrl(badCustom), DEFAULT_LENS_QR_BG_URL);

  const goodCustom = normalizeLensQrLabelSettings({
    bgMode: 'custom',
    customBgDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  });
  assert.equal(goodCustom.bgMode, 'custom');
  assert.equal(resolveLensQrBgUrl(goodCustom), 'data:image/png;base64,iVBORw0KGgo=');

  const withBg = lensItemToPrintableLabel(
    { key: 'mix|1|1.75', sheetId: 'mix', sheetName: 'Mix', sph: '1.00', cyl: '1.75', qty: 2 },
    1,
    DEFAULT_LENS_QR_BG_URL
  );
  assert.equal(withBg.lensCard?.backgroundImageUrl, DEFAULT_LENS_QR_BG_URL);
});

