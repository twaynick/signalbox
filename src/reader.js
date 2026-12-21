// The book and comic reader inside SignalBox (admins, like the Reading card it opens from).
// Comics and manga come page by page from Kavita or Komga, which already unpack CBZ, CBR and the rest.
// EPUBs are downloaded once into a cache and read here, one cleaned-up chapter at a time.
// PDFs are passed through to the browser's own PDF viewer. Calibre-Web gives EPUB, CBZ or PDF files.
// Your place is kept in SignalBox for each person, and comic pages are also saved back to Kavita/Komga.

import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join, extname, posix } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as store from './store.js';
import { svc, byId } from './services/catalog.js';
import { kavita, komga, calibreweb } from './services/readers.js';
import { openZip } from './zip.js';
import { parseBook, cleanChapter, IMAGE_TYPES } from './epub.js';
import { num, UpstreamError } from './util.js';

const MAX_FILE = 300 * 1024 * 1024; // one book
export const CACHE_MAX = 1024 * 1024 * 1024; // all cached books together
const cacheDir = () => join(store.configDir, 'cache', 'books');
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);

/** Book ids as the Reading card gives them: kavita:<seriesId>, komga:b<bookId> or komga:s<seriesId>, calibreweb:<id>. */
export function parseId(svcName, id) {
  if (svcName === 'kavita' && /^\d{1,10}$/.test(id)) return { svc: 'kavita', series: Number(id) };
  if (svcName === 'kavita' && /^c\d{1,10}$/.test(id)) return { svc: 'kavita', chapter: Number(id.slice(1)) };
  if (svcName === 'komga' && /^[bs][A-Za-z0-9]{1,40}$/.test(id)) return { svc: 'komga', [id[0] === 'b' ? 'book' : 'series']: id.slice(1) };
  if (svcName === 'calibreweb' && /^\d{1,12}$/.test(id)) return { svc: 'calibreweb', book: id };
  throw new UpstreamError('That book can\'t be opened here', 404);
}

const docs = new Map(); // key → what /open found, so pages and chapters don't look it up again
const remember = (doc) => { doc.key = sha(`${doc.svc}|${doc.ref}|${doc.kind}`); docs.set(doc.key, doc); if (docs.size > 200) docs.delete(docs.keys().next().value); return doc; };
function docOf(key) {
  const d = docs.get(String(key));
  if (!d) throw new UpstreamError('Open the book again', 404);
  if (!svc(d.svc)) throw new UpstreamError(`${byId(d.svc).name} isn't connected`, 404);
  return d;
}

/* ---------- Downloading a file into the cache ---------- */

async function download(res, name) {
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new UpstreamError(`${name} wouldn't hand over that file. Check that its account is allowed to download.`, 502);
    if (res.status === 404) throw new UpstreamError(`${name} doesn't have that file anymore`, 404);
    throw new UpstreamError(`${name} answered ${res.status}`, 502);
  }
  if (num(res.headers.get('content-length')) > MAX_FILE) throw new UpstreamError('That book is too big to open here', 413);
  return res;
}

