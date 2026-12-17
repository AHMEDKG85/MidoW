import type {
  AssistantActionType,
  AssistantSuggestedAction,
  AssistantWebSource,
  FashionIntelligenceReport,
} from '../../server/assistantService';
import type {
  AllowedChatModel,
  AllowedLiveVoice,
  ExtractedPagePreview,
  ProductImageCard,
  ProviderHealthStatus,
  AiEventLogEntry,
  AiUsageSummary,
} from '../../server/aiProviders';

export const CLIENT_MUTATION_ACTION_TYPES = new Set<AssistantActionType>([
  'create_customer',
  'update_customer_phone',
  'create_inventory_product',
  'create_repair',
  'add_price_item',
  'advance_stage',
  'deliver_customer',
  'advance_repair_stage',
  'deliver_repair',
]);

export type MidoAiLanguagePref = 'auto' | 'ar' | 'en';
export type MidoAiSpeedMode = 'fast' | 'balanced';
export type MidoAiPanelTab = 'chat' | 'search' | 'gallery' | 'fashion_bi';
export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'error';

export interface MidoAiPreferences {
  language: MidoAiLanguagePref;
  preferredModel: AllowedChatModel;
  speedMode?: MidoAiSpeedMode;
  voiceName: AllowedLiveVoice;
  allowWebSearch: boolean;
  autoSpeakReplies: boolean;
  dailyLimit: number;
  minuteLimit: number;
}

export const DEFAULT_MIDO_AI_PREFERENCES: MidoAiPreferences = {
  language: 'auto',
  preferredModel: 'gemini-4-hydrogen',
  speedMode: 'fast',
  voiceName: 'Kore',
  allowWebSearch: true,
  autoSpeakReplies: false,
  dailyLimit: 250,
  minuteLimit: 20,
};

export interface PendingConfirmationItem {
  id: string;
  action: AssistantSuggestedAction;
  title: string;
  summaryLines: Array<{ label: string; value: string }>;
  createdAtMs: number;
}

export interface LiveTranscriptItem {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  atMs: number;
}

export interface LensSearchCellResult {
  sheetId: string;
  sheetName: string;
  polarity: 'plus' | 'minus' | 'mix' | 'any';
  sph: string;
  cyl: string;
  qty: number;
  threshold: number;
  isLowStock: boolean;
  tags: string[];
}

export interface BusinessIntelligenceSnapshot {
  generatedAtIso: string;
  todayIso: string;
  todayOrdersCount: number;
  todayRevenue: number;
  todayCollected: number;
  newCustomersThisMonth: number;
  thisMonthKey: string;
  thisMonthOrders: number;
  thisMonthRevenue: number;
  prevMonthKey: string;
  prevMonthOrders: number;
  prevMonthRevenue: number;
  monthGrowthPct: number | null;
  totalInvoicesCount: number;
  totalSales: number;
  totalCollected: number;
  totalRemaining: number;
  avgInvoiceValue: number;
  collectionRatePct: number;
  activeOrdersCount: number;
  readyForPickupCount: number;
  undeliveredCount: number;
  activeRepairsCount: number;
  repairTotalSales: number;
  repeatCustomersCount: number;
  uniqueCustomersCount: number;
  topSellingFrames: Array<{ name: string; count: number; revenue: number }>;
  topSellingLenses: Array<{ name: string; count: number; revenue: number }>;
  slowMovingFrames: Array<{
    id: string;
    name: string;
    brand: string;
    colorName: string;
    qty: number;
    price: number;
    stockValue: number;
  }>;
  lowStockFrames: Array<{
    id: string;
    name: string;
    brand: string;
    colorName: string;
    qty: number;
    threshold: number;
    price: number;
  }>;
  lowStockLenses: LensSearchCellResult[];
  monthlySeries: Array<{
    month: string;
    label: string;
    orders: number;
    revenue: number;
    collected: number;
  }>;
  reorderSuggestions: Array<{
    kind: 'frame' | 'lens';
    title: string;
    detail: string;
    currentQty: number;
    suggestedOrderQty: number;
    priority: 'urgent' | 'soon';
  }>;
}

export type {
  AiEventLogEntry,
  AiUsageSummary,
  AllowedChatModel,
  AllowedLiveVoice,
  AssistantSuggestedAction,
  AssistantWebSource,
  ExtractedPagePreview,
  FashionIntelligenceReport,
  ProductImageCard,
  ProviderHealthStatus,
};
