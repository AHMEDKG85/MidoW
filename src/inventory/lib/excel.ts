import ExcelJS from 'exceljs';
import { InvBranch, InvBranchStock, InvCategory, InvModel, InvMovement, InvVariant } from '../types';
import { getMovementTypeLabel, getSourceLabel } from '../i18n';
import { resolveVariantBranchQty, resolveVariantBranchThreshold } from './branches';
import { normalizeSearchText, normalizeSku } from './search';
import { sanitizeBarcodeValue } from './barcode';

export interface ExcelImportRowRaw {
  rowNumber: number;
  sku: string;
  modelName: string;
  brand: string;
  category: string;
  size: string;
  notes: string;
  colorName: string;
  qty: number;
  price: number;
  lowStockThreshold: number;
  barcode: string;
}

export interface ExcelImportValidatedRow extends ExcelImportRowRaw {
  skuNormalized: string;
  matchedCategoryId: string | null;
  matchedCategoryLabel: string;
  errors: string[];
  isValid: boolean;
}

export interface ExcelImportValidationResult {
  rows: ExcelImportValidatedRow[];
  validCount: number;
  errorCount: number;
  groupedModelsCount: number;
}

export function validateExcelImportRows(params: {
  rawRows: ExcelImportRowRaw[];
  existingModels: InvModel[];
  existingVariants: InvVariant[];
  categories: InvCategory[];
  defaultThreshold: number;
}): ExcelImportValidationResult {
  const existingSkus = new Set(
    params.existingModels
      .filter((m) => m.status === 'active')
      .map((m) => m.skuNormalized)
  );
  const existingBarcodes = new Set(
    params.existingVariants
      .filter((v) => v.status === 'active')
      .map((v) => v.barcode.toUpperCase())
  );

  const activeCategories = params.categories.filter((c) => c.status === 'active');

  const seenBarcodesInFile = new Map<string, number>();
  const seenModelColorsInFile = new Map<string, number>();
  const seenSkuCategoryInFile = new Map<string, string>();
  const validSkus = new Set<string>();

  const validated: ExcelImportValidatedRow[] = params.rawRows.map((row) => {
    const errors: string[] = [];
    const skuNorm = normalizeSku(row.sku);
    const barcodeClean = sanitizeBarcodeValue(row.barcode);

    if (!skuNorm) {
      errors.push('SKU مطلوب / SKU is required');
    }
    if (!row.modelName.trim()) {
      errors.push('اسم الموديل مطلوب / Model name is required');
    }
    if (!row.colorName.trim()) {
      errors.push('اسم اللون مطلوب / Color name is required');
    }
    if (!Number.isFinite(row.qty) || row.qty < 0 || !Number.isInteger(row.qty)) {
      errors.push('الكمية يجب أن تكون رقم صحيح >= 0 / Qty must be integer >= 0');
    }
    if (!Number.isFinite(row.price) || row.price < 0) {
      errors.push('سعر البيع غير صالح / Invalid selling price');
    }

    // Match category by ID, slug, Arabic name, or English name
    const catNorm = normalizeSearchText(row.category);
    const matchedCategory = activeCategories.find(
      (c) =>
        c.id === row.category.trim() ||
        c.slug === row.category.trim().toLowerCase() ||
        normalizeSearchText(c.name) === catNorm ||
        normalizeSearchText(c.nameAr) === catNorm
    );
    if (!matchedCategory) {
      errors.push(`تصنيف غير معروف: ${row.category || 'فارغ'} / Unknown category`);
    }

    // Duplicate SKU against existing inventory
    if (skuNorm && existingSkus.has(skuNorm)) {
      errors.push(`SKU موجود بالفعل في المخزون (${skuNorm}) / Duplicate existing SKU`);
    }

    // Duplicate SKU-color variant within the Excel file
    if (skuNorm && row.colorName.trim()) {
      const pairKey = `${skuNorm}::${normalizeSearchText(row.colorName)}`;
      const firstRow = seenModelColorsInFile.get(pairKey);
      if (firstRow !== undefined) {
        errors.push(`لون مكرر لنفس الموديل (صف ${firstRow}) / Duplicate variant in file`);
      } else {
        seenModelColorsInFile.set(pairKey, row.rowNumber);
      }

      const prevCat = seenSkuCategoryInFile.get(skuNorm);
      if (prevCat && matchedCategory && prevCat !== matchedCategory.id) {
        errors.push('تعارض تصنيف لنفس الـ SKU داخل الملف / Conflicting category for same SKU');
      } else if (matchedCategory) {
        seenSkuCategoryInFile.set(skuNorm, matchedCategory.id);
      }
    }

    // Duplicate barcode check (existing + in-file)
    if (barcodeClean) {
      if (barcodeClean.length < 3) {
        errors.push('الباركود قصير جداً (3 أحرف على الأقل) / Barcode too short');
      } else if (existingBarcodes.has(barcodeClean)) {
        errors.push(`باركود مسجل مسبقاً (${barcodeClean}) / Duplicate existing barcode`);
      } else {
        const firstBarcodeRow = seenBarcodesInFile.get(barcodeClean);
        if (firstBarcodeRow !== undefined) {
          errors.push(`باركود مكرر بالملف (صف ${firstBarcodeRow}) / Duplicate barcode in file`);
        } else {
          seenBarcodesInFile.set(barcodeClean, row.rowNumber);
        }
      }
    }

    const isValid = errors.length === 0;
    if (isValid && skuNorm) {
      validSkus.add(skuNorm);
    }

    return {
      ...row,
      sku: row.sku.trim(),
      skuNormalized: skuNorm,
      barcode: barcodeClean,
      lowStockThreshold:
        Number.isFinite(row.lowStockThreshold) && row.lowStockThreshold >= 0
          ? Math.trunc(row.lowStockThreshold)
          : params.defaultThreshold,
      matchedCategoryId: matchedCategory?.id ?? null,
      matchedCategoryLabel: matchedCategory ? `${matchedCategory.nameAr} (${matchedCategory.name})` : row.category,
      errors,
      isValid,
    };
  });

  const validCount = validated.filter((r) => r.isValid).length;
  return {
    rows: validated,
    validCount,
    errorCount: validated.length - validCount,
    groupedModelsCount: validSkus.size,
  };
}

