import React, { useEffect, useRef, useState } from 'react';
import { Check, Glasses, Plus, Trash2, Upload, X } from 'lucide-react';
import { compressFramePhotoFile } from '../../utils/image';
import { getInvDict } from '../i18n';
import { getBranchDisplayName } from '../lib/branches';
import {
  formatFrameSizeParts,
  parseFrameSizeParts,
  sanitizeDimensionInput,
} from '../lib/frameSize';
import {
  CreateModelWithVariantsInput,
  CreateVariantInput,
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvCategory,
  InvLanguage,
  InvModel,
  InvVariant,
  UpdateModelInput,
} from '../types';

interface DraftVariantRow {
  key: string;
  colorName: string;
  qty: string;
  price: string;
  barcode: string;
  lowStockThreshold: string;
  imageDataUrl: string;
}

interface ProductFormModalProps {
  isOpen: boolean;
  lang: InvLanguage;
  categories: InvCategory[];
  branches?: InvBranch[];
  defaultBranchId?: string;
  defaultThreshold: number;
  editingModel: InvModel | null;
  editingModelImageUrl?: string;
  preselectedCategoryId?: string;
  onClose: () => void;
  onCreate: (input: CreateModelWithVariantsInput) => Promise<{
    model: InvModel;
    variants: InvVariant[];
  }>;
  onUpdate: (input: UpdateModelInput) => Promise<void>;
  onToast: (msg: string) => void;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  lang,
  categories,
  branches = [],
  defaultBranchId,
  defaultThreshold,
  editingModel,
  editingModelImageUrl,
  preselectedCategoryId,
  onClose,
  onCreate,
  onUpdate,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const activeCategories = categories.filter((c) => c.status === 'active');
  const activeBranches = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [lensDiameter, setLensDiameter] = useState('');
  const [bridgeLength, setBridgeLength] = useState('');
  const [templeLength, setTempleLength] = useState('');
  const [notes, setNotes] = useState('');
  const [attributesText, setAttributesText] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string>('');
  const [removeModelImage, setRemoveModelImage] = useState(false);

  const [variants, setVariants] = useState<DraftVariantRow[]>([]);
  const [saving, setSaving] = useState(false);
  const skuInputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRemoveModelImage(false);
    if (editingModel) {
      setSku(editingModel.sku);
      setName(editingModel.name);
      setBrand(editingModel.brand);
      setCategoryId(editingModel.categoryId);
      const existingSizeParts = parseFrameSizeParts(editingModel.size);
      setLensDiameter(existingSizeParts.lensDiameter);
      setBridgeLength(existingSizeParts.bridgeLength);
      setTempleLength(existingSizeParts.templeLength);
      setNotes(editingModel.notes);
      setAttributesText(editingModel.attributesText || '');
      setImageDataUrl(editingModelImageUrl || '');
      setVariants([]);
      return;
    }

