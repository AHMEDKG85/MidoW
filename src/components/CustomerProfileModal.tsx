import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animateGenieMenu } from './lensEffect';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Edit3,
  Eye,
  FileText,
  Gift,
  Glasses,
  Link2,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  CustomerProfileDefaultRx,
  CustomerRecord,
  FAMILY_RELATIONSHIP_LABELS,
  FamilyGroup,
  FamilyRelationship,
  ShopSettings,
  USAGE_TYPE_LABELS,
  UiLanguage,
} from '../types/optics';
import {
  deriveCustomerReferralCode,
  renderReferralInviteWhatsApp,
  validateAndCheckPhoneDuplicate,
} from '../utils/shopFeatures';
import {
  calculateRemaining,
  formatArabicBirthday,
  formatArabicDateTime,
  normalizeUsageType,
} from '../utils/optics';
import {
  formatFamilyRelationshipLabel,
  getFamilyInvoiceHistory,
  getFamilyMembersWithStats,
  getMemberIsolatedInvoices,
  hasRxTupleValues,
  summarizeMemberFinances,
} from '../utils/family';

type ProfileTab = 'info' | 'invoices' | 'family' | 'family-history';

const RELATIONSHIP_OPTIONS: Array<{ id: FamilyRelationship; label: string }> = [
  { id: 'father', label: FAMILY_RELATIONSHIP_LABELS.father },
  { id: 'mother', label: FAMILY_RELATIONSHIP_LABELS.mother },
  { id: 'brother', label: FAMILY_RELATIONSHIP_LABELS.brother },
  { id: 'sister', label: FAMILY_RELATIONSHIP_LABELS.sister },
  { id: 'son', label: FAMILY_RELATIONSHIP_LABELS.son },
];