export async function downloadExcelImportTemplate(categories: InvCategory[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Products Import');

  sheet.columns = [
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Model Name', key: 'modelName', width: 24 },
    { header: 'Brand', key: 'brand', width: 16 },
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Size', key: 'size', width: 14 },
    { header: 'Color Name', key: 'colorName', width: 16 },
    { header: 'Quantity', key: 'qty', width: 12 },
    { header: 'Selling Price', key: 'price', width: 14 },
    { header: 'Low Stock Threshold', key: 'lowStockThreshold', width: 18 },
    { header: 'Barcode (Optional)', key: 'barcode', width: 18 },
    { header: 'Notes', key: 'notes', width: 28 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    sku: 'FASH-205',
    modelName: 'FASHION 205',
    brand: 'MIDO',
    category: categories.find((c) => c.status === 'active')?.name || 'Fashion Metal',
    size: '52-18-140',
    colorName: 'Black',
    qty: 10,
    price: 950,
    lowStockThreshold: 3,
    barcode: '',
    notes: 'Example row — replace or delete before import',
  });

  const catSheet = wb.addWorksheet('Valid Categories');
  catSheet.columns = [
    { header: 'Category ID', key: 'id', width: 24 },
    { header: 'English Name', key: 'name', width: 24 },
    { header: 'Arabic Name', key: 'nameAr', width: 24 },
  ];
  catSheet.getRow(1).font = { bold: true };
  categories
    .filter((c) => c.status === 'active')
    .forEach((c) => {
      catSheet.addRow({ id: c.id, name: c.name, nameAr: c.nameAr });
    });

  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buffer, `mido-optics-inventory-template.xlsx`);
}

