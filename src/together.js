// Watch together: people in different houses play the same movie or episode in step.
//
// The server keeps one clock per room: where the video should be right now, and whether it's running. Every
// player asks for it, puts itself there, and says how it's doing. Pausing, playing and skipping on any screen
// moves the clock, and the clock stops while somebody's video is still loading, so nobody is left behind.
//
// Each player makes two kinds of calls:
//   sync  every 2 seconds, and at once when something happens: where it is, and what its person just did
//   wait  held open until something changes in the room, so a pause reaches the others straight away
//
// A Roku can't play a little faster or slower to catch up the way a browser can. So while one is watching, the
// clock follows the slowest Roku: browsers bend towards it, and a Roku that's ahead pauses for a moment.
//
// Rooms live in memory only. After a restart people carry on by themselves.

import { randomInt, randomBytes } from 'node:crypto';
import * as store from './store.js';
import * as library from './library.js';
import * as push from './push.js';
import { avatarBgOf, avatarOf, isLocked, publicUser, userById } from './auth.js';
import { num, UpstreamError } from './util.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const LEAD = 800; // everyone starts this long after "play" was decided, so the news gets there first
const GONE = 15000; // nothing heard from a screen for this long: it left
const PATIENCE = 25000; // the most everyone waits for one person's video to load
const PATIENCE_NEXT = 45000; // a new episode may have to be converted first
const EMPTY = 15 * 60000; // an empty room is kept this long, for whoever comes back
const LONGEST = 12 * 3600e3;
const INVITED = 3 * 3600e3; // an invitation shows for this long
const MAX_ROOMS = 50;
const MAX_PEOPLE = 12;

const rooms = new Map(); // code → room
let ticker = null;

const clean = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const pretty = (code) => `${code.slice(0, 3)}-${code.slice(3)}`;
const keyOf = (kind, id) => `${kind}:${id}`;

/** Where the video should be, in seconds */
function clock(r, now = Date.now()) {
  const at = r.running ? r.pos + Math.max(0, now - r.since) / 1000 : r.pos;
  return r.dur ? Math.min(at, r.dur) : at;
}

function changed(r) {
  r.rev++;
  for (const wake of r.waiters.splice(0)) wake();
}
function say(r, m, text) {
  r.note = { n: (r.note ? r.note.n : 0) + 1, by: m ? m.id : '', text };
}
const nameOf = (uid) => { const u = userById(uid); return u ? u.displayName : 'Someone'; };
const stamp = (s) => { const x = Math.max(0, Math.floor(s)); const h = Math.floor(x / 3600); const p = (n) => String(n).padStart(2, '0'); return h ? `${h}:${p(Math.floor(x / 60) % 60)}:${p(x % 60)}` : `${Math.floor(x / 60)}:${p(x % 60)}`; };

/** Everybody has to load (a new place, or a new episode) before it goes on */
function reload(r, now, patience = PATIENCE) {
  r.cue++;
  for (const m of r.members.values()) { m.ok = false; m.fresh = false; m.until = now + patience; }
}
const holds = (m, now) => !m.ok && !m.fresh && m.state !== 'away' && now < m.until;

/** Starts or stops the clock to match who's ready. Says so to everyone when that changed something. */
function settle(r, now = Date.now(), lead = LEAD) {
  const list = [...r.members.values()];
  const held = list.filter((m) => holds(m, now));
  const run = !r.paused && list.length > 0 && !held.length;
  if (run && !r.running) { r.running = true; r.since = now + lead; changed(r); } else if (!run && r.running) { r.pos = clock(r, now); r.running = false; changed(r); }
  const who = r.paused ? '' : held.map((m) => m.id).join();
  if (who !== r.held) { r.held = who; changed(r); }
}

function leave(r, m, now = Date.now(), quiet = false) {
  if (!r.members.delete(m.id)) return;
  if (!r.members.size) { r.pos = clock(r, now); r.running = false; r.paused = true; r.empty = now; }
  if (!quiet) say(r, m, `${m.name} left`);
  changed(r);
  settle(r, now);
}

