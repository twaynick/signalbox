// Lists that live in other apps, shown next to SignalBox's own:
//  · Requests page (admins): requests made in Seerr, Pulsarr and Ombi, with approve / decline for the pending ones.
//  · Watchlist (everyone): their Plex watchlist (through Pulsarr, or straight from Plex for the account whose
//    token is saved) and their Jellyfin watchlist (when Jellyfin Enhanced or KefinTweaks is installed).
// Each title is matched to Radarr/Sonarr by TMDB/TVDB/IMDb id, so it shows the same live progress.

import * as store from './store.js';
import * as requests from './requests.js';
import * as arr from './services/arr.js';
import * as pulsarr from './services/pulsarr.js';
import * as seerr from './services/seerr.js';
import * as ombi from './services/ombi.js';
import * as plexwatch from './services/plexwatch.js';
import * as media from './services/media.js';
import { svc } from './services/catalog.js';
import { allMovies, allShows } from './library.js';
import { avatarOf, avatarBgOf, matchNames } from './auth.js';
import { cached, isInt, UpstreamError } from './util.js';

const SOURCE = { seerr: 'Seerr', pulsarr: 'Pulsarr', ombi: 'Ombi', plex: 'Plex watchlist', jellyfin: 'Jellyfin watchlist' };
const low = (s) => String(s || '').trim().toLowerCase();

/* ---------- Who is who in the other apps ---------- */

const firstAdmin = () => store.get().users.filter((u) => u.role === 'admin').sort((a, b) => a.id - b.id)[0] || null;

/** Where this person's Plex watchlist comes from: { kind: 'pulsarr', id, name } | { kind: 'owner' } | null.
 *  links.plex: 'auto' (default), 'off', 'owner', or 'p:<Pulsarr user id>'. */
async function plexSource(u) {
  const pick = (u.links && u.links.plex) || 'auto';
  if (pick === 'off') return null;
  if (pick === 'owner') return svc('plex') ? { kind: 'owner', name: 'Plex account of the saved token' } : null;
  if (pick.startsWith('p:')) {
    if (!svc('pulsarr')) return null;
    const id = Number(pick.slice(2));
    const pu = (await pulsarr.users().catch(() => [])).find((x) => x.id === id);
    return { kind: 'pulsarr', id, name: pu ? pu.name : `Pulsarr user ${id}` };
  }
  // auto: same name in Pulsarr, or the token owner for the first admin
  if (svc('pulsarr')) {
    const list = await pulsarr.users().catch(() => []);
    const names = matchNames(u);
    const hit = list.find((x) => [x.plexName, x.alias, x.displayName].map(low).some((n) => n && names.includes(n)))
      || (firstAdmin() && firstAdmin().id === u.id ? list.find((x) => x.primary) : null);
    if (hit) return { kind: 'pulsarr', id: hit.id, name: hit.name, auto: true };
  }
  if (svc('plex') && !svc('pulsarr') && firstAdmin() && firstAdmin().id === u.id) return { kind: 'owner', name: 'Plex account of the saved token', auto: true };
  return null;
}

/** links.jellyfin: 'auto' (default), 'off', or a Jellyfin user id. Only when a watchlist plugin is installed. */
async function jellyfinSource(u) {
  if (!svc('jellyfin')) return null;
  const plugin = await media.jfWatchlistPlugin().catch(() => null);
  if (!plugin) return null;
  const pick = (u.links && u.links.jellyfin) || 'auto';
  if (pick === 'off') return null;
  const list = await media.jfUsers().catch(() => []);
  if (pick !== 'auto') { const hit = list.find((x) => x.id === pick); return hit ? { id: hit.id, name: hit.name, plugin: plugin.name } : null; }
  const names = matchNames(u);
  const hit = list.find((x) => names.includes(low(x.name)));
  return hit ? { id: hit.id, name: hit.name, plugin: plugin.name, auto: true } : null;
}

