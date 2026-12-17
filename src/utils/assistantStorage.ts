import type {
  AssistantSuggestedAction,
  AssistantWebSource,
  AssistantWhatsappDraft,
} from '../../server/assistantService';
import type { ProductImageCard } from '../../server/aiProviders';
import { DEFAULT_MIDO_AI_PREFERENCES, type MidoAiPreferences } from './midoAiTypes';

export interface AssistantActionExecutionResult {
  id?: string;
  label?: string;
  kind?: 'customer' | 'repair' | 'price' | 'inventory' | 'update';
}

export interface PersistedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  whatsappDrafts?: AssistantWhatsappDraft[];
  suggestedActions?: AssistantSuggestedAction[];
  sources?: AssistantWebSource[];
  searchQueries?: string[];
  images?: ProductImageCard[];
  createdAt?: number;
}

export interface AssistantThreadState {
  id?: string;
  title?: string;
  updatedAtMs?: number;
  messages: PersistedChatMessage[];
  draftEdits: Record<string, string>;
  executedActions: Record<string, boolean>;
  executedResults: Record<string, AssistantActionExecutionResult>;
  selectedTargetKey: string;
  olderMemory: string;
}

export interface AssistantThreadRecord extends AssistantThreadState {
  id: string;
  title: string;
  updatedAtMs: number;
}

export interface AssistantWorkspaceState {
  activeThreadId: string;
  threads: AssistantThreadRecord[];
}

export const ASSISTANT_STORAGE_PREFIX = 'mido_assistant_chat_v1';
export const ASSISTANT_WORKSPACE_PREFIX = 'mido_assistant_threads_v2';
export const ASSISTANT_PREFS_PREFIX = 'mido_assistant_prefs_v1';
export const MAX_STORED_ASSISTANT_MESSAGES = 60;
export const MAX_THREADS_PER_USER = 20;
export const MAX_API_RECENT_MESSAGES = 16;
export const MAX_OLDER_MEMORY_CHARS = 2400;
const MAX_STORED_TEXT_CHARS = 4000;

export function createAssistantMessageId(): string {
  return `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createAssistantThreadId(): string {
  return `thr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyAssistantThreadState(
  id = createAssistantThreadId(),
  title = 'محادثة جديدة',
): AssistantThreadRecord {
  return {
    id,
    title,
    updatedAtMs: Date.now(),
    messages: [],
    draftEdits: {},
    executedActions: {},
    executedResults: {},
    selectedTargetKey: '',
    olderMemory: '',
  };
}

export function getAssistantStorageKey(userId?: string | null): string {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  return `${ASSISTANT_STORAGE_PREFIX}:${clean || 'local'}`;
}

export function getAssistantWorkspaceKey(userId?: string | null): string {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  return `${ASSISTANT_WORKSPACE_PREFIX}:${clean || 'local'}`;
}

export function getAssistantPrefsKey(userId?: string | null): string {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  return `${ASSISTANT_PREFS_PREFIX}:${clean || 'local'}`;
}

export function sanitizeUtf16Text(value: string): string {
  const wellFormed =
    typeof (value as string & { toWellFormed?: () => string }).toWellFormed === 'function'
      ? (value as string & { toWellFormed: () => string }).toWellFormed()
      : value.replace(
          /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
          '\uFFFD',
        );
  // Remove invalid ASCII control chars except tab, newline, and carriage return
  return wellFormed.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function collapseConsecutiveDuplicateUserMessages(
  messages: ReadonlyArray<PersistedChatMessage>,
): PersistedChatMessage[] {
  const out: PersistedChatMessage[] = [];
  for (const msg of messages) {
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.role === 'user' &&
      msg.role === 'user' &&
      prev.text.trim() === msg.text.trim()
    ) {
      continue;
    }
    out.push(msg);
  }
  return out;
}

export function appendUserMessageIfNotDuplicate(
  messages: ReadonlyArray<PersistedChatMessage>,
  userMessage: PersistedChatMessage,
  options: { hasAttachment?: boolean; isRetry?: boolean } = {},
): PersistedChatMessage[] {
  const cleaned = collapseConsecutiveDuplicateUserMessages(messages);
  const cleanText = userMessage.text.trim();
  const last = cleaned[cleaned.length - 1];
  if (
    !options.hasAttachment &&
    last &&
    last.role === 'user' &&
    (options.isRetry || last.text.trim() === cleanText) &&
    last.text.trim() === cleanText
  ) {
    return cleaned;
  }
  return [...cleaned, userMessage];
}

function clipText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return sanitizeUtf16Text(value.trim().slice(0, maxLen));
}

