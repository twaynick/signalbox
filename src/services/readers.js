// Readers: Kavita, Komga, Grimmory (the BookLore fork), BookOrbit and Calibre-Web, together on one Reading
// card: how big each library is, what the connected account is reading, and what was just added.
// Covers come through SignalBox (/api/img/reader), so keys and tokens never reach the browser.
// Tapping a book opens it in that app's own reader.

import { byId, links, need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); tokens.clear(); };
export const IDS = ['kavita', 'komga', 'grimmory', 'bookorbit', 'calibreweb'];
const tokens = new Map(); // id → { token, until, who }
const pending = new Map(); // id → the sign-in in flight, shared by requests made at the same time
function once(id, fn) {
  if (!pending.has(id)) pending.set(id, fn().finally(() => pending.delete(id)));
  return pending.get(id);
}
const pct = (n) => (n == null || !Number.isFinite(n) ? null : Math.max(0, Math.min(100, Math.round(n))));

/* ---------- Kavita: API key → plugin sign-in → JWT (works on every Kavita since 0.5) ---------- */

async function kavitaToken(s, timeout) {
  const who = `${s.url}|${s.key}`;
  const t = tokens.get('kavita');
  if (t && t.who === who && Date.now() < t.until) return t.token;
  return once(`kavita|${who}`, () => kavitaSignIn(s, timeout, who));
}

