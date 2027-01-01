// Versanddienst für Push-Nachrichten der Narrenkreis App (Cloudflare Worker).
// Gespeichert werden nur die Push-Adressen der Geräte. Die Texte sind fest vorgegeben,
// Inhalte aus der App (Nachrichtentext, Titel) werden nie übertragen.
import { b64u, unb64u, encryptPayload, createVapidKeys, vapidHeader } from './webpush.js';

const APP_ORIGIN = 'https://narrenkreis-bruchsal.web.app';
const PROJECT = 'gen-lang-client-0029892754';
const DATABASE = 'ai-studio-vereinshubausflu-9ed48672-f54a-4fa6-b309-aef756c445bf';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const BATCH = 20; // Gratis-Tarif: wenige Aufrufe und wenig Rechenzeit je Anfrage
const PER_MINUTE = 30;

export const TEXTS = {
  termin: { title: 'Neuer Termin', body: 'Im Kalender steht ein neuer Termin.', tab: 'calendar' },
  forum: { title: 'Neuer Forumsbeitrag', body: 'Im Forum gibt es etwas Neues.', tab: 'forum' },
  nachricht: { title: 'Neue Nachricht', body: 'Du hast eine Nachricht erhalten.', tab: 'messages' },
};

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^jmt17\.google\.com$/, /\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

export function isPushEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && PUSH_HOSTS.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

const cors = {
  'Access-Control-Allow-Origin': APP_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  Vary: 'Origin',
};

const reply = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors } });

const decodePart = (part) => JSON.parse(new TextDecoder().decode(unb64u(part)));

// Prüft das Anmelde-Token von Firebase und ob es zu einem Mitgliedsprofil gehört.
// Gibt bei Ablehnung einen kurzen Grund zurück (ohne persönliche Daten), damit Fehler auffindbar sind.
async function authenticate(request) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const [head, body, signature] = token.split('.');
  if (!signature) return { reason: 'kein-token' };
  let header;
  let claims;
  try {
    header = decodePart(head);
    claims = decodePart(body);
  } catch {
    return { reason: 'token-unlesbar' };
  }
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256' || claims.aud !== PROJECT || claims.iss !== `https://securetoken.google.com/${PROJECT}`) return { reason: 'token-fremd' };
  if (!claims.sub || claims.exp <= now) return { reason: 'token-abgelaufen' };

  const { keys } = await (await fetch(JWKS_URL, { cf: { cacheTtl: 3600, cacheEverything: true } })).json();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return { reason: 'schluessel-fehlt' };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64u(signature), new TextEncoder().encode(`${head}.${body}`));
  if (!valid) return { reason: 'signatur' };

  // Die Firestore-Regeln erlauben nur das Lesen der eigenen Zuordnung.
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${DATABASE}/documents/members/${encodeURIComponent(claims.sub)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) return { reason: `profil-${res.status}` };
  const profileId = (await res.json()).fields?.profileId?.stringValue;
  if (!profileId) return { reason: 'profil-leer' };
  return { user: { uid: claims.sub, profileId, email: String(claims.email || '').toLowerCase() } };
}

async function vapidKeys(env) {
  const stored = await env.PUSH.get('vapid', 'json');
  if (stored) return stored;
  const created = await createVapidKeys();
  await env.PUSH.put('vapid', JSON.stringify(created));
  return created;
}

async function deviceKey(endpoint) {
  return `sub:${b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))}`;
}

async function allowed(env, uid) {
  const key = `rate:${uid}:${Math.floor(Date.now() / 60000)}`;
  const count = Number(await env.PUSH.get(key)) || 0;
  if (count >= PER_MINUTE) return false;
  await env.PUSH.put(key, String(count + 1), { expirationTtl: 120 });
  return true;
}

