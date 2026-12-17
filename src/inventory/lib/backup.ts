import {
  DEFAULT_INVENTORY_CATEGORIES,
  InvBackupPayload,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvImage,
  InvModel,
  InvMovement,
  InvPurchase,
  InvSaleLink,
  InvSettings,
  InvVariant,
} from '../types';
import { sanitizeBarcodeValue } from './barcode';
import { buildModelSearchText, normalizeSku, toFirestoreSafeId } from './search';

export function computeSnapshotHash(raw: string): string {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildInventoryBackupPayload(params: {
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  images: InvImage[];
  movements: InvMovement[];
  purchases: InvPurchase[];
  saleLinks: InvSaleLink[];
  settings?: InvSettings | null;
  exportedAtMs?: number;
}): InvBackupPayload {
  const exportedAtMs = params.exportedAtMs ?? Date.now();
  const body = {
    version: 1 as const,
    exportedAtMs,
    ...(params.branches ? { branches: params.branches } : {}),
    ...(params.branchStock ? { branchStock: params.branchStock } : {}),
    categories: params.categories,
    models: params.models,
    variants: params.variants,
    images: params.images,
    movements: params.movements,
    purchases: params.purchases,
    saleLinks: params.saleLinks,
    settings: params.settings ?? null,
  };
  const hash = computeSnapshotHash(JSON.stringify(body));
  return { ...body, hash };
}

function decodeFirestoreRestValue(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const val = raw as Record<string, unknown>;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) {
    const n = Number(val.integerValue);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  if ('doubleValue' in val) {
    const n = Number(val.doubleValue);
    return Number.isFinite(n) ? n : 0;
  }
  if ('timestampValue' in val) {
    return String(val.timestampValue ?? '');
  }
  if ('arrayValue' in val && val.arrayValue && typeof val.arrayValue === 'object') {
    const values = (val.arrayValue as { values?: unknown }).values;
    return Array.isArray(values) ? values.map((entry) => decodeFirestoreRestValue(entry)) : [];
  }
  if ('mapValue' in val && val.mapValue && typeof val.mapValue === 'object') {
    const fields = (val.mapValue as { fields?: unknown }).fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields as Record<string, unknown>)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return raw;
}

function normalizeFirestoreRestDoc(doc: unknown, idField: 'id' | 'customerId' = 'id'): Record<string, unknown> | null {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const obj = doc as Record<string, unknown>;
  if (obj.fields && typeof obj.fields === 'object' && !Array.isArray(obj.fields)) {
    const decoded: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj.fields as Record<string, unknown>)) {
      decoded[k] = decodeFirestoreRestValue(v);
    }
    if (!decoded[idField] && typeof obj.name === 'string') {
      const tail = obj.name.split('/').filter(Boolean).pop();
      if (tail) decoded[idField] = tail;
    }
    return decoded;
  }
  return obj;
}

function normalizeDocArray(raw: unknown, idField: 'id' | 'customerId' = 'id'): Array<Record<string, unknown>> {
  if (!Array.isArray(raw)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const item of raw) {
    const normalized = normalizeFirestoreRestDoc(item, idField);
    if (normalized) out.push(normalized);
  }
  return out;
}

function defaultImportedCategories(): InvCategory[] {
  return DEFAULT_INVENTORY_CATEGORIES.map((c) => ({
    ...c,
    ownerId: 'imported',
    status: 'active' as const,
  }));
}

