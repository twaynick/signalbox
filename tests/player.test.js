// Stage 2: library, video streaming from your media folders, per-person progress, books and their audio.
// Run: node --test tests/player.test.js   (needs ffmpeg to make the tiny test files)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';
import { makeMediaRoot, hasFfmpeg, MOVIE_FILES } from './media.js';

const skip = !hasFfmpeg() && 'ffmpeg is needed to make test media';
process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-play-'));
process.env.TZ = 'America/Chicago';

let mocks, server, base, media;

function client() {
  let cookie = '';
  const call = async (path, { method = 'GET', body, headers = {}, raw = false } = {}) => {
    const h = { ...headers, ...(cookie ? { Cookie: cookie } : {}) };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (method !== 'GET') h['X-SignalBox'] = '1';
    const res = await fetch(base + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    if (raw) return res;
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { call };
}
const admin = client();
const kid = client();

before(async () => {
  if (skip) return;
  media = makeMediaRoot();
  mocks = await startMocks({ media, hostile: true });
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
  const store = await import('../src/store.js');
  const auth = await import('../src/auth.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await admin.call('/api/setup', { method: 'POST', body: { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery' } });
  for (const [id, key] of [['radarr', KEYS.radarr], ['sonarr', KEYS.sonarr], ['audiobookshelf', KEYS.audiobookshelf]]) {
    const r = await admin.call(`/api/settings/services/${id}/save`, { method: 'POST', body: { url: mocks.urls[id], key } });
    assert.equal(r.status, 200);
  }
  await admin.call('/api/people', { method: 'POST', body: { username: 'jake', password: 'jake-password-1', displayName: 'Jake' } });
  await kid.call('/api/login', { method: 'POST', body: { username: 'jake', password: 'jake-password-1' } });
});
after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

test('the library lists what has files, and says what a browser can play', { skip }, async () => {
  const m = await kid.call('/api/library/movies?sort=title');
  assert.equal(m.status, 200);
  const titles = m.data.items.map((x) => x.title);
  assert.ok(titles.includes('Paddington in Peru') && titles.includes('Back to the Future') && titles.includes('Wicked'));
  assert.ok(!titles.includes('Conclave'), 'no file yet, so not in the library');
  const filtered = await kid.call('/api/library/movies?q=padd');
  assert.deepEqual(filtered.data.items.map((x) => x.title), ['Paddington in Peru']);

  const pad = await kid.call('/api/library/movie/2');
  assert.equal(pad.data.file.play.direct, 'yes');
  assert.ok(!JSON.stringify(pad.data).includes('/data/movies'), 'file paths stay on the server');
  const old = await kid.call('/api/library/movie/5');
  assert.equal(old.data.file.play.direct, 'no');
  assert.match(old.data.file.play.reasons.join(' '), /\.avi/);
  const wicked = await kid.call('/api/library/movie/6');
  assert.equal(wicked.data.file.play.direct, 'maybe');
  assert.deepEqual(wicked.data.file.play.codecs, ['ec-3']);

  const shows = await kid.call('/api/library/shows');
  assert.deepEqual(shows.data.items.map((x) => x.title).sort(), ['Severance', 'The Bear']);
  const bear = await kid.call('/api/library/show/10');
  assert.equal(bear.data.episodes.length, 3);
  assert.equal(bear.data.next, 301);
});

