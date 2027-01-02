import test from 'node:test';
import assert from 'node:assert/strict';
import { getInvDict } from './i18n';
import {
  ALL_BRANCHES_ID,
  DEFAULT_INVENTORY_CATEGORIES,
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvCountItem,
  InvCountSession,
  InvModel,
  InvMovement,
  InvPurchase,
  InvSaleLink,
  InvVariant,
} from './types';
import {
  buildDefaultBranch,
  buildSanitizedBranchPayload,
  formatBranchActionError,
  getVariantBranchBreakdown,
  isDefaultMainBranch,
  planBranchStockTransfers,
  projectVariantsForBranch,
  resolveEffectiveBranch,
  resolveVariantBranchQty,
} from './lib/branches';
import { makeBarcodeDocId, makeBranchStockId } from './lib/inventoryDb';
import {
  normalizeInvSettings,
  parseThresholdInputValue,
  resolvePresetAfterDimensionChange,
} from './lib/settings';
import {
  buildModelSearchText,
  normalizeSearchText,
  normalizeSku,
  searchInventoryVariants,
} from './lib/search';
import {
  allocateUniqueBarcodes,
  compareBarcodeCodes,
  formatBarcodeFromCounter,
  sanitizeBarcodeValue,
} from './lib/barcode';
import { applyCountScan, summarizeCountItems } from './lib/counting';
import {
  buildBarcodeLabelsPdf,
  computeA4GridLayout,
  computeQrLabelLayout,
  DEFAULT_QR_LABEL_CONFIG,
  expandPrintableLabels,
  formatLabelPriceParts,
  formatLabelProductName,
  getLabelPresetDimensions,
  getMaxDrawableLabelQrMm,
  getQrLabelTheme,
  normalizeQrLabelConfig,
  QR_LABEL_SIZE_PRESETS,
  QR_LABEL_THEME_LIST,
  resolveLabelQrPayload,
  splitProductNameLines,
  variantsToPrintableLabels,
} from './lib/labelPdf';
import { validateExcelImportRows } from './lib/excel';
import {
  buildCameraConstraintAttempts,
  buildCameraVideoTransform,
  buildMacroFocusConstraints,
  buildMacroVideoConstraints,
  computeRecommendedMacroZoom,
  enhanceQrImageDataContrast,
  extractMacroCapabilities,
  formatCameraErrorMessage,
  getNextCameraRotation,
  isFrameLikelyBlack,
  isIosUserAgent,
  normalizeCameraRotation,
  pickPreferredMacroCamera,
  rankCamerasForMacro,
} from './lib/macroCamera';
import { buildInventoryReports } from './lib/reports';
import {
  buildInventoryBackupPayload,
  detectNonInventoryBackupKind,
  parseInventoryBackupPayload,
} from './lib/backup';
import {
  buildSaleLinesFromVariantSelection,
  buildSaleOutMovementId,
  buildSaleRestoreMovementId,
  computeSaleDeduction,
  computeSaleReconciliation,
  computeSaleRestore,
} from './lib/saleIntegration';
import {
  buildGitHubCatalogTemplateJson,
  extractCategoriesFromTypesTs,
  mapGitHubItemsToImportRows,
  parseCsvInventoryText,
  parseGitHubInventoryText,
  parseGitHubRepoUrl,
  rankGitHubInventoryFiles,
  sanitizeGitHubRelativePath,
} from './lib/githubImport';

function makeDefaultCategories(): InvCategory[] {
  return DEFAULT_INVENTORY_CATEGORIES.map((c) => ({
    ...c,
    ownerId: 'owner_1',
    status: 'active',
  }));
}

function makeFashion205Fixture(): { model: InvModel; variants: InvVariant[] } {
  const model: InvModel = {
    id: 'mdl_fashion205',
    ownerId: 'owner_1',
    sku: 'FASH-205',
    skuNormalized: 'FASH-205',
    name: 'FASHION 205',
    brand: 'MIDO',
    categoryId: 'cat_fashion_metal',
    size: '52-18-140',
    notes: 'إطار طبي أنيق',
    status: 'active',
    variantCount: 3,
    searchText: buildModelSearchText({
      sku: 'FASH-205',
      name: 'FASHION 205',
      brand: 'MIDO',
      size: '52-18-140',
      categoryName: 'Fashion Metal',
      categoryNameAr: 'فاشون معدن',
    }),
  };

  const variants: InvVariant[] = [
    {
      id: 'var_fash205_black',
      ownerId: 'owner_1',
      modelId: model.id,
      colorName: 'Black',
      qty: 10,
      price: 950,
      barcode: 'MO00000001',
      lowStockThreshold: 3,
      status: 'active',
      sku: 'FASH-205',
      modelName: 'FASHION 205',
      brand: 'MIDO',
      categoryId: 'cat_fashion_metal',
      size: '52-18-140',
    },
    {
      id: 'var_fash205_brown',
      ownerId: 'owner_1',
      modelId: model.id,
      colorName: 'Brown',
      qty: 6,
      price: 950,
      barcode: 'MO00000002',
      lowStockThreshold: 3,
      status: 'active',
      sku: 'FASH-205',
      modelName: 'FASHION 205',
      brand: 'MIDO',
      categoryId: 'cat_fashion_metal',
      size: '52-18-140',
    },
    {
      id: 'var_fash205_gold',
      ownerId: 'owner_1',
      modelId: model.id,
      colorName: 'Gold',
      qty: 4,
      price: 990,
      barcode: 'MO00000003',
      lowStockThreshold: 3,
      status: 'active',
      sku: 'FASH-205',
      modelName: 'FASHION 205',
      brand: 'MIDO',
      categoryId: 'cat_fashion_metal',
      size: '52-18-140',
    },
  ];

  return { model, variants };
}

test('default categories match the 6 required optical eyewear categories', () => {
  assert.equal(DEFAULT_INVENTORY_CATEGORIES.length, 6);
  assert.deepEqual(
    DEFAULT_INVENTORY_CATEGORIES.map((c) => c.name),
    [
      'Fashion Metal',
      'Fashion Plastic',
      'Fashion Estate',
      'TR',
      "Men's Sunglasses",
      "Women's Sunglasses",
    ]
  );
});

test('Arabic normalization and unified search across barcode, SKU, model, brand, color, and category', () => {
  assert.equal(normalizeSearchText('إِطَارٌ شَمْسِيّ'), 'اطار شمسي');
  assert.equal(normalizeSearchText('فاشون إستيت'), normalizeSearchText('فاشون استيت'));
  assert.equal(normalizeSku('  fash 205  '), 'FASH-205');

  const categories = makeDefaultCategories();
  const { model, variants } = makeFashion205Fixture();

  const byBarcode = searchInventoryVariants({
    query: 'MO00000002',
    variants,
    models: [model],
    categories,
  });
  assert.equal(byBarcode.length, 1);
  assert.equal(byBarcode[0].variant.colorName, 'Brown');

  const byArabicNotes = searchInventoryVariants({
    query: 'اطار',
    variants,
    models: [model],
    categories,
  });
  assert.equal(byArabicNotes.length, 3);

  const byBrandAndColor = searchInventoryVariants({
    query: 'mido gold',
    variants,
    models: [model],
    categories,
  });
  assert.equal(byBrandAndColor.length, 1);
  assert.equal(byBrandAndColor[0].variant.id, 'var_fash205_gold');
});

test('Code 128 barcode generator formats sequential unique codes and avoids collisions', () => {
  assert.equal(formatBarcodeFromCounter(1), 'MO00000001');
  assert.equal(formatBarcodeFromCounter(42), 'MO00000042');
  assert.equal(sanitizeBarcodeValue(' mo-205 / black '), 'MO-205BLACK');

  const existing = new Set(['MO00000001', 'MO00000002', 'CUSTOM99']);
  const alloc = allocateUniqueBarcodes({
    count: 3,
    existingBarcodes: existing,
    startCounter: 1,
    requestedCodes: ['CUSTOM99', 'CUSTOM100', undefined],
  });

  // First collides with CUSTOM99 so it gets MO00000003; second keeps CUSTOM100; third gets MO00000004
  assert.deepEqual(alloc.codes, ['MO00000003', 'CUSTOM100', 'MO00000004']);
  assert.equal(new Set(alloc.codes).size, 3);
  assert.equal(alloc.nextCounter, 5);

  // Gap recycling: when MO00000002 & MO00000004 were permanently deleted, reuse lowest freed codes
  // while keeping nextCounter >= startCounter (strictly monotonic for Firestore rules).
  const withGaps = new Set(['MO00000001', 'MO00000003', 'MO00000005']);
  const singleReuse = allocateUniqueBarcodes({
    count: 1,
    existingBarcodes: withGaps,
    startCounter: 6,
    reuseGaps: true,
  });
  assert.deepEqual(singleReuse.codes, ['MO00000002']);
  assert.equal(singleReuse.nextCounter, 6);

  const multiReuse = allocateUniqueBarcodes({
    count: 3,
    existingBarcodes: withGaps,
    startCounter: 6,
    reuseGaps: true,
  });
  assert.deepEqual(multiReuse.codes, ['MO00000002', 'MO00000004', 'MO00000006']);
  assert.equal(multiReuse.nextCounter, 7);

  // When no gaps exist, allocate next sequential code normally
  const noGaps = new Set(['MO00000001', 'MO00000002', 'MO00000003']);
  const seqNext = allocateUniqueBarcodes({
    count: 1,
    existingBarcodes: noGaps,
    startCounter: 4,
    reuseGaps: true,
  });
  assert.deepEqual(seqNext.codes, ['MO00000004']);
  assert.equal(seqNext.nextCounter, 5);

  // Labels page name renamed to ملصقات QR / QR Labels
  assert.equal(getInvDict('ar').nav.labels, 'ملصقات QR');
  assert.equal(getInvDict('en').nav.labels, 'QR Labels');

  // Natural numeric QR code sorting (lowest -> highest & highest -> lowest)
  const unsortedCodes = ['MO00000010', 'MO00000002', '', 'MO00000001', 'MO9', 'MO10'];
  assert.deepEqual([...unsortedCodes].sort(compareBarcodeCodes), [
    'MO00000001',
    'MO00000002',
    'MO9',
    'MO00000010',
    'MO10',
    '',
  ]);
  assert.ok(compareBarcodeCodes('MO00000002', 'MO00000010') < 0);
  assert.ok(compareBarcodeCodes('MO2', 'MO10') < 0);
});

