// Your library, as Radarr and Sonarr know it: movies and shows that have files, their episodes,
// where each file lives on disk, and whether a browser can play it as-is.

import { realpath, stat } from 'node:fs/promises';
import { extname, sep } from 'node:path';
import * as store from './store.js';
import * as categories from './categories.js';
import * as ratings from './ratings.js';
import { client, poster, picture, clearCaches as arrClear, matchScore, rank } from './services/arr.js';
import { svc } from './services/catalog.js';
import { movieTrailer } from './trailerpicks.js';
import { cached, isInt, num, UpstreamError } from './util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); seriesIds.clear(); };

const fanart = (item) => picture(item.images, 'fanart', 'w1280');
const blurb = (s, n = 600) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/* ---------- Can a browser play this file as it is? ---------- */

const VIDEO = { x264: 'h264', h264: 'h264', avc: 'h264', x265: 'hevc', h265: 'hevc', hevc: 'hevc', vp9: 'vp9', av1: 'av1', vp8: 'vp8', mpeg4: 'mpeg4', xvid: 'mpeg4', divx: 'mpeg4', mpeg2: 'mpeg2', mpeg2video: 'mpeg2', vc1: 'vc1', wmv: 'vc1' };
const AUDIO_NAME = (a) => {
  const x = String(a || '').toLowerCase().replace(/[\s-]/g, '');
  if (!x) return '';
  if (x.startsWith('aac')) return 'aac';
  if (x === 'eac3' || x === 'ddp' || x.includes('eac3') || x.includes('dd+')) return 'eac3';
  if (x === 'ac3' || x === 'dd') return 'ac3';
  if (x.startsWith('dts')) return 'dts';
  if (x.includes('truehd')) return 'truehd';
  if (x.includes('opus')) return 'opus';
  if (x.includes('flac')) return 'flac';
  if (x.includes('mp3') || x === 'mpeg') return 'mp3';
  if (x.includes('vorbis')) return 'vorbis';
  if (x.includes('pcm')) return 'pcm';
  return x;
};
const PRETTY = { h264: 'H.264', hevc: 'HEVC (H.265)', vp9: 'VP9', av1: 'AV1', vp8: 'VP8', mpeg4: 'MPEG-4 (XviD/DivX)', mpeg2: 'MPEG-2', vc1: 'VC-1', aac: 'AAC', eac3: 'Dolby Digital Plus', ac3: 'Dolby Digital', dts: 'DTS', truehd: 'Dolby TrueHD', opus: 'Opus', flac: 'FLAC', mp3: 'MP3', vorbis: 'Vorbis', pcm: 'PCM' };
const CONTAINERS = { '.mp4': 'mp4', '.m4v': 'mp4', '.mov': 'mov', '.mkv': 'mkv', '.webm': 'webm', '.avi': 'avi', '.ts': 'ts', '.m2ts': 'ts', '.wmv': 'wmv', '.mpg': 'mpeg', '.mpeg': 'mpeg' };
export const VIDEO_EXTS = new Set(Object.keys(CONTAINERS));

/**
 * What the file is made of and whether it plays straight in a browser.
 * direct: 'yes' (every modern browser), 'maybe' (some browsers/devices — the page asks its own browser), or 'no'.
 */
export function playability(path, mi = {}) {
  const container = CONTAINERS[extname(String(path || '')).toLowerCase()] || 'unknown';
  const vRaw = String(mi.videoCodec || '').toLowerCase().replace(/[\s.-]/g, '');
  const video = VIDEO[vRaw] || vRaw || '';
  const audio = AUDIO_NAME(mi.audioCodec);
  const hdr = String(mi.videoDynamicRangeType || mi.videoDynamicRange || '').trim();
  const reasons = [];
  let direct = 'yes';
  const worst = (lvl) => { if (lvl === 'no' || (lvl === 'maybe' && direct === 'yes')) direct = lvl; };

  if (['avi', 'ts', 'wmv', 'mpeg', 'unknown'].includes(container)) { worst('no'); reasons.push(`Browsers can't open .${extname(path).slice(1) || '?'} files`); }
  if (video && ['h264', 'vp9', 'av1', 'vp8'].includes(video)) { /* fine */ } else if (video === 'hevc') { worst('maybe'); reasons.push('HEVC video plays in Safari, Edge and Chrome on most newer computers, but not everywhere'); } else if (video) { worst('no'); reasons.push(`Browsers can't play ${PRETTY[video] || video} video`); }
  if (!audio || ['aac', 'mp3', 'opus', 'flac', 'vorbis'].includes(audio)) { /* fine */ } else if (audio === 'ac3' || audio === 'eac3') { worst('maybe'); reasons.push(`${PRETTY[audio]} audio plays in Safari and Edge, not in Chrome or Firefox`); } else { worst('no'); reasons.push(`Browsers can't play ${PRETTY[audio] || audio} audio`); }
  if (/dv|dolby ?vision/i.test(hdr) && direct !== 'no') { worst('maybe'); reasons.push('Dolby Vision may look washed out in a browser'); }

  return {
    direct, reasons, container, video, audio,
    label: [PRETTY[video] || video.toUpperCase(), PRETTY[audio] || audio.toUpperCase(), container !== 'unknown' ? container.toUpperCase() : ''].filter(Boolean).join(' · '),
    // For the page to ask its own browser about the "maybe" cases
    mime: container === 'webm' ? 'video/webm' : container === 'mkv' ? 'video/x-matroska' : 'video/mp4',
    codecs: [video === 'hevc' ? 'hvc1.1.6.L120.90' : null, audio === 'eac3' ? 'ec-3' : audio === 'ac3' ? 'ac-3' : null].filter(Boolean),
  };
}

const fileShape = (f) => (f ? {
  id: f.id, size: num(f.size), quality: (f.quality && f.quality.quality && f.quality.quality.name) || '',
  resolution: (f.mediaInfo && f.mediaInfo.resolution) || '', subtitles: (f.mediaInfo && f.mediaInfo.subtitles) || '',
  play: playability(f.path || f.relativePath, f.mediaInfo || {}),
} : null);

/* ---------- Movies ---------- */

