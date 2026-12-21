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

/** Plain words for yt-dlp's errors */
function why(err) {
  const e = String(err || '');
  if (/private|unavailable|removed|terminated|not available/i.test(e)) return 'YouTube says this trailer isn\'t available anymore';
  if (/sign in|confirm you.re not a bot|age/i.test(e)) return 'YouTube wants a sign-in for this trailer, so the TV can\'t get it';
  if (/ENOENT|not found|EACCES/i.test(e)) return 'The server couldn\'t run yt-dlp';
  return 'Couldn\'t get the trailer from YouTube';
}

async function download(id) {
  const bin = await tool();
  mkdirSync(cacheDir(), { recursive: true });
  const tmp = join(cacheDir(), `${id}.part-${process.pid}`);
  rmSync(`${tmp}.mp4`, { force: true });
  // H.264 + AAC in MP4 up to 1080p plays as it is on every TV; fall back to whatever single MP4 there is
  const r = await run(bin, ['--no-playlist', '--no-progress', '--no-warnings', '--no-cache-dir', '--max-filesize', '600M',
    '-f', 'bv*[height<=1080][vcodec^=avc1]+ba[acodec^=mp4a]/b[ext=mp4][height<=1080]/b[ext=mp4]',
    '--merge-output-format', 'mp4', '--ffmpeg-location', FFMPEG, '-o', `${tmp}.%(ext)s`, `https://www.youtube.com/watch?v=${id}`], TIMEOUT);
  if (!r.ok || !existsSync(`${tmp}.mp4`)) {
    for (const f of readdirSync(cacheDir())) if (f.startsWith(`${id}.part-`)) rmSync(join(cacheDir(), f), { force: true });
    throw new UpstreamError(why(r.err), 502);
  }
  renameSync(`${tmp}.mp4`, fileFor(id));
  trim();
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
  download(id).then(() => jobs.delete(id), (err) => { job.state = 'failed'; job.why = err.message; job.at = Date.now(); console.log(`[signalbox] Trailer ${id}: ${String(err.message).slice(0, 200)}`); });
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
