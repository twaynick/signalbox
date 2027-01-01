// TVs: linking with a code, personal and shared TVs, the TV API, media keys, and HLS conversion.
// Run: node --test tests/tv.test.js   (needs ffmpeg)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMocks, KEYS } from './mock.js';
import { makeMediaRoot, hasFfmpeg, hdMovie, MOVIE_FILES } from './media.js';

const skip = !hasFfmpeg() && 'ffmpeg is needed';
process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-tv-'));
process.env.TZ = 'America/Chicago';
let mocks, server, base, media;

async function call(path, { method = 'GET', body, headers = {}, cookie, raw = false } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (method !== 'GET') h['X-SignalBox'] = '1';
  const res = await fetch(base + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (raw) return res;
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
async function login(username, password) {
  const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username, password }) });
  return res.headers.get('set-cookie').split(';')[0];
}
const probe = (buf) => {
  const f = join(tmpdir(), `sb-seg-${Math.random().toString(36).slice(2)}.ts`);
  writeFileSync(f, buf);
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', f]).toString());
};

let adminCookie, momCookie, momId;
const ROKU = 'hevc=1&ac3=1&eac3=1&maxHeight=1080';

before(async () => {
  if (skip) return;
  media = makeMediaRoot();
  // A pretend yt-dlp: "downloads" a YouTube trailer by copying a test video
  process.env.SB_YTDLP = fileURLToPath(new URL('./fake-ytdlp.mjs', import.meta.url));
  process.env.SB_FAKE_YT_SRC = join(media.movies, '..', 'outside.mp4');
  process.env.SB_FAKE_YT_ARGS = join(process.env.SB_CONFIG_DIR, 'yt-args.log');
  mocks = await startMocks({ media });
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  const store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const setup = await fetch(`${base}/api/setup`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' }) });
  adminCookie = setup.headers.get('set-cookie').split(';')[0];
  for (const [sid, key] of [['radarr', KEYS.radarr], ['sonarr', KEYS.sonarr]]) {
    assert.equal((await call(`/api/settings/services/${sid}/save`, { method: 'POST', body: { url: mocks.urls[sid], key }, cookie: adminCookie })).status, 200);
  }
  await call('/api/settings/playback', { method: 'POST', body: { mappings: [{ from: '/data/movies', to: media.movies }, { from: '/data/tv', to: media.tv }] }, cookie: adminCookie });
  const mom = await call('/api/people', { method: 'POST', body: { username: 'mom', password: 'mom-password-1', displayName: 'Mom' }, cookie: adminCookie });
  momId = mom.data.person.id;
  momCookie = await login('mom', 'mom-password-1');
});
after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

let personal; // { token, mediaKey }
const tvGet = (path, token, profile) => call(path, { headers: { Authorization: `Bearer ${token}`, ...(profile ? { 'X-SignalBox-Profile': String(profile) } : {}) } });

test('a TV scanning the network can tell SignalBox apart from anything else', { skip }, async () => {
  const res = await fetch(`${base}/healthz`);
  assert.equal(res.status, 200);
  const d = await res.json();
  assert.equal(d.app, 'signalbox');
  assert.match(d.version, /^\d+\.\d+\.\d+/);
  assert.equal(res.headers.get('access-control-allow-origin'), '*', 'the Android TV app\'s setup page can ask too');
});

test('the TV web app is its own page at /tv/, and its video can play through the browser\'s own player', async () => {
  const r = await fetch(`${base}/tv`, { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/tv/');
  for (const p of ['/tv/', '/tv/anything']) {
    const page = await fetch(`${base}${p}`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<script type="module" src="tv\.js"><\/script>/, p);
    assert.match(page.headers.get('content-security-policy'), /media-src 'self' blob:/, 'hls.js plays through a blob: address');
  }
  for (const f of ['tv.js', 'tv.css', 'hls.light.min.js']) assert.equal((await fetch(`${base}/tv/${f}`)).status, 200, f);
  assert.doesNotMatch(await (await fetch(`${base}/`)).text(), /tv\.js/, 'the web app is still the web app');
});

test('only the LG and Samsung apps (local files on the TV) may show the TV page in a frame; no website can frame anything', async () => {
  const tv = await fetch(`${base}/tv/`);
  assert.match(tv.headers.get('content-security-policy'), /frame-ancestors 'self' file:(;|$)/);
  assert.equal(tv.headers.get('x-frame-options'), null, 'X-Frame-Options would block the apps on older TVs');
  for (const p of ['/', '/index.html', '/api/me']) {
    const r = await fetch(`${base}${p}`);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/, p);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
  }
});

test('a TV links with a code typed in by someone signed in', { skip }, async () => {
  const start = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Living Room TV', model: 'Roku TV 7000X' } });
  assert.equal(start.status, 200);
  assert.match(start.data.code, /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
  const poll = { pairId: start.data.pairId, poll: start.data.poll };
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: poll })).data.status, 'waiting');
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: { ...poll, poll: 'wrong' } })).data.status, 'expired');

  assert.equal((await call('/api/tvs/link', { method: 'POST', body: { code: 'ZZZ-ZZZ' }, cookie: momCookie })).status, 404);
  assert.equal((await call('/api/tvs/link', { method: 'POST', body: { code: start.data.code, shared: true }, cookie: momCookie })).status, 403, 'only admins link shared TVs');
  assert.equal((await call('/api/tvs/link', { method: 'POST', body: { code: start.data.code } })).status, 401, 'must be signed in');
  const linked = await call('/api/tvs/link', { method: 'POST', body: { code: start.data.code.toLowerCase().replace('-', ' ') }, cookie: momCookie });
  assert.equal(linked.status, 200);
  assert.equal(linked.data.tv.name, 'Living Room TV');

  const got = await call('/api/tv/pair/poll', { method: 'POST', body: poll });
  assert.equal(got.data.status, 'linked');
  assert.match(got.data.token, /^sbtv_/);
  personal = got.data;
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: poll })).data.status, 'expired', 'secrets are handed over once');

  const me = await tvGet('/api/tv/me', personal.token);
  assert.equal(me.data.user.name, 'Mom');
  assert.equal(me.data.tv.shared, false);
  const list = await call('/api/tvs', { cookie: momCookie });
  assert.equal(list.data.tvs.length, 1);
  assert.ok(!JSON.stringify(list.data).includes(personal.token));
});

test('a TV can also sign in on the TV itself with a username and password', { skip }, async () => {
  const start = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Bedroom TV', model: 'Roku Ultra' } });
  const poll = { pairId: start.data.pairId, poll: start.data.poll };
  // Only the TV that asked for the code can use it
  assert.equal((await call('/api/tv/pair/password', { method: 'POST', body: { ...poll, poll: 'nope', username: 'mom', password: 'mom-password-1' } })).status, 410);
  const wrong = await call('/api/tv/pair/password', { method: 'POST', body: { ...poll, username: 'mom', password: 'not-it-at-all' } });
  assert.equal(wrong.status, 401);
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: poll })).data.status, 'waiting', 'a wrong password leaves the code waiting');
  const ok = await call('/api/tv/pair/password', { method: 'POST', body: { ...poll, username: 'MOM', password: 'mom-password-1' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.status, 'linked');
  assert.equal(ok.data.shared, false, 'always a personal TV');
  assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.user.name, 'Mom');
  // The colour theme is the person's own: picked on the TV, the web follows (and the other way round)
  assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.theme, 'cyan');
  const pick = await call('/api/tv/theme', { method: 'POST', headers: { Authorization: `Bearer ${ok.data.token}` }, body: { theme: 'violet' } });
  assert.equal(pick.status, 200);
  assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.theme, 'violet');
  assert.equal((await call('/api/tv/theme', { method: 'POST', headers: { Authorization: `Bearer ${ok.data.token}` }, body: { theme: 'neon' } })).status, 400);
  // The first-run questions come up once per person, then never again
  assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.welcome, true);
  assert.equal((await call('/api/tv/welcome', { method: 'POST', headers: { Authorization: `Bearer ${ok.data.token}` }, body: {} })).status, 200);
  assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.welcome, false);
  // A profile picture: asked once, picked on the TV, the web sees it too; '' = not now
  const tok = ok.data.token;
  const tvPost = (path, body) => call(path, { method: 'POST', headers: { Authorization: `Bearer ${tok}` }, body });
  assert.equal((await tvGet('/api/tv/me', tok)).data.pickAvatar, true);
  assert.equal((await tvPost('/api/tv/avatar', { avatar: 'dragon' })).status, 400);
  assert.equal((await tvPost('/api/tv/avatar', { avatar: 'fox' })).status, 200);
  const meNow = (await tvGet('/api/tv/me', tok)).data;
  assert.equal(meNow.user.avatar, 'fox');
  assert.equal(meNow.pickAvatar, false);
  // The colour behind it: a bad one is refused; a good one keeps the picture; '' goes back to the picture's own
  assert.equal((await tvPost('/api/tv/avatar', { bg: 'plaid' })).status, 400);
  const withBg = await tvPost('/api/tv/avatar', { bg: 'teal' });
  assert.deepEqual(withBg.data, { avatar: 'fox', avatarBg: 'teal' });
  assert.equal((await tvGet('/api/tv/me', tok)).data.user.avatarBg, 'teal');
  assert.deepEqual((await tvPost('/api/tv/avatar', { avatar: '', bg: '' })).data, { avatar: null, avatarBg: null });
  assert.equal((await tvPost('/api/tv/avatar', { avatar: 'fox' })).status, 200);
  // Their own name, typed on the TV: the web has it too
  assert.equal(meNow.user.rename, true);
  assert.deepEqual((await tvPost('/api/tv/name', { name: 'Mama' })).data, { name: 'Mama' });
  assert.equal((await call('/api/me', { cookie: momCookie })).data.user.displayName, 'Mama');
  assert.equal((await tvPost('/api/tv/name', { name: 'tanner' })).status, 409);
  assert.equal((await tvPost('/api/tv/name', { name: 'Mom' })).status, 200);
  const line = await call('/avatars/line/fox.png', { raw: true });
  assert.equal(line.status, 200);
  const pic = await call('/avatars/fox.png', { raw: true });
  assert.equal(pic.status, 200);
  assert.match(pic.headers.get('content-type'), /image\/png/);
  // Skip intro / credits and the next episode: set on the TV, the same person's web follows
  assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.play.skipIntro, 'button');
  const pl = await call('/api/tv/play', { method: 'POST', headers: { Authorization: `Bearer ${ok.data.token}` }, body: { skipCredits: 'off', askAfter: 5 } });
  assert.equal(pl.status, 200);
  assert.equal(pl.data.play.askAfter, 5);
  assert.equal((await call('/api/me', { cookie: momCookie })).data.play.skipCredits, 'off');
  // TVs always get plain (not gzipped) answers, even big ones
  const home = await call('/api/tv/home', { headers: { Authorization: `Bearer ${ok.data.token}`, 'Accept-Encoding': 'gzip' } });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('content-encoding'), null);
  assert.equal((await call('/api/tv/pair/password', { method: 'POST', body: { ...poll, username: 'mom', password: 'mom-password-1' } })).status, 410, 'used once');
  const mine = (await call('/api/tvs', { cookie: momCookie })).data.tvs.find((t) => t.name === 'Bedroom TV');
  assert.equal((await call(`/api/tvs/${mine.id}/remove`, { method: 'POST', cookie: momCookie })).status, 200);
});