const allMovies = remember(60000, async () => {
  const list = (await client('movie').call('/movie', { timeout: 30000 })) || [];
  return list.map((m) => ({
    id: m.id, title: m.title, sortTitle: m.sortTitle || m.title.toLowerCase(), year: num(m.year) || null, runtime: num(m.runtime),
    overview: blurb(m.overview), genres: (m.genres || []).slice(0, 3), poster: poster(m), fanart: fanart(m),
    added: Date.parse(m.movieFile && m.movieFile.dateAdded) || Date.parse(m.added) || 0, since: Date.parse(m.added) || 0,
    hasFile: !!m.hasFile, file: m.hasFile ? m.movieFile : null, rating: (m.certification || ''),
    size: num(m.sizeOnDisk) || num(m.movieFile && m.movieFile.size), monitored: m.monitored !== false,
    keywords: Array.isArray(m.keywords) ? m.keywords.map((k) => String(k).toLowerCase()) : null, // Radarr 5.25 and later
    allGenres: m.genres || [], collection: (m.collection && (m.collection.tmdbId || m.collection.title)) || null, studio: m.studio || '',
    collectionName: (m.collection && (m.collection.title || m.collection.name)) || '',
    released: Math.min(...[m.inCinemas, m.digitalRelease, m.physicalRelease].map((d) => Date.parse(d) || Infinity)),
    slug: String(m.titleSlug || m.tmdbId || ''),
    tmdbId: num(m.tmdbId) || null, imdbId: m.imdbId || null,
    folder: m.path || '', trailer: movieTrailer(num(m.tmdbId), m.youTubeTrailerId), radarrTrailer: m.youTubeTrailerId || null,
    names: [m.title, m.originalTitle, ...(m.alternateTitles || []).map((t) => t && t.title)].filter(Boolean), // what its trailer may be called
  }));
});

/** A movie from the cached list. If it's missing or has no file yet, ask Radarr again (at most every
 *  few seconds): a download that just finished shows up as ready in your Watchlist before the cached list knows. */
const lastFresh = new Map();
async function findMovie(id) {
  let m = (await allMovies()).find((x) => x.id === Number(id));
  if ((!m || !m.file) && Date.now() - (lastFresh.get('movies') || 0) > 3000) {
    lastFresh.set('movies', Date.now());
    allMovies.clear();
    m = (await allMovies()).find((x) => x.id === Number(id));
  }
  return m;
}

/** Who's in it, from Radarr's credits (TMDB): name, part and photo, top billing first. */
const castOf = remember(10 * 60000, async (movieId) => ((await client('movie').call('/credit', { params: { movieId } })) || [])
  .filter((c) => c.type === 'cast').sort((a, b) => num(a.order) - num(b.order)).slice(0, 15)
  .map((c) => ({ id: num(c.personTmdbId) || null, name: c.personName || '', role: c.character || '', photo: picture(c.images, 'headshot', 'w185') })));

/* Who's in which of your movies, for people's pages when there's no Seerr or TMDB key. Radarr only answers one movie
 * at a time, so the lists are read once, a few at a time, and after that only for movies that are new. */
const casts = new Map(); // movie id -> [[person id, part]]
const faces = new Map(); // person id -> { name, photo }
let reading = null;
export const forgetCasts = () => { casts.clear(); faces.clear(); };
async function readCasts() {
  const ids = (await allMovies()).filter((m) => m.hasFile).map((m) => m.id);
  const now = new Set(ids);
  for (const id of casts.keys()) if (!now.has(id)) casts.delete(id);
  const todo = ids.filter((id) => !casts.has(id));
  for (let i = 0; i < todo.length; i += 4) {
    const got = await Promise.all(todo.slice(i, i + 4).map(async (movieId) => {
      const list = await client('movie').call('/credit', { params: { movieId } }).catch(() => null);
      if (!list) return false; // tried again next time
      const cast = list.filter((c) => c.type === 'cast' && num(c.personTmdbId));
      for (const c of cast) if (!faces.has(c.personTmdbId)) faces.set(c.personTmdbId, { name: c.personName || '', photo: picture(c.images, 'headshot', 'h632') });
      casts.set(movieId, cast.map((c) => [c.personTmdbId, c.character || '']));
      return true;
    }));
    if (!got.some(Boolean)) return; // Radarr isn't answering
  }
}
/** One person's name, photo and your movies with them. A big library's first read goes on in the background after `wait` ms. */
export async function castIndex(personId, { wait = 4000 } = {}) {
  if (!svc('radarr')) return { name: '', photo: null, movies: [] };
  reading ||= readCasts().catch(() => {}).finally(() => { reading = null; });
  await Promise.race([reading, new Promise((r) => { setTimeout(r, wait).unref?.(); })]);
  const movies = [];
  for (const [id, cast] of casts) { const c = cast.find(([p]) => p === personId); if (c) movies.push({ id, role: c[1] }); }
  return { ...(faces.get(personId) || { name: '', photo: null }), movies };
}

/** Search results from Radarr's and Sonarr's lookup, checked against the library itself. The lookup can miss
 *  that a title is already in the library, or say a movie has no file when it does, and it only returns
 *  TMDB's and TheTVDB's first few hits. So each result takes its library id and "on disk" from the
 *  library's own list, and library titles that match the words but weren't in the lookup are added. */
export async function withLibrary(term, type, results, connected = {}) {
  if (String(term || '').length < 2) return results;
  const out = results.map((x) => ({ ...x }));
  const add = [];
  const check = async (kind, list, extKey, shape) => {
    const byExt = new Map(list.filter((x) => x[extKey]).map((x) => [x[extKey], x]));
    const used = new Set();
    for (const r of out.filter((x) => x.type === kind)) {
      const lib = byExt.get(r.extId) || (r.libraryId ? list.find((x) => x.id === r.libraryId) : null);
      if (!lib) continue;
      used.add(lib.id);
      Object.assign(r, { libraryId: lib.id, hasFile: kind === 'movie' ? !!lib.hasFile : lib.episodesOnDisk > 0 });
      if (!r.poster && lib.poster) r.poster = lib.poster;
    }
    const extra = list.filter((x) => !used.has(x.id) && matchScore(term, x.title) >= 2);
    add.push(...rank(term, extra.map(shape)).slice(0, 8));
  };
  const jobs = [];
  if (type !== 'show' && connected.radarr) {
    jobs.push(allMovies().then((list) => check('movie', list, 'tmdbId', (m) => ({
      type: 'movie', title: m.title, year: m.year, runtime: m.runtime, studio: m.studio, overview: m.overview,
      extId: m.tmdbId || 0, libraryId: m.id, hasFile: !!m.hasFile, poster: m.poster, rating: m.rating, trailer: m.trailer,
    }))));
  }
  if (type !== 'movie' && connected.sonarr) {
    jobs.push(allShows().then((list) => check('show', list, 'tvdbId', (s) => ({
      type: 'show', title: s.title, year: s.year, network: s.network, overview: s.overview, seasons: s.allSeasons.length,
      extId: s.tvdbId || 0, libraryId: s.id, hasFile: s.episodesOnDisk > 0, poster: s.poster, rating: s.rating, tmdbId: s.tmdbId,
    }))));
  }
  await Promise.allSettled(jobs);
  return add.length ? rank(term, [...out, ...add]) : out;
}

