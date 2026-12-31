// Stuck imports (admins only): a download that finished, but Radarr or Sonarr won't put it in the library by itself
// ("Needs a manual import"). This lists the files in it and what they'd become, lets the admin correct that, and has
// Radarr or Sonarr import the ones they tick, the same as Manual Import in those apps.
//
// Reading the files can take a while (they open each one), and so can importing (a copy between two disks), so both run
// as a job that the page asks about. A file is only ever named by its number in that job: paths never come from the page.

import { randomBytes } from 'node:crypto';
import { client, clearCaches as clearArr, matchScore, queue, removeQueued } from './services/arr.js';
import { svc } from './services/catalog.js';
import { allMovies, allShows } from './library.js';
import { isInt, num, UpstreamError } from './util.js';

const KEEP = 30 * 60000;
const MAX_JOBS = 30;
const IMPORT_LIMIT = 60 * 60000;
const APPS = { radarr: { kind: 'movie', name: 'Radarr' }, sonarr: { kind: 'show', name: 'Sonarr' } };
const jobs = new Map();
const settled = new Map(); // download id → when it was imported or removed here. Radarr and Sonarr's own list can be a minute behind
/** Dealt with a moment ago, so not stuck, whatever their list still says. */
export function isSettled(r) {
  for (const [k, at] of settled) if (Date.now() - at > 90000) settled.delete(k);
  return !!r.downloadId && settled.has(r.downloadId);
}
export const _pace = { poll: 1500 }; // tests go faster

/** Finished, and waiting for a person: these get the button. */
export const needsHelp = (r) => ['importblocked', 'importpending', 'failedpending'].includes(r.state)
  && (r.state !== 'importpending' || r.health === 'warning' || r.health === 'error');

/** The download as Radarr or Sonarr has it right now, so an old page can't touch something that has changed. */
async function findNow(b) {
  const app = Object.hasOwn(APPS, String(b.app)) ? APPS[b.app] : null;
  if (!app || !isInt(b.queueId)) throw new UpstreamError('Bad request', 400);
  if (!svc(b.app)) throw new UpstreamError(`${app.name} isn't connected`, 400);
  queue.clear();
  const row = (await queue(app.kind)).find((r) => r.queueId === Number(b.queueId));
  if (!row || isSettled(row)) throw new UpstreamError(`${app.name} isn't waiting for that one any more. It may have just been imported.`, 409);
  if (!needsHelp(row)) throw new UpstreamError(`That one isn't stuck any more. ${app.name} is working on it.`, 409);
  return { app, row };
}

function prune() {
  for (const [id, j] of jobs) if (!j.busy && Date.now() - j.used > KEEP) jobs.delete(id);
  for (const [id, j] of jobs) { if (jobs.size <= MAX_JOBS) break; if (!j.busy) jobs.delete(id); }
}
function jobOf(id) {
  prune();
  const j = jobs.get(String(id));
  if (!j) throw new UpstreamError('That list is gone. Close this and open it again.', 404);
  j.used = Date.now();
  return j;
}

const said = (err) => (/"message"\s*:\s*"([^"]{1,200})"/.exec(err.detail || '') || [])[1];
const reasons = (x) => (x.rejections || []).map((r) => String((r && (r.reason || r.message)) || r || '')).filter(Boolean).slice(0, 4);
const fileName = (x) => String(x.relativePath || String(x.path || '').split(/[\\/]/).pop() || x.name || '').slice(0, 300);

