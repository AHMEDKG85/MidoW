import {
  CustomerProfile,
  CustomerProfileDefaultRx,
  CustomerRecord,
  FAMILY_RELATIONSHIP_LABELS,
  FamilyGroup,
  FamilyMemberLink,
  FamilyRelationship,
  InvoiceGlassesItem,
  USAGE_TYPE_LABELS,
} from '../types/optics';
import {
  calculateRemaining,
  clampNumber,
  generateToken,
  normalizeUsageType,
  sanitizeAddPower,
  sanitizeBirthday,
  sanitizeEyeTuple,
  sanitizeId,
  sanitizeIpd,
} from './optics';

export function generateCustomerProfileId(): string {
  return `cp_${Date.now()}_${generateToken(4)}`;
}

export function generateFamilyId(): string {
  return `fam_${Date.now()}_${generateToken(4)}`;
}

export function normalizeFamilyRelationship(raw: unknown): FamilyRelationship | '' {
  if (
    raw === 'father' ||
    raw === 'mother' ||
    raw === 'brother' ||
    raw === 'sister' ||
    raw === 'son'
  ) {
    return raw;
  }
  return '';
}

export function formatFamilyRelationshipLabel(role: FamilyRelationship | '' | undefined): string {
  if (!role) return 'عضو';
  return FAMILY_RELATIONSHIP_LABELS[role] || 'عضو';
}

export function hasRxTupleValues(tuple: [string, string, string] | null | undefined): boolean {
  if (!Array.isArray(tuple)) return false;
  return tuple.some((cell) => {
    const val = String(cell ?? '').trim();
    return Boolean(val && val !== '-');
  });
}

export function sanitizeProfileDefaultRx(raw: unknown): CustomerProfileDefaultRx | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const r = sanitizeEyeTuple(obj.r);
  const l = sanitizeEyeTuple(obj.l);
  const readingR = obj.readingR ? sanitizeEyeTuple(obj.readingR) : null;
  const readingL = obj.readingL ? sanitizeEyeTuple(obj.readingL) : null;
  const add = sanitizeAddPower(obj.add);
  const ipd = sanitizeIpd(obj.ipd);
  const usageType = normalizeUsageType(obj.usageType);
  if (
    !usageType &&
    !hasRxTupleValues(r) &&
    !hasRxTupleValues(l) &&
    !hasRxTupleValues(readingR) &&
    !hasRxTupleValues(readingL) &&
    !add &&
    !ipd
  ) {
    return null;
  }
  return {
    usageType,
    r,
    l,
    readingR: readingR && hasRxTupleValues(readingR) ? readingR : null,
    readingL: readingL && hasRxTupleValues(readingL) ? readingL : null,
    ...(add ? { add } : {}),
    ...(ipd ? { ipd } : {}),
  };
}

export function normalizeCustomerProfile(raw: unknown): CustomerProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name ?? '').trim().slice(0, 120);
  if (!name) return null;
  const createdAtMs =
    typeof obj.createdAtMs === 'number' && Number.isFinite(obj.createdAtMs) && obj.createdAtMs >= 0
      ? Math.trunc(obj.createdAtMs)
      : Date.now();
  const updatedAtMs =
    typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs) && obj.updatedAtMs >= 0
      ? Math.trunc(obj.updatedAtMs)
      : createdAtMs;

  const familyIdRaw = String(obj.familyId ?? '').trim();
  const familyId = familyIdRaw ? sanitizeId(familyIdRaw, 'fam') : '';
  const familyRole = normalizeFamilyRelationship(obj.familyRole);
  const notes = String(obj.notes ?? '').trim().slice(0, 400);

  const referralCode = String(obj.referralCode ?? '').trim().toUpperCase().slice(0, 32);
  const referralPoints = Number.isFinite(Number(obj.referralPoints)) && Number(obj.referralPoints) >= 0
    ? Math.trunc(Number(obj.referralPoints))
    : undefined;
  const referralCount = Number.isFinite(Number(obj.referralCount)) && Number(obj.referralCount) >= 0
    ? Math.trunc(Number(obj.referralCount))
    : undefined;

  return {
    id: sanitizeId(obj.id, 'cp'),
    ownerId: obj.ownerId ? String(obj.ownerId).slice(0, 128) : undefined,
    name,
    phone: String(obj.phone ?? '').trim().slice(0, 30),
    birthday: sanitizeBirthday(obj.birthday),
    familyId,
    familyRole,
    defaultRx: sanitizeProfileDefaultRx(obj.defaultRx),
    ...(notes ? { notes } : {}),
    ...(referralCode ? { referralCode } : {}),
    ...(referralPoints !== undefined ? { referralPoints } : {}),
    ...(referralCount !== undefined ? { referralCount } : {}),
    createdAtMs,
    updatedAtMs,
    isVirtual: Boolean(obj.isVirtual),
  };
}

