import React from 'react';
import { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import { LensMovementRecord, LensOrderLedgerEntry } from '../utils/lensOrders';
import { InventoryStore } from './hooks/useInventoryStore';
import { InventoryShell } from './components/InventoryShell';

interface InventorySectionProps {
  store: InventoryStore;
  customers?: CustomerRecord[];
  lensInventory?: LensInventorySnapshot | null;
  lensLedgers?: Record<string, LensOrderLedgerEntry>;
  lensMovements?: LensMovementRecord[];
  onConfirmHistoricalDeduction?: (
    customerId: string
  ) => Promise<{ ok: boolean; message: string }>;
  onToast: (msg: string) => void;
}

export const InventorySection: React.FC<InventorySectionProps> = ({
  store,
  customers = [],
  lensInventory = null,
  lensLedgers = {},
  lensMovements = [],
  onConfirmHistoricalDeduction,
  onToast,
}) => {
  return (
    <section aria-label="إدارة المخزون">
      <InventoryShell
        store={store}
        mode="embedded"
        customers={customers}
        lensInventory={lensInventory}
        lensLedgers={lensLedgers}
        lensMovements={lensMovements}
        onConfirmHistoricalDeduction={onConfirmHistoricalDeduction}
        onToast={onToast}
      />
    </section>
  );
};

