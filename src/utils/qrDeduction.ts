import { CustomerRecord, InvoiceGlassesItem } from '../types/optics';
import { InvSaleLine } from '../inventory/types';

/**
 * Computes frame sale lines strictly for glasses items that were registered
 * via QR scanner (`qrFrameScanned === true`).
 *
 * Items linked without QR scanning are excluded so stock is never deducted
 * unless the user scanned the frame's QR code.
 */
export function filterQrScannedFrameLines(
  glassesItems: InvoiceGlassesItem[] | undefined,
  inventoryLines: InvSaleLine[] | undefined
): InvSaleLine[] {
  if (!Array.isArray(glassesItems) || glassesItems.length === 0) return [];
  if (!Array.isArray(inventoryLines) || inventoryLines.length === 0) return [];

  const qrQtyByVariant = new Map<string, number>();
  for (const item of glassesItems) {
    if (item.qrFrameScanned !== true || !item.invVariantId) continue;
    const qty = Math.max(1, Math.trunc(Number(item.invQty) || 1));
    qrQtyByVariant.set(
      item.invVariantId,
      (qrQtyByVariant.get(item.invVariantId) || 0) + qty
    );
  }

  if (qrQtyByVariant.size === 0) return [];

  const filtered: InvSaleLine[] = [];
  for (const line of inventoryLines) {
    const allowedQty = qrQtyByVariant.get(line.variantId);
    if (!allowedQty || allowedQty <= 0) continue;
    const takeQty = Math.min(Math.max(1, Math.trunc(Number(line.qty) || 1)), allowedQty);
    filtered.push({
      ...line,
      qty: takeQty,
    });
    const remaining = allowedQty - takeQty;
    if (remaining > 0) {
      qrQtyByVariant.set(line.variantId, remaining);
    } else {
      qrQtyByVariant.delete(line.variantId);
    }
  }

  return filtered;
}

export function hasAnyQrScannedFrame(
  customer: Pick<CustomerRecord, 'glassesItems'> | undefined | null
): boolean {
  if (!customer || !Array.isArray(customer.glassesItems)) return false;
  return customer.glassesItems.some(
    (item) => item.qrFrameScanned === true && Boolean(item.invVariantId)
  );
}

export function hasAnyQrScannedLens(
  customer: Pick<CustomerRecord, 'glassesItems'> | undefined | null
): boolean {
  if (!customer || !Array.isArray(customer.glassesItems)) return false;
  return customer.glassesItems.some(
    (item) => item.qrLensRScanned === true || item.qrLensLScanned === true
  );
}
