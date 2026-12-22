// Someone from the cast: who they are and the movies and shows they're in, in your library or not.
//   The list comes from TMDB, through Seerr or with the optional key (Settings → Video playback).
//   With neither, Wikidata has it (no account needed): ids only, so Radarr and Sonarr fill in posters and ratings.
//   Wikidata leaves out smaller parts, so there your own movies are also checked against Radarr's cast lists.
// People go by their TMDB id everywhere, which is also what Radarr's cast lists use. The exception is a show's cast when
// it came from TVmaze (credits.js): "tvmaze-123" is matched to a TMDB id through Wikidata by name and birthday, and
// someone it can't match gets a page from what TVmaze itself knows.

import * as store from './store.js';
import { svc } from './services/catalog.js';
import * as seerr from './services/seerr.js';
import * as library from './library.js';
import { movieInfo, showInfo } from './discover.js';
import { tmdb } from './trailers.js';
import { tvmaze, tvmazeImage } from './credits.js';
import { cached, isInt, num, request, UpstreamError } from './util.js';

const DAY = 86400e3;
const MANY = { movie: 60, show: 40 }; // how much of someone's work the page lists, best known first
const LOOKUPS = { movie: 36, show: 18 }; // when each one has to be asked of Radarr or Sonarr
const LOOKUP_TIME = 8000;

const text = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = (s) => (/^\d{4}-\d\d-\d\d/.test(s || '') ? s.slice(0, 10) : '');
const art = (p, size) => (/^\/[\w.-]+$/.test(p || '') ? `https://image.tmdb.org/t/p/${size}${p}` : null);

/* ---------- TMDB, through Seerr or with a key ---------- */

const TALK = new Set([10763, 10767]); // news and talk shows: being a guest isn't a part
const AS_SELF = /^(him|her|them|my)?sel(f|ves)\b/i;

/** Seerr and TMDB say the same things in camelCase and snake_case. */
function fromTmdb({ person: p, credits }) {
  const byTitle = new Map();
  for (const c of (credits && credits.cast) || []) {
    const type = { movie: 'movie', tv: 'show' }[c.mediaType || c.media_type];
    if (!type || !isInt(c.id) || c.adult) continue;
    const role = text(c.character, 80);
    const guest = type === 'show' && (AS_SELF.test(role) || (c.genreIds || c.genre_ids || []).some((g) => TALK.has(g)));
    const key = `${type}:${c.id}`;
    const seen = byTitle.get(key);
    if (seen) { // the same title twice: two parts in it
      if (role && !seen.role.includes(role)) seen.role = [seen.role, role].filter(Boolean).join(' / ');
      seen.guest = seen.guest && guest;
      continue;
    }
    // Best known first. One episode of a big show counts for less than a lead in a small one.
    const share = type === 'show' ? Math.min(1, num(c.episodeCount || c.episode_count, 1) / 8) : 1;
    byTitle.set(key, {
      type, tmdbId: num(c.id), extId: type === 'movie' ? num(c.id) : num(c.mediaInfo && c.mediaInfo.tvdbId) || null,
      title: text((type === 'movie' ? c.title : c.name) || c.title || c.name, 200),
      year: num(String((type === 'movie' ? c.releaseDate || c.release_date : c.firstAirDate || c.first_air_date) || '').slice(0, 4)) || null,
      poster: art(c.posterPath || c.poster_path, 'w500'), role, guest,
      score: (num(c.voteCount || c.vote_count) + num(c.popularity) * 10) * share,
    });
  }
  return {
    name: text(p.name, 120), about: '', bio: String(p.biography || '').replace(/\r/g, '').trim().slice(0, 4000),
    born: day(p.birthday), died: day(p.deathday), place: text(p.placeOfBirth || p.place_of_birth, 120), photo: art(p.profilePath || p.profile_path, 'h632'),
    credits: [...byTitle.values()].filter((c) => c.title).sort((a, b) => b.score - a.score),
  };
}

/* ---------- Wikidata ---------- */

const wikidataUrl = () => process.env.SB_WIKIDATA_URL || 'https://query.wikidata.org/sparql';
async function sparql(query) {
  const d = await request(`${wikidataUrl()}?format=json&query=${encodeURIComponent(query)}`, { service: 'Wikidata', timeout: 8000, headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'SignalBox (self-hosted media app)' } });
  return ((d && d.results && d.results.bindings) || []).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value])));
}

