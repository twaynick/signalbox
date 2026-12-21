// Photos: a library made from folders on disk, the way Plex's photo libraries work.
//
// The admin adds folders (paths inside the container) in Settings → Photos. Every picture and
// video under them shows up on the Photos page: a timeline by the date each was taken, and each
// folder as an album (its sub-folders as albums inside it). Nothing is copied or changed.
//
// - The date comes from EXIF (JPEG, TIFF, HEIC), the video's creation time, or else the file date.
//   What we read is kept in config/cache/photos/meta.json, so a rescan only opens new files.
// - Pictures are shrunk by ffmpeg (which also turns them the right way up) into
//   config/cache/photos/thumbs, trimmed oldest first past SB_PHOTO_CACHE_MB (default 4 GB).
// - A folder can be for everyone or for admins only.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, readdirSync, utimesSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, sep, basename } from 'node:path';
import * as store from './store.js';
import { FFMPEG } from './transcode.js';
import { readExif } from './exif.js';
import { UpstreamError } from './util.js';

export const IMAGES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.hif', '.avif', '.tif', '.tiff', '.bmp']);
export const VIDEOS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp', '.mts', '.m2ts']);
const SKIP = new Set(['@eaDir', '#recycle', '$RECYCLE.BIN', 'lost+found', 'System Volume Information', '.thumbnails', '@Recycle']);
const RESCAN_MS = 15 * 60000;
const SIZES = { s: 400, l: 2048 };
const FFPROBE = process.env.SB_FFPROBE || 'ffprobe';

const cacheDir = () => join(store.configDir, 'cache', 'photos');
const thumbDir = () => join(cacheDir(), 'thumbs');
export const capBytes = () => (Number(process.env.SB_PHOTO_CACHE_MB) || 4096) * 1024 * 1024;

/* ---------- Settings ---------- */

function conf() {
  const d = store.get();
  if (!d.photos || !Array.isArray(d.photos.folders)) d.photos = { folders: [] };
  return d.photos;
}

const folderId = (path) => createHash('sha1').update(path).digest('hex').slice(0, 8);

export function settings() {
  return { folders: conf().folders.map((f) => ({ ...f, count: index.items.filter((x) => x.f === f.id).length, ok: existsSync(f.path) })), scanning: scanState() };
}

export function saveSettings(body) {
  const list = Array.isArray(body.folders) ? body.folders.slice(0, 30) : [];
  const out = [];
  for (const f of list) {
    const path = String((f && f.path) || '').trim().replace(/[\\/]+$/, '');
    if (!path) continue;
    if (!path.startsWith('/') || path.includes('..') || path.length > 500) throw new UpstreamError(`“${path}” should be a full path inside the container, like /photos`, 400);
    let st;
    try { st = statSync(path); } catch { throw new UpstreamError(`SignalBox can't see ${path}. Add it under volumes in docker-compose.yml first.`, 400); }
    if (!st.isDirectory()) throw new UpstreamError(`${path} isn't a folder`, 400);
    if (out.some((x) => x.path === path)) continue;
    const name = String((f && f.name) || '').trim().slice(0, 60) || basename(path) || 'Photos';
    out.push({ id: folderId(path), path, name, who: f.who === 'admins' ? 'admins' : 'everyone' });
  }
  conf().folders = out;
  store.saveNow();
  index.at = 0;
  scan();
  return settings();
}

const canSee = (user, f) => !!f && (f.who !== 'admins' || (user && user.role === 'admin'));
const visibleFolders = (user) => conf().folders.filter((f) => canSee(user, f));
export const enabled = (user) => visibleFolders(user).length > 0;

/* ---------- The index ---------- */

// items: { id, f (folder id), rel (path inside the folder), name, dir, t (taken, ms), v (video), size, mt, cam, dur }
const index = { items: [], byId: new Map(), at: 0 };
let scanning = null;
let progress = { done: 0, total: 0 };
let meta = null; // id → { size, mt, t, cam, dur }

const scanState = () => (scanning ? { ...progress } : null);

