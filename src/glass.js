// The blurred strip of a backdrop that shows through the Roku menu.
//
// A Roku can't blur what's behind something, so SignalBox does it: the picture is shrunk, blurred, and cut down to
// the part the menu covers, once for the menu closed and once for it open. A strip is a few KB and quick to make
// again, so they're only kept in memory.

import { spawn } from 'node:child_process';
import { FFMPEG } from './transcode.js';
import { UpstreamError } from './util.js';

// The menu on the TV's 1920 × 1080 screen (roku/components/screens/HomeScreen.xml), and the strips at a quarter of that
const MENU = { x: 12, y: 28, h: 1024 };
export const WIDTHS = [104, 404];
const Q = 4;

const HOSTS = new Set(['image.tmdb.org', 'artworks.thetvdb.com', 'static.tvmaze.com']);
const MAX_BYTES = 12 * 1024 * 1024;
const KEEP = 400; // backdrops
const AT_ONCE = 2;

/** Only the picture sites SignalBox already gets its artwork from. TMDB has a small copy, which is all a blur needs. */
export function sourceOf(src) {
  let u;
  try { u = new URL(String(src || '')); } catch { return null; }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.port || u.username || u.password) return null;
  if (u.hostname === 'image.tmdb.org') u.pathname = u.pathname.replace(/^\/t\/p\/[a-z0-9]+\//, '/t/p/w300/');
  return u.href;
}

async function download(url) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' }); } catch { throw new UpstreamError('Couldn\'t get that picture', 504); }
  if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) {
    if (res.body) await res.body.cancel().catch(() => {});
    throw new UpstreamError('Couldn\'t get that picture', 502);
  }
  const parts = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > MAX_BYTES) throw new UpstreamError('That picture is too big', 502);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function blur(picture, width) {
  const strip = `crop=${width / Q}:${MENU.h / Q}:${MENU.x / Q}:${MENU.y / Q}`;
  // The same blur and colour as the menu in the web app: blur(30px) saturate(1.6)
  const filter = `scale=${1920 / Q}:${1080 / Q}:force_original_aspect_ratio=increase,crop=${1920 / Q}:${1080 / Q},format=yuv444p,gblur=sigma=${30 / Q},hue=s=1.6,${strip}`;
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-frames:v', '1', '-vf', filter, '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const out = [];
    const timer = setTimeout(() => p.kill('SIGKILL'), 15000);
    p.stdout.on('data', (d) => out.push(d));
    p.stdin.on('error', () => { /* ffmpeg had enough, or isn't there: the close or error below says so */ });
    p.on('error', () => { clearTimeout(timer); reject(new UpstreamError('ffmpeg isn\'t installed', 503)); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && out.length) resolve(Buffer.concat(out)); else reject(new UpstreamError('Couldn\'t read that picture', 415));
    });
    p.stdin.end(picture);
  });
}

let busy = 0;
const waiting = [];
async function turn(fn) {
  if (busy >= AT_ONCE) await new Promise((go) => { waiting.push(go); }); else busy++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else busy--; }
}

const strips = new Map(); // source → promise of { width: PNG }, the ones used longest ago first

/** The strip behind the menu for one backdrop, as a PNG. */
export async function menuStrip(src, width) {
  const w = Number(width);
  const url = sourceOf(src);
  if (!url || !WIDTHS.includes(w)) throw new UpstreamError('Bad picture', 400);
  let made = strips.get(url);
  if (made) strips.delete(url);
  else {
    made = turn(async () => {
      const picture = await download(url);
      const all = await Promise.all(WIDTHS.map((x) => blur(picture, x)));
      return Object.fromEntries(WIDTHS.map((x, i) => [x, all[i]]));
    });
    made.catch(() => { if (strips.get(url) === made) strips.delete(url); });
  }
  strips.set(url, made);
  if (strips.size > KEEP) strips.delete(strips.keys().next().value);
  return (await made)[w];
}
