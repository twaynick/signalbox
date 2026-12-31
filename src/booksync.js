// Keeps someone's place in their audiobooks and podcasts the same in SignalBox and Audiobookshelf, both ways.
//
// SignalBox knows one Audiobookshelf account: the one its API key belongs to. That account's progress goes to one
// person only: the first admin, unless Settings → People says somebody else or nobody. Everyone else's place stays
// in SignalBox. For each book the newest one wins. `refs.audiobookshelf` is the id of the progress over there, to
// notice when it's reset; `from` says the last word on it came from there. A podcast episode is
// 'book:<podcast>.<episode>' here (src/books.js).

import * as store from './store.js';
import { need, svc } from './services/catalog.js';
import { num, request, UpstreamError } from './util.js';

const S = 'audiobookshelf';
const EVERY = 2 * 60000;
const SEND_AFTER = Number(process.env.SB_BOOK_SEND_MS) || 15000; // while a book plays, at most this often

const call = (path, opts = {}) => {
  const s = need(S);
  return request(`${s.url}${path}`, { ...opts, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key}` } });
};
const { progressFor } = store;
const person = (id) => store.get().users.find((u) => u.id === id);
const linkOf = (u) => (u.links && u.links.books) || 'auto';
const sends = (u) => !(u.links && u.links.watchSend === false);
function stateOf(uid) {
  const all = (store.get().watch = store.get().watch || {});
  if (!all[uid] && !person(uid)) return { hidden: {} }; // removed in the middle of a sync: not kept
  return (all[uid] = all[uid] || { hidden: {} });
}

/** Whose account the saved key is, in SignalBox. */
export function owner() {
  if (!svc(S)) return null;
  const { users } = store.get();
  const picked = users.find((u) => linkOf(u) === 'owner');
  if (picked) return picked;
  const first = users.filter((u) => u.role === 'admin').sort((a, b) => a.id - b.id)[0];
  return first && linkOf(first) === 'auto' ? first : null;
}
const isOwner = (uid) => (owner() || {}).id === uid;

export function cleanLinks(body) {
  if (body.books === undefined) return {};
  if (!['auto', 'off', 'owner'].includes(body.books)) throw new UpstreamError('Pick an Audiobookshelf account', 400);
  return { books: body.books };
}

/** For Settings → People. */
export const options = () => ({ on: !!svc(S), links: Object.fromEntries(store.get().users.map((u) => [u.id, linkOf(u)])) });
export function status(uid) {
  if (!isOwner(uid)) return [];
  const x = stateOf(uid)[S] || {};
  return [{ server: S, name: x.name || 'account of the saved key', at: x.at || 0, count: x.count || 0, episodes: x.episodes || 0, error: x.error || '', sendError: x.sendError || '' }];
}

/** What came from an Audiobookshelf account that isn't theirs (any more) goes away again. */
function unlink(uid) {
  const st = stateOf(uid);
  const mine = progressFor(uid);
  for (const [k, p] of Object.entries(mine)) {
    if (!k.startsWith('book:')) continue;
    if (p.from === S) delete mine[k];
    else if (p.refs) delete p.refs;
  }
  delete st[S];
}

/** After an admin changed who has the account. Only one person can. */
export async function relinked(uid) {
  const u = person(uid);
  if (u && linkOf(u) === 'owner') for (const x of store.get().users) if (x !== u && linkOf(x) === 'owner') x.links = { ...x.links, books: 'auto' };
  for (const x of store.get().users) if (!isOwner(x.id) && stateOf(x.id)[S]) unlink(x.id);
  store.save();
  await sync();
}

/* ---------- In: Audiobookshelf → SignalBox ---------- */

const alike = (a, b) => !!a.done === !!b.done && (a.done || Math.abs(a.pos - b.pos) < 2);
const ID = /^[a-zA-Z0-9_-]{1,64}$/;
const missing = new Set(); // books Audiobookshelf said it doesn't have, so they aren't sent again and again

/** Audiobookshelf's own list, one entry per audiobook or podcast episode. Ebooks that were only read are left out. */
function read(list) {
  const out = new Map();
  for (const x of list) {
    if (!x || !ID.test(x.libraryItemId || '') || (x.episodeId && !ID.test(x.episodeId))) continue;
    const it = { ref: String(x.id), pos: Math.max(0, num(x.currentTime)), dur: num(x.duration), done: !!x.isFinished, at: num(x.lastUpdate), hide: !!x.hideFromContinueListening };
    if (it.done || it.pos > 0) out.set(`book:${x.libraryItemId}${x.episodeId ? `.${x.episodeId}` : ''}`, it);
  }
  return out;
}

async function pull(u) {
  const { url } = svc(S);
  const started = Date.now();
  let me;
  try {
    me = await call('/api/me', { timeout: 8000 });
    if (!me || !Array.isArray(me.mediaProgress)) throw new UpstreamError('Audiobookshelf didn\'t say where you are in your books', 502);
  } catch (err) {
    const st = stateOf(u.id);
    if ((st[S] || {}).error !== err.message) console.error(`[signalbox] book progress from Audiobookshelf: ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
    st[S] = { ...(st[S] || {}), error: err.message };
    return false;
  }
  if (!person(u.id) || !isOwner(u.id)) return true; // changed while Audiobookshelf was answering
  const who = String(me.id || me.username || '');
  const was = stateOf(u.id)[S];
  if (was && was.who && (was.who !== who || was.url !== url)) { unlink(u.id); missing.clear(); }
  const st = stateOf(u.id);
  const mine = progressFor(u.id);
  const there = read(me.mediaProgress);
  const episodes = [...there.keys()].filter((k) => k.includes('.')).length;
  let news = false;
  for (const [key, it] of there) {
    const cur = mine[key];
    if (it.at <= (st.hidden[key] || 0)) continue; // taken off here since
    if (cur && alike(cur, it)) {
      if (cur.refs?.[S] !== it.ref || !!cur.hide !== it.hide) { cur.refs = { [S]: it.ref }; if (it.hide) cur.hide = true; else delete cur.hide; news = true; }
    } else if (cur && cur.at >= it.at) push(u.id, key, 0); // SignalBox is ahead
    else {
      mine[key] = { pos: it.done ? 0 : Math.round(it.pos * 10) / 10, dur: Math.round(it.dur || (cur && cur.dur) || 0), at: it.at, done: it.done, from: S, refs: { [S]: it.ref }, ...(it.hide ? { hide: true } : {}) };
      news = true;
    }
  }
  for (const [key, p] of Object.entries(mine)) {
    if (!key.startsWith('book:') || there.has(key) || p.at > started) continue;
    if (p.refs?.[S] && !queue.has(`${u.id}|${key}`)) { delete mine[key]; news = true; } // reset over there
    else push(u.id, key, 0); // started in SignalBox, and Audiobookshelf hasn't heard
  }
  st[S] = { ...(was && was.who === who && was.url === url ? was : {}), who, url, name: String(me.username || ''), at: started, count: there.size - episodes, episodes, error: '' };
  if (news || !was || was.error) store.save();
  return true;
}

