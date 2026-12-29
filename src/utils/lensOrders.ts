import {
  CustomerRecord,
  EyeTuple,
  InvoiceGlassesItem,
  LensInventorySnapshot,
  LensSheet,
  ORDER_READY_STAGE,
} from '../types/optics';
import {
  checkEyeLensAvailability,
  hasMatchingLensSheetInSnapshot,
  normalizeCustomerStageValue,
} from './optics';

export const MIDO_LENS_GITHUB_URL = 'https://github.com/AHMEDKG85/lens-inventory.git';

export type LensEyeUsageRole = 'distance' | 'reading';
export type LensMovementType = 'sale_out' | 'sale_restore';
export type LensDeductionEyeMode = 'both' | 'R' | 'L';

export interface LensEyeOptionInfo {
  eye: 'R' | 'L';
  lensType: string;
  sph: string;
  cyl: string;
  qty: number;
  availableQty: number;
  status: 'in-stock' | 'low-stock' | 'out-of-stock' | 'missing-sheet' | 'invalid';
}

export interface LensEyeDeductionSummary {
  rightItems: LensEyeOptionInfo[];
  leftItems: LensEyeOptionInfo[];
  hasRight: boolean;
  hasLeft: boolean;
  shouldPrompt: boolean;
}

export interface LensEyeRequirement {
  key: string;
  glassesIndex: number;
  eye: 'R' | 'L';
  usageRole: LensEyeUsageRole;
  tuple: EyeTuple;
  sph: string;
  cyl: string;
  axis: string;
  preferredLensName: string;
  preferredSheetId?: string;
  qrScanned?: boolean;
  qty: number;
}

export interface LensCellAllocation {
  sheetId: string;
  sheetName: string;
  cellKey: string;
  qty: number;
}

export interface LensCellDelta {
  sheetId: string;
  sheetName: string;
  cellKey: string;
  delta: number;
}

export interface LensMovementRecord {
  id: string;
  ownerId?: string;
  type: LensMovementType;
  customerId: string;
  customerName: string;
  sheetId: string;
  sheetName: string;
  cellKey: string;
  qtyBefore: number;
  qtyAfter: number;
  delta: number;
  reason: string;
  createdAtMs: number;
}

export interface LensShortageItem {
  key: string;
  eye: 'R' | 'L';
  usageRole: LensEyeUsageRole;
  lensType: string;
  sph: string;
  cyl: string;
  requiredQty: number;
  availableQty: number;
  message: string;
}

export type LensMissingOrderStatus = 'pending' | 'ordered' | 'fulfilled' | 'cancelled';

