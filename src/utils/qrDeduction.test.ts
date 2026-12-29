import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterQrScannedFrameLines,
  hasAnyQrScannedFrame,
  hasAnyQrScannedLens,
} from './qrDeduction';
import { normalizeGlassesItem } from './optics';
import { evaluateAndPlanCustomerLensDeduction } from './lensOrders';
import { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import { InvSaleLine } from '../inventory/types';

function makeSaleLine(variantId: string, qty: number): InvSaleLine {
  return {
    lineId: `ln_${variantId}`,
    variantId,
    modelId: `model_${variantId}`,
    sku: `SKU-${variantId}`,
    modelName: 'Classic',
    colorName: 'Black',
    barcode: `QR-${variantId}`,
    qty,
    unitPrice: 500,
  };
}

function makeInventorySnapshot(): LensInventorySnapshot {
  return {
    source: 'json',
    updatedAt: 1000,
    sheetOrder: ['minus', 'mix'],
    lowThresholds: {},
    sheets: {
      minus: {
        id: 'minus',
        name: '(-) B-N',
        rows: ['1.00', '1.50'],
        cols: ['plano', '0.50'],
        q: {
          '1.00|plano': 4,
          '1.50|0.50': 3,
        },
      },
      mix: {
        id: 'mix',
        name: 'Mix',
        rows: ['1.00'],
        cols: ['0.50'],
        q: {
          '1.00|0.50': 2,
        },
      },
    },
  };
}

function makeCustomer(overrides?: Partial<CustomerRecord>): CustomerRecord {
  return {
    id: 'cust_qr_1',
    date: '2026-12-29T10:00:00.000Z',
    name: 'عميل اختبار QR',
    phone: '01000000000',
    frame: 'Frame',
    lens: '(-) B-N',
    total: 1000,
    paid: 500,
    photo: '',
    r: ['-1.00', '-', '-'],
    l: ['-1.50', '-0.50', '90'],
    status: 0,
    hist: [Date.now(), null, null, null, null],
    tok: 'tok_qr_1',
    pickupDate: '',
    delivered: false,
    ...overrides,
  };
}

test('filterQrScannedFrameLines deducts strictly QR-scanned frames and caps shared variants', () => {
  const nonQr = [
    {
      id: 'g1',
      frame: 'Manual',
      lens: '',
      framePrice: 500,
      lensPrice: 0,
      usageType: 'distance' as const,
      r: ['-', '-', '-'] as [string, string, string],
      l: ['-', '-', '-'] as [string, string, string],
      invVariantId: 'v1',
      invQty: 1,
    },
  ];
  assert.deepEqual(filterQrScannedFrameLines(nonQr, [makeSaleLine('v1', 1)]), []);
  assert.equal(hasAnyQrScannedFrame({ glassesItems: nonQr }), false);

  const mixed = [
    ...nonQr,
    {
      id: 'g2',
      frame: 'QR Frame',
      lens: '',
      framePrice: 500,
      lensPrice: 0,
      usageType: 'distance' as const,
      r: ['-', '-', '-'] as [string, string, string],
      l: ['-', '-', '-'] as [string, string, string],
      invVariantId: 'v1',
      invQty: 1,
      qrFrameScanned: true,
    },
    {
      id: 'g3',
      frame: 'QR Frame 2',
      lens: '',
      framePrice: 700,
      lensPrice: 0,
      usageType: 'distance' as const,
      r: ['-', '-', '-'] as [string, string, string],
      l: ['-', '-', '-'] as [string, string, string],
      invVariantId: 'v2',
      invQty: 2,
      qrFrameScanned: true,
    },
  ];
  const filtered = filterQrScannedFrameLines(mixed, [
    makeSaleLine('v1', 2),
    makeSaleLine('v2', 2),
  ]);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].variantId, 'v1');
  assert.equal(filtered[0].qty, 1);
  assert.equal(filtered[1].variantId, 'v2');
  assert.equal(filtered[1].qty, 2);
  assert.equal(hasAnyQrScannedFrame({ glassesItems: mixed }), true);
});

test('normalizeGlassesItem preserves QR scan flags and scanned sheet IDs only when set', () => {
  const clean = normalizeGlassesItem({
    id: 'g0',
    frame: 'F',
    lens: 'L',
    framePrice: 100,
    lensPrice: 100,
    usageType: 'distance',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
  });
  assert.ok(clean);
  assert.equal(clean.qrFrameScanned, undefined);
  assert.equal(clean.qrLensRScanned, undefined);
  assert.equal(clean.qrLensLScanned, undefined);
  assert.equal(clean.qrLensRSheetId, undefined);
  assert.equal(clean.qrLensLSheetId, undefined);

  const scanned = normalizeGlassesItem({
    id: 'g1',
    frame: 'F',
    lens: 'L',
    framePrice: 100,
    lensPrice: 100,
    usageType: 'distance',
    r: ['-1.00', '-', '-'],
    l: ['+1.00', '-0.50', '90'],
    invVariantId: 'v1',
    invQty: 1,
    qrFrameScanned: true,
    qrLensRScanned: true,
    qrLensLScanned: true,
    qrLensRSheetId: 'minus',
    qrLensLSheetId: 'mix',
  });
  assert.ok(scanned);
  assert.equal(scanned.qrFrameScanned, true);
  assert.equal(scanned.qrLensRScanned, true);
  assert.equal(scanned.qrLensLScanned, true);
  assert.equal(scanned.qrLensRSheetId, 'minus');
  assert.equal(scanned.qrLensLSheetId, 'mix');
});

