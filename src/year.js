// Year in review: what one person watched in a calendar year, in SignalBox, Plex and Jellyfin together, and what they
// added to the library. Everyone sees their own and nobody else's.
//
// SignalBox's part comes from the plays behind the stats card (src/stats.js). Those are let go after about 13 months, so
// before a play goes, it's packed into store.years, small enough to keep. Plex and Jellyfin are read by src/history.js.
//
// The same viewing can be in more than one place: Plex and Tautulli both saw it, and watch sync writes what's finished in
// SignalBox to Plex and Jellyfin. merge() keeps one of each.

import * as store from './store.js';
import * as auth from './auth.js';
import * as library from './library.js';
import * as history from './history.js';
import * as synced from './synced.js';
import * as watchsync from './watchsync.js';
import { svc } from './services/catalog.js';
import { UpstreamError } from './util.js';

const DAY = 24 * 3600e3;
const MIN = 60e3;
const LEAST = 120; // seconds, like the stats card
const two = (n) => String(n).padStart(2, '0');
const hours = (sec) => Math.round(sec / 360) / 10;
const longDay = (d) => new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
const andList = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

/** Remembers when counting began, so a year that's only partly there can say so. Called when SignalBox starts. */
export function begin() {
  const db = store.get();
  if (db.playsSince) return;
  db.playsSince = (db.plays || []).reduce((a, p) => Math.min(a, p.at), Date.now());
  store.save();
}

/* ---------- Older plays, packed ----------
   years[person][year] = { titles: { 'movie:6': [title, year], 'show:10': [title] }, on: ['iPad'], plays: ['at,end,sec,key,show,done,on'] }, times in seconds */

/** Plays the stats card is about to forget. */
export function fold(plays) {
  const db = store.get();
  const years = (db.years = db.years || {});
  for (const p of plays) {
    const mine = (years[p.u] = years[p.u] || {});
    const y = (mine[new Date(p.at).getFullYear()] ||= { titles: {}, on: [], plays: [] });
    if (p.title) y.titles[p.show ? `show:${p.show}` : p.key] = p.show ? [p.title] : [p.title, p.year || null];
    if (p.on && !y.on.includes(p.on)) y.on.push(p.on);
    y.plays.push([Math.round(p.at / 1000), Math.round(p.end / 1000), Math.round(p.sec), p.key, p.show || '', p.done ? 1 : 0, p.on ? y.on.indexOf(p.on) : ''].join(','));
  }
}

function unfold(y) {
  return ((y && y.plays) || []).map((s) => {
    const [at, end, sec, key, show, done, on] = s.split(',');
    const [title, year] = y.titles[show ? `show:${show}` : key] || [];
    return { key, at: at * 1000, end: end * 1000, sec: Number(sec), title, year, show: show ? Number(show) : undefined, done: done === '1', on: on === '' ? undefined : y.on[on] };
  });
}

/** SignalBox's own plays in a year, in the shape everything is added up in: { item, title key, name, start, end, sec, done, on } */
function ours(user, year) {
  const db = store.get();
  const live = (db.plays || []).filter((p) => p.u === user.id && new Date(p.at).getFullYear() === year);
  return [...unfold(((db.years || {})[user.id] || {})[year]), ...live].map((p) => ({
    item: p.key, tkey: p.title ? (p.key.startsWith('movie:') ? p.key : `show:${p.show}`) : null, title: p.title, year: p.year || null,
    start: p.at, end: p.end, sec: p.sec, done: !!p.done, on: p.on || null,
  }));
}

/* ---------- Plex and Jellyfin ---------- */

/** Marked as watched all together: three or more titles within a couple of minutes of each other. Nobody watched those then. */
function bulk(list) {
  const marks = list.filter((x) => !x.exact && x.done).sort((a, b) => a.at - b.at);
  const out = new Set();
  let run = [];
  const close = () => { if (new Set(run.map((x) => x.item)).size >= 3) run.forEach((x) => out.add(x)); run = []; };
  for (const x of marks) {
    if (run.length && x.at - run.at(-1).at > 2 * MIN) close();
    run.push(x);
  }
  close();
  return out;
}

