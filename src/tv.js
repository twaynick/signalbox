// TVs: linking a TV app to SignalBox with a short code, and recognizing it afterwards.
//
// 1. The TV asks for a code and shows it on screen.
// 2. Someone signed in to SignalBox types the code under Settings → TVs.
//    A personal TV acts as that person. An admin can link a shared TV instead, which shows everyone's profiles.
// 3. The TV collects two secrets: a token for the API (sent as a header), and a media key that only
//    works for pictures and video (TVs can't add headers to every image and video request).
// Only hashes of both are stored, and either stops working the moment the TV is removed.

import { randomBytes, createHash, randomInt } from 'node:crypto';
import * as store from './store.js';
import { publicUser, userById, verify, checkPin, avatarOf, avatarBgOf, addFromTv, addNeedsPin, checkAdminPin } from './auth.js';
import { safeEqual, UpstreamError } from './util.js';

const PAIR_MINUTES = 10;
const MAX_PENDING = 30;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const pending = new Map(); // pairId → { code, pollHash, deviceName, created, result }

function tvs() {
  const db = store.get();
  if (!Array.isArray(db.tvs)) db.tvs = [];
  return db.tvs;
}

function prune() {
  const cutoff = Date.now() - PAIR_MINUTES * 60000;
  for (const [id, p] of pending) if (p.created < cutoff) pending.delete(id);
}

/* ---------- The TV side ---------- */

// A Roku lowercases the keys of the objects the app builds (BrightScript object literals aren't
// case-preserving), so "pairId" arrives as "pairid". TV request bodies are matched to SignalBox's
// field names whatever their case, which keeps already-installed copies of the app working.
const TV_FIELDS = new Map(['ip', 'channel', 'deviceName', 'model', 'pairId', 'poll', 'type', 'extId', 'key', 'pos', 'dur', 'mode', 'paused', 'done', 'skipIntro', 'skipCredits', 'autoplay', 'askAfter', 'pin', 'id', 'indexerId', 'season', 'fresh', 'guid', 'job', 'kind', 'watched', 'avatar', 'bg', 'previews', 'themeMusic', 'nextBook', 'act', 'name', 'limit'].map((f) => [f.toLowerCase(), f]));
export function tvBody(body) {
  const out = {};
  for (const [k, v] of Object.entries(body || {})) out[TV_FIELDS.get(k.toLowerCase()) || k] = v;
  return out;
}

