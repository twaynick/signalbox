// Backup and restore, against SignalBox running as its own process, because a restore starts it over.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-bak-lib-'));
const backup = await import('../src/backup.js');

const PASS = 'correct-horse-battery';
const running = [];
after(() => { for (const p of running) p.kill('SIGKILL'); });

// Below the range the system hands out by itself, or another test file could get the same one before SignalBox opens it
const freePort = () => new Promise((r) => {
  const port = 20000 + Math.floor(Math.random() * 12000);
  const s = createServer();
  s.once('error', () => r(freePort()));
  s.listen(port, '0.0.0.0', () => s.close(() => r(port)));
});

/** SignalBox in its own process, with its own config folder */
async function box({ dir = mkdtempSync(join(tmpdir(), 'sb-bak-')), env = {} } = {}) {
  const port = await freePort();
  const p = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env: { ...process.env, SB_CONFIG_DIR: dir, PORT: String(port), SB_UPDATE_URL: 'off', SB_LOGOS: 'off', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  running.push(p);
  const b = { p, dir, log: '', base: `http://127.0.0.1:${port}`, file: join(dir, 'signalbox.json') };
  p.stdout.on('data', (d) => { b.log += d; });
  p.stderr.on('data', (d) => { b.log += d; });
  b.up = async () => {
    for (let i = 0; i < 150; i++) {
      try { const r = await fetch(`${b.base}/api/state`); if (r.ok) return await r.json(); } catch { /* not yet */ }
      await new Promise((r) => { setTimeout(r, 100); });
    }
    throw new Error(`it never started:\n${b.log}`);
  };
  b.stop = () => new Promise((r) => { p.once('exit', r); p.kill('SIGTERM'); });
  b.saved = () => JSON.parse(readFileSync(b.file, 'utf8'));
  b.code = () => b.saved().setupCode;
  await b.up();
  return b;
}
function client(b) {
  let cookie = '';
  const call = async (path, body) => {
    const res = await fetch(b.base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-SignalBox': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const raw = Buffer.from(await res.arrayBuffer());
    let data = null;
    try { data = JSON.parse(raw.toString()); } catch { /* a file */ }
    return { status: res.status, data, raw, headers: res.headers };
  };
  return call;
}
const b64 = (x) => Buffer.from(x).toString('base64');

let one; // the server the backup is made on
let admin;
let file;

test('only an admin who types their password gets a backup, and nothing in it can be read without that password', async () => {
  one = await box();
  admin = client(one);
  assert.equal((await admin('/api/setup', { code: one.code(), username: 'tanner', password: PASS, displayName: 'Tanner' })).status, 200);
  await admin('/api/people', { username: 'mom', password: 'mom-password-1', displayName: 'Mom' });
  // Things only the file on disk can have without the real services
  await one.stop();
  const d = one.saved();
  d.services.radarr = { url: 'http://radarr:7878', key: 'RADARR-SECRET-KEY' };
  d.requests.push({ id: d.nextId++, userId: 1, type: 'movie', extId: 5, title: 'Dune', status: 'pending', at: 1 });
  d.progress = { 1: { 'movie:12': { pos: 100, dur: 200, at: 5, done: false } } };
  d.users[0].push = { off: ['alerts'], devices: [{ id: 'x', endpoint: 'https://web.push.apple.com/x', session: 'abc' }] };
  writeFileSync(one.file, JSON.stringify(d));
  one = await box({ dir: one.dir });
  admin = client(one);
  assert.equal((await admin('/api/login', { username: 'tanner', password: PASS })).status, 200);
  const mom = client(one);
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });

  for (const p of ['/api/settings/backup', `/api/settings/backup/file/${'0'.repeat(32)}`]) {
    assert.equal((await client(one)(p)).status, 401);
    assert.equal((await mom(p)).status, 403);
  }
  for (const p of ['/api/settings/backup', '/api/settings/restore', '/api/settings/restore/check']) {
    assert.equal((await client(one)(p, {})).status, 401);
    assert.equal((await mom(p, { password: 'mom-password-1' })).status, 403);
  }
  assert.equal((await admin('/api/settings/backup')).data.last, null);
  assert.equal((await admin('/api/settings/backup', { password: 'wrong' })).status, 403);
  const made = await admin('/api/settings/backup', { password: PASS });
  assert.equal(made.status, 200);
  assert.match(made.data.name, /^signalbox-backup-\d{4}-\d\d-\d\d\.sbbackup$/);
  assert.equal((await mom(made.data.url)).status, 403);
  const got = await admin(made.data.url);
  assert.equal(got.status, 200);
  assert.match(got.headers.get('content-disposition'), /^attachment; filename="signalbox-backup-/);
  file = got.raw;
  assert.equal(file.length, made.data.bytes);
  for (const s of ['RADARR-SECRET-KEY', 'scrypt$', 'radarr', 'Dune']) assert.ok(!file.includes(s), s);
  const st = (await admin('/api/settings/backup')).data;
  assert.ok(st.last > 0);
  assert.equal(st.needCode, false);

  const { data } = await backup.open(file, PASS, VERSION);
  assert.equal(data.sessions, undefined);
  assert.equal(data.users[0].push.devices, undefined);
  assert.deepEqual(data.users[0].push.off, ['alerts']);
});

test('bad files are refused with a reason, and change nothing', async () => {
  const before = readFileSync(one.file, 'utf8');
  const check = (f, filePassword = PASS) => admin('/api/settings/restore/check', { file: b64(f), filePassword });
  const no = async (f, why, pw, status = 400) => { const r = await check(f, pw); assert.equal(r.status, status, JSON.stringify(r.data)); assert.match(r.data.error, why); };
  await no('', /empty/);
  await no('hello', /isn't a SignalBox backup/);
  await no('{"a":1}', /isn't a SignalBox backup/);
  await no(file, /doesn't open/, 'not-the-password');
  await no(file, /Type the password/, '');
  await no(file.subarray(0, file.length - 40), /doesn't open/);
  const flipped = Buffer.from(file); flipped[flipped.length - 60] ^= 1;
  await no(flipped, /doesn't open/);
  const renamed = Buffer.from(file.toString('latin1').replace('"by":"tanner"', '"by":"nobody"'), 'latin1');
  await no(renamed, /doesn't open/); // the first line is protected too

  const good = (await backup.open(file, PASS, VERSION)).data;
  const plain = (change) => { const d = structuredClone(good); change(d); return JSON.stringify(d); };
  await no(plain((d) => { d.users = []; }), /no admin/);
  await no(plain((d) => { d.users[0].role = 'member'; }), /no admin/);
  await no(plain((d) => { delete d.users[0].pass; }), /people is damaged/);
  await no(plain((d) => { d.users[1].id = d.users[0].id; }), /twice/);
  await no(plain((d) => { d.tvs = 'x'; }), /"tvs"/);
  await no(plain((d) => { d.services = []; }), /"services"/);
  await no(plain((d) => { d.version = 99; }), /newer/, '', 409);
  const seal = (app) => backup.seal(good, { password: PASS, app, by: 'tanner' });
  await no(await seal('99.0.0'), /newer SignalBox \(99\.0\.0\).*Update/, PASS, 409);
  assert.equal((await check(await seal('0.50.0'))).status, 200, 'an older one is fine');
  const v2 = Buffer.from(file.toString('latin1').replace('"format":1', '"format":2'), 'latin1');
  await no(v2, /newer/, PASS, 409);

  assert.equal((await admin('/api/settings/restore', { file: b64(file), filePassword: PASS, password: 'wrong' })).status, 403);
  assert.equal((await admin('/api/settings/restore', { file: b64('junk'), password: PASS })).status, 400);
  assert.equal((await admin('/api/people', { x: 'y'.repeat(20000) })).status, 413, 'other requests keep their small limit');
  assert.equal((await admin('/api/me')).status, 200, 'still signed in');
  assert.equal(readFileSync(one.file, 'utf8'), before);
});

test('a restore replaces everything, starts over by itself in the same process, and keeps the settings from before', async () => {
  await admin('/api/people', { username: 'later', password: 'later-password-1', displayName: 'Later' });
  const seen = await admin('/api/settings/restore/check', { file: b64(file), filePassword: PASS });
  assert.equal(seen.data.by, 'tanner');
  assert.equal(seen.data.app, VERSION);
  assert.deepEqual(seen.data.has, { people: 2, admins: ['tanner'], services: ['Radarr'], requests: 1, tvs: 0 });
  assert.equal(seen.data.now.people, 3);
  const pid = one.p.pid;
  const r = await admin('/api/settings/restore', { file: b64(file), filePassword: PASS, password: PASS });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await one.up()).user, null);
  assert.equal(one.p.exitCode, null, one.log);
  assert.equal(one.p.pid, pid);
  assert.equal((one.log.match(/listening on/g) || []).length, 2, one.log);

  const d = one.saved();
  assert.deepEqual(d.users.map((u) => u.username), ['tanner', 'mom']);
  assert.equal(d.services.radarr.key, 'RADARR-SECRET-KEY');
  assert.equal(d.progress[1]['movie:12'].pos, 100);
  assert.equal(d.sessions, undefined);
  assert.equal(statSync(one.file).mode & 0o777, 0o600);
  const kept = join(one.dir, 'before-restore.json');
  assert.equal(statSync(kept).mode & 0o777, 0o600);
  assert.ok(JSON.parse(readFileSync(kept, 'utf8')).users.some((u) => u.username === 'later'));
  assert.ok(!existsSync(join(one.dir, 'restore-state')));
  assert.equal((await client(one)('/api/login', { username: 'tanner', password: PASS })).status, 200);
  assert.equal((await client(one)('/api/login', { username: 'later', password: 'later-password-1' })).status, 401);
});

test('undo-restore.js puts the settings from before back at the next start', async () => {
  const run = (dir) => execFileSync(process.execPath, ['src/undo-restore.js'], { cwd: ROOT, env: { ...process.env, SB_CONFIG_DIR: dir }, encoding: 'utf8', stdio: 'pipe' });
  assert.match(run(one.dir), /Restart SignalBox now/);
  await one.stop();
  one = await box({ dir: one.dir });
  assert.match(one.log, /was undone/);
  assert.ok(one.saved().users.some((u) => u.username === 'later'));
  assert.ok(!JSON.parse(readFileSync(join(one.dir, 'before-restore.json'), 'utf8')).users.some((u) => u.username === 'later'));
  assert.throws(() => run(mkdtempSync(join(tmpdir(), 'sb-bak-'))), /nothing to undo/);
});

test('if SignalBox can\'t start with the restored settings, the next start goes back to the old ones', async () => {
  await one.stop();
  const old = readFileSync(one.file, 'utf8');
  writeFileSync(join(one.dir, 'before-restore.json'), old);
  writeFileSync(one.file, '{"users": broken');
  writeFileSync(join(one.dir, 'restore-state'), 'new');
  const p = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env: { ...process.env, SB_CONFIG_DIR: one.dir, PORT: String(await freePort()) }, stdio: 'ignore' });
  assert.notEqual(await new Promise((r) => { p.once('exit', r); }), 0, 'the first start fails');
  one = await box({ dir: one.dir }); // Docker starts it again
  assert.match(one.log, /couldn't start with the restored backup/);
  assert.equal(JSON.stringify(one.saved().users), JSON.stringify(JSON.parse(old).users));
  assert.ok(!existsSync(join(one.dir, 'restore-state')));
});

test('a new server restores from its first page with the setup code', async () => {
  const two = await box();
  const c = client(two);
  const body = { file: b64(file), filePassword: PASS };
  assert.equal((await c('/api/setup/restore/check', { ...body, code: '00000000x' })).status, 403);
  assert.equal((await c('/api/setup/restore', { ...body })).status, 403);
  assert.equal((await c('/api/setup/restore', { ...body, code: two.code(), filePassword: 'nope' })).status, 400);
  assert.equal((await c('/api/setup/restore/check', { ...body, code: two.code() })).data.has.people, 2);
  assert.equal((await c('/api/setup/restore', { ...body, code: two.code() })).status, 200);
  assert.equal((await two.up()).setup, false);
  assert.equal((await c('/api/login', { username: 'mom', password: 'mom-password-1' })).status, 200);
  assert.equal((await c('/api/setup/restore/check', { ...body, code: '1' })).status, 409, 'closed once there are people');
  // Wrong codes lock the address out, the same as making the first account
  const three = await box();
  const g = client(three);
  for (let i = 0; i < 5; i++) assert.equal((await g('/api/setup/restore/check', { ...body, code: 'x' })).status, 403);
  assert.equal((await g('/api/setup/restore', { ...body, code: three.code() })).status, 429);
});

test('a signalbox.json copied by hand works too, even from an old version', async () => {
  const two = await box();
  const d = (await backup.open(file, PASS, VERSION)).data;
  const old = { version: 1, users: d.users.map(({ push, ...u }) => u), sessions: { zzz: { userId: 1, created: 1, seen: Date.now() } }, services: d.services, requests: [], nextId: 1, setupCode: null };
  const r = await client(two)('/api/setup/restore', { code: two.code(), file: b64(JSON.stringify(old, null, 2)) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  await two.up();
  const c = client(two);
  assert.equal((await c('/api/login', { username: 'tanner', password: PASS })).status, 200);
  assert.equal(two.saved().sessions.zzz, undefined);
  assert.equal((await c('/api/people', { username: 'kid', password: 'kid-password-1' })).status, 200);
  assert.equal(new Set(two.saved().users.map((u) => u.id)).size, 3, 'new people never get a number that\'s taken');
  for (const p of ['/api/me', '/api/watchlist', '/api/requests', '/api/settings/people', '/api/settings/cache']) assert.notEqual((await c(p)).status, 500, p);
});

test('two-factor sign-in is asked for, and shared demo accounts can\'t do either', async () => {
  const { codeAt } = await import('../src/totp.js');
  const two = await box({ env: { SB_LOCKED_USERS: 'demo' } });
  const c = client(two);
  await c('/api/setup', { code: two.code(), username: 'tanner', password: PASS });
  await c('/api/people', { username: 'demo', password: 'demo-password-1', role: 'admin' });
  const demo = client(two);
  await demo('/api/login', { username: 'demo', password: 'demo-password-1' });
  assert.equal((await demo('/api/settings/backup')).data.locked, true);
  assert.equal((await demo('/api/settings/backup', { password: 'demo-password-1' })).status, 403);
  assert.equal((await demo('/api/settings/restore', { file: b64(file), filePassword: PASS, password: 'demo-password-1' })).status, 403);

  const { secret } = (await c('/api/me/two-factor/start', { password: PASS })).data;
  const step = Math.floor(Date.now() / 30000);
  assert.equal((await c('/api/me/two-factor/finish', { code: codeAt(secret, step) })).status, 200);
  assert.equal((await c('/api/settings/backup')).data.needCode, true);
  assert.equal((await c('/api/settings/backup', { password: PASS })).status, 400);
  assert.equal((await c('/api/settings/restore', { file: b64(file), filePassword: PASS, password: PASS })).status, 400);
  assert.equal((await c('/api/settings/backup', { password: PASS, code: codeAt(secret, step + 1) })).status, 200);
});
