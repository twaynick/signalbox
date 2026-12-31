// Notifications on people's phones and computers, with SignalBox closed (Web Push). No service to sign up for:
// the phone's own maker delivers them (Apple, Google, Mozilla or Microsoft), and what they say is encrypted
// here for that one device, so the maker can't read it.
//
// Nobody gets anything until they turn it on for a device on their Account page. Each device belongs to the
// person who was signed in there, and signing out, or being signed out by a new password, takes it off.
//
//   RFC 8030 sending · RFC 8291 encrypting (aes128gcm) · RFC 8292 saying who sent it (VAPID)

import { createCipheriv, createECDH, createHash, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';
import * as store from './store.js';
import { isLocked, userById } from './auth.js';
import { UpstreamError } from './util.js';

const MAX_DEVICES = 10;
const CONTACT = 'https://signalbox.site'; // Apple wants an address for whoever wrote the sender
const DAY = 86400;

/** What there is to hear about. `admin` ones are only for admins. */
export const KINDS = [
  { id: 'ready', name: 'Something is ready to watch', hint: 'A movie or a new show on your Watchlist finished downloading.' },
  { id: 'episodes', name: 'New episodes', hint: 'For shows on your Watchlist.' },
  { id: 'together', name: 'Watch together', hint: 'Someone wants to watch something with you right now.' },
  { id: 'offline', name: 'Offline downloads', hint: 'Your server finished converting a video you\'re downloading, so it can be saved to this device.' },
  { id: 'zip', name: 'Shared zip files', hint: 'A zip you shared from your phone is ready to go in a repo.', admin: true },
  { id: 'answers', name: 'Answers to your requests', hint: 'An admin approved or declined something you asked for.', member: true },
  { id: 'requests', name: 'Requests waiting for you', hint: 'Someone asked for something that needs your OK, here or in Seerr, Pulsarr or Ombi, or reported a problem in Seerr.', admin: true },
  { id: 'alerts', name: 'Server problems', hint: 'A service stops answering or comes back, the VPN or a monitor is down, a Proxmox backup fails, smoke or a leak, a download is stuck, Radarr or Sonarr reports an error, a disk is almost full, or there\'s a new SignalBox version.', admin: true },
];
const forRole = (k, role) => (role === 'admin' ? !k.member : !k.admin);

/* ---------- This SignalBox's own key ---------- */

/** Made the first time somebody opens the notification settings, and kept: devices only accept messages signed with it. */
function keys() {
  const db = store.get();
  if (!db.push || !db.push.d) {
    const jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
    db.push = { x: jwk.x, y: jwk.y, d: jwk.d };
    store.saveNow();
  }
  const { x, y, d } = db.push;
  return {
    pub: Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url'),
    key: createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x, y, d } }),
  };
}

