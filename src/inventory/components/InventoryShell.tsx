import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Building2,
  Camera,
  ClipboardCheck,
  ExternalLink,
  FileSpreadsheet,
  FolderCog,
  FolderGit2,
  Glasses,
  History,
  Languages,
  LayoutDashboard,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { InventoryStore } from '../hooks/useInventoryStore';
import { getInvDict } from '../i18n';
import { getBranchDisplayName } from '../lib/branches';
import { ALL_BRANCHES_ID, InvModel, InvSectionTab, InvVariant } from '../types';
import { CustomerRecord, LensInventorySnapshot } from '../../types/optics';
import { LensMovementRecord, LensOrderLedgerEntry } from '../../utils/lensOrders';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BranchesView } from './BranchesView';
import { CategoriesView } from './CategoriesView';
import { CountingView } from './CountingView';
import { DashboardView } from './DashboardView';
import { ExcelView } from './ExcelView';
import { GitHubImportView } from './GitHubImportView';
import { LabelsView } from './LabelsView';
import { MovementsView } from './MovementsView';
import { ProductFormModal } from './ProductFormModal';
import { ProductsView } from './ProductsView';
import { ReportsView } from './ReportsView';
import { BackupView, SettingsView, TrashView } from './TrashBackupSettingsViews';
import { attachLens } from '../../components/lensEffect';

interface InventoryShellProps {
  store: InventoryStore;
  mode: 'standalone' | 'embedded';
  customers?: CustomerRecord[];
  lensInventory?: LensInventorySnapshot | null;
  lensLedgers?: Record<string, LensOrderLedgerEntry>;
  lensMovements?: LensMovementRecord[];
  onConfirmHistoricalDeduction?: (
    customerId: string
  ) => Promise<{ ok: boolean; message: string }>;
  onToast: (msg: string) => void;
}