function normalizeCategories(rawList: Array<Record<string, unknown>>): InvCategory[] {
  if (rawList.length === 0) return defaultImportedCategories();
  return rawList.map((raw, idx) => {
    const name = String(raw.name || raw.nameAr || `Category ${idx + 1}`).trim().slice(0, 80) || `Category ${idx + 1}`;
    const nameAr = String(raw.nameAr || raw.name || name).trim().slice(0, 80) || name;
    const rawId = String(raw.id || '').trim();
    const id = rawId ? toFirestoreSafeId(rawId, 'cat').slice(0, 56) : `cat_${toFirestoreSafeId(name, String(idx + 1))}`.slice(0, 56);
    const slug = String(raw.slug || toFirestoreSafeId(name, id)).trim().slice(0, 80) || id;
    return {
      id,
      ownerId: String(raw.ownerId || 'imported'),
      name,
      nameAr,
      slug,
      sortOrder: Math.max(0, Math.trunc(Number(raw.sortOrder) || idx + 1)),
      isDefault: Boolean(raw.isDefault),
      status: raw.status === 'trashed' ? 'trashed' : 'active',
      ...(typeof raw.deletedAtMs === 'number' && raw.deletedAtMs >= 0 ? { deletedAtMs: raw.deletedAtMs } : {}),
    };
  });
}

function normalizeBranches(rawList: Array<Record<string, unknown>>): InvBranch[] | undefined {
  if (rawList.length === 0) return undefined;
  return rawList.map((raw, idx) => {
    const name = String(raw.name || raw.nameAr || 'Main Branch').trim().slice(0, 80) || 'Main Branch';
    const nameAr = String(raw.nameAr || raw.name || 'الفرع الرئيسي').trim().slice(0, 80) || 'الفرع الرئيسي';
    const id = String(raw.id || '').trim()
      ? toFirestoreSafeId(String(raw.id), 'br').slice(0, 56)
      : `br_${idx + 1}`;
    const code = String(raw.code || (idx === 0 ? 'MAIN' : `BR${idx + 1}`)).trim().slice(0, 24) || 'MAIN';
    return {
      id,
      ownerId: String(raw.ownerId || 'imported'),
      code,
      name,
      nameAr,
      address: String(raw.address || '').trim().slice(0, 200),
      phone: String(raw.phone || '').trim().slice(0, 40),
      isDefault: Boolean(raw.isDefault),
      sortOrder: Math.max(0, Math.trunc(Number(raw.sortOrder) || idx + 1)),
      status: raw.status === 'trashed' ? 'trashed' : 'active',
      ...(typeof raw.deletedAtMs === 'number' && raw.deletedAtMs >= 0 ? { deletedAtMs: raw.deletedAtMs } : {}),
    };
  });
}

function resolveCategoryMatchId(rawCategory: unknown, categories: InvCategory[]): string {
  const raw = String(rawCategory || '').trim();
  const fallbackId = categories[0]?.id || DEFAULT_INVENTORY_CATEGORIES[0].id;
  if (!raw) return fallbackId;
  const lower = raw.toLowerCase();
  const matched = categories.find(
    (c) =>
      c.id === raw ||
      c.slug.toLowerCase() === lower ||
      c.name.toLowerCase() === lower ||
      c.nameAr.toLowerCase() === lower
  );
  if (matched) return matched.id;
  // Preserve explicit ID when format looks like a category ID and exists or was already an ID
  return raw.startsWith('cat_') ? toFirestoreSafeId(raw, 'cat').slice(0, 56) : fallbackId;
}

