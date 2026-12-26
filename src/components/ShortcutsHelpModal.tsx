import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Search, Settings, X } from 'lucide-react';
import {
  formatComboParts,
  loadShortcutConfig,
  resolveEffectiveShortcuts,
  SHORTCUT_CATEGORY_META,
  ShortcutCategory,
  ShortcutConfig,
  SHORTCUTS_UPDATED_EVENT,
} from '../utils/shortcuts';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  lang?: 'ar' | 'en';
  onClose: () => void;
  onOpenSettings: () => void;
}

const CATEGORIES_ORDER: ShortcutCategory[] = ['navigation', 'actions', 'inventory', 'lenses'];

export const ShortcutsHelpModal: React.FC<ShortcutsHelpModalProps> = ({
  isOpen,
  lang = 'ar',
  onClose,
  onOpenSettings,
}) => {
  const isEn = lang === 'en';
  const [config, setConfig] = useState<ShortcutConfig>(() => loadShortcutConfig());
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setConfig(loadShortcutConfig());
    setQuery('');
    const onUpdated = () => setConfig(loadShortcutConfig());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener(SHORTCUTS_UPDATED_EVENT, onUpdated);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(SHORTCUTS_UPDATED_EVENT, onUpdated);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const grouped = useMemo(() => {
    const effective = resolveEffectiveShortcuts(config);
    const q = query.trim().toLowerCase();
    return CATEGORIES_ORDER.map((cat) => {
      const items = effective.filter((item) => {
        if (item.category !== cat || !item.enabled || !item.combo) return false;
        if (!q) return true;
        return (
          item.labelAr.toLowerCase().includes(q) ||
          item.labelEn.toLowerCase().includes(q) ||
          item.combo.toLowerCase().includes(q)
        );
      });
      return { cat, items };
    }).filter((g) => g.items.length > 0);
  }, [config, query]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Keyboard Shortcuts Guide' : 'دليل اختصارات لوحة المفاتيح'}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Keyboard className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {isEn ? 'Keyboard Shortcuts Guide' : 'دليل اختصارات لوحة المفاتيح الشامل'}
              </h2>
              <p className="text-[11px] opacity-90 truncate">
                {config.masterEnabled
                  ? isEn
                    ? 'Works seamlessly with Arabic and English keyboard layouts · Press Esc to close dialogs'
                    : 'يعمل مع لوحة المفاتيح العربية والإنجليزية · Esc لإغلاق أي نافذة مفتوحة'
                  : isEn
                  ? 'Shortcuts are currently turned off in Settings'
                  : 'الاختصارات متوقفة حالياً — يمكنك تفعيلها من الإعدادات'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="min-h-[36px] px-3 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{isEn ? 'Customize' : 'تعديل الأزرار'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close shortcuts guide' : 'إغلاق دليل الاختصارات'}
              className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 text-[#c9a24b] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isEn ? 'Filter shortcuts…' : 'ابحث عن أي اختصار…'}
              aria-label={isEn ? 'Filter shortcuts' : 'تصفية الاختصارات'}
              className="w-full min-h-[38px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/70 dark:bg-[#0d1722] text-xs focus:outline-none focus:border-[#c9a24b]"
            />
          </div>
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          {grouped.length === 0 ? (
            <div className="md:col-span-2 text-center py-8 text-xs text-slate-500">
              {isEn ? 'No active shortcuts match your search.' : 'لا توجد اختصارات مفعّلة مطابقة للبحث.'}
            </div>
          ) : (
            grouped.map(({ cat, items }) => (
              <section
                key={cat}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f8fbfd] dark:bg-[#0d1722] p-3.5 space-y-2"
              >
                <h3 className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] px-1">
                  {isEn
                    ? SHORTCUT_CATEGORY_META[cat].labelEn
                    : SHORTCUT_CATEGORY_META[cat].labelAr}
                </h3>
                <div className="divide-y divide-slate-200/60 dark:divide-slate-800">
                  {items.map((item) => {
                    const parts = formatComboParts(item.combo);
                    return (
                      <div
                        key={item.id}
                        className="py-2 px-1 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                          {isEn ? item.labelEn : item.labelAr}
                        </span>
                        <span dir="ltr" className="inline-flex items-center gap-1 shrink-0">
                          {parts.map((part, idx) => (
                            <React.Fragment key={`${item.id}-${part}-${idx}`}>
                              {idx > 0 && (
                                <span className="text-[10px] text-slate-400 font-bold">+</span>
                              )}
                              <kbd className="min-w-[24px] h-[24px] px-1.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 text-[10px] font-mono-num font-extrabold inline-flex items-center justify-center">
                                {part}
                              </kbd>
                            </React.Fragment>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
