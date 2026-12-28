import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import worker, { isPushEndpoint, TEXTS } from '../src/index.js';
import { b64u } from '../src/webpush.js';

function device() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return { ecdh, auth, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } };
}

function decrypt(body, dev) {
  const data = Buffer.from(body);
  const salt = data.subarray(0, 16);
  const serverPublic = data.subarray(21, 21 + data[20]);
  const cipher = data.subarray(21 + data[20]);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), dev.ecdh.getPublicKey(), serverPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', dev.ecdh.computeSecret(serverPublic), dev.auth, info, 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const gcm = createDecipheriv('aes-128-gcm', key, nonce);
  gcm.setAuthTag(cipher.subarray(cipher.length - 16));
  const plain = Buffer.concat([gcm.update(cipher.subarray(0, cipher.length - 16)), gcm.final()]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString();
}

function fakeKv() {
  const map = new Map();
  return {
    map,
    async get(k, type) { const v = map.get(k)?.value; return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; },
    async getWithMetadata(k) { return { value: map.get(k)?.value ?? null, metadata: map.get(k)?.metadata ?? null }; },
    async put(k, value, o) { map.set(k, { value, metadata: o?.metadata }); },
    async delete(k) { map.delete(k); },
    async list({ prefix }) { return { keys: [...map].filter(([k]) => k.startsWith(prefix)).map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true }; },
  };
}

const project = 'gen-lang-client-0029892754';
const rsa = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', rsa.publicKey)), kid: 'k1' };

async function token(uid, extra = {}) {
  const part = (o) => b64u(Buffer.from(JSON.stringify(o)));
  const head = part({ alg: 'RS256', kid: 'k1' });
  const body = part({ aud: project, iss: `https://securetoken.google.com/${project}`, sub: uid, email: `${uid}@example.org`, exp: Math.floor(Date.now() / 1000) + 600, ...extra });
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', rsa.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(sig)}`;
}

const pushed = [];
globalThis.fetch = async (url, options) => {
  if (String(url).includes('securetoken')) return Response.json({ keys: [jwk] });
  if (String(url).includes('firestore.googleapis.com')) {
    const uid = String(url).split('/').pop();
    return uid === 'fremd' ? new Response('', { status: 404 }) : Response.json({ fields: { profileId: { stringValue: `user_${uid}` } } });
  }
  pushed.push({ url: String(url), options });
  return new Response('', { status: 201 });
};

const env = { PUSH: fakeKv() };
const call = async (path, uid, body, raw) =>
  worker.fetch(new Request(`https://w.example${path}`, { method: 'POST', headers: { Authorization: `Bearer ${raw ?? (await token(uid))}` }, body: JSON.stringify(body) }), env);

const devices = { anna: device(), bernd: device(), carla: device() };
for (const [uid, dev] of Object.entries(devices)) {
  await call('/subscribe', uid, { subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${uid}`, keys: dev.keys } });
}

test('nur bekannte Push-Dienste werden angenommen', () => {
  assert.ok(isPushEndpoint('https://web.push.apple.com/abc'));
  assert.ok(!isPushEndpoint('https://example.org/x'));
  assert.ok(!isPushEndpoint('http://fcm.googleapis.com/x'));
});

test('ohne gültige Anmeldung oder Mitgliedsprofil geht nichts', async () => {
  assert.equal((await call('/notify', 'anna', { type: 'termin' }, 'a.b.c')).status, 401);
  assert.equal((await call('/notify', 'anna', { type: 'termin' }, await token('anna', { exp: 1 }))).status, 401);
  assert.equal((await call('/notify', 'fremd', { type: 'termin' })).status, 401);
});

test('Termin geht an alle anderen, verschlüsselt und mit festem Text', async () => {
  pushed.length = 0;
  const res = await call('/notify', 'anna', { type: 'termin', title: 'darf nicht durch' });
  assert.equal((await res.json()).sent, 2);
  const bernd = pushed.find((p) => p.url.endsWith('bernd'));
  assert.equal(JSON.parse(decrypt(bernd.options.body, devices.bernd)).title, TEXTS.termin.title);
  assert.match(bernd.options.headers.Authorization, /^vapid t=.+, k=.+/);
});

test('private Nachricht nur an die Empfänger und nie ohne Empfänger', async () => {
  pushed.length = 0;
  await call('/notify', 'anna', { type: 'nachricht', to: ['user_carla'] });
  assert.deepEqual(pushed.map((p) => p.url.split('/').pop()), ['carla']);
  assert.equal((await call('/notify', 'anna', { type: 'nachricht' })).status, 400);
});

test('nur das eigene Gerät kann abgemeldet werden', async () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/bernd';
  const count = () => [...env.PUSH.map.keys()].filter((k) => k.startsWith('sub:')).length;
  await call('/unsubscribe', 'anna', { endpoint });
  assert.equal(count(), 3);
  await call('/unsubscribe', 'bernd', { endpoint });
  assert.equal(count(), 2);
});
