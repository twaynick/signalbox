// One download at a time: pause, move up, remove, stop unpacking and retry, in every download client.
// Run: node --test tests/downloads.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS, LOGINS, QB } from './mock.js';
import { LOGINS2 } from './mock2.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-svc-'));
process.env.TZ = 'America/Chicago';

let mocks, server, base, auth;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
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
  const call = async (path, body) => {
    const h = {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
  call.cookie = () => cookie;
  return call;
}
const admin = client();
const mom = client();

test('setup', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
});


const item = (body) => admin('/api/downloads/item', body);
const queue = async () => (await admin('/api/downloads')).data;
const past = async () => (await admin('/api/downloads/history?limit=200')).data.items;
const last = () => mocks.state.dlActs[mocks.state.dlActs.length - 1];

test('every download client connects', async () => {
  const logins = { qbittorrent: QB, ...LOGINS, jdownloader: LOGINS2.jdownloader };
  for (const id of ['sabnzbd', 'nzbget', 'qbittorrent', 'transmission', 'deluge', 'rtorrent', 'jdownloader']) {
    const r = await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], ...(KEYS[id] ? { key: KEYS[id] } : logins[id]) });
    assert.equal(r.status, 200, `${id}: ${r.data.error}`);
  }
  const d = await queue();
  assert.deepEqual(d.errors, []);
  const can = Object.fromEntries(d.items.map((x) => [x.client, x.can.filter((c) => c !== 'replace')]));
  for (const c of ['sabnzbd', 'nzbget', 'qbittorrent', 'transmission', 'deluge']) assert.deepEqual(can[c], ['pause', 'top', 'remove'], c);
  assert.deepEqual(can.rtorrent, ['pause', 'remove']);
  assert.deepEqual(can.jdownloader, ['remove']);
  assert.ok(d.items.every((x) => !('held' in x)));
});

test('only admins, only real downloads, and never "all"', async () => {
  assert.equal((await mom('/api/downloads/item', { client: 'sabnzbd', id: 'SABnzbd_nzo_1', act: 'remove' })).status, 403);
  const before = mocks.state.dlActs.length;
  for (const [client_, id] of [['sabnzbd', 'all'], ['qbittorrent', 'all'], ['nzbget', '999']]) {
    for (const where of ['queue', 'history']) assert.equal((await item({ client: client_, id, act: 'remove', where })).status, 409, `${client_} ${id} ${where}`);
  }
  assert.equal((await item({ client: 'sabnzbd', id: 'SABnzbd_nzo_1,SABnzbd_nzo_2', act: 'remove' })).status, 400);
  assert.equal((await item({ client: 'plex', id: '1', act: 'remove' })).status, 400);
  assert.equal((await item({ client: 'sabnzbd', id: 'SABnzbd_nzo_1', act: 'explode' })).status, 400);
  assert.equal((await item({ client: 'jdownloader', id: '1', act: 'pause' })).status, 400);
  // A torrent that finished since the page was drawn isn't "in the queue": its files are safe
  assert.equal((await item({ client: 'qbittorrent', id: 'b'.repeat(40), act: 'remove' })).status, 409);
  assert.equal(mocks.state.dlActs.length, before, 'nothing reached a client');
});

test('pause, resume and move to the top, one at a time', async () => {
  const ids = { sabnzbd: 'SABnzbd_nzo_2', nzbget: '41', qbittorrent: 'a'.repeat(40), transmission: 'a1'.repeat(20), deluge: 'c3'.repeat(20) };
  for (const [client_, id] of Object.entries(ids)) {
    const find = async () => (await queue()).items.find((x) => x.client === client_ && x.id === id);
    assert.equal((await item({ client: client_, id, act: 'pause' })).data.message, 'Paused', client_);
    const held = await find();
    assert.equal(held.state, 'paused', client_);
    assert.equal(held.can[0], 'resume', client_);
    assert.equal((await item({ client: client_, id, act: 'resume' })).data.message, 'Resumed', client_);
    assert.equal((await find()).can[0], 'pause', client_);
    assert.equal((await item({ client: client_, id, act: 'top' })).data.message, 'Moved to the top', client_);
  }
  assert.equal((await queue()).items[0].id, 'SABnzbd_nzo_2', 'SABnzbd put it first');
  mocks.state.qbQueueing = false;
  assert.match((await item({ client: 'qbittorrent', id: ids.qbittorrent, act: 'top' })).data.error, /Torrent Queueing/);
  assert.equal((await item({ client: 'rtorrent', id: 'AAAA1111', act: 'resume' })).status, 200);
  assert.deepEqual(mocks.state.dlActs.slice(-2), ['rt:d.start:AAAA1111', 'rt:d.resume:AAAA1111']);
});

