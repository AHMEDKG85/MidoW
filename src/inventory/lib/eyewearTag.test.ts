import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { InvCategory, InvModel, InvVariant } from '../types';
import {
  A4_TAG_SHEET,
  buildEyewearTagBatch,
  computeA4EyewearTagLayout,
  DEFAULT_TAG_CONFIG,
  deriveTagDimensions,
  expandEyewearTagsByQty,
  EYEWEAR_TAG_THEME_LIST,
  filterEyewearTags,
  getEyewearTagStatus,
  getMaxDrawableQrSizeMm,
  groupPlacementsByPage,
  markTagsGenerated,
  normalizeEyewearTagConfig,
  resolveCategoryTagThemeId,
  resolveEffectiveTagConfig,
  splitPriceParts,
  TAG_DIMS,
  TAG_SIZE_PRESETS,
} from './eyewearTag';
import { buildEyewearTagsA4Pdf } from './eyewearTagPdf';
import {
  findActiveVariantByBarcodeOrSku,
  formatVariantFrameLabel,
  summarizeSelectedProducts,
} from './barcodeSaleLookup';

function build32DistinctEyewearFixtures(): { models: InvModel[]; variants: InvVariant[] } {
  const brands = ['MIDO', 'Ray-Ban', 'Oakley', 'Prada', 'Gucci', 'Persol', 'Tom Ford', 'Carrera'];
  const colors = ['أسود لامع', 'ذهبي مطفي', 'بني تورتويز', 'فضي', 'أزرق داكن', 'شفاف', 'رمادي', 'نحاسي'];
  const sizes = ['52-18-140', '54-17-142', '50-19-138', '55-18-145'];

  const models: InvModel[] = [];
  const variants: InvVariant[] = [];

  for (let i = 0; i < 32; i++) {
    const idx = i + 1;
    const brand = brands[i % brands.length];
    const modelName = i % 3 === 0 ? `موديل فاخر ${idx}` : `CLASSIC FRAME ${idx}`;
    // Deliberately leave SKU blank on #31 and barcode blank on #32 to verify auto-generation
    const sku = i === 30 ? '' : `MD-${String(idx).padStart(3, '0')}`;
    const barcode = i === 31 ? '' : `MO${String(idx).padStart(8, '0')}`;
    const colorName = colors[i % colors.length];
    const price = 650 + i * 75;
    const size = sizes[i % sizes.length];

    const modelId = `mod_test_${idx}`;
    const variantId = `var_test_${idx}`;

    models.push({
      id: modelId,
      ownerId: 'owner_test',
      sku,
      skuNormalized: sku,
      name: modelName,
      brand,
      categoryId: 'cat_fashion_metal',
      size,
      notes: '',
      status: 'active',
      variantCount: 1,
      searchText: `${sku} ${modelName} ${brand}`,
    });

    variants.push({
      id: variantId,
      ownerId: 'owner_test',
      modelId,
      colorName,
      qty: (i % 7) + 1,
      price,
      barcode,
      lowStockThreshold: 2,
      status: 'active',
      sku,
      modelName,
      brand,
      categoryId: 'cat_fashion_metal',
      size,
    });
  }

  return { models, variants };
}

function renderAndDecodeQr(payload: string): string | null {
  const ecl: 'M' | 'L' = payload.length <= 16 ? 'M' : 'L';
  const qr = QRCode.create(payload, { errorCorrectionLevel: ecl });
  const quietZone = 4;
  const scale = 6;
  const totalModules = qr.modules.size + quietZone * 2;
  const size = totalModules * scale;
  const rgba = new Uint8ClampedArray(size * size * 4);
  rgba.fill(255);

  for (let r = 0; r < qr.modules.size; r++) {
    for (let c = 0; c < qr.modules.size; c++) {
      if (!qr.modules.get(r, c)) continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = (c + quietZone) * scale + dx;
          const py = (r + quietZone) * scale + dy;
          const offset = (py * size + px) * 4;
          rgba[offset] = 0;
          rgba[offset + 1] = 0;
          rgba[offset + 2] = 0;
          rgba[offset + 3] = 255;
        }
      }
    }
  }

  const decoded = jsQR(rgba, size, size, { inversionAttempts: 'dontInvert' });
  return decoded?.data ?? null;
}

