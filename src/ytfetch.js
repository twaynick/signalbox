// YouTube trailers for TVs that can't play YouTube themselves (Roku). The first time someone asks for one,
// the server downloads it once with yt-dlp (an MP4 any TV plays as it is) and keeps it in the config folder,
// oldest cleared first. yt-dlp itself is fetched from its GitHub releases on first use and kept up to date,
// because YouTube changes often and an old copy stops working. SB_YTDLP points at your own copy; =off turns it off.

import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { arch } from 'node:os';
import { join } from 'node:path';
import * as store from './store.js';
import { FFMPEG } from './transcode.js';
import { UpstreamError } from './util.js';

const YT = /^[\w-]{6,20}$/;
export const CACHE_MAX = Number(process.env.SB_TRAILER_CACHE_MB || 2048) * 1024 * 1024;
const TIMEOUT = 4 * 60e3;
const MAX_JOBS = 2;
const cacheDir = () => join(store.configDir, 'cache', 'trailers');
const binDir = () => join(store.configDir, 'bin');
const fileFor = (id) => join(cacheDir(), `${id}.mp4`);

const jobs = new Map(); // id → { state: 'fetching'|'failed', why, at }
const last = { ok: null, fail: null }; // the last fetch that worked and the last that didn't, for Settings
const cookiesFile = () => join(store.configDir, 'youtube-cookies.txt');
let toolPromise = null;
let updatedAt = 0;

export const enabled = () => (process.env.SB_YTDLP || '').toLowerCase() !== 'off' && store.get().trailers?.fetch !== false;

/** Which yt-dlp build fits this server: the musl one in the Alpine container, the glibc one elsewhere */
function asset() {
  const musl = existsSync('/etc/alpine-release');
  const a = arch() === 'arm64' ? '_aarch64' : '';
  return musl ? `yt-dlp_musllinux${a}` : `yt-dlp_linux${a}`;
}

function run(cmd, args, ms) {
  return new Promise((resolve) => {
    let out = '', err = '';
    let p;
    try { p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { resolve({ ok: false, err: e.message }); return; }
    const t = setTimeout(() => { p.kill('SIGKILL'); }, ms);
    p.stdout.on('data', (d) => { out += d; if (out.length > 1e5) out = out.slice(-5e4); });
    p.stderr.on('data', (d) => { err += d; if (err.length > 1e5) err = err.slice(-5e4); });
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, err: e.message }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, out, err }); });
  });
}

/** The yt-dlp to run: SB_YTDLP, or our own copy in the config folder (downloaded the first time) */
async function tool() {
  if (process.env.SB_YTDLP) return process.env.SB_YTDLP;
  const bin = join(binDir(), 'yt-dlp');
  if (existsSync(bin)) {
    // Keep it current: YouTube breaks old copies. At most once a day, and never holding a fetch up for long.
    if (Date.now() - updatedAt > 24 * 3600e3) { updatedAt = Date.now(); run(bin, ['--update'], 60e3); }
    return bin;
  }
  if (!toolPromise) {
    toolPromise = (async () => {
      const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset()}`, { redirect: 'follow', signal: AbortSignal.timeout(120e3) });
      if (!res.ok) throw new UpstreamError(`Couldn't download yt-dlp (GitHub answered ${res.status})`, 502);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1e6) throw new UpstreamError('Couldn\'t download yt-dlp (the file was too small)', 502);
      mkdirSync(binDir(), { recursive: true });
      writeFileSync(`${bin}.tmp`, buf);
      chmodSync(`${bin}.tmp`, 0o755);
      renameSync(`${bin}.tmp`, bin);
      updatedAt = Date.now();
      return bin;
    })().finally(() => { toolPromise = null; });
  }
  return toolPromise;
}

/** Oldest trailers go first once the folder is over its size */
function trim() {
  let files;
  try { files = readdirSync(cacheDir()).filter((f) => f.endsWith('.mp4')).map((f) => { const p = join(cacheDir(), f); const s = statSync(p); return { p, size: s.size, at: s.mtimeMs }; }); } catch { return; }
  let total = files.reduce((a, f) => a + f.size, 0);
  for (const f of files.sort((a, b) => a.at - b.at)) {
    if (total <= CACHE_MAX) break;
    rmSync(f.p, { force: true });
    total -= f.size;
  }
}

