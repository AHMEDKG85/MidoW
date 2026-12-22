import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  A4EyewearTagLayout,
  computeA4EyewearTagLayout,
  DEFAULT_TAG_CONFIG,
  deriveTagDimensions,
  EyewearTagConfig,
  EyewearTagDimensions,
  EyewearTagRecord,
  EyewearTagThemeSpec,
  getEyewearTagTheme,
  getMaxDrawableQrSizeMm,
  groupPlacementsByPage,
  normalizeEyewearTagConfig,
  sanitizeTagFilenameToken,
} from './eyewearTag';

const FONT_STACK = '"Cairo", "Segoe UI", Tahoma, Arial, sans-serif';
const DISPLAY_FONT = 'Georgia, "Times New Roman", serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

export interface RenderEyewearTagOptions {
  pxPerMm?: number;
  showFoldLine?: boolean;
  showCutContour?: boolean;
  format?: 'png' | 'jpeg';
  quality?: number;
  config?: Partial<EyewearTagConfig>;
}

export interface EyewearTagsPdfOptions {
  showCutMarks?: boolean;
  showFoldLine?: boolean;
  pxPerMm?: number;
  preRenderedDataUrls?: Record<string, string>;
  filenamePrefix?: string;
  headerTitle?: string;
  config?: Partial<EyewearTagConfig>;
}

export interface BuiltEyewearTagsPdf {
  pdf: jsPDF;
  filename: string;
  pageCount: number;
  tagCount: number;
  layout: A4EyewearTagLayout;
  config: EyewearTagConfig;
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
    size -= 0.8;
  }
  const finalSize = Math.max(minPx, size);
  ctx.font = `${weight} ${finalSize}px ${family}`;
  return finalSize;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Generates a crisp pure-black-on-white QR code canvas. */
