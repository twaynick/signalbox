// Cached files: what SignalBox keeps on disk to save work later, and keeping it tidy.
//
// Every cache already has its own size limit, applied when something new is added. This adds
// a regular clean-up (a minute after start, then every 6 hours) that also:
// - removes leftovers from work that was cut short (half-made files, conversion folders left in
//   /tmp by a restart),
// - removes files nobody has used in a while (Settings → Cached files; 60 days unless changed),
//   except fast-forward previews, which are made ahead on purpose and are trimmed by size only,
// - trims each cache to its limit again, in case a limit was lowered.
// Settings → Cached files shows the sizes and can empty any of them.

import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as store from './store.js';
import * as bif from './bif.js';
import * as ytfetch from './ytfetch.js';
import * as reader from './reader.js';
import * as subs from './subs.js';
import * as offline from './offline.js';
import * as photos from './photos.js';
import * as immichlib from './immichlib.js';
import * as zipimport from './zipimport.js';
import * as links from './links.js';
import * as themes from './themes.js';
import * as transcode from './transcode.js';
import { UpstreamError } from './util.js';

const HOUR = 3600e3;
const DAY = 24 * HOUR;
export const DAYS = [14, 30, 60, 90, 0]; // 0 = never
const cache = (...p) => join(store.configDir, 'cache', ...p);

/** The caches. `keep` files are what the cache is made of; anything else in the folder is a leftover or a helper file. */
export const AREAS = [
  { id: 'trailers', label: 'YouTube trailers for Roku', about: 'Fetched once so a Roku can play them. Fetched again when someone asks.', dir: () => cache('trailers'), keep: /\.mp4$/, cap: () => ytfetch.CACHE_MAX, ages: true },
  { id: 'offline', label: 'Phone downloads', about: 'Videos converted for phones to save. Phones that already saved them keep them.', dir: () => cache('offline'), keep: /\.mp4$/, cap: () => offline.capBytes(), ages: true },
  { id: 'bif', label: 'Fast-forward previews', about: 'The pictures a TV shows while skipping through a video. How much space they can use is up to you, in Settings → Video playback.', dir: () => cache('bif'), keep: /\.bif$/, cap: () => bif.capBytes(), ages: false },
  { id: 'photos', label: 'Photo thumbnails', about: 'Smaller copies for the Photos page. Made again when a photo is looked at.', dir: () => cache('photos', 'thumbs'), keep: /./, cap: () => photos.capBytes(), ages: true },
  { id: 'subs', label: 'Subtitles', about: 'Subtitles taken out of video files. Made again when they\'re turned on.', dir: () => cache('subs'), keep: /\.(vtt|pics)$/, cap: () => subs.CACHE_MAX, ages: true },
  { id: 'links', label: 'Link icons', about: 'The icons on everyone\'s Links card. Fetched from the site again when they\'re needed.', dir: () => links.dir(), keep: /^[0-9a-f]{32}$/, cap: () => links.CACHE_MAX, ages: true },
  { id: 'themes', label: 'Theme music', about: 'Quiet copies of the shows\' themes. Made again when someone opens the show\'s page.', dir: () => themes.dir(), keep: /\.mp3$/, cap: () => themes.CACHE_MAX, ages: true },
  { id: 'books', label: 'Books', about: 'Books downloaded from Kavita, Komga or Calibre-Web to read here. Downloaded again when opened.', dir: () => cache('books'), keep: /\.(epub|pdf|cbz|cbr|zip|mobi|azw3?|fb2)$/i, cap: () => reader.CACHE_MAX, ages: true, before: () => reader.clearCaches() },
];
const HALF_MADE = /\.part(-\d+)?(\.\w+)?$|\.tmp$|\.part-\d+/; // written to, then renamed when finished

function conf() {
  const d = store.get();
  if (!d.cache || typeof d.cache !== 'object') d.cache = {};
  if (!DAYS.includes(d.cache.days)) d.cache.days = 60;
  return d.cache;
}

function list(dir) {
  let names;
  try { names = readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    try {
      const st = statSync(join(dir, n));
      if (st.isFile()) out.push({ n, p: join(dir, n), size: st.size, mtime: st.mtimeMs, used: Math.max(st.atimeMs, st.mtimeMs) });
    } catch { /* gone already */ }
  }
  return out;
}

/** Size of a folder and everything in it */
function du(path) {
  let total = 0;
  let files = 0;
  const walk = (p) => {
    let st;
    try { st = statSync(p); } catch { return; }
    if (st.isDirectory()) { let names = []; try { names = readdirSync(p); } catch { /* fine */ } for (const n of names) walk(join(p, n)); } else { total += st.size; files++; }
  };
  walk(path);
  return { bytes: total, files };
}

const rm = (p, tally) => {
  try { const st = statSync(p); rmSync(p, { recursive: true, force: true }); tally.files++; tally.bytes += st.isDirectory() ? 0 : st.size; } catch { /* fine */ }
};

