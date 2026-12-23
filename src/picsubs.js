// Picture subtitles: PGS (Blu-ray rips) and VobSub (DVD rips). They're little pictures with a time each,
// so instead of turning them into text (OCR) or burning them into the video (which would mean converting
// every film), SignalBox takes the pictures out and the player lays them over the video.
//
// ffmpeg only copies the subtitle track out of the file; nothing gets decoded or encoded, so the CPU has
// little to do. What takes time is reading the file from end to end, which can be minutes for a big Blu-ray
// rip. So it starts at the spot someone is watching, players ask for the next few minutes as they go, and
// whatever was skipped is filled in after. A finished track is kept in cache/subs as one file:
//   the PNGs one after another, then an index (JSON), then the index's length (4 bytes) and "SBPC".

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, utimesSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { FFMPEG, lowPriority } from './transcode.js';
import { UpstreamError } from './util.js';

export const CODECS = { hdmv_pgs_subtitle: 'pgs', dvd_subtitle: 'vobsub' };
const LEAD = 15; // start this many seconds before the asked spot, so a line already on screen is caught
const FAR = 300; // a spot further ahead than this isn't worth waiting for: jump there
const WINDOW = 600; // how much a player gets per request
const MAX_JOBS = 3;
const MAX_PIXELS = 4096 * 2304;
const MAGIC = 'SBPC';

/* ---------- PNG ---------- */

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0);
  b.write(type, 4, 'latin1');
  data.copy(b, 8);
  let c = -1;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  b.writeInt32BE(c ^ -1, 8 + data.length);
  return b;
}

/** px: one palette index per pixel; pal: 256 × [r, g, b, a] */
export function png(px, w, h, pal) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 3;
  const plte = Buffer.alloc(768);
  const trns = Buffer.alloc(256);
  for (let i = 0; i < 256; i++) { plte[i * 3] = pal[i * 4]; plte[i * 3 + 1] = pal[i * 4 + 1]; plte[i * 3 + 2] = pal[i * 4 + 2]; trns[i] = pal[i * 4 + 3]; }
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w, (y + 1) * w), y * (w + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', plte), chunk('tRNS', trns), chunk('IDAT', deflateSync(raw, { level: 4 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Cuts away see-through edges. Returns null when there's nothing to see. */
function trim(px, w, h, pal) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0, i = y * w; x < w; x++, i++) {
      if (!pal[px[i] * 4 + 3]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  const nw = x1 - x0 + 1, nh = y1 - y0 + 1;
  const out = new Uint8Array(nw * nh);
  for (let y = 0; y < nh; y++) out.set(px.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + nw), y * nw);
  return { px: out, x: x0, y: y0, w: nw, h: nh };
}
const picture = (px, x, y, w, h, pal) => { const t = trim(px, w, h, pal); return t && { x: x + t.x, y: y + t.y, w: t.w, h: t.h, png: png(t.px, t.w, t.h, pal) }; };

/* ---------- PGS (Blu-ray) ---------- */

const clamp = (n) => (n < 0 ? 0 : n > 255 ? 255 : Math.round(n));

/** The run-length coding of a PGS picture → one palette index per pixel */
export function pgsPixels(d, w, h) {
  const out = new Uint8Array(w * h).fill(255);
  let i = 0, x = 0, y = 0;
  while (i < d.length && y < h) {
    let c = d[i++], n = 1;
    if (!c) {
      const f = d[i++];
      if (f === undefined) break;
      if (!f) { x = 0; y++; continue; }
      n = f & 0x3f;
      if (f & 0x40) n = (n << 8) | (d[i++] || 0);
      c = f & 0x80 ? d[i++] || 0 : 0;
    }
    if (n > w - x) n = w - x;
    if (n > 0) out.fill(c, y * w + x, y * w + x + n);
    x += n;
  }
  return out;
}