/** Twice a second while there are rooms: people who vanished, waits that took too long, rooms nobody uses */
export function tick(now = Date.now()) {
  for (const r of rooms.values()) {
    for (const m of [...r.members.values()]) if (now - m.seen > GONE || !userById(m.uid)) leave(r, m, now);
    if ((!r.members.size && now - r.empty > EMPTY) || now - r.at > LONGEST) { rooms.delete(r.code); changed(r); continue; }
    settle(r, now);
  }
  if (!rooms.size && ticker) { clearInterval(ticker); ticker = null; }
}

/** What a player needs to know. `age`: how long the clock has been running, in ms (below 0: it starts in that long). */
function view(r, me, now = Date.now()) {
  const held = r.held ? r.held.split(',') : [];
  return {
    code: pretty(r.code), rev: r.rev, cue: r.cue, me,
    kind: r.kind, id: r.item, key: keyOf(r.kind, r.item),
    paused: r.paused, running: r.running, started: r.started, pos: Math.round(r.pos * 1000) / 1000,
    now, since: r.running ? r.since : null, age: r.running ? now - r.since : 0,
    waiting: held.filter((x) => x !== me).map((x) => (r.members.get(x) || {}).name).filter(Boolean), heldByMe: held.includes(me),
    note: r.note && r.note.by !== me ? { n: r.note.n, text: r.note.text } : null,
    people: [...r.members.values()].map((m) => {
      const u = userById(m.uid);
      return { id: m.id, uid: m.uid, name: m.name, on: m.on, me: m.id === me, color: u ? u.color : null, avatar: avatarOf(u), avatarBg: avatarBgOf(u), state: !m.ok && m.state !== 'away' ? 'loading' : m.state };
    }),
    // Asked, and not here yet
    invited: [...r.invited.keys()].filter((uid) => ![...r.members.values()].some((m) => m.uid === uid)).map((uid) => ({ uid, name: nameOf(uid) })),
  };
}

function roomFor(code) {
  const r = rooms.get(clean(code));
  if (!r) throw new UpstreamError('That watch together has ended, or the code isn\'t right', 404);
  return r;
}
function memberOf(user, code, id) {
  const r = roomFor(code);
  const m = r.members.get(String(id || ''));
  if (!m || m.uid !== user.id) throw new UpstreamError('You\'re not in this one anymore', 409);
  return { r, m };
}

/** What's playing in a room, in words */
async function describe(user, kind, id) {
  if (kind === 'movie') { const m = await library.movie(user, id); return { title: m.title, detail: m.year ? String(m.year) : '', poster: m.poster, fanart: m.fanart || null, file: !!m.file }; }
  const e = await library.episode(user, id);
  return { title: e.show, detail: `S${e.season} · E${e.number} · ${e.title}`, poster: e.poster, fanart: e.fanart || null, file: true };
}
async function check(user, kind, id) {
  if (!['movie', 'episode'].includes(kind) || !/^\d{1,10}$/.test(String(id))) throw new UpstreamError('Pick a movie or an episode', 400);
  await library.guard(user, kind, id);
  const d = await describe(user, kind, id);
  if (!d.file) throw new UpstreamError('There\'s no file for this one yet', 409);
  return d;
}

/* ---------- Who can be asked ---------- */

/** People you can ask by name: an admin can ask anyone. Members see the admins, and whoever they've watched with
 *  before, so nobody gets a list of who else has an account here. Everyone else gets in with the link or code. */
export function friends(user) {
  const me = userById(user.id);
  if (!me || isLocked(me)) return [];
  const met = new Set(me.watchedWith || []);
  return store.get().users.filter((u) => u.id !== me.id && !isLocked(u) && (me.role === 'admin' || u.role === 'admin' || met.has(u.id)))
    .map((u) => ({ id: u.id, name: u.displayName, color: u.color, avatar: avatarOf(u), avatarBg: avatarBgOf(u) }));
}
function remember(a, b) {
  for (const [x, y] of [[a, b], [b, a]]) {
    const u = userById(x);
    if (!u || (u.watchedWith || []).includes(y)) continue;
    u.watchedWith = [...(u.watchedWith || []).filter((i) => userById(i)), y].slice(-100);
    store.save();
  }
}

