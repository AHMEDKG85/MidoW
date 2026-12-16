import { LensInventorySnapshot } from '../types/optics';
import { detectSheetPolarity, normalizeLensPowerValue } from './optics';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export interface ResolvedScannedLens {
  source: 'barcode' | 'qr-json' | 'qr-url' | 'text';
  sheetId: string;
  sheetName: string;
  sph: string;
  cyl: string;
  axis: string;
  displayLabel: string;
  qty: number | null;
}

function normalizeScanDigits(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[٫،]/g, '.')
    .replace(/\s+/g, ' ')
    .slice(0, 256);
}

function normalizePowerToken(raw: string): {
  magnitude: string;
  sign: '+' | '-' | '';
  isValid: boolean;
} {
  const clean = normalizeScanDigits(raw).replace(/,/g, '.');
  if (!clean) return { magnitude: '', sign: '', isValid: false };
  const lower = clean.toLowerCase();
  if (
    lower === 'plano' ||
    lower === 'pl' ||
    lower === '0' ||
    lower === '0.0' ||
    lower === '0.00' ||
    lower === '+0' ||
    lower === '-0' ||
    lower === '+0.00' ||
    lower === '-0.00'
  ) {
    return { magnitude: 'plano', sign: '', isValid: true };
  }
  const explicitSign = clean.startsWith('+') ? '+' : clean.startsWith('-') ? '-' : '';
  const num = Number.parseFloat(clean);
  if (!Number.isFinite(num)) {
    return { magnitude: '', sign: '', isValid: false };
  }
  if (Math.abs(num) < 1e-6) {
    return { magnitude: 'plano', sign: '', isValid: true };
  }
  return {
    magnitude: Math.abs(num).toFixed(2),
    sign: explicitSign || (num < 0 ? '-' : ''),
    isValid: true,
  };
}

function findSheetMatch(
  inventory: LensInventorySnapshot | null,
  hint: string
): { sheetId: string; sheetName: string } | null {
  if (!inventory) return null;
  const cleanHint = hint.trim().toLowerCase();
  if (!cleanHint) return null;

  for (const id of inventory.sheetOrder) {
    const sheet = inventory.sheets[id];
    if (!sheet) continue;
    if (id.toLowerCase() === cleanHint || sheet.name.trim().toLowerCase() === cleanHint) {
      return { sheetId: id, sheetName: sheet.name };
    }
  }

  const byLen = inventory.sheetOrder
    .map((id) => ({ id, name: inventory.sheets[id]?.name?.trim() || '' }))
    .filter((x) => x.name.length >= 2)
    .sort((a, b) => b.name.length - a.name.length);

  for (const entry of byLen) {
    if (cleanHint.includes(entry.name.toLowerCase())) {
      return { sheetId: entry.id, sheetName: entry.name };
    }
  }

  return null;
}

function inferSheetFallback(
  hintText: string,
  sphSign: '+' | '-' | '',
  cylSign: '+' | '-' | '',
  inventory: LensInventorySnapshot | null
): { sheetId: string; sheetName: string } {
  const fromHint = findSheetMatch(inventory, hintText);
  if (fromHint) return fromHint;

  const lower = hintText.toLowerCase();
  let id = 'minus';
  if (/\bmix\b/.test(lower)) id = 'mix';
  else if (/\(\+\)|\+\s*b-?n|\bplus\b/.test(lower)) id = 'plus';
  else if (/\(-\)|-\s*b-?n|\bminus\b/.test(lower)) id = 'minus';
  else if (sphSign && cylSign && sphSign !== cylSign) id = 'mix';
  else if (sphSign === '+') id = 'plus';
  else if (sphSign === '-') id = 'minus';

  const invSheet = inventory?.sheets[id];
  if (invSheet) return { sheetId: id, sheetName: invSheet.name };

  const defaultNames: Record<string, string> = {
    minus: '(-) B-N',
    plus: '(+) B-N',
    mix: 'Mix',
  };
  return {
    sheetId: id,
    sheetName: hintText.trim() || defaultNames[id] || id,
  };
}

