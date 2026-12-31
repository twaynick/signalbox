// Now playing: music on Plex and Jellyfin, and stopping someone's stream.
// Run: node --test tests/playing.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-play-'));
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
  return async (path, body) => {
    const h = cookie ? { Cookie: cookie } : {};
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
const admin = client();
const mom = client();
const media = () => import('../src/services/media.js');
const playing = async () => { (await media()).clearCaches(); return (await admin('/api/live')).data.playing.sessions; };
const reset = () => Object.assign(mocks.state, { stopped: [], stops: [], stopIgnored: false, noPlexPass: false });

test('setup', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['plex', 'jellyfin', 'emby', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
});

test('music on Plex and Jellyfin is listed with its artist and album', async () => {
  mocks.state.music = true;
  const all = await playing();
  assert.equal(all.length, 5);
  const p = all.find((x) => x.id === 'plex-9');
  assert.deepEqual([p.kind, p.title, p.detail, p.quality, p.method, p.user, p.device, p.kbps, p.square, p.link], ['music', 'Weird Fishes/Arpeggi', 'Radiohead · In Rainbows', 'FLAC 920 kbps', 'Direct Play', 'dad', 'Kitchen speaker', 920, true, null]);
  assert.equal(p.poster, `/api/img/plex?path=${encodeURIComponent('/library/metadata/902/thumb/1')}`);
  const j = all.find((x) => x.id === 'jf-s2');
  assert.deepEqual([j.kind, j.title, j.detail, j.quality, j.user, j.link], ['music', 'Kyoto', 'Phoebe Bridgers · Punisher', 'FLAC 912 kbps', 'jake', null]);
  assert.equal(j.poster, `/api/img/jellyfin?id=${'7'.repeat(32)}`);
  assert.equal(j.canStop, false, 'an app that takes no commands has no Stop');
  assert.ok(all.filter((x) => x.id !== 'jf-s2').every((x) => x.canStop));
  assert.ok(all.every((x) => !('stopId' in x)));
});

test('only an admin can stop a stream', async () => {
  assert.equal((await mom('/api/playing/stop', { id: 'plex-7', item: '551' })).status, 403);
  assert.deepEqual(mocks.state.stops, []);
});

test('Plex ends the stream with the message', async () => {
  const r = await admin('/api/playing/stop', { id: 'plex-7', item: '551', message: ' Bedtime \n now ' });
  assert.deepEqual([r.status, r.data], [200, { stopped: true }]);
  assert.deepEqual(mocks.state.stops, [{ server: 'plex', id: 'plexvideo7', text: 'Bedtime now' }]);
  assert.ok(!(await playing()).some((x) => x.id === 'plex-7'));
  assert.deepEqual((await admin('/api/playing/stop', { id: 'plex-7', item: '551' })).data, { stopped: true }, 'already over is fine');
  assert.equal(mocks.state.stops.length, 1);
  reset();
});

test('Plex without Plex Pass says why', async () => {
  mocks.state.noPlexPass = true;
  const r = await admin('/api/playing/stop', { id: 'plex-7', item: '551' });
  assert.equal(r.status, 502);
  assert.match(r.data.error, /Plex Pass/);
  reset();
});

test('Jellyfin and Emby show the message, then stop', async () => {
  for (const [id, item, server, sid] of [['jf-s1', 'c'.repeat(32), 'jellyfin', 's1'], ['emby-e1', '777', 'emby', 'e1']]) {
    assert.deepEqual((await admin('/api/playing/stop', { id, item, message: 'Dinner & bed' })).data, { stopped: true });
    assert.deepEqual(mocks.state.stops, [{ server, id: sid, text: 'Dinner & bed' }, { server, id: sid, stop: true }]);
    reset();
  }
});

test('an app that ignores it is reported as still playing', async () => {
  mocks.state.stopIgnored = true;
  assert.deepEqual((await admin('/api/playing/stop', { id: 'jf-s1', item: 'c'.repeat(32) })).data, { stopped: false });
  reset();
});

test('nothing else gets stopped by mistake', async () => {
  const moved = await admin('/api/playing/stop', { id: 'jf-s1', item: 'd'.repeat(32) });
  assert.equal(moved.status, 409);
  assert.match(moved.data.error, /Paddington in Peru is playing there now/);
  assert.equal((await admin('/api/playing/stop', { id: 'jf-s2', item: '8'.repeat(32) })).status, 409);
  for (const id of ['nd-3-mf-1', 'sb-1', '', '../x']) assert.equal((await admin('/api/playing/stop', { id })).status, 400);
  assert.deepEqual(mocks.state.stops, []);
});
