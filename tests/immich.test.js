// The Immich library: whose it is, browsing, changing, albums, people, search, uploads and downloads,
// against a pretend Immich acting as versions 2, 3 and 4.
// Run: node --test tests/immich.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-immich-'));
process.env.TZ = 'America/Chicago';

let mocks, server, base, auth, store, lib, im;

before(async () => {
  mocks = await startMocks();
  im = mocks.state.immich;
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  lib = await import('../src/immichlib.js');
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
  const call = async (path, body) => {
    const h = cookie ? { Cookie: cookie } : {};
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
  call.raw = (path, opts = {}) => fetch(base + path, { ...opts, headers: { Cookie: cookie, 'X-SignalBox': '1', ...(opts.headers || {}) } });
  return call;
}
const tanner = client();
const mom = client();
const alex = client(); // another admin
const month = async (view = 'timeline', extra = '') => {
  const out = [];
  for (const b of (await tanner(`/api/immich/buckets?view=${view}${extra}`)).data.months) out.push(...(await tanner(`/api/immich/bucket?view=${view}${extra}&b=${b.b}`)).data.items);
  return out;
};
const as = (v) => { im.version = v; lib.clearCaches(); };

test('setup', async () => {
  assert.equal((await tanner('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  assert.equal((await tanner('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' })).status, 200);
  assert.equal((await tanner('/api/people', { displayName: 'Alex', username: 'alex', password: 'alex-password-1', role: 'admin' })).status, 200);
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
  await alex('/api/login', { username: 'alex', password: 'alex-password-1' });
  assert.equal((await alex('/api/me')).data.user.role, 'admin');
  assert.equal((await tanner('/api/immich/home')).status, 400, 'nothing to open before Immich is connected');
  assert.equal((await tanner('/api/settings/services/immich/save', { url: mocks.urls.immich, key: KEYS.immich })).status, 200);
});

test('only the admin who connected it can open the library', async () => {
  assert.equal((await tanner('/api/me')).data.immich, true);
  assert.equal((await tanner('/api/immich/home')).status, 200);
  const id = im.assets[0].id;
  for (const who of [mom, alex]) {
    assert.equal((await who('/api/me')).data.immich, false);
    for (const p of ['home', 'buckets', 'albums', 'people', 'search?q=dog', `asset/${id}`, `thumb/${id}`, `video/${id}`, `file/${id}`, `zip/${'0'.repeat(32)}`]) assert.equal((await who(`/api/immich/${p}`)).status, 403, p);
    for (const p of ['do', 'albums', 'zip', 'upload', 'trash/empty', `upload/${'0'.repeat(32)}`]) assert.equal((await who(`/api/immich/${p}`, { ids: [id], do: 'trash', confirm: true })).status, 403, p);
    assert.equal((await who(`/api/img/immich?id=${id}`)).status, 403);
  }
  assert.equal((await client()('/api/immich/home')).status, 401);
  // The dashboard card still works for the other admin, without the pictures
  const card = (await alex('/api/photos')).data;
  assert.equal(card.photos, 48213);
  assert.equal(card.recent.length, 0);
  assert.equal((await tanner('/api/photos')).data.recent.length, 8);
  assert.equal(im.assets.filter((a) => a.trashed).length, 1, 'nothing was changed');
});

test('saving the connection without the key doesn\'t hand the library to another admin', async () => {
  assert.equal((await alex('/api/settings/services/immich/save', { url: mocks.urls.immich, publicUrl: 'https://photos.example.com' })).status, 200);
  assert.equal((await alex('/api/me')).data.immich, false);
  assert.equal((await tanner('/api/me')).data.immich, true);
  // A connection from before 0.76 has no owner saved: it's the first admin's
  delete store.get().services.immich.ownerId;
  assert.equal((await tanner('/api/me')).data.immich, true);
  assert.equal((await alex('/api/me')).data.immich, false);
  // Someone who types the key in has it anyway
  await alex('/api/settings/services/immich/save', { url: mocks.urls.immich, key: KEYS.immich });
  assert.equal((await alex('/api/me')).data.immich, true);
  assert.equal((await tanner('/api/me')).data.immich, false);
  await tanner('/api/settings/services/immich/save', { url: mocks.urls.immich, key: KEYS.immich });
});

for (const v of [[2, 4, 1], [3, 4, 0], [4, 0, 1]]) {
  test(`browsing and changing on Immich ${v[0]}`, async () => {
    as(v);
    const all = await month();
    assert.equal(all.length, im.assets.filter((a) => a.ownerId === im.albums[0].owner && !a.trashed && a.visibility === 'timeline').length);
    assert.ok(all.every((x, i) => !i || all[i - 1].t >= x.t), 'newest first');
    const vid = all.find((x) => x.v);
    assert.equal(vid.dur, 12, 'the length of a video');
    assert.equal(all.find((x) => !x.v).dur, 0);
    const a0 = im.assets.find((a) => a.id === all[0].id);
    assert.equal(all[0].t, a0.at - 6 * 3600e3, 'the time where it was taken');

    const ids = [all[0].id, all[1].id];
    assert.equal((await tanner('/api/immich/do', { do: 'favorite', ids })).status, 200);
    assert.ok((await month('favorites')).filter((x) => ids.includes(x.id)).every((x) => x.fav));
    await tanner('/api/immich/do', { do: 'unfavorite', ids });
    await tanner('/api/immich/do', { do: 'archive', ids });
    assert.equal((await month()).length, all.length - 2);
    assert.ok(ids.every((i) => im.assets.find((a) => a.id === i).visibility === 'archive'));
    assert.equal((await month('archive')).length, 3);
    await tanner('/api/immich/do', { do: 'unarchive', ids });
    await tanner('/api/immich/do', { do: 'trash', ids });
    assert.equal((await month('trash')).length, 3);
    await tanner('/api/immich/do', { do: 'restore', ids });
    assert.equal((await month()).length, all.length);

    const one = (await tanner(`/api/immich/asset/${all[0].id}`)).data;
    assert.equal(one.cam, 'Apple iPhone 17 Pro');
    assert.equal(one.place, 'Tyler, Texas, United States');
    assert.equal(one.shot, 'f/1.78 · 1/120 s · 7 mm · ISO 64');
    await tanner(`/api/immich/asset/${all[0].id}`, { description: 'At the lake' });
    assert.equal((await tanner(`/api/immich/asset/${all[0].id}`)).data.description, 'At the lake');
    await tanner(`/api/immich/asset/${all[0].id}`, { description: '  ' });
    assert.equal(im.writes.at(-1).b.description, v[0] >= 4 ? null : '');
    const was = im.assets.find((a) => a.id === all[0].id).at;
    await tanner(`/api/immich/asset/${all[0].id}`, { taken: '2024-07-04T21:15' });
    assert.equal(im.writes.at(-1).b.dateTimeOriginal, '2024-07-04T21:15:00.000-06:00');
    assert.equal((await tanner(`/api/immich/asset/${all[0].id}`)).data.t, Date.parse('2024-07-04T21:15:00Z'));
    im.assets.find((a) => a.id === all[0].id).at = was;

    const al = (await tanner('/api/immich/albums')).data.albums;
    assert.deepEqual(al.map((x) => [x.name, x.mine, x.canAdd]).sort(), [['Lake weekend', true, true], ['Mom\'s garden', false, false]]);
    const made = (await tanner('/api/immich/albums', { name: 'New one', ids })).data;
    assert.equal((await month('album', `&id=${made.id}`)).length, 2);
    assert.deepEqual((({ count, already }) => ({ count, already }))((await tanner(`/api/immich/album/${made.id}/add`, { ids: [ids[0], all[3].id] })).data), { count: 1, already: 1 });
    await tanner(`/api/immich/album/${made.id}/remove`, { ids: [ids[0]] });
    await tanner(`/api/immich/album/${made.id}`, { name: 'Renamed', cover: all[3].id });
    const got = (await tanner(`/api/immich/album/${made.id}`)).data;
    assert.deepEqual([got.name, got.count, got.cover, got.mine], ['Renamed', 2, all[3].id, true]);
    assert.equal((await tanner(`/api/immich/album/${made.id}/delete`, {})).status, 400, 'needs confirming');
    assert.equal((await tanner(`/api/immich/album/${made.id}/delete`, { confirm: true })).status, 200);
    assert.equal(im.albums.length, 2);

    const emma = (await tanner('/api/immich/people')).data.people;
    assert.equal(emma[0].name, 'Emma');
    await tanner(`/api/immich/person/${emma[1].id}`, { name: 'Jake' });
    assert.equal((await tanner(`/api/immich/person/${emma[1].id}`)).data.name, 'Jake');
    await tanner(`/api/immich/person/${emma[1].id}`, { name: '' });
    assert.ok((await month('person', `&id=${emma[0].id}`)).length > 5);

    const file = Buffer.from(`photo for version ${v[0]}`);
    const up = (await tanner('/api/immich/upload', { name: 'Über/näme.jpg', size: file.length, mtime: Date.parse('2024-05-01T12:00:00Z') })).data;
    await tanner.raw(`/api/immich/upload/${up.id}?at=0`, { method: 'POST', body: file });
    const fin = await tanner(`/api/immich/upload/${up.id}/finish`, {});
    assert.equal(fin.status, 200, JSON.stringify(fin.data));
    assert.equal(im.uploads.at(-1).name, 'näme.jpg');
    assert.equal(im.uploads.at(-1).at, '2024-05-01T12:00:00.000Z');
    await tanner('/api/immich/do', { do: 'delete', ids: [fin.data.id], confirm: true });
  });
}

test('deleting for good needs confirming, and other people\'s photos can\'t be changed', async () => {
  const id = im.assets.find((a) => a.trashed).id;
  assert.equal((await tanner('/api/immich/do', { do: 'delete', ids: [id] })).status, 400);
  assert.ok(im.assets.some((a) => a.id === id));
  const moms = im.assets.find((a) => a.name === 'mom.jpg');
  const r = await tanner('/api/immich/do', { do: 'trash', ids: [moms.id] });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /belong to someone else/);
  assert.equal((await tanner('/api/immich/trash/empty', {})).status, 400);
  assert.equal((await tanner('/api/immich/trash/empty', { confirm: true })).data.count, 1);
  assert.ok(!im.assets.some((a) => a.id === id));
  for (const b of [{ do: 'constructor', ids: [moms.id] }, { do: 'trash', ids: ['../x'] }, { do: 'trash', ids: [] }]) assert.ok((await tanner('/api/immich/do', b)).status >= 400);
  im.denied = true;
  const d = await tanner('/api/immich/do', { do: 'favorite', ids: [im.assets[0].id] });
  im.denied = false;
  assert.equal(d.status, 502, 'not 401, which would sign the browser out');
  assert.match(d.data.error, /API key may be missing a permission/);
});

test('search by what\'s in the picture, file name and description', async () => {
  const one = (await tanner('/api/immich/search?q=dog')).data;
  assert.equal(one.items.length, 6);
  assert.equal(one.next, 2);
  const two = (await tanner('/api/immich/search?q=dog&page=2')).data;
  assert.ok(two.items.length && !two.items.some((x) => one.items.some((y) => y.id === x.id)));
  assert.equal((await tanner('/api/immich/search?q=img_4199&by=name')).data.items.length, 1);
  assert.equal((await tanner('/api/immich/search?q=snow&by=description')).data.items[0].name, 'IMG_4199.HEIC');
});

test('pictures, video ranges, originals and zips', async () => {
  const pic = im.assets[0].id;
  const t = await tanner.raw(`/api/immich/thumb/${pic}?size=l`);
  assert.equal(t.headers.get('content-type'), 'image/png');
  const v = await tanner.raw(`/api/immich/video/${im.assets[2].id}`, { headers: { Range: 'bytes=2-4' } });
  assert.equal(v.status, 206);
  assert.equal(v.headers.get('content-range'), 'bytes 2-4/10');
  assert.equal(await v.text(), '234');
  const o = await tanner.raw(`/api/immich/file/${pic}`);
  assert.match(o.headers.get('content-disposition'), /^attachment; filename="IMG_4200\.HEIC"/);
  assert.equal(await o.text(), 'original');
  const a = (await tanner('/api/immich/zip', { ids: im.assets.slice(0, 5).map((x) => x.id) })).data;
  const b = (await tanner('/api/immich/zip', { ids: im.assets.slice(5, 8).map((x) => x.id), token: a.token })).data;
  assert.equal(b.count, 8);
  assert.equal(await (await tanner.raw(b.url)).text(), 'zip:8');
  assert.equal((await tanner.raw(`/api/immich/thumb/${pic.replace(/^0/, 'f')}`)).status, 404);
});

test('uploads: in parts, sent again after a dropped connection, duplicates, and files Immich doesn\'t take', async () => {
  const file = Buffer.alloc(5 * 1024 * 1024 + 33, 7);
  const start = async (name, size) => (await tanner('/api/immich/upload', { name, size, mtime: 0 })).data;
  const part = async (id, at, data) => { const r = await tanner.raw(`/api/immich/upload/${id}?at=${at}`, { method: 'POST', body: data }); return { status: r.status, ...(await r.json()) }; };
  const u = await start('big.jpg', file.length);
  assert.equal((await part(u.id, 0, file.subarray(0, u.part))).have, u.part);
  assert.equal((await tanner(`/api/immich/upload/${u.id}/finish`, {})).status, 409, 'not complete');
  assert.equal((await part(u.id, u.part + 5, file.subarray(0, 5))).status, 409, 'a gap');
  assert.equal((await part(u.id, 0, file.subarray(0, u.part))).have, u.part, 'the same part again');
  assert.equal((await part(u.id, u.part, Buffer.alloc(file.length))).status, 413, 'more than it said');
  assert.equal((await part(u.id, u.part, file.subarray(u.part))).have, file.length);
  assert.equal((await mom(`/api/immich/upload/${u.id}/finish`, {})).status, 403);
  assert.equal((await tanner(`/api/immich/upload/${u.id}/finish`, {})).data.duplicate, false);
  assert.ok(im.uploads.at(-1).data === file.toString('latin1'), 'arrived in one piece');
  const again = await start('copy.jpg', file.length);
  await part(again.id, 0, file.subarray(0, u.part));
  await part(again.id, u.part, file.subarray(u.part));
  assert.equal((await tanner(`/api/immich/upload/${again.id}/finish`, {})).data.duplicate, true);
  const t = await start('notes.txt', 3);
  await part(t.id, 0, 'abc');
  assert.equal((await tanner(`/api/immich/upload/${t.id}/finish`, {})).data.error, 'Immich doesn\'t support that kind of file');
  assert.equal((await tanner('/api/immich/upload', { name: 'x.jpg', size: 0 })).status, 400);
  // Nothing stays behind, and leftovers from a restart are swept up
  const dir = join(process.env.SB_CONFIG_DIR, 'cache', 'immich-up');
  assert.deepEqual(readdirSync(dir), []);
  writeFileSync(join(dir, `${'a'.repeat(32)}.part`), 'x');
  const live = await start('later.jpg', 10);
  lib.sweep();
  assert.deepEqual(readdirSync(dir), [`${live.id}.part`]);
  lib.sweep(Date.now() + 2 * 3600e3);
  assert.deepEqual(readdirSync(dir), []);
});

/* ---------- On TVs ---------- */

async function linkTv(who, shared) {
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify(body) }).then((r) => r.json());
  const s = await post('/api/tv/pair/start', { deviceName: shared ? 'Den' : 'Bedroom' });
  const { tv } = (await who('/api/tvs/link', { code: s.code, shared })).data;
  const got = await post('/api/tv/pair/poll', { pairId: s.pairId, poll: s.poll });
  const t = {
    id: tv.id, profile: '',
    get: async (path) => { const r = await fetch(base + path, { headers: { Authorization: `Bearer ${got.token}`, ...(t.profile ? { 'X-SignalBox-Profile': t.profile } : {}) } }); return { status: r.status, data: await r.json() }; },
    pick: async (id, pin) => fetch(`${base}/api/tv/profile`, { method: 'POST', headers: { Authorization: `Bearer ${got.token}`, 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ id, pin }) }).then(async (r) => { const d = await r.json(); if (r.ok) t.profile = d.profile; return r.status; }),
    media: (path) => fetch(`${base}${path}${path.includes('?') ? '&' : '?'}k=${got.mediaKey}${t.profile ? `&p=${t.profile}` : ''}`),
  };
  return t;
}
const LISTS = ['/api/tv/immich/page?view=timeline', '/api/tv/immich/albums', '/api/tv/immich/people'];
const mediaOf = (id) => [`/api/immich/thumb/${id}`, `/api/immich/thumb/${id}?size=l`, `/api/immich/video/${id}`, `/api/img/immich?id=${id}`];
async function shows(t, yes) {
  const id = im.assets[0].id;
  for (const p of [...LISTS, `/api/tv/immich/info/${id}`]) assert.equal((await t.get(p)).status, yes ? 200 : 403, p);
  for (const p of mediaOf(id)) { const r = await t.media(p); await r.arrayBuffer(); assert.equal(r.status, yes ? 200 : 403, p); }
}

test('a TV shows nothing until the owner turns it on for that TV', async () => {
  as([4, 0, 1]);
  const mine = await linkTv(tanner, false);
  const alexs = await linkTv(alex, false);
  assert.equal((await mine.get('/api/tv/me')).data.immich, 'off');
  await shows(mine, false);
  assert.equal((await alexs.get('/api/tv/me')).data.immich, null, 'other admins never hear about it');
  await shows(alexs, false);

  const list = (await tanner('/api/tvs')).data.immich;
  assert.deepEqual(list.tvs.map((t) => [t.id, t.on]), [[mine.id, false]], 'only their own TVs and shared ones');
  assert.equal((await alex('/api/tvs')).data.immich, null);
  assert.equal((await alex(`/api/tvs/${alexs.id}/immich`, { on: true })).status, 403);
  assert.equal((await mom(`/api/tvs/${mine.id}/immich`, { on: true })).status, 403);
  assert.equal((await tanner(`/api/tvs/${alexs.id}/immich`, { on: true })).status, 404, 'not on someone else\'s TV');

  assert.equal((await tanner(`/api/tvs/${mine.id}/immich`, { on: true })).status, 200);
  assert.equal((await mine.get('/api/tv/me')).data.immich, 'on');
  await shows(mine, true);
  await shows(alexs, false);
  // Looking only: the TV's key opens pictures and videos, not files, zips or changes
  const id = im.assets[0].id;
  for (const p of [`/api/immich/file/${id}`, '/api/immich/buckets', '/api/immich/home', `/api/immich/asset/${id}`]) assert.equal((await mine.media(p)).status, 401, p);

  await tanner(`/api/tvs/${mine.id}/immich`, { on: false });
  await shows(mine, false);
});

test('on a Shared TV it needs the owner\'s PIN, and only their profile gets it', async () => {
  const den = await linkTv(tanner, true);
  const ids = Object.fromEntries((await tanner('/api/people')).data.people.map((p) => [p.username, p.id]));
  await den.pick(ids.tanner);
  assert.equal((await tanner(`/api/tvs/${den.id}/immich`, { on: true })).status, 409, 'no PIN, no photos');
  await shows(den, false);

  assert.equal((await tanner('/api/me/pin', { pin: '2468' })).status, 200);
  assert.equal((await tanner(`/api/tvs/${den.id}/immich`, { on: true })).status, 200);
  assert.equal(await den.pick(ids.tanner, '1111'), 403);
  assert.equal(await den.pick(ids.tanner, '2468'), 200);
  assert.equal((await den.get('/api/tv/me')).data.immich, 'on');
  await shows(den, true);
  for (const who of ['mom', 'alex']) {
    await den.pick(ids[who]);
    assert.equal((await den.get('/api/tv/me')).data.immich, null);
    await shows(den, false);
  }
  // Taking the PIN off stops it, even though it was turned on
  assert.equal((await tanner('/api/me/pin', { pin: '', password: 'correct-horse-battery' })).status, 200);
  await den.pick(ids.tanner);
  assert.equal((await den.get('/api/tv/me')).data.immich, 'pin');
  await shows(den, false);
  // Another admin giving the owner a PIN they know doesn't open it either
  assert.equal((await alex(`/api/people/${ids.tanner}`, { pin: '9999' })).status, 200);
  assert.equal(await den.pick(ids.tanner, '9999'), 200);
  assert.equal((await den.get('/api/tv/me')).data.immich, 'off');
  await shows(den, false);
});

test('a TV gets the library in pages, across months, with nothing twice', async () => {
  const t = await linkTv(tanner, false);
  await tanner(`/api/tvs/${t.id}/immich`, { on: true });
  for (const v of [[2, 5, 0], [3, 1, 0], [4, 0, 1]]) {
    as(v);
    const want = (await month()).map((x) => x.id);
    const got = [];
    let at = 0, total = 1, pages = 0;
    while (at < total) {
      const { status, data: d } = await t.get(`/api/tv/immich/page?view=timeline&offset=${at}&limit=7`);
      assert.equal(status, 200);
      assert.ok(d.next > at && d.items.length <= 7);
      got.push(...d.items); at = d.next; total = d.total; pages++;
    }
    assert.ok(pages > 5);
    assert.deepEqual(got.map((x) => x.id), want, `version ${v[0]}`);
    const vid = got.find((x) => x.v);
    assert.equal(vid.file, `/api/immich/video/${vid.id}`);
    assert.equal(vid.dur, 12);
    assert.equal(got.find((x) => !x.v).file, null);
  }
  const fav = (await t.get('/api/tv/immich/page?view=favorites')).data;
  assert.ok(fav.items.length > 0 && fav.items.every((x) => im.assets.find((a) => a.id === x.id).isFavorite));
  const al = (await t.get('/api/tv/immich/albums')).data.albums.find((a) => a.name.includes('garden'));
  assert.equal((await t.get(`/api/tv/immich/page?view=album&id=${al.id}`)).data.total, al.count);
  const { people } = (await t.get('/api/tv/immich/people')).data;
  assert.ok(people.length && people.every((p) => p.name), 'only people with a name');
  const face = await t.media(people[0].coverUrl);
  assert.equal(face.status, 200);
  // Archived photos stay out of a person's page
  const hers = im.assets.find((a) => a.people.length && a.visibility === 'timeline' && !a.trashed);
  hers.visibility = 'archive';
  lib.clearCaches();
  assert.ok(!(await t.get(`/api/tv/immich/page?view=person&id=${hers.people[0]}`)).data.items.some((x) => x.id === hers.id));
  hers.visibility = 'timeline';
  assert.equal((await t.get('/api/tv/immich/page?view=trash&offset=-5')).status, 404, 'the trash isn\'t for TVs');
  const cap = (await t.get(`/api/tv/immich/info/${im.assets[0].id}`)).data;
  assert.deepEqual(cap, { title: 'Tyler, Texas', sub: 'Apple iPhone 17 Pro' });
  // Part of a video, which is how TVs ask for it
  const r = await fetch(`${(await t.media(`/api/immich/video/${im.assets[2].id}`)).url}`, { headers: { Range: 'bytes=0-3' } });
  assert.equal(r.status, 206);
});

test('a page for a TV gets its thumbnails ready, each asked for once', async () => {
  as([4, 0, 1]);
  const t = await linkTv(tanner, false);
  await tanner(`/api/tvs/${t.id}/immich`, { on: true });
  im.thumbs.length = 0;
  const { items } = (await t.get('/api/tv/immich/page?view=timeline&offset=0&limit=20')).data;
  const asked = () => im.thumbs.filter((x) => x.startsWith('s:')).map((x) => x.slice(2));
  for (let i = 0; i < 200 && asked().length < 20; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(asked().sort(), items.map((x) => x.id).sort());
  const pic = await tanner.raw(items[0].thumb);
  assert.equal(pic.status, 200);
  assert.equal(Number(pic.headers.get('content-length')), (await pic.arrayBuffer()).byteLength);
  assert.equal(asked().length, 20, 'no second trip to Immich');
  // Nobody else gets it because it's in memory, and another connection starts empty
  assert.equal((await mom.raw(items[0].thumb)).status, 403);
  lib.clearCaches();
  await (await tanner.raw(items[0].thumb)).arrayBuffer();
  assert.equal(asked().length, 21);
  // One Immich doesn't know is a 404, and isn't remembered
  const none = '/api/immich/thumb/0b6a0c3e-1f2d-4a5b-8c9d-999999999999';
  assert.equal((await tanner.raw(none)).status, 404);
  assert.equal((await tanner.raw(none)).status, 404);
});