test('a public demo server links a TV to its demo account with one button, and only that', async () => {
  const start = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Review TV', model: 'Roku' } });
  const poll = { pairId: start.data.pairId, poll: start.data.poll };
  assert.equal(start.data.demo, undefined, 'no demo unless the server says so');
  assert.equal((await call('/api/tv/pair/demo', { method: 'POST', body: poll })).status, 404);
  process.env.SB_DEMO_USER = 'tanner';
  try {
    assert.equal((await call('/api/tv/pair/demo', { method: 'POST', body: poll })).status, 404, 'never an admin account');
    process.env.SB_DEMO_USER = 'MOM';
    const again = await call('/api/tv/pair/start', { method: 'POST', body: { ...poll, deviceName: 'Review TV', model: 'Roku' } });
    assert.equal(again.data.demo, true);
    const p2 = { pairId: again.data.pairId, poll: again.data.poll };
    assert.equal((await call('/api/tv/pair/demo', { method: 'POST', body: { ...p2, poll: 'nope' } })).status, 410, 'only the TV that asked');
    const ok = await call('/api/tv/pair/demo', { method: 'POST', body: p2 });
    assert.equal(ok.data.status, 'linked');
    assert.equal(ok.data.shared, false);
    assert.equal((await tvGet('/api/tv/me', ok.data.token)).data.user.name, 'Mom');
    assert.equal((await call('/api/tv/unlink', { method: 'POST', headers: { Authorization: `Bearer ${ok.data.token}` } })).status, 200);
  } finally {
    delete process.env.SB_DEMO_USER;
  }
});

test('everyone picks the rows on their TV home screen, on the TV or on the web', async () => {
  const get = async () => (await tvGet('/api/tv/rows', personal.token)).data;
  const post = (body) => call('/api/tv/rows', { method: 'POST', headers: { Authorization: `Bearer ${personal.token}` }, body });
  const home = async () => (await tvGet('/api/tv/home', personal.token)).data;
  const usual = ['continue', 'movies', 'shows', 'list', 'picked', 'listening', 'trending', 'music'];
  assert.deepEqual((await home()).rows, usual, 'the usual order until they pick');
  const first = await get();
  assert.equal(first.custom, false);
  assert.ok(first.rows.every((r) => r.on && r.name));
  const offered = first.rows.map((r) => r.id);
  assert.deepEqual(offered, usual.filter((x) => offered.includes(x)));
  assert.ok(!offered.includes('music'), 'no Navidrome here, so no music row to pick');

  const order = ['shows', ...offered.filter((x) => x !== 'shows')];
  const saved = await post({ order, off: ['movies'] });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.rows.map((r) => r.id), order);
  assert.deepEqual(saved.data.rows.filter((r) => !r.on).map((r) => r.id), ['movies']);
  const h = await home();
  assert.equal(h.rows[0], 'shows');
  assert.ok(!h.rows.includes('movies'));
  assert.ok(h.rows.includes('music'), 'a row that wasn\'t offered stays on for when it can be');
  assert.equal(h.rows.at(-1), 'music', 'and keeps its place');
  assert.deepEqual(h.movies, [], 'empty too, so a TV app from before this hides it as well');
  assert.ok(h.shows.length);

  for (const bad of [{}, { order: [], off: [] }, { order: ['nope'], off: [] }, { order, off: 'movies' }, { order, off: order }, { order: 'shows', off: [] }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await home()).rows[0], 'shows', 'a bad one changes nothing');

  // The web has the same rows for the same person, and nobody else's
  const store = await import('../src/store.js');
  const mine = store.get().users.find((u) => u.tvRows);
  assert.ok(mine, 'kept with the person, so it goes when they\'re removed');
  const other = await call('/api/me/tv-rows', { cookie: mine.username === 'mom' ? adminCookie : momCookie });
  assert.equal(other.data.custom, false);

  // A row from a later version goes after the one it usually follows
  mine.tvRows = { order: ['trending', 'list', 'continue', 'gone'], off: [] };
  assert.deepEqual((await home()).rows, ['trending', 'music', 'list', 'picked', 'listening', 'continue', 'movies', 'shows']);

  const reset = await post({ reset: true });
  assert.equal(reset.data.custom, false);
  assert.deepEqual((await home()).rows, usual);
  assert.equal((await call('/api/me/tv-rows')).status, 401);
});

test('the TV API: home rails, details and how to play each file', { skip }, async () => {
  const home = await tvGet('/api/tv/home', personal.token);
  assert.equal(home.status, 200);
  assert.ok(home.data.movies.some((m) => m.title === 'Paddington in Peru'));
  assert.ok(home.data.shows.some((s) => s.title === 'The Bear'));
  assert.equal((await tvGet('/api/tv/show/10', personal.token)).data.episodes.length, 3);

  const pad = await tvGet(`/api/tv/play/movie/2?${ROKU}`, personal.token);
  assert.equal(pad.data.mode, 'direct');
  assert.equal(pad.data.streamFormat, 'mp4');
  assert.equal(pad.data.url, '/api/stream/movie/2');
  // Captions for the Roku: WebVTT addresses with three-letter languages, opened with the media key
  assert.deepEqual(pad.data.subtitles.map((t) => [t.url, t.language, t.label]), [['/api/play/movie/2/subs/x0.vtt', 'eng', 'English'], ['/api/play/movie/2/subs/x1.vtt', 'spa', 'Spanish · Forced']]);
  const vtt = await call(`/api/play/movie/2/subs/x0.vtt?k=${personal.mediaKey}`, { raw: true });
  assert.equal(vtt.status, 200);
  assert.match(await vtt.text(), /^WEBVTT/);
  assert.equal((await call('/api/play/movie/2/subs/x0.vtt?k=nope')).status, 401);
  // Picture subtitles come in a list of their own, so an older Roku app doesn't take them for text
  assert.deepEqual(pad.data.pictures, []);
  const bear = (await tvGet(`/api/tv/play/episode/302?${ROKU}`, personal.token)).data;
  assert.deepEqual(bear.subtitles, []);
  assert.deepEqual(bear.pictures.map((t) => [t.url, t.language, t.forced]), [['/api/tv/subs/episode/302/e0', 'eng', false], ['/api/tv/subs/episode/302/e1', 'spa', true]]);
  let pics;
  for (let i = 0; i < 100; i++) { pics = (await tvGet(`${bear.pictures[0].url}?at=3`, personal.token)).data; if (pics.cues.length) break; await new Promise((r) => setTimeout(r, 50)); }
  const png = await call(`${bear.pictures[0].base}${pics.cues[0].pics[0][4]}&k=${personal.mediaKey}`, { raw: true });
  assert.equal(png.status, 200);
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.equal((await call(bear.pictures[0].url)).status, 401);
  // Fast-forward previews: offered once they're made (the first play starts them)
  let previews = pad.data.previews;
  for (let i = 0; i < 100 && !previews; i++) {
    await new Promise((r) => setTimeout(r, 200));
    previews = (await tvGet(`/api/tv/play/movie/2?${ROKU}`, personal.token)).data.previews;
  }
  assert.equal(previews, '/api/play/movie/2/bif');
  // Roku app 0.103.8 to 0.103.10 asks for them while it plays, and setting them then stopped the video: a 404 ends the asking
  assert.equal((await tvGet('/api/tv/previews/movie/2', personal.token)).status, 404);
  // The next episode gets its own while this one plays
  const ep = (await tvGet(`/api/tv/play/episode/403?${ROKU}`, personal.token)).data;
  assert.equal(ep.next.id, 404);
  const bif = await import('../src/bif.js');
  const library = await import('../src/library.js');
  const nextFile = await library.fileFor('episode', 404);
  for (let i = 0; i < 100 && !bif.making(nextFile); i++) await new Promise((r) => setTimeout(r, 10));
  await bif.start(nextFile);
  assert.equal((await tvGet(`/api/tv/play/episode/404?${ROKU}`, personal.token)).data.previews, '/api/play/episode/404/bif');
  const b = await call(`${previews}?k=${personal.mediaKey}`, { raw: true });
  assert.equal(b.status, 200);
  assert.equal(Buffer.from(await b.arrayBuffer()).subarray(1, 4).toString(), 'BIF');
  const wicked = await tvGet(`/api/tv/play/movie/6?${ROKU}`, personal.token);
  assert.equal(wicked.data.mode, 'direct', 'Roku TVs play Dolby Digital Plus');
  assert.equal(wicked.data.streamFormat, 'mkv');
  const noDolby = await tvGet('/api/tv/play/movie/6?hevc=1&ac3=0&eac3=0', personal.token);
  assert.equal(noDolby.data.mode, 'hls');
  const old = await tvGet(`/api/tv/play/movie/5?${ROKU}`, personal.token);
  assert.equal(old.data.mode, 'hls');
  assert.match(old.data.url, /^\/api\/play\/movie\/5\/hls\/index\.m3u8\?/);

  // The TV's token only opens the TV API, not the web app's
  assert.equal((await tvGet('/api/people', personal.token)).status, 401);
  assert.equal((await tvGet('/api/settings/services', personal.token)).status, 401);
});

