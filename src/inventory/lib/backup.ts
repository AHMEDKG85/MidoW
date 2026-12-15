import {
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

export function parseInventoryBackupPayload(rawJson: string): InvBackupPayload | null {
  try {
    const cleaned = String(rawJson || '').replace(/^\uFEFF/, '').trim();
    if (!cleaned) return null;
    const parsed = JSON.parse(cleaned) as Partial<InvBackupPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version !== 1) return null;
    if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.models) || !Array.isArray(parsed.variants)) {
      return null;
    }
    return {
      version: 1,
      exportedAtMs: Number(parsed.exportedAtMs) || Date.now(),
      hash: typeof parsed.hash === 'string' && parsed.hash ? parsed.hash : 'imported',
      ...(Array.isArray(parsed.branches) ? { branches: parsed.branches } : {}),
      ...(Array.isArray(parsed.branchStock) ? { branchStock: parsed.branchStock } : {}),
      categories: parsed.categories,
      models: parsed.models,
      variants: parsed.variants,
      images: Array.isArray(parsed.images) ? parsed.images : [],
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      saleLinks: Array.isArray(parsed.saleLinks) ? parsed.saleLinks : [],
      settings: parsed.settings ?? null,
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