test('nothing streams until the media folders are set up, then it streams with byte ranges', { skip }, async () => {
  const before = await kid.call('/api/stream/movie/2');
  assert.equal(before.status, 409);
  assert.match(before.data.error, /Video playback/);

  assert.equal((await kid.call('/api/settings/playback', { method: 'POST', body: { mappings: [] } })).status, 403);
  const bad = await admin.call('/api/settings/playback', { method: 'POST', body: { mappings: [{ from: '/data/movies', to: 'movies' }] } });
  assert.equal(bad.status, 400);
  const s = await admin.call('/api/settings/playback');
  assert.deepEqual(s.data.apps.map((a) => a.folders[0].from), ['/data/movies', '/data/tv']);
  const ok = await admin.call('/api/settings/playback', { method: 'POST', body: { mappings: [{ from: '/data/movies', to: media.movies }, { from: '/data/tv/', to: `${media.tv}/` }] } });
  assert.equal(ok.status, 200);
  const check = await admin.call('/api/settings/playback/check', { method: 'POST' });
  assert.ok(check.data.results.every((r) => r.ok), JSON.stringify(check.data));

  const real = readFileSync(join(media.movies, MOVIE_FILES[2].replace('/data/movies/', '')));
  const full = await kid.call('/api/stream/movie/2', { raw: true });
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  assert.equal(Number(full.headers.get('content-length')), real.length);
  assert.ok(Buffer.from(await full.arrayBuffer()).equals(real));

  const part = await kid.call('/api/stream/movie/2', { raw: true, headers: { Range: 'bytes=100-199' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 100-199/${real.length}`);
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(real.subarray(100, 200)));
  const tail = await kid.call('/api/stream/movie/2', { raw: true, headers: { Range: 'bytes=-50' } });
  assert.equal(tail.status, 206);
  assert.equal((await tail.arrayBuffer()).byteLength, 50);
  const past = await kid.call('/api/stream/movie/2', { raw: true, headers: { Range: `bytes=${real.length + 10}-` } });
  assert.equal(past.status, 416);

  const ep = await kid.call('/api/stream/episode/302', { raw: true, headers: { Range: 'bytes=0-9' } });
  assert.equal(ep.status, 206);
  assert.equal(ep.headers.get('content-type'), 'video/x-matroska');
});

test('files outside the media folder are never served, even if Radarr points there', { skip }, async () => {
  const climb = await kid.call('/api/stream/movie/7');
  assert.equal(climb.status, 403);
  const link = await kid.call('/api/stream/movie/8');
  assert.equal(link.status, 403);
  const nobody = await client().call('/api/stream/movie/2');
  assert.equal(nobody.status, 401);
  const notVideo = await kid.call('/api/stream/movie/abc');
  assert.equal(notVideo.status, 404);
});

test('everyone keeps their own place; finishing an episode queues the next one', { skip }, async () => {
  assert.equal((await kid.call('/api/progress', { method: 'POST', body: { key: 'movie:2', pos: 600, dur: 6360 } })).status, 200);
  const done = await kid.call('/api/progress', { method: 'POST', body: { key: 'episode:301', pos: 1900, dur: 1920 } });
  assert.equal(done.data.done, true);
  assert.equal((await kid.call('/api/progress', { method: 'POST', body: { key: '../etc', pos: 1, dur: 2 } })).status, 400);

  const c = await kid.call('/api/continue');
  const items = c.data.watching.items;
  const movie = items.find((x) => x.kind === 'movie');
  assert.equal(movie.id, 2);
  assert.equal(movie.pct, 9);
  const bear = items.find((x) => x.kind === 'episode');
  assert.equal(bear.id, 302, 'next episode, since 301 is finished');
  assert.equal(bear.up, true);

  const show = await kid.call('/api/library/show/10');
  assert.equal(show.data.next, 302);
  assert.equal(show.data.episodes[0].progress.done, true);
  const ep = await kid.call('/api/library/episode/302');
  assert.equal(ep.data.next.id, 303);
  assert.equal(ep.data.show, 'The Bear');

  const mine = await admin.call('/api/continue');
  assert.equal(mine.data.watching.items.length, 0, 'the admin has their own, empty list');

  await kid.call('/api/progress/clear', { method: 'POST', body: { key: 'movie:2' } });
  assert.ok(!(await kid.call('/api/continue')).data.watching.items.some((x) => x.kind === 'movie'));
});

test('books: the library, tracks and chapters, and audio through SignalBox', { skip }, async () => {
  const l = await kid.call('/api/books/list');
  assert.equal(l.status, 200);
  assert.equal(l.data.items.length, 3);
  const s = await kid.call('/api/books/list?q=hobbit');
  assert.deepEqual(s.data.items.map((b) => b.title), ['The Hobbit']);

  const b = await kid.call('/api/books/item/li_1');
  assert.equal(b.data.title, 'Project Hail Mary');
  assert.deepEqual(b.data.tracks.map((t) => [t.ino, t.start]), [['ino1', 0], ['ino2', 30]]);
  assert.equal(b.data.chapters.length, 4);
  assert.equal(b.data.description, 'A lone astronaut must save the earth & himself.');
  assert.ok(!JSON.stringify(b.data).includes(KEYS.audiobookshelf));

  const a = await kid.call('/api/stream/book/li_1/ino2', { raw: true, headers: { Range: 'bytes=0-1023' } });
  assert.equal(a.status, 206);
  assert.equal(a.headers.get('content-type'), 'audio/mpeg');
  assert.match(a.headers.get('content-range'), /^bytes 0-1023\/\d+$/);
  assert.equal((await a.arrayBuffer()).byteLength, 1024);
  assert.equal((await kid.call('/api/stream/book/li_1/ino9')).status, 404);

  await kid.call('/api/progress', { method: 'POST', body: { key: 'book:li_1', pos: 42, dur: 60 } });
  const c = await kid.call('/api/continue');
  assert.equal(c.data.listening.items[0].title, 'Project Hail Mary');
  assert.equal(c.data.listening.items[0].pct, 70);
  const again = await kid.call('/api/books/item/li_1');
  assert.equal(again.data.progress.pos, 42);
});

/* ---------- Stage 3: converting what browsers can't play ---------- */


const probeBuf = (buf) => {
  const f = join(tmpdir(), `sb-out-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
  writeFileSync(f, buf);
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', f]).toString());
};
const CHROME = 'hevc=0&ac3=0&eac3=0';

test('each file gets the lightest way to play: as it is, audio converted, or everything converted', { skip }, async () => {
  const pad = await kid.call(`/api/play/movie/2?${CHROME}`);
  assert.equal(pad.status, 200);
  assert.equal(pad.data.mode, 'direct');
  assert.ok(Math.abs(pad.data.duration - 20) < 1);

  const wicked = await kid.call(`/api/play/movie/6?${CHROME}`);
  assert.equal(wicked.data.mode, 'audio');
  assert.match(wicked.data.why.join(' '), /Dolby Digital Plus/);
  assert.deepEqual(wicked.data.audioTracks.map((a) => a.label), ['English 5.1 · Dolby Digital Plus · 5.1', 'Español · AAC · Mono']);
  assert.equal((await kid.call('/api/play/movie/6?hevc=0&ac3=1&eac3=1')).data.mode, 'direct', 'Edge plays it as it is');
  // Safari and iPhones can play Dolby Digital Plus but can't open MKV files: they get HLS, which they play natively
  const safari = await kid.call('/api/play/movie/6?hevc=1&ac3=1&eac3=1&mkv=0&hls=1');
  assert.equal(safari.data.mode, 'hls');
  assert.match(safari.data.why.join(' '), /can't open MKV/);
  assert.equal((await kid.call('/api/play/movie/2?hevc=1&ac3=1&eac3=1&mkv=0&hls=1')).data.mode, 'direct', 'an MP4 still plays as it is');
  assert.equal((await kid.call('/api/play/movie/5?hevc=1&ac3=1&eac3=1&mkv=0&hls=1')).data.mode, 'hls', 'and anything else that converts');
  const list = await kid.call('/api/play/movie/6/hls/index.m3u8?audio=0&height=1080', { raw: true });
  assert.equal(list.status, 200, 'the playlist works with the web sign-in, not only a TV key');
  assert.match(await list.text(), /^#EXTM3U/);
  // Auto quality: the iPhone picks from the qualities the file allows and steps up as the connection allows
  const safariAuto = await kid.call('/api/play/movie/6?hevc=1&ac3=1&eac3=1&mkv=0&hls=1');
  assert.equal(safariAuto.data.auto, true);
  const master = await kid.call('/api/play/movie/6/hls/master.m3u8?audio=1', { raw: true });
  assert.equal(master.status, 200);
  const mt = await master.text();
  assert.match(mt, /#EXT-X-STREAM-INF:BANDWIDTH=\d+,AVERAGE-BANDWIDTH=\d+,RESOLUTION=480x270/, 'a small file offers only its own size');
  assert.match(mt, /index\.m3u8\?audio=1&height=270/);
  const { hlsMaster } = await import('../src/transcode.js');
  const big = hlsMaster({ video: { width: 1920, height: 1080 } }, 'audio=0');
  assert.deepEqual([...big.matchAll(/height=(\d+)/g)].map((m) => m[1]), ['720', '1080', '480'], '720p first, so it starts quickly');
  assert.equal((await kid.call('/api/play/movie/6?hevc=0&ac3=1&eac3=1&audio=1')).data.mode, 'audio', 'picking the Spanish track means converting');

  const old = await kid.call(`/api/play/movie/5?${CHROME}`);
  assert.equal(old.data.mode, 'full');
  assert.match(old.data.why.join(' '), /MPEG-4/);
  assert.equal((await kid.call(`/api/play/movie/2?${CHROME}&height=480`)).data.mode, 'direct', 'already small: nothing to lower');
});

test('the seek bar gets small preview pictures, made once and kept', { skip }, async () => {
  const a = await kid.call('/api/play/movie/2/thumb?t=7', { raw: true });
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('content-type'), 'image/jpeg');
  const img = Buffer.from(await a.arrayBuffer());
  assert.equal(img.subarray(0, 2).toString('hex'), 'ffd8', 'a real JPEG');
  const t0 = Date.now();
  const b = await kid.call('/api/play/movie/2/thumb?t=12', { raw: true }); // the same 10-second step
  assert.deepEqual(Buffer.from(await b.arrayBuffer()), img);
  assert.ok(Date.now() - t0 < 200, 'the second one comes from memory');
  assert.equal((await kid.call('/api/play/movie/7/thumb?t=0')).status >= 400, true, 'never from a file outside the media folder');
});

test('subtitles: tracks inside the file and files next to it, all as clean WebVTT', { skip }, async () => {
  const pad = await kid.call('/api/play/movie/2');
  assert.deepEqual(pad.data.subtitles.map((t) => [t.id, t.language, t.label, t.source]), [
    ['x0', 'eng', 'English', 'sidecar'],
    ['x1', 'spa', 'Spanish · Forced', 'sidecar'],
  ], 'the .nfo is not a subtitle');
  const en = await kid.call('/api/play/movie/2/subs/x0.vtt', { raw: true });
  assert.equal(en.status, 200);
  assert.match(en.headers.get('content-type'), /^text\/vtt/);
  const enText = await en.text();
  assert.match(enText, /^WEBVTT\n\n00:00:01\.000 --> 00:00:03\.000\nA bear from <b>Peru<\/b>/);
  assert.match(await (await kid.call('/api/play/movie/2/subs/x1.vtt', { raw: true })).text(), /Señor Brown/, 'old Windows text is read right');
  // The web player's converted streams start partway in: shift moves every cue
  assert.match(await (await kid.call('/api/play/movie/2/subs/x0.vtt?shift=-5', { raw: true })).text(), /00:00:05\.000 --> 00:00:07\.000\nMarmalade/);

  const wicked = await kid.call('/api/play/movie/6');
  assert.deepEqual(wicked.data.subtitles.map((t) => [t.id, t.language, t.label]), [['e0', 'eng', 'English · SDH'], ['e1', 'ger', 'German']]);
  const inside = await (await kid.call('/api/play/movie/6/subs/e0.vtt', { raw: true })).text();
  assert.match(inside, /00:00:01\.0\d\d --> 00:00:04\.0\d\d\nHello from <i>inside<\/i> the file/, 'on the file\'s own clock (this one starts 21 ms in)');
  assert.match(inside, /\nSecond line\n/);
  assert.ok(!/font|color/.test(inside), 'styling tags never reach a player');
  const de = await (await kid.call('/api/play/movie/6/subs/e1.vtt', { raw: true })).text();
  assert.match(de, /00:00:02\.0\d\d --> 00:00:05\.0\d\d\n/);
  assert.match(de, /Hallo/);
  assert.ok(!/\\an8|\{/.test(de), 'ASS codes are gone');
  assert.equal((await kid.call('/api/play/movie/6/subs/e7.vtt')).status, 404);
  assert.equal((await kid.call('/api/play/movie/2/subs/x9.vtt')).status, 404);
  assert.equal((await kid.call('/api/play/movie/7/subs/x0.vtt')).status >= 400, true, 'never next to a file outside the media folder');
  assert.equal((await client().call('/api/play/movie/2/subs/x0.vtt')).status, 401);
});

test('fast-forward previews for the TV: a BIF file with a picture every 10 seconds, made once', { skip }, async () => {
  const bif = await import('../src/bif.js');
  const first = await kid.call('/api/play/movie/2/bif');
  assert.ok([200, 404].includes(first.status), 'made already (playing it on the web starts it), or this starts it');
  let res;
  for (let i = 0; i < 100; i++) {
    res = await kid.call('/api/play/movie/2/bif', { raw: true });
    if (res.status === 200) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(res.status, 200);
  const frames = bif.unpack(Buffer.from(await res.arrayBuffer()));
  assert.deepEqual(frames.map((f) => f.t), [0, 10], 'a 20-second clip: pictures at 0 and 10 s');
  for (const f of frames) assert.equal(f.jpeg.subarray(0, 2).toString('hex'), 'ffd8');
  assert.equal((await kid.call('/api/play/movie/7/bif')).status >= 400, true);
  // The pack/unpack round trip, with Roku's index layout
  const packed = bif.pack([Buffer.from([0xff, 0xd8, 1]), Buffer.from([0xff, 0xd8, 2, 3])]);
  assert.equal(packed.readUInt32LE(12), 2);
  assert.equal(packed.readUInt32LE(16), 10000);
  assert.equal(packed.readUInt32LE(64 + 16), 0xffffffff);
  assert.deepEqual(bif.unpack(packed).map((f) => [f.t, f.jpeg.length]), [[0, 3], [10, 4]]);
});

test('converted audio keeps the picture and plays as MP4 with stereo AAC', { skip }, async () => {
  const res = await kid.call(`/api/play/movie/6/stream?${CHROME}&start=0&audio=0`, { raw: true });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'video/mp4');
  assert.equal(res.headers.get('x-signalbox-mode'), 'audio');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(4, 8).toString(), 'ftyp');
  const info = probeBuf(buf);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  assert.equal(v.codec_name, 'h264');
  assert.equal(a.codec_name, 'aac');
  assert.equal(a.channels, 2);
});

test('an old XviD file is fully converted, starting from where you skip to', { skip }, async () => {
  const res = await kid.call(`/api/play/movie/5/stream?${CHROME}&start=8`, { raw: true });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-signalbox-mode'), 'full');
  const info = probeBuf(Buffer.from(await res.arrayBuffer()));
  const v = info.streams.find((s) => s.codec_type === 'video');
  assert.equal(v.codec_name, 'h264');
  const dur = Number(info.format.duration);
  assert.ok(dur > 10 && dur < 14, `about 12 seconds left after skipping to 0:08 (got ${dur})`);
});

test('conversion settings are for admins, and the test encode really runs', { skip }, async () => {
  assert.equal((await kid.call('/api/settings/convert')).status, 403);
  const s = await admin.call('/api/settings/convert');
  assert.equal(s.status, 200);
  assert.ok(s.data.tools.ffmpeg);
  assert.equal(s.data.tools.encoders.software, true);
  const t = await admin.call('/api/settings/convert/test', { method: 'POST', body: { method: 'software' } });
  assert.equal(t.data.ok, true, t.data.message);
  const off = await admin.call('/api/settings/convert', { method: 'POST', body: { enabled: false } });
  assert.equal(off.data.settings.enabled, false);
  assert.equal((await kid.call(`/api/play/movie/5/stream?${CHROME}`)).status, 409);
  await admin.call('/api/settings/convert', { method: 'POST', body: { enabled: true } });
  const me = await kid.call('/api/me');
  assert.equal(me.data.canConvert, true);
  assert.ok(!('sessionHash' in me.data.user));
});

test('the pages list which subtitles a title has; a show uses its first episode on disk', { skip }, async () => {
  const pad = (await kid.call('/api/library/movie/2/subtitles')).data;
  assert.deepEqual(pad.tracks.map((t) => [t.language, t.label, t.forced]), [['eng', 'English', false], ['spa', 'Spanish · Forced', true]]);
  assert.equal(pad.from, null);
  const wicked = (await kid.call('/api/library/movie/6/subtitles')).data;
  assert.deepEqual(wicked.tracks.map((t) => [t.language, t.sdh]), [['eng', true], ['ger', false]]);
  const none = (await kid.call('/api/library/movie/7/subtitles')).data;
  assert.deepEqual(none.tracks, []);
  assert.ok(none.note, 'says why there are none');
  const show = (await kid.call('/api/library/show/10/subtitles')).data;
  assert.match(show.from, /^S\d+ · E\d+$/);
  assert.ok(Array.isArray(show.tracks));
  assert.equal((await client().call('/api/library/movie/2/subtitles')).status, 401);
});

test('fast-forward previews can be made ahead for the whole library, one file at a time, and the setting turns it off', { skip }, async () => {
  const bif = await import('../src/bif.js');
  const library = await import('../src/library.js');
  const s = (await admin.call('/api/settings/convert')).data;
  assert.equal(s.settings.previewsAhead, true, 'on unless turned off');
  assert.ok(s.previews && typeof s.previews.checked === 'number');
  const all = await library.everyFile();
  assert.ok(all.total >= 2);
  bif.makeAhead(all);
  for (let i = 0; i < 300 && bif.aheadStatus().on; i++) await new Promise((r) => setTimeout(r, 100));
  const st = bif.aheadStatus();
  assert.equal(st.on, false, 'finished');
  assert.ok(st.checked > 0 && st.checked === st.total, `checked every file (${st.checked} of ${st.total})`);
  // Everything that can be read now has its previews
  const res = await kid.call('/api/play/movie/6/bif');
  assert.equal(res.status, 200);
  assert.equal((await kid.call('/api/settings/convert', { method: 'POST', body: { previewsAhead: false } })).status, 403);
  const off = await admin.call('/api/settings/convert', { method: 'POST', body: { previewsAhead: false } });
  assert.equal(off.data.settings.previewsAhead, false);
  assert.equal((await admin.call('/api/settings/convert', { method: 'POST', body: { previewsAhead: true } })).data.settings.previewsAhead, true);
  bif.stopAhead();
});
