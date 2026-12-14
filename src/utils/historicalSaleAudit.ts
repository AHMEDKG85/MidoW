import { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvMovement,
  InvSaleLine,
  InvSaleLink,
  InvVariant,
} from '../inventory/types';
import {
  deriveSaleLinesForCustomer,
  validateInvoiceStockForCompletion,
} from './invoiceCompletion';
import {
  extractCustomerLensRequirements,
  LensMovementRecord,
  LensOrderLedgerEntry,
} from './lensOrders';

export type HistoricalAuditStatus =
  | 'already_deducted'
  | 'pending_deduction'
  | 'insufficient_stock'
  | 'unmatched_items';

export interface HistoricalCompletedInvoiceAudit {
  customer: CustomerRecord;
  status: HistoricalAuditStatus;
  frameExpected: boolean;
  frameDeducted: boolean;
  frameUnmatchedText: boolean;
  frameLines: InvSaleLine[];
  lensExpected: boolean;
  lensDeducted: boolean;
  lensRequirementsCount: number;
  shortageMessages: string[];
  summaryLabel: string;
}

export function auditCompletedHistoricalInvoices(params: {
  customers: CustomerRecord[];
  variants: InvVariant[];
  branchStock: InvBranchStock[];
  branches?: InvBranch[];
  saleLinks: InvSaleLink[];
  movements: InvMovement[];
  lensInventory: LensInventorySnapshot | null;
  lensLedgers: Record<string, LensOrderLedgerEntry>;
  lensMovements: LensMovementRecord[];
  defaultBranchId?: string;
  includeLenses?: boolean;
}): HistoricalCompletedInvoiceAudit[] {
  const {
    customers,
    variants,
    branchStock,
    branches = [],
    saleLinks,
    movements,
    lensInventory,
    lensLedgers,
    lensMovements,
    defaultBranchId = DEFAULT_MAIN_BRANCH_ID,
    includeLenses = false,
  } = params;

  const saleLinkMap = new Map(saleLinks.map((l) => [l.customerId, l]));
  const saleOutMovementCustomers = new Set(
    movements
      .filter((m) => m.type === 'sale_out' && m.refType === 'sale' && m.refId)
      .map((m) => m.refId)
  );
  const lensOutMovementCustomers = new Set(
    lensMovements.filter((m) => m.type === 'sale_out').map((m) => m.customerId)
  );

  const completed = customers
    .filter((c) => c.delivered === true)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  return completed.map((customer) => {
    const existingLink = saleLinkMap.get(customer.id);
    const frameLines = deriveSaleLinesForCustomer({
      customer,
      variants,
      existingSaleLink: existingLink,
    });
    const hasTextFrame =
      Boolean(customer.frame.trim()) &&
      !/^(بدون شمبر|لا يوجد|-)$/.test(customer.frame.trim());
    const frameExpected = frameLines.length > 0;
    const frameDeducted =
      existingLink?.state === 'deducted' || saleOutMovementCustomers.has(customer.id);
    const frameUnmatchedText = !frameExpected && !frameDeducted && hasTextFrame;

    const lensRequirements = includeLenses ? extractCustomerLensRequirements(customer) : [];
    const lensExpected = includeLenses && Boolean(lensInventory) && lensRequirements.length > 0;
    const lensLedger = lensLedgers[customer.id] || null;
    const lensDeducted =
      (lensLedger && lensLedger.state !== 'restored' && lensLedger.allocations.length > 0) ||
      lensOutMovementCustomers.has(customer.id);

    const needsFrameDeduction = frameExpected && !frameDeducted;
    const needsLensDeduction = lensExpected && !lensDeducted;

    if (!needsFrameDeduction && !needsLensDeduction && !frameUnmatchedText) {
      return {
        customer,
        status: 'already_deducted',
        frameExpected,
        frameDeducted: frameExpected ? frameDeducted : true,
        frameUnmatchedText: false,
        frameLines,
        lensExpected,
        lensDeducted: lensExpected ? lensDeducted : true,
        lensRequirementsCount: lensRequirements.length,
        shortageMessages: [],
        summaryLabel: 'مكتمل ومخصوم بالكامل',
      };
    }

    if (frameUnmatchedText && !needsFrameDeduction && !needsLensDeduction) {
      return {
        customer,
        status: 'unmatched_items',
        frameExpected,
        frameDeducted,
        frameUnmatchedText: true,
        frameLines,
        lensExpected,
        lensDeducted,
        lensRequirementsCount: lensRequirements.length,
        shortageMessages: [],
        summaryLabel: 'يحتاج ربط الشمبر بصنف من المخزون قبل الخصم',
      };
    }

    const check = validateInvoiceStockForCompletion({
      customer,
      variants,
      branchStock,
      branchId: existingLink?.branchId || defaultBranchId,
      branches,
      existingSaleLink: existingLink,
      lensInventory,
      previousLensLedger: lensLedger,
      skipLenses: !includeLenses,
    });

    if (!check.ok) {
      return {
        customer,
        status: 'insufficient_stock',
        frameExpected,
        frameDeducted,
        frameUnmatchedText,
        frameLines,
        lensExpected,
        lensDeducted,
        lensRequirementsCount: lensRequirements.length,
        shortageMessages: check.errors,
        summaryLabel: 'رصيد غير كافٍ للخصم الآمن',
      };
    }

    return {
      customer,
      status: frameUnmatchedText ? 'unmatched_items' : 'pending_deduction',
      frameExpected,
      frameDeducted,
      frameUnmatchedText,
      frameLines,
      lensExpected,
      lensDeducted,
      lensRequirementsCount: lensRequirements.length,
      shortageMessages: [],
      summaryLabel: frameUnmatchedText
        ? 'شمبر غير مربوط بصنف مخزون'
        : 'جاهز للخصم وتأكيد المراجعة',
    };
  });
}
