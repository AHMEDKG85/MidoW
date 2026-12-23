import React, { useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  MapPin,
  Phone,
  Package,
  AlertTriangle,
  ArrowRightLeft,
  Layers,
  X,
} from 'lucide-react';
import type {
  InvBranch,
  InvBranchStock,
  InvLanguage,
  InvVariant,
} from '../types';
import { ALL_BRANCHES_ID } from '../types';
import { getInvDict } from '../i18n';
import {
  formatBranchActionError,
  getBranchDisplayName,
  isDefaultMainBranch,
  planBranchStockTransfers,
  resolveVariantBranchQty,
  resolveVariantBranchThreshold,
} from '../lib/branches';

interface BranchesViewProps {
  lang: InvLanguage;
  branches: InvBranch[];
  activeBranchId: string;
  branchStock: InvBranchStock[];
  variants: InvVariant[];
  onSelectActiveBranch: (branchId: string) => void;
  onAddBranch: (input: {
    code: string;
    name: string;
    nameAr?: string;
    address?: string;
    phone?: string;
  }) => Promise<InvBranch>;
  onUpdateBranch: (
    branchId: string,
    input: {
      code?: string;
      name: string;
      nameAr?: string;
      address?: string;
      phone?: string;
    },
  ) => Promise<void>;
  onSoftDeleteBranch: (branchId: string) => Promise<void>;
  onPermanentDeleteBranch?: (branchId: string) => Promise<void>;
  onTransferAndDeleteBranch?: (
    branchId: string,
    targetBranchId: string,
    options?: { permanent?: boolean },
  ) => Promise<{ movedUnits: number }>;
  onNavigateToProducts: () => void;
  onToast: (msg: string) => void;
}

