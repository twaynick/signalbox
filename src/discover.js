// Trending: popular movies and shows, whether or not they're in the library.
//   Movies: Radarr's own Discover list (TMDB's trending and popular movies). It needs nothing extra.
//   Shows:  Sonarr has no such list, so the first of these that answers: Seerr, TMDB itself (with the optional key
//           from Settings → Video playback), or TVmaze, which needs no account (popular shows airing this week).
// Movies fall back to Seerr or TMDB when Radarr is too old to know what's trending.
// The list is made in the background and kept for hours; pages get what's ready and never wait long for it.

import * as store from './store.js';
import { svc } from './services/catalog.js';
import { client, picture, poster, showShape, movieShape } from './services/arr.js';
import * as seerr from './services/seerr.js';
import * as library from './library.js';
import { tmdb } from './trailers.js';
import * as requests from './requests.js';
import { tvdbOf, clearCaches as forgetPeople } from './people.js';
import { showCast, clearCaches as forgetCredits } from './credits.js';
import { cached, isInt, num, request, UpstreamError } from './util.js';

const KEEP = 6 * 3600e3; // how long a list is good for
const RETRY = 10 * 60e3; // when a source didn't answer
const MANY = 24; // of each kind
const DAY = 86400e3;

export const enabled = () => store.get().requestSettings.discover !== false;

/* ---------- Movies ---------- */

async function moviesFromRadarr() {
  const list = (await client('movie').call('/importlist/movie', { timeout: 30000, params: { includeTrending: 'true', includePopular: 'true', includeRecommendations: 'false' } })) || [];
  // Titles from the admin's own import lists come along too: only what's really trending or popular counts,
  // and nothing the admin told Radarr never to add
  const ok = list.filter((m) => !m.isExcluded && num(m.tmdbId));
  const pick = [...ok.filter((m) => m.isTrending), ...ok.filter((m) => m.isPopular && !m.isTrending)].slice(0, MANY);
  return pick.map((m) => ({ ...movieShape(m), libraryId: null, hasFile: false, fanart: picture(m.images, 'fanart', 'w1280') }));
}

/** Seerr and TMDB only give an id, so Radarr fills in the rest (its rating is what kids' limits go by). */
export const movieInfo = cached(DAY, async (tmdbId) => {
  const m = ((await client('movie').call('/movie/lookup', { params: { term: `tmdb:${tmdbId}` } })) || [])[0];
  return m ? { ...movieShape(m), libraryId: null, hasFile: false, fanart: picture(m.images, 'fanart', 'w1280') } : null;
});

/* ---------- Shows ---------- */

const tvmazeBase = () => (process.env.SB_TVMAZE_URL || 'https://api.tvmaze.com').replace(/\/+$/, '');

/** What aired or came out this week, most popular first. Daily shows, news, sports and the like are left out. */
async function showsFromTvmaze() {
  const day = (n) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
  const country = /^[A-Z]{2}$/.test(process.env.SB_DISCOVER_COUNTRY || '') ? process.env.SB_DISCOVER_COUNTRY : 'US';
  const seen = new Map();
  let answered = 0;
  let error = null;
  // One at a time: TVmaze allows 20 calls in 10 seconds
  for (let i = 0; i < 7; i++) {
    for (const path of [`/schedule?country=${country}&date=${day(i)}`, `/schedule/web?date=${day(i)}`]) {
      const list = await request(`${tvmazeBase()}${path}`, { service: 'TVmaze' }).catch((err) => { error = err; return null; });
      if (!Array.isArray(list)) continue;
      answered++;
      for (const e of list) {
        const s = e.show || (e._embedded && e._embedded.show);
        if (s && !seen.has(s.id)) seen.set(s.id, s);
      }
    }
  }
  if (!answered) throw error;
  const weight = (s) => num(s.weight);
  return [...seen.values()]
    .filter((s) => num(s.externals && s.externals.thetvdb) && ((s.schedule && s.schedule.days) || []).length < 4
      && (['Scripted', 'Animation'].includes(s.type) || (['Reality', 'Documentary'].includes(s.type) && weight(s) >= 100)))
    .sort((a, b) => weight(b) - weight(a) || num(b.rating && b.rating.average) - num(a.rating && a.rating.average))
    .map((s) => num(s.externals.thetvdb));
}