/** For Settings → People: who each person is in Plex/Pulsarr and Jellyfin, and the choices. */
export async function linkOptions() {
  const [pu, plugin, ju] = await Promise.all([
    svc('pulsarr') ? pulsarr.users().catch(() => []) : [],
    svc('jellyfin') ? media.jfWatchlistPlugin().catch(() => null) : null,
    svc('jellyfin') ? media.jfUsers().catch(() => []) : [],
  ]);
  const people = await Promise.all(store.get().users.map(async (u) => {
    const [p, j] = await Promise.all([plexSource(u), jellyfinSource(u)]);
    return { id: u.id, links: { plex: (u.links && u.links.plex) || 'auto', jellyfin: (u.links && u.links.jellyfin) || 'auto' }, plexNow: p ? p.name : '', jellyfinNow: j ? j.name : '' };
  }));
  return {
    plex: { pulsarr: !!svc('pulsarr'), owner: !!svc('plex'), users: pu.map((x) => ({ id: x.id, name: x.name })) },
    jellyfin: { connected: !!svc('jellyfin'), plugin: plugin ? plugin.name : '', users: plugin ? ju : [] },
    people,
  };
}

export function cleanLinks(body) {
  const out = {};
  if (body.plex !== undefined) {
    const v = String(body.plex);
    if (!/^(auto|off|owner|p:\d{1,10})$/.test(v)) throw new UpstreamError('Pick a Plex watchlist', 400);
    out.plex = v;
  }
  if (body.jellyfin !== undefined) {
    const v = String(body.jellyfin);
    if (!/^(auto|off|[a-f0-9]{32})$/i.test(v)) throw new UpstreamError('Pick a Jellyfin user', 400);
    out.jellyfin = v;
  }
  return out;
}

/* ---------- Matching to Radarr / Sonarr ---------- */

const index = cached(15000, async () => {
  const [ms, ss] = await Promise.all([svc('radarr') ? allMovies().catch(() => []) : [], svc('sonarr') ? allShows().catch(() => []) : []]);
  const m = { tmdb: new Map(), imdb: new Map() };
  for (const x of ms) { if (x.tmdbId) m.tmdb.set(x.tmdbId, x); if (x.imdbId) m.imdb.set(x.imdbId, x); }
  const s = { tvdb: new Map(), tmdb: new Map(), imdb: new Map() };
  for (const x of ss) { if (x.tvdbId) s.tvdb.set(x.tvdbId, x); if (x.tmdbId) s.tmdb.set(x.tmdbId, x); if (x.imdbId) s.imdb.set(x.imdbId, x); }
  return { m, s };
});

function libraryHit(idx, it) {
  const i = it.ids || {};
  if (it.type === 'movie') return (i.tmdb && idx.m.tmdb.get(i.tmdb)) || (i.imdb && idx.m.imdb.get(i.imdb)) || null;
  return (i.tvdb && idx.s.tvdb.get(i.tvdb)) || (i.tmdb && idx.s.tmdb.get(i.tmdb)) || (i.imdb && idx.s.imdb.get(i.imdb)) || null;
}

/** Title, year and poster for something that isn't in Radarr/Sonarr yet (kept a day). */
const lookup = cached(24 * 3600e3, (type, extId) => arr.lookupOne(type, extId));

const { out } = requests;

async function progressFor(it, lib) {
  const name = SOURCE[it.source];
  if (it.status === 'pending') return out('waiting', 'Waiting for OK', 0, it.source === 'seerr' || it.source === 'pulsarr' || it.source === 'ombi' ? `Waiting for an admin's OK in ${name}` : 'Waiting for an admin\'s OK');
  if (it.status === 'denied') return out('denied', 'Not approved', 0, `Declined in ${name}`);
  if (lib) return requests.progressOf({ status: 'approved', type: it.type, libraryId: lib.id, note: '' });
  if (it.source === 'jellyfin') return out('ready', 'In Jellyfin', 100, 'In the Jellyfin library', { ready: true });
  if (it.source === 'seerr') return out(it.failed ? 'stuck' : 'waiting', it.failed ? 'Needs the admin' : 'Waiting', 0, it.failed ? `Seerr couldn't send it to ${it.type === 'movie' ? 'Radarr' : 'Sonarr'}` : `Approved in Seerr · waiting for ${it.type === 'movie' ? 'Radarr' : 'Sonarr'} to add it`);
  if (it.source === 'pulsarr' && !it.routed) return out('waiting', 'Waiting', 0, 'Pulsarr hasn\'t sent it to Radarr or Sonarr yet');
  return out('paused', 'Not requested', 0, `On the ${name}, but not in ${it.type === 'movie' ? 'Radarr' : 'Sonarr'} yet`);
}

