import { ShopSettings } from '../types/optics';
import { formatEgyptianWhatsAppPhone } from './optics';

export interface ProductShareCardInput {
  shopName: string;
  title: string;
  brand?: string;
  colorOrCategory?: string;
  price: number;
  notes?: string;
  skuOrBarcode?: string;
  imageUrl?: string;
  promoBadge?: string;
  referralCode?: string;
  lang?: 'ar' | 'en';
}

export interface ProductShareCardAsset {
  dataUrl: string;
  blob: Blob;
  file: File;
  filename: string;
  caption: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function drawFallbackEyeglassesIllustration(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number
) {
  ctx.save();
  ctx.strokeStyle = '#c9a24b';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Left lens frame
  drawRoundedRect(ctx, cx - 210, cy - 68, 175, 130, 38);
  ctx.stroke();
  ctx.fillStyle = 'rgba(201, 162, 75, 0.08)';
  ctx.fill();

  // Right lens frame
  drawRoundedRect(ctx, cx + 35, cy - 68, 175, 130, 38);
  ctx.stroke();
  ctx.fill();

  // Bridge
  ctx.beginPath();
  ctx.moveTo(cx - 35, cy - 16);
  ctx.quadraticCurveTo(cx, cy - 42, cx + 35, cy - 16);
  ctx.stroke();

  // Temple hinges
  ctx.beginPath();
  ctx.moveTo(cx - 210, cy - 22);
  ctx.lineTo(cx - 255, cy - 35);
  ctx.moveTo(cx + 210, cy - 22);
  ctx.lineTo(cx + 255, cy - 35);
  ctx.stroke();

  ctx.restore();
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function buildProductShareCaption(input: ProductShareCardInput): string {
  const isEn = input.lang === 'en';
  const shop = input.shopName || 'Mido Optics';
  const lines = [
    isEn ? `✨ ${input.title} — ${shop}` : `✨ ${input.title} — ${shop}`,
    input.brand ? `${isEn ? 'Brand' : 'الماركة'}: ${input.brand}` : '',
    input.colorOrCategory ? `${isEn ? 'Details' : 'التفاصيل'}: ${input.colorOrCategory}` : '',
    `${isEn ? 'Price' : 'السعر'}: ${input.price} ${isEn ? 'EGP' : 'جنيه'}`,
    input.promoBadge ? `🏷️ ${input.promoBadge}` : '',
    input.referralCode
      ? `${isEn ? 'Referral Code' : 'كود خصم هات صاحبك'}: ${input.referralCode}`
      : '',
    input.notes ? input.notes : '',
  ].filter(Boolean);
  return lines.join('\n');
}

export async function generateProductShareCardAsset(
  input: ProductShareCardInput
): Promise<ProductShareCardAsset> {
  const width = 900;
  const height = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const isEn = input.lang === 'en';

  // Background gradient (deep optical navy + warm studio glow)
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#0d1722');
  bgGrad.addColorStop(0.5, '#152536');
  bgGrad.addColorStop(1, '#0b141e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle gold radial glow behind photo
  const glow = ctx.createRadialGradient(width / 2, 360, 40, width / 2, 360, 380);
  glow.addColorStop(0, 'rgba(201, 162, 75, 0.22)');
  glow.addColorStop(1, 'rgba(201, 162, 75, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Top border frame accent
  ctx.strokeStyle = 'rgba(232, 207, 139, 0.35)';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 28, 28, width - 56, height - 56, 36);
  ctx.stroke();

  // Brand header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8cf8b';
  ctx.font = 'bold 34px "Cairo", "Segoe UI", sans-serif';
  ctx.fillText(input.shopName || 'Mido Optics', width / 2, 92);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 20px "Cairo", "Segoe UI", sans-serif';
  ctx.fillText(
    isEn ? 'Featured Eyewear Collection' : 'تشكيلة النظارات المختارة',
    width / 2,
    126
  );

  // Product photo container
  const boxX = 72;
  const boxY = 160;
  const boxW = width - 144;
  const boxH = 440;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 32);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#c9a24b';
  ctx.lineWidth = 3;
  ctx.stroke();

  const imgEl = input.imageUrl ? await loadImageElement(input.imageUrl) : null;
  if (imgEl && imgEl.width > 0 && imgEl.height > 0) {
    ctx.save();
    drawRoundedRect(ctx, boxX + 8, boxY + 8, boxW - 16, boxH - 16, 26);
    ctx.clip();
    const scale = Math.min((boxW - 48) / imgEl.width, (boxH - 48) / imgEl.height);
    const drawW = imgEl.width * scale;
    const drawH = imgEl.height * scale;
    ctx.drawImage(
      imgEl,
      boxX + (boxW - drawW) / 2,
      boxY + (boxH - drawH) / 2,
      drawW,
      drawH
    );
    ctx.restore();
  } else {
    drawFallbackEyeglassesIllustration(ctx, width / 2, boxY + boxH / 2);
  }

  // Optional Promo Badge over top corner of card
  if (input.promoBadge) {
    const badgeW = Math.min(340, Math.max(180, ctx.measureText(input.promoBadge).width + 64));
    drawRoundedRect(ctx, width / 2 - badgeW / 2, boxY - 22, badgeW, 44, 22);
    const badgeGrad = ctx.createLinearGradient(0, boxY - 22, 0, boxY + 22);
    badgeGrad.addColorStop(0, '#e8cf8b');
    badgeGrad.addColorStop(1, '#a8832f');
    ctx.fillStyle = badgeGrad;
    ctx.fill();
    ctx.fillStyle = '#0d1722';
    ctx.font = 'bold 21px "Cairo", "Segoe UI", sans-serif';
    ctx.fillText(input.promoBadge, width / 2, boxY + 7);
  }

  // Title & Metadata
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px "Cairo", "Segoe UI", sans-serif';
  const titleLines = wrapTextLines(ctx, input.title, width - 120, 2);
  let textY = 665;
  for (const line of titleLines) {
    ctx.fillText(line, width / 2, textY);
    textY += 50;
  }

  const metaParts = [input.brand, input.colorOrCategory].filter(Boolean).join(' · ');
  if (metaParts) {
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 25px "Cairo", "Segoe UI", sans-serif';
    ctx.fillText(metaParts.slice(0, 58), width / 2, textY + 6);
    textY += 42;
  }

  if (input.notes) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 21px "Cairo", "Segoe UI", sans-serif';
    const noteLines = wrapTextLines(ctx, input.notes, width - 140, 1);
    if (noteLines[0]) {
      ctx.fillText(noteLines[0], width / 2, textY + 4);
      textY += 34;
    }
  }

  // Price Pill
  const priceText = `${input.price} ${isEn ? 'EGP' : 'جنيه'}`;
  const priceBoxW = 360;
  const priceBoxH = 88;
  const priceBoxX = (width - priceBoxW) / 2;
  const priceBoxY = Math.max(textY + 18, 795);

  const goldGrad = ctx.createLinearGradient(priceBoxX, priceBoxY, priceBoxX + priceBoxW, priceBoxY + priceBoxH);
  goldGrad.addColorStop(0, '#e8cf8b');
  goldGrad.addColorStop(0.5, '#c9a24b');
  goldGrad.addColorStop(1, '#a8832f');
  drawRoundedRect(ctx, priceBoxX, priceBoxY, priceBoxW, priceBoxH, 28);
  ctx.fillStyle = goldGrad;
  ctx.fill();

  ctx.fillStyle = '#0d1722';
  ctx.font = 'bold 46px "Cairo", "Segoe UI", sans-serif';
  ctx.fillText(priceText, width / 2, priceBoxY + 59);

  // Footer (SKU / Referral / Contact prompt)
  const footerY = 955;
  ctx.fillStyle = '#e8cf8b';
  ctx.font = '600 21px "Cairo", "Segoe UI", sans-serif';
  const footerParts = [
    input.skuOrBarcode ? `Ref: ${input.skuOrBarcode}` : '',
    input.referralCode
      ? `${isEn ? 'Friend Code' : 'كود هات صاحبك'}: ${input.referralCode}`
      : '',
  ].filter(Boolean);
  ctx.fillText(
    footerParts.length > 0
      ? footerParts.join('  |  ')
      : isEn
      ? 'Order via WhatsApp or visit our branch'
      : 'للطلب والاستفسار تواصل معنا عبر واتساب أو نورنا بالفرع',
    width / 2,
    footerY
  );

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });
  const slug = input.title
    .toLowerCase()
    .replace(/[^a-z0-9\u0621-\u064A]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  const filename = `product-card-${slug || 'mido'}.png`;
  const file = new File([blob], filename, { type: 'image/png' });
  const caption = buildProductShareCaption(input);

  return { dataUrl, blob, file, filename, caption };
}

export function buildDirectWhatsAppCaptionUrl(caption: string, settings?: Pick<ShopSettings, 'shopName'>): string {
  const full = settings?.shopName && !caption.includes(settings.shopName)
    ? `${caption}\n— ${settings.shopName}`
    : caption;
  return `https://wa.me/?text=${encodeURIComponent(full)}`;
}

export function buildCustomerProductWhatsAppUrl(phone: string, caption: string): string | null {
  const intlPhone = formatEgyptianWhatsAppPhone(phone);
  if (!intlPhone) return null;
  return `https://wa.me/${intlPhone}?text=${encodeURIComponent(caption)}`;
}
