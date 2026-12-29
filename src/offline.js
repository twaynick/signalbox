// Downloads for watching offline on a phone or laptop.
//
// A phone needs a plain MP4 (H.264 + AAC) it can play with no server around. If the file already is
// one, at or under the quality asked for, the page saves the file as it is. Otherwise SignalBox makes
// one in the background (one at a time, the rest wait their turn) and keeps it in
// config/cache/offline, so a second phone or a second try doesn't convert again. The cache is
// trimmed, oldest first, past SB_OFFLINE_CACHE_MB (default 20 GB), and sooner on a small disk: 2 GB always stay free
// (SB_KEEP_FREE_MB), because accounts, settings and updates need that disk too.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import * as store from './store.js';
import * as transcode from './transcode.js';
import { UpstreamError } from './util.js';

/** Phones fetch a download in pieces this big, so one that's cut off goes on from the last whole piece. */
export const PIECE = 16 * 1024 * 1024;
/** Tells a phone whether the pieces it has are still of the same file */
const version = (...bits) => createHash('sha1').update(bits.join('|')).digest('hex').slice(0, 16);

export const HEIGHTS = [1080, 720, 480];
const dir = () => join(store.configDir, 'cache', 'offline');
export const capBytes = () => (Number(process.env.SB_OFFLINE_CACHE_MB) || 20 * 1024) * 1024 * 1024;

/** The disk with the config folder: { free, total } in bytes, or null when the system doesn't say */
let look = () => { try { const s = statfsSync(store.configDir); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return null; } };
export const _setDisk = (fn) => { const was = look; look = fn; return () => { look = was; }; }; // tests
export const diskSpace = () => look();
export const keepFree = () => (Number(process.env.SB_KEEP_FREE_MB) || 2048) * 1024 * 1024;
export const gb = (n) => (n < 1024 ** 3 ? `${Math.round(n / 1024 ** 2)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`);
const fullText = () => { const d = look(); return `Your server's disk is full${d ? ` (${gb(d.free)} free)` : ''}. Make room on it, for example in Settings → Cached files, and try again.`; };

/** Deletes converted copies, least recently used first, until this much is free. Never one a phone is fetching right now. */
export function makeRoom(bytes = keepFree()) {
  const removed = { files: 0, bytes: 0 };
  let d = look();
  if (d && d.free < bytes) {
    for (const f of copies().sort((a, b) => a.t - b.t)) {
      if (Date.now() - f.t < 30 * 60000) continue;
      rmSync(join(dir(), f.n), { force: true });
      removed.files++;
      removed.bytes += f.size;
      d = look();
      if (!d || d.free >= bytes) break;
    }
  }
  return { ...removed, ok: !d || d.free >= bytes, free: d ? d.free : Infinity };
}
/** Half-made files of conversions that aren't running: SignalBox was restarted in the middle of one */
export function dropHalfMade() {
  const removed = { files: 0, bytes: 0 };
  let names = [];
  try { names = readdirSync(dir()); } catch { return removed; }
  for (const n of names) {
    if (!n.endsWith('.part') || n === `${running}.part`) continue;
    try { removed.bytes += statSync(join(dir(), n)).size; rmSync(join(dir(), n), { force: true }); removed.files++; } catch { /* gone already */ }
  }
  return removed;
}

const jobs = new Map(); // name → { state: 'queued'|'converting'|'failed', pct, error, marks, run() }
const queue = [];

// Who hears when a conversion is done: the device that asked, unless it still has SignalBox open and asks by itself.
// job.tell: device → send(worked)
const TELL = { ms: 10000 };
export const _setTellWait = (ms) => { TELL.ms = ms; }; // tests
const telling = new Map(); // "name|device" → timer
const hush = (name, device) => { clearTimeout(telling.get(`${name}|${device}`)); telling.delete(`${name}|${device}`); };
function tellAll(name, j, worked) {
  for (const [device, send] of j.tell) {
    hush(name, device);
    const t = setTimeout(() => { telling.delete(`${name}|${device}`); send(worked); }, TELL.ms);
    t.unref();
    telling.set(`${name}|${device}`, t);
  }
}

