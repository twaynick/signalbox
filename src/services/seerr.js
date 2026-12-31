// Seerr (the merged Overseerr / Jellyseerr; either of the older two works the same way).
// SignalBox shows its requests on the Requests page next to its own, and approves or declines
// the pending ones there. API: /api/v1, X-Api-Key header (Settings → General → API Key).

import { svc } from './catalog.js';
import { cached, isInt, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); };

function call(path, conn, opts = {}) {
  const s = conn || svc('seerr');
  if (!s) throw new UpstreamError('Seerr isn\'t connected', 400);
  return request(`${s.url}/api/v1${path}`, { timeout: 5000, ...opts, service: 'Seerr', headers: { 'X-Api-Key': s.key || '' } });
}

function friendly(err, conn) {
  if (/answered 401|answered 403/.test(err.message)) return new UpstreamError('Seerr refused the API key. Copy it from Settings → General → API Key.', 400);
  if (/unreachable|timed out/.test(err.message)) return new UpstreamError(`Can't reach Seerr at ${conn.url}`, 400);
  if (/answered 404/.test(err.message)) return new UpstreamError('That address answered, but it isn\'t Seerr, Overseerr or Jellyseerr', 400);
  return err;
}

export async function test(conn) {
  try {
    const st = await call('/status', conn);
    if (!st || !st.version) throw new UpstreamError('That doesn\'t look like Seerr, Overseerr or Jellyseerr', 400);
    const count = await call('/request/count', conn); // needs the key; /status doesn't
    return { version: st.version, pending: num(count && count.pending) };
  } catch (err) {
    throw friendly(err, conn);
  }
}

// 1 pending, 2 approved, 3 declined, 4 failed, 5 completed
const STATUS = { 1: 'pending', 2: 'approved', 3: 'denied', 4: 'approved', 5: 'approved' };
const TMDB_POSTER = (p) => (p && /^\/[\w.-]+$/.test(p) ? `https://image.tmdb.org/t/p/w500${p}` : null);
export const TMDB_FACE = (p) => (p && /^\/[\w.-]+$/.test(p) ? `https://image.tmdb.org/t/p/w185${p}` : null);

/** Title, year and poster from Seerr's own TMDB lookups; they rarely change, so keep them a day. */
const details = cached(24 * 3600e3, async (kind, tmdbId) => {
  if (!isInt(tmdbId)) return null;
  const d = await call(kind === 'movie' ? `/movie/${tmdbId}` : `/tv/${tmdbId}`).catch(() => null);
  if (!d) return null;
  const date = kind === 'movie' ? d.releaseDate : d.firstAirDate;
  return { title: String((kind === 'movie' ? d.title : d.name) || '').slice(0, 200), year: num(String(date || '').slice(0, 4)) || null, poster: TMDB_POSTER(d.posterPath) };
});

/** TMDB's videos for a movie or show (YouTube trailers, teasers…), for trailers.js. */
export async function videos(kind, tmdbId) {
  if (!isInt(tmdbId)) return [];
  const d = await call(kind === 'movie' ? `/movie/${tmdbId}` : `/tv/${tmdbId}`);
  return ((d && d.relatedVideos) || []).map((v) => ({ site: v.site, key: v.key, type: v.type, name: v.name }));
}

/** TMDB's keywords for a movie or show ("christmas", "time travel"), for categories.js */
export async function keywords(kind, tmdbId) {
  const d = await call(kind === 'movie' ? `/movie/${num(tmdbId)}` : `/tv/${num(tmdbId)}`);
  return ((d && d.keywords) || []).map((k) => String((k && k.name) || '').toLowerCase()).filter(Boolean);
}