export function createCrispQrCanvas(payload: string, targetSizePx: number): HTMLCanvasElement {
  const clean = String(payload || '').trim();
  if (!clean) throw new Error('QR payload is required');
  const ecl: 'M' | 'L' = clean.length <= 16 ? 'M' : 'L';
  const qr = QRCode.create(clean, { errorCorrectionLevel: ecl });
  // Inside a white-padded tag slot, a 2-module internal quiet zone maximizes module size & readability.
  const quietZone = 2;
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

/** Generates a crisp data URL for SVG/HTML live preview components. */
export function renderQrPayloadDataUrl(payload: string, sizePx = 360): string {
  if (typeof document === 'undefined') return '';
  try {
    return createCrispQrCanvas(payload, sizePx).toDataURL('image/png');
  } catch {
    return '';
  }
}

/** Draws the light-blue eyeglasses icon scaled proportionally to the face width. */
function drawLightBlueGlasses(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  scaleMm: number,
  theme: EyewearTagThemeSpec,
  mm: (val: number) => number
): void {
  ctx.save();
  ctx.translate(centerX, centerY);
  const s = scaleMm / 20; // calibrated for 20 mm width
  ctx.fillStyle = theme.glassesFill;
  ctx.lineWidth = Math.max(1.8, mm(0.52 * s));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const lensW = mm(5.3 * s);
  const lensH = mm(3.65 * s);
  const gap = mm(1.8 * s);
  const rx = mm(1.45 * s);

  const drawRoundedLens = (x: number, y: number) => {
    ctx.beginPath();
    ctx.moveTo(x + rx, y);
    ctx.lineTo(x + lensW - rx, y);
    ctx.quadraticCurveTo(x + lensW, y, x + lensW, y + rx);
    ctx.lineTo(x + lensW, y + lensH - rx * 1.05);
    ctx.quadraticCurveTo(x + lensW, y + lensH, x + lensW - rx * 1.2, y + lensH);
    ctx.lineTo(x + rx * 1.2, y + lensH);
    ctx.quadraticCurveTo(x, y + lensH, x, y + lensH - rx * 1.05);
    ctx.lineTo(x, y + rx);
    ctx.quadraticCurveTo(x, y, x + rx, y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = theme.glassesStroke;
    ctx.stroke();
  };

  const leftX = -gap / 2 - lensW;
  const rightX = gap / 2;
  const topY = -lensH / 2;
  drawRoundedLens(leftX, topY);
  drawRoundedLens(rightX, topY);

  // Nose bridge arch
  ctx.beginPath();
  ctx.strokeStyle = theme.glassesBridge;
  ctx.lineWidth = Math.max(1.6, mm(0.46 * s));
  ctx.moveTo(leftX + lensW - mm(0.1 * s), topY + mm(1.05 * s));
  ctx.quadraticCurveTo(0, topY + mm(0.05 * s), rightX + mm(0.1 * s), topY + mm(1.05 * s));
  ctx.stroke();

  // Short temple tips
  ctx.beginPath();
  ctx.moveTo(leftX, topY + mm(0.85 * s));
  ctx.lineTo(leftX - mm(1.35 * s), topY + mm(0.45 * s));
  ctx.moveTo(rightX + lensW, topY + mm(0.85 * s));
  ctx.lineTo(rightX + lensW + mm(1.35 * s), topY + mm(0.45 * s));
  ctx.stroke();

  // Subtle lens sheen diagonal highlight
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth = Math.max(1.1, mm(0.24 * s));
  ctx.moveTo(leftX + mm(1.0 * s), topY + mm(2.2 * s));
  ctx.lineTo(leftX + mm(1.9 * s), topY + mm(0.95 * s));
  ctx.moveTo(rightX + mm(1.0 * s), topY + mm(2.2 * s));
  ctx.lineTo(rightX + mm(1.9 * s), topY + mm(0.95 * s));
  ctx.stroke();

  ctx.restore();
}

/** Traces the exact connected vertical tag contour for any custom EyewearTagDimensions. */
function traceConnectedTagContour(
  ctx: CanvasRenderingContext2D,
  dims: EyewearTagDimensions,
  mm: (val: number) => number,
  insetMm = 0
): void {
  const i = insetMm;
  const fW = dims.frontWidthMm;
  const bStartX = dims.bridgeXStartMm;
  const bEndX = dims.bridgeXEndMm;
  const bStartY = dims.bridgeYStartMm;
  const bEndY = dims.bridgeYEndMm;
  const totalH = dims.totalHeightMm;

  ctx.beginPath();
  ctx.moveTo(mm(i), mm(i));
  ctx.lineTo(mm(fW - i), mm(i));
  ctx.lineTo(mm(fW - i), mm(bStartY - i));
  ctx.lineTo(mm(bEndX - i), mm(bStartY - i));
  ctx.lineTo(mm(bEndX - i), mm(bEndY + i));
  ctx.lineTo(mm(fW - i), mm(bEndY + i));
  ctx.lineTo(mm(fW - i), mm(totalH - i));
  ctx.lineTo(mm(i), mm(totalH - i));
  ctx.lineTo(mm(i), mm(bEndY + i));
  ctx.lineTo(mm(bStartX + i), mm(bEndY + i));
  ctx.lineTo(mm(bStartX + i), mm(bStartY - i));
  ctx.lineTo(mm(i), mm(bStartY - i));
  ctx.closePath();
}

/** Draws crisp corner L-brackets around a rectangle (used for back frame & QR frame ticks). */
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
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
  ctx.restore();
}

/** Draws small decorative corner dots on classic gold / sky pearl frames (matching attached Gold PDF). */
function drawCornerDots(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  for (const [cx, cy] of [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Draws the uniform fixed MIDO OPTICS Back Face inside the local box (0..fW × 0..fH). */
function drawBackFace(
  ctx: CanvasRenderingContext2D,
  dims: EyewearTagDimensions,
  theme: EyewearTagThemeSpec,
  mm: (val: number) => number
): void {
  const fW = dims.frontWidthMm;
  const fH = dims.frontHeightMm;
  const minDim = Math.min(fW, fH);
  const s = minDim / 20;

  // Back panel background fill
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.35), mm(0.35), mm(fW - 0.7), mm(fH - 0.7), mm(0.6));
  ctx.fillStyle = theme.backBg;
  ctx.fill();
  ctx.restore();

  // Outer border strictly around back panel
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.55), mm(0.55), mm(fW - 1.1), mm(fH - 1.1), mm(0.5));
  ctx.strokeStyle = theme.backBorderOuter;
  ctx.lineWidth = Math.max(1.4, mm(0.28));
  ctx.stroke();
  ctx.restore();

  // Inner hairline border
  ctx.save();
  drawRoundedRectPath(ctx, mm(1.15), mm(1.15), mm(fW - 2.3), mm(fH - 2.3), mm(0.35));
  ctx.strokeStyle = theme.backBorderInner;
  ctx.lineWidth = Math.max(1, mm(0.16));
  ctx.stroke();
  ctx.restore();

  if (theme.backCornerStyle === 'dots') {
    drawCornerDots(ctx, mm(1.15), mm(1.15), mm(fW - 2.3), mm(fH - 2.3), Math.max(1.6, mm(0.3)), theme.backCornerAccent);
  } else {
    drawCornerOrnaments(
      ctx,
      mm(1.6),
      mm(1.6),
      mm(fW - 3.2),
      mm(fH - 3.2),
      mm(1.55 * s),
      theme.backCornerAccent,
      Math.max(1, mm(0.22))
    );
  }

  const centerX = mm(fW / 2);

  // Light-blue glasses icon proportionally centered in upper area
  drawLightBlueGlasses(ctx, centerX, mm(fH * 0.275), minDim, theme, mm);

  // Stacked gold "MIDO / OPTICS" wordmark
  ctx.save();
  ctx.fillStyle = theme.wordmarkColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  const maxWordW = mm(fW - 4.0);
  fitTextFont(ctx, 'MIDO', maxWordW, mm(3.55 * s), mm(2.0), 700, DISPLAY_FONT);
  ctx.fillText('MIDO', centerX, mm(fH * 0.495), maxWordW);
  fitTextFont(ctx, 'OPTICS', maxWordW, mm(2.85 * s), mm(1.6), 700, DISPLAY_FONT);
  ctx.fillText('OPTICS', centerX, mm(fH * 0.615), maxWordW);
  ctx.restore();

  // Subtle decorative divider line
  ctx.save();
  ctx.strokeStyle = theme.backDividerColor;
  ctx.lineWidth = Math.max(1, mm(0.16));
  ctx.beginPath();
  ctx.moveTo(mm(fW * 0.21), mm(fH * 0.70));
  ctx.lineTo(mm(fW * 0.79), mm(fH * 0.70));
  ctx.stroke();
  ctx.restore();

  // Tagline below divider
  ctx.save();
  ctx.fillStyle = theme.taglineColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  fitTextFont(ctx, 'SEE THE DIFFERENCE', maxWordW, mm(1.22 * s), mm(0.9), 700, FONT_STACK);
  ctx.fillText('SEE THE DIFFERENCE', centerX, mm(fH * 0.775), maxWordW);
  ctx.restore();
}

