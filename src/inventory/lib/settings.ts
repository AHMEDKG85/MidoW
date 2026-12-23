import { DEFAULT_INV_SETTINGS, DEFAULT_MAIN_BRANCH_ID, InvLabelPreset, InvLanguage, InvSettings } from '../types';
import { getLabelPresetDimensions } from './labelPdf';

const VALID_PRESETS: ReadonlySet<InvLabelPreset> = new Set([
  'thermal_40x26',
  'thermal_40x60',
  'thermal_50x30',
  'thermal_40x20',
  'a4_grid',
  'custom',
]);

export function normalizeInvSettings(
  input: Partial<InvSettings>,
  fallback: Pick<
    InvSettings,
    'defaultLowStockThreshold' | 'labelPreset' | 'labelWidthMm' | 'labelHeightMm' | 'language' | 'activeBranchId'
  > = DEFAULT_INV_SETTINGS
): Omit<InvSettings, 'ownerId'> {
  const rawThreshold = input.defaultLowStockThreshold;
  const thresholdNum = typeof rawThreshold === 'number' ? rawThreshold : Number(rawThreshold);
  const defaultLowStockThreshold =
    Number.isFinite(thresholdNum) && rawThreshold !== undefined && rawThreshold !== null
      ? Math.max(0, Math.min(100_000, Math.trunc(thresholdNum)))
      : Math.max(0, Math.trunc(fallback.defaultLowStockThreshold));

  const labelPreset: InvLabelPreset =
    input.labelPreset && VALID_PRESETS.has(input.labelPreset)
      ? input.labelPreset
      : VALID_PRESETS.has(fallback.labelPreset)
        ? fallback.labelPreset
        : DEFAULT_INV_SETTINGS.labelPreset;

  const rawWidth = Number(input.labelWidthMm ?? fallback.labelWidthMm);
  const rawHeight = Number(input.labelHeightMm ?? fallback.labelHeightMm);
  const dims = getLabelPresetDimensions(
    labelPreset,
    Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : fallback.labelWidthMm,
    Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : fallback.labelHeightMm
  );

  const language: InvLanguage =
    input.language === 'en' || input.language === 'ar'
      ? input.language
      : fallback.language === 'en'
        ? 'en'
        : 'ar';

  const activeBranchId = String(input.activeBranchId || fallback.activeBranchId || DEFAULT_MAIN_BRANCH_ID).trim() || DEFAULT_MAIN_BRANCH_ID;

  return {
    defaultLowStockThreshold,
    labelPreset,
    labelWidthMm: Math.max(20, Math.min(200, Number(dims.widthMm) || DEFAULT_INV_SETTINGS.labelWidthMm)),
    labelHeightMm: Math.max(12, Math.min(150, Number(dims.heightMm) || DEFAULT_INV_SETTINGS.labelHeightMm)),
    language,
    activeBranchId,
  };
}

export function resolvePresetAfterDimensionChange(
  currentPreset: InvLabelPreset,
  widthMm: number,
  heightMm: number
): InvLabelPreset {
  if (currentPreset === 'a4_grid') return 'a4_grid';
  if (widthMm === 40 && heightMm === 26) return 'thermal_40x26';
  if (widthMm === 40 && heightMm === 60) return 'thermal_40x60';
  if (widthMm === 50 && heightMm === 30) return 'thermal_50x30';
  if (widthMm === 40 && heightMm === 20) return 'thermal_40x20';
  return 'custom';
}

export function parseThresholdInputValue(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return Math.max(0, Math.trunc(fallback));
  return Math.max(0, Math.min(100_000, Math.trunc(num)));
}
