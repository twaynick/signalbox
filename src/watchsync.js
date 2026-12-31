// Keeps each person's watch progress the same in SignalBox, Plex and Jellyfin.
//  · In: what they watched or started there goes into SignalBox's own progress (src/progress.js), so
//    Continue watching, posters and pages show it. For each title, the newest one wins.
//  · Out: what they watch or mark in SignalBox goes back to both, unless that's turned off for them.
// Progress that came from one server isn't copied to the other. An entry that came from a server has
// `from`; `refs` holds its id there, to notice when it's marked unwatched.

import * as store from './store.js';
import { matchNames } from './auth.js';
import * as library from './library.js';
import * as media from './services/media.js';
import { SERVERS, same, clearCaches as clearWatch } from './services/watch.js';
import { svc } from './services/catalog.js';
import { UpstreamError } from './util.js';

const NAMES = { plex: 'Plex', jellyfin: 'Jellyfin' };
const EVERY = 2 * 60000;
const FULL = 12 * 3600e3; // everything again this often; in between, only what's new
const SEND_AFTER = Number(process.env.SB_WATCH_SEND_MS) || 60000; // while something plays, at most this often
export const MAX_ENTRIES = 10000;

const low = (s) => String(s || '').trim().toLowerCase();
const firstAdmin = () => store.get().users.filter((u) => u.role === 'admin').sort((a, b) => a.id - b.id)[0] || null;
const { progressFor } = store;
function stateOf(uid) {
  const all = (store.get().watch = store.get().watch || {});
  if (!all[uid] && !store.get().users.some((u) => u.id === uid)) return { hidden: {} }; // removed in the middle of a sync: not kept
  return (all[uid] = all[uid] || { hidden: {} });
}

/* ---------- Who is who ---------- */

const linkOf = (u, k) => (u.links && u.links[k]) || 'auto';
const sends = (u) => !(u.links && u.links.watchSend === false);

/** [{ server, who, as, name }]: where this person's progress is kept, besides here. `as` is what the server's
 *  calls need to act as them; it can be a key, so it never leaves the server. */
export async function sources(u) {
  const out = [];
  const p = linkOf(u, 'watchPlex');
  const own = u.plexAuth; // they signed in with Plex themselves
  if (svc('plex') && own && p === 'auto') out.push({ server: 'plex', who: `plex:${own.id}`, as: own.key, name: own.name, own: true });
  else if (svc('plex') && (p === 'owner' || (p === 'auto' && (firstAdmin() || {}).id === u.id))) out.push({ server: 'plex', who: 'owner', as: null, name: 'Plex account of the saved token' });
  const j = linkOf(u, 'watchJellyfin');
  if (svc('jellyfin') && j !== 'off') {
    const names = matchNames(u);
    const hit = (await media.jfUsers()).find((x) => (j === 'auto' ? names.includes(low(x.name)) : x.id === j));
    if (hit) out.push({ server: 'jellyfin', who: hit.id, as: hit.id, name: hit.name });
  }
  return out;
}

export function cleanLinks(body) {
  const out = {};
  if (body.watchPlex !== undefined) {
    if (!['auto', 'off', 'owner'].includes(body.watchPlex)) throw new UpstreamError('Pick a Plex account', 400);
    out.watchPlex = body.watchPlex;
  }
  if (body.watchJellyfin !== undefined) {
    if (!/^(auto|off|[a-f0-9]{32})$/i.test(String(body.watchJellyfin))) throw new UpstreamError('Pick a Jellyfin user', 400);
    out.watchJellyfin = String(body.watchJellyfin);
  }
  if (body.watchSend !== undefined) out.watchSend = body.watchSend === true;
  return out;
}

/** For Settings → People. */
export async function options() {
  const users = svc('jellyfin') ? await media.jfUsers().catch(() => []) : [];
  const people = await Promise.all(store.get().users.map(async (u) => ({
    id: u.id, plex: linkOf(u, 'watchPlex'), jellyfin: linkOf(u, 'watchJellyfin'), send: sends(u), plexName: (u.plexAuth && u.plexAuth.name) || '', now: await status(u),
  })));
  return { plex: !!svc('plex'), jellyfin: !!svc('jellyfin'), users, people };
}

async function status(u) {
  const st = stateOf(u.id);
  const srcs = await sources(u).catch(() => []);
  return srcs.map((s) => { const x = st[s.server] || {}; return { server: s.server, name: s.name, at: x.at || 0, count: x.count || 0, error: x.error || '', sendError: x.sendError || '' }; });
}