function normalizeModelsAndVariants(params: {
  rawModels: Array<Record<string, unknown>>;
  rawVariants: Array<Record<string, unknown>>;
  categories: InvCategory[];
}): { models: InvModel[]; variants: InvVariant[] } {
  const catMap = new Map(params.categories.map((c) => [c.id, c]));
  const models: InvModel[] = [];
  const extractedNestedVariants: Array<Record<string, unknown>> = [];
  const modelById = new Map<string, InvModel>();
  const modelBySkuNorm = new Map<string, InvModel>();

  params.rawModels.forEach((raw, idx) => {
    const rawSku = String(raw.sku || raw.SKU || raw.code || raw.modelCode || '').trim();
    const rawName = String(raw.name || raw.modelName || raw.title || rawSku || `Model ${idx + 1}`).trim();
    const rawId = String(raw.id || '').trim();
    const id = rawId
      ? toFirestoreSafeId(rawId, 'mod').slice(0, 64)
      : `mod_${toFirestoreSafeId(rawSku || rawName, String(idx + 1))}_${idx + 1}`.slice(0, 64);
    const sku = (rawSku || id).slice(0, 64);
    const skuNormalized = normalizeSku(String(raw.skuNormalized || sku)).slice(0, 64) || id;
    const brand = String(raw.brand || raw.Brand || '').trim().slice(0, 80);
    const categoryId = resolveCategoryMatchId(
      raw.categoryId || raw.category || raw.categoryName || raw.categoryAr,
      params.categories
    );
    const cat = catMap.get(categoryId);
    const size = String(raw.size || raw.dimensions || '').trim().slice(0, 40);
    const notes = String(raw.notes || raw.description || '').trim().slice(0, 500);
    const nestedVariants = Array.isArray(raw.variants) ? raw.variants : [];
    const model: InvModel = {
      id,
      ownerId: String(raw.ownerId || 'imported'),
      sku,
      skuNormalized,
      name: rawName.slice(0, 120),
      brand,
      categoryId,
      size,
      notes,
      ...(typeof raw.attributesText === 'string' && raw.attributesText.trim()
        ? { attributesText: raw.attributesText.trim().slice(0, 400) }
        : {}),
      ...(typeof raw.imageId === 'string' && raw.imageId.trim()
        ? { imageId: toFirestoreSafeId(raw.imageId, 'img').slice(0, 64) }
        : {}),
      status: raw.status === 'trashed' ? 'trashed' : 'active',
      ...(typeof raw.deletedAtMs === 'number' && raw.deletedAtMs >= 0 ? { deletedAtMs: raw.deletedAtMs } : {}),
      variantCount: Math.max(0, Math.trunc(Number(raw.variantCount) || nestedVariants.length || 0)),
      searchText:
        typeof raw.searchText === 'string' && raw.searchText.trim()
          ? raw.searchText.slice(0, 400)
          : buildModelSearchText({
              sku,
              name: rawName,
              brand,
              size,
              categoryName: cat?.name,
              categoryNameAr: cat?.nameAr,
              notes,
            }),
    };
    models.push(model);
    modelById.set(model.id, model);
    modelBySkuNorm.set(model.skuNormalized, model);

    if (params.rawVariants.length === 0 && nestedVariants.length > 0) {
      nestedVariants.forEach((nv, vIdx) => {
        if (!nv || typeof nv !== 'object' || Array.isArray(nv)) return;
        extractedNestedVariants.push({
          ...(nv as Record<string, unknown>),
          modelId: model.id,
          sku: model.sku,
          modelName: model.name,
          brand: model.brand,
          categoryId: model.categoryId,
          size: model.size,
          _nestedIdx: vIdx,
        });
      });
    }
  });

  const variantSource = params.rawVariants.length > 0 ? params.rawVariants : extractedNestedVariants;
  const variantCountByModel = new Map<string, number>();

  const variants: InvVariant[] = variantSource.map((raw, idx) => {
    const rawModelId = String(raw.modelId || '').trim();
    const rawSkuNorm = normalizeSku(String(raw.sku || raw.SKU || ''));
    let matchedModel =
      (rawModelId ? modelById.get(toFirestoreSafeId(rawModelId, 'mod').slice(0, 64)) || modelById.get(rawModelId) : undefined) ||
      (rawSkuNorm ? modelBySkuNorm.get(rawSkuNorm) : undefined);

    if (!matchedModel && (rawModelId || rawSkuNorm || raw.modelName)) {
      const synthModelId = rawModelId
        ? toFirestoreSafeId(rawModelId, 'mod').slice(0, 64)
        : `mod_${toFirestoreSafeId(rawSkuNorm || String(raw.modelName || idx + 1), String(idx + 1))}`.slice(0, 64);
      const synthSku = String(raw.sku || rawSkuNorm || synthModelId).trim().slice(0, 64) || synthModelId;
      const synthName = String(raw.modelName || synthSku).trim().slice(0, 120) || synthSku;
      const synthCatId = resolveCategoryMatchId(raw.categoryId || raw.category, params.categories);
      matchedModel = {
        id: synthModelId,
        ownerId: String(raw.ownerId || 'imported'),
        sku: synthSku,
        skuNormalized: normalizeSku(synthSku) || synthModelId,
        name: synthName,
        brand: String(raw.brand || '').trim().slice(0, 80),
        categoryId: synthCatId,
        size: String(raw.size || '').trim().slice(0, 40),
        notes: '',
        status: raw.status === 'trashed' ? 'trashed' : 'active',
        variantCount: 0,
        searchText: buildModelSearchText({
          sku: synthSku,
          name: synthName,
          brand: String(raw.brand || ''),
          size: String(raw.size || '').trim().slice(0, 40),
        }),
      };
      models.push(matchedModel);
      modelById.set(matchedModel.id, matchedModel);
      modelBySkuNorm.set(matchedModel.skuNormalized, matchedModel);
    }

    const modelId = matchedModel?.id || `mod_imp_${idx + 1}`;
    const rawId = String(raw.id || '').trim();
    const id = rawId
      ? toFirestoreSafeId(rawId, 'var').slice(0, 56)
      : `var_${toFirestoreSafeId(modelId, 'm').slice(0, 32)}_${idx + 1}`.slice(0, 56);

    const sanitizedBc = sanitizeBarcodeValue(String(raw.barcode || ''));
    const barcode =
      sanitizedBc.length >= 3
        ? sanitizedBc.slice(0, 64)
        : `MO${String(idx + 1).padStart(8, '0')}`;

    const rawPrice = Number(raw.price ?? raw.sellingPrice ?? 0);
    const qty = Math.max(0, Math.trunc(Number(raw.qty ?? raw.quantity ?? raw.stock ?? 0) || 0));
    const price = Math.max(0, Number.isFinite(rawPrice) ? rawPrice : 0);
    const lowStockThreshold = Math.max(0, Math.trunc(Number(raw.lowStockThreshold ?? 3) || 0));

    if (raw.status !== 'trashed') {
      variantCountByModel.set(modelId, (variantCountByModel.get(modelId) || 0) + 1);
    }

    return {
      id,
      ownerId: String(raw.ownerId || 'imported'),
      modelId,
      colorName: String(raw.colorName || raw.color || 'افتراضي').trim().slice(0, 60) || 'افتراضي',
      qty,
      price,
      barcode,
      lowStockThreshold,
      ...(typeof raw.imageId === 'string' && raw.imageId.trim()
        ? { imageId: toFirestoreSafeId(raw.imageId, 'img').slice(0, 64) }
        : {}),
      status: raw.status === 'trashed' ? 'trashed' : 'active',
      ...(typeof raw.deletedAtMs === 'number' && raw.deletedAtMs >= 0 ? { deletedAtMs: raw.deletedAtMs } : {}),
      ...(typeof raw.lastMovementId === 'string' && raw.lastMovementId ? { lastMovementId: raw.lastMovementId.slice(0, 96) } : {}),
      sku: String(raw.sku || matchedModel?.sku || modelId).trim().slice(0, 64) || modelId,
      modelName: String(raw.modelName || matchedModel?.name || raw.sku || 'Model').trim().slice(0, 120) || 'Model',
      brand: String(raw.brand || matchedModel?.brand || '').trim().slice(0, 80),
      categoryId: resolveCategoryMatchId(raw.categoryId || matchedModel?.categoryId, params.categories),
      size: String(raw.size || matchedModel?.size || '').trim().slice(0, 40),
    };
  });

  // Ensure variantCount matches actual variants when omitted
  for (const m of models) {
    if (m.variantCount <= 0) {
      m.variantCount = variantCountByModel.get(m.id) || 0;
    }
  }

  return { models, variants };
}