const tokens = new Map(); // push service → { jwt, exp }. Apple asks not to make a new one more than once an hour.
function authorization(endpoint) {
  const { pub, key } = keys();
  const aud = new URL(endpoint).origin;
  const id = `${aud}|${pub}`;
  const now = Math.floor(Date.now() / 1000);
  let t = tokens.get(id);
  if (!t || t.exp - now < 3600) {
    const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const exp = now + DAY / 2;
    const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud, exp, sub: CONTACT })}`;
    t = { exp, jwt: `${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}` };
    tokens.set(id, t);
  }
  return `vapid t=${t.jwt}, k=${pub}`;
}

/** The message, readable only by the device whose keys these are. */
export function encrypt(text, p256dh, authSecret) {
  const theirs = Buffer.from(p256dh, 'base64url');
  const ecdh = createECDH('prime256v1');
  const ours = ecdh.generateKeys();
  const shared = ecdh.computeSecret(theirs);
  const ikm = Buffer.from(hkdfSync('sha256', shared, Buffer.from(authSecret, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32));
  const salt = randomBytes(16);
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(5);
  size.writeUInt32BE(4096, 0);
  size[4] = ours.length;
  return Buffer.concat([salt, size, ours, body]);
}

/* ---------- Devices ---------- */

// SignalBox sends to whatever address the browser gives, so only the browsers' own push services are accepted:
// otherwise anyone with an account could make the server call addresses on your network.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
function goodEndpoint(s) {
  if (typeof s !== 'string' || s.length > 1500) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  if (process.env.SB_PUSH_TEST_ORIGIN && u.origin === process.env.SB_PUSH_TEST_ORIGIN) return true; // the tests' pretend push service
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOSTS.test(u.hostname);
}

const idOf = (endpoint) => createHash('sha256').update(endpoint).digest('hex').slice(0, 16);
const devicesOf = (u) => (u && u.push && u.push.devices) || [];
const prefsOf = (u) => Object.fromEntries(KINDS.filter((k) => forRole(k, u.role)).map((k) => [k.id, !(u.push && u.push.off && u.push.off.includes(k.id))]));

function me(actor) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  return u;
}

/** For the Account page. Never includes a device's address or keys. */
export function status(actor) {
  const u = me(actor);
  if (isLocked(u)) return { locked: true };
  return {
    key: keys().pub, prefs: prefsOf(u),
    kinds: KINDS.filter((k) => forRole(k, u.role)).map(({ id, name, hint }) => ({ id, name, hint })),
    devices: devicesOf(u).map((d) => ({ id: d.id, name: d.name, at: d.at })),
  };
}

/** Turn it on for the device this comes from, or refresh what we know about it. `base` is the address SignalBox is open at there. */
export function turnOn(actor, body, base) {
  const u = me(actor);
  if (isLocked(u)) throw new UpstreamError('This is a shared demo account, so it can\'t send notifications', 403);
  const s = body.subscription && typeof body.subscription === 'object' ? body.subscription : {};
  const k = s.keys && typeof s.keys === 'object' ? s.keys : {};
  if (!goodEndpoint(s.endpoint)) throw new UpstreamError('SignalBox doesn\'t know this browser\'s notification service', 400);
  try {
    if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || Buffer.from(k.p256dh, 'base64url').length !== 65 || Buffer.from(k.auth, 'base64url').length !== 16) throw new Error('size');
    encrypt('', k.p256dh, k.auth);
  } catch { throw new UpstreamError('This browser sent keys that don\'t work. Try again.', 400); }
  const id = idOf(s.endpoint);
  const old = devicesOf(u).find((d) => d.id === id);
  // One device, one person: whoever turned it on last
  for (const x of store.get().users) if (x.id !== u.id) drop(x, (d) => d.id === id);
  const name = String(body.name || '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 60) || 'A browser';
  const device = { id, name, endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, base, at: old ? old.at : Date.now(), session: actor.sessionHash };
  u.push = { ...(u.push || {}), devices: [device, ...devicesOf(u).filter((d) => d.id !== id)].slice(0, MAX_DEVICES) };
  store.saveNow();
  return { ...status(actor), id };
}

function drop(u, which) {
  const list = devicesOf(u);
  const keep = list.filter((d) => !which(d));
  if (keep.length === list.length) return false;
  u.push.devices = keep;
  store.save();
  return true;
}

export function turnOff(actor, id) {
  drop(me(actor), (d) => d.id === String(id));
  return status(actor);
}

export function setPrefs(actor, body) {
  const u = me(actor);
  const off = new Set((u.push && u.push.off) || []);
  for (const k of KINDS) {
    if (body[k.id] === undefined || !forRole(k, u.role)) continue;
    if (body[k.id]) off.delete(k.id); else off.add(k.id);
  }
  u.push = { ...(u.push || {}), off: [...off] };
  store.save();
  return status(actor);
}

/** Does this person have a device that wants this kind? */
export function wants(u, kind) {
  const k = KINDS.find((x) => x.id === kind);
  return !!(u && k && forRole(k, u.role) && devicesOf(u).length && !isLocked(u) && prefsOf(u)[kind]);
}
export const adminsWant = (kind) => store.get().users.some((u) => u.role === 'admin' && wants(u, kind));

/* ---------- Sending ---------- */

const cut = (s, n) => { const c = [...String(s || '').replace(/\s+/g, ' ').trim()]; return c.length > n ? `${c.slice(0, n - 1).join('')}…` : c.join(''); };
const wait = { ms: 30000 }; // before the one retry
export const _setRetryWait = (ms) => { wait.ms = ms; };

async function post(u, d, m, again = true) {
  // Safari shows this by itself (Declarative Web Push); every other browser hands it to sw.js, which reads the same fields
  const text = JSON.stringify({ web_push: 8030, notification: { title: cut(m.title, 120), body: cut(m.body, 300), navigate: `${d.base}/${m.page || '#/'}`, tag: m.tag || '', icon: `${d.base}/icon-192.png` } });
  let status = 0;
  let why = '';
  try {
    const res = await fetch(d.endpoint, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), body: encrypt(text, d.p256dh, d.auth),
      headers: {
        Authorization: authorization(d.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(m.ttl || DAY), Urgency: 'high',
        // A phone that was off gets the newest one of each, not a pile
        ...(m.tag ? { Topic: createHash('sha256').update(m.tag).digest('base64url').slice(0, 32) } : {}),
      },
    });
    status = res.status;
    why = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
  } catch (err) { why = err.name === 'TimeoutError' ? 'timed out' : (err.cause && err.cause.code) || err.message; }
  if (status >= 200 && status < 300) return { ok: true };
  // The person took the permission away, deleted the app or cleared the browser: that address is gone for good
  if (status === 404 || status === 410) { drop(u, (x) => x.id === d.id && x.endpoint === d.endpoint); return { ok: false, gone: true }; }
  if (again && !m.test && (!status || status === 429 || status >= 500)) {
    await new Promise((r) => { setTimeout(r, wait.ms).unref(); });
    if (!devicesOf(u).some((x) => x.id === d.id)) return { ok: false, gone: true };
    return post(u, d, m, false);
  }
  console.error(`[signalbox] notification not sent to ${new URL(d.endpoint).host}: ${status || ''} ${why}`.trim());
  return { ok: false, status };
}

/** m: { title, body, page: '#/movie/5', tag }. A newer one with the same tag takes the older one's place.
 *  only: one device's id, when the others have nothing to do with it. Gives back how many devices got it. */
export async function notify(userId, kind, m, only = null) {
  const u = userById(userId);
  if (!wants(u, kind)) return 0;
  const done = await Promise.all(devicesOf(u).filter((d) => !only || d.id === only).map((d) => post(u, d, m)));
  return done.filter((r) => r.ok).length;
}

export async function notifyAdmins(kind, m, except = null) {
  const done = await Promise.all(store.get().users.filter((u) => u.role === 'admin' && u.id !== except).map((u) => notify(u.id, kind, m)));
  return done.reduce((a, b) => a + b, 0);
}

export async function test(actor, id) {
  const u = me(actor);
  const d = devicesOf(u).find((x) => x.id === String(id));
  if (!d) throw new UpstreamError('Notifications aren\'t on for this device anymore. Turn them on again.', 404);
  const r = await post(u, d, { title: 'Notifications are working', body: 'This is what they look like.', page: '#/account', tag: 'test', ttl: 300, test: true });
  if (r.gone) throw new UpstreamError('This device stopped accepting notifications. Turn them on again.', 410);
  if (!r.ok) throw new UpstreamError(r.status ? `The phone's notification service said no (${r.status}). The container log has the reason.` : 'SignalBox couldn\'t reach the phone\'s notification service. Check that the server can get to the internet.', 502);
  return { ok: true };
}
