// Sign-in, people and sessions.
// Passwords: scrypt with a per-person salt. Sessions: a random token in an HttpOnly cookie;
// only its SHA-256 is stored, so a copy of the config file can't be used to sign in.
// Repeated wrong passwords lock that name (from that address) out for a while.

import { randomBytes, scrypt as scryptCb, createHash, randomInt } from 'node:crypto';
import { promisify } from 'node:util';
import * as store from './store.js';
import { safeEqual, UpstreamError } from './util.js';

const scrypt = promisify(scryptCb);
const COOKIE = 'sb_session';
const SESSION_DAYS = 30;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
export const MIN_PASSWORD = 10;
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,31}$/;
const COLORS = ['#00e5ff', '#ffc230', '#ff4fd8', '#00ff9d', '#a78bfa', '#ff7849'];

/* ---------- Passwords ---------- */

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function checkPassword(pw, stored) {
  const [kind, salt, key] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  return safeEqual(got.toString('base64'), key);
}

function validPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) throw new UpstreamError(`Passwords need at least ${MIN_PASSWORD} characters`, 400);
  if (pw.length > 200) throw new UpstreamError('That password is too long', 400);
}

function validName(name) {
  if (typeof name !== 'string' || !NAME.test(name)) throw new UpstreamError('Usernames are 2–32 letters, numbers, dots, dashes or underscores', 400);
}

/* ---------- First run ---------- */

// Until the first admin exists, creating one needs a code printed to the container's log,
// so someone else on your network can't claim a fresh install before you do.
export function setupCode() {
  const db = store.get();
  if (db.users.length) return null;
  if (!db.setupCode) {
    db.setupCode = String(randomInt(0, 1e8)).padStart(8, '0');
    store.saveNow();
  }
  return db.setupCode;
}

export const needsSetup = () => store.get().users.length === 0;

// Wrong setup codes: 5 from one address locks it out for 15 minutes, and every 20 wrong codes
// (from anywhere) swap in a fresh code, printed to the log, so the 8 digits can't be guessed in bulk.
const setupFails = new Map(); // ip → { count, until }
let setupWrong = 0;

export async function createFirstAdmin({ code, username, password, displayName }, ip = '') {
  const db = store.get();
  if (db.users.length) throw new UpstreamError('SignalBox is already set up', 409);
  const f = setupFails.get(ip);
  if (f && f.until > Date.now()) throw new UpstreamError('Too many wrong setup codes. Wait 15 minutes, then try again.', 429);
  if (!db.setupCode || !safeEqual(String(code || '').replace(/\s/g, ''), db.setupCode)) {
    const count = (f && !f.until ? f.count : 0) + 1; // a finished lockout starts the count over
    setupFails.set(ip, { count, until: count >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0 });
    if (setupFails.size > 5000) setupFails.clear();
    if (++setupWrong % 20 === 0) {
      db.setupCode = null;
      const fresh = setupCode();
      console.log(`[signalbox] too many wrong setup codes, so there's a new one: ${fresh.slice(0, 4)} ${fresh.slice(4)}`);
    }
    throw new UpstreamError('That setup code doesn\'t match the one in the container log', 403);
  }
  validName(username);
  validPassword(password);
  const user = await newUser({ username, password, displayName, role: 'admin' });
  db.setupCode = null;
  store.saveNow();
  return user;
}

/* ---------- People ---------- */

// Names are shown to everyone, so: no line breaks, no invisible or text-reversing characters, single spaces.
// (The two joiners that emoji like 👩‍🚀 and some languages need stay, but don't count as something you can see.)
const MAX_NAME = 40;
const cleanName = (s) => String(s ?? '').normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').replace(/(?![\u200c\u200d])[\p{Cf}\p{Co}\p{Cs}]/gu, '').replace(/ +/g, ' ').trim();
const cutName = (s) => [...s].slice(0, MAX_NAME).join('').trim();
const nameKey = (s) => String(s || '').normalize('NFKC').replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\s]/gu, '').toLowerCase();

