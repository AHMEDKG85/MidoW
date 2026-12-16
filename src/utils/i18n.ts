import { NavPage, UiLanguage } from '../types/optics';

export function resolveUiLanguage(raw: unknown): UiLanguage {
  return raw === 'en' ? 'en' : 'ar';
}

export function applyDocumentLanguage(lang: UiLanguage): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  html.lang = lang === 'en' ? 'en' : 'ar';
  html.dir = lang === 'en' ? 'ltr' : 'rtl';
  try {
    localStorage.setItem('mido_ui_lang', lang);
  } catch {
    // ignore storage errors
  }
}

export function getInitialStoredUiLanguage(): UiLanguage {
  if (typeof window === 'undefined') return 'ar';
  try {
    const raw = localStorage.getItem('mido_ui_lang');
    if (raw === 'en' || raw === 'ar') return raw;
  } catch {
    // ignore
  }
  return 'ar';
}

export interface NavTranslationItem {
  label: string;
  shortLabel: string;
  subtitle: string;
}

export const NAV_TRANSLATIONS: Record<UiLanguage, Record<NavPage, NavTranslationItem>> = {
  ar: {
    customers: { label: 'العملاء', shortLabel: 'العملاء', subtitle: 'سجل العملاء والطلبات' },
    orders: { label: 'متابعة وواتساب', shortLabel: 'الطلبات', subtitle: 'متابعة مراحل الطلبات' },
    inventory: { label: 'المخزون', shortLabel: 'المخزون', subtitle: 'مخزون المحل وتنبيهات النواقص' },
    'lens-inventory': {
      label: 'مخزن العدسات',
      shortLabel: 'العدسات',
      subtitle: 'مخزن العدسات البصرية (SPH / CYL) والباركود والجرد',
    },
    'glasses-catalog': {
      label: 'كتالوج النظارات (GitHub)',
      shortLabel: 'الكتالوج',
      subtitle: 'استيراد مخزون النظارات من GitHub وعرض المنتجات',
    },
    reviews: {
      label: 'تقييمات',
      shortLabel: 'تقييمات',
      subtitle: 'تقييمات ورسائل العملاء وطلبات الضبط بعد الاستلام',
    },
    settings: {
      label: 'الإعدادات',
      shortLabel: 'الإعدادات',
      subtitle: 'اللغة والمزايا الذكية وواتساب والإحالة والحملات',
    },
    'repair-orders': {
      label: 'واتساب التصليحات',
      shortLabel: 'ت.واتساب',
      subtitle: 'رسائل واتساب ومتابعة مراحل التصليح',
    },
    repairs: {
      label: 'التصليحات',
      shortLabel: 'التصليحات',
      subtitle: 'تسجيل ومتابعة تصليح ولحام النظارات',
    },
    archive: {
      label: 'أرشيف الطلبات',
      shortLabel: 'الأرشيف',
      subtitle: 'الطلبات المُسلّمة وسجل العملاء السابقين',
    },
    prices: {
      label: 'قائمة الأسعار',
      shortLabel: 'الأسعار',
      subtitle: 'أسعار الشمبرات والعدسات والخدمات',
    },
    stats: {
      label: 'الإحصائيات',
      shortLabel: 'الإحصائيات',
      subtitle: 'ملخص الإيرادات ونمو الطلبات الشهري',
    },
    'sync-status': {
      label: 'تشخيص وحالة المزامنة',
      shortLabel: 'المزامنة',
      subtitle: 'آخر مزامنة ناجحة، التعديلات المعلقة وسجل أخطاء Firestore',
    },
    'web-orders': {
      label: 'طلبات الموقع',
      shortLabel: 'طلبات الويب',
      subtitle: 'طلبات المتجر الإلكتروني',
    },
    'web-control': {
      label: 'إدارة الموقع',
      shortLabel: 'الموقع',
      subtitle: 'إدارة منتجات وربط المتجر الإلكتروني',
    },
  },
  en: {
    customers: { label: 'Customers', shortLabel: 'Customers', subtitle: 'Customer orders & Rx history' },
    orders: { label: 'Orders & WhatsApp', shortLabel: 'Orders', subtitle: 'Track stages & WhatsApp queue' },
    inventory: { label: 'Inventory', shortLabel: 'Stock', subtitle: 'Frames stock & low-stock alerts' },
    'lens-inventory': {
      label: 'Lens Inventory',
      shortLabel: 'Lenses',
      subtitle: 'Optical lenses matrix (SPH / CYL), barcode & audits',
    },
    'glasses-catalog': {
      label: 'Glasses Catalog',
      shortLabel: 'Catalog',
      subtitle: 'Visual glasses showcase & GitHub import',
    },
    reviews: {
      label: 'Reviews',
      shortLabel: 'Reviews',
      subtitle: 'Post-delivery ratings & adjustment requests',
    },
    settings: {
      label: 'Settings',
      shortLabel: 'Settings',
      subtitle: 'Language, smart tools, WhatsApp, referral & campaigns',
    },
    'repair-orders': {
      label: 'Repairs WhatsApp',
      shortLabel: 'Rep. WA',
      subtitle: 'Repair order status & WhatsApp queue',
    },
    repairs: {
      label: 'Repairs',
      shortLabel: 'Repairs',
      subtitle: 'Track glasses welding & repair jobs',
    },
    archive: {
      label: 'Order Archive',
      shortLabel: 'Archive',
      subtitle: 'Delivered orders & past customers',
    },
    prices: {
      label: 'Price List',
      shortLabel: 'Prices',
      subtitle: 'Frames, lenses & optical services pricing',
    },
    stats: {
      label: 'Analytics',
      shortLabel: 'Stats',
      subtitle: 'Revenue summary & monthly growth',
    },
    'sync-status': {
      label: 'Sync Status',
      shortLabel: 'Sync',
      subtitle: 'Cloud sync status, pending ops & Firestore logs',
    },
    'web-orders': {
      label: 'Web Orders',
      shortLabel: 'Web Orders',
      subtitle: 'Online storefront customer orders',
    },
    'web-control': {
      label: 'Web Storefront',
      shortLabel: 'Web Store',
      subtitle: 'Manage storefront products & sync',
    },
  },
};

