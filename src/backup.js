// Backup and restore (Settings → Backup, and "Restore from a backup" on a new server's first page).
//
// A backup is everything in signalbox.json except who's signed in where: people, services with their keys,
// settings, requests, watch progress, watch stats, playlists and linked TVs. The rest of the config folder is made again by itself.
//
// The file is one line of JSON saying what it is, then the data: gzipped and encrypted (AES-256-GCM) with a key made
// from the admin's own password. They've just typed it to get this far, so it can't have a typo in it.
//
// A restore never edits the running server's memory, where dozens of modules remember things about the people and
// services that are about to go. It writes the new file, keeps the old one next to it (before-restore.json), and
// SignalBox starts over in place. If it can't start with the new file, the next start puts the old one back (settle).

import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip as gunzipCb, gzip as gzipCb } from 'node:zlib';
import * as auth from './auth.js';
import * as catalog from './services/catalog.js';
import * as store from './store.js';
import { UpstreamError } from './util.js';

const scrypt = promisify(scryptCb);
const gzip = promisify(gzipCb);
const gunzip = promisify(gunzipCb);

const FORMAT = 1;
const MAX_FILE = 32 * 1024 * 1024;
const MAX_DATA = 256 * 1024 * 1024; // unpacked
export const MAX_REQUEST = Math.ceil(MAX_FILE * 4 / 3) + 4096; // the file travels as base64 inside JSON
const TICKET_MS = 10 * 60000;

const bad = (message, status = 400, extra) => Object.assign(new UpstreamError(message, status), extra ? { extra } : {});
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// Someone may guess at a stolen file's password for as long as they like, so each guess is four times the work of a sign-in
const keyFor = (password, salt) => scrypt(String(password), salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

/* ---------- Making one ---------- */

const tickets = new Map(); // token → { user, name, body, at }

export function status(actor) {
  const last = (store.get().backup || {}).last || null;
  return { last, needCode: !!(auth.userById(actor.id) || {}).tfa, locked: auth.isLocked(actor) };
}

function notDemo(actor) {
  if (auth.isLocked(actor)) throw bad('This is a shared demo account, so it can\'t make or restore backups', 403);
}

/** The data that goes in the file. Sign-ins stay out: an old backup would otherwise let browsers back in that were signed
 *  out since. The phones that get notifications belong to a sign-in, and add themselves again after the next one. */
function snapshot() {
  const { sessions, setupCode, ...data } = structuredClone(store.get());
  for (const u of data.users) if (u.push) delete u.push.devices;
  return data;
}

export async function seal(data, { password, app, by, at = Date.now() }) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const head = Buffer.from(`${JSON.stringify({ signalbox: 'backup', format: FORMAT, app, at, by, salt: salt.toString('base64'), iv: iv.toString('base64') })}\n`);
  const c = createCipheriv('aes-256-gcm', await keyFor(password, salt), iv);
  c.setAAD(head);
  return Buffer.concat([head, c.update(await gzip(JSON.stringify(data))), c.final(), c.getAuthTag()]);
}

/** Makes a backup and gives back an address to download it from, good for this person for 10 minutes. */
export async function make(actor, body, ip, app) {
  notDemo(actor);
  await auth.confirmSelf(actor, body, ip);
  const at = Date.now();
  const file = await seal(snapshot(), { password: body.password, app, by: actor.username, at });
  if (file.length > MAX_FILE) throw bad('Your settings are too big for a backup here. Copy /config/signalbox.json out of the container instead.', 413);
  store.get().backup = { last: at };
  store.saveNow();
  for (const [k, t] of tickets) if (at - t.at > TICKET_MS || t.user === actor.id) tickets.delete(k);
  const token = randomBytes(16).toString('hex');
  const d = new Date(at);
  const name = `signalbox-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.sbbackup`;
  tickets.set(token, { user: actor.id, name, body: file, at });
  setTimeout(() => tickets.delete(token), TICKET_MS).unref();
  return { url: `/api/settings/backup/file/${token}`, name, bytes: file.length, at };
}

export function download(actor, token) {
  const t = tickets.get(token);
  if (!t || t.user !== actor.id || Date.now() - t.at > TICKET_MS) throw bad('That download has expired. Make a new backup.', 404);
  return t;
}

/* ---------- Reading one ---------- */

const newer = (a, b) => { // is a's x.y newer than b's?
  const [x, y] = [a, b].map((v) => String(v || '').split('.').map(Number));
  return x[0] > y[0] || (x[0] === y[0] && x[1] > y[1]);
};

