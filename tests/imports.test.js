// Downloads Radarr and Sonarr can't import by themselves, their own warnings, and problems reported in Seerr.
// Run: node --test tests/imports.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, addStuck, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-imp-'));

let mocks, server, base, auth, imports, services, state;

before(async () => {
  mocks = await startMocks();
  state = mocks.state;
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = 'off';
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  imports = await import('../src/imports.js');
  services = await import('../src/services/index.js');
  imports._pace.poll = 20;
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

function client() {
  let cookie = '';
  return async (path, body) => {
    const h = {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
const admin = client();
const mom = client();
const until = async (job, busy) => {
  for (let i = 0; i < 200; i++) {
    const { data } = await admin(`/api/stuck/job/${job}`);
    if (!busy.includes(data.status)) return data;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still busy');
};
const open = async (app, queueId) => { const r = await admin('/api/stuck', { app, queueId }); assert.equal(r.status, 200, r.data.error); return until(r.data.job, ['reading']); };
const lastImport = () => state.commands.filter((c) => c.name === 'ManualImport').at(-1);

test('setup', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['radarr', 'sonarr', 'sabnzbd', 'seerr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  addStuck(state);
  services.clearAllCaches();
});

test('The Downloads list says which ones need a person, also ones it can\'t match', async () => {
  const { data } = await admin('/api/downloads');
  const by = Object.fromEntries(data.imports.map((x) => [x.queueId || x.name, x]));
  assert.equal(by[911].stage, 'Needs a manual import');
  assert.ok(by[912], 'the one without a movie is there too');
  assert.equal(data.imports.filter((x) => x.client === 'sonarr' && x.queueId).length, 1, 'a pack is one line');
  assert.equal(data.imports.at(-1).queueId, undefined, 'one that\'s importing by itself has no button, and comes last');
  assert.equal(data.items.find((x) => x.name.startsWith('Conclave')).by, 'Radarr');
});

test('Only for admins, and only for something that\'s really stuck', async () => {
  for (const [path, body] of [['/api/stuck', { app: 'radarr', queueId: 911 }], ['/api/stuck/remove', { app: 'radarr', queueId: 911 }], ['/api/arr/health'], ['/api/problems'], ['/api/problems/12', { message: 'x' }]]) assert.equal((await mom(path, body)).status, 403, path);
  assert.equal((await admin('/api/stuck', { app: 'radarr', queueId: 901 })).status, 409, 'still downloading');
  assert.equal((await admin('/api/stuck', { app: 'radarr', queueId: 4 })).status, 409);
  assert.equal((await admin('/api/stuck', { app: 'constructor', queueId: 911 })).status, 400);
  assert.equal((await admin('/api/stuck/remove', { app: 'radarr', queueId: 901 })).status, 409, 'a running download can\'t be removed this way');
  assert.ok(state.movieQueue.some((r) => r.id === 901));
});

test('A movie Radarr already knows: the sample stays behind', async () => {
  const j = await open('radarr', 911);
  assert.equal(j.status, 'ready');
  assert.match(j.problem[0], /matched to movie by ID/);
  assert.deepEqual(j.files.map((f) => [f.name, f.pick, f.why]), [['conclave.mkv', true, []], ['sample.mkv', false, ['Sample']]]);
  assert.ok(!JSON.stringify(j).includes('/data/downloads/complete/Conclave'), 'paths stay on the server');
  assert.equal((await admin(`/api/stuck/job/${j.job}/start`, { files: [] })).status, 400);
  assert.equal((await admin(`/api/stuck/job/${j.job}/start`, { files: [7] })).status, 400);
  const two = await admin(`/api/stuck/job/${j.job}/start`, { files: [0, 1] });
  assert.match(two.data.error, /same movie/);

  // Radarr says "completed" even when the file didn't get in
  const path = '/data/downloads/complete/Conclave.2024.PROPER/conclave.mkv';
  state.manualFails.add(path);
  assert.equal((await admin(`/api/stuck/job/${j.job}/start`, { files: [0] })).data.status, 'importing');
  assert.equal((await admin(`/api/stuck/job/${j.job}/start`, { files: [0] })).status, 409, 'not twice');
  const bad = await until(j.job, ['importing']);
  assert.equal(bad.status, 'ready');
  assert.match(bad.error, /couldn't import it/);

  state.manualFails.clear();
  await admin(`/api/stuck/job/${j.job}/start`, { files: [0] });
  const ok = await until(j.job, ['importing']);
  assert.equal(ok.status, 'done');
  assert.deepEqual(ok.result, { imported: 1, left: [] });
  const c = lastImport();
  assert.equal(c.importMode, 'auto');
  assert.deepEqual(c.files.map((f) => [f.path, f.movieId, f.downloadId, f.quality.quality.name, f.languages[0].name]), [[path, 1, 'SABnzbd_nzo_stuck1', 'WEBDL-1080p', 'English']]);
  assert.ok(!(await admin('/api/downloads')).data.imports.some((x) => x.queueId === 911), 'gone from the list right away');
  assert.equal((await admin('/api/stuck', { app: 'radarr', queueId: 911 })).status, 409);
});

test('One Radarr can\'t place: pick the movie, and Radarr looks at it again', async () => {
  const j = await open('radarr', 912);
  assert.equal(j.files[0].target, null);
  assert.match((await admin(`/api/stuck/job/${j.job}/start`, { files: [0] })).data.error, /which movie/);
  assert.deepEqual((await admin('/api/stuck/find/movie?q=conc')).data.items.map((x) => x.title), ['Conclave'], 'ones without a file are found too');
  const f = (await admin(`/api/stuck/job/${j.job}/file`, { n: 0, targetId: 6 })).data;
  assert.equal(f.target.title, 'Wicked');
  assert.equal(f.replaces, true, 'there\'s a file for it already');
  assert.deepEqual([f.why, f.pick, f.languages], [['Not an upgrade for existing file'], false, ['English']]);
  assert.equal((await admin(`/api/stuck/job/${j.job}/file`, { n: 3, targetId: 6 })).status, 409);
  assert.equal((await admin(`/api/stuck/job/${j.job}/file`, { n: 0, targetId: 'x' })).status, 400);
  await admin(`/api/stuck/job/${j.job}/start`, { files: [0] });
  assert.equal((await until(j.job, ['importing'])).status, 'done', 'the admin decides, whatever Radarr has against it');
  assert.equal(lastImport().files[0].movieId, 6);
});

test('Episodes: one is known, the other is picked', async () => {
  const j = await open('sonarr', 921);
  assert.deepEqual(j.files.map((f) => [f.ready, f.pick, f.episodes.map((e) => e.number)]), [[true, true, [5]], [false, false, []]]);
  const eps = (await admin('/api/stuck/episodes/10')).data.episodes;
  assert.equal(eps[0].number, 1);
  assert.equal(eps.length, 8);
  // Only episodes of that show count
  assert.deepEqual((await admin(`/api/stuck/job/${j.job}/file`, { n: 1, targetId: 10, episodeIds: [402] })).data.episodes, []);
  let f = (await admin(`/api/stuck/job/${j.job}/file`, { n: 1, targetId: 10, episodeIds: [305] })).data;
  assert.match((await admin(`/api/stuck/job/${j.job}/start`, { files: [0, 1] })).data.error, /same episode/);
  f = (await admin(`/api/stuck/job/${j.job}/file`, { n: 1, targetId: 10, episodeIds: [306, 307] })).data;
  assert.deepEqual(f.episodes.map((e) => e.number), [6, 7]);
  await admin(`/api/stuck/job/${j.job}/start`, { files: [0, 1] });
  state.manualFails.add('/data/downloads/complete/bear/bear.special.mkv');
  const done = await until(j.job, ['importing']);
  assert.equal(done.status, 'done');
  assert.deepEqual(lastImport().files.map((x) => [x.seriesId, x.episodeIds, x.releaseType]), [[10, [305], 'singleEpisode'], [10, [306, 307], 'unknown']]);
  state.manualFails.clear();
});

test('Nothing in it, Radarr can\'t read it, or give up on it', async () => {
  const j = await open('radarr', 913);
  assert.deepEqual([j.status, j.files], ['ready', []]);
  state.manualDown = true;
  const bad = await open('radarr', 913);
  state.manualDown = false;
  assert.equal(bad.status, 'failed');
  assert.match(bad.error, /Radarr says: Access to the path is denied/);
  const queue = state.movieQueue;
  assert.match((await admin('/api/stuck/remove', { app: 'radarr', queueId: 913, replace: true })).data.message, /looking for another/);
  assert.equal(state.dlActs.at(-1), 'radarr:block:913:true:false');
  state.movieQueue = queue; // Radarr's list is a bit behind
  assert.ok(!(await admin('/api/downloads')).data.imports.some((x) => x.queueId === 913));
  assert.equal((await admin('/api/stuck', { app: 'radarr', queueId: 913 })).status, 409);
  imports._settled.clear();
  assert.equal((await admin('/api/stuck/remove', { app: 'radarr', queueId: 913 })).data.message, 'Removed');
  assert.equal(state.dlActs.at(-1), 'radarr:block:913:false:true');
  assert.equal((await admin('/api/stuck/job/nope')).status, 404);
});

test('What Radarr and Sonarr say is wrong with themselves', async () => {
  const alerts = await import('../src/alerts.js');
  const { data } = await admin('/api/arr/health');
  assert.deepEqual(data.items.map((x) => [x.app, x.level, x.source]), [['sonarr', 'bad', 'RootFolderCheck'], ['radarr', 'warn', 'IndexerStatusCheck'], ['radarr', 'warn', 'UpdateCheck']]);
  alerts.reset();
  const bell = (await admin('/api/alerts')).data.alerts;
  assert.deepEqual(bell.filter((a) => a.key.startsWith('health:')).map((a) => [a.title, a.level]), [['Sonarr says something\'s wrong', 'bad'], ['Radarr says something\'s wrong', 'warn']], 'a new version isn\'t trouble');
  const after = (await admin('/api/arr/health/check', {})).data;
  assert.deepEqual(after.items.map((x) => x.source), ['RootFolderCheck', 'UpdateCheck'], 'a fixed one is gone after checking again');
});

test('Problems people reported in Seerr: read, answer, mark as fixed', async () => {
  const { data } = await admin('/api/problems');
  assert.deepEqual(data.items.map((x) => [x.id, x.title, x.about, x.season, x.episode, x.replies, x.who.name]), [[12, 'The Bear', 'subtitles', 4, 2, 0, 'Mom'], [11, 'Nosferatu', 'video', null, null, 1, 'Grandpa Joe']]);
  assert.equal(data.items[0].link, '#/show/10/season/4');
  assert.ok(data.items[0].who.id, 'Mom is matched to Mom here');
  assert.equal((await admin('/api/problems?show=resolved')).data.items[0].id, 9);
  const one = (await admin('/api/problems/11')).data;
  assert.deepEqual(one.comments.map((c) => c.who), ['Grandpa Joe', 'Tanner']);
  assert.equal((await admin('/api/problems/11', { message: '  ' })).status, 400);
  assert.equal((await admin('/api/problems/11', {})).status, 400);
  const said = (await admin('/api/problems/11', { message: 'Got a new copy.', open: false })).data;
  assert.equal(said.open, false);
  assert.equal(said.comments.at(-1).message, 'Got a new copy.');
  assert.deepEqual((await admin('/api/problems')).data.items.map((x) => x.id), [12]);
  assert.equal((await admin('/api/problems/11', { open: true })).data.open, true);
  assert.equal((await admin('/api/problems/404')).status, 404);
  state.seerrOld = true;
  services.clearAllCaches();
  assert.deepEqual((await admin('/api/problems')).data.items, [], 'an old Overseerr without them');
  state.seerrOld = false;
  services.clearAllCaches();
});

test('A new report is sent once, with the way to it', async () => {
  const alerts = await import('../src/alerts.js');
  assert.equal((await admin('/api/settings/services/ntfy/save', { url: mocks.urls.ntfy, key: KEYS.ntfy, topics: 'alerts', alertTopic: 'alerts' })).status, 200);
  const tick = async () => { services.clearAllCaches(); return alerts.check(); };
  alerts.reset();
  await tick();
  assert.ok(!(await tick()).some((t) => /reported/.test(t)), 'ones that were there already aren\'t news');
  state.seerrIssues.push({ ...state.seerrIssues[0], id: 13, status: 1, comments: [{ id: 30, message: 'No sound', createdAt: new Date().toISOString(), user: { id: 3 } }] });
  assert.deepEqual((await tick()).filter((t) => /reported/.test(t)), ['Mom reported a problem: The Bear']);
  assert.ok(!(await tick()).some((t) => /reported/.test(t)));
  assert.ok((await admin('/api/alerts')).data.alerts.some((a) => a.href === '#/requests?problem=13'));
  // An error from Radarr has to last, and says so once
  state.arrHealth.movie.push({ source: 'ImportMechanismCheck', type: 'error', message: 'Enable Completed Download Handling' });
  const said = [];
  for (let i = 0; i < 7; i++) said.push(...await tick());
  assert.deepEqual(said, ['Radarr says something\'s wrong']);
});
