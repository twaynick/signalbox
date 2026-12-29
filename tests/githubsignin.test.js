// GitHub without any setup: signing in with a short code, copies in SignalBox's own data folder, and removing one.
// Run: node --test tests/githubsignin.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, SIGNED_IN, startGithub } from './mock-github.js';

const CONFIG = process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-gs-'));
const MOUNT = process.env.SB_REPOS_MOUNT = join(CONFIG, 'no-such-mount');
delete process.env.SB_REPOS_DIR;
process.env.SB_LOGOS = 'off';
process.env.SB_UPDATE_URL = 'off';

let hub, server, base, auth, store, offline;
before(async () => {
  hub = await startGithub();
  process.env.SB_GITHUB_GIT = hub.git;
  process.env.SB_GITHUB_API = hub.api;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  offline = await import('../src/offline.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((r) => { server.closeAllConnections(); server.close(r); }); await hub.stop(); });

function client() {
  let cookie = '';
  return async (path, body) => {
    const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json', 'X-SignalBox': '1' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
const admin = client();
const mom = client();
const signIn = (id) => admin('/api/github/signin', id ? { id } : {});
const act = (what, x = {}) => admin('/api/github/act', { what, dir: 'homelab', ...x });
const service = async () => (await admin('/api/settings/services')).data.services.find((s) => s.id === 'github');
const soon = () => new Promise((r) => { setTimeout(r, 1050); });

test('no button without an app to sign in with', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  const { clientId } = await import('../src/services/githubsignin.js');
  if (!clientId()) { assert.equal((await service()).signIn, false); assert.equal((await signIn()).status, 409); }
  process.env.SB_GITHUB_CLIENT_ID = 'test-client';
  assert.equal((await service()).signIn, true);
});

test('signing in: wait, slow down, then connected', async () => {
  assert.equal((await mom('/api/github/signin', {})).status, 403);
  const { data: c, status } = await signIn();
  assert.equal(status, 200);
  assert.deepEqual([c.code, c.wait, hub.state.asked.scope], ['WDJB-MJHT', 1000, 'repo workflow']);
  assert.ok(!JSON.stringify(c).includes('dddd'), 'the half that gets the token stays on the server');
  hub.state.asked = null;
  assert.deepEqual((await signIn(c.id)).data, { waiting: true });
  assert.equal(hub.state.asked, null, 'GitHub isn\'t asked sooner than it said');
  await soon();
  hub.state.device = 'slow_down';
  assert.deepEqual((await signIn(c.id)).data, { waiting: true });
  await soon();
  hub.state.device = 'ok';
  assert.deepEqual((await signIn(c.id)).data, { waiting: true }, 'it slowed down');
  await new Promise((r) => { setTimeout(r, 5100); });
  const r = await signIn(c.id);
  assert.equal(r.status, 200, r.data.error);
  assert.match(r.data.note, /tanner/);
  assert.ok(!JSON.stringify(r.data).includes(SIGNED_IN));
  assert.equal(store.get().services.github.key, SIGNED_IN);
  assert.ok((await service()).connected);
  assert.equal((await signIn(c.id)).status, 410, 'a code works once');
});

test('cancelled on GitHub, or a sign-in that would run out', async () => {
  let c = (await signIn()).data;
  hub.state.device = 'access_denied';
  await soon();
  assert.match((await signIn(c.id)).data.error, /cancelled/);
  c = (await signIn()).data;
  hub.state.device = 'ok';
  hub.state.extra = { expires_in: 28800, refresh_token: 'ghr_x' };
  await soon();
  assert.match((await signIn(c.id)).data.error, /Expire user access tokens/);
  hub.state.extra = {};
  assert.equal(store.get().services.github.key, SIGNED_IN, 'the connection that worked is still there');
});

test('copies go in the data folder, if there\'s room', async () => {
  const d = (await admin('/api/github')).data;
  assert.deepEqual(d.folder, { there: true, writable: true, inData: true });
  assert.equal(statSync(join(CONFIG, 'repos')).mode & 0o777, 0o700);
  hub.state.big = 3 * 1024 * 1024; // GitHub says 3 GB
  const undo = offline._setDisk(() => ({ free: 5 * 1024 ** 3, total: 8 * 1024 ** 3 }));
  const no = await act('clone', { name: 'tanner/homelab' });
  assert.equal(no.status, 507);
  assert.match(no.data.error, /doesn't have room.*7\.5 GB.*2\.0 GB.*5\.0 GB/);
  undo();
  hub.state.big = 0;
  mkdirSync(join(CONFIG, 'repos', '.signalbox-0123456789ab'));
  const ok = await act('clone', { name: 'tanner/homelab' });
  assert.equal(ok.status, 200, ok.data.error);
  assert.deepEqual(readdirSync(join(CONFIG, 'repos')), ['homelab'], 'a copy that was cut short by a restart is cleaned up');
  assert.equal((await act('push')).status < 500, true);
});

test('removing a copy says what would be lost, and asks first', async () => {
  const at = join(CONFIG, 'repos', 'homelab');
  const losses = async () => (await admin('/api/github/losses?dir=homelab')).data;
  assert.deepEqual(await losses(), { changed: 0, commits: 0, aside: 0, ignored: 0 });
  writeFileSync(join(at, '.gitignore'), '.env\n');
  git(at, 'add', '-A');
  git(at, 'commit', '-qm', 'Ignore .env');
  git(at, 'branch', 'other');
  git(at, 'reset', '-q', '--hard', 'origin/main');
  writeFileSync(join(at, '.git', 'info', 'exclude'), 'secret.txt\n');
  writeFileSync(join(at, 'secret.txt'), 'x');
  writeFileSync(join(at, 'README.md'), 'aside');
  git(at, 'stash');
  writeFileSync(join(at, 'README.md'), 'changed');
  assert.deepEqual(await losses(), { changed: 1, commits: 1, aside: 1, ignored: 1 });
  assert.equal((await mom('/api/github/losses?dir=homelab')).status, 403);
  const no = await act('remove');
  assert.equal(no.status, 409);
  assert.ok(existsSync(at));
  assert.equal((await act('remove', { sure: true })).status, 200);
  assert.deepEqual(readdirSync(join(CONFIG, 'repos')), []);
  assert.equal((await act('remove', { dir: '../..', sure: true })).status, 404);
});

test('a folder of your own is used when there is one', async () => {
  mkdirSync(MOUNT);
  assert.equal((await admin('/api/github')).data.folder.inData, false);
  assert.equal((await act('clone', { name: 'tanner/dotfiles' })).status, 200);
  assert.ok(existsSync(join(MOUNT, 'dotfiles', '.git')));
});