/** The names Plex, Jellyfin, Pulsarr and Seerr accounts are matched to this person by: their username and the name an
 *  admin gave them. Never one they picked themselves, or calling yourself "Dad" would show you Dad's watchlist. */
export function matchNames(who) {
  const u = userById(who.id) || who; // the signed-in person's copy doesn't carry matchName
  return [u.username, u.matchName || u.displayName].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
}

/** Whether they can change their own name: not when an admin locked it, and not on a public demo's shared account. */
export const canRename = (u) => !!u && !isLocked(u) && !(u.nameLocked && u.role !== 'admin');

/** Someone changing their own name. Their username, which they sign in with, stays the same. */
export function setOwnName(actor, name) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (isLocked(u)) throw new UpstreamError('This is a shared demo account, so its name can\'t be changed', 403);
  if (!canRename(u)) throw new UpstreamError('An admin set your name, so only an admin can change it', 403);
  const next = typeof name === 'string' ? cleanName(name) : '';
  const key = nameKey(next);
  if (!key) throw new UpstreamError('Type a name', 400);
  if ([...next].length > MAX_NAME) throw new UpstreamError(`Names can be up to ${MAX_NAME} characters`, 400);
  // Nobody can pass themselves off as someone else here
  if (store.get().users.some((x) => x.id !== u.id && [x.displayName, x.username, x.matchName].some((n) => n && nameKey(n) === key))) throw new UpstreamError('Someone else here goes by that name', 409);
  if (next !== u.displayName) {
    if (!u.matchName) u.matchName = u.displayName;
    u.displayName = next;
    store.saveNow();
  }
  return { displayName: u.displayName };
}

async function newUser({ username, password, displayName, role, autoApprove = false }) {
  const db = store.get();
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) throw new UpstreamError('Someone already has that username', 409);
  const user = {
    id: store.nextId(),
    username,
    displayName: cutName(cleanName(displayName)) || username,
    role: role === 'admin' ? 'admin' : 'member',
    pass: await hashPassword(password),
    autoApprove: !!autoApprove,
    color: COLORS[db.users.length % COLORS.length],
    createdAt: Date.now(),
  };
  db.users.push(user);
  store.saveNow();
  return user;
}

export const publicUser = (u) => u && ({
  id: u.id, username: u.username, displayName: u.displayName, role: u.role, autoApprove: !!u.autoApprove, color: u.color, avatar: avatarOf(u), avatarBg: avatarBgOf(u), createdAt: u.createdAt,
  links: { plex: (u.links && u.links.plex) || 'auto', jellyfin: (u.links && u.links.jellyfin) || 'auto' },
  limit: u.role !== 'admin' && LIMIT_NAMES.includes(u.limit) ? u.limit : null, hasPin: !!u.pinHash,
  nameLocked: !!u.nameLocked, canRename: canRename(u),
});

/* ---------- Kids' limits and profile PINs ---------- */

// The rating limits an admin can put on a member (what each allows is in library.js)
export const LIMIT_NAMES = ['little', 'kids', 'teens'];
const PIN = /^\d{4}$/;

/** A 4-digit PIN guards picking this profile on a shared TV. '' takes it off. */
async function setPin(u, pin) {
  if (pin === '' || pin === null) { delete u.pinHash; forgetProfileKeys(u.id); return; }
  if (typeof pin !== 'string' || !PIN.test(pin)) throw new UpstreamError('A PIN is 4 numbers', 400);
  u.pinHash = await hashPassword(pin);
  forgetProfileKeys(u.id);
}
/** A new PIN (or none) means shared TVs have to ask for it again. */
function forgetProfileKeys(userId) {
  for (const t of store.get().tvs || []) if (t.profileKeys) delete t.profileKeys[userId];
}

export async function setOwnPin(actor, body) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (u.pinHash && body.pin !== undefined) {
    // Changing or removing a PIN that's set needs the password, so a kid on a signed-in laptop can't
    if (!(await checkPassword(String(body.password || ''), u.pass))) throw new UpstreamError('That password isn\'t right', 403);
  }
  await setPin(u, body.pin);
  store.saveNow();
  return { hasPin: !!u.pinHash };
}

