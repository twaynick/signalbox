// The music library, from Navidrome: albums, artists, songs and their audio, passed through
// SignalBox so the Navidrome password never reaches the browser.
//
// Everyone signed in can listen. Navidrome has one connection (the admin's), so play counts and
// "recently played" there are the household's together.

import { Readable } from 'node:stream';
import { need, svc } from './services/catalog.js';
import { subsonic, subsonicAuth } from './services/navidrome.js';
import { cached, num, openStream, pump, UpstreamError } from './util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const ID = /^[a-zA-Z0-9_-]{1,80}$/;
const check = (id) => { if (!ID.test(String(id || ''))) throw new UpstreamError('Unknown item', 404); return String(id); };
export const cover = (id, size = 300) => (id && ID.test(String(id)) ? `/api/music/cover/${encodeURIComponent(id)}?size=${size}` : null);

const albumCard = (a) => ({ id: String(a.id), title: a.name || a.title || 'Untitled', artist: a.artist || '', artistId: a.artistId ? String(a.artistId) : null, year: num(a.year) || null, songs: num(a.songCount), duration: num(a.duration), cover: cover(a.coverArt), genre: a.genre || '' });
const song = (s) => ({
  id: String(s.id), title: s.title || 'Untitled', artist: s.artist || '', artistId: s.artistId ? String(s.artistId) : null, album: s.album || '', albumId: s.albumId ? String(s.albumId) : null,
  track: num(s.track) || null, disc: num(s.discNumber) || null, duration: num(s.duration), suffix: String(s.suffix || '').toLowerCase(), bitRate: num(s.bitRate), cover: cover(s.coverArt),
});
const list = async (type, size = 24, extra = {}) => (((await subsonic('getAlbumList2', { type, size: String(size), ...extra })).albumList2 || {}).album || []).map(albumCard);

/** The Music page: new, played lately, played most, and a few at random. */
export const home = remember(60000, async () => {
  const [newest, recent, frequent, random] = await Promise.all([list('newest'), list('recent').catch(() => []), list('frequent').catch(() => []), list('random', 12).catch(() => [])]);
  return { newest, recent, frequent, random };
});

/** Every album, A to Z, a page at a time */
export async function albums(offset = 0, size = 60, sort = 'alphabeticalByName') {
  const type = ['alphabeticalByName', 'alphabeticalByArtist', 'newest', 'year', 'frequent'].includes(sort) ? sort : 'alphabeticalByName';
  const extra = type === 'year' ? { fromYear: '3000', toYear: '0' } : {};
  const items = await list(type, Math.min(200, Math.max(1, num(size) || 60)), { offset: String(Math.max(0, num(offset))), ...extra });
  return { items, more: items.length >= size };
}

export const artists = remember(5 * 60000, async () => {
  const idx = ((await subsonic('getArtists')).artists || {}).index || [];
  return { items: idx.flatMap((i) => i.artist || []).map((a) => ({ id: String(a.id), name: a.name || '', albums: num(a.albumCount), cover: cover(a.coverArt) })) };
});

export async function artist(id) {
  const a = (await subsonic('getArtist', { id: check(id) })).artist;
  if (!a) throw new UpstreamError('No artist with that id', 404);
  const albumsOf = (a.album || []).map(albumCard).sort((x, y) => (y.year || 0) - (x.year || 0));
  return { id: String(a.id), name: a.name || '', cover: cover(a.coverArt), albums: albumsOf };
}

/** Every song by an artist, in the order their page shows the albums. A TV holds the whole queue, so it stops at `max`. */
export async function artistSongs(id, max = 500) {
  const { albums: list } = await artist(id);
  const songs = [];
  for (let i = 0; i < list.length && songs.length < max; i += 6) {
    const some = await Promise.all(list.slice(i, i + 6).map((a) => album(a.id).then((x) => x.songs, () => [])));
    songs.push(...some.flat());
  }
  return songs.slice(0, max);
}

export async function album(id) {
  const a = (await subsonic('getAlbum', { id: check(id) })).album;
  if (!a) throw new UpstreamError('No album with that id', 404);
  const songs = (a.song || []).map(song).sort((x, y) => (x.disc || 1) - (y.disc || 1) || (x.track || 0) - (y.track || 0));
  return { ...albumCard(a), cover: cover(a.coverArt, 600), songs };
}

export async function search(q) {
  const query = String(q || '').trim().slice(0, 100);
  if (!query) return { artists: [], albums: [], songs: [] };
  const r = (await subsonic('search3', { query, artistCount: '8', albumCount: '12', songCount: '20' })).searchResult3 || {};
  return {
    artists: (r.artist || []).map((a) => ({ id: String(a.id), name: a.name || '', albums: num(a.albumCount), cover: cover(a.coverArt) })),
    albums: (r.album || []).map(albumCard), songs: (r.song || []).map(song),
  };
}

/** Navidrome counts a play (and shows it in Now playing) */
export async function scrobble(id, submission = true) {
  await subsonic('scrobble', { id: check(id), submission: String(!!submission) });
  return { ok: true };
}

/**
 * The audio. `format` is what the browser can't play as it is (Safari and Opus/OGG, say):
 * then Navidrome converts it to MP3 on the way.
 */
export async function stream(req, res, id, format) {
  const s = need('navidrome');
  const q = new URLSearchParams({ ...subsonicAuth(s), id: check(id) });
  if (format === 'mp3') { q.set('format', 'mp3'); q.set('maxBitRate', '320'); } else q.set('format', 'raw');
  const headers = {};
  if (typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range)) headers.Range = req.headers.range;
  let up;
  try {
    up = await openStream(`${s.url}/rest/stream?${q}`, { headers });
  } catch {
    throw new UpstreamError('Navidrome is unreachable', 504);
  }
  const type = up.headers.get('content-type') || '';
  if (!(up.status === 200 || up.status === 206) || /json|xml/.test(type)) {
    if (up.body) up.body.cancel().catch(() => {});
    throw new UpstreamError(`Navidrome didn't send that song (${up.status})`, 502);
  }
  const out = { 'Content-Type': type.startsWith('audio/') ? type : 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  for (const h of ['content-length', 'content-range']) if (up.headers.get(h)) out[h] = up.headers.get(h);
  res.writeHead(up.status, out);
  if (req.method === 'HEAD' || !up.body) return res.end();
  pump(Readable.fromWeb(up.body), res);
}

/** Album and artist pictures */
export async function coverArt(id, size) {
  const s = need('navidrome');
  const q = new URLSearchParams({ ...subsonicAuth(s), id: check(id), size: String([150, 300, 600].includes(num(size)) ? num(size) : 300) });
  let up;
  try { up = await fetch(`${s.url}/rest/getCoverArt?${q}`, { signal: AbortSignal.timeout(15000) }); } catch { throw new UpstreamError('Navidrome is unreachable', 504); }
  const type = up.headers.get('content-type') || '';
  if (!up.ok || !type.startsWith('image/')) throw new UpstreamError('No picture', 404);
  return { type, body: Buffer.from(await up.arrayBuffer()) };
}

export const connected = () => !!svc('navidrome');
