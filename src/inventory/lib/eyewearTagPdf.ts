import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  A4_TAG_SHEET,
  A4EyewearTagLayout,
  computeA4EyewearTagLayout,
  EyewearTagRecord,
  groupPlacementsByPage,
  TAG_DIMS,
} from './eyewearTag';

const FONT_STACK = '"Cairo", "Segoe UI", Tahoma, Arial, sans-serif';
const DISPLAY_FONT = 'Georgia, "Times New Roman", serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

const GOLD_PRIMARY = '#B88F32';
const GOLD_BRIGHT = '#C9A24B';
const GOLD_LIGHT = '#E6CD8B';
const SKY_BLUE = '#38BDF8';
const SKY_BLUE_DEEP = '#0EA5E9';
const INK_DARK = '#0F172A';
const INK_MID = '#334155';
const INK_MUTED = '#475569';

export interface RenderEyewearTagOptions {
  pxPerMm?: number;
  showFoldLine?: boolean;
  showCutContour?: boolean;
  format?: 'png' | 'jpeg';
  quality?: number;
}

export interface BuiltEyewearTagsPdf {
  pdf: jsPDF;
  filename: string;
  pageCount: number;
  tagCount: number;
  layout: A4EyewearTagLayout;
}

function fitTextFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  preferredPx: number,
  minPx: number,
  weight = 700,
  family = FONT_STACK
): number {
  let size = preferredPx;
  while (size > minPx) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  }
  const finalSize = Math.max(minPx, size);
  ctx.font = `${weight} ${finalSize}px ${family}`;
  return finalSize;
}

/** Wraps text into at most 2 lines, truncating gracefully with ellipsis if still wider than maxWidth. */
function wrapTwoLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const words = clean.split(/\s+/);
  if (words.length <= 1) {
    let out = clean;
    while (out.length > 2 && ctx.measureText(`${out}…`).width > maxWidth) {
      out = out.slice(0, -1);
    }
    return [out.length < clean.length ? `${out}…` : out];
  }

  let line1 = words[0];
  let i = 1;
  while (i < words.length && ctx.measureText(`${line1} ${words[i]}`).width <= maxWidth) {
    line1 += ` ${words[i]}`;
    i += 1;
  }
  if (i >= words.length) return [line1];

  let line2 = words.slice(i).join(' ');
  if (ctx.measureText(line2).width > maxWidth) {
    while (line2.length > 2 && ctx.measureText(`${line2}…`).width > maxWidth) {
      line2 = line2.slice(0, -1);
    }
    line2 = `${line2}…`;
  }
  return [line1, line2];
}

/** Generates a crisp pure-black-on-white QR code canvas with a full 4-module quiet zone. */
export function createCrispQrCanvas(payload: string, targetSizePx: number): HTMLCanvasElement {
  const clean = String(payload || '').trim();
  if (!clean) throw new Error('QR payload is required');
  const ecl: 'M' | 'L' = clean.length <= 16 ? 'M' : 'L';
  const qr = QRCode.create(clean, { errorCorrectionLevel: ecl });
  const quietZone = 4;
  const totalModules = qr.modules.size + quietZone * 2;
  const size = Math.max(totalModules, Math.trunc(targetSizePx));
  const scale = Math.max(1, Math.floor(size / totalModules));
  const renderedSize = totalModules * scale;
  const offset = Math.floor((size - renderedSize) / 2);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to acquire QR canvas context');

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < qr.modules.size; r++) {
    for (let c = 0; c < qr.modules.size; c++) {
      if (qr.modules.get(r, c)) {
        ctx.fillRect(
          offset + (c + quietZone) * scale,
          offset + (r + quietZone) * scale,
          scale,
          scale
        );
      }
    }
  }
  return canvas;
}

/** Generates a small crisp data URL for SVG/HTML live preview components. */
export function renderQrPayloadDataUrl(payload: string, sizePx = 320): string {
  if (typeof document === 'undefined') return '';
  try {
    return createCrispQrCanvas(payload, sizePx).toDataURL('image/png');
  } catch {
    return '';
  }
}

