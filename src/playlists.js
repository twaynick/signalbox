// Playlists: each person's own lists of movies and episodes, in their order. Kept with the person, like their links.
// Also "what plays next" when a playlist or a collection is playing.
//
// A title is kept by TMDB's or TheTVDB's id next to Radarr's or Sonarr's own, so a list still works after a movie was
// removed and added again, or after moving to a new Radarr.

import * as store from './store.js';
import * as library from './library.js';
import * as collections from './collections.js';
import { isLocked, userById } from './auth.js';
import { svc } from './services/catalog.js';
import { isInt, num, UpstreamError } from './util.js';

export const MAX_LISTS = 100;
export const MAX_ITEMS = 1000;

const text = (v, max) => [...String(typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('');

/* ---------- Whose list, and which ---------- */

const mine = (actor) => {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  return u;
};
const toChange = (actor) => {
  const u = mine(actor);
  if (isLocked(u)) throw new UpstreamError('This is a shared demo account, so its playlists can\'t be changed', 403);
  if (!Array.isArray(u.playlists)) u.playlists = [];
  return u;
};
const find = (u, id) => {
  const p = (u.playlists || []).find((x) => x.id === Number(id));
  if (!p) throw new UpstreamError('That playlist isn\'t there any more', 404);
  return p;
};
const saved = (p) => { p.updated = Date.now(); store.save(); };

/* ---------- Finding the titles again ---------- */

/** The library's lists. One that can't be read is null, so its titles say so instead of looking deleted. */
async function shelves() {
  const [movies, shows] = await Promise.all([
    svc('radarr') ? library.allMovies().catch(() => null) : [],
    svc('sonarr') ? library.allShows().catch(() => null) : [],
  ]);
  return { movies, shows };
}
const movieOf = (sh, it) => (sh.movies || []).find((m) => (it.ext ? m.tmdbId === it.ext : m.id === it.id));
const showOf = (sh, it) => (sh.shows || []).find((s) => (it.ext ? s.tvdbId === it.ext : s.id === it.show));
const same = (a, b) => a.kind === b.kind && (a.ext && b.ext ? a.ext === b.ext && a.s === b.s && a.e === b.e : a.id === b.id);
const down = (sh, it) => (it.kind === 'movie' ? sh.movies : sh.shows) == null;

/** Every title in a list as it is in the library now. Ones this person may not see are left out. */
async function resolve(user, items) {
  const sh = await shelves();
  const prog = library.progressMap(user);
  const limited = library.limitAge(user) != null;
  const wanted = new Map(); // show id -> its episodes, each show asked for once
  for (const it of items) if (it.kind === 'episode') { const s = showOf(sh, it); if (s) wanted.set(s.id, null); }
  const ids = [...wanted.keys()];
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map(async (id) => { wanted.set(id, await library.episodesOf(id).catch(() => null)); }));
  }
  const out = [];
  for (const it of items) {
    const base = { key: it.key, kind: it.kind };
    const gone = (why) => { if (!limited) out.push({ ...base, id: null, title: it.name, sub: why, gone: true, poster: null, still: null, runtime: 0, progress: null }); };
    if (down(sh, it)) { gone(`${it.kind === 'movie' ? 'Radarr' : 'Sonarr'} isn't answering`); continue; }
    if (it.kind === 'movie') {
      const m = movieOf(sh, it);
      if (m && !library.ratingOk(user, m.rating)) continue;
      if (!m || !m.hasFile) { gone('Not in the library any more'); continue; }
      out.push({ ...base, id: m.id, title: m.title, sub: m.year ? String(m.year) : '', label: m.title, poster: m.poster, still: m.fanart, fanart: m.fanart, runtime: m.runtime, progress: library.progressOf(prog, `movie:${m.id}`) });
      continue;
    }
    const s = showOf(sh, it);
    if (s && !library.ratingOk(user, s.rating)) continue;
    const eps = s && wanted.get(s.id);
    if (s && !eps) { gone('Sonarr isn\'t answering'); continue; }
    const e = eps && (eps.find((x) => x.season === it.s && x.number === it.e) || eps.find((x) => x.id === it.id));
    if (!e || !e.hasFile) { gone('Not in the library any more'); continue; }
    out.push({
      ...base, id: e.id, seriesId: s.id, show: s.title, season: e.season, number: e.number, title: e.title, sub: `${s.title} · S${e.season} · E${e.number}`, label: `${s.title} · S${e.season} · E${e.number}`,
      poster: s.poster, still: e.still, fanart: s.fanart, runtime: e.runtime, progress: library.progressOf(prog, `episode:${e.id}`),
    });
  }
  return out;
}