/* ---------- Shows ---------- */

const allShows = remember(60000, async () => {
  const list = (await client('show').call('/series', { timeout: 30000 })) || [];
  return list.map((s) => {
    const st = s.statistics || {};
    return {
      id: s.id, title: s.title, sortTitle: s.sortTitle || s.title.toLowerCase(), year: num(s.year) || null, network: s.network || '',
      overview: blurb(s.overview), genres: (s.genres || []).slice(0, 3), poster: poster(s), fanart: fanart(s),
      allGenres: s.genres || [],
      episodesOnDisk: num(st.episodeFileCount), episodesWanted: num(st.episodeCount), size: num(st.sizeOnDisk), added: Date.parse(st.lastAired) || Date.parse(s.added) || 0, since: Date.parse(s.added) || 0,
      seasons: (s.seasons || []).filter((x) => x.seasonNumber > 0 && num(x.statistics && x.statistics.episodeFileCount) > 0).map((x) => x.seasonNumber),
      // Every season Sonarr knows (not just the ones with files), for the admin's "Find releases"
      allSeasons: (s.seasons || []).filter((x) => x.seasonNumber > 0).map((x) => ({
        number: x.seasonNumber, have: num(x.statistics && x.statistics.episodeFileCount), want: num(x.statistics && x.statistics.episodeCount), monitored: x.monitored !== false, size: num(x.statistics && x.statistics.sizeOnDisk),
      })).sort((a, b) => a.number - b.number),
      seasonPosters: Object.fromEntries((s.seasons || []).map((x) => [x.seasonNumber, picture(x.images, 'poster', 'w500')]).filter(([, u]) => u)),
      rating: s.certification || '', slug: String(s.titleSlug || ''),
      tvdbId: num(s.tvdbId) || null, tmdbId: num(s.tmdbId) || null, imdbId: s.imdbId || null,
      folder: s.path || '',
    };
  });
});

const episodesOf = remember(30000, async (seriesId) => {
  const { call } = client('show');
  const [eps, files] = await Promise.all([call('/episode', { params: { seriesId, includeImages: 'true' } }), call('/episodefile', { params: { seriesId } })]);
  const byId = new Map((files || []).map((f) => [f.id, f]));
  return (eps || []).map((e) => ({
    id: e.id, seriesId: e.seriesId, season: e.seasonNumber, number: e.episodeNumber, title: e.title || `Episode ${e.episodeNumber}`,
    overview: blurb(e.overview, 400), about: blurb(e.overview, 2000), airDate: e.airDateUtc || null, runtime: num(e.runtime), still: picture(e.images, 'screenshot', 'w500'),
    hasFile: !!e.hasFile, file: e.hasFile ? byId.get(e.episodeFileId) || null : null,
  })).sort((a, b) => a.season - b.season || a.number - b.number);
});

/* ---------- Kids' limits: a profile can be capped at a rating (like PG), set by an admin ---------- */

// The highest age each limit allows, and roughly what age each rating is for
export const LIMITS = { little: 7, kids: 10, teens: 13 };
const AGE = {
  g: 0, 'tv-y': 0, 'tv-g': 0, u: 0, e: 0, a: 0, al: 0, 0: 0, 'tv-y7': 7, 'tv-y7-fv': 7, pg: 10, 'tv-pg': 10,
  'pg-13': 13, 'tv-14': 14, '12a': 12, r: 17, 'tv-ma': 17, 'nc-17': 18, x: 18, 'r18+': 18, ma15: 15, 'ma 15+': 15, m: 15,
};
/** About what age a rating is meant for (US ratings, plus most countries' number ratings), or null when unrated. */
export function ratingAge(r) {
  const x = String(r || '').trim().toLowerCase().replace(/^(fsk|usk|kijkwijzer|bbfc|nzoflc)\s*/, '');
  if (!x || ['nr', 'not rated', 'unrated', 'none', 'tbd'].includes(x)) return null;
  if (x in AGE) return AGE[x];
  const n = /(\d{1,2})/.exec(x);
  return n ? Number(n[1]) : null;
}
/** The highest age this person may watch, or null for no limit (admins never have one). */
export function limitAge(user) {
  const u = user && store.get().users.find((x) => x.id === user.id);
  return u && u.role !== 'admin' && LIMITS[u.limit] != null ? LIMITS[u.limit] : null;
}
/** Can this person see something with this rating? With a limit, unrated things are hidden too. */
export function ratingOk(user, rating) {
  const max = limitAge(user);
  if (max == null) return true;
  const a = ratingAge(rating);
  return a != null && a <= max;
}
const okFor = (user) => (x) => ratingOk(user, x.rating);
const blocked = () => new UpstreamError('That one isn\'t available on this profile', 403);

/** null when Sonarr says there's no such episode. A Sonarr that's slow or restarting is an error, not "no file". */
const sonarrEpisode = (id) => client('show').call(`/episode/${id}`).catch((err) => { if (err.status === 404) return null; throw err; });

/** Throws unless this person may play this movie or episode (checked on every file, preview and subtitle they fetch). */
const guardCache = new Map();
export async function guard(user, kind, id) {
  if (limitAge(user) == null) return;
  const key = `${user.id}|${kind}|${id}`;
  const hit = guardCache.get(key);
  if (hit && hit.at > Date.now() - 60000) { if (!hit.ok) throw blocked(); return; }
  let rating = '';
  if (kind === 'extra') {
    const m = /^([ms])(\d{1,10})-/.exec(String(id));
    if (!m) throw blocked();
    rating = ((await (m[1] === 'm' ? allMovies() : allShows())).find((x) => x.id === Number(m[2])) || {}).rating;
  } else if (kind === 'movie') rating = ((await allMovies()).find((x) => x.id === Number(id)) || {}).rating;
  else {
    const e = await sonarrEpisode(id);
    rating = e ? ((await allShows()).find((x) => x.id === e.seriesId) || {}).rating : '';
  }
  const ok = ratingOk(user, rating);
  guardCache.set(key, { ok, at: Date.now() });
  if (guardCache.size > 2000) guardCache.delete(guardCache.keys().next().value);
  if (!ok) throw blocked();
}

