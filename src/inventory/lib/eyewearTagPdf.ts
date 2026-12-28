import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  A4EyewearTagLayout,
  computeA4EyewearTagLayout,
  DEFAULT_TAG_CONFIG,
  deriveTagDimensions,
  EYEWEAR_TAG_TAGLINE_LINES,
  EyewearTagConfig,
  EyewearTagDimensions,
  EyewearTagRecord,
  EyewearTagThemeSpec,
  getEyewearTagTheme,
  getMaxDrawableQrSizeMm,
  groupPlacementsByPage,
  normalizeEyewearTagConfig,
  resolveEffectiveTagConfig,
  sanitizeTagFilenameToken,
  splitPriceParts,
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
  // 1-module internal white quiet zone maximizes black QR module size up to the card edges
  // while keeping finder patterns cleanly separated from the cut border & surrounding content.
  const quietZone = 1;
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

/** Draws a category-specific luxury eyeglasses silhouette scaled proportionally to the face width. */
function drawLightBlueGlasses(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  scaleMm: number,
  theme: EyewearTagThemeSpec,
  mm: (val: number) => number
): void {
  const s = scaleMm / 20;
  const px = (val: number) => mm(val * s);
  const silhouette = theme.frameSilhouette || 'acetate_square';

  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (silhouette === 'aviator') {
    const drawTear = (dir: 1 | -1) => {
      ctx.beginPath();
      ctx.moveTo(px(-5.9 * dir), px(-1.25));
      ctx.quadraticCurveTo(px(-3.4 * dir), px(-1.65), px(-0.95 * dir), px(-1.1));
      ctx.bezierCurveTo(px(-0.75 * dir), px(0.6), px(-1.55 * dir), px(2.1), px(-3.35 * dir), px(2.1));
      ctx.bezierCurveTo(px(-5.15 * dir), px(2.1), px(-6.05 * dir), px(0.6), px(-5.9 * dir), px(-1.25));
      ctx.closePath();
      ctx.fillStyle = theme.glassesFill;
      ctx.fill();
      ctx.strokeStyle = theme.glassesStroke;
      ctx.lineWidth = Math.max(1.2, px(0.34));
      ctx.stroke();
    };
    drawTear(1);
    drawTear(-1);

    ctx.strokeStyle = theme.glassesBridge;
    ctx.lineWidth = Math.max(1.0, px(0.3));
    ctx.beginPath();
    ctx.moveTo(px(-4.6), px(-1.48));
    ctx.lineTo(px(4.6), px(-1.48));
    ctx.stroke();

    ctx.lineWidth = Math.max(0.9, px(0.26));
    ctx.beginPath();
    ctx.moveTo(px(-0.98), px(-0.68));
    ctx.quadraticCurveTo(0, px(-1.25), px(0.98), px(-0.68));
    ctx.moveTo(px(-5.9), px(-0.95));
    ctx.lineTo(px(-7.3), px(-1.25));
    ctx.moveTo(px(5.9), px(-0.95));
    ctx.lineTo(px(7.3), px(-1.25));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(0.8, px(0.2));
    ctx.beginPath();
    ctx.moveTo(px(-4.7), px(0.55));
    ctx.lineTo(px(-3.65), px(-0.75));
    ctx.moveTo(px(1.95), px(0.55));
    ctx.lineTo(px(3.0), px(-0.75));
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (silhouette === 'cateye') {
    const drawCat = (dir: 1 | -1) => {
      ctx.beginPath();
      ctx.moveTo(px(-6.35 * dir), px(-1.75));
      ctx.quadraticCurveTo(px(-3.6 * dir), px(-1.4), px(-0.92 * dir), px(-0.65));
      ctx.bezierCurveTo(px(-0.75 * dir), px(0.85), px(-1.75 * dir), px(1.85), px(-3.5 * dir), px(1.85));
      ctx.bezierCurveTo(px(-5.1 * dir), px(1.85), px(-6.05 * dir), px(0.55), px(-6.35 * dir), px(-1.75));
      ctx.closePath();
      ctx.fillStyle = theme.glassesFill;
      ctx.fill();
      ctx.strokeStyle = theme.glassesStroke;
      ctx.lineWidth = Math.max(1.2, px(0.36));
      ctx.stroke();
    };
    drawCat(1);
    drawCat(-1);

    ctx.strokeStyle = theme.glassesBridge;
    ctx.lineWidth = Math.max(1.0, px(0.28));
    ctx.beginPath();
    ctx.moveTo(px(-0.92), px(-0.45));
    ctx.quadraticCurveTo(0, px(-1.1), px(0.92), px(-0.45));
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (const cx of [-5.8, 5.8]) {
      ctx.beginPath();
      ctx.arc(px(cx), px(-1.35), Math.max(1.0, px(0.24)), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(0.8, px(0.22));
    ctx.beginPath();
    ctx.moveTo(px(-4.65), px(0.55));
    ctx.lineTo(px(-3.7), px(-0.62));
    ctx.moveTo(px(2.1), px(0.55));
    ctx.lineTo(px(3.05), px(-0.62));
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (silhouette === 'wire_round') {
    for (const cx of [-3.35, 3.35]) {
      ctx.beginPath();
      ctx.arc(px(cx), px(0.1), px(2.25), 0, Math.PI * 2);
      ctx.fillStyle = theme.glassesFill;
      ctx.fill();
      ctx.strokeStyle = theme.glassesStroke;
      ctx.lineWidth = Math.max(1.0, px(0.24));
      ctx.stroke();
    }
    ctx.strokeStyle = theme.glassesBridge;
    ctx.lineWidth = Math.max(0.9, px(0.24));
    ctx.beginPath();
    ctx.moveTo(px(-1.1), px(-0.2));
    ctx.quadraticCurveTo(0, px(-0.95), px(1.1), px(-0.2));
    ctx.moveTo(px(-5.6), px(-0.15));
    ctx.lineTo(px(-7.25), px(-0.65));
    ctx.moveTo(px(5.6), px(-0.15));
    ctx.lineTo(px(7.25), px(-0.65));
    ctx.stroke();

    ctx.fillStyle = theme.glassesStroke;
    for (const ex of [-5.6, 5.6]) {
      ctx.beginPath();
      ctx.arc(px(ex), px(-0.15), Math.max(0.9, px(0.22)), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(0.8, px(0.22));
    for (const cx of [-3.35, 3.35]) {
      ctx.beginPath();
      ctx.arc(px(cx), px(0.1), px(1.55), Math.PI * 1.15, Math.PI * 1.55);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (silhouette === 'estate_bold') {
    for (const lx of [-6.0, 0.85]) {
      drawRoundedRectPath(ctx, px(lx), px(-1.65), px(5.15), px(3.2), px(0.62));
      ctx.fillStyle = theme.glassesFill;
      ctx.fill();
      ctx.strokeStyle = theme.glassesStroke;
      ctx.lineWidth = Math.max(1.4, px(0.44));
      ctx.stroke();
    }
    ctx.strokeStyle = theme.glassesStroke;
    ctx.lineWidth = Math.max(1.3, px(0.4));
    ctx.beginPath();
    ctx.moveTo(px(-6.15), px(-1.52));
    ctx.lineTo(px(6.15), px(-1.52));
    ctx.stroke();

    ctx.fillStyle = theme.glassesStroke;
    ctx.fillRect(px(-5.5), px(-1.15), px(0.48), px(0.22));
    ctx.fillRect(px(5.02), px(-1.15), px(0.48), px(0.22));

    ctx.strokeStyle = theme.glassesBridge;
    ctx.lineWidth = Math.max(1.0, px(0.32));
    ctx.beginPath();
    ctx.moveTo(px(-6.0), px(-1.0));
    ctx.lineTo(px(-7.35), px(-1.25));
    ctx.moveTo(px(6.0), px(-1.0));
    ctx.lineTo(px(7.35), px(-1.25));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = Math.max(0.8, px(0.18));
    ctx.beginPath();
    ctx.moveTo(px(-4.6), px(0.55));
    ctx.lineTo(px(-3.85), px(-0.65));
    ctx.moveTo(px(2.2), px(0.55));
    ctx.lineTo(px(2.95), px(-0.65));
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (silhouette === 'tr_oval') {
    for (const cx of [-3.35, 3.35]) {
      ctx.beginPath();
      ctx.ellipse(px(cx), px(0.05), px(2.55), px(1.75), 0, 0, Math.PI * 2);
      ctx.fillStyle = theme.glassesFill;
      ctx.fill();
      ctx.strokeStyle = theme.glassesStroke;
      ctx.lineWidth = Math.max(1.0, px(0.28));
      ctx.stroke();
    }
    ctx.strokeStyle = theme.glassesBridge;
    ctx.lineWidth = Math.max(0.9, px(0.26));
    ctx.beginPath();
    ctx.moveTo(px(-0.85), px(-0.35));
    ctx.quadraticCurveTo(0, px(-1.05), px(0.85), px(-0.35));
    ctx.moveTo(px(-5.88), px(-0.25));
    ctx.quadraticCurveTo(px(-6.8), px(-0.65), px(-7.45), px(-0.45));
    ctx.moveTo(px(5.88), px(-0.25));
    ctx.quadraticCurveTo(px(6.8), px(-0.65), px(7.45), px(-0.45));
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(0.8, px(0.2));
    ctx.beginPath();
    ctx.moveTo(px(-4.35), px(0.5));
    ctx.lineTo(px(-3.55), px(-0.65));
    ctx.moveTo(px(2.35), px(0.5));
    ctx.lineTo(px(3.15), px(-0.65));
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (silhouette === 'kids_round') {
    for (const cx of [-3.15, 3.15]) {
      ctx.beginPath();
      ctx.arc(px(cx), px(0.1), px(2.2), 0, Math.PI * 2);
      ctx.fillStyle = theme.glassesFill;
      ctx.fill();
      ctx.strokeStyle = theme.glassesStroke;
      ctx.lineWidth = Math.max(1.4, px(0.44));
      ctx.stroke();
    }
    ctx.strokeStyle = theme.glassesBridge;
    ctx.lineWidth = Math.max(1.3, px(0.42));
    ctx.beginPath();
    ctx.moveTo(px(-0.95), px(-0.2));
    ctx.quadraticCurveTo(0, px(-0.9), px(0.95), px(-0.2));
    ctx.stroke();

    ctx.strokeStyle = theme.glassesStroke;
    ctx.lineWidth = Math.max(1.1, px(0.34));
    ctx.beginPath();
    ctx.moveTo(px(-5.35), px(-0.1));
    ctx.lineTo(px(-6.95), px(-0.6));
    ctx.moveTo(px(5.35), px(-0.1));
    ctx.lineTo(px(6.95), px(-0.6));
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (const cx of [-3.85, 2.45]) {
      ctx.beginPath();
      ctx.arc(px(cx), px(-0.75), Math.max(1.0, px(0.36)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Default: 'acetate_square' (Classic Gold / Fashion Plastic)
  for (const lx of [-5.95, 0.85]) {
    drawRoundedRectPath(ctx, px(lx), px(-1.7), px(5.1), px(3.45), px(1.15));
    ctx.fillStyle = theme.glassesFill;
    ctx.fill();
    ctx.strokeStyle = theme.glassesStroke;
    ctx.lineWidth = Math.max(1.3, px(0.42));
    ctx.stroke();
  }
  ctx.strokeStyle = theme.glassesBridge;
  ctx.lineWidth = Math.max(1.1, px(0.36));
  ctx.beginPath();
  ctx.moveTo(px(-0.9), px(-0.65));
  ctx.quadraticCurveTo(0, px(-1.35), px(0.9), px(-0.65));
  ctx.stroke();

  ctx.lineWidth = Math.max(1.0, px(0.32));
  ctx.beginPath();
  ctx.moveTo(px(-5.95), px(-0.75));
  ctx.lineTo(px(-7.25), px(-1.08));
  ctx.moveTo(px(5.95), px(-0.75));
  ctx.lineTo(px(7.25), px(-1.08));
  ctx.stroke();

  ctx.fillStyle = theme.glassesStroke;
  for (const cx of [-5.2, 5.2]) {
    ctx.beginPath();
    ctx.arc(px(cx), px(-1.1), Math.max(0.8, px(0.18)), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.lineWidth = Math.max(0.8, px(0.22));
  ctx.beginPath();
  ctx.moveTo(px(-4.65), px(0.5));
  ctx.lineTo(px(-3.85), px(-0.7));
  ctx.moveTo(px(2.15), px(0.5));
  ctx.lineTo(px(2.95), px(-0.7));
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

/** Draws small decorative corner diamonds for boutique double-hairline frames. */
function drawCornerDiamonds(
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
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx + radius, cy);
    ctx.lineTo(cx, cy + radius);
    ctx.lineTo(cx - radius, cy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Draws a refined hairline divider split by a tiny center diamond ornament. */
function drawOrnamentalDivider(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  lineColor: string,
  accentColor: string,
  lineWidth: number,
  diamondRadius: number
): void {
  const mid = (x1 + x2) / 2;
  const gap = diamondRadius * 2.2;
  ctx.save();
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(mid - gap, y);
  ctx.moveTo(mid + gap, y);
  ctx.lineTo(x2, y);
  ctx.stroke();

  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.moveTo(mid, y - diamondRadius);
  ctx.lineTo(mid + diamondRadius, y);
  ctx.lineTo(mid, y + diamondRadius);
  ctx.lineTo(mid - diamondRadius, y);
  ctx.closePath();
  ctx.fill();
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
  const frameStyle = theme.backFrameStyle || 'classic';
  const bgTop = theme.backBgTop || theme.backBg;
  const bgBottom = theme.backBgBottom || theme.backBg;

  ctx.save();
  const bgGrad = ctx.createLinearGradient(0, mm(0.28), 0, mm(fH - 0.28));
  bgGrad.addColorStop(0, bgTop);
  bgGrad.addColorStop(1, bgBottom);
  drawRoundedRectPath(ctx, mm(0.28), mm(0.28), mm(fW - 0.56), mm(fH - 0.56), mm(0.5));
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.restore();

  // Outer tailored border
  ctx.save();
  drawRoundedRectPath(
    ctx,
    mm(0.58),
    mm(0.58),
    mm(fW - 1.16),
    mm(fH - 1.16),
    mm(frameStyle === 'playful' ? 0.95 : 0.42)
  );
  ctx.strokeStyle = theme.backBorderOuter;
  ctx.lineWidth = Math.max(1.1, mm(0.2));
  ctx.stroke();
  ctx.restore();

  // Category-specific inner decorative frame
  if (frameStyle === 'beveled') {
    const bx = mm(1.25);
    const by = mm(1.25);
    const bw = mm(fW - 2.5);
    const bh = mm(fH - 2.5);
    const ch = mm(1.35 * s);
    ctx.save();
    ctx.strokeStyle = theme.backBorderInner;
    ctx.lineWidth = Math.max(0.85, mm(0.14));
    ctx.beginPath();
    ctx.moveTo(bx + ch, by);
    ctx.lineTo(bx + bw - ch, by);
    ctx.lineTo(bx + bw, by + ch);
    ctx.lineTo(bx + bw, by + bh - ch);
    ctx.lineTo(bx + bw - ch, by + bh);
    ctx.lineTo(bx + ch, by + bh);
    ctx.lineTo(bx, by + bh - ch);
    ctx.lineTo(bx, by + ch);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = theme.backCornerAccent;
    ctx.lineWidth = Math.max(1.0, mm(0.22));
    ctx.beginPath();
    ctx.moveTo(mm(0.58), mm(fH / 2));
    ctx.lineTo(mm(1.25), mm(fH / 2));
    ctx.moveTo(mm(fW - 1.25), mm(fH / 2));
    ctx.lineTo(mm(fW - 0.58), mm(fH / 2));
    ctx.stroke();
    ctx.restore();
  } else if (frameStyle === 'notched') {
    const nx = mm(1.18);
    const ny = mm(1.18);
    const nw = mm(fW - 2.36);
    const nh = mm(fH - 2.36);
    const nr = mm(1.15 * s);
    ctx.save();
    ctx.strokeStyle = theme.backBorderInner;
    ctx.lineWidth = Math.max(0.85, mm(0.14));
    ctx.beginPath();
    ctx.moveTo(nx + nr, ny);
    ctx.lineTo(nx + nw - nr, ny);
    ctx.arc(nx + nw, ny, nr, Math.PI, Math.PI * 0.5, true);
    ctx.lineTo(nx + nw, ny + nh - nr);
    ctx.arc(nx + nw, ny + nh, nr, Math.PI * 1.5, Math.PI, true);
    ctx.lineTo(nx + nr, ny + nh);
    ctx.arc(nx, ny + nh, nr, 0, Math.PI * 1.5, true);
    ctx.lineTo(nx, ny + nr);
    ctx.arc(nx, ny, nr, Math.PI * 0.5, 0, true);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    drawCornerOrnaments(
      ctx,
      mm(1.5),
      mm(1.5),
      mm(fW - 3.0),
      mm(fH - 3.0),
      mm(1.0 * s),
      theme.backCornerAccent,
      Math.max(0.85, mm(0.14))
    );
  } else if (frameStyle === 'playful') {
    ctx.save();
    drawRoundedRectPath(ctx, mm(1.18), mm(1.18), mm(fW - 2.36), mm(fH - 2.36), mm(0.72));
    ctx.strokeStyle = theme.backBorderInner;
    ctx.lineWidth = Math.max(0.9, mm(0.18));
    ctx.setLineDash([mm(0.7), mm(0.55)]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  } else {
    ctx.save();
    drawRoundedRectPath(ctx, mm(1.12), mm(1.12), mm(fW - 2.24), mm(fH - 2.24), mm(0.28));
    ctx.strokeStyle = theme.backBorderInner;
    ctx.lineWidth = Math.max(0.8, mm(0.1));
    ctx.stroke();
    ctx.restore();
  }

  // Corner ornaments matching frameStyle
  if (frameStyle === 'pearl') {
    drawCornerDots(ctx, mm(1.12), mm(1.12), mm(fW - 2.24), mm(fH - 2.24), Math.max(1.4, mm(0.3)), theme.backCornerAccent);
    ctx.save();
    for (const cy of [mm(1.12), mm(fH - 1.12)]) {
      ctx.beginPath();
      ctx.arc(mm(fW / 2), cy, Math.max(1.5, mm(0.34)), 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = theme.backCornerAccent;
      ctx.lineWidth = Math.max(0.9, mm(0.16));
      ctx.stroke();
    }
    ctx.restore();
  } else if (frameStyle === 'architectural') {
    drawCornerOrnaments(
      ctx,
      mm(1.42),
      mm(1.42),
      mm(fW - 2.84),
      mm(fH - 2.84),
      mm(1.65 * s),
      theme.backCornerAccent,
      Math.max(1.2, mm(0.24))
    );
  } else if (theme.backCornerStyle === 'dots') {
    drawCornerDots(ctx, mm(1.12), mm(1.12), mm(fW - 2.24), mm(fH - 2.24), Math.max(1.3, mm(0.24)), theme.backCornerAccent);
  } else if (theme.backCornerStyle === 'double') {
    drawCornerDiamonds(ctx, mm(1.12), mm(1.12), mm(fW - 2.24), mm(fH - 2.24), Math.max(1.6, mm(0.34)), theme.backCornerAccent);
  } else {
    drawCornerOrnaments(
      ctx,
      mm(1.55),
      mm(1.55),
      mm(fW - 3.1),
      mm(fH - 3.1),
      mm(1.35 * s),
      theme.backCornerAccent,
      Math.max(0.9, mm(0.16))
    );
  }

  const centerX = mm(fW / 2);

  drawLightBlueGlasses(ctx, centerX, mm(fH * 0.255), minDim, theme, mm);

  // Subtle tracked category edition micro-label
  if (theme.editionLabel) {
    ctx.save();
    ctx.fillStyle = theme.backCornerAccent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'ltr';
    const edMaxW = mm(fW - 3.4);
    fitTextFont(ctx, theme.editionLabel, edMaxW, mm(0.8 * s), mm(0.56), 700, FONT_STACK);
    ctx.fillText(theme.editionLabel, centerX, mm(fH * 0.378), edMaxW);
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = theme.wordmarkColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  const maxWordW = mm(fW - 3.8);
  fitTextFont(ctx, 'MIDO', maxWordW, mm(3.25 * s), mm(1.9), 700, DISPLAY_FONT);
  ctx.fillText('MIDO', centerX, mm(fH * 0.482), maxWordW);
  fitTextFont(ctx, 'OPTICS', maxWordW, mm(2.28 * s), mm(1.45), 600, DISPLAY_FONT);
  ctx.fillText('OPTICS', centerX, mm(fH * 0.588), maxWordW);
  ctx.restore();

  drawOrnamentalDivider(
    ctx,
    mm(fW * 0.2),
    mm(fW * 0.8),
    mm(fH * 0.678),
    theme.backDividerColor,
    theme.backCornerAccent,
    Math.max(0.8, mm(0.13)),
    Math.max(1.2, mm(0.24))
  );

  ctx.save();
  ctx.fillStyle = theme.taglineColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'ltr';
  const taglineLine1 = EYEWEAR_TAG_TAGLINE_LINES[0];
  const taglineLine2 = EYEWEAR_TAG_TAGLINE_LINES[1];
  const taglineMaxW = mm(fW - 3.6);
  const f1 = fitTextFont(ctx, taglineLine1, taglineMaxW, mm(0.96 * s), mm(0.72), 600, FONT_STACK);
  const f2 = fitTextFont(ctx, taglineLine2, taglineMaxW, mm(0.96 * s), mm(0.72), 600, FONT_STACK);
  const taglinePx = Math.min(f1, f2);
  ctx.font = `600 ${taglinePx}px ${FONT_STACK}`;
  ctx.fillText(taglineLine1, centerX, mm(fH * 0.752), taglineMaxW);
  ctx.fillText(taglineLine2, centerX, mm(fH * 0.812), taglineMaxW);
  ctx.restore();

  // Theme-specific boutique / playful decorative accents
  const drawCanvasFlower = (cx: number, cy: number, r: number, petalColor: string, centerColor: string) => {
    ctx.save();
    ctx.fillStyle = petalColor;
    for (const deg of [0, 72, 144, 216, 288]) {
      const rad = (deg * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(rad) * r * 0.85, cy + Math.sin(rad) * r * 0.85, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = centerColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawCanvasSparkle = (cx: number, cy: number, r: number, color: string) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx + r * 0.18, cy - r * 0.18, cx + r, cy);
    ctx.quadraticCurveTo(cx + r * 0.18, cy + r * 0.18, cx, cy + r);
    ctx.quadraticCurveTo(cx - r * 0.18, cy + r * 0.18, cx - r, cy);
    ctx.quadraticCurveTo(cx - r * 0.18, cy - r * 0.18, cx, cy - r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const drawCanvasCar = (
    cx: number,
    cy: number,
    scalePx: number,
    bodyColor: string,
    windowColor: string,
    wheelColor: string
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scalePx, scalePx);
    // Body
    drawRoundedRectPath(ctx, -1.8, -0.35, 3.6, 1.15, 0.42);
    ctx.fillStyle = bodyColor;
    ctx.fill();
    // Roof
    ctx.beginPath();
    ctx.moveTo(-1.05, -0.3);
    ctx.lineTo(-0.6, -1.1);
    ctx.lineTo(0.65, -1.1);
    ctx.lineTo(1.15, -0.3);
    ctx.closePath();
    ctx.fill();
    // Windows
    ctx.fillStyle = windowColor;
    ctx.beginPath();
    ctx.moveTo(-0.82, -0.34);
    ctx.lineTo(-0.48, -0.88);
    ctx.lineTo(-0.05, -0.88);
    ctx.lineTo(-0.05, -0.34);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0.08, -0.34);
    ctx.lineTo(0.08, -0.88);
    ctx.lineTo(0.54, -0.88);
    ctx.lineTo(0.9, -0.34);
    ctx.closePath();
    ctx.fill();
    // Wheels
    for (const wx of [-1.0, 1.0]) {
      ctx.fillStyle = wheelColor;
      ctx.beginPath();
      ctx.arc(wx, 0.82, 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(wx, 0.82, 0.18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  if (theme.backMotif === 'atelier_gold') {
    ctx.save();
    ctx.strokeStyle = theme.backCornerAccent;
    ctx.lineWidth = Math.max(0.85, mm(0.16));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.24), mm(fH * 0.135));
    ctx.quadraticCurveTo(mm(fW / 2), mm(fH * 0.068), mm(fW * 0.76), mm(fH * 0.135));
    ctx.stroke();

    const dr = mm(0.38);
    const dy = mm(fH * 0.072);
    ctx.fillStyle = theme.backCornerAccent;
    ctx.beginPath();
    ctx.moveTo(mm(fW / 2), dy - dr);
    ctx.lineTo(mm(fW / 2) + dr, dy);
    ctx.lineTo(mm(fW / 2), dy + dr);
    ctx.lineTo(mm(fW / 2) - dr, dy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    drawOrnamentalDivider(
      ctx,
      mm(fW * 0.28),
      mm(fW * 0.72),
      mm(fH * 0.905),
      theme.backDividerColor,
      theme.backCornerAccent,
      Math.max(0.75, mm(0.12)),
      Math.max(1.1, mm(0.26))
    );
  } else if (theme.backMotif === 'estate_obsidian') {
    ctx.save();
    ctx.strokeStyle = theme.backCornerAccent;
    ctx.lineWidth = Math.max(0.85, mm(0.16));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.3), mm(fH * 0.11));
    ctx.lineTo(mm(fW * 0.7), mm(fH * 0.11));
    ctx.stroke();

    const dr = mm(0.32);
    const dy = mm(fH * 0.11);
    ctx.fillStyle = theme.backBg;
    ctx.beginPath();
    ctx.moveTo(mm(fW / 2), dy - dr);
    ctx.lineTo(mm(fW / 2) + dr, dy);
    ctx.lineTo(mm(fW / 2), dy + dr);
    ctx.lineTo(mm(fW / 2) - dr, dy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.34), mm(fH * 0.905));
    ctx.lineTo(mm(fW * 0.66), mm(fH * 0.905));
    ctx.stroke();
    ctx.fillStyle = theme.backCornerAccent;
    for (const cx of [mm(fW * 0.31), mm(fW * 0.69)]) {
      ctx.beginPath();
      ctx.arc(cx, mm(fH * 0.905), Math.max(0.8, mm(0.16)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (theme.backMotif === 'metal_pearl') {
    ctx.save();
    ctx.fillStyle = '#7DD3FC';
    for (const cx of [mm(fW * 0.38), mm(fW * 0.62)]) {
      ctx.beginPath();
      ctx.arc(cx, mm(fH * 0.115), Math.max(1.0, mm(0.22 * s)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#0369A1';
    ctx.beginPath();
    ctx.arc(mm(fW * 0.5), mm(fH * 0.105), Math.max(1.3, mm(0.32 * s)), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#C5A059';
    ctx.lineWidth = Math.max(0.8, mm(0.14));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.24), mm(fH * 0.905));
    ctx.lineTo(mm(fW * 0.76), mm(fH * 0.905));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mm(fW / 2), mm(fH * 0.905), Math.max(1.1, mm(0.26 * s)), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (theme.backMotif === 'royal_ivory') {
    ctx.save();
    ctx.strokeStyle = theme.backCornerAccent;
    ctx.lineWidth = Math.max(0.85, mm(0.15));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.34), mm(fH * 0.118));
    ctx.lineTo(mm(fW / 2), mm(fH * 0.088));
    ctx.lineTo(mm(fW * 0.66), mm(fH * 0.118));
    ctx.moveTo(mm(fW * 0.34), mm(fH * 0.892));
    ctx.lineTo(mm(fW / 2), mm(fH * 0.922));
    ctx.lineTo(mm(fW * 0.66), mm(fH * 0.892));
    ctx.stroke();
    ctx.restore();
  } else if (theme.backMotif === 'mens_aviator') {
    ctx.save();
    ctx.strokeStyle = theme.backCornerAccent;
    ctx.lineWidth = Math.max(0.85, mm(0.16));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.22), mm(fH * 0.11));
    ctx.lineTo(mm(fW * 0.43), mm(fH * 0.11));
    ctx.moveTo(mm(fW * 0.57), mm(fH * 0.11));
    ctx.lineTo(mm(fW * 0.78), mm(fH * 0.11));
    ctx.stroke();
    ctx.fillStyle = theme.backCornerAccent;
    ctx.beginPath();
    ctx.arc(mm(fW / 2), mm(fH * 0.11), Math.max(1.3, mm(0.34 * s)), 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.26), mm(fH * 0.898));
    ctx.lineTo(mm(fW * 0.74), mm(fH * 0.898));
    ctx.stroke();
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = Math.max(0.75, mm(0.12));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.38), mm(fH * 0.916));
    ctx.lineTo(mm(fW * 0.62), mm(fH * 0.916));
    ctx.stroke();
    ctx.restore();
  } else if (theme.backMotif === 'women_chic') {
    drawCanvasSparkle(mm(fW * 0.18), mm(fH * 0.13), mm(0.72 * s), '#C8808C');
    drawCanvasSparkle(mm(fW * 0.82), mm(fH * 0.13), mm(0.72 * s), '#C8808C');
    drawCanvasSparkle(mm(fW * 0.24), mm(fH * 0.905), mm(0.48 * s), '#D9A0AA');
    drawCanvasSparkle(mm(fW * 0.76), mm(fH * 0.905), mm(0.48 * s), '#D9A0AA');
    ctx.save();
    ctx.strokeStyle = '#E7C1C8';
    ctx.lineWidth = Math.max(0.8, mm(0.14));
    ctx.beginPath();
    ctx.moveTo(mm(fW * 0.28), mm(fH * 0.132));
    ctx.quadraticCurveTo(mm(fW / 2), mm(fH * 0.072), mm(fW * 0.72), mm(fH * 0.132));
    ctx.stroke();
    ctx.restore();
  } else if (theme.backMotif === 'kids_cars') {
    drawCanvasSparkle(mm(fW * 0.19), mm(fH * 0.12), mm(0.65 * s), '#F59E0B');
    drawCanvasSparkle(mm(fW * 0.81), mm(fH * 0.12), mm(0.65 * s), '#F59E0B');
    drawCanvasSparkle(mm(fW * 0.5), mm(fH * 0.1), mm(0.48 * s), '#38BDF8');
    drawCanvasCar(mm(fW * 0.27), mm(fH * 0.905), mm(0.92 * s), '#0284C7', '#E0F2FE', '#0F172A');
    drawCanvasCar(mm(fW * 0.73), mm(fH * 0.905), mm(0.92 * s), '#38BDF8', '#F0F9FF', '#0F172A');
    ctx.save();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(mm(fW * 0.5), mm(fH * 0.905), mm(0.28 * s), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (theme.backMotif === 'kids_flowers') {
    drawCanvasFlower(mm(fW * 0.19), mm(fH * 0.12), mm(0.82 * s), '#F472B6', '#FDE047');
    drawCanvasFlower(mm(fW * 0.81), mm(fH * 0.12), mm(0.82 * s), '#F472B6', '#FDE047');
    drawCanvasSparkle(mm(fW * 0.5), mm(fH * 0.1), mm(0.48 * s), '#EC4899');
    drawCanvasFlower(mm(fW * 0.25), mm(fH * 0.905), mm(0.78 * s), '#EC4899', '#FEF08A');
    drawCanvasFlower(mm(fW * 0.5), mm(fH * 0.908), mm(0.62 * s), '#F9A8D4', '#FACC15');
    drawCanvasFlower(mm(fW * 0.75), mm(fH * 0.905), mm(0.78 * s), '#EC4899', '#FEF08A');
  }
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

  // Crisp front face fill
  ctx.save();
  drawRoundedRectPath(ctx, mm(0.14), mm(0.14), mm(fW - 0.28), mm(fH - 0.28), mm(0.5));
  ctx.fillStyle = theme.frontBg;
  ctx.fill();
  ctx.restore();

  // QR placement near top (closest to bridge when folded!)
  const qrXMm = (fW - qrSizeMm) / 2;
  const isEdgeToEdgeQr = qrXMm < 1.15;
  const frameInset = isEdgeToEdgeQr ? 0.18 : 0.48;
  const frameInnerInset = isEdgeToEdgeQr ? 0.18 : 0.88;
  const frameStroke = isEdgeToEdgeQr ? 0.14 : 0.18;
  const frameRadius = isEdgeToEdgeQr ? 0.3 : 0.48;
  const qrYMm = isEdgeToEdgeQr
    ? Math.max(0.32, Math.min(0.65, (fH - qrSizeMm) * 0.045))
    : Math.max(isOversizedQr ? 1.05 : 1.38, Math.min(2.1, (fH - qrSizeMm) * 0.1));
  const qrCanvas = createCrispQrCanvas(tag.qrPayload, Math.round(mm(qrSizeMm)));
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrCanvas, mm(qrXMm), mm(qrYMm), mm(qrSizeMm), mm(qrSizeMm));
  ctx.restore();

  // Delicate theme-tinted corner brackets around QR when margin permits
  if (!isEdgeToEdgeQr) {
    const bracketPad = 0.28;
    drawCornerOrnaments(
      ctx,
      mm(qrXMm - bracketPad),
      mm(qrYMm - bracketPad),
      mm(qrSizeMm + bracketPad * 2),
      mm(qrSizeMm + bracketPad * 2),
      mm(1.15 * s),
      theme.qrCornerColor,
      Math.max(0.9, mm(0.14))
    );
  }

  // Remaining vertical budget below QR for Brand + (optional Model) + Color + Price + Barcode/SKU
  const dividerY = qrYMm + qrSizeMm + (isEdgeToEdgeQr ? 0.34 : 0.72);
  const infoStartY = dividerY + (isEdgeToEdgeQr ? 0.32 : 0.42);
  const infoEndY = fH - (isOversizedQr ? 0.82 : 1.18);
  const infoSpan = Math.max(6.5, infoEndY - infoStartY);
  const centerX = mm(fW / 2);
  const textMaxW = mm(fW - 3.4);

  // Ornamental hairline divider splitting QR box (top) and Info box (bottom)
  if (isEdgeToEdgeQr) {
    ctx.save();
    ctx.strokeStyle = theme.frontBorderOuter;
    ctx.lineWidth = Math.max(0.8, mm(0.12));
    ctx.beginPath();
    ctx.moveTo(mm(frameInset + 0.4), mm(dividerY));
    ctx.lineTo(mm(fW - frameInset - 0.4), mm(dividerY));
    ctx.stroke();
    ctx.restore();
  } else {
    drawOrnamentalDivider(
      ctx,
      mm(frameInnerInset + 1.1),
      mm(fW - frameInnerInset - 1.1),
      mm(dividerY),
      theme.frontBorderInner,
      theme.qrCornerColor,
      Math.max(0.8, mm(0.13)),
      Math.max(1.1, mm(0.22))
    );
  }

  // Refined double-hairline frame harmonized with the active theme
  ctx.save();
  drawRoundedRectPath(
    ctx,
    mm(frameInset),
    mm(frameInset),
    mm(fW - frameInset * 2),
    mm(fH - frameInset * 2),
    mm(frameRadius)
  );
  ctx.strokeStyle = theme.frontBorderOuter;
  ctx.lineWidth = Math.max(0.9, mm(frameStroke));
  ctx.stroke();
  ctx.restore();

  if (!isEdgeToEdgeQr) {
    ctx.save();
    drawRoundedRectPath(
      ctx,
      mm(frameInnerInset),
      mm(frameInnerInset),
      mm(fW - frameInnerInset * 2),
      mm(fH - frameInnerInset * 2),
      mm(0.28)
    );
    ctx.strokeStyle = theme.frontBorderInner;
    ctx.lineWidth = Math.max(0.7, mm(0.1));
    ctx.stroke();

    if (theme.frontAccentBar) {
      ctx.strokeStyle = theme.frontAccentBar;
      ctx.lineWidth = Math.max(1.4, mm(0.34));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mm(fW / 2 - 2.4 * s), mm(frameInset));
      ctx.lineTo(mm(fW / 2 + 2.4 * s), mm(frameInset));
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const codeText = (tag.qrPayload || tag.sku).trim();
  const showSubSku = Boolean(tag.sku) && tag.sku.toUpperCase() !== codeText.toUpperCase();

  const brandY = infoStartY + infoSpan * (hasModel ? 0.105 : 0.12);
  const modelY = infoStartY + infoSpan * 0.27;
  const colorY = infoStartY + infoSpan * (hasModel ? 0.425 : 0.305);
  const priceY = infoStartY + infoSpan * (hasModel ? 0.648 : 0.568);
  const codeY = infoStartY + infoSpan * (showSubSku ? 0.83 : 0.86);
  const subSkuY = infoStartY + infoSpan * 0.95;

  // Brand (uppercase bold)
  const brandLabel = (tag.brand || 'MIDO').toUpperCase();
  ctx.direction = 'ltr';
  ctx.fillStyle = theme.brandColor;
  fitTextFont(
    ctx,
    brandLabel,
    textMaxW,
    mm(Math.min(isOversizedQr ? 1.88 : 2.2, 1.9 * s)),
    mm(1.04),
    800,
    FONT_STACK
  );
  ctx.fillText(brandLabel, centerX, mm(brandY), textMaxW);

  // Optional model name (OFF by default)
  if (hasModel) {
    const isModelArabic = /[\u0600-\u06FF]/.test(tag.modelName);
    ctx.direction = isModelArabic ? 'rtl' : 'ltr';
    ctx.fillStyle = theme.modelColor;
    fitTextFont(ctx, tag.modelName, textMaxW, mm(Math.min(1.65, 1.42 * s)), mm(0.96), 600, FONT_STACK);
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
    mm(Math.min(isOversizedQr ? 1.6 : 1.88, 1.6 * s)),
    mm(0.94),
    600,
    FONT_STACK
  );
  ctx.fillText(tag.colorName, centerX, mm(colorY), textMaxW);

  // Minimalist luxury recessed price plaque (harmonized across all 5 themes)
  const priceBoxH = Math.max(2.45, Math.min(isOversizedQr ? 3.2 : 3.85, infoSpan * 0.26));
  const priceBoxW = Math.max(1, fW - 4.4);
  const px = mm((fW - priceBoxW) / 2);
  const py = mm(priceY - priceBoxH / 2);
  const pw = mm(priceBoxW);
  const ph = mm(priceBoxH);
  const { amount: priceAmount, currency: priceCurrency } = splitPriceParts(tag.priceFormatted);

  const badgeSpec: Record<
    EyewearTagThemeSpec['id'],
    {
      gradTop: string;
      gradBottom: string;
      outerStroke: string;
      innerStroke: string;
      accent: string;
      amountColor: string;
      currencyColor: string;
      radiusMm: number;
      ornament: 'diamond' | 'dot';
      isDark: boolean;
    }
  > = {
    classic_gold: {
      gradTop: '#FFFEFB',
      gradBottom: '#F7EED7',
      outerStroke: '#C5A059',
      innerStroke: '#E8D8B2',
      accent: '#B89242',
      amountColor: '#1E293B',
      currencyColor: '#8B6A28',
      radiusMm: 0.45,
      ornament: 'diamond',
      isDark: false,
    },
    modern_navy: {
      gradTop: '#162944',
      gradBottom: '#0C1829',
      outerStroke: '#C9A75C',
      innerStroke: '#7A6438',
      accent: '#DEC27E',
      amountColor: '#FFFFFF',
      currencyColor: '#E8CF8E',
      radiusMm: 0.48,
      ornament: 'diamond',
      isDark: true,
    },
    minimal_black: {
      gradTop: '#1F242E',
      gradBottom: '#0E1117',
      outerStroke: '#DEC27E',
      innerStroke: '#4B4435',
      accent: '#DEC27E',
      amountColor: '#FFFFFF',
      currencyColor: '#EFE0B2',
      radiusMm: 0.42,
      ornament: 'diamond',
      isDark: true,
    },
    sky_pearl: {
      gradTop: '#F8FCFF',
      gradBottom: '#E3F2FD',
      outerStroke: '#0369A1',
      innerStroke: '#C5A059',
      accent: '#0369A1',
      amountColor: '#0C4A6E',
      currencyColor: '#0369A1',
      radiusMm: 0.48,
      ornament: 'dot',
      isDark: false,
    },
    ivory_editorial: {
      gradTop: '#FFFEFA',
      gradBottom: '#F3E8CE',
      outerStroke: '#9A7028',
      innerStroke: '#DFCCA0',
      accent: '#9A7028',
      amountColor: '#3B2809',
      currencyColor: '#785214',
      radiusMm: 0.36,
      ornament: 'diamond',
      isDark: false,
    },
    rose_glam: {
      gradTop: '#FFFBFD',
      gradBottom: '#F7E3E8',
      outerStroke: '#B76E79',
      innerStroke: '#EBCBD2',
      accent: '#B76E79',
      amountColor: '#4A1D29',
      currencyColor: '#9E4D5B',
      radiusMm: priceBoxH * 0.44,
      ornament: 'diamond',
      isDark: false,
    },
    kids_sky: {
      gradTop: '#F0F9FF',
      gradBottom: '#CDECFD',
      outerStroke: '#0284C7',
      innerStroke: '#FFFFFF',
      accent: '#F59E0B',
      amountColor: '#0C4A6E',
      currencyColor: '#0284C7',
      radiusMm: priceBoxH * 0.46,
      ornament: 'dot',
      isDark: false,
    },
    kids_pink: {
      gradTop: '#FFF5F9',
      gradBottom: '#FCD5E6',
      outerStroke: '#DB2777',
      innerStroke: '#FFFFFF',
      accent: '#F472B6',
      amountColor: '#831843',
      currencyColor: '#BE185D',
      radiusMm: priceBoxH * 0.46,
      ornament: 'dot',
      isDark: false,
    },
  };

  const b = badgeSpec[theme.id];
  ctx.direction = 'ltr';
  ctx.save();
  const grad = ctx.createLinearGradient(0, py, 0, py + ph);
  grad.addColorStop(0, b.gradTop);
  grad.addColorStop(1, b.gradBottom);
  drawRoundedRectPath(ctx, px, py, pw, ph, mm(b.radiusMm));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = b.outerStroke;
  ctx.lineWidth = Math.max(0.9, mm(0.16));
  ctx.stroke();

  const insetPx = mm(0.28);
  drawRoundedRectPath(
    ctx,
    px + insetPx,
    py + insetPx,
    pw - insetPx * 2,
    ph - insetPx * 2,
    Math.max(1, mm(Math.max(0.16, b.radiusMm - 0.18)))
  );
  ctx.strokeStyle = b.innerStroke;
  ctx.lineWidth = Math.max(0.7, mm(0.08));
  ctx.stroke();

  const ornOffsetX = mm(1.15);
  const ornR = mm(0.2);
  const cy = mm(priceY);
  ctx.fillStyle = b.accent;
  for (const ox of [px + ornOffsetX, px + pw - ornOffsetX]) {
    ctx.beginPath();
    if (b.ornament === 'diamond') {
      ctx.moveTo(ox, cy - ornR);
      ctx.lineTo(ox + ornR, cy);
      ctx.lineTo(ox, cy + ornR);
      ctx.lineTo(ox - ornR, cy);
      ctx.closePath();
    } else {
      ctx.arc(ox, cy, ornR * 0.9, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();

  const innerAvailW = Math.max(mm(6), pw - mm(3.2));
  const amtTarget = mm(Math.min(2.5, priceBoxH * 0.65));
  const curTarget = amtTarget * 0.58;
  const gapPx = priceCurrency ? mm(0.42) : 0;

  let amtSize = amtTarget;
  let curSize = curTarget;
  while (amtSize > mm(1.1)) {
    ctx.font = `800 ${amtSize}px ${FONT_STACK}`;
    const wAmt = ctx.measureText(priceAmount).width;
    ctx.font = `700 ${curSize}px ${FONT_STACK}`;
    const wCur = priceCurrency ? ctx.measureText(priceCurrency).width : 0;
    if (wAmt + gapPx + wCur <= innerAvailW) break;
    amtSize *= 0.94;
    curSize = amtSize * 0.58;
  }

  ctx.font = `800 ${amtSize}px ${FONT_STACK}`;
  const finalAmtW = ctx.measureText(priceAmount).width;
  ctx.font = `700 ${curSize}px ${FONT_STACK}`;
  const finalCurW = priceCurrency ? ctx.measureText(priceCurrency).width : 0;
  const totalTextW = finalAmtW + gapPx + finalCurW;
  const startX = centerX - totalTextW / 2;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${amtSize}px ${FONT_STACK}`;
  ctx.fillStyle = b.amountColor;
  ctx.fillText(priceAmount, startX, cy + mm(0.03));

  if (priceCurrency) {
    ctx.font = `700 ${curSize}px ${FONT_STACK}`;
    ctx.fillStyle = b.currencyColor;
    ctx.fillText(priceCurrency, startX + finalAmtW + gapPx, cy + mm(0.09));
  }
  ctx.restore();

  // Barcode / QR payload line in refined monospace
  ctx.fillStyle = theme.codeColor;
  fitTextFont(ctx, codeText, textMaxW, mm(Math.min(1.6, 1.38 * s)), mm(0.92), 600, MONO_FONT);
  ctx.fillText(codeText, centerX, mm(codeY), textMaxW);

  // Subtle SKU line beneath barcode when distinct
  if (showSubSku) {
    ctx.fillStyle = '#64748B';
    fitTextFont(ctx, tag.sku, textMaxW, mm(Math.min(1.12, 0.96 * s)), mm(0.76), 500, MONO_FONT);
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

  // Continuous delicate bridge inner border tracing connecting both faces
  ctx.save();
  ctx.strokeStyle = theme.bridgeBorder;
  ctx.lineWidth = Math.max(0.9, mm(0.14));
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
    ctx.lineWidth = Math.max(0.9, mm(0.18));
    ctx.setLineDash([mm(0.75), mm(0.55)]);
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
  const resolvedConfigs = tags.map((item, idx) => resolveEffectiveTagConfig(config, item, idx));
  const distinctThemeIds = Array.from(new Set(resolvedConfigs.map((c) => c.themeId)));
  const isMixedTheme = distinctThemeIds.length > 1;
  const themeLabel = isMixedTheme
    ? `Auto by Category · ${distinctThemeIds.length} styles`
    : getEyewearTagTheme(distinctThemeIds[0] ?? config.themeId).nameEn;

  const baseSignature = [
    config.orientation,
    dims.frontWidthMm,
    dims.frontHeightMm,
    dims.bridgeWidthMm,
    dims.bridgeHeightMm,
    dims.qrSizeMm,
    config.showModelName ? 1 : 0,
  ].join('_');

  const headerTitle = options?.headerTitle
    ? `MIDO OPTICS  |  ${options.headerTitle} (${themeLabel})`
    : `MIDO OPTICS Eyewear Tags (${themeLabel})`;

  let globalTagIndex = 0;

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
      const itemConfig = resolvedConfigs[globalTagIndex] ?? config;
      const itemTheme = getEyewearTagTheme(itemConfig.themeId);
      globalTagIndex += 1;

      const cacheKey = `${item.variantId}:${item.dataHash}:${itemConfig.themeId}:${baseSignature}`;
      let dataUrl =
        options?.preRenderedDataUrls?.[item.variantId] || renderedCache.get(cacheKey) || '';

      if (!dataUrl && canUseCanvas) {
        dataUrl = renderEyewearTagSpreadDataUrl(item, {
          pxPerMm: options?.pxPerMm ?? 24,
          showFoldLine: false, // vector fold line drawn crisply below
          showCutContour: false, // vector cut contour drawn crisply below
          format: 'png',
          config: itemConfig,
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

      drawPdfTagCutAndFoldMarks(pdf, placement.xMm, placement.yMm, dims, itemTheme, {
        showCutMarks: itemConfig.showCutMarks,
        showFoldLine: itemConfig.showFoldLine,
        showFoldLabel: itemConfig.showFoldLabel,
      });
    }
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileThemeSlug = isMixedTheme
    ? 'mixed'
    : distinctThemeIds[0] ?? config.themeId;
  const prefix = options?.filenamePrefix
    ? `mido-tags-${sanitizeTagFilenameToken(options.filenamePrefix)}-${fileThemeSlug}`
    : `mido-optics-tags-${fileThemeSlug}`;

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
