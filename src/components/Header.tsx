import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LiquidThumb } from './LiquidThumb';
import { animateGenieMenu } from './lensEffect';
import {
  Activity,
  Archive,
  BarChart3,
  ChevronDown,
  Disc3,
  Glasses,
  Keyboard,
  Menu,
  MessageCircle,
  Package,
  Plus,
  Send,
  Settings,
  Tag,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { AppPage, NavPage, UiLanguage } from '../types/optics';
import { NAV_TRANSLATIONS, t } from '../utils/i18n';

interface HeaderProps {
  activePage: AppPage;
  onNavigate: (page: NavPage) => void;
  onAddCustomer: (triggerEl?: HTMLElement | null) => void;
  onAddRepair?: () => void;
  onOpenQuickSearch?: () => void;
  onOpenQrDeliver?: () => void;
  onOpenShortcutsGuide?: () => void;
  lang?: UiLanguage;
  onToggleLang?: () => void;
  shopName: string;
  syncIssuesCount?: number;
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
    id: 'lens-inventory',
    label: 'مخزن العدسات',
    shortLabel: 'العدسات',
    subtitle: 'مخزن العدسات البصرية (SPH / CYL) والباركود والجرد',
    icon: Disc3,
    highlight: true,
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
  onAddRepair,
  onOpenQuickSearch,
  onOpenQrDeliver,
  onOpenShortcutsGuide,
  lang = 'ar',
  onToggleLang,
  shopName,
  syncIssuesCount = 0,
  inventoryLowStockCount = 0,
}) => {
  const navLabels = NAV_TRANSLATIONS[lang];
  const localizedAllNavItems = React.useMemo(
    () =>
      ALL_NAV_ITEMS.map((item) => {
        const tr = navLabels[item.id];
        return tr
          ? {
              ...item,
              label: tr.label,
              shortLabel: tr.shortLabel,
              subtitle: tr.subtitle,
            }
          : item;
      }),
    [navLabels]
  );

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
  const togglePinned = (id: NavPage) => {
    const next = barIds.includes(id) ? barIds.filter((x) => x !== id) : [...barIds, id];
    setBarIds(next);
    try {
      localStorage.setItem(BAR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // التخزين غير متاح
    }
  };
  const pageAction =
    activePage === 'customers'
      ? { label: t(lang, 'addCustomer'), run: (el: HTMLElement) => onAddCustomer(el) }
      : activePage === 'repairs' && onAddRepair
      ? { label: t(lang, 'addRepair'), run: () => onAddRepair() }
      : activePage === 'prices'
      ? {
          label: lang === 'en' ? 'Add Item' : 'إضافة صنف',
          run: () => window.dispatchEvent(new Event('mido:add-price-item')),
        }
      : null;
  const hasPageAction = Boolean(pageAction);
  const brandRef = useRef<HTMLAnchorElement | null>(null);
  const brandAnimRef = useRef<Animation | null>(null);
  const prevBrandLayoutRef = useRef<{ left: number; hasAction: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = brandRef.current;
    if (!el) return;

    const prev = prevBrandLayoutRef.current;
    if (!prev) {
      prevBrandLayoutRef.current = {
        left: el.getBoundingClientRect().left,
        hasAction: hasPageAction,
      };
      return;
    }

    if (prev.hasAction === hasPageAction) {
      if (!brandAnimRef.current) {
        prevBrandLayoutRef.current = {
          left: el.getBoundingClientRect().left,
          hasAction: hasPageAction,
        };
      }
      return;
    }

    let currentOffsetX = 0;
    if (brandAnimRef.current) {
      const transform = getComputedStyle(el).transform;
      if (transform && transform !== 'none' && typeof DOMMatrix !== 'undefined') {
        currentOffsetX = new DOMMatrix(transform).m41;
      }
      brandAnimRef.current.cancel();
      brandAnimRef.current = null;
    }

    const nextLeft = el.getBoundingClientRect().left;
    const visualPrevLeft = prev.left + currentOffsetX;
    const dx = visualPrevLeft - nextLeft;
    prevBrandLayoutRef.current = { left: nextLeft, hasAction: hasPageAction };

    if (
      Math.abs(dx) < 2 ||
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const anim = el.animate(
      [
        { transform: `translate3d(${dx.toFixed(1)}px, 0, 0) scale(0.96)` },
        { transform: `translate3d(${(-dx * 0.045).toFixed(1)}px, 0, 0) scale(1.03)`, offset: 0.68 },
        { transform: 'translate3d(0px, 0, 0) scale(1)' },
      ],
      {
        duration: 480,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    );
    brandAnimRef.current = anim;
    anim.onfinish = () => {
      if (brandAnimRef.current === anim) {
        brandAnimRef.current = null;
        if (brandRef.current) {
          prevBrandLayoutRef.current = {
            left: brandRef.current.getBoundingClientRect().left,
            hasAction: hasPageAction,
          };
        }
      }
    };
  }, [hasPageAction, shopName]);

  useEffect(() => {
    const syncBrandRect = () => {
      if (!brandRef.current || brandAnimRef.current) return;
      prevBrandLayoutRef.current = {
        left: brandRef.current.getBoundingClientRect().left,
        hasAction: hasPageAction,
      };
    };
    window.addEventListener('resize', syncBrandRect);
    return () => {
      window.removeEventListener('resize', syncBrandRect);
    };
  }, [hasPageAction]);

  useEffect(() => {
    return () => {
      brandAnimRef.current?.cancel();
    };
  }, []);

  const barItems = barIds.flatMap((id) => localizedAllNavItems.filter((item) => item.id === id));
  const menuItems = localizedAllNavItems.filter((item) => !barIds.includes(item.id));
  const activeMenuItem = menuItems.find((item) => item.id === activePage) ?? null;
  const slotCount = barItems.length + 1;
  const thumbIndex = menuOpen || activeMenuItem ? barItems.length : barIds.indexOf(activePage as NavPage);

  // ضغطة مطوّلة تنقل الصفحة مباشرة بين الشريط والقائمة، بدون رسالة
  const pressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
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
      if (e.button !== 0 || CORE_PAGES.includes(item.id)) return;
      const { clientX, clientY } = e;
      const cancel = () => {
        if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
        pressTimerRef.current = null;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', cancel);
        window.removeEventListener('pointercancel', cancel);
      };
      // السحب يلغي الضغطة المطوّلة، فسحب الفقاعة لا ينقل شيئًا
      const move = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > 8) cancel();
      };
      if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = window.setTimeout(() => {
        cancel();
        longPressedRef.current = true;
        const full = !barIds.includes(item.id) && barIds.filter((id) => !CORE_PAGES.includes(id)).length >= MAX_PINNED;
        if (full) {
          navigator.vibrate?.([30, 60, 30]);
          return;
        }
        navigator.vibrate?.(30);
        closeMenu();
        togglePinned(item.id);
      }, 700);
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
    if (!menuOpen || menuClosing) return;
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
      const anim = animateGenieMenu(menuEl, getActiveTriggerBtn(), 'close', {
        durationMs: 650,
        expressive: true,
      });
      if (anim) {
        menuAnimRef.current = anim;
        anim.onfinish = () => {
          if (menuAnimRef.current === anim) menuAnimRef.current = null;
          finishClose();
        };
      }
    }
    closeTimerRef.current = window.setTimeout(finishClose, 710);
  };

  const toggleMenu = () => {
    if (menuOpen) closeMenu();
    else openMenu();
  };

  useLayoutEffect(() => {
    if (!menuOpen || !menuRef.current) return;
    menuAnimRef.current?.cancel();
    const anim = animateGenieMenu(menuRef.current, getActiveTriggerBtn(), 'open', {
      durationMs: 740,
      expressive: true,
    });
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

  useEffect(() => {
    const onToggleMenuEvent = () => {
      toggleMenu();
    };
    window.addEventListener('mido:toggle-more-menu', onToggleMenuEvent);
    return () => window.removeEventListener('mido:toggle-more-menu', onToggleMenuEvent);
  });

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
      <header className={`lg-header print:hidden sticky ${menuRendered ? 'z-50' : 'z-30'}`}>
        <div
          className={`max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center ${
            pageAction ? 'justify-between' : 'justify-center md:justify-between'
          } gap-2 sm:gap-5`}
        >
          {/* Zone 1: Brand Wordmark */}
          <a
            ref={brandRef}
            href="#customers"
            onClick={(e) => {
              e.preventDefault();
              handleSelectPage('customers');
            }}
            className="flex items-center gap-2 text-base sm:text-lg lg:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 will-change-transform"
          >
            <span className="lg-gold-glass w-9 h-9 rounded-full overflow-hidden ring-1 ring-[#c9a24b]/60 shrink-0 shadow-sm bg-[#14243d]">
              <img
                src="/pwa-192x192.png"
                alt=""
                className="w-full h-full object-cover"
              />
            </span>
            <span>{shopName || 'Mido Optics'}</span>
          </a>

          {/* Zone 2: Top Navigation (ONLY 3 primary items) + Hamburger Menu Button */}
          <div
            className="lg-topbar max-md:contents flex items-center gap-2 sm:gap-4 min-w-0"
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
              aria-label={lang === 'en' ? 'Primary navigation' : 'التنقل الرئيسي'}
              className="hidden md:contents text-xs font-semibold"
            >
              {barItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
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
                    {showLowStockBadge && (
                      <span
                        title={lang === 'en' ? 'Low stock alerts' : 'تنبيهات انخفاض المخزون'}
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
            <div ref={menuContainerRef} className="relative max-md:contents">
              <button
                ref={desktopMenuBtnRef}
                type="button"
                onClick={toggleMenu}
                aria-label={t(lang, 'more')}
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
                  {activeMenuItem ? activeMenuItem.shortLabel : t(lang, 'more')}
                </span>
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
                  aria-label={t(lang, 'allNavTitle')}
                  className={`lg-menu ${menuClosing ? 'is-closing' : ''} fixed inset-x-3 bottom-[calc(86px+env(safe-area-inset-bottom,0px))] top-auto max-h-[min(68vh,500px)] sm:right-auto sm:w-[340px] md:inset-x-auto md:bottom-auto md:absolute md:left-0 md:top-[calc(100%+0.65rem)] md:w-80 md:max-h-[75vh] overflow-y-auto p-2.5 z-50 space-y-1`}
                >
                  <div className="px-3 py-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center justify-between">
                    <span>{t(lang, 'allNavTitle')}</span>
                    <button
                      type="button"
                      onClick={closeMenu}
                      aria-label={t(lang, 'close')}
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
                  {onOpenShortcutsGuide && (
                    <>
                      <div className="my-1.5 border-t border-slate-200/70 dark:border-slate-700/60" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          onOpenShortcutsGuide();
                        }}
                        className="lg-nav-press w-full flex items-center gap-3 px-3 py-2 rounded-2xl text-start text-slate-700 dark:text-slate-200 hover:bg-white/45 dark:hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <span className="w-8 h-8 rounded-xl grid place-items-center shrink-0 bg-[#c9a24b]/15 text-[#a8832f] dark:text-[#e8cf8b]">
                          <Keyboard className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2 text-xs sm:text-sm font-bold leading-tight">
                            <span>{lang === 'en' ? 'Keyboard Shortcuts' : 'اختصارات لوحة المفاتيح'}</span>
                            <kbd dir="ltr" className="px-1.5 py-0.5 rounded bg-slate-900/10 dark:bg-white/10 font-mono text-[10px]">
                              Ctrl+/
                            </kbd>
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-300/80 mt-0.5">
                            {lang === 'en' ? 'View & customize all keys' : 'عرض وتخصيص كل الأزرار'}
                          </span>
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* زر الإضافة يتغير حسب الصفحة، ويختفي في الصفحات التي ليس لها إضافة */}
          <div
            className={
              pageAction
                ? 'shrink-0 min-h-[40px] md:min-w-[140px] flex justify-end'
                : 'hidden md:flex shrink-0 min-h-[40px] md:min-w-[140px] justify-end'
            }
          >
            {pageAction && (
              <button
                key={pageAction.label}
                type="button"
                onClick={(e) => pageAction.run(e.currentTarget)}
                className="lg-reveal-inline lg-gold-glass min-h-[40px] px-3.5 sm:px-4 py-2 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{pageAction.label}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Fixed Bottom Thumb-Zone Tab Bar (< md) */}
      <nav
        aria-label={lang === 'en' ? 'Quick navigation' : 'التنقل السريع'}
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
            aria-label={t(lang, 'more')}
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
            </span>
            <span className="text-[10px] leading-tight whitespace-nowrap">
              {activeMenuItem ? activeMenuItem.shortLabel : t(lang, 'more')}
            </span>
          </button>
        </div>
      </nav>

    </>
  );
};
