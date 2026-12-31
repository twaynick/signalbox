// End-to-end tests against pretend services: first run, sign-in, services, people, requests and progress.
// Run: node --test tests/

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS, QB } from './mock.js';

const dir = mkdtempSync(join(tmpdir(), 'sb-test-'));
process.env.SB_CONFIG_DIR = dir;
process.env.TZ = 'America/Chicago';

let mocks, server, base, store, auth;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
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

/** A tiny browser: keeps its own cookie. */
function client() {
  let cookie = '';
  const call = async (path, { method = 'GET', body, headers = {}, raw = false } = {}) => {
    const h = { ...headers };
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (method !== 'GET' && !('X-SignalBox' in headers)) h['X-SignalBox'] = '1';
    const res = await fetch(base + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    if (raw) return res;
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  return { call, get cookie() { return cookie; } };
}

const admin = client();
const mom = client();
const dad = client();
const ADMIN_PW = 'correct-horse-battery';
const conns = () => ({
  radarr: { url: mocks.urls.radarr, key: KEYS.radarr },
  sonarr: { url: mocks.urls.sonarr, key: KEYS.sonarr },
  sabnzbd: { url: mocks.urls.sabnzbd, key: KEYS.sabnzbd },
  qbittorrent: { url: mocks.urls.qbittorrent, username: QB.username, password: QB.password },
  jellyfin: { url: mocks.urls.jellyfin, key: KEYS.jellyfin },
  plex: { url: mocks.urls.plex, key: KEYS.plex },
  audiobookshelf: { url: mocks.urls.audiobookshelf, key: KEYS.audiobookshelf },
  seerr: { url: mocks.urls.seerr, key: KEYS.seerr },
  pulsarr: { url: mocks.urls.pulsarr, key: KEYS.pulsarr },
  prowlarr: { url: mocks.urls.prowlarr, key: KEYS.prowlarr },
  bazarr: { url: mocks.urls.bazarr, key: KEYS.bazarr },
  emby: { url: mocks.urls.emby, key: KEYS.emby },
  tautulli: { url: mocks.urls.tautulli, key: KEYS.tautulli },
});
const byTitle = (items, t) => items.find((x) => x.title === t);

test('a fresh install asks for setup and needs the code from the log', async () => {
  const s = await admin.call('/api/state');
  assert.equal(s.data.setup, true);
  let code = auth.setupCode();
  assert.match(code, /^\d{8}$/);
  const wrong = await admin.call('/api/setup', { method: 'POST', body: { code: '12345678', username: 'tanner', password: ADMIN_PW } });
  assert.equal(wrong.status, 403);
  // Guessing: 5 wrong codes lock that address out, even for the right code
  for (let i = 0; i < 4; i++) await admin.call('/api/setup', { method: 'POST', body: { code: '00000000', username: 'tanner', password: ADMIN_PW } });
  const locked = await admin.call('/api/setup', { method: 'POST', body: { code, username: 'tanner', password: ADMIN_PW } });
  assert.equal(locked.status, 429);
  auth._resetLockouts();
  // …and 20 wrong codes from anywhere swap in a new code, so the old one stops working
  for (let i = 0; i < 20; i++) await assert.rejects(auth.createFirstAdmin({ code: '99999999', username: 'x', password: ADMIN_PW }, `10.9.0.${i}`));
  assert.notEqual(auth.setupCode(), code);
  await assert.rejects(auth.createFirstAdmin({ code, username: 'tanner', password: ADMIN_PW }, '10.9.1.1'), /doesn't match/);
  code = auth.setupCode();
  auth._resetLockouts();
  const short = await admin.call('/api/setup', { method: 'POST', body: { code, username: 'tanner', password: 'short' } });
  assert.equal(short.status, 400);
  const ok = await admin.call('/api/setup', { method: 'POST', body: { code: `${code.slice(0, 4)} ${code.slice(4)}`, username: 'tanner', password: ADMIN_PW, displayName: 'Tanner' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, 'admin');
  assert.ok(admin.cookie.startsWith('sb_session='));
  const again = await client().call('/api/setup', { method: 'POST', body: { code, username: 'evil', password: 'evil-password-1' } });
  assert.equal(again.status, 409);
  assert.equal((await admin.call('/api/state')).data.setup, false);
});

test('changes need the app header and the same origin', async () => {
  const noHeader = await admin.call('/api/settings/requests', { method: 'POST', body: {}, headers: { 'X-SignalBox': undefined } });
  assert.equal(noHeader.status, 403);
  const cross = await admin.call('/api/settings/requests', { method: 'POST', body: {}, headers: { Origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);
  const signedOut = await client().call('/api/list');
  assert.equal(signedOut.status, 401);
});

test('services are tested before saving, and keys never come back to the browser', async () => {
  const bad = await admin.call('/api/settings/services/radarr/save', { method: 'POST', body: { url: mocks.urls.radarr, key: 'wrong' } });
  assert.notEqual(bad.status, 200);
  assert.match(bad.data.error, /API key/);
  assert.equal(store.get().services.radarr, undefined);

  const swapped = await admin.call('/api/settings/services/radarr/test', { method: 'POST', body: { url: mocks.urls.sonarr, key: KEYS.sonarr } });
  assert.equal(swapped.status, 400);
  assert.match(swapped.data.error, /not Radarr/);

  const badQb = await admin.call('/api/settings/services/qbittorrent/test', { method: 'POST', body: { url: mocks.urls.qbittorrent, username: 'admin', password: 'nope' } });
  assert.equal(badQb.status, 400);

  for (const [id, body] of Object.entries(conns())) {
    const r = await admin.call(`/api/settings/services/${id}/save`, { method: 'POST', body });
    assert.equal(r.status, 200, `${id}: ${JSON.stringify(r.data)}`);
  }
  // Saving again with a blank key keeps the saved one
  const keep = await admin.call('/api/settings/services/radarr/save', { method: 'POST', body: { url: mocks.urls.radarr, key: '' } });
  assert.equal(keep.status, 200);
  assert.equal(store.get().services.radarr.key, KEYS.radarr);

  const list = await admin.call('/api/settings/services');
  const text = JSON.stringify(list.data);
  for (const secret of [...Object.values(KEYS), QB.password]) assert.ok(!text.includes(secret), `leaked ${secret}`);
  assert.ok(list.data.services.filter((s) => conns()[s.id]).every((s) => s.connected));

  const me = await admin.call('/api/me');
  assert.equal(me.data.connected.radarr, true);
  assert.equal(statSync(join(dir, 'signalbox.json')).mode & 0o777, 0o600);
});

test('admin adds people; members can\'t reach admin things', async () => {
  const r = await admin.call('/api/people', { method: 'POST', body: { displayName: 'Mom', username: 'mom', password: 'mom-password-1' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.person.role, 'member');
  assert.ok(!JSON.stringify(r.data).includes('scrypt'));
  await admin.call('/api/people', { method: 'POST', body: { displayName: 'Dad', username: 'dad', password: 'dad-password-1' } });
  const dup = await admin.call('/api/people', { method: 'POST', body: { username: 'MOM', password: 'another-pass-1' } });
  assert.equal(dup.status, 409);

  assert.equal((await mom.call('/api/login', { method: 'POST', body: { username: 'mom', password: 'mom-password-1' } })).status, 200);
  assert.equal((await dad.call('/api/login', { method: 'POST', body: { username: 'Dad', password: 'dad-password-1' } })).status, 200);
  for (const [m, p] of [['GET', '/api/requests'], ['GET', '/api/downloads'], ['GET', '/api/settings/services'], ['GET', '/api/people'], ['POST', '/api/downloads/pause'], ['POST', '/api/requests/1/approve'], ['GET', '/api/health']]) {
    const res = await mom.call(p, { method: m, body: m === 'POST' ? {} : undefined });
    assert.equal(res.status, 403, `${m} ${p}`);
  }
  const live = await mom.call('/api/live');
  assert.equal(live.status, 200);
  assert.equal(live.data.downloads, undefined);
  const me = await mom.call('/api/me');
  assert.ok(!JSON.stringify(me.data).includes(KEYS.radarr));
});

test('a member\'s request waits for approval, then goes to Radarr with the chosen settings', async () => {
  await admin.call('/api/settings/requests', { method: 'POST', body: { movie: { qualityProfileId: 5, rootFolderPath: '/data/movies' } } });
  const s = await mom.call('/api/search?term=dune&type=all');
  assert.equal(s.status, 200);
  const dune = s.data.results.find((x) => x.title === 'Dune: Part Two');
  assert.ok(dune);

  const before = mocks.state.calls.filter((c) => c === 'movie:POST /movie').length;
  const r = await mom.call('/api/list', { method: 'POST', body: { type: 'movie', extId: dune.extId } });
  assert.equal(r.status, 200);
  assert.equal(r.data.request.status, 'pending');
  assert.equal(mocks.state.calls.filter((c) => c === 'movie:POST /movie').length, before, 'nothing sent before approval');

  const twice = await mom.call('/api/list', { method: 'POST', body: { type: 'movie', extId: dune.extId } });
  assert.equal(twice.data.already, true);

  let l = await mom.call('/api/list');
  assert.equal(byTitle(l.data.items, 'Dune: Part Two').progress.state, 'waiting');

  const ok = await admin.call(`/api/requests/${r.data.request.id}/approve`, { method: 'POST' });
  assert.equal(ok.status, 200);
  const added = mocks.state.movies.find((m) => m.tmdbId === dune.extId);
  assert.equal(added.qualityProfileId, 5);
  assert.equal(added.rootFolderPath, '/data/movies');
  assert.equal(added.addOptions.searchForMovie, true);

  l = await mom.call('/api/list');
  const p = byTitle(l.data.items, 'Dune: Part Two').progress;
  assert.equal(p.state, 'searching');
  assert.match(p.why, /every 15 minutes/);

  // Dad asks for the same movie later: it's already on its way, so no approval needed
  const d = await dad.call('/api/list', { method: 'POST', body: { type: 'movie', extId: dune.extId } });
  assert.equal(d.data.request.status, 'approved');
});

test('Watchlist explains every state in plain words', async () => {
  const want = [['movie', 974576], ['movie', 516729], ['movie', 426063], ['movie', 900001], ['show', 422598], ['show', 371980]];
  for (const [type, extId] of want) {
    const r = await mom.call('/api/list', { method: 'POST', body: { type, extId } });
    assert.equal(r.data.request.status, 'approved', `${type} ${extId} is already in the library`);
  }
  const l = await mom.call('/api/list');
  const st = (t) => byTitle(l.data.items, t).progress;
  assert.equal(st('Conclave').state, 'downloading');
  assert.equal(st('Conclave').pct, 64);
  assert.match(st('Conclave').why, /About 6 min left/);
  // Live numbers come from SABnzbd itself, with its speed; Radarr's copy can be a minute behind
  assert.match(st('Conclave').why, /^50\.8 MB\/s · About 6 min left$/);
  assert.equal(st('Conclave').speedBps, 52000 * 1024);
  const before = mocks.state.movieQueue[0];
  mocks.state.movieQueue[0] = { ...before, sizeleft: 6e9 };
  await new Promise((r) => setTimeout(r, 2100)); // past Radarr's queue cache
  const stale = await mom.call('/api/list');
  assert.equal(byTitle(stale.data.items, 'Conclave').progress.pct, 64, 'SABnzbd\'s numbers win over Radarr\'s older ones');
  mocks.state.movieQueue[0] = before;
  assert.equal(st('Paddington in Peru').state, 'ready');
  assert.equal(st('Nosferatu').state, 'searching');
  assert.equal(st('Starfall Harbor').state, 'unreleased');
  assert.match(st('Starfall Harbor').why, /^Comes out digitally [A-Z][a-z]{2} \d{1,2}/);
  assert.equal(st('The Bear').state, 'partial');
  assert.equal(st('The Bear').label, '3 of 8 ready');
  assert.match(st('The Bear').why, /3 episodes are ready to watch · S4 E4 downloading now/);
  assert.equal(st('Severance').state, 'ready');
  assert.match(st('Severance').why, /All caught up · next episode/);
  // Downloading things sort first, ready ones last
  assert.equal(l.data.items[0].title, 'Conclave');
  assert.equal(l.data.items.at(-1).progress.state, 'ready');

  // Import problems are called out
  mocks.state.movieQueue[0] = { ...mocks.state.movieQueue[0], sizeleft: 0, status: 'completed', trackedDownloadState: 'importPending', trackedDownloadStatus: 'warning', statusMessages: [{ messages: ['No files found are eligible for import'] }] };
  await new Promise((r) => setTimeout(r, 2100)); // queue cache
  const l2 = await mom.call('/api/list');
  assert.equal(byTitle(l2.data.items, 'Conclave').progress.state, 'stuck');
  assert.match(byTitle(l2.data.items, 'Conclave').progress.why, /No files found/);
  mocks.state.movieQueue[0] = { ...mocks.state.movieQueue[0], sizeleft: 2.88e9, status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok', statusMessages: [] };
});

test('Watchlist (web and TV) says when a finished download is being unpacked, moved or imported', async () => {
  const conclave = async () => {
    await new Promise((r) => setTimeout(r, 2100)); // queue cache
    const { clearCaches } = await import('../src/services/downloads.js');
    clearCaches();
    return byTitle((await mom.call('/api/list')).data.items, 'Conclave').progress;
  };
  const was = { ...mocks.state.movieQueue[0] };
  // SABnzbd unpacking: Radarr still says "downloading", SABnzbd's history knows better
  mocks.state.movieQueue[0] = { ...was, sizeleft: 0, downloadId: 'SABnzbd_nzo_77' };
  mocks.state.sabExtraHistory = [{ nzo_id: 'SABnzbd_nzo_77', name: 'Conclave.2024.1080p.WEB-DL', status: 'Extracting', action_line: 'Unpacking: 04/10', bytes: 8e9, completed: 0 }];
  let p = await conclave();
  assert.deepEqual([p.state, p.label, p.pct, p.stage], ['unpacking', 'Unpacking 40%', 40, 'Unpacking']);
  assert.match(p.why, /SABnzbd is unpacking it\. Then Radarr moves it into the library/);
  // qBittorrent moving files (Radarr keeps the hash in capitals)
  mocks.state.sabExtraHistory = [];
  mocks.state.movieQueue[0] = { ...was, sizeleft: 0, downloadId: 'C'.repeat(40), downloadClient: 'qBittorrent' };
  p = await conclave();
  assert.deepEqual([p.state, p.label], ['unpacking', 'Moving']);
  assert.match(p.why, /qBittorrent is moving the files/);
  // Radarr importing it
  mocks.state.movieQueue[0] = { ...was, sizeleft: 0, status: 'completed', trackedDownloadState: 'importing' };
  p = await conclave();
  assert.deepEqual([p.state, p.label], ['importing', 'Importing']);
  mocks.state.movieQueue[0] = was;
});

test('admins skip approval; denials carry the admin\'s reason', async () => {
  await admin.call('/api/settings/requests', { method: 'POST', body: { show: { monitor: 'latestSeason' } } });
  const r = await admin.call('/api/list', { method: 'POST', body: { type: 'show', extId: 403245 } });
  assert.equal(r.data.request.status, 'approved');
  const added = mocks.state.series.find((x) => x.tvdbId === 403245);
  assert.equal(added.addOptions.monitor, 'latestSeason');
  assert.equal(added.addOptions.searchForMissingEpisodes, true);

  const a = await mom.call('/api/list', { method: 'POST', body: { type: 'movie', extId: 1064213 } });
  assert.equal(a.data.request.status, 'pending');
  const no = await admin.call(`/api/requests/${a.data.request.id}/deny`, { method: 'POST', body: { note: 'Not this one, sorry' } });
  assert.equal(no.status, 200);
  const l = await mom.call('/api/list');
  assert.equal(byTitle(l.data.items, 'Anora').progress.state, 'denied');
  assert.match(byTitle(l.data.items, 'Anora').progress.why, /Not this one, sorry/);

  // Members only see their own list and can't remove other people's things
  const dadList = await dad.call('/api/list');
  assert.ok(dadList.data.items.every((x) => x.title === 'Dune: Part Two'));
  const theirs = await dad.call(`/api/list/${a.data.request.id}/remove`, { method: 'POST' });
  assert.equal(theirs.status, 403);
  const all = await admin.call('/api/requests');
  assert.ok(all.data.items.some((x) => x.who && x.who.name === 'Mom'));
});

test('auto-approve for one person sends their requests straight through', async () => {
  const people = await admin.call('/api/people');
  const dadId = people.data.people.find((p) => p.username === 'dad').id;
  await admin.call(`/api/people/${dadId}`, { method: 'POST', body: { autoApprove: true } });
  const r = await dad.call('/api/list', { method: 'POST', body: { type: 'movie', extId: 1184918 } });
  assert.equal(r.data.request.status, 'approved');
});

test('movies can go straight through while shows wait, for one person or everyone', async () => {
  const dadId = (await admin.call('/api/people')).data.people.find((p) => p.username === 'dad').id;
  const auto = async () => (await admin.call('/api/people')).data.people.find((p) => p.id === dadId).autoApprove;
  assert.deepEqual(await auto(), { movie: true, show: true }, 'the old single switch covers both');
  await admin.call(`/api/people/${dadId}`, { method: 'POST', body: { autoApprove: { show: false } } });
  assert.deepEqual(await auto(), { movie: true, show: false }, 'only the one that was changed');
  const u = store.get().users.find((x) => x.id === dadId);
  assert.equal(u.autoApprove, false, 'an older version would make shows wait too');

  // Someone from before the split, who never had either touched
  const was = { ...u };
  delete u.autoMovies; delete u.autoShows; u.autoApprove = true;
  assert.deepEqual(await auto(), { movie: true, show: true });
  Object.assign(u, was);

  const n = mocks.state.series.length;
  const show = await dad.call('/api/list', { method: 'POST', body: { type: 'show', extId: 450001 } });
  assert.equal(show.data.request.status, 'pending');
  assert.equal(mocks.state.series.length, n, 'nothing reaches Sonarr before the OK');

  // The same two switches for everyone
  const set = (memberAutoApprove) => admin.call('/api/settings/requests', { method: 'POST', body: { memberAutoApprove } });
  const get = async () => (await admin.call('/api/settings/requests')).data.settings.memberAutoApprove;
  assert.deepEqual(await get(), { movie: false, show: false });
  await set({ movie: true });
  assert.deepEqual(await get(), { movie: true, show: false });
  await mom.call('/api/list', { method: 'POST', body: { type: 'show', extId: 450001 } });
  const waits = (await mom.call('/api/list')).data.items.find((x) => x.extId === 450001);
  assert.equal(waits.status, 'pending', 'movies for everyone doesn\'t let shows through');
  await set(true);
  assert.deepEqual(await get(), { movie: true, show: true });
  await set(false);

  // Approving without searching: in Sonarr, for both of them, and nobody is told it's searching
  assert.equal((await admin.call(`/api/requests/${show.data.request.id}/approve`, { method: 'POST', body: { search: false } })).status, 200);
  assert.equal(mocks.state.series.find((x) => x.tvdbId === 450001).addOptions.searchForMissingEpisodes, false);
  for (const who of [dad, mom]) {
    const it = (await who.call('/api/list')).data.items.find((x) => x.extId === 450001);
    assert.equal(it.status, 'approved');
    assert.equal(it.progress.label, 'Not searched yet');
    await who.call(`/api/list/${it.id}/remove`, { method: 'POST' });
  }
  mocks.state.series = mocks.state.series.filter((x) => x.tvdbId !== 450001); // later tests add it themselves
  await admin.call(`/api/people/${dadId}`, { method: 'POST', body: { autoApprove: true } });
});

test('downloads from both clients show together, and pause/resume reaches both', async () => {
  const d = await admin.call('/api/downloads');
  assert.equal(d.status, 200);
  assert.equal(d.data.items.length, 3, 'two usenet + one torrent (seeding ones left out)');
  assert.ok(d.data.speedBps > 0);
  const p = await admin.call('/api/downloads/pause', { method: 'POST' });
  assert.equal(p.status, 200);
  assert.equal(mocks.state.sabPaused, true);
  assert.equal(mocks.state.qbStopped, true);
  await admin.call('/api/downloads/resume', { method: 'POST' });
  assert.equal(mocks.state.sabPaused, false);
  assert.equal(mocks.state.qbStopped, false);

  const live = await admin.call('/api/live');
  assert.equal(live.data.playing.sessions.length, 3); // Plex, Jellyfin and Emby
  const books = await admin.call('/api/books');
  assert.equal(books.data.inProgress[0].title, 'Project Hail Mary');
  assert.equal(books.data.inProgress[0].progress, 42);
  const h = await admin.call('/api/health');
  assert.equal(h.data.up, 13);
});

test('wrong passwords lock that name out for a while', async () => {
  const c = client();
  for (let i = 0; i < 5; i++) assert.equal((await c.call('/api/login', { method: 'POST', body: { username: 'dad', password: 'nope' } })).status, 401);
  const locked = await c.call('/api/login', { method: 'POST', body: { username: 'dad', password: 'dad-password-1' } });
  assert.equal(locked.status, 429);
  auth._resetLockouts();
});

test('a locked demo account can\'t change its password', async () => {
  process.env.SB_LOCKED_USERS = 'someone, MOM';
  try {
    const r = await mom.call('/api/me/password', { method: 'POST', body: { current: 'mom-password-1', password: 'mom-password-9' } });
    assert.equal(r.status, 403);
    assert.match(r.data.error, /demo account/);
    // and a TV signed in to it skips the first-run questions
    const id = auth.listUsers().find((u) => u.username === 'mom').id;
    assert.equal(auth.needsTvWelcome(id), false);
    assert.equal(auth.needsAvatar(id), false);
  } finally {
    delete process.env.SB_LOCKED_USERS;
  }
});

test('changing your password signs out your other devices', async () => {
  const other = client();
  await other.call('/api/login', { method: 'POST', body: { username: 'mom', password: 'mom-password-1' } });
  assert.equal((await other.call('/api/list')).status, 200);
  const wrong = await mom.call('/api/me/password', { method: 'POST', body: { current: 'nope', password: 'mom-password-2' } });
  assert.equal(wrong.status, 403);
  const ok = await mom.call('/api/me/password', { method: 'POST', body: { current: 'mom-password-1', password: 'mom-password-2' } });
  assert.equal(ok.status, 200);
  assert.equal((await mom.call('/api/list')).status, 200, 'this device stays signed in');
  assert.equal((await other.call('/api/list')).status, 401, 'the other one is signed out');
});

test('the last admin can\'t be removed or demoted', async () => {
  const people = await admin.call('/api/people');
  const me = people.data.people.find((p) => p.username === 'tanner');
  assert.equal((await admin.call(`/api/people/${me.id}`, { method: 'POST', body: { role: 'member' } })).status, 400);
  assert.equal((await admin.call(`/api/people/${me.id}/remove`, { method: 'POST' })).status, 400);
});

test('the web app is served with strict headers and no path tricks', async () => {
  const res = await admin.call('/', { raw: true });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(await res.text(), /<title>SignalBox<\/title>/);
  const deep = await admin.call('/list', { raw: true });
  assert.equal(deep.status, 200);
  const sneaky = await fetch(`${base}/%2e%2e/package.json`);
  assert.equal(sneaky.status, 404);
  assert.equal((await fetch(`${base}/%E0%A4%A.js`)).status, 400, 'a broken address is a 400, not a server error');
  // The app's files come gzipped, and a browser that has them already gets a 304
  const js = await fetch(`${base}/app.js`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(js.headers.get('content-encoding'), 'gzip');
  const tag = js.headers.get('etag');
  assert.ok(tag && (await js.text()).includes('renderRead'));
  const again = await fetch(`${base}/app.js`, { headers: { 'If-None-Match': tag } });
  assert.equal(again.status, 304);
  assert.equal(again.headers.get('etag'), tag);
  // Big API answers are gzipped too, only when the client asks for it
  const lib = await admin.call('/api/library/all', { raw: true, headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(lib.status, 200);
  const libText = await lib.text();
  assert.equal(lib.headers.get('content-encoding'), libText.length > 4096 ? 'gzip' : null);
  JSON.parse(libText);
  const img = await client().call('/api/img/plex?path=/library/metadata/1/thumb');
  assert.equal(img.status, 401);
  const saved = readFileSync(join(dir, 'signalbox.json'), 'utf8');
  assert.ok(!saved.includes(ADMIN_PW), 'passwords are hashed');
  assert.ok(!saved.includes(admin.cookie.split('=')[1]), 'session tokens are hashed');
});

test('service logos are downloaded once, kept in the config volume, and only for known services', async () => {
  const anon = client();
  assert.equal((await anon.call('/api/logo/radarr.png')).status, 401);
  const res = await admin.call('/api/logo/radarr.png', { raw: true });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(1, 4).toString(), 'PNG');
  assert.ok(statSync(join(dir, 'logos', 'radarr.png')).size === buf.length, 'kept on disk');
  assert.equal((await admin.call('/api/logo/notaservice.png')).status, 404);
  assert.equal((await admin.call('/api/logo/../signalbox.json')).status, 404);
  assert.equal((await admin.call('/api/me')).data.logos, true);
  // Some services' icons have another name there (Home Assistant is home-assistant.png)
  assert.equal((await admin.call('/api/logo/homeassistant.png')).status, 200);
  assert.ok(statSync(join(dir, 'logos', 'homeassistant.png')).size > 0);
  // A source that doesn't answer: letters stay, and it isn't asked again right away
  process.env.SB_LOGO_SOURCE = 'http://127.0.0.1:9/nothing';
  assert.equal((await admin.call('/api/logo/plex.png')).status, 404);
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  assert.equal((await admin.call('/api/logo/plex.png')).status, 404, 'waits before retrying');
  assert.equal((await admin.call('/api/logo/radarr.png')).status, 200, 'already downloaded ones still work');
  process.env.SB_LOGOS = 'off';
  assert.equal((await admin.call('/api/me')).data.logos, false);
  assert.equal((await admin.call('/api/logo/sonarr.png')).status, 404);
  delete process.env.SB_LOGOS;
});

test('dashboard items link into the Library when Radarr or Sonarr has the title', async () => {
  const recent = await admin.call('/api/recent');
  assert.equal(recent.status, 200);
  const pad = recent.data.items.find((x) => x.title === 'Paddington in Peru');
  assert.ok(pad, 'Plex or Jellyfin lists it');
  assert.equal(pad.link, '#/movie/2');
  const cal = await admin.call('/api/calendar');
  for (const it of cal.data.items || []) assert.match(it.link || '', /^#\/(movie|show)\/\d+$/);
  const live = await admin.call('/api/live');
  for (const s of (live.data.playing && live.data.playing.sessions) || []) assert.ok(s.link === null || /^#\/(movie|show)\/\d+$/.test(s.link));
});

test('search puts the closest title first', async () => {
  const { rank } = await import('../src/services/arr.js');
  const list = [
    { type: 'show', title: 'Dog Days' }, { type: 'show', title: 'Purpose Driven' }, { type: 'movie', title: 'A Dog’s Journey' },
    { type: 'movie', title: 'Dogs of War' }, { type: 'movie', title: 'A Dog\'s Purpose' }, { type: 'show', title: 'The Purpose of a Dog' },
  ];
  const out = rank('a dogs purpose', list).map((x) => x.title);
  assert.equal(out[0], 'A Dog\'s Purpose');
  assert.equal(out.at(-1), 'Dog Days', 'unrelated titles go last');
  assert.equal(rank('severance', [{ type: 'movie', title: 'Severance Pay' }, { type: 'show', title: 'Severance' }])[0].title, 'Severance');
});

test('admins can ask Radarr and Sonarr to search or re-read a title; members can\'t', async () => {
  const m = await admin.call('/api/library/movie/2');
  assert.equal(m.data.admin.open, `${mocks.urls.radarr}/movie/516729`, 'link to the movie in Radarr');
  const s = await admin.call('/api/library/show/10');
  assert.equal(s.data.admin.open, `${mocks.urls.sonarr}/series/the-bear`);
  const mm = await mom.call('/api/library/movie/2');
  assert.equal(mm.status, 200);
  assert.equal(mm.data.admin, undefined, 'members never see where the services live');

  mocks.state.commands.length = 0;
  let r = await admin.call('/api/library/movie/2/search', { method: 'POST', body: {} });
  assert.equal(r.status, 200);
  assert.match(r.data.message, /Radarr is searching/);
  r = await admin.call('/api/library/show/10/refresh', { method: 'POST', body: {} });
  assert.equal(r.status, 200);
  r = await admin.call('/api/library/show/10/season/4/search', { method: 'POST', body: {} });
  assert.equal(r.status, 200);
  assert.deepEqual(mocks.state.commands, [
    { kind: 'movie', name: 'MoviesSearch', movieIds: [2] },
    { kind: 'show', name: 'RefreshSeries', seriesId: 10 },
    { kind: 'show', name: 'SeasonSearch', seriesId: 10, seasonNumber: 4 },
  ]);

  assert.equal((await admin.call('/api/library/movie/9999/search', { method: 'POST', body: {} })).status, 404);
  assert.equal((await mom.call('/api/library/movie/2/search', { method: 'POST', body: {} })).status, 403);
  assert.equal((await mom.call('/api/library/show/10/season/4/search', { method: 'POST', body: {} })).status, 403);
  assert.equal(mocks.state.commands.length, 3, 'nothing reached Sonarr or Radarr for the refused calls');
});

test('a movie that just finished downloading plays right away, without waiting for the cache', async () => {
  const before = await admin.call('/api/library/movie/1');
  assert.equal(before.data.file, null);
  const m = mocks.state.movies.find((x) => x.id === 1);
  m.hasFile = true;
  m.movieFile = { id: 901, path: '/data/movies/Conclave (2024)/Conclave.mkv', relativePath: 'Conclave.mkv', size: 5e9, dateAdded: new Date().toISOString(), quality: { quality: { name: 'WEBDL-1080p' } }, mediaInfo: { videoCodec: 'x264', audioCodec: 'AAC' } };
  await new Promise((r) => setTimeout(r, 3100));
  const after = await admin.call('/api/library/movie/1');
  assert.ok(after.data.file, 'Radarr was asked again');
  m.hasFile = false; delete m.movieFile;
});

test('admins search indexers by hand and grab a season pack; members can\'t', async () => {
  // Members never reach it, and nothing is asked of Sonarr for them
  const before = mocks.state.calls.filter((c) => c.includes('/release')).length;
  assert.equal((await mom.call('/api/releases/search', { method: 'POST', body: { kind: 'season', id: 10, season: 4 } })).status, 403);
  assert.equal((await mom.call('/api/releases/grab', { method: 'POST', body: { job: 'x', guid: 'y', indexerId: 1 } })).status, 403);
  assert.equal(mocks.state.calls.filter((c) => c.includes('/release')).length, before);
  assert.equal((await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'season', id: 10 } })).status, 400, 'a season search needs a season');

  // A search runs as a job: "searching" first, then the list in Sonarr's own order
  const start = await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'season', id: 10, season: 4 } });
  assert.equal(start.status, 200);
  assert.equal(start.data.status, 'searching');
  assert.equal(start.data.app, 'Sonarr');
  const again = await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'season', id: 10, season: 4 } });
  assert.equal(again.data.job, start.data.job, 'a second start joins the running search');
  let job;
  for (let i = 0; i < 40; i++) {
    job = (await admin.call(`/api/releases/job/${start.data.job}`)).data;
    if (job.status !== 'searching') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(job.status, 'done');
  assert.equal(job.releases.length, 5);
  assert.deepEqual(job.releases.map((r) => r.n), [0, 1, 2, 3, 4]);
  const pack = job.releases.find((r) => r.fullSeason && r.protocol === 'usenet');
  assert.equal(pack.quality, 'WEBDL-1080p');
  assert.equal(pack.size, 14.6e9);
  assert.equal(pack.indexer, 'NZBGeek');
  const torrent = job.releases.find((r) => r.protocol === 'torrent');
  assert.equal(torrent.seeders, 120);
  const bad = job.releases.find((r) => r.rejected);
  assert.deepEqual(bad.rejections, ['480p is not wanted in profile', 'Release is older than the newest copy']);
  assert.ok(mocks.state.calls.includes('show:GET /release'));
  assert.equal(JSON.stringify(job).includes('downloadUrl'), false, 'only what the page needs');

  // Cached for 5 minutes: starting again gives the same results without asking the indexers
  const calls = mocks.state.calls.filter((c) => c === 'show:GET /release').length;
  const cached = await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'season', id: 10, season: 4 } });
  assert.equal(cached.data.status, 'done');
  assert.equal(mocks.state.calls.filter((c) => c === 'show:GET /release').length, calls);

  // Grab: only a release from those results, and it goes to Sonarr
  assert.equal((await admin.call('/api/releases/grab', { method: 'POST', body: { job: job.job, guid: 'made-up', indexerId: 1 } })).status, 404);
  const g = await admin.call('/api/releases/grab', { method: 'POST', body: { job: job.job, guid: pack.guid, indexerId: pack.indexerId } });
  assert.equal(g.status, 200);
  assert.match(g.data.message, /Sonarr sent it/);
  assert.deepEqual(mocks.state.grabs.at(-1), { kind: 'show', guid: pack.guid, indexerId: pack.indexerId, title: pack.title });
  const after = (await admin.call(`/api/releases/job/${job.job}`)).data;
  assert.equal(after.releases.find((r) => r.guid === pack.guid).grabbed, true);

  // Sonarr's own reason comes through when it can't grab (its cache expired)
  mocks.state.releaseCache.clear();
  const gone = await admin.call('/api/releases/grab', { method: 'POST', body: { job: job.job, guid: torrent.guid, indexerId: torrent.indexerId } });
  assert.equal(gone.status, 404);
  assert.match(gone.data.error, /Sonarr says: Couldn't find requested release in cache/);
});

test('movies have the same manual search through Radarr, and slow indexers time out cleanly', async () => {
  const s = await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'movie', id: 2 } });
  let job;
  for (let i = 0; i < 40; i++) {
    job = (await admin.call(`/api/releases/job/${s.data.job}`)).data;
    if (job.status !== 'searching') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(job.app, 'Radarr');
  assert.equal(job.releases.length, 4);
  const pick = job.releases[0];
  const g = await admin.call('/api/releases/grab', { method: 'POST', body: { job: job.job, guid: pick.guid, indexerId: pick.indexerId } });
  assert.match(g.data.message, /Radarr sent it/);
  assert.equal(mocks.state.grabs.at(-1).kind, 'movie');
  assert.equal((await admin.call('/api/releases/job/nope')).status, 404);
  // "Search again" asks the indexers even inside the 5 minutes
  const n = mocks.state.calls.filter((c) => c === 'movie:GET /release').length;
  await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'movie', id: 2, fresh: true } });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(mocks.state.calls.filter((c) => c === 'movie:GET /release').length, n + 1);
});