test('eyewear tag physical dimensions match attached vertical sketch (20x30 + 8x25 + 20x30, QR 15x15)', () => {
  assert.equal(TAG_DIMS.frontWidthMm, 20);
  assert.equal(TAG_DIMS.frontHeightMm, 30);
  assert.equal(TAG_DIMS.bridgeWidthMm, 8);
  assert.equal(TAG_DIMS.bridgeHeightMm, 25);
  assert.equal(TAG_DIMS.backWidthMm, 20);
  assert.equal(TAG_DIMS.backHeightMm, 30);
  assert.equal(TAG_DIMS.totalWidthMm, 20);
  assert.equal(TAG_DIMS.totalHeightMm, 85);
  assert.equal(TAG_DIMS.bridgeXStartMm, 6);
  assert.equal(TAG_DIMS.bridgeXEndMm, 14);
  assert.equal(TAG_DIMS.bridgeYEndMm - TAG_DIMS.bridgeYStartMm, 25);
  assert.equal(TAG_DIMS.foldYMm, 42.5);
  assert.equal(TAG_DIMS.qrSizeMm, 15);
  assert.equal(A4_TAG_SHEET.pageWidthMm, 210);
  assert.equal(A4_TAG_SHEET.pageHeightMm, 297);
  assert.equal(A4_TAG_SHEET.cols, 8);
  assert.equal(A4_TAG_SHEET.rows, 3);
  assert.equal(A4_TAG_SHEET.perPage, 24);
});

test('32 distinct eyewear items generate unique tags, unique scannable QR codes, and preserve source records untouched', () => {
  const { models, variants } = build32DistinctEyewearFixtures();
  const sourceSnapshot = JSON.stringify(variants);

  const tags = buildEyewearTagBatch(variants, models);
  assert.equal(tags.length, 32);
  assert.equal(JSON.stringify(variants), sourceSnapshot);

  const uniqueSkus = new Set(tags.map((t) => t.sku));
  const uniqueQrs = new Set(tags.map((t) => t.qrPayload));
  assert.equal(uniqueSkus.size, 32, 'Every tag must have a unique SKU');
  assert.equal(uniqueQrs.size, 32, 'Every tag must have a unique QR payload');

  assert.equal(tags[30].skuAutoGenerated, true);
  assert.match(tags[30].sku, /^MIDO-/);
  assert.equal(tags[31].qrAutoGenerated, true);
  assert.equal(tags[31].qrPayload, tags[31].sku);

  for (let i = 0; i < 32; i++) {
    const tag = tags[i];
    const variant = variants[i];
    assert.equal(tag.colorName, variant.colorName);
    assert.equal(tag.price, variant.price);
    assert.equal(tag.brand, variant.brand);

    const decoded = renderAndDecodeQr(tag.qrPayload);
    assert.equal(decoded, tag.qrPayload, `QR decode failed for item #${i + 1} (${tag.qrPayload})`);

    if (!tag.qrAutoGenerated) {
      const matched = findActiveVariantByBarcodeOrSku(decoded!, variants);
      assert.equal(matched?.id, variant.id);
    }
  }
});