/** One file for the page: what it is, what it would become, and what Radarr or Sonarr has against that. */
function shape(x, n, kind) {
  const t = kind === 'movie' ? x.movie : x.series;
  const eps = (x.episodes || []).map((e) => ({ id: num(e.id), season: num(e.seasonNumber), number: num(e.episodeNumber), title: String(e.title || ''), hasFile: !!e.hasFile }));
  const target = t && num(t.id) ? { id: num(t.id), title: String(t.title || ''), year: num(t.year) || null } : null;
  const why = reasons(x);
  const ready = !!target && (kind === 'movie' || eps.length > 0);
  return {
    n, name: fileName(x), sizeBytes: num(x.size), quality: String((x.quality && x.quality.quality && x.quality.quality.name) || ''),
    languages: (x.languages || (x.language ? [x.language] : [])).map((l) => String((l && l.name) || '')).filter((l) => l && l !== 'Unknown').slice(0, 4),
    target, episodes: eps, why, ready,
    replaces: kind === 'movie' ? !!(target && t.hasFile) : eps.some((e) => e.hasFile),
    pick: ready && !why.length,
  };
}

const view = (j) => ({
  job: j.id, app: j.appId, appName: j.app.name, kind: j.app.kind, queueId: j.queueId, title: j.title, problem: j.problem, unknown: j.unknown,
  status: j.status, error: j.error || null, files: j.files.map((x, n) => shape(x, n, j.app.kind)), result: j.result || null,
});

/** Opens a stuck download: starts reading its files. */
export async function open(b) {
  prune();
  const { app, row } = await findNow(b);
  const j = {
    id: randomBytes(9).toString('base64url'), appId: String(b.app), app, queueId: row.queueId, downloadId: row.downloadId, title: row.title, unknown: row.unknown,
    problem: row.problems.slice(0, 6), status: 'reading', error: '', files: [], result: null, busy: true, used: Date.now(),
  };
  jobs.set(j.id, j);
  read(j);
  return view(j);
}

async function read(j) {
  try {
    if (!j.downloadId) throw new UpstreamError(`${j.app.name} doesn't know which download this belongs to, so its files can't be listed.`, 409);
    const list = await client(j.app.kind).call('/manualimport', { params: { downloadId: j.downloadId, filterExistingFiles: 'false' }, timeout: 120000 });
    j.files = (Array.isArray(list) ? list : []).filter((x) => x && x.path).slice(0, 300);
    j.status = 'ready';
  } catch (err) {
    j.status = 'failed';
    j.error = /timed out/.test(err.message) ? `${j.app.name} took more than 2 minutes to look at the files. Try again in a bit.` : said(err) ? `${j.app.name} says: ${said(err)}` : err.message;
  }
  j.busy = false;
  j.used = Date.now();
}

export const get = (id) => view(jobOf(id));

const ids = (v) => (Array.isArray(v) ? [...new Set(v.map(Number))].filter((x) => Number.isInteger(x) && x > 0).slice(0, 100) : []);

/** Says what a file really is. Radarr or Sonarr looks at it again with that, and may have something new against it. */
export async function change(id, b) {
  const j = jobOf(id);
  const x = j.files[Number(b.n)];
  if (j.status !== 'ready' || !x || !/^\d{1,4}$/.test(String(b.n))) throw new UpstreamError('That file isn\'t in the list any more', 409);
  if (!isInt(b.targetId) || !Number(b.targetId)) throw new UpstreamError(j.app.kind === 'movie' ? 'Pick a movie' : 'Pick a show', 400);
  const { call } = client(j.app.kind);
  const targetId = Number(b.targetId);
  const about = { path: x.path, downloadId: j.downloadId, quality: x.quality, releaseGroup: x.releaseGroup, indexerFlags: num(x.indexerFlags), ...(x.languages ? { languages: x.languages } : {}), ...(x.language ? { language: x.language } : {}) };
  let next;
  if (j.app.kind === 'movie') {
    const movie = await call(`/movie/${targetId}`);
    next = { ...x, movie };
    about.movieId = targetId;
  } else {
    const want = ids(b.episodeIds);
    const [series, all] = await Promise.all([call(`/series/${targetId}`), episodesOf(targetId)]);
    const eps = all.filter((e) => want.includes(num(e.id)));
    if (new Set(eps.map((e) => e.seasonNumber)).size > 1) throw new UpstreamError('The episodes in one file have to be from the same season', 400);
    next = { ...x, series, episodes: eps, seasonNumber: eps.length ? eps[0].seasonNumber : null };
    Object.assign(about, { seriesId: targetId, episodeIds: eps.map((e) => e.id), ...(eps.length ? { seasonNumber: eps[0].seasonNumber } : {}), ...(x.releaseType ? { releaseType: x.releaseType } : {}) });
  }
  next.rejections = [];
  if (j.app.kind === 'movie' || next.episodes.length) {
    const seen = ((await call('/manualimport', { method: 'POST', body: [about], timeout: 60000 })) || [])[0] || {};
    for (const k of ['quality', 'languages', 'language', 'releaseGroup', 'indexerFlags', 'releaseType', 'rejections']) if (seen[k] != null) next[k] = seen[k];
  }
  j.files[Number(b.n)] = next;
  return shape(next, Number(b.n), j.app.kind);
}

