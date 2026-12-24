import { InvModel, InvVariant } from '../types';

export interface SelectedSaleProductLine {
  variant: InvVariant;
  qty: number;
  imageUrl: string;
}

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeBarcodeQuery(raw: string): string {
  const replaced = String(raw || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
  return replaced.trim().replace(/\s+/g, '').toUpperCase().slice(0, 80);
}

export function resolveVariantImageUrl(
  variant: InvVariant,
  models: InvModel[] = [],
  images?: Map<string, string>
): string {
  if (!images) return '';
  if (variant.imageId) {
    const varImg = images.get(variant.imageId);
    if (varImg) return varImg;
  }
  const model = models.find((m) => m.id === variant.modelId);
  if (model?.imageId) {
    const modelImg = images.get(model.imageId);
    if (modelImg) return modelImg;
  }
  return '';
}

export function findActiveVariantByBarcodeOrSku(
  rawQuery: string,
  variants: InvVariant[]
): InvVariant | null {
  const clean = normalizeBarcodeQuery(rawQuery);
  if (!clean) return null;

  const active = variants.filter((v) => v.status === 'active');
  const byExactBarcode = active.find(
    (v) => normalizeBarcodeQuery(v.barcode) === clean
  );
  if (byExactBarcode) return byExactBarcode;

  // Fallback to exact SKU match (prefer variant with available stock first)
  const skuMatches = active.filter((v) => normalizeBarcodeQuery(v.sku) === clean);
  if (skuMatches.length === 0) return null;
  return skuMatches.find((v) => v.qty > 0) ?? skuMatches[0];
}

export interface AddScannedLineResult {
  status: 'added' | 'duplicate' | 'out_of_stock';
  nextLines: SelectedSaleProductLine[];
  message: string;
}

export function addScannedVariantLine(
  currentLines: SelectedSaleProductLine[],
  variant: InvVariant,
  imageUrl: string
): AddScannedLineResult {
  const alreadyExists = currentLines.some((line) => line.variant.id === variant.id);
  if (alreadyExists) {
    return {
      status: 'duplicate',
      nextLines: currentLines,
      message: `المنتج «${variant.modelName} (${variant.colorName})» مضاف بالفعل في الطلب — لتعديل الكمية استخدم زر (+) بجانب المنتج.`,
    };
  }

  if (variant.qty <= 0) {
    return {
      status: 'out_of_stock',
      nextLines: currentLines,
      message: `المنتج «${variant.modelName} (${variant.colorName})» غير متوفر بالمخزون حالياً (الكمية المتاحة: 0).`,
    };
  }

  return {
    status: 'added',
    nextLines: [...currentLines, { variant, qty: 1, imageUrl }],
    message: `تمت إضافة «${variant.modelName} (${variant.colorName})» — السعر ${variant.price} ج.م`,
  };
}

export function updateSelectedLineQty(
  currentLines: SelectedSaleProductLine[],
  variantId: string,
  nextQty: number
): { nextLines: SelectedSaleProductLine[]; cappedMessage?: string } {
  const target = currentLines.find((line) => line.variant.id === variantId);
  if (!target) return { nextLines: currentLines };

  const normalizedQty = Math.trunc(Number(nextQty) || 0);
  if (normalizedQty <= 0) {
    return {
      nextLines: currentLines.filter((line) => line.variant.id !== variantId),
    };
  }

  const maxAvailable = Math.max(1, Math.trunc(target.variant.qty));
  if (normalizedQty > maxAvailable) {
    return {
      nextLines: currentLines,
      cappedMessage: `الكمية المتاحة في المخزون لـ «${target.variant.modelName} (${target.variant.colorName})» هي ${target.variant.qty} فقط`,
    };
  }

  return {
    nextLines: currentLines.map((line) =>
      line.variant.id === variantId ? { ...line, qty: normalizedQty } : line
    ),
  };
}

export function removeSelectedLine(
  currentLines: SelectedSaleProductLine[],
  variantId: string
): SelectedSaleProductLine[] {
  return currentLines.filter((line) => line.variant.id !== variantId);
}

export function formatVariantFrameLabel(
  variant: Pick<InvVariant, 'brand' | 'modelName' | 'colorName'>,
  qty = 1
): string {
  const brandOrModel = (variant.brand || '').trim() || (variant.modelName || '').trim();
  const color = (variant.colorName || '').trim();
  const base = color ? `${brandOrModel} (${color})` : brandOrModel;
  const suffix = qty > 1 ? ` ×${qty}` : '';
  return `${base}${suffix}`.slice(0, 120);
}

export function summarizeSelectedProducts(lines: SelectedSaleProductLine[]): {
  frameLabel: string;
  framePriceTotal: number;
  totalUnits: number;
  primaryImageUrl: string;
} {
  if (lines.length === 0) {
    return {
      frameLabel: '',
      framePriceTotal: 0,
      totalUnits: 0,
      primaryImageUrl: '',
    };
  }

  const frameLabel = lines
    .map((s) => formatVariantFrameLabel(s.variant, s.qty))
    .join(' + ')
    .slice(0, 120);

  const rawSum = lines.reduce(
    (acc, s) => acc + (Number(s.variant.price) || 0) * Math.max(1, s.qty),
    0
  );
  const framePriceTotal = Math.round(rawSum * 100) / 100;
  const totalUnits = lines.reduce((acc, s) => acc + Math.max(1, s.qty), 0);
  const primaryImageUrl = lines.find((s) => Boolean(s.imageUrl))?.imageUrl || '';

  return {
    frameLabel,
    framePriceTotal,
    totalUnits,
    primaryImageUrl,
  };
}
