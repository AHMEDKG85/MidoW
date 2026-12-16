import type { AppPage, NavPage } from '../types/optics';

export const AUTHORIZED_SHOP_ADMIN_EMAILS = [
  'a3972098@gmail.com',
  'ah429034@gmail.com',
  'ahmeddres66@gmail.com',
  'm43688481@gmail.com',
  'm64152228@gmail.com',
] as const;

const AUTHORIZED_EMAIL_SET = new Set<string>(AUTHORIZED_SHOP_ADMIN_EMAILS);

const PUBLIC_TRACK_TOKEN_REGEX = /^[a-zA-Z0-9_-]{8,32}$/;

const ADMIN_NAV_PAGES = new Set<NavPage>([
  'customers',
  'orders',
  'inventory',
  'lens-inventory',
  'glasses-catalog',
  'reviews',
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

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return AUTHORIZED_EMAIL_SET.has(normalized);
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
