// Intros and end credits, found by SignalBox itself (like Plex's "Skip intro" and "Skip credits").
//
// Three ways, best first:
//   1. Chapters in the file named like "Intro", "Opening", "Credits" or "Ending".
//   2. Episodes of the same season that share the same stretch of sound near the start (the theme
//      song) or near the end (the closing music). Each episode's sound is turned into a fingerprint:
//      eight small numbers a second, one bit for each rise or fall of energy between neighbouring
//      pitch bands (the Haitsma–Kalker method). Two episodes are slid past each other; the longest
//      run where the fingerprints agree is the part they share.
//   3. For end credits (and for movies): the last stretch where the picture is mostly
//      black with small bright text, read from keyframes only so it's quick. Episodes always get this
//      check too: all that episodes share is often just the studio's logo at the very end, and the
//      credits started well before it.
//
// Results are kept in the config folder by file (path, size and time), so a file is only looked at once.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as store from './store.js';
import { activeSessions, lowPriority } from './transcode.js';

const FFMPEG = process.env.SB_FFMPEG || 'ffmpeg';
const FFPROBE = process.env.SB_FFPROBE || 'ffprobe';
const VERSION = 2; // bump to look at every episode again after the method changes (movies keep what was found)

export const RATE = 5512;
const WIN = 2048;
const HOP = 689; // 0.125 s
export const STEP = HOP / RATE;
const BANDS = 33;
const MAX_BITS = 8; // of 32: two moments "sound the same" when at most this many bits differ
const GAP = Math.round(3 / STEP); // a run may have holes this long
const MIN_INTRO = 12;
const MAX_INTRO = 180;
const MIN_CREDITS = 15;
const HEAD = (dur) => Math.min(720, Math.max(60, dur * 0.45)); // seconds from the start where an intro can be
const TAIL = (dur) => Math.min(480, Math.max(60, dur * 0.3)); // seconds from the end where credits can be

const dir = () => join(store.configDir, 'cache', 'markers');
const dbFile = () => join(dir(), 'markers.json');
let db = null;
let saveTimer = null;

function loadDb() {
  if (db) return db;
  try { db = JSON.parse(readFileSync(dbFile(), 'utf8')); } catch { db = {}; }
  if (!db || typeof db !== 'object') db = {};
  return db;
}
function saveDb() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      mkdirSync(dir(), { recursive: true });
      const tmp = `${dbFile()}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(db));
      renameSync(tmp, dbFile());
    } catch (err) { console.error(`[signalbox] couldn't save intro/credits markers: ${err.message}`); }
  }, 1000);
  saveTimer.unref?.();
}
const keyOf = (file) => createHash('sha1').update(`${file.path}|${file.size}|${Math.round(file.mtime || 0)}`).digest('hex').slice(0, 24);

/** What's known about one file: { intro: {start,end}|null, credits: {start,end}|null, how } or null if not looked at yet. */
export function known(file) {
  const r = loadDb()[keyOf(file)];
  return r && r.v === VERSION ? r : null;
}
/** The same, or what an older version of SignalBox found: good enough until the file has been looked at again. */
const older = (file) => loadDb()[keyOf(file)] || null;
function remember(file, rec) {
  loadDb()[keyOf(file)] = { v: VERSION, at: Date.now(), ...rec };
  saveDb();
}
/** For the player: just the times, rounded to a tenth of a second. */
export function forPlayer(file) {
  const r = older(file);
  if (!r) return null;
  const t = (x) => (x ? { start: Math.round(x.start * 10) / 10, end: Math.round(x.end * 10) / 10 } : null);
  return { intro: t(r.intro), credits: t(r.credits) };
}

/* ---------- Running ffmpeg ---------- */

function collect(cmd, args, timeout = 10 * 60000) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    lowPriority(p.pid); // background work: playback and everything else go first
    const out = [];
    let err = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeout);
    p.stdout.on('data', (b) => out.push(b));
    p.stderr.on('data', (b) => { if (err.length < 4000) err += b; });
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, buf: Buffer.alloc(0), err: e.message }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, buf: Buffer.concat(out), err }); });
  });
}