test('smart counting increments repeated scans and calculates shortages and surpluses without mutating stock', () => {
  const { variants } = makeFashion205Fixture();
  const black = variants[0]; // qty 10
  const brown = variants[1]; // qty 6

  let map = new Map<string, InvCountItem>();
  map = applyCountScan({
    items: map,
    variant: black,
    sessionId: 'cnt_1',
    ownerId: 'owner_1',
  }).nextMap;
  map = applyCountScan({
    items: map,
    variant: black,
    sessionId: 'cnt_1',
    ownerId: 'owner_1',
  }).nextMap;

  assert.equal(map.get(black.id)?.countedQty, 2);
  assert.equal(map.get(black.id)?.delta, -8);

  map = applyCountScan({
    items: map,
    variant: brown,
    sessionId: 'cnt_1',
    ownerId: 'owner_1',
    setExactCount: 8,
  }).nextMap;

  const summary = summarizeCountItems(Array.from(map.values()));
  assert.equal(summary.totalExpected, 16);
  assert.equal(summary.totalCounted, 10);
  assert.equal(summary.totalShortage, 8);
  assert.equal(summary.totalSurplus, 2);
  assert.equal(summary.itemsWithDiff, 2);
});

test('label PDF layout presets, copy expansion, and A4 grid placement calculations', () => {
  const { variants } = makeFashion205Fixture();
  assert.deepEqual(getLabelPresetDimensions('thermal_40x60'), { widthMm: 40, heightMm: 60 });
  assert.deepEqual(getLabelPresetDimensions('thermal_50x30'), { widthMm: 50, heightMm: 30 });
  assert.deepEqual(getLabelPresetDimensions('thermal_40x20'), { widthMm: 40, heightMm: 20 });

  for (const [width, height] of [[472, 236], [590, 354], [1000, 600]]) {
    const label = computeQrLabelLayout(width, height);
    // QR sits on the left side and fills ~90% of label height (capped at 56% width)
    assert.equal(label.isPortrait, false);
    assert.ok(label.qrX < label.textX);
    assert.ok(label.qrX + label.qrSize < label.textX);
    assert.ok(label.qrSize >= Math.round(height * 0.85));
    assert.ok(label.textCenterX > label.qrX + label.qrSize);
    assert.ok(label.brandY < label.colorY);
    assert.ok(label.colorY < label.priceY);
    assert.ok(label.priceY < label.codeY);
    assert.ok(label.qrSize >= 96);
  }

  // Portrait 40x60 mm (4x6 cm -> 800x1200 px at 20 px/mm) places centered QR on top & details below
  const portraitLabel = computeQrLabelLayout(800, 1200);
  assert.equal(portraitLabel.isPortrait, true);
  assert.ok(portraitLabel.qrSize >= 600);
  assert.ok(portraitLabel.dividerY && portraitLabel.dividerY > portraitLabel.qrY + portraitLabel.qrSize);
  assert.ok(portraitLabel.brandY > (portraitLabel.dividerY ?? 0));
  assert.ok(portraitLabel.brandY < portraitLabel.colorY);
  assert.ok(portraitLabel.colorY < portraitLabel.priceY);
  assert.ok(portraitLabel.priceY < portraitLabel.codeY);

  const expanded = expandPrintableLabels([
    { variantId: 'v1', modelName: 'FASHION 205', brand: 'MIDO', colorName: 'Black', barcode: 'MO00000001', sku: 'FASH-205', copies: 3 },
    { variantId: 'v2', modelName: 'FASHION 205', brand: 'MIDO', colorName: 'Gold', barcode: 'MO00000003', sku: 'FASH-205', copies: 2 },
  ]);
  assert.equal(expanded.length, 5);

  const printableVariants = variantsToPrintableLabels(variants);
  assert.equal(printableVariants[0].barcode, 'MO00000001');
  assert.equal(printableVariants[0].brand, 'MIDO');
  assert.equal(printableVariants[0].colorName, 'Black');
  assert.equal(printableVariants[0].price, 950);

  const a4 = computeA4GridLayout(30, 50, 30);
  assert.equal(a4.cols, 3);
  assert.equal(a4.rows, 8);
  assert.equal(a4.perPage, 24);
  assert.equal(a4.placements.length, 30);
  assert.equal(a4.placements[0].pageIndex, 0);
  assert.equal(a4.placements[24].pageIndex, 1);
});

test('Excel import validator groups multi-color models and flags duplicate SKUs, barcodes, and unknown categories', () => {
  const categories = makeDefaultCategories();
  const { model, variants } = makeFashion205Fixture();

  const validation = validateExcelImportRows({
    existingModels: [model],
    existingVariants: variants,
    categories,
    defaultThreshold: 3,
    rawRows: [
      {
        rowNumber: 2,
        sku: 'NEW-301',
        modelName: 'TR CLASSIC 301',
        brand: 'MIDO',
        category: 'TR',
        size: '54-17-142',
        notes: '',
        colorName: 'Matte Black',
        qty: 8,
        price: 750,
        lowStockThreshold: 2,
        barcode: '',
      },
      {
        rowNumber: 3,
        sku: 'NEW-301',
        modelName: 'TR CLASSIC 301',
        brand: 'MIDO',
        category: 'TR',
        size: '54-17-142',
        notes: '',
        colorName: 'Blue',
        qty: 5,
        price: 750,
        lowStockThreshold: 2,
        barcode: 'NEWBC301',
      },
      {
        rowNumber: 4,
        sku: 'FASH-205', // Duplicate existing SKU
        modelName: 'FASHION 205',
        brand: 'MIDO',
        category: 'Fashion Metal',
        size: '52-18-140',
        notes: '',
        colorName: 'Silver',
        qty: 4,
        price: 900,
        lowStockThreshold: 3,
        barcode: 'MO00000001', // Duplicate existing barcode
      },
      {
        rowNumber: 5,
        sku: 'NEW-302',
        modelName: 'BAD CAT',
        brand: 'MIDO',
        category: 'NonExistentCategory',
        size: '',
        notes: '',
        colorName: 'Red',
        qty: 2,
        price: 500,
        lowStockThreshold: 1,
        barcode: '',
      },
    ],
  });

  assert.equal(validation.validCount, 2);
  assert.equal(validation.errorCount, 2);
  assert.equal(validation.groupedModelsCount, 1);
  assert.equal(validation.rows[0].isValid, true);
  assert.equal(validation.rows[1].isValid, true);
  assert.equal(validation.rows[2].isValid, false);
  assert.ok(validation.rows[2].errors.length >= 2);
  assert.equal(validation.rows[3].isValid, false);
});