let running = null;

const nameFor = (file, height, audio) => `${createHash('sha1').update(`${file.path}|${file.size}|${file.mtime}|${height}|${audio}`).digest('hex').slice(0, 20)}.mp4`;

/** Can the file go to a phone as it is? */
function asIs(file, p, height, audio) {
  const v = p.video;
  const a = p.audio.find((x) => x.n === audio) || p.audio[0];
  const def = p.audio.find((x) => x.default) || p.audio[0];
  return ['.mp4', '.m4v'].includes(file.ext) && v && v.codec === 'h264' && v.bitDepth === 8 && !v.hdr && v.height <= height + 8
    && (!a || ['aac', 'mp3'].includes(a.codec)) && (!a || !def || a.n === def.n);
}

/** About how big the download will be, in bytes */
const MBPS = { 1080: 8, 720: 4, 480: 2 };
const estimate = (p, height) => Math.round(((MBPS[height] || 4) * 1e6 + 160e3) / 8 * (p.duration || 0));

/**
 * How fast a conversion goes, from its latest marks ([{ at: ms, done: seconds of video }], newest last):
 * `speed` is times playing speed, `left` is seconds to go. Nothing for the first two seconds, or once ffmpeg
 * has gone quiet (it doesn't report while it puts the finished file in order).
 */
export function pace(marks, duration, now = Date.now()) {
  const a = marks[0];
  const b = marks[marks.length - 1];
  if (!a || b.at - a.at < 2000 || now - b.at > 10000 || b.done <= a.done) return { speed: null, left: null };
  const speed = (b.done - a.done) / ((now - a.at) / 1000);
  return { speed: Math.round(speed * 100) / 100, left: duration ? Math.max(0, Math.round((duration - b.done) / speed)) : null };
}

/**
 * Where a download stands: ready (with its size, as-is or made), converting/queued (with pct, speed and time left), or failed.
 * `start` begins the conversion if it isn't made yet. `tell` ({ device, send }) is called once it's done, or not
 * anymore with `quiet`. `who` is the device asking: a conversion goes on until every device that wanted it has
 * stopped it (`drop`), or has asked for the same video in another size. `again`: somebody pressed a button, so one
 * that failed is tried once more.
 */
export async function status(file, { height = 720, audio, start = false, tell = null, quiet = false, who = null, drop = false, again = false } = {}) {
  height = HEIGHTS.includes(Number(height)) ? Number(height) : 720;
  const p = await transcode.probe(file);
  if (!p.video) throw new UpstreamError('There\'s no video in this file', 400);
  const def = (p.audio.find((a) => a.default) || p.audio[0] || { n: 0 }).n;
  const track = p.audio.some((a) => a.n === Number(audio)) ? Number(audio) : def;
  if (who) for (const [n, o] of [...jobs]) if (o.who.has(who) && o.path === file.path && (drop ? n === nameFor(file, height, track) : start && n !== nameFor(file, height, track))) leave(n, o, who);
  if (asIs(file, p, height, track)) return { state: 'ready', asIs: true, v: version(file.path, file.size, file.mtime), piece: PIECE, size: file.size, duration: p.duration, height: p.video.height };
  const name = nameFor(file, height, track);
  const out = join(dir(), name);
  if (again && start && jobs.get(name)?.state === 'failed') jobs.delete(name);
  const waiting = jobs.get(name);
  if (tell) hush(name, tell.device); // it's asking, so it knows
  if (tell && waiting) { if (quiet) waiting.tell.delete(tell.device); else waiting.tell.set(tell.device, tell.send); }
  try {
    const st = statSync(out);
    utimesSync(out, new Date(), st.mtime); // recently used: trimmed last
    return { state: 'ready', asIs: false, v: version(name, st.size, Math.floor(st.mtimeMs / 1000)), piece: PIECE, size: st.size, duration: p.duration, height: Math.min(height, p.video.height), name };
  } catch { /* not made yet */ }
  const job = jobs.get(name);
  if (job && who && !drop) job.who.add(who);
  if (job) return { state: job.state, ...(job.state === 'queued' ? { ahead: queue.indexOf(name) + (running ? 1 : 0) } : {}), pct: job.pct, error: job.error, ...pace(job.marks, p.duration), duration: p.duration, estimate: estimate(p, height) };
  if (!start || drop) return { state: 'none', duration: p.duration, estimate: estimate(p, height) };
  const s = transcode.settings();
  if (!s.enabled) throw new UpstreamError('This file needs converting for a phone, and converting is turned off in Settings → Video playback', 409);
  if (!(await transcode.tools()).ffmpeg) throw new UpstreamError('ffmpeg isn\'t installed in this container', 501);
  const j = { state: 'queued', pct: 0, error: null, marks: [], path: file.path, who: new Set(who ? [who] : []), tell: new Map(tell && !quiet ? [[tell.device, tell.send]] : []) };
  j.run = () => convert(j, file, p, height, track, name);
  jobs.set(name, j);
  queue.push(name);
  next();
  return { state: j.state, ...(j.state === 'queued' ? { ahead: queue.indexOf(name) + (running ? 1 : 0) } : {}), pct: 0, duration: p.duration, estimate: estimate(p, height) };
}