async function notify(env, user, input) {
  const text = TEXTS[input.type];
  if (!text) return reply(400, { error: 'Unbekannte Art' });
  if (input.type === 'nachricht' && !(Array.isArray(input.to) && input.to.length)) {
    return reply(400, { error: 'Empfänger fehlt' });
  }
  if (!(await allowed(env, user.uid))) return reply(429, { error: 'Zu viele Nachrichten' });
  const wanted = Array.isArray(input.to) ? new Set(input.to.map((v) => String(v).toLowerCase())) : null;

  const page = await env.PUSH.list({ prefix: 'sub:', limit: BATCH, cursor: input.cursor || undefined });
  const vapid = await vapidKeys(env);
  const payload = JSON.stringify({ title: text.title, body: text.body, tab: text.tab, tag: input.type });
  const headers = new Map();
  let sent = 0;

  for (const entry of page.keys) {
    const device = entry.metadata;
    if (!device || device.uid === user.uid) continue;
    if (wanted && !wanted.has(device.profileId.toLowerCase()) && !wanted.has(device.email)) continue;
    const origin = new URL(device.endpoint).origin;
    if (!headers.has(origin)) headers.set(origin, await vapidHeader(vapid, device.endpoint, APP_ORIGIN));
    try {
      const res = await fetch(device.endpoint, {
        method: 'POST',
        headers: { Authorization: headers.get(origin), 'Content-Encoding': 'aes128gcm', TTL: '86400', Urgency: 'high' },
        body: await encryptPayload(device.keys, payload),
      });
      if (res.status === 404 || res.status === 410) await env.PUSH.delete(entry.name);
      else if (res.ok) sent += 1;
    } catch {
      // Ein nicht erreichbares Gerät darf die anderen nicht aufhalten.
    }
  }
  return reply(200, { sent, cursor: page.list_complete ? null : page.cursor });
}

// Testnachricht an genau das anfragende Gerät: zeigt, ob der Dienst es kennt und
// ob der Push-Anbieter die Nachricht annimmt.
async function testPush(env, user, input) {
  if (!(await allowed(env, user.uid))) return reply(429, { error: 'Zu viele Nachrichten' });
  const { metadata: device } = await env.PUSH.getWithMetadata(await deviceKey(String(input.endpoint || '')));
  if (!device || device.uid !== user.uid) return reply(200, { registered: false });
  const vapid = await vapidKeys(env);
  const payload = JSON.stringify({ title: 'Testnachricht', body: 'Push funktioniert auf diesem Gerät.', tab: 'profile', tag: 'test' });
  const res = await fetch(device.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(vapid, device.endpoint, APP_ORIGIN),
      'Content-Encoding': 'aes128gcm',
      TTL: '300',
      Urgency: 'high',
    },
    body: await encryptPayload(device.keys, payload),
  });
  return reply(200, { registered: true, status: res.status });
}

async function handle(request, env) {
  const { pathname } = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method === 'GET' && pathname === '/vapid') return reply(200, { publicKey: (await vapidKeys(env)).publicKey });
  if (request.method !== 'POST') return reply(404, { error: 'Nicht gefunden' });

  const { user, reason } = await authenticate(request);
  if (!user) return reply(401, { error: reason });
  const input = await request.json().catch(() => null);
  if (!input) return reply(400, { error: 'Ungültige Anfrage' });

  if (pathname === '/subscribe') {
    const { endpoint, keys } = input.subscription || {};
    // Nur den Rechnernamen nennen, nie die vollständige Push-Adresse.
    if (!isPushEndpoint(endpoint)) return reply(400, { error: `Unbekannter Push-Dienst: ${URL.canParse(endpoint) ? new URL(endpoint).hostname : 'ohne Adresse'}` });
    if (!keys?.p256dh || !keys?.auth) return reply(400, { error: 'Schlüssel fehlen' });
    const metadata = { ...user, endpoint, keys: { p256dh: String(keys.p256dh), auth: String(keys.auth) } };
    if (JSON.stringify(metadata).length > 1024) return reply(400, { error: 'Gerätedaten zu lang' });
    await env.PUSH.put(await deviceKey(endpoint), '', { metadata });
    return reply(200, { ok: true });
  }
  if (pathname === '/unsubscribe') {
    const key = await deviceKey(String(input.endpoint || ''));
    const { metadata } = await env.PUSH.getWithMetadata(key);
    if (metadata?.uid === user.uid) await env.PUSH.delete(key);
    return reply(200, { ok: true });
  }
  if (pathname === '/notify') return notify(env, user, input);
  if (pathname === '/test') return testPush(env, user, input);
  return reply(404, { error: 'Nicht gefunden' });
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (err) {
      // Mit CORS-Kopf antworten, sonst sieht die App den Fehler nicht.
      return reply(500, { error: String(err?.message || err).slice(0, 120) });
    }
  },
};