/** Chapters in the file, as [{ start, end, title }] */
export async function chapters(path) {
  const r = await collect(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_chapters', '-show_format', path], 30000);
  if (!r.ok) return { chapters: [], duration: 0 };
  try {
    const j = JSON.parse(r.buf.toString());
    return {
      duration: Number(j.format && j.format.duration) || 0,
      chapters: (j.chapters || []).map((c) => ({ start: Number(c.start_time) || 0, end: Number(c.end_time) || 0, title: String((c.tags && c.tags.title) || '') })),
    };
  } catch { return { chapters: [], duration: 0 }; }
}

const INTRO_RE = /^(intro|introduction|opening( credits| titles| theme)?|op|theme( song)?|title sequence|main titles?|recap and intro)$/i;
const CREDITS_RE = /^(credits|end credits|closing credits|ending( credits| theme)?|ed|outro|end titles?)$/i;

export function fromChapters(list, duration) {
  const clean = (s) => s.trim().replace(/\s+/g, ' ');
  const intro = list.find((c) => INTRO_RE.test(clean(c.title)) && c.end > c.start && c.end - c.start <= 300 && c.start < duration * 0.5);
  const credits = [...list].reverse().find((c) => CREDITS_RE.test(clean(c.title)) && c.end > c.start && c.start > duration * 0.5);
  return {
    intro: intro ? { start: intro.start, end: intro.end } : null,
    credits: credits ? { start: credits.start, end: credits.end || duration } : null,
  };
}

/* ---------- Sound fingerprints ---------- */

const hann = new Float64Array(WIN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
// Band edges, spaced evenly in pitch from 300 Hz to 2 kHz (where music and voices are)
const edges = Array.from({ length: BANDS + 1 }, (_, i) => Math.round((300 * Math.pow(2000 / 300, i / BANDS) * WIN) / RATE));
const rev = (() => {
  const bits = Math.log2(WIN);
  const r = new Uint32Array(WIN);
  for (let i = 0; i < WIN; i++) { let x = i; let y = 0; for (let b = 0; b < bits; b++) { y = (y << 1) | (x & 1); x >>= 1; } r[i] = y; }
  return r;
})();
const cosT = new Float64Array(WIN / 2).map((_, i) => Math.cos((-2 * Math.PI * i) / WIN));
const sinT = new Float64Array(WIN / 2).map((_, i) => Math.sin((-2 * Math.PI * i) / WIN));

function fft(re, im) {
  for (let i = 0; i < WIN; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= WIN; size <<= 1) {
    const half = size >> 1;
    const step = WIN / size;
    for (let i = 0; i < WIN; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j;
        const b = a + half;
        const tr = re[b] * cosT[k] - im[b] * sinT[k];
        const ti = re[b] * sinT[k] + im[b] * cosT[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** 16-bit mono samples at RATE → one 32-bit number per STEP seconds (0 where it's silent). */
export function fingerprint(pcm) {
  const n = Math.floor(pcm.length / 2);
  const s = new Int16Array(pcm.buffer, pcm.byteOffset, n);
  const frames = n >= WIN ? Math.floor((n - WIN) / HOP) + 1 : 0;
  const out = new Uint32Array(Math.max(0, frames - 1));
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  let prev = null;
  let cur = new Float64Array(BANDS);
  for (let f = 0; f < frames; f++) {
    const at = f * HOP;
    let loud = 0;
    for (let i = 0; i < WIN; i++) { const v = s[at + i]; re[i] = v * hann[i]; im[i] = 0; loud += v < 0 ? -v : v; }
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) e += re[k] * re[k] + im[k] * im[k];
      cur[b] = e;
    }
    if (prev) {
      let x = 0;
      if (loud / WIN > 60) { // quieter than this is silence: it would "match" any other silence
        for (let b = 0; b < BANDS - 1; b++) if (cur[b] - cur[b + 1] - (prev[b] - prev[b + 1]) > 0) x |= 1 << b;
        if (x === 0) x = 1;
      }
      out[f - 1] = x >>> 0;
    }
    const t = prev || new Float64Array(BANDS);
    prev = cur;
    cur = t;
  }
  return out;
}

function pop(x) {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}

/**
 * The longest stretch two fingerprints share, at any shift: { a: [start, end], b: [start, end] } in
 * seconds from the start of each, or null. Holes of up to GAP are allowed inside a run.
 */
export function longestShared(A, B, minSec = MIN_INTRO) {
  const minLen = Math.round(minSec / STEP);
  let best = null;
  for (let shift = -(B.length - minLen); shift <= A.length - minLen; shift++) {
    const i0 = Math.max(0, shift);
    const i1 = Math.min(A.length, B.length + shift);
    if (i1 - i0 < minLen) continue;
    let hits = [];
    const close = () => {
      if (hits.length) {
        // Trim the loose ends: a stray chance match just before or after the real run isn't part of it
        const W = 16;
        let lo = 0;
        let hi = hits.length - 1;
        const dense = (from, dir) => { let n = 0; for (let k = from; k >= 0 && k < hits.length && Math.abs(hits[k] - hits[from]) < W; k += dir) n++; return n >= W / 2; };
        while (lo < hi && !dense(lo, 1)) lo++;
        while (hi > lo && !dense(hi, -1)) hi--;
        const a0 = hits[lo];
        const a1 = hits[hi];
        const len = a1 - a0 + 1;
        if (len >= minLen && (hi - lo + 1) / len >= 0.5 && (!best || len > best.len)) best = { len, a0, a1, shift };
      }
      hits = [];
    };
    for (let i = i0; i < i1; i++) {
      const a = A[i];
      const b = B[i - shift];
      if (a && b && pop(a ^ b) <= MAX_BITS) {
        if (hits.length && i - hits[hits.length - 1] > GAP) close();
        hits.push(i);
      }
    }
    close();
  }
  if (!best) return null;
  return { a: [best.a0 * STEP, (best.a1 + 1) * STEP], b: [(best.a0 - best.shift) * STEP, (best.a1 + 1 - best.shift) * STEP], len: best.len * STEP };
}

const fpDir = () => join(dir(), 'fp');
async function soundPrint(file, part, duration) {
  const span = part === 'head' ? HEAD(duration) : TAIL(duration);
  const path = join(fpDir(), `${keyOf(file)}-${part}-${Math.round(span)}.bin`);
  if (existsSync(path)) {
    const b = readFileSync(path);
    return new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  }
  const from = part === 'head' ? 0 : Math.max(0, duration - span);
  const r = await collect(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1', '-ss', String(from), '-t', String(span), '-i', file.path,
    '-map', '0:a:0', '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
  if (!r.ok && !r.buf.length) throw new Error(r.err.trim().split('\n').pop() || 'ffmpeg failed');
  const fp = fingerprint(r.buf);
  mkdirSync(fpDir(), { recursive: true });
  writeFileSync(path, Buffer.from(fp.buffer, fp.byteOffset, fp.byteLength));
  return fp;
}

/* ---------- Credits from the picture ---------- */

/** Keyframes of the last stretch, tiny and grey: [{ t, dark, bright }] */
async function lastFrames(file, duration, span) {
  const W = 64;
  const H = 36;
  const from = Math.max(0, duration - span);
  const r = await collect(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-threads', '1', '-skip_frame', 'nokey', '-ss', String(from), '-i', file.path,
    '-map', '0:v:0', '-an', '-sn', '-dn', '-fps_mode', 'passthrough', '-vf', `scale=${W}:${H}:flags=fast_bilinear,format=gray,showinfo`, '-f', 'rawvideo', '-'], 10 * 60000);
  const times = [...r.err.matchAll(/pts_time:\s*([\d.]+)/g)].map((m) => Number(m[1]));
  const n = Math.floor(r.buf.length / (W * H));
  const out = [];
  for (let i = 0; i < n; i++) {
    let dark = 0;
    let bright = 0;
    for (let k = i * W * H; k < (i + 1) * W * H; k++) { const v = r.buf[k]; if (v < 24) dark++; else if (v > 150) bright++; }
    const t = times[i] != null ? from + times[i] : from + (i * span) / Math.max(1, n);
    out.push({ t, dark: dark / (W * H), bright: bright / (W * H) });
  }
  return out;
}

/** The earliest point from which (almost) everything to the end looks like credits: light text on black.
 *  The half minute after it has to look that way too, or one dark shot before the end would count as the start. */
export function creditsFromFrames(frames, duration, minSec = 40) {
  const kind = (f) => (f.dark >= 0.78 && f.bright >= 0.003 && f.bright <= 0.2 ? 1 : f.dark >= 0.97 ? 0 : -1); // credit, black, picture
  let credit = 0;
  let picture = 0;
  let start = null;
  const kinds = frames.map(kind);
  const lasts = frames.map((f, i) => Math.min(10, Math.max(0.1, (i + 1 < frames.length ? frames[i + 1].t : duration) - f.t))); // seconds each stands for
  const opensWell = (i) => {
    let yes = 0;
    let no = 0;
    for (let j = i; j < frames.length && frames[j].t < frames[i].t + 30; j++) { if (kinds[j] === 1) yes += lasts[j]; else if (kinds[j] === -1) no += lasts[j]; }
    return yes / (yes + no) >= 0.7;
  };
  for (let i = frames.length - 1; i >= 0; i--) {
    if (kinds[i] === 1) credit += lasts[i];
    else if (kinds[i] === -1) picture += lasts[i];
    if (kinds[i] === 1 && credit / (credit + picture) >= 0.7 && opensWell(i)) start = frames[i].t;
  }
  if (start == null || duration - start < minSec) return null;
  return { start, end: duration };
}

/* ---------- Putting it together ---------- */

/**
 * Looks at one season's episodes (files in episode order) and remembers what it finds for each.
 * files: the season's files. Ones already known are skipped. first: the path of the one someone's watching, done first.
 */
export async function season(files, first = null) {
  const todo = files.filter((f) => !known(f)).sort((a, b) => (b.path === first) - (a.path === first));
  if (!todo.length) return;
  const info = new Map();
  for (const f of files) info.set(f, await chapters(f.path));
  // Fingerprints for every episode that still needs one, and its neighbours to compare with
  const near = (i) => [files[i - 1], files[i + 1], files[i - 2], files[i + 2]].filter(Boolean);
  const prints = new Map();
  const printOf = async (f, part) => {
    const k = `${f.path}|${part}`;
    if (!prints.has(k)) prints.set(k, await soundPrint(f, part, info.get(f).duration).catch(() => null));
    return prints.get(k);
  };
  for (const f of todo) {
    const i = files.indexOf(f);
    const { chapters: ch, duration } = info.get(f);
    const found = fromChapters(ch, duration);
    let how = found.intro || found.credits ? 'chapters' : '';
    const byChapter = !!found.credits;
    const before = older(f);
    if (!found.intro && before) found.intro = before.intro; // how intros are found hasn't changed
    if (!found.intro || !found.credits) {
      for (const g of near(i).slice(0, 3)) {
        if (!found.intro) {
          const a = await printOf(f, 'head');
          const b = await printOf(g, 'head');
          const m = a && b ? longestShared(a, b, MIN_INTRO) : null;
          if (m && m.len <= MAX_INTRO) { found.intro = { start: m.a[0], end: m.a[1] }; how = how || 'sound'; }
        }
        if (!found.credits) {
          const a = await printOf(f, 'tail');
          const b = await printOf(g, 'tail');
          const m = a && b ? longestShared(a, b, MIN_CREDITS) : null;
          const tailStart = Math.max(0, duration - TAIL(duration));
          if (m) { found.credits = { start: tailStart + m.a[0], end: Math.min(duration, tailStart + m.a[1]) }; how = how || 'sound'; }
        }
        if (found.intro && found.credits) break;
      }
    }
    if (!byChapter && duration > 120) {
      let fr = await lastFrames(f, duration, TAIL(duration)).catch(() => []);
      // What they share is short and right at the end: logos. The credits are what comes before those.
      let end = duration;
      if (found.credits && duration - found.credits.start < 45) { end = found.credits.start; fr = fr.filter((x) => x.t < end); }
      const c = creditsFromFrames(fr, end, 15);
      if (c) c.end = duration;
      if (c && (!found.credits || c.start < found.credits.start)) { found.credits = c; how = how || 'picture'; }
      // Only the last few seconds: that's a studio's logo, not the credits
      if (found.credits && duration - found.credits.start < 20) found.credits = null;
    }
    // An intro right at the very start that runs nearly a whole minute past where the episode ends is a mistake
    if (found.intro && (found.intro.start >= duration * 0.6 || found.intro.end - found.intro.start < 5)) found.intro = null;
    // "Credits" that start inside the intro are the same music heard twice in a short file; skip them
    if (found.credits && found.intro && found.credits.start < found.intro.end + 5) found.credits = null;
    remember(f, { intro: found.intro, credits: found.credits, how, duration });
  }
}

/** A movie: chapters, else the picture. */
export async function movie(file) {
  if (older(file)) return;
  const { chapters: ch, duration } = await chapters(file.path);
  const found = fromChapters(ch, duration);
  found.intro = null; // movies don't have a repeating intro to skip
  let how = found.credits ? 'chapters' : '';
  if (!found.credits && duration > 600) {
    const fr = await lastFrames(file, duration, Math.min(900, duration * 0.2)).catch(() => []);
    found.credits = creditsFromFrames(fr, duration, 45);
    if (found.credits) how = 'picture';
  }
  remember(file, { intro: null, credits: found.credits, how, duration });
}

/* ---------- One job at a time, in the background ---------- */

const queue = []; // { key, run: async () => {} }
const queued = new Set();
let busy = false;
let feed = null;
export const sweep = { on: false, checked: 0, found: 0, total: 0, at: 0 };

async function next() {
  if (busy) return;
  // The library pass waits while anyone is watching something converted: that needs the CPU more
  if (!queue.length && feed && activeSessions().length) { setTimeout(next, 30000).unref?.(); return; }
  busy = true;
  try {
    let job = queue.shift();
    if (!job && feed) {
      job = await feed.next().catch(() => undefined);
      if (job === null) { feed = null; Object.assign(sweep, { on: false, at: Date.now() }); }
    }
    if (job) {
      try { await job.run(); } catch (err) { console.error(`[signalbox] looking for intros and credits in ${job.key}: ${err.message}`); }
      queued.delete(job.key);
      if (job.ahead) sweep.checked += job.count || 1;
    }
  } finally { busy = false; }
  if (queue.length || feed) setTimeout(next, 50).unref?.();
}

/** Queue one job (a season or a movie), first in line. key keeps duplicates out. */
export function soon(key, run) {
  if (queued.has(key)) return;
  queued.add(key);
  queue.unshift({ key, run });
  if (queue.length > 30) queued.delete(queue.pop().key);
  next();
}

/** Work through { total, next() } in quiet time: next() gives { key, run, count } or undefined to skip, null at the end. */
export function ahead(source) {
  feed = source;
  Object.assign(sweep, { on: true, checked: 0, total: source.total || 0 });
  next();
}
export function stopAhead() { feed = null; sweep.on = false; }
export const status = () => {
  const all = Object.values(loadDb());
  return { ...sweep, busy, files: all.length, intros: all.filter((r) => r.intro).length, credits: all.filter((r) => r.credits).length };
};
export const _reset = () => { db = {}; };