/** P4985 TMDB person, P161 cast member, P4947 TMDB movie, P4835 TheTVDB series. Best known first: by how many Wikipedias have the title. */
async function fromWikidata(id) {
  const who = `?p wdt:P4985 "${num(id)}".`;
  const [people, works] = await Promise.all([
    sparql(`SELECT ?name ?about ?born ?died ?place WHERE { ${who} OPTIONAL { ?p wdt:P569 ?born } OPTIONAL { ?p wdt:P570 ?died } OPTIONAL { ?p wdt:P19 ?in } `
      + 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". ?p rdfs:label ?name. ?p schema:description ?about. ?in rdfs:label ?place. } } LIMIT 1'),
    sparql(`SELECT ?work (SAMPLE(?m) AS ?movie) (SAMPLE(?s) AS ?show) (MAX(?links) AS ?known) WHERE { ${who} ?work wdt:P161 ?p; wikibase:sitelinks ?links. `
      + 'OPTIONAL { ?work wdt:P4947 ?m } OPTIONAL { ?work wdt:P4835 ?s } FILTER(BOUND(?m) || BOUND(?s)) } GROUP BY ?work ORDER BY DESC(?known) LIMIT 200'),
  ]);
  const p = people[0] || {};
  const seen = new Set();
  const credits = [];
  for (const w of works) {
    const type = isInt(w.show) ? 'show' : 'movie';
    const extId = num(w[type]);
    if (!extId || seen.has(`${type}:${extId}`)) continue;
    seen.add(`${type}:${extId}`);
    credits.push({ type, extId, tmdbId: type === 'movie' ? extId : null, title: '', year: null, poster: null, role: '', guest: false, score: num(w.known) });
  }
  // Without an English name the label is just the item's number
  return { name: /^Q\d+$/.test(p.name || '') ? '' : text(p.name, 120), about: text(p.about, 200), bio: '', born: day(p.born), died: day(p.died), place: /^Q\d+$/.test(p.place || '') ? '' : text(p.place, 120), photo: null, credits };
}

/* ---------- Someone from a TVmaze cast list ---------- */

/** Their TMDB id, by name and birthday. A name alone isn't enough: two actors can share one. 0 when it can't be sure. */
async function tmdbPerson(name, born) {
  if (!name || !born) return 0;
  const q = JSON.stringify(name); // the same escapes work in SPARQL
  const rows = await sparql(`SELECT DISTINCT ?id ?born WHERE { VALUES ?name { ${q}@en ${q}@mul } ?p rdfs:label ?name; wdt:P4985 ?id; wdt:P569 ?born. } LIMIT 20`);
  const ids = [...new Set(rows.filter((r) => day(r.born) === born && isInt(r.id)).map((r) => num(r.id)))];
  return ids.length === 1 ? ids[0] : 0;
}

/** { tmdbId, photo } or { page }: what TVmaze knows, in the same shape as the lists above. Shows only: it has no movies. */
const fromTvmaze = cached(DAY, async (id) => {
  const p = await tvmaze(`/people/${id}`).catch((err) => { throw err.status === 404 ? new UpstreamError('Couldn\'t find that person', 404) : err; });
  const tmdbId = await tmdbPerson(text(p.name, 120), day(p.birthday)).catch(() => 0);
  if (tmdbId) return { tmdbId, photo: tvmazeImage(p) };
  const [cast, guest] = await Promise.all([
    tvmaze(`/people/${id}/castcredits?embed=show`),
    tvmaze(`/people/${id}/guestcastcredits?embed=episode`).catch(() => []),
  ]);
  const byShow = new Map();
  const put = (s, role) => {
    const extId = num(s && s.externals && s.externals.thetvdb);
    if (!extId) return;
    const seen = byShow.get(extId);
    if (seen) { if (role && !seen.role.includes(role)) seen.role = [seen.role, role].filter(Boolean).join(' / '); return; }
    byShow.set(extId, { type: 'show', extId, tmdbId: null, title: text(s.name, 200), year: num(String(s.premiered || '').slice(0, 4)) || null, poster: null, role, guest: false, score: num(s.weight) });
  };
  const roleOf = (c) => (c.self ? 'Self' : text(c._links && c._links.character && c._links.character.name, 80));
  for (const c of cast || []) put(c._embedded && c._embedded.show, roleOf(c));
  // Guest parts only come with a link to the show, so just the first few are looked up (TVmaze allows 20 calls in 10 seconds)
  const guestIn = new Map();
  for (const c of guest || []) {
    const e = c._embedded && c._embedded.episode;
    const s = /\/shows\/(\d+)$/.exec((e && e._links && e._links.show && e._links.show.href) || '');
    if (s && !guestIn.has(s[1])) guestIn.set(s[1], roleOf(c));
  }
  await Promise.all([...guestIn].slice(0, 8).map(async ([sid, role]) => put(await tvmaze(`/shows/${sid}`).catch(() => null), role)));
  return { page: {
    name: text(p.name, 120), about: '', bio: '', born: day(p.birthday), died: day(p.deathday), place: text(p.country && p.country.name, 120), photo: tvmazeImage(p),
    credits: [...byShow.values()].sort((a, b) => b.score - a.score), full: false,
  } };
});

/* ---------- Everything about one person, kept a day ---------- */

const known = cached(DAY, async (id) => {
  let error = null;
  for (const [ready, ask] of [[!!svc('seerr'), seerr.person], [tmdb.ready(), tmdb.person]]) {
    if (!ready) continue;
    try { return { ...fromTmdb(await ask(id)), full: true }; } catch (err) { error = error || err; }
  }
  try { return { ...await fromWikidata(id), full: false }; } catch (err) { throw error || err; }
});
/** A service or key was added or removed: ask again, whoever has the list now. */
export const clearCaches = () => { known.clear(); fromTvmaze.clear(); library.forgetCasts(); };

/** Radarr's or Sonarr's details for the first few (posters, and ratings for kids' limits), a few at a time.
 *  When it takes too long the rest are left out for now; what's been looked up is kept for next time. */
async function lookUp(list, type) {
  const todo = list.slice(0, LOOKUPS[type]);
  const out = [];
  let next = 0;
  let late = false;
  const worker = async () => {
    while (next < todo.length && !late) {
      const i = next++;
      const c = todo[i];
      const extId = c.extId || await tvdbOf(c.tmdbId).catch(() => 0);
      const x = extId ? await (type === 'movie' ? movieInfo : showInfo)(extId).catch(() => null) : null;
      if (x) out[i] = { ...c, extId, title: x.title, year: x.year, poster: x.poster || c.poster, rating: x.rating };
    }
  };
  let timer;
  await Promise.race([Promise.all(Array.from({ length: 6 }, worker)), new Promise((r) => { timer = setTimeout(r, LOOKUP_TIME); })]);
  clearTimeout(timer);
  late = true;
  return out.filter(Boolean);
}

/** A show's TheTVDB id from its TMDB id, which is all TMDB's lists have. Sonarr only knows TheTVDB's. */
export async function tvdbOf(tmdbId) {
  if (svc('seerr')) {
    const id = await seerr.tvdbOf(tmdbId).catch(() => 0);
    if (id) return id;
  }
  return tmdb.ready() ? tmdb.tvdbOf(tmdbId) : 0;
}

/** "May 2, 1984", or just the year: a list that only knows the year says January 1 */
const pretty = (d) => (d.endsWith('-01-01') ? d.slice(0, 4) : new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }));
/** The line under the name, the same on the web and on TVs (a Roku can't write out dates) */
function facts(p) {
  const age = (a, b) => num(b.slice(0, 4)) - num(a.slice(0, 4)) - (b.slice(5) < a.slice(5) ? 1 : 0);
  const sure = (d) => d && !d.endsWith('-01-01');
  const years = sure(p.born) && (!p.died || sure(p.died)) ? age(p.born, p.died || new Date().toISOString().slice(0, 10)) : null;
  return [
    p.about.replace(/\s*\([^)]*\)$/, ''),
    p.born ? `Born ${pretty(p.born)}${years != null && !p.died ? ` (${years})` : ''}` : '',
    p.died ? `Died ${pretty(p.died)}${years != null ? ` (${years})` : ''}` : '',
    p.place,
  ].filter(Boolean);
}

