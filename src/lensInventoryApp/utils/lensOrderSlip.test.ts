import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderItemsFromInventory,
  createEmptyOrderDraft,
  formatCompactSlipPower,
  formatOrderQtyLabel,
  formatOrderSlipText,
  groupOrderItemsForSlip,
  isPlanoValue,
  toSlipFractionEntry,
} from './lensOrderSlip';
import { applyQuantityChange, createInitialInventory } from './inventoryLogic';

test('formatOrderQtyLabel formats Arabic optical piece/pair wording accurately', () => {
  assert.equal(formatOrderQtyLabel(1), 'فردة');
  assert.equal(formatOrderQtyLabel(2), 'جوز');
  assert.equal(formatOrderQtyLabel(3), '3 فردة');
  assert.equal(formatOrderQtyLabel(4), 'جوزين');
  assert.equal(formatOrderQtyLabel(6), '3 جوز');
  assert.equal(formatOrderQtyLabel(5), '5 فردة');
});

test('formatCompactSlipPower and isPlanoValue match classic optical slip notation', () => {
  assert.equal(isPlanoValue('plano'), true);
  assert.equal(isPlanoValue('0.00'), true);
  assert.equal(isPlanoValue('+0.00'), true);
  assert.equal(isPlanoValue(''), true);
  assert.equal(isPlanoValue('+0.50'), false);

  assert.equal(formatCompactSlipPower('+1.00'), '+1.0');
  assert.equal(formatCompactSlipPower('+2.00'), '+2.0');
  assert.equal(formatCompactSlipPower('+0.50'), '+0.50');
  assert.equal(formatCompactSlipPower('+2.75'), '+2.75');
  assert.equal(formatCompactSlipPower('-1.75'), '-1.75');
});

test('toSlipFractionEntry handles plano SPH dash and spherical-only standalone power', () => {
  const planoSph = toSlipFractionEntry({
    id: '1',
    key: '1',
    groupTitle: 'بلوكت',
    sph: 'plano',
    cyl: '+1.00',
    qty: 1,
    source: 'manual',
  });
  assert.equal(planoSph.topText, '—');
  assert.equal(planoSph.bottomText, '+1.0');
  assert.equal(planoSph.isPairOrMulti, false);

  const sphericalOnly = toSlipFractionEntry({
    id: '2',
    key: '2',
    groupTitle: 'بلوكت',
    sph: '+2.00',
    cyl: 'plano',
    qty: 1,
    source: 'manual',
  });
  assert.equal(sphericalOnly.topText, '+2.0');
  assert.equal(sphericalOnly.bottomText, null);
  assert.equal(sphericalOnly.qtyLabel, 'فردة');

  const pairItem = toSlipFractionEntry({
    id: '3',
    key: '3',
    groupTitle: 'بلوكت',
    sph: '+0.50',
    cyl: '+0.50',
    qty: 2,
    source: 'manual',
  });
  assert.equal(pairItem.isPairOrMulti, true);
  assert.equal(pairItem.qtyLabel, 'جوز');
});

test('groupOrderItemsForSlip organizes inline singles, multi-qty pairs, and sphericals matching the slip layout', () => {
  const items = [
    { id: '1', key: '1', groupTitle: 'بلوكت', sph: 'plano', cyl: '+1.00', qty: 1, source: 'finished' as const },
    { id: '2', key: '2', groupTitle: 'بلوكت', sph: '+2.75', cyl: '+0.50', qty: 1, source: 'finished' as const },
    { id: '3', key: '3', groupTitle: 'بلوكت', sph: '+1.00', cyl: '+1.75', qty: 1, source: 'manual' as const },
    { id: '4', key: '4', groupTitle: 'بلوكت', sph: '+0.50', cyl: '+0.50', qty: 2, source: 'manual' as const },
    { id: '5', key: '5', groupTitle: 'بلوكت', sph: '+1.00', cyl: '+2.00', qty: 4, source: 'manual' as const },
    { id: '6', key: '6', groupTitle: 'بلوكت', sph: '+2.00', cyl: 'plano', qty: 1, source: 'manual' as const },
  ];

  const groups = groupOrderItemsForSlip(items);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].groupTitle, 'بلوكت');
  assert.equal(groups[0].inlineSingles.length, 3);
  assert.equal(groups[0].multiQtyRows.length, 2);
  assert.equal(groups[0].singleSphericals.length, 1);
  assert.equal(groups[0].totalPieces, 10);

  const text = formatOrderSlipText(groups);
  assert.ok(text.includes('بلوكت'));
  assert.ok(text.includes('—/+1.0  /  +2.75/+0.50  /  +1.0/+1.75'));
  assert.ok(text.includes('+0.50/+0.50   جوز'));
  assert.ok(text.includes('+1.0/+2.0   جوزين'));
  assert.ok(text.includes('+2.0   فردة'));
});

test('buildOrderItemsFromInventory combines finished lenses with manual extra in-stock orders and group title overrides', () => {
  let state = createInitialInventory();
  state = applyQuantityChange(state, 'plus', '1.00', '0.50', '1', 1000).nextData;
  state = applyQuantityChange(state, 'plus', '1.00', '0.50', '0', 2000).nextData; // finished
  state = applyQuantityChange(state, 'plus', '2.00', '0.25', '10', 3000).nextData; // still stocked

  const draft = {
    ...createEmptyOrderDraft(),
    groupTitleOverrides: { plus: 'بلوكت' },
    manualItems: [
      {
        id: 'm1',
        key: 'manual:m1',
        groupTitle: 'بلوكت',
        sheetId: 'plus',
        sph: '+2.00',
        cyl: '+0.25',
        qty: 2,
        source: 'manual' as const,
      },
    ],
  };

  const items = buildOrderItemsFromInventory(state, [], [], draft);
  assert.equal(items.length, 2);
  assert.equal(items[0].groupTitle, 'بلوكت');
  assert.equal(items[0].source, 'finished');
  assert.equal(items[0].sph, '+1.00');
  assert.equal(items[0].cyl, '+0.50');
  assert.equal(items[1].source, 'manual');
  assert.equal(items[1].qty, 2);
});