/** What someone picked (a movie, an episode, a season, a show or a collection) as titles to keep. Checks they may see it. */
async function pick(user, b) {
  const kind = String(b.kind || '');
  if (!isInt(b.id)) throw new UpstreamError('Bad id', 400);
  const id = Number(b.id);
  const film = (m) => ({ kind: 'movie', id: m.id, ext: m.tmdbId || null, name: m.year ? `${m.title} (${m.year})` : m.title });
  if (kind === 'movie') {
    const m = (await library.allMovies()).find((x) => x.id === id);
    if (!m || !m.hasFile) throw new UpstreamError('That movie isn\'t downloaded yet', 404);
    if (!library.ratingOk(user, m.rating)) throw new UpstreamError('That one isn\'t available on this profile', 403);
    return [film(m)];
  }
  if (kind === 'collection') {
    const have = new Set((await collections.one(user, id)).items.filter((x) => x.hasFile).map((x) => x.id));
    const by = new Map((await library.allMovies()).map((m) => [m.id, m]));
    return [...have].map((x) => film(by.get(x)));
  }
  if (!['episode', 'season', 'show'].includes(kind)) throw new UpstreamError('Pick a movie, episode, season or show', 400);
  const s = await library.showFor(user, kind === 'episode' ? await library.seriesOf(id) : id);
  const eps = (await library.episodesOf(s.id)).filter((e) => e.hasFile && (kind === 'episode' ? e.id === id : e.season > 0 && (kind === 'show' || e.season === num(b.season, -1))));
  if (!eps.length) throw new UpstreamError(kind === 'episode' ? 'That episode isn\'t downloaded yet' : 'None of those episodes are downloaded yet', 404);
  return eps.map((e) => ({ kind: 'episode', id: e.id, show: s.id, ext: s.tvdbId || null, s: e.season, e: e.number, name: `${s.title} · S${e.season} · E${e.number}` }));
}

/* ---------- The lists ---------- */

/** What a list looks like on its card. Counts only what this person may see. */
function cardOf(user, p, sh) {
  const posters = [];
  let count = 0;
  for (const it of p.items) {
    const x = it.kind === 'movie' ? movieOf(sh, it) : showOf(sh, it);
    if (x ? !library.ratingOk(user, x.rating) : library.limitAge(user) != null) continue;
    count++;
    if (x && x.poster && posters.length < 4 && !posters.includes(x.poster)) posters.push(x.poster);
  }
  return { kind: 'playlist', id: p.id, title: p.name, count, poster: posters[0] || null, posters, updated: p.updated };
}

/** Their playlists, last changed first. With a title (kind, id, season), each also says whether it's all in there. */
export async function list(user, q = null) {
  const u = mine(user);
  const sh = await shelves();
  const what = q && q.get('kind') ? await pick(user, { kind: q.get('kind'), id: q.get('id'), season: q.get('season') }) : null;
  return {
    items: [...(u.playlists || [])].sort((a, b) => b.updated - a.updated)
      .map((p) => ({ ...cardOf(user, p, sh), ...(what ? { has: what.every((w) => p.items.some((it) => same(it, w))) } : {}) })),
  };
}

/** Where Play starts: the first one that isn't finished, or the top when they all are */
export function startOf(items) {
  const ready = items.filter((x) => x.id != null && x.hasFile !== false);
  const x = ready.find((y) => !(y.progress && y.progress.done)) || ready[0];
  if (!x) return null;
  const p = x.progress;
  return { kind: x.kind, id: x.id, label: x.label || x.title, resume: !!(p && !p.done && p.pos > 30), again: !!(p && p.done) };
}
/** A random order to play in, and the first one in it */
export function shuffleOf(items) {
  const ready = items.filter((x) => x.id != null && x.hasFile !== false);
  if (ready.length < 2) return null;
  const seed = 1 + Math.floor(Math.random() * 999999);
  const x = shuffled(ready, seed)[0];
  return { seed, kind: x.kind, id: x.id };
}

export async function one(user, id) {
  const p = find(mine(user), id);
  const items = await resolve(user, p.items);
  const here = items.filter((x) => !x.gone);
  return {
    id: p.id, title: p.name, count: items.length, minutes: here.reduce((a, x) => a + (x.runtime || 0), 0), fanart: (here.find((x) => x.fanart) || {}).fanart || null,
    posters: [...new Set(here.map((x) => x.poster).filter(Boolean))].slice(0, 4), items, play: startOf(here), shuffle: shuffleOf(here),
  };
}