export async function person(user, id) {
  const maze = /^tvmaze-(\d{1,10})$/.exec(id);
  if (!maze && (!isInt(id) || !num(id))) throw new UpstreamError('Bad id', 400);
  const match = maze ? await fromTvmaze(num(maze[1])) : null;
  const pid = match ? match.tmdbId || 0 : num(id); // 0: only TVmaze knows them
  const outside = !svc('seerr') && !tmdb.ready();
  const [found, movies, shows, early] = await Promise.all([
    pid ? known(pid).catch((err) => ({ err })) : match.page,
    svc('radarr') ? library.allMovies().catch(() => []) : [],
    svc('sonarr') ? library.allShows().catch(() => []) : [],
    outside && pid ? library.castIndex(pid) : null,
  ]);
  const failed = found.err;
  const p = failed ? { name: '', about: '', bio: '', born: '', died: '', place: '', photo: null, credits: [], full: false } : found;
  // Your own movies' cast lists fill the gaps when the list isn't TMDB's own
  const own = p.full || !pid ? { movies: [] } : early || await library.castIndex(pid);
  const name = p.name || own.name || '';
  if (!name && !p.credits.length && !own.movies.length) throw failed || new UpstreamError('Couldn\'t find that person', 404);

  const lib = {
    movie: new Map(movies.filter((m) => m.tmdbId).map((m) => [m.tmdbId, m])),
    show: new Map(shows.flatMap((s) => [[`tvdb:${s.tvdbId}`, s], ...(s.tmdbId ? [[`tmdb:${s.tmdbId}`, s]] : [])])),
  };
  // An older Sonarr doesn't know TMDB's ids: there a show goes by its name and year
  const named = (c) => shows.find((s) => !s.tmdbId && c.title && s.title.toLowerCase() === c.title.toLowerCase() && s.year === c.year);
  const mine = (c) => (c.type === 'movie' ? lib.movie.get(c.tmdbId) : lib.show.get(`tvdb:${c.extId}`) || lib.show.get(`tmdb:${c.tmdbId}`) || named(c));
  const asked = new Set(store.get().requests.filter((r) => r.userId === user.id && r.status !== 'denied').map((r) => `${r.type}:${r.extId}`));
  const roles = new Map(own.movies.map((m) => [m.id, m.role]));
  const shape = (c, x) => ({
    type: c.type, title: x ? x.title : c.title, year: x ? x.year : c.year, poster: (x && x.poster) || c.poster, role: c.role || (x && c.type === 'movie' && roles.get(x.id)) || '',
    extId: x ? (c.type === 'movie' ? x.tmdbId : x.tvdbId) : c.extId || `tmdb-${c.tmdbId}`,
    libraryId: x ? x.id : null, hasFile: !!x && (c.type === 'movie' ? !!x.hasFile : x.episodesOnDisk > 0),
    listed: asked.has(`${c.type}:${x ? (c.type === 'movie' ? x.tmdbId : x.tvdbId) : c.extId}`),
  });

  const credits = [...p.credits];
  const listed = new Set(credits.map(mine).filter(Boolean));
  for (const m of own.movies) {
    const x = movies.find((y) => y.id === m.id);
    if (x && !listed.has(x)) credits.push({ type: 'movie', extId: x.tmdbId, tmdbId: x.tmdbId, role: m.role, score: 0 });
  }
  const inLibrary = [];
  const others = { movie: [], show: [] };
  for (const c of credits) {
    const x = mine(c);
    if (x) { if (library.ratingOk(user, x.rating)) inLibrary.push(shape(c, x)); }
    // Without Radarr or Sonarr there's no page to open for something you don't have
    else if (!c.guest && svc(c.type === 'movie' ? 'radarr' : 'sonarr')) others[c.type].push(c);
  }
  // TMDB's list has titles and posters already, but no ratings, and someone with a limit only gets what's known to be fine
  const limited = library.limitAge(user) != null;
  const rest = async (type) => (p.full && !limited ? others[type].filter((c) => c.poster || c.score > 0).slice(0, MANY[type]) : (await lookUp(others[type], type)).filter((c) => library.ratingOk(user, c.rating))).map((c) => shape(c, null));
  const [m, s] = await Promise.all([rest('movie'), rest('show')]);
  const has = (x) => x.hasFile;
  // Tracked but not downloaded: with the rest, marked
  return {
    id: pid || id, name: name || 'Unknown', photo: p.photo || own.photo || (match && match.photo) || null, facts: facts(p), bio: p.bio,
    library: inLibrary.filter(has),
    movies: [...inLibrary.filter((x) => !has(x) && x.type === 'movie'), ...m],
    shows: [...inLibrary.filter((x) => !has(x) && x.type === 'show'), ...s],
    note: failed ? `Only your own library is shown: ${failed.message}.` : '',
  };
}
