import { CustomerRecord } from '../types/optics';

export type DocOwnershipProbe = 'owned' | 'missing' | 'foreign' | 'unknown';

export interface DocSnapshotLike {
  exists: () => boolean;
  data: () => Record<string, unknown> | undefined;
}

export function isFirestorePermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const text = String(err ?? '').toLowerCase();
    return (
      text.includes('permission-denied') ||
      text.includes('insufficient permissions') ||
      text.includes('permission denied on the service')
    );
  }
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '').toLowerCase();
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    code === 'permission-denied' ||
    code.endsWith('/permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('permission denied on the service')
  );
}

/**
 * Safely probes whether an owner-isolated document exists for the signed-in user,
 * distinguishes missing docs from foreign-owned docs (when `getDoc` throws permission-denied
 * or returns a different `ownerId`), and handles offline/unknown states cleanly.
 */
export async function probeOwnedDocExistence(params: {
  id: string;
  knownIds: Set<string>;
  fetchSnap: () => Promise<DocSnapshotLike>;
  uid: string;
  allowSharedShopOwner?: boolean;
}): Promise<DocOwnershipProbe> {
  const { id, knownIds, fetchSnap, uid, allowSharedShopOwner = false } = params;
  if (knownIds.has(id)) {
    return 'owned';
  }
  try {
    const snap = await fetchSnap();
    if (!snap.exists()) {
      return 'missing';
    }
    const data = snap.data();
    const docOwner = typeof data?.ownerId === 'string' ? data.ownerId : '';
    if (allowSharedShopOwner || !docOwner || docOwner === uid) {
      knownIds.add(id);
      return 'owned';
    }
    return 'foreign';
  } catch (err) {
    if (isFirestorePermissionDeniedError(err)) {
      return 'foreign';
    }
    return 'unknown';
  }
}

/**
 * Probes a publicly readable tracking document (`track` / `repairTrack`) while
 * explicitly verifying that `ownerId` matches the signed-in user (and optionally
 * that its parent customer/repair reference matches) before allowing updates.
 */
export async function resolvePublicTrackOwnership(params: {
  fallbackOwnedOnUnknown?: boolean;
  fetchSnap: () => Promise<DocSnapshotLike>;
  uid: string;
  expectedRefField?: 'customerId' | 'repairId';
  expectedRefId?: string;
  allowSharedShopOwner?: boolean;
}): Promise<DocOwnershipProbe> {
  const {
    fetchSnap,
    uid,
    expectedRefField,
    expectedRefId,
    allowSharedShopOwner = false,
  } = params;
  try {
    const snap = await fetchSnap();
    if (!snap.exists()) {
      return 'missing';
    }
    const data = snap.data();
    const docOwner = typeof data?.ownerId === 'string' ? data.ownerId : '';
    if (!allowSharedShopOwner && (!docOwner || docOwner !== uid)) {
      return 'foreign';
    }
    if (expectedRefField && expectedRefId) {
      const refVal = typeof data?.[expectedRefField] === 'string' ? data[expectedRefField] : '';
      if (refVal && refVal !== expectedRefId) {
        return 'foreign';
      }
    }
    return 'owned';
  } catch (err) {
    if (isFirestorePermissionDeniedError(err)) {
      return 'foreign';
    }
    return 'unknown';
  }
}

export interface InFlightUpsertEntry<T> {
  seq: number;
  record: T;
  committedAtMs?: number;
}

export function customerSyncRecordsMatch(
  local: CustomerRecord,
  server: CustomerRecord
): boolean {
  const localHistLen = Array.isArray(local.hist) ? local.hist.length : 0;
  const serverHistLen = Array.isArray(server.hist) ? server.hist.length : 0;
  const localGlassesLen = Array.isArray(local.glassesItems) ? local.glassesItems.length : 0;
  const serverGlassesLen = Array.isArray(server.glassesItems) ? server.glassesItems.length : 0;

  return (
    local.id === server.id &&
    local.tok === server.tok &&
    Math.trunc(local.status || 0) === Math.trunc(server.status || 0) &&
    Boolean(local.delivered) === Boolean(server.delivered) &&
    localHistLen === serverHistLen &&
    Math.round((Number(local.paid) || 0) * 100) === Math.round((Number(server.paid) || 0) * 100) &&
    Math.round((Number(local.total) || 0) * 100) === Math.round((Number(server.total) || 0) * 100) &&
    local.name.trim() === server.name.trim() &&
    (local.frame || '').trim() === (server.frame || '').trim() &&
    (local.lens || '').trim() === (server.lens || '').trim() &&
    localGlassesLen === serverGlassesLen &&
    (local.pickupDate || '') === (server.pickupDate || '')
  );
}

