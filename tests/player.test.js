// Stage 2: library, video streaming from your media folders, per-person progress, books and their audio.
// Run: node --test tests/player.test.js   (needs ffmpeg to make the tiny test files)

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

test('mark watched or unwatched: a movie, an episode, a season, a whole show', { skip }, async () => {
  const mark = (body) => admin.call('/api/progress/mark', { method: 'POST', body });
  const before = (await admin.call('/api/library/show/10')).data;
  const first = before.seasons[0];
  const r = await mark({ kind: 'season', id: 10, season: first });
  assert.equal(r.status, 200);
  assert.equal(r.data.count, before.episodes.filter((e) => e.season === first).length);
  let s = (await admin.call('/api/library/show/10')).data;
  const info = s.seasonInfo.find((x) => x.number === first);
  assert.equal(info.watched, info.episodes);
  const after = s.episodes.find((e) => e.season !== first);
  if (after) assert.equal(s.next, after.id, 'Up next moves past the season');
  const cont = (await admin.call('/api/continue')).data.watching.items;
  if (after) assert.ok(cont.some((x) => x.id === after.id && x.up), 'Continue watching offers the next one');

  assert.equal((await mark({ kind: 'episode', id: s.episodes[0].id, watched: false })).status, 200);
  s = (await admin.call('/api/library/show/10')).data;
  assert.equal(s.episodes[0].progress, null);

  await mark({ kind: 'show', id: 10 });
  s = (await admin.call('/api/library/show/10')).data;
  assert.ok(s.seasonInfo.every((x) => x.watched === x.episodes));
  await mark({ kind: 'show', id: 10, watched: false });
  s = (await admin.call('/api/library/show/10')).data;
  assert.ok(s.seasonInfo.every((x) => x.watched === 0));

  await mark({ kind: 'movie', id: 2 });
  assert.equal((await admin.call('/api/library/movie/2')).data.progress.done, true);
  await mark({ kind: 'movie', id: 2, watched: false });
  assert.equal((await admin.call('/api/library/movie/2')).data.progress, null);

  assert.equal((await mark({ kind: 'album', id: 1 })).status, 400);
  assert.equal((await mark({ kind: 'season', id: 10, season: 99 })).status, 404);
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
  const two = { container: '.mkv', video: { codec: 'h264', bitDepth: 8, height: 1080 }, audio: [{ n: 0, codec: 'aac' }, { n: 1, codec: 'aac', default: true }] };
  const { decide } = await import('../src/transcode.js');
  for (const audio of [undefined, null, '']) assert.equal(decide(two, {}, { audio }).mode, 'direct', 'a file whose own track isn\'t the first one plays as it is');
  assert.equal(decide(two, {}, { audio: '0' }).mode, 'audio');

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

test('picture subtitles (Blu-ray and DVD): taken out of the file as pictures with times, then kept', { skip }, async () => {
  const plan = await kid.call('/api/play/episode/302');
  assert.deepEqual(plan.data.subtitles.map((t) => [t.id, t.language, t.label, t.forced, t.picture]), [
    ['e0', 'eng', 'English · Picture', false, true], ['e1', 'spa', 'Spanish · Forced · Picture', true, true],
  ]);
  const get = async (id, at = 0) => {
    for (let i = 0; i < 100; i++) {
      const r = await kid.call(`/api/play/episode/302/subs/${id}.json?at=${at}`);
      assert.equal(r.status, 200, JSON.stringify(r.data));
      if (r.data.until >= 1e6) return r.data;
      await new Promise((x) => setTimeout(x, 50));
    }
    throw new Error('never finished');
  };
  const near = (a, b, by = 0.06) => assert.ok(Math.abs(a - b) <= by, `${a} is about ${b}`);
  for (const id of ['e0', 'e1']) {
    const d = await get(id);
    assert.deepEqual(d.size, { w: 1920, h: 1080 });
    assert.deepEqual(d.box, [0, 0, 1, 1]);
    if (id === 'e0') assert.equal(d.cues.length, 3, 'the one a disc sends twice is still one');
    else d.cues.splice(1, 1); // (ffmpeg makes two of it for the DVD kind)
    // The see-through border (4 pixels) is cut off
    [[2, 5, 664, 944, 592, 82], [7, 9, 864, 64, 192, 72], [12, 15, 564, 944, 792, 82]].forEach(([s, e, x, y, w, h], i) => {
      const c = d.cues[i];
      near(c.s, s);
      if (id === 'e0') near(c.e, e); // ffmpeg doesn't write an end for the DVD ones it makes
      assert.equal(c.pics.length, 1);
      c.pics[0].slice(0, 4).forEach((v, k) => near(v, [x, y, w, h][k], 1));
    });
    const img = await kid.call(`/api/play/episode/302/subs/${id}/${d.cues[0].pics[0][4]}`, { raw: true });
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    const rgba = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { input: Buffer.from(await img.arrayBuffer()), maxBuffer: 1e8 });
    const w = d.cues[0].pics[0][2];
    const px = (x, y) => [...rgba.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
    assert.ok(px(300, 40)[0] > 230 && px(300, 40)[3] === 255, `white in the middle: ${px(300, 40)}`);
    assert.ok(px(300, 2)[0] < 25 && px(300, 2)[3] === 255, `black at the edge: ${px(300, 2)}`);
  }
  assert.equal((await kid.call('/api/play/episode/302/subs/e0/9999-0.png')).status, 404);
  assert.equal((await kid.call('/api/play/episode/302/subs/e0.vtt')).status, 404, 'there\'s no text in them');
  assert.equal((await kid.call('/api/play/episode/302/subs/e9.json')).status, 404);
  assert.equal((await kid.call('/api/play/movie/6/subs/e0.json')).status, 404, 'a text track has no pictures');
  assert.equal((await client().call('/api/play/episode/302/subs/e0.json')).status, 401);
  assert.equal((await client().call('/api/play/episode/302/subs/e0/2000-0.png')).status, 401);
});

test('picture subtitles start where someone is watching, and fill in the rest after', { skip }, async () => {
  const pic = await import('../src/picsubs.js');
  const { sup, box } = await import('./pgs.js');
  const dir = mkdtempSync(join(tmpdir(), 'sb-pics-'));
  const cues = Array.from({ length: 200 }, (_, i) => ({ s: i * 30, e: i * 30 + 3, x: 800, y: 900, w: 60 + (i % 50), h: 40, px: box(60 + (i % 50), 40) }));
  writeFileSync(join(dir, 'long.sup'), sup(cues));
  execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, 'long.sup'), '-map', '0', '-copyts', '-c', 'copy', join(dir, 'long.mkv')]);
  const file = { path: join(dir, 'long.mkv'), mtime: 1 };
  const track = { n: 0, codec: 'hdmv_pgs_subtitle' };
  let d;
  const wait = async (at, ok) => { for (let i = 0; i < 200; i++) { d = pic.around(join(dir, 'c'), file, track, at, 16 / 9); if (ok(d)) return d; await new Promise((r) => setTimeout(r, 25)); } throw new Error('timed out'); };
  await wait(3002, (x) => x.until > 3002);
  assert.ok(d.cues.some((c) => c.s === 3000), 'the one on screen right there');
  await wait(0, (x) => x.until === 600);
  assert.deepEqual(d.cues.map((c) => c.s), Array.from({ length: 21 }, (_, i) => i * 30), 'the start is filled in too, nothing twice');
  await wait(5990, (x) => x.until === 1e6);
  assert.equal(readdirSync(join(dir, 'c')).filter((n) => n.endsWith('.pics')).length, 1);
  assert.equal(readdirSync(join(dir, 'c')).length, 1, 'no leftovers');
  const all = [];
  for (let at = 0; at < 6000; at += 600) for (const c of pic.around(join(dir, 'c'), file, track, at, 16 / 9).cues) if (!all.includes(c.s)) all.push(c.s);
  assert.deepEqual(all, cues.map((c) => c.s), 'every one, in order');
  // Black bars cut off a film: the disc's canvas reaches past the picture, top and bottom
  assert.deepEqual(pic.canvasBox({ w: 1920, h: 1080 }, 2.4), [0, -0.175, 1, 1.35]);
  assert.deepEqual(pic.canvasBox({ w: 720, h: 480 }, 4 / 3), [0, 0, 1, 1]);
  assert.deepEqual(pic.canvasBox({ w: 1920, h: 1080 }, 4 / 3), [-0.16667, 0, 1.33333, 1]);
  // A damaged file is an error, not a crash
  writeFileSync(join(dir, 'bad.mkv'), 'nope');
  const bad = { path: join(dir, 'bad.mkv'), mtime: 1 };
  pic.around(join(dir, 'c'), bad, track, 0, 16 / 9);
  await new Promise((r) => setTimeout(r, 600));
  assert.throws(() => pic.around(join(dir, 'c'), bad, track, 0, 16 / 9), /couldn't be read/);
  rmSync(dir, { recursive: true, force: true });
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

test('Settings → Cached files is for admins, and empties what it says', { skip }, async () => {
  for (const [m, path] of [['GET', '/api/settings/cache'], ['POST', '/api/settings/cache/clear'], ['POST', '/api/settings/cache/run'], ['POST', '/api/settings/cache']]) {
    assert.equal((await kid.call(path, { method: m, body: m === 'POST' ? {} : undefined })).status, 403, path);
  }
  const s = await admin.call('/api/settings/cache');
  assert.equal(s.status, 200);
  assert.equal(s.data.days, 60);
  assert.ok(s.data.areas.length >= 6);
  // Subtitles taken out of a file land in the cache; emptying it removes them, and they come back when asked for
  const subs = await admin.call('/api/play/movie/6/subs/e0.vtt', { raw: true });
  assert.equal(subs.status, 200);
  assert.ok((await admin.call('/api/settings/cache')).data.areas.find((a) => a.id === 'subs').files >= 1);
  const r = await admin.call('/api/settings/cache/clear', { method: 'POST', body: { id: 'subs' } });
  assert.ok(r.data.removed.files >= 1);
  assert.equal(r.data.areas.find((a) => a.id === 'subs').files, 0);
  assert.match(await (await admin.call('/api/play/movie/6/subs/e0.vtt', { raw: true })).text(), /^WEBVTT/, 'made again when asked for');
  assert.equal((await admin.call('/api/settings/cache/clear', { method: 'POST', body: { id: 'media' } })).status, 404);
  assert.equal((await admin.call('/api/settings/cache', { method: 'POST', body: { days: 5 } })).status, 400);
  assert.equal((await admin.call('/api/settings/cache', { method: 'POST', body: { days: 30 } })).data.days, 30);
  const run = await admin.call('/api/settings/cache/run', { method: 'POST' });
  assert.equal(run.status, 200);
  assert.ok(run.data.last && run.data.last.at);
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
  assert.equal(s.settings.previewsAhead, false, 'off unless turned on: made the first time something plays');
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
  // How much space they can use is a choice, and it shows in Settings → Cached files too
  assert.deepEqual([s.settings.previewsMB, s.previews.sizes[0], s.previews.free > 0], [2048, 1024, true]);
  assert.equal((await admin.call('/api/settings/convert', { method: 'POST', body: { previewsAhead: false, previewsMB: 10240 } })).data.settings.previewsMB, 10240);
  assert.equal((await admin.call('/api/settings/convert')).data.previews.limit, 10 * 1024 ** 3);
  assert.equal((await admin.call('/api/settings/cache')).data.areas.find((x) => x.id === 'bif').cap, 10 * 1024 ** 3);
});

test('each person picks how intros, credits and the next episode work; the player gets it with the plan', { skip }, async () => {
  const before = await kid.call('/api/play/episode/301');
  assert.equal(before.status, 200);
  assert.deepEqual(before.data.prefs, { skipIntro: 'button', skipCredits: 'button', autoplay: true, askAfter: 3, themeMusic: true, previews: true, nextBook: true });
  assert.ok('markers' in before.data, 'markers are part of the plan (null until the season has been looked at)');
  const saved = await kid.call('/api/me/play', { method: 'POST', body: { skipIntro: 'auto', autoplay: false, askAfter: 0 } });
  assert.deepEqual(saved.data.play, { skipIntro: 'auto', skipCredits: 'button', autoplay: false, askAfter: 0, themeMusic: true, previews: true, nextBook: true });
  assert.equal((await kid.call('/api/me/play', { method: 'POST', body: { skipIntro: 'sometimes' } })).status, 400);
  assert.equal((await kid.call('/api/me/play', { method: 'POST', body: { askAfter: 7 } })).status, 400);
  assert.equal((await kid.call('/api/me')).data.play.skipIntro, 'auto');
  assert.equal((await kid.call('/api/play/episode/301')).data.prefs.autoplay, false);
  // Someone else's choices are their own
  assert.equal((await admin.call('/api/play/episode/301')).data.prefs.skipIntro, 'button');
  // The next episode comes with its picture, for the Up next card
  const ep = await kid.call('/api/library/episode/301');
  assert.equal(ep.data.next.id, 302);
  assert.ok('still' in ep.data.next);
  // Settings → Video playback can turn finding them off, and shows how far it has got
  const conv = await admin.call('/api/settings/convert');
  assert.equal(conv.data.settings.markers, true);
  assert.equal(typeof conv.data.markers.files, 'number');
});

test('kids\' limits: a profile capped at a rating sees, plays and requests only what fits', { skip }, async () => {
  const people = (await admin.call('/api/people')).data.people;
  const jake = people.find((x) => x.username === 'jake');
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: 'toddlers' } })).status, 400);
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: 'kids', autoApprove: true } })).status, 200);
  assert.equal((await kid.call('/api/me')).data.user.limit, 'kids');

  const movies = (await kid.call('/api/library/movies')).data.items.map((x) => x.title);
  assert.ok(movies.includes('Paddington in Peru') && movies.includes('Wicked'), 'PG movies stay');
  assert.ok(!movies.includes('Outside'), 'unrated things are hidden from a limited profile');
  assert.equal((await kid.call('/api/library/shows')).data.items.length, 0, 'TV-MA shows are gone');
  assert.ok(!(await kid.call('/api/library/all')).data.items.some((x) => x.kind === 'show'));
  assert.equal((await kid.call('/api/library/show/10')).status, 403);
  assert.equal((await kid.call('/api/library/episode/301')).status, 403);
  assert.equal((await kid.call('/api/play/episode/301')).status, 403);
  assert.equal((await kid.call('/api/stream/episode/301', { raw: true })).status, 403, 'the file itself is refused too');
  assert.equal((await kid.call('/api/play/episode/301/hls/0.ts', { raw: true })).status, 403);
  assert.equal((await kid.call('/api/play/episode/301/thumb?t=0', { raw: true })).status, 403);
  assert.ok(!(await kid.call('/api/library/movie/2/similar')).data.items.some((x) => x.kind === 'show'));
  assert.equal((await kid.call('/api/play/movie/2')).status, 200, 'what fits still plays');

  // Search shows only what fits, and asking for something always waits for a grown-up
  const found = (await kid.call('/api/search?term=a&type=movie')).data.results.map((x) => x.title);
  assert.ok(!found.includes('Anora'));
  assert.equal((await kid.call('/api/list', { method: 'POST', body: { type: 'movie', extId: 1064213 } })).status, 403);
  const asked = await kid.call('/api/list', { method: 'POST', body: { type: 'movie', extId: 1184918 } });
  assert.equal(asked.status, 200);
  assert.equal(asked.data.request.status, 'pending', 'even with automatic approval on');

  // Admins are never limited, and taking the limit off brings everything back
  assert.equal((await admin.call('/api/library/show/10')).status, 200);
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: null, autoApprove: false } })).status, 200);
  assert.equal((await kid.call('/api/library/show/10')).status, 200);
});