// Wrong PINs: 5 on one TV locks that TV out of PIN profiles for 5 minutes
const pinFails = new Map();
export async function checkPin(userId, pin, where) {
  const u = userById(userId);
  if (!u) throw new UpstreamError('No one with that id', 404);
  if (!u.pinHash) return true;
  const f = pinFails.get(where) || { n: 0, at: 0 };
  if (f.n >= 5 && Date.now() - f.at < 5 * 60000) throw new UpstreamError('Too many wrong PINs. Try again in a few minutes.', 429);
  const ok = typeof pin === 'string' && PIN.test(pin) && await checkPassword(pin, u.pinHash);
  if (ok) pinFails.delete(where); else pinFails.set(where, { n: (Date.now() - f.at < 5 * 60000 ? f.n : 0) + 1, at: Date.now() });
  return ok;
}

export const userById = (id) => store.get().users.find((u) => u.id === id) || null;
export const listUsers = () => store.get().users.map(publicUser);

export async function addMember(body) {
  validName(body.username);
  validPassword(body.password);
  const u = await newUser({ username: body.username, password: body.password, displayName: body.displayName, role: body.role === 'admin' ? 'admin' : 'member', autoApprove: body.autoApprove });
  return publicUser(u);
}

export async function updateUser(actor, id, body) {
  const db = store.get();
  const u = db.users.find((x) => x.id === id);
  if (!u) throw new UpstreamError('No one with that id', 404);
  if (body.displayName !== undefined) {
    const next = cutName(cleanName(body.displayName)) || u.username;
    // A name from an admin is one to match accounts by again (see matchNames)
    if (next !== u.displayName) { u.displayName = next; delete u.matchName; }
  }
  if (body.nameLocked !== undefined) { if (body.nameLocked === true) u.nameLocked = true; else delete u.nameLocked; }
  if (body.autoApprove !== undefined) u.autoApprove = !!body.autoApprove;
  // Kids' limit (members only) and the PIN for their profile on shared TVs (an admin can set or clear anyone's)
  if (body.limit !== undefined) {
    if (body.limit === null || body.limit === '') delete u.limit;
    else if (!LIMIT_NAMES.includes(body.limit)) throw new UpstreamError('That limit isn\'t one of the choices', 400);
    else u.limit = body.limit;
  }
  if (body.pin !== undefined) await setPin(u, body.pin);
  // Which Plex / Jellyfin watchlist shows on their Watchlist (checked by synced.cleanLinks first)
  if (body.links && typeof body.links === 'object') u.links = { ...(u.links || {}), ...body.links };
  if (body.role !== undefined) {
    const role = body.role === 'admin' ? 'admin' : 'member';
    if (u.role === 'admin' && role !== 'admin' && db.users.filter((x) => x.role === 'admin').length === 1) throw new UpstreamError('SignalBox needs at least one admin', 400);
    u.role = role;
  }
  if (body.password !== undefined) {
    validPassword(body.password);
    u.pass = await hashPassword(body.password);
    endSessionsFor(u.id, actor.id === u.id ? actor.sessionHash : null);
  }
  store.saveNow();
  return publicUser(u);
}

export function removeUser(actor, id) {
  const db = store.get();
  const u = db.users.find((x) => x.id === id);
  if (!u) throw new UpstreamError('No one with that id', 404);
  if (u.id === actor.id) throw new UpstreamError('You can\'t remove yourself', 400);
  if (u.role === 'admin' && db.users.filter((x) => x.role === 'admin').length === 1) throw new UpstreamError('SignalBox needs at least one admin', 400);
  db.users = db.users.filter((x) => x.id !== id);
  endSessionsFor(id);
  store.saveNow();
}

/* ---------- Their own dashboard ---------- */

// Cards are named by short keys the web page gives them ("playing", "my-list", "servers").
// The server only checks the shape; a key for a card that isn't on the page is simply ignored there.
const CARD_KEY = /^[a-z0-9-]{1,40}$/;

export function dashboardOf(id) {
  const d = (userById(id) || {}).dashboard || {};
  return { order: d.order || [], hidden: d.hidden || [], cards: d.cards || {}, guide: d.guide === 'hidden' ? 'hidden' : 'open' };
}

