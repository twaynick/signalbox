// TVs: linking with a code, personal and shared TVs, the TV API, media keys, and HLS conversion.
// Run: node --test tests/tv.test.js   (needs ffmpeg)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';
import { makeMediaRoot, hasFfmpeg } from './media.js';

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
  // TVs always get plain (not gzipped) answers, even big ones
  const home = await call('/api/tv/home', { headers: { Authorization: `Bearer ${ok.data.token}`, 'Accept-Encoding': 'gzip' } });
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('content-encoding'), null);
  assert.equal((await call('/api/tv/pair/password', { method: 'POST', body: { ...poll, username: 'mom', password: 'mom-password-1' } })).status, 410, 'used once');
  const mine = (await call('/api/tvs', { cookie: momCookie })).data.tvs.find((t) => t.name === 'Bedroom TV');
  assert.equal((await call(`/api/tvs/${mine.id}/remove`, { method: 'POST', cookie: momCookie })).status, 200);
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
  // Fast-forward previews: offered once they're made (the first play starts them)
  let previews = pad.data.previews;
  for (let i = 0; i < 100 && !previews; i++) {
    await new Promise((r) => setTimeout(r, 200));
    previews = (await tvGet(`/api/tv/play/movie/2?${ROKU}`, personal.token)).data.previews;
  }
  assert.equal(previews, '/api/play/movie/2/bif');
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
    assert.deepEqual(Object.keys(x).sort(), ['client', 'id', 'label', 'leftBytes', 'pct', 'secondsLeft', 'speedBps', 'state', 'title']);
    assert.ok(['downloading', 'queued', 'waiting', 'stuck'].includes(x.state));
  }
  assert.equal(d.data.clients[0].name, 'SABnzbd');
  const p = await call('/api/tv/downloads/pause', { method: 'POST', headers: { Authorization: `Bearer ${mine.token}` } });
  assert.equal(p.status, 200);
  assert.equal(p.data.paused, true);
  assert.ok(Array.isArray(p.data.items), 'gives back the new list');
  assert.equal((await call('/api/tv/downloads/resume', { method: 'POST', headers: { Authorization: `Bearer ${mine.token}` } })).data.paused, false);

  // Not for members, and not on a shared TV, even with the admin's profile picked
  const momTv = await link('Kitchen TV', momCookie);
  assert.equal((await tvGet('/api/tv/me', momTv.token)).data.downloads, false);
  assert.equal((await tvGet('/api/tv/downloads', momTv.token)).status, 403);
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
