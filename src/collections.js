// Collections: movies that belong together, like every film in a series. TMDB says which ones do, and Radarr
// passes it on, so there's nothing to set up. Radarr also knows the ones you don't have yet.

import * as store from './store.js';
import * as library from './library.js';
import { client, picture, poster } from './services/arr.js';
import { svc } from './services/catalog.js';
import { cached, isInt, num, UpstreamError } from './util.js';

/** Every collection Radarr knows, by TMDB id. Radarr before 4.2 has no such list: then it's only what's in the library. */
const known = cached(10 * 60000, async () => {
  const list = (await client('movie').call('/collection', { timeout: 30000 })) || [];
  return new Map(list.filter((c) => num(c.tmdbId)).map((c) => [num(c.tmdbId), {
    title: String(c.title || ''), overview: String(c.overview || '').replace(/\s+/g, ' ').trim().slice(0, 1000),
    poster: poster(c), fanart: picture(c.images, 'fanart', 'w1280'),
    movies: (c.movies || []).filter((m) => num(m.tmdbId) && !m.isExcluded).map((m) => ({ tmdbId: num(m.tmdbId), title: String(m.title || ''), year: num(m.year) || null, runtime: num(m.runtime), poster: poster(m) })),
  }]));
});
const details = async () => { try { return await known(); } catch { return new Map(); } };
/** Radarr was connected, changed or removed */
export const clearCaches = () => known.clear();

const sortName = (t) => t.toLowerCase().replace(/^(the|a|an)\s+/, '');
const nameOf = (mine, info) => (info && info.title) || (mine[0] && mine[0].collectionName) || 'Collection';
/** The order they came out in */
const byRelease = (a, b) => (a.year || 9999) - (b.year || 9999) || (a.released === b.released ? 0 : (a.released || Infinity) - (b.released || Infinity)) || a.title.localeCompare(b.title);

/** This person's movies on disk, by collection */
async function groups(user) {
  const by = new Map();
  if (!svc('radarr')) return by;
  for (const m of await library.allMovies()) {
    if (!isInt(m.collection) || !m.hasFile || !library.ratingOk(user, m.rating)) continue;
    const id = Number(m.collection);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(m);
  }
  for (const list of by.values()) list.sort(byRelease);
  return by;
}

/** Collections with two or more movies to watch, A to Z. (One movie on its own still shows its collection on its page.) */
export async function list(user) {
  if (!svc('radarr')) return { configured: false, items: [] };
  const [by, info] = await Promise.all([groups(user), details()]);
  const prog = library.progressMap(user);
  const items = [...by].filter(([, l]) => l.length > 1).map(([id, l]) => {
    const c = info.get(id);
    const years = [l[0].year, l[l.length - 1].year].filter(Boolean);
    return {
      kind: 'collection', id, title: nameOf(l, c), count: l.length, poster: (c && c.poster) || l[0].poster, fanart: (c && c.fanart) || (l.find((m) => m.fanart) || {}).fanart || null,
      years: years[0] === years[1] ? String(years[0] || '') : years.join('–'),
      watched: l.filter((m) => (library.progressOf(prog, `movie:${m.id}`) || {}).done).length,
    };
  }).sort((a, b) => sortName(a.title).localeCompare(sortName(b.title)));
  return { configured: true, items };
}

/** One collection: every movie in it in the order they came out, the ones that aren't here yet included. */
export async function one(user, id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  if (!svc('radarr')) throw new UpstreamError('Radarr isn\'t connected', 409);
  const [by, info, all] = await Promise.all([groups(user), details(), library.allMovies()]);
  const mine = by.get(Number(id)) || [];
  if (!mine.length) throw new UpstreamError('None of the movies in that collection are here', 404);
  const c = info.get(Number(id));
  const prog = library.progressMap(user);
  const asked = new Set(store.get().requests.filter((r) => r.userId === user.id && r.status !== 'denied' && r.type === 'movie').map((r) => Number(r.extId)));
  const have = new Set(mine.map((m) => m.id));
  const shape = (m, lib) => ({
    kind: 'movie', type: 'movie', id: lib ? lib.id : null, libraryId: lib ? lib.id : null, extId: m.tmdbId, title: m.title, year: m.year, runtime: m.runtime, poster: m.poster || (lib && lib.poster) || null, still: (lib && lib.fanart) || null,
    hasFile: !!lib && have.has(lib.id), listed: asked.has(m.tmdbId), progress: lib ? library.progressOf(prog, `movie:${lib.id}`) : null,
  });
  // Someone with a rating limit only sees what's known to be fine, and Radarr doesn't say for movies you don't have
  const rest = library.limitAge(user) != null ? [] : [
    ...all.filter((m) => Number(m.collection) === Number(id) && !have.has(m.id)).map((m) => [m, m]),
    ...((c && c.movies) || []).filter((m) => !all.some((x) => x.tmdbId === m.tmdbId)).map((m) => [m, null]),
  ];
  return {
    id: Number(id), title: nameOf(mine, c), overview: (c && c.overview) || '', poster: (c && c.poster) || mine[0].poster, fanart: (c && c.fanart) || (mine.find((m) => m.fanart) || {}).fanart || null,
    count: mine.length, minutes: mine.reduce((a, m) => a + (m.runtime || 0), 0),
    items: [...mine.map((m) => [m, m]), ...rest].sort(([a], [b]) => byRelease(a, b)).map(([m, lib]) => shape(m, lib)),
  };
}

/** The collection a movie is in, for the row on its page. null when it's in none, or is the only one in it. */
export async function ofMovie(user, id) {
  const m = (await library.allMovies()).find((x) => x.id === Number(id));
  if (!m || !isInt(m.collection) || !m.hasFile || !library.ratingOk(user, m.rating)) return null;
  const c = await one(user, m.collection);
  return c.items.length > 1 ? c : null;
}
