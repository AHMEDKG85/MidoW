export interface FrameSizeParts {
  lensDiameter: string;
  bridgeLength: string;
  templeLength: string;
}

function cleanDimensionSegment(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^\d.]/g, '')
    .slice(0, 10);
}

export function sanitizeDimensionInput(raw: string): string {
  const cleaned = String(raw || '').replace(/[^\d.]/g, '');
  const firstDot = cleaned.indexOf('.');
  if (firstDot === -1) return cleaned.slice(0, 10);
  const integerPart = cleaned.slice(0, firstDot + 1);
  const decimalPart = cleaned.slice(firstDot + 1).replace(/\./g, '');
  return `${integerPart}${decimalPart}`.slice(0, 10);
}

export function parseFrameSizeParts(rawSize: string | null | undefined): FrameSizeParts {
  const text = String(rawSize || '').trim();
  if (!text) {
    return { lensDiameter: '', bridgeLength: '', templeLength: '' };
  }

  const parts = text
    .split(/[\s\-–—x×|/□]+/)
    .map((part) => cleanDimensionSegment(part))
    .filter(Boolean);

  if (parts.length === 0) {
    return { lensDiameter: '', bridgeLength: '', templeLength: '' };
  }

  if (parts.length === 1) {
    const val = Number(parts[0]);
    if (Number.isFinite(val) && val >= 90) {
      return { lensDiameter: '', bridgeLength: '', templeLength: parts[0] };
    }
    return { lensDiameter: parts[0], bridgeLength: '', templeLength: '' };
  }

  if (parts.length === 2) {
    const secondVal = Number(parts[1]);
    if (Number.isFinite(secondVal) && secondVal >= 80) {
      return { lensDiameter: parts[0], bridgeLength: '', templeLength: parts[1] };
    }
    return { lensDiameter: parts[0], bridgeLength: parts[1], templeLength: '' };
  }

  return {
    lensDiameter: parts[0] || '',
    bridgeLength: parts[1] || '',
    templeLength: parts[2] || '',
  };
}

export function formatFrameSizeParts(parts: FrameSizeParts): string {
  const lensDiameter = cleanDimensionSegment(parts.lensDiameter);
  const bridgeLength = cleanDimensionSegment(parts.bridgeLength);
  const templeLength = cleanDimensionSegment(parts.templeLength);

  return [lensDiameter, bridgeLength, templeLength]
    .filter(Boolean)
    .join('-')
    .slice(0, 40);
}
