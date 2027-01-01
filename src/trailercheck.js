// Looks through the trailers Trailarr saved for movies or shows and lists the ones that aren't the title's own, with what
// would go in their place. Nothing is changed until an admin says so. After that it follows the download: Trailarr only
// says "started", and a video can still turn out to be gone or blocked.

import * as store from './store.js';
import * as extras from './extras.js';
import * as shows from './showtrailers.js';
import * as movies from './movietrailers.js';
import * as trailarr from './services/trailarr.js';
import { pick, pickOf } from './trailerpicks.js';
import { seasonOf } from './trailermatch.js';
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
export async function choose(kind, id, video, { many = false } = {}) {
  const k = KIND[kind];
  const x = await titleBy(kind, id);
  const key = `${kind}:${x.id}`;
  const how = String(video || '').trim();
  const before = work.get(key);
  const hadNone = pickOf(kind, k.ext(x)) === 'none';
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
  if (kind === 'movie' && !many) forgetLibrary(); // the movie list carries its trailer
  const settle = (message) => { jobs[kind].items = jobs[kind].items.filter((i) => i.id !== x.id); jobs[kind].unsure = (jobs[kind].unsure || []).filter((i) => i.id !== x.id); return { ok: true, youtube: right, message }; };
  const plain = right ? `That's the trailer for ${x.title} now` : `${x.title} has no trailer now`;
  if (!svc('trailarr')) return settle(plain);
  const mine = { kind, id: x.id, title: x.title, year: x.year, at: Date.now(), quiet: 0, seen: false };
  let r;
  // Saved either way: without a file, the web and TVs play it from YouTube
  try { r = await trailarr.replaceTrailer(kind, x.id, right, right ? (hadNone ? true : undefined) : false); } catch (err) {
    // In the list it has to say that this one didn't work
    if (right && (before || jobs[kind].items.some((i) => i.id === x.id))) work.set(key, { ...mine, next: await label(right), state: 'failed', why: err.message });
    throw new UpstreamError(how === 'auto' || how === 'again' ? err.message : `Your choice is saved, but Trailarr didn't change the file: ${err.message}`, 502);
  } finally { extras.drop(kind, x.id); }
  if (r.getting) { work.set(key, { ...mine, next: await label(right), item: r.item, mark: r.mark, state: 'waiting' }); lookLater(); } else work.delete(key);
  const left = r.left ? ' There\'s also a trailer file Trailarr didn\'t download itself. SignalBox left that one alone, and it may still be the one that plays.' : '';
  return settle((r.getting ? `Trailarr is getting the trailer for ${x.title}. It takes a minute or two.` : `${plain}.`) + left);
}

/* ---------- Every trailer in one list ---------- */

let bulk = null; // the last time several were deleted: { state, then, done, total, deleted, replaced, kept: [titles], failed: [{ title, why }], at }

/** Every trailer Trailarr knows of, by title. A file without a video id is one Trailarr didn't download: `own`. */
export async function everyTrailer() {
  if (!svc('trailarr')) throw new UpstreamError('Trailarr isn\'t connected', 409);
  const kinds = [svc('radarr') && 'movie', svc('sonarr') && 'show'].filter(Boolean);
  const items = new Map();
  for (const kind of kinds) {
    const [{ files }, list] = await Promise.all([trailarr.trailerFiles(kind), KIND[kind].list()]);
    for (const f of files) {
      const x = trailarr.titleOf(kind, f.item, list);
      if (!x) continue;
      const key = `${kind}:${x.id}`;
      if (!items.has(key)) items.set(key, { key, kind, id: x.id, title: x.title, year: x.year, poster: x.poster || null, files: [] });
      items.get(key).files.push({ name: f.path.split(/[\\/]/).pop(), own: !f.video, video: f.video, size: f.size, seconds: f.seconds, height: f.height, channel: f.channel, added: f.added });
    }
  }
  return {
    items: [...items.values()].sort((a, b) => a.title.localeCompare(b.title)), bulk,
    work: kinds.flatMap((kind) => status(kind).work.map((w) => ({ ...w, kind }))),
  };
}

/** Another trailer than the ones in `not`: the one SignalBox would take, or else the next one it's sure about */
async function another(kind, x, not) {
  const k = KIND[kind];
  const had = pickOf(kind, k.ext(x));
  if (had) pick(kind, k.ext(x), null);
  try {
    const right = await k.right(x).catch(() => null);
    if (right && !not.has(right)) return { video: right, how: 'auto' };
    for (const v of (await k.choices(x)).videos) {
      // A later season's trailer gives the story away
      if (!v.sure || not.has(v.id) || (kind === 'show' && seasonOf(v.title) > 1)) continue;
      if (!(await shows.videoInfo(v.id))?.gone) return { video: v.id, how: v.id };
    }
    return null;
  } finally { if (had) pick(kind, k.ext(x), had); }
}

/** Deletes the trailers Trailarr saved for some titles. keys: "movie:2", "show:10". then: "better" gets another one (a title
 *  where there's none keeps what it has), "none" leaves them without. It goes on when the page is closed. */
export function removeMany(keys, then) {
  if (!svc('trailarr')) throw new UpstreamError('Trailarr isn\'t connected', 409);
  const list = [...new Set(Array.isArray(keys) ? keys.map(String) : [])];
  if (!list.length || list.length > 5000 || !list.every((k) => /^(movie|show):\d{1,10}$/.test(k))) throw new UpstreamError('Pick at least one trailer', 400);
  if (then !== 'better' && then !== 'none') throw new UpstreamError('Say what should happen after that', 400);
  if (bulk && bulk.state === 'running') throw new UpstreamError('SignalBox is still deleting the last ones', 409);
  const j = { state: 'running', then, done: 0, total: list.length, deleted: 0, replaced: 0, kept: [], failed: [], at: Date.now() };
  bulk = j;
  (async () => {
    for (const key of list) {
      const [kind, id] = key.split(':');
      let title = '';
      try {
        const x = await titleBy(kind, id);
        title = x.title;
        const now = new Set((await trailarr.trailerFiles(kind)).files.filter((f) => f.video && trailarr.titleOf(kind, f.item, [x])).map((f) => f.video));
        if (!now.size) { j.done++; continue; } // gone by now, or only files someone added
        const next = then === 'better' ? await another(kind, x, now) : { how: 'none' };
        if (!next) j.kept.push(title);
        else { await choose(kind, id, next.how, { many: true }); j[then === 'better' ? 'replaced' : 'deleted']++; }
      } catch (err) { j.failed.push({ title: title || 'A title that\'s gone', why: err.message }); }
      j.done++;
    }
    if (list.some((k) => k.startsWith('movie'))) forgetLibrary();
    j.state = 'done';
    j.at = Date.now();
  })();
  return { ok: true };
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
