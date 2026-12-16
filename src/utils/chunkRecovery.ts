import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'mido_chunk_reload_at';
const CHUNK_REFRESH_QUERY_PARAM = '_sw_r';
const DEFAULT_RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? `${error.name}: ${error.message}`
        : error && typeof error === 'object' && 'message' in error
          ? String((error as { message?: unknown }).message ?? '')
          : '';
  const lower = message.toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module') ||
    lower.includes('unable to preload css') ||
    lower.includes('loading chunk') ||
    lower.includes('loading css chunk') ||
    lower.includes('chunkloaderror')
  );
}

export function buildCacheBustedReloadUrl(currentHref: string, stamp = Date.now()): string {
  try {
    const parsed = new URL(currentHref);
    parsed.searchParams.set(CHUNK_REFRESH_QUERY_PARAM, String(stamp));
    return parsed.toString();
  } catch {
    return currentHref;
  }
}

export function stripRecoveryQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const parsed = new URL(window.location.href);
    if (!parsed.searchParams.has(CHUNK_REFRESH_QUERY_PARAM)) return;
    parsed.searchParams.delete(CHUNK_REFRESH_QUERY_PARAM);
    const nextUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl || '/');
  } catch {
    // ignore URL errors
  }
}

export function canAttemptChunkReload(now = Date.now(), cooldownMs = DEFAULT_RELOAD_COOLDOWN_MS): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage?.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastAttempt = raw ? Number(raw) : 0;
    return !Number.isFinite(lastAttempt) || lastAttempt <= 0 || now - lastAttempt >= cooldownMs;
  } catch {
    return true;
  }
}

function markChunkReloadAttempt(now = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // ignore storage errors
  }
}

async function flushStaleServiceWorkerAndCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  const jobs: Promise<unknown>[] = [];

  if ('caches' in window) {
    jobs.push(
      window.caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
        .catch(() => undefined),
    );
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    jobs.push(
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) =>
          Promise.all(
            regs.map(async (reg) => {
              try {
                if (reg.waiting) {
                  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                }
                await reg.update();
              } catch {
                // ignore individual SW update failure
              }
            }),
          ),
        )
        .catch(() => undefined),
    );
  }

  if (jobs.length === 0) return;
  await Promise.race([
    Promise.allSettled(jobs),
    new Promise((resolve) => window.setTimeout(resolve, 750)),
  ]);
}

let pendingReloadPromise: Promise<boolean> | null = null;

export function triggerChunkRecoveryReload(options?: {
  force?: boolean;
  cooldownMs?: number;
}): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  const force = Boolean(options?.force);
  const cooldownMs = options?.cooldownMs ?? DEFAULT_RELOAD_COOLDOWN_MS;
  const now = Date.now();

  if (!force && !canAttemptChunkReload(now, cooldownMs)) {
    return Promise.resolve(false);
  }
  if (pendingReloadPromise && !force) {
    return pendingReloadPromise;
  }

  markChunkReloadAttempt(now);
  const run = async (): Promise<boolean> => {
    await flushStaleServiceWorkerAndCaches();
    const targetUrl = buildCacheBustedReloadUrl(window.location.href, Date.now());
    window.location.replace(targetUrl);
    return true;
  };
  pendingReloadPromise = run();
  return pendingReloadPromise;
}

export function lazyWithChunkRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstErr) {
      if (!isChunkLoadError(firstErr)) {
        throw firstErr;
      }
      // Retry once after a short delay in case of transient network blip
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        return await importer();
      } catch (secondErr) {
        if (isChunkLoadError(secondErr)) {
          const reloaded = await triggerChunkRecoveryReload();
          if (reloaded) {
            return await new Promise<{ default: T }>(() => {
              // Keep Suspense fallback visible until browser finishes hard reload
            });
          }
        }
        throw secondErr;
      }
    }
  });
}