test('trailers and extras next to the files: listed, played like any video, and kept from limited profiles', { skip }, async () => {
  const mx = await kid.call('/api/library/movie/2/extras');
  assert.equal(mx.status, 200);
  assert.deepEqual(mx.data.items.map((x) => [x.type, x.title]), [['trailer', 'Official Trailer'], ['featurette', 'Paddington in Peru']]);
  assert.equal(mx.data.youtube, 'NTvudSGfHRI', 'Radarr\'s YouTube trailer for when there is none on disk');
  const t = mx.data.items[0];
  assert.match(t.id, /^m2-[0-9a-f]{12}$/);
  const info = await kid.call(`/api/play/extra/${t.id}`);
  assert.equal(info.status, 200);
  assert.equal(info.data.markers, null);
  const file = await kid.call(`/api/stream/extra/${t.id}`, { raw: true, headers: { Range: 'bytes=0-9' } });
  assert.equal(file.status, 206);
  assert.equal((await kid.call(`/api/play/extra/${t.id}/thumb?t=0`, { raw: true })).status, 200);
  assert.equal((await kid.call('/api/stream/extra/m2-000000000000', { raw: true })).status, 404, 'made-up ids find nothing');
  // A whole row of them is asked for at once: every one gets its picture, two at a time (more than two used to be turned away)
  const row = await Promise.all([10, 20, 30, 40, 50, 60].map((at) => kid.call(`/api/play/extra/${t.id}/thumb?t=${at}`, { raw: true })));
  assert.deepEqual(row.map((r) => r.status), [200, 200, 200, 200, 200, 200]);

  const sx = await kid.call('/api/library/show/10/extras');
  assert.deepEqual(sx.data.items.map((x) => [x.type, x.title, x.season]), [['behindthescenes', 'In the Kitchen', 4]]);
  assert.equal((await kid.call('/api/library/movie/5/extras')).data.items.length, 0);

  // A profile capped below TV-MA gets nothing from The Bear's folder, by list or by id
  const jake = (await admin.call('/api/people')).data.people.find((x) => x.username === 'jake');
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: 'kids' } })).status, 200);
  assert.equal((await kid.call('/api/library/show/10/extras')).status, 403);
  assert.equal((await kid.call(`/api/stream/extra/${sx.data.items[0].id}`, { raw: true })).status, 403);
  assert.equal((await kid.call('/api/library/movie/2/extras')).status, 200);
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: null } })).status, 200);
});

