// Where someone is in their audiobooks, to and from Audiobookshelf, and bookmarks.
// Run: node --test tests/books.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-books-'));
process.env.SB_BOOK_SEND_MS = '100';

let mocks, server, base, store, auth, booksync, abs;
const HOUR = 3600e3;

before(async () => {
  mocks = await startMocks();
  abs = mocks.state.abs = { id: 'abs-root', username: 'root', progress: [], bookmarks: [], sent: [] };
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  booksync = await import('../src/booksync.js');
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
const mine = (uid = 1) => store.get().progress[uid] || {};
const there = (id) => abs.progress.find((p) => p.libraryItemId === id);
const put = (id, x) => { abs.progress = abs.progress.filter((p) => p.libraryItemId !== id); abs.progress.push({ id: `p-${id}`, libraryItemId: id, episodeId: null, duration: 60, currentTime: 0, isFinished: false, hideFromContinueListening: false, lastUpdate: Date.now(), ...x }); };
const until = async (fn, what) => {
  for (let i = 0; i < 200; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); }
  assert.fail(`never happened: ${what}`);
};
const settle = () => new Promise((r) => setTimeout(r, 400));
const listening = async (who = admin) => (await who('/api/continue')).data.listening.items.map((x) => [x.id, x.pct]);

test('a book started in Audiobookshelf is in Continue listening, and its page resumes there', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  put('li_1', { currentTime: 33, lastUpdate: Date.now() - HOUR });
  abs.progress.push({ id: 'pod', libraryItemId: 'li_3', episodeId: 'ep1', currentTime: 5, duration: 60, lastUpdate: Date.now() });
  abs.progress.push({ id: 'ebook', libraryItemId: 'li_3', episodeId: null, currentTime: 0, ebookProgress: 0.4, duration: 0, lastUpdate: Date.now() });
  assert.equal((await admin('/api/settings/services/audiobookshelf/save', { url: mocks.urls.audiobookshelf, key: KEYS.audiobookshelf })).status, 200);
  assert.deepEqual(await listening(), [['li_1', 55]]);
  assert.equal((await admin('/api/books/item/li_1')).data.progress.pos, 33);
  assert.equal(there('li_3').id, 'pod', 'podcasts are left alone');
});

test('the account belongs to one person: nobody else sees it, and theirs isn\'t sent', async () => {
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  assert.deepEqual(await listening(mom), []);
  await mom('/api/progress', { key: 'book:li_2', pos: 12, dur: 60, now: true });
  await settle();
  assert.equal(there('li_2'), undefined);
  assert.deepEqual(await listening(mom), [['li_2', 20]]);
  assert.deepEqual(await listening(), [['li_1', 55]]);
});

test('listening in SignalBox goes to Audiobookshelf, with the time it was listened to', async () => {
  await admin('/api/progress', { key: 'book:li_1', pos: 40, dur: 60 });
  await until(() => there('li_1').currentTime === 40, 'sent');
  assert.equal(there('li_1').lastUpdate, mine()['book:li_1'].at);
  assert.ok(Math.abs(there('li_1').progress - 2 / 3) < 0.01);
});

test('closing a player that was paused doesn\'t undo what was heard since in Audiobookshelf', async () => {
  put('li_1', { currentTime: 50, lastUpdate: Date.now() + 1000 });
  await booksync.syncNow();
  assert.equal(mine()['book:li_1'].pos, 50);
  await admin('/api/progress', { key: 'book:li_1', pos: 40, dur: 60, now: true });
  await settle();
  assert.equal(mine()['book:li_1'].pos, 50);
  assert.equal(there('li_1').currentTime, 50);
  await admin('/api/progress', { key: 'book:li_1', pos: 41, dur: 60, now: true });
  await until(() => there('li_1').currentTime === 41, 'going back on purpose still counts');
});

test('finished, started again, and reset, in both directions', async () => {
  await admin('/api/progress', { key: 'book:li_1', pos: 60, dur: 60 });
  await until(() => there('li_1').isFinished, 'finished there');
  await admin('/api/progress', { key: 'book:li_1', pos: 5, dur: 60, now: true });
  await until(() => !there('li_1').isFinished && there('li_1').currentTime === 5, 'started again at the right place');
  await booksync.syncNow();
  abs.progress = [];
  await booksync.syncNow();
  assert.equal(mine()['book:li_1'], undefined, 'reset there');
  put('li_1', { isFinished: true });
  await booksync.syncNow();
  assert.equal(mine()['book:li_1'].done, true);
});

test('taken off Continue listening there, or cleared here', async () => {
  put('li_1', { currentTime: 20, lastUpdate: Date.now() + 5, hideFromContinueListening: true });
  await booksync.syncNow();
  assert.deepEqual(await listening(), []);
  assert.equal((await admin('/api/books/item/li_1')).data.progress.pos, 20, 'the place itself is kept');
  put('li_1', { currentTime: 25, lastUpdate: Date.now() + 10 });
  await booksync.syncNow();
  assert.deepEqual(await listening(), [['li_1', 42]]);
  await new Promise((r) => setTimeout(r, 20));
  await admin('/api/progress/clear', { key: 'book:li_1' });
  await until(() => !there('li_1'), 'cleared there');
  await booksync.syncNow();
  assert.deepEqual(await listening(), []);
});

