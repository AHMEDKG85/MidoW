/**
 * Comprehensive Keyboard Shortcuts Registry, Matcher, Persistence & Event Bus
 * for Mido Optics (Operations App + Frame Inventory + Lens Inventory).
 *
 * Uses physical `KeyboardEvent.code` fallback so every shortcut works reliably
 * regardless of whether the OS keyboard layout is set to Arabic or English.
 */

export type ShortcutCategory =
  | 'nav'
  | 'actions'
  | 'system'
  | 'inventory_tabs'
  | 'inventory_actions'
  | 'lens_inventory';

export interface ShortcutDefinition {
  id: string;
  category: ShortcutCategory;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  defaultCombo: string;
  /** If true, fires even when focus is inside an input/textarea/select (only recommended for Ctrl/Meta/Alt/F-keys or Escape). */
  allowInInput?: boolean;
  /** Optional hint used by Settings UI to indicate non-nav actions or special behavior. */
  isModalSafe?: boolean;
}

export interface ShortcutOverride {
  combo?: string;
  enabled?: boolean;
}

export interface ShortcutPreferences {
  version: 1;
  globalEnabled: boolean;
  showToastOnTrigger: boolean;
  overrides: Record<string, ShortcutOverride>;
}

export interface ResolvedShortcut extends ShortcutDefinition {
  combo: string;
  enabled: boolean;
  isCustomized: boolean;
  conflictIds: string[];
}

export interface ShortcutEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  target?: unknown;
}

export const SHORTCUT_STORAGE_KEY = 'mido_keyboard_shortcuts_v1';
export const SHORTCUTS_CHANGED_EVENT = 'mido:shortcuts-changed';
export const SHORTCUT_ACTION_EVENT = 'mido:shortcut-action';

export const SHORTCUT_CATEGORY_META: Record<
  ShortcutCategory,
  { labelAr: string; labelEn: string }
> = {
  nav: { labelAr: 'التنقل الرئيسي', labelEn: 'Main Navigation' },
  actions: { labelAr: 'الإجراءات والنوافذ', labelEn: 'Quick Actions & Modals' },
  system: { labelAr: 'المظهر والنظام', labelEn: 'Appearance & System' },
  inventory_tabs: { labelAr: 'المخزون — الصفحات والتبويبات', labelEn: 'Inventory — Tabs' },
  inventory_actions: { labelAr: 'المخزون — الإجراءات السريعة', labelEn: 'Inventory — Actions' },
  lens_inventory: { labelAr: 'مخزن العدسات', labelEn: 'Lens Inventory' },
};

export const SHORTCUT_CATEGORY_ORDER: ShortcutCategory[] = [
  'nav',
  'actions',
  'system',
  'inventory_tabs',
  'inventory_actions',
  'lens_inventory',
];

/**
 * Every action across the entire application has its own customizable shortcut.
 * Default combos are carefully chosen to be 100% conflict-free and avoid
 * hijacking common browser/OS editing keys (Ctrl+C/V/X/Z/A/T/W/N/R/F/L).
 */
