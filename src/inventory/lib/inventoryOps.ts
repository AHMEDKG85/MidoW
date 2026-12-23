import {
  deleteField,
  deleteDoc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreWriteError, OperationType } from '../../lib/firebase';
import {
  DEFAULT_INV_BRANCH,
  DEFAULT_MAIN_BRANCH_ID,
  CreateModelWithVariantsInput,
  DEFAULT_INVENTORY_CATEGORIES,
  InvBackupRecord,
  InvBranch,
  InvBranchStock,
  InvCategory,
  InvCountItem,
  InvCountSession,
  InvImage,
  InvModel,
  InvMovement,
  InvMovementType,
  InvPurchase,
  InvPurchaseLine,
  InvSaleLine,
  InvSaleLink,
  InvSettings,
  InvSource,
  InvVariant,
  StockAdjustmentInput,
  TransferStockInput,
  UpdateModelInput,
} from '../types';
import {
  allocateUniqueBarcodes,
  formatBarcodeFromCounter,
  sanitizeBarcodeValue,
} from './barcode';
import {
  generateInvId,
  INV_COLLECTIONS,
  invCountItemDoc,
  invDoc,
  makeBarcodeCounterId,
  makeBarcodeDocId,
  makeBranchStockId,
  makeSkuDocId,
} from './inventoryDb';
import { buildModelSearchText, normalizeSku, toFirestoreSafeId } from './search';
import {
  buildSaleOutMovementId,
  buildSaleRestoreMovementId,
  computeSaleReconciliation,
  SaleReconciliationResult,
} from './saleIntegration';
import { buildSanitizedBranchPayload, isDefaultMainBranch } from './branches';
import { normalizeInvSettings } from './settings';

