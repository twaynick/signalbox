// Downloads for watching offline on a phone or laptop.
//
// A phone needs a plain MP4 (H.264 + AAC) it can play with no server around. If the file already is
// one, at or under the quality asked for, the page saves the file as it is. Otherwise SignalBox makes
// one in the background (one at a time, the rest wait their turn) and keeps it in
// config/cache/offline, so a second phone or a second try doesn't convert again. The cache is
// trimmed, oldest first, past SB_OFFLINE_CACHE_MB (default 20 GB).

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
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
 * anymore with `quiet`.
 */
export async function status(file, { height = 720, audio, start = false, tell = null, quiet = false } = {}) {
  height = HEIGHTS.includes(Number(height)) ? Number(height) : 720;
  const p = await transcode.probe(file);
  if (!p.video) throw new UpstreamError('There\'s no video in this file', 400);
  const def = (p.audio.find((a) => a.default) || p.audio[0] || { n: 0 }).n;
  const track = p.audio.some((a) => a.n === Number(audio)) ? Number(audio) : def;
  if (asIs(file, p, height, track)) return { state: 'ready', asIs: true, v: version(file.path, file.size, file.mtime), piece: PIECE, size: file.size, duration: p.duration, height: p.video.height };
  const name = nameFor(file, height, track);
  const out = join(dir(), name);
  const waiting = jobs.get(name);
  if (tell) hush(name, tell.device); // it's asking, so it knows
  if (tell && waiting) { if (quiet) waiting.tell.delete(tell.device); else waiting.tell.set(tell.device, tell.send); }
  try {
    const st = statSync(out);
    utimesSync(out, new Date(), st.mtime); // recently used: trimmed last
    return { state: 'ready', asIs: false, v: version(name, st.size, Math.floor(st.mtimeMs / 1000)), piece: PIECE, size: st.size, duration: p.duration, height: Math.min(height, p.video.height), name };
  } catch { /* not made yet */ }
  const job = jobs.get(name);
  if (job) return { state: job.state, pct: job.pct, error: job.error, ...pace(job.marks, p.duration), duration: p.duration, estimate: estimate(p, height) };
  if (!start) return { state: 'none', duration: p.duration, estimate: estimate(p, height) };
  const s = transcode.settings();
  if (!s.enabled) throw new UpstreamError('This file needs converting for a phone, and converting is turned off in Settings → Video playback', 409);
  if (!(await transcode.tools()).ffmpeg) throw new UpstreamError('ffmpeg isn\'t installed in this container', 501);
  const j = { state: 'queued', pct: 0, error: null, marks: [], tell: new Map(tell && !quiet ? [[tell.device, tell.send]] : []) };
  j.run = () => convert(j, file, p, height, track, name);
  jobs.set(name, j);
  queue.push(name);
  next();
  return { state: j.state, pct: 0, duration: p.duration, estimate: estimate(p, height) };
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

function next() {
  if (running || !queue.length) return;
  const name = queue.shift();
  const j = jobs.get(name);
  if (!j) return next();
  running = name;
  j.state = 'converting';
  j.run().finally(() => { running = null; next(); });
}

function convert(j, file, p, height, audio, name) {
  mkdirSync(dir(), { recursive: true });
  const part = join(dir(), `${name}.part`);
  const attempt = (method, tl) => new Promise((resolve) => {
    const v = transcode.videoArgs(method, height, p, tl);
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...v.pre, '-i', file.path,
      '-map', '0:v:0', '-map', `0:a:${audio}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
      ...v.args, '-c:a', 'aac', '-ac', '2', '-b:a', '160k', '-movflags', '+faststart', '-f', 'mp4', '-progress', 'pipe:1', '-nostats', part];
    const proc = spawn(transcode.FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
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
    proc.on('close', (code) => resolve({ ok: code === 0, err: err.trim() }));
  });
  return (async () => {
    const tl = await transcode.tools();
    const method = transcode.settings().method;
    let r = await attempt(method, tl);
    if (!r.ok && method !== 'software') r = await attempt('software', tl);
    if (!r.ok) {
      rmSync(part, { force: true });
      j.state = 'failed';
      tellAll(name, j, false);
      j.error = `Converting didn't work: ${(r.err || 'ffmpeg stopped').split('\n').filter(Boolean).slice(-1)[0].slice(0, 200)}`;
      setTimeout(() => jobs.delete(name), 10 * 60000).unref?.();
      return;
    }
    renameSync(part, join(dir(), name));
    jobs.delete(name);
    trim(name);
    tellAll(name, j, true);
  })();
}

/** Oldest first, until the cache fits (never the one just made). */
function trim(keep) {
  let files = [];
  try {
    files = readdirSync(dir()).filter((n) => n.endsWith('.mp4')).map((n) => { const st = statSync(join(dir(), n)); return { n, size: st.size, t: Math.max(st.atimeMs, st.mtimeMs) }; });
  } catch { return; }
  let total = files.reduce((a, f) => a + f.size, 0);
  for (const f of files.sort((a, b) => a.t - b.t)) {
    if (total <= capBytes()) break;
    if (f.n === keep) continue;
    rmSync(join(dir(), f.n), { force: true });
    total -= f.size;
  }
}

export const _jobs = jobs; // tests