/** Draws the light-blue (لبني) eyeglasses icon on the fixed back face using exact mm coordinates. */
function drawLightBlueGlasses(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  mm: (val: number) => number
): void {
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.strokeStyle = SKY_BLUE_DEEP;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = Math.max(2, mm(0.58));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const lensW = mm(6.2);
  const lensH = mm(4.1);
  const gap = mm(2.2);
  const rx = mm(1.7);

  // Subtle translucent sky-blue lens fill + crisp sky-blue frame stroke
  const drawRoundedLens = (x: number, y: number) => {
    ctx.beginPath();
    ctx.moveTo(x + rx, y);
    ctx.lineTo(x + lensW - rx, y);
    ctx.quadraticCurveTo(x + lensW, y, x + lensW, y + rx);
    ctx.lineTo(x + lensW, y + lensH - rx * 1.05);
    ctx.quadraticCurveTo(x + lensW, y + lensH, x + lensW - rx * 1.25, y + lensH);
    ctx.lineTo(x + rx * 1.25, y + lensH);
    ctx.quadraticCurveTo(x, y + lensH, x, y + lensH - rx * 1.05);
    ctx.lineTo(x, y + rx);
    ctx.quadraticCurveTo(x, y, x + rx, y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = SKY_BLUE;
    ctx.stroke();
  };

  const leftX = -gap / 2 - lensW;
  const rightX = gap / 2;
  const topY = -lensH / 2;
  drawRoundedLens(leftX, topY);
  drawRoundedLens(rightX, topY);

  // Nose bridge arch
  ctx.beginPath();
  ctx.strokeStyle = SKY_BLUE_DEEP;
  ctx.lineWidth = Math.max(2, mm(0.52));
  ctx.moveTo(leftX + lensW - mm(0.15), topY + mm(1.2));
  ctx.quadraticCurveTo(0, topY + mm(0.15), rightX + mm(0.15), topY + mm(1.2));
  ctx.stroke();

  // Short temple tips for unmistakable eyewear silhouette
  ctx.beginPath();
  ctx.moveTo(leftX, topY + mm(0.95));
  ctx.lineTo(leftX - mm(1.75), topY + mm(0.55));
  ctx.moveTo(rightX + lensW, topY + mm(0.95));
  ctx.lineTo(rightX + lensW + mm(1.75), topY + mm(0.55));
  ctx.stroke();

  // Tiny lens sheen diagonal highlights
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1.2, mm(0.28));
  ctx.moveTo(leftX + mm(1.2), topY + mm(2.5));
  ctx.lineTo(leftX + mm(2.2), topY + mm(1.1));
  ctx.moveTo(rightX + mm(1.2), topY + mm(2.5));
  ctx.lineTo(rightX + mm(2.2), topY + mm(1.1));
  ctx.stroke();

  ctx.restore();
}

/** Traces the exact connected single-piece tag contour (30×20 front + 25×7 bridge + 30×20 back). */
function traceConnectedTagContour(
  ctx: CanvasRenderingContext2D,
  mm: (val: number) => number,
  insetMm = 0
): void {
  const i = insetMm;
  const fW = TAG_DIMS.frontWidthMm;
  const fH = TAG_DIMS.frontHeightMm;
  const bStartX = TAG_DIMS.bridgeXStartMm;
  const bEndX = TAG_DIMS.bridgeXEndMm;
  const bTopY = TAG_DIMS.bridgeYStartMm;
  const bBotY = TAG_DIMS.bridgeYEndMm;
  const totalW = TAG_DIMS.totalWidthMm;

  ctx.beginPath();
  // Start top-left of front face
  ctx.moveTo(mm(i), mm(i));
  ctx.lineTo(mm(fW - i), mm(i));
  // Step down into top edge of bridge
  ctx.lineTo(mm(bStartX - i), mm(bTopY + i));
  ctx.lineTo(mm(bEndX + i), mm(bTopY + i));
  // Step up to top of back face
  ctx.lineTo(mm(bEndX + i), mm(i));
  ctx.lineTo(mm(totalW - i), mm(i));
  // Right edge of back face
  ctx.lineTo(mm(totalW - i), mm(fH - i));
  // Bottom of back face
  ctx.lineTo(mm(bEndX + i), mm(fH - i));
  // Step up to bottom of bridge
  ctx.lineTo(mm(bEndX + i), mm(bBotY - i));
  ctx.lineTo(mm(bStartX - i), mm(bBotY - i));
  // Step down to bottom of front face
  ctx.lineTo(mm(fW - i), mm(fH - i));
  ctx.lineTo(mm(i), mm(fH - i));
  ctx.closePath();
}