test('casting: a key lets a Chromecast or Apple TV fetch one video, and nothing else', { skip }, async () => {
  const r = await kid.call('/api/cast/movie/2', { method: 'POST' });
  assert.equal(r.status, 200);
  const k = r.data.key;
  assert.match(k, /^c[\w-]{30,}$/);
  const tvGet = (path, headers = {}) => fetch(`${base}${path}`, { headers }); // no cookie, like the TV
  const file = await tvGet(`/api/stream/movie/2?k=${k}`, { Range: 'bytes=0-9' });
  assert.equal(file.status, 206);
  assert.equal(file.headers.get('access-control-allow-origin'), '*', 'the Chromecast\'s player reads it from another page');
  const master = await tvGet(`/api/play/movie/2/hls/master.m3u8?audio=0&k=${k}`);
  assert.equal(master.status, 200);
  assert.ok((await master.text()).includes(`k=${k}`), 'the playlist hands the key on to its parts');
  assert.equal((await tvGet(`/api/play/movie/2/subs/x0.vtt?k=${k}`)).status, 200);
  assert.equal((await tvGet(`/api/stream/movie/5?k=${k}`)).status, 401, 'only that one video');
  assert.equal((await tvGet(`/api/library/movies?k=${k}`)).status, 401, 'and only its media');
  assert.equal((await tvGet(`/api/stream/movie/2?k=c${'x'.repeat(32)}`)).status, 401);
  assert.equal((await tvGet('/api/stream/movie/2')).status, 401);

  // Kids' limits: no key for what the profile can't see
  const jake = (await admin.call('/api/people')).data.people.find((x) => x.username === 'jake');
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: 'kids' } })).status, 200);
  assert.equal((await kid.call('/api/cast/episode/301', { method: 'POST' })).status, 403);
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: null } })).status, 200);
});