async function cached(id, ext, fetcher) {
  mkdirSync(cacheDir(), { recursive: true });
  const file = join(cacheDir(), `${sha(id)}${ext}`);
  if (existsSync(file)) { const t = new Date(); try { utimesSync(file, t, t); } catch { /* fine */ } return file; }
  const res = await fetcher();
  const tmp = `${file}.${process.pid}.part`;
  let seen = 0;
  const limit = new Transform({ transform(chunk, _e, cb) { seen += chunk.length; cb(seen > MAX_FILE ? new UpstreamError('That book is too big to open here', 413) : null, chunk); } });
  try {
    await pipeline(Readable.fromWeb(res.body), limit, createWriteStream(tmp, { mode: 0o600 }));
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  trim();
  return file;
}

/** Keep the cache under its size: the books opened longest ago go first. */
function trim() {
  const dir = cacheDir();
  const files = readdirSync(dir).filter((f) => !f.endsWith('.part')).map((f) => { const st = statSync(join(dir, f)); return { f, size: st.size, at: st.mtimeMs }; }).sort((a, b) => b.at - a.at);
  let total = 0;
  for (const x of files) { total += x.size; if (total > CACHE_MAX) rmSync(join(dir, x.f), { force: true }); }
}

/* ---------- Opening a book ---------- */

const zips = new Map(); // file → open zip, a few kept open
function zipOf(file) {
  if (zips.has(file)) { const z = zips.get(file); zips.delete(file); zips.set(file, z); return z; }
  const z = openZip(file);
  zips.set(file, z);
  if (zips.size > 6) { const [k, old] = zips.entries().next().value; zips.delete(k); old.close(); }
  return z;
}

const IMG = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function fromFile(doc, file) {
  if (doc.kind === 'pdf') return { ...doc, file };
  const z = zipOf(file);
  if (doc.kind === 'epub') {
    const book = parseBook(z);
    return { ...doc, file, title: doc.title || book.title, author: book.author, spine: book.spine, toc: book.toc, chapters: book.spine.length };
  }
  // A CBZ: its pictures in name order are the pages
  const pages = [...z.entries.keys()].filter((n) => IMG.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n)).sort(natural);
  if (!pages.length) throw new UpstreamError('That comic has no pages', 422);
  return { ...doc, file, kind: 'pages', zipPages: pages, pages: pages.length };
}

async function openKavita(ref) {
  let chapterId = ref.chapter;
  if (!chapterId) {
    const cp = await kavita(`/api/Reader/continue-point?seriesId=${ref.series}`);
    chapterId = cp && num(cp.id);
    if (!chapterId) throw new UpstreamError('Kavita has nothing to read in that series', 404);
  }
  const info = await kavita(`/api/Reader/chapter-info?chapterId=${chapterId}`);
  if (!info) throw new UpstreamError('Kavita couldn\'t open that chapter', 502);
  const prog = await kavita(`/api/Reader/get-progress?chapterId=${chapterId}`).catch(() => null);
  const base = {
    svc: 'kavita', ref: `c${chapterId}`, title: String(info.title || info.seriesName || 'Untitled').slice(0, 200), sub: String(info.subtitle || '').slice(0, 120),
    kavita: { chapterId, volumeId: num(info.volumeId), seriesId: num(info.seriesId), libraryId: num(info.libraryId) },
    sourcePage: prog ? num(prog.pageNum) : 0,
  };
  const fmt = num(info.seriesFormat, -1);
  if (fmt === 0 || fmt === 1) return remember({ ...base, kind: 'pages', pages: num(info.pages) });
  if (fmt === 3) {
    const file = await cached(`kavita|${chapterId}`, '.epub', async () => download(await kavita(`/api/Download/chapter?chapterId=${chapterId}`, { raw: true, accept: '*/*', timeout: 120000 }), 'Kavita'));
    return remember(fromFile({ ...base, kind: 'epub' }, file));
  }
  if (fmt === 4) return remember({ ...base, kind: 'pdf' });
  throw new UpstreamError('Kavita doesn\'t know what kind of file that is', 422);
}

async function openKomga(ref) {
  let bookId = ref.book;
  if (!bookId) {
    const list = await komga(`/api/v1/series/${encodeURIComponent(ref.series)}/books?sort=metadata.numberSort,asc&size=500`);
    const books = (list && list.content) || [];
    const next = books.find((b) => !(b.readProgress && b.readProgress.completed)) || books[0];
    if (!next) throw new UpstreamError('Komga has no books in that series', 404);
    bookId = next.id;
  }
  if (!/^[A-Za-z0-9]{1,40}$/.test(String(bookId))) throw new UpstreamError('Bad book id', 400);
  const b = await komga(`/api/v1/books/${bookId}`);
  const media = (b && b.media) || {};
  const base = {
    svc: 'komga', ref: `b${bookId}`, title: String((b.metadata && b.metadata.title) || b.name || 'Untitled').slice(0, 200), sub: String(b.seriesTitle || '').slice(0, 120),
    komga: { bookId }, sourcePage: b.readProgress ? Math.max(0, num(b.readProgress.page) - 1) : 0,
  };
  if (media.status && media.status !== 'READY') throw new UpstreamError('Komga hasn\'t finished looking at that book yet', 409);
  if (media.mediaProfile === 'PDF') return remember({ ...base, kind: 'pdf' });
  if (media.mediaProfile === 'EPUB') {
    const file = await cached(`komga|${bookId}`, '.epub', async () => download(await komga(`/api/v1/books/${bookId}/file`, { raw: true, accept: '*/*', timeout: 120000 }), 'Komga'));
    return remember(fromFile({ ...base, kind: 'epub' }, file));
  }
  return remember({ ...base, kind: 'pages', pages: num(media.pagesCount) });
}

