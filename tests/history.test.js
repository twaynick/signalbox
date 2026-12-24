// Year in review with Plex, Jellyfin, Tautulli and Jellystat: everything counted once, and only ever someone's own.
// Run: node --test tests/history.test.js

import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, addWatch, KEYS } from './mock.js';
import { KEYS2 } from './mock2.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-history-'));

let mocks, state, server, base, store, year, watch, synced, library, watchsync;
const at = (m, d, h = 20, min = 0) => new Date(2026, m - 1, d, h, min).getTime();
const sec = (t) => Math.floor(t / 1000);
const MOM = 5550002;
const A1 = 'a1'.repeat(16);
const B2 = 'b2'.repeat(16);

before(async () => {
  mocks = await startMocks();
  state = mocks.state;
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  process.env.SB_PLEX_DISCOVER = mocks.urls.plexDiscover;
  store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  year = await import('../src/year.js');
  watch = await import('../src/services/watch.js');
  synced = await import('../src/synced.js');
  library = await import('../src/library.js');
  watchsync = await import('../src/watchsync.js');
  const { createServer } = await import('../src/server.js');
  mock.timers.enable({ apis: ['Date'], now: at(12, 24) });
  addWatch(state);
  for (const x of [...state.watch.plex, ...state.watch.jellyfin]) { delete x.viewCount; delete x.viewOffset; delete x.lastViewedAt; if (x.users) x.users = {}; }
  state.pulsarrItems = [];
  state.seerrRequests = [];
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const id of ['radarr', 'sonarr', 'plex', 'jellyfin']) await connect(id);
  await admin('/api/people', { displayName: 'Momflix', username: 'momflix', password: 'mom-password-1' });
  await mom('/api/login', { username: 'momflix', password: 'mom-password-1' });
  store.get().users[1].links = { watchJellyfin: B2 };
  store.get().users[1].createdAt = at(12, 1);
});
after(async () => {
  mock.timers.reset();
  await new Promise((r) => server.close(r));
  await mocks.stop();
});
beforeEach(() => {
  Object.assign(state.watch, { history: [], historySlow: 0, historyDown: false, plexIgnoresAccount: false });
  state.tautulliHistory = [];
  state.v2.jellystatHistory = [];
  for (const x of state.watch.jellyfin) if (x.users) x.users = {};
  Object.assign(store.get(), { plays: [], years: {}, added: [], watch: {}, requests: [] });
  fresh();
});
const fresh = () => { year.clearCaches(); watch.clearCaches(); synced.clearCaches(); library.clearCaches(); };

async function connect(id) { assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] || KEYS2[id] })).status, 200, id); }
async function disconnect(id) { delete store.get().services[id]; }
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
const get = async (who) => (await who('/api/me/year')).data;
const play = (key, when, min, extra = {}) => store.get().plays.push({ u: 1, key, at: when, end: when + min * 60e3, sec: min * 60, pos: min * 60, done: true, on: 'iPad',
  ...({ 'movie:2': { title: 'Paddington in Peru', year: 2024 }, 'movie:6': { title: 'Wicked', year: 2024 }, 'episode:401': { title: 'Severance', show: 11 } }[key]), ...extra });
// Plex: 900 Wicked (160 min), 901 Paddington in Peru (106), 911–914 Severance 2x1–4 (50)
const plexSaw = (ref, when, accountID = 1) => {
  const m = state.watch.plex.find((x) => x.ratingKey === ref) || { type: 'movie', title: 'Old Home Movie', originallyAvailableAt: '1999-04-01' };
  state.watch.history.push({ type: m.type, ratingKey: ref, title: m.title, grandparentTitle: m.grandparentTitle, grandparentKey: '/library/metadata/910', parentIndex: m.parentIndex, index: m.index, originallyAvailableAt: m.originallyAvailableAt, viewedAt: sec(when), accountID });
};
const tautulliSaw = (ref, when, min, user = 'tannerplex', extra = {}) => {
  const m = state.watch.plex.find((x) => x.ratingKey === ref);
  state.tautulliHistory.push({ media_type: m.type, rating_key: Number(ref), grandparent_rating_key: 910, title: m.title, grandparent_title: m.grandparentTitle, year: m.year, parent_media_index: m.parentIndex, media_index: m.index,
    date: sec(when), started: sec(when), stopped: sec(when) + min * 60, play_duration: min * 60, watched_status: 1, user, user_id: user === 'tannerplex' ? 7654321 : MOM, player: 'Living room TV', live: 0, ...extra });
};
const jellyfinSaw = (name, who, when, extra = {}) => { state.watch.jellyfin.find((x) => x.Name === name).users[who] = { Played: true, PlayCount: 1, LastPlayedDate: new Date(when).toISOString(), ...extra }; };