test('YouTube trailers on a Roku: the server fetches one once, then the TV plays it like any file', { skip }, async () => {
  assert.equal((await tvGet('/api/tv/trailer/fetch/bad!', personal.token)).status, 404);
  assert.equal((await tvGet('/api/tv/play/yt/trailShrnk22', personal.token)).status, 409, 'not before it has been fetched');
  const first = await tvGet('/api/tv/trailer/fetch/trailShrnk22', personal.token);
  assert.equal(first.data.state, 'fetching');
  let st = first.data;
  for (let i = 0; i < 50 && st.state === 'fetching'; i++) {
    await new Promise((r) => setTimeout(r, 100));
    st = (await tvGet('/api/tv/trailer/fetch/trailShrnk22', personal.token)).data;
  }
  assert.equal(st.state, 'ready');
  const plan = await tvGet('/api/tv/play/yt/trailShrnk22', personal.token);
  assert.deepEqual([plan.data.mode, plan.data.url, plan.data.streamFormat], ['direct', '/api/stream/yt/trailShrnk22', 'mp4']);
  const vid = await call(`/api/stream/yt/trailShrnk22?k=${personal.mediaKey}`, { raw: true, headers: { Range: 'bytes=0-99' } });
  assert.equal(vid.status, 206);
  assert.equal((await call('/api/stream/yt/trailShrnk22', { raw: true })).status, 401, 'needs the media key');
  assert.equal((await call(`/api/stream/yt/notFetched1?k=${personal.mediaKey}`, { raw: true })).status, 404);
  // YouTube took it down: said in plain words, so the TV can offer the QR code instead
  let gone = (await tvGet('/api/tv/trailer/fetch/goneVideo01', personal.token)).data;
  for (let i = 0; i < 50 && gone.state === 'fetching'; i++) {
    await new Promise((r) => setTimeout(r, 100));
    gone = (await tvGet('/api/tv/trailer/fetch/goneVideo01', personal.token)).data;
  }
  assert.equal(gone.state, 'failed');
  assert.match(gone.why, /isn't available anymore/);
  // yt-dlp gets this server's Node as its JavaScript runtime (YouTube needs one), and Settings shows yt-dlp's own words
  const runs = readFileSync(process.env.SB_FAKE_YT_ARGS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a.some((x) => /youtube\.com/.test(x)));
  assert.ok(runs.length && runs.every((a) => a[a.indexOf('--js-runtimes') + 1] === `node:${process.execPath}`), 'every fetch passes --js-runtimes node');
  assert.ok(runs.every((a) => !a.includes('--ffmpeg-location')), 'a bare "ffmpeg" is left for yt-dlp to find on PATH (as a location it means "no ffmpeg")');
  let st2 = (await call('/api/settings/trailers', { cookie: adminCookie })).data.youtube;
  assert.equal(st2.lastFail.id, 'goneVideo01');
  assert.match(st2.lastFail.detail, /Video unavailable/);
  assert.ok(st2.lastOk && st2.lastOk.id === 'trailShrnk22');
  assert.equal(st2.cookies, false);
  // Cookies, when the admin adds them, go to yt-dlp; the bot check is named as such
  writeFileSync(join(process.env.SB_CONFIG_DIR, 'youtube-cookies.txt'), '# Netscape HTTP Cookie File\n');
  const t1 = (await call('/api/settings/trailers/test', { method: 'POST', body: {}, cookie: adminCookie })).data;
  assert.deepEqual([t1.ok, t1.version, t1.format], [true, '2026.12.12', '137+140 1080p']);
  assert.ok(t1.mb >= 0 && !readdirSync(join(process.env.SB_CONFIG_DIR, 'cache', 'trailers')).some((f) => f.startsWith('test.')), 'the test download is thrown away');
  const last = JSON.parse(readFileSync(process.env.SB_FAKE_YT_ARGS, 'utf8').trim().split('\n').pop());
  assert.ok(last.includes('--cookies'), 'cookies passed');
  const t2 = (await call('/api/settings/trailers/test', { method: 'POST', body: { video: 'botCheck001' }, cookie: adminCookie })).data;
  assert.equal(t2.ok, false);
  assert.match(t2.why, /prove it isn't a bot/);
  assert.match(t2.detail, /^ERROR: \[youtube\] botCheck001: Sign in to confirm/);
  assert.doesNotMatch(t2.detail, /https:/, 'help links left out');
  assert.equal((await call('/api/settings/trailers/test', { method: 'POST', body: {}, cookie: momCookie })).status, 403);
  rmSync(join(process.env.SB_CONFIG_DIR, 'youtube-cookies.txt'));
  // The admin can turn fetching off
  assert.equal((await call('/api/settings/trailers', { method: 'POST', body: { fetch: false }, cookie: adminCookie })).data.fetch, false);
  assert.equal((await tvGet('/api/tv/trailer/fetch/another0001', personal.token)).data.state, 'failed');
  await call('/api/settings/trailers', { method: 'POST', body: { fetch: true }, cookie: adminCookie });
});

test('the blurred strip behind the Roku menu: made from the picture sites only, once per picture, for a linked TV', async () => {
  const src = 'https://image.tmdb.org/t/p/w1280/backdrop.jpg';
  const at = (s, w, k = personal.mediaKey) => call(`/api/tv/glass.png?src=${encodeURIComponent(s)}&w=${w}&k=${k}`, { raw: true });
  const picture = execFileSync(process.env.SB_FFMPEG || 'ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=300x169', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1']);
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = (u, o) => {
    if (!String(u).startsWith('https://')) return real(u, o);
    asked.push(String(u));
    return Promise.resolve(new Response(picture, { headers: { 'content-type': 'image/jpeg' } }));
  };
  try {
    for (const [w, wide] of [[104, 26], [404, 101]]) {
      const r = await at(src, w);
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'image/png');
      const png = Buffer.from(await r.arrayBuffer());
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [wide, 256]);
    }
    assert.deepEqual(asked, ['https://image.tmdb.org/t/p/w300/backdrop.jpg'], 'the small copy, fetched once for both');
    for (const bad of ['http://image.tmdb.org/t/p/w300/a.jpg', 'https://image.tmdb.org.evil.example/a.jpg', 'https://192.168.1.10/a.jpg', 'https://image.tmdb.org:8443/a.jpg', '/api/img/radarr', '']) {
      assert.equal((await at(bad, 104)).status, 400, bad);
    }
    assert.equal((await at(src, 9999)).status, 400);
    assert.equal((await at(src, 104, 'nope')).status, 401);
    assert.equal(asked.length, 1);
  } finally { globalThis.fetch = real; }
});

test('Home previews: a trailer already on the server plays behind Home; nothing gets downloaded for one', { skip }, async () => {
  const pad = (await tvGet(`/api/tv/preview/movie/2?${ROKU}`, personal.token)).data;
  assert.match(pad.url, /^\/api\/stream\/extra\/m2-[0-9a-f]{12}$/);
  assert.equal(pad.streamFormat, 'mp4');
  const before = mocks.state.trailarr.downloads.length;
  const wicked = (await tvGet(`/api/tv/preview/movie/6?${ROKU}`, personal.token)).data;
  assert.deepEqual(wicked, { none: true }, 'no trailer file and no kept YouTube one');
  assert.equal(mocks.state.trailarr.downloads.length, before, 'Trailarr was not asked');
  assert.equal((await tvGet(`/api/tv/preview/movie/999?${ROKU}`, personal.token)).data.none, true);
  const tvPost = (path, body) => call(path, { method: 'POST', headers: { Authorization: `Bearer ${personal.token}` }, body });
  await tvPost('/api/tv/play', { previews: false });
  assert.deepEqual((await tvGet(`/api/tv/preview/movie/2?${ROKU}`, personal.token)).data, { none: true }, 'turned off in Settings');
  await tvPost('/api/tv/play', { previews: true });
});

test('Trailarr: a show with no trailer asks Trailarr once, then the TV plays the file it saved', { skip }, async () => {
  const before = (await tvGet('/api/tv/show/10/extras', personal.token)).data;
  assert.equal(before.trailarr, false, 'not connected yet');
  assert.equal((await tvGet('/api/tv/trailer/get/show/10', personal.token)).data.state, 'failed');
  const bad = await call('/api/settings/services/trailarr/save', { method: 'POST', body: { url: mocks.urls.trailarr, key: 'wrong' }, cookie: adminCookie });
  assert.notEqual(bad.status, 200, 'a wrong key is refused');
  const ok = await call('/api/settings/services/trailarr/save', { method: 'POST', body: { url: mocks.urls.trailarr, key: KEYS.trailarr }, cookie: adminCookie });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await tvGet('/api/tv/show/10/extras', personal.token)).data.trailarr, true);
  const first = (await tvGet('/api/tv/trailer/get/show/10?yt=bearTrailer1', personal.token)).data;
  assert.equal(first.state, 'fetching');
  assert.deepEqual(mocks.state.trailarr.downloads.map((d) => [d.id, d.profile, d.yt]), [[2, 3, 'bearTrailer1']], 'the shows profile turned on, with the trailer people see on the web');
  let st = first;
  for (let i = 0; i < 40 && st.state === 'fetching'; i++) {
    await new Promise((r) => setTimeout(r, 250));
    st = (await tvGet('/api/tv/trailer/get/show/10', personal.token)).data;
  }
  assert.equal(st.state, 'ready');
  assert.match(st.extra, /^s10-[0-9a-f]{12}$/);
  assert.equal(mocks.state.trailarr.downloads.length, 0);
  const plan = await tvGet(`/api/tv/play/extra/${st.extra}?${ROKU}`, personal.token);
  assert.equal(plan.status, 200);
  // Paddington already has its trailer file, so Trailarr isn't asked
  const pad = (await tvGet('/api/tv/trailer/get/movie/2', personal.token)).data;
  assert.equal(pad.state, 'ready');
  // The dashboard card, and an admin asking from the web
  const card = await call('/api/lab/trailarr', { cookie: adminCookie });
  assert.equal(card.status, 200);
  assert.match(JSON.stringify(card.data), /830 of 1020 have one/);
  assert.match(JSON.stringify(card.data), /not a bot/);
  const got = await call('/api/trailarr/get/movie/6', { method: 'POST', body: { youtube: 'wickedTrl01' }, cookie: adminCookie });
  assert.equal(got.status, 200);
  assert.match(got.data.message, /Wicked/);
  assert.equal((await call('/api/trailarr/get/movie/6', { method: 'POST', body: {}, cookie: momCookie })).status, 403, 'admins only');
  assert.equal((await call('/api/trailarr/get/movie/999', { method: 'POST', body: {}, cookie: adminCookie })).status, 404);
  await call('/api/settings/services/trailarr/remove', { method: 'POST', body: {}, cookie: adminCookie });
});