async function openCalibre(ref) {
  // Calibre-Web's OPDS feed downloads by format; try the ones this reader can open
  for (const [fmt, kind] of [['epub', 'epub'], ['cbz', 'pages'], ['pdf', 'pdf']]) {
    const res = await calibreweb(`/opds/download/${ref.book}/${fmt}/`, { raw: true, timeout: 120000 });
    if (res.status === 404 || (res.headers.get('content-type') || '').includes('text/html')) { try { await res.body?.cancel(); } catch { /* fine */ } continue; }
    const file = await cached(`calibreweb|${ref.book}|${fmt}`, `.${fmt}`, async () => download(res, 'Calibre-Web'));
    if (res.bodyUsed === false) { try { await res.body?.cancel(); } catch { /* fine */ } }
    return remember(fromFile({ svc: 'calibreweb', ref: ref.book, kind, title: '', sub: '', sourcePage: 0 }, file));
  }
  throw new UpstreamError('That book has no EPUB, CBZ or PDF in Calibre-Web', 422);
}

/* ---------- Where each person is ---------- */

const placeKey = (d) => `read:${d.svc}:${d.ref}`;
function placeOf(u, d) {
  const all = store.get().progress[u.id] || {};
  return all[placeKey(d)] || null;
}

export async function open(u, svcName, id) {
  const ref = parseId(svcName, String(id));
  if (!svc(ref.svc)) throw new UpstreamError(`${byId(ref.svc).name} isn't connected`, 404);
  const d = ref.svc === 'kavita' ? await openKavita(ref) : ref.svc === 'komga' ? await openKomga(ref) : await openCalibre(ref);
  const mine = placeOf(u, d);
  const place = d.kind === 'pages'
    ? { page: Math.max(0, Math.min(d.pages - 1, mine && mine.page != null && mine.at > 0 ? mine.page : d.sourcePage || 0)) }
    : d.kind === 'epub' ? { ch: Math.max(0, Math.min(d.chapters - 1, num(mine && mine.ch))), pos: Math.max(0, Math.min(1, Number(mine && mine.pos) || 0)) } : {};
  return {
    key: d.key, kind: d.kind, title: d.title, sub: d.sub || d.author || '', source: byId(d.svc).name, svc: d.svc,
    pages: d.pages || null, chapters: d.chapters || null, toc: d.toc || [], place,
  };
}

export function saveProgress(u, key, b) {
  const d = docOf(key);
  const all = (store.get().progress[u.id] ||= {});
  const at = Date.now();
  if (d.kind === 'pages') {
    const page = Math.floor(num(b.page, -1));
    if (!(page >= 0 && page < d.pages)) throw new UpstreamError('Bad page', 400);
    all[placeKey(d)] = { page, of: d.pages, at };
    store.save();
    // Comics: Kavita and Komga keep the place too, so their own apps agree
    const done = page >= d.pages - 1;
    const sync = d.svc === 'kavita'
      ? kavita('/api/Reader/progress', { method: 'POST', body: { ...d.kavita, pageNum: page + (done ? 1 : 0) } })
      : d.svc === 'komga' ? komga(`/api/v1/books/${d.komga.bookId}/read-progress`, { method: 'PATCH', body: done ? { page: page + 1, completed: true } : { page: page + 1 } }) : null;
    if (sync) sync.catch((err) => console.error(`[signalbox] reading progress not saved in ${byId(d.svc).name}: ${err.message}`));
    return { ok: true };
  }
  if (d.kind === 'epub') {
    const ch = Math.floor(num(b.ch, -1));
    if (!(ch >= 0 && ch < d.chapters)) throw new UpstreamError('Bad chapter', 400);
    const pos = Math.max(0, Math.min(1, Number(b.pos) || 0));
    all[placeKey(d)] = { ch, pos, of: d.chapters, at };
    store.save();
    if (d.svc === 'kavita') kavita('/api/Reader/progress', { method: 'POST', body: { ...d.kavita, pageNum: ch } }).catch(() => {});
    return { ok: true };
  }
  return { ok: true };
}