let running = null;
let last = { at: 0, ok: true };
/** Brings the owner's books up to date. Never fails; problems show in Settings → People. */
export function sync() {
  if (running) return running;
  const u = owner();
  if (!u) return Promise.resolve();
  running = pull(u).then((ok) => { last = { at: Date.now(), ok }; }, (err) => { last = { at: Date.now(), ok: false }; console.error(`[signalbox] book progress: ${err.message}`); })
    .finally(() => { running = null; });
  return running;
}

/** Before showing where they are in a book: check for news, but don't keep anyone waiting long for it. */
export async function fresh(u, { wait = 1200, within = 15000 } = {}) {
  if (!isOwner(u.id)) return;
  if (Date.now() - last.at < (last.ok ? within : EVERY)) return;
  let t;
  await Promise.race([sync(), new Promise((r) => { t = setTimeout(r, wait); })]);
  clearTimeout(t);
}

export async function syncNow() { last.at = 0; missing.clear(); if (running) await running; await sync(); }

export function start() {
  setTimeout(() => sync(), 15000).unref();
  setInterval(() => sync(), EVERY).unref();
}

/* ---------- Bookmarks ---------- */
// The owner's are kept in Audiobookshelf itself, so its apps have them too. Everyone else's stay in SignalBox,
// in their own entry, and go when they do. So do the owner's in podcasts: Audiobookshelf only has them for books.

const MAX_MARKS = 200;
const keptThere = (u, id) => isOwner(u.id) && !String(id).includes('.');
const cleanTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
const inOrder = (list) => list.map((b) => ({ time: num(b.time), title: String(b.title || '') })).sort((a, b) => a.time - b.time);