async function kavitaSignIn(s, timeout, who) {
  let u;
  try {
    u = await request(`${s.url}/api/Plugin/authenticate?apiKey=${encodeURIComponent(s.key || '')}&pluginName=SignalBox`, { method: 'POST', timeout, service: 'Kavita' });
  } catch (err) {
    if (/answered (400|401|403)/.test(err.message)) throw new UpstreamError('Kavita refused the API key', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Kavita (it\'s usually port 5000)', 400);
    throw err;
  }
  if (!u || !u.token) throw new UpstreamError('That doesn\'t look like Kavita', 400);
  tokens.set('kavita', { token: u.token, until: Date.now() + 30 * 60000, who, user: u.username || '' });
  return u.token;
}

export async function kavita(path, { conn, method = 'GET', body, raw = false, timeout = 8000, accept } = {}) {
  const s = conn || need('kavita');
  const go = async () => request(`${s.url}${path}`, { method, body, raw, timeout, service: 'Kavita', headers: { Authorization: `Bearer ${await kavitaToken(s, timeout)}`, ...(raw ? { Accept: accept || 'image/*' } : {}) } });
  try { return await go(); } catch (err) {
    if (!/answered 401/.test(err.message)) throw err;
    tokens.delete('kavita');
    return go();
  }
}

export async function testKavita(conn) {
  await kavitaToken(conn, 6000);
  tokens.delete('kavita'); // a test never leaves a token for another address behind
  let version = '';
  try { version = String((await request(`${conn.url}/api/Plugin/version?apiKey=${encodeURIComponent(conn.key)}`, { timeout: 6000, service: 'Kavita' })) || ''); } catch { /* older */ }
  return { version };
}

async function kavitaShelf() {
  const s = need('kavita');
  const page = 'pageNumber=1&pageSize=12';
  const [stats, deck, recent] = await Promise.all([
    kavita('/api/Stats/server/stats').catch(() => null), // admins only
    kavita(`/api/Series/on-deck?${page}`, { method: 'POST', body: {} }).catch(() => []),
    kavita(`/api/Series/recently-added-v2?${page}`, { method: 'POST', body: { statements: [], combination: 1, limitTo: 0 } }).catch(() => []),
  ]);
  const item = (x) => ({
    id: `kavita:${x.id}`, title: x.name || x.localizedName || 'Untitled', sub: x.libraryName || '',
    pct: x.pages && num(x.pagesRead) > 0 ? pct((num(x.pagesRead) / num(x.pages)) * 100) : null,
    cover: `/api/img/reader?svc=kavita&id=${x.id}`, path: `/library/${x.libraryId}/series/${x.id}`,
  });
  return {
    totals: stats ? { books: num(stats.totalFiles), series: num(stats.seriesCount), bytes: num(stats.totalSize) } : null,
    reading: (Array.isArray(deck) ? deck : []).map(item),
    recent: (Array.isArray(recent) ? recent : []).map(item),
    base: s.url,
  };
}

/* ---------- Komga: X-API-Key (Komga 1.13+) ---------- */

export function komga(path, { conn, raw = false, timeout = 8000, method = 'GET', body, accept } = {}) {
  const s = conn || need('komga');
  return request(`${s.url}${path}`, { raw, timeout, method, body, service: 'Komga', headers: { 'X-API-Key': s.key || '', ...(raw ? { Accept: accept || 'image/*' } : {}) } });
}

export async function testKomga(conn) {
  try {
    await komga('/api/v1/libraries', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 401|answered 403/.test(err.message)) throw new UpstreamError('Komga refused the API key (API keys need Komga 1.13 or newer)', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Komga (it\'s usually port 25600)', 400);
    throw err;
  }
  let version = '';
  try { const i = await komga('/actuator/info', { conn, timeout: 6000 }); version = (i && i.build && i.build.version) || ''; } catch { /* admins only */ }
  return { version };
}

async function komgaShelf() {
  const s = need('komga');
  const [series, books, reading, recent] = await Promise.all([
    komga('/api/v1/series?size=1').catch(() => null),
    komga('/api/v1/books?size=1').catch(() => null),
    komga('/api/v1/books?read_status=IN_PROGRESS&sort=readProgress.readDate,desc&size=12').catch(() => null),
    komga('/api/v1/series/latest?size=12').catch(() => null),
  ]);
  return {
    totals: series || books ? { books: books ? num(books.totalElements) : null, series: series ? num(series.totalElements) : null, bytes: null } : null,
    reading: ((reading && reading.content) || []).map((b) => ({
      id: `komga:b${b.id}`, title: (b.metadata && b.metadata.title) || b.name || 'Untitled', sub: b.seriesTitle || '',
      pct: b.media && b.media.pagesCount && b.readProgress ? pct((num(b.readProgress.page) / num(b.media.pagesCount)) * 100) : null,
      cover: `/api/img/reader?svc=komga&id=b${encodeURIComponent(b.id)}`, path: `/book/${b.id}`,
    })),
    recent: ((recent && recent.content) || []).map((x) => ({
      id: `komga:s${x.id}`, title: (x.metadata && x.metadata.title) || x.name || 'Untitled', sub: `${num(x.booksCount)} ${num(x.booksCount) === 1 ? 'book' : 'books'}`,
      pct: null, cover: `/api/img/reader?svc=komga&id=s${encodeURIComponent(x.id)}`, path: `/series/${x.id}`,
    })),
    base: s.url,
  };
}

/* ---------- Grimmory (BookLore): username and password → JWT ---------- */

async function grimmoryToken(s, timeout) {
  const who = `${s.url}|${s.username}`;
  const t = tokens.get('grimmory');
  if (t && t.who === who && Date.now() < t.until) return t.token;
  return once(`grimmory|${who}`, () => grimmorySignIn(s, timeout, who));
}

async function grimmorySignIn(s, timeout, who) {
  let r;
  try {
    r = await request(`${s.url}/api/v1/auth/login`, { method: 'POST', timeout, service: 'Grimmory', body: { username: s.username || '', password: s.password || '' } });
  } catch (err) {
    if (/answered (400|401|403)/.test(err.message)) throw new UpstreamError('Grimmory refused that username and password', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Grimmory or BookLore (it\'s usually port 6060)', 400);
    throw err;
  }
  if (!r || !r.accessToken) throw new UpstreamError('That doesn\'t look like Grimmory or BookLore', 400);
  tokens.set('grimmory', { token: r.accessToken, until: Date.now() + 5 * 60000, who });
  return r.accessToken;
}

async function grimmory(path, { conn, raw = false, timeout = 8000 } = {}) {
  const s = conn || need('grimmory');
  const go = async () => request(`${s.url}${path}`, { raw, timeout, service: 'Grimmory', headers: { Authorization: `Bearer ${await grimmoryToken(s, timeout)}`, ...(raw ? { Accept: 'image/*' } : {}) } });
  try { return await go(); } catch (err) {
    if (!/answered 401/.test(err.message)) throw err;
    tokens.delete('grimmory');
    return go();
  }
}

export async function testGrimmory(conn) {
  await grimmoryToken(conn, 6000);
  tokens.delete('grimmory');
  let version = '';
  try { const h = await request(`${conn.url}/api/v1/healthcheck`, { timeout: 6000, service: 'Grimmory' }); version = (h && h.data && h.data.version) || ''; } catch { /* older */ }
  return { version: version === 'development' ? '' : version };
}

async function grimmoryShelf() {
  const s = need('grimmory');
  const [all, reading, recent] = await Promise.all([
    grimmory('/api/v1/app/books?page=0&size=1').catch(() => null),
    grimmory('/api/v1/app/books/continue-reading?limit=12').catch(() => []),
    grimmory('/api/v1/app/books/recently-added?limit=12').catch(() => []),
  ]);
  const item = (b) => ({
    id: `grimmory:${b.id}`, title: b.title || b.primaryFileName || 'Untitled', sub: (b.authors || []).slice(0, 2).join(', ') || b.seriesName || '',
    pct: b.readProgress != null ? pct(num(b.readProgress) <= 1 ? num(b.readProgress) * 100 : num(b.readProgress)) : null,
    cover: `/api/img/reader?svc=grimmory&id=${b.id}`, path: `/book/${b.id}`,
  });
  return {
    totals: all ? { books: num(all.totalElements), series: null, bytes: null } : null,
    reading: (Array.isArray(reading) ? reading : []).map(item),
    recent: (Array.isArray(recent) ? recent : []).map(item),
    base: s.url,
  };
}

/* ---------- BookOrbit: API key (Authorization: Bearer bok_…) ---------- */

function bookorbit(path, { conn, raw = false, timeout = 8000 } = {}) {
  const s = conn || need('bookorbit');
  return request(`${s.url}${path}`, { raw, timeout, service: 'BookOrbit', headers: { 'X-Api-Key': s.key || '', ...(raw ? { Accept: 'image/*' } : {}) } });
}

export async function testBookorbit(conn) {
  let me;
  try {
    me = await bookorbit('/api/v1/auth/me', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 401|answered 403/.test(err.message)) throw new UpstreamError('BookOrbit refused the API key (check it hasn\'t expired, and that API keys are allowed under Settings → Admin → API keys)', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like BookOrbit (it\'s usually port 3000)', 400);
    throw err;
  }
  if (!me || typeof me !== 'object') throw new UpstreamError('That doesn\'t look like BookOrbit', 400);
  return { version: '', as: me.username || me.name || '' };
}

async function bookorbitShelf() {
  const s = need('bookorbit');
  const [overview, reading, listening, recent] = await Promise.all([
    bookorbit('/api/v1/dashboard/widgets/library-overview').catch(() => null),
    bookorbit('/api/v1/dashboard/scrollers/continue-reading?limit=12').catch(() => null),
    bookorbit('/api/v1/dashboard/scrollers/continue-listening?limit=12').catch(() => null),
    bookorbit('/api/v1/dashboard/scrollers/recently-added?limit=12').catch(() => null),
  ]);
  const item = (b) => ({
    id: `bookorbit:${b.id}`, title: b.title || 'Untitled', sub: (b.authors || []).slice(0, 2).join(', ') || b.seriesName || '',
    pct: b.readingProgress != null ? pct(num(b.readingProgress) <= 1 ? num(b.readingProgress) * 100 : num(b.readingProgress)) : null,
    cover: b.hasCover === false ? null : `/api/img/reader?svc=bookorbit&id=${b.id}`, path: `/book/${b.id}`,
  });
  const ov = overview && (overview.data || overview);
  const seen = new Set();
  const inProgress = [...((reading && reading.books) || []), ...((listening && listening.books) || [])].filter((b) => !seen.has(b.id) && seen.add(b.id));
  return {
    totals: ov && ov.totalBooks != null ? { books: num(ov.totalBooks), series: num(ov.totalSeries), bytes: num(ov.totalStorageBytes) } : null,
    reading: inProgress.map(item),
    recent: ((recent && recent.books) || []).map(item),
    base: s.url,
  };
}

/* ---------- Calibre-Web: its OPDS feed, with the web username and password (HTTP basic) ---------- */

export function calibreweb(path, { conn, raw = false, timeout = 8000 } = {}) {
  const s = conn || need('calibreweb');
  const auth = s.username ? { Authorization: `Basic ${Buffer.from(`${s.username}:${s.password || ''}`).toString('base64')}` } : {};
  return request(`${s.url}${path}`, { raw: true, timeout, service: 'Calibre-Web', headers: { ...auth, Accept: raw ? 'image/*' : '*/*' } }).then(async (res) => {
    if (raw) return res;
    if (res.status === 401 || res.status === 403) throw new UpstreamError(s.username ? 'Calibre-Web refused that username and password' : 'Calibre-Web wants a sign-in. Enter your Calibre-Web username and password.', 400);
    if (res.status === 404) throw new UpstreamError('That doesn\'t look like Calibre-Web (it\'s usually port 8083), or its OPDS feed is turned off', 400);
    if (!res.ok) throw new UpstreamError(`Calibre-Web answered ${res.status}`, 502);
    return res.text();
  });
}

const unxml = (t) => String(t || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&').trim();
/** The books in an OPDS (Atom) feed: id, title, authors, and whether it has a cover. Enough for a shelf. */
export function opdsBooks(xml) {
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const hrefs = [...e.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    const idHref = hrefs.find((x) => /\/opds\/(cover|download)\/\d+/.test(x)) || '';
    const id = (/\/opds\/(?:cover|download)\/(\d+)/.exec(idHref) || [])[1];
    if (!id) return null;
    return {
      id, title: unxml((/<title>([\s\S]*?)<\/title>/.exec(e) || [])[1]) || 'Untitled',
      authors: [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => unxml(m[1])).filter(Boolean),
      cover: hrefs.some((x) => /\/opds\/cover\/\d+/.test(x)),
    };
  }).filter(Boolean);
}

export async function testCalibreweb(conn) {
  if (conn.username && !conn.password) throw new UpstreamError('Enter the password for that Calibre-Web user', 400);
  const text = await calibreweb('/opds/stats', { conn, timeout: 6000 });
  let st;
  try { st = JSON.parse(text); } catch { st = null; }
  if (!st || st.books == null) throw new UpstreamError('That doesn\'t look like Calibre-Web (it\'s usually port 8083)', 400);
  return { version: '', note: `${num(st.books).toLocaleString('en-US')} books` };
}

async function calibrewebShelf() {
  const s = need('calibreweb');
  const [stats, recent] = await Promise.all([
    calibreweb('/opds/stats').then((t) => JSON.parse(t)).catch(() => null),
    calibreweb('/opds/new').then(opdsBooks).catch(() => []),
  ]);
  return {
    totals: stats && stats.books != null ? { books: num(stats.books), series: stats.series != null ? num(stats.series) : null, bytes: null } : null,
    reading: [], // Calibre-Web doesn't keep reading progress where its API can see it
    recent: recent.slice(0, 12).map((b) => ({ id: `calibreweb:${b.id}`, title: b.title, sub: b.authors.slice(0, 2).join(', '), pct: null, cover: b.cover ? `/api/img/reader?svc=calibreweb&id=${b.id}` : null, path: `/book/${b.id}` })),
    base: s.url,
  };
}

/* ---------- Together ---------- */

const SHELF = { kavita: kavitaShelf, komga: komgaShelf, grimmory: grimmoryShelf, bookorbit: bookorbitShelf, calibreweb: calibrewebShelf };

export const overview = remember(60000, async () => {
  const errors = [];
  const sources = (await Promise.all(IDS.filter((id) => svc(id)).map(async (id) => {
    try { const { base, ...shelf } = await SHELF[id](); return { id, name: byId(id).name, links: links(id), ...shelf }; } catch (err) { errors.push(`${byId(id).name}: ${err.message}`); return null; }
  }))).filter(Boolean);
  if (!sources.length && errors.length) throw new UpstreamError(errors.join(' · '), 502);
  return { sources, errors };
});

/** A cover, fetched with the app's own key or token. */
export function image(query) {
  const id = String(query.get('id') || '');
  const which = String(query.get('svc') || '');
  if (!IDS.includes(which) || !svc(which)) throw new UpstreamError('Unknown image', 404);
  if (which === 'kavita' && /^\d{1,10}$/.test(id)) return kavita(`/api/Image/series-cover?seriesId=${id}`, { raw: true });
  if (which === 'grimmory' && /^\d{1,12}$/.test(id)) return grimmory(`/api/v1/media/book/${id}/thumbnail`, { raw: true });
  if (which === 'bookorbit' && /^\d{1,12}$/.test(id)) return bookorbit(`/api/v1/books/${id}/cover`, { raw: true });
  if (which === 'calibreweb' && /^\d{1,12}$/.test(id)) return calibreweb(`/opds/cover/${id}`, { raw: true });
  if (which === 'komga' && /^[bs][A-Za-z0-9]{1,40}$/.test(id)) return komga(`/api/v1/${id[0] === 'b' ? 'books' : 'series'}/${id.slice(1)}/thumbnail`, { raw: true });
  throw new UpstreamError('Unknown image', 404);
}