export function normalizeFamilyGroup(raw: unknown): FamilyGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name ?? '').trim().slice(0, 120);
  if (!name) return null;

  const createdAtMs =
    typeof obj.createdAtMs === 'number' && Number.isFinite(obj.createdAtMs) && obj.createdAtMs >= 0
      ? Math.trunc(obj.createdAtMs)
      : Date.now();
  const updatedAtMs =
    typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs) && obj.updatedAtMs >= 0
      ? Math.trunc(obj.updatedAtMs)
      : createdAtMs;

  const seenIds = new Set<string>();
  const members: FamilyMemberLink[] = [];
  if (Array.isArray(obj.members)) {
    for (const item of obj.members.slice(0, 30)) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const customerId = String(m.customerId ?? '').trim();
      if (!customerId) continue;
      const cleanId = sanitizeId(customerId, 'cp');
      if (seenIds.has(cleanId)) continue;
      seenIds.add(cleanId);
      const role = normalizeFamilyRelationship(m.role) || 'son';
      const addedAtMs =
        typeof m.addedAtMs === 'number' && Number.isFinite(m.addedAtMs) && m.addedAtMs >= 0
          ? Math.trunc(m.addedAtMs)
          : createdAtMs;
      members.push({ customerId: cleanId, role, addedAtMs });
    }
  }

  const primaryRaw = String(obj.primaryCustomerId ?? '').trim();
  const primaryCustomerId = primaryRaw
    ? sanitizeId(primaryRaw, 'cp')
    : members[0]?.customerId || '';

  const notes = String(obj.notes ?? '').trim().slice(0, 400);

  return {
    id: sanitizeId(obj.id, 'fam'),
    ownerId: obj.ownerId ? String(obj.ownerId).slice(0, 128) : undefined,
    name,
    primaryCustomerId,
    members,
    ...(notes ? { notes } : {}),
    createdAtMs,
    updatedAtMs,
  };
}