/** After an admin changed who's who: what came from an account that's no longer linked goes away again. */
export async function relinked(who) {
  const u = store.get().users.find((x) => x.id === who.id);
  const st = stateOf(u.id);
  const now = await sources(u);
  const mine = progressFor(u.id);
  for (const server of Object.keys(SERVERS)) {
    const s = now.find((x) => x.server === server);
    if (!st[server] || (s && s.who === st[server].who)) continue;
    for (const [k, p] of Object.entries(mine)) {
      if (p.from === server) delete mine[k];
      else if (p.refs) delete p.refs[server];
    }
    delete st[server];
  }
  store.save();
}

/* ---------- Matching to the library ---------- */

/** Finds SignalBox's own item(s) for something in Plex or Jellyfin. */
export async function matcher() {
  const [movies, shows] = await Promise.all([svc('radarr') ? library.allMovies() : [], svc('sonarr') ? library.allShows() : []]);
  const index = (list) => {
    const m = new Map();
    const add = (k, x) => { if (!m.has(k)) m.set(k, x); };
    for (const x of list) {
      const ids = { tmdb: x.tmdbId, tvdb: x.tvdbId, imdb: x.imdbId };
      for (const k of Object.keys(ids)) if (ids[k]) add(`${k}:${ids[k]}`, x);
      add(`t:${low(x.title)}:${x.year}`, x);
    }
    return m;
  };
  const im = index(movies);
  const is = index(shows);
  const lookup = (m, it) => {
    for (const k of ['tvdb', 'tmdb', 'imdb']) { const hit = it.ids[k] && m.get(`${k}:${it.ids[k]}`); if (hit) return hit; }
    const hit = m.get(`t:${low(it.title)}:${it.year}`);
    return hit && same(it, { ids: { tmdb: hit.tmdbId, tvdb: hit.tvdbId, imdb: hit.imdbId }, title: hit.title, year: hit.year }) ? hit : null;
  };
  return async (it) => {
    if (it.type === 'movie') { const m = lookup(im, it); return m ? [{ key: `movie:${m.id}` }] : []; }
    const s = lookup(is, it);
    if (!s) return [];
    const end = it.done ? Math.max(it.number, it.numberEnd || 0) : it.number; // one file with two episodes
    return (await library.episodesOf(s.id)).filter((e) => e.season === it.season && e.number >= it.number && e.number <= end)
      .map((e) => ({ key: `episode:${e.id}`, sid: s.id, number: e.number }));
  };
}

/* ---------- In: Plex and Jellyfin → SignalBox ---------- */

const pushed = new Map(); // 'uid|server|key' → what was last sent, so its echo isn't taken for something new
const playing = new Map(); // 'uid|key' → when SignalBox's own player last saved it
const alike = (a, b) => !!a.done === !!b.done && (a.done || Math.abs(a.pos - b.pos) < 10);

/** Uses what a server says about one title, if it's news. True when something changed. */
function take(u, server, key, it, extra) {
  const mine = progressFor(u.id);
  const cur = mine[key];
  const refs = { ...((cur && cur.refs) || {}), [server]: it.ref };
  if (Date.now() - (playing.get(`${u.id}|${key}`) || 0) < 90000 || queue.has(`${u.id}|${key}`)) return false;
  if (it.at <= (stateOf(u.id).hidden[key] || 0)) return false;
  if (cur && cur.at >= it.at) return false;
  const sent = pushed.get(`${u.id}|${server}|${key}`);
  if (sent && alike(sent, it) && it.at - sent.sentAt < 5 * 60000) return false;
  if (cur && alike(cur, it) && it.at - cur.at < 10 * 60000) return false;
  mine[key] = { pos: it.done ? 0 : Math.round(it.pos * 10) / 10, dur: Math.round(it.dur || (cur && cur.dur) || 0), at: it.at, done: it.done, from: server, refs, ...extra };
  return true;
}

/** A key that Plex stopped taking: say what to do about it. */
const reason = (src, err) => (src.own && /answered 40[13]/.test(err.message) ? 'The Plex sign-in stopped working. Connect Plex again on the Account page.' : err.message);

