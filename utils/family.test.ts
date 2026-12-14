import test from 'node:test';
import assert from 'node:assert/strict';
import { CustomerProfile, CustomerRecord } from '../types/optics';
import {
  createFamilyGroupState,
  deriveCustomerProfilesView,
  formatFamilyRelationshipLabel,
  getFamilyInvoiceHistory,
  getFamilyMembersWithStats,
  getMemberIsolatedInvoices,
  linkCustomerToFamilyState,
  normalizeCustomerProfile,
  normalizeFamilyGroup,
  setFamilyPrimaryCustomerState,
  summarizeMemberFinances,
  unlinkCustomerFromFamilyState,
} from './family';

function makeCustomer(overrides: Partial<CustomerRecord> & { id: string; name: string }): CustomerRecord {
  return {
    id: overrides.id,
    date: overrides.date || '2026-12-01T10:00:00.000Z',
    name: overrides.name,
    phone: overrides.phone ?? '',
    frame: overrides.frame ?? 'Ray-Ban 1',
    lens: overrides.lens ?? 'Blue Cut',
    framePrice: overrides.framePrice ?? 800,
    lensPrice: overrides.lensPrice ?? 400,
    total: overrides.total ?? 1200,
    paid: overrides.paid ?? 700,
    photo: '',
    r: overrides.r ?? ['-1.25', '-0.50', '90'],
    l: overrides.l ?? ['-1.50', '-0.25', '85'],
    readingR: overrides.readingR ?? null,
    readingL: overrides.readingL ?? null,
    glassesItems: overrides.glassesItems,
    customerProfileId: overrides.customerProfileId,
    familyId: overrides.familyId,
    familyRole: overrides.familyRole,
    usageType: overrides.usageType ?? 'distance',
    status: overrides.status ?? 0,
    hist: [1],
    tok: `tok_${overrides.id}`,
    pickupDate: '',
    delivered: Boolean(overrides.delivered),
  };
}

test('deriveCustomerProfilesView never merges distinct individuals or blank phones', () => {
  const c1 = makeCustomer({ id: 'inv_1', name: 'أحمد علي', phone: '' });
  const c2 = makeCustomer({ id: 'inv_2', name: 'أحمد علي', phone: '' });
  const c3 = makeCustomer({ id: 'inv_3', name: 'كريم علي', phone: '01011112222' });
  const c4 = makeCustomer({ id: 'inv_4', name: 'كريم علي', phone: '01099998888' });
  const c5 = makeCustomer({
    id: 'inv_5',
    name: 'منى محمود',
    phone: '01155556666',
    customerProfileId: 'cp_mona_1',
  });
  const c6 = makeCustomer({
    id: 'inv_6',
    name: 'منى محمود',
    phone: '01155556666',
    customerProfileId: 'cp_mona_2',
  });

  const persisted: CustomerProfile[] = [
    {
      id: 'cp_mona_1',
      name: 'منى محمود',
      phone: '01155556666',
      birthday: '',
      createdAtMs: 1000,
      updatedAtMs: 1000,
    },
    {
      id: 'cp_mona_2',
      name: 'منى محمود',
      phone: '01155556666',
      birthday: '',
      createdAtMs: 1001,
      updatedAtMs: 1001,
    },
  ];

  const derived = deriveCustomerProfilesView(persisted, [c1, c2, c3, c4, c5, c6]);
  // Expect 6 separate profiles: 2 persisted + 4 distinct legacy profiles
  assert.equal(derived.length, 6);
  assert.ok(derived.some((p) => p.id === 'legacy_inv_inv_1'));
  assert.ok(derived.some((p) => p.id === 'legacy_inv_inv_2'));
  assert.ok(derived.some((p) => p.id === 'cp_mona_1' && p.isVirtual === false));
  assert.ok(derived.some((p) => p.id === 'cp_mona_2' && p.isVirtual === false));
});

