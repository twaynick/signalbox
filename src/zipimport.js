// A zip that goes into a repo on the server: brought in from the page, or shared from a phone (an Apple
// Shortcut, or anything else that can send a file). It's kept for a day, and nothing happens to a repo
// until someone has seen what would change and pressed the button.
//
// - What's in a zip is never trusted: no paths that lead out of the repo, no links, nothing inside .git, and limits on
//   how much comes out. It's unpacked in a folder of its own, not in the repo.
// - Git works out what changes with an index of its own, next to the repo's, so just looking changes nothing.
//   The commit is made from that, and then brought into the folder the way a pull is, which stops if it would
//   overwrite something of yours.
// - The key for sharing can only drop off a zip. It can't read anything, commit or push.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createWriteStream, mkdirSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import * as auth from './auth.js';
import * as offline from './offline.js';
import * as push from './push.js';
import * as repos from './repos.js';
import * as store from './store.js';
import { UpstreamError } from './util.js';
import { openZip, ZipError } from './zip.js';

const PART = 4 * 1024 * 1024; // small parts get through a tunnel or proxy that limits how big a request is
const MAX_ZIP = 500 * 1024 * 1024;
const MAX_OUT = 1024 * 1024 * 1024; // unpacked
const MAX_ONE = 100 * 1024 * 1024; // GitHub takes no bigger files
const MAX_FILES = 50000;
const KEEP_MS = 24 * 3600e3;
const MAX_WAITING = 5; // for one person; a newer one takes the oldest one's place
const SHOW = 200;

const no = (text, status = 409) => new UpstreamError(text, status);
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const box = new Map(); // id -> { user, name, size, path, at, done, busy, plans }
const dir = () => join(store.configDir, 'cache', 'imports');

/* ---------- the zips ---------- */

function drop(id) { const z = box.get(id); box.delete(id); if (z) rmSync(z.path, { force: true }); }
/** Forgets zips from more than a day ago, and what a restart left behind */
export function sweep(now = Date.now()) {
  for (const [id, z] of box) if (!z.busy && now - z.at > (z.done ? KEEP_MS : 3600e3)) drop(id);
  let names = [];
  try { names = readdirSync(dir()); } catch { return; }
  const mine = new Set([...box.keys()].flatMap((id) => [`${id}.zip`, `${id}.out`]));
  for (const n of names) if (/^[0-9a-f]{32}\.(zip|out|index)$/.test(n) && !mine.has(n)) rmSync(join(dir(), n), { recursive: true, force: true });
}
function room(size) {
  const r = offline.makeRoom(offline.keepFree() + size);
  if (!r.ok) throw no(`Your server's disk doesn't have room for that. It has ${offline.gb(r.free)} free, and SignalBox keeps ${offline.gb(offline.keepFree())} of that free.`, 507);
}
// eslint-disable-next-line no-control-regex
const tidy = (v) => String(v || '').replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f"]/g, '_').trim().slice(-120);
function add(user, name, size) {
  sweep();
  const mine = [...box].filter(([, z]) => z.user === user.id && !z.busy).sort((a, b) => a[1].at - b[1].at);
  while (mine.length >= MAX_WAITING) drop(mine.shift()[0]);
  mkdirSync(dir(), { recursive: true, mode: 0o700 });
  const id = randomBytes(16).toString('hex');
  const path = join(dir(), `${id}.zip`);
  writeFileSync(path, '', { mode: 0o600 });
  box.set(id, { user: user.id, name, size, path, at: Date.now(), done: false, busy: false, plans: new Map() });
  return id;
}
function mine(user, id) {
  const z = box.get(String(id));
  if (!z || z.user !== user.id) throw no('That zip isn\'t here any more. Add it again.', 404);
  if (z.busy) throw no('SignalBox is still busy with that zip');
  return z;
}
const NONAME = 'Shared zip';
/** A Shortcut sends a file without its name. What's in it usually says what it is: a package.json, or the one folder. */
function nameFor(zip) {
  try {
    const { files, top } = contents(zip);
    const f = files.find((x) => x.path === 'package.json');
    let p = {};
    try { if (f) p = JSON.parse(zip.get(f.e.name).toString('utf8')) || {}; } catch { /* not one we can read */ }
    if (typeof p.name === 'string' && /^(@[\w.-]+\/)?[\w.-]{1,80}$/.test(p.name)) return `${p.name.replace(/^@.*\//, '')}${typeof p.version === 'string' && /^\d[\w.+-]{0,30}$/.test(p.version) ? ` ${p.version}` : ''}`;
    return top.slice(0, 80);
  } catch { return ''; } // choosing a repo says what's wrong with it
}
/** Opens it once, so what isn't a zip is turned away before it's kept */
function finish(id) {
  const z = box.get(id);
  let zip;
  try { zip = openZip(z.path, { max: 1024 * 1024, guess: true }); } catch (err) { drop(id); throw err instanceof ZipError ? no(err.message, 400) : err; }
  if (!z.name) z.name = nameFor(zip) || NONAME;
  zip.close();
  z.done = true;
  z.at = Date.now();
  return { id, name: z.name, size: z.size };
}

