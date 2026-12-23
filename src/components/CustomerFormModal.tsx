import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animateGenieMenu } from './lensEffect';
import {
  AlertTriangle,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Crown,
  Gift,
  Glasses,
  Minus,
  Package,
  Phone,
  Plus,
  QrCode,
  Sparkles,
  Tag,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  CustomerRecord,
  FamilyGroup,
  FamilyRelationship,
  InvoiceGlassesItem,
  LensInventorySnapshot,
  PriceItem,
  RepairRecord,
  ShopSettings,
  USAGE_TYPE_LABELS,
  UsageType,
} from '../types/optics';
import { CustomerInput } from '../hooks/useOpticsStore';
import {
  DEFAULT_MAIN_BRANCH_ID,
  InvBranch,
  InvBranchStock,
  InvSaleLine,
  InvSaleLink,
  InvVariant,
} from '../inventory/types';
import { getBranchDisplayName, projectVariantsForBranch } from '../inventory/lib/branches';
import {
  findActiveVariantByBarcodeOrSku,
  normalizeBarcodeQuery,
} from '../inventory/lib/barcodeSaleLookup';
import { buildSaleLinesFromVariantSelection } from '../inventory/lib/saleIntegration';
import { BarcodePreviewCanvas } from '../inventory/components/BarcodePreviewCanvas';
import { BarcodeScannerModal } from '../inventory/components/BarcodeScannerModal';
import {
  calculateAutoTotal,
  calculateRemaining,
  createEmptyGlassesItem,
  formatArabicDateTime,
  summarizeGlassesItems,
} from '../utils/optics';
import {
  formatFamilyRelationshipLabel,
  getFamilyMembersWithStats,
  hasRxTupleValues,
} from '../utils/family';
import { validateFrameLinesAvailability } from '../utils/invoiceCompletion';
import { playOkSound, unlockOkSound } from '../utils/soundEffects';
import {
  calculateReferralDiscount,
  findReferrerByCode,
  suggestLensForPrescription,
  validateAndCheckPhoneDuplicate,
} from '../utils/shopFeatures';
import { mergeScannedLensTypeName, resolveScannedLensCode } from '../utils/lensQr';
import { EyeLensStatusBadge } from './EyeLensStatusBadge';

type LensScannerEye = 'R' | 'L';
interface LensScannerState {
  idx: number;
  nextEye: LensScannerEye;
  mode: 'sequence' | 'single';
  pairOverwrite?: boolean;
  rLabel?: string;
  lLabel?: string;
}

interface LensScannedMeta {
  rLabel?: string;
  lLabel?: string;
  autoLensName?: boolean;
}

interface GlassesDraftItem {
  id: string;
  frame: string;
  lens: string;
  framePrice: string;
  lensPrice: string;
  usageType: UsageType;
  rs: string;
  rc: string;
  ra: string;
  ls: string;
  lc: string;
  la: string;
  readingRs: string;
  readingRc: string;
  readingRa: string;
  readingLs: string;
  readingLc: string;
  readingLa: string;
  add: string;
  ipd: string;
  invVariantId?: string;
  invQty?: number;
}

function draftFromInvoiceItem(item: InvoiceGlassesItem): GlassesDraftItem {
  return {
    id: item.id,
    frame: item.frame || '',
    lens: item.lens || '',
    framePrice: item.framePrice > 0 ? String(item.framePrice) : '',
    lensPrice: item.lensPrice > 0 ? String(item.lensPrice) : '',
    usageType: item.usageType || '',
    rs: item.r[0] === '-' ? '' : item.r[0],
    rc: item.r[1] === '-' ? '' : item.r[1],
    ra: item.r[2] === '-' ? '' : item.r[2],
    ls: item.l[0] === '-' ? '' : item.l[0],
    lc: item.l[1] === '-' ? '' : item.l[1],
    la: item.l[2] === '-' ? '' : item.l[2],
    readingRs: item.readingR && item.readingR[0] !== '-' ? item.readingR[0] : '',
    readingRc: item.readingR && item.readingR[1] !== '-' ? item.readingR[1] : '',
    readingRa: item.readingR && item.readingR[2] !== '-' ? item.readingR[2] : '',
    readingLs: item.readingL && item.readingL[0] !== '-' ? item.readingL[0] : '',
    readingLc: item.readingL && item.readingL[1] !== '-' ? item.readingL[1] : '',
    readingLa: item.readingL && item.readingL[2] !== '-' ? item.readingL[2] : '',
    add: item.add || '',
    ipd: item.ipd || '',
    invVariantId: item.invVariantId,
    invQty: item.invVariantId ? Math.max(1, Math.trunc(Number(item.invQty) || 1)) : 0,
  };
}

function emptyDraft(usageType: UsageType = ''): GlassesDraftItem {
  const base = createEmptyGlassesItem(usageType);
  return draftFromInvoiceItem(base);
}

function sumDraftsTotal(drafts: GlassesDraftItem[], servicesTotal: number): number {
  const sumItems = drafts.reduce(
    (sum, d) => sum + calculateAutoTotal(d.framePrice, d.lensPrice),
    0
  );
  return Math.round((sumItems + Math.max(0, servicesTotal)) * 100) / 100;
}

interface CustomerFormModalProps {
  isOpen: boolean;
  editingCustomer: CustomerRecord | null;
  customerProfiles?: CustomerProfile[];
  families?: FamilyGroup[];
  allCustomers?: CustomerRecord[];
  repairs?: RepairRecord[];
  settings?: ShopSettings;
  preselectedProfile?: CustomerProfile | null;
  lensInventory: LensInventorySnapshot | null;
  priceItems: PriceItem[];
  inventoryVariants?: InvVariant[];
  branches?: InvBranch[];
  branchStock?: InvBranchStock[];
  defaultBranchId?: string;
  inventoryImages?: Map<string, string>;
  existingSaleLink?: InvSaleLink;
  initialInventoryVariant?: InvVariant | null;
  triggerEl?: HTMLElement | null;
  onOpenPriceList?: () => void;
  onOpenProfileModal?: (profileId: string) => void;
  onClose: () => void;
  onSave: (
    input: CustomerInput,
    inventoryLines?: InvSaleLine[],
    branchId?: string
  ) => void | Promise<void>;
  onToast: (msg: string) => void;
}