export const DEFAULT_SHORTCUTS: ShortcutDefinition[] = [
  // ───────── Main Navigation (11 pages) ─────────
  {
    id: 'nav.customers',
    category: 'nav',
    labelAr: 'صفحة العملاء',
    labelEn: 'Customers Page',
    descAr: 'الانتقال مباشرة إلى سجل العملاء والطلبات',
    descEn: 'Jump directly to Customers & orders list',
    defaultCombo: 'Alt+1',
    allowInInput: true,
  },
  {
    id: 'nav.orders',
    category: 'nav',
    labelAr: 'متابعة وواتساب',
    labelEn: 'Orders & WhatsApp',
    descAr: 'الانتقال إلى متابعة مراحل الطلبات ورسائل واتساب',
    descEn: 'Jump to Order tracking & WhatsApp dispatch',
    defaultCombo: 'Alt+2',
    allowInInput: true,
  },
  {
    id: 'nav.inventory',
    category: 'nav',
    labelAr: 'مخزون المحل (الشمبرات)',
    labelEn: 'Frame Inventory',
    descAr: 'الانتقال إلى إدارة مخزون النظارات والباركود',
    descEn: 'Jump to Frame Inventory & barcode manager',
    defaultCombo: 'Alt+3',
    allowInInput: true,
  },
  {
    id: 'nav.lens-inventory',
    category: 'nav',
    labelAr: 'مخزن العدسات',
    labelEn: 'Lens Inventory',
    descAr: 'الانتقال إلى مخزن العدسات البصرية (SPH / CYL)',
    descEn: 'Jump to Optical Lens Inventory (SPH / CYL)',
    defaultCombo: 'Alt+4',
    allowInInput: true,
  },
  {
    id: 'nav.repairs',
    category: 'nav',
    labelAr: 'صفحة التصليحات',
    labelEn: 'Repairs Page',
    descAr: 'الانتقال إلى سجل تصليح ولحام النظارات',
    descEn: 'Jump to eyewear repairs and welding log',
    defaultCombo: 'Alt+5',
    allowInInput: true,
  },
  {
    id: 'nav.repair-orders',
    category: 'nav',
    labelAr: 'واتساب التصليحات',
    labelEn: 'Repair WhatsApp',
    descAr: 'الانتقال إلى رسائل واتساب ومتابعة التصليحات',
    descEn: 'Jump to repair tracking WhatsApp messages',
    defaultCombo: 'Alt+6',
    allowInInput: true,
  },
  {
    id: 'nav.archive',
    category: 'nav',
    labelAr: 'أرشيف الطلبات',
    labelEn: 'Orders Archive',
    descAr: 'الانتقال إلى الطلبات المُسلّمة وسجل العملاء السابقين',
    descEn: 'Jump to delivered orders archive',
    defaultCombo: 'Alt+7',
    allowInInput: true,
  },
  {
    id: 'nav.prices',
    category: 'nav',
    labelAr: 'قائمة الأسعار',
    labelEn: 'Price List',
    descAr: 'الانتقال إلى أسعار الشمبرات والعدسات والخدمات',
    descEn: 'Jump to frames, lenses, and services price list',
    defaultCombo: 'Alt+8',
    allowInInput: true,
  },
  {
    id: 'nav.stats',
    category: 'nav',
    labelAr: 'الإحصائيات والتقارير',
    labelEn: 'Stats Dashboard',
    descAr: 'الانتقال إلى ملخص الإيرادات ونمو الطلبات',
    descEn: 'Jump to revenue summary & growth dashboard',
    defaultCombo: 'Alt+9',
    allowInInput: true,
  },
  {
    id: 'nav.sync-status',
    category: 'nav',
    labelAr: 'حالة وتشخيص المزامنة',
    labelEn: 'Sync Status',
    descAr: 'الانتقال إلى فحص المزامنة وسجل أخطاء Firestore',
    descEn: 'Jump to cloud sync diagnostics & error logs',
    defaultCombo: 'Alt+0',
    allowInInput: true,
  },
  {
    id: 'nav.settings',
    category: 'nav',
    labelAr: 'الإعدادات',
    labelEn: 'Settings Page',
    descAr: 'الانتقال إلى إعدادات المحل والاختصارات والقوالب',
    descEn: 'Jump to Shop Settings, shortcuts & templates',
    defaultCombo: 'Alt+,',
    allowInInput: true,
  },

  // ───────── Quick Actions & Modals ─────────
  {
    id: 'action.quickSearch',
    category: 'actions',
    labelAr: 'البحث السريع الشامل',
    labelEn: 'Global Quick Search',
    descAr: 'فتح نافذة البحث الفوري في العملاء والتصليحات والمخزون',
    descEn: 'Open instant search across customers, repairs & stock',
    defaultCombo: 'Ctrl+K',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'action.qrDeliver',
    category: 'actions',
    labelAr: 'التسليم السريع بـ QR',
    labelEn: 'Quick QR Deliver',
    descAr: 'فتح كاميرا/إدخال تسليم الطلبات بالباركود أو QR',
    descEn: 'Open quick QR/barcode order delivery modal',
    defaultCombo: 'Alt+Q',
    allowInInput: true,
  },
  {
    id: 'action.addCustomer',
    category: 'actions',
    labelAr: 'إضافة عميل / فاتورة جديدة',
    labelEn: 'Add New Customer',
    descAr: 'فتح نموذج إضافة عميل أو طلب نظارة جديد',
    descEn: 'Open new customer / glasses order modal',
    defaultCombo: 'Alt+N',
    allowInInput: true,
  },
  {
    id: 'action.addRepair',
    category: 'actions',
    labelAr: 'إضافة طلب تصليح جديد',
    labelEn: 'Add New Repair',
    descAr: 'فتح نموذج تسجيل تصليح أو لحام جديد',
    descEn: 'Open new repair order modal',
    defaultCombo: 'Alt+R',
    allowInInput: true,
  },
  {
    id: 'action.addPriceItem',
    category: 'actions',
    labelAr: 'إضافة صنف في قائمة الأسعار',
    labelEn: 'Add Price Item',
    descAr: 'فتح قائمة الأسعار وإظهار نموذج إضافة صنف جديد',
    descEn: 'Open Price List and toggle new item form',
    defaultCombo: 'Alt+P',
    allowInInput: true,
  },
  {
    id: 'action.toggleAssistant',
    category: 'actions',
    labelAr: 'فتح / إغلاق المساعد الذكي',
    labelEn: 'Toggle Assistant Panel',
    descAr: 'إظهار أو إخفاء نافذة المساعد العائمة',
    descEn: 'Open or close the floating assistant panel',
    defaultCombo: 'Alt+A',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'action.openFamilies',
    category: 'actions',
    labelAr: 'العائلات وملفات العملاء',
    labelEn: 'Families & Profiles Hub',
    descAr: 'فتح نافذة العائلات والملفات الشخصية للعملاء',
    descEn: 'Open customer families and profiles hub',
    defaultCombo: 'Alt+G',
    allowInInput: true,
  },
  {
    id: 'action.focusSearch',
    category: 'actions',
    labelAr: 'التركيز على خانة البحث',
    labelEn: 'Focus Page Search',
    descAr: 'نقل المؤشر مباشرة إلى مربع البحث في الصفحة الحالية',
    descEn: 'Move cursor into the search box on current page',
    defaultCombo: 'Alt+F',
    allowInInput: true,
  },
  {
    id: 'action.toggleMenu',
    category: 'actions',
    labelAr: 'فتح / إغلاق قائمة التنقل (المزيد)',
    labelEn: 'Toggle Navigation Menu',
    descAr: 'فتح أو إغلاق القائمة المنسدلة لجميع صفحات البرنامج',
    descEn: 'Open or close the More navigation drawer',
    defaultCombo: 'Alt+M',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'action.shortcutsGuide',
    category: 'actions',
    labelAr: 'دليل الاختصارات السريع',
    labelEn: 'Shortcuts Cheat Sheet',
    descAr: 'عرض نافذة بكل اختصارات لوحة المفاتيح النشطة',
    descEn: 'Show quick overlay listing all active shortcuts',
    defaultCombo: 'Ctrl+/',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'action.closeActive',
    category: 'actions',
    labelAr: 'إغلاق النافذة المفتوحة',
    labelEn: 'Close Active Modal / Overlay',
    descAr: 'إغلاق أي نافذة أو قائمة منبثقة حالية',
    descEn: 'Dismiss the currently open modal or overlay',
    defaultCombo: 'Escape',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'action.jumpShortcutsSettings',
    category: 'actions',
    labelAr: 'فتح إعدادات الاختصارات',
    labelEn: 'Open Shortcuts Settings',
    descAr: 'الانتقال مباشرة لقسم تعديل الاختصارات في الإعدادات',
    descEn: 'Jump directly to Keyboard Shortcuts in Settings',
    defaultCombo: 'Alt+/',
    allowInInput: true,
  },

  // ───────── Appearance & System ─────────
  {
    id: 'system.toggleTheme',
    category: 'system',
    labelAr: 'تبديل الوضع الليلي / النهاري',
    labelEn: 'Toggle Dark / Light Theme',
    descAr: 'التبديل الفوري بين المظهر الفاتح والداكن',
    descEn: 'Switch immediately between dark and light theme',
    defaultCombo: 'Alt+D',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'system.toggleLang',
    category: 'system',
    labelAr: 'تبديل اللغة (عربي / EN)',
    labelEn: 'Toggle Language (AR / EN)',
    descAr: 'تغيير لغة الواجهة واتجاهها فوراً',
    descEn: 'Switch interface language and direction',
    defaultCombo: 'Alt+L',
    allowInInput: true,
  },
  {
    id: 'system.syncNow',
    category: 'system',
    labelAr: 'مزامنة سحابية فورية',
    labelEn: 'Manual Cloud Sync',
    descAr: 'إرسال واستقبال التحديثات من السحابة فوراً',
    descEn: 'Trigger manual Firestore sync right away',
    defaultCombo: 'Alt+S',
    allowInInput: true,
  },
  {
    id: 'system.print',
    category: 'system',
    labelAr: 'طباعة الصفحة الحالية',
    labelEn: 'Print Current View',
    descAr: 'فتح مربع الطباعة للصفحة أو الفاتورة المفتوحة',
    descEn: 'Open browser print dialog for active view',
    defaultCombo: 'Alt+Shift+P',
    allowInInput: true,
    isModalSafe: true,
  },
  {
    id: 'system.openStandaloneInv',
    category: 'system',
    labelAr: 'فتح المخزون في نافذة مستقلة',
    labelEn: 'Open Standalone Inventory',
    descAr: 'الانتقال إلى بوابة المخزون المستقلة (/inventory)',
    descEn: 'Navigate to standalone inventory portal',
    defaultCombo: 'Alt+I',
    allowInInput: true,
  },
  {
    id: 'system.scrollTop',
    category: 'system',
    labelAr: 'الصعود لأعلى الصفحة',
    labelEn: 'Scroll to Top',
    descAr: 'التمرير السريع لبداية الصفحة الحالية',
    descEn: 'Smoothly scroll back to the top',
    defaultCombo: 'Alt+ArrowUp',
    allowInInput: true,
  },
  {
    id: 'system.scrollBottom',
    category: 'system',
    labelAr: 'النزول لأسفل الصفحة',
    labelEn: 'Scroll to Bottom',
    descAr: 'التمرير السريع لنهاية الصفحة الحالية',
    descEn: 'Smoothly scroll down to the bottom',
    defaultCombo: 'Alt+ArrowDown',
    allowInInput: true,
  },

  // ───────── Frame Inventory Tabs (13 tabs) ─────────
  {
    id: 'inv.tab.dashboard',
    category: 'inventory_tabs',
    labelAr: 'المخزون: لوحة التحكم',
    labelEn: 'Inventory: Dashboard',
    descAr: 'فتح الملخص وإحصائيات أرصدة الفروع',
    descEn: 'Open Inventory KPI dashboard',
    defaultCombo: 'Alt+Shift+1',
    allowInInput: true,
  },
  {
    id: 'inv.tab.products',
    category: 'inventory_tabs',
    labelAr: 'المخزون: المنتجات والألوان',
    labelEn: 'Inventory: Products & Colors',
    descAr: 'فتح قائمة الموديلات والألوان والباركود',
    descEn: 'Open models, colors & QR barcodes list',
    defaultCombo: 'Alt+Shift+2',
    allowInInput: true,
  },
  {
    id: 'inv.tab.branches',
    category: 'inventory_tabs',
    labelAr: 'المخزون: إدارة الفروع',
    labelEn: 'Inventory: Branches',
    descAr: 'فتح صفحة إدارة الفروع والمخازن',
    descEn: 'Open branches & locations manager',
    defaultCombo: 'Alt+Shift+3',
    allowInInput: true,
  },
  {
    id: 'inv.tab.categories',
    category: 'inventory_tabs',
    labelAr: 'المخزون: التصنيفات',
    labelEn: 'Inventory: Categories',
    descAr: 'فتح إدارة تصنيفات المنتجات',
    descEn: 'Open product categories manager',
    defaultCombo: 'Alt+Shift+4',
    allowInInput: true,
  },
  {
    id: 'inv.tab.movements',
    category: 'inventory_tabs',
    labelAr: 'المخزون: سجل الحركات',
    labelEn: 'Inventory: Movements',
    descAr: 'فتح حركات الشمبرات والعدسات ومراجعة الفواتير',
    descEn: 'Open frame/lens movements & invoice audit',
    defaultCombo: 'Alt+Shift+5',
    allowInInput: true,
  },
  {
    id: 'inv.tab.counting',
    category: 'inventory_tabs',
    labelAr: 'المخزون: الجرد الذكي',
    labelEn: 'Inventory: Counting',
    descAr: 'فتح جلسات الجرد الفعلي للمخزون',
    descEn: 'Open smart stock counting sessions',
    defaultCombo: 'Alt+Shift+6',
    allowInInput: true,
  },
  {
    id: 'inv.tab.labels',
    category: 'inventory_tabs',
    labelAr: 'المخزون: ملصقات QR',
    labelEn: 'Inventory: QR Labels',
    descAr: 'فتح تصميم وطباعة ملصقات QR',
    descEn: 'Open QR product labels studio',
    defaultCombo: 'Alt+Shift+7',
    allowInInput: true,
  },
  {
    id: 'inv.tab.eyewear_tags',
    category: 'inventory_tabs',
    labelAr: 'المخزون: تاجات النظارات',
    labelEn: 'Inventory: Eyewear Tags',
    descAr: 'فتح تصميم وطباعة تاجات النظارات A4',
    descEn: 'Open Eyewear Tags A4 studio',
    defaultCombo: 'Alt+Shift+8',
    allowInInput: true,
  },
  {
    id: 'inv.tab.excel',
    category: 'inventory_tabs',
    labelAr: 'المخزون: استيراد وتصدير Excel',
    labelEn: 'Inventory: Excel Import/Export',
    descAr: 'فتح صفحة ملفات الإكسل والقوالب',
    descEn: 'Open Excel import/export tools',
    defaultCombo: 'Alt+Shift+9',
    allowInInput: true,
  },
  {
    id: 'inv.tab.reports',
    category: 'inventory_tabs',
    labelAr: 'المخزون: التقارير الشاملة',
    labelEn: 'Inventory: Reports',
    descAr: 'فتح تقارير المخزون والمبيعات والنواقص',
    descEn: 'Open inventory analytics & reports',
    defaultCombo: 'Alt+Shift+0',
    allowInInput: true,
  },
  {
    id: 'inv.tab.trash',
    category: 'inventory_tabs',
    labelAr: 'المخزون: سلة المحذوفات',
    labelEn: 'Inventory: Trash',
    descAr: 'فتح العناصر والفروع المحذوفة مؤقتاً',
    descEn: 'Open soft-deleted items & branches trash',
    defaultCombo: 'Alt+Shift+T',
    allowInInput: true,
  },
  {
    id: 'inv.tab.backup',
    category: 'inventory_tabs',
    labelAr: 'المخزون: النسخ الاحتياطي',
    labelEn: 'Inventory: Backup',
    descAr: 'فتح إدارة النسخ الاحتياطية للمخزون',
    descEn: 'Open inventory backups & restore view',
    defaultCombo: 'Alt+Shift+B',
    allowInInput: true,
  },
  {
    id: 'inv.tab.settings',
    category: 'inventory_tabs',
    labelAr: 'المخزون: إعدادات المخزون',
    labelEn: 'Inventory: Settings',
    descAr: 'فتح إعدادات حد النواقص ومقاس الملصق الافتراضي',
    descEn: 'Open inventory settings & defaults',
    defaultCombo: 'Alt+Shift+S',
    allowInInput: true,
  },

  // ───────── Frame Inventory Actions ─────────
  {
    id: 'inv.action.addProduct',
    category: 'inventory_actions',
    labelAr: 'إضافة منتج / نظارة جديدة',
    labelEn: 'Add New Product / Model',
    descAr: 'فتح نافذة إضافة موديل وألوان وتوليد باركود',
    descEn: 'Open product creation modal with barcode generation',
    defaultCombo: 'Alt+Shift+N',
    allowInInput: true,
  },
  {
    id: 'inv.action.scanBarcode',
    category: 'inventory_actions',
    labelAr: 'فتح كاميرا مسح الباركود',
    labelEn: 'Scan Barcode Camera',
    descAr: 'تشغيل ماسح الباركود / QR بالكاميرا داخل المخزون',
    descEn: 'Open camera barcode/QR scanner in inventory',
    defaultCombo: 'Alt+Shift+C',
    allowInInput: true,
  },
  {
    id: 'inv.action.focusSearch',
    category: 'inventory_actions',
    labelAr: 'البحث داخل المخزون',
    labelEn: 'Focus Inventory Search',
    descAr: 'التركيز الفوري على مربع بحث المخزون',
    descEn: 'Focus the inventory instant search bar',
    defaultCombo: 'Alt+Shift+F',
    allowInInput: true,
  },
  {
    id: 'inv.action.allCategories',
    category: 'inventory_actions',
    labelAr: 'عرض كل التصنيفات',
    labelEn: 'Show All Categories',
    descAr: 'إلغاء فلتر التصنيف وعرض كل الموديلات',
    descEn: 'Reset category filter to All Categories',
    defaultCombo: 'Alt+Shift+A',
    allowInInput: true,
  },
  {
    id: 'inv.action.toggleLang',
    category: 'inventory_actions',
    labelAr: 'تبديل لغة المخزون',
    labelEn: 'Toggle Inventory Language',
    descAr: 'التبديل بين العربية والإنجليزية داخل بوابة المخزون',
    descEn: 'Toggle AR/EN inside Inventory workspace',
    defaultCombo: 'Alt+Shift+L',
    allowInInput: true,
  },

  // ───────── Lens Inventory Tabs & Actions ─────────
  {
    id: 'lens.tab.minus',
    category: 'lens_inventory',
    labelAr: 'العدسات: شيت السالب (Minus)',
    labelEn: 'Lenses: Minus Sheet',
    descAr: 'فتح مصفوفة العدسات السالبة SPH / CYL',
    descEn: 'Open minus lenses SPH / CYL matrix',
    defaultCombo: 'F1',
    allowInInput: true,
  },
  {
    id: 'lens.tab.plus',
    category: 'lens_inventory',
    labelAr: 'العدسات: شيت الموجب (Plus)',
    labelEn: 'Lenses: Plus Sheet',
    descAr: 'فتح مصفوفة العدسات الموجبة SPH / CYL',
    descEn: 'Open plus lenses SPH / CYL matrix',
    defaultCombo: 'F2',
    allowInInput: true,
  },
  {
    id: 'lens.tab.mix',
    category: 'lens_inventory',
    labelAr: 'العدسات: شيت الميكس (Mix)',
    labelEn: 'Lenses: Mix Sheet',
    descAr: 'فتح مصفوفة العدسات المختلطة Mix',
    descEn: 'Open mixed lenses matrix sheet',
    defaultCombo: 'F3',
    allowInInput: true,
  },
  {
    id: 'lens.tab.fin',
    category: 'lens_inventory',
    labelAr: 'العدسات: الخلصانة والنواقص',
    labelEn: 'Lenses: Finished & Low Stock',
    descAr: 'فتح قائمة العدسات الخلصانة وتنبيهات النواقص',
    descEn: 'Open out-of-stock and low-stock lenses list',
    defaultCombo: 'F4',
    allowInInput: true,
  },
  {
    id: 'lens.tab.search',
    category: 'lens_inventory',
    labelAr: 'العدسات: البحث والباركود',
    labelEn: 'Lenses: Search & Barcode',
    descAr: 'فتح البحث السريع في العدسات وربط الباركود',
    descEn: 'Open lens search & barcode linking tab',
    defaultCombo: 'F6',
    allowInInput: true,
  },
  {
    id: 'lens.tab.stats',
    category: 'lens_inventory',
    labelAr: 'العدسات: الإحصائيات الشهرية',
    labelEn: 'Lenses: Monthly Stats',
    descAr: 'فتح إحصائيات مبيعات وحركات العدسات',
    descEn: 'Open lens monthly movement statistics',
    defaultCombo: 'F7',
    allowInInput: true,
  },
  {
    id: 'lens.tab.audit',
    category: 'lens_inventory',
    labelAr: 'العدسات: جرد العدسات',
    labelEn: 'Lenses: Audit Session',
    descAr: 'فتح جلسات جرد مخزن العدسات',
    descEn: 'Open lens inventory audit tab',
    defaultCombo: 'F8',
    allowInInput: true,
  },
  {
    id: 'lens.tab.qr',
    category: 'lens_inventory',
    labelAr: 'العدسات: أكواد QR',
    labelEn: 'Lenses: QR Catalog',
    descAr: 'فتح كتالوج وطباعة أكواد QR للعدسات',
    descEn: 'Open lens QR codes catalog',
    defaultCombo: 'F9',
    allowInInput: true,
  },
  {
    id: 'lens.tab.cloud',
    category: 'lens_inventory',
    labelAr: 'العدسات: النسخ الاحتياطي والسحابة',
    labelEn: 'Lenses: Cloud & Backup',
    descAr: 'فتح إعدادات المزامنة والنسخ الاحتياطي للعدسات',
    descEn: 'Open lens cloud sync & JSON backup tab',
    defaultCombo: 'F10',
    allowInInput: true,
  },
  {
    id: 'lens.action.addSheet',
    category: 'lens_inventory',
    labelAr: 'العدسات: إضافة شيت جديد',
    labelEn: 'Lenses: Add Custom Sheet',
    descAr: 'فتح نافذة إنشاء نوع/شيت عدسات جديد',
    descEn: 'Open modal to create a custom lens sheet',
    defaultCombo: 'Alt+Shift+E',
    allowInInput: true,
  },
  {
    id: 'lens.action.syncNow',
    category: 'lens_inventory',
    labelAr: 'العدسات: مزامنة سحابية للعدسات',
    labelEn: 'Lenses: Sync Cloud Now',
    descAr: 'سحب أحدث أرصدة العدسات من السحابة',
    descEn: 'Pull latest lens inventory from cloud',
    defaultCombo: 'Alt+Shift+R',
    allowInInput: true,
  },
];

