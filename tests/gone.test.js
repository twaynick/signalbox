// Removing someone: everything SignalBox kept about them goes, and nobody else's does.
// Run: node --test tests/gone.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, addWatch, KEYS } from './mock.js';

const DIR = mkdtempSync(join(tmpdir(), 'sb-gone-'));
process.env.SB_CONFIG_DIR = DIR;
process.env.SB_WATCH_SEND_MS = '100';

let mocks, server, base, store, auth, gone, progress, watchsync, requests;

before(async () => {
  mocks = await startMocks();
  addWatch(mocks.state);
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_PLEX_TV = mocks.urls.plexTv;
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  gone = await import('../src/gone.js');
  progress = await import('../src/progress.js');
  watchsync = await import('../src/watchsync.js');
  requests = await import('../src/requests.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr', 'jellyfin', 'plex']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200, id);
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
async function join_(name) {
  const c = client();
  const r = await admin('/api/people', { displayName: name, username: name.toLowerCase(), password: 'a-long-password-1' });
  assert.equal(r.status, 200);
  await c('/api/login', { username: name.toLowerCase(), password: 'a-long-password-1' });
  return { call: c, id: store.get().users.find((u) => u.displayName === name).id };
}
/** Every place in the settings that still names this person by number */
function traces(id) {
  const db = store.get();
  return Object.entries({
    user: db.users.some((u) => u.id === id), session: Object.values(db.sessions).some((s) => s.userId === id),
    progress: id in db.progress, watch: id in (db.watch || {}), plays: db.plays.some((p) => p.u === id), years: id in (db.years || {}), ratings: id in (db.ratings || {}), added: (db.added || []).some((x) => x.u === id),
    met: db.users.some((u) => (u.watchedWith || []).includes(id)),
    requests: db.requests.some((r) => r.userId === id || r.decidedBy === id),
    tvs: (db.tvs || []).some((t) => t.userId === id || t.immichFor === id || (t.profileKeys && id in t.profileKeys)),
  }).filter(([, v]) => v).map(([k]) => k);
}
const all = ['user', 'session', 'progress', 'watch', 'plays', 'years', 'ratings', 'added', 'met', 'requests', 'tvs'];
function fill(id) {
  const db = store.get();
  const met = [...db.users].reverse().find((u) => u.id !== id && (u.id === 1 || id === 1));
  met.watchedWith = [...(met.watchedWith || []), id];
  db.progress[id] = { 'movie:2': { pos: 60, dur: 6000, at: Date.now(), done: false } };
  (db.watch ||= {})[id] = { hidden: {} };
  db.plays.push({ u: id, key: 'movie:2', at: Date.now(), end: Date.now(), sec: 300, pos: 300, done: false, title: 'Dune' });
  (db.years ||= {})[id] = { 2025: { titles: {}, on: [], plays: [] } };
  (db.ratings ||= {})[id] = { 'movie:438631': { s: 4, at: Date.now(), title: 'Dune', genres: [] } };
  (db.added ||= []).push({ u: id, type: 'movie', extId: 5000, at: Date.now() });
  db.requests.push({ id: store.nextId(), userId: id, type: 'movie', extId: 5000 + id, title: 'Old wish', status: 'pending', createdAt: Date.now(), decidedBy: null });
  (db.tvs ||= []).push({ id: store.nextId(), name: 'Theirs', userId: id, shared: false, lastSeen: 0 });
}

test('removing someone deletes all of theirs and nothing of anyone else\'s', async () => {
  const mom = await join_('Mom');
  const dad = await join_('Dad');
  fill(1); fill(mom.id); fill(dad.id);
  const db = store.get();
  db.tvs.push({ id: 900, name: 'Living room', userId: 1, shared: true, lastSeen: 0, profileKeys: { [mom.id]: 'x', [dad.id]: 'y' }, immichFor: mom.id });
  db.requests.find((r) => r.userId === dad.id).decidedBy = mom.id;
  assert.deepEqual(traces(mom.id), all);

  assert.equal((await dad.call(`/api/people/${mom.id}/remove`, {})).status, 403, 'admins only');
  assert.deepEqual(traces(mom.id), all);
  assert.equal((await admin(`/api/people/${mom.id}/remove`, {})).status, 200);

  assert.deepEqual(traces(mom.id), []);
  assert.deepEqual(traces(dad.id), all);
  assert.deepEqual(traces(1), all);
  const living = db.tvs.find((t) => t.id === 900);
  assert.deepEqual(living.profileKeys, { [dad.id]: 'y' });
  assert.equal((await mom.call('/api/me')).status, 401);
  // In the file too, right away
  const file = JSON.parse(readFileSync(join(DIR, 'signalbox.json'), 'utf8'));
  assert.ok(!(mom.id in file.progress));
  assert.ok(!file.requests.some((r) => r.userId === mom.id));
  assert.ok(!(await admin('/api/requests')).data.items?.some((r) => r.who && r.who.name === 'Removed person'));
});

test('something still running when they\'re removed doesn\'t bring any of it back', async () => {
  const kid = await join_('Kid');
  const u = { ...store.get().users.find((x) => x.id === kid.id) };
  store.get().users.find((x) => x.id === kid.id).links = { watchJellyfin: 'a1'.repeat(16) };
  await watchsync.sync(u); // it finds something
  assert.ok(Object.keys(store.get().progress[kid.id] || {}).length > 0);
  const slow = [
    watchsync.sync(u, { full: true }),
    progress.mark(u, { kind: 'movie', id: 2, watched: true }),
    requests.create(u, { type: 'movie', extId: 693134 }),
  ];
  assert.equal((await admin(`/api/people/${kid.id}/remove`, {})).status, 200);
  await Promise.allSettled(slow);
  assert.throws(() => progress.save(u, { key: 'movie:2', pos: 100, dur: 6000 }), /Sign in again/);
  await new Promise((r) => setTimeout(r, 300)); // past when it would be sent to Plex and Jellyfin
  assert.deepEqual(traces(kid.id), []);
});

test('at start: what older versions left behind goes, everyone who is still here keeps theirs', async () => {
  const ghost = 77777;
  fill(ghost);
  assert.deepEqual(traces(ghost), ['progress', 'watch', 'plays', 'years', 'ratings', 'added', 'met', 'requests', 'tvs']);
  const before = traces(1);
  gone.tidy();
  assert.deepEqual(traces(ghost), []);
  assert.deepEqual(traces(1), before);
  assert.deepEqual(gone.clear(), { progress: 0, requests: 0, plays: 0, tvs: 0 }, 'nothing left the second time');
});

test('a file without any people is left alone', () => {
  const db = store.get();
  const users = db.users;
  const was = JSON.stringify([db.progress, db.requests, db.plays, db.tvs]);
  db.users = [];
  try { gone.clear(); } finally { db.users = users; }
  assert.equal(JSON.stringify([db.progress, db.requests, db.plays, db.tvs]), was);
});