async function ask(r, user, uid) {
  const to = userById(Number(uid));
  if (!to || !friends(user).some((f) => f.id === to.id)) throw new UpstreamError('No one with that id', 404);
  try { await library.guard(publicUser(to), r.kind, r.item); } catch { throw new UpstreamError(`${to.displayName}'s profile can't play this one`, 403); }
  const last = r.invited.get(to.id);
  r.invited.set(to.id, Date.now());
  if (last && Date.now() - last < 60000) return; // one notification a minute is plenty
  const d = await describe(user, r.kind, r.item).catch(() => null);
  push.notify(to.id, 'together', {
    title: `${nameOf(user.id)} wants to watch with you`, body: d ? [d.title, r.kind === 'episode' ? d.detail : ''].filter(Boolean).join(' · ') : 'Tap to join in.',
    page: `#/together/${pretty(r.code)}`, tag: `together:${r.code}`, ttl: 3600,
  }).catch(() => {});
}

/* ---------- Making a room, joining and leaving ---------- */

export async function create(user, body) {
  const kind = String(body.kind || '');
  await check(user, kind, body.id);
  // Rooms this person made that nobody's in are only in the way now
  for (const x of rooms.values()) if (x.by === user.id && !x.members.size) rooms.delete(x.code);
  if (rooms.size >= MAX_ROOMS) throw new UpstreamError('Too many people are watching together right now', 429);
  let code;
  do code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''); while (rooms.has(code));
  const now = Date.now();
  const r = {
    code, by: user.id, at: now, kind, item: String(body.id), pos: Math.max(0, num(body.pos)), dur: 0,
    paused: true, running: false, since: 0, started: false, rev: 1, cue: 1, held: '', note: null, empty: now,
    members: new Map(), invited: new Map(), known: new Set([user.id]), waiters: [],
  };
  rooms.set(code, r);
  if (!ticker) { ticker = setInterval(tick, 500); ticker.unref(); }
  const failed = [];
  for (const uid of (Array.isArray(body.invite) ? body.invite : [body.invite]).filter((x) => x != null).slice(0, MAX_PEOPLE)) {
    try { await ask(r, user, uid); } catch (err) { failed.push(err.message); }
  }
  return { code: pretty(code), kind, id: r.item, failed };
}

/** `me`: the same screen coming back (a reload, or the next episode) keeps its place in the list */
export async function join(user, code, body, screen = '') {
  const r = roomFor(code);
  await library.guard(user, r.kind, r.item);
  const now = Date.now();
  const back = r.members.get(String(body.me || ''));
  let m = back && back.uid === user.id ? back : null;
  if (!m) {
    if (r.members.size >= MAX_PEOPLE) throw new UpstreamError('This one is full', 409);
    m = { id: randomBytes(9).toString('base64url'), uid: user.id, name: nameOf(user.id), on: String(screen || body.on || '').slice(0, 40), state: 'loading', pos: 0, ok: false };
    for (const x of r.members.values()) if (x.uid !== user.id) remember(x.uid, user.id);
    r.members.set(m.id, m);
    say(r, m, `${m.name} joined`);
  }
  r.known.add(user.id);
  m.loose = body.loose === true;
  m.seen = now;
  // Coming in while the others are already watching: they aren't stopped until this one is ready to go
  if (!m.ok) { m.fresh = r.running; m.until = now + PATIENCE_NEXT; }
  changed(r);
  settle(r, now);
  return view(r, m.id);
}

export async function invite(user, code, body) {
  const { r, m } = memberOf(user, code, body.me);
  await ask(r, user, body.id);
  changed(r);
  return view(r, m.id);
}