export const DEFAULT_SHORTCUT_MAP = new Map<string, ShortcutDefinition>(
  DEFAULT_SHORTCUTS.map((def) => [def.id, def])
);

export function createDefaultPreferences(): ShortcutPreferences {
  return {
    version: 1,
    globalEnabled: true,
    showToastOnTrigger: false,
    overrides: {},
  };
}

const MODIFIER_KEYS = new Set(['Control', 'Meta', 'Alt', 'Shift', 'OS']);

function codeToCanonicalKey(code: string | undefined): string | null {
  if (!code) return null;
  if (/^Key([A-Z])$/.test(code)) return code.slice(3);
  if (/^Digit([0-9])$/.test(code)) return code.slice(5);
  if (/^Numpad([0-9])$/.test(code)) return code.slice(6);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  const map: Record<string, string> = {
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
    Space: 'Space',
    Enter: 'Enter',
    NumpadEnter: 'Enter',
    Escape: 'Escape',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Tab: 'Tab',
    ArrowUp: 'ArrowUp',
    ArrowDown: 'ArrowDown',
    ArrowLeft: 'ArrowLeft',
    ArrowRight: 'ArrowRight',
    Home: 'Home',
    End: 'End',
    PageUp: 'PageUp',
    PageDown: 'PageDown',
  };
  return map[code] ?? null;
}

