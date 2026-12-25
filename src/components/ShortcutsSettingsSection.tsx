import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  Keyboard,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useShortcutPreferences } from '../hooks/useShortcutPreferences';
import {
  comboFromKeyboardEvent,
  formatShortcutCombo,
  parseShortcutsBackup,
  serializeShortcutsBackup,
  SHORTCUT_CATEGORY_META,
  SHORTCUT_CATEGORY_ORDER,
  ShortcutCategory,
} from '../utils/shortcuts';

interface ShortcutsSettingsSectionProps {
  uiLanguage: 'ar' | 'en';
  onOpenCheatSheet?: () => void;
  onToast: (msg: string) => void;
  sectionId?: string;
}

export const ShortcutsSettingsSection: React.FC<ShortcutsSettingsSectionProps> = ({
  uiLanguage,
  onOpenCheatSheet,
  onToast,
  sectionId = 'keyboard-shortcuts-settings',
}) => {
  const isEn = uiLanguage === 'en';
  const {
    prefs,
    totalCount,
    resolvedShortcuts,
    conflicts,
    setGlobalEnabled,
    setShowToastOnTrigger,
    updateBinding,
    toggleEnabled,
    resetOne,
    resetAll,
    replaceAll,
  } = useShortcutPreferences();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ShortcutCategory | 'all' | 'conflicts'>(
    'all'
  );
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const customizedCount = useMemo(
    () => resolvedShortcuts.filter((s) => s.isCustomized).length,
    [resolvedShortcuts]
  );
  const disabledCount = useMemo(
    () => resolvedShortcuts.filter((s) => !s.enabled).length,
    [resolvedShortcuts]
  );
  const conflictItemsCount = useMemo(
    () => resolvedShortcuts.filter((s) => s.conflictIds.length > 0).length,
    [resolvedShortcuts]
  );

  // Live key-capture listener when user clicks a keycap to rebind it
  useEffect(() => {
    if (!recordingId) return;

    const handleCapture = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Escape cancels recording (unless pressing Escape twice isn't needed — clear button removes binding)
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecordingId(null);
        return;
      }

      const combo = comboFromKeyboardEvent(e);
      if (!combo) return;

      const targetShortcut = resolvedShortcuts.find((s) => s.id === recordingId);
      updateBinding(recordingId, combo);
      setRecordingId(null);

      // Check if another enabled shortcut already uses this combo
      const clash = resolvedShortcuts.find(
        (s) => s.id !== recordingId && s.enabled && s.combo === combo
      );
      if (clash) {
        onToast(
          isEn
            ? `Assigned ${formatShortcutCombo(combo, 'en')} — Warning: conflicts with "${clash.labelEn}"`
            : `تم التعيين (${formatShortcutCombo(combo, 'ar')}) — تنبيه: يتعارض مع "${clash.labelAr}"`
        );
      } else if (targetShortcut) {
        onToast(
          isEn
            ? `Updated "${targetShortcut.labelEn}" → ${formatShortcutCombo(combo, 'en')}`
            : `تم تحديث اختصار "${targetShortcut.labelAr}" إلى ${formatShortcutCombo(combo, 'ar')}`
        );
      }
    };

    window.addEventListener('keydown', handleCapture, true);
    return () => window.removeEventListener('keydown', handleCapture, true);
  }, [recordingId, resolvedShortcuts, updateBinding, onToast, isEn]);

  const filteredShortcuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return resolvedShortcuts.filter((s) => {
      if (selectedCategory === 'conflicts') {
        if (s.conflictIds.length === 0) return false;
      } else if (selectedCategory !== 'all' && s.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        s.labelAr.toLowerCase().includes(q) ||
        s.labelEn.toLowerCase().includes(q) ||
        s.descAr.toLowerCase().includes(q) ||
        s.descEn.toLowerCase().includes(q) ||
        s.combo.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [resolvedShortcuts, searchQuery, selectedCategory]);

  const groupedShortcuts = useMemo(() => {
    const out: Array<{ category: ShortcutCategory; items: typeof filteredShortcuts }> = [];
    for (const cat of SHORTCUT_CATEGORY_ORDER) {
      const items = filteredShortcuts.filter((s) => s.category === cat);
      if (items.length > 0) out.push({ category: cat, items });
    }
    return out;
  }, [filteredShortcuts]);

  const handleExport = () => {
    try {
      const blob = new Blob([serializeShortcutsBackup(prefs)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mido-shortcuts-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast(isEn ? 'Shortcuts exported to JSON' : 'تم تصدير إعدادات الاختصارات بنجاح');
    } catch {
      onToast(isEn ? 'Failed to export shortcuts' : 'تعذر تصدير الاختصارات');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseShortcutsBackup(text);
      if (!parsed) {
        onToast(
          isEn ? 'Invalid shortcuts backup file' : 'ملف الاختصارات غير صالح أو تالف'
        );
        return;
      }
      replaceAll(parsed);
      onToast(
        isEn ? 'Shortcuts imported successfully!' : 'تم استيراد جميع الاختصارات وتطبيقها فوراً'
      );
    } catch {
      onToast(isEn ? 'Failed to read file' : 'تعذر قراءة الملف');
    }
  };

  const handleResetAll = () => {
    resetAll();
    setRecordingId(null);
    onToast(
      isEn
        ? 'All shortcuts restored to default bindings'
        : 'تمت استعادة جميع الاختصارات إلى الوضع الافتراضي'
    );
  };

  return (
    <article
      id={sectionId}
      aria-label={isEn ? 'Keyboard Shortcuts Settings' : 'اختصارات لوحة المفاتيح'}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <Keyboard className="w-5 h-5 text-[#c9a24b] shrink-0" />
            <span>
              {isEn
                ? 'Keyboard Shortcuts (Full Control)'
                : 'اختصارات لوحة المفاتيح (تحكم كامل في كل البرنامج)'}
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
            {isEn
              ? 'Customize every shortcut across Main App, Frame Inventory, and Lens Inventory. Click any key badge to record a new key — works in both Arabic & English keyboard layouts.'
              : 'تحكم في كل اختصار داخل البرنامج بالكامل (التنقل، النوافذ، المخزون، تاجات وملصقات QR، ومخزن العدسات). اضغط على أي زر لتسجيل اختصار جديد فوراً — وتعمل الاختصارات سواء كانت لوحة المفاتيح عربي أو إنجليزي.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenCheatSheet && (
            <button
              type="button"
              onClick={onOpenCheatSheet}
              className="min-h-[38px] px-3 rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{isEn ? 'Cheat Sheet (Ctrl+/)' : 'عرض الدليل السريع'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-[#c9a24b]"
          >
            {expanded ? (isEn ? 'Collapse' : 'طي القائمة') : isEn ? 'Expand' : 'عرض الكل'}
          </button>
        </div>
      </div>

      {/* Master Toggles & Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-[#f3f9fd]/70 dark:bg-[#0d1722] px-4 py-3 cursor-pointer">
          <div>
            <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
              {isEn ? 'Enable All Keyboard Shortcuts' : 'تفعيل اختصارات لوحة المفاتيح'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Master switch to turn all shortcuts on or off instantly'
                : 'مفتاح رئيسي لتشغيل أو إيقاف كل الاختصارات بضغطة واحدة'}
            </p>
          </div>
          <input
            type="checkbox"
            checked={prefs.globalEnabled}
            onChange={(e) => {
              setGlobalEnabled(e.target.checked);
              onToast(
                e.target.checked
                  ? isEn
                    ? 'Keyboard shortcuts enabled'
                    : 'تم تفعيل اختصارات لوحة المفاتيح'
                  : isEn
                  ? 'Keyboard shortcuts paused'
                  : 'تم إيقاف اختصارات لوحة المفاتيح مؤقتاً'
              );
            }}
            className="w-5 h-5 accent-[#c9a24b] cursor-pointer shrink-0"
          />
        </label>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-[#f3f9fd]/70 dark:bg-[#0d1722] px-4 py-3 cursor-pointer">
          <div>
            <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
              {isEn ? 'Show Notification When Triggered' : 'إظهار إشعار صغير عند تنفيذ اختصار'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Briefly confirm which action ran when you press a key combo'
                : 'يعرض رسالة سريعة تؤكد تنفيذ الأمر عند الضغط على الاختصار'}
            </p>
          </div>
          <input
            type="checkbox"
            checked={prefs.showToastOnTrigger}
            onChange={(e) => setShowToastOnTrigger(e.target.checked)}
            className="w-5 h-5 accent-[#c9a24b] cursor-pointer shrink-0"
          />
        </label>
      </div>

      {/* Live Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="rounded-xl bg-[#f3f9fd] dark:bg-[#0d1722] border border-slate-200/80 dark:border-slate-800 p-2.5 text-center">
          <div className="text-slate-500 dark:text-slate-400">
            {isEn ? 'Total Shortcuts' : 'إجمالي الاختصارات'}
          </div>
          <div className="font-extrabold text-base tabular-nums text-slate-900 dark:text-white">
            {totalCount}
          </div>
        </div>
        <div className="rounded-xl bg-[#fbf6ea] dark:bg-[#1f2c39] border border-[#c9a24b]/30 p-2.5 text-center">
          <div className="text-[#8f6c1e] dark:text-[#e8cf8b]">
            {isEn ? 'Customized' : 'مخصّصة'}
          </div>
          <div className="font-extrabold text-base tabular-nums text-[#8f6c1e] dark:text-[#e8cf8b]">
            {customizedCount}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 p-2.5 text-center">
          <div className="text-slate-500 dark:text-slate-400">
            {isEn ? 'Disabled' : 'معطّلة'}
          </div>
          <div className="font-extrabold text-base tabular-nums text-slate-700 dark:text-slate-200">
            {disabledCount}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (conflicts.length > 0) {
              setSelectedCategory('conflicts');
              setExpanded(true);
            }
          }}
          className={`rounded-xl border p-2.5 text-center transition ${
            conflicts.length > 0
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 cursor-pointer'
              : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <div>{isEn ? 'Conflicts' : 'تعارضات'}</div>
          <div className="font-extrabold text-base tabular-nums">{conflicts.length}</div>
        </button>
      </div>

      {/* Conflict Alert Banner */}
      {conflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200"
        >
          <span className="inline-flex items-center gap-1.5 font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {isEn
              ? `Found ${conflicts.length} conflicting key combination(s) affecting ${conflictItemsCount} shortcuts.`
              : `يوجد ${conflicts.length} تعارض بين ${conflictItemsCount} اختصارات مفعّلة بنفس الزر.`}
          </span>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('conflicts');
              setExpanded(true);
            }}
            className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
          >
            {isEn ? 'Show Conflicts' : 'عرض التعارضات'}
          </button>
        </div>
      )}

      {expanded && (
        <>
          {/* Search + Category Filter + Actions Toolbar */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
                <Search className="w-4 h-4 text-[#c9a24b] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Search shortcut name or key...'
                      : 'ابحث باسم الاختصار أو الزر (مثال: بحث، مخزون، Alt+1)...'
                  }
                  className="w-full min-h-[40px] pr-9 pl-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/60 dark:bg-[#0d1722] text-xs sm:text-sm focus:outline-none focus:border-[#c9a24b]"
                />
              </div>

              <button
                type="button"
                onClick={handleExport}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
              >
                <Download className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>{isEn ? 'Export' : 'تصدير'}</span>
              </button>

              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
              >
                <Upload className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>{isEn ? 'Import' : 'استيراد'}</span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFile(e)}
                className="sr-only"
              />

              <button
                type="button"
                onClick={handleResetAll}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-rose-400 text-slate-700 dark:text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5 text-rose-500" />
                <span>{isEn ? 'Reset All' : 'استعادة الافتراضي للكل'}</span>
              </button>
            </div>

            {/* Category Pills */}
            <div className="flex flex-wrap items-center gap-1.5 pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`min-h-[34px] px-3 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border cursor-pointer transition ${
                  selectedCategory === 'all'
                    ? 'bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white border-[#a8832f]'
                    : 'bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#c9a24b]'
                }`}
              >
                {isEn ? `All (${totalCount})` : `الكل (${totalCount})`}
              </button>
              {SHORTCUT_CATEGORY_ORDER.map((cat) => {
                const count = resolvedShortcuts.filter((s) => s.category === cat).length;
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[34px] px-3 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border cursor-pointer transition ${
                      active
                        ? 'bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white border-[#a8832f]'
                        : 'bg-white dark:bg-[#0d1722] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#c9a24b]'
                    }`}
                  >
                    {isEn ? SHORTCUT_CATEGORY_META[cat].labelEn : SHORTCUT_CATEGORY_META[cat].labelAr}{' '}
                    ({count})
                  </button>
                );
              })}
              {conflicts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('conflicts')}
                  className={`min-h-[34px] px-3 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border cursor-pointer transition ${
                    selectedCategory === 'conflicts'
                      ? 'bg-rose-600 text-white border-rose-700'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                  }`}
                >
                  {isEn ? `Conflicts (${conflictItemsCount})` : `تعارضات (${conflictItemsCount})`}
                </button>
              )}
            </div>
          </div>

          {/* Recording Banner */}
          {recordingId && (
            <div className="rounded-xl border-2 border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] px-4 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm font-bold text-[#8f6c1e] dark:text-[#f4d78b]">
              <span>
                {isEn
                  ? 'Press any key combination now (e.g. Alt+K, Ctrl+Shift+P, F4)... Press Esc to cancel.'
                  : 'اضغط الآن على الزر أو الاختصار المطلوب (مثال: Alt+K أو F4)... اضغط Esc للإلغاء.'}
              </span>
              <button
                type="button"
                onClick={() => setRecordingId(null)}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#0d1722] border border-[#c9a24b]/50 text-xs cursor-pointer"
              >
                {isEn ? 'Cancel' : 'إلغاء'}
              </button>
            </div>
          )}

          {/* Grouped Shortcuts List */}
          {groupedShortcuts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {isEn ? 'No matching shortcuts found.' : 'لا توجد اختصارات مطابقة لبحثك.'}
            </div>
          ) : (
            <div className="space-y-4">
              {groupedShortcuts.map(({ category, items }) => (
                <div
                  key={category}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden"
                >
                  <div className="bg-[#f3f9fd] dark:bg-[#0d1722] px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
                      {isEn
                        ? SHORTCUT_CATEGORY_META[category].labelEn
                        : SHORTCUT_CATEGORY_META[category].labelAr}
                    </h3>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {items.length}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {items.map((shortcut) => {
                      const isRecording = recordingId === shortcut.id;
                      const hasConflict = shortcut.conflictIds.length > 0;
                      const displayCombo = formatShortcutCombo(shortcut.combo, uiLanguage);

                      return (
                        <div
                          key={shortcut.id}
                          className={`px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 transition ${
                            !prefs.globalEnabled || !shortcut.enabled
                              ? 'opacity-60'
                              : hasConflict
                              ? 'bg-rose-50/60 dark:bg-rose-950/20'
                              : ''
                          }`}
                        >
                          <div className="min-w-0 flex-1 basis-[200px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                                {isEn ? shortcut.labelEn : shortcut.labelAr}
                              </span>
                              {shortcut.isCustomized && (
                                <span className="px-1.5 py-0.5 rounded-md bg-[#fbf6ea] dark:bg-[#1f2c39] border border-[#c9a24b]/40 text-[#8f6c1e] dark:text-[#e8cf8b] text-[10px] font-bold">
                                  {isEn ? 'Custom' : 'مخصّص'}
                                </span>
                              )}
                              {hasConflict && (
                                <span className="px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[10px] font-bold inline-flex items-center gap-0.5">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  {isEn ? 'Conflict' : 'تعارض'}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {isEn ? shortcut.descEn : shortcut.descAr}
                            </p>
                          </div>

                          {/* Controls: Keycap recorder, Clear, Reset, Enable toggle */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setRecordingId((prev) => (prev === shortcut.id ? null : shortcut.id))
                              }
                              title={
                                isEn
                                  ? 'Click and press a new key combination'
                                  : 'اضغط هنا ثم اضغط الزر الجديد لتغييره'
                              }
                              dir="ltr"
                              className={`min-h-[34px] min-w-[92px] px-2.5 rounded-lg border font-mono text-[11px] sm:text-xs font-extrabold transition cursor-pointer inline-flex items-center justify-center ${
                                isRecording
                                  ? 'border-[#c9a24b] bg-[#c9a24b] text-white animate-pulse'
                                  : hasConflict
                                  ? 'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                                  : shortcut.combo
                                  ? 'border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-[#0d1722] text-slate-800 dark:text-slate-100 hover:border-[#c9a24b]'
                                  : 'border-dashed border-slate-300 dark:border-slate-600 text-slate-400 hover:border-[#c9a24b]'
                              }`}
                            >
                              {isRecording
                                ? isEn
                                  ? 'Press key...'
                                  : 'اضغط زراً...'
                                : displayCombo}
                            </button>

                            {shortcut.combo && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateBinding(shortcut.id, '');
                                  if (recordingId === shortcut.id) setRecordingId(null);
                                }}
                                aria-label={isEn ? 'Clear shortcut' : 'إزالة الاختصار'}
                                title={isEn ? 'Clear key' : 'إزالة الزر'}
                                className="w-[30px] h-[30px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 grid place-items-center cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {shortcut.isCustomized && (
                              <button
                                type="button"
                                onClick={() => {
                                  resetOne(shortcut.id);
                                  if (recordingId === shortcut.id) setRecordingId(null);
                                }}
                                aria-label={isEn ? 'Reset shortcut' : 'استعادة الافتراضي'}
                                title={
                                  isEn
                                    ? `Reset to ${shortcut.defaultCombo}`
                                    : `استعادة الافتراضي (${shortcut.defaultCombo})`
                                }
                                className="w-[30px] h-[30px] rounded-lg border border-[#c9a24b]/40 text-[#8f6c1e] dark:text-[#e8cf8b] hover:bg-[#fbf6ea] dark:hover:bg-[#1f2c39] grid place-items-center cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <label
                              title={
                                shortcut.enabled
                                  ? isEn
                                    ? 'Disable shortcut'
                                    : 'تعطيل الاختصار'
                                  : isEn
                                  ? 'Enable shortcut'
                                  : 'تفعيل الاختصار'
                              }
                              className="inline-flex items-center cursor-pointer px-1"
                            >
                              <input
                                type="checkbox"
                                checked={shortcut.enabled}
                                onChange={(e) => toggleEnabled(shortcut.id, e.target.checked)}
                                className="w-4 h-4 accent-[#c9a24b] cursor-pointer"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
};
