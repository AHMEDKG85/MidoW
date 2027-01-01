import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  FileSpreadsheet,
  Flame,
  Snail,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DailySalesPoint,
  InventoryData,
  MonthlyFastItem,
  SheetId,
} from '../types/inventory';
import {
  buildSalesCsv,
  computeLast30DaysSalesTrend,
  computeMonthlyStats,
  downloadCsvFile,
  getOrderedSheetIds,
  getSignedLensPowers,
  toLocalYearMonth,
} from '../utils/inventoryLogic';

interface MonthlyStatsViewProps {
  data: InventoryData;
  onClearSales: () => void;
  onOpenOrderSlip?: () => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailySalesPoint }>;
  data: InventoryData;
}

type DepletionFilter = 'all' | 'urgent' | 'out' | 'critical';
type TopSellerRange = '30d' | 'month';

function SalesTrendTooltip({ active, payload, data }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const orderedIds = getOrderedSheetIds(data);
  return (
    <div
      dir="rtl"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs shadow-sm space-y-1 text-slate-800 dark:text-slate-100"
    >
      <div className="font-mono font-semibold text-slate-900 dark:text-white" dir="ltr">
        {point.dateKey}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-500 dark:text-slate-400">الإجمالي:</span>
        <strong className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
          {point.total}
        </strong>
      </div>
      <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
        {orderedIds.map((id) => {
          const val = point.bySheet?.[id] ?? 0;
          if (val <= 0 && !['minus', 'plus', 'mix'].includes(id)) return null;
          return (
            <div key={id} className="flex items-center justify-between gap-4">
              <span dir="auto">{data.sheets[id]?.name || id}</span>
              <span className="font-mono tabular-nums">{val}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatLastSaleDate(lastSaleAt: number | null | undefined, relative = false): string {
  if (!lastSaleAt) return 'لم تُبَع من قبل';
  if (relative) {
    const now = new Date();
    const saleDate = new Date(lastSaleAt);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const saleDayStart = new Date(
      saleDate.getFullYear(),
      saleDate.getMonth(),
      saleDate.getDate(),
    ).getTime();
    const diffDays = Math.round((todayStart - saleDayStart) / (24 * 60 * 60 * 1000));
    if (diffDays <= 0) return 'اليوم';
    if (diffDays === 1) return 'أمس';
    if (diffDays === 2) return 'منذ يومين';
    if (diffDays <= 10) return `منذ ${diffDays} أيام`;
    if (diffDays <= 30) return `منذ ${diffDays} يومًا`;
  }
  try {
    return new Date(lastSaleAt).toLocaleDateString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return new Date(lastSaleAt).toISOString().slice(0, 10);
  }
}

function formatSalePace(sold: number, windowDays = 30): string {
  if (!sold || sold <= 0 || windowDays <= 0) return '—';
  const perDay = sold / windowDays;
  if (perDay >= 1) {
    return `${perDay % 1 === 0 ? perDay.toFixed(0) : perDay.toFixed(1)} / يوم`;
  }
  const perWeek = perDay * 7;
  return `${perWeek.toFixed(perWeek >= 10 ? 0 : 1)} / أسبوع`;
}

function getDaysInYearMonth(yearMonth: string): number {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

function LensPowerCell({
  sheetId,
  sheetName,
  sph,
  cyl,
  compact = false,
}: {
  sheetId: SheetId;
  sheetName: string;
  sph: string;
  cyl: string;
  compact?: boolean;
}) {
  const signed = getSignedLensPowers(sheetId, sheetName, sph, cyl);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span
        dir="auto"
        className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
      >
        {sheetName}
      </span>
      <div
        dir="ltr"
        className={`inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap [unicode-bidi:isolate] ${
          compact ? 'text-xs' : 'text-xs sm:text-sm'
        }`}
      >
        <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
          <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400">
            SPH
          </span>
          <span
            dir="ltr"
            className="font-bold text-slate-900 dark:text-slate-100 [unicode-bidi:isolate]"
          >
            {signed.sph}
          </span>
        </span>
        <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
          /
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
          <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400">
            CYL
          </span>
          <span
            dir="ltr"
            className="font-bold text-slate-900 dark:text-slate-100 [unicode-bidi:isolate]"
          >
            {signed.cyl}
          </span>
        </span>
      </div>
    </div>
  );
}

function DepletionBadge({ item }: { item: MonthlyFastItem }) {
  const currentQty = item.currentQty ?? 0;
  if (currentQty <= 0) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 whitespace-nowrap">
        نفذت
      </span>
    );
  }
  if (item.coverageDays === null || item.coverageDays === undefined) {
    return <span className="text-slate-400">—</span>;
  }
  if (item.coverageDays <= 7) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/70 whitespace-nowrap">
        ~{item.coverageDays} {item.coverageDays === 1 ? 'يوم' : item.coverageDays === 2 ? 'يومين' : item.coverageDays <= 10 ? 'أيام' : 'يوم'}
      </span>
    );
  }
  if (item.coverageDays <= 14) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/70 whitespace-nowrap">
        ~{item.coverageDays} يوم
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium font-mono tabular-nums bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 whitespace-nowrap">
      ~{item.coverageDays} يوم
    </span>
  );
}

export function MonthlyStatsView({
  data,
  onClearSales,
  onOpenOrderSlip,
}: MonthlyStatsViewProps) {
  const [month, setMonth] = useState(() => toLocalYearMonth(Date.now()));
  const [slowDays, setSlowDays] = useState<number>(60);
  const [confirmClear, setConfirmClear] = useState(false);
  const [depletionFilter, setDepletionFilter] = useState<DepletionFilter>('all');
  const [topRange, setTopRange] = useState<TopSellerRange>('30d');

  const stats = useMemo(
    () => computeMonthlyStats(data, month, slowDays),
    [data, month, slowDays],
  );
  const salesTrend = useMemo(() => computeLast30DaysSalesTrend(data.sales), [data.sales]);

  const depletionCounts = useMemo(() => {
    let out = 0;
    let critical = 0;
    let warning = 0;
    for (const item of stats.runningOutFast) {
      if (item.depletionStatus === 'out') out += 1;
      else if (item.depletionStatus === 'critical') critical += 1;
      else if (item.depletionStatus === 'warning') warning += 1;
    }
    return {
      all: stats.runningOutFast.length,
      urgent: out + critical + warning,
      out,
      critical,
    };
  }, [stats.runningOutFast]);

  const filteredRunningOut = useMemo(() => {
    if (depletionFilter === 'all') return stats.runningOutFast;
    if (depletionFilter === 'out') {
      return stats.runningOutFast.filter((item) => item.depletionStatus === 'out');
    }
    if (depletionFilter === 'critical') {
      return stats.runningOutFast.filter((item) => item.depletionStatus === 'critical');
    }
    return stats.runningOutFast.filter((item) => item.depletionStatus !== 'ok');
  }, [stats.runningOutFast, depletionFilter]);

  const topSellers = topRange === '30d' ? stats.fastSold30d : stats.fastMoving;
  const topSellerWindowDays = topRange === '30d' ? 30 : getDaysInYearMonth(month);

  return (
    <section className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            إحصائيات المبيعات والمخزون
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            <span>
              تحليل حركة البيع آخر 30 يومًا ومقارنة المخزون الحالي
            </span>
            {stats.fromSummary && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-300">
                  ملخص شهري محفوظ ({month})
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="stats-month" className="text-sm text-slate-600 dark:text-slate-300">
            الشهر:
          </label>
          <input
            id="stats-month"
            type="month"
            dir="ltr"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-1.5 text-sm font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-blue-500"
          />

          <label htmlFor="stats-slow-days" className="text-sm text-slate-600 dark:text-slate-300">
            فترة الركود:
          </label>
          <select
            id="stats-slow-days"
            value={slowDays}
            onChange={(e) => setSlowDays(Number(e.target.value))}
            className="px-2.5 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-blue-500"
          >
            <option value={30}>30 يومًا</option>
            <option value={60}>60 يومًا</option>
            <option value={90}>90 يومًا</option>
          </select>

          {data.sales.length > 0 && (
            <button
              type="button"
              onClick={() => downloadCsvFile(`sales-${month}.csv`, buildSalesCsv(data, { yearMonth: month }))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-blue-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>تصدير المبيعات CSV</span>
            </button>
          )}

          {data.sales.length > 0 && !confirmClear && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>مسح سجل المبيعات</span>
            </button>
          )}
        </div>
      </div>

      {confirmClear && (
        <div
          role="alertdialog"
          aria-labelledby="clear-sales-title"
          className="flex flex-wrap items-center justify-between gap-3 p-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl"
        >
          <p id="clear-sales-title" className="text-sm font-medium text-red-900 dark:text-red-200">
            هل تريد مسح سجل المبيعات الحالي؟ ستُحفظ الملخصات الشهرية قبل المسح.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClearSales();
                setConfirmClear(false);
              }}
              className="px-3.5 py-1.5 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
            >
              تأكيد المسح
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="px-3 py-1.5 text-sm font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">مبيعات آخر 30 يومًا</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.totalSold30d}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            آخر 7 أيام:{' '}
            <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {stats.totalSold7d}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setDepletionFilter(depletionCounts.urgent > 0 ? 'urgent' : 'all')}
          className={`text-right bg-white dark:bg-slate-900 border rounded-xl px-4 py-3 space-y-1 transition-colors ${
            depletionCounts.urgent > 0
              ? 'border-amber-300 dark:border-amber-800 hover:border-amber-500'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">بتخلص قريبًا / نفذت</div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums ${
              depletionCounts.out > 0
                ? 'text-red-600 dark:text-red-400'
                : depletionCounts.urgent > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {depletionCounts.urgent}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            نفذت:{' '}
            <strong className="font-mono tabular-nums text-red-600 dark:text-red-400">
              {depletionCounts.out}
            </strong>{' '}
            · حرجة:{' '}
            <strong className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {depletionCounts.critical}
            </strong>
          </div>
        </button>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي شهر <span className="font-mono" dir="ltr">{month}</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            {stats.totalSoldUnits}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            مقاسات مباعة:{' '}
            <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {stats.distinctSoldCount}
            </strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 space-y-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">مخزون راكد</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.slowMoving.length}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            بلا حركة منذ {stats.slowDays} يومًا
          </div>
        </div>
      </div>

      {/* Running Out Fast (Depletion Priority — Rolling 30 Days vs Current Stock) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <AlertTriangle
                className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                عدسات بتخلص بسرعة
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              مرتبة حسب الأقرب للنفاذ بناءً على معدل بيع آخر 30 يومًا مقارنة بالمخزون المتبقي
            </p>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="تصفية العدسات القريبة من النفاذ"
          >
            {(
              [
                { id: 'all', label: `الكل (${depletionCounts.all})` },
                { id: 'urgent', label: `تحتاج طلب (${depletionCounts.urgent})` },
                { id: 'out', label: `نفذت (${depletionCounts.out})` },
                { id: 'critical', label: `≤ 7 أيام (${depletionCounts.critical})` },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                aria-pressed={depletionFilter === btn.id}
                onClick={() => setDepletionFilter(btn.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  depletionFilter === btn.id
                    ? btn.id === 'out'
                      ? 'bg-red-600 text-white border-red-600'
                      : btn.id === 'urgent' || btn.id === 'critical'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {btn.label}
              </button>
            ))}
            {onOpenOrderSlip && (
              <button
                type="button"
                onClick={onOpenOrderSlip}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors whitespace-nowrap"
              >
                <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                <span>طلب عدسات</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                <th scope="col" className="px-4 py-2.5">العدسة</th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">المتبقي بالمخزن</th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">مبيعات 30 يوم</th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">معدل السحب</th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">متوقع تخلص خلال</th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">آخر بيع</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRunningOut.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                    {stats.runningOutFast.length === 0
                      ? 'لا توجد مبيعات مسجلة خلال آخر 30 يومًا. عند تقليل الكميات مع تفعيل وضع البيع ستظهر العدسات القريبة من النفاذ هنا تلقائيًا.'
                      : 'لا توجد عدسات مطابقة للتصفية المختارة.'}
                  </td>
                </tr>
              ) : (
                filteredRunningOut.map((item) => {
                  const qty = item.currentQty ?? 0;
                  const threshold = data.lowThresholds[item.sheetId] ?? 0;
                  const isLow = qty > 0 && (qty <= threshold || item.depletionStatus === 'critical');
                  return (
                    <tr
                      key={`dep-${item.sheetId}|${item.sph}|${item.cyl}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">
                        <LensPowerCell
                          sheetId={item.sheetId}
                          sheetName={data.sheets[item.sheetId]?.name || item.sheetId}
                          sph={item.sph}
                          cyl={item.cyl}
                        />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            qty <= 0
                              ? 'text-red-600 dark:text-red-400'
                              : isLow
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {qty}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                            {item.sold30d ?? 0}
                          </span>
                          {(item.sold7d ?? 0) > 0 && (
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              (7ي: {item.sold7d})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatSalePace(item.sold30d ?? 0, 30)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <DepletionBadge item={item} />
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatLastSaleDate(item.lastSaleAt, true)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fast Sellers & Slow Moving side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Top / Fastest Sellers */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                الأكثر والأسرع بيعًا
              </h2>
            </div>

            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              role="group"
              aria-label="فترة الأكثر بيعًا"
            >
              <button
                type="button"
                aria-pressed={topRange === '30d'}
                onClick={() => setTopRange('30d')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  topRange === '30d'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                آخر 30 يومًا
              </button>
              <button
                type="button"
                aria-pressed={topRange === 'month'}
                onClick={() => setTopRange('month')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  topRange === 'month'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                شهر <span className="font-mono" dir="ltr">{month}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                  <th scope="col" className="px-3 py-2.5 w-8 text-center">#</th>
                  <th scope="col" className="px-3 py-2.5">العدسة</th>
                  <th scope="col" className="px-3 py-2.5 whitespace-nowrap">المباع</th>
                  <th scope="col" className="px-3 py-2.5 whitespace-nowrap">السرعة</th>
                  <th scope="col" className="px-3 py-2.5 whitespace-nowrap">المتبقي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {topSellers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                      {topRange === 'month' && stats.fromSummary
                        ? 'يتوفر إجمالي الشهر فقط من الملخص المحفوظ دون تفصيل المقاسات.'
                        : topRange === '30d'
                          ? 'لا توجد مبيعات مسجلة خلال آخر 30 يومًا.'
                          : 'لا توجد مبيعات مسجلة في هذا الشهر.'}
                    </td>
                  </tr>
                ) : (
                  topSellers.map((item, idx) => {
                    const soldQty = topRange === '30d' ? (item.sold30d ?? item.sold) : item.sold;
                    const currentQty = item.currentQty ?? 0;
                    const isTopThree = idx < 3;
                    return (
                      <tr
                        key={`top-${topRange}-${item.sheetId}|${item.sph}|${item.cyl}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold font-mono tabular-nums ${
                              isTopThree
                                ? 'bg-orange-100 dark:bg-orange-950/70 text-orange-700 dark:text-orange-300'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-900 dark:text-slate-100">
                          <div className="space-y-1">
                            <LensPowerCell
                              sheetId={item.sheetId}
                              sheetName={data.sheets[item.sheetId]?.name || item.sheetId}
                              sph={item.sph}
                              cyl={item.cyl}
                              compact
                            />
                            {item.lastSaleAt && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                آخر بيع: {formatLastSaleDate(item.lastSaleAt, true)}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                            {isTopThree && (
                              <Zap className="w-3.5 h-3.5 text-orange-500 shrink-0" aria-hidden="true" />
                            )}
                            {soldQty}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatSalePace(soldQty, topSellerWindowDays)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {currentQty <= 0 ? (
                            <span className="text-xs font-bold text-red-600 dark:text-red-400">
                              نفذت (0)
                            </span>
                          ) : (
                            <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                              {currentQty}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Slow Moving */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Snail className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                الأبطأ مبيعًا (بلا حركة منذ {stats.slowDays} يومًا)
              </h2>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                  <th scope="col" className="px-4 py-2.5">العدسة</th>
                  <th scope="col" className="px-3 py-2.5 whitespace-nowrap">الكمية الحالية</th>
                  <th scope="col" className="px-3 py-2.5 whitespace-nowrap">آخر بيع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {stats.slowMoving.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                      كل المقاسات المتوفرة بالمخزن شهدت حركة بيع خلال آخر {stats.slowDays} يومًا.
                    </td>
                  </tr>
                ) : (
                  stats.slowMoving.map((item) => (
                    <tr key={`slow-${item.sheetId}|${item.sph}|${item.cyl}`}>
                      <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">
                        <LensPowerCell
                          sheetId={item.sheetId}
                          sheetName={data.sheets[item.sheetId]?.name || item.sheetId}
                          sph={item.sph}
                          cyl={item.cyl}
                          compact
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {item.qty}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatLastSaleDate(item.lastSaleAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Last 30 Days Sales Trend Chart (Recharts) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              اتجاهات المبيعات خلال آخر 30 يومًا
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            <span>
              إجمالي آخر 30 يومًا:{' '}
              <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {salesTrend.total30Days}
              </strong>
            </span>
            {salesTrend.peakDay && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  أعلى يوم مبيعًا:{' '}
                  <strong className="font-mono tabular-nums text-blue-600 dark:text-blue-400" dir="ltr">
                    {salesTrend.peakDay.label} ({salesTrend.peakDay.total})
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        {salesTrend.total30Days === 0 ? (
          <div className="h-[220px] flex items-center justify-center text-center px-4 text-sm text-slate-500 dark:text-slate-400">
            لا توجد مبيعات مسجلة خلال آخر 30 يومًا. عند تقليل الكميات مع تفعيل وضع البيع سيظهر الرسم البياني تلقائيًا.
          </div>
        ) : (
          <div dir="ltr" className="w-full min-w-0 h-[280px] pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={salesTrend.days} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesTrendGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1', strokeOpacity: 0.4 }}
                  interval="preserveStartEnd"
                  minTickGap={22}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <Tooltip content={<SalesTrendTooltip data={data} />} />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke="#2563eb"
                  strokeWidth={2.2}
                  fill="url(#salesTrendGradient)"
                  isAnimationActive={false}
                  dot={(props) => {
                    const { cx, cy, payload } = props as {
                      cx?: number;
                      cy?: number;
                      payload?: DailySalesPoint;
                    };
                    if (typeof cx !== 'number' || typeof cy !== 'number' || !payload || payload.total <= 0) {
                      return <g key={`empty-${payload?.dateKey ?? Math.random()}`} />;
                    }
                    return (
                      <circle
                        key={`dot-${payload.dateKey}`}
                        cx={cx}
                        cy={cy}
                        r={4}
                        fill="#2563eb"
                        stroke="#ffffff"
                        strokeWidth={1.5}
                      />
                    );
                  }}
                  activeDot={{ r: 5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        تُحسب المبيعات من حركات البيع والمرتجعات المسجلة، وتُستثنى تعديلات الجرد والتلف والاستلام من إحصائيات البيع.
      </p>
    </section>
  );
}
