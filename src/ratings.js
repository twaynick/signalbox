// Each person's star ratings, and what SignalBox makes of them: the "Picked for you" row, and a nudge to More like this.
//
// It only ever picks from your own library, and nothing about it leaves the server. A rating goes by the title's TMDB
// or TVDB number and keeps a few facts about it (genres, series, studio), so it still counts after the file is deleted,
// and it's back on the page if you add the title again.

import * as store from './store.js';
import * as library from './library.js';
import { userById } from './auth.js';
import { svc } from './services/catalog.js';
import { UpstreamError } from './util.js';

const WEIGHT = [0, -2, -1, 0.25, 1, 2]; // by stars: three is fine, but says little
const ROW = 20;

const keyOf = (kind, x) => `${kind}:${(kind === 'movie' ? x.tmdbId : x.tvdbId) || `id${x.id}`}`;
const mineOf = (user) => (store.get().ratings || {})[user.id] || {};
const listOf = (kind) => (!svc(kind === 'movie' ? 'radarr' : 'sonarr') ? [] : kind === 'movie' ? library.allMovies() : library.allShows());

/** The stars someone gave a title in the library (1 to 5), or 0. */
export async function of(user, kind, id) {
  const x = (await listOf(kind)).find((y) => y.id === Number(id));
  const r = x && mineOf(user)[keyOf(kind, x)];
  return r ? r.s : 0;
}

/** Rates a movie or show, or takes the rating off (0). */
export async function rate(user, kind, id, body) {
  const s = body.stars;
  if (!Number.isInteger(s) || s < 0 || s > 5) throw new UpstreamError('Pick 1 to 5 stars', 400);
  const x = (await listOf(kind)).find((y) => y.id === Number(id));
  if (!x) throw new UpstreamError(kind === 'movie' ? 'That movie isn\'t in Radarr' : 'That show isn\'t in Sonarr', 404);
  if (!library.ratingOk(user, x.rating)) throw new UpstreamError('That one isn\'t available on this profile', 403);
  if (!userById(user.id)) throw new UpstreamError('Sign in again', 401); // removed while this was on its way
  const mine = ((store.get().ratings ||= {})[user.id] ||= {});
  const key = keyOf(kind, x);
  if (s) {
    mine[key] = { s, at: Date.now(), title: x.title, year: x.year, genres: x.allGenres, rating: x.rating,
      ...(x.collection ? { collection: x.collection } : {}), ...(x.studio ? { studio: x.studio } : {}), ...(x.network ? { network: x.network } : {}) };
  } else delete mine[key];
  store.save();
  return { ok: true, stars: s, rated: Object.keys(mine).length };
}

/** What their ratings say: how much they like each genre (-2 to 2), and the titles they liked and didn't. */
export function taste(user) {
  const rated = Object.entries(mineOf(user)).map(([key, r]) => ({ ...r, key, kind: key.split(':')[0], allGenres: r.genres || [], w: WEIGHT[r.s] || 0 }));
  const sums = new Map();
  for (const r of rated) {
    for (const g of new Set(r.allGenres.map((x) => x.toLowerCase()))) {
      const a = sums.get(g) || { w: 0, n: 0 };
      a.w += r.w; a.n++;
      sums.set(g, a);
    }
  }
  return {
    stars: new Map(rated.map((r) => [r.key, r.s])),
    liked: rated.filter((r) => r.w >= 1), disliked: rated.filter((r) => r.w <= -1),
    // One rating is a hint, ten are a taste: a genre rated only once counts for less
    genres: new Map([...sums].map(([g, a]) => [g, a.w / (a.n + 1.5)])),
  };
}

/** How much they tend to like a title's genres, -2 to 2 (0 when nothing is known) */
function fondness(t, x) {
  const all = x.allGenres.map((g) => t.genres.get(g.toLowerCase()) || 0);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0;
}

/** For More like this: what to multiply a title's likeness by. Exactly 1 for someone who hasn't rated anything. */
export function tilt(t, kind, x) {
  if (!t.stars.size) return 1;
  const s = t.stars.get(keyOf(kind, x));
  if (s && s <= 2) return 0.3; // they've seen it and didn't like it
  return 1 + fondness(t, x) * 0.2;
}

