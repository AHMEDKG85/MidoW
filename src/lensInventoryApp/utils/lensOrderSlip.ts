import type {
  InventoryData,
  LowStockAlertItem,
  MonthlyFastItem,
  SheetId,
} from '../types/inventory';
import { getSignedLensPowers, normalizeArabicDigits, powerOrder } from './inventory/constants';
import { getOrderedSheetIds } from './inventory/sheets';

export const LENS_ORDER_SLIP_STORAGE_KEY = 'mido_lens_order_manual_items_v1';

export type OrderItemSource = 'finished' | 'low' | 'fast' | 'manual';

export interface LensOrderItem {
  id: string;
  key: string;
  groupTitle: string;
  sheetId?: SheetId;
  sph: string;
  cyl: string;
  qty: number;
  currentQty?: number;
  source: OrderItemSource;
}

export interface OrderSlipFractionEntry {
  item: LensOrderItem;
  topText: string;
  bottomText: string | null;
  qtyLabel: string;
  isPairOrMulti: boolean;
}

export interface OrderSlipGroupLayout {
  groupTitle: string;
  inlineSingles: OrderSlipFractionEntry[];
  multiQtyRows: OrderSlipFractionEntry[];
  singleSphericals: OrderSlipFractionEntry[];
  totalPieces: number;
}

export interface OrderSlipDraft {
  manualItems: LensOrderItem[];
  qtyOverrides: Record<string, number>;
  excludedKeys: string[];
  groupTitleOverrides: Record<string, string>;
  includeFinished: boolean;
  includeLow: boolean;
  includeFast: boolean;
  ruledPaper: boolean;
}

export function createEmptyOrderDraft(): OrderSlipDraft {
  return {
    manualItems: [],
    qtyOverrides: {},
    excludedKeys: [],
    groupTitleOverrides: {},
    includeFinished: true,
    includeLow: false,
    includeFast: false,
    ruledPaper: true,
  };
}

export function loadOrderDraft(): OrderSlipDraft {
  const fallback = createEmptyOrderDraft();
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(LENS_ORDER_SLIP_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<OrderSlipDraft>;
    const manualItems = Array.isArray(parsed.manualItems)
      ? parsed.manualItems.filter(
          (item): item is LensOrderItem =>
            Boolean(item) &&
            typeof item.id === 'string' &&
            typeof item.sph === 'string' &&
            typeof item.groupTitle === 'string' &&
            Number.isFinite(Number(item.qty)) &&
            Number(item.qty) >= 1,
        ).map((item) => ({
          ...item,
          cyl: typeof item.cyl === 'string' ? item.cyl : 'plano',
          qty: Math.max(1, Math.min(200, Math.floor(Number(item.qty) || 1))),
          source: 'manual' as const,
        }))
      : [];
    const qtyOverrides: Record<string, number> = {};
    if (parsed.qtyOverrides && typeof parsed.qtyOverrides === 'object') {
      for (const [k, v] of Object.entries(parsed.qtyOverrides)) {
        const n = Math.floor(Number(v) || 0);
        if (n >= 1 && n <= 200) qtyOverrides[k] = n;
      }
    }
    const groupTitleOverrides: Record<string, string> = {};
    if (parsed.groupTitleOverrides && typeof parsed.groupTitleOverrides === 'object') {
      for (const [k, v] of Object.entries(parsed.groupTitleOverrides)) {
        if (typeof v === 'string' && v.trim()) groupTitleOverrides[k] = v.trim();
      }
    }
    return {
      manualItems,
      qtyOverrides,
      excludedKeys: Array.isArray(parsed.excludedKeys)
        ? parsed.excludedKeys.filter((k): k is string => typeof k === 'string')
        : [],
      groupTitleOverrides,
      includeFinished: typeof parsed.includeFinished === 'boolean' ? parsed.includeFinished : true,
      includeLow: Boolean(parsed.includeLow),
      includeFast: Boolean(parsed.includeFast),
      ruledPaper: typeof parsed.ruledPaper === 'boolean' ? parsed.ruledPaper : true,
    };
  } catch {
    return fallback;
  }
}

export function saveOrderDraft(draft: OrderSlipDraft): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LENS_ORDER_SLIP_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function isPlanoValue(raw: string | undefined | null): boolean {
  if (!raw) return true;
  const clean = normalizeArabicDigits(raw)
    .trim()
    .replace(/[٫,،]/g, '.')
    .toLowerCase();
  if (!clean || clean === 'plano' || clean === 'pl' || clean === '-' || clean === '—' || clean === '0') {
    return true;
  }
  const parsed = Number.parseFloat(clean);
  return Number.isFinite(parsed) && parsed === 0;
}