test('editing printed fields (price, color, brand) marks tag outdated; editing modelName alone does not', () => {
  const { models, variants } = build32DistinctEyewearFixtures();
  const initialTags = buildEyewearTagBatch(variants.slice(0, 4), models.slice(0, 4));
  let registry = markTagsGenerated({}, initialTags, 1_700_000_000_000);

  for (const tag of initialTags) {
    assert.equal(getEyewearTagStatus(tag, registry), 'generated');
  }

  // Edit price on #1, color on #2, brand on #4; edit modelName ONLY on #3 (no longer printed on tag)
  const updatedVariants = variants.slice(0, 4).map((v, idx) =>
    idx === 0 ? { ...v, price: v.price + 200 } : idx === 1 ? { ...v, colorName: 'ذهبي جديد' } : v
  );
  const updatedModels = models.slice(0, 4).map((m, idx) =>
    idx === 2 ? { ...m, name: 'UPDATED LUXURY 3' } : idx === 3 ? { ...m, brand: 'Ray-Ban Meta' } : m
  );

  const afterEditTags = buildEyewearTagBatch(updatedVariants, updatedModels);
  assert.equal(getEyewearTagStatus(afterEditTags[0], registry), 'outdated');
  assert.equal(getEyewearTagStatus(afterEditTags[1], registry), 'outdated');
  assert.equal(getEyewearTagStatus(afterEditTags[2], registry), 'generated');
  assert.equal(getEyewearTagStatus(afterEditTags[3], registry), 'outdated');

  const needsTagList = filterEyewearTags({
    tags: afterEditTags,
    query: '',
    statusFilter: 'needs_tag',
    registry,
    selectedIds: new Set(),
  });
  assert.equal(needsTagList.length, 3);

  const searchByColor = filterEyewearTags({
    tags: afterEditTags,
    query: 'ذهبي جديد',
    statusFilter: 'all',
    registry,
    selectedIds: new Set(),
  });
  assert.equal(searchByColor.length, 1);
  assert.equal(searchByColor[0].variantId, variants[1].id);

  registry = markTagsGenerated(registry, [afterEditTags[0]], 1_700_000_010_000);
  assert.equal(getEyewearTagStatus(afterEditTags[0], registry), 'generated');
});

test('multi-color model dedicated PDF expands Black x3 + Gray x4 into 7 exact tags on one A4 sheet', () => {
  const model: InvModel = {
    id: 'mod_rayban_multi',
    ownerId: 'owner_test',
    sku: 'RB-2140',
    skuNormalized: 'RB-2140',
    name: 'Wayfarer Classic',
    brand: 'Ray-Ban',
    categoryId: 'cat_sunglasses',
    size: '50-22-150',
    notes: '',
    status: 'active',
    variantCount: 2,
    searchText: 'RB-2140 Wayfarer Ray-Ban',
  };
  const black: InvVariant = {
    id: 'var_rb_black',
    ownerId: 'owner_test',
    modelId: model.id,
    colorName: 'أسود',
    qty: 3,
    price: 450,
    barcode: 'MO00001001',
    lowStockThreshold: 1,
    status: 'active',
    sku: 'RB-2140',
    modelName: model.name,
    brand: model.brand,
    categoryId: model.categoryId,
    size: model.size,
  };
  const gray: InvVariant = {
    id: 'var_rb_gray',
    ownerId: 'owner_test',
    modelId: model.id,
    colorName: 'رمادي',
    qty: 4,
    price: 480,
    barcode: 'MO00001002',
    lowStockThreshold: 1,
    status: 'active',
    sku: 'RB-2140',
    modelName: model.name,
    brand: model.brand,
    categoryId: model.categoryId,
    size: model.size,
  };

  const baseTags = buildEyewearTagBatch([black, gray], [model]);
  const expanded = expandEyewearTagsByQty(baseTags);
  assert.equal(expanded.length, 7);
  assert.equal(expanded.filter((t) => t.qrPayload === 'MO00001001').length, 3);
  assert.equal(expanded.filter((t) => t.qrPayload === 'MO00001002').length, 4);

  // All 7 tags fit cleanly in row 1 of a single A4 page
  const built = buildEyewearTagsA4Pdf(expanded, {
    filenamePrefix: model.sku,
    headerTitle: `${model.brand} (${model.sku})`,
  });
  assert.equal(built.pageCount, 1);
  assert.equal(built.tagCount, 7);
  assert.match(built.filename, /^mido-tags-RB-2140-classic_gold-7pcs-/);
  assert.ok(built.layout.placements.every((p) => p.pageIndex === 0 && p.row === 0));

  // Verify zero-qty fallback never produces an empty PDF
  const zeroQtyTags = buildEyewearTagBatch(
    [{ ...black, qty: 0 }, { ...gray, qty: 0 }],
    [model]
  );
  assert.equal(expandEyewearTagsByQty(zeroQtyTags).length, 2);
});

