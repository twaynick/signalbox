// Test pictures for the photo library: small JPEGs made by ffmpeg, with an EXIF block we write
// ourselves (date taken, orientation, camera), plus a short phone-style video.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';

/** A big-endian TIFF/EXIF block with Make, Model, Orientation and DateTimeOriginal. */
export function exifBlock({ date, orientation = 1, make = 'Testcam', model = 'Testcam One' }) {
  const entries0 = [];
  const tail = []; // extra data after the IFDs
  let dataAt = 0;
  const ascii = (s) => Buffer.from(`${s}\0`, 'latin1');
  // layout: header 8 | IFD0 (n0 entries) | ExifIFD (1 entry) | data
  const n0 = 4;
  const ifd0 = 8;
  const exifIfd = ifd0 + 2 + n0 * 12 + 4;
  dataAt = exifIfd + 2 + 12 + 4;
  const put = (buf) => { const at = dataAt; tail.push(buf); dataAt += buf.length; return at; };
  const mk = ascii(make);
  const md = ascii(model);
  const dt = ascii(date);
  const mkAt = put(mk);
  const mdAt = put(md);
  const dtAt = put(dt);
  const b = Buffer.alloc(dataAt);
  b.write('MM', 0, 'latin1');
  b.writeUInt16BE(42, 2);
  b.writeUInt32BE(ifd0, 4);
  b.writeUInt16BE(n0, ifd0);
  const entry = (at, tag, type, count, val, isShort) => {
    b.writeUInt16BE(tag, at); b.writeUInt16BE(type, at + 2); b.writeUInt32BE(count, at + 4);
    if (isShort) b.writeUInt16BE(val, at + 8); else b.writeUInt32BE(val, at + 8);
  };
  entries0.push([0x010f, 2, mk.length, mkAt], [0x0110, 2, md.length, mdAt], [0x0112, 3, 1, orientation, true], [0x8769, 4, 1, exifIfd]);
  entries0.forEach((e, i) => entry(ifd0 + 2 + i * 12, ...e));
  b.writeUInt32BE(0, ifd0 + 2 + n0 * 12);
  b.writeUInt16BE(1, exifIfd);
  entry(exifIfd + 2, 0x9003, 2, dt.length, dtAt);
  b.writeUInt32BE(0, exifIfd + 14);
  let at = exifIfd + 18;
  for (const t of tail) { t.copy(b, at); at += t.length; }
  return b;
}

/** Puts an APP1 Exif segment right after the JPEG's start marker. */
export function withExif(jpeg, tiff) {
  const seg = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(seg.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, seg, jpeg.subarray(2)]);
}

/** A w×h JPEG of a test pattern. */
function jpeg(path, w, h, colour) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=${w}x${h},drawbox=x=0:y=0:w=${Math.round(w / 3)}:h=${Math.round(h / 3)}:color=white:t=fill`, '-frames:v', '1', path]);
  return readFileSync(path);
}

/**
 * Makes a little photo library in `root`:
 *   Holidays/2023 Beach/ (2 photos, one turned on its side), Holidays/notes.txt, Family/ (photo + video + png),
 *   .hidden/ (skipped).
 */
export function makePhotos(root) {
  const file = (rel, buf) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, buf); return p; };
  const tmp = join(root, '.tmp.jpg');
  mkdirSync(root, { recursive: true });
  file('Holidays/2023 Beach/IMG_0001.jpg', withExif(jpeg(tmp, 320, 240, 'blue'), exifBlock({ date: '2023:07:04 10:00:00' })));
  file('Holidays/2023 Beach/IMG_0002.JPG', withExif(jpeg(tmp, 320, 240, 'green'), exifBlock({ date: '2023:07:05 12:30:00', orientation: 6, model: 'Pixel 9' })));
  file('Holidays/notes.txt', 'not a photo');
  file('Family/garden.jpg', withExif(jpeg(tmp, 300, 200, 'red'), exifBlock({ date: '2024:05:01 09:15:00' })));
  const png = file('Family/drawing.png', execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-']));
  const when = new Date('2022-01-15T12:00:00Z');
  utimesSync(png, when, when);
  const vid = join(root, 'Family/clip.mp4');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=3:r=15', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-metadata', 'creation_time=2024-06-01T15:00:00Z', vid]);
  file('.hidden/secret.jpg', readFileSync(tmp));
  execFileSync('rm', ['-f', tmp]);
  return root;
}

/**
 * A nicer-looking library for screenshots and the dev server: ~40 colourful pictures over
 * two years in a few albums, some standing up, and one video.
 */
export function makeDemoPhotos(root) {
  const tmp = join(root, '.tmp.jpg');
  mkdirSync(root, { recursive: true });
  const albums = [['Trips/Lake weekend', '2025:08', 9], ['Trips/Mountains', '2025:10', 7], ['Birthdays/Ava 7', '2026:03', 8], ['Garden', '2026:05', 6], ['Christmas 2025', '2025:12', 8]];
  let n = 0;
  for (const [dir, ym, count] of albums) {
    for (let k = 0; k < count; k++) {
      n++;
      const tall = n % 5 === 0;
      const [w, h] = tall ? [600, 800] : [800, 600];
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `gradients=s=${w}x${h}:seed=${n * 7919}:nb_colors=${2 + (n % 4)}:type=${['linear', 'radial', 'circular', 'spiral'][n % 4]}:d=1`, '-frames:v', '1', '-q:v', '4', tmp]);
      const day = String(1 + ((k * 3) % 27)).padStart(2, '0');
      const p = join(root, dir, `IMG_${String(1000 + n)}.jpg`);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, withExif(readFileSync(tmp), exifBlock({ date: `${ym}:${day} ${String(9 + (k % 10)).padStart(2, '0')}:${String(k * 7 % 60).padStart(2, '0')}:00`, model: n % 2 ? 'Pixel 9' : 'iPhone 16' })));
    }
  }
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'gradients=s=640x360:speed=0.05:d=4:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-metadata', 'creation_time=2026-03-14T20:00:00Z', join(root, 'Birthdays/Ava 7/candles.mp4')]);
  execFileSync('rm', ['-f', tmp]);
  return root;
}
