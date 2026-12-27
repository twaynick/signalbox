// Cached files: the regular clean-up, emptying caches, memory caches that don't pile up,
// and HLS conversions that pause instead of filling the temp folder.
// Run: node --test tests/cleanup.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasFfmpeg } from './media.js';

const CONFIG = mkdtempSync(join(tmpdir(), 'sb-clean-'));
const HLS = mkdtempSync(join(tmpdir(), 'sb-clean-hls-'));
process.env.SB_CONFIG_DIR = CONFIG;
process.env.SB_HLS_DIR = HLS;
process.env.SB_HLS_AHEAD = '4';

let store, cleanup, util, transcode;
const DAY = 24 * 3600e3;
const put = (path, bytes, ageMs = 0) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, Buffer.alloc(bytes, 1));
  if (ageMs) { const t = new Date(Date.now() - ageMs); utimesSync(path, t, t); }
  return path;
};
const cache = (...p) => join(CONFIG, 'cache', ...p);

before(async () => {
  store = await import('../src/store.js');
  store.load();
  cleanup = await import('../src/cleanup.js');
  util = await import('../src/util.js');
  transcode = await import('../src/transcode.js');
});
after(() => { transcode.stopAllHls(); rmSync(CONFIG, { recursive: true, force: true }); rmSync(HLS, { recursive: true, force: true }); });

test('the clean-up removes leftovers and files nobody used for a while, and keeps the rest', () => {
  const oldTrailer = put(cache('trailers', 'oldoldoldol.mp4'), 1000, 100 * DAY);
  const newTrailer = put(cache('trailers', 'newnewnewne.mp4'), 1000);
  const deadPart = put(cache('trailers', 'abcabcabcab.part-123.mp4'), 500, 2 * 3600e3);
  const livePart = put(cache('trailers', 'defdefdefde.part-123.mp4'), 500);
  const oldSubs = put(cache('subs', 'a.vtt'), 10, 70 * DAY);
  const oldBif = put(cache('bif', 'a-2.bif'), 10, 400 * DAY); // previews only go by size
  const halfOffline = put(cache('offline', 'm1-720.mp4.part'), 10, 3 * 3600e3);
  const meta = put(cache('photos', 'meta.json'), 10, 400 * DAY); // not a thumbnail: left alone
  const deadHls = join(HLS, 'sb-hls-dead'); put(join(deadHls, '7.ts'), 2000, 20 * 60e3); utimesSync(deadHls, new Date(Date.now() - 20 * 60e3), new Date(Date.now() - 20 * 60e3));
  const freshHls = join(HLS, 'sb-hls-fresh'); put(join(freshHls, '1.ts'), 10);
  const deadBif = join(HLS, 'sb-bif-dead'); put(join(deadBif, '1.jpg'), 10); utimesSync(deadBif, new Date(Date.now() - 2 * 3600e3), new Date(Date.now() - 2 * 3600e3));
  const other = join(HLS, 'something-else'); mkdirSync(other); utimesSync(other, new Date(0), new Date(0));

  const r = cleanup.run();
  assert.equal(existsSync(oldTrailer), false, 'unused for 100 days');
  assert.equal(existsSync(newTrailer), true);
  assert.equal(existsSync(deadPart), false, 'a download a restart cut short');
  assert.equal(existsSync(livePart), true, 'a download still being written');
  assert.equal(existsSync(oldSubs), false);
  assert.equal(existsSync(oldBif), true, 'fast-forward previews are made ahead on purpose');
  assert.equal(existsSync(halfOffline), false);
  assert.equal(existsSync(meta), true);
  assert.equal(existsSync(deadHls), false, 'a conversion folder left in /tmp by a restart');
  assert.equal(existsSync(freshHls), true, 'might still be in use');
  assert.equal(existsSync(deadBif), false);
  assert.equal(existsSync(other), true, 'not ours');
  assert.equal(r.files, 6);
  assert.ok(r.bytes >= 1000 + 500 + 10 + 10 + 2000 + 10, `counted ${r.bytes} bytes`);
  assert.deepEqual(store.get().cache.last.files, 6);
});

test('"Never" keeps old files; caches are trimmed to their limit, least used first', () => {
  cleanup.save({ days: 0 });
  const ancient = put(cache('subs', 'ancient.vtt'), 10, 900 * DAY);
  cleanup.run();
  assert.equal(existsSync(ancient), true);
  assert.throws(() => cleanup.save({ days: 7 }), /listed choices/);
  cleanup.save({ days: 60 });
  // Over the limit: a lowered SB_..._CACHE_MB takes effect at the next clean-up
  const area = cleanup.AREAS.find((a) => a.id === 'books');
  const cap = area.cap;
  area.cap = () => 2500;
  const a = put(cache('books', 'a.epub'), 1000, 3 * DAY);
  const b = put(cache('books', 'b.epub'), 1000, 2 * DAY);
  const c = put(cache('books', 'c.epub'), 1000, 1 * DAY);
  cleanup.run();
  area.cap = cap;
  assert.deepEqual([a, b, c].map(existsSync), [false, true, true]);
});