test('reports compute totals, net sales, fast/slow movers, shortages, and exclude any purchase cost/profit fields', () => {
  const categories = makeDefaultCategories();
  const { model, variants } = makeFashion205Fixture();
  // Set Gold to low stock (2 <= 3) and add a 0-qty variant for out-of-stock
  variants[2].qty = 2;
  const zeroVariant: InvVariant = {
    ...variants[0],
    id: 'var_fash205_silver',
    colorName: 'Silver',
    qty: 0,
    barcode: 'MO00000004',
  };
  const allVariants = [...variants, zeroVariant];

  const movements: InvMovement[] = [
    {
      id: 'm1',
      ownerId: 'owner_1',
      type: 'purchase_in',
      variantId: variants[0].id,
      modelId: model.id,
      modelName: model.name,
      colorName: 'Black',
      sku: model.sku,
      barcode: variants[0].barcode,
      qtyBefore: 5,
      qtyAfter: 10,
      delta: 5,
      reason: 'توريد',
      source: 'inventory_website',
      refType: 'purchase',
      refId: 'pur_1',
      createdAtMs: 1000,
    },
    {
      id: 'm2',
      ownerId: 'owner_1',
      type: 'sale_out',
      variantId: variants[0].id,
      modelId: model.id,
      modelName: model.name,
      colorName: 'Black',
      sku: model.sku,
      barcode: variants[0].barcode,
      qtyBefore: 12,
      qtyAfter: 10,
      delta: -2,
      reason: 'فاتورة',
      source: 'mido_app',
      refType: 'sale',
      refId: 'cust_1',
      createdAtMs: 2000,
    },
    {
      id: 'm3',
      ownerId: 'owner_1',
      type: 'damaged',
      variantId: variants[1].id,
      modelId: model.id,
      modelName: model.name,
      colorName: 'Brown',
      sku: model.sku,
      barcode: variants[1].barcode,
      qtyBefore: 7,
      qtyAfter: 6,
      delta: -1,
      reason: 'كسر',
      source: 'mido_app',
      refType: 'manual',
      refId: 'op_1',
      createdAtMs: 3000,
    },
  ];

  const purchases: InvPurchase[] = [
    {
      id: 'pur_1',
      ownerId: 'owner_1',
      date: '2026-12-07',
      supplier: 'مورد السلام',
      lines: [
        {
          variantId: variants[0].id,
          modelId: model.id,
          modelName: model.name,
          colorName: 'Black',
          barcode: variants[0].barcode,
          qty: 5,
        },
      ],
      note: '',
      createdAtMs: 1000,
    },
  ];

  const counts: InvCountSession[] = [
    {
      id: 'cnt_1',
      ownerId: 'owner_1',
      title: 'جرد شهري',
      status: 'approved',
      startedAtMs: 4000,
      approvedAtMs: 4500,
      totalExpected: 10,
      totalCounted: 9,
      totalShortage: 1,
      totalSurplus: 0,
      note: '',
    },
  ];

  const report = buildInventoryReports({
    categories,
    models: [model],
    variants: allVariants,
    movements,
    purchases,
    counts,
    filter: {},
  });

  assert.equal(report.totalModels, 1);
  assert.equal(report.totalVariants, 4);
  assert.equal(report.totalQty, 18); // 10 + 6 + 2 + 0
  assert.equal(report.totalSoldQty, 2);
  assert.equal(report.totalPurchasedQty, 5);
  assert.equal(report.outOfStockVariants.length, 1);
  assert.equal(report.lowStockVariants.length, 1);
  assert.equal(report.shortages.damagedUnits, 1);
  assert.equal(report.shortages.countSessionShortageUnits, 1);

  const reportJson = JSON.stringify(report).toLowerCase();
  assert.equal(reportJson.includes('purchaseprice'), false);
  assert.equal(reportJson.includes('profit'), false);
});

test('backup payload serialization produces consistent hash and parses cleanly', () => {
  const categories = makeDefaultCategories();
  const { model, variants } = makeFashion205Fixture();
  const payload = buildInventoryBackupPayload({
    categories,
    models: [model],
    variants,
    images: [],
    movements: [],
    purchases: [],
    saleLinks: [],
    exportedAtMs: 1700000000000,
  });
  const parsed = parseInventoryBackupPayload(JSON.stringify(payload));
  assert.ok(parsed);
  assert.equal(parsed.hash, payload.hash);
  assert.equal(parsed.models[0].sku, 'FASH-205');
  assert.equal(parsed.models[0].id, model.id);
  assert.equal(parsed.variants.length, variants.length);
  assert.equal(parsed.variants[0].id, variants[0].id);
  assert.equal(parsed.variants[0].barcode, variants[0].barcode);
  assert.equal(parsed.variants.reduce((sum, item) => sum + item.qty, 0), variants.reduce((sum, item) => sum + item.qty, 0));
  assert.equal(parseInventoryBackupPayload('{"version":99}'), null);
});

test('invoice sale lifecycle: deduct on delivery once, block negative stock, restore once on cancel, and do not touch stock on customer delete alone', () => {
  const { variants } = makeFashion205Fixture();
  const black = variants[0]; // qty 10
  const customerId = 'cust_1001';

  const lines = buildSaleLinesFromVariantSelection([{ variant: black, qty: 2 }]);
  const pendingLink: InvSaleLink = {
    customerId,
    ownerId: 'owner_1',
    lines,
    state: 'pending',
  };

  // 1) Delivery deducts once
  const firstDeduct = computeSaleDeduction({
    link: pendingLink,
    variants,
    existingMovements: [],
    source: 'mido_app',
    nowMs: 10_000,
  });
  assert.equal(firstDeduct.applied, true);
  assert.equal(firstDeduct.nextLink.state, 'deducted');
  assert.equal(firstDeduct.nextVariants.find((v) => v.id === black.id)?.qty, 8);
  assert.equal(firstDeduct.newMovements.length, 1);
  assert.equal(
    firstDeduct.newMovements[0].id,
    buildSaleOutMovementId(customerId, lines[0].lineId)
  );

  // 2) Duplicate delivery attempt is a strict no-op (never deducts twice)
  const secondDeduct = computeSaleDeduction({
    link: firstDeduct.nextLink,
    variants: firstDeduct.nextVariants,
    existingMovements: firstDeduct.newMovements,
    source: 'mido_app',
    nowMs: 11_000,
  });
  assert.equal(secondDeduct.applied, false);
  assert.equal(secondDeduct.alreadyDone, true);
  assert.equal(secondDeduct.nextVariants.find((v) => v.id === black.id)?.qty, 8);

  // 3) Cancelling the sale restores stock once
  const firstRestore = computeSaleRestore({
    link: firstDeduct.nextLink,
    variants: firstDeduct.nextVariants,
    existingMovements: firstDeduct.newMovements,
    source: 'mido_app',
    cancelReason: 'العميل ألغى الطلب',
    nowMs: 12_000,
  });
  assert.equal(firstRestore.applied, true);
  assert.equal(firstRestore.nextLink.state, 'cancelled');
  assert.equal(firstRestore.nextVariants.find((v) => v.id === black.id)?.qty, 10);
  assert.equal(
    firstRestore.newMovements[0].id,
    buildSaleRestoreMovementId(customerId, lines[0].lineId)
  );

  // 4) Cancelling a second time is a strict no-op (never restores twice)
  const secondRestore = computeSaleRestore({
    link: firstRestore.nextLink,
    variants: firstRestore.nextVariants,
    existingMovements: [...firstDeduct.newMovements, ...firstRestore.newMovements],
    source: 'mido_app',
    nowMs: 13_000,
  });
  assert.equal(secondRestore.applied, false);
  assert.equal(secondRestore.alreadyDone, true);
  assert.equal(secondRestore.nextVariants.find((v) => v.id === black.id)?.qty, 10);

  // 5) Insufficient stock sets shortfall without negative inventory
  const hugeLines = buildSaleLinesFromVariantSelection([{ variant: variants[2], qty: 99 }]); // Gold qty 4
  const shortfallRes = computeSaleDeduction({
    link: {
      customerId: 'cust_1002',
      ownerId: 'owner_1',
      lines: hugeLines,
      state: 'pending',
    },
    variants,
    existingMovements: [],
    source: 'mido_app',
  });
  assert.equal(shortfallRes.applied, false);
  assert.equal(shortfallRes.shortfall, true);
  assert.equal(shortfallRes.nextLink.state, 'shortfall');
  assert.equal(shortfallRes.nextVariants.find((v) => v.id === variants[2].id)?.qty, 4);

  // 6) Unlinked / repair invoice (0 lines) makes zero inventory changes
  const unlinkedRes = computeSaleDeduction({
    link: {
      customerId: 'repair_only',
      ownerId: 'owner_1',
      lines: [],
      state: 'pending',
    },
    variants,
    existingMovements: [],
    source: 'mido_app',
  });
  assert.equal(unlinkedRes.applied, false);
  assert.equal(unlinkedRes.newMovements.length, 0);
});

test('GitHub repository URL validation and SSRF path sanitization accept GitHub repos and reject non-GitHub or traversal inputs', () => {
  const parsed = parseGitHubRepoUrl('https://github.com/AHMEDKG85/Mido-Optics-Glasses.git');
  assert.ok(parsed);
  assert.equal(parsed.owner, 'AHMEDKG85');
  assert.equal(parsed.repo, 'Mido-Optics-Glasses');
  assert.equal(parsed.canonicalGitUrl, 'https://github.com/AHMEDKG85/Mido-Optics-Glasses.git');

  const blobParsed = parseGitHubRepoUrl(
    'https://github.com/AHMEDKG85/Mido-Optics-Glasses/blob/main/data/glasses-catalog.json'
  );
  assert.ok(blobParsed);
  assert.equal(blobParsed.branchHint, 'main');
  assert.equal(blobParsed.filePathHint, 'data/glasses-catalog.json');

  assert.equal(parseGitHubRepoUrl('https://evil.example.com/AHMEDKG85/repo'), null);
  assert.equal(parseGitHubRepoUrl('http://127.0.0.1:3000/test/repo'), null);

  assert.equal(sanitizeGitHubRelativePath('/data/catalog.json'), 'data/catalog.json');
  assert.equal(sanitizeGitHubRelativePath('../../etc/passwd'), null);
  assert.equal(sanitizeGitHubRelativePath('bad\\path.json'), null);
});