export function repairSyncRecordsMatch(
  local: {
    id: string;
    tok: string;
    status: number;
    delivered: boolean;
    hist?: Array<number | null>;
    paid: number;
    cost: number;
    name: string;
    glassesType: string;
    weldingType: string;
    pickupDate?: string;
  },
  server: {
    id: string;
    tok: string;
    status: number;
    delivered: boolean;
    hist?: Array<number | null>;
    paid: number;
    cost: number;
    name: string;
    glassesType: string;
    weldingType: string;
    pickupDate?: string;
  }
): boolean {
  const localHistLen = Array.isArray(local.hist) ? local.hist.length : 0;
  const serverHistLen = Array.isArray(server.hist) ? server.hist.length : 0;
  return (
    local.id === server.id &&
    local.tok === server.tok &&
    Math.trunc(local.status || 0) === Math.trunc(server.status || 0) &&
    Boolean(local.delivered) === Boolean(server.delivered) &&
    localHistLen === serverHistLen &&
    Math.round((Number(local.paid) || 0) * 100) === Math.round((Number(server.paid) || 0) * 100) &&
    Math.round((Number(local.cost) || 0) * 100) === Math.round((Number(server.cost) || 0) * 100) &&
    local.name.trim() === server.name.trim() &&
    (local.glassesType || '').trim() === (server.glassesType || '').trim() &&
    (local.weldingType || '').trim() === (server.weldingType || '').trim() &&
    (local.pickupDate || '') === (server.pickupDate || '')
  );
}

/**
 * Releases an in-flight entry only after its async Firestore commit completed AND
 * either a server-confirmed snapshot (`!fromCache && !hasPendingWrites`) carries the matching state
 * or the safety TTL (`12s`) expires.
 */
export function shouldReleaseConfirmedInFlightEntry<T>(params: {
  entry: InFlightUpsertEntry<T>;
  serverItem: T | undefined;
  snapshotFromCache: boolean;
  snapshotHasPendingWrites: boolean;
  matchesServer: (local: T, server: T) => boolean;
  nowMs?: number;
  ttlMs?: number;
}): boolean {
  const {
    entry,
    serverItem,
    snapshotFromCache,
    snapshotHasPendingWrites,
    matchesServer,
    nowMs = Date.now(),
    ttlMs = 12000,
  } = params;

  if (typeof entry.committedAtMs !== 'number') {
    return false;
  }
  if (!snapshotFromCache && !snapshotHasPendingWrites && serverItem && matchesServer(entry.record, serverItem)) {
    return true;
  }
  return nowMs - entry.committedAtMs >= ttlMs;
}

export function releaseConfirmedInFlightEntries<T extends { id: string }>(params: {
  inFlightUpserts: Map<string, InFlightUpsertEntry<T>>;
  serverList: T[];
  snapshotFromCache: boolean;
  snapshotHasPendingWrites: boolean;
  matchesServer: (local: T, server: T) => boolean;
  nowMs?: number;
  ttlMs?: number;
}): void {
  const {
    inFlightUpserts,
    serverList,
    snapshotFromCache,
    snapshotHasPendingWrites,
    matchesServer,
    nowMs = Date.now(),
    ttlMs = 12000,
  } = params;
  if (inFlightUpserts.size === 0) return;

  const serverMap = new Map(serverList.map((item) => [item.id, item]));
  for (const [id, entry] of inFlightUpserts.entries()) {
    if (
      shouldReleaseConfirmedInFlightEntry({
        entry,
        serverItem: serverMap.get(id),
        snapshotFromCache,
        snapshotHasPendingWrites,
        matchesServer,
        nowMs,
        ttlMs,
      })
    ) {
      inFlightUpserts.delete(id);
    }
  }
}

/**
 * Merges a Firestore snapshot with pending offline ops and active in-flight
 * optimistic writes so `onSnapshot` never snaps an order stage or delivery state
 * back to an older server copy while an async commit is still running or awaiting server ack.
 */
