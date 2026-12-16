import {
  CustomerProfile,
  CustomerRecord,
  DEFAULT_REFERRAL_WA_TEMPLATE,
  DEFAULT_RENEWAL_WA_TEMPLATE,
  DEFAULT_WINBACK_WA_TEMPLATE,
  LensInventorySnapshot,
  PriceItem,
  RepairRecord,
  ShopSettings,
  UiLanguage,
  UsageType,
} from '../types/optics';
import { InvVariant } from '../inventory/types';
import {
  calculateRemaining,
  formatEgyptianWhatsAppPhone,
} from './optics';
import { deriveTrackingCode, sanitizeTrackingPin } from './trackingSync';

function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDirectTextWhatsAppUrl(phone: string, message: string): string | null {
  const intlPhone = formatEgyptianWhatsAppPhone(phone);
  if (!intlPhone) return null;
  return `https://wa.me/${intlPhone}?text=${encodeURIComponent(message)}`;
}

// ============================================================================
// 1. Live Phone Validation & Duplicate Warning
// ============================================================================

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizePhoneDigits(rawPhone: string): string {
  const westernized = String(rawPhone || '').replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch);
  let digits = westernized.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0020') && digits.length >= 13) {
    digits = `0${digits.slice(4)}`;
  } else if (digits.startsWith('20') && digits.length >= 11 && digits.length <= 13) {
    digits = `0${digits.slice(2)}`;
  } else if (/^1[0125]\d{8}$/.test(digits)) {
    digits = `0${digits}`;
  }
  return digits;
}

export interface DuplicatePhoneMatch {
  kind: 'customer' | 'profile' | 'repair';
  id: string;
  name: string;
  phone: string;
  profileId?: string;
  lastDate?: string;
}

export interface PhoneValidationResult {
  normalizedLocal: string;
  whatsappPhone: string;
  status: 'empty' | 'valid' | 'warning' | 'invalid';
  isFormatValid: boolean;
  isLikelyEgyptianMobile: boolean;
  hasDuplicate: boolean;
  duplicates: DuplicatePhoneMatch[];
  messageAr: string;
  messageEn: string;
  duplicateMessageAr: string;
  duplicateMessageEn: string;
}