function normalizePhoneMatchKey(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Produces an isolated view of all customer profiles without ever merging distinct individuals.
 * - Persisted `CustomerProfile` records are always included as distinct entities.
 * - Legacy invoices without `customerProfileId` get isolated individual virtual profiles keyed by
 *   exact `(name + normalizedPhone)` when phone is non-empty, or strictly by unique invoice id
 *   when phone is empty (so unrelated names with blank phones never collapse together).
 */
export function deriveCustomerProfilesView(
  persistedProfiles: CustomerProfile[],
  customers: CustomerRecord[]
): CustomerProfile[] {
  const map = new Map<string, CustomerProfile>();
  for (const profile of persistedProfiles) {
    map.set(profile.id, { ...profile, isVirtual: false });
  }

  // Index persisted profiles by exact (normalized name + phone) ONLY for legacy invoice enrichment,
  // never collapsing existing distinct persisted profiles.
  const sortedCustomers = customers
    .slice()
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  for (const inv of sortedCustomers) {
    const explicitId = String(inv.customerProfileId ?? '').trim();
    if (explicitId) {
      if (!map.has(explicitId)) {
        const ts = Date.parse(inv.date) || Date.now();
        map.set(explicitId, {
          id: explicitId,
          ownerId: inv.ownerId,
          name: inv.name,
          phone: inv.phone || '',
          birthday: inv.birthday || '',
          familyId: inv.familyId || '',
          familyRole: inv.familyRole || '',
          defaultRx: sanitizeProfileDefaultRx({
            usageType: inv.usageType,
            r: inv.r,
            l: inv.l,
            readingR: inv.readingR,
            readingL: inv.readingL,
            add: inv.add,
            ipd: inv.ipd,
          }),
          createdAtMs: ts,
          updatedAtMs: ts,
          isVirtual: true,
        });
      }
      continue;
    }

    const phoneKey = normalizePhoneMatchKey(inv.phone);
    const nameKey = inv.name.trim().toLowerCase();
    const virtualId = phoneKey
      ? `legacy_${sanitizeId(`${nameKey}_${phoneKey}`, 'c').slice(0, 52)}`
      : `legacy_inv_${sanitizeId(inv.id, 'c').slice(0, 50)}`;

    if (!map.has(virtualId)) {
      const ts = Date.parse(inv.date) || Date.now();
      map.set(virtualId, {
        id: virtualId,
        ownerId: inv.ownerId,
        name: inv.name,
        phone: inv.phone || '',
        birthday: inv.birthday || '',
        familyId: inv.familyId || '',
        familyRole: inv.familyRole || '',
        defaultRx: sanitizeProfileDefaultRx({
          usageType: inv.usageType,
          r: inv.r,
          l: inv.l,
          readingR: inv.readingR,
          readingL: inv.readingL,
          add: inv.add,
          ipd: inv.ipd,
        }),
        createdAtMs: ts,
        updatedAtMs: ts,
        isVirtual: true,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function resolveInvoiceProfileId(
  invoice: Pick<CustomerRecord, 'id' | 'name' | 'phone' | 'customerProfileId'>
): string {
  const explicit = String(invoice.customerProfileId ?? '').trim();
  if (explicit) return explicit;
  const phoneKey = normalizePhoneMatchKey(invoice.phone);
  const nameKey = invoice.name.trim().toLowerCase();
  if (phoneKey) {
    return `legacy_${sanitizeId(`${nameKey}_${phoneKey}`, 'c').slice(0, 52)}`;
  }
  return `legacy_inv_${sanitizeId(invoice.id, 'c').slice(0, 50)}`;
}

export function getMemberIsolatedInvoices(
  profileId: string,
  customers: CustomerRecord[]
): CustomerRecord[] {
  const cleanTarget = String(profileId || '').trim();
  if (!cleanTarget) return [];
  return customers
    .filter((c) => resolveInvoiceProfileId(c) === cleanTarget)
    .slice()
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export interface MemberFinanceSummary {
  invoiceCount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  glassesCount: number;
}

export function summarizeMemberFinances(invoices: CustomerRecord[]): MemberFinanceSummary {
  let totalAmount = 0;
  let paidAmount = 0;
  let remainingAmount = 0;
  let glassesCount = 0;

  for (const inv of invoices) {
    const total = clampNumber(inv.total);
    const paid = clampNumber(inv.paid);
    totalAmount += total;
    paidAmount += paid;
    remainingAmount += Math.max(0, calculateRemaining(total, paid));
    glassesCount +=
      Array.isArray(inv.glassesItems) && inv.glassesItems.length > 0
        ? inv.glassesItems.length
        : 1;
  }

  return {
    invoiceCount: invoices.length,
    totalAmount: Math.round(totalAmount * 100) / 100,
    paidAmount: Math.round(paidAmount * 100) / 100,
    remainingAmount: Math.round(remainingAmount * 100) / 100,
    glassesCount,
  };
}

export interface FamilyMemberStats {
  profile: CustomerProfile;
  role: FamilyRelationship;
  roleLabel: string;
  isPrimary: boolean;
  addedAtMs: number;
  invoices: CustomerRecord[];
  finances: MemberFinanceSummary;
  latestRx: CustomerProfileDefaultRx | null;
}

export function getFamilyMembersWithStats(
  family: FamilyGroup,
  profiles: CustomerProfile[],
  customers: CustomerRecord[]
): FamilyMemberStats[] {
  const profileMap = new Map(profiles.map((p) => [p.id, p]));
  const result: FamilyMemberStats[] = [];

  for (const link of family.members) {
    const prof = profileMap.get(link.customerId);
    if (!prof) continue;
    const invoices = getMemberIsolatedInvoices(prof.id, customers);
    const finances = summarizeMemberFinances(invoices);
    const newestInvoice = invoices[0];
    const latestRx = newestInvoice
      ? sanitizeProfileDefaultRx({
          usageType: newestInvoice.usageType,
          r: newestInvoice.r,
          l: newestInvoice.l,
          readingR: newestInvoice.readingR,
          readingL: newestInvoice.readingL,
          add: newestInvoice.add,
          ipd: newestInvoice.ipd,
        }) || prof.defaultRx || null
      : prof.defaultRx || null;

    result.push({
      profile: prof,
      role: link.role,
      roleLabel: formatFamilyRelationshipLabel(link.role),
      isPrimary: family.primaryCustomerId === prof.id,
      addedAtMs: link.addedAtMs,
      invoices,
      finances,
      latestRx,
    });
  }

  return result.sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.addedAtMs - b.addedAtMs;
  });
}

export interface FamilyInvoiceHistoryEntry {
  invoice: CustomerRecord;
  customerProfileId: string;
  customerName: string;
  customerPhone: string;
  familyRole: FamilyRelationship;
  familyRoleLabel: string;
  isPrimary: boolean;
  glassesSummary: string;
}

export function getFamilyInvoiceHistory(
  family: FamilyGroup,
  profiles: CustomerProfile[],
  customers: CustomerRecord[]
): FamilyInvoiceHistoryEntry[] {
  const membersStats = getFamilyMembersWithStats(family, profiles, customers);
  const memberById = new Map(membersStats.map((m) => [m.profile.id, m]));
  const entries: FamilyInvoiceHistoryEntry[] = [];

  for (const inv of customers) {
    const profileId = resolveInvoiceProfileId(inv);
    const member = memberById.get(profileId);
    if (!member && inv.familyId !== family.id) continue;

    const resolvedRole = member?.role || normalizeFamilyRelationship(inv.familyRole) || 'son';
    const items = Array.isArray(inv.glassesItems) && inv.glassesItems.length > 0 ? inv.glassesItems : null;
    const glassesSummary = items
      ? items
          .map((item: InvoiceGlassesItem, idx: number) => {
            const usage = item.usageType ? ` (${USAGE_TYPE_LABELS[item.usageType]})` : '';
            const label = [item.frame, item.lens].filter(Boolean).join(' · ') || `نظارة ${idx + 1}`;
            return `${label}${usage}`;
          })
          .join(' | ')
      : `${[inv.frame, inv.lens].filter(Boolean).join(' · ') || '—'}${
          inv.usageType ? ` (${USAGE_TYPE_LABELS[inv.usageType]})` : ''
        }`;

    entries.push({
      invoice: inv,
      customerProfileId: profileId,
      customerName: member?.profile.name || inv.name,
      customerPhone: member?.profile.phone || inv.phone,
      familyRole: resolvedRole,
      familyRoleLabel: formatFamilyRelationshipLabel(resolvedRole),
      isPrimary: family.primaryCustomerId === profileId,
      glassesSummary,
    });
  }

  return entries.sort((a, b) => Date.parse(b.invoice.date) - Date.parse(a.invoice.date));
}

export interface FamilyMutationResult {
  nextFamilies: FamilyGroup[];
  nextProfiles: CustomerProfile[];
  nextCustomers: CustomerRecord[];
  touchedFamily: FamilyGroup;
  touchedProfiles: CustomerProfile[];
  touchedCustomers: CustomerRecord[];
}

/**
 * Promotes a virtual legacy customer profile to a real CustomerProfile while remapping any matching legacy invoices
 * so that linking / creating a family never duplicates or splits existing invoices.
 */
export function ensureMaterializedProfile(params: {
  profile: CustomerProfile;
  profiles: CustomerProfile[];
  customers: CustomerRecord[];
  ownerId?: string;
  nowMs?: number;
}): {
  materialized: CustomerProfile;
  nextProfiles: CustomerProfile[];
  nextCustomers: CustomerRecord[];
  touchedCustomers: CustomerRecord[];
} {
  const { profile, profiles, customers, ownerId, nowMs = Date.now() } = params;
  const isAlreadyPersisted = profiles.some((p) => p.id === profile.id && !profile.isVirtual);
  if (isAlreadyPersisted) {
    return {
      materialized: profile,
      nextProfiles: profiles,
      nextCustomers: customers,
      touchedCustomers: [],
    };
  }

  const newId = profile.id.startsWith('legacy_') ? generateCustomerProfileId() : profile.id;
  const materialized: CustomerProfile = {
    ...profile,
    id: newId,
    ownerId: profile.ownerId || ownerId,
    isVirtual: false,
    updatedAtMs: nowMs,
  };

  const nextProfiles = profiles.some((p) => p.id === newId)
    ? profiles.map((p) => (p.id === newId ? materialized : p))
    : [materialized, ...profiles];

  const touchedCustomers: CustomerRecord[] = [];
  const nextCustomers = customers.map((inv) => {
    const resolved = resolveInvoiceProfileId(inv);
    if (resolved === profile.id) {
      const patched: CustomerRecord = { ...inv, customerProfileId: newId };
      touchedCustomers.push(patched);
      return patched;
    }
    return inv;
  });

  return { materialized, nextProfiles, nextCustomers, touchedCustomers };
}

export function createFamilyGroupState(params: {
  families: FamilyGroup[];
  profiles: CustomerProfile[];
  customers: CustomerRecord[];
  familyName: string;
  primaryProfile: CustomerProfile;
  primaryRole: FamilyRelationship;
  additionalMembers?: Array<{ profile: CustomerProfile; role: FamilyRelationship }>;
  notes?: string;
  ownerId?: string;
  nowMs?: number;
}): FamilyMutationResult {
  const nowMs = params.nowMs ?? Date.now();
  const cleanName = params.familyName.trim().slice(0, 120) || `عائلة ${params.primaryProfile.name}`;
  const cleanNotes = String(params.notes ?? '').trim().slice(0, 400);

  let workingProfiles = [...params.profiles];
  let workingCustomers = [...params.customers];
  const touchedProfilesMap = new Map<string, CustomerProfile>();
  const touchedCustomersMap = new Map<string, CustomerRecord>();

  const primaryMat = ensureMaterializedProfile({
    profile: params.primaryProfile,
    profiles: workingProfiles,
    customers: workingCustomers,
    ownerId: params.ownerId,
    nowMs,
  });
  workingProfiles = primaryMat.nextProfiles;
  workingCustomers = primaryMat.nextCustomers;
  for (const tc of primaryMat.touchedCustomers) touchedCustomersMap.set(tc.id, tc);

  const familyId = generateFamilyId();
  const members: FamilyMemberLink[] = [
    {
      customerId: primaryMat.materialized.id,
      role: params.primaryRole,
      addedAtMs: nowMs,
    },
  ];

  // Remove member from any previous family list if reassigned cleanly
  const memberRoleMap = new Map<string, FamilyRelationship>([
    [primaryMat.materialized.id, params.primaryRole],
  ]);

  for (const extra of params.additionalMembers || []) {
    const mat = ensureMaterializedProfile({
      profile: extra.profile,
      profiles: workingProfiles,
      customers: workingCustomers,
      ownerId: params.ownerId,
      nowMs,
    });
    workingProfiles = mat.nextProfiles;
    workingCustomers = mat.nextCustomers;
    for (const tc of mat.touchedCustomers) touchedCustomersMap.set(tc.id, tc);

    if (!memberRoleMap.has(mat.materialized.id)) {
      memberRoleMap.set(mat.materialized.id, extra.role);
      members.push({
        customerId: mat.materialized.id,
        role: extra.role,
        addedAtMs: nowMs,
      });
    }
  }

  workingProfiles = workingProfiles.map((p) => {
    const role = memberRoleMap.get(p.id);
    if (!role) return p;
    const updated: CustomerProfile = {
      ...p,
      familyId,
      familyRole: role,
      updatedAtMs: nowMs,
    };
    touchedProfilesMap.set(updated.id, updated);
    return updated;
  });

  workingCustomers = workingCustomers.map((c) => {
    const role = c.customerProfileId ? memberRoleMap.get(c.customerProfileId) : undefined;
    if (!role) return c;
    const updated: CustomerRecord = {
      ...c,
      familyId,
      familyRole: role,
    };
    touchedCustomersMap.set(updated.id, updated);
    return updated;
  });

  const newFamily: FamilyGroup = {
    id: familyId,
    ownerId: params.ownerId,
    name: cleanName,
    primaryCustomerId: primaryMat.materialized.id,
    members,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  return {
    nextFamilies: [newFamily, ...params.families],
    nextProfiles: workingProfiles,
    nextCustomers: workingCustomers,
    touchedFamily: newFamily,
    touchedProfiles: Array.from(touchedProfilesMap.values()),
    touchedCustomers: Array.from(touchedCustomersMap.values()),
  };
}

export function linkCustomerToFamilyState(params: {
  families: FamilyGroup[];
  profiles: CustomerProfile[];
  customers: CustomerRecord[];
  familyId: string;
  profile: CustomerProfile;
  role: FamilyRelationship;
  makePrimary?: boolean;
  ownerId?: string;
  nowMs?: number;
}): FamilyMutationResult {
  const nowMs = params.nowMs ?? Date.now();
  const targetFamily = params.families.find((f) => f.id === params.familyId);
  if (!targetFamily) {
    throw new Error('لم يتم العثور على العائلة المطلوبة');
  }

  const mat = ensureMaterializedProfile({
    profile: params.profile,
    profiles: params.profiles,
    customers: params.customers,
    ownerId: params.ownerId,
    nowMs,
  });

  const memberId = mat.materialized.id;
  const touchedCustomersMap = new Map<string, CustomerRecord>(
    mat.touchedCustomers.map((c) => [c.id, c])
  );

  // Strip member from any previous family cleanly
  let nextFamilies = params.families.map((fam) => {
    if (fam.id === targetFamily.id) return fam;
    if (!fam.members.some((m) => m.customerId === memberId)) return fam;
    const filtered = fam.members.filter((m) => m.customerId !== memberId);
    return {
      ...fam,
      members: filtered,
      primaryCustomerId:
        fam.primaryCustomerId === memberId ? filtered[0]?.customerId || '' : fam.primaryCustomerId,
      updatedAtMs: nowMs,
    };
  });

  const existsInTarget = targetFamily.members.some((m) => m.customerId === memberId);
  const nextMembers = existsInTarget
    ? targetFamily.members.map((m) =>
        m.customerId === memberId ? { ...m, role: params.role } : m
      )
    : [...targetFamily.members, { customerId: memberId, role: params.role, addedAtMs: nowMs }];

  const updatedFamily: FamilyGroup = {
    ...targetFamily,
    members: nextMembers,
    primaryCustomerId:
      params.makePrimary || !targetFamily.primaryCustomerId
        ? memberId
        : targetFamily.primaryCustomerId,
    updatedAtMs: nowMs,
  };

  nextFamilies = nextFamilies.map((f) => (f.id === updatedFamily.id ? updatedFamily : f));

  const updatedProfile: CustomerProfile = {
    ...mat.materialized,
    familyId: updatedFamily.id,
    familyRole: params.role,
    updatedAtMs: nowMs,
  };
  const nextProfiles = mat.nextProfiles.map((p) => (p.id === memberId ? updatedProfile : p));

  const nextCustomers = mat.nextCustomers.map((c) => {
    if (c.customerProfileId !== memberId) return c;
    const patched: CustomerRecord = {
      ...c,
      familyId: updatedFamily.id,
      familyRole: params.role,
    };
    touchedCustomersMap.set(patched.id, patched);
    return patched;
  });

  return {
    nextFamilies,
    nextProfiles,
    nextCustomers,
    touchedFamily: updatedFamily,
    touchedProfiles: [updatedProfile],
    touchedCustomers: Array.from(touchedCustomersMap.values()),
  };
}

export function setFamilyPrimaryCustomerState(params: {
  families: FamilyGroup[];
  profiles: CustomerProfile[];
  customers: CustomerRecord[];
  familyId: string;
  primaryCustomerId: string;
  nowMs?: number;
}): FamilyMutationResult {
  const nowMs = params.nowMs ?? Date.now();
  const target = params.families.find((f) => f.id === params.familyId);
  if (!target) {
    throw new Error('لم يتم العثور على العائلة المطلوبة');
  }
  const updatedFamily: FamilyGroup = {
    ...target,
    primaryCustomerId: params.primaryCustomerId,
    updatedAtMs: nowMs,
  };
  return {
    nextFamilies: params.families.map((f) => (f.id === updatedFamily.id ? updatedFamily : f)),
    nextProfiles: params.profiles,
    nextCustomers: params.customers,
    touchedFamily: updatedFamily,
    touchedProfiles: [],
    touchedCustomers: [],
  };
}

export function unlinkCustomerFromFamilyState(params: {
  families: FamilyGroup[];
  profiles: CustomerProfile[];
  customers: CustomerRecord[];
  familyId: string;
  profileId: string;
  nowMs?: number;
}): FamilyMutationResult {
  const nowMs = params.nowMs ?? Date.now();
  const target = params.families.find((f) => f.id === params.familyId);
  if (!target) {
    throw new Error('لم يتم العثور على العائلة المطلوبة');
  }
  const remainingMembers = target.members.filter((m) => m.customerId !== params.profileId);
  const updatedFamily: FamilyGroup = {
    ...target,
    members: remainingMembers,
    primaryCustomerId:
      target.primaryCustomerId === params.profileId
        ? remainingMembers[0]?.customerId || ''
        : target.primaryCustomerId,
    updatedAtMs: nowMs,
  };

  const touchedProfiles: CustomerProfile[] = [];
  const nextProfiles = params.profiles.map((p) => {
    if (p.id !== params.profileId) return p;
    const updated: CustomerProfile = {
      ...p,
      familyId: '',
      familyRole: '',
      updatedAtMs: nowMs,
    };
    touchedProfiles.push(updated);
    return updated;
  });

  const touchedCustomers: CustomerRecord[] = [];
  const nextCustomers = params.customers.map((c) => {
    if (c.customerProfileId !== params.profileId || c.familyId !== params.familyId) return c;
    const updated: CustomerRecord = {
      ...c,
      familyId: '',
      familyRole: '',
    };
    touchedCustomers.push(updated);
    return updated;
  });

  return {
    nextFamilies: params.families.map((f) => (f.id === updatedFamily.id ? updatedFamily : f)),
    nextProfiles,
    nextCustomers,
    touchedFamily: updatedFamily,
    touchedProfiles,
    touchedCustomers,
  };
}
