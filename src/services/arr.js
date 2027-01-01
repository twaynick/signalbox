// Radarr and Sonarr (API v3, which v4 and v5 both serve).
// They are SignalBox's library: search, add what people request, and read where each title is
// (downloading, waiting for release, on disk) from their queue and their own records.

import { movieTrailer } from '../trailerpicks.js';
import { need } from './catalog.js';
import { cached, isInt, num, request, UpstreamError } from '../util.js';

const POSTER_HOSTS = ['https://image.tmdb.org/', 'https://artworks.thetvdb.com/'];
export const SHOW_MONITOR = ['all', 'latestSeason', 'future', 'firstSeason'];
const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const NAME = { movie: 'Radarr', show: 'Sonarr' };

export function client(kind, conn) {
  const svc = conn || need(kind === 'movie' ? 'radarr' : 'sonarr');
  const name = NAME[kind];
  const call = (path, { method = 'GET', params, body, timeout } = {}) => {
    const qs = params ? `?${new URLSearchParams(params)}` : '';
    return request(`${svc.url}/api/v3${path}${qs}`, { method, body, timeout, service: name, headers: { 'X-Api-Key': svc.key || '' } });
  };
  return { call, name };
}

export async function test(kind, conn) {
  const s = await client(kind, conn).call('/system/status', { timeout: 6000 });
  if (!s || !s.version) throw new UpstreamError(`That doesn't look like ${NAME[kind]}`, 400);
  if (kind === 'movie' && s.appName && !/radarr/i.test(s.appName)) throw new UpstreamError(`That's ${s.appName}, not Radarr`, 400);
  if (kind === 'show' && s.appName && !/sonarr/i.test(s.appName)) throw new UpstreamError(`That's ${s.appName}, not Sonarr`, 400);
  return { version: s.version };
}