/** Draws subtle luxury corner accent L-marks inside a face rectangle. */
function drawCornerOrnaments(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  color: string,
  lineWidth: number
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  // top-left
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  // top-right
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  // bottom-right
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  // bottom-left
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders the full connected 85 mm × 20 mm eyewear tag spread at high DPI
 * (default 24 px/mm ≈ 610 DPI) for crystal-clear printing & QR scanning.
 */
export function renderEyewearTagSpreadCanvas(
  tag: EyewearTagRecord,
  options?: RenderEyewearTagOptions
): HTMLCanvasElement {
  const pxPerMm = Math.max(12, options?.pxPerMm ?? 24);
  const mm = (val: number) => val * pxPerMm;
  const widthPx = Math.round(mm(TAG_DIMS.totalWidthMm));
  const heightPx = Math.round(mm(TAG_DIMS.totalHeightMm));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create eyewear tag canvas context');

  // Pure white sheet background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Fill exact connected tag shape in crisp white
  ctx.save();
  traceConnectedTagContour(ctx, mm, 0);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Optional subtle outer cut contour (vector cut line is also drawn on PDF directly)
  if (options?.showCutContour) {
    ctx.save();
    traceConnectedTagContour(ctx, mm, 0);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = Math.max(1, mm(0.14));
    ctx.stroke();
    ctx.restore();
  }

  // Connected luxury gold inner border tracing along front, bridge, and back as one continuous frame
  ctx.save();
  traceConnectedTagContour(ctx, mm, 0.55);
  ctx.strokeStyle = GOLD_BRIGHT;
  ctx.lineWidth = Math.max(1.5, mm(0.28));
  ctx.stroke();
  ctx.restore();

  // =========================================================================
  // 1) FRONT FACE (0..30 mm × 0..20 mm): Unique QR + SCAN + Brand/Model/Color/Price/SKU
  // =========================================================================
  drawCornerOrnaments(
    ctx,
    mm(1.05),
    mm(1.05),
    mm(TAG_DIMS.frontWidthMm - 2.1),
    mm(TAG_DIMS.frontHeightMm - 2.1),
    mm(1.8),
    GOLD_LIGHT,
    Math.max(1, mm(0.18))
  );

  // Crisp QR code with full 4-module quiet zone (14.4 × 14.4 mm)
  const qrSizeMm = 14.4;
  const qrXMm = 1.2;
  const qrYMm = 1.45;
  const qrCanvas = createCrispQrCanvas(tag.qrPayload, Math.round(mm(qrSizeMm)));
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, mm(qrXMm), mm(qrYMm), mm(qrSizeMm), mm(qrSizeMm));
  ctx.restore();

  // "SCAN" label centered directly below the QR code
  ctx.save();
  ctx.fillStyle = INK_DARK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(mm(2.05))}px ${FONT_STACK}`;
  ctx.fillText('SCAN', mm(qrXMm + qrSizeMm / 2), mm(17.45));
  ctx.restore();

  // Fine vertical gold separator outside the QR quiet zone
  ctx.save();
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = Math.max(1, mm(0.2));
  ctx.beginPath();
  ctx.moveTo(mm(16.0), mm(2.2));
  ctx.lineTo(mm(16.0), mm(17.8));
  ctx.stroke();
  ctx.restore();

  // Right product details column (x: 16.6..28.8 mm, width 12.2 mm)
  const colCenterX = mm(22.7);
  const colMaxW = mm(12.0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Brand (gold, uppercase)
  const brandLabel = (tag.brand || 'MIDO').toUpperCase();
  ctx.fillStyle = GOLD_PRIMARY;
  ctx.direction = 'ltr';
  fitTextFont(ctx, brandLabel, colMaxW, mm(2.0), mm(1.3), 800, FONT_STACK);
  ctx.fillText(brandLabel, colCenterX, mm(2.9), colMaxW);

  // Model name (dark navy, up to 2 lines with generous breathing room above Color)
  const isModelArabic = /[\u0600-\u06FF]/.test(tag.modelName);
  ctx.direction = isModelArabic ? 'rtl' : 'ltr';
  ctx.fillStyle = INK_DARK;
  fitTextFont(ctx, tag.modelName, colMaxW, mm(2.0), mm(1.25), 800, FONT_STACK);
  const modelLines = wrapTwoLines(ctx, tag.modelName, colMaxW);
  if (modelLines.length >= 2) {
    fitTextFont(ctx, modelLines[0], colMaxW, mm(1.55), mm(1.12), 800, FONT_STACK);
    ctx.fillText(modelLines[0], colCenterX, mm(5.15), colMaxW);
    fitTextFont(ctx, modelLines[1], colMaxW, mm(1.55), mm(1.12), 800, FONT_STACK);
    ctx.fillText(modelLines[1], colCenterX, mm(7.05), colMaxW);
  } else if (modelLines.length === 1) {
    ctx.fillText(modelLines[0], colCenterX, mm(6.1), colMaxW);
  }

  // Color name
  const isColorArabic = /[\u0600-\u06FF]/.test(tag.colorName);
  ctx.direction = isColorArabic ? 'rtl' : 'ltr';
  ctx.fillStyle = INK_MID;
  fitTextFont(ctx, tag.colorName, colMaxW, mm(1.65), mm(1.1), 700, FONT_STACK);
  ctx.fillText(tag.colorName, colCenterX, mm(9.85), colMaxW);

  // Elegant gold hairline above & below Selling Price
  ctx.direction = 'ltr';
  ctx.save();
  ctx.fillStyle = '#FBF6EA';
  ctx.fillRect(mm(16.7), mm(11.8), mm(12.0), mm(3.6));
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = Math.max(1, mm(0.18));
  ctx.beginPath();
  ctx.moveTo(mm(16.7), mm(11.8));
  ctx.lineTo(mm(28.7), mm(11.8));
  ctx.moveTo(mm(16.7), mm(15.4));
  ctx.lineTo(mm(28.7), mm(15.4));
  ctx.stroke();
  ctx.restore();

  // Selling Price (bold high contrast)
  ctx.fillStyle = INK_DARK;
  fitTextFont(ctx, tag.priceFormatted, mm(11.2), mm(2.25), mm(1.3), 900, FONT_STACK);
  ctx.fillText(tag.priceFormatted, colCenterX, mm(13.65), mm(11.2));

  // Product SKU (monospace, crisp bottom line)
  ctx.fillStyle = INK_MUTED;
  fitTextFont(ctx, tag.sku, colMaxW, mm(1.6), mm(1.05), 700, MONO_FONT);
  ctx.fillText(tag.sku, colCenterX, mm(17.35), colMaxW);

  // =========================================================================
  // 2) CONNECTING BRIDGE (30..55 mm × 6.5..13.5 mm) — Fold Line centered at 42.5 mm
  // =========================================================================
  if (options?.showFoldLine !== false) {
    ctx.save();
    ctx.strokeStyle = GOLD_PRIMARY;
    ctx.lineWidth = Math.max(1.2, mm(0.22));
    ctx.setLineDash([mm(0.85), mm(0.65)]);
    ctx.beginPath();
    ctx.moveTo(mm(TAG_DIMS.foldXMm), mm(TAG_DIMS.bridgeYStartMm + 0.3));
    ctx.lineTo(mm(TAG_DIMS.foldXMm), mm(TAG_DIMS.bridgeYEndMm - 0.3));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // =========================================================================
  // 3) BACK FACE (55..85 mm × 0..20 mm): Uniform FIXED luxury brand design
  // =========================================================================
  const backX = TAG_DIMS.backXStartMm;
  const backCenterX = mm(backX + TAG_DIMS.backWidthMm / 2);

  // Inner double gold border strictly on the back face
  ctx.save();
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = Math.max(1, mm(0.18));
  ctx.strokeRect(
    mm(backX + 1.35),
    mm(1.35),
    mm(TAG_DIMS.backWidthMm - 2.7),
    mm(TAG_DIMS.backHeightMm - 2.7)
  );
  ctx.restore();

  drawCornerOrnaments(
    ctx,
    mm(backX + 1.85),
    mm(1.85),
    mm(TAG_DIMS.backWidthMm - 3.7),
    mm(TAG_DIMS.backHeightMm - 3.7),
    mm(1.8),
    GOLD_BRIGHT,
    Math.max(1, mm(0.22))
  );

  // Light-blue (لبني) eyeglasses icon centered in upper half
  drawLightBlueGlasses(ctx, backCenterX, mm(6.85), mm);

  // Gold "MIDO OPTICS" logo wordmark
  ctx.save();
  ctx.fillStyle = GOLD_PRIMARY;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(mm(2.75))}px ${DISPLAY_FONT}`;
  ctx.fillText('MIDO OPTICS', backCenterX, mm(12.65), mm(24.5));
  ctx.restore();

  // Subtle decorative gold rule flanking center
  ctx.save();
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = Math.max(1, mm(0.16));
  ctx.beginPath();
  ctx.moveTo(mm(backX + 6.5), mm(14.35));
  ctx.lineTo(mm(backX + 23.5), mm(14.35));
  ctx.stroke();
  ctx.restore();

  // "SEE THE DIFFERENCE" tagline below the logo
  ctx.save();
  ctx.fillStyle = '#8B6B22';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(mm(1.22))}px ${FONT_STACK}`;
  ctx.fillText('S E E   T H E   D I F F E R E N C E', backCenterX, mm(15.95), mm(24.5));
  ctx.restore();

  return canvas;
}

export function renderEyewearTagSpreadDataUrl(
  tag: EyewearTagRecord,
  options?: RenderEyewearTagOptions
): string {
  if (typeof document === 'undefined') return '';
  const canvas = renderEyewearTagSpreadCanvas(tag, options);
  const fmt = options?.format === 'jpeg' ? 'image/jpeg' : 'image/png';
  return fmt === 'image/jpeg'
    ? canvas.toDataURL('image/jpeg', options?.quality ?? 0.96)
    : canvas.toDataURL('image/png');
}

/** Draws vector cut contour, subtle corner crop ticks, and center bridge fold line directly in jsPDF mm coordinates. */
function drawPdfTagCutAndFoldMarks(
  pdf: jsPDF,
  x: number,
  y: number,
  options: { showCutMarks: boolean; showFoldLine: boolean }
): void {
  const fW = TAG_DIMS.frontWidthMm;
  const fH = TAG_DIMS.frontHeightMm;
  const bStartX = x + TAG_DIMS.bridgeXStartMm;
  const bEndX = x + TAG_DIMS.bridgeXEndMm;
  const bTopY = y + TAG_DIMS.bridgeYStartMm;
  const bBotY = y + TAG_DIMS.bridgeYEndMm;
  const totalW = TAG_DIMS.totalWidthMm;

  if (options.showCutMarks) {
    // Hairline light-gray die-cut contour matching exact 30×20 + 25×7 + 30×20 piece
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.12);
    pdf.setLineDashPattern([], 0);
    pdf.lines(
      [
        [fW, 0],
        [0, TAG_DIMS.bridgeYStartMm],
        [TAG_DIMS.bridgeWidthMm, 0],
        [0, -TAG_DIMS.bridgeYStartMm],
        [TAG_DIMS.backWidthMm, 0],
        [0, fH],
        [-TAG_DIMS.backWidthMm, 0],
        [0, -TAG_DIMS.bridgeYStartMm],
        [-TAG_DIMS.bridgeWidthMm, 0],
        [0, TAG_DIMS.bridgeYStartMm],
        [-fW, 0],
        [0, -fH],
      ],
      x,
      y,
      [1, 1],
      'S',
      true
    );

    // Subtle external crop ticks at the 4 outer corners
    const tick = 1.8;
    const gap = 0.8;
    pdf.setDrawColor(100, 116, 139);
    pdf.setLineWidth(0.14);
    // top-left
    pdf.line(x - gap - tick, y, x - gap, y);
    pdf.line(x, y - gap - tick, x, y - gap);
    // top-right
    pdf.line(x + totalW + gap, y, x + totalW + gap + tick, y);
    pdf.line(x + totalW, y - gap - tick, x + totalW, y - gap);
    // bottom-left
    pdf.line(x - gap - tick, y + fH, x - gap, y + fH);
    pdf.line(x, y + fH + gap, x, y + fH + gap + tick);
    // bottom-right
    pdf.line(x + totalW + gap, y + fH, x + totalW + gap + tick, y + fH);
    pdf.line(x + totalW, y + fH + gap, x + totalW, y + fH + gap + tick);
  }

  if (options.showFoldLine) {
    const foldX = x + TAG_DIMS.foldXMm;
    pdf.setDrawColor(176, 135, 45);
    pdf.setLineWidth(0.18);
    pdf.setLineDashPattern([0.9, 0.7], 0);
    pdf.line(foldX, bTopY - 0.8, foldX, bBotY + 0.8);
    pdf.setLineDashPattern([], 0);

    // Tiny subtle fold-axis guide ticks outside the bridge
    pdf.setDrawColor(176, 135, 45);
    pdf.setLineWidth(0.16);
    pdf.line(foldX, y + 1.5, foldX, bTopY - 1.5);
    pdf.line(foldX, bBotY + 1.5, foldX, y + fH - 1.5);

    // Avoid unused vars lint by ensuring bStartX / bEndX are intentionally referenced via tiny bridge tick
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.08);
    pdf.line(bStartX, bTopY - 0.6, bStartX, bTopY - 0.15);
    pdf.line(bEndX, bTopY - 0.6, bEndX, bTopY - 0.15);
  }
}

/**
 * Generates an exact 100% Actual Size A4 portrait PDF with 2 individual eyewear tags per row.
 * Safe in headless Node tests as well as browsers (when `document` is absent, vector outlines
 * and exact page/placement structure are still written cleanly).
 */
export function buildEyewearTagsA4Pdf(
  tags: EyewearTagRecord[],
  options?: {
    showCutMarks?: boolean;
    showFoldLine?: boolean;
    pxPerMm?: number;
    preRenderedDataUrls?: Record<string, string>;
  }
): BuiltEyewearTagsPdf {
  const showCutMarks = options?.showCutMarks ?? true;
  const showFoldLine = options?.showFoldLine ?? true;
  const layout = computeA4EyewearTagLayout(tags.length);

  const pdf = new jsPDF({
    compress: true,
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pages = groupPlacementsByPage(tags, layout);
  const canUseCanvas = typeof document !== 'undefined';

  pages.forEach((pageEntries, pageIdx) => {
    if (pageIdx > 0) {
      pdf.addPage('a4', 'portrait');
    }

    // Minimal sheet header strictly outside the tag cut area
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(120, 86, 16);
    pdf.text('MIDO OPTICS  |  Eyewear Tags', A4_TAG_SHEET.marginXMm, 11);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Front 30×20mm · Bridge 25×7mm · Back 30×20mm  |  Print A4 at 100% Actual Size`,
      A4_TAG_SHEET.pageWidthMm - A4_TAG_SHEET.marginXMm,
      11,
      { align: 'right' }
    );

    // Subtle footer with page counter
    pdf.setFontSize(6.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(
      `Page ${pageIdx + 1} of ${layout.pageCount}  ·  ${pageEntries.length} tag(s) on this sheet`,
      A4_TAG_SHEET.pageWidthMm / 2,
      A4_TAG_SHEET.pageHeightMm - 8,
      { align: 'center' }
    );

    for (const { item, placement } of pageEntries) {
      const provided = options?.preRenderedDataUrls?.[item.variantId];
      const dataUrl =
        provided ||
        (canUseCanvas
          ? renderEyewearTagSpreadDataUrl(item, {
              pxPerMm: options?.pxPerMm ?? 24,
              showFoldLine: false, // vector fold line drawn crisply below
              showCutContour: false, // vector cut line drawn crisply below
              format: 'png',
            })
          : '');

      if (dataUrl) {
        pdf.addImage(
          dataUrl,
          dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG',
          placement.xMm,
          placement.yMm,
          placement.widthMm,
          placement.heightMm,
          undefined,
          'FAST'
        );
      }

      drawPdfTagCutAndFoldMarks(pdf, placement.xMm, placement.yMm, {
        showCutMarks,
        showFoldLine,
      });
    }
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    pdf,
    filename: `mido-optics-eyewear-tags-a4-${tags.length}pcs-${dateStamp}.pdf`,
    pageCount: layout.pageCount,
    tagCount: tags.length,
    layout,
  };
}

export function downloadEyewearTagsA4Pdf(
  tags: EyewearTagRecord[],
  options?: { showCutMarks?: boolean; showFoldLine?: boolean }
): { filename: string; pageCount: number; tagCount: number } {
  const built = buildEyewearTagsA4Pdf(tags, options);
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
          tagCount: built.tagCount,
        };
      }
    } catch {
      // Fallback to jsPDF save
    }
  }
  built.pdf.save(built.filename);
  return {
    filename: built.filename,
    pageCount: built.pageCount,
    tagCount: built.tagCount,
  };
}

export function openEyewearTagsPdfPreview(
  tags: EyewearTagRecord[],
  options?: { showCutMarks?: boolean; showFoldLine?: boolean }
): boolean {
  const built = buildEyewearTagsA4Pdf(tags, options);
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
