import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LiquidThumb } from './LiquidThumb';
import { animateGenieMenu } from './lensEffect';
import {
  Activity,
  Archive,
  BarChart3,
  ChevronDown,
  Glasses,
  Menu,
  MessageCircle,
  Package,
  Plus,
  Send,
  Settings,
  Star,
  Tag,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AppPage, NavPage } from '../types/optics';

interface HeaderProps {
  activePage: AppPage;
  onNavigate: (page: NavPage) => void;
  onAddCustomer: (triggerEl?: HTMLElement | null) => void;
  shopName: string;
  syncIssuesCount?: number;
  unreadReviewsCount?: number;
  inventoryLowStockCount?: number;
}

interface NavItemDef {
  id: NavPage;
  label: string;
  shortLabel: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  highlight?: boolean;
}

// كل الصفحات في قائمة واحدة، والمستخدم يختار منها اللي يظهر في الشريط
const ALL_NAV_ITEMS: NavItemDef[] = [
  { id: 'customers', label: 'العملاء', shortLabel: 'العملاء', subtitle: 'سجل العملاء والطلبات', icon: Users },
  { id: 'orders', label: 'متابعة وواتساب', shortLabel: 'الطلبات', subtitle: 'متابعة مراحل الطلبات', icon: Send },
  { id: 'inventory', label: 'المخزون', shortLabel: 'المخزون', subtitle: 'مخزون المحل وتنبيهات النواقص', icon: Package },
  {
    id: 'glasses-catalog',
    label: 'كتالوج النظارات (GitHub)',
    shortLabel: 'الكتالوج',
    subtitle: 'استيراد مخزون النظارات من GitHub وعرض المنتجات',
    icon: Glasses,
    highlight: true,
  },
  {
    id: 'reviews',
    label: 'تقييمات',
    shortLabel: 'تقييمات',
    subtitle: 'تقييمات ورسائل العملاء وطلبات الضبط بعد الاستلام',
    icon: Star,
  },
  {
    id: 'settings',
    label: 'الإعدادات',
    shortLabel: 'الإعدادات',
    subtitle: 'تخصيص رسائل واتساب للعملاء والأعياد والتقييم',
    icon: Settings,
  },
  {
    id: 'repair-orders',
    label: 'واتساب التصليحات',
    shortLabel: 'ت.واتساب',
    subtitle: 'رسائل واتساب ومتابعة مراحل التصليح',
    icon: MessageCircle,
  },
  {
    id: 'repairs',
    label: 'التصليحات',
    shortLabel: 'التصليحات',
    subtitle: 'تسجيل ومتابعة تصليح ولحام النظارات',
    icon: Wrench,
  },
  {
    id: 'archive',
    label: 'أرشيف الطلبات',
    shortLabel: 'الأرشيف',
    subtitle: 'الطلبات المُسلّمة وسجل العملاء السابقين',
    icon: Archive,
  },
  {
    id: 'prices',
    label: 'قائمة الأسعار',
    shortLabel: 'الأسعار',
    subtitle: 'أسعار الشمبرات والعدسات والخدمات',
    icon: Tag,
  },
  {
    id: 'stats',
    label: 'الإحصائيات',
    shortLabel: 'الإحصائيات',
    subtitle: 'ملخص الإيرادات ونمو الطلبات الشهري',
    icon: BarChart3,
  },
  {
    id: 'sync-status',
    label: 'تشخيص وحالة المزامنة',
    shortLabel: 'المزامنة',
    subtitle: 'آخر مزامنة ناجحة، التعديلات المعلقة وسجل أخطاء Firestore',
    icon: Activity,
  },
];

/** العملاء والطلبات أساسيين ومش محسوبين في الحد */
const CORE_PAGES: NavPage[] = ['customers', 'orders'];
const MAX_PINNED = 2;
const DEFAULT_BAR: NavPage[] = ['customers', 'orders', 'repairs'];
const BAR_STORAGE_KEY = 'mido_bar_pages';
const LONG_PRESS_MS = 450;