/** Feeds on PGS packets and calls show(seconds, pictures) whenever what's on screen changes ([] = nothing). */
export function pgsReader(show) {
  let objects = new Map();
  let palettes = new Map();
  let comp = null;
  const size = { w: 0, h: 0 };
  const segment = (type, d, at) => {
    if (type === 0x16 && d.length >= 11) { // what to show
      size.w = d.readUInt16BE(0);
      size.h = d.readUInt16BE(2);
      if (d[7] & 0x80) { objects = new Map(); palettes = new Map(); } // a fresh start
      comp = { at, palette: d[9], items: [] };
      for (let i = 11, n = d[10]; n > 0 && i + 8 <= d.length; n--) {
        const o = { id: d.readUInt16BE(i), x: d.readUInt16BE(i + 4), y: d.readUInt16BE(i + 6) };
        const cropped = d[i + 3] & 0x80;
        i += 8;
        if (cropped && i + 8 <= d.length) { o.crop = [0, 2, 4, 6].map((k) => d.readUInt16BE(i + k)); i += 8; }
        comp.items.push(o);
      }
    } else if (type === 0x14 && d.length >= 2) { // colours
      const pal = palettes.get(d[0]) || new Uint8Array(1024);
      const hd = size.h > 576;
      for (let i = 2; i + 5 <= d.length; i += 5) {
        const y = 1.164 * (d[i + 1] - 16), cr = d[i + 2] - 128, cb = d[i + 3] - 128;
        pal.set([clamp(y + (hd ? 1.793 : 1.596) * cr), clamp(y - (hd ? 0.533 : 0.813) * cr - (hd ? 0.213 : 0.392) * cb), clamp(y + (hd ? 2.112 : 2.017) * cb), d[i + 4]], d[i] * 4);
      }
      palettes.set(d[0], pal);
    } else if (type === 0x15 && d.length >= 4) { // a picture, maybe in several parts
      const id = d.readUInt16BE(0);
      if (d[3] & 0x80) {
        if (d.length < 11) return;
        const w = d.readUInt16BE(7), h = d.readUInt16BE(9);
        if (w && h && w * h <= MAX_PIXELS) objects.set(id, { w, h, parts: [d.subarray(11)] }); else objects.delete(id);
      } else if (objects.has(id)) objects.get(id).parts.push(d.subarray(4));
    } else if (type === 0x80 && comp) { // that's all of it: draw
      const c = comp;
      comp = null;
      const pal = palettes.get(c.palette);
      const pics = [];
      for (const it of c.items) {
        const o = objects.get(it.id);
        if (!o || !pal) continue;
        if (!o.px) { o.px = pgsPixels(Buffer.concat(o.parts), o.w, o.h); o.parts = []; }
        let { px, w, h } = o;
        if (it.crop) {
          const [cx, cy] = it.crop;
          const cw = Math.min(it.crop[2], w - cx), ch = Math.min(it.crop[3], h - cy);
          if (cw <= 0 || ch <= 0) continue;
          const cut = new Uint8Array(cw * ch);
          for (let y = 0; y < ch; y++) cut.set(px.subarray((cy + y) * w + cx, (cy + y) * w + cx + cw), y * cw);
          px = cut; w = cw; h = ch;
        }
        const p = picture(px, it.x, it.y, w, h, pal);
        if (p) pics.push(p);
      }
      show(c.at, pics);
    }
  };
  return {
    size,
    packet(buf, at) {
      for (let i = 0; i + 3 <= buf.length;) {
        const len = buf.readUInt16BE(i + 1);
        segment(buf[i], buf.subarray(i + 3, i + 3 + len), at);
        i += 3 + len;
      }
    },
  };
}

/* ---------- VobSub (DVD) ---------- */

const GREYS = [0x000000, 0xffffff, 0x000000, 0x808080, 0xffffff, 0xc0c0c0, 0x404040, 0x202020, 0xffffff, 0xe0e0e0, 0xa0a0a0, 0x606060, 0x303030, 0x101010, 0xffffff, 0x000000];

