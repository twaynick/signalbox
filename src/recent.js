// Recently added on the dashboard: what's new in Radarr, Sonarr, Plex, Jellyfin, Emby and Kodi, each title once.
// The same title can be spelled differently from one service to the next, so titles are matched by their TMDB, TVDB
// and IMDb ids first, and by name and year only when there's no id to go by.

import { svc } from './services/catalog.js';
import { client } from './services/arr.js';
import { recentItems } from './services/media.js';
import { allMovies, allShows } from './library.js';
import { cached, num } from './util.js';

const HOUR = 3600e3;
const TOGETHER = 14 * 24 * HOUR; // seasons that came this long before the newest one aren't "just added" with it

/** A title and year to compare: "The Office (US)" and "Office US" are the same, and "Doctor Who (2005)" is from 2005. */
export function nameOf(title, year) {
  const raw = String(title || '').trim();
  const end = /^(.+?)\s*\(((?:19|20)\d\d)\)$/.exec(raw);
  const low = (end ? end[1] : raw).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/^(the|a|an)\s+/, '');
  return { name: low.replace(/[^\p{L}\p{N}]+/gu, '') || low, year: num(year) || (end ? Number(end[2]) : null) };
}

const IDS = ['tmdb', 'tvdb', 'imdb'];
/** true: they share an id. false: their ids say they're different. null: no id in common to tell by. */
function byIds(a, b) {
  let told = null;
  for (const k of IDS) {
    if (!a[k] || !b[k]) continue;
    if (String(a[k]) === String(b[k])) return true;
    told = false;
  }
  return told;
}
/** Services can be a year apart on the same title (a festival, or another country's release). */
const byName = (a, b) => !!a.name && a.name === b.name && (!a.year || !b.year || Math.abs(a.year - b.year) <= 1);

/** The one in `list` that this is, or null. With two that fit by name, only the exact year decides. */
function find(list, x) {
  const hit = list.find((y) => byIds(x.ids, y.ids) === true);
  if (hit) return hit;
  const near = list.filter((y) => byIds(x.ids, y.ids) === null && byName(x, y));
  return near.find((y) => x.year && y.year === x.year) || (near.length === 1 ? near[0] : null);
}

/** Items from every source, newest first, with each title once. `lib` is what Radarr and Sonarr have: { movie: [], show: [] }. */
export function merge(items, lib = { movie: [], show: [] }) {
  const shelf = Object.fromEntries(['movie', 'show'].map((kind) => [kind, (lib[kind] || []).map((x) => ({
    ...nameOf(x.title, x.year), x, ids: { tmdb: x.tmdbId, tvdb: x.tvdbId, imdb: x.imdbId },
  }))]));
  const groups = [];
  const known = [];
  for (const it of items) {
    if (!it.title) continue;
    const me = { ...it, ...nameOf(it.title, it.year), ids: { ...it.ids } };
    const own = it.libraryId ? shelf[it.kind].find((y) => y.x.id === it.libraryId) : find(shelf[it.kind], me);
    if (own) Object.assign(me, { own: own.x, ids: own.ids, name: own.name, year: own.year || me.year });
    known.push(me);
  }
  // The ones with ids first, so one without them has something to be matched to
  known.sort((a, b) => IDS.filter((k) => b.ids[k]).length - IDS.filter((k) => a.ids[k]).length || b.addedAt - a.addedAt);
  for (const me of known) {
    const g = find(groups.filter((y) => y.kind === me.kind), me);
    if (g) {
      g.all.push(me);
      for (const k of IDS) g.ids[k] ||= me.ids[k];
      g.year ||= me.year;
    } else groups.push({ kind: me.kind, name: me.name, year: me.year, ids: { ...me.ids }, all: [me] });
  }
  return groups.map((g) => {
    const all = g.all.sort((a, b) => b.addedAt - a.addedAt);
    const own = (all.find((x) => x.own) || {}).own;
    const addedAt = all[0].addedAt;
    const seasons = [...new Set(all.filter((x) => x.season != null && x.addedAt >= addedAt - TOGETHER).map((x) => x.season))].sort((x, y) => x - y);
    const year = (own && own.year) || g.year || null;
    return {
      kind: g.kind, title: own ? own.title : all[0].title, year: g.kind === 'movie' ? year : null, addedAt,
      poster: (all.find((x) => x.poster) || {}).poster || (own && own.poster) || null,
      detail: g.kind === 'movie' ? String(year || '') : seasons.length === 1 ? (seasons[0] ? `Season ${seasons[0]}` : 'Specials') : seasons.length ? `${seasons.length} seasons` : 'New episodes',
      link: own ? `#/${g.kind}/${own.id}` : null,
    };
  }).sort((a, b) => b.addedAt - a.addedAt);
}