test('A4 8x3 layout packs 32 vertical tags across 2 pages (24 + 8) with zero overlap and valid PDF binary', () => {
  const { models, variants } = build32DistinctEyewearFixtures();
  const tags = buildEyewearTagBatch(variants, models);
  const layout = computeA4EyewearTagLayout(tags.length);

  assert.equal(layout.cols, 8);
  assert.equal(layout.rows, 3);
  assert.equal(layout.perPage, 24);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.placements.length, 32);

  const pages = groupPlacementsByPage(tags, layout);
  assert.equal(pages[0].length, 24);
  assert.equal(pages[1].length, 8);

  for (const pageEntries of pages) {
    const byRow = new Map<number, number>();
    for (let i = 0; i < pageEntries.length; i++) {
      const a = pageEntries[i].placement;
      byRow.set(a.row, (byRow.get(a.row) ?? 0) + 1);

      assert.ok(a.xMm >= 0 && a.xMm + a.widthMm <= 210, 'Tag exceeds A4 width');
      assert.ok(a.yMm >= 0 && a.yMm + a.heightMm <= 297, 'Tag exceeds A4 height');
      assert.equal(a.widthMm, 20);
      assert.equal(a.heightMm, 85);
      assert.equal(a.foldYAbsMm, a.yMm + 42.5);
      assert.equal(a.bridgeEndXAbsMm - a.bridgeStartXAbsMm, 8);
      assert.equal(a.bridgeEndYAbsMm - a.bridgeStartYAbsMm, 25);

      for (let j = i + 1; j < pageEntries.length; j++) {
        const b = pageEntries[j].placement;
        const overlapsX: boolean = a.xMm < b.xMm + b.widthMm && a.xMm + a.widthMm > b.xMm;
        const overlapsY: boolean = a.yMm < b.yMm + b.heightMm && a.yMm + a.heightMm > b.yMm;
        assert.equal(overlapsX && overlapsY, false, 'Two tags overlapped on A4 page');
      }
    }
    for (const rowCount of byRow.values()) {
      assert.ok(rowCount >= 1 && rowCount <= 8, 'Each A4 row must hold at most 8 tags');
    }
  }

  const built = buildEyewearTagsA4Pdf(tags, { showCutMarks: true, showFoldLine: true });
  assert.equal(built.pageCount, 2);
  assert.equal(built.tagCount, 32);
  assert.equal(built.pdf.getNumberOfPages(), 2);

  const page1Info = built.pdf.internal.pageSize;
  assert.ok(Math.abs(page1Info.getWidth() - 210) < 0.5, 'PDF width must be exact A4 210mm');
  assert.ok(Math.abs(page1Info.getHeight() - 297) < 0.5, 'PDF height must be exact A4 297mm');

  const pdfBytes = built.pdf.output('arraybuffer');
  const header = new TextDecoder().decode(new Uint8Array(pdfBytes.slice(0, 5)));
  assert.equal(header, '%PDF-');
  assert.ok(pdfBytes.byteLength > 1500);
});

