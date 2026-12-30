// Trailers and extras that sit next to a movie or show on disk, named the way Plex and Jellyfin expect:
//   Movie (2024)/Trailers/Official Trailer.mkv          (folders: Trailers, Featurettes, Behind The Scenes,
//   Movie (2024)/Movie (2024)-trailer.mp4                Deleted Scenes, Interviews, Scenes, Shorts, Extras, Other)
//   Show/Season 01/Featurettes/Making of.mkv            (shows: the show folder and each season folder)
//
// Each one gets an id like "m12-3f9a0c1b2d4e" (m = movie 12, s = show 12), so the player, the kids' limit
// and a restarted server can all find it again without trusting a path from the browser.

import { readdir, realpath, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, extname, join, sep } from 'node:path';
import { folderFor, VIDEO_EXTS } from './library.js';
import { UpstreamError } from './util.js';

const FOLDERS = {
  trailers: 'trailer', 'behind the scenes': 'behindthescenes', 'deleted scenes': 'deleted', featurettes: 'featurette',
  interviews: 'interview', scenes: 'scene', shorts: 'short', extras: 'extra', other: 'other', others: 'other', samples: null, sample: null,
};
const SUFFIX = /-(trailer|behindthescenes|deleted|featurette|interview|scene|short|other|extra)$/i;
export const TYPE_LABEL = {
  trailer: 'Trailer', behindthescenes: 'Behind the scenes', deleted: 'Deleted scene', featurette: 'Featurette',
  interview: 'Interview', scene: 'Scene', short: 'Short', extra: 'Extra', other: 'Extra',
};
const ORDER = ['trailer', 'featurette', 'behindthescenes', 'deleted', 'interview', 'scene', 'short', 'extra', 'other'];
export const ID = /^([ms])(\d{1,10})-([0-9a-f]{12})$/;

const cache = new Map(); // "m12" → { at, items: [{ id, title, type, path, size, mtime, season }] }

const tidy = (name) => basename(name, extname(name)).replace(SUFFIX, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Extra';
const idOf = (parent, path) => `${parent}-${createHash('sha1').update(path).digest('hex').slice(0, 12)}`;

async function videosIn(dir) {
  let names = [];
  try { names = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  return names.filter((d) => d.isFile() && VIDEO_EXTS.has(extname(d.name).toLowerCase()) && !/(^|[ .-])sample$/i.test(basename(d.name, extname(d.name)))).map((d) => join(dir, d.name));
}

/** The extras in one folder: its named subfolders, and files beside it marked -trailer, -featurette… */
async function scanFolder(dir, root, parent, season = null) {
  const out = [];
  let entries = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  const add = async (path, type) => {
    let real;
    try { real = await realpath(path); } catch { return; }
    if (!real.startsWith(root + sep)) return; // a link out of the media folder
    const st = await stat(real).catch(() => null);
    if (!st || !st.isFile()) return;
    out.push({ id: idOf(parent, real), title: tidy(real), type, path: real, size: st.size, mtime: st.mtimeMs, season });
  };
  for (const d of entries) {
    if (d.isDirectory()) {
      const type = FOLDERS[d.name.toLowerCase()];
      if (!type) continue;
      for (const f of await videosIn(join(dir, d.name))) await add(f, type);
    } else if (d.isFile() && VIDEO_EXTS.has(extname(d.name).toLowerCase())) {
      const m = SUFFIX.exec(basename(d.name, extname(d.name)));
      if (m) await add(join(dir, d.name), m[1].toLowerCase());
    }
  }
  return out;
}

/** Every extra for a movie ('movie') or show ('show'), trailers first. Looked up again after 10 minutes. */
export async function list(kind, id) {
  const parent = `${kind === 'movie' ? 'm' : 's'}${Number(id)}`;
  const hit = cache.get(parent);
  if (hit && hit.at > Date.now() - 10 * 60000) return hit.items;
  const folder = await folderFor(kind, id).catch(() => null);
  let items = [];
  if (folder) {
    items = await scanFolder(folder.path, folder.root, parent);
    if (kind === 'show') {
      // Season folders can have their own (Season 01/Featurettes/…)
      let subs = [];
      try { subs = (await readdir(folder.path, { withFileTypes: true })).filter((d) => d.isDirectory() && /^(season|series|specials)\b/i.test(d.name)); } catch { /* none */ }
      for (const d of subs) {
        const n = /(\d+)/.exec(d.name);
        items.push(...await scanFolder(join(folder.path, d.name), folder.root, parent, n ? Number(n[1]) : 0));
      }
    }
  }
  items.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || (a.season ?? -1) - (b.season ?? -1) || a.title.localeCompare(b.title));
  cache.set(parent, { at: Date.now(), items });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return items;
}

/** For pages: no paths, just what to show */
export const shape = (x) => ({ id: x.id, title: x.title, type: x.type, label: TYPE_LABEL[x.type] || 'Extra', season: x.season, size: x.size });

/** One extra by its id: the real file, like library.fileFor gives for movies and episodes. */
export async function find(id) {
  const m = ID.exec(String(id || ''));
  if (!m) throw new UpstreamError('Bad id', 400);
  let x = (await list(m[1] === 'm' ? 'movie' : 'show', m[2])).find((y) => y.id === id);
  if (!x) {
    cache.delete(`${m[1]}${m[2]}`); // maybe it was just added
    x = (await list(m[1] === 'm' ? 'movie' : 'show', m[2])).find((y) => y.id === id);
  }
  if (!x) throw new UpstreamError('That extra isn\'t there anymore', 404);
  return { ...x, parent: { kind: m[1] === 'm' ? 'movie' : 'show', id: Number(m[2]) } };
}

export async function fileOf(id) {
  const x = await find(id);
  return { path: x.path, size: x.size, ext: extname(x.path).toLowerCase(), mtime: x.mtime };
}

export const clear = () => cache.clear();
/** Its trailer was just replaced or taken away */
export const drop = (kind, id) => cache.delete(`${kind === 'movie' ? 'm' : 's'}${Number(id)}`);

/** Look again next time (a trailer Trailarr just saved), but not more than every few seconds */
export function forget(kind, id) {
  const key = `${kind === 'movie' ? 'm' : 's'}${Number(id)}`;
  const hit = cache.get(key);
  if (hit && hit.at < Date.now() - 4000) cache.delete(key);
}
