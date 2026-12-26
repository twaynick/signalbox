// Fast-forward preview pictures for Roku, in Roku's BIF format: one small JPEG every 10 seconds,
// packed into one file with an index. Made once per video by ffmpeg, from keyframes when there are enough
// of them (each slot gets the nearest), kept in the config folder, oldest cleared first.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, statfsSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as store from './store.js';
import * as transcode from './transcode.js';

export const INTERVAL = 10; // seconds between pictures
const WIDTH = 320; // Roku's size for HD previews (320×180 for 16:9)
/** The folder's limit: chosen in Settings → Video playback */
export const capBytes = () => transcode.settings().previewsMB * 1024 * 1024;
const cacheDir = () => join(store.configDir, 'cache', 'bif');
const MAGIC = Buffer.from([0x89, 0x42, 0x49, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]);

// The number goes up when older ones have to be made again. 2: until 0.103.11, one picture could fill many slots.
const CURRENT = '-2.bif';
const pathFor = (file) => join(cacheDir(), `${createHash('sha1').update(`${file.path}|${file.mtime}`).digest('hex')}${CURRENT}`);

/** Packs JPEGs (one per INTERVAL seconds, from 0) into a BIF file. */
export function pack(jpegs, interval = INTERVAL) {
  const head = Buffer.alloc(64);
  MAGIC.copy(head, 0);
  head.writeUInt32LE(0, 8); // version
  head.writeUInt32LE(jpegs.length, 12);
  head.writeUInt32LE(interval * 1000, 16); // each index step is this many milliseconds
  const index = Buffer.alloc((jpegs.length + 1) * 8);
  let at = 64 + index.length;
  jpegs.forEach((j, i) => {
    index.writeUInt32LE(i, i * 8);
    index.writeUInt32LE(at, i * 8 + 4);
    at += j.length;
  });
  index.writeUInt32LE(0xffffffff, jpegs.length * 8);
  index.writeUInt32LE(at, jpegs.length * 8 + 4);
  return Buffer.concat([head, index, ...jpegs]);
}

/** Reads a BIF back (for tests): [{ t seconds, jpeg }] */
export function unpack(buf) {
  if (!buf.subarray(0, 8).equals(MAGIC)) throw new Error('not a BIF');
  const n = buf.readUInt32LE(12);
  const ms = buf.readUInt32LE(16) || 1000;
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = buf.readUInt32LE(64 + i * 8);
    const a = buf.readUInt32LE(64 + i * 8 + 4);
    const b = buf.readUInt32LE(64 + (i + 1) * 8 + 4);
    out.push({ t: (t * ms) / 1000, jpeg: buf.subarray(a, b) });
  }
  return out;
}

function trimCache() {
  let files = [];
  try { files = readdirSync(cacheDir()).filter((n) => n.endsWith('.bif')).map((n) => { const st = statSync(join(cacheDir(), n)); return { p: join(cacheDir(), n), size: st.size, t: st.atimeMs > st.mtimeMs ? st.atimeMs : st.mtimeMs }; }); } catch { return; }
  let total = files.reduce((a, f) => a + f.size, 0);
  const cap = capBytes();
  for (const f of files.sort((a, b) => a.t - b.t)) {
    if (total <= cap) break;
    try { rmSync(f.p); total -= f.size; } catch { /* fine */ }
  }
}

/** What the previews folder holds now, in bytes */
function cacheBytes() {
  let total = 0;
  try { for (const n of readdirSync(cacheDir())) if (n.endsWith('.bif')) total += statSync(join(cacheDir(), n)).size; } catch { /* none yet */ }
  return total;
}

// Files ffmpeg couldn't make previews for (bif name → when). The library pass doesn't try them again
// until the file changes (a new file has a new name); a play tries again after a day.
const failedPath = () => join(cacheDir(), 'failed.json');
let failed = null;
function failedList() {
  if (!failed) { try { failed = JSON.parse(readFileSync(failedPath(), 'utf8')) || {}; } catch { failed = {}; } }
  return failed;
}
function markFailed(out) {
  const f = failedList();
  f[out.split('/').pop()] = Date.now();
  const names = Object.keys(f);
  if (names.length > 5000) for (const n of names.sort((a, b) => f[a] - f[b]).slice(0, names.length - 5000)) delete f[n];
  try { mkdirSync(cacheDir(), { recursive: true }); writeFileSync(failedPath(), JSON.stringify(f)); } catch { /* fine */ }
}
const failedAt = (out) => failedList()[out.split('/').pop()] || 0;