export const CustomerFormModal: React.FC<CustomerFormModalProps> = ({
  isOpen,
  editingCustomer,
  customerProfiles = [],
  families = [],
  allCustomers = [],
  repairs = [],
  settings,
  preselectedProfile = null,
  lensInventory,
  priceItems,
  inventoryVariants = [],
  branches = [],
  branchStock = [],
  defaultBranchId,
  inventoryImages,
  existingSaleLink,
  initialInventoryVariant,
  triggerEl = null,
  onOpenPriceList,
  onOpenProfileModal,
  onClose,
  onSave,
  onToast,
}) => {
  const activeBranches = useMemo(
    () =>
      branches
        .filter((b) => b.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [branches]
  );

  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [selectedFamilyId, setSelectedFamilyId] = useState<string>('');
  const [selectedFamilyRole, setSelectedFamilyRole] = useState<FamilyRelationship | ''>('');
  const [showFamilyMembersViewer, setShowFamilyMembersViewer] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [total, setTotal] = useState('');
  const [paid, setPaid] = useState('');
  const [photo, setPhoto] = useState('');
  const [birthday, setBirthday] = useState('');
  const [clockText, setClockText] = useState('');
  const [photoFromPriceList, setPhotoFromPriceList] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState(
    defaultBranchId || DEFAULT_MAIN_BRANCH_ID
  );
  const [scannerTargetIdx, setScannerTargetIdx] = useState<number | null>(null);
  const [lensScannerState, setLensScannerState] = useState<LensScannerState | null>(null);
  const [lensScannedMetaByIdx, setLensScannedMetaByIdx] = useState<Record<number, LensScannedMeta>>({});
  const [servicesExtraTotal, setServicesExtraTotal] = useState(0);
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [completeImmediately, setCompleteImmediately] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const [glassesDrafts, setGlassesDrafts] = useState<GlassesDraftItem[]>([emptyDraft()]);

  const branchProjectedVariants = useMemo(() => {
    if (activeBranches.length === 0) return inventoryVariants;
    return projectVariantsForBranch({
      variants: inventoryVariants,
      branchId: selectedBranchId || DEFAULT_MAIN_BRANCH_ID,
      branchStock,
    });
  }, [activeBranches.length, inventoryVariants, selectedBranchId, branchStock]);

  useEffect(() => {
    if (!isOpen) return;
    submittingRef.current = false;
    setIsSubmitting(false);
    setPhotoFromPriceList(false);
    setScannerTargetIdx(null);
    setLensScannerState(null);
    setLensScannedMetaByIdx({});
    setShowFamilyMembersViewer(false);
    setCompleteImmediately(false);
    setSelectedBranchId(
      existingSaleLink?.branchId ||
        defaultBranchId ||
        activeBranches[0]?.id ||
        DEFAULT_MAIN_BRANCH_ID
    );

    if (editingCustomer) {
      setSelectedProfileId(editingCustomer.customerProfileId || '');
      setSelectedFamilyId(editingCustomer.familyId || '');
      setSelectedFamilyRole(editingCustomer.familyRole || '');
      setName(editingCustomer.name);
      setPhone(editingCustomer.phone);
      setReferralCodeInput(editingCustomer.referredByCode || '');
      setTotal(String(editingCustomer.total));
      setPaid(String(editingCustomer.paid));
      setPhoto(editingCustomer.photo || '');
      setBirthday(editingCustomer.birthday || '');
      setClockText(formatArabicDateTime(editingCustomer.date));

      let initialDrafts: GlassesDraftItem[];
      if (editingCustomer.glassesItems && editingCustomer.glassesItems.length > 0) {
        initialDrafts = editingCustomer.glassesItems.map(draftFromInvoiceItem);
      } else {
        initialDrafts = [
          draftFromInvoiceItem({
            id: `gl_${editingCustomer.id}_0`,
            frame: editingCustomer.frame,
            lens: editingCustomer.lens,
            framePrice: editingCustomer.framePrice || 0,
            lensPrice: editingCustomer.lensPrice || 0,
            usageType: editingCustomer.usageType || '',
            r: editingCustomer.r,
            l: editingCustomer.l,
            readingR: editingCustomer.readingR || null,
            readingL: editingCustomer.readingL || null,
            add: editingCustomer.add || '',
            ipd: editingCustomer.ipd || '',
          }),
        ];
      }

      // Restore linked inventory variant & qty onto drafts when editing
      if (existingSaleLink && existingSaleLink.lines.length > 0) {
        const hasAnyDraftVariant = initialDrafts.some((d) => Boolean(d.invVariantId));
        if (!hasAnyDraftVariant) {
          initialDrafts[0] = {
            ...initialDrafts[0],
            invVariantId: existingSaleLink.lines[0].variantId,
            invQty: existingSaleLink.lines[0].qty,
          };
        } else {
          const lineQtyByVar = new Map<string, number>();
          existingSaleLink.lines.forEach((l) => {
            lineQtyByVar.set(l.variantId, (lineQtyByVar.get(l.variantId) || 0) + l.qty);
          });
          initialDrafts = initialDrafts.map((d) => {
            if (!d.invVariantId) return d;
            if (d.invQty && d.invQty > 0) return d;
            return {
              ...d,
              invQty: lineQtyByVar.get(d.invVariantId) || 1,
            };
          });
        }
      }

      setGlassesDrafts(initialDrafts);
      const draftsBaseSum = sumDraftsTotal(initialDrafts, 0);
      const preservedExtra = Math.max(
        0,
        Math.round(((Number(editingCustomer.total) || 0) - draftsBaseSum) * 100) / 100
      );
      setServicesExtraTotal(preservedExtra);
      return;
    }

    setServicesExtraTotal(0);
    setReferralCodeInput('');

    // Creating new invoice
    if (preselectedProfile) {
      setSelectedProfileId(preselectedProfile.id);
      setSelectedFamilyId(preselectedProfile.familyId || '');
      setSelectedFamilyRole(preselectedProfile.familyRole || '');
      setName(preselectedProfile.name);
      setPhone(preselectedProfile.phone || '');
      setBirthday(preselectedProfile.birthday || '');
      const rx = preselectedProfile.defaultRx;
      const firstDraft = emptyDraft(rx?.usageType || '');
      if (rx) {
        firstDraft.rs = rx.r[0] === '-' ? '' : rx.r[0];
        firstDraft.rc = rx.r[1] === '-' ? '' : rx.r[1];
        firstDraft.ra = rx.r[2] === '-' ? '' : rx.r[2];
        firstDraft.ls = rx.l[0] === '-' ? '' : rx.l[0];
        firstDraft.lc = rx.l[1] === '-' ? '' : rx.l[1];
        firstDraft.la = rx.l[2] === '-' ? '' : rx.l[2];
        firstDraft.readingRs = rx.readingR && rx.readingR[0] !== '-' ? rx.readingR[0] : '';
        firstDraft.readingRc = rx.readingR && rx.readingR[1] !== '-' ? rx.readingR[1] : '';
        firstDraft.readingRa = rx.readingR && rx.readingR[2] !== '-' ? rx.readingR[2] : '';
        firstDraft.readingLs = rx.readingL && rx.readingL[0] !== '-' ? rx.readingL[0] : '';
        firstDraft.readingLc = rx.readingL && rx.readingL[1] !== '-' ? rx.readingL[1] : '';
        firstDraft.readingLa = rx.readingL && rx.readingL[2] !== '-' ? rx.readingL[2] : '';
        firstDraft.add = rx.add || '';
        firstDraft.ipd = rx.ipd || '';
      }
      setGlassesDrafts([firstDraft]);
    } else {
      setSelectedProfileId('');
      setSelectedFamilyId('');
      setSelectedFamilyRole('');
      setName('');
      setPhone('');
      setBirthday('');
      if (initialInventoryVariant) {
        const preLabel = `${initialInventoryVariant.modelName} (${initialInventoryVariant.colorName})`.slice(0, 120);
        const prePrice = Number(initialInventoryVariant.price) || 0;
        const prePriceStr = prePrice > 0 ? String(Math.round(prePrice * 100) / 100) : '';
        const preImgUrl =
          initialInventoryVariant.imageId && inventoryImages
            ? inventoryImages.get(initialInventoryVariant.imageId) || ''
            : '';
        const draft = emptyDraft();
        draft.frame = preLabel;
        draft.framePrice = prePriceStr;
        draft.invVariantId = initialInventoryVariant.id;
        draft.invQty = 1;
        setGlassesDrafts([draft]);
        setTotal(prePriceStr);
        setPhoto(preImgUrl);
        setPhotoFromPriceList(Boolean(preImgUrl));
      } else {
        setGlassesDrafts([emptyDraft()]);
        setTotal('');
        setPhoto('');
      }
    }

    if (preselectedProfile) {
      setTotal('');
      setPhoto('');
    }
    setPaid('');

    const updateClock = () =>
      setClockText(
        new Date().toLocaleString('ar-EG', { dateStyle: 'full', timeStyle: 'medium' })
      );
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, editingCustomer, preselectedProfile, initialInventoryVariant]);

  const linkedFamily = useMemo(() => {
    const resolvedFamId =
      selectedFamilyId ||
      customerProfiles.find((p) => p.id === selectedProfileId)?.familyId ||
      '';
    if (resolvedFamId) {
      const found = families.find((f) => f.id === resolvedFamId);
      if (found) return found;
    }
    if (selectedProfileId) {
      return families.find((f) => f.members.some((m) => m.customerId === selectedProfileId)) || null;
    }
    return null;
  }, [selectedFamilyId, selectedProfileId, customerProfiles, families]);

  const linkedFamilyMembers = useMemo(() => {
    if (!linkedFamily) return [];
    return getFamilyMembersWithStats(linkedFamily, customerProfiles, allCustomers);
  }, [linkedFamily, customerProfiles, allCustomers]);

  const currentRoleInFamily = useMemo(() => {
    if (selectedFamilyRole) return selectedFamilyRole;
    if (linkedFamily && selectedProfileId) {
      return linkedFamily.members.find((m) => m.customerId === selectedProfileId)?.role || '';
    }
    return '';
  }, [selectedFamilyRole, linkedFamily, selectedProfileId]);

  const framePriceItems = useMemo(
    () => priceItems.filter((item) => item.category === 'frame'),
    [priceItems]
  );
  const lensPriceItems = useMemo(
    () => priceItems.filter((item) => item.category === 'lens'),
    [priceItems]
  );
  const servicePriceItems = useMemo(
    () => priceItems.filter((item) => item.category === 'service'),
    [priceItems]
  );

  const liveCompletionStockIssues = useMemo(() => {
    if (!completeImmediately && !editingCustomer?.delivered) return [] as string[];
    const builtItems: InvoiceGlassesItem[] = glassesDrafts.map((d) => {
      const showReading = d.usageType === 'distance_reading';
      const rTuple: [string, string, string] = [
        d.rs.trim() || '-',
        d.rc.trim() || '-',
        d.ra.trim() || '-',
      ];
      const lTuple: [string, string, string] = [
        d.ls.trim() || '-',
        d.lc.trim() || '-',
        d.la.trim() || '-',
      ];
      const readingRTuple: [string, string, string] | null = showReading
        ? [d.readingRs.trim() || '-', d.readingRc.trim() || '-', d.readingRa.trim() || '-']
        : null;
      const readingLTuple: [string, string, string] | null = showReading
        ? [d.readingLs.trim() || '-', d.readingLc.trim() || '-', d.readingLa.trim() || '-']
        : null;
      return {
        id: d.id,
        frame: d.frame.trim(),
        lens: d.lens.trim(),
        framePrice: Math.max(0, Number(d.framePrice) || 0),
        lensPrice: Math.max(0, Number(d.lensPrice) || 0),
        usageType: d.usageType,
        r: rTuple,
        l: lTuple,
        readingR: readingRTuple && hasRxTupleValues(readingRTuple) ? readingRTuple : null,
        readingL: readingLTuple && hasRxTupleValues(readingLTuple) ? readingLTuple : null,
        ...(d.invVariantId
          ? {
              invVariantId: d.invVariantId,
              invQty: Math.max(1, Math.trunc(Number(d.invQty) || 1)),
            }
          : {}),
      };
    });
    const summary = summarizeGlassesItems(builtItems);
    const previewCustomer: CustomerRecord = {
      id: editingCustomer?.id || 'preview_cust',
      name: name.trim() || 'عميل',
      phone: phone.trim(),
      frame: summary.frame,
      lens: summary.lens,
      framePrice: summary.framePrice,
      lensPrice: summary.lensPrice,
      total: Math.max(0, Number(total) || 0),
      paid: Math.max(0, Number(paid) || 0),
      photo,
      date: editingCustomer?.date || new Date().toISOString(),
      status: editingCustomer?.status ?? 0,
      hist: editingCustomer?.hist || [],
      delivered: Boolean(editingCustomer?.delivered),
      tok: editingCustomer?.tok || 'preview',
      pickupDate: editingCustomer?.pickupDate || '',
      r: summary.r,
      l: summary.l,
      readingR: summary.readingR,
      readingL: summary.readingL,
      glassesItems: builtItems,
      usageType: summary.usageType,
    };
    const issues: string[] = [];
    const frameCheck = validateFrameLinesAvailability({
      customer: previewCustomer,
      variants: inventoryVariants,
      branchStock,
      branchId: selectedBranchId,
      branches,
      existingSaleLink,
    });
    if (!frameCheck.ok && frameCheck.shortageMessage) {
      issues.push(frameCheck.shortageMessage);
    }
    return issues;
  }, [
    completeImmediately,
    editingCustomer,
    glassesDrafts,
    name,
    phone,
    total,
    paid,
    inventoryVariants,
    branchStock,
    selectedBranchId,
    branches,
    existingSaleLink,
  ]);

  const [isClosing, setIsClosing] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<Animation | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const handleRequestClose = useCallback(() => {
    if (!isOpen || isClosing) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      onClose();
      return;
    }
    const dialogEl = dialogRef.current;
    if (!dialogEl) {
      onClose();
      return;
    }
    setIsClosing(true);
    animRef.current?.cancel();
    animRef.current = null;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const finishClose = () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setIsClosing(false);
      onClose();
    };
    const anim = animateGenieMenu(dialogEl, triggerEl ?? null, 'close', {
      durationMs: 860,
      expressive: true,
      silky: true,
    });
    if (anim) {
      animRef.current = anim;
      anim.onfinish = () => {
        if (animRef.current === anim) animRef.current = null;
        finishClose();
      };
      closeTimerRef.current = window.setTimeout(finishClose, 930);
    } else {
      finishClose();
    }
  }, [isOpen, isClosing, onClose, triggerEl]);

  useLayoutEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosing(false);
    animRef.current?.cancel();
    const anim = animateGenieMenu(dialogRef.current, triggerEl ?? null, 'open', {
      durationMs: 960,
      expressive: true,
      silky: true,
    });
    animRef.current = anim;
    if (anim) {
      anim.onfinish = () => {
        if (animRef.current === anim) animRef.current = null;
      };
    }
  }, [isOpen, triggerEl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (scannerTargetIdx !== null || lensScannerState !== null) {
          setScannerTargetIdx(null);
          setLensScannerState(null);
          return;
        }
        handleRequestClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, scannerTargetIdx, lensScannerState, handleRequestClose]);

  useEffect(() => {
    return () => {
      animRef.current?.cancel();
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || editingCustomer) return;
    const raf = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, editingCustomer]);

  const phoneCheck = useMemo(() => {
    if (settings?.phoneValidationEnabled === false || !phone.trim()) return null;
    return validateAndCheckPhoneDuplicate({
      phone,
      customers: allCustomers,
      profiles: customerProfiles,
      repairs,
      excludeCustomerId: editingCustomer?.id,
    });
  }, [
    settings?.phoneValidationEnabled,
    phone,
    allCustomers,
    customerProfiles,
    repairs,
    editingCustomer?.id,
  ]);

  const referralLookup = useMemo(() => {
    if (settings?.referralEnabled === false || !referralCodeInput.trim()) {
      return { match: null, isSelfReferral: false };
    }
    return findReferrerByCode({
      codeInput: referralCodeInput,
      customers: allCustomers,
      profiles: customerProfiles,
      excludeCustomerId: editingCustomer?.id,
      excludeProfileId: selectedProfileId || editingCustomer?.customerProfileId,
      excludePhone: phone,
    });
  }, [
    settings?.referralEnabled,
    referralCodeInput,
    allCustomers,
    customerProfiles,
    editingCustomer?.id,
    editingCustomer?.customerProfileId,
    selectedProfileId,
    phone,
  ]);
  const referralMatch = referralLookup.match;

  if (!isOpen && !isClosing) return null;

  const grossDraftsTotal = sumDraftsTotal(glassesDrafts, servicesExtraTotal);
  const activeReferralDiscount = referralMatch
    ? calculateReferralDiscount({
        subtotal: grossDraftsTotal,
        settings,
      })
    : 0;

  const rest = calculateRemaining(Number(total) || 0, Number(paid) || 0);

  const syncTotalFromDrafts = (
    nextDrafts: GlassesDraftItem[],
    extraServices = servicesExtraTotal,
    discountOverride = activeReferralDiscount
  ) => {
    const hasAnyPrice =
      extraServices > 0 ||
      nextDrafts.some((d) => d.framePrice.trim() !== '' || d.lensPrice.trim() !== '');
    if (!hasAnyPrice) {
      setTotal('');
    } else {
      const gross = sumDraftsTotal(nextDrafts, extraServices);
      setTotal(String(Math.max(0, Math.round((gross - Math.max(0, discountOverride)) * 100) / 100)));
    }
  };

  const updateDraftAt = (index: number, patch: Partial<GlassesDraftItem>) => {
    setGlassesDrafts((prev) => {
      const next = prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
      if ('framePrice' in patch || 'lensPrice' in patch) {
        syncTotalFromDrafts(next);
      }
      return next;
    });
  };

  const handleSelectExistingProfile = (profileId: string) => {
    setSelectedProfileId(profileId);
    setShowFamilyMembersViewer(false);
    if (!profileId) {
      setSelectedFamilyId('');
      setSelectedFamilyRole('');
      setName('');
      setPhone('');
      setBirthday('');
      return;
    }
    const found = customerProfiles.find((p) => p.id === profileId);
    if (!found) return;
    setName(found.name);
    setPhone(found.phone || '');
    setBirthday(found.birthday || '');
    setSelectedFamilyId(found.familyId || '');
    setSelectedFamilyRole(found.familyRole || '');
    if (found.defaultRx) {
      const rx = found.defaultRx;
      setGlassesDrafts((prev) => {
        const first = { ...prev[0] };
        first.usageType = rx.usageType || first.usageType;
        first.rs = rx.r[0] === '-' ? '' : rx.r[0];
        first.rc = rx.r[1] === '-' ? '' : rx.r[1];
        first.ra = rx.r[2] === '-' ? '' : rx.r[2];
        first.ls = rx.l[0] === '-' ? '' : rx.l[0];
        first.lc = rx.l[1] === '-' ? '' : rx.l[1];
        first.la = rx.l[2] === '-' ? '' : rx.l[2];
        first.readingRs = rx.readingR && rx.readingR[0] !== '-' ? rx.readingR[0] : '';
        first.readingRc = rx.readingR && rx.readingR[1] !== '-' ? rx.readingR[1] : '';
        first.readingRa = rx.readingR && rx.readingR[2] !== '-' ? rx.readingR[2] : '';
        first.readingLs = rx.readingL && rx.readingL[0] !== '-' ? rx.readingL[0] : '';
        first.readingLc = rx.readingL && rx.readingL[1] !== '-' ? rx.readingL[1] : '';
        first.readingLa = rx.readingL && rx.readingL[2] !== '-' ? rx.readingL[2] : '';
        first.add = rx.add || '';
        first.ipd = rx.ipd || '';
        return [first, ...prev.slice(1)];
      });
    }
  };


  const handlePickFrameFromPriceList = (idx: number, priceId: string) => {
    const picked = framePriceItems.find((item) => item.id === priceId);
    if (!picked) return;
    const nextPriceStr = String(picked.price);
    updateDraftAt(idx, {
      frame: picked.name,
      framePrice: nextPriceStr,
      invVariantId: undefined,
      invQty: 0,
    });
    if (picked.photo && idx === 0 && (!photo || photoFromPriceList)) {
      setPhoto(picked.photo);
      setPhotoFromPriceList(true);
      onToast('تم تحديد سعر الشمبر وصورته تلقائياً من قائمة الأسعار');
    } else {
      onToast('تم تحديد سعر الشمبر من قائمة الأسعار');
    }
  };

  const handleFrameNameChange = (idx: number, nextName: string) => {
    const normalized = nextName.trim().toLowerCase();
    const matched = normalized
      ? framePriceItems.find((item) => item.name.trim().toLowerCase() === normalized)
      : undefined;
    if (matched) {
      const nextPatch: Partial<GlassesDraftItem> = { frame: nextName };
      if (!glassesDrafts[idx]?.framePrice.trim()) {
        nextPatch.framePrice = String(matched.price);
      }
      updateDraftAt(idx, nextPatch);
      if (idx === 0 && matched.photo && (!photo || photoFromPriceList)) {
        setPhoto(matched.photo);
        setPhotoFromPriceList(true);
      }
    } else {
      updateDraftAt(idx, { frame: nextName });
    }
  };

  const handlePickLensFromPriceList = (idx: number, priceId: string) => {
    const picked = lensPriceItems.find((item) => item.id === priceId);
    if (!picked) return;
    updateDraftAt(idx, { lens: picked.name, lensPrice: String(picked.price) });
  };

  const handlePickServiceFromPriceList = (priceId: string) => {
    const picked = servicePriceItems.find((item) => item.id === priceId);
    if (!picked) return;
    const nextExtra = Math.round((servicesExtraTotal + picked.price) * 100) / 100;
    setServicesExtraTotal(nextExtra);
    setGlassesDrafts((prev) => {
      const first = prev[0];
      if (!first) return prev;
      const curLens = first.lens.trim();
      const nextLensText = curLens
        ? curLens.includes(picked.name)
          ? curLens
          : `${curLens} + ${picked.name}`.slice(0, 120)
        : picked.name;
      const next = [{ ...first, lens: nextLensText }, ...prev.slice(1)];
      syncTotalFromDrafts(next, nextExtra);
      return next;
    });
    onToast(`تمت إضافة «${picked.name}» (${picked.price} ج.م)`);
  };

  const getMaxAllowedQtyForVariant = (variantId: string): number => {
    const projected = branchProjectedVariants.find((v) => v.id === variantId);
    const branchQty = projected
      ? Math.max(0, Math.trunc(projected.qty))
      : Math.max(0, Math.trunc(inventoryVariants.find((v) => v.id === variantId)?.qty ?? 0));
    const sameDeductedBranch =
      existingSaleLink?.state === 'deducted' &&
      (existingSaleLink.branchId || DEFAULT_MAIN_BRANCH_ID) ===
        (selectedBranchId || DEFAULT_MAIN_BRANCH_ID);
    const alreadyDeducted = sameDeductedBranch
      ? existingSaleLink.lines
          .filter((l) => l.variantId === variantId)
          .reduce((sum, l) => sum + Math.max(0, Math.trunc(l.qty)), 0)
      : 0;
    return branchQty + alreadyDeducted;
  };

  const getSelectedQtyAcrossDrafts = (variantId: string, excludeIdx?: number): number =>
    glassesDrafts.reduce((sum, d, i) => {
      if (i === excludeIdx || d.invVariantId !== variantId) return sum;
      return sum + Math.max(1, Math.trunc(Number(d.invQty) || 1));
    }, 0);

  const handleAssignInventoryVariantToCard = (idx: number, variantId: string) => {
    if (!variantId) {
      updateDraftAt(idx, { invVariantId: undefined, invQty: 0 });
      return;
    }
    const v =
      branchProjectedVariants.find((item) => item.id === variantId) ||
      inventoryVariants.find((item) => item.id === variantId);
    if (!v) return;

    const currentDraft = glassesDrafts[idx];
    const desiredQty =
      currentDraft?.invVariantId === v.id
        ? Math.max(1, Math.trunc(Number(currentDraft.invQty) || 1)) + 1
        : 1;
    const otherQty = getSelectedQtyAcrossDrafts(v.id, idx);
    const maxAllowed = getMaxAllowedQtyForVariant(v.id);

    if (otherQty + desiredQty > maxAllowed) {
      onToast(
        `الرصيد غير كافٍ للشمبر ${v.modelName} (${v.colorName}): المتاح ${Math.max(0, maxAllowed - otherQty)}`
      );
      return;
    }

    const label = `${v.modelName} (${v.colorName})${desiredQty > 1 ? ` ×${desiredQty}` : ''}`.slice(0, 120);
    const priceVal = Math.round((Number(v.price) || 0) * desiredQty * 100) / 100;

    updateDraftAt(idx, {
      invVariantId: v.id,
      invQty: desiredQty,
      frame: label,
      ...(priceVal > 0 ? { framePrice: String(priceVal) } : {}),
    });

    const imgUrl = v.imageId && inventoryImages ? inventoryImages.get(v.imageId) : undefined;
    if (imgUrl && (!photo || photoFromPriceList)) {
      setPhoto(imgUrl);
      setPhotoFromPriceList(true);
    }
    onToast(`تم ربط الشمبر من المخزون لنظارة #${idx + 1}: ${v.modelName} (${v.colorName})`);
  };

  const handleAdjustDraftInventoryQty = (idx: number, nextQty: number) => {
    const draft = glassesDrafts[idx];
    if (!draft?.invVariantId) return;
    const v =
      branchProjectedVariants.find((item) => item.id === draft.invVariantId) ||
      inventoryVariants.find((item) => item.id === draft.invVariantId);
    if (!v) return;

    if (nextQty <= 0) {
      updateDraftAt(idx, { invVariantId: undefined, invQty: 0 });
      return;
    }

    const otherQty = getSelectedQtyAcrossDrafts(v.id, idx);
    const maxAllowed = getMaxAllowedQtyForVariant(v.id);
    if (otherQty + nextQty > maxAllowed) {
      onToast(
        `لا يمكن تجاوز الرصيد المتاح للشمبر ${v.modelName} (${v.colorName}): الحد الأقصى المتاح ${Math.max(0, maxAllowed - otherQty)}`
      );
      return;
    }

    const label = `${v.modelName} (${v.colorName})${nextQty > 1 ? ` ×${nextQty}` : ''}`.slice(0, 120);
    const priceVal = Math.round((Number(v.price) || 0) * nextQty * 100) / 100;
    updateDraftAt(idx, {
      invQty: nextQty,
      frame: label,
      ...(priceVal > 0 ? { framePrice: String(priceVal) } : {}),
    });
  };

  const handleInventoryBarcodeDetected = (code: string) => {
    const targetIdx = scannerTargetIdx ?? 0;
    setScannerTargetIdx(null);
    const clean = normalizeBarcodeQuery(code);
    const matched =
      findActiveVariantByBarcodeOrSku(code, branchProjectedVariants) ||
      branchProjectedVariants.find((v) => v.id.toUpperCase() === clean) ||
      null;
    if (!matched) {
      onToast(`لا يوجد شمبر نشط في المخزون بكود QR هذا: ${clean || code.trim()}`);
      return;
    }
    playOkSound();
    handleAssignInventoryVariantToCard(targetIdx, matched.id);
  };

  const isLensEyeFilled = (
    draft: GlassesDraftItem | undefined,
    meta: LensScannedMeta | undefined,
    eye: LensScannerEye
  ) => {
    if (!draft) return false;
    return eye === 'R'
      ? Boolean(meta?.rLabel || draft.rs.trim() || draft.rc.trim())
      : Boolean(meta?.lLabel || draft.ls.trim() || draft.lc.trim());
  };

  const findNextUnlinkedLensSlot = (
    afterIdx: number
  ): { idx: number; eye: LensScannerEye } | null => {
    for (let i = afterIdx + 1; i < glassesDrafts.length; i += 1) {
      const nextDraft = glassesDrafts[i];
      const nextMeta = lensScannedMetaByIdx[i];
      if (!isLensEyeFilled(nextDraft, nextMeta, 'R')) {
        return { idx: i, eye: 'R' };
      }
      if (!isLensEyeFilled(nextDraft, nextMeta, 'L')) {
        return { idx: i, eye: 'L' };
      }
    }
    return null;
  };

  const openLensQrScanner = (idx: number, eye?: LensScannerEye) => {
    setScannerTargetIdx(null);
    const meta = lensScannedMetaByIdx[idx];
    const draft = glassesDrafts[idx];
    const rFilled = isLensEyeFilled(draft, meta, 'R');
    const lFilled = isLensEyeFilled(draft, meta, 'L');

    if (eye === 'R') {
      setLensScannerState({
        idx,
        nextEye: 'R',
        mode: lFilled ? 'single' : 'sequence',
        rLabel: meta?.rLabel,
        lLabel: meta?.lLabel,
      });
      return;
    }

    if (eye === 'L') {
      setLensScannerState({
        idx,
        nextEye: 'L',
        mode: rFilled ? 'single' : 'sequence',
        rLabel: meta?.rLabel,
        lLabel: meta?.lLabel,
      });
      return;
    }

    const startEye: LensScannerEye = rFilled && !lFilled ? 'L' : 'R';
    setLensScannerState({
      idx,
      nextEye: startEye,
      mode: 'sequence',
      pairOverwrite: rFilled && lFilled,
      rLabel: meta?.rLabel,
      lLabel: meta?.lLabel,
    });
  };

  const handleClearScannedLensEye = (idx: number, eye: LensScannerEye) => {
    if (eye === 'R') {
      updateDraftAt(idx, { rs: '', rc: '', ra: '' });
      setLensScannedMetaByIdx((prev) => ({
        ...prev,
        [idx]: { ...prev[idx], rLabel: undefined },
      }));
    } else {
      updateDraftAt(idx, { ls: '', lc: '', la: '' });
      setLensScannedMetaByIdx((prev) => ({
        ...prev,
        [idx]: { ...prev[idx], lLabel: undefined },
      }));
    }
  };

  const handleLensBarcodeDetected = (code: string) => {
    const active = lensScannerState;
    if (!active) return;

    const resolved = resolveScannedLensCode(code, lensInventory);
    if (!resolved) {
      onToast(`لم يتم التعرف على كود العدسة: ${code.trim().slice(0, 48)}`);
      return;
    }

    playOkSound();
    const targetDraft = glassesDrafts[active.idx];
    const currentMeta = lensScannedMetaByIdx[active.idx];
    const currentLens = targetDraft?.lens || '';
    const wasAuto = Boolean(currentMeta?.autoLensName) || !currentLens.trim();
    const nextLensName = mergeScannedLensTypeName(currentLens, resolved.sheetName, wasAuto);

    const eyePatch: Partial<GlassesDraftItem> =
      active.nextEye === 'R'
        ? {
            rs: resolved.sph,
            rc: resolved.cyl,
            ...(resolved.axis ? { ra: resolved.axis } : {}),
          }
        : {
            ls: resolved.sph,
            lc: resolved.cyl,
            ...(resolved.axis ? { la: resolved.axis } : {}),
          };

    if (nextLensName !== currentLens) {
      eyePatch.lens = nextLensName;
    }

    updateDraftAt(active.idx, eyePatch);
    setLensScannedMetaByIdx((prev) => ({
      ...prev,
      [active.idx]: {
        ...prev[active.idx],
        autoLensName: wasAuto,
        ...(active.nextEye === 'R'
          ? { rLabel: resolved.displayLabel }
          : { lLabel: resolved.displayLabel }),
      },
    }));

    if (active.mode === 'sequence') {
      const otherEye: LensScannerEye = active.nextEye === 'R' ? 'L' : 'R';
      const otherFilled = isLensEyeFilled(targetDraft, currentMeta, otherEye);
      const shouldAdvanceToOtherEye =
        !otherFilled || (Boolean(active.pairOverwrite) && active.nextEye === 'R');

      if (shouldAdvanceToOtherEye) {
        onToast(
          otherEye === 'L'
            ? `تمت إضافة العين اليمين (R): ${resolved.displayLabel} — امسح العين الشمال (L) الآن`
            : `تمت إضافة العين الشمال (L): ${resolved.displayLabel} — امسح العين اليمين (R) الآن`
        );
        setLensScannerState({
          ...active,
          nextEye: otherEye,
          pairOverwrite: false,
          ...(active.nextEye === 'R'
            ? { rLabel: resolved.displayLabel }
            : { lLabel: resolved.displayLabel }),
        });
        return;
      }

      const nextCard = findNextUnlinkedLensSlot(active.idx);
      if (nextCard) {
        const nextMeta = lensScannedMetaByIdx[nextCard.idx];
        onToast(
          `تمت إضافة ${active.nextEye === 'R' ? 'العين اليمين (R)' : 'العين الشمال (L)'}: ${resolved.displayLabel} — تم الانتقال تلقائياً إلى نظارة #${nextCard.idx + 1} (${nextCard.eye})`
        );
        setLensScannerState({
          idx: nextCard.idx,
          nextEye: nextCard.eye,
          mode: 'sequence',
          rLabel: nextMeta?.rLabel,
          lLabel: nextMeta?.lLabel,
        });
        return;
      }
    }

    onToast(
      `تمت إضافة ${active.nextEye === 'R' ? 'العين اليمين (R)' : 'العين الشمال (L)'}: ${resolved.displayLabel}`
    );
    setLensScannerState(null);
  };

  const handleCopyRightLensToLeft = () => {
    const active = lensScannerState;
    if (!active) return;
    const targetDraft = glassesDrafts[active.idx];
    if (!targetDraft) return;
    updateDraftAt(active.idx, {
      ls: targetDraft.rs,
      lc: targetDraft.rc,
      la: targetDraft.ra,
    });
    const rLabel = lensScannedMetaByIdx[active.idx]?.rLabel || active.rLabel;
    setLensScannedMetaByIdx((prev) => ({
      ...prev,
      [active.idx]: {
        ...prev[active.idx],
        lLabel: rLabel,
      },
    }));
    playOkSound();
    if (active.mode === 'sequence') {
      const nextCard = findNextUnlinkedLensSlot(active.idx);
      if (nextCard) {
        const nextMeta = lensScannedMetaByIdx[nextCard.idx];
        onToast(
          `تم نسخ عدسة اليمين (R) إلى الشمال (L) — تم الانتقال تلقائياً إلى نظارة #${nextCard.idx + 1} (${nextCard.eye})`
        );
        setLensScannerState({
          idx: nextCard.idx,
          nextEye: nextCard.eye,
          mode: 'sequence',
          rLabel: nextMeta?.rLabel,
          lLabel: nextMeta?.lLabel,
        });
        return;
      }
    }
    onToast('تم نسخ عدسة العين اليمين (R) إلى العين الشمال (L)');
    setLensScannerState(null);
  };

  const handleAddGlassesItem = () => {
    if (glassesDrafts.length >= 15) {
      onToast('الحد الأقصى 15 نظارة في الفاتورة الواحدة');
      return;
    }
    const nextIdx = glassesDrafts.length;
    setGlassesDrafts((prev) => [...prev, emptyDraft()]);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.requestAnimationFrame(() => {
        const el = dialogRef.current?.querySelector(`[data-testid="glasses-item-${nextIdx}"]`);
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'nearest',
          });
        }
      });
    }
  };

  const handleRemoveGlassesItem = (idx: number) => {
    if (glassesDrafts.length <= 1) return;
    setGlassesDrafts((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      syncTotalFromDrafts(next);
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      onToast('اكتب اسم العميل أولاً');
      return;
    }

    // Validate branch stock caps across all linked glasses cards before saving
    const qtyByVariant = new Map<string, number>();
    for (const d of glassesDrafts) {
      if (!d.invVariantId) continue;
      const q = Math.max(1, Math.trunc(Number(d.invQty) || 1));
      qtyByVariant.set(d.invVariantId, (qtyByVariant.get(d.invVariantId) || 0) + q);
    }

    const selections: Array<{ variant: InvVariant; qty: number }> = [];
    for (const [vid, reqQty] of qtyByVariant.entries()) {
      const v =
        branchProjectedVariants.find((item) => item.id === vid) ||
        inventoryVariants.find((item) => item.id === vid);
      if (!v) {
        onToast('أحد الشمبرات المرتبطة غير موجود في المخزون');
        return;
      }
      const maxAllowed = getMaxAllowedQtyForVariant(vid);
      if (reqQty > maxAllowed) {
        onToast(
          `الرصيد غير كافٍ للشمبر ${v.modelName} (${v.colorName}): المطلوب ${reqQty} والمتاح ${maxAllowed}`
        );
        return;
      }
      selections.push({ variant: v, qty: reqQty });
    }

    const builtItems: InvoiceGlassesItem[] = glassesDrafts.map((d) => {
      const showReading = d.usageType === 'distance_reading';
      const rTuple: [string, string, string] = [
        d.rs.trim() || '-',
        d.rc.trim() || '-',
        d.ra.trim() || '-',
      ];
      const lTuple: [string, string, string] = [
        d.ls.trim() || '-',
        d.lc.trim() || '-',
        d.la.trim() || '-',
      ];
      const readingRTuple: [string, string, string] | null = showReading
        ? [d.readingRs.trim() || '-', d.readingRc.trim() || '-', d.readingRa.trim() || '-']
        : null;
      const readingLTuple: [string, string, string] | null = showReading
        ? [d.readingLs.trim() || '-', d.readingLc.trim() || '-', d.readingLa.trim() || '-']
        : null;
      const hasReadR = readingRTuple && hasRxTupleValues(readingRTuple);
      const hasReadL = readingLTuple && hasRxTupleValues(readingLTuple);

      return {
        id: d.id,
        frame: d.frame.trim().slice(0, 120),
        lens: d.lens.trim().slice(0, 120),
        framePrice: Math.max(0, Number(d.framePrice) || 0),
        lensPrice: Math.max(0, Number(d.lensPrice) || 0),
        usageType: d.usageType,
        r: rTuple,
        l: lTuple,
        readingR: hasReadR ? readingRTuple : null,
        readingL: hasReadL ? readingLTuple : null,
        ...(d.add.trim() ? { add: d.add.trim().slice(0, 16) } : {}),
        ...(d.ipd.trim() ? { ipd: d.ipd.trim().slice(0, 16) } : {}),
        ...(d.invVariantId
          ? {
              invVariantId: d.invVariantId,
              invQty: Math.max(1, Math.trunc(Number(d.invQty) || 1)),
            }
          : {}),
      };
    });

    const summary = summarizeGlassesItems(builtItems);
    const totalLensWithServices =
      Math.round((summary.lensPrice + Math.max(0, servicesExtraTotal)) * 100) / 100;

    const saleLines =
      selections.length > 0 || Boolean(existingSaleLink)
        ? buildSaleLinesFromVariantSelection(selections)
        : undefined;

    const shouldValidateCompleteNow =
      Boolean(completeImmediately && !editingCustomer?.delivered) ||
      Boolean(editingCustomer?.delivered);

    if (shouldValidateCompleteNow) {
      const candidateForValidation: CustomerRecord = {
        id: editingCustomer?.id || 'pending_new',
        name: trimmedName,
        phone: phone.trim(),
        frame: summary.frame,
        lens: summary.lens,
        framePrice: summary.framePrice,
        lensPrice: totalLensWithServices,
        total: Math.max(0, Number(total) || 0),
        paid: Math.max(0, Number(paid) || 0),
        photo,
        date: editingCustomer?.date || new Date().toISOString(),
        status: editingCustomer?.status ?? 0,
        hist: editingCustomer?.hist || [],
        delivered: Boolean(editingCustomer?.delivered),
        tok: editingCustomer?.tok || 'pending',
        pickupDate: editingCustomer?.pickupDate || '',
        r: summary.r,
        l: summary.l,
        readingR: summary.readingR,
        readingL: summary.readingL,
        glassesItems: builtItems,
        usageType: summary.usageType,
      };
      const frameCheck = validateFrameLinesAvailability({
        customer: candidateForValidation,
        variants: inventoryVariants,
        branchStock,
        branchId: selectedBranchId,
        branches,
        explicitLines: saleLines,
        existingSaleLink,
      });
      if (!frameCheck.ok) {
        onToast(frameCheck.shortageMessage || 'رصيد الشمبر غير كافٍ لإتمام الفاتورة');
        return;
      }
    }

    unlockOkSound();
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onSave(
        {
          id: editingCustomer?.id,
          name: trimmedName,
          phone: phone.trim(),
          frame: summary.frame,
          lens: summary.lens,
          framePrice: summary.framePrice,
          lensPrice: totalLensWithServices,
          total: Math.max(0, Number(total) || 0),
          paid: Math.max(0, Number(paid) || 0),
          photo,
          r: summary.r,
          l: summary.l,
          readingR: summary.readingR,
          readingL: summary.readingL,
          glassesItems: builtItems,
          customerProfileId: selectedProfileId || editingCustomer?.customerProfileId,
          familyId: linkedFamily?.id || selectedFamilyId || editingCustomer?.familyId,
          familyRole: currentRoleInFamily || editingCustomer?.familyRole,
          add: summary.add,
          ipd: summary.ipd,
          birthday: birthday.trim(),
          usageType: summary.usageType,
          ...(editingCustomer?.trackingPin ? { trackingPin: editingCustomer.trackingPin } : {}),
          pickupDate: editingCustomer?.pickupDate || '',
          completeImmediately: Boolean(completeImmediately && !editingCustomer?.delivered),
          ...(referralMatch && referralCodeInput.trim()
            ? {
                referredByCode: referralMatch.code,
                referredByCustomerId: referralMatch.referrerCustomerId,
                referralDiscountApplied: activeReferralDiscount,
              }
            : editingCustomer?.referredByCode
            ? {
                referredByCode: editingCustomer.referredByCode,
                referredByCustomerId: editingCustomer.referredByCustomerId,
                referralDiscountApplied: editingCustomer.referralDiscountApplied || 0,
              }
            : {}),
        },
        saleLines,
        selectedBranchId
      );
      playOkSound();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleFormFocusCapture = (e: React.FocusEvent<HTMLFormElement>) => {
    const target = e.target;
    if (
      !(target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    if (target.type === 'checkbox' || target.type === 'radio' || target.type === 'file') {
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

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

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-modal-title"
        className={`lg-genie-backdrop lg-modal-backdrop lg-customer-modal-backdrop ${isClosing ? 'is-closing' : ''} fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-2.5 sm:p-4`}
        onClick={handleRequestClose}
      >
      <div
        ref={dialogRef}
        className={`lg-genie-dialog lg-modal-dialog lg-customer-modal-dialog ${isClosing ? 'is-closing pointer-events-none' : ''} w-full max-w-2xl max-h-[93vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Glasses className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <h2 id="customer-modal-title" className="text-lg font-extrabold truncate">
                {editingCustomer ? 'تعديل فاتورة العميل' : 'إنشاء فاتورة / عميل جديد'}
              </h2>
              <p className="text-xs opacity-90 flex items-center gap-1.5 mt-0.5 truncate">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>{clockText}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="إغلاق النافذة"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-white/20 hover:bg-white/30 text-white grid place-items-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onKeyDown={handleFormKeyDown}
          onFocusCapture={handleFormFocusCapture}
          className="lg-form-anim p-4 sm:p-5 space-y-4"
        >
          {/* Existing Individual Customer Picker (only for new invoice) */}
          {!editingCustomer && customerProfiles.length > 0 && (
            <div className="lg-field-card rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042]/65 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="invoice-existing-profile"
                  className="text-xs font-extrabold text-[#1b3042] dark:text-[#e8cf8b] flex items-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5 text-[#c9a24b]" />
                  <span>اختيار عميل مسجل (أو اتركه لعميل جديد)</span>
                </label>
                {selectedProfileId && (
                  <button
                    type="button"
                    onClick={() => handleSelectExistingProfile('')}
                    className="lg-reveal-inline text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] underline cursor-pointer"
                  >
                    عميل جديد
                  </button>
                )}
              </div>
              <select
                id="invoice-existing-profile"
                value={selectedProfileId}
                onChange={(e) => handleSelectExistingProfile(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-semibold focus:outline-none focus:border-[#c9a24b]"
              >
                <option value="">— عميل جديد غير مسجل —</option>
                {customerProfiles.map((p) => {
                  const fam = p.familyId ? families.find((f) => f.id === p.familyId) : null;
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.phone ? ` · ${p.phone}` : ''}
                      {fam ? ` (${fam.name})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Linked Family Info Card (stays strictly assigned to the selected individual) */}
          {linkedFamily && (
            <div className="lg-reveal lg-field-card rounded-2xl border border-[#c9a24b]/60 bg-[#fbf6ea] dark:bg-[#1a2936] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Users className="w-4 h-4 text-[#c9a24b] shrink-0" />
                    <span className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                      مرتبط بالعائلة: {linkedFamily.name}
                    </span>
                    {currentRoleInFamily && (
                      <span className="px-2 py-0.5 rounded-md bg-white dark:bg-[#0d1722] border border-[#c9a24b]/40 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                        {formatFamilyRelationshipLabel(currentRoleInFamily)}
                      </span>
                    )}
                    {linkedFamily.primaryCustomerId === selectedProfileId && (
                      <span className="px-2 py-0.5 rounded-md bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-[10px] font-bold inline-flex items-center gap-1">
                        <Crown className="w-3 h-3" />
                        <span>الأساسي</span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    هذه الفاتورة مسجّلة باسم <strong>{name || 'العميل المحدد'}</strong> فقط دون دمجها مع فواتير باقي أفراد العائلة.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowFamilyMembersViewer((v) => !v)}
                    className="min-h-[34px] px-3 rounded-xl bg-white dark:bg-[#0d1722] border border-[#c9a24b]/60 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer"
                  >
                    {showFamilyMembersViewer
                      ? 'إخفاء أفراد العائلة'
                      : `عرض أفراد العائلة (${linkedFamilyMembers.length})`}
                  </button>
                  {selectedProfileId && onOpenProfileModal && (
                    <button
                      type="button"
                      onClick={() => onOpenProfileModal(selectedProfileId)}
                      className="min-h-[34px] px-2.5 rounded-xl bg-[#1b3042] text-white text-[11px] font-bold cursor-pointer"
                    >
                      سجل العائلة
                    </button>
                  )}
                </div>
              </div>

              {showFamilyMembersViewer && (
                <div className="lg-reveal rounded-xl bg-white dark:bg-[#0d1722] border border-slate-200 dark:border-slate-700 p-2.5 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    أفراد العائلة الآخرون (للاطلاع فقط — الفاتورة تظل باسم العميل المختار):
                  </p>
                  <div className="lg-reveal-stagger grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {linkedFamilyMembers.map((m) => (
                      <div
                        key={m.profile.id}
                        className="rounded-lg border border-slate-100 dark:border-slate-800 px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                            {m.profile.name} ({m.roleLabel})
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 font-mono-num">
                            {m.profile.phone || 'بدون هاتف'} · {m.finances.invoiceCount} فاتورة
                          </div>
                        </div>
                        {m.isPrimary && (
                          <Crown className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Individual Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="cust-name"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mb-1"
              >
                <User className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>اسم العميل *</span>
              </label>
              <input
                ref={nameInputRef}
                id="cust-name"
                required
                enterKeyHint="next"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div>
              <label
                htmlFor="cust-phone"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mb-1"
              >
                <Phone className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>رقم الهاتف (لواتساب المتابعة)</span>
              </label>
              <input
                id="cust-phone"
                type="tel"
                inputMode="tel"
                enterKeyHint="next"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`w-full min-h-[42px] px-3 rounded-xl border bg-white dark:bg-[#0d1722] text-sm text-right font-mono-num focus:outline-none ${
                  phoneCheck && !phoneCheck.isFormatValid
                    ? 'border-rose-400 focus:border-rose-500'
                    : phoneCheck?.hasDuplicate
                    ? 'border-amber-400 focus:border-amber-500'
                    : 'border-slate-200 dark:border-slate-700 focus:border-[#c9a24b]'
                }`}
              />
              {phoneCheck && !phoneCheck.isFormatValid && (
                <p className="mt-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{phoneCheck.messageAr}</span>
                </p>
              )}
              {phoneCheck && phoneCheck.isFormatValid && !phoneCheck.hasDuplicate && (
                <p className="mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{phoneCheck.messageAr}</span>
                </p>
              )}
              {phoneCheck && phoneCheck.hasDuplicate && (
                <div className="mt-1 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {phoneCheck.duplicateMessageAr}
                  </span>
                  {phoneCheck.duplicates[0]?.profileId && onOpenProfileModal && (
                    <button
                      type="button"
                      onClick={() => onOpenProfileModal(phoneCheck.duplicates[0].profileId!)}
                      className="font-extrabold underline text-[#8f6c1e] dark:text-[#e8cf8b] cursor-pointer whitespace-nowrap"
                    >
                      فتح الملف
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Glasses Builder (supports 1 or multiple glasses & mixed usage types in one invoice) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#1b3042] dark:text-[#e8cf8b] flex items-center gap-1.5">
                <Glasses className="w-4 h-4 text-[#c9a24b]" />
                <span>النظارات والمقاسات ({glassesDrafts.length})</span>
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const firstUnlinked = glassesDrafts.findIndex((d) => !d.invVariantId);
                    setScannerTargetIdx(firstUnlinked >= 0 ? firstUnlinked : 0);
                  }}
                  aria-label="مسح باركود لربط شمبر من المخزون"
                  className="min-h-[36px] px-3 rounded-xl lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-[0.98]"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>مسح باركود</span>
                </button>
                <button
                  type="button"
                  onClick={handleAddGlassesItem}
                  className="min-h-[36px] px-3 rounded-xl bg-[#e3f2fb] dark:bg-[#1b3042] hover:border-[#c9a24b] border border-[#c9a24b]/40 text-xs font-bold text-[#1b3042] dark:text-[#e8cf8b] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#c9a24b]" />
                  <span>إضافة نظارة أخرى</span>
                </button>
              </div>
            </div>

            {glassesDrafts.map((item, idx) => {
              const itemSubtotal = calculateAutoTotal(item.framePrice, item.lensPrice);
              const showReadingRx = item.usageType === 'distance_reading';
              return (
                <div
                  key={item.id}
                  data-testid={`glasses-item-${idx}`}
                  className={`${idx > 0 ? 'lg-reveal ' : ''}lg-field-card rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722]/55 p-3.5 space-y-3.5`}
                >
                  {/* Glasses Header */}
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-extrabold">
                        نظارة #{idx + 1}
                      </span>
                      {item.usageType && (
                        <span className="lg-reveal-inline text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                          {USAGE_TYPE_LABELS[item.usageType]}
                        </span>
                      )}
                      {itemSubtotal > 0 && (
                        <span className="lg-reveal-inline text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                          · {itemSubtotal} ج.م
                        </span>
                      )}
                    </div>
                    {glassesDrafts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveGlassesItem(idx)}
                        className="lg-reveal-inline min-h-[30px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف النظارة</span>
                      </button>
                    )}
                  </div>

                  {/* Frame + Lens + Prices */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <div>
                        <label
                          htmlFor={idx === 0 ? 'cust-frame' : `cust-frame-${idx}`}
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                        >
                          نوع الشمبر
                        </label>
                        <input
                          id={idx === 0 ? 'cust-frame' : `cust-frame-${idx}`}
                          enterKeyHint="next"
                          list={framePriceItems.length > 0 ? 'saved-frames-datalist' : undefined}
                          value={item.frame}
                          onChange={(e) => handleFrameNameChange(idx, e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
                        />
                        {framePriceItems.length > 0 && (
                          <select
                            aria-label={`اختيار شمبر من قائمة الأسعار لنظارة ${idx + 1}`}
                            value=""
                            onChange={(e) => handlePickFrameFromPriceList(idx, e.target.value)}
                            className="mt-1.5 w-full min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#e3f2fb]/70 dark:bg-[#1b3042] text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] focus:outline-none focus:border-[#c9a24b]"
                          >
                            <option value="">— اختر شمبر من قائمة الأسعار —</option>
                            {framePriceItems.map((pi) => (
                              <option key={pi.id} value={pi.id}>
                                {pi.name} ({pi.price} ج.م){pi.photo ? ' · بصورة' : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={idx === 0 ? 'cust-frame-price' : `cust-frame-price-${idx}`}
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                        >
                          سعر الشمبر (جنيه)
                        </label>
                        <input
                          id={idx === 0 ? 'cust-frame-price' : `cust-frame-price-${idx}`}
                          type="number"
                          min="0"
                          step="any"
                          enterKeyHint="next"
                          value={item.framePrice}
                          onChange={(e) => updateDraftAt(idx, { framePrice: e.target.value })}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums focus:outline-none focus:border-[#c9a24b]"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div>
                        <label
                          htmlFor={idx === 0 ? 'cust-lens' : `cust-lens-${idx}`}
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                        >
                          نوع العدسات
                        </label>
                        <input
                          id={idx === 0 ? 'cust-lens' : `cust-lens-${idx}`}
                          enterKeyHint="next"
                          list="cust-lens-suggestions"
                          value={item.lens}
                          onChange={(e) => updateDraftAt(idx, { lens: e.target.value })}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
                        />
                        {idx === 0 && (
                          <datalist id="cust-lens-suggestions">
                            <option value="B.N" />
                            {lensInventory?.sheetOrder.map((sheetId) => {
                              const sheet = lensInventory.sheets[sheetId];
                              return sheet ? <option key={sheet.id} value={sheet.name} /> : null;
                            })}
                            {lensPriceItems.map((pi) => (
                              <option key={pi.id} value={pi.name} />
                            ))}
                          </datalist>
                        )}
                        {lensInventory && lensInventory.sheetOrder.some((id) => lensInventory.sheets[id]) && (
                          <select
                            aria-label={`اختيار نوع العدسة من المخزن لنظارة ${idx + 1}`}
                            value={
                              item.lens.trim().toUpperCase() === 'B.N'
                                ? 'B.N'
                                : lensInventory.sheetOrder.some((id) => lensInventory.sheets[id]?.name === item.lens)
                                ? item.lens
                                : ''
                            }
                            onChange={(e) => {
                              if (e.target.value === 'B.N') {
                                updateDraftAt(idx, { lens: 'B.N' });
                                return;
                              }
                              const selectedSheet = lensInventory.sheetOrder
                                .map((id) => lensInventory.sheets[id])
                                .find((sheet) => sheet?.name === e.target.value);
                              if (selectedSheet) updateDraftAt(idx, { lens: selectedSheet.name });
                            }}
                            className="mt-1.5 w-full min-h-[36px] px-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/20 text-xs font-semibold text-emerald-800 dark:text-emerald-200 focus:outline-none focus:border-emerald-500"
                          >
                            <option value="">— اختر نوع العدسة من صفحات المخزن —</option>
                            <option value="B.N">B.N (خصم تلقائي من استوك B-N)</option>
                            {lensInventory.sheetOrder.map((sheetId) => {
                              const sheet = lensInventory.sheets[sheetId];
                              if (!sheet) return null;
                              const available = Object.values(sheet.q).reduce((sum, qty) => sum + Math.max(0, Number(qty) || 0), 0);
                              return (
                                <option key={sheet.id} value={sheet.name}>
                                  {sheet.name} · {available} قطعة متاحة
                                </option>
                              );
                            })}
                          </select>
                        )}
                        {lensPriceItems.length > 0 && (
                          <select
                            aria-label={`اختيار سعر العدسات من قائمة الأسعار لنظارة ${idx + 1}`}
                            value=""
                            onChange={(e) => handlePickLensFromPriceList(idx, e.target.value)}
                            className="mt-1.5 w-full min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#e3f2fb]/70 dark:bg-[#1b3042] text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] focus:outline-none focus:border-[#c9a24b]"
                          >
                            <option value="">— اختيار سعر من قائمة الأسعار —</option>
                            {lensPriceItems.map((pi) => (
                              <option key={pi.id} value={pi.id}>
                                {pi.name} ({pi.price} ج.م)
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={idx === 0 ? 'cust-lens-price' : `cust-lens-price-${idx}`}
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                        >
                          سعر العدسات (جنيه)
                        </label>
                        <input
                          id={idx === 0 ? 'cust-lens-price' : `cust-lens-price-${idx}`}
                          type="number"
                          min="0"
                          step="any"
                          enterKeyHint="next"
                          value={item.lensPrice}
                          onChange={(e) => updateDraftAt(idx, { lensPrice: e.target.value })}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums focus:outline-none focus:border-[#c9a24b]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Smart Automatic Rx Lens Suggestion */}
                  {settings?.lensSuggestionEnabled !== false && (() => {
                    const suggestion = suggestLensForPrescription({
                      r: [item.rs || '-', item.rc || '-', item.ra || '-'],
                      l: [item.ls || '-', item.lc || '-', item.la || '-'],
                      usageType: item.usageType,
                      add: item.add,
                      priceItems,
                      lensInventory,
                    });
                    if (!suggestion.hasPrescription) return null;
                    return (
                      <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/75 dark:bg-sky-950/30 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="font-extrabold text-sky-900 dark:text-sky-200 flex items-center gap-1.5 flex-wrap">
                            <Sparkles className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
                            <span>مقترح العدسة: {suggestion.recommendedLabelAr}</span>
                            <span
                              dir="ltr"
                              className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-white/85 dark:bg-slate-900/60 border border-sky-200 dark:border-sky-800"
                            >
                              Index {suggestion.indexValue}
                            </span>
                            {suggestion.needsLabOrderCheck && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-bold">
                                معمل خاص / CYL عالي
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {suggestion.coatingAr} — {suggestion.reasonAr}
                            {suggestion.matchedSheetName ? ` · مخزن العدسات: ${suggestion.matchedSheetName}` : ''}
                            {suggestion.matchedPriceItem
                              ? ` · مطابقة السعر: ${suggestion.matchedPriceItem.name} (${suggestion.matchedPriceItem.price} ج.م)`
                              : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const suggestedLabel =
                              suggestion.matchedPriceItem?.name ||
                              suggestion.recommendedLabelAr;
                            updateDraftAt(idx, {
                              lens: suggestedLabel.slice(0, 120),
                              ...(suggestion.matchedPriceItem && !item.lensPrice.trim()
                                ? { lensPrice: String(suggestion.matchedPriceItem.price) }
                                : {}),
                            });
                            onToast(`تم تطبيق مقترح العدسة: ${suggestedLabel}`);
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#1b3042] hover:bg-[#15232f] text-[#e8cf8b] text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          تطبيق المقترح
                        </button>
                      </div>
                    );
                  })()}

                  {/* Per-Glasses Inventory Frame Linking (supports all glasses items in invoice) */}
                  <div className="lg-field-card rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1">
                        <Package className="w-3.5 h-3.5" />
                        <span>ربط شمبر من المخزون</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setScannerTargetIdx(idx)}
                        aria-label={`مسح باركود للنظارة ${idx + 1}`}
                        className="min-h-[32px] px-2.5 rounded-xl lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-[0.98] shrink-0"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>مسح QR</span>
                      </button>
                    </div>

                    {idx === 0 && activeBranches.length > 1 && (
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor="cust-inv-branch"
                          className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] whitespace-nowrap"
                        >
                          الفرع:
                        </label>
                        <select
                          id="cust-inv-branch"
                          aria-label="فرع الخصم من المخزون"
                          value={selectedBranchId}
                          onChange={(e) => setSelectedBranchId(e.target.value)}
                          className="flex-1 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-semibold"
                        >
                          {activeBranches.map((b) => (
                            <option key={b.id} value={b.id}>
                              [{b.code}] {getBranchDisplayName(b, 'ar')}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {idx === 0 && existingSaleLink?.state === 'deducted' && (
                      <p className="lg-reveal-inline text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        تم خصم المخزون عند التسليم ({existingSaleLink.lines.map((l) => `${l.modelName} ${l.colorName} ×${l.qty}`).join(' · ')}) — يمكنك التعديل وسيتم تسوية الفرق تلقائياً عند الحفظ.
                      </p>
                    )}
                    {idx === 0 && existingSaleLink?.state === 'shortfall' && (
                      <p className="lg-reveal-inline text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                        يوجد عجز مخزون سابق ({existingSaleLink.shortfallNote || 'عدّل الشمبر أو الكمية للمتابعة'}).
                      </p>
                    )}
                    {idx === 0 && existingSaleLink?.state === 'cancelled' && (
                      <p className="lg-reveal-inline text-[11px] font-semibold text-slate-500">
                        تم إلغاء ربط المخزون سابقاً — اختيار شمبر جديد سيعيد ربط الفاتورة.
                      </p>
                    )}

                    {item.invVariantId && (() => {
                      const linkedVar =
                        branchProjectedVariants.find((v) => v.id === item.invVariantId) ||
                        inventoryVariants.find((v) => v.id === item.invVariantId);
                      if (!linkedVar) return null;
                      const curQty = Math.max(1, Math.trunc(Number(item.invQty) || 1));
                      const maxForCard = Math.max(
                        0,
                        getMaxAllowedQtyForVariant(linkedVar.id) -
                          getSelectedQtyAcrossDrafts(linkedVar.id, idx)
                      );
                      return (
                        <div className="lg-reveal flex items-center justify-between gap-2 text-[11px] bg-white dark:bg-[#0d1722] rounded-lg px-2.5 py-2 border border-slate-200 dark:border-slate-700">
                          <div className="flex items-center gap-2 min-w-0">
                            {linkedVar.barcode && (
                              <BarcodePreviewCanvas
                                value={linkedVar.barcode}
                                height={40}
                                className="shrink-0 p-0.5"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-bold truncate">
                                {linkedVar.modelName} · {linkedVar.colorName}
                              </div>
                              <div className="text-slate-400 font-normal flex flex-wrap items-center gap-x-1.5">
                                {linkedVar.barcode && (
                                  <span dir="ltr" className="font-mono-num text-[#8f6c1e] dark:text-[#e8cf8b]">
                                    QR: {linkedVar.barcode}
                                  </span>
                                )}
                                <span>(الحد المتاح: {maxForCard})</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={`إنقاص كمية ${linkedVar.modelName} ${linkedVar.colorName}`}
                              onClick={() => handleAdjustDraftInventoryQty(idx, curQty - 1)}
                              className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 grid place-items-center cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-bold tabular-nums px-1.5">{curQty}</span>
                            <button
                              type="button"
                              aria-label={`زيادة كمية ${linkedVar.modelName} ${linkedVar.colorName}`}
                              disabled={curQty >= maxForCard}
                              onClick={() => handleAdjustDraftInventoryQty(idx, curQty + 1)}
                              className="w-6 h-6 rounded border border-slate-200 dark:border-slate-700 grid place-items-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={`إزالة ${linkedVar.modelName} ${linkedVar.colorName}`}
                              onClick={() => handleAdjustDraftInventoryQty(idx, 0)}
                              className="w-6 h-6 rounded text-rose-600 grid place-items-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Per-Glasses Lens Inventory QR Linking (1st scan -> R, 2nd scan -> L) */}
                  {(() => {
                    const scannedMeta = lensScannedMetaByIdx[idx];
                    const rSummary =
                      scannedMeta?.rLabel ||
                      (item.rs.trim() || item.rc.trim()
                        ? `${item.rs.trim() || '0.00'}${item.rc.trim() ? ` / ${item.rc.trim()}` : ''}`
                        : '');
                    const lSummary =
                      scannedMeta?.lLabel ||
                      (item.ls.trim() || item.lc.trim()
                        ? `${item.ls.trim() || '0.00'}${item.lc.trim() ? ` / ${item.lc.trim()}` : ''}`
                        : '');
                    return (
                      <div
                        data-testid={`lens-qr-card-${idx}`}
                        className="lg-field-card rounded-xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1">
                            <QrCode className="w-3.5 h-3.5" />
                            <span>ربط عدسات من المخزون</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => openLensQrScanner(idx)}
                            aria-label={`مسح QR للعدسات للنظارة ${idx + 1}`}
                            className="min-h-[32px] px-2.5 rounded-xl lg-gold-glass bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-[0.98] shrink-0"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>مسح QR</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                          {(
                            [
                              {
                                eye: 'R' as const,
                                title: 'العين اليمين (الأولى)',
                                value: rSummary,
                              },
                              {
                                eye: 'L' as const,
                                title: 'العين الشمال (الثانية)',
                                value: lSummary,
                              },
                            ] as const
                          ).map((slot) => (
                            <div
                              key={slot.eye}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] px-2.5 py-1.5"
                            >
                              <button
                                type="button"
                                onClick={() => openLensQrScanner(idx, slot.eye)}
                                title={`مسح QR لـ ${slot.title}`}
                                className="flex items-center gap-1.5 min-w-0 flex-1 text-start cursor-pointer"
                              >
                                <span className="w-4 h-4 rounded-full bg-[#c9a24b] text-white text-[10px] font-bold grid place-items-center shrink-0">
                                  {slot.eye}
                                </span>
                                <span
                                  dir={slot.value ? 'ltr' : 'rtl'}
                                  className={`truncate ${
                                    slot.value
                                      ? 'font-mono-num font-bold text-[#1b3042] dark:text-[#e8cf8b]'
                                      : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                >
                                  {slot.value || slot.title}
                                </span>
                              </button>
                              {slot.value ? (
                                <button
                                  type="button"
                                  aria-label={`مسح مقاس ${slot.title}`}
                                  onClick={() => handleClearScannedLensEye(idx, slot.eye)}
                                  className="w-5 h-5 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 grid place-items-center cursor-pointer shrink-0"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`تصوير QR ${slot.title}`}
                                  onClick={() => openLensQrScanner(idx, slot.eye)}
                                  className="w-5 h-5 rounded text-[#8f6c1e] dark:text-[#e8cf8b] hover:bg-[#fbf6ea] dark:hover:bg-slate-800 grid place-items-center cursor-pointer shrink-0"
                                >
                                  <Camera className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* 3-Option Usage Selector */}
                  <div className="lg-field-card rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 p-3">
                    <span className="text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] block mb-2">
                      نوع النظارة / الاستخدام
                    </span>
                    <div
                      role="group"
                      aria-label={`نوع الاستخدام للنظارة ${idx + 1}`}
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                    >
                      {(
                        [
                          { id: 'distance', label: 'مسافات' },
                          { id: 'reading', label: 'قراءة' },
                          { id: 'distance_reading', label: 'مسافات وقراءة' },
                        ] as const
                      ).map((option) => {
                        const active = item.usageType === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              updateDraftAt(idx, {
                                usageType: active ? '' : option.id,
                              })
                            }
                            className={`lg-usage-btn min-h-[40px] px-3 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                              active
                                ? 'bg-gradient-to-br from-[#d9b65c] to-[#a8832f] border-[#a8832f] text-white shadow-sm'
                                : 'bg-[#f3f9fd] dark:bg-[#0d1722] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#c9a24b]'
                            }`}
                          >
                            {active && <Check className="w-4 h-4 shrink-0 lg-check-pop" />}
                            <span>{option.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Primary / Distance Prescription (R & L) */}
                  <div className="space-y-2.5">
                    {showReadingRx && (
                      <div className="lg-reveal-inline flex items-center justify-between gap-2 px-1">
                        <span className="text-xs font-extrabold text-[#1b3042] dark:text-[#e8cf8b]">
                          مقاس المسافات (Distance)
                        </span>
                      </div>
                    )}

                    {/* Right Eye */}
                    <div className="lg-field-card rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 p-3">
                      <div className="flex items-center gap-2 mb-2 font-bold text-xs text-[#8f6c1e] dark:text-[#e8cf8b]">
                        <span className="w-5 h-5 rounded-full bg-[#c9a24b] text-white text-[11px] grid place-items-center">
                          R
                        </span>
                        <span>
                          {showReadingRx ? 'العين اليمين — مسافات' : 'العين اليمين'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2" dir="ltr">
                        {(
                          [
                            ['r-sph', 'SPH', item.rs, 'rs'],
                            ['r-cyl', 'CYL', item.rc, 'rc'],
                            ['r-axis', 'AXIS', item.ra, 'ra'],
                          ] as const
                        ).map(([suffix, lbl, val, field]) => {
                          const inputId = idx === 0 ? suffix : `${suffix}-${idx}`;
                          return (
                            <div key={inputId}>
                              <label
                                htmlFor={inputId}
                                className="block text-center text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1"
                              >
                                {lbl}
                              </label>
                              <input
                                id={inputId}
                                enterKeyHint="next"
                                value={val}
                                onChange={(e) => updateDraftAt(idx, { [field]: e.target.value })}
                                className="w-full min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-center font-mono-num text-sm focus:outline-none focus:border-[#c9a24b]"
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div className="mt-2">
                        <EyeLensStatusBadge
                          eye="R"
                          tuple={[item.rs.trim() || '-', item.rc.trim() || '-', item.ra.trim() || '-']}
                          inventory={lensInventory}
                          preferredLensName={item.lens}
                        />
                      </div>
                    </div>

                    {/* Left Eye */}
                    <div className="lg-field-card rounded-xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-700 p-3">
                      <div className="flex items-center gap-2 mb-2 font-bold text-xs text-[#8f6c1e] dark:text-[#e8cf8b]">
                        <span className="w-5 h-5 rounded-full bg-[#c9a24b] text-white text-[11px] grid place-items-center">
                          L
                        </span>
                        <span>
                          {showReadingRx ? 'العين الشمال — مسافات' : 'العين الشمال'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2" dir="ltr">
                        {(
                          [
                            ['l-sph', 'SPH', item.ls, 'ls'],
                            ['l-cyl', 'CYL', item.lc, 'lc'],
                            ['l-axis', 'AXIS', item.la, 'la'],
                          ] as const
                        ).map(([suffix, lbl, val, field]) => {
                          const inputId = idx === 0 ? suffix : `${suffix}-${idx}`;
                          return (
                            <div key={inputId}>
                              <label
                                htmlFor={inputId}
                                className="block text-center text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1"
                              >
                                {lbl}
                              </label>
                              <input
                                id={inputId}
                                enterKeyHint="next"
                                value={val}
                                onChange={(e) => updateDraftAt(idx, { [field]: e.target.value })}
                                className="w-full min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-center font-mono-num text-sm focus:outline-none focus:border-[#c9a24b]"
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2.5" dir="ltr">
                        <div className="w-24 sm:w-28">
                          <label
                            htmlFor={idx === 0 ? 'l-add' : `l-add-${idx}`}
                            className="block text-center text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1"
                          >
                            ADD
                          </label>
                          <input
                            id={idx === 0 ? 'l-add' : `l-add-${idx}`}
                            enterKeyHint="next"
                            maxLength={16}
                            placeholder="+0.00"
                            value={item.add}
                            onChange={(e) => updateDraftAt(idx, { add: e.target.value })}
                            className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-center font-mono-num text-xs focus:outline-none focus:border-[#c9a24b]"
                          />
                        </div>
                        <div className="w-24 sm:w-28">
                          <label
                            htmlFor={idx === 0 ? 'l-ipd' : `l-ipd-${idx}`}
                            className="block text-center text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1"
                          >
                            IPD
                          </label>
                          <input
                            id={idx === 0 ? 'l-ipd' : `l-ipd-${idx}`}
                            enterKeyHint="next"
                            maxLength={16}
                            placeholder="62"
                            value={item.ipd}
                            onChange={(e) => updateDraftAt(idx, { ipd: e.target.value })}
                            className="w-full min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#0d1722] text-center font-mono-num text-xs focus:outline-none focus:border-[#c9a24b]"
                          />
                        </div>
                      </div>

                      <div className="mt-2">
                        <EyeLensStatusBadge
                          eye="L"
                          tuple={[item.ls.trim() || '-', item.lc.trim() || '-', item.la.trim() || '-']}
                          inventory={lensInventory}
                          preferredLensName={item.lens}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Separate Reading Prescription (shown when Distance + Reading is active) */}
                  {showReadingRx && (
                    <div
                      data-testid={`reading-rx-section-${idx}`}
                      className="lg-reveal lg-field-card lg-reveal-stagger rounded-2xl border border-[#c9a24b]/60 bg-[#fbf6ea] dark:bg-[#1a2936] p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                          مقاس القراءة (Reading — منفصل)
                        </span>
                        <span className="text-[11px] text-slate-600 dark:text-slate-300">
                          يُحفظ بشكل مستقل للعين اليمين والشمال
                        </span>
                      </div>

                      {/* Reading Right Eye */}
                      <div className="lg-field-card rounded-xl bg-white dark:bg-[#0d1722] border border-slate-200 dark:border-slate-700 p-2.5">
                        <div className="flex items-center gap-2 mb-2 font-bold text-xs text-[#8f6c1e] dark:text-[#e8cf8b]">
                          <span className="w-5 h-5 rounded-full bg-[#1b3042] text-[#e8cf8b] text-[11px] grid place-items-center">
                            R
                          </span>
                          <span>العين اليمين — قراءة</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2" dir="ltr">
                          {(
                            [
                              ['reading-r-sph', 'SPH', item.readingRs, 'readingRs'],
                              ['reading-r-cyl', 'CYL', item.readingRc, 'readingRc'],
                              ['reading-r-axis', 'AXIS', item.readingRa, 'readingRa'],
                            ] as const
                          ).map(([suffix, lbl, val, field]) => {
                            const inputId = idx === 0 ? suffix : `${suffix}-${idx}`;
                            return (
                              <div key={inputId}>
                                <label
                                  htmlFor={inputId}
                                  className="block text-center text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1"
                                >
                                  {lbl}
                                </label>
                                <input
                                  id={inputId}
                                  enterKeyHint="next"
                                  value={val}
                                  onChange={(e) => updateDraftAt(idx, { [field]: e.target.value })}
                                  className="w-full min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#15232f] text-center font-mono-num text-sm focus:outline-none focus:border-[#c9a24b]"
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-2">
                          <EyeLensStatusBadge
                            eye="R"
                            tuple={[
                              item.readingRs.trim() || '-',
                              item.readingRc.trim() || '-',
                              item.readingRa.trim() || '-',
                            ]}
                            inventory={lensInventory}
                            preferredLensName={item.lens}
                          />
                        </div>
                      </div>

                      {/* Reading Left Eye */}
                      <div className="lg-field-card rounded-xl bg-white dark:bg-[#0d1722] border border-slate-200 dark:border-slate-700 p-2.5">
                        <div className="flex items-center gap-2 mb-2 font-bold text-xs text-[#8f6c1e] dark:text-[#e8cf8b]">
                          <span className="w-5 h-5 rounded-full bg-[#1b3042] text-[#e8cf8b] text-[11px] grid place-items-center">
                            L
                          </span>
                          <span>العين الشمال — قراءة</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2" dir="ltr">
                          {(
                            [
                              ['reading-l-sph', 'SPH', item.readingLs, 'readingLs'],
                              ['reading-l-cyl', 'CYL', item.readingLc, 'readingLc'],
                              ['reading-l-axis', 'AXIS', item.readingLa, 'readingLa'],
                            ] as const
                          ).map(([suffix, lbl, val, field]) => {
                            const inputId = idx === 0 ? suffix : `${suffix}-${idx}`;
                            return (
                              <div key={inputId}>
                                <label
                                  htmlFor={inputId}
                                  className="block text-center text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1"
                                >
                                  {lbl}
                                </label>
                                <input
                                  id={inputId}
                                  enterKeyHint="next"
                                  value={val}
                                  onChange={(e) => updateDraftAt(idx, { [field]: e.target.value })}
                                  className="w-full min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd]/50 dark:bg-[#15232f] text-center font-mono-num text-sm focus:outline-none focus:border-[#c9a24b]"
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-2">
                          <EyeLensStatusBadge
                            eye="L"
                            tuple={[
                              item.readingLs.trim() || '-',
                              item.readingLc.trim() || '-',
                              item.readingLa.trim() || '-',
                            ]}
                            inventory={lensInventory}
                            preferredLensName={item.lens}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {framePriceItems.length > 0 && (
            <datalist id="saved-frames-datalist">
              {framePriceItems.map((pi) => (
                <option key={pi.id} value={pi.name} />
              ))}
            </datalist>
          )}

          {/* Optional Service & Price List Helper */}
          {servicePriceItems.length > 0 && (
            <div>
              <label
                htmlFor="cust-service-ref"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mb-1"
              >
                <Tag className="w-3.5 h-3.5 text-[#c9a24b]" />
                <span>إضافة خدمة أو صيانة من قائمة الأسعار (اختياري)</span>
              </label>
              <select
                id="cust-service-ref"
                aria-label="إضافة خدمة من قائمة الأسعار"
                value=""
                onChange={(e) => handlePickServiceFromPriceList(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042] text-xs font-semibold text-[#8f6c1e] dark:text-[#e8cf8b] focus:outline-none focus:border-[#c9a24b]"
              >
                <option value="">— اختر خدمة لإضافتها تلقائياً إلى السعر —</option>
                {servicePriceItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} (+{item.price} ج.م)
                  </option>
                ))}
              </select>
            </div>
          )}

          {priceItems.length === 0 && onOpenPriceList && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#f3f9fd] dark:bg-[#1b3042]/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
              <span>أضف أسعار الشمبرات والعدسات في «قائمة الأسعار» لاستخدامها كمرجع سريع هنا.</span>
              <button
                type="button"
                onClick={onOpenPriceList}
                className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b] underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                فتح قائمة الأسعار
              </button>
            </div>
          )}

          {/* Bring a Friend ("هات صاحبك") Referral Code */}
          {settings?.referralEnabled !== false && (
            <div className="rounded-xl border border-[#c9a24b]/45 bg-[#fbf6ea] dark:bg-[#1a2936] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="cust-referral-code"
                  className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5"
                >
                  <Gift className="w-3.5 h-3.5" />
                  <span>كود إحالة «هات صاحبك» (اختياري)</span>
                </label>
                {referralMatch && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    صاحب الكود: {referralMatch.referrerName} · خصم {activeReferralDiscount} ج.م
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="cust-referral-code"
                  type="text"
                  dir="ltr"
                  value={referralCodeInput}
                  onChange={(e) => {
                    const nextVal = e.target.value.toUpperCase();
                    setReferralCodeInput(nextVal);
                    const lookup = findReferrerByCode({
                      codeInput: nextVal,
                      customers: allCustomers,
                      profiles: customerProfiles,
                      excludeCustomerId: editingCustomer?.id,
                      excludeProfileId: selectedProfileId || editingCustomer?.customerProfileId,
                      excludePhone: phone,
                    });
                    const nextDisc = lookup.match
                      ? calculateReferralDiscount({
                          subtotal: grossDraftsTotal,
                          settings,
                        })
                      : 0;
                    if (!editingCustomer && (grossDraftsTotal > 0 || total.trim() !== '')) {
                      syncTotalFromDrafts(glassesDrafts, servicesExtraTotal, nextDisc);
                    }
                  }}
                  placeholder="FR-XXXXX"
                  className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-mono-num uppercase focus:outline-none focus:border-[#c9a24b]"
                />
                {referralMatch && (
                  <button
                    type="button"
                    onClick={() => syncTotalFromDrafts(glassesDrafts, servicesExtraTotal, activeReferralDiscount)}
                    className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    تطبيق خصم ({activeReferralDiscount} ج.م)
                  </button>
                )}
              </div>
              {referralCodeInput.trim().length >= 3 && !referralMatch && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {referralLookup.isSelfReferral
                    ? 'لا يمكن استخدام كود العميل لنفسه — أدخل كود صديق آخر.'
                    : 'لم يتم العثور على عميل بهذا الكود.'}
                </p>
              )}
            </div>
          )}

          {/* Financial Totals & Payment */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label
                htmlFor="cust-total"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
              >
                المبلغ الكلي (جنيه)
              </label>
              <input
                id="cust-total"
                type="number"
                min="0"
                step="any"
                enterKeyHint="next"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-bold tabular-nums focus:outline-none focus:border-[#c9a24b]"
              />
              {(glassesDrafts.some((d) => d.framePrice.trim() !== '' || d.lensPrice.trim() !== '') ||
                servicesExtraTotal > 0) && (
                <p className="lg-reveal-inline text-[11px] text-[#8f6c1e] dark:text-[#e8cf8b] mt-1 tabular-nums">
                  {servicesExtraTotal > 0
                    ? `يحسب تلقائياً من جميع النظارات + خدمات إضافية (${servicesExtraTotal} ج.م)`
                    : 'يحسب تلقائياً من جميع النظارات والخدمات'}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="cust-paid"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
              >
                المبلغ المدفوع (جنيه)
              </label>
              <input
                id="cust-paid"
                type="number"
                min="0"
                step="any"
                enterKeyHint="next"
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm tabular-nums focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div>
              <label
                htmlFor="cust-rest"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
              >
                الباقي
              </label>
              <input
                id="cust-rest"
                readOnly
                value={rest}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#e3f2fb] dark:bg-[#1b3042] text-sm font-bold tabular-nums"
              />
            </div>
          </div>

          {/* Birthday */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
            <div>
              <label
                htmlFor="l-birthday"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
              >
                عيد الميلاد (اختياري)
              </label>
              <input
                id="l-birthday"
                type="date"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
              />
            </div>

            <div>
              {photo && (
                <div className="lg-reveal mt-2 relative inline-block">
                  <img
                    src={photo}
                    alt="معاينة الشمبر"
                    referrerPolicy="no-referrer"
                    className="max-h-32 rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
                  />
                  {photoFromPriceList && (
                    <p className="mt-1 text-[11px] font-semibold text-[#8f6c1e] dark:text-[#e8cf8b]">
                      صورة تلقائية من قائمة الأسعار
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPhoto('');
                      setPhotoFromPriceList(false);
                    }}
                    className="mt-1 block text-xs text-rose-600 dark:text-rose-400 underline cursor-pointer"
                  >
                    إزالة الصورة
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Immediate Invoice Completion & Inventory Deduction Option */}
          {!editingCustomer?.delivered && (
            <div className="lg-field-card rounded-2xl border border-[#c9a24b]/60 bg-[#fbf6ea] dark:bg-[#1a2936] p-3.5 space-y-2">
              <label
                htmlFor="cust-complete-immediately"
                className="flex items-start gap-2.5 cursor-pointer select-none"
              >
                <input
                  id="cust-complete-immediately"
                  type="checkbox"
                  checked={completeImmediately}
                  onChange={(e) => setCompleteImmediately(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#a8832f] cursor-pointer"
                />
                <div className="space-y-0.5">
                  <span className="text-xs sm:text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] block">
                    إتمام الفاتورة وتسليم النظارة الآن (خصم المخزون فوراً)
                  </span>
                  <span className="text-[11px] text-slate-600 dark:text-slate-300 block">
                    عند التفعيل يتم إتمام الفاتورة وتسويتها وخصم النظارة (الشمبر) من المخزون مباشرة عند الحفظ بعد التحقق من الرصيد؛ وعند تركها غير مفعّلة تُحفظ قيد التجهيز ويتم الخصم عند الضغط على «استلام النظارة».
                  </span>
                </div>
              </label>
            </div>
          )}

          {liveCompletionStockIssues.length > 0 && (
            <div
              role="alert"
              className="lg-reveal rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 space-y-1"
            >
              <div className="font-extrabold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>لا يمكن إتمام الفاتورة لعدم كفاية الرصيد:</span>
              </div>
              <ul className="list-disc ps-5 space-y-0.5">
                {liveCompletionStockIssues.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 min-h-[46px] px-5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] hover:from-[#e3c26e] hover:to-[#977427] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? 'جاري الحفظ...'
                  : editingCustomer
                    ? 'حفظ التعديلات'
                    : completeImmediately
                      ? 'إتمام الفاتورة وخصم المخزون'
                      : 'حفظ الفاتورة والعميل'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleRequestClose}
              className="min-h-[46px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#192b3b] hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
    <BarcodeScannerModal
      isOpen={scannerTargetIdx !== null || lensScannerState !== null}
      lang="ar"
      preserveCase={lensScannerState !== null}
      headerTitle={
        lensScannerState
          ? (() => {
              const cardPrefix =
                glassesDrafts.length > 1 ? `نظارة #${lensScannerState.idx + 1} · ` : '';
              return lensScannerState.mode === 'sequence'
                ? lensScannerState.nextEye === 'R'
                  ? `${cardPrefix}مسح QR العدسات — العين اليمين R`
                  : `${cardPrefix}مسح QR العدسات — العين الشمال L`
                : lensScannerState.nextEye === 'R'
                  ? `${cardPrefix}مسح QR عدسة العين اليمين (R)`
                  : `${cardPrefix}مسح QR عدسة العين الشمال (L)`;
            })()
          : undefined
      }
      manualPlaceholder={
        lensScannerState ? 'SPH -1.25 CYL -0.50 / QR / Barcode' : undefined
      }
      banner={
        lensScannerState ? (
          <div className="rounded-2xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                {lensScannerState.nextEye === 'R'
                  ? lensScannerState.lLabel
                    ? 'الخطوة التالية: امسح عدسة العين اليمين (R)'
                    : 'الخطوة 1: امسح عدسة العين اليمين (R) أولاً'
                  : lensScannerState.rLabel
                    ? 'الخطوة 2: امسح عدسة العين الشمال (L) الآن'
                    : 'الخطوة التالية: امسح عدسة العين الشمال (L)'}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-[#c9a24b] text-white font-bold text-[11px]">
                {glassesDrafts.length > 1
                  ? `#${lensScannerState.idx + 1} · ${lensScannerState.nextEye}`
                  : lensScannerState.nextEye}
              </span>
            </div>
            {lensScannerState.rLabel && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-300 font-bold">
                <span>✓ تم مسح اليمين (R):</span>
                <span dir="ltr" className="font-mono-num truncate">
                  {lensScannerState.rLabel}
                </span>
              </div>
            )}
            {lensScannerState.lLabel && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-700 dark:text-emerald-300 font-bold">
                <span>✓ تم مسح الشمال (L):</span>
                <span dir="ltr" className="font-mono-num truncate">
                  {lensScannerState.lLabel}
                </span>
              </div>
            )}
            {lensScannerState.nextEye === 'L' && lensScannerState.rLabel && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleCopyRightLensToLeft}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  نسخ نفس العدسة للشمال (L)
                </button>
                <button
                  type="button"
                  onClick={() => setLensScannerState(null)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            )}
          </div>
        ) : undefined
      }
      onDetected={
        lensScannerState !== null ? handleLensBarcodeDetected : handleInventoryBarcodeDetected
      }
      onClose={() => {
        setScannerTargetIdx(null);
        setLensScannerState(null);
      }}
    />
  </>
  );
};