/** What Radarr or Sonarr put in the library lately, from its history. A better copy of something you had already isn't new. */
export function imports(kind, records) {
  const of = (r) => (kind === 'movie' ? r.movieId : r.episodeId);
  const at = (r) => Date.parse(r.date) || 0;
  const swaps = records.filter((r) => /^(movie|episode)FileDeleted$/i.test(r.eventType || '') && /^upgrade$/i.test((r.data && (r.data.reason || r.data.Reason)) || ''));
  return records.filter((r) => /^downloadFolderImported$/i.test(r.eventType || ''))
    // The old file goes first, and copying the new one over can take a while
    .filter((r) => !swaps.some((s) => of(s) === of(r) && at(r) >= at(s) - 60000 && at(r) - at(s) < 2 * HOUR))
    .map((r) => ({ libraryId: kind === 'movie' ? r.movieId : r.seriesId, season: kind === 'show' && r.episode ? num(r.episode.seasonNumber) : null, addedAt: at(r) }));
}

async function fromArr(kind, list, alone) {
  const params = { page: '1', pageSize: '250', sortKey: 'date', sortDirection: 'descending', ...(kind === 'show' ? { includeEpisode: 'true' } : {}) };
  const d = await client(kind).call('/history', { params, timeout: 15000 });
  const byId = new Map(list.map((x) => [x.id, x]));
  const records = (d && d.records) || [];
  const here = (x, season) => (kind === 'movie' ? x.hasFile : x.episodesOnDisk > 0 && (!season || x.seasons.includes(season)));
  const out = imports(kind, records).filter((r) => byId.has(r.libraryId) && here(byId.get(r.libraryId), r.season))
    .map((r) => { const x = byId.get(r.libraryId); return { ...r, kind, title: x.title, year: x.year }; });
  // Files put in the folder by hand aren't in the history. A media server knows when those came; without one, go by the
  // file's date (movies) or when the show was added.
  if (alone) {
    const seen = new Set(records.map((r) => (kind === 'movie' ? r.movieId : r.seriesId)));
    for (const x of list) {
      if (seen.has(x.id) || !here(x)) continue;
      const addedAt = kind === 'movie' ? x.added : x.since;
      if (addedAt) for (const season of kind === 'show' && x.seasons.length ? x.seasons : [null]) out.push({ libraryId: x.id, kind, title: x.title, year: x.year, season, addedAt });
    }
  }
  return out;
}

const load = cached(60000, async () => {
  const [radarr, sonarr] = [svc('radarr'), svc('sonarr')];
  const servers = ['plex', 'jellyfin', 'emby', 'kodi'].some((id) => svc(id));
  if (!radarr && !sonarr && !servers) return { configured: false, items: [] };
  const errors = [];
  const or = (fallback) => (err) => { errors.push(err.message); return fallback; };
  const [theirs, movie, show] = await Promise.all([
    servers ? recentItems().catch(or({ items: [], errors: [] })) : { items: [], errors: [] },
    radarr ? allMovies().catch(or([])) : [],
    sonarr ? allShows().catch(or([])) : [],
  ]);
  const [m, s] = await Promise.all([
    radarr && movie.length ? fromArr('movie', movie, !servers).catch(or([])) : [],
    sonarr && show.length ? fromArr('show', show, !servers).catch(or([])) : [],
  ]);
  return { configured: true, errors: [...new Set([...errors, ...theirs.errors])], items: merge([...m, ...s, ...theirs.items], { movie, show }).slice(0, 20) };
});
export const recentlyAdded = () => load();
export const clearCaches = () => load.clear();
