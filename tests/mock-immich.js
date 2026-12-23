// A pretend Immich with a library that can be changed: photos and videos by month, albums, people,
// favorites, archive, trash and uploads. state.immich.version picks which Immich it acts like
// (2, 3 and 4 differ in small ways, and each one only accepts its own way here).

import { posterPng } from './mock.js';

const uuid = (kind, n) => `${kind}b6a0c3e-1f2d-4a5b-8c9d-${String(n).padStart(12, '0')}`;
export const ME = uuid('a', 1);
export const MOM = uuid('a', 2);
const HOUR = 3600e3;

export function makeImmich() {
  const now = Date.now();
  const assets = Array.from({ length: 64 }, (_, i) => {
    // The first 8 are from the last few hours, the rest go back through the past months
    const at = i < 8 ? now - i * HOUR : now - (i - 6) * 3.4 * 24 * HOUR;
    return {
      id: uuid('0', i), type: i === 2 || i % 17 === 9 ? 'VIDEO' : 'IMAGE', at, offset: -6, ownerId: ME, isFavorite: i % 9 === 4, visibility: 'timeline', trashed: false,
      name: `IMG_${4200 - i}.${i === 2 || i % 17 === 9 ? 'MOV' : 'HEIC'}`, description: i === 1 ? 'First snow of the year' : '', about: i % 5 === 0 ? 'dog' : i % 5 === 1 ? 'snow' : 'people', people: i % 4 === 0 ? [uuid('c', 1)] : [],
    };
  });
  assets[30].visibility = 'archive';
  assets[31].trashed = true;
  assets.push({ ...assets[12], id: uuid('0', 900), ownerId: MOM, name: 'mom.jpg', type: 'IMAGE', people: [] });
  return {
    version: [4, 0, 1], assets, writes: [], thumbs: [], uploads: [], trashOn: true, smart: true, denied: false,
    people: [{ id: uuid('c', 1), name: 'Emma', isHidden: false }, { id: uuid('c', 2), name: '', isHidden: false }],
    albums: [
      { id: uuid('d', 1), name: 'Lake weekend', description: 'July, with the dog', owner: ME, ids: assets.slice(10, 22).map((a) => a.id), role: 'owner' },
      { id: uuid('d', 2), name: 'Mom\'s garden', description: '', owner: MOM, ids: [uuid('0', 900)], role: 'viewer' },
    ],
  };
}

