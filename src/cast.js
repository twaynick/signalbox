// Keys for casting: a Chromecast or an Apple TV fetches the video itself, without the browser's
// sign-in cookie, so the page asks for a key that goes in the video's address (?k=…).
//
// A cast key opens one movie, episode or extra for one person, and only its media (the file, the
// converted stream, HLS parts, subtitles, pictures). It lasts 12 hours and is forgotten when the
// server restarts (the page asks again). Only a hash is kept.

import { randomBytes, createHash } from 'node:crypto';
import { publicUser, userById } from './auth.js';

const LIFE = 12 * 3600 * 1000;
const MAX = 2000;
const keys = new Map(); // sha256(key) → { userId, item: "movie:12", until }
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');

/** A new key for `kind`/`id`, for the signed-in user. */
export function issue(user, kind, id) {
  const now = Date.now();
  for (const [h, k] of keys) if (k.until < now) keys.delete(h);
  if (keys.size >= MAX) keys.delete(keys.keys().next().value); // oldest first
  const key = `c${randomBytes(24).toString('base64url')}`;
  keys.set(sha(key), { userId: user.id, item: `${kind}:${id}`, until: now + LIFE });
  return { key, until: now + LIFE };
}

/** The user a cast key in this address speaks for, if the key is good and the address is that item's media. */
export function fromKey(url, kind, id) {
  const k = url.searchParams.get('k');
  if (!k || k[0] !== 'c' || k.length > 100) return null;
  const hit = keys.get(sha(k));
  if (!hit || hit.until < Date.now() || hit.item !== `${kind}:${id}`) return null;
  const u = userById(hit.userId);
  return u ? publicUser(u) : null;
}

export const _keys = keys; // tests