/** Adds outside viewings to SignalBox's own, each viewing once. Whoever knows the real playing time wins. */
export function merge(own, others, sent = []) {
  const kept = own.map((p) => ({ ...p }));
  const by = new Map();
  const note = (p) => { if (by.has(p.item)) by.get(p.item).push(p); else by.set(p.item, [p]); };
  kept.forEach(note);
  const echoes = new Map(); // what watch sync wrote there itself, by title: [when it was sent, the date it was given]
  for (const s of sent) { const [k, ...t] = s.split('|'); echoes.set(k, [...(echoes.get(k) || []), ...t.map((x) => x * 1000)]); }
  const marked = bulk(others);
  for (const x of [...others].sort((a, b) => b.exact - a.exact || a.start - b.start)) {
    if (marked.has(x) || (x.exact && x.sec < LEAST)) continue;
    if (!x.exact && (echoes.get(x.item) || []).some((t) => Math.abs(t - x.at) < 5 * MIN)) continue;
    const same = by.get(x.item) || [];
    const twin = same.find((p) => x.start < p.end + 30 * MIN && x.end > p.start - 30 * MIN);
    if (twin) { twin.done = twin.done || x.done; continue; }
    let sec = x.sec;
    if (!x.exact) { // only the length is known: take off what they'd already seen of it in an earlier sitting
      const earlier = same.filter((p) => p.end <= x.at && p.end > x.at - 14 * DAY).sort((a, b) => b.end - a.end);
      const lastDone = earlier.findIndex((p) => p.done);
      sec = Math.max(0, sec - earlier.slice(0, lastDone < 0 ? undefined : lastDone).reduce((a, p) => a + p.sec, 0));
      if (sec < LEAST && !x.done) continue;
    }
    const p = { item: x.item, tkey: x.tkey, title: x.title, year: x.year, start: x.exact ? x.start : x.at, end: x.exact ? x.end : x.at, sec, done: x.done, on: x.on || null };
    kept.push(p);
    note(p);
  }
  return kept;
}

/** Names for what Plex and Jellyfin have, the same ones SignalBox uses for titles in the library. */
async function named(items) {
  const match = await watchsync.matcher().catch(() => async () => []);
  const [movies, shows] = await Promise.all([library.allMovies().catch(() => []), library.allShows().catch(() => [])]);
  const out = [];
  for (const x of items) {
    const movie = x.type === 'movie';
    const hit = (await match({ ...x, done: false }).catch(() => []))[0];
    const lib = hit && (movie ? movies.find((m) => `movie:${m.id}` === hit.key) : shows.find((s) => s.id === hit.sid));
    if (!lib && !x.title) continue;
    const gone = `${x.title.trim().toLowerCase()}|${movie ? x.year || '' : ''}`; // not in Radarr or Sonarr: goes by its name
    const tkey = lib ? (movie ? hit.key : `show:${hit.sid}`) : `${x.type === 'movie' ? 'movie' : 'show'}:~${gone}`;
    const dur = x.dur || (lib && movie ? lib.runtime * 60 : 0) || (hit && !movie ? ((await library.episodesOf(hit.sid)).find((e) => `episode:${e.id}` === hit.key) || {}).runtime * 60 : 0) || 0;
    const sec = x.sec || (!x.exact && x.done ? dur : 0);
    out.push({ ...x, item: hit ? hit.key : movie ? tkey : `${tkey}|${x.season}x${x.number}`, tkey, title: lib ? lib.title : x.title, year: movie ? (lib ? lib.year : x.year) || null : null, sec,
      ...(x.exact || x.dur ? {} : { start: x.at - dur * 1000 }), done: x.done === null ? dur > 0 && sec >= dur * 0.85 : !!x.done });
  }
  return out;
}

const jobs = new Map(); // 'person|year|links' -> { at, done, job, value }
const FRESH = 15 * MIN;

/** Everything from outside for one year. Reading a big history takes a while, so it's kept for a bit. */
function gather(user, year) {
  const u = auth.userById(user.id) || user;
  const id = JSON.stringify([user.id, year, ['plex', 'jellyfin', 'tautulli', 'jellystat'].filter((s) => svc(s)), u.links || {}, (u.plexAuth || {}).id || '', u.username, u.matchName || u.displayName]);
  const hit = jobs.get(id);
  if (hit && (!hit.done || Date.now() - hit.at < (hit.value.failed.length ? MIN : FRESH))) return hit;
  const x = { at: Date.now(), done: false, value: hit ? hit.value : null };
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();
  x.job = (async () => {
    const [got, added] = await Promise.all([history.outside(u, from, to), synced.addedBy(u, from, to).catch(() => ({ movies: 0, shows: 0, errors: ['Radarr or Sonarr'] }))]);
    const failed = [...new Set([...got.failed, ...added.errors])].filter((n, _i, l) => n !== 'Plex watchlist' || !l.includes('Plex'));
    x.value = { items: await named(got.items), from: got.from, timed: got.timed, failed, relink: got.relink, added: { movies: added.movies, shows: added.shows } };
  })().catch((err) => {
    console.error(`[signalbox] year in review: ${err.message}`);
    x.value = x.value || { items: [], from: [], timed: [], failed: ['Plex or Jellyfin'], added: { movies: 0, shows: 0 } };
  }).then(() => { x.at = Date.now(); x.done = true; });
  jobs.set(id, x);
  if (jobs.size > 40) for (const [k, j] of jobs) if (j.done && Date.now() - j.at > FRESH) jobs.delete(k);
  return x;
}
export const clearCaches = () => jobs.clear();

