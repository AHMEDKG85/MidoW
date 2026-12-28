import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Edit3,
  Glasses,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  Share2,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { compareBarcodeCodes } from '../lib/barcode';
import { resolveModelDisplayImageUrl } from '../lib/imageSync';
import { attachLens } from '../../components/lensEffect';
import { getInvDict } from '../i18n';
import type { ProductShareCardInput } from '../../utils/productShareCard';
import {
  getBranchDisplayName,
  getVariantBranchBreakdown,
  resolveVariantBranchQty,
} from '../lib/branches';
import { downloadBarcodeLabelsPdf, openBarcodeLabelsPrintWindow, variantsToPrintableLabels } from '../lib/labelPdf';
import {
  buildEyewearTagBatch,
  expandEyewearTagsByQty,
  loadEyewearTagConfig,
  loadEyewearTagRegistry,
  markTagsGenerated,
  saveEyewearTagRegistry,
} from '../lib/eyewearTag';
import { downloadEyewearTagsA4Pdf } from '../lib/eyewearTagPdf';
import { searchInventoryVariants } from '../lib/search';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvLanguage,
  InvModel,
  InvSettings,
  InvVariant,
  StockAdjustmentInput,
} from '../types';
import { BarcodePreviewCanvas } from './BarcodePreviewCanvas';