test('Family creation, member linking, primary assignment, and unlinking keep each member records isolated', () => {
  const fatherInv = makeCustomer({
    id: 'inv_f1',
    date: '2026-12-05T12:00:00.000Z',
    name: 'محمود حسن',
    phone: '01012340001',
    frame: 'Tom Ford 55',
    lens: 'Progressive',
    total: 2500,
    paid: 1500,
    usageType: 'distance_reading',
    r: ['-1.00', '-0.25', '90'],
    l: ['-1.25', '-0.50', '85'],
    readingR: ['+1.50', '-0.25', '90'],
    readingL: ['+1.25', '-0.50', '85'],
  });
  const sonInv = makeCustomer({
    id: 'inv_s1',
    date: '2026-12-06T12:00:00.000Z',
    name: 'يوسف محمود',
    phone: '01012340002',
    frame: 'TR Kids',
    lens: 'Blue Cut',
    total: 900,
    paid: 900,
    usageType: 'distance',
    r: ['-2.00', '-', '-'],
    l: ['-2.25', '-', '-'],
  });
  const motherProfile: CustomerProfile = {
    id: 'cp_mother',
    name: 'هبة طارق',
    phone: '01012340003',
    birthday: '1985-05-12',
    createdAtMs: 500,
    updatedAtMs: 500,
  };

  const initialProfiles = deriveCustomerProfilesView([motherProfile], [fatherInv, sonInv]);
  const fatherVirtual = initialProfiles.find((p) => p.name === 'محمود حسن')!;
  const sonVirtual = initialProfiles.find((p) => p.name === 'يوسف محمود')!;
  assert.ok(fatherVirtual && sonVirtual);

  // 1) Create family with father as primary
  const created = createFamilyGroupState({
    families: [],
    profiles: [motherProfile],
    customers: [fatherInv, sonInv],
    familyName: 'عائلة محمود حسن',
    primaryProfile: fatherVirtual,
    primaryRole: 'father',
    additionalMembers: [{ profile: sonVirtual, role: 'son' }],
    nowMs: 10_000,
  });

  const fam = created.touchedFamily;
  assert.equal(fam.name, 'عائلة محمود حسن');
  assert.equal(fam.members.length, 2);

  const fatherMat = created.nextProfiles.find((p) => p.name === 'محمود حسن')!;
  const sonMat = created.nextProfiles.find((p) => p.name === 'يوسف محمود')!;
  assert.equal(fam.primaryCustomerId, fatherMat.id);
  assert.equal(fatherMat.phone, '01012340001');
  assert.equal(sonMat.phone, '01012340002');
  assert.equal(fatherMat.isVirtual, false);
  assert.equal(sonMat.isVirtual, false);

  // Invoices updated only with customerProfileId & family link, never merged or duplicated
  assert.equal(created.nextCustomers.length, 2);
  const fatherInvoices = getMemberIsolatedInvoices(fatherMat.id, created.nextCustomers);
  const sonInvoices = getMemberIsolatedInvoices(sonMat.id, created.nextCustomers);
  assert.equal(fatherInvoices.length, 1);
  assert.equal(sonInvoices.length, 1);
  assert.equal(fatherInvoices[0].id, 'inv_f1');
  assert.equal(sonInvoices[0].id, 'inv_s1');
  assert.equal(summarizeMemberFinances(fatherInvoices).remainingAmount, 1000);
  assert.equal(summarizeMemberFinances(sonInvoices).remainingAmount, 0);

  // 2) Link mother to existing family
  const linked = linkCustomerToFamilyState({
    families: created.nextFamilies,
    profiles: created.nextProfiles,
    customers: created.nextCustomers,
    familyId: fam.id,
    profile: motherProfile,
    role: 'mother',
    nowMs: 11_000,
  });
  assert.equal(linked.touchedFamily.members.length, 3);
  assert.equal(linked.nextProfiles.find((p) => p.id === motherProfile.id)?.familyRole, 'mother');

  // Mother has 0 invoices even though family has 2 invoices
  assert.equal(getMemberIsolatedInvoices(motherProfile.id, linked.nextCustomers).length, 0);

  // 3) Family history combines members' invoices chronologically with clear customer name & role
  const history = getFamilyInvoiceHistory(linked.touchedFamily, linked.nextProfiles, linked.nextCustomers);
  assert.equal(history.length, 2);
  assert.equal(history[0].customerName, 'يوسف محمود'); // newer 2026-12-06
  assert.equal(history[0].familyRoleLabel, 'ابن');
  assert.equal(history[0].isPrimary, false);
  assert.equal(history[1].customerName, 'محمود حسن'); // 2026-12-05
  assert.equal(history[1].familyRoleLabel, 'أب');
  assert.equal(history[1].isPrimary, true);
  assert.match(history[1].glassesSummary, /Tom Ford 55/);
  assert.match(history[1].glassesSummary, /مسافات وقراءة/);

  // 4) Member stats preserve individual Rx and balances
  const memberStats = getFamilyMembersWithStats(linked.touchedFamily, linked.nextProfiles, linked.nextCustomers);
  assert.equal(memberStats.length, 3);
  assert.equal(memberStats[0].profile.id, fatherMat.id);
  assert.deepEqual(memberStats[0].latestRx?.readingR, ['+1.50', '-0.25', '90']);

  // 5) Reassign primary & unlink member without deleting customer or their invoices
  const reassigned = setFamilyPrimaryCustomerState({
    families: linked.nextFamilies,
    profiles: linked.nextProfiles,
    customers: linked.nextCustomers,
    familyId: fam.id,
    primaryCustomerId: motherProfile.id,
    nowMs: 12_000,
  });
  assert.equal(reassigned.touchedFamily.primaryCustomerId, motherProfile.id);

  const unlinked = unlinkCustomerFromFamilyState({
    families: reassigned.nextFamilies,
    profiles: reassigned.nextProfiles,
    customers: reassigned.nextCustomers,
    familyId: fam.id,
    profileId: sonMat.id,
    nowMs: 13_000,
  });
  assert.equal(unlinked.touchedFamily.members.length, 2);
  assert.equal(unlinked.nextProfiles.find((p) => p.id === sonMat.id)?.familyId, '');
  assert.equal(unlinked.nextCustomers.find((c) => c.id === 'inv_s1')?.familyId, '');
  // Son's invoice & Rx remain completely intact after unlinking from family!
  assert.equal(getMemberIsolatedInvoices(sonMat.id, unlinked.nextCustomers).length, 1);
  assert.equal(unlinked.nextCustomers.find((c) => c.id === 'inv_s1')?.total, 900);
});

test('Family & Profile normalization validates roles and labels', () => {
  assert.equal(formatFamilyRelationshipLabel('father'), 'أب');
  assert.equal(formatFamilyRelationshipLabel('mother'), 'أم');
  assert.equal(formatFamilyRelationshipLabel('brother'), 'أخ');
  assert.equal(formatFamilyRelationshipLabel('sister'), 'أخت');
  assert.equal(formatFamilyRelationshipLabel('son'), 'ابن');

  const prof = normalizeCustomerProfile({
    id: 'cp_test1',
    name: 'نور الهدى',
    phone: '01200001111',
    familyId: 'fam_test',
    familyRole: 'sister',
  });
  assert.ok(prof);
  assert.equal(prof.familyRole, 'sister');

  const group = normalizeFamilyGroup({
    id: 'fam_test',
    name: 'عائلة الهدى',
    primaryCustomerId: 'cp_test1',
    members: [
      { customerId: 'cp_test1', role: 'sister' },
      { customerId: 'cp_test1', role: 'mother' }, // duplicate member skipped
    ],
  });
  assert.ok(group);
  assert.equal(group.members.length, 1);
  assert.equal(group.members[0].role, 'sister');
});