function loadBar(): NavPage[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(BAR_STORAGE_KEY) || 'null');
    if (Array.isArray(saved)) {
      const valid = [...new Set(saved)].filter((id): id is NavPage =>
        ALL_NAV_ITEMS.some((item) => item.id === id),
      );
      if (valid.filter((id) => !CORE_PAGES.includes(id)).length <= MAX_PINNED) return valid;
    }
  } catch {
    // التخزين غير متاح
  }
  return DEFAULT_BAR;
}

export const Header: React.FC<HeaderProps> = ({
  activePage,
  onNavigate,
  onAddCustomer,
  shopName,
  syncIssuesCount = 0,
  unreadReviewsCount = 0,
  inventoryLowStockCount = 0,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuClosing, setMenuClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const menuAnimRef = useRef<Animation | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const desktopMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileMoreBtnRef = useRef<HTMLButtonElement | null>(null);

  const menuRendered = menuOpen || menuClosing;

  const [barIds, setBarIds] = useState<NavPage[]>(loadBar);
  const barItems = barIds.flatMap((id) => ALL_NAV_ITEMS.filter((item) => item.id === id));
  const menuItems = ALL_NAV_ITEMS.filter((item) => !barIds.includes(item.id));
  const activeMenuItem = menuItems.find((item) => item.id === activePage) ?? null;
  const slotCount = barItems.length + 1;
  const thumbIndex = menuOpen || activeMenuItem ? barItems.length : barIds.indexOf(activePage as NavPage);

  const [pendingMove, setPendingMove] = useState<NavItemDef | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const dialogOpenedAtRef = useRef(0);

  const pendingInBar = pendingMove ? barIds.includes(pendingMove.id) : false;
  const barIsFull =
    pendingMove !== null &&
    !pendingInBar &&
    !CORE_PAGES.includes(pendingMove.id) &&
    barIds.filter((id) => !CORE_PAGES.includes(id)).length >= MAX_PINNED;

  const confirmMove = () => {
    if (!pendingMove || Date.now() - dialogOpenedAtRef.current < 350) return;
    if (!barIsFull) {
      const next = pendingInBar
        ? barIds.filter((id) => id !== pendingMove.id)
        : [...barIds, pendingMove.id];
      setBarIds(next);
      try {
        localStorage.setItem(BAR_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // التخزين غير متاح
      }
    }
    setPendingMove(null);
  };

  const longPressProps = (item: NavItemDef) => ({
    draggable: false,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClickCapture: (e: React.MouseEvent) => {
      if (!longPressedRef.current) return;
      longPressedRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onPointerDown: (e: React.PointerEvent) => {
      longPressedRef.current = false;
      if (e.button !== 0) return;
      const { clientX, clientY } = e;
      const cancel = () => {
        if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
        pressTimerRef.current = null;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', cancel);
        window.removeEventListener('pointercancel', cancel);
      };
      const move = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > 8) cancel();
      };
      if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = window.setTimeout(() => {
        cancel();
        longPressedRef.current = true;
        dialogOpenedAtRef.current = Date.now();
        navigator.vibrate?.(30);
        closeMenu();
        setPendingMove(item);
      }, LONG_PRESS_MS);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', cancel);
      window.addEventListener('pointercancel', cancel);
    },
  });

  const getActiveTriggerBtn = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) {
      return desktopMenuBtnRef.current;
    }
    return mobileMoreBtnRef.current || desktopMenuBtnRef.current;
  };

  const openMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    menuAnimRef.current?.cancel();
    menuAnimRef.current = null;
    setMenuClosing(false);
    setMenuOpen(true);
  };

  const closeMenu = () => {
    if (!menuOpen) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setMenuOpen(false);
      setMenuClosing(false);
      return;
    }
    setMenuOpen(false);
    setMenuClosing(true);
    menuAnimRef.current?.cancel();
    menuAnimRef.current = null;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const finishClose = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setMenuClosing(false);
    };
    const menuEl = menuRef.current;
    if (menuEl) {
      const anim = animateGenieMenu(menuEl, getActiveTriggerBtn(), 'close');
      if (anim) {
        menuAnimRef.current = anim;
        anim.onfinish = () => {
          if (menuAnimRef.current === anim) menuAnimRef.current = null;
          finishClose();
        };
      }
    }
    closeTimerRef.current = window.setTimeout(finishClose, 450);
  };

  const toggleMenu = () => {
    if (menuOpen) closeMenu();
    else openMenu();
  };

  useLayoutEffect(() => {
    if (!menuOpen || !menuRef.current) return;
    menuAnimRef.current?.cancel();
    const anim = animateGenieMenu(menuRef.current, getActiveTriggerBtn(), 'open');
    menuAnimRef.current = anim;
    if (anim) {
      anim.onfinish = () => {
        if (menuAnimRef.current === anim) menuAnimRef.current = null;
      };
    }
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      menuAnimRef.current?.cancel();
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // عداد المخزون يختفي بعد فتح صفحة المخزون، ويرجع فقط لو زاد عدد النواقص
  const [seenLowStock, setSeenLowStock] = useState(() => {
    try {
      return Number(localStorage.getItem('mido_seen_low_stock')) || 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    const count = inventoryLowStockCount;
    // الصفر قد يعني أن البيانات لم تُحمّل بعد، فلا نحفظه
    if (count > 0 && (activePage === 'inventory' || count < seenLowStock)) {
      setSeenLowStock(count);
      try {
        localStorage.setItem('mido_seen_low_stock', String(count));
      } catch {
        // التخزين غير متاح
      }
    }
  }, [activePage, inventoryLowStockCount, seenLowStock]);
  const lowStockBadge =
    activePage !== 'inventory' && inventoryLowStockCount > seenLowStock ? inventoryLowStockCount : 0;

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(target) &&
        !(mobileMoreBtnRef.current && mobileMoreBtnRef.current.contains(target))
      ) {
        closeMenu();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMenu();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleSelectPage = (page: NavPage) => {
    closeMenu();
    onNavigate(page);
  };

  return (
    <>
      {menuRendered && (
        <div
          aria-hidden="true"
          onClick={closeMenu}
          className={`lg-menu-backdrop ${menuClosing ? 'is-closing' : ''}`}
        />
      )}
      <header className={`lg-header sticky ${menuRendered ? 'z-50' : 'z-30'}`}>
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-5">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#customers"
            onClick={(e) => {
              e.preventDefault();
              handleSelectPage('customers');
            }}
            className="flex items-center gap-2 text-base sm:text-lg lg:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <span className="lg-gold-glass w-9 h-9 rounded-full bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white grid place-items-center shadow-sm">
              <Glasses className="w-5 h-5" />
            </span>
            <span>{shopName || 'Mido Optics'}</span>
          </a>

          {/* Zone 2: Top Navigation (ONLY 3 primary items) + Hamburger Menu Button */}
          <div
            className="lg-topbar flex items-center gap-2 sm:gap-4 min-w-0"
            style={{ gridTemplateColumns: `repeat(${slotCount}, ${slotCount > 4 ? 96 : 112}px)` }}
          >
            <LiquidThumb
              className="lg-top-thumb"
              items=".lg-top-item"
              pad={4}
              count={slotCount}
              index={thumbIndex}
            />
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden md:contents text-xs font-semibold"
            >
              {barItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                const showReviewsBadge = item.id === 'reviews' && unreadReviewsCount > 0;
                const showLowStockBadge = item.id === 'inventory' && lowStockBadge > 0;
                return (
                  <a
                    {...longPressProps(item)}
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      handleSelectPage(item.id);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`lg-nav-press lg-top-item py-1.5 border-b-2 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'border-[#c9a24b] text-[#a8832f] dark:text-[#e8cf8b] font-bold'
                        : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{item.label}</span>
                    {showReviewsBadge && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-amber-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                        {unreadReviewsCount > 99 ? '99+' : unreadReviewsCount}
                      </span>
                    )}
                    {showLowStockBadge && (
                      <span
                        title="تنبيهات انخفاض المخزون"
                        className="min-w-[18px] h-[18px] px-1 rounded-md bg-amber-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums"
                      >
                        {lowStockBadge > 99 ? '99+' : lowStockBadge}
                      </span>
                    )}
                  </a>
                );
              })}
            </nav>

            {/* Hamburger Menu Button + Dropdown Drawer */}
            <div ref={menuContainerRef} className="relative">
              <button
                ref={desktopMenuBtnRef}
                type="button"
                onClick={toggleMenu}
                aria-label="القائمة"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                className={`lg-top-item max-md:!hidden min-h-[40px] px-2.5 sm:px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeMenuItem || menuOpen
                    ? 'border-[#c9a24b] bg-[#f9f3e3] dark:bg-[#1f2b36] text-[#8f6c1e] dark:text-[#e8cf8b] shadow-xs'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]/70'
                }`}
              >
                {menuOpen ? (
                  <X className="w-4 h-4 md:w-5 md:h-5 shrink-0" />
                ) : (
                  <Menu className="w-4 h-4 md:w-5 md:h-5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {activeMenuItem ? activeMenuItem.shortLabel : 'القائمة'}
                </span>
                {unreadReviewsCount > 0 && !barIds.includes('reviews') && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-amber-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                    {unreadReviewsCount > 99 ? '99+' : unreadReviewsCount}
                  </span>
                )}
                <ChevronDown
                  className={`hidden sm:inline md:hidden w-3.5 h-3.5 transition-transform ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {menuRendered && (
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label="قائمة الصفحات"
                  className={`lg-menu ${menuClosing ? 'is-closing' : ''} fixed inset-x-3 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] top-auto max-h-[min(68vh,500px)] sm:right-auto sm:w-[340px] md:inset-x-auto md:bottom-auto md:absolute md:left-0 md:top-[calc(100%+0.65rem)] md:w-80 md:max-h-[75vh] overflow-y-auto p-2.5 z-50 space-y-1`}
                >
                  <div className="px-3 py-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                    <span>أقسام النظام</span>
                    <button
                      type="button"
                      onClick={closeMenu}
                      aria-label="إغلاق القائمة"
                      className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 p-1 rounded-full cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {menuItems.map((item, idx) => {
                    const Icon = item.icon;
                    const isActive = activePage === item.id;
                    return (
                      <React.Fragment key={item.id}>
                        {idx > 0 && item.highlight && (
                          <div className="my-1.5 border-t border-slate-200/70 dark:border-slate-700/60" />
                        )}
                        <a
                          {...longPressProps(item)}
                          role="menuitem"
                          href={`#${item.id}`}
                          style={{ '--lg-i': idx } as React.CSSProperties}
                          onClick={(e) => {
                            e.preventDefault();
                            handleSelectPage(item.id);
                          }}
                          aria-current={isActive ? 'page' : undefined}
                          className={`lg-nav-press flex items-start gap-3 px-3 py-2.5 rounded-2xl transition-colors ${
                            isActive
                              ? 'bg-[#c9a24b]/18 text-[#8f6c1e] dark:text-[#f0d998]'
                              : item.highlight
                              ? 'bg-white/45 dark:bg-white/8 text-slate-800 dark:text-slate-100 hover:bg-white/65 dark:hover:bg-white/14'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-white/45 dark:hover:bg-white/10'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 mt-0.5 ${
                              isActive || item.highlight
                                ? 'bg-[#c9a24b]/18 text-[#a8832f] dark:text-[#e8cf8b]'
                                : 'bg-slate-900/5 dark:bg-white/8 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2 text-xs sm:text-sm font-bold leading-tight">
                              <span>{item.label}</span>
                              {item.id === 'reviews' && unreadReviewsCount > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-amber-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                                  {unreadReviewsCount > 99 ? '99+' : unreadReviewsCount}
                                </span>
                              )}
                              {item.id === 'inventory' && lowStockBadge > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-amber-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                                  {lowStockBadge}
                                </span>
                              )}
                              {item.id === 'sync-status' && syncIssuesCount > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-rose-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                                  {syncIssuesCount}
                                </span>
                              )}
                            </span>
                            {item.subtitle && (
                              <span className="block text-[11px] text-slate-600 dark:text-slate-300/85 mt-0.5 leading-snug">
                                {item.subtitle}
                              </span>
                            )}
                          </span>
                        </a>
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Zone 3: Single Primary Action CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={(e) => onAddCustomer(e.currentTarget)}
              className="lg-gold-glass min-h-[40px] px-3.5 sm:px-4 py-2 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة عميل</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Thumb-Zone Tab Bar (< md) */}
      <nav
        aria-label="التنقل السريع"
        className="lg-tabbar md:hidden print:hidden fixed z-40"
      >
        <div
          className="relative grid h-full"
          style={{ gridTemplateColumns: `repeat(${slotCount}, minmax(0, 1fr))` }}
        >
          {/* الكبسولة الزجاجية السائلة التي تنزلق وتنكسر تحت التبويب النشط */}
          <LiquidThumb
            className="lg-tab-thumb"
            items="button"
            count={slotCount}
            index={thumbIndex}
          />
          {barItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                {...longPressProps(item)}
                key={item.id}
                type="button"
                onClick={() => handleSelectPage(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`lg-nav-press relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 rounded-full transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#a8832f] dark:text-[#e8cf8b] font-bold'
                    : 'text-slate-500 dark:text-slate-400 font-medium'
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="w-[22px] h-[22px] shrink-0" />
                  {item.id === 'inventory' && lowStockBadge > 0 && (
                    <span className="absolute -top-1.5 -right-4 min-w-[15px] h-[15px] px-1 rounded-md bg-amber-600 text-white text-[9px] font-extrabold inline-flex items-center justify-center tabular-nums">
                      {lowStockBadge > 99 ? '99+' : lowStockBadge}
                    </span>
                  )}
                </span>
                <span className="text-[10px] leading-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
          <button
            ref={mobileMoreBtnRef}
            type="button"
            onClick={toggleMenu}
            aria-label="المزيد من الصفحات"
            aria-expanded={menuOpen}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 rounded-full transition-colors cursor-pointer ${
              activeMenuItem || menuOpen
                ? 'text-[#a8832f] dark:text-[#e8cf8b] font-bold'
                : 'text-slate-500 dark:text-slate-400 font-medium'
            }`}
          >
            <span className="relative inline-flex">
              {menuOpen ? (
                <X className="w-[22px] h-[22px] shrink-0" />
              ) : (
                <Menu className="w-[22px] h-[22px] shrink-0" />
              )}
              {unreadReviewsCount > 0 && !barIds.includes('reviews') && (
                <span className="absolute -top-1.5 -right-4 min-w-[15px] h-[15px] px-1 rounded-md bg-amber-600 text-white text-[9px] font-extrabold inline-flex items-center justify-center tabular-nums">
                  {unreadReviewsCount > 99 ? '99+' : unreadReviewsCount}
                </span>
              )}
            </span>
            <span className="text-[10px] leading-tight whitespace-nowrap">
              {activeMenuItem ? activeMenuItem.shortLabel : 'القائمة'}
            </span>
          </button>
        </div>
      </nav>

      {pendingMove && (
        <div className="fixed inset-0 z-[60] bg-black/50 grid place-items-center p-6 print:hidden">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تأكيد نقل الصفحة"
            className="w-full max-w-xs rounded-3xl p-5 space-y-4 text-center"
          >
            <p className="text-sm font-bold">
              {barIsFull
                ? `الحد الأقصى صفحتين من القائمة. اضغط مطولاً على واحدة في الشريط ورجّعها الأول.`
                : pendingInBar
                ? `تنقل «${pendingMove.label}» جوه القائمة؟`
                : `تطلّع «${pendingMove.label}» بره القائمة؟`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={confirmMove}
                className="flex-1 min-h-[44px] rounded-full bg-[#b08a35] text-white text-sm font-bold cursor-pointer"
              >
                {barIsFull ? 'تمام' : 'تأكيد'}
              </button>
              {!barIsFull && (
                <button
                  type="button"
                  onClick={() => setPendingMove(null)}
                  className="flex-1 min-h-[44px] rounded-full border border-slate-400/40 text-sm font-bold cursor-pointer"
                >
                  إلغاء
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