function unwrapInventoryCandidate(root: unknown, depth = 0): Record<string, unknown> | null {
  if (!root || typeof root !== 'object' || Array.isArray(root) || depth > 5) return null;
  const obj = root as Record<string, unknown>;

  // Direct hits: full backup wrapper, collections export (v2), or direct models/variants/products
  if (obj.inventoryBackup && typeof obj.inventoryBackup === 'object') {
    const inner = unwrapInventoryCandidate(obj.inventoryBackup, depth + 1);
    if (inner) return inner;
  }

  if (typeof obj.payloadJson === 'string' && obj.payloadJson.trim()) {
    try {
      const innerParsed = JSON.parse(obj.payloadJson.replace(/^\uFEFF/, '').trim());
      const inner = unwrapInventoryCandidate(innerParsed, depth + 1);
      if (inner) return inner;
    } catch {
      // ignore invalid nested payloadJson
    }
  }

  if (obj.collections && typeof obj.collections === 'object' && !Array.isArray(obj.collections)) {
    return obj;
  }

  if (
    Array.isArray(obj.models) ||
    Array.isArray(obj.inv_models) ||
    Array.isArray(obj.variants) ||
    Array.isArray(obj.inv_variants) ||
    Array.isArray(obj.products)
  ) {
    return obj;
  }

  for (const key of ['payload', 'backup', 'data', 'state', 'inventory']) {
    if (obj[key] && typeof obj[key] === 'object') {
      const inner = unwrapInventoryCandidate(obj[key], depth + 1);
      if (inner) return inner;
    }
  }

  return null;
}

