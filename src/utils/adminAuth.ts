import type { AppPage, NavPage } from '../types/optics';

export const OWNER_ADMIN_EMAIL = 'ahmeddres66@gmail.com';
export const SYNCED_CO_ADMIN_EMAIL = 'ah429034@gmail.com';

export const AUTHORIZED_SHOP_ADMIN_EMAILS = [
  OWNER_ADMIN_EMAIL,
  SYNCED_CO_ADMIN_EMAIL,
] as const;

const PREAUTHORIZED_EMAIL_SET = new Set<string>(AUTHORIZED_SHOP_ADMIN_EMAILS);
const runtimeAllowedEmailSet = new Set<string>();

const PUBLIC_TRACK_TOKEN_REGEX = /^[a-zA-Z0-9_-]{8,32}$/;
const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ADMIN_NAV_PAGES = new Set<NavPage>([
  'customers',
  'orders',
  'inventory',
  'lens-inventory',
  'repairs',
  'repair-orders',
  'archive',
  'prices',
  'stats',
  'settings',
  'sync-status',
]);

export interface AdminUserLike {
  email?: string | null;
  emailVerified?: boolean | null;
}

export function normalizeAllowedEmail(email: string | null | undefined): string {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

export function isValidAllowedEmail(email: string | null | undefined): boolean {
  const normalized = normalizeAllowedEmail(email);
  return normalized.length >= 5 && normalized.length <= 120 && BASIC_EMAIL_REGEX.test(normalized);
}

export function isOwnerAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeAllowedEmail(email);
  if (!normalized) return false;
  return normalized === OWNER_ADMIN_EMAIL;
}

export function isOwnerAdminUser(user: AdminUserLike | null | undefined): boolean {
  if (!user) return false;
  if (user.emailVerified !== true) return false;
  return isOwnerAdminEmail(user.email);
}

export function isPreauthorizedAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeAllowedEmail(email);
  if (!normalized) return false;
  return PREAUTHORIZED_EMAIL_SET.has(normalized);
}

export function setRuntimeAllowedAdminEmail(
  email: string | null | undefined,
  allowed: boolean
): void {
  const normalized = normalizeAllowedEmail(email);
  if (!normalized) return;
  if (PREAUTHORIZED_EMAIL_SET.has(normalized)) return;
  if (allowed) {
    runtimeAllowedEmailSet.add(normalized);
  } else {
    runtimeAllowedEmailSet.delete(normalized);
  }
}

export function clearRuntimeAllowedAdminEmails(): void {
  runtimeAllowedEmailSet.clear();
}

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeAllowedEmail(email);
  if (!normalized) return false;
  return PREAUTHORIZED_EMAIL_SET.has(normalized) || runtimeAllowedEmailSet.has(normalized);
}

export function isAuthorizedAdminUser(user: AdminUserLike | null | undefined): boolean {
  if (!user) return false;
  if (user.emailVerified !== true) return false;
  return isAuthorizedAdminEmail(user.email);
}

export function extractPublicTrackToken(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!PUBLIC_TRACK_TOKEN_REGEX.test(trimmed)) return '';
  return trimmed;
}

export interface ParsedOperationsRoute {
  isPublicTrack: boolean;
  page: AppPage;
  trackToken: string | null;
}

export function parseOperationsRoute(hash: string): ParsedOperationsRoute {
  const clean = String(hash || '').replace(/^#/, '').trim();
  if (clean.startsWith('track-')) {
    const tok = extractPublicTrackToken(clean.slice(6));
    return {
      isPublicTrack: true,
      page: 'track',
      trackToken: tok || null,
    };
  }
  if (clean.startsWith('rtrack-')) {
    const tok = extractPublicTrackToken(clean.slice(7));
    return {
      isPublicTrack: true,
      page: 'rtrack',
      trackToken: tok || null,
    };
  }
  if (clean === 'track' || clean === 'rtrack') {
    return {
      isPublicTrack: true,
      page: clean,
      trackToken: null,
    };
  }
  if (ADMIN_NAV_PAGES.has(clean as NavPage)) {
    return {
      isPublicTrack: false,
      page: clean as NavPage,
      trackToken: null,
    };
  }
  return {
    isPublicTrack: false,
    page: 'customers',
    trackToken: null,
  };
}