test('evaluateAndPlanCustomerLensDeduction with qrScannedOnly deducts only QR-scanned eyes from their exact sheets', () => {
  const inv = makeInventorySnapshot();

  // Manual entry (no QR flags) -> ZERO deduction
  const manualCustomer = makeCustomer({
    glassesItems: [
      {
        id: 'g1',
        frame: '',
        lens: '(-) B-N',
        framePrice: 0,
        lensPrice: 200,
        usageType: 'distance',
        r: ['-1.00', '-', '-'],
        l: ['-1.50', '-0.50', '90'],
      },
    ],
  });
  assert.equal(hasAnyQrScannedLens(manualCustomer), false);
  const manualPlan = evaluateAndPlanCustomerLensDeduction({
    customer: manualCustomer,
    inventory: inv,
    qrScannedOnly: true,
    requirePreferredSheetMatch: true,
    strictStockCheck: false,
  });
  assert.equal(manualPlan.deductedCount, 0);
  assert.equal(manualPlan.netDeltas.length, 0);
  assert.equal(manualPlan.missingOrders.length, 0);

  // Only Right eye scanned via QR -> ONLY Right eye deducted
  const rightOnlyCustomer = makeCustomer({
    glassesItems: [
      {
        id: 'g1',
        frame: '',
        lens: '(-) B-N',
        framePrice: 0,
        lensPrice: 200,
        usageType: 'distance',
        r: ['-1.00', '-', '-'],
        l: ['-1.50', '-0.50', '90'],
        qrLensRScanned: true,
        qrLensRSheetId: 'minus',
      },
    ],
  });
  assert.equal(hasAnyQrScannedLens(rightOnlyCustomer), true);
  const rightPlan = evaluateAndPlanCustomerLensDeduction({
    customer: rightOnlyCustomer,
    inventory: inv,
    qrScannedOnly: true,
    requirePreferredSheetMatch: true,
    strictStockCheck: false,
  });
  assert.equal(rightPlan.deductedCount, 1);
  assert.deepEqual(
    rightPlan.netDeltas.map((d) => ({ sheetId: d.sheetId, cellKey: d.cellKey, delta: d.delta })),
    [{ sheetId: 'minus', cellKey: '1.00|plano', delta: -1 }]
  );

  // Both eyes scanned from different sheets (minus + mix), with unscanned readingR/readingL ignored
  const dualSheetCustomer = makeCustomer({
    glassesItems: [
      {
        id: 'g1',
        frame: '',
        lens: '(-) B-N / Mix',
        framePrice: 0,
        lensPrice: 300,
        usageType: 'distance_reading',
        r: ['-1.00', '-', '-'],
        l: ['+1.00', '-0.50', '90'],
        readingR: ['-1.50', '-0.50', '90'],
        readingL: ['-1.50', '-0.50', '90'],
        qrLensRScanned: true,
        qrLensRSheetId: 'minus',
        qrLensLScanned: true,
        qrLensLSheetId: 'mix',
      },
    ],
  });
  const dualPlan = evaluateAndPlanCustomerLensDeduction({
    customer: dualSheetCustomer,
    inventory: inv,
    qrScannedOnly: true,
    requirePreferredSheetMatch: true,
    strictStockCheck: false,
  });
  assert.equal(dualPlan.deductedCount, 2);
  assert.deepEqual(
    dualPlan.netDeltas
      .map((d) => ({ sheetId: d.sheetId, cellKey: d.cellKey, delta: d.delta }))
      .sort((a, b) => a.sheetId.localeCompare(b.sheetId)),
    [
      { sheetId: 'minus', cellKey: '1.00|plano', delta: -1 },
      { sheetId: 'mix', cellKey: '1.00|0.50', delta: -1 },
    ]
  );

  // Re-evaluating with existing ledger -> zero net deltas (idempotent, no double deduction)
  const repeatPlan = evaluateAndPlanCustomerLensDeduction({
    customer: dualSheetCustomer,
    inventory: inv,
    previousLedgerEntry: {
      customerId: dualSheetCustomer.id,
      state: 'deducted',
      allocations: dualPlan.allocations,
      updatedAtMs: 1234,
    },
    qrScannedOnly: true,
    requirePreferredSheetMatch: true,
    strictStockCheck: false,
  });
  assert.equal(repeatPlan.netDeltas.length, 0);

  // Clearing Right eye QR restores Right eye (-1 -> +1) while keeping Left eye deducted
  const removedRightCustomer = makeCustomer({
    glassesItems: [
      {
        id: 'g1',
        frame: '',
        lens: '(-) B-N / Mix',
        framePrice: 0,
        lensPrice: 300,
        usageType: 'distance_reading',
        r: ['-', '-', '-'],
        l: ['+1.00', '-0.50', '90'],
        qrLensRScanned: false,
        qrLensLScanned: true,
        qrLensLSheetId: 'mix',
      },
    ],
  });
  const restorePlan = evaluateAndPlanCustomerLensDeduction({
    customer: removedRightCustomer,
    inventory: inv,
    previousLedgerEntry: {
      customerId: dualSheetCustomer.id,
      state: 'deducted',
      allocations: dualPlan.allocations,
      updatedAtMs: 1234,
    },
    qrScannedOnly: true,
    requirePreferredSheetMatch: true,
    strictStockCheck: false,
  });
  assert.deepEqual(
    restorePlan.netDeltas.map((d) => ({ sheetId: d.sheetId, cellKey: d.cellKey, delta: d.delta })),
    [{ sheetId: 'minus', cellKey: '1.00|plano', delta: 1 }]
  );
});