const CARD_SIZES = new Set(['third', 'half', 'wide', 'full']);
/** Per card: { size: 'half', off: ['cameras'] }: how wide it is, and the parts of it this person turned off. */
function cardChoices(v) {
  const bad = () => new UpstreamError('That layout doesn\'t look right', 400);
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > 100) throw bad();
  const out = {};
  for (const [key, c] of Object.entries(v)) {
    if (!CARD_KEY.test(key) || !c || typeof c !== 'object') throw bad();
    const one = {};
    if (c.size !== undefined) { if (!CARD_SIZES.has(c.size)) throw bad(); one.size = c.size; }
    if (c.off !== undefined) {
      if (!Array.isArray(c.off) || c.off.length > 20 || !c.off.every((k) => typeof k === 'string' && CARD_KEY.test(k))) throw bad();
      if (c.off.length) one.off = [...new Set(c.off)];
    }
    if (one.size || one.off) out[key] = one;
  }
  return out;
}

/** Save the card order, the hidden cards, each card's size and parts, and whether the getting-started guide is put away. */
export function setDashboard(actor, body) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  const keys = (v) => {
    if (!Array.isArray(v) || v.length > 100 || !v.every((k) => typeof k === 'string' && CARD_KEY.test(k))) throw new UpstreamError('That layout doesn\'t look right', 400);
    return [...new Set(v)];
  };
  const d = { ...(u.dashboard || {}) };
  if (body.reset === true) { delete d.order; delete d.hidden; delete d.cards; }
  if (body.order !== undefined) d.order = keys(body.order);
  if (body.hidden !== undefined) d.hidden = keys(body.hidden);
  if (body.cards !== undefined) d.cards = cardChoices(body.cards);
  if (body.guide !== undefined) {
    if (body.guide !== 'open' && body.guide !== 'hidden') throw new UpstreamError('That layout doesn\'t look right', 400);
    d.guide = body.guide;
  }
  u.dashboard = d;
  store.save();
  return dashboardOf(u.id);
}

/* ---------- Their colour theme (web and TV both follow it) ---------- */

export const THEMES = ['cyan', 'amber', 'green', 'violet', 'pink'];

export function themeOf(id) {
  const t = (userById(id) || {}).theme;
  return THEMES.includes(t) ? t : 'cyan';
}

export function setTheme(actor, theme) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (!THEMES.includes(theme)) throw new UpstreamError('That theme isn\'t one of the choices', 400);
  u.theme = theme;
  store.save();
  return { theme };
}

/* ---------- The buttons along the bottom of the screen on their phone ---------- */

// Pages by name, not address, so Photos stays put when someone switches between photo folders and Immich
export const BAR_PAGES = ['home', 'library', 'music', 'photos', 'watchlist', 'requests', 'offline', 'books', 'account', 'downloads', 'settings'];

/** Their buttons, left to right. Empty means automatic: the web page picks them. */
export const barOf = (id) => ((userById(id) || {}).bar || []).filter((k) => BAR_PAGES.includes(k));

export function setBar(actor, bar) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (!Array.isArray(bar) || bar.length > BAR_PAGES.length || !bar.every((k) => BAR_PAGES.includes(k))) throw new UpstreamError('Those buttons don\'t look right', 400);
  if (bar.length) u.bar = [...new Set(bar)]; else delete u.bar;
  store.save();
  return { bar: barOf(u.id) };
}

/* ---------- How they like playback: skipping intros and credits, playing the next episode ---------- */

const SKIPS = ['button', 'auto', 'off'];
const ASK_AFTER = [0, 2, 3, 4, 5, 8];

export function playPrefsOf(id) {
  const p = (userById(id) || {}).play || {};
  return {
    skipIntro: SKIPS.includes(p.skipIntro) ? p.skipIntro : 'button', // show a Skip intro button, skip by itself, or neither
    skipCredits: SKIPS.includes(p.skipCredits) ? p.skipCredits : 'button',
    autoplay: p.autoplay !== false, // the next episode starts after a short countdown
    askAfter: ASK_AFTER.includes(p.askAfter) ? p.askAfter : 3, // "Are you still watching?" after this many episodes in a row with no button pressed (0 = never)
    previews: p.previews !== false, // a muted trailer starts behind a movie or show page after a few seconds
  };
}

