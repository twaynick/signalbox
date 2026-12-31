// What people watch in SignalBox itself: the "SignalBox stats" card on the dashboard, like the one Tautulli has for Plex.
//
// A play starts with the player's first check-in and grows with every one after it (they come every 10 seconds).
// Only video that really played counts: not skipping ahead, not pausing, not marking something watched, and not
// what was watched in Plex or Jellyfin, whose progress arrives another way (src/watchsync.js). Admins only.

import * as store from './store.js';
import * as auth from './auth.js';
import * as library from './library.js';
import * as year from './year.js';
import { num } from './util.js';

const LEAST = 120; // seconds before it counts, so opening the wrong episode isn't a play
const SAME = 4 * 3600e3; // back within 4 hours: still the same play
const KEEP = 400 * 24 * 3600e3;
const MAX = 6000;
const RANGES = new Set([7, 30, 365]);
export const SCREENS = ['iPhone', 'iPad', 'Android', 'Windows', 'Mac', 'Linux', 'Chromecast'];

const all = () => (store.get().plays = store.get().plays || []);
const going = new Map(); // 'uid|key' → the play it's adding to, saved or not yet
const least = (dur) => (dur > 0 ? Math.min(LEAST, dur / 2) : LEAST);

function current(uid, key, pos, dur, now) {
  const id = `${uid}|${key}`;
  let p = going.get(id);
  if (!p) { // SignalBox may have restarted in the middle of it
    const list = all();
    for (let i = list.length - 1; i >= 0 && i >= list.length - 200; i--) if (list[i].u === uid && list[i].key === key) { p = list[i]; break; }
  }
  const again = p && p.done && dur > 0 && pos < dur / 2; // from the start once more
  if (!p || again || now - p.end > SAME) p = { u: uid, key, at: now, end: now, sec: 0, pos, done: false };
  going.set(id, p);
  if (going.size > 300) for (const [k, x] of going) if (now - x.end > SAME) going.delete(k);
  return p;
}

/** Looked up once and kept, so a title that's deleted from the library later still has its name here. */
async function name(p) {
  if (p.title || p.asking) return;
  Object.defineProperty(p, 'asking', { value: true, configurable: true, enumerable: false });
  try {
    const [kind, id] = p.key.split(':');
    if (kind === 'movie') {
      const m = (await library.allMovies()).find((x) => x.id === Number(id));
      if (m) { p.title = m.title; if (m.year) p.year = m.year; }
    } else {
      const e = await library.episode({ id: p.u }, id);
      p.title = e.show;
      p.show = e.seriesId;
      p.sub = `S${e.season} · E${e.number} · ${e.title}`;
    }
    if (p.title) store.save();
  } catch { /* Radarr or Sonarr is away: asked again at the next check-in */ }
  delete p.asking;
}

function keep(p) {
  const list = all();
  if (!list.includes(p)) {
    list.push(p);
    const old = Date.now() - KEEP;
    if (list.length > MAX || list[0].at < old) {
      const stay = new Set(list.filter((x) => x.at >= old).slice(-MAX));
      year.fold(list.filter((x) => !stay.has(x))); // the year in review still wants them
      store.get().plays = [...stay];
    }
  }
  store.save();
  name(p);
}

/** A check-in from a player. `on` is what it's playing on: a TV's name, or one of SCREENS. */
export function seen(user, { key, pos, dur, done, on }) {
  const now = Date.now();
  const p = current(user.id, key, pos, dur, now);
  // How far the video moved, but never more than the time that went by: that leaves out skipping
  p.sec = Math.round((p.sec + Math.max(0, Math.min(pos - p.pos, (now - p.end) / 1000))) * 10) / 10;
  p.pos = Math.round(pos * 10) / 10;
  p.end = now;
  if (done) p.done = true;
  if (on) p.on = String(on).slice(0, 60);
  if (p.sec >= least(dur)) keep(p);
}