test('downloads for offline: an MP4 goes as it is, anything else is made into one for phones, once', { skip }, async () => {
  const mp4 = await kid.call('/api/offline/movie/2?height=720');
  assert.equal(mp4.data.state, 'ready');
  assert.equal(mp4.data.asIs, true);
  const real = readFileSync(join(media.movies, MOVIE_FILES[2].replace('/data/movies/', '')));
  const got = await kid.call('/api/offline/movie/2/file?height=720', { raw: true });
  assert.equal(got.status, 200);
  assert.equal(Number(got.headers.get('content-length')), real.length);
  await got.arrayBuffer();
  // In pieces, each a file of its own, as long as it's still the same file
  const { PIECE } = await import('../src/offline.js');
  assert.equal(mp4.data.piece, PIECE);
  const piece = await kid.call(`/api/offline/movie/2/file?height=720&v=${mp4.data.v}&part=0`, { raw: true });
  assert.equal(piece.status, 200);
  assert.deepEqual(Buffer.from(await piece.arrayBuffer()), real.subarray(0, PIECE));
  assert.equal((await kid.call(`/api/offline/movie/2/file?height=720&v=${mp4.data.v}&part=1`, { raw: true })).status, 404);
  assert.equal((await kid.call(`/api/offline/movie/2/file?height=720&v=${mp4.data.v}&part=x`, { raw: true })).status, 404);
  assert.equal((await kid.call('/api/offline/movie/2/file?height=720&v=old&part=0', { raw: true })).status, 409);

  // The Bear is MKV: nothing yet, then converting, then ready
  assert.equal((await kid.call('/api/offline/episode/301?height=480')).data.state, 'none');
  assert.equal((await kid.call('/api/offline/episode/301/file?height=480', { raw: true })).status, 409);
  const started = await kid.call('/api/offline/episode/301', { method: 'POST', body: { height: 480 } });
  assert.ok(['queued', 'converting'].includes(started.data.state), JSON.stringify(started.data));
  assert.ok(started.data.estimate > 0);
  let st;
  for (let i = 0; i < 150; i++) {
    st = (await kid.call('/api/offline/episode/301?height=480')).data;
    if (st.state === 'ready' || st.state === 'failed') break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(st.state, 'ready', JSON.stringify(st));
  assert.equal(st.asIs, false);
  const f = await kid.call('/api/offline/episode/301/file?height=480', { raw: true, headers: { Range: 'bytes=0-99' } });
  assert.equal(f.status, 206);
  const whole = Buffer.from(await (await kid.call('/api/offline/episode/301/file?height=480', { raw: true })).arrayBuffer());
  const out = join(mkdtempSync(join(tmpdir(), 'sb-off-')), 'ep.mp4');
  writeFileSync(out, whole);
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out]).toString());
  assert.deepEqual(info.streams.map((x) => x.codec_name).sort(), ['aac', 'h264']);
  assert.match(info.format.format_name, /mp4/);
  // A second phone asking gets the same copy straight away
  assert.equal((await admin.call('/api/offline/episode/301', { method: 'POST', body: { height: 480 } })).data.state, 'ready');

  // Who hears that it's done: devices that asked and aren't looking anymore. Not one that asks again, or stopped.
  const off = await import('../src/offline.js');
  const lib = await import('../src/library.js');
  off._setTellWait(400);
  const file = await lib.fileFor('episode', 301);
  const heard = [];
  const from = (device) => ({ device, send: (ok) => heard.push(`${device} ${ok}`) });
  await off.status(file, { height: 720, start: true, tell: from('away') });
  await off.status(file, { height: 720, tell: from('open') });
  await off.status(file, { height: 720, tell: from('stopped') });
  await off.status(file, { height: 720, tell: from('stopped'), quiet: true });
  for (let i = 0; i < 300; i++) {
    if ((await off.status(file, { height: 720, tell: from('open') })).state === 'ready') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 700));
  assert.deepEqual(heard, ['away true']);

  // Stopping one stops ffmpeg and lets the next start, but not while another device wants it
  const long = join(mkdtempSync(join(tmpdir(), 'sb-long-')), 'long.mkv');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=60', '-c:v', 'mpeg4', '-q:v', '3', '-y', long]);
  const big = { path: long, size: 1, mtime: 1, ext: '.mkv' };
  const at = (height, o) => off.status(big, { height, ...o });
  assert.equal((await at(1080, { start: true, who: 'phone' })).state, 'converting');
  const second = await off.status({ ...big, mtime: 2 }, { height: 480, start: true, who: 'other' });
  assert.equal(second.state, 'queued');
  assert.equal(second.ahead, 1);
  await at(1080, { start: true, who: 'tablet' });
  assert.equal((await at(1080, { who: 'phone', drop: true })).state, 'converting', 'the tablet still wants it');
  const proc = [...off._jobs.values()].find((x) => x.state === 'converting').proc;
  assert.equal((await at(1080, { who: 'tablet', drop: true })).state, 'none');
  await new Promise((r) => { if (proc.signalCode) r(); else proc.on('close', r); });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await off.status({ ...big, mtime: 2 }, { height: 480 })).state, 'converting', 'the next one starts');
  assert.equal((await off.status({ ...big, mtime: 2 }, { height: 480, who: 'other', drop: true })).state, 'none');
  // Another size of the same video: the old one makes room by itself, also when the phone never got to say stop
  await at(1080, { start: true, who: 'phone' });
  await at(480, { start: true, who: 'phone' });
  assert.equal((await at(1080)).state, 'none');
  for (let i = 0; i < 50 && (await at(480)).state !== 'converting'; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal((await at(480)).state, 'converting');
  assert.equal((await at(480, { who: 'phone', drop: true })).state, 'none');
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual([...off._jobs.keys()], []);

  // How fast a conversion goes, and how long it still takes
  const { pace } = await import('../src/offline.js');
  assert.deepEqual(pace([{ at: 0, done: 0 }, { at: 10000, done: 30 }], 90, 10000), { speed: 3, left: 20 });
  assert.deepEqual(pace([{ at: 0, done: 0 }, { at: 1000, done: 30 }], 90, 1000), { speed: null, left: null }, 'too early to say');
  assert.deepEqual(pace([{ at: 0, done: 0 }, { at: 10000, done: 30 }], 90, 25000), { speed: null, left: null }, 'ffmpeg went quiet');
  assert.deepEqual(pace([], 90), { speed: null, left: null });

  // A small disk: old copies make room, what a phone is fetching stays, and a full disk is said plainly
  const { utimesSync, existsSync, readdirSync } = await import('node:fs');
  const store2 = await import('../src/store.js');
  const cdir = join(store2.configDir, 'cache', 'offline');
  const GBs = 1024 ** 3;
  const oldCopy = join(cdir, 'old.mp4');
  writeFileSync(oldCopy, 'x'.repeat(1000));
  utimesSync(oldCopy, new Date(Date.now() - 864e5), new Date(Date.now() - 864e5));
  writeFileSync(join(cdir, 'cut.mp4.part'), 'half');
  let undo = off._setDisk(() => ({ free: existsSync(oldCopy) ? GBs : 9 * GBs, total: 16 * GBs }));
  const before = readdirSync(cdir).filter((n) => n.endsWith('.mp4')).length;
  await at(480, { start: true, who: 'phone' });
  for (let i = 0; i < 40 && existsSync(oldCopy); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(existsSync(oldCopy), false, 'the oldest copy made room');
  assert.equal(readdirSync(cdir).filter((n) => n.endsWith('.mp4')).length, before - 1, 'and only that one');
  assert.equal(existsSync(join(cdir, 'cut.mp4.part')), false, 'half-made leftovers go too');
  assert.equal((await at(480)).state, 'converting');
  undo();
  undo = off._setDisk(() => ({ free: 0.3 * GBs, total: 8 * GBs })); // something else fills the disk meanwhile
  let end;
  for (let i = 0; i < 60; i++) { end = await at(480); if (end.state === 'failed') break; await new Promise((r) => setTimeout(r, 100)); }
  assert.match(end.error, /^Your server's disk is full \(307 MB free\)/);
  assert.equal(readdirSync(cdir).filter((n) => n.endsWith('.part')).length, 0, 'nothing half-made is left');
  await at(1080, { start: true, who: 'phone' });
  await new Promise((r) => setTimeout(r, 200));
  assert.match((await at(1080)).error, /disk is full/, 'it says so before converting for nothing');
  const bell = (await admin.call('/api/settings/cache')).data.disk;
  assert.deepEqual(bell, { free: 0.3 * GBs, total: 8 * GBs });
  undo();
  off._jobs.clear();

  // Sonarr is busy for a moment: that isn't "no file", and a download that's going keeps going
  mocks.state.sonarrBusy = true;
  off._forgetFiles(120000);
  assert.equal((await kid.call('/api/offline/episode/301?height=480')).data.state, 'ready');
  const unknown = await kid.call('/api/offline/episode/302?height=480');
  assert.ok(unknown.status >= 502, `the phone waits and asks again (${unknown.status} ${unknown.data.error})`);
  mocks.state.sonarrBusy = false;
  assert.equal((await kid.call('/api/offline/episode/302?height=480')).status, 200);

  // Kids' limits cover downloads too
  const jake = (await admin.call('/api/people')).data.people.find((x) => x.username === 'jake');
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: 'kids' } })).status, 200);
  assert.equal((await kid.call('/api/offline/episode/301/file?height=480', { raw: true })).status, 403);
  assert.equal((await kid.call('/api/offline/episode/301', { method: 'POST', body: { height: 480 } })).status, 403);
  assert.equal((await admin.call(`/api/people/${jake.id}`, { method: 'POST', body: { limit: null } })).status, 200);
});

