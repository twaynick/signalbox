// Zips for a repo: what's let in, what would change, the commit, and the key for sharing from a phone.
// Run: node --test tests/zipimport.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { git, startGithub, TOKEN } from './mock-github.js';

const CONFIG = process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-zip-'));
const REPOS = process.env.SB_REPOS_DIR = mkdtempSync(join(tmpdir(), 'sb-zipr-'));
process.env.SB_LOGOS = 'off';
process.env.SB_UPLOAD_QUIET_MS = '600';
process.env.SB_UPDATE_URL = 'off';

/** files: { path: text } or { path: { text, mode, flags, size, crc } }. Made on Unix unless `windows`. */
function zipOf(files, { windows = false } = {}) {
  const parts = [];
  const cd = [];
  let at = 0;
  for (const [name, v] of Array.isArray(files) ? files : Object.entries(files)) {
    const f = typeof v === 'string' ? { text: v } : v;
    const raw = Buffer.from(f.text || '');
    const data = deflateRawSync(raw);
    const n = Buffer.from(name);
    const crc = f.crc ?? crc32(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(f.flags || 0, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c[4] = 20; c[5] = windows ? 0 : 3; c.writeUInt16LE(f.flags || 0, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(f.size ?? raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(((f.mode || 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(at, 42);
    if (windows) c.writeUInt32LE(0, 38);
    parts.push(h, n, data);
    cd.push(c, n);
    at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(cd);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cd.length / 2, 8); e.writeUInt16LE(cd.length / 2, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, e]);
}

let hub, server, base, auth, store;
before(async () => {
  hub = await startGithub();
  process.env.SB_GITHUB_GIT = hub.git;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  await admin('/api/settings/services/github/save', { url: hub.api, key: TOKEN });
  assert.equal((await act('clone', { name: 'tanner/homelab' })).status, 200);
});
after(async () => { await new Promise((r) => { server.closeAllConnections(); server.close(r); }); await hub.stop(); });

function client() {
  let cookie = '';
  return async (path, body) => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie, ...(body ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', 'X-SignalBox': '1' } : {}) }, body: body ? raw ? body : JSON.stringify(body) : undefined });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
const admin = client();
const mom = client();
const act = (what, x = {}) => admin('/api/github/act', { what, dir: 'homelab', ...x });
const AT = join(REPOS, 'homelab');
const read = (p) => readFileSync(join(AT, p), 'utf8');
const out = (...a) => git(AT, ...a);
async function bring(buf, name = 'homelab.zip', who = admin) {
  const s = await who('/api/github/zip', { name, size: buf.length });
  if (s.status !== 200) return s;
  let r;
  for (let at = 0; at < buf.length; at += s.data.part) r = await who(`/api/github/zip/${s.data.id}/part?at=${at}`, buf.subarray(at, at + s.data.part));
  return r;
}
const plan = async (buf, name) => { const z = await bring(buf, name); assert.equal(z.status, 200, z.data.error); return { id: z.data.id, ...(await act('zipplan', { id: z.data.id })) }; };
const boxDir = () => readdirSync(join(CONFIG, 'cache', 'imports'));

test('only admins, and only real zips', async () => {
  assert.equal((await bring(zipOf({ a: 'x' }), 'a.zip', mom)).status, 403);
  assert.equal((await mom('/api/github/zipkey')).status, 403);
  const r = await bring(Buffer.from('just some text, no zip at all'));
  assert.equal(r.status, 400);
  assert.match(r.data.error, /isn't a ZIP/);
  assert.equal((await admin('/api/github/zip', { name: 'x', size: 600 * 1024 * 1024 })).status, 413);
});

test('nothing gets out of the repo, and nothing damaged gets in', async () => {
  for (const [files, says] of [
    [{ '../../evil': 'x', ok: 'y' }, /can't go in a repo/], [{ '/etc/passwd': 'x' }, /can't go in a repo/], [{ 'a/../../b': 'x' }, /can't go in a repo/], [{ '..\\..\\evil': 'x' }, /can't go in a repo/], [{ 'C:\\x': 'x' }, /can't go in a repo/],
    [{ a: { text: 'x', crc: 5 } }, /damaged/], [{ a: { text: 'x'.repeat(1e6), size: 10 } }, /damaged/], [{ a: { text: 'x', flags: 1 } }, /password/],
    [{ a: 'x', 'a/b': 'y' }, /file and a folder/], [[['a', 'x'], ['a', 'y']], /same file in it twice/], [{ '__MACOSX/a': 'x' }, /no files/], [{ '.git/hooks/post-merge': 'x' }, /no files/],
  ]) {
    const p = await plan(zipOf(files));
    assert.ok(p.status >= 400 && p.status < 500, `${JSON.stringify(files).slice(0, 60)}: ${p.status}`);
    assert.match(p.data.error, says);
  }
  assert.equal(out('status', '--porcelain'), '');
  assert.ok(!boxDir().some((n) => /out|index/.test(n)), 'nothing unpacked is left lying around');
});

test('a zip over the repo: what changes, then commit, push and tag', async () => {
  hub.commit('tanner/homelab', { 'package.json': '{"version":"1.0.0"}\n', 'run.sh': '#!/bin/sh\n', 'old.txt': 'old\n' }, 'Add things');
  git(join(hub.work, 'homelab'), 'tag', 'v1.0.0');
  git(join(hub.work, 'homelab'), 'push', '-q', 'origin', 'v1.0.0');
  // The one folder around everything (GitHub's zips have that) goes away, so does what a Mac adds
  const p = await plan(zipOf({ 'homelab-main/README.md': 'New text\n', 'homelab-main/package.json': '{"version":"1.1.0"}\n', 'homelab-main/run.sh': { text: '#!/bin/sh\n', mode: 0o100755 }, 'homelab-main/new/héllo.txt': 'hi\n', 'homelab-main/.env': 'PASSWORD=x\n', 'homelab-main/.git/config': '[core]\nhooksPath=x\n', 'homelab-main/link': { text: '/etc/passwd', mode: 0o120777 }, '__MACOSX/homelab-main/._README.md': 'junk' }), 'homelab-1.1.0.zip');
  assert.equal(p.status, 200, p.data.error);
  const d = p.data;
  assert.deepEqual(d.added.files.sort(), ['.env', 'new/héllo.txt']);
  assert.deepEqual(d.changed.files.sort(), ['README.md', 'package.json', 'run.sh'], 'it fetched and pulled GitHub\'s newest commit first');
  assert.deepEqual(d.missing.files.sort(), ['compose/caddy.yml', 'old.txt']);
  assert.deepEqual([d.secret, d.links, d.message, d.tag, d.few], [['.env'], 1, 'Version 1.1.0', 'v1.1.0', false]);
  assert.equal(out('status', '--porcelain'), '', 'looking changes nothing');
  assert.equal(read('README.md'), '# tanner/homelab\n');
  const r = await act('zip', { id: p.id, plan: d.plan, message: d.message });
  assert.equal(r.status, 200, r.data.error);
  assert.match(r.data.message, /Committed 4 files/);
  assert.equal(read('README.md'), 'New text\n');
  assert.equal(read('old.txt'), 'old\n', 'what isn\'t in the zip stays, unless you say so');
  assert.ok(!existsSync(join(AT, '.env')), 'a file that may hold a password isn\'t added by itself');
  assert.ok(!existsSync(join(AT, 'link')));
  assert.ok(statSync(join(AT, 'run.sh')).mode & 0o100);
  assert.equal(out('status', '--porcelain'), '');
  assert.equal((await act('push')).status, 200);
  assert.equal((await act('tag', { name: 'v1.1.0', message: 'Version 1.1.0', push: true })).status, 200);
  assert.equal(git(join(hub.root, 'tanner/homelab.git'), 'log', '-1', '--format=%s', 'v1.1.0'), 'Version 1.1.0');
  assert.deepEqual((await admin('/api/github')).data.zips.filter((z) => z.id === p.id), [], 'the zip is used up');
});

test('deleting what isn\'t in the zip, and a zip from Windows keeps programs runnable', async () => {
  out('config', 'user.name', 'T'); out('config', 'user.email', 't@example.com');
  symlinkSync('README.md', join(AT, 'alias'));
  out('add', 'alias'); out('commit', '-qm', 'A link');
  const p = await plan(zipOf({ 'README.md': 'Newer\n', 'run.sh': '#!/bin/sh\necho hi\n', 'package.json': '{"version":"1.1.0"}\n' }, { windows: true }));
  assert.equal(p.status, 200, p.data.error);
  assert.ok(!p.data.missing.files.includes('alias'), 'a zip can\'t hold links, so they stay');
  assert.deepEqual([p.data.tag, p.data.message], ['', 'Update from homelab.zip'], 'the version didn\'t change');
  assert.equal((await act('zip', { id: p.id, plan: p.data.plan, message: 'Clean', remove: true })).status, 200);
  assert.deepEqual(readdirSync(AT).sort(), ['.git', 'README.md', 'alias', 'package.json', 'run.sh']);
  assert.ok(statSync(join(AT, 'run.sh')).mode & 0o100);
  const again = await plan(zipOf({ 'README.md': 'Newer\n' }));
  assert.deepEqual([again.data.added.n, again.data.changed.n], [0, 0]);
  assert.match((await act('zip', { id: again.id, plan: again.data.plan, message: 'x' })).data.error, /Nothing would change/);
});

test('your own files aren\'t overwritten, .gitignore counts, and an old look doesn\'t', async () => {
  writeFileSync(join(AT, 'README.md'), 'mine\n');
  let p = await plan(zipOf({ 'README.md': 'theirs\n' }));
  assert.match((await act('zip', { id: p.id, plan: p.data.plan, message: 'x' })).data.error, /would be overwritten/);
  assert.equal(read('README.md'), 'mine\n');
  out('checkout', '-q', 'README.md');
  // An ignored file of yours that the zip would bring in for the first time
  writeFileSync(join(AT, '.git', 'info', 'exclude'), '');
  writeFileSync(join(AT, '.gitignore'), '*.log\nlocal.txt\n');
  out('add', '-A'); out('commit', '-qm', 'Ignore');
  writeFileSync(join(AT, 'local.txt'), 'mine\n');
  p = await plan(zipOf({ 'x.log': 'l', 'new.txt': 'n' }));
  assert.deepEqual([p.data.ignored.files, p.data.added.files], [['x.log'], ['new.txt']]);
  p = await plan(zipOf({ '.gitignore': '*.log\n', 'local.txt': 'theirs\n' }));
  assert.deepEqual(p.data.added.files, ['local.txt']);
  assert.ok((await act('zip', { id: p.id, plan: p.data.plan, message: 'x' })).status >= 400);
  assert.equal(read('local.txt'), 'mine\n');
  p = await plan(zipOf({ 'new.txt': 'n' }));
  writeFileSync(join(AT, 'README.md'), 'moved on\n');
  out('commit', '-qam', 'Something else');
  assert.match((await act('zip', { id: p.id, plan: p.data.plan, message: 'x' })).data.error, /changed in the meantime/);
});

test('guessing the repo, and a big zip in parts', async () => {
  const z = await bring(zipOf({ 'README.md': 'a', 'run.sh': 'b', 'package.json': '{}', '.gitignore': '', 'pad.bin': { text: Buffer.from(Array.from({ length: 5e6 }, () => Math.random() * 256)).toString('latin1') } }));
  assert.equal(z.status, 200, z.data.error);
  assert.ok(z.data.size > 4 * 1024 * 1024);
  assert.equal((await admin(`/api/github/zip/${z.data.id}`)).data.dir, 'homelab');
  git(REPOS, 'clone', '-q', AT, 'copycat');
  const named = await bring(zipOf({ 'README.md': 'a', 'run.sh': 'b', 'package.json': '{}', '.gitignore': '' }), 'copycat-2.0.zip');
  assert.equal((await admin(`/api/github/zip/${named.data.id}`)).data.dir, 'copycat', 'the name decides between two that look the same');
  await act('remove', { dir: 'copycat', sure: true });
  const other = await bring(zipOf({ 'index.html': 'x', 'a.css': 'y' }));
  assert.equal((await admin(`/api/github/zip/${other.data.id}`)).data.dir, '');
  assert.equal((await act('zipplan', { id: other.data.id })).data.few, false, 'a small repo gives no warning');
  assert.equal((await act('zipforget', { id: other.data.id })).status, 200);
  assert.equal((await admin(`/api/github/zip/${other.data.id}`)).status, 404);
});

test('sharing from a phone: the key drops off a zip and does nothing else', async () => {
  const share = (key, body, q = '') => fetch(`${base}/api/import${q}`, { method: 'POST', headers: key ? { Authorization: `Bearer ${key}` } : {}, body });
  assert.equal((await share('', zipOf({ a: 'x' }))).status, 401);
  assert.equal((await share(`sbzip_${'a'.repeat(32)}`, zipOf({ a: 'x' }))).status, 401);
  const { key } = (await admin('/api/github/zipkey', {})).data;
  assert.ok(!JSON.stringify(store.get()).includes(key), 'only a fingerprint of it is kept');
  assert.ok(!JSON.stringify((await admin('/api/people')).data).includes('zipKey'));
  const ok = await share(key, zipOf({ 'README.md': 'x' }), '?name=from-phone.zip');
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /^from-phone\.zip is in SignalBox/);
  assert.equal((await admin('/api/github')).data.zips[0].name, 'from-phone.zip');
  assert.deepEqual((await mom('/api/github')).status, 403);
  const bad = await share(key, 'no zip');
  assert.equal(bad.status, 400);
  assert.match(await bad.text(), /isn't a ZIP/);
  assert.equal((await share(key, undefined)).status, 400);
  // Mistakes in the Shortcut get an answer that says what to do
  const wrong = await fetch(`${base}/api/import/signalbox-0.122.1.zip`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: Buffer.alloc(5e6, 7) });
  assert.equal(wrong.status, 404);
  assert.match(await wrong.text(), /something after \/api\/import/);
  assert.match(await (await fetch(`${base}/api/import`)).text(), /set Method to POST/);
  const noKey = await fetch(`${base}/api/import`, { method: 'POST', body: Buffer.alloc(5e6, 7) });
  assert.match(await noKey.text(), /key doesn't work/, 'also after a file that nobody read');
  // Without a file name, what's in it gives it one
  for (const [files, name] of [[{ 'package.json': '{"name":"signalbox","version":"0.122.1"}' }, 'signalbox 0.122.1'], [{ 'homelab-main/a': 'x' }, 'homelab-main'], [{ 'package.json': '{"name":"<b>"}' }, 'Shared zip'], [{ a: 'x', b: 'y' }, 'Shared zip']]) {
    await share(key, zipOf(files));
    assert.equal((await admin('/api/github')).data.zips[0].name, name);
  }
  for (const path of ['/api/github', '/api/me', '/api/github/zipkey']) assert.equal((await fetch(base + path, { headers: { Authorization: `Bearer ${key}` } })).status, 401);
  assert.ok((await admin('/api/github/zipkey')).data.key.used > 0);
  const next = (await admin('/api/github/zipkey', {})).data.key;
  assert.equal((await share(key, zipOf({ a: 'x' }))).status, 401, 'the old key stops working');
  for (let i = 0; i < 7; i++) assert.equal((await share(next, zipOf({ a: `${i}` }))).status, 200);
  assert.equal((await admin('/api/github')).data.zips.length, 5, 'not more than a few wait');
  await admin('/api/github/zipkey', { off: true });
  assert.equal((await share(next, zipOf({ a: 'x' }))).status, 401);
});

test('a slow zip gets in, and one that stops coming is dropped', async () => {
  const { key } = (await admin('/api/github/zipkey', {})).data;
  const buf = zipOf({ 'slow.txt': 'x'.repeat(100) });
  const send = (parts, wait) => new Promise((done) => {
    const req = http.request(`${base}/api/import`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Length': buf.length } }, (res) => { res.resume(); res.on('end', () => done(res.statusCode)); });
    req.on('error', () => done(0));
    let i = 0;
    const next = () => { if (i < parts) { req.write(buf.subarray(Math.floor(buf.length * i / 8), Math.floor(buf.length * (i + 1) / 8))); i++; setTimeout(next, wait); } };
    next();
  });
  assert.equal(await send(8, 250), 200, 'two seconds in all, with a limit of 0.6 s for silence');
  assert.equal(await send(3, 10), 0);
  assert.equal(await send(8, 1), 200, 'and there\'s room for the next one');
});

test('old zips go, and an empty repo takes one', async () => {
  const { sweep } = await import('../src/zipimport.js');
  mkdirSync(join(REPOS, 'empty'));
  git(join(REPOS, 'empty'), 'init', '-q');
  const z = await bring(zipOf({ 'README.md': 'first\n' }));
  const p = await act('zipplan', { id: z.data.id, dir: 'empty' });
  assert.equal(p.status, 200, p.data.error);
  assert.deepEqual([p.data.added.files, p.data.remote], [['README.md'], false]);
  const r = await act('zip', { id: z.data.id, plan: p.data.plan, message: 'First' });
  assert.equal(r.status, 200, r.data.error);
  assert.equal(readFileSync(join(REPOS, 'empty', 'README.md'), 'utf8'), 'first\n');
  sweep(Date.now() + 25 * 3600e3);
  assert.deepEqual(boxDir(), []);
  chmodSync(join(CONFIG, 'cache', 'imports'), 0o700);
});