/* ---------- Pages, chapters, pictures, files ---------- */

/** One comic page, as a fetch Response from the source or bytes from the CBZ. */
export async function page(key, n) {
  const d = docOf(key);
  if (d.kind !== 'pages') throw new UpstreamError('Not a comic', 404);
  const i = Math.floor(num(n, -1));
  if (!(i >= 0 && i < d.pages)) throw new UpstreamError('No such page', 404);
  if (d.zipPages) {
    const name = d.zipPages[i];
    return { bytes: zipOf(d.file).get(name), type: IMAGE_TYPES[extname(name).toLowerCase()] || 'application/octet-stream' };
  }
  if (d.svc === 'kavita') return { res: await kavita(`/api/Reader/image?chapterId=${d.kavita.chapterId}&page=${i}&apiKey=${encodeURIComponent(svc('kavita').key || '')}`, { raw: true, timeout: 30000 }) };
  return { res: await komga(`/api/v1/books/${d.komga.bookId}/pages/${i + 1}`, { raw: true, timeout: 30000 }) };
}

export function chapter(key, n) {
  const d = docOf(key);
  if (d.kind !== 'epub') throw new UpstreamError('Not an EPUB', 404);
  const i = Math.floor(num(n, -1));
  if (!(i >= 0 && i < d.chapters)) throw new UpstreamError('No such chapter', 404);
  const path = d.spine[i];
  const raw = zipOf(d.file).get(path);
  if (raw.length > 8 * 1024 * 1024) throw new UpstreamError('That chapter is too big', 413);
  const html = cleanChapter(raw.toString('utf8'), path, {
    res: (p) => `/api/read/${d.key}/res?p=${encodeURIComponent(p)}`,
    chapterOf: (p) => d.spine.indexOf(p),
  });
  const entry = [...d.toc].reverse().find((t) => t.ch <= i);
  return { n: i, of: d.chapters, title: entry ? entry.title : '', html };
}

/** A picture from inside an EPUB. Only pictures: nothing a browser would run. */
export function resource(key, p) {
  const d = docOf(key);
  if (d.kind !== 'epub') throw new UpstreamError('Not an EPUB', 404);
  const path = posix.normalize(String(p || '')).replace(/^\/+/, '');
  const type = IMAGE_TYPES[extname(path).toLowerCase()];
  if (!type || path.startsWith('..')) throw new UpstreamError('Not a picture', 404);
  const bytes = zipOf(d.file).get(path);
  if (!bytes) throw new UpstreamError('Not in this book', 404);
  return { bytes, type };
}

/** A PDF, for the browser's own viewer. */
export async function pdf(key) {
  const d = docOf(key);
  if (d.kind !== 'pdf') throw new UpstreamError('Not a PDF', 404);
  if (d.file) return { file: d.file };
  if (d.svc === 'kavita') return { res: await kavita(`/api/Reader/pdf?chapterId=${d.kavita.chapterId}&apiKey=${encodeURIComponent(svc('kavita').key || '')}`, { raw: true, accept: 'application/pdf', timeout: 120000 }) };
  return { res: await komga(`/api/v1/books/${d.komga.bookId}/file`, { raw: true, accept: '*/*', timeout: 120000 }) };
}

export const clearCaches = () => { docs.clear(); for (const z of zips.values()) z.close(); zips.clear(); };