export const BranchesView: React.FC<BranchesViewProps> = ({
  lang,
  branches,
  activeBranchId,
  branchStock,
  variants,
  onSelectActiveBranch,
  onAddBranch,
  onUpdateBranch,
  onSoftDeleteBranch,
  onPermanentDeleteBranch,
  onTransferAndDeleteBranch,
  onNavigateToProducts,
  onToast,
}) => {
  const dict = getInvDict(lang);
  const isAr = lang === 'ar';

  const activeBranches = useMemo(
    () =>
      branches
        .filter((b) => b.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [branches],
  );

  const activeVariants = useMemo(
    () => variants.filter((v) => v.status === 'active'),
    [variants],
  );

  const branchStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        inStockVariants: number;
        totalUnits: number;
        lowStockCount: number;
        outOfStockCount: number;
        sellingValue: number;
      }
    >();

    for (const branch of activeBranches) {
      let inStockVariants = 0;
      let totalUnits = 0;
      let lowStockCount = 0;
      let outOfStockCount = 0;
      let sellingValue = 0;

      for (const variant of activeVariants) {
        const qty = resolveVariantBranchQty({
          variant,
          branchId: branch.id,
          branchStock,
        });
        const threshold = resolveVariantBranchThreshold({
          variant,
          branchId: branch.id,
          branchStock,
        });
        if (qty > 0) {
          inStockVariants += 1;
          totalUnits += qty;
          sellingValue += qty * (variant.price || 0);
          if (qty <= threshold) {
            lowStockCount += 1;
          }
        } else {
          outOfStockCount += 1;
        }
      }

      const { totalUnits: plannedUnits } = planBranchStockTransfers({
        branchId: branch.id,
        activeVariants,
        branchStock,
      });

      map.set(branch.id, {
        inStockVariants,
        totalUnits: plannedUnits || totalUnits,
        lowStockCount,
        outOfStockCount,
        sellingValue,
      });
    }

    return map;
  }, [activeBranches, activeVariants, branchStock]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<InvBranch | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteTargetBranch, setDeleteTargetBranch] = useState<InvBranch | null>(null);
  const [transferDestBranchId, setTransferDestBranchId] = useState<string>('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingBranch(null);
    setCode('');
    setName('');
    setNameAr('');
    setAddress('');
    setPhone('');
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (branch: InvBranch) => {
    setEditingBranch(branch);
    setCode(branch.code);
    setName(branch.name);
    setNameAr(branch.nameAr || '');
    setAddress(branch.address || '');
    setPhone(branch.phone || '');
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const normalizedCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const cleanName = name.trim() || nameAr.trim();
    if (!normalizedCode) {
      setErrorMsg(isAr ? 'يرجى إدخال كود مختصر للفرع (أحرف/أرقام إنجليزية)' : 'Please enter a valid branch code');
      return;
    }
    if (!cleanName) {
      setErrorMsg(isAr ? 'يرجى إدخال اسم الفرع' : 'Please enter branch name');
      return;
    }

    setSubmitting(true);
    try {
      if (editingBranch) {
        await onUpdateBranch(editingBranch.id, {
          code: normalizedCode,
          name: cleanName,
          nameAr: nameAr.trim() || undefined,
          address: address.trim() || undefined,
          phone: phone.trim() || undefined,
        });
        onToast(isAr ? `تم تحديث فرع ${nameAr.trim() || cleanName}` : `Updated branch ${cleanName}`);
      } else {
        await onAddBranch({
          code: normalizedCode,
          name: cleanName,
          nameAr: nameAr.trim() || undefined,
          address: address.trim() || undefined,
          phone: phone.trim() || undefined,
        });
        onToast(isAr ? `تم إضافة فرع ${nameAr.trim() || cleanName}` : `Added branch ${cleanName}`);
      }
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : (isAr ? 'حدث خطأ غير متوقع' : 'Error'));
    } finally {
      setSubmitting(false);
    }
  };

  const openDeleteModal = (branch: InvBranch) => {
    const others = activeBranches.filter((b) => b.id !== branch.id);
    const defaultDest = others.find((b) => isDefaultMainBranch(b)) || others[0];
    setTransferDestBranchId(defaultDest?.id || '');
    setDeleteError(null);
    setDeleteTargetBranch(branch);
  };

  const handleConfirmDelete = async (permanent = false, transferFirst = true) => {
    if (!deleteTargetBranch) return;
    const stats = branchStatsMap.get(deleteTargetBranch.id);
    const activeUnits = stats?.totalUnits ?? 0;
    const otherBranches = activeBranches.filter((b) => b.id !== deleteTargetBranch.id);
    const shouldTransfer = activeUnits > 0 && transferFirst && otherBranches.length > 0;

    setDeleting(true);
    setDeleteError(null);
    try {
      if (shouldTransfer) {
        if (!onTransferAndDeleteBranch) {
          throw new Error(
            isAr
              ? 'يرجى نقل المخزون أولاً قبل حذف الفرع'
              : 'Please transfer stock out before deleting this branch',
          );
        }
        if (!transferDestBranchId || transferDestBranchId === deleteTargetBranch.id) {
          throw new Error(
            isAr
              ? 'اختر الفرع البديل لنقل المخزون إليه أولاً'
              : 'Please choose a destination branch first',
          );
        }
        const destBranch = activeBranches.find((b) => b.id === transferDestBranchId);
        const res = await onTransferAndDeleteBranch(
          deleteTargetBranch.id,
          transferDestBranchId,
          { permanent },
        );
        onToast(
          isAr
            ? permanent
              ? `تم نقل ${res.movedUnits} قطعة إلى "${getBranchDisplayName(destBranch, lang)}" وحذف الفرع نهائياً`
              : `تم نقل ${res.movedUnits} قطعة إلى "${getBranchDisplayName(destBranch, lang)}" وحذف الفرع "${getBranchDisplayName(deleteTargetBranch, lang)}"`
            : permanent
              ? `Transferred ${res.movedUnits} units to "${getBranchDisplayName(destBranch, lang)}" and permanently deleted branch`
              : `Transferred ${res.movedUnits} units to "${getBranchDisplayName(destBranch, lang)}" and moved branch to trash`,
        );
      } else if (permanent && onPermanentDeleteBranch) {
        await onPermanentDeleteBranch(deleteTargetBranch.id);
        onToast(
          isAr
            ? `تم حذف فرع "${getBranchDisplayName(deleteTargetBranch, lang)}" نهائياً`
            : `Permanently deleted branch "${getBranchDisplayName(deleteTargetBranch, lang)}"`,
        );
      } else {
        await onSoftDeleteBranch(deleteTargetBranch.id);
        onToast(
          isAr
            ? `تم نقل فرع "${getBranchDisplayName(deleteTargetBranch, lang)}" إلى سلة المحذوفات`
            : `Moved branch "${getBranchDisplayName(deleteTargetBranch, lang)}" to trash`,
        );
      }
      setDeleteTargetBranch(null);
    } catch (err) {
      const msg = formatBranchActionError(err, lang);
      setDeleteError(msg);
      onToast(msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="rounded-2xl border border-[#c9a24b]/20 bg-[#15232f] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#c9a24b]/15 border border-[#c9a24b]/30 flex items-center justify-center text-[#d9b65c]">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#f3f9fd]">
              {isAr ? 'إدارة الفروع والمخازن' : 'Branches & Locations'}
            </h2>
            <p className="text-xs text-[#9cb3c9]">
              {isAr
                ? 'أدر فروع المحل، استعرض أرصدة كل فرع بشكل مستقل، وحوّل العرض بين الفروع أو الإجمالي المجمع.'
                : 'Manage store branches, inspect per-branch stock balances, and switch between individual or consolidated views.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectActiveBranch(ALL_BRANCHES_ID)}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition flex items-center gap-2 ${
              activeBranchId === ALL_BRANCHES_ID
                ? 'bg-[#c9a24b]/20 border-[#c9a24b] text-[#f4d78b]'
                : 'bg-[#0d1722] border-white/15 text-[#c7d6e4] hover:border-[#c9a24b]/40'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>{dict.allBranchesLabel}</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-l from-[#c9a24b] to-[#a8832f] text-[#0b141c] hover:brightness-110 transition flex items-center gap-2 shadow"
          >
            <Plus className="w-4 h-4" />
            <span>{isAr ? 'إضافة فرع جديد' : 'Add Branch'}</span>
          </button>
        </div>
      </div>

      {/* Branches Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {activeBranches.map((branch) => {
          const stats = branchStatsMap.get(branch.id) ?? {
            inStockVariants: 0,
            totalUnits: 0,
            lowStockCount: 0,
            outOfStockCount: 0,
            sellingValue: 0,
          };
          const isCurrent = activeBranchId === branch.id;
          const displayName = getBranchDisplayName(branch, lang);

          return (
            <div
              key={branch.id}
              className={`rounded-2xl border p-4 bg-[#15232f] flex flex-col justify-between gap-4 transition ${
                isCurrent
                  ? 'border-[#c9a24b] shadow-lg shadow-[#c9a24b]/10'
                  : 'border-white/10 hover:border-white/20'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-[#0d1722] border border-[#c9a24b]/40 text-[#d9b65c] font-mono text-xs font-bold">
                        {branch.code}
                      </span>
                      {branch.isDefault && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-semibold">
                          {isAr ? 'الفرع الرئيسي' : 'Main'}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-md bg-[#c9a24b]/20 border border-[#c9a24b]/40 text-[#f4d78b] text-[11px] font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          {dict.activeBranchLabel}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-[#f3f9fd] mt-2 truncate">
                      {displayName}
                    </h3>
                    {branch.nameAr && branch.name && branch.nameAr !== branch.name && (
                      <p className="text-[11px] text-[#9cb3c9] truncate">
                        {isAr ? branch.name : branch.nameAr}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(branch)}
                      title={isAr ? 'تعديل الفرع' : 'Edit branch'}
                      className="p-2 rounded-lg bg-[#0d1722] border border-white/10 text-[#c7d6e4] hover:text-[#f4d78b] hover:border-[#c9a24b]/40 transition"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDeleteModal(branch)}
                      aria-label={isAr ? `حذف فرع ${displayName}` : `Delete branch ${displayName}`}
                      title={
                        stats.totalUnits > 0
                          ? isAr
                            ? `حذف الفرع (به ${stats.totalUnits} قطعة — يمكنك النقل أو الحذف المباشر)`
                            : `Delete branch (${stats.totalUnits} units — transfer or delete directly)`
                          : isAr
                            ? 'حذف الفرع'
                            : 'Delete branch'
                      }
                      className="p-2 rounded-lg bg-[#0d1722] border border-white/10 text-rose-300 transition hover:bg-rose-500/15 hover:border-rose-400/40 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {(branch.address || branch.phone) && (
                  <div className="space-y-1 text-xs text-[#9cb3c9]">
                    {branch.address && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
                        <span className="truncate">{branch.address}</span>
                      </div>
                    )}
                    {branch.phone && (
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#c9a24b] shrink-0" />
                        <span className="font-mono" dir="ltr">
                          {branch.phone}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Branch Metrics (NO purchase cost / profit) */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-xl bg-[#0d1722] border border-white/10 p-2.5">
                    <div className="text-[11px] text-[#9cb3c9]">
                      {isAr ? 'إجمالي القطع' : 'Total Units'}
                    </div>
                    <div className="text-lg font-bold text-[#f3f9fd] font-mono">
                      {stats.totalUnits}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0d1722] border border-white/10 p-2.5">
                    <div className="text-[11px] text-[#9cb3c9]">
                      {isAr ? 'أصناف متوفرة' : 'In-Stock Variants'}
                    </div>
                    <div className="text-lg font-bold text-emerald-300 font-mono">
                      {stats.inStockVariants}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0d1722] border border-white/10 p-2.5">
                    <div className="text-[11px] text-[#9cb3c9]">
                      {isAr ? 'نواقص / نافد' : 'Low / Out'}
                    </div>
                    <div className="text-sm font-bold font-mono flex items-center gap-1.5 mt-0.5">
                      <span className="text-amber-300">{stats.lowStockCount}</span>
                      <span className="text-white/30">/</span>
                      <span className="text-rose-300">{stats.outOfStockCount}</span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0d1722] border border-white/10 p-2.5">
                    <div className="text-[11px] text-[#9cb3c9]">
                      {isAr ? 'قيمة البيع' : 'Selling Value'}
                    </div>
                    <div className="text-sm font-bold text-[#d9b65c] font-mono mt-0.5">
                      {stats.sellingValue.toLocaleString(isAr ? 'ar-EG' : 'en-US')} {isAr ? 'ج.م' : 'EGP'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => onSelectActiveBranch(branch.id)}
                  className={`flex-1 min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                    isCurrent
                      ? 'bg-[#c9a24b]/20 border border-[#c9a24b] text-[#f4d78b]'
                      : 'bg-[#0d1722] border border-white/15 text-[#f3f9fd] hover:border-[#c9a24b]/50'
                  }`}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>
                    {isCurrent
                      ? isAr
                        ? 'الفرع النشط حالياً'
                        : 'Active Branch'
                      : isAr
                        ? 'تفعيل هذا الفرع'
                        : 'Switch to Branch'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectActiveBranch(branch.id);
                    onNavigateToProducts();
                  }}
                  className="min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold bg-[#1b3042] border border-[#c9a24b]/30 text-[#f4d78b] hover:bg-[#c9a24b]/20 transition flex items-center gap-1.5"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>{isAr ? 'عرض المخزون' : 'View Stock'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className="w-full max-w-md rounded-2xl border border-[#c9a24b]/30 bg-[#15232f] text-[#f3f9fd] shadow-2xl overflow-hidden"
            dir={isAr ? 'rtl' : 'ltr'}
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#d9b65c]" />
                <h3 className="text-base font-bold">
                  {editingBranch
                    ? isAr
                      ? 'تعديل بيانات الفرع'
                      : 'Edit Branch'
                    : isAr
                      ? 'إضافة فرع جديد'
                      : 'Add New Branch'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-[#9cb3c9] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#c7d6e4] mb-1">
                  {isAr ? 'كود الفرع (إنجليزي مختصر مثل NASR)' : 'Branch Code (e.g. NASR)'} *
                </label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="NASR"
                  disabled={Boolean(editingBranch?.isDefault)}
                  dir="ltr"
                  maxLength={16}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0d1722] border border-white/15 text-sm font-mono text-[#f3f9fd] focus:outline-none focus:border-[#c9a24b] disabled:opacity-60"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#c7d6e4] mb-1">
                    {isAr ? 'الاسم بالعربية' : 'Arabic Name'}
                  </label>
                  <input
                    type="text"
                    value={nameAr}
                    onChange={(e) => setNameAr(e.target.value)}
                    placeholder="فرع مدينة نصر"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#0d1722] border border-white/15 text-sm text-[#f3f9fd] focus:outline-none focus:border-[#c9a24b]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#c7d6e4] mb-1">
                    {isAr ? 'الاسم بالإنجليزية' : 'English Name'} *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nasr City Branch"
                    dir="ltr"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#0d1722] border border-white/15 text-sm text-[#f3f9fd] focus:outline-none focus:border-[#c9a24b]"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#c7d6e4] mb-1">
                  {isAr ? 'العنوان (اختياري)' : 'Address (Optional)'}
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={isAr ? 'شارع عباس العقاد...' : 'Street address...'}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0d1722] border border-white/15 text-sm text-[#f3f9fd] focus:outline-none focus:border-[#c9a24b]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#c7d6e4] mb-1">
                  {isAr ? 'الهاتف (اختياري)' : 'Phone (Optional)'}
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010..."
                  dir="ltr"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0d1722] border border-white/15 text-sm font-mono text-[#f3f9fd] focus:outline-none focus:border-[#c9a24b]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0d1722] border border-white/15 text-[#c7d6e4] hover:text-white"
                >
                  {dict.actions.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-l from-[#c9a24b] to-[#a8832f] text-[#0b141c] hover:brightness-110 disabled:opacity-50"
                >
                  {submitting
                    ? isAr
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : dict.actions.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete / Transfer & Delete Branch Confirmation Modal */}
      {deleteTargetBranch && (() => {
        const targetStats = branchStatsMap.get(deleteTargetBranch.id);
        const activeUnits = targetStats?.totalUnits ?? 0;
        const otherBranches = activeBranches.filter((b) => b.id !== deleteTargetBranch.id);
        const displayName = getBranchDisplayName(deleteTargetBranch, lang);
        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div
              className="w-full max-w-md rounded-2xl border border-rose-300 dark:border-rose-400/35 bg-white dark:bg-[#15232f] text-slate-900 dark:text-[#f3f9fd] shadow-2xl overflow-hidden"
              dir={isAr ? 'rtl' : 'ltr'}
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Trash2 className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-[#f3f9fd]">
                    {isAr ? `حذف فرع "${displayName}"` : `Delete "${displayName}"`}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTargetBranch(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-[#9cb3c9] dark:hover:text-white dark:hover:bg-white/10 cursor-pointer disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                {deleteError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs font-medium flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{deleteError}</span>
                  </div>
                )}

                {isDefaultMainBranch(deleteTargetBranch) && (
                  <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-500/15 border border-sky-300 dark:border-sky-400/30 text-sky-900 dark:text-sky-200 text-xs font-medium leading-relaxed flex items-start gap-2">
                    <Building2 className="w-4 h-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-300" />
                    <span>
                      {isAr
                        ? otherBranches.length > 0
                          ? `هذا هو الفرع الرئيسي الحالي. عند حذفه سيتم تعيين "${getBranchDisplayName(otherBranches[0], lang)}" تلقائياً كفرع رئيسي.`
                          : 'هذا هو الفرع الرئيسي والوحيد حالياً. يمكنك حذفه وإضافة فرع جديد لاحقاً.'
                        : otherBranches.length > 0
                          ? `This is the current main branch. After deleting it, "${getBranchDisplayName(otherBranches[0], lang)}" will become the main branch automatically.`
                          : 'This is the main and only active branch. You can delete it and add a new branch later.'}
                    </span>
                  </div>
                )}

                {activeUnits > 0 && otherBranches.length > 0 ? (
                  <>
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/30 text-amber-900 dark:text-amber-200 text-xs font-medium leading-relaxed flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                      <span>
                        {isAr
                          ? `يحتوي هذا الفرع على ${activeUnits} قطعة مخزون نشطة (${targetStats?.inStockVariants ?? 0} صنف). يمكنك نقلها للفرع البديل ثم الحذف، أو الحذف المباشر بدون نقل.`
                          : `This branch has ${activeUnits} active units across ${targetStats?.inStockVariants ?? 0} variants. Transfer them to another branch before deleting, or delete directly without transferring.`}
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-[#c7d6e4] mb-1.5">
                        {isAr ? 'نقل المخزون إلى الفرع:' : 'Transfer stock to:'}
                      </label>
                      <select
                        value={transferDestBranchId}
                        onChange={(e) => setTransferDestBranchId(e.target.value)}
                        disabled={deleting}
                        className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-[#0d1722] border border-slate-300 dark:border-white/15 text-sm font-semibold text-slate-900 dark:text-[#f3f9fd] focus:outline-none focus:border-[#c9a24b]"
                      >
                        {otherBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            [{b.code}] {getBranchDisplayName(b, lang)}
                            {b.isDefault ? (isAr ? ' — الرئيسي' : ' — Main') : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : activeUnits > 0 ? (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-400/30 text-amber-900 dark:text-amber-200 text-xs font-medium leading-relaxed flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                    <span>
                      {isAr
                        ? `يحتوي هذا الفرع على ${activeUnits} قطعة مخزون ولا يوجد فرع آخر للنقل إليه. سيتم نقله للسلة أو حذفه نهائياً مع إزالة أرصدة هذا الفرع.`
                        : `This branch has ${activeUnits} active units and no other branch to transfer to. You can still move it to trash or permanently delete it along with its branch stock rows.`}
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-slate-700 dark:text-[#c7d6e4] leading-relaxed">
                    {isAr
                      ? `هل تريد نقل فرع "${displayName}" إلى سلة المحذوفات؟ يمكنك استعادته أو حذفه نهائياً لاحقاً من سلة المحذوفات.`
                      : `Move branch "${displayName}" to the recycle bin? You can restore or permanently delete it later from the recycle bin.`}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setDeleteTargetBranch(null)}
                    className="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#0d1722] border border-slate-300 dark:border-white/15 text-slate-800 dark:text-[#c7d6e4] hover:bg-slate-200 dark:hover:text-white cursor-pointer disabled:opacity-40"
                  >
                    {dict.actions.cancel}
                  </button>
                  {activeUnits > 0 && otherBranches.length > 0 ? (
                    <>
                      <button
                        type="button"
                        disabled={deleting || !transferDestBranchId}
                        onClick={() => void handleConfirmDelete(false, true)}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold border border-amber-300 dark:border-amber-400/40 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>
                          {deleting
                            ? isAr
                              ? 'جاري التنفيذ...'
                              : 'Working...'
                            : isAr
                              ? 'نقل ثم حذف'
                              : 'Transfer & Trash'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete(false, false)}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold border border-rose-300 dark:border-rose-400/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/20 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'حذف للسلة مباشرة' : 'Trash Directly'}</span>
                      </button>
                      {onPermanentDeleteBranch && (
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleConfirmDelete(true, false)}
                          className="px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{isAr ? 'حذف نهائي مباشر' : 'Delete Directly'}</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete(false, false)}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold border border-rose-300 dark:border-rose-400/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/20 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {deleting
                            ? isAr
                              ? 'جاري التنفيذ...'
                              : 'Working...'
                            : isAr
                              ? 'نقل إلى المحذوفات'
                              : 'Move to Trash'}
                        </span>
                      </button>
                      {onPermanentDeleteBranch && (
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleConfirmDelete(true, false)}
                          className="px-5 py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {deleting
                              ? isAr
                                ? 'جاري الحذف...'
                                : 'Deleting...'
                              : isAr
                                ? 'حذف نهائي'
                                : 'Delete Permanently'}
                          </span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
