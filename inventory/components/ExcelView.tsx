import React, { useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload, AlertCircle } from 'lucide-react';
import { getInvDict } from '../i18n';
import { getBranchDisplayName } from '../lib/branches';
import {
  downloadExcelImportTemplate,
  ExcelImportValidationResult,
  exportInventoryToExcel,
  parseExcelImportFile,
  validateExcelImportRows,
} from '../lib/excel';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvLanguage,
  InvModel,
  InvMovement,
  InvVariant,
} from '../types';

interface ExcelViewProps {
  lang: InvLanguage;
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  movements: InvMovement[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  effectiveBranchId?: string;
  defaultThreshold: number;
  onImportValidRows: (
    rows: ExcelImportValidationResult['rows'],
    branchId?: string
  ) => Promise<{ modelsCreated: number; variantsCreated: number }>;
  onToast: (msg: string) => void;
}

export const ExcelView: React.FC<ExcelViewProps> = ({
  lang,
  categories,
  models,
  variants,
  movements,
  branches = [],
  branchStock = [],
  effectiveBranchId = DEFAULT_MAIN_BRANCH_ID,
  defaultThreshold,
  onImportValidRows,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const activeBranches = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const [targetBranchId, setTargetBranchId] = useState(effectiveBranchId);
  const [preview, setPreview] = useState<ExcelImportValidationResult | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawRows = await parseExcelImportFile(file);
      if (rawRows.length === 0) {
        onToast(lang === 'en' ? 'No rows found in Excel file' : 'لم يتم العثور على صفوف في ملف الإكسل');
        return;
      }
      const validated = validateExcelImportRows({
        rawRows,
        existingModels: models,
        existingVariants: variants,
        categories,
        defaultThreshold,
      });
      setPreview(validated);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to parse Excel file');
    } finally {
      e.target.value = '';
    }
  };

  const handleCommitImport = async () => {
    if (!preview || preview.validCount === 0) return;
    setImporting(true);
    try {
      const validRows = preview.rows.filter((r) => r.isValid);
      const res = await onImportValidRows(validRows, targetBranchId);
      setPreview(null);
      onToast(
        lang === 'en'
          ? `Imported ${res.modelsCreated} model(s) and ${res.variantsCreated} color variant(s)`
          : `تم استيراد ${res.modelsCreated} موديل و ${res.variantsCreated} لون بنجاح`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Step 1: Download Template */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <FileSpreadsheet className="w-5 h-5 text-[#c9a24b]" />
            <span>1. {dict.actions.downloadTemplate}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'en'
              ? 'Includes all active category names and sample column structure (no purchase prices).'
              : 'يحتوي على جميع الأعمدة المطلوبة وأسماء التصنيفات المعتمدة دون أي حقول تكلفة شراء.'}
          </p>
          <button
            type="button"
            onClick={() => void downloadExcelImportTemplate(categories)}
            className="w-full min-h-[42px] px-4 rounded-xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{dict.actions.downloadTemplate}</span>
          </button>
        </div>

        {/* Step 2: Upload & Preview */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <Upload className="w-5 h-5 text-[#c9a24b]" />
            <span>2. {dict.actions.importExcel}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'en'
              ? 'Validates categories, numeric quantities, duplicate SKUs, duplicate variants, and barcodes before saving.'
              : 'يفحص التصنيفات والأرقام وتكرار الـ SKU والباركود والألوان ويعرض معاينة قبل الحفظ.'}
          </p>
          {activeBranches.length > 0 && (
            <select
              value={targetBranchId}
              onChange={(e) => setTargetBranchId(e.target.value)}
              aria-label="Import target branch"
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-semibold"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  [{b.code}] {getBranchDisplayName(b, lang)}
                </option>
              ))}
            </select>
          )}
          <label className="w-full min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{lang === 'en' ? 'Select .xlsx File' : 'اختيار ملف Excel (.xlsx)'}</span>
            <input
              type="file"
              accept=".xlsx"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
          </label>
        </div>

        {/* Step 3: Export Current Data */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <Download className="w-5 h-5 text-emerald-600" />
            <span>3. {dict.actions.exportExcel}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'en'
              ? 'Exports two sheets: Current Inventory and Inventory Movements History.'
              : 'يصدّر ملف إكسل يحتوي على ورقتين: المخزون الحالي وسجل حركات المخزون.'}
          </p>
          <button
            type="button"
            onClick={() =>
              void exportInventoryToExcel({
                models,
                variants,
                categories,
                movements,
                branches,
                branchStock,
              }).then(() => onToast(lang === 'en' ? 'Excel exported' : 'تم تصدير ملف الإكسل'))
            }
            className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{dict.actions.exportExcel}</span>
          </button>
        </div>
      </div>

      {/* Import Validation Preview */}
      {preview && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-extrabold flex items-center gap-3 flex-wrap">
              <span>
                {lang === 'en' ? 'Import Preview' : 'معاينة الاستيراد'} ({preview.rows.length})
              </span>
              <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                ✓ {lang === 'en' ? 'Valid' : 'صالح'}: {preview.validCount} ({preview.groupedModelsCount}{' '}
                {lang === 'en' ? 'models' : 'موديل'})
              </span>
              {preview.errorCount > 0 && (
                <span className="text-rose-700 dark:text-rose-400 tabular-nums">
                  ✕ {lang === 'en' ? 'Errors' : 'أخطاء'}: {preview.errorCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={importing || preview.validCount === 0}
                onClick={() => void handleCommitImport()}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {importing
                    ? '...'
                    : lang === 'en'
                    ? `Import ${preview.validCount} Valid Rows`
                    : `استيراد ${preview.validCount} صف صالح`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                {dict.actions.cancel}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[380px]">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                  <th className="px-2.5 py-2 text-start">#</th>
                  <th className="px-2.5 py-2 text-start">SKU</th>
                  <th className="px-2.5 py-2 text-start">{dict.fields.modelName}</th>
                  <th className="px-2.5 py-2 text-start">{dict.fields.category}</th>
                  <th className="px-2.5 py-2 text-start">{dict.fields.colorName}</th>
                  <th className="px-2.5 py-2 text-center">{dict.fields.qty}</th>
                  <th className="px-2.5 py-2 text-center">{dict.fields.price}</th>
                  <th className="px-2.5 py-2 text-start">{lang === 'en' ? 'Validation' : 'الفحص'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.rows.map((r) => (
                  <tr
                    key={r.rowNumber}
                    className={r.isValid ? '' : 'bg-rose-50/70 dark:bg-rose-950/25'}
                  >
                    <td className="px-2.5 py-2 tabular-nums">{r.rowNumber}</td>
                    <td dir="ltr" className="px-2.5 py-2 font-mono-num">
                      {r.sku}
                    </td>
                    <td className="px-2.5 py-2 font-semibold">{r.modelName}</td>
                    <td className="px-2.5 py-2">{r.matchedCategoryLabel}</td>
                    <td className="px-2.5 py-2">{r.colorName}</td>
                    <td className="px-2.5 py-2 text-center tabular-nums">{r.qty}</td>
                    <td className="px-2.5 py-2 text-center tabular-nums">{r.price}</td>
                    <td className="px-2.5 py-2">
                      {r.isValid ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">✓ OK</span>
                      ) : (
                        <span className="text-rose-700 dark:text-rose-400 inline-flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{r.errors.join(' · ')}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
