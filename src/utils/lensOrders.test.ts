import test from 'node:test';
import assert from 'node:assert/strict';
import type { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import {
  applyLensCellDeltasToSnapshot,
  buildRestoreLensDeltas,
  didCustomerLensInputsChange,
  evaluateAndPlanCustomerLensDeduction,
  formatMissingLensOrderSummary,
  getDeductedLensesCount,
  getLensEyeDeductionSummary,
  hasActiveDeductedLenses,
  mergeMissingLensOrdersForCustomer,
  shouldPromptLensEyeDeduction,
  shouldSyncOrderLensDeductions,
} from './lensOrders';
import { parseLensInventoryBackupJson } from './optics';

function makeLensSnapshot(): LensInventorySnapshot {
  return parseLensInventoryBackupJson(
    JSON.stringify({
      sheets: {
        minus_bn: {
          name: '(-) B-N',
          rows: ['plano', '1.25', '2.00', '3.00'],
          cols: ['plano', '0.50'],
          q: {
            '1.25|0.50': 2,
            '2.00|plano': 1,
            '3.00|0.50': 1,
          },
        },
        minus_phg: {
          name: '(-) PH.G',
          rows: ['plano', '1.25'],
          cols: ['plano', '0.50'],
          q: {
            '1.25|0.50': 5,
          },
        },
        plus_bn: {
          name: '(+) B-N',
          rows: ['plano', '1.50'],
          cols: ['plano', '0.50'],
          q: {
            '1.50|0.50': 1,
          },
        },
        mix: {
          name: 'Mix',
          rows: ['plano', '1.00'],
          cols: ['plano', '0.75'],
          q: {
            '1.00|0.75': 2,
          },
        },
      },
      sheetOrder: ['minus_bn', 'minus_phg', 'plus_bn', 'mix'],
      lowThresholds: { minus_bn: 2, minus_phg: 2, plus_bn: 2, mix: 2 },
      _t: 1700000000000,
    })
  );
}

function makeCustomer(overrides: Partial<CustomerRecord> = {}): CustomerRecord {
  return {
    id: 'cust_1',
    date: '2026-12-09T10:00:00Z',
    name: 'كريم سعيد',
    phone: '01012345678',
    frame: 'Ray-Ban',
    lens: 'B.N',
    total: 1200,
    paid: 600,
    photo: '',
    r: ['-2.00', '-', '-'],
    l: ['-5.50', '-1.00', '90'],
    status: 4,
    hist: [1000],
    tok: 'tok_lens_test',
    pickupDate: '',
    delivered: true,
    ...overrides,
  };
}

test('partial availability: deducts ONLY available eye qty=1 and creates Missing-Eye Factory Order ONLY for missing eye', () => {
  const snapshot = makeLensSnapshot();
  const customer = makeCustomer({
    lens: 'B.N',
    r: ['-2.00', '-', '-'], // Available (qty = 1 in minus_bn)
    l: ['-5.50', '-1.00', '90'], // Missing in stock
  });

  const plan = evaluateAndPlanCustomerLensDeduction({ customer, inventory: snapshot, nowMs: 5000 });
  assert.equal(plan.deductedCount, 1);
  assert.deepEqual(plan.netDeltas, [
    { sheetId: 'minus_bn', sheetName: '(-) B-N', cellKey: '2.00|plano', delta: -1 },
  ]);
  assert.equal(plan.missingOrders.length, 1);
  assert.equal(plan.missingOrders[0].eye, 'L');
  assert.equal(plan.missingOrders[0].qty, 1);
  assert.equal(plan.missingOrders[0].sph, '-5.50');
  assert.equal(plan.missingOrders[0].sourceNote, 'طلب الكمية الناقصة فقط');

  const updatedSnapshot = applyLensCellDeltasToSnapshot(snapshot, plan.netDeltas);
  assert.equal(updatedSnapshot.sheets.minus_bn.q['2.00|plano'], undefined);
  assert.match(formatMissingLensOrderSummary(plan.missingOrders[0]), /شمال \(L\)/);
});

test('identical R and L powers with stock=1 deducts only R and creates missing factory order for L (never -1 stock)', () => {
  const snapshot = makeLensSnapshot();
  const customer = makeCustomer({
    lens: 'B.N',
    r: ['-3.00', '-0.50', '180'], // 1 unit in stock
    l: ['-3.00', '-0.50', '180'], // needs another unit -> missing!
  });

  const plan = evaluateAndPlanCustomerLensDeduction({ customer, inventory: snapshot });
  assert.equal(plan.deductedCount, 1);
  assert.equal(plan.netDeltas[0].delta, -1);
  assert.equal(plan.missingOrders.length, 1);
  assert.equal(plan.missingOrders[0].eye, 'L');
  assert.equal(plan.missingOrders[0].qty, 1);

  const after = applyLensCellDeltasToSnapshot(snapshot, plan.netDeltas);
  assert.equal(after.sheets.minus_bn.q['3.00|0.50'], undefined);
});

test('prioritizes requested lens type sheet (PH.G vs B.N) and supports distance_reading 4 independent eyes', () => {
  const snapshot = makeLensSnapshot();
  const customer = makeCustomer({
    lens: 'PH.G',
    usageType: 'distance_reading',
    r: ['-1.25', '-0.50', '90'], // Exists in both minus_bn (2) and minus_phg (5) -> must pick minus_phg!
    l: ['-1.25', '-0.50', '90'],
    readingR: ['+1.50', '+0.50', '90'], // Exists in plus_bn (qty=1) -> fallback match ok
    readingL: ['+4.00', '-', '-'], // Missing!
  });

  const plan = evaluateAndPlanCustomerLensDeduction({ customer, inventory: snapshot });
  assert.equal(plan.deductedCount, 3);
  const phgDelta = plan.netDeltas.find((d) => d.sheetId === 'minus_phg');
  assert.equal(phgDelta?.delta, -2);
  assert.equal(plan.netDeltas.find((d) => d.sheetId === 'minus_bn'), undefined);
  assert.equal(plan.netDeltas.find((d) => d.sheetId === 'plus_bn')?.delta, -1);

  assert.equal(plan.missingOrders.length, 1);
  assert.equal(plan.missingOrders[0].eye, 'L');
  assert.equal(plan.missingOrders[0].usageRole, 'reading');
  assert.equal(plan.missingOrders[0].qty, 1);
});

test('re-evaluating edited delivered order calculates net delta accurately and cancel restores deducted lenses', () => {
  const initialSnapshot = makeLensSnapshot();
  const firstCustomer = makeCustomer({
    lens: 'B.N',
    r: ['-2.00', '-', '-'],
    l: ['-5.50', '-1.00', '90'],
  });

  const plan1 = evaluateAndPlanCustomerLensDeduction({
    customer: firstCustomer,
    inventory: initialSnapshot,
    nowMs: 1000,
  });
  const afterDelivery = applyLensCellDeltasToSnapshot(initialSnapshot, plan1.netDeltas);
  assert.equal(afterDelivery.sheets.minus_bn.q['2.00|plano'], undefined);

  // Edit customer to a different eye power (-1.25 / -0.50 for both eyes)
  const editedCustomer = makeCustomer({
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'],
    l: ['-1.25', '-0.50', '90'],
  });

  const plan2 = evaluateAndPlanCustomerLensDeduction({
    customer: editedCustomer,
    inventory: afterDelivery,
    previousLedgerEntry: {
      customerId: firstCustomer.id,
      allocations: plan1.allocations,
      updatedAtMs: 1000,
    },
    nowMs: 2000,
  });

  // Old 2.00|plano (+1 restored), new 1.25|0.50 (-2 deducted)
  assert.deepEqual(
    plan2.netDeltas.sort((a, b) => a.cellKey.localeCompare(b.cellKey)),
    [
      { sheetId: 'minus_bn', sheetName: '(-) B-N', cellKey: '1.25|0.50', delta: -2 },
      { sheetId: 'minus_bn', sheetName: '(-) B-N', cellKey: '2.00|plano', delta: 1 },
    ]
  );

  const afterEdit = applyLensCellDeltasToSnapshot(afterDelivery, plan2.netDeltas);
  assert.equal(afterEdit.sheets.minus_bn.q['2.00|plano'], 1);
  assert.equal(afterEdit.sheets.minus_bn.q['1.25|0.50'], undefined);

  // Restore order
  const restoreDeltas = buildRestoreLensDeltas({
    customerId: editedCustomer.id,
    allocations: plan2.allocations,
    updatedAtMs: 2000,
  });
  const afterRestore = applyLensCellDeltasToSnapshot(afterEdit, restoreDeltas);
  assert.equal(afterRestore.sheets.minus_bn.q['1.25|0.50'], 2);

  // Merging preserves ordered status if missing order still matches
  const existing = mergeMissingLensOrdersForCustomer([], 'cust_1', plan1.missingOrders, 1000);
  const markedOrdered = existing.map((o) => ({ ...o, status: 'ordered' as const }));
  const reEvaluatedSameMissing = mergeMissingLensOrdersForCustomer(
    markedOrdered,
    'cust_1',
    plan1.missingOrders,
    3000
  );
  assert.equal(reEvaluatedSameMissing[0].status, 'ordered');
});

test('requirePreferredSheetMatch: B.N deducts from B-N stock, non-B.N is ignored, editing restores B-N, and re-sync does not double deduct', () => {
  const snapshot = makeLensSnapshot();

  // 1) Customer with B.N deducts matching minus & plus B-N sheets
  const bnCustomer = makeCustomer({
    id: 'cust_bn_1',
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'], // minus_bn has 2
    l: ['+1.50', '+0.50', '90'], // plus_bn has 1
  });
  const planBn = evaluateAndPlanCustomerLensDeduction({
    customer: bnCustomer,
    inventory: snapshot,
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
    nowMs: 1000,
  });
  assert.equal(planBn.deductedCount, 2);
  assert.deepEqual(
    planBn.netDeltas.sort((a, b) => a.sheetId.localeCompare(b.sheetId)),
    [
      { sheetId: 'minus_bn', sheetName: '(-) B-N', cellKey: '1.25|0.50', delta: -1 },
      { sheetId: 'plus_bn', sheetName: '(+) B-N', cellKey: '1.50|0.50', delta: -1 },
    ]
  );

  const afterBn = applyLensCellDeltasToSnapshot(snapshot, planBn.netDeltas);
  assert.equal(afterBn.sheets.minus_bn.q['1.25|0.50'], 1);
  assert.equal(afterBn.sheets.plus_bn.q['1.50|0.50'], undefined);

  // 2) Re-evaluating same customer (e.g. on delivery) produces 0 netDeltas (no double deduction)
  const resyncSame = evaluateAndPlanCustomerLensDeduction({
    customer: bnCustomer,
    inventory: afterBn,
    previousLedgerEntry: {
      customerId: bnCustomer.id,
      allocations: planBn.allocations,
      updatedAtMs: 1000,
    },
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
    nowMs: 1500,
  });
  assert.equal(resyncSame.netDeltas.length, 0);
  assert.equal(resyncSame.deductedCount, 2);

  // 3) Changing customer lens type away from B.N restores B-N stock cleanly
  const changedToBlueCut = makeCustomer({
    ...bnCustomer,
    lens: 'Blue Cut',
  });
  const planChanged = evaluateAndPlanCustomerLensDeduction({
    customer: changedToBlueCut,
    inventory: afterBn,
    previousLedgerEntry: {
      customerId: bnCustomer.id,
      allocations: planBn.allocations,
      updatedAtMs: 1000,
    },
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
    nowMs: 2000,
  });
  assert.equal(planChanged.deductedCount, 0);
  assert.equal(planChanged.restoredCount, 2);
  assert.equal(planChanged.missingOrders.length, 0);
  const restoredSnap = applyLensCellDeltasToSnapshot(afterBn, planChanged.netDeltas);
  assert.equal(restoredSnap.sheets.minus_bn.q['1.25|0.50'], 2);
  assert.equal(restoredSnap.sheets.plus_bn.q['1.50|0.50'], 1);

  // 4) New customer with non-matching lens type ('Blue Cut') or empty '' does NOT touch B-N stock
  const newBlueCut = makeCustomer({
    id: 'cust_blue_2',
    lens: 'Blue Cut',
    r: ['-1.25', '-0.50', '90'],
    l: ['-2.00', '-', '-'],
  });
  const planIgnored = evaluateAndPlanCustomerLensDeduction({
    customer: newBlueCut,
    inventory: snapshot,
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
  });
  assert.equal(planIgnored.deductedCount, 0);
  assert.equal(planIgnored.netDeltas.length, 0);
  assert.equal(planIgnored.missingOrders.length, 0);
});

test('shouldSyncOrderLensDeductions deducts ONLY when status is ready (4) or delivered and skips stage 0 & prior customers', () => {
  // New customer added at stage 0 (تم استلام الطلب): must NOT deduct lenses yet
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 0,
      delivered: false,
      isNewCustomer: true,
      hasExistingLensLedger: false,
    }),
    false
  );

  // Moving order to "النظارة جاهزة للاستلام" (stage 4): deducts lenses
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 4,
      delivered: false,
      stageJustBecameReady: true,
      hasExistingLensLedger: false,
    }),
    true
  );

  // New customer created with completeImmediately (status 4 + delivered): deducts lenses
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 4,
      delivered: true,
      isNewCustomer: true,
      hasExistingLensLedger: false,
    }),
    true
  );

  // Previously registered customer edited without stage transition or existing ledger: skipped
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 4,
      delivered: true,
      isNewCustomer: false,
      stageJustBecameReady: false,
      hasExistingLensLedger: false,
    }),
    false
  );

  // Existing deducted order at stage 4 edited: reconciles
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 4,
      delivered: false,
      isNewCustomer: false,
      hasExistingLensLedger: true,
    }),
    true
  );

  // Returned to stage 0 (with or without ledger): does NOT re-deduct
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 0,
      delivered: false,
      isNewCustomer: false,
      hasExistingLensLedger: true,
    }),
    false
  );
});

