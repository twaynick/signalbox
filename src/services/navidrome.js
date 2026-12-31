// Navidrome (music server), through the Subsonic API it serves at /rest.
// Signs every call with a salted token (md5 of password + salt), so the password never travels as-is.

import { createHash, randomBytes } from 'node:crypto';
import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const COVER_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const cover = (id) => (id && COVER_ID.test(String(id)) ? `/api/img/navidrome?id=${encodeURIComponent(id)}` : null);

function auth(s) {
  const salt = randomBytes(8).toString('hex');
  return { u: s.username || '', t: createHash('md5').update(`${s.password || ''}${salt}`).digest('hex'), s: salt, v: '1.16.1', c: 'SignalBox', f: 'json' };
}

async function call(method, params = {}, conn = null, timeout = 8000) {
  const s = conn || need('navidrome');
  const qs = new URLSearchParams({ ...auth(s), ...params });
  const d = await request(`${s.url}/rest/${method}?${qs}`, { service: 'Navidrome', timeout });
  const r = d && d['subsonic-response'];
  if (!r) throw new UpstreamError('That doesn\'t look like Navidrome', 400);
  if (r.status !== 'ok') {
    const code = num(r.error && r.error.code);
    if (code === 40 || code === 41) throw new UpstreamError('Navidrome didn\'t accept that username and password', 400);
    throw new UpstreamError(`Navidrome says: ${String((r.error && r.error.message) || 'error').slice(0, 80)}`, 502);
  }
  return r;
}

export async function test(conn) {
  const r = await call('ping', {}, conn, 6000);
  if (r.type && !/navidrome/i.test(r.type)) throw new UpstreamError(`That's ${r.type}, not Navidrome`, 400);
  return { version: String(r.serverVersion || r.version || '') };
}

/** What people are listening to, shaped like the video sessions for the Now playing card. */
export async function sessions() {
  const r = await call('getNowPlaying');
  const list = (r.nowPlaying && r.nowPlaying.entry) || [];
  return list.map((e) => ({
    id: `nd-${e.playerId != null ? e.playerId : ''}-${e.id}`, server: 'navidrome', kind: 'music', link: null,
    title: e.title || '', detail: [e.artist, e.album].filter(Boolean).join(' · '),
    user: e.username || '', device: e.playerName || e.client || '', state: 'playing',
    quality: e.suffix ? `${String(e.suffix).toUpperCase()}${e.bitRate ? ` ${num(e.bitRate)} kbps` : ''}` : '', method: '',
    // Subsonic only says when it started (minutes ago), so this is an estimate
    positionMs: Math.min(num(e.duration) * 1000, num(e.minutesAgo) * 60000), durationMs: num(e.duration) * 1000,
    kbps: num(e.bitRate), poster: cover(e.coverArt), square: true,
  }));
}

/** Newest albums, for the Music card. */
export const newest = remember(60000, async () => {
  const r = await call('getAlbumList2', { type: 'newest', size: '10' });
  return ((r.albumList2 && r.albumList2.album) || []).map((a) => ({ id: String(a.id), title: a.name || a.title || '', artist: a.artist || '', year: num(a.year) || null, poster: cover(a.coverArt), created: a.created || null }));
});

export function image(query) {
  const id = query.get('id') || '';
  if (!svc('navidrome') || !COVER_ID.test(id)) throw new UpstreamError('Unknown image', 404);
  const s = svc('navidrome');
  const qs = new URLSearchParams({ ...auth(s), id, size: '300' });
  return request(`${s.url}/rest/getCoverArt?${qs}`, { raw: true, service: 'Navidrome', headers: { Accept: 'image/*' } });
}

// For the in-app music library (src/music.js)
export { call as subsonic, auth as subsonicAuth };