function loadMeta() {
  if (meta) return meta;
  try { meta = JSON.parse(readFileSync(join(cacheDir(), 'meta.json'), 'utf8')); } catch { meta = {}; }
  return meta;
}
function saveMeta() {
  try {
    mkdirSync(cacheDir(), { recursive: true });
    const tmp = join(cacheDir(), 'meta.json.tmp');
    writeFileSync(tmp, JSON.stringify(meta));
    renameSync(tmp, join(cacheDir(), 'meta.json'));
  } catch (err) { console.error(`[signalbox] Couldn't save the photo index: ${err.message}`); }
}

async function walk(root, rel, out, depth = 0) {
  if (depth > 16 || out.length > 500000) return;
  let ents;
  try { ents = await readdir(join(root, rel), { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) await walk(root, r, out, depth + 1);
    else if (e.isFile() || e.isSymbolicLink()) {
      const ext = extname(e.name).toLowerCase();
      if (IMAGES.has(ext) || VIDEOS.has(ext)) out.push(r);
    }
  }
}

function run(cmd, args, timeout = 60000) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    const timer = setTimeout(() => p.kill('SIGKILL'), timeout);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', () => { clearTimeout(timer); resolve({ code: -1, out: '', err: 'not installed' }); });
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }); });
  });
}

async function videoInfo(path) {
  const r = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:format_tags=creation_time,com.apple.quicktime.creationdate', '-of', 'json', path], 20000);
  try {
    const f = JSON.parse(r.out).format || {};
    const tags = f.tags || {};
    const t = Date.parse(tags['com.apple.quicktime.creationdate'] || tags.creation_time || '');
    return { t: Number.isFinite(t) && t > Date.UTC(1971, 0, 1) ? t : 0, dur: Math.round(Number(f.duration) || 0) };
  } catch { return { t: 0, dur: 0 }; }
}

/** Reads the folders again. Only new or changed files are opened. */
export function scan() {
  if (scanning) return scanning;
  scanning = (async () => {
    const m = loadMeta();
    const items = [];
    const seen = new Set();
    progress = { done: 0, total: 0 };
    for (const f of conf().folders) {
      const rels = [];
      await walk(f.path, '', rels);
      progress.total += rels.length;
      let changed = 0;
      for (const rel of rels) {
        const id = createHash('sha1').update(`${f.id}/${rel}`).digest('hex').slice(0, 16);
        seen.add(id);
        const path = join(f.path, rel);
        const ext = extname(rel).toLowerCase();
        let st;
        try { st = await stat(path); } catch { progress.done++; continue; }
        let x = m[id];
        if (!x || x.size !== st.size || x.mt !== Math.round(st.mtimeMs)) {
          x = { size: st.size, mt: Math.round(st.mtimeMs) };
          if (VIDEOS.has(ext)) Object.assign(x, await videoInfo(path));
          else {
            const e = await readExif(path, ext);
            if (e.date) x.t = e.date;
            const cam = [e.make, e.model].filter(Boolean);
            if (cam.length) x.cam = cam.length === 2 && cam[1].toLowerCase().startsWith(cam[0].toLowerCase()) ? cam[1] : cam.join(' ');
          }
          m[id] = x;
          if (++changed % 500 === 0) saveMeta();
        }
        const slash = rel.lastIndexOf('/');
        items.push({ id, f: f.id, rel, name: rel.slice(slash + 1), dir: slash < 0 ? '' : rel.slice(0, slash), t: x.t || x.mt, v: VIDEOS.has(ext), size: x.size, mt: x.mt, cam: x.cam || '', dur: x.dur || 0 });
        progress.done++;
      }
    }
    for (const k of Object.keys(m)) if (!seen.has(k)) delete m[k];
    saveMeta();
    items.sort((a, b) => b.t - a.t || (a.rel < b.rel ? -1 : 1));
    index.items = items;
    index.byId = new Map(items.map((x) => [x.id, x]));
    index.at = Date.now();
  })().catch((err) => console.error(`[signalbox] Photo scan failed: ${err.message}`)).finally(() => { scanning = null; });
  return scanning;
}

