// Looks through the trailers Trailarr saved for movies or shows and lists the ones that aren't the title's own, with what
// would go in their place. Nothing is changed until an admin says so. After that it follows the download: Trailarr only
// says "started", and a video can still turn out to be gone or blocked.

import * as store from './store.js';
import * as extras from './extras.js';
import * as shows from './showtrailers.js';
import * as movies from './movietrailers.js';
import * as trailarr from './services/trailarr.js';
import { pick } from './trailerpicks.js';
import { svc } from './services/catalog.js';
import { allMovies, allShows, clearCaches as forgetLibrary } from './library.js';
import { UpstreamError } from './util.js';

const KIND = {
  show: {
    list: allShows, ext: (x) => x.tvdbId, app: 'Sonarr', db: 'TheTVDB',
    right: (x) => shows.forShow(x.tvdbId, x.tmdbId), belongs: (x, v) => shows.belongs(x.tvdbId, x.tmdbId, v), choices: (x) => shows.choices(x.tvdbId, x.tmdbId),
  },
  movie: { list: allMovies, ext: (x) => x.tmdbId, app: 'Radarr', db: 'TMDB', right: movies.forMovie, belongs: movies.belongs, choices: movies.choices },
};

const jobs = { movie: { state: 'none', done: 0, total: 0, items: [] }, show: { state: 'none', done: 0, total: 0, items: [] } };

const label = async (id) => ({ id, ...(await shows.videoInfo(id)) });

async function inTurn(list, n, fn) {
  let next = 0;
  const work = async () => { while (next < list.length) await fn(list[next++]); };
  await Promise.all(Array.from({ length: n }, work));
}

async function run(kind, j) {
  const k = KIND[kind];
  const [first, list] = await Promise.all([trailarr.trailerFiles(kind), k.list()]);
  j.total = first.files.length;
  const wrong = [];
  await inTurn(first.files, 3, async (f) => {
    const x = trailarr.titleOf(kind, f.item, list);
    if (!f.video || !x || !k.ext(x)) j.unknown++;
    else {
      const ok = await k.belongs(x, f.video);
      if (ok === false) wrong.push({ f, x });
      if (ok === null) { j.unknown++; j.unsure.push({ id: x.id, title: x.title, year: x.year, now: await label(f.video) }); }
    }
    j.done++;
  });
  // Trailarr only notices once an hour that someone deleted a file, so have it look before calling one wrong
  const same = (a, b) => a.item.id === b.item.id && a.path === b.path && a.video === b.video;
  let { files, lost } = first;
  if (wrong.length) {
    await inTurn([...new Set(wrong.map((w) => w.f.item.id))], 3, (id) => trailarr.rescan(id));
    ({ files, lost } = await trailarr.trailerFiles(kind));
  }
  const gone = wrong.filter((w) => !files.some((f) => same(f, w.f)));
  j.total -= gone.length;
  const seen = new Set();
  await inTurn(wrong.filter((w) => !gone.includes(w)), 3, async ({ f, x }) => {
    if (seen.has(x.id)) return; // one line for each title, also when it has two wrong ones
    seen.add(x.id);
    const right = await k.right(x).catch(() => null);
    if (right !== f.video) j.items.push({ id: x.id, title: x.title, year: x.year, now: await label(f.video), next: right ? await label(right) : null });
  });
  // Had a trailer once, and now it's deleted: worth a line when there's a right one to get
  await inTurn(lost, 3, async ({ item }) => {
    const x = trailarr.titleOf(kind, item, list);
    if (!x || !k.ext(x) || seen.has(x.id)) return;
    const right = await k.right(x).catch(() => null);
    if (right) j.items.push({ id: x.id, title: x.title, year: x.year, now: null, next: await label(right) });
  });
  const byTitle = (a, b) => a.title.localeCompare(b.title);
  j.items.sort(byTitle);
  j.unsure.sort(byTitle);
  // One that failed earlier and has a trailer by now is settled, or it's in the list above again
  const have = new Set(files.map((f) => trailarr.titleOf(kind, f.item, list)?.id));
  for (const [key, w] of work) if (w.kind === kind && (w.state === 'done' || (w.state === 'failed' && have.has(w.id)))) work.delete(key);
}