export function mergeSnapshotWithPendingAndInFlight<T extends { id: string }>(params: {
  serverList: T[];
  pendingDeletes: Set<string>;
  pendingUpserts: Map<string, T>;
  inFlightUpserts: Map<string, InFlightUpsertEntry<T>>;
  sortFn: (a: T, b: T) => number;
}): T[] {
  const { serverList, pendingDeletes, pendingUpserts, inFlightUpserts, sortFn } = params;
  const mergedMap = new Map<string, T>();

  for (const item of serverList) {
    if (!pendingDeletes.has(item.id)) {
      mergedMap.set(item.id, item);
    }
  }
  for (const [id, rec] of pendingUpserts.entries()) {
    if (!pendingDeletes.has(id)) {
      mergedMap.set(id, rec);
    }
  }
  for (const [id, entry] of inFlightUpserts.entries()) {
    if (!pendingDeletes.has(id)) {
      mergedMap.set(id, entry.record);
    }
  }

  return Array.from(mergedMap.values()).sort(sortFn);
}

/**
 * Returns true when a newer local mutation has already been queued for the same document,
 * allowing an older queued commit task to yield to the latest state.
 */
export function shouldSkipSupersededCommit(
  latestSeq: number | undefined,
  mySeq: number
): boolean {
  return typeof latestSeq === 'number' && latestSeq > mySeq;
}

/**
 * Returns true if an automatic `migrate_*` op explicitly belongs to another UID
 * and should be discarded rather than written under the current user's account.
 */
export function shouldDropForeignMigrationOp(
  opId: string,
  recordOwnerId: string | undefined,
  currentUid: string
): boolean {
  if (!opId.startsWith('migrate_')) {
    return false;
  }
  const owner = String(recordOwnerId ?? '').trim();
  return Boolean(owner && owner !== 'local' && owner !== currentUid);
}

/**
 * Clones a customer record under a fresh unique ID and tracking token owned by `uid`
 * when a pre-existing ID/token collides with another user's document in Firestore.
 */
export function rekeyCustomerForOwner(
  record: CustomerRecord,
  params: {
    uid: string;
    generateId: () => string;
    generateTok: () => string;
  }
): CustomerRecord {
  return {
    ...record,
    id: params.generateId(),
    tok: params.generateTok(),
    ownerId: params.uid,
  };
}

/**
 * Recovers from a `permission-denied` write failure on `customers/{id}` by querying
 * live server state (`getDocFromServer`), retrying `updateDoc` if owned by `uid`,
 * or safely rekeying under a fresh owned document ID/token on foreign or legacy docs.
 */
export async function recoverCustomerWriteAfterPermissionDenied(params: {
  record: CustomerRecord;
  uid: string;
  existsOnServerAttempted: boolean;
  knownIds: Set<string>;
  originalError: unknown;
  fetchServerSnap: (id: string) => Promise<DocSnapshotLike>;
  updateExistingCustomer: (id: string) => Promise<void>;
  createRekeyedCustomer: (rekeyed: CustomerRecord) => Promise<void>;
  deleteBrokenOwnedCustomer?: (id: string, tok: string) => Promise<void>;
  generateId: () => string;
  generateTok: () => string;
  allowSharedShopOwner?: boolean;
}): Promise<CustomerRecord> {
  const {
    record,
    uid,
    existsOnServerAttempted,
    knownIds,
    originalError,
    fetchServerSnap,
    updateExistingCustomer,
    createRekeyedCustomer,
    deleteBrokenOwnedCustomer,
    generateId,
    generateTok,
    allowSharedShopOwner = false,
  } = params;

  knownIds.delete(record.id);

  let snap: DocSnapshotLike;
  try {
    snap = await fetchServerSnap(record.id);
  } catch (probeErr) {
    if (isFirestorePermissionDeniedError(probeErr)) {
      const rekeyed = rekeyCustomerForOwner(record, { uid, generateId, generateTok });
      await createRekeyedCustomer(rekeyed);
      knownIds.add(rekeyed.id);
      return rekeyed;
    }
    throw originalError;
  }

  if (snap.exists()) {
    const data = snap.data();
    const docOwner = typeof data?.ownerId === 'string' ? data.ownerId : '';
    if (!allowSharedShopOwner && (!docOwner || docOwner !== uid)) {
      const rekeyed = rekeyCustomerForOwner(record, { uid, generateId, generateTok });
      await createRekeyedCustomer(rekeyed);
      knownIds.add(rekeyed.id);
      return rekeyed;
    }

    if (!existsOnServerAttempted) {
      try {
        await updateExistingCustomer(record.id);
        knownIds.add(record.id);
        return { ...record, ownerId: docOwner || uid };
      } catch (updateErr) {
        if (!isFirestorePermissionDeniedError(updateErr)) {
          throw updateErr;
        }
      }
    }

    // Same owner, yet `updateDoc` failed schema/immutable rules -> recreate clean doc first, then remove broken legacy doc.
    const rekeyed = rekeyCustomerForOwner(record, { uid, generateId, generateTok });
    await createRekeyedCustomer(rekeyed);
    knownIds.add(rekeyed.id);
    if (deleteBrokenOwnedCustomer) {
      await deleteBrokenOwnedCustomer(record.id, record.tok).catch(() => {});
    }
    return rekeyed;
  }

  // Doc missing on server, yet create was rejected (e.g. token/id collision or invalid token format).
  const rekeyed = rekeyCustomerForOwner(record, { uid, generateId, generateTok });
  await createRekeyedCustomer(rekeyed);
  knownIds.add(rekeyed.id);
  return rekeyed;
}