test('Plex and Jellyfin fill in what SignalBox didn\'t see', async () => {
  plexSaw('901', at(3, 3));
  plexSaw('901', at(9, 3)); // again in the fall
  plexSaw('911', at(4, 1));
  plexSaw('999', at(5, 1)); // deleted since
  jellyfinSaw('Wicked', A1, at(6, 6));
  play('movie:6', at(12, 24, 12), 160);
  const d = await get(admin);
  assert.equal(d.pending, false);
  assert.deepEqual(d.sources, ['SignalBox', 'Plex', 'Jellyfin']);
  assert.deepEqual(d.years, [2026, 2025]);
  assert.equal(d.plays, 6);
  assert.deepEqual(d.topMovies.map((x) => [x.title, x.count, x.sec / 60, x.id]), [['Wicked', 2, 320, 6], ['Paddington in Peru', 2, 212, 2], ['Old Home Movie', 1, 0, null]]);
  assert.deepEqual(d.topShows.map((x) => [x.title, x.count, x.sec / 60, x.id]), [['Severance', 1, 50, 11]]);
  assert.equal(d.months.length, 12);
  assert.match(d.note, /^SignalBox started counting its own plays on December 24, so anything earlier comes from Plex and Jellyfin\.$/);
  assert.match(d.about, /counted once.*Plex and Jellyfin don't say how long.*Jellyfin only remembers the last time/);
});

test('the same viewing in several places counts once', async () => {
  await connect('tautulli');
  play('movie:2', at(11, 1), 100); // and watch sync told Plex and Jellyfin
  plexSaw('901', at(11, 1, 21, 42));
  jellyfinSaw('Wicked', A1, at(11, 5));
  tautulliSaw('900', at(11, 5), 150); // the same evening, by way of another sync program
  plexSaw('900', at(11, 5, 22, 25));
  tautulliSaw('911', at(11, 8), 48);
  plexSaw('911', at(11, 8, 20, 44));
  plexSaw('912', at(11, 8, 21, 40)); // Tautulli was off for this one
  const d = await get(admin);
  await disconnect('tautulli');
  assert.equal(d.plays, 4);
  assert.equal(d.sec, (100 + 150 + 48 + 50) * 60);
  assert.deepEqual([d.movies, d.episodes], [2, 2]);
  assert.equal(d.screen, 'Living room TV');
  assert.ok(!/Plex (and Jellyfin )?do/.test(d.about), 'Tautulli knows how long');
});

test('what watch sync wrote there isn\'t a viewing of its own, and neither is marking a season', async () => {
  plexSaw('901', at(10, 1)); // marked watched in SignalBox, or an offline play that arrived late
  store.get().watch[1] = { hidden: {}, sent: [`movie:2|${sec(at(10, 1))}|${sec(at(9, 28))}`] };
  jellyfinSaw('Wicked', A1, at(10, 2));
  for (const [i, ref] of ['911', '912', '913', '914'].entries()) plexSaw(ref, at(10, 5) + i * 1000);
  const d = await get(admin);
  assert.equal(d.plays, 1);
  assert.equal(d.topMovies[0].title, 'Wicked');
});

test('watch sync keeps note of what it wrote', async () => {
  const u = store.get().users[0];
  store.progressFor(1)['movie:2'] = { pos: 0, dur: 6360, at: Date.now(), done: true };
  watchsync.changed(u, ['movie:2'], { now: true });
  mock.timers.setTime(at(12, 24, 20, 1));
  for (let i = 0; i < 60 && !((store.get().watch[1] || {}).sent || []).length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(store.get().watch[1].sent[0], /^movie:2\|\d+\|\d+$/);
  mock.timers.setTime(at(12, 24));
});

test('started here and finished in Plex: the length isn\'t counted twice', async () => {
  play('movie:6', at(8, 1), 60, { done: false });
  plexSaw('900', at(8, 3));
  const d = await get(admin);
  assert.deepEqual([d.plays, d.sec / 60, d.movies], [2, 160, 1]);
});

test('Jellystat knows every session, with its real length', async () => {
  await connect('jellystat');
  jellyfinSaw('Wicked', A1, at(7, 7));
  const wicked = '8'.repeat(32);
  const row = (id, when, min, extra = {}) => state.v2.jellystatHistory.push({ UserId: A1, NowPlayingItemId: id, NowPlayingItemName: 'Wicked', SeriesName: null, PlaybackDuration: min * 60, ActivityDateInserted: new Date(when).toISOString(), DeviceName: 'Shield', ...extra });
  row(wicked, at(7, 7, 22), 155);
  row(wicked, at(2, 7, 22), 158);
  row('7'.repeat(32), at(2, 9), 49, { NowPlayingItemName: 'Episode 1', SeriesName: 'Severance', SeasonNumber: 2, EpisodeNumber: 1 });
  row(wicked, at(2, 11), 1); // opened and closed
  const d = await get(admin);
  await disconnect('jellystat');
  assert.equal(d.plays, 3);
  assert.equal(d.sec, (155 + 158 + 49) * 60);
  assert.deepEqual([d.topMovies[0].count, d.topShows[0].count, d.topShows[0].id], [2, 1, 11]);
});

test('everyone only ever gets their own', async () => {
  await connect('tautulli');
  plexSaw('901', at(3, 3));
  plexSaw('900', at(3, 4), MOM);
  tautulliSaw('911', at(3, 5), 50);
  tautulliSaw('912', at(3, 6), 40, 'momflix');
  jellyfinSaw('Back to the Future', B2, at(3, 7));
  state.watch.plexIgnoresAccount = true; // even if Plex answers with everybody's
  const since = store.get().playsSince;
  store.get().playsSince = at(6, 1);
  const [t, m] = [await get(admin), await get(mom)];
  store.get().playsSince = since;
  assert.deepEqual([...t.topMovies, ...t.topShows].map((x) => x.title), ['Paddington in Peru', 'Severance']);
  assert.deepEqual([...m.topMovies, ...m.topShows].map((x) => x.title).sort(), ['Back to the Future', 'Severance', 'Wicked']);
  assert.equal(m.topShows[0].sec, 2400);
  assert.match(m.note, /^You joined SignalBox on December 1, so anything earlier comes from Plex and Jellyfin/);
  assert.ok(!JSON.stringify([t, m]).includes(KEYS.plex));
  // Turned off for them: nothing of it
  store.get().users[1].links = { watchPlex: 'off', watchJellyfin: 'off' };
  const off = await get(mom);
  store.get().users[1].links = { watchJellyfin: B2 };
  await disconnect('tautulli');
  assert.deepEqual([off.plays, off.sources], [0, ['SignalBox']]);
});

test('nobody gets to someone else\'s year by taking their name', async () => {
  plexSaw('900', at(3, 4), MOM);
  jellyfinSaw('Back to the Future', B2, at(3, 7));
  await admin('/api/people', { displayName: 'Sam', username: 'sam', password: 'sam-password-1' });
  const sam = client();
  await sam('/api/login', { username: 'sam', password: 'sam-password-1' });
  const me = store.get().users.find((x) => x.username === 'sam');
  const none = async (why) => { fresh(); const d = await get(sam); assert.deepEqual([d.plays, d.topMovies], [0, []], why); return d; };
  // "momflix" is Mom's name in Plex. Mom isn't called that here, so SignalBox has nothing against someone else using it
  Object.assign(store.get().users[1], { username: 'mother', displayName: 'Mother' });
  try {
    assert.equal((await sam('/api/me/name', { name: 'momflix' })).status, 200);
    await none('a new name in SignalBox');
    // The same trick in Plex: an account that calls itself momflix
    me.plexAuth = { id: 'uuid-sam', name: 'momflix', key: 'sams-own-key', num: 777 };
    await none('a new name in Plex');
    delete me.plexAuth.num; // connected before 0.98
    me.matchName = 'Sam';
    assert.match((await none('an older connection')).note, /connect Plex once more/);
  } finally {
    Object.assign(store.get().users[1], { username: 'momflix', displayName: 'Momflix' });
    store.get().users = store.get().users.filter((x) => x !== me);
  }
});

test('connected with Plex: found by their account\'s number, whatever it\'s called', async () => {
  plexSaw('900', at(3, 4), MOM);
  const u = store.get().users[1];
  u.plexAuth = { id: 'uuid-momflix', name: 'Something else', key: 'mom-server-token', num: MOM };
  const d = await get(mom);
  delete u.plexAuth;
  assert.deepEqual([d.plays, d.topMovies[0].title], [1, 'Wicked']);
});

test('a slow Plex: SignalBox\'s own part first, the rest when it\'s there', async () => {
  play('movie:2', at(12, 24, 12), 106);
  plexSaw('900', at(3, 4));
  state.watch.historySlow = 400;
  const first = await year.review({ id: 1 }, '2026', 50);
  assert.deepEqual([first.pending, first.plays, first.sources], [true, 1, ['SignalBox']]);
  const then = await year.review({ id: 1 }, '2026');
  assert.deepEqual([then.pending, then.plays], [false, 2]);
});

test('Plex is down: says so', async () => {
  play('movie:2', at(12, 24, 12), 106);
  state.watch.historyDown = true;
  const d = await get(admin);
  assert.deepEqual([d.plays, d.sources, d.pending], [1, ['SignalBox', 'Jellyfin'], false]);
  assert.match(d.note, /Plex didn't answer, so some of your year may be missing/);
});

test('older plays are packed small and still match what Plex saw', async () => {
  play('movie:2', at(1, 5), 100);
  play('episode:401', at(1, 6), 50);
  plexSaw('901', at(1, 5, 21, 40));
  const was = await get(admin);
  year.fold(store.get().plays);
  store.get().plays = [];
  assert.equal(was.plays, 2);
  assert.deepEqual(await get(admin), was);
});

test('what they added to the library, whichever way they asked', async () => {
  await connect('seerr');
  await connect('pulsarr');
  const iso = (t) => new Date(t).toISOString();
  const lib = (id, t) => { state.movies.find((x) => x.id === id).added = iso(t); };
  lib(1, at(5, 2)); lib(2, at(5, 1)); lib(3, at(6, 2)); lib(5, at(1, 1)); lib(6, at(7, 1));
  state.series.find((x) => x.id === 11).added = iso(at(8, 1));
  const own = (extId, extra = {}) => store.get().requests.push({ id: extId, userId: 1, type: 'movie', extId, title: 'x', status: 'approved', libraryId: 1, note: '', createdAt: at(5, 2), decidedAt: at(5, 2), ...extra });
  own(974576);
  own(105, { note: 'Already in the library' }); // on the Watchlist, but it was there before
  own(402431, { userId: 2 }); // Mom's
  own(1184918, { status: 'denied' });
  store.get().added.push({ u: 1, type: 'movie', extId: 516729, at: at(5, 1) }); // off the Watchlist again
  state.seerrRequests.push(
    { id: 1, status: 2, type: 'movie', createdAt: iso(at(6, 2)), media: { mediaType: 'movie', tmdbId: 426063 }, requestedBy: { displayName: 'Tanner' } },
    { id: 2, status: 2, type: 'movie', createdAt: iso(at(5, 2)), media: { mediaType: 'movie', tmdbId: 974576 }, requestedBy: { displayName: 'Tanner' } }, // the same one
    { id: 3, status: 2, type: 'movie', createdAt: iso(at(7, 1)), media: { mediaType: 'movie', tmdbId: 402431 }, requestedBy: { displayName: 'Somebody else' } });
  const user = state.pulsarrUsers.find((x) => x.id === 1);
  assert.ok(user);
  state.pulsarrItems = [
    { id: 1, source: 'watchlist', title: 'Severance', contentType: 'show', guids: ['tvdb:371980'], status: 'grabbed', userId: 1, userName: user.name, createdAt: iso(at(8, 1)) },
    { id: 2, source: 'watchlist', title: 'Back to the Future', contentType: 'movie', guids: ['tmdb:105'], status: 'grabbed', userId: 1, userName: user.name, createdAt: iso(at(9, 1)) }, // there since January
  ];
  fresh();
  assert.deepEqual((await get(admin)).added, { movies: 3, shows: 1 });
  assert.deepEqual((await get(mom)).added, { movies: 1, shows: 0 });
});

test('taking a title off the Watchlist doesn\'t undo adding it', async () => {
  const requests = await import('../src/requests.js');
  store.get().requests.push({ id: 71, userId: 1, type: 'movie', extId: 974576, title: 'Conclave', status: 'approved', libraryId: 1, note: '', createdAt: at(5, 2), decidedAt: at(5, 2) });
  await requests.remove({ id: 1, role: 'admin' }, 71);
  assert.deepEqual(store.get().added, [{ u: 1, type: 'movie', extId: 974576, at: at(5, 2) }]);
});
