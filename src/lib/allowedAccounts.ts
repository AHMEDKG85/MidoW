import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  handleFirestoreWriteError,
  OperationType,
} from './firebase';
import {
  clearRuntimeAllowedAdminEmails,
  isOwnerAdminEmail,
  isOwnerAdminUser,
  isPreauthorizedAdminEmail,
  isValidAllowedEmail,
  normalizeAllowedEmail,
  setRuntimeAllowedAdminEmail,
} from '../utils/adminAuth';

export interface AllowedAccountRecord {
  id: string;
  email: string;
  label: string;
  enabled: boolean;
  addedByUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AllowedStatusResult {
  allowed: boolean;
  isOwner: boolean;
  reason?: 'signed_out' | 'unverified' | 'not_listed' | 'disabled' | 'check_failed';
}

const ALLOWED_ACCOUNTS_COLLECTION = 'allowedAccounts';

function timestampToMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function parseAllowedAccountDoc(id: string, data: Record<string, unknown>): AllowedAccountRecord {
  return {
    id,
    email: normalizeAllowedEmail(String(data.email || '')),
    label: String(data.label || '').trim().slice(0, 60),
    enabled: data.enabled === true,
    addedByUid: String(data.addedByUid || ''),
    createdAtMs: timestampToMs(data.createdAt),
    updatedAtMs: timestampToMs(data.updatedAt),
  };
}

export async function computeAllowedEmailHash(email: string): Promise<string> {
  const normalized = normalizeAllowedEmail(email);
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyCurrentUserAllowed(user: User | null): Promise<AllowedStatusResult> {
  if (!user) {
    clearRuntimeAllowedAdminEmails();
    return { allowed: false, isOwner: false, reason: 'signed_out' };
  }
  if (user.emailVerified !== true || !user.email) {
    clearRuntimeAllowedAdminEmails();
    return { allowed: false, isOwner: false, reason: 'unverified' };
  }
  if (isOwnerAdminEmail(user.email)) {
    return { allowed: true, isOwner: true };
  }
  if (isPreauthorizedAdminEmail(user.email)) {
    return { allowed: true, isOwner: false };
  }

  const normalized = normalizeAllowedEmail(user.email);
  try {
    const hash = await computeAllowedEmailHash(normalized);
    const snap = await getDoc(doc(db, ALLOWED_ACCOUNTS_COLLECTION, hash));
    if (!snap.exists()) {
      setRuntimeAllowedAdminEmail(normalized, false);
      return { allowed: false, isOwner: false, reason: 'not_listed' };
    }
    const data = snap.data() as Record<string, unknown>;
    const docEmail = normalizeAllowedEmail(String(data.email || ''));
    const enabled = data.enabled === true;
    if (docEmail === normalized && enabled) {
      setRuntimeAllowedAdminEmail(normalized, true);
      return { allowed: true, isOwner: false };
    }
    setRuntimeAllowedAdminEmail(normalized, false);
    return { allowed: false, isOwner: false, reason: enabled ? 'not_listed' : 'disabled' };
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    setRuntimeAllowedAdminEmail(normalized, false);
    if (msg.includes('permission-denied') || msg.includes('missing or insufficient permissions')) {
      return { allowed: false, isOwner: false, reason: 'not_listed' };
    }
    return { allowed: false, isOwner: false, reason: 'check_failed' };
  }
}

/**
 * Watches the current user's authorization record in real time so that
 * disabling, deleting, or enabling an allowed account takes effect instantaneously.
 */
export function subscribeCurrentUserAllowed(
  user: User | null,
  onStatus: (result: AllowedStatusResult) => void
): () => void {
  if (!user) {
    clearRuntimeAllowedAdminEmails();
    onStatus({ allowed: false, isOwner: false, reason: 'signed_out' });
    return () => {};
  }
  if (user.emailVerified !== true || !user.email) {
    clearRuntimeAllowedAdminEmails();
    onStatus({ allowed: false, isOwner: false, reason: 'unverified' });
    return () => {};
  }
  if (isOwnerAdminEmail(user.email)) {
    onStatus({ allowed: true, isOwner: true });
    return () => {};
  }
  if (isPreauthorizedAdminEmail(user.email)) {
    onStatus({ allowed: true, isOwner: false });
    return () => {};
  }

  const normalized = normalizeAllowedEmail(user.email);
  let cancelled = false;
  let unsubDoc: () => void = () => {};

  void computeAllowedEmailHash(normalized)
    .then((hash) => {
      if (cancelled) return;
      unsubDoc = onSnapshot(
        doc(db, ALLOWED_ACCOUNTS_COLLECTION, hash),
        (snap) => {
          if (cancelled) return;
          if (!snap.exists()) {
            setRuntimeAllowedAdminEmail(normalized, false);
            onStatus({ allowed: false, isOwner: false, reason: 'not_listed' });
            return;
          }
          const data = snap.data() as Record<string, unknown>;
          const docEmail = normalizeAllowedEmail(String(data.email || ''));
          const enabled = data.enabled === true;
          if (docEmail === normalized && enabled) {
            setRuntimeAllowedAdminEmail(normalized, true);
            onStatus({ allowed: true, isOwner: false });
          } else {
            setRuntimeAllowedAdminEmail(normalized, false);
            onStatus({
              allowed: false,
              isOwner: false,
              reason: enabled ? 'not_listed' : 'disabled',
            });
          }
        },
        (err) => {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
          setRuntimeAllowedAdminEmail(normalized, false);
          if (msg.includes('permission-denied') || msg.includes('missing or insufficient permissions')) {
            onStatus({ allowed: false, isOwner: false, reason: 'not_listed' });
          } else {
            onStatus({ allowed: false, isOwner: false, reason: 'check_failed' });
          }
        }
      );
    })
    .catch(() => {
      if (cancelled) return;
      setRuntimeAllowedAdminEmail(normalized, false);
      onStatus({ allowed: false, isOwner: false, reason: 'check_failed' });
    });

  return () => {
    cancelled = true;
    unsubDoc();
  };
}

export function useAuthorizedAdminStatus(user: User | null): {
  checking: boolean;
  allowed: boolean;
  isOwner: boolean;
  deniedReason?: 'signed_out' | 'unverified' | 'not_listed' | 'disabled' | 'check_failed';
} {
  const uid = user?.uid ?? null;
  const email = user?.email ?? null;
  const emailVerified = user?.emailVerified === true;

  const isImmediateOwner = Boolean(user && emailVerified && isOwnerAdminEmail(email));
  const isImmediateAuthorized = Boolean(
    user && emailVerified && (isImmediateOwner || isPreauthorizedAdminEmail(email))
  );
  const isImmediateDenied = Boolean(!user || !emailVerified || !email);

  const [state, setState] = useState<{
    key: string;
    checking: boolean;
    allowed: boolean;
    isOwner: boolean;
    deniedReason?: 'signed_out' | 'unverified' | 'not_listed' | 'disabled' | 'check_failed';
  }>(() => ({
    key: `${uid || 'none'}:${email || ''}:${emailVerified ? '1' : '0'}`,
    checking: !isImmediateAuthorized && !isImmediateDenied,
    allowed: isImmediateAuthorized,
    isOwner: isImmediateOwner,
  }));

  const currentKey = `${uid || 'none'}:${email || ''}:${emailVerified ? '1' : '0'}`;

  useEffect(() => {
    if (isImmediateDenied) {
      clearRuntimeAllowedAdminEmails();
      setState({
        key: currentKey,
        checking: false,
        allowed: false,
        isOwner: false,
        deniedReason: !user ? 'signed_out' : 'unverified',
      });
      return;
    }
    if (isImmediateAuthorized) {
      setState({
        key: currentKey,
        checking: false,
        allowed: true,
        isOwner: isImmediateOwner,
      });
      return;
    }

    setState({
      key: currentKey,
      checking: true,
      allowed: false,
      isOwner: false,
    });

    const unsub = subscribeCurrentUserAllowed(user, (res) => {
      setState({
        key: currentKey,
        checking: false,
        allowed: res.allowed,
        isOwner: res.isOwner,
        deniedReason: res.reason,
      });
    });

    return () => {
      unsub();
    };
  }, [currentKey, isImmediateAuthorized, isImmediateDenied, isImmediateOwner, user]);

  if (isImmediateAuthorized) {
    return { checking: false, allowed: true, isOwner: isImmediateOwner };
  }
  if (isImmediateDenied) {
    return {
      checking: false,
      allowed: false,
      isOwner: false,
      deniedReason: !user ? 'signed_out' : 'unverified',
    };
  }
  if (state.key !== currentKey) {
    return { checking: true, allowed: false, isOwner: false };
  }
  return {
    checking: state.checking,
    allowed: state.allowed,
    isOwner: state.isOwner,
    deniedReason: state.deniedReason,
  };
}

export async function listAllowedAccounts(): Promise<AllowedAccountRecord[]> {
  if (!isOwnerAdminUser(auth.currentUser)) {
    throw new Error('صلاحية إدارة الحسابات متاحة للمالك الرئيسي فقط.');
  }
  try {
    const q = query(collection(db, ALLOWED_ACCOUNTS_COLLECTION), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => parseAllowedAccountDoc(d.id, d.data() as Record<string, unknown>))
      .filter((item) => Boolean(item.email))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.email.localeCompare(b.email));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, ALLOWED_ACCOUNTS_COLLECTION);
  }
}