export function start(user, b) {
  const size = Number(b.size);
  if (!Number.isSafeInteger(size) || size <= 0) throw no('That file is empty', 400);
  if (size > MAX_ZIP) throw no('That zip is over 500 MB', 413);
  room(size);
  return { id: add(user, tidy(b.name), size), part: PART };
}
export async function part(req, user, id, at) {
  const z = mine(user, id);
  if (z.done) throw no('That zip is already here');
  const have = statSync(z.path).size;
  if (!Number.isSafeInteger(at) || at < 0 || at > have) throw no('That part doesn\'t follow the last one');
  const len = Number(req.headers['content-length']);
  if (!(len > 0)) throw no('That part is empty', 411);
  if (len > PART || at + len > z.size) { req.resume(); throw no('That part is too big', 413); }
  z.busy = true;
  try {
    truncateSync(z.path, at);
    await pipeline(req, createWriteStream(z.path, { flags: 'r+', start: at }));
  } catch (err) { throw new UpstreamError('That part didn\'t arrive in one piece', 400, err.message); } finally { z.busy = false; z.at = Date.now(); }
  if (at + len === z.size) return finish(id);
  return { have: at + len };
}
export function waiting(user) {
  sweep();
  return [...box].filter(([, z]) => z.user === user.id && z.done).sort((a, b) => b[1].at - a[1].at).map(([id, z]) => ({ id, name: z.name, size: z.size, at: z.at }));
}
export function forget(user, id) { mine(user, id); drop(String(id)); return { message: 'Threw the zip away' }; }

/* ---------- sharing from a phone ---------- */

const sha = (s) => createHash('sha256').update(s).digest('hex');
const person = (user) => { const u = auth.userById(user.id); if (!u || auth.isLocked(u)) throw no('This is a shared demo account, so it can\'t have a key', 403); return u; };
export const keyInfo = (user) => { const k = (auth.userById(user.id) || {}).zipKey; return k ? { at: k.at, used: k.used || 0 } : null; };
/** A new key, shown once. The one before stops working. */
export function newKey(user) {
  const key = `sbzip_${randomBytes(24).toString('base64url')}`;
  person(user).zipKey = { hash: sha(key), at: Date.now() };
  store.saveNow();
  return { key };
}
export function dropKey(user) { delete person(user).zipKey; store.saveNow(); return { message: 'That key doesn\'t work any more' }; }
function owner(req) {
  const m = /^Bearer (sbzip_[\w-]{32})$/.exec(String(req.headers.authorization || '').trim());
  if (!m) return null;
  const hash = Buffer.from(sha(m[1]));
  return store.get().users.find((u) => u.role === 'admin' && u.zipKey && timingSafeEqual(Buffer.from(u.zipKey.hash), hash)) || null;
}
let receiving = 0;
/** A whole zip in one request, from a phone's share menu. */
export async function receive(req, name) {
  const u = owner(req);
  if (!u) { req.resume(); throw no('That key doesn\'t work. Make a new one in SignalBox, under Import zip.', 401); }
  const said = Number(req.headers['content-length']) || 0;
  if (said > MAX_ZIP) { req.resume(); throw no('That zip is over 500 MB', 413); }
  if (receiving >= 2) { req.resume(); throw no('SignalBox is still busy with another zip. Try again in a minute.', 429); }
  receiving++;
  let id = '';
  try {
    room(said);
    id = add(u, tidy(name), said);
    const z = box.get(id);
    z.busy = true;
    let got = 0;
    await pipeline(req, async function* limit(from) { for await (const c of from) { got += c.length; if (got > MAX_ZIP) throw no('That zip is over 500 MB', 413); yield c; } }, createWriteStream(z.path));
    z.size = got;
    z.busy = false;
    if (!got) throw no('No file came with that. In the Shortcut, set Request Body to File and pick Shortcut Input.', 400);
    const done = finish(id);
    u.zipKey.used = Date.now();
    store.save();
    push.notify(u.id, 'zip', { title: 'Your zip is in SignalBox', body: 'Tap to pick a repo and see what changes.', page: `#/?zip=${id}`, tag: 'zip' }).catch(() => {});
    return done;
  } catch (err) {
    if (id) { const z = box.get(id); if (z) z.busy = false; drop(id); }
    if (err instanceof UpstreamError) throw err;
    throw new UpstreamError('The zip didn\'t arrive in one piece', 400, err.message);
  } finally { receiving--; }
}