/** The finished file to send: the original, or the one made for phones. With `v`, only if it's still that same file. */
export async function fileToSend(file, { height = 720, audio, v } = {}) {
  const st = await status(file, { height, audio });
  if (st.state !== 'ready') throw new UpstreamError('That download isn\'t ready yet', 409);
  if (v && v !== st.v) throw new UpstreamError('That file has changed, so the download starts over', 409);
  if (st.asIs) return file;
  const path = join(dir(), st.name);
  return { path, size: statSync(path).size, ext: '.mp4', mtime: 0 };
}

/** One device doesn't want it anymore. When nobody does, the conversion stops and the next in line can start. */
function leave(name, j, who) {
  j.who.delete(who);
  if (j.who.size || !['queued', 'converting'].includes(j.state)) return;
  j.stopped = true;
  jobs.delete(name);
  const i = queue.indexOf(name);
  if (i >= 0) queue.splice(i, 1);
  if (j.proc) j.proc.kill('SIGKILL');
}

// Phones ask every few seconds while a video is converted, and for each piece. The file is looked up once a minute, and a
// Radarr or Sonarr that's busy or restarting meanwhile doesn't end a download that's going well.
const found = new Map(); // "episode/5" → { file, at }
export async function fileOf(kind, id, look) {
  const key = `${kind}/${id}`;
  const was = found.get(key);
  // Still the same file, going by its size and date? (gone or replaced: ask where it is now)
  const same = () => { try { const st = statSync(was.file.path); return st.size === was.file.size && st.mtimeMs === was.file.mtime; } catch { return false; } };
  if (was && Date.now() - was.at < 60000 && same()) return was.file;
  let file;
  try { file = await look(kind, id); } catch (err) {
    if (was && !(err.status < 500) && same()) return was.file;
    throw err;
  }
  found.delete(key);
  found.set(key, { file, at: Date.now() });
  if (found.size > 200) found.delete(found.keys().next().value);
  return file;
}
export const _forgetFiles = (age = 0) => { for (const x of found.values()) x.at -= age; }; // tests

function next() {
  if (running || !queue.length) return;
  const name = queue.shift();
  const j = jobs.get(name);
  if (!j) return next();
  running = name;
  j.state = 'converting';
  Promise.resolve().then(j.run).catch((err) => { // like a disk so full that not even the folder can be made
    console.error(`[signalbox] converting for a phone: ${err.message}`);
    if (!j.stopped) fail(name, j, err.code === 'ENOSPC' ? fullText() : `Converting didn't work: ${err.message}`);
  }).finally(() => { running = null; next(); });
}

function fail(name, j, why) {
  j.state = 'failed';
  j.error = why;
  tellAll(name, j, false);
  setTimeout(() => { if (jobs.get(name) === j) jobs.delete(name); }, 10 * 60000).unref?.();
}