test('all 8 tag themes, dimension normalization/clamping, and all 4 size presets pack cleanly onto A4 with zero overlap', () => {
  assert.equal(EYEWEAR_TAG_THEME_LIST.length, 8);
  const themeIds = new Set(EYEWEAR_TAG_THEME_LIST.map((t) => t.id));
  assert.ok(themeIds.has('classic_gold'));
  assert.ok(themeIds.has('modern_navy'));
  assert.ok(themeIds.has('minimal_black'));
  assert.ok(themeIds.has('sky_pearl'));
  assert.ok(themeIds.has('ivory_editorial'));
  assert.ok(themeIds.has('rose_glam'));
  assert.ok(themeIds.has('kids_sky'));
  assert.ok(themeIds.has('kids_pink'));

  // Every theme must carry its own luxury identity metadata
  for (const t of EYEWEAR_TAG_THEME_LIST) {
    assert.ok(t.frameSilhouette, `${t.id} missing frameSilhouette`);
    assert.ok(t.editionLabel, `${t.id} missing editionLabel`);
    assert.ok(t.backBgTop && t.backBgBottom, `${t.id} missing back gradient stops`);
    assert.ok(t.backFrameStyle, `${t.id} missing backFrameStyle`);
    assert.ok(t.frontAccentBar, `${t.id} missing frontAccentBar`);
  }
  const silhouettes = new Set(EYEWEAR_TAG_THEME_LIST.map((t) => t.frameSilhouette));
  assert.equal(silhouettes.size, 7, 'Each category group should have its own distinct glasses silhouette');

  // All 5 dimension fields accept arbitrary positive integers & decimals as typed
  const custom = normalizeEyewearTagConfig({
    themeId: 'modern_navy',
    frontWidthMm: 5,
    faceHeightMm: 120,
    bridgeWidthMm: 30,
    bridgeHeightMm: 99,
    qrSizeMm: 40,
  });
  assert.equal(custom.frontWidthMm, 5);
  assert.equal(custom.faceHeightMm, 120);
  assert.equal(custom.bridgeWidthMm, 30);
  assert.equal(custom.bridgeHeightMm, 99);
  assert.equal(custom.qrSizeMm, 40);

  // Verify arbitrary decimals, small values, and invalid <= 0 fallbacks
  const dec = normalizeEyewearTagConfig({
    frontWidthMm: 23.75,
    faceHeightMm: 31.25,
    bridgeWidthMm: 6.5,
    bridgeHeightMm: 18.4,
    qrSizeMm: 14.25,
  });
  assert.equal(dec.frontWidthMm, 23.75);
  assert.equal(dec.faceHeightMm, 31.25);
  assert.equal(dec.bridgeWidthMm, 6.5);
  assert.equal(dec.bridgeHeightMm, 18.4);
  assert.equal(dec.qrSizeMm, 14.25);

  assert.equal(normalizeEyewearTagConfig({ frontWidthMm: 0 }).frontWidthMm, DEFAULT_TAG_CONFIG.frontWidthMm);
  assert.equal(normalizeEyewearTagConfig({ faceHeightMm: -2 }).faceHeightMm, DEFAULT_TAG_CONFIG.faceHeightMm);
  assert.equal(normalizeEyewearTagConfig({ bridgeWidthMm: 0 }).bridgeWidthMm, DEFAULT_TAG_CONFIG.bridgeWidthMm);
  assert.equal(normalizeEyewearTagConfig({ bridgeHeightMm: -10 }).bridgeHeightMm, DEFAULT_TAG_CONFIG.bridgeHeightMm);
  assert.equal(normalizeEyewearTagConfig({ qrSizeMm: 0 }).qrSizeMm, DEFAULT_TAG_CONFIG.qrSizeMm);
  assert.equal(normalizeEyewearTagConfig({ qrSizeMm: -5 }).qrSizeMm, DEFAULT_TAG_CONFIG.qrSizeMm);

  const dims = deriveTagDimensions(custom);
  assert.equal(dims.totalHeightMm, 120 + 99 + 120);
  assert.equal(dims.foldYMm, 120 + 49.5);
  // Contour bridge width is safely capped to card width so the tag path never inverts
  assert.equal(dims.bridgeWidthMm, 5);
  assert.equal(dims.bridgeXStartMm, 0);
  assert.equal(getMaxDrawableQrSizeMm(dims, false), 4.6);
  assert.equal(getMaxDrawableQrSizeMm(deriveTagDimensions(DEFAULT_TAG_CONFIG), false), 19.6);
  // Extreme tag exceeding A4 height keeps non-negative margins
  const hugeLayout = computeA4EyewearTagLayout(1, custom);
  assert.ok(hugeLayout.marginXMm >= 0 && hugeLayout.marginYMm >= 0);

  const { models, variants } = build32DistinctEyewearFixtures();
  const tags = buildEyewearTagBatch(variants.slice(0, 12), models.slice(0, 12));

  // Verify every size preset produces valid, non-overlapping A4 placements
  for (const preset of TAG_SIZE_PRESETS) {
    const cfg = normalizeEyewearTagConfig({
      ...DEFAULT_TAG_CONFIG,
      themeId: 'modern_navy',
      autoThemeByCategory: false,
      frontWidthMm: preset.frontWidthMm,
      faceHeightMm: preset.faceHeightMm,
      bridgeWidthMm: preset.bridgeWidthMm,
      bridgeHeightMm: preset.bridgeHeightMm,
      qrSizeMm: preset.qrSizeMm,
      showScaleCheck: true,
      showFoldLabel: true,
    });
    const layout = computeA4EyewearTagLayout(tags.length, cfg);
    assert.ok(layout.cols >= 1 && layout.rows >= 1);
    assert.equal(layout.perPage, layout.cols * layout.rows);

    const pages = groupPlacementsByPage(tags, layout);
    for (const pageEntries of pages) {
      for (let i = 0; i < pageEntries.length; i++) {
        const a = pageEntries[i].placement;
        assert.ok(a.xMm >= 0 && a.xMm + a.widthMm <= 210, `${preset.id} exceeds A4 width`);
        assert.ok(a.yMm >= 0 && a.yMm + a.heightMm <= 297, `${preset.id} exceeds A4 height`);
        for (let j = i + 1; j < pageEntries.length; j++) {
          const b = pageEntries[j].placement;
          const overlapsX: boolean = a.xMm < b.xMm + b.widthMm && a.xMm + a.widthMm > b.xMm;
          const overlapsY: boolean = a.yMm < b.yMm + b.heightMm && a.yMm + a.heightMm > b.yMm;
          assert.equal(overlapsX && overlapsY, false, `${preset.id} overlapped on A4`);
        }
      }
    }

    const built = buildEyewearTagsA4Pdf(tags, { config: cfg });
    assert.equal(built.config.themeId, 'modern_navy');
    assert.match(built.filename, /^mido-optics-tags-modern_navy-12pcs-/);
    assert.equal(built.pdf.getNumberOfPages(), layout.pageCount);
  }
});

