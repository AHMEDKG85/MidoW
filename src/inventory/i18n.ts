import { InvLanguage, InvMovementType } from './types';

export interface InvDictionary {
  brandName: string;
  portalTitle: string;
  portalSubtitle: string;
  backToOps: string;
  openStandalone: string;
  signInPrompt: string;
  localPreviewNotice: string;
  offlineMutationBlocked: string;
  onlineSynced: string;
  localMode: string;
  searchPlaceholder: string;
  scanBarcode: string;
  usbScannerReady: string;
  allBranchesLabel: string;
  activeBranchLabel: string;
  nav: {
    dashboard: string;
    products: string;
    branches: string;
    categories: string;
    movements: string;
    counting: string;
    labels: string;
    eyewear_tags: string;
    excel: string;
    github: string;
    reports: string;
    trash: string;
    backup: string;
    settings: string;
  };
  kpis: {
    totalModels: string;
    totalVariants: string;
    totalQty: string;
    outOfStock: string;
    lowStock: string;
  };
  quickActions: {
    addProduct: string;
    startCounting: string;
    searchProducts: string;
    viewReports: string;
    manageCategories: string;
  };
  sections: {
    lowStockAlerts: string;
    recentMovements: string;
    recentSales: string;
    recentAdditions: string;
    recentDeductions: string;
  };
  fields: {
    sku: string;
    modelName: string;
    brand: string;
    category: string;
    size: string;
    notes: string;
    attributes: string;
    colorName: string;
    qty: string;
    price: string;
    barcode: string;
    threshold: string;
    image: string;
    reason: string;
    supplier: string;
    date: string;
  };
  actions: {
    save: string;
    cancel: string;
    add: string;
    edit: string;
    delete: string;
    restore: string;
    permanentDelete: string;
    addVariant: string;
    addQty: string;
    deductQty: string;
    adjustQty: string;
    recordDamaged: string;
    recordMissing: string;
    transferQty: string;
    recordPurchase: string;
    printPdf: string;
    reprintLabels: string;
    downloadTemplate: string;
    exportExcel: string;
    importExcel: string;
    createBackup: string;
    restoreBackup: string;
    approveCount: string;
    cancelCount: string;
  };
  empty: {
    noProductsTitle: string;
    noProductsDesc: string;
    noMovements: string;
    noAlerts: string;
    noTrash: string;
    noBackups: string;
  };
}