/** One DVD subtitle → { start, stop (seconds after its packet, stop may be null), pics }, or null when it can't be read */
export function dvdPicture(d, colours) {
  if (d.length < 6) return null;
  let at = d.readUInt16BE(2);
  let map = [0, 1, 2, 3], alpha = [0, 15, 15, 15], box = null, off = null, start = null, stop = null;
  for (let guard = 0; guard < 100 && at + 4 <= d.length; guard++) {
    const when = (d.readUInt16BE(at) * 1024) / 90000;
    const next = d.readUInt16BE(at + 2);
    for (let i = at + 4; i < d.length;) {
      const c = d[i++];
      if (c === 0x00 || c === 0x01) { if (start == null) start = when; }
      else if (c === 0x02) stop = when > 700 ? null : when; // the highest it can say (745 s) means "no idea"
      else if (c === 0x03 && i + 2 <= d.length) { map = [d[i + 1] & 15, d[i + 1] >> 4, d[i] & 15, d[i] >> 4]; i += 2; }
      else if (c === 0x04 && i + 2 <= d.length) {
        const a = [d[i + 1] & 15, d[i + 1] >> 4, d[i] & 15, d[i] >> 4];
        if (a.some(Boolean) || start == null) alpha = a; // fading out to nothing at the end isn't how it looked
        i += 2;
      } else if (c === 0x05 && i + 6 <= d.length) {
        const x1 = (d[i] << 4) | (d[i + 1] >> 4), x2 = ((d[i + 1] & 15) << 8) | d[i + 2];
        const y1 = (d[i + 3] << 4) | (d[i + 4] >> 4), y2 = ((d[i + 4] & 15) << 8) | d[i + 5];
        box = { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
        i += 6;
      } else if (c === 0x06 && i + 4 <= d.length) { off = [d.readUInt16BE(i), d.readUInt16BE(i + 2)]; i += 4; }
      else if (c === 0x07 && i + 2 <= d.length) i += Math.max(2, d.readUInt16BE(i)); // colour changes partway: not used by subtitles that matter
      else break; // 0xff, or something unknown
    }
    if (next <= at) break;
    at = next;
  }
  if (!box || !off || box.w <= 0 || box.h <= 0) return null;
  const px = new Uint8Array(box.w * box.h);
  for (const field of [0, 1]) {
    let n = off[field] * 2; // counted in half bytes
    const end = d.length * 2;
    const nib = () => { const b = n < end ? d[n >> 1] : 0; const v = n & 1 ? b & 15 : b >> 4; n++; return v; };
    for (let y = field; y < box.h && n < end; y += 2) {
      for (let x = 0; x < box.w;) {
        let v = nib();
        if (v < 4) { v = (v << 4) | nib(); if (v < 16) { v = (v << 4) | nib(); if (v < 64) v = (v << 4) | nib(); } }
        let run = v >> 2;
        if (!run || run > box.w - x) run = box.w - x; // 0 = to the end of the line
        px.fill(v & 3, y * box.w + x, y * box.w + x + run);
        x += run;
      }
      if (n & 1) n++; // every line starts on a whole byte
    }
  }
  const pal = new Uint8Array(1024);
  for (let i = 0; i < 4; i++) { const c = colours[map[i]] || 0; pal.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, alpha[i] * 17], i * 4); }
  const p = picture(px, box.x, box.y, box.w, box.h, pal);
  return { start: start || 0, stop, pics: p ? [p] : [] };
}

/** The text header of a VobSub track: "size: 720x480" and "palette: 000000, ffffff, …" */
export function dvdHeader(text) {
  const s = /size:\s*(\d+)x(\d+)/.exec(text);
  const p = /palette:\s*([0-9a-f ,]+)/i.exec(text);
  const colours = p ? p[1].split(',').map((x) => parseInt(x.trim(), 16) || 0) : [];
  return { w: s ? Number(s[1]) : 0, h: s ? Number(s[2]) : 0, colours: colours.length >= 16 ? colours : GREYS };
}

/* ---------- Just enough Matroska to read what ffmpeg copies out ---------- */

const INSIDE = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae]); // Segment, Cluster, Tracks, TrackEntry: look inside
const uint = (b) => { let n = 0; for (const x of b) n = n * 256 + x; return n; };

function element(b, i) {
  if (i >= b.length) return null;
  const idLen = Math.clz32(b[i]) - 23;
  if (idLen > 4) throw new Error('not Matroska');
  if (i + idLen >= b.length) return null;
  const id = uint(b.subarray(i, i + idLen));
  const j = i + idLen;
  const szLen = Math.clz32(b[j]) - 23;
  if (szLen > 8) throw new Error('not Matroska');
  if (j + szLen > b.length) return null;
  let size = b[j] & ((1 << (8 - szLen)) - 1);
  let open = size === (1 << (8 - szLen)) - 1;
  for (let k = 1; k < szLen; k++) { size = size * 256 + b[j + k]; if (b[j + k] !== 255) open = false; }
  return { id, at: j + szLen, size: open ? Infinity : size };
}