test('pictures and video open with the media key, and nothing else does', { skip }, async () => {
  const ok = await call(`/api/stream/movie/2?k=${personal.mediaKey}`, { raw: true, headers: { Range: 'bytes=0-99' } });
  assert.equal(ok.status, 206);
  assert.equal((await call('/api/stream/movie/2', { raw: true })).status, 401);
  assert.equal((await call('/api/stream/movie/2?k=nope', { raw: true })).status, 401);
  assert.equal((await call(`/api/list?k=${personal.mediaKey}`)).status, 401, 'the media key is only for media');
  assert.equal((await call(`/api/tv/home?k=${personal.mediaKey}`)).status, 401);
});

test('HLS: the whole file in 6-second parts, made on demand, and seeking far restarts at the right time', { skip }, async () => {
  const list = await call(`/api/play/movie/5/hls/index.m3u8?k=${personal.mediaKey}&audio=0&height=480`, { raw: true });
  assert.equal(list.status, 200);
  assert.equal(list.headers.get('content-type'), 'application/vnd.apple.mpegurl');
  const text = await list.text();
  const parts = text.split('\n').filter((l) => /^\d+\.ts\?/.test(l));
  assert.equal(parts.length, 4, '20 seconds → 6 + 6 + 6 + 2');
  assert.match(parts[0], new RegExp(`^0\\.ts\\?k=${personal.mediaKey}&audio=0&height=480$`));
  assert.match(text, /#EXTINF:2\.0\d\d,/);
  assert.match(text, /#EXT-X-ENDLIST/);

  const seg0 = await call(`/api/play/movie/5/hls/${parts[0]}`, { raw: true });
  assert.equal(seg0.status, 200);
  assert.equal(seg0.headers.get('content-type'), 'video/mp2t');
  const p0 = probe(Buffer.from(await seg0.arrayBuffer()));
  assert.equal(p0.streams.find((s) => s.codec_type === 'video').codec_name, 'h264');
  assert.equal(p0.streams.find((s) => s.codec_type === 'audio').codec_name, 'aac');
  assert.ok(Math.abs(Number(p0.format.duration) - 6) < 0.6, `part 0 is ~6 s (got ${p0.format.duration})`);

  const seg3 = await call(`/api/play/movie/5/hls/${parts[3]}`, { raw: true });
  assert.equal(seg3.status, 200);
  const p3 = probe(Buffer.from(await seg3.arrayBuffer()));
  assert.ok(Math.abs(Number(p3.format.start_time) - 18) < 2, `part 3 starts near 0:18 (got ${p3.format.start_time})`);
  assert.equal((await call(`/api/play/movie/5/hls/9.ts?k=${personal.mediaKey}`, { raw: true })).status, 404);
});

test('a shared TV shows everyone\'s profiles and acts as whoever is picked', { skip }, async () => {
  const start = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Basement TV' } });
  await call('/api/tvs/link', { method: 'POST', body: { code: start.data.code, shared: true }, cookie: adminCookie });
  const t = (await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: start.data.pairId, poll: start.data.poll } })).data;
  assert.equal(t.shared, true);
  const me = await tvGet('/api/tv/me', t.token);
  assert.equal(me.data.user, null);
  assert.deepEqual(me.data.profiles.map((x) => x.name).sort(), ['Mom', 'tanner']);
  assert.equal((await tvGet('/api/tv/home', t.token)).status, 409, 'pick a profile first');
  const asMom = await tvGet('/api/tv/me', t.token, momId);
  assert.equal(asMom.data.user.name, 'Mom');
  await call('/api/tv/progress', { method: 'POST', body: { key: 'movie:2', pos: 900, dur: 6360 }, headers: { Authorization: `Bearer ${t.token}`, 'X-SignalBox-Profile': String(momId) } });
  const momWeb = await call('/api/continue', { cookie: momCookie });
  assert.ok(momWeb.data.watching.items.some((x) => x.kind === 'movie' && x.id === 2), 'progress from the TV shows up for Mom on the web');
  assert.equal((await call(`/api/stream/movie/2?k=${t.mediaKey}`, { raw: true })).status, 401, 'shared TV media needs a profile');
  assert.equal((await call(`/api/stream/movie/2?k=${t.mediaKey}&p=${momId}`, { raw: true, headers: { Range: 'bytes=0-9' } })).status, 206);

  // Anyone can pick any profile here, so names can't be changed on it
  assert.equal((await tvGet('/api/tv/me', t.token, momId)).data.user.rename, false);
  assert.equal((await call('/api/tv/name', { method: 'POST', headers: { Authorization: `Bearer ${t.token}`, 'X-SignalBox-Profile': String(momId) }, body: { name: 'Oops' } })).status, 403);
  // A PIN on Mom's profile: picking it on a shared TV needs the PIN, and the key it gives works only on this TV
  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '12a4' }, cookie: momCookie })).status, 400);
  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '2468' }, cookie: momCookie })).status, 200);
  assert.equal((await tvGet('/api/tv/me', t.token, momId)).data.user, null, 'her id alone no longer picks her');
  assert.equal((await tvGet('/api/tv/me', t.token)).data.profiles.find((x) => x.id === momId).pin, true);
  const tvPost = (path, body) => call(path, { method: 'POST', body, headers: { Authorization: `Bearer ${t.token}` } });
  assert.equal((await tvPost('/api/tv/profile', { id: momId, pin: '1111' })).status, 403);
  const unlocked = await tvPost('/api/tv/profile', { id: String(momId), pin: '2468' });
  assert.equal(unlocked.status, 200);
  assert.match(unlocked.data.profile, new RegExp(`^${momId}\\.`));
  assert.equal((await tvGet('/api/tv/me', t.token, unlocked.data.profile)).data.user.name, 'Mom');
  assert.equal((await call(`/api/stream/movie/2?k=${t.mediaKey}&p=${encodeURIComponent(unlocked.data.profile)}`, { raw: true, headers: { Range: 'bytes=0-9' } })).status, 206);
  assert.equal((await call(`/api/stream/movie/2?k=${t.mediaKey}&p=${momId}`, { raw: true })).status, 401);
  // Changing it needs her password; then the TV has to ask again
  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '1357', password: 'nope' }, cookie: momCookie })).status, 403);
  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '1357', password: 'mom-password-1' }, cookie: momCookie })).status, 200);
  assert.equal((await tvGet('/api/tv/me', t.token, unlocked.data.profile)).data.user, null);
  // Too many wrong PINs lock the TV out for a while
  for (let i = 0; i < 5; i++) await tvPost('/api/tv/profile', { id: momId, pin: '0000' });
  assert.equal((await tvPost('/api/tv/profile', { id: momId, pin: '1357' })).status, 429);
  // An admin can take a forgotten PIN off
  assert.equal((await call(`/api/people/${momId}`, { method: 'POST', body: { pin: '' }, cookie: adminCookie })).status, 200);
  assert.equal((await tvGet('/api/tv/me', t.token, momId)).data.user.name, 'Mom');

  // Removing a TV cuts it off straight away
  const tvs = await call('/api/tvs', { cookie: adminCookie });
  assert.equal(tvs.data.tvs.length, 2, 'admins see every TV');
  const basement = tvs.data.tvs.find((x) => x.name === 'Basement TV');
  // Renaming: owner or admin, and the TV hears the new name
  assert.equal((await call(`/api/tvs/${basement.id}/rename`, { method: 'POST', body: { name: 'Hacked' }, cookie: momCookie })).status, 404, 'members can only rename their own');
  assert.equal((await call(`/api/tvs/${basement.id}/rename`, { method: 'POST', body: { name: '   ' }, cookie: adminCookie })).status, 400);
  const rn = await call(`/api/tvs/${basement.id}/rename`, { method: 'POST', body: { name: '  Rec   room TV ' }, cookie: adminCookie });
  assert.equal(rn.data.tv.name, 'Rec room TV');
  assert.equal((await tvGet('/api/tv/me', t.token, momId)).data.tv.name, 'Rec room TV');
  assert.equal((await call(`/api/tvs/${basement.id}/remove`, { method: 'POST', cookie: momCookie })).status, 404, 'members can only remove their own');
  assert.equal((await call(`/api/tvs/${basement.id}/remove`, { method: 'POST', cookie: adminCookie })).status, 200);
  assert.equal((await tvGet('/api/tv/me', t.token, momId)).status, 401);

  // A TV can unlink itself
  const s2 = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Bedroom TV' } });
  await call('/api/tvs/link', { method: 'POST', body: { code: s2.data.code }, cookie: momCookie });
  const t2 = (await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: s2.data.pairId, poll: s2.data.poll } })).data;
  assert.equal((await call('/api/tv/unlink', { method: 'POST', headers: { Authorization: `Bearer ${t2.token}` } })).status, 200);
  assert.equal((await tvGet('/api/tv/me', t2.token)).status, 401);
  assert.ok(!(await call('/api/tvs', { cookie: momCookie })).data.tvs.some((x) => x.name === 'Bedroom TV'));
  assert.equal((await call(`/api/stream/movie/2?k=${t.mediaKey}&p=${momId}`, { raw: true })).status, 401);
});

