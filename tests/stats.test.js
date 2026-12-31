// The SignalBox stats card: what counts as a play, and how they're added up.
// Run: node --test tests/stats.test.js

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-stats-'));

let mocks, server, base, store, auth, stats;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  stats = await import('../src/stats.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  // The middle of a day, so nothing here crosses midnight
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  mock.timers.enable({ apis: ['Date'], now: noon.getTime() });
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
const plays = () => store.get().plays;
const tick = (sec) => mock.timers.setTime(Date.now() + sec * 1000);
const settle = () => new Promise((r) => setTimeout(r, 150)); // titles are looked up after the answer

/** Plays `sec` seconds from `from`, checking in every 10 like the players do */
async function watch(who, key, from, sec, dur, extra = {}) {
  for (let t = 0; t <= sec; t += 10) {
    await who('/api/progress', { key, pos: from + t, dur, ...extra });
    if (t < sec) tick(10);
  }
}

test('nothing yet, and only admins can look', async () => {
  const s = (await admin('/api/stats/signalbox')).data;
  assert.equal(s.ever, false);
  assert.equal(s.plays, 0);
  assert.equal(s.bars.length, 7);
  assert.equal((await mom('/api/stats/signalbox')).status, 403);
});

test('a play counts after two minutes, with the time that really played', async () => {
  await watch(mom, 'movie:2', 0, 60, 6360, { on: 'iPad' });
  assert.equal(plays().length, 0);
  await watch(mom, 'movie:2', 60, 540, 6360, { on: 'iPad' });
  await settle();
  assert.equal(plays().length, 1);
  assert.equal(plays()[0].sec, 600);
  assert.equal(plays()[0].on, 'iPad');
  assert.ok(plays()[0].title);
  assert.ok(!('asking' in plays()[0]));
});

test('skipping ahead, pausing and jumping back add nothing', async () => {
  await mom('/api/progress', { key: 'movie:2', pos: 5000, dur: 6360 }); // skipped, no time went by
  assert.equal(plays()[0].sec, 600);
  tick(1800);
  await mom('/api/progress', { key: 'movie:2', pos: 5000, dur: 6360, paused: true });
  await mom('/api/progress', { key: 'movie:2', pos: 100, dur: 6360 });
  assert.equal(plays()[0].sec, 600);
  tick(10);
  await mom('/api/progress', { key: 'movie:2', pos: 110, dur: 6360 });
  assert.equal(plays()[0].sec, 610);
  assert.equal(plays().length, 1);
});

test('back hours later, or from the start after finishing, is a new play', async () => {
  tick(5 * 3600);
  await watch(mom, 'movie:2', 110, 130, 6360);
  assert.equal(plays().length, 2);
  await mom('/api/progress', { key: 'movie:2', pos: 6360, dur: 6360 });
  assert.equal(plays()[1].done, true);
  await mom('/api/progress', { key: 'movie:2', pos: 6360, dur: 6360 }); // the credits, still the same one
  await watch(mom, 'movie:2', 0, 130, 6360);
  assert.equal(plays().length, 3);
});

test('marking watched, trailers and books are not plays', async () => {
  await admin('/api/progress/mark', { kind: 'movie', id: 2 });
  await watch(admin, 'book:li_1', 0, 200, 3600);
  assert.equal(plays().length, 3);
});

test('watched offline on a phone: sent once, counted from where they were', async () => {
  const at = Date.now() - 3600e3;
  await admin('/api/progress', { key: 'episode:301', pos: 1800, dur: 1920, at, offline: true, on: 'iPhone' });
  await settle();
  const p = plays().at(-1);
  assert.deepEqual([p.u, p.sec, p.end, p.on], [1, 1800, at, 'iPhone']);
  await admin('/api/progress', { key: 'episode:302', pos: 30, dur: 1920, offline: true });
  assert.equal(plays().length, 4);
  // What a page says it's on is only taken from the list
  await watch(admin, 'episode:302', 30, 130, 1920, { on: '<b>x</b>' });
  await settle();
  assert.equal(plays().at(-1).on, undefined);
});

test('the card adds it up', async () => {
  const s = (await admin('/api/stats/signalbox?days=7')).data;
  assert.equal(s.ever, true);
  assert.equal(s.plays, 5);
  assert.equal(s.bars.at(-1).plays, 5);
  assert.equal(s.bars.reduce((a, b) => a + b.plays, 0), s.plays);
  assert.deepEqual(s.people.map((p) => [p.name, p.plays]), [['Mom', 3], ['Tanner', 2]]);
  assert.equal(s.movies[0].plays, 3);
  assert.equal(s.movies[0].link, '#/movie/2');
  assert.equal(s.shows[0].plays, 2);
  assert.equal(s.shows[0].link, '#/show/10');
  assert.match(s.recent[0].sub, /^S4 · E2 · /);
  assert.equal(s.recent[0].user, 'Tanner');
  assert.equal((await admin('/api/stats/signalbox?days=30')).data.bars.length, 30);
  assert.equal((await admin('/api/stats/signalbox?days=365')).data.bars.length, 12);
  assert.equal((await admin('/api/stats/signalbox?days=junk')).data.bars.length, 7);
});

test('older plays drop out of the week but stay in the year, and very old ones are forgotten', async () => {
  const day = 86400e3;
  plays().unshift({ u: 1, key: 'movie:2', at: Date.now() - 500 * day, end: Date.now() - 500 * day, sec: 900, title: 'Old' }, { u: 1, key: 'movie:2', at: Date.now() - 40 * day, end: Date.now() - 40 * day, sec: 900, title: 'Forty' });
  assert.equal((await admin('/api/stats/signalbox?days=30')).data.plays, 5);
  assert.equal((await admin('/api/stats/signalbox?days=365')).data.plays, 6);
  stats.seenOffline({ id: 1 }, { key: 'movie:2', pos: 900, dur: 6360 });
  assert.ok(!plays().some((p) => p.title === 'Old'));
  assert.ok(plays().some((p) => p.title === 'Forty'));
});

test('removing someone removes what they watched', async () => {
  const id = (await admin('/api/people')).data.people?.find((p) => p.username === 'mom')?.id ?? 2;
  auth.removeUser({ id: 1 }, id);
  assert.ok(plays().length && !plays().some((p) => p.u === id));
});

test('half of it without a connection, then on with one: still one play', async () => {
  const n = plays().length;
  await admin('/api/progress', { key: 'episode:303', pos: 600, dur: 1920, offline: true, ago: 5000, on: 'iPhone' });
  const both = plays().at(-1);
  assert.deepEqual([both.key, both.sec, plays().length], ['episode:303', 600, n + 1]);
  tick(5);
  await watch(admin, 'episode:303', 610, 200, 1920, { offline: true, ago: 0, on: 'iPhone' });
  assert.equal(plays().length, n + 1);
  assert.ok(both.sec >= 790 && both.sec <= 815, String(both.sec));
});
