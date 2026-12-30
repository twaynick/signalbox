// A small reader for ZIP files on disk (EPUB books and CBZ comics are ZIPs). Reads the central
// directory, then single entries on demand, so a big file is never loaded whole. Stored and
// deflated entries only (that's what EPUB and CBZ use); no ZIP64 and no encryption.

import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const MAX_ENTRY = 64 * 1024 * 1024; // no single page or chapter is bigger than this
const utf8 = new TextDecoder('utf-8', { fatal: true });
/** A Mac writes names in UTF-8 without saying so */
const guessed = (b) => { try { return utf8.decode(b); } catch { return b.toString('latin1'); } };

function read(fd, pos, len) {
  const b = Buffer.alloc(len);
  let got = 0;
  while (got < len) {
    const n = readSync(fd, b, got, len - got, pos + got);
    if (!n) break;
    got += n;
  }
  return got === len ? b : b.subarray(0, got);
}

export class ZipError extends Error {}

/** Opens a ZIP and lists its entries: { name, method, size, csize, offset, mode, crc }. Call close() when done.
 *  `mode` is the file's Unix mode, or 0 when the zip was made somewhere without those. `max` is the biggest entry it reads. */
export function openZip(file, { max = MAX_ENTRY, guess = false } = {}) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const tailLen = Math.min(size, 65557);
    const tail = read(fd, size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new ZipError('That file isn\'t a ZIP');
    const count = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOff = tail.readUInt32LE(eocd + 16);
    if (cdOff === 0xffffffff || count === 0xffff) throw new ZipError('That file is too big to read here (ZIP64)');
    if (cdOff + cdSize > size || cdSize > 32 * 1024 * 1024) throw new ZipError('That ZIP is damaged');
    const cd = read(fd, cdOff, cdSize);
    const entries = new Map();
    let locked = 0;
    let twice = false;
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new ZipError('That ZIP is damaged');
      const flags = cd.readUInt16LE(p + 8);
      const method = cd.readUInt16LE(p + 10);
      const csize = cd.readUInt32LE(p + 20);
      const usize = cd.readUInt32LE(p + 24);
      const nlen = cd.readUInt16LE(p + 28);
      const xlen = cd.readUInt16LE(p + 30);
      const clen = cd.readUInt16LE(p + 32);
      const offset = cd.readUInt32LE(p + 42);
      const raw = cd.subarray(p + 46, p + 46 + nlen);
      const name = flags & 0x800 ? raw.toString('utf8') : guess ? guessed(raw) : raw.toString('latin1');
      const mode = cd[p + 5] === 3 || cd[p + 5] === 19 ? cd.readUInt16LE(p + 40) : 0;
      const crc = cd.readUInt32LE(p + 16);
      p += 46 + nlen + xlen + clen;
      if (name.endsWith('/')) continue; // folders
      if (flags & 1) { locked++; continue; } // encrypted entries
      if (entries.has(name)) twice = true;
      entries.set(name, { name, method, size: usize, csize, offset, mode, crc });
    }
    return {
      entries,
      locked,
      twice,
      /** The bytes of one entry, or null if it isn't there. */
      get(name) {
        const e = entries.get(name);
        if (!e) return null;
        if (e.size > max || e.csize > max) throw new ZipError(`${name} is too big`);
        const h = read(fd, e.offset, 30);
        if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new ZipError('That ZIP is damaged');
        const start = e.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
        const data = read(fd, start, e.csize);
        if (e.method === 0) return data;
        if (e.method === 8) return inflateRawSync(data, { maxOutputLength: Math.max(1, Math.min(max, e.size || max)) });
        throw new ZipError(`${name} uses a compression this reader doesn't know`);
      },
      close() { try { closeSync(fd); } catch { /* already closed */ } },
    };
  } catch (err) {
    closeSync(fd);
    throw err;
  }
}