export function formatCompactSlipPower(raw: string): string {
  const clean = normalizeArabicDigits(raw).trim().replace(/[٫,،]/g, '.');
  if (!clean || isPlanoValue(clean)) return '0.0';
  const sign = clean.startsWith('+') ? '+' : clean.startsWith('-') ? '-' : '';
  const unsigned = clean.replace(/^[+-]/, '');
  const parsed = Number.parseFloat(unsigned);
  if (!Number.isFinite(parsed)) return clean;
  const fixed2 = parsed.toFixed(2);
  // Match classic optical slip notation: +1.0, +2.0, +0.50, +2.75, +1.75
  const formatted = fixed2.endsWith('.00')
    ? `${parsed.toFixed(0)}.0`
    : fixed2.endsWith('0') && fixed2.includes('.')
      ? fixed2
      : fixed2;
  return `${sign}${formatted}`;
}

export function normalizeManualSlipPower(raw: string): string {
  const clean = normalizeArabicDigits(raw).trim().replace(/[٫,،]/g, '.');
  if (isPlanoValue(clean)) return 'plano';
  const sign = clean.startsWith('+') ? '+' : clean.startsWith('-') ? '-' : '';
  const unsigned = clean.replace(/^[+-]/, '');
  const parsed = Number.parseFloat(unsigned);
  if (!Number.isFinite(parsed)) return clean;
  return `${sign}${Math.abs(parsed).toFixed(2)}`;
}

export function formatOrderQtyLabel(qty: number): string {
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (n === 1) return 'فردة';
  if (n === 2) return 'جوز';
  if (n === 4) return 'جوزين';
  if (n % 2 === 0) return `${n / 2} جوز`;
  return `${n} فردة`;
}

export function toSlipFractionEntry(item: LensOrderItem): OrderSlipFractionEntry {
  const sphIsPlano = isPlanoValue(item.sph);
  const cylIsPlano = isPlanoValue(item.cyl);
  const qty = Math.max(1, Math.floor(Number(item.qty) || 1));

  let topText: string;
  let bottomText: string | null;

  if (sphIsPlano && cylIsPlano) {
    topText = '0.0';
    bottomText = null;
  } else if (sphIsPlano && !cylIsPlano) {
    topText = '—';
    bottomText = formatCompactSlipPower(item.cyl);
  } else if (!sphIsPlano && cylIsPlano) {
    topText = formatCompactSlipPower(item.sph);
    bottomText = null;
  } else {
    topText = formatCompactSlipPower(item.sph);
    bottomText = formatCompactSlipPower(item.cyl);
  }

  return {
    item: { ...item, qty },
    topText,
    bottomText,
    qtyLabel: formatOrderQtyLabel(qty),
    isPairOrMulti: qty >= 2,
  };
}