function keyToCanonicalKey(key: string): string {
  if (!key) return '';
  if (key === ' ') return 'Space';
  const low = key.toLowerCase();
  if (low === 'esc') return 'Escape';
  if (low === 'up') return 'ArrowUp';
  if (low === 'down') return 'ArrowDown';
  if (low === 'left') return 'ArrowLeft';
  if (low === 'right') return 'ArrowRight';
  if (key.length === 1) return key.toUpperCase();
  if (/^f([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
  const special = [
    'Escape',
    'Enter',
    'Space',
    'Tab',
    'Backspace',
    'Delete',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'Home',
    'End',
    'PageUp',
    'PageDown',
  ];
  const matched = special.find((s) => s.toLowerCase() === key.toLowerCase());
  return matched ?? key;
}

/**
 * Normalizes a combo string like "ctrl + shift + k" -> "Ctrl+Shift+K".
 * Returns empty string if invalid/empty.
 */
export function normalizeShortcutCombo(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const parts = trimmed
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';

  let ctrl = false;
  let alt = false;
  let shift = false;
  let mainKey = '';

  for (const part of parts) {
    const low = part.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmd' || low === 'meta' || low === 'mod') {
      ctrl = true;
    } else if (low === 'alt' || low === 'option') {
      alt = true;
    } else if (low === 'shift') {
      shift = true;
    } else {
      mainKey = keyToCanonicalKey(part);
    }
  }

  if (!mainKey) return '';
  const out: string[] = [];
  if (ctrl) out.push('Ctrl');
  if (alt) out.push('Alt');
  if (shift) out.push('Shift');
  out.push(mainKey);
  return out.join('+');
}

/**
 * Converts a live KeyboardEvent into a canonical shortcut combo string.
 * Returns null if only a modifier key was pressed.
 * Prefers `event.code` for letters/digits/punctuation so Arabic keyboard layout matches English combos.
 */
export function comboFromKeyboardEvent(event: ShortcutEventLike): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;
  const fromCode = codeToCanonicalKey(event.code);
  const mainKey = fromCode || keyToCanonicalKey(event.key);
  if (!mainKey || MODIFIER_KEYS.has(mainKey)) return null;

  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(mainKey);
  return parts.join('+');
}

export function formatShortcutCombo(combo: string, lang: 'ar' | 'en' = 'ar'): string {
  const norm = normalizeShortcutCombo(combo);
  if (!norm) return lang === 'en' ? 'Unassigned' : 'غير معيّن';
  return norm
    .replace(/\bArrowUp\b/g, '↑')
    .replace(/\bArrowDown\b/g, '↓')
    .replace(/\bArrowLeft\b/g, '←')
    .replace(/\bArrowRight\b/g, '→')
    .replace(/\bEscape\b/g, 'Esc')
    .replace(/\bDelete\b/g, 'Del')
    .replace(/\bSpace\b/g, lang === 'en' ? 'Space' : 'مسافة')
    .replace(/\+/g, ' + ');
}

export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (k: string) => string | null };
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function') {
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'textbox' || role === 'searchbox' || role === 'combobox') return true;
  }
  return false;
}

