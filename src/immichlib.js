// The Immich library inside SignalBox: browse it, and look after it (favorites, albums, archive,
// trash, upload, download, details). The dashboard card is in services/immich.js.
//
// Whose photos: Immich's API key belongs to one Immich account, so everything here is that person's
// private library. Only the SignalBox admin who typed the key in can open it. Other people, other
// admins included, get nothing. The key never reaches the browser.
//
// Works with Immich 2, 3 and 4. What differs: changes are PUT in 2 and PATCH from 3 on, videos'
// lengths went from "0:00:12.3" to milliseconds, and albums say who owns them in another place.

import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as store from './store.js';
import { need, svc } from './services/catalog.js';
import { ASSET_ID } from './services/immich.js';
import { cached, num, pump, request, UpstreamError } from './util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const MAX_IDS = 400; // in one request; the page sends bigger selections in parts
const bad = (text, status = 400) => new UpstreamError(text, status);
const check = (id) => { if (!ASSET_ID.test(String(id || ''))) throw bad('Unknown item', 404); return String(id); };
const checkAll = (ids) => {
  if (!Array.isArray(ids) || !ids.length) throw bad('Pick at least one photo');
  if (ids.length > MAX_IDS) throw bad(`That's more than ${MAX_IDS} at once`);
  return [...new Set(ids.map(check))];
};

/* ---------- Who may open it ---------- */

/** The SignalBox account the library belongs to: whoever typed the API key in. Connections saved
 *  before SignalBox kept track belong to the first admin, who set SignalBox up. */
export function ownerId(s = svc('immich')) {
  if (!s) return null;
  if (s.ownerId != null) return s.ownerId;
  const admins = store.get().users.filter((u) => u.role === 'admin').map((u) => u.id);
  return admins.length ? Math.min(...admins) : null;
}
const owns = (user) => !!svc('immich') && !!user && user.role === 'admin' && user.id === ownerId();
export const enabled = (user) => owns(user) && (user.via !== 'tv' || onTv(user) === 'on');
export function guard(user) {
  need('immich');
  if (owns(user) && !enabled(user)) throw bad(NOT_ON_TV[onTv(user)], 403);
  if (!enabled(user)) throw bad('This Immich library belongs to the person who connected it, so only they can open it', 403);
}

/* ---------- On a TV ---------- */
// A TV stands where other people can use it, so being linked to the right account isn't enough: the
// library's owner turns it on for each TV (tv.immichFor). On a Shared TV anyone in the room can pick a
// profile that has no PIN, so there the owner's profile needs one, now and not just when it was turned on.

const NOT_ON_TV = {
  off: 'Immich is off on this TV. Turn it on under Settings > TVs on the web.',
  pin: 'On a Shared TV, Immich needs a PIN on your profile. Set one under Account > Profile PIN on the web.',
};
const tvById = (id) => (store.get().tvs || []).find((t) => t.id === Number(id));

/** For the person a TV acts as: 'on', 'off' or 'pin' (why not), or null when the library isn't theirs. */
export function onTv(user) {
  if (!owns(user)) return null;
  const t = tvById(user.tvId);
  if (!t || t.immichFor !== user.id) return 'off';
  return t.shared && !user.hasPin ? 'pin' : 'on';
}
/** The owner's TVs that could show it, for Settings → TVs. Null for everyone else. */
export function tvChoices(user) {
  if (!owns(user)) return null;
  return { hasPin: !!user.hasPin, tvs: (store.get().tvs || []).filter((t) => t.shared || t.userId === user.id).map((t) => ({ id: t.id, name: t.name, shared: !!t.shared, on: t.immichFor === user.id })) };
}
export function setTv(user, id, b) {
  guard(user);
  const t = tvById(id);
  if (!t || (!t.shared && t.userId !== user.id)) throw bad('No TV of yours with that id', 404);
  if (b.on === true) {
    if (t.shared && !user.hasPin) throw bad('Set a PIN on your profile first, under Account. Without one, anyone could pick your profile on this TV and see your photos.', 409);
    t.immichFor = user.id;
  } else delete t.immichFor;
  store.saveNow();
  return tvChoices(user);
}

/* ---------- Talking to Immich ---------- */

const root = (s = need('immich')) => `${String(s.url).replace(/\/api\/?$/, '')}/api`;
const NEEDS = 'Immich refused that. Its API key may be missing a permission; a key with "All" permissions can do everything here.';