export const InventoryShell: React.FC<InventoryShellProps> = ({
  store,
  mode,
  customers = [],
  lensInventory = null,
  lensLedgers = {},
  lensMovements = [],
  onConfirmHistoricalDeduction,
  onToast,
}) => {
  const lang = store.settings.language;
  const dict = getInvDict(lang);

  const [activeTab, setActiveTab] = useState<InvSectionTab>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<InvModel | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [recentlyCreatedVariants, setRecentlyCreatedVariants] = useState<InvVariant[]>([]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const navThumbRef = useRef<HTMLSpanElement | null>(null);
  const navBtnRefs = useRef<Partial<Record<InvSectionTab, HTMLButtonElement | null>>>({});
  const prevNavTabRef = useRef<InvSectionTab>(activeTab);
  const pressTimerRef = useRef<number | null>(null);
  const [thumbRect, setThumbRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measureNavThumb = useCallback(() => {
    const nav = navRef.current;
    const btn = navBtnRefs.current[activeTab];
    if (!nav || !btn) return;
    if (btn.offsetParent === nav) {
      setThumbRect({
        left: btn.offsetLeft,
        top: btn.offsetTop,
        width: btn.offsetWidth,
        height: btn.offsetHeight,
      });
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setThumbRect({
      left: btnRect.left - navRect.left + nav.scrollLeft,
      top: btnRect.top - navRect.top + nav.scrollTop,
      width: btnRect.width,
      height: btnRect.height,
    });
  }, [activeTab]);

  useEffect(() => {
    return navThumbRef.current ? attachLens(navThumbRef.current) : undefined;
  }, []);

  useLayoutEffect(() => {
    measureNavThumb();
  }, [measureNavThumb, lang, store.lowStockAlerts.length]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureNavThumb())
        : null;
    ro?.observe(nav);
    window.addEventListener('resize', measureNavThumb);
    document.fonts?.ready?.then(() => measureNavThumb()).catch(() => {});
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureNavThumb);
    };
  }, [measureNavThumb]);

  useEffect(() => {
    const btn = navBtnRefs.current[activeTab];
    const thumb = navThumbRef.current;
    const changed = prevNavTabRef.current !== activeTab;
    prevNavTabRef.current = activeTab;
    if (!changed) return;
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    if (!thumb) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    thumb.classList.add('is-lens');
    const anim = thumb.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.22, 1.32)', offset: 0.3 },
        { transform: 'scale(.96, .98)', offset: 0.78 },
        { transform: 'scale(1)' },
      ],
      { duration: 520, easing: 'ease-out' },
    );
    anim.onfinish = () => thumb.classList.remove('is-lens');
    return () => {
      anim.cancel();
      thumb.classList.remove('is-lens');
    };
  }, [activeTab]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
      }
    };
  }, []);

  const totalQty = store.activeBranchVariants.reduce((sum, v) => sum + v.qty, 0);
  const outOfStockCount = store.activeBranchVariants.filter((v) => v.qty <= 0).length;

  // Global USB barcode scanner wedge listener when focus isn't inside an input/textarea/select
  useEffect(() => {
    let buffer = '';
    let lastKeyAt = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const now = Date.now();
      if (now - lastKeyAt > 90) {
        buffer = '';
      }
      lastKeyAt = now;

      if (e.key === 'Enter' && buffer.length >= 4) {
        const scanned = buffer.trim().toUpperCase();
        buffer = '';
        setSearchQuery(scanned);
        setActiveTab('products');
        onToast(`${lang === 'en' ? 'Scanned' : 'تم مسح الباركود'}: ${scanned}`);
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lang, onToast]);

  const navTabs: Array<{
    id: InvSectionTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'dashboard', label: dict.nav.dashboard, icon: LayoutDashboard },
    {
      id: 'products',
      label: dict.nav.products,
      icon: Glasses,
      badge: store.lowStockAlerts.length > 0 ? store.lowStockAlerts.length : undefined,
    },
    { id: 'branches', label: dict.nav.branches, icon: Building2 },
    { id: 'categories', label: dict.nav.categories, icon: FolderCog },
    { id: 'movements', label: dict.nav.movements, icon: History },
    { id: 'counting', label: dict.nav.counting, icon: ClipboardCheck },
    { id: 'labels', label: dict.nav.labels, icon: Printer },
    { id: 'excel', label: dict.nav.excel, icon: FileSpreadsheet },
    { id: 'github', label: dict.nav.github, icon: FolderGit2 },
    { id: 'reports', label: dict.nav.reports, icon: BarChart3 },
    { id: 'trash', label: dict.nav.trash, icon: Archive },
    { id: 'backup', label: dict.nav.backup, icon: ShieldCheck },
    { id: 'settings', label: dict.nav.settings, icon: Settings },
  ];

  const handleOpenAddProduct = () => {
    setEditingModel(null);
    setProductModalOpen(true);
  };

  const handleBarcodeDetected = (code: string) => {
    setScannerOpen(false);
    setSearchQuery(code);
    setActiveTab('products');
    onToast(`${lang === 'en' ? 'Barcode' : 'باركود'}: ${code}`);
  };

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="space-y-4">
      {/* Top Status & Search Strip */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Glasses className="w-5 h-5 text-[#c9a24b] shrink-0" />
              <span>{dict.portalTitle}</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {dict.portalSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Branch Switcher */}
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#c9a24b]/45 bg-[#fbf6ea] dark:bg-[#0d1722] px-2.5 min-h-[34px]">
              <Building2 className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
              <select
                aria-label={dict.activeBranchLabel}
                value={store.activeBranchId}
                onChange={(e) => store.setActiveBranchId(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] focus:outline-none cursor-pointer py-1"
              >
                <option value={ALL_BRANCHES_ID}>{dict.allBranchesLabel}</option>
                {store.activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    [{b.code}] {getBranchDisplayName(b, lang)}
                  </option>
                ))}
              </select>
            </div>

            {/* Sync Status */}
            <div
              className={`min-h-[34px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
                !store.isOnline && store.isCloudActive
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  : store.isCloudActive
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-200 dark:border-amber-800 bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
              }`}
            >
              {store.isOnline ? (
                <Wifi className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {!store.isOnline && store.isCloudActive
                  ? lang === 'en'
                    ? 'Offline'
                    : 'غير متصل'
                  : store.isCloudActive
                  ? dict.onlineSynced
                  : dict.localMode}
              </span>
              <span className="opacity-75 font-mono-num text-[10px]">
                · {new Date(store.lastSyncedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>

            {/* Language Toggle */}
            <button
              type="button"
              onClick={() =>
                void store.updateSettings({ language: lang === 'ar' ? 'en' : 'ar' })
              }
              className="min-h-[34px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
            >
              <Languages className="w-3.5 h-3.5 text-[#c9a24b]" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            {mode === 'embedded' && (
              <a
                href="/inventory"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[34px] px-3 rounded-xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{dict.openStandalone}</span>
              </a>
            )}
          </div>
        </div>

        {/* Local Preview Notice or Offline Warning */}
        {!store.isCloudActive && (
          <p className="text-xs rounded-xl border border-amber-200 dark:border-amber-800/70 bg-[#fbf6ea] dark:bg-[#1a2936] text-[#8f6c1e] dark:text-[#e8cf8b] px-3 py-2">
            {dict.localPreviewNotice}
          </p>
        )}

        {store.isCloudActive && !store.isOnline && (
          <p className="text-xs rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-3 py-2 flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{dict.offlineMutationBlocked}</span>
          </p>
        )}

        {/* Unified Instant Search + Camera Scan */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#c9a24b] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value.trim() && activeTab === 'dashboard') {
                  setActiveTab('products');
                }
              }}
              placeholder={dict.searchPlaceholder}
              aria-label={dict.searchPlaceholder}
              className="w-full min-h-[42px] pr-10 pl-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/60 dark:bg-[#0d1722] text-xs sm:text-sm focus:outline-none focus:border-[#c9a24b]"
            />
          </div>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
          >
            <Camera className="w-4 h-4" />
            <span>{dict.scanBarcode}</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <nav
          ref={navRef}
          aria-label={lang === 'en' ? 'Inventory Navigation' : 'أقسام المخزون'}
          className="lg-inv-nav flex items-center gap-0.5 overflow-x-auto mt-1"
          onPointerDown={(e) => {
            if (!(e.target as HTMLElement).closest('button')) return;
            const thumb = navThumbRef.current;
            if (!thumb || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            if (pressTimerRef.current !== null) {
              window.clearTimeout(pressTimerRef.current);
              pressTimerRef.current = null;
            }
            thumb.classList.add('is-lens', 'is-pressed');
          }}
          onPointerUp={() => {
            const thumb = navThumbRef.current;
            if (!thumb) return;
            thumb.classList.remove('is-pressed');
            pressTimerRef.current = window.setTimeout(() => {
              thumb.classList.remove('is-lens');
              pressTimerRef.current = null;
            }, 220);
          }}
          onPointerCancel={() => {
            if (pressTimerRef.current !== null) {
              window.clearTimeout(pressTimerRef.current);
              pressTimerRef.current = null;
            }
            navThumbRef.current?.classList.remove('is-pressed', 'is-lens');
          }}
        >
          <span
            ref={navThumbRef}
            aria-hidden="true"
            data-liquid-thumb="true"
            className="lg-inv-thumb"
            style={
              thumbRect
                ? {
                    left: thumbRect.left,
                    top: thumbRect.top,
                    width: thumbRect.width,
                    height: thumbRect.height,
                  }
                : { opacity: 0 }
            }
          />
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  navBtnRefs.current[tab.id] = el;
                }}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`lg-inv-btn relative flex flex-col items-center justify-center gap-0.5 min-w-[74px] h-[52px] px-3 rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#a8832f] dark:text-[#e8cf8b] font-bold'
                    : 'text-slate-500 dark:text-slate-400 font-medium'
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="w-[20px] h-[20px] shrink-0" />
                  {tab.badge !== undefined && (
                    <span className="absolute -top-1.5 -right-3.5 min-w-[15px] h-[15px] px-1 rounded-md bg-amber-600 text-white text-[9px] font-extrabold inline-flex items-center justify-center tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </span>
                <span className="text-[10px] leading-tight whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Active View */}
      {activeTab === 'dashboard' && (
        <DashboardView
          lang={lang}
          totalModelsCount={store.activeModels.length}
          totalVariantsCount={store.activeBranchVariants.length}
          totalQty={totalQty}
          outOfStockCount={outOfStockCount}
          lowStockAlerts={store.lowStockAlerts}
          recentMovements={store.movements}
          branches={store.activeBranches}
          branchStock={store.branchStock}
          variants={store.activeVariants}
          activeBranchId={store.activeBranchId}
          onSelectBranch={store.setActiveBranchId}
          onOpenBranchesTab={() => setActiveTab('branches')}
          onNavigateTab={setActiveTab}
          onOpenAddProduct={handleOpenAddProduct}
          onFocusSearch={() => {
            setActiveTab('products');
            setTimeout(() => searchInputRef.current?.focus(), 50);
          }}
          onSelectVariantForOp={(variant) => {
            setSearchQuery(variant.barcode);
            setActiveTab('products');
          }}
        />
      )}

      {activeTab === 'products' && (
        <ProductsView
          lang={lang}
          categories={store.categories}
          models={store.models}
          variants={store.branchVariants}
          branches={store.activeBranches}
          branchStock={store.branchStock}
          activeBranchId={store.activeBranchId}
          effectiveBranchId={store.effectiveBranchId}
          imageMap={store.imageMap}
          settings={store.settings}
          searchQuery={searchQuery}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={setSelectedCategoryId}
          onOpenAddModel={handleOpenAddProduct}
          onOpenEditModel={(m) => {
            setEditingModel(m);
            setProductModalOpen(true);
          }}
          onSoftDeleteModel={store.softDeleteModel}
          onSoftDeleteVariant={store.softDeleteVariant}
          onAddVariantToModel={store.addVariantToModel}
          onUpdateVariant={store.updateVariant}
          onAdjustStock={store.adjustStock}
          onTransferStock={store.transferStock}
          onToast={onToast}
          recentlyCreatedVariants={recentlyCreatedVariants}
          onClearRecentlyCreated={() => setRecentlyCreatedVariants([])}
        />
      )}

      {activeTab === 'branches' && (
        <BranchesView
          lang={lang}
          branches={store.branches}
          activeBranchId={store.activeBranchId}
          branchStock={store.branchStock}
          variants={store.variants}
          onSelectActiveBranch={store.setActiveBranchId}
          onAddBranch={store.addBranch}
          onUpdateBranch={store.updateBranch}
          onSoftDeleteBranch={store.softDeleteBranch}
          onNavigateToProducts={() => setActiveTab('products')}
          onToast={onToast}
        />
      )}

      {activeTab === 'categories' && (
        <CategoriesView
          lang={lang}
          categories={store.categories}
          models={store.models}
          variants={store.branchVariants}
          onAddCategory={async (name, nameAr) => {
            await store.addCategory(name, nameAr);
          }}
          onRenameCategory={store.renameCategory}
          onSoftDeleteCategory={store.softDeleteCategory}
          onMoveModelsToCategory={store.moveModelsToCategory}
          onOpenCategoryProducts={(catId) => {
            setSelectedCategoryId(catId);
            setActiveTab('products');
          }}
          onToast={onToast}
        />
      )}

      {activeTab === 'movements' && (
        <MovementsView
          lang={lang}
          movements={store.movements}
          purchases={store.purchases}
          variants={store.variants}
          branches={store.activeBranches}
          branchStock={store.branchStock}
          effectiveBranchId={store.effectiveBranchId}
          saleLinks={store.saleLinks}
          customers={customers}
          lensInventory={lensInventory}
          lensLedgers={lensLedgers}
          lensMovements={lensMovements}
          onConfirmHistoricalDeduction={onConfirmHistoricalDeduction}
          onRecordPurchase={store.recordPurchase}
          onToast={onToast}
        />
      )}

      {activeTab === 'counting' && (
        <CountingView
          lang={lang}
          counts={store.counts}
          countItemsBySession={store.countItemsBySession}
          activeCountSessionId={store.activeCountSessionId}
          onSelectSession={store.setActiveCountSessionId}
          variants={store.variants}
          branches={store.activeBranches}
          branchStock={store.branchStock}
          effectiveBranchId={store.effectiveBranchId}
          onStartSession={store.startCountSession}
          onScanOrUpdateItem={store.scanOrUpdateCountItem}
          onApproveSession={store.approveCountSession}
          onCancelSession={store.cancelCountSession}
          onToast={onToast}
        />
      )}

      {activeTab === 'labels' && (
        <LabelsView
          lang={lang}
          variants={store.variants}
          settings={store.settings}
          onUpdateSettings={store.updateSettings}
          onToast={onToast}
        />
      )}

      {activeTab === 'excel' && (
        <ExcelView
          lang={lang}
          categories={store.categories}
          models={store.models}
          variants={store.variants}
          movements={store.movements}
          branches={store.activeBranches}
          branchStock={store.branchStock}
          effectiveBranchId={store.effectiveBranchId}
          defaultThreshold={store.settings.defaultLowStockThreshold}
          onImportValidRows={store.importValidatedExcelRows}
          onToast={onToast}
        />
      )}

      {activeTab === 'github' && (
        <GitHubImportView
          lang={lang}
          categories={store.categories}
          models={store.models}
          variants={store.variants}
          defaultThreshold={store.settings.defaultLowStockThreshold}
          onImportValidRows={store.importValidatedExcelRows}
          onRestoreBackupPayload={store.restoreFromBackupPayload}
          onImportSuccess={() => setActiveTab('products')}
          onToast={onToast}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsView
          lang={lang}
          categories={store.categories}
          models={store.models}
          variants={store.variants}
          movements={store.movements}
          purchases={store.purchases}
          counts={store.counts}
          branches={store.branches}
          branchStock={store.branchStock}
          lensMovements={lensMovements}
          initialBranchId={store.activeBranchId}
          onToast={onToast}
        />
      )}

      {activeTab === 'trash' && (
        <TrashView
          lang={lang}
          categories={store.categories}
          models={store.models}
          variants={store.variants}
          branches={store.branches}
          onRestoreBranch={store.restoreBranch}
          onPermanentDeleteBranch={store.permanentDeleteBranch}
          onRestoreCategory={store.restoreCategory}
          onPermanentDeleteCategory={store.permanentDeleteCategory}
          onRestoreModel={store.restoreModel}
          onPermanentDeleteModel={store.permanentDeleteModel}
          onRestoreVariant={store.restoreVariant}
          onPermanentDeleteVariant={store.permanentDeleteVariant}
          onToast={onToast}
        />
      )}

      {activeTab === 'backup' && (
        <BackupView
          lang={lang}
          backups={store.backups}
          onCreateBackup={store.createBackup}
          onRestoreBackupPayload={store.restoreFromBackupPayload}
          onToast={onToast}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          lang={lang}
          settings={store.settings}
          onUpdateSettings={store.updateSettings}
          onToast={onToast}
        />
      )}

      <ProductFormModal
        isOpen={productModalOpen}
        lang={lang}
        categories={store.categories}
        branches={store.activeBranches}
        defaultBranchId={store.effectiveBranchId}
        defaultThreshold={store.settings.defaultLowStockThreshold}
        editingModel={editingModel}
        editingModelImageUrl={editingModel?.imageId ? store.imageMap.get(editingModel.imageId) : undefined}
        preselectedCategoryId={selectedCategoryId}
        onClose={() => {
          setProductModalOpen(false);
          setEditingModel(null);
        }}
        onCreate={async (input) => {
          const created = await store.createModelWithVariants(input);
          setRecentlyCreatedVariants(created.variants);
          setActiveTab('products');
          onToast(
            lang === 'en'
              ? `Created ${created.model.name} with ${created.variants.length} barcode(s)`
              : `تمت إضافة ${created.model.name} وتوليد ${created.variants.length} باركود`
          );
          return created;
        }}
        onUpdate={store.updateModel}
        onToast={onToast}
      />

      <BarcodeScannerModal
        isOpen={scannerOpen}
        lang={lang}
        onDetected={handleBarcodeDetected}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
};