export async function bookmarks(u, id) {
  if (!keptThere(u, id)) return { items: inOrder((person(u.id)?.bookMarks || {})[id] || []) };
  const me = await call('/api/me', { timeout: 8000 });
  return { items: inOrder(((me && me.bookmarks) || []).filter((b) => b.libraryItemId === id)) };
}
/** Adds one, or renames the one that's already at that second. */
export async function addBookmark(u, id, body) {
  const time = Math.floor(num(body.time, -1));
  const title = cleanTitle(body.title);
  if (time < 0 || time > 400 * 3600) throw new UpstreamError('Bad position', 400);
  if (!title) throw new UpstreamError('Give the bookmark a name', 400);
  if (keptThere(u, id)) {
    const there = (await bookmarks(u, id)).items.some((b) => b.time === time);
    await call(`/api/me/item/${encodeURIComponent(id)}/bookmark`, { method: there ? 'PATCH' : 'POST', body: { time, title }, text: true });
  } else {
    const me = person(u.id);
    if (!me) throw new UpstreamError('Sign in again', 401);
    const list = ((me.bookMarks ||= {})[id] ||= []);
    const hit = list.find((b) => b.time === time);
    if (hit) hit.title = title;
    else if (list.length >= MAX_MARKS) throw new UpstreamError(`That's ${MAX_MARKS} bookmarks in this book already. Delete one first.`, 400);
    else list.push({ time, title });
    store.save();
  }
  return bookmarks(u, id);
}
export async function removeBookmark(u, id, time) {
  if (keptThere(u, id)) await call(`/api/me/item/${encodeURIComponent(id)}/bookmark/${Number(time)}`, { method: 'DELETE', text: true }).catch((err) => { if (err.status !== 404) throw err; });
  else {
    const all = person(u.id)?.bookMarks;
    if (all && all[id]) {
      all[id] = all[id].filter((b) => b.time !== Number(time));
      if (!all[id].length) delete all[id];
      store.save();
    }
  }
  return bookmarks(u, id);
}

/* ---------- Out: SignalBox → Audiobookshelf ---------- */

const queue = new Map(); // 'uid|key' → { uid, key, due, tries, ref }
let timer = null;
let sending = false;

function push(uid, key, wait, more = {}) {
  const u = person(uid);
  if (!u || !sends(u) || !isOwner(uid) || missing.has(key)) return;
  const id = `${uid}|${key}`;
  const due = Date.now() + wait;
  const q = queue.get(id);
  if (!q || q.due > due || more.ref) queue.set(id, { uid, key, due, tries: 0, ...more });
  plan();
}

/** Someone listened to a book in SignalBox, finished it, or took it off Continue listening. */
export function changed(who, key, { now = false, gone = false, ref = '' } = {}) {
  if (!isOwner(who.id)) return;
  const st = stateOf(who.id);
  if (gone) st.hidden[key] = Date.now(); else delete st.hidden[key];
  push(who.id, key, now ? 200 : SEND_AFTER, gone && ref ? { ref } : {});
}

export function forget(uid) { for (const k of queue.keys()) if (k.startsWith(`${uid}|`)) queue.delete(k); }

function plan() {
  if (sending || !queue.size) return;
  clearTimeout(timer);
  timer = setTimeout(drain, Math.max(0, Math.min(...[...queue.values()].map((q) => q.due)) - Date.now()));
  timer.unref();
}

async function drain() {
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      const hit = [...queue].find(([, q]) => q.due <= Date.now());
      if (!hit) break;
      const [id, q] = hit;
      queue.delete(id);
      try {
        await send(q);
        const st = stateOf(q.uid)[S];
        if (st) st.sendError = '';
      } catch (err) {
        if (err.status === 404) { missing.add(q.key); continue; }
        const st = stateOf(q.uid)[S];
        if (!st || st.sendError !== err.message) console.error(`[signalbox] book progress to Audiobookshelf: ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
        if (st) st.sendError = err.message;
        if (q.tries < 3 && !queue.has(id)) queue.set(id, { ...q, tries: q.tries + 1, due: Date.now() + 30000 * (q.tries + 1) });
      }
    }
  } finally { sending = false; plan(); }
}

async function send({ uid, key, ref }) {
  const u = person(uid);
  if (!u || !sends(u) || !isOwner(uid) || !svc(S)) return;
  const id = key.slice(5).split('.').map(encodeURIComponent).join('/');
  const p = progressFor(uid)[key];
  if (!p) {
    if (ref) await call(`/api/me/progress/${encodeURIComponent(ref)}`, { method: 'DELETE', text: true }).catch((err) => { if (err.status !== 404) throw err; });
    return;
  }
  if (p.from || (!p.done && p.pos < 1)) return; // it came from there, or there's nothing to say yet
  // Not finished is left unsaid on purpose: told so outright, Audiobookshelf starts a finished book over from 0
  const body = p.done ? { isFinished: true } : { currentTime: p.pos, progress: p.dur ? Math.min(1, p.pos / p.dur) : 0 };
  await call(`/api/me/progress/${id}`, { method: 'PATCH', body: { ...body, ...(p.dur ? { duration: p.dur } : {}), lastUpdate: p.at }, text: true });
}
