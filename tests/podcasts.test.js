// Podcasts from Audiobookshelf: the page, playing an episode, what plays next, and progress both ways.
// Run: node --test tests/podcasts.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-pods-'));
process.env.SB_BOOK_SEND_MS = '100';

let mocks, server, base, store, auth, booksync, books, abs;

before(async () => {
  mocks = await startMocks();
  mocks.state.pods = true;
  abs = mocks.state.abs = { id: 'abs-root', username: 'root', progress: [], bookmarks: [], sent: [] };
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  booksync = await import('../src/booksync.js');
  books = await import('../src/books.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  await admin('/api/settings/services/audiobookshelf/save', { url: mocks.urls.audiobookshelf, key: KEYS.audiobookshelf });
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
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
const until = async (fn, what) => {
  for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); }
  assert.fail(`never happened: ${what}`);
};
const there = (ep) => abs.progress.find((p) => p.episodeId === ep);
const ids = (list) => list.map((x) => x.id);

test('the page: every podcast A to Z, and the newest episodes first', async () => {
  const { data: d } = await admin('/api/podcasts');
  assert.deepEqual(d.shows.map((s) => [s.title, s.author]), [['Night Radio', 'Sam Okafor'], ['Signal Path', 'Ada Reyes']]);
  assert.deepEqual([d.hasBooks, d.hasPodcasts], [true, true]);
  assert.deepEqual(ids(d.recent).filter((x) => x.startsWith('pod_1')), ['pod_1.ep_3', 'pod_1.ep_2', 'pod_1.ep_1'], 'and not one without a file');
  const b = (await admin('/api/books/list')).data;
  assert.equal(b.hasPodcasts, true);
  assert.ok(b.items.every((x) => x.id.startsWith('li_')), 'the Books page has books only');
});

test('a podcast: episodes in the order they came out, by date or by number', async () => {
  const one = (await admin('/api/podcasts/pod_1')).data;
  assert.deepEqual(ids(one.episodes), ['pod_1.ep_1', 'pod_1.ep_2', 'pod_1.ep_3']);
  assert.equal(one.description, 'A weekly show about radios & the people who build them.\n\nNew on Mondays.');
  const two = (await admin('/api/podcasts/pod_2')).data;
  assert.deepEqual(ids(two.episodes), ['pod_2.n_1', 'pod_2.n_2', 'pod_2.n_10']);
  assert.equal(two.serial, true);
  assert.equal((await admin('/api/podcasts/pod_9')).status, 404);
  assert.equal((await admin('/api/podcasts/li_1')).status, 400);
});

test('an episode has everything the player needs, and its notes are plain words', async () => {
  const e = (await admin('/api/books/item/pod_1.ep_3')).data;
  assert.equal(e.author, 'Signal Path');
  assert.equal(e.tracks.length, 1);
  assert.equal(e.description, 'We listen to the quiet band.\n\n• Beacons\n• Time signals\n\nThanks & see you');
  assert.equal((await admin('/api/books/item/pod_1.ep_2')).data.chapters.length, 2);
  assert.equal((await admin('/api/books/item/pod_1.ep_4')).status, 404, 'no file yet');
  assert.equal((await admin('/api/books/item/pod_1.nope')).status, 404);
  assert.equal((await admin('/api/books/item/pod_1')).status, 400, 'a podcast by itself isn\'t something to play');
  assert.deepEqual((await admin('/api/books/item/pod_1.ep_3/series')).data.series, []);
});

test('searching finds podcasts and episodes', async () => {
  const d = (await admin('/api/podcasts?q=roof')).data;
  assert.deepEqual([d.shows.length, ids(d.recent)], [0, ['pod_1.ep_2']]);
  assert.deepEqual(ids((await admin('/api/podcasts?q=okafor')).data.shows), ['pod_2']);
});

test('progress goes to Audiobookshelf under the episode, and comes back from it', async () => {
  await admin('/api/progress', { key: 'book:pod_1.ep_2', pos: 12, dur: 30, now: true });
  await until(() => there('ep_2'), 'sent');
  assert.deepEqual([there('ep_2').libraryItemId, there('ep_2').currentTime], ['pod_1', 12]);
  abs.progress.push({ id: 'p-n1', libraryItemId: 'pod_2', episodeId: 'n_1', currentTime: 7, duration: 30, isFinished: false, lastUpdate: Date.now() });
  await booksync.syncNow();
  const l = (await admin('/api/continue')).data.listening.items;
  assert.deepEqual(l.map((x) => [x.id, x.podcast, x.pct]).sort(), [['pod_1.ep_2', 'pod_1', 40], ['pod_2.n_1', 'pod_2', 23]]);
  assert.deepEqual([booksync.status(1)[0].count, booksync.status(1)[0].episodes], [0, 2]);
  assert.deepEqual((await mom('/api/continue')).data.listening.items, [], 'nobody else\'s');
  await admin('/api/progress/clear', { key: 'book:pod_1.ep_2' });
  await until(() => !there('ep_2'), 'cleared there');
  assert.ok(there('n_1'), 'and only that one');
});

test('a finished episode is no longer new for them, but still is for somebody else', async () => {
  await admin('/api/progress', { key: 'book:pod_1.ep_3', pos: 30, dur: 30, done: true, now: true });
  await until(() => there('ep_3') && there('ep_3').isFinished, 'finished there');
  books.clearCaches();
  assert.ok(!ids((await admin('/api/podcasts')).data.recent).includes('pod_1.ep_3'));
  assert.ok(ids((await mom('/api/podcasts')).data.recent).includes('pod_1.ep_3'));
});

test('next is the episode after it that isn\'t finished, unless they turned that off', async () => {
  const next = async (id, who = mom) => ((await who(`/api/books/item/${id}/next`)).data.next || {}).id;
  assert.equal(await next('pod_1.ep_1'), 'pod_1.ep_2');
  assert.equal(await next('pod_2.n_2'), 'pod_2.n_10');
  assert.equal(await next('pod_1.ep_3'), undefined, 'the newest one');
  assert.equal(await next('pod_1.ep_2', admin), undefined, 'the admin has finished the one after it');
  await mom('/api/me/play', { nextBook: false });
  assert.equal(await next('pod_1.ep_1'), undefined);
  await mom('/api/me/play', { nextBook: true });
});

test('bookmarks in an episode stay in SignalBox, also the owner\'s', async () => {
  const at = '/api/books/item/pod_1.ep_1/bookmarks';
  assert.deepEqual((await admin(at, { time: 9, title: 'Good bit' })).data.items, [{ time: 9, title: 'Good bit' }]);
  assert.equal(abs.bookmarks.length, 0);
  assert.deepEqual((await mom(at)).data.items, []);
  // Their own links are something else, also called bookmarks
  assert.deepEqual((await admin('/api/me/links')).data.links, []);
  assert.equal((await admin('/api/me/links', { url: 'https://example.org', name: 'Example' })).status, 200);
  assert.deepEqual((await admin(at)).data.items.length, 1);
  assert.deepEqual((await admin(`${at}/9/remove`, {})).data.items, []);
});

test('spots saved by an older version, where the links belong, are moved', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sb-old-'));
  const user = { id: 1, username: 'mom', bookmarks: { li_1: [{ time: 8, title: 'Earlier' }] } };
  writeFileSync(join(dir, 'signalbox.json'), JSON.stringify({ users: [user, { id: 2, username: 'pop', bookmarks: [{ id: 5, name: 'Mine', url: 'https://example.org' }] }] }));
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `const s = await import(${JSON.stringify(new URL('../src/store.js', import.meta.url).href)}); console.log(JSON.stringify(s.load().users)); process.exit(0)`], { env: { ...process.env, SB_CONFIG_DIR: dir }, encoding: 'utf8' });
  const [a, b] = JSON.parse(out.trim().split('\n').pop());
  assert.deepEqual([a.bookmarks, a.bookMarks], [undefined, user.bookmarks]);
  assert.equal(b.bookmarks.length, 1);
});

test('TVs: podcasts are after the books, newest first, and an episode opens like a book', async () => {
  const home = await books.tvHome();
  assert.deepEqual(home.libraries.map((l) => l.name), ['Audiobooks', 'Podcasts']);
  assert.ok(home.recent.every((x) => !x.podcast), 'new books aren\'t pushed out by new episodes');
  const page = await books.tvList(new URLSearchParams({ library: 'lib_pods', limit: '2', offset: '2', sort: 'title' }));
  assert.equal(page.total, home.libraries[1].total);
  assert.equal(page.items.length, 2);
  const e = await books.tvItem('pod_1.ep_3');
  assert.deepEqual([e.series, e.author], ['Signal Path', 'Ada Reyes']);
  assert.equal(e.tracks[0].stream, '/api/stream/book/pod_1.ep_3/ino1');
});
