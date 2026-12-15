import type {
  AssistantSuggestedAction,
  AssistantWebSource,
  AssistantWhatsappDraft,
} from '../../server/assistantService';

export interface AssistantActionExecutionResult {
  id?: string;
  label?: string;
  kind?: 'customer' | 'repair' | 'price';
}

export interface PersistedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  whatsappDrafts?: AssistantWhatsappDraft[];
  suggestedActions?: AssistantSuggestedAction[];
  sources?: AssistantWebSource[];
  searchQueries?: string[];
  createdAt?: number;
}

export interface AssistantThreadState {
  messages: PersistedChatMessage[];
  draftEdits: Record<string, string>;
  executedActions: Record<string, boolean>;
  executedResults: Record<string, AssistantActionExecutionResult>;
  selectedTargetKey: string;
  olderMemory: string;
}

export const ASSISTANT_STORAGE_PREFIX = 'mido_assistant_chat_v1';
export const MAX_STORED_ASSISTANT_MESSAGES = 60;
export const MAX_API_RECENT_MESSAGES = 16;
export const MAX_OLDER_MEMORY_CHARS = 2400;
const MAX_STORED_TEXT_CHARS = 4000;

export function createAssistantMessageId(): string {
  return `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyAssistantThreadState(): AssistantThreadState {
  return {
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

function clipText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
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
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    const type = clipText(a.type, 40) as AssistantSuggestedAction['type'];
    const label = clipText(a.label, 80);
    if (!type || !label) continue;
    out.push({
      type,
      autoExecute: Boolean(a.autoExecute),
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
      out.push({ title, url: safeUrl, domain });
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
      item.kind === 'customer' || item.kind === 'repair' || item.kind === 'price'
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
  const normalized = msg.text.replace(/\s+/g, ' ').trim().slice(0, 180);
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
        kept.unshift(line.slice(0, maxChars));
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

export function compactAssistantThreadState(
  state: AssistantThreadState,
  maxMessages = MAX_STORED_ASSISTANT_MESSAGES,
): AssistantThreadState {
  const safeMax = Math.max(1, maxMessages);
  if (state.messages.length <= safeMax) {
    return state;
  }

  const dropCount = state.messages.length - safeMax;
  const dropped = state.messages.slice(0, dropCount);
  const kept = state.messages.slice(dropCount);
  const keptTokens = new Set<string>(kept.map((m) => m.id));
  for (let idx = 0; idx < kept.length; idx++) {
    keptTokens.add(String(idx + dropCount));
  }

  const filterMap = <T,>(record: Record<string, T>): Record<string, T> => {
    const next: Record<string, T> = {};
    for (const [k, v] of Object.entries(record)) {
      const owner = extractRecordOwnerToken(k);
      if (!owner || keptTokens.has(owner)) {
        next[k] = v;
      }
    }
    return next;
  };

  return {
    messages: kept,
    draftEdits: filterMap(state.draftEdits),
    executedActions: filterMap(state.executedActions),
    executedResults: filterMap(state.executedResults),
    selectedTargetKey: state.selectedTargetKey,
    olderMemory: appendMessagesToMemory(state.olderMemory, dropped),
  };
}

export function parsePersistedAssistantState(rawJson: string | null): AssistantThreadState {
  if (!rawJson) return createEmptyAssistantThreadState();
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createEmptyAssistantThreadState();
    }

    const rawMessages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const messages: PersistedChatMessage[] = [];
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
      messages.push({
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

    const base: AssistantThreadState = {
      messages,
      draftEdits: sanitizeStringRecord(parsed.draftEdits),
      executedActions: sanitizeBoolRecord(parsed.executedActions),
      executedResults: sanitizeExecutionResults(parsed.executedResults),
      selectedTargetKey: clipText(parsed.selectedTargetKey, 120),
      olderMemory: clipText(parsed.olderMemory, MAX_OLDER_MEMORY_CHARS),
    };
    return compactAssistantThreadState(base);
  } catch {
    return createEmptyAssistantThreadState();
  }
}

export function loadAssistantThreadState(userId?: string | null): AssistantThreadState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyAssistantThreadState();
  }
  try {
    const userKey = getAssistantStorageKey(userId);
    const rawUser = window.localStorage.getItem(userKey);
    if (rawUser) {
      return parsePersistedAssistantState(rawUser);
    }

    const localKey = getAssistantStorageKey(null);
    if (userKey !== localKey) {
      const rawLocal = window.localStorage.getItem(localKey);
      if (rawLocal) {
        const migrated = parsePersistedAssistantState(rawLocal);
        if (migrated.messages.length > 0 || migrated.olderMemory) {
          saveAssistantThreadState(migrated, userId);
        }
        return migrated;
      }
    }
  } catch {
    // ignore storage errors
  }
  return createEmptyAssistantThreadState();
}

export function saveAssistantThreadState(
  state: AssistantThreadState,
  userId?: string | null,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const compacted = compactAssistantThreadState(state);
  const key = getAssistantStorageKey(userId);
  try {
    window.localStorage.setItem(key, JSON.stringify(compacted));
  } catch {
    // Retry once with a smaller message window if localStorage quota is tight
    try {
      const tighter = compactAssistantThreadState(compacted, 20);
      window.localStorage.setItem(key, JSON.stringify(tighter));
    } catch {
      // ignore storage quota errors gracefully
    }
  }
}

export function clearAssistantThreadState(userId?: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getAssistantStorageKey(userId));
    window.localStorage.removeItem(getAssistantStorageKey(null));
  } catch {
    // ignore storage errors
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
  const safeLimit = Math.max(1, recentLimit);
  const splitIdx = Math.max(0, messages.length - safeLimit);
  const overflowMessages = messages.slice(0, splitIdx);
  const recentMessages = messages
    .slice(splitIdx)
    .map((m) => ({ role: m.role, text: m.text }));

  const memory = appendMessagesToMemory(olderMemory, overflowMessages);
  return {
    messages: recentMessages,
    memory,
  };
}