test('GitHub catalog ranking, JSON/CSV/backup parsing, and import validation map cleanly into inventory rows', () => {
  const ranked = rankGitHubInventoryFiles([
    'package.json',
    'firebase-blueprint.json',
    'README.md',
    'notes/extra.json',
    'data/glasses-catalog.json',
  ]);
  assert.deepEqual(ranked, ['data/glasses-catalog.json', 'notes/extra.json']);

  const categories = makeDefaultCategories();
  const templateJson = buildGitHubCatalogTemplateJson(categories);
  const parsedTemplate = parseGitHubInventoryText('glasses-catalog.json', templateJson);
  assert.ok(parsedTemplate);
  assert.equal(parsedTemplate.kind, 'catalog');
  assert.equal(parsedTemplate.items.length, 3);
  assert.equal(parsedTemplate.items[0].sku, 'MDO-F205');
  assert.equal(parsedTemplate.items[0].colorName, 'أسود × ذهبي');

  const mapped = mapGitHubItemsToImportRows({
    items: parsedTemplate.items,
    existingModels: [],
    existingVariants: [],
    categories,
    defaultThreshold: 3,
  });
  assert.equal(mapped.validCount, 3);
  assert.equal(mapped.errorCount, 0);
  assert.equal(mapped.groupedModelsCount, 2);

  // CSV parsing with quoted values and Arabic headers
  const csvSample =
    'sku,modelName,brand,category,colorName,qty,price,size\n' +
    'CSV-101,"TR Frame, Sport",MIDO,TR,Matte Blue,7,820,53-18-140\n';
  const csvItems = parseCsvInventoryText(csvSample);
  assert.equal(csvItems.length, 1);
  assert.equal(csvItems[0].modelName, 'TR Frame, Sport');
  assert.equal(csvItems[0].qty, 7);
  assert.equal(csvItems[0].price, 820);

  // Backup v1 JSON payload support
  const { model, variants } = makeFashion205Fixture();
  const backupJson = JSON.stringify({
    version: 1,
    exportedAtMs: 1700000000000,
    hash: 'abc',
    categories,
    models: [model],
    variants,
    images: [],
    movements: [],
    purchases: [],
    saleLinks: [],
  });
  const parsedBackup = parseGitHubInventoryText('backup.json', backupJson);
  assert.ok(parsedBackup);
  assert.equal(parsedBackup.kind, 'backup');
  assert.equal(parsedBackup.items.length, 3);

  // Category extraction from Mido-Optics-Glasses src/inventory/types.ts
  const catsFromTs = extractCategoriesFromTypesTs(`
    export const DEFAULT_INVENTORY_CATEGORIES = [
      { id: 'cat_fashion_metal', name: 'Fashion Metal', nameAr: 'فاشون معدن', slug: 'fashion-metal', sortOrder: 1, isDefault: true },
      { id: 'cat_tr', name: 'TR', nameAr: 'TR', slug: 'tr', sortOrder: 4, isDefault: true },
    ];
  `);
  assert.equal(catsFromTs.length, 2);
  assert.equal(catsFromTs[0].nameAr, 'فاشون معدن');
});

test('Multi-branch projection, breakdown, branch-scoped invoice deduction/restore, reports, and backup round-trip', () => {
  const categories = makeDefaultCategories();
  const { model, variants } = makeFashion205Fixture();
  const black = variants[0]; // default qty: 10
  const mainBranch = buildDefaultBranch('owner_1');
  const nasrBranch: InvBranch = {
    id: 'branch_nasr',
    ownerId: 'owner_1',
    code: 'NASR',
    name: 'Nasr City',
    nameAr: 'فرع مدينة نصر',
    sortOrder: 2,
    isDefault: false,
    status: 'active',
  };
  const branches = [mainBranch, nasrBranch];

  const branchStock: InvBranchStock[] = [
    {
      id: makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, black.id),
      ownerId: 'owner_1',
      branchId: DEFAULT_MAIN_BRANCH_ID,
      variantId: black.id,
      modelId: model.id,
      qty: 7,
      lowStockThreshold: 2,
    },
    {
      id: makeBranchStockId(nasrBranch.id, black.id),
      ownerId: 'owner_1',
      branchId: nasrBranch.id,
      variantId: black.id,
      modelId: model.id,
      qty: 3,
      lowStockThreshold: 1,
    },
  ];

  // 1) Branch quantity resolution & projection (all vs specific branch)
  assert.equal(
    resolveVariantBranchQty({ variant: black, branchId: DEFAULT_MAIN_BRANCH_ID, branchStock }),
    7
  );
  assert.equal(
    resolveVariantBranchQty({ variant: black, branchId: nasrBranch.id, branchStock }),
    3
  );
  assert.equal(
    resolveVariantBranchQty({ variant: black, branchId: ALL_BRANCHES_ID, branchStock }),
    10
  );

  const nasrProjected = projectVariantsForBranch({
    variants,
    branchId: nasrBranch.id,
    branchStock,
  });
  assert.equal(nasrProjected.find((v) => v.id === black.id)?.qty, 3);
  assert.equal(nasrProjected.find((v) => v.id === variants[1].id)?.qty, 0);

  const breakdown = getVariantBranchBreakdown({ variant: black, branches, branchStock });
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].branch.code, 'MAIN');
  assert.equal(breakdown[0].qty, 7);
  assert.equal(breakdown[1].branch.code, 'NASR');
  assert.equal(breakdown[1].qty, 3);

  // 2) Legacy fallback applies ONLY to main branch when variant has 0 branchStock rows
  assert.equal(
    resolveVariantBranchQty({ variant: variants[1], branchId: DEFAULT_MAIN_BRANCH_ID, branchStock }),
    6
  );
  assert.equal(
    resolveVariantBranchQty({ variant: variants[1], branchId: nasrBranch.id, branchStock }),
    0
  );

  // 3) Branch-scoped sale deduction only deducts from NASR and leaves MAIN untouched
  const lines = buildSaleLinesFromVariantSelection([{ variant: black, qty: 2 }]);
  const nasrSaleLink: InvSaleLink = {
    customerId: 'cust_nasr_1',
    ownerId: 'owner_1',
    branchId: nasrBranch.id,
    branchName: nasrBranch.nameAr,
    lines,
    state: 'pending',
  };

  const deductRes = computeSaleDeduction({
    link: nasrSaleLink,
    variants,
    branchStock,
    existingMovements: [],
    source: 'mido_app',
    nowMs: 20_000,
  });
  assert.equal(deductRes.applied, true);
  assert.equal(deductRes.nextLink.state, 'deducted');
  assert.equal(deductRes.newMovements[0].branchId, nasrBranch.id);
  assert.equal(deductRes.newMovements[0].qtyBefore, 3);
  assert.equal(deductRes.newMovements[0].qtyAfter, 1);
  assert.equal(
    deductRes.nextBranchStock?.find((s) => s.branchId === nasrBranch.id && s.variantId === black.id)?.qty,
    1
  );
  assert.equal(
    deductRes.nextBranchStock?.find((s) => s.branchId === DEFAULT_MAIN_BRANCH_ID && s.variantId === black.id)?.qty,
    7
  );
  assert.equal(deductRes.nextVariants.find((v) => v.id === black.id)?.qty, 8);

  // 4) Cancelling restores strictly back to NASR branch
  const restoreRes = computeSaleRestore({
    link: deductRes.nextLink,
    variants: deductRes.nextVariants,
    branchStock: deductRes.nextBranchStock,
    existingMovements: deductRes.newMovements,
    source: 'mido_app',
    nowMs: 21_000,
  });
  assert.equal(restoreRes.applied, true);
  assert.equal(restoreRes.nextLink.state, 'cancelled');
  assert.equal(restoreRes.newMovements[0].branchId, nasrBranch.id);
  assert.equal(
    restoreRes.nextBranchStock?.find((s) => s.branchId === nasrBranch.id && s.variantId === black.id)?.qty,
    3
  );
  assert.equal(restoreRes.nextVariants.find((v) => v.id === black.id)?.qty, 10);

  // 5) Reports byBranch aggregation and branchId filtering (with zero purchase cost/profit)
  const reportAll = buildInventoryReports({
    branches,
    branchStock: deductRes.nextBranchStock,
    categories,
    models: [model],
    variants: deductRes.nextVariants,
    movements: deductRes.newMovements,
    purchases: [],
    counts: [],
    filter: {},
  });
  assert.equal(reportAll.byBranch.length, 2);
  const nasrReportRow = reportAll.byBranch.find((b) => b.branchId === nasrBranch.id);
  assert.ok(nasrReportRow);
  assert.equal(nasrReportRow.soldQty, 2);
  assert.equal('cost' in nasrReportRow, false);
  assert.equal('profit' in nasrReportRow, false);

  const reportNasrOnly = buildInventoryReports({
    branches,
    branchStock: deductRes.nextBranchStock,
    categories,
    models: [model],
    variants: deductRes.nextVariants,
    movements: deductRes.newMovements,
    purchases: [],
    counts: [],
    filter: { branchId: nasrBranch.id },
  });
  assert.equal(reportNasrOnly.filteredVariants.find((v) => v.id === black.id)?.qty, 1);

  // 6) Backup payload round-trip preserves branches & branchStock
  const backup = buildInventoryBackupPayload({
    branches,
    branchStock,
    categories,
    models: [model],
    variants,
    images: [],
    movements: [],
    purchases: [],
    saleLinks: [nasrSaleLink],
  });
  const reparsed = parseInventoryBackupPayload(JSON.stringify(backup));
  assert.ok(reparsed);
  assert.equal(reparsed.branches?.length, 2);
  assert.equal(reparsed.branchStock?.length, 2);
});

