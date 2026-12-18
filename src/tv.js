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
import { publicUser, userById, verify } from './auth.js';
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
const TV_FIELDS = new Map(['deviceName', 'model', 'pairId', 'poll', 'type', 'extId', 'key', 'pos', 'dur', 'mode', 'paused', 'done'].map((f) => [f.toLowerCase(), f]));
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

/** Linking on the TV itself: the person types their username and password with the remote.
 *  Same lockout as the sign-in page; the TV is always a personal one (shared TVs are linked by an admin from a phone). */
export async function linkWithPassword(body, ip) {
  prune();
  const p = pending.get(String(body.pairId || ''));
  if (!p || p.result || !safeEqual(sha(body.poll || ''), p.pollHash)) throw new UpstreamError('This code has expired. Get a new one and try again.', 410);
  const u = await verify({ username: body.username, password: body.password }, ip);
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

/** Forget TVs that belonged to someone who was removed. */
export function forgetUser(userId) {
  store.get().tvs = tvs().filter((t) => t.userId !== userId);
}

/* ---------- Recognizing a TV ---------- */

function touch(tv) {
  if (Date.now() - tv.lastSeen > 5 * 60000) { tv.lastSeen = Date.now(); store.save(); }
}

/** Who a TV is acting as: its owner (personal TV), or the profile it picked (shared TV). */
function asUser(tv, profileId) {
  if (!userById(tv.userId)) return null;
  if (!tv.shared) return userById(tv.userId);
  if (profileId == null || profileId === '') return null;
  return userById(Number(profileId));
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

export function profiles(tv) {
  if (!tv.shared) return [];
  return store.get().users.map((u) => ({ id: u.id, name: u.displayName, color: u.color }));
}

export const _pending = pending; // tests