/** One outside item in the same shape as SignalBox's own list items. */
async function shape(idx, it, who) {
  const lib = libraryHit(idx, it);
  const extId = it.type === 'movie' ? (it.ids.tmdb || (lib && lib.tmdbId)) : (it.ids.tvdb || (lib && lib.tvdbId));
  let { title, year, poster } = it;
  if (lib) { title = lib.title || title; year = lib.year || year; poster = lib.poster || poster; }
  else if (!poster && extId && svc(it.type === 'movie' ? 'radarr' : 'sonarr')) {
    const info = await lookup(it.type, extId).catch(() => null);
    if (info) { poster = info.poster; year = year || info.year; title = title || info.title; }
  }
  const p = await progressFor(it, lib);
  return {
    id: `${it.source}:${it.sourceId}`, synced: true, source: it.source, sources: [it.source], sourceName: SOURCE[it.source],
    type: it.type, extId: extId || null, libraryId: lib ? lib.id : null, title, year: year || null, poster: poster || null,
    status: it.status, createdAt: it.createdAt || 0, note: '', error: '', progress: p,
    decideId: it.status === 'pending' ? (it.source === 'seerr' ? it.seerrId : it.source === 'pulsarr' ? it.approvalId : it.source === 'ombi' ? it.ombiId : null) || null : null,
    ...(it.source === 'seerr' && it.failed && !lib ? { retryId: it.seerrId } : {}),
    ...(it.source === 'ombi' ? { decideSource: it.ombiKind === 'tv' ? 'ombitv' : 'ombi' } : {}),
    ...(it.is4k ? { is4k: true } : {}), ...(it.seasons && it.seasons.length ? { seasons: it.seasons } : {}),
    ...(who ? { who } : {}),
  };
}

const sortItems = (items) => items.sort((a, b) => (requests.ORDER[a.progress.state] ?? 20) - (requests.ORDER[b.progress.state] ?? 20) || b.createdAt - a.createdAt);
const key = (x) => (x.extId ? `${x.type}:${x.extId}` : `${x.type}:${low(x.title)}:${x.year || ''}`);
const errLine = (src, err) => `${SOURCE[src]}: ${err.message}`;

/* ---------- Watchlist ---------- */

export async function myList(u) {
  const base = await requests.list(u);
  const [ps, js] = await Promise.all([plexSource(u).catch(() => null), jellyfinSource(u).catch(() => null)]);
  if (!ps && !js) return { ...base, errors: [], linked: {} };
  const errors = [];
  const raw = [];
  if (ps) {
    try { raw.push(...(ps.kind === 'owner' ? await plexwatch.watchlist() : (await pulsarr.watchlist(ps.id)).map((x) => ({ ...x, source: 'plex' })))); } catch (err) { errors.push(errLine('plex', err)); }
  }
  if (js) {
    try { raw.push(...await media.jfWatchlist(js.id)); } catch (err) { errors.push(errLine('jellyfin', err)); }
  }
  const idx = await index();
  const items = [...base.items];
  const seen = new Map(items.map((x) => [key(x), x]));
  for (const it of raw.slice(0, 300)) {
    const s = await shape(idx, it);
    const twin = seen.get(key(s));
    if (twin) { twin.sources = [...new Set([...(twin.sources || ['signalbox']), s.source])]; continue; }
    seen.set(key(s), s);
    items.push(s);
  }
  return { items: sortItems(items), pending: base.pending, errors, linked: { plex: ps ? ps.name : '', jellyfin: js ? js.name : '' } };
}