test('Owner-scoped barcode doc IDs prevent cross-owner collisions and default branch fallback handles empty branches', () => {
  const docOwnerA = makeBarcodeDocId('uid_owner_alpha', 'mo 00000001');
  const docOwnerB = makeBarcodeDocId('uid_owner_beta', 'MO00000001');
  assert.notEqual(docOwnerA, docOwnerB);
  assert.match(docOwnerA, /^uid_owner_alpha__MO_00000001$/);
  assert.match(docOwnerB, /^uid_owner_beta__MO00000001$/);

  const fallback = resolveEffectiveBranch([], undefined, 'ar');
  assert.equal(fallback.branch.id, DEFAULT_MAIN_BRANCH_ID);
  assert.equal(fallback.isConsolidatedAll, false);
});

test('computeSaleReconciliation reconciles deducted sales atomically across quantity edits, swaps, branch changes, cancellations, and blocks overselling', () => {
  const { model, variants } = makeFashion205Fixture();
  const black = variants[0]; // qty 10
  const brown = variants[1]; // qty 6
  const nasrBranchId = 'branch_nasr';

  const branchStock: InvBranchStock[] = [
    {
      id: makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, black.id),
      ownerId: 'owner_1',
      branchId: DEFAULT_MAIN_BRANCH_ID,
      variantId: black.id,
      modelId: model.id,
      qty: 6,
      lowStockThreshold: 2,
    },
    {
      id: makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, brown.id),
      ownerId: 'owner_1',
      branchId: DEFAULT_MAIN_BRANCH_ID,
      variantId: brown.id,
      modelId: model.id,
      qty: 4,
      lowStockThreshold: 2,
    },
    {
      id: makeBranchStockId(nasrBranchId, black.id),
      ownerId: 'owner_1',
      branchId: nasrBranchId,
      variantId: black.id,
      modelId: model.id,
      qty: 4,
      lowStockThreshold: 1,
    },
    {
      id: makeBranchStockId(nasrBranchId, brown.id),
      ownerId: 'owner_1',
      branchId: nasrBranchId,
      variantId: brown.id,
      modelId: model.id,
      qty: 2,
      lowStockThreshold: 1,
    },
  ];

  const initialLines = buildSaleLinesFromVariantSelection([{ variant: black, qty: 3 }]);
  const deducted = computeSaleDeduction({
    link: {
      customerId: 'cust_rec_1',
      ownerId: 'owner_1',
      branchId: DEFAULT_MAIN_BRANCH_ID,
      branchName: 'الفرع الرئيسي',
      lines: initialLines,
      state: 'pending',
    },
    variants,
    branchStock,
    existingMovements: [],
    source: 'mido_app',
    nowMs: 1000,
  });
  assert.equal(deducted.applied, true);
  assert.equal(deducted.nextVariants.find((v) => v.id === black.id)?.qty, 7);
  assert.equal(
    deducted.nextBranchStock?.find((s) => s.id === makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, black.id))?.qty,
    3
  );

  let curVariants = deducted.nextVariants;
  let curBranchStock = deducted.nextBranchStock!;
  let allMovements = [...deducted.newMovements];

  assert.throws(() => {
    computeSaleReconciliation({
      existingLink: deducted.nextLink,
      customerId: 'cust_rec_1',
      ownerId: 'owner_1',
      nextLines: buildSaleLinesFromVariantSelection([{ variant: black, qty: 7 }]),
      nextBranchId: DEFAULT_MAIN_BRANCH_ID,
      nextBranchName: 'الفرع الرئيسي',
      variants: curVariants,
      branchStock: curBranchStock,
      existingMovements: allMovements,
      source: 'mido_app',
      nowMs: 2000,
    });
  }, /الرصيد غير كافٍ/);

  const step2 = computeSaleReconciliation({
    existingLink: deducted.nextLink,
    customerId: 'cust_rec_1',
    ownerId: 'owner_1',
    nextLines: buildSaleLinesFromVariantSelection([
      { variant: black, qty: 1 },
      { variant: brown, qty: 2 },
    ]),
    nextBranchId: DEFAULT_MAIN_BRANCH_ID,
    nextBranchName: 'الفرع الرئيسي',
    variants: curVariants,
    branchStock: curBranchStock,
    existingMovements: allMovements,
    source: 'mido_app',
    nowMs: 3000,
  });
  assert.equal(step2.status, 'reconciled');
  curVariants = step2.nextVariants;
  curBranchStock = step2.nextBranchStock!;
  allMovements = [...allMovements, ...step2.newMovements];
  assert.equal(curVariants.find((v) => v.id === black.id)?.qty, 9);
  assert.equal(curVariants.find((v) => v.id === brown.id)?.qty, 4);
  assert.equal(curBranchStock.find((s) => s.id === makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, black.id))?.qty, 5);
  assert.equal(curBranchStock.find((s) => s.id === makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, brown.id))?.qty, 2);

  const step3 = computeSaleReconciliation({
    existingLink: step2.nextLink!,
    customerId: 'cust_rec_1',
    ownerId: 'owner_1',
    nextLines: buildSaleLinesFromVariantSelection([{ variant: black, qty: 2 }]),
    nextBranchId: nasrBranchId,
    nextBranchName: 'مدينة نصر',
    variants: curVariants,
    branchStock: curBranchStock,
    existingMovements: allMovements,
    source: 'mido_app',
    nowMs: 4000,
  });
  assert.equal(step3.status, 'reconciled');
  curVariants = step3.nextVariants;
  curBranchStock = step3.nextBranchStock!;
  allMovements = [...allMovements, ...step3.newMovements];
  assert.equal(curBranchStock.find((s) => s.id === makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, black.id))?.qty, 6);
  assert.equal(curBranchStock.find((s) => s.id === makeBranchStockId(DEFAULT_MAIN_BRANCH_ID, brown.id))?.qty, 4);
  assert.equal(curBranchStock.find((s) => s.id === makeBranchStockId(nasrBranchId, black.id))?.qty, 2);

  const finalRestore = computeSaleRestore({
    link: step3.nextLink!,
    variants: curVariants,
    branchStock: curBranchStock,
    existingMovements: allMovements,
    source: 'mido_app',
    nowMs: 5000,
  });
  assert.equal(finalRestore.applied, true);
  assert.equal(finalRestore.nextLink.state, 'cancelled');
  assert.equal(finalRestore.nextVariants.find((v) => v.id === black.id)?.qty, 10);
  assert.equal(finalRestore.nextVariants.find((v) => v.id === brown.id)?.qty, 6);
  assert.equal(finalRestore.nextBranchStock?.find((s) => s.id === makeBranchStockId(nasrBranchId, black.id))?.qty, 4);
  const netBlackDelta = [...allMovements, ...finalRestore.newMovements]
    .filter((m) => m.variantId === black.id)
    .reduce((acc, m) => acc + m.delta, 0);
  assert.equal(netBlackDelta, 0);
});