test('splitPriceParts separates amount and currency cleanly for themed price plaques', () => {
  assert.deepEqual(splitPriceParts('450 EGP'), { amount: '450', currency: 'EGP' });
  assert.deepEqual(splitPriceParts('1,250.50 EGP'), { amount: '1,250.50', currency: 'EGP' });
  assert.deepEqual(splitPriceParts('  990   USD  '), { amount: '990', currency: 'USD' });
  assert.deepEqual(splitPriceParts('750'), { amount: '750', currency: '' });
  assert.deepEqual(splitPriceParts(''), { amount: '', currency: '' });
});

test('formatVariantFrameLabel and summarizeSelectedProducts use brand instead of modelName with fallback', () => {
  assert.equal(
    formatVariantFrameLabel({ brand: 'YAHORS', modelName: 'SQUARE', colorName: 'اسود' }, 1),
    'YAHORS (اسود)'
  );
  assert.equal(
    formatVariantFrameLabel({ brand: 'YAHORS', modelName: 'SQUARE', colorName: 'اسود' }, 2),
    'YAHORS (اسود) ×2'
  );
  assert.equal(
    formatVariantFrameLabel({ brand: '   ', modelName: 'SQUARE', colorName: 'اسود' }, 1),
    'SQUARE (اسود)'
  );
  assert.equal(
    formatVariantFrameLabel({ brand: 'MIDO', modelName: 'ROUND', colorName: '' }, 1),
    'MIDO'
  );

  const { variants } = build32DistinctEyewearFixtures();
  const summary = summarizeSelectedProducts([
    { variant: { ...variants[0], brand: 'YAHORS', modelName: 'SQUARE', colorName: 'اسود', price: 450 }, qty: 1, imageUrl: '' },
    { variant: { ...variants[1], brand: '', modelName: 'CLASSIC', colorName: 'ذهبي', price: 600 }, qty: 2, imageUrl: '' },
  ]);
  assert.equal(summary.frameLabel, 'YAHORS (اسود) + CLASSIC (ذهبي) ×2');
  assert.equal(summary.framePriceTotal, 1650);
  assert.equal(summary.totalUnits, 3);
});

