// The reader: comics page by page from Kavita and Komga, EPUBs cleaned chapter by chapter, PDFs, and places kept.
// Run: node --test tests/reader.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS, LOGINS } from './mock.js';
import { makeEpub, makeZip } from './books.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-read-'));
let mocks, server, base, auth;

before(async () => {
  mocks = await startMocks();
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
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
  return async (path, body, raw = false) => {
    const h = {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    if (raw) return res;
    return { status: res.status, data: await res.json() };
  };
}
const admin = client();
const mom = client();

test('setup', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const [id, b] of [['kavita', { key: KEYS.kavita }], ['komga', { key: KEYS.komga }], ['calibreweb', LOGINS.calibreweb]]) {
    assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], ...b })).status, 200, id);
  }
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
});

test('a Kavita comic: pages through SignalBox, the place from Kavita, saved back', async () => {
  const o = await admin('/api/read/open/kavita/7');
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.deepEqual([o.data.kind, o.data.pages, o.data.title, o.data.place.page, o.data.source], ['pages', 5, 'Frieren - Vol. 2', 2, 'Kavita']);
  const img = await admin(`/api/read/${o.data.key}/page/4`, undefined, true);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await admin(`/api/read/${o.data.key}/page/5`, undefined, true)).status, 404, 'no page past the end');
  assert.equal((await admin(`/api/read/${o.data.key}/progress`, { page: 3 })).status, 200);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(mocks.state.reads.pop(), { svc: 'kavita', chapterId: 70, volumeId: 3, seriesId: 7, libraryId: 1, pageNum: 3 });
  assert.equal((await admin('/api/read/open/kavita/7')).data.place.page, 3, 'SignalBox remembers it too');
  assert.equal((await admin(`/api/read/${o.data.key}/progress`, { page: 99 })).status, 400);
});

test('only admins, and the API key never reaches the browser', async () => {
  const o = await admin('/api/read/open/kavita/7');
  assert.ok(!JSON.stringify(o.data).includes(KEYS.kavita));
  assert.equal((await mom('/api/read/open/kavita/7')).status, 403);
  assert.equal((await mom(`/api/read/${o.data.key}/page/1`, undefined, true)).status, 403);
  assert.equal((await mom(`/api/read/${o.data.key}/chapter/0`)).status, 403);
  assert.equal((await admin('/api/read/open/grimmory/41')).status, 404);
  assert.equal((await admin('/api/read/0123456789abcdef01234567/page/1', undefined, true)).status, 404, 'an unknown book');
});

test('an EPUB from Kavita: chapters cleaned, pictures from inside the book, the contents list', async () => {
  const o = (await admin('/api/read/open/kavita/9')).data;
  assert.deepEqual([o.kind, o.chapters, o.sub], ['epub', 2, 'Ada Lovelace']);
  assert.deepEqual(o.toc, [{ title: 'Chapter One', ch: 0 }, { title: 'Chapter Two', ch: 1 }]);
  const c = (await admin(`/api/read/${o.key}/chapter/0`)).data;
  assert.equal(c.title, 'Chapter One');
  const html = c.html;
  for (const bad of ['<script', 'alert(', 'onclick', 'onerror', 'style=', 'javascript:', '<iframe', '<form', '<input', '<svg', 'evil.example', 'class=']) assert.ok(!html.includes(bad), `${bad} is gone: ${html}`);
  assert.match(html, /<h1>Chapter One<\/h1>/);
  assert.match(html, /dark &amp; stormy night — the <em>signal<\/em> came\u00a0through/);
  assert.match(html, /<a href="https:\/\/example\.org\/more" target="_blank" rel="noopener noreferrer">outside<\/a>/);
  assert.match(html, /<a href="#" data-ch="1" data-at="bk-part2">next part<\/a>/);
  assert.match(html, /3 &lt; 4 and a <b>bold <i>move<\/i><\/b>/, 'tags closed in order');
  const pics = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.equal(pics.length, 2, 'the picture and the SVG cover picture');
  const pic = await admin(pics[0], undefined, true);
  assert.equal(pic.headers.get('content-type'), 'image/png');
  assert.equal((await admin(`/api/read/${o.key}/res?p=OEBPS/style.css`, undefined, true)).status, 404, 'only pictures come out of a book');
  assert.equal((await admin(`/api/read/${o.key}/res?p=../../etc/passwd.png`, undefined, true)).status, 404);
  const c2 = (await admin(`/api/read/${o.key}/chapter/1`)).data;
  assert.match(c2.html, /<h2 id="bk-part2">Chapter Two<\/h2>/);
  await admin(`/api/read/${o.key}/progress`, { ch: 1, pos: 0.42 });
  const again = (await admin('/api/read/open/kavita/9')).data;
  assert.deepEqual(again.place, { ch: 1, pos: 0.42 });
  assert.equal(readdirSync(join(process.env.SB_CONFIG_DIR, 'cache', 'books')).length, 1, 'downloaded once');
});