const episodesOf = async (seriesId) => (await client('show').call('/episode', { params: { seriesId } })) || [];

/** Every episode of a show, for picking the right ones. */
export async function episodes(seriesId) {
  if (!isInt(seriesId)) throw new UpstreamError('Bad id', 400);
  return { episodes: (await episodesOf(seriesId)).map((e) => ({ id: num(e.id), season: num(e.seasonNumber), number: num(e.episodeNumber), title: String(e.title || ''), hasFile: !!e.hasFile })).sort((a, b) => a.season - b.season || a.number - b.number) };
}

/** Titles in Radarr or Sonarr that match what the admin typed, also ones without any files yet. */
export async function find(kind, term) {
  term = String(term || '').trim().slice(0, 80);
  if (term.length < 2 || !svc(kind === 'movie' ? 'radarr' : 'sonarr')) return { items: [] };
  const all = await (kind === 'movie' ? allMovies() : allShows());
  return { items: all.map((x) => ({ x, s: matchScore(term, x.title) })).filter((y) => y.s >= 2 || String(y.x.title).toLowerCase().includes(term.toLowerCase())).sort((a, b) => b.s - a.s || a.x.title.localeCompare(b.x.title)).slice(0, 12)
    .map(({ x }) => ({ id: x.id, title: x.title, year: x.year || null, poster: x.poster || null })) };
}

/** Imports the ticked files. The page asks how it's going with get(). */
export async function start(id, b) {
  const j = jobOf(id);
  if (j.status !== 'ready' || j.busy) throw new UpstreamError('It\'s already being imported', 409);
  const movie = j.app.kind === 'movie';
  const picked = [...new Set(Array.isArray(b.files) ? b.files.map(Number) : [])].map((n) => j.files[n]);
  if (!picked.length || picked.some((x) => !x)) throw new UpstreamError('Tick at least one file', 400);
  const taken = new Map();
  for (const x of picked) {
    if (!shape(x, 0, j.app.kind).ready) throw new UpstreamError(`Say which ${movie ? 'movie' : 'episode'} ${fileName(x)} is first`, 400);
    // The second would push the first one out again
    for (const k of movie ? [x.movie.id] : x.episodes.map((e) => e.id)) {
      if (taken.has(k)) throw new UpstreamError(`Two of the ticked files are set to the same ${movie ? 'movie' : 'episode'}. Tick only one of them.`, 400);
      taken.set(k, x);
    }
  }
  j.busy = true; // from here on, so a second press can't start it twice
  try {
    await findNow({ app: j.appId, queueId: j.queueId });
    const cmd = await client(j.app.kind).call('/command', {
      method: 'POST', timeout: 30000,
      body: {
        name: 'ManualImport', importMode: 'auto', // like Radarr and Sonarr: torrents that are still sharing are copied or linked, the rest is moved
        files: picked.map((x) => ({
          path: x.path, folderName: x.folderName || undefined, downloadId: j.downloadId, quality: x.quality, releaseGroup: x.releaseGroup || undefined, indexerFlags: num(x.indexerFlags),
          ...(x.languages ? { languages: x.languages } : {}), ...(x.language ? { language: x.language } : {}),
          ...(movie ? { movieId: x.movie.id } : { seriesId: x.series.id, episodeIds: x.episodes.map((e) => e.id), ...(x.releaseType ? { releaseType: x.releaseType } : {}) }),
        })),
      },
    });
    if (!cmd || !cmd.id) throw new UpstreamError(`${j.app.name} didn't start the import`, 502);
    j.status = 'importing';
    j.error = '';
    follow(j, cmd.id, picked);
  } catch (err) {
    j.busy = false;
    throw said(err) ? new UpstreamError(`${j.app.name} says: ${said(err)}`, 502, err.detail) : err;
  }
  return view(j);
}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref(); });