/** Whether a title in the library is on this person's Watchlist, for its page: { id, sources }. id is SignalBox's own
 *  entry (null when it's only on their Plex or Jellyfin watchlist, which are changed over there). */
export async function onList(u, kind, libraryId) {
  const lib = (await (kind === 'movie' ? allMovies() : allShows())).find((x) => x.id === Number(libraryId));
  if (!lib) return null;
  const extId = kind === 'movie' ? lib.tmdbId : lib.tvdbId;
  const own = store.get().requests.find((r) => r.userId === u.id && r.type === kind && r.status !== 'denied' && (r.extId === extId || r.libraryId === lib.id));
  const outside = async () => {
    const [ps, js] = await Promise.all([plexSource(u).catch(() => null), jellyfinSource(u).catch(() => null)]);
    const [p, j] = await Promise.all([
      ps ? (ps.kind === 'owner' ? plexwatch.watchlist() : pulsarr.watchlist(ps.id)).catch(() => []) : [],
      js ? media.jfWatchlist(js.id).catch(() => []) : [],
    ]);
    const idx = await index();
    const has = (list) => list.some((it) => it.type === kind && (libraryHit(idx, it) || {}).id === lib.id);
    return [has(p) ? 'plex' : '', has(j) ? 'jellyfin' : ''].filter(Boolean);
  };
  // A slow Plex or Jellyfin never holds up the page
  const sources = await Promise.race([outside().catch(() => []), new Promise((r) => { setTimeout(r, 1200, []).unref(); })]);
  return { extId: extId || null, id: own ? own.id : null, sources };
}

/* ---------- Year in review ---------- */

/** How many movies and shows got into Radarr and Sonarr because this person asked for them between two moments: here, on
 *  their Plex watchlist, or in Seerr, Pulsarr or Ombi. A title they asked for twice counts once, and one that was in the
 *  library before they asked doesn't count. */
export async function addedBy(u, from, to) {
  const errors = [];
  const got = new Set();
  const idx = await index();
  const inTime = (t) => t >= from && t < to;
  const db = store.get();
  const add = (type, extId) => got.add(`${type}:${extId}`);
  for (const r of db.requests) if (r.userId === u.id && r.status === 'approved' && r.note !== requests.SAVED && r.libraryId && inTime(r.decidedAt || r.createdAt)) add(r.type, r.extId);
  for (const x of db.added || []) if (x.u === u.id && inTime(x.at)) add(x.type, x.extId);
  const names = matchNames(u);
  const ps = await plexSource(u).catch(() => null);
  const mine = async (src, fn) => { try { return await fn(); } catch (err) { errors.push(SOURCE[src]); return []; } };
  const lists = await Promise.all([
    svc('seerr') ? mine('seerr', async () => (await seerr.requestsSince(from)).filter((x) => x.names.some((n) => names.includes(low(n))))) : [],
    svc('ombi') ? mine('ombi', async () => (await ombi.everything()).filter((x) => x.status === 'approved' && names.includes(low(x.who.name)))) : [],
    ps ? mine(ps.kind === 'owner' ? 'plex' : 'pulsarr', async () => (ps.kind === 'owner' ? await plexwatch.watchlist() : (await pulsarr.watchlist(ps.id)).filter((x) => x.status === 'approved'))) : [],
  ]);
  for (const it of lists.flat()) {
    const lib = inTime(it.createdAt) && libraryHit(idx, it);
    if (lib && lib.since >= it.createdAt - 24 * 3600e3) add(it.type, it.type === 'movie' ? lib.tmdbId : lib.tvdbId);
  }
  const count = (type) => [...got].filter((k) => k.startsWith(`${type}:`)).length;
  return { movies: count('movie'), shows: count('show'), errors };
}

/* ---------- Requests page (admins) ---------- */