export function hasOpenDialogOverlay(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]'));
}

export function normalizePreferences(raw: unknown): ShortcutPreferences {
  const base = createDefaultPreferences();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const overrides: Record<string, ShortcutOverride> = {};
  if (obj.overrides && typeof obj.overrides === 'object') {
    for (const [id, val] of Object.entries(obj.overrides as Record<string, unknown>)) {
      if (!DEFAULT_SHORTCUT_MAP.has(id) || !val || typeof val !== 'object') continue;
      const entry = val as Record<string, unknown>;
      const nextEntry: ShortcutOverride = {};
      if (typeof entry.combo === 'string') {
        nextEntry.combo = normalizeShortcutCombo(entry.combo);
      }
      if (typeof entry.enabled === 'boolean') {
        nextEntry.enabled = entry.enabled;
      }
      if (Object.keys(nextEntry).length > 0) {
        overrides[id] = nextEntry;
      }
    }
  }

  return {
    version: 1,
    globalEnabled: typeof obj.globalEnabled === 'boolean' ? obj.globalEnabled : true,
    showToastOnTrigger:
      typeof obj.showToastOnTrigger === 'boolean' ? obj.showToastOnTrigger : false,
    overrides,
  };
}

export function resolveShortcuts(prefs: ShortcutPreferences): ResolvedShortcut[] {
  const list: ResolvedShortcut[] = DEFAULT_SHORTCUTS.map((def) => {
    const ov = prefs.overrides[def.id];
    const combo =
      ov && typeof ov.combo === 'string'
        ? normalizeShortcutCombo(ov.combo)
        : normalizeShortcutCombo(def.defaultCombo);
    const enabled = ov && typeof ov.enabled === 'boolean' ? ov.enabled : true;
    const isCustomized =
      combo !== normalizeShortcutCombo(def.defaultCombo) || enabled === false;
    return {
      ...def,
      combo,
      enabled,
      isCustomized,
      conflictIds: [],
    };
  });

  // Compute conflict map for enabled non-empty combos
  const byCombo = new Map<string, string[]>();
  for (const item of list) {
    if (!item.enabled || !item.combo) continue;
    const arr = byCombo.get(item.combo) || [];
    arr.push(item.id);
    byCombo.set(item.combo, arr);
  }
  for (const item of list) {
    if (!item.enabled || !item.combo) continue;
    const group = byCombo.get(item.combo);
    if (group && group.length > 1) {
      item.conflictIds = group.filter((id) => id !== item.id);
    }
  }

  return list;
}

