import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  MessageCircle,
  Mic,
  Navigation,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Tag,
  Trash2,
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
  AssistantSuggestedAction,
  AssistantWebSource,
  AssistantWhatsappDraft,
} from '../../server/assistantService';
import type { InvVariant } from '../inventory/types';
import { auth } from '../lib/firebase';
import type {
  CustomerRecord,
  NavPage,
  OrderFeedbackRecord,
  PriceItem,
  RepairRecord,
  ShopSettings,
} from '../types/optics';
import { REPAIR_STAGES } from '../types/optics';
import { buildAssistantContext } from '../utils/assistantContext';
import { getOrderStageLabel } from '../utils/optics';
import {
  AssistantActionExecutionResult,
  AssistantThreadState,
  buildAssistantChatPayload,
  clearAssistantThreadState,
  compactAssistantThreadState,
  createAssistantMessageId,
  createEmptyAssistantThreadState,
  loadAssistantThreadState,
  MAX_API_RECENT_MESSAGES,
  PersistedChatMessage,
  saveAssistantThreadState,
} from '../utils/assistantStorage';
import {
  buildRepairStageWhatsAppDispatch,
  buildRepairTrackingUrl,
  buildStageWhatsAppDispatch,
  formatEgyptianWhatsAppPhone,
  resolveCustomerTrackingUrl,
} from '../utils/optics';
import { deriveTrackingCode, sanitizeTrackingPin } from '../utils/trackingSync';
import { animateGenieMenu } from './lensEffect';

export type { AssistantActionExecutionResult };

interface AssistantPanelProps {
  userId?: string | null;
  shopName: string;
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  priceItems: PriceItem[];
  variants: InvVariant[];
  lowStockAlerts: InvVariant[];
  orderFeedbacks: OrderFeedbackRecord[];
  settings: ShopSettings;
  onNavigate: (page: NavPage) => void;
  onAddCustomer: () => void;
  onAddRepair: () => void;
  onCreateCustomer: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onCreateRepair: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onAddPriceItem: (
    payload: AssistantActionPayload,
  ) => Promise<AssistantActionExecutionResult | null> | AssistantActionExecutionResult | null;
  onOpenOrder: (customerId: string) => void;
  onOpenInvoice: (target: { customerId?: string; repairId?: string }) => void;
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
  'ابحث على النت عن أحدث أسعار واتجاهات سوق النظارات في مصر وأديني أدلة',
  'حلل السوق وأداء المحل من بيانات النت والمبيعات واديني نصايح لكسب زباين أكتر',
  'مقارنة بالأدلة بين عدسات Blue Cut و Photochromic وأفضل ترشيح للزباين',
  'Analyze monthly sales and suggest ways to get more customers',
  'Open inventory and check low stock',
  'افتح صفحة طلبات وواتساب الزباين',
];

const PAGE_ARABIC_LABELS: Partial<Record<NavPage, string>> = {
  customers: 'العملاء والطلبات',
  orders: 'متابعة وواتساب الزباين',
  inventory: 'المخزون',
  'glasses-catalog': 'كتالوج النظارات',
  reviews: 'التقييمات',
  repairs: 'التصليحات',
  'repair-orders': 'واتساب التصليحات',
  archive: 'أرشيف الطلبات',
  prices: 'قائمة الأسعار',
  stats: 'الإحصائيات',
  settings: 'الإعدادات',
  'sync-status': 'حالة المزامنة',
};