/** Seerr and Pulsarr people, matched to SignalBox people by name or by their Plex link. */
async function whoFor(it) {
  const users = store.get().users;
  let u = null;
  if (it.who.pulsarrId) {
    for (const x of users) { const p = await plexSource(x).catch(() => null); if (p && p.kind === 'pulsarr' && p.id === it.who.pulsarrId) { u = x; break; } }
  }
  if (!u) u = users.find((x) => matchNames(x).includes(low(it.who.name))) || null;
  return u ? { id: u.id, name: u.displayName, color: u.color, avatar: avatarOf(u), avatarBg: avatarBgOf(u) } : { id: null, name: it.who.name || 'Someone', color: '#8798ad' };
}

const outside = cached(4000, async () => {
  const errors = [];
  const raw = [];
  await Promise.all([
    svc('seerr') ? seerr.requests().then((l) => raw.push(...l), (err) => errors.push(errLine('seerr', err))) : null,
    svc('pulsarr') ? pulsarr.requests().then((l) => raw.push(...l), (err) => errors.push(errLine('pulsarr', err))) : null,
    svc('ombi') ? ombi.requests().then((l) => raw.push(...l), (err) => errors.push(errLine('ombi', err))) : null,
  ]);
  const idx = await index();
  const items = [];
  for (const it of raw) items.push(await shape(idx, it, await whoFor(it)));
  return { items, errors };
});

/** Requests grouped into the lines of the Requests page: the same title, with the same answer to give or already given.
 *  A 4K copy is its own line, and so are different seasons waiting for an OK (one could be fine and the other not). */
function group(items) {
  const lines = new Map();
  for (const x of items) {
    const k = [x.status, key(x), x.is4k ? '4k' : ''].join('|');
    if (lines.has(k)) lines.get(k).push(x); else lines.set(k, [x]);
  }
  const which = (x) => [...x.seasons].sort((a, b) => a - b).join('+');
  return [...lines.values()].flatMap((list) => {
    const sets = list[0].status === 'pending' ? [...new Set(list.filter((x) => x.seasons).map(which))] : [];
    if (sets.length < 2) return [list];
    return sets.map((w, n) => list.filter((x) => (x.seasons ? which(x) === w : n === 0)));
  });
}

/** The same title asked for by several people, or in several apps, as one line: every source, every person, and each
 *  request behind it (members), so an answer reaches all of them. */
function combine(items) {
  return group(sortItems([...items])).map((list) => {
    const people = [];
    for (const x of list) if (x.who && !people.some((p) => (p.id || x.who.id ? p.id === x.who.id : low(p.name) === low(x.who.name)))) people.push(x.who);
    const seasons = list.every((x) => x.seasons) ? [...new Set(list.flatMap((x) => x.seasons))].sort((a, b) => a - b) : null;
    const { seasons: _one, ...top } = list[0];
    return {
      ...top, ...(seasons ? { seasons } : {}), people, sources: [...new Set(list.map((x) => x.source || 'signalbox'))],
      createdAt: Math.min(...list.map((x) => x.createdAt)), error: (list.find((x) => x.error) || top).error,
      saved: list.every((x) => !x.synced && x.note === requests.SAVED),
      members: list.map((x) => ({ id: x.id, synced: !!x.synced, source: x.source || 'signalbox', sourceName: x.sourceName || 'SignalBox', who: x.who ? x.who.name : '', createdAt: x.createdAt, decideId: x.decideId || null, ...(x.retryId ? { retryId: x.retryId } : {}), decideSource: x.decideSource || x.source || null })),
    };
  });
}

const pendingLines = (own, ext) => group([...own, ...ext].filter((x) => x.status === 'pending')).length;

export async function everyone(u) {
  const base = await requests.list(u, true);
  const ext = svc('seerr') || svc('pulsarr') || svc('ombi') ? await outside() : { items: [], errors: [] };
  return { items: combine([...base.items, ...ext.items]), pending: pendingLines(base.items, ext.items), errors: ext.errors };
}

/** What's waiting for an OK in Seerr, Pulsarr and Ombi, for the notifications: [source, { name, items: [{ id, title, who }] }].
 *  One that doesn't answer is left out, so its requests don't look new when it's back. */