test('macroCamera prefers dedicated macro lenses, respects saved lens, and configures close-up zoom and focus', () => {
  const devices = [
    { id: 'front-1', label: 'camera2 1, facing front' },
    { id: 'rear-main', label: 'camera2 0, facing back' },
    { id: 'rear-wide', label: 'camera2 2, facing back ultra wide' },
    { id: 'rear-macro', label: 'camera2 3, facing back Macro Camera' },
  ];

  const ranked = rankCamerasForMacro(devices);
  assert.equal(ranked[0].id, 'rear-macro');
  assert.equal(ranked[0].isDedicatedMacro, true);
  assert.equal(ranked[ranked.length - 1].id, 'front-1');

  // Auto-picks dedicated macro camera by default
  const autoPicked = pickPreferredMacroCamera(devices);
  assert.equal(autoPicked?.id, 'rear-macro');

  // Respects user-saved camera lens when available
  const savedPicked = pickPreferredMacroCamera(devices, { savedCameraId: 'rear-wide' });
  assert.equal(savedPicked?.id, 'rear-wide');

  // Builds 1080p ideal constraints for chosen cameraId or environment fallback
  const camConstraints = buildMacroVideoConstraints({ cameraId: 'rear-macro', highRes: true });
  assert.deepEqual(camConstraints.deviceId, { exact: 'rear-macro' });
  assert.deepEqual(camConstraints.width, { ideal: 1920 });
  assert.deepEqual(camConstraints.height, { ideal: 1080 });

  const fallbackConstraints = buildMacroVideoConstraints({ highRes: false });
  assert.deepEqual(fallbackConstraints.facingMode, { ideal: 'environment' });

  // Extracts zoom, torch, and macro focusDistance capabilities cleanly
  const caps = extractMacroCapabilities({
    zoom: { min: 1, max: 4, step: 0.1 },
    torch: true,
    focusMode: ['continuous', 'manual', 'single-shot'],
    focusDistance: { min: 0.04, max: 1, step: 0.01 },
  } as unknown as MediaTrackCapabilities);

  assert.equal(caps.supportsZoom, true);
  assert.equal(caps.supportsTorch, true);
  assert.equal(caps.supportsContinuousFocus, true);
  assert.equal(caps.supportsManualFocus, true);
  assert.equal(caps.supportsFocusDistance, true);

  // Standard rear camera gets 1.6x close-up macro zoom; physical macro lens keeps 1x
  assert.equal(
    computeRecommendedMacroZoom(caps, { macroMode: true, isDedicatedMacroLens: false }),
    1.6
  );
  assert.equal(
    computeRecommendedMacroZoom(caps, { macroMode: true, isDedicatedMacroLens: true }),
    1
  );

  // Focus constraints build valid W3C advanced entries
  const manualFocus = buildMacroFocusConstraints(caps, { mode: 'manual', focusDistance: 0.05 });
  assert.deepEqual(manualFocus, {
    advanced: [{ focusMode: 'manual', focusDistance: 0.05 }],
  });
  const autoFocus = buildMacroFocusConstraints(caps, { mode: 'auto' });
  assert.deepEqual(autoFocus, {
    advanced: [{ focusMode: 'continuous' }],
  });

  // Low-contrast thermal frame stretching expands washed-out grays cleanly toward black & white
  const lowContrast = new Uint8ClampedArray(100 * 4);
  for (let p = 0; p < 100; p++) {
    const val = p < 50 ? 95 : 165;
    lowContrast[p * 4] = val;
    lowContrast[p * 4 + 1] = val;
    lowContrast[p * 4 + 2] = val;
    lowContrast[p * 4 + 3] = 255;
  }
  assert.equal(enhanceQrImageDataContrast(lowContrast), true);
  assert.ok(lowContrast[0] <= 10);
  assert.ok(lowContrast[60 * 4] >= 245);

  // Uniform blank frames skip contrast amplification cleanly
  const flatFrame = new Uint8ClampedArray(20 * 4).fill(128);
  assert.equal(enhanceQrImageDataContrast(flatFrame), false);

  // iOS detection handles iPhone, iPad, iPadOS desktop-mode UA, and rejects Android/Desktop
  assert.equal(
    isIosUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15', 5),
    true
  );
  assert.equal(
    isIosUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5),
    true
  );
  assert.equal(
    isIosUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36', 5),
    false
  );
  assert.equal(
    isIosUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36', 0),
    false
  );

  // Apple multi-lens list ranks real Back Camera above virtual/ultra-wide/telephoto lenses
  const iphoneDevices = [
    { id: 'front', label: 'Front Camera' },
    { id: 'uw', label: 'Back Ultra Wide Camera' },
    { id: 'tele', label: 'Back Telephoto Camera' },
    { id: 'triple', label: 'Back Triple Camera' },
    { id: 'dual', label: 'Back Dual Wide Camera' },
    { id: 'main', label: 'Back Camera' },
  ];
  const iphoneRanked = rankCamerasForMacro(iphoneDevices);
  assert.equal(iphoneRanked[0].id, 'main');
  assert.equal(iphoneRanked[0].friendlyLabelAr, 'خلفية رئيسية');
  assert.equal(iphoneRanked[iphoneRanked.length - 1].id, 'front');
  assert.equal(iphoneRanked.find((c) => c.id === 'triple')?.friendlyLabelAr, 'ثلاثية');
  assert.equal(iphoneRanked.find((c) => c.id === 'dual')?.friendlyLabelAr, 'مزدوجة واسعة');
  assert.equal(iphoneRanked.find((c) => c.id === 'uw')?.friendlyLabelAr, 'واسعة جداً');

  // Constraint fallback chain always falls back from deviceId -> facingMode environment -> video: true
  const attemptsWithId = buildCameraConstraintAttempts({ cameraId: 'virtual-3', isIos: true });
  assert.equal(attemptsWithId.length, 5);
  assert.deepEqual((attemptsWithId[0].video as MediaTrackConstraints).deviceId, { exact: 'virtual-3' });
  assert.deepEqual((attemptsWithId[0].video as MediaTrackConstraints).width, { ideal: 1280 });
  assert.deepEqual((attemptsWithId[2].video as MediaTrackConstraints).facingMode, { ideal: 'environment' });
  assert.equal(attemptsWithId[4].video, true);

  // Black-frame detection catches all-black Safari feeds while allowing dark indoor scenes
  const allBlack = new Uint8ClampedArray(64 * 4);
  for (let i = 3; i < allBlack.length; i += 4) allBlack[i] = 255;
  assert.equal(isFrameLikelyBlack(allBlack), true);
  const litFrame = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < litFrame.length; i += 4) {
    litFrame[i] = 45;
    litFrame[i + 1] = 48;
    litFrame[i + 2] = 52;
    litFrame[i + 3] = 255;
  }

  // Camera orientation helpers: first rotation tap immediately flips upside-down laptop webcams to 180°
  assert.equal(normalizeCameraRotation(null), 0);
  assert.equal(normalizeCameraRotation('180'), 180);
  assert.equal(normalizeCameraRotation('45'), 0);
  assert.equal(getNextCameraRotation(0), 180);
  assert.equal(getNextCameraRotation(180), 90);
  assert.equal(getNextCameraRotation(90), 270);
  assert.equal(getNextCameraRotation(270), 0);
  assert.equal(
    buildCameraVideoTransform({ scale: 1, rotationDeg: 0, flipHorizontal: false }),
    undefined
  );
  assert.equal(
    buildCameraVideoTransform({ scale: 1, rotationDeg: 180, flipHorizontal: false }),
    'rotate(180deg)'
  );
  assert.equal(
    buildCameraVideoTransform({ scale: 1.35, rotationDeg: 180, flipHorizontal: true }),
    'scale(1.35) scaleX(-1) rotate(180deg)'
  );
  assert.equal(
    buildCameraVideoTransform({ scale: 1, rotationDeg: 90, flipHorizontal: false, containerAspect: 4 / 3 }),
    'scale(1.333) rotate(90deg)'
  );
  assert.equal(isFrameLikelyBlack(litFrame), false);

  // Error messages provide iPhone Safari settings tip on permission denial
  const iosPermMsg = formatCameraErrorMessage({ name: 'NotAllowedError', message: 'denied' }, { lang: 'ar', isIos: true });
  assert.match(iosPermMsg, /Safari/);
  assert.match(iosPermMsg, /إعادة المحاولة/);
});

test('parseInventoryBackupPayload supports GitHub nightly v2 Firestore REST, full-store backups, wrapped records, unversioned catalogs, and rejects non-inventory backups cleanly', () => {
  // 1) GitHub nightly backup v2 with Firestore REST `fields` & document `name` ID extraction
  const nightlyV2 = {
    version: 2,
    backupMode: 'daily',
    exportedAtIso: '2026-12-16T02:00:00.000Z',
    collections: {
      inv_categories: [
        {
          name: 'projects/mythic-math-hlvvl/databases/mido-optics-db2/documents/inv_categories/cat_fashion_metal',
          fields: {
            name: { stringValue: 'Fashion Metal' },
            nameAr: { stringValue: 'فاشون معدن' },
            slug: { stringValue: 'fashion-metal' },
            sortOrder: { integerValue: '1' },
            isDefault: { booleanValue: true },
            status: { stringValue: 'active' },
          },
        },
      ],
      inv_branches: [
        {
          name: 'projects/mythic-math-hlvvl/databases/mido-optics-db2/documents/inv_branches/branch_main',
          fields: {
            code: { stringValue: 'MAIN' },
            name: { stringValue: 'Main Branch' },
            nameAr: { stringValue: 'الفرع الرئيسي' },
            isDefault: { booleanValue: true },
            sortOrder: { integerValue: '1' },
            status: { stringValue: 'active' },
          },
        },
      ],
      inv_models: [
        {
          name: 'projects/mythic-math-hlvvl/databases/mido-optics-db2/documents/inv_models/mod_ts_01',
          fields: {
            sku: { stringValue: 'TS-01' },
            name: { stringValue: 'TIMESQUARE' },
            brand: { stringValue: 'TIMESQUARE' },
            categoryId: { stringValue: 'cat_fashion_metal' },
            size: { stringValue: '52-18-140' },
            status: { stringValue: 'active' },
          },
        },
      ],
      inv_variants: [
        {
          name: 'projects/mythic-math-hlvvl/databases/mido-optics-db2/documents/inv_variants/var_ts_01_blk',
          fields: {
            modelId: { stringValue: 'mod_ts_01' },
            colorName: { stringValue: 'Black' },
            qty: { integerValue: '12' },
            price: { doubleValue: 450.5 },
            barcode: { stringValue: 'MO00000059' },
            lowStockThreshold: { integerValue: '3' },
            status: { stringValue: 'active' },
          },
        },
      ],
      inv_branchStock: [
        {
          name: 'projects/mythic-math-hlvvl/databases/mido-optics-db2/documents/inv_branchStock/branch_main__var_ts_01_blk',
          fields: {
            branchId: { stringValue: 'branch_main' },
            variantId: { stringValue: 'var_ts_01_blk' },
            modelId: { stringValue: 'mod_ts_01' },
            qty: { integerValue: '12' },
            lowStockThreshold: { integerValue: '3' },
          },
        },
      ],
      inv_saleLinks: [
        {
          name: 'projects/mythic-math-hlvvl/databases/mido-optics-db2/documents/inv_saleLinks/cust_88',
          fields: {
            state: { stringValue: 'pending' },
            lines: { arrayValue: { values: [] } },
          },
        },
      ],
    },
  };

  const parsedV2 = parseInventoryBackupPayload(JSON.stringify(nightlyV2));
  assert.ok(parsedV2);
  assert.equal(parsedV2.version, 1);
  assert.equal(parsedV2.models[0].id, 'mod_ts_01');
  assert.equal(parsedV2.models[0].brand, 'TIMESQUARE');
  assert.equal(parsedV2.models[0].variantCount, 1);
  assert.equal(parsedV2.variants[0].id, 'var_ts_01_blk');
  assert.equal(parsedV2.variants[0].qty, 12);
  assert.equal(parsedV2.variants[0].price, 450.5);
  assert.equal(parsedV2.variants[0].barcode, 'MO00000059');
  assert.equal(parsedV2.branches?.[0].id, 'branch_main');
  assert.equal(parsedV2.branchStock?.[0].qty, 12);
  assert.equal(parsedV2.saleLinks[0].customerId, 'cust_88');

  // 2) Full store backup containing `{ customers, inventoryBackup }`
  const fullStoreBackup = {
    customers: [{ id: 'c1', name: 'Ahmed' }],
    inventoryBackup: parsedV2,
  };
  const parsedFull = parseInventoryBackupPayload(JSON.stringify(fullStoreBackup));
  assert.ok(parsedFull);
  assert.equal(parsedFull.models[0].sku, 'TS-01');
  assert.equal(parsedFull.variants[0].barcode, 'MO00000059');

  // 3) Wrapped Firestore InvBackupRecord (`payloadJson`) and nested `{ data: { payload } }`
  const backupRecord = {
    id: 'bk_1',
    payloadJson: JSON.stringify(parsedV2),
  };
  const parsedRecord = parseInventoryBackupPayload(JSON.stringify(backupRecord));
  assert.ok(parsedRecord);
  assert.equal(parsedRecord.models[0].name, 'TIMESQUARE');

  const wrappedData = { data: { payload: { models: [{ sku: 'UNV-1', name: 'Unversioned', variants: [{ colorName: 'Gold', qty: 4, price: 600 }] }] } } };
  const parsedWrapped = parseInventoryBackupPayload(JSON.stringify(wrappedData));
  assert.ok(parsedWrapped);
  assert.equal(parsedWrapped.categories.length, DEFAULT_INVENTORY_CATEGORIES.length);
  assert.equal(parsedWrapped.models[0].sku, 'UNV-1');
  assert.equal(parsedWrapped.variants[0].colorName, 'Gold');
  assert.ok(parsedWrapped.variants[0].barcode.length >= 3);

  // 4) GitHubImportText still distinguishes v2 nightly backup ('backup') vs catalog template ('catalog')
  const parsedV2FromGithub = parseGitHubInventoryText('nightly-backup.json', JSON.stringify(nightlyV2));
  assert.ok(parsedV2FromGithub);
  assert.equal(parsedV2FromGithub.kind, 'backup');

  // 5) Non-inventory backups are rejected cleanly & classified for diagnostic messages
  const lensBackupJson = JSON.stringify({ sheets: { '1.56': { sph: {} } } });
  const customersOnlyJson = JSON.stringify({ customers: [{ id: 'c1', name: 'Test' }] });
  assert.equal(parseInventoryBackupPayload(lensBackupJson), null);
  assert.equal(parseInventoryBackupPayload(customersOnlyJson), null);
  assert.equal(parseInventoryBackupPayload(''), null);
  assert.equal(detectNonInventoryBackupKind(lensBackupJson), 'lenses');
  assert.equal(detectNonInventoryBackupKind(customersOnlyJson), 'customers_or_repairs');
  assert.equal(detectNonInventoryBackupKind('not json'), 'unknown');
});

