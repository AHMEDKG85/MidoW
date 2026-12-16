import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ExternalLink,
  Loader2,
  Package,
  Search,
  Sparkles,
  TrendingUp,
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
import { auth } from '../../lib/firebase';
import type { InvMovement, InvVariant } from '../../inventory/types';
import type {
  CustomerRecord,
  LensInventorySnapshot,
  RepairRecord,
} from '../../types/optics';
import { buildBusinessIntelligence } from '../../utils/midoAiBi';
import type { FashionIntelligenceReport } from '../../utils/midoAiTypes';

interface FashionBiViewProps {
  customers: CustomerRecord[];
  repairs: RepairRecord[];
  variants: InvVariant[];
  movements: InvMovement[];
  lensInventory: LensInventorySnapshot | null;
  contextSnapshot: string;
  initialReport?: FashionIntelligenceReport | null;
  onReportUpdate: (report: FashionIntelligenceReport) => void;
}

const BRAND_PRESETS = [
  'Ray-Ban & Oakley',
  'Gucci & Prada',
  'Cartier & Tom Ford',
  'Dior & Versace',
  'Vogue & Emporio Armani',
];

export const FashionBiView: React.FC<FashionBiViewProps> = ({
  customers,
  repairs,
  variants,
  movements,
  lensInventory,
  contextSnapshot,
  initialReport,
  onReportUpdate,
}) => {
  const [subTab, setSubTab] = useState<'bi' | 'fashion'>('bi');
  const [topic, setTopic] = useState('اتجاهات نظارات 2026 الطبية والشمسية في مصر والعالم');
  const [loadingFashion, setLoadingFashion] = useState(false);
  const [fashionError, setFashionError] = useState('');

  const bi = useMemo(
    () =>
      buildBusinessIntelligence({
        customers,
        repairs,
        variants,
        movements,
        lensInventory,
      }),
    [customers, repairs, variants, movements, lensInventory],
  );

  const runFashionAnalysis = async (customTopic?: string) => {
    const q = (customTopic ?? topic).trim();
    if (!q || loadingFashion) return;
    setLoadingFashion(true);
    setFashionError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const token = await auth.currentUser?.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/assistant/fashion', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          topic: q,
          language: 'ar',
          context: contextSnapshot.slice(0, 6000),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        report?: FashionIntelligenceReport;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.report) {
        throw new Error(data?.error || 'تعذر توليد تحليل الموضة حالياً.');
      }
      onReportUpdate(data.report);
    } catch (err) {
      setFashionError(err instanceof Error ? err.message : 'تعذر تحليل الموضة.');
    } finally {
      setLoadingFashion(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
      {/* Sub-mode switcher */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900/60 p-1">
        <button
          type="button"
          onClick={() => setSubTab('bi')}
          className={`min-h-[36px] rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'bi'
              ? 'bg-white dark:bg-[#15232f] text-[#8f6c1e] dark:text-[#e8cf8b] shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>تحليل الأداء والمبيعات</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('fashion')}
          className={`min-h-[36px] rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'fashion'
              ? 'bg-white dark:bg-[#15232f] text-[#8f6c1e] dark:text-[#e8cf8b] shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>تحليل الموضة والبراندات</span>
        </button>
      </div>

      {subTab === 'bi' ? (
        <div className="space-y-3">
          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-2.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                مبيعات اليوم ({bi.todayOrdersCount} فاتورة)
              </div>
              <div className="text-base font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {bi.todayRevenue.toLocaleString()} ج.م
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-2.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                هذا الشهر ({bi.thisMonthOrders} طلب)
              </div>
              <div className="text-base font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] tabular-nums mt-0.5">
                {bi.thisMonthRevenue.toLocaleString()} ج.م
                {bi.monthGrowthPct !== null && (
                  <span className="ms-1.5 text-[11px]">
                    ({bi.monthGrowthPct >= 0 ? `+${bi.monthGrowthPct}%` : `${bi.monthGrowthPct}%`})
                  </span>
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-2.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                متوسط الفاتورة · التحصيل
              </div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {bi.avgInvoiceValue.toLocaleString()} ج.م · {bi.collectionRatePct}%
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-2.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                عملاء جدد هذا الشهر · لم يستلموا
              </div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {bi.newCustomersThisMonth} جديد · {bi.undeliveredCount} معلق
              </div>
            </div>
          </div>

          {/* 6-Month Revenue Chart */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-100">
              <span className="inline-flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-[#c9a24b]" />
                <span>المبيعات والتحصيل الشهري (آخر 6 شهور)</span>
              </span>
              <span className="text-[11px] text-slate-500 tabular-nums">
                الإجمالي: {bi.totalSales.toLocaleString()} ج.م
              </span>
            </div>
            <div className="h-40 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={bi.monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} width={42} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="الإجمالي"
                    stroke="#c9a24b"
                    fill="#c9a24b"
                    fillOpacity={0.22}
                  />
                  <Area
                    type="monotone"
                    dataKey="collected"
                    name="المحصل"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.14}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Top Sellers + Slow Moving */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 space-y-1.5">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
                الأكثر مبيعاً (الشمبرات والعدسات)
              </h4>
              {bi.topSellingFrames.length === 0 ? (
                <p className="text-[11px] text-slate-500">لا توجد بيانات كافية بعد.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {bi.topSellingFrames.slice(0, 4).map((f) => (
                    <li key={f.name} className="flex justify-between gap-2">
                      <span className="truncate font-semibold">{f.name}</span>
                      <span className="font-mono-num text-[#8f6c1e] dark:text-[#e8cf8b] shrink-0">
                        {f.count}×
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 space-y-1.5">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-amber-600" />
                <span>أصناف راكدة بكميات كبيرة</span>
              </h4>
              {bi.slowMovingFrames.length === 0 ? (
                <p className="text-[11px] text-slate-500">لا توجد موديلات راكدة حالياً.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {bi.slowMovingFrames.slice(0, 4).map((f) => (
                    <li key={f.id} className="flex justify-between gap-2">
                      <span className="truncate">{f.name}</span>
                      <span className="font-mono-num text-amber-700 dark:text-amber-300 shrink-0">
                        {f.qty} قطعة
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Reorder Suggestions */}
          {bi.reorderSuggestions.length > 0 && (
            <div className="rounded-2xl border border-amber-300/70 dark:border-amber-800/60 bg-amber-50/75 dark:bg-[#231d12]/80 p-3 space-y-1.5">
              <h4 className="text-xs font-extrabold text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>اقتراحات إعادة الطلب ({bi.reorderSuggestions.length})</span>
              </h4>
              <div className="space-y-1 text-xs">
                {bi.reorderSuggestions.slice(0, 6).map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-800 dark:text-slate-100 font-semibold">
                      {item.title}
                    </span>
                    <span className="font-mono-num text-amber-800 dark:text-amber-300 shrink-0">
                      اطلب +{item.suggestedOrderQty} (متبقي {item.currentQty})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runFashionAnalysis();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              dir="auto"
              placeholder="موضوع الموضة أو اسم البراند..."
              className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs sm:text-sm"
            />
            <button
              type="submit"
              disabled={loadingFashion || !topic.trim()}
              className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              {loadingFashion ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>تحليل</span>
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {BRAND_PRESETS.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => {
                  const q = `${b} eyewear market & pricing trends Egypt 2026`;
                  setTopic(q);
                  void runFashionAnalysis(q);
                }}
                className="px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
              >
                {b}
              </button>
            ))}
          </div>

          {fashionError && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
              {fashionError}
            </div>
          )}

          {!initialReport && !loadingFashion && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              اضغط «تحليل» لتوليد تقرير من 8 محاور عن موضة النظارات والبراندات في مصر والعالم مع فصل الحقائق الموثقة عن التوقعات التحليلية.
            </div>
          )}

          {initialReport && (
            <div className="space-y-2.5 text-xs" dir="auto">
              <div className="rounded-xl border border-sky-300/70 dark:border-sky-800/60 bg-sky-50/80 dark:bg-sky-950/30 p-2.5 text-sky-900 dark:text-sky-200">
                <strong>منهجية التقرير:</strong> {initialReport.factVsForecastNote}
              </div>

              {[
                { title: '1. اتجاهات السوق المصري', items: initialReport.egyptMarketTrends },
                { title: '2. اتجاهات السوق العالمي', items: initialReport.globalMarketTrends },
                { title: '3. الألوان والخامات الرائجة', items: initialReport.colorsAndMaterials },
                { title: '4. النظارات الطبية مقابل الشمسية', items: initialReport.opticalVsSunTrends },
                { title: '5. شرائح التسعير المحلية (تقدير سوق)', items: initialReport.localPricingTiers },
                { title: '6. توصيات المخزون لمحل Mido', items: initialReport.stockRecommendations },
              ].map(
                (sec) =>
                  sec.items &&
                  sec.items.length > 0 && (
                    <div
                      key={sec.title}
                      className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 space-y-1"
                    >
                      <h4 className="font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                        {sec.title}
                      </h4>
                      <ul className="list-disc ps-4 space-y-1 text-slate-700 dark:text-slate-200 leading-relaxed">
                        {sec.items.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  ),
              )}

              {initialReport.topBrandsAnalysis.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 space-y-2">
                  <h4 className="font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    7. تحليل أبرز البراندات
                  </h4>
                  <div className="grid grid-cols-1 gap-2">
                    {initialReport.topBrandsAnalysis.map((b, i) => (
                      <div key={i} className="rounded-xl border border-slate-200/70 dark:border-slate-700/60 p-2 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-900 dark:text-white">{b.brand}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              b.isVerifiedFact
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {b.isVerifiedFact ? 'موثّق من مصادر' : 'تحليل سوق'}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">{b.positioning}</div>
                        <div className="text-[11px] text-slate-500">
                          الأشكال: {b.popularShapes.join(' · ')} — {b.priceRangeNote}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {initialReport.sources.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 space-y-1.5">
                  <h4 className="font-extrabold text-slate-800 dark:text-slate-100">
                    8. المصادر الموثقة ({initialReport.sources.length})
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {initialReport.sources.map((s) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-full border border-[#c9a24b]/50 bg-[#f9f3e3] dark:bg-[#242017] text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span className="truncate max-w-[200px]">{s.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
