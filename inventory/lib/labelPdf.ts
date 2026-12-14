import { jsPDF } from 'jspdf';
import { InvLabelPreset, InvVariant } from '../types';
import { renderQrCodeToCanvas } from './barcode';

export interface PrintableLabelItem {
  variantId: string;
  modelName: string; // retained for compatibility with existing callers; not printed
  brand?: string;
  colorName: string;
  barcode: string;
  sku: string;
  price?: number;
  copies?: number;
}

export interface LabelDimensions {
  widthMm: number;
  heightMm: number;
}

export interface A4GridPlacement {
  pageIndex: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export function getLabelPresetDimensions(
  preset: InvLabelPreset,
  customWidthMm = 50,
  customHeightMm = 30
): LabelDimensions {
  switch (preset) {
    case 'thermal_40x20':
      return { widthMm: 40, heightMm: 20 };
    case 'thermal_50x30':
      return { widthMm: 50, heightMm: 30 };
    case 'a4_grid':
      return {
        widthMm: Math.max(25, Math.min(95, customWidthMm || 50)),
        heightMm: Math.max(15, Math.min(70, customHeightMm || 30)),
      };
    case 'custom':
    default:
      return {
        widthMm: Math.max(20, Math.min(200, customWidthMm || 50)),
        heightMm: Math.max(12, Math.min(150, customHeightMm || 30)),
      };
  }
}

export function computeA4GridLayout(
  totalLabels: number,
  labelWidthMm: number,
  labelHeightMm: number
): {
  cols: number;
  rows: number;
  perPage: number;
  placements: A4GridPlacement[];
} {
  const pageW = 210;
  const pageH = 297;
  const marginX = 8;
  const marginY = 10;
  const gapX = 3;
  const gapY = 3;

  const usableW = pageW - marginX * 2;
  const usableH = pageH - marginY * 2;

  const cols = Math.max(1, Math.floor((usableW + gapX) / (labelWidthMm + gapX)));
  const rows = Math.max(1, Math.floor((usableH + gapY) / (labelHeightMm + gapY)));
  const perPage = cols * rows;

  const placements: A4GridPlacement[] = [];
  for (let i = 0; i < totalLabels; i++) {
    const pageIndex = Math.floor(i / perPage);
    const indexOnPage = i % perPage;
    const row = Math.floor(indexOnPage / cols);
    const col = indexOnPage % cols;
    placements.push({
      pageIndex,
      xMm: marginX + col * (labelWidthMm + gapX),
      yMm: marginY + row * (labelHeightMm + gapY),
      widthMm: labelWidthMm,
      heightMm: labelHeightMm,
    });
  }

  return { cols, rows, perPage, placements };
}

export function expandPrintableLabels(items: PrintableLabelItem[]): PrintableLabelItem[] {
  const out: PrintableLabelItem[] = [];
  for (const item of items) {
    const copies = Math.max(1, Math.min(200, Math.trunc(item.copies ?? 1)));
    for (let i = 0; i < copies; i++) {
      out.push({ ...item, copies: 1 });
    }
  }
  return out;
}

export function variantsToPrintableLabels(
  variants: InvVariant[],
  copiesByVariantId?: Record<string, number>
): PrintableLabelItem[] {
  return variants.map((v) => ({
    variantId: v.id,
    modelName: v.modelName,
    brand: v.brand,
    colorName: v.colorName,
    barcode: v.barcode,
    sku: v.sku,
    price: v.price,
    copies: copiesByVariantId?.[v.id] ?? 1,
  }));
}

function fitCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  preferredSize: number,
  minSize: number,
  weight = 700
): void {
  let size = preferredSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px "Cairo", "Segoe UI", Arial, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  }
  ctx.font = `${weight} ${Math.max(minSize, size)}px "Cairo", "Segoe UI", Arial, sans-serif`;
}

export interface QrLabelLayout {
  qrSize: number;
  qrX: number;
  qrY: number;
  brandY: number;
  priceY: number;
  codeY: number;
}

/** Centered QR-first layout used by every downloaded PDF label size. */
export function computeQrLabelLayout(widthPx: number, heightPx: number): QrLabelLayout {
  const qrSize = Math.max(
    96,
    Math.min(Math.round(heightPx * 0.54), Math.round(widthPx * 0.52))
  );
  const qrY = Math.round(heightPx * 0.035);
  const brandY = qrY + qrSize + Math.round(heightPx * 0.04);
  return {
    qrSize,
    qrX: Math.round((widthPx - qrSize) / 2),
    qrY,
    brandY,
    priceY: brandY + Math.round(heightPx * 0.12),
    codeY: heightPx - Math.round(heightPx * 0.045),
  };
}