test('on a shared TV: profiles in the order set on the web, and adding one', async () => {
  const link = async (shared) => {
    const start = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Loft TV' } });
    await call('/api/tvs/link', { method: 'POST', body: { code: start.data.code, shared }, cookie: adminCookie });
    return (await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: start.data.pairId, poll: start.data.poll } })).data.token;
  };
  const tok = await link(true), other = await link(true), own = await link(false);
  const post = (path, body, t = tok) => call(path, { method: 'POST', body, headers: { Authorization: `Bearer ${t}` } });
  const names = async (t = tok) => (await tvGet('/api/tv/me', t)).data.profiles.map((x) => x.name);
  const gone = [];
  assert.deepEqual(await names(), ['tanner', 'Mom']);
  const adminId = (await tvGet('/api/tv/me', tok)).data.profiles[0].id;

  // An admin sets it, and it's the same on every shared TV. Unknown and repeated ids don't matter, and whoever isn't named comes after
  const order = (ids, cookie = adminCookie) => call('/api/people/order', { method: 'POST', body: { order: ids }, cookie });
  assert.deepEqual((await order([momId, momId, 9999])).data.order, [momId, adminId]);
  assert.deepEqual((await call('/api/people', { cookie: adminCookie })).data.order, [momId, adminId]);
  assert.deepEqual(await names(other), ['Mom', 'tanner']);
  assert.deepEqual(await names(), ['Mom', 'tanner']);
  assert.equal((await order('x')).status, 400);
  assert.equal((await order([adminId, momId], momCookie)).status, 403);
  assert.equal((await post('/api/tv/profiles/order', { order: [adminId, momId] })).status, 404, 'not from a TV');
  assert.equal((await post('/api/tv/profiles/add', { name: 'Eve' }, own)).status, 400);

  // Nobody guards the admin's profile, so adding doesn't either. A Roku sends the field names in small letters
  assert.equal((await tvGet('/api/tv/me', tok)).data.addPin, false);
  const zoe = await post('/api/tv/profiles/add', { name: ' Zoë  Ann ', limit: 'kids', role: 'admin', autoapprove: true });
  assert.equal(zoe.status, 200);
  gone.push(zoe.data.id);
  assert.deepEqual(zoe.data.profiles.map((x) => x.name), ['Mom', 'tanner', 'Zoë Ann'], 'new ones come last');
  const person = async (id) => (await call('/api/people', { cookie: adminCookie })).data.people.find((x) => x.id === id);
  const p = await person(zoe.data.id);
  assert.deepEqual([p.username, p.role, p.limit, p.autoApprove, p.noPassword], ['zoe-ann', 'member', 'kids', { movie: false, show: false }, true]);
  const me = await tvGet('/api/tv/me', tok, zoe.data.id);
  assert.deepEqual([me.data.user.name, me.data.welcome, me.data.pickAvatar], ['Zoë Ann', true, true], 'her first-time questions come next');
  for (const [name, status] of [['', 400], ['\u200b', 400], ['x'.repeat(41), 400], ['zoë ann', 409], ['MOM', 409]]) assert.equal((await post('/api/tv/profiles/add', { name })).status, status, name);
  assert.equal((await post('/api/tv/profiles/add', { name: 'Eve', limit: 'grownups' })).status, 400);
  const jp = await post('/api/tv/profiles/add', { name: '美咲' });
  const jp2 = await post('/api/tv/profiles/add', { name: '健' });
  gone.push(jp.data.id, jp2.data.id);
  assert.deepEqual([(await person(jp.data.id)).username, (await person(jp2.data.id)).username], ['profile', 'profile-2']);

  // No password: nobody signs in as her, and she isn't matched to a Plex or Jellyfin account called the same
  for (const password of ['', undefined, 'zoe-ann']) assert.equal((await call('/api/login', { method: 'POST', body: { username: 'zoe-ann', password } })).status, 401);
  const auth = await import('../src/auth.js');
  assert.deepEqual(auth.matchNames({ id: zoe.data.id }), []);
  assert.equal((await call(`/api/people/${zoe.data.id}`, { method: 'POST', body: { role: 'admin' }, cookie: adminCookie })).status, 400, 'an admin has to be able to sign in');
  assert.equal((await call(`/api/people/${zoe.data.id}`, { method: 'POST', body: { password: 'zoe-password-1' }, cookie: adminCookie })).status, 200);
  assert.equal((await call('/api/login', { method: 'POST', body: { username: 'zoe-ann', password: 'zoe-password-1' } })).status, 200);
  assert.deepEqual(auth.matchNames({ id: zoe.data.id }), ['zoe-ann', 'zoë ann']);

  // With a PIN on every admin's profile, adding takes one of those
  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '2468' }, cookie: adminCookie })).status, 200);
  assert.equal((await tvGet('/api/tv/me', tok)).data.addPin, true);
  assert.equal((await post('/api/tv/profiles/add', { name: 'Eve' })).status, 403);
  assert.equal((await post('/api/tv/profiles/add', { name: 'Eve', pin: '1111' })).status, 403);
  const eve = await post('/api/tv/profiles/add', { name: 'Eve', pin: '2468' });
  assert.equal(eve.status, 200);
  gone.push(eve.data.id);
  const tries = await Promise.all(Array.from({ length: 8 }, () => post('/api/tv/profiles/add', { name: 'Mallory', pin: '0000' })));
  assert.equal(tries.filter((x) => x.status === 403).length, 5, 'five wrong ones, even all at once');
  assert.equal((await post('/api/tv/profiles/add', { name: 'Mallory', pin: '2468' })).status, 429);

  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '', password: 'correct-horse-battery' }, cookie: adminCookie })).status, 200);
  for (const id of gone) await call(`/api/people/${id}/remove`, { method: 'POST', body: {}, cookie: adminCookie });
  await order([adminId, momId]);
  for (const t of (await call('/api/tvs', { cookie: adminCookie })).data.tvs.filter((x) => x.name === 'Loft TV')) await call(`/api/tvs/${t.id}/remove`, { method: 'POST', body: {}, cookie: adminCookie });
  assert.deepEqual(await names(tok).catch(() => 'unlinked'), 'unlinked');
});

test('Downloads on the TV: an admin\'s own TV only, with pause and resume', { skip }, async () => {
  const link = async (name, cookie, shared = false) => {
    const st = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: name } });
    await call('/api/tvs/link', { method: 'POST', body: { code: st.data.code, shared }, cookie });
    return (await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: st.data.pairId, poll: st.data.poll } })).data;
  };
  const mine = await link('Office TV', adminCookie);
  assert.equal((await tvGet('/api/tv/me', mine.token)).data.downloads, true);
  assert.equal((await tvGet('/api/tv/downloads', mine.token)).data.configured, false, 'nothing connected yet');
  assert.equal((await call('/api/settings/services/sabnzbd/save', { method: 'POST', body: { url: mocks.urls.sabnzbd, key: KEYS.sabnzbd }, cookie: adminCookie })).status, 200);
  const d = await tvGet('/api/tv/downloads', mine.token);
  assert.equal(d.status, 200);
  assert.ok(d.data.items.length > 0);
  for (const x of d.data.items) {
    assert.deepEqual(Object.keys(x).sort(), ['by', 'can', 'client', 'id', 'label', 'leftBytes', 'pct', 'secondsLeft', 'speedBps', 'state', 'title']);
    assert.ok(['downloading', 'queued', 'waiting', 'stuck'].includes(x.state));
  }
  assert.equal(d.data.clients[0].name, 'SABnzbd');
  const p = await call('/api/tv/downloads/pause', { method: 'POST', headers: { Authorization: `Bearer ${mine.token}` } });
  assert.equal(p.status, 200);
  assert.equal(p.data.paused, true);
  assert.ok(Array.isArray(p.data.items), 'gives back the new list');
  assert.equal((await call('/api/tv/downloads/resume', { method: 'POST', headers: { Authorization: `Bearer ${mine.token}` } })).data.paused, false);

  // One at a time, from the remote
  const one = (body, token = mine.token) => call('/api/tv/downloads/item', { method: 'POST', body, headers: { Authorization: `Bearer ${token}` } });
  const first = d.data.items[0];
  assert.ok(first.can.includes('remove') && first.can.includes('pause'));
  const gone = await one({ id: first.id, act: 'remove' });
  assert.equal(gone.status, 200);
  assert.equal(gone.data.items.some((x) => x.id === first.id), false, 'the new list comes back without it');
  assert.equal((await one({ id: first.id, act: 'remove' })).status, 409);
  mocks.state.sabGone.clear();

  // Not for members, and not on a shared TV, even with the admin's profile picked
  const momTv = await link('Kitchen TV', momCookie);
  assert.equal((await tvGet('/api/tv/me', momTv.token)).data.downloads, false);
  assert.equal((await tvGet('/api/tv/downloads', momTv.token)).status, 403);
  assert.equal((await one({ id: first.id, act: 'remove' }, momTv.token)).status, 403);
  assert.equal((await call('/api/tv/downloads/pause', { method: 'POST', headers: { Authorization: `Bearer ${momTv.token}` } })).status, 403);
  const shared = await link('Family TV', adminCookie, true);
  const adminId = (await tvGet('/api/tv/me', shared.token)).data.profiles.find((x) => x.name === 'tanner').id;
  assert.equal((await tvGet('/api/tv/me', shared.token, adminId)).data.downloads, false);
  assert.equal((await tvGet('/api/tv/downloads', shared.token, adminId)).status, 403);
  // Alerts: a toast on the admin's own TV, never on a member's or a shared one
  mocks.state.disk = { free: 50e9, total: 8e12 };
  try {
    const alerts = await import('../src/alerts.js');
    alerts.reset();
    await alerts.current();
    const a = (await tvGet('/api/tv/home', mine.token)).data.alerts;
    assert.deepEqual(a.map((x) => x.key).sort(), ['disk:/data/movies', 'disk:/data/tv']);
    assert.deepEqual(Object.keys(a[0]).sort(), ['detail', 'key', 'title']);
    assert.deepEqual((await tvGet('/api/tv/home', momTv.token)).data.alerts, []);
    assert.deepEqual((await tvGet('/api/tv/home', shared.token, adminId)).data.alerts, []);
  } finally { delete mocks.state.disk; }
  await call('/api/settings/services/sabnzbd/remove', { method: 'POST', cookie: adminCookie });
});

