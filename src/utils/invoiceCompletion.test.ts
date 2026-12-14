import test from 'node:test';
import assert from 'node:assert/strict';
import type { CustomerRecord, LensInventorySnapshot, WebOrder } from '../types/optics';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranchStock,
  InvVariant,
} from '../inventory/types';
import { parseLensInventoryBackupJson, mapWebOrderToCustomerInput } from './optics';
import {
  completeInvoiceInMemory,
  InMemoryInventoryWorld,
} from './invoiceCompletion';
import { auditCompletedHistoricalInvoices } from './historicalSaleAudit';

function makeVariants(): InvVariant[] {
  return [
    {
      id: 'var_rb_black',
      ownerId: 'owner_1',
      modelId: 'mod_rb',
      modelName: 'Ray-Ban Classic',
      brand: 'Ray-Ban',
      sku: 'RB-101',
      categoryId: 'cat_frames',
      size: '52-18-140',
      colorName: 'Black',
      barcode: 'MO1001',
      qty: 5,
      lowStockThreshold: 2,
      price: 950,
      status: 'active',
    },
    {
      id: 'var_gucci_gold',
      ownerId: 'owner_1',
      modelId: 'mod_gucci',
      modelName: 'Gucci Aura',
      brand: 'Gucci',
      sku: 'GC-202',
      categoryId: 'cat_frames',
      size: '54-17-142',
      colorName: 'Gold',
      barcode: 'MO1002',
      qty: 3,
      lowStockThreshold: 1,
      price: 1400,
      status: 'active',
    },
  ];
}

function makeBranchStock(): InvBranchStock[] {
  return [
    {
      id: `${DEFAULT_MAIN_BRANCH_ID}__var_rb_black`,
      ownerId: 'owner_1',
      branchId: DEFAULT_MAIN_BRANCH_ID,
      variantId: 'var_rb_black',
      modelId: 'mod_rb',
      qty: 5,
      lowStockThreshold: 2,
    },
    {
      id: `${DEFAULT_MAIN_BRANCH_ID}__var_gucci_gold`,
      ownerId: 'owner_1',
      branchId: DEFAULT_MAIN_BRANCH_ID,
      variantId: 'var_gucci_gold',
      modelId: 'mod_gucci',
      qty: 3,
      lowStockThreshold: 1,
    },
  ];
}

function makeLensSnapshot(): LensInventorySnapshot {
  return parseLensInventoryBackupJson(
    JSON.stringify({
      sheets: {
        minus_bn: {
          name: '(-) B-N',
          rows: ['plano', '1.00', '2.00'],
          cols: ['plano', '0.50'],
          q: {
            '1.00|plano': 4,
            '2.00|0.50': 2,
          },
        },
        minus_phg: {
          name: '(-) PH.G',
          rows: ['plano', '1.00'],
          cols: ['plano', '0.50'],
          q: {
            '1.00|plano': 6,
          },
        },
        plus_bn: {
          name: '(+) B-N',
          rows: ['plano', '1.50'],
          cols: ['plano'],
          q: {
            '1.50|plano': 3,
          },
        },
      },
      sheetOrder: ['minus_bn', 'minus_phg', 'plus_bn'],
      lowThresholds: { minus_bn: 2, minus_phg: 2, plus_bn: 2 },
      _t: 1700000000000,
    })
  );
}

function makeCustomer(overrides: Partial<CustomerRecord> = {}): CustomerRecord {
  return {
    id: 'cust_inv_1',
    ownerId: 'owner_1',
    date: '2026-12-10T10:00:00Z',
    name: 'أحمد علي',
    phone: '01000000000',
    frame: 'Ray-Ban Classic (Black)',
    lens: '',
    total: 950,
    paid: 950,
    photo: '',
    r: ['-', '-', '-'],
    l: ['-', '-', '-'],
    status: 0,
    hist: [1000],
    tok: 'tok_test_1',
    pickupDate: '',
    delivered: false,
    ...overrides,
  };
}

function makeWorld(customers: CustomerRecord[]): InMemoryInventoryWorld {
  return {
    customers,
    variants: makeVariants(),
    branchStock: makeBranchStock(),
    movements: [],
    saleLinks: [],
    lensInventory: makeLensSnapshot(),
    lensLedgers: {},
    lensMovements: [],
  };
}

