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
    case 'thermal_40x60':
      return { widthMm: 40, heightMm: 60 };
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
  isPortrait?: boolean;
  qrSize: number;
  qrX: number;
  qrY: number;
  textX: number;
  textCenterX: number;
  textWidth: number;
  dividerY?: number;
  brandY: number;
  colorY: number;
  priceY: number;
  codeY: number;
}

/**
 * Computes QR label layout:
 * - Landscape (width >= height): Large QR on LEFT, stacked details on RIGHT
 * - Portrait (height > width, e.g. 40x60 mm / 4x6 cm): Large centered QR on TOP, details stacked BELOW
 */
export function computeQrLabelLayout(widthPx: number, heightPx: number): QrLabelLayout {
  if (heightPx > widthPx) {
    const padX = Math.max(16, Math.round(widthPx * 0.05));
    const padY = Math.max(16, Math.round(heightPx * 0.035));
    const maxQrW = Math.max(96, widthPx - padX * 2);
    const maxQrH = Math.max(96, Math.round(heightPx * 0.55));
    const qrSize = Math.max(96, Math.min(maxQrW, maxQrH));
    const qrX = Math.round((widthPx - qrSize) / 2);
    const qrY = padY;

    const gap = Math.max(10, Math.round(heightPx * 0.018));
    const dividerY = qrY + qrSize + gap;
    const textAreaTop = dividerY + gap;
    const textAreaBottom = heightPx - padY;
    const textAreaH = Math.max(100, textAreaBottom - textAreaTop);
    const textWidth = Math.max(80, widthPx - padX * 2);

    return {
      isPortrait: true,
      qrSize,
      qrX,
      qrY,
      textX: padX,
      textCenterX: Math.round(widthPx / 2),
      textWidth,
      dividerY,
      brandY: Math.round(textAreaTop + textAreaH * 0.14),
      colorY: Math.round(textAreaTop + textAreaH * 0.39),
      priceY: Math.round(textAreaTop + textAreaH * 0.65),
      codeY: Math.round(textAreaTop + textAreaH * 0.89),
    };
  }

  const padX = Math.max(8, Math.round(widthPx * 0.03));
  const padY = Math.max(6, Math.round(heightPx * 0.05));
  const qrMaxH = Math.max(96, heightPx - padY * 2);
  const qrMaxW = Math.max(96, Math.round(widthPx * 0.56));
  const qrSize = Math.max(96, Math.min(qrMaxH, qrMaxW));
  const qrX = padX;
  const qrY = Math.round((heightPx - qrSize) / 2);

  const gap = Math.max(8, Math.round(widthPx * 0.025));
  const textX = qrX + qrSize + gap;
  const rightPad = Math.max(8, Math.round(widthPx * 0.035));
  const textWidth = Math.max(64, widthPx - textX - rightPad);
  const textCenterX = textX + Math.round(textWidth / 2);

  return {
    isPortrait: false,
    qrSize,
    qrX,
    qrY,
    textX,
    textCenterX,
    textWidth,
    brandY: Math.round(heightPx * 0.22),
    colorY: Math.round(heightPx * 0.45),
    priceY: Math.round(heightPx * 0.69),
    codeY: Math.round(heightPx * 0.88),
  };
}

function renderLabelBitmapDataUrl(
  item: PrintableLabelItem,
  widthMm: number,
  heightMm: number,
  showPrice = true
): string {
  const pxPerMm = 20; // ~508 DPI for razor-sharp thermal and A4 QR modules
  const widthPx = Math.max(400, Math.round(widthMm * pxPerMm));
  const heightPx = Math.max(240, Math.round(heightMm * pxPerMm));
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(1, Math.round(Math.min(widthPx, heightPx) / 500));
  ctx.strokeRect(1, 1, widthPx - 2, heightPx - 2);

  const layout = computeQrLabelLayout(widthPx, heightPx);
  const isPortrait = Boolean(layout.isPortrait);
  const qrCanvas = document.createElement('canvas');
  // Full 4-module white quiet zone + larger physical size makes phone camera detection effortless.
  renderQrCodeToCanvas(qrCanvas, item.barcode, { size: layout.qrSize, margin: 4 });

  const brand = (item.brand || 'MIDO').trim() || 'MIDO';
  const colorText = (item.colorName || '').trim();
  const priceText =
    typeof item.price === 'number' && item.price >= 0
      ? `${item.price.toLocaleString('en-US')} EGP`
      : '';
  const codeText = String(item.barcode || '').trim();

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, layout.qrX, layout.qrY, layout.qrSize, layout.qrSize);

  // Subtle separator strictly outside the QR quiet zone
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = Math.max(1, Math.round(Math.min(widthPx, heightPx) / 550));
  ctx.beginPath();
  if (isPortrait && layout.dividerY) {
    ctx.moveTo(layout.textX, layout.dividerY);
    ctx.lineTo(widthPx - layout.textX, layout.dividerY);
  } else {
    const dividerX = Math.round((layout.qrX + layout.qrSize + layout.textX) / 2);
    ctx.moveTo(dividerX, Math.round(heightPx * 0.1));
    ctx.lineTo(dividerX, Math.round(heightPx * 0.9));
  }
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const typeScale = isPortrait ? Math.round(widthPx * 0.6) : heightPx;

  // 1) Brand (darker bronze-gold for strong contrast on thermal & color printers)
  ctx.fillStyle = '#785610';
  fitCanvasText(
    ctx,
    brand,
    layout.textWidth,
    Math.round(typeScale * 0.145),
    Math.max(12, Math.round(typeScale * 0.072)),
    800
  );
  ctx.fillText(brand, layout.textCenterX, layout.brandY, layout.textWidth);

  // 2) Color
  if (colorText) {
    ctx.fillStyle = '#0f172a';
    fitCanvasText(
      ctx,
      colorText,
      layout.textWidth,
      Math.round(typeScale * 0.125),
      Math.max(11, Math.round(typeScale * 0.068)),
      700
    );
    ctx.fillText(colorText, layout.textCenterX, layout.colorY, layout.textWidth);
  }

  // 3) Selling Price
  if (showPrice && priceText) {
    ctx.fillStyle = '#000000';
    fitCanvasText(
      ctx,
      priceText,
      layout.textWidth,
      Math.round(typeScale * 0.155),
      Math.max(12, Math.round(typeScale * 0.075)),
      800
    );
    ctx.fillText(priceText, layout.textCenterX, layout.priceY, layout.textWidth);
  }

  // 4) Fallback code reference
  if (codeText) {
    ctx.fillStyle = '#334155';
    const codeFontSize = Math.max(10, Math.round(typeScale * 0.078));
    ctx.font = `600 ${codeFontSize}px monospace`;
    ctx.fillText(codeText, layout.textCenterX, layout.codeY, layout.textWidth);
  }

  return canvas.toDataURL('image/jpeg', 0.92);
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
      compress: true,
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
        pdf.addImage(dataUrl, 'JPEG', place.xMm, place.yMm, place.widthMm, place.heightMm);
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
    compress: true,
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
      pdf.addImage(dataUrl, 'JPEG', 0, 0, dims.widthMm, dims.heightMm);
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
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const blob = built.pdf.output('blob');
      if (blob instanceof Blob) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = built.filename;
        link.rel = 'noopener';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        window.setTimeout(() => link.remove(), 1000);
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return {
          filename: built.filename,
          pageCount: built.pageCount,
          labelCount: built.labelCount,
        };
      }
    } catch {
      // Fallback to jsPDF built-in save
    }
  }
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
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  return true;
}