export function findShortcutConflicts(prefs: ShortcutPreferences): Array<{
  combo: string;
  ids: string[];
}> {
  const resolved = resolveShortcuts(prefs);
  const byCombo = new Map<string, string[]>();
  for (const item of resolved) {
    if (!item.enabled || !item.combo) continue;
    const arr = byCombo.get(item.combo) || [];
    arr.push(item.id);
    byCombo.set(item.combo, arr);
  }
  const out: Array<{ combo: string; ids: string[] }> = [];
  for (const [combo, ids] of byCombo.entries()) {
    if (ids.length > 1) out.push({ combo, ids });
  }
  return out;
}

export function setShortcutBinding(
  prefs: ShortcutPreferences,
  id: string,
  combo: string
): ShortcutPreferences {
  const def = DEFAULT_SHORTCUT_MAP.get(id);
  if (!def) return prefs;
  const norm = normalizeShortcutCombo(combo);
  const defaultNorm = normalizeShortcutCombo(def.defaultCombo);
  const prev = prefs.overrides[id] || {};
  const nextOverrides = { ...prefs.overrides };

  const nextEntry: ShortcutOverride = { ...prev };
  if (norm === defaultNorm) {
    delete nextEntry.combo;
  } else {
    nextEntry.combo = norm;
  }

  if (Object.keys(nextEntry).length === 0) {
    delete nextOverrides[id];
  } else {
    nextOverrides[id] = nextEntry;
  }

  return { ...prefs, overrides: nextOverrides };
}