test('hasActiveDeductedLenses and getDeductedLensesCount reflect active vs restored ledger state', () => {
  assert.equal(hasActiveDeductedLenses(null), false);
  assert.equal(getDeductedLensesCount(null), 0);

  const activeLedger = {
    customerId: 'cust_bn',
    state: 'deducted' as const,
    allocations: [
      { sheetId: 'minus_bn', sheetName: '(-) B-N', cellKey: '1.25|0.50', qty: 2 },
    ],
    updatedAtMs: 1000,
  };
  assert.equal(hasActiveDeductedLenses(activeLedger), true);
  assert.equal(getDeductedLensesCount(activeLedger), 2);

  assert.equal(
    hasActiveDeductedLenses({ ...activeLedger, state: 'restored', allocations: [] }),
    false
  );
  assert.equal(
    getDeductedLensesCount({ ...activeLedger, state: 'restored', allocations: [] }),
    0
  );
});

test('B.N preferred lens deducts from core Mix sheet instead of custom any-polarity sheets', () => {
  const snapshot = parseLensInventoryBackupJson(
    JSON.stringify({
      sheets: {
        minus: { name: '(-) B-N', rows: ['plano', '1.00'], cols: ['plano', '0.50'], q: {} },
        plus: { name: '(+) B-N', rows: ['plano', '1.00'], cols: ['plano', '0.50'], q: {} },
        mix: {
          name: 'Mix',
          rows: ['plano', '1.00'],
          cols: ['plano', '0.50'],
          q: { '1.00|0.50': 4 },
        },
        photo: {
          name: 'Photo',
          rows: ['plano', '1.00'],
          cols: ['plano', '0.50'],
          q: { '1.00|0.50': 9 },
        },
      },
      sheetOrder: ['minus', 'plus', 'mix', 'photo'],
      lowThresholds: { minus: 2, plus: 2, mix: 2, photo: 2 },
    })
  );

  const mixBnCustomer = makeCustomer({
    id: 'cust_bn_mix',
    lens: 'B.N',
    r: ['+1.00', '-0.50', '90'],
    l: ['-', '-', '-'],
  });
  const plan = evaluateAndPlanCustomerLensDeduction({
    customer: mixBnCustomer,
    inventory: snapshot,
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
  });
  assert.equal(plan.deductedCount, 1);
  assert.equal(plan.allocations[0]?.sheetId, 'mix');
  assert.equal(plan.netDeltas[0]?.cellKey, '1.00|0.50');
  assert.equal(plan.netDeltas[0]?.delta, -1);
});

