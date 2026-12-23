import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { attachLens } from '../../components/lensEffect';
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

  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabThumbRef = useRef<HTMLSpanElement | null>(null);
  const tabBtnRefs = useRef<Partial<Record<ReportTabId, HTMLButtonElement | null>>>({});
  const prevReportRef = useRef<ReportTabId>(activeReport);
  const activeReportRef = useRef<ReportTabId>(activeReport);
  activeReportRef.current = activeReport;
  const pressTimerRef = useRef<number | null>(null);
  const [thumbRect, setThumbRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measureTabThumb = useCallback(() => {
    const bar = tabBarRef.current;
    const btn = tabBtnRefs.current[activeReport];
    if (!bar || !btn) return;
    if (btn.offsetParent === bar) {
      setThumbRect({
        left: btn.offsetLeft,
        top: btn.offsetTop,
        width: btn.offsetWidth,
        height: btn.offsetHeight,
      });
      return;
    }
    const barRect = bar.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setThumbRect({
      left: btnRect.left - barRect.left + bar.scrollLeft,
      top: btnRect.top - barRect.top + bar.scrollTop,
      width: btnRect.width,
      height: btnRect.height,
    });
  }, [activeReport]);

  useEffect(() => {
    return tabThumbRef.current ? attachLens(tabThumbRef.current) : undefined;
  }, []);

  useLayoutEffect(() => {
    measureTabThumb();
  }, [measureTabThumb, lang]);

  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar) return;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureTabThumb())
        : null;
    ro?.observe(bar);
    window.addEventListener('resize', measureTabThumb);
    document.fonts?.ready?.then(() => measureTabThumb()).catch(() => {});
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureTabThumb);
    };
  }, [measureTabThumb]);

  useEffect(() => {
    const btn = tabBtnRefs.current[activeReport];
    const thumb = tabThumbRef.current;
    const changed = prevReportRef.current !== activeReport;
    prevReportRef.current = activeReport;
    if (!changed) return;
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    if (!thumb || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    thumb.classList.add('is-lens');
    const anim = thumb.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.16, 1.24)', offset: 0.3 },
        { transform: 'scale(.97, .98)', offset: 0.78 },
        { transform: 'scale(1)' },
      ],
      { duration: 480, easing: 'ease-out' },
    );
    anim.onfinish = () => thumb.classList.remove('is-lens');
    return () => {
      anim.cancel();
      thumb.classList.remove('is-lens');
    };
  }, [activeReport]);

  useEffect(() => {
    const bar = tabBarRef.current;
    const thumb = tabThumbRef.current;
    if (!bar || !thumb) return;

    let startX: number | null = null;
    let lastX = 0;
    let grabOffset = 0;
    let dragged = false;
    let canDrag = false;
    let suppressUntil = 0;
    let autoScrollRaf = 0;
    let settleAnim: Animation | null = null;
    let currentTarget: ReportTabId | null = null;
    let highlightedBtn: HTMLButtonElement | null = null;

    const clearHighlight = () => {
      highlightedBtn?.removeAttribute('data-drag-target');
      highlightedBtn = null;
    };

    const clearPressTimer = () => {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current);
        pressTimerRef.current = null;
      }
    };

    const stopAutoScroll = () => {
      if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = 0;
      }
    };

    const getOrderedButtons = (): Array<{ id: ReportTabId; el: HTMLButtonElement }> => {
      const out: Array<{ id: ReportTabId; el: HTMLButtonElement }> = [];
      for (const [id, el] of Object.entries(tabBtnRefs.current)) {
        if (el && el.offsetParent === bar) {
          out.push({ id: id as ReportTabId, el });
        }
      }
      out.sort((a, b) => a.el.offsetLeft - b.el.offsetLeft);
      return out;
    };

    const clientXToBarLeft = (clientX: number, refBtn: HTMLButtonElement): number =>
      clientX - refBtn.getBoundingClientRect().left + refBtn.offsetLeft;

    const findClosestButton = (
      centerX: number,
      buttons: Array<{ id: ReportTabId; el: HTMLButtonElement }>,
    ) => {
      let best = buttons[0];
      let bestDist = Infinity;
      for (const item of buttons) {
        const cx = item.el.offsetLeft + item.el.offsetWidth / 2;
        const d = Math.abs(centerX - cx);
        if (d < bestDist) {
          bestDist = d;
          best = item;
        }
      }
      return best;
    };

    const updateThumbAtClientX = (clientX: number, velocityDx: number) => {
      const buttons = getOrderedButtons();
      if (!buttons.length) return;
      const first = buttons[0].el;
      const last = buttons[buttons.length - 1].el;
      const pointerX = clientXToBarLeft(clientX, first);
      const currentWidth = thumb.offsetWidth || first.offsetWidth;
      const minLeft = first.offsetLeft;
      const maxLeft = Math.max(minLeft, last.offsetLeft + last.offsetWidth - currentWidth);
      const clampedLeft = Math.min(maxLeft, Math.max(minLeft, pointerX - grabOffset));
      const closest = findClosestButton(clampedLeft + currentWidth / 2, buttons);
      currentTarget = closest.id;

      if (highlightedBtn !== closest.el) {
        highlightedBtn?.removeAttribute('data-drag-target');
        closest.el.setAttribute('data-drag-target', 'true');
        highlightedBtn = closest.el;
      }

      const stretch = Math.min(0.12, Math.abs(velocityDx) * 0.007);
      thumb.style.left = `${clampedLeft}px`;
      thumb.style.width = `${closest.el.offsetWidth}px`;
      thumb.style.transform = `scale(${(1.14 + stretch).toFixed(3)}, ${(1.26 - stretch * 0.3).toFixed(3)})`;
    };

    const startAutoScrollIfNeeded = () => {
      if (autoScrollRaf) return;
      const step = () => {
        if (!dragged || startX === null) {
          autoScrollRaf = 0;
          return;
        }
        const rect = bar.getBoundingClientRect();
        const edge = 38;
        let delta = 0;
        if (lastX < rect.left + edge) {
          delta = -Math.max(2, ((rect.left + edge - lastX) / edge) * 9);
        } else if (lastX > rect.right - edge) {
          delta = Math.max(2, ((lastX - (rect.right - edge)) / edge) * 9);
        }
        if (delta !== 0 && bar.scrollWidth > bar.clientWidth + 2) {
          bar.scrollLeft += delta;
          updateThumbAtClientX(lastX, 0);
        }
        autoScrollRaf = requestAnimationFrame(step);
      };
      autoScrollRaf = requestAnimationFrame(step);
    };

    const playSettle = () => {
      settleAnim?.cancel();
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        thumb.classList.remove('is-lens');
        return;
      }
      thumb.classList.add('is-lens');
      const anim = thumb.animate(
        [
          { transform: 'scale(1.14, 1.24)' },
          { transform: 'scale(.97, .98)', offset: 0.65 },
          { transform: 'scale(1)' },
        ],
        { duration: 340, easing: 'cubic-bezier(.34,1.45,.5,1)' },
      );
      settleAnim = anim;
      anim.onfinish = () => {
        if (settleAnim === anim) settleAnim = null;
        thumb.classList.remove('is-lens');
      };
    };

    const onMove = (event: PointerEvent) => {
      if (startX === null || !canDrag) return;
      if (!dragged && Math.abs(event.clientX - startX) < 5) return;
      clearPressTimer();
      dragged = true;
      const dx = event.clientX - lastX;
      lastX = event.clientX;
      thumb.classList.remove('is-pressed');
      thumb.classList.add('is-lens', 'is-dragging');
      updateThumbAtClientX(event.clientX, dx);
      startAutoScrollIfNeeded();
    };

    const onEnd = (event: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      stopAutoScroll();
      clearHighlight();
      startX = null;
      thumb.classList.remove('is-pressed', 'is-dragging');
      thumb.style.transform = '';

      if (!dragged) {
        if (event.type !== 'pointerup') {
          thumb.classList.remove('is-lens');
          return;
        }
        clearPressTimer();
        pressTimerRef.current = window.setTimeout(() => {
          thumb.classList.remove('is-lens');
          pressTimerRef.current = null;
        }, 200);
        return;
      }

      dragged = false;
      suppressUntil = Date.now() + 350;
      const buttons = getOrderedButtons();
      const target =
        event.type === 'pointerup' && currentTarget ? currentTarget : activeReportRef.current;
      const targetBtn =
        buttons.find((b) => b.id === target)?.el ?? tabBtnRefs.current[activeReportRef.current];
      if (targetBtn) {
        thumb.style.left = `${targetBtn.offsetLeft}px`;
        thumb.style.width = `${targetBtn.offsetWidth}px`;
      }

      if (event.type === 'pointerup' && target !== activeReportRef.current) {
        setActiveReport(target);
      } else {
        playSettle();
      }
      currentTarget = null;
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const btn = (event.target as HTMLElement | null)?.closest('button');
      if (!btn || !bar.contains(btn)) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      settleAnim?.cancel();
      clearPressTimer();
      stopAutoScroll();

      const activeBtn = tabBtnRefs.current[activeReportRef.current];
      const overflows = bar.scrollWidth > bar.clientWidth + 2;
      const isActiveBtn = btn === activeBtn || btn.getAttribute('aria-selected') === 'true';
      canDrag = isActiveBtn || event.pointerType === 'mouse' || !overflows;

      thumb.classList.add('is-lens', 'is-pressed');

      if (!canDrag) {
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
        return;
      }

      const buttons = getOrderedButtons();
      const refBtn = buttons[0]?.el || (btn as HTMLButtonElement);
      const pointerX = clientXToBarLeft(event.clientX, refBtn);
      const thumbLeft = activeBtn ? activeBtn.offsetLeft : thumb.offsetLeft;
      const thumbWidth = activeBtn ? activeBtn.offsetWidth : thumb.offsetWidth;

      startX = event.clientX;
      lastX = event.clientX;
      grabOffset = isActiveBtn
        ? Math.min(Math.max(0, pointerX - thumbLeft), Math.max(12, thumbWidth))
        : thumbWidth / 2;
      currentTarget = activeReportRef.current;

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };

    const onClickCapture = (event: MouseEvent) => {
      if (event.isTrusted && Date.now() < suppressUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onDragStart = (event: Event) => event.preventDefault();

    bar.addEventListener('pointerdown', onDown);
    bar.addEventListener('click', onClickCapture, true);
    bar.addEventListener('dragstart', onDragStart);

    return () => {
      clearPressTimer();
      stopAutoScroll();
      clearHighlight();
      settleAnim?.cancel();
      thumb.classList.remove('is-pressed', 'is-dragging', 'is-lens');
      thumb.style.transform = '';
      bar.removeEventListener('pointerdown', onDown);
      bar.removeEventListener('click', onClickCapture, true);
      bar.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, []);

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

      {/* Report Selector Tabs — Single Row with Floating Liquid Glass Pill */}
      <div
        ref={tabBarRef}
        role="tablist"
        aria-label={lang === 'en' ? 'Report types' : 'أنواع التقارير'}
        className="lg-inv-nav lg-report-nav flex items-center gap-0.5 overflow-x-auto flex-nowrap"
      >
        <span
          ref={tabThumbRef}
          aria-hidden="true"
          data-liquid-thumb="true"
          className="lg-inv-thumb lg-report-thumb"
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
        {reportTabs.map((t) => {
          const active = activeReport === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabBtnRefs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveReport(t.id)}
              className={`lg-inv-btn relative h-[36px] px-3.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'text-[#7a5812] dark:text-[#f5dfa0] font-extrabold'
                  : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'en' ? t.en : t.ar}
            </button>
          );
        })}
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
