import { InvCategory, InvModel, InvVariant } from '../types';

export function normalizeSearchText(input: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    // Strip Arabic diacritics (tashkeel) and tatweel
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    // Normalize alef variants
    .replace(/[أإآٱ]/g, 'ا')
    // Normalize ya / alef maqsura and ta marbuta
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

export function normalizeSku(sku: string): string {
  return String(sku || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
}

export function toFirestoreSafeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return cleaned || `${fallbackPrefix}_${Date.now().toString(36)}`;
}

export function buildModelSearchText(params: {
  sku: string;
  name: string;
  brand: string;
  size: string;
  categoryName?: string;
  categoryNameAr?: string;
  notes?: string;
}): string {
  return normalizeSearchText(
    [
      params.sku,
      params.name,
      params.brand,
      params.size,
      params.categoryName || '',
      params.categoryNameAr || '',
      params.notes || '',
    ].join(' ')
  ).slice(0, 390);
}

export interface SearchableVariantMatch {
  variant: InvVariant;
  model: InvModel | undefined;
  category: InvCategory | undefined;
}

export function searchInventoryVariants(params: {
  query: string;
  variants: InvVariant[];
  models: InvModel[];
  categories: InvCategory[];
  categoryIdFilter?: string;
  includeTrashed?: boolean;
}): SearchableVariantMatch[] {
  const {
    query,
    variants,
    models,
    categories,
    categoryIdFilter = 'all',
    includeTrashed = false,
  } = params;

  const modelMap = new Map(models.map((m) => [m.id, m]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const normalizedQuery = normalizeSearchText(query);
  const tokens = normalizedQuery ? normalizedQuery.split(' ').filter(Boolean) : [];

  const results: SearchableVariantMatch[] = [];

  for (const variant of variants) {
    if (!includeTrashed && variant.status !== 'active') continue;
    const model = modelMap.get(variant.modelId);
    if (!includeTrashed && model && model.status !== 'active') continue;

    const categoryId = model?.categoryId || variant.categoryId;
    if (categoryIdFilter !== 'all' && categoryId !== categoryIdFilter) continue;

    const category = catMap.get(categoryId);

    if (tokens.length > 0) {
      const haystack = normalizeSearchText(
        [
          variant.barcode,
          variant.sku,
          variant.modelName,
          variant.colorName,
          variant.brand,
          variant.size,
          model?.name || '',
          model?.sku || '',
          model?.brand || '',
          model?.notes || '',
          category?.name || '',
          category?.nameAr || '',
        ].join(' ')
      );
      const matchesAll = tokens.every((t) => haystack.includes(t));
      if (!matchesAll) continue;
    }

    results.push({ variant, model, category });
  }

  return results;
}
