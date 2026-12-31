// Where each person is in each movie, episode and book. Kept by SignalBox, per person.

import * as store from './store.js';
import * as library from './library.js';
import * as books from './books.js';
import * as watchsync from './watchsync.js';
import * as booksync from './booksync.js';
import * as stats from './stats.js';
import { userById } from './auth.js';
import { svc } from './services/catalog.js';
import { num, UpstreamError } from './util.js';

const KEY = /^(movie|episode):(\d{1,10})$|^book:([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)$/; // a podcast episode is a book with a dot in its id (src/books.js)
const MAX_PER_PERSON = watchsync.MAX_ENTRIES;
const OLD = 16 * 7 * 24 * 3600e3; // Continue watching leaves out Plex and Jellyfin history older than this, like Plex does

const heard = new Map(); // 'uid|key' → the last place in a book that a player here reported
const HEARD_MAX = 2000;

/** When an offline place was reached. `ago` is what the phone counted itself, so it's right even if the phone's clock isn't. */
function whenSeen(body) {
  const now = Date.now();
  if (Number.isFinite(body.ago)) return now - Math.max(0, body.ago);
  return num(body.at) > 0 ? Math.min(now, num(body.at)) : now; // a page from before 0.131.5
}

/** How far someone is in these titles, for the ones downloaded on their phone. `ago` instead of a time, as above. */
export function places(user, keys) {
  const mine = store.get().progress[user.id] || {};
  const out = {};
  for (const key of String(keys || '').split(',').slice(0, 200)) {
    if (!KEY.test(key)) continue;
    const p = Object.hasOwn(mine, key) ? mine[key] : null;
    out[key] = p && { pos: p.pos, dur: p.dur, done: !!p.done, ago: Math.max(0, Date.now() - p.at) };
  }
  return { places: out };
}

/** Saves a position. Finished = near the end (credits count as finished for video). */
export function save(user, body, tvName = '') {
  const key = String(body.key || '');
  const m = KEY.exec(key);
  if (!m) throw new UpstreamError('Bad item', 400);
  const dur = Math.max(0, num(body.dur));
  const pos = Math.max(0, Math.min(dur || Infinity, num(body.pos)));
  if (!Number.isFinite(pos) || !Number.isFinite(dur) || dur > 400 * 3600) throw new UpstreamError('Bad position', 400);
  const isBook = key.startsWith('book:');
  const done = body.done === true || (dur > 0 && (isBook ? dur - pos < Math.min(30, dur * 0.02) : pos >= dur * 0.93 || dur - pos < Math.min(90, dur * 0.05)));
  if (!userById(user.id)) throw new UpstreamError('Sign in again', 401); // removed while this was on its way
  const mine = store.progressFor(user.id);
  const before = mine[key];
  if (isBook) {
    // A player that's paused can say the same place again much later, when it's closed. That isn't listening, and
    // the book may have moved on in Audiobookshelf or on another screen since.
    const id = `${user.id}|${key}`;
    const again = before && !done && heard.has(id) && Math.abs(heard.get(id) - pos) < 0.5;
    heard.delete(id);
    heard.set(id, pos);
    if (heard.size > HEARD_MAX) heard.delete(heard.keys().next().value);
    if (again) return { ok: true, done: false };
  }
  const offline = body.offline === true && !isBook; // a downloaded video; it may have been watched hours ago
  const at = offline ? whenSeen(body) : Date.now();
  const on = tvName || (stats.SCREENS.includes(body.on) ? body.on : '');
  // Since then they watched it on another screen, or marked it unwatched: that's newer, so it stays
  if (offline && ((before && before.at > at) || watchsync.clearedAt(user.id, key) > at)) {
    stats.seenOffline(user, { key, pos, dur, done, on, before, at });
    return { ok: true, done, older: true };
  }
  mine[key] = { pos: done ? 0 : Math.round(pos * 10) / 10, dur: Math.round(dur), at, done };
  // Keep the file small: forget the oldest finished items past the limit
  const keys = Object.keys(mine);
  if (keys.length > MAX_PER_PERSON) {
    keys.sort((a, b) => mine[a].at - mine[b].at).slice(0, keys.length - MAX_PER_PERSON).forEach((k) => delete mine[k]);
  }
  store.save();
  if (isBook) booksync.changed(user, key, { now: done || body.now === true }); else watchsync.changed(user, [key], { now: done || Date.now() - at > 15000 });
  if (!isBook) {
    if (offline) { stats.seenOffline(user, { key, pos, dur, done, on, before, at }); return { ok: true, done }; }
    stats.seen(user, { key, pos, dur, done, on });
  }
  if (!isBook) live.set(user.id, { userId: user.id, name: user.displayName, key, pos, dur, at: Date.now(), mode: ['direct', 'audio', 'full', 'hls'].includes(body.mode) ? body.mode : 'direct', paused: !!body.paused });
  return { ok: true, done };
}

/* Who's watching in SignalBox right now (from the player's regular check-ins) */
const live = new Map();
export const forget = (uid) => live.delete(uid);
export async function watchingNow() {
  const cutoff = Date.now() - 45000;
  const out = [];
  for (const [uid, x] of live) {
    if (x.at < cutoff) { live.delete(uid); continue; }
    const [kind, id] = x.key.split(':');
    let title = '';
    let detail = '';
    let poster = null;
    let link = null;
    try {
      if (kind === 'movie') {
        const m = (await library.allMovies()).find((v) => v.id === Number(id));
        if (m) { title = m.title; detail = m.year ? String(m.year) : ''; poster = m.poster; link = `#/movie/${m.id}`; }
      } else {
        const e = await library.episode({ id: uid }, id);
        title = e.show; detail = `S${e.season} · E${e.number} · ${e.title}`; poster = e.poster; link = `#/show/${e.seriesId}`;
      }
    } catch { /* gone */ }
    out.push({ id: `sb-${uid}`, server: 'signalbox', title: title || 'Something', detail, user: x.name, device: 'SignalBox player', state: x.paused ? 'paused' : 'playing',
      quality: '', method: x.mode === 'full' || x.mode === 'hls' ? 'Converting video' : x.mode === 'audio' ? 'Converting audio' : 'Direct Play', positionMs: x.pos * 1000, durationMs: x.dur * 1000, poster, link });
  }
  return out;
}

export function clearOne(user, key) {
  if (!KEY.test(String(key || ''))) throw new UpstreamError('Bad item', 400);
  const mine = store.get().progress[user.id];
  const was = mine && mine[key];
  if (mine) { delete mine[key]; store.save(); }
  if (String(key).startsWith('book:')) booksync.changed(user, String(key), { now: true, gone: true, ref: was?.refs?.audiobookshelf });
  else watchsync.changed(user, [String(key)], { now: true, gone: true });
  return { ok: true };
}

/**
 * Mark watched or unwatched, like Plex: a movie, one episode, a whole season or a whole show.
 * Watched = finished at the end (so Continue watching moves on to the next episode); unwatched = forgotten.
 * Only episodes that have a file count, and a profile with a rating limit can't mark what it can't see.
 */
export async function mark(user, body) {
  const kind = String(body.kind || '');
  const watched = body.watched !== false;
  let items;
  if (kind === 'movie') {
    const m = await library.movie(user, body.id);
    items = [{ key: `movie:${m.id}`, dur: (m.runtime || 0) * 60 }];
  } else if (kind === 'episode') {
    const e = await library.episode(user, body.id);
    items = [{ key: `episode:${e.id}`, dur: (e.runtime || 0) * 60 }];
  } else if (kind === 'season' || kind === 'show') {
    const s = await library.show(user, body.id);
    const season = num(body.season);
    if (kind === 'season' && !s.seasons.includes(season)) throw new UpstreamError('No episodes in that season yet', 404);
    items = s.episodes.filter((e) => kind === 'show' || e.season === season).map((e) => ({ key: `episode:${e.id}`, dur: (e.runtime || 0) * 60 }));
  } else throw new UpstreamError('Pick a movie, episode, season or show', 400);
  const mine = store.progressFor(user.id);
  const now = Date.now();
  // Oldest first, so the last episode is the newest: Continue watching then offers the one after it
  items.forEach((x, i) => {
    if (!watched) { delete mine[x.key]; return; }
    const was = mine[x.key];
    mine[x.key] = { pos: 0, dur: Math.round(x.dur || (was && was.dur) || 0), at: now - (items.length - i), done: true };
  });
  store.save();
  watchsync.changed(user, items.map((x) => x.key), { now: true, gone: !watched });
  return { ok: true, watched, count: items.length };
}

/** "Continue watching": things started and not finished, newest first, plus the next episode after a finished one. */
export async function continueWatching(user) {
  const mine = store.get().progress[user.id] || {};
  const entries = Object.entries(mine).filter(([k]) => !k.startsWith('book:')).filter(([, p]) => !p.from || Date.now() - p.at < OLD).sort((a, b) => b[1].at - a[1].at);
  let looked = 0;
  const out = [];
  const seenShows = new Set();
  const [movies, shows] = await Promise.all([
    svc('radarr') ? library.allMovies().catch(() => []) : [],
    svc('sonarr') ? library.allShows().catch(() => []) : [],
  ]);
  for (const [key, p] of entries) {
    if (out.length >= 12 || looked >= 60) break;
    const [kind, id] = key.split(':');
    if (kind === 'movie') {
      if (p.done) continue;
      const m = movies.find((x) => x.id === Number(id));
      if (m && m.hasFile && library.ratingOk(user, m.rating)) out.push({ kind: 'movie', id: m.id, title: m.title, detail: m.year ? String(m.year) : '', poster: m.poster, fanart: m.fanart, pct: p.dur ? Math.round((p.pos / p.dur) * 100) : 0, left: Math.max(0, p.dur - p.pos), at: p.at });
    } else if (svc('sonarr')) {
      if (p.sid && seenShows.has(p.sid)) continue;
      looked++;
      let ep;
      try { ep = await library.episode(user, id); } catch { continue; }
      if (seenShows.has(ep.seriesId)) continue;
      const show = shows.find((s) => s.id === ep.seriesId);
      let target = ep;
      let pct = p.dur ? Math.round((p.pos / p.dur) * 100) : 0;
      let left = Math.max(0, p.dur - p.pos);
      if (p.done) {
        if (!ep.next) continue;
        const nextP = mine[`episode:${ep.next.id}`];
        if (nextP && nextP.done) continue;
        target = { ...ep.next, show: ep.show };
        pct = nextP && nextP.dur ? Math.round((nextP.pos / nextP.dur) * 100) : 0;
        left = null;
      }
      seenShows.add(ep.seriesId);
      out.push({ kind: 'episode', id: target.id, seriesId: ep.seriesId, title: ep.show, detail: `S${target.season} · E${target.number} · ${target.title}`, poster: show ? show.poster : ep.poster, fanart: show ? show.fanart : null, pct, left, up: p.done, at: p.at });
    }
  }
  return { items: out };
}

/** "Continue listening": books and podcast episodes started and not finished. */
export async function continueListening(user) {
  if (!svc('audiobookshelf')) return { configured: false, items: [] };
  const mine = store.get().progress[user.id] || {};
  const entries = Object.entries(mine).filter(([k, p]) => k.startsWith('book:') && !p.done && !p.hide && p.pos >= 1).sort((a, b) => b[1].at - a[1].at).slice(0, 24);
  const items = [];
  for (const [key, p] of entries) {
    if (items.length >= 12) break;
    try {
      const b = await books.item(key.slice(5));
      if (b.hasEbookOnly) continue;
      const dur = p.dur || b.durationSec;
      items.push({ id: b.id, ...(b.podcast ? { podcast: b.podcast } : {}), title: b.title, author: b.author, narrator: b.narrator, cover: b.cover, pct: dur ? Math.round((p.pos / dur) * 100) : 0, left: Math.max(0, dur - p.pos), at: p.at });
    } catch { /* removed from Audiobookshelf */ }
  }
  return { configured: true, items };
}