test('evaluateAndPlanCustomerLensDeduction deducts exact matchedCellKey for signed and 0.00 fallback keys', () => {
  const snapshot = parseLensInventoryBackupJson(
    JSON.stringify({
      sheets: {
        custom_bn: {
          name: 'B.N Stock',
          rows: ['0.00', '-1.25'],
          cols: ['0.00', '-0.50'],
          q: { '-1.25|-0.50': 3, '0.00|0.00': 2 },
        },
      },
      sheetOrder: ['custom_bn'],
      lowThresholds: { custom_bn: 2 },
    })
  );

  const customer = makeCustomer({
    id: 'cust_signed_keys',
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'],
    l: ['0.00', '0.00', '-'],
  });
  const plan = evaluateAndPlanCustomerLensDeduction({
    customer,
    inventory: snapshot,
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
  });
  assert.equal(plan.deductedCount, 2);
  assert.deepEqual(
    plan.netDeltas.map((d) => [d.cellKey, d.delta]),
    [
      ['-1.25|-0.50', -1],
      ['0.00|0.00', -1],
    ]
  );
});

test('didCustomerLensInputsChange and orderLensInputsChanged detect lens/Rx edits without affecting unrelated edits', () => {
  const original = makeCustomer({
    id: 'cust_edit_lens',
    status: 4,
    delivered: true,
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'],
    l: ['-', '-', '-'],
  });
  const phoneOnlyEdit = { ...original, phone: '01099999999', paid: 900 };
  const rxEdit = { ...original, r: ['-1.50', '-0.50', '90'] as [string, string, string] };
  const lensEdit = { ...original, lens: 'Photo' };

  assert.equal(didCustomerLensInputsChange(original, phoneOnlyEdit), false);
  assert.equal(didCustomerLensInputsChange(original, rxEdit), true);
  assert.equal(didCustomerLensInputsChange(original, lensEdit), true);

  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 4,
      delivered: true,
      hasExistingLensLedger: false,
      orderLensInputsChanged: didCustomerLensInputsChange(original, phoneOnlyEdit),
    }),
    false
  );
  assert.equal(
    shouldSyncOrderLensDeductions({
      status: 4,
      delivered: true,
      hasExistingLensLedger: false,
      orderLensInputsChanged: didCustomerLensInputsChange(original, rxEdit),
    }),
    true
  );
});