export function goodbye(user, code, body) {
  const r = rooms.get(clean(code));
  const m = r && r.members.get(String(body.me || ''));
  if (m && m.uid === user.id) leave(r, m);
  return { ok: true };
}

/** For the page a link opens. Whoever has the link was meant to have it, so from now on it's on their TV's Home too. */
export async function look(user, code) {
  const r = roomFor(code);
  await library.guard(user, r.kind, r.item);
  if (!r.invited.has(user.id) && !r.known.has(user.id)) r.invited.set(user.id, Date.now());
  const { file, ...d } = await describe(user, r.kind, r.item);
  return { code: pretty(r.code), kind: r.kind, id: r.item, ...d, by: nameOf(r.by), mine: r.by === user.id, people: [...r.members.values()].map((m) => m.name) };
}

/** What this person could join right now, and who they can ask */
export async function list(user, withFriends = true) {
  const out = [];
  const now = Date.now();
  for (const r of [...rooms.values()].reverse()) {
    const asked = r.invited.get(user.id);
    if (!r.known.has(user.id) && !(asked && now - asked < INVITED)) continue;
    // Their own, with nobody in it: that's one they closed, not one to go back to (unless others were asked and may come)
    if (!r.members.size && !(asked && now - r.at < EMPTY)) continue;
    try {
      const x = await look(user, r.code);
      const others = [...r.members.values()].filter((m) => m.uid !== user.id).map((m) => m.name);
      out.push({ ...x, who: others.length ? others.join(', ') : x.by, joined: r.known.has(user.id) });
    } catch { /* not for this profile, or it was deleted */ }
  }
  return { rooms: out.slice(0, 5), ...(withFriends ? { friends: friends(user) } : {}) };
}

/* ---------- While it plays ---------- */

/** Next episode. Everyone's countdown ends at about the same time, so only the first one counts. */
async function next(r, m, user, body, now) {
  if (String(body.from || '') !== keyOf(r.kind, r.item)) return;
  const kind = String(body.kind || 'episode');
  const was = r.item;
  await check(user, kind, body.id);
  if (r.item !== was) return;
  Object.assign(r, { kind, item: String(body.id), pos: 0, dur: 0, running: false, paused: false });
  reload(r, now, PATIENCE_NEXT);
  say(r, m, `${m.name} started the next one`);
  changed(r);
}

/**
 * body: me, key (what it's playing), cue (the last jump it knows of), pos, dur, state, and act when its person did something.
 * state: loading · ready (there, loaded and paused) · playing · stalled (ran out of video) · away (the phone was put away) · ended
 */
export async function sync(user, code, body) {
  const t0 = Date.now();
  const { r, m } = memberOf(user, code, body.me);
  const now = Date.now();
  m.seen = now;
  const same = String(body.key || '') === keyOf(r.kind, r.item);
  let pos = Math.max(0, num(body.pos));
  // A TV says when its position was true (by our clock), because its answer can be a while on the way
  if (body.heard && body.state === 'playing') pos += Math.max(0, Math.min(5000, now - num(body.heard) - num(body.later))) / 1000;
  const act = String(body.act || '');
  if (same && num(body.dur) > 0) r.dur = r.dur ? Math.min(r.dur, num(body.dur)) : num(body.dur);
  if (act === 'next') await next(r, m, user, body, now);
  else if (same && act === 'pause' && !r.paused) {
    r.pos = Math.abs(pos - clock(r, now)) < 10 ? pos : clock(r, now);
    r.running = false;
    r.paused = true;
    say(r, m, `${m.name} paused`);
    changed(r);
  } else if (same && act === 'play' && r.paused) {
    r.paused = false;
    r.started = true;
    for (const x of r.members.values()) if (!x.ok) { x.fresh = false; x.until = now + PATIENCE; }
    say(r, m, `${m.name} pressed play`);
    changed(r);
    // A Roku has already started by the time we hear about it
    if (m.loose && body.state === 'playing') { m.ok = true; if (Math.abs(pos - r.pos) < 10) r.pos = pos; settle(r, now, 0); }
  } else if (same && act === 'seek') {
    r.pos = Math.max(0, Math.min(num(body.to), r.dur ? r.dur - 1 : Infinity));
    r.running = false;
    reload(r, now);
    say(r, m, `${m.name} skipped to ${stamp(r.pos)}`);
    changed(r);
  }
  const heard = ['loading', 'ready', 'playing', 'stalled', 'away', 'ended'].includes(body.state) ? body.state : 'loading';
  if (same && num(body.cue) === r.cue && !act) report(r, m, heard, pos, now);
  settle(r, now);
  return { ...view(r, m.id), took: Date.now() - t0 };
}