function nameFor(u, raw, but = null) {
  const name = text(raw, 60);
  if (!name) throw new UpstreamError('Give the playlist a name', 400);
  if (u.playlists.some((p) => p !== but && p.name.toLowerCase() === name.toLowerCase())) throw new UpstreamError(`You already have a playlist called ${name}`, 409);
  return name;
}

function put(p, what) {
  const fresh = what.filter((w) => !p.items.some((it) => same(it, w)));
  if (p.items.length + fresh.length > MAX_ITEMS) throw new UpstreamError(`A playlist can have up to ${MAX_ITEMS} titles`, 400);
  let key = p.items.reduce((a, it) => Math.max(a, it.key), 0);
  for (const w of fresh) p.items.push({ key: ++key, ...w });
  if (fresh.length) saved(p);
  return { ok: true, id: p.id, title: p.name, added: fresh.length, count: p.items.length };
}

/** A new playlist, with something in it when a title comes along */
export async function create(actor, b) {
  const what = b.kind ? await pick(actor, b) : [];
  const u = toChange(actor);
  if (u.playlists.length >= MAX_LISTS) throw new UpstreamError(`That's the most playlists one person can have (${MAX_LISTS})`, 400);
  const p = { id: store.nextId(), name: nameFor(u, b.name), created: Date.now(), updated: Date.now(), items: [] };
  if (what.length > MAX_ITEMS) throw new UpstreamError(`A playlist can have up to ${MAX_ITEMS} titles`, 400);
  u.playlists.push(p);
  store.save();
  return put(p, what);
}

export async function add(actor, id, b) {
  find(toChange(actor), id);
  const what = await pick(actor, b);
  return put(find(toChange(actor), id), what);
}

/** Take out one line ({ key }), or a title wherever it is ({ kind, id, season }) */
export async function take(actor, id, b) {
  find(toChange(actor), id);
  const what = b.key != null ? null : await pick(actor, b);
  const p = find(toChange(actor), id);
  const was = p.items.length;
  p.items = p.items.filter((it) => (what ? !what.some((w) => same(it, w)) : it.key !== Number(b.key)));
  if (p.items.length !== was) saved(p);
  return { ok: true, id: p.id, title: p.name, removed: was - p.items.length, count: p.items.length };
}

/** The keys in their new order. One added on another screen in the meantime isn't among them: it stays at the end. */
export function arrange(actor, id, b) {
  const p = find(toChange(actor), id);
  if (!Array.isArray(b.keys)) throw new UpstreamError('That order doesn\'t look right', 400);
  const at = new Map(b.keys.map((k, i) => [Number(k), i]));
  p.items = [...p.items].sort((x, y) => (at.get(x.key) ?? 1e6) - (at.get(y.key) ?? 1e6));
  saved(p);
  return { ok: true };
}

export function rename(actor, id, b) {
  const u = toChange(actor);
  const p = find(u, id);
  p.name = nameFor(u, b.name, p);
  saved(p);
  return { ok: true, title: p.name };
}

export function remove(actor, id) {
  const u = toChange(actor);
  const p = find(u, id);
  u.playlists = u.playlists.filter((x) => x !== p);
  store.save();
  return { ok: true };
}

/* ---------- What plays next ---------- */

/** The same seed always gives the same order, so nothing has to be remembered while it plays */
export function shuffled(items, seed) {
  let a = Number(seed) >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/**
 * For a movie or episode that's playing from a playlist ("p12") or a collection ("c345"), maybe shuffled:
 * the list's name, where this one is in it, and what comes after it. null when it isn't in that list (any more),
 * and then it plays as if it was opened by itself.
 */
export async function following(user, from, seed, kind, id) {
  const m = /^([pc])(\d{1,10})$/.exec(String(from || ''));
  if (!m) return null;
  const d = await (m[1] === 'p' ? one(user, m[2]) : collections.one(user, m[2])).catch(() => null);
  if (!d) return null;
  let items = d.items.filter((x) => x.id != null && !x.gone && x.hasFile !== false);
  if (isInt(seed) && Number(seed)) items = shuffled(items, seed);
  const i = items.findIndex((x) => x.kind === kind && x.id === Number(id));
  if (i < 0) return null;
  const n = items[i + 1];
  return {
    from: { list: m[0], kind: m[1] === 'p' ? 'playlist' : 'collection', id: d.id, title: d.title, n: i + 1, total: items.length },
    next: n ? { kind: n.kind, id: n.id, season: n.season ?? null, number: n.number ?? null, title: n.title, still: n.still || n.poster || null, label: n.kind === 'movie' ? (n.year || n.sub ? `${n.title} (${n.year || n.sub})` : n.title) : `${n.sub} · ${n.title}` } : null,
  };
}