/** One person's year, from everywhere. Waits up to `wait` ms for Plex and Jellyfin; `pending` when they weren't done by then. */
async function add(user, year, wait) {
  const x = gather(user, year);
  let t;
  if (!x.done) await Promise.race([x.job, new Promise((r) => { t = setTimeout(r, wait); })]);
  clearTimeout(t);
  const v = x.value || { items: [], from: [], timed: [], failed: [], added: { movies: 0, shows: 0 } };
  const list = merge(ours(user, year), v.items, ((store.get().watch || {})[user.id] || {}).sent);
  const sum = { sec: 0, plays: list.length, days: {}, on: {}, titles: new Map(), first: Math.min(...list.map((p) => p.start)) };
  for (const p of list) {
    const d = new Date(Math.max(p.start, new Date(year, 0, 1).getTime())); // over midnight on New Year's Eve: it's in the year it was counted for
    const day = `${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    sum.sec += p.sec;
    sum.days[day] = (sum.days[day] || 0) + p.sec;
    if (p.on) sum.on[p.on] = (sum.on[p.on] || 0) + p.sec;
    if (!p.tkey) continue;
    const y = sum.titles.get(p.tkey) || { kind: p.tkey.startsWith('movie:') ? 'movie' : 'show', title: p.title, year: p.year, sec: 0, times: 0, eps: new Set() };
    y.sec += p.sec;
    if (p.done) { y.times++; y.eps.add(p.item); }
    sum.titles.set(p.tkey, y);
  }
  return { ...sum, ...v, pending: !x.done && !x.value };
}

/** The longest run of days in a row with something watched. */
function streak(days, year) {
  let best = 0;
  let run = 0;
  let last = null;
  for (const k of Object.keys(days).sort()) {
    const [m, d] = k.split('-').map(Number);
    const n = Date.UTC(year, m - 1, d) / DAY;
    run = last !== null && n === last + 1 ? run + 1 : 1;
    last = n;
    best = Math.max(best, run);
  }
  return best;
}

function yearsOf(user) {
  const db = store.get();
  const set = new Set([new Date().getFullYear(), ...Object.keys((db.years || {})[user.id] || {}).map(Number)]);
  for (const p of db.plays || []) if (p.u === user.id) set.add(new Date(p.at).getFullYear());
  if (svc('plex') || svc('jellyfin')) set.add(new Date().getFullYear() - 1); // those go back further
  return [...set].sort((a, b) => b - a);
}

/** In January people want the year that just ended, if there's anything in it. */
function usual(years) {
  const now = new Date();
  const last = now.getFullYear() - 1;
  return now.getMonth() === 0 && years.includes(last) ? last : now.getFullYear();
}

/** What part of a year isn't there, in words. `from`: where the year starts for this person, when that's not January 1. */
function missing(user, year, t) {
  const since = store.get().playsSince || Date.now();
  const joined = (auth.userById(user.id) || {}).createdAt || 0;
  // Someone put back from an old backup can have plays from before their account: then the account's date says nothing
  const newer = joined > since + DAY && !(store.get().plays || []).some((p) => p.u === user.id && p.at < joined);
  const from = newer ? joined : since;
  const notes = [];
  let start = null;
  const late = from - new Date(year, 0, 1).getTime() >= DAY;
  if (late && t.from.length) {
    notes.push(new Date(from).getFullYear() !== year ? `SignalBox wasn't counting its own plays yet that year, so this comes from ${andList(t.from)}.`
      : `${newer ? `You joined SignalBox on ${longDay(from)}` : `SignalBox started counting its own plays on ${longDay(from)}`}, so anything earlier comes from ${andList(t.from)}.`);
  } else if (late && new Date(from).getFullYear() === year) {
    start = Math.min(from, t.first);
    notes.push(newer ? `You joined on ${longDay(from)}, so your year starts there.` : `SignalBox started counting on ${longDay(from)}, so anything you watched before that isn't here.`);
  }
  if (t.relink) notes.push('To add what you watched in Plex, go to your Account page and connect Plex once more.');
  if (t.failed.length) notes.push(`${andList(t.failed)} didn't answer, so some of your year may be missing. Try again later.`);
  return { start, note: notes.join(' ') };
}

