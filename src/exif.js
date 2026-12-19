// Just enough EXIF reading for a photo library: when the picture was taken, which way is up,
// and the camera. Works on JPEG, TIFF and HEIC/HEIF/AVIF (where the EXIF block sits in an
// "Exif" item that the file's iloc box points at). No GPS on purpose.

import { open } from 'node:fs/promises';

/** Reads `len` bytes at `pos` (fewer at the end of the file). */
async function readAt(fh, pos, len) {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, pos);
  return buf.subarray(0, bytesRead);
}

/** Parses a TIFF-structured EXIF block. Returns { date, orientation, make, model } (any may be missing). */
export function parseTiff(b) {
  if (!b || b.length < 8) return {};
  const le = b[0] === 0x49 && b[1] === 0x49;
  if (!le && !(b[0] === 0x4d && b[1] === 0x4d)) return {};
  const u16 = (o) => (o + 2 <= b.length ? (le ? b.readUInt16LE(o) : b.readUInt16BE(o)) : 0);
  const u32 = (o) => (o + 4 <= b.length ? (le ? b.readUInt32LE(o) : b.readUInt32BE(o)) : 0);
  if (u16(2) !== 42) return {};
  const out = {};
  const ascii = (type, count, valOff) => {
    if (type !== 2 || count > 200) return '';
    const at = count <= 4 ? valOff : u32(valOff);
    if (at + count > b.length) return '';
    return b.toString('latin1', at, at + count).replace(/\0.*$/s, '').trim();
  };
  const ifd = (off, fn) => {
    if (!off || off + 2 > b.length) return;
    const n = Math.min(u16(off), 400);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > b.length) return;
      fn(u16(e), u16(e + 2), u32(e + 4), e + 8);
    }
  };
  let exifIfd = 0;
  let dateTime = '';
  ifd(u32(4), (tag, type, count, v) => {
    if (tag === 0x0112 && type === 3) out.orientation = u16(v);
    else if (tag === 0x010f) out.make = ascii(type, count, v);
    else if (tag === 0x0110) out.model = ascii(type, count, v);
    else if (tag === 0x0132) dateTime = ascii(type, count, v);
    else if (tag === 0x8769) exifIfd = u32(v);
  });
  let original = '';
  let offset = '';
  ifd(exifIfd, (tag, type, count, v) => {
    if (tag === 0x9003) original = ascii(type, count, v);
    else if (tag === 0x9011) offset = ascii(type, count, v);
  });
  const d = exifDate(original || dateTime, offset);
  if (d) out.date = d;
  if (!(out.orientation >= 1 && out.orientation <= 8)) delete out.orientation;
  if (!out.make) delete out.make;
  if (!out.model) delete out.model;
  return out;
}

/** "2024:07:04 18:30:00" (+ optional "-05:00") → ms. Without an offset it's the server's local time. */
export function exifDate(s, offset = '') {
  const m = /^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(s || '');
  if (!m || m[1] === '0000') return 0;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return 0;
  const o = /^([+-])(\d\d):(\d\d)$/.exec(offset || '');
  const t = o ? Date.UTC(y, mo - 1, d, h, mi, se) - (o[1] === '-' ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) * 60000 : new Date(y, mo - 1, d, h, mi, se).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** Finds the APP1 Exif segment at the start of a JPEG. */
function jpegExif(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xd9 || marker === 0xda) return null; // end, or the picture itself starts
    const len = b.readUInt16BE(i + 2);
    if (marker === 0xe1 && b.toString('latin1', i + 4, i + 10) === 'Exif\0\0') return b.subarray(i + 10, i + 2 + len);
    i += 2 + len;
  }
  return null;
}

/** ISO base media boxes (HEIC/HEIF/AVIF): returns [{ type, start, end, body }] inside [from, to). */
function boxes(b, from, to) {
  const out = [];
  let i = from;
  while (i + 8 <= to) {
    let size = b.readUInt32BE(i);
    const type = b.toString('latin1', i + 4, i + 8);
    let head = 8;
    if (size === 1) { if (i + 16 > to) break; size = Number(b.readBigUInt64BE(i + 8)); head = 16; } else if (size === 0) size = to - i;
    if (size < head) break;
    out.push({ type, start: i, body: i + head, end: Math.min(i + size, to), size });
    i += size;
  }
  return out;
}

/** Where the Exif item of a HEIF file lives: { offset, length } or null. */
export function heifExifLocation(b) {
  const meta = boxes(b, 0, b.length).find((x) => x.type === 'meta');
  if (!meta) return null;
  const kids = boxes(b, meta.body + 4, meta.end); // meta is a full box
  const iinf = kids.find((x) => x.type === 'iinf');
  const iloc = kids.find((x) => x.type === 'iloc');
  if (!iinf || !iloc) return null;
  let exifId = -1;
  const iv = b[iinf.body];
  const infeStart = iinf.body + 4 + (iv === 0 ? 2 : 4);
  for (const infe of boxes(b, infeStart, iinf.end)) {
    if (infe.type !== 'infe') continue;
    const v = b[infe.body];
    if (v < 2) continue;
    let p = infe.body + 4;
    const id = v === 2 ? b.readUInt16BE(p) : b.readUInt32BE(p);
    p += v === 2 ? 2 : 4;
    p += 2; // protection index
    if (b.toString('latin1', p, p + 4) === 'Exif') { exifId = id; break; }
  }
  if (exifId < 0) return null;
  const v = b[iloc.body];
  let p = iloc.body + 4;
  const offSize = b[p] >> 4;
  const lenSize = b[p] & 15;
  const baseSize = b[p + 1] >> 4;
  const idxSize = v === 1 || v === 2 ? b[p + 1] & 15 : 0;
  p += 2;
  const readN = (n) => { let x = 0; for (let k = 0; k < n; k++) x = x * 256 + b[p + k]; p += n; return x; };
  const count = v < 2 ? readN(2) : readN(4);
  for (let k = 0; k < count && p < iloc.end; k++) {
    const id = v < 2 ? readN(2) : readN(4);
    let method = 0;
    if (v === 1 || v === 2) method = readN(2) & 15;
    readN(2); // data reference index
    const base = readN(baseSize);
    const extents = readN(2);
    let first = null;
    for (let e = 0; e < extents; e++) {
      if (idxSize) readN(idxSize);
      const off = readN(offSize);
      const len = readN(lenSize);
      if (!first) first = { offset: base + off, length: len };
    }
    if (id === exifId) return method === 0 && first ? first : null;
  }
  return null;
}

const HEIF = new Set(['.heic', '.heif', '.avif', '.hif']);

/** Reads what we need from a photo file. Never throws: a file we can't read gives {}. */
export async function readExif(path, ext) {
  let fh;
  try {
    fh = await open(path, 'r');
    if (ext === '.jpg' || ext === '.jpeg') {
      const head = await readAt(fh, 0, 70000);
      return parseTiff(jpegExif(head));
    }
    if (ext === '.tif' || ext === '.tiff' || ext === '.dng') return parseTiff(await readAt(fh, 0, 200000));
    if (HEIF.has(ext)) {
      const head = await readAt(fh, 0, 256 * 1024);
      const loc = heifExifLocation(head);
      if (!loc || loc.length > 1024 * 1024) return {};
      const blob = await readAt(fh, loc.offset, loc.length);
      const skip = blob.length >= 4 ? blob.readUInt32BE(0) : 0;
      return parseTiff(blob.subarray(4 + skip));
    }
    return {};
  } catch {
    return {};
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}
