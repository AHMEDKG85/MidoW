import { InvImage, InvModel, InvVariant } from '../types';

export const FIRESTORE_IN_QUERY_MAX = 30;

export function chunkImageIds(ids: string[], chunkSize = FIRESTORE_IN_QUERY_MAX): string[][] {
  const safeSize = Math.max(1, Math.min(FIRESTORE_IN_QUERY_MAX, Math.trunc(chunkSize) || 1));
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += safeSize) {
    chunks.push(ids.slice(i, i + safeSize));
  }
  return chunks;
}

export function collectMissingImageIds(params: {
  models: Array<Pick<InvModel, 'imageId' | 'status'>>;
  variants: Array<Pick<InvVariant, 'imageId' | 'status'>>;
  loadedImageIds: Set<string>;
  attemptedIds: Set<string>;
}): string[] {
  const { models, variants, loadedImageIds, attemptedIds } = params;
  const seen = new Set<string>();
  const activeMissing: string[] = [];
  const otherMissing: string[] = [];

  const register = (rawId: string | undefined, isActive: boolean) => {
    const id = String(rawId || '').trim();
    if (!id || id.length > 64) return;
    if (seen.has(id) || loadedImageIds.has(id) || attemptedIds.has(id)) return;
    seen.add(id);
    if (isActive) {
      activeMissing.push(id);
    } else {
      otherMissing.push(id);
    }
  };

  for (const model of models) {
    register(model.imageId, model.status === 'active');
  }
  for (const variant of variants) {
    register(variant.imageId, variant.status === 'active');
  }

  return [...activeMissing, ...otherMissing];
}

export function mergeInvImages(existing: InvImage[], incoming: InvImage[]): InvImage[] {
  if (incoming.length === 0) return existing;
  const map = new Map<string, InvImage>();
  for (const img of existing) {
    if (img?.id) {
      map.set(img.id, img);
    }
  }
  for (const img of incoming) {
    if (img?.id && img.dataUrl) {
      map.set(img.id, img);
    }
  }
  return Array.from(map.values());
}

export function resolveModelDisplayImageUrl(params: {
  model: Pick<InvModel, 'imageId'>;
  variants: Array<Pick<InvVariant, 'imageId'>>;
  imageMap: Map<string, string>;
}): string | undefined {
  const { model, variants, imageMap } = params;
  if (model.imageId) {
    const modelUrl = imageMap.get(model.imageId);
    if (modelUrl) return modelUrl;
  }
  for (const variant of variants) {
    if (!variant.imageId) continue;
    const varUrl = imageMap.get(variant.imageId);
    if (varUrl) return varUrl;
  }
  return undefined;
}
