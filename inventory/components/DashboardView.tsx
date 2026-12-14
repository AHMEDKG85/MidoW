import React from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  ClipboardCheck,
  FolderCog,
  Glasses,
  Layers,
  Package,
  Plus,
  Search,
} from 'lucide-react';
import { getInvDict, getMovementTypeLabel, getSourceLabel } from '../i18n';
import { getBranchDisplayName, resolveVariantBranchQty } from '../lib/branches';
import {
  ALL_BRANCHES_ID,
  InvBranch,
  InvBranchStock,
  InvLanguage,
  InvMovement,
  InvSectionTab,
  InvVariant,
} from '../types';

interface DashboardViewProps {
  lang: InvLanguage;
  totalModelsCount: number;
  totalVariantsCount: number;
  totalQty: number;
  outOfStockCount: number;
  lowStockAlerts: InvVariant[];
  recentMovements: InvMovement[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  variants?: InvVariant[];
  activeBranchId?: string;
  onSelectBranch?: (branchId: string) => void;
  onOpenBranchesTab?: () => void;
  onNavigateTab: (tab: InvSectionTab) => void;
  onOpenAddProduct: () => void;
  onFocusSearch: () => void;
  onSelectVariantForOp: (variant: InvVariant, op: 'add' | 'deduct') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lang,
  totalModelsCount,
  totalVariantsCount,
  totalQty,
  outOfStockCount,
  lowStockAlerts,
  recentMovements,
  branches = [],
  branchStock = [],
  variants = [],
  activeBranchId = ALL_BRANCHES_ID,
  onSelectBranch,
  onOpenBranchesTab,
  onNavigateTab,
  onOpenAddProduct,
  onFocusSearch,
  onSelectVariantForOp,
}) => {
  const dict = getInvDict(lang);

  const lowOnlyCount = lowStockAlerts.filter((v) => v.qty > 0).length;
  const recentSales = recentMovements.filter(
    (m) => m.type === 'sale_out' || m.type === 'sale_restore'
  );
  const recentAdditions = recentMovements.filter(
    (m) => m.type === 'add' || m.type === 'purchase_in' || m.type === 'opening'
  );
  const recentDeductions = recentMovements.filter(
    (m) => m.type === 'deduct' || m.type === 'damaged' || m.type === 'missing'
  );

  const activeBranches = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div className="space-y-6">
      {/* Multi-Branch Stock Overview */}
      {activeBranches.length > 1 && (
        <section className="rounded-2xl border border-[#c9a24b]/25 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#c9a24b]" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {lang === 'en' ? 'Branch Stock Overview' : 'نظرة عامة على أرصدة الفروع'}
              </h2>
            </div>
            {onOpenBranchesTab && (
              <button
                type="button"
                onClick={onOpenBranchesTab}
                className="text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] hover:underline cursor-pointer"
              >
                {lang === 'en' ? 'Manage Branches' : 'إدارة الفروع'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {activeBranches.map((branch) => {
              let units = 0;
              let value = 0;
              for (const v of variants) {
                if (v.status !== 'active') continue;
                const q = resolveVariantBranchQty({ variant: v, branchId: branch.id, branchStock });
                units += q;
                value += q * (v.price || 0);
              }
              const isSelected = activeBranchId === branch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() => onSelectBranch?.(isSelected ? ALL_BRANCHES_ID : branch.id)}
                  className={`text-start rounded-xl border p-3 transition cursor-pointer ${
                    isSelected
                      ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39]'
                      : 'border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] hover:border-[#c9a24b]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                      {branch.code}
                    </span>
                    <span className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {units} {lang === 'en' ? 'pcs' : 'قطعة'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate mt-1">
                    {getBranchDisplayName(branch, lang)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {value.toLocaleString(lang === 'en' ? 'en-US' : 'ar-EG')} {lang === 'en' ? 'EGP' : 'ج.م'}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          {
            label: dict.kpis.totalModels,
            value: totalModelsCount,
            icon: Glasses,
            tone: 'text-[#8f6c1e] dark:text-[#e8cf8b]',
            bg: 'bg-[#f9f3e3] dark:bg-[#1f2c39]',
          },
          {
            label: dict.kpis.totalVariants,
            value: totalVariantsCount,
            icon: Layers,
            tone: 'text-sky-700 dark:text-sky-300',
            bg: 'bg-[#e3f2fb] dark:bg-[#182c3d]',
          },
          {
            label: dict.kpis.totalQty,
            value: totalQty,
            icon: Package,
            tone: 'text-emerald-700 dark:text-emerald-300',
            bg: 'bg-emerald-50 dark:bg-emerald-950/40',
          },
          {
            label: dict.kpis.outOfStock,
            value: outOfStockCount,
            icon: AlertTriangle,
            tone: 'text-rose-700 dark:text-rose-400',
            bg: 'bg-rose-50 dark:bg-rose-950/40',
          },
          {
            label: dict.kpis.lowStock,
            value: lowOnlyCount,
            icon: AlertTriangle,
            tone: 'text-amber-700 dark:text-amber-300',
            bg: 'bg-amber-50 dark:bg-amber-950/40',
          },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex items-center justify-between gap-3 ${
                idx === 4 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                  {kpi.label}
                </p>
                <p className={`text-2xl font-extrabold tabular-nums mt-1 ${kpi.tone}`}>
                  {kpi.value}
                </p>
              </div>
              <div className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${kpi.bg}`}>
                <Icon className={`w-5 h-5 ${kpi.tone}`} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={onOpenAddProduct}
          className="min-h-[46px] px-4 py-2.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer hover:opacity-95"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>{dict.quickActions.addProduct}</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab('counting')}
          className="min-h-[46px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 hover:border-[#c9a24b] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <ClipboardCheck className="w-4 h-4 text-[#c9a24b] shrink-0" />
          <span>{dict.quickActions.startCounting}</span>
        </button>
        <button
          type="button"
          onClick={onFocusSearch}
          className="min-h-[46px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 hover:border-[#c9a24b] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Search className="w-4 h-4 text-[#c9a24b] shrink-0" />
          <span>{dict.quickActions.searchProducts}</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab('reports')}
          className="min-h-[46px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 hover:border-[#c9a24b] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <BarChart3 className="w-4 h-4 text-[#c9a24b] shrink-0" />
          <span>{dict.quickActions.viewReports}</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigateTab('categories')}
          className="col-span-2 sm:col-span-1 min-h-[46px] px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 hover:border-[#c9a24b] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <FolderCog className="w-4 h-4 text-[#c9a24b] shrink-0" />
          <span>{dict.quickActions.manageCategories}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Low & Out-of-Stock Alerts */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>{dict.sections.lowStockAlerts}</span>
            </h2>
            <span className="text-xs font-bold tabular-nums text-slate-500 dark:text-slate-400">
              {lowStockAlerts.length}
            </span>
          </div>

          {lowStockAlerts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              {dict.empty.noAlerts}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[320px] overflow-y-auto">
              {lowStockAlerts.slice(0, 12).map((v) => (
                <div key={v.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {v.modelName} · {v.colorName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num truncate">
                      {v.sku} · {v.barcode} · {lang === 'en' ? 'Min' : 'الحد'}: {v.lowStockThreshold}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-extrabold tabular-nums px-2 py-0.5 rounded-lg ${
                        v.qty <= 0
                          ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {v.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectVariantForOp(v, 'add')}
                      className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer hover:border-[#c9a24b]"
                    >
                      +{lang === 'en' ? 'Restock' : 'إضافة'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Movements */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {dict.sections.recentMovements}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('movements')}
              className="text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] hover:underline cursor-pointer"
            >
              {lang === 'en' ? 'View all' : 'عرض الكل'}
            </button>
          </div>

          {recentMovements.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
              {dict.empty.noMovements}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[320px] overflow-y-auto">
              {recentMovements.slice(0, 10).map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                        m.delta >= 0
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {m.delta >= 0 ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {m.modelName} · {m.colorName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {getMovementTypeLabel(m.type, lang)}
                        {m.branchName ? ` · ${m.branchName}` : ''}
                        {' · '}
                        {getSourceLabel(m.source, lang)}
                      </p>
                    </div>
                  </div>
                  <div className="text-end shrink-0 tabular-nums">
                    <p
                      className={`text-xs font-extrabold ${
                        m.delta >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {m.qtyBefore} → {m.qtyAfter}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Secondary Activity Lists: Recent Sales, Additions, Deductions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { title: dict.sections.recentSales, list: recentSales },
          { title: dict.sections.recentAdditions, list: recentAdditions },
          { title: dict.sections.recentDeductions, list: recentDeductions },
        ].map((block) => (
          <section
            key={block.title}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-2.5"
          >
            <h3 className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
              {block.title}
            </h3>
            {block.list.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">{dict.empty.noMovements}</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {block.list.slice(0, 5).map((m) => (
                  <div key={m.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">
                        {m.modelName} · {m.colorName}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">{m.reason}</p>
                    </div>
                    <span
                      className={`font-bold tabular-nums shrink-0 ${
                        m.delta >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
};
