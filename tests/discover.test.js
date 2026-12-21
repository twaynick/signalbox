// Trending: where the list comes from, what each person sees of it, and the page for a title that isn't in the library.
// Run: node --test tests/discover.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-discover-'));

let mocks, server, base, auth, discover;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  discover = await import('../src/discover.js');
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
  return async (path, body, headers = {}) => {
    const h = { ...headers };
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
const save = (id) => admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] });
const titles = (d) => d.items.map((x) => x.title);

test('setup', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  assert.deepEqual((await mom('/api/discover')).data.items, [], 'nothing without Radarr or Sonarr');
  for (const id of ['radarr', 'sonarr']) assert.equal((await save(id)).status, 200);
});

test('movies come from Radarr and shows from TVmaze when nothing else is connected', async () => {
  const { data } = await mom('/api/discover');
  assert.deepEqual(data.sources, { movie: 'radarr', show: 'tvmaze' });
  // Taking turns, most popular first; not the import list's own movie, the excluded one, the news or the daily soap
  assert.deepEqual(titles(data), ['Dune: Part Two', 'Severance', 'Paddington in Peru', 'Shrinking', 'Conclave', 'The Bear', 'The Wild Robot']);
  const by = Object.fromEntries(data.items.map((x) => [x.title, x]));
  assert.equal(by['Dune: Part Two'].libraryId, null);
  assert.equal(by['Dune: Part Two'].trailer, 'Way9Dexny3w');
  assert.deepEqual([by['Paddington in Peru'].libraryId, by['Paddington in Peru'].hasFile], [2, true]);
  assert.deepEqual([by.Conclave.libraryId, by.Conclave.hasFile], [1, false], 'in Radarr, nothing on disk');
  assert.equal(by['The Bear'].hasFile, true);
});

test('the list is kept: asking again doesn\'t ask Radarr or TVmaze again', async () => {
  const before_ = [mocks.state.discoverCalls, mocks.state.tvmazeCalls];
  await mom('/api/discover');
  await admin('/api/discover');
  assert.deepEqual([mocks.state.discoverCalls, mocks.state.tvmazeCalls], before_);
});

test('a title that isn\'t in the library has a page, and adding it shows there', async () => {
  const page = await mom('/api/title/movie/693134');
  assert.equal(page.status, 200);
  assert.equal(page.data.title, 'Dune: Part Two');
  assert.equal(page.data.libraryId, null);
  assert.equal(page.data.listed, false);
  assert.equal(page.data.runtime, 166);
  await mom('/api/list', { type: 'movie', extId: 693134 });
  const again = (await mom('/api/title/movie/693134')).data;
  assert.equal(again.listed, true);
  assert.equal(again.progress.state, 'waiting');
  assert.equal((await mom('/api/discover')).data.items[0].listed, true);
  assert.equal((await admin('/api/discover')).data.items[0].listed, false, 'on Mom\'s list, not everyone\'s');
  // One that is in the library says where its own page is
  assert.equal((await mom('/api/title/show/422598')).data.libraryId, 10);
  assert.equal((await mom('/api/title/movie/12345678')).status, 404);
});

test('a limited profile only gets titles within its rating', async () => {
  const people = (await admin('/api/people')).data.people;
  const id = people.find((p) => p.username === 'mom').id;
  await admin(`/api/people/${id}`, { limit: 'kids' });
  const { data } = await mom('/api/discover');
  assert.deepEqual(titles(data), ['Paddington in Peru', 'The Wild Robot'], 'PG-13, TV-MA and unrated ones are left out');
  assert.equal((await mom('/api/title/movie/693134')).status, 403);
  assert.equal((await mom('/api/title/movie/1184918')).status, 200);
  await admin(`/api/people/${id}`, { limit: null });
});

test('Seerr\'s trending shows are used when it\'s connected, and TheTVDB ids are looked up', async () => {
  mocks.state.seerrTrending = [
    { id: 136315, mediaType: 'tv', name: 'Shrinking', mediaInfo: { tvdbId: 403245 } },
    { id: 95396, mediaType: 'tv', name: 'Severance' },
    { id: 5, mediaType: 'person', name: 'Somebody' },
    { id: 1184918, mediaType: 'movie', title: 'The Wild Robot' },
  ];
  mocks.state.seerrTitles['tv:95396'] = { name: 'Severance', externalIds: { tvdbId: 371980 }, credits: { cast: [{ name: 'Adam Scott', character: 'Mark', profilePath: '/face.jpg' }] } };
  mocks.state.seerrTitles['tv:136315'].credits = { cast: [{ id: 41088, name: 'Jason Segel', character: 'Jimmy', profilePath: '/face.jpg' }] };
  assert.equal((await save('seerr')).status, 200);
  const { data } = await admin('/api/discover');
  assert.deepEqual(data.sources, { movie: 'radarr', show: 'seerr' });
  assert.deepEqual(titles(data).filter((_t, i) => data.items[i].type === 'show'), ['Shrinking', 'Severance']);
  const page = (await admin('/api/title/show/403245')).data;
  assert.deepEqual(page.cast, [{ id: 41088, name: 'Jason Segel', role: 'Jimmy', photo: 'https://image.tmdb.org/t/p/w185/face.jpg' }]);
  // A Radarr too old to know what's trending: Seerr's movies instead of its import lists
  mocks.state.oldRadarr = true;
  discover.clearCaches();
  const old = (await admin('/api/discover')).data;
  assert.equal(old.sources.movie, 'seerr');
  assert.deepEqual(titles(old).filter((_t, i) => old.items[i].type === 'movie'), ['The Wild Robot']);
  mocks.state.oldRadarr = false;
});

test('when nothing answers it says so, and one side failing doesn\'t take the other with it', async () => {
  mocks.state.seerrTrending = null;
  mocks.state.tvmazeDown = true;
  discover.clearCaches();
  const half = (await admin('/api/discover')).data;
  assert.ok(half.items.length && half.items.every((x) => x.type === 'movie'));
  mocks.state.discoverDown = true;
  discover.clearCaches();
  const none = (await admin('/api/discover')).data;
  assert.deepEqual(none.items, []);
  assert.match(none.error, /answered 50/);
  Object.assign(mocks.state, { tvmazeDown: false, discoverDown: false });
  discover.clearCaches();
});

test('TVs get the row on Home and the same page; the switch turns it off everywhere', async () => {
  const tv = client();
  const p = (await tv('/api/tv/pair/start', { deviceName: 'Den' })).data;
  await admin('/api/tvs/link', { code: p.code });
  const { token } = (await tv('/api/tv/pair/poll', { pairId: p.pairId, poll: p.poll })).data;
  const h = { Authorization: `Bearer ${token}` };
  await admin('/api/discover');
  const home = (await tv('/api/tv/home', undefined, h)).data;
  assert.equal(home.trending[0].title, 'Dune: Part Two');
  assert.equal((await tv('/api/tv/title/movie/693134', undefined, h)).data.title, 'Dune: Part Two');
  assert.equal((await mom('/api/settings/requests', { discover: false })).status, 403, 'admins only');
  await admin('/api/settings/requests', { discover: false });
  const calls = mocks.state.tvmazeCalls;
  discover.clearCaches();
  assert.deepEqual((await tv('/api/tv/home', undefined, h)).data.trending, []);
  assert.equal((await admin('/api/discover')).data.off, true);
  assert.equal((await admin('/api/me')).data.discover, false);
  assert.equal(mocks.state.tvmazeCalls, calls, 'nothing is looked up while it\'s off');
});
