// Show trailers: which YouTube videos count as a show's own, choosing one, and putting right what Trailarr guessed.
// Run: node --test tests/showtrailers.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';
import { fits, rank, seasonOf } from '../src/trailermatch.js';

const dir = mkdtempSync(join(tmpdir(), 'sb-tr-'));
process.env.SB_CONFIG_DIR = dir;
process.env.TZ = 'America/Chicago';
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

test('the check finds a wrong trailer, and replacing it only touches what Trailarr downloaded', async () => {
  assert.equal((await call('/api/settings/services/seerr/save', { url: mocks.urls.seerr, key: KEYS.seerr })).status, 200);
  const file = (path, youtube_id, more) => ({ media_id: 2, path, youtube_id, file_exists: true, video_type: 'trailer', season_number: null, ...more });
  mocks.state.trailarr.files = [file('/tv/The Bear/bear-trailer.mkv', 'wrongMovie1'), file('/tv/The Bear/own-trailer.mkv', 'unknown0000'),
    file('/tv/The Bear/Season 02/s2-trailer.mkv', 'season2trl', { season_number: 2 }), file('/tv/The Bear/making.mkv', 'featurette1', { video_type: 'featurette' })];
  let st = (await call('/api/trailers/check', {})).data;
  for (let i = 0; i < 50 && st.state === 'running'; i++) { await new Promise((r) => setTimeout(r, 100)); st = (await call('/api/trailers/check')).data; }
  assert.equal(st.state, 'done', st.why);
  assert.equal(st.total, 2);
  assert.equal(st.unknown, 1);
  assert.deepEqual(st.items.map((x) => [x.id, x.now.title, x.next.id]), [[10, 'The Bear (1988) Official Trailer', 'bearTrailer1']]);
  assert.deepEqual(mocks.state.trailarr.deleted, [], 'looking changes nothing');
  const r = await call('/api/trailers/show/10', { video: 'auto' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.message, /didn't download itself/);
  assert.deepEqual(mocks.state.trailarr.deleted, ['/tv/The Bear/bear-trailer.mkv']);
  assert.deepEqual(mocks.state.trailarr.downloads.map((d) => [d.id, d.yt]), [[2, 'bearTrailer1']]);
  assert.deepEqual((await call('/api/trailers/check')).data.items, []);
});

test('a choice of the admin\'s wins, also when that\'s no trailer', async () => {
  mocks.state.trailarr.files = [];
  mocks.state.trailarr.downloads = [];
  assert.equal((await call('/api/trailers/show/10', { video: 'https://example.com/x' })).status, 400);
  mocks.state.youtube.removedVid1 = null;
  assert.equal((await call('/api/trailers/show/10', { video: 'removedVid1' })).status, 400, 'a video that\'s gone');
  assert.equal((await call('/api/trailers/show/10', { video: 'https://youtu.be/networkOwn1' })).status, 200);
  assert.equal((await call('/api/trailer/show/422598')).data.youtube, 'networkOwn1');
  assert.equal(mocks.state.trailarr.downloads.at(-1).yt, 'networkOwn1');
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
  assert.equal(profiles[0].search_youtube, true, 'movies stay as they were');
  assert.deepEqual([profiles[2].search_youtube, profiles[2].always_search], [false, false]);
  await call('/api/trailers/searching', { on: true });
  const back = await (await fetch(`${mocks.urls.trailarr}/api/v1/trailerprofiles/`, { headers: { 'X-API-KEY': KEYS.trailarr } })).json();
  assert.deepEqual([back[2].search_youtube, back[2].always_search], [true, true], 'and back the way it was');
});
