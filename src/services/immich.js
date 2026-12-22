// Immich (photos): how many photos and videos, storage, background jobs, and the latest uploads.
// Needs an admin's API key with server.statistics, server.storage, queue.read (or job.read),
// asset.read and asset.view, or one with all permissions.

import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const ASSET_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function call(path, { method = 'GET', body, conn, timeout = 8000 } = {}) {
  const s = conn || need('immich');
  return request(`${String(s.url).replace(/\/api\/?$/, '')}/api${path}`, { method, body, timeout, service: 'Immich', headers: { 'x-api-key': s.key || '' } });
}

export async function test(conn) {
  const v = await call('/server/version', { conn, timeout: 6000 }).catch(() => null);
  if (!v || v.major == null) throw new UpstreamError('That doesn\'t look like Immich', 400);
  try {
    await call('/server/statistics', { conn, timeout: 8000 });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Immich refused that API key. Use an admin\'s key with the server.statistics permission (or all permissions).', 400);
    throw err;
  }
  return { version: `${v.major}.${v.minor}.${v.patch}` };
}

/** Background jobs: newer Immich has /queues, older /jobs. */
async function jobs() {
  try {
    const q = await call('/queues');
    return (q || []).map((x) => ({ name: x.name, active: num(x.statistics && x.statistics.active), waiting: num(x.statistics && x.statistics.waiting) + num(x.statistics && x.statistics.delayed), failed: num(x.statistics && x.statistics.failed), paused: !!x.isPaused }));
  } catch {
    const j = await call('/jobs');
    return Object.entries(j || {}).map(([name, x]) => ({ name, active: num(x.jobCounts && x.jobCounts.active), waiting: num(x.jobCounts && x.jobCounts.waiting) + num(x.jobCounts && x.jobCounts.delayed), failed: num(x.jobCounts && x.jobCounts.failed), paused: !!(x.queueStatus && x.queueStatus.isPaused) }));
  }
}
const NICE = { thumbnailGeneration: 'Thumbnails', metadataExtraction: 'Metadata', videoConversion: 'Video conversion', faceDetection: 'Face detection', facialRecognition: 'Face recognition', smartSearch: 'Smart search', duplicateDetection: 'Duplicates', backgroundTask: 'Background tasks', storageTemplateMigration: 'Storage template', migration: 'Migration', search: 'Search', sidecar: 'Sidecars', library: 'External libraries', notifications: 'Notifications', backupDatabase: 'Database backup', ocr: 'Text recognition' };

export const overview = remember(30000, async () => {
  const [st, disk, q, recent] = await Promise.all([
    call('/server/statistics'),
    call('/server/storage').catch(() => null),
    jobs().catch(() => []),
    call('/search/metadata', { method: 'POST', body: { size: 8, order: 'desc', withDeleted: false, visibility: 'timeline' } }).catch(() => null),
  ]);
  const busy = q.filter((x) => x.active || x.waiting).map((x) => ({ ...x, label: NICE[x.name] || x.name }));
  return {
    photos: num(st.photos), videos: num(st.videos), usageBytes: num(st.usage),
    users: (st.usageByUser || []).map((u) => ({ name: u.userName || '', photos: num(u.photos), videos: num(u.videos), usageBytes: num(u.usage) })).sort((a, b) => b.usageBytes - a.usageBytes),
    disk: disk ? { usedBytes: num(disk.diskUseRaw), sizeBytes: num(disk.diskSizeRaw), pct: Math.round(num(disk.diskUsagePercentage) * 10) / 10 } : null,
    jobs: { busy, active: q.reduce((a, x) => a + x.active, 0), waiting: q.reduce((a, x) => a + x.waiting, 0), failed: q.reduce((a, x) => a + x.failed, 0) },
    recent: ((recent && recent.assets && recent.assets.items) || []).filter((a) => ASSET_ID.test(a.id || '')).map((a) => ({
      id: a.id, video: a.type === 'VIDEO', at: a.fileCreatedAt || a.createdAt || null, t: Date.parse(a.localDateTime || a.fileCreatedAt) || 0, fav: !!a.isFavorite, name: a.originalFileName || '', thumb: `/api/img/immich?id=${a.id}`,
    })),
  };
});

export function image(query) {
  const id = query.get('id') || '';
  if (!svc('immich') || !ASSET_ID.test(id)) throw new UpstreamError('Unknown image', 404);
  const s = svc('immich');
  return request(`${String(s.url).replace(/\/api\/?$/, '')}/api/assets/${id}/thumbnail?size=thumbnail`, { raw: true, service: 'Immich', headers: { 'x-api-key': s.key, Accept: 'image/*' } });
}