const AR: InvDictionary = {
  brandName: 'MIDO OPTICS',
  portalTitle: 'نظام مخزون ميدو أوبتكس',
  portalSubtitle: 'إدارة الشمبرات والعدسات، الباركود، الجرد الذكي، والمزامنة الفورية مع الفواتير',
  backToOps: 'العودة لإدارة المحل',
  openStandalone: 'فتح موقع المخزون المستقل',
  signInPrompt: 'سجّل الدخول بحساب Google للمزامنة السحابية الفورية عبر الأجهزة',
  localPreviewNotice: 'وضع المعاينة المحلي: المزامنة السحابية تتفعل عند تسجيل الدخول بحساب Google الموثق',
  offlineMutationBlocked: 'تعديلات المخزون تتطلب الاتصال بالإنترنت لضمان دقة المعاملات ومنع التضارب.',
  onlineSynced: 'متصل ومتزامن سحابياً',
  localMode: 'تخزين محلي',
  searchPlaceholder: 'بحث فوري بالباركود أو SKU أو اسم الموديل أو الماركة أو اللون أو التصنيف...',
  scanBarcode: 'مسح بالكاميرا',
  usbScannerReady: 'ماسح USB جاهز',
  allBranchesLabel: 'كل الفروع (إجمالي مجمّع)',
  activeBranchLabel: 'الفرع النشط',
  nav: {
    dashboard: 'لوحة التحكم',
    products: 'المنتجات والألوان',
    branches: 'الفروع والمخازن',
    categories: 'التصنيفات',
    movements: 'حركات المخزون',
    counting: 'الجرد الذكي',
    labels: 'ملصقات الباركود',
    eyewear_tags: 'ملصقات النظارات',
    excel: 'إكسل استيراد/تصدير',
    github: 'استيراد GitHub',
    reports: 'التقارير',
    trash: 'سلة المحذوفات',
    backup: 'النسخ الاحتياطي',
    settings: 'الإعدادات',
  },
  kpis: {
    totalModels: 'إجمالي الموديلات',
    totalVariants: 'إجمالي الألوان',
    totalQty: 'إجمالي القطع',
    outOfStock: 'نفد من المخزون',
    lowStock: 'مخزون منخفض',
  },
  quickActions: {
    addProduct: 'إضافة منتج جديد',
    startCounting: 'بدء جرد جديد',
    searchProducts: 'بحث سريع',
    viewReports: 'عرض التقارير',
    manageCategories: 'إدارة التصنيفات',
  },
  sections: {
    lowStockAlerts: 'تنبيهات انخفاض ونفاد المخزون',
    recentMovements: 'أحدث حركات المخزون',
    recentSales: 'أحدث خصومات المبيعات',
    recentAdditions: 'أحدث الإضافات والتوريدات',
    recentDeductions: 'أحدث الخصومات والتوالف',
  },
  fields: {
    sku: 'كود الموديل (SKU)',
    modelName: 'اسم الموديل / المنتج',
    brand: 'الماركة / البراند',
    category: 'التصنيف',
    size: 'المقاس',
    notes: 'وصف / ملاحظات',
    attributes: 'خصائص إضافية (اختياري)',
    colorName: 'اسم اللون',
    qty: 'الكمية المتوفرة',
    price: 'سعر البيع (ج.م)',
    barcode: 'الباركود',
    threshold: 'حد التنبيه',
    image: 'صورة المنتج',
    reason: 'السبب / الملاحظة',
    supplier: 'المورد',
    date: 'التاريخ',
  },
  actions: {
    save: 'حفظ',
    cancel: 'إلغاء',
    add: 'إضافة',
    edit: 'تعديل',
    delete: 'نقل للسلة',
    restore: 'استعادة',
    permanentDelete: 'حذف نهائي',
    addVariant: 'إضافة لون آخر',
    addQty: 'إضافة كمية',
    deductQty: 'خصم كمية',
    adjustQty: 'تعديل يدوي',
    recordDamaged: 'تسجيل تالف',
    recordMissing: 'تسجيل مفقود',
    transferQty: 'تحويل بين الألوان',
    recordPurchase: 'تسجيل توريد كميات',
    printPdf: 'طباعة ملصقات PDF',
    reprintLabels: 'إعادة طباعة الملصقات',
    downloadTemplate: 'تحميل قالب Excel',
    exportExcel: 'تصدير إلى Excel',
    importExcel: 'استيراد من Excel',
    createBackup: 'إنشاء نسخة احتياطية الآن',
    restoreBackup: 'استعادة النسخة',
    approveCount: 'اعتماد الجرد وتطبيق الفروق',
    cancelCount: 'إلغاء الجرد',
  },
  empty: {
    noProductsTitle: 'لا توجد منتجات مسجلة في المخزون بعد',
    noProductsDesc: 'أضف أول موديل شمبر مع ألوانه ليتم توليد باركود تلقائي وملصقات PDF جاهزة للطباعة.',
    noMovements: 'لا توجد حركات مخزون مسجلة بعد',
    noAlerts: 'جميع الأصناف متوفرة أعلى من حد التنبيه',
    noTrash: 'سلة المحذوفات فارغة',
    noBackups: 'لا توجد نسخ احتياطية محفوظة بعد',
  },
};