/**
 * Sanitizes an imported/sample customer record so records from another account
 * (or hardcoded demo IDs) never collide cross-tenant on Firestore.
 */
export function prepareImportedCustomerForOwner(
  record: CustomerRecord,
  params: {
    currentUid?: string;
    existingOwnedIds: Set<string>;
    usedTokens: Set<string>;
    forceFreshIds?: boolean;
    generateId: () => string;
    generateTok: () => string;
  }
): CustomerRecord {
  const { currentUid, existingOwnedIds, usedTokens, forceFreshIds, generateId, generateTok } =
    params;
  const foreignOwner =
    Boolean(currentUid) &&
    Boolean(record.ownerId) &&
    record.ownerId !== 'local' &&
    record.ownerId !== currentUid;
  const shouldRekey =
    Boolean(forceFreshIds) ||
    (foreignOwner && !existingOwnedIds.has(record.id)) ||
    record.id.startsWith('demo_');

  const nextId = shouldRekey ? generateId() : record.id;
  const nextTok =
    shouldRekey || usedTokens.has(record.tok) ? generateTok() : record.tok;
  usedTokens.add(nextTok);

  return {
    ...record,
    id: nextId,
    tok: nextTok,
    ...(currentUid ? { ownerId: currentUid } : {}),
  };
}

export const SECONDARY_SYNC_TTL_MS = 24 * 60 * 60 * 1000;
export const AUTO_CONNECTION_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export function shouldFetchSecondaryFromServer(
  lastSyncMs: number | null | undefined,
  options?: { force?: boolean; nowMs?: number; ttlMs?: number }
): boolean {
  if (options?.force) return true;
  if (typeof lastSyncMs !== 'number' || !Number.isFinite(lastSyncMs) || lastSyncMs <= 0) {
    return true;
  }
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SECONDARY_SYNC_TTL_MS;
  return nowMs - lastSyncMs >= ttlMs;
}

/**
 * Recovers cleanly when deleting an owned document fails with permission-denied or not-found
 * because either the primary doc is already missing on Firestore (offline-created/already-deleted)
 * or a paired secondary doc (such as track/{tok}) was missing and aborted a batch delete.
 */