test('Find releases on the TV: an admin\'s own TV searches, filters and grabs; nobody else can', { skip }, async () => {
  const link = async (name, cookie, shared = false) => {
    const st = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: name } });
    await call('/api/tvs/link', { method: 'POST', body: { code: st.data.code, shared }, cookie });
    return (await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: st.data.pairId, poll: st.data.poll } })).data;
  };
  const tvPost = (path, body, token, profile) => call(path, { method: 'POST', body, headers: { Authorization: `Bearer ${token}`, ...(profile ? { 'X-SignalBox-Profile': String(profile) } : {}) } });
  const mine = await link('Den TV 2', adminCookie);
  assert.equal((await tvGet('/api/tv/me', mine.token)).data.releases, true);
  // Members and shared TVs: no button, and the server says no without asking Sonarr anything
  const momTv = await link('Mom TV 2', momCookie);
  const shared = await link('Family TV 2', adminCookie, true);
  const adminId = (await tvGet('/api/tv/me', shared.token)).data.profiles.find((x) => x.name === 'tanner').id;
  assert.equal((await tvGet('/api/tv/me', momTv.token)).data.releases, false);
  assert.equal((await tvGet('/api/tv/me', shared.token, adminId)).data.releases, false);
  assert.match((await tvGet('/api/tv/me', shared.token, adminId)).data.releasesWhy, /needs a PIN/, 'the TV can say why');
  assert.equal((await tvGet('/api/tv/me', mine.token)).data.releasesWhy, null);
  assert.equal((await tvGet('/api/tv/me', momTv.token)).data.releasesWhy, null, 'members never hear about it');
  const before = mocks.state.calls.filter((c) => c.includes('/release')).length;
  assert.equal((await tvPost('/api/tv/releases/search', { kind: 'season', id: 10, season: 4 }, momTv.token)).status, 403);
  assert.equal((await tvPost('/api/tv/releases/search', { kind: 'season', id: 10, season: 4 }, shared.token, adminId)).status, 403);
  assert.equal((await tvPost('/api/tv/releases/grab', { job: 'x', guid: 'y', indexerId: 1 }, momTv.token)).status, 403);
  assert.equal((await tvPost('/api/tv/list/pick', { type: 'show', extId: 403245 }, momTv.token)).status, 403);
  assert.equal(mocks.state.calls.filter((c) => c.includes('/release')).length, before);
  // The admin can allow it on Shared TVs without a PIN (Settings > TVs); members still never get it
  const call2 = (path, opts) => call(path, { ...opts, cookie: adminCookie });
  assert.equal((await call('/api/tvs/releases-pin', { method: 'POST', body: { noPin: true }, cookie: momCookie })).status, 403);
  assert.equal((await call2('/api/tvs/releases-pin', { method: 'POST', body: { noPin: true } })).data.releasesNoPin, true);
  assert.equal((await call2('/api/tvs')).data.releasesNoPin, true);
  assert.equal((await tvGet('/api/tv/me', shared.token, adminId)).data.releases, true);
  assert.equal((await tvGet('/api/tv/me', shared.token, adminId)).data.downloads, false, 'Downloads stays off Shared TVs');
  assert.equal((await tvGet('/api/tv/me', momTv.token)).data.releases, false);
  await call2('/api/tvs/releases-pin', { method: 'POST', body: { noPin: false } });
  assert.equal((await tvGet('/api/tv/me', shared.token, adminId)).data.releases, false);

  // A season: opens on the packs, every row already in words
  const start = await tvPost('/api/tv/releases/search?eps=10', { kind: 'season', id: 10, season: 4, fresh: true }, mine.token);
  assert.equal(start.status, 200, JSON.stringify(start.data));
  let job = start.data;
  for (let i = 0; i < 40 && job.status === 'searching'; i++) {
    await new Promise((r) => setTimeout(r, 100));
    job = (await tvGet(`/api/tv/releases/job/${start.data.job}?eps=10`, mine.token)).data;
  }
  assert.equal(job.status, 'done');
  assert.equal(job.app, 'Sonarr');
  assert.equal(job.total, 5);
  assert.equal(job.mode, 'packs');
  assert.ok(job.rows.length > 0 && job.rows.every((r) => r.pack));
  assert.equal(job.packs, job.rows.length);
  const pack = job.rows.find((r) => /NZBGeek/.test(r.facts));
  assert.equal(pack.size, '14.6 GB');
  assert.match(pack.facts, /WEBDL-1080p  ·  Usenet  ·  NZBGeek  ·  /);
  assert.match(pack.why, /Season pack/);
  assert.equal(pack.perEp, '1.5 GB an episode');
  assert.doesNotMatch(pack.why, /an episode/);
  assert.deepEqual(Object.keys(pack).sort(), ['facts', 'grabbed', 'guid', 'indexerId', 'pack', 'perEp', 'rejected', 'size', 'title', 'why']);
  // Filters and sorting happen on the server, so both TV apps get the same thing
  const all = (await tvGet(`/api/tv/releases/job/${job.job}?mode=all&sort=size`, mine.token)).data;
  assert.equal(all.rows.length, 5);
  const ok = all.rows.filter((r) => !r.rejected);
  assert.ok(ok.every((r, i) => i === 0 || Number.parseFloat(r.size) * (/TB/.test(r.size) ? 1000 : /MB/.test(r.size) ? 0.001 : 1) >= Number.parseFloat(ok[i - 1].size) * (/TB/.test(ok[i - 1].size) ? 1000 : /MB/.test(ok[i - 1].size) ? 0.001 : 1)), 'smallest first');
  assert.equal(all.rows.at(-1).rejected, true, 'turned-down ones last');
  assert.match(all.rows.at(-1).why, /Sonarr turned it down: 480p is not wanted in profile/);
  assert.match((await tvGet(`/api/tv/releases/job/${job.job}?mode=packs`, mine.token)).data.rows.find((r) => r.rejected).why, /^Season pack  ·  Sonarr turned it down/);
  assert.equal((await tvGet(`/api/tv/releases/job/${job.job}?mode=all&hide=1`, mine.token)).data.rows.some((r) => r.rejected), false);
  assert.ok((await tvGet(`/api/tv/releases/job/${job.job}?mode=all&quality=1080`, mine.token)).data.rows.length < 5);
  const torrent = all.rows.find((r) => /Torrent/.test(r.facts));
  assert.match(torrent.facts, /120 seeders/);

  // Grab: goes to Sonarr, and the row says so afterwards
  const g = await tvPost('/api/tv/releases/grab', { job: job.job, guid: pack.guid, indexerid: pack.indexerId }, mine.token);
  assert.equal(g.status, 200, JSON.stringify(g.data));
  assert.match(g.data.message, /Sonarr sent it/);
  assert.equal(mocks.state.grabs.at(-1).guid, pack.guid);
  assert.equal((await tvGet(`/api/tv/releases/job/${job.job}?mode=all`, mine.token)).data.rows.find((r) => r.guid === pack.guid).grabbed, true);

  // Something not in the library yet: added without searching, and the TV gets the id to search for
  const added = await tvPost('/api/tv/list/pick', { type: 'show', extid: 403245 }, mine.token);
  assert.equal(added.status, 200, JSON.stringify(added.data));
  assert.equal(added.data.kind, 'show');
  assert.ok(Number.isInteger(added.data.id));
  const made = mocks.state.series.find((x) => x.tvdbId === 403245);
  assert.equal(made.addOptions.searchForMissingEpisodes, false, 'Sonarr doesn\'t search on its own');

  // A Shared TV: fine once the admin's profile has a PIN, because the TV only acts as them after it was typed
  assert.equal((await call('/api/me/pin', { method: 'POST', body: { pin: '8642' }, cookie: adminCookie })).status, 200);
  try {
    assert.equal((await tvGet('/api/tv/me', shared.token, adminId)).data.user, null, 'without the PIN it isn\'t them');
    const unlocked = (await call('/api/tv/profile', { method: 'POST', body: { id: adminId, pin: '8642' }, headers: { Authorization: `Bearer ${shared.token}` } })).data.profile;
    assert.equal((await tvGet('/api/tv/me', shared.token, unlocked)).data.releases, true);
    const s2 = await tvPost('/api/tv/releases/search', { kind: 'movie', id: 2 }, shared.token, unlocked);
    assert.equal(s2.status, 200, JSON.stringify(s2.data));
    assert.equal((await tvGet('/api/tv/me', shared.token, unlocked)).data.downloads, false, 'Downloads stays off Shared TVs');
  } finally {
    await call('/api/me/pin', { method: 'POST', body: { pin: '', password: 'correct-horse-battery' }, cookie: adminCookie });
  }
});