/** onHeader(codecPrivate) for the track, then onPacket(data, seconds, durationSeconds or null) */
export function mkvReader({ onHeader, onPacket }) {
  let buf = Buffer.alloc(0);
  let cluster = 0;
  const block = (d, dur) => {
    const n = Math.clz32(d[0]) - 23; // the track number, 1 byte here
    onPacket(d.subarray(n + 3), (cluster + d.readInt16BE(n)) / 1000, dur);
  };
  return (data) => {
    buf = buf.length ? Buffer.concat([buf, data]) : data;
    let i = 0;
    while (true) {
      const e = element(buf, i);
      if (!e) break;
      if (INSIDE.has(e.id)) { i = e.at; continue; }
      if (e.at + e.size > buf.length) break;
      const d = buf.subarray(e.at, e.at + e.size);
      if (e.id === 0xe7) cluster = uint(d);
      else if (e.id === 0x63a2) onHeader(d);
      else if (e.id === 0xa3) block(d, null);
      else if (e.id === 0xa0) {
        let inner = null, dur = null;
        for (let k = 0; k < d.length;) {
          const x = element(d, k);
          if (!x) break;
          const v = d.subarray(x.at, x.at + x.size);
          if (x.id === 0xa1) inner = v; else if (x.id === 0x9b) dur = uint(v) / 1000;
          k = x.at + x.size;
        }
        if (inner) block(inner, dur);
      }
      i = e.at + e.size;
    }
    buf = buf.subarray(i);
  };
}

/* ---------- Taking a track out of a file ---------- */

const jobs = new Map(); // cache path → job
const opened = new Map(); // cache path → index of a finished track (the last few)

/** One pass of ffmpeg from `from` seconds. handlers: header, packet(data, at, dur). Resolves { ok, stopped, err }. */
function pass(job, from, { header, packet }) {
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-copyts', '-start_at_zero', ...(from > 0 ? ['-ss', from.toFixed(3)] : []), '-i', job.file.path,
      '-map', `0:s:${job.n}`, '-c', 'copy', '-map_metadata', '-1', '-map_chapters', '-1', '-flush_packets', '1', '-f', 'matroska', 'pipe:1'];
    const proc = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    lowPriority(proc.pid);
    let err = '';
    let stopped = false;
    job.stop = () => { stopped = true; proc.kill('SIGKILL'); };
    const read = mkvReader({ onHeader: header, onPacket: (d, at, dur) => { if (!stopped) packet(d, at, dur); } });
    proc.stderr.on('data', (d) => { if (err.length < 2000) err += d; });
    proc.stdout.on('data', (d) => { if (stopped) return; try { read(d); } catch (e) { err += e.message; job.stop(); stopped = false; } });
    proc.on('error', (e) => { err += e.message; });
    proc.on('close', (code) => { job.stop = null; resolve({ ok: code === 0, stopped, err: err.trim() }); });
  });
}

const covering = (job, t) => job.spans.find((s) => t >= s.a && t <= s.b);

/** Reads one stretch, up to the next one that's already read */
async function stretch(job, a) {
  const next = job.spans.filter((s) => s.a > a).sort((x, y) => x.a - y.a)[0];
  const end = next ? next.a : Infinity;
  const span = { a, b: a };
  job.spans.push(span);
  job.at = a;
  job.passStart = Date.now();
  let open = null; // on screen now, end not known yet
  const finish = (at) => { if (open) { if (at > open.s) keep(job, open.s, at, open.pics); open = null; } };
  const show = (at, pics) => {
    // The same picture sent again (Blu-rays do that so players can jump in) isn't a new one
    if (open && pics.length === open.pics.length && pics.every((p, i) => p.x === open.pics[i].x && p.y === open.pics[i].y && p.png.equals(open.pics[i].png))) return;
    finish(at);
    if (pics.length) open = { s: at, pics };
  };
  const moved = (at) => {
    job.at = Math.max(job.at, at);
    span.b = Math.max(span.b, open ? open.s : at);
    if (at >= end) { span.b = end; job.stop?.(); }
  };
  let r;
  if (job.kind === 'pgs') {
    const pgs = pgsReader(show);
    r = await pass(job, a, { header() {}, packet: (d, at) => { pgs.packet(d, at); if (pgs.size.w) job.size = { w: pgs.size.w, h: pgs.size.h }; moved(at); } });
    if (r.ok) finish(open ? open.s + 5 : 0);
  } else {
    let head = dvdHeader('');
    r = await pass(job, a, {
      header: (d) => { head = dvdHeader(d.toString('latin1')); if (head.w && head.h) job.size = { w: head.w, h: head.h }; },
      packet: (d, at, dur) => {
        const p = dvdPicture(d, head.colours);
        if (p) {
          const s = at + p.start;
          const e = p.stop != null && p.stop > p.start ? at + p.stop : dur && dur < 120 ? at + dur : s + 5;
          if (p.pics.length) keep(job, s, e, p.pics);
        }
        moved(at);
      },
    });
  }
  if (r.ok) span.b = end;
  // Join up stretches that now touch
  job.spans.sort((x, y) => x.a - y.a);
  job.spans = job.spans.reduce((out, s) => { const l = out[out.length - 1]; if (l && s.a <= l.b + 0.001) l.b = Math.max(l.b, s.b); else out.push(s); return out; }, []);
  return r;
}

