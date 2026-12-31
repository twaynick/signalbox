// Everything SignalBox remembers lives in one JSON file in the /config volume:
// people, sessions, connected services (with their keys), request settings and requests.
// Writes go to a temp file first and are renamed into place, so a crash never leaves half a file.

import { mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync, existsSync, accessSync, constants } from 'node:fs';
import { join } from 'node:path';

const DIR = process.env.SB_CONFIG_DIR || '/config';
const FILE = join(DIR, 'signalbox.json');
export const VERSION = 1;

const blank = () => ({
  version: VERSION,
  users: [],
  sessions: {},
  services: {},
  requestSettings: {
    memberAutoApprove: false, // both kinds; the two apart are memberAutoMovies and memberAutoShows once they've been set (src/requests.js)
    discover: true, // the Trending row
    movie: { qualityProfileId: null, rootFolderPath: null },
    show: { qualityProfileId: null, rootFolderPath: null, monitor: 'all' },
  },
  requests: [],
  // Where SignalBox can read your media: Radarr/Sonarr root folder → path inside this container
  playback: { mappings: {} },
  // Each person's place in movies, episodes and books: { [userId]: { 'movie:12': { pos, dur, at, done } } }
  progress: {},
  // Star ratings: { [userId]: { 'movie:603': { s: 4, at, title, genres … } } }, by TMDB or TVDB number (src/ratings.js)
  ratings: {},
  // What was watched in SignalBox, one entry per play, for the stats card (src/stats.js)
  plays: [],
  // Older plays, packed small per person and year, for the year in review (src/year.js)
  years: {},
  // Titles people had added to the library and later took off their Watchlist (src/requests.js)
  added: [],
  nextId: 1,
  setupCode: null,
});

let data;
let timer = null;
let frozen = false; // a backup was restored: the file is newer than what's in memory, so memory must never be written over it

function cantWrite(err) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : '?';
  console.error(`[signalbox] Can't write to ${DIR} (${err.code}). SignalBox runs as user ${uid}, and that folder belongs to someone else.`);
  console.error('[signalbox] Fix it once, then start SignalBox again:');
  console.error(`[signalbox]   named volume:  docker run --rm -v signalbox-config:/config alpine chown -R ${uid}:${uid} /config`);
  console.error(`[signalbox]   folder:        sudo chown -R ${uid}:${uid} <the folder mapped to ${DIR}>`);
  process.exit(1);
}

export function load() {
  try {
    mkdirSync(DIR, { recursive: true });
    accessSync(DIR, constants.W_OK);
    if (existsSync(FILE)) accessSync(FILE, constants.R_OK | constants.W_OK);
  } catch (err) {
    if (err.code === 'EACCES' || err.code === 'EPERM') cantWrite(err);
    throw err;
  }
  if (existsSync(FILE)) {
    const parsed = JSON.parse(readFileSync(FILE, 'utf8'));
    const b = blank();
    data = { ...b, ...parsed, requestSettings: { ...b.requestSettings, ...(parsed.requestSettings || {}) }, playback: { ...b.playback, ...(parsed.playback || {}) } };
    // Up to 0.126.0 someone's spots in audiobooks were kept where their own links belong, and the two broke each other
    for (const u of data.users) if (u.bookmarks && !Array.isArray(u.bookmarks)) { u.bookMarks ||= u.bookmarks; delete u.bookmarks; }
  } else {
    data = blank();
    saveNow();
  }
  return data;
}

export function get() {
  if (!data) load();
  return data;
}

function write(d) {
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(d, null, 2), { mode: 0o600 });
  renameSync(tmp, FILE);
  try { chmodSync(FILE, 0o600); } catch { /* some volumes don't support it */ }
}

export function saveNow() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!frozen) write(data);
}

/** Puts other data in the file (a restored backup) and stops saving, until SignalBox starts again and reads it. */
export function replaceFile(d) {
  write(d);
  frozen = true;
}
export const isFrozen = () => frozen;

/** Someone's place in everything they watch and read, to change. If they were removed in the meantime (a sync or a
 *  slow request can still be running), it's an empty one that isn't kept, so nothing of theirs comes back. */
export function progressFor(uid) {
  const { progress, users } = get();
  if (!progress[uid] && !users.some((u) => u.id === uid)) return {};
  return (progress[uid] ||= {});
}

/** Batches quick successive changes into one write. */
export function save() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; saveNow(); }, 250);
}

export function nextId() {
  const id = data.nextId++;
  save();
  return id;
}

export const configDir = DIR;