test('Branch delete helpers identify main branch, sanitize payloads, plan legacy/duplicate stock transfers, and format Firestore errors', () => {
  // 1) Default branch detection
  assert.equal(isDefaultMainBranch({ id: DEFAULT_MAIN_BRANCH_ID, isDefault: false }), true);
  assert.equal(isDefaultMainBranch({ id: 'branch_uid_123', isDefault: true }), true);
  assert.equal(isDefaultMainBranch({ id: 'br_nasr_ab12', isDefault: false }), false);
  assert.equal(isDefaultMainBranch(null), false);

  // 2) Payload sanitization strips undefined fields and keeps deletedAtMs only when trashed
  const activePayload = buildSanitizedBranchPayload({
    id: 'br_nasr_1',
    ownerId: 'u1',
    code: 'nasr',
    name: '',
    nameAr: 'مدينة نصر',
    address: undefined,
    phone: undefined,
    isDefault: false,
    sortOrder: 2.9,
    status: 'active',
    deletedAtMs: 12345,
  });
  assert.equal(activePayload.code, 'NASR');
  assert.equal(activePayload.name, 'مدينة نصر');
  assert.equal(activePayload.nameAr, 'مدينة نصر');
  assert.equal(activePayload.address, '');
  assert.equal(activePayload.phone, '');
  assert.equal(activePayload.sortOrder, 2);
  assert.equal('deletedAtMs' in activePayload, false);

  const trashedPayload = buildSanitizedBranchPayload({
    ...activePayload,
    status: 'trashed',
    deletedAtMs: undefined,
  });
  assert.equal(trashedPayload.status, 'trashed');
  assert.equal(typeof trashedPayload.deletedAtMs, 'number');

  // 3) Transfer planning aggregates canonical + non-canonical duplicate rows and ignores trashed variants
  const vActive: InvVariant = {
    id: 'var_1',
    ownerId: 'u1',
    modelId: 'mod_1',
    colorName: 'Black',
    qty: 10,
    price: 500,
    barcode: 'MO00001001',
    lowStockThreshold: 2,
    status: 'active',
    sku: 'M-1',
    modelName: 'Model 1',
    brand: 'Mido',
    categoryId: 'cat_1',
    size: '52-18-140',
  };
  const vTrashed: InvVariant = { ...vActive, id: 'var_2', status: 'trashed' };
  const branchStock: InvBranchStock[] = [
    {
      id: makeBranchStockId('br_nasr_1', 'var_1'),
      ownerId: 'u1',
      branchId: 'br_nasr_1',
      variantId: 'var_1',
      modelId: 'mod_1',
      qty: 3,
      lowStockThreshold: 1,
    },
    {
      id: 'legacy_stock_row_var_1',
      ownerId: 'u1',
      branchId: 'br_nasr_1',
      variantId: 'var_1',
      modelId: 'mod_1',
      qty: 4,
      lowStockThreshold: 1,
    },
    {
      id: 'trashed_var_row',
      ownerId: 'u1',
      branchId: 'br_nasr_1',
      variantId: 'var_2',
      modelId: 'mod_1',
      qty: 9,
      lowStockThreshold: 1,
    },
  ];
  const plan = planBranchStockTransfers({
    branchId: 'br_nasr_1',
    activeVariants: [vActive, vTrashed],
    branchStock,
  });
  assert.equal(plan.totalUnits, 7);
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].variant.id, 'var_1');
  assert.equal(plan.items[0].qty, 7);
  assert.deepEqual(plan.items[0].stockDocIds, [
    makeBranchStockId('br_nasr_1', 'var_1'),
    'legacy_stock_row_var_1',
  ]);

  // 4) Error formatting converts raw Firestore JSON permission errors into clear messages
  const rawPermJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'write',
    path: 'inv_branches/br_nasr_1',
  });
  assert.match(formatBranchActionError(new Error(rawPermJson), 'ar'), /صلاحيات Firestore مرفوضة/);
  assert.match(formatBranchActionError(new Error(rawPermJson), 'en'), /permission denied/i);
  assert.equal(formatBranchActionError(new Error('رسالة مخصصة'), 'ar'), 'رسالة مخصصة');
});

test('Inventory settings helpers preserve threshold=0, sync label presets with dimensions, and sanitize Firestore payloads', () => {
  assert.equal(parseThresholdInputValue('0', 3), 0);
  assert.equal(parseThresholdInputValue('', 3), 0);
  assert.equal(parseThresholdInputValue('5.9', 3), 5);
  assert.equal(parseThresholdInputValue('-4', 3), 0);
  assert.equal(parseThresholdInputValue('abc', 3), 3);

  assert.equal(resolvePresetAfterDimensionChange('thermal_40x60', 40, 60), 'thermal_40x60');
  assert.equal(resolvePresetAfterDimensionChange('thermal_40x60', 50, 30), 'thermal_50x30');
  assert.equal(resolvePresetAfterDimensionChange('thermal_40x60', 40, 20), 'thermal_40x20');
  assert.equal(resolvePresetAfterDimensionChange('thermal_40x60', 45, 25), 'custom');
  assert.equal(resolvePresetAfterDimensionChange('a4_grid', 45, 25), 'a4_grid');

  const normalized = normalizeInvSettings({
    defaultLowStockThreshold: 0,
    labelPreset: 'thermal_50x30',
    labelWidthMm: 99,
    labelHeightMm: 99,
    language: 'en',
  });
  assert.equal(normalized.defaultLowStockThreshold, 0);
  assert.equal(normalized.labelPreset, 'thermal_50x30');
  assert.equal(normalized.labelWidthMm, 50);
  assert.equal(normalized.labelHeightMm, 30);
  assert.equal(normalized.language, 'en');
  assert.equal(normalized.activeBranchId, DEFAULT_MAIN_BRANCH_ID);

  const a4Clamped = normalizeInvSettings({
    labelPreset: 'a4_grid',
    labelWidthMm: 10,
    labelHeightMm: 200,
    language: 'ar',
  });
  assert.equal(a4Clamped.labelWidthMm, 25);
  assert.equal(a4Clamped.labelHeightMm, 70);
  assert.equal(a4Clamped.language, 'ar');
});