export function immichHandler(state, KEY, media) {
  const S = state.immich = makeImmich();
  const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(data === undefined ? '' : JSON.stringify(data)); };
  const no = (res) => json(res, 400, { message: 'Not found or no asset.update access', statusCode: 400 });
  const wall = (a) => a.at + a.offset * HOUR;
  const len = (a) => (a.type !== 'VIDEO' ? (S.version[0] >= 3 ? null : '0:00:00.00000') : S.version[0] >= 3 ? 12345 : '0:00:12.34500');
  const full = (a) => ({
    id: a.id, type: a.type, ownerId: a.ownerId, originalFileName: a.name, fileCreatedAt: new Date(a.at).toISOString(), localDateTime: new Date(wall(a)).toISOString(), createdAt: new Date(a.at).toISOString(),
    isFavorite: a.isFavorite, isArchived: a.visibility === 'archive', visibility: a.visibility, isTrashed: a.trashed, duration: len(a), people: S.people.filter((p) => a.people.includes(p.id)),
    exifInfo: { make: 'Apple', model: 'iPhone 17 Pro', lensModel: 'iPhone 17 Pro back camera', fNumber: 1.78, exposureTime: '1/120', focalLength: 6.8, iso: 64, fileSizeInByte: 2400000, exifImageWidth: 4032, exifImageHeight: 3024, city: 'Tyler', state: 'Texas', country: 'United States', description: a.description },
  });
  const albumOut = (al) => {
    const users = [{ role: 'owner', user: { id: al.owner } }, ...(al.owner === ME ? [] : [{ role: al.role, user: { id: ME } }])];
    const at = al.ids.map((id) => S.assets.find((a) => a.id === id)).filter((a) => a && !a.trashed);
    const dates = at.map((a) => a.at);
    return {
      id: al.id, albumName: al.name, description: al.description, assetCount: at.length, albumThumbnailAssetId: al.cover || (at[0] && at[0].id) || null, shared: al.owner !== ME, order: 'desc', updatedAt: new Date().toISOString(),
      ...(dates.length ? { startDate: new Date(Math.min(...dates)).toISOString(), endDate: new Date(Math.max(...dates)).toISOString() } : {}),
      ...(S.version[0] >= 3 ? { albumUsers: users } : { ownerId: al.owner, albumUsers: users.slice(1) }),
    };
  };
  const view = (q) => {
    const album = q.get('albumId') && S.albums.find((x) => x.id === q.get('albumId'));
    const out = S.assets.filter((a) => a.trashed === (q.get('isTrashed') === 'true')
      && (album ? album.ids.includes(a.id) : a.ownerId === ME)
      && (!q.get('visibility') || a.visibility === q.get('visibility'))
      && (!q.get('isFavorite') || a.isFavorite === (q.get('isFavorite') === 'true'))
      && (!q.get('personId') || a.people.includes(q.get('personId'))));
    return out.sort((a, b) => (q.get('order') === 'asc' ? a.at - b.at : b.at - a.at));
  };
  const month = (a) => `${new Date(wall(a)).toISOString().slice(0, 7)}-01`;

  return async (req, res, url) => {
    const p = url.pathname;
    const q = url.searchParams;
    const m = req.method;
    if (p === '/api/server/version') return json(res, 200, { major: S.version[0], minor: S.version[1], patch: S.version[2] });
    if (req.headers['x-api-key'] !== KEY) return json(res, 401, { message: 'Invalid API key' });
    if (S.denied && m !== 'GET') return json(res, 403, { message: 'Missing required permission: asset.update' });
    if (p === '/api/server/statistics') return json(res, 200, { photos: 48213, videos: 1920, usage: 412e9, usagePhotos: 300e9, usageVideos: 112e9, usageByUser: [
      { userName: 'Tanner', photos: 30111, videos: 1200, usage: 260e9 }, { userName: 'Mom', photos: 18102, videos: 720, usage: 152e9 }] });
    if (p === '/api/server/storage') return json(res, 200, { diskUseRaw: 1.4e12, diskSizeRaw: 4e12, diskUsagePercentage: 35, diskAvailableRaw: 2.6e12 });
    if (p === '/api/server/features') return json(res, 200, { smartSearch: S.smart, trash: S.trashOn });
    if (p === '/api/server/config') return json(res, 200, { trashDays: 30 });
    if (p === '/api/queues') return json(res, 200, [
      { name: 'thumbnailGeneration', isPaused: false, statistics: { active: 2, waiting: 140, delayed: 0, failed: 0, completed: 0, paused: 0 } },
      { name: 'smartSearch', isPaused: false, statistics: { active: 0, waiting: 0, delayed: 0, failed: 3, completed: 0, paused: 0 } },
      { name: 'faceDetection', isPaused: false, statistics: { active: 0, waiting: 0, delayed: 0, failed: 0, completed: 0, paused: 0 } }]);
    if (p === '/api/users/me') return json(res, 200, { id: ME, name: 'Tanner', email: 'tanner@example.com' });

    // The file itself, before any body is read as text
    if (p === '/api/assets' && m === 'POST') {
      const parts = []; for await (const c of req) parts.push(c);
      const raw = Buffer.concat(parts).toString('latin1');
      const line = /boundary=(.+)$/.exec(req.headers['content-type'])[1];
      const f = {};
      for (const part of raw.split(`--${line}`).slice(1, -1)) {
        const cut = part.indexOf('\r\n\r\n');
        const name = /name="([^"]+)"/.exec(part.slice(0, cut))[1];
        f[name] = part.slice(cut + 4, -2);
        if (name === 'assetData') f.fileName = Buffer.from(/filename="([^"]*)"/.exec(part.slice(0, cut))[1], 'latin1').toString('utf8');
      }
      if (Number(req.headers['content-length']) !== raw.length) return json(res, 400, { message: 'Bad length' });
      if ((S.version[0] < 3) !== !!f.deviceAssetId) return json(res, 400, { message: ['deviceAssetId'] });
      if (/\.txt$/.test(f.fileName)) return json(res, 400, { message: `Unsupported file type ${f.fileName}` });
      const same = S.uploads.find((x) => x.data === f.assetData);
      if (same) return json(res, 200, { id: same.id, status: 'duplicate' });
      const id = uuid('0', 500 + S.uploads.length);
      S.uploads.push({ id, name: f.fileName, size: f.assetData.length, data: f.assetData, at: f.fileCreatedAt });
      S.assets.push({ id, type: 'IMAGE', at: Date.parse(f.fileCreatedAt), offset: -6, ownerId: ME, isFavorite: false, visibility: 'timeline', trashed: false, name: f.fileName, description: '', about: '', people: [] });
      return json(res, 201, { id, status: 'created' });
    }
    let b = {};
    if (m !== 'GET') { const parts = []; for await (const c of req) parts.push(c); try { b = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* none */ } }
    if (m !== 'GET' && !p.startsWith('/api/search')) S.writes.push({ m, p, b });
    const change = S.version[0] >= 3 ? 'PATCH' : 'PUT';
    const own = (ids) => (ids || []).map((id) => S.assets.find((a) => a.id === id && a.ownerId === ME));

    if (p === '/api/assets/statistics') { const l = view(q); return json(res, 200, { images: l.filter((a) => a.type === 'IMAGE').length, videos: l.filter((a) => a.type === 'VIDEO').length, total: l.length }); }
    if (p === '/api/timeline/buckets') {
      const by = new Map();
      for (const a of view(q)) by.set(month(a), (by.get(month(a)) || 0) + 1);
      return json(res, 200, [...by].map(([timeBucket, count]) => ({ timeBucket, count })));
    }
    if (p === '/api/timeline/bucket') {
      const l = view(q).filter((a) => month(a) === q.get('timeBucket'));
      const col = (fn) => l.map(fn);
      return json(res, 200, { id: col((a) => a.id), isImage: col((a) => a.type === 'IMAGE'), isFavorite: col((a) => a.isFavorite), visibility: col((a) => a.visibility), ownerId: col((a) => a.ownerId), duration: col(len), fileCreatedAt: col((a) => new Date(a.at).toISOString().replace('Z', '')), localOffsetHours: col((a) => a.offset) });
    }
    if (p === '/api/search/metadata' && m === 'POST') {
      const l = view(new URLSearchParams({ visibility: b.visibility || '' })).filter((a) => (!b.originalFileName || a.name.toLowerCase().includes(b.originalFileName.toLowerCase())) && (!b.description || a.description.toLowerCase().includes(b.description.toLowerCase())));
      return json(res, 200, { assets: { items: l.slice(0, b.size).map(full), nextPage: null } });
    }
    if (p === '/api/search/smart' && m === 'POST') {
      const l = view(new URLSearchParams({ visibility: b.visibility || '' })).filter((a) => a.about === b.query);
      const from = (b.page - 1) * 6; // small pages, so the second one gets used too
      return json(res, 200, { assets: { items: l.slice(from, from + 6).map(full), nextPage: l.length > from + 6 ? String(b.page + 1) : null } });
    }
    if (p === '/api/assets' && m === change) { const l = own(b.ids); if (l.some((a) => !a)) return no(res); for (const a of l) { if (b.isFavorite !== undefined) a.isFavorite = b.isFavorite; if (b.visibility) a.visibility = b.visibility; } return json(res, 204); }
    if (p === '/api/assets' && m === 'DELETE') { const l = own(b.ids); if (l.some((a) => !a)) return no(res); if (b.force) S.assets = S.assets.filter((a) => !l.includes(a)); else for (const a of l) a.trashed = true; return json(res, 204); }
    if (p === '/api/trash/restore/assets') { for (const a of own(b.ids)) if (a) a.trashed = false; return json(res, 200, { count: b.ids.length }); }
    if (p === '/api/trash/empty' || p === '/api/trash/restore') { const l = S.assets.filter((a) => a.trashed); if (p.endsWith('empty')) S.assets = S.assets.filter((a) => !a.trashed); else for (const a of l) a.trashed = false; return json(res, 200, { count: l.length }); }
    if (p === '/api/download/archive' && m === 'POST') { res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return res.end(`zip:${b.assetIds.length}`); }

    const as = /^\/api\/assets\/([0-9a-f-]{36})(\/.+)?$/.exec(p);
    if (as) {
      const a = S.assets.find((x) => x.id === as[1]);
      if (!a) return json(res, 400, { message: 'Not found or no asset.read access' });
      if (as[2] === '/thumbnail') { const pv = q.get('size') === 'preview'; S.thumbs.push(`${pv ? 'l' : 's'}:${a.id}`); const png = posterPng(a.id, pv ? 320 : 60, pv ? 240 : 60); res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(png); }
      if (as[2] === '/original') { res.writeHead(200, { 'Content-Type': 'image/heic', 'Content-Length': 8 }); return res.end('original'); }
      if (as[2] === '/video/playback') {
        const data = media || Buffer.from('0123456789');
        const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
        const from = r ? Number(r[1]) : 0; const to = r && r[2] ? Math.min(Number(r[2]), data.length - 1) : data.length - 1;
        res.writeHead(r ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(r ? { 'Content-Range': `bytes ${from}-${to}/${data.length}` } : {}) });
        return res.end(data.subarray(from, to + 1));
      }
      if (!as[2] && m === 'GET') return json(res, 200, full(a));
      if (!as[2] && m === change) { if (a.ownerId !== ME) return no(res); if (b.description !== undefined) a.description = b.description || ''; if (b.dateTimeOriginal) { a.at = Date.parse(b.dateTimeOriginal); } return json(res, 200, full(a)); }
    }
    if (p === '/api/albums' && m === 'GET') {
      let l = S.albums;
      if (q.get('assetId')) l = l.filter((x) => x.ids.includes(q.get('assetId')));
      else if (S.version[0] < 3) l = l.filter((x) => (q.get('shared') === 'true' ? x.owner !== ME : x.owner === ME));
      return json(res, 200, l.map(albumOut));
    }
    if (p === '/api/albums' && m === 'POST') { const al = { id: uuid('d', 10 + S.albums.length), name: b.albumName, description: '', owner: ME, ids: b.assetIds || [], role: 'owner' }; S.albums.push(al); return json(res, 201, albumOut(al)); }
    const ab = /^\/api\/albums\/([0-9a-f-]{36})(\/assets)?$/.exec(p);
    if (ab) {
      const al = S.albums.find((x) => x.id === ab[1]);
      if (!al) return json(res, 400, { message: 'Not found or no album.read access' });
      if (m === 'GET') return json(res, 200, albumOut(al));
      if (al.owner !== ME) return no(res);
      if (ab[2]) return json(res, 200, b.ids.map((id) => {
        const has = al.ids.includes(id);
        if (m === 'PUT') { if (has) return { id, success: false, error: 'duplicate' }; al.ids.push(id); return { id, success: true }; }
        if (!has) return { id, success: false, error: 'not_found' };
        al.ids = al.ids.filter((x) => x !== id); return { id, success: true };
      }));
      if (m === 'PATCH') { if (b.albumName) al.name = b.albumName; if (b.description !== undefined) al.description = b.description || ''; if (b.albumThumbnailAssetId) al.cover = b.albumThumbnailAssetId; return json(res, 200, albumOut(al)); }
      if (m === 'DELETE') { S.albums = S.albums.filter((x) => x !== al); return json(res, 204); }
    }
    if (p === '/api/people' && m === 'GET') return json(res, 200, { people: S.people, total: S.people.length, hidden: 0 });
    const pe = /^\/api\/people\/([0-9a-f-]{36})(\/thumbnail)?$/.exec(p);
    if (pe) {
      const x = S.people.find((y) => y.id === pe[1]);
      if (!x) return json(res, 404, {});
      if (pe[2]) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(posterPng(x.id, 60, 60)); }
      if (m === change) x.name = b.name || '';
      return json(res, 200, x);
    }
    return json(res, 404, {});
  };
}