function keep(job, s, e, pics) {
  const ms = Math.round(s * 1000);
  if (job.cues.has(ms)) return;
  job.cues.set(ms, {
    s: ms / 1000, e: Math.round(e * 1000) / 1000,
    pics: pics.map((p) => { const at = job.size_; writeSync(job.fd, p.png, 0, p.png.length, at); job.size_ += p.png.length; return [p.x, p.y, p.w, p.h, at, p.png.length]; }),
  });
}

async function work(job) {
  try {
    while (true) {
      const all = job.spans.length === 1 && job.spans[0].a <= 0 && job.spans[0].b === Infinity;
      if (all) break;
      let a = null;
      if (job.want != null && !covering(job, job.want)) {
        a = Math.max(0, job.want - LEAD);
        const before = job.spans.filter((s) => s.a <= job.want && s.b >= a).pop();
        if (before) a = before.b;
      } else {
        // Carry on from where the viewer is, then go back for what's before it
        const here = job.want != null ? covering(job, job.want) : null;
        const s = here && here.b !== Infinity ? here : job.spans.find((x) => x.b !== Infinity && x.a <= 0);
        a = s ? s.b : 0;
      }
      job.want = null;
      const r = await stretch(job, a);
      if (!r.ok && !r.stopped) throw new Error(r.err.split('\n').pop() || 'ffmpeg stopped');
      if (job.cancelled) throw new Error('cancelled');
    }
    const index = Buffer.from(JSON.stringify({ size: job.size, cues: [...job.cues.values()].sort((x, y) => x.s - y.s) }));
    const tail = Buffer.alloc(8);
    tail.writeUInt32BE(index.length, 0);
    tail.write(MAGIC, 4, 'latin1');
    const end = Buffer.concat([index, tail]);
    writeSync(job.fd, end, 0, end.length, job.size_);
    renameSync(job.tmp, job.out);
    job.done();
  } catch (err) {
    job.failed = err.message;
    job.failedAt = Date.now();
    try { rmSync(job.tmp, { force: true }); } catch { /* fine */ }
    if (!job.cancelled) console.error(`[signalbox] Picture subtitles couldn't be read: ${err.message.slice(0, 200)}`);
  } finally {
    closeSync(job.fd);
    job.fd = null;
    if (!job.failed || job.cancelled) jobs.delete(job.out);
  }
}

const pathOf = (dir, file, n) => join(dir, `${createHash('sha1').update(`${file.path}|${file.mtime}|p${n}`).digest('hex')}.pics`);

function finished(out) {
  let st;
  try { st = statSync(out); } catch { opened.delete(out); return null; }
  if (opened.has(out)) { const x = opened.get(out); opened.delete(out); opened.set(out, x); return x; }
  const fd = openSync(out, 'r');
  try {
    const tail = Buffer.alloc(8);
    readSync(fd, tail, 0, 8, st.size - 8);
    const len = tail.readUInt32BE(0);
    if (tail.toString('latin1', 4) !== MAGIC || len > st.size - 8) throw new Error('damaged');
    const b = Buffer.alloc(len);
    readSync(fd, b, 0, len, st.size - 8 - len);
    const idx = JSON.parse(b.toString());
    idx.byMs = new Map(idx.cues.map((c) => [Math.round(c.s * 1000), c]));
    opened.set(out, idx);
    if (opened.size > 6) opened.delete(opened.keys().next().value);
    return idx;
  } catch { rmSync(out, { force: true }); return null; } finally { closeSync(fd); }
}