/** Draws the variable live-inventory Front Face inside the local box (0..fW × 0..fH). */
function drawFrontFace(
  ctx: CanvasRenderingContext2D,
  tag: EyewearTagRecord,
  dims: EyewearTagDimensions,
  config: EyewearTagConfig,
  theme: EyewearTagThemeSpec,
  mm: (val: number) => number
): void {
  const fW = dims.frontWidthMm;
  const fH = dims.frontHeightMm;
  const hasModel = config.showModelName && Boolean(tag.modelName.trim());
  const maxDrawableQr = getMaxDrawableQrSizeMm(dims, hasModel);
  const qrSizeMm = Math.min(dims.qrSizeMm, maxDrawableQr);
  const isOversizedQr = qrSizeMm > fH - 13;
  const s = Math.min(fW, fH) / 20;

  // White crisp front face fill
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.35), mm(0.35), mm(fW - 0.7), mm(fH - 0.7), mm(0.55));
  ctx.fillStyle = theme.frontBg;
  ctx.fill();
  ctx.restore();

  // Subtle outer gold/theme front border
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.55), mm(0.55), mm(fW - 1.1), mm(fH - 1.1), mm(0.45));
  ctx.strokeStyle = theme.frontBorderOuter;
  ctx.lineWidth = Math.max(1.2, mm(0.22));
  ctx.stroke();
  ctx.restore();

  // QR placement near top (closest to bridge when folded!)
  const qrXMm = (fW - qrSizeMm) / 2;
  const qrYMm = Math.max(isOversizedQr ? 0.95 : 1.2, Math.min(2.0, (fH - qrSizeMm) * 0.095));
  const qrCanvas = createCrispQrCanvas(tag.qrPayload, Math.round(mm(qrSizeMm)));
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, mm(qrXMm), mm(qrYMm), mm(qrSizeMm), mm(qrSizeMm));
  ctx.restore();

  // Re-stroke outer front border crisply on top so large QR white padding never erases it
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.55), mm(0.55), mm(fW - 1.1), mm(fH - 1.1), mm(0.45));
  ctx.strokeStyle = theme.frontBorderOuter;
  ctx.lineWidth = Math.max(1.2, mm(0.22));
  ctx.stroke();
  ctx.restore();

  // Delicate luxury corner brackets around the QR box (clamped inside outer frame)
  const bracketPad = qrXMm < 1.1 ? Math.max(0.12, Math.min(0.28, qrXMm - 0.72)) : 0.35;
  drawCornerOrnaments(
    ctx,
    mm(qrXMm - bracketPad),
    mm(qrYMm - bracketPad),
    mm(qrSizeMm + bracketPad * 2),
    mm(qrSizeMm + bracketPad * 2),
    mm(1.25 * s),
    theme.qrCornerColor,
    Math.max(1, mm(0.18))
  );

  // Remaining vertical budget below QR for Brand + (optional Model) + Color + Price + Barcode/SKU
  const infoStartY = qrYMm + qrSizeMm + (isOversizedQr ? 0.65 : 0.85);
  const infoEndY = fH - (isOversizedQr ? 0.9 : 1.15);
  const infoSpan = Math.max(6.5, infoEndY - infoStartY);
  const centerX = mm(fW / 2);
  const textMaxW = mm(fW - 3.0);

  // Subtle divider line separating QR from details
  ctx.save();
  ctx.strokeStyle = theme.frontBorderInner;
  ctx.lineWidth = Math.max(1, mm(0.15));
  ctx.beginPath();
  ctx.moveTo(mm(2.1), mm(infoStartY - 0.35));
  ctx.lineTo(mm(fW - 2.1), mm(infoStartY - 0.35));
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const codeText = (tag.qrPayload || tag.sku).trim();
  const showSubSku = Boolean(tag.sku) && tag.sku.toUpperCase() !== codeText.toUpperCase();

  // Relative vertical slots inside infoSpan
  const brandY = infoStartY + infoSpan * (hasModel ? 0.11 : 0.11);
  const modelY = infoStartY + infoSpan * 0.28;
  const colorY = infoStartY + infoSpan * (hasModel ? 0.44 : 0.32);
  const priceY = infoStartY + infoSpan * (hasModel ? 0.65 : 0.58);
  const codeY = infoStartY + infoSpan * (showSubSku ? 0.83 : 0.86);
  const subSkuY = infoStartY + infoSpan * 0.97;

  // Brand (uppercase bold)
  const brandLabel = (tag.brand || 'MIDO').toUpperCase();
  ctx.direction = 'ltr';
  ctx.fillStyle = theme.brandColor;
  fitTextFont(
    ctx,
    brandLabel,
    textMaxW,
    mm(Math.min(isOversizedQr ? 2.0 : 2.4, 2.05 * s)),
    mm(1.1),
    800,
    FONT_STACK
  );
  ctx.fillText(brandLabel, centerX, mm(brandY), textMaxW);

  // Optional model name (OFF by default per user preference)
  if (hasModel) {
    const isModelArabic = /[\u0600-\u06FF]/.test(tag.modelName);
    ctx.direction = isModelArabic ? 'rtl' : 'ltr';
    ctx.fillStyle = theme.modelColor;
    fitTextFont(ctx, tag.modelName, textMaxW, mm(Math.min(1.85, 1.55 * s)), mm(1.0), 700, FONT_STACK);
    ctx.fillText(tag.modelName, centerX, mm(modelY), textMaxW);
  }

  // Color name (Arabic RTL-aware)
  const isColorArabic = /[\u0600-\u06FF]/.test(tag.colorName);
  ctx.direction = isColorArabic ? 'rtl' : 'ltr';
  ctx.fillStyle = theme.colorTextColor;
  fitTextFont(
    ctx,
    tag.colorName,
    textMaxW,
    mm(Math.min(isOversizedQr ? 1.75 : 2.1, 1.75 * s)),
    mm(1.0),
    700,
    FONT_STACK
  );
  ctx.fillText(tag.colorName, centerX, mm(colorY), textMaxW);

  // Price badge: solid rounded pill (Modern Navy / Minimal Black / Sky Pearl) OR gold-lined band (Classic Gold / Ivory)
  const priceBoxH = Math.max(2.3, Math.min(isOversizedQr ? 3.2 : 4.0, infoSpan * 0.24));
  const priceBoxW = fW - 3.2;
  ctx.direction = 'ltr';
  ctx.save();
  if (theme.priceStyle === 'pill') {
    drawRoundedRectPath(
      ctx,
      mm((fW - priceBoxW) / 2),
      mm(priceY - priceBoxH / 2),
      mm(priceBoxW),
      mm(priceBoxH),
      mm(0.85)
    );
    ctx.fillStyle = theme.priceBg;
    ctx.fill();
    if (theme.priceBorder && theme.priceBorder !== theme.priceBg) {
      ctx.strokeStyle = theme.priceBorder;
      ctx.lineWidth = Math.max(1, mm(0.14));
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = theme.priceBg;
    ctx.fillRect(
      mm((fW - priceBoxW) / 2),
      mm(priceY - priceBoxH / 2),
      mm(priceBoxW),
      mm(priceBoxH)
    );
    ctx.strokeStyle = theme.priceBorder;
    ctx.lineWidth = Math.max(1, mm(0.16));
    ctx.beginPath();
    ctx.moveTo(mm((fW - priceBoxW) / 2), mm(priceY - priceBoxH / 2));
    ctx.lineTo(mm((fW + priceBoxW) / 2), mm(priceY - priceBoxH / 2));
    ctx.moveTo(mm((fW - priceBoxW) / 2), mm(priceY + priceBoxH / 2));
    ctx.lineTo(mm((fW + priceBoxW) / 2), mm(priceY + priceBoxH / 2));
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = theme.priceTextColor;
  fitTextFont(
    ctx,
    tag.priceFormatted,
    mm(priceBoxW - 1.2),
    mm(Math.min(2.65, priceBoxH * 0.72)),
    mm(1.2),
    900,
    FONT_STACK
  );
  ctx.fillText(tag.priceFormatted, centerX, mm(priceY + 0.05), mm(priceBoxW - 1.2));

  // Barcode / QR payload line
  ctx.fillStyle = theme.codeColor;
  fitTextFont(ctx, codeText, textMaxW, mm(Math.min(1.8, 1.55 * s)), mm(0.95), 700, MONO_FONT);
  ctx.fillText(codeText, centerX, mm(codeY), textMaxW);

  // Subtle SKU line beneath barcode when distinct (like TR320 beneath MO00000002 in attached PDFs)
  if (showSubSku) {
    ctx.fillStyle = '#94A3B8';
    fitTextFont(ctx, tag.sku, textMaxW, mm(Math.min(1.25, 1.08 * s)), mm(0.8), 600, MONO_FONT);
    ctx.fillText(tag.sku, centerX, mm(subSkuY), textMaxW);
  }
}

/**
 * Renders the full connected vertical eyewear tag spread at high DPI (default 24 px/mm ≈ 610 DPI).
 * Supports all 5 themes, arbitrary custom dimensions, and both fold orientations.
 */
export function renderEyewearTagSpreadCanvas(
  tag: EyewearTagRecord,
  options?: RenderEyewearTagOptions
): HTMLCanvasElement {
  const config = normalizeEyewearTagConfig(options?.config ?? DEFAULT_TAG_CONFIG);
  const theme = getEyewearTagTheme(config.themeId);
  const dims = deriveTagDimensions(config);
  const pxPerMm = Math.max(12, options?.pxPerMm ?? 24);
  const mm = (val: number) => val * pxPerMm;
  const widthPx = Math.round(mm(dims.totalWidthMm));
  const heightPx = Math.round(mm(dims.totalHeightMm));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create eyewear tag canvas context');

  // Pure white sheet background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  // Connected tag white/bridge base
  ctx.save();
  traceConnectedTagContour(ctx, dims, mm, 0);
  ctx.fillStyle = theme.bridgeBg;
  ctx.fill();
  ctx.restore();

  if (options?.showCutContour) {
    ctx.save();
    traceConnectedTagContour(ctx, dims, mm, 0);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = Math.max(1, mm(0.14));
    ctx.stroke();
    ctx.restore();
  }

  // Continuous bridge inner border tracing connecting both faces
  ctx.save();
  ctx.strokeStyle = theme.bridgeBorder;
  ctx.lineWidth = Math.max(1.2, mm(0.22));
  ctx.beginPath();
  ctx.moveTo(mm(dims.bridgeXStartMm + 0.55), mm(dims.bridgeYStartMm - 0.5));
  ctx.lineTo(mm(dims.bridgeXStartMm + 0.55), mm(dims.bridgeYEndMm + 0.5));
  ctx.moveTo(mm(dims.bridgeXEndMm - 0.55), mm(dims.bridgeYStartMm - 0.5));
  ctx.lineTo(mm(dims.bridgeXEndMm - 0.55), mm(dims.bridgeYEndMm + 0.5));
  ctx.stroke();
  ctx.restore();

  // Top face (rotated 180° around its center so folding along the bridge makes BOTH faces upright!)
  ctx.save();
  ctx.translate(mm(dims.frontWidthMm / 2), mm(dims.frontHeightMm / 2));
  ctx.rotate(Math.PI);
  ctx.translate(-mm(dims.frontWidthMm / 2), -mm(dims.frontHeightMm / 2));
  if (config.orientation === 'front_bottom_upright') {
    drawBackFace(ctx, dims, theme, mm);
  } else {
    drawFrontFace(ctx, tag, dims, config, theme, mm);
  }
  ctx.restore();

  // Bottom face (upright!)
  ctx.save();
  ctx.translate(0, mm(dims.backYStartMm));
  if (config.orientation === 'front_bottom_upright') {
    drawFrontFace(ctx, tag, dims, config, theme, mm);
  } else {
    drawBackFace(ctx, dims, theme, mm);
  }
  ctx.restore();

  // Bridge fold line
  if (options?.showFoldLine ?? config.showFoldLine) {
    ctx.save();
    ctx.strokeStyle = theme.foldLineColor;
    ctx.lineWidth = Math.max(1.2, mm(0.22));
    ctx.setLineDash([mm(0.85), mm(0.65)]);
    ctx.beginPath();
    ctx.moveTo(mm(dims.bridgeXStartMm + 0.25), mm(dims.foldYMm));
    ctx.lineTo(mm(dims.bridgeXEndMm - 0.25), mm(dims.foldYMm));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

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

/** Draws vector cut contour, crop ticks, fold line, and optional FOLD label directly in jsPDF mm coordinates. */
function drawPdfTagCutAndFoldMarks(
  pdf: jsPDF,
  x: number,
  y: number,
  dims: EyewearTagDimensions,
  theme: EyewearTagThemeSpec,
  options: { showCutMarks: boolean; showFoldLine: boolean; showFoldLabel: boolean }
): void {
  const fW = dims.frontWidthMm;
  const fH = dims.frontHeightMm;
  const bH = dims.bridgeHeightMm;
  const stepX = dims.bridgeXStartMm;
  const totalH = dims.totalHeightMm;

  if (options.showCutMarks) {
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.11);
    pdf.setLineDashPattern([], 0);
    pdf.lines(
      [
        [fW, 0],
        [0, fH],
        [-stepX, 0],
        [0, bH],
        [stepX, 0],
        [0, fH],
        [-fW, 0],
        [0, -fH],
        [stepX, 0],
        [0, -bH],
        [-stepX, 0],
        [0, -fH],
      ],
      x,
      y,
      [1, 1],
      'S',
      true
    );

    // Subtle external crop ticks at the 4 outer corners
    const tick = 1.4;
    const gap = 0.65;
    pdf.setDrawColor(100, 116, 139);
    pdf.setLineWidth(0.12);
    pdf.line(x - gap - tick, y, x - gap, y);
    pdf.line(x, y - gap - tick, x, y - gap);
    pdf.line(x + fW + gap, y, x + fW + gap + tick, y);
    pdf.line(x + fW, y - gap - tick, x + fW, y - gap);
    pdf.line(x - gap - tick, y + totalH, x - gap, y + totalH);
    pdf.line(x, y + totalH + gap, x, y + totalH + gap + tick);
    pdf.line(x + fW + gap, y + totalH, x + fW + gap + tick, y + totalH);
    pdf.line(x + fW, y + totalH + gap, x + fW, y + totalH + gap + tick);
  }

  if (options.showFoldLine) {
    const foldY = y + dims.foldYMm;
    const bStartX = x + dims.bridgeXStartMm;
    const bEndX = x + dims.bridgeXEndMm;
    pdf.setDrawColor(theme.foldLineColor);
    pdf.setLineWidth(0.18);
    pdf.setLineDashPattern([0.85, 0.65], 0);
    pdf.line(bStartX - 0.5, foldY, bEndX + 0.5, foldY);
    pdf.setLineDashPattern([], 0);

    // Tiny subtle FOLD label just beside the bridge (matches both attached PDFs)
    if (options.showFoldLabel && stepX >= 3.2) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(3.8);
      pdf.setTextColor(148, 130, 86);
      pdf.text('FOLD', bStartX - 1.1, foldY - 0.6, { align: 'right' });
    }
  }
}

/** Draws a precise 50 mm scale check calibration bar centered at the bottom of the A4 page. */
function drawPdfScaleCheckRuler(pdf: jsPDF, pageWidthMm: number, pageHeightMm: number): void {
  const barWidthMm = 50;
  const startX = (pageWidthMm - barWidthMm) / 2;
  const endX = startX + barWidthMm;
  const barY = pageHeightMm - 6.5;

  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.2);
  pdf.setLineDashPattern([], 0);
  pdf.line(startX, barY, endX, barY);
  pdf.line(startX, barY - 1.4, startX, barY + 1.4);
  pdf.line(endX, barY - 1.4, endX, barY + 1.4);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.2);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Scale check: 50 mm', pageWidthMm / 2, barY - 1.8, { align: 'center' });
}

