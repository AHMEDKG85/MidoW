import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ClipboardCheck,
  Cloud,
  CloudOff,
  Download,
  Glasses,
  Layers,
  PackageX,
  Plus,
  QrCode,
  RefreshCw,
  Search,
} from 'lucide-react';
import { attachLens } from '../../components/lensEffect';
import type { SheetId, SyncStatus, TabId } from '../types/inventory';

interface TopNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  sheetTabs: Array<{ id: SheetId; name: string }>;
  onOpenAddSheet: () => void;
  finishedCount: number;
  lowAlertCount: number;
  activeAuditCount?: number;
  syncStatus?: SyncStatus;
  isSignedIn?: boolean;
  onSyncNow?: () => void;
}

export function TopNav({
  activeTab,
  onSelectTab,
  sheetTabs,
  onOpenAddSheet,
  finishedCount,
  lowAlertCount,
  activeAuditCount = 0,
  syncStatus = 'local',
  isSignedIn = false,
  onSyncNow,
}: TopNavProps) {
  const staticItems: Array<{ id: TabId; label: string; icon: typeof Search; count?: number }> = [
    { id: 'fin', label: 'الخلصانة', icon: PackageX, count: finishedCount },
    { id: 'search', label: 'بحث', icon: Search },
    { id: 'stats', label: 'الإحصائيات', icon: BarChart3 },
    { id: 'audit', label: 'الجرد', icon: ClipboardCheck, count: activeAuditCount },
    { id: 'qr', label: 'أكواد QR', icon: QrCode },
    { id: 'cloud', label: 'نسخ احتياطي', icon: Download },
  ];

  const navRef = useRef<HTMLElement>(null);
  const navThumbRef = useRef<HTMLSpanElement>(null);
  const navBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;
  const onSelectTabRef = useRef(onSelectTab);
  onSelectTabRef.current = onSelectTab;
  const prevNavTabRef = useRef<TabId>(activeTab);
  const pressTimerRef = useRef<number | null>(null);

  const [thumbRect, setThumbRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measureNavThumb = useCallback(() => {
    const nav = navRef.current;
    const btn = navBtnRefs.current[activeTabRef.current];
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
  }, []);

  useEffect(() => {
    return navThumbRef.current ? attachLens(navThumbRef.current) : undefined;
  }, []);

  useLayoutEffect(() => {
    measureNavThumb();
  }, [measureNavThumb, activeTab, sheetTabs, finishedCount, lowAlertCount, activeAuditCount]);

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
    const nav = navRef.current;
    const thumb = navThumbRef.current;
    if (!nav || !thumb) return;

    let startX: number | null = null;
    let lastX = 0;
    let grabOffset = 0;
    let dragged = false;
    let canDrag = false;
    let suppressUntil = 0;
    let autoScrollRaf = 0;
    let settleAnim: Animation | null = null;
    let currentTargetTab: TabId | null = null;
    let hoveredBtn: HTMLButtonElement | null = null;

    const clearHoverTarget = () => {
      if (hoveredBtn) {
        hoveredBtn.removeAttribute('data-drag-target');
        hoveredBtn = null;
      }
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

    const getOrderedButtons = (): Array<{ id: TabId; el: HTMLButtonElement }> => {
      const out: Array<{ id: TabId; el: HTMLButtonElement }> = [];
      for (const [id, el] of Object.entries(navBtnRefs.current)) {
        if (el && el.isConnected && el.offsetParent === nav) {
          out.push({ id: id as TabId, el });
        }
      }
      out.sort((a, b) => a.el.offsetLeft - b.el.offsetLeft);
      return out;
    };

    const clientXToNavLeft = (clientX: number, refBtn: HTMLButtonElement): number =>
      clientX - refBtn.getBoundingClientRect().left + refBtn.offsetLeft;

    const findClosestButton = (
      centerX: number,
      buttons: Array<{ id: TabId; el: HTMLButtonElement }>,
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
      const pointerX = clientXToNavLeft(clientX, first);
      const currentWidth = thumb.offsetWidth || first.offsetWidth;
      const minLeft = first.offsetLeft;
      const maxLeft = Math.max(minLeft, last.offsetLeft + last.offsetWidth - currentWidth);
      const clampedLeft = Math.min(maxLeft, Math.max(minLeft, pointerX - grabOffset));
      const closest = findClosestButton(clampedLeft + currentWidth / 2, buttons);
      currentTargetTab = closest.id;

      if (hoveredBtn !== closest.el) {
        clearHoverTarget();
        hoveredBtn = closest.el;
        hoveredBtn.setAttribute('data-drag-target', 'true');
      }

      const stretch = Math.min(0.14, Math.abs(velocityDx) * 0.008);
      thumb.style.left = `${clampedLeft}px`;
      thumb.style.width = `${closest.el.offsetWidth}px`;
      thumb.style.transform = `scale(${(1.26 + stretch).toFixed(3)}, ${(1.42 - stretch * 0.35).toFixed(3)})`;
    };

    const startAutoScrollIfNeeded = () => {
      if (autoScrollRaf) return;
      const step = () => {
        if (!dragged || startX === null) {
          autoScrollRaf = 0;
          return;
        }
        const rect = nav.getBoundingClientRect();
        const edge = 40;
        let delta = 0;
        if (lastX < rect.left + edge) {
          delta = -Math.max(2, ((rect.left + edge - lastX) / edge) * 9);
        } else if (lastX > rect.right - edge) {
          delta = Math.max(2, ((lastX - (rect.right - edge)) / edge) * 9);
        }
        if (delta !== 0 && nav.scrollWidth > nav.clientWidth + 2) {
          nav.scrollLeft += delta;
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
          { transform: 'scale(1.2, 1.32)' },
          { transform: 'scale(.96, .98)', offset: 0.65 },
          { transform: 'scale(1)' },
        ],
        { duration: 360, easing: 'cubic-bezier(.34,1.45,.5,1)' },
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
      clearHoverTarget();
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
        }, 220);
        return;
      }

      dragged = false;
      suppressUntil = Date.now() + 350;
      const buttons = getOrderedButtons();
      const target =
        event.type === 'pointerup' && currentTargetTab
          ? currentTargetTab
          : activeTabRef.current;
      const targetBtn =
        buttons.find((b) => b.id === target)?.el ?? navBtnRefs.current[activeTabRef.current];
      if (targetBtn) {
        thumb.style.left = `${targetBtn.offsetLeft}px`;
        thumb.style.width = `${targetBtn.offsetWidth}px`;
      }

      if (event.type === 'pointerup' && target !== activeTabRef.current) {
        onSelectTabRef.current(target);
      } else {
        playSettle();
      }
      currentTargetTab = null;
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const btn = (event.target as HTMLElement | null)?.closest('button');
      if (!btn || !nav.contains(btn)) return;
      if (btn.dataset.lensAction === 'add') return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      settleAnim?.cancel();
      clearPressTimer();
      stopAutoScroll();
      clearHoverTarget();

      const activeBtn = navBtnRefs.current[activeTabRef.current];
      const isOverflows = nav.scrollWidth > nav.clientWidth + 2;
      const isActiveBtn = btn === activeBtn || btn.getAttribute('aria-current') === 'page';
      canDrag = isActiveBtn || event.pointerType === 'mouse' || !isOverflows;

      thumb.classList.add('is-lens', 'is-pressed');

      if (!canDrag) {
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
        return;
      }

      const buttons = getOrderedButtons();
      const refBtn = buttons[0]?.el || (btn as HTMLButtonElement);
      const pointerX = clientXToNavLeft(event.clientX, refBtn);
      const thumbLeft = activeBtn ? activeBtn.offsetLeft : thumb.offsetLeft;
      const thumbWidth = activeBtn ? activeBtn.offsetWidth : thumb.offsetWidth;

      startX = event.clientX;
      lastX = event.clientX;
      grabOffset = Math.min(
        Math.max(0, pointerX - thumbLeft),
        Math.max(12, thumbWidth),
      );
      if (!isActiveBtn) {
        grabOffset = thumbWidth / 2;
      }
      currentTargetTab = activeTabRef.current;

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

    nav.addEventListener('pointerdown', onDown);
    nav.addEventListener('click', onClickCapture, true);
    nav.addEventListener('dragstart', onDragStart);

    return () => {
      clearPressTimer();
      stopAutoScroll();
      clearHoverTarget();
      settleAnim?.cancel();
      thumb.classList.remove('is-pressed', 'is-dragging', 'is-lens');
      thumb.style.transform = '';
      nav.removeEventListener('pointerdown', onDown);
      nav.removeEventListener('click', onClickCapture, true);
      nav.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, []);

  const syncBadge = (() => {
    if (!isSignedIn && syncStatus === 'local') {
      return {
        label: 'محلي فقط',
        title: 'يعمل محلياً على هذا الجهاز — اضغط لعرض خيارات النسخ والمزامنة',
        cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
        dotCls: 'bg-slate-400',
        icon: 'off' as const,
      };
    }
    if (syncStatus === 'syncing' || syncStatus === 'connecting') {
      return {
        label: syncStatus === 'connecting' ? 'جاري الاتصال...' : 'جاري المزامنة...',
        title: 'جاري مزامنة مخزن العدسات بين جميع الأجهزة',
        cls: 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
        dotCls: 'bg-blue-500 animate-pulse',
        icon: 'spin' as const,
      };
    }
    if (syncStatus === 'offline' || syncStatus === 'pending') {
      return {
        label: syncStatus === 'pending' ? 'بانتظار المزامنة' : 'أوفلاين',
        title: 'سيتم رفع التعديلات تلقائياً لجميع الأجهزة عند توفر الاتصال',
        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
        dotCls: 'bg-amber-500',
        icon: 'off' as const,
      };
    }
    if (syncStatus === 'error') {
      return {
        label: 'خطأ بالمزامنة',
        title: 'تعذرت المزامنة السحابية — اضغط للمراجعة وإعادة المحاولة',
        cls: 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
        dotCls: 'bg-red-500',
        icon: 'off' as const,
      };
    }
    return {
      label: 'متزامن بين الأجهزة',
      title: 'مخزن العدسات متزامن لحظياً على كل الأجهزة — اضغط للتحديث الآن',
      cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
      dotCls: 'bg-emerald-500',
      icon: 'cloud' as const,
    };
  })();

  const handleSyncBadgeClick = () => {
    if (isSignedIn && onSyncNow && syncStatus !== 'error') {
      onSyncNow();
      return;
    }
    onSelectTab('cloud');
  };

  return (
    <header className="relative z-20 bg-white/80 dark:bg-slate-900/75 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 print:hidden">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-3 pb-2 flex items-center justify-between sm:justify-center sm:relative gap-2">
        <div className="flex items-center justify-center gap-2 shrink-0">
          <Glasses className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
          <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            مخزن العدسات
          </span>
        </div>

        <button
          type="button"
          onClick={handleSyncBadgeClick}
          title={syncBadge.title}
          aria-label={syncBadge.title}
          className={`sm:absolute sm:left-6 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${syncBadge.cls}`}
        >
          {syncBadge.icon === 'spin' ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
          ) : syncBadge.icon === 'off' ? (
            <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="whitespace-nowrap">{syncBadge.label}</span>
        </button>
      </div>

      <div className="max-w-[1440px] mx-auto px-2 sm:px-6 pb-3 flex justify-center">
        <nav
          ref={navRef}
          aria-label="الأقسام الرئيسية لمخزن العدسات"
          className="lg-inv-nav lg-lens-top-nav relative flex items-center gap-0.5 overflow-x-auto max-w-full"
        >
          <span
            ref={navThumbRef}
            aria-hidden="true"
            data-liquid-thumb="true"
            data-lens-zoom="1.52"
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

          {sheetTabs.map((sheet) => {
            const isActive = activeTab === sheet.id;
            return (
              <button
                key={sheet.id}
                ref={(el) => {
                  navBtnRefs.current[sheet.id] = el;
                }}
                type="button"
                dir="auto"
                onClick={() => onSelectTab(sheet.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`lg-inv-btn relative flex flex-col items-center justify-center gap-0.5 min-w-[66px] h-[50px] px-2.5 sm:px-3 rounded-full whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-blue-700 dark:text-blue-300 font-bold'
                    : 'text-slate-600 dark:text-slate-300 font-medium'
                }`}
              >
                <Layers className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="text-[10.5px] leading-tight whitespace-nowrap">
                  {sheet.name}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            data-lens-action="add"
            onClick={onOpenAddSheet}
            aria-label="إضافة صفحة عدسات جديدة"
            title="إضافة صفحة جديدة"
            className="lg-inv-btn relative flex flex-col items-center justify-center gap-0.5 min-w-[54px] h-[50px] px-2.5 rounded-full text-blue-700 dark:text-blue-300 font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Plus className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="text-[10.5px] leading-tight whitespace-nowrap">إضافة</span>
          </button>

          <span
            className="h-6 w-px bg-slate-400/30 dark:bg-white/15 mx-0.5 shrink-0"
            aria-hidden="true"
          />

          {staticItems.map((item) => {
            const isActive = activeTab === item.id;
            const Icon = item.icon;
            const hasAlertBadge = item.id === 'fin' && lowAlertCount > 0;
            const badgeCount =
              typeof item.count === 'number' && item.count > 0
                ? item.count
                : hasAlertBadge
                  ? lowAlertCount
                  : undefined;

            return (
              <button
                key={item.id}
                ref={(el) => {
                  navBtnRefs.current[item.id] = el;
                }}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={
                  hasAlertBadge
                    ? `${item.label} - تنبيهات المخزون المنخفض ${lowAlertCount}`
                    : item.label
                }
                className={`lg-inv-btn relative flex flex-col items-center justify-center gap-0.5 min-w-[66px] h-[50px] px-2.5 sm:px-3 rounded-full whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-blue-700 dark:text-blue-300 font-bold'
                    : 'text-slate-600 dark:text-slate-300 font-medium'
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                  {badgeCount !== undefined && (
                    <span
                      className={`absolute -top-1.5 -right-3.5 min-w-[15px] h-[15px] px-1 rounded-md text-white text-[9px] font-extrabold inline-flex items-center justify-center gap-0.5 tabular-nums ${
                        item.id === 'fin' && (item.count ?? 0) === 0
                          ? 'bg-amber-600'
                          : 'bg-red-600'
                      }`}
                    >
                      {hasAlertBadge && (item.count ?? 0) === 0 && (
                        <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{badgeCount > 99 ? '99+' : badgeCount}</span>
                    </span>
                  )}
                </span>
                <span className="text-[10.5px] leading-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
