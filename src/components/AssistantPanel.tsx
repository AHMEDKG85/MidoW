import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  Building2,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  ImagePlus,
  Keyboard,
  Loader2,
  MessageCircle,
  MessagesSquare,
  Mic,
  Moon,
  Navigation,
  PhoneCall,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sliders,
  Sparkles,
  Square,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AssistantActionPayload,
  AssistantActionType,
  AssistantImageAttachment,
  AssistantSuggestedAction,
  AssistantWebSource,
  AssistantWhatsappDraft,
  FashionIntelligenceReport,
} from '../../server/assistantService';
import type { ProductImageCard } from '../../server/aiProviders';
import type { InvBranch, InvCategory, InvModel, InvMovement, InvVariant } from '../inventory/types';
import type { LensMissingOrder } from '../utils/lensOrders';
import { auth } from '../lib/firebase';
import type {
  CustomerRecord,
  LensInventorySnapshot,
  NavPage,
  OrderFeedbackRecord,
  PriceItem,
  RepairRecord,
  ShopSettings,
} from '../types/optics';
import { REPAIR_STAGES } from '../types/optics';
import { buildAssistantContext } from '../utils/assistantContext';
import {
  appendUserMessageIfNotDuplicate,
  AssistantActionExecutionResult,
  AssistantThreadRecord,
  AssistantWorkspaceState,
  buildAssistantChatPayload,
  compactAssistantThreadState,
  createAssistantMessageId,
  createThreadInWorkspace,
  deleteThreadInWorkspace,
  loadAssistantWorkspace,
  loadMidoAiPreferences,
  MAX_API_RECENT_MESSAGES,
  PersistedChatMessage,
  saveAssistantWorkspace,
} from '../utils/assistantStorage';
import { HandsFreeLiveVoiceClient } from '../utils/handsFreeVoiceClient';
import { LiveVoiceAudioSession } from '../utils/liveAudioClient';
import {
  AudioAutoplayBlockedError,
  cleanTextForSpeech,
  extractSpeakableSentencePrefix,
  MAX_TTS_SPEECH_CHARS,
  splitSpeechChunks,
  StreamingSpeechController,
} from '../utils/speechPipeline';
import {
  buildConfirmationSummary,
  executeMidoReadTool,
  isConfirmationRequiredAction,
  MIDO_ROUTE_REGISTRY,
  resolveRegisteredRoute,
  tryInstantLocalAssistantCommand,
} from '../utils/midoAiTools';
import type {
  LiveConnectionState,
  LiveTranscriptItem,
  MidoAiPanelTab,
  MidoAiPreferences,
  PendingConfirmationItem,
} from '../utils/midoAiTypes';
import { stepBargeInDetector } from '../utils/voiceTurnControl';
import {
  buildRepairStageWhatsAppDispatch,
  buildRepairTrackingUrl,
  buildStageWhatsAppDispatch,
  formatEgyptianWhatsAppPhone,
  getOrderStageLabel,
  resolveCustomerTrackingUrl,
} from '../utils/optics';
import { deriveTrackingCode, sanitizeTrackingPin } from '../utils/trackingSync';
import { ActionConfirmationCard } from './assistant/ActionConfirmationCard';
import { FashionBiView } from './assistant/FashionBiView';
import { LiveVoiceHud } from './assistant/LiveVoiceHud';
import { ThreadDrawer } from './assistant/ThreadDrawer';
import { WebSearchGalleryView } from './assistant/WebSearchGalleryView';
import { animateGenieMenu } from './lensEffect';

export type { AssistantActionExecutionResult };

