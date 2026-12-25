import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Search, Settings, X } from 'lucide-react';
import { useShortcutPreferences } from '../hooks/useShortcutPreferences';
import {
  formatShortcutCombo,
  SHORTCUT_CATEGORY_META,
  SHORTCUT_CATEGORY_ORDER,
  ShortcutCategory,
} from '../utils/shortcuts';

interface ShortcutsCheatSheetModalProps {
  isOpen: boolean;
  uiLanguage: 'ar' | 'en';
  onClose: () => void;
  onOpenSettings: () => void;
}

export const ShortcutsCheatSheetModal: React.FC<ShortcutsCheatSheetModalProps> = ({
  isOpen,
  uiLanguage,
  onClose,
  onOpenSettings,
}) => {
  const isEn = uiLanguage === 'en';
  const { prefs, resolvedShortcuts } = useShortcutPreferences();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = resolvedShortcuts.filter((s) => {
      if (!s.enabled || !s.combo) return false;
      if (!q) return true;
      return (
        s.labelAr.toLowerCase().includes(q) ||
        s.labelEn.toLowerCase().includes(q) ||
        s.combo.toLowerCase().includes(q)
      );
    });
    const out: Array<{ category: ShortcutCategory; items: typeof active }> = [];
    for (const cat of SHORTCUT_CATEGORY_ORDER) {
      const items = active.filter((s) => s.category === cat);
      if (items.length > 0) out.push({ category: cat, items });
    }
    return out;
  }, [resolvedShortcuts, query]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Keyboard Shortcuts Guide' : 'دليل اختصارات لوحة المفاتيح'}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        dir={isEn ? 'ltr' : 'rtl'}
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#e8cf8b] to-[#a8832f] text-white grid place-items-center shrink-0">
              <Keyboard className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                {isEn ? 'Keyboard Shortcuts Guide' : 'دليل اختصارات لوحة المفاتيح'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {prefs.globalEnabled
                  ? isEn
                    ? 'Works in both Arabic & English keyboard layouts'
                    : 'تعمل الاختصارات سواء كانت لوحة المفاتيح عربي أو إنجليزي'
                  : isEn
                  ? 'Shortcuts are currently paused in Settings'
                  : 'الاختصارات متوقفة حالياً من الإعدادات'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="min-h-[36px] px-3 rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{isEn ? 'Customize' : 'تخصيص من الإعدادات'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close' : 'إغلاق'}
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white grid place-items-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800/80">
          <div className="relative">
            <Search className="w-4 h-4 text-[#c9a24b] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isEn ? 'Search any shortcut...' : 'ابحث عن أي اختصار...'}
              className="w-full min-h-[40px] pr-9 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/70 dark:bg-[#0d1722] text-xs sm:text-sm focus:outline-none focus:border-[#c9a24b]"
            />
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          {grouped.map(({ category, items }) => (
            <div
              key={category}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f8fbfd] dark:bg-[#0d1722] p-3.5 space-y-2.5"
            >
              <h3 className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] border-b border-slate-200/80 dark:border-slate-800 pb-1.5">
                {isEn
                  ? SHORTCUT_CATEGORY_META[category].labelEn
                  : SHORTCUT_CATEGORY_META[category].labelAr}
              </h3>
              <ul className="space-y-1.5">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-xs py-0.5"
                  >
                    <span className="text-slate-700 dark:text-slate-200 font-semibold truncate">
                      {isEn ? item.labelEn : item.labelAr}
                    </span>
                    <kbd
                      dir="ltr"
                      className="px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#15232f] text-slate-800 dark:text-slate-100 font-mono text-[10px] sm:text-[11px] font-bold whitespace-nowrap shrink-0"
                    >
                      {formatShortcutCombo(item.combo, uiLanguage)}
                    </kbd>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
