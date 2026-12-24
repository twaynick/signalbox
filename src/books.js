// Audiobookshelf books for the in-app player: the library, one book's tracks and chapters,
// and its audio, passed through SignalBox so the Audiobookshelf token never reaches the browser.

import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { need, svc } from './services/catalog.js';
import { FFMPEG, tools } from './transcode.js';
import { cached, num, openStream, pump, request, UpstreamError } from './util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const ID = /^[a-zA-Z0-9_-]{1,64}$/;
const absCall = (path, opts = {}) => {
  const s = need('audiobookshelf');
  return request(`${s.url}${path}`, { ...opts, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key}` } });
};
const cover = (id) => `/api/img/audiobookshelf?id=${id}`;
const text = (s, n) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, n);

const libraries = remember(5 * 60000, async () => (((await absCall('/api/libraries')) || {}).libraries || []).filter((l) => l.mediaType === 'book'));

const shape = (it) => {
  const md = (it.media && it.media.metadata) || {};
  return {
    id: it.id, title: md.title || 'Untitled', author: md.authorName || (md.authors || []).map((a) => a.name).join(', ') || '',
    narrator: md.narratorName || (md.narrators || []).join(', ') || '', series: md.seriesName || '',
    durationSec: num(it.media && it.media.duration), cover: cover(it.id), addedAt: num(it.addedAt),
  };
};

export async function list(q) {
  if (!svc('audiobookshelf')) return { configured: false, items: [], total: 0 };
  const libs = await libraries();
  if (!libs.length) return { configured: true, items: [], total: 0, note: 'Audiobookshelf has no book libraries yet' };
  const lib = libs.find((l) => l.id === q.get('library')) || libs[0];
  const term = String(q.get('q') || '').trim().slice(0, 80);
  const limit = Math.max(1, Math.min(120, Math.floor(num(q.get('limit'), 60)) || 60));
  const offset = Math.max(0, Math.floor(num(q.get('offset'))));
  if (term) {
    const r = (await absCall(`/api/libraries/${encodeURIComponent(lib.id)}/search?${new URLSearchParams({ q: term, limit: '40' })}`)) || {};
    const items = (r.book || []).map((x) => shape(x.libraryItem || x));
    return { configured: true, libraries: libs.map((l) => ({ id: l.id, name: l.name })), library: lib.id, total: items.length, offset: 0, items };
  }
  const sort = q.get('sort') === 'title' ? { sort: 'media.metadata.title', desc: '0' } : { sort: 'addedAt', desc: '1' };
  // Audiobookshelf pages by page number; ask for whole pages and trim
  const pageNo = Math.floor(offset / limit);
  const r = (await absCall(`/api/libraries/${encodeURIComponent(lib.id)}/items?${new URLSearchParams({ limit: String(limit), page: String(pageNo), minified: '1', ...sort })}`)) || {};
  return { configured: true, libraries: libs.map((l) => ({ id: l.id, name: l.name })), library: lib.id, total: num(r.total), offset: pageNo * limit, items: (r.results || []).map(shape) };
}

/** One book: its audio files in order (with where each starts), chapters and details. */
export const item = remember(60000, async (id) => {
  if (!ID.test(String(id || ''))) throw new UpstreamError('Bad book id', 400);
  let it;
  try {
    it = await absCall(`/api/items/${id}?expanded=1`);
  } catch (err) {
    if (err.status === 404) throw new UpstreamError('That book isn\'t in Audiobookshelf anymore', 404);
    throw err;
  }
  if (!it || !it.media || it.mediaType === 'podcast') throw new UpstreamError('That isn\'t an audiobook', 400);
  const files = (it.media.audioFiles || []).filter((f) => !f.exclude && f.ino != null).sort((a, b) => num(a.index) - num(b.index));
  let start = 0;
  const tracks = files.map((f) => {
    const t = { ino: String(f.ino), start, duration: num(f.duration), mime: f.mimeType || 'audio/mpeg', codec: String(f.codec || '').toLowerCase() };
    start += t.duration;
    return t;
  });
  const md = it.media.metadata || {};
  return {
    ...shape(it), durationSec: num(it.media.duration) || start,
    description: text(md.description, 6000),
    inSeries: (Array.isArray(md.series) ? md.series : []).filter((s) => s && s.id && s.name).slice(0, 4).map((s) => ({ id: String(s.id), name: text(s.name, 120), sequence: String(s.sequence ?? '') })),
    libraryId: String(it.libraryId || ''), publishedYear: md.publishedYear || '', genres: (md.genres || []).slice(0, 3),
    chapters: (it.media.chapters || []).map((c) => ({ title: text(c.title, 120) || 'Chapter', start: num(c.start), end: num(c.end) })),
    tracks,
    hasEbookOnly: !tracks.length,
  };
});

/** The audiobooks of one series, in order. Books without a number come last, and ebooks are left out. */
const seriesBooks = remember(60000, async (libraryId, seriesId) => {
  const qs = new URLSearchParams({ limit: '200', page: '0', minified: '1', filter: `series.${Buffer.from(seriesId).toString('base64')}` });
  const r = (await absCall(`/api/libraries/${encodeURIComponent(libraryId)}/items?${qs}`)) || {};
  const place = (x) => { const n = parseFloat(((x.media && x.media.metadata && x.media.metadata.series) || {}).sequence); return Number.isFinite(n) ? n : Infinity; };
  return (r.results || []).filter((x) => x.media && x.media.duration > 0)
    .map((x) => ({ ...shape(x), place: place(x) }))
    .sort((a, b) => (a.place === b.place ? a.title.localeCompare(b.title) : a.place - b.place));
});

/** Every series this book is in that has other audiobooks: [{ name, items }] */
export async function seriesOf(id) {
  const b = await item(id);
  if (!b.libraryId) return [];
  const all = await Promise.all(b.inSeries.map(async (s) => ({ name: s.name, items: (await seriesBooks(b.libraryId, s.id)).map(({ place, ...x }) => ({ ...x, number: Number.isFinite(place) ? place : null })) })));
  return all.filter((s) => s.items.some((x) => x.id !== b.id));
}

/** The id of the book to play after this one: the next number in its series that isn't finished yet, or null. */
export async function nextOf(id, isDone = () => false) {
  for (const s of await seriesOf(id)) {
    const here = s.items.find((x) => x.id === id);
    if (!here || here.number === null) continue;
    const next = s.items.find((x) => x.number !== null && x.number > here.number && !isDone(x.id));
    if (next) return next.id;
  }
  return null;
}

/** Streams one audio file of a book, passing the browser's Range through so seeking works. */
export async function stream(req, res, id, ino) {
  const book = await item(id);
  const track = book.tracks.find((t) => t.ino === String(ino));
  if (!track) throw new UpstreamError('That file isn\'t part of this book', 404);
  const s = need('audiobookshelf');
  const headers = { Authorization: `Bearer ${s.key}` };
  if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) headers.Range = req.headers.range;
  let up;
  try {
    up = await openStream(`${s.url}/api/items/${encodeURIComponent(id)}/file/${encodeURIComponent(ino)}`, { headers });
  } catch {
    throw new UpstreamError('Audiobookshelf is unreachable', 504);
  }
  if (!(up.status === 200 || up.status === 206)) {
    if (up.body) up.body.cancel().catch(() => {});
    throw new UpstreamError(`Audiobookshelf answered ${up.status}`, 502);
  }
  const type = up.headers.get('content-type') || '';
  const out = {
    'Content-Type': type.startsWith('audio/') ? type : track.mime.startsWith('audio/') ? track.mime : 'audio/mpeg',
    'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  };
  for (const h of ['content-length', 'content-range']) if (up.headers.get(h)) out[h] = up.headers.get(h);
  res.writeHead(up.status, out);
  if (req.method === 'HEAD' || !up.body) return res.end();
  pump(Readable.fromWeb(up.body), res);
}

/* ---------- TVs ---------- */

// What every TV plays as it is, and what Roku calls it. Anything else (Opus, OGG, WMA…) is converted on the way.
const TV_FORMAT = { mp3: 'mp3', aac: 'mp4', flac: 'flac' };
const formatOf = (t) => {
  if (t.codec) return t.codec === 'aac' && !/mp4|m4a|m4b/.test(t.mime) ? null : TV_FORMAT[t.codec] || null;
  return /mpeg|mp3/.test(t.mime) ? 'mp3' : /mp4|m4a|m4b/.test(t.mime) ? 'mp4' : /flac/.test(t.mime) ? 'flac' : null;
};

const mapOver = async (fn) => (await Promise.allSettled((await libraries()).map(fn))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));

/** The top of a TV's Books page: what's new in every book library, and the libraries themselves. */
export async function tvHome() {
  const each = await mapOver(async (l) => ({ l, d: await list(new URLSearchParams({ library: l.id, limit: '30' })) }));
  const libs = await libraries();
  if (libs.length && !each.length) throw new UpstreamError('Audiobookshelf didn\'t send its books', 502);
  return {
    recent: each.flatMap((x) => x.d.items).sort((a, b) => b.addedAt - a.addedAt).slice(0, 30),
    libraries: each.map(({ l, d }) => ({ id: l.id, name: l.name, total: d.total })),
  };
}

/** Books for a TV search, from every library */
export async function tvSearch(term) {
  return (await mapOver((l) => list(new URLSearchParams({ library: l.id, q: term })))).flatMap((d) => d.items).slice(0, 24);
}

/** One book with everything a TV needs to play it: each file's address, and the address of a converted one. */
export async function tvItem(id) {
  const b = await item(id);
  const tracks = b.tracks.map((t) => {
    const at = `/api/stream/book/${encodeURIComponent(b.id)}/${encodeURIComponent(t.ino)}`;
    const format = formatOf(t);
    return { start: t.start, duration: t.duration, stream: at, format: format || 'mp3', direct: !!format, convert: `${at}?convert=1` };
  });
  // No chapters, but several files: the files are the next best thing to jump between
  const chapters = b.chapters.length || tracks.length < 2 ? b.chapters : tracks.map((t, i) => ({ title: `Part ${i + 1}`, start: t.start, end: t.start + t.duration }));
  return { ...b, tracks, chapters };
}

export const connected = () => !!svc('audiobookshelf');

const MAX_CONVERTING = 8;
let converting = 0;

/**
 * One file of a book as MP3, from `start` seconds in and at `speed`, for what a TV can't do itself: a Roku has
 * no way to play audio faster, and no TV plays every format. The pitch stays the same. ffmpeg waits
 * for the TV to take what it made, so this costs next to nothing.
 */
export async function convert(req, res, id, ino, { start = 0, speed = 1 } = {}) {
  const book = await item(id);
  const track = book.tracks.find((t) => t.ino === String(ino));
  if (!track) throw new UpstreamError('That file isn\'t part of this book', 404);
  const rate = Math.max(0.5, Math.min(2, num(speed, 1) || 1));
  const from = Math.max(0, Math.min(num(start), Math.max(0, (track.duration || Infinity) - 1)));
  const out = { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  if (req.method === 'HEAD') { res.writeHead(200, out); return res.end(); }
  if (!(await tools()).ffmpeg) throw new UpstreamError('ffmpeg isn\'t installed in this container', 501);
  if (converting >= MAX_CONVERTING) throw new UpstreamError('The server is converting too many books at once. Try again in a bit.', 503);
  const s = need('audiobookshelf');
  if (res.destroyed) return undefined;
  converting++;
  return new Promise((resolve, reject) => {
    let sent = false;
    let gone = false;
    let err = '';
    const proc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-rw_timeout', '30000000', '-headers', `Authorization: Bearer ${s.key}\r\n`,
      ...(from > 0 ? ['-ss', String(from)] : []), '-i', `${s.url}/api/items/${encodeURIComponent(id)}/file/${encodeURIComponent(ino)}`,
      '-map', '0:a:0', '-vn', '-map_metadata', '-1', ...(rate !== 1 ? ['-filter:a', `atempo=${rate}`] : []),
      '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let counted = true;
    const done = () => { if (counted) { counted = false; converting--; } };
    res.on('close', () => { gone = true; if (proc.exitCode === null) proc.kill('SIGKILL'); });
    proc.stderr.on('data', (d) => { if (err.length < 2000) err += d; });
    proc.stdout.on('data', (chunk) => {
      if (gone) return;
      if (!sent) { sent = true; res.writeHead(200, out); }
      if (!res.write(chunk)) { proc.stdout.pause(); res.once('drain', () => proc.stdout.resume()); }
    });
    proc.on('error', () => { done(); if (!sent && !gone) reject(new UpstreamError('ffmpeg couldn\'t start', 500)); else resolve(); });
    proc.on('close', (code) => {
      done();
      if (gone) return resolve();
      if (sent) {
        // Stopped partway: cut the connection, so the TV knows it isn't the end of the file
        if (code !== 0) { console.error(`[signalbox] converting a book stopped: ${err.trim().split('\n').slice(-1)[0].slice(0, 200)}`); res.destroy(); } else res.end();
        return resolve();
      }
      return reject(new UpstreamError('That part of the book couldn\'t be converted', 502));
    });
  });
}