/** TMDB serves every picture in several sizes; "original" posters can be 2000×3000, far more than a screen needs. */
export const sized = (url, size) => (url && url.startsWith('https://image.tmdb.org/t/p/') ? url.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`) : url);
/** A picture from Radarr/Sonarr's list, if it comes from TMDB or TheTVDB (the hosts the pages may load). */
export const picture = (images, type, size) => {
  const img = (images || []).find((i) => i.coverType === type);
  const url = img && (img.remoteUrl || img.url);
  return url && POSTER_HOSTS.some((h) => url.startsWith(h)) ? sized(url, size) : null;
};
export const poster = (item) => picture(item.images, 'poster', 'w500');
const blurb = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 320);

/* ---------- Search ---------- */

/** A title from Sonarr's or Radarr's lookup, the way every list of "things you could add" shows it */
export const showShape = (s) => ({
  type: 'show', title: s.title, year: num(s.year) || null, network: s.network || '', overview: blurb(s.overview),
  seasons: (s.seasons || []).filter((x) => x.seasonNumber > 0).length || num(s.statistics && s.statistics.seasonCount),
  extId: num(s.tvdbId), libraryId: num(s.id) || null, poster: poster(s), rating: s.certification || '', tmdbId: num(s.tmdbId) || null,
});
export const movieShape = (m) => ({
  type: 'movie', title: m.title, year: num(m.year) || null, runtime: num(m.runtime), studio: m.studio || '', overview: blurb(m.overview),
  extId: num(m.tmdbId), libraryId: num(m.id) || null, hasFile: !!m.hasFile, poster: poster(m), rating: m.certification || '',
  trailer: movieTrailer(num(m.tmdbId), m.youTubeTrailerId),
});

async function searchShows(term) {
  const { call } = client('show');
  const list = (await call('/series/lookup', { params: { term } })) || [];
  return list.slice(0, 8).map(showShape).filter((s) => s.extId);
}

async function searchMovies(term) {
  const { call } = client('movie');
  const list = (await call('/movie/lookup', { params: { term } })) || [];
  return list.slice(0, 8).map(movieShape).filter((m) => m.extId);
}

export async function search(term, type, connected) {
  term = String(term || '').trim().slice(0, 80);
  if (term.length < 2) return { results: [], errors: [] };
  const jobs = [];
  if (type !== 'movie' && connected.sonarr) jobs.push(searchShows(term));
  if (type !== 'show' && connected.radarr) jobs.push(searchMovies(term));
  const parts = await Promise.allSettled(jobs);
  const results = rank(term, parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])));
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  return { results, errors };
}

/** How well a title matches what someone typed: 5 exact … 2 has every word, below 2 only some words. */
export function matchScore(term, name) {
  const t = words(term);
  const tw = t.split(' ').filter(Boolean);
  const title = words(name);
  const bare = title.replace(/^(the|a|an) /, '');
  if (title === t || bare === t) return 5;
  if (title.startsWith(t) || bare.startsWith(t)) return 4;
  if (` ${title} `.includes(` ${t} `)) return 3;
  const have = new Set(title.split(' '));
  if (tw.every((w) => have.has(w))) return 2;
  // Some of the words: more of them ranks higher (little words like "the" don't count)
  const real = tw.filter((w) => !['a', 'an', 'the', 'of', 'and'].includes(w));
  const hits = real.filter((w) => have.has(w)).length;
  return real.length ? hits / real.length : 0;
}

/** Best match first: the exact title, then titles that start with it, contain it, or have all its words.
 *  Within a group, movies and shows keep Radarr's and Sonarr's own order, taking turns. */
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
export function rank(term, list) {
  const score = (x) => matchScore(term, x.title);
  const seen = { movie: 0, show: 0 };
  return list.map((x) => ({ x, s: score(x), i: seen[x.type] = (seen[x.type] || 0) + 1 }))
    .sort((a, b) => b.s - a.s || a.i - b.i || (b.x.libraryId ? 1 : 0) - (a.x.libraryId ? 1 : 0))
    .map((r) => r.x);
}

/* ---------- Quality profiles and folders ---------- */

export const getOptions = remember(5 * 60000, async (kind) => {
  const { call } = client(kind);
  const [profiles, folders] = await Promise.all([call('/qualityprofile'), call('/rootfolder')]);
  return {
    profiles: (profiles || []).map((p) => ({ id: p.id, name: p.name })),
    folders: (folders || []).map((f) => ({ path: f.path, freeBytes: num(f.freeSpace) })),
  };
});

/** The profile and folder to use: the admin's choice from Settings → Requests, else the first of each. */
async function pick(kind, settings) {
  const opts = await getOptions(kind);
  const profile = opts.profiles.find((p) => p.id === settings.qualityProfileId) || opts.profiles[0];
  const folder = opts.folders.find((f) => f.path === settings.rootFolderPath) || opts.folders[0];
  if (!profile) throw new UpstreamError(`${NAME[kind]} has no quality profiles`, 400);
  if (!folder) throw new UpstreamError(`${NAME[kind]} has no root folder. Add one in ${NAME[kind]} → Settings → Media Management.`, 400);
  return { profile, folder };
}

/* ---------- Find or add ---------- */

/** The library id for a TMDB / TVDB id, if it's already in Radarr / Sonarr. */
export async function existing(kind, extId) {
  if (!isInt(extId)) throw new UpstreamError('Bad id', 400);
  const { call } = client(kind);
  const list = kind === 'movie' ? await call('/movie', { params: { tmdbId: extId } }) : await call('/series', { params: { tvdbId: extId } });
  const hit = (list || [])[0];
  return hit ? { libraryId: hit.id, title: hit.title } : null;
}

/** Adds a requested title and starts searching for it (unless `search` is false: an admin waiting for season packs). Returns its library id. */
export async function add(kind, extId, settings, { search = true } = {}) {
  if (!isInt(extId)) throw new UpstreamError('Bad id', 400);
  const { call } = client(kind);
  const { profile, folder } = await pick(kind, settings);

  if (kind === 'show') {
    const monitor = SHOW_MONITOR.includes(settings.monitor) ? settings.monitor : 'all';
    const s = ((await call('/series/lookup', { params: { term: `tvdb:${extId}` } })) || [])[0];
    if (!s) throw new UpstreamError('Sonarr couldn\'t find that show', 404);
    if (num(s.id) > 0) return { libraryId: s.id, title: s.title, alreadyAdded: true };
    const added = await call('/series', {
      method: 'POST',
      body: {
        ...s, qualityProfileId: profile.id, rootFolderPath: folder.path, monitored: true, seasonFolder: true,
        addOptions: { monitor, searchForMissingEpisodes: !!search, searchForCutoffUnmetEpisodes: false },
      },
    });
    return { libraryId: added.id, title: added.title };
  }

  const m = ((await call('/movie/lookup', { params: { term: `tmdb:${extId}` } })) || [])[0];
  if (!m) throw new UpstreamError('Radarr couldn\'t find that movie', 404);
  if (num(m.id) > 0) return { libraryId: m.id, title: m.title, alreadyAdded: true };
  const added = await call('/movie', {
    method: 'POST',
    body: {
      ...m, qualityProfileId: profile.id, rootFolderPath: folder.path, monitored: true, minimumAvailability: 'released',
      addOptions: { searchForMovie: !!search, monitor: 'movieOnly' },
    },
  });
  return { libraryId: added.id, title: added.title };
}

/* ---------- Where things are ---------- */

// "01:02:03" or "1.02:03:04" (days.hours:min:sec) → seconds
export function parseTimeLeft(t) {
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+)/.exec(String(t || ''));
  if (!m) return null;
  return num(m[1]) * 86400 + num(m[2]) * 3600 + num(m[3]) * 60 + num(m[4]);
}

export const queue = remember(2000, async (kind) => {
  const { call } = client(kind);
  // The ones it can't match to a title are left out unless you ask, and those are the ones that need a person most
  const params = kind === 'movie' ? { pageSize: '500', includeMovie: 'false', includeUnknownMovieItems: 'true' } : { pageSize: '500', includeSeries: 'false', includeEpisode: 'true', includeUnknownSeriesItems: 'true' };
  const data = await call('/queue', { params });
  return ((data && data.records) || []).map((r) => {
    const size = num(r.size);
    const left = num(r.sizeleft);
    return {
      queueId: num(r.id),
      libraryId: kind === 'movie' ? num(r.movieId) : num(r.seriesId),
      unknown: !(kind === 'movie' ? num(r.movieId) : num(r.seriesId)), // something it didn't ask for, or can't match
      episode: r.episode ? { season: num(r.episode.seasonNumber), number: num(r.episode.episodeNumber) } : null,
      title: r.title || '',
      percent: size > 0 ? Math.max(0, Math.min(100, Math.round(((size - left) / size) * 100))) : 0,
      sizeBytes: size,
      leftBytes: left,
      secondsLeft: parseTimeLeft(r.timeleft),
      status: String(r.status || '').toLowerCase(), // downloading, queued, paused, delay, completed, warning…
      state: String(r.trackedDownloadState || '').toLowerCase(), // downloading, importpending, importing, imported, failedpending, failed
      health: String(r.trackedDownloadStatus || '').toLowerCase(), // ok, warning, error
      client: r.downloadClient || '',
      downloadId: String(r.downloadId || ''), // SABnzbd's nzo_id or the torrent hash, to find it in the client
      protocol: r.protocol || '',
      problem: (r.statusMessages || []).flatMap((s) => s.messages || []).slice(0, 1)[0] || r.errorMessage || '',
      problems: [...new Set([...(r.statusMessages || []).flatMap((s) => ((s.messages || []).length ? s.messages : [s.title])), r.errorMessage].filter(Boolean).map((x) => String(x).slice(0, 300)))],
    };
  });
});

/** Take a download off Radarr/Sonarr's queue (and out of the client), block that release and look for another one.
 *  Gives back whether they'll search by themselves: "Redownload Failed" can be switched off in their settings. */
export const blockQueued = (kind, queueId) => removeQueued(kind, queueId, true);

/** The same, or without blocking it and looking for another (`again` false). */
export async function removeQueued(kind, queueId, again) {
  const { call } = client(kind);
  await call(`/queue/${queueId}`, { method: 'DELETE', params: { removeFromClient: 'true', blocklist: String(again), skipRedownload: String(!again) }, timeout: 20000 });
  queue.clear();
  if (!again) return false;
  const c = await call('/config/downloadclient').catch(() => null);
  return !(c && c.autoRedownloadFailed === false);
}

/* ---------- What Radarr and Sonarr say is wrong with themselves (System → Status over there) ---------- */

const healthOf = remember(60000, async (kind) => ((await client(kind).call('/health', { timeout: 8000 })) || [])
  .filter((x) => x && x.message && ['warning', 'error'].includes(String(x.type).toLowerCase()))
  .map((x) => ({
    app: kind === 'movie' ? 'radarr' : 'sonarr', appName: NAME[kind], level: String(x.type).toLowerCase() === 'error' ? 'bad' : 'warn', source: String(x.source || ''),
    message: String(x.message).replace(/\s+/g, ' ').trim().slice(0, 400), wiki: /^https:\/\/wiki\.servarr\.com\//.test(x.wikiUrl || '') ? x.wikiUrl : '',
  })).slice(0, 20));

/** Both lists together, errors first. One that doesn't answer is left out: the service itself is already shown as down. */
export async function health(connected) {
  const kinds = [connected.radarr ? 'movie' : null, connected.sonarr ? 'show' : null].filter(Boolean);
  const parts = await Promise.allSettled(kinds.map((k) => healthOf(k)));
  return { items: parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])).sort((a, b) => (a.level === 'bad' ? 0 : 1) - (b.level === 'bad' ? 0 : 1)) };
}

/** Has them check again now. Some of these are only looked at every few hours, so a fixed one can stay on the list. */
export async function recheck(connected) {
  const kinds = [connected.radarr ? 'movie' : null, connected.sonarr ? 'show' : null].filter(Boolean);
  const parts = await Promise.allSettled(kinds.map(async (kind) => {
    const { call } = client(kind);
    const cmd = await call('/command', { method: 'POST', body: { name: 'CheckHealth' } });
    for (let i = 0; i < 20 && cmd && cmd.id; i++) {
      const c = await call(`/command/${cmd.id}`).catch(() => null);
      if (!c || ['completed', 'failed'].includes(String(c.status).toLowerCase())) break;
      await new Promise((r) => { setTimeout(r, 700); });
    }
  }));
  healthOf.clear();
  const bad = parts.find((p) => p.status === 'rejected');
  if (bad) throw bad.reason;
  return health(connected);
}

export const movie = remember(10000, async (id) => {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  try {
    return await client('movie').call(`/movie/${id}`);
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
});

export const series = remember(10000, async (id) => {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  try {
    return await client('show').call(`/series/${id}`);
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
});

/** How often Radarr/Sonarr check their indexers for new copies (minutes). */
export const rssInterval = remember(10 * 60000, async (kind) => {
  const c = await client(kind).call('/config/indexer').catch(() => null);
  return num(c && c.rssSyncInterval, 15) || 15;
});

/* ---------- Coming up (next 7 days) ---------- */

export const calendar = remember(10 * 60000, async (connected) => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 7 * 86400000);
  const params = { start: start.toISOString(), end: end.toISOString(), unmonitored: 'false' };
  const items = [];
  const jobs = [];
  if (connected.sonarr) {
    jobs.push(client('show').call('/calendar', { params: { ...params, includeSeries: 'true' } }).then((list) => {
      for (const e of list || []) {
        items.push({ type: 'episode', at: e.airDateUtc, title: e.series ? e.series.title : e.title, detail: `S${e.seasonNumber} · E${e.episodeNumber}`, hasFile: !!e.hasFile, link: e.seriesId ? `#/show/${e.seriesId}` : null });
      }
    }));
  }
  if (connected.radarr) {
    jobs.push(client('movie').call('/calendar', { params }).then((list) => {
      for (const m of list || []) {
        const dates = [['Digital release', m.digitalRelease], ['Disc release', m.physicalRelease], ['In theaters', m.inCinemas]];
        const hit = dates.find(([, d]) => d && Date.parse(d) >= start.getTime() && Date.parse(d) < end.getTime());
        if (hit) items.push({ type: 'movie', at: hit[1], title: m.title, detail: hit[0], hasFile: !!m.hasFile, link: m.id ? `#/movie/${m.id}` : null });
      }
    }));
  }
  await Promise.allSettled(jobs);
  items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { items: items.slice(0, 12) };
});

/** Title, year and poster for one TMDB (movie) or TVDB (show) id, and whether it's already in the library. */
export const lookupOne = remember(60000, async (kind, extId) => {
  if (!isInt(extId)) throw new UpstreamError('Bad id', 400);
  const { call } = client(kind);
  const term = kind === 'movie' ? `tmdb:${extId}` : `tvdb:${extId}`;
  const hit = ((await call(kind === 'movie' ? '/movie/lookup' : '/series/lookup', { params: { term } })) || [])[0];
  if (!hit) throw new UpstreamError(`${NAME[kind]} couldn't find that title`, 404);
  return { title: hit.title, year: num(hit.year) || null, poster: poster(hit), libraryId: num(hit.id) || null, hasFile: !!hit.hasFile, rating: hit.certification || '' };
});
