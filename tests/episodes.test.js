// Who's in a show, and the page for one episode: where the cast comes from, who's a guest, and what each person may see.
// Run: node --test tests/episodes.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as httpServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-episodes-'));

let mocks, server, base, auth, credits, discover, tmdb;
const tmdbAsked = [];
let tmdbEpisode = null; // what the pretend TMDB says about an episode

before(async () => {
  mocks = await startMocks();
  tmdb = httpServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    tmdbAsked.push(p);
    const body = p === '/tv/136316/credits' ? { cast: [{ id: 9001, name: 'Ada Brooks', character: 'Sugar', profile_path: '/ada.jpg' }] } : /\/episode\/\d+$/.test(p) ? tmdbEpisode : null;
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body || {}));
  });
  await new Promise((r) => tmdb.listen(0, '127.0.0.1', r));
  process.env.SB_TMDB_URL = `http://127.0.0.1:${tmdb.address().port}`;
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_WIKIDATA_URL = mocks.urls.wikidata;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  credits = await import('../src/credits.js');
  discover = await import('../src/discover.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await new Promise((r) => tmdb.close(r));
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
const names = (list) => list.map((x) => x.name);

test('setup', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
});

test('an episode has a page: its details, the ones around it and the rest of its season', async () => {
  const { status, data } = await mom('/api/library/episode/302');
  assert.equal(status, 200);
  assert.deepEqual([data.show, data.season, data.number, data.title, data.runtime, data.rating], ['The Bear', 4, 2, 'Worms', 32, 'TV-MA']);
  assert.equal(data.overview, 'Episode 2 of the fourth season.');
  assert.ok(data.airDate && data.file);
  assert.deepEqual([data.prev.id, data.next.id], [301, 303]);
  assert.deepEqual(data.episodes.map((e) => e.id), [301, 302, 303], 'only what\'s on disk');
  assert.equal(data.admin, undefined, 'members don\'t see where Sonarr is');
  assert.equal((await mom('/api/library/episode/301')).data.prev, null);
  const a = (await admin('/api/library/episode/302')).data.admin;
  assert.ok(a.open.includes('/series/the-bear') && a.episodes.length === 8 && a.seasons.length === 1, 'admins get what Find releases needs');
  assert.equal((await mom('/api/library/episode/308')).status, 404, 'not downloaded');
  assert.equal((await client()('/api/library/episode/302')).status, 401);
});

test('without Seerr or a key, the cast comes from TVmaze', async () => {
  const { data } = await mom('/api/library/show/10/cast');
  assert.deepEqual(names(data.cast), ['Theo Lindqvist', 'Mara Okafor', 'Sam Whitlock', 'Ines Duarte']);
  assert.equal(data.cast[3].role, 'Tina / Tina\'s mother', 'two parts, one entry');
  assert.equal(data.credit, 'tvmaze');
  const calls = mocks.state.tvmazeCalls;
  await admin('/api/library/show/10/cast');
  assert.equal(mocks.state.tvmazeCalls, calls, 'kept, not asked for again');
  // A show TVmaze doesn't have
  assert.deepEqual((await mom('/api/library/show/11/cast')).data, { cast: [], credit: null });
  assert.equal((await mom('/api/library/show/999/cast')).status, 404);
});

test('an episode lists its guest stars, and nobody twice', async () => {
  const { data } = await mom('/api/library/episode/302/cast');
  assert.deepEqual(data.guests.map((p) => [p.name, p.role]), [['Ada Brooks', 'Health Inspector'], ['Ravi Menon', 'Uncle Jimmy (voice)']]);
  assert.deepEqual(names(data.cast), ['Theo Lindqvist', 'Mara Okafor', 'Sam Whitlock', 'Ines Duarte']);
  assert.deepEqual([data.directors, data.writers], [['June Castellan'], ['Mara Okafor']]);
});

test('an episode numbered differently there never shows the wrong people', async () => {
  // TVmaze has an extra episode in front, so its number 2 is another one: found by its air date and title instead
  mocks.state.tvmazeEpisodes = (eps) => eps.map((e) => ({ ...e, number: e.number + 5, airstamp: e.airstamp }));
  credits.clearCaches();
  assert.equal((await mom('/api/library/episode/302/cast')).data.guests.length, 2);
  // Same number, but it aired months apart, and nothing else fits
  mocks.state.tvmazeEpisodes = (eps) => eps.map((e) => ({ ...e, airstamp: new Date(Date.parse(e.airstamp) - 200 * 86400e3).toISOString() }));
  credits.clearCaches();
  const { data } = await mom('/api/library/episode/302/cast');
  assert.deepEqual([data.guests, data.directors], [[], []]);
  assert.equal(data.cast.length, 4, 'the show\'s own cast is still right');
  delete mocks.state.tvmazeEpisodes;
  credits.clearCaches();
});