export interface LensMissingOrder {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  glassesIndex: number;
  eye: 'R' | 'L';
  usageRole: LensEyeUsageRole;
  lensType: string;
  sph: string;
  cyl: string;
  axis: string;
  qty: number;
  status: LensMissingOrderStatus;
  sourceNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LensOrderLedgerEntry {
  customerId: string;
  ownerId?: string;
  state?: 'deducted' | 'restored';
  allocations: LensCellAllocation[];
  deductedAtMs?: number;
  restoredAtMs?: number;
  updatedAtMs: number;
}

export interface LensOrdersState {
  ledgerByCustomerId: Record<string, LensOrderLedgerEntry>;
  missingOrders: LensMissingOrder[];
  movements?: LensMovementRecord[];
}

export interface LensDeductionPlan {
  skippedReason?: 'no-inventory' | 'no-requirements';
  blocked?: boolean;
  shortageMessage?: string;
  shortages: LensShortageItem[];
  requirements: LensEyeRequirement[];
  allocations: LensCellAllocation[];
  netDeltas: LensCellDelta[];
  movementRecords: LensMovementRecord[];
  missingOrders: LensMissingOrder[];
  deductedCount: number;
  restoredCount: number;
}

function hasAnyTuplePower(tuple?: EyeTuple | null): boolean {
  if (!tuple) return false;
  const s = String(tuple[0] ?? '').trim();
  const c = String(tuple[1] ?? '').trim();
  return (s !== '' && s !== '-') || (c !== '' && c !== '-');
}

function sanitizePowerDisplay(raw: string | undefined): string {
  const clean = String(raw ?? '').trim();
  return clean || '-';
}

function sanitizeMovementToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

export function buildLensMovementId(
  customerId: string,
  sheetId: string,
  cellKey: string,
  type: LensMovementType,
  revisionTag?: string
): string {
  const cust = sanitizeMovementToken(customerId).slice(-24) || 'cust';
  const sheet = sanitizeMovementToken(sheetId).slice(0, 20) || 'sheet';
  const cell = sanitizeMovementToken(cellKey.replace('|', '_')).slice(0, 20) || 'cell';
  const tag = type === 'sale_out' ? 'out' : 'in';
  const rev = revisionTag ? `_${sanitizeMovementToken(revisionTag).slice(0, 12)}` : '';
  return `lm_${cust}_${sheet}_${cell}_${tag}${rev}`.slice(0, 96);
}

export function extractCustomerLensRequirements(
  customer: CustomerRecord
): LensEyeRequirement[] {
  const items: InvoiceGlassesItem[] =
    Array.isArray(customer.glassesItems) && customer.glassesItems.length > 0
      ? customer.glassesItems
      : [
          {
            id: 'legacy-0',
            usageType: customer.usageType || '',
            frame: customer.frame || '',
            lens: customer.lens || '',
            framePrice: Number(customer.framePrice) || 0,
            lensPrice: Number(customer.lensPrice) || 0,
            r: customer.r,
            l: customer.l,
            readingR: customer.readingR,
            readingL: customer.readingL,
            add: customer.add,
            ipd: customer.ipd,
          },
        ];

  const reqs: LensEyeRequirement[] = [];
  items.forEach((item, glassesIndex) => {
    const preferredLensName = String(
      item.lens || (items.length === 1 ? customer.lens : '') || ''
    ).trim();
    const isReadingOnly = item.usageType === 'reading';
    const primaryRole: LensEyeUsageRole = isReadingOnly ? 'reading' : 'distance';
    const unitsPerEye = Math.max(1, Math.trunc(Number(item.invQty) || 1));

    if (hasAnyTuplePower(item.r)) {
      reqs.push({
        key: `${glassesIndex}:${primaryRole}:R`,
        glassesIndex,
        eye: 'R',
        usageRole: primaryRole,
        tuple: item.r,
        sph: sanitizePowerDisplay(item.r[0]),
        cyl: sanitizePowerDisplay(item.r[1]),
        axis: sanitizePowerDisplay(item.r[2]),
        preferredLensName,
        ...(item.qrLensRSheetId ? { preferredSheetId: item.qrLensRSheetId } : {}),
        ...(item.qrLensRScanned ? { qrScanned: true } : {}),
        qty: unitsPerEye,
      });
    }

    if (hasAnyTuplePower(item.l)) {
      reqs.push({
        key: `${glassesIndex}:${primaryRole}:L`,
        glassesIndex,
        eye: 'L',
        usageRole: primaryRole,
        tuple: item.l,
        sph: sanitizePowerDisplay(item.l[0]),
        cyl: sanitizePowerDisplay(item.l[1]),
        axis: sanitizePowerDisplay(item.l[2]),
        preferredLensName,
        ...(item.qrLensLSheetId ? { preferredSheetId: item.qrLensLSheetId } : {}),
        ...(item.qrLensLScanned ? { qrScanned: true } : {}),
        qty: unitsPerEye,
      });
    }

    const hasSeparateReading =
      item.usageType === 'distance_reading' ||
      hasAnyTuplePower(item.readingR) ||
      hasAnyTuplePower(item.readingL);

    if (hasSeparateReading && item.readingR && hasAnyTuplePower(item.readingR)) {
      reqs.push({
        key: `${glassesIndex}:reading:R`,
        glassesIndex,
        eye: 'R',
        usageRole: 'reading',
        tuple: item.readingR,
        sph: sanitizePowerDisplay(item.readingR[0]),
        cyl: sanitizePowerDisplay(item.readingR[1]),
        axis: sanitizePowerDisplay(item.readingR[2]),
        preferredLensName,
        qty: unitsPerEye,
      });
    }

    if (hasSeparateReading && item.readingL && hasAnyTuplePower(item.readingL)) {
      reqs.push({
        key: `${glassesIndex}:reading:L`,
        glassesIndex,
        eye: 'L',
        usageRole: 'reading',
        tuple: item.readingL,
        sph: sanitizePowerDisplay(item.readingL[0]),
        cyl: sanitizePowerDisplay(item.readingL[1]),
        axis: sanitizePowerDisplay(item.readingL[2]),
        preferredLensName,
        qty: unitsPerEye,
      });
    }
  });

  return reqs;
}

export function cloneLensInventorySnapshot(
  snapshot: LensInventorySnapshot
): LensInventorySnapshot {
  const sheets: Record<string, LensSheet> = {};
  for (const [id, sheet] of Object.entries(snapshot.sheets)) {
    sheets[id] = {
      ...sheet,
      rows: [...sheet.rows],
      cols: [...sheet.cols],
      q: { ...sheet.q },
    };
  }
  return {
    ...snapshot,
    sheets,
    sheetOrder: [...snapshot.sheetOrder],
    lowThresholds: { ...snapshot.lowThresholds },
  };
}

function makeMissingOrderId(customerId: string, reqKey: string): string {
  return `lmo_${customerId}_${reqKey.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

export function hasActiveDeductedLenses(
  ledgerEntry?: LensOrderLedgerEntry | null
): boolean {
  if (!ledgerEntry || ledgerEntry.state === 'restored') return false;
  return (
    Array.isArray(ledgerEntry.allocations) &&
    ledgerEntry.allocations.some((item) => Math.floor(Number(item.qty) || 0) > 0)
  );
}

export function getDeductedLensesCount(
  ledgerEntry?: LensOrderLedgerEntry | null
): number {
  if (!hasActiveDeductedLenses(ledgerEntry)) return 0;
  return (ledgerEntry?.allocations || []).reduce(
    (sum, item) => sum + Math.max(0, Math.floor(Number(item.qty) || 0)),
    0
  );
}

export function shouldSyncOrderLensDeductions(params: {
  status: number;
  delivered?: boolean;
  isNewCustomer?: boolean;
  stageJustBecameReady?: boolean;
  hasExistingLensLedger: boolean;
  orderLensInputsChanged?: boolean;
}): boolean {
  const isReadyOrDelivered =
    normalizeCustomerStageValue(params.status) === ORDER_READY_STAGE ||
    Boolean(params.delivered);
  if (!isReadyOrDelivered) {
    return false;
  }
  return Boolean(
    params.hasExistingLensLedger ||
      params.stageJustBecameReady ||
      params.isNewCustomer ||
      params.orderLensInputsChanged
  );
}

function serializeTupleForLensDiff(tuple?: EyeTuple | null): string {
  if (!tuple) return '|-|-';
  const s = String(tuple[0] ?? '').trim() || '-';
  const c = String(tuple[1] ?? '').trim() || '-';
  return `${s}|${c}`;
}

export function didCustomerLensInputsChange(
  prev: CustomerRecord | null | undefined,
  next: CustomerRecord
): boolean {
  if (!prev) return false;
  const prevReqs = extractCustomerLensRequirements(prev);
  const nextReqs = extractCustomerLensRequirements(next);
  if (prevReqs.length !== nextReqs.length) return true;
  for (let i = 0; i < nextReqs.length; i += 1) {
    const a = prevReqs[i];
    const b = nextReqs[i];
    if (
      a.key !== b.key ||
      a.preferredLensName !== b.preferredLensName ||
      a.qty !== b.qty ||
      serializeTupleForLensDiff(a.tuple) !== serializeTupleForLensDiff(b.tuple)
    ) {
      return true;
    }
  }
  return false;
}

export function getLensEyeDeductionSummary(params: {
  customer: CustomerRecord;
  inventory: LensInventorySnapshot | null;
  requirePreferredSheetMatch?: boolean;
}): LensEyeDeductionSummary {
  const { customer, inventory, requirePreferredSheetMatch = false } = params;
  if (!inventory) {
    return {
      rightItems: [],
      leftItems: [],
      hasRight: false,
      hasLeft: false,
      shouldPrompt: false,
    };
  }

  const allReqs = extractCustomerLensRequirements(customer);
  const rightItems: LensEyeOptionInfo[] = [];
  const leftItems: LensEyeOptionInfo[] = [];

  for (const req of allReqs) {
    if (
      requirePreferredSheetMatch &&
      !hasMatchingLensSheetInSnapshot(inventory, req.preferredLensName)
    ) {
      continue;
    }

    const availability = checkEyeLensAvailability(
      req.eye,
      req.tuple,
      inventory,
      req.preferredLensName
    );
    const info: LensEyeOptionInfo = {
      eye: req.eye,
      lensType: req.preferredLensName || availability.sheetName || 'عدسة طبية',
      sph: req.sph,
      cyl: req.cyl,
      qty: Math.max(1, Math.trunc(Number(req.qty) || 1)),
      availableQty:
        availability.status === 'in-stock' || availability.status === 'low-stock'
          ? Math.max(0, Math.floor(Number(availability.qty) || 0))
          : 0,
      status:
        availability.status === 'in-stock' ||
        availability.status === 'low-stock' ||
        availability.status === 'invalid'
          ? availability.status
          : availability.status === 'order-needed'
            ? 'out-of-stock'
            : 'missing-sheet',
    };

    if (req.eye === 'R') {
      rightItems.push(info);
    } else {
      leftItems.push(info);
    }
  }

  const hasRight = rightItems.length > 0;
  const hasLeft = leftItems.length > 0;
  return {
    rightItems,
    leftItems,
    hasRight,
    hasLeft,
    shouldPrompt: hasRight && hasLeft,
  };
}

export function shouldPromptLensEyeDeduction(params: {
  customer: CustomerRecord;
  inventory: LensInventorySnapshot | null;
  requirePreferredSheetMatch?: boolean;
}): boolean {
  return getLensEyeDeductionSummary(params).shouldPrompt;
}

export function evaluateAndPlanCustomerLensDeduction(params: {
  customer: CustomerRecord;
  inventory: LensInventorySnapshot | null;
  previousLedgerEntry?: LensOrderLedgerEntry | null;
  strictStockCheck?: boolean;
  requirePreferredSheetMatch?: boolean;
  qrScannedOnly?: boolean;
  eyeMode?: LensDeductionEyeMode;
  ownerId?: string;
  nowMs?: number;
}): LensDeductionPlan {
  const {
    customer,
    inventory,
    previousLedgerEntry = null,
    strictStockCheck = false,
    requirePreferredSheetMatch = false,
    qrScannedOnly = false,
    eyeMode = 'both',
    ownerId,
    nowMs = Date.now(),
  } = params;
  const allRequirements = extractCustomerLensRequirements(customer);
  const eyeFilteredRequirements =
    eyeMode === 'R'
      ? allRequirements.filter((r) => r.eye === 'R')
      : eyeMode === 'L'
        ? allRequirements.filter((r) => r.eye === 'L')
        : allRequirements;
  const requirements = qrScannedOnly
    ? eyeFilteredRequirements.filter((r) => r.qrScanned === true)
    : eyeFilteredRequirements;

  if (!inventory) {
    return {
      skippedReason: 'no-inventory',
      blocked: false,
      shortages: [],
      requirements,
      allocations: previousLedgerEntry?.allocations || [],
      netDeltas: [],
      movementRecords: [],
      missingOrders: [],
      deductedCount: 0,
      restoredCount: 0,
    };
  }

  const workingInventory = cloneLensInventorySnapshot(inventory);
  const previousByCell = new Map<
    string,
    { sheetId: string; sheetName: string; cellKey: string; qty: number }
  >();

  if (
    previousLedgerEntry &&
    previousLedgerEntry.state !== 'restored' &&
    Array.isArray(previousLedgerEntry.allocations)
  ) {
    for (const prev of previousLedgerEntry.allocations) {
      const sheet = workingInventory.sheets[prev.sheetId];
      const safeQty = Math.max(0, Math.floor(Number(prev.qty) || 0));
      if (sheet && safeQty > 0) {
        sheet.q[prev.cellKey] = Math.max(0, Math.floor(Number(sheet.q[prev.cellKey]) || 0)) + safeQty;
      }
      if (safeQty > 0) {
        const key = `${prev.sheetId}::${prev.cellKey}`;
        const existing = previousByCell.get(key);
        if (existing) {
          existing.qty += safeQty;
        } else {
          previousByCell.set(key, {
            sheetId: prev.sheetId,
            sheetName: prev.sheetName,
            cellKey: prev.cellKey,
            qty: safeQty,
          });
        }
      }
    }
  }

  const newByCell = new Map<
    string,
    { sheetId: string; sheetName: string; cellKey: string; qty: number }
  >();
  const missingOrders: LensMissingOrder[] = [];
  const shortages: LensShortageItem[] = [];

  for (const req of requirements) {
    const exactScannedSheet =
      req.preferredSheetId && workingInventory.sheets[req.preferredSheetId]
        ? workingInventory.sheets[req.preferredSheetId]
        : null;
    const effectivePreferredLensName =
      exactScannedSheet?.name || req.preferredLensName;

    if (
      requirePreferredSheetMatch &&
      !exactScannedSheet &&
      !hasMatchingLensSheetInSnapshot(workingInventory, effectivePreferredLensName)
    ) {
      continue;
    }

    const reqQty = Math.max(1, Math.trunc(Number(req.qty) || 1));
    const lookupInventory: LensInventorySnapshot = exactScannedSheet
      ? {
          ...workingInventory,
          sheets: { [exactScannedSheet.id]: exactScannedSheet },
          sheetOrder: [exactScannedSheet.id],
        }
      : workingInventory;
    const availability = checkEyeLensAvailability(
      req.eye,
      req.tuple,
      lookupInventory,
      effectivePreferredLensName
    );

    if (availability.status === 'invalid') {
      shortages.push({
        key: req.key,
        eye: req.eye,
        usageRole: req.usageRole,
        lensType: req.preferredLensName || 'عدسة طبية',
        sph: req.sph,
        cyl: req.cyl,
        requiredQty: reqQty,
        availableQty: 0,
        message: `العين ${req.eye === 'R' ? 'اليمين' : 'الشمال'}: ${availability.message}`,
      });
      continue;
    }

    let takenQty = 0;
    if (
      (availability.status === 'in-stock' || availability.status === 'low-stock') &&
      availability.sheetId
    ) {
      const targetSheet = workingInventory.sheets[availability.sheetId];
      const cellKey = availability.matchedCellKey || `${availability.sph}|${availability.cyl}`;
      const availQty = Math.floor(Number(targetSheet?.q[cellKey]) || 0);
      if (targetSheet && availQty > 0) {
        takenQty = Math.min(availQty, reqQty);
        targetSheet.q[cellKey] = availQty - takenQty;
        const mapKey = `${availability.sheetId}::${cellKey}`;
        const existing = newByCell.get(mapKey);
        if (existing) {
          existing.qty += takenQty;
        } else {
          newByCell.set(mapKey, {
            sheetId: availability.sheetId,
            sheetName: availability.sheetName || targetSheet.name,
            cellKey,
            qty: takenQty,
          });
        }
      }
    }

    const remainingShort = reqQty - takenQty;
    if (remainingShort > 0) {
      const eyeLabel = req.eye === 'R' ? 'اليمين (R)' : 'الشمال (L)';
      const roleLabel = req.usageRole === 'reading' ? 'قراءة' : 'مسافات';
      const lensLabel = req.preferredLensName || 'العدسة المطلوبة';
      shortages.push({
        key: req.key,
        eye: req.eye,
        usageRole: req.usageRole,
        lensType: lensLabel,
        sph: req.sph,
        cyl: req.cyl,
        requiredQty: reqQty,
        availableQty: takenQty,
        message: `رصيد عدسات ${lensLabel} غير كافٍ للعين ${eyeLabel} (${roleLabel} · SPH ${req.sph} | CYL ${req.cyl}): المتوفر ${takenQty} والمطلوب ${reqQty}`,
      });

      if (!strictStockCheck) {
        missingOrders.push({
          id: makeMissingOrderId(customer.id, req.key),
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone || '',
          glassesIndex: req.glassesIndex,
          eye: req.eye,
          usageRole: req.usageRole,
          lensType: req.preferredLensName || 'عدسة طبية',
          sph: req.sph,
          cyl: req.cyl,
          axis: req.axis,
          qty: remainingShort,
          status: 'pending',
          sourceNote: 'طلب الكمية الناقصة فقط',
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
        });
      }
    }
  }

  if (strictStockCheck && shortages.length > 0) {
    return {
      skippedReason: undefined,
      blocked: true,
      shortageMessage: shortages.map((s) => s.message).join(' | '),
      shortages,
      requirements,
      allocations: previousLedgerEntry?.allocations || [],
      netDeltas: [],
      movementRecords: [],
      missingOrders: [],
      deductedCount: 0,
      restoredCount: 0,
    };
  }

  const allocations = Array.from(newByCell.values());
  const allKeys = new Set([...previousByCell.keys(), ...newByCell.keys()]);
  const netDeltas: LensCellDelta[] = [];
  const movementRecords: LensMovementRecord[] = [];
  const isInitialDeduction = previousByCell.size === 0;
  const revTag = isInitialDeduction ? undefined : nowMs.toString(36);
  let seq = 0;

  for (const key of allKeys) {
    const prev = previousByCell.get(key);
    const next = newByCell.get(key);
    const delta = (prev?.qty || 0) - (next?.qty || 0);
    if (delta !== 0) {
      const sheetId = next?.sheetId || prev!.sheetId;
      const sheetName = next?.sheetName || prev!.sheetName;
      const cellKey = next?.cellKey || prev!.cellKey;
      netDeltas.push({
        sheetId,
        sheetName,
        cellKey,
        delta,
      });

      const qtyBefore = Math.max(0, Math.floor(Number(inventory.sheets[sheetId]?.q[cellKey]) || 0));
      const qtyAfter = Math.max(0, qtyBefore + delta);
      const movType: LensMovementType = delta < 0 ? 'sale_out' : 'sale_restore';
      movementRecords.push({
        id: buildLensMovementId(customer.id, sheetId, cellKey, movType, revTag),
        ...(ownerId ? { ownerId } : {}),
        type: movType,
        customerId: customer.id,
        customerName: customer.name || 'عميل',
        sheetId,
        sheetName,
        cellKey,
        qtyBefore,
        qtyAfter,
        delta,
        reason:
          delta < 0
            ? `${isInitialDeduction ? 'صرف فاتورة بيع' : 'تعديل فاتورة بيع — صرف'} #${customer.id}`
            : `تعديل فاتورة بيع — استرجاع عدسات #${customer.id}`,
        createdAtMs: nowMs + seq,
      });
      seq += 1;
    }
  }

  const deductedCount = allocations.reduce((sum, item) => sum + item.qty, 0);
  const restoredCount = netDeltas
    .filter((d) => d.delta > 0)
    .reduce((sum, d) => sum + d.delta, 0);

  return {
    skippedReason: requirements.length === 0 ? 'no-requirements' : undefined,
    blocked: false,
    shortages,
    requirements,
    allocations,
    netDeltas,
    movementRecords,
    missingOrders,
    deductedCount,
    restoredCount,
  };
}

