import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BellRing,
  Cake,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Gift,
  Globe,
  Languages,
  Link2,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
} from 'lucide-react';
import type { TrackingSyncStatus } from '../hooks/useOpticsStore';
import type { useLensInventory } from '../hooks/useLensInventory';
import type { InvVariant } from '../inventory/types';
import { LensInventoryPanel } from './LensInventoryPanel';
import { SyncToolbar } from './SyncToolbar';
import { ThemePicker } from './ThemePicker';
import { AllowedAccountsSection } from './AllowedAccountsSection';
import { SignatureSettingsSection } from './SignatureSettingsSection';
import { AiSettingsSection } from './assistant/AiSettingsSection';
import { ShortcutsSettingsSection } from './ShortcutsSettingsSection';
import {
  CustomerProfile,
  CustomerRecord,
  DEFAULT_BIRTHDAY_WA_TEMPLATE,
  DEFAULT_FEEDBACK_WA_TEMPLATE,
  DEFAULT_READY_WA_TEMPLATE,
  DEFAULT_REFERRAL_WA_TEMPLATE,
  DEFAULT_RENEWAL_WA_TEMPLATE,
  DEFAULT_WA_TEMPLATE,
  DEFAULT_WINBACK_WA_TEMPLATE,
  PriceItem,
  RepairRecord,
  ShopSettings,
} from '../types/optics';
import {
  renderBirthdayWhatsAppMessage,
  renderFeedbackWhatsAppMessage,
  renderReadyPickupMessage,
  renderWhatsAppMessage,
  resolveCustomerTrackingUrl,
} from '../utils/optics';
import {
  DEFAULT_SUGGESTED_TRACKING_PORTAL_URL,
  sanitizeLinktreeUrl,
  sanitizeTrackingPortalUrl,
} from '../utils/trackingSync';
import { resolveUiLanguage, t } from '../utils/i18n';
import {
  collectExamRenewalCandidates,
  collectWinbackCandidates,
  computeReferralLeaderboard,
  deriveCustomerReferralCode,
  markCampaignSent,
  readCampaignSentLog,
  renderReferralInviteWhatsApp,
  renderRenewalWhatsAppDispatch,
  renderWinbackWhatsAppDispatch,
} from '../utils/shopFeatures';

interface SettingsPageProps {
  userId?: string | null;
  settings: ShopSettings;
  lensBridge: ReturnType<typeof useLensInventory>;
  trackingSyncStatus?: TrackingSyncStatus;
  accountSync?: Omit<React.ComponentProps<typeof SyncToolbar>, 'variant' | 'onToast'>;
  customers?: CustomerRecord[];
  customerProfiles?: CustomerProfile[];
  repairs?: RepairRecord[];
  variants?: InvVariant[];
  priceItems?: PriceItem[];
  onOpenQuickSearch?: () => void;
  onOpenQrDeliver?: () => void;
  onOpenShortcutsGuide?: () => void;
  onOpenCustomerOrder?: (customer: CustomerRecord) => void;
  onOpenProfile?: (profileId: string) => void;
  onUpdateSettings: (patch: Partial<ShopSettings>) => Promise<void>;
  onSyncTrackingOrders?: (
    portalUrlOverride?: string
  ) => Promise<{ ok: boolean; syncedCount: number; remoteOk: boolean; message: string }>;
  onToast: (msg: string) => void;
}

type TemplateFieldKey =
  | 'waTemplate'
  | 'readyWaTemplate'
  | 'feedbackWaTemplate'
  | 'birthdayWaTemplate';

interface TemplateConfig {
  key: TemplateFieldKey;
  title: string;
  description: string;
  defaultValue: string;
  rows: number;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  tokens: Array<[string, string]>;
}

const TEMPLATE_CONFIGS: TemplateConfig[] = [
  {
    key: 'waTemplate',
    title: 'رسالة متابعة مراحل الطلب',
    description:
      'تُرسل عند تسجيل عميل جديد أو تحديث مراحل تجهيز النظارة (الاستلام بالمصنع، التركيب، المراجعة).',
    defaultValue: DEFAULT_WA_TEMPLATE,
    rows: 4,
    icon: MessageCircle,
    accentClass: 'text-emerald-600 dark:text-emerald-400',
    tokens: [
      ['{name}', 'اسم العميل'],
      ['{status}', 'المرحلة الحالية'],
      ['{code}', 'رمز الطلب'],
      ['{pin}', 'رمز الدخول PIN'],
      ['{link}', 'رابط المتابعة'],
      ['{frame}', 'الشمبر'],
      ['{lens}', 'العدسات'],
      ['{rest}', 'المتبقي'],
      ['{shop}', 'اسم المحل'],
    ],
  },
  {
    key: 'readyWaTemplate',
    title: 'رسالة جاهزية النظارة للاستلام',
    description:
      'تُرسل تلقائياً فور وصول الطلب إلى المرحلة الأخيرة (النظارة جاهزة للاستلام) لدعوة العميل للتوجه للفرع.',
    defaultValue: DEFAULT_READY_WA_TEMPLATE,
    rows: 5,
    icon: PackageCheck,
    accentClass: 'text-[#a8832f] dark:text-[#e8cf8b]',
    tokens: [
      ['{name}', 'اسم العميل'],
      ['{shop}', 'اسم المحل'],
      ['{details}', 'تفاصيل النظارة'],
      ['{payment}', 'حالة الدفع'],
      ['{code}', 'رمز الطلب'],
      ['{pin}', 'رمز الدخول PIN'],
      ['{frame}', 'الشمبر'],
      ['{lens}', 'العدسات'],
      ['{rest}', 'المتبقي'],
      ['{link}', 'رابط المتابعة'],
    ],
  },
  {
    key: 'feedbackWaTemplate',
    title: 'رسالة التقييم وطلب الضبط بعد الاستلام',
    description:
      'تُجهّز بعد استلام العميل للنظارة لدعوته إلى تقييم الخدمة والنظارة والإبلاغ إن كان هناك أي جزء يحتاج ضبطاً.',
    defaultValue: DEFAULT_FEEDBACK_WA_TEMPLATE,
    rows: 5,
    icon: Star,
    accentClass: 'text-amber-600 dark:text-amber-400',
    tokens: [
      ['{name}', 'اسم العميل'],
      ['{shop}', 'اسم المحل'],
      ['{frame}', 'الشمبر'],
      ['{lens}', 'العدسات'],
      ['{link}', 'رابط التقييم'],
    ],
  },
  {
    key: 'birthdayWaTemplate',
    title: 'رسالة تهنئة عيد الميلاد',
    description:
      'تظهر جاهزة للإرسال للعملاء الذين يوافق اليوم عيد ميلادهم في صفحة المتابعة والواتساب.',
    defaultValue: DEFAULT_BIRTHDAY_WA_TEMPLATE,
    rows: 3,
    icon: Cake,
    accentClass: 'text-rose-600 dark:text-rose-400',
    tokens: [
      ['{name}', 'اسم العميل'],
      ['{shop}', 'اسم المحل'],
    ],
  },
];