test('someone from TVmaze has a page too', async () => {
  // Matched by name and birthday: the usual page, with your movies
  const ada = (await mom('/api/person/tvmaze-501')).data;
  assert.deepEqual([ada.id, ada.name], [9001, 'Ada Brooks']);
  assert.ok(ada.library.length > 0);
  // No birthday to go by: what TVmaze has
  const theo = (await mom('/api/person/tvmaze-502')).data;
  assert.deepEqual([theo.id, theo.name, theo.facts], ['tvmaze-502', 'Theo Lindqvist', ['United Kingdom']]);
  assert.deepEqual(theo.library.map((x) => [x.title, x.role]), [['The Bear', 'Carmy']]);
  assert.deepEqual(theo.shows.map((x) => x.title), ['Shrinking']);
  // A guest part counts as well
  assert.deepEqual((await mom('/api/person/tvmaze-506')).data.library.map((x) => [x.title, x.role]), [['The Bear', 'Uncle Jimmy']]);
  assert.equal((await mom('/api/person/tvmaze-999')).status, 404);
  assert.equal((await mom('/api/person/tvmaze-abc')).status, 404);
});

test('two people with the same name are never mixed up', async () => {
  mocks.state.wikidata[9500] = { ...mocks.state.wikidata[9001], born: '1950-01-01T00:00:00Z' };
  discover.clearCaches();
  assert.equal((await mom('/api/person/tvmaze-501')).data.id, 9001, 'the birthday decides');
  mocks.state.wikidata[9500].born = mocks.state.wikidata[9001].born;
  discover.clearCaches();
  assert.equal((await mom('/api/person/tvmaze-501')).data.id, 'tvmaze-501', 'can\'t tell: not matched');
  delete mocks.state.wikidata[9500];
  discover.clearCaches();
});

test('TVmaze being down only leaves out the cast', async () => {
  credits.clearCaches();
  mocks.state.tvmazeDown = true;
  assert.equal((await mom('/api/library/show/10/cast')).status, 502);
  assert.deepEqual((await mom('/api/library/episode/302/cast')).data.cast, []);
  assert.equal((await mom('/api/library/episode/302')).status, 200);
  mocks.state.tvmazeDown = false;
  assert.equal((await mom('/api/library/show/10/cast')).data.cast.length, 4, 'asked again next time');
});

test('with a TMDB key, TMDB is asked instead', async () => {
  await admin('/api/settings/trailers', { tmdbKey: 'k'.repeat(32) });
  const calls = mocks.state.tvmazeCalls;
  const show = (await mom('/api/library/show/10/cast')).data;
  assert.deepEqual([names(show.cast), show.credit], [['Ada Brooks'], null]);
  const air = (await mom('/api/library/episode/302')).data.airDate.slice(0, 10);
  tmdbEpisode = { air_date: air, credits: { cast: [{ id: 9001, name: 'Ada Brooks', character: 'Sugar' }], guest_stars: [{ id: 9002, name: 'Guest Person', character: 'Chef' }], crew: [{ job: 'Director', name: 'Dee Rector' }, { job: 'Editor', name: 'Ed Itor' }] } };
  const ep = (await mom('/api/library/episode/302/cast')).data;
  assert.deepEqual([names(ep.guests), names(ep.cast), ep.directors, ep.credit], [['Guest Person'], ['Ada Brooks'], ['Dee Rector'], null]);
  assert.ok(tmdbAsked.includes('/tv/136316/season/4/episode/2'));
  assert.equal(mocks.state.tvmazeCalls, calls, 'TVmaze isn\'t asked');
  // TMDB splits the season differently: another date, so another episode
  tmdbEpisode = { ...tmdbEpisode, air_date: '2001-01-01' };
  credits.clearCaches();
  assert.deepEqual(names((await mom('/api/library/episode/302/cast')).data.guests), ['Ravi Menon', 'Sam Whitlock'], 'TVmaze fills in, without Ada: TMDB has her in the main cast');
  await admin('/api/settings/trailers', { tmdbKey: '' });
});

test('rating limits cover episodes and their cast', async () => {
  const { data } = await admin('/api/people');
  const id = (data.people || data.items || data).find((p) => p.username === 'mom').id;
  assert.equal((await admin(`/api/people/${id}`, { limit: 'teens' })).status, 200);
  for (const p of ['/api/library/episode/302', '/api/library/episode/302/cast', '/api/library/show/10/cast']) assert.equal((await mom(p)).status, 403, p);
});