/** The index, fresh enough: waits for the first scan, then rescans in the background every 15 minutes. */
async function ready() {
  if (!index.at) await Promise.race([scan(), new Promise((r) => setTimeout(r, Number(process.env.SB_PHOTO_WAIT_MS) || 4000))]);
  else if (Date.now() - index.at > RESCAN_MS) scan();
  return index;
}

export async function rescan() { index.at = 0; await scan(); return settings(); }

/** Reads the folders a little after SignalBox starts, so the first visit to Photos is quick. */
export function start() {
  if (conf().folders.length) setTimeout(() => { if (!index.at) scan(); }, 15000).unref();
}

/* ---------- What the page asks for ---------- */

const pub = (x) => ({ id: x.id, name: x.name, t: x.t, v: x.v || undefined, dur: x.dur || undefined });
const monthKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

function allowed(user) {
  const ok = new Set(visibleFolders(user).map((f) => f.id));
  return index.items.filter((x) => ok.has(x.f));
}

/** The Photos page: albums (top folders) and how many there are each month. */
export async function home(user) {
  await ready();
  const items = allowed(user);
  const months = new Map();
  for (const x of items) { const k = monthKey(x.t); months.set(k, (months.get(k) || 0) + 1); }
  const albums = visibleFolders(user).map((f) => {
    const mine = items.filter((x) => x.f === f.id);
    return { id: f.id, name: f.name, count: mine.length, cover: (mine.find((x) => !x.v) || mine[0] || {}).id || null };
  });
  return { total: items.length, videos: items.filter((x) => x.v).length, albums, months: [...months].map(([m, n]) => ({ m, n })), scanning: scanState() };
}

/** Newest first, a page at a time. `month` (YYYY-MM) jumps there. */
export async function timeline(user, { offset = 0, limit = 300, month = '' } = {}) {
  await ready();
  const items = allowed(user);
  let start = Math.max(0, Number(offset) || 0);
  if (/^\d{4}-\d\d$/.test(month)) { const i = items.findIndex((x) => monthKey(x.t) <= month); if (i >= 0) start = i; }
  const n = Math.min(1000, Math.max(1, Number(limit) || 300));
  return { offset: start, total: items.length, items: items.slice(start, start + n).map(pub) };
}

/** One album folder (or a folder inside it): its sub-folders and what's directly in it, oldest first. */
export async function album(user, id, path = '') {
  await ready();
  const f = conf().folders.find((x) => x.id === id);
  if (!canSee(user, f)) throw new UpstreamError('No such album', 404);
  path = String(path || '').replace(/^\/+|\/+$/g, '');
  if (path.split('/').includes('..')) throw new UpstreamError('No such album', 404);
  const mine = index.items.filter((x) => x.f === id);
  const under = path ? mine.filter((x) => x.dir === path || x.dir.startsWith(`${path}/`)) : mine;
  if (path && !under.length) throw new UpstreamError('No such album', 404);
  const dirs = new Map();
  for (const x of under) {
    if (x.dir === path) continue;
    const rest = path ? x.dir.slice(path.length + 1) : x.dir;
    const name = rest.split('/')[0];
    const d = dirs.get(name) || { path: path ? `${path}/${name}` : name, name, count: 0, cover: null, t: 0 };
    d.count++;
    if (!d.cover && !x.v) d.cover = x.id;
    d.t = Math.max(d.t, x.t);
    dirs.set(name, d);
  }
  const here = under.filter((x) => x.dir === path).sort((a, b) => a.t - b.t || (a.name < b.name ? -1 : 1));
  const crumbs = [{ name: f.name, path: '' }];
  if (path) path.split('/').reduce((acc, part) => { const p = acc ? `${acc}/${part}` : part; crumbs.push({ name: part, path: p }); return p; }, '');
  return {
    id, name: crumbs[crumbs.length - 1].name, path, crumbs, count: under.length,
    dirs: [...dirs.values()].sort((a, b) => b.t - a.t || a.name.localeCompare(b.name)).map(({ t, ...d }) => { void t; return d; }),
    items: here.map(pub),
  };
}

