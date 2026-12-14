import {
  collection,
  doc,
  CollectionReference,
  DocumentReference,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';

export const INV_COLLECTIONS = {
  branches: 'inv_branches',
  branchStock: 'inv_branchStock',
  categories: 'inv_categories',
  models: 'inv_models',
  variants: 'inv_variants',
  images: 'inv_images',
  barcodes: 'inv_barcodes',
  skus: 'inv_skus',
  counters: 'inv_counters',
  movements: 'inv_movements',
  saleLinks: 'inv_saleLinks',
  purchases: 'inv_purchases',
  counts: 'inv_counts',
  settings: 'inv_settings',
  backups: 'inv_backups',
} as const;

export const invCol = (name: keyof typeof INV_COLLECTIONS): CollectionReference =>
  collection(db, INV_COLLECTIONS[name]);

export const invDoc = (name: keyof typeof INV_COLLECTIONS, id: string): DocumentReference =>
  doc(db, INV_COLLECTIONS[name], id);

export const invCountItemsCol = (sessionId: string): CollectionReference =>
  collection(db, INV_COLLECTIONS.counts, sessionId, 'items');

export const invCountItemDoc = (sessionId: string, variantId: string): DocumentReference =>
  doc(db, INV_COLLECTIONS.counts, sessionId, 'items', variantId);

export function makeBranchStockId(branchId: string, variantId: string): string {
  return `${branchId.slice(0, 60)}__${variantId.slice(0, 60)}`;
}

export function makeSkuDocId(ownerId: string, skuNormalized: string): string {
  const trimmed = skuNormalized.trim();
  const isPureAscii = /^[a-zA-Z0-9_-]+$/.test(trimmed);
  if (isPureAscii) {
    return `${ownerId.slice(0, 28)}__${trimmed.slice(0, 60)}`.slice(0, 120);
  }
  const safeAscii = trimmed.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'sku';
  let hash = 2166136261;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(36);
  return `${ownerId.slice(0, 28)}__${safeAscii}_${hex}`.slice(0, 120);
}

export function makeBarcodeDocId(ownerId: string, barcode: string): string {
  const safeCode = barcode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .slice(0, 64);
  return `${ownerId.slice(0, 48)}__${safeCode}`.slice(0, 128);
}

export function makeBarcodeCounterId(ownerId: string): string {
  return `barcode_${ownerId.slice(0, 80)}`;
}

export function generateInvId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