interface ProductsViewProps {
  lang: InvLanguage;
  categories: InvCategory[];
  models: InvModel[];
  variants: InvVariant[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  activeBranchId?: string;
  effectiveBranchId?: string;
  imageMap: Map<string, string>;
  settings: InvSettings;
  searchQuery: string;
  selectedCategoryId: string;
  onSelectCategory: (catId: string) => void;
  onOpenAddModel: () => void;
  onOpenEditModel: (model: InvModel) => void;
  onSoftDeleteModel: (modelId: string) => Promise<void>;
  onSoftDeleteVariant: (variantId: string) => Promise<void>;
  onAddVariantToModel: (params: {
    modelId: string;
    colorName: string;
    qty: number;
    price: number;
    barcode?: string;
    lowStockThreshold: number;
    branchId?: string;
    branchName?: string;
  }) => Promise<unknown>;
  onUpdateVariant: (params: {
    variantId: string;
    colorName: string;
    price: number;
    lowStockThreshold: number;
  }) => Promise<void>;
  onAdjustStock: (input: Omit<StockAdjustmentInput, 'source'>) => Promise<unknown>;
  onTransferStock: (input: {
    fromVariantId: string;
    toVariantId: string;
    quantity: number;
    reason: string;
    fromBranchId?: string;
    toBranchId?: string;
    fromBranchName?: string;
    toBranchName?: string;
  }) => Promise<unknown>;
  onToast: (msg: string) => void;
  shopName?: string;
  onShareProductCard?: (input: ProductShareCardInput) => void;
  onOpenEyewearTag?: (variantId: string) => void;
  recentlyCreatedVariants?: InvVariant[];
  onClearRecentlyCreated?: () => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  lang,
  categories,
  models,
  variants,
  branches = [],
  branchStock = [],
  effectiveBranchId = DEFAULT_MAIN_BRANCH_ID,
  imageMap,
  settings,
  searchQuery,
  selectedCategoryId,
  onSelectCategory,
  onOpenAddModel,
  onOpenEditModel,
  onSoftDeleteModel,
  onSoftDeleteVariant,
  onAddVariantToModel,
  onUpdateVariant,
  onAdjustStock,
  onTransferStock,
  onToast,
  shopName = 'Mido Optics',
  onShareProductCard,
  onOpenEyewearTag,
  recentlyCreatedVariants = [],
  onClearRecentlyCreated,
}) => {
  const dict = getInvDict(lang);
  const activeCategories = categories.filter((c) => c.status === 'active');
  const activeModels = models.filter((m) => m.status === 'active');
  const activeVariants = variants.filter((v) => v.status === 'active');
  const activeBranches = branches
    .filter((b) => b.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const catBarRef = useRef<HTMLDivElement | null>(null);
  const catThumbRef = useRef<HTMLSpanElement | null>(null);
  const catBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const activeCatId = selectedCategoryId || 'all';
  const prevCatIdRef = useRef<string>(activeCatId);
  const activeCatIdRef = useRef<string>(activeCatId);
  activeCatIdRef.current = activeCatId;
  const onSelectCategoryRef = useRef(onSelectCategory);
  onSelectCategoryRef.current = onSelectCategory;
  const catPressTimerRef = useRef<number | null>(null);
  const [catThumbRect, setCatThumbRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measureCatThumb = useCallback(() => {
    const bar = catBarRef.current;
    const btn = catBtnRefs.current[activeCatId];
    if (!bar || !btn) return;
    if (btn.offsetParent === bar) {
      setCatThumbRect({
        left: btn.offsetLeft,
        top: btn.offsetTop,
        width: btn.offsetWidth,
        height: btn.offsetHeight,
      });
      return;
    }
    const barRect = bar.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setCatThumbRect({
      left: btnRect.left - barRect.left + bar.scrollLeft,
      top: btnRect.top - barRect.top + bar.scrollTop,
      width: btnRect.width,
      height: btnRect.height,
    });
  }, [activeCatId]);

  useEffect(() => {
    return catThumbRef.current ? attachLens(catThumbRef.current) : undefined;
  }, []);

  useLayoutEffect(() => {
    measureCatThumb();
  }, [measureCatThumb, lang, activeCategories.length, activeModels.length]);

  useEffect(() => {
    const bar = catBarRef.current;
    if (!bar) return;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureCatThumb())
        : null;
    ro?.observe(bar);
    window.addEventListener('resize', measureCatThumb);
    document.fonts?.ready?.then(() => measureCatThumb()).catch(() => {});
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureCatThumb);
    };
  }, [measureCatThumb]);

  useEffect(() => {
    const btn = catBtnRefs.current[activeCatId];
    const thumb = catThumbRef.current;
    const changed = prevCatIdRef.current !== activeCatId;
    prevCatIdRef.current = activeCatId;
    if (!changed) return;
    if (catPressTimerRef.current !== null) {
      window.clearTimeout(catPressTimerRef.current);
      catPressTimerRef.current = null;
    }
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
    if (!thumb || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    thumb.classList.add('is-lens');
    const anim = thumb.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.16, 1.24)', offset: 0.3 },
        { transform: 'scale(.97, .98)', offset: 0.78 },
        { transform: 'scale(1)' },
      ],
      { duration: 480, easing: 'ease-out' },
    );
    anim.onfinish = () => thumb.classList.remove('is-lens');
    return () => {
      anim.cancel();
      thumb.classList.remove('is-lens');
    };
  }, [activeCatId]);

  useEffect(() => {
    const bar = catBarRef.current;
    const thumb = catThumbRef.current;
    if (!bar || !thumb) return;

    let startX: number | null = null;
    let lastX = 0;
    let grabOffset = 0;
    let dragged = false;
    let canDrag = false;
    let suppressUntil = 0;
    let autoScrollRaf = 0;
    let settleAnim: Animation | null = null;
    let currentTarget: string | null = null;
    let highlightedBtn: HTMLButtonElement | null = null;

    const clearHighlight = () => {
      highlightedBtn?.removeAttribute('data-drag-target');
      highlightedBtn = null;
    };

    const clearPressTimer = () => {
      if (catPressTimerRef.current !== null) {
        window.clearTimeout(catPressTimerRef.current);
        catPressTimerRef.current = null;
      }
    };

    const stopAutoScroll = () => {
      if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = 0;
      }
    };

    const getOrderedButtons = (): Array<{ id: string; el: HTMLButtonElement }> => {
      const out: Array<{ id: string; el: HTMLButtonElement }> = [];
      for (const [id, el] of Object.entries(catBtnRefs.current)) {
        if (el && el.offsetParent === bar) {
          out.push({ id, el });
        }
      }
      out.sort((a, b) => a.el.offsetLeft - b.el.offsetLeft);
      return out;
    };

    const clientXToBarLeft = (clientX: number, refBtn: HTMLButtonElement): number =>
      clientX - refBtn.getBoundingClientRect().left + refBtn.offsetLeft;

    const findClosestButton = (
      centerX: number,
      buttons: Array<{ id: string; el: HTMLButtonElement }>,
    ) => {
      let best = buttons[0];
      let bestDist = Infinity;
      for (const item of buttons) {
        const cx = item.el.offsetLeft + item.el.offsetWidth / 2;
        const d = Math.abs(centerX - cx);
        if (d < bestDist) {
          bestDist = d;
          best = item;
        }
      }
      return best;
    };

    const updateThumbAtClientX = (clientX: number, velocityDx: number) => {
      const buttons = getOrderedButtons();
      if (!buttons.length) return;
      const first = buttons[0].el;
      const last = buttons[buttons.length - 1].el;
      const pointerX = clientXToBarLeft(clientX, first);
      const currentWidth = thumb.offsetWidth || first.offsetWidth;
      const minLeft = first.offsetLeft;
      const maxLeft = Math.max(minLeft, last.offsetLeft + last.offsetWidth - currentWidth);
      const clampedLeft = Math.min(maxLeft, Math.max(minLeft, pointerX - grabOffset));
      const closest = findClosestButton(clampedLeft + currentWidth / 2, buttons);
      currentTarget = closest.id;

      if (highlightedBtn !== closest.el) {
        highlightedBtn?.removeAttribute('data-drag-target');
        closest.el.setAttribute('data-drag-target', 'true');
        highlightedBtn = closest.el;
      }

      const stretch = Math.min(0.12, Math.abs(velocityDx) * 0.007);
      thumb.style.left = `${clampedLeft}px`;
      thumb.style.width = `${closest.el.offsetWidth}px`;
      thumb.style.transform = `scale(${(1.14 + stretch).toFixed(3)}, ${(1.26 - stretch * 0.3).toFixed(3)})`;
    };

    const startAutoScrollIfNeeded = () => {
      if (autoScrollRaf) return;
      const step = () => {
        if (!dragged || startX === null) {
          autoScrollRaf = 0;
          return;
        }
        const rect = bar.getBoundingClientRect();
        const edge = 38;
        let delta = 0;
        if (lastX < rect.left + edge) {
          delta = -Math.max(2, ((rect.left + edge - lastX) / edge) * 9);
        } else if (lastX > rect.right - edge) {
          delta = Math.max(2, ((lastX - (rect.right - edge)) / edge) * 9);
        }
        if (delta !== 0 && bar.scrollWidth > bar.clientWidth + 2) {
          bar.scrollLeft += delta;
          updateThumbAtClientX(lastX, 0);
        }
        autoScrollRaf = requestAnimationFrame(step);
      };
      autoScrollRaf = requestAnimationFrame(step);
    };

    const playSettle = () => {
      settleAnim?.cancel();
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        thumb.classList.remove('is-lens');
        return;
      }
      thumb.classList.add('is-lens');
      const anim = thumb.animate(
        [
          { transform: 'scale(1.14, 1.24)' },
          { transform: 'scale(.97, .98)', offset: 0.65 },
          { transform: 'scale(1)' },
        ],
        { duration: 340, easing: 'cubic-bezier(.34,1.45,.5,1)' },
      );
      settleAnim = anim;
      anim.onfinish = () => {
        if (settleAnim === anim) settleAnim = null;
        thumb.classList.remove('is-lens');
      };
    };

    const onMove = (event: PointerEvent) => {
      if (startX === null || !canDrag) return;
      if (!dragged && Math.abs(event.clientX - startX) < 5) return;
      clearPressTimer();
      dragged = true;
      const dx = event.clientX - lastX;
      lastX = event.clientX;
      thumb.classList.remove('is-pressed');
      thumb.classList.add('is-lens', 'is-dragging');
      updateThumbAtClientX(event.clientX, dx);
      startAutoScrollIfNeeded();
    };

    const onTouchMove = (event: TouchEvent) => {
      if (dragged && event.cancelable) {
        event.preventDefault();
      }
    };

    const onEnd = (event: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      stopAutoScroll();
      clearHighlight();
      startX = null;
      thumb.classList.remove('is-pressed', 'is-dragging');
      thumb.style.transform = '';

      if (!dragged) {
        if (event.type !== 'pointerup') {
          thumb.classList.remove('is-lens');
          return;
        }
        clearPressTimer();
        catPressTimerRef.current = window.setTimeout(() => {
          thumb.classList.remove('is-lens');
          catPressTimerRef.current = null;
        }, 200);
        return;
      }

      dragged = false;
      suppressUntil = Date.now() + 350;
      const buttons = getOrderedButtons();
      const target =
        event.type === 'pointerup' && currentTarget ? currentTarget : activeCatIdRef.current;
      const targetBtn =
        buttons.find((b) => b.id === target)?.el ?? catBtnRefs.current[activeCatIdRef.current];
      if (targetBtn) {
        thumb.style.left = `${targetBtn.offsetLeft}px`;
        thumb.style.width = `${targetBtn.offsetWidth}px`;
      }

      if (event.type === 'pointerup' && target !== activeCatIdRef.current) {
        onSelectCategoryRef.current(target);
      } else {
        playSettle();
      }
      currentTarget = null;
    };

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const btn = (event.target as HTMLElement | null)?.closest('button');
      if (!btn || !bar.contains(btn)) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      settleAnim?.cancel();
      clearPressTimer();
      stopAutoScroll();

      const activeBtn = catBtnRefs.current[activeCatIdRef.current];
      const overflows = bar.scrollWidth > bar.clientWidth + 2;
      const isActiveBtn = btn === activeBtn || btn.getAttribute('aria-selected') === 'true';
      canDrag = isActiveBtn || event.pointerType === 'mouse' || !overflows;

      thumb.classList.add('is-lens', 'is-pressed');

      if (!canDrag) {
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
        return;
      }

      const buttons = getOrderedButtons();
      const refBtn = buttons[0]?.el || (btn as HTMLButtonElement);
      const pointerX = clientXToBarLeft(event.clientX, refBtn);
      const thumbLeft = activeBtn ? activeBtn.offsetLeft : thumb.offsetLeft;
      const thumbWidth = activeBtn ? activeBtn.offsetWidth : thumb.offsetWidth;

      startX = event.clientX;
      lastX = event.clientX;
      grabOffset = isActiveBtn
        ? Math.min(Math.max(0, pointerX - thumbLeft), Math.max(12, thumbWidth))
        : thumbWidth / 2;
      currentTarget = activeCatIdRef.current;

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
    };

    const onClickCapture = (event: MouseEvent) => {
      if (event.isTrusted && Date.now() < suppressUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onDragStart = (event: Event) => event.preventDefault();

    bar.addEventListener('pointerdown', onDown);
    bar.addEventListener('click', onClickCapture, true);
    bar.addEventListener('dragstart', onDragStart);

    return () => {
      clearPressTimer();
      stopAutoScroll();
      clearHighlight();
      settleAnim?.cancel();
      thumb.classList.remove('is-pressed', 'is-dragging', 'is-lens');
      thumb.style.transform = '';
      bar.removeEventListener('pointerdown', onDown);
      bar.removeEventListener('click', onClickCapture, true);
      bar.removeEventListener('dragstart', onDragStart);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  // Stock Op Modal State
  const [opTarget, setOpTarget] = useState<{
    variant: InvVariant;
    mode: 'add' | 'deduct' | 'adjust' | 'damaged' | 'missing' | 'transfer';
  } | null>(null);
  const [opQty, setOpQty] = useState('1');
  const [opReason, setOpReason] = useState('');
  const [opBranchId, setOpBranchId] = useState(effectiveBranchId);
  const [transferFromBranchId, setTransferFromBranchId] = useState(effectiveBranchId);
  const [transferToBranchId, setTransferToBranchId] = useState(effectiveBranchId);
  const [transferToVariantId, setTransferToVariantId] = useState('');
  const [opBusy, setOpBusy] = useState(false);

  // Add Variant to Existing Model Modal
  const [addingVariantModel, setAddingVariantModel] = useState<InvModel | null>(null);
  const [newVarColor, setNewVarColor] = useState('');
  const [newVarQty, setNewVarQty] = useState('1');
  const [newVarPrice, setNewVarPrice] = useState('');
  const [newVarThreshold, setNewVarThreshold] = useState(String(settings.defaultLowStockThreshold));
  const [newVarBarcode, setNewVarBarcode] = useState('');
  const [newVarBranchId, setNewVarBranchId] = useState(effectiveBranchId);

  // Edit Variant Modal
  const [editingVariant, setEditingVariant] = useState<InvVariant | null>(null);
  const [editVarColor, setEditVarColor] = useState('');
  const [editVarPrice, setEditVarPrice] = useState('');
  const [editVarThreshold, setEditVarThreshold] = useState('');

  // Image Lightbox Modal
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);

  const openLightbox = useCallback(
    (payload: { url: string; title: string; subtitle?: string }) => {
      setLightboxZoomed(false);
      setLightboxImage(payload);
    },
    []
  );

  const closeLightbox = useCallback(() => {
    setLightboxImage(null);
    setLightboxZoomed(false);
  }, []);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeLightbox();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage, closeLightbox]);

  const filteredVariants = useMemo<InvVariant[]>(() => {
    if (searchQuery.trim()) {
      return searchInventoryVariants({
        query: searchQuery,
        variants: activeVariants,
        models: activeModels,
        categories: activeCategories,
        categoryIdFilter: selectedCategoryId || 'all',
      }).map((m) => m.variant);
    }

    if (selectedCategoryId && selectedCategoryId !== 'all') {
      return activeVariants.filter((v) => v.categoryId === selectedCategoryId);
    }
    return activeVariants;
  }, [activeCategories, activeModels, activeVariants, searchQuery, selectedCategoryId]);

  const groupedByModel = useMemo(() => {
    const map = new Map<string, InvVariant[]>();
    for (const v of filteredVariants) {
      const list = map.get(v.modelId) || [];
      list.push(v);
      map.set(v.modelId, list);
    }

    // Also include active models with 0 active variants when no search query
    if (!searchQuery.trim()) {
      for (const m of activeModels) {
        if (selectedCategoryId !== 'all' && m.categoryId !== selectedCategoryId) continue;
        if (!map.has(m.id)) {
          map.set(m.id, []);
        }
      }
    }

    const modelLookup = new Map(activeModels.map((m) => [m.id, m]));
    const groups = Array.from(map.entries())
      .map(([modelId, vars]) => ({
        model: modelLookup.get(modelId),
        variants: [...vars].sort((a, b) => compareBarcodeCodes(a.barcode, b.barcode)),
      }))
      .filter((entry): entry is { model: InvModel; variants: InvVariant[] } => Boolean(entry.model));

    groups.sort((a, b) => {
      const aCode = a.variants[0]?.barcode || '';
      const bCode = b.variants[0]?.barcode || '';
      return compareBarcodeCodes(aCode, bCode);
    });

    return groups;
  }, [activeModels, filteredVariants, searchQuery, selectedCategoryId]);

  const categoryMap = useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const openStockOp = (
    variant: InvVariant,
    mode: 'add' | 'deduct' | 'adjust' | 'damaged' | 'missing' | 'transfer'
  ) => {
    const startBranchId = effectiveBranchId || activeBranches[0]?.id || DEFAULT_MAIN_BRANCH_ID;
    const otherBranch = activeBranches.find((b) => b.id !== startBranchId);
    const branchQty =
      activeBranches.length > 0
        ? resolveVariantBranchQty({ variant, branchId: startBranchId, branchStock })
        : variant.qty;

    setOpTarget({ variant, mode });
    setOpBranchId(startBranchId);
    setTransferFromBranchId(startBranchId);
    setTransferToBranchId(otherBranch ? otherBranch.id : startBranchId);
    setOpQty(mode === 'adjust' ? String(branchQty) : '1');
    setOpReason('');

    if (otherBranch) {
      setTransferToVariantId(variant.id);
    } else {
      const firstOther = activeVariants.find((v) => v.id !== variant.id);
      setTransferToVariantId(firstOther?.id || '');
    }
  };

  const handleSubmitStockOp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opTarget) return;
    setOpBusy(true);
    try {
      const qtyNum = Math.max(0, Math.trunc(Number(opQty) || 0));
      if (opTarget.mode === 'transfer') {
        const fromB = activeBranches.find((b) => b.id === transferFromBranchId);
        const toB = activeBranches.find((b) => b.id === transferToBranchId);
        await onTransferStock({
          fromVariantId: opTarget.variant.id,
          toVariantId: transferToVariantId,
          quantity: qtyNum,
          reason: opReason,
          fromBranchId: fromB?.id || transferFromBranchId || DEFAULT_MAIN_BRANCH_ID,
          toBranchId: toB?.id || transferToBranchId || DEFAULT_MAIN_BRANCH_ID,
          fromBranchName: fromB ? getBranchDisplayName(fromB, lang) : undefined,
          toBranchName: toB ? getBranchDisplayName(toB, lang) : undefined,
        });
        onToast(lang === 'en' ? 'Stock transferred' : 'تم تحويل الكمية بنجاح');
      } else {
        const targetB = activeBranches.find((b) => b.id === opBranchId);
        await onAdjustStock({
          variantId: opTarget.variant.id,
          operation: opTarget.mode,
          quantity: qtyNum,
          reason: opReason,
          branchId: targetB?.id || opBranchId || DEFAULT_MAIN_BRANCH_ID,
          branchName: targetB ? getBranchDisplayName(targetB, lang) : undefined,
        });
        onToast(lang === 'en' ? 'Stock updated' : 'تم تحديث المخزون وتسجيل الحركة');
      }
      setOpTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setOpBusy(false);
    }
  };

  const handleAddVariantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingVariantModel || !newVarColor.trim()) return;
    setOpBusy(true);
    try {
      const targetB = activeBranches.find((b) => b.id === newVarBranchId);
      await onAddVariantToModel({
        modelId: addingVariantModel.id,
        colorName: newVarColor.trim(),
        qty: Math.max(0, Math.trunc(Number(newVarQty) || 0)),
        price: Math.max(0, Number(newVarPrice) || 0),
        barcode: newVarBarcode.trim() || undefined,
        lowStockThreshold: Math.max(
          0,
          Math.trunc(Number(newVarThreshold) || settings.defaultLowStockThreshold)
        ),
        branchId: targetB?.id || newVarBranchId || DEFAULT_MAIN_BRANCH_ID,
        branchName: targetB ? getBranchDisplayName(targetB, lang) : undefined,
      });
      setAddingVariantModel(null);
      setNewVarColor('');
      setNewVarBarcode('');
      onToast(lang === 'en' ? 'Color variant added with barcode' : 'تمت إضافة اللون وتوليد الباركود');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setOpBusy(false);
    }
  };

  const handleEditVariantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVariant || !editVarColor.trim()) return;
    setOpBusy(true);
    try {
      await onUpdateVariant({
        variantId: editingVariant.id,
        colorName: editVarColor.trim(),
        price: Math.max(0, Number(editVarPrice) || 0),
        lowStockThreshold: Math.max(0, Math.trunc(Number(editVarThreshold) || 0)),
      });
      setEditingVariant(null);
      onToast(lang === 'en' ? 'Variant updated' : 'تم تعديل اللون بنجاح');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error');
    } finally {
      setOpBusy(false);
    }
  };

  const handlePrintVariantsPdf = (vars: InvVariant[], openWindow: boolean) => {
    const items = variantsToPrintableLabels(vars);
    if (openWindow) {
      openBarcodeLabelsPrintWindow({
        items,
        preset: settings.labelPreset,
        labelWidthMm: settings.labelWidthMm,
        labelHeightMm: settings.labelHeightMm,
      });
    } else {
      downloadBarcodeLabelsPdf({
        items,
        preset: settings.labelPreset,
        labelWidthMm: settings.labelWidthMm,
        labelHeightMm: settings.labelHeightMm,
      });
    }
  };

  /**
   * Builds and downloads a dedicated A4 Eyewear Tags PDF containing ONLY the given model's
   * color variants expanded by each color's quantity (e.g. Black qty 3 + Gray qty 4 = 7 tags).
   */
  const handleDownloadModelTagsPdf = (model: InvModel | undefined, vars: InvVariant[]) => {
    if (vars.length === 0) return;
    try {
      const modelsList = model ? [model] : activeModels;
      const baseTags = buildEyewearTagBatch(vars, modelsList, categories);
      const expanded = expandEyewearTagsByQty(baseTags);
      const prefix = model?.sku || baseTags[0]?.sku || baseTags[0]?.brand || 'model';
      const brandLabel = model?.brand || baseTags[0]?.brand || 'MIDO';
      const config = loadEyewearTagConfig();
      const res = downloadEyewearTagsA4Pdf(expanded, {
        config,
        filenamePrefix: prefix,
        headerTitle: `${brandLabel} (${prefix}) — ${expanded.length} pcs`,
      });
      const updatedRegistry = markTagsGenerated(loadEyewearTagRegistry(), baseTags);
      saveEyewearTagRegistry(updatedRegistry);
      const colorSummary = vars.map((v) => `${v.colorName}: ${v.qty}`).join(' · ');
      onToast(
        lang === 'en'
          ? `Dedicated PDF ready: ${res.tagCount} tag(s) (${colorSummary})`
          : `تم تحميل PDF مخصص للنظارة: ${res.tagCount} تاج (${colorSummary})`
      );
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : lang === 'en'
          ? 'Failed to generate dedicated tags PDF'
          : 'تعذر إنشاء ملف PDF المخصص للتاجات'
      );
    }
  };

  return (
    <div className="space-y-4">
      {/* Post-Add Auto Barcode & Dedicated Multi-Color Eyewear Tags PDF Prompt */}
      {recentlyCreatedVariants.length > 0 && (() => {
        const createdModel = activeModels.find((m) => m.id === recentlyCreatedVariants[0].modelId);
        const createdTotalQty = expandEyewearTagsByQty(
          buildEyewearTagBatch(recentlyCreatedVariants, createdModel ? [createdModel] : activeModels, categories)
        ).length;
        return (
          <div
            role="region"
            aria-label="Printable barcode PDF ready"
            className="rounded-2xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1a2936] p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <p className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                {lang === 'en'
                  ? `Added ${recentlyCreatedVariants.length} color(s) (${createdTotalQty} total tags) — dedicated PDF ready`
                  : `تمت إضافة ${recentlyCreatedVariants.length} لون (إجمالي ${createdTotalQty} تاج) — ملف PDF مخصص لهذه النظارة جاهز`}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 font-mono-num">
                {recentlyCreatedVariants
                  .map((v) => `${v.colorName} (×${v.qty}): ${v.barcode}`)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadModelTagsPdf(createdModel, recentlyCreatedVariants)}
                className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Tag className="w-4 h-4" />
                <span>
                  {lang === 'en'
                    ? `Download Model Tags PDF (${createdTotalQty})`
                    : `تحميل PDF مخصص للنظارة (${createdTotalQty} تاج)`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintVariantsPdf(recentlyCreatedVariants, false)}
                className="min-h-[38px] px-3.5 rounded-xl border border-[#c9a24b] bg-white dark:bg-[#15232f] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{lang === 'en' ? 'Barcode Labels PDF' : 'ملصقات باركود'}</span>
              </button>
              {onOpenEyewearTag && recentlyCreatedVariants[0] && (
                <button
                  type="button"
                  onClick={() => onOpenEyewearTag(recentlyCreatedVariants[0].id)}
                  className="min-h-[38px] px-3.5 rounded-xl border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Tag className="w-4 h-4" />
                  <span>{lang === 'en' ? 'Preview Tag' : 'معاينة التاج'}</span>
                </button>
              )}
              {onClearRecentlyCreated && (
                <button
                  type="button"
                  onClick={onClearRecentlyCreated}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Category Filter Bar + Add Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          ref={catBarRef}
          role="tablist"
          aria-label={lang === 'en' ? 'Product categories' : 'تصنيفات المنتجات'}
          className="lg-inv-nav lg-report-nav flex items-center gap-0.5 overflow-x-auto flex-nowrap max-w-full"
        >
          <span
            ref={catThumbRef}
            aria-hidden="true"
            data-liquid-thumb="true"
            className="lg-inv-thumb lg-report-thumb"
            style={
              catThumbRect
                ? {
                    left: catThumbRect.left,
                    top: catThumbRect.top,
                    width: catThumbRect.width,
                    height: catThumbRect.height,
                  }
                : { opacity: 0 }
            }
          />
          <button
            ref={(el) => {
              catBtnRefs.current.all = el;
            }}
            type="button"
            role="tab"
            aria-selected={activeCatId === 'all'}
            onClick={() => onSelectCategory('all')}
            className={`lg-inv-btn relative h-[36px] px-3.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${
              activeCatId === 'all'
                ? 'text-[#7a5812] dark:text-[#f5dfa0] font-extrabold'
                : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lang === 'en' ? 'All Categories' : 'كل التصنيفات'} ({activeModels.length})
          </button>
          {activeCategories.map((cat) => {
            const count = activeModels.filter((m) => m.categoryId === cat.id).length;
            const active = activeCatId === cat.id;
            return (
              <button
                key={cat.id}
                ref={(el) => {
                  catBtnRefs.current[cat.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`lg-inv-btn relative h-[36px] px-3.5 rounded-full text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'text-[#7a5812] dark:text-[#f5dfa0] font-extrabold'
                    : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {lang === 'en' ? cat.name : cat.nameAr} ({count})
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenAddModel}
          className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{dict.quickActions.addProduct}</span>
        </button>
      </div>

      {/* Empty State */}
      {groupedByModel.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-10 text-center space-y-3">
          <Glasses className="w-12 h-12 text-[#c9a24b] mx-auto opacity-80" />
          <h2 className="text-base font-extrabold">{dict.empty.noProductsTitle}</h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {dict.empty.noProductsDesc}
          </p>
          <button
            type="button"
            onClick={onOpenAddModel}
            className="min-h-[42px] px-5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{dict.quickActions.addProduct}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByModel.map(({ model, variants: modelVariants }) => {
            const cat = categoryMap.get(model.categoryId);
            const imgUrl = resolveModelDisplayImageUrl({
              model,
              variants: modelVariants,
              imageMap,
            });
            const totalModelQty = modelVariants.reduce((s, v) => s + v.qty, 0);

            return (
              <article
                key={model.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] overflow-hidden"
              >
                {/* Model Header */}
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {imgUrl ? (
                      <button
                        type="button"
                        onClick={() =>
                          openLightbox({
                            url: imgUrl,
                            title: model.name,
                            subtitle: [model.brand, model.sku, model.size]
                              .filter(Boolean)
                              .join(' · '),
                          })
                        }
                        aria-label={
                          lang === 'en'
                            ? `Enlarge image ${model.name}`
                            : `تكبير صورة ${model.name}`
                        }
                        title={
                          lang === 'en' ? 'Tap to enlarge' : 'اضغط لتكبير الصورة'
                        }
                        className="group relative w-14 h-14 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 cursor-zoom-in transition hover:ring-2 hover:ring-[#c9a24b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a24b]"
                      >
                        <img
                          src={imgUrl}
                          alt={model.name}
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0.5 end-0.5 w-5 h-5 rounded-md bg-slate-950/65 text-white grid place-items-center pointer-events-none"
                        >
                          <ZoomIn className="w-3 h-3" />
                        </span>
                      </button>
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-[#f3f9fd] dark:bg-[#1b3042] text-[#c9a24b] grid place-items-center shrink-0">
                        <Glasses className="w-6 h-6" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                          {model.name}
                        </h3>
                        <span
                          dir="ltr"
                          className="text-xs font-mono-num font-bold text-[#8f6c1e] dark:text-[#e8cf8b]"
                        >
                          {model.sku}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                        <span>{cat ? (lang === 'en' ? cat.name : cat.nameAr) : model.categoryId}</span>
                        {model.brand && (
                          <>
                            <span>·</span>
                            <span>{model.brand}</span>
                          </>
                        )}
                        {model.size && (
                          <>
                            <span>·</span>
                            <span dir="ltr" className="font-mono-num">
                              {model.size}
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
                          {lang === 'en' ? `Total: ${totalModelQty}` : `الإجمالي: ${totalModelQty} قطعة`}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingVariantModel(model);
                        setNewVarColor('');
                        setNewVarQty('1');
                        setNewVarPrice(
                          modelVariants[0] ? String(modelVariants[0].price) : ''
                        );
                        setNewVarThreshold(String(settings.defaultLowStockThreshold));
                        setNewVarBarcode('');
                        setNewVarBranchId(effectiveBranchId || activeBranches[0]?.id || DEFAULT_MAIN_BRANCH_ID);
                      }}
                      className="min-h-[36px] px-3 rounded-xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{dict.actions.addVariant}</span>
                    </button>
                    {modelVariants.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownloadModelTagsPdf(model, modelVariants)}
                          title={
                            lang === 'en'
                              ? 'Download dedicated A4 Eyewear Tags PDF for this model (expanded by each color qty)'
                              : 'تحميل PDF مخصص لتاجات هذه النظارة فقط (مكرر حسب كمية كل لون)'
                          }
                          className="min-h-[36px] px-3 rounded-xl border border-[#c9a24b] bg-[#fbf6ea] dark:bg-[#1f2c39] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          <span>
                            {lang === 'en'
                              ? `Tags PDF (${totalModelQty > 0 ? totalModelQty : modelVariants.length})`
                              : `PDF التاجات (${totalModelQty > 0 ? totalModelQty : modelVariants.length})`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePrintVariantsPdf(modelVariants, false)}
                          className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{dict.actions.printPdf}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenEditModel(model)}
                      aria-label={`${dict.actions.edit} ${model.name}`}
                      className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void onSoftDeleteModel(model.id).then(() =>
                          onToast(lang === 'en' ? 'Moved to recycle bin' : 'تم النقل إلى سلة المحذوفات')
                        );
                      }}
                      aria-label={`${dict.actions.delete} ${model.name}`}
                      className="min-h-[36px] px-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Variants Table */}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#f3f9fd] dark:bg-[#1b3042]/75 text-[#8f6c1e] dark:text-[#e8cf8b] font-bold">
                        <th className="px-3 py-2.5 text-start">{dict.fields.colorName}</th>
                        <th className="px-3 py-2.5 text-start">{dict.fields.barcode}</th>
                        <th className="px-3 py-2.5 text-center">{dict.fields.qty}</th>
                        <th className="px-3 py-2.5 text-center">{dict.fields.threshold}</th>
                        <th className="px-3 py-2.5 text-center">{dict.fields.price}</th>
                        <th className="px-3 py-2.5 text-end">
                          {lang === 'en' ? 'Stock Actions' : 'إدارة الكمية'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {modelVariants.map((v) => {
                        const vImg = v.imageId ? imageMap.get(v.imageId) : undefined;
                        const isOut = v.qty <= 0;
                        const isLow = !isOut && v.qty <= v.lowStockThreshold;
                        return (
                          <tr
                            key={v.id}
                            className="hover:bg-[#f3f9fd]/50 dark:hover:bg-[#1b3042]/40"
                          >
                            <td className="px-3 py-2.5 font-bold">
                              <div className="flex items-center gap-2">
                                {vImg && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openLightbox({
                                        url: vImg,
                                        title: `${model.name} · ${v.colorName}`,
                                        subtitle: [v.barcode, model.sku]
                                          .filter(Boolean)
                                          .join(' · '),
                                      })
                                    }
                                    aria-label={
                                      lang === 'en'
                                        ? `Enlarge image ${model.name} ${v.colorName}`
                                        : `تكبير صورة ${model.name} ${v.colorName}`
                                    }
                                    title={
                                      lang === 'en'
                                        ? 'Tap to enlarge'
                                        : 'اضغط لتكبير الصورة'
                                    }
                                    className="group relative w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0 cursor-zoom-in transition hover:ring-2 hover:ring-[#c9a24b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a24b]"
                                  >
                                    <img
                                      src={vImg}
                                      alt={v.colorName}
                                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                                    />
                                  </button>
                                )}
                                <span>{v.colorName}</span>
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2">
                                <span dir="ltr" className="font-mono-num font-bold">
                                  {v.barcode}
                                </span>
                                <div className="hidden xl:block">
                                  <BarcodePreviewCanvas
                                    value={v.barcode}
                                    height={42}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-center tabular-nums">
                              <span
                                className={`inline-block min-w-[34px] px-2 py-0.5 rounded-lg font-extrabold ${
                                  isOut
                                    ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400'
                                    : isLow
                                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {v.qty}
                              </span>
                              {activeBranches.length > 1 && (
                                <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 font-mono-num whitespace-nowrap">
                                  {getVariantBranchBreakdown({
                                    variant: v,
                                    branches: activeBranches,
                                    branchStock,
                                  })
                                    .map((b) => `${b.branch.code}:${b.qty}`)
                                    .join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center tabular-nums text-slate-500 dark:text-slate-400">
                              {v.lowStockThreshold}
                            </td>
                            <td className="px-3 py-2.5 text-center tabular-nums font-bold">
                              {v.price}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center justify-end gap-1 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => openStockOp(v, 'add')}
                                  title={dict.actions.addQty}
                                  className="min-h-[30px] px-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>{lang === 'en' ? 'Add' : 'إضافة'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openStockOp(v, 'deduct')}
                                  title={dict.actions.deductQty}
                                  className="min-h-[30px] px-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Minus className="w-3 h-3" />
                                  <span>{lang === 'en' ? 'Deduct' : 'خصم'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openStockOp(v, 'adjust')}
                                  title={dict.actions.adjustQty}
                                  className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                                >
                                  <SlidersHorizontal className="w-3 h-3" />
                                  <span>{lang === 'en' ? 'Adjust' : 'تسوية'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openStockOp(v, 'transfer')}
                                  title={dict.actions.transferQty}
                                  className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  <span>{lang === 'en' ? 'Transfer' : 'تحويل'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrintVariantsPdf([v], false)}
                                  title={dict.actions.reprintLabels}
                                  className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer hover:border-[#c9a24b]"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                {onOpenEyewearTag && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenEyewearTag(v.id)}
                                    title={lang === 'en' ? 'Create / Preview Eyewear Tag' : 'إنشاء ومعاينة تاج النظارة'}
                                    className="min-h-[30px] px-2 rounded-lg border border-[#c9a24b]/60 bg-[#fbf6ea] dark:bg-[#1f2c39] text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer hover:border-[#c9a24b]"
                                  >
                                    <Tag className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {onShareProductCard && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const vImg = v.imageId ? imageMap.get(v.imageId) : undefined;
                                      const mImg = model.imageId ? imageMap.get(model.imageId) : undefined;
                                      onShareProductCard({
                                        shopName: shopName || 'Mido Optics',
                                        title: `${model.name} (${v.colorName})`,
                                        brand: model.brand,
                                        colorOrCategory: v.colorName,
                                        price: v.price,
                                        skuOrBarcode: v.barcode || model.sku,
                                        imageUrl: vImg || mImg,
                                        notes: model.notes,
                                        lang,
                                      });
                                    }}
                                    title={lang === 'en' ? 'Share Product Card' : 'كارت منتج للمشاركة'}
                                    className="min-h-[30px] px-2 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 cursor-pointer hover:border-emerald-500"
                                  >
                                    <Share2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingVariant(v);
                                    setEditVarColor(v.colorName);
                                    setEditVarPrice(String(v.price));
                                    setEditVarThreshold(String(v.lowStockThreshold));
                                  }}
                                  title={dict.actions.edit}
                                  className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer hover:border-[#c9a24b]"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onSoftDeleteVariant(v.id).then(() =>
                                      onToast(lang === 'en' ? 'Color moved to trash' : 'تم نقل اللون للسلة')
                                    )
                                  }
                                  title={dict.actions.delete}
                                  className="min-h-[30px] px-2 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Stock Operation Modal */}
      {opTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setOpTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-extrabold">
                {opTarget.variant.modelName} · {opTarget.variant.colorName} ({opTarget.variant.qty})
              </h3>
              <button
                type="button"
                onClick={() => setOpTarget(null)}
                className="w-8 h-8 rounded-lg bg-white/20 grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitStockOp(e)} className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['add', dict.actions.addQty],
                    ['deduct', dict.actions.deductQty],
                    ['adjust', dict.actions.adjustQty],
                    ['damaged', dict.actions.recordDamaged],
                    ['missing', dict.actions.recordMissing],
                    ['transfer', dict.actions.transferQty],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setOpTarget({ ...opTarget, mode });
                      const currentBranchQty =
                        activeBranches.length > 0
                          ? resolveVariantBranchQty({
                              variant: opTarget.variant,
                              branchId: opBranchId,
                              branchStock,
                            })
                          : opTarget.variant.qty;
                      setOpQty(mode === 'adjust' ? String(currentBranchQty) : '1');
                    }}
                    className={`min-h-[36px] px-2 rounded-xl border text-[11px] font-bold cursor-pointer ${
                      opTarget.mode === mode
                        ? 'bg-[#c9a24b] border-[#a8832f] text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {opTarget.mode !== 'transfer' && activeBranches.length > 0 && (
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    {lang === 'en' ? 'Target Branch' : 'الفرع'}
                  </label>
                  <select
                    value={opBranchId}
                    onChange={(e) => {
                      const nextBranch = e.target.value;
                      setOpBranchId(nextBranch);
                      if (opTarget.mode === 'adjust') {
                        const q = resolveVariantBranchQty({
                          variant: opTarget.variant,
                          branchId: nextBranch,
                          branchStock,
                        });
                        setOpQty(String(q));
                      }
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                  >
                    {activeBranches.map((b) => {
                      const bQty = resolveVariantBranchQty({
                        variant: opTarget.variant,
                        branchId: b.id,
                        branchStock,
                      });
                      return (
                        <option key={b.id} value={b.id}>
                          [{b.code}] {getBranchDisplayName(b, lang)} ({bQty})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {opTarget.mode === 'transfer' && (
                <div className="space-y-3">
                  {activeBranches.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs font-semibold block mb-1">
                          {lang === 'en' ? 'From Branch' : 'من فرع'}
                        </label>
                        <select
                          value={transferFromBranchId}
                          onChange={(e) => {
                            const nextFrom = e.target.value;
                            setTransferFromBranchId(nextFrom);
                            if (
                              nextFrom === transferToBranchId &&
                              transferToVariantId === opTarget.variant.id
                            ) {
                              const fallback = activeVariants.find(
                                (v) => v.id !== opTarget.variant.id
                              );
                              setTransferToVariantId(fallback?.id || '');
                            }
                          }}
                          className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                        >
                          {activeBranches.map((b) => {
                            const bQty = resolveVariantBranchQty({
                              variant: opTarget.variant,
                              branchId: b.id,
                              branchStock,
                            });
                            return (
                              <option key={b.id} value={b.id}>
                                [{b.code}] {getBranchDisplayName(b, lang)} ({bQty})
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold block mb-1">
                          {lang === 'en' ? 'To Branch' : 'إلى فرع'}
                        </label>
                        <select
                          value={transferToBranchId}
                          onChange={(e) => {
                            const nextTo = e.target.value;
                            setTransferToBranchId(nextTo);
                            if (
                              transferFromBranchId === nextTo &&
                              transferToVariantId === opTarget.variant.id
                            ) {
                              const fallback = activeVariants.find(
                                (v) => v.id !== opTarget.variant.id
                              );
                              setTransferToVariantId(fallback?.id || '');
                            }
                          }}
                          className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                        >
                          {activeBranches.map((b) => (
                            <option key={b.id} value={b.id}>
                              [{b.code}] {getBranchDisplayName(b, lang)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="text-xs font-semibold block mb-1">
                      {lang === 'en' ? 'Destination Variant' : 'الصنف المستلم للتحويل'}
                    </label>
                    <select
                      required
                      value={transferToVariantId}
                      onChange={(e) => setTransferToVariantId(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                    >
                      {activeVariants
                        .filter(
                          (v) =>
                            transferFromBranchId !== transferToBranchId ||
                            v.id !== opTarget.variant.id
                        )
                        .map((v) => {
                          const destQty =
                            activeBranches.length > 0
                              ? resolveVariantBranchQty({
                                  variant: v,
                                  branchId: transferToBranchId,
                                  branchStock,
                                })
                              : v.qty;
                          return (
                            <option key={v.id} value={v.id}>
                              {v.modelName} · {v.colorName} ({destQty}) [{v.barcode}]
                            </option>
                          );
                        })}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold block mb-1">
                  {opTarget.mode === 'adjust'
                    ? lang === 'en'
                      ? 'New Exact Quantity'
                      : 'الكمية الجديدة المعتمدة'
                    : lang === 'en'
                    ? 'Quantity'
                    : 'الكمية'}
                </label>
                <input
                  type="number"
                  min={opTarget.mode === 'adjust' ? 0 : 1}
                  step="1"
                  required
                  value={opQty}
                  onChange={(e) => setOpQty(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">{dict.fields.reason}</label>
                <input
                  value={opReason}
                  onChange={(e) => setOpReason(e.target.value)}
                  placeholder={lang === 'en' ? 'Reason / note...' : 'سبب العملية...'}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={opBusy}
                  className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {opBusy ? '...' : dict.actions.save}
                </button>
                <button
                  type="button"
                  onClick={() => setOpTarget(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
                >
                  {dict.actions.cancel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Variant Modal */}
      {addingVariantModel && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setAddingVariantModel(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <PackagePlus className="w-4 h-4" />
                <span>
                  {dict.actions.addVariant} — {addingVariantModel.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAddingVariantModel(null)}
                className="w-8 h-8 rounded-lg bg-white/20 grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleAddVariantSubmit(e)} className="p-5 space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">{dict.fields.colorName} *</label>
                <input
                  required
                  value={newVarColor}
                  onChange={(e) => setNewVarColor(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">{dict.fields.qty}</label>
                  <input
                    type="number"
                    min="0"
                    value={newVarQty}
                    onChange={(e) => setNewVarQty(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">{dict.fields.price}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={newVarPrice}
                    onChange={(e) => setNewVarPrice(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">{dict.fields.threshold}</label>
                  <input
                    type="number"
                    min="0"
                    value={newVarThreshold}
                    onChange={(e) => setNewVarThreshold(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">
                  {dict.fields.barcode} ({lang === 'en' ? 'optional' : 'اختياري'})
                </label>
                <input
                  dir="ltr"
                  value={newVarBarcode}
                  onChange={(e) => setNewVarBarcode(e.target.value)}
                  placeholder={lang === 'en' ? 'Leave empty for auto Code 128' : 'اتركه فارغاً للتوليد التلقائي'}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-mono-num"
                />
              </div>
              {activeBranches.length > 0 && (
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    {lang === 'en' ? 'Initial Stock Branch' : 'فرع الكمية الافتتاحية'}
                  </label>
                  <select
                    value={newVarBranchId}
                    onChange={(e) => setNewVarBranchId(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs"
                  >
                    {activeBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        [{b.code}] {getBranchDisplayName(b, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={opBusy}
                  className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold cursor-pointer"
                >
                  {dict.actions.save}
                </button>
                <button
                  type="button"
                  onClick={() => setAddingVariantModel(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
                >
                  {dict.actions.cancel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Variant Modal */}
      {editingVariant && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setEditingVariant(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-extrabold">
                {dict.actions.edit} — {editingVariant.modelName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingVariant(null)}
                className="w-8 h-8 rounded-lg bg-white/20 grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleEditVariantSubmit(e)} className="p-5 space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">{dict.fields.colorName}</label>
                <input
                  required
                  value={editVarColor}
                  onChange={(e) => setEditVarColor(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">{dict.fields.price}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editVarPrice}
                  onChange={(e) => setEditVarPrice(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">{dict.fields.threshold}</label>
                <input
                  type="number"
                  min="0"
                  value={editVarThreshold}
                  onChange={(e) => setEditVarThreshold(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={opBusy}
                  className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-sm font-bold cursor-pointer"
                >
                  {dict.actions.save}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingVariant(null)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
                >
                  {dict.actions.cancel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.title}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 sm:p-6"
          onClick={closeLightbox}
        >
          <div
            className="w-full max-w-3xl rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200/80 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {lightboxImage.title}
                </h3>
                {lightboxImage.subtitle && (
                  <p
                    dir="ltr"
                    className="text-xs text-slate-500 dark:text-slate-400 font-mono-num truncate mt-0.5 text-start"
                  >
                    {lightboxImage.subtitle}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setLightboxZoomed((prev) => !prev)}
                  aria-label={
                    lightboxZoomed
                      ? lang === 'en'
                        ? 'Zoom out'
                        : 'تصغير الصورة'
                      : lang === 'en'
                      ? 'Zoom in'
                      : 'تكبير إضافي'
                  }
                  title={
                    lightboxZoomed
                      ? lang === 'en'
                        ? 'Fit to screen'
                        : 'إرجاع للحجم الطبيعي'
                      : lang === 'en'
                      ? 'Zoom 2x'
                      : 'تكبير 2×'
                  }
                  className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] inline-flex items-center justify-center gap-1 text-xs font-bold cursor-pointer"
                >
                  {lightboxZoomed ? (
                    <ZoomOut className="w-4 h-4" />
                  ) : (
                    <ZoomIn className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {lightboxZoomed
                      ? lang === 'en'
                        ? 'Fit'
                        : 'ملاءمة'
                      : lang === 'en'
                      ? 'Zoom'
                      : 'تكبير'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={closeLightbox}
                  aria-label={lang === 'en' ? 'Close image preview' : 'إغلاق معاينة الصورة'}
                  className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 grid place-items-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className={`p-3 sm:p-4 overflow-auto flex-1 bg-slate-50 dark:bg-[#0d1722] ${
                lightboxZoomed ? 'block' : 'flex items-center justify-center'
              }`}
            >
              <button
                type="button"
                onClick={() => setLightboxZoomed((prev) => !prev)}
                aria-label={
                  lightboxZoomed
                    ? lang === 'en'
                      ? 'Zoom out image'
                      : 'تصغير الصورة'
                    : lang === 'en'
                    ? 'Zoom in image'
                    : 'تكبير الصورة'
                }
                className={`block bg-white rounded-2xl overflow-hidden shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a24b] ${
                  lightboxZoomed
                    ? 'w-[200%] max-w-none cursor-zoom-out'
                    : 'max-w-full cursor-zoom-in'
                }`}
              >
                <img
                  src={lightboxImage.url}
                  alt={lightboxImage.title}
                  className={
                    lightboxZoomed
                      ? 'w-full h-auto block object-contain'
                      : 'max-h-[75vh] w-auto max-w-full object-contain mx-auto block'
                  }
                />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
