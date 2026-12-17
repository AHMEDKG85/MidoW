import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCode2,
  FolderGit2,
  GitBranch,
  Glasses,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { authenticatedOperationsFetch } from '../../lib/firebase';
import { readUploadedTextFile } from '../../utils/customerBackup';
import {
  buildGitHubCatalogTemplateJson,
  DEFAULT_GLASSES_GITHUB_REPO,
  GitHubCatalogCandidateItem,
  mapGitHubItemsToImportRows,
  parseGitHubInventoryText,
} from '../lib/githubImport';
import { ExcelImportValidationResult } from '../lib/excel';
import { InvBackupPayload, InvCategory, InvLanguage, InvModel, InvVariant } from '../types';

export interface GitHubInspectApiResponse {
  ok: boolean;
  error?: string;
  repo?: {
    owner: string;
    repo: string;
    fullName: string;
    htmlUrl: string;
    description?: string;
    branch: string;
    defaultBranch: string;
    updatedAt?: string;
    totalFilesCount: number;
  };
  candidateFiles?: string[];
  selectedFilePath?: string | null;
  detectedSchemaCategories?: Array<{ id: string; name: string; nameAr: string }>;
  parsedKind?: 'backup' | 'catalog' | 'none';
  items?: GitHubCatalogCandidateItem[];
  backupPayload?: InvBackupPayload;
  parseWarning?: string;
}

interface GitHubImportViewProps {
  lang?: InvLanguage;
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  defaultThreshold: number;
  onImportValidRows: (
    rows: ExcelImportValidationResult['rows']
  ) => Promise<{ modelsCreated: number; variantsCreated: number }>;
  onRestoreBackupPayload: (payload: InvBackupPayload) => Promise<void>;
  onImportSuccess?: () => void;
  onToast: (msg: string) => void;
}

