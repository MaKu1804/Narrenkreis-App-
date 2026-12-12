export const PRESERVED_LOCAL_STORAGE_KEYS = new Set<string>([
  'narrenkreis_theme_dark',
  'narrenkreis_pwa_banner_dismissed',
]);

export const STORAGE_KEY_PREFIX = 'narrenkreis_bruchsal_v3_clean_';

export interface MinimalStorageLike {
  length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KNOWN_CLUB_DATA_PREFIXES = [
  'narrenkreis_bruchsal',
  'narrenkreis_firestore',
  'nk_viewed_notification',
  'nk_notifications_',
];

export function isPreservedPreferenceKey(key: string): boolean {
  return PRESERVED_LOCAL_STORAGE_KEYS.has(key);
}

export function isClubDataStorageKey(key: string): boolean {
  if (!key || isPreservedPreferenceKey(key)) return false;
  return KNOWN_CLUB_DATA_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * Deletes all stored club, member, forum, excursion, protocol, email,
 * Vereinigung, Oberzugmarschall, seed, and notification entries from
 * localStorage while keeping UI preferences (dark mode, PWA banner dismissed).
 */
export function clearClubDataFromLocalStorage(
  storage: MinimalStorageLike | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): string[] {
  if (!storage) return [];

  const keysToRemove: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && isClubDataStorageKey(key)) {
      keysToRemove.push(key);
    }
  }

  for (const key of keysToRemove) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage access errors during cleanup
    }
  }

  return keysToRemove;
}

/**
 * Writes club data to localStorage only when a verified member session is active.
 */
export function writeProtectedClubStorage(
  key: string,
  value: string,
  isAuthenticatedMember: boolean,
  storage: MinimalStorageLike | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): boolean {
  if (!isAuthenticatedMember || !storage) {
    return false;
  }
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