test('buildEyewearTagBatch attaches category metadata without altering dataHash and filterEyewearTags filters and searches by category', () => {
  const categories: InvCategory[] = [
    {
      id: 'cat_tr',
      ownerId: 'owner_test',
      name: 'TR',
      nameAr: 'تي آر',
      slug: 'tr',
      isDefault: false,
      sortOrder: 1,
      status: 'active',
    },
    {
      id: 'cat_metal',
      ownerId: 'owner_test',
      name: 'Fashion Metal',
      nameAr: 'فاشون معدن',
      slug: 'fashion-metal',
      isDefault: false,
      sortOrder: 2,
      status: 'active',
    },
  ];

  const { models, variants } = build32DistinctEyewearFixtures();
  const m0 = { ...models[0], categoryId: 'cat_tr' };
  const m1 = { ...models[1], categoryId: 'cat_metal' };
  const m2 = { ...models[2], categoryId: '' };

  const v0 = { ...variants[0], categoryId: 'cat_tr' };
  const v1 = { ...variants[1], categoryId: 'cat_metal' };
  const v2 = { ...variants[2], categoryId: '' };

  const tagsWithCats = buildEyewearTagBatch([v0, v1, v2], [m0, m1, m2], categories);
  assert.equal(tagsWithCats[0].categoryId, 'cat_tr');
  assert.equal(tagsWithCats[0].categoryName, 'تي آر');
  assert.equal(tagsWithCats[1].categoryId, 'cat_metal');
  assert.equal(tagsWithCats[1].categoryName, 'فاشون معدن');
  assert.equal(tagsWithCats[2].categoryId, '');
  assert.equal(tagsWithCats[2].categoryName, '');

  // Changing categoryId alone must NOT mark an already-generated tag outdated
  const registry = markTagsGenerated({}, tagsWithCats, 1_700_000_000_000);
  const movedTag = buildEyewearTagBatch(
    [{ ...v0, categoryId: 'cat_metal' }],
    [{ ...m0, categoryId: 'cat_metal' }],
    categories
  );
  assert.equal(getEyewearTagStatus(movedTag[0], registry), 'generated');

  const onlyTr = filterEyewearTags({
    tags: tagsWithCats,
    query: '',
    statusFilter: 'all',
    registry,
    selectedIds: new Set(),
    categoryFilter: 'cat_tr',
  });
  assert.equal(onlyTr.length, 1);
  assert.equal(onlyTr[0].variantId, v0.id);

  const onlyUncat = filterEyewearTags({
    tags: tagsWithCats,
    query: '',
    statusFilter: 'all',
    registry,
    selectedIds: new Set(),
    categoryFilter: '__uncategorized__',
  });
  assert.equal(onlyUncat.length, 1);
  assert.equal(onlyUncat[0].variantId, v2.id);

  const byCatName = filterEyewearTags({
    tags: tagsWithCats,
    query: 'فاشون معدن',
    statusFilter: 'all',
    registry,
    selectedIds: new Set(),
  });
  assert.equal(byCatName.length, 1);
  assert.equal(byCatName[0].variantId, v1.id);
});