function renderLabelBitmapDataUrl(
  item: PrintableLabelItem,
  widthMm: number,
  heightMm: number,
  showPrice = true
): string {
  const pxPerMm = 11.811; // ~300 DPI
  const widthPx = Math.max(240, Math.round(widthMm * pxPerMm));
  const heightPx = Math.max(140, Math.round(heightMm * pxPerMm));
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(1, Math.round(widthPx / 500));
  ctx.strokeRect(2, 2, widthPx - 4, heightPx - 4);

  const pad = Math.round(widthPx * 0.045);
  const qrCanvas = document.createElement('canvas');
  // Keep the same centered, vertical composition across thermal and A4 PDFs.
  // The QR remains large enough to scan while leaving room for the product text.
  const layout = computeQrLabelLayout(widthPx, heightPx);
  renderQrCodeToCanvas(qrCanvas, item.barcode, { size: layout.qrSize, margin: 4 });

  const brand = (item.brand || 'MIDO').trim() || 'MIDO';
  const priceText = typeof item.price === 'number' && item.price >= 0
    ? `${item.price.toLocaleString('en-US')} EGP`
    : '';
  const codeText = String(item.barcode || '').trim();

  ctx.imageSmoothingEnabled = false;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';

  ctx.drawImage(qrCanvas, layout.qrX, layout.qrY, layout.qrSize, layout.qrSize);

  const brandY = layout.brandY;
  ctx.fillStyle = '#8f6c1e';
  fitCanvasText(
    ctx,
    brand,
    widthPx - pad * 2,
    Math.round(heightPx * 0.115),
    Math.max(10, Math.round(heightPx * 0.06))
  );
  ctx.fillText(brand, widthPx / 2, brandY, widthPx - pad * 2);

  if (showPrice && priceText) {
    ctx.fillStyle = '#0f172a';
    fitCanvasText(
      ctx,
      priceText,
      widthPx - pad * 2,
      Math.round(heightPx * 0.11),
      Math.max(10, Math.round(heightPx * 0.058))
    );
    ctx.fillText(priceText, widthPx / 2, layout.priceY, widthPx - pad * 2);
  }

  ctx.fillStyle = '#334155';
  ctx.font = `600 ${Math.max(9, Math.round(heightPx * 0.045))}px monospace`;
  ctx.fillText(codeText, widthPx / 2, layout.codeY, widthPx - pad * 2);

  return canvas.toDataURL('image/png');
}

export function buildBarcodeLabelsPdf(params: {
  items: PrintableLabelItem[];
  preset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  showPrice?: boolean;
}): { pdf: jsPDF; filename: string; pageCount: number; labelCount: number } {
  const expanded = expandPrintableLabels(params.items);
  const dims = getLabelPresetDimensions(params.preset, params.labelWidthMm, params.labelHeightMm);
  const showPrice = params.showPrice ?? true;

  if (params.preset === 'a4_grid') {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const layout = computeA4GridLayout(expanded.length, dims.widthMm, dims.heightMm);
    const totalPages = Math.max(1, Math.ceil(expanded.length / layout.perPage));

    for (let p = 1; p < totalPages; p++) {
      pdf.addPage('a4', 'portrait');
    }

    expanded.forEach((item, index) => {
      const place = layout.placements[index];
      pdf.setPage(place.pageIndex + 1);
      const dataUrl = renderLabelBitmapDataUrl(item, dims.widthMm, dims.heightMm, showPrice);
      if (dataUrl) {
        pdf.addImage(dataUrl, 'PNG', place.xMm, place.yMm, place.widthMm, place.heightMm);
      }
    });

    return {
      pdf,
      filename: `mido-optics-qr-labels-a4-${new Date().toISOString().slice(0, 10)}.pdf`,
      pageCount: totalPages,
      labelCount: expanded.length,
    };
  }

  // Thermal label printer: 1 label per page matching exact label dimensions
  const orientation = dims.widthMm >= dims.heightMm ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: [dims.widthMm, dims.heightMm],
  });

  expanded.forEach((item, index) => {
    if (index > 0) {
      pdf.addPage([dims.widthMm, dims.heightMm], orientation);
    }
    const dataUrl = renderLabelBitmapDataUrl(item, dims.widthMm, dims.heightMm, showPrice);
    if (dataUrl) {
      pdf.addImage(dataUrl, 'PNG', 0, 0, dims.widthMm, dims.heightMm);
    }
  });

  return {
    pdf,
    filename: `mido-optics-qr-labels-${dims.widthMm}x${dims.heightMm}mm-${new Date().toISOString().slice(0, 10)}.pdf`,
    pageCount: Math.max(1, expanded.length),
    labelCount: expanded.length,
  };
}

export function downloadBarcodeLabelsPdf(params: {
  items: PrintableLabelItem[];
  preset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  showPrice?: boolean;
}): { filename: string; pageCount: number; labelCount: number } {
  const built = buildBarcodeLabelsPdf(params);
  built.pdf.save(built.filename);
  return {
    filename: built.filename,
    pageCount: built.pageCount,
    labelCount: built.labelCount,
  };
}

export function openBarcodeLabelsPrintWindow(params: {
  items: PrintableLabelItem[];
  preset: InvLabelPreset;
  labelWidthMm: number;
  labelHeightMm: number;
  showPrice?: boolean;
}): boolean {
  const built = buildBarcodeLabelsPdf(params);
  const blobUrl = built.pdf.output('bloburl');
  const link = document.createElement('a');
  link.href = String(blobUrl);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
  return true;
}