export function setShortcutEnabled(
  prefs: ShortcutPreferences,
  id: string,
  enabled: boolean
): ShortcutPreferences {
  if (!DEFAULT_SHORTCUT_MAP.has(id)) return prefs;
  const prev = prefs.overrides[id] || {};
  const nextOverrides = { ...prefs.overrides };
  const nextEntry: ShortcutOverride = { ...prev };

  if (enabled) {
    delete nextEntry.enabled;
  } else {
    nextEntry.enabled = false;
  }

  if (Object.keys(nextEntry).length === 0) {
    delete nextOverrides[id];
  } else {
    nextOverrides[id] = nextEntry;
  }

  return { ...prefs, overrides: nextOverrides };
}

export function resetShortcut(prefs: ShortcutPreferences, id: string): ShortcutPreferences {
  if (!(id in prefs.overrides)) return prefs;
  const nextOverrides = { ...prefs.overrides };
  delete nextOverrides[id];
  return { ...prefs, overrides: nextOverrides };
}

export function resetAllShortcuts(prefs: ShortcutPreferences): ShortcutPreferences {
  return {
    ...prefs,
    globalEnabled: true,
    overrides: {},
  };
}

export function matchShortcutEvent(
  event: ShortcutEventLike,
  prefs: ShortcutPreferences,
  options?: { isModalOpen?: boolean }
): ResolvedShortcut | null {
  if (!prefs.globalEnabled || event.repeat) return null;
  const combo = comboFromKeyboardEvent(event);
  if (!combo) return null;

  const editable = isEditableTarget(event.target);
  const hasInputSafeCombo =
    combo.includes('Ctrl+') ||
    combo.includes('Alt+') ||
    /^F([1-9]|1[0-2])$/.test(combo) ||
    combo === 'Escape';
  const resolved = resolveShortcuts(prefs);
  const modalOpen = Boolean(options?.isModalOpen);

  for (const item of resolved) {
    if (!item.enabled || !item.combo || item.combo !== combo) continue;
    if (editable && !(item.allowInInput && hasInputSafeCombo)) continue;
    if (modalOpen && !item.isModalSafe && item.combo !== 'Escape') continue;
    return item;
  }
  return null;
}

