// The right trailer for a show. In this order: an admin's own choice, the trailers TMDB lists for it, and then a YouTube
// search where a result has to pass strict rules (trailermatch.js). When nothing is sure there's no trailer: a missing
// one beats the trailer of a movie with the same name. TMDB comes straight from its API with a key, or through Seerr.

import * as store from './store.js';
import { svc } from './services/catalog.js';
import { client } from './services/arr.js';
import * as seerr from './services/seerr.js';
import * as ytfetch from './ytfetch.js';
import { askTmdb, tmdb } from './trailers.js';
import { fits, rank } from './trailermatch.js';
import { cached, num, request, UpstreamError } from './util.js';

/** What Sonarr says about a show, by its TVDB id: { title, year, network, tmdbId } or null */
const showInfo = cached(24 * 3600e3, async (tvdbId) => {
  if (!svc('sonarr')) throw new UpstreamError('no Sonarr', 404);
  const list = await client('show').call('/series/lookup', { params: { term: `tvdb:${tvdbId}` } });
  const s = (list || []).find((x) => num(x.tvdbId) === Number(tvdbId));
  if (!s) throw new UpstreamError('not found', 404);
  return { title: String(s.title || ''), year: num(s.year) || null, network: String(s.network || ''), tmdbId: num(s.tmdbId) || null };
});
const infoOf = (tvdbId) => showInfo(Number(tvdbId)).catch(() => null);

const tmdbVideos = (path) => askTmdb(`${path}/videos`).then((d) => ((d && d.results) || []).map((v) => ({ site: v.site, key: v.key, type: v.type, name: v.name, official: v.official, at: v.published_at })), () => []);

/** Every trailer and teaser TMDB lists for a show, best first */
const listed = cached(3600e3, async (tvdbId, tmdbHint) => {
  const info = await infoOf(tvdbId);
  let id = tmdbHint || (info && info.tmdbId);
  if (!id && tmdb.ready()) id = await askTmdb(`/find/${tvdbId}?external_source=tvdb_id`).then((d) => num(d && d.tv_results && d.tv_results[0] && d.tv_results[0].id), () => 0);
  if (!id) throw new UpstreamError('none', 404);
  const opts = { show: true, year: info && info.year };
  let all = [];
  if (tmdb.ready()) {
    all = await tmdbVideos(`/tv/${id}`);
    // The first season's own trailer, when the show itself only has teasers or trailers for later seasons
    if (!(rank(all, opts)[0]?.score >= 30)) all = [...all, ...(await tmdbVideos(`/tv/${id}/season/1`)).map((v) => ({ ...v, name: /season/i.test(v.name || '') ? v.name : `${v.name || 'Trailer'} (Season 1)` }))];
  }
  if (svc('seerr')) all = [...all, ...await seerr.videos('show', id).catch(() => [])];
  const seen = new Set();
  const out = rank(all, opts).filter((v) => !seen.has(v.key) && seen.add(v.key));
  // Nothing isn't kept, so connecting Seerr or adding a key later works straight away
  if (!out.length) throw new UpstreamError('none', 404);
  return out;
});
const listedFor = (tvdbId, tmdbHint) => listed(Number(tvdbId), tmdbHint ? Number(tmdbHint) : null).catch(() => []);

/** YouTube's results for a show's trailer, each with how well it fits (0: not this show's trailer, or no way to tell) */
const searched = cached(24 * 3600e3, async (title, year, network) => {
  const name = title.replace(/\s*\((?:19|20)\d\d\)$/, '');
  const hits = await ytfetch.search(`${name} ${network || `${year || ''} series`} official trailer`.replace(/\s+/g, ' '));
  return hits.map((v) => ({ ...v, score: fits(v, { title, year, network }) })).sort((a, b) => b.score - a.score);
});
let searchFailed = 0; // YouTube turned us away: leave it alone for ten minutes
async function search(info) {
  if (!info || !info.title || !ytfetch.enabled() || Date.now() - searchFailed < 10 * 60e3) return [];
  try { return await searched(info.title, info.year, info.network); } catch { searchFailed = Date.now(); return []; }
}