const SAMPLE_CUSTOMER: CustomerRecord = {
  id: 'sample_preview',
  date: '2026-12-05T10:00:00.000Z',
  name: 'أحمد محمود',
  phone: '01012345678',
  frame: 'تيتانيوم كلاسيك',
  lens: 'Blue Cut 1.56',
  total: 1500,
  paid: 1000,
  photo: '',
  r: ['-1.25', '-0.50', '90'],
  l: ['-1.50', '-0.25', '85'],
  add: '',
  ipd: '63',
  usageType: 'distance',
  birthday: '1994-12-05',
  status: 2,
  hist: [Date.now()],
  tok: 'preview123',
  trackingPin: '4829',
  pickupDate: '2026-12-08',
  delivered: false,
};

export const SettingsPage: React.FC<SettingsPageProps> = ({
  userId,
  settings,
  lensBridge,
  trackingSyncStatus,
  accountSync,
  customers = [],
  customerProfiles = [],
  repairs = [],
  variants = [],
  priceItems = [],
  onOpenQuickSearch,
  onOpenShortcutsGuide,
  onOpenCustomerOrder,
  onOpenProfile,
  onUpdateSettings,
  onSyncTrackingOrders,
  onToast,
}) => {
  const uiLanguage = resolveUiLanguage(settings.uiLanguage);
  const isEn = uiLanguage === 'en';

  const [templates, setTemplates] = useState<Record<TemplateFieldKey, string>>({
    waTemplate: settings.waTemplate || DEFAULT_WA_TEMPLATE,
    readyWaTemplate: settings.readyWaTemplate || DEFAULT_READY_WA_TEMPLATE,
    feedbackWaTemplate: settings.feedbackWaTemplate || DEFAULT_FEEDBACK_WA_TEMPLATE,
    birthdayWaTemplate: settings.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE,
  });
  const [trackingPortalInput, setTrackingPortalInput] = useState(
    settings.trackingPortalUrl || DEFAULT_SUGGESTED_TRACKING_PORTAL_URL
  );
  const [linktreeInput, setLinktreeInput] = useState(settings.linktreeUrl || '');

  // Smart feature states
  const [phoneValidationEnabled, setPhoneValidationEnabled] = useState<boolean>(
    settings.phoneValidationEnabled !== false
  );
  const [lensSuggestionEnabled, setLensSuggestionEnabled] = useState<boolean>(
    settings.lensSuggestionEnabled !== false
  );
  const [examRenewalEnabled, setExamRenewalEnabled] = useState<boolean>(
    settings.examRenewalEnabled !== false
  );
  const [examRenewalMonths, setExamRenewalMonths] = useState<string>(
    String(settings.examRenewalMonths ?? 12)
  );
  const [renewalWaTemplate, setRenewalWaTemplate] = useState<string>(
    settings.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE
  );

  const [winbackEnabled, setWinbackEnabled] = useState<boolean>(
    settings.winbackEnabled !== false
  );
  const [winbackInactiveMonths, setWinbackInactiveMonths] = useState<string>(
    String(settings.winbackInactiveMonths ?? 6)
  );
  const [winbackOfferText, setWinbackOfferText] = useState<string>('خصم خاص 15%');
  const [winbackSearch, setWinbackSearch] = useState<string>('');
  const [winbackWaTemplate, setWinbackWaTemplate] = useState<string>(
    settings.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE
  );

  const [referralEnabled, setReferralEnabled] = useState<boolean>(
    settings.referralEnabled !== false
  );
  const [referralDiscountAmount, setReferralDiscountAmount] = useState<string>(
    String(settings.referralDiscountAmount ?? 50)
  );
  const [referralDiscountPercent, setReferralDiscountPercent] = useState<string>(
    String(settings.referralDiscountPercent ?? 0)
  );
  const [referralPointsReward, setReferralPointsReward] = useState<string>(
    String(settings.referralPointsReward ?? 100)
  );
  const [referralWaTemplate, setReferralWaTemplate] = useState<string>(
    settings.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE
  );

  const [campaignSentLog, setCampaignSentLog] = useState<Record<string, number>>(() =>
    readCampaignSentLog()
  );
  const [saving, setSaving] = useState(false);
  const [syncingPortal, setSyncingPortal] = useState(false);

  useEffect(() => {
    setTemplates({
      waTemplate: settings.waTemplate || DEFAULT_WA_TEMPLATE,
      readyWaTemplate: settings.readyWaTemplate || DEFAULT_READY_WA_TEMPLATE,
      feedbackWaTemplate: settings.feedbackWaTemplate || DEFAULT_FEEDBACK_WA_TEMPLATE,
      birthdayWaTemplate: settings.birthdayWaTemplate || DEFAULT_BIRTHDAY_WA_TEMPLATE,
    });
    setTrackingPortalInput(
      settings.trackingPortalUrl || DEFAULT_SUGGESTED_TRACKING_PORTAL_URL
    );
    setLinktreeInput(settings.linktreeUrl || '');
    setPhoneValidationEnabled(settings.phoneValidationEnabled !== false);
    setLensSuggestionEnabled(settings.lensSuggestionEnabled !== false);
    setExamRenewalEnabled(settings.examRenewalEnabled !== false);
    setExamRenewalMonths(String(settings.examRenewalMonths ?? 12));
    setRenewalWaTemplate(settings.renewalWaTemplate || DEFAULT_RENEWAL_WA_TEMPLATE);
    setWinbackEnabled(settings.winbackEnabled !== false);
    setWinbackInactiveMonths(String(settings.winbackInactiveMonths ?? 6));
    setWinbackWaTemplate(settings.winbackWaTemplate || DEFAULT_WINBACK_WA_TEMPLATE);
    setReferralEnabled(settings.referralEnabled !== false);
    setReferralDiscountAmount(String(settings.referralDiscountAmount ?? 50));
    setReferralDiscountPercent(String(settings.referralDiscountPercent ?? 0));
    setReferralPointsReward(String(settings.referralPointsReward ?? 100));
    setReferralWaTemplate(settings.referralWaTemplate || DEFAULT_REFERRAL_WA_TEMPLATE);
  }, [settings]);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://mido-optics.web.app';
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const cleanedDraftPortalUrl = sanitizeTrackingPortalUrl(trackingPortalInput);
  const cleanedDraftLinktreeUrl = sanitizeLinktreeUrl(linktreeInput);
  const previewTrackingUrl = resolveCustomerTrackingUrl({
    origin,
    pathname,
    customer: SAMPLE_CUSTOMER,
    publicBaseUrl: settings.publicBaseUrl,
    trackingPortalUrl: cleanedDraftPortalUrl,
  });
  const previewFeedbackUrl = resolveCustomerTrackingUrl({
    origin,
    pathname,
    customer: SAMPLE_CUSTOMER,
    publicBaseUrl: settings.publicBaseUrl,
    trackingPortalUrl: cleanedDraftPortalUrl,
  });
  const effectiveShopName = settings.shopName?.trim() || 'Mido Optics';

  const renewalCandidates = useMemo(
    () =>
      collectExamRenewalCandidates({
        customers,
        monthsThreshold: Math.max(1, Number(examRenewalMonths) || 12),
        sentLog: campaignSentLog,
      }),
    [customers, examRenewalMonths, campaignSentLog]
  );

  const winbackCandidates = useMemo(() => {
    const all = collectWinbackCandidates({
      customers,
      inactiveMonths: Math.max(1, Number(winbackInactiveMonths) || 6),
      sentLog: campaignSentLog,
    });
    const q = winbackSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (c) =>
        c.latestCustomer.name.toLowerCase().includes(q) ||
        c.latestCustomer.phone.includes(q)
    );
  }, [customers, winbackInactiveMonths, campaignSentLog, winbackSearch]);

  const referralLeaderboard = useMemo(
    () =>
      computeReferralLeaderboard({
        customers,
        profiles: customerProfiles,
        pointsPerReferral: Math.max(0, Number(referralPointsReward) || 100),
      }),
    [customers, customerProfiles, referralPointsReward]
  );

  const featuredReferralSources = useMemo(() => {
    if (referralLeaderboard.length > 0) return referralLeaderboard.slice(0, 6);
    // If no referrals recorded yet, show top recent customers so user can copy/send their code immediately
    const seen = new Set<string>();
    const out: Array<{
      id: string;
      name: string;
      phone: string;
      code: string;
      referralsCount: number;
      points: number;
    }> = [];
    for (const prof of customerProfiles) {
      if (out.length >= 6) break;
      const code = deriveCustomerReferralCode({
        customerProfileId: prof.id,
        phone: prof.phone,
        name: prof.name,
        referralCode: prof.referralCode,
      });
      seen.add(prof.id);
      out.push({
        id: prof.id,
        name: prof.name,
        phone: prof.phone,
        code,
        referralsCount: prof.referralCount || 0,
        points: prof.referralPoints || 0,
      });
    }
    for (const c of customers) {
      if (out.length >= 6) break;
      const id = c.customerProfileId || c.id;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        name: c.name,
        phone: c.phone,
        code: deriveCustomerReferralCode(c),
        referralsCount: 0,
        points: 0,
      });
    }
    return out;
  }, [referralLeaderboard, customerProfiles, customers]);

  const insertToken = (key: TemplateFieldKey, token: string) => {
    setTemplates((prev) => {
      const current = prev[key];
      const next = `${current}${current.endsWith(' ') || current === '' ? '' : ' '}${token}`;
      return { ...prev, [key]: next };
    });
  };

  const renderPreviewText = (key: TemplateFieldKey): string => {
    const templateValue = templates[key];
    if (key === 'waTemplate') {
      return renderWhatsAppMessage({
        template: templateValue || DEFAULT_WA_TEMPLATE,
        customer: SAMPLE_CUSTOMER,
        trackingUrl: previewTrackingUrl,
        shopName: effectiveShopName,
      });
    }
    if (key === 'readyWaTemplate') {
      return renderReadyPickupMessage({
        customer: SAMPLE_CUSTOMER,
        trackingUrl: previewTrackingUrl,
        shopName: effectiveShopName,
        template: templateValue || DEFAULT_READY_WA_TEMPLATE,
      });
    }
    if (key === 'feedbackWaTemplate') {
      return renderFeedbackWhatsAppMessage({
        customer: SAMPLE_CUSTOMER,
        trackingUrl: previewFeedbackUrl,
        shopName: effectiveShopName,
        template: templateValue || DEFAULT_FEEDBACK_WA_TEMPLATE,
      });
    }
    return renderBirthdayWhatsAppMessage({
      customer: SAMPLE_CUSTOMER,
      shopName: effectiveShopName,
      template: templateValue || DEFAULT_BIRTHDAY_WA_TEMPLATE,
    });
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanLinktree = sanitizeLinktreeUrl(linktreeInput);
    if (linktreeInput.trim() && !cleanLinktree) {
      onToast(
        isEn
          ? 'Please enter a valid HTTPS Linktree URL (e.g. https://linktr.ee/yourname)'
          : 'يرجى إدخال رابط HTTPS صالح لصفحة Linktree (مثال: https://linktr.ee/yourname)'
      );
      return;
    }
    const linktreeChanged = cleanLinktree !== sanitizeLinktreeUrl(settings.linktreeUrl);
    setSaving(true);
    try {
      await onUpdateSettings({
        trackingPortalUrl: sanitizeTrackingPortalUrl(trackingPortalInput),
        linktreeUrl: cleanLinktree,
        waTemplate: templates.waTemplate.trim() || DEFAULT_WA_TEMPLATE,
        readyWaTemplate: templates.readyWaTemplate.trim() || DEFAULT_READY_WA_TEMPLATE,
        feedbackWaTemplate:
          templates.feedbackWaTemplate.trim() || DEFAULT_FEEDBACK_WA_TEMPLATE,
        birthdayWaTemplate:
          templates.birthdayWaTemplate.trim() || DEFAULT_BIRTHDAY_WA_TEMPLATE,
        uiLanguage,
        phoneValidationEnabled,
        lensSuggestionEnabled,
        examRenewalEnabled,
        examRenewalMonths: Math.max(1, Math.min(60, Math.trunc(Number(examRenewalMonths) || 12))),
        renewalWaTemplate: renewalWaTemplate.trim() || DEFAULT_RENEWAL_WA_TEMPLATE,
        winbackEnabled,
        winbackInactiveMonths: Math.max(
          1,
          Math.min(60, Math.trunc(Number(winbackInactiveMonths) || 6))
        ),
        winbackWaTemplate: winbackWaTemplate.trim() || DEFAULT_WINBACK_WA_TEMPLATE,
        referralEnabled,
        referralDiscountAmount: Math.max(0, Number(referralDiscountAmount) || 0),
        referralDiscountPercent: Math.min(
          100,
          Math.max(0, Number(referralDiscountPercent) || 0)
        ),
        referralPointsReward: Math.max(0, Math.trunc(Number(referralPointsReward) || 100)),
        referralWaTemplate: referralWaTemplate.trim() || DEFAULT_REFERRAL_WA_TEMPLATE,
      });
      if (linktreeChanged && onSyncTrackingOrders) {
        await onSyncTrackingOrders(cleanedDraftPortalUrl).catch(() => {});
      }
      onToast(
        isEn
          ? 'All settings, smart features, and WhatsApp templates saved!'
          : 'تم حفظ الإعدادات والمزايا الذكية وقوالب الواتساب ومزامنتها بنجاح'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndSyncTrackingPortal = async () => {
    const cleanUrl = sanitizeTrackingPortalUrl(trackingPortalInput);
    if (trackingPortalInput.trim() && !cleanUrl) {
      onToast('يرجى إدخال رابط HTTPS صالح لموقع التتبع المستقل');
      return;
    }
    setSyncingPortal(true);
    try {
      await onUpdateSettings({ trackingPortalUrl: cleanUrl });
      if (onSyncTrackingOrders) {
        const res = await onSyncTrackingOrders(cleanUrl);
        onToast(res.message);
      }
    } finally {
      setSyncingPortal(false);
    }
  };

  const handleResetAllTemplates = () => {
    setTemplates({
      waTemplate: DEFAULT_WA_TEMPLATE,
      readyWaTemplate: DEFAULT_READY_WA_TEMPLATE,
      feedbackWaTemplate: DEFAULT_FEEDBACK_WA_TEMPLATE,
      birthdayWaTemplate: DEFAULT_BIRTHDAY_WA_TEMPLATE,
    });
    setRenewalWaTemplate(DEFAULT_RENEWAL_WA_TEMPLATE);
    setWinbackWaTemplate(DEFAULT_WINBACK_WA_TEMPLATE);
    setReferralWaTemplate(DEFAULT_REFERRAL_WA_TEMPLATE);
    onToast(
      isEn
        ? 'Restored default templates — press Save to apply'
        : 'تمت استعادة الصيغة الافتراضية لجميع الرسائل — اضغط حفظ لتأكيد التعديل'
    );
  };

  const handleLanguageChange = (nextLang: 'ar' | 'en') => {
    void onUpdateSettings({ uiLanguage: nextLang }).then(() => {
      onToast(
        nextLang === 'en'
          ? 'UI switched to English (LTR)'
          : 'تم تحويل لغة الواجهة إلى العربية (RTL)'
      );
    });
  };

  return (
    <section aria-label={t(uiLanguage, 'settingsPageTitle')} className="space-y-6">
      {/* Page Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-[#c9a24b]" />
            <span>{t(uiLanguage, 'settingsPageTitle')}</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {t(uiLanguage, 'settingsPageSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetAllTemplates}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4 text-[#c9a24b]" />
            <span>{isEn ? 'Reset All Templates' : 'استعادة كل الرسائل للافتراضي'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAll()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>
              {saving
                ? isEn
                  ? 'Saving...'
                  : 'جاري الحفظ...'
                : isEn
                ? 'Save All Settings'
                : 'حفظ جميع الإعدادات'}
            </span>
          </button>
        </div>
      </div>

      {accountSync && <SyncToolbar variant="card" {...accountSync} onToast={onToast} />}

      <AllowedAccountsSection uiLanguage={uiLanguage} onToast={onToast} />

      <SignatureSettingsSection uiLanguage={uiLanguage} onToast={onToast} />

      <ThemePicker />

      <AiSettingsSection userId={userId} uiLanguage={uiLanguage} onToast={onToast} />

      <ShortcutsSettingsSection
        uiLanguage={uiLanguage}
        onOpenCheatSheet={onOpenShortcutsGuide}
        onToast={onToast}
      />

      <form onSubmit={(e) => void handleSaveAll(e)} className="space-y-6">
        {/* 1. Interface Language + Quick Launchers + Phone Validation + Rx Lens Suggestion Calculator */}
        <article
          aria-label={isEn ? 'Language and Smart Tools' : 'لغة الواجهة والأدوات الذكية'}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <Languages className="w-5 h-5 text-[#c9a24b]" />
                <span>
                  {isEn
                    ? 'UI Language, Quick Tools & Smart Assistant'
                    : 'لغة الواجهة والأدوات السريعة والذكاء التشغيلي'}
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Switch immediately between Arabic & English, launch Quick Search / QR Delivery, and configure automatic Rx lens suggestions & phone validation.'
                  : 'بدّل فوراً بين العربية والإنجليزية، وافتح البحث السريع أو تسليم QR، واضبط اقتراح العدسات التلقائي وفحص أرقام الموبايل.'}
              </p>
            </div>

            {/* Live Quick Action Button */}
            <div className="flex flex-wrap items-center gap-2">
              {onOpenQuickSearch && (
                <button
                  type="button"
                  onClick={onOpenQuickSearch}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] hover:border-[#c9a24b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#c9a24b]" />
                  <span>{isEn ? 'Open Quick Search (Ctrl+K)' : 'فتح البحث السريع (Ctrl+K)'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Stats strip confirming loaded live data */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl bg-[#f3f9fd] dark:bg-[#0d1722] border border-slate-200/80 dark:border-slate-800 p-2.5 text-center">
              <div className="text-slate-500 dark:text-slate-400">
                {isEn ? 'Customer Orders' : 'طلبات العملاء'}
              </div>
              <div className="font-extrabold text-base tabular-nums">{customers.length}</div>
            </div>
            <div className="rounded-xl bg-[#f3f9fd] dark:bg-[#0d1722] border border-slate-200/80 dark:border-slate-800 p-2.5 text-center">
              <div className="text-slate-500 dark:text-slate-400">
                {isEn ? 'Repairs' : 'التصليحات'}
              </div>
              <div className="font-extrabold text-base tabular-nums">{repairs.length}</div>
            </div>
            <div className="rounded-xl bg-[#f3f9fd] dark:bg-[#0d1722] border border-slate-200/80 dark:border-slate-800 p-2.5 text-center">
              <div className="text-slate-500 dark:text-slate-400">
                {isEn ? 'Inventory Frames' : 'فريمات المخزون'}
              </div>
              <div className="font-extrabold text-base tabular-nums">{variants.length}</div>
            </div>
            <div className="rounded-xl bg-[#f3f9fd] dark:bg-[#0d1722] border border-slate-200/80 dark:border-slate-800 p-2.5 text-center">
              <div className="text-slate-500 dark:text-slate-400">
                {isEn ? 'Price List Items' : 'قائمة الأسعار'}
              </div>
              <div className="font-extrabold text-base tabular-nums">{priceItems.length}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {/* UI Language Switch */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3.5 space-y-2">
              <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {isEn ? 'Interface Language' : 'لغة الواجهة (UI Language)'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleLanguageChange('ar')}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                    uiLanguage === 'ar'
                      ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f]'
                  }`}
                >
                  العربية (RTL)
                </button>
                <button
                  type="button"
                  onClick={() => handleLanguageChange('en')}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                    uiLanguage === 'en'
                      ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f]'
                  }`}
                >
                  English (LTR)
                </button>
              </div>
            </div>

            {/* Live Phone Validation Toggle */}
            <label className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3.5 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={phoneValidationEnabled}
                onChange={(e) => setPhoneValidationEnabled(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#c9a24b] cursor-pointer shrink-0"
              />
              <span className="space-y-1">
                <span className="text-xs font-extrabold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>
                    {isEn ? 'Live Phone & Duplicate Warning' : 'تنبيه رقم الموبايل الغلط أو المكرر'}
                  </span>
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Validates 11-digit mobile numbers & warns if number already belongs to another customer.'
                    : 'فحص صحة الموبايل المصري (11 رقم) والتنبيه الفوري عند التكرار قبل الإرسال.'}
                </span>
              </span>
            </label>

            {/* Automatic Rx Lens Suggestion Toggle */}
            <label className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3.5 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={lensSuggestionEnabled}
                onChange={(e) => setLensSuggestionEnabled(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#c9a24b] cursor-pointer shrink-0"
              />
              <span className="space-y-1">
                <span className="text-xs font-extrabold flex items-center gap-1.5 text-slate-800 dark:text-slate-100">
                  <Sparkles className="w-4 h-4 text-[#c9a24b]" />
                  <span>{isEn ? 'Automatic Rx Lens Suggestion' : 'اقتراح عدسة حسب القياس'}</span>
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Suggests optimal Index (1.56–1.74) & coating inside new orders with 1-click apply.'
                    : 'يقترح معامل الضغط (1.56 – 1.74) ونوع الطلاء داخل نموذج العميل مع زر تطبيق فوري.'}
                </span>
              </span>
            </label>
          </div>
        </article>

        {/* 2. Eye Exam Renewal Reminders */}
        <article
          aria-label={isEn ? 'Eye Exam Renewal Reminders' : 'تذكير تجديد الكشف'}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <BellRing className="w-5 h-5 text-[#c9a24b]" />
                <span>{isEn ? 'Eye Exam Renewal Reminders' : 'تذكير تجديد الكشف'}</span>
                <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-xs font-extrabold tabular-nums">
                  {renewalCandidates.length}
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Automatically lists customers whose last eye exam/order exceeded the renewal period, with 1-click WhatsApp dispatch.'
                  : 'يعرض العملاء المستحقين لتجديد الكشف حسب المدة المحددة مع إرسال رسالة واتساب مخصصة بضغطة واحدة.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={examRenewalEnabled}
                onChange={(e) => setExamRenewalEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#c9a24b] cursor-pointer"
              />
              <span>{isEn ? 'Enable Reminders' : 'تفعيل التذكير'}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="renewal-months-select"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1"
                >
                  {isEn ? 'Remind After (Months)' : 'التنبيه بعد مرور (شهر)'}
                </label>
                <select
                  id="renewal-months-select"
                  value={examRenewalMonths}
                  onChange={(e) => setExamRenewalMonths(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-xs font-bold"
                >
                  <option value="6">{isEn ? '6 Months' : '6 أشهر'}</option>
                  <option value="12">{isEn ? '12 Months (Recommended)' : '12 شهر (سنة — الموصى به)'}</option>
                  <option value="18">{isEn ? '18 Months' : '18 شهر'}</option>
                  <option value="24">{isEn ? '24 Months' : '24 شهر (سنتين)'}</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">{isEn ? 'Insert token:' : 'إدراج متغير:'}</span>
                {[
                  ['{name}', isEn ? 'Name' : 'الاسم'],
                  ['{months}', isEn ? 'Months' : 'الشهور'],
                  ['{date}', isEn ? 'Last Date' : 'آخر كشف'],
                  ['{shop}', isEn ? 'Shop' : 'المحل'],
                ].map(([tok, lbl]) => (
                  <button
                    key={`ren-${tok}`}
                    type="button"
                    onClick={() => setRenewalWaTemplate((prev) => `${prev} ${tok}`)}
                    className="px-2 py-0.5 rounded-lg bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold cursor-pointer"
                  >
                    {lbl} ({tok})
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                aria-label={isEn ? 'Renewal WhatsApp template' : 'قالب رسالة تجديد الكشف'}
                value={renewalWaTemplate}
                onChange={(e) => setRenewalWaTemplate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] p-3 text-xs leading-relaxed focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-2 max-h-72 overflow-y-auto">
              <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {isEn
                  ? `Due Customers (${renewalCandidates.length})`
                  : `العملاء المستحقون للتذكير (${renewalCandidates.length})`}
              </p>
              {renewalCandidates.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                  {isEn
                    ? 'No customers currently match this exam interval.'
                    : 'لا يوجد عملاء تجاوزوا هذه المدة حالياً.'}
                </p>
              ) : (
                renewalCandidates.slice(0, 20).map((cand) => {
                  const dispatch = renderRenewalWhatsAppDispatch({
                    candidate: cand,
                    settings: {
                      shopName: effectiveShopName,
                      renewalWaTemplate,
                    },
                  });
                  return (
                    <div
                      key={cand.customerKey}
                      className="rounded-xl bg-white dark:bg-[#15232f] border border-slate-200/80 dark:border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold truncate">{cand.latestCustomer.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {cand.formattedDate} · {cand.monthsElapsed}{' '}
                          {isEn ? 'mo ago' : 'شهر'}
                          {cand.lastSentAtMs
                            ? ` · ${isEn ? 'Reminded' : 'تم الإرسال'}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenCustomerOrder && (
                          <button
                            type="button"
                            onClick={() => onOpenCustomerOrder(cand.latestCustomer)}
                            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                          >
                            {isEn ? 'View' : 'فتح'}
                          </button>
                        )}
                        {dispatch.waUrl && (
                          <a
                            href={dispatch.waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              setCampaignSentLog(markCampaignSent('renewal', cand.customerKey))
                            }
                            className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{isEn ? 'WhatsApp' : 'إرسال'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </article>

        {/* 3. Bring a Friend ("هات صاحبك") Referral Program */}
        <article
          aria-label={isEn ? 'Bring a Friend Referral Program' : 'برنامج هات صاحبك'}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <Gift className="w-5 h-5 text-[#c9a24b]" />
                <span>{isEn ? 'Bring a Friend ("هات صاحبك") Program' : 'برنامج الإحالة «هات صاحبك»'}</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Every customer gets a unique FR-XXXXX referral code. When a friend orders with it, the friend gets an instant discount and the referrer earns points automatically.'
                  : 'كود إحالة خاص لكل عميل — لما صاحبه يشتري بالكود يحصل الصديق على خصم والعميل الأول يكسب نقاط إحالة تلقائياً.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={referralEnabled}
                onChange={(e) => setReferralEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#c9a24b] cursor-pointer"
              />
              <span>{isEn ? 'Enable Referrals' : 'تفعيل البرنامج'}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor="ref-disc-amt" className="block font-bold mb-1">
                {isEn ? 'Fixed Friend Discount (EGP)' : 'خصم ثابت للصديق (ج.م)'}
              </label>
              <input
                id="ref-disc-amt"
                type="number"
                min="0"
                value={referralDiscountAmount}
                onChange={(e) => setReferralDiscountAmount(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ref-disc-pct" className="block font-bold mb-1">
                {isEn ? 'Or Percentage Discount (%)' : 'أو نسبة خصم (%)'}
              </label>
              <input
                id="ref-disc-pct"
                type="number"
                min="0"
                max="100"
                value={referralDiscountPercent}
                onChange={(e) => setReferralDiscountPercent(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ref-pts" className="block font-bold mb-1">
                {isEn ? 'Referrer Points Reward' : 'نقاط المكافأة للمُحيل'}
              </label>
              <input
                id="ref-pts"
                type="number"
                min="0"
                value={referralPointsReward}
                onChange={(e) => setReferralPointsReward(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] font-bold tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">{isEn ? 'Insert token:' : 'إدراج متغير:'}</span>
                {[
                  ['{name}', isEn ? 'Name' : 'الاسم'],
                  ['{code}', isEn ? 'Code' : 'الكود'],
                  ['{friendDiscount}', isEn ? 'Discount' : 'الخصم'],
                  ['{points}', isEn ? 'Points' : 'النقاط'],
                  ['{shop}', isEn ? 'Shop' : 'المحل'],
                ].map(([tok, lbl]) => (
                  <button
                    key={`ref-${tok}`}
                    type="button"
                    onClick={() => setReferralWaTemplate((prev) => `${prev} ${tok}`)}
                    className="px-2 py-0.5 rounded-lg bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold cursor-pointer"
                  >
                    {lbl} ({tok})
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                aria-label={isEn ? 'Referral invite template' : 'قالب رسالة دعوة هات صاحبك'}
                value={referralWaTemplate}
                onChange={(e) => setReferralWaTemplate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] p-3 text-xs leading-relaxed focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-2 max-h-72 overflow-y-auto">
              <p className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5">
                <Award className="w-4 h-4" />
                <span>
                  {referralLeaderboard.length > 0
                    ? isEn
                      ? `Top Referrers (${referralLeaderboard.length})`
                      : `قائمة نقاط الإحالة (${referralLeaderboard.length})`
                    : isEn
                    ? 'Customer Referral Codes'
                    : 'أكواد إحالة العملاء (جاهزة للإرسال)'}
                </span>
              </p>
              {featuredReferralSources.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {isEn ? 'Add customers first to generate codes.' : 'أضف عملاء أولاً لتوليد أكوادهم.'}
                </p>
              ) : (
                featuredReferralSources.map((entry) => {
                  const id = 'profileOrCustomerId' in entry ? entry.profileOrCustomerId : entry.id;
                  const invite = renderReferralInviteWhatsApp({
                    name: entry.name,
                    phone: entry.phone,
                    code: entry.code,
                    settings: {
                      shopName: effectiveShopName,
                      referralWaTemplate,
                      referralDiscountAmount: Number(referralDiscountAmount) || 0,
                      referralDiscountPercent: Number(referralDiscountPercent) || 0,
                      referralPointsReward: Number(referralPointsReward) || 100,
                    },
                  });
                  return (
                    <div
                      key={id}
                      className="rounded-xl bg-white dark:bg-[#15232f] border border-slate-200/80 dark:border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold truncate">{entry.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          <span dir="ltr" className="font-mono-num font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                            {entry.code}
                          </span>
                          {' · '}
                          {entry.referralsCount} {isEn ? 'refs' : 'إحالة'} · {entry.points}{' '}
                          {isEn ? 'pts' : 'نقطة'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenProfile && id.startsWith('prof_') && (
                          <button
                            type="button"
                            onClick={() => onOpenProfile(id)}
                            className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                          >
                            {isEn ? 'Profile' : 'الملف'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(entry.code).catch(() => {});
                            onToast(isEn ? `Copied ${entry.code}` : `تم نسخ ${entry.code}`);
                          }}
                          className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                          title={isEn ? 'Copy code' : 'نسخ الكود'}
                        >
                          <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
                        </button>
                        {invite.waUrl && (
                          <a
                            href={invite.waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[30px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Invite' : 'دعوة'}</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </article>

        {/* 4. Win-Back Campaigns */}
        <article
          aria-label={isEn ? 'Customer Win-Back Campaigns' : 'حملات إرجاع العملاء'}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-[#c9a24b]" />
                <span>{isEn ? 'Customer Win-Back Campaigns' : 'حملات إرجاع العملاء'}</span>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold tabular-nums">
                  {winbackCandidates.length}
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Targets previous delivered customers who have not purchased recently with customizable discount offers on WhatsApp.'
                  : 'استهدف العملاء السابقين المتوقفين عن الشراء منذ فترة بعرض خصم مخصص عبر واتساب.'}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={winbackEnabled}
                onChange={(e) => setWinbackEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#c9a24b] cursor-pointer"
              />
              <span>{isEn ? 'Enable Win-Back' : 'تفعيل الحملات'}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor="winback-months" className="block font-bold mb-1">
                {isEn ? 'Inactive Threshold (Months)' : 'مدة التوقف عن الشراء (شهر)'}
              </label>
              <select
                id="winback-months"
                value={winbackInactiveMonths}
                onChange={(e) => setWinbackInactiveMonths(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] font-bold"
              >
                <option value="3">{isEn ? '3 Months' : '3 أشهر'}</option>
                <option value="6">{isEn ? '6 Months (Recommended)' : '6 أشهر (الموصى به)'}</option>
                <option value="9">{isEn ? '9 Months' : '9 أشهر'}</option>
                <option value="12">{isEn ? '12 Months' : '12 شهر'}</option>
              </select>
            </div>
            <div>
              <label htmlFor="winback-offer" className="block font-bold mb-1">
                {isEn ? 'Offer / Discount Text' : 'نص العرض / الخصم'}
              </label>
              <input
                id="winback-offer"
                value={winbackOfferText}
                onChange={(e) => setWinbackOfferText(e.target.value)}
                placeholder="خصم خاص 15%"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] font-semibold"
              />
            </div>
            <div>
              <label htmlFor="winback-search" className="block font-bold mb-1">
                {isEn ? 'Filter Inactive Customers' : 'بحث في قائمة الحملة'}
              </label>
              <input
                id="winback-search"
                value={winbackSearch}
                onChange={(e) => setWinbackSearch(e.target.value)}
                placeholder={isEn ? 'Name or phone...' : 'الاسم أو الرقم...'}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">{isEn ? 'Insert token:' : 'إدراج متغير:'}</span>
                {[
                  ['{name}', isEn ? 'Name' : 'الاسم'],
                  ['{discount}', isEn ? 'Offer' : 'العرض'],
                  ['{months}', isEn ? 'Months' : 'الشهور'],
                  ['{shop}', isEn ? 'Shop' : 'المحل'],
                ].map(([tok, lbl]) => (
                  <button
                    key={`wb-${tok}`}
                    type="button"
                    onClick={() => setWinbackWaTemplate((prev) => `${prev} ${tok}`)}
                    className="px-2 py-0.5 rounded-lg bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold cursor-pointer"
                  >
                    {lbl} ({tok})
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                aria-label={isEn ? 'Win-back WhatsApp template' : 'قالب رسالة إرجاع العملاء'}
                value={winbackWaTemplate}
                onChange={(e) => setWinbackWaTemplate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] p-3 text-xs leading-relaxed focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-2 max-h-72 overflow-y-auto">
              <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                {isEn
                  ? `Ready to Re-engage (${winbackCandidates.length})`
                  : `العملاء الجاهزون للحملة (${winbackCandidates.length})`}
              </p>
              {winbackCandidates.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                  {isEn
                    ? 'No inactive delivered customers match this period.'
                    : 'لا يوجد عملاء سابقون منقطعون لهذه المدة حالياً.'}
                </p>
              ) : (
                winbackCandidates.slice(0, 20).map((cand) => {
                  const dispatch = renderWinbackWhatsAppDispatch({
                    candidate: cand,
                    discountText: winbackOfferText,
                    settings: {
                      shopName: effectiveShopName,
                      winbackWaTemplate,
                    },
                  });
                  return (
                    <div
                      key={cand.customerKey}
                      className="rounded-xl bg-white dark:bg-[#15232f] border border-slate-200/80 dark:border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold truncate">{cand.latestCustomer.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {cand.totalOrders} {isEn ? 'orders' : 'طلب'} ·{' '}
                          {cand.lifetimeSpend.toLocaleString('en-US')} EGP ·{' '}
                          {cand.monthsElapsed} {isEn ? 'mo ago' : 'شهر'}
                          {cand.lastSentAtMs ? ` · ${isEn ? 'Sent' : 'تم الإرسال'}` : ''}
                        </p>
                      </div>
                      {dispatch.waUrl && (
                        <a
                          href={dispatch.waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            setCampaignSentLog(markCampaignSent('winback', cand.customerKey))
                          }
                          className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Send Offer' : 'إرسال العرض'}</span>
                        </a>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </article>

        {/* Standalone Order Tracking Portal Link & Sync */}
        <article
          aria-label="ربط موقع التتبع المستقل"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <Globe className="w-5 h-5 text-[#c9a24b]" />
                <span>رابط موقع تتبع الطلبات (MIDO OPTICS Tracking)</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                عند إضافة عميل أو تحديث طلبه، يتم تلقائياً إنشاء رابط تتبع مباشر لكل عميل بصيغة{' '}
                <span dir="ltr" className="font-mono-num font-bold">#track-...</span>{' '}
                وإرساله في رسائل الواتساب وكود QR بالفاتورة.
              </p>
            </div>
            {cleanedDraftPortalUrl && (
              <a
                href={cleanedDraftPortalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 hover:border-[#c9a24b]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح موقع التتبع</span>
              </a>
            )}
          </div>

          <div className="space-y-2">
            <label
              htmlFor="tracking-portal-url"
              className="block text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              رابط موقع التتبع (Base URL)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="tracking-portal-url"
                type="url"
                dir="ltr"
                value={trackingPortalInput}
                onChange={(e) => setTrackingPortalInput(e.target.value)}
                placeholder={DEFAULT_SUGGESTED_TRACKING_PORTAL_URL}
                className="flex-1 min-w-[230px] min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
              />
              <button
                type="button"
                onClick={() => setTrackingPortalInput(DEFAULT_SUGGESTED_TRACKING_PORTAL_URL)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                استخدام الرابط الافتراضي
              </button>
              <button
                type="button"
                disabled={syncingPortal}
                onClick={() => void handleSaveAndSyncTrackingPortal()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${syncingPortal ? 'animate-spin' : ''}`} />
                <span>
                  {syncingPortal ? 'جاري المزامنة...' : 'مزامنة جميع الطلبات مع موقع التتبع الآن'}
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-[#f8fbfd] dark:bg-[#101c28] p-3 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-600 dark:text-slate-300">
                معاينة رابط المتابعة للعميل:
              </span>
              <span dir="ltr" className="font-mono-num text-[#8f6c1e] dark:text-[#e8cf8b] break-all">
                {previewTrackingUrl}
              </span>
            </div>
            {trackingSyncStatus?.message && (
              <p
                className={`flex items-center gap-1.5 font-semibold pt-1 ${
                  trackingSyncStatus.state === 'error'
                    ? 'text-rose-600 dark:text-rose-400'
                    : trackingSyncStatus.state === 'partial'
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{trackingSyncStatus.message}</span>
              </p>
            )}
          </div>
        </article>

        {/* Linktree Redirect After Post-Delivery Rating */}
        <article
          aria-label="رابط Linktree بعد التقييم"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
                <Link2 className="w-5 h-5 text-[#c9a24b]" />
                <span>رابط Linktree (التحويل التلقائي بعد التقييم)</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                عند استلام العميل نظارته وإكمال تقييم الخدمة في صفحة التتبع، سيتم تحويله تلقائياً إلى رابط Linktree الخاص بالمحل.
              </p>
            </div>
            {cleanedDraftLinktreeUrl && (
              <a
                href={cleanedDraftLinktreeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 hover:border-[#c9a24b]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>تجربة Linktree</span>
              </a>
            )}
          </div>

          <div className="space-y-2">
            <label
              htmlFor="linktree-url-input"
              className="block text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              رابط Linktree الخاص بالمحل
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="linktree-url-input"
                type="url"
                dir="ltr"
                value={linktreeInput}
                onChange={(e) => setLinktreeInput(e.target.value)}
                placeholder="https://linktr.ee/your_shop"
                className="flex-1 min-w-[230px] min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
              />
              {linktreeInput && (
                <button
                  type="button"
                  onClick={() => setLinktreeInput('')}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b] text-xs font-semibold cursor-pointer"
                >
                  مسح الرابط
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveAll()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>حفظ ومزامنة Linktree</span>
              </button>
            </div>
          </div>
        </article>

        <LensInventoryPanel
          lensUser={lensBridge.lensUser}
          inventory={lensBridge.inventory}
          summary={lensBridge.summary}
          syncError={lensBridge.syncError}
          missingOrders={lensBridge.missingOrders}
          onImportJsonText={lensBridge.importJsonText}
          onClearInventory={lensBridge.clearInventory}
          onUpdateMissingOrderStatus={lensBridge.updateMissingOrderStatus}
          onRemoveMissingOrder={lensBridge.removeMissingOrder}
          onDismissError={lensBridge.dismissError}
          onToast={onToast}
        />

        {/* All 4 WhatsApp Message Templates */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold">
                قوالب رسائل الواتساب المخصصة (4 رسائل)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                اضغط على أي متغير أسفل الرسالة لإدراجه تلقائياً، وشاهد المعاينة المباشرة قبل الحفظ.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {TEMPLATE_CONFIGS.map((cfg) => {
              const Icon = cfg.icon;
              const previewText = renderPreviewText(cfg.key);
              const isCustomized = templates[cfg.key].trim() !== cfg.defaultValue.trim();

              return (
                <article
                  key={cfg.key}
                  aria-label={cfg.title}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-5 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
                          <Icon className={`w-4 h-4 shrink-0 ${cfg.accentClass}`} />
                          <span>{cfg.title}</span>
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {cfg.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={!isCustomized}
                        onClick={() =>
                          setTemplates((prev) => ({ ...prev, [cfg.key]: cfg.defaultValue }))
                        }
                        className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-[#c9a24b] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        استعادة الافتراضي
                      </button>
                    </div>

                    {/* Variable Insertion Tokens */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">
                        إدراج متغير:
                      </span>
                      {cfg.tokens.map(([token, label]) => (
                        <button
                          key={`${cfg.key}-${token}`}
                          type="button"
                          onClick={() => insertToken(cfg.key, token)}
                          className="px-2 py-1 rounded-lg bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-semibold hover:opacity-85 cursor-pointer"
                        >
                          {label} ({token})
                        </button>
                      ))}
                    </div>

                    <textarea
                      rows={cfg.rows}
                      aria-label={cfg.title}
                      value={templates[cfg.key]}
                      onChange={(e) =>
                        setTemplates((prev) => ({ ...prev, [cfg.key]: e.target.value }))
                      }
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#0d1722] p-3 text-xs sm:text-sm leading-relaxed focus:outline-none focus:border-[#c9a24b]"
                    />
                  </div>

                  {/* Live Preview */}
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-[#f8fbfd] dark:bg-[#101c28] p-3 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-[#c9a24b]" />
                      <span>معاينة الرسالة كما ستصل للعميل:</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {previewText}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Sticky / Bottom Submit Action */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            {isEn
              ? 'All saved settings and templates apply immediately across Customers, Orders, Inventory, and Cloud Sync.'
              : 'تُطبق القوالب والمزايا المحفوظة فوراً في صفحات العملاء والطلبات والأرشيف والمزامنة السحابية.'}
          </p>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>
              {saving
                ? isEn
                  ? 'Saving...'
                  : 'جاري الحفظ...'
                : isEn
                ? 'Save All Settings'
                : 'حفظ جميع الإعدادات'}
            </span>
          </button>
        </div>
      </form>
    </section>
  );
};
