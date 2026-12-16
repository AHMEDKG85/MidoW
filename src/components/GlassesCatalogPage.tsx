import React, { useMemo, useState } from 'react';
import {
  Barcode,
  Building2,
  Copy,
  FolderGit2,
  Glasses,
  Minus,
  Plus,
  QrCode,
  Search,
  Share2,
  ShoppingBag,
  SlidersHorizontal,
  UserPlus,
} from 'lucide-react';
import { LiquidThumb } from './LiquidThumb';
import { InventoryStore } from '../inventory/hooks/useInventoryStore';
import { BarcodeScannerModal } from '../inventory/components/BarcodeScannerModal';
import { GitHubImportView } from '../inventory/components/GitHubImportView';
import { getBranchDisplayName } from '../inventory/lib/branches';
import { searchInventoryVariants } from '../inventory/lib/search';
import { ALL_BRANCHES_ID, InvModel, InvVariant } from '../inventory/types';
import { UiLanguage } from '../types/optics';
import type { ProductShareCardInput } from '../utils/productShareCard';

interface GlassesCatalogPageProps {
  store: InventoryStore;
  shopName?: string;
  lang?: UiLanguage;
  onShareProductCard?: (input: ProductShareCardInput) => void;
  onOpenInventory: () => void;
  onCreateOrderForVariant?: (variant: InvVariant) => void;
  onToast: (msg: string) => void;
}

