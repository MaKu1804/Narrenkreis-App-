// Helpers for recovering from crashes, especially missing code chunks after an app update.

const RELOAD_FLAG_KEY = 'nk-chunk-reload-at';
const RELOAD_COOLDOWN_MS = 60_000;

const CHUNK_ERROR_PATTERNS = [
  'failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'importing a module script failed',
  'unable to preload css',
  'loading chunk',
  'loading css chunk',
];

/**
 * True for errors that happen when the browser still runs an older app version whose code
 * chunks no longer exist on the server (typical right after publishing a new version).
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name = typeof (error as { name?: unknown }).name === 'string' ? (error as { name: string }).name : '';
  const message =
    typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : typeof error === 'string'
        ? error
        : '';
  if (name === 'ChunkLoadError') return true;
  const lower = message.toLowerCase();
  return CHUNK_ERROR_PATTERNS.some((pattern) => lower.includes(pattern));
}

/** Decides whether an automatic reload is allowed (at most once per cooldown window). */
export function shouldAutoReload(lastReloadAt: number | null, now: number): boolean {
  if (lastReloadAt === null || !Number.isFinite(lastReloadAt)) return true;
  return now - lastReloadAt > RELOAD_COOLDOWN_MS;
}

function readLastReload(): number | null {
  try {
    const raw = sessionStorage.getItem(RELOAD_FLAG_KEY);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Reloads the page once to fetch the newest app version. Returns false if a reload already
 * happened moments ago, so the caller can show an error screen instead of looping.
 */
export function reloadOnceForNewVersion(): boolean {
  const now = Date.now();
  if (!shouldAutoReload(readLastReload(), now)) return false;
  try {
    sessionStorage.setItem(RELOAD_FLAG_KEY, String(now));
  } catch {
    // Storage blocked: still reload once; the cooldown simply cannot be remembered.
  }
  window.location.reload();
  return true;
}