test('what was listened to in SignalBox before is sent the first time, and sending can be turned off', async () => {
  store.progressFor(1)['book:li_2'] = { pos: 30, dur: 60, at: Date.now() - HOUR, done: false };
  store.progressFor(1)['book:gone'] = { pos: 30, dur: 60, at: Date.now() - HOUR, done: false };
  await booksync.syncNow();
  await until(() => there('li_2'), 'sent');
  assert.equal(there('li_2').currentTime, 30);
  await settle();
  assert.deepEqual(await listening(), [['li_2', 50]], 'a book that\'s gone isn\'t shown');
  await admin('/api/people/1', { links: { watchSend: false } });
  await admin('/api/progress', { key: 'book:li_2', pos: 45, dur: 60, now: true });
  await settle();
  assert.equal(there('li_2').currentTime, 30);
  await admin('/api/people/1', { links: { watchSend: true } });
  await booksync.syncNow();
  await until(() => there('li_2').currentTime === 45, 'sent once it\'s on again');
});

test('bookmarks: the owner\'s live in Audiobookshelf, everyone else\'s here', async () => {
  const at = '/api/books/item/li_1/bookmarks';
  assert.deepEqual((await admin(at, { time: 12.7, title: 'The good part' })).data.items, [{ time: 12, title: 'The good part' }]);
  assert.equal(abs.bookmarks[0].time, 12);
  await admin(at, { time: 12, title: 'Better name' });
  assert.deepEqual(abs.bookmarks.map((b) => b.title), ['Better name']);
  assert.deepEqual((await mom(at)).data.items, []);
  await mom(at, { time: 30, title: 'Mine' });
  await mom(at, { time: 8, title: 'Earlier' });
  assert.deepEqual((await mom(at)).data.items.map((b) => b.title), ['Earlier', 'Mine']);
  assert.equal(abs.bookmarks.length, 1);
  assert.deepEqual((await admin(`${at}/12/remove`, {})).data.items, []);
  assert.deepEqual((await mom(`${at}/30/remove`, {})).data.items.map((b) => b.title), ['Earlier']);
  assert.equal((await admin(at, { time: -1, title: 'x' })).status, 400);
  assert.equal((await admin(at, { time: 5, title: ' ' })).status, 400);
});

test('an admin can give the account to somebody else, or to nobody', async () => {
  const people = async () => (await admin('/api/people/links')).data.watch;
  let w = await people();
  assert.equal(w.audiobookshelf, true);
  assert.equal(w.people[0].now.find((x) => x.server === 'audiobookshelf').name, 'root');
  put('li_3', { currentTime: 15 });
  await booksync.syncNow();
  assert.equal(mine()['book:li_3'].from, 'audiobookshelf');
  await admin('/api/people/2', { links: { books: 'owner' } });
  assert.equal(mine()['book:li_3'], undefined, 'what came from there goes with it');
  assert.equal(mine(2)['book:li_3'].pos, 15);
  await admin('/api/people/2', { links: { books: 'auto' } });
  assert.equal(mine(2)['book:li_3'], undefined);
  assert.equal(mine()['book:li_3'].pos, 15);
  await admin('/api/people/1', { links: { books: 'off' } });
  assert.equal(mine()['book:li_3'], undefined);
  assert.equal((await admin('/api/people/1', { links: { books: 'nope' } })).status, 400);
  await admin('/api/people/1', { links: { books: 'auto' } });
});

test('when Audiobookshelf is down, everything here keeps working and the error shows', async () => {
  const { url } = store.get().services.audiobookshelf;
  store.get().services.audiobookshelf.url = 'http://127.0.0.1:9';
  await booksync.syncNow();
  assert.match(booksync.status(1)[0].error, /unreachable/);
  assert.equal(mine()['book:li_3'].pos, 15, 'nothing is lost');
  store.get().services.audiobookshelf.url = url;
  await booksync.syncNow();
  assert.equal(booksync.status(1)[0].error, '');
});

test('a series: its books in order, and the next one that isn\'t finished', async () => {
  abs.progress = [];
  put('li_1', { currentTime: 20 });
  await admin('/api/progress/clear', { key: 'book:li_1' });
  await admin('/api/progress/clear', { key: 'book:li_2' });
  await admin('/api/progress/clear', { key: 'book:li_3' });
  await settle();
  const s = (await admin('/api/books/item/li_2/series')).data.series;
  assert.deepEqual(s.map((x) => [x.name, x.items.map((b) => [b.id, b.number])]), [['The Long Shelf', [['li_1', 1], ['li_2', 2], ['li_3', 10]]]]);
  const next = async (id, tv = '') => (await admin(`/api${tv}/books/item/${id}/next`)).data.next;
  assert.equal((await next('li_1')).id, 'li_2');
  assert.equal((await next('li_1')).tracks.length, 2);
  assert.equal(await next('li_3'), null, 'the last one');
  await admin('/api/progress', { key: 'book:li_2', pos: 60, dur: 60, done: true, now: true });
  assert.equal((await next('li_1')).id, 'li_3', 'a finished one is skipped');
  await admin('/api/progress', { key: 'book:li_3', pos: 12, dur: 60, now: true });
  assert.equal((await next('li_1')).progress.pos, 12, 'and it starts where they were');
  assert.equal((await admin('/api/me/play', { nextBook: false })).data.play.nextBook, false);
  assert.equal(await next('li_1'), null, 'turned off');
  assert.equal((await admin('/api/me/play', { autoplay: true })).data.play.nextBook, false, 'saving something else leaves it off');
  await admin('/api/me/play', { nextBook: true });
  assert.equal((await next('li_1')).id, 'li_3');
});
