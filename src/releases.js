// Manual release search (admins only): ask Radarr or Sonarr to query every indexer for one movie,
// season or episode, list what comes back, and grab the one the admin picks (mainly season packs).
//
// Radarr and Sonarr search the indexers live, which takes 10 to 90 seconds, so a search runs as a
// job: the page starts it, then asks how it's going. Results are kept for 5 minutes, and a grab
// only works for a release that came back in one of those results.

import { randomBytes } from 'node:crypto';
import { client, clearCaches as clearArr } from './services/arr.js';
import { isInt, num, redact, UpstreamError } from './util.js';

const TIMEOUT = 120000;
const KEEP = 5 * 60000;
const MAX_JOBS = 40;
const jobs = new Map(); // job id → { id, target, kind, status, started, finished, releases, error }
const NAME = { movie: 'Radarr', show: 'Sonarr' };

/** What to search for, checked: { kind: 'movie', id } or { kind: 'season', id, season } or { kind: 'episode', id }. */
function target(b) {
  const kind = ['movie', 'season', 'episode'].includes(b.kind) ? b.kind : null;
  if (!kind || !isInt(b.id)) throw new UpstreamError('Bad request', 400);
  if (kind === 'season' && !/^\d{1,3}$/.test(String(b.season))) throw new UpstreamError('Pick a season', 400);
  return { kind, id: Number(b.id), season: kind === 'season' ? Number(b.season) : null };
}
const keyOf = (t) => `${t.kind}:${t.id}:${t.season ?? ''}`;
const appOf = (t) => (t.kind === 'movie' ? 'movie' : 'show');

function prune() {
  const now = Date.now();
  for (const [id, j] of jobs) if (j.finished && now - j.finished > KEEP) jobs.delete(id);
  // Never let finished jobs pile up past the cap, oldest first
  for (const [id, j] of jobs) { if (jobs.size <= MAX_JOBS) break; if (j.finished) jobs.delete(id); }
}

/** One release, in the shape the page needs. Radarr's and Sonarr's own order is kept (`n`). */
export function shape(r, n) {
  const q = (r.quality && r.quality.quality) || {};
  const rejections = (r.rejections || []).map((x) => (typeof x === 'string' ? x : (x && (x.reason || x.message)) || '')).filter(Boolean).slice(0, 4);
  return {
    n, guid: String(r.guid || ''), indexerId: num(r.indexerId), title: String(r.title || '').slice(0, 300),
    quality: String(q.name || ''), resolution: num(q.resolution), size: num(r.size),
    ageHours: r.ageHours != null ? num(r.ageHours) : num(r.age) * 24,
    indexer: String(r.indexer || '').slice(0, 60), protocol: String(r.protocol || '').toLowerCase() === 'torrent' ? 'torrent' : 'usenet',
    seeders: r.seeders == null ? null : num(r.seeders), leechers: r.leechers == null ? null : num(r.leechers),
    fullSeason: !!r.fullSeason, episodes: (r.episodeNumbers || r.mappedEpisodeNumbers || []).slice(0, 50).map(num),
    languages: (r.languages || []).map((l) => (l && l.name) || '').filter(Boolean).slice(0, 4),
    score: num(r.customFormatScore), approved: !!r.approved, rejected: !r.approved && rejections.length > 0, rejections,
  };
}

async function run(job) {
  const t = job.target;
  const params = t.kind === 'movie' ? { movieId: t.id } : t.kind === 'season' ? { seriesId: t.id, seasonNumber: t.season } : { episodeId: t.id };
  try {
    const list = await client(appOf(t)).call('/release', { params, timeout: TIMEOUT });
    job.releases = (Array.isArray(list) ? list : []).map(shape).filter((r) => r.guid);
    job.status = 'done';
  } catch (err) {
    job.status = 'failed';
    job.error = err.status === 504 && /timed out/.test(err.message)
      ? `${NAME[appOf(t)]} didn't finish searching within 2 minutes. Your indexers may be slow right now; try again in a bit.`
      : err.message;
    console.error(`[signalbox] release search ${keyOf(t)}: ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
  }
  job.finished = Date.now();
}

/** Starts a search, or returns the one already running or finished in the last 5 minutes for the same thing. */
export function start(body) {
  prune();
  const t = target(body);
  const key = keyOf(t);
  const fresh = !!body.fresh;
  for (const j of jobs.values()) {
    if (j.key !== key) continue;
    if (j.status === 'searching') return view(j);
    if (!fresh && j.status === 'done' && Date.now() - j.finished < KEEP) return view(j);
  }
  if ([...jobs.values()].filter((j) => j.status === 'searching').length >= 6) throw new UpstreamError('Several searches are already running. Wait for one to finish.', 429);
  const job = { id: randomBytes(9).toString('base64url'), key, target: t, status: 'searching', started: Date.now(), finished: 0, releases: [], error: '' };
  jobs.set(job.id, job);
  run(job);
  return view(job);
}

const view = (j) => ({
  job: j.id, status: j.status, started: j.started, finished: j.finished || null, elapsed: Math.round(((j.finished || Date.now()) - j.started) / 1000),
  timeout: TIMEOUT / 1000, app: NAME[appOf(j.target)], target: j.target, error: j.error || null,
  releases: j.status === 'done' ? j.releases : [],
});

export function get(id) {
  prune();
  const j = jobs.get(String(id));
  if (!j) throw new UpstreamError('Those results are gone (they last 5 minutes). Search again.', 404);
  return view(j);
}

/** Sends one release from a search's results to the download client, through Radarr or Sonarr. */
export async function grab(body) {
  const j = jobs.get(String(body.job || ''));
  if (!j || j.status !== 'done') throw new UpstreamError('Those results are gone (they last 5 minutes). Search again.', 404);
  const r = j.releases.find((x) => x.guid === String(body.guid || '') && x.indexerId === num(body.indexerId));
  if (!r) throw new UpstreamError('That release isn\'t in these results. Search again.', 404);
  const app = appOf(j.target);
  const res = await client(app).call('/release', { method: 'POST', body: { guid: r.guid, indexerId: r.indexerId }, timeout: 60000 }).catch((err) => {
    // Radarr/Sonarr say why in plain words ("Couldn't find requested release in cache, try searching again")
    const said = /"message"\s*:\s*"([^"]{1,200})"/.exec(err.detail || '');
    if (said) throw new UpstreamError(`${NAME[app]} says: ${said[1]}`, err.status === 404 ? 404 : 502, redact(err.detail));
    throw err;
  });
  r.grabbed = true;
  clearArr();
  return { ok: true, title: r.title, message: `${NAME[app]} sent it to your download client`, release: res ? { title: res.title || r.title } : null };
}

export const _jobs = jobs; // tests