function buildActionIcon(type: AssistantActionType) {
  switch (type) {
    case 'create_customer':
      return <UserPlus className="w-3.5 h-3.5 shrink-0" />;
    case 'create_repair':
    case 'advance_repair_stage':
    case 'deliver_repair':
    case 'open_add_repair':
      return <Wrench className="w-3.5 h-3.5 shrink-0" />;
    case 'add_price_item':
      return <Tag className="w-3.5 h-3.5 shrink-0" />;
    case 'open_add_customer':
      return <Plus className="w-3.5 h-3.5 shrink-0" />;
    case 'open_invoice':
      return <FileText className="w-3.5 h-3.5 shrink-0" />;
    case 'open_whatsapp':
      return <MessageCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'advance_stage':
    case 'deliver_customer':
      return <Zap className="w-3.5 h-3.5 shrink-0" />;
    case 'navigate':
    case 'open_order':
    default:
      return <Navigation className="w-3.5 h-3.5 shrink-0" />;
  }
}

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  userId,
  shopName,
  customers,
  repairs,
  priceItems,
  variants,
  lowStockAlerts,
  orderFeedbacks,
  settings,
  onNavigate,
  onAddCustomer,
  onAddRepair,
  onCreateCustomer,
  onCreateRepair,
  onAddPriceItem,
  onOpenOrder,
  onOpenInvoice,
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
  const [thread, setThread] = useState<AssistantThreadState>(() =>
    loadAssistantThreadState(effectiveUserId),
  );
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [autoSpeakVoiceReplies, setAutoSpeakVoiceReplies] = useState(true);
  const [speakingMsgKey, setSpeakingMsgKey] = useState<string | null>(null);
  const [loadingSpeechMsgKey, setLoadingSpeechMsgKey] = useState<string | null>(null);

  const {
    messages,
    draftEdits,
    executedActions,
    executedResults,
    selectedTargetKey,
    olderMemory,
  } = thread;

  const endRef = useRef<HTMLDivElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const genieAnimRef = useRef<Animation | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const syncedUserIdRef = useRef<string | null>(effectiveUserId);
  const wasOpenRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordCancelledRef = useRef(false);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const autoSpeakRef = useRef(autoSpeakVoiceReplies);
  autoSpeakRef.current = autoSpeakVoiceReplies;

  const panelRendered = open || closing;

  useEffect(() => {
    if (syncedUserIdRef.current !== effectiveUserId) {
      syncedUserIdRef.current = effectiveUserId;
      setThread(loadAssistantThreadState(effectiveUserId));
      return;
    }
    saveAssistantThreadState(thread, effectiveUserId);
  }, [thread, effectiveUserId]);

  const targetOptions = useMemo(() => {
    const activeCust = customers.filter((c) => !c.delivered).slice(0, 40);
    const recentDone = customers.filter((c) => c.delivered).slice(0, 10);
    const activeRep = repairs.filter((r) => !r.delivered).slice(0, 25);
    return { activeCust, recentDone, activeRep };
  }, [customers, repairs]);

  useEffect(() => {
    if (!open) {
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
  }, [messages, loading, open]);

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

  const stopActiveSpeech = () => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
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
      stopActiveSpeech();
    };
  }, []);

  const markActionExecuted = (
    actionKey: string,
    result?: AssistantActionExecutionResult,
  ) => {
    setThread((prev) => ({
      ...prev,
      executedActions: { ...prev.executedActions, [actionKey]: true },
      ...(result
        ? {
            executedResults: { ...prev.executedResults, [actionKey]: result },
          }
        : {}),
    }));
  };

  const executeSuggestedAction = async (
    actionKey: string,
    action: AssistantSuggestedAction,
    options: { isAuto?: boolean } = {},
  ) => {
    switch (action.type) {
      case 'create_customer': {
        if (!action.payload?.name) {
          onToast('بيانات العميل غير مكتملة');
          return;
        }
        const created = await onCreateCustomer(action.payload);
        if (created) {
          markActionExecuted(actionKey, created);
        }
        break;
      }
      case 'create_repair': {
        if (!action.payload?.name) {
          onToast('بيانات التصليح غير مكتملة');
          return;
        }
        const created = await onCreateRepair(action.payload);
        if (created) {
          markActionExecuted(actionKey, created);
        }
        break;
      }
      case 'add_price_item': {
        if (!action.payload?.name) {
          onToast('بيانات الصنف غير مكتملة');
          return;
        }
        const created = await onAddPriceItem(action.payload);
        if (created) {
          markActionExecuted(actionKey, created);
        }
        break;
      }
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
      case 'advance_stage':
        if (customers.some((c) => c.id === action.recordId)) {
          onAdvanceStage(action.recordId, action.nextStage);
          markActionExecuted(actionKey);
          const stageLabel = getOrderStageLabel(action.nextStage);
          if (stageLabel) onToast(`تم تحديث المرحلة إلى: ${stageLabel}`);
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على العميل لتحديث مرحلته');
        }
        break;
      case 'deliver_customer':
        if (customers.some((c) => c.id === action.recordId)) {
          const ok = await onDeliverCustomer(action.recordId);
          if (ok) {
            markActionExecuted(actionKey);
          }
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على العميل لإتمام التسليم');
        }
        break;
      case 'advance_repair_stage':
        if (repairs.some((r) => r.id === action.recordId)) {
          onAdvanceRepairStage(action.recordId, action.nextStage);
          markActionExecuted(actionKey);
          const stageLabel = REPAIR_STAGES[action.nextStage] ?? '';
          if (stageLabel) onToast(`تم تحديث مرحلة التصليح إلى: ${stageLabel}`);
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على التصليح');
        }
        break;
      case 'deliver_repair':
        if (repairs.some((r) => r.id === action.recordId)) {
          onDeliverRepair(action.recordId);
          markActionExecuted(actionKey);
        } else if (!options.isAuto) {
          onToast('لم يتم العثور على التصليح');
        }
        break;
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
      case 'navigate':
        if (action.targetPage && PAGE_ARABIC_LABELS[action.targetPage as NavPage]) {
          const target = action.targetPage as NavPage;
          requestClose();
          onNavigate(target);
          markActionExecuted(actionKey);
          onToast(`تم فتح صفحة: ${PAGE_ARABIC_LABELS[target]}`);
        } else if (!options.isAuto) {
          onToast('الصفحة المطلوبة غير متوفرة');
        }
        break;
    }
  };

  const resolveWhatsAppTarget = (
    action: AssistantSuggestedAction,
  ): { customer?: CustomerRecord; repair?: RepairRecord } => {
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
  };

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

  const speakAssistantReply = async (msgKey: string, text: string) => {
    if (!text.trim()) return;
    if (speakingMsgKey === msgKey || loadingSpeechMsgKey === msgKey) {
      stopActiveSpeech();
      return;
    }
    stopActiveSpeech();
    setLoadingSpeechMsgKey(msgKey);
    const controller = new AbortController();
    ttsAbortRef.current = controller;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/assistant/tts', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({ text }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        audioBase64?: string;
        mimeType?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.audioBase64) {
        throw new Error(data?.error || 'تعذر تشغيل الصوت حالياً.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      activeAudioRef.current = audio;
      setLoadingSpeechMsgKey(null);
      setSpeakingMsgKey(msgKey);
      audio.onended = () => {
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
          setSpeakingMsgKey(null);
        }
      };
      audio.onerror = () => {
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
          setSpeakingMsgKey(null);
        }
      };
      await audio.play();
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setLoadingSpeechMsgKey(null);
      setSpeakingMsgKey(null);
      onToast(err instanceof Error ? err.message : 'تعذر تشغيل الرد الصوتي.');
    }
  };

  const send = async (raw: string, opts: { fromVoice?: boolean } = {}) => {
    const text = raw.trim();
    if (!text || loading) return;
    stopActiveSpeech();
    const userMessage: PersistedChatMessage = {
      id: createAssistantMessageId(),
      role: 'user',
      text,
      createdAt: Date.now(),
    };
    const nextMessages = [...messages, userMessage];
    const apiPayload = buildAssistantChatPayload(
      nextMessages,
      olderMemory,
      MAX_API_RECENT_MESSAGES,
    );
    setThread((prev) =>
      compactAssistantThreadState({
        ...prev,
        messages: [...prev.messages, userMessage],
      }),
    );
    setInput('');
    setError('');
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const context = buildAssistantContext(shopName, customers, repairs, {
        priceItems,
        variants,
        lowStockAlerts,
        orderFeedbacks,
      });

      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          messages: apiPayload.messages,
          ...(apiPayload.memory ? { memory: apiPayload.memory } : {}),
          context,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reply?: string;
        whatsappDrafts?: AssistantWhatsappDraft[];
        suggestedActions?: AssistantSuggestedAction[];
        sources?: AssistantWebSource[];
        searchQueries?: string[];
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.reply) {
        throw new Error(data?.error || 'تعذر الوصول للمساعد حالياً.');
      }

      const actions = Array.isArray(data.suggestedActions) ? data.suggestedActions : [];
      const assistantMsgId = createAssistantMessageId();
      const assistantMessage: PersistedChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        text: data.reply as string,
        whatsappDrafts: Array.isArray(data.whatsappDrafts) ? data.whatsappDrafts : [],
        suggestedActions: actions,
        ...(Array.isArray(data.sources) && data.sources.length > 0 ? { sources: data.sources } : {}),
        ...(Array.isArray(data.searchQueries) && data.searchQueries.length > 0
          ? { searchQueries: data.searchQueries }
          : {}),
        createdAt: Date.now(),
      };
      setThread((prev) =>
        compactAssistantThreadState({
          ...prev,
          messages: [...prev.messages, assistantMessage],
        }),
      );

      // Execute direct user-requested actions automatically
      const autoActions = actions
        .map((act, aIdx) => ({ act, key: `act:${assistantMsgId}:${aIdx}` }))
        .filter(({ act }) => act.autoExecute);

      for (const { act, key } of autoActions) {
        await executeSuggestedAction(key, act, { isAuto: true });
      }

      if (opts.fromVoice && autoSpeakRef.current) {
        void speakAssistantReply(`msg:${assistantMsgId}`, data.reply);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'حصل خطأ غير متوقع.');
    } finally {
      setLoading(false);
    }
  };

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
      const idToken = await auth.currentUser?.getIdToken();
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const res = await fetch('/api/assistant/transcribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({ audioBase64, mimeType }),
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

      recorder.start(250);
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
      setError('يرجى السماح بالوصول إلى الميكروفون للتحدث مع Ai.');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    recordCancelledRef.current = cancel;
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
    setThread((prev) => ({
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

  const clear = () => {
    abortRef.current?.abort();
    clearAssistantThreadState(effectiveUserId);
    setThread(createEmptyAssistantThreadState());
    setError('');
    setLoading(false);
  };

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={requestOpen}
        aria-label="فتح Ai"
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
        <Sparkles className="w-5 h-5 shrink-0" />
        <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap">Ai</span>
      </button>

      {panelRendered && (
        <div
          className="fixed inset-0 z-[60] print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Ai"
        >
          <div
            className={`lg-genie-backdrop lg-assistant-backdrop ${closing ? 'is-closing' : ''} absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]`}
            onClick={requestClose}
            aria-hidden="true"
          />
          <article
            ref={panelRef}
            className={`lg-customer-card lg-assistant-dialog lg-genie-dialog ${closing ? 'is-closing pointer-events-none' : ''} absolute inset-x-2 bottom-2 top-14 md:inset-x-auto md:left-6 md:bottom-6 md:top-auto md:w-[440px] md:h-[670px] md:max-h-[86vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-hidden shadow-2xl`}
          >
            <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/70 dark:border-slate-700/60">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="lg-gold-glass w-9 h-9 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold leading-tight truncate">Ai</h2>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    عربي &amp; English · صوت وكتابة + بحث وتنفيذ الأوامر
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoSpeakVoiceReplies;
                    setAutoSpeakVoiceReplies(next);
                    if (!next) stopActiveSpeech();
                    onToast(
                      next
                        ? 'تم تفعيل الرد الصوتي التلقائي عند الكلام بالمايك'
                        : 'تم كتم الرد الصوتي التلقائي',
                    );
                  }}
                  aria-label={autoSpeakVoiceReplies ? 'كتم الرد الصوتي التلقائي' : 'تفعيل الرد الصوتي التلقائي'}
                  title={autoSpeakVoiceReplies ? 'الرد الصوتي التلقائي مفعّل' : 'الرد الصوتي التلقائي مكتوم'}
                  className={`w-9 h-9 rounded-full border grid place-items-center cursor-pointer transition-colors ${
                    autoSpeakVoiceReplies
                      ? 'border-[#c9a24b]/60 bg-[#f9f3e3] dark:bg-[#262116] text-[#8f6c1e] dark:text-[#e8cf8b]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {autoSpeakVoiceReplies ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      stopActiveSpeech();
                      clear();
                    }}
                    aria-label="مسح المحادثة"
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

            {/* شريط سريع لتلخيص حالة عميل/تصليح وإرساله واتساب */}
            <div className="px-3.5 py-2.5 border-b border-slate-200/70 dark:border-slate-700/60 bg-slate-100/85 dark:bg-slate-900/60 flex items-center gap-2">
              <select
                value={selectedTargetKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setThread((prev) => ({ ...prev, selectedTargetKey: val }));
                }}
                aria-label="اختيار عميل لتلخيص رسالته عبر واتساب"
                className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] text-xs font-semibold text-slate-800 dark:text-slate-100"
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
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>لخّص لواتساب</span>
              </button>
            </div>

            <div ref={scrollBodyRef} className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
              {messages.length === 0 && (
                <div className="space-y-3">
                  <div className="space-y-1.5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed" dir="auto">
                    <p>
                      أهلاً! أنا Ai — تقدر تتكلم معايا بالصوت (من زر المايك) أو تكتب بالعربي أو الإنجليزي، وأنا هفهمك وأبحث لك على الإنترنت بالأدلة وأحلّل السوق وأنفّذ أوامر المحل فوراً:
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-300">
                      Try Arabic or English: «افتح صفحة المخزون» / «Open inventory» / «Compare Blue Cut vs Photochromic lenses» / «ابعت واتساب لأحمد».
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
                                setThread((prev) => ({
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
                                  <Link2 className="w-3.5 h-3.5" />
                                  <span>+ رابط المتابعة</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* أزرار ونتائج تنفيذ خطوات العمل مباشرة */}
                  {m.role === 'assistant' && m.suggestedActions && m.suggestedActions.length > 0 && (
                    <div className="w-full max-w-[96%] flex flex-wrap justify-end gap-1.5">
                      {m.suggestedActions.map((act, aIdx) => {
                        const actionKey = `act:${msgToken}:${aIdx}`;
                        const done = Boolean(executedActions[actionKey]);
                        const execResult = executedResults[actionKey];
                        const directWaUrl =
                          act.type === 'open_whatsapp' ? buildActionWhatsAppUrl(act) : '';
                        return (
                          <div key={actionKey} className="inline-flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={done && act.type !== 'navigate' && act.type !== 'open_whatsapp'}
                              onClick={() => void executeSuggestedAction(actionKey, act)}
                              className={`min-h-[38px] px-3 py-1.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-90 ${
                                done
                                  ? 'border-emerald-400/70 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-800 dark:text-emerald-200'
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
                                  ? `تم التنفيذ: ${execResult?.label || act.label}`
                                  : act.label}
                              </span>
                            </button>

                            {directWaUrl && (
                              <a
                                href={directWaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[36px] px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>شات واتساب</span>
                              </a>
                            )}

                            {done && execResult?.id && execResult.kind === 'customer' && act.type === 'create_customer' && (
                              <button
                                type="button"
                                onClick={() => {
                                  requestClose();
                                  onOpenInvoice({ customerId: execResult.id });
                                }}
                                className="min-h-[36px] px-3 py-1 rounded-full border border-[#c9a24b]/60 bg-white dark:bg-[#101c28] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>فتح الفاتورة</span>
                              </button>
                            )}

                            {done && execResult?.id && execResult.kind === 'repair' && act.type === 'create_repair' && (
                              <button
                                type="button"
                                onClick={() => {
                                  requestClose();
                                  onOpenInvoice({ repairId: execResult.id });
                                }}
                                className="min-h-[36px] px-3 py-1 rounded-full border border-[#c9a24b]/60 bg-white dark:bg-[#101c28] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span>فتح الوصل</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                );
              })}

              {loading && (
                <div className="flex justify-end">
                  <div
                    className="lg-tile rounded-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b]"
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
                    <span>جاري التنفيذ...</span>
                  </div>
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/30 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
                  dir="auto"
                >
                  {error}
                </p>
              )}
              <div ref={endRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex items-end gap-2 px-3 py-3 border-t border-slate-200/70 dark:border-slate-700/60"
            >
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
                        : 'اسأل أو اتكلم بالعربي أو English...'
                    }
                    aria-label="رسالتك إلى Ai"
                    className="flex-1 min-h-[44px] max-h-32 resize-none px-4 py-2.5 leading-snug rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b] disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={loading || transcribing}
                    onClick={() => void startVoiceRecording()}
                    aria-label="التحدث بالمايك بالعربي أو الإنجليزي"
                    title="اتكلم بالمايك (عربي / English)"
                    className="w-11 h-11 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] hover:text-[#8f6c1e] dark:hover:text-[#e8cf8b] grid place-items-center shrink-0 disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    {transcribing ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[#c9a24b]" />
                    ) : (
                      <Mic className="w-5 h-5" />
                    )}
                  </button>
                  <button
                    type="submit"
                    disabled={loading || transcribing || !input.trim()}
                    aria-label="إرسال"
                    className="lg-gold-glass w-11 h-11 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white grid place-items-center shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-5 h-5 -scale-x-100" />
                  </button>
                </>
              )}
            </form>
          </article>
        </div>
      )}
    </>
  );
};
