// Watch progress to and from Plex and Jellyfin.
// Run: node --test tests/watch.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, addWatch, KEYS, MOM_PLEX } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-watch-'));
process.env.SB_WATCH_SEND_MS = '100';

let mocks, server, base, store, auth, w;
const T = 'a1'.repeat(16); // tanner in Jellyfin
const M = 'b2'.repeat(16); // Mom

before(async () => {
  mocks = await startMocks();
  w = mocks.state.watch;
  addWatch(mocks.state);
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_PLEX_TV = mocks.urls.plexTv;
  store = await import('../src/store.js');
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
const mine = (uid = 1) => store.get().progress[uid] || {};
const plex = (ref) => w.plex.find((m) => m.ratingKey === ref);
const jf = (name) => w.jellyfin.find((m) => m.Name === name);
const until = async (fn, what) => {
  for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); }
  assert.fail(`never happened: ${what}`);
};
const syncNow = (uid = 1) => admin(`/api/people/${uid}/sync`, {});

test('a half-watched episode in Plex and a half-watched movie in Jellyfin show in Continue watching', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr', 'jellyfin', 'plex']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200, id);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });

  const { items } = (await admin('/api/continue')).data.watching;
  assert.deepEqual(items.map((x) => [x.kind, x.title, x.pct]), [['movie', 'Wicked', 28], ['episode', 'Severance', 50]]);
  assert.match(items[1].detail, /^S2 · E3/);
  assert.equal(items[0].left, 6900);
});

test('the library and its pages show it too, with watched marks', async () => {
  assert.equal((await admin('/api/library/movie/6')).data.progress.pos, 2700);
  assert.equal((await admin('/api/library/movie/2')).data.progress.done, true, 'watched in Plex');
  assert.equal((await admin('/api/library/movie/5')).data.progress.done, true, 'watched in Jellyfin, which gave no date');
  const show = (await admin('/api/library/show/11')).data;
  assert.deepEqual(show.episodes.map((e) => (e.progress ? e.progress.done || e.progress.pos : null)), [true, true, 1500, null]);
  assert.deepEqual(w.writes, [], 'reading changes nothing in Plex or Jellyfin');
});

test('only the person it belongs to gets it', async () => {
  assert.equal((await mom('/api/continue')).data.watching.items.length, 0);
  jf('Wicked').users[M] = { PlaybackPositionTicks: 600e7, LastPlayedDate: new Date().toISOString() };
  assert.equal((await syncNow(2)).data.now.length, 1, 'Mom is matched by name in Jellyfin; Plex is the admin\'s');
  assert.equal(mine(2)['movie:6'].pos, 600);
  assert.equal(mine(1)['movie:6'].pos, 2700);
});

test('watching in SignalBox goes to both, and doesn\'t bounce back', async () => {
  await admin('/api/progress', { key: 'movie:6', pos: 4000, dur: 9600 });
  await until(() => plex('900').viewOffset === 4000000 && jf('Wicked').users[T].PlaybackPositionTicks === 4000e7, 'position in both');
  await admin('/api/progress', { key: 'episode:403', pos: 2990, dur: 3000 });
  await until(() => plex('913').viewCount === 1 && !plex('913').viewOffset && (w.jellyfin.find((x) => x.IndexNumber === 3).users[T] || {}).Played, 'finished in both');
  assert.equal(jf('Wicked').users[M].PlaybackPositionTicks, 600e7, 'Mom\'s stays hers');
  const n = w.writes.length;
  await syncNow();
  assert.equal(mine()['movie:6'].pos, 4000);
  assert.equal(mine()['movie:6'].from, undefined);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(w.writes.length, n);
  const next = (await admin('/api/continue')).data.watching.items.find((x) => x.kind === 'episode');
  assert.match(next.detail, /^S2 · E4/, 'on to the next episode');
});

test('the newest one wins, and something older on a server doesn\'t overwrite it', async () => {
  const at = Math.floor(Date.now() / 1000);
  Object.assign(plex('914'), { viewOffset: 100000, lastViewedAt: at - 5000 });
  await admin('/api/progress', { key: 'episode:404', pos: 900, dur: 3000 });
  await until(() => plex('914').viewOffset === 900000, 'newer position in Plex');
  Object.assign(plex('901'), { viewOffset: 600000, lastViewedAt: at + 1 }); // started again in Plex
  await syncNow();
  assert.equal(mine()['episode:404'].pos, 900);
  assert.equal(mine()['movie:2'].pos, 600);
  assert.equal(mine()['movie:2'].done, false);
});