export type NonInventoryBackupKind = 'lenses' | 'customers_or_repairs' | 'unknown';

export function detectNonInventoryBackupKind(rawJson: string): NonInventoryBackupKind {
  try {
    const cleaned = String(rawJson || '').replace(/^\uFEFF/, '').trim();
    if (!cleaned) return 'unknown';
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return 'unknown';
    if (parsed.sheets && typeof parsed.sheets === 'object' && !Array.isArray(parsed.sheets)) {
      return 'lenses';
    }
    if (Array.isArray(parsed) || Array.isArray(parsed.customers) || Array.isArray(parsed.repairs)) {
      return 'customers_or_repairs';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export function parseInventoryBackupPayload(rawJson: string | unknown): InvBackupPayload | null {
  try {
    let root: unknown = rawJson;
    if (typeof rawJson === 'string') {
      const cleaned = rawJson.replace(/^\uFEFF/, '').trim();
      if (!cleaned) return null;
      root = JSON.parse(cleaned);
    }

    const obj = unwrapInventoryCandidate(root);
    if (!obj) return null;

    // Reject clearly unsupported future version tags (allow 1, 2, '1', '2', or omitted)
    if (obj.version !== undefined && obj.version !== null) {
      const vNum = Number(obj.version);
      if (vNum !== 1 && vNum !== 2) return null;
    }

    // Resolve exportedAtMs from either numeric ms or ISO timestamp string
    const rawExportedMs =
      Number(obj.exportedAtMs) ||
      (typeof obj.exportedAtIso === 'string' ? Date.parse(obj.exportedAtIso) : NaN) ||
      Date.now();

    // Format A: v2 / GitHub nightly backup with collections.* (Firestore REST or plain docs)
    if (obj.collections && typeof obj.collections === 'object' && !Array.isArray(obj.collections)) {
      const cols = obj.collections as Record<string, unknown>;
      const rawCategories = normalizeDocArray(cols.inv_categories ?? cols.categories);
      const rawModels = normalizeDocArray(cols.inv_models ?? cols.models);
      const rawVariants = normalizeDocArray(cols.inv_variants ?? cols.variants);
      const rawBranches = normalizeDocArray(cols.inv_branches ?? cols.branches);
      const rawBranchStock = normalizeDocArray(cols.inv_branchStock ?? cols.branchStock);
      const rawImages = normalizeDocArray(cols.inv_images ?? cols.images);
      const rawMovements = normalizeDocArray(cols.inv_movements ?? cols.movements);
      const rawPurchases = normalizeDocArray(cols.inv_purchases ?? cols.purchases);
      const rawSaleLinks = normalizeDocArray(cols.inv_saleLinks ?? cols.saleLinks, 'customerId');
      const rawSettingsArr = normalizeDocArray(cols.inv_settings ?? cols.settings);

      if (rawCategories.length === 0 && rawModels.length === 0 && rawVariants.length === 0) {
        return null;
      }

      const categories = normalizeCategories(rawCategories);
      const branches = normalizeBranches(rawBranches);
      const { models, variants } = normalizeModelsAndVariants({
        rawModels,
        rawVariants,
        categories,
      });

      const body = {
        version: 1 as const,
        exportedAtMs: rawExportedMs,
        ...(branches ? { branches } : {}),
        ...(rawBranchStock.length > 0 ? { branchStock: rawBranchStock as unknown as InvBranchStock[] } : {}),
        categories,
        models,
        variants,
        images: rawImages as unknown as InvImage[],
        movements: rawMovements as unknown as InvMovement[],
        purchases: rawPurchases as unknown as InvPurchase[],
        saleLinks: rawSaleLinks as unknown as InvSaleLink[],
        settings: (rawSettingsArr[0] as unknown as InvSettings | undefined) ?? null,
      };
      return {
        ...body,
        hash:
          typeof obj.hash === 'string' && obj.hash
            ? obj.hash
            : computeSnapshotHash(JSON.stringify(body)),
      };
    }

    // Format B: Standard v1, unversioned { models, variants }, top-level inv_*, or { products }
    const rawCatSource = obj.categories ?? obj.inv_categories;
    const rawModelsSource = obj.models ?? obj.inv_models ?? obj.products;
    const rawVariantsSource = obj.variants ?? obj.inv_variants;

    const rawModels = normalizeDocArray(rawModelsSource);
    const rawVariants = normalizeDocArray(rawVariantsSource);
    const rawCategories = normalizeDocArray(rawCatSource);

    // Must have at least models or variants arrays to be an inventory payload
    if (!Array.isArray(rawModelsSource) && !Array.isArray(rawVariantsSource)) {
      return null;
    }

    const categories = normalizeCategories(rawCategories);
    const branches = normalizeBranches(normalizeDocArray(obj.branches ?? obj.inv_branches));
    const rawBranchStock = normalizeDocArray(obj.branchStock ?? obj.inv_branchStock);
    const { models, variants } = normalizeModelsAndVariants({
      rawModels,
      rawVariants,
      categories,
    });

    const body = {
      version: 1 as const,
      exportedAtMs: rawExportedMs,
      ...(branches ? { branches } : {}),
      ...(rawBranchStock.length > 0 ? { branchStock: rawBranchStock as unknown as InvBranchStock[] } : {}),
      categories,
      models,
      variants,
      images: normalizeDocArray(obj.images ?? obj.inv_images) as unknown as InvImage[],
      movements: normalizeDocArray(obj.movements ?? obj.inv_movements) as unknown as InvMovement[],
      purchases: normalizeDocArray(obj.purchases ?? obj.inv_purchases) as unknown as InvPurchase[],
      saleLinks: normalizeDocArray(obj.saleLinks ?? obj.inv_saleLinks, 'customerId') as unknown as InvSaleLink[],
      settings: (obj.settings as InvSettings | null | undefined) ?? null,
    };

    return {
      ...body,
      hash:
        typeof obj.hash === 'string' && obj.hash
          ? obj.hash
          : computeSnapshotHash(JSON.stringify(body)),
    };
  } catch {
    return null;
  }
}

export function downloadInventoryBackupJson(payload: InvBackupPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `mido-optics-inventory-backup-${new Date(payload.exportedAtMs)
    .toISOString()
    .slice(0, 10)}.json`;
  link.click();
  // Keep the object URL alive until the browser has started the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
