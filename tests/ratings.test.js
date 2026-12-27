// Star ratings: who can give them, what they suggest, and that they stay each person's own.
// Run: node --test tests/ratings.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-stars-'));

let mocks, server, base, auth, store, library;

before(async () => {
  mocks = await startMocks();
  const like = mocks.state.movies.find((m) => m.id === 6);
  mocks.state.movies.splice(0); // only the ones made here, so what should come first is clear
  const add = (id, title, genres, more) => mocks.state.movies.push({ ...like, id, tmdbId: 990000 + id, title, year: 2010, overview: '', studio: '', certification: 'PG', collection: undefined, keywords: [], genres, movieFile: { ...like.movieFile, dateAdded: '2024-01-01T00:00:00Z' }, ...more });
  add(20, 'Star Freight', ['Science Fiction', 'Adventure']);
  add(21, 'Moon Diner', ['Science Fiction', 'Adventure']);
  add(22, 'Far Colony', ['Science Fiction', 'Drama'], { certification: 'R' });
  add(23, 'Cabin Eleven', ['Horror']);
  add(24, 'Cabin Twelve', ['Horror']);
  add(25, 'Orbit Lost', ['Science Fiction', 'Adventure'], { hasFile: false, movieFile: undefined });
  add(26, 'Gate Three', ['Science Fiction', 'Adventure'], { year: 2003, collection: { tmdbId: 77, title: 'Gate' } });
  add(27, 'Gate One', ['Science Fiction', 'Adventure'], { year: 1999, collection: { tmdbId: 77, title: 'Gate' } });
  add(28, 'Space Asylum', ['Science Fiction', 'Horror']);
  Object.assign(mocks.state.series.find((s) => s.id === 10), { genres: ['Science Fiction', 'Adventure'], certification: 'TV-PG' });
  Object.assign(mocks.state.series.find((s) => s.id === 11), { genres: ['Romance'] });
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  library = await import('../src/library.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200, id);
  await admin('/api/people', { displayName: 'Kid', username: 'kid', password: 'a-long-password-1' });
  await kid('/api/login', { username: 'kid', password: 'a-long-password-1' });
});
after(async () => {
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

function client() {
  let cookie = '';
  return async (path, body, headers = {}) => {
    const h = { ...headers, ...(cookie ? { Cookie: cookie } : {}) };
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
const admin = client();
const kid = client();
const rate = (who, kind, id, stars) => who(`/api/library/${kind}/${id}/rate`, { stars });
const picks = async (who) => (await who('/api/picks')).data.items;
const names = (items) => items.map((x) => x.title);
const similar = async (who, id) => names((await who(`/api/library/movie/${id}/similar`)).data.items);

test('nothing is suggested, and More like this is as it was, until something is rated', async () => {
  assert.deepEqual((await admin('/api/picks')).data, { rated: 0, items: [] });
  assert.equal((await admin('/api/library/movie/20')).data.stars, 0);
});

test('rating a movie: 1 to 5 stars, changed and taken off again', async () => {
  for (const bad of [6, -1, 2.5, '4', null, undefined]) assert.equal((await rate(admin, 'movie', 20, bad)).status, 400, String(bad));
  assert.equal((await rate(admin, 'movie', 999, 4)).status, 404);
  assert.deepEqual((await rate(admin, 'movie', 20, 3)).data, { ok: true, stars: 3, rated: 1 });
  assert.deepEqual(await picks(admin), [], 'three stars is no reason to suggest anything');
  assert.equal((await rate(admin, 'movie', 20, 5)).data.stars, 5);
  assert.equal((await admin('/api/library/movie/20')).data.stars, 5);
  assert.equal((await kid('/api/library/movie/20')).data.stars, 0, 'only their own');
  assert.equal((await fetch(`${base}/api/library/movie/20/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: '{"stars":5}' })).status, 401);
});

test('picks: like what they liked, on disk, not started or rated, one per series, and why', async () => {
  const p = await picks(admin);
  const t = names(p);
  assert.ok(t.includes('Moon Diner'));
  assert.ok(t.includes(mocks.state.series.find((s) => s.id === 10).title), 'shows too');
  assert.equal(p.find((x) => x.title === 'Moon Diner').why, 'Because you liked Star Freight');
  for (const no of ['Star Freight', 'Orbit Lost', 'Cabin Eleven', 'Gate Three']) assert.ok(!t.includes(no), no);
  assert.ok(t.includes('Gate One'), 'the first of a series, not the third');
  assert.deepEqual(await picks(kid), []);

  // Started or finished: Continue watching has it, or they've seen it
  await admin('/api/progress', { key: 'movie:21', pos: 900, dur: 6000 });
  const ep = mocks.state.episodes.find((e) => e.seriesId === 10 && e.hasFile);
  await admin('/api/progress', { key: `episode:${ep.id}`, pos: 900, dur: 2400 });
  const now = names(await picks(admin));
  assert.ok(!now.includes('Moon Diner'));
  assert.ok(!now.includes(mocks.state.series.find((s) => s.id === 10).title));
  await admin('/api/progress/clear', { key: 'movie:21' });
  // With the first one watched, the next in the series
  await admin('/api/progress/mark', { kind: 'movie', id: 27, watched: true });
  assert.ok(names(await picks(admin)).includes('Gate Three'));
  await admin('/api/progress/mark', { kind: 'movie', id: 27, watched: false });
});

test('low stars push things away, here and in More like this', async () => {
  const before = names(await picks(admin));
  assert.ok(before.includes('Space Asylum'));
  await rate(admin, 'movie', 23, 1);
  assert.ok(!names(await picks(admin)).includes('Space Asylum'));
  await rate(admin, 'movie', 21, 1);
  const mine = await similar(admin, 20);
  const theirs = await similar(kid, 20);
  assert.ok(theirs.includes('Moon Diner'));
  assert.ok(!mine.includes('Moon Diner') || mine.indexOf('Moon Diner') > theirs.indexOf('Moon Diner'));
  await rate(admin, 'movie', 21, 0);
  await rate(admin, 'movie', 23, 0);
  assert.equal((await admin('/api/library/movie/21')).data.stars, 0);
  assert.deepEqual(names(await picks(admin)), before);
});

test('a rating limit: no rating or suggesting what they can\'t watch, nor naming what they rated before it', async () => {
  const id = store.get().users.find((u) => u.username === 'kid').id;
  await rate(kid, 'movie', 22, 5);
  await rate(kid, 'movie', 20, 4);
  await admin(`/api/people/${id}`, { limit: 'kids' });
  assert.equal((await rate(kid, 'movie', 22, 4)).status, 403);
  const p = await picks(kid);
  assert.ok(p.length > 0);
  assert.ok(!names(p).includes('Far Colony'));
  assert.ok(p.every((x) => !x.why.includes('Far Colony')));
});

test('a rating counts after the movie is gone, and comes back with it', async () => {
  const i = mocks.state.movies.findIndex((m) => m.id === 20);
  const [was] = mocks.state.movies.splice(i, 1);
  library.clearCaches();
  assert.ok(names(await picks(admin)).includes('Moon Diner'));
  mocks.state.movies.push({ ...was, id: 40 }); // Radarr gives it a new number
  library.clearCaches();
  assert.equal((await admin('/api/library/movie/40')).data.stars, 5);
  assert.ok(!names(await picks(admin)).includes('Star Freight'));
});

test('on a TV: rating from the page, and the row on Home', async () => {
  const post = async (p, body, headers = {}) => (await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1', ...headers }, body: JSON.stringify(body) })).json();
  const start = await post('/api/tv/pair/start', { deviceName: 'Den' });
  assert.equal((await admin('/api/tvs/link', { code: start.code })).status, 200);
  const got = await post('/api/tv/pair/poll', { pairId: start.pairId, poll: start.poll });
  const h = { Authorization: `Bearer ${got.token}` };
  assert.equal((await post('/api/tv/movie/23/rate', { stars: 2 }, h)).stars, 2);
  assert.equal((await (await fetch(`${base}/api/tv/movie/23`, { headers: h })).json()).stars, 2);
  const home = await (await fetch(`${base}/api/tv/home`, { headers: h })).json();
  assert.deepEqual(home.picked, await picks(admin));
  assert.ok(home.picked.length > 0);
});

test('a big library stays quick', async () => {
  const like = mocks.state.movies[0];
  const g = ['Drama', 'Comedy', 'Science Fiction', 'Adventure', 'Horror', 'Action', 'Crime'];
  for (let i = 0; i < 5000; i++) mocks.state.movies.push({ ...like, id: 1000 + i, tmdbId: 10000 + i, title: `Film ${i}`, genres: [g[i % 7], g[(i * 3 + 1) % 7]] });
  library.clearCaches();
  const u = store.get().users[0];
  for (let i = 0; i < 400; i++) store.get().ratings[u.id][`movie:${10000 + i}`] = { s: i % 7 < 3 ? 5 : 2, at: 1, title: `Film ${i}`, genres: [g[i % 7], g[(i * 3 + 1) % 7]], rating: 'PG' };
  await picks(admin); // reads the library
  const t = performance.now();
  assert.equal((await picks(admin)).length, 20);
  assert.ok(performance.now() - t < 1500, 'well under the time Home takes'); // about 60 ms on a laptop; build servers are slower
});