export function startPair(body) {
  prune();
  // A TV asking for a new code gives up its old one, so codes don't pile up
  const old = pending.get(String(body.pairId || ''));
  if (old && !old.result && safeEqual(sha(body.poll || ''), old.pollHash)) pending.delete(String(body.pairId));
  if (pending.size >= MAX_PENDING) throw new UpstreamError('Too many TVs are trying to link right now. Try again in a few minutes.', 429);
  let code;
  do code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  while ([...pending.values()].some((p) => p.code === code));
  const pairId = randomBytes(12).toString('base64url');
  const poll = randomBytes(24).toString('base64url');
  pending.set(pairId, {
    code, pollHash: sha(poll), created: Date.now(), result: null,
    deviceName: String(body.deviceName || 'TV').replace(/[^\p{L}\p{N} '’()._-]/gu, '').trim().slice(0, 40) || 'TV',
    model: String(body.model || '').replace(/[^\w .-]/g, '').slice(0, 40),
  });
  return { pairId, poll, code: `${code.slice(0, 3)}-${code.slice(3)}`, expiresIn: PAIR_MINUTES * 60 };
}

export function pollPair(body) {
  prune();
  const p = pending.get(String(body.pairId || ''));
  if (!p || !safeEqual(sha(body.poll || ''), p.pollHash)) return { status: 'expired' };
  if (!p.result) return { status: 'waiting' };
  pending.delete(String(body.pairId)); // the secrets are handed over exactly once
  return { status: 'linked', ...p.result };
}

/** The code for a TV's own pending link, for its QR picture. Only the TV that asked (pairId + poll secret) gets it. */
export function codeFor(pairId, poll) {
  prune();
  const p = pending.get(String(pairId || ''));
  if (!p || p.result || !safeEqual(sha(poll || ''), p.pollHash)) return null;
  return `${p.code.slice(0, 3)}-${p.code.slice(3)}`;
}

/* ---------- The person linking it ---------- */

const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Which TV is waiting with this code, so the phone can say "Living Room TV (Roku Ultra) wants to link". */
export function waiting(code) {
  prune();
  const want = cleanCode(code);
  const p = want.length === 6 ? [...pending.values()].find((x) => x.code === want && !x.result) : null;
  if (!p) throw new UpstreamError('That code doesn\'t match a TV that\'s waiting. Codes last 10 minutes; get a new one from the TV if needed.', 404);
  return { tv: { name: p.deviceName, model: p.model, code: `${p.code.slice(0, 3)}-${p.code.slice(3)}`, expiresIn: Math.max(0, Math.round((p.created + PAIR_MINUTES * 60000 - Date.now()) / 1000)) } };
}

export function link(user, body) {
  prune();
  const code = cleanCode(body.code);
  const entry = [...pending.entries()].find(([, p]) => p.code === code && !p.result);
  if (!entry) throw new UpstreamError('That code doesn\'t match a TV that\'s waiting. Codes last 10 minutes; get a new one from the TV if needed.', 404);
  const shared = !!body.shared;
  if (shared && user.role !== 'admin') throw new UpstreamError('Only an admin can link a shared TV', 403);
  const [, p] = entry;
  const token = `sbtv_${randomBytes(32).toString('base64url')}`;
  const mediaKey = randomBytes(24).toString('base64url');
  const tv = {
    id: store.nextId(), name: String(body.name || p.deviceName).trim().slice(0, 40) || p.deviceName, model: p.model,
    userId: user.id, shared, tokenHash: sha(token), mediaKeyHash: sha(mediaKey), created: Date.now(), lastSeen: Date.now(),
  };
  tvs().push(tv);
  store.saveNow();
  p.result = { token, mediaKey, shared, name: tv.name };
  return { tv: shape(tv) };
}

/** Linking on the TV itself: the person types their username and password with the remote (and their two-factor code, if they use that).
 *  Same lockout as the sign-in page; the TV is always a personal one (shared TVs are linked by an admin from a phone). */
export async function linkWithPassword(body, ip) {
  prune();
  const p = pending.get(String(body.pairId || ''));
  if (!p || p.result || !safeEqual(sha(body.poll || ''), p.pollHash)) throw new UpstreamError('This code has expired. Get a new one and try again.', 410);
  let u;
  try { u = await verify({ username: body.username, password: body.password, code: body.code }, ip); } catch (err) {
    // The TV apps from 0.88 on ask for the code next. Older ones only show this message.
    if (err.status === 428) err.message = 'This account uses two-factor sign-in. Update this app to type your code here, or link the TV with the code it shows instead.';
    throw err;
  }
  link(u, { code: p.code, shared: false });
  return pollPair(body);
}

/** A public demo server (SB_DEMO_USER=<username>): its TVs can link as that one member account with a
 *  single button, no typing. Meant for a demo whose password is published anyway, like the one Roku's
 *  reviewers use. Never an admin, and nothing happens unless the server's owner sets the variable. */
export function demoUser() {
  const name = String(process.env.SB_DEMO_USER || '').trim().toLowerCase();
  if (!name) return null;
  const u = store.get().users.find((x) => x.username.toLowerCase() === name);
  return u && u.role !== 'admin' ? u : null;
}

export function linkDemo(body) {
  prune();
  const u = demoUser();
  if (!u) throw new UpstreamError('This server has no demo account', 404);
  const p = pending.get(String(body.pairId || ''));
  if (!p || p.result || !safeEqual(sha(body.poll || ''), p.pollHash)) throw new UpstreamError('This code has expired. Get a new one and try again.', 410);
  link(u, { code: p.code, shared: false });
  return pollPair(body);
}

const shape = (tv) => {
  const owner = userById(tv.userId);
  return { id: tv.id, name: tv.name, model: tv.model, shared: tv.shared, owner: owner ? owner.displayName : 'Removed person', ownerId: tv.userId, created: tv.created, lastSeen: tv.lastSeen };
};

export function devices(user) {
  return { tvs: tvs().filter((t) => user.role === 'admin' || t.userId === user.id).map(shape) };
}

export function remove(user, id) {
  const list = tvs();
  const tv = list.find((t) => t.id === Number(id));
  if (!tv || (user.role !== 'admin' && tv.userId !== user.id)) throw new UpstreamError('No TV with that id', 404);
  store.get().tvs = list.filter((t) => t !== tv);
  store.saveNow();
  return { ok: true };
}

/** A new name for a TV. Its owner or an admin can do it; the TV shows it next time it asks who it is. */
export function rename(user, id, body) {
  const tv = tvs().find((t) => t.id === Number(id));
  if (!tv || (user.role !== 'admin' && tv.userId !== user.id)) throw new UpstreamError('No TV with that id', 404);
  const name = String((body && body.name) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) throw new UpstreamError('Give the TV a name', 400);
  tv.name = name;
  store.saveNow();
  return { ok: true, tv: shape(tv) };
}

/* ---------- Recognizing a TV ---------- */

function touch(tv) {
  if (Date.now() - tv.lastSeen > 5 * 60000) { tv.lastSeen = Date.now(); store.save(); }
}

/** Who a TV is acting as: its owner (personal TV), or the profile it picked (shared TV). */
function asUser(tv, profileId) {
  if (!userById(tv.userId)) return null;
  if (!tv.shared) return userById(tv.userId);
  // "12", or "12.<key>" for a profile with a PIN (the key comes from unlocking it on this TV)
  const m = /^(\d{1,10})(?:\.([A-Za-z0-9_-]{20,80}))?$/.exec(String(profileId == null ? '' : profileId));
  if (!m) return null;
  const u = userById(Number(m[1]));
  if (!u) return null;
  if (u.pinHash) {
    const want = tv.profileKeys && tv.profileKeys[u.id];
    if (!m[2] || !want || !safeEqual(sha(m[2]), want)) return null;
  }
  return u;
}

/** Picking a profile with a PIN on a shared TV: the right PIN gives back what to send as the profile from then on. */
export async function unlockProfile(tv, body) {
  if (!tv.shared) throw new UpstreamError('Only shared TVs pick profiles', 400);
  const id = Number(body.id);
  const u = userById(id);
  if (!u) throw new UpstreamError('No one with that id', 404);
  if (!u.pinHash) return { profile: String(id) };
  if (!(await checkPin(id, String(body.pin || ''), `tv:${tv.id}`))) throw new UpstreamError('That PIN isn\'t right', 403);
  const key = randomBytes(24).toString('base64url');
  tv.profileKeys = { ...(tv.profileKeys || {}), [id]: sha(key) };
  store.saveNow();
  return { profile: `${id}.${key}` };
}

const tvUser = (u, tv) => (u ? { ...publicUser(u), via: 'tv', tvId: tv.id, sessionHash: null } : null);

/** From the Authorization header. Returns { tv, user } or null. user is null on a shared TV with no profile picked yet. */
export function fromRequest(req) {
  const m = /^Bearer (sbtv_[A-Za-z0-9_-]{20,100})$/.exec(String(req.headers.authorization || ''));
  if (!m) return null;
  const hash = sha(m[1]);
  const tv = tvs().find((t) => t.tokenHash === hash);
  if (!tv) return null;
  touch(tv);
  return { tv, user: tvUser(asUser(tv, req.headers['x-signalbox-profile']), tv) };
}

/** From ?k= (and ?p= for the profile on a shared TV): only for pictures and video. */
export function fromMediaKey(url) {
  const k = url.searchParams.get('k');
  if (!k || k.length > 100) return null;
  const hash = sha(k);
  const tv = tvs().find((t) => t.mediaKeyHash === hash);
  if (!tv) return null;
  const u = asUser(tv, url.searchParams.get('p'));
  return u ? { tv, user: tvUser(u, tv) } : null;
}

/** Everyone, in the order set under Settings → People (the same on every shared TV). People added since come last. */
const inOrder = () => {
  const at = (u) => (Number.isInteger(u.tvPlace) ? u.tvPlace : Infinity);
  return [...store.get().users].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
};
export const order = () => inOrder().map((u) => u.id);

/** From Settings → People: { order: [ids] }. Ids that are gone are left out, and people it doesn't name keep their order after the rest. */
export function setOrder(body) {
  if (!Array.isArray(body.order) || body.order.length > 1000) throw new UpstreamError('That order doesn\'t look right', 400);
  const was = inOrder();
  const now = [...new Set(body.order.map(Number))].map((id) => was.find((u) => u.id === id)).filter(Boolean);
  [...now, ...was.filter((u) => !now.includes(u))].forEach((u, i) => { u.tvPlace = i; });
  store.saveNow();
  return { order: order() };
}

export function profiles(tv) {
  if (!tv.shared) return [];
  return inOrder().map((u) => ({ id: u.id, name: u.displayName, color: u.color, avatar: avatarOf(u), avatarBg: avatarBgOf(u), pin: !!u.pinHash }));
}

const onShared = (tv) => { if (!tv.shared) throw new UpstreamError('Only shared TVs pick profiles', 400); };

/** "Add profile" on Who's watching: { name, limit, pin }. The PIN is an admin's, when every admin has one (addPin in /api/tv/me). */
export async function addProfile(tv, body) {
  onShared(tv);
  if (addNeedsPin() && !(await checkAdminPin(String(body.pin || ''), `tv:${tv.id}:add`))) throw new UpstreamError('That isn\'t an admin\'s PIN', 403);
  const u = addFromTv({ name: body.name, limit: body.limit });
  return { id: u.id, profiles: profiles(tv) };
}

/* ---------- Play on a Roku from a phone ---------- */

// Only addresses on a home network: SignalBox never sends launch requests anywhere else
const PRIVATE = /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

/** The Roku app saying where it is: its address on the home network and its channel id ("dev" when sideloaded). */
export function hello(tv, body) {
  const b = tvBody(body);
  const ip = String(b.ip || '').trim();
  const channel = String(b.channel || '').trim();
  if (!PRIVATE.test(ip) || !/^(dev|\d{1,10})$/.test(channel)) throw new UpstreamError('Bad address', 400);
  const list = tvs();
  const t = list.find((x) => x.id === tv.id);
  if (t && (!t.lan || t.lan.ip !== ip || t.lan.channel !== channel)) {
    t.lan = { ip, channel };
    store.save();
  }
  return { ok: true };
}

/** TVs this person can send a movie or episode to: their own, and shared ones (admins: all). */
export function castTargets(user) {
  return tvs().filter((t) => t.lan && (t.userId === user.id || t.shared || user.role === 'admin'))
    .map((t) => ({ id: t.id, name: t.name, model: t.model, shared: !!t.shared }));
}

/** Opens the movie or episode on the Roku through its External Control Protocol (port 8060). */
export async function launchOn(user, id, kind, itemId) {
  const t = tvs().find((x) => x.id === Number(id));
  if (!t || !castTargets(user).some((x) => x.id === t.id)) throw new UpstreamError('No TV with that id', 404);
  if (!PRIVATE.test(t.lan.ip)) throw new UpstreamError('Bad address', 400);
  const q = new URLSearchParams({ contentId: itemId, mediaType: kind });
  // SB_ROKU_ECP points every TV at one address, for tests
  const url = `${process.env.SB_ROKU_ECP || `http://${t.lan.ip}:8060`}/launch/${t.lan.channel}?${q}`;
  let res;
  try {
    res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(5000) });
  } catch {
    throw new UpstreamError(`${t.name} didn't answer. Check it's on, and on the same network as SignalBox.`, 502);
  }
  if (res.status === 403) throw new UpstreamError(`${t.name} won't take requests from SignalBox. On the Roku, go to Settings → System → Advanced system settings → Control by mobile apps → Network access, and pick Default.`, 502);
  if (!res.ok) throw new UpstreamError(`${t.name} said no (error ${res.status}). Is the SignalBox app still installed on it?`, 502);
  return { ok: true, name: t.name };
}

export const _pending = pending; // tests
