import React, { useEffect, useState } from 'react';
import {
  Cake,
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe,
  Link2,
  MessageCircle,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  Star,
} from 'lucide-react';
import type { TrackingSyncStatus } from '../hooks/useOpticsStore';
import type { useLensInventory } from '../hooks/useLensInventory';
import { LensInventoryPanel } from './LensInventoryPanel';
import { SyncToolbar } from './SyncToolbar';
import { ThemePicker } from './ThemePicker';
import {
  CustomerRecord,
  DEFAULT_BIRTHDAY_WA_TEMPLATE,
  DEFAULT_FEEDBACK_WA_TEMPLATE,
  DEFAULT_READY_WA_TEMPLATE,
  DEFAULT_WA_TEMPLATE,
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

interface SettingsPageProps {
  settings: ShopSettings;
  lensBridge: ReturnType<typeof useLensInventory>;
  trackingSyncStatus?: TrackingSyncStatus;
  accountSync?: Omit<React.ComponentProps<typeof SyncToolbar>, 'variant' | 'onToast'>;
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
  settings,
  lensBridge,
  trackingSyncStatus,
  accountSync,
  onUpdateSettings,
  onSyncTrackingOrders,
  onToast,
}) => {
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
  }, [settings]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://mido-optics.web.app';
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
      onToast('يرجى إدخال رابط HTTPS صالح لصفحة Linktree (مثال: https://linktr.ee/yourname)');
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
      });
      if (linktreeChanged && onSyncTrackingOrders) {
        await onSyncTrackingOrders(cleanedDraftPortalUrl).catch(() => {});
      }
      onToast('تم حفظ الإعدادات ورسائل الواتساب ورابط Linktree ومزامنتها');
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
    onToast('تمت استعادة الصيغة الافتراضية لجميع الرسائل — اضغط حفظ لتأكيد التعديل');
  };

  return (
    <section aria-label="إعدادات المحل ورسائل الواتساب" className="space-y-6">
      {/* Page Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-lg sm:text-xl font-extrabold flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-[#c9a24b]" />
            <span>الإعدادات وتخصيص رسائل الواتساب</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            خصّص من هنا جميع رسائل الواتساب للعملاء في مكان واحد مع المعاينة المباشرة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetAllTemplates}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4 text-[#c9a24b]" />
            <span>استعادة كل الرسائل للافتراضي</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAll()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ جميع الإعدادات'}</span>
          </button>
        </div>
      </div>

      {accountSync && <SyncToolbar variant="card" {...accountSync} onToast={onToast} />}

      <ThemePicker />

      <form onSubmit={(e) => void handleSaveAll(e)} className="space-y-6">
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
          connecting={lensBridge.connecting}
          authError={lensBridge.authError}
          syncError={lensBridge.syncError}
          firebaseProjectId={lensBridge.firebaseProjectId}
          missingOrders={lensBridge.missingOrders}
          onConnectCloud={lensBridge.connectCloud}
          onDisconnectCloud={lensBridge.disconnectCloud}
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
            تُطبق القوالب المحفوظة فوراً في صفحات العملاء والطلبات والأرشيف والمزامنة السحابية.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ جميع الإعدادات'}</span>
          </button>
        </div>
      </form>
    </section>
  );
};