const oembed = () => process.env.SB_OEMBED_URL || 'https://www.youtube.com/oembed';
/** A video's own title and channel, from YouTube: { title, channel }, { gone: true } when it can't be watched, or null when YouTube didn't answer */
export const videoInfo = (id) => looked(id).catch(() => null);
const looked = cached(24 * 3600e3, async (id) => {
  const res = await request(`${oembed()}?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { timeout: 4000, service: 'YouTube', raw: true });
  if ([400, 401, 403, 404].includes(res.status)) { await res.body?.cancel(); return { gone: true }; } // removed, private, or not allowed outside YouTube
  if (!res.ok) { await res.body?.cancel(); throw new UpstreamError('YouTube didn\'t answer', 502); }
  const d = await res.json();
  return { title: String(d.title || '').slice(0, 200), channel: String(d.author_name || '').slice(0, 100) };
});

/** A show's trailer: the one TMDB lists, or a YouTube result that has to be this show's. null when nothing is sure. */
export async function forShow(tvdbId, tmdbHint) {
  const mine = pickOf(tvdbId);
  if (mine) return mine === 'none' ? null : mine;
  for (const v of (await listedFor(tvdbId, tmdbHint)).slice(0, 4)) {
    if (!(await videoInfo(v.key))?.gone) return v.key;
  }
  const hit = (await search(await infoOf(tvdbId)))[0];
  return hit && hit.score ? hit.id : null;
}

/* An admin's choice for one show, by its TVDB id: a video id, or "none" for no trailer at all */
const picks = () => (store.get().trailers || {}).picked || {};
export const pickOf = (tvdbId) => picks()[Number(tvdbId)] || null;
export function pick(tvdbId, video) {
  const db = store.get();
  db.trailers = db.trailers || {};
  db.trailers.picked = { ...picks() };
  if (video) db.trailers.picked[Number(tvdbId)] = video; else delete db.trailers.picked[Number(tvdbId)];
  store.save();
}

/** A YouTube link or video id someone typed → the id, or null */
export function videoIdOf(text) {
  const t = String(text || '').trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  const m = /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/(.*)$/i.exec(t);
  const id = m && (/(?:^|[?&])v=([\w-]{11})(?![\w-])/.exec(m[1]) || /^(?:(?:embed|shorts|live|v)\/)?([\w-]{11})(?![\w-])/.exec(m[1]));
  return id ? id[1] : null;
}

/** Could this video be the show's trailer? true when TMDB lists it or it passes the rules, false when not, null when YouTube didn't answer. */
export async function belongs(tvdbId, tmdbHint, video) {
  if (pickOf(tvdbId) === video) return true;
  if ((await listedFor(tvdbId, tmdbHint)).some((v) => v.key === video)) return true;
  const v = await videoInfo(video);
  if (!v || v.gone) return null; // it may well have been the right one before YouTube lost it
  const info = await infoOf(tvdbId);
  return info ? fits(v, info) > 0 : null;
}

/** For the admin's list to choose from: what TMDB lists, then YouTube's results, the ones that fit first */
export async function choices(tvdbId, tmdbHint) {
  const [official, hits] = await Promise.all([listedFor(tvdbId, tmdbHint), infoOf(tvdbId).then(search)]);
  const seen = new Set(official.map((v) => v.key));
  return {
    picked: pickOf(tvdbId), searched: ytfetch.enabled(),
    videos: [...official.slice(0, 12).map((v) => ({ id: v.key, title: String(v.name || 'Trailer').slice(0, 200), channel: '', from: 'tmdb', sure: true })),
      ...hits.filter((v) => !seen.has(v.id)).slice(0, 10).map((v) => ({ id: v.id, title: v.title, channel: v.channel, seconds: v.seconds, from: 'youtube', sure: v.score > 0 }))],
  };
}

/** A new TMDB key, or a choice of the admin's: look again */
export function forget() {
  listed.clear();
  searchFailed = 0;
}
