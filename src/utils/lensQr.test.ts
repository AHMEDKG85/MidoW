import test from 'node:test';
import assert from 'node:assert/strict';
import { LensInventorySnapshot } from '../types/optics';
import { mergeScannedLensTypeName, resolveScannedLensCode } from './lensQr';

function createSampleSnapshot(): LensInventorySnapshot {
  return {
    sheets: {
      minus: {
        id: 'minus',
        name: '(-) B-N',
        rows: ['plano', '0.50', '1.25', '2.00'],
        cols: ['plano', '0.25', '0.50'],
        q: {
          '1.25|0.50': 6,
          'plano|0.25': 3,
        },
      },
      plus: {
        id: 'plus',
        name: '(+) B-N',
        rows: ['plano', '1.00', '2.50'],
        cols: ['plano', '0.50'],
        q: {
          '2.50|plano': 4,
          '1.00|0.50': 2,
        },
      },
      mix: {
        id: 'mix',
        name: 'Mix',
        rows: ['plano', '0.75', '1.50'],
        cols: ['plano', '0.50'],
        q: {
          '0.75|0.50': 5,
        },
      },
      custom_blue: {
        id: 'custom_blue',
        name: 'Blue Cut (-)',
        rows: ['plano', '1.00'],
        cols: ['plano', '0.25'],
        q: {
          '1.00|0.25': 9,
        },
      },
    },
    sheetOrder: ['minus', 'plus', 'mix', 'custom_blue'],
    lowThresholds: { minus: 2, plus: 2, mix: 2, custom_blue: 2 },
    barcodes: {
      '6221000456789': {
        code: '6221000456789',
        sheetId: 'minus',
        sph: '1.25',
        cyl: '0.50',
      },
      'BOX-PLUS-250': {
        code: 'BOX-PLUS-250',
        sheetId: 'plus',
        sph: '2.50',
        cyl: 'plano',
      },
    },
    updatedAt: Date.now(),
    source: 'cloud',
  };
}

test('resolveScannedLensCode decodes QrCatalog JSON payload (both normal & uppercased)', () => {
  const inv = createSampleSnapshot();
  const raw = JSON.stringify({
    s: 'minus',
    r: '1.25',
    c: '0.50',
    name: '(-) B-N',
    axes: { rows: 'SPH', columns: 'CYL' },
  });

  const normal = resolveScannedLensCode(raw, inv);
  assert.ok(normal);
  assert.equal(normal.source, 'qr-json');
  assert.equal(normal.sheetId, 'minus');
  assert.equal(normal.sph, '-1.25');
  assert.equal(normal.cyl, '-0.50');
  assert.equal(normal.qty, 6);

  const upper = resolveScannedLensCode(raw.toUpperCase(), inv);
  assert.ok(upper);
  assert.equal(upper.sheetId, 'minus');
  assert.equal(upper.sph, '-1.25');
  assert.equal(upper.cyl, '-0.50');
});

test('resolveScannedLensCode resolves plus, mix, and plano-cyl correctly', () => {
  const inv = createSampleSnapshot();

  const plusRes = resolveScannedLensCode('{"s":"plus","r":"2.50","c":"plano"}', inv);
  assert.ok(plusRes);
  assert.equal(plusRes.sph, '+2.50');
  assert.equal(plusRes.cyl, '');
  assert.equal(plusRes.qty, 4);

  const mixRes = resolveScannedLensCode('Mix 0.75 / 0.50', inv);
  assert.ok(mixRes);
  assert.equal(mixRes.sheetId, 'mix');
  assert.equal(mixRes.sph, '+0.75');
  assert.equal(mixRes.cyl, '-0.50');

  const planoRes = resolveScannedLensCode('{"s":"minus","r":"plano","c":"0.25"}', inv);
  assert.ok(planoRes);
  assert.equal(planoRes.sph, '0.00');
  assert.equal(planoRes.cyl, '-0.25');
});

test('resolveScannedLensCode resolves linked 1D box barcodes and custom sheets', () => {
  const inv = createSampleSnapshot();

  const ean = resolveScannedLensCode('6221000456789', inv);
  assert.ok(ean);
  assert.equal(ean.source, 'barcode');
  assert.equal(ean.sph, '-1.25');
  assert.equal(ean.cyl, '-0.50');

  const boxLower = resolveScannedLensCode('box-plus-250', inv);
  assert.ok(boxLower);
  assert.equal(boxLower.sheetId, 'plus');
  assert.equal(boxLower.sph, '+2.50');
  assert.equal(boxLower.cyl, '');

  const customQr = resolveScannedLensCode('{"s":"custom_blue","r":"1.00","c":"0.25"}', null);
  assert.ok(customQr);
  assert.equal(customQr.sheetId, 'custom_blue');
});

test('resolveScannedLensCode handles keyed SPH/CYL/AXIS text and rejects random frame codes', () => {
  const inv = createSampleSnapshot();

  const textRes = resolveScannedLensCode('SPH -2.00 CYL -0.50 AX 90', inv);
  assert.ok(textRes);
  assert.equal(textRes.sph, '-2.00');
  assert.equal(textRes.cyl, '-0.50');
  assert.equal(textRes.axis, '90');

  const frameCode = resolveScannedLensCode('MO00000001', inv);
  assert.equal(frameCode, null);
});

test('mergeScannedLensTypeName preserves manual name and merges differing auto-filled scans', () => {
  assert.equal(mergeScannedLensTypeName('', '(-) B-N', false), '(-) B-N');
  assert.equal(mergeScannedLensTypeName('Blue Cut', '(-) B-N', false), 'Blue Cut');
  assert.equal(mergeScannedLensTypeName('(-) B-N', '(-) B-N', true), '(-) B-N');
  assert.equal(mergeScannedLensTypeName('(-) B-N', 'Mix', true), '(-) B-N / Mix');
});