test('evaluateAndPlanCustomerLensDeduction supports eyeMode R only, L only, and both', () => {
  const snapshot = makeLensSnapshot();
  const customer = makeCustomer({
    id: 'cust_eye_mode',
    status: 4,
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'],
    l: ['-2.00', '0.00', '0'],
  });

  const rightOnly = evaluateAndPlanCustomerLensDeduction({
    customer,
    inventory: snapshot,
    eyeMode: 'R',
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
  });
  assert.equal(rightOnly.deductedCount, 1);
  assert.deepEqual(
    rightOnly.netDeltas.map((d) => [d.cellKey, d.delta]),
    [['1.25|0.50', -1]]
  );
  assert.equal(rightOnly.missingOrders.length, 0);

  const leftOnly = evaluateAndPlanCustomerLensDeduction({
    customer,
    inventory: snapshot,
    eyeMode: 'L',
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
  });
  assert.equal(leftOnly.deductedCount, 1);
  assert.deepEqual(
    leftOnly.netDeltas.map((d) => [d.cellKey, d.delta]),
    [['2.00|plano', -1]]
  );
  assert.equal(leftOnly.missingOrders.length, 0);

  const both = evaluateAndPlanCustomerLensDeduction({
    customer,
    inventory: snapshot,
    eyeMode: 'both',
    strictStockCheck: false,
    requirePreferredSheetMatch: true,
  });
  assert.equal(both.deductedCount, 2);
});

