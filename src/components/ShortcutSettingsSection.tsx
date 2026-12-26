import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  HelpCircle,
  Keyboard,
  Power,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_SHORTCUT_CONFIG,
  EffectiveShortcut,
  eventToKeyCombo,
  findComboConflicts,
  formatComboParts,
  loadShortcutConfig,
  resetSingleShortcut,
  resolveEffectiveShortcuts,
  saveShortcutConfig,
  SHORTCUT_CATEGORY_META,
  ShortcutCategory,
  ShortcutConfig,
  SHORTCUTS_UPDATED_EVENT,
  updateSingleShortcut,
} from '../utils/shortcuts';

interface ShortcutSettingsSectionProps {
  lang?: 'ar' | 'en';
  onOpenShortcutsHelp?: () => void;
  onToast: (msg: string) => void;
}

type FilterCategory = 'all' | ShortcutCategory;

const KeyCapBadges: React.FC<{ combo: string }> = ({ combo }) => {
  const parts = formatComboParts(combo);
  if (parts.length === 0) return null;
  return (
    <span dir="ltr" className="inline-flex items-center gap-1 shrink-0">
      {parts.map((part, idx) => (
        <React.Fragment key={`${part}-${idx}`}>
          {idx > 0 && <span className="text-[10px] text-slate-400 font-bold">+</span>}
          <kbd className="min-w-[26px] h-[26px] px-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0d1722] text-slate-800 dark:text-slate-100 text-[11px] font-mono-num font-extrabold inline-flex items-center justify-center shadow-[0_1px_0_rgba(15,23,42,0.12)]">
            {part}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  );
};

export const ShortcutSettingsSection: React.FC<ShortcutSettingsSectionProps> = ({
  lang = 'ar',
  onOpenShortcutsHelp,
  onToast,
}) => {
  const isEn = lang === 'en';
  const [config, setConfig] = useState<ShortcutConfig>(() => loadShortcutConfig());
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<FilterCategory>('all');
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    targetId: string;
    combo: string;
    conflicts: EffectiveShortcut[];
  } | null>(null);

  useEffect(() => {
    const syncFromStorage = () => setConfig(loadShortcutConfig());
    window.addEventListener(SHORTCUTS_UPDATED_EVENT, syncFromStorage);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener(SHORTCUTS_UPDATED_EVENT, syncFromStorage);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  const effective = useMemo(() => resolveEffectiveShortcuts(config), [config]);

  const applyConfig = (next: ShortcutConfig) => {
    setConfig(next);
    saveShortcutConfig(next);
  };

  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecordingId(null);
        setPendingConflict(null);
        return;
      }

      const combo = eventToKeyCombo(e);
      if (!combo) return;

      const conflicts = findComboConflicts(effective, recordingId, combo);
      if (conflicts.length > 0) {
        setPendingConflict({ targetId: recordingId, combo, conflicts });
        setRecordingId(null);
        return;
      }

      const next = updateSingleShortcut(config, recordingId, { combo, enabled: true });
      applyConfig(next);
      setRecordingId(null);
      setPendingConflict(null);
      onToast(
        isEn
          ? `Shortcut updated to ${combo}`
          : `تم تحديث الاختصار إلى ${combo}`
      );
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingId, effective, config, isEn, onToast]);

  const stats = useMemo(() => {
    const enabledCount = effective.filter((s) => s.enabled && s.combo).length;
    const customizedCount = effective.filter((s) => s.isCustomized).length;
    const conflictCount = effective.filter((s) => s.hasConflict).length;
    return { total: effective.length, enabledCount, customizedCount, conflictCount };
  }, [effective]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effective.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.labelAr.toLowerCase().includes(q) ||
        item.labelEn.toLowerCase().includes(q) ||
        item.descriptionAr.toLowerCase().includes(q) ||
        item.descriptionEn.toLowerCase().includes(q) ||
        item.combo.toLowerCase().includes(q)
      );
    });
  }, [effective, category, search]);

  const handleConfirmReplaceConflict = () => {
    if (!pendingConflict) return;
    const next = updateSingleShortcut(
      config,
      pendingConflict.targetId,
      { combo: pendingConflict.combo, enabled: true },
      pendingConflict.conflicts.map((c) => c.id)
    );
    applyConfig(next);
    setPendingConflict(null);
    onToast(
      isEn
        ? `Assigned ${pendingConflict.combo} and cleared conflicting shortcut(s)`
        : `تم تعيين ${pendingConflict.combo} وإلغاء التعارض تلقائياً`
    );
  };

  const handleResetAll = () => {
    applyConfig({
      masterEnabled: true,
      overrides: {},
    });
    setRecordingId(null);
    setPendingConflict(null);
    onToast(
      isEn
        ? 'All keyboard shortcuts restored to defaults'
        : 'تمت استعادة جميع الاختصارات للإعدادات الافتراضية'
    );
  };

  const effectiveById = useMemo(
    () => new Map(effective.map((s) => [s.id, s])),
    [effective]
  );

  return (
    <article
      id="settings-shortcuts-section"
      aria-label={isEn ? 'Keyboard Shortcuts Control' : 'التحكم في اختصارات لوحة المفاتيح'}
      className="rounded-2xl border border-[#c9a24b]/60 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <Keyboard className="w-5 h-5 text-[#c9a24b] shrink-0" />
            <span>
              {isEn
                ? 'Full Keyboard Shortcuts Control'
                : 'اختصارات لوحة المفاتيح الشاملة لكل البرنامج'}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
            {isEn
              ? 'Customize, toggle, or clear shortcuts for every page, quick action, inventory tab, and lens sheet. Works on both Arabic and English keyboard layouts.'
              : 'تحكم في كل اختصار من أول البرنامج لآخره (التنقل، الإجراءات السريعة، المخزون، ومخزن العدسات): اضغط «تغيير الزر» ثم اضغط أي مفتاح أو تركيبة، وتعمل الاختصارات حتى مع لوحة المفاتيح العربية.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              applyConfig({ ...config, masterEnabled: !config.masterEnabled });
              onToast(
                config.masterEnabled
                  ? isEn
                    ? 'Keyboard shortcuts paused'
                    : 'تم إيقاف اختصارات لوحة المفاتيح مؤقتاً'
                  : isEn
                  ? 'Keyboard shortcuts enabled'
                  : 'تم تفعيل اختصارات لوحة المفاتيح'
              );
            }}
            aria-pressed={config.masterEnabled}
            className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition ${
              config.masterEnabled
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>
              {config.masterEnabled
                ? isEn
                  ? 'Shortcuts ON'
                  : 'الاختصارات مفعّلة'
                : isEn
                ? 'Shortcuts OFF'
                : 'الاختصارات متوقفة'}
            </span>
          </button>

          {onOpenShortcutsHelp && (
            <button
              type="button"
              onClick={onOpenShortcutsHelp}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{isEn ? 'Cheat Sheet (F1)' : 'دليل الاختصارات (F1)'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={stats.customizedCount === 0 && config.masterEnabled === DEFAULT_SHORTCUT_CONFIG.masterEnabled}
            onClick={handleResetAll}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-[#c9a24b] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isEn ? 'Reset All' : 'استعادة الافتراضي للكل'}</span>
          </button>
        </div>
      </div>

      {/* Stats Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="px-2.5 py-1 rounded-lg bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200 font-bold tabular-nums">
          {isEn ? `Total: ${stats.total}` : `الإجمالي: ${stats.total}`}
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold tabular-nums">
          {isEn ? `Active: ${stats.enabledCount}` : `مفعّل: ${stats.enabledCount}`}
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-[#fbf6ea] dark:bg-[#2a2415] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold tabular-nums">
          {isEn ? `Customized: ${stats.customizedCount}` : `معدّل يدوياً: ${stats.customizedCount}`}
        </span>
        {stats.conflictCount > 0 && (
          <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold inline-flex items-center gap-1 tabular-nums">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>
              {isEn ? `Conflicts: ${stats.conflictCount}` : `تعارضات: ${stats.conflictCount}`}
            </span>
          </span>
        )}
      </div>

      {/* Conflict Resolution Prompt */}
      {pendingConflict && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <div className="space-y-0.5">
              <p className="font-extrabold">
                {isEn
                  ? `Shortcut "${pendingConflict.combo}" is already used by:`
                  : `الاختصار «${pendingConflict.combo}» مستخدم بالفعل لـ:`}{' '}
                {pendingConflict.conflicts
                  .map((c) => (isEn ? c.labelEn : c.labelAr))
                  .join(' · ')}
              </p>
              <p className="text-[11px] opacity-85">
                {isEn
                  ? 'You can move the key to this action and disable the previous one.'
                  : 'يمكنك نقل الزر لهذا الإجراء وإيقاف الاختصار المتعارض تلقائياً.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleConfirmReplaceConflict}
              className="min-h-[34px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
            >
              {isEn ? 'Move Key Here' : 'نقل الزر لهنا'}
            </button>
            <button
              type="button"
              onClick={() => setPendingConflict(null)}
              className="min-h-[34px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-700 font-semibold cursor-pointer"
            >
              {isEn ? 'Cancel' : 'إلغاء'}
            </button>
          </div>
        </div>
      )}

      {/* Search + Category Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#c9a24b] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isEn
                ? 'Search any shortcut, page, or key...'
                : 'ابحث عن أي اختصار أو صفحة أو زر (مثلاً: QR أو Alt+1)...'
            }
            aria-label={isEn ? 'Search shortcuts' : 'البحث في الاختصارات'}
            className="w-full min-h-[38px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/70 dark:bg-[#0d1722] text-xs focus:outline-none focus:border-[#c9a24b]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(['all', 'navigation', 'actions', 'inventory', 'lenses'] as FilterCategory[]).map((cat) => {
            const active = category === cat;
            const label =
              cat === 'all'
                ? isEn
                  ? 'All'
                  : 'الكل'
                : isEn
                ? SHORTCUT_CATEGORY_META[cat].labelEn
                : SHORTCUT_CATEGORY_META[cat].labelAr;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-bold cursor-pointer transition whitespace-nowrap ${
                  active
                    ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#2a2415] text-[#8f6c1e] dark:text-[#e8cf8b]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]/60'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Shortcuts List */}
      <div className="max-h-[480px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-[#fcfdfe] dark:bg-[#101c28]">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {isEn ? 'No matching shortcuts found.' : 'لا توجد اختصارات مطابقة للبحث.'}
          </div>
        ) : (
          filtered.map((item) => {
            const isRecording = recordingId === item.id;
            const conflictNames = item.conflictWithIds
              .map((cid) => effectiveById.get(cid))
              .filter(Boolean)
              .map((c) => (isEn ? c!.labelEn : c!.labelAr))
              .join(' · ');

            return (
              <div
                key={item.id}
                className={`p-3 flex flex-wrap items-center justify-between gap-2.5 transition ${
                  !config.masterEnabled || !item.enabled ? 'opacity-60' : ''
                } ${isRecording ? 'bg-[#fbf6ea] dark:bg-[#2a2415]' : ''}`}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                      {isEn ? item.labelEn : item.labelAr}
                    </span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      {isEn
                        ? SHORTCUT_CATEGORY_META[item.category].labelEn
                        : SHORTCUT_CATEGORY_META[item.category].labelAr}
                    </span>
                    {item.hasConflict && (
                      <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 inline-flex items-center gap-0.5">
                        <AlertTriangle className="w-3 h-3" />
                        <span>
                          {isEn ? `Conflict: ${conflictNames}` : `تعارض مع: ${conflictNames}`}
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {isEn ? item.descriptionEn : item.descriptionAr}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isRecording ? (
                    <button
                      type="button"
                      onClick={() => setRecordingId(null)}
                      className="min-h-[34px] px-3 rounded-lg border-2 border-[#c9a24b] bg-white dark:bg-[#0d1722] text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-extrabold inline-flex items-center gap-1.5 animate-pulse cursor-pointer"
                    >
                      <span>{isEn ? 'Press any key… (Esc)' : 'اضغط الزر المطلوب… (Esc)'}</span>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <>
                      {item.combo ? (
                        <KeyCapBadges combo={item.combo} />
                      ) : (
                        <span className="text-[11px] text-slate-400 font-semibold px-1.5">
                          {isEn ? 'Unassigned' : 'بدون زر'}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setPendingConflict(null);
                          setRecordingId(item.id);
                        }}
                        aria-label={
                          isEn
                            ? `Change shortcut for ${item.labelEn}`
                            : `تغيير زر اختصار ${item.labelAr}`
                        }
                        className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] hover:border-[#c9a24b] cursor-pointer"
                      >
                        {isEn ? 'Set Key' : 'تغيير الزر'}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      applyConfig(
                        updateSingleShortcut(config, item.id, { enabled: !item.enabled })
                      )
                    }
                    aria-label={
                      item.enabled
                        ? isEn
                          ? `Disable ${item.labelEn}`
                          : `إيقاف ${item.labelAr}`
                        : isEn
                        ? `Enable ${item.labelEn}`
                        : `تفعيل ${item.labelAr}`
                    }
                    title={item.enabled ? (isEn ? 'Disable' : 'إيقاف') : isEn ? 'Enable' : 'تفعيل'}
                    className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                      item.enabled
                        ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {item.enabled ? (isEn ? 'ON' : 'مفعّل') : isEn ? 'OFF' : 'متوقف'}
                  </button>

                  {item.combo && (
                    <button
                      type="button"
                      onClick={() =>
                        applyConfig(
                          updateSingleShortcut(config, item.id, { combo: '', enabled: false })
                        )
                      }
                      aria-label={
                        isEn
                          ? `Clear shortcut for ${item.labelEn}`
                          : `مسح زر ${item.labelAr}`
                      }
                      title={isEn ? 'Clear key' : 'مسح الزر'}
                      className="min-h-[32px] w-[32px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:border-rose-300 grid place-items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {item.isCustomized && (
                    <button
                      type="button"
                      onClick={() => applyConfig(resetSingleShortcut(config, item.id))}
                      aria-label={
                        isEn
                          ? `Reset shortcut for ${item.labelEn}`
                          : `استعادة الافتراضي لاختصار ${item.labelAr}`
                      }
                      title={isEn ? 'Restore default' : 'استعادة الافتراضي'}
                      className="min-h-[32px] w-[32px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#8f6c1e] hover:border-[#c9a24b] grid place-items-center cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </article>
  );
};