/* Which show an episode belongs to never changes, so each one is asked for once. */
const showOf = new Map();
async function startedShows(prog) {
  const out = new Set();
  const ask = [];
  for (const [k, p] of Object.entries(prog).filter(([key]) => key.startsWith('episode:')).sort((a, b) => b[1].at - a[1].at)) {
    const known = p.sid || showOf.get(k);
    if (known) out.add(known); else if (!showOf.has(k) && ask.length < 200) ask.push(k);
  }
  for (let i = 0; i < ask.length; i += 6) {
    await Promise.all(ask.slice(i, i + 6).map(async (k) => {
      try {
        const id = await library.seriesOf(k.slice(8));
        showOf.set(k, id);
        out.add(id);
      } catch (err) { if (err.status === 404) showOf.set(k, 0); }
    }));
  }
  if (showOf.size > 20000) showOf.clear();
  return out;
}

/** "Picked for you": things on disk they haven't started or rated, best match first. Empty until they've liked something. */
export async function picks(user, limit = ROW) {
  const t = taste(user);
  if (!t.liked.length) return { rated: t.stars.size, items: [] };
  const [ms, ss] = await Promise.all(['movie', 'show'].map((k) => Promise.resolve(listOf(k)).catch(() => [])));
  const prog = library.progressMap(user);
  const started = ss.length ? await startedShows(prog) : new Set();
  const pool = [
    ...ms.filter((m) => m.hasFile && !prog[`movie:${m.id}`]).map((x) => ({ x, kind: 'movie' })),
    ...ss.filter((s) => s.episodesOnDisk > 0 && !started.has(s.id)).map((x) => ({ x, kind: 'show' })),
  ].filter(({ x, kind }) => !t.stars.has(keyOf(kind, x)) && library.ratingOk(user, x.rating));

  // Comparing everything with everything takes long in a big library, so genres make the shortlist
  const series = new Set(t.liked.map((r) => r.collection).filter(Boolean));
  const short = pool.map((c) => ({ ...c, f: fondness(t, c.x) + (c.x.collection && series.has(c.x.collection) ? 2 : 0) }))
    .filter((c) => c.f > 0).sort((a, b) => b.f - a.f || b.x.added - a.x.added).slice(0, 150);
  const near = (c, list) => list.reduce((best, r) => {
    const n = (Math.abs(r.w) / 2) * (library.likeness(r, c.x) / 6) * (r.kind === c.kind ? 1 : 0.8);
    return n > best.n ? { n, r } : best;
  }, { n: 0, r: null });
  const may = t.liked.filter((r) => library.ratingOk(user, r.rating)); // a limit set later hides what they rated before it
  const scored = short.map((c) => {
    const like = near(c, may);
    return { ...c, like, score: fondness(t, c.x) + like.n - near(c, t.disliked).n * 0.6 };
  }).filter((c) => c.score > 0.35).sort((a, b) => b.score - a.score || b.x.added - a.x.added || a.x.id - b.x.id);

  // One per series, the earliest they haven't seen, and not a whole row because of one title
  const first = new Map();
  for (const { x } of pool) if (x.collection && (!first.has(x.collection) || (x.year || 9999) < (first.get(x.collection).year || 9999))) first.set(x.collection, x);
  const from = new Map();
  const used = new Set();
  const out = [];
  const spare = []; // more of the same: only if the row would be short without them
  for (const c of [...scored, null]) {
    if (out.length >= limit) break;
    if (!c) { out.push(...spare.slice(0, limit - out.length)); break; }
    const x = c.x.collection ? first.get(c.x.collection) : c.x;
    const id = `${c.kind}:${x.id}`;
    const src = c.like.r ? c.like.r.key : '';
    if (used.has(id)) continue;
    used.add(id);
    from.set(src, (from.get(src) || 0) + 1);
    (from.get(src) > 6 ? spare : out).push({ kind: c.kind, id: x.id, title: x.title, year: x.year || null, poster: x.poster || null, fanart: x.fanart || null, overview: x.overview || '',
      why: c.like.n > 0.18 ? `Because you liked ${c.like.r.title}` : '' });
  }
  return { rated: t.stars.size, items: out };
}