test('admins can add a show without searching, to wait for a season pack; members always search', async () => {
  const r = await admin.call('/api/list', { method: 'POST', body: { type: 'show', extId: 450001, search: false } });
  assert.equal(r.data.request.status, 'approved');
  const added = mocks.state.series.find((x) => x.tvdbId === 450001);
  assert.equal(added.addOptions.searchForMissingEpisodes, false);
  const l = await admin.call('/api/list');
  assert.equal(byTitle(l.data.items, 'Pluribus').progress.label, 'Not searched yet');
  // A member asking for no search still gets a search
  const people = await admin.call('/api/people');
  const dadId = people.data.people.find((p) => p.username === 'dad').id;
  await admin.call(`/api/people/${dadId}`, { method: 'POST', body: { autoApprove: true } });
  const d = await dad.call('/api/list', { method: 'POST', body: { type: 'movie', extId: 1064213, search: false } });
  assert.equal(d.data.request.status, 'approved');
  const m = mocks.state.movies.find((x) => x.tmdbId === 1064213);
  assert.equal(m.addOptions.searchForMovie, true);
});

test('the show page tells admins about every season, including ones with no files yet', async () => {
  const s = await admin.call('/api/library/show/10');
  assert.deepEqual(s.data.admin.seasons.map((x) => x.number), [4]);
  const mm = await mom.call('/api/library/show/10');
  assert.equal(mm.data.admin, undefined);
});

