import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_CONNECTION_CHECK_INTERVAL_MS,
  customerSyncRecordsMatch,
  deleteOwnedEntitySafely,
  haveComparableJsonValues,
  InFlightUpsertEntry,
  isFirestorePermissionDeniedError,
  mergeSnapshotWithPendingAndInFlight,
  prepareImportedCustomerForOwner,
  probeOwnedDocExistence,
  reconcileRekeyedEntityList,
  recoverCustomerWriteAfterPermissionDenied,
  rekeyCustomerForOwner,
  releaseConfirmedInFlightEntries,
  resolvePublicTrackOwnership,
  SECONDARY_SYNC_TTL_MS,
  shouldDropForeignMigrationOp,
  shouldFetchSecondaryFromServer,
  shouldRunAutoConnectionCheck,
  shouldRunEmptyServerMigration,
  shouldSkipInFlightDuringFlush,
  shouldSkipSupersededCommit,
  toNonNegativeInt,
} from './firestoreWriteGuard';
import { CustomerRecord } from '../types/optics';

function makeCustomer(overrides: Partial<CustomerRecord> = {}): CustomerRecord {
  return {
    id: '1796753895236_6wyb',
    ownerId: 'uid_old',
    date: '2026-12-08T17:11:35.236Z',
    name: 'عميل تجريبي',
    phone: '01012345678',
    frame: 'Ray-Ban',
    lens: 'Blue Cut',
    total: 1500,
    paid: 500,
    photo: '',
    r: ['-1.00', '-', '-'],
    l: ['-1.25', '-', '-'],
    status: 0,
    hist: [1796753895236],
    tok: 'tok1234567',
    pickupDate: '',
    delivered: false,
    ...overrides,
  };
}

test('isFirestorePermissionDeniedError recognizes FirebaseError code and message', () => {
  assert.equal(
    isFirestorePermissionDeniedError({ code: 'permission-denied', message: 'Denied' }),
    true
  );
  assert.equal(
    isFirestorePermissionDeniedError(new Error('Missing or insufficient permissions.')),
    true
  );
  assert.equal(
    isFirestorePermissionDeniedError(new Error('Permission denied on the service.')),
    true
  );
  assert.equal(isFirestorePermissionDeniedError(new Error('Client is offline')), false);
});

test('probeOwnedDocExistence detects foreign document when getDoc throws permission-denied', async () => {
  const knownIds = new Set<string>();
  const status = await probeOwnedDocExistence({
    id: '1796753895236_6wyb',
    knownIds,
    uid: 'uid_new',
    fetchSnap: async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      });
    },
  });
  assert.equal(status, 'foreign');
  assert.equal(knownIds.has('1796753895236_6wyb'), false);
});

test('probeOwnedDocExistence caches owned doc and detects missing doc', async () => {
  const knownIds = new Set<string>();
  assert.equal(
    await probeOwnedDocExistence({
      id: 'cust_1',
      knownIds,
      uid: 'uid_1',
      fetchSnap: async () => ({
        exists: () => true,
        data: () => ({ ownerId: 'uid_1' }),
      }),
    }),
    'owned'
  );
  assert.equal(knownIds.has('cust_1'), true);

  assert.equal(
    await probeOwnedDocExistence({
      id: 'cust_2',
      knownIds,
      uid: 'uid_1',
      fetchSnap: async () => ({
        exists: () => false,
        data: () => undefined,
      }),
    }),
    'missing'
  );
});