export function start(kind) {
  if (!svc('trailarr')) throw new UpstreamError('Trailarr isn\'t connected', 409);
  if (jobs[kind].state === 'running') return status(kind);
  const j = { state: 'running', done: 0, total: 0, unknown: 0, items: [], unsure: [] };
  jobs[kind] = j;
  run(kind, j).then(() => { j.state = 'done'; j.at = Date.now(); }, (err) => { j.state = 'failed'; j.why = err.message; });
  return status(kind);
}

/** The last check, and `work`: the ones being replaced, each with state "waiting", "downloading", "done" or "failed" (and why) */
export function status(kind) {
  const mine = [...work.values()].filter((w) => w.kind === kind);
  return {
    ...jobs[kind], items: jobs[kind].items.filter((i) => !mine.some((w) => w.id === i.id)),
    work: mine.map(({ id, title, year, next, state, why }) => ({ id, title, year, next, state, why })).sort((a, b) => a.title.localeCompare(b.title)),
  };
}

/* ---------- Following what Trailarr was asked for ---------- */

const work = new Map(); // "show:10" → { kind, id, title, year, item, next, state, why, mark, at, seen, quiet }
const EVERY = () => Number(process.env.SB_TRAILARR_LOOK_MS) || 4000;
const busyWith = (w) => w.state === 'waiting' || w.state === 'downloading';
let looking = null;

async function look() {
  looking = null;
  const going = [...work.values()].filter(busyWith);
  if (!going.length) return;
  try {
    const p = await trailarr.progress();
    for (const w of going) {
      if (!busyWith(w)) continue; // something else was chosen in the meantime
      const now = p.now.get(w.item);
      if (p.has(w.item, w.next.id)) { w.state = 'done'; extras.drop(w.kind, w.id); continue; }
      if (now) { w.state = now; w.seen = true; w.quiet = 0; continue; }
      // It isn't on Trailarr's list of downloads. Between two looks it may have come and gone; if it was never there,
      // Trailarr may still be starting it, or be busy with another one
      if (!p.now.size || w.seen) w.quiet++;
      if (w.quiet < 2) continue;
      const why = await trailarr.whyNot(w.item, w.mark);
      if (!why && w.quiet < (w.seen ? 3 : 8)) continue;
      w.why = why || 'Trailarr stopped without saying why. Its log may have more.';
      w.state = 'failed';
    }
  } catch { /* Trailarr is away: keep looking */ }
  for (const w of going) if (busyWith(w) && Date.now() - w.at > 3 * 3600e3) { w.state = 'failed'; w.why = 'Trailarr hasn\'t finished this one in three hours.'; }
  lookLater();
}
function lookLater() {
  if (looking || ![...work.values()].some(busyWith)) return;
  looking = setTimeout(look, EVERY());
  looking.unref?.();
}

/* ---------- Choosing ---------- */

async function titleBy(kind, id) {
  const k = KIND[kind];
  const x = (await k.list()).find((y) => y.id === Number(id));
  if (!x) throw new UpstreamError(`That ${kind} isn't in ${k.app}`, 404);
  if (!k.ext(x)) throw new UpstreamError(`${k.app} has no ${k.db} id for that ${kind}`, 409);
  return x;
}

export const choices = async (kind, id) => KIND[kind].choices(await titleBy(kind, id));

/** An admin's choice for one title. video: a YouTube link or id, "none" for no trailer, "auto" to let SignalBox find it
 *  again, or "again" to have Trailarr try the same one once more. */