test('the Downloads card gets speed, what\'s left, free space and data used; speed limits go to SABnzbd', async () => {
  const d = (await admin.call('/api/downloads')).data;
  assert.ok(d.leftBytes > 0);
  assert.ok(d.secondsLeft > 0, 'time left from what\'s left and the speed');
  assert.equal(d.freeBytes, 812.4 * 1073741824);
  assert.equal(d.today, 48.2e9);
  assert.equal(d.month, 812e9);
  assert.deepEqual(d.limit, { client: 'sabnzbd', pct: 100 });

  const half = await admin.call('/api/downloads/limit', { method: 'POST', body: { pct: 50 } });
  assert.equal(half.status, 200);
  assert.equal(mocks.state.sabLimit, 50);
  assert.equal((await admin.call('/api/downloads')).data.limit.pct, 50);
  assert.equal((await admin.call('/api/downloads/limit', { method: 'POST', body: { pct: 33 } })).status, 400);
  assert.equal((await mom.call('/api/downloads/limit', { method: 'POST', body: { pct: 25 } })).status, 403);

  // Without a maximum line speed in SABnzbd, a percentage means nothing: say how to fix it
  mocks.state.sabLineSpeed = '';
  await new Promise((r) => setTimeout(r, 10));
  const { clearCaches } = await import('../src/services/downloads.js');
  clearCaches();
  const no = await admin.call('/api/downloads/limit', { method: 'POST', body: { pct: 25 } });
  assert.equal(no.status, 400);
  assert.match(no.data.error, /Maximum line speed/);
  assert.equal((await admin.call('/api/downloads/limit', { method: 'POST', body: { pct: 100 } })).status, 200, 'Full always works');
  assert.equal(mocks.state.sabLimit, 100);
  mocks.state.sabLineSpeed = '100M';
});