test('resolvePublicTrackOwnership detects foreign, missing, mismatched, and unknown track docs', async () => {
  const foreignRes = await resolvePublicTrackOwnership({
    uid: 'uid_new',
    expectedRefField: 'customerId',
    expectedRefId: 'cust_1',
    fetchSnap: async () => ({
      exists: () => true,
      data: () => ({ ownerId: 'uid_old', tok: 'tok1234567', customerId: 'cust_1' }),
    }),
  });
  assert.equal(foreignRes, 'foreign');

  const missingOwnerRes = await resolvePublicTrackOwnership({
    uid: 'uid_new',
    expectedRefField: 'customerId',
    expectedRefId: 'cust_1',
    fetchSnap: async () => ({
      exists: () => true,
      data: () => ({ tok: 'tok1234567', customerId: 'cust_1' }),
    }),
  });
  assert.equal(missingOwnerRes, 'foreign');

  const mismatchedRefRes = await resolvePublicTrackOwnership({
    uid: 'uid_new',
    expectedRefField: 'customerId',
    expectedRefId: 'cust_1',
    fetchSnap: async () => ({
      exists: () => true,
      data: () => ({ ownerId: 'uid_new', tok: 'tok1234567', customerId: 'cust_other' }),
    }),
  });
  assert.equal(mismatchedRefRes, 'foreign');

  const unknownRes = await resolvePublicTrackOwnership({
    uid: 'uid_new',
    expectedRefField: 'customerId',
    expectedRefId: 'cust_1',
    fetchSnap: async () => {
      throw new Error('Client is offline');
    },
  });
  assert.equal(unknownRes, 'unknown');

  const ownedRes = await resolvePublicTrackOwnership({
    uid: 'uid_new',
    expectedRefField: 'customerId',
    expectedRefId: 'cust_1',
    fetchSnap: async () => ({
      exists: () => true,
      data: () => ({ ownerId: 'uid_new', tok: 'tok1234567', customerId: 'cust_1' }),
    }),
  });
  assert.equal(ownedRes, 'owned');
});

test('mergeSnapshotWithPendingAndInFlight prevents stale server snapshots from reverting stage or delivery', () => {
  const serverCustomer = makeCustomer({
    id: 'c_1',
    date: '2026-12-09T10:00:00.000Z',
    status: 0,
    delivered: false,
  });
  const stalePendingCustomer = makeCustomer({
    id: 'c_1',
    date: '2026-12-09T10:00:00.000Z',
    status: 1,
    delivered: false,
  });
  const inFlightDeliveredCustomer = makeCustomer({
    id: 'c_1',
    date: '2026-12-09T10:00:00.000Z',
    status: 4,
    delivered: true,
    paid: 1500,
  });
  const deletedOnClient = makeCustomer({
    id: 'c_deleted',
    date: '2026-12-09T09:00:00.000Z',
  });

  const merged = mergeSnapshotWithPendingAndInFlight<CustomerRecord>({
    serverList: [serverCustomer, deletedOnClient],
    pendingDeletes: new Set(['c_deleted']),
    pendingUpserts: new Map([['c_1', stalePendingCustomer]]),
    inFlightUpserts: new Map<string, InFlightUpsertEntry<CustomerRecord>>([
      ['c_1', { seq: 3, record: inFlightDeliveredCustomer }],
    ]),
    sortFn: (a, b) => Date.parse(b.date) - Date.parse(a.date),
  });

  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'c_1');
  assert.equal(merged[0].status, 4);
  assert.equal(merged[0].delivered, true);
  assert.equal(merged[0].paid, 1500);
});

test('shouldSkipSupersededCommit skips older queued commits when newer local change exists', () => {
  assert.equal(shouldSkipSupersededCommit(undefined, 1), false);
  assert.equal(shouldSkipSupersededCommit(2, 2), false);
  assert.equal(shouldSkipSupersededCommit(3, 2), true);
});

test('shouldDropForeignMigrationOp drops migrate ops owned by another UID only', () => {
  assert.equal(shouldDropForeignMigrationOp('migrate_c1_1', 'uid_old', 'uid_new'), true);
  assert.equal(shouldDropForeignMigrationOp('migrate_c1_1', 'local', 'uid_new'), false);
  assert.equal(shouldDropForeignMigrationOp('migrate_c1_1', undefined, 'uid_new'), false);
  assert.equal(shouldDropForeignMigrationOp('op_c1_1', 'uid_old', 'uid_new'), false);
});