test('Settings → Cached files: sizes, emptying one cache or all of them', () => {
  put(cache('subs', 'x.vtt'), 100);
  put(cache('subs', 'y.vtt'), 100);
  put(cache('trailers', 'busybusybus.part-9.mp4'), 100);
  const s = cleanup.status();
  assert.deepEqual(s.areas.map((x) => x.id), ['trailers', 'offline', 'bif', 'photos', 'subs', 'links', 'themes', 'books']);
  const subs = s.areas.find((x) => x.id === 'subs');
  assert.equal(subs.files, 2); // ancient.vtt went in the last clean-up
  assert.ok(subs.cap > 0);
  assert.equal(s.areas.find((x) => x.id === 'trailers').files, 1, 'half-made files aren\'t counted');
  assert.ok(s.memory.rss > 0);
  const r = cleanup.clear('subs');
  assert.equal(r.removed.files, 2);
  assert.deepEqual(readdirSync(cache('subs')), []);
  assert.throws(() => cleanup.clear('nope'), /Unknown cache/);
  cleanup.clear('all');
  assert.deepEqual(readdirSync(cache('trailers')).sort(), ['busybusybus.part-9.mp4', 'defdefdefde.part-123.mp4'], 'what is being made right now stays');
  assert.equal(cleanup.status().areas.reduce((x, a) => x + a.files, 0), 0);
});

test('remembered results don\'t pile up: expired ones go, and there is a ceiling', async () => {
  let calls = 0;
  const f = util.cached(50, async (x) => { calls++; return x * 2; });
  for (let i = 0; i < 100; i++) await f(i);
  assert.equal(f.size(), 100);
  await new Promise((r) => setTimeout(r, 60));
  await f(1000);
  assert.equal(f.size(), 1, 'the 100 expired ones were swept');
  // Straight away, before its 50 ms run out (a slow CI runner can take longer than that for the loop below)
  assert.equal(await f(1000), 2000);
  assert.equal(calls, 101, 'a fresh result is still answered from memory');
  const g = util.cached(3600e3, async (x) => x);
  for (let i = 0; i < 1100; i++) await g(i);
  assert.ok(g.size() <= 1000, `size ${g.size()}`);
});

const skip = !hasFfmpeg() && 'ffmpeg is needed';
test('HLS: ffmpeg pauses when it gets far ahead of the viewer, and carries on when they catch up', { skip, timeout: 60000 }, async () => {
  const src = join(CONFIG, 'long.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=22050',
    '-t', '600', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '24', '-c:a', 'aac', '-b:a', '32k', src]);
  const p = { duration: 600, video: { width: 160, height: 90, codec: 'h264' }, audio: [{ codec: 'aac', channels: 1 }] };
  const user = { id: 1, username: 'tanner' };
  const ask = async (n) => {
    const res = new PassThrough();
    res.writeHead = () => {};
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    const ended = new Promise((r) => res.on('end', r));
    await transcode.hlsSegment({ destroyed: false }, res, { key: 'test', user, file: { path: src, mtime: 1 }, p, n, audio: 0, height: 90, title: 'Long' });
    await ended;
    return Buffer.concat(chunks).length;
  };
  const dir = () => transcode.hlsDirs()[0];
  const state = () => {
    for (const pid of readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
      try {
        if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(dir())) return readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1][0];
      } catch { /* gone */ }
    }
    return null;
  };
  assert.ok(await ask(0) > 0);
  const parts = () => readdirSync(dir()).filter((x) => /^\d+\.ts$/.test(x)).map((x) => Number(x.slice(0, -3)));
  for (let i = 0; i < 100 && Math.max(-1, ...parts()) < 6; i++) await new Promise((r) => setTimeout(r, 50)); // far faster than real time
  assert.ok(await ask(1) > 0);
  assert.equal(state(), 'T', 'stopped while far ahead');
  const before = Math.max(...parts());
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(Math.max(...parts()), before, 'no more parts while paused');
  assert.ok(before < 100, `stopped at part ${before} of 100, not the whole video`);
  // The viewer catches up: ffmpeg wakes up again
  assert.ok(await ask(before - 1) > 0);
  assert.notEqual(state(), 'T');
  await new Promise((r) => setTimeout(r, 1000));
  assert.ok(Math.max(...parts()) > before, 'more parts are made after waking');
  transcode.stopAllHls();
});

test('fast-forward previews of files that left the library go after a full pass, but not after a partial one', async () => {
  const bif = await import('../src/bif.js');
  const { createHash } = await import('node:crypto');
  const pathOf = (f) => cache('bif', `${createHash('sha1').update(`${f.path}|${f.mtime}`).digest('hex')}-2.bif`);
  const files = [{ path: '/m/a.mkv', mtime: 1 }, { path: '/m/b.mkv', mtime: 2 }];
  const kept = files.map((f) => put(pathOf(f), 10, 30 * DAY));
  const pass = (complete) => new Promise((resolve) => {
    let i = 0;
    bif.makeAhead({ total: 2, complete, async next() { if (i < files.length) return files[i++]; setImmediate(resolve); return null; } });
  });
  const gone = put(cache('bif', 'gone-2.bif'), 10, 30 * DAY);
  const recent = put(cache('bif', 'recent-2.bif'), 10); // made on demand before the pass reached its file
  const older = put(cache('bif', 'older.bif'), 10); // made by 0.103.10 or before
  await pass(false); // Radarr didn't answer: nothing can be called gone
  bif.pruneMissing();
  assert.equal(existsSync(gone), true);
  assert.equal(existsSync(older), false, 'ones from an older version are made again');
  await pass(true);
  const r = bif.pruneMissing();
  assert.equal(existsSync(gone), false);
  assert.equal(existsSync(recent), true);
  assert.deepEqual(kept.map(existsSync), [true, true]);
  assert.equal(r.files, 1);
});