/** Opens a backup, or a signalbox.json someone copied by hand. Returns { data, at, app, by }, or throws saying what's wrong with it. */
export async function open(file, password, app) {
  if (!file.length) throw bad('That file is empty');
  if (file.length > MAX_FILE) throw bad('That file is too big to be a SignalBox backup', 413);
  const nl = file.subarray(0, 2048).indexOf(10);
  let head = null;
  if (nl > 0) try { head = JSON.parse(file.subarray(0, nl).toString('utf8')); } catch { /* not one of ours */ }
  if (!head || head.signalbox !== 'backup') {
    let data;
    try { data = JSON.parse(file.toString('utf8')); } catch { throw bad('That isn\'t a SignalBox backup, or it was cut off'); }
    if (!isObj(data) || !Array.isArray(data.users)) throw bad('That isn\'t a SignalBox backup');
    return { data: checked(data), at: null, app: null, by: null };
  }
  const update = (v) => bad(`That backup was made by a newer SignalBox${v ? ` (${v})` : ''}. Update this server first, then restore it.`, 409);
  const from = /^\d+\.\d+\.\d+$/.test(head.app) ? head.app : '';
  if (head.format !== FORMAT) throw update(from);
  const salt = Buffer.from(String(head.salt), 'base64');
  const iv = Buffer.from(String(head.iv), 'base64');
  const body = file.subarray(nl + 1);
  if (salt.length !== 16 || iv.length !== 12 || body.length < 17) throw bad('That backup is damaged');
  if (!password) throw bad('Type the password for this backup');
  let packed;
  try {
    const d = createDecipheriv('aes-256-gcm', await keyFor(password, salt), iv, { authTagLength: 16 });
    d.setAAD(file.subarray(0, nl + 1));
    d.setAuthTag(body.subarray(-16));
    packed = Buffer.concat([d.update(body.subarray(0, -16)), d.final()]);
  } catch {
    throw bad('That password doesn\'t open this backup. It\'s the SignalBox password of whoever made it, from the day it was made. If you\'re sure it\'s right, the file is damaged.');
  }
  if (newer(from, app)) throw update(from);
  let data;
  try { data = JSON.parse((await gunzip(packed, { maxOutputLength: MAX_DATA })).toString('utf8')); } catch { throw bad('That backup is damaged'); }
  return { data: checked(data), at: Number(head.at) || null, app: from || null, by: String(head.by || '') || null };
}

const OBJECTS = ['services', 'requestSettings', 'playback', 'progress', 'trailers', 'watch', 'push', 'photos', 'cache', 'backup', 'years', 'ratings'];
const LISTS = ['requests', 'tvs', 'plays', 'added'];

/** Data SignalBox can start with and someone can sign in to, or an error. What an older version didn't have yet is fine:
 *  it's filled in the same way as after an update. */
function checked(raw) {
  const broken = (what) => bad(`That backup can't be used: ${what}`);
  if (!isObj(raw)) throw broken('it has no settings in it');
  if (raw.version !== undefined && !(raw.version <= store.VERSION)) throw bad('That backup was made by a newer SignalBox. Update this server first, then restore it.', 409);
  const { sessions, setupCode, ...data } = raw;
  for (const k of OBJECTS) if (data[k] == null) delete data[k]; else if (!isObj(data[k])) throw broken(`"${k}" is damaged`);
  for (const k of LISTS) if (data[k] == null) delete data[k]; else if (!Array.isArray(data[k]) || !data[k].every(isObj)) throw broken(`"${k}" is damaged`);
  if (!Object.values(data.services || {}).every((s) => s == null || isObj(s))) throw broken('"services" is damaged');
  if (!Array.isArray(data.users)) throw broken('there are no people in it');
  const ids = new Set();
  const names = new Set();
  for (const u of data.users) {
    if (!isObj(u) || !Number.isInteger(u.id) || typeof u.username !== 'string' || !u.username || typeof u.pass !== 'string') throw broken('the list of people is damaged');
    if (ids.has(u.id) || names.has(u.username.toLowerCase())) throw broken('the same person is in it twice');
    ids.add(u.id);
    names.add(u.username.toLowerCase());
    if (isObj(u.push)) delete u.push.devices;
  }
  if (!data.users.some((u) => u.role === 'admin' && /^scrypt\$[^$]+\$[^$]+$/.test(u.pass))) throw broken('it has no admin who could sign in');
  // New people and requests must never get a number that's taken
  const top = Math.max(...ids, ...(data.requests || []).map((r) => (Number.isInteger(r.id) ? r.id : 0)));
  data.nextId = Math.max(Number.isInteger(data.nextId) ? data.nextId : 1, top + 1);
  return data;
}

