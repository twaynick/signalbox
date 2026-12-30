// Looks through the trailers Trailarr saved for shows and lists the ones that aren't the show's own, with what would
// go in their place. Nothing is changed until an admin says so.

import * as store from './store.js';
import * as extras from './extras.js';
import * as shows from './showtrailers.js';
import * as trailarr from './services/trailarr.js';
import { svc } from './services/catalog.js';
import { allShows } from './library.js';
import { UpstreamError } from './util.js';

let job = { state: 'none', done: 0, total: 0, items: [] };

const label = async (id) => ({ id, ...(await shows.videoInfo(id)) });

async function run(j) {
  const [files, list] = await Promise.all([trailarr.showTrailers(), allShows()]);
  j.total = files.length;
  let next = 0;
  const work = async () => {
    while (next < files.length) {
      const f = files[next++];
      const x = trailarr.showOf(f.item, list);
      if (!f.video || !x) j.unknown++;
      else {
        const ok = await shows.belongs(x.tvdbId, x.tmdbId, f.video);
        if (ok === null) j.unknown++;
        if (ok === false) {
          const right = await shows.forShow(x.tvdbId, x.tmdbId).catch(() => null);
          if (right !== f.video) j.items.push({ id: x.id, title: x.title, year: x.year, now: await label(f.video), next: right ? await label(right) : null });
        }
      }
      j.done++;
    }
  };
  await Promise.all([work(), work(), work()]);
  j.items.sort((a, b) => a.title.localeCompare(b.title));
}

export function start() {
  if (!svc('trailarr')) throw new UpstreamError('Trailarr isn\'t connected', 409);
  if (job.state === 'running') return job;
  const j = { state: 'running', done: 0, total: 0, unknown: 0, items: [] };
  job = j;
  run(j).then(() => { j.state = 'done'; j.at = Date.now(); }, (err) => { j.state = 'failed'; j.why = err.message; });
  return j;
}
export const status = () => job;

async function showBy(id) {
  const x = (await allShows()).find((y) => y.id === Number(id));
  if (!x) throw new UpstreamError('That show isn\'t in Sonarr', 404);
  if (!x.tvdbId) throw new UpstreamError('Sonarr has no TheTVDB id for that show', 409);
  return x;
}

export async function choices(id) {
  const x = await showBy(id);
  return shows.choices(x.tvdbId, x.tmdbId);
}

/** An admin's choice for one show. video: a YouTube link or id, "none" for no trailer, or "auto" to let SignalBox find it again. */
export async function choose(id, video) {
  const x = await showBy(id);
  const how = String(video || '').trim();
  const yt = how === 'none' || how === 'auto' ? null : shows.videoIdOf(how);
  if (!yt && how !== 'none' && how !== 'auto') throw new UpstreamError('That doesn\'t look like a YouTube link', 400);
  if (yt && (await shows.videoInfo(yt))?.gone) throw new UpstreamError('YouTube doesn\'t have that video, or doesn\'t let other sites play it', 400);
  shows.pick(x.tvdbId, how === 'auto' ? null : yt || 'none');
  const right = how === 'auto' ? await shows.forShow(x.tvdbId, x.tmdbId) : yt;
  const done = (message) => { job.items = job.items.filter((i) => i.id !== x.id); extras.drop('show', x.id); return { ok: true, youtube: right, message }; };
  if (how === 'auto' && !right) return done(`SignalBox couldn't find a trailer that's sure to be for ${x.title}, so nothing changed`);
  if (!svc('trailarr')) return done(right ? `That's the trailer for ${x.title} now` : `${x.title} has no trailer now`);
  let r;
  // Saved either way: without a file, the web and TVs play it from YouTube
  try { r = await trailarr.replaceTrailer(x.id, right); } catch (err) {
    extras.drop('show', x.id);
    throw new UpstreamError(`Your choice is saved, but Trailarr didn't change the file: ${err.message}`, 502);
  }
  const left = r.left ? ' There\'s also a trailer file Trailarr didn\'t download itself. SignalBox left that one alone, and it may still be the one that plays.' : '';
  return done((right ? `Trailarr is getting the trailer for ${x.title}. It takes a minute or two.` : `${x.title} has no trailer now.`) + left);
}

/* ---------- Trailarr's own searching ---------- */
export async function searching() {
  if (!svc('trailarr')) return null;
  const { guessing, can } = await trailarr.guessing();
  return { guessing, can };
}
export async function setSearching(on) {
  if (!svc('trailarr')) throw new UpstreamError('Trailarr isn\'t connected', 409);
  const db = store.get();
  db.trailers = db.trailers || {};
  const had = await trailarr.setGuessing(!!on, db.trailers.always || []);
  if (on) delete db.trailers.always;
  else if (had.length) db.trailers.always = had;
  store.save();
  if (!on) handOver();
  return searching();
}

let busy = false;
/** Every hour: the right videos for shows Trailarr has no trailer for yet (when it's been told not to search by itself) */
export async function handOver() {
  if (busy || !svc('trailarr')) return;
  busy = true;
  try { await trailarr.handOver((x) => (x.tvdbId ? shows.forShow(x.tvdbId, x.tmdbId) : null)); } catch { /* Trailarr or Sonarr is away: next time */ } finally { busy = false; }
}
let timer = null;
export function begin(delay = 5 * 60e3) {
  clearTimeout(timer);
  timer = setTimeout(() => { handOver().finally(() => begin(3600e3)); }, delay);
  timer.unref?.();
}
