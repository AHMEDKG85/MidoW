import { useEffect, useMemo, useRef, useState } from 'react';
import { BrowserQRCodeSvgWriter } from '@zxing/browser';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { ExternalLink, Download, Eye, FileDown, Printer, QrCode, Search, Share2, X } from 'lucide-react';
import { renderQrCodeToCanvas } from '../../inventory/lib/barcode';
import type { InventoryData, SheetId } from '../types/inventory';
import {
  buildLensQRPayload,
  canvasToPngBlobSync,
  computeLensQrA4GridPlacements,
  expandLensQrItemsByQty,
  getLensQrCatalogItems,
  getOrderedSheetIds,
  triggerBlobDownload,
} from '../utils/inventoryLogic';

interface QrCatalogViewProps { data: InventoryData }
type QrItem = ReturnType<typeof getLensQrCatalogItems>[number];

type StickerTemplate = 'a4-16' | 'label-40x60' | 'standard' | 'label-50x30' | 'label-38x25';
type PdfExportLayout = 'a4-16' | 'label-40x60';

// Physical label size: 4cm width x 6cm height (40mm x 60mm)
const QR_CARD_WIDTH_MM = 40;
const QR_CARD_HEIGHT_MM = 60;
const QR_CARD_PX_PER_MM = 15; // 600x900px (~381 DPI), exact 4:6 portrait aspect ratio
const QR_CARD_PIXELS_PER_METER = QR_CARD_PX_PER_MM * 1000;
const MAX_SINGLE_PAGES_PER_PDF = 250;
const MAX_A4_STICKERS_PER_PDF = 3200; // 200 full A4 pages (16 stickers/page)

interface ReadyDownloadFile {
  key: string;
  filename: string;
  url: string;
  dataUrl?: string;
  blob: Blob;
  mimeType: 'application/pdf' | 'image/png';
  sizeLabel: string;
  isPdf: boolean;
  printItems: QrItem[];
  printLayout: PdfExportLayout;
}

interface PrintJobState {
  items: QrItem[];
  layout: PdfExportLayout;
}

function buildQrSvgPathData(payload: string): { size: number; path: string } {
  const ecl = payload.length <= 16 ? 'M' : 'L';
  const qr = QRCode.create(payload, { errorCorrectionLevel: ecl });
  const modules = qr.modules.size;
  const quiet = 4;
  const total = modules + quiet * 2;
  const parts: string[] = [];

  for (let r = 0; r < modules; r += 1) {
    let runStart = -1;
    for (let c = 0; c <= modules; c += 1) {
      const dark = c < modules && Boolean(qr.modules.get(r, c));
      if (dark && runStart === -1) {
        runStart = c;
      } else if (!dark && runStart !== -1) {
        const w = c - runStart;
        parts.push(`M${runStart + quiet} ${r + quiet}h${w}v1h-${w}z`);
        runStart = -1;
      }
    }
  }
  return { size: total, path: parts.join('') };
}