function begin(file, track, out, at, onDone) {
  if (jobs.size >= MAX_JOBS) {
    // A failed one, or one nobody has asked about in a while, makes room
    const idle = [...jobs.values()].filter((j) => j.failed || Date.now() - j.used > 30000).sort((a, b) => a.used - b.used)[0];
    if (!idle) throw new UpstreamError('The server is already reading subtitles for several people. They\'ll show in a bit.', 503);
    idle.cancelled = true;
    idle.stop?.();
    jobs.delete(idle.out);
  }
  mkdirSync(join(out, '..'), { recursive: true });
  const tmp = `${out}.${process.pid}-${Date.now()}.tmp`;
  const job = { file, n: track.n, kind: CODECS[track.codec], out, tmp, fd: openSync(tmp, 'w+'), size_: 0, size: null, cues: new Map(), spans: [], want: at, at: 0, used: Date.now(), done: onDone };
  jobs.set(out, job);
  work(job);
  return job;
}

/** Where the subtitles' canvas sits over the video, as parts of the video's own width and height.
 *  They're drawn for the whole disc picture; rips often cut the black bars off, so the canvas can be taller. */
export function canvasBox(size, dar) {
  const sd = size.w <= 720 && size.h <= 576;
  const canvas = sd ? (dar < 1.5 ? 4 / 3 : 16 / 9) : size.w / size.h;
  const w = dar >= canvas ? 1 : canvas / dar;
  const h = dar >= canvas ? dar / canvas : 1;
  return [(1 - w) / 2, (1 - h) / 2, w, h].map((x) => Math.round(x * 1e5) / 1e5);
}

/**
 * The pictures around `at` seconds: { since, until, size, box, dar, cues: [{ s, e, pics: [[x, y, w, h, name]] }] }.
 * since–until is what this answer covers; a player asks again before it runs out, or every few seconds while
 * until hasn't got past where it is (the track is still being read).
 */
export function around(dir, file, track, at, dar, onDone = () => {}) {
  at = Math.max(0, Math.min(1e6, Number(at) || 0));
  const out = pathOf(dir, file, track.n);
  const full = finished(out);
  let since = Math.max(0, at - 30), until = at + WINDOW, cues, size;
  if (full) {
    try { const now = new Date(); utimesSync(out, now, statSync(out).mtime); } catch { /* only for the clean-up's "last used" */ }
    ({ cues, size } = full);
    if (!cues.some((c) => c.s > until)) until = 1e6;
  } else {
    let job = jobs.get(out);
    if (job && job.failed && Date.now() - job.failedAt > 60000) { jobs.delete(out); job = null; }
    if (job && job.failed) throw new UpstreamError('Those subtitles couldn\'t be read', 422);
    if (!job) job = begin(file, track, out, at, onDone);
    job.used = Date.now();
    const here = covering(job, at);
    if (here) { since = Math.max(since, here.a); until = Math.min(until, here.b); } else {
      until = since;
      const behind = at < (job.spans.length ? job.spans[job.spans.length - 1].a : 0);
      job.want = at;
      if (job.stop && (behind || at - job.at > FAR) && Date.now() - job.passStart > 5000) job.stop();
    }
    size = job.size;
    cues = [...job.cues.values()].sort((a, b) => a.s - b.s);
  }
  const v = createHash('sha1').update(out).digest('hex').slice(0, 8);
  return {
    since, until, size, dar, box: size ? canvasBox(size, dar) : null,
    // A new one always replaces what's on screen
    cues: cues.map((c, i) => ({ ...c, e: cues[i + 1] ? Math.min(c.e, cues[i + 1].s) : c.e })).filter((c) => c.e >= since && c.s <= until).map((c) => ({ s: c.s, e: c.e, pics: c.pics.map((p, i) => [...p.slice(0, 4), `${Math.round(c.s * 1000)}-${i}.png?v=${v}`]) })),
  };
}

/** One picture (PNG), or null */
export function image(dir, file, track, name) {
  const m = /^(\d{1,9})-(\d{1,2})$/.exec(name);
  if (!m) return null;
  const out = pathOf(dir, file, track.n);
  const full = finished(out);
  const job = full ? null : jobs.get(out);
  const cue = full ? full.byMs.get(Number(m[1])) : job && job.cues.get(Number(m[1]));
  const p = cue && cue.pics[Number(m[2])];
  if (!p || (job && job.fd == null)) return null;
  const b = Buffer.alloc(p[5]);
  const fd = full ? openSync(out, 'r') : job.fd;
  try { readSync(fd, b, 0, p[5], p[4]); } finally { if (full) closeSync(fd); }
  return b;
}

/** Stops everything (when SignalBox shuts down) */
export function stopAll() { for (const j of jobs.values()) { j.cancelled = true; j.stop?.(); } }
