// Collections (movies that belong together) and playlists (each person's own lists), and what plays next in them.
// Run: node --test tests/lists.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-lists-'));

let mocks, server, base, auth, store, library, collections, playlists;

before(async () => {
  mocks = await startMocks();
  // The second Back to the Future is here too, so the collection has two to watch
  const first = mocks.state.movies.find((m) => m.id === 5);
  mocks.state.movies.push({ ...first, id: 9, tmdbId: 165, title: 'Back to the Future Part II', year: 1989, runtime: 108 });
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_WIKIDATA_URL = mocks.urls.wikidata;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  library = await import('../src/library.js');
  collections = await import('../src/collections.js');
  playlists = await import('../src/playlists.js');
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

function client(extra = {}) {
  let cookie = '';
  return async (path, body) => {
    const h = { ...extra };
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
const kid = client();
const titles = (d) => d.items.map((x) => x.title);
const people = {};
const fresh = () => { library.clearCaches(); collections.clearCaches(); };

test('setup', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' });
  for (const [who, name] of [[mom, 'mom'], [kid, 'kid']]) {
    people[name] = (await admin('/api/people', { displayName: name, username: name, password: `${name}-password-1` })).data.person.id;
    await who('/api/login', { username: name, password: `${name}-password-1` });
  }
  await admin(`/api/people/${people.kid}`, { limit: 'kids' });
  assert.equal((await mom('/api/collections')).data.configured, false, 'without Radarr there are none');
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
});

test('collections: the ones with two or more movies here', async () => {
  const { data } = await mom('/api/collections');
  assert.deepEqual(data.items.map((c) => [c.id, c.title, c.count, c.years, c.watched]), [[264, 'Back to the Future Collection', 2, '1985–1989', 0]]);
});

test('a collection has every movie in the order they came out, the missing ones too', async () => {
  const { status, data } = await mom('/api/collection/264');
  assert.equal(status, 200);
  assert.deepEqual(titles(data), ['Back to the Future', 'Back to the Future Part II', 'Back to the Future Part III']);
  assert.deepEqual(data.items.map((x) => x.hasFile), [true, true, false]);
  assert.deepEqual([data.items[2].libraryId, data.items[2].extId], [null, 196]);
  assert.deepEqual([data.count, data.minutes, data.play.id, data.play.label], [2, 224, 5, 'Back to the Future']);
  assert.ok([5, 9].includes(data.shuffle.id));
  assert.equal((await mom('/api/collection/999')).status, 404);
  assert.equal((await mom('/api/library/movie/5/collection')).data.collection.id, 264);
  assert.equal((await mom('/api/library/movie/2/collection')).data.collection, null);
});

test('a kids\' profile sees only the movies it may', async () => {
  mocks.state.movies.find((m) => m.id === 9).certification = 'R';
  fresh();
  assert.deepEqual((await kid('/api/collections')).data.items, []);
  assert.deepEqual(titles((await kid('/api/collection/264')).data), ['Back to the Future'], 'not the R one, or the ones nobody knows the rating of');
  mocks.state.movies.find((m) => m.id === 9).certification = 'PG';
  fresh();
});

test('an older Radarr without a collection list still works', async () => {
  mocks.state.oldRadarr = true;
  fresh();
  const { data } = await mom('/api/collection/264');
  assert.deepEqual([data.title, titles(data).length], ['Back to the Future Collection', 2]);
  mocks.state.oldRadarr = false;
  fresh();
});

let list;
test('making a playlist, and adding to it', async () => {
  assert.equal((await mom('/api/playlists', { name: '   ' })).status, 400);
  const made = await mom('/api/playlists', { name: ' Rainy   days ', kind: 'movie', id: 2 });
  assert.deepEqual([made.status, made.data.title, made.data.added], [200, 'Rainy days', 1]);
  list = made.data.id;
  assert.equal((await mom('/api/playlists', { name: 'rainy days' })).status, 409);
  assert.equal((await mom(`/api/playlists/${list}/add`, { kind: 'movie', id: 1 })).status, 404, 'no file yet');
  assert.equal((await mom(`/api/playlists/${list}/add`, { kind: 'movie', id: 2 })).data.added, 0, 'once is enough');
  assert.equal((await mom(`/api/playlists/${list}/add`, { kind: 'season', id: 10, season: 4 })).data.added, 3);
  assert.equal((await mom(`/api/playlists/${list}/add`, { kind: 'show', id: 10 })).data.added, 0, 'they\'re all in there');
  assert.equal((await mom(`/api/playlists/${list}/add`, { kind: 'collection', id: 264 })).data.added, 2);
  const { data } = await mom(`/api/playlists/${list}`);
  assert.equal(data.items.length, 6);
  assert.deepEqual([data.items[0].title, data.items[1].sub, data.items[5].title], ['Paddington in Peru', 'The Bear · S4 · E1', 'Back to the Future Part II']);
  assert.deepEqual([data.play.kind, data.play.id], ['movie', 2]);
});

test('the Add to playlist list knows what\'s in there', async () => {
  const has = async (q) => (await mom(`/api/playlists?${q}`)).data.items[0].has;
  assert.equal(await has('kind=movie&id=2'), true);
  assert.equal(await has('kind=movie&id=6'), false);
  assert.equal(await has('kind=season&id=10&season=4'), true);
  assert.equal((await mom('/api/playlists')).data.items[0].count, 6);
});

test('playlists are private', async () => {
  assert.deepEqual((await admin('/api/playlists')).data.items, []);
  for (const [path, body] of [['', undefined], ['/add', { kind: 'movie', id: 2 }], ['/remove', { key: 1 }], ['/order', { keys: [] }], ['/rename', { name: 'Mine' }], ['/delete', {}]]) {
    assert.equal((await admin(`/api/playlists/${list}${path}`, body)).status, 404, path || 'open');
  }
  const me = await mom('/api/me');
  assert.equal(JSON.stringify(me.data).includes('Rainy'), false);
});

test('order, rename and taking things out', async () => {
  const keys = (await mom(`/api/playlists/${list}`)).data.items.map((x) => x.key);
  await mom(`/api/playlists/${list}/order`, { keys: [keys[1], keys[0], ...keys.slice(2)] });
  assert.deepEqual((await mom(`/api/playlists/${list}`)).data.items.map((x) => x.key), [keys[1], keys[0], ...keys.slice(2)]);
  assert.equal((await mom(`/api/playlists/${list}/rename`, { name: 'Sunny days' })).data.title, 'Sunny days');
  assert.equal((await mom(`/api/playlists/${list}/rename`, { name: 'sunny Days' })).status, 200, 'its own name is free');
  assert.equal((await mom(`/api/playlists/${list}/remove`, { key: keys[5] })).data.removed, 1);
  assert.equal((await mom(`/api/playlists/${list}/remove`, { kind: 'movie', id: 5 })).data.removed, 1);
  assert.equal((await mom(`/api/playlists/${list}/remove`, { key: 4000 })).data.removed, 0);
});

test('what plays next follows the list', async () => {
  // Now: E1, Paddington, E2, E3
  const e1 = (await mom(`/api/library/episode/301?list=p${list}`)).data;
  assert.deepEqual([e1.next.kind, e1.next.id, e1.next.label], ['movie', 2, 'Paddington in Peru (2024)']);
  assert.deepEqual([e1.from.title, e1.from.n, e1.from.total], ['sunny Days', 1, 4]);
  const pad = (await mom(`/api/library/movie/2?list=p${list}`)).data;
  assert.deepEqual([pad.next.kind, pad.next.id, pad.next.label], ['episode', 302, 'The Bear · S4 · E2 · Worms']);
  assert.equal((await mom(`/api/library/episode/303?list=p${list}`)).data.next, null, 'the last one ends it');
  assert.equal((await mom('/api/library/episode/301')).data.next.id, 302, 'without a list, as always');
  assert.equal((await admin(`/api/library/episode/301?list=p${list}`)).data.next.id, 302, 'someone else\'s list is ignored');
  assert.equal((await mom('/api/library/movie/5?list=c264')).data.next.id, 9);
  assert.equal((await mom('/api/library/movie/5?list=nonsense')).data.next, undefined);
});

test('shuffle goes through every title once, in the same order for the same seed', async () => {
  const seen = [];
  const { shuffle } = (await mom(`/api/playlists/${list}`)).data;
  let at = shuffle;
  while (at) {
    seen.push(`${at.kind}:${at.id}`);
    at = (await mom(`/api/library/${at.kind}/${at.id}?list=p${list}&seed=${shuffle.seed}`)).data.next;
  }
  assert.deepEqual([...seen].sort(), ['episode:301', 'episode:302', 'episode:303', 'movie:2']);
  const many = Array.from({ length: 50 }, (_, i) => i);
  assert.deepEqual(playlists.shuffled(many, 7), playlists.shuffled(many, 7));
  assert.notDeepEqual(playlists.shuffled(many, 7), playlists.shuffled(many, 8));
  assert.deepEqual([...playlists.shuffled(many, 7)].sort((a, b) => a - b), many);
});

test('Play starts at the first one that isn\'t finished', async () => {
  await mom('/api/progress/mark', { kind: 'episode', id: 301, watched: true });
  await mom('/api/progress', { key: 'movie:2', pos: 600, dur: 6360 });
  assert.deepEqual((await mom(`/api/playlists/${list}`)).data.play, { kind: 'movie', id: 2, label: 'Paddington in Peru', resume: true, again: false });
});

test('a movie that was removed and added again is still in the list', async () => {
  const pad = mocks.state.movies.find((m) => m.id === 2);
  mocks.state.movies = mocks.state.movies.filter((m) => m !== pad);
  fresh();
  let x = (await mom(`/api/playlists/${list}`)).data.items[1];
  assert.deepEqual([x.gone, x.title, x.id], [true, 'Paddington in Peru (2024)', null]);
  assert.equal((await mom(`/api/library/episode/301?list=p${list}`)).data.next.id, 302, 'and it\'s skipped');
  mocks.state.movies.push({ ...pad, id: 77 });
  fresh();
  x = (await mom(`/api/playlists/${list}`)).data.items[1];
  assert.deepEqual([x.gone, x.id], [undefined, 77]);
  mocks.state.movies = mocks.state.movies.map((m) => (m.id === 77 ? pad : m));
  fresh();
});

test('a kids\' limit covers playlists', async () => {
  const mine = (await kid('/api/playlists', { name: 'Mine', kind: 'movie', id: 2 })).data.id;
  assert.equal((await kid(`/api/playlists/${mine}/add`, { kind: 'show', id: 10 })).status, 403);
  assert.equal((await kid(`/api/playlists/${mine}/add`, { kind: 'episode', id: 301 })).status, 403);
  // Something that was in there before the limit was set
  auth.userById(people.kid).playlists[0].items.push({ key: 9, kind: 'episode', id: 301, show: 10, ext: 422598, s: 4, e: 1, name: 'The Bear · S4 · E1' });
  const { data } = await kid(`/api/playlists/${mine}`);
  assert.deepEqual(titles(data), ['Paddington in Peru']);
  assert.equal((await kid('/api/playlists')).data.items[0].count, 1);
});

test('TVs have the same lists', async () => {
  const pair = (await client()('/api/tv/pair/start', { deviceName: 'Den' })).data;
  await mom('/api/tvs/link', { code: pair.code });
  const { token } = (await client()('/api/tv/pair/poll', { pairId: pair.pairId, poll: pair.poll })).data;
  const tv = client({ Authorization: `Bearer ${token}` });
  assert.equal((await tv('/api/tv/collections')).data.items.length, 1);
  assert.equal((await tv('/api/tv/collection/264')).data.items.length, 3);
  assert.equal((await tv('/api/tv/movie/5/collection')).data.collection.id, 264);
  assert.equal((await tv(`/api/tv/playlists/${list}`)).data.items.length, 4);
  const made = (await tv('/api/tv/playlists', { name: 'From the sofa', kind: 'movie', id: 6 })).data;
  assert.equal(made.count, 1);
  assert.equal((await tv(`/api/tv/playlists/${made.id}/add`, { kind: 'season', id: 10, season: 4 })).data.added, 3);
  assert.equal((await tv(`/api/tv/playlists/${made.id}/remove`, { kind: 'movie', id: 6 })).data.removed, 1);
  assert.equal((await tv(`/api/tv/playlists/${made.id}/delete`, {})).status, 200);
  assert.equal((await mom('/api/playlists')).data.items.length, 1);
});

test('Radarr not answering says so, and leaves the list alone', async () => {
  const real = store.get().services.radarr.url;
  store.get().services.radarr.url = 'http://127.0.0.1:9';
  fresh();
  const { data } = await mom(`/api/playlists/${list}`);
  assert.deepEqual([data.items.length, data.items[1].sub], [4, 'Radarr isn\'t answering']);
  store.get().services.radarr.url = real;
  fresh();
});
