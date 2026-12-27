// Theme music: a show's theme plays quietly on its page, like in Plex.
//
// Where the music comes from, the first one that has it:
//   1. a file in the show's folder, named the way Plex and Jellyfin do: theme.mp3, or anything in theme-music/
//   2. Plex, which gets a theme with most shows
//   3. Jellyfin, then Emby (they only know the files from 1, but may see a folder SignalBox can't)
// Nothing is looked up on the internet.
//
// iPhones and Rokus can't turn one sound down by themselves, so ffmpeg makes a quiet copy, always about equally
// loud, that fades in and out. It's kept in config/cache/themes.

import { createHash } from 'node:crypto';
import { mkdirSync, statSync, utimesSync } from 'node:fs';
import { readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import * as store from './store.js';
import * as library from './library.js';
import * as transcode from './transcode.js';
import * as media from './services/media.js';
import { plexShow, same } from './services/watch.js';
import { svc } from './services/catalog.js';
import { cached, num, UpstreamError } from './util.js';

const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.oga', '.opus', '.wav', '.wma']);
const SECONDS = 90; // some people keep the whole song there
const LOUDNESS = -30; // LUFS; a song is around -10, and what people say in a show around -27
const MAX_BYTES = 60 * 1024 * 1024;
const WAIT = 8000; // how long a page waits for a theme that has to be made first
const HOUR = 3600e3;
export const CACHE_MAX = (Number(process.env.SB_THEME_CACHE_MB) || 500) * 1024 * 1024;
export const dir = () => join(store.configDir, 'cache', 'themes');

const sha = (...bits) => createHash('sha1').update(bits.join('|')).digest('hex').slice(0, 20);

/* ---------- Finding it ---------- */

async function inFolder(id) {
  const folder = await library.folderFor('show', id).catch(() => null);
  if (!folder) return null;
  const names = async (d) => (await readdir(d, { withFileTypes: true }).catch(() => [])).filter((x) => !x.isDirectory() && !x.name.startsWith('.') && AUDIO.has(extname(x.name).toLowerCase())).map((x) => x.name).sort();
  const at = (await names(folder.path)).filter((n) => /^theme\.\w+$/i.test(n)).map((n) => join(folder.path, n));
  const sub = join(folder.path, 'theme-music');
  if (!at.length) at.push(...(await names(sub)).map((n) => join(sub, n)));
  for (const p of at) {
    const real = await realpath(p).catch(() => null);
    if (!real || !real.startsWith(folder.root + sep)) continue; // a link out of the media folder
    const st = await stat(real).catch(() => null);
    if (st && st.isFile() && st.size) return { name: sha(real, st.size, st.mtimeMs), path: real };
  }
  return null;
}

async function fromPlex(show) {
  const ref = svc('plex') && await plexShow(show);
  if (!ref) return null;
  const d = await media.plexCall(`/library/metadata/${ref}`, null, { timeout: 6000 });
  const m = ((d && d.MediaContainer && d.MediaContainer.Metadata) || [])[0];
  if (!m || !/^\/library\/metadata\/\d+\/theme\/\d+$/.test(m.theme || '')) return null;
  return { name: sha('plex', m.theme), get: () => media.plexCall(m.theme, null, { raw: true, timeout: 20000 }) };
}

const ID = /^[a-zA-Z0-9]{1,40}$/;
const titles = cached(HOUR, async (server) => ((await media.mbCall(server)('/Items?Recursive=true&IncludeItemTypes=Series&Fields=ProviderIds&EnableImages=false', null, { timeout: 20000 })) || {}).Items || []);
async function fromMb(server, show) {
  if (!svc(server)) return null;
  const hit = (await titles(server)).filter((x) => x.Type === 'Series').find((x) => same({ ids: media.jfIds(x), title: x.Name, year: num(x.ProductionYear) || null }, show));
  if (!hit || !ID.test(String(hit.Id))) return null;
  const d = await media.mbCall(server)(`/Items/${hit.Id}/ThemeSongs`, null, { timeout: 6000 });
  const song = ((d && d.Items) || [])[0];
  if (!song || !ID.test(String(song.Id))) return null;
  return { name: sha(server, song.Id), get: () => media.mbCall(server)(`/Audio/${song.Id}/stream?static=true`, null, { raw: true, timeout: 20000 }) };
}

// What the servers said, so opening a page again doesn't ask them again
const known = new Map(); // show id → { at, src }
async function find(show) {
  const local = await inFolder(show.id);
  if (local) return local;
  const hit = known.get(show.id);
  if (hit && Date.now() - hit.at < (hit.src ? 6 * HOUR : HOUR)) return hit.src;
  let down = false;
  let src = null;
  for (const ask of [() => fromPlex(show), () => fromMb('jellyfin', show), () => fromMb('emby', show)]) {
    src = await ask().catch(() => { down = true; return null; });
    if (src) break;
  }
  if (src || !down) known.set(show.id, { at: Date.now(), src }); // one that didn't answer is asked again next time
  if (known.size > 2000) known.delete(known.keys().next().value);
  return src;
}
export const clear = () => { known.clear(); titles.clear(); failed.clear(); };

/* ---------- The quiet copy ---------- */

const making = new Map(); // name → promise
const failed = new Map(); // name → when
const fileOf = (name) => join(dir(), `${name}.mp3`);
const there = (name) => { try { return statSync(fileOf(name)).size > 0; } catch { return false; } };

async function make(src) {
  mkdirSync(dir(), { recursive: true });
  const raw = `${fileOf(src.name)}.part-0`;
  const out = `${fileOf(src.name)}.part-1`;
  try {
    let path = src.path;
    if (!path) {
      const res = await src.get();
      if (!res.ok || num(res.headers.get('content-length')) > MAX_BYTES) { await res.body?.cancel(); throw new Error(`the server answered ${res.status}`); }
      const parts = [];
      let size = 0;
      for await (const c of res.body) { size += c.length; if (size > MAX_BYTES) throw new Error('that file is too big'); parts.push(c); }
      await writeFile(raw, Buffer.concat(parts));
      path = raw;
    }
    const p = await transcode.probe({ path, mtime: Date.now() });
    if (!p.audio.length) throw new Error('there\'s no sound in it');
    const len = Math.min(p.duration || SECONDS, SECONDS);
    const fade = Math.min(3, len / 4);
    const filter = `loudnorm=I=${LOUDNESS}:TP=-9:LRA=11,afade=t=in:d=${Math.min(1.5, fade).toFixed(2)},afade=t=out:st=${(len - fade).toFixed(2)}:d=${fade.toFixed(2)}`;
    const r = await transcode.ffmpeg(['-y', '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1', '-t', String(len), '-af', filter, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '160k', '-f', 'mp3', out], 60000);
    if (!r.ok) throw new Error(String(r.stderr || 'ffmpeg failed').trim().split('\n').pop().slice(0, 200));
    await rename(out, fileOf(src.name));
  } finally {
    await rm(raw, { force: true });
    await rm(out, { force: true });
  }
}

function ready(src) {
  if (there(src.name)) return Promise.resolve(true);
  if (failed.get(src.name) > Date.now() - HOUR) return Promise.resolve(false);
  if (!making.has(src.name)) {
    making.set(src.name, make(src).then(() => true, (err) => {
      failed.set(src.name, Date.now());
      console.error(`[signalbox] couldn't make a show's theme music: ${err.message}`);
      return false;
    }).finally(() => making.delete(src.name)));
  }
  return making.get(src.name);
}

/** { url } of a show's theme, or { url: null } if it has none. One that takes long to make is there the next time. */
export async function forShow(show) {
  if (!(await transcode.tools()).ffmpeg) return { url: null };
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r(null), WAIT); });
  const work = (async () => { const src = await find(show); return src && await ready(src) ? src.name : null; })().catch(() => null);
  const name = await Promise.race([work, late]);
  clearTimeout(timer);
  return { url: name ? `/api/stream/theme/${show.id}/${name}` : null };
}

/** The file behind that address */
export function file(name) {
  const path = fileOf(name);
  let st;
  try { st = statSync(path); } catch { throw new UpstreamError('That theme isn\'t here anymore', 404); }
  try { utimesSync(path, new Date(), st.mtime); } catch { /* only for the clean-up */ }
  return { path, size: st.size, ext: '.mp3' };
}