export async function waiting() {
  const from = [['seerr', seerr.requests], ['pulsarr', pulsarr.requests], ['ombi', ombi.requests]].filter(([id]) => svc(id));
  const lists = await Promise.allSettled(from.map(([, get]) => get()));
  return from.flatMap(([id], i) => (lists[i].status === 'fulfilled'
    ? [[id, { name: SOURCE[id], items: lists[i].value.filter((x) => x.status === 'pending').map((x) => ({ id: String(x.sourceId), title: x.title, who: x.who.name })) }]] : []));
}

/** Lines waiting for an OK, here and in Seerr/Pulsarr (for the badge). Never fails. */
export async function pendingCount() {
  const ext = svc('seerr') || svc('pulsarr') || svc('ombi') ? await outside().catch(() => ({ items: [] })) : { items: [] };
  return pendingLines(store.get().requests, ext.items);
}

export async function decide(source, id, what, note) {
  if (!isInt(id)) throw new UpstreamError('Bad request id', 400);
  if (source === 'seerr') {
    if (!svc('seerr')) throw new UpstreamError('Seerr isn\'t connected', 400);
    await (what === 'approve' ? seerr.approve(id) : seerr.decline(id));
  } else if (source === 'pulsarr') {
    if (!svc('pulsarr')) throw new UpstreamError('Pulsarr isn\'t connected', 400);
    await (what === 'approve' ? pulsarr.approve(id) : pulsarr.reject(id, note));
  } else if (source === 'ombi' || source === 'ombitv') {
    if (!svc('ombi')) throw new UpstreamError('Ombi isn\'t connected', 400);
    await ombi.decide(source === 'ombitv' ? 'tv' : 'movie', id, what, note);
  } else throw new UpstreamError('Unknown source', 404);
  outside.clear();
  arr.clearCaches();
  return { ok: true };
}

/** Has Seerr send a request that failed to Radarr or Sonarr again. */
export async function retry(id) {
  if (!svc('seerr')) throw new UpstreamError('Seerr isn\'t connected', 400);
  await seerr.retry(id);
  outside.clear();
  arr.clearCaches();
  return { ok: true };
}

/* ---------- Problems people reported in Seerr (admins) ---------- */

/** With who that is here, and the title's page in the library when it has one */
async function withPlace(idx, x) {
  const lib = libraryHit(idx, x);
  const base = lib ? `#/${x.type}/${lib.id}` : null;
  return { ...x, title: lib ? lib.title || x.title : x.title, poster: (lib && lib.poster) || x.poster, year: x.year || (lib && lib.year) || null, libraryId: lib ? lib.id : null, link: base && x.season ? `${base}/season/${x.season}` : base, who: await whoFor(x) };
}

export async function problems(which) {
  if (!svc('seerr')) return { connected: false, items: [], total: 0 };
  const [d, idx] = await Promise.all([seerr.issues(which === 'resolved' ? 'resolved' : 'open'), index()]);
  return { connected: true, items: await Promise.all(d.items.map((x) => withPlace(idx, x))), total: d.total };
}

const needSeerr = () => { if (!svc('seerr')) throw new UpstreamError('Seerr isn\'t connected', 400); };
export async function problem(id) {
  needSeerr();
  return withPlace(await index(), await seerr.issue(id));
}

/** An answer, marking it fixed or opening it again, or an answer and a mark in one go. */
export async function answerProblem(id, b) {
  needSeerr();
  const mark = b.open === true || b.open === false;
  if (b.message) await seerr.replyIssue(id, b.message);
  else if (!mark) throw new UpstreamError('Write something first', 400);
  if (mark) {
    await seerr.markIssue(id, b.open).catch((err) => { throw b.message ? new UpstreamError(`Your reply was sent, but it couldn't be marked: ${err.message}`, err.status || 502) : err; });
  }
  return problem(id);
}

export function clearCaches() {
  index.clear();
  outside.clear();
  pulsarr.clearCaches();
  seerr.clearCaches();
  ombi.clearCaches();
  plexwatch.clearCaches();
}
