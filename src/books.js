// Audiobookshelf books and podcasts for the in-app player: the library, one book's tracks and chapters,
// and its audio, passed through SignalBox so the Audiobookshelf token never reaches the browser.

import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { need, svc } from './services/catalog.js';
import { FFMPEG, tools } from './transcode.js';
import { cached, num, openStream, pump, request, UpstreamError } from './util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

// A podcast episode goes everywhere a book does, under '<podcast>.<episode>'. No id of Audiobookshelf's has a dot in it.
const ID = /^[a-zA-Z0-9_-]{1,64}$/;
const EPISODE = /^([a-zA-Z0-9_-]{1,64})\.([a-zA-Z0-9_-]{1,64})$/;
const absCall = (path, opts = {}) => {
  const s = need('audiobookshelf');
  return request(`${s.url}${path}`, { ...opts, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key}` } });
};
const cover = (id) => `/api/img/audiobookshelf?id=${id}`;
const text = (s, n) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, n);

const allLibraries = remember(5 * 60000, async () => ((await absCall('/api/libraries')) || {}).libraries || []);
const librariesOf = async (type) => (await allLibraries()).filter((l) => l.mediaType === type);
const libraries = () => librariesOf('book');
/** Which of the two there are, for the tabs on top of the Books page */
const kinds = async () => ({ hasBooks: (await libraries()).length > 0, hasPodcasts: (await librariesOf('podcast')).length > 0 });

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
  const [libs, has] = [await libraries(), await kinds()];
  if (!libs.length) return { configured: true, ...has, items: [], total: 0, note: 'Audiobookshelf has no book libraries yet' };
  const lib = libs.find((l) => l.id === q.get('library')) || libs[0];
  const term = String(q.get('q') || '').trim().slice(0, 80);
  const limit = Math.max(1, Math.min(120, Math.floor(num(q.get('limit'), 60)) || 60));
  const offset = Math.max(0, Math.floor(num(q.get('offset'))));
  if (term) {
    const r = (await absCall(`/api/libraries/${encodeURIComponent(lib.id)}/search?${new URLSearchParams({ q: term, limit: '40' })}`)) || {};
    const items = (r.book || []).map((x) => shape(x.libraryItem || x));
    return { configured: true, ...has, libraries: libs.map((l) => ({ id: l.id, name: l.name })), library: lib.id, total: items.length, offset: 0, items };
  }
  const sort = q.get('sort') === 'title' ? { sort: 'media.metadata.title', desc: '0' } : { sort: 'addedAt', desc: '1' };
  // Audiobookshelf pages by page number; ask for whole pages and trim
  const pageNo = Math.floor(offset / limit);
  const r = (await absCall(`/api/libraries/${encodeURIComponent(lib.id)}/items?${new URLSearchParams({ limit: String(limit), page: String(pageNo), minified: '1', ...sort })}`)) || {};
  return { configured: true, ...has, libraries: libs.map((l) => ({ id: l.id, name: l.name })), library: lib.id, total: num(r.total), offset: pageNo * limit, items: (r.results || []).map(shape) };
}

/** One book: its audio files in order (with where each starts), chapters and details. */
const book = remember(60000, async (id) => {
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

export const item = (id) => (EPISODE.test(String(id)) ? episode(id) : book(id));

/* ---------- Podcasts ---------- */

const CHARS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };
const letters = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (all, d, x, name) => {
  if (name) return CHARS[name.toLowerCase()] ?? all;
  const n = d ? Number(d) : parseInt(x, 16);
  return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
});
/** Show notes are HTML. This keeps the words and where the lines end. */
const notes = (s, n) => letters(String(s || '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/(p|h[1-6]|ul|ol)>/gi, '\n\n').replace(/<br\b[^>]*>|<\/div>/gi, '\n').replace(/<[^>]*>/g, ' '))
  .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const line = (s, n) => notes(s, n * 2).replace(/\s+/g, ' ').slice(0, n);

const showShape = (it) => {
  const md = (it.media && it.media.metadata) || {};
  return { id: it.id, title: md.title || 'Untitled', author: md.author || '', cover: cover(it.id), episodes: num(it.media && it.media.numEpisodes), addedAt: num(it.addedAt) };
};
const epShape = (e, show) => ({
  id: `${show.id}.${e.id}`, podcast: show.id, title: line(e.title, 300) || 'Untitled', author: show.title, narrator: '', series: '', cover: show.cover,
  durationSec: num(e.duration) || num(e.audioFile && e.audioFile.duration), at: num(e.publishedAt), addedAt: num(e.publishedAt) || num(e.addedAt),
  season: String(e.season || ''), number: String(e.episode || ''), about: line(e.subtitle || e.description, 220),
});

/** Oldest first. By date, or by number when some episode has no date (files that were put there by hand). */
function inOrder(list) {
  const name = (a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric: true });
  if (list.every((e) => e.publishedAt)) return [...list].sort((a, b) => a.publishedAt - b.publishedAt || name(a, b));
  const n = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : Infinity; };
  const by = (a, b) => (a === b ? 0 : a - b);
  return [...list].sort((a, b) => by(n(a.season), n(b.season)) || by(n(a.episode), n(b.episode)) || name(a, b));
}

const rawPodcast = remember(60000, async (id) => {
  if (!ID.test(String(id || ''))) throw new UpstreamError('Bad podcast id', 400);
  let it;
  try {
    it = await absCall(`/api/items/${id}?expanded=1`);
  } catch (err) {
    if (err.status === 404) throw new UpstreamError('That podcast isn\'t in Audiobookshelf anymore', 404);
    throw err;
  }
  if (!it || !it.media || it.mediaType !== 'podcast') throw new UpstreamError('That isn\'t a podcast', 400);
  const show = showShape(it);
  const eps = inOrder((it.media.episodes || []).filter((e) => e && e.id && e.audioFile && e.audioFile.ino != null));
  return { show, md: it.media.metadata || {}, eps, list: eps.map((e) => epShape(e, show)) };
});

/** One podcast and its episodes, oldest first. */
export async function podcast(id) {
  const { show, md, list: items } = await rawPodcast(id);
  return { ...show, description: notes(md.description, 6000), genres: (md.genres || []).slice(0, 3).map(String), serial: md.type === 'serial', episodes: items };
}

/** One episode, in the shape of a book: one file, and chapters if it has them. */
async function episode(id) {
  const [, showId, epId] = EPISODE.exec(String(id));
  const { show, md, eps, list: items } = await rawPodcast(showId);
  const i = eps.findIndex((e) => e.id === epId);
  if (i < 0) throw new UpstreamError('That episode isn\'t in Audiobookshelf anymore', 404);
  const e = eps[i];
  const f = e.audioFile;
  return {
    ...items[i], host: md.author || '', durationSec: items[i].durationSec || 0,
    description: notes(e.description || e.subtitle, 8000), inSeries: [], libraryId: '', publishedYear: '', genres: [],
    chapters: (e.chapters || []).map((c) => ({ title: text(c.title, 120) || 'Chapter', start: num(c.start), end: num(c.end) })),
    tracks: [{ ino: String(f.ino), start: 0, duration: items[i].durationSec, mime: f.mimeType || 'audio/mpeg', codec: String(f.codec || '').toLowerCase() }],
    hasEbookOnly: false,
    id: `${show.id}.${e.id}`,
  };
}

const shows = remember(60000, async (libraryId) => {
  const qs = new URLSearchParams({ limit: '1000', page: '0', minified: '1', sort: 'media.metadata.title', desc: '0' });
  return (((await absCall(`/api/libraries/${encodeURIComponent(libraryId)}/items?${qs}`)) || {}).results || []).map(showShape);
});

const RECENT = 100;
/** The newest episodes of a library. Audiobookshelf leaves out what the key's own account has finished, but somebody else
 *  here may not have heard those yet, so the podcasts of the last ones finished are looked at too. */
const recentEpisodes = remember(60000, async (libraryId) => {
  const [r, me, mine] = await Promise.all([
    absCall(`/api/libraries/${encodeURIComponent(libraryId)}/recent-episodes?limit=${RECENT}&page=0`),
    absCall('/api/me').catch(() => null),
    shows(libraryId),
  ]);
  const here = new Map(mine.map((s) => [s.id, s]));
  const out = new Map();
  for (const e of (r && r.episodes) || []) {
    const show = here.get(e.libraryItemId) || (e.podcast && showShape({ id: e.libraryItemId, media: e.podcast }));
    if (show && e.audioFile) out.set(e.id, epShape(e, show));
  }
  const done = ((me && me.mediaProgress) || []).filter((p) => p.episodeId && p.isFinished && here.has(p.libraryItemId))
    .sort((a, b) => num(b.finishedAt || b.lastUpdate) - num(a.finishedAt || a.lastUpdate)).slice(0, 60);
  const heard = new Set(done.map((p) => p.episodeId));
  const from = [...new Set(done.map((p) => p.libraryItemId))].slice(0, 12);
  for (const x of await Promise.allSettled(from.map(rawPodcast))) {
    if (x.status !== 'fulfilled') continue;
    x.value.eps.forEach((e, i) => { if (heard.has(e.id)) out.set(e.id, x.value.list[i]); });
  }
  return [...out.values()].sort((a, b) => b.addedAt - a.addedAt).slice(0, RECENT);
});

/** The Podcasts page: every podcast A to Z and the newest episodes, or what matches a search. */
export async function podcasts(q) {
  if (!svc('audiobookshelf')) return { configured: false, shows: [], recent: [] };
  const libs = await librariesOf('podcast');
  const has = await kinds();
  if (!libs.length) return { configured: true, ...has, shows: [], recent: [], note: 'Audiobookshelf has no podcast library yet' };
  const each = async (fn) => {
    const got = await Promise.allSettled(libs.map(fn));
    if (got.every((r) => r.status === 'rejected')) throw got[0].reason;
    return got.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  };
  const all = (await each((l) => shows(l.id))).sort((a, b) => a.title.localeCompare(b.title));
  const term = String(q.get('q') || '').trim().slice(0, 80);
  if (!term) return { configured: true, ...has, shows: all, recent: (await each((l) => recentEpisodes(l.id))).sort((a, b) => b.addedAt - a.addedAt) };
  const low = term.toLowerCase();
  const found = await each(async (l) => (((await absCall(`/api/libraries/${encodeURIComponent(l.id)}/search?${new URLSearchParams({ q: term, limit: '24' })}`)) || {}).episodes || [])
    .flatMap(({ libraryItem: it }) => (it && it.recentEpisode && it.recentEpisode.audioFile ? [epShape(it.recentEpisode, showShape(it))] : [])));
  return { configured: true, ...has, shows: all.filter((s) => `${s.title}\n${s.author}`.toLowerCase().includes(low)), recent: found };
}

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
  const ep = EPISODE.exec(String(id));
  if (ep) {
    // The episode that came out after this one
    const { list: items } = await rawPodcast(ep[1]);
    const i = items.findIndex((x) => x.id === id);
    const next = i < 0 ? null : items.slice(i + 1).find((x) => !isDone(x.id));
    return next ? next.id : null;
  }
  for (const s of await seriesOf(id)) {
    const here = s.items.find((x) => x.id === id);
    if (!here || here.number === null) continue;
    const next = s.items.find((x) => x.number !== null && x.number > here.number && !isDone(x.id));
    if (next) return next.id;
  }
  return null;
}

const fileUrl = (id, ino) => `${need('audiobookshelf').url}/api/items/${encodeURIComponent(String(id).split('.')[0])}/file/${encodeURIComponent(ino)}`;

/** Streams one audio file of a book, passing the browser's Range through so seeking works. */
export async function stream(req, res, id, ino) {
  const track = (await item(id)).tracks.find((t) => t.ino === String(ino));
  if (!track) throw new UpstreamError('That file isn\'t part of this book', 404);
  const s = need('audiobookshelf');
  const headers = { Authorization: `Bearer ${s.key}` };
  if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) headers.Range = req.headers.range;
  let up;
  try {
    up = await openStream(fileUrl(id, ino), { headers });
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

/** Books for a TV, a page at a time. A podcast library is its newest episodes, which play like books. */
export async function tvList(q) {
  const pod = (await librariesOf('podcast')).find((l) => l.id === q.get('library'));
  if (!pod) return list(q);
  const all = await recentEpisodes(pod.id);
  const offset = Math.max(0, Math.floor(num(q.get('offset'))));
  const limit = Math.max(1, Math.min(120, Math.floor(num(q.get('limit'), 60)) || 60));
  return { library: pod.id, total: all.length, offset, items: all.slice(offset, offset + limit) };
}

/** The top of a TV's Books page: what's new in every book library, and the libraries themselves. */
export async function tvHome() {
  const each = await mapOver(async (l) => ({ l, d: await list(new URLSearchParams({ library: l.id, limit: '30' })) }));
  const libs = await libraries();
  if (libs.length && !each.length) throw new UpstreamError('Audiobookshelf didn\'t send its books', 502);
  const pods = (await Promise.allSettled((await librariesOf('podcast')).map(async (l) => ({ l, eps: await recentEpisodes(l.id) })))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  // Podcasts come after the books, and are only what's new when there are no books
  const fresh = each.length ? each.flatMap((x) => x.d.items) : pods.flatMap((x) => x.eps);
  return {
    recent: fresh.sort((a, b) => b.addedAt - a.addedAt).slice(0, 30),
    libraries: [...each.map(({ l, d }) => ({ id: l.id, name: l.name, total: d.total })), ...pods.map(({ l, eps }) => ({ id: l.id, name: l.name, total: eps.length }))],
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
  // An episode's page has the podcast's name above it, where a book has its series
  if (b.podcast) return { ...b, tracks, chapters, series: b.author, author: b.host && b.host !== b.author ? b.host : '', publishedYear: b.at ? new Date(b.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '', description: b.description.replace(/\s+/g, ' ') };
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
  const track = (await item(id)).tracks.find((t) => t.ino === String(ino));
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
      ...(from > 0 ? ['-ss', String(from)] : []), '-i', fileUrl(id, ino),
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