/**
 * Generates an exact 100% Actual Size A4 portrait PDF respecting the chosen theme,
 * custom dimensions, fold orientation, optional FOLD label, and 50 mm scale check ruler.
 */
export function buildEyewearTagsA4Pdf(
  tags: EyewearTagRecord[],
  options?: EyewearTagsPdfOptions
): BuiltEyewearTagsPdf {
  const config = normalizeEyewearTagConfig({
    ...DEFAULT_TAG_CONFIG,
    ...(options?.config ?? {}),
    ...(typeof options?.showCutMarks === 'boolean' ? { showCutMarks: options.showCutMarks } : {}),
    ...(typeof options?.showFoldLine === 'boolean' ? { showFoldLine: options.showFoldLine } : {}),
  });
  const theme = getEyewearTagTheme(config.themeId);
  const layout = computeA4EyewearTagLayout(tags.length, config);
  const dims = layout.dims;

  const pdf = new jsPDF({
    compress: true,
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pages = groupPlacementsByPage(tags, layout);
  const canUseCanvas = typeof document !== 'undefined';
  const renderedCache = new Map<string, string>();
  const configSignature = [
    config.themeId,
    config.orientation,
    dims.frontWidthMm,
    dims.frontHeightMm,
    dims.bridgeWidthMm,
    dims.bridgeHeightMm,
    dims.qrSizeMm,
    config.showModelName ? 1 : 0,
  ].join('_');

  const headerTitle = options?.headerTitle
    ? `MIDO OPTICS  |  ${options.headerTitle} (${theme.nameEn})`
    : `MIDO OPTICS Eyewear Tags (${theme.nameEn})`;

  pages.forEach((pageEntries, pageIdx) => {
    if (pageIdx > 0) {
      pdf.addPage('a4', 'portrait');
    }

    // Crisp sheet header matching the attached PDFs
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.4);
    pdf.setTextColor(71, 85, 105);
    pdf.text(headerTitle, layout.marginXMm, 8.8);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.2);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      `Print at 100% Actual Size  |  ${dims.frontWidthMm}×${dims.frontHeightMm}mm · Bridge ${dims.bridgeWidthMm}×${dims.bridgeHeightMm}mm · QR ${dims.qrSizeMm}×${dims.qrSizeMm}mm · Page ${pageIdx + 1}/${layout.pageCount}`,
      layout.pageWidthMm - layout.marginXMm,
      8.8,
      { align: 'right' }
    );

    if (config.showScaleCheck) {
      drawPdfScaleCheckRuler(pdf, layout.pageWidthMm, layout.pageHeightMm);
    } else {
      pdf.setFontSize(6.2);
      pdf.setTextColor(148, 163, 184);
      pdf.text(
        `Page ${pageIdx + 1} of ${layout.pageCount}  ·  ${pageEntries.length} tag(s) on this sheet`,
        layout.pageWidthMm / 2,
        layout.pageHeightMm - 6.5,
        { align: 'center' }
      );
    }

    for (const { item, placement } of pageEntries) {
      const cacheKey = `${item.variantId}:${item.dataHash}:${configSignature}`;
      let dataUrl =
        options?.preRenderedDataUrls?.[item.variantId] || renderedCache.get(cacheKey) || '';

      if (!dataUrl && canUseCanvas) {
        dataUrl = renderEyewearTagSpreadDataUrl(item, {
          pxPerMm: options?.pxPerMm ?? 24,
          showFoldLine: false, // vector fold line drawn crisply below
          showCutContour: false, // vector cut contour drawn crisply below
          format: 'png',
          config,
        });
        renderedCache.set(cacheKey, dataUrl);
      }

      if (dataUrl) {
        pdf.addImage(
          dataUrl,
          dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG',
          placement.xMm,
          placement.yMm,
          placement.widthMm,
          placement.heightMm,
          cacheKey,
          'FAST'
        );
      }

      drawPdfTagCutAndFoldMarks(pdf, placement.xMm, placement.yMm, dims, theme, {
        showCutMarks: config.showCutMarks,
        showFoldLine: config.showFoldLine,
        showFoldLabel: config.showFoldLabel,
      });
    }
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  const prefix = options?.filenamePrefix
    ? `mido-tags-${sanitizeTagFilenameToken(options.filenamePrefix)}-${config.themeId}`
    : `mido-optics-tags-${config.themeId}`;

  return {
    pdf,
    filename: `${prefix}-${tags.length}pcs-${dateStamp}.pdf`,
    pageCount: layout.pageCount,
    tagCount: tags.length,
    layout,
    config,
  };
}

export function downloadEyewearTagsA4Pdf(
  tags: EyewearTagRecord[],
  options?: EyewearTagsPdfOptions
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
  options?: EyewearTagsPdfOptions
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