function formatRxPair(params: {
  sheetId: string;
  sheetName: string;
  sphMag: string;
  cylMag: string;
  sphSign?: '+' | '-' | '';
  cylSign?: '+' | '-' | '';
  axis?: string;
}): { sph: string; cyl: string; axis: string } {
  const polarity = detectSheetPolarity(params.sheetId, params.sheetName);

  const formatSingle = (mag: string, sign: '+' | '-' | ''): string => {
    if (!mag || mag === 'plano') return '0.00';
    return sign ? `${sign}${mag}` : mag;
  };

  let resolvedSphSign: '+' | '-' | '' = params.sphSign || '';
  let resolvedCylSign: '+' | '-' | '' = params.cylSign || '';

  if (polarity === 'minus') {
    resolvedSphSign = '-';
    resolvedCylSign = '-';
  } else if (polarity === 'plus') {
    resolvedSphSign = '+';
    resolvedCylSign = '+';
  } else if (polarity === 'mix') {
    if (!resolvedSphSign && !resolvedCylSign) {
      resolvedSphSign = '+';
      resolvedCylSign = '-';
    } else if (resolvedSphSign && !resolvedCylSign) {
      resolvedCylSign = resolvedSphSign === '+' ? '-' : '+';
    } else if (!resolvedSphSign && resolvedCylSign) {
      resolvedSphSign = resolvedCylSign === '+' ? '-' : '+';
    }
  }

  const sph = formatSingle(params.sphMag, resolvedSphSign);
  const cyl = params.cylMag === 'plano' || !params.cylMag ? '' : formatSingle(params.cylMag, resolvedCylSign);

  const axisNum = params.axis ? Number.parseInt(params.axis, 10) : Number.NaN;
  const axis =
    Number.isFinite(axisNum) && axisNum >= 0 && axisNum <= 180
      ? String(axisNum)
      : '';

  return { sph, cyl, axis };
}

function getFieldCI(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) {
      return obj[key];
    }
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of keys) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null) return val;
  }
  return undefined;
}

function lookupCellQty(
  inventory: LensInventorySnapshot | null,
  sheetId: string,
  sphMag: string,
  cylMag: string
): number | null {
  if (!inventory) return null;
  const sheet = inventory.sheets[sheetId];
  if (!sheet) return null;
  const key = `${sphMag}|${cylMag}`;
  const val = sheet.q[key];
  return Number.isFinite(Number(val)) ? Math.max(0, Math.floor(Number(val))) : 0;
}

function buildResolvedLens(params: {
  source: ResolvedScannedLens['source'];
  sheetId: string;
  sheetName: string;
  sphMag: string;
  cylMag: string;
  sphSign?: '+' | '-' | '';
  cylSign?: '+' | '-' | '';
  axis?: string;
  inventory: LensInventorySnapshot | null;
}): ResolvedScannedLens {
  const { sph, cyl, axis } = formatRxPair(params);
  const qty = lookupCellQty(params.inventory, params.sheetId, params.sphMag, params.cylMag);
  const cylPart = cyl ? ` / ${cyl}` : '';
  const axPart = axis ? ` ×${axis}` : '';
  return {
    source: params.source,
    sheetId: params.sheetId,
    sheetName: params.sheetName,
    sph,
    cyl,
    axis,
    displayLabel: `${params.sheetName} (${sph}${cylPart}${axPart})`,
    qty,
  };
}