test('marked unwatched on either side: gone on the other, and it stays gone', async () => {
  await admin('/api/progress/clear', { key: 'movie:2' });
  await until(() => !plex('901').viewOffset && !plex('901').viewCount, 'unwatched in Plex');
  assert.equal(mine()['movie:2'], undefined);

  assert.equal(mine()['episode:401'].from, 'plex');
  delete plex('911').viewCount; delete plex('911').lastViewedAt;
  const gone = w.plex.findIndex((x) => x.ratingKey === '912');
  const [kept] = w.plex.splice(gone, 1); // deleted from Plex isn't the same as unwatched
  await syncNow();
  assert.equal(mine()['episode:401'], undefined);
  assert.equal(mine()['episode:402'].done, true);
  w.plex.push(kept);
});

test('with sending off, SignalBox keeps its progress to itself, and cleared things don\'t come back', async () => {
  await admin('/api/people/1', { links: { watchSend: false } });
  const n = w.writes.length;
  await admin('/api/progress', { key: 'movie:5', pos: 50, dur: 6960 });
  await admin('/api/progress/clear', { key: 'movie:6' });
  await new Promise((r) => setTimeout(r, 900));
  await syncNow();
  assert.equal(w.writes.length, n);
  assert.equal(mine()['movie:6'], undefined, 'still half-watched on both servers, but cleared here');
  await admin('/api/people/1', { links: { watchSend: true } });
});

test('Jellyfin before 10.9 gets the older addresses', async () => {
  w.jellyfinOld = true;
  await mom('/api/progress', { key: 'movie:6', pos: 1000, dur: 9600 });
  await until(() => jf('Wicked').users[M].PlaybackPositionTicks === 1000e7, 'old address, position');
  await mom('/api/progress/mark', { kind: 'movie', id: 6, watched: true });
  await until(() => jf('Wicked').users[M].Played === true, 'old address, watched');
  w.jellyfinOld = false;
});

test('a server that\'s down says so in People, keeps what\'s here, and gets it later', async () => {
  const before = JSON.stringify(mine());
  w.jellyfinDown = true;
  const r = await syncNow();
  assert.match(r.data.now.find((x) => x.server === 'jellyfin').error, /Jellyfin answered 500/);
  assert.equal(r.data.now.find((x) => x.server === 'plex').error, '');
  assert.equal(JSON.stringify(mine()), before);
  assert.equal((await admin('/api/continue')).status, 200);
  w.jellyfinDown = false;
  assert.equal((await syncNow()).data.now.find((x) => x.server === 'jellyfin').error, '');
});

test('a big Plex history is read page by page, also when Plex ignores the sort order', async () => {
  const many = Array.from({ length: 450 }, (_, i) => ({ type: 'movie', ratingKey: String(5000 + i), title: `Old ${i}`, year: 1990, duration: 6e6, Guid: [], ...(i % 2 ? { viewCount: 1, lastViewedAt: 1600000000 + i } : {}) }));
  w.plex.unshift(...many);
  delete store.get().progress[1]['episode:402'];
  w.plexIgnoresSort = true;
  await syncNow();
  assert.equal(mine()['episode:402'].done, true);
  w.plexIgnoresSort = false;
  w.plex.splice(0, many.length);
});

test('picking another account or Off takes away what came from the old one', async () => {
  assert.ok(Object.values(mine()).some((p) => p.from === 'plex'));
  assert.equal((await admin('/api/people/1', { links: { watchPlex: 'nope' } })).status, 400);
  await admin('/api/people/1', { links: { watchPlex: 'off' } });
  assert.ok(!Object.values(mine()).some((p) => p.from === 'plex'));
  assert.ok(mine()['episode:404'], 'watched in SignalBox: stays');
  const o = (await admin('/api/people/links')).data.watch.people.find((x) => x.id === 1);
  assert.equal(o.plex, 'off');
  assert.deepEqual(o.now.map((x) => x.server), ['jellyfin']);
  assert.equal((await mom('/api/people/2/sync', {})).status, 403);
});

test('Off stays off when they open Home', async () => {
  await admin('/api/continue');
  await new Promise((r) => setTimeout(r, 300));
  store.get().watch[1].jellyfin.at = 0;
  const { sync } = await import('../src/watchsync.js');
  await sync({ id: 1 }); // a request only passes part of the person along
  assert.ok(!Object.values(mine()).some((p) => p.from === 'plex'));
  await admin('/api/people/1', { links: { watchPlex: 'auto' } });
});

