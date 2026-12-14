export type TrackingLanguage = 'ar' | 'en';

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
  usageType: 'distance' | 'reading' | 'distance_reading' | '';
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

export type VerificationSourceMode = 'firebase-rtdb' | 'preview-sandbox';

export interface TrackingVerifySuccessResponse {
  ok: true;
  source: VerificationSourceMode;
  order: PublicTrackedOrder;
}

export interface TrackingVerifyErrorResponse {
  ok: false;
  code:
    | 'INVALID_INPUT'
    | 'INVALID_CREDENTIALS'
    | 'RATE_LIMITED'
    | 'SERVICE_UNAVAILABLE';
  error: LocalizedText;
  retryAfterSeconds?: number;
}

export type TrackingVerifyResponse =
  | TrackingVerifySuccessResponse
  | TrackingVerifyErrorResponse;

export interface TrackingHealthResponse {
  ok: true;
  service: 'mido-optics-tracking';
  source: VerificationSourceMode;
  sandboxEnabled: boolean;
}
