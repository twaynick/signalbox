// Trailers: which YouTube videos count as a title's own, choosing one, and putting right what Trailarr guessed.
// Run: node --test tests/showtrailers.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';
import { fits, judgeMovie, rank, seasonOf } from '../src/trailermatch.js';

const dir = mkdtempSync(join(tmpdir(), 'sb-tr-'));
process.env.SB_CONFIG_DIR = dir;
process.env.TZ = 'America/Chicago';
process.env.SB_TRAILARR_LOOK_MS = '40';
process.env.SB_MOCK_TRAILARR_MS = '150';
process.env.SB_FAKE_YT_SEARCH = join(dir, 'search.json');
const results = (list) => writeFileSync(process.env.SB_FAKE_YT_SEARCH, JSON.stringify(list));
let mocks, server, base, cookie, shows, trailarr;

async function call(path, body) {
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Cookie: cookie || '', 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
}

before(async () => {
  mocks = await startMocks();
  const store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  shows = await import('../src/showtrailers.js');
  trailarr = await import('../src/services/trailarr.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  cookie = (await call('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' })).cookie.split(';')[0];
  for (const s of ['sonarr', 'trailarr']) assert.equal((await call(`/api/settings/services/${s}/save`, { url: mocks.urls[s], key: KEYS[s] })).status, 200);
});
after(async () => {
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

// Real titles and channels from YouTube (December 2026)
test('only a show\'s own trailer fits', () => {
  const hp = { title: 'Harry Potter', year: 2026, network: 'HBO' };
  const cam = { title: 'Body Cam (2018)', year: 2018, network: 'Investigation Discovery' };
  const yes = (show, title, channel) => assert.ok(fits({ title, channel, seconds: 150 }, show) > 0, `should fit: ${title}`);
  const no = (show, title, channel, more) => assert.equal(fits({ title, channel, seconds: 150, verified: true, ...more }, show), 0, `should not fit: ${title}`);
  yes(hp, 'Harry Potter and the Philosopher’s Stone | Official Final Trailer | HBO Max', 'HBO Max and 2 more');
  yes(hp, 'Harry Potter and the Philosopher\'s Stone | Official Teaser Trailer | HBO Max', 'Harry Potter and 2 more');
  no(hp, 'Harry Potter and the Sorcerer\'s Stone (2001) Official Trailer', 'Rotten Tomatoes Classic Trailers');
  no(hp, 'Harry Potter and the Philosopher\'s Stone | Last Trailer | HBO Max', 'Trailer Verse');
  no(hp, 'Promo Spot 2 | Harry Potter and the Philosopher\'s Stone (HBO)', 'Harry Potter News');
  no(hp, 'Harry Potter HBO Series Concept Trailer', 'HBO Fan Trailers');
  yes(cam, 'First Look: This Season on Body Cam', 'Investigation Discovery');
  no(cam, 'Body Cam (2020) - Official Trailer', 'Paramount Movies');
  no(cam, 'Body Cam Cops | Official Trailer', 'Investigation Discovery');
  no(cam, 'Body Cam: EMT | Official Trailer', 'Investigation Discovery');
  no(cam, 'Cops Look Down at 3-Year-Old\'s Hands and Lose It', 'EWU Bodycam');
  yes({ title: 'You', year: 2018, network: 'Netflix' }, 'YOU | Official Trailer | Netflix', 'Netflix');
  no({ title: 'You', year: 2018, network: 'Netflix' }, 'Everything Coming to You | Trailer', 'Netflix');
  no({ title: 'The Walking Dead', year: 2010, network: 'AMC' }, 'Fear the Walking Dead Season 1 Trailer', 'AMC');
  yes({ title: 'Star Trek: Picard', year: 2020, network: 'Paramount+' }, 'Star Trek: Picard | Official Trailer | Paramount+', 'Paramount Plus');
  no(cam, 'Body Cam | Official Trailer', 'Investigation Discovery', { seconds: 1500 });
  const sev = { title: 'Severance', year: 2022, network: 'Apple TV+' };
  assert.ok(fits({ title: 'Severance — Official Trailer | Apple TV+', channel: 'Apple TV' }, sev) > fits({ title: 'Severance — Season 2 Official Trailer | Apple TV+', channel: 'Apple TV' }, sev), 'the first season before later ones');
});

test('TMDB\'s list: trailers before teasers, the first season before later ones, never clips', () => {
  const v = (key, type, name, more) => ({ site: 'YouTube', key, type, name, ...more });
  const keys = (list, opts) => rank(list, opts).map((x) => x.key);
  const list = [v('clipclip', 'Clip', 'Trailer park'), v('season4x', 'Trailer', 'Season 4 Official Trailer'), v('teaser1x', 'Teaser', 'Teaser'), v('season1x', 'Trailer', 'Season 1 Trailer')];
  assert.deepEqual(keys(list, { show: true }), ['season1x', 'teaser1x', 'season4x']);
  assert.deepEqual(keys([v('laterxxx', 'Trailer', 'Official Trailer', { at: '2026-05-01' }), v('firstxxx', 'Trailer', 'Official Trailer', { at: '2022-05-01' })], { show: true, year: 2022 }), ['firstxxx', 'laterxxx']);
  assert.equal(seasonOf('Severance — Season 2 Official Trailer'), 2);
});

test('YouTube links', () => {
  for (const t of ['https://www.youtube.com/watch?v=DgVW9W2AfUk&t=3s', 'https://youtu.be/DgVW9W2AfUk?si=x', 'youtube.com/shorts/DgVW9W2AfUk', 'DgVW9W2AfUk']) assert.equal(shows.videoIdOf(t), 'DgVW9W2AfUk', t);
  for (const t of ['https://evil.example/watch?v=DgVW9W2AfUk', 'https://www.youtube.com/', 'hello', '']) assert.equal(shows.videoIdOf(t), null, t);
});

test('nothing sure: no trailer, and Trailarr isn\'t left to guess', async () => {
  results([{ id: 'wrongMovie1', title: 'The Bear (1988) Official Trailer', channel: 'Classic Trailers', channel_is_verified: true, duration: 120 }]);
  const d = (await call('/api/trailer/show/422598')).data;
  assert.equal(d.youtube, null);
  assert.match(d.why, /sure to be/);
  const r = await call('/api/trailarr/get/show/10', {});
  assert.equal(r.status, 404);
  assert.match(r.data.error, /Choose the trailer/);
  assert.equal(mocks.state.trailarr.downloads.length, 0);
  const c = (await call('/api/trailers/show/10')).data;
  assert.deepEqual(c.videos.map((v) => [v.id, v.sure]), [['wrongMovie1', false]]);
});

const T = () => mocks.state.trailarr;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function check(kind = 'show') {
  trailarr.clearCaches();
  let st = (await call(`/api/trailers/check/${kind}`, {})).data;
  for (let i = 0; i < 80 && st.state === 'running'; i++) { await wait(50); st = (await call(`/api/trailers/check/${kind}`)).data; }
  assert.equal(st.state, 'done', st.why);
  return st;
}
async function settled(kind = 'show') {
  for (let i = 0; i < 80; i++) {
    const st = (await call(`/api/trailers/check/${kind}`)).data;
    if (st.work.length && st.work.every((w) => w.state === 'done' || w.state === 'failed')) return st;
    await wait(50);
  }
  assert.fail('still downloading');
}
const row = (path, youtube_id, more) => ({ media_id: 2, path, youtube_id, file_exists: 1, video_type: 'trailer', season_number: null, ...more });
const BEAR = '/tv/The Bear/bear-trailer.mkv';

test('the check finds a wrong trailer, and replacing it only touches what Trailarr downloaded', async () => {
  assert.equal((await call('/api/settings/services/seerr/save', { url: mocks.urls.seerr, key: KEYS.seerr })).status, 200);
  // Trailarr keeps a line for every trailer it ever had: the first one is long gone
  T().files = [row(BEAR, 'oldOneGone1', { file_exists: 0 }), row(BEAR, 'wrongMovie1'), row('/tv/The Bear/own-trailer.mkv', 'unknown0000'),
    row('/tv/The Bear/Season 02/s2-trailer.mkv', 'season2trl', { season_number: 2 }), row('/tv/The Bear/making.mkv', 'featurette1', { video_type: 'featurette' })];
  let st = await check();
  assert.equal(st.total, 2);
  assert.equal(st.unknown, 1);
  assert.deepEqual(st.items.map((x) => [x.id, x.now.title, x.next.id]), [[10, 'The Bear (1988) Official Trailer', 'bearTrailer1']]);
  assert.deepEqual(T().deleted, [], 'looking changes nothing');
  const r = await call('/api/trailers/show/10', { video: 'auto' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.message, /didn't download itself/);
  assert.deepEqual(T().deleted, [BEAR]);
  assert.deepEqual(T().asked, [[2, 'bearTrailer1']]);
  st = (await call('/api/trailers/check')).data;
  assert.deepEqual([st.items, st.work[0].id], [[], 10]);
  assert.match(st.work[0].state, /waiting|downloading/, 'not done until the file is there');
  assert.equal((await settled()).work[0].state, 'done');
  st = await check();
  assert.deepEqual([st.items, st.work], [[], []], 'checking again finds nothing');
});

test('trailers someone deleted already, in Trailarr or on the disk', async () => {
  for (const gone of [{ file_exists: 0 }, { onDisk: false }]) {
    Object.assign(T(), { files: [row(BEAR, 'wrongMovie1', gone)], asked: [], deleted: [] });
    const st = await check();
    assert.deepEqual(st.items.map((x) => [x.id, x.now, x.next.id]), [[10, null, 'bearTrailer1']], 'not called wrong, but it can be fetched');
    assert.equal((await call('/api/trailers/show/10', { video: 'auto' })).status, 200);
    assert.deepEqual(T().asked, [[2, 'bearTrailer1']]);
    assert.equal((await settled()).work[0].state, 'done');
    assert.deepEqual((await check()).items, []);
  }
  // Deleted on the disk after the check: Trailarr says it can't delete it, and the new one still has to come
  Object.assign(T(), { files: [row(BEAR, 'wrongMovie1')], asked: [] });
  assert.equal((await check()).items[0].now.id, 'wrongMovie1');
  T().files[0].onDisk = false;
  assert.equal((await call('/api/trailers/show/10', { video: 'auto' })).status, 200);
  assert.deepEqual(T().asked, [[2, 'bearTrailer1']]);
  await settled();
});

test('when Trailarr can\'t delete or download something, the list says so', async () => {
  Object.assign(T(), { files: [row(BEAR, 'wrongMovie1')], asked: [], readOnly: true });
  await check();
  const r = await call('/api/trailers/show/10', { video: 'auto' });
  assert.equal(r.status, 502);
  assert.match(r.data.error, /couldn't delete the old trailer/);
  assert.deepEqual(T().asked, []);
  let st = (await call('/api/trailers/check/show')).data;
  assert.deepEqual([st.items.length, st.work[0].state], [0, 'failed']);
  st = await check();
  assert.deepEqual([st.items.length, st.work.length], [1, 0], 'still there, so it\'s back in the list');
  T().readOnly = false;
  mocks.state.youtube.goneTrailr1 = ['The Bear | Trailer | FX', 'FX Networks'];
  assert.equal((await call('/api/trailers/show/10', { video: 'goneTrailr1' })).status, 200);
  st = await settled();
  assert.equal(st.work[0].state, 'failed');
  assert.match(st.work[0].why, /Video unavailable/);
  T().asked = [];
  assert.equal((await call('/api/trailers/show/10', { video: 'again' })).status, 200);
  assert.deepEqual(T().asked, [[2, 'goneTrailr1']]);
  await settled();
  assert.equal((await call('/api/trailers/show/10', { video: 'auto' })).status, 200);
  assert.equal((await settled()).work[0].state, 'done');
});

test('which videos count as a movie\'s own', () => {
  const m = (names, year, studio) => ({ names: [names].flat(), year, studio });
  const is = (want, movie, title, channel = 'Some Trailers') => assert.equal(judgeMovie({ title, channel }, movie), want, title);
  const wicked = m('Wicked', 2024, 'Universal Pictures');
  is('yes', wicked, 'Wicked - Official Trailer', 'Universal Pictures');
  is('yes', wicked, 'WICKED Official Trailer (2024) Ariana Grande');
  is('unsure', wicked, 'Wicked | Official Trailer');
  is('unsure', wicked, 'Wicked: For Good | Official Trailer', 'Universal Pictures');
  is('no', wicked, 'Wicked (1998) Trailer');
  is('no', wicked, 'Wicked Trailer Reaction');
  is('no', wicked, 'Something Else Entirely | Official Trailer', 'Universal Pictures');
  is('no', m('Paddington', 2014, 'StudioCanal'), 'Paddington 2 | Official Trailer', 'StudioCanal UK');
  is('no', m('Body Cam', 2020, 'Paramount'), 'Body Cam: Season 3 Trailer', 'Investigation Discovery');
  is('no', m('Gladiator', 2000, 'DreamWorks'), 'Gladiator II | Official Trailer (2024 Movie)', 'Paramount Pictures');
  is('yes', m('Gladiator II', 2024, 'Paramount'), 'Gladiator II | Official Trailer (2024 Movie) - Paul Mescal', 'Paramount Pictures');
  is('yes', m('1917', 2019, 'DreamWorks'), '1917 - Official Trailer [HD]', 'Universal Pictures');
  is('yes', m(['Parasite', '기생충'], 2019, 'CJ'), '기생충 Official Trailer 2019');
  is('yes', m('Mission: Impossible - Fallout', 2018, 'Paramount'), 'Mission: Impossible - Fallout (2018) - Official Trailer - Paramount Pictures', 'Paramount Pictures');
  is('unsure', m('Spider-Man: No Way Home', 2021, 'Marvel'), 'SPIDERMAN No Way Home Official Trailer 2021');
});

test('movies get the same check, and a choice there wins everywhere', async () => {
  assert.equal((await call('/api/settings/services/radarr/save', { url: mocks.urls.radarr, key: KEYS.radarr })).status, 200);
  const path = '/movies/Paddington in Peru (2024)/p-trailer.mkv';
  Object.assign(T(), { files: [row(path, 'wrongMovie2', { media_id: 1 }), row('/movies/Wicked/w-trailer.mkv', 'wrongMovie3', { media_id: 3 }), row(BEAR, 'wrongMovie1')], asked: [], deleted: [] });
  const st = await check('movie');
  assert.equal(st.total, 2);
  assert.deepEqual(st.items.map((x) => [x.id, x.now.id, x.next.id]), [[2, 'wrongMovie2', 'NTvudSGfHRI']]);
  assert.deepEqual(st.unsure.map((x) => [x.id, x.now.id]), [[6, 'wrongMovie3']], 'nothing says which Wicked: shown, not called wrong');
  assert.equal((await call('/api/trailers/movie/2', { video: 'auto' })).status, 200);
  assert.deepEqual([T().deleted, T().asked], [[path], [[1, 'NTvudSGfHRI']]]);
  assert.equal((await settled('movie')).work[0].state, 'done');
  assert.deepEqual((await check('movie')).items, []);
  assert.equal((await call('/api/trailers/movie/6', { video: 'wrongMovie3' })).status, 200);
  assert.deepEqual((await check('movie')).unsure, [], 'kept on purpose');

  assert.equal((await call('/api/trailer/movie/516729')).data.youtube, 'NTvudSGfHRI');
  assert.equal((await call('/api/trailers/movie/2')).data.videos[0].id, 'NTvudSGfHRI');
  assert.equal((await call('/api/trailers/movie/2', { video: 'none' })).status, 200);
  assert.equal((await call('/api/trailer/movie/516729')).data.youtube, null);
  assert.equal((await call('/api/library/movie/2/extras')).data.youtube, null);
  assert.equal((await call('/api/trailarr/get/movie/2', {})).status, 409);
  await call('/api/trailers/movie/2', { video: 'auto' });
  assert.equal((await call('/api/library/movie/2/extras')).data.youtube, 'NTvudSGfHRI');
});

test('every trailer in one list, and deleting several at once', async () => {
  const P = '/movies/Paddington in Peru (2024)/p-trailer.mkv';
  const W = '/movies/Wicked/w-trailer.mkv';
  Object.assign(T(), { asked: [], deleted: [], monitored: [], files: [row(P, 'NTvudSGfHRI', { media_id: 1, size: 5e7, duration: 141, resolution: 1080 }), row(W, 'wrongMovie3', { media_id: 3 }),
    row(BEAR, 'wrongMovie0', { file_exists: 0 }), row(BEAR, 'wrongMovie1'), row('/tv/The Bear/mine-trailer.mkv', 'unknown0000')] });
  trailarr.clearCaches();
  const list = async () => (await call('/api/trailers/list')).data;
  const bulk = async (items, then) => {
    const r = await call('/api/trailers/delete', { items, then });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    for (let i = 0; i < 80; i++) { const { bulk: b } = await list(); if (b.state === 'done') return b; await wait(50); }
    return assert.fail('still deleting');
  };
  let d = await list();
  assert.deepEqual(Object.fromEntries(d.items.map((x) => [x.key, x.files.map((f) => f.own)])), { 'movie:2': [false], 'movie:6': [false], 'show:10': [false, true] });
  assert.deepEqual(d.items.find((x) => x.key === 'movie:2').files[0].seconds, 141);
  for (const bad of [{ items: [], then: 'none' }, { items: ['movie:2'] }, { items: ['movie:2', '../x'], then: 'none' }]) assert.equal((await call('/api/trailers/delete', bad)).status, 400);
  assert.deepEqual(T().deleted, []);

  // The right one is there already, and there's no other one to be had: it stays. The wrong one gets replaced
  let b = await bulk(['movie:2', 'show:10'], 'better');
  assert.deepEqual([b.replaced, b.kept, b.failed], [1, ['Paddington in Peru'], []]);
  assert.deepEqual([T().deleted, T().asked], [[BEAR], [[2, 'bearTrailer1']]]);
  await settled();
  // And once the usual one is there, "better" means another one
  mocks.state.seerrTitles['tv:136316'].relatedVideos.push({ site: 'YouTube', key: 'bearSecond1', type: 'Trailer', name: 'Trailer 2' });
  await call('/api/settings/trailers', { fetch: true }); // forgets what TMDB listed
  b = await bulk(['show:10'], 'better');
  assert.deepEqual([b.replaced, b.kept, b.failed], [1, [], []]);
  assert.equal(T().asked.at(-1)[1], 'bearSecond1');
  await settled();

  T().deleted = [];
  b = await bulk(['movie:2', 'show:10'], 'none');
  assert.deepEqual([b.deleted, b.failed], [2, []]);
  assert.deepEqual(T().monitored, [[1, false], [2, false]], 'Trailarr doesn\'t get one again by itself');
  d = await list();
  assert.deepEqual(d.items.map((x) => x.key).sort(), ['movie:6', 'show:10'], 'the one someone added is still there');
  assert.deepEqual(d.items.find((x) => x.key === 'show:10').files.map((f) => f.own), [true]);
  assert.equal((await call('/api/trailer/movie/516729')).data.youtube, null);
  const before = T().deleted.length;
  await bulk(['show:10'], 'none');
  assert.equal(T().deleted.length, before, 'never the ones someone added');
  mocks.state.seerrTitles['tv:136316'].relatedVideos.pop();
  await call('/api/settings/trailers', { fetch: true });
  for (const t of ['movie/2', 'show/10']) assert.equal((await call(`/api/trailers/${t}`, { video: 'auto' })).status, 200);
  assert.deepEqual(T().monitored.slice(2), [[1, true], [2, true]], 'choosing one again lets Trailarr look again');
  await settled();
});

test('a choice of the admin\'s wins, also when that\'s no trailer', async () => {
  mocks.state.trailarr.files = [];
  mocks.state.trailarr.downloads = [];
  assert.equal((await call('/api/trailers/show/10', { video: 'https://example.com/x' })).status, 400);
  mocks.state.youtube.removedVid1 = null;
  assert.equal((await call('/api/trailers/show/10', { video: 'removedVid1' })).status, 400, 'a video that\'s gone');
  assert.equal((await call('/api/trailers/show/10', { video: 'https://youtu.be/networkOwn1' })).status, 200);
  assert.equal((await call('/api/trailer/show/422598')).data.youtube, 'networkOwn1');
  assert.equal(T().asked.at(-1)[1], 'networkOwn1');
  assert.equal((await call('/api/trailers/show/10', { video: 'none' })).status, 200);
  assert.equal((await call('/api/trailer/show/422598')).data.youtube, null);
  assert.equal((await call('/api/trailarr/get/show/10', {})).status, 409);
  await call('/api/trailers/show/10', { video: 'auto' });
  assert.equal((await call('/api/trailer/show/422598')).data.youtube, 'bearTrailer1');
});

test('Trailarr stops searching for shows by itself, and gets the right videos instead', async () => {
  mocks.state.trailarr.videos = [];
  assert.deepEqual((await call('/api/trailers/searching')).data, { guessing: true, can: true });
  assert.deepEqual((await call('/api/trailers/searching', { on: false })).data, { guessing: false, can: true });
  for (let i = 0; i < 30 && !mocks.state.trailarr.videos.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(mocks.state.trailarr.videos, [[2, 'bearTrailer1']]);
  const profiles = await (await fetch(`${mocks.urls.trailarr}/api/v1/trailerprofiles/`, { headers: { 'X-API-KEY': KEYS.trailarr } })).json();
  assert.equal(profiles[0].search_youtube, true, 'movies have their own switch');
  assert.deepEqual([profiles[2].search_youtube, profiles[2].always_search], [false, false]);
  await call('/api/trailers/searching', { on: true });
  const back = await (await fetch(`${mocks.urls.trailarr}/api/v1/trailerprofiles/`, { headers: { 'X-API-KEY': KEYS.trailarr } })).json();
  assert.deepEqual([back[2].search_youtube, back[2].always_search], [true, true], 'and back the way it was');
});
