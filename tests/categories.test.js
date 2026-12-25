// Categories: genres from Radarr and Sonarr put together, plus Christmas and the like from TMDB's keywords.
// Run: node --test tests/categories.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-cats-'));

let mocks, server, base, auth, store, library, categories;

before(async () => {
  mocks = await startMocks();
  const like = mocks.state.movies.find((m) => m.id === 6);
  const add = (id, title, more) => mocks.state.movies.push({ ...like, id, tmdbId: 990000 + id, title, overview: '', genres: [], keywords: [], ...more });
  add(20, 'Snowed Inn', { keywords: ['Christmas', 'hotel'], genres: ['Comedy', 'Romance'] });
  add(21, 'Loud Night', { keywords: ['terrorist'], overview: 'It all goes wrong just before Christmas.', genres: ['Action'] }); // has keywords, so its description doesn't count
  add(22, 'The Christmas Goose', { certification: 'R' }); // no keywords: its title says it
  add(23, 'Red Sled', { overview: 'Santa Claus loses his sled.' }); // no keywords: its description says it
  add(24, 'Christmas Wanted', { hasFile: false, movieFile: undefined });
  add(25, 'Far Out', { genres: ['Science Fiction', 'TV Movie'] });
  Object.assign(mocks.state.series.find((s) => s.id === 10), { genres: ['Comedy', 'Drama'] });
  Object.assign(mocks.state.series.find((s) => s.id === 11), { genres: ['Sci-Fi', 'Suspense', 'Mini-Series'] });
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_WIKIDATA_URL = mocks.urls.wikidata;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  library = await import('../src/library.js');
  categories = await import('../src/categories.js');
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
const kid = client();
const one = (d, id) => d.items.find((x) => x.id === id);
const titles = async (who, path) => (await who(path)).data.items.map((x) => x.title).sort();

test('setup', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' });
  await admin('/api/people', { displayName: 'Kid', username: 'kid', password: 'kid-password-1' });
  const { data } = await admin('/api/categories');
  assert.deepEqual(data, { configured: false, items: [], loading: false });
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
});

test('Christmas goes by keywords, and by a title\'s own words when it has none', async () => {
  const { data } = await admin('/api/categories');
  assert.equal(one(data, 'christmas').count, 3);
  assert.deepEqual(await titles(admin, '/api/library/all?cat=christmas'), ['Red Sled', 'Snowed Inn', 'The Christmas Goose']);
  assert.deepEqual(await titles(admin, '/api/library/movies?cat=christmas&status=missing'), ['Christmas Wanted']);
  assert.deepEqual(await titles(admin, '/api/library/shows?cat=christmas'), []);
});

test('Radarr\'s and Sonarr\'s names for a genre are one category', async () => {
  const { data } = await admin('/api/categories');
  const sf = one(data, 'science-fiction');
  assert.equal(sf.title, 'Science fiction');
  assert.deepEqual([sf.movies, sf.shows, sf.count], [1, 1, 2]);
  assert.deepEqual(await titles(admin, '/api/library/all?cat=science-fiction'), ['Far Out', 'Severance']);
  assert.ok(one(data, 'thriller'), 'Suspense is Thriller');
  assert.ok(!data.items.some((c) => /mini|tv-movie/.test(c.id)), 'how it was made isn\'t a category');
  assert.equal(one(data, 'romcom').count, 1);
  const shows = (await admin('/api/categories?tab=shows')).data;
  assert.equal(one(shows, 'science-fiction').count, 1);
});

test('the time of year comes first, the rest A to Z', async () => {
  const ids = async (d) => (await categories.list({ id: 1 }, { now: new Date(`2026-${d}T12:00:00`) })).items;
  const dec = await ids('12-10');
  assert.equal(dec[0].id, 'christmas');
  const june = (await ids('06-10')).map((c) => c.title);
  assert.deepEqual(june, [...june].sort((a, b) => a.localeCompare(b)));
});

test('a show\'s keywords come from Seerr', async () => {
  assert.equal(one((await admin('/api/categories')).data, 'christmas').shows, 0);
  assert.equal((await admin('/api/settings/services/seerr/save', { url: mocks.urls.seerr, key: KEYS.seerr })).status, 200);
  assert.equal(one((await admin('/api/categories')).data, 'christmas').shows, 1);
  assert.deepEqual(await titles(admin, '/api/library/shows?cat=christmas'), ['The Bear']);
  const calls = mocks.state.calls.length;
  await admin('/api/categories');
  assert.equal(mocks.state.calls.length, calls, 'read once, then kept');
});

test('a title\'s page names its categories', async () => {
  const { data } = await admin('/api/library/movie/20');
  assert.deepEqual(data.categories.map((c) => c.id), ['comedy', 'romance', 'christmas', 'romcom']);
});

test('search finds a category by what people call it', async () => {
  const find = async (q) => (await admin(`/api/categories?${new URLSearchParams({ q })}`)).data.items.map((c) => c.id);
  for (const q of ['christmas', 'Christmas movies', 'xmas', 'chris']) assert.deepEqual(await find(q), ['christmas'], q);
  assert.deepEqual(await find('sci-fi'), ['science-fiction']);
  assert.deepEqual(await find('zzz'), []);
  assert.deepEqual(await find('movies'), []);
});

test('kids\' limits count here too', async () => {
  const id = store.get().users.find((u) => u.username === 'kid').id;
  store.get().users.find((u) => u.id === id).limit = 'kids';
  await kid('/api/login', { username: 'kid', password: 'kid-password-1' });
  assert.equal(one((await kid('/api/categories')).data, 'christmas').count, 2);
  assert.deepEqual(await titles(kid, '/api/library/all?cat=christmas'), ['Red Sled', 'Snowed Inn']);
  assert.ok(!one((await kid('/api/categories')).data, 'thriller'), 'nothing in it for them, so it isn\'t there');
});