/** yt-dlp's own words: its ERROR line (or the last lines it wrote), without the help links */
export function detailOf(err) {
  const lines = String(err || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const e = lines.filter((l) => /^ERROR:/.test(l)).pop() || lines.slice(-3).join(' ');
  return e.replace(/\s*See\s+https?:\S+.*$/i, '').replace(/\s*Also see\s+https?:\S+.*$/i, '').replace(/\s+/g, ' ').slice(0, 400);
}

/** Plain words for yt-dlp's errors */
export function why(err) {
  const e = detailOf(err);
  if (/not a bot|sign in to confirm/i.test(e)) return 'YouTube asked the server to prove it isn\'t a bot (an admin can add YouTube cookies to fix it)';
  if (/age.restricted|confirm your age|inappropriate for some users/i.test(e)) return 'YouTube wants a sign-in for this trailer because of its age rating';
  if (/private video|video unavailable|has been removed|account .* terminated|is not available|no longer available/i.test(e)) return 'YouTube says this trailer isn\'t available anymore';
  if (/HTTP Error 429|too many requests/i.test(e)) return 'YouTube is turning the server away for asking too often. Try again later';
  if (/requested format is not available|no video formats/i.test(e)) return 'YouTube didn\'t offer a version of this trailer a TV can play';
  if (/ffmpeg/i.test(e)) return 'yt-dlp couldn\'t use ffmpeg to put the trailer together';
  if (/ENOENT|EACCES|exec format|not found: .*yt-dlp|spawn/i.test(e)) return 'The server couldn\'t run yt-dlp';
  if (/timed out|Unable to download|getaddrinfo|connection|network/i.test(e)) return 'The server couldn\'t reach YouTube';
  return 'Couldn\'t get the trailer from YouTube';
}

/** What yt-dlp needs every time: the JavaScript runtime YouTube now requires (this server's own Node), and cookies when given */
function baseArgs() {
  const a = ['--no-playlist', '--no-progress', '--no-cache-dir', '--js-runtimes', `node:${process.execPath}`];
  if (existsSync(cookiesFile())) a.push('--cookies', cookiesFile());
  return a;
}
// Only a real path: yt-dlp reads a bare "ffmpeg" as a file in the current folder, finds none, and then can't join
// the video and audio (every 1080p trailer failed that way). With a bare name it finds ffmpeg on PATH itself.
const ffmpegArgs = () => (FFMPEG.includes('/') ? ['--ffmpeg-location', FFMPEG] : []);
const FORMAT = 'bv*[height<=1080][vcodec^=avc1]+ba[acodec^=mp4a]/b[ext=mp4][height<=1080]/b[ext=mp4]';

async function download(id) {
  const bin = await tool();
  mkdirSync(cacheDir(), { recursive: true });
  const tmp = join(cacheDir(), `${id}.part-${process.pid}`);
  rmSync(`${tmp}.mp4`, { force: true });
  // H.264 + AAC in MP4 up to 1080p plays as it is on every TV; fall back to whatever single MP4 there is
  const r = await run(bin, [...baseArgs(), '--max-filesize', '600M', '-f', FORMAT,
    '--merge-output-format', 'mp4', ...ffmpegArgs(), '-o', `${tmp}.%(ext)s`, `https://www.youtube.com/watch?v=${id}`], TIMEOUT);
  if (!r.ok || !existsSync(`${tmp}.mp4`)) {
    for (const f of readdirSync(cacheDir())) if (f.startsWith(`${id}.part-`)) rmSync(join(cacheDir(), f), { force: true });
    const err = new UpstreamError(why(r.err || r.out), 502);
    err.detail = r.ok ? 'yt-dlp finished but left no MP4' : detailOf(r.err || r.out) || 'yt-dlp stopped without saying why (it may have run out of time)';
    throw err;
  }
  renameSync(`${tmp}.mp4`, fileFor(id));
  last.ok = { id, at: Date.now() };
  trim();
}

let line = Promise.resolve(); // one search at a time, so a page full of shows doesn't look like a bot to YouTube
/** YouTube's first results for a search: [{ id, title, channel, verified, seconds }]. Nothing is downloaded. */
export function search(text, n = 15) {
  const go = async () => {
    const r = await run(await tool(), [...baseArgs().filter((a) => a !== '--no-playlist'), '--flat-playlist',
      '--print', '%(.{id,title,channel,uploader,channel_is_verified,duration,live_status})j', `ytsearch${n}:${text}`], 25e3);
    const out = [];
    for (const l of (r.out || '').split('\n')) {
      let v;
      try { v = JSON.parse(l); } catch { continue; }
      if (!v || !YT.test(v.id || '') || /is_live|is_upcoming/.test(v.live_status || '')) continue;
      out.push({ id: v.id, title: String(v.title || '').slice(0, 200), channel: String(v.channel || v.uploader || '').slice(0, 100), verified: !!v.channel_is_verified, seconds: v.duration == null ? null : Math.round(Number(v.duration)) });
    }
    if (!r.ok && !out.length) throw new UpstreamError(why(r.err || r.out), 502);
    return out;
  };
  const p = line.then(go);
  line = p.catch(() => {});
  return p;
}

/** Where a trailer is: ready (with its file), fetching, or failed (with why). Starts fetching it when asked to. */
export function status(id, { start = true } = {}) {
  if (!YT.test(id || '')) throw new UpstreamError('Bad video', 400);
  const f = fileFor(id);
  if (existsSync(f)) return { state: 'ready' };
  const j = jobs.get(id);
  // A failure is remembered for 10 minutes so a TV asking every couple of seconds doesn't retry each time
  if (j && (j.state === 'fetching' || Date.now() - j.at < 10 * 60e3)) return { state: j.state, why: j.why };
  if (!enabled()) return { state: 'failed', why: 'Playing YouTube trailers on TVs is turned off in Settings → Video playback' };
  if (!start) return { state: 'none' };
  if ([...jobs.values()].filter((x) => x.state === 'fetching').length >= MAX_JOBS) return { state: 'fetching', queued: true };
  const job = { state: 'fetching', at: Date.now() };
  for (const [k, j] of jobs) if (j.state === 'failed' && Date.now() - j.at > 10 * 60e3) jobs.delete(k); // old failures
  jobs.set(id, job);
  download(id).then(() => jobs.delete(id), (err) => {
    job.state = 'failed'; job.why = err.message; job.at = Date.now();
    last.fail = { id, at: job.at, why: err.message, detail: err.detail || '' };
    console.log(`[signalbox] Trailer ${id}: ${String(err.message).slice(0, 200)}${err.detail ? ` (yt-dlp: ${err.detail})` : ''}`);
  });
  return { state: 'fetching' };
}

/** The kept trailer file, for streaming (touched so the cache keeps what's watched) */
export function file(id) {
  if (!YT.test(id || '')) throw new UpstreamError('Bad video', 400);
  const p = fileFor(id);
  if (!existsSync(p)) throw new UpstreamError('That trailer isn\'t on the server yet', 404);
  const s = statSync(p);
  try { const now = new Date(); utimesSync(p, now, now); } catch { /* read-only is fine */ }
  return { path: p, size: s.size, ext: '.mp4', mtime: s.mtimeMs };
}

/** For Settings: which yt-dlp, whether cookies are in use, and the last fetch that worked and that didn't (with yt-dlp's own words) */
export function diag() {
  return { cookies: existsSync(cookiesFile()), lastOk: last.ok, lastFail: last.fail };
}

/** Settings → Test: downloads one trailer with yt-dlp exactly like a TV fetch (without keeping it), and says exactly what happened */
export async function test(id = 'NTvudSGfHRI') {
  if (!YT.test(id)) throw new UpstreamError('Bad video', 400);
  let bin;
  try { bin = await tool(); } catch (err) { return { ok: false, why: err.message, detail: '' }; }
  const v = await run(bin, ['--version'], 30e3);
  if (!v.ok) return { ok: false, why: 'The server couldn\'t run yt-dlp', detail: detailOf(v.err) || 'no output' };
  // A real download (then thrown away), so joining video and audio with ffmpeg is tested too
  mkdirSync(cacheDir(), { recursive: true });
  const tmp = join(cacheDir(), `test.part-${process.pid}`);
  const t0 = Date.now();
  const r = await run(bin, [...baseArgs(), '--max-filesize', '600M', '-f', FORMAT, '--merge-output-format', 'mp4', ...ffmpegArgs(),
    '--print', 'after_move:%(format_id)s %(height)sp', '-o', `${tmp}.%(ext)s`, `https://www.youtube.com/watch?v=${id}`], TIMEOUT);
  const got = existsSync(`${tmp}.mp4`) ? statSync(`${tmp}.mp4`).size : 0;
  for (const f of readdirSync(cacheDir())) if (f.startsWith('test.part-')) rmSync(join(cacheDir(), f), { force: true });
  r.ok = r.ok && got > 0;
  const version = v.out.trim();
  if (r.ok) { last.ok = { id, at: Date.now() }; return { ok: true, version, format: r.out.trim().split('\n').pop(), mb: Math.round(got / 1048576), seconds: Math.round((Date.now() - t0) / 1000) }; }
  const res = { ok: false, version, why: why(r.err || r.out), detail: detailOf(r.err || r.out) || 'yt-dlp stopped without saying why' };
  last.fail = { id, at: Date.now(), why: res.why, detail: res.detail };
  return res;
}