/* ---------- what's in it ---------- */

const JUNK = /(^|\/)(__MACOSX(\/|$)|\.DS_Store$|\._[^/]*$|Thumbs\.db$|desktop\.ini$)/i;
/** The files that can go in a repo, by path, without the one folder everything's in (GitHub's own zips have that).
 *  Anything odd stops it: half of a zip is worse than none. */
export function contents(zip, topLevel = new Set()) {
  if (zip.locked) throw no('That zip has a password. Make one without it.', 400);
  if (zip.twice) throw no('That zip has the same file in it twice', 400);
  const files = [];
  let links = 0;
  let total = 0;
  let git = 0;
  const inGit = (bits) => bits.some((b) => /^\.git$/i.test(b));
  for (const e of zip.entries.values()) {
    const path = e.name.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
    if (JUNK.test(path)) continue;
    const bits = path.split('/');
    // eslint-disable-next-line no-control-regex
    if (path.startsWith('/') || /^[a-z]:/i.test(path) || /[\u0000-\u001f\u007f\ufffd]/.test(path) || path.length > 1000 || bits.some((b) => !b || b === '.' || b === '..' || b.length > 250)) throw no(`That zip has a file with a name that can't go in a repo: ${path.slice(0, 80)}`, 400);
    if (inGit(bits)) { git++; continue; }
    if ((e.mode & 0o170000) === 0o120000) { links++; continue; }
    if (e.size > MAX_ONE) throw no(`${path} is over 100 MB, and GitHub doesn't take files that big`, 413);
    total += e.size;
    files.push({ path, e, bits });
  }
  if (!files.length) throw no('There are no files in that zip', 400);
  if (files.length > MAX_FILES) throw no('That zip has too many files in it', 413);
  if (total > MAX_OUT) throw no('That zip is over 1 GB when it\'s unpacked', 413);
  const top = files[0].bits[0];
  const inside = files.every((f) => f.bits.length > 1 && f.bits[0] === top) && !topLevel.has(top);
  const out = files.map((f) => ({ path: inside ? f.path.slice(top.length + 1) : f.path, e: f.e }));
  const seen = new Set();
  for (const f of out) { if (seen.has(f.path)) throw no('That zip has the same file in it twice', 400); seen.add(f.path); }
  for (const f of out) for (let i = f.path.indexOf('/'); i > 0; i = f.path.indexOf('/', i + 1)) if (seen.has(f.path.slice(0, i))) throw no('That zip has a file and a folder with the same name', 400);
  return { files: out, links, git, total, top: inside ? top : '' };
}

