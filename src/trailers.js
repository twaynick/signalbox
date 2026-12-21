// Trailers for any movie or show, owned or not: a YouTube video id, found in this order:
//   1. Radarr (movies only: it keeps the trailer TMDB lists)
//   2. Seerr / Overseerr / Jellyseerr, if connected (movies and shows, from TMDB)
//   3. TMDB itself, if the admin added a free TMDB API key under Settings → Video playback
// Trailer files kept next to the movie (see extras.js) are played instead of these where they exist.

import * as store from './store.js';
import { svc } from './services/catalog.js';
import { client } from './services/arr.js';
import * as seerr from './services/seerr.js';
import { cached, isInt, num, request, UpstreamError } from './util.js';

const YT = /^[\w-]{6,20}$/;
const tmdbBase = () => process.env.SB_TMDB_URL || 'https://api.themoviedb.org/3';

export const settings = () => {
  const s = store.get().trailers || {};
  return { hasKey: !!s.tmdbKey, fetch: s.fetch !== false, fetchOff: (process.env.SB_YTDLP || '').toLowerCase() === 'off' };
};
export function save(b) {
  const db = store.get();
  db.trailers = db.trailers || {};
  if (typeof b.tmdbKey === 'string') {
    const k = b.tmdbKey.trim();
    if (k && !/^[\w.-]{16,400}$/.test(k)) throw new UpstreamError('That doesn\'t look like a TMDB API key', 400);
    if (k) db.trailers.tmdbKey = k; else delete db.trailers.tmdbKey;
  }
  if (typeof b.fetch === 'boolean') db.trailers.fetch = b.fetch;
  store.save();
  found.clear();
  return settings();
}

/** The best of a list of TMDB-style videos: YouTube, official trailers first, then teasers. */
export function pickVideo(list) {
  const yt = (list || []).filter((v) => v && /youtube/i.test(v.site || '') && YT.test(v.key || ''));
  const score = (v) => (/^trailer$/i.test(v.type || '') ? 4 : /teaser/i.test(v.type || '') ? 2 : 0) + (v.official === false ? 0 : 1) + (/official trailer/i.test(v.name || '') ? 1 : 0);
  yt.sort((a, b) => score(b) - score(a));
  return yt[0] ? yt[0].key : null;
}

/** A show's TMDB id from its TVDB id (Sonarr knows both). */
async function showTmdb(tvdbId) {
  if (!svc('sonarr')) return null;
  const list = await client('show').call('/series/lookup', { params: { term: `tvdb:${tvdbId}` } }).catch(() => null);
  return num(list && list[0] && list[0].tmdbId) || null;
}

async function fromRadarr(tmdbId) {
  if (!svc('radarr')) return null;
  const list = await client('movie').call('/movie/lookup', { params: { term: `tmdb:${tmdbId}` } }).catch(() => null);
  const m = list && list[0];
  return m && YT.test(m.youTubeTrailerId || '') ? m.youTubeTrailerId : null;
}

async function fromTmdb(kind, tmdbId) {
  const key = (store.get().trailers || {}).tmdbKey;
  if (!key) return null;
  // v4 read tokens are long JWTs (Bearer); v3 keys are 32 hex characters (?api_key=)
  const bearer = key.length > 40;
  const url = `${tmdbBase()}/${kind === 'movie' ? 'movie' : 'tv'}/${tmdbId}/videos${bearer ? '' : `?api_key=${encodeURIComponent(key)}`}`;
  const d = await request(url, { timeout: 6000, service: 'TMDB', headers: bearer ? { Authorization: `Bearer ${key}` } : {} }).catch(() => null);
  return pickVideo(d && d.results);
}

/** kind movie|show, extId = TMDB id (movies) or TVDB id (shows), like everywhere else in SignalBox. Kept a day. */
const found = cached(24 * 3600e3, async (kind, extId, tmdbHint) => {
  const tmdbId = kind === 'movie' ? extId : (tmdbHint || await showTmdb(extId));
  if (kind === 'movie') {
    const r = await fromRadarr(tmdbId);
    if (r) return r;
  }
  if (tmdbId && svc('seerr')) {
    const r = pickVideo(await seerr.videos(kind, tmdbId).catch(() => null));
    if (r) return r;
  }
  const t = tmdbId ? await fromTmdb(kind, tmdbId) : null;
  // Nothing found isn't kept, so connecting Seerr or adding a key later works straight away
  if (!t) throw new UpstreamError('none', 404);
  return t;
});

/** { youtube } for a movie or show, or { youtube: null, why } when nothing could look one up. */
export async function find(kind, extId, tmdbHint) {
  if (!['movie', 'show'].includes(kind) || !isInt(extId)) throw new UpstreamError('Bad id', 400);
  const youtube = await found(kind, Number(extId), tmdbHint ? Number(tmdbHint) : null).catch(() => null);
  if (youtube) return { youtube };
  const canLook = kind === 'movie' ? (svc('radarr') || svc('seerr') || settings().hasKey) : (svc('seerr') || settings().hasKey);
  return { youtube: null, why: canLook ? 'No trailer found for this one' : 'Show trailers need Seerr connected, or a TMDB key in Settings → Video playback' };
}