export async function ensureDefaultBranchInFirestore(
  ownerId: string,
  existingBranches: InvBranch[]
): Promise<InvBranch | null> {
  if (existingBranches.some((b) => b.isDefault || b.id === DEFAULT_MAIN_BRANCH_ID)) return null;
  const scopedBranchId =
    ownerId && ownerId !== 'local'
      ? `branch_${ownerId.slice(0, 24)}`.slice(0, 56)
      : DEFAULT_MAIN_BRANCH_ID;
  const branchRef = invDoc('branches', scopedBranchId);
  try {
    const existingSnap = await getDoc(branchRef);
    if (existingSnap.exists()) {
      return existingSnap.data() as InvBranch;
    }
    const created: InvBranch = {
      ...DEFAULT_INV_BRANCH,
      id: scopedBranchId,
      ownerId,
      status: 'active',
    };
    await setDoc(branchRef, {
      ...created,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return created;
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, `${INV_COLLECTIONS.branches}/${scopedBranchId}`);
  }
}

export async function saveBranchInFirestore(branch: InvBranch): Promise<void> {
  const sanitized = buildSanitizedBranchPayload(branch);
  try {
    const ref = invDoc('branches', sanitized.id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as Partial<InvBranch>;
      const existingStatus = existing.status === 'trashed' ? 'trashed' : 'active';
      const existingIsDefault = isDefaultMainBranch({
        id: sanitized.id,
        isDefault: Boolean(existing.isDefault),
      });
      if (sanitized.status !== existingStatus) {
        if (existingIsDefault) {
          throw new Error('لا يمكن حذف الفرع الرئيسي الافتراضي');
        }
        await updateDoc(ref, {
          status: sanitized.status,
          deletedAtMs:
            sanitized.status === 'trashed'
              ? (sanitized.deletedAtMs ?? Date.now())
              : deleteField(),
          ...(existing.isDefault === undefined ? { isDefault: false } : {}),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          code: sanitized.code,
          name: sanitized.name,
          nameAr: sanitized.nameAr,
          address: sanitized.address || '',
          phone: sanitized.phone || '',
          sortOrder: sanitized.sortOrder,
          ...(existing.isDefault === undefined ? { isDefault: false } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'لا يمكن حذف الفرع الرئيسي الافتراضي') {
      throw error;
    }
    handleFirestoreWriteError(error, OperationType.WRITE, `${INV_COLLECTIONS.branches}/${sanitized.id}`);
  }
}

export async function permanentlyDeleteBranchInFirestore(
  branchId: string,
  branchStockIds: string[] = []
): Promise<void> {
  try {
    const uniqueStockIds = Array.from(new Set(branchStockIds.filter(Boolean)));
    const CHUNK_SIZE = 400;
    if (uniqueStockIds.length === 0) {
      await deleteDoc(invDoc('branches', branchId));
      return;
    }
    for (let i = 0; i < uniqueStockIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueStockIds.slice(i, i + CHUNK_SIZE);
      const isLastChunk = i + CHUNK_SIZE >= uniqueStockIds.length;
      const batch = writeBatch(db);
      for (const stockId of chunk) {
        batch.delete(invDoc('branchStock', stockId));
      }
      if (isLastChunk) {
        batch.delete(invDoc('branches', branchId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.DELETE, `${INV_COLLECTIONS.branches}/${branchId}`);
  }
}

export async function ensureDefaultCategoriesInFirestore(
  ownerId: string,
  existingCategories: InvCategory[]
): Promise<InvCategory[]> {
  if (existingCategories.length >= DEFAULT_INVENTORY_CATEGORIES.length) return [];
  const existingSlugs = new Set(existingCategories.map((c) => c.slug));
  const existingIds = new Set(existingCategories.map((c) => c.id));
  const missing = DEFAULT_INVENTORY_CATEGORIES.filter(
    (c) => !existingIds.has(c.id) && !existingSlugs.has(c.slug)
  );
  if (missing.length === 0) return [];

  try {
    const candidates = missing.map((cat) => {
      const scopedId =
        ownerId && ownerId !== 'local'
          ? `${cat.id}_${ownerId.slice(0, 16)}`.slice(0, 56)
          : cat.id;
      return { cat, scopedId, ref: invDoc('categories', scopedId) };
    });
    const snaps = await Promise.all(candidates.map((item) => getDoc(item.ref)));
    const existingDocs = snaps
      .filter((s) => s?.exists())
      .map((s) => s.data() as InvCategory);
    const toCreate = candidates.filter((_, idx) => !snaps[idx]?.exists());
    const created: InvCategory[] = [];
    if (toCreate.length > 0) {
      const batch = writeBatch(db);
      for (const { cat, scopedId, ref } of toCreate) {
        const item: InvCategory = {
          ...cat,
          id: scopedId,
          ownerId,
          status: 'active',
        };
        created.push(item);
        batch.set(ref, {
          ...item,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return [...existingDocs, ...created];
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.categories);
  }
}

export async function createModelWithVariantsTx(params: {
  ownerId: string;
  input: CreateModelWithVariantsInput;
  category: InvCategory | undefined;
  source: InvSource;
  existingBarcodes: Set<string>;
}): Promise<{ model: InvModel; variants: InvVariant[]; images: InvImage[]; movements: InvMovement[] }> {
  const { ownerId, input, category, source, existingBarcodes } = params;
  const sku = input.sku.trim().slice(0, 64);
  const skuNormalized = normalizeSku(sku).slice(0, 64);
  const rawCategoryId = (input.categoryId || category?.id || '').trim();
  const cleanCategoryId = rawCategoryId ? toFirestoreSafeId(rawCategoryId, 'cat').slice(0, 64) : '';
  if (!skuNormalized) throw new Error('SKU مطلوب');
  if (!input.name.trim()) throw new Error('اسم الموديل مطلوب');
  if (!cleanCategoryId) throw new Error('التصنيف مطلوب');
  if (input.variants.length === 0) throw new Error('يجب إضافة لون واحد على الأقل');
  if (input.imageDataUrl && input.imageDataUrl.length > 198_000) {
    throw new Error('حجم صورة الموديل كبير جداً بعد الضغط، يرجى اختيار صورة أصغر');
  }
  for (const vIn of input.variants) {
    if (vIn.imageDataUrl && vIn.imageDataUrl.length > 198_000) {
      throw new Error(`حجم صورة اللون (${vIn.colorName}) كبير جداً، يرجى اختيار صورة أصغر`);
    }
  }

  const modelId = generateInvId('mod');
  const skuDocId = makeSkuDocId(ownerId, skuNormalized);
  const counterId = makeBarcodeCounterId(ownerId);
  const modelImageId = input.imageDataUrl ? generateInvId('img') : '';

  const nowMs = Date.now();
  const variantIds = input.variants.map(() => generateInvId('var'));
  const variantImageIds = input.variants.map((v) =>
    v.imageDataUrl ? generateInvId('img') : ''
  );

  let createdModel!: InvModel;
  const createdVariants: InvVariant[] = [];
  const createdImages: InvImage[] = [];
  const createdMovements: InvMovement[] = [];
  let activeStepOp: OperationType = OperationType.WRITE;
  let activeStepPath: string = `${INV_COLLECTIONS.models}/${modelId}`;

  try {
    await runTransaction(db, async (tx) => {
      const skuRef = invDoc('skus', skuDocId);
      activeStepOp = OperationType.GET;
      activeStepPath = `${INV_COLLECTIONS.skus}/${skuDocId}`;
      const skuSnap = await tx.get(skuRef);
      if (skuSnap.exists()) {
        throw new Error(`SKU موجود بالفعل: ${sku}`);
      }

      const counterRef = invDoc('counters', counterId);
      activeStepPath = `${INV_COLLECTIONS.counters}/${counterId}`;
      const counterSnap = await tx.get(counterRef);
      const startCounter = counterSnap.exists()
        ? Math.max(1, Number(counterSnap.data().next) || 1)
        : 1;

      const requestedCodes = input.variants.map((v) => v.barcode);
      // Check requested barcodes against owner-scoped Firestore inv_barcodes
      for (const reqCode of requestedCodes) {
        const clean = reqCode ? sanitizeBarcodeValue(reqCode) : '';
        if (clean) {
          const bDocId = makeBarcodeDocId(ownerId, clean);
          activeStepPath = `${INV_COLLECTIONS.barcodes}/${bDocId}`;
          const bSnap = await tx.get(invDoc('barcodes', bDocId));
          if (bSnap.exists()) {
            throw new Error(`الباركود مسجل مسبقاً: ${clean}`);
          }
        }
      }

      const { codes, nextCounter } = allocateUniqueBarcodes({
        count: input.variants.length,
        existingBarcodes,
        startCounter,
        requestedCodes,
      });

      // Verify generated barcodes do not exist in owner-scoped Firestore inv_barcodes
      for (let i = 0; i < codes.length; i++) {
        let candidate = codes[i];
        let bDocId = makeBarcodeDocId(ownerId, candidate);
        activeStepPath = `${INV_COLLECTIONS.barcodes}/${bDocId}`;
        let probe = await tx.get(invDoc('barcodes', bDocId));
        let guard = 0;
        let cursor = nextCounter;
        while (probe.exists() && guard < 25) {
          candidate = formatBarcodeFromCounter(cursor);
          cursor += 1;
          guard += 1;
          bDocId = makeBarcodeDocId(ownerId, candidate);
          activeStepPath = `${INV_COLLECTIONS.barcodes}/${bDocId}`;
          probe = await tx.get(invDoc('barcodes', bDocId));
        }
        if (probe.exists()) {
          throw new Error('تعذر توليد باركود فريد، حاول مرة أخرى');
        }
        codes[i] = candidate;
      }

      activeStepOp = OperationType.WRITE;
      activeStepPath = `${INV_COLLECTIONS.counters}/${counterId}`;
      const finalCounter = Math.max(nextCounter, startCounter + input.variants.length);
      if (counterSnap.exists()) {
        tx.update(counterRef, {
          next: finalCounter,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(counterRef, {
          id: counterId,
          ownerId,
          next: finalCounter,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      activeStepPath = `${INV_COLLECTIONS.skus}/${skuDocId}`;
      tx.set(skuRef, {
        id: skuDocId,
        skuNormalized,
        ownerId,
        modelId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (modelImageId && input.imageDataUrl) {
        activeStepPath = `${INV_COLLECTIONS.images}/${modelImageId}`;
        const img: InvImage = {
          id: modelImageId,
          ownerId,
          dataUrl: input.imageDataUrl,
          kind: 'model',
        };
        createdImages.push(img);
        tx.set(invDoc('images', modelImageId), {
          ...img,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const searchText = buildModelSearchText({
        sku,
        name: input.name,
        brand: input.brand,
        size: input.size,
        categoryName: category?.name,
        categoryNameAr: category?.nameAr,
        notes: input.notes,
      });

      createdModel = {
        id: modelId,
        ownerId,
        sku,
        skuNormalized,
        name: input.name.trim().slice(0, 120),
        brand: input.brand.trim().slice(0, 80),
        categoryId: cleanCategoryId,
        size: input.size.trim().slice(0, 40),
        notes: input.notes.trim().slice(0, 500),
        ...(input.attributesText?.trim()
          ? { attributesText: input.attributesText.trim().slice(0, 400) }
          : {}),
        ...(modelImageId ? { imageId: modelImageId } : {}),
        status: 'active',
        variantCount: Math.min(500, input.variants.length),
        searchText,
      };

      activeStepPath = `${INV_COLLECTIONS.models}/${modelId}`;
      tx.set(invDoc('models', modelId), {
        ...createdModel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const rawBranchId =
        input.branchId && input.branchId !== 'all' ? input.branchId : DEFAULT_MAIN_BRANCH_ID;
      const targetBranchId = toFirestoreSafeId(rawBranchId, 'br').slice(0, 56);
      const targetBranchName = (
        input.branchName || (targetBranchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '')
      )
        .trim()
        .slice(0, 80);

      input.variants.forEach((vInput, idx) => {
        const variantId = variantIds[idx];
        const barcode = codes[idx];
        const vImageId = variantImageIds[idx];
        const qty = Math.min(1_000_000, Math.max(0, Math.trunc(Number(vInput.qty) || 0)));
        const rawPrice = Number(vInput.price);
        const price = Math.min(10_000_000, Math.max(0, Number.isFinite(rawPrice) ? rawPrice : 0));
        const lowStockThreshold = Math.min(
          100_000,
          Math.max(0, Math.trunc(Number(vInput.lowStockThreshold) || 0))
        );
        const movId = generateInvId('mov');

        if (vImageId && vInput.imageDataUrl) {
          const vImg: InvImage = {
            id: vImageId,
            ownerId,
            dataUrl: vInput.imageDataUrl,
            kind: 'variant',
          };
          createdImages.push(vImg);
          tx.set(invDoc('images', vImageId), {
            ...vImg,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const variantObj: InvVariant = {
          id: variantId,
          ownerId,
          modelId,
          colorName: vInput.colorName.trim().slice(0, 60) || 'افتراضي',
          qty,
          price,
          barcode,
          lowStockThreshold,
          ...(vImageId ? { imageId: vImageId } : {}),
          status: 'active',
          lastMovementId: qty > 0 ? movId : '',
          sku,
          modelName: createdModel.name,
          brand: createdModel.brand,
          categoryId: createdModel.categoryId,
          size: createdModel.size,
        };
        createdVariants.push(variantObj);

        tx.set(invDoc('variants', variantId), {
          ...variantObj,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const targetStockId = makeBranchStockId(targetBranchId, variantId);
        const targetBranchStock: InvBranchStock = {
          id: targetStockId,
          ownerId,
          branchId: targetBranchId,
          variantId,
          modelId,
          qty,
          lowStockThreshold,
          lastMovementId: qty > 0 ? movId : '',
        };
        tx.set(invDoc('branchStock', targetStockId), {
          ...targetBranchStock,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const barcodeDocId = makeBarcodeDocId(ownerId, barcode);
        tx.set(invDoc('barcodes', barcodeDocId), {
          barcode,
          ownerId,
          variantId,
          modelId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (qty > 0) {
          const mov: InvMovement = {
            id: movId,
            ownerId,
            type: 'opening',
            variantId,
            modelId,
            modelName: createdModel.name,
            colorName: variantObj.colorName,
            sku,
            barcode,
            qtyBefore: 0,
            qtyAfter: qty,
            delta: qty,
            reason: 'رصيد افتتاحي عند إضافة المنتج',
            source,
            refType: 'manual',
            refId: modelId,
            branchId: targetBranchId,
            ...(targetBranchName ? { branchName: targetBranchName } : {}),
            createdAtMs: nowMs + idx,
          };
          createdMovements.push(mov);
          tx.set(invDoc('movements', movId), {
            ...mov,
            createdAt: serverTimestamp(),
          });
        }
      });

      activeStepOp = OperationType.WRITE;
      activeStepPath = `${INV_COLLECTIONS.models}/${modelId}`;
    });

    return {
      model: createdModel,
      variants: createdVariants,
      images: createdImages,
      movements: createdMovements,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('SKU') ||
        error.message.includes('الباركود') ||
        error.message.includes('حجم صورة') ||
        error.message.includes('التصنيف'))
    ) {
      throw error;
    }
    handleFirestoreWriteError(error, activeStepOp, activeStepPath);
  }
}

export async function adjustVariantStockTx(params: {
  ownerId: string;
  input: StockAdjustmentInput;
}): Promise<InvMovement> {
  const { ownerId, input } = params;
  const opId = (input.operationId || generateInvId('mov')).slice(0, 96);
  const branchId = input.branchId || DEFAULT_MAIN_BRANCH_ID;
  const branchName = input.branchName || (branchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');
  const stockId = makeBranchStockId(branchId, input.variantId);
  let createdMovement!: InvMovement;

  try {
    await runTransaction(db, async (tx) => {
      const movRef = invDoc('movements', opId);
      const varRef = invDoc('variants', input.variantId);
      const stockRef = invDoc('branchStock', stockId);

      const [movSnap, varSnap, stockSnap] = await Promise.all([
        tx.get(movRef),
        tx.get(varRef),
        tx.get(stockRef),
      ]);

      if (movSnap.exists()) {
        createdMovement = movSnap.data() as InvMovement;
        return;
      }

      if (!varSnap.exists()) {
        throw new Error('الصنف غير موجود');
      }
      const v = varSnap.data() as InvVariant;
      const qtyBefore = stockSnap.exists()
        ? Math.max(0, Math.trunc(Number(stockSnap.data().qty) || 0))
        : branchId === DEFAULT_MAIN_BRANCH_ID
          ? Math.max(0, Math.trunc(v.qty))
          : 0;
      const amount = Math.max(0, Math.trunc(Number(input.quantity) || 0));

      let qtyAfter = qtyBefore;
      let movType: InvMovementType = 'adjust';

      switch (input.operation) {
        case 'add':
          qtyAfter = qtyBefore + amount;
          movType = 'add';
          break;
        case 'deduct':
          qtyAfter = qtyBefore - amount;
          movType = 'deduct';
          break;
        case 'damaged':
          qtyAfter = qtyBefore - amount;
          movType = 'damaged';
          break;
        case 'missing':
          qtyAfter = qtyBefore - amount;
          movType = 'missing';
          break;
        case 'adjust':
          qtyAfter = amount;
          movType = 'adjust';
          break;
      }

      if (qtyAfter < 0) {
        throw new Error(`لا يمكن أن يصبح المخزون سالباً (المتوفر: ${qtyBefore})`);
      }

      const delta = qtyAfter - qtyBefore;
      if (delta === 0) {
        throw new Error('الكمية الجديدة مطابقة للكمية الحالية');
      }

      const consolidatedAfter = Math.max(0, Math.trunc(v.qty) + delta);

      tx.update(varRef, {
        qty: consolidatedAfter,
        lastMovementId: opId,
        updatedAt: serverTimestamp(),
      });

      if (stockSnap.exists()) {
        tx.update(stockRef, {
          qty: qtyAfter,
          lastMovementId: opId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(stockRef, {
          id: stockId,
          ownerId,
          branchId,
          variantId: v.id,
          modelId: v.modelId,
          qty: qtyAfter,
          lowStockThreshold: v.lowStockThreshold,
          lastMovementId: opId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      createdMovement = {
        id: opId,
        ownerId,
        type: movType,
        variantId: v.id,
        modelId: v.modelId,
        modelName: v.modelName,
        colorName: v.colorName,
        sku: v.sku,
        barcode: v.barcode,
        qtyBefore,
        qtyAfter,
        delta,
        reason: input.reason.trim().slice(0, 240) || movType,
        source: input.source,
        refType: 'manual',
        refId: opId,
        branchId,
        ...(branchName ? { branchName } : {}),
        createdAtMs: Date.now(),
      };

      tx.set(movRef, {
        ...createdMovement,
        createdAt: serverTimestamp(),
      });
    });

    return createdMovement;
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.variants);
  }
}

export async function transferStockTx(params: {
  ownerId: string;
  input: TransferStockInput;
  legacyFromStockIds?: string[];
}): Promise<[InvMovement, InvMovement]> {
  const { ownerId, input } = params;
  const qty = Math.max(1, Math.trunc(Number(input.quantity) || 0));
  const fromBranchId = input.fromBranchId || DEFAULT_MAIN_BRANCH_ID;
  const toBranchId = input.toBranchId || DEFAULT_MAIN_BRANCH_ID;
  const fromBranchName = input.fromBranchName || (fromBranchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');
  const toBranchName = input.toBranchName || (toBranchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');

  if (input.fromVariantId === input.toVariantId && fromBranchId === toBranchId) {
    throw new Error('اختر فرعاً مختلفاً أو صنفاً مختلفاً للتحويل');
  }
  const transferRefId = (input.operationId || generateInvId('trf')).slice(0, 80);
  const outMovId = `${transferRefId}_out`.slice(0, 96);
  const inMovId = `${transferRefId}_in`.slice(0, 96);

  let outMov!: InvMovement;
  let inMov!: InvMovement;

  try {
    await runTransaction(db, async (tx) => {
      const sameVariant = input.fromVariantId === input.toVariantId;
      const fromRef = invDoc('variants', input.fromVariantId);
      const toRef = invDoc('variants', input.toVariantId);
      const fromStockId = makeBranchStockId(fromBranchId, input.fromVariantId);
      const toStockId = makeBranchStockId(toBranchId, input.toVariantId);
      const fromStockRef = invDoc('branchStock', fromStockId);
      const toStockRef = invDoc('branchStock', toStockId);
      const outMovRef = invDoc('movements', outMovId);
      const inMovRef = invDoc('movements', inMovId);
      const extraFromStockIds = Array.from(
        new Set(
          (params.legacyFromStockIds || []).filter((id) => Boolean(id) && id !== fromStockId)
        )
      );
      const extraFromStockRefs = extraFromStockIds.map((id) => invDoc('branchStock', id));

      const [fromSnap, toSnap, fromStockSnap, toStockSnap, outExist, ...extraFromSnaps] =
        await Promise.all([
          tx.get(fromRef),
          sameVariant ? Promise.resolve(null) : tx.get(toRef),
          tx.get(fromStockRef),
          tx.get(toStockRef),
          tx.get(outMovRef),
          ...extraFromStockRefs.map((r) => tx.get(r)),
        ]);

      if (outExist.exists()) {
        outMov = outExist.data() as InvMovement;
        inMov = outMov;
        return;
      }

      if (!fromSnap.exists() || (!sameVariant && (!toSnap || !toSnap.exists()))) {
        throw new Error('أحد الصنفين غير موجود');
      }

      const fromV = fromSnap.data() as InvVariant;
      const toV = sameVariant ? fromV : (toSnap!.data() as InvVariant);

      if (fromV.status !== 'active' || toV.status !== 'active') {
        throw new Error('التحويل مسموح بين الأصناف النشطة فقط');
      }

      const existingExtraSnaps = extraFromSnaps
        .map((snap, idx) => ({ snap, ref: extraFromStockRefs[idx] }))
        .filter(({ snap }) => {
          if (!snap.exists()) return false;
          const data = snap.data() as Partial<InvBranchStock>;
          return data.branchId === fromBranchId && data.variantId === input.fromVariantId;
        });

      const extraFromQty = existingExtraSnaps.reduce(
        (sum, { snap }) => sum + Math.max(0, Math.trunc(Number(snap.data()?.qty) || 0)),
        0
      );
      const canonicalFromQty = fromStockSnap.exists()
        ? Math.max(0, Math.trunc(Number(fromStockSnap.data().qty) || 0))
        : 0;
      const fromQtyBefore =
        fromStockSnap.exists() || existingExtraSnaps.length > 0
          ? canonicalFromQty + extraFromQty
          : fromBranchId === DEFAULT_MAIN_BRANCH_ID
            ? Math.max(0, Math.trunc(fromV.qty))
            : 0;

      const toQtyBefore = toStockSnap.exists()
        ? Math.max(0, Math.trunc(Number(toStockSnap.data().qty) || 0))
        : toBranchId === DEFAULT_MAIN_BRANCH_ID
          ? Math.max(0, Math.trunc(toV.qty))
          : 0;

      if (fromQtyBefore < qty) {
        throw new Error(`الكمية المتوفرة غير كافية في المصدر (${fromQtyBefore} < ${qty})`);
      }

      const nowMs = Date.now();
      const fromAfter = fromQtyBefore - qty;
      const toAfter = toQtyBefore + qty;
      const safeFromThreshold = Math.max(0, Math.trunc(Number(fromV.lowStockThreshold) || 0));
      const safeToThreshold = Math.max(0, Math.trunc(Number(toV.lowStockThreshold) || 0));

      if (fromStockSnap.exists()) {
        tx.update(fromStockRef, {
          qty: fromAfter,
          lastMovementId: outMovId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(fromStockRef, {
          id: fromStockId,
          ownerId,
          branchId: fromBranchId,
          variantId: fromV.id,
          modelId: fromV.modelId,
          qty: fromAfter,
          lowStockThreshold: safeFromThreshold,
          lastMovementId: outMovId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const { ref: legacyRef } of existingExtraSnaps) {
        tx.delete(legacyRef);
      }

      if (toStockSnap.exists()) {
        tx.update(toStockRef, {
          qty: toAfter,
          lastMovementId: inMovId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(toStockRef, {
          id: toStockId,
          ownerId,
          branchId: toBranchId,
          variantId: toV.id,
          modelId: toV.modelId,
          qty: toAfter,
          lowStockThreshold: safeToThreshold,
          lastMovementId: inMovId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (sameVariant) {
        tx.update(fromRef, {
          qty: Math.max(0, Math.trunc(Number(fromV.qty) || 0)),
          lastMovementId: inMovId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(fromRef, {
          qty: Math.max(0, Math.trunc(fromV.qty) - qty),
          lastMovementId: outMovId,
          updatedAt: serverTimestamp(),
        });
        tx.update(toRef, {
          qty: Math.max(0, Math.trunc(toV.qty)) + qty,
          lastMovementId: inMovId,
          updatedAt: serverTimestamp(),
        });
      }

      const defaultReason =
        fromBranchId !== toBranchId
          ? `تحويل بين الفروع (${fromBranchName || fromBranchId} → ${toBranchName || toBranchId})`
          : `تحويل مخزون (${fromV.colorName} → ${toV.colorName})`;
      const reason = input.reason.trim().slice(0, 240) || defaultReason;

      outMov = {
        id: outMovId,
        ownerId,
        type: 'transfer_out',
        variantId: fromV.id,
        modelId: fromV.modelId,
        modelName: fromV.modelName,
        colorName: fromV.colorName,
        sku: fromV.sku,
        barcode: fromV.barcode,
        qtyBefore: fromQtyBefore,
        qtyAfter: fromAfter,
        delta: -qty,
        reason,
        source: input.source,
        refType: 'transfer',
        refId: transferRefId,
        transferPeerVariantId: toV.id,
        branchId: fromBranchId,
        ...(fromBranchName ? { branchName: fromBranchName } : {}),
        transferPeerBranchId: toBranchId,
        ...(toBranchName ? { transferPeerBranchName: toBranchName } : {}),
        createdAtMs: nowMs,
      };

      inMov = {
        id: inMovId,
        ownerId,
        type: 'transfer_in',
        variantId: toV.id,
        modelId: toV.modelId,
        modelName: toV.modelName,
        colorName: toV.colorName,
        sku: toV.sku,
        barcode: toV.barcode,
        qtyBefore: toQtyBefore,
        qtyAfter: toAfter,
        delta: qty,
        reason,
        source: input.source,
        refType: 'transfer',
        refId: transferRefId,
        transferPeerVariantId: fromV.id,
        branchId: toBranchId,
        ...(toBranchName ? { branchName: toBranchName } : {}),
        transferPeerBranchId: fromBranchId,
        ...(fromBranchName ? { transferPeerBranchName: fromBranchName } : {}),
        createdAtMs: nowMs + 1,
      };

      tx.set(outMovRef, { ...outMov, createdAt: serverTimestamp() });
      tx.set(inMovRef, { ...inMov, createdAt: serverTimestamp() });
    });

    return [outMov, inMov];
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.variants);
  }
}

export async function recordPurchaseTx(params: {
  ownerId: string;
  date: string;
  supplier: string;
  note: string;
  branchId?: string;
  branchName?: string;
  lines: Array<{ variantId: string; qty: number }>;
  source: InvSource;
}): Promise<{ purchase: InvPurchase; movements: InvMovement[] }> {
  const { ownerId, date, supplier, note, lines, source } = params;
  const branchId = params.branchId || DEFAULT_MAIN_BRANCH_ID;
  const branchName = params.branchName || (branchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');
  const purchaseId = generateInvId('pur');
  const cleanLines = lines.filter((l) => l.qty > 0);
  if (!supplier.trim()) throw new Error('اسم المورد مطلوب');
  if (cleanLines.length === 0) throw new Error('أضف صنفاً واحداً على الأقل');

  let purchase!: InvPurchase;
  const movements: InvMovement[] = [];

  try {
    await runTransaction(db, async (tx) => {
      const uniqueVariantIds = Array.from(new Set(cleanLines.map((l) => l.variantId)));
      const [varSnaps, stockSnaps] = await Promise.all([
        Promise.all(uniqueVariantIds.map((vid) => tx.get(invDoc('variants', vid)))),
        Promise.all(uniqueVariantIds.map((vid) => tx.get(invDoc('branchStock', makeBranchStockId(branchId, vid))))),
      ]);

      const varMap = new Map<string, InvVariant>();
      const stockMap = new Map<string, InvBranchStock | null>();
      uniqueVariantIds.forEach((vid, i) => {
        if (!varSnaps[i].exists()) {
          throw new Error('أحد الأصناف المحددة غير موجود');
        }
        varMap.set(vid, varSnaps[i].data() as InvVariant);
        stockMap.set(vid, stockSnaps[i].exists() ? (stockSnaps[i].data() as InvBranchStock) : null);
      });

      const nowMs = Date.now();
      const purchaseLines: InvPurchaseLine[] = [];
      const runningBranchQty = new Map<string, number>();
      const totalAddedPerVariant = new Map<string, number>();
      const lastMovPerVariant = new Map<string, string>();

      cleanLines.forEach((line, idx) => {
        const v = varMap.get(line.variantId)!;
        const existingStock = stockMap.get(v.id);
        const initialBranchQty = existingStock
          ? Math.max(0, Math.trunc(existingStock.qty))
          : branchId === DEFAULT_MAIN_BRANCH_ID
            ? Math.max(0, Math.trunc(v.qty))
            : 0;
        const qtyBefore = runningBranchQty.get(v.id) ?? initialBranchQty;
        const addQty = Math.max(1, Math.trunc(line.qty));
        const qtyAfter = qtyBefore + addQty;
        const movId = `${purchaseId}_m${idx}`.slice(0, 96);

        runningBranchQty.set(v.id, qtyAfter);
        totalAddedPerVariant.set(v.id, (totalAddedPerVariant.get(v.id) || 0) + addQty);
        lastMovPerVariant.set(v.id, movId);

        purchaseLines.push({
          variantId: v.id,
          modelId: v.modelId,
          modelName: v.modelName,
          colorName: v.colorName,
          barcode: v.barcode,
          qty: addQty,
        });

        const mov: InvMovement = {
          id: movId,
          ownerId,
          type: 'purchase_in',
          variantId: v.id,
          modelId: v.modelId,
          modelName: v.modelName,
          colorName: v.colorName,
          sku: v.sku,
          barcode: v.barcode,
          qtyBefore,
          qtyAfter,
          delta: addQty,
          reason: `توريد من المورد: ${supplier.trim()}`,
          source,
          refType: 'purchase',
          refId: purchaseId,
          branchId,
          ...(branchName ? { branchName } : {}),
          createdAtMs: nowMs + idx,
        };
        movements.push(mov);
        tx.set(invDoc('movements', movId), {
          ...mov,
          createdAt: serverTimestamp(),
        });
      });

      for (const vid of uniqueVariantIds) {
        const v = varMap.get(vid)!;
        const added = totalAddedPerVariant.get(vid) || 0;
        const lastMovId = lastMovPerVariant.get(vid) || '';
        const finalBranchQty = runningBranchQty.get(vid) || 0;
        const stockId = makeBranchStockId(branchId, vid);

        tx.update(invDoc('variants', vid), {
          qty: Math.max(0, Math.trunc(v.qty)) + added,
          lastMovementId: lastMovId,
          updatedAt: serverTimestamp(),
        });

        if (stockMap.get(vid)) {
          tx.update(invDoc('branchStock', stockId), {
            qty: finalBranchQty,
            lastMovementId: lastMovId,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(invDoc('branchStock', stockId), {
            id: stockId,
            ownerId,
            branchId,
            variantId: vid,
            modelId: v.modelId,
            qty: finalBranchQty,
            lowStockThreshold: v.lowStockThreshold,
            lastMovementId: lastMovId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      purchase = {
        id: purchaseId,
        ownerId,
        date: date.slice(0, 40),
        supplier: supplier.trim().slice(0, 120),
        lines: purchaseLines,
        note: note.trim().slice(0, 400),
        branchId,
        ...(branchName ? { branchName } : {}),
        createdAtMs: nowMs,
      };

      tx.set(invDoc('purchases', purchaseId), {
        ...purchase,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return { purchase, movements };
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.purchases);
  }
}

export async function approveCountSessionTx(params: {
  ownerId: string;
  session: InvCountSession;
  items: InvCountItem[];
  source: InvSource;
}): Promise<InvMovement[]> {
  const { ownerId, session, items, source } = params;
  const movements: InvMovement[] = [];

  try {
    await runTransaction(db, async (tx) => {
      const sessionRef = invDoc('counts', session.id);
      const sessionSnap = await tx.get(sessionRef);
      if (!sessionSnap.exists()) throw new Error('جلسة الجرد غير موجودة');
      const liveSession = sessionSnap.data() as InvCountSession;
      if (liveSession.status !== 'draft') {
        throw new Error('تم اعتماد أو إلغاء جلسة الجرد مسبقاً');
      }

      const branchId = liveSession.branchId || session.branchId || DEFAULT_MAIN_BRANCH_ID;
      const branchName =
        liveSession.branchName || session.branchName || (branchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');

      const [varSnaps, stockSnaps] = await Promise.all([
        Promise.all(items.map((item) => tx.get(invDoc('variants', item.variantId)))),
        Promise.all(items.map((item) => tx.get(invDoc('branchStock', makeBranchStockId(branchId, item.variantId))))),
      ]);

      let totalExpected = 0;
      let totalCounted = 0;
      let totalShortage = 0;
      let totalSurplus = 0;
      const nowMs = Date.now();

      items.forEach((item, idx) => {
        const snap = varSnaps[idx];
        if (!snap.exists()) return;
        const v = snap.data() as InvVariant;
        const stockSnap = stockSnaps[idx];
        const qtyBefore = stockSnap.exists()
          ? Math.max(0, Math.trunc(Number(stockSnap.data().qty) || 0))
          : branchId === DEFAULT_MAIN_BRANCH_ID
            ? Math.max(0, Math.trunc(v.qty))
            : 0;
        const qtyAfter = Math.max(0, Math.trunc(item.countedQty));
        const delta = qtyAfter - qtyBefore;

        totalExpected += qtyBefore;
        totalCounted += qtyAfter;
        if (delta < 0) totalShortage += Math.abs(delta);
        if (delta > 0) totalSurplus += delta;

        if (delta !== 0) {
          const movId = `cnt_${session.id}_${v.id}`.slice(0, 96);
          const stockId = makeBranchStockId(branchId, v.id);

          tx.update(invDoc('variants', v.id), {
            qty: Math.max(0, Math.trunc(v.qty) + delta),
            lastMovementId: movId,
            updatedAt: serverTimestamp(),
          });

          if (stockSnap.exists()) {
            tx.update(invDoc('branchStock', stockId), {
              qty: qtyAfter,
              lastMovementId: movId,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(invDoc('branchStock', stockId), {
              id: stockId,
              ownerId,
              branchId,
              variantId: v.id,
              modelId: v.modelId,
              qty: qtyAfter,
              lowStockThreshold: v.lowStockThreshold,
              lastMovementId: movId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          const mov: InvMovement = {
            id: movId,
            ownerId,
            type: 'count_adjust',
            variantId: v.id,
            modelId: v.modelId,
            modelName: v.modelName,
            colorName: v.colorName,
            sku: v.sku,
            barcode: v.barcode,
            qtyBefore,
            qtyAfter,
            delta,
            reason: `تسوية جرد: ${session.title}`,
            source,
            refType: 'count',
            refId: session.id,
            branchId,
            ...(branchName ? { branchName } : {}),
            createdAtMs: nowMs + idx,
          };
          movements.push(mov);
          tx.set(invDoc('movements', movId), {
            ...mov,
            createdAt: serverTimestamp(),
          });
        }
      });

      tx.update(sessionRef, {
        status: 'approved',
        approvedAtMs: nowMs,
        totalExpected,
        totalCounted,
        totalShortage,
        totalSurplus,
        updatedAt: serverTimestamp(),
      });
    });

    return movements;
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.counts);
  }
}

export async function applySaleDeductionTx(params: {
  customerId: string;
  source: InvSource;
}): Promise<{ status: 'deducted' | 'already_deducted' | 'no_link' | 'shortfall'; message?: string }> {
  const { customerId, source } = params;
  let outcome: 'deducted' | 'already_deducted' | 'no_link' | 'shortfall' = 'no_link';
  let message: string | undefined;
  let activeStepOp: OperationType = OperationType.GET;
  let activeStepPath: string = `${INV_COLLECTIONS.saleLinks}/${customerId}`;

  try {
    await runTransaction(db, async (tx) => {
      const linkRef = invDoc('saleLinks', customerId);
      activeStepOp = OperationType.GET;
      activeStepPath = `${INV_COLLECTIONS.saleLinks}/${customerId}`;
      const linkSnap = await tx.get(linkRef);
      if (!linkSnap.exists()) {
        outcome = 'no_link';
        return;
      }

      const link = linkSnap.data() as InvSaleLink;
      if (link.state === 'deducted') {
        outcome = 'already_deducted';
        return;
      }
      if (link.state === 'cancelled' || !link.lines || link.lines.length === 0) {
        outcome = 'no_link';
        return;
      }

      const effectiveOwnerId = auth.currentUser?.uid || link.ownerId;
      const branchId = link.branchId || DEFAULT_MAIN_BRANCH_ID;
      const branchName = link.branchName || (branchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');
      const uniqueVarIds = Array.from(new Set(link.lines.map((l) => l.variantId)));

      activeStepPath = `${INV_COLLECTIONS.variants}/${uniqueVarIds[0] || 'unknown'} (${INV_COLLECTIONS.branchStock})`;
      const [varSnaps, stockSnaps, movSnaps] = await Promise.all([
        Promise.all(uniqueVarIds.map((vid) => tx.get(invDoc('variants', vid)))),
        Promise.all(uniqueVarIds.map((vid) => tx.get(invDoc('branchStock', makeBranchStockId(branchId, vid))))),
        Promise.all(
          link.lines.map((line) =>
            tx.get(invDoc('movements', buildSaleOutMovementId(customerId, line.lineId)))
          )
        ),
      ]);

      const varMap = new Map<string, InvVariant>();
      const stockMap = new Map<string, InvBranchStock | null>();
      uniqueVarIds.forEach((vid, idx) => {
        if (varSnaps[idx].exists()) {
          varMap.set(vid, varSnaps[idx].data() as InvVariant);
        }
        stockMap.set(vid, stockSnaps[idx].exists() ? (stockSnaps[idx].data() as InvBranchStock) : null);
      });

      const runningBranchQty = new Map<string, number>();
      const totalDeductedPerVariant = new Map<string, number>();
      const lastMovPerVariant = new Map<string, string>();
      const pendingMovements: InvMovement[] = [];
      const nowMs = Date.now();

      // Check stock sufficiency across all lines before any write
      for (let i = 0; i < link.lines.length; i++) {
        if (movSnaps[i].exists()) continue;
        const line = link.lines[i];
        const v = varMap.get(line.variantId);
        if (!v) {
          outcome = 'shortfall';
          message = `الصنف (${line.modelName}) غير موجود في المخزون`;
          tx.update(linkRef, {
            state: 'shortfall',
            shortfallNote: message.slice(0, 240),
            updatedAt: serverTimestamp(),
          });
          return;
        }

        const existingStock = stockMap.get(v.id);
        const initialBranchQty = existingStock
          ? Math.max(0, Math.trunc(existingStock.qty))
          : branchId === DEFAULT_MAIN_BRANCH_ID
            ? Math.max(0, Math.trunc(v.qty))
            : 0;
        const qtyBefore = runningBranchQty.get(v.id) ?? initialBranchQty;
        const need = Math.max(1, Math.trunc(line.qty));

        if (qtyBefore < need) {
          outcome = 'shortfall';
          const brLabel = branchName ? ` في ${branchName}` : '';
          message = `الرصيد غير كافٍ للصنف ${v.modelName} (${v.colorName})${brLabel}: المتوفر ${qtyBefore} والمطلوب ${need}`;
          tx.update(linkRef, {
            state: 'shortfall',
            shortfallNote: message.slice(0, 240),
            updatedAt: serverTimestamp(),
          });
          return;
        }

        const qtyAfter = qtyBefore - need;
        const movId = buildSaleOutMovementId(customerId, line.lineId);
        runningBranchQty.set(v.id, qtyAfter);
        totalDeductedPerVariant.set(v.id, (totalDeductedPerVariant.get(v.id) || 0) + need);
        lastMovPerVariant.set(v.id, movId);

        pendingMovements.push({
          id: movId,
          ownerId: effectiveOwnerId,
          type: 'sale_out',
          variantId: v.id,
          modelId: v.modelId,
          modelName: v.modelName,
          colorName: v.colorName,
          sku: v.sku,
          barcode: v.barcode,
          qtyBefore,
          qtyAfter,
          delta: -need,
          reason: `صرف فاتورة بيع #${customerId}`,
          source,
          refType: 'sale',
          refId: customerId,
          branchId,
          ...(branchName ? { branchName } : {}),
          createdAtMs: nowMs + i,
        });
      }

      activeStepOp = OperationType.WRITE;
      for (const vid of totalDeductedPerVariant.keys()) {
        const v = varMap.get(vid)!;
        const deducted = totalDeductedPerVariant.get(vid) || 0;
        const lastMovId = lastMovPerVariant.get(vid) || '';
        const finalBranchQty = Math.max(0, Math.trunc(runningBranchQty.get(vid) ?? 0));
        const stockId = makeBranchStockId(branchId, vid);

        activeStepPath = `${INV_COLLECTIONS.variants}/${vid}`;
        tx.update(invDoc('variants', vid), {
          qty: Math.max(0, Math.trunc(v.qty) - deducted),
          lastMovementId: lastMovId,
          updatedAt: serverTimestamp(),
        });

        activeStepPath = `${INV_COLLECTIONS.branchStock}/${stockId}`;
        if (stockMap.get(vid)) {
          tx.update(invDoc('branchStock', stockId), {
            qty: finalBranchQty,
            lastMovementId: lastMovId,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(invDoc('branchStock', stockId), {
            id: stockId,
            ownerId: effectiveOwnerId,
            branchId,
            variantId: vid,
            modelId: v.modelId,
            qty: finalBranchQty,
            lowStockThreshold: Math.max(0, Math.trunc(Number(v.lowStockThreshold) || 0)),
            lastMovementId: lastMovId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      for (const mov of pendingMovements) {
        activeStepPath = `${INV_COLLECTIONS.movements}/${mov.id}`;
        tx.set(invDoc('movements', mov.id), {
          ...mov,
          createdAt: serverTimestamp(),
        });
      }

      activeStepPath = `${INV_COLLECTIONS.saleLinks}/${customerId}`;
      tx.update(linkRef, {
        state: 'deducted',
        deductedAtMs: nowMs,
        shortfallNote: '',
        branchId,
        ...(branchName ? { branchName } : {}),
        updatedAt: serverTimestamp(),
      });
      outcome = 'deducted';
    });

    return { status: outcome, message };
  } catch (error) {
    handleFirestoreWriteError(error, activeStepOp, activeStepPath);
  }
}

export async function applySaleRestoreTx(params: {
  customerId: string;
  source: InvSource;
  cancelReason?: string;
}): Promise<{ status: 'restored' | 'cancelled_pending' | 'already_cancelled' | 'no_link' }> {
  const { customerId, source, cancelReason = 'إلغاء فاتورة البيع' } = params;
  let outcome: 'restored' | 'cancelled_pending' | 'already_cancelled' | 'no_link' = 'no_link';
  let activeStepOp: OperationType = OperationType.GET;
  let activeStepPath: string = `${INV_COLLECTIONS.saleLinks}/${customerId}`;

  try {
    await runTransaction(db, async (tx) => {
      const linkRef = invDoc('saleLinks', customerId);
      activeStepOp = OperationType.GET;
      activeStepPath = `${INV_COLLECTIONS.saleLinks}/${customerId}`;
      const linkSnap = await tx.get(linkRef);
      if (!linkSnap.exists()) {
        outcome = 'no_link';
        return;
      }

      const link = linkSnap.data() as InvSaleLink;
      if (link.state === 'cancelled') {
        outcome = 'already_cancelled';
        return;
      }

      const effectiveOwnerId = auth.currentUser?.uid || link.ownerId;
      const nowMs = Date.now();
      if (link.state !== 'deducted') {
        activeStepOp = OperationType.WRITE;
        tx.update(linkRef, {
          state: 'cancelled',
          restoredAtMs: nowMs,
          cancelReason: cancelReason.slice(0, 240),
          updatedAt: serverTimestamp(),
        });
        outcome = 'cancelled_pending';
        return;
      }

      const branchId = link.branchId || DEFAULT_MAIN_BRANCH_ID;
      const branchName = link.branchName || (branchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');
      const uniqueVarIds = Array.from(new Set(link.lines.map((l) => l.variantId)));

      activeStepPath = `${INV_COLLECTIONS.variants}/${uniqueVarIds[0] || 'unknown'} (${INV_COLLECTIONS.branchStock})`;
      const [varSnaps, stockSnaps, outSnaps, inSnaps] = await Promise.all([
        Promise.all(uniqueVarIds.map((vid) => tx.get(invDoc('variants', vid)))),
        Promise.all(uniqueVarIds.map((vid) => tx.get(invDoc('branchStock', makeBranchStockId(branchId, vid))))),
        Promise.all(
          link.lines.map((line) =>
            tx.get(invDoc('movements', buildSaleOutMovementId(customerId, line.lineId)))
          )
        ),
        Promise.all(
          link.lines.map((line) =>
            tx.get(invDoc('movements', buildSaleRestoreMovementId(customerId, line.lineId)))
          )
        ),
      ]);

      const varMap = new Map<string, InvVariant>();
      const stockMap = new Map<string, InvBranchStock | null>();
      uniqueVarIds.forEach((vid, idx) => {
        if (varSnaps[idx].exists()) {
          varMap.set(vid, varSnaps[idx].data() as InvVariant);
        }
        stockMap.set(vid, stockSnaps[idx].exists() ? (stockSnaps[idx].data() as InvBranchStock) : null);
      });

      const runningBranchQty = new Map<string, number>();
      const totalRestoredPerVariant = new Map<string, number>();
      const lastMovPerVariant = new Map<string, string>();
      const pendingMovements: InvMovement[] = [];

      for (let i = 0; i < link.lines.length; i++) {
        const line = link.lines[i];
        const restoreMovId = buildSaleRestoreMovementId(customerId, line.lineId);
        if (inSnaps[i].exists()) continue;
        if (!outSnaps[i].exists()) continue;
        const v = varMap.get(line.variantId);
        if (!v) continue;

        const existingStock = stockMap.get(v.id);
        const initialBranchQty = existingStock
          ? Math.max(0, Math.trunc(existingStock.qty))
          : branchId === DEFAULT_MAIN_BRANCH_ID
            ? Math.max(0, Math.trunc(v.qty))
            : 0;
        const qtyBefore = runningBranchQty.get(v.id) ?? initialBranchQty;
        const restoreQty = Math.max(1, Math.trunc(line.qty));
        const qtyAfter = qtyBefore + restoreQty;

        runningBranchQty.set(v.id, qtyAfter);
        totalRestoredPerVariant.set(v.id, (totalRestoredPerVariant.get(v.id) || 0) + restoreQty);
        lastMovPerVariant.set(v.id, restoreMovId);

        pendingMovements.push({
          id: restoreMovId,
          ownerId: effectiveOwnerId,
          type: 'sale_restore',
          variantId: v.id,
          modelId: v.modelId,
          modelName: v.modelName,
          colorName: v.colorName,
          sku: v.sku,
          barcode: v.barcode,
          qtyBefore,
          qtyAfter,
          delta: restoreQty,
          reason: cancelReason.slice(0, 240),
          source,
          refType: 'sale',
          refId: customerId,
          branchId,
          ...(branchName ? { branchName } : {}),
          createdAtMs: nowMs + i,
        });
      }

      activeStepOp = OperationType.WRITE;
      for (const vid of totalRestoredPerVariant.keys()) {
        const v = varMap.get(vid)!;
        const restored = totalRestoredPerVariant.get(vid) || 0;
        const lastMovId = lastMovPerVariant.get(vid) || '';
        const finalBranchQty = Math.max(0, Math.trunc(runningBranchQty.get(vid) ?? 0));
        const stockId = makeBranchStockId(branchId, vid);

        activeStepPath = `${INV_COLLECTIONS.variants}/${vid}`;
        tx.update(invDoc('variants', vid), {
          qty: Math.max(0, Math.trunc(v.qty)) + restored,
          lastMovementId: lastMovId,
          updatedAt: serverTimestamp(),
        });

        activeStepPath = `${INV_COLLECTIONS.branchStock}/${stockId}`;
        if (stockMap.get(vid)) {
          tx.update(invDoc('branchStock', stockId), {
            qty: finalBranchQty,
            lastMovementId: lastMovId,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(invDoc('branchStock', stockId), {
            id: stockId,
            ownerId: effectiveOwnerId,
            branchId,
            variantId: vid,
            modelId: v.modelId,
            qty: finalBranchQty,
            lowStockThreshold: Math.max(0, Math.trunc(Number(v.lowStockThreshold) || 0)),
            lastMovementId: lastMovId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      for (const mov of pendingMovements) {
        activeStepPath = `${INV_COLLECTIONS.movements}/${mov.id}`;
        tx.set(invDoc('movements', mov.id), {
          ...mov,
          createdAt: serverTimestamp(),
        });
      }

      activeStepPath = `${INV_COLLECTIONS.saleLinks}/${customerId}`;
      tx.update(linkRef, {
        state: 'cancelled',
        restoredAtMs: nowMs,
        cancelReason: cancelReason.slice(0, 240),
        updatedAt: serverTimestamp(),
      });
      outcome = 'restored';
    });

    return { status: outcome };
  } catch (error) {
    handleFirestoreWriteError(error, activeStepOp, activeStepPath);
  }
}

export async function upsertSaleLinkInFirestore(params: {
  ownerId: string;
  customerId: string;
  lines: InvSaleLine[];
  branchId?: string;
  branchName?: string;
}): Promise<void> {
  const { ownerId, customerId, lines, branchId, branchName } = params;
  const effectiveOwnerId = auth.currentUser?.uid || ownerId;
  const resolvedBranchId = branchId || DEFAULT_MAIN_BRANCH_ID;
  const resolvedBranchName =
    branchName || (resolvedBranchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');
  const ref = invDoc('saleLinks', customerId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as InvSaleLink;
      if (existing.state === 'pending' || existing.state === 'shortfall') {
        await updateDoc(ref, {
          lines,
          branchId: resolvedBranchId,
          ...(resolvedBranchName ? { branchName: resolvedBranchName } : {}),
          state: 'pending',
          shortfallNote: '',
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }

    if (lines.length === 0) return;

    await setDoc(ref, {
      customerId,
      ownerId: effectiveOwnerId,
      lines,
      state: 'pending',
      branchId: resolvedBranchId,
      ...(resolvedBranchName ? { branchName: resolvedBranchName } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.saleLinks);
  }
}

export async function reconcileSaleLinkTx(params: {
  ownerId: string;
  customerId: string;
  lines: InvSaleLine[];
  branchId?: string;
  branchName?: string;
  variantsWithBranchRowsHint?: string[];
  source: InvSource;
}): Promise<{ status: SaleReconciliationResult['status']; state?: InvSaleLink['state'] }> {
  const {
    ownerId,
    customerId,
    lines,
    branchId,
    branchName,
    variantsWithBranchRowsHint = [],
    source,
  } = params;
  const effectiveOwnerId = auth.currentUser?.uid || ownerId;
  const resolvedBranchId = branchId || DEFAULT_MAIN_BRANCH_ID;
  const resolvedBranchName =
    branchName || (resolvedBranchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '');

  let resultStatus: SaleReconciliationResult['status'] = 'no_change';
  let resultState: InvSaleLink['state'] | undefined;
  let activeStepOp: OperationType = OperationType.GET;
  let activeStepPath: string = `${INV_COLLECTIONS.saleLinks}/${customerId}`;

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads before any writes
      const linkRef = invDoc('saleLinks', customerId);
      activeStepOp = OperationType.GET;
      activeStepPath = `${INV_COLLECTIONS.saleLinks}/${customerId}`;
      const linkSnap = await tx.get(linkRef);
      const existingLink = linkSnap.exists() ? (linkSnap.data() as InvSaleLink) : undefined;

      const oldBranchId = existingLink?.branchId || DEFAULT_MAIN_BRANCH_ID;
      const candidateBranches = existingLink
        ? Array.from(new Set([oldBranchId, resolvedBranchId]))
        : [resolvedBranchId];
      const candidateVarIds = Array.from(
        new Set([
          ...(existingLink?.lines || []).map((l) => l.variantId),
          ...lines.map((l) => l.variantId),
        ].filter(Boolean))
      );

      const stockPairs: Array<{ branchId: string; vid: string }> = [];
      for (const bId of candidateBranches) {
        for (const vid of candidateVarIds) {
          stockPairs.push({ branchId: bId, vid });
        }
      }

      if (candidateVarIds.length > 0 || (existingLink?.lines || []).length > 0) {
        activeStepPath = `${INV_COLLECTIONS.branchStock}/${stockPairs[0] ? makeBranchStockId(stockPairs[0].branchId, stockPairs[0].vid) : 'query'}`;
      }
      const [varSnaps, stockSnaps, outSnaps, inSnaps] = await Promise.all([
        Promise.all(candidateVarIds.map((vid) => tx.get(invDoc('variants', vid)))),
        Promise.all(
          stockPairs.map((pair) =>
            tx.get(invDoc('branchStock', makeBranchStockId(pair.branchId, pair.vid)))
          )
        ),
        Promise.all(
          (existingLink?.lines || []).map((line) =>
            tx.get(invDoc('movements', buildSaleOutMovementId(customerId, line.lineId)))
          )
        ),
        Promise.all(
          (existingLink?.lines || []).map((line) =>
            tx.get(invDoc('movements', buildSaleRestoreMovementId(customerId, line.lineId)))
          )
        ),
      ]);

      const fetchedVariants: InvVariant[] = [];
      varSnaps.forEach((snap) => {
        if (snap.exists()) fetchedVariants.push(snap.data() as InvVariant);
      });

      const fetchedBranchStock: InvBranchStock[] = [];
      const existingStockIds = new Set<string>();
      stockSnaps.forEach((snap) => {
        if (snap.exists()) {
          const row = snap.data() as InvBranchStock;
          fetchedBranchStock.push(row);
          existingStockIds.add(row.id);
        }
      });

      const fetchedMovements: InvMovement[] = [];
      outSnaps.forEach((snap) => {
        if (snap.exists()) fetchedMovements.push(snap.data() as InvMovement);
      });
      inSnaps.forEach((snap) => {
        if (snap.exists()) fetchedMovements.push(snap.data() as InvMovement);
      });

      // Phase 2: Pure validation + net delta computation (throws if insufficient stock)
      const nowMs = Date.now();
      const rec = computeSaleReconciliation({
        existingLink,
        customerId,
        ownerId: effectiveOwnerId,
        nextLines: lines,
        nextBranchId: resolvedBranchId,
        nextBranchName: resolvedBranchName,
        variants: fetchedVariants,
        branchStock: fetchedBranchStock,
        existingMovements: fetchedMovements,
        variantsWithBranchRowsHint,
        source,
        nowMs,
      });

      resultStatus = rec.status;
      resultState = rec.nextLink?.state;

      if (rec.status === 'no_change' || rec.status === 'unchanged' || !rec.nextLink) {
        return;
      }

      // Phase 3: Atomic writes (variants, branchStock, movements, saleLinks)
      activeStepOp = OperationType.WRITE;
      if (rec.newMovements.length > 0) {
        const beforeVarMap = new Map(fetchedVariants.map((v) => [v.id, v]));
        for (const nextVar of rec.nextVariants) {
          const prevVar = beforeVarMap.get(nextVar.id);
          if (
            !prevVar ||
            (prevVar.qty === nextVar.qty && prevVar.lastMovementId === nextVar.lastMovementId)
          ) {
            continue;
          }
          activeStepPath = `${INV_COLLECTIONS.variants}/${nextVar.id}`;
          tx.update(invDoc('variants', nextVar.id), {
            qty: Math.max(0, Math.trunc(Number(nextVar.qty) || 0)),
            lastMovementId: nextVar.lastMovementId || '',
            updatedAt: serverTimestamp(),
          });
        }

        const beforeStockMap = new Map(fetchedBranchStock.map((s) => [s.id, s]));
        for (const nextRow of rec.nextBranchStock || []) {
          const prevRow = beforeStockMap.get(nextRow.id);
          if (
            prevRow &&
            prevRow.qty === nextRow.qty &&
            prevRow.lastMovementId === nextRow.lastMovementId
          ) {
            continue;
          }
          activeStepPath = `${INV_COLLECTIONS.branchStock}/${nextRow.id}`;
          const safeQty = Math.max(0, Math.trunc(Number(nextRow.qty) || 0));
          const safeThreshold = Math.max(0, Math.trunc(Number(nextRow.lowStockThreshold) || 0));
          if (existingStockIds.has(nextRow.id)) {
            tx.update(invDoc('branchStock', nextRow.id), {
              qty: safeQty,
              lastMovementId: nextRow.lastMovementId || '',
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(invDoc('branchStock', nextRow.id), {
              id: nextRow.id,
              ownerId: effectiveOwnerId,
              branchId: nextRow.branchId,
              variantId: nextRow.variantId,
              modelId: nextRow.modelId,
              qty: safeQty,
              lowStockThreshold: safeThreshold,
              lastMovementId: nextRow.lastMovementId || '',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }

        for (const mov of rec.newMovements) {
          activeStepPath = `${INV_COLLECTIONS.movements}/${mov.id}`;
          tx.set(invDoc('movements', mov.id), {
            ...mov,
            ownerId: effectiveOwnerId,
            createdAt: serverTimestamp(),
          });
        }
      }

      activeStepPath = `${INV_COLLECTIONS.saleLinks}/${customerId}`;
      if (rec.status === 'created') {
        tx.set(linkRef, {
          customerId: rec.nextLink.customerId,
          ownerId: effectiveOwnerId,
          lines: rec.nextLink.lines,
          state: 'pending',
          branchId: resolvedBranchId,
          ...(resolvedBranchName ? { branchName: resolvedBranchName } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (rec.status === 'updated') {
        if (existingLink?.state === 'cancelled') {
          tx.update(linkRef, {
            lines: rec.nextLink.lines,
            branchId: resolvedBranchId,
            ...(resolvedBranchName ? { branchName: resolvedBranchName } : {}),
            state: 'pending',
            shortfallNote: '',
            restoredAtMs: deleteField(),
            cancelReason: deleteField(),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(linkRef, {
            lines: rec.nextLink.lines,
            branchId: resolvedBranchId,
            ...(resolvedBranchName ? { branchName: resolvedBranchName } : {}),
            state: 'pending',
            shortfallNote: '',
            updatedAt: serverTimestamp(),
          });
        }
      } else if (rec.status === 'reconciled') {
        tx.update(linkRef, {
          lines: rec.nextLink.lines,
          branchId: resolvedBranchId,
          ...(resolvedBranchName ? { branchName: resolvedBranchName } : {}),
          shortfallNote: '',
          updatedAt: serverTimestamp(),
        });
      } else if (rec.status === 'cancelled') {
        tx.update(linkRef, {
          state: 'cancelled',
          lines: [],
          restoredAtMs: rec.nextLink.restoredAtMs ?? nowMs,
          cancelReason: (rec.nextLink.cancelReason || 'تعديل الفاتورة — إزالة الشمبر').slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      }
    });

    return { status: resultStatus, state: resultState };
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreWriteError(error, activeStepOp, activeStepPath);
  }
}

export async function saveCountItemInFirestore(item: InvCountItem): Promise<void> {
  const ref = invCountItemDoc(item.sessionId, item.variantId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        countedQty: item.countedQty,
        delta: item.delta,
        updatedAtMs: item.updatedAtMs,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...item,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.counts);
  }
}

export async function updateModelInFirestore(params: {
  ownerId: string;
  existingModel: InvModel;
  input: UpdateModelInput;
  category: InvCategory | undefined;
  modelVariants: InvVariant[];
}): Promise<InvImage | undefined> {
  const { ownerId, existingModel, input, category, modelVariants } = params;
  const nextSku = input.sku.trim().slice(0, 64);
  const nextSkuNorm = normalizeSku(nextSku).slice(0, 64);
  const nextName = input.name.trim().slice(0, 120);
  const nextBrand = input.brand.trim().slice(0, 80);
  const rawNextCategoryId = (input.categoryId || existingModel.categoryId || '').trim();
  const nextCategoryId = rawNextCategoryId
    ? toFirestoreSafeId(rawNextCategoryId, 'cat').slice(0, 64)
    : '';
  const nextSize = input.size.trim().slice(0, 40);
  const nextNotes = input.notes.trim().slice(0, 500);
  const nextAttributes = (input.attributesText || '').trim().slice(0, 400);

  if (!nextSkuNorm) throw new Error('SKU مطلوب');
  if (!nextName) throw new Error('اسم الموديل مطلوب');
  if (!nextCategoryId) throw new Error('التصنيف مطلوب');
  if (
    typeof input.imageDataUrl === 'string' &&
    input.imageDataUrl.startsWith('data:') &&
    input.imageDataUrl.length > 198_000
  ) {
    throw new Error('حجم صورة الموديل كبير جداً بعد الضغط، يرجى اختيار صورة أصغر');
  }

  let activeStepOp: OperationType = OperationType.WRITE;
  let activeStepPath: string = `${INV_COLLECTIONS.models}/${existingModel.id}`;
  let createdImage: InvImage | undefined;

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads before any writes (required by Firestore transactions)
      const modelRef = invDoc('models', existingModel.id);
      activeStepOp = OperationType.GET;
      activeStepPath = `${INV_COLLECTIONS.models}/${existingModel.id}`;
      const modelSnap = await tx.get(modelRef);
      if (!modelSnap.exists()) {
        throw new Error('الموديل غير موجود في قاعدة البيانات');
      }

      const skuChanged = nextSkuNorm !== existingModel.skuNormalized;
      const oldSkuDocId = makeSkuDocId(ownerId, existingModel.skuNormalized);
      const newSkuDocId = makeSkuDocId(ownerId, nextSkuNorm);
      const oldSkuRef = invDoc('skus', oldSkuDocId);
      const newSkuRef = invDoc('skus', newSkuDocId);

      let oldSkuExistsOwned = false;
      if (skuChanged) {
        activeStepPath = `${INV_COLLECTIONS.skus}/${newSkuDocId}`;
        const [newSkuSnap, oldSkuSnap] = await Promise.all([
          tx.get(newSkuRef),
          tx.get(oldSkuRef),
        ]);
        if (newSkuSnap.exists()) {
          throw new Error(`SKU موجود بالفعل: ${nextSku}`);
        }
        oldSkuExistsOwned = oldSkuSnap.exists();
      }

      const variantSnaps = await Promise.all(
        modelVariants.map((v) => tx.get(invDoc('variants', v.id)))
      );
      const verifiedVariantRefs = variantSnaps
        .filter((snap) => snap.exists())
        .map((snap) => snap.ref);

      // Phase 2: ALL writes
      activeStepOp = OperationType.WRITE;
      activeStepPath = `${INV_COLLECTIONS.models}/${existingModel.id}`;

      let nextImageId = existingModel.imageId || '';
      if (input.imageDataUrl === null) {
        nextImageId = '';
      } else if (typeof input.imageDataUrl === 'string' && input.imageDataUrl.startsWith('data:')) {
        nextImageId = generateInvId('img');
        createdImage = {
          id: nextImageId,
          ownerId,
          dataUrl: input.imageDataUrl,
          kind: 'model',
        };
        tx.set(invDoc('images', nextImageId), {
          ...createdImage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (skuChanged) {
        if (oldSkuExistsOwned) {
          tx.delete(oldSkuRef);
        }
        tx.set(newSkuRef, {
          id: newSkuDocId,
          skuNormalized: nextSkuNorm,
          ownerId,
          modelId: existingModel.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const searchText = buildModelSearchText({
        sku: nextSku,
        name: nextName,
        brand: nextBrand,
        size: nextSize,
        categoryName: category?.name,
        categoryNameAr: category?.nameAr,
        notes: nextNotes,
      });

      tx.update(modelRef, {
        sku: nextSku,
        skuNormalized: nextSkuNorm,
        name: nextName,
        brand: nextBrand,
        categoryId: nextCategoryId,
        size: nextSize,
        notes: nextNotes,
        attributesText: nextAttributes,
        imageId: nextImageId,
        variantCount: Math.min(500, Math.max(verifiedVariantRefs.length, modelVariants.length)),
        searchText,
        updatedAt: serverTimestamp(),
      });

      for (const vRef of verifiedVariantRefs) {
        tx.update(vRef, {
          sku: nextSku,
          modelName: nextName,
          brand: nextBrand,
          categoryId: nextCategoryId,
          size: nextSize,
          updatedAt: serverTimestamp(),
        });
      }
    });
    return createdImage;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('SKU') ||
        error.message.includes('حجم صورة') ||
        error.message.includes('الموديل') ||
        error.message.includes('التصنيف'))
    ) {
      throw error;
    }
    handleFirestoreWriteError(error, activeStepOp, activeStepPath);
  }
}

export async function saveBackupMetadataInFirestore(record: InvBackupRecord): Promise<void> {
  try {
    await setDoc(invDoc('backups', record.id), {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.backups);
  }
}

export async function saveInvSettingsInFirestore(
  settings: InvSettings,
  existsOnServer?: boolean | null,
  settingsDocId?: string
): Promise<void> {
  const effectiveDocId = settingsDocId || settings.ownerId;
  const ref = invDoc('settings', effectiveDocId);
  const normalized = normalizeInvSettings(settings, settings);
  const updatePayload = {
    defaultLowStockThreshold: normalized.defaultLowStockThreshold,
    labelPreset: normalized.labelPreset,
    labelWidthMm: normalized.labelWidthMm,
    labelHeightMm: normalized.labelHeightMm,
    language: normalized.language,
    activeBranchId: normalized.activeBranchId || DEFAULT_MAIN_BRANCH_ID,
    updatedAt: serverTimestamp(),
  };
  const createPayload = {
    ownerId: effectiveDocId,
    ...updatePayload,
    createdAt: serverTimestamp(),
  };
  const writePayload = async (payloadToUpdate: typeof updatePayload, payloadToCreate: typeof createPayload) => {
    if (existsOnServer === true) {
      try {
        await updateDoc(ref, payloadToUpdate);
        return;
      } catch (updateErr) {
        const code = String((updateErr as { code?: unknown })?.code ?? '').toLowerCase();
        if (code !== 'not-found' && !code.endsWith('/not-found')) {
          throw updateErr;
        }
      }
      await setDoc(ref, payloadToCreate);
      return;
    }
    if (existsOnServer === false) {
      await setDoc(ref, payloadToCreate);
      return;
    }
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payloadToUpdate);
    } else {
      await setDoc(ref, payloadToCreate);
    }
  };
  try {
    try {
      await writePayload(updatePayload, createPayload);
    } catch (firstErr) {
      const code = String((firstErr as { code?: unknown })?.code ?? '').toLowerCase();
      if (
        normalized.labelPreset === 'thermal_40x26' &&
        (code === 'permission-denied' || code.endsWith('/permission-denied'))
      ) {
        await writePayload(
          { ...updatePayload, labelPreset: 'custom' },
          { ...createPayload, labelPreset: 'custom' }
        );
        return;
      }
      throw firstErr;
    }
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.settings);
  }
}

export async function permanentlyDeleteVariantInFirestore(
  variant: InvVariant,
  branchStockIds: string[] = []
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(invDoc('variants', variant.id));
    batch.delete(invDoc('barcodes', makeBarcodeDocId(variant.ownerId, variant.barcode)));
    if (variant.imageId) {
      batch.delete(invDoc('images', variant.imageId));
    }
    for (const stockId of branchStockIds) {
      batch.delete(invDoc('branchStock', stockId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.DELETE, INV_COLLECTIONS.variants);
  }
}

export async function permanentlyDeleteCategoryInFirestore(categoryId: string): Promise<void> {
  try {
    await deleteDoc(invDoc('categories', categoryId));
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.DELETE, INV_COLLECTIONS.categories);
  }
}

export async function addVariantToModelTx(params: {
  ownerId: string;
  model: InvModel;
  colorName: string;
  qty: number;
  price: number;
  barcode?: string;
  lowStockThreshold: number;
  imageDataUrl?: string;
  branchId?: string;
  branchName?: string;
  source: InvSource;
  existingBarcodes: Set<string>;
}): Promise<{ variant: InvVariant; image?: InvImage; movement?: InvMovement }> {
  const { ownerId, model, colorName, source, existingBarcodes } = params;
  if (params.imageDataUrl && params.imageDataUrl.length > 198_000) {
    throw new Error('حجم صورة اللون كبير جداً بعد الضغط، يرجى اختيار صورة أصغر');
  }
  const variantId = generateInvId('var');
  const vImageId = params.imageDataUrl ? generateInvId('img') : '';
  const counterId = makeBarcodeCounterId(ownerId);
  const nowMs = Date.now();
  const qty = Math.min(1_000_000, Math.max(0, Math.trunc(Number(params.qty) || 0)));
  const rawPrice = Number(params.price);
  const price = Math.min(10_000_000, Math.max(0, Number.isFinite(rawPrice) ? rawPrice : 0));
  const lowStockThreshold = Math.min(
    100_000,
    Math.max(0, Math.trunc(Number(params.lowStockThreshold) || 0))
  );
  const targetBranchId = (
    params.branchId && params.branchId !== 'all' ? params.branchId : DEFAULT_MAIN_BRANCH_ID
  ).slice(0, 56);
  const targetBranchName = (
    params.branchName || (targetBranchId === DEFAULT_MAIN_BRANCH_ID ? DEFAULT_INV_BRANCH.nameAr : '')
  )
    .trim()
    .slice(0, 80);

  let createdVariant!: InvVariant;
  let createdImage: InvImage | undefined;
  let createdMovement: InvMovement | undefined;
  let activeStepOp: OperationType = OperationType.WRITE;
  let activeStepPath: string = `${INV_COLLECTIONS.variants}/${variantId}`;

  try {
    await runTransaction(db, async (tx) => {
      const modRef = invDoc('models', model.id);
      activeStepOp = OperationType.GET;
      activeStepPath = `${INV_COLLECTIONS.models}/${model.id}`;
      const modSnap = await tx.get(modRef);
      if (!modSnap.exists()) throw new Error('الموديل غير موجود');
      const liveMod = modSnap.data() as InvModel;

      const counterRef = invDoc('counters', counterId);
      activeStepPath = `${INV_COLLECTIONS.counters}/${counterId}`;
      const counterSnap = await tx.get(counterRef);
      const startCounter = counterSnap.exists()
        ? Math.max(1, Number(counterSnap.data().next) || 1)
        : 1;

      const cleanReq = params.barcode ? sanitizeBarcodeValue(params.barcode) : '';
      if (cleanReq) {
        const bDocId = makeBarcodeDocId(ownerId, cleanReq);
        activeStepPath = `${INV_COLLECTIONS.barcodes}/${bDocId}`;
        const bSnap = await tx.get(invDoc('barcodes', bDocId));
        if (bSnap.exists()) {
          throw new Error(`الباركود مسجل مسبقاً: ${cleanReq}`);
        }
      }

      const { codes, nextCounter } = allocateUniqueBarcodes({
        count: 1,
        existingBarcodes,
        startCounter,
        requestedCodes: [params.barcode],
      });

      let barcode = codes[0];
      let bDocId = makeBarcodeDocId(ownerId, barcode);
      activeStepPath = `${INV_COLLECTIONS.barcodes}/${bDocId}`;
      let probe = await tx.get(invDoc('barcodes', bDocId));
      let cursor = nextCounter;
      let guard = 0;
      while (probe.exists() && guard < 25) {
        barcode = formatBarcodeFromCounter(cursor);
        cursor += 1;
        guard += 1;
        bDocId = makeBarcodeDocId(ownerId, barcode);
        activeStepPath = `${INV_COLLECTIONS.barcodes}/${bDocId}`;
        probe = await tx.get(invDoc('barcodes', bDocId));
      }
      if (probe.exists()) {
        throw new Error('تعذر توليد باركود فريد');
      }

      activeStepOp = OperationType.WRITE;
      activeStepPath = `${INV_COLLECTIONS.counters}/${counterId}`;
      const finalCounter = Math.max(nextCounter, cursor);
      if (counterSnap.exists()) {
        tx.update(counterRef, { next: finalCounter, updatedAt: serverTimestamp() });
      } else {
        tx.set(counterRef, {
          id: counterId,
          ownerId,
          next: finalCounter,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (vImageId && params.imageDataUrl) {
        activeStepPath = `${INV_COLLECTIONS.images}/${vImageId}`;
        createdImage = {
          id: vImageId,
          ownerId,
          dataUrl: params.imageDataUrl,
          kind: 'variant',
        };
        tx.set(invDoc('images', vImageId), {
          ...createdImage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const movId = generateInvId('mov');
      createdVariant = {
        id: variantId,
        ownerId,
        modelId: liveMod.id,
        colorName: colorName.trim().slice(0, 60),
        qty,
        price,
        barcode,
        lowStockThreshold,
        ...(vImageId ? { imageId: vImageId } : {}),
        status: 'active',
        lastMovementId: qty > 0 ? movId : '',
        sku: liveMod.sku,
        modelName: liveMod.name,
        brand: liveMod.brand,
        categoryId: liveMod.categoryId,
        size: liveMod.size,
      };

      activeStepPath = `${INV_COLLECTIONS.variants}/${variantId}`;
      tx.set(invDoc('variants', variantId), {
        ...createdVariant,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const targetStockId = makeBranchStockId(targetBranchId, variantId);
      activeStepPath = `${INV_COLLECTIONS.branchStock}/${targetStockId}`;
      tx.set(invDoc('branchStock', targetStockId), {
        id: targetStockId,
        ownerId,
        branchId: targetBranchId,
        variantId,
        modelId: liveMod.id,
        qty,
        lowStockThreshold,
        lastMovementId: qty > 0 ? movId : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const finalBarcodeDocId = makeBarcodeDocId(ownerId, barcode);
      activeStepPath = `${INV_COLLECTIONS.barcodes}/${finalBarcodeDocId}`;
      tx.set(invDoc('barcodes', finalBarcodeDocId), {
        barcode,
        ownerId,
        variantId,
        modelId: liveMod.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      activeStepPath = `${INV_COLLECTIONS.models}/${model.id}`;
      tx.update(modRef, {
        variantCount: Math.min(500, (liveMod.variantCount || 0) + 1),
        updatedAt: serverTimestamp(),
      });

      if (qty > 0) {
        activeStepPath = `${INV_COLLECTIONS.movements}/${movId}`;
        createdMovement = {
          id: movId,
          ownerId,
          type: 'opening',
          variantId,
          modelId: liveMod.id,
          modelName: liveMod.name.slice(0, 120),
          colorName: createdVariant.colorName,
          sku: liveMod.sku.slice(0, 64),
          barcode,
          qtyBefore: 0,
          qtyAfter: qty,
          delta: qty,
          reason: 'رصيد افتتاحي للون جديد',
          source,
          refType: 'manual',
          refId: variantId,
          branchId: targetBranchId,
          ...(targetBranchName ? { branchName: targetBranchName } : {}),
          createdAtMs: nowMs,
        };
        tx.set(invDoc('movements', movId), {
          ...createdMovement,
          createdAt: serverTimestamp(),
        });
      }

      activeStepOp = OperationType.WRITE;
      activeStepPath = `${INV_COLLECTIONS.variants}/${variantId}`;
    });

    return { variant: createdVariant, image: createdImage, movement: createdMovement };
  } catch (error) {
    if (error instanceof Error && (error.message.includes('الباركود') || error.message.includes('حجم صورة'))) {
      throw error;
    }
    handleFirestoreWriteError(error, activeStepOp, activeStepPath);
  }
}

export async function updateVariantInFirestore(params: {
  ownerId: string;
  existingVariant: InvVariant;
  colorName: string;
  price: number;
  lowStockThreshold: number;
  imageDataUrl?: string | null;
  branchStockIdsToUpdateThreshold?: string[];
}): Promise<InvImage | undefined> {
  const { ownerId, existingVariant, colorName, price, lowStockThreshold, imageDataUrl } = params;
  try {
    let nextImageId = existingVariant.imageId || '';
    let createdImage: InvImage | undefined;
    const batch = writeBatch(db);
    if (imageDataUrl === null) {
      nextImageId = '';
    } else if (typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:')) {
      nextImageId = generateInvId('img');
      createdImage = {
        id: nextImageId,
        ownerId,
        dataUrl: imageDataUrl,
        kind: 'variant',
      };
      batch.set(invDoc('images', nextImageId), {
        ...createdImage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const cleanThreshold = Math.max(0, Math.trunc(Number(lowStockThreshold) || 0));
    batch.update(invDoc('variants', existingVariant.id), {
      colorName: colorName.trim().slice(0, 60),
      price: Math.max(0, Number(price) || 0),
      lowStockThreshold: cleanThreshold,
      imageId: nextImageId,
      updatedAt: serverTimestamp(),
    });
    for (const stockId of params.branchStockIdsToUpdateThreshold || []) {
      batch.update(invDoc('branchStock', stockId), {
        lowStockThreshold: cleanThreshold,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return createdImage;
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.UPDATE, INV_COLLECTIONS.variants);
  }
}

export async function saveCategoryInFirestore(category: InvCategory): Promise<void> {
  try {
    const ref = invDoc('categories', category.id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: category.name,
        nameAr: category.nameAr,
        slug: category.slug,
        sortOrder: category.sortOrder,
        status: category.status,
        deletedAtMs: category.status === 'trashed' ? (category.deletedAtMs ?? Date.now()) : deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...category,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.WRITE, INV_COLLECTIONS.categories);
  }
}

export async function moveModelsCategoryInFirestore(params: {
  models: InvModel[];
  variants: InvVariant[];
  targetCategory: InvCategory;
}): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const m of params.models) {
      const searchText = buildModelSearchText({
        sku: m.sku,
        name: m.name,
        brand: m.brand,
        size: m.size,
        categoryName: params.targetCategory.name,
        categoryNameAr: params.targetCategory.nameAr,
        notes: m.notes,
      });
      batch.update(invDoc('models', m.id), {
        categoryId: params.targetCategory.id,
        searchText,
        updatedAt: serverTimestamp(),
      });
    }
    for (const v of params.variants) {
      batch.update(invDoc('variants', v.id), {
        categoryId: params.targetCategory.id,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    const firstModelId = params.models[0]?.id;
    handleFirestoreWriteError(
      error,
      OperationType.UPDATE,
      firstModelId ? `${INV_COLLECTIONS.models}/${firstModelId}` : INV_COLLECTIONS.models
    );
  }
}

export async function setModelTrashStatusInFirestore(params: {
  model: InvModel;
  variants: InvVariant[];
  status: 'active' | 'trashed';
}): Promise<void> {
  const deletedAtVal = params.status === 'trashed' ? Date.now() : deleteField();
  try {
    const batch = writeBatch(db);
    batch.update(invDoc('models', params.model.id), {
      status: params.status,
      deletedAtMs: deletedAtVal,
      updatedAt: serverTimestamp(),
    });
    for (const v of params.variants) {
      batch.update(invDoc('variants', v.id), {
        status: params.status,
        deletedAtMs: deletedAtVal,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreWriteError(
      error,
      OperationType.UPDATE,
      `${INV_COLLECTIONS.models}/${params.model.id}`
    );
  }
}

export async function setVariantTrashStatusInFirestore(params: {
  variant: InvVariant;
  status: 'active' | 'trashed';
}): Promise<void> {
  const deletedAtVal = params.status === 'trashed' ? Date.now() : deleteField();
  try {
    await updateDoc(invDoc('variants', params.variant.id), {
      status: params.status,
      deletedAtMs: deletedAtVal,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.UPDATE, INV_COLLECTIONS.variants);
  }
}

export async function permanentlyDeleteModelInFirestore(
  ownerId: string,
  model: InvModel,
  variants: InvVariant[],
  branchStockIds: string[] = []
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(invDoc('models', model.id));
    batch.delete(invDoc('skus', makeSkuDocId(ownerId, model.skuNormalized)));
    if (model.imageId) {
      batch.delete(invDoc('images', model.imageId));
    }
    for (const v of variants) {
      batch.delete(invDoc('variants', v.id));
      batch.delete(invDoc('barcodes', makeBarcodeDocId(ownerId, v.barcode)));
      if (v.imageId) {
        batch.delete(invDoc('images', v.imageId));
      }
    }
    for (const stockId of branchStockIds) {
      batch.delete(invDoc('branchStock', stockId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreWriteError(
      error,
      OperationType.DELETE,
      `${INV_COLLECTIONS.models}/${model.id}`
    );
  }
}

export async function createCountSessionInFirestore(session: InvCountSession): Promise<void> {
  try {
    await setDoc(invDoc('counts', session.id), {
      ...session,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.CREATE, INV_COLLECTIONS.counts);
  }
}

export async function cancelCountSessionInFirestore(sessionId: string): Promise<void> {
  try {
    await updateDoc(invDoc('counts', sessionId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreWriteError(error, OperationType.UPDATE, INV_COLLECTIONS.counts);
  }
}