interface CustomerProfileModalProps {
  isOpen: boolean;
  initialProfileId: string | null;
  initialTab?: ProfileTab;
  profiles: CustomerProfile[];
  families: FamilyGroup[];
  customers: CustomerRecord[];
  settings?: ShopSettings;
  lang?: UiLanguage;
  onClose: () => void;
  onSelectProfileId?: (profileId: string) => void;
  onUpdateProfileDetails: (
    profileId: string,
    patch: Partial<Pick<CustomerProfile, 'name' | 'phone' | 'birthday' | 'notes'>>
  ) => CustomerProfile | null;
  onCreateFamilyGroup: (params: {
    familyName: string;
    primaryProfile: CustomerProfile;
    primaryRole: FamilyRelationship;
    additionalMembers?: Array<{ profile: CustomerProfile; role: FamilyRelationship }>;
    notes?: string;
  }) => FamilyGroup;
  onLinkExistingToFamily: (params: {
    familyId: string;
    profile: CustomerProfile;
    role: FamilyRelationship;
    makePrimary?: boolean;
  }) => FamilyGroup;
  onAddNewFamilyMember: (params: {
    familyId: string;
    name: string;
    phone?: string;
    birthday?: string;
    role: FamilyRelationship;
    notes?: string;
    makePrimary?: boolean;
  }) => { profile: CustomerProfile; family: FamilyGroup };
  onSetFamilyPrimary: (familyId: string, primaryCustomerId: string) => void;
  onUpdateMemberRole: (familyId: string, profileId: string, role: FamilyRelationship) => void;
  onUnlinkMember: (familyId: string, profileId: string) => void;
  onCreateInvoiceForProfile: (profile: CustomerProfile) => void;
  onOpenInvoice: (customer: CustomerRecord) => void;
  onOpenOrder: (customer: CustomerRecord) => void;
  onEditCustomerInvoice: (customer: CustomerRecord) => void;
  onToast: (msg: string) => void;
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  isOpen,
  initialProfileId,
  initialTab = 'info',
  profiles,
  families,
  customers,
  settings,
  lang = 'ar',
  onClose,
  onSelectProfileId,
  onUpdateProfileDetails,
  onCreateFamilyGroup,
  onLinkExistingToFamily,
  onAddNewFamilyMember,
  onSetFamilyPrimary,
  onUpdateMemberRole,
  onUnlinkMember,
  onCreateInvoiceForProfile,
  onOpenInvoice,
  onOpenOrder,
  onEditCustomerInvoice,
  onToast,
}) => {
  const [activeProfileId, setActiveProfileId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);

  // Edit profile form
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editBirthday, setEditBirthday] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Create family form
  const [newFamilyName, setNewFamilyName] = useState('');
  const [newFamilyPrimaryRole, setNewFamilyPrimaryRole] = useState<FamilyRelationship>('father');
  const [joinExistingFamilyId, setJoinExistingFamilyId] = useState('');
  const [joinExistingRole, setJoinExistingRole] = useState<FamilyRelationship>('son');

  // Add existing customer into current family
  const [linkMemberProfileId, setLinkMemberProfileId] = useState('');
  const [linkMemberRole, setLinkMemberRole] = useState<FamilyRelationship>('son');

  // Add brand-new member directly into current family
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberBirthday, setNewMemberBirthday] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<FamilyRelationship>('son');
  const [newMemberMakePrimary, setNewMemberMakePrimary] = useState(false);

  // Filter within family history
  const [familyHistoryFilterMemberId, setFamilyHistoryFilterMemberId] = useState<string>('all');
  const [isClosing, setIsClosing] = useState(false);
  const prevOpenRef = useRef(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const animRef = useRef<Animation | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  if (isOpen && !prevOpenRef.current && typeof document !== 'undefined') {
    const activeEl = document.activeElement;
    triggerRef.current =
      activeEl instanceof HTMLElement &&
      activeEl !== document.body &&
      activeEl !== document.documentElement
        ? activeEl
        : null;
  }
  prevOpenRef.current = isOpen;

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
    const anim = animateGenieMenu(dialogEl, triggerRef.current, 'close', {
      durationMs: 840,
      expressive: true,
      silky: true,
    });
    if (anim) {
      animRef.current = anim;
      anim.onfinish = () => {
        if (animRef.current === anim) animRef.current = null;
        finishClose();
      };
      closeTimerRef.current = window.setTimeout(finishClose, 910);
    } else {
      finishClose();
    }
  }, [isOpen, isClosing, onClose]);

  useLayoutEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsClosing(false);
    animRef.current?.cancel();
    const anim = animateGenieMenu(dialogRef.current, triggerRef.current, 'open', {
      durationMs: 940,
      expressive: true,
      silky: true,
    });
    animRef.current = anim;
    if (anim) {
      anim.onfinish = () => {
        if (animRef.current === anim) animRef.current = null;
      };
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleRequestClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleRequestClose]);

  useEffect(() => {
    return () => {
      animRef.current?.cancel();
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const resolvedId = initialProfileId || profiles[0]?.id || '';
    setActiveProfileId(resolvedId);
    setActiveTab(initialTab || 'info');
    setFamilyHistoryFilterMemberId('all');
  }, [isOpen, initialProfileId, initialTab]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  useEffect(() => {
    if (!activeProfile) return;
    setEditName(activeProfile.name);
    setEditPhone(activeProfile.phone || '');
    setEditBirthday(activeProfile.birthday || '');
    setEditNotes(activeProfile.notes || '');
    setNewFamilyName(`عائلة ${activeProfile.name}`);
  }, [activeProfile?.id]);

  const activeFamily = useMemo(() => {
    if (!activeProfile) return null;
    if (activeProfile.familyId) {
      const byId = families.find((f) => f.id === activeProfile.familyId);
      if (byId) return byId;
    }
    return families.find((f) => f.members.some((m) => m.customerId === activeProfile.id)) || null;
  }, [activeProfile, families]);

  const isolatedInvoices = useMemo(
    () => (activeProfile ? getMemberIsolatedInvoices(activeProfile.id, customers) : []),
    [activeProfile, customers]
  );

  const memberFinances = useMemo(
    () => summarizeMemberFinances(isolatedInvoices),
    [isolatedInvoices]
  );

  const familyMembers = useMemo(
    () =>
      activeFamily ? getFamilyMembersWithStats(activeFamily, profiles, customers) : [],
    [activeFamily, profiles, customers]
  );

  const familyHistory = useMemo(
    () =>
      activeFamily ? getFamilyInvoiceHistory(activeFamily, profiles, customers) : [],
    [activeFamily, profiles, customers]
  );

  const filteredFamilyHistory = useMemo(() => {
    if (familyHistoryFilterMemberId === 'all') return familyHistory;
    return familyHistory.filter((entry) => entry.customerProfileId === familyHistoryFilterMemberId);
  }, [familyHistory, familyHistoryFilterMemberId]);

  const familyTotalFinances = useMemo(() => {
    return summarizeMemberFinances(familyHistory.map((h) => h.invoice));
  }, [familyHistory]);

  const availableProfilesToLink = useMemo(() => {
    if (!activeFamily) return [];
    const currentIds = new Set(activeFamily.members.map((m) => m.customerId));
    return profiles.filter((p) => !currentIds.has(p.id));
  }, [activeFamily, profiles]);

  if (!isOpen && !isClosing) return null;

  const switchToProfile = (profileId: string, nextTab?: ProfileTab) => {
    setActiveProfileId(profileId);
    onSelectProfileId?.(profileId);
    if (nextTab) setActiveTab(nextTab);
    setFamilyHistoryFilterMemberId('all');
  };

  const handleSaveProfileInfo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    if (!editName.trim()) {
      onToast('اكتب اسم العميل أولاً');
      return;
    }
    const updated = onUpdateProfileDetails(activeProfile.id, {
      name: editName.trim(),
      phone: editPhone.trim(),
      birthday: editBirthday.trim(),
      notes: editNotes.trim(),
    });
    if (updated) {
      setActiveProfileId(updated.id);
      onToast('تم حفظ بيانات العميل الفردية بنجاح');
    }
  };

  const handleCreateFamilySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile) return;
    const fam = onCreateFamilyGroup({
      familyName: newFamilyName.trim() || `عائلة ${activeProfile.name}`,
      primaryProfile: activeProfile,
      primaryRole: newFamilyPrimaryRole,
    });
    setActiveProfileId(fam.primaryCustomerId);
    onToast(`تم إنشاء ${fam.name} وتعيين ${activeProfile.name} كعميل أساسي`);
  };

  const handleJoinExistingFamily = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProfile || !joinExistingFamilyId) {
      onToast('اختر العائلة المراد الربط بها');
      return;
    }
    const fam = onLinkExistingToFamily({
      familyId: joinExistingFamilyId,
      profile: activeProfile,
      role: joinExistingRole,
    });
    setActiveProfileId(
      fam.members.find((m) => profiles.find((p) => p.id === m.customerId)?.name === activeProfile.name)
        ?.customerId || activeProfile.id
    );
    setJoinExistingFamilyId('');
    onToast(`تم ربط ${activeProfile.name} بـ ${fam.name}`);
  };

  const handleLinkOtherCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFamily || !linkMemberProfileId) {
      onToast('اختر عميلاً لربطه بالعائلة');
      return;
    }
    const targetProf = profiles.find((p) => p.id === linkMemberProfileId);
    if (!targetProf) return;
    onLinkExistingToFamily({
      familyId: activeFamily.id,
      profile: targetProf,
      role: linkMemberRole,
    });
    setLinkMemberProfileId('');
    onToast(`تم ربط ${targetProf.name} (${formatFamilyRelationshipLabel(linkMemberRole)}) بالعائلة`);
  };

  const handleAddBrandNewMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFamily) return;
    const trimmed = newMemberName.trim();
    if (!trimmed) {
      onToast('اكتب اسم فرد العائلة الجديد');
      return;
    }
    const { profile } = onAddNewFamilyMember({
      familyId: activeFamily.id,
      name: trimmed,
      phone: newMemberPhone.trim(),
      birthday: newMemberBirthday.trim(),
      role: newMemberRole,
      makePrimary: newMemberMakePrimary,
    });
    setNewMemberName('');
    setNewMemberPhone('');
    setNewMemberBirthday('');
    setNewMemberMakePrimary(false);
    onToast(`تمت إضافة ${profile.name} كفرد مستقل في العائلة`);
  };

  const latestRx: CustomerProfileDefaultRx | null = isolatedInvoices[0]
    ? {
        usageType: normalizeUsageType(isolatedInvoices[0].usageType),
        r: isolatedInvoices[0].r,
        l: isolatedInvoices[0].l,
        readingR: isolatedInvoices[0].readingR || null,
        readingL: isolatedInvoices[0].readingL || null,
        add: isolatedInvoices[0].add || '',
        ipd: isolatedInvoices[0].ipd || '',
      }
    : activeProfile?.defaultRx || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      className={`lg-genie-backdrop lg-modal-backdrop ${isClosing ? 'is-closing' : ''} fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-2.5 sm:p-4`}
      onClick={handleRequestClose}
    >
      <div
        ref={dialogRef}
        className={`lg-genie-dialog lg-modal-dialog ${isClosing ? 'is-closing pointer-events-none' : ''} w-full max-w-4xl max-h-[93vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#15232f] border border-slate-200 dark:border-slate-800 shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-gradient-to-br from-[#0d1722] via-[#15232f] to-[#1b3042] text-white px-5 py-4 border-b border-[#c9a24b]/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#e8cf8b] via-[#c9a24b] to-[#a8832f] text-white grid place-items-center shrink-0 shadow-md">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="profile-modal-title" className="text-base sm:text-lg font-extrabold truncate">
                  {activeProfile ? `ملف العميل: ${activeProfile.name}` : 'ملفات العملاء والعائلات'}
                </h2>
                {activeFamily && activeProfile && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#c9a24b]/25 border border-[#e8cf8b]/50 text-[#e8cf8b]">
                    {activeFamily.primaryCustomerId === activeProfile.id && (
                      <Crown className="w-3 h-3" />
                    )}
                    <span>
                      {activeFamily.name} ·{' '}
                      {formatFamilyRelationshipLabel(
                        activeFamily.members.find((m) => m.customerId === activeProfile.id)?.role ||
                          activeProfile.familyRole
                      )}
                    </span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-3">
                {activeProfile?.phone && (
                  <span dir="ltr" className="font-mono-num">
                    {activeProfile.phone}
                  </span>
                )}
                <span>سجل مستقل للفواتير والمقاسات والمدفوعات</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {profiles.length > 1 && (
              <select
                aria-label="الانتقال إلى ملف عميل آخر"
                value={activeProfile?.id || ''}
                onChange={(e) => switchToProfile(e.target.value)}
                className="min-h-[38px] max-w-[200px] px-2.5 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold text-white focus:outline-none focus:border-[#e8cf8b]"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id} className="text-slate-900">
                    {p.name}
                    {p.phone ? ` (${p.phone})` : ''}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              aria-label="إغلاق ملف العميل"
              className="min-h-[38px] min-w-[38px] rounded-xl bg-white/15 hover:bg-white/25 text-white grid place-items-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {!activeProfile ? (
          <div className="p-10 text-center space-y-3">
            <User className="w-12 h-12 text-[#c9a24b] mx-auto opacity-80" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد ملفات عملاء مسجلة بعد
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              أضف أول عميل أو فاتورة ليتم إنشاء ملفه الفردي وتفعيل الربط العائلي.
            </p>
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Navigation Tabs */}
            <div
              role="tablist"
              aria-label="أقسام ملف العميل والعائلة"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-2xl bg-[#f3f9fd] dark:bg-[#0d1722] p-1.5 border border-slate-200 dark:border-slate-800"
            >
              {(
                [
                  { id: 'info', label: 'البيانات والمقاسات', icon: User },
                  {
                    id: 'invoices',
                    label: `فواتير العضو (${isolatedInvoices.length})`,
                    icon: FileText,
                  },
                  {
                    id: 'family',
                    label: activeFamily
                      ? `العائلة (${familyMembers.length})`
                      : 'ربط / إنشاء عائلة',
                    icon: Users,
                  },
                  {
                    id: 'family-history',
                    label: activeFamily
                      ? `سجل فواتير العائلة (${familyHistory.length})`
                      : 'سجل العائلة',
                    icon: Glasses,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-white/70 dark:hover:bg-[#1b3042]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Isolated Member Info & Rx */}
            {activeTab === 'info' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={handleSaveProfileInfo}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f3f9fd]/60 dark:bg-[#0d1722]/60 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5">
                      <User className="w-4 h-4" />
                      <span>البيانات الشخصية المستقلة</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => onCreateInvoiceForProfile(activeProfile)}
                      className="min-h-[34px] px-3 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>فاتورة جديدة لهذا العميل</span>
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="profile-edit-name"
                      className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                    >
                      اسم العميل *
                    </label>
                    <input
                      id="profile-edit-name"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="profile-edit-phone"
                        className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                      >
                        رقم الهاتف الخاص
                      </label>
                      <input
                        id="profile-edit-phone"
                        dir="ltr"
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm text-right font-mono-num focus:outline-none focus:border-[#c9a24b]"
                      />
                      {settings?.phoneValidationEnabled !== false && editPhone.trim() && (() => {
                        const check = validateAndCheckPhoneDuplicate({
                          phone: editPhone,
                          customers,
                          profiles,
                          excludeProfileId: activeProfile.id,
                        });
                        if (!check.isFormatValid) {
                          return (
                            <p className="mt-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{lang === 'en' ? check.messageEn : check.messageAr}</span>
                            </p>
                          );
                        }
                        if (check.hasDuplicate) {
                          return (
                            <p className="mt-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{lang === 'en' ? check.duplicateMessageEn : check.duplicateMessageAr}</span>
                            </p>
                          );
                        }
                        return (
                          <p className="mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>{lang === 'en' ? check.messageEn : check.messageAr}</span>
                          </p>
                        );
                      })()}
                    </div>
                    <div>
                      <label
                        htmlFor="profile-edit-birthday"
                        className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                      >
                        تاريخ الميلاد
                      </label>
                      <input
                        id="profile-edit-birthday"
                        type="date"
                        value={editBirthday}
                        onChange={(e) => setEditBirthday(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm font-mono-num focus:outline-none focus:border-[#c9a24b]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="profile-edit-notes"
                      className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                    >
                      ملاحظات خاصة بالعميل
                    </label>
                    <textarea
                      id="profile-edit-notes"
                      rows={2}
                      maxLength={400}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm focus:outline-none focus:border-[#c9a24b]"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[40px] px-4 rounded-xl bg-[#1b3042] hover:bg-[#15232f] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-4 h-4 text-[#e8cf8b]" />
                    <span>حفظ بيانات الملف الفردي</span>
                  </button>
                </form>

                {/* Latest Prescriptions & Financial Summary */}
                <div className="space-y-3">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/60 p-4 space-y-2.5">
                    <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5">
                      <Glasses className="w-4 h-4" />
                      <span>آخر مقاسات النظارة المسجلة لهذا العميل</span>
                    </h3>
                    {latestRx ? (
                      <div className="space-y-2.5">
                        {latestRx.usageType && (
                          <span className="inline-block px-2.5 py-0.5 rounded-lg bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-xs font-bold">
                            الاستخدام: {USAGE_TYPE_LABELS[latestRx.usageType]}
                          </span>
                        )}
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 bg-[#f3f9fd]/70 dark:bg-[#15232f]" dir="ltr">
                          <p className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1 text-right">
                            {latestRx.usageType === 'distance_reading' ? 'مقاس المسافات' : 'المقاس الأساسي'}
                          </p>
                          <div className="grid grid-cols-4 gap-1.5 text-center font-mono-num text-xs">
                            <span className="font-bold text-slate-500">العين</span>
                            <span className="font-bold text-slate-500">SPH</span>
                            <span className="font-bold text-slate-500">CYL</span>
                            <span className="font-bold text-slate-500">AXIS</span>
                            <span className="font-bold text-[#c9a24b]">R</span>
                            <span>{latestRx.r[0]}</span>
                            <span>{latestRx.r[1]}</span>
                            <span>{latestRx.r[2]}</span>
                            <span className="font-bold text-[#c9a24b]">L</span>
                            <span>{latestRx.l[0]}</span>
                            <span>{latestRx.l[1]}</span>
                            <span>{latestRx.l[2]}</span>
                          </div>
                        </div>

                        {(hasRxTupleValues(latestRx.readingR) || hasRxTupleValues(latestRx.readingL)) && (
                          <div className="rounded-xl border border-[#c9a24b]/50 p-2.5 bg-[#fbf6ea] dark:bg-[#1b3042]/70" dir="ltr">
                            <p className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1 text-right">
                              مقاس القراءة المستقل
                            </p>
                            <div className="grid grid-cols-4 gap-1.5 text-center font-mono-num text-xs">
                              <span className="font-bold text-slate-500">العين</span>
                              <span className="font-bold text-slate-500">SPH</span>
                              <span className="font-bold text-slate-500">CYL</span>
                              <span className="font-bold text-slate-500">AXIS</span>
                              <span className="font-bold text-[#c9a24b]">R</span>
                              <span>{(latestRx.readingR || ['-', '-', '-'])[0]}</span>
                              <span>{(latestRx.readingR || ['-', '-', '-'])[1]}</span>
                              <span>{(latestRx.readingR || ['-', '-', '-'])[2]}</span>
                              <span className="font-bold text-[#c9a24b]">L</span>
                              <span>{(latestRx.readingL || ['-', '-', '-'])[0]}</span>
                              <span>{(latestRx.readingL || ['-', '-', '-'])[1]}</span>
                              <span>{(latestRx.readingL || ['-', '-', '-'])[2]}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        لم يتم تسجيل مقاسات نظارة لهذا العميل بعد.
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">فواتيره</div>
                      <div className="text-base font-extrabold tabular-nums">
                        {memberFinances.invoiceCount}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">الإجمالي</div>
                      <div className="text-base font-extrabold tabular-nums text-[#8f6c1e] dark:text-[#e8cf8b]">
                        {memberFinances.totalAmount}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">المدفوع</div>
                      <div className="text-base font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {memberFinances.paidAmount}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">المتبقي</div>
                      <div className="text-base font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                        {memberFinances.remainingAmount}
                      </div>
                    </div>
                  </div>

                  {/* Bring a Friend ("هات صاحبك") Referral Card */}
                  {settings?.referralEnabled !== false && (() => {
                    const refCode = activeProfile.referralCode || deriveCustomerReferralCode(activeProfile);
                    const invite = renderReferralInviteWhatsApp({
                      name: activeProfile.name,
                      phone: activeProfile.phone,
                      code: refCode,
                      settings: settings || { shopName: 'Mido Optics' },
                    });
                    return (
                      <div className="rounded-2xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1.5">
                            <Gift className="w-4 h-4" />
                            <span>{lang === 'en' ? 'Bring a Friend Referral' : 'برنامج «هات صاحبك»'}</span>
                          </span>
                          <span dir="ltr" className="font-mono-num text-xs font-extrabold px-2.5 py-0.5 rounded-lg bg-white dark:bg-[#0d1722] border border-[#c9a24b]/40">
                            {refCode}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                          <span>
                            {lang === 'en' ? 'Friends referred:' : 'الأصدقاء المسجلون:'}{' '}
                            <strong className="tabular-nums text-slate-900 dark:text-white">
                              {activeProfile.referralCount || 0}
                            </strong>
                          </span>
                          <span>
                            {lang === 'en' ? 'Points:' : 'نقاط الإحالة:'}{' '}
                            <strong className="tabular-nums text-emerald-700 dark:text-emerald-300">
                              {activeProfile.referralPoints || 0}
                            </strong>
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(refCode).catch(() => {});
                              onToast(`تم نسخ كود الإحالة: ${refCode}`);
                            }}
                            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5 text-[#c9a24b]" />
                            <span>{lang === 'en' ? 'Copy Code' : 'نسخ الكود'}</span>
                          </button>
                          {invite.waUrl && (
                            <a
                              href={invite.waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex-1 min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>{lang === 'en' ? 'Send on WhatsApp' : 'مشاركة على واتساب'}</span>
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Tab 2: Member Isolated Invoice History */}
            {activeTab === 'invoices' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                      فواتير وسجل مدفوعات {activeProfile.name} فقط
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      كل الفواتير والنظارات والمقاسات هنا تخص هذا العميل بشكل مستقل تماماً عن باقي العائلة.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCreateInvoiceForProfile(activeProfile)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة فاتورة جديدة</span>
                  </button>
                </div>

                {isolatedInvoices.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    لا توجد فواتير مسجلة باسم هذا العميل حتى الآن.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {isolatedInvoices.map((inv) => {
                      const rest = calculateRemaining(inv.total, inv.paid);
                      const items =
                        Array.isArray(inv.glassesItems) && inv.glassesItems.length > 0
                          ? inv.glassesItems
                          : null;
                      return (
                        <div
                          key={inv.id}
                          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f3f9fd]/50 dark:bg-[#0d1722]/70 p-3.5 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatArabicDateTime(inv.date)}
                              </span>
                              {inv.usageType && (
                                <span className="px-2 py-0.5 rounded-md bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold">
                                  {USAGE_TYPE_LABELS[inv.usageType]}
                                </span>
                              )}
                              {items && items.length > 1 && (
                                <span className="px-2 py-0.5 rounded-md bg-[#fbf6ea] dark:bg-[#1b3042] border border-[#c9a24b]/40 text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold">
                                  {items.length} نظارات
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                              {items
                                ? items
                                    .map((it, idx) => {
                                      const desc =
                                        [it.frame, it.lens].filter(Boolean).join(' · ') ||
                                        `نظارة #${idx + 1}`;
                                      return it.usageType
                                        ? `${desc} (${USAGE_TYPE_LABELS[it.usageType]})`
                                        : desc;
                                    })
                                    .join(' | ')
                                : [inv.frame, inv.lens].filter(Boolean).join(' · ') || '—'}
                            </p>
                            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                              <span>الإجمالي: <strong>{inv.total}</strong> ج.م</span>
                              <span className="text-emerald-600 dark:text-emerald-400">
                                المدفوع: <strong>{inv.paid}</strong> ج.م
                              </span>
                              <span
                                className={
                                  rest > 0
                                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                                    : 'text-emerald-600 dark:text-emerald-400 font-bold'
                                }
                              >
                                {rest > 0 ? `المتبقي: ${rest} ج.م` : 'خالص'}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onOpenInvoice(inv)}
                              className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                            >
                              <Printer className="w-3.5 h-3.5 text-[#c9a24b]" />
                              <span>الفاتورة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenOrder(inv)}
                              className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#c9a24b]" />
                              <span>الطلب</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditCustomerInvoice(inv)}
                              aria-label={`تعديل فاتورة ${inv.name}`}
                              className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#c9a24b]" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Family Account Management */}
            {activeTab === 'family' && (
              <div className="space-y-4">
                {!activeFamily ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Create New Family */}
                    <form
                      onSubmit={handleCreateFamilySubmit}
                      className="rounded-2xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-4 space-y-3"
                    >
                      <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5">
                        <Crown className="w-4 h-4" />
                        <span>إنشاء مجموعة عائلة جديدة</span>
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        يتم تعيين <strong>{activeProfile.name}</strong> كعميل أساسي للعائلة مع الحفاظ على استقلال ملفه.
                      </p>
                      <div>
                        <label
                          htmlFor="new-family-name"
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                        >
                          اسم العائلة *
                        </label>
                        <input
                          id="new-family-name"
                          required
                          value={newFamilyName}
                          onChange={(e) => setNewFamilyName(e.target.value)}
                          placeholder="مثال: عائلة أ. محمود"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm focus:outline-none focus:border-[#c9a24b]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="new-family-primary-role"
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                        >
                          صفة العميل الأساسي في العائلة
                        </label>
                        <select
                          id="new-family-primary-role"
                          value={newFamilyPrimaryRole}
                          onChange={(e) =>
                            setNewFamilyPrimaryRole(e.target.value as FamilyRelationship)
                          }
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-sm font-semibold focus:outline-none focus:border-[#c9a24b]"
                        >
                          {RELATIONSHIP_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="submit"
                        className="w-full min-h-[42px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إنشاء العائلة وربط العميل</span>
                      </button>
                    </form>

                    {/* Link to Existing Family */}
                    <form
                      onSubmit={handleJoinExistingFamily}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f3f9fd] dark:bg-[#0d1722]/70 p-4 space-y-3"
                    >
                      <h3 className="text-sm font-extrabold text-[#1b3042] dark:text-[#e8cf8b] flex items-center gap-1.5">
                        <Link2 className="w-4 h-4 text-[#c9a24b]" />
                        <span>ربط العميل بعائلة مسجلة</span>
                      </h3>
                      {families.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          لا توجد مجموعات عائلات أخرى مسجلة حتى الآن — أنشئ عائلة جديدة من النموذج المجاور.
                        </p>
                      ) : (
                        <>
                          <div>
                            <label
                              htmlFor="join-existing-family"
                              className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                            >
                              اختر العائلة
                            </label>
                            <select
                              id="join-existing-family"
                              value={joinExistingFamilyId}
                              onChange={(e) => setJoinExistingFamilyId(e.target.value)}
                              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm font-semibold focus:outline-none focus:border-[#c9a24b]"
                            >
                              <option value="">— اختر عائلة —</option>
                              {families.map((fam) => (
                                <option key={fam.id} value={fam.id}>
                                  {fam.name} ({fam.members.length} أفراد)
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor="join-existing-role"
                              className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1"
                            >
                              صلة القرابة
                            </label>
                            <select
                              id="join-existing-role"
                              value={joinExistingRole}
                              onChange={(e) =>
                                setJoinExistingRole(e.target.value as FamilyRelationship)
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-sm font-semibold focus:outline-none focus:border-[#c9a24b]"
                            >
                              {RELATIONSHIP_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <button
                            type="submit"
                            className="w-full min-h-[42px] px-4 rounded-xl bg-[#1b3042] hover:bg-[#15232f] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Link2 className="w-4 h-4 text-[#e8cf8b]" />
                            <span>ربط بهذه العائلة</span>
                          </button>
                        </>
                      )}
                    </form>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Active Family Banner & Members */}
                    <div className="rounded-2xl border border-[#c9a24b]/50 bg-[#fbf6ea] dark:bg-[#1a2936] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5">
                            <Users className="w-4 h-4" />
                            <span>{activeFamily.name}</span>
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mt-0.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>كل فرد يحتفظ برقم هاتفه ومقاساته وفواتيره ومدفوعاته منفصلة تماماً</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('family-history')}
                          className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#0d1722] border border-[#c9a24b]/60 text-xs font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>عرض سجل فواتير العائلة ({familyHistory.length})</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {familyMembers.map((member) => {
                          const isCurrent = member.profile.id === activeProfile.id;
                          return (
                            <div
                              key={member.profile.id}
                              className={`rounded-xl border p-3 space-y-2 transition-colors ${
                                isCurrent
                                  ? 'border-[#c9a24b] bg-white dark:bg-[#0d1722]'
                                  : 'border-slate-200 dark:border-slate-700 bg-white/85 dark:bg-[#0d1722]/70'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate">
                                      {member.profile.name}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-md bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold">
                                      {member.roleLabel}
                                    </span>
                                    {member.isPrimary && (
                                      <span className="px-2 py-0.5 rounded-md bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-[10px] font-bold inline-flex items-center gap-1">
                                        <Crown className="w-3 h-3" />
                                        <span>الأساسي</span>
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                                    <Phone className="w-3 h-3 text-[#c9a24b]" />
                                    <span dir="ltr" className="font-mono-num">
                                      {member.profile.phone || 'بدون هاتف'}
                                    </span>
                                    {member.profile.birthday && (
                                      <span>· {formatArabicBirthday(member.profile.birthday)}</span>
                                    )}
                                  </p>
                                </div>

                                {!isCurrent && (
                                  <button
                                    type="button"
                                    onClick={() => switchToProfile(member.profile.id, 'info')}
                                    className="min-h-[30px] px-2.5 rounded-lg bg-[#e3f2fb] dark:bg-[#1b3042] text-[11px] font-bold text-[#1b3042] dark:text-[#e8cf8b] cursor-pointer shrink-0"
                                  >
                                    فتح الملف
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                                  فواتيره: <strong>{member.finances.invoiceCount}</strong> · المتبقي:{' '}
                                  <strong>{member.finances.remainingAmount}</strong> ج.م
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <select
                                    aria-label={`تغيير صلة قرابة ${member.profile.name}`}
                                    value={member.role}
                                    onChange={(e) =>
                                      onUpdateMemberRole(
                                        activeFamily.id,
                                        member.profile.id,
                                        e.target.value as FamilyRelationship
                                      )
                                    }
                                    className="min-h-[28px] px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-[11px] font-semibold"
                                  >
                                    {RELATIONSHIP_OPTIONS.map((opt) => (
                                      <option key={opt.id} value={opt.id}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                  {!member.isPrimary && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onSetFamilyPrimary(activeFamily.id, member.profile.id);
                                        onToast(`تم تعيين ${member.profile.name} كعميل أساسي للعائلة`);
                                      }}
                                      title="تعيين كعميل أساسي"
                                      className="min-h-[28px] px-2 rounded-lg border border-[#c9a24b]/60 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] hover:bg-[#c9a24b]/10 cursor-pointer"
                                    >
                                      أساسي
                                    </button>
                                  )}
                                  {familyMembers.length > 1 && (
                                    <button
                                      type="button"
                                      aria-label={`إزالة ${member.profile.name} من العائلة`}
                                      onClick={() => {
                                        onUnlinkMember(activeFamily.id, member.profile.id);
                                        onToast(`تم فصل ${member.profile.name} عن العائلة مع حفظ فواتيره`);
                                      }}
                                      className="min-h-[28px] px-2 rounded-lg border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Link Existing Customer + Add New Member Forms */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Link existing customer */}
                      <form
                        onSubmit={handleLinkOtherCustomer}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f3f9fd] dark:bg-[#0d1722]/70 p-4 space-y-3"
                      >
                        <h4 className="text-xs font-extrabold text-[#1b3042] dark:text-[#e8cf8b] flex items-center gap-1.5">
                          <Link2 className="w-4 h-4 text-[#c9a24b]" />
                          <span>ربط عميل مسجل بالعائلة</span>
                        </h4>
                        <select
                          aria-label="اختيار عميل مسجل لربطه بالعائلة"
                          value={linkMemberProfileId}
                          onChange={(e) => setLinkMemberProfileId(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold"
                        >
                          <option value="">
                            {availableProfilesToLink.length > 0
                              ? '— اختر عميل مسجل لإضافته —'
                              : 'جميع العملاء المسجلين مرتبطون بالفعل'}
                          </option>
                          {availableProfilesToLink.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                              {p.phone ? ` (${p.phone})` : ''}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="صلة القرابة للعميل المختار"
                          value={linkMemberRole}
                          onChange={(e) => setLinkMemberRole(e.target.value as FamilyRelationship)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold"
                        >
                          {RELATIONSHIP_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          disabled={!linkMemberProfileId}
                          className="w-full min-h-[40px] px-4 rounded-xl bg-[#1b3042] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5 text-[#e8cf8b]" />
                          <span>ربط العميل بالعائلة</span>
                        </button>
                      </form>

                      {/* Add new family member directly */}
                      <form
                        onSubmit={handleAddBrandNewMember}
                        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#f3f9fd] dark:bg-[#0d1722]/70 p-4 space-y-3"
                      >
                        <h4 className="text-xs font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] flex items-center gap-1.5">
                          <UserPlus className="w-4 h-4" />
                          <span>إضافة فرد عائلة جديد مباشرة</span>
                        </h4>
                        <input
                          required
                          placeholder="اسم فرد العائلة الجديد *"
                          value={newMemberName}
                          onChange={(e) => setNewMemberName(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs focus:outline-none focus:border-[#c9a24b]"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            dir="ltr"
                            type="tel"
                            placeholder="رقم الهاتف"
                            value={newMemberPhone}
                            onChange={(e) => setNewMemberPhone(e.target.value)}
                            className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs text-right font-mono-num focus:outline-none focus:border-[#c9a24b]"
                          />
                          <select
                            aria-label="صلة قرابة الفرد الجديد"
                            value={newMemberRole}
                            onChange={(e) =>
                              setNewMemberRole(e.target.value as FamilyRelationship)
                            }
                            className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-semibold"
                          >
                            {RELATIONSHIP_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="date"
                            aria-label="تاريخ ميلاد الفرد الجديد"
                            value={newMemberBirthday}
                            onChange={(e) => setNewMemberBirthday(e.target.value)}
                            className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-mono-num"
                          />
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={newMemberMakePrimary}
                              onChange={(e) => setNewMemberMakePrimary(e.target.checked)}
                              className="rounded border-slate-300 accent-[#c9a24b]"
                            />
                            <span>تعيين كأساسي</span>
                          </label>
                        </div>
                        <button
                          type="submit"
                          className="w-full min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>إضافة الفرد الجديد للعائلة</span>
                        </button>
                      </form>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Tab 4: Family Invoice History */}
            {activeTab === 'family-history' && (
              <div className="space-y-3">
                {!activeFamily ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
                    <Users className="w-9 h-9 text-[#c9a24b] mx-auto opacity-80" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      هذا العميل غير مرتبط بعائلة بعد
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      أنشئ مجموعة عائلة أو اربط العميل بعائلة قائمة من تبويب «ربط / إنشاء عائلة» لعرض سجل فواتير العائلة بالكامل.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('family')}
                      className="mt-2 min-h-[38px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold cursor-pointer"
                    >
                      الانتقال لإدارة العائلة
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c9a24b]/45 bg-[#fbf6ea] dark:bg-[#1a2936] p-3.5">
                      <div>
                        <h3 className="text-sm font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b]">
                          سجل فواتير {activeFamily.name}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          يعرض جميع فواتير أفراد العائلة مع إظهار اسم كل عميل وبياناته المنفصلة بوضوح.
                        </p>
                      </div>
                      <select
                        aria-label="تصفية سجل فواتير العائلة حسب الفرد"
                        value={familyHistoryFilterMemberId}
                        onChange={(e) => setFamilyHistoryFilterMemberId(e.target.value)}
                        className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1722] text-xs font-bold"
                      >
                        <option value="all">جميع أفراد العائلة ({familyHistory.length})</option>
                        {familyMembers.map((m) => (
                          <option key={m.profile.id} value={m.profile.id}>
                            {m.profile.name} — {m.roleLabel} ({m.finances.invoiceCount})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                        <div className="text-[11px] text-slate-500">فواتير العائلة</div>
                        <div className="text-base font-extrabold tabular-nums">
                          {familyTotalFinances.invoiceCount}
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                        <div className="text-[11px] text-slate-500">إجمالي العائلة</div>
                        <div className="text-base font-extrabold tabular-nums text-[#8f6c1e] dark:text-[#e8cf8b]">
                          {familyTotalFinances.totalAmount} ج.م
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                        <div className="text-[11px] text-slate-500">المدفوع</div>
                        <div className="text-base font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {familyTotalFinances.paidAmount} ج.م
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 text-center bg-[#f3f9fd] dark:bg-[#0d1722]">
                        <div className="text-[11px] text-slate-500">المتبقي</div>
                        <div className="text-base font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
                          {familyTotalFinances.remainingAmount} ج.م
                        </div>
                      </div>
                    </div>

                    {filteredFamilyHistory.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
                        لا توجد فواتير مسجلة ضمن هذا الاختيار حتى الآن.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {filteredFamilyHistory.map((entry) => {
                          const inv = entry.invoice;
                          const rest = calculateRemaining(inv.total, inv.paid);
                          return (
                            <div
                              key={inv.id}
                              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1722]/80 p-3.5 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => switchToProfile(entry.customerProfileId, 'invoices')}
                                    className="font-extrabold text-sm text-[#1b3042] dark:text-[#e8cf8b] hover:underline cursor-pointer"
                                  >
                                    {entry.customerName}
                                  </button>
                                  <span className="px-2 py-0.5 rounded-md bg-[#e3f2fb] dark:bg-[#1b3042] text-[#8f6c1e] dark:text-[#e8cf8b] text-[11px] font-bold">
                                    {entry.familyRoleLabel}
                                  </span>
                                  {entry.isPrimary && (
                                    <span className="px-2 py-0.5 rounded-md bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-[10px] font-bold inline-flex items-center gap-1">
                                      <Crown className="w-3 h-3" />
                                      <span>الأساسي</span>
                                    </span>
                                  )}
                                  {entry.customerPhone && (
                                    <span dir="ltr" className="font-mono-num text-[11px] text-slate-500">
                                      {entry.customerPhone}
                                    </span>
                                  )}
                                  <span className="text-[11px] text-slate-400 tabular-nums">
                                    · {formatArabicDateTime(inv.date)}
                                  </span>
                                </div>

                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  {entry.glassesSummary}
                                </p>

                                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                                  <span>الإجمالي: <strong>{inv.total}</strong> ج.م</span>
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    المدفوع: <strong>{inv.paid}</strong> ج.م
                                  </span>
                                  <span
                                    className={
                                      rest > 0
                                        ? 'text-amber-600 dark:text-amber-400 font-bold'
                                        : 'text-emerald-600 dark:text-emerald-400 font-bold'
                                    }
                                  >
                                    {rest > 0 ? `المتبقي: ${rest} ج.م` : 'خالص'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onOpenInvoice(inv)}
                                  className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                                >
                                  <Printer className="w-3.5 h-3.5 text-[#c9a24b]" />
                                  <span>الفاتورة</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenOrder(inv)}
                                  className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                                >
                                  <Eye className="w-3.5 h-3.5 text-[#c9a24b]" />
                                  <span>الطلب</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
