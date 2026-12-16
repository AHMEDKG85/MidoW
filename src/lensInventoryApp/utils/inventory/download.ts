export function triggerBlobDownload(blob: Blob, filename: string): string {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return '';
  if (!(blob instanceof Blob)) {
    throw new Error('تعذر تجهيز الملف للتنزيل (بيانات الملف غير صالحة).');
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
  }, 1000);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
  return url;
}

export function triggerDataUrlDownload(dataUrl: string, filename: string): void {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
  }, 1000);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function injectPngPhysBytes(buf: Uint8Array, pixelsPerMeter: number): Uint8Array<ArrayBuffer> {
  const copyToArrayBuffer = (src: Uint8Array): Uint8Array<ArrayBuffer> => {
    const ab = new ArrayBuffer(src.byteLength);
    const out = new Uint8Array(ab);
    out.set(src);
    return out;
  };
  if (!Number.isFinite(pixelsPerMeter) || pixelsPerMeter <= 0) {
    return copyToArrayBuffer(buf);
  }
  // Standard PNG signature (8 bytes) + IHDR chunk (4 len + 4 'IHDR' + 13 data + 4 crc = 25 bytes) => insert at offset 33
  if (
    buf.length < 33 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    return copyToArrayBuffer(buf);
  }
  const ihdrEnd = 33;
  // Skip if pHYs is already present right after IHDR
  if (
    buf.length >= ihdrEnd + 8 &&
    buf[ihdrEnd + 4] === 0x70 &&
    buf[ihdrEnd + 5] === 0x48 &&
    buf[ihdrEnd + 6] === 0x59 &&
    buf[ihdrEnd + 7] === 0x73
  ) {
    return copyToArrayBuffer(buf);
  }

  const ppm = Math.round(pixelsPerMeter);
  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false); // chunk data length
  chunk[4] = 0x70; // p
  chunk[5] = 0x48; // H
  chunk[6] = 0x59; // Y
  chunk[7] = 0x73; // s
  view.setUint32(8, ppm, false); // X pixels per unit
  view.setUint32(12, ppm, false); // Y pixels per unit
  chunk[16] = 1; // unit = meter
  const crc = crc32Bytes(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);

  const ab = new ArrayBuffer(buf.length + chunk.length);
  const out = new Uint8Array(ab);
  out.set(buf.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(buf.subarray(ihdrEnd), ihdrEnd + chunk.length);
  return out;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array<ArrayBuffer> {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const ab = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(ab);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function canvasToPngBlobSync(
  canvas: HTMLCanvasElement,
  pixelsPerMeter?: number,
): Blob {
  const dataUrl = canvas.toDataURL('image/png');
  const rawBytes = dataUrlToUint8Array(dataUrl);
  const finalBytes = pixelsPerMeter ? injectPngPhysBytes(rawBytes, pixelsPerMeter) : rawBytes;
  return new Blob([finalBytes], { type: 'image/png' });
}

export function downloadCanvasAsPng(
  canvas: HTMLCanvasElement,
  filename: string,
  options?: { pixelsPerMeter?: number },
): Promise<void> {
  try {
    const blob = canvasToPngBlobSync(canvas, options?.pixelsPerMeter);
    triggerBlobDownload(blob, filename);
    return Promise.resolve();
  } catch {
    triggerDataUrlDownload(canvas.toDataURL('image/png'), filename);
    return Promise.resolve();
  }
}