test('remove from the queue takes the half-finished files along', async () => {
  const jobs = [
    ['sabnzbd', 'SABnzbd_nzo_2', 'sab:delete:SABnzbd_nzo_2:1'], ['nzbget', '41', 'nzbget:GroupFinalDelete:41'],
    ['transmission', 'a1'.repeat(20), `tr:torrent-remove:${'a1'.repeat(20)}:true`], ['deluge', 'c3'.repeat(20), `deluge:remove:${'c3'.repeat(20)}:true`],
    ['rtorrent', 'AAAA1111', 'rt:d.erase:AAAA1111'],
  ];
  for (const [client_, id, said] of jobs) {
    const r = await item({ client: client_, id, act: 'remove' });
    assert.equal(r.status, 200, `${client_}: ${r.data.error}`);
    assert.equal(last(), said);
    assert.equal((await queue()).items.some((x) => x.client === client_ && x.id === id), false, client_);
  }
  assert.equal((await item({ client: 'jdownloader', id: '2', act: 'remove' })).status, 200);
  const jd = mocks.state.v2.jd.calls.find((c) => c.path === '/downloadsV2/cleanup');
  assert.deepEqual(jd.params, ['[2]', '[]', 'DELETE_ALL', 'REMOVE_LINKS_AND_DELETE_FILES', 'SELECTED']);
  assert.equal((await queue()).items.some((x) => x.client === 'jdownloader' && x.id === '2'), false);
});

test('what Radarr or Sonarr asked for can be blocked, so they look for another', async () => {
  const d = await queue();
  const movie = d.items.find((x) => x.id === 'SABnzbd_nzo_1');
  assert.equal(movie.by, 'Radarr');
  assert.ok(movie.can.includes('replace'));
  const r = await item({ client: 'sabnzbd', id: movie.id, act: 'replace' });
  assert.match(r.data.message, /Radarr is looking for another one/);
  assert.deepEqual(mocks.state.dlActs.slice(-2), ['radarr:block:901:true:false', 'sab:delete:SABnzbd_nzo_1:1'], 'and out of the client, if Radarr left it there');
  mocks.state.autoRedownload = false;
  const show = d.items.find((x) => x.client === 'qbittorrent');
  assert.equal(show.by, 'Sonarr', 'matched by name when there is no download id');
  assert.match((await item({ client: 'qbittorrent', id: show.id, act: 'replace' })).data.message, /won't search by itself/);
  assert.equal(last(), 'qb:delete:aaaa:true');
});

test('stop unpacking', async () => {
  const pp = (await queue()).postProcessing;
  assert.deepEqual(pp.find((x) => x.client === 'sabnzbd').can, ['stop']);
  assert.deepEqual(pp.find((x) => x.client === 'qbittorrent').can, []);
  assert.equal((await item({ client: 'sabnzbd', id: 'SABnzbd_nzo_h1', act: 'stop', where: 'post' })).data.message, 'Stopped');
  assert.equal(last(), 'sab:cancel_pp:SABnzbd_nzo_h1');
  assert.equal((await item({ client: 'nzbget', id: '40', act: 'stop', where: 'post' })).status, 200);
  assert.equal(last(), 'nzbget:PostDelete:40');
});

test('history: remove keeps the files unless asked, and failed ones can be tried again', async () => {
  const h = await past();
  assert.ok(h.every((x) => x.id && x.can.includes('remove')));
  assert.deepEqual([...new Set(h.filter((x) => x.files).map((x) => x.client))].sort(), ['deluge', 'jdownloader', 'qbittorrent', 'transmission']);
  assert.deepEqual(h.filter((x) => x.can.includes('retry')).map((x) => x.name).sort(), ['Broken.Movie.2023.1080p', 'Broken.Upload.2024']);
  const gone = async (b, said) => { const r = await item({ ...b, where: 'history' }); assert.equal(r.status, 200, r.data.error); assert.equal(last(), said); };
  await gone({ client: 'sabnzbd', id: 'SABnzbd_nzo_h2', act: 'remove' }, 'sab:history:SABnzbd_nzo_h2:');
  await gone({ client: 'sabnzbd', id: 'SABnzbd_nzo_h3', act: 'retry' }, 'sab:retry:SABnzbd_nzo_h3');
  await gone({ client: 'nzbget', id: '38', act: 'retry' }, 'nzbget:HistoryRedownload:38');
  await gone({ client: 'nzbget', id: '39', act: 'remove' }, 'nzbget:HistoryDelete:39');
  await gone({ client: 'qbittorrent', id: 'b'.repeat(40), act: 'remove' }, 'qb:delete:bbbb:false');
  await gone({ client: 'transmission', id: 'b2'.repeat(20), act: 'remove', files: true }, `tr:torrent-remove:${'b2'.repeat(20)}:true`);
  await gone({ client: 'deluge', id: 'd4'.repeat(20), act: 'remove' }, `deluge:remove:${'d4'.repeat(20)}:false`);
  await gone({ client: 'rtorrent', id: 'BBBB2222', act: 'remove', files: true }, 'rt:d.erase:BBBB2222');
  assert.deepEqual((await past()).map((x) => x.name).sort(), ['Podcast episode 12.mp3', 'Severance.S02E04.1080p']);
});