export const showInfo = cached(DAY, async (tvdbId) => {
  const s = ((await client('show').call('/series/lookup', { params: { term: `tvdb:${tvdbId}` } })) || [])[0];
  return s && num(s.tvdbId) ? { ...showShape(s), libraryId: null, fanart: picture(s.images, 'fanart', 'w1280'), poster: poster(s) } : null;
});

/** Full details for a list of ids, a few at a time; ones that can't be looked up (or added) are skipped. */
async function fill(ids, info) {
  const out = [];
  for (let i = 0; i < ids.length && out.length < MANY; i += 4) {
    const got = await Promise.all(ids.slice(i, i + 4).map((id) => info(id).catch(() => null)));
    out.push(...got.filter(Boolean));
  }
  return out.slice(0, MANY);
}

/** The first source with something to say wins. Throws only when every one of them failed. */
async function firstOf(sources) {
  let error = null;
  for (const [name, fn] of sources) {
    try {
      const items = await fn();
      if (items.length) return { source: name, items };
    } catch (err) { error = error || err; }
  }
  if (error) throw error;
  return { source: null, items: [] };
}

const make = {
  movie: () => (svc('radarr') ? firstOf([
    ['radarr', moviesFromRadarr],
    ...(svc('seerr') ? [['seerr', async () => fill(await seerr.trending('movie'), movieInfo)]] : []),
    ...(tmdb.ready() ? [['tmdb', async () => fill(await tmdb.trending('movie'), movieInfo)]] : []),
  ]) : { source: null, items: [] }),
  show: () => (svc('sonarr') ? firstOf([
    ...(svc('seerr') ? [['seerr', async () => fill(await seerr.trending('show'), showInfo)]] : []),
    ...(tmdb.ready() ? [['tmdb', async () => fill(await tmdb.trending('show'), showInfo)]] : []),
    ['tvmaze', async () => fill(await showsFromTvmaze(), showInfo)],
  ]) : { source: null, items: [] }),
};

/* ---------- Kept in memory, made again in the background ---------- */

const fresh = () => ({ movie: { at: 0, items: [], source: null, busy: null }, show: { at: 0, items: [], source: null, busy: null } });
let lists = fresh();
/** A service was connected, changed or removed: start over with what's connected now. */
export const clearCaches = () => { lists = fresh(); movieInfo.clear(); showInfo.clear(); forgetPeople(); forgetCredits(); };

function update(kind) {
  const l = lists[kind];
  if (l.busy || Date.now() < l.at) return l.busy;
  l.busy = Promise.resolve().then(make[kind]).then((r) => {
    Object.assign(l, { ...r, error: '', at: Date.now() + KEEP });
  }, (err) => {
    // Keep showing the last good list
    Object.assign(l, { error: err.message, at: Date.now() + RETRY });
  }).finally(() => { l.busy = null; });
  return l.busy;
}

/** What this person sees: movies and shows taking turns, each with where it stands (in the library, on their list, or neither).
 *  Waits up to `wait` ms for a list that isn't ready; `loading` says it's still on its way. */
export async function forUser(user, { wait = 2500, limit = 40 } = {}) {
  if (!enabled()) return { items: [], off: true };
  const mine = lists;
  const busy = [update('movie'), update('show')].filter(Boolean);
  // Only an empty list is worth waiting for; an old one is shown while its replacement is made
  if (busy.length && (!mine.movie.items.length || !mine.show.items.length)) {
    await Promise.race([Promise.all(busy), new Promise((r) => { setTimeout(r, wait).unref?.(); })]);
  }
  const [movies, shows] = await Promise.all([
    svc('radarr') ? library.allMovies().catch(() => []) : [],
    svc('sonarr') ? library.allShows().catch(() => []) : [],
  ]);
  const have = { movie: new Map(movies.map((m) => [m.tmdbId, m])), show: new Map(shows.map((s) => [s.tvdbId, s])) };
  const asked = new Set(store.get().requests.filter((r) => r.userId === user.id && r.status !== 'denied').map((r) => `${r.type}:${r.extId}`));
  const shape = (x) => {
    const lib = have[x.type].get(x.extId);
    const hasFile = !!lib && (x.type === 'movie' ? !!lib.hasFile : lib.episodesOnDisk > 0);
    return { ...x, rating: x.rating || (lib && lib.rating) || '', libraryId: lib ? lib.id : null, hasFile, listed: asked.has(`${x.type}:${x.extId}`) };
  };
  const by = (kind) => mine[kind].items.map(shape).filter((x) => library.ratingOk(user, x.rating));
  const a = by('movie');
  const b = by('show');
  const items = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) items.push(...[a[i], b[i]].filter(Boolean));
  return {
    items: items.slice(0, limit), sources: { movie: mine.movie.source, show: mine.show.source },
    loading: !!(mine.movie.busy || mine.show.busy),
    error: items.length ? '' : mine.movie.error || mine.show.error || '',
  };
}