test('prepareImportedCustomerForOwner re-keys foreign backup & demo records cleanly', () => {
  let seq = 0;
  const usedTokens = new Set<string>(['existing_tok']);
  const foreignBackup = makeCustomer({ id: '1796753895236_6wyb', ownerId: 'uid_old' });
  const prepared = prepareImportedCustomerForOwner(foreignBackup, {
    currentUid: 'uid_new',
    existingOwnedIds: new Set<string>(),
    usedTokens,
    generateId: () => `fresh_id_${++seq}`,
    generateTok: () => `fresh_tok_${seq}`,
  });

  assert.equal(prepared.id, 'fresh_id_1');
  assert.equal(prepared.tok, 'fresh_tok_1');
  assert.equal(prepared.ownerId, 'uid_new');
  assert.equal(prepared.name, foreignBackup.name);

  // Owned backup record with existing ID preserves ID & tok unless token collides
  const ownRecord = makeCustomer({ id: 'own_1', ownerId: 'uid_new', tok: 'own_tok_12' });
  const kept = prepareImportedCustomerForOwner(ownRecord, {
    currentUid: 'uid_new',
    existingOwnedIds: new Set<string>(['own_1']),
    usedTokens,
    generateId: () => `fresh_id_${++seq}`,
    generateTok: () => `fresh_tok_${seq}`,
  });
  assert.equal(kept.id, 'own_1');
  assert.equal(kept.tok, 'own_tok_12');
});

test('rekeyCustomerForOwner assigns fresh id, tok, and current uid', () => {
  const cloned = rekeyCustomerForOwner(makeCustomer(), {
    uid: 'uid_current',
    generateId: () => 'c_new_1',
    generateTok: () => 'toknew1234',
  });
  assert.equal(cloned.id, 'c_new_1');
  assert.equal(cloned.tok, 'toknew1234');
  assert.equal(cloned.ownerId, 'uid_current');
});

test('recoverCustomerWriteAfterPermissionDenied retries updateDoc when owned doc was missed in cache', async () => {
  const knownIds = new Set<string>(['1796753895236_6wyb']);
  let updatedId = '';
  let createdCalled = false;

  const res = await recoverCustomerWriteAfterPermissionDenied({
    record: makeCustomer({ ownerId: 'uid_current' }),
    uid: 'uid_current',
    existsOnServerAttempted: false,
    knownIds,
    originalError: Object.assign(new Error('Missing or insufficient permissions.'), {
      code: 'permission-denied',
    }),
    fetchServerSnap: async () => ({
      exists: () => true,
      data: () => ({ ownerId: 'uid_current' }),
    }),
    updateExistingCustomer: async (id) => {
      updatedId = id;
    },
    createRekeyedCustomer: async () => {
      createdCalled = true;
    },
    generateId: () => 'c_rekeyed_1',
    generateTok: () => 'tokrekeyed1',
  });

  assert.equal(updatedId, '1796753895236_6wyb');
  assert.equal(createdCalled, false);
  assert.equal(res.id, '1796753895236_6wyb');
  assert.equal(knownIds.has('1796753895236_6wyb'), true);
});

