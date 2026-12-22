// Lidarr (API v1): music. Artists and albums it manages, what's missing, what's coming out,
// and its queue (so finished downloads show "Importing" like Radarr and Sonarr's).

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { method = 'GET', params, body, timeout, conn } = {}) {
  const s = conn || need('lidarr');
  const qs = params ? `?${new URLSearchParams(params)}` : '';
  return request(`${s.url}/api/v1${path}${qs}`, { method, body, timeout, service: 'Lidarr', headers: { 'X-Api-Key': s.key || '' } });
}

export async function test(conn) {
  const s = await call('/system/status', { conn, timeout: 6000 });
  if (!s || !s.version) throw new UpstreamError('That doesn\'t look like Lidarr', 400);
  if (s.appName && !/lidarr/i.test(s.appName)) throw new UpstreamError(`That's ${s.appName}, not Lidarr`, 400);
  return { version: s.version };
}

const day = (d) => d.toISOString().slice(0, 10);

/** The queue, shaped like arr.queue() so downloads.js can show imports. */
export const musicQueue = remember(2000, async () => {
  const d = await call('/queue', { params: { pageSize: '200', includeArtist: 'true', includeAlbum: 'true' } });
  return ((d && d.records) || []).map((r) => {
    const size = num(r.size);
    const left = num(r.sizeleft);
    const album = r.album && r.album.title ? r.album.title : '';
    const artist = r.artist && r.artist.artistName ? r.artist.artistName : '';
    return {
      queueId: num(r.id), downloadId: String(r.downloadId || ''),
      title: r.title || [artist, album].filter(Boolean).join(' – '),
      album: [artist, album].filter(Boolean).join(' – ') || r.title || '',
      percent: size > 0 ? Math.max(0, Math.min(100, Math.round(((size - left) / size) * 100))) : 0,
      status: String(r.status || '').toLowerCase(),
      state: String(r.trackedDownloadState || '').toLowerCase(),
      problem: (r.statusMessages || []).flatMap((m) => m.messages || []).slice(0, 1)[0] || r.errorMessage || '',
    };
  });
});

/** Same as arr.blockQueued(): off the queue, blocked, and Lidarr looks for another one (unless that's switched off there). */
export async function blockMusic(queueId) {
  await call(`/queue/${queueId}`, { method: 'DELETE', params: { removeFromClient: 'true', blocklist: 'true', skipRedownload: 'false' }, timeout: 20000 });
  musicQueue.clear();
  const c = await call('/config/downloadclient').catch(() => null);
  return !(c && c.autoRedownloadFailed === false);
}

/** The dashboard's Music card. */
export const overview = remember(60000, async () => {
  const now = new Date();
  const [artists, missing, upcoming, queue] = await Promise.all([
    call('/artist'),
    call('/wanted/missing', { params: { page: '1', pageSize: '5', sortKey: 'releaseDate', sortDirection: 'descending', includeArtist: 'true', monitored: 'true' } }).catch(() => null),
    call('/calendar', { params: { start: day(now), end: day(new Date(now.getTime() + 30 * 86400000)), includeArtist: 'true' } }).catch(() => []),
    musicQueue().catch(() => []),
  ]);
  const list = Array.isArray(artists) ? artists : [];
  const stat = (k) => list.reduce((a, x) => a + num(x.statistics && x.statistics[k]), 0);
  const name = (a) => (a.artist && a.artist.artistName) || '';
  const albums = new Map();
  for (const q of queue) if (!albums.has(q.album)) albums.set(q.album, q);
  return {
    artists: list.length,
    albums: stat('albumCount'),
    tracks: stat('trackFileCount'),
    tracksTotal: stat('totalTrackCount') || stat('trackCount'),
    sizeBytes: stat('sizeOnDisk'),
    missing: missing ? num(missing.totalRecords) : null,
    missingList: ((missing && missing.records) || []).map((a) => ({ artist: name(a), title: a.title || '', date: a.releaseDate || null })),
    upcoming: (Array.isArray(upcoming) ? upcoming : []).slice(0, 5).map((a) => ({ artist: name(a), title: a.title || '', date: a.releaseDate || null })),
    downloading: [...albums.values()].slice(0, 5).map((q) => ({ title: q.album, percent: q.percent, state: q.state || q.status })),
  };
});

export async function searchMissing() {
  await call('/command', { method: 'POST', body: { name: 'MissingAlbumSearch' } });
  clearCaches();
  return { ok: true, message: 'Lidarr is looking for missing albums' };
}