export function buildOrderItemsFromInventory(
  data: InventoryData,
  lowAlerts: LowStockAlertItem[],
  fastDepleting: MonthlyFastItem[],
  draft: OrderSlipDraft,
): LensOrderItem[] {
  const orderedIds = getOrderedSheetIds(data);
  const excludedSet = new Set(draft.excludedKeys);
  const seen = new Set<string>();
  const collected: LensOrderItem[] = [];

  const getGroupTitle = (sheetId: SheetId): string => {
    const override = draft.groupTitleOverrides[sheetId]?.trim();
    if (override) return override;
    return data.sheets[sheetId]?.name?.trim() || sheetId;
  };

  if (draft.includeFinished) {
    for (const fin of data.finished) {
      const sheet = data.sheets[fin.s];
      if (!sheet) continue;
      const currentQty = Math.floor(Number(sheet.q[`${fin.r}|${fin.c}`]) || 0);
      if (currentQty > 0) continue;
      const key = `${fin.s}|${fin.r}|${fin.c}`;
      if (seen.has(key) || excludedSet.has(key)) continue;
      seen.add(key);
      const signed = getSignedLensPowers(fin.s, sheet.name || fin.s, fin.r, fin.c);
      collected.push({
        id: `fin:${key}`,
        key,
        groupTitle: getGroupTitle(fin.s),
        sheetId: fin.s,
        sph: signed.sph,
        cyl: signed.cyl,
        qty: draft.qtyOverrides[key] ?? 1,
        currentQty: 0,
        source: 'finished',
      });
    }
  }

  if (draft.includeLow) {
    for (const alert of lowAlerts) {
      const sheet = data.sheets[alert.sheetId];
      if (!sheet) continue;
      const key = `${alert.sheetId}|${alert.sph}|${alert.cyl}`;
      if (seen.has(key) || excludedSet.has(key)) continue;
      seen.add(key);
      const signed = getSignedLensPowers(alert.sheetId, sheet.name || alert.sheetId, alert.sph, alert.cyl);
      collected.push({
        id: `low:${key}`,
        key,
        groupTitle: getGroupTitle(alert.sheetId),
        sheetId: alert.sheetId,
        sph: signed.sph,
        cyl: signed.cyl,
        qty: draft.qtyOverrides[key] ?? 1,
        currentQty: alert.qty,
        source: 'low',
      });
    }
  }

  if (draft.includeFast) {
    for (const item of fastDepleting) {
      if (item.depletionStatus === 'ok') continue;
      const sheet = data.sheets[item.sheetId];
      if (!sheet) continue;
      const key = `${item.sheetId}|${item.sph}|${item.cyl}`;
      if (seen.has(key) || excludedSet.has(key)) continue;
      seen.add(key);
      const signed = getSignedLensPowers(item.sheetId, sheet.name || item.sheetId, item.sph, item.cyl);
      collected.push({
        id: `fast:${key}`,
        key,
        groupTitle: getGroupTitle(item.sheetId),
        sheetId: item.sheetId,
        sph: signed.sph,
        cyl: signed.cyl,
        qty: draft.qtyOverrides[key] ?? 1,
        currentQty: item.currentQty ?? 0,
        source: 'fast',
      });
    }
  }

  collected.sort((a, b) => {
    const orderA = a.sheetId ? orderedIds.indexOf(a.sheetId) : 999;
    const orderB = b.sheetId ? orderedIds.indexOf(b.sheetId) : 999;
    if (orderA !== orderB) return orderA - orderB;
    const sphDiff = powerOrder(a.sph.replace(/^\+/, '')) - powerOrder(b.sph.replace(/^\+/, ''));
    if (sphDiff !== 0) return sphDiff;
    return powerOrder(a.cyl.replace(/^\+/, '')) - powerOrder(b.cyl.replace(/^\+/, ''));
  });

  // Append user's manually added items (respecting groupTitleOverrides if linked to a sheet)
  for (const manual of draft.manualItems) {
    const groupTitle = manual.sheetId
      ? draft.groupTitleOverrides[manual.sheetId]?.trim() || manual.groupTitle
      : manual.groupTitle;
    collected.push({
      ...manual,
      groupTitle,
      qty: draft.qtyOverrides[manual.key] ?? manual.qty,
    });
  }

  return collected;
}

export function groupOrderItemsForSlip(items: LensOrderItem[]): OrderSlipGroupLayout[] {
  const groupMap = new Map<string, LensOrderItem[]>();
  for (const item of items) {
    if (item.qty <= 0) continue;
    const title = item.groupTitle.trim() || 'طلب عدسات';
    const list = groupMap.get(title) || [];
    list.push(item);
    groupMap.set(title, list);
  }

  const layouts: OrderSlipGroupLayout[] = [];
  for (const [groupTitle, list] of groupMap.entries()) {
    const inlineSingles: OrderSlipFractionEntry[] = [];
    const multiQtyRows: OrderSlipFractionEntry[] = [];
    const singleSphericals: OrderSlipFractionEntry[] = [];
    let totalPieces = 0;

    for (const item of list) {
      const entry = toSlipFractionEntry(item);
      totalPieces += entry.item.qty;
      if (entry.isPairOrMulti) {
        multiQtyRows.push(entry);
      } else if (entry.bottomText !== null) {
        inlineSingles.push(entry);
      } else {
        singleSphericals.push(entry);
      }
    }

    layouts.push({
      groupTitle,
      inlineSingles,
      multiQtyRows,
      singleSphericals,
      totalPieces,
    });
  }

  return layouts;
}