function sanitizeDrafts(raw: unknown): AssistantWhatsappDraft[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: AssistantWhatsappDraft[] = [];
  for (const item of raw.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const message = clipText(d.message, 2000);
    if (!message) continue;
    const rawTarget = clipText(d.targetType, 20);
    const targetType: AssistantWhatsappDraft['targetType'] =
      rawTarget === 'customer' || rawTarget === 'repair' ? rawTarget : 'general';
    out.push({
      customerName: clipText(d.customerName, 120),
      targetType,
      recordId: clipText(d.recordId, 80),
      title: clipText(d.title, 100) || 'رسالة واتساب',
      message,
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeActions(raw: unknown): AssistantSuggestedAction[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: AssistantSuggestedAction[] = [];
  for (const item of raw.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    const type = clipText(a.type, 40) as AssistantSuggestedAction['type'];
    const label = clipText(a.label, 80);
    if (!type || !label) continue;
    out.push({
      type,
      autoExecute: Boolean(a.autoExecute),
      ...(a.requiresConfirmation ? { requiresConfirmation: true } : {}),
      label,
      recordId: clipText(a.recordId, 80),
      targetPage: clipText(a.targetPage, 40),
      nextStage:
        typeof a.nextStage === 'number' && Number.isFinite(a.nextStage)
          ? Math.max(0, Math.min(4, Math.trunc(a.nextStage)))
          : 0,
      ...(a.payload && typeof a.payload === 'object'
        ? { payload: a.payload as AssistantSuggestedAction['payload'] }
        : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeSources(raw: unknown): AssistantWebSource[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: AssistantWebSource[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const rawUrl = clipText(s.url, 1000);
    if (!rawUrl || seen.has(rawUrl)) continue;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const safeUrl = parsed.toString();
      if (seen.has(safeUrl)) continue;
      seen.add(safeUrl);
      const domain = clipText(s.domain, 120) || parsed.hostname.replace(/^www\./i, '');
      const title = clipText(s.title, 160) || domain;
      const snippet = clipText(s.snippet, 300);
      const publishedDate = clipText(s.publishedDate, 40);
      const thumb = clipText(s.thumbnailUrl, 600);
      out.push({
        title,
        url: safeUrl,
        domain,
        ...(snippet ? { snippet } : {}),
        ...(publishedDate ? { publishedDate } : {}),
        ...(thumb && /^https?:\/\//i.test(thumb) ? { thumbnailUrl: thumb } : {}),
      });
    } catch {
      // skip invalid urls
    }
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeSearchQueries(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const q of raw.slice(0, 6)) {
    const clean = clipText(q, 140);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeStringRecord(raw: unknown, maxValueLen = 2000): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && typeof v === 'string' && k) {
      out[k] = v.slice(0, maxValueLen);
    }
  }
  return out;
}

function sanitizeBoolRecord(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && k && v === true) {
      out[k] = true;
    }
  }
  return out;
}

function sanitizeExecutionResults(
  raw: unknown,
): Record<string, AssistantActionExecutionResult> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, AssistantActionExecutionResult> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!k || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    const item = v as Record<string, unknown>;
    const kind =
      item.kind === 'customer' ||
      item.kind === 'repair' ||
      item.kind === 'price' ||
      item.kind === 'inventory' ||
      item.kind === 'update'
        ? item.kind
        : undefined;
    out[k] = {
      ...(typeof item.id === 'string' && item.id ? { id: item.id.slice(0, 80) } : {}),
      ...(typeof item.label === 'string' && item.label
        ? { label: item.label.slice(0, 120) }
        : {}),
      ...(kind ? { kind } : {}),
    };
  }
  return out;
}

function summarizeLine(msg: { role: 'user' | 'assistant'; text: string }): string {
  const speaker = msg.role === 'user' ? 'المستخدم' : 'المساعد';
  const normalized = sanitizeUtf16Text(msg.text.replace(/\s+/g, ' ').trim().slice(0, 180));
  return normalized ? `- ${speaker}: ${normalized}` : '';
}

export function appendMessagesToMemory(
  existingMemory: string,
  droppedMessages: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>,
  maxChars = MAX_OLDER_MEMORY_CHARS,
): string {
  const newLines = droppedMessages.map(summarizeLine).filter(Boolean);
  const existingLines = existingMemory
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const combined = [...existingLines, ...newLines];
  if (combined.length === 0) return '';

  const kept: string[] = [];
  let length = 0;
  for (let i = combined.length - 1; i >= 0; i--) {
    const line = combined[i];
    const addition = kept.length === 0 ? line.length : line.length + 1;
    if (length + addition > maxChars) {
      if (kept.length === 0) {
        kept.unshift(sanitizeUtf16Text(line.slice(0, maxChars)));
      }
      break;
    }
    kept.unshift(line);
    length += addition;
  }
  return kept.join('\n');
}

function extractRecordOwnerToken(key: string): string | null {
  const match = /^(?:wa|act):([^:]+):/.exec(key);
  return match ? match[1] : null;
}

export function compactAssistantThreadState<T extends AssistantThreadState>(
  state: T,
  maxMessages = MAX_STORED_ASSISTANT_MESSAGES,
): T {
  const dedupedMessages = collapseConsecutiveDuplicateUserMessages(state.messages);
  const safeMax = Math.max(1, maxMessages);
  if (dedupedMessages.length <= safeMax) {
    return dedupedMessages.length === state.messages.length
      ? state
      : { ...state, messages: dedupedMessages };
  }

  const dropCount = dedupedMessages.length - safeMax;
  const dropped = dedupedMessages.slice(0, dropCount);
  const kept = dedupedMessages.slice(dropCount);
  const keptTokens = new Set<string>(kept.map((m) => m.id));
  for (let idx = 0; idx < kept.length; idx++) {
    keptTokens.add(String(idx + dropCount));
  }

  const filterMap = <V,>(record: Record<string, V>): Record<string, V> => {
    const next: Record<string, V> = {};
    for (const [k, v] of Object.entries(record)) {
      const owner = extractRecordOwnerToken(k);
      if (!owner || keptTokens.has(owner)) {
        next[k] = v;
      }
    }
    return next;
  };

  return {
    ...state,
    messages: kept,
    draftEdits: filterMap(state.draftEdits),
    executedActions: filterMap(state.executedActions),
    executedResults: filterMap(state.executedResults),
    selectedTargetKey: state.selectedTargetKey,
    olderMemory: appendMessagesToMemory(state.olderMemory, dropped),
  };
}

function parseThreadObject(raw: Record<string, unknown>, fallbackId?: string): AssistantThreadRecord {
  const rawMessages = Array.isArray(raw.messages) ? raw.messages : [];
  const rawParsedMessages: PersistedChatMessage[] = [];
  for (let i = 0; i < rawMessages.length; i++) {
    const item = rawMessages[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const m = item as Record<string, unknown>;
    const role = m.role === 'user' || m.role === 'assistant' ? m.role : null;
    const text = clipText(m.text, MAX_STORED_TEXT_CHARS);
    if (!role || !text) continue;
    const id = clipText(m.id, 80) || `legacy_${i}`;
    const drafts = sanitizeDrafts(m.whatsappDrafts);
    const actions = sanitizeActions(m.suggestedActions);
    const sources = sanitizeSources(m.sources);
    const searchQueries = sanitizeSearchQueries(m.searchQueries);
    rawParsedMessages.push({
      id,
      role,
      text,
      ...(drafts ? { whatsappDrafts: drafts } : {}),
      ...(actions ? { suggestedActions: actions } : {}),
      ...(sources ? { sources } : {}),
      ...(searchQueries ? { searchQueries } : {}),
      ...(typeof m.createdAt === 'number' && Number.isFinite(m.createdAt)
        ? { createdAt: m.createdAt }
        : {}),
    });
  }

  const messages = collapseConsecutiveDuplicateUserMessages(rawParsedMessages);
  const firstUser = messages.find((m) => m.role === 'user')?.text;
  const title =
    clipText(raw.title, 70) ||
    (firstUser ? sanitizeUtf16Text(firstUser.slice(0, 42)) : 'محادثة جديدة');

  return compactAssistantThreadState({
    id: clipText(raw.id, 80) || fallbackId || createAssistantThreadId(),
    title,
    updatedAtMs:
      typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs)
        ? raw.updatedAtMs
        : Date.now(),
    messages,
    draftEdits: sanitizeStringRecord(raw.draftEdits),
    executedActions: sanitizeBoolRecord(raw.executedActions),
    executedResults: sanitizeExecutionResults(raw.executedResults),
    selectedTargetKey: clipText(raw.selectedTargetKey, 120),
    olderMemory: clipText(raw.olderMemory, MAX_OLDER_MEMORY_CHARS),
  });
}

export function parsePersistedAssistantState(rawJson: string | null): AssistantThreadState {
  if (!rawJson) return createEmptyAssistantThreadState();
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createEmptyAssistantThreadState();
    }
    return parseThreadObject(parsed);
  } catch {
    return createEmptyAssistantThreadState();
  }
}

export function loadAssistantThreadState(userId?: string | null): AssistantThreadState {
  const ws = loadAssistantWorkspace(userId);
  return ws.threads.find((t) => t.id === ws.activeThreadId) || ws.threads[0] || createEmptyAssistantThreadState();
}

export function saveAssistantThreadState(
  state: AssistantThreadState,
  userId?: string | null,
): void {
  const ws = loadAssistantWorkspace(userId);
  const targetId = state.id || ws.activeThreadId;
  const firstUser = state.messages.find((m) => m.role === 'user')?.text;
  const computedTitle =
    state.title && state.title !== 'محادثة جديدة'
      ? state.title
      : firstUser
        ? firstUser.slice(0, 42)
        : 'محادثة جديدة';
  const nextRecord: AssistantThreadRecord = compactAssistantThreadState({
    ...state,
    id: targetId,
    title: computedTitle,
    updatedAtMs: Date.now(),
  });
  const exists = ws.threads.some((t) => t.id === targetId);
  const nextThreads = exists
    ? ws.threads.map((t) => (t.id === targetId ? nextRecord : t))
    : [nextRecord, ...ws.threads];
  saveAssistantWorkspace({ activeThreadId: targetId, threads: nextThreads }, userId);
}

export function loadAssistantWorkspace(userId?: string | null): AssistantWorkspaceState {
  if (typeof window === 'undefined' || !window.localStorage) {
    const initial = createEmptyAssistantThreadState();
    return { activeThreadId: initial.id, threads: [initial] };
  }
  try {
    const wsKey = getAssistantWorkspaceKey(userId);
    const rawWs = window.localStorage.getItem(wsKey);
    if (rawWs) {
      const parsed = JSON.parse(rawWs) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.threads) && parsed.threads.length > 0) {
        const threads = parsed.threads
          .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
          .slice(0, MAX_THREADS_PER_USER)
          .map((t, idx) => parseThreadObject(t, `thr_${idx}`));
        if (threads.length > 0) {
          const activeId =
            typeof parsed.activeThreadId === 'string' && threads.some((t) => t.id === parsed.activeThreadId)
              ? parsed.activeThreadId
              : threads[0].id;
          return { activeThreadId: activeId, threads };
        }
      }
    }

    // Migrate local workspace or legacy single-thread state after login
    const localWsRaw = userId
      ? window.localStorage.getItem(getAssistantWorkspaceKey(null))
      : null;
    if (localWsRaw) {
      const parsedLocal = JSON.parse(localWsRaw) as Record<string, unknown>;
      if (parsedLocal && typeof parsedLocal === 'object' && Array.isArray(parsedLocal.threads) && parsedLocal.threads.length > 0) {
        const threads = parsedLocal.threads
          .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
          .slice(0, MAX_THREADS_PER_USER)
          .map((t, idx) => parseThreadObject(t, `thr_${idx}`));
        if (threads.length > 0) {
          const activeId =
            typeof parsedLocal.activeThreadId === 'string' &&
            threads.some((t) => t.id === parsedLocal.activeThreadId)
              ? parsedLocal.activeThreadId
              : threads[0].id;
          const migratedWs = { activeThreadId: activeId, threads };
          saveAssistantWorkspace(migratedWs, userId);
          return migratedWs;
        }
      }
    }

    // Legacy single-thread migration
    const legacyRaw =
      window.localStorage.getItem(getAssistantStorageKey(userId)) ||
      window.localStorage.getItem(getAssistantStorageKey(null));
    if (legacyRaw) {
      const migrated = parsePersistedAssistantState(legacyRaw);
      const firstUser = migrated.messages.find((m) => m.role === 'user')?.text;
      const thread: AssistantThreadRecord = {
        ...migrated,
        id: createAssistantThreadId(),
        title: firstUser ? firstUser.slice(0, 42) : 'محادثة سابقة',
        updatedAtMs: Date.now(),
      };
      const ws = { activeThreadId: thread.id, threads: [thread] };
      saveAssistantWorkspace(ws, userId);
      return ws;
    }
  } catch {
    // ignore
  }
  const fresh = createEmptyAssistantThreadState();
  return { activeThreadId: fresh.id, threads: [fresh] };
}

export function saveAssistantWorkspace(
  workspace: AssistantWorkspaceState,
  userId?: string | null,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const trimmedThreads = workspace.threads
    .slice(0, MAX_THREADS_PER_USER)
    .map((t) => compactAssistantThreadState(t));
  const payload: AssistantWorkspaceState = {
    activeThreadId: trimmedThreads.some((t) => t.id === workspace.activeThreadId)
      ? workspace.activeThreadId
      : trimmedThreads[0]?.id || '',
    threads: trimmedThreads,
  };
  const key = getAssistantWorkspaceKey(userId);
  try {
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    try {
      const tighter: AssistantWorkspaceState = {
        ...payload,
        threads: payload.threads.slice(0, 8).map((t) => compactAssistantThreadState(t, 20)),
      };
      window.localStorage.setItem(key, JSON.stringify(tighter));
    } catch {
      // ignore storage quota errors gracefully
    }
  }
}

export function createThreadInWorkspace(
  workspace: AssistantWorkspaceState,
  title = 'محادثة جديدة',
): AssistantWorkspaceState {
  const newThread = createEmptyAssistantThreadState(createAssistantThreadId(), title);
  return {
    activeThreadId: newThread.id,
    threads: [newThread, ...workspace.threads].slice(0, MAX_THREADS_PER_USER),
  };
}

export function deleteThreadInWorkspace(
  workspace: AssistantWorkspaceState,
  threadId: string,
): AssistantWorkspaceState {
  const remaining = workspace.threads.filter((t) => t.id !== threadId);
  if (remaining.length === 0) {
    const fresh = createEmptyAssistantThreadState();
    return { activeThreadId: fresh.id, threads: [fresh] };
  }
  const activeThreadId =
    workspace.activeThreadId === threadId ? remaining[0].id : workspace.activeThreadId;
  return { activeThreadId, threads: remaining };
}

export function clearAssistantThreadState(userId?: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getAssistantStorageKey(userId));
    window.localStorage.removeItem(getAssistantStorageKey(null));
    window.localStorage.removeItem(getAssistantWorkspaceKey(userId));
    window.localStorage.removeItem(getAssistantWorkspaceKey(null));
  } catch {
    // ignore storage errors
  }
}