test('recoverCustomerWriteAfterPermissionDenied rekeys foreign doc and replaces broken owned legacy doc cleanly', async () => {
  const knownIds = new Set<string>(['1796753895236_6wyb']);
  const createdIds: string[] = [];
  const deletedIds: string[] = [];

  // Foreign owner probe throws permission-denied
  const foreignRes = await recoverCustomerWriteAfterPermissionDenied({
    record: makeCustomer(),
    uid: 'uid_new',
    existsOnServerAttempted: true,
    knownIds,
    originalError: { code: 'permission-denied' },
    fetchServerSnap: async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      });
    },
    updateExistingCustomer: async () => {},
    createRekeyedCustomer: async (rec) => {
      createdIds.push(rec.id);
    },
    generateId: () => 'c_fresh_foreign',
    generateTok: () => 'tokfresh11',
  });
  assert.equal(foreignRes.id, 'c_fresh_foreign');
  assert.equal(foreignRes.ownerId, 'uid_new');
  assert.deepEqual(createdIds, ['c_fresh_foreign']);

  // Owned doc whose updateDoc is rejected by legacy schema mismatch -> creates new compliant doc & deletes broken one
  const legacyRes = await recoverCustomerWriteAfterPermissionDenied({
    record: makeCustomer({ ownerId: 'uid_new' }),
    uid: 'uid_new',
    existsOnServerAttempted: true,
    knownIds,
    originalError: { code: 'permission-denied' },
    fetchServerSnap: async () => ({
      exists: () => true,
      data: () => ({ ownerId: 'uid_new' }),
    }),
    updateExistingCustomer: async () => {
      throw { code: 'permission-denied' };
    },
    createRekeyedCustomer: async (rec) => {
      createdIds.push(rec.id);
    },
    deleteBrokenOwnedCustomer: async (id) => {
      deletedIds.push(id);
    },
    generateId: () => 'c_fresh_legacy',
    generateTok: () => 'tokfresh22',
  });
  assert.equal(legacyRes.id, 'c_fresh_legacy');
  assert.deepEqual(createdIds, ['c_fresh_foreign', 'c_fresh_legacy']);
  assert.deepEqual(deletedIds, ['1796753895236_6wyb']);
});

test('releaseConfirmedInFlightEntries keeps uncommitted or cache-only snapshots protected and releases only after matching server ack or TTL', () => {
  const optimisticDelivered = makeCustomer({
    id: 'c_stage',
    date: '2026-12-09T12:00:00.000Z',
    status: 4,
    delivered: true,
    hist: [100, 200, 300, 400, 500],
    paid: 1500,
    total: 1500,
  });
  const staleServer = makeCustomer({
    id: 'c_stage',
    date: '2026-12-09T12:00:00.000Z',
    status: 1,
    delivered: false,
    hist: [100, 200],
    paid: 500,
    total: 1500,
  });

  const inFlight = new Map<string, InFlightUpsertEntry<CustomerRecord>>([
    ['c_stage', { seq: 2, record: optimisticDelivered }],
  ]);

  // 1) Still uncommitted -> never release even if server snapshot arrives
  releaseConfirmedInFlightEntries({
    inFlightUpserts: inFlight,
    serverList: [optimisticDelivered],
    snapshotFromCache: false,
    snapshotHasPendingWrites: false,
    matchesServer: customerSyncRecordsMatch,
    nowMs: 10_000,
  });
  assert.equal(inFlight.has('c_stage'), true);

  // Mark as committed at t=10_000
  inFlight.set('c_stage', { seq: 2, record: optimisticDelivered, committedAtMs: 10_000 });

  // 2) Cached snapshot or pending writes -> never release
  releaseConfirmedInFlightEntries({
    inFlightUpserts: inFlight,
    serverList: [optimisticDelivered],
    snapshotFromCache: true,
    snapshotHasPendingWrites: false,
    matchesServer: customerSyncRecordsMatch,
    nowMs: 10_500,
  });
  assert.equal(inFlight.has('c_stage'), true);

  // 3) Server snapshot with stale stage/delivered -> keep protecting local optimistic state
  releaseConfirmedInFlightEntries({
    inFlightUpserts: inFlight,
    serverList: [staleServer],
    snapshotFromCache: false,
    snapshotHasPendingWrites: false,
    matchesServer: customerSyncRecordsMatch,
    nowMs: 11_000,
  });
  assert.equal(inFlight.has('c_stage'), true);

  // 4) Matching server-confirmed snapshot arrives -> release immediately
  releaseConfirmedInFlightEntries({
    inFlightUpserts: inFlight,
    serverList: [optimisticDelivered],
    snapshotFromCache: false,
    snapshotHasPendingWrites: false,
    matchesServer: customerSyncRecordsMatch,
    nowMs: 11_200,
  });
  assert.equal(inFlight.has('c_stage'), false);

  // 5) Fallback TTL releases after 12s if server never echoed exact state
  inFlight.set('c_ttl', { seq: 1, record: optimisticDelivered, committedAtMs: 10_000 });
  releaseConfirmedInFlightEntries({
    inFlightUpserts: inFlight,
    serverList: [],
    snapshotFromCache: true,
    snapshotHasPendingWrites: false,
    matchesServer: customerSyncRecordsMatch,
    nowMs: 22_500,
  });
  assert.equal(inFlight.has('c_ttl'), false);
});