test('Scenario 1: Frame-only invoice completion deducts by variant ID and records sale_out movement', () => {
  const customer = makeCustomer({
    id: 'inv_frame_only',
    frame: 'Wrong Display Name Only',
    glassesItems: [
      {
        id: 'gl_1',
        frame: 'Wrong Display Name Only',
        lens: '',
        framePrice: 950,
        lensPrice: 0,
        usageType: '',
        r: ['-', '-', '-'],
        l: ['-', '-', '-'],
        invVariantId: 'var_rb_black',
        invQty: 2,
      },
    ],
  });

  const res = completeInvoiceInMemory({
    world: makeWorld([customer]),
    customerId: 'inv_frame_only',
    nowMs: 5000,
  });

  assert.equal(res.ok, true);
  assert.equal(res.frameDeductedCount, 2);
  assert.equal(res.lensDeductedCount, 0);
  const v = res.world.variants.find((item) => item.id === 'var_rb_black')!;
  assert.equal(v.qty, 3);
  const bs = res.world.branchStock.find((s) => s.variantId === 'var_rb_black')!;
  assert.equal(bs.qty, 3);
  assert.equal(res.world.movements.length, 1);
  assert.equal(res.world.movements[0].type, 'sale_out');
  assert.equal(res.world.movements[0].delta, -2);
  assert.equal(res.world.customers[0].delivered, true);
});