export async function parseExcelImportFile(file: File): Promise<ExcelImportRowRaw[]> {
  const wb = new ExcelJS.Workbook();
  const arrayBuffer = await file.arrayBuffer();
  await wb.xlsx.load(arrayBuffer);

  const sheet = wb.worksheets[0];
  if (!sheet) return [];

  const headerMap = new Map<string, number>();
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const key = normalizeSearchText(String(cell.value || ''));
    if (key) headerMap.set(key, colNumber);
  });

  const findCol = (aliases: string[], fallbackIndex: number): number => {
    for (const alias of aliases) {
      const idx = headerMap.get(normalizeSearchText(alias));
      if (idx) return idx;
    }
    return fallbackIndex;
  };

  const colSku = findCol(['sku', 'كود الموديل', 'كود'], 1);
  const colName = findCol(['model name', 'product name', 'name', 'اسم الموديل', 'الموديل'], 2);
  const colBrand = findCol(['brand', 'الماركة', 'البراند'], 3);
  const colCat = findCol(['category', 'التصنيف'], 4);
  const colSize = findCol(['size', 'المقاس'], 5);
  const colColor = findCol(['color name', 'color', 'اللون', 'اسم اللون'], 6);
  const colQty = findCol(['quantity', 'qty', 'الكمية'], 7);
  const colPrice = findCol(['selling price', 'price', 'سعر البيع', 'السعر'], 8);
  const colThreshold = findCol(['low stock threshold', 'threshold', 'حد التنبيه'], 9);
  const colBarcode = findCol(['barcode (optional)', 'barcode', 'الباركود'], 10);
  const colNotes = findCol(['notes', 'description', 'ملاحظات', 'الوصف'], 11);

  const cellText = (row: ExcelJS.Row, col: number): string => {
    const val = row.getCell(col).value;
    if (val == null) return '';
    if (typeof val === 'object' && 'text' in val) return String((val as { text: unknown }).text || '').trim();
    return String(val).trim();
  };

  const cellNum = (row: ExcelJS.Row, col: number, fallback = NaN): number => {
    const raw = cellText(row, col);
    if (!raw) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : NaN;
  };

  const rows: ExcelImportRowRaw[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const sku = cellText(row, colSku);
    const modelName = cellText(row, colName);
    const colorName = cellText(row, colColor);
    if (!sku && !modelName && !colorName) return;

    rows.push({
      rowNumber,
      sku,
      modelName,
      brand: cellText(row, colBrand),
      category: cellText(row, colCat),
      size: cellText(row, colSize),
      colorName,
      qty: cellNum(row, colQty, 0),
      price: cellNum(row, colPrice, 0),
      lowStockThreshold: cellNum(row, colThreshold, -1),
      barcode: cellText(row, colBarcode),
      notes: cellText(row, colNotes),
    });
  });

  return rows;
}

