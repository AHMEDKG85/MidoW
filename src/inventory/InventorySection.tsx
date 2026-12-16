import React from 'react';
import { CustomerRecord, LensInventorySnapshot } from '../types/optics';
import { LensMovementRecord, LensOrderLedgerEntry } from '../utils/lensOrders';
import { InventoryStore } from './hooks/useInventoryStore';
import { InventoryShell } from './components/InventoryShell';
import type { ProductShareCardInput } from '../utils/productShareCard';
import type { UiLanguage } from '../types/optics';

interface InventorySectionProps {
  store: InventoryStore;
  customers?: CustomerRecord[];
  lensInventory?: LensInventorySnapshot | null;
  lensLedgers?: Record<string, LensOrderLedgerEntry>;
  lensMovements?: LensMovementRecord[];
  shopName?: string;
  lang?: UiLanguage;
  onShareProductCard?: (input: ProductShareCardInput) => void;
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
  shopName = 'Mido Optics',
  lang,
  onShareProductCard,
  onConfirmHistoricalDeduction,
  onToast,
}) => {
  return (
    <section aria-label={lang === 'en' ? 'Inventory Management' : 'إدارة المخزون'}>
      <InventoryShell
        store={store}
        mode="embedded"
        customers={customers}
        lensInventory={lensInventory}
        lensLedgers={lensLedgers}
        lensMovements={lensMovements}
        shopName={shopName}
        onShareProductCard={onShareProductCard}
        onConfirmHistoricalDeduction={onConfirmHistoricalDeduction}
        onToast={onToast}
      />
    </section>
  );
};