test('MIDO OPTICS 40x26 mm Minimal Luxury QR label geometry, dynamic text helpers, A4 grid, and PDF sizes', () => {
  assert.deepEqual(getLabelPresetDimensions('thermal_40x26'), { widthMm: 40, heightMm: 26 });
  assert.equal(resolvePresetAfterDimensionChange('custom', 40, 26), 'thermal_40x26');
  assert.equal(resolvePresetAfterDimensionChange('thermal_40x26', 40, 26), 'thermal_40x26');
  assert.equal(resolvePresetAfterDimensionChange('thermal_40x26', 50, 30), 'thermal_50x30');

  const normalizedLuxury = normalizeInvSettings({
    labelPreset: 'thermal_40x26',
    labelWidthMm: 99,
    labelHeightMm: 99,
    language: 'ar',
  });
  assert.equal(normalizedLuxury.labelPreset, 'thermal_40x26');
  assert.equal(normalizedLuxury.labelWidthMm, 40);
  assert.equal(normalizedLuxury.labelHeightMm, 26);

  // At 24 px/mm: 40x26 mm = 960x624 px, 20x20 mm QR = 480x480 px
  const exact = computeQrLabelLayout(960, 624, { widthMm: 40, heightMm: 26 });
  assert.equal(exact.isExact40x26, true);
  assert.equal(exact.isPortrait, false);
  assert.equal(exact.qrSize, 480);
  assert.equal(exact.qrX, 48); // 2.0 mm
  assert.equal(exact.qrY, 72); // 3.0 mm (vertically centered)
  assert.ok((exact.dividerX ?? 0) > exact.qrX + exact.qrSize);
  assert.ok(exact.textX > (exact.dividerX ?? 0));
  assert.ok(exact.brandY < exact.priceY);
  assert.ok(exact.priceY < (exact.footerRuleY ?? 0));
  assert.ok((exact.footerRuleY ?? 0) < (exact.footerY ?? 0));
  assert.ok((exact.footerY ?? 0) < exact.codeY);
  const portraitLayout = computeQrLabelLayout(960, 1440, { widthMm: 40, heightMm: 60 });
  assert.ok((portraitLayout.footerRuleY ?? 0) < (portraitLayout.footerY ?? 0));
  assert.ok((portraitLayout.footerY ?? 0) < portraitLayout.codeY);
  const wideLayout = computeQrLabelLayout(1200, 720, { widthMm: 50, heightMm: 30 });
  assert.ok((wideLayout.footerRuleY ?? 0) < (wideLayout.footerY ?? 0));
  assert.ok((wideLayout.footerY ?? 0) < wideLayout.codeY);

  // Dynamic text & price helpers
  assert.equal(
    formatLabelProductName({ brand: 'MIDO', colorName: 'BLACK', modelName: 'F205', sku: 'F-205' }),
    'MIDO BLACK'
  );
  assert.equal(
    formatLabelProductName({ brand: 'MIDO BLACK', colorName: 'Black', modelName: 'F205', sku: 'F-205' }),
    'MIDO BLACK'
  );
  assert.equal(
    formatLabelProductName({ brand: '', colorName: '', modelName: 'MIDO CLASSIC', sku: 'MC-1' }),
    'MIDO CLASSIC'
  );
  assert.equal(resolveLabelQrPayload({ barcode: 'MO00001234', sku: 'MC-1' }), 'MO00001234');
  assert.equal(resolveLabelQrPayload({ barcode: '', sku: 'MC-1' }), 'MC-1');
  assert.deepEqual(formatLabelPriceParts(1200), { amount: '1,200', currency: 'EGP', full: '1,200 EGP' });
  assert.deepEqual(formatLabelPriceParts(1200.5), { amount: '1,200.50', currency: 'EGP', full: '1,200.50 EGP' });
  assert.deepEqual(formatLabelPriceParts(undefined), { amount: '', currency: '', full: '' });
  assert.deepEqual(splitProductNameLines('MIDO', 'BLACK', 'MIDO BLACK', false), ['MIDO BLACK']);
  assert.deepEqual(splitProductNameLines('MIDO', 'BLACK', 'MIDO BLACK', true), ['MIDO', 'BLACK']);

  // A4 grid packing for 40x26 mm: 4 cols x 9 rows = 36 labels/page
  const a4 = computeA4GridLayout(40, 40, 26);
  assert.equal(a4.cols, 4);
  assert.equal(a4.rows, 9);
  assert.equal(a4.perPage, 36);
  assert.equal(a4.pageCount, 2);
  assert.equal(a4.placements.length, 40);
  for (const p of a4.placements) {
    assert.ok(p.xMm >= 0 && p.xMm + p.widthMm <= 210);
    assert.ok(p.yMm >= 0 && p.yMm + p.heightMm <= 297);
  }
  // Verify zero overlap on page 0
  const page0 = a4.placements.filter((p) => p.pageIndex === 0);
  for (let i = 0; i < page0.length; i++) {
    for (let j = i + 1; j < page0.length; j++) {
      const a = page0[i];
      const b = page0[j];
      const separated =
        a.xMm + a.widthMm <= b.xMm ||
        b.xMm + b.widthMm <= a.xMm ||
        a.yMm + a.heightMm <= b.yMm ||
        b.yMm + b.heightMm <= a.yMm;
      assert.equal(separated, true);
    }
  }

  // Thermal PDF exact 40x26 mm Landscape page size (2 items -> 2 pages)
  const thermalBuilt = buildBarcodeLabelsPdf({
    items: [
      { variantId: 'v1', modelName: 'MIDO', brand: 'MIDO', colorName: 'BLACK', barcode: 'MO00000001', sku: 'M-1', price: 1200, copies: 1 },
      { variantId: 'v2', modelName: 'MIDO', brand: 'MIDO', colorName: 'GOLD', barcode: 'MO00000002', sku: 'M-2', price: 1350, copies: 1 },
    ],
    preset: 'thermal_40x26',
    labelWidthMm: 40,
    labelHeightMm: 26,
    footerStyle: 'wordmark',
  });
  assert.equal(thermalBuilt.pageCount, 2);
  assert.equal(thermalBuilt.labelCount, 2);
  assert.equal(thermalBuilt.pdf.getNumberOfPages(), 2);
  assert.ok(Math.abs(thermalBuilt.pdf.internal.pageSize.getWidth() - 40) < 0.1);
  assert.ok(Math.abs(thermalBuilt.pdf.internal.pageSize.getHeight() - 26) < 0.1);
  assert.ok(thermalBuilt.pdf.output('arraybuffer').byteLength > 200);
  assert.equal(thermalBuilt.pdf.output('datauristring').slice(0, 28), 'data:application/pdf;filenam');

  // A4 Grid PDF exact 210x297 mm Portrait (40 items -> 2 pages)
  const a4Built = buildBarcodeLabelsPdf({
    items: [
      { variantId: 'v1', modelName: 'MIDO', brand: 'MIDO', colorName: 'BLACK', barcode: 'MO00000001', sku: 'M-1', price: 1200, copies: 40 },
    ],
    preset: 'a4_grid',
    labelWidthMm: 40,
    labelHeightMm: 26,
    footerStyle: 'monogram',
  });
  assert.equal(a4Built.pageCount, 2);
  assert.equal(a4Built.labelCount, 40);
  assert.equal(a4Built.pdf.getNumberOfPages(), 2);
  assert.ok(Math.abs(a4Built.pdf.internal.pageSize.getWidth() - 210) < 0.2);
  assert.ok(Math.abs(a4Built.pdf.internal.pageSize.getHeight() - 297) < 0.2);
  assert.ok(a4Built.pdf.output('arraybuffer').byteLength > 200);

  // All 5 luxury themes match the eyewear tag style picker and default to minimal_black
  assert.deepEqual(
    QR_LABEL_THEME_LIST.map((t) => t.id),
    ['minimal_black', 'classic_gold', 'modern_navy', 'sky_pearl', 'ivory_editorial']
  );
  assert.equal(getQrLabelTheme('classic_gold').borderOuter, '#C9A24B');
  assert.equal(getQrLabelTheme('unknown_theme').id, 'minimal_black');

  // Custom QR label size presets & normalization
  assert.deepEqual(
    QR_LABEL_SIZE_PRESETS.map((p) => `${p.widthMm}x${p.heightMm}`),
    ['40x26', '50x30', '40x20', '40x60']
  );
  assert.equal(getMaxDrawableLabelQrMm(40, 26, 0.9), 23);
  assert.deepEqual(normalizeQrLabelConfig({ qrSizeMm: 999, borderInsetMm: 12, textScalePct: 50 }), {
    qrSizeMm: 120,
    borderInsetMm: 8,
    textScalePct: 70,
  });
  assert.deepEqual(
    normalizeQrLabelConfig({ qrSizeMm: Number.NaN, borderInsetMm: -2, textScalePct: 0 }),
    DEFAULT_QR_LABEL_CONFIG
  );

  const customLayout = computeQrLabelLayout(960, 624, {
    widthMm: 40,
    heightMm: 26,
    qrSizeMm: 16,
    borderInsetMm: 1.5,
  });
  assert.equal(customLayout.qrSize, 384); // 16 * 24 px
  assert.ok((customLayout.dividerX ?? 0) > customLayout.qrX + customLayout.qrSize);
  assert.ok(customLayout.textX > (customLayout.dividerX ?? 0));
});