export function validateAndCheckPhoneDuplicate(params: {
  phone: string;
  customers?: CustomerRecord[];
  profiles?: CustomerProfile[];
  repairs?: RepairRecord[];
  excludeCustomerId?: string;
  excludeProfileId?: string;
  excludeRepairId?: string;
}): PhoneValidationResult {
  const raw = String(params.phone || '').trim();
  const normalized = normalizePhoneDigits(raw);

  if (!raw) {
    return {
      normalizedLocal: '',
      whatsappPhone: '',
      status: 'empty',
      isFormatValid: false,
      isLikelyEgyptianMobile: false,
      hasDuplicate: false,
      duplicates: [],
      messageAr: '',
      messageEn: '',
      duplicateMessageAr: '',
      duplicateMessageEn: '',
    };
  }

  const hasLetters = /[A-Za-z\u0621-\u064A]/.test(raw);
  const isEgyptianMobile = /^01[0125]\d{8}$/.test(normalized);
  const allSameDigits = normalized.length >= 7 && /^(\d)\1+$/.test(normalized.slice(2));
  const isLandlineOrIntl =
    !isEgyptianMobile &&
    !hasLetters &&
    normalized.length >= 10 &&
    normalized.length <= 15 &&
    !/^(\d)\1+$/.test(normalized);

  const duplicates: DuplicatePhoneMatch[] = [];
  const seenKeys = new Set<string>();

  if (normalized.length >= 7) {
    for (const prof of params.profiles || []) {
      if (params.excludeProfileId && prof.id === params.excludeProfileId) continue;
      const pNorm = normalizePhoneDigits(prof.phone);
      if (pNorm && pNorm === normalized) {
        const key = `profile:${prof.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          duplicates.push({
            kind: 'profile',
            id: prof.id,
            profileId: prof.id,
            name: prof.name,
            phone: prof.phone,
          });
        }
      }
    }

    for (const cust of params.customers || []) {
      if (params.excludeCustomerId && cust.id === params.excludeCustomerId) continue;
      if (params.excludeProfileId && cust.customerProfileId === params.excludeProfileId) continue;
      const cNorm = normalizePhoneDigits(cust.phone);
      if (cNorm && cNorm === normalized) {
        const key = `customer:${cust.customerProfileId || cust.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          duplicates.push({
            kind: 'customer',
            id: cust.id,
            profileId: cust.customerProfileId,
            name: cust.name,
            phone: cust.phone,
            lastDate: cust.date,
          });
        }
      }
    }

    for (const rep of params.repairs || []) {
      if (params.excludeRepairId && rep.id === params.excludeRepairId) continue;
      const rNorm = normalizePhoneDigits(rep.phone);
      if (rNorm && rNorm === normalized) {
        const key = `repair:${rep.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          duplicates.push({
            kind: 'repair',
            id: rep.id,
            name: rep.name,
            phone: rep.phone,
            lastDate: rep.date,
          });
        }
      }
    }
  }

  let status: PhoneValidationResult['status'] = 'valid';
  let isFormatValid = true;
  let messageAr = 'رقم موبايل مصري صحيح وجاهز لإرسال واتساب';
  let messageEn = 'Valid Egyptian mobile number ready for WhatsApp';

  if (hasLetters || normalized.length < 8) {
    status = 'invalid';
    isFormatValid = false;
    messageAr = 'الرقم غير مكتمل أو يحتوي حروفاً (رقم الموبايل المصري 11 رقم يبدأ بـ 010/011/012/015)';
    messageEn = 'Incomplete or invalid characters (Egyptian mobile is 11 digits starting with 010/011/012/015)';
  } else if (allSameDigits) {
    status = 'invalid';
    isFormatValid = false;
    messageAr = 'الرقم يبدو وهمياً أو مكرر الأرقام — تأكد قبل الإرسال على واتساب';
    messageEn = 'Number appears to be repeated dummy digits — double check before messaging';
  } else if (normalized.startsWith('01') && normalized.length !== 11) {
    status = 'invalid';
    isFormatValid = false;
    messageAr = `رقم الموبايل المصري يجب أن يكون 11 رقم (الحالي ${normalized.length} أرقام)`;
    messageEn = `Egyptian mobile numbers must be 11 digits (currently ${normalized.length})`;
  } else if (normalized.startsWith('01') && !/^01[0125]/.test(normalized)) {
    status = 'invalid';
    isFormatValid = false;
    messageAr = 'بادئة الشبكة غير صحيحة (يجب أن يبدأ بـ 010 أو 011 أو 012 أو 015)';
    messageEn = 'Invalid Egyptian network prefix (must start with 010, 011, 012, or 015)';
  } else if (!isEgyptianMobile && isLandlineOrIntl) {
    status = 'warning';
    isFormatValid = true;
    messageAr = 'رقم دولي أو أرضي — تأكد من كود الدولة لو هتبعت واتساب';
    messageEn = 'International or landline number — verify country code for WhatsApp';
  } else if (!isEgyptianMobile) {
    status = 'invalid';
    isFormatValid = false;
    messageAr = 'تنسيق رقم الهاتف غير صحيح';
    messageEn = 'Invalid phone number format';
  }

  const hasDuplicate = duplicates.length > 0;
  if (hasDuplicate && status === 'valid') {
    status = 'warning';
  }

  const namesList = duplicates
    .slice(0, 3)
    .map((d) => d.name)
    .join('، ');
  const duplicateMessageAr = hasDuplicate
    ? `تنبيه: هذا الرقم مسجل بالفعل لـ (${namesList})${duplicates.length > 3 ? ` وآخرين` : ''}`
    : '';
  const duplicateMessageEn = hasDuplicate
    ? `Notice: This phone number already belongs to (${namesList})${duplicates.length > 3 ? ' and more' : ''}`
    : '';

  return {
    normalizedLocal: normalized,
    whatsappPhone: formatEgyptianWhatsAppPhone(normalized),
    status,
    isFormatValid,
    isLikelyEgyptianMobile: isEgyptianMobile,
    hasDuplicate,
    duplicates,
    messageAr,
    messageEn,
    duplicateMessageAr,
    duplicateMessageEn,
  };
}

// ============================================================================
// 2. Automatic Rx Lens Suggestion (حسب القياس)
// ============================================================================

export function parseDiopterNumber(raw: string | undefined): number {
  const trimmed = String(raw || '')
    .trim()
    .replace(/[٠-٩۰-۹]/g, (c) => ARABIC_INDIC_MAP[c] ?? c)
    .replace(',', '.');
  if (!trimmed || trimmed === '-' || trimmed === '0' || /^plano$/i.test(trimmed)) {
    return 0;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : 0;
}

export interface LensSuggestionResult {
  hasPrescription: boolean;
  indexValue: '1.56' | '1.61' | '1.67' | '1.74';
  recommendedLabelAr: string;
  recommendedLabelEn: string;
  coatingAr: string;
  coatingEn: string;
  reasonAr: string;
  reasonEn: string;
  needsLabOrderCheck: boolean;
  matchedSheetName?: string;
  matchedPriceItem?: PriceItem;
  maxAbsSph: number;
  maxAbsCyl: number;
  effectiveMaxMeridian: number;
}

export function suggestLensForPrescription(params: {
  r: [string, string, string];
  l: [string, string, string];
  add?: string;
  usageType?: UsageType;
  lensInventory?: LensInventorySnapshot | null;
  priceItems?: PriceItem[];
}): LensSuggestionResult {
  const rSph = parseDiopterNumber(params.r?.[0]);
  const rCyl = parseDiopterNumber(params.r?.[1]);
  const lSph = parseDiopterNumber(params.l?.[0]);
  const lCyl = parseDiopterNumber(params.l?.[1]);
  const addPower = parseDiopterNumber(params.add);

  const hasPrescription = [
    params.r?.[0],
    params.r?.[1],
    params.l?.[0],
    params.l?.[1],
    params.add,
  ].some((v) => {
    const s = String(v || '').trim();
    return Boolean(s && s !== '-');
  });

  const maxAbsSph = Math.max(Math.abs(rSph), Math.abs(lSph));
  const maxAbsCyl = Math.max(Math.abs(rCyl), Math.abs(lCyl));
  // Effective total meridian power matters most for edge/center thickness
  const rTotal = Math.abs(rSph) + Math.abs(rCyl);
  const lTotal = Math.abs(lSph) + Math.abs(lCyl);
  const effectiveMaxMeridian = Math.round(Math.max(rTotal, lTotal) * 100) / 100;

  let indexValue: LensSuggestionResult['indexValue'] = '1.56';
  let indexNoteAr = 'سمك قياسي اقتصادي مناسب للمقاسات الخفيفة';
  let indexNoteEn = 'Standard index — crisp and cost-effective for light powers';

  if (effectiveMaxMeridian > 6.0) {
    indexValue = '1.74';
    indexNoteAr = 'مقاس عالي جداً — يُنصح بعدسة مضغوطة جداً 1.74 لتقليل السماكة والوزن بشكل واضح';
    indexNoteEn = 'Very high Rx — 1.74 Ultra High-Index minimizes edge thickness and weight';
  } else if (effectiveMaxMeridian > 4.0) {
    indexValue = '1.67';
    indexNoteAr = 'مقاس فوق 4.00 — يُنصح بعدسة مضغوطة 1.67 شكلها أنحف وأخف على الشمبر';
    indexNoteEn = 'Power above 4.00D — 1.67 High-Index gives slimmer edges and lighter fit';
  } else if (effectiveMaxMeridian > 2.0) {
    indexValue = '1.61';
    indexNoteAr = 'مقاس متوسط (2.25 إلى 4.00) — معامل 1.61 متوسط الانضغاط يعطي وزن أخف وحواف أنعم';
    indexNoteEn = 'Moderate Rx (2.25–4.00D) — 1.61 Mid-Index balances slimness & clarity';
  }

  const isMultifocal = params.usageType === 'distance_reading' || Math.abs(addPower) >= 0.75;
  const isReadingOnly = params.usageType === 'reading' && !isMultifocal;
  const highCyl = maxAbsCyl >= 2.0;

  let coatingAr = 'انتي ريفلكشن + بلو كات (حماية الشاشات)';
  let coatingEn = 'Anti-Reflection + Blue Cut (Screen Protection)';
  if (isMultifocal) {
    coatingAr = 'مالتي فوكال / بروجريسيف + بلو كات';
    coatingEn = 'Progressive / Bifocal + Blue Cut';
  } else if (isReadingOnly) {
    coatingAr = 'قراءة انتي ريفلكشن / بلو كات';
    coatingEn = 'Reading Anti-Reflection / Blue Cut';
  }

  const labelPartsAr = [
    isMultifocal ? 'عدسات بروجريسيف' : isReadingOnly ? 'عدسات قراءة' : 'عدسات طبية',
    indexValue,
    'بلو كات',
    highCyl ? '(توريك / استجماتيزم عالي)' : '',
  ].filter(Boolean);

  const labelPartsEn = [
    isMultifocal ? 'Progressive' : isReadingOnly ? 'Reading' : 'Single Vision',
    indexValue,
    'Blue Cut',
    highCyl ? '(High-CYL / Toric)' : '',
  ].filter(Boolean);

  const reasonAr = highCyl
    ? `${indexNoteAr}. ملاحظة: الأستجماتيزم (${maxAbsCyl.toFixed(2)}) مرتفع — يُفضّل عدسة أسفيريك أو طلب معمل.`
    : indexNoteAr;
  const reasonEn = highCyl
    ? `${indexNoteEn}. Note: High cylinder (${maxAbsCyl.toFixed(2)}D) — check aspheric/lab stock.`
    : indexNoteEn;

  // Match optional sheet from lensInventory
  let matchedSheetName: string | undefined;
  if (params.lensInventory) {
    const sheets = params.lensInventory.sheetOrder
      .map((id) => params.lensInventory?.sheets[id])
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    const idxSheet =
      sheets.find((s) => s.name.includes(indexValue)) ||
      sheets.find((s) => /blue|بلو/i.test(s.name)) ||
      sheets[0];
    if (idxSheet) matchedSheetName = idxSheet.name;
  }

  // Match optional lens price item
  const lensPrices = (params.priceItems || []).filter((p) => p.category === 'lens');
  const matchedPriceItem =
    lensPrices.find((p) => p.name.includes(indexValue)) ||
    (isMultifocal
      ? lensPrices.find((p) => /progressive|بروجريسيف|مالتي/i.test(p.name))
      : undefined) ||
    lensPrices.find((p) => /blue|بلو/i.test(p.name));

  return {
    hasPrescription,
    indexValue,
    recommendedLabelAr: labelPartsAr.join(' '),
    recommendedLabelEn: labelPartsEn.join(' '),
    coatingAr,
    coatingEn,
    reasonAr,
    reasonEn,
    needsLabOrderCheck: highCyl || effectiveMaxMeridian > 6.0,
    matchedSheetName,
    matchedPriceItem,
    maxAbsSph,
    maxAbsCyl,
    effectiveMaxMeridian,
  };
}

// ============================================================================
// 3. Global Quick Search & Receipt QR Decoder
// ============================================================================

export type QuickSearchResultItem =
  | {
      kind: 'customer';
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      customer: CustomerRecord;
    }
  | {
      kind: 'repair';
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      repair: RepairRecord;
    }
  | {
      kind: 'variant';
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      variant: InvVariant;
    };

export function searchAcrossApp(params: {
  query: string;
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  variants: InvVariant[];
  lang?: UiLanguage;
  limit?: number;
}): QuickSearchResultItem[] {
  const raw = String(params.query || '').trim();
  if (!raw) return [];
  const norm = normalizeSearchText(raw);
  const queryDigits = normalizePhoneDigits(raw) || raw.replace(/\D/g, '');
  const lang: UiLanguage = params.lang === 'en' ? 'en' : 'ar';
  const maxTotal = params.limit ?? 18;

  const results: QuickSearchResultItem[] = [];

  for (const c of params.customers) {
    const code = deriveTrackingCode(c);
    const haystack = normalizeSearchText(
      `${c.name} ${c.phone} ${c.frame} ${c.lens} ${code} ${c.tok} ${c.id} ${c.referralCode || ''}`
    );
    const phoneDigits = normalizePhoneDigits(c.phone);
    const matches =
      haystack.includes(norm) ||
      (queryDigits.length >= 3 && phoneDigits.includes(queryDigits));
    if (!matches) continue;

    const rest = calculateRemaining(c.total, c.paid);
    const statusText = c.delivered
      ? lang === 'en'
        ? 'Delivered'
        : 'تم التسليم'
      : c.status >= 4
      ? lang === 'en'
        ? 'Ready'
        : 'جاهزة'
      : lang === 'en'
      ? 'In Progress'
      : 'قيد التجهيز';
    results.push({
      kind: 'customer',
      id: c.id,
      title: `${c.name} (${code})`,
      subtitle: `${c.phone || '—'} · ${c.frame || c.lens || '—'} · ${
        rest > 0 ? (lang === 'en' ? `Due ${rest} EGP` : `متبقي ${rest} ج.م`) : lang === 'en' ? 'Paid' : 'خالص'
      }`,
      badge: statusText,
      customer: c,
    });
    if (results.length >= maxTotal) return results;
  }

  for (const r of params.repairs) {
    const haystack = normalizeSearchText(
      `${r.name} ${r.phone} ${r.glassesType} ${r.weldingType} ${r.tok} ${r.id}`
    );
    const phoneDigits = normalizePhoneDigits(r.phone);
    const matches =
      haystack.includes(norm) ||
      (queryDigits.length >= 3 && phoneDigits.includes(queryDigits));
    if (!matches) continue;
    const rest = calculateRemaining(r.cost, r.paid);
    results.push({
      kind: 'repair',
      id: r.id,
      title: `${lang === 'en' ? 'Repair' : 'تصليح'}: ${r.name}`,
      subtitle: `${r.phone || '—'} · ${r.weldingType || r.glassesType || '—'} · ${
        rest > 0 ? `${rest} EGP` : lang === 'en' ? 'Paid' : 'خالص'
      }`,
      badge: r.delivered ? (lang === 'en' ? 'Delivered' : 'مُسلّم') : lang === 'en' ? 'Repair' : 'تصليح',
      repair: r,
    });
    if (results.length >= maxTotal) return results;
  }

  for (const v of params.variants) {
    if (v.status !== 'active') continue;
    const haystack = normalizeSearchText(
      `${v.barcode} ${v.sku} ${v.modelName} ${v.brand} ${v.colorName}`
    );
    if (!haystack.includes(norm)) continue;
    results.push({
      kind: 'variant',
      id: v.id,
      title: `${v.brand ? `${v.brand} · ` : ''}${v.modelName} — ${v.colorName}`,
      subtitle: `QR: ${v.barcode} · SKU: ${v.sku} · ${v.price} EGP`,
      badge: lang === 'en' ? `Stock: ${v.qty}` : `الرصيد: ${v.qty}`,
      variant: v,
    });
    if (results.length >= maxTotal) return results;
  }

  return results;
}

export type DecodedQrMatch =
  | { kind: 'customer'; customer: CustomerRecord; extractedCode: string }
  | { kind: 'repair'; repair: RepairRecord; extractedCode: string }
  | { kind: 'variant'; variant: InvVariant; extractedCode: string }
  | { kind: 'none'; extractedCode: string };

export function extractTrackingTokenOrCode(rawPayload: string): string {
  const trimmed = String(rawPayload || '').trim();
  if (!trimmed) return '';

  // Match #track-<tok> or #rtrack-<tok>
  const hashTrack = trimmed.match(/#r?track-([A-Za-z0-9_-]+)/i);
  if (hashTrack?.[1]) return hashTrack[1];

  // Match query param ?code= or ?tok= or ?t=
  const queryMatch = trimmed.match(/[?&](?:tok|token|t|code)=([A-Za-z0-9_-]+)/i);
  if (queryMatch?.[1]) return queryMatch[1];

  // Match explicit MDO-XXXX tracking code inside text
  const mdoCode = trimmed.match(/\b(MDO-[A-Z0-9]{4,10})\b/i);
  if (mdoCode?.[1]) return mdoCode[1].toUpperCase();

  return trimmed;
}

export function decodeReceiptQrPayload(params: {
  rawPayload: string;
  customers: CustomerRecord[];
  repairs?: RepairRecord[];
  variants?: InvVariant[];
}): DecodedQrMatch {
  const raw = String(params.rawPayload || '').trim();
  const extracted = extractTrackingTokenOrCode(raw);
  if (!extracted) return { kind: 'none', extractedCode: '' };
  const lower = extracted.toLowerCase();
  const upper = extracted.toUpperCase();
  const isRepairHint = /#rtrack-/i.test(raw);

  if (!isRepairHint) {
    const matchedCust = params.customers.find((c) => {
      if (c.tok.toLowerCase() === lower || c.id.toLowerCase() === lower) return true;
      if (deriveTrackingCode(c).toUpperCase() === upper) return true;
      return false;
    });
    if (matchedCust) {
      return { kind: 'customer', customer: matchedCust, extractedCode: extracted };
    }
  }

  const matchedRepair = (params.repairs || []).find(
    (r) => r.tok.toLowerCase() === lower || r.id.toLowerCase() === lower
  );
  if (matchedRepair) {
    return { kind: 'repair', repair: matchedRepair, extractedCode: extracted };
  }

  const matchedVariant = (params.variants || []).find(
    (v) =>
      v.status === 'active' &&
      (v.barcode.toUpperCase() === upper || v.sku.toUpperCase() === upper)
  );
  if (matchedVariant) {
    return { kind: 'variant', variant: matchedVariant, extractedCode: extracted };
  }

  return { kind: 'none', extractedCode: extracted };
}

// ============================================================================
// 4. Exam Renewal Reminders & Win-Back Campaigns
// ============================================================================

const STORAGE_CAMPAIGN_SENT_KEY = 'mido_campaign_sent_log_v1';

export type CampaignLogKind = 'renewal' | 'winback';

export function readCampaignSentLog(): Record<string, number> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_CAMPAIGN_SENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function markCampaignSent(kind: CampaignLogKind, customerKey: string): Record<string, number> {
  const prev = readCampaignSentLog();
  const next = { ...prev, [`${kind}:${customerKey}`]: Date.now() };
  try {
    localStorage.setItem(STORAGE_CAMPAIGN_SENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export interface RetentionCandidate {
  customerKey: string;
  latestCustomer: CustomerRecord;
  monthsElapsed: number;
  lastOrderDateIso: string;
  formattedDate: string;
  totalOrders: number;
  lifetimeSpend: number;
  lastSentAtMs: number | null;
}

function groupLatestDeliveredCustomers(customers: CustomerRecord[]): Array<{
  customerKey: string;
  latest: CustomerRecord;
  totalOrders: number;
  lifetimeSpend: number;
}> {
  const byKey = new Map<
    string,
    { latest: CustomerRecord; totalOrders: number; lifetimeSpend: number; latestMs: number }
  >();

  for (const c of customers) {
    const phoneKey = normalizePhoneDigits(c.phone);
    const key =
      c.customerProfileId ||
      (phoneKey ? `ph_${phoneKey}` : `nm_${normalizeSearchText(c.name)}_${c.id}`);
    const orderMs = Date.parse(c.date) || 0;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        latest: c,
        totalOrders: 1,
        lifetimeSpend: Number(c.total) || 0,
        latestMs: orderMs,
      });
    } else {
      prev.totalOrders += 1;
      prev.lifetimeSpend += Number(c.total) || 0;
      if (orderMs >= prev.latestMs) {
        prev.latest = c;
        prev.latestMs = orderMs;
      }
    }
  }

  return Array.from(byKey.entries()).map(([customerKey, val]) => ({
    customerKey,
    latest: val.latest,
    totalOrders: val.totalOrders,
    lifetimeSpend: Math.round(val.lifetimeSpend),
  }));
}

export function collectExamRenewalCandidates(params: {
  customers: CustomerRecord[];
  monthsThreshold?: number;
  nowMs?: number;
  sentLog?: Record<string, number>;
}): RetentionCandidate[] {
  const thresholdMonths = Math.max(1, Math.trunc(params.monthsThreshold || 12));
  const nowMs = params.nowMs ?? Date.now();
  const msPerMonth = 30.4375 * 86_400_000;
  const sentLog = params.sentLog ?? {};

  const groups = groupLatestDeliveredCustomers(params.customers);
  const due: RetentionCandidate[] = [];

  for (const g of groups) {
    const orderMs = Date.parse(g.latest.date) || 0;
    if (!orderMs || orderMs > nowMs) continue;
    const monthsElapsed = Math.floor((nowMs - orderMs) / msPerMonth);
    if (monthsElapsed < thresholdMonths) continue;
    due.push({
      customerKey: g.customerKey,
      latestCustomer: g.latest,
      monthsElapsed,
      lastOrderDateIso: g.latest.date,
      formattedDate: new Date(orderMs).toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
      totalOrders: g.totalOrders,
      lifetimeSpend: g.lifetimeSpend,
      lastSentAtMs: sentLog[`renewal:${g.customerKey}`] ?? null,
    });
  }

  return due.sort((a, b) => b.monthsElapsed - a.monthsElapsed);
}

export function collectWinbackCandidates(params: {
  customers: CustomerRecord[];
  inactiveMonths?: number;
  nowMs?: number;
  sentLog?: Record<string, number>;
}): RetentionCandidate[] {
  const thresholdMonths = Math.max(1, Math.trunc(params.inactiveMonths || 6));
  const nowMs = params.nowMs ?? Date.now();
  const msPerMonth = 30.4375 * 86_400_000;
  const sentLog = params.sentLog ?? {};

  const groups = groupLatestDeliveredCustomers(params.customers);
  const list: RetentionCandidate[] = [];

  for (const g of groups) {
    if (!g.latest.delivered) continue;
    const orderMs = Date.parse(g.latest.date) || 0;
    if (!orderMs || orderMs > nowMs) continue;
    const monthsElapsed = Math.floor((nowMs - orderMs) / msPerMonth);
    if (monthsElapsed < thresholdMonths) continue;
    list.push({
      customerKey: g.customerKey,
      latestCustomer: g.latest,
      monthsElapsed,
      lastOrderDateIso: g.latest.date,
      formattedDate: new Date(orderMs).toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
      totalOrders: g.totalOrders,
      lifetimeSpend: g.lifetimeSpend,
      lastSentAtMs: sentLog[`winback:${g.customerKey}`] ?? null,
    });
  }

  return list.sort((a, b) => b.lifetimeSpend - a.lifetimeSpend);
}

export function renderRenewalWhatsAppDispatch(params: {
  candidate: RetentionCandidate;
  settings: Pick<ShopSettings, 'shopName' | 'renewalWaTemplate'>;
}): { message: string; waUrl: string | null } {
  const c = params.candidate.latestCustomer;
  const tpl = params.settings.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE;
  const message = tpl
    .replace(/\{name\}/g, c.name)
    .replace(/\{shop\}/g, params.settings.shopName || 'Mido Optics')
    .replace(/\{months\}/g, String(params.candidate.monthsElapsed))
    .replace(/\{date\}/g, params.candidate.formattedDate);
  const waUrl = buildDirectTextWhatsAppUrl(c.phone, message);
  return { message, waUrl };
}

export function renderWinbackWhatsAppDispatch(params: {
  candidate: RetentionCandidate;
  discountText?: string;
  settings: Pick<ShopSettings, 'shopName' | 'winbackWaTemplate'>;
}): { message: string; waUrl: string | null } {
  const c = params.candidate.latestCustomer;
  const tpl = params.settings.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE;
  const message = tpl
    .replace(/\{name\}/g, c.name)
    .replace(/\{shop\}/g, params.settings.shopName || 'Mido Optics')
    .replace(/\{months\}/g, String(params.candidate.monthsElapsed))
    .replace(/\{discount\}/g, params.discountText || 'خصم خاص 15%')
    .replace(/\{date\}/g, params.candidate.formattedDate);
  const waUrl = buildDirectTextWhatsAppUrl(c.phone, message);
  return { message, waUrl };
}

// ============================================================================
// 5. Bring-a-Friend Referral Program ("هات صاحبك")
// ============================================================================

export function deriveCustomerReferralCode(seed: {
  customerProfileId?: string;
  id?: string;
  tok?: string;
  phone?: string;
  name?: string;
  referralCode?: string;
}): string {
  const existing = String(seed.referralCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (existing && existing.length >= 4) return existing;

  const base =
    String(seed.customerProfileId || seed.tok || seed.id || seed.phone || seed.name || 'MDO')
      .replace(/^legacy_/i, '')
      .replace(/[^A-Za-z0-9]/g, '');
  let hash = 0;
  for (let i = 0; i < base.length; i += 1) {
    hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  }
  const suffix = hash.toString(36).toUpperCase().padStart(4, '7').slice(0, 5);
  return `FR-${suffix}`;
}

export interface ReferrerLookupMatch {
  code: string;
  referrerName: string;
  referrerPhone: string;
  referrerCustomerId: string;
  referrerProfileId?: string;
}

export function findReferrerByCode(params: {
  codeInput: string;
  customers: CustomerRecord[];
  profiles?: CustomerProfile[];
  excludePhone?: string;
  excludeProfileId?: string;
  excludeCustomerId?: string;
}): { match: ReferrerLookupMatch | null; isSelfReferral: boolean } {
  const cleanCode = String(params.codeInput || '')
    .trim()
    .toUpperCase();
  if (!cleanCode || cleanCode.length < 3) {
    return { match: null, isSelfReferral: false };
  }

  const excludeDigits = normalizePhoneDigits(params.excludePhone || '');

  for (const prof of params.profiles || []) {
    const code = deriveCustomerReferralCode({
      customerProfileId: prof.id,
      phone: prof.phone,
      name: prof.name,
      referralCode: prof.referralCode,
    });
    if (code === cleanCode || sanitizeTrackingPin(prof.referralCode || '').toUpperCase() === cleanCode) {
      const pDigits = normalizePhoneDigits(prof.phone);
      const isSelf =
        Boolean(params.excludeProfileId && prof.id === params.excludeProfileId) ||
        Boolean(excludeDigits && pDigits && excludeDigits === pDigits);
      if (isSelf) return { match: null, isSelfReferral: true };
      return {
        isSelfReferral: false,
        match: {
          code,
          referrerName: prof.name,
          referrerPhone: prof.phone,
          referrerCustomerId: prof.id,
          referrerProfileId: prof.id,
        },
      };
    }
  }

  for (const cust of params.customers) {
    const code = deriveCustomerReferralCode(cust);
    const trackingCode = deriveTrackingCode(cust).toUpperCase();
    if (code === cleanCode || trackingCode === cleanCode) {
      const cDigits = normalizePhoneDigits(cust.phone);
      const isSelf =
        Boolean(params.excludeCustomerId && cust.id === params.excludeCustomerId) ||
        Boolean(params.excludeProfileId && cust.customerProfileId === params.excludeProfileId) ||
        Boolean(excludeDigits && cDigits && excludeDigits === cDigits);
      if (isSelf) return { match: null, isSelfReferral: true };
      return {
        isSelfReferral: false,
        match: {
          code,
          referrerName: cust.name,
          referrerPhone: cust.phone,
          referrerCustomerId: cust.customerProfileId || cust.id,
          referrerProfileId: cust.customerProfileId,
        },
      };
    }
  }

  return { match: null, isSelfReferral: false };
}

export function calculateReferralDiscount(params: {
  subtotal: number;
  settings?: Pick<ShopSettings, 'referralEnabled' | 'referralDiscountAmount' | 'referralDiscountPercent'>;
}): number {
  const subtotal = Math.max(0, Number(params.subtotal) || 0);
  const s = params.settings;
  if (s?.referralEnabled === false || subtotal <= 0) return 0;

  const fixed = Math.max(0, Number(s?.referralDiscountAmount ?? 50) || 0);
  const percent = Math.min(100, Math.max(0, Number(s?.referralDiscountPercent ?? 0) || 0));
  const percentDiscount = percent > 0 ? Math.round((subtotal * percent) / 100) : 0;
  const bestDiscount = Math.max(fixed, percentDiscount);
  return Math.min(subtotal, Math.round(bestDiscount));
}

export interface ReferralStatEntry {
  profileOrCustomerId: string;
  name: string;
  phone: string;
  code: string;
  referralsCount: number;
  points: number;
  referredNames: string[];
}

export function computeReferralLeaderboard(params: {
  customers: CustomerRecord[];
  profiles?: CustomerProfile[];
  pointsPerReferral?: number;
}): ReferralStatEntry[] {
  const ptsPerRef = Math.max(0, Number(params.pointsPerReferral ?? 100) || 100);
  const map = new Map<string, ReferralStatEntry>();

  const registerSource = (
    id: string,
    name: string,
    phone: string,
    code: string,
    extraPts = 0
  ) => {
    if (!map.has(id)) {
      map.set(id, {
        profileOrCustomerId: id,
        name,
        phone,
        code,
        referralsCount: 0,
        points: extraPts,
        referredNames: [],
      });
    }
  };

  for (const p of params.profiles || []) {
    const code = deriveCustomerReferralCode({
      customerProfileId: p.id,
      phone: p.phone,
      name: p.name,
      referralCode: p.referralCode,
    });
    registerSource(p.id, p.name, p.phone, code, Number(p.referralPoints) || 0);
  }

  for (const c of params.customers) {
    const id = c.customerProfileId || c.id;
    const code = deriveCustomerReferralCode(c);
    registerSource(id, c.name, c.phone, code, 0);
  }

  for (const c of params.customers) {
    if (!c.referredByCode && !c.referredByCustomerId) continue;
    let targetEntry = c.referredByCustomerId ? map.get(c.referredByCustomerId) : undefined;
    if (!targetEntry && c.referredByCode) {
      const targetCode = c.referredByCode.trim().toUpperCase();
      for (const entry of map.values()) {
        if (entry.code === targetCode) {
          targetEntry = entry;
          break;
        }
      }
    }
    if (targetEntry) {
      targetEntry.referralsCount += 1;
      targetEntry.points += ptsPerRef;
      if (!targetEntry.referredNames.includes(c.name)) {
        targetEntry.referredNames.push(c.name);
      }
    }
  }

  return Array.from(map.values())
    .filter((e) => e.referralsCount > 0 || e.points > 0)
    .sort((a, b) => b.referralsCount - a.referralsCount || b.points - a.points);
}

export function renderReferralInviteWhatsApp(params: {
  name: string;
  phone: string;
  code: string;
  settings: Pick<
    ShopSettings,
    | 'shopName'
    | 'referralWaTemplate'
    | 'referralDiscountAmount'
    | 'referralDiscountPercent'
    | 'referralPointsReward'
  >;
}): { message: string; waUrl: string | null } {
  const fixed = Math.max(0, Number(params.settings.referralDiscountAmount ?? 50) || 0);
  const pct = Math.max(0, Number(params.settings.referralDiscountPercent ?? 0) || 0);
  const friendDiscount = pct > 0 ? `${pct}%` : `${fixed} جنيه`;
  const points = String(Math.max(0, Number(params.settings.referralPointsReward ?? 100) || 100));

  const tpl = params.settings.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE;
  const message = tpl
    .replace(/\{name\}/g, params.name)
    .replace(/\{shop\}/g, params.settings.shopName || 'Mido Optics')
    .replace(/\{code\}/g, params.code)
    .replace(/\{friendDiscount\}/g, friendDiscount)
    .replace(/\{points\}/g, points);

  return {
    message,
    waUrl: buildDirectTextWhatsAppUrl(params.phone, message),
  };
}
