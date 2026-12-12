import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearClubDataFromLocalStorage,
  isClubDataStorageKey,
  isPreservedPreferenceKey,
  MinimalStorageLike,
  PRESERVED_LOCAL_STORAGE_KEYS,
  writeProtectedClubStorage,
} from './storagePrivacy';

function createMemoryStorage(initial: Record<string, string> = {}): MinimalStorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test('clearClubDataFromLocalStorage removes all club/member/email/protocol keys and preserves UI settings', () => {
  const storage = createMemoryStorage({
    narrenkreis_theme_dark: 'true',
    narrenkreis_pwa_banner_dismissed: 'true',
    narrenkreis_bruchsal_v3_clean_users: '[{"id":"u1"}]',
    narrenkreis_bruchsal_v3_clean_clubs: '[{"id":"c1"}]',
    narrenkreis_bruchsal_v3_clean_protocols: '[{"id":"p1"}]',
    narrenkreis_bruchsal_v3_clean_forumPosts: '[{"id":"f1"}]',
    narrenkreis_bruchsal_v3_clean_excursions: '[{"id":"e1"}]',
    narrenkreis_bruchsal_v3_clean_sentEmails: '[{"id":"m1"}]',
    narrenkreis_bruchsal_v3_clean_vereinigungEntries: '[{"id":"v1"}]',
    narrenkreis_bruchsal_v3_clean_vereinigungSettings: '{"id":"cfg"}',
    narrenkreis_bruchsal_v3_clean_ozmForumPosts: '[]',
    narrenkreis_bruchsal_v3_clean_wurfmaterialCatalogs: '[]',
    narrenkreis_bruchsal_v3_clean_tuevAppointments: '[]',
    narrenkreis_bruchsal_v3_clean_ozmFiles: '[]',
    narrenkreis_bruchsal_v3_clean_deleted_protocols: '[]',
    narrenkreis_firestore_seeded_v3_clean: 'true',
    nk_viewed_notification_ids_v3: '["n1"]',
    nk_notifications_all_read_time_v3: '1700000000000',
  });

  const removed = clearClubDataFromLocalStorage(storage);

  assert.equal(removed.length, 16);
  for (const key of PRESERVED_LOCAL_STORAGE_KEYS) {
    assert.ok(storage.getItem(key) !== null, `Expected ${key} to stay preserved`);
    assert.equal(isPreservedPreferenceKey(key), true);
    assert.equal(isClubDataStorageKey(key), false);
  }
  assert.equal(storage.getItem('narrenkreis_bruchsal_v3_clean_users'), null);
  assert.equal(storage.getItem('narrenkreis_bruchsal_v3_clean_sentEmails'), null);
  assert.equal(storage.getItem('narrenkreis_bruchsal_v3_clean_vereinigungEntries'), null);
  assert.equal(storage.getItem('nk_viewed_notification_ids_v3'), null);
});

test('writeProtectedClubStorage refuses writes when signed out and allows writes when signed in', () => {
  const storage = createMemoryStorage();

  const wroteSignedOut = writeProtectedClubStorage(
    'narrenkreis_bruchsal_v3_clean_users',
    '[{"id":"u1"}]',
    false,
    storage
  );
  assert.equal(wroteSignedOut, false);
  assert.equal(storage.getItem('narrenkreis_bruchsal_v3_clean_users'), null);

  const wroteSignedIn = writeProtectedClubStorage(
    'narrenkreis_bruchsal_v3_clean_users',
    '[{"id":"u1"}]',
    true,
    storage
  );
  assert.equal(wroteSignedIn, true);
  assert.equal(storage.getItem('narrenkreis_bruchsal_v3_clean_users'), '[{"id":"u1"}]');
});