/** For lists that link into the Library ("#/movie/12"): may this person see it? Things not in the Library are hidden from a limited profile. */
export async function linkOk(user, link) {
  if (limitAge(user) == null) return true;
  const m = /^#\/(movie|show)\/(\d+)$/.exec(String(link || ''));
  if (!m) return false;
  const list = m[1] === 'movie' ? await allMovies().catch(() => []) : await allShows().catch(() => []);
  const x = list.find((y) => y.id === Number(m[2]));
  return !!x && ratingOk(user, x.rating);
}

/* ---------- Lists for the Library page ---------- */

function page(items, q) {
  const term = String(q.get('q') || '').trim().toLowerCase().slice(0, 80);
  let out = term ? items.filter((x) => x.title.toLowerCase().includes(term)) : items;
  const sort = q.get('sort');
  out = sort === 'title' ? [...out].sort((a, b) => a.sortTitle.localeCompare(b.sortTitle))
    : sort === 'size' ? [...out].sort((a, b) => (b.size || 0) - (a.size || 0) || a.sortTitle.localeCompare(b.sortTitle))
      : [...out].sort((a, b) => b.added - a.added);
  const offset = Math.max(0, Math.floor(num(q.get('offset'))));
  const limit = Math.max(1, Math.min(120, Math.floor(num(q.get('limit'), 60)) || 60));
  return { total: out.length, offset, sizeTotal: out.reduce((a, x) => a + (x.size || 0), 0), items: out.slice(offset, offset + limit) };
}

/* On disk (anything with a file, the default), Partial (shows missing some episodes) or Missing (nothing yet) */
const STATUS = ['ondisk', 'partial', 'missing'];
const statusOf = (q) => (STATUS.includes(q.get('status')) ? q.get('status') : 'ondisk');
const movieIn = (status) => (m) => (status === 'missing' ? !m.hasFile : status === 'partial' ? false : m.hasFile);
const showIn = (status) => (s) => (status === 'missing' ? s.episodesOnDisk === 0
  : status === 'partial' ? s.episodesOnDisk > 0 && s.episodesOnDisk < s.episodesWanted
    : s.episodesOnDisk > 0);
const countsOf = (ms, ss) => Object.fromEntries(STATUS.map((st) => [st, ms.filter(movieIn(st)).length + ss.filter(showIn(st)).length]));

/** ?cat=christmas: only that category */
const inCat = (kind, q) => { const id = q.get('cat'); return id ? (x) => categories.has(kind, x, id) : () => true; };

const movieCard = (m, prog) => ({ kind: 'movie', id: m.id, title: m.title, year: m.year, poster: m.poster, size: m.size, hasFile: m.hasFile, progress: progressOf(prog, `movie:${m.id}`) });
const showCard = (s) => ({ kind: 'show', id: s.id, title: s.title, year: s.year, poster: s.poster, episodes: s.episodesOnDisk, wanted: s.episodesWanted, seasons: s.seasons.length, size: s.size });

export async function movies(user, q) {
  if (!svc('radarr')) return { configured: false, total: 0, items: [] };
  const all = (await allMovies()).filter(okFor(user)).filter(inCat('movie', q));
  const p = page(all.filter(movieIn(statusOf(q))), q);
  const prog = progressMap(user);
  return { configured: true, ...p, status: statusOf(q), counts: countsOf(all, []), items: p.items.map((m) => movieCard(m, prog)) };
}

export async function shows(user, q) {
  if (!svc('sonarr')) return { configured: false, total: 0, items: [] };
  const all = (await allShows()).filter(okFor(user)).filter(inCat('show', q));
  const p = page(all.filter(showIn(statusOf(q))), q);
  return { configured: true, ...p, status: statusOf(q), counts: countsOf([], all), items: p.items.map(showCard) };
}

/* ---------- Links from other services' titles into the Library ---------- */

const normTitle = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]+/g, '');

/** "#/movie/12" or "#/show/3" for a title Plex or Jellyfin knows, if Radarr/Sonarr has it too; otherwise null. */
export async function linkFor(kind, title, year) {
  try {
    const want = normTitle(title);
    if (!want) return null;
    const isMovie = kind === 'movie';
    if (!svc(isMovie ? 'radarr' : 'sonarr')) return null;
    const hits = (await (isMovie ? allMovies() : allShows())).filter((x) => normTitle(x.title) === want);
    const pick = (year && hits.find((x) => x.year === year)) || (hits.length === 1 ? hits[0] : null);
    return pick ? `#/${isMovie ? 'movie' : 'show'}/${pick.id}` : null;
  } catch {
    return null;
  }
}

/** Movies and shows together, for the Library's "All" view. */
export async function everything(user, q) {
  const [am, as] = (await Promise.all([svc('radarr') ? allMovies() : [], svc('sonarr') ? allShows() : []])).map((l, i) => l.filter(okFor(user)).filter(inCat(i ? 'show' : 'movie', q)));
  const st = statusOf(q);
  const ms = am.filter(movieIn(st));
  const ss = as.filter(showIn(st));
  const p = page([...ms.map((m) => ({ ...m, kind: 'movie' })), ...ss.map((s) => ({ ...s, kind: 'show' }))], q);
  const prog = progressMap(user);
  return {
    configured: !!(svc('radarr') || svc('sonarr')), ...p, movies: ms.length, shows: ss.length, status: st, counts: countsOf(am, as),
    items: p.items.map((x) => (x.kind === 'movie' ? movieCard(x, prog) : showCard(x))),
  };
}

export async function movie(user, id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const m = await findMovie(id);
  if (!m) throw new UpstreamError('That movie isn\'t in Radarr', 404);
  if (!ratingOk(user, m.rating)) throw blocked();
  const prog = progressMap(user);
  return {
    id: m.id, title: m.title, year: m.year, runtime: m.runtime, overview: m.overview, genres: m.genres, categories: categories.links('movie', m), poster: m.poster, fanart: m.fanart, rating: m.rating,
    file: fileShape(m.file), progress: progressOf(prog, `movie:${m.id}`), cast: await castOf(m.id).catch(() => []),
    ...adminExtras(user, 'radarr', m.slug ? `/movie/${encodeURIComponent(m.slug)}` : ''),
  };
}

/** A show from the list, if there is one and this person may see it */
export async function showFor(user, id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const s = (await allShows()).find((x) => x.id === Number(id));
  if (!s) throw new UpstreamError('That show isn\'t in Sonarr', 404);
  if (!ratingOk(user, s.rating)) throw blocked();
  return s;
}

