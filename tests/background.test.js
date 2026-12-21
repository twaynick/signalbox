// Background work (fast-forward previews made ahead) must not keep the CPU busy forever:
// it stops when the previews folder is nearly full, doesn't retry files that failed,
// waits while someone watches something converted, and runs at the lowest priority.
// Run: node --test tests/background.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
const clips = [];
before(async () => {
  const store = await import('../src/store.js');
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

test('background ffmpeg runs at the lowest CPU priority', { skip }, async () => {
  const transcode = await import('../src/transcode.js');
  const { spawn } = await import('node:child_process');
  const p = spawn('sleep', ['2']);
  transcode.lowPriority(p.pid);
  const nice = Number(readFileSync(`/proc/${p.pid}/stat`, 'utf8').split(') ')[1].split(' ')[16]);
  p.kill();
  assert.equal(nice, 19);
});