export function applyLensCellDeltasToSnapshot(
  snapshot: LensInventorySnapshot,
  deltas: LensCellDelta[],
  nowMs = Date.now()
): LensInventorySnapshot {
  if (deltas.length === 0) return snapshot;
  const cloned = cloneLensInventorySnapshot(snapshot);
  for (const item of deltas) {
    const sheet = cloned.sheets[item.sheetId];
    if (!sheet) continue;
    const current = Math.floor(Number(sheet.q[item.cellKey]) || 0);
    const nextQty = Math.max(0, current + Math.trunc(item.delta));
    if (nextQty > 0) {
      sheet.q[item.cellKey] = nextQty;
    } else {
      delete sheet.q[item.cellKey];
    }
  }
  cloned.updatedAt = nowMs;
  return cloned;
}

export function buildRestoreLensDeltas(
  ledgerEntry?: LensOrderLedgerEntry | null
): LensCellDelta[] {
  if (
    !ledgerEntry ||
    ledgerEntry.state === 'restored' ||
    !Array.isArray(ledgerEntry.allocations)
  ) {
    return [];
  }
  return ledgerEntry.allocations
    .filter((item) => item.qty > 0)
    .map((item) => ({
      sheetId: item.sheetId,
      sheetName: item.sheetName,
      cellKey: item.cellKey,
      delta: Math.abs(Math.trunc(item.qty)),
    }));
}