/** One picture's details, for the viewer's info panel. */
export async function info(user, id) {
  await ready();
  const x = index.byId.get(id);
  const f = x && conf().folders.find((y) => y.id === x.f);
  if (!x || !canSee(user, f)) throw new UpstreamError('No such photo', 404);
  return { ...pub(x), size: x.size, cam: x.cam || null, album: f.name, albumId: f.id, dir: x.dir, dated: x.t !== x.mt };
}

/** The file on disk, checked against who's asking. */
export async function fileFor(user, id) {
  await ready();
  const x = index.byId.get(id);
  const f = x && conf().folders.find((y) => y.id === x.f);
  if (!x || !canSee(user, f)) throw new UpstreamError('No such photo', 404);
  const path = join(f.path, x.rel);
  if (!path.startsWith(f.path + sep) && !path.startsWith(`${f.path}/`)) throw new UpstreamError('No such photo', 404);
  return { item: x, path, ext: extname(x.rel).toLowerCase() };
}

/* ---------- Thumbnails ---------- */

const making = new Map();
const waiting = [];
let busy = 0;
const MAX_JOBS = 3;

function slot(fn) {
  return new Promise((resolve, reject) => {
    const go = () => { busy++; fn().then(resolve, reject).finally(() => { busy--; const next = waiting.shift(); if (next) next(); }); };
    if (busy < MAX_JOBS) go(); else waiting.push(go);
  });
}

let trimAt = 0;
function trim() {
  if (Date.now() - trimAt < 10 * 60000) return;
  trimAt = Date.now();
  try {
    const files = readdirSync(thumbDir()).map((n) => { const p = join(thumbDir(), n); const s = statSync(p); return { p, size: s.size, at: s.mtimeMs }; }).sort((a, b) => a.at - b.at);
    let total = files.reduce((a, b) => a + b.size, 0);
    for (const f of files) { if (total <= capBytes()) break; rmSync(f.p, { force: true }); total -= f.size; }
  } catch { /* nothing to trim */ }
}

/**
 * A JPEG of the picture (or a video's first second), `s` (short side 400, for the grid) or
 * `l` (fits 2048, for the viewer). Made once, then answered from the cache.
 */
export async function thumb(user, id, size = 's') {
  const { item, path } = await fileFor(user, id);
  const px = SIZES[size] || SIZES.s;
  const name = `${id}-${size === 'l' ? 'l' : 's'}-${item.mt.toString(36)}.jpg`;
  const out = join(thumbDir(), name);
  if (existsSync(out)) { const now = new Date(); try { utimesSync(out, now, now); } catch { /* fine */ } return out; }
  if (making.has(out)) return making.get(out);
  const job = slot(async () => {
    mkdirSync(thumbDir(), { recursive: true });
    const tmp = `${out}.${process.pid}.tmp.jpg`;
    const scale = size === 'l'
      ? `scale=w='min(${px},iw)':h='min(${px},ih)':force_original_aspect_ratio=decrease`
      : `scale=w='if(gt(iw,ih),-2,min(${px},iw))':h='if(gt(iw,ih),min(${px},ih),-2)'`;
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
    if (item.v) args.push('-ss', item.dur > 2 ? '1' : '0');
    args.push('-i', path, '-frames:v', '1', '-vf', `${scale},format=yuvj420p`, '-q:v', size === 'l' ? '3' : '5', tmp);
    const r = await run(FFMPEG, args, 60000);
    if (r.code !== 0 || !existsSync(tmp)) { rmSync(tmp, { force: true }); throw new UpstreamError(r.code === -1 ? 'ffmpeg isn\'t installed' : 'Couldn\'t make a preview of this one', 415); }
    renameSync(tmp, out);
    trim();
    return out;
  });
  making.set(out, job);
  try { return await job; } finally { making.delete(out); }
}

/** Formats a browser shows as they are (so the viewer can open the original). */
export const BROWSER = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.mp4', '.m4v', '.webm', '.mov']);

/** For tests: forget everything read so far. */
export function reset() { index.items = []; index.byId = new Map(); index.at = 0; meta = null; }