export function setPlayPrefs(actor, body) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  const cur = playPrefsOf(u.id);
  const next = { ...cur };
  if (body.skipIntro !== undefined) { if (!SKIPS.includes(body.skipIntro)) throw new UpstreamError('That isn\'t one of the choices', 400); next.skipIntro = body.skipIntro; }
  if (body.skipCredits !== undefined) { if (!SKIPS.includes(body.skipCredits)) throw new UpstreamError('That isn\'t one of the choices', 400); next.skipCredits = body.skipCredits; }
  if (body.autoplay !== undefined) next.autoplay = !!body.autoplay;
  if (body.previews !== undefined) next.previews = !!body.previews;
  if (body.askAfter !== undefined) { const n = Number(body.askAfter); if (!ASK_AFTER.includes(n)) throw new UpstreamError('That isn\'t one of the choices', 400); next.askAfter = n; }
  u.play = next;
  store.save();
  return next;
}

/* ---------- Profile pictures: one of SignalBox's own (public/avatars/<id>.svg and .png) ---------- */

export const AVATARS = ['robot', 'ghost', 'cat', 'bear', 'fox', 'owl', 'alien', 'rocket', 'planet', 'star', 'bolt', 'headphones', 'popcorn', 'gamepad', 'crown', 'leaf'];
// 'wave' (the SignalBox logo, 0.56.0-0.56.1) became headphones in 0.56.2
const avatarId = (id) => (id === 'wave' ? 'headphones' : id);
export const avatarOf = (u) => (u && AVATARS.includes(avatarId(u.avatar)) ? avatarId(u.avatar) : null);
/** Whether to ask for a picture (on a TV's first run, or once more for people who had their TV set up before pictures) */
export const needsAvatar = (id) => { const u = userById(id); return !!u && !avatarOf(u) && !u.avatarSkipped; };

/** Colours for behind the picture (or behind their letter). The clients keep the same list; none = the picture's own colour */
export const AVATAR_BGS = ['cyan', 'blue', 'violet', 'pink', 'red', 'orange', 'amber', 'lime', 'green', 'teal', 'brown', 'slate'];
export const avatarBgOf = (u) => (u && AVATAR_BGS.includes(u.avatarBg) ? u.avatarBg : null);

/** Pick a picture and/or the colour behind it. avatar '' = just their first letter (and the TV stops asking); undefined = keep it.
 *  bg '' = the picture's own colour; undefined = keep it. */
export function setAvatar(actor, avatar, bg) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (avatar !== undefined && avatar !== '' && avatar !== null && !AVATARS.includes(avatar)) throw new UpstreamError('That picture isn\'t one of the choices', 400);
  if (bg !== undefined && bg !== '' && bg !== null && !AVATAR_BGS.includes(bg)) throw new UpstreamError('That colour isn\'t one of the choices', 400);
  if (avatar === '' || avatar === null) { delete u.avatar; u.avatarSkipped = Date.now(); } else if (avatar !== undefined) u.avatar = avatar;
  if (bg === '' || bg === null) delete u.avatarBg; else if (bg !== undefined) u.avatarBg = bg;
  store.save();
  return { avatar: avatarOf(u), avatarBg: avatarBgOf(u) };
}

/* ---------- The TV apps' first-run questions (colour, subtitles), asked once per person ---------- */

export const needsTvWelcome = (id) => { const u = userById(id); return !!u && !u.tvWelcomed; };

export function tvWelcomed(actor) {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (!u.tvWelcomed) { u.tvWelcomed = Date.now(); store.save(); }
  return { welcome: false };
}