test('Scenario 2: Lens-only invoice deducts exact lens type & power without silent cross-sheet fallback', () => {
  const customer = makeCustomer({
    id: 'inv_lens_only',
    frame: '',
    lens: 'PH.G',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
  });

  const res = completeInvoiceInMemory({
    world: makeWorld([customer]),
    customerId: 'inv_lens_only',
    nowMs: 6000,
  });

  assert.equal(res.ok, true);
  assert.equal(res.frameDeductedCount, 0);
  assert.equal(res.lensDeductedCount, 2);
  // PH.G reduced from 6 to 4; B.N untouched at 4
  assert.equal(res.world.lensInventory!.sheets.minus_phg.q['1.00|plano'], 4);
  assert.equal(res.world.lensInventory!.sheets.minus_bn.q['1.00|plano'], 4);
  assert.equal(res.world.lensMovements.length, 1);
  assert.equal(res.world.lensMovements[0].delta, -2);
  assert.equal(res.world.lensMovements[0].sheetId, 'minus_phg');

  // If PH.G 2.00|0.50 is requested (available ONLY in B.N, 0 in PH.G), strict mode must NOT silently deduct B.N!
  const mismatchCustomer = makeCustomer({
    id: 'inv_lens_mismatch',
    frame: '',
    lens: 'PH.G',
    r: ['-2.00', '-0.50', '90'],
    l: ['-', '-', '-'],
  });
  const blockedRes = completeInvoiceInMemory({
    world: makeWorld([mismatchCustomer]),
    customerId: 'inv_lens_mismatch',
    nowMs: 7000,
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.world.lensInventory!.sheets.minus_bn.q['2.00|0.50'], 2);
});

test('Scenario 3: Combined frame + lens invoice completes and deducts both atomically', () => {
  const customer = makeCustomer({
    id: 'inv_combo',
    lens: 'B.N',
    r: ['-2.00', '-0.50', '90'],
    l: ['-1.00', '-', '-'],
    glassesItems: [
      {
        id: 'gl_combo',
        frame: 'Ray-Ban Classic (Black)',
        lens: 'B.N',
        framePrice: 950,
        lensPrice: 400,
        usageType: 'distance',
        r: ['-2.00', '-0.50', '90'],
        l: ['-1.00', '-', '-'],
        invVariantId: 'var_rb_black',
        invQty: 1,
      },
    ],
  });

  const res = completeInvoiceInMemory({
    world: makeWorld([customer]),
    customerId: 'inv_combo',
    nowMs: 8000,
  });

  assert.equal(res.ok, true);
  assert.equal(res.frameDeductedCount, 1);
  assert.equal(res.lensDeductedCount, 2);
  assert.equal(res.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 4);
  assert.equal(res.world.lensInventory!.sheets.minus_bn.q['2.00|0.50'], 1);
  assert.equal(res.world.lensInventory!.sheets.minus_bn.q['1.00|plano'], 3);
  assert.equal(res.world.movements.length, 1);
  assert.equal(res.world.lensMovements.length, 2);
});

test('Scenario 4: Multiple products invoice (2 frames + scaled lenses) deducts every item accurately', () => {
  const customer = makeCustomer({
    id: 'inv_multi',
    lens: 'B.N',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
    glassesItems: [
      {
        id: 'gl_m1',
        frame: 'Ray-Ban Classic (Black)',
        lens: 'B.N',
        framePrice: 950,
        lensPrice: 400,
        usageType: 'distance',
        r: ['-1.00', '-', '-'],
        l: ['-1.00', '-', '-'],
        invVariantId: 'var_rb_black',
        invQty: 2,
      },
      {
        id: 'gl_m2',
        frame: 'Gucci Aura (Gold)',
        lens: '(+) B-N',
        framePrice: 1400,
        lensPrice: 350,
        usageType: 'reading',
        r: ['+1.50', '-', '-'],
        l: ['+1.50', '-', '-'],
        invVariantId: 'var_gucci_gold',
        invQty: 1,
      },
    ],
  });

  const res = completeInvoiceInMemory({
    world: makeWorld([customer]),
    customerId: 'inv_multi',
    nowMs: 9000,
  });

  assert.equal(res.ok, true);
  assert.equal(res.frameDeductedCount, 3);
  // First glasses item invQty=2 => 2*R + 2*L = 4 lenses of (-1.00|plano) in B.N (4 -> 0 / undefined)
  // Second glasses item invQty=1 => 1*R + 1*L = 2 lenses of (+1.50|plano) in plus_bn (3 -> 1)
  assert.equal(res.lensDeductedCount, 6);
  assert.equal(res.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 3);
  assert.equal(res.world.variants.find((v) => v.id === 'var_gucci_gold')!.qty, 2);
  assert.equal(res.world.lensInventory!.sheets.minus_bn.q['1.00|plano'], undefined);
  assert.equal(res.world.lensInventory!.sheets.plus_bn.q['1.50|plano'], 1);
});

test('Scenario 5 & 6: Completed invoice reload/re-apply and duplicate completion are strictly idempotent', () => {
  const customer = makeCustomer({
    id: 'inv_idem',
    lens: 'B.N',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
    glassesItems: [
      {
        id: 'gl_i1',
        frame: 'Ray-Ban Classic (Black)',
        lens: 'B.N',
        framePrice: 950,
        lensPrice: 400,
        usageType: 'distance',
        r: ['-1.00', '-', '-'],
        l: ['-1.00', '-', '-'],
        invVariantId: 'var_rb_black',
        invQty: 1,
      },
    ],
  });

  const first = completeInvoiceInMemory({
    world: makeWorld([customer]),
    customerId: 'inv_idem',
    nowMs: 10000,
  });
  assert.equal(first.ok, true);
  assert.equal(first.alreadyCompleted, false);
  assert.equal(first.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 4);
  assert.equal(first.world.lensInventory!.sheets.minus_bn.q['1.00|plano'], 2);

  // Re-run completion (simulating reload + duplicate completion attempt / double click)
  const second = completeInvoiceInMemory({
    world: first.world,
    customerId: 'inv_idem',
    nowMs: 11000,
  });
  assert.equal(second.ok, true);
  assert.equal(second.alreadyCompleted, true);
  assert.equal(second.frameDeductedCount, 0);
  assert.equal(second.lensDeductedCount, 0);
  assert.equal(second.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 4);
  assert.equal(second.world.lensInventory!.sheets.minus_bn.q['1.00|plano'], 2);
  assert.equal(second.world.movements.length, 1);
  assert.equal(second.world.lensMovements.length, 1);
});

test('Scenario 7: Overselling frame or lens is blocked atomically with zero negative stock or partial write', () => {
  // 7a: Frame stock insufficient (request 6 while stock is 5) with valid lenses -> BOTH frame & lens untouched!
  const frameOversell = makeCustomer({
    id: 'inv_oversell_frame',
    lens: 'B.N',
    r: ['-1.00', '-', '-'],
    l: ['-1.00', '-', '-'],
    glassesItems: [
      {
        id: 'gl_of',
        frame: 'Ray-Ban Classic (Black)',
        lens: 'B.N',
        framePrice: 950,
        lensPrice: 400,
        usageType: 'distance',
        r: ['-1.00', '-', '-'],
        l: ['-1.00', '-', '-'],
        invVariantId: 'var_rb_black',
        invQty: 6,
      },
    ],
  });
  const resFrameFail = completeInvoiceInMemory({
    world: makeWorld([frameOversell]),
    customerId: 'inv_oversell_frame',
    nowMs: 12000,
  });
  assert.equal(resFrameFail.ok, false);
  assert.match(resFrameFail.errorMessage || '', /غير كافٍ/);
  assert.equal(resFrameFail.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 5);
  assert.equal(resFrameFail.world.lensInventory!.sheets.minus_bn.q['1.00|plano'], 4);
  assert.equal(resFrameFail.world.movements.length, 0);
  assert.equal(resFrameFail.world.lensMovements.length, 0);
  assert.equal(resFrameFail.world.customers[0].delivered, false);

  // 7b: Valid frame (1 unit) + overselling lens (requests 4 units when only 2 available) -> BOTH untouched!
  const lensOversell = makeCustomer({
    id: 'inv_oversell_lens',
    lens: 'B.N',
    r: ['-2.00', '-0.50', '90'],
    l: ['-2.00', '-0.50', '90'],
    glassesItems: [
      {
        id: 'gl_ol',
        frame: 'Ray-Ban Classic (Black)',
        lens: 'B.N',
        framePrice: 950,
        lensPrice: 400,
        usageType: 'distance',
        r: ['-2.00', '-0.50', '90'],
        l: ['-2.00', '-0.50', '90'],
        invVariantId: 'var_rb_black',
        invQty: 2, // 2 glasses * 2 eyes = 4 lenses needed, only 2 in stock!
      },
    ],
  });
  const resLensFail = completeInvoiceInMemory({
    world: makeWorld([lensOversell]),
    customerId: 'inv_oversell_lens',
    nowMs: 13000,
  });
  assert.equal(resLensFail.ok, false);
  assert.match(resLensFail.errorMessage || '', /رصيد عدسات/);
  assert.equal(resLensFail.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 5);
  assert.equal(resLensFail.world.lensInventory!.sheets.minus_bn.q['2.00|0.50'], 2);
  assert.equal(resLensFail.world.movements.length, 0);
  assert.equal(resLensFail.world.lensMovements.length, 0);
  assert.equal(resLensFail.world.customers[0].delivered, false);
});

test('Historical completed invoice audit distinguishes already_deducted, pending_deduction, insufficient_stock, and unmatched_items', () => {
  const alreadyDone = completeInvoiceInMemory({
    world: makeWorld([
      makeCustomer({
        id: 'hist_done',
        lens: 'B.N',
        r: ['-1.00', '-', '-'],
        l: ['-', '-', '-'],
        glassesItems: [
          {
            id: 'gl_hd',
            frame: 'Ray-Ban Classic (Black)',
            lens: 'B.N',
            framePrice: 950,
            lensPrice: 200,
            usageType: 'distance',
            r: ['-1.00', '-', '-'],
            l: ['-', '-', '-'],
            invVariantId: 'var_rb_black',
            invQty: 1,
          },
        ],
      }),
    ]),
    customerId: 'hist_done',
    nowMs: 14000,
  }).world;

  const pendingHistorical = makeCustomer({
    id: 'hist_pending',
    delivered: true,
    lens: 'PH.G',
    r: ['-1.00', '-', '-'],
    l: ['-', '-', '-'],
    glassesItems: [
      {
        id: 'gl_hp',
        frame: 'Gucci Aura (Gold)',
        lens: 'PH.G',
        framePrice: 1400,
        lensPrice: 200,
        usageType: 'distance',
        r: ['-1.00', '-', '-'],
        l: ['-', '-', '-'],
        invVariantId: 'var_gucci_gold',
        invQty: 1,
      },
    ],
  });

  const insufficientHistorical = makeCustomer({
    id: 'hist_short',
    delivered: true,
    lens: '',
    glassesItems: [
      {
        id: 'gl_hs',
        frame: 'Ray-Ban Classic (Black)',
        lens: '',
        framePrice: 950,
        lensPrice: 0,
        usageType: '',
        r: ['-', '-', '-'],
        l: ['-', '-', '-'],
        invVariantId: 'var_rb_black',
        invQty: 20,
      },
    ],
  });

  const unmatchedTextHistorical = makeCustomer({
    id: 'hist_unmatched',
    delivered: true,
    frame: 'شمبر مكتوب نصاً بدون ربط',
    lens: '',
  });

  const audit = auditCompletedHistoricalInvoices({
    customers: [
      alreadyDone.customers[0],
      pendingHistorical,
      insufficientHistorical,
      unmatchedTextHistorical,
    ],
    variants: alreadyDone.variants,
    branchStock: alreadyDone.branchStock,
    saleLinks: alreadyDone.saleLinks,
    movements: alreadyDone.movements,
    lensInventory: alreadyDone.lensInventory,
    lensLedgers: alreadyDone.lensLedgers,
    lensMovements: alreadyDone.lensMovements,
  });

  const statusById = new Map(audit.map((a) => [a.customer.id, a.status]));
  assert.equal(statusById.get('hist_done'), 'already_deducted');
  assert.equal(statusById.get('hist_pending'), 'pending_deduction');
  assert.equal(statusById.get('hist_short'), 'insufficient_stock');
  assert.equal(statusById.get('hist_unmatched'), 'unmatched_items');
});

test('mapWebOrderToCustomerInput preserves invVariantId and invQty from storefront order items', () => {
  const webOrder: WebOrder = {
    id: 'wo_1',
    orderCode: 'MO-1001',
    invoiceNumber: 'INV-1001',
    orderType: 'standard',
    customerName: 'سارة محمود',
    customerPhone: '01099999999',
    customerAddress: 'القاهرة',
    notes: '',
    items: [
      {
        id: 'item_1',
        productId: 'prod_1',
        variantId: 'var_rb_black',
        productName: 'Ray-Ban Classic',
        category: 'frames',
        colorName: 'Black',
        colorHex: '#111111',
        imageUrl: '',
        framePrice: 950,
        lensName: '',
        lensPrice: 0,
        quantity: 2,
        orderType: 'standard',
      },
    ],
    prescription: null,
    frameSubtotal: 1900,
    lensSubtotal: 0,
    total: 1900,
    status: 'pending',
    source: 'storefront_firebase',
    createdAtMs: 1000,
    updatedAtMs: 1000,
  };

  const mapped = mapWebOrderToCustomerInput(webOrder);
  assert.equal(mapped.glassesItems?.length, 1);
  assert.equal(mapped.glassesItems?.[0].invVariantId, 'var_rb_black');
  assert.equal(mapped.glassesItems?.[0].invQty, 2);
});

test('skipLenses mode deducts frames only and ignores unavailable lenses without touching lensInventory', () => {
  const customer = makeCustomer({
    id: 'inv_frames_only_skip_lenses',
    lens: 'PH.G',
    r: ['-9.75', '-2.50', '10'], // Not in lens inventory!
    l: ['-9.75', '-2.50', '10'],
    glassesItems: [
      {
        id: 'gl_skip_lens',
        frame: 'Ray-Ban Classic (Black)',
        lens: 'PH.G',
        framePrice: 950,
        lensPrice: 400,
        usageType: 'distance',
        r: ['-9.75', '-2.50', '10'],
        l: ['-9.75', '-2.50', '10'],
        invVariantId: 'var_rb_black',
        invQty: 1,
      },
    ],
  });

  const res = completeInvoiceInMemory({
    world: makeWorld([customer]),
    customerId: 'inv_frames_only_skip_lenses',
    nowMs: 15000,
    skipLenses: true,
  });

  assert.equal(res.ok, true);
  assert.equal(res.frameDeductedCount, 1);
  assert.equal(res.lensDeductedCount, 0);
  assert.equal(res.world.variants.find((v) => v.id === 'var_rb_black')!.qty, 4);
  assert.equal(res.world.lensMovements.length, 0);
  assert.equal(res.world.lensInventory!.sheets.minus_phg.q['1.00|plano'], 6);
  assert.equal(res.world.customers[0].delivered, true);
});