/** What's in it, for the page that asks "replace everything with this?" */
function contents(d) {
  const connected = catalog.CATALOG.filter((c) => (d.services || {})[c.id]).map((c) => c.name);
  return {
    people: d.users.length, admins: d.users.filter((u) => u.role === 'admin').map((u) => u.username),
    services: connected, requests: (d.requests || []).length, tvs: (d.tvs || []).length,
  };
}

function fileFrom(body) {
  if (typeof body.file !== 'string') throw bad('Pick a backup file');
  return Buffer.from(body.file, 'base64');
}

/* ---------- Restoring ---------- */

const BEFORE = join(store.configDir, 'before-restore.json');
const FILE = join(store.configDir, 'signalbox.json');
const STATE = join(store.configDir, 'restore-state');
let busy = false;

/** Between the swap and the fresh start, nothing should be answered from the old memory */
export const restarting = () => store.isFrozen();

export async function look(body, app) {
  const b = await open(fileFrom(body), body.filePassword, app);
  const db = store.get();
  return { at: b.at, app: b.app, by: b.by, has: contents(b.data), now: db.users.length ? contents(db) : null };
}

function swapIn(data) {
  store.saveNow();
  copyFileSync(FILE, BEFORE); // keeps the 600 permissions
  writeFileSync(STATE, 'new', { mode: 0o600 });
  try { store.replaceFile(data); } catch (err) {
    rmSync(STATE, { force: true });
    console.error(`[signalbox] restore failed: ${err.message}`);
    throw bad(`The backup couldn't be written (${err.code || 'error'}). Nothing was changed.`, 500);
  }
}

async function restoreFrom(body, app, confirm) {
  if (busy) throw bad('A restore is running already', 409);
  busy = true;
  try {
    const b = await open(fileFrom(body), body.filePassword, app);
    await confirm();
    swapIn(b.data);
    console.log(`[signalbox] restored a backup${b.at ? ` from ${new Date(b.at).toISOString().slice(0, 10)}` : ''}. The settings from before are in ${BEFORE}`);
  } finally { busy = false; }
  return { ok: true };
}

/** From Settings, by a signed-in admin, who types their password once more */
export function restore(actor, body, ip, app) {
  notDemo(actor);
  return restoreFrom(body, app, () => auth.confirmSelf(actor, body, ip));
}

/** On a new server, with the setup code from its log in place of an account */
export async function restoreFirst(body, ip, app) {
  auth.checkSetupCode(body.code, ip);
  // Checked again right before the swap: someone may have made the first account while the file was being opened
  return restoreFrom(body, app, async () => auth.checkSetupCode(body.code, ip));
}
export function lookFirst(body, ip, app) {
  auth.checkSetupCode(body.code, ip);
  return look(body, app);
}

/* ---------- Starting over, and the way back ---------- */

/** Starts SignalBox again in the same process, so it works without a Docker restart policy too. */
export function startOver() {
  if (typeof process.execve === 'function') {
    try { process.execve(process.execPath, [process.execPath, ...process.execArgv, ...process.argv.slice(1)], process.env); } catch (err) { console.error(`[signalbox] couldn't restart in place: ${err.message}`); }
  }
  console.log('[signalbox] stopping so the restored settings can load. If it doesn\'t come back by itself, start SignalBox again.');
  process.exit(0);
}

/** Before the settings are read. restore-state holds:
 *   new    a backup was just restored, and this is the first start with it
 *   tried  the start before this one didn't get as far as started(), so the restored file is no good: put the old one back
 *   undo   someone ran undo-restore.js */
export function settle() {
  let state;
  try { state = readFileSync(STATE, 'utf8').trim(); } catch { return; }
  if (state === 'new') { writeFileSync(STATE, 'tried', { mode: 0o600 }); return; }
  if ((state === 'tried' || state === 'undo') && existsSync(BEFORE)) {
    const aside = `${FILE}.swap`;
    renameSync(FILE, aside);
    renameSync(BEFORE, FILE);
    renameSync(aside, BEFORE); // so an undo can be undone
    console.log(state === 'undo' ? '[signalbox] the last restore was undone, as asked from the server' : '[signalbox] SignalBox couldn\'t start with the restored backup, so the settings from before it are back');
  }
  rmSync(STATE, { force: true });
}

/** Up and running, so the restored settings are fine */
export const started = () => rmSync(STATE, { force: true });
