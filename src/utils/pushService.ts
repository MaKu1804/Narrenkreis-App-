// Push-Nachrichten: Anmelden des Geräts und Auslösen über den Versanddienst (push-worker/).
import { auth } from './firebase';

export const PUSH_SERVICE_URL = 'https://narrenkreis-push.martink776.workers.dev';

export type PushType = 'termin' | 'forum' | 'nachricht';

export function isPushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function post(path: string, body: unknown): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('Nicht angemeldet');
  return fetch(`${PUSH_SERVICE_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function isPushEnabled(): Promise<boolean> {
  return isPushSupported() && Notification.permission === 'granted' && Boolean(await currentSubscription());
}

function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export async function enablePush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Benachrichtigungen sind blockiert. Bitte in den Einstellungen des Browsers für diese Seite erlauben.');
  }
  const registration = await navigator.serviceWorker.ready;
  const keyResponse = await fetch(`${PUSH_SERVICE_URL}/vapid`);
  if (!keyResponse.ok) throw new Error('Der Push-Dienst ist gerade nicht erreichbar.');
  const { publicKey } = (await keyResponse.json()) as { publicKey: string };
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) }));
  const res = await post('/subscribe', { subscription: subscription.toJSON() });
  if (!res.ok) {
    const detail = await res.json().then((d: { error?: string }) => d.error).catch(() => undefined);
    await subscription.unsubscribe();
    throw new Error(`Das Gerät konnte nicht angemeldet werden. (${res.status}${detail ? `: ${detail}` : ''})`);
  }
}

export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  try {
    await post('/unsubscribe', { endpoint: subscription.endpoint });
  } catch {
    // Ohne Anmeldung oder Netz: Der Dienst räumt die ungültige Adresse beim nächsten Versand auf.
  }
  await subscription.unsubscribe();
}

/** Schickt eine Testnachricht an dieses Gerät und beschreibt das Ergebnis. */
export async function sendTestPush(): Promise<string> {
  const subscription = await currentSubscription();
  if (!subscription) return 'Dieses Gerät ist nicht angemeldet. Bitte Push einschalten.';
  const res = await post('/test', { endpoint: subscription.endpoint });
  const data = (await res.json().catch(() => ({}))) as { registered?: boolean; status?: number; error?: string };
  if (!res.ok) return `Fehler beim Versanddienst (${res.status}${data.error ? `: ${data.error}` : ''}).`;
  if (!data.registered) return 'Der Versanddienst kennt dieses Gerät nicht. Bitte Push aus- und wieder einschalten.';
  if (data.status && data.status >= 200 && data.status < 300) {
    return 'Abgeschickt und vom Push-Anbieter angenommen. Kommt in einer Minute nichts an, liegt es an den Einstellungen des Geräts.';
  }
  return `Der Push-Anbieter hat die Nachricht abgelehnt (${data.status}). Bitte Push aus- und wieder einschalten.`;
}

/** Ordnet ein bereits angemeldetes Gerät erneut dem angemeldeten Mitglied zu. */
export async function syncPush(): Promise<void> {
  try {
    const subscription = await currentSubscription();
    if (subscription) await post('/subscribe', { subscription: subscription.toJSON() });
  } catch {
    // Nicht kritisch, wird beim nächsten Start erneut versucht.
  }
}

/** Löst eine Benachrichtigung aus. Fehler werden verschluckt, damit die App nie daran hängt. */
export async function notifyPush(type: PushType, to?: string[]): Promise<void> {
  try {
    let cursor: string | null = null;
    for (let round = 0; round < 25; round++) {
      const res: Response = await post('/notify', { type, to, cursor });
      if (!res.ok) return;
      cursor = ((await res.json()) as { cursor: string | null }).cursor;
      if (!cursor) return;
    }
  } catch (err) {
    console.warn('[Push]', err);
  }
}
