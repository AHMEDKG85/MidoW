import test from 'node:test';
import assert from 'node:assert/strict';
import type { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import {
  applyLensCellDeltasToSnapshot,
  buildRestoreLensDeltas,
  evaluateAndPlanCustomerLensDeduction,
  formatMissingLensOrderSummary,
  mergeMissingLensOrdersForCustomer,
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