export async function show(user, id) {
  const s = await showFor(user, id);
  const eps = await episodesOf(s.id);
  const prog = progressMap(user);
  const episodes = eps.filter((e) => e.season > 0 && e.hasFile).map((e) => ({
    id: e.id, season: e.season, number: e.number, title: e.title, overview: e.overview, airDate: e.airDate, runtime: e.runtime, still: e.still,
    file: fileShape(e.file), progress: progressOf(prog, `episode:${e.id}`),
  }));
  // Where to pick up: the episode in progress, else the first one not finished after the last one watched
  let next = episodes.find((e) => e.progress && !e.progress.done && e.progress.pos > 0);
  if (!next) {
    const lastDone = episodes.map((e, i) => (e.progress && e.progress.done ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    next = episodes[lastDone + 1] || null;
  }
  return {
    id: s.id, title: s.title, year: s.year, network: s.network, overview: s.overview, genres: s.genres, categories: categories.links('show', s), poster: s.poster, fanart: s.fanart, rating: s.rating,
    seasons: [...new Set(episodes.map((e) => e.season))], episodes, next: next ? next.id : null,
    // One entry per season with files: for the TV's row of seasons
    seasonInfo: [...new Set(episodes.map((e) => e.season))].map((n) => {
      const mine = episodes.filter((e) => e.season === n);
      return { number: n, episodes: mine.length, watched: mine.filter((e) => e.progress && e.progress.done).length, poster: (s.seasonPosters && s.seasonPosters[n]) || s.poster };
    }),
    ...showAdmin(user, s, eps),
  };
}

const showAdmin = (user, s, eps) => adminExtras(user, 'sonarr', s.slug ? `/series/${encodeURIComponent(s.slug)}` : '', {
  seasons: s.allSeasons, size: s.size,
  // Every episode, on disk or not, so Find releases can search for just one
  episodes: user && user.role === 'admin' ? eps.filter((e) => e.season > 0).map((e) => ({
    id: e.id, season: e.season, number: e.number, title: e.title, hasFile: e.hasFile, runtime: e.runtime,
    aired: !!(e.airDate && Date.parse(e.airDate) <= Date.now()),
  })) : [],
});

/* ---------- More like this: other titles from your own library, nothing from outside ---------- */

/** Scores how alike two titles are: shared genres most, then the same collection, studio or network, and how close the years are. */
export function likeness(a, b) {
  const ga = new Set(a.allGenres.map((g) => g.toLowerCase()));
  const gb = b.allGenres.map((g) => g.toLowerCase());
  const shared = gb.filter((g) => ga.has(g)).length;
  if (!shared && !(a.collection && a.collection === b.collection)) return 0;
  let s = shared / Math.max(1, Math.min(ga.size, gb.length)) * 3 + shared * 0.5;
  if (a.collection && a.collection === b.collection) s += 4;
  if (a.studio && a.studio === b.studio) s += 0.6;
  if (a.network && a.network === b.network) s += 0.8;
  if (a.rating && a.rating === b.rating) s += 0.4;
  if (a.year && b.year) s += Math.max(0, 1 - Math.abs(a.year - b.year) / 15);
  return s;
}

/** Up to 12 movies and shows on disk most like this one. Things you've finished go to the back, and so does what you
 *  rated low. Genres you rate high come a little earlier. */
export async function similar(user, kind, id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const [ms, ss] = await Promise.all([svc('radarr') ? allMovies() : [], svc('sonarr') ? allShows() : []]);
  const me = (kind === 'movie' ? ms : ss).find((x) => x.id === Number(id));
  if (!me || !ratingOk(user, me.rating)) return { items: [] };
  return likeThis(user, kind, me);
}

/** The same for any title, in the library or not (me: title, allGenres, collection, studio, network, year) */
export async function likeThis(user, kind, me) {
  const [ms, ss] = await Promise.all([svc('radarr') ? allMovies() : [], svc('sonarr') ? allShows() : []]);
  const prog = progressMap(user);
  const taste = ratings.taste(user);
  const pool = [
    ...ms.filter((m) => m.hasFile).map((m) => ({ ...m, kind: 'movie' })),
    ...ss.filter((s) => s.episodesOnDisk > 0).map((s) => ({ ...s, kind: 'show' })),
  ].filter((x) => !(x.kind === kind && x.id === me.id) && ratingOk(user, x.rating));
  const scored = pool.map((x) => {
    let s = likeness(me, x);
    if (x.kind !== kind) s *= 0.8; // same kind first, but a show can suit a movie fan
    const p = x.kind === 'movie' ? progressOf(prog, `movie:${x.id}`) : null;
    if (p && p.done) s *= 0.5;
    s *= ratings.tilt(taste, x.kind, x);
    return { x, s, p };
  }).filter((r) => r.s > 1).sort((a, b) => b.s - a.s || b.x.added - a.x.added).slice(0, 12);
  return {
    items: scored.map(({ x, p }) => (x.kind === 'movie'
      ? { kind: 'movie', id: x.id, title: x.title, year: x.year, poster: x.poster, progress: p }
      : { kind: 'show', id: x.id, title: x.title, year: x.year, poster: x.poster, episodes: x.episodesOnDisk })),
  };
}

/** Admins also get a link to the title in Radarr/Sonarr (members never see where the services live). */
function adminExtras(user, service, path, extra = {}) {
  if (!user || user.role !== 'admin') return {};
  const conn = svc(service);
  const base = conn && /^https?:\/\//.test(conn.url) ? conn.url.replace(/\/+$/, '') : '';
  const away = conn && /^https?:\/\//.test(conn.publicUrl || '') ? conn.publicUrl.replace(/\/+$/, '') : '';
  return { admin: { open: base && path ? base + path : null, openRemote: away && path ? away + path : null, ...extra } };
}

/* ---------- Admin actions: ask Radarr/Sonarr to search again or re-read a title ---------- */

const COMMANDS = {
  movie: { search: (id) => ({ name: 'MoviesSearch', movieIds: [id] }), refresh: (id) => ({ name: 'RefreshMovie', movieIds: [id] }) },
  show: {
    search: (id, season) => (season ? { name: 'SeasonSearch', seriesId: id, seasonNumber: season } : { name: 'SeriesSearch', seriesId: id }),
    refresh: (id) => ({ name: 'RefreshSeries', seriesId: id }),
  },
};

export async function command(kind, id, action, season = null) {
  if (!isInt(id) || !COMMANDS[kind] || !COMMANDS[kind][action]) throw new UpstreamError('Bad request', 400);
  if (season != null && (!isInt(season) || kind !== 'show' || action !== 'search')) throw new UpstreamError('Bad request', 400);
  const found = kind === 'movie' ? await findMovie(id) : (await allShows()).find((x) => x.id === Number(id));
  if (!found) throw new UpstreamError(kind === 'movie' ? 'That movie isn\'t in Radarr' : 'That show isn\'t in Sonarr', 404);
  await client(kind).call('/command', { method: 'POST', body: COMMANDS[kind][action](Number(id), season == null ? null : Number(season)) });
  if (action === 'refresh') clearCaches();
  const who = kind === 'movie' ? 'Radarr' : 'Sonarr';
  return { ok: true, message: action === 'refresh' ? `${who} is re-reading it` : `${who} is searching for it` };
}

/* ---------- Admin: free up space. Deletes files through Radarr/Sonarr, which do the actual deleting. ---------- */

/**
 * movie: { what: 'file' } deletes the file but keeps the movie (grab a smaller copy with Find releases), or
 *        { what: 'all' } removes the movie from Radarr with its files.
 * show:  { what: 'files', files: [ids from showFiles] } deletes just those, { what: 'season', season } deletes that
 *        season's files, or { what: 'all' } removes the show with its files.
 * { unmonitor: true } (file/files/season) stops Radarr/Sonarr downloading it again by themselves.
 */
const filesOf = (eps) => {
  const out = new Map();
  for (const e of eps) {
    if (!e.file) continue;
    if (!out.has(e.file.id)) out.set(e.file.id, { id: e.file.id, size: num(e.file.size), quality: (e.file.quality && e.file.quality.quality && e.file.quality.quality.name) || '', episodes: [] });
    out.get(e.file.id).episodes.push({ id: e.id, season: e.season, number: e.number, title: e.title });
  }
  return [...out.values()];
};

/** Every episode file a show has right now, specials too, each with the episodes in it (one file can hold several). */
export async function showFiles(id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const s = (await allShows()).find((x) => x.id === Number(id));
  if (!s) throw new UpstreamError('That show isn\'t in Sonarr', 404);
  episodesOf.clear(); // about to be deleted from, so never from memory
  return { files: filesOf(await episodesOf(s.id)) };
}

export async function removeFiles(kind, id, b) {
  if (!isInt(id) || !['movie', 'show'].includes(kind)) throw new UpstreamError('Bad request', 400);
  if (b.confirm !== true) throw new UpstreamError('Confirm first', 400);
  const { call } = client(kind);
  const nid = Number(id);
  let freed = 0;
  let message;
  if (kind === 'movie') {
    const m = await findMovie(nid);
    if (!m) throw new UpstreamError('That movie isn\'t in Radarr', 404);
    freed = m.size || 0;
    if (b.what === 'all') {
      await call(`/movie/${nid}`, { method: 'DELETE', params: { deleteFiles: 'true', addImportExclusion: 'false' }, timeout: 60000 });
      message = `Removed ${m.title} from Radarr and deleted its files`;
    } else if (b.what === 'file') {
      if (!m.file) throw new UpstreamError('There\'s no file to delete', 400);
      await call(`/moviefile/${m.file.id}`, { method: 'DELETE', timeout: 60000 });
      if (b.unmonitor) {
        const raw = await call(`/movie/${nid}`);
        await call(`/movie/${nid}`, { method: 'PUT', body: { ...raw, monitored: false } });
      }
      message = `Deleted the file for ${m.title}${b.unmonitor ? '. Radarr won\'t download it again by itself' : ''}`;
    } else throw new UpstreamError('Bad request', 400);
  } else {
    const s = (await allShows()).find((x) => x.id === nid);
    if (!s) throw new UpstreamError('That show isn\'t in Sonarr', 404);
    if (b.what === 'all') {
      freed = s.size || 0;
      await call(`/series/${nid}`, { method: 'DELETE', params: { deleteFiles: 'true', addImportListExclusion: 'false' }, timeout: 60000 });
      message = `Removed ${s.title} from Sonarr and deleted its files`;
    } else if (b.what === 'files') {
      const ids = Array.isArray(b.files) ? [...new Set(b.files)] : [];
      if (!ids.length || ids.length > 5000 || !ids.every((x) => Number.isSafeInteger(x) && x > 0)) throw new UpstreamError('Pick at least one episode', 400);
      episodesOf.clear();
      const have = new Map(filesOf(await episodesOf(nid)).map((f) => [f.id, f]));
      // A file that was replaced or removed since the list was drawn has another id: delete nothing, and let them look again
      if (!ids.every((x) => have.has(x))) throw new UpstreamError('Those files have changed in Sonarr since you opened this. Nothing was deleted. Close this and open it again to see what\'s there now.', 409);
      const files = ids.map((x) => have.get(x));
      const eps = files.flatMap((f) => f.episodes);
      freed = files.reduce((a, f) => a + f.size, 0);
      await call('/episodefile/bulk', { method: 'DELETE', body: { episodeFileIds: ids }, timeout: 60000 });
      let after = '';
      if (b.unmonitor) {
        // The files are gone by now, so a hiccup here is worth telling, but it isn't a failed delete
        after = await call('/episode/monitor', { method: 'PUT', body: { episodeIds: eps.map((e) => e.id), monitored: false } })
          .then(() => `. Sonarr won't download ${eps.length === 1 ? 'it' : 'them'} again by itself`, () => `. Sonarr didn't answer when told not to download ${eps.length === 1 ? 'it' : 'them'} again, so check that in Sonarr`);
      }
      message = `Deleted ${eps.length === 1 ? `S${eps[0].season}E${eps[0].number}` : `${eps.length} episodes`} of ${s.title}${after}`;
    } else if (b.what === 'season' && /^\d{1,3}$/.test(String(b.season))) {
      const n = Number(b.season);
      episodesOf.clear();
      const files = [...new Map((await episodesOf(nid)).filter((e) => e.season === n && e.file).map((e) => [e.file.id, e.file])).values()];
      if (!files.length) throw new UpstreamError(`Season ${n} has no files to delete`, 400);
      freed = files.reduce((a, f) => a + num(f.size), 0);
      await call('/episodefile/bulk', { method: 'DELETE', body: { episodeFileIds: files.map((f) => f.id) }, timeout: 60000 });
      if (b.unmonitor) {
        const raw = await call(`/series/${nid}`);
        await call(`/series/${nid}`, { method: 'PUT', body: { ...raw, seasons: (raw.seasons || []).map((x) => (x.seasonNumber === n ? { ...x, monitored: false } : x)) } });
      }
      message = `Deleted season ${n} of ${s.title} (${files.length} file${files.length === 1 ? '' : 's'})${b.unmonitor ? '. Sonarr won\'t download it again by itself' : ''}`;
    } else throw new UpstreamError('Bad request', 400);
  }
  clearCaches();
  arrClear();
  return { ok: true, freed, message };
}

/** Which show an episode belongs to. It never changes, so Sonarr is only asked once. */
const seriesIds = new Map();
export async function seriesOf(id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const known = seriesIds.get(Number(id));
  if (known) return known;
  const e = await client('show').call(`/episode/${id}`).catch((err) => { if (err.status === 404) throw new UpstreamError('That episode isn\'t in Sonarr', 404); throw err; });
  if (seriesIds.size > 5000) seriesIds.clear();
  seriesIds.set(Number(id), e.seriesId);
  return e.seriesId;
}

/** One episode with its show, and the next episode on disk (for "Next episode"). */
export async function episode(user, id) {
  const seriesId = await seriesOf(id);
  const eps = (await episodesOf(seriesId)).filter((x) => x.season > 0 && x.hasFile);
  const i = eps.findIndex((x) => x.id === Number(id));
  const me = eps[i];
  if (!me) throw new UpstreamError('That episode has no file yet', 404);
  const s = (await allShows()).find((x) => x.id === seriesId) || {};
  if (!ratingOk(user, s.rating)) throw blocked();
  const nxt = eps[i + 1] || null;
  return {
    id: me.id, seriesId, show: s.title || '', season: me.season, number: me.number, title: me.title, poster: s.poster || null, fanart: s.fanart || null,
    file: fileShape(me.file), progress: progressOf(progressMap(user), `episode:${me.id}`),
    next: nxt ? { id: nxt.id, season: nxt.season, number: nxt.number, title: nxt.title, still: nxt.still || null } : null,
  };
}

/** The page for one episode: what the player gets, plus its description, the episode before it and the rest of its season. */
export async function episodePage(user, id) {
  const base = await episode(user, id);
  const s = await showFor(user, base.seriesId);
  const all = await episodesOf(s.id);
  const eps = all.filter((x) => x.season > 0 && x.hasFile);
  const i = eps.findIndex((x) => x.id === base.id);
  const me = eps[i];
  const before = eps[i - 1] || null;
  const prog = progressMap(user);
  return {
    ...base, overview: me.about, airDate: me.airDate, runtime: me.runtime, still: me.still, rating: s.rating,
    prev: before ? { id: before.id, season: before.season, number: before.number, title: before.title } : null,
    // This season's episodes on disk, this one included
    episodes: eps.filter((x) => x.season === me.season).map((x) => ({ id: x.id, season: x.season, number: x.number, title: x.title, runtime: x.runtime, still: x.still, progress: progressOf(prog, `episode:${x.id}`) })),
    ...showAdmin(user, s, all),
  };
}

/* ---------- Where the file is, from inside this container ---------- */

const rootFolders = remember(5 * 60000, async (kind) => ((await client(kind).call('/rootfolder')) || []).map((f) => f.path));

/** The Radarr/Sonarr path, rewritten with the admin's folder mapping (or unchanged when the paths match). */
export function mapPath(path) {
  const maps = Object.entries(store.get().playback.mappings || {}).sort((a, b) => b[0].length - a[0].length);
  const norm = (p) => p.replace(/[\\/]+$/, '');
  for (const [from, to] of maps) {
    const f = norm(from);
    if (path === f || path.startsWith(`${f}/`) || path.startsWith(`${f}\\`)) return { path: norm(to) + path.slice(f.length).replace(/\\/g, '/'), root: norm(to) };
  }
  return null;
}

/** The real file to stream for a movie or episode id. Never takes a path from the browser. */
export async function fileFor(kind, id) {
  if (kind === 'extra') return (await import('./extras.js')).fileOf(id);
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  let file;
  if (kind === 'movie') {
    const m = await findMovie(id);
    file = m && m.file;
  } else {
    const e = await sonarrEpisode(id);
    file = e && e.hasFile ? (await episodesOf(e.seriesId)).find((x) => x.id === e.id)?.file : null;
    if (e && e.hasFile && !file) {
      episodesOf.clear(); // Sonarr just got it; the cached episode list doesn't know yet
      file = (await episodesOf(e.seriesId)).find((x) => x.id === e.id)?.file;
    }
  }
  if (!file || !file.path) throw new UpstreamError(`There's no file for that yet. If it just finished downloading, ${kind === 'movie' ? 'Radarr' : 'Sonarr'} may still be moving it into your library: try again in a minute.`, 404);
  if (!VIDEO_EXTS.has(extname(file.path).toLowerCase())) throw new UpstreamError('That isn\'t a video file', 400);
  const mapped = mapPath(file.path);
  const roots = await rootFolders(kind === 'movie' ? 'movie' : 'show').catch(() => []);
  const target = mapped || (roots.some((r) => file.path.startsWith(r.replace(/[\\/]+$/, '') + '/')) ? { path: file.path, root: roots.find((r) => file.path.startsWith(r.replace(/[\\/]+$/, '') + '/')).replace(/[\\/]+$/, '') } : null);
  if (!target) throw new UpstreamError('SignalBox can\'t see your media folders yet. An admin can set that up in Settings → Video playback.', 409);
  // The real file must still be inside that folder after following links
  let real, root;
  try {
    [real, root] = await Promise.all([realpath(target.path), realpath(target.root)]);
  } catch {
    if (!mapped) throw new UpstreamError('SignalBox can\'t see your media folders yet. An admin can set that up in Settings → Video playback.', 409);
    throw new UpstreamError(`SignalBox can't find the file at ${target.path}. Check the media folder in docker-compose.yml and Settings → Video playback.`, 404);
  }
  if (!real.startsWith(root + sep)) throw new UpstreamError('That file is outside your media folder', 403);
  const st = await stat(real);
  return { path: real, size: st.size, ext: extname(real).toLowerCase(), mtime: st.mtimeMs };
}

/** The real folder of a movie or show (for its extras), checked to be inside the media folders like files are. null if it can't be seen. */
export async function folderFor(kind, id) {
  const list = kind === 'movie' ? await allMovies() : await allShows();
  const x = list.find((y) => y.id === Number(id));
  if (!x || !x.folder) return null;
  const mapped = mapPath(x.folder);
  const roots = await rootFolders(kind === 'movie' ? 'movie' : 'show').catch(() => []);
  const strip = (r) => r.replace(/[\\/]+$/, '');
  const root = mapped ? mapped.root : (roots.map(strip).find((r) => x.folder.startsWith(`${r}/`)) || null);
  if (!root) return null;
  try {
    const [real, realRoot] = await Promise.all([realpath(mapped ? mapped.path : x.folder), realpath(root)]);
    return real.startsWith(realRoot + sep) ? { path: real, root: realRoot } : null;
  } catch { return null; }
}

/** Every movie and episode with a file, newest first, as { total, next() } giving one real file at a time
 *  (undefined for one that can't be found, null at the end). Used to make fast-forward previews ahead. */
export async function everyFile() {
  const ids = [];
  let complete = true; // false once Radarr or Sonarr didn't answer, so nothing is taken as gone
  const failed = (v) => () => { complete = false; return v; };
  if (svc('radarr')) for (const m of [...await allMovies().catch(failed([]))].filter((x) => x.hasFile).sort((a, b) => b.added - a.added)) ids.push(['movie', m.id]);
  const shows = svc('sonarr') ? [...await allShows().catch(failed([]))].filter((x) => x.episodesOnDisk > 0).sort((a, b) => b.added - a.added) : [];
  const total = ids.length + shows.reduce((a, x) => a + x.episodesOnDisk, 0);
  let i = 0;
  let s = 0;
  const eps = [];
  return {
    total,
    get complete() { return complete; },
    async next() {
      while (i >= ids.length && !eps.length && s < shows.length) {
        const list = await episodesOf(shows[s++].id).catch(failed([]));
        eps.push(...list.filter((e) => e.hasFile).map((e) => ['episode', e.id]));
      }
      const pick = i < ids.length ? ids[i++] : eps.shift();
      if (!pick) return null;
      return fileFor(pick[0], pick[1]).catch(failed(undefined));
    },
  };
}

/** Every episode file of one season, in episode order (for finding the intro they share). */
export async function seasonFiles(seriesId, season) {
  const eps = (await episodesOf(seriesId)).filter((e) => e.season === season && e.hasFile);
  const out = [];
  for (const e of eps) {
    try { out.push(await fileFor('episode', e.id)); } catch { /* one that can't be found is left out */ }
  }
  return out;
}

/** Which show and season an episode is in */
export async function seasonOf(episodeId) {
  const e = await client('show').call(`/episode/${episodeId}`).catch(() => null);
  return e ? { seriesId: e.seriesId, season: e.seasonNumber } : null;
}

/** Every season with files, newest shows first, then every movie: for finding intros and credits ahead of time.
 *  { total, next() } where next() gives { kind: 'season', seriesId, season, count } or { kind: 'movie', id }, null at the end. */
export async function everySeasonAndMovie() {
  const shows = svc('sonarr') ? [...await allShows().catch(() => [])].filter((x) => x.episodesOnDisk > 0).sort((a, b) => b.added - a.added) : [];
  const movies = svc('radarr') ? [...await allMovies().catch(() => [])].filter((x) => x.hasFile).sort((a, b) => b.added - a.added) : [];
  const jobs = [];
  for (const s of shows) for (const n of s.seasons) jobs.push({ kind: 'season', seriesId: s.id, season: n });
  for (const m of movies) jobs.push({ kind: 'movie', id: m.id });
  let i = 0;
  return { total: jobs.length, next: async () => (i < jobs.length ? jobs[i++] : null) };
}

/** The first episode of a show that has a file (its subtitles stand for the show's) */
export async function firstEpisode(showId) {
  const e = (await episodesOf(showId)).find((x) => x.hasFile && x.file && x.season > 0) || (await episodesOf(showId)).find((x) => x.hasFile && x.file);
  return e || null;
}

/* ---------- Settings → Video playback ---------- */

export async function playbackSettings() {
  const kinds = [];
  if (svc('radarr')) kinds.push(['movie', 'Radarr']);
  if (svc('sonarr')) kinds.push(['show', 'Sonarr']);
  const maps = store.get().playback.mappings || {};
  const out = [];
  for (const [kind, app] of kinds) {
    let roots = [];
    let error = '';
    try { roots = await rootFolders(kind); } catch (err) { error = err.message; }
    out.push({ kind, app, error, folders: roots.map((r) => ({ from: r, to: maps[r.replace(/[\\/]+$/, '')] || maps[r] || '' })) });
  }
  return { apps: out };
}

export function savePlayback(body) {
  const maps = {};
  for (const m of Array.isArray(body.mappings) ? body.mappings.slice(0, 40) : []) {
    const from = String((m && m.from) || '').trim().replace(/[\\/]+$/, '');
    const to = String((m && m.to) || '').trim().replace(/[\\/]+$/, '');
    if (!from || !to) continue;
    if (!to.startsWith('/') || to.includes('..') || to.length > 500) throw new UpstreamError(`“${to}” should be a full path inside the container, like /media/movies`, 400);
    maps[from] = to;
  }
  store.get().playback.mappings = maps;
  store.saveNow();
  return { ok: true };
}

/** Tries one real file in each folder, so the admin knows straight away whether the mapping works. */
export async function checkPlayback() {
  const results = [];
  const tries = [];
  if (svc('radarr')) tries.push(['movie', 'Radarr', async () => (await allMovies()).find((m) => m.hasFile)]);
  if (svc('sonarr')) {
    tries.push(['show', 'Sonarr', async () => {
      for (const s of (await allShows()).filter((x) => x.episodesOnDisk > 0).slice(0, 5)) {
        const e = (await episodesOf(s.id)).find((x) => x.hasFile && x.file);
        if (e) return { id: e.id, title: `${s.title} S${e.season}E${e.number}` };
      }
      return null;
    }]);
  }
  for (const [kind, app, pick] of tries) {
    try {
      const item = await pick();
      if (!item) { results.push({ app, ok: null, message: `${app} has no files yet to try` }); continue; }
      const f = await fileFor(kind === 'movie' ? 'movie' : 'episode', item.id);
      results.push({ app, ok: true, message: `Found ${item.title} (${(f.size / 1e9).toFixed(1)} GB)` });
    } catch (err) {
      results.push({ app, ok: false, message: err.message });
    }
  }
  return { results };
}

/* ---------- Progress (shared with books) ---------- */

export function progressMap(user) {
  return store.get().progress[user.id] || {};
}
export function progressOf(map, key) {
  const p = map[key];
  return p ? { pos: p.pos, dur: p.dur, done: !!p.done, at: p.at, pct: p.dur ? Math.min(100, Math.round((p.pos / p.dur) * 100)) : 0 } : null;
}

export { allMovies, allShows, episodesOf };
