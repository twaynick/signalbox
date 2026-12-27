// Real (tiny) media files for the player tests, made with ffmpeg once and copied into a pretend media folder:
//   <root>/movies/...   ← what Radarr calls /data/movies
//   <root>/tv/...       ← what Sonarr calls /data/tv
//   <root>/outside.mp4  ← a file that must never be served
//   <root>/books/...    ← audiobook parts served by the pretend Audiobookshelf

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { box, sup } from './pgs.js';

const CACHE = join(tmpdir(), 'signalbox-fixtures-v7');

// The test files run side by side (node --test), so each one makes its own copy under a private
// name and then moves it into place in one step: nobody ever reads a half-written clip.
function ff(args, out) {
  if (existsSync(out)) return out;
  const tmp = join(dirname(out), `.${process.pid}-${basename(out)}`);
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args, tmp]);
    renameSync(tmp, out);
  } finally {
    rmSync(tmp, { force: true });
  }
  return out;
}

export function hasFfmpeg() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; }
}

function sources() {
  mkdirSync(CACHE, { recursive: true });
  const mp4 = ff(['-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '20',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '48k', '-shortest', '-movflags', '+faststart'], join(CACHE, 'clip.mp4'));
  const mkv = ff(['-i', mp4, '-c', 'copy'], join(CACHE, 'clip.mkv'));
  // Dolby Digital Plus (English) + AAC (Spanish): Chrome can't play the first, so SignalBox converts the audio.
  // It also carries English subtitles inside (SRT, marked SDH) and German ones (ASS, with styling to strip).
  const srtIn = join(CACHE, `inside-${process.pid}.srt`);
  const assIn = join(CACHE, `inside-${process.pid}.ass`);
  writeFileSync(srtIn, SRT_EN);
  writeFileSync(assIn, ASS_DE);
  let eac3;
  try {
    eac3 = ff(['-i', mp4, '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000', '-i', srtIn, '-i', assIn, '-map', '0:v', '-map', '0:a', '-map', '1:a', '-map', '2:s', '-map', '3:s', '-t', '20',
      '-c:v', 'copy', '-c:a:0', 'eac3', '-b:a:0', '192k', '-ac:a:0', '6', '-c:a:1', 'aac', '-b:a:1', '64k', '-c:s:0', 'srt', '-c:s:1', 'ass',
      '-metadata:s:a:0', 'language=eng', '-metadata:s:a:0', 'title=English 5.1', '-metadata:s:a:1', 'language=spa', '-metadata:s:a:1', 'title=Español',
      '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=ger', '-disposition:s:0', 'hearing_impaired',
      '-disposition:a:0', 'default', '-disposition:a:1', '0'], join(CACHE, 'eac3.mkv'));
  } finally {
    rmSync(srtIn, { force: true });
    rmSync(assIn, { force: true });
  }
  // Picture subtitles: English from a "Blu-ray" (PGS) and Spanish from a "DVD" (VobSub)
  const supIn = join(CACHE, `inside-${process.pid}.sup`);
  writeFileSync(supIn, sup(PICTURE_CUES));
  let pics;
  try {
    pics = ff(['-copyts', '-i', mp4, '-i', supIn, '-map', '0:v', '-map', '0:a', '-map', '1:s', '-map', '1:s', '-c:v', 'copy', '-c:a', 'copy', '-c:s:0', 'copy', '-c:s:1', 'dvdsub', '-bsf:s:1', 'setts=duration=2/TB', // (or it says the last one lasts 49 days)
      '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=spa', '-metadata:s:s:1', 'title=Forced'], join(CACHE, 'pics.mkv'));
  } finally {
    rmSync(supIn, { force: true });
  }
  // An old XviD rip: nothing in it plays in a browser, so SignalBox converts everything
  const avi = ff(['-f', 'lavfi', '-i', 'testsrc=size=480x270:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=500:sample_rate=44100', '-t', '20',
    '-c:v', 'mpeg4', '-q:v', '8', '-c:a', 'libmp3lame', '-b:a', '64k', '-shortest'], join(CACHE, 'old.avi'));
  const part1 = ff(['-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=22050', '-t', '30', '-c:a', 'libmp3lame', '-b:a', '32k'], join(CACHE, 'part1.mp3'));
  const part2 = ff(['-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=22050', '-t', '30', '-c:a', 'libmp3lame', '-b:a', '32k'], join(CACHE, 'part2.mp3'));
  return { mp4, mkv, eac3, pics, avi, part1, part2 };
}

// The first one is at the bottom of the picture and sent twice, the second near the top
export const PICTURE_CUES = [
  { s: 2, e: 5, x: 660, y: 940, w: 600, h: 90, px: box(600, 90), again: true },
  { s: 7, e: 9, x: 860, y: 60, w: 200, h: 80, px: box(200, 80) },
  { s: 12, e: 15, x: 560, y: 940, w: 800, h: 90, px: box(800, 90) },
];
export const SRT_EN = '1\n00:00:01,000 --> 00:00:04,000\nHello from <i>inside</i> the file\n\n2\n00:00:05,000 --> 00:00:08,500\n<font color="#ffff00">Second line</font>\n';
const ASS_DE = `[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.00,0:00:05.00,Default,,0,0,0,,{\\an8}Hallo {\\i1}Welt{\\i0}
`;
// Subtitle files next to Paddington, the way Bazarr names them (the Spanish one is old Windows-1252 text)
export const SIDE_SUBS = {
  'Paddington.in.Peru.2024.1080p.WEB-DL.en.srt': Buffer.from('\ufeff1\r\n00:00:01,000 --> 00:00:03,000\r\nA bear from <b>Peru</b>\r\n\r\n2\r\n00:00:10,000 --> 00:00:12,000\r\nMarmalade\r\n', 'utf8'),
  'Paddington.in.Peru.2024.1080p.WEB-DL.es.forced.srt': Buffer.from('1\n00:00:02,000 --> 00:00:04,000\nSe\xf1or Brown\n', 'latin1'),
  'Paddington.in.Peru.2024.1080p.WEB-DL.nfo': Buffer.from('not a subtitle'),
};

// Radarr/Sonarr paths (as they'd see them) → which fixture goes there
export const MOVIE_FILES = {
  2: '/data/movies/Paddington in Peru (2024)/Paddington.in.Peru.2024.1080p.WEB-DL.mp4',
  5: '/data/movies/Back to the Future (1985)/Back.to.the.Future.1985.DVDRip.XviD.avi',
  6: '/data/movies/Wicked (2024)/Wicked.2024.1080p.WEB-DL.DDP5.1.mkv',
  7: '/data/movies/../outside.mp4', // a broken (or hostile) path from Radarr
  8: '/data/movies/Linked (2020)/Linked.mp4', // a symlink pointing out of the media folder
};
export const EPISODE_FILES = (n) => `/data/tv/The Bear/Season 04/The.Bear.S04E0${n}.1080p.mkv`;
export const SEV_FILES = (n) => `/data/tv/Severance/Season 02/Severance.S02E${String(n).padStart(2, '0')}.1080p.mp4`;

/** SB_MOCK_LONG=1: Severance with episodes long enough for end credits: 110 s of story, 40 s of white names on black, then a 16 s studio logo they all share. */
export const LONG = { credits: 110, logo: 150, end: 166 };
export function longEpisode(n) {
  mkdirSync(CACHE, { recursive: true });
  const lines = [40, 70, 100, 130, 160, 190, 220].map((y, i) => `drawbox=x=${170 - (i % 3) * 20}:y=${y}:w=${140 + (i % 3) * 40}:h=6:color=white:t=fill`).join(',');
  return ff(['-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=24:d=110', '-f', 'lavfi', '-i', 'color=black:size=480x270:rate=24:d=40', '-f', 'lavfi', '-i', 'smptebars=size=480x270:rate=24:d=16',
    '-f', 'lavfi', '-i', `anoisesrc=c=pink:seed=${n * 7}:a=0.2:d=150:r=22050`, '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*(500-60*floor(mod(t*2,4)))*t)+0.2*sin(2*PI*(170+40*floor(mod(t*5,3)))*t)':s=22050:d=16",
    '-filter_complex', `[0]format=yuv420p,setsar=1[a0];[1]${lines},format=yuv420p,setsar=1[b0];[2]format=yuv420p,setsar=1[c0];[a0][b0][c0]concat=n=3:v=1:a=0[v];[3][4]concat=n=2:v=0:a=1[a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '120', '-crf', '32', '-c:a', 'aac', '-b:a', '48k', '-movflags', '+faststart'], join(CACHE, `long${n}.mp4`));
}

/** SB_MOCK_HD=1: Wicked in 1080p and a minute long, so there are lower qualities to pick. The same tracks as the small one. */
export function hdMovie() {
  const { eac3 } = sources();
  return ff(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=24', '-stream_loop', '2', '-i', eac3, '-map', '0:v', '-map', '1:a', '-map', '1:s', '-t', '60',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-crf', '34', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-c:s', 'copy'], join(CACHE, 'hd.mkv'));
}

export function makeMediaRoot() {
  const src = sources();
  const root = mkdtempSync(join(tmpdir(), 'sb-media-'));
  const place = (arrPath, from) => {
    const real = join(root, arrPath.replace(/^\/data\//, ''));
    mkdirSync(dirname(real), { recursive: true });
    copyFileSync(from, real);
  };
  place(MOVIE_FILES[2], src.mp4);
  const padDir = join(root, dirname(MOVIE_FILES[2]).replace(/^\/data\//, ''));
  for (const [name, body] of Object.entries(SIDE_SUBS)) writeFileSync(join(padDir, name), body);
  // Trailers and extras the way Plex names them (and a sample, which is left out)
  mkdirSync(join(padDir, 'Trailers'), { recursive: true });
  copyFileSync(src.mp4, join(padDir, 'Trailers/Official Trailer.mp4'));
  copyFileSync(src.mp4, join(padDir, 'Paddington.in.Peru-featurette.mp4'));
  copyFileSync(src.mp4, join(padDir, 'sample.mp4'));
  place(MOVIE_FILES[5], src.avi);
  place(MOVIE_FILES[6], process.env.SB_MOCK_HD === '1' ? hdMovie() : src.eac3);
  copyFileSync(src.mp4, join(root, 'outside.mp4'));
  mkdirSync(join(root, 'movies/Linked (2020)'), { recursive: true });
  symlinkSync(join(root, 'outside.mp4'), join(root, 'movies/Linked (2020)/Linked.mp4'));
  for (const n of [1, 2, 3]) place(EPISODE_FILES(n), n === 2 ? src.pics : src.mkv); // the second one has picture subtitles
  mkdirSync(join(root, 'tv/The Bear/Season 04/Behind The Scenes'), { recursive: true });
  copyFileSync(src.mp4, join(root, 'tv/The Bear/Season 04/Behind The Scenes/In the Kitchen.mp4'));
  for (const n of [1, 2, 3, 4]) place(SEV_FILES(n), process.env.SB_MOCK_LONG === '1' ? longEpisode(n) : src.mp4);
  mkdirSync(join(root, 'books'), { recursive: true });
  copyFileSync(src.part1, join(root, 'books/part1.mp3'));
  copyFileSync(src.part2, join(root, 'books/part2.mp3'));
  return { root, movies: join(root, 'movies'), tv: join(root, 'tv'), books: join(root, 'books') };
}
