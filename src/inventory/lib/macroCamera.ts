export const MACRO_CAMERA_STORAGE_KEYS = {
  preferredCameraId: 'mido_qr_preferred_camera_id',
  macroMode: 'mido_qr_macro_mode',
  preferredZoom: 'mido_qr_preferred_zoom',
} as const;

export type CameraLensKind = 'macro' | 'ultrawide' | 'telephoto' | 'rear' | 'front';

export interface RawCameraDevice {
  id: string;
  label: string;
}

export interface CameraLensInfo {
  id: string;
  label: string;
  friendlyLabelAr: string;
  friendlyLabelEn: string;
  kind: CameraLensKind;
  isRear: boolean;
  isDedicatedMacro: boolean;
  score: number;
}

export interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  zoom?: { min?: number; max?: number; step?: number };
  torch?: boolean;
  focusMode?: string[];
  focusDistance?: { min?: number; max?: number; step?: number };
}

export interface MacroTrackCapabilities {
  supportsZoom: boolean;
  minZoom: number;
  maxZoom: number;
  stepZoom: number;
  supportsTorch: boolean;
  focusModes: string[];
  supportsContinuousFocus: boolean;
  supportsManualFocus: boolean;
  supportsSingleShotFocus: boolean;
  supportsFocusDistance: boolean;
  minFocusDistance: number;
  maxFocusDistance: number;
  stepFocusDistance: number;
}

const FRONT_PATTERN = /\b(front|user|selfie|facetime)\b|أمامي|امامي/i;
const MACRO_PATTERN = /\b(super[\s_-]*macro|tele[\s_-]*macro|macro|close[\s_-]*up|closeup)\b|ماكرو/i;
const ULTRAWIDE_PATTERN = /\b(ultra[\s_-]*wide|ultrawide|wide[\s_-]*angle|0\.[56]x?)\b|واسع/i;
const TELEPHOTO_PATTERN = /\b(telephoto|periscope|[235]x)\b|تقريب/i;
const REAR_PATTERN = /\b(back|rear|environment|main|wide|camera2)\b|خلفي/i;

export function classifyCameraDevice(
  device: RawCameraDevice,
  rearOrderIndex = 1
): CameraLensInfo {
  const label = String(device.label || '').trim();
  const isFront = FRONT_PATTERN.test(label);
  const isDedicatedMacro = !isFront && MACRO_PATTERN.test(label);
  const isUltraWide = !isFront && !isDedicatedMacro && ULTRAWIDE_PATTERN.test(label);
  const isTelephoto = !isFront && !isDedicatedMacro && TELEPHOTO_PATTERN.test(label);
  const isExplicitRear = !isFront && (REAR_PATTERN.test(label) || isDedicatedMacro || isUltraWide || isTelephoto);
  const isRear = !isFront && (isExplicitRear || label === '');

  let kind: CameraLensKind = 'rear';
  let friendlyLabelAr = `خلفية ${rearOrderIndex}`;
  let friendlyLabelEn = `Rear ${rearOrderIndex}`;
  let score = 60 - Math.min(20, Math.max(0, rearOrderIndex - 1)) * 0.25;

  if (isFront) {
    kind = 'front';
    friendlyLabelAr = 'أمامية';
    friendlyLabelEn = 'Front';
    score = 5;
  } else if (isDedicatedMacro) {
    kind = 'macro';
    friendlyLabelAr = 'كاميرا ماكرو';
    friendlyLabelEn = 'Macro Lens';
    score = 100;
  } else if (isUltraWide) {
    kind = 'ultrawide';
    friendlyLabelAr = 'واسعة / ماكرو';
    friendlyLabelEn = 'Wide / Macro';
    score = 58;
  } else if (isTelephoto) {
    kind = 'telephoto';
    friendlyLabelAr = 'تليفوتو';
    friendlyLabelEn = 'Telephoto';
    score = 45;
  }

  return {
    id: device.id,
    label,
    friendlyLabelAr,
    friendlyLabelEn,
    kind,
    isRear,
    isDedicatedMacro,
    score,
  };
}