test('shouldPromptLensEyeDeduction returns true only when both R and L match inventory', () => {
  const snapshot = makeLensSnapshot();
  const bothEyes = makeCustomer({
    id: 'cust_both_eyes',
    status: 4,
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'],
    l: ['-2.00', '0.00', '0'],
  });
  const rightOnlyCustomer = makeCustomer({
    id: 'cust_right_only',
    status: 4,
    lens: 'B.N',
    r: ['-1.25', '-0.50', '90'],
    l: ['-', '-', '-'],
  });

  assert.equal(
    shouldPromptLensEyeDeduction({
      customer: bothEyes,
      inventory: snapshot,
      requirePreferredSheetMatch: true,
    }),
    true
  );
  const summary = getLensEyeDeductionSummary({
    customer: bothEyes,
    inventory: snapshot,
    requirePreferredSheetMatch: true,
  });
  assert.equal(summary.hasRight, true);
  assert.equal(summary.hasLeft, true);
  assert.equal(summary.rightItems[0]?.availableQty, 2);
  assert.equal(summary.leftItems[0]?.availableQty, 1);

  assert.equal(
    shouldPromptLensEyeDeduction({
      customer: bothEyes,
      inventory: null,
      requirePreferredSheetMatch: true,
    }),
    false
  );
  assert.equal(
    shouldPromptLensEyeDeduction({
      customer: rightOnlyCustomer,
      inventory: snapshot,
      requirePreferredSheetMatch: true,
    }),
    false
  );
});