export function buildRestoreLensMovementRecords(params: {
  customerId: string;
  customerName: string;
  ledgerEntry?: LensOrderLedgerEntry | null;
  inventory?: LensInventorySnapshot | null;
  ownerId?: string;
  reason?: string;
  nowMs?: number;
}): LensMovementRecord[] {
  const {
    customerId,
    customerName,
    ledgerEntry,
    inventory,
    ownerId,
    reason = `استرجاع عدسات فاتورة #${customerId}`,
    nowMs = Date.now(),
  } = params;
  const deltas = buildRestoreLensDeltas(ledgerEntry);
  if (deltas.length === 0) return [];
  const revTag = nowMs.toString(36);
  return deltas.map((d, idx) => {
    const qtyBefore = inventory
      ? Math.max(0, Math.floor(Number(inventory.sheets[d.sheetId]?.q[d.cellKey]) || 0))
      : 0;
    const qtyAfter = qtyBefore + d.delta;
    return {
      id: buildLensMovementId(customerId, d.sheetId, d.cellKey, 'sale_restore', revTag),
      ...(ownerId ? { ownerId } : {}),
      type: 'sale_restore',
      customerId,
      customerName: customerName || 'عميل',
      sheetId: d.sheetId,
      sheetName: d.sheetName,
      cellKey: d.cellKey,
      qtyBefore,
      qtyAfter,
      delta: d.delta,
      reason,
      createdAtMs: nowMs + idx,
    };
  });
}

