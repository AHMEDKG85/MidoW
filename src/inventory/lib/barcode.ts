import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

export function formatBarcodeFromCounter(counter: number): string {
  const safe = Math.max(1, Math.trunc(counter));
  return `MO${String(safe).padStart(8, '0')}`;
}

export function sanitizeBarcodeValue(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 64);
}

/** Natural numeric comparison so MO00000002 < MO00000010 and MO2 < MO10. */
export function compareBarcodeCodes(a: string, b: string): number {
  const cleanA = String(a || '').trim().toUpperCase();
  const cleanB = String(b || '').trim().toUpperCase();
  if (!cleanA && !cleanB) return 0;
  if (!cleanA) return 1;
  if (!cleanB) return -1;
  return cleanA.localeCompare(cleanB, 'en', { numeric: true, sensitivity: 'base' });
}

export function allocateUniqueBarcodes(params: {
  count: number;
  existingBarcodes: Set<string>;
  startCounter: number;
  requestedCodes?: Array<string | undefined>;
  reuseGaps?: boolean;
}): { codes: string[]; nextCounter: number } {
  const used = new Set(Array.from(params.existingBarcodes).map((c) => c.toUpperCase()));
  const baseStartCounter = Math.max(1, Math.trunc(params.startCounter));
  let cursor = params.reuseGaps ? 1 : baseStartCounter;
  const codes: string[] = [];

  for (let i = 0; i < params.count; i++) {
    const requested = params.requestedCodes?.[i]
      ? sanitizeBarcodeValue(params.requestedCodes[i]!)
      : '';
    if (requested && requested.length >= 3 && !used.has(requested)) {
      used.add(requested);
      codes.push(requested);
      continue;
    }

    let candidate = formatBarcodeFromCounter(cursor);
    while (used.has(candidate)) {
      cursor += 1;
      candidate = formatBarcodeFromCounter(cursor);
    }
    used.add(candidate);
    codes.push(candidate);
    cursor += 1;
  }

  return { codes, nextCounter: Math.max(baseStartCounter, cursor) };
}

export function renderCode128ToCanvas(
  canvas: HTMLCanvasElement,
  value: string,
  options?: { width?: number; height?: number; margin?: number; displayValue?: boolean }
): void {
  const clean = sanitizeBarcodeValue(value) || 'MO00000001';
  JsBarcode(canvas, clean, {
    format: 'CODE128',
    lineColor: '#0f172a',
    background: '#ffffff',
    width: options?.width ?? 2,
    height: options?.height ?? 56,
    margin: options?.margin ?? 4,
    displayValue: options?.displayValue ?? false,
  });
}

export function renderCode128DataUrl(
  value: string,
  options?: { width?: number; height?: number; margin?: number }
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  renderCode128ToCanvas(canvas, value, options);
  return canvas.toDataURL('image/png');
}


/** Render a real QR code that encodes the existing inventory barcode value. */
export function renderQrCodeToCanvas(
  canvas: HTMLCanvasElement,
  value: string,
  options?: {
    size?: number;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
    background?: string;
  }
): void {
  const clean = String(value || '').trim();
  if (!clean) throw new Error('A product code is required to generate its QR code');

  // Keep modules as large and easy to focus on as possible:
  // 'M' fits up to 20 alphanumeric chars in a crisp 21x21 Version-1 grid;
  // for longer codes, step to 'L' to avoid jumping to dense higher-version grids.
  const ecl = options?.errorCorrectionLevel ?? (clean.length <= 16 ? 'M' : 'L');
  const qr = QRCode.create(clean, { errorCorrectionLevel: ecl });
  // ISO/IEC 18004 recommends 4 modules of white quiet zone so camera finders lock reliably.
  const quietZone = Math.max(3, Math.trunc(options?.margin ?? 4));
  const size = Math.max(64, Math.trunc(options?.size ?? 160));
  const moduleCount = qr.modules.size + quietZone * 2;
  const scale = Math.max(1, Math.floor(size / moduleCount));
  const renderedSize = moduleCount * scale;
  const offset = Math.floor((size - renderedSize) / 2);

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create QR canvas context');

  ctx.imageSmoothingEnabled = false;
  const bg = options?.background ?? '#ffffff';
  if (bg === 'transparent') {
    ctx.clearRect(0, 0, size, size);
  } else {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
  }
  ctx.fillStyle = '#000000';
  for (let row = 0; row < qr.modules.size; row++) {
    for (let col = 0; col < qr.modules.size; col++) {
      if (qr.modules.get(row, col)) {
        ctx.fillRect(
          offset + (col + quietZone) * scale,
          offset + (row + quietZone) * scale,
          scale,
          scale
        );
      }
    }
  }
}