const DICT = {
  ar: {
    brandSubtitle: 'إدارة محل البصريات',
    quickSearch: 'بحث سريع',
    quickSearchShortcut: 'Ctrl+K',
    qrDeliver: 'تسليم QR',
    more: 'المزيد',
    addCustomer: 'إضافة عميل',
    addRepair: 'إضافة تصليح',
    addPriceItem: 'إضافة صنف',
    toggleLanguageLabel: 'EN',
    toggleLanguageTitle: 'التبديل إلى اللغة الإنجليزية',
    loadingPage: 'جاري تحميل الصفحة...',
    close: 'إغلاق',
    cancel: 'إلغاء',
    save: 'حفظ',
    sendWhatsApp: 'إرسال واتساب',
    copy: 'نسخ',
    shareCard: 'كارت للمشاركة',
    allNavTitle: 'كل الأقسام والصفحات',
    pinnedLimitNote: 'العملاء والطلبات ثابتين — اختَر حتى 2 صفحة إضافية في الشريط',
    pinnedBadge: 'مثبت',
    settingsPageTitle: 'إعدادات المتجر والمزايا الذكية',
    settingsPageSubtitle:
      'تحكم كامل في لغة الواجهة، البحث السريع، تسليم QR، اقتراح العدسات، تنبيه الهاتف، تذكير الكشف، برنامج هات صاحبك، وحملات إرجاع العملاء.',
  },
  en: {
    brandSubtitle: 'Optical Store Suite',
    quickSearch: 'Quick Search',
    quickSearchShortcut: 'Ctrl+K',
    qrDeliver: 'QR Deliver',
    more: 'More',
    addCustomer: 'New Customer',
    addRepair: 'New Repair',
    addPriceItem: 'New Item',
    toggleLanguageLabel: 'عربي',
    toggleLanguageTitle: 'Switch UI to Arabic',
    loadingPage: 'Loading module...',
    close: 'Close',
    cancel: 'Cancel',
    save: 'Save',
    sendWhatsApp: 'Send WhatsApp',
    copy: 'Copy',
    shareCard: 'Share Card',
    allNavTitle: 'All Sections & Pages',
    pinnedLimitNote: 'Customers & Orders stay pinned — pick up to 2 extra tabs in the bar',
    pinnedBadge: 'Pinned',
    settingsPageTitle: 'Store Settings & Smart Features',
    settingsPageSubtitle:
      'Control UI language, Quick Search, One-Tap QR Delivery, Rx lens suggestions, phone validation, exam renewal reminders, Bring-a-Friend referrals, and win-back campaigns.',
  },
} as const;

export type UiTextKey = keyof typeof DICT.ar;

export function t(lang: UiLanguage | undefined, key: UiTextKey): string {
  const safeLang: UiLanguage = lang === 'en' ? 'en' : 'ar';
  return DICT[safeLang][key] || DICT.ar[key];
}