export function resolveScannedLensCode(
  rawCode: string,
  inventory: LensInventorySnapshot | null
): ResolvedScannedLens | null {
  const code = normalizeScanDigits(rawCode);
  if (!code) return null;

  // 1. Check linked barcode mappings in inventory snapshot (case-insensitive fallback)
  if (inventory?.barcodes) {
    const directMapped = inventory.barcodes[code];
    const ciMapped =
      directMapped ||
      Object.values(inventory.barcodes).find(
        (b) => b.code.trim().toLowerCase() === code.toLowerCase()
      );
    if (ciMapped) {
      const sheet = inventory.sheets[ciMapped.sheetId];
      const sheetName = sheet?.name || ciMapped.sheetId;
      const sphTok = normalizePowerToken(ciMapped.sph);
      const cylTok = normalizePowerToken(ciMapped.cyl || 'plano');
      if (sphTok.isValid && cylTok.isValid) {
        return buildResolvedLens({
          source: 'barcode',
          sheetId: ciMapped.sheetId,
          sheetName,
          sphMag: sphTok.magnitude,
          cylMag: cylTok.magnitude,
          sphSign: sphTok.sign,
          cylSign: cylTok.sign,
          inventory,
        });
      }
    }
  }

  // 2. JSON QR payload from lens inventory QrCatalogView: {"s":"minus","r":"1.25","c":"0.50","name":"(-) B-N",...}
  if (code.startsWith('{') && code.endsWith('}')) {
    try {
      const parsed = JSON.parse(code) as Record<string, unknown>;
      const rawSheet = String(
        getFieldCI(parsed, ['s', 'sheetId', 'sheet', 'type']) ?? ''
      ).trim();
      const rawName = String(getFieldCI(parsed, ['name', 'sheetName', 'lens']) ?? '').trim();
      const rawSph = String(getFieldCI(parsed, ['r', 'sph']) ?? '').trim();
      const rawCyl = String(getFieldCI(parsed, ['c', 'cyl']) ?? 'plano').trim();
      const rawAxis = String(getFieldCI(parsed, ['a', 'ax', 'axis']) ?? '').trim();

      const sphTok = normalizePowerToken(rawSph);
      const cylTok = normalizePowerToken(rawCyl || 'plano');

      if (sphTok.isValid && cylTok.isValid) {
        const matchedSheet =
          findSheetMatch(inventory, rawSheet) ||
          findSheetMatch(inventory, rawName) ||
          (rawSheet
            ? { sheetId: rawSheet, sheetName: rawName || rawSheet }
            : inferSheetFallback(rawName, sphTok.sign, cylTok.sign, inventory));

        return buildResolvedLens({
          source: 'qr-json',
          sheetId: matchedSheet.sheetId,
          sheetName: matchedSheet.sheetName,
          sphMag: sphTok.magnitude,
          cylMag: cylTok.magnitude,
          sphSign: sphTok.sign,
          cylSign: cylTok.sign,
          axis: rawAxis,
          inventory,
        });
      }
    } catch {
      // fall through to URL / text formats
    }
  }

  // 3. URL query string QR payload (?s=minus&r=1.25&c=0.50 or ?sph=-1.25&cyl=-0.50)
  if (/[?&](s|sheet|sheetid|r|sph)=/i.test(code)) {
    try {
      const qIndex = code.indexOf('?');
      const params = new URLSearchParams(qIndex >= 0 ? code.slice(qIndex + 1) : code);
      const getParamCI = (names: string[]): string => {
        for (const [k, v] of params.entries()) {
          if (names.includes(k.toLowerCase())) return v.trim();
        }
        return '';
      };
      const rawSheet = getParamCI(['s', 'sheetid', 'sheet']);
      const rawName = getParamCI(['name', 'lens']);
      const rawSph = getParamCI(['r', 'sph']);
      const rawCyl = getParamCI(['c', 'cyl']) || 'plano';
      const rawAxis = getParamCI(['a', 'ax', 'axis']);
      const sphTok = normalizePowerToken(rawSph);
      const cylTok = normalizePowerToken(rawCyl);
      if (sphTok.isValid && cylTok.isValid) {
        const matchedSheet =
          findSheetMatch(inventory, rawSheet) ||
          findSheetMatch(inventory, rawName) ||
          (rawSheet
            ? { sheetId: rawSheet, sheetName: rawName || rawSheet }
            : inferSheetFallback(rawName, sphTok.sign, cylTok.sign, inventory));
        return buildResolvedLens({
          source: 'qr-url',
          sheetId: matchedSheet.sheetId,
          sheetName: matchedSheet.sheetName,
          sphMag: sphTok.magnitude,
          cylMag: cylTok.magnitude,
          sphSign: sphTok.sign,
          cylSign: cylTok.sign,
          axis: rawAxis,
          inventory,
        });
      }
    } catch {
      // fall through
    }
  }

  // 4. Keyed text: "SPH -1.25 CYL -0.50 AX 90"
  const sphMatch = code.match(/\bsph\s*[:=-]?\s*([+-]?(?:plano|pl|\d+(?:\.\d{1,2})?))/i);
  if (sphMatch) {
    const rawSph = sphMatch[1];
    const cylMatch = code.match(/\bcyl\s*[:=-]?\s*([+-]?(?:plano|pl|\d+(?:\.\d{1,2})?))/i);
    const axisMatch = code.match(/\b(?:ax|axis)\s*[:=-]?\s*(\d{1,3})/i);
    const sphTok = normalizePowerToken(rawSph);
    const cylTok = normalizePowerToken(cylMatch ? cylMatch[1] : 'plano');
    if (sphTok.isValid && cylTok.isValid) {
      const matchedSheet = inferSheetFallback(code, sphTok.sign, cylTok.sign, inventory);
      return buildResolvedLens({
        source: 'text',
        sheetId: matchedSheet.sheetId,
        sheetName: matchedSheet.sheetName,
        sphMag: sphTok.magnitude,
        cylMag: cylTok.magnitude,
        sphSign: sphTok.sign,
        cylSign: cylTok.sign,
        axis: axisMatch?.[1] || '',
        inventory,
      });
    }
  }

  // 5. Prefix/sheet + power tokens: "(-) B-N 1.25 0.50" or "Mix 0.50 / 0.25"
  const sheetFromPrefix = findSheetMatch(inventory, code);
  const looksLikePower =
    /\bplano\b/i.test(code) ||
    /\./.test(code) ||
    /\bmix\b/i.test(code) ||
    /b-?n/i.test(code) ||
    Boolean(sheetFromPrefix);

  if (!looksLikePower) return null;

  let cleaned = code;
  if (sheetFromPrefix) {
    const escaped = sheetFromPrefix.sheetName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), ' ');
  }
  cleaned = cleaned
    .replace(/\(\s*[-+]\s*\)\s*b-?n/gi, ' ')
    .replace(/\bb-?n\b/gi, ' ')
    .replace(/\bmix\b/gi, ' ')
    .replace(/[—–/]/g, ' ')
    .trim();

  const tokens = cleaned.match(/[+-]?(?:plano|\d+(?:\.\d{1,2})?)/gi);
  if (!tokens || tokens.length === 0 || tokens.length > 2) return null;

  const rawSph = tokens[0];
  const rawCyl = tokens[1] ?? 'plano';
  if (!/plano|\./i.test(rawSph) && (!tokens[1] || !/plano|\./i.test(rawCyl))) {
    return null;
  }

  const sphTok = normalizePowerToken(rawSph);
  const cylTok = normalizePowerToken(rawCyl);
  if (!sphTok.isValid || !cylTok.isValid) return null;

  // Validate with existing optics parser sanity
  const checkSph = normalizeLensPowerValue(rawSph);
  const checkCyl = normalizeLensPowerValue(rawCyl);
  if (!checkSph.isValid || !checkCyl.isValid) return null;

  const matchedSheet =
    sheetFromPrefix || inferSheetFallback(code, sphTok.sign, cylTok.sign, inventory);

  return buildResolvedLens({
    source: 'text',
    sheetId: matchedSheet.sheetId,
    sheetName: matchedSheet.sheetName,
    sphMag: sphTok.magnitude,
    cylMag: cylTok.magnitude,
    sphSign: sphTok.sign,
    cylSign: cylTok.sign,
    inventory,
  });
}

export function mergeScannedLensTypeName(
  existingLensName: string,
  scannedSheetName: string,
  wasAutoFilledFromScan: boolean
): string {
  const cleanScanned = scannedSheetName.trim().slice(0, 120);
  if (!cleanScanned) return existingLensName;

  const current = existingLensName.trim();
  if (!current) return cleanScanned;
  if (!wasAutoFilledFromScan) return existingLensName;

  const lowerCurrent = current.toLowerCase();
  const lowerScanned = cleanScanned.toLowerCase();
  if (lowerCurrent.includes(lowerScanned)) return current;

  return `${current} / ${cleanScanned}`.slice(0, 120);
}