test('the Library filters On disk, Partial and Missing, with counts', async () => {
  const all = (await mom.call('/api/library/all?limit=100')).data;
  assert.equal(all.status, 'ondisk');
  assert.ok(all.counts.ondisk > 0 && all.counts.missing > 0 && all.counts.partial > 0);
  assert.equal(all.total, all.counts.ondisk);
  const missing = (await mom.call('/api/library/all?status=missing&limit=100')).data;
  assert.equal(missing.total, missing.counts.missing);
  assert.ok(missing.items.some((x) => x.title === 'Nosferatu'), 'a movie with no file yet');
  assert.ok(missing.items.every((x) => (x.kind === 'movie' ? !x.hasFile : x.episodes === 0)));
  const partial = (await mom.call('/api/library/shows?status=partial')).data;
  const bear = partial.items.find((x) => x.title === 'The Bear');
  assert.ok(bear, 'The Bear has 3 of 8');
  assert.equal(bear.episodes, 3);
  assert.equal(bear.wanted, 8);
  assert.equal(bear.seasons, 1);
  const movies = (await mom.call('/api/library/movies')).data;
  assert.ok(movies.items.every((x) => x.hasFile && x.size > 0));
  assert.equal((await mom.call('/api/library/movies?status=partial')).data.total, 0, 'movies are never partial');
});