/** A downloaded video. Without a connection it's sent afterwards in one go: from where they were to where they got, but never
 *  more than the time that went by. With one, it checks in every 10 seconds like any other player. */
export function seenOffline(user, { key, pos, dur, done, on, before, at = Date.now() }) {
  let sec = Math.max(0, pos - (before && !before.done ? num(before.pos) : 0));
  if (before && before.at < at) sec = Math.min(sec, (at - before.at) / 1000);
  const end = Math.min(at, Date.now());
  if (sec < least(dur)) { if (Date.now() - end < 15000) seen(user, { key, pos, dur, done, on }); return; }
  const p = { u: user.id, key, at: Math.round(end - sec * 1000), end, sec: Math.round(sec), pos, done };
  if (on) p.on = on;
  going.set(`${user.id}|${key}`, p); // watching on with a connection adds to this one
  keep(p);
}

/* ---------- The card ---------- */

const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const hours = (sec) => Math.round(sec / 360) / 10;

/** The last 7 or 30 days with a bar a day, or 12 months with a bar a month. Days are the server's (TZ), today included. */
export async function summary(daysIn) {
  const days = RANGES.has(Number(daysIn)) ? Number(daysIn) : 7;
  const monthly = days === 365;
  const now = new Date();
  const bars = [];
  for (let i = (monthly ? 12 : days) - 1; i >= 0; i--) {
    const d = monthly ? new Date(now.getFullYear(), now.getMonth() - i, 1) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    bars.push({ day: dayOf(d), plays: 0, sec: 0, from: d.getTime() });
  }
  const plays = all().filter((p) => p.at >= bars[0].from);
  const [movies, shows] = await Promise.all([library.allMovies().catch(() => []), library.allShows().catch(() => [])]);
  const people = new Map();
  const titles = new Map();
  const into = (map, key, first, p) => {
    const x = map.get(key) || { ...first(), plays: 0, sec: 0 };
    x.plays++;
    x.sec += p.sec;
    map.set(key, x);
  };
  const where = (p) => {
    const movie = p.key.startsWith('movie:');
    const it = movie ? movies.find((x) => x.id === Number(p.key.slice(6))) : shows.find((x) => x.id === p.show);
    return { kind: movie ? 'movie' : 'show', title: p.title || 'Something', year: movie ? p.year || null : null, poster: it ? it.poster : null, link: it ? `#/${movie ? 'movie' : 'show'}/${it.id}` : null };
  };
  const who = (p) => {
    const u = auth.userById(p.u);
    return { name: u ? u.displayName : 'Someone', color: u ? u.color : null, avatar: auth.avatarOf(u), avatarBg: auth.avatarBgOf(u) };
  };
  for (const p of plays) {
    const bar = bars.findLast((b) => b.from <= p.at);
    bar.plays++;
    bar.sec += p.sec;
    into(people, p.u, () => who(p), p);
    if (p.title) into(titles, p.key.startsWith('movie:') ? p.key : `show:${p.show}`, () => where(p), p);
  }
  const ranked = (list) => list.sort((a, b) => b.plays - a.plays || b.sec - a.sec).map(({ sec, ...x }) => ({ ...x, hours: hours(sec) }));
  const top = ranked([...titles.values()]);
  return {
    days,
    plays: plays.length,
    hours: hours(plays.reduce((a, p) => a + p.sec, 0)),
    bars: bars.map((b) => ({ day: b.day, plays: b.plays, hours: hours(b.sec) })),
    people: ranked([...people.values()]),
    shows: top.filter((x) => x.kind === 'show').slice(0, 3),
    movies: top.filter((x) => x.kind === 'movie').slice(0, 3),
    recent: [...plays].sort((a, b) => b.end - a.end).slice(0, 6).map((p) => ({ ...where(p), sub: p.sub || null, user: who(p).name, on: p.on || null, at: p.end, done: !!p.done })),
    ever: all().length > 0,
  };
}
