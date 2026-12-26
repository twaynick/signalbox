// Recently added: Radarr, Sonarr and the media servers in one list, each title once.
// Run: node --test tests/recent.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-recent-'));

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const now = Date.now();
const names = (list) => list.map((x) => x.title);
let mocks, server, base, cookie, recent;

const call = async (path, body) => {
  const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1', Cookie: cookie || '' }, body: body && JSON.stringify(body) });
  if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
  return { status: r.status, data: await r.json() };
};
const save = async (id) => assert.equal((await call(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200, id);

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_WIKIDATA_URL = mocks.urls.wikidata;
  const store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  recent = await import('../src/recent.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await call('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
});
after(async () => {
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

const lib = {
  movie: [
    { id: 1, title: 'Star Wars: Episode IV - A New Hope', year: 1977, tmdbId: 11, imdbId: 'tt0076759', poster: 'p1' },
    { id: 2, title: 'Dune', year: 1984, tmdbId: 841, poster: 'p2' },
    { id: 3, title: 'Dune', year: 2021, tmdbId: 438631, poster: 'p3' },
    { id: 4, title: 'Fast & Furious', year: 2009, tmdbId: 13804, poster: 'p4' },
  ],
  show: [{ id: 7, title: 'Star Wars: Andor', year: 2022, tvdbId: 393189, tmdbId: 83867, poster: 'p7' }, { id: 8, title: 'Doctor Who (2005)', year: 2005, tvdbId: 78804, poster: 'p8' }],
};
const item = (server, kind, title, year, ago, more = {}) => ({ server, kind, title, year, season: null, ids: {}, addedAt: now - ago, poster: `${server}.jpg`, ...more });

test('one title with two spellings is one tile, by its ids', () => {
  const out = recent.merge([
    { libraryId: 1, kind: 'movie', title: 'x', year: 1977, addedAt: now - 2 * HOUR },
    item('plex', 'movie', 'Star Wars', 1977, HOUR, { ids: { imdb: 'tt0076759' } }),
    item('jellyfin', 'movie', 'La Guerra de las Galaxias', 1977, 3 * HOUR, { ids: { tmdb: '11' } }),
    item('plex', 'show', 'Andor', 2022, 4 * HOUR, { season: 2, ids: { tvdb: '393189' } }),
    { libraryId: 7, kind: 'show', title: 'x', year: 2022, season: 2, addedAt: now - 5 * HOUR },
  ], lib);
  assert.deepEqual(names(out), ['Star Wars: Episode IV - A New Hope', 'Star Wars: Andor']);
  assert.deepEqual([out[0].link, out[0].poster, out[0].addedAt], ['#/movie/1', 'plex.jpg', now - HOUR]);
  assert.deepEqual([out[1].link, out[1].detail], ['#/show/7', 'Season 2']);
});

test('films that share a name stay apart', () => {
  const out = recent.merge([
    item('plex', 'movie', 'Dune', 1984, HOUR), item('jellyfin', 'movie', 'Dune', 2021, 2 * HOUR), item('emby', 'movie', 'Dune', 2021, 3 * HOUR, { ids: { tmdb: '438631' } }),
    item('plex', 'movie', 'Halloween', 1978, 4 * HOUR), item('jellyfin', 'movie', 'Halloween', 2018, 5 * HOUR),
    // Same name and year, but their ids say they're different
    item('plex', 'movie', 'Twins', 2020, 6 * HOUR, { ids: { tmdb: '1' } }), item('jellyfin', 'movie', 'Twins', 2020, 7 * HOUR, { ids: { tmdb: '2' } }),
    // A film and a show
    item('plex', 'movie', 'Fargo', 1996, 8 * HOUR), item('plex', 'show', 'Fargo', null, 9 * HOUR, { season: 1 }),
  ], lib);
  assert.deepEqual(out.map((x) => `${x.kind} ${x.title} ${x.year || ''}`.trim()), ['movie Dune 1984', 'movie Dune 2021', 'movie Halloween 1978', 'movie Halloween 2018', 'movie Twins 2020', 'movie Twins 2020', 'movie Fargo 1996', 'show Fargo']);
  assert.deepEqual(out.slice(0, 3).map((x) => x.link), ['#/movie/2', '#/movie/3', null]);
});

test('without ids, small differences in the name or a year apart still match', () => {
  const out = recent.merge([
    item('plex', 'movie', 'Fast and Furious', 2009, HOUR), item('kodi', 'movie', 'Fast & Furious', 2010, 2 * HOUR),
    item('plex', 'show', 'Doctor Who', null, 3 * HOUR, { season: 1 }), item('emby', 'show', 'Doctor Who (2005)', null, 4 * HOUR, { season: 1 }),
    item('plex', 'movie', '千と千尋の神隠し', 2001, 5 * HOUR), item('plex', 'movie', 'もののけ姫', 2001, 6 * HOUR),
  ], lib);
  assert.deepEqual(names(out), ['Fast & Furious', 'Doctor Who (2005)', '千と千尋の神隠し', 'もののけ姫']);
});

test('only seasons that came lately count', () => {
  const ep = (season, ago) => item('plex', 'show', 'Severance', null, ago, { season });
  assert.equal(recent.merge([ep(2, HOUR), ep(1, 40 * DAY)])[0].detail, 'Season 2');
  assert.equal(recent.merge([ep(2, HOUR), ep(1, 2 * DAY)])[0].detail, '2 seasons');
  assert.equal(recent.merge([ep(0, HOUR)])[0].detail, 'Specials');
});

test('a better copy of something you had isn\'t new', () => {
  const at = (ago) => new Date(now - ago).toISOString();
  const rec = (movieId, eventType, ago, data = {}) => ({ movieId, eventType, date: at(ago), data });
  const out = recent.imports('movie', [
    rec(1, 'downloadFolderImported', HOUR), rec(1, 'movieFileDeleted', 1.2 * HOUR, { reason: 'Upgrade' }), rec(1, 'downloadFolderImported', 5 * DAY),
    rec(2, 'downloadFolderImported', HOUR), rec(2, 'movieFileDeleted', 2 * HOUR, { reason: 'Manual' }), rec(3, 'grabbed', HOUR),
  ]);
  assert.deepEqual(out.map((x) => [x.libraryId, x.addedAt]), [[1, now - 5 * DAY], [2, now - HOUR]]);
});

test('Radarr and Sonarr on their own fill the list', async () => {
  assert.deepEqual((await call('/api/recent')).data, { configured: false, items: [] });
  await save('radarr');
  await save('sonarr');
  const d = (await call('/api/recent')).data;
  assert.deepEqual(names(d.items).slice(0, 2), ['Wicked', 'The Bear']);
  const [wicked, bear] = d.items;
  assert.deepEqual([wicked.link, wicked.detail], ['#/movie/6', '2024']);
  assert.deepEqual([bear.link, bear.detail], ['#/show/10', 'Season 4']);
  assert.ok(names(d.items).includes('Back to the Future'), 'a file that isn\'t in the history counts from its own date');
  assert.ok(!names(d.items).includes('Conclave'), 'only grabbed, no file yet');
  assert.ok(!names(d.items).includes('Paddington in Peru'), 'it only got a better copy');
});

test('with media servers too, each title is there once, and one service failing leaves the rest', async () => {
  await save('jellyfin');
  await save('emby');
  let d = (await call('/api/recent')).data;
  assert.deepEqual(names(d.items).sort(), ['Paddington in Peru', 'Severance', 'The Bear', 'Wicked']);
  assert.equal(d.items.find((x) => x.title === 'Wicked').poster, '/api/img/emby?id=901');
  mocks.state.historyDown = true;
  recent.clearCaches();
  d = (await call('/api/recent')).data;
  mocks.state.historyDown = false;
  assert.equal(d.items.length, 4);
  assert.match(d.errors.join(), /Radarr/);
});

test('Plex\'s own ids are used, for a show too, whatever Plex calls it', async () => {
  const at = (ago) => Math.round((Date.now() - ago) / 1000);
  mocks.state.plexRecent = [
    { type: 'movie', title: 'Wicked: Part I', year: 2024, ratingKey: '70', addedAt: at(HOUR), thumb: '/library/metadata/70/thumb/1', Guid: [{ id: 'imdb://tt1262426' }, { id: 'tmdb://402431' }] },
    { type: 'season', title: 'Season 4', index: 4, parentTitle: 'Chef Bear', parentRatingKey: '80', ratingKey: '81', addedAt: at(2 * HOUR), thumb: '/library/metadata/81/thumb/1' },
  ];
  mocks.state.plexShows = [{ type: 'show', title: 'Chef Bear', year: 2022, ratingKey: '80', Guid: [{ id: 'tvdb://422598' }] }];
  await save('plex');
  const { items } = (await call('/api/recent')).data;
  assert.deepEqual(names(items).sort(), ['Paddington in Peru', 'Severance', 'The Bear', 'Wicked']);
  assert.match(items.find((x) => x.title === 'The Bear').poster, /img\/plex/);
});
