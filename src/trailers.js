// Trailers for any movie or show, owned or not: a YouTube video id, found in this order:
//   1. Radarr (movies only: it keeps the trailer TMDB lists)
//   2. Seerr / Overseerr / Jellyseerr, if connected (movies and shows, from TMDB)
//   3. TMDB itself, if the admin added a free TMDB API key under Settings → Video playback
// Trailer files kept next to the movie (see extras.js) are played instead of these where they exist.

import * as store from './store.js';
import { svc } from './services/catalog.js';
import { client } from './services/arr.js';
import * as seerr from './services/seerr.js';
import * as ytfetch from './ytfetch.js';
import { cached, isInt, num, request, UpstreamError } from './util.js';

const YT = /^[\w-]{6,20}$/;
const tmdbBase = () => process.env.SB_TMDB_URL || 'https://api.themoviedb.org/3';

export const settings = () => {
  const s = store.get().trailers || {};
  return { hasKey: !!s.tmdbKey, fetch: s.fetch !== false, fetchOff: (process.env.SB_YTDLP || '').toLowerCase() === 'off', youtube: ytfetch.diag() };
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

function askTmdb(path) {
  const key = (store.get().trailers || {}).tmdbKey;
  // v4 read tokens are long JWTs (Bearer); v3 keys are 32 hex characters (?api_key=)
  const bearer = key.length > 40;
  const url = `${tmdbBase()}${path}${bearer ? '' : `${path.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(key)}`}`;
  return request(url, { timeout: 6000, service: 'TMDB', headers: bearer ? { Authorization: `Bearer ${key}` } : {} });
}
async function fromTmdb(kind, tmdbId) {
  if (!tmdb.ready()) return null;
  const d = await askTmdb(`/${kind === 'movie' ? 'movie' : 'tv'}/${tmdbId}/videos`).catch(() => null);
  return pickVideo(d && d.results);
}

/** TMDB itself, for the Trending list (discover.js), when the admin saved a key. */
export const tmdb = {
  ready: () => !!(store.get().trailers || {}).tmdbKey,
  /** Who's in it: name, part and photo, top billing first */
  async cast(kind, tmdbId) {
    const d = await askTmdb(`/${kind === 'movie' ? 'movie' : 'tv'}/${tmdbId}/credits`);
    return ((d && d.cast) || []).slice(0, 15).map((c) => ({ id: num(c.id) || null, name: String(c.name || ''), role: String(c.character || ''), photo: seerr.TMDB_FACE(c.profile_path) }));
  },
  /** One episode: when it aired, who's in it, its guest stars and its crew. null when TMDB doesn't have it. */
  async episode(tmdbId, season, number) {
    const d = await askTmdb(`/tv/${tmdbId}/season/${season}/episode/${number}?append_to_response=credits`).catch((err) => { if (err.status === 404) return null; throw err; });
    if (!d) return null;
    const c = d.credits || {};
    const people = (list) => (list || []).map((x) => ({ id: num(x.id) || null, name: String(x.name || ''), role: String(x.character || ''), photo: seerr.TMDB_FACE(x.profile_path) }));
    return { at: Date.parse(d.air_date) || 0, cast: people(c.cast).slice(0, 15), guests: people(c.guest_stars || d.guest_stars), crew: (c.crew || d.crew || []).map((x) => ({ job: String(x.job || ''), name: String(x.name || '') })) };
  },
  /** Someone's details and everything they've been in */
  async person(id) {
    const d = await askTmdb(`/person/${id}?append_to_response=combined_credits`);
    if (!d || !d.name) throw new UpstreamError('Couldn\'t find that person', 404);
    return { person: d, credits: d.combined_credits };
  },
  /** What it's about, in TMDB's keywords ("christmas", "time travel") */
  async keywords(kind, tmdbId) {
    const d = await askTmdb(`/${kind === 'movie' ? 'movie' : 'tv'}/${num(tmdbId)}/keywords`);
    return ((d && (d.keywords || d.results)) || []).map((k) => String((k && k.name) || '').toLowerCase()).filter(Boolean);
  },
  tvdbOf: (tmdbId) => askTmdb(`/tv/${tmdbId}/external_ids`).then((d) => num(d && d.tvdb_id)),
  /** Trending this week: TMDB ids for movies, TheTVDB ids for shows */
  async trending(kind) {
    const pages = await Promise.all([1, 2].map((n) => askTmdb(`/trending/${kind === 'movie' ? 'movie' : 'tv'}/week?page=${n}`)));
    const ids = pages.flatMap((p) => (p && p.results) || []).filter((x) => isInt(x.id) && !x.adult && !x.softcore).map((x) => Number(x.id));
    if (kind === 'movie') return [...new Set(ids)];
    const out = [];
    for (let i = 0; i < ids.length; i += 6) {
      out.push(...await Promise.all(ids.slice(i, i + 6).map((id) => tmdb.tvdbOf(id).catch(() => 0))));
    }
    return [...new Set(out.filter(Boolean))];
  },
};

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
