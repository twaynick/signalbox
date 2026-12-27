// Background work (fast-forward previews made ahead) must not keep the CPU busy forever:
// it stops when the previews folder is nearly full, doesn't retry files that failed,
// waits while someone watches something converted, and runs at the lowest priority.
// Run: node --test tests/background.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasFfmpeg } from './media.js';

const CONFIG = mkdtempSync(join(tmpdir(), 'sb-bg-'));
const MEDIA = mkdtempSync(join(tmpdir(), 'sb-bg-media-'));
process.env.SB_CONFIG_DIR = CONFIG;
process.env.SB_BIF_CACHE_MB = '0.05'; // about 52 KB, so two small previews fill it
process.env.SB_AHEAD_WAIT_MS = '200';
const skip = !hasFfmpeg();

let bif;
let store;
const clips = [];
before(async () => {
  store = await import('../src/store.js');
  store.load();
  bif = await import('../src/bif.js');
  if (skip) return;
  for (let i = 0; i < 5; i++) {
    const p = join(MEDIA, `clip${i}.mp4`);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=10:duration=${40 + i}`, '-c:v', 'libx264', '-g', '20', '-pix_fmt', 'yuv420p', '-y', p]);
    clips.push({ path: p, mtime: statSync(p).mtimeMs });
  }
});
after(() => { rmSync(CONFIG, { recursive: true, force: true }); rmSync(MEDIA, { recursive: true, force: true }); });

const pass = (files) => new Promise((resolve) => {
  let i = 0;
  bif.makeAhead({ total: files.length, async next() { return i < files.length ? files[i++] : null; } });
  const t = setInterval(() => { if (!bif.aheadStatus().on && !bif.aheadStatus().building) { clearInterval(t); resolve(bif.aheadStatus()); } }, 50);
});

test('the library pass stops when the previews folder is nearly full, instead of trimming and making them again', { skip }, async () => {
  const one = (await pass(clips.slice(0, 1)));
  assert.equal(one.made, 1);
  const st = await pass(clips);
  assert.equal(st.full, true, 'says it stopped because the folder is full');
  assert.ok(st.checked < clips.length, `stopped early (${st.checked} of ${clips.length} checked)`);
  // Nothing it made was trimmed away again
  const again = await pass(clips);
  assert.equal(again.made, 0, 'the next pass makes nothing again');
  assert.equal(again.full, true);
});

test('a file ffmpeg can\'t read is skipped by later passes until it changes', { skip }, async () => {
  const bad = join(MEDIA, 'broken.mkv');
  writeFileSync(bad, Buffer.alloc(5000, 7));
  rmSync(join(CONFIG, 'cache', 'bif'), { recursive: true, force: true });
  mkdirSync(join(CONFIG, 'cache', 'bif'), { recursive: true });
  const file = { path: bad, mtime: 1 };
  const first = await pass([file]);
  assert.equal(first.failed, 1);
  assert.ok(existsSync(join(CONFIG, 'cache', 'bif', 'failed.json')));
  const t0 = Date.now();
  const second = await pass([file]);
  assert.equal(second.failed, 1, 'counted as failed');
  assert.ok(Date.now() - t0 < 1000, 'without running ffmpeg again');
  // A play doesn't retry it straight away either
  assert.equal(await bif.start(file), null);
  // Replaced by a new copy: tried again
  const third = await pass([{ path: bad, mtime: 2 }]);
  assert.equal(third.failed, 1);
});

test('the size chosen in Settings is the limit, and the library pass leaves room on the disk', { skip }, async () => {
  const transcode = await import('../src/transcode.js');
  const cleanup = await import('../src/cleanup.js');
  const MB = 1024 * 1024;
  const area = () => cleanup.status().areas.find((a) => a.id === 'bif').cap;
  assert.equal(bif.capBytes(), 0.05 * MB, 'SB_BIF_CACHE_MB until one is chosen');
  // Saving something else, with the size as the page sends it, leaves SB_BIF_CACHE_MB in charge
  transcode.saveSettings({ previewsMB: 0.05, maxHeight: 720 });
  assert.equal(store.get().playback.convert.previewsMB, undefined);
  const st = await pass(clips);
  assert.equal(st.full, true);
  transcode.saveSettings({ previewsMB: 5120 });
  bif.limitChanged();
  assert.deepEqual([bif.capBytes(), area(), bif.aheadStatus().limit, bif.aheadStatus().full], [5120 * MB, 5120 * MB, 5120 * MB, false]);
  transcode.saveSettings({ previewsMB: 77 });
  transcode.saveSettings({ markers: false });
  assert.equal(bif.capBytes(), 5120 * MB, 'an odd size is ignored, and other changes keep the chosen one');
  // A nearly full disk stops the pass
  process.env.SB_KEEP_FREE_MB = '999999999999';
  const low = await pass(clips);
  assert.deepEqual([low.disk, low.full, low.made], [true, false, 0]);
  delete process.env.SB_KEEP_FREE_MB;
  const rest = await pass(clips);
  assert.ok(rest.made > 0, 'with more room, the rest are made');
  assert.equal(rest.full || rest.disk, false);
  const dir = join(CONFIG, 'cache', 'bif');
  const size = () => readdirSync(dir).filter((n) => n.endsWith('.bif')).reduce((a, n) => a + statSync(join(dir, n)).size, 0);
  assert.ok(size() > 0.05 * MB);
  // A smaller one is kept to right away
  delete store.get().playback.convert.previewsMB;
  bif.limitChanged();
  assert.ok(size() <= 0.05 * MB && size() > 0);
});

test('previews never repeat one picture for the rest of a video', { skip }, async () => {
  const transcode = await import('../src/transcode.js');
  transcode.saveSettings({ previewsMB: 1024 });
  const clip = (name, args) => {
    const p = join(MEDIA, name);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=10:duration=100', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', ...args, '-y', p]);
    return { path: p, mtime: statSync(p).mtimeMs };
  };
  // One keyframe in the whole file: every frame is looked at instead
  const one = clip('onekey.mkv', ['-g', '99999', '-sc_threshold', '0']);
  const frames = bif.unpack(readFileSync(await bif.start(one)));
  assert.equal(frames.length, 10);
  assert.ok(new Set(frames.map((f) => f.jpeg.toString('base64'))).size === 10, 'a different picture in each slot');
  // Half a file (ffmpeg calls that fine): no previews instead of wrong ones
  const whole = clip('whole.mkv', ['-g', '20']);
  const cut = join(MEDIA, 'cut.mkv');
  const bytes = readFileSync(whole.path);
  writeFileSync(cut, bytes.subarray(0, bytes.length / 2));
  await assert.rejects(bif.start({ path: cut, mtime: 1 }), /seconds in a row have no picture/);
  assert.equal(await bif.start({ path: cut, mtime: 1 }), null, 'and it is not tried again right away');
});

test('ffmpeg can be kept from reading faster than a limit', { skip: skip || process.platform !== 'linux' }, async () => {
  const transcode = await import('../src/transcode.js');
  const raw = join(MEDIA, 'raw.y4m');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=10:duration=9', '-pix_fmt', 'yuv420p', '-y', raw]);
  const mb = (statSync(raw).size * 30) / 1048576; // about 900
  const time = async (o) => { const t = Date.now(); assert.equal((await transcode.ffmpeg(['-stream_loop', '29', '-i', raw, '-f', 'null', '-'], 30000, o)).ok, true); return Date.now() - t; };
  // Half the exact time is enough: what it reads between two looks isn't held back, and that's a lot on a fast machine
  const paced = await time({ maxRead: 250 * 1048576 });
  assert.ok(paced > (mb / 250) * 500, `${Math.round(mb)} MB took ${paced} ms`);
});

test('background ffmpeg runs at the lowest CPU priority', { skip }, async () => {
  const transcode = await import('../src/transcode.js');
  const { spawn } = await import('node:child_process');
  const p = spawn('sleep', ['2']);
  transcode.lowPriority(p.pid);
  const nice = Number(readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' ')[16]);
  p.kill();
  assert.equal(nice, 19);
});