/** Ids of what's trending on TMDB: TMDB ids for movies, TheTVDB ids for shows (what Radarr and Sonarr go by). */
export async function trending(kind) {
  // The list mixes movies, shows and people, so a few pages make enough of each
  const pages = await Promise.all([1, 2, 3].map((n) => call(`/discover/trending?page=${n}`, null, { timeout: 15000 })));
  const hits = pages.flatMap((p) => (p && p.results) || []).filter((x) => x.mediaType === (kind === 'movie' ? 'movie' : 'tv') && isInt(x.id) && !x.adult);
  if (kind === 'movie') return [...new Set(hits.map((x) => num(x.id)))];
  const out = [];
  for (let i = 0; i < hits.length; i += 6) {
    out.push(...await Promise.all(hits.slice(i, i + 6).map(async (x) => num(x.mediaInfo && x.mediaInfo.tvdbId) || tvdbOf(num(x.id)).catch(() => 0))));
  }
  return [...new Set(out.filter(Boolean))];
}
/** Who's in it: name, part and photo, top billing first */
export async function cast(kind, tmdbId) {
  if (!isInt(tmdbId)) return [];
  const d = await call(kind === 'movie' ? `/movie/${tmdbId}` : `/tv/${tmdbId}`);
  return ((d && d.credits && d.credits.cast) || []).slice(0, 15).map((c) => ({ id: num(c.id) || null, name: String(c.name || ''), role: String(c.character || ''), photo: TMDB_FACE(c.profilePath) }));
}
/** Someone's details and everything they've been in, as Seerr gives them (people.js sorts it out) */
export async function person(id) {
  const [who, credits] = await Promise.all([call(`/person/${id}`, null, { timeout: 10000 }), call(`/person/${id}/combined_credits`, null, { timeout: 10000 })]);
  if (!who || !who.name) throw new UpstreamError('Couldn\'t find that person', 404);
  return { person: who, credits };
}
export const tvdbOf = cached(24 * 3600e3, async (tmdbId) => {
  const d = await call(`/tv/${tmdbId}`);
  const id = num(d && d.externalIds && d.externalIds.tvdbId);
  if (!id) throw new UpstreamError('No TheTVDB id', 404); // not kept, so it's found once Seerr has one
  return id;
});

/** Approved requests since `from`, without looking up titles: { type, ids, names, createdAt } */
export const requestsSince = remember(5 * 60000, async (from) => {
  const out = [];
  for (let skip = 0; skip < 5000; skip += 100) {
    const list = ((await call(`/request?take=100&skip=${skip}&filter=all&sort=added`, null, { timeout: 8000 })) || {}).results || [];
    for (const r of list) {
      const media = r.media || {};
      const by = r.requestedBy || {};
      const createdAt = Date.parse(r.createdAt) || 0;
      if (createdAt < from || r.status === 1 || r.status === 3) continue;
      out.push({ type: r.type === 'tv' || media.mediaType === 'tv' ? 'show' : 'movie', ids: { tmdb: num(media.tmdbId) || undefined, tvdb: num(media.tvdbId) || undefined, imdb: media.imdbId || undefined },
        names: [by.displayName, by.username, by.plexUsername, by.jellyfinUsername].filter(Boolean), createdAt });
    }
    if (list.length < 100 || (Date.parse(list.at(-1).createdAt) || 0) < from) break;
  }
  return out;
});

/** Up to 100 requests, newest first, with titles. */
export const requests = remember(30000, async () => {
  const d = await call('/request?take=100&skip=0&filter=all&sort=added', null, { timeout: 8000 });
  const list = (d && d.results) || [];
  const out = [];
  // A few at a time, so a long list doesn't hit Seerr with 100 lookups at once
  for (let i = 0; i < list.length; i += 8) {
    out.push(...await Promise.all(list.slice(i, i + 8).map(async (r) => {
      const media = r.media || {};
      const type = r.type === 'tv' || media.mediaType === 'tv' ? 'show' : 'movie';
      const info = (await details(type, num(media.tmdbId))) || {};
      const by = r.requestedBy || {};
      return {
        source: 'seerr', sourceId: String(num(r.id)), seerrId: num(r.id),
        type, title: info.title || `TMDB ${media.tmdbId}`, year: info.year || null, poster: info.poster || null,
        ids: { tmdb: num(media.tmdbId) || undefined, tvdb: num(media.tvdbId) || undefined, imdb: media.imdbId || undefined },
        status: STATUS[r.status] || 'approved', failed: r.status === 4, is4k: !!r.is4k,
        seasons: type === 'show' ? (r.seasons || []).map((s) => num(s.seasonNumber)).filter((n) => n > 0) : [],
        createdAt: Date.parse(r.createdAt) || 0,
        who: { name: by.displayName || by.username || by.plexUsername || by.jellyfinUsername || '', seerrId: num(by.id) },
      };
    })));
  }
  return out;
});