/** Folders that ffmpeg and the preview maker leave in the temp folder when SignalBox stops halfway */
function tempLeftovers(tally, now) {
  const live = new Set(transcode.hlsDirs());
  let names = [];
  try { names = readdirSync(transcode.HLS_ROOT); } catch { return; }
  for (const n of names) {
    const hls = n.startsWith('sb-hls-');
    if (!hls && !n.startsWith('sb-bif-')) continue;
    const p = join(transcode.HLS_ROOT, n);
    if (live.has(p)) continue;
    let st;
    try { st = statSync(p); } catch { continue; }
    if (now - st.mtimeMs < (hls ? 10 * 60e3 : HOUR)) continue; // still being written by something
    const size = du(p).bytes;
    rm(p, tally);
    tally.bytes += size;
  }
}

/** Oldest used first until the folder fits */
function fit(files, cap, tally) {
  let total = files.reduce((a, f) => a + f.size, 0);
  for (const f of [...files].sort((a, b) => a.used - b.used)) {
    if (total <= cap) break;
    rm(f.p, tally);
    total -= f.size;
  }
}

/** One clean-up pass. Returns what it removed. */
export function run({ now = Date.now() } = {}) {
  const tally = { files: 0, bytes: 0 };
  const days = conf().days;
  for (const a of AREAS) {
    const files = list(a.dir());
    const kept = [];
    for (const f of files) {
      if (HALF_MADE.test(f.n)) { if (now - f.mtime > HOUR) rm(f.p, tally); continue; }
      if (!a.keep.test(f.n)) continue;
      if (a.ages && days && now - f.used > days * DAY) { rm(f.p, tally); continue; }
      kept.push(f);
    }
    fit(kept, a.cap(), tally);
  }
  for (const r of [offline.dropHalfMade(), offline.makeRoom()]) { tally.files += r.files; tally.bytes += r.bytes; }
  zipimport.sweep(now); // zips nobody put in a repo
  immichlib.sweep(now); // uploads to Immich that stopped halfway
  tempLeftovers(tally, now);
  bif.pruneMissing(tally);
  conf().last = { at: now, files: tally.files, bytes: tally.bytes };
  store.save();
  if (tally.files) console.log(`[signalbox] Clean-up: removed ${tally.files} cached file${tally.files === 1 ? '' : 's'} (${(tally.bytes / 1048576).toFixed(1)} MB)`);
  return tally;
}

let timer = null;
export function start(first = 60e3) {
  clearTimeout(timer);
  const tick = () => {
    try { run(); } catch (err) { console.error(`[signalbox] clean-up failed: ${err.message}`); }
    timer = setTimeout(tick, 6 * HOUR);
    timer.unref?.();
  };
  timer = setTimeout(tick, first);
  timer.unref?.();
}
export const stop = () => clearTimeout(timer);

/** For Settings → Cached files */
export function status() {
  const c = conf();
  const areas = AREAS.map((a) => {
    const files = list(a.dir()).filter((f) => a.keep.test(f.n) && !HALF_MADE.test(f.n));
    return { id: a.id, label: a.label, about: a.about, bytes: files.reduce((x, f) => x + f.size, 0), files: files.length, cap: a.cap(), ages: a.ages };
  });
  const live = transcode.hlsDirs().reduce((x, d) => x + du(d).bytes, 0);
  const mem = process.memoryUsage();
  return {
    areas,
    converting: live,
    disk: offline.diskSpace(),
    total: areas.reduce((x, a) => x + a.bytes, 0) + live,
    days: c.days,
    choices: DAYS,
    last: c.last || null,
    memory: { rss: mem.rss, heap: mem.heapUsed },
  };
}

export function save(b) {
  if (b && b.days !== undefined) {
    const d = Number(b.days);
    if (!DAYS.includes(d)) throw new UpstreamError('Pick one of the listed choices', 400);
    conf().days = d;
    store.save();
  }
  return status();
}

/** Empties one cache (or all of them with id "all"). Files being made right now are left alone. */
export function clear(id) {
  const areas = id === 'all' ? AREAS : AREAS.filter((a) => a.id === id);
  if (!areas.length) throw new UpstreamError('Unknown cache', 404);
  const tally = { files: 0, bytes: 0 };
  for (const a of areas) {
    a.before?.();
    if (a.id === 'offline') { const r = offline.dropHalfMade(); tally.files += r.files; tally.bytes += r.bytes; }
    for (const f of list(a.dir())) if (a.keep.test(f.n) && !HALF_MADE.test(f.n)) rm(f.p, tally);
  }
  console.log(`[signalbox] Cached files: emptied ${id === 'all' ? 'every cache' : areas[0].label} (${tally.files} file${tally.files === 1 ? '' : 's'}, ${(tally.bytes / 1048576).toFixed(1)} MB)`);
  return { removed: tally, ...status() };
}
