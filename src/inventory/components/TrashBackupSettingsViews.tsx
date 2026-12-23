import React, { useEffect, useState } from 'react';
import { Download, RotateCcw, Settings, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { getInvDict } from '../i18n';
import {
  detectNonInventoryBackupKind,
  downloadInventoryBackupJson,
  parseInventoryBackupPayload,
} from '../lib/backup';
import { formatBranchActionError } from '../lib/branches';
import { getLabelPresetDimensions } from '../lib/labelPdf';
import {
  normalizeInvSettings,
  parseThresholdInputValue,
  resolvePresetAfterDimensionChange,
} from '../lib/settings';
import { readUploadedTextFile } from '../../utils/customerBackup';
import {
  InvBackupPayload,
  InvBackupRecord,
  InvBranch,
  InvCategory,
  InvLabelPreset,
  InvLanguage,
  InvModel,
  InvSettings,
  InvVariant,
} from '../types';

/* ------------------- Trash View ------------------- */
interface TrashViewProps {
  lang: InvLanguage;
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  branches?: InvBranch[];
  onRestoreBranch?: (id: string) => Promise<void>;
  onPermanentDeleteBranch?: (id: string) => Promise<void>;
  onRestoreCategory: (id: string) => Promise<void>;
  onPermanentDeleteCategory: (id: string) => Promise<void>;
  onRestoreModel: (id: string) => Promise<void>;
  onPermanentDeleteModel: (id: string) => Promise<void>;
  onRestoreVariant: (id: string) => Promise<void>;
  onPermanentDeleteVariant: (id: string) => Promise<void>;
  onToast: (msg: string) => void;
}

export const TrashView: React.FC<TrashViewProps> = ({
  lang,
  categories,
  models,
  variants,
  branches = [],
  onRestoreBranch,
  onPermanentDeleteBranch,
  onRestoreCategory,
  onPermanentDeleteCategory,
  onRestoreModel,
  onPermanentDeleteModel,
  onRestoreVariant,
  onPermanentDeleteVariant,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const trashedBranches = branches.filter((b) => b.status === 'trashed');
  const trashedCats = categories.filter((c) => c.status === 'trashed');
  const trashedModels = models.filter((m) => m.status === 'trashed');
  const trashedModelIds = new Set(trashedModels.map((m) => m.id));
  const trashedSoloVariants = variants.filter(
    (v) => v.status === 'trashed' && !trashedModelIds.has(v.modelId)
  );

  const isEmpty =
    trashedBranches.length === 0 &&
    trashedCats.length === 0 &&
    trashedModels.length === 0 &&
    trashedSoloVariants.length === 0;

  return (
    <div className="space-y-4">
      {isEmpty ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center space-y-2">
          <Trash2 className="w-10 h-10 text-[#c9a24b] mx-auto opacity-75" />
          <p className="text-sm font-bold">{dict.empty.noTrash}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {trashedModels.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-extrabold">
                  {m.name} ({m.sku})
                </p>
                <p className="text-xs text-slate-500">
                  {lang === 'en' ? 'Deleted Model' : 'موديل محذوف'}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void onRestoreModel(m.id)
                      .then(() =>
                        onToast(lang === 'en' ? 'Model restored' : 'تم استعادة الموديل')
                      )
                      .catch((e) =>
                        onToast(
                          e instanceof Error
                            ? e.message
                            : lang === 'en'
                            ? 'Failed to restore model'
                            : 'تعذر استعادة الموديل'
                        )
                      )
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{dict.actions.restore}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPermanentDeleteModel(m.id)
                      .then(() =>
                        onToast(lang === 'en' ? 'Permanently deleted' : 'تم الحذف النهائي')
                      )
                      .catch((e) => onToast(e instanceof Error ? e.message : 'Error'))
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  {dict.actions.permanentDelete}
                </button>
              </div>
            </div>
          ))}

          {trashedSoloVariants.map((v) => (
            <div
              key={v.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-extrabold">
                  {v.modelName} · {v.colorName}
                </p>
                <p className="text-xs text-slate-500 font-mono-num">{v.barcode}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void onRestoreVariant(v.id)
                      .then(() =>
                        onToast(lang === 'en' ? 'Variant restored' : 'تم استعادة اللون')
                      )
                      .catch((e) =>
                        onToast(
                          e instanceof Error
                            ? e.message
                            : lang === 'en'
                            ? 'Failed to restore variant'
                            : 'تعذر استعادة اللون'
                        )
                      )
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{dict.actions.restore}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPermanentDeleteVariant(v.id)
                      .then(() =>
                        onToast(lang === 'en' ? 'Permanently deleted' : 'تم الحذف النهائي')
                      )
                      .catch((e) => onToast(e instanceof Error ? e.message : 'Error'))
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  {dict.actions.permanentDelete}
                </button>
              </div>
            </div>
          ))}

          {trashedCats.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-extrabold">
                  {c.nameAr} ({c.name})
                </p>
                <p className="text-xs text-slate-500">
                  {lang === 'en' ? 'Deleted Category' : 'تصنيف محذوف'}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void onRestoreCategory(c.id)
                      .then(() =>
                        onToast(lang === 'en' ? 'Category restored' : 'تم استعادة التصنيف')
                      )
                      .catch((e) =>
                        onToast(
                          e instanceof Error
                            ? e.message
                            : lang === 'en'
                            ? 'Failed to restore category'
                            : 'تعذر استعادة التصنيف'
                        )
                      )
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{dict.actions.restore}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPermanentDeleteCategory(c.id)
                      .then(() =>
                        onToast(lang === 'en' ? 'Permanently deleted' : 'تم الحذف النهائي')
                      )
                      .catch((e) => onToast(e instanceof Error ? e.message : 'Error'))
                  }
                  className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  {dict.actions.permanentDelete}
                </button>
              </div>
            </div>
          ))}

          {trashedBranches.map((b) => (
            <div
              key={b.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <p className="text-sm font-extrabold">
                  [{b.code}] {b.nameAr || b.name}
                </p>
                <p className="text-xs text-slate-500">
                  {lang === 'en' ? 'Deleted Branch' : 'فرع محذوف'}
                </p>
              </div>
              <div className="flex gap-2">
                {onRestoreBranch && (
                  <button
                    type="button"
                    onClick={() =>
                      void onRestoreBranch(b.id)
                        .then(() =>
                          onToast(lang === 'en' ? 'Branch restored' : 'تم استعادة الفرع')
                        )
                        .catch((e) =>
                          onToast(
                            e instanceof Error
                              ? e.message
                              : lang === 'en'
                              ? 'Failed to restore branch'
                              : 'تعذر استعادة الفرع'
                          )
                        )
                    }
                    className="min-h-[36px] px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{dict.actions.restore}</span>
                  </button>
                )}
                {onPermanentDeleteBranch && (
                  <button
                    type="button"
                    onClick={() =>
                      void onPermanentDeleteBranch(b.id)
                        .then(() =>
                          onToast(lang === 'en' ? 'Permanently deleted' : 'تم الحذف النهائي')
                        )
                        .catch((e) => onToast(e instanceof Error ? e.message : 'Error'))
                    }
                    className="min-h-[36px] px-3 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                  >
                    {dict.actions.permanentDelete}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ------------------- Backup View ------------------- */
interface BackupViewProps {
  lang: InvLanguage;
  backups: InvBackupRecord[];
  onCreateBackup: (kind: 'manual' | 'auto_daily', note?: string) => Promise<{
    record: InvBackupRecord;
    payload: InvBackupPayload;
  }>;
  onRestoreBackupPayload: (payload: InvBackupPayload) => Promise<void>;
  onToast: (msg: string) => void;
}

export const BackupView: React.FC<BackupViewProps> = ({
  lang,
  backups,
  onCreateBackup,
  onRestoreBackupPayload,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const [pendingRestore, setPendingRestore] = useState<InvBackupPayload | null>(null);
  const [busy, setBusy] = useState(false);

  const handleManualBackup = async () => {
    setBusy(true);
    try {
      const { payload } = await onCreateBackup('manual');
      downloadInventoryBackupJson(payload);
      onToast(
        lang === 'en'
          ? 'Backup saved and downloaded as JSON'
          : 'تم حفظ النسخة الاحتياطية وتحميل ملف JSON'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const rawText = await readUploadedTextFile(file);
      const parsed = parseInventoryBackupPayload(rawText);
      if (!parsed) {
        const nonInvKind = detectNonInventoryBackupKind(rawText);
        if (nonInvKind === 'lenses') {
          onToast(
            lang === 'en'
              ? 'This is a lens inventory backup — restore it from Lens Inventory in Settings'
              : 'هذا ملف مخزون عدسات وليس إطارات — استعده من قسم مخزون العدسات في الإعدادات'
          );
        } else if (nonInvKind === 'customers_or_repairs') {
          onToast(
            lang === 'en'
              ? 'This backup contains customers/repairs only without frames inventory'
              : 'هذا الملف يخص العملاء/التصليح ولا يحتوي على بيانات مخزون النظارات'
          );
        } else {
          onToast(
            lang === 'en'
              ? 'Invalid frames inventory backup file'
              : 'ملف النسخة الاحتياطية غير صالح أو لا يحتوي على بيانات مخزون النظارات'
          );
        }
        return;
      }
      setPendingRestore(parsed);
    } catch {
      onToast(lang === 'en' ? 'Failed to read backup file' : 'تعذر قراءة ملف النسخة الاحتياطية');
    } finally {
      input.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#c9a24b]" />
              <span>{dict.nav.backup}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'en'
                ? 'Daily automatic snapshot runs when opening inventory, plus on-demand JSON backups & GitHub nightly export workflow.'
                : 'يتم إنشاء نسخة احتياطية يومية تلقائية عند فتح المخزون، مع دعم النسخ اليدوي بصيغة JSON.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleManualBackup()}
              className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{dict.actions.createBackup}</span>
            </button>
            <label className="min-h-[40px] px-4 rounded-xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{dict.actions.restoreBackup}</span>
              <input
                type="file"
                accept=".json,.txt,application/json,text/plain,*/*"
                onChange={(e) => void handleUploadBackupFile(e)}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Confirm Restore Preview */}
      {pendingRestore && (
        <div className="rounded-2xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1a2936] p-4 space-y-3">
          <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
            {lang === 'en' ? 'Confirm Backup Restore' : 'تأكيد استعادة النسخة الاحتياطية'}
          </h3>
          <p className="text-xs text-slate-700 dark:text-slate-200 tabular-nums">
            {lang === 'en'
              ? `Models: ${pendingRestore.models.length} · Variants: ${pendingRestore.variants.length} · Categories: ${pendingRestore.categories.length}${
                  pendingRestore.branches ? ` · Branches: ${pendingRestore.branches.length}` : ''
                }`
              : `الموديلات: ${pendingRestore.models.length} · النظارات بالمخزون: ${pendingRestore.variants.filter((v) => v.status !== 'trashed').reduce((sum, v) => sum + Math.max(0, Number(v.qty) || 0), 0)} قطعة · الألوان: ${pendingRestore.variants.length} · التصنيفات: ${pendingRestore.categories.length}${
                  pendingRestore.branches ? ` · الفروع: ${pendingRestore.branches.length}` : ''
                }`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onRestoreBackupPayload(pendingRestore)
                  .then(() => {
                    setPendingRestore(null);
                    onToast(lang === 'en' ? 'Backup restored' : 'تم استعادة النسخة الاحتياطية بنجاح');
                  })
                  .catch((e) => onToast(e instanceof Error ? e.message : 'Error'))
                  .finally(() => setBusy(false));
              }}
              className="min-h-[38px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
            >
              {lang === 'en' ? 'Confirm Restore' : 'تأكيد الاستعادة'}
            </button>
            <button
              type="button"
              onClick={() => setPendingRestore(null)}
              className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              {dict.actions.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Saved Backup Records */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-x-auto">
        {backups.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">{dict.empty.noBackups}</p>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-[#e3f2fb]/75 dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Date' : 'التاريخ'}</th>
                <th className="px-3 py-2.5 text-start">{lang === 'en' ? 'Type' : 'النوع'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Models' : 'الموديلات'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Variants' : 'الألوان'}</th>
                <th className="px-3 py-2.5 text-center">{lang === 'en' ? 'Qty' : 'الكمية'}</th>
                <th className="px-3 py-2.5 text-end">{lang === 'en' ? 'Actions' : 'إجراءات'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {backups.map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2.5 tabular-nums">
                    {new Date(b.createdAtMs).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG')}
                  </td>
                  <td className="px-3 py-2.5 font-bold">
                    {b.kind === 'auto_daily'
                      ? lang === 'en'
                        ? 'Daily Auto'
                        : 'يومي تلقائي'
                      : lang === 'en'
                      ? 'Manual'
                      : 'يدوي'}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{b.modelsCount}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{b.variantsCount}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">{b.totalQty}</td>
                  <td className="px-3 py-2.5 text-end">
                    {b.payloadJson ? (
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = parseInventoryBackupPayload(b.payloadJson!);
                            if (parsed) downloadInventoryBackupJson(parsed);
                          }}
                          className="min-h-[30px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          JSON
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const parsed = parseInventoryBackupPayload(b.payloadJson!);
                            if (parsed) setPendingRestore(parsed);
                          }}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#c9a24b] text-white text-xs font-bold cursor-pointer"
                        >
                          {dict.actions.restore}
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400 font-mono-num">#{b.hash}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

/* ------------------- Settings View ------------------- */
interface SettingsViewProps {
  lang: InvLanguage;
  settings: InvSettings;
  onUpdateSettings: (patch: Partial<InvSettings>) => Promise<void>;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  settings,
  onUpdateSettings,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const [threshold, setThreshold] = useState(String(settings.defaultLowStockThreshold));
  const [preset, setPreset] = useState<InvLabelPreset>(settings.labelPreset);
  const [widthMm, setWidthMm] = useState(String(settings.labelWidthMm));
  const [heightMm, setHeightMm] = useState(String(settings.labelHeightMm));
  const [language, setLanguage] = useState<InvLanguage>(settings.language);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setThreshold(String(settings.defaultLowStockThreshold));
    setPreset(settings.labelPreset);
    setWidthMm(String(settings.labelWidthMm));
    setHeightMm(String(settings.labelHeightMm));
    setLanguage(settings.language);
  }, [
    settings.defaultLowStockThreshold,
    settings.labelPreset,
    settings.labelWidthMm,
    settings.labelHeightMm,
    settings.language,
  ]);

  const activeIsEn = language === 'en';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const normalized = normalizeInvSettings(
        {
          defaultLowStockThreshold: parseThresholdInputValue(
            threshold,
            settings.defaultLowStockThreshold
          ),
          labelPreset: preset,
          labelWidthMm: Number(widthMm),
          labelHeightMm: Number(heightMm),
          language,
          activeBranchId: settings.activeBranchId,
        },
        settings
      );
      await onUpdateSettings(normalized);
      setThreshold(String(normalized.defaultLowStockThreshold));
      setPreset(normalized.labelPreset);
      setWidthMm(String(normalized.labelWidthMm));
      setHeightMm(String(normalized.labelHeightMm));
      setLanguage(normalized.language);
      onToast(
        normalized.language === 'en' ? 'Inventory settings saved' : 'تم حفظ إعدادات المخزون'
      );
    } catch (err) {
      onToast(formatBranchActionError(err, language));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-5 max-w-xl space-y-4"
    >
      <h2 className="text-sm font-extrabold flex items-center gap-2">
        <Settings className="w-4 h-4 text-[#c9a24b]" />
        <span>{dict.nav.settings}</span>
      </h2>

      <div>
        <label htmlFor="inv-settings-lang" className="text-xs font-semibold block mb-1">
          {activeIsEn ? 'Interface Language' : 'لغة الواجهة'}
        </label>
        <select
          id="inv-settings-lang"
          value={language}
          onChange={(e) => setLanguage(e.target.value as InvLanguage)}
          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm cursor-pointer"
        >
          <option value="ar">العربية (RTL)</option>
          <option value="en">English (LTR)</option>
        </select>
      </div>

      <div>
        <label htmlFor="inv-settings-threshold" className="text-xs font-semibold block mb-1">
          {activeIsEn
            ? 'Default Low-Stock Alert Threshold'
            : 'الحد الافتراضي لتنبيه انخفاض المخزون'}
        </label>
        <input
          id="inv-settings-threshold"
          type="number"
          min="0"
          step="1"
          value={threshold}
          onChange={(e) => setThreshold(e.target.value)}
          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="inv-settings-preset" className="text-xs font-semibold block mb-1">
            {activeIsEn ? 'Default Label Preset' : 'مقاس الملصق الافتراضي'}
          </label>
          <select
            id="inv-settings-preset"
            value={preset}
            onChange={(e) => {
              const nextPreset = e.target.value as InvLabelPreset;
              setPreset(nextPreset);
              if (nextPreset !== 'custom') {
                const dims = getLabelPresetDimensions(
                  nextPreset,
                  Number(widthMm) || settings.labelWidthMm,
                  Number(heightMm) || settings.labelHeightMm
                );
                setWidthMm(String(dims.widthMm));
                setHeightMm(String(dims.heightMm));
              }
            }}
            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs cursor-pointer"
          >
            <option value="thermal_40x26">40 × 26 mm (MIDO Luxury QR)</option>
            <option value="thermal_40x60">40 × 60 mm (4×6 سم)</option>
            <option value="thermal_50x30">50 × 30 mm</option>
            <option value="thermal_40x20">40 × 20 mm</option>
            <option value="a4_grid">{activeIsEn ? 'A4 Grid' : 'شبكة A4'}</option>
            <option value="custom">{activeIsEn ? 'Custom' : 'مقاس مخصص'}</option>
          </select>
        </div>
        <div>
          <label htmlFor="inv-settings-width" className="text-xs font-semibold block mb-1">
            {activeIsEn ? 'Width (mm)' : 'العرض (مم)'}
          </label>
          <input
            id="inv-settings-width"
            type="number"
            min="20"
            max="200"
            value={widthMm}
            onChange={(e) => {
              const val = e.target.value;
              setWidthMm(val);
              const w = Number(val);
              const h = Number(heightMm);
              if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
                setPreset((prev) => resolvePresetAfterDimensionChange(prev, w, h));
              }
            }}
            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
          />
        </div>
        <div>
          <label htmlFor="inv-settings-height" className="text-xs font-semibold block mb-1">
            {activeIsEn ? 'Height (mm)' : 'الارتفاع (مم)'}
          </label>
          <input
            id="inv-settings-height"
            type="number"
            min="12"
            max="150"
            value={heightMm}
            onChange={(e) => {
              const val = e.target.value;
              setHeightMm(val);
              const w = Number(widthMm);
              const h = Number(val);
              if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
                setPreset((prev) => resolvePresetAfterDimensionChange(prev, w, h));
              }
            }}
            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="min-h-[42px] px-6 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
      >
        {saving ? (activeIsEn ? 'Saving...' : 'جاري الحفظ...') : dict.actions.save}
      </button>
    </form>
  );
};