export function mergeMissingLensOrdersForCustomer(
  existingOrders: LensMissingOrder[],
  customerId: string,
  nextOrders: LensMissingOrder[],
  nowMs = Date.now()
): LensMissingOrder[] {
  const others = existingOrders.filter((o) => o.customerId !== customerId);
  const previousForCustomer = new Map(
    existingOrders
      .filter((o) => o.customerId === customerId)
      .map((o) => [o.id, o])
  );

  const mergedForCustomer = nextOrders.map((item) => {
    const prev = previousForCustomer.get(item.id);
    if (
      prev &&
      (prev.status === 'ordered' || prev.status === 'fulfilled') &&
      prev.sph === item.sph &&
      prev.cyl === item.cyl &&
      prev.lensType === item.lensType
    ) {
      return {
        ...item,
        status: prev.status,
        createdAtMs: prev.createdAtMs,
        updatedAtMs: nowMs,
      };
    }
    return item;
  });

  return [...mergedForCustomer, ...others].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function formatMissingLensOrderSummary(order: LensMissingOrder): string {
  const eyeLabel = order.eye === 'R' ? 'يمين (R)' : 'شمال (L)';
  const roleLabel = order.usageRole === 'reading' ? 'قراءة' : 'مسافات';
  return [
    `طلب عدسة ناقصة فقط (كمية: ${order.qty})`,
    `العميل: ${order.customerName}`,
    `العين: ${eyeLabel} — ${roleLabel}`,
    `نوع العدسة: ${order.lensType || 'عدسة طبية'}`,
    `المقاس: SPH ${order.sph} | CYL ${order.cyl} | AXIS ${order.axis}`,
  ].join('\n');
}
