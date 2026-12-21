// Pages for people in the cast: where the list comes from, what's in the library, and what each person may see.
// Run: node --test tests/people.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-people-'));

let mocks, server, base, auth, people;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_WIKIDATA_URL = mocks.urls.wikidata;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  people = await import('../src/people.js');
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
const titles = (list) => list.map((x) => x.title);

test('setup: cast lists say who each person is', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  for (const id of ['radarr', 'sonarr']) assert.equal((await save(id)).status, 200);
  const { cast } = (await mom('/api/library/movie/2')).data;
  assert.deepEqual([cast[0].id, cast[0].name], [9001, 'Ada Brooks']);
  assert.equal((await client()('/api/person/9001')).status, 401, 'signed in only');
});

test('with only Radarr and Sonarr, Wikidata says what they\'re in and Radarr\'s cast lists add your own movies', async () => {
  const { status, data } = await mom('/api/person/9001');
  assert.equal(status, 200);
  assert.deepEqual([data.name, data.facts[0]], ['Ada Brooks', 'English actress']);
  // The Bear from Wikidata; the movies only from the cast lists, with the part
  assert.deepEqual(titles(data.library).sort(), ['Back to the Future', 'Paddington in Peru', 'The Bear', 'Wicked']);
  assert.equal(data.library.find((x) => x.title === 'Wicked').role, 'Captain Reyes');
  // Titles that aren't there yet, best known first; an id Radarr can't find is left out
  assert.deepEqual(titles(data.movies), ['Dune: Part Two', 'Anora']);
  assert.deepEqual([data.movies[0].extId, data.movies[0].libraryId], [693134, null]);
  assert.deepEqual(data.shows.map((x) => [x.title, x.extId]), [['Shrinking', 403245]]);
});

test('the list is kept, and someone Wikidata doesn\'t know still has your own movies', async () => {
  const calls = mocks.state.wikidataCalls;
  await admin('/api/person/9001');
  assert.equal(mocks.state.wikidataCalls, calls);
  const other = (await mom('/api/person/9002')).data;
  assert.equal(other.name, 'Milo Grant');
  assert.deepEqual([other.library.length, other.movies.length], [3, 0]);
  assert.equal((await mom('/api/person/555')).status, 404);
  mocks.state.wikidataDown = true;
  people.clearCaches();
  const down = (await mom('/api/person/9001')).data;
  assert.equal(down.library.length, 3);
  assert.match(down.note, /Only your own library/);
  mocks.state.wikidataDown = false;
});

test('a limited profile only gets titles within its rating', async () => {
  const id = (await admin('/api/people')).data.people.find((p) => p.username === 'mom').id;
  await admin(`/api/people/${id}`, { limit: 'kids' });
  const plain = (await mom('/api/person/9001')).data;
  assert.deepEqual(titles(plain.library).sort(), ['Back to the Future', 'Paddington in Peru', 'Wicked'], 'not The Bear (TV-MA)');
  assert.deepEqual([...plain.movies, ...plain.shows], []);
  // Seerr's list has no ratings, so each one is looked up first
  assert.equal((await save('seerr')).status, 200);
  const full = (await mom('/api/person/9001')).data;
  assert.deepEqual(titles(full.movies), ['The Wild Robot']);
  assert.deepEqual(full.shows, []);
  await admin(`/api/people/${id}`, { limit: null });
});

test('Seerr has the whole list: life story, parts, and shows by their TMDB id', async () => {
  mocks.state.seerrTitles['tv:136315'] = { name: 'Shrinking', externalIds: { tvdbId: 403245 }, credits: { cast: [{ id: 9001, name: 'Ada Brooks', character: 'Dana', profilePath: '/face.jpg' }] } };
  await mom('/api/list', { type: 'movie', extId: 693134 });
  const { data } = await mom('/api/person/9001');
  assert.match(data.bio, /restores old radios/);
  assert.match(data.facts.join(' | '), /^Born May 2, 1984 \(\d+\) \| Leeds, England$/);
  assert.equal(data.photo, 'https://image.tmdb.org/t/p/h632/mock-person-0.jpg');
  assert.deepEqual(titles(data.library), ['Back to the Future', 'Severance', 'Paddington in Peru', 'The Bear']);
  // Conclave is in Radarr without a file: it opens its own page. The talk show isn't a part.
  assert.deepEqual(data.movies.map((x) => [x.title, x.libraryId, x.listed]), [['Conclave', 1, false], ['Dune: Part Two', null, true], ['The Wild Robot', null, false]]);
  assert.equal(data.movies[2].role, 'Roz (voice) / Rummage (voice)');
  assert.deepEqual(data.shows.map((x) => [x.title, x.extId]), [['Shrinking', 'tmdb-136315']]);
  const page = (await mom('/api/title/show/tmdb-136315')).data;
  assert.deepEqual([page.title, page.extId, page.cast[0].id], ['Shrinking', 403245, 9001]);
  assert.equal((await mom('/api/title/show/tmdb-1')).status, 404);
});

test('TVs get the same page', async () => {
  const tv = client();
  const p = (await tv('/api/tv/pair/start', { deviceName: 'Den' })).data;
  await admin('/api/tvs/link', { code: p.code });
  const { token } = (await tv('/api/tv/pair/poll', { pairId: p.pairId, poll: p.poll })).data;
  const h = { Authorization: `Bearer ${token}` };
  const { data } = await tv('/api/tv/person/9001', undefined, h);
  assert.equal(data.library.length, 4);
  assert.match(data.library[0].poster || '', /^$|image\.tmdb\.org|thetvdb/);
  assert.equal((await tv('/api/tv/title/show/tmdb-136315', undefined, h)).data.extId, 403245);
});
