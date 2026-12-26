import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  buildBusinessIntelligence,
  inspectEyeRxAvailability,
  searchLensInventoryCells,
} from './midoAiBi.ts';
import { buildAssistantContext } from './assistantContext.ts';
import {
  buildConfirmationSummary,
  executeMidoReadTool,
  isConfirmationRequiredAction,
  resolveRegisteredRoute,
  tryInstantLocalAssistantCommand,
} from './midoAiTools.ts';
import {
  createEmptyAssistantThreadState,
  createThreadInWorkspace,
  deleteThreadInWorkspace,
  loadMidoAiPreferences,
  saveMidoAiPreferences,
  type AssistantWorkspaceState,
} from './assistantStorage.ts';
import type {
  CustomerRecord,
  LensInventorySnapshot,
  RepairRecord,
} from '../types/optics';
import type { InvMovement, InvVariant } from '../inventory/types';

import { deriveTrackingCode } from './trackingSync.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

const SAMPLE_CUSTOMERS: CustomerRecord[] = [
  {
    id: 'cust_1',
    name: 'أحمد حسن',
    phone: '01011112222',
    frame: 'Ray-Ban Clubmaster',
    lens: 'Blue Cut B.N.',
    framePrice: 1200,
    lensPrice: 600,
    total: 1800,
    paid: 1000,
    photo: '',
    r: ['-1.25', '-0.50', '90'],
    l: ['-1.50', '-0.25', '85'],
    date: '2026-12-16',
    status: 2,
    hist: [1000, null],
    delivered: false,
    pickupDate: '2026-12-19',
    tok: 'alpha1111_tok',
  },
  {
    id: 'cust_2',
    name: 'سارة محمود',
    phone: '01033334444',
    frame: 'Ray-Ban Clubmaster',
    lens: 'PH.G Photo',
    framePrice: 1100,
    lensPrice: 500,
    total: 1600,
    paid: 1600,
    photo: '',
    r: ['+1.50', '', ''],
    l: ['+1.75', '', ''],
    date: '2026-11-10',
    status: 4,
    hist: [1000, 2000],
    delivered: true,
    pickupDate: '2026-11-14',
    tok: 'beta2222_tok',
  },
];

const SAMPLE_REPAIRS: RepairRecord[] = [
  {
    id: 'rep_1',
    name: 'كريم علي',
    phone: '01055556666',
    glassesType: 'تيتانيوم',
    weldingType: 'لحام ليزر',
    representativeName: 'ميدو',
    cost: 250,
    paid: 150,
    notes: '',
    date: '2026-12-15',
    status: 1,
    hist: [1000, 2000, null, null, null],
    delivered: false,
    pickupDate: '2026-12-17',
    tok: 'rtok_rep_101',
  },
];

const SAMPLE_VARIANTS: InvVariant[] = [
  {
    id: 'var_rb_1',
    ownerId: 'admin_1',
    modelId: 'mod_rb',
    modelName: 'Clubmaster',
    brand: 'Ray-Ban',
    sku: 'RB-3016',
    barcode: '10003016',
    categoryId: 'cat_sunglasses',
    colorName: 'أسود ذهبي',
    size: '51-21-145',
    price: 1850,
    qty: 1,
    lowStockThreshold: 2,
    status: 'active',
  },
  {
    id: 'var_slow_1',
    ownerId: 'admin_1',
    modelId: 'mod_slow',
    modelName: 'Classic Acetate 900',
    brand: 'Mido',
    sku: 'MD-900',
    barcode: '10000900',
    categoryId: 'cat_optical',
    colorName: 'هافان',
    size: '52-18-140',
    price: 600,
    qty: 9,
    lowStockThreshold: 2,
    status: 'active',
  },
];

const SAMPLE_MOVEMENTS: InvMovement[] = [
  {
    id: 'mov_1',
    ownerId: 'admin_1',
    variantId: 'var_rb_1',
    modelId: 'mod_rb',
    modelName: 'Clubmaster',
    sku: 'RB-3016',
    barcode: '10003016',
    colorName: 'أسود ذهبي',
    type: 'sale_out',
    delta: -1,
    qtyBefore: 2,
    qtyAfter: 1,
    reason: 'فاتورة أحمد حسن',
    source: 'mido_app',
    refType: 'sale',
    refId: 'cust_1',
    createdAtMs: Date.parse('2026-12-15T10:00:00Z'),
  },
];