test('More like this comes from your own library: shared genres first, never the title itself', async () => {
  const r = await mom.call('/api/library/movie/2/similar');
  assert.equal(r.status, 200);
  const ids = r.data.items.map((x) => `${x.kind}:${x.id}`);
  assert.ok(ids.includes('movie:5'), 'Back to the Future shares Comedy with Paddington');
  assert.ok(!ids.includes('movie:2'));
  assert.ok(!ids.includes('movie:6'), 'Wicked shares nothing');
  assert.ok(r.data.items.every((x) => x.poster !== undefined && x.title));
  assert.deepEqual((await mom.call('/api/library/movie/9999/similar')).data, { items: [] });
  assert.equal(mocks.state.calls.filter((c) => /lookup|discover|importlist/.test(c) && c.includes('similar')).length, 0);
});

test('admins get every episode of a show for Find releases, and can search for one episode', async () => {
  const s = (await admin.call('/api/library/show/10')).data;
  const e5 = s.admin.episodes.find((e) => e.season === 4 && e.number === 5);
  assert.deepEqual([e5.hasFile, e5.aired, e5.title], [false, true, 'Replicants']);
  assert.equal((await mom.call('/api/library/show/10')).data.admin, undefined);
  const start = await admin.call('/api/releases/search', { method: 'POST', body: { kind: 'episode', id: e5.id } });
  let job;
  for (let i = 0; i < 40; i++) {
    job = (await admin.call(`/api/releases/job/${start.data.job}`)).data;
    if (job.status !== 'searching') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(job.status, 'done');
  assert.equal(job.releases.length, 1);
  assert.deepEqual(job.releases[0].episodes, [5]);
  assert.ok(mocks.state.calls.includes('show:GET /release'));
});

test('Downloads show unpacking, moving and importing, and a history from both clients', async () => {
  const d = (await admin.call('/api/downloads')).data;
  const unpack = d.postProcessing.find((x) => x.client === 'sabnzbd');
  assert.deepEqual([unpack.name, unpack.stage, unpack.percent], ['Wicked.2024.1080p.WEB-DL', 'Unpacking', 30]);
  assert.ok(d.postProcessing.some((x) => x.client === 'qbittorrent' && x.stage === 'Moving'));
  assert.ok(!d.items.some((x) => x.name === 'Moving.Movie.2022.2160p'), 'finished torrents aren\'t in the queue');
  const imp = d.imports.find((x) => x.name === 'Other.Show.S01.1080p.WEB');
  assert.deepEqual([imp.by, imp.stage, imp.problem], ['Sonarr', 'Importing', false]);

  const h = (await admin.call('/api/downloads/history')).data;
  assert.equal(h.configured, true);
  assert.deepEqual(h.items.map((x) => x.name), ['The.Bear.S04E03.1080p', 'Seeding.Thing.2023', 'Broken.Movie.2023.1080p', 'Severance.S02E04.1080p'], 'newest first, both clients, nothing still unpacking');
  const failed = (await admin.call('/api/downloads/history?status=failed')).data.items;
  assert.equal(failed.length, 1);
  assert.match(failed[0].message, /Repair failed/);
  assert.equal((await admin.call('/api/downloads/history?limit=2')).data.more, true);
  assert.equal((await mom.call('/api/downloads/history')).status, 403);
});

test('a remote address per service is used for Open links away from home; SignalBox never calls it', async () => {
  const save = await admin.call('/api/settings/services/radarr/save', { method: 'POST', body: { url: mocks.urls.radarr, key: '', publicUrl: 'radarr.example.com/' } });
  assert.equal(save.status, 200);
  const list = (await admin.call('/api/settings/services')).data.services;
  assert.equal(list.find((x) => x.id === 'radarr').publicUrl, 'http://radarr.example.com');
  const m = (await admin.call('/api/library/movie/2')).data;
  assert.equal(m.admin.openRemote, 'http://radarr.example.com/movie/516729');
  assert.equal(m.admin.open, `${mocks.urls.radarr}/movie/516729`);
  const bad = await admin.call('/api/settings/services/radarr/save', { method: 'POST', body: { url: mocks.urls.radarr, key: '', publicUrl: 'https://x.example.com/?a=1' } });
  assert.equal(bad.status, 400);
  await admin.call('/api/settings/services/radarr/save', { method: 'POST', body: { url: mocks.urls.radarr, key: '', publicUrl: '' } });
  assert.equal((await admin.call('/api/library/movie/2')).data.admin.openRemote, null);
});

test('the Library sorts by size, and admins can delete files to free space; members can\'t', async () => {
  const big = (await admin.call('/api/library/movies?sort=size')).data;
  const sizes = big.items.map((x) => x.size);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  assert.equal(big.sizeTotal, sizes.reduce((a, b) => a + b, 0));

  assert.equal((await mom.call('/api/library/movie/5/delete', { method: 'POST', body: { what: 'file', confirm: true } })).status, 403);
  assert.equal((await admin.call('/api/library/movie/5/delete', { method: 'POST', body: { what: 'file' } })).status, 400, 'needs confirming');
  assert.equal(mocks.state.deletes.length, 0);
  const r = await admin.call('/api/library/movie/5/delete', { method: 'POST', body: { what: 'file', unmonitor: true, confirm: true } });
  assert.equal(r.status, 200);
  assert.equal(r.data.freed, 7e8);
  assert.deepEqual(mocks.state.deletes.at(-1), { kind: 'movie', what: 'moviefile', id: 205 });
  assert.equal(mocks.state.movies.find((x) => x.id === 5).monitored, false);

  // Just some episodes. S2E3 and S2E4 are in one file here, so they go together
  const saved = { episodes: structuredClone(mocks.state.episodes), files: structuredClone(mocks.state.episodeFiles) };
  const epOf = (id) => mocks.state.episodes.find((e) => e.id === id);
  epOf(404).episodeFileId = 4003;
  mocks.state.episodeFiles = mocks.state.episodeFiles.filter((f) => f.id !== 4004);
  const del = (body, who = admin) => who.call('/api/library/show/11/delete', { method: 'POST', body: { what: 'files', confirm: true, ...body } });
  const dels = mocks.state.deletes.length;
  assert.equal((await mom.call('/api/library/show/11/files')).status, 403);
  assert.equal((await del({ files: [4001] }, mom)).status, 403);
  const list = (await admin.call('/api/library/show/11/files')).data.files;
  assert.deepEqual(list.map((f) => [f.id, f.episodes.map((e) => e.number)]), [[4001, [1]], [4002, [2]], [4003, [3, 4]]]);
  assert.ok(list.every((f) => f.size === 1.4e9 && f.quality === 'WEBDL-1080p' && !('path' in f)));
  for (const files of [undefined, [], 'all', ['4001'], [0], [1.5], [{ id: 4001 }]]) assert.equal((await del({ files })).status, 400, JSON.stringify(files));
  assert.equal((await del({ files: [4001], confirm: false })).status, 400, 'needs confirming');
  assert.equal((await del({ files: [4001, 3001] })).status, 409, 'a file of another show: nothing goes');
  assert.equal((await del({ files: [4001, 4004] })).status, 409, 'a file that is gone: nothing goes');
  assert.equal(mocks.state.deletes.length, dels);
  const both = await del({ files: [4003, 4003], unmonitor: true });
  assert.equal(both.status, 200);
  assert.equal(both.data.freed, 1.4e9);
  assert.equal(both.data.message, 'Deleted 2 episodes of Severance. Sonarr won\'t download them again by itself');
  assert.deepEqual(mocks.state.deletes.at(-1), { kind: 'show', what: 'episodefiles', ids: [4003] });
  assert.deepEqual([401, 402, 403, 404].map((x) => [epOf(x).hasFile, epOf(x).monitored]), [[true, undefined], [true, undefined], [false, false], [false, false]], 'only the deleted ones');
  assert.notEqual(mocks.state.series.find((x) => x.id === 11).seasons.find((x) => x.seasonNumber === 2).monitored, false, 'the season stays monitored');
  assert.deepEqual((await admin.call('/api/library/show/11')).data.episodes.map((e) => e.id), [401, 402]);
  const one = await del({ files: [4002] });
  assert.equal(one.data.message, 'Deleted S2E2 of Severance');
  assert.equal(epOf(402).monitored, undefined, 'left alone when not asked');
  mocks.state.monitorFails = true;
  const half = await del({ files: [4001], unmonitor: true });
  mocks.state.monitorFails = false;
  assert.equal(half.status, 200);
  assert.match(half.data.message, /Deleted S2E1 of Severance\. Sonarr didn't answer/);
  mocks.state.episodes = saved.episodes;
  mocks.state.episodeFiles = saved.files;

  const s = await admin.call('/api/library/show/11/delete', { method: 'POST', body: { what: 'season', season: 2, unmonitor: true, confirm: true } });
  assert.equal(s.status, 200);
  assert.deepEqual(mocks.state.deletes.at(-1), { kind: 'show', what: 'episodefiles', ids: [4001, 4002, 4003, 4004] });
  assert.equal(mocks.state.series.find((x) => x.id === 11).seasons.find((x) => x.seasonNumber === 2).monitored, false);
  assert.equal((await admin.call('/api/library/show/11/delete', { method: 'POST', body: { what: 'season', season: 2, confirm: true } })).status, 400, 'nothing left to delete');
});

test('each person keeps their own dashboard layout, and the guide ticks off what is set up', async () => {
  const before = (await admin.call('/api/me')).data.dashboard;
  assert.deepEqual(before, { order: [], hidden: [], cards: {}, tabs: null, guide: 'open' });
  const saved = await admin.call('/api/me/dashboard', { method: 'POST', body: { order: ['servers', 'playing', 'playing'], hidden: ['photos'] } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.order, ['servers', 'playing'], 'duplicates dropped');
  assert.deepEqual((await admin.call('/api/me')).data.dashboard.hidden, ['photos']);
  assert.equal((await admin.call('/api/me/dashboard', { method: 'POST', body: { order: ['<script>'] } })).status, 400);
  assert.equal((await admin.call('/api/me/dashboard', { method: 'POST', body: { hidden: 'photos' } })).status, 400);
  assert.equal((await admin.call('/api/me/dashboard', { method: 'POST', body: { guide: 'maybe' } })).status, 400);
  assert.equal((await admin.call('/api/me/dashboard', { method: 'POST', body: { order: [] }, headers: { 'X-SignalBox': undefined } })).status, 403, 'needs the app header');

  // Card sizes and the parts turned off
  const sized = await admin.call('/api/me/dashboard', { method: 'POST', body: { cards: { home: { size: 'half', off: ['cameras', 'cameras'], junk: 1 }, vpn: { size: 'third' }, speed: { off: [] } } } });
  assert.deepEqual(sized.data.cards, { home: { size: 'half', off: ['cameras'] }, vpn: { size: 'third' } });
  assert.deepEqual(sized.data.order, ['servers', 'playing'], 'the order is left alone');
  const sorted = await admin.call('/api/me/dashboard', { method: 'POST', body: { cards: { home: { order: ['tvs', 'activity', 'tvs'] } } } });
  assert.deepEqual(sorted.data.cards, { home: { order: ['tvs', 'activity'] } });
  for (const cards of [{ home: { order: 'tvs' } }, { home: { order: ['<b>'] } }, [], null, 'x', { home: null }, { home: { size: 'huge' } }, { home: { off: 'cameras' } }, { home: { off: ['<b>'] } }, { '<b>': {} }, Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`c${i}`, {}]))]) {
    assert.equal((await admin.call('/api/me/dashboard', { method: 'POST', body: { cards } })).status, 400, JSON.stringify(cards).slice(0, 60));
  }

  // Tabs, each with its own cards and its own look for them
  const tabs = await admin.call('/api/me/dashboard', { method: 'POST', body: { tabs: [{ id: 'overview', name: ' Overview ', cards: ['home', 'home', 'playing'], look: { home: { size: 'wide', off: ['cameras'] }, playing: {} } }, { id: 'tabc1', name: 'Kids\n', cards: [], junk: 1 }] } });
  assert.deepEqual(tabs.data.tabs, [{ id: 'overview', name: 'Overview', cards: ['home', 'playing'], look: { home: { size: 'wide', off: ['cameras'] }, playing: {} } }, { id: 'tabc1', name: 'Kids', cards: [], look: {} }]);
  assert.deepEqual(tabs.data.hidden, ['photos'], 'the rest is left alone');
  const tab = { id: 'a', name: 'A', cards: [] };
  for (const bad of [[], null, 'x', [null], [tab, tab], [{ ...tab, id: '<b>' }], [{ ...tab, name: '  ' }], [{ ...tab, name: 'x'.repeat(25) }], [{ ...tab, name: 7 }], [{ ...tab, cards: 'home' }], [{ ...tab, cards: ['<b>'] }], [{ ...tab, look: { home: { size: 'huge' } } }], Array.from({ length: 13 }, (_, i) => ({ ...tab, id: `a${i}` }))]) {
    assert.equal((await admin.call('/api/me/dashboard', { method: 'POST', body: { tabs: bad } })).status, 400, JSON.stringify(bad).slice(0, 60));
  }

  // Someone else's layout is theirs
  const m = client();
  assert.equal((await admin.call('/api/people', { method: 'POST', body: { displayName: 'Gran', username: 'gran', password: 'gran-password-1' } })).status, 200);
  assert.equal((await m.call('/api/login', { method: 'POST', body: { username: 'gran', password: 'gran-password-1' } })).status, 200);
  assert.deepEqual((await m.call('/api/me')).data.dashboard.hidden, []);
  await m.call('/api/me/dashboard', { method: 'POST', body: { guide: 'hidden' } });
  assert.equal((await m.call('/api/me')).data.dashboard.guide, 'hidden');
  assert.equal((await admin.call('/api/me')).data.dashboard.guide, 'open');
  const mg = (await m.call('/api/guide')).data;
  assert.equal(mg.role, 'member');
  assert.ok(!('people' in mg), 'members only see their own steps');

  const g = (await admin.call('/api/guide')).data;
  assert.equal(g.role, 'admin');
  assert.equal(g.arr, true);
  assert.equal(g.people, true);
  assert.equal(g.layout, true, 'they hid a card');
  const reset = await admin.call('/api/me/dashboard', { method: 'POST', body: { reset: true } });
  assert.deepEqual([reset.data.order, reset.data.hidden, reset.data.tabs], [[], [], null]);
  assert.equal((await admin.call('/api/guide')).data.layout, false);
  assert.equal((await client().call('/api/guide')).status, 401);
});