test('a real Roku sends its keys in lowercase ("pairid", "extid"), and that works too', { skip }, async () => {
  const start = await call('/api/tv/pair/start', { method: 'POST', body: { devicename: 'Den TV', model: 'Roku Ultra' } });
  const poll = { pairid: start.data.pairId, poll: start.data.poll };
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: poll })).data.status, 'waiting', 'not "expired"');
  const linked = await call('/api/tvs/link', { method: 'POST', body: { code: start.data.code }, cookie: momCookie });
  assert.equal(linked.data.tv.name, 'Den TV');
  const got = (await call('/api/tv/pair/poll', { method: 'POST', body: poll })).data;
  assert.equal(got.status, 'linked');
  const auth = { Authorization: `Bearer ${got.token}` };
  const added = await call('/api/tv/list', { method: 'POST', body: { type: 'movie', extid: 974576 }, headers: auth });
  assert.equal(added.status, 200, JSON.stringify(added.data));
  assert.equal((await call('/api/tv/progress', { method: 'POST', body: { key: 'movie:2', pos: 600, dur: 6360 }, headers: auth })).status, 200);
});

test('asking for a new code gives up the old one', { skip }, async () => {
  const a = (await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Hall TV' } })).data;
  const b = (await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Hall TV', pairid: a.pairId, poll: a.poll } })).data;
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: a.pairId, poll: a.poll } })).data.status, 'expired');
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: b.pairId, poll: b.poll } })).data.status, 'waiting');
  const c = (await call('/api/tv/pair/start', { method: 'POST', body: { pairId: b.pairId, poll: 'wrong' } })).data;
  assert.equal((await call('/api/tv/pair/poll', { method: 'POST', body: { pairId: b.pairId, poll: b.poll } })).data.status, 'waiting', 'only with its secret');
  assert.ok(c.code);
});

test('the TV pages get seasons, episode pictures, cast and an All view', { skip }, async () => {
  const t = personal.token;
  const show = (await tvGet('/api/tv/show/10', t)).data;
  assert.deepEqual(show.seasonInfo.map((x) => [x.number, x.episodes]), [[4, 3]]);
  assert.ok('still' in show.episodes[0]);
  const movie = (await tvGet('/api/tv/movie/2', t)).data;
  assert.ok(movie.cast.length > 3);
  assert.equal(movie.cast[0].role, 'Captain Reyes');
  const all = (await tvGet('/api/tv/library/all?limit=50', t)).data;
  assert.deepEqual([...new Set(all.items.map((x) => x.kind))].sort(), ['movie', 'show']);
  assert.equal(all.total, all.movies + all.shows);
});

test('scan to link: the TV gets a QR code for its own code only, and the phone sees which TV is waiting', { skip }, async () => {
  const start = await call('/api/tv/pair/start', { method: 'POST', body: { deviceName: 'Living Room TV', model: 'Roku Ultra' } });
  const { pairId, poll, code } = start.data;
  const q = (p, pl) => call(`/api/tv/pair/qr.png?${new URLSearchParams({ pairId: p, poll: pl })}`, { raw: true });
  const ok = await q(pairId, poll);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  const png = Buffer.from(await ok.arrayBuffer());
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(png.readUInt32BE(16) >= 200, 'big enough to scan');
  assert.equal((await q(pairId, 'wrong-secret')).status, 404, 'a wrong poll secret gets nothing');
  assert.equal((await q('nope', poll)).status, 404);

  // The phone, signed in, asks which TV has the code
  assert.equal((await call(`/api/tvs/pending?code=${code}`)).status, 401, 'signed in only');
  const w = await call(`/api/tvs/pending?code=${code.toLowerCase()}`, { cookie: momCookie });
  assert.equal(w.status, 200);
  assert.deepEqual([w.data.tv.name, w.data.tv.model, w.data.tv.code], ['Living Room TV', 'Roku Ultra', code]);
  assert.ok(w.data.tv.expiresIn > 500);
  assert.equal((await call('/api/tvs/pending?code=ZZZ-ZZZ', { cookie: momCookie })).status, 404);

  // Once linked, the QR and the lookup stop working
  await call('/api/tvs/link', { method: 'POST', body: { code }, cookie: momCookie });
  assert.equal((await call(`/api/tvs/pending?code=${code}`, { cookie: momCookie })).status, 404);
  assert.equal((await q(pairId, poll)).status, 404);
  const linked = await call('/api/tv/pair/poll', { method: 'POST', body: { pairId, poll } });
  assert.equal(linked.data.status, 'linked');
});

test('the QR encoder makes the same code a phone camera reads (checked once against a QR reader)', async () => {
  const { qrPng } = await import('../src/qr.js');
  const { createHash } = await import('node:crypto');
  const png = qrPng('http://example.test/link?code=ABC-123');
  assert.equal(createHash('sha256').update(png).digest('hex'), '3f221cf5e901942af618ef90e6a776bf0e2348c4ad57d3645cd0180689a2c572');
});