async function pull(u, src, match, full) {
  const started = Date.now();
  const st = stateOf(u.id);
  const server = SERVERS[src.server];
  const url = svc(src.server).url;
  let was = st[src.server];
  const mine = progressFor(u.id);
  if (was && (was.who !== src.who || was.url !== url)) { // another account or server: its ids mean nothing here
    for (const p of Object.values(mine)) if (p.refs) delete p.refs[src.server];
    was = null;
  }
  let news = false;
  const all = full || !was || !was.full || started - was.full > FULL;
  try {
    const items = await server.read(src.as, all ? 0 : was.at - 3600e3);
    if (all) {
      // Watched or started there before, but not any more: marked unwatched there. Gone from the server isn't the same thing.
      const seen = new Set(items.map((x) => x.ref));
      const gone = Object.entries(mine).filter(([k, p]) => p.refs && p.refs[src.server] && !seen.has(p.refs[src.server])
        && (p.from === src.server || p.done) && p.at < started - 60000 && !queue.has(`${u.id}|${k}`));
      if (gone.length) {
        const now = await server.recheck(src.as, [...new Set(gone.map(([, p]) => p.refs[src.server]))]);
        for (const [k, p] of gone) { const x = now.get(p.refs[src.server]); if (x && !x.done && !x.pos && mine[k] === p) { delete mine[k]; news = true; } }
      }
    }
    let count = 0;
    for (const it of items) {
      const hits = await match(it);
      if (hits.length) count++;
      // Marked watched all at once, episodes share one time: a few ms apart keeps them in order
      for (const h of hits) news = take(u, src.server, h.key, it.at > 1 && h.number ? { ...it, at: it.at + Math.min(h.number, 900) } : it, h.sid ? { sid: h.sid } : {}) || news;
    }
    st[src.server] = { ...(was || {}), who: src.who, url, at: started, full: all ? started : was.full, count: all ? count : Math.max(was.count || 0, count), error: '' };
  } catch (err) {
    const why = reason(src, err);
    if (!was || was.error !== why) console.error(`[signalbox] watch progress from ${NAMES[src.server]}: ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
    st[src.server] = { ...(was || {}), who: src.who, url, error: why };
  }
  return news || all;
}

function trim(uid) {
  const mine = progressFor(uid);
  const keys = Object.keys(mine);
  if (keys.length > MAX_ENTRIES) keys.sort((a, b) => mine[a].at - mine[b].at).slice(0, keys.length - MAX_ENTRIES).forEach((k) => delete mine[k]);
}

const running = new Map(); // one at a time per person
const lastRun = new Map();
/** Brings one person's progress up to date. Never fails; problems show in Settings → People. */
export function sync(who, { full = false } = {}) {
  const u = store.get().users.find((x) => x.id === who.id); // a request only knows part of a person; this needs their links
  if (!u) return Promise.resolve();
  const busy = running.get(u.id);
  if (busy) return full ? busy.then(() => sync(u, { full })) : busy;
  const job = (async () => {
    lastRun.set(u.id, { at: Date.now(), ok: true });
    try {
      const srcs = await sources(u);
      if (!srcs.length) return;
      if (full) clearWatch();
      const match = await matcher();
      let news = false;
      for (const s of srcs) news = await pull(u, s, match, full) || news;
      if (srcs.some((s) => (stateOf(u.id)[s.server] || {}).error)) lastRun.get(u.id).ok = false;
      if (news) { trim(u.id); store.save(); } // checking every 2 minutes shouldn't write the file every time
    } catch (err) {
      lastRun.get(u.id).ok = false;
      if (!(err instanceof UpstreamError)) console.error(`[signalbox] watch progress: ${err.message}`);
    }
  })().finally(() => running.delete(u.id));
  running.set(u.id, job);
  return job;
}

/** Before showing Continue watching: check for news, but don't keep anyone waiting long for it. */
export async function fresh(u, wait = 1200) {
  const last = lastRun.get(u.id);
  if (last && Date.now() - last.at < (last.ok ? 20000 : EVERY)) return;
  let t;
  await Promise.race([sync(u), new Promise((r) => { t = setTimeout(r, wait); })]);
  clearTimeout(t);
}

/** For their own Account page. */
export async function mine(who, server) {
  return (await status(store.get().users.find((x) => x.id === who.id))).find((x) => x.server === server) || null;
}

export async function syncNow(id) {
  const u = store.get().users.find((x) => x.id === id);
  if (!u) throw new UpstreamError('No one with that id', 404);
  await sync(u, { full: true });
  return { now: await status(u) };
}

/** Someone was removed: nothing of theirs is sent to Plex or Jellyfin any more. What those already have stays there. */
export function forget(uid) {
  for (const map of [queue, pushed, playing]) for (const k of map.keys()) if (k.startsWith(`${uid}|`)) map.delete(k);
  lastRun.delete(uid);
}

export function start() {
  const run = async () => { for (const u of [...store.get().users]) await sync(u); };
  setTimeout(() => run().catch(() => {}), 20000).unref();
  setInterval(() => run().catch(() => {}), EVERY).unref();
}

/* ---------- Out: SignalBox → Plex and Jellyfin ---------- */

/** When someone marked this unwatched, 0 if they didn't. */
export const clearedAt = (uid, key) => stateOf(uid).hidden[key] || 0;

const queue = new Map(); // 'uid|key' → { uid, key, due, tries }
let timer = null;
let sending = false;

/** Someone watched, marked or cleared something in SignalBox. */
export function changed(who, keys, { now = false, gone = false } = {}) {
  const u = store.get().users.find((x) => x.id === who.id);
  if (!u) return;
  const st = stateOf(u.id);
  for (const key of keys) {
    if (key.startsWith('book:')) continue;
    // Cleared here: don't bring the same thing back from a server that still has it
    if (gone) st.hidden[key] = Date.now(); else delete st.hidden[key];
    if (now) playing.delete(`${u.id}|${key}`); else playing.set(`${u.id}|${key}`, Date.now());
    if (!sends(u) || (!svc('plex') && !svc('jellyfin'))) continue;
    const id = `${u.id}|${key}`;
    const due = Date.now() + (now ? 500 : SEND_AFTER);
    const q = queue.get(id);
    if (!q || q.due > due) queue.set(id, { uid: u.id, key, due, tries: 0 });
  }
  const old = Object.entries(st.hidden);
  if (old.length > 2000) old.sort((a, b) => a[1] - b[1]).slice(0, old.length - 2000).forEach(([k]) => delete st.hidden[k]);
  if (playing.size > 500) for (const [k, at] of playing) if (Date.now() - at > 90000) playing.delete(k);
  plan();
}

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
      let failed = false;
      try { failed = await send(q); } catch (err) { failed = true; if (!(err instanceof UpstreamError)) console.error(`[signalbox] watch progress: ${err.message}`); }
      if (failed && q.tries < 3 && !queue.has(id)) queue.set(id, { ...q, tries: q.tries + 1, due: Date.now() + 2 * 60000 * (q.tries + 1) });
    }
  } finally { sending = false; plan(); }
}

async function describe(key) {
  const [kind, id] = key.split(':');
  if (kind === 'movie') {
    const m = (await library.allMovies()).find((x) => x.id === Number(id));
    return m && { type: 'movie', ids: { tmdb: m.tmdbId, imdb: m.imdbId }, title: m.title, year: m.year };
  }
  const sid = await library.seriesOf(id);
  const s = (await library.allShows()).find((x) => x.id === sid);
  const e = (await library.episodesOf(sid)).find((x) => x.id === Number(id));
  return s && e && { type: 'episode', ids: { tvdb: s.tvdbId, tmdb: s.tmdbId, imdb: s.imdbId }, title: s.title, year: s.year, season: e.season, number: e.number };
}

/** Sends one title's current state. True when a server couldn't be reached and it's worth another try. */
async function send({ uid, key }) {
  const u = store.get().users.find((x) => x.id === uid);
  if (!u || !sends(u)) return false;
  const p = progressFor(uid)[key] || null;
  if (p && p.from) return false; // replaced meanwhile by something newer from a server
  if (p && !p.done && p.pos < 1) return false;
  const what = await describe(key);
  if (!what) return false;
  let failed = false;
  for (const src of await sources(u)) {
    const server = SERVERS[src.server];
    const st = (stateOf(uid)[src.server] = stateOf(uid)[src.server] || { who: src.who, url: svc(src.server).url });
    try {
      const ref = (p && p.refs && p.refs[src.server]) || await server.find(src.as, what);
      if (!ref) continue; // not in that server's library
      const there = (await server.recheck(src.as, [ref])).get(ref);
      if (!there) continue;
      const at = p ? p.at : stateOf(uid).hidden[key] || Date.now();
      const sent = pushed.get(`${uid}|${src.server}|${key}`);
      const echo = sent && alike(sent, there);
      if (!echo && there.at > at + 60000) continue; // they've watched it there since: that comes in with the next check
      if (p ? !(alike(p, there) && (there.done || there.pos > 0)) : there.done || there.pos > 0) {
        await server.write(src.as, ref, p && { ...p, dur: p.dur || there.dur });
        // The server now has a viewing of its own for this, which the year in review mustn't count again
        if (p) { const log = (stateOf(uid).sent = stateOf(uid).sent || []); log.push(`${key}|${Math.round(Date.now() / 1000)}|${Math.round(p.at / 1000)}`); if (log.length > 6000) log.shift(); }
        pushed.set(`${uid}|${src.server}|${key}`, { pos: p ? p.pos : 0, done: !!(p && p.done), sentAt: Date.now() });
        if (pushed.size > 2000) pushed.delete(pushed.keys().next().value);
      }
      if (p) p.refs = { ...(p.refs || {}), [src.server]: ref };
      st.sendError = '';
    } catch (err) {
      failed = true;
      const why = reason(src, err);
      if (st.sendError !== why) console.error(`[signalbox] watch progress to ${NAMES[src.server]}: ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
      st.sendError = why;
    }
  }
  store.save();
  return failed;
}