export function formatOrderSlipText(groups: OrderSlipGroupLayout[]): string {
  if (groups.length === 0) return '';
  const blocks: string[] = [];

  for (const group of groups) {
    const lines: string[] = [group.groupTitle];
    if (group.inlineSingles.length > 0) {
      const row = group.inlineSingles
        .map((e) => (e.bottomText ? `${e.topText}/${e.bottomText}` : e.topText))
        .join('  /  ');
      lines.push(row);
    }
    for (const entry of group.multiQtyRows) {
      const power = entry.bottomText ? `${entry.topText}/${entry.bottomText}` : entry.topText;
      lines.push(`${power}   ${entry.qtyLabel}`);
    }
    for (const entry of group.singleSphericals) {
      lines.push(`${entry.topText}   ${entry.qtyLabel}`);
    }
    blocks.push(lines.join('\n'));
  }

  return blocks.join('\n\n');
}

function drawFractionCanvas(
  ctx: CanvasRenderingContext2D,
  entry: OrderSlipFractionEntry,
  centerX: number,
  centerY: number,
  inkColor: string,
  fontSize: number,
): number {
  ctx.save();
  ctx.fillStyle = inkColor;
  ctx.strokeStyle = inkColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Courier New", monospace`;

  if (entry.bottomText === null) {
    const width = Math.max(fontSize * 2.2, ctx.measureText(entry.topText).width + 10);
    ctx.fillText(entry.topText, centerX, centerY);
    ctx.restore();
    return width;
  }

  const topW = ctx.measureText(entry.topText).width;
  const botW = ctx.measureText(entry.bottomText).width;
  const barWidth = Math.max(topW, botW, fontSize * 1.9) + 14;
  const halfGap = Math.round(fontSize * 0.62);

  ctx.fillText(entry.topText, centerX, centerY - halfGap);
  ctx.lineWidth = Math.max(2.2, fontSize * 0.085);
  ctx.beginPath();
  ctx.moveTo(centerX - barWidth / 2, centerY);
  ctx.lineTo(centerX + barWidth / 2, centerY);
  ctx.stroke();
  ctx.fillText(entry.bottomText, centerX, centerY + halfGap);
  ctx.restore();
  return barWidth;
}