/* ---------- The page for a title that isn't in the library ---------- */

/** What Radarr or Sonarr knows about a title they don't have, in the shape of the library's movie and show pages */
const lookup = cached(3600e3, async (kind, extId) => {
  const m = ((await client(kind).call(kind === 'movie' ? '/movie/lookup' : '/series/lookup', { params: { term: `${kind === 'movie' ? 'tmdb' : 'tvdb'}:${extId}` } })) || [])[0];
  const x = m && (kind === 'movie' ? movieShape(m) : showShape(m));
  if (!x || x.extId !== extId) throw new UpstreamError('Couldn\'t find that title', 404);
  return { ...x, fanart: picture(m.images, 'fanart', 'w1280'), runtime: num(m.runtime), genres: (m.genres || []).slice(0, 3), allGenres: m.genres || [], collection: (m.collection && (m.collection.tmdbId || m.collection.title)) || null };
});

/** A movie's cast comes from TMDB, through Seerr or the optional key; without either the page just has no cast.
 *  A show's can also come from TVmaze (credits.js). */
const cast = cached(DAY, async (kind, tmdbId) => {
  if (svc('seerr')) {
    const list = await seerr.cast(kind, tmdbId).catch(() => []);
    if (list.length) return list;
  }
  return tmdb.ready() ? tmdb.cast(kind, tmdbId) : [];
});

/** `id` is what Radarr or Sonarr goes by, or "tmdb-123" for a show that's only known by its TMDB id (from someone's page). */
export async function title(user, kind, id) {
  const byTmdb = kind === 'show' && /^tmdb-(\d{1,10})$/.exec(id);
  if (!byTmdb && !isInt(id)) throw new UpstreamError('Bad id', 400);
  if (!svc(kind === 'movie' ? 'radarr' : 'sonarr')) throw new UpstreamError(`${kind === 'movie' ? 'Radarr' : 'Sonarr'} isn't connected`, 400);
  const extId = byTmdb ? await tvdbOf(Number(byTmdb[1])) : Number(id);
  if (!extId) throw new UpstreamError('This show isn\'t on TheTVDB, which Sonarr needs to add it', 404);
  const list = await (kind === 'movie' ? library.allMovies() : library.allShows()).catch(() => []);
  const lib = list.find((x) => (kind === 'movie' ? x.tmdbId : x.tvdbId) === extId);
  const x = await lookup(kind, extId);
  const rating = x.rating || (lib && lib.rating) || '';
  if (!library.ratingOk(user, rating)) throw new UpstreamError('That one isn\'t available on this profile', 403);
  const mine = store.get().requests.find((r) => r.userId === user.id && r.type === kind && r.extId === extId && r.status !== 'denied');
  const [people, like, progress] = await Promise.all([
    kind === 'movie' ? cast(kind, extId).catch(() => []) : showCast(x.tmdbId || null, extId).then((r) => r.cast, () => []),
    library.likeThis(user, kind, x).catch(() => ({ items: [] })),
    mine ? requests.progressOf(mine) : null,
  ]);
  const { allGenres, collection, ...page } = x;
  void allGenres; void collection;
  return {
    ...page, kind, rating, libraryId: lib ? lib.id : null, hasFile: !!lib && (kind === 'movie' ? !!lib.hasFile : lib.episodesOnDisk > 0),
    cast: people, similar: like.items, listed: !!mine, progress: progress ? { state: progress.state, label: progress.label, why: progress.why, pct: progress.pct } : null,
  };
}