    setSku('');
    setName('');
    setBrand('');
    setCategoryId(
      preselectedCategoryId && preselectedCategoryId !== 'all'
        ? preselectedCategoryId
        : activeCategories[0]?.id || ''
    );
    setBranchId(defaultBranchId || activeBranches[0]?.id || DEFAULT_MAIN_BRANCH_ID);
    setLensDiameter('');
    setBridgeLength('');
    setTempleLength('');
    setNotes('');
    setAttributesText('');
    setImageDataUrl('');
    setVariants([
      {
        key: `v_${Date.now()}_1`,
        colorName: '',
        qty: '1',
        price: '',
        barcode: '',
        lowStockThreshold: String(defaultThreshold),
        imageDataUrl: '',
      },
    ]);
  }, [isOpen, editingModel, preselectedCategoryId, defaultThreshold]);

  useEffect(() => {
    if (!isOpen || !editingModel || removeModelImage) return;
    if (!imageDataUrl && editingModelImageUrl) {
      setImageDataUrl(editingModelImageUrl);
    }
  }, [isOpen, editingModel, editingModelImageUrl, imageDataUrl, removeModelImage]);

  useEffect(() => {
    if (!isOpen || editingModel) return;
    if (!categoryId && activeCategories[0]?.id) {
      setCategoryId(activeCategories[0].id);
    }
    if (!branchId && (defaultBranchId || activeBranches[0]?.id)) {
      setBranchId(defaultBranchId || activeBranches[0]?.id || DEFAULT_MAIN_BRANCH_ID);
    }
  }, [isOpen, editingModel, categoryId, branchId, activeCategories, activeBranches, defaultBranchId]);

  useEffect(() => {
    if (!isOpen || editingModel) return;
    const raf = requestAnimationFrame(() => {
      skuInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [isOpen, editingModel]);

  if (!isOpen) return null;

  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (
      e.key !== 'Enter' ||
      e.shiftKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.nativeEvent.isComposing
    ) {
      return;
    }

    const target = e.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) {
      return;
    }

    if (
      target instanceof HTMLInputElement &&
      ['hidden', 'file', 'button', 'submit', 'checkbox', 'radio'].includes(target.type)
    ) {
      return;
    }

    const form = formRef.current;
    if (!form) return;

    const focusables = Array.from(
      form.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button[type="submit"]:not([disabled])'
      )
    ).filter((el) => el.offsetParent !== null);

    const currentIndex = focusables.indexOf(target);
    if (currentIndex === -1 || currentIndex >= focusables.length - 1) return;

    e.preventDefault();
    const next = focusables[currentIndex + 1];
    next.focus();
    if (next instanceof HTMLInputElement) {
      try {
        next.select();
      } catch {
        // Ignore input types that do not support selection
      }
    }
  };

  const handleModelImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressFramePhotoFile(file, 360, 0.72);
      setImageDataUrl(compressed);
      setRemoveModelImage(false);
    } catch {
      onToast(lang === 'en' ? 'Failed to load image' : 'تعذر معالجة الصورة');
    } finally {
      e.target.value = '';
    }
  };

  const handleVariantImageUpload = async (
    key: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressFramePhotoFile(file, 320, 0.7);
      setVariants((prev) =>
        prev.map((row) => (row.key === key ? { ...row, imageDataUrl: compressed } : row))
      );
    } catch {
      onToast(lang === 'en' ? 'Failed to load image' : 'تعذر معالجة الصورة');
    } finally {
      e.target.value = '';
    }
  };

  const addDraftVariant = () => {
    setVariants((prev) => [
      ...prev,
      {
        key: `v_${Date.now()}_${prev.length + 1}`,
        colorName: '',
        qty: '0',
        price: prev[0]?.price || '',
        barcode: '',
        lowStockThreshold: String(defaultThreshold),
        imageDataUrl: '',
      },
    ]);
  };

  const updateDraftVariant = (key: string, patch: Partial<DraftVariantRow>) => {
    setVariants((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const removeDraftVariant = (key: string) => {
    setVariants((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim() || !categoryId) {
      onToast(
        lang === 'en'
          ? 'SKU, model name, and category are required'
          : 'كود SKU واسم الموديل والتصنيف حقول مطلوبة'
      );
      return;
    }

    setSaving(true);
    try {
      const formattedSize = formatFrameSizeParts({
        lensDiameter,
        bridgeLength,
        templeLength,
      });

      if (editingModel) {
        await onUpdate({
          id: editingModel.id,
          sku: sku.trim(),
          name: name.trim(),
          brand: brand.trim(),
          categoryId,
          size: formattedSize,
          notes: notes.trim(),
          attributesText: attributesText.trim(),
          imageDataUrl: removeModelImage
            ? null
            : imageDataUrl.startsWith('data:')
            ? imageDataUrl
            : undefined,
        });
        onToast(lang === 'en' ? 'Product updated' : 'تم تحديث بيانات الموديل');
        onClose();
        return;
      }

      const parsedVariants: CreateVariantInput[] = variants
        .filter((v) => v.colorName.trim().length > 0)
        .map((v) => ({
          colorName: v.colorName.trim(),
          qty: Math.max(0, Math.trunc(Number(v.qty) || 0)),
          price: Math.max(0, Number(v.price) || 0),
          barcode: v.barcode.trim() || undefined,
          lowStockThreshold: Math.max(0, Math.trunc(Number(v.lowStockThreshold) || defaultThreshold)),
          imageDataUrl: v.imageDataUrl || undefined,
        }));

      if (parsedVariants.length === 0) {
        onToast(
          lang === 'en'
            ? 'Add at least one color variant with a color name'
            : 'أضف لوناً واحداً على الأقل مع كتابة اسم اللون'
        );
        setSaving(false);
        return;
      }

      const targetBranch = activeBranches.find((b) => b.id === branchId);
      await onCreate({
        sku: sku.trim(),
        name: name.trim(),
        brand: brand.trim(),
        categoryId,
        size: formattedSize,
        notes: notes.trim(),
        attributesText: attributesText.trim(),
        imageDataUrl: imageDataUrl || undefined,
        branchId: targetBranch?.id || branchId || DEFAULT_MAIN_BRANCH_ID,
        branchName: targetBranch ? getBranchDisplayName(targetBranch, lang) : undefined,
        variants: parsedVariants,
      });
      onClose();
    } catch (err) {
      let displayMsg = err instanceof Error ? err.message : 'Error';
      if (displayMsg.startsWith('{')) {
        try {
          const parsed = JSON.parse(displayMsg) as { error?: string; operationType?: string; path?: string };
          if (parsed.error) {
            if (parsed.error.toLowerCase().includes('permission denied on the service')) {
              displayMsg =
                lang === 'en'
                  ? `Firestore API / database is not enabled yet on this Firebase project (${parsed.path || 'firestore'}).`
                  : `خدمة Cloud Firestore غير مفعّلة أو قاعدة البيانات لم تُنشأ بعد في مشروع Firebase الحالي (${parsed.path || 'firestore'}).`;
            } else {
              displayMsg = `${parsed.error} (${parsed.operationType || 'write'} · ${parsed.path || 'firestore'})`;
            }
          }
        } catch {
          // keep original message
        }
      }
      onToast(displayMsg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingModel ? dict.actions.edit : dict.quickActions.addProduct}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Glasses className="w-6 h-6 shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold">
              {editingModel
                ? lang === 'en'
                  ? `Edit Model: ${editingModel.name}`
                  : `تعديل موديل: ${editingModel.name}`
                : dict.quickActions.addProduct}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl bg-white/20 hover:bg-white/30 grid place-items-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          ref={formRef}
          onSubmit={(e) => void handleSubmit(e)}
          onKeyDown={handleFormKeyDown}
          className="p-5 space-y-5"
        >
          {/* Model Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                {dict.fields.sku} *
              </label>
              <input
                ref={skuInputRef}
                required
                dir="ltr"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="FASH-205"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                {dict.fields.brand}
              </label>
              <input
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="MIDO / Ray-Ban"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                {dict.fields.modelName} *
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="FASHION 205"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                {dict.fields.category} *
              </label>
              <select
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
              >
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {lang === 'en' ? c.name : `${c.nameAr} (${c.name})`}
                  </option>
                ))}
              </select>
            </div>

            {!editingModel && activeBranches.length > 0 && (
              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                  {lang === 'en' ? 'Initial Stock Branch' : 'فرع الرصيد الافتتاحي'}
                </label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
                >
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      [{b.code}] {getBranchDisplayName(b, lang)}
                    </option>
                  ))}
                </select>
              </div>
            )}



            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                {dict.fields.image}
              </label>
              <div className="flex items-center gap-2">
                <label className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Upload' : 'رفع صورة'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleModelImageUpload(e)}
                    className="hidden"
                  />
                </label>
                {imageDataUrl && !removeModelImage && (
                  <div className="flex items-center gap-1.5">
                    <img
                      src={imageDataUrl}
                      alt={name}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setImageDataUrl('');
                        setRemoveModelImage(true);
                      }}
                      className="text-xs text-rose-600 underline cursor-pointer"
                    >
                      {lang === 'en' ? 'Remove' : 'حذف'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Eyeglasses dimensions */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/70 dark:bg-[#0d1722]/60 p-4">
            <div className="mb-3">
              <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                {lang === 'en' ? 'Size (mm)' : 'المقاس'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'en'
                  ? 'Enter lens diameter, bridge length, and temple length in millimeters.'
                  : 'أدخل قطر العدسة وطول البردج وطول الدراع بالمليمتر.'}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="inv-lens-diameter"
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                >
                  {lang === 'en' ? 'Lens Diameter' : 'قطر العدسة'}
                </label>
                <input
                  id="inv-lens-diameter"
                  type="text"
                  inputMode="decimal"
                  maxLength={10}
                  value={lensDiameter}
                  onChange={(e) => setLensDiameter(sanitizeDimensionInput(e.target.value))}
                  placeholder="52"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums focus:outline-none focus:border-[#c9a24b]"
                />
              </div>
              <div>
                <label
                  htmlFor="inv-bridge-length"
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                >
                  {lang === 'en' ? 'Bridge Length' : 'طول البردج'}
                </label>
                <input
                  id="inv-bridge-length"
                  type="text"
                  inputMode="decimal"
                  maxLength={10}
                  value={bridgeLength}
                  onChange={(e) => setBridgeLength(sanitizeDimensionInput(e.target.value))}
                  placeholder="18"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums focus:outline-none focus:border-[#c9a24b]"
                />
              </div>
              <div>
                <label
                  htmlFor="inv-temple-length"
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                >
                  {lang === 'en' ? 'Temple Length' : 'طول الدراع'}
                </label>
                <input
                  id="inv-temple-length"
                  type="text"
                  inputMode="decimal"
                  maxLength={10}
                  value={templeLength}
                  onChange={(e) => setTempleLength(sanitizeDimensionInput(e.target.value))}
                  placeholder="140"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums focus:outline-none focus:border-[#c9a24b]"
                />
              </div>
            </div>
          </div>

          {/* Multi-color Variants Section (for New Product) */}
          {!editingModel && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/70 dark:bg-[#0d1722]/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    {lang === 'en' ? 'Color Variants & Stock' : 'ألوان الموديل والكميات والباركود'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'en'
                      ? 'Leave barcode empty to auto-generate a unique Code 128 barcode for each color.'
                      : 'اترك حقل الباركود فارغاً لتوليد باركود Code 128 فريد تلقائياً لكل لون.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addDraftVariant}
                  className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#15232f] border border-[#c9a24b] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{dict.actions.addVariant}</span>
                </button>
              </div>

              <div className="space-y-3">
                {variants.map((row, index) => (
                  <div
                    key={row.key}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] p-3 grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end"
                  >
                    <div className="col-span-2 sm:col-span-1">
                      <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        #{index + 1} {dict.fields.colorName} *
                      </label>
                      <input
                        required
                        value={row.colorName}
                        onChange={(e) =>
                          updateDraftVariant(row.key, { colorName: e.target.value })
                        }
                        placeholder={lang === 'en' ? 'Black' : 'أسود'}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        {dict.fields.qty}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={row.qty}
                        onChange={(e) => updateDraftVariant(row.key, { qty: e.target.value })}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        {dict.fields.price}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={row.price}
                        onChange={(e) => updateDraftVariant(row.key, { price: e.target.value })}
                        placeholder="950"
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        {dict.fields.threshold}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={row.lowStockThreshold}
                        onChange={(e) =>
                          updateDraftVariant(row.key, { lowStockThreshold: e.target.value })
                        }
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                        {dict.fields.barcode}
                      </label>
                      <input
                        dir="ltr"
                        value={row.barcode}
                        onChange={(e) => updateDraftVariant(row.key, { barcode: e.target.value })}
                        placeholder={lang === 'en' ? 'Auto' : 'تلقائي'}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono-num"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-1.5">
                      <label className="flex-1 min-h-[38px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer truncate">
                        <Upload className="w-3 h-3 shrink-0" />
                        <span>{row.imageDataUrl ? '✓' : lang === 'en' ? 'Photo' : 'صورة'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleVariantImageUpload(row.key, e)}
                          className="hidden"
                        />
                      </label>
                      {variants.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDraftVariant(row.key)}
                          aria-label="Remove color"
                          className="min-h-[38px] w-9 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-600 grid place-items-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] px-5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? (lang === 'en' ? 'Saving...' : 'جاري الحفظ...') : dict.actions.save}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold cursor-pointer"
            >
              {dict.actions.cancel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
