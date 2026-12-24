// Year in review: whose it is, how it adds up, and what it says when part of the year is missing.
// Run: node --test tests/year.test.js

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-year-'));

let mocks, server, base, store, auth, stats, year;
const at = (y, m, d, h = 20) => new Date(y, m - 1, d, h).getTime();
const setNow = (...a) => mock.timers.setTime(at(...a));

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  stats = await import('../src/stats.js');
  year = await import('../src/year.js');
  const { createServer } = await import('../src/server.js');
  mock.timers.enable({ apis: ['Date'], now: at(2026, 12, 24) });
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
});
after(async () => {
  mock.timers.reset();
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
const get = async (who, q = '') => (await who(`/api/me/year${q}`)).data;
const put = (u, when, key, min, extra = {}) => {
  const [title, show] = { 'movie:2': ['Paddington in Peru'], 'movie:6': ['Wicked'], 'episode:301': ['The Bear', 10], 'episode:302': ['The Bear', 10], 'episode:401': ['Severance', 11] }[key];
  store.get().plays.push({ u, key, at: when, end: when + min * 60e3, sec: min * 60, pos: min * 60, done: true, title, ...(show ? { show } : { year: 2024 }), ...extra });
};

test('nothing watched: an empty page that says when counting started', async () => {
  const d = await get(admin);
  assert.equal(d.year, 2026);
  assert.deepEqual(d.years, [2026]);
  assert.equal(d.final, false);
  assert.equal(d.plays, 0);
  assert.equal(d.note, 'SignalBox started counting on December 24, so anything you watched before that isn\'t here.');
  assert.deepEqual([d.topShows, d.topMovies, d.months, d.day, d.streak, d.screen], [[], [], [], null, 0, null]);
  assert.equal((await fetch(`${base}/api/me/year`)).status, 401);
  assert.equal((await admin('/api/me/year?year=2020')).status, 404);
});

test('very little watched: the numbers, and no busiest day or chart made out of one evening', async () => {
  put(1, at(2026, 12, 24), 'episode:301', 32);
  put(1, at(2026, 12, 24, 21), 'episode:302', 5, { done: false });
  const d = await get(admin);
  assert.deepEqual([d.plays, d.sec, d.episodes, d.movies, d.shows], [2, 37 * 60, 1, 0, 1]);
  assert.deepEqual([d.months, d.day, d.streak, d.screen], [[], null, 0, null]);
  assert.equal(d.topShows[0].title, 'The Bear');
  assert.equal(d.topShows[0].id, 10);
  assert.equal((await admin('/api/me/year/banner')).data.show, false);
});

test('a whole year adds up, and stays each person\'s own', async () => {
  store.get().plays = [];
  store.get().playsSince = at(2026, 1, 1, 1);
  store.get().users[0].createdAt = at(2026, 1, 1, 1);
  for (const d of [1, 2, 3]) put(1, at(2026, 3, d), 'episode:401', 50, { on: 'TV' });
  put(1, at(2026, 5, 9), 'movie:2', 106, { on: 'iPad' });
  put(1, at(2026, 6, 9), 'movie:2', 106, { on: 'TV' });
  put(1, at(2026, 7, 9), 'movie:6', 160, { on: 'TV' });
  put(1, at(2026, 7, 9, 23), 'episode:301', 32, { on: 'TV' });
  put(1, at(2026, 8, 1), 'movie:6', 20, { on: 'TV', done: false });
  put(2, at(2026, 8, 2), 'movie:6', 160);
  put(1, at(2025, 12, 31), 'movie:6', 160);
  store.get().users[1].createdAt = at(2026, 8, 1);
  const d = await get(admin);
  assert.deepEqual(d.years, [2026, 2025]);
  assert.equal(d.note, '');
  assert.equal(d.plays, 8);
  assert.equal(d.sec, (150 + 212 + 180 + 32) * 60);
  assert.deepEqual([d.movies, d.episodes, d.shows], [2, 2, 2]);
  assert.deepEqual(d.topMovies.map((x) => [x.title, x.count]), [['Paddington in Peru', 2], ['Wicked', 1]]);
  assert.deepEqual(d.topShows.map((x) => [x.title, x.count]), [['Severance', 1], ['The Bear', 1]]);
  assert.equal(d.months.length, 12);
  assert.equal(d.months[2].sec, 150 * 60);
  assert.deepEqual(d.day, { date: 'July 9', sec: 192 * 60 });
  assert.equal(d.streak, 3);
  assert.equal(d.screen, 'TV');
  const m = await get(mom);
  assert.deepEqual([m.plays, m.sec], [1, 160 * 60]);
  assert.match(m.note, /^You joined on August 1, /);
  assert.equal(m.months.length, 0);
});

test('January opens on the year that ended, and the dashboard line can be hidden', async () => {
  assert.deepEqual((await admin('/api/me/year/banner')).data, { show: true, year: 2026, hours: 10 });
  assert.equal((await mom('/api/me/year/banner')).data.show, false); // under 5 hours
  setNow(2027, 1, 5);
  assert.deepEqual([(await get(admin)).year, (await get(admin)).final], [2026, true]);
  assert.equal((await get(admin, '?year=2027')).plays, 0);
  assert.equal((await admin('/api/me/year/banner')).data.year, 2026);
  await admin('/api/me/year/hide', { year: 2026 });
  assert.equal((await admin('/api/me/year/banner')).data.show, false);
  assert.equal((await admin('/api/me/year/hide', { year: 'x' })).status, 400);
  setNow(2027, 2, 2);
  assert.equal((await get(admin)).year, 2027);
});

test('plays that are forgotten later stay in the totals', async () => {
  setNow(2027, 1, 5);
  const was = await get(admin);
  setNow(2027, 9, 1); // over 400 days after some of them, and long signed out
  await admin('/api/login', { username: 'tanner', password: 'correct-horse-battery' });
  stats.seenOffline({ id: 1 }, { key: 'movie:2', pos: 900, dur: 6360 });
  assert.ok(store.get().plays.filter((p) => p.u === 1).length < 8);
  assert.deepEqual(await get(admin, '?year=2026'), was.years.length === 3 ? was : { ...was, years: [2027, 2026, 2025] });
  assert.equal(JSON.stringify(store.get().years[1][2026]).includes('null'), false);
});

test('a kid can\'t open a title over their limit from here', async () => {
  setNow(2026, 12, 24);
  put(2, at(2026, 12, 1), 'movie:6', 160);
  store.get().users[1].limit = 'little';
  const d = await year.review({ id: 2 }, 2026);
  assert.ok(d.topMovies.length && d.topMovies.some((x) => x.id === null));
});

test('removing someone removes their totals', async () => {
  store.get().years[2] = { 2025: { sec: 1, plays: 1, days: {}, on: {}, titles: {} } };
  auth.removeUser({ id: 1 }, 2);
  assert.ok(!store.get().years[2]);
});