// One at a time, newest request first: previews are nice to have, never worth slowing playback
const queue = [];
const building = new Map(); // bif path → promise
let busy = false;

const READ_MAX = 25 * 1024 * 1024; // bytes a second: the disk or NAS may be playing this same file to someone
const SPARSE = 1.5 * INTERVAL; // seconds without a picture: more than this, and every frame is looked at
const MISSING = 3 * INTERVAL; // more than this even then: the file wasn't read properly

/** The longest stretch without a picture, in seconds */
function longestGap(shots, dur) {
  let gap = 0;
  let last = 0;
  for (const s of shots) { gap = Math.max(gap, s.ms / 1000 - last); last = s.ms / 1000; }
  // The sound often runs on a little after the picture
  return Math.max(gap, dur - last - dur * 0.05);
}

const PICTURE = `scale=${WIDTH}:-2:flags=fast_bilinear,format=yuvj420p`;
// Pictures are named by their time in milliseconds. Always the lowest CPU priority and one core.
const NAMED = ['-enc_time_base', '1:1000', '-frame_pts', '1', '-q:v', '6', '-y'];
const ONLY_VIDEO = ['-map', '0:V:0', '-an', '-sn', '-dn', '-fps_mode', 'passthrough'];

function shotsIn(dir) {
  return readdirSync(dir).filter((n) => /^\d+\.jpg$/.test(n)).map((n) => ({ ms: Number(n.slice(0, -4)), name: n })).sort((a, b) => a.ms - b.ms);
}

/** Jumps to each slot and takes the keyframe there, so only a little of the file is read. False when jumping
 *  doesn't work well in this file (no index, so each jump reads everything before it). */
async function jump(file, dir, dur) {
  const from = Date.now();
  let n = 0;
  // Half a second on, or a keyframe right at that time can count as just after it; and one near the end
  const times = [];
  for (let t = 0; t < dur; t += INTERVAL) times.push(t ? t + 0.5 : 0);
  times.push(Math.max(0, dur - 1));
  for (const t of times) {
    await transcode.ffmpeg(['-threads', '1', '-noaccurate_seek', '-ss', String(t), '-copyts', '-start_at_zero', '-i', file.path, ...ONLY_VIDEO, '-frames:v', '1', '-vf', PICTURE, ...NAMED, join(dir, '%d.jpg')], 15000, { low: true });
    n++;
    if (n >= 4 && ((Date.now() - from) / n > 3000 || !shotsIn(dir).length)) return false;
  }
  return n > 0;
}