const list = (t) => t.split('\0').filter(Boolean);
async function head(cwd) {
  const id = await repos.maybe(repos.git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']));
  const tracked = new Map(); // path -> mode
  if (id) for (const l of list(await repos.git(cwd, ['ls-tree', '-r', '-z', '--full-tree', id]))) { const m = /^(\d+) \w+ [0-9a-f]+\t([^]*)$/.exec(l); if (m) tracked.set(m[2], m[1]); }
  return { id, tracked };
}
const isLink = (mode) => mode === '120000' || mode === '160000'; // links and submodules: a zip can't hold them, so they stay as they are

/** Which repo on the server is this zip for? The one that has most of the same files, if any does. One that's
 *  named like the zip, or like the folder in it, goes first. */
async function guess(z) {
  const zip = openZip(z.path, { max: MAX_ONE, guess: true });
  try {
    let best = { dir: '', share: 0.3 };
    for (const d of repos.list()) {
      const { tracked } = await head(repos.pathOf(d)).catch(() => ({ tracked: new Map() }));
      if (!tracked.size) continue;
      const { files, top } = contents(zip, new Set([...tracked.keys()].map((p) => p.split('/')[0])));
      const share = files.filter((f) => tracked.has(f.path)).length / Math.max(files.length, tracked.size);
      const name = d.split('/').pop().toLowerCase();
      const like = [z.name, top].some((n) => n.toLowerCase().startsWith(name) && !/^[a-z0-9]/i.test(n.slice(name.length)));
      const score = like && share > 0 ? share + 1 : share;
      if (score > best.share) best = { dir: d, share: score };
    }
    return best.dir;
  } finally { zip.close(); }
}
export async function look(user, id) { const z = mine(user, id); return { id: String(id), name: z.name, size: z.size, dir: await guess(z).catch((err) => { if (err instanceof UpstreamError) throw err; throw new UpstreamError('SignalBox couldn\'t read that zip', 400, err.message); }) }; }

const version = (text) => { try { const v = JSON.parse(text).version; return typeof v === 'string' && /^\d+\.\d+\.\d+[\w.+-]*$/.test(v) ? v : ''; } catch { return ''; } };

/** What would change in this repo. Nothing in it does yet. */
export async function plan(user, id, repo) {
  const z = mine(user, id);
  const cwd = repos.pathOf(repo);
  repos.ready(cwd);
  const s = await repos.status(cwd);
  if (!s.branch) throw no('This copy isn\'t on a branch. Switch to one first.');
  if (s.files.some((f) => f.kind === 'conflict')) throw no('Some files changed on both sides. Settle those first.');
  if (s.behind && s.ahead) throw no('There are new commits on GitHub and on your server. Open the repo and pull first.');
  z.busy = true;
  const out = join(dir(), `${id}.out`);
  const index = join(dir(), `${randomBytes(16).toString('hex')}.index`);
  let zip = null;
  try {
    zip = openZip(z.path, { max: MAX_ONE, guess: true });
    const { id: base, tracked } = await head(cwd);
    const c = contents(zip, new Set([...tracked.keys()].map((p) => p.split('/')[0])));
    room(c.total);
    await rm(out, { recursive: true, force: true });
    await mkdir(out, { recursive: true, mode: 0o700 });
    const under = (p) => { for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) if (isLink(tracked.get(p.slice(0, i)) || '')) return true; return isLink(tracked.get(p) || ''); };
    const files = c.files.filter((f) => !under(f.path));
    const made = new Set();
    for (const [i, f] of files.entries()) {
      const at = join(out, f.path);
      const to = dirname(at);
      if (!made.has(to)) { await mkdir(to, { recursive: true }); made.add(to); }
      let data;
      try { data = zip.get(f.e.name); } catch (err) { throw no(err instanceof ZipError ? err.message : `${f.path} is damaged in that zip`, 400); }
      if (data.length !== f.e.size || crc32(data) !== f.e.crc) throw no(`${f.path} is damaged in that zip`, 400);
      await writeFile(at, data, { flag: 'wx' });
      // A zip from Windows doesn't say which files are programs, so those stay as they were
      if (f.e.mode ? f.e.mode & 0o100 : tracked.get(f.path) === '100755') await chmod(at, 0o755);
      if (i % 50 === 49) await new Promise((r) => { setImmediate(r); });
    }
    const env = { GIT_DIR: join(cwd, '.git'), GIT_WORK_TREE: out, GIT_INDEX_FILE: index };
    const run = (args, input = null) => repos.git(out, args, { env, input, timeout: 120000 });
    await run(base ? ['read-tree', base] : ['read-tree', '--empty']);
    // The repo's own rules about what to leave out count too, when the zip doesn't bring its own
    const rules = [...tracked].filter(([p, mode]) => !isLink(mode) && /(^|\/)\.git(ignore|attributes)$/.test(p)).map(([p]) => `${p}\0`).join('');
    if (rules) await repos.maybe(run(['checkout-index', '--quiet', '-z', '--stdin'], rules));
    await run(['add', '--ignore-removal', '--', '.']);
    const left = new Set(list(await run(['ls-files', '--others', '--ignored', '--exclude-standard', '-z'])));
    const tree = (await run(['write-tree'])).trim();
    const from = base || (await run(['hash-object', '-t', 'tree', '-w', '--stdin'], '')).trim();
    const raw = list(await run(['diff-tree', '-r', '-z', '--no-renames', '--name-status', from, tree]));
    const added = [];
    const changed = [];
    for (let i = 0; i + 1 < raw.length; i += 2) (raw[i] === 'A' ? added : changed).push(raw[i + 1]);
    const has = new Set(files.map((f) => f.path));
    const missing = [...tracked].filter(([p, mode]) => !has.has(p) && !isLink(mode)).map(([p]) => p);
    const secret = added.filter(repos.looksSecret);
    const show = async (rev) => version(await repos.maybe(repos.git(cwd, ['show', '--end-of-options', `${rev}:package.json`])));
    const [now, was, tags] = await Promise.all([show(tree), base ? show(base) : '', repos.git(cwd, ['tag', '--list']).then((t) => new Set(t.split('\n').filter(Boolean)))]);
    const fresh = now && now !== was;
    const style = fresh && [...tags].some((t) => /^v\d+\.\d+\.\d+/.test(t)) ? 'v' : fresh && [...tags].some((t) => /^\d+\.\d+\.\d+/.test(t)) ? '' : null;
    const key = randomBytes(8).toString('hex');
    z.plans.clear();
    z.plans.set(key, { repo, base, tree, missing, secret });
    const cut = (l) => ({ n: l.length, files: l.slice(0, SHOW) });
    return {
      plan: key, repo, branch: s.branch, name: z.name, added: cut(added), changed: cut(changed), missing: cut(missing), secret, ignored: cut([...left]), same: files.length - added.length - changed.length - left.size,
      links: c.links, few: tracked.size > 5 && files.filter((f) => tracked.has(f.path)).length < Math.min(files.length, tracked.size) * 0.2, remote: !!(await repos.remoteOf(cwd, s.branch)),
      message: fresh ? `Version ${now}` : z.name === NONAME ? 'Update from a zip' : `Update from ${z.name}`, tag: style != null && !tags.has(`${style}${now}`) ? `${style}${now}` : '',
    };
  } finally {
    if (zip) zip.close();
    z.busy = false;
    await rm(out, { recursive: true, force: true }).catch(() => {});
    await rm(index, { force: true }).catch(() => {});
    await rm(`${index}.lock`, { force: true }).catch(() => {});
  }
}