// Accounts whose password nobody may change, like a public demo's shared test account (SB_LOCKED_USERS=name1,name2)
const lockedNames = () => String(process.env.SB_LOCKED_USERS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
export const isLocked = (u) => !!u && lockedNames().includes(String(u.username).toLowerCase());

export async function changeOwnPassword(actor, { current, password }) {
  const u = userById(actor.id);
  if (isLocked(u)) throw new UpstreamError('This is a shared demo account, so its password can\'t be changed', 403);
  if (!(await checkPassword(String(current || ''), u.pass))) throw new UpstreamError('Your current password isn\'t right', 403);
  validPassword(password);
  u.pass = await hashPassword(password);
  endSessionsFor(u.id, actor.sessionHash);
  store.saveNow();
}

/* ---------- Sign in / out ---------- */

const fails = new Map(); // "name|ip" → { count, until }
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** Checks a username and password (with the same lockout as the sign-in page). Returns the person. */
export async function verify({ username, password }, ip) {
  const name = String(username || '').trim().toLowerCase();
  const key = `${name}|${ip}`;
  const f = fails.get(key);
  if (f && f.until > Date.now()) {
    const mins = Math.ceil((f.until - Date.now()) / 60000);
    throw new UpstreamError(`Too many wrong tries. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`, 429);
  }
  const u = store.get().users.find((x) => x.username.toLowerCase() === name);
  // Check a password even for unknown names, so the answer takes the same time either way
  const ok = await checkPassword(String(password || ''), u ? u.pass : 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
  if (!u || !ok) {
    const expired = f && f.until && f.until <= Date.now(); // a finished lockout starts the count over
    const count = (f && !expired ? f.count : 0) + 1;
    fails.set(key, { count, until: count >= MAX_FAILS ? Date.now() + LOCK_MINUTES * 60000 : 0 });
    if (fails.size > 5000) pruneFails();
    throw new UpstreamError('That username and password don\'t match', 401);
  }
  fails.delete(key);
  return u;
}

export async function signIn({ username, password }, ip) {
  const u = await verify({ username, password }, ip);
  const token = randomBytes(32).toString('base64url');
  const db = store.get();
  db.sessions[sha(token)] = { userId: u.id, created: Date.now(), seen: Date.now() };
  pruneSessions();
  store.saveNow();
  return { token, user: publicUser(u) };
}

/** Is this session still signed in, as an admin? (A terminal stays open only while it is.) */
export function stillAdmin(hash, userId) {
  const s = store.get().sessions[hash];
  const u = s && s.userId === userId ? userById(userId) : null;
  return !!(u && u.role === 'admin');
}

export function signOut(hash) {
  const db = store.get();
  if (hash && db.sessions[hash]) { delete db.sessions[hash]; store.saveNow(); }
}

/** Someone trying thousands of made-up names mustn't grow this list forever. */
function pruneFails() {
  const now = Date.now();
  for (const [k, v] of fails) if (!v.until || v.until <= now) fails.delete(k);
  while (fails.size > 5000) fails.delete(fails.keys().next().value);
}

function endSessionsFor(userId, keep = null) {
  const db = store.get();
  for (const [h, s] of Object.entries(db.sessions)) if (s.userId === userId && h !== keep) delete db.sessions[h];
}

function pruneSessions() {
  const db = store.get();
  const cutoff = Date.now() - SESSION_DAYS * 86400000;
  for (const [h, s] of Object.entries(db.sessions)) if (s.seen < cutoff || !userById(s.userId)) delete db.sessions[h];
}

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return '';
}

/** The signed-in person for this request, or null. */
export function who(req) {
  const token = readCookie(req);
  if (!token || token.length > 100) return null;
  const hash = sha(token);
  const s = store.get().sessions[hash];
  if (!s) return null;
  if (s.seen < Date.now() - SESSION_DAYS * 86400000) { signOut(hash); return null; }
  const u = userById(s.userId);
  if (!u) return null;
  if (Date.now() - s.seen > 3600000) { s.seen = Date.now(); store.save(); }
  return { ...publicUser(u), sessionHash: hash };
}

export function cookie(token, secure) {
  const attrs = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${token ? SESSION_DAYS * 86400 : 0}`];
  if (secure) attrs.push('Secure');
  return attrs.join('; ');
}

// For tests
export const _resetLockouts = () => { fails.clear(); setupFails.clear(); setupWrong = 0; };