export function rankCamerasForMacro(devices: RawCameraDevice[]): CameraLensInfo[] {
  let rearIdx = 0;
  const classified = devices
    .filter((d) => Boolean(d && d.id))
    .map((device) => {
      const isFront = FRONT_PATTERN.test(String(device.label || ''));
      if (!isFront) rearIdx += 1;
      return classifyCameraDevice(device, Math.max(1, rearIdx));
    });

  return classified.sort((a, b) => b.score - a.score);
}

export function pickPreferredMacroCamera(
  devices: RawCameraDevice[],
  options?: { savedCameraId?: string | null; preferMacro?: boolean }
): CameraLensInfo | null {
  const ranked = rankCamerasForMacro(devices);
  if (ranked.length === 0) return null;

  const preferMacro = options?.preferMacro !== false;
  const dedicatedMacro = ranked.find((cam) => cam.isDedicatedMacro) ?? null;

  if (options?.savedCameraId) {
    const saved = ranked.find((cam) => cam.id === options.savedCameraId);
    if (saved) {
      return saved;
    }
  }

  if (preferMacro && dedicatedMacro) {
    return dedicatedMacro;
  }

  return ranked[0];
}

export function buildMacroVideoConstraints(options?: {
  cameraId?: string | null;
  highRes?: boolean;
}): MediaTrackConstraints {
  const highRes = options?.highRes !== false;
  const base: MediaTrackConstraints = highRes
    ? {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      }
    : {};

  if (options?.cameraId) {
    return {
      ...base,
      deviceId: { exact: options.cameraId },
    };
  }

  return {
    ...base,
    facingMode: { ideal: 'environment' },
  };
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function extractMacroCapabilities(
  raw: MediaTrackCapabilities | null | undefined
): MacroTrackCapabilities {
  const caps = (raw || {}) as ExtendedMediaTrackCapabilities;
  const zoomMin = typeof caps.zoom?.min === 'number' && Number.isFinite(caps.zoom.min) ? caps.zoom.min : 1;
  const zoomMax = typeof caps.zoom?.max === 'number' && Number.isFinite(caps.zoom.max) ? caps.zoom.max : 1;
  const zoomStep = typeof caps.zoom?.step === 'number' && caps.zoom.step > 0 ? caps.zoom.step : 0.1;
  const supportsZoom = Boolean(caps.zoom && zoomMax > zoomMin);

  const focusModes = Array.isArray(caps.focusMode)
    ? caps.focusMode.filter((m): m is string => typeof m === 'string')
    : [];

  const fdMin =
    typeof caps.focusDistance?.min === 'number' && Number.isFinite(caps.focusDistance.min)
      ? caps.focusDistance.min
      : 0;
  const fdMax =
    typeof caps.focusDistance?.max === 'number' && Number.isFinite(caps.focusDistance.max)
      ? caps.focusDistance.max
      : 0;
  const fdStep =
    typeof caps.focusDistance?.step === 'number' && caps.focusDistance.step > 0
      ? caps.focusDistance.step
      : 0.01;
  const supportsFocusDistance = Boolean(caps.focusDistance && fdMax > fdMin);

  return {
    supportsZoom,
    minZoom: zoomMin,
    maxZoom: zoomMax,
    stepZoom: zoomStep,
    supportsTorch: Boolean(caps.torch),
    focusModes,
    supportsContinuousFocus: focusModes.includes('continuous'),
    supportsManualFocus: focusModes.includes('manual'),
    supportsSingleShotFocus: focusModes.includes('single-shot'),
    supportsFocusDistance,
    minFocusDistance: fdMin,
    maxFocusDistance: fdMax,
    stepFocusDistance: fdStep,
  };
}

export function computeRecommendedMacroZoom(
  caps: MacroTrackCapabilities,
  options: { macroMode: boolean; isDedicatedMacroLens: boolean; savedZoom?: number | null }
): number | null {
  if (!caps.supportsZoom) return null;

  if (
    typeof options.savedZoom === 'number' &&
    Number.isFinite(options.savedZoom) &&
    options.savedZoom >= caps.minZoom
  ) {
    return clampNumber(options.savedZoom, caps.minZoom, caps.maxZoom);
  }

  if (!options.macroMode) {
    return clampNumber(1, caps.minZoom, caps.maxZoom);
  }

  // Dedicated physical macro lenses already focus super close at 1x.
  // Standard rear lenses read tiny eyeglass QR stickers significantly faster at ~1.6x zoom.
  const target = options.isDedicatedMacroLens ? 1 : 1.6;
  return clampNumber(target, caps.minZoom, caps.maxZoom);
}

export function buildMacroFocusConstraints(
  caps: MacroTrackCapabilities,
  options: { mode: 'auto' | 'manual' | 'refocus'; focusDistance?: number }
): MediaTrackConstraints | null {
  const advancedEntry: Record<string, unknown> = {};

  if (options.mode === 'manual' && caps.supportsManualFocus) {
    advancedEntry.focusMode = 'manual';
    if (caps.supportsFocusDistance) {
      const dist =
        typeof options.focusDistance === 'number' && Number.isFinite(options.focusDistance)
          ? clampNumber(options.focusDistance, caps.minFocusDistance, caps.maxFocusDistance)
          : caps.minFocusDistance;
      advancedEntry.focusDistance = dist;
    }
  } else if (options.mode === 'refocus' && caps.supportsSingleShotFocus) {
    advancedEntry.focusMode = 'single-shot';
  } else if (caps.supportsContinuousFocus) {
    advancedEntry.focusMode = 'continuous';
  } else if (options.mode === 'manual' && caps.supportsFocusDistance) {
    const dist =
      typeof options.focusDistance === 'number' && Number.isFinite(options.focusDistance)
        ? clampNumber(options.focusDistance, caps.minFocusDistance, caps.maxFocusDistance)
        : caps.minFocusDistance;
    advancedEntry.focusDistance = dist;
  }

  if (Object.keys(advancedEntry).length === 0) return null;
  return {
    advanced: [advancedEntry as MediaTrackConstraintSet],
  };
}

/**
 * Percentile contrast stretching for RGBA video frame ImageData.
 * Converts washed-out thermal ink, shadows, or indoor glare into crisp high-contrast grayscale
 * so both native BarcodeDetector and jsQR lock onto QR finder patterns significantly faster.
 */
export function enhanceQrImageDataContrast(data: Uint8ClampedArray): boolean {
  const pixelCount = Math.floor(data.length / 4);
  if (pixelCount <= 0) return false;

  const hist = new Uint32Array(256);
  const stride = pixelCount > 40000 ? 4 : 1;
  let sampled = 0;

  for (let p = 0; p < pixelCount; p += stride) {
    const idx = p * 4;
    const lum = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
    hist[lum] += 1;
    sampled += 1;
  }

  if (sampled === 0) return false;

  const lowTarget = Math.max(1, Math.floor(sampled * 0.02));
  const highTarget = Math.max(lowTarget + 1, Math.floor(sampled * 0.96));

  let acc = 0;
  let low = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowTarget) {
      low = i;
      break;
    }
  }

  acc = 0;
  let high = 255;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highTarget) {
      high = i;
      break;
    }
  }

  const range = high - low;
  if (range < 12) return false;

  const lut = new Uint8ClampedArray(256);
  const invRange = 255 / range;
  for (let i = 0; i < 256; i++) {
    let v = (i - low) * invRange;
    if (v <= 0) {
      lut[i] = 0;
    } else if (v >= 255) {
      lut[i] = 255;
    } else {
      // Gentle S-curve midpoint push for crisper dark modules & bright quiet zones
      const norm = v / 255;
      v = norm < 0.5 ? 2 * norm * norm * 255 : (1 - 2 * (1 - norm) * (1 - norm)) * 255;
      lut[i] = Math.min(255, Math.max(0, Math.round(v)));
    }
  }

  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    const out = lut[lum];
    data[i] = out;
    data[i + 1] = out;
    data[i + 2] = out;
  }

  return true;
}