test('new people are asked once how it should look, and a shared demo account never is', async () => {
  const [ann, demo] = [client(), client()];
  for (const [c, username] of [[ann, 'ann-look'], [demo, 'demo-look']]) {
    assert.equal((await admin.call('/api/people', { method: 'POST', body: { displayName: username, username, password: 'look-password-1' } })).status, 200);
    assert.equal((await c.call('/api/login', { method: 'POST', body: { username, password: 'look-password-1' } })).status, 200);
  }
  const me = async (c) => { const d = (await c.call('/api/me')).data; return [d.welcome, d.letters]; };
  assert.deepEqual(await me(ann), [true, 'classic'], 'the spaced-out capitals are how it comes');
  process.env.SB_LOCKED_USERS = 'demo-look';
  assert.deepEqual(await me(demo), [false, 'classic']);
  delete process.env.SB_LOCKED_USERS;
  for (const letters of ['plain', 'system']) assert.deepEqual((await ann.call('/api/me/letters', { method: 'POST', body: { letters } })).data, { letters });
  for (const letters of ['comic', '', null, 3]) assert.equal((await ann.call('/api/me/letters', { method: 'POST', body: { letters } })).status, 400);
  assert.deepEqual(await me(ann), [true, 'system'], 'picking one doesn\'t end the questions');
  await ann.call('/api/me/welcome', { method: 'POST', body: {} });
  assert.deepEqual(await me(ann), [false, 'system']);
  assert.equal((await admin.call('/api/me')).data.letters, 'classic', 'only their own');
  assert.equal((await client().call('/api/me/welcome', { method: 'POST', body: {} })).status, 401);
  assert.ok(!('greet' in (await ann.call('/api/me')).data.user), 'the note about it stays on the server');
});