/** What's counted and how, for the bottom of the page. */
function about(t) {
  const all = ['SignalBox', ...t.from];
  const rough = t.from.filter((x) => !t.timed.includes(x));
  return [
    `This is what you watched in ${andList(all)}${all.length > 1 ? ', with anything that shows up in more than one counted once' : ''}.`,
    rough.length ? `${andList(rough)} ${rough.length > 1 ? 'don\'t' : 'doesn\'t'} say how long you watched, so those hours go by the length of each title.` : '',
    rough.includes('Jellyfin') ? 'Jellyfin only remembers the last time you played something, so anything you rewatched there counts once.' : '',
  ].filter(Boolean).join(' ');
}

export async function review(user, yearIn, wait = 4000) {
  const years = yearsOf(user);
  const year = yearIn ? Number(yearIn) : usual(years);
  if (!years.includes(year)) throw new UpstreamError('Nothing from that year', 404);
  const now = new Date();
  const t = await add(user, year, wait);
  const [movies, shows] = t.plays ? await Promise.all([library.allMovies().catch(() => []), library.allShows().catch(() => [])]) : [[], []];
  const list = [...t.titles].map(([key, x]) => {
    const it = (x.kind === 'movie' ? movies : shows).find((m) => key === `${x.kind}:${m.id}`);
    return { kind: x.kind, title: x.title, year: x.year || null, count: x.kind === 'movie' ? x.times : x.eps.size, sec: Math.round(x.sec), hours: hours(x.sec),
      poster: it ? it.poster : null, id: it && library.ratingOk(user, it.rating) ? it.id : null };
  });
  // Shows go by time. Movies go by how often they were finished, or the longest one would win every year.
  const topShows = list.filter((x) => x.kind === 'show').sort((a, b) => b.sec - a.sec);
  const topMovies = list.filter((x) => x.kind === 'movie').sort((a, b) => b.count - a.count || b.sec - a.sec);
  const { start, note } = missing(user, year, t);
  const lastMonth = year === now.getFullYear() ? now.getMonth() : 11;
  const months = [];
  for (let m = start ? new Date(start).getMonth() : 0; m <= lastMonth; m++) {
    const sec = Object.entries(t.days).reduce((a, [k, s]) => a + (Number(k.slice(0, 2)) === m + 1 ? s : 0), 0);
    months.push({ month: m + 1, sec: Math.round(sec), hours: hours(sec) });
  }
  const days = Object.entries(t.days);
  const busy = months.filter((m) => m.sec > 0).length;
  const big = [...days].sort((a, b) => b[1] - a[1])[0];
  const run = streak(t.days, year);
  const screens = Object.entries(t.on).sort((a, b) => b[1] - a[1]);
  const known = screens.reduce((a, x) => a + x[1], 0);
  const [bm, bd] = big ? big[0].split('-').map(Number) : [];
  return {
    year, years,
    final: year < now.getFullYear(),
    pending: t.pending, // Plex and Jellyfin are still being read: ask again in a few seconds
    note, about: about(t), sources: ['SignalBox', ...t.from],
    sec: Math.round(t.sec), hours: hours(t.sec), plays: t.plays,
    movies: topMovies.filter((x) => x.count).length,
    episodes: topShows.reduce((a, x) => a + x.count, 0),
    shows: topShows.length,
    added: t.added,
    topShows: topShows.slice(0, 5),
    topMovies: topMovies.slice(0, 5),
    // These only say something once there's enough to compare. Otherwise they're left out.
    months: busy >= 2 ? months : [],
    day: days.length >= 5 ? { date: longDay(new Date(year, bm - 1, bd)), sec: Math.round(big[1]) } : null,
    streak: run >= 3 ? run : 0,
    screen: screens.length >= 2 && known > t.sec / 2 ? screens[0][0] : null, // Plex and Jellyfin don't always say which
  };
}

/** The line on the dashboard, from December 10 to the end of January, once there's a bit of a year to look at. */
export async function banner(user) {
  const now = new Date();
  const m = now.getMonth();
  if (!(m === 0 || (m === 11 && now.getDate() >= 10))) return { show: false };
  const year = m === 0 ? now.getFullYear() - 1 : now.getFullYear();
  if (((auth.userById(user.id) || {}).yearHidden || 0) >= year) return { show: false };
  const t = await add(user, year, 60000);
  return t.sec >= 5 * 3600 ? { show: true, year, hours: Math.round(t.sec / 3600) } : { show: false };
}

export function hideBanner(user, yearIn) {
  const u = auth.userById(user.id);
  const year = Number(yearIn);
  if (!u || !Number.isInteger(year) || year < 2000 || year > 2200) throw new UpstreamError('Bad year', 400);
  u.yearHidden = year;
  store.save();
  return { ok: true };
}