export async function exportInventoryToExcel(params: {
  models: InvModel[];
  variants: InvVariant[];
  categories: InvCategory[];
  movements: InvMovement[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
}): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const catMap = new Map(params.categories.map((c) => [c.id, c]));

  const stockSheet = wb.addWorksheet('Current Inventory');
  stockSheet.columns = [
    { header: 'Barcode', key: 'barcode', width: 18 },
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Model Name', key: 'modelName', width: 24 },
    { header: 'Brand', key: 'brand', width: 16 },
    { header: 'Category', key: 'category', width: 22 },
    { header: 'Size', key: 'size', width: 14 },
    { header: 'Color', key: 'colorName', width: 16 },
    { header: 'Available Qty', key: 'qty', width: 14 },
    { header: 'Selling Price (EGP)', key: 'price', width: 18 },
    { header: 'Low Threshold', key: 'threshold', width: 14 },
    { header: 'Stock Status', key: 'stockStatus', width: 16 },
  ];
  stockSheet.getRow(1).font = { bold: true };

  for (const v of params.variants.filter((item) => item.status === 'active')) {
    const cat = catMap.get(v.categoryId);
    const stockStatus =
      v.qty <= 0 ? 'Out of Stock' : v.qty <= v.lowStockThreshold ? 'Low Stock' : 'In Stock';
    stockSheet.addRow({
      barcode: v.barcode,
      sku: v.sku,
      modelName: v.modelName,
      brand: v.brand,
      category: cat ? `${cat.nameAr} (${cat.name})` : v.categoryId,
      size: v.size,
      colorName: v.colorName,
      qty: v.qty,
      price: v.price,
      threshold: v.lowStockThreshold,
      stockStatus,
    });
  }

  const activeBranches = (params.branches || [])
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (activeBranches.length > 0) {
    const brSheet = wb.addWorksheet('Branch Stock Breakdown');
    brSheet.columns = [
      { header: 'Branch Code', key: 'branchCode', width: 14 },
      { header: 'Branch Name', key: 'branchName', width: 22 },
      { header: 'SKU', key: 'sku', width: 16 },
      { header: 'Model Name', key: 'modelName', width: 24 },
      { header: 'Color', key: 'colorName', width: 16 },
      { header: 'Barcode', key: 'barcode', width: 18 },
      { header: 'Branch Qty', key: 'qty', width: 12 },
      { header: 'Low Threshold', key: 'threshold', width: 14 },
    ];
    brSheet.getRow(1).font = { bold: true };
    for (const br of activeBranches) {
      for (const v of params.variants.filter((item) => item.status === 'active')) {
        const q = resolveVariantBranchQty({
          variant: v,
          branchId: br.id,
          branchStock: params.branchStock || [],
        });
        const th = resolveVariantBranchThreshold({
          variant: v,
          branchId: br.id,
          branchStock: params.branchStock || [],
        });
        brSheet.addRow({
          branchCode: br.code,
          branchName: `${br.nameAr} (${br.name})`,
          sku: v.sku,
          modelName: v.modelName,
          colorName: v.colorName,
          barcode: v.barcode,
          qty: q,
          threshold: th,
        });
      }
    }
  }

  const movSheet = wb.addWorksheet('Inventory Movements');
  movSheet.columns = [
    { header: 'Date', key: 'date', width: 22 },
    { header: 'Branch', key: 'branch', width: 20 },
    { header: 'Type', key: 'type', width: 18 },
    { header: 'Model', key: 'modelName', width: 22 },
    { header: 'Color', key: 'colorName', width: 14 },
    { header: 'Barcode', key: 'barcode', width: 16 },
    { header: 'Before', key: 'qtyBefore', width: 10 },
    { header: 'Change', key: 'delta', width: 10 },
    { header: 'After', key: 'qtyAfter', width: 10 },
    { header: 'Source', key: 'source', width: 18 },
    { header: 'Ref ID', key: 'refId', width: 18 },
    { header: 'Reason', key: 'reason', width: 28 },
  ];
  movSheet.getRow(1).font = { bold: true };

  for (const m of params.movements) {
    movSheet.addRow({
      date: new Date(m.createdAtMs).toISOString().replace('T', ' ').slice(0, 19),
      branch: m.branchName || m.branchId || 'Main Branch',
      type: getMovementTypeLabel(m.type, 'en'),
      modelName: m.modelName,
      colorName: m.colorName,
      barcode: m.barcode,
      qtyBefore: m.qtyBefore,
      delta: m.delta,
      qtyAfter: m.qtyAfter,
      source: getSourceLabel(m.source, 'en'),
      refId: m.refId,
      reason: m.reason,
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buffer, `mido-optics-inventory-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function triggerExcelDownload(buffer: ArrayBuffer | Uint8Array, filename: string): void {
  const blob = new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
