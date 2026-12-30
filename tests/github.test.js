// GitHub: the token, the card, and fetch, pull, commit, push and clone against real git repos.
// Run: node --test tests/github.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, startGithub, TOKEN } from './mock-github.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-gh-'));
const REPOS = process.env.SB_REPOS_DIR = mkdtempSync(join(tmpdir(), 'sb-repos-'));
process.env.SB_LOGOS = 'off';
process.env.SB_UPDATE_URL = 'off';

let hub, server, base, auth, repos;
before(async () => {
  hub = await startGithub();
  process.env.SB_GITHUB_GIT = hub.git;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  repos = await import('../src/repos.js');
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
const act = (what, x = {}) => admin('/api/github/act', { what, dir: 'homelab', ...x });
const card = async () => (await admin('/api/github')).data;
const repo = async (dir = 'homelab') => (await admin(`/api/github/repo?dir=${encodeURIComponent(dir)}`)).data.local;
const here = (...p) => join(REPOS, 'homelab', ...p);
const onHub = (name = 'tanner/homelab') => git(join(hub.root, `${name}.git`), 'log', '-1', '--format=%s|%an|%ae', 'main');

test('connecting: a wrong token is refused, and only admins get in', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  assert.equal((await act('fetchall')).status, 400, 'nothing works before GitHub is connected');
  const bad = await admin('/api/settings/services/github/save', { url: hub.api, key: 'nope' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /refused that token/);
  const ok = await admin('/api/settings/services/github/save', { url: hub.api, key: TOKEN });
  assert.equal(ok.status, 200);
  assert.match(ok.data.note, /tanner/);
  assert.equal((await mom('/api/github')).status, 403);
  assert.equal((await mom('/api/github/repo?name=tanner/homelab')).status, 403);
  assert.equal((await mom('/api/github/act', { what: 'fetchall' })).status, 403);
});

test('the card: repos, builds and no archived ones', async () => {
  const d = await card();
  assert.deepEqual(d.rest.map((r) => r.name), ['tanner/signalbox', 'tanner/homelab', 'tanner/dotfiles']);
  assert.deepEqual([d.rest[0].build.state, d.rest[0].build.name], ['failed', 'Release image'], 'one of two builds failed, so that one shows, and a pull request\'s doesn\'t count');
  assert.equal(d.rest[1].build, null);
  assert.ok(d.folder.writable);
  assert.ok(!JSON.stringify(d).includes(TOKEN));
});

test('running a build again', async () => {
  assert.equal((await act('rerun', { name: 'tanner/signalbox', id: '2', failed: true })).status, 200);
  assert.equal((await act('rerun', { name: 'tanner/signalbox', id: '3' })).status, 200);
  assert.deepEqual(hub.state.reruns.map((r) => r[2]), ['rerun-failed-jobs', 'rerun']);
  assert.equal((await act('rerun', { name: '../../user', id: '3' })).status, 400);
  assert.equal((await act('rerun', { name: 'tanner/signalbox', id: '3/x' })).status, 400);
  hub.state.readOnly = true;
  assert.match((await act('rerun', { name: 'tanner/signalbox', id: '3' })).data.error, /Actions: Read and write/);
  hub.state.readOnly = false;
});

test('one build: its jobs, steps and files', async () => {
  const get = (id, name = 'tanner/signalbox') => admin(`/api/github/build?name=${name}&id=${id}`);
  assert.equal((await mom('/api/github/build?name=tanner/signalbox&id=2')).status, 403);
  assert.equal((await get('2/../3')).status, 400);
  assert.equal((await get(2, '../x')).status, 400);
  const b = (await get(2)).data;
  assert.deepEqual([b.state, b.result, b.number, b.by, b.message, b.on], ['failed', 'failed', 72, 'tanner', 'Version 0.121.0', 'v0.116.0']);
  assert.deepEqual(b.jobs.map((j) => [j.name, j.state, j.result]), [['test', 'failed', 'failed'], ['image', 'other', 'skipped']]);
  assert.deepEqual(b.jobs[0].steps.map((s) => s.state), ['ok', 'failed', 'ok']);
  assert.equal(b.jobs[0].to - b.jobs[0].from, 120000);
  assert.ok(b.to > b.from);
  assert.equal((await get(3)).data.files[0].name, 'signalbox-roku');
});

test('a build that GitHub calls queued between two jobs is running, and can be stopped', async () => {
  const iso = (m) => new Date(Date.now() - m * 60000).toISOString();
  hub.state.live = { status: 'queued', conclusion: null };
  hub.state.jobs = [{ id: 400, name: 'test', status: 'completed', conclusion: 'success', started_at: iso(3), completed_at: iso(1) }, { id: 401, name: 'image', status: 'queued', conclusion: null, started_at: iso(0), completed_at: null }];
  (await import('../src/services/github.js')).clearCaches();
  const [first] = (await admin('/api/github/repo?name=tanner/signalbox')).data.builds;
  assert.deepEqual([first.state, first.result, first.done, first.jobs], ['running', 'running', 1, 2]);
  const d = (await admin('/api/github/build?name=tanner/signalbox&id=4')).data;
  assert.deepEqual([d.state, d.to, d.jobs[1].result, d.jobs[1].from], ['running', 0, 'waiting to start', 0]);
  assert.match((await admin('/api/github/joblog?name=tanner/signalbox&job=401')).data.error, /once the job is done/);
  assert.equal((await act('stopbuild', { name: 'tanner/signalbox', id: '4' })).status, 200);
  assert.deepEqual(hub.state.stopped, [4]);
  assert.equal((await admin('/api/github/build?name=tanner/signalbox&id=4')).data.result, 'cancelled', 'seen right away');
  assert.match((await act('stopbuild', { name: 'tanner/signalbox', id: '4' })).data.error, /already done/);
  assert.equal((await act('stopbuild', { name: 'tanner/signalbox', id: '4/x' })).status, 400);
  hub.state.live = null;
  (await import('../src/services/github.js')).clearCaches();
});

test('why a job failed: the step that did, without the token leaving GitHub', async () => {
  const log = (job) => admin(`/api/github/joblog?name=tanner/signalbox&job=${job}`);
  const { data } = await log(201);
  assert.equal(data.step, 'Run npm test');
  assert.deepEqual(data.lines, ['Run npm test', 'npm test', 'ok 1 - fine', 'ok 2 - fine', 'ok 3 - fine', 'not ok 24 - a conflict is <b>noticed</b>', 'Error: Process completed with exit code 1.']);
  assert.equal(data.more, false);
  assert.equal((await log(301)).data.lines.at(-1), 'Post job cleanup.');
  hub.state.logLines = 90000; // about 5 MB
  const long = (await log(201)).data;
  assert.deepEqual([long.lines.length, long.more, long.lines.at(-1)], [250, true, 'Error: Process completed with exit code 1.']);
  hub.state.logLines = 0;
  assert.deepEqual([...new Set(hub.state.logAuth)], ['']);
  hub.state.logAt = 'http://169.254.169.254/x';
  assert.equal((await log(201)).status, 502);
  hub.state.logAt = '';
});

test('copying a repo to the server; the token stays out of it', async () => {
  const r = await act('clone', { name: 'tanner/homelab' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(readFileSync(here('README.md'), 'utf8'), /homelab/);
  assert.ok(!readFileSync(here('.git', 'config'), 'utf8').includes('uthorization'));
  assert.equal((await act('clone', { name: 'tanner/homelab' })).status, 409, 'never over a folder that\'s there');
  for (const name of ['../x', 'a/..', '--upload-pack=x/y z', 'x']) assert.equal((await act('clone', { name })).status, 400, name);
  const gone = await act('clone', { name: 'tanner/nothing' });
  assert.match(gone.data.error, /can't find that repo/);
  assert.deepEqual(readdirSync(REPOS), ['homelab'], 'a failed copy leaves nothing behind');
  const d = await card();
  assert.deepEqual([d.server[0].name, d.server[0].hub.private, d.server[0].branch, d.server[0].upstream], ['tanner/homelab', true, 'main', 'origin/main']);
  assert.ok(!d.rest.some((x) => x.name === 'tanner/homelab'));
});

test('fetch says what\'s waiting, pull gets it', async () => {
  hub.commit('tanner/homelab', { 'compose/plex.yml': 'services: {}\n' }, 'Add Plex');
  assert.equal((await act('fetch')).data.message, '1 commit to pull');
  let r = await repo();
  assert.deepEqual([r.behind, r.ahead, r.incoming[0].title], [1, 0, 'Add Plex']);
  assert.ok(!existsSync(here('compose', 'plex.yml')), 'a fetch changes no files');
  assert.equal((await act('pull')).data.message, 'Pulled 1 commit');
  assert.ok(existsSync(here('compose', 'plex.yml')));
  assert.equal((await act('pull')).data.message, 'Already up to date');
  r = await repo();
  assert.equal(r.behind, 0);
});

test('commit only the picked files, then push', async () => {
  writeFileSync(here('compose', 'caddy.yml'), 'services: { caddy: {} }\n');
  writeFileSync(here('a "new" file é.txt'), 'x');
  writeFileSync(here('.env'), 'PASSWORD=x');
  writeFileSync(here('.env.example'), 'PASSWORD=');
  let r = await repo();
  assert.deepEqual(r.files.map((f) => [f.path, f.kind, f.secret]).sort(), [['.env', 'new', true], ['.env.example', 'new', false], ['a "new" file é.txt', 'new', false], ['compose/caddy.yml', 'changed', false]]);
  assert.equal((await act('commit', { message: ' ', files: ['compose/caddy.yml'] })).status, 400);
  assert.equal((await act('commit', { message: 'x', files: [] })).status, 400);
  assert.equal((await act('commit', { message: 'x', files: ['../../etc/passwd'] })).status, 409);
  assert.equal((await act('commit', { message: 'x', files: ['*'] })).status, 409);
  const done = await act('commit', { message: 'Caddy, and a file', files: ['compose/caddy.yml', 'a "new" file é.txt'] });
  assert.equal(done.data.message, 'Committed 2 files', JSON.stringify(done.data));
  r = await repo();
  assert.deepEqual([r.ahead, r.files.map((f) => f.path).sort()], [1, ['.env', '.env.example']]);
  hub.state.readOnly = true;
  assert.match((await act('push')).data.error, /Contents: Read and write/);
  hub.state.readOnly = false;
  assert.equal((await act('push')).data.message, 'Pushed 1 commit');
  assert.equal(onHub(), 'Caddy, and a file|Tanner|42+tanner@users.noreply.github.com');
  assert.equal((await act('push')).data.message, 'Nothing to push');
  // Deleting works too
  git(here(), 'rm', '-q', '--cached', 'a "new" file é.txt');
  const { rmSync } = await import('node:fs');
  rmSync(here('a "new" file é.txt'));
  assert.equal((await repo()).files.find((f) => f.path.startsWith('a "')).kind, 'deleted');
  assert.equal((await act('commit', { message: 'Remove it', files: ['a "new" file é.txt'] })).status, 200);
  assert.equal((await act('push')).status, 200);
});

test('new commits on both sides: pull puts the server\'s on top, and never loses work', async () => {
  git(join(hub.work, 'homelab'), 'pull', '-q', 'origin', 'main');
  hub.commit('tanner/homelab', { 'from-pc.txt': '1\n' }, 'From the computer');
  writeFileSync(here('from-server.txt'), '1\n');
  await act('commit', { message: 'From the server', files: ['from-server.txt'] });
  assert.match((await act('push')).data.error, /Pull first/);
  writeFileSync(here('README.md'), 'changed\n');
  assert.match((await act('pull')).data.error, /Commit those first/);
  git(here(), 'checkout', '-q', 'README.md');
  assert.equal((await act('pull')).data.message, 'Pulled 1 commit and put your commit on top');
  assert.equal((await act('push')).status, 200);
  assert.match(onHub(), /^From the server/);
  // The same line on both sides: put back exactly as it was
  git(join(hub.work, 'homelab'), 'pull', '-q', 'origin', 'main');
  hub.commit('tanner/homelab', { 'README.md': 'computer\n' }, 'README on the computer');
  writeFileSync(here('README.md'), 'server\n');
  await act('commit', { message: 'README on the server', files: ['README.md'] });
  const was = git(here(), 'rev-parse', 'HEAD');
  assert.match((await act('pull')).data.error, /same lines changed.*nothing was pulled/);
  assert.equal(git(here(), 'rev-parse', 'HEAD'), was);
  assert.equal(readFileSync(here('README.md'), 'utf8'), 'server\n');
  const r = await repo();
  assert.deepEqual([r.midway, r.branch, r.ahead, r.behind], ['', 'main', 1, 1]);
  git(here(), 'reset', '-q', '--hard', 'origin/main');
});

test('a changed file that a pull would overwrite is left alone', async () => {
  hub.commit('tanner/homelab', { 'README.md': 'newer\n' }, 'Newer README');
  writeFileSync(here('README.md'), 'mine\n');
  assert.match((await act('pull')).data.error, /Commit them first/);
  assert.equal(readFileSync(here('README.md'), 'utf8'), 'mine\n');
  git(here(), 'checkout', '-q', 'README.md');
  assert.equal((await act('pull')).status, 200);
});

test('a repo with an SSH address and a new branch goes over https with the token', async () => {
  git(here(), 'remote', 'set-url', 'origin', 'git@github.com:tanner/homelab.git');
  assert.equal((await repo()).name, 'tanner/homelab');
  assert.equal((await act('fetch')).status, 200);
  git(here(), 'checkout', '-q', '-b', 'try-it');
  assert.equal((await repo()).upstream, '');
  assert.match((await act('pull')).data.error, /isn't on GitHub yet/);
  assert.equal((await act('push')).data.message, 'Pushed try-it to GitHub');
  assert.equal((await repo()).upstream, 'origin/try-it');
  git(here(), 'checkout', '-q', 'main');
});

test('hooks don\'t run, and only repos in the folder can be used', async () => {
  const flag = join(REPOS, '.hook-ran');
  mkdirSync(here('.git', 'hooks'), { recursive: true });
  for (const n of ['pre-commit', 'pre-push', 'post-merge']) { writeFileSync(here('.git', 'hooks', n), `#!/bin/sh\ntouch ${flag}\n`); chmodSync(here('.git', 'hooks', n), 0o755); }
  writeFileSync(here('hook.txt'), '1');
  assert.equal((await act('commit', { message: 'Hook?', files: ['hook.txt'] })).status, 200);
  assert.equal((await act('push')).status, 200);
  assert.ok(!existsSync(flag));
  const outside = mkdtempSync(join(tmpdir(), 'sb-out-'));
  git(outside, 'init', '-q');
  symlinkSync(outside, join(REPOS, 'link'));
  assert.deepEqual(repos.list(), ['homelab']);
  for (const dir of ['link', '..', '../x', '/etc', '', 'homelab/../link']) assert.equal((await act('fetch', { dir })).status, 404, dir);
  assert.equal((await act('constructor')).status, 400);
});

test('a slow job goes on by itself, and one repo does one thing at a time', async () => {
  mkdirSync(join(REPOS, 'stacks'));
  git(join(REPOS, 'stacks'), 'clone', '-q', join(hub.root, 'tanner/dotfiles.git'), 'dotfiles');
  assert.deepEqual(repos.list(), ['homelab', 'stacks/dotfiles'], 'one folder deeper works too');
  const [a, b] = await Promise.all([act('fetch'), act('fetch')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal((await act('fetchall')).data.message, 'Fetched 2 repos');
});

test('what git status prints', () => {
  const s = repos.parseStatus('# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -3\x001 .M N... 100644 100644 100644 a b with space.txt\0u UU N... 1 2 3 4 a b c both.txt\0? new file\0');
  assert.deepEqual([s.ahead, s.behind, s.files], [2, 3, [{ path: 'with space.txt', kind: 'changed' }, { path: 'both.txt', kind: 'conflict' }, { path: 'new file', kind: 'new' }]]);
  assert.equal(repos.parseStatus('# branch.oid (initial)\0# branch.head (detached)\0').branch, '');
  for (const f of ['.env', 'app/.env.local', 'id_ed25519', 'certs/site.key', 'secrets.yaml', 'caddy.env']) assert.ok(repos.looksSecret(f), f);
  for (const f of ['.env.example', 'keyboard.md', 'monkey', 'id_ed25519.pub']) assert.ok(!repos.looksSecret(f), f);
  assert.equal(repos.githubName('https://token@github.com/a/b.git'), 'a/b');
  assert.equal(repos.githubName('https://github.com.evil.example/a/b'), '');
});