test('Komga: a comic page by page, a series opens its next unread book, PDFs pass through', async () => {
  const c = (await admin('/api/read/open/komga/b0B7K')).data;
  assert.deepEqual([c.kind, c.pages, c.place.page, c.sub], ['pages', 40, 9, 'Saga']);
  assert.equal((await admin(`/api/read/${c.key}/page/0`, undefined, true)).status, 200);
  await admin(`/api/read/${c.key}/progress`, { page: 39 });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(mocks.state.reads.pop(), { svc: 'komga', book: '0B7K', page: 40, completed: true }, 'the last page marks it read');
  const s = (await admin('/api/read/open/komga/s0S1A')).data;
  assert.deepEqual([s.kind, s.title], ['epub', 'Monstress 2']);
  const p = (await admin('/api/read/open/komga/b0B03')).data;
  assert.equal(p.kind, 'pdf');
  const f = await admin(`/api/read/${p.key}/file`, undefined, true);
  assert.equal(f.headers.get('content-type'), 'application/pdf');
  assert.equal(f.headers.get('content-security-policy'), "frame-ancestors 'self'");
  assert.match(Buffer.from(await f.arrayBuffer()).toString('latin1'), /^%PDF/);
  const k = (await admin('/api/read/open/kavita/12')).data;
  assert.equal(k.kind, 'pdf');
  assert.equal((await admin(`/api/read/${k.key}/file`, undefined, true)).status, 200);
});

test('Calibre-Web: an EPUB, or a CBZ when that\'s all there is (pages in name order)', async () => {
  const e = (await admin('/api/read/open/calibreweb/40')).data;
  assert.deepEqual([e.kind, e.title], ['epub', 'Piranesi & Other Stories']);
  const z = (await admin('/api/read/open/calibreweb/41')).data;
  assert.deepEqual([z.kind, z.pages], ['pages', 3]);
  const pg = await admin(`/api/read/${z.key}/page/2`, undefined, true);
  assert.equal(pg.headers.get('content-type'), 'image/png');
  assert.equal((await admin('/api/read/open/calibreweb/99')).status, 422);
});

test('the ZIP reader and EPUB parser refuse broken files politely', async () => {
  const { openZip } = await import('../src/zip.js');
  const { parseBook } = await import('../src/epub.js');
  const { writeFileSync } = await import('node:fs');
  const f = join(process.env.SB_CONFIG_DIR, 'junk.zip');
  writeFileSync(f, 'not a zip at all');
  assert.throws(() => openZip(f), /isn't a ZIP/);
  writeFileSync(f, makeZip([['hello.txt', 'hi']]));
  const z = openZip(f);
  assert.equal(z.get('hello.txt').toString(), 'hi');
  assert.throws(() => parseBook(z), /container\.xml/);
  z.close();
  writeFileSync(f, makeEpub());
  const z2 = openZip(f);
  assert.equal(parseBook(z2).title, 'The Little Signal');
  z2.close();
});