/** Waits for the import to end, then looks at what really got in: the command itself says "completed" either way. */
async function follow(j, cmdId, picked) {
  const { call } = client(j.app.kind);
  const until = Date.now() + IMPORT_LIMIT;
  let end = '';
  let misses = 0;
  while (Date.now() < until) {
    await wait(_pace.poll);
    try {
      const c = await call(`/command/${cmdId}`, { timeout: 15000 });
      misses = 0;
      end = String((c && c.status) || '').toLowerCase();
    } catch (err) {
      // It forgets finished commands after a few minutes. Anything else gets more chances: a disk that's busy copying makes it slow
      if (err.status === 404) { end = 'completed'; break; }
      misses += 1;
      if (misses > 20) break;
      continue;
    }
    if (['completed', 'failed', 'aborted', 'cancelled', 'orphaned'].includes(end)) break;
  }
  const done = new Set();
  let known = false;
  for (let i = 0; i < 3 && done.size < picked.length; i++) {
    if (i) await wait(_pace.poll);
    // 3 is "imported", in both apps
    const h = await call('/history', { params: { downloadId: j.downloadId, eventType: '3', pageSize: '1000', sortKey: 'date', sortDirection: 'descending' }, timeout: 15000 }).catch(() => null);
    if (!h) continue;
    known = true;
    const paths = new Set((h.records || []).filter((r) => String(r.eventType) === 'downloadFolderImported').map((r) => r.data && r.data.droppedPath));
    for (const x of picked) if (paths.has(x.path)) done.add(x);
  }
  clearArr();
  const left = picked.filter((x) => !done.has(x)).map(fileName);
  j.result = { imported: done.size, left };
  if (done.size && !left.length) settled.set(j.downloadId, Date.now());
  if (done.size) { j.status = 'done'; } else {
    j.status = 'ready';
    j.error = end !== 'completed' && end !== 'failed' && end ? `${j.app.name} stopped before it was done.`
      : known || end === 'failed' ? `${j.app.name} couldn't import ${left.length === 1 ? 'it' : 'them'}. The reason is in ${j.app.name} under System → Events. A full disk or a folder it can't write to are the usual ones.`
        : `${j.app.name} stopped answering, so it isn't clear if that worked. Look in ${j.app.name} before trying again.`;
  }
  j.busy = false;
  j.used = Date.now();
}

/** Gives up on a stuck download: takes it out of the queue and the download client, and maybe looks for another. */
export async function drop(b) {
  const { app, row } = await findNow(b);
  if ([...jobs.values()].some((j) => j.status === 'importing' && j.appId === b.app && j.downloadId === row.downloadId)) throw new UpstreamError('It\'s being imported right now', 409);
  const again = b.replace === true;
  const searching = await removeQueued(app.kind, row.queueId, again);
  if (row.downloadId) settled.set(row.downloadId, Date.now());
  return {
    ok: true, title: row.title,
    message: !again ? 'Removed' : searching ? `Removed. ${app.name} is looking for another one` : `Removed and blocked. ${app.name} won't search by itself because "Redownload Failed" is off in its settings`,
  };
}

export const _jobs = jobs; // tests
export const _settled = settled;
