import React, { useState } from 'react';
import { ArrowRightLeft, Edit3, FolderPlus, Layers, Plus, Trash2 } from 'lucide-react';
import { getInvDict } from '../i18n';
import { InvCategory, InvLanguage, InvModel, InvVariant } from '../types';

interface CategoriesViewProps {
  lang: InvLanguage;
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  onAddCategory: (name: string, nameAr: string) => Promise<void>;
  onRenameCategory: (categoryId: string, name: string, nameAr: string) => Promise<void>;
  onSoftDeleteCategory: (categoryId: string, moveToCategoryId?: string) => Promise<void>;
  onMoveModelsToCategory: (modelIds: string[], targetCategoryId: string) => Promise<void>;
  onOpenCategoryProducts: (categoryId: string) => void;
  onToast: (msg: string) => void;
}

export const CategoriesView: React.FC<CategoriesViewProps> = ({
  lang,
  categories,
  models,
  variants,
  onAddCategory,
  onRenameCategory,
  onSoftDeleteCategory,
  onMoveModelsToCategory,
  onOpenCategoryProducts,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const [newName, setNewName] = useState('');
  const [newNameAr, setNewNameAr] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editNameAr, setEditNameAr] = useState('');
  const [moveSourceCatId, setMoveSourceCatId] = useState<string | null>(null);
  const [moveTargetCatId, setMoveTargetCatId] = useState<string>('');
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const activeCategories = categories.filter((c) => c.status === 'active');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() && !newNameAr.trim()) return;
    setBusy(true);
    try {
      await onAddCategory(newName.trim() || newNameAr.trim(), newNameAr.trim() || newName.trim());
      setNewName('');
      setNewNameAr('');
      onToast(lang === 'en' ? 'Category added' : 'تمت إضافة التصنيف');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRename = async (id: string) => {
    setBusy(true);
    try {
      await onRenameCategory(id, editName.trim() || editNameAr.trim(), editNameAr.trim() || editName.trim());
      setEditingId(null);
      onToast(lang === 'en' ? 'Category updated' : 'تم تعديل اسم التصنيف');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (cat: InvCategory) => {
    const linked = models.filter((m) => m.categoryId === cat.id && m.status === 'active');
    if (linked.length > 0) {
      setMoveSourceCatId(cat.id);
      setSelectedModelIds(linked.map((m) => m.id));
      const fallback = activeCategories.find((c) => c.id !== cat.id);
      setMoveTargetCatId(fallback?.id || '');
      onToast(
        lang === 'en'
          ? 'Move products to another category first before deleting this category'
          : 'اختر التصنيف البديل لنقل الموديلات قبل حذف التصنيف'
      );
      return;
    }
    setBusy(true);
    try {
      await onSoftDeleteCategory(cat.id);
      onToast(lang === 'en' ? 'Category moved to trash' : 'تم نقل التصنيف إلى سلة المحذوفات');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveAndOptionallyDelete = async (alsoDelete: boolean) => {
    if (!moveSourceCatId || !moveTargetCatId || selectedModelIds.length === 0) return;
    setBusy(true);
    try {
      if (alsoDelete) {
        await onSoftDeleteCategory(moveSourceCatId, moveTargetCatId);
        onToast(
          lang === 'en'
            ? 'Products moved and category moved to trash'
            : 'تم نقل المنتجات ونقل التصنيف إلى السلة'
        );
      } else {
        await onMoveModelsToCategory(selectedModelIds, moveTargetCatId);
        onToast(lang === 'en' ? 'Products moved successfully' : 'تم نقل المنتجات بنجاح');
      }
      setMoveSourceCatId(null);
      setSelectedModelIds([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const sourceModels = moveSourceCatId
    ? models.filter((m) => m.categoryId === moveSourceCatId && m.status === 'active')
    : [];

  return (
    <div className="space-y-5">
      {/* Add Category Bar */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 space-y-3"
      >
        <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <FolderPlus className="w-4 h-4 text-[#c9a24b]" />
          <span>{lang === 'en' ? 'Create New Category Page' : 'إنشاء صفحة / تصنيف جديد'}</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={newNameAr}
            onChange={(e) => setNewNameAr(e.target.value)}
            placeholder={lang === 'en' ? 'Arabic name (e.g. طبي أطفال)' : 'الاسم بالعربية (مثال: طبي أطفال)'}
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
          />
          <input
            type="text"
            dir="ltr"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="English name (e.g. Kids Optical)"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
          />
          <button
            type="submit"
            disabled={busy || (!newName.trim() && !newNameAr.trim())}
            className="min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{dict.actions.add}</span>
          </button>
        </div>
      </form>

      {/* Move Models Panel */}
      {moveSourceCatId && (
        <div className="rounded-2xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1a2936] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4" />
              <span>
                {lang === 'en' ? 'Move Products Between Categories' : 'نقل المنتجات إلى تصنيف آخر'}
              </span>
            </h3>
            <button
              type="button"
              onClick={() => setMoveSourceCatId(null)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              {dict.actions.cancel}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {sourceModels.map((m) => {
              const checked = selectedModelIds.includes(m.id);
              return (
                <label
                  key={m.id}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    checked
                      ? 'border-[#c9a24b] bg-white dark:bg-[#0d1722]'
                      : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-[#0d1722]/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSelectedModelIds((prev) =>
                        e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)
                      )
                    }
                  />
                  <span>
                    {m.name} ({m.sku})
                  </span>
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={moveTargetCatId}
              onChange={(e) => setMoveTargetCatId(e.target.value)}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
            >
              {activeCategories
                .filter((c) => c.id !== moveSourceCatId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === 'en' ? c.name : `${c.nameAr} (${c.name})`}
                  </option>
                ))}
            </select>
            <button
              type="button"
              disabled={busy || selectedModelIds.length === 0 || !moveTargetCatId}
              onClick={() => void handleMoveAndOptionallyDelete(false)}
              className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {lang === 'en' ? 'Move Selected Only' : 'نقل المحدد فقط'}
            </button>
            <button
              type="button"
              disabled={
                busy ||
                selectedModelIds.length !== sourceModels.length ||
                !moveTargetCatId
              }
              onClick={() => void handleMoveAndOptionallyDelete(true)}
              className="min-h-[40px] px-4 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {lang === 'en' ? 'Move All & Delete Category' : 'نقل الكل وحذف التصنيف'}
            </button>
          </div>
        </div>
      )}

      {/* Categories Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {activeCategories.map((cat) => {
          const catModels = models.filter((m) => m.categoryId === cat.id && m.status === 'active');
          const catVariants = variants.filter((v) => v.categoryId === cat.id && v.status === 'active');
          const totalUnits = catVariants.reduce((s, v) => s + v.qty, 0);
          const isEditing = editingId === cat.id;

          return (
            <article
              key={cat.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-4 flex flex-col justify-between gap-3"
            >
              {isEditing ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={editNameAr}
                    onChange={(e) => setEditNameAr(e.target.value)}
                    placeholder="الاسم بالعربية"
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
                  />
                  <input
                    type="text"
                    dir="ltr"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="English name"
                    className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveRename(cat.id)}
                      className="flex-1 min-h-[36px] rounded-xl bg-[#c9a24b] text-white text-xs font-bold cursor-pointer"
                    >
                      {dict.actions.save}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      {dict.actions.cancel}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-extrabold text-base text-slate-900 dark:text-white">
                          {lang === 'en' ? cat.name : cat.nameAr}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {lang === 'en' ? cat.nameAr : cat.name}
                          {cat.isDefault ? ` · ${lang === 'en' ? 'Default' : 'أساسي'}` : ''}
                        </p>
                      </div>
                      <span className="w-9 h-9 rounded-xl bg-[#f3f9fd] dark:bg-[#1b3042] text-[#c9a24b] grid place-items-center shrink-0">
                        <Layers className="w-4 h-4" />
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#f3f9fd] dark:bg-[#1b3042]/70 p-2.5 text-center text-xs tabular-nums">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {lang === 'en' ? 'Models' : 'الموديلات'}
                        </div>
                        <div className="font-extrabold text-sm">{catModels.length}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {lang === 'en' ? 'Colors' : 'الألوان'}
                        </div>
                        <div className="font-extrabold text-sm">{catVariants.length}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">
                          {lang === 'en' ? 'Units' : 'القطع'}
                        </div>
                        <div className="font-extrabold text-sm text-emerald-700 dark:text-emerald-400">
                          {totalUnits}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenCategoryProducts(cat.id)}
                      className="flex-1 min-h-[36px] px-3 rounded-xl bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold cursor-pointer hover:border hover:border-[#c9a24b]"
                    >
                      {lang === 'en' ? 'Open Page' : 'فتح الصفحة'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditName(cat.name);
                        setEditNameAr(cat.nameAr);
                      }}
                      aria-label={`${dict.actions.edit} ${cat.name}`}
                      className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] grid place-items-center cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {catModels.length > 0 && activeCategories.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoveSourceCatId(cat.id);
                          setSelectedModelIds(catModels.map((m) => m.id));
                          const other = activeCategories.find((c) => c.id !== cat.id);
                          setMoveTargetCatId(other?.id || '');
                        }}
                        title={lang === 'en' ? 'Move products' : 'نقل المنتجات'}
                        className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] grid place-items-center cursor-pointer"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(cat)}
                      aria-label={`${dict.actions.delete} ${cat.name}`}
                      className="min-h-[36px] min-w-[36px] px-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white grid place-items-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
};