const EN: InvDictionary = {
  brandName: 'MIDO OPTICS',
  portalTitle: 'MIDO OPTICS Inventory',
  portalSubtitle: 'Optical frames stock, Code 128 barcodes, smart counting & live invoice sync',
  backToOps: 'Back to Store Ops',
  openStandalone: 'Open Standalone Inventory',
  signInPrompt: 'Sign in with Google for real-time cloud synchronization across devices',
  localPreviewNotice: 'Local preview mode: Cloud sync activates after signing in with verified Google account',
  offlineMutationBlocked: 'Inventory stock changes require an active internet connection for transactional safety.',
  onlineSynced: 'Cloud Synced',
  localMode: 'Local Storage',
  searchPlaceholder: 'Instant search by barcode, SKU, model name, brand, color, or category...',
  scanBarcode: 'Camera Scan',
  usbScannerReady: 'USB Scanner Ready',
  allBranchesLabel: 'All Branches (Consolidated)',
  activeBranchLabel: 'Active Branch',
  nav: {
    dashboard: 'Dashboard',
    products: 'Products & Colors',
    branches: 'Branches',
    categories: 'Categories',
    movements: 'Movements',
    counting: 'Smart Counting',
    labels: 'Barcode Labels',
    eyewear_tags: 'Eyewear Tags',
    excel: 'Excel Import/Export',
    github: 'GitHub Import',
    reports: 'Reports',
    trash: 'Recycle Bin',
    backup: 'Backup & Recovery',
    settings: 'Settings',
  },
  kpis: {
    totalModels: 'Product Models',
    totalVariants: 'Color Variants',
    totalQty: 'Total Units',
    outOfStock: 'Out of Stock',
    lowStock: 'Low Stock',
  },
  quickActions: {
    addProduct: 'Add Product',
    startCounting: 'Start Counting',
    searchProducts: 'Search Products',
    viewReports: 'View Reports',
    manageCategories: 'Manage Categories',
  },
  sections: {
    lowStockAlerts: 'Low & Out-of-Stock Alerts',
    recentMovements: 'Recent Inventory Movements',
    recentSales: 'Recent Sales Deductions',
    recentAdditions: 'Recent Stock Additions',
    recentDeductions: 'Recent Deductions & Write-offs',
  },
  fields: {
    sku: 'SKU',
    modelName: 'Model / Product Name',
    brand: 'Brand',
    category: 'Category',
    size: 'Size',
    notes: 'Description / Notes',
    attributes: 'Extra Attributes (Optional)',
    colorName: 'Color Name',
    qty: 'Available Qty',
    price: 'Selling Price (EGP)',
    barcode: 'Barcode',
    threshold: 'Low-Stock Threshold',
    image: 'Product Image',
    reason: 'Reason / Note',
    supplier: 'Supplier',
    date: 'Date',
  },
  actions: {
    save: 'Save',
    cancel: 'Cancel',
    add: 'Add',
    edit: 'Edit',
    delete: 'Move to Trash',
    restore: 'Restore',
    permanentDelete: 'Delete Permanently',
    addVariant: 'Add Color Variant',
    addQty: 'Add Stock',
    deductQty: 'Deduct Stock',
    adjustQty: 'Manual Adjust',
    recordDamaged: 'Record Damaged',
    recordMissing: 'Record Missing',
    transferQty: 'Transfer Stock',
    recordPurchase: 'Record Purchase Qty',
    printPdf: 'Print Barcode PDF',
    reprintLabels: 'Reprint Labels',
    downloadTemplate: 'Download Excel Template',
    exportExcel: 'Export Excel',
    importExcel: 'Import Excel',
    createBackup: 'Create Backup Now',
    restoreBackup: 'Restore Backup',
    approveCount: 'Approve & Apply Differences',
    cancelCount: 'Cancel Count',
  },
  empty: {
    noProductsTitle: 'No products in inventory yet',
    noProductsDesc: 'Add your first frame model and color variants to generate unique Code 128 barcodes and printable PDFs.',
    noMovements: 'No inventory movements recorded yet',
    noAlerts: 'All variants are above their low-stock thresholds',
    noTrash: 'Recycle bin is empty',
    noBackups: 'No backups saved yet',
  },
};

export function getInvDict(lang: InvLanguage): InvDictionary {
  return lang === 'en' ? EN : AR;
}

export function getMovementTypeLabel(type: InvMovementType, lang: InvLanguage): string {
  const ar: Record<InvMovementType, string> = {
    opening: 'رصيد افتتاحي',
    purchase_in: 'توريد مشتريات',
    add: 'إضافة مخزون',
    deduct: 'خصم مخزون',
    adjust: 'تسوية يدوية',
    damaged: 'تالف',
    missing: 'مفقود',
    transfer_out: 'تحويل صادر',
    transfer_in: 'تحويل وارد',
    sale_out: 'صرف فاتورة بيع',
    sale_restore: 'استرجاع إلغاء بيع',
    count_adjust: 'تسوية جرد',
    restore_backup: 'استعادة نسخة',
  };
  const en: Record<InvMovementType, string> = {
    opening: 'Opening Stock',
    purchase_in: 'Purchase In',
    add: 'Stock Added',
    deduct: 'Stock Deducted',
    adjust: 'Manual Adjustment',
    damaged: 'Damaged',
    missing: 'Missing',
    transfer_out: 'Transfer Out',
    transfer_in: 'Transfer In',
    sale_out: 'Sale Deduction',
    sale_restore: 'Sale Cancelled Restore',
    count_adjust: 'Count Adjustment',
    restore_backup: 'Backup Restore',
  };
  return lang === 'en' ? en[type] : ar[type];
}

export function getSourceLabel(source: 'inventory_website' | 'mido_app', lang: InvLanguage): string {
  if (lang === 'en') {
    return source === 'inventory_website' ? 'Inventory Website' : 'MIDO OPTICS App';
  }
  return source === 'inventory_website' ? 'موقع المخزون' : 'تطبيق ميدو أوبتكس';
}