/** Makes the commit that was shown. b: { id, plan, message, remove (also delete what's not in the zip), secrets } */
export function commit(user, b, me) {
  const z = mine(user, b.id);
  const p = z.plans.get(String(b.plan));
  if (!p) throw no('Look at what changes once more, then try again.');
  const text = String(b.message || '').trim().slice(0, 5000);
  if (!text) throw no('Write a short message about what changed', 400);
  const cwd = repos.pathOf(p.repo);
  return repos.run(p.repo, 'Importing', async () => {
    repos.ready(cwd);
    const s = await repos.status(cwd);
    const { id: base } = await head(cwd);
    if (!s.branch || base !== p.base) throw no('The repo changed in the meantime. Look at what changes once more.');
    const index = join(dir(), `${randomBytes(16).toString('hex')}.index`);
    let tree = p.tree;
    const out = [...(b.remove === true ? p.missing : []), ...(b.secrets === true ? [] : p.secret)];
    if (out.length) {
      const env = { GIT_INDEX_FILE: index };
      try {
        await repos.git(cwd, ['read-tree', tree], { env });
        await repos.git(cwd, ['update-index', '--force-remove', '-z', '--stdin'], { env, input: out.map((f) => `${f}\0`).join('') });
        tree = (await repos.git(cwd, ['write-tree'], { env })).trim();
      } finally { await rm(index, { force: true }).catch(() => {}); }
    }
    if (base && tree === (await repos.git(cwd, ['rev-parse', `${base}^{tree}`])).trim()) throw no('Nothing would change: the repo already has all of this');
    const id = (await repos.git(cwd, [...await repos.identity(cwd, me), 'commit-tree', tree, ...(base ? ['-p', base] : []), '-F', '-'], { input: `${text}\n` })).trim();
    // The same step as a pull: it stops if it would overwrite something that isn't committed
    await repos.git(cwd, ['merge', '--quiet', '--ff-only', '--no-overwrite-ignore', id], { timeout: 120000 });
    const n = list(await repos.git(cwd, base ? ['diff-tree', '-r', '-z', '--no-renames', '--name-only', base, id] : ['ls-tree', '-r', '-z', '--name-only', id])).length;
    drop(String(b.id));
    return { text: `Committed ${count(n, 'file')}`, id };
  });
}
