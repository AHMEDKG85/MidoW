import { extractPublicTrackToken } from './adminAuth';

export type AppSurfaceKind = 'inventory' | 'operations' | 'tracking';

export interface PublicTrackingTarget {
  mode: 'customer' | 'repair';
  token: string | null;
  hasExplicitToken: boolean;
}

const ADMIN_BASE_PREFIXES = ['/admin', '/ops', '/manage'] as const;

const DEDICATED_TRACKING_HOSTS = new Set<string>([
  'mido-rho.vercel.app',
  'mido-optics-tracking.vercel.app',
]);

export function normalizeAppPathname(pathname: string): string {
  const withoutRepoBase = String(pathname || '').replace(/^\/MidoOpticWeb(?=\/|$)/, '');
  const trimmed = withoutRepoBase.trim();
  if (!trimmed || trimmed === '/') return '/';
  const clean = trimmed.replace(/\/+$/, '');
  return clean.startsWith('/') ? clean : `/${clean}`;
}

export function stripAdminPathname(pathname: string): string {
  const normalized = normalizeAppPathname(pathname);
  for (const prefix of ADMIN_BASE_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      return '';
    }
  }
  return normalized === '/' ? '' : normalized;
}

export function isDedicatedTrackingHost(hostname: string | null | undefined): boolean {
  const clean = String(hostname || '').trim().toLowerCase();
  if (!clean) return false;
  return DEDICATED_TRACKING_HOSTS.has(clean);
}

export function isEditorPreviewHost(hostname: string | null | undefined): boolean {
  const clean = String(hostname || '').trim().toLowerCase();
  if (!clean) return false;
  return (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean.startsWith('ais-dev-')
  );
}

export function isOperationsAdminPath(pathname: string): boolean {
  const clean = normalizeAppPathname(pathname);
  return ADMIN_BASE_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`)
  );
}

export function resolveAppSurface(params: {
  pathname: string;
  hostname?: string;
  search?: string;
  hash?: string;
}): AppSurfaceKind {
  const path = normalizeAppPathname(params.pathname);
  if (path === '/inventory' || path.startsWith('/inventory/')) {
    return 'inventory';
  }
  if (isDedicatedTrackingHost(params.hostname)) {
    return 'tracking';
  }
  if (isOperationsAdminPath(path)) {
    return 'operations';
  }
  // Customer links (#track-…, /tracking/…) open on any host; everything else is the admin app.
  return parsePublicTrackingTarget(params).token ? 'tracking' : 'operations';
}

export function parseUserTrackingInput(rawInput: string): PublicTrackingTarget | null {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  // Accept full tracking URLs pasted by the customer
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const fromUrl = parsePublicTrackingTarget({
        pathname: parsed.pathname,
        search: parsed.search,
        hash: parsed.hash,
      });
      if (fromUrl.token) {
        return fromUrl;
      }
    } catch {
      // fall through to direct token checks
    }
  }

  const strippedHash = raw.replace(/^#/, '').trim();
  if (strippedHash.startsWith('rtrack-')) {
    const tok = extractPublicTrackToken(strippedHash.slice(7));
    return tok ? { mode: 'repair', token: tok, hasExplicitToken: true } : null;
  }
  if (strippedHash.startsWith('track-')) {
    const tok = extractPublicTrackToken(strippedHash.slice(6));
    return tok ? { mode: 'customer', token: tok, hasExplicitToken: true } : null;
  }

  const cleanSlash = raw.replace(/^\/+/, '').trim();
  if (/^rtrack\//i.test(cleanSlash)) {
    const tok = extractPublicTrackToken(cleanSlash.slice(7));
    return tok ? { mode: 'repair', token: tok, hasExplicitToken: true } : null;
  }
  if (/^(?:tracking|track)\//i.test(cleanSlash)) {
    const rest = cleanSlash.replace(/^(?:tracking|track)\//i, '');
    if (/^repair\//i.test(rest)) {
      const tok = extractPublicTrackToken(rest.slice(7));
      return tok ? { mode: 'repair', token: tok, hasExplicitToken: true } : null;
    }
    const tok = extractPublicTrackToken(rest);
    return tok ? { mode: 'customer', token: tok, hasExplicitToken: true } : null;
  }

  const directTok = extractPublicTrackToken(strippedHash);
  if (directTok) {
    return { mode: 'customer', token: directTok, hasExplicitToken: true };
  }
  return null;
}

export function parsePublicTrackingTarget(url: {
  pathname: string;
  search?: string;
  hash?: string;
}): PublicTrackingTarget {
  const cleanHash = String(url.hash || '').replace(/^#/, '').trim();
  if (cleanHash.startsWith('rtrack-')) {
    const tok = extractPublicTrackToken(cleanHash.slice(7));
    return {
      mode: 'repair',
      token: tok || null,
      hasExplicitToken: Boolean(tok),
    };
  }
  if (cleanHash.startsWith('track-')) {
    const tok = extractPublicTrackToken(cleanHash.slice(6));
    return {
      mode: 'customer',
      token: tok || null,
      hasExplicitToken: Boolean(tok),
    };
  }
  if (cleanHash === 'rtrack') {
    return { mode: 'repair', token: null, hasExplicitToken: false };
  }
  if (cleanHash === 'track') {
    return { mode: 'customer', token: null, hasExplicitToken: false };
  }

  const searchParams = new URLSearchParams(String(url.search || '').replace(/^\?/, ''));
  const rtrackParam = searchParams.get('rtrack');
  if (rtrackParam !== null) {
    const tok = extractPublicTrackToken(rtrackParam);
    return {
      mode: 'repair',
      token: tok || null,
      hasExplicitToken: Boolean(tok),
    };
  }
  const trackParam = searchParams.get('track') ?? searchParams.get('t');
  if (trackParam !== null) {
    const tok = extractPublicTrackToken(trackParam);
    return {
      mode: 'customer',
      token: tok || null,
      hasExplicitToken: Boolean(tok),
    };
  }

  const cleanPath = normalizeAppPathname(url.pathname);
  const repairPathMatch = cleanPath.match(
    /^\/(?:tracking\/repair|track\/repair|rtrack)\/([^/?#]+)$/i
  );
  if (repairPathMatch) {
    const tok = extractPublicTrackToken(repairPathMatch[1]);
    return {
      mode: 'repair',
      token: tok || null,
      hasExplicitToken: Boolean(tok),
    };
  }
  const customerPathMatch = cleanPath.match(/^\/(?:tracking|track)\/([^/?#]+)$/i);
  if (customerPathMatch) {
    const tok = extractPublicTrackToken(customerPathMatch[1]);
    return {
      mode: 'customer',
      token: tok || null,
      hasExplicitToken: Boolean(tok),
    };
  }

  return {
    mode: 'customer',
    token: null,
    hasExplicitToken: false,
  };
}
