// Skip intro / Skip credits: SignalBox finds the theme song episodes share, chapters named Intro or
// Credits, and end credits on screen. Run: node --test tests/markers.test.js   (needs ffmpeg)

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasFfmpeg, longEpisode, LONG } from './media.js';

const skip = !hasFfmpeg() && 'ffmpeg is needed';
process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-markers-'));
const dir = mkdtempSync(join(tmpdir(), 'sb-eps-'));
let markers;

const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const THEME = "aevalsrc='0.3*sin(2*PI*(220+110*floor(mod(t*4,6)))*t)+0.2*sin(2*PI*(330+55*floor(mod(t*3,5)))*t)':s=22050:d=20";
const ENDING = "aevalsrc='0.3*sin(2*PI*(500-60*floor(mod(t*2,4)))*t)+0.2*sin(2*PI*(170+40*floor(mod(t*5,3)))*t)':s=22050:d=25";

/** An episode: a cold open, the theme song, the story, then credits (white lines on black) over the closing music. */
function episode(n, open) {
  const out = join(dir, `Show.S01E0${n}.mkv`);
  const story = 55 - open;
  ff('-f', 'lavfi', '-i', `testsrc2=size=160x90:rate=10:d=${open + 20 + story}`,
    '-f', 'lavfi', '-i', 'color=black:size=160x90:rate=10:d=25',
    '-f', 'lavfi', '-i', `anoisesrc=c=pink:seed=${n * 7}:a=0.3:d=${open}:r=22050`, '-f', 'lavfi', '-i', THEME,
    '-f', 'lavfi', '-i', `anoisesrc=c=brown:seed=${n * 11}:a=0.3:d=${story}:r=22050`, '-f', 'lavfi', '-i', ENDING,
    '-filter_complex', '[1]drawbox=x=50:y=20:w=60:h=3:color=white:t=fill,drawbox=x=40:y=40:w=80:h=3:color=white:t=fill,drawbox=x=55:y=60:w=50:h=3:color=white:t=fill[cr];[0][cr]concat=n=2:v=1:a=0[v];[2][3][4][5]concat=n=4:v=0:a=1[a]',
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '20', '-c:a', 'aac', '-b:a', '64k', out);
  const st = statSync(out);
  return { path: out, size: st.size, mtime: st.mtimeMs, ext: '.mkv' };
}

let eps;
before(async () => {
  if (skip) return;
  markers = await import('../src/markers.js');
  eps = [episode(1, 8), episode(2, 15), episode(3, 4)];
});

test('the theme song that episodes share is the intro, and the shared closing music is the credits', { skip }, async () => {
  await markers.season(eps);
  const opens = [8, 15, 4];
  for (const [i, f] of eps.entries()) {
    const m = markers.forPlayer(f);
    assert.ok(m && m.intro, `episode ${i + 1} has an intro`);
    assert.ok(Math.abs(m.intro.start - opens[i]) <= 1.5, `intro of ${i + 1} starts near ${opens[i]}s (got ${m.intro.start})`);
    assert.ok(Math.abs(m.intro.end - (opens[i] + 20)) <= 1.5, `intro of ${i + 1} ends near ${opens[i] + 20}s (got ${m.intro.end})`);
    assert.ok(m.credits, `episode ${i + 1} has credits`);
    assert.ok(Math.abs(m.credits.start - 75) <= 1.5, `credits of ${i + 1} start near 75s (got ${m.credits.start})`);
  }
  const st = markers.status();
  assert.equal(st.files, 3);
  assert.equal(st.intros, 3);
});

test('chapters named Intro and Credits win, and odd names are ignored', () => {
  const ch = [
    { start: 0, end: 62, title: 'Recap' }, { start: 62, end: 101.5, title: 'Opening' },
    { start: 101.5, end: 1300, title: 'Chapter 2' }, { start: 1300, end: 1400, title: 'End Credits' },
  ];
  assert.deepEqual(markers ? markers.fromChapters(ch, 1400) : null, markers ? { intro: { start: 62, end: 101.5 }, credits: { start: 1300, end: 1400 } } : null);
  if (markers) assert.deepEqual(markers.fromChapters([{ start: 0, end: 600, title: 'Introduction to the case' }], 1400), { intro: null, credits: null });
});

test('credits on screen: the last stretch of mostly black with small bright text', { skip }, () => {
  const scene = (t) => ({ t, dark: 0.2, bright: 0.1 });
  const roll = (t) => ({ t, dark: 0.9, bright: 0.02 });
  const black = (t) => ({ t, dark: 1, bright: 0 });
  const frames = [];
  for (let t = 0; t < 600; t += 4) frames.push(t < 480 ? scene(t) : t < 484 ? black(t) : t < 560 ? roll(t) : t < 572 ? scene(t) : roll(t)); // a short scene after the credits
  const c = markers.creditsFromFrames(frames, 600);
  assert.equal(c.start, 484);
  assert.equal(markers.creditsFromFrames(frames.map((f) => scene(f.t)), 600), null);
});

test('one night shot before the end is not where the credits start', { skip }, () => {
  const frames = [];
  for (let t = 0; t < 600; t += 4) frames.push(t === 440 || t === 444 || t >= 500 ? { t, dark: 0.9, bright: 0.02 } : { t, dark: 0.2, bright: 0.1 });
  assert.equal(markers.creditsFromFrames(frames, 600).start, 500);
});

test('credits with a studio logo after them: the logo is all the episodes share, but the credits start earlier', { skip }, async () => {
  const files = [1, 2, 3].map((n) => { const path = longEpisode(n); const st = statSync(path); return { path, size: st.size, mtime: st.mtimeMs, ext: '.mp4' }; });
  await markers.season(files, files[2].path);
  for (const f of files) {
    const c = markers.forPlayer(f).credits;
    assert.ok(c && Math.abs(c.start - LONG.credits) <= 5.5, `credits start near ${LONG.credits}s (got ${c && c.start})`);
  }
});

test('a new copy of a file is looked at again; the same file is not', { skip }, async () => {
  const f = eps[0];
  assert.ok(markers.known(f));
  writeFileSync(join(dir, 'x'), '');
  assert.equal(markers.known({ ...f, size: f.size + 1 }), null);
});