export const GitHubImportView: React.FC<GitHubImportViewProps> = ({
  lang = 'ar',
  categories,
  models,
  variants,
  defaultThreshold,
  onImportValidRows,
  onRestoreBackupPayload,
  onImportSuccess,
  onToast,
}) => {
  const [repoUrl, setRepoUrl] = useState(DEFAULT_GLASSES_GITHUB_REPO);
  const [branch, setBranch] = useState('main');
  const [filePath, setFilePath] = useState('');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [inspectResult, setInspectResult] = useState<GitHubInspectApiResponse | null>(null);
  const [localPreviewItems, setLocalPreviewItems] = useState<GitHubCatalogCandidateItem[] | null>(
    null
  );
  const [localBackupPayload, setLocalBackupPayload] = useState<InvBackupPayload | null>(null);
  const [localFileName, setLocalFileName] = useState<string>('');

  const activeItems = localPreviewItems ?? inspectResult?.items ?? [];
  const activeBackupPayload = localBackupPayload ?? inspectResult?.backupPayload ?? null;

  const validation = useMemo<ExcelImportValidationResult | null>(() => {
    if (activeItems.length === 0) return null;
    return mapGitHubItemsToImportRows({
      items: activeItems,
      existingModels: models,
      existingVariants: variants,
      categories,
      defaultThreshold,
    });
  }, [activeItems, categories, defaultThreshold, models, variants]);

  const handleInspectGitHub = async (overridePath?: string) => {
    setLoading(true);
    setLocalPreviewItems(null);
    setLocalBackupPayload(null);
    setLocalFileName('');
    try {
      const targetPath = overridePath !== undefined ? overridePath : filePath;
      const res = await authenticatedOperationsFetch('/api/inventory/github-inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoUrl: repoUrl.trim() || DEFAULT_GLASSES_GITHUB_REPO,
          branch: branch.trim(),
          filePath: targetPath.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({
        ok: false,
        error: 'تعذر قراءة استجابة الخادم',
      }))) as GitHubInspectApiResponse;
      setInspectResult(data);
      if (!data.ok) {
        onToast(data.error || 'تعذر الاتصال بمستودع GitHub');
        return;
      }
      if (data.selectedFilePath) {
        setFilePath(data.selectedFilePath);
      }
      if (data.items && data.items.length > 0) {
        onToast(
          lang === 'en'
            ? `Loaded ${data.items.length} eyewear item(s) from GitHub`
            : `تم جلب ${data.items.length} صنف نظارات من مستودع GitHub للمعاينة`
        );
      } else {
        onToast(
          lang === 'en'
            ? 'Repository inspected — no JSON/CSV/XLSX catalog file found yet'
            : 'تم فحص المستودع بنجاح — اختر ملف بيانات أو ارفع ملف كتالوج جاهز'
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر الاتصال بخادم الفحص');
    } finally {
      setLoading(false);
    }
  };

  const handleLocalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await readUploadedTextFile(file);
      const parsed = parseGitHubInventoryText(file.name, text);
      if (!parsed) {
        onToast('تعذر قراءة بيانات النظارات من هذا الملف (استخدم صيغة JSON أو CSV)');
        return;
      }
      setLocalFileName(file.name);
      setLocalPreviewItems(parsed.items);
      setLocalBackupPayload(parsed.kind === 'backup' ? parsed.backupPayload : null);
      onToast(`تم تجهيز ${parsed.items.length} صنف من الملف ${file.name}`);
    } catch {
      onToast('تعذر قراءة الملف المختار');
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadTemplate = () => {
    const jsonText = buildGitHubCatalogTemplateJson(categories);
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'glasses-catalog.json';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onToast('تم تنزيل قالب glasses-catalog.json — ارفعه على GitHub أو استورده مباشرة');
  };

  const handleCommitImport = async () => {
    setImporting(true);
    try {
      if (activeBackupPayload) {
        await onRestoreBackupPayload(activeBackupPayload);
        onToast(
          lang === 'en'
            ? `Imported ${activeBackupPayload.models.length} models from repository backup`
            : `تم استيراد ${activeBackupPayload.models.length} موديل من نسخة المستودع بنجاح`
        );
      } else if (validation && validation.validCount > 0) {
        const validRows = validation.rows.filter((r) => r.isValid);
        const res = await onImportValidRows(validRows);
        onToast(
          lang === 'en'
            ? `Imported ${res.modelsCreated} model(s) and ${res.variantsCreated} variant(s)`
            : `تم استيراد ${res.modelsCreated} موديل و ${res.variantsCreated} لون إلى مخزون التطبيق`
        );
      } else {
        onToast('لا توجد منتجات صالحة للاستيراد');
        return;
      }
      setLocalPreviewItems(null);
      setLocalBackupPayload(null);
      setInspectResult((prev) => (prev ? { ...prev, items: [] } : null));
      onImportSuccess?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إتمام الاستيراد');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* GitHub Repo Connector Card */}
      <div className="rounded-2xl border border-[#c9a24b]/45 bg-white dark:bg-[#15232f] p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-[#fbf6ea] dark:bg-[#1f2c39] border border-[#c9a24b]/40 text-[#a8832f] dark:text-[#e8cf8b] grid place-items-center shrink-0">
                <FolderGit2 className="w-4 h-4" />
              </span>
              <span>
                {lang === 'en'
                  ? 'Import Eyewear Inventory from GitHub'
                  : 'استيراد مخزون النظارات من مستودع GitHub'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'en'
                ? 'Scans the GitHub repository for eyewear catalogs (.json, .csv, .xlsx), previews items, and imports them into your inventory.'
                : 'يفحص مستودع GitHub ويجلب ملفات مخزون النظارات (JSON أو CSV أو Excel) مع معاينة وفحص قبل الإضافة لقسم المنتجات.'}
            </p>
          </div>

          <a
            href="https://github.com/AHMEDKG85/Mido-Optics-Glasses"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[34px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1.5 hover:border-[#c9a24b]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>فتح المستودع على GitHub</span>
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <label
              htmlFor="gh-repo-url"
              className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1"
            >
              رابط مستودع GitHub
            </label>
            <input
              id="gh-repo-url"
              type="url"
              dir="ltr"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder={DEFAULT_GLASSES_GITHUB_REPO}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-xs sm:text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="gh-branch"
              className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1"
            >
              الفرع (Branch)
            </label>
            <input
              id="gh-branch"
              type="text"
              dir="ltr"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="main"
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-xs sm:text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
            />
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="gh-file-path"
              className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1"
            >
              مسار ملف المخزون داخل المستودع (اختياري)
            </label>
            <input
              id="gh-file-path"
              type="text"
              dir="ltr"
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              placeholder="مثال: glasses-catalog.json"
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-xs sm:text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleInspectGitHub()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'جاري فحص المستودع...' : 'فحص وجلب مخزون النظارات من GitHub'}</span>
          </button>

          <label className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] hover:border-[#c9a24b] text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-4 h-4 text-[#c9a24b]" />
            <span>رفع ملف JSON / CSV محلياً</span>
            <input
              type="file"
              accept=".json,.csv"
              onChange={(e) => void handleLocalFileUpload(e)}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#c9a24b]"
          >
            <Download className="w-4 h-4" />
            <span>تنزيل قالب glasses-catalog.json</span>
          </button>
        </div>

        {/* Repository Inspection Summary */}
        {inspectResult?.ok && inspectResult.repo && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/70 dark:bg-[#0d1722]/80 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 flex-wrap">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span dir="ltr" className="font-mono-num">
                  {inspectResult.repo.fullName}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 font-mono-num text-[11px]">
                  <GitBranch className="w-3 h-3 text-[#c9a24b]" />
                  {inspectResult.repo.branch}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  ({inspectResult.repo.totalFilesCount} ملف في المستودع)
                </span>
              </div>
              {inspectResult.detectedSchemaCategories &&
                inspectResult.detectedSchemaCategories.length > 0 && (
                  <span className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    تصنيفات النظام بالمستودع: {inspectResult.detectedSchemaCategories.length} تصنيفات
                  </span>
                )}
            </div>

            {inspectResult.candidateFiles && inspectResult.candidateFiles.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  ملفات المخزون المكتشفة:
                </span>
                {inspectResult.candidateFiles.slice(0, 8).map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    onClick={() => {
                      setFilePath(candidate);
                      void handleInspectGitHub(candidate);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold border cursor-pointer transition-colors ${
                      inspectResult.selectedFilePath === candidate
                        ? 'border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-slate-600 dark:text-slate-300 hover:border-[#c9a24b]'
                    }`}
                  >
                    <FileCode2 className="w-3 h-3 inline ml-1" />
                    {candidate}
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <p className="font-bold flex items-center gap-1.5">
                  <Glasses className="w-4 h-4 shrink-0" />
                  <span>
                    تم الاتصال بالمستودع ({inspectResult.repo.fullName}) بنجاح — يحتوي حالياً على هيكل البرنامج والتصنيفات الـ 6 دون ملف منتجات JSON/CSV/Excel مرفوع بعد.
                  </span>
                </p>
                <p className="text-[11px] opacity-90">
                  للاستيراد المباشر من GitHub: نزّل قالب <code className="font-mono-num font-bold">glasses-catalog.json</code> أو ملف الإكسل، أضف موديلات النظارات فيه ثم ارفعه إلى مستودع GitHub واضغط &ldquo;فحص وجلب&rdquo; مرة أخرى.
                </p>
              </div>
            )}

            {inspectResult.parseWarning && (
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{inspectResult.parseWarning}</span>
              </p>
            )}
          </div>
        )}

        {inspectResult && !inspectResult.ok && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{inspectResult.error}</span>
          </div>
        )}
      </div>

      {/* Parsed Items Validation & Import Preview Table */}
      {validation && activeItems.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-extrabold flex items-center gap-3 flex-wrap">
              <span>
                معاينة المنتجات الجاهزة للاستيراد ({activeItems.length})
                {localFileName ? ` · ${localFileName}` : ''}
              </span>
              {activeBackupPayload ? (
                <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ✓ نسخة مخزون متكاملة ({activeBackupPayload.models.length} موديل)
                </span>
              ) : (
                <>
                  <span className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                    ✓ صالح: {validation.validCount} ({validation.groupedModelsCount} موديل)
                  </span>
                  {validation.errorCount > 0 && (
                    <span className="text-rose-700 dark:text-rose-400 tabular-nums">
                      ✕ أخطاء/مكرر: {validation.errorCount}
                    </span>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              disabled={importing || (!activeBackupPayload && validation.validCount === 0)}
              onClick={() => void handleCommitImport()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {importing
                  ? 'جاري الاستيراد...'
                  : activeBackupPayload
                  ? `استيراد ${activeBackupPayload.models.length} موديل إلى المخزون`
                  : `استيراد ${validation.validCount} صنف إلى المخزون`}
              </span>
            </button>
          </div>

          <div className="overflow-x-auto max-h-[360px]">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-[#f3f9fd] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                  <th className="px-2.5 py-2 text-start">#</th>
                  <th className="px-2.5 py-2 text-start">SKU</th>
                  <th className="px-2.5 py-2 text-start">اسم الموديل</th>
                  <th className="px-2.5 py-2 text-start">الماركة</th>
                  <th className="px-2.5 py-2 text-start">التصنيف</th>
                  <th className="px-2.5 py-2 text-start">اللون</th>
                  <th className="px-2.5 py-2 text-center">الكمية</th>
                  <th className="px-2.5 py-2 text-center">السعر</th>
                  <th className="px-2.5 py-2 text-start">الفحص</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {validation.rows.map((r) => (
                  <tr
                    key={r.rowNumber}
                    className={r.isValid || activeBackupPayload ? '' : 'bg-rose-50/70 dark:bg-rose-950/25'}
                  >
                    <td className="px-2.5 py-2 tabular-nums">{r.rowNumber}</td>
                    <td dir="ltr" className="px-2.5 py-2 font-mono-num">
                      {r.sku}
                    </td>
                    <td className="px-2.5 py-2 font-semibold">{r.modelName}</td>
                    <td className="px-2.5 py-2">{r.brand || '—'}</td>
                    <td className="px-2.5 py-2">{r.matchedCategoryLabel}</td>
                    <td className="px-2.5 py-2">{r.colorName}</td>
                    <td className="px-2.5 py-2 text-center tabular-nums">{r.qty}</td>
                    <td className="px-2.5 py-2 text-center tabular-nums">{r.price} ج.م</td>
                    <td className="px-2.5 py-2">
                      {r.isValid || activeBackupPayload ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">✓ جاهز</span>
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