export const GlassesCatalogPage: React.FC<GlassesCatalogPageProps> = ({
  store,
  shopName = 'Mido Optics',
  lang = 'ar',
  onShareProductCard,
  onOpenInventory,
  onCreateOrderForVariant,
  onToast,
}) => {
  const [showGitHubImporter, setShowGitHubImporter] = useState(
    () => store.activeModels.length === 0
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'low' | 'out'>('all');
  const [selectedVariantByModel, setSelectedVariantByModel] = useState<Record<string, string>>({});
  const [busyVariantId, setBusyVariantId] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const activeCategories = store.activeCategories;
  const activeModels = store.activeModels;
  const activeVariants = store.activeBranchVariants;

  const categoryMap = useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const totalUnits = useMemo(
    () => activeVariants.reduce((sum, v) => sum + v.qty, 0),
    [activeVariants]
  );

  const inStockCount = useMemo(
    () => activeVariants.filter((v) => v.qty > 0).length,
    [activeVariants]
  );

  const filteredProductGroups = useMemo(() => {
    const matchedVariantIds = searchQuery.trim()
      ? new Set(
          searchInventoryVariants({
            query: searchQuery,
            variants: activeVariants,
            models: activeModels,
            categories: activeCategories,
            categoryIdFilter: selectedCategoryId,
          }).map((m) => m.variant.id)
        )
      : null;

    const groups: Array<{ model: InvModel; variants: InvVariant[] }> = [];

    for (const model of activeModels) {
      if (selectedCategoryId !== 'all' && model.categoryId !== selectedCategoryId) continue;

      let modelVariants = activeVariants.filter((v) => v.modelId === model.id);
      if (matchedVariantIds) {
        modelVariants = modelVariants.filter((v) => matchedVariantIds.has(v.id));
        if (modelVariants.length === 0) continue;
      }

      if (stockFilter === 'in_stock') {
        modelVariants = modelVariants.filter((v) => v.qty > 0);
        if (modelVariants.length === 0) continue;
      } else if (stockFilter === 'low') {
        modelVariants = modelVariants.filter((v) => v.qty > 0 && v.qty <= v.lowStockThreshold);
        if (modelVariants.length === 0) continue;
      } else if (stockFilter === 'out') {
        modelVariants = modelVariants.filter((v) => v.qty <= 0);
        if (modelVariants.length === 0) continue;
      }

      groups.push({ model, variants: modelVariants });
    }

    return groups;
  }, [activeCategories, activeModels, activeVariants, searchQuery, selectedCategoryId, stockFilter]);

  const handleQuickAdjust = async (variant: InvVariant, op: 'add' | 'deduct') => {
    if (op === 'deduct' && variant.qty <= 0) return;
    setBusyVariantId(variant.id);
    try {
      const targetBranch = store.effectiveBranch;
      const branchLabel = targetBranch ? getBranchDisplayName(targetBranch, 'ar') : 'الفرع الرئيسي';
      await store.adjustStock({
        variantId: variant.id,
        operation: op,
        quantity: 1,
        branchId: store.effectiveBranchId,
        branchName: branchLabel,
        reason: op === 'add' ? 'توريد سريع من معرض النظارات' : 'صرف سريع من معرض النظارات',
      });
      onToast(
        op === 'add'
          ? `تمت إضافة قطعة لـ ${variant.modelName} (${variant.colorName}) في ${branchLabel}`
          : `تم خصم قطعة من ${variant.modelName} (${variant.colorName}) في ${branchLabel}`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تعديل الكمية');
    } finally {
      setBusyVariantId(null);
    }
  };

  const handleScanned = (code: string) => {
    setScannerOpen(false);
    const found = activeVariants.find((v) => v.barcode.toUpperCase() === code);
    // نلغي الفلاتر عشان النتيجة ماتستخباش
    setSelectedCategoryId('all');
    setStockFilter('all');
    setSearchQuery(code);
    if (found) {
      setSelectedVariantByModel((prev) => ({ ...prev, [found.modelId]: found.id }));
    } else {
      onToast(`الكود ${code} مش موجود في الفرع المختار`);
    }
  };

  const handleCopyBarcode = async (barcode: string) => {
    try {
      await navigator.clipboard.writeText(barcode);
      onToast(`تم نسخ الباركود: ${barcode}`);
    } catch {
      onToast(barcode);
    }
  };

  return (
    <section aria-label="كتالوج واستيراد مخزون النظارات" className="space-y-5">
      {/* Section Header & Quick Summary */}
      <div className="lg-customer-card rounded-3xl border border-[#c9a24b]/40 bg-gradient-to-br from-white via-[#fbf6ea]/70 to-[#f3f9fd] dark:from-[#15232f] dark:via-[#162735] dark:to-[#101c28] p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#fbf6ea] dark:bg-[#1f2c39] border border-[#c9a24b]/40 text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-extrabold">
              <Glasses className="w-3.5 h-3.5" />
              <span>قسم منتجات النظارات المستوردة</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              كتالوج ومخزون النظارات
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              استورد مخزون النظارات مباشرة من مستودع GitHub وتصفّح جميع الموديلات والألوان المتوفرة والباركود مع الربط الفوري بالفواتير.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGitHubImporter((prev) => !prev)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-all ${
                showGitHubImporter
                  ? 'border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                  : 'lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white shadow-sm'
              }`}
            >
              <FolderGit2 className="w-4 h-4" />
              <span>
                {showGitHubImporter ? 'إخفاء أداة استيراد GitHub' : 'استيراد من مستودع GitHub'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenInventory}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] hover:border-[#c9a24b] text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#c9a24b]" />
              <span>إدارة المخزون الكاملة</span>
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="lg-tile rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-[#101c28]/80 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">الموديلات</p>
            <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
              {activeModels.length}
            </p>
          </div>
          <div className="lg-tile rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-[#101c28]/80 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">الألوان المتاحة</p>
            <p className="text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
              {inStockCount} <span className="text-xs font-semibold text-slate-400">/ {activeVariants.length}</span>
            </p>
          </div>
          <div className="lg-tile rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-[#101c28]/80 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">إجمالي القطع</p>
            <p className="text-lg sm:text-xl font-extrabold text-[#a8832f] dark:text-[#e8cf8b] tabular-nums mt-0.5">
              {totalUnits}
            </p>
          </div>
          <div className="lg-tile rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/90 dark:bg-[#101c28]/80 px-3.5 py-2.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">التصنيفات</p>
            <p className="text-lg sm:text-xl font-extrabold text-sky-700 dark:text-sky-400 tabular-nums mt-0.5">
              {activeCategories.length}
            </p>
          </div>
        </div>
      </div>

      {/* GitHub Repository Import Drawer */}
      {showGitHubImporter && (
        <GitHubImportView
          lang={store.settings.language}
          categories={store.categories}
          models={store.models}
          variants={store.variants}
          defaultThreshold={store.settings.defaultLowStockThreshold}
          onImportValidRows={(rows) => store.importValidatedExcelRows(rows, store.effectiveBranchId)}
          onRestoreBackupPayload={store.restoreFromBackupPayload}
          onImportSuccess={() => setShowGitHubImporter(false)}
          onToast={onToast}
        />
      )}

      {/* Search, Branch Switcher, Stock Filter & Categories Bar */}
      <div className="lg-customer-card rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {store.activeBranches.length > 0 && (
            <div className="lg-tile inline-flex items-center gap-1.5 rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#0d1722] px-3 min-h-[42px]">
              <Building2 className="w-4 h-4 text-[#c9a24b] shrink-0" />
              <select
                aria-label="اختيار الفرع في كتالوج النظارات"
                value={store.activeBranchId}
                onChange={(e) => store.setActiveBranchId(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] focus:outline-none cursor-pointer"
              >
                <option value={ALL_BRANCHES_ID}>كل الفروع (إجمالي مجمّع)</option>
                {store.activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    [{b.code}] {getBranchDisplayName(b, 'ar')}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            aria-label="بحث بمسح كود QR"
            className="flex-1 sm:flex-initial min-h-[42px] px-2.5 rounded-xl lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-sm active:scale-[0.98] cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            <span>بحث QR</span>
          </button>

          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#c9a24b] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم النظارة أو الماركة أو SKU أو الباركود أو اللون..."
              aria-label="بحث في كتالوج النظارات"
              className="lg-search-glass w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/60 dark:bg-[#0d1722] text-xs sm:text-sm focus:outline-none focus:border-[#c9a24b]"
            />
          </div>

          <div role="group" aria-label="تصفية حسب التوفر" className="lg-filters w-full sm:w-[380px]">
            <LiquidThumb
              className="lg-filter-thumb"
              items="button"
              pad={3}
              index={['all', 'in_stock', 'low', 'out'].indexOf(stockFilter)}
            />
            {(
              [
                ['all', 'الكل'],
                ['in_stock', 'متوفر'],
                ['low', 'منخفض'],
                ['out', 'نفذ'],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={stockFilter === key} onClick={() => setStockFilter(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedCategoryId('all')}
            className={`min-h-[34px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer transition-colors ${
              selectedCategoryId === 'all'
                ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300'
            }`}
          >
            جميع التصنيفات ({activeModels.length})
          </button>
          {activeCategories.map((cat) => {
            const count = activeModels.filter((m) => m.categoryId === cat.id).length;
            const active = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300'
                }`}
              >
                {cat.nameAr || cat.name} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Product Showcase Grid */}
      {filteredProductGroups.length === 0 ? (
        <div className="lg-customer-card rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#c9a24b] grid place-items-center">
            <ShoppingBag className="w-7 h-7" />
          </div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            {activeModels.length === 0
              ? 'لا توجد نظارات مضافة أو مستوردة في الكتالوج بعد'
              : 'لا توجد نتائج مطابقة للبحث الحالي'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {activeModels.length === 0
              ? 'استخدم أداة استيراد GitHub أعلاه لجلب كتالوج النظارات من المستودع، أو أضف موديلات جديدة من قسم المخزون.'
              : 'جرّب تغيير التصنيف أو البحث بكلمة أخرى أو مسح الفلاتر.'}
          </p>
          {!showGitHubImporter && activeModels.length === 0 && (
            <button
              type="button"
              onClick={() => setShowGitHubImporter(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderGit2 className="w-4 h-4" />
              <span>فتح أداة الاستيراد من GitHub</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProductGroups.map(({ model, variants: modelVariants }) => {
            const cat = categoryMap.get(model.categoryId);
            const selectedId = selectedVariantByModel[model.id];
            const activeVariant =
              modelVariants.find((v) => v.id === selectedId) ?? modelVariants[0] ?? null;
            const imgId = activeVariant?.imageId || model.imageId;
            const imageUrl = imgId ? store.imageMap.get(imgId) : undefined;
            const modelTotalQty = modelVariants.reduce((sum, v) => sum + v.qty, 0);
            const isOutOfStock = modelTotalQty <= 0;
            const isLowStock =
              !isOutOfStock && modelVariants.some((v) => v.qty > 0 && v.qty <= v.lowStockThreshold);

            return (
              <article
                key={model.id}
                className="lg-customer-card rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-hidden flex flex-col justify-between shadow-xs hover:border-[#c9a24b]/60 transition-colors"
              >
                {/* Product Visual Header */}
                <div className="lg-photo relative h-44 bg-gradient-to-br from-[#f3f9fd] via-white to-[#fbf6ea] dark:from-[#101c28] dark:via-[#15232f] dark:to-[#1a2936] flex items-center justify-center p-4 border-b border-slate-100 dark:border-slate-800">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={model.name}
                      className="max-h-36 max-w-full object-contain rounded-xl"
                    />
                  ) : (
                    <div className="text-center space-y-1.5 text-slate-400 dark:text-slate-500">
                      <Glasses className="w-12 h-12 mx-auto text-[#c9a24b]/70" />
                      <p dir="ltr" className="text-xs font-mono-num font-bold text-slate-500 dark:text-slate-400">
                        {model.sku}
                      </p>
                    </div>
                  )}

                  <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-[#101c28]/90 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    {cat?.nameAr || cat?.name || model.categoryId}
                  </span>

                  <span
                    className={`absolute top-3 left-3 px-2.5 py-1 rounded-lg text-[11px] font-extrabold tabular-nums ${
                      isOutOfStock
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
                        : isLowStock
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                    }`}
                  >
                    {isOutOfStock ? 'نفذ المخزون' : `${modelTotalQty} قطعة`}
                  </span>
                </div>

                {/* Details */}
                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[#c9a24b] uppercase tracking-wider truncate">
                          {model.brand || 'MIDO'} · <span dir="ltr" className="font-mono-num">{model.sku}</span>
                        </p>
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                          {model.name}
                        </h3>
                      </div>
                      {activeVariant && (
                        <div className="text-left shrink-0">
                          <p className="text-base font-extrabold text-[#a8832f] dark:text-[#e8cf8b] tabular-nums">
                            {activeVariant.price} <span className="text-xs">ج.م</span>
                          </p>
                        </div>
                      )}
                    </div>

                    {(model.size || model.notes) && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                        {model.size && (
                          <span dir="ltr" className="font-mono-num bg-slate-100 dark:bg-[#0d1722] px-2 py-0.5 rounded-md">
                            {model.size}
                          </span>
                        )}
                        {model.notes && <span className="truncate">{model.notes}</span>}
                      </p>
                    )}

                    {/* Color Variants Selector */}
                    {modelVariants.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                          الألوان المتوفرة ({modelVariants.length}):
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {modelVariants.map((v) => {
                            const selected = activeVariant?.id === v.id;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() =>
                                  setSelectedVariantByModel((prev) => ({
                                    ...prev,
                                    [model.id]: v.id,
                                  }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                                  selected
                                    ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span>{v.colorName}</span>
                                <span className="tabular-nums opacity-75">({v.qty})</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Active Variant Controls & Order Action */}
                  {activeVariant && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => void handleCopyBarcode(activeVariant.barcode)}
                          className="inline-flex items-center gap-1 font-mono-num text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-[#a8832f] cursor-pointer"
                          title="نسخ الباركود"
                        >
                          <Barcode className="w-3.5 h-3.5 text-[#c9a24b]" />
                          <span dir="ltr">{activeVariant.barcode}</span>
                          <Copy className="w-3 h-3 opacity-60" />
                        </button>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyVariantId === activeVariant.id || activeVariant.qty <= 0}
                            onClick={() => void handleQuickAdjust(activeVariant, 'deduct')}
                            aria-label={`خصم قطعة ${activeVariant.colorName}`}
                            className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 grid place-items-center hover:border-[#c9a24b] disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="min-w-[26px] text-center font-extrabold tabular-nums">
                            {activeVariant.qty}
                          </span>
                          <button
                            type="button"
                            disabled={busyVariantId === activeVariant.id}
                            onClick={() => void handleQuickAdjust(activeVariant, 'add')}
                            aria-label={`إضافة قطعة ${activeVariant.colorName}`}
                            className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 grid place-items-center hover:border-[#c9a24b] disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {store.activeBranches.length > 1 && (
                        <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          {store
                            .getVariantBranchesSummary(activeVariant)
                            .map((b) => `${b.branch.code}: ${b.qty}`)
                            .join(' · ')}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {onCreateOrderForVariant && (
                          <button
                            type="button"
                            onClick={() => onCreateOrderForVariant(activeVariant)}
                            className="flex-1 min-h-[38px] px-3 rounded-xl lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>{lang === 'en' ? 'New Order' : 'إضافة عميل بهذا الشمبر'}</span>
                          </button>
                        )}
                        {onShareProductCard && (
                          <button
                            type="button"
                            onClick={() =>
                              onShareProductCard({
                                shopName: shopName || 'Mido Optics',
                                title: `${model.name} (${activeVariant.colorName})`,
                                brand: model.brand,
                                colorOrCategory: activeVariant.colorName,
                                price: activeVariant.price,
                                skuOrBarcode: activeVariant.barcode || model.sku,
                                imageUrl: imageUrl,
                                notes: model.notes,
                                lang,
                              })
                            }
                            className="min-h-[38px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-600 hover:text-white text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>{lang === 'en' ? 'Share Card' : 'كارت للمشاركة'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        lang="ar"
        onDetected={handleScanned}
        onClose={() => setScannerOpen(false)}
      />
    </section>
  );
};