async function call(path, { method = 'GET', body, timeout = 20000 } = {}) {
  const s = need('immich');
  try {
    return await request(`${root(s)}${path}`, { method, body, timeout, service: 'Immich', headers: { 'x-api-key': s.key || '' } });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError(NEEDS, 502, err.detail);
    // Immich answers 400 when something is gone, or belongs to someone else
    if (/answered 40[04]/.test(err.message)) throw new UpstreamError('Immich couldn\'t do that. It may be gone already, or belong to someone else.', err.status, err.detail);
    throw err;
  }
}
const major = remember(10 * 60000, async () => num((await call('/server/version')).major));
/** Changes are PATCH from Immich 3 on (PUT goes away in 5), and only PUT before that */
const change = async (path, body) => call(path, { method: (await major()) >= 3 ? 'PATCH' : 'PUT', body });
/** Clearing a text: null from Immich 4 on, an empty string before */
const text = async (v, max) => { const t = String(v ?? '').trim().slice(0, max); return t || ((await major()) >= 4 ? null : ''); };
const account = remember(10 * 60000, async () => { const u = await call('/users/me'); return { id: String(u.id), name: u.name || '' }; });

/* ---------- Reading ---------- */

const time = (v) => {
  let s = String(v || '').replace(' ', 'T');
  if (s && !/(Z|[+-]\d\d(:?\d\d)?)$/.test(s)) s += 'Z';
  if (/[+-]\d\d$/.test(s)) s += ':00';
  return Date.parse(s) || 0;
};
/** Seconds, from milliseconds (Immich 3+) or "0:01:02.345" (before) */
export function seconds(d) {
  if (typeof d === 'number') return Math.round(d / 1000);
  const m = /^(\d+):(\d\d):(\d\d(?:\.\d+)?)$/.exec(String(d || ''));
  return m ? Math.round(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) : 0;
}
// `t` is the clock where the photo was taken, written as if it were UTC, the way Immich shows it
const fromAsset = (a, me) => ({
  id: String(a.id), v: a.type === 'VIDEO', t: time(a.localDateTime || a.fileCreatedAt), dur: a.type === 'VIDEO' ? seconds(a.duration) : 0,
  fav: !!a.isFavorite, arch: a.visibility === 'archive' || !!a.isArchived, mine: a.ownerId === me.id, name: a.originalFileName || '',
});

/** Start of the page: whose library, what the server can do, and how much is in it */
export const home = remember(20000, async () => {
  const [me, v, features, config, stats] = await Promise.all([
    account(), major(), call('/server/features').catch(() => ({})), call('/server/config').catch(() => ({})),
    call('/assets/statistics?visibility=timeline').catch(() => null),
  ]);
  return {
    name: me.name, major: v, smart: features.smartSearch !== false, trash: features.trash !== false, trashDays: num(config.trashDays, 30),
    photos: stats ? num(stats.images) : null, videos: stats ? num(stats.videos) : null,
  };
});

const VIEWS = {
  timeline: { visibility: 'timeline' }, favorites: { isFavorite: 'true' }, archive: { visibility: 'archive' }, trash: { isTrashed: 'true' },
  album: 'albumId', person: 'personId',
};
function viewQuery(q) {
  const view = q.get('view') || 'timeline';
  if (!Object.hasOwn(VIEWS, view)) throw bad('Unknown view', 404);
  const f = typeof VIEWS[view] === 'string' ? { [VIEWS[view]]: check(q.get('id')) } : VIEWS[view];
  // `shown`: without what was archived (albums keep it, like in Immich)
  return new URLSearchParams({ ...f, ...(q.get('shown') === '1' && view !== 'album' ? { visibility: 'timeline' } : {}), order: q.get('order') === 'asc' ? 'asc' : 'desc' });
}
const BUCKET = /^\d{4}-\d\d-\d\d(T[\d:.]+Z?)?$/;

/** The months in a view, with how many are in each */
export async function buckets(q) {
  const list = await call(`/timeline/buckets?${viewQuery(q)}`);
  return { months: (list || []).filter((b) => BUCKET.test(String(b.timeBucket))).map((b) => ({ b: String(b.timeBucket), m: String(b.timeBucket).slice(0, 7), n: num(b.count) })) };
}