const SAMPLE_LENS_INVENTORY: LensInventorySnapshot = {
  sheetOrder: ['bn_minus', 'phg_plus', 'mix_std'],
  sheets: {
    bn_minus: {
      id: 'bn_minus',
      name: 'B.N. Blue Cut Negative (-)',
      rows: ['1.25', '1.50'],
      cols: ['0.25', '0.50'],
      q: {
        '1.25|0.50': 5,
        '1.50|0.25': 1,
      },
    },
    phg_plus: {
      id: 'phg_plus',
      name: 'PH.G Photo Positive (+)',
      rows: ['1.50'],
      cols: ['plano'],
      q: {
        '1.50|plano': 4,
      },
    },
    mix_std: {
      id: 'mix_std',
      name: 'Mix Astigmatism (+/-)',
      rows: ['1.00'],
      cols: ['0.75'],
      q: {
        '1.00|0.75': 2,
      },
    },
  },
  lowThresholds: {
    bn_minus: 2,
    phg_plus: 2,
    mix_std: 2,
  },
  updatedAt: 5000,
  source: 'json',
};

test('midoAiBi: يحسب مؤشرات المبيعات اليومية والشهرية والأكثر مبيعاً والنواقص', () => {
  const bi = buildBusinessIntelligence({
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
    now: new Date('2026-12-16T12:00:00Z'),
  });

  assert.equal(bi.todayOrdersCount, 1);
  assert.equal(bi.todayRevenue, 1800);
  assert.equal(bi.thisMonthOrders, 1);
  assert.equal(bi.thisMonthRevenue, 1800);
  assert.equal(bi.prevMonthOrders, 1);
  assert.equal(bi.prevMonthRevenue, 1600);
  assert.equal(bi.monthGrowthPct, 13);
  assert.equal(bi.totalSales, 3400);
  assert.equal(bi.totalCollected, 2600);
  assert.equal(bi.totalRemaining, 800);
  assert.equal(bi.topSellingFrames[0]?.name, 'Ray-Ban Clubmaster');
  assert.equal(bi.topSellingFrames[0]?.count, 2);
  assert.equal(bi.lowStockFrames.length, 1);
  assert.equal(bi.lowStockFrames[0].id, 'var_rb_1');
  assert.equal(bi.slowMovingFrames.length, 1);
  assert.equal(bi.slowMovingFrames[0].id, 'var_slow_1');
  assert.ok(bi.lowStockLenses.some((l) => l.sheetId === 'bn_minus' && l.qty === 1));
  assert.ok(bi.reorderSuggestions.length >= 2);
});

test('midoAiBi: يبحث في العدسات الموجبة والسالبة وMix وB.N. وPH.G ويفحص العين اليمنى واليسرى', () => {
  const bnMinusMatches = searchLensInventoryCells(SAMPLE_LENS_INVENTORY, {
    query: 'B.N. -1.25 0.50',
  });
  assert.equal(bnMinusMatches.length, 1);
  assert.equal(bnMinusMatches[0].polarity, 'minus');
  assert.ok(bnMinusMatches[0].tags.includes('B.N.'));
  assert.equal(bnMinusMatches[0].qty, 5);

  const phgPlusMatches = searchLensInventoryCells(SAMPLE_LENS_INVENTORY, {
    query: 'PH.G positive +1.50',
  });
  assert.equal(phgPlusMatches.length, 1);
  assert.equal(phgPlusMatches[0].polarity, 'plus');
  assert.ok(phgPlusMatches[0].tags.includes('PH.G'));

  const mixMatches = searchLensInventoryCells(SAMPLE_LENS_INVENTORY, {
    query: 'mix',
  });
  assert.equal(mixMatches.length, 1);
  assert.equal(mixMatches[0].polarity, 'mix');

  const rxCheck = inspectEyeRxAvailability(
    SAMPLE_LENS_INVENTORY,
    ['-1.25', '-0.50', '90'],
    ['-1.50', '-0.25', '85'],
    'B.N.',
  );
  assert.equal(rxCheck.right.status, 'in-stock');
  assert.equal(rxCheck.left.status, 'low-stock');
});