export function renderOrderSlipToCanvas(
  groups: OrderSlipGroupLayout[],
  options: {
    ruledPaper?: boolean;
    perInlineRow?: number;
    signature?: { enabled: boolean; signerName?: string; image?: HTMLImageElement | null };
  } = {},
): HTMLCanvasElement {
  const ruledPaper = options.ruledPaper ?? true;
  const perInlineRow = Math.max(2, Math.min(5, options.perInlineRow ?? 3));
  const signature = options.signature;

  const scale = 2;
  const logicalWidth = 640;
  const paddingX = 52;
  const topPad = 48;
  const bottomPad = 48;
  const inkColor = '#1e3a8a'; // classic dark-blue ballpoint look, razor-sharp legibility
  const ruleColor = '#cbd5e1';
  const titleFontSize = 36;
  const powerFontSize = 27;
  const qtyFontSize = 30;
  const inlineRowHeight = 98;
  const singleRowHeight = 92;
  const sphRowHeight = 72;
  const titleHeight = 74;
  const groupGap = 42;
  const signatureBlockHeight = signature?.enabled ? 98 : 0;

  // Measure total height first
  let logicalHeight = topPad + bottomPad + signatureBlockHeight;
  groups.forEach((group, gIdx) => {
    logicalHeight += titleHeight;
    if (group.inlineSingles.length > 0) {
      const numRows = Math.ceil(group.inlineSingles.length / perInlineRow);
      logicalHeight += numRows * inlineRowHeight;
    }
    logicalHeight += group.multiQtyRows.length * singleRowHeight;
    logicalHeight += group.singleSphericals.length * sphRowHeight;
    if (gIdx < groups.length - 1) logicalHeight += groupGap;
  });
  logicalHeight = Math.max(360, logicalHeight);

  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(scale, scale);

  // Pure white paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  // Subtle horizontal notebook rules (optional)
  if (ruledPaper) {
    ctx.strokeStyle = ruleColor;
    ctx.lineWidth = 1;
    for (let y = 34; y < logicalHeight - 16; y += 34) {
      ctx.beginPath();
      ctx.moveTo(20, y);
      ctx.lineTo(logicalWidth - 20, y);
      ctx.stroke();
    }
  }

  let cursorY = topPad;

  groups.forEach((group, gIdx) => {
    // Centered underlined group title (e.g. "بلوكت")
    ctx.save();
    ctx.fillStyle = inkColor;
    ctx.strokeStyle = inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.font = `700 ${titleFontSize}px "Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif`;
    const titleY = cursorY + titleHeight * 0.42;
    ctx.fillText(group.groupTitle, logicalWidth / 2, titleY);
    const titleW = Math.min(logicalWidth - paddingX * 2, ctx.measureText(group.groupTitle).width + 24);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(logicalWidth / 2 - titleW / 2, titleY + 26);
    ctx.lineTo(logicalWidth / 2 + titleW / 2, titleY + 26);
    ctx.stroke();
    ctx.restore();
    cursorY += titleHeight;

    // Inline single-piece fractions separated by '/'
    if (group.inlineSingles.length > 0) {
      for (let i = 0; i < group.inlineSingles.length; i += perInlineRow) {
        const chunk = group.inlineSingles.slice(i, i + perInlineRow);
        const rowCenterY = cursorY + inlineRowHeight / 2;
        const innerWidth = logicalWidth - paddingX * 2;
        const slotWidth = innerWidth / chunk.length;

        chunk.forEach((entry, idx) => {
          const cx = paddingX + slotWidth * idx + slotWidth / 2;
          drawFractionCanvas(ctx, entry, cx, rowCenterY, inkColor, powerFontSize);
          if (idx < chunk.length - 1) {
            const slashX = paddingX + slotWidth * (idx + 1);
            ctx.save();
            ctx.strokeStyle = inkColor;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(slashX + 10, rowCenterY - 28);
            ctx.lineTo(slashX - 10, rowCenterY + 28);
            ctx.stroke();
            ctx.restore();
          }
        });
        cursorY += inlineRowHeight;
      }
    }

    // Multi-quantity rows (جوز, جوزين, 3 جوز, ...) with double underline
    for (const entry of group.multiQtyRows) {
      const rowCenterY = cursorY + singleRowHeight / 2;
      drawFractionCanvas(ctx, entry, paddingX + 95, rowCenterY, inkColor, powerFontSize);

      ctx.save();
      ctx.fillStyle = inkColor;
      ctx.strokeStyle = inkColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      ctx.font = `700 ${qtyFontSize}px "Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif`;
      const labelX = logicalWidth - paddingX - 12;
      ctx.fillText(entry.qtyLabel, labelX, rowCenterY);
      const labelW = ctx.measureText(entry.qtyLabel).width + 20;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(labelX - labelW, rowCenterY + 20);
      ctx.lineTo(labelX + 4, rowCenterY + 20);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(labelX - labelW + 4, rowCenterY + 27);
      ctx.lineTo(labelX + 8, rowCenterY + 27);
      ctx.stroke();
      ctx.restore();

      cursorY += singleRowHeight;
    }

    // Single spherical rows (+2.0   فردة)
    for (const entry of group.singleSphericals) {
      const rowCenterY = cursorY + sphRowHeight / 2;
      drawFractionCanvas(ctx, entry, paddingX + 95, rowCenterY, inkColor, powerFontSize);

      ctx.save();
      ctx.fillStyle = inkColor;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      ctx.font = `700 ${qtyFontSize}px "Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif`;
      ctx.fillText(entry.qtyLabel, logicalWidth - paddingX - 12, rowCenterY);
      ctx.restore();

      cursorY += sphRowHeight;
    }

    if (gIdx < groups.length - 1) {
      cursorY += groupGap;
    }
  });

  if (signature?.enabled) {
    const sigTop = cursorY + 20;
    ctx.save();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(paddingX, sigTop);
    ctx.lineTo(logicalWidth - paddingX, sigTop);
    ctx.stroke();
    ctx.restore();

    const rowMidY = sigTop + 44;
    ctx.save();
    ctx.fillStyle = inkColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.font = '700 20px "Cairo", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(
      signature.signerName ? `التوقيع: ${signature.signerName}` : 'التوقيع:',
      logicalWidth - paddingX,
      rowMidY,
    );
    ctx.restore();

    if (signature.image && signature.image.naturalWidth > 0) {
      const maxW = 195;
      const maxH = 62;
      const ratio = Math.min(maxW / signature.image.naturalWidth, maxH / signature.image.naturalHeight);
      const drawW = signature.image.naturalWidth * ratio;
      const drawH = signature.image.naturalHeight * ratio;
      ctx.drawImage(signature.image, paddingX, rowMidY - drawH / 2, drawW, drawH);
    }
  }

  return canvas;
}
