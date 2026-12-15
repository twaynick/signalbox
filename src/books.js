// Audiobookshelf books for the in-app player: the library, one book's tracks and chapters,
// and its audio, passed through SignalBox so the Audiobookshelf token never reaches the browser.

import { Readable } from 'node:stream';
import { need, svc } from './services/catalog.js';
import { cached, num, request, UpstreamError } from './util.js';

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
    const t = { ino: String(f.ino), start, duration: num(f.duration), mime: f.mimeType || 'audio/mpeg' };
    start += t.duration;
    return t;
  });
  const md = it.media.metadata || {};
  return {
    ...shape(it), durationSec: num(it.media.duration) || start,
    description: text(md.description, 1500), publishedYear: md.publishedYear || '', genres: (md.genres || []).slice(0, 3),
    chapters: (it.media.chapters || []).map((c) => ({ title: text(c.title, 120) || 'Chapter', start: num(c.start), end: num(c.end) })),
    tracks,
    hasEbookOnly: !tracks.length,
  };
});

/** Streams one audio file of a book, passing the browser's Range through so seeking works. */
export async function stream(req, res, id, ino) {
  const book = await item(id);
  if (!book.tracks.some((t) => t.ino === String(ino))) throw new UpstreamError('That file isn\'t part of this book', 404);
  const s = need('audiobookshelf');
  const headers = { Authorization: `Bearer ${s.key}` };
  if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) headers.Range = req.headers.range;
  let up;
  try {
    up = await fetch(`${s.url}/api/items/${encodeURIComponent(id)}/file/${encodeURIComponent(ino)}`, { headers, redirect: 'manual', signal: AbortSignal.timeout(30000) });
  } catch {
    throw new UpstreamError('Audiobookshelf is unreachable', 504);
  }
  if (!(up.status === 200 || up.status === 206)) {
    if (up.body) up.body.cancel().catch(() => {});
    throw new UpstreamError(`Audiobookshelf answered ${up.status}`, 502);
  }
  const type = up.headers.get('content-type') || '';
  const out = {
    'Content-Type': type.startsWith('audio/') || type === 'application/octet-stream' ? (type.startsWith('audio/') ? type : 'audio/mpeg') : 'audio/mpeg',
    'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  };
  for (const h of ['content-length', 'content-range']) if (up.headers.get(h)) out[h] = up.headers.get(h);
  res.writeHead(up.status, out);
  if (req.method === 'HEAD' || !up.body) return res.end();
  const body = Readable.fromWeb(up.body);
  body.on('error', () => res.destroy());
  req.on('close', () => body.destroy());
  body.pipe(res);
}