function LensQrSvg({ payload, label, className }: { payload: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => buildQrSvgPathData(payload), [payload]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

function formatBytesLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function applyPowerSign(power: string, sign: '+' | '-'): string {
  const clean = power.trim();
  if (!clean) return '';
  if (clean.toLowerCase() === 'plano') return 'plano';
  if (clean.startsWith('+') || clean.startsWith('-')) return clean;
  const num = Number.parseFloat(clean);
  if (Number.isFinite(num) && num === 0) return clean;
  return `${sign}${clean}`;
}

function getSignedLensPowers(item: Pick<QrItem, 'sheetId' | 'sheetName' | 'sph' | 'cyl'>): {
  sph: string;
  cyl: string;
} {
  const name = item.sheetName.trim();
  if (item.sheetId === 'minus' || /\(\s*-\s*\)|-\s*b[.-]?n|\bminus\b|سالب/i.test(name)) {
    return {
      sph: applyPowerSign(item.sph, '-'),
      cyl: applyPowerSign(item.cyl, '-'),
    };
  }
  if (item.sheetId === 'plus' || /\(\s*\+\s*\)|\+\s*b[.-]?n|\bplus\b|موجب/i.test(name)) {
    return {
      sph: applyPowerSign(item.sph, '+'),
      cyl: applyPowerSign(item.cyl, '+'),
    };
  }
  if (item.sheetId === 'mix' || /\bmix\b|مختلط/i.test(name)) {
    return {
      sph: applyPowerSign(item.sph, '+'),
      cyl: applyPowerSign(item.cyl, '-'),
    };
  }
  return {
    sph: item.sph.trim(),
    cyl: item.cyl.trim(),
  };
}

function getSheetTypeLabel(sheetId: SheetId): string {
  if (sheetId === 'minus') return 'سالب';
  if (sheetId === 'plus') return 'موجب';
  if (sheetId === 'mix') return 'Mix / مختلط';
  return 'صفحة إضافية';
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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

function renderLensQrCardToCanvas(
  item: QrItem,
  options?: { includeQr?: boolean; scale?: number },
): HTMLCanvasElement {
  const signed = getSignedLensPowers(item);
  const typeLabel = getSheetTypeLabel(item.sheetId);
  const payload = buildLensQRPayload(item.sheetId, item.sph, item.cyl, item.sheetName);
  const scale = options?.scale ?? 1;
  const includeQr = options?.includeQr ?? true;

  const width = QR_CARD_WIDTH_MM * QR_CARD_PX_PER_MM; // 600px (4 cm logical)
  const height = QR_CARD_HEIGHT_MM * QR_CARD_PX_PER_MM; // 900px (6 cm logical)
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to render QR card canvas');

  ctx.save();
  if (scale !== 1) {
    ctx.scale(scale, scale);
  }

  // Crisp white background matching card view and 4x6 cm thermal stickers
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const cardX = 14;
  const cardY = 14;
  const cardW = width - 28;
  const cardH = height - 28;
  const centerX = width / 2;

  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 22);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  // 1) Sheet Name Title
  ctx.direction = 'ltr';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  let titleSize = 36;
  const maxTitleW = cardW - 44;
  while (titleSize > 20) {
    ctx.font = `700 ${titleSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
    if (ctx.measureText(item.sheetName).width <= maxTitleW) break;
    titleSize -= 2;
  }
  ctx.fillText(item.sheetName, centerX, 46, maxTitleW);

  // 2) Type Subtitle (سالب / موجب / Mix / مختلط / صفحة إضافية)
  ctx.fillStyle = '#1d4ed8';
  ctx.font = '600 25px "Cairo", "Segoe UI", Arial, sans-serif';
  ctx.fillText(typeLabel, centerX, 98, maxTitleW);

  // 3) Side-by-side SPH & CYL boxes (matching dir="ltr" grid)
  const boxTop = 150;
  const boxH = 78;
  const boxGap = 14;
  const innerPadX = 24;
  const boxW = (cardW - innerPadX * 2 - boxGap) / 2;
  const leftBoxX = cardX + innerPadX;
  const rightBoxX = leftBoxX + boxW + boxGap;

  const drawPowerBox = (x: number, label: string, val: string) => {
    drawRoundedRectPath(ctx, x, boxTop, boxW, boxH, 14);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();

    const maxInner = boxW - 20;
    let fontSize = 26;
    let labelFont = `700 ${fontSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
    let valFont = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    ctx.font = labelFont;
    let labelW = ctx.measureText(`${label} `).width;
    ctx.font = valFont;
    let valW = ctx.measureText(val).width;

    while (fontSize > 15 && labelW + valW > maxInner) {
      fontSize -= 2;
      labelFont = `700 ${fontSize}px "Cairo", "Segoe UI", Arial, sans-serif`;
      valFont = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      ctx.font = labelFont;
      labelW = ctx.measureText(`${label} `).width;
      ctx.font = valFont;
      valW = ctx.measureText(val).width;
    }

    const totalW = labelW + valW;
    const startX = x + (boxW - totalW) / 2;
    const midY = boxTop + boxH / 2 + 1;

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = labelFont;
    ctx.fillStyle = '#475569';
    ctx.fillText(`${label} `, startX, midY);

    ctx.font = valFont;
    ctx.fillStyle = '#0f172a';
    ctx.fillText(val, startX + labelW, midY);
  };

  drawPowerBox(leftBoxX, 'SPH:', signed.sph);
  drawPowerBox(rightBoxX, 'CYL:', signed.cyl);

  // 4) Large crisp QR code centered cleanly in lower portion (no stock quantity shown)
  if (includeQr) {
    const qrSize = 480;
    const qrX = Math.round((width - qrSize) / 2);
    const qrY = 292;
    const qrCanvas = document.createElement('canvas');
    renderQrCodeToCanvas(qrCanvas, payload, { size: qrSize, margin: 4 });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);
  }

  ctx.restore();
  return canvas;
}

function drawVectorQrToPdf(
  pdf: jsPDF,
  payload: string,
  xMm: number,
  yMm: number,
  sizeMm: number,
): void {
  const ecl = payload.length <= 16 ? 'M' : 'L';
  const qr = QRCode.create(payload, { errorCorrectionLevel: ecl });
  const modules = qr.modules.size;
  const quiet = 4;
  const cellMm = sizeMm / (modules + quiet * 2);
  const ox = xMm + quiet * cellMm;
  const oy = yMm + quiet * cellMm;

  pdf.setFillColor(255, 255, 255);
  pdf.rect(xMm, yMm, sizeMm, sizeMm, 'F');
  pdf.setFillColor(0, 0, 0);

  for (let r = 0; r < modules; r += 1) {
    let runStart = -1;
    for (let c = 0; c <= modules; c += 1) {
      const dark = c < modules && Boolean(qr.modules.get(r, c));
      if (dark && runStart === -1) {
        runStart = c;
      } else if (!dark && runStart !== -1) {
        pdf.rect(
          ox + runStart * cellMm,
          oy + r * cellMm,
          (c - runStart) * cellMm + 0.01,
          cellMm + 0.01,
          'F',
        );
        runStart = -1;
      }
    }
  }
}

function buildLensQrPdfBlobSync(
  batchItems: QrItem[],
  layoutMode: PdfExportLayout,
): Blob {
  const qrSizeMm = 480 / QR_CARD_PX_PER_MM;
  const qrXMm = ((QR_CARD_WIDTH_MM * QR_CARD_PX_PER_MM - 480) / 2) / QR_CARD_PX_PER_MM;
  const qrYMm = 292 / QR_CARD_PX_PER_MM;

  // Cache each unique lens card background so repeated copies (e.g. 6 pieces) reuse one PDF XObject
  const cardImageCache = new Map<string, { dataUrl: string; alias: string; payload: string }>();
  const getCachedCardAsset = (item: QrItem) => {
    const cached = cardImageCache.get(item.key);
    if (cached) return cached;
    const cardCanvas = renderLensQrCardToCanvas(item, { includeQr: false, scale: 0.75 });
    const asset = {
      dataUrl: cardCanvas.toDataURL('image/jpeg', 0.9),
      alias: `qr_card_${cardImageCache.size}`,
      payload: buildLensQRPayload(item.sheetId, item.sph, item.cyl, item.sheetName),
    };
    cardImageCache.set(item.key, asset);
    return asset;
  };

  if (layoutMode === 'a4-16') {
    const pdf = new jsPDF({
      compress: true,
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
    const grid = computeLensQrA4GridPlacements(batchItems.length);
    const totalPages = Math.max(1, Math.ceil(batchItems.length / grid.perPage));
    for (let p = 1; p < totalPages; p += 1) {
      pdf.addPage('a4', 'portrait');
    }

    for (let i = 0; i < batchItems.length; i += 1) {
      const item = batchItems[i];
      const place = grid.placements[i];
      pdf.setPage(place.pageIndex + 1);

      const asset = getCachedCardAsset(item);
      pdf.addImage(
        asset.dataUrl,
        'JPEG',
        place.xMm,
        place.yMm,
        place.widthMm,
        place.heightMm,
        asset.alias,
      );
      drawVectorQrToPdf(pdf, asset.payload, place.xMm + qrXMm, place.yMm + qrYMm, qrSizeMm);

      // Subtle cut guide outline for scissors/cutter separation
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.15);
      pdf.rect(place.xMm, place.yMm, place.widthMm, place.heightMm);
    }

    const blob = pdf.output('blob');
    if (!(blob instanceof Blob)) {
      throw new Error('تعذر إنشاء ملف PDF بمقاس A4.');
    }
    return blob;
  }

  const pdf = new jsPDF({
    compress: true,
    orientation: 'portrait',
    unit: 'mm',
    format: [QR_CARD_WIDTH_MM, QR_CARD_HEIGHT_MM],
  });

  for (let i = 0; i < batchItems.length; i += 1) {
    const item = batchItems[i];
    if (i > 0) {
      pdf.addPage([QR_CARD_WIDTH_MM, QR_CARD_HEIGHT_MM], 'portrait');
    }
    const asset = getCachedCardAsset(item);
    pdf.addImage(
      asset.dataUrl,
      'JPEG',
      0,
      0,
      QR_CARD_WIDTH_MM,
      QR_CARD_HEIGHT_MM,
      asset.alias,
    );
    drawVectorQrToPdf(pdf, asset.payload, qrXMm, qrYMm, qrSizeMm);
  }

  const blob = pdf.output('blob');
  if (!(blob instanceof Blob)) {
    throw new Error('تعذر إنشاء ملف PDF لهذا الدفعة.');
  }
  return blob;
}

function buildSafeQrFilename(item: QrItem): string {
  return `QR-${item.sheetName}-SPH-${item.sph}-CYL-${item.cyl}`.replace(
    /[^\w\-.\u0600-\u06FF]/g,
    '_',
  );
}

export function QrCatalogView({ data }: QrCatalogViewProps) {
  const [query, setQuery] = useState('');
  const [sheetFilter, setSheetFilter] = useState<SheetId | 'all'>('all');
  const [printTemplate, setPrintTemplate] = useState<StickerTemplate>('a4-16');
  const [downloadError, setDownloadError] = useState('');
  const [readyDownloads, setReadyDownloads] = useState<ReadyDownloadFile[]>([]);
  const [previewFile, setPreviewFile] = useState<ReadyDownloadFile | null>(null);
  const [printJob, setPrintJob] = useState<PrintJobState | null>(null);
  const qrRefs = useRef(new Map<string, HTMLDivElement>());
  const activeBlobUrlsRef = useRef(new Set<string>());
  const readyBannerRef = useRef<HTMLDivElement | null>(null);
  const exportBatchSeqRef = useRef(0);
  const sheets = useMemo(() => getOrderedSheetIds(data), [data]);
  const canNativeShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const isEmbeddedIframe = useMemo(() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  }, []);
  const standaloneHref = typeof window !== 'undefined' ? window.location.href : '#';

  // One QR per stocked measurement, across minus, plus, mix, and custom sheets.
  // Matrix convention is fixed: each row is SPH and each column is CYL.
  const items = useMemo<QrItem[]>(
    () => getLensQrCatalogItems({ sheets: data.sheets, sheetOrder: data.sheetOrder }),
    [data.sheets, data.sheetOrder],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return items.filter((item) => {
      if (sheetFilter !== 'all' && item.sheetId !== sheetFilter) return false;
      if (!needle) return true;
      const signed = getSignedLensPowers(item);
      return `${item.sheetName} ${item.sph} ${item.cyl} ${signed.sph} ${signed.cyl}`
        .toLocaleLowerCase()
        .includes(needle);
    });
  }, [items, query, sheetFilter]);

  useEffect(() => {
    const writer = new BrowserQRCodeSvgWriter();
    for (const item of filtered) {
      const target = qrRefs.current.get(item.key);
      if (!target) continue;
      const payload = buildLensQRPayload(item.sheetId, item.sph, item.cyl, item.sheetName);
      if (target.dataset.generated === payload) continue;
      try {
        const svg = writer.write(payload, 144, 144);
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', `QR ${item.sheetName} — row SPH ${item.sph} — column CYL ${item.cyl}`);
        svg.style.width = '100%';
        svg.style.height = 'auto';
        target.replaceChildren(svg);
        target.dataset.generated = payload;
      } catch {
        target.textContent = 'تعذر إنشاء QR';
      }
    }
  }, [filtered]);

  const setQrRef = (key: string) => (node: HTMLDivElement | null) => {
    if (node) qrRefs.current.set(key, node);
    else qrRefs.current.delete(key);
  };

  useEffect(() => {
    const urls = activeBlobUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clearPrintJob = () => setPrintJob(null);
    window.addEventListener('afterprint', clearPrintJob);
    return () => window.removeEventListener('afterprint', clearPrintJob);
  }, []);

  const triggerBatchPrint = (printItems: QrItem[], layout: PdfExportLayout) => {
    setPrintJob({ items: printItems, layout });
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  const presentReadyBatch = (
    drafts: Array<{
      blob: Blob;
      filename: string;
      isPdf: boolean;
      dataUrl?: string;
      printItems: QrItem[];
      printLayout: PdfExportLayout;
    }>,
  ) => {
    exportBatchSeqRef.current += 1;
    const batchId = exportBatchSeqRef.current;
    const nextUrls = new Set<string>();
    const nextFiles: ReadyDownloadFile[] = drafts.map((draft, idx) => {
      const url = URL.createObjectURL(draft.blob);
      nextUrls.add(url);
      return {
        key: `${batchId}-${idx}-${draft.filename}`,
        filename: draft.filename,
        url,
        dataUrl: draft.dataUrl,
        blob: draft.blob,
        mimeType: draft.isPdf ? 'application/pdf' : 'image/png',
        sizeLabel: formatBytesLabel(draft.blob.size),
        isPdf: draft.isPdf,
        printItems: draft.printItems,
        printLayout: draft.printLayout,
      };
    });

    for (const prevUrl of activeBlobUrlsRef.current) {
      if (!nextUrls.has(prevUrl)) {
        URL.revokeObjectURL(prevUrl);
      }
    }
    activeBlobUrlsRef.current = nextUrls;
    setPreviewFile(null);
    setReadyDownloads(nextFiles);

    window.requestAnimationFrame(() => {
      readyBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const shareReadyFile = async (file: ReadyDownloadFile) => {
    setDownloadError('');
    try {
      const shareFile = new File([file.blob], file.filename, { type: file.mimeType });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: [shareFile] }))
      ) {
        await navigator.share({
          files: [shareFile],
          title: file.filename,
        });
        return;
      }
      setPreviewFile(file);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setPreviewFile(file);
    }
  };

  const downloadQr = (item: QrItem) => {
    setDownloadError('');
    try {
      const canvas = renderLensQrCardToCanvas(item);
      const filename = `${buildSafeQrFilename(item)}-4x6cm.png`;
      const dataUrl = canvas.toDataURL('image/png');
      const blob = canvasToPngBlobSync(canvas, QR_CARD_PIXELS_PER_METER);
      triggerBlobDownload(blob, filename);
      presentReadyBatch([
        {
          blob,
          dataUrl,
          filename,
          isPdf: false,
          printItems: [item],
          printLayout: 'label-40x60',
        },
      ]);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'تعذر تنزيل صورة QR');
    }
  };

  const expandedFiltered = useMemo(() => expandLensQrItemsByQty(filtered), [filtered]);
  const totalStickersCount = expandedFiltered.length;
  const activePdfLayout: PdfExportLayout =
    printTemplate === 'label-40x60' ? 'label-40x60' : 'a4-16';

  const downloadSingleQrPdf = (item: QrItem, copies = 1) => {
    setDownloadError('');
    try {
      const safeCopies = Math.max(1, Math.min(500, Math.trunc(copies)));
      const itemsToExport = Array.from({ length: safeCopies }, () => item);
      const layout: PdfExportLayout = safeCopies > 1 ? activePdfLayout : 'label-40x60';
      const blob = buildLensQrPdfBlobSync(itemsToExport, layout);
      const suffix =
        safeCopies > 1
          ? layout === 'a4-16'
            ? `x${safeCopies}-A4-16up`
            : `x${safeCopies}-4x6cm`
          : '4x6cm';
      const filename = `${buildSafeQrFilename(item)}-${suffix}.pdf`;
      triggerBlobDownload(blob, filename);
      presentReadyBatch([
        {
          blob,
          filename,
          isPdf: true,
          printItems: itemsToExport,
          printLayout: layout,
        },
      ]);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'تعذر تنزيل ملف PDF');
    }
  };

  const downloadAllQrPdf = () => {
    if (expandedFiltered.length === 0) return;
    setDownloadError('');
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      const chunkSize =
        activePdfLayout === 'a4-16' ? MAX_A4_STICKERS_PER_PDF : MAX_SINGLE_PAGES_PER_PDF;
      const totalParts = Math.ceil(expandedFiltered.length / chunkSize);
      const drafts: Array<{
        blob: Blob;
        filename: string;
        isPdf: boolean;
        printItems: QrItem[];
        printLayout: PdfExportLayout;
      }> = [];

      for (let part = 0; part < totalParts; part += 1) {
        const start = part * chunkSize;
        const batch = expandedFiltered.slice(start, start + chunkSize);
        const blob = buildLensQrPdfBlobSync(batch, activePdfLayout);
        const baseName =
          activePdfLayout === 'a4-16'
            ? `lens-qr-all-A4-16up-${dateStr}`
            : `lens-qr-all-4x6cm-${dateStr}`;
        const filename =
          totalParts === 1
            ? `${baseName}.pdf`
            : `${baseName}-part${part + 1}-of-${totalParts}.pdf`;
        if (part === 0) {
          triggerBlobDownload(blob, filename);
        }
        drafts.push({
          blob,
          filename,
          isPdf: true,
          printItems: batch,
          printLayout: activePdfLayout,
        });
      }
      presentReadyBatch(drafts);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء تجهيز ملف PDF لجميع الأكواد. جرّب تصفية صفحة عدسات واحدة.',
      );
    }
  };

  const isCompactLabel = printTemplate !== 'standard';
  const printGridClass =
    printTemplate === 'a4-16'
      ? 'qr-print-a4-16'
      : printTemplate === 'label-40x60'
        ? 'print:grid print:grid-cols-4 print:gap-1.5'
        : printTemplate === 'label-50x30'
          ? 'print:grid print:grid-cols-3 print:gap-1.5'
          : printTemplate === 'label-38x25'
            ? 'print:grid print:grid-cols-4 print:gap-1'
            : 'print:grid-cols-4 print:gap-2';
  const printCardSizeClass =
    printTemplate === 'a4-16' || printTemplate === 'label-40x60'
      ? 'qr-print-label-40x60'
      : printTemplate === 'label-50x30'
        ? 'qr-print-label-50x30'
        : printTemplate === 'label-38x25'
          ? 'qr-print-label-38x25'
          : '';

  return (
    <section className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2"><QrCode className="w-6 h-6 text-blue-600" /> دليل QR للعدسات</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">كود مستقل لكل فردة عدسة (مقاس 4×6 سم، مع ترتيب 16 ملصقًا في كل صفحة A4 أو ملصق منفرد للطباعة الحرارية).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="حجم ملصق الطباعة"
            value={printTemplate}
            onChange={(e) => setPrintTemplate(e.target.value as StickerTemplate)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm"
          >
            <option value="a4-16">صفحة A4 · 16 QR (مقاس 4×6 سم)</option>
            <option value="label-40x60">ملصق حراري 4×6 سم (ملصق/صفحة)</option>
            <option value="standard">بطاقات قياسية (A4)</option>
            <option value="label-50x30">ملصق حراري 50×30 مم</option>
            <option value="label-38x25">ملصق حراري 38×25 مم</option>
          </select>
          <button
            type="button"
            disabled={totalStickersCount === 0}
            onClick={downloadAllQrPdf}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>
              {activePdfLayout === 'a4-16'
                ? `تنزيل جميع QR (A4 16/صفحة · ${totalStickersCount} ملصق)`
                : `تنزيل جميع QR (4×6 سم · ${totalStickersCount} ملصق)`}
            </span>
          </button>
          <button
            type="button"
            disabled={totalStickersCount === 0}
            onClick={() => triggerBatchPrint(expandedFiltered, activePdfLayout)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white text-xs sm:text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
          >
            <Printer className="w-4 h-4" /> طباعة / حفظ PDF
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-3 print:hidden">
        <label className="relative block"><Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث باسم الصفحة أو SPH أو CYL..." className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-3 pr-10 pl-3 outline-none focus:ring-2 focus:ring-blue-500" /></label>
        <select value={sheetFilter} onChange={(e) => setSheetFilter(e.target.value as SheetId | 'all')} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-3"><option value="all">كل صفحات العدسات</option>{sheets.map((id) => <option key={id} value={id}>{data.sheets[id]?.name || id}</option>)}</select>
      </div>

      <div className="flex flex-wrap gap-3 text-sm text-slate-600 dark:text-slate-300 print:hidden">
        <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2">المقاسات المتاحة: <b className="tabular-nums">{filtered.length}</b></span>
        <span className="rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 px-3 py-2">إجمالي الملصقات (بعد تكرار كل فردة): <b className="tabular-nums">{totalStickersCount}</b></span>
        {activePdfLayout === 'a4-16' && totalStickersCount > 0 && (
          <span className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-3 py-2">صفحات A4 (16/صفحة): <b className="tabular-nums">{Math.ceil(totalStickersCount / 16)}</b></span>
        )}
      </div>

      {readyDownloads.length > 0 && (
        <div
          ref={readyBannerRef}
          className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/80 dark:bg-emerald-950/30 px-4 py-3 flex flex-col gap-2 text-xs sm:text-sm print:hidden"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-emerald-800 dark:text-emerald-200">الملف جاهز للتنزيل المباشر:</span>
            {readyDownloads.map((file) => (
              <div key={file.key} className="inline-flex flex-wrap items-center gap-1.5">
                <a
                  href={file.dataUrl || file.url}
                  download={file.filename}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{file.filename} ({file.sizeLabel})</span>
                </a>
                <button
                  type="button"
                  onClick={() => triggerBatchPrint(file.printItems, file.printLayout)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40 px-2.5 py-1.5 font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>حفظ كـ PDF / طباعة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFile(file)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1.5 font-semibold"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>معاينة</span>
                </button>
                {canNativeShareFiles && (
                  <button
                    type="button"
                    onClick={() => void shareReadyFile(file)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 font-semibold"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>حفظ / مشاركة</span>
                  </button>
                )}
              </div>
            ))}
          </div>
          {isEmbeddedIframe && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-900/80 dark:text-emerald-200/80">
              <span>داخل نافذة المعاينة قد يمنع المتصفح تنزيل الملفات مباشرة؛ استخدم «حفظ كـ PDF / طباعة» أو افتح الصفحة في نافذة مستقلة:</span>
              <a
                href={standaloneHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline text-emerald-700 dark:text-emerald-300"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح التطبيق في تبويب مستقل</span>
              </a>
            </div>
          )}
        </div>
      )}

      {downloadError && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs sm:text-sm text-red-700 dark:text-red-300 print:hidden">
          {downloadError}
        </div>
      )}

      {filtered.length ? <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 ${printJob ? 'print:hidden' : printGridClass}`}>
        {filtered.map((item) => {
          const signed = getSignedLensPowers(item);
          return <article key={item.key} className={`print-avoid-break ${printCardSizeClass} rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-col items-center text-center shadow-sm`}>
          <div className={`text-sm font-bold text-slate-900 dark:text-white ${isCompactLabel ? 'print:text-[10px] print:leading-tight' : ''}`}>{item.sheetName}</div>
          <div className={`mt-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 ${printTemplate === 'label-50x30' || printTemplate === 'label-38x25' ? 'print:hidden' : 'print:text-[9px]'}`}>{getSheetTypeLabel(item.sheetId)}</div>
          <div dir="ltr" className={`mt-2 grid w-full grid-cols-2 gap-1.5 text-xs ${isCompactLabel ? 'print:mt-1 print:gap-1 print:text-[9px]' : ''}`} aria-label={`مقاسات العدسة: SPH ${signed.sph} و CYL ${signed.cyl}`}>
            <div className="flex min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 print:bg-slate-50 print:border-slate-300 px-1.5 py-1.5 print:px-1 print:py-0.5">
              <span className="font-bold text-slate-600 dark:text-slate-300 print:text-slate-700">SPH:</span>
              <b className="font-mono tabular-nums text-slate-900 dark:text-white print:text-slate-900">{signed.sph}</b>
            </div>
            <div className="flex min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 print:bg-slate-50 print:border-slate-300 px-1.5 py-1.5 print:px-1 print:py-0.5">
              <span className="font-bold text-slate-600 dark:text-slate-300 print:text-slate-700">CYL:</span>
              <b className="font-mono tabular-nums text-slate-900 dark:text-white print:text-slate-900">{signed.cyl}</b>
            </div>
          </div>
          <div ref={setQrRef(item.key)} className={`w-32 h-32 max-w-full my-2 bg-white p-1 rounded ${printTemplate === 'a4-16' || printTemplate === 'label-40x60' ? 'print:w-28 print:h-28 print:my-1 print:p-0.5' : printTemplate === 'label-50x30' ? 'print:w-16 print:h-16 print:my-0.5 print:p-0' : printTemplate === 'label-38x25' ? 'print:w-12 print:h-12 print:my-0.5 print:p-0' : ''}`} />
          <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 print:hidden">
            <button type="button" onClick={() => downloadQr(item)} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"><Download className="w-3.5 h-3.5" /> تنزيل QR</button>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <button type="button" onClick={() => downloadSingleQrPdf(item, 1)} className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 hover:text-emerald-700"><FileDown className="w-3.5 h-3.5" /> PDF</button>
            {item.qty > 1 && (
              <>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button type="button" onClick={() => downloadSingleQrPdf(item, item.qty)} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700">PDF ×{item.qty}</button>
              </>
            )}
          </div>
        </article>;
        })}
      </div> : <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-slate-500">لا توجد عدسات بكميات متاحة تطابق البحث الحالي.</div>}

      {printJob && (
        <div
          className={`hidden ${
            printJob.layout === 'a4-16'
              ? 'qr-print-a4-16'
              : 'print:grid print:grid-cols-4 print:gap-1.5'
          }`}
        >
          {printJob.items.map((item, idx) => {
            const signed = getSignedLensPowers(item);
            const payload = buildLensQRPayload(item.sheetId, item.sph, item.cyl, item.sheetName);
            return (
              <article
                key={`${item.key}-print-${idx}`}
                className="print-avoid-break qr-print-label-40x60 rounded border border-slate-300 bg-white text-slate-900 flex flex-col items-center text-center"
              >
                <div className="text-[10px] font-bold leading-tight text-slate-900">{item.sheetName}</div>
                <div className="mt-0.5 text-[9px] font-semibold text-blue-700">{getSheetTypeLabel(item.sheetId)}</div>
                <div dir="ltr" className="mt-1 grid w-full grid-cols-2 gap-1 text-[9px]">
                  <div className="flex items-center justify-center gap-0.5 rounded border border-slate-300 bg-slate-50 px-1 py-0.5">
                    <span className="font-bold text-slate-700">SPH:</span>
                    <b className="font-mono tabular-nums text-slate-900">{signed.sph}</b>
                  </div>
                  <div className="flex items-center justify-center gap-0.5 rounded border border-slate-300 bg-slate-50 px-1 py-0.5">
                    <span className="font-bold text-slate-700">CYL:</span>
                    <b className="font-mono tabular-nums text-slate-900">{signed.cyl}</b>
                  </div>
                </div>
                <LensQrSvg
                  payload={payload}
                  label={`QR ${item.sheetName} ${signed.sph} ${signed.cyl}`}
                  className="w-28 h-28 my-1"
                />
              </article>
            );
          })}
        </div>
      )}

      {previewFile && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-6 print:hidden"
          onClick={() => setPreviewFile(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold truncate">{previewFile.filename}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {previewFile.sizeLabel} · {previewFile.printItems.length} ملصق (4×6 سم)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={previewFile.dataUrl || previewFile.url}
                  download={previewFile.filename}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل</span>
                </a>
                <button
                  type="button"
                  onClick={() => triggerBatchPrint(previewFile.printItems, previewFile.printLayout)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>حفظ كـ PDF / طباعة</span>
                </button>
                {canNativeShareFiles && (
                  <button
                    type="button"
                    onClick={() => void shareReadyFile(previewFile)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>مشاركة / حفظ</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="إغلاق المعاينة"
                  onClick={() => setPreviewFile(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-[55vh] bg-slate-100 dark:bg-slate-950 p-4 overflow-auto">
              {previewFile.isPdf ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {previewFile.printItems.slice(0, 16).map((item, idx) => {
                      const signed = getSignedLensPowers(item);
                      const payload = buildLensQRPayload(item.sheetId, item.sph, item.cyl, item.sheetName);
                      return (
                        <div
                          key={`${item.key}-preview-${idx}`}
                          className="rounded-xl border border-slate-200 bg-white p-3 flex flex-col items-center text-center shadow-sm text-slate-900"
                        >
                          <div className="text-xs font-bold">{item.sheetName}</div>
                          <div className="text-[10px] font-semibold text-blue-700">{getSheetTypeLabel(item.sheetId)}</div>
                          <div dir="ltr" className="mt-1.5 grid w-full grid-cols-2 gap-1 text-[10px]">
                            <div className="rounded border border-slate-200 bg-slate-50 px-1 py-1">
                              <span className="font-bold text-slate-600">SPH: </span>
                              <b className="font-mono">{signed.sph}</b>
                            </div>
                            <div className="rounded border border-slate-200 bg-slate-50 px-1 py-1">
                              <span className="font-bold text-slate-600">CYL: </span>
                              <b className="font-mono">{signed.cyl}</b>
                            </div>
                          </div>
                          <LensQrSvg
                            payload={payload}
                            label={`QR ${item.sheetName} ${signed.sph} ${signed.cyl}`}
                            className="w-28 h-28 mt-2"
                          />
                        </div>
                      );
                    })}
                  </div>
                  {previewFile.printItems.length > 16 && (
                    <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                      يتم عرض أول 16 ملصقًا (الصفحة الأولى) من إجمالي {previewFile.printItems.length} ملصقًا. اضغط «حفظ كـ PDF / طباعة» لحفظ جميع الصفحات.
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2">
                  <img
                    src={previewFile.dataUrl || previewFile.url}
                    alt={previewFile.filename}
                    className="max-h-[65vh] w-auto rounded-lg border border-slate-200 shadow-md bg-white"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    على الهاتف يمكنك الضغط مطوّلاً على الصورة لحفظها في الاستوديو مباشرة.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