test('deleteOwnedEntitySafely treats already-missing doc as resolved and falls back to standalone primary delete when track doc is absent', async () => {
  // 1) Primary doc already missing on server when batch fails with permission-denied -> resolves as already_missing
  let trackCleanupTried = false;
  const missingResult = await deleteOwnedEntitySafely({
    commitBatchOrDocDelete: async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      });
    },
    fetchPrimarySnap: async () => ({
      exists: () => false,
      data: () => undefined,
    }),
    deleteSecondaryBestEffort: async () => {
      trackCleanupTried = true;
    },
    uid: 'uid_owner',
    isQuotaOrOffline: () => false,
  });
  assert.equal(missingResult, 'already_missing');
  assert.equal(trackCleanupTried, true);

  // 2) Primary doc exists for same owner while batch failed (e.g. missing track doc) -> standalone delete succeeds
  let standaloneDeleted = false;
  const recoveredResult = await deleteOwnedEntitySafely({
    commitBatchOrDocDelete: async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      });
    },
    fetchPrimarySnap: async () => ({
      exists: () => true,
      data: () => ({ ownerId: 'uid_owner' }),
    }),
    deletePrimaryStandalone: async () => {
      standaloneDeleted = true;
    },
    uid: 'uid_owner',
    isQuotaOrOffline: () => false,
  });
  assert.equal(recoveredResult, 'deleted');
  assert.equal(standaloneDeleted, true);
});

test('shouldFetchSecondaryFromServer respects TTL window unless forced', () => {
  const now = 1_000_000_000;
  assert.equal(SECONDARY_SYNC_TTL_MS, 24 * 60 * 60 * 1000);
  assert.equal(shouldFetchSecondaryFromServer(null, { nowMs: now }), true);
  assert.equal(shouldFetchSecondaryFromServer(now - 60_000, { nowMs: now }), false);
  assert.equal(shouldFetchSecondaryFromServer(now - 23 * 60 * 60 * 1000, { nowMs: now }), false);
  assert.equal(shouldFetchSecondaryFromServer(now - SECONDARY_SYNC_TTL_MS - 1, { nowMs: now }), true);
  assert.equal(shouldFetchSecondaryFromServer(now - 10_000, { nowMs: now, force: true }), true);
});

test('reconcileRekeyedEntityList replaces collided IDs/tokens cleanly without creating duplicates', () => {
  const existing = [
    { id: 'r_old', tok: 'tok_old', date: '2026-12-10T10:00:00.000Z', name: 'تصليح 1' },
    { id: 'r_keep', tok: 'tok_keep', date: '2026-12-11T10:00:00.000Z', name: 'تصليح 2' },
  ];
  const rekeyedMap = new Map([
    ['r_old', { id: 'r_fresh', tok: 'tok_fresh', date: '2026-12-10T10:00:00.000Z', name: 'تصليح 1' }],
  ]);

  const reconciled = reconcileRekeyedEntityList(
    existing,
    rekeyedMap,
    (a, b) => Date.parse(b.date) - Date.parse(a.date)
  );
  assert.equal(reconciled.length, 2);
  assert.deepEqual(
    reconciled.map((item) => ({ id: item.id, tok: item.tok })),
    [
      { id: 'r_keep', tok: 'tok_keep' },
      { id: 'r_fresh', tok: 'tok_fresh' },
    ]
  );
});