export async function deleteOwnedEntitySafely(params: {
  commitBatchOrDocDelete: () => Promise<void>;
  fetchPrimarySnap: () => Promise<DocSnapshotLike>;
  deletePrimaryStandalone?: () => Promise<void>;
  deleteSecondaryBestEffort?: () => Promise<void>;
  uid?: string;
  isQuotaOrOffline: (err: unknown) => boolean;
  allowSharedShopOwner?: boolean;
}): Promise<'deleted' | 'already_missing'> {
  const {
    commitBatchOrDocDelete,
    fetchPrimarySnap,
    deletePrimaryStandalone,
    deleteSecondaryBestEffort,
    uid,
    isQuotaOrOffline,
    allowSharedShopOwner = false,
  } = params;

  try {
    await commitBatchOrDocDelete();
    return 'deleted';
  } catch (err) {
    if (isQuotaOrOffline(err)) {
      throw err;
    }

    const code = String((err as { code?: unknown })?.code ?? '').toLowerCase();
    const isNotFound = code.includes('not-found');
    if (!isFirestorePermissionDeniedError(err) && !isNotFound) {
      throw err;
    }

    let snap: DocSnapshotLike | null = null;
    try {
      snap = await fetchPrimarySnap();
    } catch (probeErr) {
      if (isQuotaOrOffline(probeErr)) {
        throw probeErr;
      }
      throw err;
    }

    if (!snap.exists()) {
      if (deleteSecondaryBestEffort) {
        await deleteSecondaryBestEffort().catch(() => {});
      }
      return 'already_missing';
    }

    const data = snap.data();
    const ownerId = typeof data?.ownerId === 'string' ? data.ownerId : '';
    if ((allowSharedShopOwner || !uid || !ownerId || ownerId === uid) && deletePrimaryStandalone) {
      await deletePrimaryStandalone();
      if (deleteSecondaryBestEffort) {
        await deleteSecondaryBestEffort().catch(() => {});
      }
      return 'deleted';
    }

    throw err;
  }
}

export function reconcileRekeyedEntityList<T extends { id: string }>(
  prev: T[],
  rekeyedMap: Map<string, T>,
  sortFn: (a: T, b: T) => number
): T[] {
  if (rekeyedMap.size === 0) return prev;
  const map = new Map<string, T>();
  for (const item of prev) {
    const next = rekeyedMap.get(item.id) || item;
    map.set(next.id, next);
  }
  return Array.from(map.values()).sort(sortFn);
}

/**
 * Only run one-time empty-server auto-migration when a verified server snapshot
 * (`!fromCache`) confirms the remote collection is genuinely empty. Cached empty
 * snapshots on cold start/offline must never trigger `migrate_*` uploads.
 */
export function shouldRunEmptyServerMigration(params: {
  isFirstSnapshot: boolean;
  serverCount: number;
  fromCache: boolean;
}): boolean {
  return params.isFirstSnapshot && !params.fromCache && params.serverCount === 0;
}

/**
 * Determines whether a queued pending op should yield to an existing in-flight entry.
 * Normal flushes always skip active in-flight entries. Forced manual flushes only skip
 * genuinely fresh uncommitted entries (< ttlMs old) so dead/stuck locks can recover.
 */
export function shouldSkipInFlightDuringFlush<T>(
  entry: InFlightUpsertEntry<T> | undefined,
  options?: { force?: boolean; nowMs?: number; ttlMs?: number }
): boolean {
  if (!entry) return false;
  if (!options?.force) return true;
  if (typeof entry.committedAtMs === 'number') {
    const nowMs = options.nowMs ?? Date.now();
    const ttlMs = options.ttlMs ?? 12_000;
    return nowMs - entry.committedAtMs < ttlMs;
  }
  return false;
}

/**
 * Clamps numeric Firestore counter/summary fields to non-negative integers so
 * strict `is int` security rules never reject floats or NaN.
 */
export function toNonNegativeInt(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

/**
 * Skips automatic startup/online `getDocFromServer(test/connection)` probes when
 * a verified Firestore sync already occurred recently.
 */
export function shouldRunAutoConnectionCheck(
  lastSyncAtMs: number | null | undefined,
  options?: { force?: boolean; nowMs?: number; minIntervalMs?: number }
): boolean {
  if (options?.force) return true;
  if (typeof lastSyncAtMs !== 'number' || !Number.isFinite(lastSyncAtMs) || lastSyncAtMs <= 0) {
    return true;
  }
  const nowMs = options?.nowMs ?? Date.now();
  const minIntervalMs = options?.minIntervalMs ?? AUTO_CONNECTION_CHECK_INTERVAL_MS;
  return nowMs - lastSyncAtMs >= minIntervalMs;
}

/**
 * Deeply compares JSON-compatible payloads (such as shop settings or tracking docs)
 * to eliminate redundant no-op Firestore writes.
 */
export function haveComparableJsonValues(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!haveComparableJsonValues(a[i], b[i])) return false;
    }
    return true;
  }
  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;
  const keys = Array.from(new Set([...Object.keys(aRec), ...Object.keys(bRec)]));
  for (const k of keys) {
    if (!haveComparableJsonValues(aRec[k], bRec[k])) return false;
  }
  return true;
}