function report(r, m, state, pos, now) {
  const shown = () => (!m.ok && m.state !== 'away' ? 'loading' : m.state);
  const before = shown();
  m.state = state;
  m.pos = pos;
  m.heard = now;
  if (state === 'away') { m.ok = false; } else if (state === 'ended') m.ok = true;
  else if (state === 'ready' || state === 'playing') {
    const behind = clock(r, now) - pos;
    if (!m.ok) {
      const newcomer = m.fresh;
      // A Roku stops near the place asked for, not on it, so everyone goes to where it stopped. With two of them, to the one behind.
      const other = [...r.members.values()].some((x) => x !== m && x.loose && x.ok);
      if (m.loose && !r.running && (behind > 0.4 || (Math.abs(behind) > 0.05 && !other)) && Math.abs(behind) < 12) { r.pos = pos; changed(r); }
      if (newcomer && m.loose && r.running) { // everyone starts again from where the Roku is
        r.running = false;
        r.pos = behind < 30 ? pos : clock(r, now);
      }
      if (r.running || m.loose || Math.abs(clock(r, now) - pos) < 0.7) { m.ok = true; m.fresh = false; }
    } else if (m.loose && r.running && state === 'playing' && now - r.since > 1500) follow(r, now);
  } else if (m.ok && r.running && !r.paused && state === 'stalled') {
    // Out of video: stop for everyone, where this one stopped, so nothing is missed
    const at = clock(r, now);
    r.pos = at - pos > 0 && at - pos < 10 ? pos : at;
    r.running = false;
    m.ok = false;
    m.until = now + PATIENCE;
    changed(r);
  } else if (state === 'loading' && m.ok && !r.running) { m.ok = false; m.until = now + PATIENCE; }
  // The list of people says who's ready, so tell the others. Once it's running only the ones who put it away matter.
  const after = shown();
  if (before !== after && (!r.running || after === 'away' || before === 'away')) changed(r);
}

/** The clock follows the Roku that's furthest behind */
function follow(r, now) {
  let least = Infinity;
  for (const m of r.members.values()) {
    if (!m.loose || !m.ok || m.state !== 'playing' ) continue;
    const age = now - m.heard;
    if (age < 6000) least = Math.min(least, m.pos + age / 1000 - clock(r, now));
  }
  if (Math.abs(least) > 0.15 && Math.abs(least) < 3) r.pos += least; // no rev: everyone gets it with their next check-in
  else if (least <= -3 && least > -30) { // far behind: everyone goes back to it
    r.pos = clock(r, now) + least;
    r.running = false;
    changed(r);
  }
}

/** Held open until something changes in the room, or for `hold` ms */
export function wait(user, code, q, hold = 10000) {
  const { r, m } = memberOf(user, code, q.get('me'));
  m.seen = Date.now();
  const t0 = Date.now();
  const answer = () => {
    if (!rooms.has(r.code)) throw new UpstreamError('That watch together has ended', 404);
    m.seen = r.members.has(m.id) ? Date.now() : m.seen;
    return { ...view(r, m.id), took: Date.now() - t0 };
  };
  if (Number(q.get('rev')) !== r.rev) return answer();
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(t); r.waiters = r.waiters.filter((x) => x !== done); try { resolve(answer()); } catch (err) { reject(err); } };
    const t = setTimeout(done, hold);
    r.waiters.push(done);
  });
}

export const _rooms = rooms; // tests
