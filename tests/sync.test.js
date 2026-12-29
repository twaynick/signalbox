// Seerr and Pulsarr on the Requests page; Plex and Jellyfin watchlists on your Watchlist.
// Run: node --test tests/sync.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-sync-'));
process.env.TZ = 'America/Chicago';

let mocks, server, base, store, auth;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_PLEX_DISCOVER = mocks.urls.plexDiscover;
  store = await import('../src/store.js');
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
const save = (id, body) => admin(`/api/settings/services/${id}/save`, body);
const by = (items, title) => items.filter((x) => x.title === title);

test('setup: people and the library apps', async () => {
  const code = auth.setupCode();
  assert.equal((await admin('/api/setup', { code, username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['radarr', 'sonarr', 'jellyfin', 'plex']) assert.equal((await save(id, { url: mocks.urls[id], key: KEYS[id] })).status, 200, id);
  assert.equal((await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' })).status, 200);
  assert.equal((await mom('/api/login', { username: 'mom', password: 'mom-password-1' })).status, 200);
});

test('Seerr and Pulsarr are tested before saving, with plain reasons', async () => {
  const badSeerr = await admin('/api/settings/services/seerr/test', { url: mocks.urls.seerr, key: 'nope' });
  assert.equal(badSeerr.status, 400);
  assert.match(badSeerr.data.error, /refused the API key/);
  const notSeerr = await admin('/api/settings/services/seerr/test', { url: mocks.urls.radarr, key: 'x' });
  assert.equal(notSeerr.status, 400);
  const badPulsarr = await admin('/api/settings/services/pulsarr/test', { url: mocks.urls.pulsarr, key: 'nope' });
  assert.equal(badPulsarr.status, 400);
  assert.match(badPulsarr.data.error, /Pulsarr refused the API key/);
  const away = await admin('/api/settings/services/pulsarr/test', { url: 'http://127.0.0.1:9', key: 'x' });
  assert.match(away.data.error, /Can't reach Pulsarr at http:\/\/127\.0\.0\.1:9/);

  const s = await save('seerr', { url: mocks.urls.seerr, key: KEYS.seerr });
  assert.equal(s.status, 200);
  assert.equal(s.data.version, '3.0.1');
  const p = await save('pulsarr', { url: mocks.urls.pulsarr, key: KEYS.pulsarr });
  assert.equal(p.status, 200);
  assert.equal(p.data.version, '1.2.0');
  const list = (await admin('/api/settings/services')).data.services;
  assert.ok(list.find((x) => x.id === 'seerr').hasSecret);
  assert.ok(!JSON.stringify(list).includes(KEYS.seerr));
});

test('Requests page shows Seerr and Pulsarr requests next to SignalBox\'s own', async () => {
  await mom('/api/list', { type: 'movie', extId: 693134 }); // SignalBox's own, waits for an OK
  const r = await admin('/api/requests');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.errors, []);
  const items = r.data.items;

  const wild = by(items, 'The Wild Robot').find((x) => x.source === 'seerr');
  assert.equal(wild.status, 'pending');
  assert.equal(wild.decideId, 41);
  assert.equal(wild.who.name, 'Mom'); // matched to the SignalBox person
  assert.equal(wild.poster, 'https://image.tmdb.org/t/p/w500/wild.jpg');

  const nos = by(items, 'Nosferatu').find((x) => x.source === 'seerr');
  assert.equal(nos.libraryId, 3); // matched to Radarr by TMDB id, so it shows live progress
  assert.equal(nos.progress.state, 'searching');
  assert.equal(nos.who.name, 'Grandpa Joe');
  assert.equal(nos.who.id, null);

  const shrinking = by(items, 'Shrinking').find((x) => x.source === 'seerr');
  assert.equal(shrinking.progress.state, 'denied');

  const anora = by(items, 'Anora').find((x) => x.source === 'pulsarr');
  assert.equal(anora.status, 'pending');
  assert.equal(anora.decideId, 7);
  assert.equal(anora.who.name, 'Mom'); // Pulsarr alias "Mom"

  const sev = by(items, 'Severance').find((x) => x.source === 'pulsarr');
  assert.equal(sev.libraryId, 11);
  assert.equal(sev.progress.state, 'ready');
  assert.equal(sev.who.name, 'Tanner');

  assert.ok(items.find((x) => x.source === undefined && x.title === 'Dune: Part Two'));
  assert.equal(r.data.pending, 3); // Dune (here) + The Wild Robot (Seerr) + Anora (Pulsarr)
  assert.equal((await admin('/api/live')).data.pending, 3);

  // Members can't see it or decide
  assert.equal((await mom('/api/requests')).status, 403);
  assert.equal((await mom('/api/requests/ext/seerr/41/approve', {})).status, 403);
});

test('the same title asked for here, in Seerr and by two people is one line', async () => {
  const before = (await admin('/api/requests')).data;
  const wild = by(before.items, 'The Wild Robot')[0];
  // Mom asks for it here too: still one line, still one thing to answer
  const mine = await mom('/api/list', { type: 'movie', extId: wild.extId });
  assert.equal(mine.data.request.status, 'pending');
  const now = (await admin('/api/requests')).data;
  const rows = by(now.items, 'The Wild Robot');
  assert.equal(rows.length, 1);
  assert.deepEqual([...rows[0].sources].sort(), ['seerr', 'signalbox']);
  assert.deepEqual(rows[0].people.map((p) => p.name), ['Mom'], 'the same person once');
  assert.equal(rows[0].members.length, 2);
  assert.equal(rows[0].members.find((m) => m.source === 'seerr').decideId, 41);
  assert.equal(now.pending, before.pending);
  assert.equal((await admin('/api/live')).data.pending, before.pending);

  // Nosferatu is in Radarr through Seerr (Grandpa Joe). Tanner and Mom put it on their lists as well.
  await admin('/api/list', { type: 'movie', extId: by(now.items, 'Nosferatu')[0].extId });
  await mom('/api/list', { type: 'movie', extId: by(now.items, 'Nosferatu')[0].extId });
  const nos = by((await admin('/api/requests')).data.items, 'Nosferatu');
  assert.equal(nos.length, 1);
  assert.deepEqual(nos[0].people.map((p) => p.name).sort(), ['Grandpa Joe', 'Mom', 'Tanner']);
  assert.equal(nos[0].libraryId, 3);
  assert.equal(nos[0].saved, false);
  for (const m of nos[0].members.filter((x) => !x.synced)) assert.equal((await admin(`/api/list/${m.id}/remove`, {})).status, 200);
  assert.equal((await mom(`/api/list/${mine.data.request.id}/remove`, {})).status, 200);
});

test('titles in the library go on the Watchlist and come off again', async () => {
  const movies = (await mom('/api/library/movies')).data.items;
  const m = movies.find((x) => x.title !== 'Paddington in Peru');
  let page = (await mom(`/api/library/movie/${m.id}`)).data;
  assert.deepEqual([page.watchlist.id, page.watchlist.sources.includes('plex')], [null, false], page.title);
  mocks.state.lookupForgets = 'gone'; // Radarr's lookup doesn't know it has this one
  const add = await mom('/api/list', { type: 'movie', extId: page.watchlist.extId });
  mocks.state.lookupForgets = null;
  assert.equal(add.status, 200, JSON.stringify(add.data));
  assert.equal(add.data.request.status, 'approved', 'nothing to approve for something already here');
  assert.equal(add.data.request.libraryId, m.id);
  page = (await mom(`/api/library/movie/${m.id}`)).data;
  assert.equal(page.watchlist.id, add.data.request.id);
  assert.equal((await admin(`/api/library/movie/${m.id}`)).data.watchlist.id, null, 'only on her list');
  const row = by((await mom('/api/list')).data.items, page.title)[0];
  assert.equal(row.progress.state, 'ready');
  assert.equal(by((await admin('/api/requests')).data.items, page.title)[0].saved, true);
  await mom(`/api/list/${page.watchlist.id}/remove`, {});
  assert.equal((await mom(`/api/library/movie/${m.id}`)).data.watchlist.id, null);

  // On her Plex and Jellyfin watchlists already
  const pad = (await mom('/api/library/movie/2')).data;
  assert.equal(pad.title, 'Paddington in Peru');
  assert.deepEqual([pad.watchlist.id, [...pad.watchlist.sources].sort()], [null, ['jellyfin', 'plex']]);
  // A show
  const show = (await mom('/api/library/show/11')).data;
  const s = await mom('/api/list', { type: 'show', extId: show.watchlist.extId });
  assert.equal(s.data.request.libraryId, 11);
  assert.equal((await mom('/api/library/show/11')).data.watchlist.id, s.data.request.id);
  await mom(`/api/list/${s.data.request.id}/remove`, {});
});

test('admins approve and decline Seerr and Pulsarr requests from SignalBox', async () => {
  const a = await admin('/api/requests/ext/seerr/41/approve', {});
  assert.equal(a.status, 200);
  assert.deepEqual(mocks.state.seerrDecisions, [[41, 'approve']]);
  const again = await admin('/api/requests/ext/seerr/41/deny', {});
  assert.notEqual(again.status, 200); // Seerr only decides pending ones

  const rej = await admin('/api/requests/ext/pulsarr/7/deny', { note: 'Not this one' });
  assert.equal(rej.status, 200);
  assert.deepEqual(mocks.state.pulsarrDecisions[0], [7, 'reject', { reason: 'Not this one' }]);

  const items = (await admin('/api/requests')).data.items;
  assert.equal(by(items, 'The Wild Robot').find((x) => x.source === 'seerr').status, 'approved');
  assert.equal(by(items, 'Anora').length, 0);
  // One that Seerr couldn't send on can be tried again, by an admin
  const failing = { id: 77, status: 4, type: 'movie', createdAt: new Date().toISOString(), media: { mediaType: 'movie', tmdbId: 999001 }, requestedBy: { id: 3, displayName: 'Mom' }, seasons: [] };
  mocks.state.seerrRequests.push(failing);
  mocks.state.seerrTitles['movie:999001'] = { title: 'Failed Movie', releaseDate: '2024-01-01' };
  (await import('../src/synced.js')).clearCaches();
  const bad = by((await admin('/api/requests')).data.items, 'Failed Movie')[0];
  assert.equal(bad.progress.state, 'stuck');
  assert.equal(bad.members[0].retryId, 77);
  assert.equal((await mom('/api/requests/ext/seerr/77/retry', {})).status, 403);
  assert.equal((await admin('/api/requests/ext/seerr/77/retry', {})).status, 200);
  assert.deepEqual(mocks.state.seerrDecisions.at(-1), [77, 'retry']);
  assert.equal(by((await admin('/api/requests')).data.items, 'Failed Movie')[0].members[0].retryId, undefined);
  assert.equal((await admin('/api/requests/ext/seerr/77/retry', {})).status, 409, 'not failed any more');
  mocks.state.seerrRequests.pop();
  (await import('../src/synced.js')).clearCaches();

  assert.equal((await admin('/api/requests/ext/overseerr/1/approve', {})).status, 404);
  assert.equal((await admin('/api/requests/ext/ombi/1/approve', {})).status, 400, 'Ombi isn\'t connected here');
});

test('Watchlist shows each person\'s Plex watchlist (through Pulsarr) and Jellyfin watchlist', async () => {
  const m = await mom('/api/list');
  assert.equal(m.status, 200);
  assert.equal(m.data.linked.plex, 'Mom');
  assert.equal(m.data.linked.jellyfin, 'Mom');
  const items = m.data.items;
  // Paddington is on both her Plex and Jellyfin watchlists: shown once, with both sources
  const pad = by(items, 'Paddington in Peru');
  assert.equal(pad.length, 1);
  assert.deepEqual(pad[0].sources.sort(), ['jellyfin', 'plex']);
  assert.equal(pad[0].progress.state, 'ready');
  assert.equal(pad[0].libraryId, 2);
  // Back to the Future only on Jellyfin
  assert.deepEqual(by(items, 'Back to the Future')[0].sources, ['jellyfin']);
  // Her own SignalBox request is still there
  assert.ok(by(items, 'Dune: Part Two')[0].sources === undefined || by(items, 'Dune: Part Two')[0].sources.includes('signalbox'));

  const t = await admin('/api/list');
  assert.equal(t.data.linked.plex, 'Tanner'); // Pulsarr display name
  const plur = by(t.data.items, 'Pluribus')[0];
  assert.equal(plur.source, 'plex');
  assert.equal(plur.progress.state, 'paused');
  assert.match(plur.progress.why, /not in Sonarr/);
  assert.equal(plur.extId, 450001); // so "Get it" can request it
  // The Jellyfin user "tanner" has no likes
  assert.ok(!t.data.items.some((x) => x.source === 'jellyfin'));
});

test('picking your own name never shows you someone else\'s watchlist, or loses yours', async () => {
  // "tannerplex" is the admin's name in Pulsarr
  assert.equal((await mom('/api/me/name', { name: 'tannerplex' })).status, 200);
  const l = (await mom('/api/list')).data;
  assert.equal(l.linked.plex, 'Mom');
  assert.ok(!l.items.some((x) => x.title === 'Pluribus'));
  assert.equal((await mom('/api/me/name', { name: 'Mom' })).status, 200);
  // Matched by the name the admin gave them: still matched after they change it
  const p = (await admin('/api/people', { displayName: 'momflix', username: 'kid1', password: 'kid1-password-1' })).data.person;
  const plexOf = async () => (await admin('/api/people/links')).data.people.find((x) => x.id === p.id).plexNow;
  assert.equal(await plexOf(), 'Mom');
  const store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  auth.setOwnName({ id: p.id }, 'Ziggy');
  assert.equal(await plexOf(), 'Mom');
  // A new name from the admin counts again
  await admin(`/api/people/${p.id}`, { displayName: 'Nobody' });
  assert.equal(await plexOf(), '');
  assert.equal(store.get().users.find((x) => x.id === p.id).matchName, undefined);
  await admin(`/api/people/${p.id}/remove`, {});
});

test('the TV gets the same synced Watchlist, with where each title came from', async () => {
  const raw = async (path, opts = {}) => { const r = await fetch(base + path, opts); return { status: r.status, data: r.headers.get('content-type').includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') }; };
  const post = (path, body) => raw(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify(body) });
  const start = await post('/api/tv/pair/start', { deviceName: 'Den TV', model: 'Roku' });
  assert.equal(start.status, 200, JSON.stringify(start.data));
  // The link screen's QR code: only for the TV holding the pairing secrets
  const qr = await raw(`/api/tv/pair/qr.png?scale=8&pairId=${start.data.pairId}&poll=${start.data.poll}`);
  assert.equal(qr.status, 200);
  assert.equal(qr.type, 'image/png');
  assert.equal((await raw(`/api/tv/pair/qr.png?pairId=${start.data.pairId}&poll=nope`)).status, 404);
  assert.equal((await mom('/api/tvs/link', { code: start.data.code })).status, 200);
  const { token } = (await post('/api/tv/pair/poll', { pairId: start.data.pairId, poll: start.data.poll })).data;
  const tvGet = (path) => raw(path, { headers: { Authorization: `Bearer ${token}` } });

  const web = (await mom('/api/list')).data.items;
  const tvList = await tvGet('/api/tv/list');
  assert.equal(tvList.status, 200);
  assert.deepEqual(tvList.data.items.map((x) => x.title), web.map((x) => x.title), 'same titles, same order');
  assert.ok(tvList.data.items.every((x) => typeof x.id === 'string'), 'ids are strings on the TV');
  assert.equal(by(tvList.data.items, 'Paddington in Peru')[0].from, 'Plex + Jellyfin watchlists');
  assert.equal(by(tvList.data.items, 'Back to the Future')[0].from, 'Jellyfin watchlist');
  assert.equal(by(tvList.data.items, 'Paddington in Peru')[0].libraryId, 2, 'opens the library page');

  const home = await tvGet('/api/tv/home');
  assert.equal(home.status, 200);
  const pad = by(home.data.myList, 'Paddington in Peru')[0];
  assert.equal(pad.from, 'Plex + Jellyfin watchlists');
  assert.equal(pad.state, 'ready');
});

test('a synced title requested here merges into one row', async () => {
  const r = await admin('/api/list', { type: 'show', extId: 450001 });
  assert.equal(r.status, 200);
  const rows = by((await admin('/api/list')).data.items, 'Pluribus');
  assert.equal(rows.length, 1);
  assert.equal(typeof rows[0].id, 'number');
  assert.deepEqual(rows[0].sources, ['signalbox', 'plex']);
});

test('admins choose whose watchlist shows on each person\'s list', async () => {
  const o = await admin('/api/people/links');
  assert.equal(o.status, 200);
  assert.equal(o.data.jellyfin.plugin, 'Jellyfin Enhanced');
  assert.deepEqual(o.data.plex.users.map((x) => x.name), ['Tanner', 'Mom']);
  const momId = (await admin('/api/people')).data.people.find((x) => x.username === 'mom').id;
  assert.equal(o.data.people.find((x) => x.id === momId).plexNow, 'Mom');

  const bad = await admin(`/api/people/${momId}`, { links: { plex: 'everyone' } });
  assert.equal(bad.status, 400);
  const off = await admin(`/api/people/${momId}`, { links: { plex: 'off', jellyfin: 'off' } });
  assert.equal(off.status, 200);
  assert.deepEqual(off.data.person.links, { plex: 'off', jellyfin: 'off' });
  const m = await mom('/api/list');
  assert.ok(!m.data.items.some((x) => x.synced));
  assert.equal((await mom('/api/people/links')).status, 403);
  await admin(`/api/people/${momId}`, { links: { plex: 'p:1', jellyfin: 'auto' } });
  assert.equal((await mom('/api/list')).data.linked.plex, 'Tanner');
});

test('no Jellyfin watchlist without a watchlist plugin', async () => {
  mocks.state.jfWatchlistPlugin = false;
  await save('jellyfin', { url: mocks.urls.jellyfin, key: KEYS.jellyfin }); // clears caches
  const m = await mom('/api/list');
  assert.ok(!m.data.items.some((x) => x.sources && x.sources.includes('jellyfin')));
  assert.equal(m.data.linked.jellyfin, '');
});

test('without Pulsarr, the first admin gets the Plex account\'s own watchlist', async () => {
  assert.equal((await admin('/api/settings/services/pulsarr/remove', {})).status, 200);
  const t = await admin('/api/list');
  assert.equal(t.status, 200);
  assert.deepEqual(t.data.errors, []);
  assert.match(t.data.linked.plex, /Plex account/);
  const dune = by(t.data.items, 'Dune: Part Two');
  assert.equal(dune.length, 1);
  assert.equal(dune[0].source, 'plex');
  const sev = by(t.data.items, 'Severance')[0]; // ids came from the metadata lookup
  assert.equal(sev.libraryId, 11);
  // Mom isn't the token owner
  assert.ok(!(await mom('/api/list')).data.items.some((x) => x.sources && x.sources.includes('plex')));
});

test('a broken source shows as a line, not a broken page', async () => {
  store.get().services.seerr = { url: 'http://127.0.0.1:9', key: 'x', enabled: true };
  (await import('../src/synced.js')).clearCaches();
  const r = await admin('/api/requests');
  assert.equal(r.status, 200);
  assert.match(r.data.errors[0], /^Seerr: /);
  assert.ok(r.data.items.find((x) => x.title === 'Dune: Part Two'));
});
