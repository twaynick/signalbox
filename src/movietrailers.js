// The right trailer for a movie in the library: an admin's choice, the one Radarr has, the ones TMDB lists (straight from
// its API with a key, or through Seerr), and only then a YouTube search with rules (judgeMovie in trailermatch.js).
// x is always a movie from library.allMovies().

import { svc } from './services/catalog.js';
import * as seerr from './services/seerr.js';
import * as ytfetch from './ytfetch.js';
import { askTmdb, tmdb } from './trailers.js';
import { videoInfo, youtube } from './showtrailers.js';
import { pickOf } from './trailerpicks.js';
import { judgeMovie, rank } from './trailermatch.js';
import { cached, UpstreamError } from './util.js';

const YT = /^[\w-]{6,20}$/;

/** Every trailer and teaser TMDB lists for a movie, best first */
const listed = cached(3600e3, async (tmdbId) => {
  const all = [
    ...(tmdb.ready() ? await askTmdb(`/movie/${tmdbId}/videos`).then((d) => (d && d.results) || [], () => []) : []),
    ...(svc('seerr') ? await seerr.videos('movie', tmdbId).catch(() => []) : []),
  ];
  const seen = new Set();
  const out = rank(all).filter((v) => !seen.has(v.key) && seen.add(v.key));
  if (!out.length) throw new UpstreamError('none', 404); // not kept, so connecting Seerr later works straight away
  return out;
});
const listedFor = (x) => listed(Number(x.tmdbId)).catch(() => []);

async function search(x) {
  const hits = await youtube(`${x.title} ${x.year || ''} official trailer`);
  return hits.map((v) => ({ ...v, sure: judgeMovie(v, x) === 'yes' && !(v.seconds < 15 || v.seconds > 330) })).sort((a, b) => b.sure - a.sure);
}

/** A movie's trailer, or null when nothing is sure */
export async function forMovie(x) {
  const mine = pickOf('movie', x.tmdbId);
  if (mine) return mine === 'none' ? null : mine;
  const there = async (id) => !(await videoInfo(id))?.gone;
  if (YT.test(x.radarrTrailer || '') && await there(x.radarrTrailer)) return x.radarrTrailer;
  for (const v of (await listedFor(x)).slice(0, 4)) if (await there(v.key)) return v.key;
  const hit = (await search(x)).find((v) => v.sure && v.verified);
  return hit ? hit.id : null;
}

/** Could this video be the movie's trailer? true, false, or null when there's no telling */
export async function belongs(x, video) {
  if (pickOf('movie', x.tmdbId) === video || x.radarrTrailer === video) return true;
  if ((await listedFor(x)).some((v) => v.key === video)) return true;
  const v = await videoInfo(video);
  if (!v || v.gone) return null;
  return { yes: true, no: false }[judgeMovie(v, x)] ?? null;
}

/** For the admin's list to choose from: Radarr's, what TMDB lists, then YouTube's results */
export async function choices(x) {
  const [official, hits] = await Promise.all([listedFor(x), search(x)]);
  const out = official.slice(0, 12).map((v) => ({ id: v.key, title: String(v.name || 'Trailer').slice(0, 200), channel: '', from: 'tmdb', sure: true }));
  if (YT.test(x.radarrTrailer || '') && !out.some((v) => v.id === x.radarrTrailer)) {
    const v = await videoInfo(x.radarrTrailer);
    if (!v?.gone) out.unshift({ id: x.radarrTrailer, title: (v && v.title) || 'Trailer', channel: '', from: 'radarr', sure: true });
  }
  const seen = new Set(out.map((v) => v.id));
  return {
    picked: pickOf('movie', x.tmdbId), searched: ytfetch.enabled(),
    videos: [...out, ...hits.filter((v) => !seen.has(v.id)).slice(0, 10).map((v) => ({ id: v.id, title: v.title, channel: v.channel, seconds: v.seconds, from: 'youtube', sure: v.sure }))],
  };
}

export const forget = () => listed.clear();