/** Everything in one month */
export async function bucket(q) {
  const b = q.get('b') || '';
  if (!BUCKET.test(b)) throw bad('Unknown month', 404);
  const p = viewQuery(q);
  p.set('timeBucket', b);
  const [d, me] = await Promise.all([call(`/timeline/bucket?${p}`), account()]);
  // Immich sends one list per field, all in the same order
  const at = (k, i) => (Array.isArray(d[k]) ? d[k][i] : undefined);
  return {
    items: (d.id || []).map((id, i) => ({
      id: String(id), v: at('isImage', i) === false, t: time(at('fileCreatedAt', i)) + num(at('localOffsetHours', i)) * 3600e3, dur: at('isImage', i) === false ? seconds(at('duration', i)) : 0,
      fav: !!at('isFavorite', i), arch: at('visibility', i) === 'archive', mine: at('ownerId', i) === me.id,
    })).filter((x) => ASSET_ID.test(x.id)),
  };
}

// A TV scrolls through one long list, so months are put end to end and cut into pages. Months already
// fetched are kept a moment, since a big one is several pages.
const monthsOf = new Map(); // address → { at, got }
caches.push(monthsOf);
function keptBucket(q) {
  const key = String(q);
  const now = Date.now();
  for (const [k, x] of monthsOf) if (now - x.at > 60000) monthsOf.delete(k);
  let hit = monthsOf.get(key);
  if (!hit) {
    hit = { at: now, got: bucket(q) };
    monthsOf.set(key, hit);
    hit.got.catch(() => { if (monthsOf.get(key) === hit) monthsOf.delete(key); });
    if (monthsOf.size > 60) monthsOf.delete(monthsOf.keys().next().value);
  }
  return hit.got;
}
const AT_ONCE = 6;
const MAX_MONTHS = 24; // in one page, for libraries with a photo here and there

/** One page of a view. `next` is where the following page starts: offsets count what Immich says each
 *  month holds, which can differ from what it then sends. */
const TV_VIEWS = ['timeline', 'favorites', 'album', 'person'];
export async function page(q) {
  if (!TV_VIEWS.includes(q.get('view') || 'timeline')) throw bad('Unknown view', 404);
  const base = new URLSearchParams({ view: q.get('view') || 'timeline', id: q.get('id') || '', order: q.get('order') || 'desc', shown: '1' });
  const from = Math.max(0, Math.floor(num(q.get('offset'))));
  const limit = Math.min(300, Math.max(1, Math.floor(num(q.get('limit'), 120))));
  const { months } = await buckets(base);
  const total = months.reduce((a, m) => a + m.n, 0);
  const want = [];
  let at = 0;
  for (const m of months) {
    if (at >= from + limit || want.length >= MAX_MONTHS) break;
    if (at + m.n > from) want.push({ b: m.b, skip: Math.max(0, from - at), take: Math.min(m.n, from + limit - at), end: Math.min(at + m.n, from + limit) });
    at += m.n;
  }
  const items = [];
  for (let i = 0; i < want.length; i += AT_ONCE) {
    const part = want.slice(i, i + AT_ONCE);
    const got = await Promise.all(part.map((w) => { const p = new URLSearchParams(base); p.set('b', w.b); return keptBucket(p); }));
    got.forEach((d, j) => items.push(...d.items.slice(part[j].skip, part[j].take)));
  }
  return { offset: from, next: want.length ? want[want.length - 1].end : total, total, items };
}

