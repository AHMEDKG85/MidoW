export type OrderStepKey =
  | 'received'
  | 'lenses_ordered'
  | 'lenses_arrived'
  | 'fitting'
  | 'ready'
  | 'delivered';

export interface LocalizedText {
  ar: string;
  en: string;
}

export interface TrackingTimelineStep {
  step: Exclude<OrderStepKey, 'delivered'>;
  completedAt: number | null;
}

export type OpticalUsageCategory = 'distance' | 'reading' | 'sunglasses' | 'accessory' | 'other';

export interface PublicOrderProductInfo {
  category: OpticalUsageCategory;
  frameName: string;
  frameColor: LocalizedText;
  lensType: LocalizedText;
  usageType: 'distance' | 'reading' | '';
  quantity: number;
  orderNote: LocalizedText;
}

export interface PublicTrackedOrder {
  orderNumber: string;
  orderDate: string;
  expectedPickupDate: string;
  status: OrderStepKey;
  statusIndex: number;
  delivered: boolean;
  branchName: LocalizedText;
  product: PublicOrderProductInfo;
  timeline: TrackingTimelineStep[];
}

export type TrackingSyncSourceMode = 'firebase-rtdb';