test('everyone picks the buttons in their own bottom bar', async () => {
  const set = (bar, who = admin) => who.call('/api/me/bar', { method: 'POST', body: { bar } });
  const bar = async (who = admin) => (await who.call('/api/me')).data.bar;
  assert.deepEqual(await bar(), [], 'automatic until picked');
  assert.deepEqual((await set(['requests', 'home', 'requests'])).data, { bar: ['requests', 'home'] }, 'in their order, duplicates dropped');
  assert.deepEqual(await bar(), ['requests', 'home']);
  for (const bad of [['nope'], 'home', null, undefined, [1], Array(50).fill('home')]) assert.equal((await set(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(await bar(), ['requests', 'home'], 'a bad one changes nothing');
  const m = client();
  assert.equal((await admin.call('/api/people', { method: 'POST', body: { displayName: 'Barb', username: 'barb', password: 'barb-password-1' } })).status, 200);
  assert.equal((await m.call('/api/login', { method: 'POST', body: { username: 'barb', password: 'barb-password-1' } })).status, 200);
  assert.deepEqual(await bar(m), [], 'someone else has their own');
  assert.deepEqual((await set([])).data, { bar: [] }, 'back to automatic');
  assert.equal((await set(['home'], client())).status, 401);
});

test('everyone picks their own colour theme, kept on the server for the web and the TV', async () => {
  assert.equal((await admin.call('/api/me')).data.theme, 'cyan', 'cyan until picked');
  assert.equal((await admin.call('/api/me/theme', { method: 'POST', body: { theme: 'amber' } })).data.theme, 'amber');
  assert.equal((await admin.call('/api/me')).data.theme, 'amber');
  assert.equal((await admin.call('/api/me/theme', { method: 'POST', body: { theme: 'plaid' } })).status, 400);
  assert.equal((await admin.call('/api/me')).data.theme, 'amber');
  assert.equal((await admin.call('/api/me/theme', { method: 'POST', body: { theme: 'cyan' } })).status, 200);
});

test('search trusts the library: a movie on disk opens its page even when the lookup says it has no file', async () => {
  for (const how of [true, 'id']) {
    mocks.state.lookupForgets = how;
    try {
      const r = (await mom.call('/api/search?term=paddington&type=all')).data.results;
      const p = r.find((x) => x.title === 'Paddington in Peru');
      assert.equal(p.libraryId, 2, `library id from the library (${how})`);
      assert.equal(p.hasFile, true, `on disk (${how})`);
      assert.equal(r.filter((x) => x.title === 'Paddington in Peru').length, 1, 'not listed twice');
    } finally { delete mocks.state.lookupForgets; }
  }
  // A library title the lookup didn't return at all still shows up
  mocks.state.lookupForgets = 'gone';
  try {
    const r = (await mom.call('/api/search?term=wicked&type=movie')).data.results;
    assert.ok(r.find((x) => x.title === 'Wicked' && x.libraryId === 6 && x.hasFile && x.extId === 402431));
  } finally { delete mocks.state.lookupForgets; }
});

test('trailers for titles you don\'t have yet: Radarr for movies, Seerr for shows; TMDB key is admin-only', async () => {
  const s = await mom.call('/api/search?term=shrinking&type=all');
  const sh = s.data.results.find((x) => x.title === 'Shrinking');
  assert.equal(sh.tmdbId, 136315);
  const dune = (await mom.call('/api/search?term=dune&type=all')).data.results.find((x) => x.title === 'Dune: Part Two');
  assert.equal(dune.trailer, 'Way9Dexny3w', 'movie search results carry Radarr\'s trailer');
  assert.deepEqual((await mom.call('/api/trailer/movie/693134')).data, { youtube: 'Way9Dexny3w' });
  assert.deepEqual((await mom.call(`/api/trailer/show/${sh.extId}`)).data, { youtube: 'trailShrnk22' }, 'Seerr\'s official trailer beats its teaser');
  const none = (await mom.call('/api/trailer/show/397424')).data;
  assert.equal(none.youtube, null);
  assert.ok(none.why);
  // An owned show gets one on its page too (Sonarr has none of its own)
  const bear = (await mom.call('/api/library/show/10/extras')).data;
  assert.equal(bear.youtube, 'bearTrailer1');
  // Only a movie's trailer starts by itself, also on Roku apps from before that
  assert.equal(bear.previews, false);
  assert.equal((await mom.call('/api/library/movie/2/extras')).data.previews, true);
  assert.equal((await mom.call('/api/settings/trailers', { method: 'POST', body: { tmdbKey: 'x'.repeat(32) } })).status, 403);
  assert.equal((await admin.call('/api/settings/trailers', { method: 'POST', body: { tmdbKey: 'bad key!' } })).status, 400);
  const strip = (d) => ({ hasKey: d.hasKey, fetch: d.fetch, fetchOff: d.fetchOff });
  assert.deepEqual(strip((await admin.call('/api/settings/trailers', { method: 'POST', body: { tmdbKey: 'a'.repeat(32) } })).data), { hasKey: true, fetch: true, fetchOff: false });
  const back = (await admin.call('/api/settings/trailers')).data;
  assert.deepEqual(strip(back), { hasKey: true, fetch: true, fetchOff: false });
  assert.doesNotMatch(JSON.stringify(back), /aaaaaaaaaaaaaaaa/, 'the key never comes back');
  await admin.call('/api/settings/trailers', { method: 'POST', body: { tmdbKey: '' } });
  // The muted preview can be turned off per person
  assert.equal((await mom.call('/api/me')).data.play.previews, true);
  assert.equal((await mom.call('/api/me/play', { method: 'POST', body: { previews: false } })).data.play.previews, false);
  const qr = await mom.call('/api/tv/trailer/qr.png?v=Way9Dexny3w', { raw: true });
  assert.equal(qr.headers.get('content-type'), 'image/png');
  assert.equal((await mom.call('/api/tv/trailer/qr.png?v=../../x', { raw: true })).status, 400);
});

test('people change their own name; an admin can change it back and lock it', async () => {
  // Runs on its own two people, so the names other tests look for stay put
  for (const n of ['nina', 'omar']) assert.equal((await admin.call('/api/people', { method: 'POST', body: { displayName: n === 'nina' ? 'Nina' : 'Omar', username: n, password: `${n}-password-1` } })).status, 200);
  const nina = client();
  const signedIn = await nina.call('/api/login', { method: 'POST', body: { username: 'nina', password: 'nina-password-1' } });
  const id = signedIn.data.user.id;
  const rename = (name) => nina.call('/api/me/name', { method: 'POST', body: { name } });
  const nameNow = async () => (await nina.call('/api/me')).data.user.displayName;

  // Extra spaces, line breaks and text-reversing characters don't make it in
  const ok = await rename('  Nina \n the\u202e  Great ');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.displayName, 'Nina the Great');
  assert.equal(await nameNow(), 'Nina the Great');
  assert.equal((await rename('Zoë 👩‍🚀')).data.displayName, 'Zoë 👩‍🚀');

  for (const bad of ['', '   ', '\u200b\u200d', null, 5, 'x'.repeat(41)]) assert.equal((await rename(bad)).status, 400, JSON.stringify(bad));
  // Nobody can go by someone else's name or username, however it's spelled
  for (const taken of ['Omar', 'OMAR', 'o\u200dmar', 'tanner', 'Ｏｍａｒ']) assert.equal((await rename(taken)).status, 409, taken);
  assert.equal(await nameNow(), 'Zoë 👩‍🚀');
  // Still the same sign-in
  assert.equal((await client().call('/api/login', { method: 'POST', body: { username: 'nina', password: 'nina-password-1' } })).status, 200);

  // The admin overrides it and locks it
  assert.equal((await nina.call(`/api/people/${id}`, { method: 'POST', body: { nameLocked: false } })).status, 403);
  const over = await admin.call(`/api/people/${id}`, { method: 'POST', body: { displayName: 'Nina', nameLocked: true } });
  assert.equal(over.data.person.displayName, 'Nina');
  assert.equal(over.data.person.canRename, false);
  const no = await rename('Zoë');
  assert.equal(no.status, 403);
  assert.match(no.data.error, /admin set your name/);
  assert.equal(await nameNow(), 'Nina');
  assert.equal((await admin.call(`/api/people/${id}`, { method: 'POST', body: { nameLocked: false } })).data.person.canRename, true);
  assert.equal((await rename('Zoë')).status, 200);

  // Someone who isn't signed in can't
  assert.equal((await client().call('/api/me/name', { method: 'POST', body: { name: 'X' } })).status, 401);
  for (const p of (await admin.call('/api/people')).data.people) if (['nina', 'omar'].includes(p.username)) await admin.call(`/api/people/${p.id}/remove`, { method: 'POST', body: {} });
});

test('the rolling wave works in Safari, which does not animate gradientTransform', () => {
  for (const f of ['loading.svg', 'splash.svg']) {
    assert.doesNotMatch(readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'), /gradientTransform|animateTransform/, `public/${f}: move the wave by its points (d), or its faded edges slide out of the box on iPhones`);
  }
});
