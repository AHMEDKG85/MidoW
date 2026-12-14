import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { getMovementTypeLabel, getSourceLabel } from '../i18n';
import { getBranchDisplayName } from '../lib/branches';
import { exportInventoryToExcel } from '../lib/excel';
import { buildInventoryReports } from '../lib/reports';
import { LensMovementRecord } from '../../utils/lensOrders';
import {
  ALL_BRANCHES_ID,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvCountSession,
  InvLanguage,
  InvModel,
  InvMovement,
  InvPurchase,
  InvVariant,
} from '../types';

type ReportTabId =
  | 'current'
  | 'movements'
  | 'lens_movements'
  | 'sales_qty'
  | 'purchases_qty'
  | 'best_selling'
  | 'fast_slow'
  | 'out_of_stock'
  | 'low_stock'
  | 'shortages'
  | 'surpluses'
  | 'by_branch'
  | 'by_category'
  | 'by_model'
  | 'by_color';

interface ReportsViewProps {
  lang: InvLanguage;
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  movements: InvMovement[];
  purchases: InvPurchase[];
  counts: InvCountSession[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  lensMovements?: LensMovementRecord[];
  initialBranchId?: string;
  onToast: (msg: string) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  lang,
  categories,
  models,
  variants,
  movements,
  purchases,
  counts,
  branches = [],
  branchStock = [],
  lensMovements = [],
  initialBranchId = ALL_BRANCHES_ID,
  onToast,
}) => {
  const [activeReport, setActiveReport] = useState<ReportTabId>('current');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchId, setBranchId] = useState(initialBranchId || ALL_BRANCHES_ID);
  const [categoryId, setCategoryId] = useState('all');
  const [modelId, setModelId] = useState('all');
  const [colorQuery, setColorQuery] = useState('');
  const [barcodeQuery, setBarcodeQuery] = useState('');

  const activeCategories = categories.filter((c) => c.status === 'active');
  const activeModels = models.filter((m) => m.status === 'active');
  const activeBranches = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const report = useMemo(
    () =>
      buildInventoryReports({
        branches,
        branchStock,
        categories,
        models,
        variants,
        movements,
        purchases,
        counts,
        filter: {
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          branchId,
          categoryId,
          modelId,
          colorQuery,
          barcodeQuery,
        },
      }),
    [branches, branchStock, categories, models, variants, movements, purchases, counts, dateFrom, dateTo, branchId, categoryId, modelId, colorQuery, barcodeQuery]
  );

  const filteredLensMovements = useMemo(() => {
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    return lensMovements.filter((m) => {
      if (fromMs !== null && Number.isFinite(fromMs) && m.createdAtMs < fromMs) return false;
      if (toMs !== null && Number.isFinite(toMs) && m.createdAtMs > toMs) return false;
      return true;
    });
  }, [lensMovements, dateFrom, dateTo]);

  const netLensSoldQty = useMemo(
    () => filteredLensMovements.reduce((sum, m) => sum + -m.delta, 0),
    [filteredLensMovements]
  );

  const reportTabs: Array<{ id: ReportTabId; ar: string; en: string }> = [
    { id: 'current', ar: 'المخزون الحالي', en: 'Current Inventory' },
    { id: 'by_branch', ar: 'حسب الفروع', en: 'By Branch' },
    { id: 'movements', ar: 'حركات الشمبرات', en: 'Frame Movements' },
    { id: 'lens_movements', ar: 'حركات العدسات', en: 'Lens Movements' },
    { id: 'sales_qty', ar: 'كميات المبيعات', en: 'Sales Quantities' },
    { id: 'purchases_qty', ar: 'كميات المشتريات', en: 'Purchase Quantities' },
    { id: 'best_selling', ar: 'الأكثر مبيعاً', en: 'Best-Selling' },
    { id: 'fast_slow', ar: 'سريع / بطيء الحركة', en: 'Fast & Slow Moving' },
    { id: 'out_of_stock', ar: 'نفد من المخزون', en: 'Out-of-Stock' },
    { id: 'low_stock', ar: 'مخزون منخفض', en: 'Low-Stock' },
    { id: 'shortages', ar: 'العجز والتوالف', en: 'Shortages' },
    { id: 'surpluses', ar: 'الزيادة بالجرد', en: 'Surpluses' },
    { id: 'by_category', ar: 'حسب التصنيف', en: 'By Category' },
    { id: 'by_model', ar: 'حسب الموديل', en: 'By Model' },
    { id: 'by_color', ar: 'حسب اللون', en: 'By Color' },
  ];

  const catMap = useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  return (
    <div className="space-y-4">
      {/* Filters Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold">
            {lang === 'en' ? 'Inventory Analytics & Reports' : 'تقارير المخزون الشاملة'}
          </h2>
          <button
            type="button"
            onClick={() =>
              void exportInventoryToExcel({
                models,
                variants: report.filteredVariants,
                categories,
                movements: report.filteredMovements,
                branches,
                branchStock,
              }).then(() => onToast(lang === 'en' ? 'Report exported to Excel' : 'تم تصدير التقرير لإكسل'))
            }
            className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Export Excel' : 'تصدير Excel'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {lang === 'en' ? 'From Date' : 'من تاريخ'}
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {lang === 'en' ? 'To Date' : 'إلى تاريخ'}
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
            />
          </div>
          {activeBranches.length > 0 && (
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">
                {lang === 'en' ? 'Branch' : 'الفرع'}
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
              >
                <option value={ALL_BRANCHES_ID}>{lang === 'en' ? 'All Branches' : 'كل الفروع'}</option>
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    [{b.code}] {getBranchDisplayName(b, lang)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {lang === 'en' ? 'Category' : 'التصنيف'}
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
            >
              <option value="all">{lang === 'en' ? 'All' : 'الكل'}</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === 'en' ? c.name : c.nameAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {lang === 'en' ? 'Model' : 'الموديل'}
            </label>
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
            >
              <option value="all">{lang === 'en' ? 'All' : 'الكل'}</option>
              {activeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.sku})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {lang === 'en' ? 'Color' : 'اللون'}
            </label>
            <input
              value={colorQuery}
              onChange={(e) => setColorQuery(e.target.value)}
              placeholder={lang === 'en' ? 'Filter color...' : 'تصفية باللون...'}
              className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {lang === 'en' ? 'Barcode' : 'الباركود'}
            </label>
            <input
              dir="ltr"
              value={barcodeQuery}
              onChange={(e) => setBarcodeQuery(e.target.value)}
              placeholder="MO..."
              className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono-num"
            />
          </div>
        </div>
      </div>

      {/* Report Summary Metrics (Selling Value only — NO Purchase Cost/Profit) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: lang === 'en' ? 'Models' : 'الموديلات', val: report.totalModels },
          { label: lang === 'en' ? 'Variants' : 'الألوان', val: report.totalVariants },
          { label: lang === 'en' ? 'Units in Stock' : 'إجمالي القطع', val: report.totalQty },
          { label: lang === 'en' ? 'Frames Sold' : 'صافي الشمبرات المباعة', val: report.totalSoldQty },
          { label: lang === 'en' ? 'Lenses Sold' : 'صافي العدسات المباعة', val: netLensSoldQty },
          { label: lang === 'en' ? 'Purchased Units' : 'كميات التوريد', val: report.totalPurchasedQty },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3"
          >
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.label}</p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5">{item.val}</p>
          </div>
        ))}
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {reportTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveReport(t.id)}
            className={`min-h-[34px] px-3 rounded-xl border text-xs font-bold cursor-pointer ${
              activeReport === t.id
                ? 'bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white border-[#a8832f]'
                : 'bg-white dark:bg-[#15232f] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#c9a24b]'
            }`}
          >
            {lang === 'en' ? t.en : t.ar}
          </button>
        ))}
      </div>

      {/* Report Body */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-x-auto">
        {(activeReport === 'current' || activeReport === 'out_of_stock' || activeReport === 'low_stock') && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">SKU</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Model' : 'الموديل'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Category' : 'التصنيف'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Color' : 'اللون'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Barcode' : 'الباركود'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Qty' : 'الكمية'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Threshold' : 'الحد'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Selling Price' : 'سعر البيع'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(activeReport === 'current'
                ? report.filteredVariants
                : activeReport === 'out_of_stock'
                ? report.outOfStockVariants
                : report.lowStockVariants
              ).map((v) => {
                const cat = catMap.get(v.categoryId);
                return (
                  <tr key={v.id}>
                    <td dir="ltr" className="px-3 py-2 font-mono-num">
                      {v.sku}
                    </td>
                    <td className="px-3 py-2 font-bold">{v.modelName}</td>
                    <td className="px-3 py-2">{cat ? (lang === 'en' ? cat.name : cat.nameAr) : v.categoryId}</td>
                    <td className="px-3 py-2">{v.colorName}</td>
                    <td dir="ltr" className="px-3 py-2 font-mono-num">
                      {v.barcode}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums font-extrabold">{v.qty}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{v.lowStockThreshold}</td>
                    <td className="px-3 py-2 text-center tabular-nums">{v.price}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {(activeReport === 'movements' ||
          activeReport === 'sales_qty' ||
          activeReport === 'shortages' ||
          activeReport === 'surpluses') && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Date' : 'التاريخ'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Type' : 'النوع'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Product · Color' : 'المنتج · اللون'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Before' : 'قبل'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Delta' : 'التغير'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'After' : 'بعد'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Source' : 'المصدر'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Reason' : 'السبب'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(activeReport === 'movements'
                ? report.filteredMovements
                : activeReport === 'sales_qty'
                ? report.filteredMovements.filter(
                    (m) => m.type === 'sale_out' || m.type === 'sale_restore'
                  )
                : activeReport === 'shortages'
                ? report.shortages.shortageMovements
                : report.surpluses.surplusMovements
              ).map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 tabular-nums">
                    {new Date(m.createdAtMs).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                  <td className="px-3 py-2 font-bold">{getMovementTypeLabel(m.type, lang)}</td>
                  <td className="px-3 py-2">
                    {m.modelName} · {m.colorName}
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{m.qtyBefore}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-bold">
                    {m.delta >= 0 ? `+${m.delta}` : m.delta}
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{m.qtyAfter}</td>
                  <td className="px-3 py-2">{getSourceLabel(m.source, lang)}</td>
                  <td className="px-3 py-2">{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeReport === 'lens_movements' && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Date' : 'التاريخ'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Type' : 'النوع'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Customer' : 'العميل'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Sheet · Power' : 'الصفحة · المقاس'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Before' : 'قبل'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Delta' : 'التغيير'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'After' : 'بعد'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Reason' : 'السبب'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLensMovements.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                    {lang === 'en' ? 'No lens movements recorded.' : 'لا توجد حركات مسجلة للعدسات في هذه الفترة.'}
                  </td>
                </tr>
              ) : (
                filteredLensMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 tabular-nums">
                      {new Date(m.createdAtMs).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="px-3 py-2 font-bold">
                      {m.type === 'sale_out'
                        ? lang === 'en'
                          ? 'Lens Sale'
                          : 'خصم بيع'
                        : lang === 'en'
                          ? 'Lens Restore'
                          : 'استرجاع'}
                    </td>
                    <td className="px-3 py-2">
                      {m.customerName || m.customerId}
                    </td>
                    <td className="px-3 py-2">
                      {m.sheetName} · <span dir="ltr" className="font-mono-num">{m.cellKey}</span>
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">{m.qtyBefore}</td>
                    <td className="px-3 py-2 text-center tabular-nums font-bold">
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">{m.qtyAfter}</td>
                    <td className="px-3 py-2">{m.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {activeReport === 'purchases_qty' && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Date' : 'التاريخ'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Supplier' : 'المورد'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Items' : 'الأصناف'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Total Qty' : 'إجمالي الكمية'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Notes' : 'ملاحظات'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.filteredPurchases.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2 tabular-nums">{p.date}</td>
                  <td className="px-3 py-2 font-bold">{p.supplier}</td>
                  <td className="px-3 py-2">
                    {p.lines.map((l) => `${l.modelName} (${l.colorName}) ×${l.qty}`).join(' · ')}
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                    +{p.lines.reduce((s, l) => s + l.qty, 0)}
                  </td>
                  <td className="px-3 py-2">{p.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {(activeReport === 'best_selling' || activeReport === 'fast_slow') && (
          <div className="p-4 space-y-4">
            <h3 className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
              {activeReport === 'best_selling'
                ? lang === 'en'
                  ? 'Best-Selling Models (Units Sold)'
                  : 'الموديلات الأكثر مبيعاً (بالكمية)'
                : lang === 'en'
                ? 'Fast-Moving vs Slow-Moving Models'
                : 'الموديلات سريعة الحركة مقابل بطيئة الحركة'}
            </h3>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                  <th className="px-3 py-2 text-start">SKU</th>
                  <th className="px-3 py-2 text-start">{lang === 'en' ? 'Model' : 'الموديل'}</th>
                  <th className="px-3 py-2 text-center">{lang === 'en' ? 'Sold Units' : 'الكمية المباعة'}</th>
                  <th className="px-3 py-2 text-center">{lang === 'en' ? 'Current Stock' : 'الرصيد الحالي'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(activeReport === 'best_selling'
                  ? report.bestSellingModels
                  : [...report.fastMovingModels, ...report.slowMovingModels]
                ).map((m, i) => (
                  <tr key={`${m.modelId}_${i}`}>
                    <td dir="ltr" className="px-3 py-2 font-mono-num">
                      {m.sku}
                    </td>
                    <td className="px-3 py-2 font-bold">{m.modelName}</td>
                    <td className="px-3 py-2 text-center tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                      {m.soldQty}
                    </td>
                    <td className="px-3 py-2 text-center tabular-nums">{m.currentQty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === 'by_branch' && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Code' : 'الكود'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Branch' : 'الفرع'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'In-Stock' : 'أصناف متوفرة'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Total Units' : 'القطع'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Low' : 'منخفض'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Out' : 'نافد'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Sold' : 'مباع'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Purchased' : 'مورّد'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Selling Value' : 'القيمة البيعية'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.byBranch.map((b) => (
                <tr key={b.branchId}>
                  <td dir="ltr" className="px-3 py-2 font-mono-num font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    {b.code}
                  </td>
                  <td className="px-3 py-2 font-bold">
                    {lang === 'en' ? b.branchName : b.branchNameAr || b.branchName}
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{b.variantsWithStock}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-extrabold">{b.totalQty}</td>
                  <td className="px-3 py-2 text-center tabular-nums text-amber-700 dark:text-amber-300">{b.lowStockCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums text-rose-700 dark:text-rose-400">{b.outOfStockCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-bold">{b.soldQty}</td>
                  <td className="px-3 py-2 text-center tabular-nums text-emerald-700 dark:text-emerald-400 font-bold">{b.purchasedQty}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-bold">{b.sellingValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeReport === 'by_category' && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Category' : 'التصنيف'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Models' : 'الموديلات'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Colors' : 'الألوان'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Total Units' : 'القطع'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Low' : 'منخفض'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Out' : 'نافد'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Selling Value' : 'القيمة البيعية'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.byCategory.map((c) => (
                <tr key={c.categoryId}>
                  <td className="px-3 py-2 font-bold">{lang === 'en' ? c.categoryName : c.categoryNameAr}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{c.modelsCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{c.variantsCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-extrabold">{c.totalQty}</td>
                  <td className="px-3 py-2 text-center tabular-nums text-amber-700">{c.lowStockCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums text-rose-700">{c.outOfStockCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-bold">{c.sellingValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeReport === 'by_model' && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">SKU</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Model' : 'الموديل'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Colors' : 'الألوان'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Total Qty' : 'إجمالي الكمية'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Selling Value' : 'القيمة البيعية'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.byModel.map((m) => (
                <tr key={m.modelId}>
                  <td dir="ltr" className="px-3 py-2 font-mono-num">
                    {m.sku}
                  </td>
                  <td className="px-3 py-2 font-bold">{m.modelName}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{m.variantsCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-extrabold">{m.totalQty}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-bold">{m.sellingValue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {activeReport === 'by_color' && (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Color' : 'اللون'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Variants Count' : 'عدد الأصناف'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Total Units' : 'إجمالي القطع'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {report.byColor.map((c) => (
                <tr key={c.colorName}>
                  <td className="px-3 py-2 font-bold">{c.colorName}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{c.variantsCount}</td>
                  <td className="px-3 py-2 text-center tabular-nums font-extrabold">{c.totalQty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
