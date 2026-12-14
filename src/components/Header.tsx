import React, { useEffect, useRef, useState } from 'react';
import { LiquidThumb } from './LiquidThumb';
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
  onAddCustomer: () => void;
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

const PRIMARY_NAV_ITEMS: NavItemDef[] = [
  { id: 'customers', label: 'العملاء', shortLabel: 'العملاء', icon: Users },
  { id: 'orders', label: 'متابعة وواتساب', shortLabel: 'الطلبات', icon: Send },
  { id: 'inventory', label: 'المخزون', shortLabel: 'المخزون', icon: Package },
];

const MENU_NAV_ITEMS: NavItemDef[] = [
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
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const mobileMoreBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeMenuItem = MENU_NAV_ITEMS.find((item) => item.id === activePage) ?? null;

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
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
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
    setMenuOpen(false);
    onNavigate(page);
  };

  return (
    <>
      <header className="lg-header sticky z-30">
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
            <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white grid place-items-center shadow-sm">
              <Glasses className="w-5 h-5" />
            </span>
            <span>{shopName || 'Mido Optics'}</span>
          </a>

          {/* Zone 2: Top Navigation (ONLY 3 primary items) + Hamburger Menu Button */}
          <div className="lg-topbar flex items-center gap-2 sm:gap-4 min-w-0">
            <LiquidThumb
              className="lg-top-thumb"
              items=".lg-top-item"
              pad={4}
              index={menuOpen || activeMenuItem ? 3 : PRIMARY_NAV_ITEMS.findIndex((item) => item.id === activePage)}
            />
            <nav
              aria-label="التنقل الرئيسي"
              className="hidden md:contents text-xs font-semibold"
            >
              {PRIMARY_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                const showReviewsBadge = item.id === 'reviews' && unreadReviewsCount > 0;
                const showLowStockBadge = item.id === 'inventory' && lowStockBadge > 0;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      handleSelectPage(item.id);
                    }}
                    aria-current={isActive ? 'page' : undefined}
                    className={`lg-top-item py-1.5 border-b-2 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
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
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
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
                {unreadReviewsCount > 0 && (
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

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="قائمة الصفحات"
                  className="fixed inset-x-3 top-[72px] md:inset-x-auto md:absolute md:left-0 md:top-[calc(100%+0.5rem)] md:w-80 max-h-[75vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] shadow-xl p-2 z-50 space-y-1"
                >
                  <div className="px-3 py-1.5 text-[11px] font-bold text-slate-400 dark:text-slate-500 flex items-center justify-between">
                    <span>أقسام النظام</span>
                    <button
                      type="button"
                      onClick={() => setMenuOpen(false)}
                      aria-label="إغلاق القائمة"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {MENU_NAV_ITEMS.map((item, idx) => {
                    const Icon = item.icon;
                    const isActive = activePage === item.id;
                    return (
                      <React.Fragment key={item.id}>
                        {idx > 0 && item.highlight && (
                          <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
                        )}
                        <a
                          role="menuitem"
                          href={`#${item.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            handleSelectPage(item.id);
                          }}
                          aria-current={isActive ? 'page' : undefined}
                          className={`flex items-start gap-3 px-3 py-2.5 rounded-xl transition-colors ${
                            isActive
                              ? 'bg-[#f9f3e3] dark:bg-[#1f2f3d] text-[#8f6c1e] dark:text-[#e8cf8b]'
                              : item.highlight
                              ? 'bg-[#f3f9fd]/70 dark:bg-[#192b3b]/70 text-slate-800 dark:text-slate-100 hover:bg-[#e7f3fb] dark:hover:bg-[#1f3447]'
                              : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1b2c3b]'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-lg grid place-items-center shrink-0 mt-0.5 ${
                              isActive || item.highlight
                                ? 'bg-[#c9a24b]/15 text-[#a8832f] dark:text-[#e8cf8b]'
                                : 'bg-slate-100 dark:bg-[#101c28] text-slate-500 dark:text-slate-400'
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
                              {item.id === 'sync-status' && syncIssuesCount > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-md bg-rose-600 text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                                  {syncIssuesCount}
                                </span>
                              )}
                            </span>
                            {item.subtitle && (
                              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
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
              onClick={onAddCustomer}
              className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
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
        <div className="relative grid grid-cols-4 h-full">
          {/* الكبسولة الزجاجية السائلة التي تنزلق وتنكسر تحت التبويب النشط */}
          <LiquidThumb
            className="lg-tab-thumb"
            items="button"
            index={menuOpen || activeMenuItem ? 3 : PRIMARY_NAV_ITEMS.findIndex((item) => item.id === activePage)}
          />
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectPage(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 rounded-full transition-colors cursor-pointer ${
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
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label="المزيد من الصفحات"
            aria-expanded={menuOpen}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 rounded-full transition-colors cursor-pointer ${
              activeMenuItem || menuOpen
                ? 'text-[#a8832f] dark:text-[#e8cf8b] font-bold'
                : 'text-slate-500 dark:text-slate-400 font-medium'
            }`}
          >
            <span className="relative inline-flex">
              <Menu className="w-[22px] h-[22px] shrink-0" />
              {unreadReviewsCount > 0 && (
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
    </>
  );
};