export function loadMidoAiPreferences(userId?: string | null): MidoAiPreferences {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_MIDO_AI_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(getAssistantPrefsKey(userId));
    if (!raw) return { ...DEFAULT_MIDO_AI_PREFERENCES };
    const p = JSON.parse(raw) as Partial<MidoAiPreferences>;
    return {
      language: p.language === 'ar' || p.language === 'en' ? p.language : 'auto',
      preferredModel:
        p.preferredModel === 'gemini-3.5-flash-lite'
          ? 'gemini-3.5-flash-lite'
          : 'gemini-4-hydrogen',
      speedMode: p.speedMode === 'balanced' ? 'balanced' : 'fast',
      voiceName:
        p.voiceName === 'Zephyr' || p.voiceName === 'Aoede' || p.voiceName === 'Puck'
          ? p.voiceName
          : 'Kore',
      allowWebSearch: p.allowWebSearch !== false,
      autoSpeakReplies: Boolean(p.autoSpeakReplies),
      dailyLimit:
        typeof p.dailyLimit === 'number' && Number.isFinite(p.dailyLimit)
          ? Math.max(20, Math.min(1000, Math.trunc(p.dailyLimit)))
          : DEFAULT_MIDO_AI_PREFERENCES.dailyLimit,
      minuteLimit:
        typeof p.minuteLimit === 'number' && Number.isFinite(p.minuteLimit)
          ? Math.max(5, Math.min(60, Math.trunc(p.minuteLimit)))
          : DEFAULT_MIDO_AI_PREFERENCES.minuteLimit,
    };
  } catch {
    return { ...DEFAULT_MIDO_AI_PREFERENCES };
  }
}

export function saveMidoAiPreferences(
  prefs: MidoAiPreferences,
  userId?: string | null,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getAssistantPrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export function buildAssistantChatPayload(
  messages: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>,
  olderMemory = '',
  recentLimit = MAX_API_RECENT_MESSAGES,
): {
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
  memory: string;
} {
  const deduped: Array<{ role: 'user' | 'assistant'; text: string }> = [];
  for (const m of messages) {
    const cleanText = m.text.trim();
    if (!cleanText) continue;
    const prev = deduped[deduped.length - 1];
    if (prev && prev.role === 'user' && m.role === 'user' && prev.text === cleanText) {
      continue;
    }
    deduped.push({ role: m.role, text: cleanText });
  }
  const safeLimit = Math.max(1, recentLimit);
  const splitIdx = Math.max(0, deduped.length - safeLimit);
  const overflowMessages = deduped.slice(0, splitIdx);
  const recentMessages = deduped.slice(splitIdx);

  const memory = appendMessagesToMemory(olderMemory, overflowMessages);
  return {
    messages: recentMessages,
    memory,
  };
}