/** Two lines about a photo for the TV: what it shows or where it was, then the rest */
export async function caption(id) {
  const a = await call(`/assets/${check(id)}`);
  const e = a.exifInfo || {};
  const text1 = String(e.description || '').replace(/\s+/g, ' ').trim();
  const place = [e.city, e.state].filter(Boolean).join(', ') || e.country || '';
  const title = text1.length > 110 ? `${text1.slice(0, 109)}…` : text1 || place || a.originalFileName || '';
  return { title, sub: [text1 ? place : '', [e.make, e.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') };
}

/** Search by what's in the picture (Immich's smart search), or by file name or description */
export async function search(q) {
  const query = String(q.get('q') || '').trim().slice(0, 200);
  const page = Math.max(1, Math.min(1000, Math.floor(num(q.get('page'), 1))));
  if (!query) return { items: [], next: null };
  const base = { page, size: 100, visibility: 'timeline' };
  const by = q.get('by');
  const r = by === 'name' ? await call('/search/metadata', { method: 'POST', body: { ...base, originalFileName: query } })
    : by === 'description' ? await call('/search/metadata', { method: 'POST', body: { ...base, description: query } })
      : await call('/search/smart', { method: 'POST', body: { ...base, query }, timeout: 45000 }); // the first one waits for Immich to load its model
  const me = await account();
  const a = (r && r.assets) || {};
  return { items: (a.items || []).filter((x) => ASSET_ID.test(String(x.id))).map((x) => fromAsset(x, me)), next: a.nextPage ? num(a.nextPage) || null : null };
}

export async function asset(id) {
  const [a, me, albums] = await Promise.all([call(`/assets/${check(id)}`), account(), call(`/albums?assetId=${check(id)}`).catch(() => [])]);
  const e = a.exifInfo || {};
  return {
    ...fromAsset(a, me), trashed: !!a.isTrashed, size: num(e.fileSizeInByte), cam: [e.make, e.model].filter(Boolean).join(' '), lens: e.lensModel || '',
    shot: [e.fNumber ? `f/${num(e.fNumber)}` : '', e.exposureTime ? `${e.exposureTime} s` : '', e.focalLength ? `${Math.round(num(e.focalLength))} mm` : '', e.iso ? `ISO ${num(e.iso)}` : ''].filter(Boolean).join(' · '),
    w: num(e.exifImageWidth), h: num(e.exifImageHeight), place: [e.city, e.state, e.country].filter(Boolean).join(', '), description: e.description || '',
    people: (a.people || []).filter((p) => p.name && !p.isHidden).map((p) => ({ id: String(p.id), name: p.name })),
    albums: (albums || []).map((x) => ({ id: String(x.id), name: x.albumName || 'Untitled' })),
  };
}

/* ---------- Changing ---------- */

export async function saveAsset(id, b) {
  const body = {};
  if (b.description !== undefined) body.description = await text(b.description, 2000);
  if (b.taken !== undefined) {
    // The date and time as typed, kept as the clock time where it was taken
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(String(b.taken)) || Number.isNaN(Date.parse(`${b.taken}Z`))) throw bad('That isn\'t a date and time');
    const old = (await call(`/assets/${check(id)}`)) || {};
    const wall = Date.parse(`${b.taken}Z`);
    const offset = Math.round((time(old.localDateTime) - time(old.fileCreatedAt)) / 60000);
    const mins = Math.abs(offset) <= 14 * 60 ? offset : 0;
    const p2 = (n) => String(Math.floor(n)).padStart(2, '0');
    body.dateTimeOriginal = `${new Date(wall).toISOString().slice(0, 19)}.000${mins < 0 ? '-' : '+'}${p2(Math.abs(mins) / 60)}:${p2(Math.abs(mins) % 60)}`;
  }
  if (!Object.keys(body).length) throw bad('Nothing to change');
  await change(`/assets/${check(id)}`, body);
  return { ok: true };
}

const DO = {
  favorite: (ids) => change('/assets', { ids, isFavorite: true }),
  unfavorite: (ids) => change('/assets', { ids, isFavorite: false }),
  archive: (ids) => change('/assets', { ids, visibility: 'archive' }),
  unarchive: (ids) => change('/assets', { ids, visibility: 'timeline' }),
  trash: (ids) => call('/assets', { method: 'DELETE', body: { ids, force: false } }),
  restore: (ids) => call('/trash/restore/assets', { method: 'POST', body: { ids } }),
  delete: (ids) => call('/assets', { method: 'DELETE', body: { ids, force: true } }),
};
export async function act(b) {
  const what = String(b.do || '');
  if (!Object.hasOwn(DO, what)) throw bad('Unknown action', 404);
  const ids = checkAll(b.ids);
  if (what === 'delete' && b.confirm !== true) throw bad('Deleting for good has to be confirmed');
  await DO[what](ids);
  home.clear();
  return { ok: true, count: ids.length };
}
export async function emptyTrash(b) {
  if (b.confirm !== true) throw bad('Emptying the trash has to be confirmed');
  return { ok: true, count: num(((await call('/trash/empty', { method: 'POST', timeout: 60000 })) || {}).count) };
}
export async function restoreTrash() {
  const r = await call('/trash/restore', { method: 'POST', timeout: 60000 });
  home.clear();
  return { ok: true, count: num((r || {}).count) };
}

/* ---------- Albums ---------- */

function album(a, me) {
  const owner = a.ownerId || ((a.albumUsers || []).find((u) => u.role === 'owner') || {}).user?.id;
  const mine = owner === me.id;
  const role = ((a.albumUsers || []).find((u) => u.user && u.user.id === me.id) || {}).role;
  return {
    id: String(a.id), name: a.albumName || 'Untitled', description: a.description || '', count: num(a.assetCount), cover: ASSET_ID.test(String(a.albumThumbnailAssetId || '')) ? a.albumThumbnailAssetId : null,
    mine, canAdd: mine || role === 'editor', shared: !!a.shared, order: a.order === 'asc' ? 'asc' : 'desc', from: a.startDate || null, to: a.endDate || null, at: time(a.updatedAt),
  };
}
export async function albums() {
  const me = await account();
  // Immich 2 leaves out albums other people shared unless they're asked for
  const lists = (await major()) >= 3 ? [await call('/albums')] : await Promise.all([call('/albums'), call('/albums?shared=true')]);
  const all = new Map();
  for (const a of lists.flat()) if (a && ASSET_ID.test(String(a.id))) all.set(a.id, album(a, me));
  return { albums: [...all.values()].sort((a, b) => time(b.to) - time(a.to) || b.at - a.at) };
}
export async function getAlbum(id) {
  const [a, me] = await Promise.all([call(`/albums/${check(id)}${(await major()) < 3 ? '?withoutAssets=true' : ''}`), account()]);
  return album(a, me);
}
const albumName = (v) => { const n = String(v || '').trim().slice(0, 100); if (!n) throw bad('Give the album a name'); return n; };
export async function newAlbum(b) {
  const a = await call('/albums', { method: 'POST', body: { albumName: albumName(b.name), ...(b.ids && b.ids.length ? { assetIds: checkAll(b.ids) } : {}) } });
  return { ok: true, id: String(a.id), name: a.albumName };
}
export async function saveAlbum(id, b) {
  const body = {};
  if (b.name !== undefined) body.albumName = albumName(b.name);
  if (b.description !== undefined) body.description = await text(b.description, 1000);
  if (b.cover !== undefined) body.albumThumbnailAssetId = check(b.cover);
  if (!Object.keys(body).length) throw bad('Nothing to change');
  await call(`/albums/${check(id)}`, { method: 'PATCH', body });
  return { ok: true };
}
export async function removeAlbum(id, b) {
  if (b.confirm !== true) throw bad('Deleting an album has to be confirmed');
  await call(`/albums/${check(id)}`, { method: 'DELETE' });
  return { ok: true };
}
/** Adds to or takes out of an album. Immich answers for each one; already being there is fine. */
export async function albumAssets(id, b, add) {
  const r = await call(`/albums/${check(id)}/assets`, { method: add ? 'PUT' : 'DELETE', body: { ids: checkAll(b.ids) } });
  const list = Array.isArray(r) ? r : [];
  const failed = list.filter((x) => !x.success && x.error !== 'duplicate');
  if (failed.length && failed.length === list.length) throw bad('Immich couldn\'t do that. It may be gone already, or belong to someone else.');
  return { ok: true, count: list.filter((x) => x.success).length, already: list.filter((x) => x.error === 'duplicate').length, failed: failed.length };
}

/* ---------- People ---------- */

export async function people() {
  const d = await call('/people?size=500&withHidden=false');
  const list = ((d && d.people) || []).filter((p) => !p.isHidden && ASSET_ID.test(String(p.id))).map((p) => ({ id: String(p.id), name: p.name || '', fav: !!p.isFavorite }));
  return { people: [...list.filter((p) => p.name), ...list.filter((p) => !p.name)], total: num(d && d.total) };
}
export async function person(id) {
  const p = await call(`/people/${check(id)}`);
  return { id: String(p.id), name: p.name || '' };
}
export async function savePerson(id, b) {
  await change(`/people/${check(id)}`, { name: await text(b.name, 100) });
  return { ok: true };
}

/* ---------- Pictures, videos and downloads ---------- */

/** A stream from Immich. The time limit is only for its first answer, so a long video isn't cut off. */
async function open(path, { method = 'GET', headers = {}, body, res, wait = 30000 } = {}) {
  const s = need('immich');
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  res?.once('close', () => stop.abort());
  try {
    return await fetch(`${root(s)}${path}`, { method, redirect: 'manual', signal: stop.signal, headers: { 'x-api-key': s.key || '', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new UpstreamError('Immich is unreachable', 504);
  } finally { clearTimeout(timer); }
}
const edited = async (sep) => ((await major()) >= 3 ? `${sep}edited=true` : ''); // photos cropped in Immich look cropped here

export const thumb = async (id, large, res) => open(`/assets/${check(id)}/thumbnail?size=${large ? 'preview' : 'thumbnail'}${await edited('&')}`, { res, headers: { Accept: 'image/*' } });

// The small copies, kept in memory for a moment (never on disk: this is one person's library). A Roku asks for
// pictures nearly one at a time, so every trip to Immich it doesn't have to wait for counts. When a TV gets a page
// of a list, its pictures are fetched here at once, and most are waiting when the TV asks.
const SMALL_MAX = 32 * 1024 * 1024;
const SMALL_MS = 10 * 60000;
const smalls = new Map(); // id → { at, got, size }, the one used longest ago first
caches.push(smalls);
async function fetchSmall(id) {
  const up = await thumb(id, false);
  const type = up.headers.get('content-type') || '';
  if (!up.ok || !type.startsWith('image/') || type.includes('svg')) { up.body?.cancel().catch(() => {}); return null; }
  return { type, body: Buffer.from(await up.arrayBuffer()) };
}
/** { type, body }, or null when Immich has no picture for it */
export function smallThumb(id) {
  check(id);
  let hit = smalls.get(id);
  if (hit && Date.now() - hit.at > SMALL_MS) hit = null;
  if (!hit) {
    hit = { at: Date.now(), size: 0, got: fetchSmall(id) };
    const mine = hit;
    const drop = () => { if (smalls.get(id) === mine) smalls.delete(id); };
    // Not made yet, or Immich didn't answer: ask again next time
    hit.got.then((im) => { if (im) { mine.size = im.body.length; trimSmalls(); } else drop(); }, drop);
  }
  smalls.delete(id);
  smalls.set(id, hit);
  return hit.got;
}
function trimSmalls() {
  let total = 0;
  for (const x of smalls.values()) total += x.size;
  for (const [k, x] of smalls) {
    if (total <= SMALL_MAX) break;
    if (!x.size) continue;
    total -= x.size;
    smalls.delete(k);
  }
}
/** Gets them ready in the background, a few at a time, in order */
export function warm(ids) {
  const list = ids.filter((id) => !smalls.has(id) || Date.now() - smalls.get(id).at > SMALL_MS);
  const next = async () => { while (list.length) await smallThumb(list.shift()).catch(() => { list.length = 0; }); };
  for (let i = 0; i < AT_ONCE; i++) next();
}

export const face = (id, res) => open(`/people/${check(id)}/thumbnail`, { res, headers: { Accept: 'image/*' } });

const attach = (name) => `attachment; filename="${String(name).replace(/[^\w .()-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
function relay(req, res, up, extra, what) {
  if (up.status === 416) { up.body?.cancel().catch(() => {}); res.writeHead(416, { 'Content-Range': up.headers.get('content-range') || 'bytes */*' }); return res.end(); }
  if (up.status !== 200 && up.status !== 206) { up.body?.cancel().catch(() => {}); throw new UpstreamError(up.status === 401 || up.status === 403 ? NEEDS : `Immich didn't send that ${what} (${up.status})`, up.status === 404 ? 404 : 502); }
  const out = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...extra };
  for (const h of ['content-length', 'content-range', 'accept-ranges']) if (up.headers.get(h)) out[h] = up.headers.get(h);
  res.writeHead(up.status, out);
  if (req.method === 'HEAD' || !up.body) { up.body?.cancel().catch(() => {}); return res.end(); }
  pump(Readable.fromWeb(up.body), res);
}
export async function video(req, res, id) {
  const range = String(req.headers.range || '');
  const up = await open(`/assets/${check(id)}/video/playback`, { res, headers: /^bytes=\d*-\d*$/.test(range) ? { Range: range } : {} });
  const type = up.headers.get('content-type') || '';
  relay(req, res, up, { 'Content-Type': type.startsWith('video/') ? type : 'video/mp4' }, 'video');
}
export async function original(req, res, id) {
  const a = await call(`/assets/${check(id)}`);
  const up = await open(`/assets/${check(id)}/original${await edited('?')}`, { res });
  relay(req, res, up, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': attach(a.originalFileName || 'photo') }, 'file');
}

// A zip of a selection: the page sends the ids first (in parts when there are many), then opens the link
const zips = new Map(); // token → { user, ids, at }
export function zipTicket(user, b) {
  const now = Date.now();
  for (const [k, z] of zips) if (now - z.at > 10 * 60000) zips.delete(k);
  const ids = checkAll(b.ids);
  let token = String(b.token || '');
  const had = zips.get(token);
  if (token && (!had || had.user !== user.id)) throw bad('That download has expired. Start it again.', 404);
  if (!had) { token = randomBytes(16).toString('hex'); zips.set(token, { user: user.id, ids: new Set(), at: now }); }
  const z = zips.get(token);
  for (const i of ids) z.ids.add(i);
  if (z.ids.size > 5000) { zips.delete(token); throw bad('That\'s more than 5,000 photos. Download them in smaller groups.'); }
  return { token, count: z.ids.size, url: `/api/immich/zip/${token}` };
}
export async function zip(req, res, user, token) {
  const z = zips.get(token);
  if (!z || z.user !== user.id || Date.now() - z.at > 10 * 60000) throw bad('That download has expired. Start it again.', 404);
  const up = await open('/download/archive', { method: 'POST', res, wait: 120000, body: { assetIds: [...z.ids], ...((await major()) >= 3 ? { edited: true } : {}) } });
  relay(req, res, up, { 'Content-Type': 'application/zip', 'Content-Disposition': attach(`photos-${new Date().toISOString().slice(0, 10)}.zip`) }, 'download');
}

/* ---------- Upload ---------- */
// A file arrives in 4 MB parts, kept in the config folder until it's whole, and then goes to Immich.
// Small parts get through a tunnel or proxy that limits request sizes (Cloudflare stops at 100 MB),
// and a dropped connection only costs the last part.

const PART = 4 * 1024 * 1024;
const MAX_FILE = 20 * 1024 ** 3;
const uploads = new Map(); // id → { user, name, size, mtime, path, at, busy }
const upDir = () => join(store.configDir, 'cache', 'immich-up');

/** Forgets uploads nobody continued for an hour, and files left by a restart */
export function sweep(now = Date.now()) {
  for (const [k, u] of uploads) if (!u.busy && now - u.at > 3600e3) drop(k);
  let names = [];
  try { names = readdirSync(upDir()); } catch { return; }
  for (const n of names) if (/^[0-9a-f]{32}\.part$/.test(n) && !uploads.has(n.slice(0, 32))) rmSync(join(upDir(), n), { force: true });
}
function drop(id) { const u = uploads.get(id); uploads.delete(id); if (u) rmSync(u.path, { force: true }); }
function mineUp(user, id) {
  const u = uploads.get(id);
  if (!u || u.user !== user.id) throw bad('That upload has expired. Add the file again.', 404);
  if (u.busy) throw bad('Still busy with the last part', 409);
  return u;
}

export async function uploadStart(user, b) {
  sweep();
  // eslint-disable-next-line no-control-regex
  const name = String(b.name || '').replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f"]/g, '_').trim().slice(-200);
  const size = Number(b.size);
  if (!name) throw bad('That file has no name');
  if (!Number.isSafeInteger(size) || size <= 0) throw bad(`${name} is empty`);
  if (size > MAX_FILE) throw bad(`${name} is bigger than 20 GB. Add that one in Immich.`);
  if ([...uploads.values()].filter((u) => u.user === user.id).length >= 6) throw bad('Too many uploads at once. Wait for one to finish.', 429);
  mkdirSync(upDir(), { recursive: true });
  const fs = await statfs(upDir()).catch(() => null);
  if (fs && fs.bavail * fs.bsize < size + 500 * 1024 ** 2) throw bad('SignalBox doesn\'t have enough free disk space to pass that file on', 507);
  const id = randomBytes(16).toString('hex');
  const path = join(upDir(), `${id}.part`);
  writeFileSync(path, '', { mode: 0o600 });
  const mtime = Number(b.mtime);
  uploads.set(id, { user: user.id, name, size, mtime: mtime > 0 && mtime < Date.now() + 864e5 ? mtime : Date.now(), path, at: Date.now(), busy: false });
  return { id, part: PART };
}

/** One part. `at` is where it goes; a part sent again after a dropped connection just replaces itself. */
export async function uploadPart(req, user, id, at) {
  const u = mineUp(user, id);
  const have = statSync(u.path).size;
  if (!Number.isSafeInteger(at) || at < 0 || at > have) throw bad('That part doesn\'t follow the last one', 409);
  // The browser says how long a part is; one that's too long is turned away before it's read
  const len = Number(req.headers['content-length']);
  if (!(len > 0)) throw bad('That part is empty', 411);
  if (len > PART || at + len > u.size) { req.resume(); throw bad('That part is too big', 413); }
  u.busy = true;
  try {
    truncateSync(u.path, at);
    await pipeline(req, createWriteStream(u.path, { flags: 'r+', start: at }));
    return { have: at + len };
  } catch (err) {
    throw new UpstreamError('That part didn\'t arrive in one piece', 400, err.message);
  } finally { u.busy = false; u.at = Date.now(); }
}

export async function uploadFinish(user, id) {
  const u = mineUp(user, id);
  if (statSync(u.path).size !== u.size) throw bad('That upload isn\'t complete yet', 409);
  u.busy = true;
  try {
    const v = await major();
    const when = new Date(u.mtime).toISOString();
    const r = await sendFile(u, {
      ...(v < 3 ? { deviceAssetId: `${u.name}-${u.size}-${Math.floor(u.mtime)}`, deviceId: 'SignalBox' } : {}),
      fileCreatedAt: when, fileModifiedAt: when, filename: u.name,
    });
    home.clear();
    return { ok: true, id: String(r.id || ''), duplicate: r.status === 'duplicate' };
  } finally { u.busy = false; drop(id); }
}
export function uploadCancel(user, id) { const u = uploads.get(id); if (u && u.user === user.id && !u.busy) drop(id); return { ok: true }; }

/** The multipart form Immich expects, read from disk as it's sent, so a big video never sits in memory */
function sendFile(u, fields) {
  const s = need('immich');
  const url = new URL(`${root(s)}/assets`);
  const line = `signalbox-${randomBytes(12).toString('hex')}`;
  const head = Buffer.from(`${Object.entries(fields).map(([k, v]) => `--${line}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('')}--${line}\r\nContent-Disposition: form-data; name="assetData"; filename="${u.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${line}--\r\n`);
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST', headers: { 'x-api-key': s.key || '', Accept: 'application/json', 'Content-Type': `multipart/form-data; boundary=${line}`, 'Content-Length': head.length + u.size + tail.length },
    }, (res) => {
      const parts = [];
      res.on('data', (c) => { if (parts.length < 200) parts.push(c); });
      res.on('error', reject);
      res.on('end', () => {
        const body = Buffer.concat(parts).toString('utf8');
        let d = {};
        try { d = JSON.parse(body); } catch { /* not JSON */ }
        if (res.statusCode === 200 || res.statusCode === 201) return resolve(d);
        if (res.statusCode === 401 || res.statusCode === 403) return reject(new UpstreamError(NEEDS, 502, body.slice(0, 300)));
        const why = [d.message].flat().filter((x) => typeof x === 'string').join(', ').slice(0, 200);
        reject(new UpstreamError(/unsupported file type/i.test(why) ? 'Immich doesn\'t support that kind of file' : `Immich didn't take it${why ? `: ${why}` : ` (${res.statusCode})`}`, res.statusCode < 500 ? 415 : 502, body.slice(0, 300)));
      });
    });
    req.setTimeout(5 * 60000, () => req.destroy(new Error('no answer')));
    req.on('error', (err) => reject(new UpstreamError('Immich is unreachable', 504, err.message)));
    req.write(head);
    const file = createReadStream(u.path, { highWaterMark: 1024 * 1024 });
    file.on('error', (err) => req.destroy(err));
    file.on('end', () => req.end(tail));
    file.pipe(req, { end: false });
  });
}