test('Play on TV: a Roku says where it is, and a phone can open a movie on it', { skip }, async () => {
  // A pretend Roku answering its External Control Protocol
  const { createServer: http } = await import('node:http');
  const seen = [];
  let answer = 200;
  const ecp = http((req, res) => { seen.push(`${req.method} ${req.url}`); res.writeHead(answer); res.end(); });
  await new Promise((r) => ecp.listen(0, '127.0.0.1', r));
  process.env.SB_ROKU_ECP = `http://127.0.0.1:${ecp.address().port}`;
  try {
    const hello = (body) => call('/api/tv/hello', { method: 'POST', body, headers: { Authorization: `Bearer ${personal.token}` } });
    assert.equal((await call('/api/cast/tvs', { cookie: momCookie })).data.tvs.length, 0, 'no TV has said where it is yet');
    assert.equal((await hello({ ip: '8.8.8.8', channel: 'dev' })).status, 400, 'only home-network addresses');
    assert.equal((await hello({ ip: '192.168.1.50', channel: 'x/../y' })).status, 400);
    assert.equal((await hello({ ip: '192.168.1.50', channel: 'dev' })).status, 200);

    const tvs = (await call('/api/cast/tvs', { cookie: momCookie })).data.tvs;
    assert.deepEqual(tvs.map((x) => x.name), ['Living Room TV']);
    const play = (body) => call(`/api/cast/tvs/${tvs[0].id}/play`, { method: 'POST', body, cookie: momCookie });
    const r = await play({ kind: 'movie', id: 2 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(seen, ['POST /launch/dev?contentId=2&mediaType=movie']);
    assert.equal((await play({ kind: 'extra', id: 2 })).status, 400);
    answer = 403;
    const no = await play({ kind: 'episode', id: 301 });
    assert.equal(no.status, 502);
    assert.match(no.data.error, /Control by mobile apps/);

    // An admin can send to any TV that said where it is
    const other = await login('tanner', 'correct-horse-battery');
    assert.ok((await call('/api/cast/tvs', { cookie: other })).data.tvs.length >= 1, 'admins see every TV');
  } finally {
    delete process.env.SB_ROKU_ECP;
    ecp.close();
  }
});

test('audiobooks on the TV: lists, one book to play, and the same place in it as on the web', { skip }, async () => {
  assert.equal((await tvGet('/api/tv/me', personal.token)).data.books, false);
  assert.equal((await call('/api/settings/services/audiobookshelf/save', { method: 'POST', body: { url: mocks.urls.audiobookshelf, key: KEYS.audiobookshelf }, cookie: adminCookie })).status, 200);
  assert.equal((await tvGet('/api/tv/me', personal.token)).data.books, true);

  // Started on the TV: on the TV's Home and Books, and in the web app
  const auth = { Authorization: `Bearer ${personal.token}` };
  assert.equal((await call('/api/tv/progress', { method: 'POST', body: { KEY: 'book:li_1', Pos: 21, dur: 60, done: false }, headers: auth })).status, 200);
  const home = (await tvGet('/api/tv/books/home', personal.token)).data;
  assert.deepEqual(home.reading.map((b) => [b.title, b.pct, b.left]), [['Project Hail Mary', 35, 39]]);
  assert.equal(home.recent[0].title, 'The Hobbit', 'newest first');
  assert.deepEqual(home.libraries, [{ id: 'lib_books', name: 'Audiobooks', total: 3 }]);
  assert.deepEqual((await tvGet('/api/tv/home', personal.token)).data.listening.map((b) => b.id), ['li_1']);
  const list = (await tvGet('/api/tv/books/list?sort=title&limit=70&offset=0&library=lib_books', personal.token)).data;
  assert.equal(list.items.find((b) => b.id === 'li_1').pct, 35);
  assert.deepEqual((await tvGet('/api/tv/search?term=hobbit', personal.token)).data.books.map((b) => b.title), ['The Hobbit']);

  const b = (await tvGet('/api/tv/books/item/li_1', personal.token)).data;
  assert.equal(b.progress.pos, 21);
  assert.deepEqual(b.tracks[1], { start: 30, duration: 30, stream: '/api/stream/book/li_1/ino2', format: 'mp3', direct: true, convert: '/api/stream/book/li_1/ino2?convert=1' });
  assert.ok(!JSON.stringify(b).includes(KEYS.audiobookshelf));
  const opus = (await tvGet('/api/tv/books/item/li_3', personal.token)).data;
  assert.equal(opus.tracks[0].direct, false, 'a Roku can\'t play Opus');
  assert.deepEqual(opus.chapters.map((c) => [c.title, c.start]), [['Part 1', 0], ['Part 2', 30]], 'no chapters: the files');

  // The TV's media key plays it: as it is, and sped up from partway in (20 s at 2x = 10 s of sound)
  const k = `k=${personal.mediaKey}`;
  const raw = await fetch(`${base}${b.tracks[0].stream}?${k}`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(raw.status, 206);
  await raw.arrayBuffer();
  const fast = await fetch(`${base}${b.tracks[0].convert}&start=10&speed=2&${k}`);
  assert.equal(fast.status, 200);
  assert.equal(fast.headers.get('content-type'), 'audio/mpeg');
  const f = join(mkdtempSync(join(tmpdir(), 'sb-book-')), 'x.mp3');
  writeFileSync(f, Buffer.from(await fast.arrayBuffer()));
  const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
  assert.ok(Math.abs(secs - 10) < 1, `${secs} s`);
  assert.equal((await fetch(`${base}/api/stream/book/li_1/ino9?convert=1&${k}`)).status, 404);
  assert.equal((await fetch(`${base}${b.tracks[0].convert}`)).status, 401);
});

test('a book or song that takes longer than the time limit to listen to isn\'t cut off', async () => {
  const { openStream } = await import('../src/util.js');
  const slow = http.createServer((req, res) => { if (req.url === '/never') return; res.write('a'); setTimeout(() => res.end('b'), 400); });
  await new Promise((r) => slow.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${slow.address().port}`;
  assert.equal(await (await openStream(at, { timeout: 150 })).text(), 'ab');
  await assert.rejects(openStream(`${at}/never`, { timeout: 150 }), 'no answer at all still gives up');
  slow.closeAllConnections();
  slow.close();
});

test('music and photos on the TV: albums with play addresses, and photo lists with picture addresses', { skip }, async () => {
  const { LOGINS } = await import('./mock.js');
  const { makePhotos } = await import('./photofix.js');
  assert.equal((await tvGet('/api/tv/me', personal.token)).data.music, false);
  assert.equal((await tvGet('/api/tv/me', personal.token)).data.photos, false);
  assert.equal((await call('/api/settings/services/navidrome/save', { method: 'POST', body: { url: mocks.urls.navidrome, ...LOGINS.navidrome }, cookie: adminCookie })).status, 200);
  const root = makePhotos(mkdtempSync(join(tmpdir(), 'sb-tvphotos-')));
  assert.equal((await call('/api/settings/photos', { method: 'POST', body: { folders: [{ path: root, name: 'Family' }] }, cookie: adminCookie })).status, 200);
  await call('/api/settings/photos/rescan', { method: 'POST', cookie: adminCookie });
  const me = (await tvGet('/api/tv/me', personal.token)).data;
  assert.equal(me.music, true);
  assert.equal(me.photos, true);

  const home = await tvGet('/api/tv/music/home', personal.token);
  assert.equal(home.status, 200);
  assert.ok(home.data.newest.length > 0 && home.data.all.length > 0);
  // Home has the newest albums; search finds an artist's albums
  const tvHome = (await tvGet('/api/tv/home', personal.token)).data;
  assert.ok(tvHome.music.length > 0 && tvHome.music[0].cover);
  const found = (await tvGet('/api/tv/search?term=radiohead', personal.token)).data;
  assert.deepEqual(found.music.albums.map((a) => a.title), ['In Rainbows', 'OK Computer']);
  assert.ok(Array.isArray(found.results));
  assert.deepEqual(found.music.artists.map((a) => [a.id, a.name, a.albums]), [['ar-1', 'Radiohead', 2]]);
  // An artist's page, and everything of theirs to play, album by album
  assert.deepEqual(home.data.artists.map((a) => a.name), ['Phoebe Bridgers', 'Radiohead']);
  const rh = await tvGet('/api/tv/music/artist/ar-1', personal.token);
  assert.deepEqual(rh.data.albums.map((a) => a.title), ['In Rainbows', 'OK Computer'], 'newest first');
  const every = (await tvGet('/api/tv/music/artist/ar-1/songs', personal.token)).data.songs;
  assert.deepEqual(every.map((x) => x.id), ['so-al-0-1', 'so-al-0-2', 'so-al-0-3', 'so-al-2-1', 'so-al-2-2', 'so-al-2-3']);
  assert.ok(every.every((x) => x.stream && x.format && x.albumId && x.cover));
  assert.equal((await call('/api/tv/music/artist/ar-1/songs')).status, 401, 'linked TVs only');
  const al = await tvGet(`/api/tv/music/album/${home.data.newest[0].id}`, personal.token);
  assert.equal(al.status, 200);
  const [mp3, , opus] = al.data.songs;
  assert.equal(mp3.stream, `/api/music/stream/${mp3.id}`, 'MP3 plays as it is');
  assert.equal(mp3.format, 'mp3');
  assert.equal(opus.stream, `/api/music/stream/${opus.id}?f=mp3`, 'Opus is converted for the TV');
  const audio = await call(`${mp3.stream}?k=${personal.mediaKey}`, { raw: true });
  assert.equal(audio.status, 200, 'the TV\'s media key opens the song');
  assert.equal((await call(`/api/tv/music/played/${mp3.id}`, { method: 'POST', body: { done: false }, headers: { Authorization: `Bearer ${personal.token}` } })).status, 200);

  const tl = await tvGet('/api/tv/photos/timeline?limit=3', personal.token);
  assert.equal(tl.status, 200);
  assert.equal(tl.data.total, 5);
  assert.equal(tl.data.items.length, 3);
  const v = tl.data.items[0];
  assert.equal(v.v, true);
  assert.equal(v.file, `/api/photos/file/${v.id}`);
  assert.equal(tl.data.items[1].full, `/api/photos/thumb/${tl.data.items[1].id}?size=l`);
  assert.equal(tl.data.items[1].file, null, 'pictures go full screen as the big copy, not the original');
  const pic = await call(`${tl.data.items[1].thumb}?k=${personal.mediaKey}`, { raw: true });
  assert.equal(pic.status, 200);
  assert.equal(pic.headers.get('content-type'), 'image/jpeg');
  const ph = await tvGet('/api/tv/photos/home', personal.token);
  assert.equal(ph.data.albums[0].coverUrl, `/api/photos/thumb/${ph.data.albums[0].cover}`);
  const alb = await tvGet(`/api/tv/photos/album/${ph.data.albums[0].id}`, personal.token);
  assert.deepEqual(alb.data.dirs.map((d) => d.name), ['Family', 'Holidays']);
  assert.ok(alb.data.dirs[0].coverUrl.startsWith('/api/photos/thumb/'));
});

test('a TV can pick a lower quality, another audio track and move the subtitles', { skip }, async () => {
  copyFileSync(hdMovie(), join(media.movies, MOVIE_FILES[6].replace('/data/movies/', '')));
  const plan = async (more = '') => (await tvGet(`/api/tv/play/movie/6?${ROKU}${more}`, personal.token)).data;
  const plain = await plan();
  assert.equal(plain.mode, 'direct');
  assert.equal(plain.now, '1080p H.264, played as it is');
  assert.deepEqual(plain.qualities.map((q) => [q.height, q.label]), [[0, 'Original'], [720, '720p · 4 Mbps'], [480, '480p · 2 Mbps']]);
  assert.equal(plain.quality, 0);
  const low = await plan('&height=480');
  assert.equal(low.mode, 'hls');
  assert.equal(low.quality, 480);
  assert.equal(low.now, 'Your server converts it to 480p');
  assert.match(low.url, /height=480/);
  assert.equal((await plan('&height=1080')).mode, 'direct', 'nothing to lower: as it is');
  assert.equal((await plan('&height=333')).mode, 'direct', 'not one of the qualities');
  const forced = await plan('&force=1&height=720');
  assert.deepEqual([forced.mode, forced.quality, forced.height, forced.qualities[0].label], ['hls', 720, 720, 'Best (1080p)']);

  // Another audio track: converted, unless the TV can switch itself
  assert.equal((await plan('&audio=1')).mode, 'hls');
  const own = await plan('&audio=1&tracks=1');
  assert.deepEqual([own.mode, own.audio, own.audioSwitch], ['direct', 1, true]);
  assert.equal(plain.audioSwitch, false, 'with nothing picked, the TV keeps deciding');
  // The language picked in the last episode goes along
  assert.equal((await plan('&alang=spa&tracks=1')).audio, 1);
  assert.equal((await plan('&alang=eng')).mode, 'direct');
  assert.equal((await plan('&alang=jpn')).mode, 'direct', 'not in this file');

  const conv = (body) => call('/api/settings/convert', { method: 'POST', body, cookie: adminCookie });
  const vtt = async (shift) => (await call(`${plain.subtitles[0].url}?k=${personal.mediaKey}${shift}`, { raw: true })).text();
  assert.match(await vtt(''), /00:00:05\.\d+ -->/);
  assert.match(await vtt('&shift=1.5'), /00:00:06\.5\d+ -->/);
  assert.match(await vtt('&shift=-2'), /00:00:03\.\d+ -->/);

  // Someone else's video already takes the only spot: it plays as it is instead of failing
  assert.equal((await call('/api/play/movie/5/hls/0.ts?audio=0&height=270', { cookie: adminCookie, raw: true })).status, 200);
  assert.equal((await conv({ maxSessions: 1 })).status, 200);
  const full = await plan('&height=480');
  assert.deepEqual([full.mode, full.quality, full.busy], ['direct', 0, true]);
  await conv({ maxSessions: 2 });

  // With converting off there's nothing to pick, and a quality picked before doesn't stop it from playing
  assert.equal((await conv({ enabled: false })).status, 200);
  const off = await plan('&height=480');
  assert.deepEqual([off.mode, off.qualities.length], ['direct', 0]);
  await conv({ enabled: true });
});

test('converted parts asked for all at once, out of order, all come', { skip }, async () => {
  const part = (n) => call(`/api/play/movie/6/hls/${n}.ts?k=${personal.mediaKey}&audio=1&height=480`, { raw: true });
  // What a player does when it starts over in the middle: the first part, the place itself, and what's around it
  const got = await Promise.all([0, 7, 1, 8, 0].map(async (n, i) => { await new Promise((r) => setTimeout(r, i * 30)); return (await part(n)).status; }));
  assert.deepEqual(got, [200, 200, 200, 200, 200]);
});