/** Reads the whole file: only its keyframes, or (all) every frame. Returns what ffmpeg had to say. */
async function readThrough(file, dir, all) {
  let size = 0;
  try { size = statSync(file.path).size; } catch { /* ffmpeg says what's wrong */ }
  const time = Math.max(20 * 60000, (size / READ_MAX) * 3000) * (all ? 6 : 1);
  const r = await transcode.ffmpeg(['-threads', '1', '-filter_threads', '1', ...(all ? [] : ['-skip_frame', 'nokey']), '-i', file.path, ...ONLY_VIDEO,
    '-vf', `${all ? `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${INTERVAL - 0.1})',` : ''}${PICTURE}`, ...NAMED, join(dir, '%d.jpg')], time, { low: true, maxRead: READ_MAX });
  return r.stderr.trim().split('\n').pop() || (r.ok ? '' : 'ffmpeg stopped early');
}

async function make(file, out, ahead = false) {
  const dir = mkdtempSync(join(tmpdir(), 'sb-bif-'));
  try {
    const p = await transcode.probe(file).catch(() => ({}));
    let why = '';
    const gapNow = () => { const s = shotsIn(dir); return s.length ? longestGap(s, p.duration || 0) : Infinity; };
    // One jump per picture. Not one run with -skip_frame nokey for every file: ffmpeg 9 loses keyframes of some
    // HEVC files that way ("Duplicate POC"), or all but the first, and then one picture filled every slot.
    if (!await jump(file, dir, p.duration || 0)) {
      why = await readThrough(file, dir, false);
      if (!shotsIn(dir).length && why) throw new Error(why);
    }
    // Some files have few keyframes: then every frame is decoded, which takes longer
    if (gapNow() > SPARSE) why = await readThrough(file, dir, true);
    const shots = shotsIn(dir);
    if (!shots.length) throw new Error(why || 'no pictures came out');
    // Never fill a long stretch with one picture: none at all is better than the wrong ones
    if (gapNow() > MISSING) throw new Error(`${Math.round(gapNow())} seconds in a row have no picture${why ? ` (${why})` : ''}`);
    const dur = p.duration || shots[shots.length - 1].ms / 1000 + INTERVAL;
    const slots = Math.max(1, Math.min(Math.ceil(dur / INTERVAL), 100000));
    const picked = [];
    let k = 0;
    for (let i = 0; i < slots; i++) {
      const t = i * INTERVAL * 1000;
      while (k + 1 < shots.length && Math.abs(shots[k + 1].ms - t) <= Math.abs(shots[k].ms - t)) k++;
      picked.push(shots[k].name);
    }
    const cache = new Map();
    const jpegs = picked.map((n) => { if (!cache.has(n)) cache.set(n, readFileSync(join(dir, n))); return cache.get(n); });
    mkdirSync(cacheDir(), { recursive: true });
    const buf = pack(jpegs);
    // Made ahead and it doesn't fit: keep the ones already made instead of trimming them (they'd only be made again)
    if (ahead && sweep.bytes + buf.length > capBytes()) throw Object.assign(new Error('the previews folder is full'), { full: true });
    const tmp = `${out}.${process.pid}.tmp`;
    writeFileSync(tmp, buf);
    renameSync(tmp, out);
    if (ahead) sweep.bytes += buf.length;
    else trimCache();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Made ahead of time: when nobody is waiting on one, the library is worked through, newest first
let feed = null;
const seen = new Set(); // previews the current library pass wants
let orphans = null; // the last complete pass's list, for pruneMissing()
const sweep = { on: false, checked: 0, made: 0, failed: 0, skipped: 0, total: 0, at: 0, full: false, disk: false, bytes: 0 };
const FULL_AT = 0.9; // the pass stops when the folder is this full, so it never trims its own work and makes it again

function stopFull(disk = false) {
  feed = null;
  seen.clear();
  Object.assign(sweep, { on: false, at: Date.now(), full: !disk, disk });
}

/** Free space on the disk with the config folder, or null when the system doesn't say */
export function diskFree() {
  try { const s = statfsSync(store.configDir); return s.bavail * s.bsize; } catch { return null; }
}
// People's accounts and settings are on that disk too, so the library pass never takes its last gigabyte
const diskLow = () => { const free = diskFree(); return free !== null && free < (Number(process.env.SB_KEEP_FREE_MB) || 1024) * 1024 * 1024; };

async function fromFeed() {
  while (feed && !queue.length) {
    let file;
    try { file = await feed.next(); } catch { file = undefined; } // one that can't be read is skipped
    if (file === null) {
      const complete = feed.complete !== false;
      feed = null;
      Object.assign(sweep, { on: false, at: Date.now(), total: sweep.checked });
      // A full pass with every file read: previews for files that are gone (deleted, or replaced by a better copy) can go
      if (complete && !sweep.skipped && seen.size) { orphans = new Set(seen); seen.clear(); }
      return null;
    }
    sweep.checked++;
    if (!file) { sweep.skipped++; continue; }
    const out = pathFor(file);
    seen.add(out);
    if (existsSync(out) || building.has(out)) continue;
    if (failedAt(out)) { sweep.failed++; continue; } // failed before: not again until the file changes
    // Out of room: stop here. Trimming the oldest to make more would only mean making those again next pass,
    // forever. The rest are made the first time each one plays.
    if (sweep.bytes >= capBytes() * FULL_AT) { stopFull(); return null; }
    if (diskLow()) { stopFull(true); return null; }
    return { file, out, done: () => {}, ahead: true };
  }
  return null;
}

let waiting = null;
async function next() {
  if (busy) return;
  // The library pass waits while anyone is watching something converted: that needs the CPU more
  if (!queue.length && feed && transcode.activeSessions().length) {
    if (!waiting) waiting = setTimeout(() => { waiting = null; next(); }, Number(process.env.SB_AHEAD_WAIT_MS) || 30000);
    waiting.unref?.();
    return;
  }
  busy = true;
  // Someone waiting (a play) always goes first; the library pass only fills quiet time
  const job = queue.shift() || await fromFeed().catch(() => null);
  if (!job) { busy = false; if (queue.length) next(); return; }
  if (job.ahead) building.set(job.out, Promise.resolve(job.out));
  try { await make(job.file, job.out, !!job.ahead); if (job.ahead) sweep.made++; job.done(); } catch (err) {
    if (err.full) { stopFull(); return; }
    if (job.ahead) sweep.failed++;
    markFailed(job.out);
    console.error(`[signalbox] fast-forward previews for ${job.file.path.split('/').pop()} failed: ${err.message}`);
    job.done(err);
  } finally { busy = false; building.delete(job.out); next(); }
}

/** The finished BIF's path, or null while it's being made (this starts it). */
export function ready(file) {
  const out = pathFor(file);
  if (existsSync(out)) {
    try { const now = new Date(); utimesSync(out, now, now); } catch { /* fine */ } // recently used stays in the cache
    return out;
  }
  start(file);
  return null;
}

/** Being made now, or waiting its turn (for tests) */
export const making = (file) => building.has(pathFor(file));

/** Starts making one (if it isn't made or underway). Resolves when it's done.
 *  later: nobody is watching it yet (the next episode), so it goes behind the ones that are playing. */
export function start(file, { later = false } = {}) {
  const out = pathFor(file);
  if (existsSync(out)) return Promise.resolve(out);
  if (!building.has(out) && failedAt(out) > Date.now() - 24 * 3600e3) return Promise.resolve(null); // failed in the last day
  // Asked for as the next episode, and playing now: to the front
  const waits = later ? -1 : queue.findIndex((j) => j.later && j.out === out);
  if (waits >= 0) queue.unshift({ ...queue.splice(waits, 1)[0], later: false });
  if (!building.has(out)) {
    let done;
    const p = new Promise((res, rej) => { done = (err) => (err ? rej(err) : res(out)); });
    p.catch(() => {});
    building.set(out, p);
    queue[later ? 'push' : 'unshift']({ file, out, done, later });
    if (queue.length > 20) { const dropped = queue.pop(); building.delete(dropped.out); dropped.done(new Error('too many waiting')); }
    next();
  }
  return building.get(out);
}

/** Works through { total, next() } in the background (next() gives a file, undefined to skip one, or null at the end). */
export function makeAhead(source) {
  feed = source;
  Object.assign(sweep, { on: true, checked: 0, made: 0, failed: 0, skipped: 0, total: source.total || 0, full: false, disk: false, bytes: cacheBytes() });
  seen.clear();
  next();
}

export function stopAhead() { feed = null; sweep.on = false; seen.clear(); }

/** How the made-ahead pass is going, for Settings → Video playback */
export const aheadStatus = () => ({ ...sweep, limit: capBytes(), building: busy });

/** The limit was changed in Settings: a smaller one is kept to right away */
export function limitChanged() {
  trimCache();
  sweep.bytes = cacheBytes();
  if (sweep.bytes < capBytes() * FULL_AT) sweep.full = false;
}

/** After a complete library pass: removes previews of files the library no longer has (older than a day,
 *  so one made for a just-added file before the pass reached it stays), and ones an older version made.
 *  Called by the clean-up. */
export function pruneMissing(tally = { files: 0, bytes: 0 }, now = Date.now()) {
  let old = [];
  try { old = readdirSync(cacheDir()).filter((n) => n.endsWith('.bif') && !n.endsWith(CURRENT)); } catch { return tally; }
  for (const n of old) {
    const p = join(cacheDir(), n);
    try { const { size } = statSync(p); rmSync(p, { force: true }); tally.files++; tally.bytes += size; } catch { /* gone already */ }
  }
  const want = orphans;
  if (!want) return tally;
  orphans = null;
  let names = [];
  try { names = readdirSync(cacheDir()); } catch { return tally; }
  for (const n of names) {
    if (!n.endsWith('.bif')) continue;
    const p = join(cacheDir(), n);
    if (want.has(p) || building.has(p)) continue;
    try {
      const st = statSync(p);
      if (now - Math.max(st.mtimeMs, st.atimeMs) < 24 * 3600e3) continue;
      rmSync(p, { force: true });
      tally.files++;
      tally.bytes += st.size;
    } catch { /* gone already */ }
  }
  return tally;
}