export function subscribeAllowedAccounts(
  onUpdate: (accounts: AllowedAccountRecord[]) => void,
  onError: (error: Error) => void
): () => void {
  if (!isOwnerAdminUser(auth.currentUser)) {
    onError(new Error('صلاحية إدارة الحسابات متاحة للمالك الرئيسي فقط.'));
    return () => {};
  }
  const q = query(collection(db, ALLOWED_ACCOUNTS_COLLECTION), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => parseAllowedAccountDoc(d.id, d.data() as Record<string, unknown>))
        .filter((item) => Boolean(item.email))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.email.localeCompare(b.email));
      onUpdate(list);
    },
    (err) => {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export async function addAllowedAccount(params: {
  email: string;
  label?: string;
}): Promise<AllowedAccountRecord> {
  const currentUser = auth.currentUser;
  if (!isOwnerAdminUser(currentUser) || !currentUser) {
    throw new Error('صلاحية إضافة الحسابات متاحة للمالك الرئيسي فقط.');
  }
  const email = normalizeAllowedEmail(params.email);
  if (!isValidAllowedEmail(email)) {
    throw new Error('أدخل بريد Gmail / Google صحيح.');
  }
  if (isOwnerAdminEmail(email)) {
    throw new Error('هذا هو حساب المالك الرئيسي وهو مسموح دائماً.');
  }
  if (isPreauthorizedAdminEmail(email)) {
    throw new Error('هذا الحساب معتمد ومفعّل للمزامنة بالفعل.');
  }
  const label = String(params.label || '').trim().slice(0, 60);
  const id = await computeAllowedEmailHash(email);
  const path = `${ALLOWED_ACCOUNTS_COLLECTION}/${id}`;
  try {
    await setDoc(doc(db, ALLOWED_ACCOUNTS_COLLECTION, id), {
      email,
      label,
      enabled: true,
      addedByUid: currentUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      id,
      email,
      label,
      enabled: true,
      addedByUid: currentUser.uid,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.CREATE, path);
  }
}

export async function setAllowedAccountEnabled(
  id: string,
  enabled: boolean
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerAdminUser(currentUser) || !currentUser) {
    throw new Error('صلاحية تعديل الحسابات متاحة للمالك الرئيسي فقط.');
  }
  const path = `${ALLOWED_ACCOUNTS_COLLECTION}/${id}`;
  try {
    await updateDoc(doc(db, ALLOWED_ACCOUNTS_COLLECTION, id), {
      enabled,
      addedByUid: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.UPDATE, path);
  }
}

export async function removeAllowedAccount(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerAdminUser(currentUser) || !currentUser) {
    throw new Error('صلاحية حذف الحسابات متاحة للمالك الرئيسي فقط.');
  }
  const path = `${ALLOWED_ACCOUNTS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, ALLOWED_ACCOUNTS_COLLECTION, id));
  } catch (err) {
    handleFirestoreWriteError(err, OperationType.DELETE, path);
  }
}