export function loadShortcutPreferences(): ShortcutPreferences {
  if (typeof window === 'undefined') return createDefaultPreferences();
  try {
    const raw = window.localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return createDefaultPreferences();
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return createDefaultPreferences();
  }
}

export function saveShortcutPreferences(prefs: ShortcutPreferences): void {
  if (typeof window === 'undefined') return;
  const normalized = normalizePreferences(prefs);
  try {
    window.localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(SHORTCUTS_CHANGED_EVENT, { detail: normalized }));
}

export function serializeShortcutsBackup(prefs: ShortcutPreferences): string {
  return JSON.stringify(
    {
      kind: 'mido-optics-shortcuts',
      exportedAt: new Date().toISOString(),
      preferences: normalizePreferences(prefs),
    },
    null,
    2
  );
}

export function parseShortcutsBackup(text: string): ShortcutPreferences | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (obj.kind === 'mido-optics-shortcuts' && obj.preferences) {
      return normalizePreferences(obj.preferences);
    }
    if (obj.version === 1 && obj.overrides) {
      return normalizePreferences(obj);
    }
    return null;
  } catch {
    return null;
  }
}

/* ───────── Cross-Component Shortcut Action Bus with Pending Queue ───────── */

const PENDING_ACTIONS_KEY = '__midoPendingShortcutActions';

type PendingEntry = { actionId: string; expiresAt: number };

function getPendingStore(): PendingEntry[] {
  if (typeof window === 'undefined') return [];
  const win = window as unknown as Record<string, unknown>;
  if (!Array.isArray(win[PENDING_ACTIONS_KEY])) {
    win[PENDING_ACTIONS_KEY] = [];
  }
  return win[PENDING_ACTIONS_KEY] as PendingEntry[];
}

export function dispatchShortcutAction(
  actionId: string,
  options?: { queueIfUnmounted?: boolean; ttlMs?: number }
): void {
  if (typeof window === 'undefined') return;
  if (options?.queueIfUnmounted) {
    const store = getPendingStore();
    store.push({ actionId, expiresAt: Date.now() + (options.ttlMs ?? 2500) });
  }
  window.dispatchEvent(new CustomEvent(SHORTCUT_ACTION_EVENT, { detail: { actionId } }));
}

export function consumePendingShortcutActions(prefix: string): string[] {
  if (typeof window === 'undefined') return [];
  const now = Date.now();
  const store = getPendingStore();
  const matched: string[] = [];
  const remaining: PendingEntry[] = [];
  for (const entry of store) {
    if (entry.expiresAt < now) continue;
    if (entry.actionId.startsWith(prefix)) {
      matched.push(entry.actionId);
    } else {
      remaining.push(entry);
    }
  }
  const win = window as unknown as Record<string, unknown>;
  win[PENDING_ACTIONS_KEY] = remaining;
  return matched;
}

export function subscribeShortcutActions(handler: (actionId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (evt: Event) => {
    const detail = (evt as CustomEvent<{ actionId?: string }>).detail;
    if (detail?.actionId) {
      handler(detail.actionId);
    }
  };
  window.addEventListener(SHORTCUT_ACTION_EVENT, listener);
  return () => window.removeEventListener(SHORTCUT_ACTION_EVENT, listener);
}

/**
 * Helper to focus the primary search input inside the current visible page.
 */
export function focusPrimarySearchInput(): boolean {
  if (typeof document === 'undefined') return false;
  const candidates = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      'main input[type="search"], main input[placeholder*="بحث"], main input[placeholder*="Search"], section input[type="search"]'
    )
  ).filter((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && !el.disabled;
  });
  const target = candidates[0];
  if (!target) return false;
  target.focus();
  target.select?.();
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return true;
}