test('photos: folders become a timeline by date taken and albums, with previews, originals and admin-only folders', { skip }, async () => {
  const { makePhotos } = await import('./photofix.js');
  const root = makePhotos(mkdtempSync(join(tmpdir(), 'sb-photos-')));
  const priv = makePhotos(mkdtempSync(join(tmpdir(), 'sb-photos2-')));
  assert.equal((await kid.call('/api/me')).data.photos, false);
  const bad = await admin.call('/api/settings/photos', { method: 'POST', body: { folders: [{ path: '/no/such/folder' }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /can't see/);
  const save = await admin.call('/api/settings/photos', { method: 'POST', body: { folders: [{ path: root, name: 'Family photos' }, { path: priv, name: 'Private', who: 'admins' }] } });
  assert.equal(save.status, 200);
  assert.equal((await admin.call('/api/settings/photos/rescan', { method: 'POST' })).status, 200);
  assert.equal((await kid.call('/api/me')).data.photos, true);

  const home = await kid.call('/api/photos/home');
  assert.equal(home.status, 200);
  assert.equal(home.data.total, 5, '4 pictures and a video; .hidden and notes.txt skipped');
  assert.equal(home.data.videos, 1);
  assert.deepEqual(home.data.albums.map((a) => a.name), ['Family photos'], 'the admin-only folder is hidden from members');
  assert.equal((await admin.call('/api/photos/home')).data.albums.length, 2);
  assert.deepEqual(home.data.months.map((m) => m.m), ['2024-06', '2024-05', '2023-07', '2022-01']);

  const tl = await kid.call('/api/photos/timeline?limit=10');
  assert.deepEqual(tl.data.items.map((x) => x.name), ['clip.mp4', 'garden.jpg', 'IMG_0002.JPG', 'IMG_0001.jpg', 'drawing.png'], 'newest first, by EXIF date, video creation time, or file date');
  assert.equal(tl.data.items[0].v, true);
  assert.equal(tl.data.items[0].dur, 3);
  assert.equal(new Date(tl.data.items[3].t).toISOString(), '2023-07-04T15:00:00.000Z', 'EXIF time is local time (Chicago)');
  const jump = await kid.call('/api/photos/timeline?month=2023-07&limit=1');
  assert.equal(jump.data.items[0].name, 'IMG_0002.JPG');

  const fam = home.data.albums[0].id;
  const top = await kid.call(`/api/photos/album/${fam}`);
  assert.deepEqual(top.data.dirs.map((d) => [d.name, d.count]), [['Family', 3], ['Holidays', 2]]);
  assert.equal(top.data.items.length, 0);
  const beach = await kid.call(`/api/photos/album/${fam}?path=${encodeURIComponent('Holidays/2023 Beach')}`);
  assert.deepEqual(beach.data.items.map((x) => x.name), ['IMG_0001.jpg', 'IMG_0002.JPG'], 'albums go oldest first');
  assert.deepEqual(beach.data.crumbs.map((c) => c.name), ['Family photos', 'Holidays', '2023 Beach']);
  assert.equal((await kid.call(`/api/photos/album/${fam}?path=..%2F..`)).status, 404);
  const privId = (await admin.call('/api/photos/home')).data.albums.find((a) => a.name === 'Private').id;
  assert.equal((await kid.call(`/api/photos/album/${privId}`)).status, 404);

  const sideways = beach.data.items[1];
  const info = await kid.call(`/api/photos/info/${sideways.id}`);
  assert.equal(info.data.cam, 'Testcam Pixel 9');
  assert.equal(info.data.album, 'Family photos');
  const th = await kid.call(`/api/photos/thumb/${sideways.id}`, { raw: true });
  assert.equal(th.status, 200);
  assert.equal(th.headers.get('content-type'), 'image/jpeg');
  const thumbFile = join(tmpdir(), `sb-th-${process.pid}.jpg`);
  writeFileSync(thumbFile, Buffer.from(await th.arrayBuffer()));
  const dims = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', thumbFile]).toString().trim();
  assert.equal(dims, '240,320', 'turned upright by its EXIF orientation');
  const vt = await kid.call(`/api/photos/thumb/${tl.data.items[0].id}?size=l`, { raw: true });
  assert.equal(vt.status, 200, 'a video gets a still too');
  const orig = await kid.call(`/api/photos/file/${sideways.id}?dl=1`, { raw: true });
  assert.equal(orig.status, 200);
  assert.match(orig.headers.get('content-disposition'), /attachment; filename="IMG_0002.JPG"/);
  assert.equal(Buffer.from(await orig.arrayBuffer()).length, readFileSync(join(root, 'Holidays/2023 Beach/IMG_0002.JPG')).length);
  const range = await kid.call(`/api/photos/file/${tl.data.items[0].id}`, { raw: true, headers: { Range: 'bytes=0-99' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-type'), 'video/mp4');
  const privItem = (await admin.call('/api/photos/timeline?limit=50')).data.items.find((x) => !tl.data.items.some((y) => y.id === x.id));
  assert.equal((await kid.call(`/api/photos/thumb/${privItem.id}`, { raw: true })).status, 404, 'members can\'t fetch admin-only pictures');
  assert.equal((await new (client)().call('/api/photos/timeline')).status, 401);
});