const signIn = async (who, token, at = '/api/me/plex') => {
  const r = await who(`${at}/start`, {});
  assert.equal(r.status, 200);
  assert.match(r.data.url, /^https:\/\/app\.plex\.tv\/auth#\?clientID=[0-9a-f-]{36}&code=code-\d+/);
  assert.equal((await who(`${at}/check`, {})).data.waiting, true);
  [...w.plexTvPins.values()].at(-1).authToken = token;
  return who(`${at}/check`, {});
};

test('a friend connects their own Plex account, and their progress syncs both ways', async () => {
  const at = Math.floor(Date.now() / 1000) - 60;
  w.plexMom.push(
    { type: 'movie', ratingKey: '901', title: 'Paddington in Peru', year: 2024, duration: 6360000, Guid: [{ id: 'tmdb://516729' }], viewOffset: 1200000, lastViewedAt: at },
    { type: 'movie', ratingKey: '905', title: 'Back to the Future', year: 1985, duration: 6960000, Guid: [{ id: 'tmdb://105' }] });
  assert.deepEqual((await mom('/api/me/plex')).data, { available: true, connected: false, name: '', sync: null });
  const r = await signIn(mom, MOM_PLEX.account);
  assert.equal(r.data.linked, true);
  assert.equal(r.data.name, 'momflix');
  await until(() => (mine(2)['movie:2'] || {}).pos === 1200, 'her Plex progress here');
  await mom('/api/progress', { key: 'movie:5', pos: 700, dur: 6960 });
  await until(() => w.plexMom[1].viewOffset === 700000, 'her SignalBox progress in her Plex');
  assert.ok(!w.writes.some((x) => /^plex \w+ 905/.test(x)), 'nothing on the admin\'s Plex');
  assert.notEqual((mine(1)['movie:2'] || {}).pos, 1200);
});

test('no keys leave the server, and the one to her whole Plex account isn\'t kept', async () => {
  const saved = JSON.stringify(store.get());
  assert.ok(saved.includes(MOM_PLEX.server));
  assert.ok(!saved.includes(MOM_PLEX.account));
  for (const [who, path] of [[mom, '/api/me'], [mom, '/api/me/plex'], [admin, '/api/people'], [admin, '/api/people/links']]) assert.ok(!JSON.stringify((await who(path)).data).includes(MOM_PLEX.server), path);
});

test('an account without access to this server is told so, and a key Plex drops says to connect again', async () => {
  const no = await signIn(admin, 'stranger-token');
  assert.equal(no.status, 400);
  assert.match(no.data.error, /stranger can't open this Plex server/);
  assert.equal((await admin('/api/me/plex')).data.connected, false);
  w.momSignedOut = true;
  await syncNow(2);
  assert.match((await mom('/api/me/plex')).data.sync.error, /Connect Plex again/);
  w.momSignedOut = false;
});

test('disconnecting takes her Plex progress away again, not what she watched here', async () => {
  await mom('/api/me/plex/disconnect', {});
  assert.equal(mine(2)['movie:2'], undefined);
  assert.equal(mine(2)['movie:5'].pos, 700);
  assert.ok(!JSON.stringify(store.get()).includes(MOM_PLEX.server));
  assert.equal((await mom('/api/me/plex')).data.connected, false);
});

test('an admin can connect someone\'s Plex for them, but not their own account by mistake', async () => {
  const wrong = await signIn(admin, 'owner-token', '/api/people/2/plex');
  assert.equal(wrong.status, 400);
  assert.match(wrong.data.error, /signed in as tannerplex, the account that owns the server\. Nothing was changed/);
  assert.equal((await mom('/api/me/plex')).data.connected, false);
  const r = await signIn(admin, MOM_PLEX.account, '/api/people/2/plex');
  assert.equal(r.data.name, 'momflix');
  await until(() => (mine(2)['movie:2'] || {}).pos === 1200, 'synced before she ever opens SignalBox');
  const p = (await admin('/api/people/links')).data.watch.people;
  assert.equal(p.find((x) => x.id === 2).plexName, 'momflix');
  assert.ok(!JSON.stringify(p).includes(MOM_PLEX.server));
  await admin('/api/people', { displayName: 'Jake', username: 'jake', password: 'jake-password-1' });
  assert.match((await signIn(admin, MOM_PLEX.account, '/api/people/3/plex')).data.error, /already Mom's account here/);
  assert.equal((await mom('/api/people/1/plex/start', {})).status, 403);
  assert.equal((await admin('/api/people/99/plex/start', {})).status, 404);
});