function convert(j, file, p, height, audio, name) {
  mkdirSync(dir(), { recursive: true });
  const part = join(dir(), `${name}.part`);
  const attempt = (method, tl) => new Promise((resolve) => {
    if (j.stopped) { resolve({ ok: false, err: '' }); return; }
    const v = transcode.videoArgs(method, height, p, tl);
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...v.pre, '-i', file.path,
      '-map', '0:v:0', '-map', `0:a:${audio}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
      ...v.args, '-c:a', 'aac', '-ac', '2', '-b:a', '160k', '-movflags', '+faststart', '-f', 'mp4', '-progress', 'pipe:1', '-nostats', part];
    const proc = spawn(transcode.FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    j.proc = proc;
    let err = '';
    let buf = '';
    j.pct = 0; // a second try starts over
    j.marks = [];
    proc.stdout.on('data', (d) => {
      buf += d;
      const m = [...buf.matchAll(/out_time_(?:us|ms)=(\d+)/g)].pop();
      if (m) {
        const done = Number(m[1]) / 1e6;
        const at = Date.now();
        if (p.duration) j.pct = Math.min(99, Math.round((done / p.duration) * 100));
        j.marks.push({ at, done });
        while (at - j.marks[0].at > 20000) j.marks.shift(); // the last 20 seconds count
      }
      if (buf.length > 4000) buf = buf.slice(-400);
    });
    proc.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    proc.on('error', (e) => resolve({ ok: false, err: e.message }));
    // The estimate can be off, and other things use this disk too: stop before it's really full
    const watch = setInterval(() => {
      if (makeRoom(keepFree() / 2).ok) return;
      j.full = true;
      proc.kill('SIGKILL');
    }, 2000);
    watch.unref();
    proc.on('close', (code) => { clearInterval(watch); resolve({ ok: code === 0, err: err.trim() }); });
  });
  return (async () => {
    dropHalfMade();
    const need = estimate(p, height);
    const room = makeRoom(keepFree() + need);
    // The estimate is on the high side, so a bit less room is worth a try
    if (!room.ok && room.free - keepFree() < need / 3) { console.error(`[signalbox] not converting ${file.path} for a phone: ${gb(room.free)} free, about ${gb(need)} needed`); fail(name, j, fullText()); return; }
    const tl = await transcode.tools();
    const method = transcode.settings().method;
    let r = await attempt(method, tl);
    const noRoom = () => j.full || /No space left/i.test(r.err || '');
    if (!r.ok && !noRoom() && method !== 'software') r = await attempt('software', tl);
    if (j.stopped) { rmSync(part, { force: true }); return; }
    if (!r.ok) {
      rmSync(part, { force: true });
      console.error(`[signalbox] converting ${file.path} for a phone: ${j.full ? 'stopped, the disk is almost full' : r.err || 'ffmpeg stopped'}`);
      fail(name, j, noRoom() ? fullText() : `Converting didn't work: ${(r.err || 'ffmpeg stopped').split('\n').filter(Boolean).slice(-1)[0].slice(0, 200)}`);
      return;
    }
    renameSync(part, join(dir(), name));
    jobs.delete(name);
    trim(name);
    makeRoom();
    tellAll(name, j, true);
  })();
}

/** The finished copies, with when each was last used */
function copies() {
  try {
    return readdirSync(dir()).filter((n) => n.endsWith('.mp4')).map((n) => { const st = statSync(join(dir(), n)); return { n, size: st.size, t: Math.max(st.atimeMs, st.mtimeMs) }; });
  } catch { return []; }
}
/** Oldest first, until the cache fits (never the one just made). */
function trim(keep) {
  const files = copies();
  let total = files.reduce((a, f) => a + f.size, 0);
  for (const f of files.sort((a, b) => a.t - b.t)) {
    if (total <= capBytes()) break;
    if (f.n === keep) continue;
    rmSync(join(dir(), f.n), { force: true });
    total -= f.size;
  }
}

export const _jobs = jobs; // tests