test('shouldRunEmptyServerMigration blocks cached empty snapshots and triggers only on verified empty server snapshots', () => {
  assert.equal(
    shouldRunEmptyServerMigration({ isFirstSnapshot: true, serverCount: 0, fromCache: true }),
    false
  );
  assert.equal(
    shouldRunEmptyServerMigration({ isFirstSnapshot: true, serverCount: 0, fromCache: false }),
    true
  );
  assert.equal(
    shouldRunEmptyServerMigration({ isFirstSnapshot: true, serverCount: 3, fromCache: false }),
    false
  );
  assert.equal(
    shouldRunEmptyServerMigration({ isFirstSnapshot: false, serverCount: 0, fromCache: false }),
    false
  );
});

test('shouldSkipInFlightDuringFlush allows forced manual sync to recover stuck entries while respecting fresh commits', () => {
  const now = 1_700_000_000_000;
  const freshCommitted = { seq: 1, record: makeCustomer(), committedAtMs: now - 3_000 };
  const expiredCommitted = { seq: 1, record: makeCustomer(), committedAtMs: now - 15_000 };
  const stuckUncommitted = { seq: 1, record: makeCustomer() };

  assert.equal(shouldSkipInFlightDuringFlush(undefined, { force: false, nowMs: now }), false);
  assert.equal(shouldSkipInFlightDuringFlush(freshCommitted, { force: false, nowMs: now }), true);
  assert.equal(shouldSkipInFlightDuringFlush(expiredCommitted, { force: false, nowMs: now }), true);
  assert.equal(shouldSkipInFlightDuringFlush(freshCommitted, { force: true, nowMs: now }), true);
  assert.equal(shouldSkipInFlightDuringFlush(expiredCommitted, { force: true, nowMs: now }), false);
  assert.equal(shouldSkipInFlightDuringFlush(stuckUncommitted, { force: true, nowMs: now }), false);
});

test('toNonNegativeInt clamps floats, negatives, and invalid values to safe non-negative integers', () => {
  assert.equal(toNonNegativeInt(5), 5);
  assert.equal(toNonNegativeInt(3.9), 3);
  assert.equal(toNonNegativeInt(-4), 0);
  assert.equal(toNonNegativeInt(NaN), 0);
  assert.equal(toNonNegativeInt(undefined), 0);
  assert.equal(toNonNegativeInt('12.7'), 12);
});

test('shouldRunAutoConnectionCheck skips probes within 30 minutes unless forced', () => {
  const now = 2_000_000_000;
  assert.equal(AUTO_CONNECTION_CHECK_INTERVAL_MS, 30 * 60 * 1000);
  assert.equal(shouldRunAutoConnectionCheck(null, { nowMs: now }), true);
  assert.equal(shouldRunAutoConnectionCheck(undefined, { nowMs: now }), true);
  assert.equal(shouldRunAutoConnectionCheck(0, { nowMs: now }), true);
  assert.equal(shouldRunAutoConnectionCheck(now - 5 * 60 * 1000, { nowMs: now }), false);
  assert.equal(
    shouldRunAutoConnectionCheck(now - AUTO_CONNECTION_CHECK_INTERVAL_MS + 1, { nowMs: now }),
    false
  );
  assert.equal(
    shouldRunAutoConnectionCheck(now - AUTO_CONNECTION_CHECK_INTERVAL_MS, { nowMs: now }),
    true
  );
  assert.equal(
    shouldRunAutoConnectionCheck(now - 10_000, { nowMs: now, force: true }),
    true
  );
});

test('haveComparableJsonValues detects equal nested payloads and changes accurately', () => {
  assert.equal(
    haveComparableJsonValues(
      { shop: 'Mido', flags: [true, false], nested: { a: 1, b: undefined } },
      { nested: { a: 1 }, flags: [true, false], shop: 'Mido' }
    ),
    true
  );
  assert.equal(haveComparableJsonValues([1, 2, 3], [1, 2]), false);
  assert.equal(haveComparableJsonValues({ a: 1 }, { a: 2 }), false);
  assert.equal(haveComparableJsonValues({ a: 1 }, { a: 1, b: 2 }), false);
  assert.equal(haveComparableJsonValues(null, {}), false);
  assert.equal(haveComparableJsonValues('x', 'x'), true);
});