test('category auto-theming maps every category, alternates kids sky/pink, exports one mixed PDF, and expands color qty 2', () => {
  const categories: InvCategory[] = [
    { id: 'cat_fashion_plastic', ownerId: 'o', name: 'Fashion Plastic', nameAr: 'فاشون بلاستيك', slug: 'fp', isDefault: true, sortOrder: 1, status: 'active' },
    { id: 'cat_fashion_estate', ownerId: 'o', name: 'Fashion Estate', nameAr: 'فاشون إستيت', slug: 'fe', isDefault: true, sortOrder: 2, status: 'active' },
    { id: 'cat_fashion_metal', ownerId: 'o', name: 'Fashion Metal', nameAr: 'فاشون معدن', slug: 'fm', isDefault: true, sortOrder: 3, status: 'active' },
    { id: 'cat_tr', ownerId: 'o', name: 'TR', nameAr: 'TR', slug: 'tr', isDefault: true, sortOrder: 4, status: 'active' },
    { id: 'cat_mens_sunglasses', ownerId: 'o', name: "Men's Sunglasses", nameAr: 'نظارات شمس رجالي', slug: 'ms', isDefault: true, sortOrder: 5, status: 'active' },
    { id: 'cat_womens_sunglasses', ownerId: 'o', name: "Women's Sunglasses", nameAr: 'نظارات شمس حريمي', slug: 'ws', isDefault: true, sortOrder: 6, status: 'active' },
    { id: 'cat_kids_custom', ownerId: 'o', name: 'Kids Frames', nameAr: 'أطفال', slug: 'kids', isDefault: false, sortOrder: 7, status: 'active' },
  ];

  const makeItem = (idx: number, categoryId: string, colorName: string, qty = 1, modelName = `Frame ${idx}`) => {
    const model: InvModel = {
      id: `m_${idx}`,
      ownerId: 'o',
      sku: `SKU-${idx}`,
      skuNormalized: `SKU-${idx}`,
      name: modelName,
      brand: `BRAND-${idx}`,
      categoryId,
      size: '50-18-140',
      notes: '',
      status: 'active',
      variantCount: 1,
      searchText: `${modelName} ${categoryId}`,
    };
    const variant: InvVariant = {
      id: `v_${idx}`,
      ownerId: 'o',
      modelId: model.id,
      colorName,
      qty,
      price: 500 + idx * 50,
      barcode: `MO0009000${idx}`,
      lowStockThreshold: 1,
      status: 'active',
      sku: model.sku,
      modelName,
      brand: model.brand,
      categoryId,
      size: model.size,
    };
    return { model, variant };
  };

  const pairs = [
    makeItem(1, 'cat_fashion_plastic', 'أسود'),
    makeItem(2, 'cat_fashion_estate', 'هافان'),
    makeItem(3, 'cat_fashion_metal', 'ذهبي'),
    makeItem(4, 'cat_tr', 'شفاف'),
    makeItem(5, 'cat_mens_sunglasses', 'أسود'),
    makeItem(6, 'cat_womens_sunglasses', 'بيج'),
    makeItem(7, 'cat_kids_custom', 'أزرق'),
  ];

  const tags = buildEyewearTagBatch(
    pairs.map((p) => p.variant),
    pairs.map((p) => p.model),
    categories
  );

  assert.equal(resolveCategoryTagThemeId(tags[0]), 'classic_gold');
  assert.equal(resolveCategoryTagThemeId(tags[1]), 'minimal_black');
  assert.equal(resolveCategoryTagThemeId(tags[2]), 'sky_pearl');
  assert.equal(resolveCategoryTagThemeId(tags[3]), 'ivory_editorial');
  assert.equal(resolveCategoryTagThemeId(tags[4]), 'modern_navy');
  assert.equal(resolveCategoryTagThemeId(tags[5]), 'rose_glam');
  assert.equal(resolveCategoryTagThemeId(tags[6], 'classic_gold', 0), 'kids_sky');

  // Kids hint detection and alternating fallback
  const kidsPinkHint = { ...tags[6], colorName: 'بينك ورد' };
  const kidsBlueHint = { ...tags[6], colorName: 'لبني عربيات' };
  const kidsNeutral = { ...tags[6], colorName: 'أبيض' };
  assert.equal(resolveCategoryTagThemeId(kidsPinkHint, 'classic_gold', 0), 'kids_pink');
  assert.equal(resolveCategoryTagThemeId(kidsBlueHint, 'classic_gold', 1), 'kids_sky');
  assert.equal(resolveCategoryTagThemeId(kidsNeutral, 'classic_gold', 0), 'kids_sky');
  assert.equal(resolveCategoryTagThemeId(kidsNeutral, 'classic_gold', 1), 'kids_pink');

  // Manual override when autoThemeByCategory is disabled
  const manualCfg = normalizeEyewearTagConfig({ themeId: 'minimal_black', autoThemeByCategory: false });
  assert.equal(resolveEffectiveTagConfig(manualCfg, tags[5], 0).themeId, 'minimal_black');

  // Single combined PDF for all 7 categories
  const mixedPdf = buildEyewearTagsA4Pdf(tags, { config: DEFAULT_TAG_CONFIG });
  assert.equal(mixedPdf.pageCount, 1);
  assert.equal(mixedPdf.tagCount, 7);
  assert.match(mixedPdf.filename, /mixed-7pcs-/);

  // Multi-color model with qty 2 for one color + qty 1 for another expands to 3 tags
  const multiModel = pairs[0].model;
  const vBlackQty2: InvVariant = { ...pairs[0].variant, id: 'v_mc_black', colorName: 'أسود', qty: 2, barcode: 'MO00099901' };
  const vGoldQty1: InvVariant = { ...pairs[0].variant, id: 'v_mc_gold', colorName: 'ذهبي', qty: 1, barcode: 'MO00099902' };
  const expandedMulti = expandEyewearTagsByQty(
    buildEyewearTagBatch([vBlackQty2, vGoldQty1], [multiModel], categories)
  );
  assert.equal(expandedMulti.length, 3);
  assert.equal(expandedMulti.filter((t) => t.variantId === 'v_mc_black').length, 2);
  assert.equal(expandedMulti.filter((t) => t.variantId === 'v_mc_gold').length, 1);
});