export async function choose(kind, id, video) {
  const k = KIND[kind];
  const x = await titleBy(kind, id);
  const key = `${kind}:${x.id}`;
  const how = String(video || '').trim();
  const before = work.get(key);
  let right;
  if (how === 'again' && before) right = before.next.id;
  else if (how === 'auto' || how === 'again') {
    if (how === 'auto') pick(kind, k.ext(x), null);
    right = await k.right(x);
    if (!right) return { ok: true, youtube: null, message: `SignalBox couldn't find a trailer that's sure to be for ${x.title}, so nothing changed` };
  } else {
    right = how === 'none' ? null : shows.videoIdOf(how);
    if (!right && how !== 'none') throw new UpstreamError('That doesn\'t look like a YouTube link', 400);
    if (right && (await shows.videoInfo(right))?.gone) throw new UpstreamError('YouTube doesn\'t have that video, or doesn\'t let other sites play it', 400);
    pick(kind, k.ext(x), right || 'none');
  }
  if (kind === 'movie') forgetLibrary(); // the movie list carries its trailer
  const settle = (message) => { jobs[kind].items = jobs[kind].items.filter((i) => i.id !== x.id); jobs[kind].unsure = (jobs[kind].unsure || []).filter((i) => i.id !== x.id); return { ok: true, youtube: right, message }; };
  const plain = right ? `That's the trailer for ${x.title} now` : `${x.title} has no trailer now`;
  if (!svc('trailarr')) return settle(plain);
  const mine = { kind, id: x.id, title: x.title, year: x.year, at: Date.now(), quiet: 0, seen: false };
  let r;
  // Saved either way: without a file, the web and TVs play it from YouTube
  try { r = await trailarr.replaceTrailer(kind, x.id, right); } catch (err) {
    // In the list it has to say that this one didn't work
    if (right && (before || jobs[kind].items.some((i) => i.id === x.id))) work.set(key, { ...mine, next: await label(right), state: 'failed', why: err.message });
    throw new UpstreamError(how === 'auto' || how === 'again' ? err.message : `Your choice is saved, but Trailarr didn't change the file: ${err.message}`, 502);
  } finally { extras.drop(kind, x.id); }
  if (r.getting) { work.set(key, { ...mine, next: await label(right), item: r.item, mark: r.mark, state: 'waiting' }); lookLater(); } else work.delete(key);
  const left = r.left ? ' There\'s also a trailer file Trailarr didn\'t download itself. SignalBox left that one alone, and it may still be the one that plays.' : '';
  return settle((r.getting ? `Trailarr is getting the trailer for ${x.title}. It takes a minute or two.` : `${plain}.`) + left);
}

/* ---------- Trailarr's own searching ---------- */
export async function searching(kind) {
  if (!svc('trailarr')) return null;
  const { guessing, can } = await trailarr.guessing(kind);
  return { guessing, can };
}
export async function setSearching(kind, on) {
  if (!svc('trailarr')) throw new UpstreamError('Trailarr isn\'t connected', 409);
  const db = store.get();
  db.trailers = db.trailers || {};
  const kept = kind === 'movie' ? 'alwaysMovies' : 'always'; // the profiles that had Always Search on
  const had = await trailarr.setGuessing(kind, !!on, db.trailers[kept] || []);
  if (on) delete db.trailers[kept];
  else if (had.length) db.trailers[kept] = had;
  store.save();
  if (!on) handOver();
  return searching(kind);
}

let busy = false;
/** Every hour: the right videos for titles Trailarr has no trailer for yet (when it's been told not to search by itself) */
export async function handOver() {
  if (busy || !svc('trailarr')) return;
  busy = true;
  try {
    for (const kind of ['show', 'movie']) {
      const k = KIND[kind];
      await trailarr.handOver(kind, (x) => (k.ext(x) ? k.right(x) : null)).catch(() => 0); // Trailarr, Sonarr or Radarr is away: next time
    }
  } finally { busy = false; }
}
let timer = null;
export function begin(delay = 5 * 60e3) {
  clearTimeout(timer);
  timer = setTimeout(() => { handOver().finally(() => begin(3600e3)); }, delay);
  timer.unref?.();
}