async function decide(id, what) {
  if (!isInt(id)) throw new UpstreamError('Bad request id', 400);
  await call(`/request/${id}/${what}`, null, { method: 'POST' });
  clearCaches();
  return { ok: true };
}
/** Sends a failed request to Radarr or Sonarr again. Seerr marks it approved, and failed again if that goes wrong too. */
export async function retry(id) {
  const r = (await requests()).find((x) => x.seerrId === Number(id));
  if (!r || !r.failed) throw new UpstreamError('That request isn\'t marked as failed in Seerr any more', 409);
  await call(`/request/${r.seerrId}/retry`, null, { method: 'POST', timeout: 15000 });
  clearCaches();
  return { ok: true };
}
export const approve = (id) => decide(id, 'approve');
export const decline = (id) => decide(id, 'decline');

/* ---------- Issues: what people say is wrong with something in the library ---------- */

const ISSUE = { 1: 'video', 2: 'audio', 3: 'subtitles', 4: 'other' };
const nameOf = (u) => String((u && (u.displayName || u.username || u.plexUsername || u.jellyfinUsername)) || '').slice(0, 100);
const TEXT = 4000;
const notFound = (err) => (/answered (404|500)/.test(err.message) ? new UpstreamError('Seerr doesn\'t have that one any more', 404) : err);

async function issueShape(x) {
  const media = x.media || {};
  const type = media.mediaType === 'tv' ? 'show' : 'movie';
  const info = (await details(type, num(media.tmdbId))) || {};
  const said = x.comments || [];
  return {
    id: num(x.id), open: x.status !== 2, about: ISSUE[x.issueType] || 'other', type, title: info.title || `TMDB ${media.tmdbId}`, year: info.year || null, poster: info.poster || null,
    ids: { tmdb: num(media.tmdbId) || undefined, tvdb: num(media.tvdbId) || undefined, imdb: media.imdbId || undefined },
    // 0 means the whole show, or the whole season
    season: type === 'show' ? num(x.problemSeason) || null : null, episode: type === 'show' ? num(x.problemEpisode) || null : null,
    who: { name: nameOf(x.createdBy), seerrId: num(x.createdBy && x.createdBy.id) }, createdAt: Date.parse(x.createdAt) || 0, updatedAt: Date.parse(x.updatedAt) || 0,
    message: String((said[0] && said[0].message) || '').slice(0, TEXT), replies: Math.max(0, said.length - 1),
  };
}

/** Reported problems, the newest first: { items, total }. `which` is open or resolved. Versions from before Seerr had them give an empty list. */
export const issues = remember(20000, async (which = 'open') => {
  const d = await call(`/issue?take=50&skip=0&sort=added&filter=${which === 'resolved' ? 'resolved' : 'open'}`, null, { timeout: 8000 }).catch((err) => { if (/answered 404/.test(err.message)) return null; throw err; });
  const list = (d && d.results) || [];
  const items = [];
  for (let i = 0; i < list.length; i += 8) items.push(...await Promise.all(list.slice(i, i + 8).map(issueShape)));
  return { items, total: num(d && d.pageInfo && d.pageInfo.results, items.length) };
});

/** One of them with everything that was said. (The list doesn't say who wrote what.) */
export async function issue(id) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const x = await call(`/issue/${id}`).catch((err) => { throw notFound(err); });
  if (!x || !x.id) throw new UpstreamError('Seerr doesn\'t have that one any more', 404);
  return { ...await issueShape(x), comments: (x.comments || []).slice(0, 200).map((c) => ({ id: num(c.id), who: nameOf(c.user), message: String(c.message || '').slice(0, TEXT), at: Date.parse(c.createdAt) || 0 })) };
}

export async function replyIssue(id, message) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  const text = String(message || '').trim();
  if (!text) throw new UpstreamError('Write something first', 400);
  if (text.length > 2000) throw new UpstreamError('That\'s too long. Keep it under 2,000 characters.', 400);
  await call(`/issue/${id}/comment`, null, { method: 'POST', body: { message: text }, timeout: 15000 }).catch((err) => { throw notFound(err); });
  issues.clear();
}

export async function markIssue(id, open) {
  if (!isInt(id)) throw new UpstreamError('Bad id', 400);
  await call(`/issue/${id}/${open ? 'open' : 'resolved'}`, null, { method: 'POST', timeout: 15000 }).catch((err) => { throw notFound(err); });
  issues.clear();
}
