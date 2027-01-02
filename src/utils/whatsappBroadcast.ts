import type { CustomerProfile, CustomerRecord } from '../types/optics';
import { formatEgyptianWhatsAppPhone } from './optics';

export const BROADCAST_STATE_STORAGE_KEY = 'mido_wa_broadcast_state_v1';

export const DEFAULT_NEW_YEAR_GREETING_MESSAGE = `✨ عام جديد سعيد من MIDO OPTICS ✨
مع بداية سنة ميلادية جديدة، حابين نشكركم من القلب على ثقتكم الغالية ودعمكم المستمر لينا ❤️
نتمنى لكم سنة مليانة فرحة ونجاح وراحة بال، وتكون كل أيامكم أجمل، وكل لحظاتكم مليانة أمل وسعادة.
وعدنا ليكم إننا نفضل دايمًا عند حسن ظنكم، ونقدم لكم كل جديد يليق بيكم، لأنكم مش مجرد عملاء، أنتم جزء من عائلة MIDO OPTICS. 👓💙
كل سنة وأنتم طيبين، وسنة جديدة سعيدة عليكم وعلى كل حبايبكم.
MIDO OPTICS
See the Beauty in Every Moment. ✨`;

export interface WhatsAppBroadcastRecipient {
  waPhone: string;
  rawPhone: string;
  name: string;
  sourcesCount: number;
}

export interface BroadcastRecipientsResult {
  recipients: WhatsAppBroadcastRecipient[];
  skippedCount: number;
  totalScanned: number;
}

export interface SavedBroadcastState {
  message: string;
  personalize: boolean;
  sentPhones: string[];
}

function isValidWhatsAppDigits(waDigits: string): boolean {
  return /^\d{10,15}$/.test(waDigits);
}

function pickBetterName(current: string, candidate: string): string {
  const a = current.trim();
  const b = candidate.trim();
  if (!a) return b;
  if (!b) return a;
  return b.length > a.length ? b : a;
}

export function buildUniqueBroadcastRecipients(
  customers: Array<Pick<CustomerRecord, 'name' | 'phone'>>,
  customerProfiles: Array<Pick<CustomerProfile, 'name' | 'phone'>> = []
): BroadcastRecipientsResult {
  const byPhone = new Map<string, WhatsAppBroadcastRecipient>();
  let skippedCount = 0;
  const allEntries: Array<{ name?: string; phone?: string }> = [
    ...customerProfiles,
    ...customers,
  ];

  for (const entry of allEntries) {
    const rawPhone = String(entry?.phone || '').trim();
    const waPhone = formatEgyptianWhatsAppPhone(rawPhone);
    if (!isValidWhatsAppDigits(waPhone)) {
      skippedCount += 1;
      continue;
    }
    const existing = byPhone.get(waPhone);
    if (existing) {
      existing.name = pickBetterName(existing.name, String(entry?.name || ''));
      existing.sourcesCount += 1;
    } else {
      byPhone.set(waPhone, {
        waPhone,
        rawPhone: rawPhone || `+${waPhone}`,
        name: String(entry?.name || '').trim() || 'عميل MIDO OPTICS',
        sourcesCount: 1,
      });
    }
  }

  const recipients = Array.from(byPhone.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'ar')
  );

  return {
    recipients,
    skippedCount,
    totalScanned: allEntries.length,
  };
}

export function renderBroadcastMessage(
  template: string,
  options?: { personalize?: boolean; name?: string }
): string {
  const cleanTemplate = String(template || '').trim();
  if (!options?.personalize) return cleanTemplate;
  const rawName = String(options.name || '').trim();
  if (!rawName || rawName === 'عميل MIDO OPTICS') return cleanTemplate;
  return `أهلاً أ/ ${rawName}،\n\n${cleanTemplate}`;
}

export function buildBroadcastWhatsAppUrl(waPhone: string, message: string): string {
  const digits = formatEgyptianWhatsAppPhone(waPhone);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatBroadcastCsv(recipients: WhatsAppBroadcastRecipient[]): string {
  const lines = ['الاسم,رقم الهاتف,رقم واتساب'];
  for (const r of recipients) {
    lines.push([escapeCsvCell(r.name), escapeCsvCell(r.rawPhone), escapeCsvCell(`+${r.waPhone}`)].join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function loadSavedBroadcastState(): SavedBroadcastState {
  const fallback: SavedBroadcastState = {
    message: DEFAULT_NEW_YEAR_GREETING_MESSAGE,
    personalize: false,
    sentPhones: [],
  };
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(BROADCAST_STATE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedBroadcastState>;
    return {
      message:
        typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message
          : DEFAULT_NEW_YEAR_GREETING_MESSAGE,
      personalize: Boolean(parsed.personalize),
      sentPhones: Array.isArray(parsed.sentPhones)
        ? parsed.sentPhones.filter((p): p is string => typeof p === 'string' && p.length > 0)
        : [],
    };
  } catch {
    return fallback;
  }
}

export function saveBroadcastState(state: SavedBroadcastState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(BROADCAST_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}
