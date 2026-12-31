import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  doc,
  getDocFromServer,
  enableNetwork,
  disableNetwork,
  terminate,
  clearIndexedDbPersistence,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);

export function getSecondaryAdminAuth(): Auth {
  const existing = getApps().find((a) => a.name === 'admin-create');
  const secondaryApp = existing || initializeApp(firebaseConfig, 'admin-create');
  return getAuth(secondaryApp);
}

export const db = (() => {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  try {
    // Use standard streaming with automatic buffering-proxy fallback instead of
    // forcing legacy XHR long-polling (which drops initial WebChannel streams).
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalAutoDetectLongPolling: true,
      },
      dbId
    );
  } catch (e1) {
    console.warn('[Firebase] Fallback to memoryLocalCache with auto-detect long polling:', e1);
    try {
      return initializeFirestore(
        app,
        {
          localCache: memoryLocalCache(),
          experimentalAutoDetectLongPolling: true,
        },
        dbId
      );
    } catch (e2) {
      console.warn('[Firebase] Fallback to default getFirestore:', e2);
      try {
        return getFirestore(app, dbId);
      } catch (e3) {
        console.error('[Firebase] Failed to initialize Firestore:', e3);
        return getFirestore(app);
      }
    }
  }
})();

let networkSyncInitialized = false;

export function syncFirestoreNetworkWithBrowserStatus(): void {
  if (networkSyncInitialized || typeof window === 'undefined') {
    return;
  }
  networkSyncInitialized = true;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    void disableNetwork(db).catch(() => {});
  }

  window.addEventListener('offline', () => {
    void disableNetwork(db).catch(() => {});
  });

  window.addEventListener('online', () => {
    void enableNetwork(db).catch(() => {});
  });
}

syncFirestoreNetworkWithBrowserStatus();

export async function clearFirestoreOfflineCache(): Promise<void> {
  try {
    await terminate(db);
  } catch (err) {
    console.warn('[Firebase] terminate(db) Hinweis:', err);
  }
  try {
    await clearIndexedDbPersistence(db);
  } catch (err) {
    console.warn('[Firebase] clearIndexedDbPersistence(db) Hinweis:', err);
  }
}

export function isFirestoreUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; message?: unknown };
  const code = typeof errObj.code === 'string' ? errObj.code.toLowerCase() : '';
  const msg = typeof errObj.message === 'string' ? errObj.message.toLowerCase() : '';
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('operation could not be completed') ||
    msg === 'timeout'
  );
}

export async function reconnectFirestoreNetwork(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await enableNetwork(db);
  } catch (err) {
    console.warn('[Firebase] Reconnect network notice:', err);
  }
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    const checkPromise = getDocFromServer(doc(db, 'test', 'connection'));
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), 6000)
    );
    await Promise.race([checkPromise, timeoutPromise]);
    return true;
  } catch (error) {
    if (isFirestoreUnavailableError(error)) {
      console.warn('[Firebase Firestore] Client läuft im Offline-Cache Modus oder verbindet sich im Hintergrund.');
      return false;
    }
    // Any other response (including document not found or permission check) confirms the server is reached
    return true;
  }
}
