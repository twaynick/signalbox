// Watches everyone's Watchlist for things that became ready, for people who turned notifications on (push.js).
// What each person has already been told is kept with them (user.push.seen), so a restart neither repeats nor loses one.

import * as store from './store.js';
import * as push from './push.js';
import * as synced from './synced.js';
import * as arr from './services/arr.js';
import { SAVED } from './requests.js';
import { allMovies, allShows, ratingOk } from './library.js';

const ON_THE_WAY = new Set(['downloading', 'partial', 'unpacking', 'importing', 'queued', 'searching', 'stuck', 'paused', 'unreleased', 'waiting']);
const MOVING = new Set(['downloading', 'unpacking', 'importing', 'queued']);
const MIN = 60000;
const HOLD = 30 * MIN; // a season coming in is one notification at the end, or one every half hour
const NEW = 30 * MIN; // asked for this recently: tell them even if it was ready before we first looked

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "S3 E4 · The Title" for the newest file, when there's exactly one new episode */
async function newest(seriesId) {
  const eps = await arr.client('show').call(`/episode?seriesId=${seriesId}&includeEpisodeFile=true`).catch(() => []);
  const e = (eps || []).filter((x) => x.hasFile && x.episodeFile && x.episodeFile.dateAdded).sort((a, b) => Date.parse(b.episodeFile.dateAdded) - Date.parse(a.episodeFile.dateAdded))[0];
  return e ? `S${e.seasonNumber} E${e.episodeNumber}${e.title ? ` · ${e.title}` : ''}` : '';
}

/** Compares one title with what this person was last told, and gives back a notification or null. Changes `s`, the memory of it. */
async function look(it, s, first, now) {
  const p = it.progress;
  const recent = !first && !it.synced && it.note !== SAVED && now - it.createdAt < NEW;
  const page = `#/${it.type}/${it.libraryId}`;
  const tag = `${it.type}:${it.extId}`;
  if (it.type === 'movie') {
    if (p.state !== 'ready') { if (ON_THE_WAY.has(p.state)) s.way = 1; return null; }
    const tell = !s.told && (s.way || recent);
    s.told = 1; // once per movie: a better copy arriving later isn't news
    return tell ? { kind: 'ready', name: it.title, title: `${it.title} is ready`, body: 'Downloaded and ready to watch.', page, tag } : null;
  }
  const have = p.have == null && p.state === 'unreleased' ? 0 : p.have; // nothing has aired yet
  if (!it.libraryId || have == null || !(p.state === 'ready' || ON_THE_WAY.has(p.state))) return null; // Sonarr restarting says nothing about episodes
  if (s.n == null) s.n = recent ? 0 : have;
  if (have < s.n) {
    // Files were removed. Swapping in a better copy dips for a moment, so only believe it after an hour.
    s.low ||= now;
    if (now - s.low > 60 * MIN) { s.n = have; delete s.low; }
    return null;
  }
  delete s.low;
  if (have === s.n) { delete s.since; return null; }
  s.since ||= now;
  if ((MOVING.has(p.state) || p.downloadPct != null) && now - s.since < HOLD) return null;
  const more = have - s.n;
  const start = s.n === 0;
  s.n = have;
  delete s.since;
  if (start) return { kind: 'ready', name: it.title, title: `${it.title} is ready`, body: `${plural(have, 'episode')} to watch.`, page, tag };
  const which = more === 1 ? await newest(it.libraryId) : '';
  return { kind: 'episodes', name: it.title, title: more === 1 ? `New episode of ${it.title}` : `${more} new episodes of ${it.title}`, body: which || 'Ready to watch.', page, tag };
}

async function person(u, now) {
  const d = await synced.myList(u);
  const [movies, shows] = await Promise.all([allMovies().catch(() => []), allShows().catch(() => [])]);
  if (!u.push) return; // they went while we were asking
  const first = !u.push.seen;
  const seen = (u.push.seen ||= {});
  const news = [];
  const here = new Set();
  for (const it of d.items) {
    if (!it.extId || it.status !== 'approved') continue;
    const key = `${it.type}:${it.extId}`;
    if (here.has(key)) continue;
    here.add(key);
    const s = (seen[key] ||= {});
    delete s.gone;
    const n = await look(it, s, first, now);
    if (!n) continue;
    const lib = (it.type === 'movie' ? movies : shows).find((x) => x.id === it.libraryId);
    if (lib && !ratingOk(u, lib.rating)) continue; // their Plex watchlist can hold titles above their limit
    news.push(n);
  }
  // Forget titles a day after they leave the list (not at once: Plex or Pulsarr may just be down)
  for (const [k, s] of Object.entries(seen)) {
    if (here.has(k)) continue;
    s.gone ||= now;
    if (now - s.gone > 24 * 60 * MIN) delete seen[k];
  }
  store.save(); // before sending, so nothing is said twice
  for (const kind of ['ready', 'episodes']) {
    const mine = news.filter((n) => n.kind === kind);
    if (mine.length <= 3) { for (const n of mine) push.notify(u.id, kind, n).catch(() => {}); continue; }
    push.notify(u.id, kind, {
      title: kind === 'ready' ? `${mine.length} things on your Watchlist are ready` : `New episodes of ${mine.length} shows`,
      body: `${mine.slice(0, 4).map((n) => n.name).join(', ')}${mine.length > 4 ? ` and ${mine.length - 4} more` : ''}`, page: '#/list', tag: `many:${kind}`,
    }).catch(() => {});
  }
}

let running = false;
/** One round for everyone who has a device on. */
export async function check(now = Date.now()) {
  if (running) return;
  running = true;
  try {
    for (const u of [...store.get().users]) {
      if (!u.push) continue;
      // Off for now: when it comes back on, start from how things are then instead of listing all they missed
      if (!push.wants(u, 'ready') && !push.wants(u, 'episodes')) { if (u.push.seen) { delete u.push.seen; store.save(); } continue; }
      try { await person(u, now); } catch (err) { console.error(`[signalbox] couldn't check a Watchlist for notifications: ${err.message}`); }
    }
  } finally { running = false; }
}

let timer = null;
export function start(every = 2 * MIN) {
  if (timer) return;
  timer = setInterval(() => { check().catch(() => {}); }, every);
  timer.unref();
}