test('midoAiTools: يسجل المسارات المسموحة فقط ويرفض المسارات غير المصرح بها', () => {
  assert.equal(resolveRegisteredRoute('customers'), 'customers');
  assert.equal(resolveRegisteredRoute('المخزون'), 'inventory');
  assert.equal(resolveRegisteredRoute('reports'), 'stats');
  assert.equal(resolveRegisteredRoute('web-orders'), null);
  assert.equal(resolveRegisteredRoute('eval(alert)'), null);
});

test('midoAiTools: ينفذ أدوات القراءة الحقيقية ويفرض ملخص التأكيد للعمليات الكتابية', () => {
  const lastRes = executeMidoReadTool({
    operation: 'get_last_customer',
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
  });
  assert.equal(lastRes.ok, true);
  assert.equal(lastRes.matchedRecordId, 'cust_1');
  assert.match(lastRes.summaryText, /أحمد حسن/);

  const invRes = executeMidoReadTool({
    operation: 'search_inventory',
    query: 'Ray-Ban',
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(invRes.ok, true);
  assert.match(invRes.summaryText, /Clubmaster/);

  const invoiceRes = executeMidoReadTool({
    operation: 'lookup_invoice',
    query: deriveTrackingCode(SAMPLE_CUSTOMERS[1]),
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(invoiceRes.ok, true);
  assert.equal(invoiceRes.matchedRecordId, 'cust_2');

  const mutationAction = {
    type: 'update_customer_phone' as const,
    autoExecute: false,
    requiresConfirmation: true,
    label: 'تحديث هاتف أحمد',
    recordId: 'cust_1',
    targetPage: '',
    nextStage: 0,
    payload: { name: 'أحمد حسن', phone: '01099998888' },
  };
  assert.equal(isConfirmationRequiredAction(mutationAction), true);
  const conf = buildConfirmationSummary(mutationAction, SAMPLE_CUSTOMERS, 'ar');
  assert.ok(conf.summaryLines.some((l) => l.value === '01099998888'));
});

test('assistantStorage: يدير تعدد المحادثات وإعدادات المساعد محلياً', () => {
  const storage = createMemoryStorage();
  (globalThis as { window?: unknown }).window = { localStorage: storage };

  const initialThread = createEmptyAssistantThreadState('thr_1', 'أول محادثة');
  const ws1: AssistantWorkspaceState = {
    activeThreadId: initialThread.id,
    threads: [initialThread],
  };
  const ws2 = createThreadInWorkspace(ws1, 'محادثة المخزون');
  assert.equal(ws2.threads.length, 2);
  assert.equal(ws2.threads[0].title, 'محادثة المخزون');

  const wsAfterDelete = deleteThreadInWorkspace(ws2, ws2.activeThreadId);
  assert.equal(wsAfterDelete.threads.length, 1);
  assert.equal(wsAfterDelete.activeThreadId, 'thr_1');

  saveMidoAiPreferences(
    {
      language: 'en',
      preferredModel: 'gemini-3.5-flash-lite',
      voiceName: 'Zephyr',
      allowWebSearch: false,
      autoSpeakReplies: true,
      dailyLimit: 120,
      minuteLimit: 12,
    },
    'uid_prefs',
  );
  const loadedPrefs = loadMidoAiPreferences('uid_prefs');
  assert.equal(loadedPrefs.language, 'en');
  assert.equal(loadedPrefs.preferredModel, 'gemini-3.5-flash-lite');
  assert.equal(loadedPrefs.voiceName, 'Zephyr');
  assert.equal(loadedPrefs.allowWebSearch, false);
  assert.equal(loadedPrefs.autoSpeakReplies, true);
  assert.equal(loadedPrefs.dailyLimit, 120);

  // Legacy 'auto' or unsupported language codes must normalize strictly to 'ar'
  saveMidoAiPreferences(
    {
      ...loadedPrefs,
      language: 'auto' as unknown as 'ar',
    },
    'uid_prefs_legacy',
  );
  assert.equal(loadMidoAiPreferences('uid_prefs_legacy').language, 'ar');

  saveMidoAiPreferences(
    {
      ...loadedPrefs,
      language: 'fr' as unknown as 'ar',
    },
    'uid_prefs_fr',
  );
  assert.equal(loadMidoAiPreferences('uid_prefs_fr').language, 'ar');
});

test('midoAiTools: ينفّذ أوامر التنقل والقراءة المباشرة محلياً ويتجاهل الأوامر المركبة', () => {
  const navInv = tryInstantLocalAssistantCommand('افتح صفحة المخزون', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(navInv);
  assert.equal(navInv.directNavigatePage, 'inventory');

  const navLensInv = tryInstantLocalAssistantCommand('افتح مخزن العدسات', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(navLensInv);
  assert.equal(navLensInv.directNavigatePage, 'lens-inventory');

  const lensSummaryCmd = tryInstantLocalAssistantCommand('مخزن العدسات', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
  });
  assert.ok(lensSummaryCmd);
  assert.equal(lensSummaryCmd.action.type, 'search_lenses');
  assert.match(lensSummaryCmd.reply, /ملخص صفحات مخزن العدسات/);

  const navOrders = tryInstantLocalAssistantCommand('افتح صفحة متابعة وواتساب الزباين', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(navOrders);
  assert.equal(navOrders.directNavigatePage, 'orders');

  const todayCustomers = [
    { ...SAMPLE_CUSTOMERS[0], date: new Date().toISOString().slice(0, 10) },
    ...SAMPLE_CUSTOMERS.slice(1),
  ];
  const todayInvoices = tryInstantLocalAssistantCommand('فواتير النهاردة', {
    customers: todayCustomers,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(todayInvoices);
  assert.equal(todayInvoices.action.type, 'get_today_invoices');
  assert.match(todayInvoices.reply, /أحمد حسن/);

  const compound = tryInstantLocalAssistantCommand('Open inventory and check Ray-Ban stock', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(compound, null);
});

test('midoAiBi: يبحث في المفاتيح ذات الإشارة وplano ومعامل الانكسار 1.56 وتعدد الأقطاب', () => {
  const customSnap = {
    ...SAMPLE_LENS_INVENTORY,
    sheetOrder: [...SAMPLE_LENS_INVENTORY.sheetOrder, 'sheet_156'],
    sheets: {
      ...SAMPLE_LENS_INVENTORY.sheets,
      sheet_156: {
        id: 'sheet_156',
        name: '1.56 Blue Cut (-)',
        rows: ['plano', '1.25'],
        cols: ['plano', '0.50'],
        q: { '-1.25|-0.50': 7, '0.00|0.00': 4 },
      },
    },
    lowThresholds: { ...SAMPLE_LENS_INVENTORY.lowThresholds, sheet_156: 2 },
  };

  const idxMatches = searchLensInventoryCells(customSnap, { query: '1.56 -1.25 -0.50' });
  assert.equal(idxMatches.length, 1);
  assert.equal(idxMatches[0].sheetId, 'sheet_156');
  assert.equal(idxMatches[0].qty, 7);

  const planoMatches = searchLensInventoryCells(customSnap, { query: '1.56 plano' });
  assert.equal(planoMatches.length, 1);
  assert.equal(planoMatches[0].qty, 4);

  const multiPol = searchLensInventoryCells(customSnap, { query: 'سالب -1.25 و Mix' });
  assert.ok(multiPol.some((m) => m.polarity === 'minus'));
});

test('assistantContext: يقلّص السياق غير المرتبط ويركّز على العميل المطلوب ويكشف مخزن العدسات عند السؤال عنه', () => {
  const focused = buildAssistantContext('Mido Optics', SAMPLE_CUSTOMERS, SAMPLE_REPAIRS, {
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
    query: 'أحمد حسن',
    compact: true,
  });
  assert.match(focused, /أحمد حسن/);
  assert.equal(focused.includes('كريم علي'), false);
  assert.equal(focused.includes('مخزون العدسات'), false);

  const lensFocused = buildAssistantContext('Mido Optics', SAMPLE_CUSTOMERS, SAMPLE_REPAIRS, {
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
    query: 'عندنا عدسات -1.25؟',
  });
  assert.match(lensFocused, /مخزون العدسات/);
  assert.match(lensFocused, /عدسات متوفرة في مخزن العدسات/);
  assert.match(lensFocused, /1\.25/);

  const broad = buildAssistantContext('Mido Optics', SAMPLE_CUSTOMERS, SAMPLE_REPAIRS, {
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
  });
  assert.match(broad, /كريم علي/);
  assert.match(broad, /مخزون العدسات/);
});

test('assistantStorage & assistantContext: يحفظ speedMode ويضغط السياق في الوضع السريع عند كثرة الطلبات', () => {
  const storage = createMemoryStorage();
  (globalThis as { window?: unknown }).window = { localStorage: storage };

  const defaults = loadMidoAiPreferences('speed-test-user');
  assert.equal(defaults.speedMode, 'fast');

  saveMidoAiPreferences({ ...defaults, speedMode: 'balanced' }, 'speed-test-user');
  const reloaded = loadMidoAiPreferences('speed-test-user');
  assert.equal(reloaded.speedMode, 'balanced');

  const manyCustomers: CustomerRecord[] = Array.from({ length: 24 }, (_, idx) => ({
    ...SAMPLE_CUSTOMERS[0],
    id: `cust_bulk_${idx + 1}`,
    name: `عميل رقم ${idx + 1}`,
    phone: `0100000${String(idx + 1).padStart(4, '0')}`,
    pickupDate: `2026-12-${String(idx + 1).padStart(2, '0')}`,
    delivered: false,
  }));

  const fastCtx = buildAssistantContext('Mido Optics', manyCustomers, SAMPLE_REPAIRS, {
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
    query: 'حالة طلب عميل رقم 1',
    speedMode: 'fast',
  });
  const balancedCtx = buildAssistantContext('Mido Optics', manyCustomers, SAMPLE_REPAIRS, {
    variants: SAMPLE_VARIANTS,
    movements: SAMPLE_MOVEMENTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
    query: 'حالة طلب عميل رقم 1',
    speedMode: 'balanced',
  });

  assert.ok(fastCtx.length < balancedCtx.length);
  assert.equal(fastCtx.includes('عميل رقم 23 |'), false);
  assert.equal(balancedCtx.includes('عميل رقم 23 |'), true);
});

test('midoAiTools: يجيب على بحث العميل والمخزون والعدسات والفاتورة محلياً في 0ms بدون استدعاء الخادم', () => {
  const custSearch = tryInstantLocalAssistantCommand('ابحث عن العميل أحمد', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(custSearch);
  assert.equal(custSearch.action.type, 'search_customers');
  assert.match(custSearch.reply, /أحمد حسن/);

  const invSearch = tryInstantLocalAssistantCommand('ابحث في المخزون عن Ray-Ban', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(invSearch);
  assert.equal(invSearch.action.type, 'search_inventory');
  assert.match(invSearch.reply, /Clubmaster/);

  const lensSearch = tryInstantLocalAssistantCommand('عندنا عدسات -1.25؟', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
    lensInventory: SAMPLE_LENS_INVENTORY,
  });
  assert.ok(lensSearch);
  assert.equal(lensSearch.action.type, 'search_lenses');
  assert.match(lensSearch.reply, /1\.25/);

  const invLookup = tryInstantLocalAssistantCommand('فاتورة العميل سارة', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(invLookup);
  assert.equal(invLookup.action.type, 'lookup_invoice');
  assert.match(invLookup.reply, /سارة محمود/);

  const analyticalQuery = tryInstantLocalAssistantCommand('ابحث عن العميل أحمد وحلل مشترياته', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(analyticalQuery, null);

  const lastRepair = tryInstantLocalAssistantCommand('آخر تصليح', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(lastRepair);
  assert.equal(lastRepair.action.targetPage, 'repairs');
  assert.match(lastRepair.reply, /كريم علي/);

  const activeRepairs = tryInstantLocalAssistantCommand('التصليحات النشطة', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.ok(activeRepairs);
  assert.equal(activeRepairs.action.targetPage, 'repairs');
  assert.match(activeRepairs.reply, /التصليحات النشطة \(1\)/);
  assert.match(activeRepairs.reply, /كريم علي/);
});

test('midoAiTools: full-app permissions enforce confirmation gate, read tools, reviews route, and instant commands', () => {
  const newMutations = [
    'update_customer',
    'delete_customer',
    'restore_customer_order',
    'update_inventory_product',
    'adjust_inventory_stock',
    'delete_inventory_product',
    'add_inventory_branch',
    'delete_inventory_branch',
    'add_inventory_category',
    'adjust_lens_stock',
    'update_repair',
    'delete_repair',
    'restore_repair_order',
    'update_price_item',
    'delete_price_item',
    'update_settings',
  ] as const;

  for (const type of newMutations) {
    assert.equal(
      isConfirmationRequiredAction({
        type,
        autoExecute: false,
        label: type,
        recordId: 'r1',
        targetPage: '',
        nextStage: 0,
      }),
      true,
      `Mutation ${type} must require confirmation`,
    );
  }

  assert.equal(resolveRegisteredRoute('lens-inventory'), 'lens-inventory');
  assert.equal(resolveRegisteredRoute('الإعدادات'), 'settings');

  const delCust = buildConfirmationSummary(
    {
      type: 'delete_customer',
      autoExecute: false,
      requiresConfirmation: true,
      label: 'حذف فاتورة أحمد',
      recordId: 'cust_1',
      targetPage: '',
      nextStage: 0,
    },
    SAMPLE_CUSTOMERS,
    'ar',
  );
  assert.ok(delCust.summaryLines.some((l) => l.value.includes('أحمد')));

  const lensAdj = buildConfirmationSummary(
    {
      type: 'adjust_lens_stock',
      autoExecute: false,
      requiresConfirmation: true,
      label: 'تعديل رصيد عدسة',
      recordId: '',
      targetPage: '',
      nextStage: 0,
      payload: { sheetName: 'B.N.', sph: '-1.25', cyl: '-0.50', delta: 4 },
    },
    SAMPLE_CUSTOMERS,
    'ar',
  );
  assert.ok(lensAdj.summaryLines.some((l) => l.value.includes('-1.25')));
  assert.ok(lensAdj.summaryLines.some((l) => l.value.includes('+4')));

  const repairRes = executeMidoReadTool({
    operation: 'search_repairs',
    query: 'كريم',
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(repairRes.ok, true);
  assert.match(repairRes.summaryText, /كريم علي/);

  const priceRes = executeMidoReadTool({
    operation: 'search_prices',
    query: 'بلوكت',
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    priceItems: [
      { id: 'p1', name: 'عدسة بلوكت', category: 'lens', price: 450, notes: 'أصلي', createdAtMs: 1, updatedAtMs: 1 },
    ],
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(priceRes.ok, true);
  assert.match(priceRes.summaryText, /450/);

  const branchRes = executeMidoReadTool({
    operation: 'list_branches',
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
    branches: [
      { id: 'b1', ownerId: 'admin', code: 'MAIN', name: 'Main Branch', nameAr: 'الفرع الرئيسي', isDefault: true, sortOrder: 0, status: 'active' },
    ],
    categories: [
      { id: 'c1', ownerId: 'admin', name: 'TR', nameAr: 'TR', slug: 'tr', isDefault: false, sortOrder: 0, status: 'active' },
    ],
  });
  assert.equal(branchRes.ok, true);
  assert.match(branchRes.summaryText, /الفرع الرئيسي/);

  const themeCmd = tryInstantLocalAssistantCommand('فعل الوضع الليلي', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(themeCmd?.systemAction, 'toggle_theme');
  assert.equal(themeCmd?.action.payload?.theme, 'dark');

  const syncCmd = tryInstantLocalAssistantCommand('اعمل مزامنة فورية', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(syncCmd?.systemAction, 'trigger_cloud_sync');

  const qrCmd = tryInstantLocalAssistantCommand('افتح التسليم السريع', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(qrCmd?.openModal, 'qr_deliver');

  const shortcutsCmd = tryInstantLocalAssistantCommand('دليل الاختصارات', {
    customers: SAMPLE_CUSTOMERS,
    repairs: SAMPLE_REPAIRS,
    variants: SAMPLE_VARIANTS,
  });
  assert.equal(shortcutsCmd?.openModal, 'shortcuts_guide');
});