interface AssistantPanelProps {
  userId?: string | null;
  shopName: string;
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  priceItems: PriceItem[];
  variants: InvVariant[];
  models?: InvModel[];
  branches?: InvBranch[];
  categories?: InvCategory[];
  movements?: InvMovement[];
  lowStockAlerts: InvVariant[];
  orderFeedbacks: OrderFeedbackRecord[];
  lensInventory?: LensInventorySnapshot | null;
  missingLensOrders?: LensMissingOrder[];
  settings: ShopSettings;
  theme?: 'light' | 'dark';
  onNavigate: (page: NavPage) => void;
  onAddCustomer: () => void;
  onAddRepair: () => void;
  onCreateCustomer: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onUpdateCustomer?: (
    customerId: string,
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onUpdateCustomerPhone?: (
    customerId: string,
    phone: string,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onDeleteCustomer?: (
    customerId: string,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onRestoreCustomer?: (
    customerId: string,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onCreateInventoryProduct?: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onUpdateInventoryProduct?: (
    action: AssistantSuggestedAction,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onAdjustInventoryStock?: (
    action: AssistantSuggestedAction,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onDeleteInventoryProduct?: (
    action: AssistantSuggestedAction,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onAddBranch?: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onDeleteBranch?: (
    action: AssistantSuggestedAction,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onAddCategory?: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onSwitchBranch?: (branchIdOrName: string) => boolean;
  onAdjustLensStock?: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onCreateRepair: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onUpdateRepair?: (
    repairId: string,
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onDeleteRepair?: (
    repairId: string,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onRestoreRepair?: (
    repairId: string,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onAddPriceItem: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onUpdatePriceItem?: (
    priceId: string,
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onDeletePriceItem?: (
    priceId: string,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onUpdateSettings?: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onToggleTheme?: (mode?: 'light' | 'dark' | 'toggle') => void;
  onTriggerSync?: () => Promise<void> | void;
  onOpenQrDeliver?: () => void;
  onOpenQuickSearch?: () => void;
  onOpenShortcutsGuide?: () => void;
  onOpenOrder: (customerId: string) => void;
  onOpenInvoice: (target: { customerId?: string; repairId?: string }) => void;
  onOpenCustomerProfile?: (profileIdOrCustomerId: string) => void;
  onOpenCustomerWhatsApp?: (target: {
    customer?: CustomerRecord;
    repair?: RepairRecord;
  }) => void;
  onAdvanceStage: (customerId: string, nextStage: number) => void;
  onDeliverCustomer: (customerId: string) => Promise<boolean> | boolean;
  onAdvanceRepairStage: (repairId: string, nextStage: number) => void;
  onDeliverRepair: (repairId: string) => void;
  onToast: (msg: string) => void;
}

const SUGGESTIONS = [
  'ابحث على النت عن أحدث أسعار واتجاهات سوق النظارات في مصر 2026',
  'حلل أداء المحل ومبيعات الشهر ده والموديلات الأكتر مبيعاً',
  'اعرض العدسات المتوفرة سالب -1.25 و Mix و PH.G',
  'Analyze monthly sales & low stock items',
  'Open inventory and check Ray-Ban stock',
  'افتح صفحة متابعة وواتساب الزباين',
];

const PAGE_LABELS = Object.fromEntries(
  MIDO_ROUTE_REGISTRY.map((entry) => [entry.id, entry.labelAr]),
) as Partial<Record<NavPage, string>>;

const READ_TOOL_OPERATIONS = new Set<AssistantActionType>([
  'search_customers',
  'get_last_customer',
  'get_customer_history',
  'list_undelivered_customers',
  'search_repairs',
  'search_prices',
  'list_branches',
  'get_missing_lenses',
  'search_inventory',
  'get_low_stock_items',
  'get_top_selling_products',
  'get_inventory_movements',
  'search_lenses',
  'get_today_invoices',
  'lookup_invoice',
  'get_monthly_sales_summary',
]);

function buildActionIcon(type: AssistantActionType) {
  switch (type) {
    case 'create_customer':
    case 'update_customer_phone':
      return <UserPlus className="w-3.5 h-3.5 shrink-0" />;
    case 'update_customer':
    case 'update_repair':
    case 'update_price_item':
    case 'update_inventory_product':
      return <Edit3 className="w-3.5 h-3.5 shrink-0" />;
    case 'delete_customer':
    case 'delete_repair':
    case 'delete_price_item':
    case 'delete_inventory_product':
    case 'delete_inventory_branch':
      return <Trash2 className="w-3.5 h-3.5 shrink-0" />;
    case 'restore_customer_order':
    case 'restore_repair_order':
      return <RotateCcw className="w-3.5 h-3.5 shrink-0" />;
    case 'adjust_inventory_stock':
    case 'adjust_lens_stock':
      return <Sliders className="w-3.5 h-3.5 shrink-0" />;
    case 'add_inventory_branch':
    case 'switch_inventory_branch':
    case 'list_branches':
      return <Building2 className="w-3.5 h-3.5 shrink-0" />;
    case 'add_inventory_category':
      return <FolderPlus className="w-3.5 h-3.5 shrink-0" />;
    case 'update_settings':
      return <Settings className="w-3.5 h-3.5 shrink-0" />;
    case 'toggle_theme':
      return <Moon className="w-3.5 h-3.5 shrink-0" />;
    case 'trigger_cloud_sync':
      return <RefreshCw className="w-3.5 h-3.5 shrink-0" />;
    case 'open_qr_deliver':
      return <QrCode className="w-3.5 h-3.5 shrink-0" />;
    case 'open_quick_search':
      return <Search className="w-3.5 h-3.5 shrink-0" />;
    case 'open_shortcuts_guide':
      return <Keyboard className="w-3.5 h-3.5 shrink-0" />;
    case 'create_repair':
    case 'advance_repair_stage':
    case 'deliver_repair':
    case 'open_add_repair':
      return <Wrench className="w-3.5 h-3.5 shrink-0" />;
    case 'add_price_item':
    case 'create_inventory_product':
      return <Tag className="w-3.5 h-3.5 shrink-0" />;
    case 'open_add_customer':
      return <Plus className="w-3.5 h-3.5 shrink-0" />;
    case 'open_invoice':
      return <FileText className="w-3.5 h-3.5 shrink-0" />;
    case 'open_whatsapp':
      return <MessageCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'open_customer_profile':
      return <UserCheck className="w-3.5 h-3.5 shrink-0" />;
    case 'advance_stage':
    case 'deliver_customer':
      return <Zap className="w-3.5 h-3.5 shrink-0" />;
    case 'web_search':
      return <Globe className="w-3.5 h-3.5 shrink-0" />;
    case 'search_images':
      return <ImageIcon className="w-3.5 h-3.5 shrink-0" />;
    case 'fashion_intelligence':
    case 'show_bi_report':
      return <BarChart3 className="w-3.5 h-3.5 shrink-0" />;
    case 'navigate':
    case 'open_order':
    default:
      return <Navigation className="w-3.5 h-3.5 shrink-0" />;
  }
}

async function compressImageFileToAttachment(
  file: File,
): Promise<{ attachment: AssistantImageAttachment; previewUrl: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.readAsDataURL(file);
  });

  // Resize large photos gently in browser canvas to keep upload fast & under server 2MB limit
  if (rawDataUrl.length <= 750_000) {
    const commaIdx = rawDataUrl.indexOf(',');
    const meta = rawDataUrl.slice(0, commaIdx);
    const mimeMatch = /^data:([^;]+);base64/i.exec(meta);
    return {
      attachment: {
        mimeType: mimeMatch?.[1] || file.type || 'image/jpeg',
        dataBase64: rawDataUrl.slice(commaIdx + 1),
      },
      previewUrl: rawDataUrl,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تنسيق الصورة غير مدعوم'));
    image.src = rawDataUrl;
  });

  const maxEdge = 1024;
  const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر معالجة الصورة');
  ctx.drawImage(img, 0, 0, width, height);
  const jpegUrl = canvas.toDataURL('image/jpeg', 0.82);
  const commaIdx = jpegUrl.indexOf(',');
  return {
    attachment: {
      mimeType: 'image/jpeg',
      dataBase64: jpegUrl.slice(commaIdx + 1),
    },
    previewUrl: jpegUrl,
  };
}

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  userId,
  shopName,
  customers,
  repairs,
  priceItems,
  variants,
  models = [],
  branches = [],
  categories = [],
  movements = [],
  lowStockAlerts,
  orderFeedbacks,
  lensInventory = null,
  missingLensOrders = [],
  settings,
  onNavigate,
  onAddCustomer,
  onAddRepair,
  onCreateCustomer,
  onUpdateCustomer,
  onUpdateCustomerPhone,
  onDeleteCustomer,
  onRestoreCustomer,
  onCreateInventoryProduct,
  onUpdateInventoryProduct,
  onAdjustInventoryStock,
  onDeleteInventoryProduct,
  onAddBranch,
  onDeleteBranch,
  onAddCategory,
  onSwitchBranch,
  onAdjustLensStock,
  onCreateRepair,
  onUpdateRepair,
  onDeleteRepair,
  onRestoreRepair,
  onAddPriceItem,
  onUpdatePriceItem,
  onDeletePriceItem,
  onUpdateSettings,
  onToggleTheme,
  onTriggerSync,
  onOpenQrDeliver,
  onOpenQuickSearch,
  onOpenShortcutsGuide,
  onOpenOrder,
  onOpenInvoice,
  onOpenCustomerProfile,
  onOpenCustomerWhatsApp,
  onAdvanceStage,
  onDeliverCustomer,
  onAdvanceRepairStage,
  onDeliverRepair,
  onToast,
}) => {
  const effectiveUserId = userId ?? auth.currentUser?.uid ?? null;
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [activeTab, setActiveTab] = useState<MidoAiPanelTab>('chat');
  const [threadsOpen, setThreadsOpen] = useState(false);

  const [workspace, setWorkspace] = useState<AssistantWorkspaceState>(() =>
    loadAssistantWorkspace(effectiveUserId),
  );
  const [prefs, setPrefs] = useState<MidoAiPreferences>(() =>
    loadMidoAiPreferences(effectiveUserId),
  );

  const activeThread: AssistantThreadRecord = useMemo(
    () =>
      workspace.threads.find((t) => t.id === workspace.activeThreadId) ||
      workspace.threads[0],
    [workspace],
  );

  const {
    messages,
    draftEdits,
    executedActions,
    executedResults,
    selectedTargetKey,
    olderMemory,
  } = activeThread;

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [streamingReply, setStreamingReply] = useState('');
  const [streamPhase, setStreamPhase] = useState<'searching' | 'thinking' | 'tool' | 'fallback' | null>(null);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [attachedImage, setAttachedImage] = useState<{
    attachment: AssistantImageAttachment;
    previewUrl: string;
    name: string;
  } | null>(null);

  // Push-to-transcribe mic state
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingMsgKey, setSpeakingMsgKey] = useState<string | null>(null);
  const [loadingSpeechMsgKey, setLoadingSpeechMsgKey] = useState<string | null>(null);
  const [blockedSpeech, setBlockedSpeech] = useState<{ msgKey: string; text: string } | null>(null);

  // Live Voice (gemini-4-live WebSocket + serverless hands-free fallback) state
  const [liveState, setLiveState] = useState<LiveConnectionState>('idle');
  const [liveMode, setLiveMode] = useState<'websocket' | 'turn_based'>('websocket');
  const [liveMuted, setLiveMuted] = useState(false);
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [liveSpeechDetected, setLiveSpeechDetected] = useState(false);
  const [liveSpeakerBlocked, setLiveSpeakerBlocked] = useState(false);
  const [liveInputText, setLiveInputText] = useState('');
  const [liveOutputText, setLiveOutputText] = useState('');
  const [liveRecentTurns, setLiveRecentTurns] = useState<LiveTranscriptItem[]>([]);
  const [liveError, setLiveError] = useState('');

  // Mandatory Confirmation Queue for write / mutation / financial actions
  const [pendingConfirmations, setPendingConfirmations] = useState<
    Array<PendingConfirmationItem & { actionKey?: string }>
  >([]);

  // Shared Search / Gallery / Fashion Report state
  const [searchResults, setSearchResults] = useState<AssistantWebSource[]>([]);
  const [searchAnswer, setSearchAnswer] = useState<string | undefined>(undefined);
  const [galleryImages, setGalleryImages] = useState<ProductImageCard[]>([]);
  const [fashionReport, setFashionReport] = useState<FashionIntelligenceReport | null>(null);

  // Refs
  const endRef = useRef<HTMLDivElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sendingLockRef = useRef(false);
  const requestGenRef = useRef(0);
  const contextCacheRef = useRef<{ sig: string; text: string } | null>(null);
  const lastFailedQueryRef = useRef<{ raw: string; opts: { fromVoice?: boolean } } | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const genieAnimRef = useRef<Animation | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const syncedUserIdRef = useRef<string | null>(effectiveUserId);
  const wasOpenRef = useRef(false);

  // Legacy push-to-talk & streaming speech refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordCancelledRef = useRef(false);
  const speechControllerRef = useRef<StreamingSpeechController | null>(null);
  const liveTurnSpeechRef = useRef<StreamingSpeechController | null>(null);
  const cachedIdTokenRef = useRef<{ token: string; expiresAtMs: number; uid: string } | null>(null);

  // Live Voice refs
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveAudioSessionRef = useRef<LiveVoiceAudioSession | null>(null);
  const handsFreeClientRef = useRef<HandsFreeLiveVoiceClient | null>(null);
  const handsFreeBusyRef = useRef(false);
  const handsFreeTurnGenRef = useRef(0);
  const handsFreeTranscribeAbortRef = useRef<AbortController | null>(null);
  const liveModeRef = useRef<'websocket' | 'turn_based'>('websocket');
  const liveStateRef = useRef<LiveConnectionState>('idle');
  liveStateRef.current = liveState;
  const liveNoiseFloorRef = useRef(0.008);
  const liveBargeInStartedAtRef = useRef(0);
  const liveLastBargeInAtRef = useRef(0);
  const liveManualCloseRef = useRef(false);
  const liveReconnectAttemptRef = useRef(0);
  const liveReconnectTimerRef = useRef<number | null>(null);
  const liveInputAccRef = useRef('');
  const liveOutputAccRef = useRef('');

  // Latest store data refs for async WS callbacks
  const liveDataRef = useRef({
    customers,
    repairs,
    variants,
    models,
    branches,
    categories,
    movements,
    lensInventory,
    missingLensOrders,
    shopName,
    priceItems,
    lowStockAlerts,
    orderFeedbacks,
    prefs,
    activeThread,
  });
  liveDataRef.current = {
    customers,
    repairs,
    variants,
    models,
    branches,
    categories,
    movements,
    lensInventory,
    missingLensOrders,
    shopName,
    priceItems,
    lowStockAlerts,
    orderFeedbacks,
    prefs,
    activeThread,
  };

  const panelRendered = open || closing;

  // Listen for AI Preferences updates saved in SettingsPage
  useEffect(() => {
    const onPrefsUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<MidoAiPreferences>).detail;
      if (detail) setPrefs(detail);
      else setPrefs(loadMidoAiPreferences(effectiveUserId));
    };
    window.addEventListener('mido-ai-prefs-updated', onPrefsUpdated);
    return () => window.removeEventListener('mido-ai-prefs-updated', onPrefsUpdated);
  }, [effectiveUserId]);

  // Persist workspace changes per userId
  useEffect(() => {
    if (syncedUserIdRef.current !== effectiveUserId) {
      syncedUserIdRef.current = effectiveUserId;
      setWorkspace(loadAssistantWorkspace(effectiveUserId));
      setPrefs(loadMidoAiPreferences(effectiveUserId));
      return;
    }
    saveAssistantWorkspace(workspace, effectiveUserId);
  }, [workspace, effectiveUserId]);

  const updateActiveThread = useCallback(
    (updater: (prev: AssistantThreadRecord) => AssistantThreadRecord) => {
      setWorkspace((ws) => {
        const current = ws.threads.find((t) => t.id === ws.activeThreadId) || ws.threads[0];
        const nextThread = compactAssistantThreadState({
          ...updater(current),
          updatedAtMs: Date.now(),
        });
        const firstUser = nextThread.messages.find((m) => m.role === 'user')?.text;
        const resolvedTitle =
          nextThread.title && nextThread.title !== 'محادثة جديدة'
            ? nextThread.title
            : firstUser
              ? firstUser.slice(0, 42)
              : 'محادثة جديدة';
        const stamped: AssistantThreadRecord = {
          ...nextThread,
          title: resolvedTitle,
        };
        return {
          ...ws,
          threads: ws.threads.map((t) => (t.id === stamped.id ? stamped : t)),
        };
      });
    },
    [],
  );

  const targetOptions = useMemo(() => {
    const activeCust = customers.filter((c) => !c.delivered).slice(0, 40);
    const recentDone = customers.filter((c) => c.delivered).slice(0, 10);
    const activeRep = repairs.filter((r) => !r.delivered).slice(0, 25);
    return { activeCust, recentDone, activeRep };
  }, [customers, repairs]);

  useEffect(() => {
    if (!open || activeTab !== 'chat') {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      return;
    }
    const bodyEl = scrollBodyRef.current;
    if (bodyEl) {
      bodyEl.scrollTo({ top: bodyEl.scrollHeight, behavior: 'smooth' });
    } else {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, loading, open, activeTab]);

  const requestOpen = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    genieAnimRef.current?.cancel();
    genieAnimRef.current = null;
    setClosing(false);
    setOpen(true);
  };

  const requestClose = () => {
    if (!open || closing) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setOpen(false);
      setClosing(false);
      return;
    }
    setOpen(false);
    setClosing(true);
    genieAnimRef.current?.cancel();
    genieAnimRef.current = null;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const finish = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
    };
    const el = panelRef.current;
    if (el) {
      const anim = animateGenieMenu(el, fabRef.current, 'close', {
        durationMs: 740,
        expressive: true,
        silky: true,
      });
      if (anim) {
        genieAnimRef.current = anim;
        anim.onfinish = () => {
          if (genieAnimRef.current === anim) genieAnimRef.current = null;
          finish();
        };
      }
    }
    closeTimerRef.current = window.setTimeout(finish, 800);
  };

  useLayoutEffect(() => {
    if (!open || !panelRef.current) return;
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = scrollBodyRef.current.scrollHeight;
    }
    genieAnimRef.current?.cancel();
    const anim = animateGenieMenu(panelRef.current, fabRef.current, 'open', {
      durationMs: 860,
      expressive: true,
      silky: true,
    });
    genieAnimRef.current = anim;
    if (anim) {
      anim.onfinish = () => {
        if (genieAnimRef.current === anim) genieAnimRef.current = null;
      };
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, closing]);

  useEffect(() => {
    const onToggleAssistant = () => {
      if (open) {
        requestClose();
      } else {
        requestOpen();
      }
    };
    window.addEventListener('mido:toggle-assistant', onToggleAssistant);
    return () => window.removeEventListener('mido:toggle-assistant', onToggleAssistant);
  }, [open, closing]);

  const getFastIdToken = useCallback(async (): Promise<string | undefined> => {
    const user = auth.currentUser;
    if (!user) return undefined;
    const now = Date.now();
    const cached = cachedIdTokenRef.current;
    if (cached && cached.uid === user.uid && cached.expiresAtMs > now) {
      return cached.token;
    }
    const token = await user.getIdToken().catch(() => undefined);
    if (token) {
      cachedIdTokenRef.current = { token, uid: user.uid, expiresAtMs: now + 4 * 60_000 };
    }
    return token;
  }, []);

  const getTtsAuthHeaders = useCallback(async () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const idToken = await getFastIdToken();
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    return headers;
  }, [getFastIdToken]);

  const stopActiveSpeech = (disposeAudioContext = false) => {
    if (speechControllerRef.current) {
      if (disposeAudioContext) {
        speechControllerRef.current.stop();
        speechControllerRef.current = null;
      } else {
        speechControllerRef.current.clearPlayback();
      }
    }
    if (liveTurnSpeechRef.current) {
      if (disposeAudioContext) {
        liveTurnSpeechRef.current.stop();
        liveTurnSpeechRef.current = null;
      } else {
        liveTurnSpeechRef.current.clearPlayback();
      }
    }
    if (disposeAudioContext && prewarmedSpeechRef.current) {
      prewarmedSpeechRef.current.stop();
      prewarmedSpeechRef.current = null;
    }
    setSpeakingMsgKey(null);
    setLoadingSpeechMsgKey(null);
  };

  const cleanupRecorderResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setRecording(false);
    setRecordingSeconds(0);
  };

  const stopLiveResources = useCallback((resetState: boolean) => {
    if (liveReconnectTimerRef.current !== null) {
      window.clearTimeout(liveReconnectTimerRef.current);
      liveReconnectTimerRef.current = null;
    }
    if (liveWsRef.current) {
      try {
        if (liveWsRef.current.readyState === WebSocket.OPEN) {
          liveWsRef.current.send(JSON.stringify({ type: 'end_audio' }));
        }
        liveWsRef.current.close(1000, 'Ended');
      } catch {
        // ignore
      }
      liveWsRef.current = null;
    }
    if (liveAudioSessionRef.current) {
      liveAudioSessionRef.current.stop();
      liveAudioSessionRef.current = null;
    }
    if (handsFreeClientRef.current) {
      handsFreeClientRef.current.stop();
      handsFreeClientRef.current = null;
    }
    handsFreeTurnGenRef.current += 1;
    handsFreeTranscribeAbortRef.current?.abort();
    handsFreeTranscribeAbortRef.current = null;
    handsFreeBusyRef.current = false;
    liveBargeInStartedAtRef.current = 0;
    liveLastBargeInAtRef.current = 0;
    liveNoiseFloorRef.current = 0.008;
    setLiveMicLevel(0);
    setLiveSpeechDetected(false);
    if (resetState) {
      if (liveTurnSpeechRef.current) {
        liveTurnSpeechRef.current.stop();
        liveTurnSpeechRef.current = null;
      }
      liveModeRef.current = 'websocket';
      setLiveMode('websocket');
      setLiveState('idle');
      setLiveMuted(false);
      setLiveSpeakerBlocked(false);
      setLiveInputText('');
      setLiveOutputText('');
      setLiveError('');
      liveInputAccRef.current = '';
      liveOutputAccRef.current = '';
    }
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      genieAnimRef.current?.cancel();
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      recordCancelledRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecorderResources();
      stopActiveSpeech(true);
      liveManualCloseRef.current = true;
      stopLiveResources(true);
    };
  }, [stopLiveResources]);

  const markActionExecuted = useCallback(
    (actionKey: string, result?: AssistantActionExecutionResult) => {
      updateActiveThread((prev) => ({
        ...prev,
        executedActions: { ...prev.executedActions, [actionKey]: true },
        ...(result
          ? {
              executedResults: { ...prev.executedResults, [actionKey]: result },
            }
          : {}),
      }));
    },
    [updateActiveThread],
  );

  const enqueueConfirmation = useCallback(
    (action: AssistantSuggestedAction, actionKey?: string) => {
      setPendingConfirmations((prev) => {
        if (actionKey && prev.some((p) => p.actionKey === actionKey)) {
          return prev;
        }
        const item = buildConfirmationSummary(
          action,
          liveDataRef.current.customers,
          settings.uiLanguage === 'en' ? 'en' : 'ar',
        );
        return [...prev, { ...item, ...(actionKey ? { actionKey } : {}) }];
      });
    },
    [settings.uiLanguage],
  );

  const runConfirmedMutation = useCallback(
    async (item: PendingConfirmationItem & { actionKey?: string }) => {
      const action = item.action;
      let result: AssistantActionExecutionResult | null = null;

      switch (action.type) {
        case 'create_customer': {
          if (!action.payload?.name) {
            onToast('بيانات العميل غير مكتملة');
            return;
          }
          result = await onCreateCustomer(action.payload);
          break;
        }
        case 'update_customer': {
          const targetId =
            action.recordId ||
            customers.find(
              (c) =>
                action.payload?.name &&
                c.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onUpdateCustomer || !action.payload) {
            onToast('بيانات تعديل العميل غير مكتملة');
            return;
          }
          result = await onUpdateCustomer(targetId, action.payload);
          break;
        }
        case 'delete_customer': {
          const targetId =
            action.recordId ||
            customers.find(
              (c) =>
                action.payload?.name &&
                c.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onDeleteCustomer) {
            onToast('لم يتم العثور على العميل للحذف');
            return;
          }
          result = await onDeleteCustomer(targetId);
          break;
        }
        case 'restore_customer_order': {
          const targetId =
            action.recordId ||
            customers.find(
              (c) =>
                action.payload?.name &&
                c.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onRestoreCustomer) {
            onToast('لم يتم العثور على الطلب لاستعادته');
            return;
          }
          result = await onRestoreCustomer(targetId);
          break;
        }
        case 'update_customer_phone': {
          const targetId =
            action.recordId ||
            customers.find(
              (c) =>
                action.payload?.name &&
                c.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          const newPhone = (action.payload?.phone || '').trim();
          if (!targetId || !newPhone || !onUpdateCustomerPhone) {
            onToast('بيانات تعديل الهاتف غير مكتملة');
            return;
          }
          result = await onUpdateCustomerPhone(targetId, newPhone);
          break;
        }
        case 'create_inventory_product': {
          if (!(action.payload?.name || action.payload?.frame) || !onCreateInventoryProduct) {
            onToast('بيانات المنتج غير مكتملة');
            return;
          }
          result = await onCreateInventoryProduct(action.payload);
          break;
        }
        case 'update_inventory_product': {
          if (!onUpdateInventoryProduct) {
            onToast('تعديل المخزون غير متاح حالياً');
            return;
          }
          result = await onUpdateInventoryProduct(action);
          break;
        }
        case 'adjust_inventory_stock': {
          if (!onAdjustInventoryStock) {
            onToast('تعديل كميات المخزون غير متاح حالياً');
            return;
          }
          result = await onAdjustInventoryStock(action);
          break;
        }
        case 'delete_inventory_product': {
          if (!onDeleteInventoryProduct) {
            onToast('حذف المخزون غير متاح حالياً');
            return;
          }
          result = await onDeleteInventoryProduct(action);
          break;
        }
        case 'add_inventory_branch': {
          if (!onAddBranch || !action.payload) {
            onToast('بيانات الفرع غير مكتملة');
            return;
          }
          result = await onAddBranch(action.payload);
          break;
        }
        case 'delete_inventory_branch': {
          if (!onDeleteBranch) {
            onToast('حذف الفرع غير متاح حالياً');
            return;
          }
          result = await onDeleteBranch(action);
          break;
        }
        case 'add_inventory_category': {
          if (!onAddCategory || !action.payload) {
            onToast('بيانات التصنيف غير مكتملة');
            return;
          }
          result = await onAddCategory(action.payload);
          break;
        }
        case 'adjust_lens_stock': {
          if (!onAdjustLensStock || !action.payload?.sph) {
            onToast('بيانات تعديل مخزون العدسات غير مكتملة');
            return;
          }
          result = await onAdjustLensStock(action.payload);
          break;
        }
        case 'create_repair': {
          if (!action.payload?.name) {
            onToast('بيانات التصليح غير مكتملة');
            return;
          }
          result = await onCreateRepair(action.payload);
          break;
        }
        case 'update_repair': {
          const targetId =
            action.recordId ||
            repairs.find(
              (r) =>
                action.payload?.name &&
                r.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onUpdateRepair || !action.payload) {
            onToast('بيانات تعديل التصليح غير مكتملة');
            return;
          }
          result = await onUpdateRepair(targetId, action.payload);
          break;
        }
        case 'delete_repair': {
          const targetId =
            action.recordId ||
            repairs.find(
              (r) =>
                action.payload?.name &&
                r.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onDeleteRepair) {
            onToast('لم يتم العثور على التصليح للحذف');
            return;
          }
          result = await onDeleteRepair(targetId);
          break;
        }
        case 'restore_repair_order': {
          const targetId =
            action.recordId ||
            repairs.find(
              (r) =>
                action.payload?.name &&
                r.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onRestoreRepair) {
            onToast('لم يتم العثور على التصليح لاستعادته');
            return;
          }
          result = await onRestoreRepair(targetId);
          break;
        }
        case 'add_price_item': {
          if (!action.payload?.name) {
            onToast('بيانات الصنف غير مكتملة');
            return;
          }
          result = await onAddPriceItem(action.payload);
          break;
        }
        case 'update_price_item': {
          const targetId =
            action.recordId ||
            priceItems.find(
              (p) =>
                action.payload?.name &&
                p.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onUpdatePriceItem || !action.payload) {
            onToast('بيانات تعديل السعر غير مكتملة');
            return;
          }
          result = await onUpdatePriceItem(targetId, action.payload);
          break;
        }
        case 'delete_price_item': {
          const targetId =
            action.recordId ||
            priceItems.find(
              (p) =>
                action.payload?.name &&
                p.name.toLowerCase().includes(action.payload.name.toLowerCase()),
            )?.id ||
            '';
          if (!targetId || !onDeletePriceItem) {
            onToast('لم يتم العثور على الصنف للحذف');
            return;
          }
          result = await onDeletePriceItem(targetId);
          break;
        }
        case 'update_settings': {
          if (!onUpdateSettings || !action.payload) {
            onToast('تحديث الإعدادات غير متاح حالياً');
            return;
          }
          result = await onUpdateSettings(action.payload);
          break;
        }
        case 'advance_stage': {
          if (customers.some((c) => c.id === action.recordId)) {
            onAdvanceStage(action.recordId, action.nextStage);
            const stageLabel = getOrderStageLabel(action.nextStage);
            result = { id: action.recordId, label: stageLabel || action.label, kind: 'update' };
            if (stageLabel) onToast(`تم تحديث المرحلة إلى: ${stageLabel}`);
          } else {
            onToast('لم يتم العثور على العميل لتحديث مرحلته');
            return;
          }
          break;
        }
        case 'deliver_customer': {
          if (customers.some((c) => c.id === action.recordId)) {
            const ok = await onDeliverCustomer(action.recordId);
            if (!ok) return;
            result = { id: action.recordId, label: action.label, kind: 'update' };
          } else {
            onToast('لم يتم العثور على العميل لإتمام التسليم');
            return;
          }
          break;
        }
        case 'advance_repair_stage': {
          if (repairs.some((r) => r.id === action.recordId)) {
            onAdvanceRepairStage(action.recordId, action.nextStage);
            const stageLabel = REPAIR_STAGES[action.nextStage] ?? '';
            result = { id: action.recordId, label: stageLabel || action.label, kind: 'update' };
            if (stageLabel) onToast(`تم تحديث مرحلة التصليح إلى: ${stageLabel}`);
          } else {
            onToast('لم يتم العثور على التصليح');
            return;
          }
          break;
        }
        case 'deliver_repair': {
          if (repairs.some((r) => r.id === action.recordId)) {
            onDeliverRepair(action.recordId);
            result = { id: action.recordId, label: action.label, kind: 'update' };
          } else {
            onToast('لم يتم العثور على التصليح');
            return;
          }
          break;
        }
      }

      if (item.actionKey && result) {
        markActionExecuted(item.actionKey, result);
      }
      setPendingConfirmations((prev) => prev.filter((p) => p.id !== item.id));
    },
    [
      customers,
      repairs,
      priceItems,
      markActionExecuted,
      onAddBranch,
      onAddCategory,
      onAddPriceItem,
      onAdjustInventoryStock,
      onAdjustLensStock,
      onAdvanceRepairStage,
      onAdvanceStage,
      onCreateCustomer,
      onCreateInventoryProduct,
      onCreateRepair,
      onDeleteBranch,
      onDeleteCustomer,
      onDeleteInventoryProduct,
      onDeletePriceItem,
      onDeleteRepair,
      onDeliverCustomer,
      onDeliverRepair,
      onRestoreCustomer,
      onRestoreRepair,
      onToast,
      onUpdateCustomer,
      onUpdateCustomerPhone,
      onUpdateInventoryProduct,
      onUpdatePriceItem,
      onUpdateRepair,
      onUpdateSettings,
    ],
  );

  const resolveWhatsAppTarget = useCallback(
    (action: AssistantSuggestedAction): { customer?: CustomerRecord; repair?: RepairRecord } => {
      const id = action.recordId.trim();
      if (id) {
        const custById = customers.find((c) => c.id === id);
        if (custById) return { customer: custById };
        const repById = repairs.find((r) => r.id === id);
        if (repById) return { repair: repById };
      }
      const cleanName = (action.payload?.name || '').trim().toLowerCase();
      if (cleanName) {
        const exactCust = customers.find((c) => c.name.trim().toLowerCase() === cleanName);
        if (exactCust) return { customer: exactCust };
        const exactRep = repairs.find((r) => r.name.trim().toLowerCase() === cleanName);
        if (exactRep) return { repair: exactRep };
        const partialCust = customers.find((c) => c.name.trim().toLowerCase().includes(cleanName));
        if (partialCust) return { customer: partialCust };
        const partialRep = repairs.find((r) => r.name.trim().toLowerCase().includes(cleanName));
        if (partialRep) return { repair: partialRep };
      }
      return {};
    },
    [customers, repairs],
  );

  const buildActionWhatsAppUrl = (action: AssistantSuggestedAction): string => {
    const resolved = resolveWhatsAppTarget(action);
    const customText = (action.payload?.notes || '').trim();
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    if (resolved.customer) {
      if (customText) {
        const phone = formatEgyptianWhatsAppPhone(resolved.customer.phone);
        const encoded = encodeURIComponent(customText);
        return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
      }
      const trackingUrl = resolveCustomerTrackingUrl({
        origin,
        pathname,
        customer: resolved.customer,
        publicBaseUrl: settings.publicBaseUrl,
        trackingPortalUrl: settings.trackingPortalUrl,
      });
      return buildStageWhatsAppDispatch({
        customer: resolved.customer,
        trackingUrl,
        template: settings.waTemplate,
        readyTemplate: settings.readyWaTemplate,
        shopName: settings.shopName,
      }).waUrl;
    }
    if (resolved.repair) {
      if (customText) {
        const phone = formatEgyptianWhatsAppPhone(resolved.repair.phone);
        const encoded = encodeURIComponent(customText);
        return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
      }
      const trackingUrl = buildRepairTrackingUrl(
        origin,
        pathname,
        resolved.repair.tok,
        settings.publicBaseUrl,
      );
      return buildRepairStageWhatsAppDispatch({
        repair: resolved.repair,
        trackingUrl,
        shopName: settings.shopName,
      }).waUrl;
    }
    return '';
  };

  const executeSuggestedAction = async (
    actionKey: string,
    action: AssistantSuggestedAction,
    options: { isAuto?: boolean } = {},
  ) => {
    // 1. MANDATORY CONFIRMATION GATE for all mutations & financial approvals
    if (isConfirmationRequiredAction(action)) {
      enqueueConfirmation(action, actionKey);
      return;
    }

    // 2. Read-only Mido DB query tools
    if (READ_TOOL_OPERATIONS.has(action.type)) {
      const res = executeMidoReadTool({
        operation: action.type,
        query: action.payload?.query || action.payload?.name || action.payload?.invoiceCode || '',
        recordId: action.recordId || undefined,
        sph: action.payload?.sph,
        cyl: action.payload?.cyl,
        polarity: action.payload?.polarity,
        customers,
        repairs,
        priceItems,
        variants,
        branches,
        categories,
        movements,
        lensInventory,
        missingLensOrders,
      });
      markActionExecuted(actionKey, {
        id: res.matchedRecordId,
        label: res.summaryText,
        kind: 'update',
      });
      return;
    }

    // 3. Dedicated views / external AI helpers
    switch (action.type) {
      case 'web_search': {
        const q = (action.payload?.query || '').trim();
        setActiveTab('search');
        if (q) {
          const idToken = await getFastIdToken();
          const res = await fetch('/api/assistant/search', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({ query: q, maxResults: 6 }),
          }).catch(() => null);
          const data = (await res?.json().catch(() => null)) as {
            results?: AssistantWebSource[];
            answer?: string;
          } | null;
          if (data?.results) {
            setSearchResults(data.results);
            setSearchAnswer(data.answer);
          }
        }
        markActionExecuted(actionKey, { label: 'بحث الويب' });
        break;
      }
      case 'search_images': {
        const q = (action.payload?.query || 'Ray-Ban sunglasses').trim();
        setActiveTab('gallery');
        const idToken = await getFastIdToken();
        const res = await fetch('/api/assistant/images', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({ query: q, perPage: 8 }),
        }).catch(() => null);
        const data = (await res?.json().catch(() => null)) as {
          images?: ProductImageCard[];
        } | null;
        if (data?.images) {
          setGalleryImages(data.images);
        }
        markActionExecuted(actionKey, { label: 'معرض الصور' });
        break;
      }
      case 'fashion_intelligence': {
        setActiveTab('fashion_bi');
        const q = (action.payload?.query || 'اتجاهات نظارات 2026 في مصر والعالم').trim();
        const idToken = await getFastIdToken();
        const contextStr = buildAssistantContext(shopName, customers, repairs, {
          priceItems,
          variants,
          movements,
          lowStockAlerts,
          orderFeedbacks,
          lensInventory,
        });
        const res = await fetch('/api/assistant/fashion', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({ topic: q, language: 'ar', context: contextStr.slice(0, 6000) }),
        }).catch(() => null);
        const data = (await res?.json().catch(() => null)) as {
          ok?: boolean;
          report?: FashionIntelligenceReport;
        } | null;
        if (data?.ok && data.report) {
          setFashionReport(data.report);
        }
        markActionExecuted(actionKey, { label: 'تحليل الموضة' });
        break;
      }
      case 'show_bi_report':
        setActiveTab('fashion_bi');
        markActionExecuted(actionKey, { label: 'تقرير الأداء والمبيعات' });
        break;
      case 'open_add_customer':
        requestClose();
        onAddCustomer();
        markActionExecuted(actionKey);
        break;
      case 'open_add_repair':
        requestClose();
        onAddRepair();
        markActionExecuted(actionKey);
        break;
      case 'open_order':
        if (customers.some((c) => c.id === action.recordId)) {
          requestClose();
          onOpenOrder(action.recordId);
          markActionExecuted(actionKey);
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على هذا الطلب');
        }
        break;
      case 'open_invoice':
        if (customers.some((c) => c.id === action.recordId)) {
          requestClose();
          onOpenInvoice({ customerId: action.recordId });
          markActionExecuted(actionKey);
        } else if (repairs.some((r) => r.id === action.recordId)) {
          requestClose();
          onOpenInvoice({ repairId: action.recordId });
          markActionExecuted(actionKey);
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على الفاتورة المطلوبة');
        }
        break;
      case 'open_customer_profile': {
        const cust = customers.find(
          (c) =>
            c.id === action.recordId ||
            (action.payload?.name &&
              c.name.toLowerCase().includes(action.payload.name.toLowerCase())),
        );
        const profileTarget = cust?.customerProfileId || cust?.id || action.recordId;
        if (profileTarget && onOpenCustomerProfile) {
          requestClose();
          onOpenCustomerProfile(profileTarget);
          markActionExecuted(actionKey);
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على ملف العميل');
        }
        break;
      }
      case 'open_whatsapp': {
        const resolved = resolveWhatsAppTarget(action);
        if (resolved.customer || resolved.repair) {
          requestClose();
          onOpenCustomerWhatsApp?.(resolved);
          const target = resolved.customer ?? resolved.repair!;
          markActionExecuted(actionKey, {
            id: target.id,
            label: `واتساب: ${target.name}`,
            kind: resolved.customer ? 'customer' : 'repair',
          });
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على العميل لفتح صفحة الواتساب');
        }
        break;
      }
      case 'open_qr_deliver':
        requestClose();
        onOpenQrDeliver?.();
        markActionExecuted(actionKey, { label: 'التسليم بالـ QR' });
        break;
      case 'open_quick_search':
        requestClose();
        onOpenQuickSearch?.();
        markActionExecuted(actionKey, { label: 'البحث السريع' });
        break;
      case 'open_shortcuts_guide':
        requestClose();
        onOpenShortcutsGuide?.();
        markActionExecuted(actionKey, { label: 'دليل الاختصارات' });
        break;
      case 'toggle_theme':
        onToggleTheme?.(action.payload?.theme || 'toggle');
        markActionExecuted(actionKey, { label: 'تبديل المظهر' });
        break;
      case 'trigger_cloud_sync':
        await onTriggerSync?.();
        markActionExecuted(actionKey, { label: 'مزامنة فورية' });
        break;
      case 'switch_inventory_branch': {
        const targetBranch = action.payload?.branchId || action.payload?.branchName || action.recordId;
        if (targetBranch && onSwitchBranch?.(targetBranch)) {
          markActionExecuted(actionKey, { label: `تم التبديل للفرع: ${action.payload?.branchName || targetBranch}` });
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على الفرع المطلوب');
        }
        break;
      }
      case 'navigate': {
        const target = resolveRegisteredRoute(action.targetPage);
        if (target) {
          requestClose();
          onNavigate(target);
          markActionExecuted(actionKey);
          onToast(`تم فتح صفحة: ${PAGE_LABELS[target] || target}`);
        } else if (!options.isAuto) {
          onToast('الصفحة المطلوبة غير موجودة أو غير مسموح بها');
        }
        break;
      }
    }
  };

  // Dispatch client-side tool execution requested by Gemini Live WebSocket
  const handleLiveClientToolCall = useCallback(
    async (callId: string, name: string, args: Record<string, unknown>) => {
      const ws = liveWsRef.current;
      const sendResult = (result: Record<string, unknown>) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'client_tool_result',
              id: callId,
              name,
              result,
            }),
          );
        }
      };

      const d = liveDataRef.current;

      if (name === 'mido_navigate') {
        const page = resolveRegisteredRoute(String(args.page || ''));
        if (!page) {
          sendResult({
            ok: false,
            error: 'Requested page is not registered or unavailable.',
          });
          onToast('الصفحة المطلوبة غير مسموح بها أو غير موجودة');
          return;
        }
        onNavigate(page);
        onToast(`تم فتح صفحة: ${PAGE_LABELS[page] || page}`);
        sendResult({ ok: true, navigatedTo: page, label: PAGE_LABELS[page] || page });
        return;
      }

      if (name === 'mido_query_app_data') {
        const op = String(args.operation || '');
        if (op === 'show_bi_report') {
          setActiveTab('fashion_bi');
        }
        const res = executeMidoReadTool({
          operation: op,
          query: typeof args.query === 'string' ? args.query : undefined,
          recordId: typeof args.recordId === 'string' ? args.recordId : undefined,
          sph: typeof args.sph === 'string' ? args.sph : undefined,
          cyl: typeof args.cyl === 'string' ? args.cyl : undefined,
          polarity:
            args.polarity === 'plus' || args.polarity === 'minus' || args.polarity === 'mix'
              ? args.polarity
              : 'any',
          customers: d.customers,
          repairs: d.repairs,
          priceItems: d.priceItems,
          variants: d.variants,
          branches: d.branches,
          categories: d.categories,
          movements: d.movements,
          lensInventory: d.lensInventory,
          missingLensOrders: d.missingLensOrders,
        });
        sendResult({
          ok: res.ok,
          summaryText: res.summaryText,
          ...(res.matchedRecordId ? { matchedRecordId: res.matchedRecordId } : {}),
          ...(res.data ? { data: res.data } : {}),
        });
        return;
      }

      if (name === 'mido_open_record') {
        const act = String(args.action || '');
        const rId = String(args.recordId || '').trim();
        const cName = String(args.customerName || '').trim().toLowerCase();
        const matchedCust =
          d.customers.find((c) => rId && c.id === rId) ||
          (cName ? d.customers.find((c) => c.name.toLowerCase().includes(cName)) : undefined);
        const matchedRep =
          d.repairs.find((r) => rId && r.id === rId) ||
          (cName ? d.repairs.find((r) => r.name.toLowerCase().includes(cName)) : undefined);

        if (act === 'open_add_customer') {
          onAddCustomer();
          sendResult({ ok: true, opened: 'add_customer_modal' });
        } else if (act === 'open_add_repair') {
          onAddRepair();
          sendResult({ ok: true, opened: 'add_repair_modal' });
        } else if (act === 'open_qr_deliver' && onOpenQrDeliver) {
          onOpenQrDeliver();
          sendResult({ ok: true, opened: 'qr_deliver_modal' });
        } else if (act === 'open_quick_search' && onOpenQuickSearch) {
          onOpenQuickSearch();
          sendResult({ ok: true, opened: 'quick_search_modal' });
        } else if (act === 'open_shortcuts_guide' && onOpenShortcutsGuide) {
          onOpenShortcutsGuide();
          sendResult({ ok: true, opened: 'shortcuts_guide_modal' });
        } else if (act === 'toggle_theme' && onToggleTheme) {
          const requestedTheme =
            args.theme === 'light' || args.theme === 'dark' ? args.theme : 'toggle';
          onToggleTheme(requestedTheme);
          sendResult({ ok: true, theme: requestedTheme });
        } else if (act === 'trigger_cloud_sync' && onTriggerSync) {
          void onTriggerSync();
          sendResult({ ok: true, synced: true });
        } else if (act === 'switch_inventory_branch' && onSwitchBranch) {
          const targetBranch = String(args.branchId || args.branchName || '');
          const ok = onSwitchBranch(targetBranch);
          sendResult(ok ? { ok: true, switchedBranch: targetBranch } : { ok: false, error: 'Branch not found.' });
        } else if (act === 'open_order' && matchedCust) {
          onOpenOrder(matchedCust.id);
          sendResult({ ok: true, opened: 'order', customerName: matchedCust.name });
        } else if (act === 'open_invoice' && (matchedCust || matchedRep)) {
          onOpenInvoice(matchedCust ? { customerId: matchedCust.id } : { repairId: matchedRep!.id });
          sendResult({ ok: true, opened: 'invoice' });
        } else if (act === 'open_customer_profile' && matchedCust && onOpenCustomerProfile) {
          onOpenCustomerProfile(matchedCust.customerProfileId || matchedCust.id);
          sendResult({ ok: true, opened: 'profile', customerName: matchedCust.name });
        } else if (act === 'open_whatsapp' && (matchedCust || matchedRep)) {
          onOpenCustomerWhatsApp?.(
            matchedCust ? { customer: matchedCust } : { repair: matchedRep! },
          );
          sendResult({ ok: true, opened: 'whatsapp' });
        } else {
          sendResult({ ok: false, error: 'Record or action not available in current data.' });
        }
        return;
      }

      if (name === 'mido_propose_confirmed_action') {
        const actionType = String(args.actionType || '') as AssistantActionType;
        const proposed: AssistantSuggestedAction = {
          type: actionType,
          autoExecute: false,
          requiresConfirmation: true,
          label: String(args.summaryLabel || actionType),
          recordId: String(args.recordId || ''),
          targetPage: '',
          nextStage: typeof args.nextStage === 'number' ? args.nextStage : 0,
          payload: {
            ...(typeof args.name === 'string' ? { name: args.name } : {}),
            ...(typeof args.phone === 'string' ? { phone: args.phone } : {}),
            ...(typeof args.frame === 'string' ? { frame: args.frame } : {}),
            ...(typeof args.brand === 'string' ? { brand: args.brand } : {}),
            ...(typeof args.sku === 'string' ? { sku: args.sku } : {}),
            ...(typeof args.colorName === 'string' ? { colorName: args.colorName } : {}),
            ...(typeof args.size === 'string' ? { size: args.size } : {}),
            ...(typeof args.qty === 'number' ? { qty: args.qty } : {}),
            ...(typeof args.delta === 'number' ? { delta: args.delta } : {}),
            ...(typeof args.lowStockThreshold === 'number' ? { lowStockThreshold: args.lowStockThreshold } : {}),
            ...(args.category === 'frame' || args.category === 'lens' || args.category === 'service'
              ? { category: args.category }
              : {}),
            ...(typeof args.categoryId === 'string' ? { categoryId: args.categoryId } : {}),
            ...(typeof args.categoryName === 'string' ? { categoryName: args.categoryName } : {}),
            ...(typeof args.branchId === 'string' ? { branchId: args.branchId } : {}),
            ...(typeof args.branchName === 'string' ? { branchName: args.branchName } : {}),
            ...(typeof args.branchCode === 'string' ? { branchCode: args.branchCode } : {}),
            ...(typeof args.modelId === 'string' ? { modelId: args.modelId } : {}),
            ...(typeof args.variantId === 'string' ? { variantId: args.variantId } : {}),
            ...(args.deleteTarget === 'model' || args.deleteTarget === 'variant'
              ? { deleteTarget: args.deleteTarget }
              : {}),
            ...(typeof args.sheetId === 'string' ? { sheetId: args.sheetId } : {}),
            ...(typeof args.sheetName === 'string' ? { sheetName: args.sheetName } : {}),
            ...(typeof args.sph === 'string' ? { sph: args.sph } : {}),
            ...(typeof args.cyl === 'string' ? { cyl: args.cyl } : {}),
            ...(typeof args.framePrice === 'number' ? { framePrice: args.framePrice } : {}),
            ...(typeof args.lens === 'string' ? { lens: args.lens } : {}),
            ...(typeof args.lensPrice === 'number' ? { lensPrice: args.lensPrice } : {}),
            ...(typeof args.total === 'number' ? { total: args.total } : {}),
            ...(typeof args.paid === 'number' ? { paid: args.paid } : {}),
            ...(typeof args.glassesType === 'string' ? { glassesType: args.glassesType } : {}),
            ...(typeof args.weldingType === 'string' ? { weldingType: args.weldingType } : {}),
            ...(typeof args.pickupDate === 'string' ? { pickupDate: args.pickupDate } : {}),
            ...(typeof args.shopName === 'string' ? { shopName: args.shopName } : {}),
            ...(typeof args.address === 'string' ? { address: args.address } : {}),
            ...(typeof args.publicBaseUrl === 'string' ? { publicBaseUrl: args.publicBaseUrl } : {}),
            ...(typeof args.autoWhatsApp === 'boolean' ? { autoWhatsApp: args.autoWhatsApp } : {}),
            ...(args.uiLanguage === 'ar' || args.uiLanguage === 'en'
              ? { uiLanguage: args.uiLanguage }
              : {}),
            ...(typeof args.notes === 'string' ? { notes: args.notes } : {}),
          },
        };
        enqueueConfirmation(proposed);
        sendResult({
          ok: true,
          awaitingUserConfirmation: true,
          message: 'Confirmation summary card displayed to the user on screen.',
        });
        return;
      }

      sendResult({ ok: false, error: `Unknown live tool: ${name}` });
    },
    [
      enqueueConfirmation,
      onAddCustomer,
      onAddRepair,
      onNavigate,
      onOpenCustomerProfile,
      onOpenCustomerWhatsApp,
      onOpenInvoice,
      onOpenOrder,
      onOpenQrDeliver,
      onOpenQuickSearch,
      onOpenShortcutsGuide,
      onSwitchBranch,
      onToast,
      onToggleTheme,
      onTriggerSync,
    ],
  );

  const speakLiveTurnReply = useCallback(async (text: string) => {
    const cleanText = cleanTextForSpeech(text);
    if (!cleanText || liveManualCloseRef.current) return;
    if (speechControllerRef.current && speechControllerRef.current !== liveTurnSpeechRef.current) {
      speechControllerRef.current.clearPlayback();
    }
    setLiveState('speaking');
    setLiveOutputText(cleanText.slice(0, 220));

    let ctrl = liveTurnSpeechRef.current;
    if (!ctrl) {
      ctrl = new StreamingSpeechController();
      ctrl.warmup();
      liveTurnSpeechRef.current = ctrl;
    } else {
      ctrl.clearPlayback();
    }
    speechControllerRef.current = ctrl;
    const chunks =
      cleanText.length <= MAX_TTS_SPEECH_CHARS
        ? [cleanText]
        : splitSpeechChunks(cleanText, {
            firstChunkMaxChars: 650,
            nextChunkMaxChars: 900,
          });

    try {
      for (const chunk of chunks) {
        if (liveManualCloseRef.current || speechControllerRef.current !== ctrl) break;
        ctrl.enqueueSegment(chunk, {
          getAuthHeaders: getTtsAuthHeaders,
          voiceName: liveDataRef.current.prefs.voiceName,
          allowBrowserFallback: true,
          onAudioStart: () => {
            if (!liveManualCloseRef.current) {
              setLiveSpeakerBlocked(false);
            }
          },
          onError: (err) => {
            if (!liveManualCloseRef.current) {
              if (err instanceof AudioAutoplayBlockedError || /autoplay|notallowed|منع تشغيل/i.test(err.message)) {
                setLiveSpeakerBlocked(true);
              }
              setLiveError(err.message || 'تعذر تشغيل الرد الصوتي.');
            }
          },
        });
      }
      await ctrl.waitUntilIdle();
    } finally {
      if (speechControllerRef.current === ctrl) {
        speechControllerRef.current = null;
      }
      setLiveOutputText('');
    }
  }, [getTtsAuthHeaders]);

  const prewarmedSpeechRef = useRef<StreamingSpeechController | null>(null);
  const prewarmedLiveAudioRef = useRef<LiveVoiceAudioSession | null>(null);

  const sendRef = useRef<
    (
      raw: string,
      opts?: {
        fromVoice?: boolean;
        isRetry?: boolean;
        skipAutoSpeak?: boolean;
        useLiveSpeechController?: boolean;
        awaitAutoSpeak?: boolean;
        onReplyReady?: (replyText: string) => void;
      },
    ) => Promise<string | null>
  >(async () => null);

  const cancelActiveHandsFreeTurn = useCallback(() => {
    handsFreeTurnGenRef.current += 1;
    handsFreeTranscribeAbortRef.current?.abort();
    handsFreeTranscribeAbortRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    requestGenRef.current += 1;
    sendingLockRef.current = false;
    handsFreeBusyRef.current = false;
    setLoading(false);
    setStreamingReply('');
    setStreamPhase(null);
    stopActiveSpeech();
    setLiveInputText('');
    setLiveOutputText('');
    setLiveError('');
    liveStateRef.current = 'listening';
    setLiveState('listening');
  }, []);

  const startHandsFreeLiveSession = useCallback(async () => {
    if (liveManualCloseRef.current) return;
    stopLiveResources(false);
    liveModeRef.current = 'turn_based';
    setLiveMode('turn_based');
    setLiveError('');
    liveStateRef.current = 'connecting';
    setLiveState('connecting');

    const client = new HandsFreeLiveVoiceClient({
      silenceCommitMs: 950,
      onMicLevel: (rms) => setLiveMicLevel(rms),
      onSpeechDetectedChange: (detected) => setLiveSpeechDetected(detected),
      onError: (msg) => setLiveError(msg),
      onBargeIn: () => {
        if (liveManualCloseRef.current) return;
        cancelActiveHandsFreeTurn();
      },
      onTurnAudio: (blob, mimeType) => {
        if (liveManualCloseRef.current || handsFreeBusyRef.current) return;
        const turnGen = ++handsFreeTurnGenRef.current;
        void (async () => {
          handsFreeBusyRef.current = true;
          client.pauseListening({ monitorBargeIn: true });
          setLiveError('');
          liveStateRef.current = 'thinking';
          setLiveState('thinking');
          try {
            const audioBase64 = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => {
                const raw = typeof reader.result === 'string' ? reader.result : '';
                const commaIdx = raw.indexOf(',');
                resolve(commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw);
              };
              reader.onerror = () => reject(new Error('تعذر قراءة الصوت'));
              reader.readAsDataURL(blob);
            });

            if (liveManualCloseRef.current || turnGen !== handsFreeTurnGenRef.current) return;

            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            const idToken = await getFastIdToken();
            if (idToken) headers.Authorization = `Bearer ${idToken}`;

            if (liveManualCloseRef.current || turnGen !== handsFreeTurnGenRef.current) return;

            const sttAbort = new AbortController();
            handsFreeTranscribeAbortRef.current = sttAbort;
            const sttTimeoutId = window.setTimeout(() => sttAbort.abort(), 15_000);
            let res: Response;
            try {
              res = await fetch('/api/assistant/transcribe', {
                method: 'POST',
                headers,
                signal: sttAbort.signal,
                body: JSON.stringify({
                  audioBase64,
                  mimeType,
                  language: liveDataRef.current.prefs.language,
                }),
              });
            } finally {
              window.clearTimeout(sttTimeoutId);
              if (handsFreeTranscribeAbortRef.current === sttAbort) {
                handsFreeTranscribeAbortRef.current = null;
              }
            }
            const data = (await res.json().catch(() => null)) as {
              ok?: boolean;
              transcript?: string;
              error?: string;
            } | null;

            if (liveManualCloseRef.current || turnGen !== handsFreeTurnGenRef.current) return;

            if (!res.ok || !data?.ok) {
              setLiveError(
                data?.error ||
                  (res.status === 422
                    ? 'لم أسمع الكلام بوضوح — اقترب من المايك وتحدث مجدداً.'
                    : 'تعذر تحويل الصوت لنص على الخادم.'),
              );
              return;
            }

            const transcript = (data.transcript || '').trim();
            if (!transcript) {
              setLiveError('لم أسمع الكلام بوضوح — حاول مرة أخرى.');
              return;
            }

            setLiveInputText(transcript);
            setLiveRecentTurns((prev) => [
              ...prev.slice(-8),
              { id: createAssistantMessageId(), role: 'user', text: transcript, atMs: Date.now() },
            ]);

            let recordedAssistantTurn = false;
            const replyText = await sendRef.current(transcript, {
              fromVoice: true,
              useLiveSpeechController: true,
              awaitAutoSpeak: true,
              onReplyReady: (text) => {
                if (
                  liveManualCloseRef.current ||
                  turnGen !== handsFreeTurnGenRef.current ||
                  recordedAssistantTurn
                ) {
                  return;
                }
                recordedAssistantTurn = true;
                setLiveInputText('');
                setLiveRecentTurns((prev) => [
                  ...prev.slice(-8),
                  {
                    id: createAssistantMessageId(),
                    role: 'assistant',
                    text,
                    atMs: Date.now(),
                  },
                ]);
              },
            });
            if (liveManualCloseRef.current || turnGen !== handsFreeTurnGenRef.current) return;
            setLiveInputText('');

            if (replyText && !recordedAssistantTurn) {
              setLiveRecentTurns((prev) => [
                ...prev.slice(-8),
                {
                  id: createAssistantMessageId(),
                  role: 'assistant',
                  text: replyText,
                  atMs: Date.now(),
                },
              ]);
            }
          } catch (err) {
            if (
              !liveManualCloseRef.current &&
              turnGen === handsFreeTurnGenRef.current &&
              (err as Error)?.name !== 'AbortError'
            ) {
              setLiveError(
                err instanceof Error ? err.message : 'تعذر إتمام الدور الصوتي، حاول مجدداً.',
              );
            } else if (
              !liveManualCloseRef.current &&
              turnGen === handsFreeTurnGenRef.current &&
              (err as Error)?.name === 'AbortError'
            ) {
              setLiveError('انتهت مهلة تحويل الصوت لنص — تحدث مجدداً.');
            }
          } finally {
            if (turnGen === handsFreeTurnGenRef.current) {
              handsFreeBusyRef.current = false;
              setLiveInputText('');
              setLiveOutputText('');
              if (!liveManualCloseRef.current && handsFreeClientRef.current === client) {
                liveStateRef.current = 'listening';
                setLiveState('listening');
                client.resumeListening();
              }
            }
          }
        })();
      },
    });

    client.setMuted(liveMuted);
    handsFreeClientRef.current = client;
    await client.start();
    if (liveManualCloseRef.current) {
      client.stop();
      return;
    }
    liveStateRef.current = 'listening';
    setLiveState('listening');
  }, [cancelActiveHandsFreeTurn, getFastIdToken, liveMuted, stopLiveResources]);

  const connectLiveSession = useCallback(
    async (isReconnect = false) => {
      if (liveManualCloseRef.current) return;
      stopLiveResources(false);
      setLiveError('');
      setLiveState(isReconnect ? 'reconnecting' : 'connecting');

      try {
        const d = liveDataRef.current;
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        const idToken = await getFastIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;

        const contextSnapshot = buildAssistantContext(d.shopName, d.customers, d.repairs, {
          priceItems: d.priceItems,
          variants: d.variants,
          movements: d.movements,
          lowStockAlerts: d.lowStockAlerts,
          orderFeedbacks: d.orderFeedbacks,
          lensInventory: d.lensInventory,
          compact: true,
          speedMode: 'fast',
        });

        const memorySummary = d.activeThread.messages
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.text.slice(0, 180)}`)
          .join('\n');

        const audioSession = prewarmedLiveAudioRef.current ?? new LiveVoiceAudioSession();
        prewarmedLiveAudioRef.current = null;
        audioSession.setMuted(liveMuted);
        audioSession.onAudioChunk = (base64Pcm16, rms) => {
          setLiveMicLevel(rms);
          const now = Date.now();
          const isSpeaking =
            liveStateRef.current === 'speaking' || Boolean(liveAudioSessionRef.current?.isPlayingOutput());
          if (isSpeaking) {
            const barge = stepBargeInDetector({
              rms,
              nowMs: now,
              noiseFloor: liveNoiseFloorRef.current,
              bargeInStartedAtMs: liveBargeInStartedAtRef.current,
              lastBargeInAtMs: liveLastBargeInAtRef.current,
            });
            liveBargeInStartedAtRef.current = barge.bargeInStartedAtMs;
            liveLastBargeInAtRef.current = barge.lastBargeInAtMs;
            if (barge.triggered) {
              liveAudioSessionRef.current?.interruptPlayback();
              liveAudioSessionRef.current?.suppressOutputFor(400);
              const partialOut = liveOutputAccRef.current.trim();
              if (partialOut) {
                setLiveRecentTurns((prev) => [
                  ...prev.slice(-8),
                  { id: createAssistantMessageId(), role: 'assistant', text: partialOut, atMs: now },
                ]);
                liveOutputAccRef.current = '';
                setLiveOutputText('');
              }
              liveStateRef.current = 'listening';
              setLiveState('listening');
              const activeWs = liveWsRef.current;
              if (activeWs && activeWs.readyState === WebSocket.OPEN) {
                activeWs.send(JSON.stringify({ type: 'interrupt' }));
              }
            }
          } else {
            liveBargeInStartedAtRef.current = 0;
            liveNoiseFloorRef.current =
              liveNoiseFloorRef.current * 0.92 + Math.min(0.025, rms) * 0.08;
          }

          const ws = liveWsRef.current;
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'audio', audio: base64Pcm16 }));
          }
        };
        audioSession.onPlaybackStateChange = (playing) => {
          setLiveState((prev) => {
            if (prev === 'idle' || prev === 'error' || prev === 'reconnecting') return prev;
            const next = playing ? 'speaking' : 'listening';
            liveStateRef.current = next;
            return next;
          });
        };
        audioSession.onPlaybackError = (err) => {
          if (!liveManualCloseRef.current) {
            setLiveSpeakerBlocked(true);
            setLiveError(err.message || 'المتصفح حظر الصوت التلقائي — اضغط تفعيل السماعة.');
          }
        };

        // Run live-ticket fetch & microphone capture startup concurrently to slash Live Voice startup delay
        const ticketPromise = fetch('/api/assistant/live-ticket', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            voiceName: d.prefs.voiceName,
            language: d.prefs.language,
            allowWebSearch: d.prefs.allowWebSearch,
            context: contextSnapshot,
            memory: memorySummary,
          }),
        });
        const capturePromise = audioSession.startCapture();

        const [ticketRes] = await Promise.all([ticketPromise, capturePromise]);
        const ticketData = (await ticketRes.json().catch(() => null)) as {
          ok?: boolean;
          mode?: 'websocket' | 'turn_based';
          ticket?: string;
          error?: string;
        } | null;

        if (ticketRes.status === 501 || (ticketRes.ok && ticketData?.mode === 'turn_based')) {
          audioSession.stop();
          await startHandsFreeLiveSession();
          return;
        }

        if (!ticketRes.ok || !ticketData?.ok || !ticketData.ticket) {
          audioSession.stop();
          throw new Error(ticketData?.error || 'تعذر الحصول على تصريح الاتصال الصوتي.');
        }

        if (liveManualCloseRef.current) {
          audioSession.stop();
          return;
        }

        liveModeRef.current = 'websocket';
        setLiveMode('websocket');
        liveAudioSessionRef.current = audioSession;

        let wsReadyReceived = false;
        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(
          `${wsProto}//${window.location.host}/api/assistant/live?ticket=${encodeURIComponent(ticketData.ticket)}`,
        );
        liveWsRef.current = ws;

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data || '{}')) as {
              type?: string;
              data?: string;
              mimeType?: string;
              text?: string;
              finished?: boolean;
              status?: string;
              error?: string;
              id?: string;
              name?: string;
              args?: Record<string, unknown>;
              kind?: string;
            };

            if (msg.type === 'ready') {
              wsReadyReceived = true;
              liveReconnectAttemptRef.current = 0;
              setLiveState('listening');
              setLiveError('');
            } else if (msg.type === 'audio' && msg.data) {
              liveAudioSessionRef.current?.enqueueOutputPcm24k(msg.data, msg.mimeType);
            } else if (msg.type === 'interrupted') {
              liveAudioSessionRef.current?.interruptPlayback();
              const partialOut = liveOutputAccRef.current.trim();
              if (partialOut) {
                setLiveRecentTurns((prev) => [
                  ...prev.slice(-8),
                  { id: createAssistantMessageId(), role: 'assistant', text: partialOut, atMs: Date.now() },
                ]);
                liveOutputAccRef.current = '';
                setLiveOutputText('');
              }
              liveStateRef.current = 'listening';
              setLiveState('listening');
            } else if (msg.type === 'input_transcript' && msg.text) {
              liveAudioSessionRef.current?.clearOutputSuppression();
              liveInputAccRef.current += msg.text;
              setLiveInputText(liveInputAccRef.current);
              if (msg.finished) {
                const finalized = liveInputAccRef.current.trim();
                liveInputAccRef.current = '';
                setLiveInputText('');
                if (finalized) {
                  setLiveRecentTurns((prev) => [
                    ...prev.slice(-8),
                    { id: createAssistantMessageId(), role: 'user', text: finalized, atMs: Date.now() },
                  ]);
                  updateActiveThread((prev) => ({
                    ...prev,
                    messages: [
                      ...prev.messages,
                      { id: createAssistantMessageId(), role: 'user', text: finalized, createdAt: Date.now() },
                    ],
                  }));
                }
              }
            } else if (msg.type === 'output_transcript' && msg.text) {
              liveOutputAccRef.current += msg.text;
              setLiveOutputText(liveOutputAccRef.current);
              if (msg.finished) {
                const finalizedOut = liveOutputAccRef.current.trim();
                liveOutputAccRef.current = '';
                setLiveOutputText('');
                if (finalizedOut) {
                  setLiveRecentTurns((prev) => [
                    ...prev.slice(-8),
                    { id: createAssistantMessageId(), role: 'assistant', text: finalizedOut, atMs: Date.now() },
                  ]);
                  updateActiveThread((prev) => ({
                    ...prev,
                    messages: [
                      ...prev.messages,
                      { id: createAssistantMessageId(), role: 'assistant', text: finalizedOut, createdAt: Date.now() },
                    ],
                  }));
                }
              }
            } else if (msg.type === 'interaction_status') {
              if (msg.status === 'in_progress') {
                liveAudioSessionRef.current?.clearOutputSuppression();
                setLiveState((prev) => {
                  const next = prev === 'speaking' ? 'speaking' : 'thinking';
                  liveStateRef.current = next;
                  return next;
                });
              } else if (msg.status === 'idle') {
                liveAudioSessionRef.current?.clearOutputSuppression();
                setLiveState((prev) => {
                  const next =
                    prev === 'speaking' || liveAudioSessionRef.current?.isPlayingOutput()
                      ? 'speaking'
                      : 'listening';
                  liveStateRef.current = next;
                  return next;
                });
              }
            } else if (msg.type === 'go_away') {
              ws.close(1012, 'GoAway reconnect');
            } else if (msg.type === 'turn_complete') {
              liveAudioSessionRef.current?.clearOutputSuppression();
              const flushIn = liveInputAccRef.current.trim();
              const flushOut = liveOutputAccRef.current.trim();
              liveInputAccRef.current = '';
              liveOutputAccRef.current = '';
              setLiveInputText('');
              setLiveOutputText('');
              if (flushIn || flushOut) {
                const additions: LiveTranscriptItem[] = [];
                const msgAdditions: PersistedChatMessage[] = [];
                if (flushIn) {
                  additions.push({ id: createAssistantMessageId(), role: 'user', text: flushIn, atMs: Date.now() });
                  msgAdditions.push({ id: createAssistantMessageId(), role: 'user', text: flushIn, createdAt: Date.now() });
                }
                if (flushOut) {
                  additions.push({ id: createAssistantMessageId(), role: 'assistant', text: flushOut, atMs: Date.now() });
                  msgAdditions.push({ id: createAssistantMessageId(), role: 'assistant', text: flushOut, createdAt: Date.now() });
                }
                setLiveRecentTurns((prev) => [...prev.slice(-8), ...additions]);
                updateActiveThread((prev) => ({
                  ...prev,
                  messages: [...prev.messages, ...msgAdditions],
                }));
              }
              if (!liveAudioSessionRef.current?.isPlayingOutput()) {
                liveStateRef.current = 'listening';
                setLiveState('listening');
              }
            } else if (msg.type === 'tool_side_effect') {
              if (msg.kind === 'web_search' && msg.data && typeof msg.data === 'object') {
                const payload = msg.data as unknown as { results?: AssistantWebSource[]; answer?: string };
                if (Array.isArray(payload.results)) {
                  setSearchResults(payload.results);
                  setSearchAnswer(payload.answer);
                }
              } else if (msg.kind === 'images' && msg.data && typeof msg.data === 'object') {
                const payload = msg.data as unknown as { images?: ProductImageCard[] };
                if (Array.isArray(payload.images)) {
                  setGalleryImages(payload.images);
                }
              }
            } else if (msg.type === 'client_tool_call' && msg.id && msg.name) {
              void handleLiveClientToolCall(msg.id, msg.name, msg.args || {});
            } else if (msg.type === 'error' && msg.error) {
              setLiveError(msg.error);
            }
          } catch {
            // ignore malformed websocket event
          }
        };

        ws.onerror = () => {
          setLiveError('حدث انقطاع مؤقت في قناة الصوت المباشر.');
        };

        ws.onclose = () => {
          if (liveManualCloseRef.current) return;
          liveAudioSessionRef.current?.stop();
          liveAudioSessionRef.current = null;
          if (!wsReadyReceived && !isReconnect) {
            void startHandsFreeLiveSession().catch((fallbackErr) => {
              setLiveState('error');
              setLiveError(
                fallbackErr instanceof Error
                  ? fallbackErr.message
                  : 'تعذر فتح قناة الصوت المباشر.',
              );
            });
            return;
          }
          if (liveReconnectAttemptRef.current < 3) {
            liveReconnectAttemptRef.current += 1;
            const delay = liveReconnectAttemptRef.current * 1500;
            setLiveState('reconnecting');
            liveReconnectTimerRef.current = window.setTimeout(() => {
              void connectLiveSession(true);
            }, delay);
          } else {
            setLiveState('error');
            setLiveError('انقطع الاتصال بالصوت المباشر. اضغط إعادة الاتصال للمتابعة.');
          }
        };
      } catch (err) {
        stopLiveResources(false);
        setLiveState('error');
        setLiveError(
          err instanceof Error
            ? err.message
            : 'تعذر فتح الميكروفون أو الاتصال بـ Gemini Live.',
        );
      }
    },
    [
      handleLiveClientToolCall,
      liveMuted,
      startHandsFreeLiveSession,
      stopLiveResources,
      updateActiveThread,
    ],
  );

  const startLiveVoice = () => {
    stopActiveSpeech();
    prewarmedLiveAudioRef.current?.stop();
    const session = new LiveVoiceAudioSession();
    session.warmupOutput();
    prewarmedLiveAudioRef.current = session;
    if (!liveTurnSpeechRef.current) {
      liveTurnSpeechRef.current = new StreamingSpeechController();
    }
    liveTurnSpeechRef.current.warmup();
    setLiveSpeakerBlocked(false);
    setError('');
    setActiveTab('chat');
    liveManualCloseRef.current = false;
    liveReconnectAttemptRef.current = 0;
    setLiveRecentTurns([]);
    void connectLiveSession(false);
  };

  const endLiveVoice = () => {
    liveManualCloseRef.current = true;
    prewarmedLiveAudioRef.current?.stop();
    prewarmedLiveAudioRef.current = null;
    stopActiveSpeech(true);
    stopLiveResources(true);
  };

  const toggleLiveMute = () => {
    setLiveMuted((prev) => {
      const next = !prev;
      liveAudioSessionRef.current?.setMuted(next);
      handsFreeClientRef.current?.setMuted(next);
      return next;
    });
  };

  const interruptLiveVoice = () => {
    if (liveModeRef.current === 'turn_based') {
      cancelActiveHandsFreeTurn();
      handsFreeClientRef.current?.resumeListening({ forceFreshRecorder: true });
      return;
    }
    liveAudioSessionRef.current?.interruptPlayback();
    liveAudioSessionRef.current?.suppressOutputFor(400);
    const ws = liveWsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'interrupt' }));
    }
    stopActiveSpeech();
    liveOutputAccRef.current = '';
    setLiveOutputText('');
    liveStateRef.current = 'listening';
    setLiveState('listening');
  };

  const commitHandsFreeTurn = () => {
    handsFreeClientRef.current?.commitCurrentTurn();
  };

  const unlockLiveSpeaker = async () => {
    let unlocked = false;
    if (liveAudioSessionRef.current) {
      unlocked = await liveAudioSessionRef.current.resumeOutput();
    }
    if (liveTurnSpeechRef.current) {
      liveTurnSpeechRef.current.warmup();
      if (liveTurnSpeechRef.current.isAudioUnlocked()) unlocked = true;
    }
    if (unlocked || liveModeRef.current === 'turn_based') {
      setLiveSpeakerBlocked(false);
      setLiveError('');
      onToast('تم تفعيل سماعة الصوت بنجاح');
    }
  };

  const speakAssistantReply = async (msgKey: string, text: string) => {
    const cleanText = cleanTextForSpeech(text);
    if (!cleanText) return;
    if (speakingMsgKey === msgKey || loadingSpeechMsgKey === msgKey) {
      stopActiveSpeech();
      return;
    }
    stopActiveSpeech();
    setBlockedSpeech(null);
    setLoadingSpeechMsgKey(msgKey);
    const ctrl = speechControllerRef.current ?? new StreamingSpeechController();
    ctrl.warmup();
    speechControllerRef.current = ctrl;
    const chunks =
      cleanText.length <= MAX_TTS_SPEECH_CHARS
        ? [cleanText]
        : splitSpeechChunks(cleanText, {
            firstChunkMaxChars: 650,
            nextChunkMaxChars: 900,
          });
    let encounteredError = false;
    try {
      for (const chunk of chunks) {
        if (speechControllerRef.current !== ctrl) break;
        ctrl.enqueueSegment(chunk, {
          getAuthHeaders: getTtsAuthHeaders,
          voiceName: prefs.voiceName,
          allowBrowserFallback: true,
          onAudioStart: () => {
            if (speechControllerRef.current === ctrl) {
              setLoadingSpeechMsgKey(null);
              setSpeakingMsgKey(msgKey);
            }
          },
          onError: (err) => {
            encounteredError = true;
            if (err instanceof AudioAutoplayBlockedError || /autoplay|notallowed|منع تشغيل/i.test(err.message)) {
              setBlockedSpeech({ msgKey, text });
            } else {
              onToast(err.message || 'تعذر تشغيل الرد الصوتي.');
            }
          },
        });
      }
      await ctrl.waitUntilIdle();
    } finally {
      if (speechControllerRef.current === ctrl) {
        setLoadingSpeechMsgKey(null);
        setSpeakingMsgKey(null);
      } else if (encounteredError) {
        setLoadingSpeechMsgKey(null);
        setSpeakingMsgKey(null);
      }
    }
  };

  const cancelActiveRequest = useCallback(() => {
    requestGenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    sendingLockRef.current = false;
    setLoading(false);
    setStreamingReply('');
    setStreamPhase(null);
  }, []);

  const send = async (
    raw: string,
    opts: {
      fromVoice?: boolean;
      isRetry?: boolean;
      skipAutoSpeak?: boolean;
      useLiveSpeechController?: boolean;
      awaitAutoSpeak?: boolean;
      onReplyReady?: (replyText: string) => void;
    } = {},
  ): Promise<string | null> => {
    const text = raw.trim();
    if (!text && !attachedImage) return null;

    // Supersede any slower in-flight request immediately instead of blocking the user
    abortRef.current?.abort();
    abortRef.current = null;
    const gen = ++requestGenRef.current;

    // If Live Voice WebSocket is open and there's no image attachment, inject text straight into Live session too
    if (liveState !== 'idle' && liveWsRef.current?.readyState === WebSocket.OPEN && !attachedImage) {
      liveWsRef.current.send(JSON.stringify({ type: 'text', text }));
      const liveUserMessage: PersistedChatMessage = {
        id: createAssistantMessageId(),
        role: 'user',
        text,
        createdAt: Date.now(),
      };
      updateActiveThread((prev) => ({
        ...prev,
        messages: appendUserMessageIfNotDuplicate(prev.messages, liveUserMessage),
      }));
      setInput('');
      return null;
    }

    sendingLockRef.current = true;
    stopActiveSpeech();
    setBlockedSpeech(null);
    const displayText = text || 'تحليل الصورة المرفقة';
    const userMessage: PersistedChatMessage = {
      id: createAssistantMessageId(),
      role: 'user',
      text: attachedImage ? `${displayText}\n[صورة مرفقة: ${attachedImage.name}]` : displayText,
      createdAt: Date.now(),
    };
    const nextMessages = appendUserMessageIfNotDuplicate(messages, userMessage, {
      hasAttachment: Boolean(attachedImage),
      isRetry: opts.isRetry,
    });
    const apiPayload = buildAssistantChatPayload(
      nextMessages,
      olderMemory,
      Math.min(prefs.speedMode === 'balanced' ? 6 : 4, MAX_API_RECENT_MESSAGES),
    );
    const pendingImg = attachedImage;
    setAttachedImage(null);
    setActiveTab('chat');

    updateActiveThread((prev) => ({
      ...prev,
      messages: appendUserMessageIfNotDuplicate(prev.messages, userMessage, {
        hasAttachment: Boolean(pendingImg),
        isRetry: opts.isRetry,
      }),
    }));
    setInput('');
    setError('');
    setStreamingReply('');
    setStreamPhase(null);
    lastFailedQueryRef.current = null;

    // Zero-latency client fast path for pure navigation or unambiguous local lookups
    if (!pendingImg && text) {
      const instant = tryInstantLocalAssistantCommand(text, {
        customers,
        repairs,
        priceItems,
        variants,
        branches,
        categories,
        movements,
        lensInventory,
        missingLensOrders,
      });
      if (instant) {
        const assistantMsgId = createAssistantMessageId();
        const actionKey = `act:${assistantMsgId}:0`;
        const assistantMessage: PersistedChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          text: instant.reply,
          whatsappDrafts: [],
          suggestedActions: [instant.action],
          createdAt: Date.now(),
        };
        updateActiveThread((prev) => ({
          ...prev,
          messages: [...prev.messages, assistantMessage],
          executedActions: { ...prev.executedActions, [actionKey]: true },
          ...(instant.readResult
            ? {
                executedResults: {
                  ...prev.executedResults,
                  [actionKey]: {
                    id: instant.readResult.matchedRecordId,
                    label: instant.readResult.summaryText,
                    kind: 'update',
                  },
                },
              }
            : {}),
        }));
        if (instant.directNavigatePage) {
          requestClose();
          onNavigate(instant.directNavigatePage);
          onToast(`تم فتح صفحة: ${PAGE_LABELS[instant.directNavigatePage] || instant.directNavigatePage}`);
        } else if (instant.openModal === 'add_customer') {
          requestClose();
          onAddCustomer();
        } else if (instant.openModal === 'add_repair') {
          requestClose();
          onAddRepair();
        } else if (instant.openModal === 'qr_deliver') {
          requestClose();
          onOpenQrDeliver?.();
        } else if (instant.openModal === 'quick_search') {
          requestClose();
          onOpenQuickSearch?.();
        } else if (instant.openModal === 'shortcuts_guide') {
          requestClose();
          onOpenShortcutsGuide?.();
        } else if (instant.systemAction === 'toggle_theme') {
          onToggleTheme?.(instant.action.payload?.theme || 'toggle');
        } else if (instant.systemAction === 'trigger_cloud_sync') {
          void onTriggerSync?.();
        }
        opts.onReplyReady?.(instant.reply);
        const wantsInstantSpeak =
          !opts.skipAutoSpeak &&
          Boolean(opts.useLiveSpeechController || ((opts.fromVoice || prefs.autoSpeakReplies) && liveState === 'idle'));
        if (wantsInstantSpeak) {
          if (opts.useLiveSpeechController) {
            if (opts.awaitAutoSpeak) {
              await speakLiveTurnReply(instant.reply);
            } else {
              void speakLiveTurnReply(instant.reply);
            }
          } else {
            const p = speakAssistantReply(`msg:${assistantMsgId}`, instant.reply);
            if (opts.awaitAutoSpeak) await p;
          }
        }
        sendingLockRef.current = false;
        return instant.reply;
      }
    }

    setLoading(true);
    setStreamPhase('thinking');

    const controller = new AbortController();
    abortRef.current = controller;
    const assistantMsgId = createAssistantMessageId();
    const msgSpeechKey = `msg:${assistantMsgId}`;
    const wantsAutoSpeak =
      !opts.skipAutoSpeak &&
      Boolean(opts.useLiveSpeechController || ((opts.fromVoice || prefs.autoSpeakReplies) && liveState === 'idle'));
    let earlySpeechCtrl: StreamingSpeechController | null = null;
    if (wantsAutoSpeak) {
      if (opts.useLiveSpeechController) {
        if (!liveTurnSpeechRef.current) {
          liveTurnSpeechRef.current = new StreamingSpeechController();
        }
        liveTurnSpeechRef.current.clearPlayback();
        liveTurnSpeechRef.current.warmup();
        earlySpeechCtrl = liveTurnSpeechRef.current;
      } else {
        earlySpeechCtrl =
          prewarmedSpeechRef.current ??
          speechControllerRef.current ??
          new StreamingSpeechController();
        prewarmedSpeechRef.current = null;
        earlySpeechCtrl.clearPlayback();
        earlySpeechCtrl.warmup();
      }
      speechControllerRef.current = earlySpeechCtrl;
    } else if (prewarmedSpeechRef.current) {
      prewarmedSpeechRef.current.clearPlayback();
    }
    let streamTextAcc = '';
    let speechFlushedUpTo = 0;
    let earlySpeechSegmentCount = 0;
    let pendingUiStreamText = '';
    let uiFlushRafId: number | null = null;
    const flushPendingUiText = () => {
      uiFlushRafId = null;
      if (!pendingUiStreamText || gen !== requestGenRef.current) return;
      const chunkToFlush = pendingUiStreamText;
      pendingUiStreamText = '';
      setStreamingReply((prev) => prev + chunkToFlush);
    };
    const cancelUiFlush = () => {
      if (uiFlushRafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(uiFlushRafId);
      }
      uiFlushRafId = null;
      pendingUiStreamText = '';
    };

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      };
      const idToken = await getFastIdToken();
      if (gen !== requestGenRef.current) return null;
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const ctxSig = `${shopName}|${customers.length}:${customers[0]?.id || ''}|${repairs.length}:${repairs[0]?.id || ''}|${variants.length}|${movements.length}|${priceItems.length}|${prefs.speedMode ?? 'fast'}|${text}`;
      let context = '';
      if (contextCacheRef.current?.sig === ctxSig) {
        context = contextCacheRef.current.text;
      } else {
        context = buildAssistantContext(shopName, customers, repairs, {
          priceItems,
          variants,
          movements,
          lowStockAlerts,
          orderFeedbacks,
          lensInventory,
          query: text,
          speedMode: prefs.speedMode ?? 'fast',
        });
        contextCacheRef.current = { sig: ctxSig, text: context };
      }

      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          messages: apiPayload.messages,
          ...(apiPayload.memory ? { memory: apiPayload.memory } : {}),
          context,
          model: prefs.preferredModel,
          speedMode: prefs.speedMode ?? 'fast',
          allowWebSearch: prefs.allowWebSearch,
          language: prefs.language,
          dailyLimit: prefs.dailyLimit,
          minuteLimit: prefs.minuteLimit,
          stream: true,
          ...(pendingImg ? { attachments: [pendingImg.attachment] } : {}),
        }),
      });

      type ChatResponsePayload = {
        ok?: boolean;
        reply?: string;
        whatsappDrafts?: AssistantWhatsappDraft[];
        suggestedActions?: AssistantSuggestedAction[];
        sources?: AssistantWebSource[];
        searchQueries?: string[];
        images?: ProductImageCard[];
        error?: string;
      };

      let effectiveStatus = res.status;
      let data: ChatResponsePayload | null = null;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();

      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8', { fatal: false });
        let sseBuffer = '';

        const processLine = (block: string) => {
          const dataLine = block
            .split('\n')
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim())
            .join('');
          if (!dataLine) return;
          try {
            const evt = JSON.parse(dataLine) as {
              type?: string;
              phase?: 'searching' | 'thinking' | 'tool' | 'fallback';
              text?: string;
              status?: number;
              payload?: ChatResponsePayload;
            };
            if (evt.type === 'status' && evt.phase && gen === requestGenRef.current) {
              setStreamPhase(evt.phase);
            } else if (evt.type === 'delta' && evt.text) {
              pendingUiStreamText += evt.text;
              if (uiFlushRafId === null) {
                if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                  uiFlushRafId = window.requestAnimationFrame(flushPendingUiText);
                } else {
                  flushPendingUiText();
                }
              }
              if (earlySpeechCtrl && speechControllerRef.current === earlySpeechCtrl) {
                streamTextAcc += evt.text;
                let extracted = extractSpeakableSentencePrefix(streamTextAcc, speechFlushedUpTo, 110, 320);
                while (extracted) {
                  speechFlushedUpTo = extracted.nextOffset;
                  earlySpeechSegmentCount += 1;
                  earlySpeechCtrl.enqueueSegment(extracted.chunk, {
                    getAuthHeaders: getTtsAuthHeaders,
                    voiceName: prefs.voiceName,
                    allowBrowserFallback: true,
                    onAudioStart: () => {
                      if (speechControllerRef.current === earlySpeechCtrl) {
                        setLoadingSpeechMsgKey(null);
                        setSpeakingMsgKey(msgSpeechKey);
                        if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
                          setLiveState('speaking');
                          setLiveSpeakerBlocked(false);
                        }
                      }
                    },
                    onError: (err) => {
                      if (err instanceof AudioAutoplayBlockedError || /autoplay|notallowed|منع تشغيل/i.test(err.message)) {
                        if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
                          setLiveSpeakerBlocked(true);
                        } else {
                          setBlockedSpeech({ msgKey: msgSpeechKey, text: data?.reply || streamTextAcc });
                        }
                      } else if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
                        setLiveError(err.message || 'تعذر تشغيل الرد الصوتي.');
                      } else {
                        onToast(err.message || 'تعذر تشغيل الرد الصوتي.');
                      }
                    },
                  });
                  extracted = extractSpeakableSentencePrefix(streamTextAcc, speechFlushedUpTo, 110, 320);
                }
              }
            } else if (evt.type === 'done') {
              if (typeof evt.status === 'number') effectiveStatus = evt.status;
              if (evt.payload) data = evt.payload;
            }
          } catch {
            // ignore malformed SSE chunk
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (value) {
            sseBuffer += decoder.decode(value, { stream: !done });
            let sepIdx = sseBuffer.indexOf('\n\n');
            while (sepIdx !== -1) {
              const block = sseBuffer.slice(0, sepIdx);
              sseBuffer = sseBuffer.slice(sepIdx + 2);
              processLine(block);
              sepIdx = sseBuffer.indexOf('\n\n');
            }
          }
          if (done) {
            sseBuffer += decoder.decode();
            if (sseBuffer.trim()) processLine(sseBuffer);
            break;
          }
        }
      } else {
        data = (await res.json().catch(() => null)) as ChatResponsePayload | null;
      }

      if (gen !== requestGenRef.current) return null;

      if (!res.ok || effectiveStatus >= 400 || !data?.ok || !data.reply) {
        const fallbackErr =
          effectiveStatus === 504
            ? 'استغرق الخادم وقتاً أطول من المعتاد، اضغط إعادة المحاولة.'
            : effectiveStatus === 401 || effectiveStatus === 403
              ? 'يرجى إعادة تسجيل الدخول ثم المحاولة مرة أخرى.'
              : effectiveStatus === 503
                ? 'خدمة المساعد غير مفعّلة على الخادم حالياً.'
                : `تعذر الوصول للمساعد حالياً${effectiveStatus ? ` (${effectiveStatus})` : ''}، جرّب تاني.`;
        throw new Error(data?.error || fallbackErr);
      }

      const actions = Array.isArray(data.suggestedActions) ? data.suggestedActions : [];
      const assistantMessage: PersistedChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: data.reply,
        whatsappDrafts: Array.isArray(data.whatsappDrafts) ? data.whatsappDrafts : [],
        suggestedActions: actions,
        ...(Array.isArray(data.sources) && data.sources.length > 0 ? { sources: data.sources } : {}),
        ...(Array.isArray(data.searchQueries) && data.searchQueries.length > 0
          ? { searchQueries: data.searchQueries }
          : {}),
        ...(Array.isArray(data.images) && data.images.length > 0 ? { images: data.images } : {}),
        createdAt: Date.now(),
      };
      if (Array.isArray(data.sources) && data.sources.length > 0) {
        setSearchResults(data.sources);
      }
      if (Array.isArray(data.images) && data.images.length > 0) {
        setGalleryImages(data.images);
      }

      cancelUiFlush();
      setStreamingReply('');
      setStreamPhase(null);
      updateActiveThread((prev) => ({
        ...prev,
        messages: [...prev.messages, assistantMessage],
      }));

      // Mandatory Confirmation Gate vs safe auto-execution
      for (let aIdx = 0; aIdx < actions.length; aIdx++) {
        const act = actions[aIdx];
        const key = `act:${assistantMsgId}:${aIdx}`;
        if (isConfirmationRequiredAction(act)) {
          enqueueConfirmation(act, key);
        } else if (act.autoExecute) {
          await executeSuggestedAction(key, act, { isAuto: true });
        }
      }

      opts.onReplyReady?.(data.reply);

      if (wantsAutoSpeak && gen === requestGenRef.current) {
        if (earlySpeechCtrl && earlySpeechSegmentCount > 0 && speechControllerRef.current === earlySpeechCtrl) {
          if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
            setLiveState('speaking');
            setLiveOutputText(cleanTextForSpeech(data.reply).slice(0, 220));
          }
          const remainingTail = data.reply.slice(speechFlushedUpTo);
          const cleanTail = cleanTextForSpeech(remainingTail);
          const tailChunks = !cleanTail
            ? []
            : cleanTail.length <= MAX_TTS_SPEECH_CHARS
              ? [cleanTail]
              : splitSpeechChunks(cleanTail, {
                  firstChunkMaxChars: 650,
                  nextChunkMaxChars: 900,
                });
          for (const tailChunk of tailChunks) {
            earlySpeechCtrl.enqueueSegment(tailChunk, {
              getAuthHeaders: getTtsAuthHeaders,
              voiceName: prefs.voiceName,
              allowBrowserFallback: true,
              onAudioStart: () => {
                if (speechControllerRef.current === earlySpeechCtrl) {
                  setLoadingSpeechMsgKey(null);
                  setSpeakingMsgKey(msgSpeechKey);
                  if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
                    setLiveState('speaking');
                    setLiveSpeakerBlocked(false);
                  }
                }
              },
              onError: (err) => {
                if (err instanceof AudioAutoplayBlockedError || /autoplay|notallowed|منع تشغيل/i.test(err.message)) {
                  if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
                    setLiveSpeakerBlocked(true);
                  } else {
                    setBlockedSpeech({ msgKey: msgSpeechKey, text: data?.reply || '' });
                  }
                } else if (opts.useLiveSpeechController && !liveManualCloseRef.current) {
                  setLiveError(err.message || 'تعذر تشغيل الرد الصوتي.');
                } else {
                  onToast(err.message || 'تعذر تشغيل الرد الصوتي.');
                }
              },
            });
          }
          const idlePromise = earlySpeechCtrl.waitUntilIdle().finally(() => {
            if (speechControllerRef.current === earlySpeechCtrl) {
              setLoadingSpeechMsgKey(null);
              setSpeakingMsgKey(null);
              if (opts.useLiveSpeechController) {
                setLiveOutputText('');
              }
            }
          });
          if (opts.awaitAutoSpeak) {
            await idlePromise;
          } else {
            void idlePromise;
          }
        } else if (opts.useLiveSpeechController) {
          if (opts.awaitAutoSpeak) {
            await speakLiveTurnReply(data.reply);
          } else {
            void speakLiveTurnReply(data.reply);
          }
        } else {
          const fallbackSpeakPromise = speakAssistantReply(msgSpeechKey, data.reply);
          if (opts.awaitAutoSpeak) {
            await fallbackSpeakPromise;
          } else {
            void fallbackSpeakPromise;
          }
        }
      }
      return data.reply;
    } catch (err) {
      if (earlySpeechCtrl) {
        earlySpeechCtrl.clearPlayback();
        if (speechControllerRef.current === earlySpeechCtrl) {
          setSpeakingMsgKey(null);
          setLoadingSpeechMsgKey(null);
        }
        earlySpeechCtrl = null;
      }
      if ((err as Error).name === 'AbortError' || gen !== requestGenRef.current) return null;
      if (text) {
        lastFailedQueryRef.current = { raw: text, opts: { fromVoice: opts.fromVoice } };
      }
      setError(err instanceof Error ? err.message : 'حصل خطأ غير متوقع.');
      return null;
    } finally {
      cancelUiFlush();
      if (gen === requestGenRef.current) {
        sendingLockRef.current = false;
        setStreamingReply('');
        setStreamPhase(null);
        setLoading(false);
      }
    }
  };
  sendRef.current = send;

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(112, Math.max(44, el.scrollHeight))}px`;
  }, [input, open]);

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي'));
      reader.readAsDataURL(blob);
    });

  const handleRecordedAudio = async (blob: Blob, mimeType: string) => {
    if (blob.size < 400) {
      setError('التسجيل الصوتي قصير جداً، اضغط على المايك واتكلم بوضوح.');
      return;
    }
    setTranscribing(true);
    setError('');
    try {
      const audioBase64 = await blobToBase64(blob);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const idToken = await getFastIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/assistant/transcribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({ audioBase64, mimeType, language: prefs.language }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        transcript?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.transcript?.trim()) {
        throw new Error(data?.error || 'تعذر فهم الصوت، جرّب تاني أو اكتب رسالتك.');
      }
      await send(data.transcript.trim(), { fromVoice: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحويل الصوت لنص.');
    } finally {
      setTranscribing(false);
    }
  };

  const startVoiceRecording = async () => {
    if (loading || transcribing || recording) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('التسجيل الصوتي غير مدعوم في هذا المتصفح، يمكنك الكتابة بالعربي أو English.');
      return;
    }
    stopActiveSpeech();
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      mediaStreamRef.current = stream;

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recordCancelledRef.current = false;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const cancelled = recordCancelledRef.current;
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        cleanupRecorderResources();
        if (!cancelled && chunks.length > 0) {
          const blob = new Blob(chunks, { type: mime });
          void handleRecordedAudio(blob, mime);
        }
      };

      recorder.start(100);
      setRecording(true);
      setRecordingSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((sec) => {
          const next = sec + 1;
          if (next >= 60 && mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecorderResources();
      setError('يرجى السماح بالوصول إلى الميكروفون للتحدث مع Mido AI.');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    recordCancelledRef.current = cancel;
    if (!cancel) {
      stopActiveSpeech();
      const warm =
        prewarmedSpeechRef.current ??
        speechControllerRef.current ??
        new StreamingSpeechController();
      warm.clearPlayback();
      warm.warmup();
      prewarmedSpeechRef.current = warm;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupRecorderResources();
      }
    } else {
      cleanupRecorderResources();
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await compressImageFileToAttachment(file);
      setAttachedImage({ ...processed, name: file.name });
      setActiveTab('chat');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحميل الصورة');
    }
  };

  const handleSummarizeForSelectedWhatsApp = () => {
    if (loading) return;
    if (!selectedTargetKey) {
      setInput('لخّص الكلام ده لرسالة واتساب مختصرة ومرتبة:\n');
      inputRef.current?.focus();
      return;
    }
    const [kind, id] = selectedTargetKey.split(':');
    if (kind === 'c') {
      const cust = customers.find((c) => c.id === id);
      if (cust) {
        void send(
          `لخّصلي حالة طلب العميل "${cust.name}" ([id:${cust.id}]) واكتبلي رسالة واتساب قصيرة ومرتبة تشمل الحالة وموعد التسليم والمتبقي لإرسالها مباشرة للعميل.`,
        );
      }
    } else if (kind === 'r') {
      const rep = repairs.find((r) => r.id === id);
      if (rep) {
        void send(
          `لخّصلي حالة تصليح العميل "${rep.name}" ([id:${rep.id}]) واكتبلي رسالة واتساب قصيرة ومرتبة لإرسالها مباشرة للعميل.`,
        );
      }
    }
  };

  const resolveDraftTarget = (draft: AssistantWhatsappDraft) => {
    const cleanName = draft.customerName.trim().toLowerCase();
    if (draft.targetType === 'repair') {
      const rep =
        repairs.find((r) => draft.recordId && r.id === draft.recordId) ||
        (cleanName ? repairs.find((r) => r.name.trim().toLowerCase() === cleanName) : undefined);
      if (rep) {
        const trackingUrl = buildRepairTrackingUrl(
          window.location.origin,
          window.location.pathname,
          rep.tok,
          settings.publicBaseUrl,
        );
        return { phone: rep.phone, label: rep.name, trackingUrl, code: '', pin: '' };
      }
    }

    const cust =
      customers.find((c) => draft.recordId && c.id === draft.recordId) ||
      (cleanName ? customers.find((c) => c.name.trim().toLowerCase() === cleanName) : undefined);
    if (cust) {
      const trackingUrl = resolveCustomerTrackingUrl({
        origin: window.location.origin,
        pathname: window.location.pathname,
        customer: cust,
        publicBaseUrl: settings.publicBaseUrl,
        trackingPortalUrl: settings.trackingPortalUrl,
      });
      const code = deriveTrackingCode(cust);
      const pin = sanitizeTrackingPin(cust.trackingPin);
      return { phone: cust.phone, label: cust.name, trackingUrl, code, pin };
    }

    const repFallback =
      repairs.find((r) => draft.recordId && r.id === draft.recordId) ||
      (cleanName ? repairs.find((r) => r.name.trim().toLowerCase() === cleanName) : undefined);
    if (repFallback) {
      const trackingUrl = buildRepairTrackingUrl(
        window.location.origin,
        window.location.pathname,
        repFallback.tok,
        settings.publicBaseUrl,
      );
      return { phone: repFallback.phone, label: repFallback.name, trackingUrl, code: '', pin: '' };
    }

    return { phone: '', label: draft.customerName || '', trackingUrl: '', code: '', pin: '' };
  };

  const appendTrackingToDraft = (
    draftKey: string,
    currentText: string,
    target: ReturnType<typeof resolveDraftTarget>,
  ) => {
    if (!target.trackingUrl) return;
    if (currentText.includes(target.trackingUrl)) {
      onToast('رابط المتابعة مضاف بالفعل في الرسالة');
      return;
    }
    const extraLines = [`رابط المتابعة:\n${target.trackingUrl}`];
    updateActiveThread((prev) => ({
      ...prev,
      draftEdits: {
        ...prev.draftEdits,
        [draftKey]: `${currentText.trim()}\n\n${extraLines.join('\n')}`,
      },
    }));
    onToast('تمت إضافة رابط المتابعة للرسالة');
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
    } catch {
      // الحافظة غير متاحة
    }
  };

  const handleNewThread = () => {
    abortRef.current?.abort();
    setWorkspace((prev) => createThreadInWorkspace(prev));
    setActiveTab('chat');
    setError('');
    setLoading(false);
  };

  const handleClearCurrentThread = () => {
    abortRef.current?.abort();
    updateActiveThread((prev) => ({
      ...prev,
      title: 'محادثة جديدة',
      messages: [],
      draftEdits: {},
      executedActions: {},
      executedResults: {},
      olderMemory: '',
    }));
    setPendingConfirmations([]);
    setError('');
    setLoading(false);
  };

  const contextSnapshotText = useMemo(
    () =>
      panelRendered && activeTab === 'fashion_bi'
        ? buildAssistantContext(shopName, customers, repairs, {
            priceItems,
            variants,
            movements,
            lowStockAlerts,
            orderFeedbacks,
            lensInventory,
          })
        : '',
    [panelRendered, activeTab, shopName, customers, repairs, priceItems, variants, movements, lowStockAlerts, orderFeedbacks, lensInventory],
  );

  const isLiveActive = liveState !== 'idle';

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={requestOpen}
        aria-label="فتح Mido AI"
        aria-hidden={panelRendered}
        tabIndex={panelRendered ? -1 : 0}
        className={`lg-gold-glass fixed z-40 left-3.5 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] md:left-6 md:bottom-6 min-h-[48px] px-4 py-2.5 rounded-full border border-white/70 bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white inline-flex items-center gap-2 shadow-xl active:scale-95 transition-[transform,opacity] cursor-pointer print:hidden ${
          open
            ? 'opacity-0 pointer-events-none duration-200'
            : closing
              ? 'opacity-100 pointer-events-none duration-300 delay-[380ms]'
              : 'opacity-100 duration-300'
        }`}
      >
        {isLiveActive ? (
          <Radio className="w-5 h-5 shrink-0 animate-pulse text-emerald-200" />
        ) : (
          <Sparkles className="w-5 h-5 shrink-0" />
        )}
        <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap">
          {isLiveActive ? 'Mido AI · Live' : 'Mido AI'}
        </span>
      </button>

      {panelRendered && (
        <div
          className="fixed inset-0 z-[60] print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mido AI Assistant"
        >
          <div
            className={`lg-genie-backdrop lg-assistant-backdrop ${closing ? 'is-closing' : ''} absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]`}
            onClick={requestClose}
            aria-hidden="true"
          />
          <article
            ref={panelRef}
            className={`lg-customer-card lg-assistant-dialog lg-genie-dialog ${closing ? 'is-closing pointer-events-none' : ''} absolute inset-x-2 bottom-2 top-14 md:inset-x-auto md:left-6 md:bottom-6 md:top-auto md:w-[490px] md:h-[720px] md:max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-hidden shadow-2xl`}
          >
            {/* Header */}
            <header className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200/70 dark:border-slate-700/60">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="lg-gold-glass w-9 h-9 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shrink-0">
                  {isLiveActive ? <Radio className="w-5 h-5 animate-pulse" /> : <Sparkles className="w-5 h-5" />}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-extrabold leading-tight truncate">Mido AI</h2>
                    <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] shrink-0">
                      {prefs.preferredModel === 'gemini-4-hydrogen' ? 'G4' : 'Lite'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    عربي &amp; English · صوت مباشر + بحث + ذكاء الأعمال
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => (isLiveActive ? endLiveVoice() : startLiveVoice())}
                  aria-label={isLiveActive ? 'إنهاء الصوت المباشر' : 'بدء محادثة صوتية مباشرة'}
                  title={isLiveActive ? 'إنهاء الصوت المباشر' : 'محادثة صوتية مباشرة (Gemini Live)'}
                  className={`h-9 px-2.5 rounded-full border text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    isLiveActive
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-[#c9a24b]/60 bg-[#f9f3e3] dark:bg-[#262116] text-[#8f6c1e] dark:text-[#e8cf8b]'
                  }`}
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>{isLiveActive ? 'Live' : 'صوت مباشر'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setThreadsOpen((o) => !o)}
                  aria-label="سجل المحادثات"
                  title="المحادثات المحفوظة"
                  className={`w-9 h-9 rounded-full border grid place-items-center cursor-pointer transition-colors ${
                    threadsOpen
                      ? 'border-[#c9a24b] bg-[#f9f3e3] dark:bg-[#262116] text-[#8f6c1e] dark:text-[#e8cf8b]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <MessagesSquare className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !prefs.autoSpeakReplies;
                    setPrefs((p) => ({ ...p, autoSpeakReplies: next }));
                    if (!next) stopActiveSpeech();
                    onToast(
                      next
                        ? 'تم تفعيل الرد الصوتي التلقائي'
                        : 'تم كتم الرد الصوتي التلقائي',
                    );
                  }}
                  aria-label={prefs.autoSpeakReplies ? 'كتم الرد الصوتي' : 'تفعيل الرد الصوتي'}
                  title={prefs.autoSpeakReplies ? 'الرد الصوتي مفعّل' : 'الرد الصوتي مكتوم'}
                  className={`w-9 h-9 rounded-full border grid place-items-center cursor-pointer transition-colors ${
                    prefs.autoSpeakReplies
                      ? 'border-[#c9a24b]/60 bg-[#f9f3e3] dark:bg-[#262116] text-[#8f6c1e] dark:text-[#e8cf8b]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {prefs.autoSpeakReplies ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>

                {messages.length > 0 && activeTab === 'chat' && (
                  <button
                    type="button"
                    onClick={() => {
                      stopActiveSpeech();
                      handleClearCurrentThread();
                    }}
                    aria-label="مسح المحادثة الحالية"
                    className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={requestClose}
                  aria-label="إغلاق"
                  className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Primary Workspace Tabs */}
            <nav
              aria-label="أقسام المساعد"
              className="grid grid-cols-4 gap-1 px-3 py-1.5 border-b border-slate-200/70 dark:border-slate-700/60 bg-slate-50/90 dark:bg-slate-900/50 text-[11px] font-extrabold"
            >
              {(
                [
                  { id: 'chat', label: 'المساعد', icon: Sparkles },
                  { id: 'search', label: 'بحث الويب', icon: Globe },
                  { id: 'gallery', label: 'الصور', icon: ImageIcon },
                  { id: 'fashion_bi', label: 'الأداء والموضة', icon: BarChart3 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[34px] px-2 rounded-xl inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      active
                        ? 'bg-white dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] shadow-xs border border-[#c9a24b]/40'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Thread Switcher Drawer */}
            <ThreadDrawer
              open={threadsOpen}
              threads={workspace.threads}
              activeThreadId={activeThread.id}
              onSelectThread={(id) => {
                setWorkspace((prev) => ({ ...prev, activeThreadId: id }));
                setActiveTab('chat');
              }}
              onNewThread={handleNewThread}
              onDeleteThread={(id) => {
                setWorkspace((prev) => deleteThreadInWorkspace(prev, id));
              }}
              onClose={() => setThreadsOpen(false)}
            />

            {/* Live Voice Session HUD */}
            <LiveVoiceHud
              state={liveState}
              mode={liveMode}
              muted={liveMuted}
              micLevel={liveMicLevel}
              speechDetected={liveSpeechDetected}
              speakerBlocked={liveSpeakerBlocked}
              liveInputText={liveInputText}
              liveOutputText={liveOutputText}
              recentTurns={liveRecentTurns}
              errorMessage={liveError}
              onToggleMute={toggleLiveMute}
              onInterrupt={interruptLiveVoice}
              onCommitTurn={commitHandsFreeTurn}
              onUnlockSpeaker={() => void unlockLiveSpeaker()}
              onReconnect={() => void connectLiveSession(true)}
              onEndCall={endLiveVoice}
            />

            {/* Pending Mutation Confirmation Cards (always visible when queued) */}
            {pendingConfirmations.length > 0 && (
              <div className="max-h-56 overflow-y-auto pb-1">
                {pendingConfirmations.slice(0, 2).map((item) => (
                  <ActionConfirmationCard
                    key={item.id}
                    item={item}
                    onConfirm={runConfirmedMutation}
                    onCancel={(id) =>
                      setPendingConfirmations((prev) => prev.filter((p) => p.id !== id))
                    }
                  />
                ))}
              </div>
            )}

            {activeTab === 'search' && (
              <WebSearchGalleryView
                mode="search"
                searchResults={searchResults}
                searchAnswer={searchAnswer}
                galleryImages={galleryImages}
                onSearchResultsUpdate={(res, ans) => {
                  setSearchResults(res);
                  setSearchAnswer(ans);
                }}
                onGalleryImagesUpdate={setGalleryImages}
              />
            )}

            {activeTab === 'gallery' && (
              <WebSearchGalleryView
                mode="gallery"
                searchResults={searchResults}
                searchAnswer={searchAnswer}
                galleryImages={galleryImages}
                onSearchResultsUpdate={(res, ans) => {
                  setSearchResults(res);
                  setSearchAnswer(ans);
                }}
                onGalleryImagesUpdate={setGalleryImages}
              />
            )}

            {activeTab === 'fashion_bi' && (
              <FashionBiView
                customers={customers}
                repairs={repairs}
                variants={variants}
                movements={movements}
                lensInventory={lensInventory}
                contextSnapshot={contextSnapshotText}
                initialReport={fashionReport}
                onReportUpdate={setFashionReport}
              />
            )}

            {activeTab === 'chat' && (
              <>
                {/* شريط سريع لتلخيص حالة عميل/تصليح وإرساله واتساب */}
                <div className="px-3.5 py-2 border-b border-slate-200/70 dark:border-slate-700/60 bg-slate-100/85 dark:bg-slate-900/60 flex items-center gap-2">
                  <select
                    value={selectedTargetKey}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateActiveThread((prev) => ({ ...prev, selectedTargetKey: val }));
                    }}
                    aria-label="اختيار عميل لتلخيص رسالته عبر واتساب"
                    className="flex-1 min-w-0 min-h-[38px] px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="">تلخيص كلام عام لواتساب (الصق النص تحت)...</option>
                    {targetOptions.activeCust.length > 0 && (
                      <optgroup label="الطلبات النشطة">
                        {targetOptions.activeCust.map((c) => (
                          <option key={c.id} value={`c:${c.id}`}>
                            {c.name} — {getOrderStageLabel(c.status)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {targetOptions.activeRep.length > 0 && (
                      <optgroup label="التصليحات النشطة">
                        {targetOptions.activeRep.map((r) => (
                          <option key={r.id} value={`r:${r.id}`}>
                            تصليح: {r.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {targetOptions.recentDone.length > 0 && (
                      <optgroup label="مُسلّم حديثاً">
                        {targetOptions.recentDone.map((c) => (
                          <option key={c.id} value={`c:${c.id}`}>
                            {c.name} (مُسلّم)
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleSummarizeForSelectedWhatsApp}
                    className="min-h-[38px] px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>لخّص لواتساب</span>
                  </button>
                </div>

                <div ref={scrollBodyRef} className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
                  {messages.length === 0 && (
                    <div className="space-y-3">
                      <div
                        className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed"
                        dir="auto"
                      >
                        <p>
                          أهلاً! أنا <strong>Mido AI</strong> — مساعدك الذكي داخل ميدو أوبتكس. تقدر تضغط <strong>صوت مباشر</strong> للكلام المستمر بالصوت، أو المايك لتسجيل سريع، أو تكتب بالعربي / English لإدارة العملاء والمخزون والعدسات وتحليل السوق:
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-300">
                          Try: «ابحث عن العميل أحمد» / «عدّل تليفون العميل» / «بحث عن عدسات -1.25» / «Analyze Ray-Ban trends &amp; store sales».
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => void send(s)}
                            dir="auto"
                            className="lg-tile px-3 py-2 rounded-full border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] cursor-pointer text-start"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {messages.map((m, i) => {
                    const msgToken = m.id || String(i);
                    return (
                      <div
                        key={msgToken}
                        className={`flex flex-col ${m.role === 'user' ? 'items-start' : 'items-end'} gap-2`}
                      >
                        <div
                          className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            m.role === 'user'
                              ? 'bg-gradient-to-br from-[#c9a24b] to-[#a8832f] text-white border border-white/25 shadow-sm [text-shadow:0_1px_2px_rgba(0,0,0,0.35)] font-medium'
                              : 'lg-tile border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042]/90 text-slate-900 dark:text-slate-100'
                          }`}
                          dir="auto"
                        >
                          {m.text}
                          {m.role === 'assistant' && (
                            <div className="mt-2 flex flex-wrap items-center gap-3">
                              <button
                                type="button"
                                onClick={() => void copy(m.text, `msg:${msgToken}`)}
                                aria-label="نسخ الرد"
                                className="flex items-center gap-1 text-[11px] font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
                              >
                                {copiedKey === `msg:${msgToken}` ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>{copiedKey === `msg:${msgToken}` ? 'تم النسخ' : 'نسخ الرد'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void speakAssistantReply(`msg:${msgToken}`, m.text)}
                                aria-label={
                                  speakingMsgKey === `msg:${msgToken}` ? 'إيقاف الصوت' : 'استماع للرد'
                                }
                                className="flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 cursor-pointer"
                              >
                                {loadingSpeechMsgKey === `msg:${msgToken}` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : speakingMsgKey === `msg:${msgToken}` ? (
                                  <Square className="w-3 h-3 fill-current" />
                                ) : (
                                  <Volume2 className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {loadingSpeechMsgKey === `msg:${msgToken}`
                                    ? 'جاري التحميل...'
                                    : speakingMsgKey === `msg:${msgToken}`
                                      ? 'إيقاف الصوت'
                                      : 'استماع'}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Inline Pexels Eyewear Images Strip if returned with reply */}
                        {m.role === 'assistant' && m.images && m.images.length > 0 && (
                          <div className="w-full max-w-[96%] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/85 dark:bg-[#101c28] p-2.5 space-y-2">
                            <div className="flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-100">
                              <span className="inline-flex items-center gap-1.5">
                                <ImageIcon className="w-4 h-4 text-[#c9a24b]" />
                                <span>صور موديلات مرخصة (Pexels)</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setGalleryImages(m.images!);
                                  setActiveTab('gallery');
                                }}
                                className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
                              >
                                فتح بالمعرض والمقارنة
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {m.images.slice(0, 3).map((img) => (
                                <a
                                  key={img.id}
                                  href={img.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 block"
                                >
                                  <img
                                    src={img.thumbnailUrl}
                                    alt={img.title}
                                    loading="lazy"
                                    className="w-full aspect-square object-cover"
                                  />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* المصادر والأدلة الموثقة من بحث الويب */}
                        {m.role === 'assistant' &&
                          ((m.sources && m.sources.length > 0) ||
                            (m.searchQueries && m.searchQueries.length > 0)) && (
                            <div
                              className="w-full max-w-[96%] rounded-2xl border border-sky-300/75 dark:border-sky-800/70 bg-sky-50/75 dark:bg-sky-950/30 p-3 space-y-2"
                              dir="auto"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-sky-900 dark:text-sky-200">
                                <span className="inline-flex items-center gap-1.5">
                                  <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                                  <span>المصادر والأدلة من البحث على الإنترنت</span>
                                </span>
                                {m.sources && m.sources.length > 0 && (
                                  <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-slate-900/70 border border-sky-200 dark:border-sky-800 text-[10px] font-bold tabular-nums">
                                    {m.sources.length} {m.sources.length === 1 ? 'مصدر' : 'مصادر'}
                                  </span>
                                )}
                              </div>

                              {m.searchQueries && m.searchQueries.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {m.searchQueries.map((q, qIdx) => (
                                    <span
                                      key={`q:${msgToken}:${qIdx}`}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 dark:bg-slate-900/70 border border-sky-200/80 dark:border-sky-800/70 text-[11px] text-sky-800 dark:text-sky-200"
                                    >
                                      <Search className="w-3 h-3 shrink-0 opacity-75" />
                                      <span>{q}</span>
                                    </span>
                                  ))}
                                </div>
                              )}

                              {m.sources && m.sources.length > 0 && (
                                <div className="space-y-1.5">
                                  {m.sources.map((src, sIdx) => (
                                    <a
                                      key={`src:${msgToken}:${sIdx}`}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-sky-200/80 dark:border-sky-800/70 bg-white/90 dark:bg-[#0d1722] hover:border-[#c9a24b] transition-colors group"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate group-hover:text-[#8f6c1e] dark:group-hover:text-[#e8cf8b]">
                                          {src.title || src.domain || src.url}
                                        </p>
                                        <p
                                          dir="ltr"
                                          className="text-[10px] text-slate-500 dark:text-slate-400 truncate text-left"
                                        >
                                          {src.domain || src.url}
                                        </p>
                                      </div>
                                      <ExternalLink className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                        {/* بطاقات ملخصات واتساب الجاهزة للإرسال المباشر */}
                        {m.role === 'assistant' && m.whatsappDrafts && m.whatsappDrafts.length > 0 && (
                          <div className="w-full max-w-[96%] space-y-2">
                            {m.whatsappDrafts.map((draft, dIdx) => {
                              const draftKey = `wa:${msgToken}:${dIdx}`;
                              const currentMessage = draftEdits[draftKey] ?? draft.message;
                              const target = resolveDraftTarget(draft);
                              const waPhone = target.phone
                                ? formatEgyptianWhatsAppPhone(target.phone)
                                : '';
                              const waUrl = waPhone
                                ? `https://wa.me/${waPhone}?text=${encodeURIComponent(currentMessage)}`
                                : `https://wa.me/?text=${encodeURIComponent(currentMessage)}`;

                              return (
                                <div
                                  key={draftKey}
                                  className="rounded-2xl border border-emerald-300/80 dark:border-emerald-700/70 bg-emerald-50/75 dark:bg-emerald-950/35 p-3 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                                      <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                      <span className="truncate">
                                        {draft.title}
                                        {target.label ? ` · ${target.label}` : ''}
                                      </span>
                                    </span>
                                    {target.phone && (
                                      <span
                                        dir="ltr"
                                        className="font-mono-num text-[11px] opacity-80 shrink-0"
                                      >
                                        {target.phone}
                                      </span>
                                    )}
                                  </div>

                                  <textarea
                                    value={currentMessage}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      updateActiveThread((prev) => ({
                                        ...prev,
                                        draftEdits: {
                                          ...prev.draftEdits,
                                          [draftKey]: val,
                                        },
                                      }));
                                    }}
                                    rows={3}
                                    dir="auto"
                                    aria-label={`نص رسالة واتساب لـ ${target.label || draft.title}`}
                                    className="w-full px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-white dark:bg-[#0d1722] text-xs leading-relaxed text-slate-900 dark:text-slate-100 resize-y"
                                  />

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <a
                                      href={waUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>{waPhone ? 'إرسال واتساب' : 'اختيار جهة وإرسال'}</span>
                                    </a>

                                    <button
                                      type="button"
                                      onClick={() => void copy(currentMessage, draftKey)}
                                      className="min-h-[38px] px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      {copiedKey === draftKey ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                      <span>{copiedKey === draftKey ? 'تم النسخ' : 'نسخ'}</span>
                                    </button>

                                    {target.trackingUrl && !currentMessage.includes(target.trackingUrl) && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          appendTrackingToDraft(draftKey, currentMessage, target)
                                        }
                                        className="min-h-[38px] px-3 py-1.5 rounded-full border border-[#c9a24b]/50 bg-[#f9f3e3] dark:bg-[#232018] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <LinkIconPlaceholder />
                                        <span>+ رابط المتابعة</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* أزرار ونتائج الأدوات المقترحة */}
                        {m.role === 'assistant' && m.suggestedActions && m.suggestedActions.length > 0 && (
                          <div className="w-full max-w-[96%] flex flex-col items-end gap-1.5">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {m.suggestedActions.map((act, aIdx) => {
                                const actionKey = `act:${msgToken}:${aIdx}`;
                                const done = Boolean(executedActions[actionKey]);
                                const execResult = executedResults[actionKey];
                                const needsConfirm = isConfirmationRequiredAction(act);
                                const directWaUrl =
                                  act.type === 'open_whatsapp' ? buildActionWhatsAppUrl(act) : '';

                                return (
                                  <div key={actionKey} className="inline-flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={done && act.type !== 'navigate' && act.type !== 'open_whatsapp'}
                                      onClick={() => void executeSuggestedAction(actionKey, act)}
                                      className={`min-h-[36px] px-3 py-1 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-90 ${
                                        done
                                          ? 'border-emerald-400/70 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-800 dark:text-emerald-200'
                                          : needsConfirm
                                            ? 'border-amber-400/80 bg-amber-50 dark:bg-[#262013] text-amber-900 dark:text-amber-200'
                                            : 'border-[#c9a24b]/60 bg-[#f9f3e3] dark:bg-[#262116] text-[#8f6c1e] dark:text-[#e8cf8b]'
                                      }`}
                                    >
                                      {done ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                      ) : (
                                        buildActionIcon(act.type)
                                      )}
                                      <span>
                                        {done
                                          ? READ_TOOL_OPERATIONS.has(act.type)
                                            ? `تم الفحص: ${act.label}`
                                            : `تم التنفيذ: ${execResult?.label || act.label}`
                                          : needsConfirm
                                            ? `مراجعة وتأكيد: ${act.label}`
                                            : act.label}
                                      </span>
                                    </button>

                                    {directWaUrl && (
                                      <a
                                        href={directWaUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="min-h-[34px] px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
                                      >
                                        <MessageCircle className="w-3.5 h-3.5" />
                                        <span>شات واتساب</span>
                                      </a>
                                    )}

                                    {done &&
                                      execResult?.id &&
                                      execResult.kind === 'customer' &&
                                      act.type === 'create_customer' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            requestClose();
                                            onOpenInvoice({ customerId: execResult.id });
                                          }}
                                          className="min-h-[34px] px-3 py-1 rounded-full border border-[#c9a24b]/60 bg-white dark:bg-[#101c28] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <FileText className="w-3.5 h-3.5" />
                                          <span>فتح الفاتورة</span>
                                        </button>
                                      )}

                                    {done &&
                                      execResult?.id &&
                                      execResult.kind === 'repair' &&
                                      act.type === 'create_repair' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            requestClose();
                                            onOpenInvoice({ repairId: execResult.id });
                                          }}
                                          className="min-h-[34px] px-3 py-1 rounded-full border border-[#c9a24b]/60 bg-white dark:bg-[#101c28] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <FileText className="w-3.5 h-3.5" />
                                          <span>فتح الوصل</span>
                                        </button>
                                      )}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Render structured read tool results if produced */}
                            {m.suggestedActions.map((act, aIdx) => {
                              const actionKey = `act:${msgToken}:${aIdx}`;
                              const execResult = executedResults[actionKey];
                              if (!READ_TOOL_OPERATIONS.has(act.type) || !execResult?.label) {
                                return null;
                              }
                              return (
                                <div
                                  key={`res:${actionKey}`}
                                  dir="auto"
                                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white/90 dark:bg-[#0d1722] p-2.5 text-xs whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-slate-100"
                                >
                                  {execResult.label}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {loading && (
                    <div className="flex flex-col items-end gap-2">
                      {streamingReply ? (
                        <div
                          className="max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words lg-tile border border-[#c9a24b]/45 bg-[#f3f9fd] dark:bg-[#1b3042]/90 text-slate-900 dark:text-slate-100"
                          dir="auto"
                        >
                          {streamingReply}
                          <span className="inline-block w-1.5 h-3.5 ms-1 align-middle bg-[#c9a24b] animate-pulse rounded-xs" />
                        </div>
                      ) : (
                        <div
                          className="lg-phase-pill rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b]"
                          aria-label="جاري التنفيذ"
                        >
                          <span className="flex gap-1">
                            {[0, 1, 2].map((d) => (
                              <span
                                key={d}
                                className="w-1.5 h-1.5 rounded-full bg-[#c9a24b] animate-bounce"
                                style={{ animationDelay: `${d * 120}ms` }}
                              />
                            ))}
                          </span>
                          <span>
                            {streamPhase === 'searching'
                              ? 'جاري البحث على الإنترنت...'
                              : streamPhase === 'fallback'
                                ? 'جاري التحويل لنموذج بديل...'
                                : streamPhase === 'tool'
                                  ? 'جاري تنفيذ الأداة...'
                                  : 'جاري التفكير والتحليل...'}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={cancelActiveRequest}
                        aria-label="إيقاف الرد الحالي"
                        className="px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white/85 dark:bg-slate-800/85 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>إيقاف</span>
                      </button>
                    </div>
                  )}

                  {blockedSpeech && (
                    <div
                      className="rounded-xl border border-[#c9a24b]/60 bg-[#f9f3e3]/90 dark:bg-[#262013]/90 px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b]"
                      dir="auto"
                    >
                      <span>المتصفح منع التشغيل التلقائي — اضغط للاستماع للرد</span>
                      <button
                        type="button"
                        onClick={() => {
                          const pending = blockedSpeech;
                          setBlockedSpeech(null);
                          if (pending) void speakAssistantReply(pending.msgKey, pending.text);
                        }}
                        className="shrink-0 px-2.5 py-1 rounded-full bg-[#c9a24b] hover:bg-[#b58f38] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>تشغيل الصوت</span>
                      </button>
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/30 px-3 py-2 flex items-center justify-between gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
                      dir="auto"
                    >
                      <span>{error}</span>
                      {lastFailedQueryRef.current && (
                        <button
                          type="button"
                          onClick={() => {
                            const last = lastFailedQueryRef.current;
                            if (!last) return;
                            void send(last.raw, { ...last.opts, isRetry: true });
                          }}
                          className="shrink-0 px-2.5 py-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          إعادة المحاولة
                        </button>
                      )}
                    </div>
                  )}
                  <div ref={endRef} />
                </div>

                {/* Attached image preview chip above composer */}
                {attachedImage && (
                  <div className="px-3.5 pt-2 flex items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-700/60 bg-slate-50/80 dark:bg-slate-900/40">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={attachedImage.previewUrl}
                        alt={attachedImage.name}
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                      />
                      <span className="text-xs font-semibold truncate text-slate-700 dark:text-slate-200">
                        {attachedImage.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedImage(null)}
                      aria-label="إزالة الصورة المرفقة"
                      className="w-7 h-7 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center text-slate-500 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(input);
                  }}
                  className="flex items-end gap-1.5 px-3 py-2.5 border-t border-slate-200/70 dark:border-slate-700/60"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleImagePick(e)}
                    className="hidden"
                  />

                  {recording ? (
                    <div className="flex-1 min-h-[44px] px-3.5 py-2 rounded-2xl border border-rose-300 dark:border-rose-700 bg-rose-50/90 dark:bg-rose-950/40 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse shrink-0" />
                        <span className="text-xs font-bold text-rose-800 dark:text-rose-200 truncate">
                          جاري التسجيل... اتكلم بالعربي أو English
                        </span>
                        <span className="font-mono-num text-xs font-extrabold text-rose-700 dark:text-rose-300 shrink-0">
                          0:{String(recordingSeconds).padStart(2, '0')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => stopVoiceRecording(true)}
                          aria-label="إلغاء التسجيل"
                          className="w-8 h-8 rounded-full border border-rose-200 dark:border-rose-800 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300 grid place-items-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => stopVoiceRecording(false)}
                          aria-label="إرسال التسجيل الصوتي"
                          className="h-8 px-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>إرسال</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={loading || transcribing}
                        onClick={() => fileInputRef.current?.click()}
                        aria-label="إرفاق صورة أو روشتة"
                        title="إرفاق صورة للتحليل"
                        className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] grid place-items-center shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        <ImagePlus className="w-4 h-4" />
                      </button>

                      <textarea
                        ref={inputRef}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (
                            e.key === 'Enter' &&
                            !e.shiftKey &&
                            window.matchMedia('(min-width: 768px)').matches
                          ) {
                            e.preventDefault();
                            void send(input);
                          }
                        }}
                        rows={1}
                        dir="auto"
                        maxLength={2000}
                        disabled={transcribing}
                        placeholder={
                          transcribing
                            ? 'جاري فهم صوتك...'
                            : 'اكتب أو اتكلم بالعربي أو EN...'
                        }
                        aria-label="رسالتك إلى Mido AI"
                        className="flex-1 min-h-[44px] max-h-28 resize-none overflow-y-auto px-3.5 py-2.5 leading-normal rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b] disabled:opacity-60"
                      />

                      <button
                        type="button"
                        disabled={transcribing}
                        onClick={() => void startVoiceRecording()}
                        aria-label="تسجيل رسالة صوتية"
                        title="تسجيل رسالة صوتية سريعة"
                        className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] hover:text-[#8f6c1e] dark:hover:text-[#e8cf8b] grid place-items-center shrink-0 disabled:opacity-50 cursor-pointer transition-colors"
                      >
                        {transcribing ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[#c9a24b]" />
                        ) : (
                          <Mic className="w-4 h-4" />
                        )}
                      </button>

                      {loading && !input.trim() && !attachedImage ? (
                        <button
                          type="button"
                          onClick={cancelActiveRequest}
                          aria-label="إيقاف"
                          title="إيقاف الرد الحالي"
                          className="w-10 h-10 rounded-full bg-rose-600 hover:bg-rose-700 text-white grid place-items-center shrink-0 cursor-pointer shadow-xs transition-colors"
                        >
                          <Square className="w-4 h-4 fill-current" />
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={transcribing || (!input.trim() && !attachedImage)}
                          aria-label="إرسال"
                          className="lg-gold-glass w-10 h-10 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shrink-0 disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="w-4 h-4 -scale-x-100" />
                        </button>
                      )}
                    </>
                  )}
                </form>
              </>
            )}
          </article>
        </div>
      )}
    </>
  );
};

const LinkIconPlaceholder: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-3.5 h-3.5"
    aria-hidden="true"
  >
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);
