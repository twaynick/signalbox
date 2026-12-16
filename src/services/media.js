// Plex, Jellyfin and Audiobookshelf: what's playing, what was just added, books in progress, and artwork.

import { svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const plexCall = (path, conn, opts = {}) => {
  const s = conn || svc('plex');
  return request(`${s.url}${path}`, { ...opts, service: 'Plex', headers: { 'X-Plex-Token': s.key || '' } });
};
const jfHeaders = (s) => ({ Authorization: `MediaBrowser Token="${s.key || ''}"`, 'X-Emby-Token': s.key || '' });
const jfCall = (path, conn, opts = {}) => {
  const s = conn || svc('jellyfin');
  return request(`${s.url}${path}`, { ...opts, service: 'Jellyfin', headers: jfHeaders(s) });
};
const absCall = (path, conn, opts = {}) => {
  const s = conn || svc('audiobookshelf');
  return request(`${s.url}${path}`, { ...opts, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key || ''}` } });
};

const PLEX_IMG = /^\/library\/metadata\/\d+\/(thumb|art)(\/\d+)?$/;
const JF_ID = /^[a-f0-9]{32}$/i;
const ABS_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const plexImg = (path) => (path && PLEX_IMG.test(path) ? `/api/img/plex?path=${encodeURIComponent(path)}` : null);
const jfImg = (id) => (id && JF_ID.test(id) ? `/api/img/jellyfin?id=${id}` : null);
const absImg = (id) => (id && ABS_ID.test(id) ? `/api/img/audiobookshelf?id=${id}` : null);
const res = (h) => (h >= 2000 ? '4K' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : h ? `${h}p` : '');
const ep = (s, e) => (s != null && e != null ? `S${s} · E${e}` : '');

/* ---------- Connection tests ---------- */

export async function testPlex(conn) {
  const d = await plexCall('/', conn, { timeout: 6000 });
  const mc = d && d.MediaContainer;
  if (!mc || !mc.version) throw new UpstreamError('That doesn\'t look like a Plex server', 400);
  return { version: mc.version };
}

export async function testJellyfin(conn) {
  const d = await jfCall('/System/Info', conn, { timeout: 6000 });
  if (!d || !d.Version) throw new UpstreamError('That doesn\'t look like Jellyfin', 400);
  return { version: d.Version };
}

export async function testAbs(conn) {
  const me = await absCall('/api/me', conn, { timeout: 6000 });
  if (!me || !me.username) throw new UpstreamError('That doesn\'t look like Audiobookshelf', 400);
  const status = await absCall('/status', conn, { timeout: 6000 }).catch(() => null);
  return { version: (status && status.serverVersion) || '', as: me.username };
}

/* ---------- Now playing ---------- */

async function plexSessions() {
  const data = await plexCall('/status/sessions');
  return ((data && data.MediaContainer && data.MediaContainer.Metadata) || [])
    .filter((m) => m.type === 'movie' || m.type === 'episode')
    .map((m) => {
      const media = (m.Media && m.Media[0]) || {};
      const tc = m.TranscodeSession;
      const transcoding = !!(tc && (tc.videoDecision === 'transcode' || tc.audioDecision === 'transcode'));
      return {
        id: `plex-${m.sessionKey || m.ratingKey}`, server: 'plex', kind: m.type === 'episode' ? 'show' : 'movie', year: m.type === 'movie' ? num(m.year) || null : null,
        title: m.type === 'episode' ? m.grandparentTitle : m.title,
        detail: m.type === 'episode' ? `${ep(m.parentIndex, m.index)}${m.title ? ` · ${m.title}` : ''}` : String(m.year || ''),
        user: (m.User && m.User.title) || '', device: (m.Player && (m.Player.title || m.Player.product)) || '',
        state: (m.Player && m.Player.state) || 'playing',
        quality: media.videoResolution ? (/^\d+$/.test(media.videoResolution) ? `${media.videoResolution}p` : String(media.videoResolution).toUpperCase()) : '',
        method: transcoding ? 'Transcoding' : tc ? 'Direct Stream' : 'Direct Play',
        positionMs: num(m.viewOffset), durationMs: num(m.duration),
        poster: plexImg(m.type === 'episode' ? m.grandparentThumb || m.thumb : m.thumb),
      };
    });
}

async function jfSessions() {
  const list = (await jfCall('/Sessions?activeWithinSeconds=120')) || [];
  return list.filter((s) => s.NowPlayingItem && ['Movie', 'Episode'].includes(s.NowPlayingItem.Type)).map((s) => {
    const it = s.NowPlayingItem;
    const ps = s.PlayState || {};
    const video = (it.MediaStreams || []).find((x) => x.Type === 'Video');
    return {
      id: `jf-${s.Id}`, server: 'jellyfin', kind: it.Type === 'Episode' ? 'show' : 'movie', year: it.Type === 'Movie' ? num(it.ProductionYear) || null : null,
      title: it.Type === 'Episode' ? it.SeriesName : it.Name,
      detail: it.Type === 'Episode' ? `${ep(it.ParentIndexNumber, it.IndexNumber)} · ${it.Name}` : String(it.ProductionYear || ''),
      user: s.UserName || '', device: s.DeviceName || s.Client || '',
      state: ps.IsPaused ? 'paused' : 'playing', quality: res(num(video && video.Height)),
      method: ps.PlayMethod === 'Transcode' ? 'Transcoding' : ps.PlayMethod === 'DirectStream' ? 'Direct Stream' : 'Direct Play',
      positionMs: Math.round(num(ps.PositionTicks) / 10000), durationMs: Math.round(num(it.RunTimeTicks) / 10000),
      poster: jfImg(it.Type === 'Episode' ? it.SeriesId : it.Id),
    };
  });
}

export const nowPlaying = remember(3000, async () => {
  const plex = svc('plex');
  const jf = svc('jellyfin');
  if (!plex && !jf) return { configured: false, sessions: [] };
  const parts = await Promise.allSettled([plex ? plexSessions() : [], jf ? jfSessions() : []]);
  return {
    configured: true,
    sessions: parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])),
    errors: parts.map((p, i) => (p.status === 'rejected' ? `${i ? 'Jellyfin' : 'Plex'}: ${p.reason.message}` : null)).filter(Boolean),
  };
});

/* ---------- Recently added (both servers, one tile per title) ---------- */

export const recentlyAdded = remember(60000, async () => {
  const plex = svc('plex');
  const jf = svc('jellyfin');
  if (!plex && !jf) return { configured: false, items: [] };
  const items = [];
  const jobs = [];
  if (plex) {
    jobs.push(plexCall('/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=30').then((d) => {
      for (const m of (d && d.MediaContainer && d.MediaContainer.Metadata) || []) {
        if (!['movie', 'episode', 'season'].includes(m.type)) continue;
        const show = m.type === 'season' ? m.parentTitle : m.type === 'episode' ? m.grandparentTitle : null;
        items.push({
          server: 'plex', kind: show ? 'show' : 'movie', title: show || m.title, year: m.type === 'movie' ? num(m.year) || null : null,
          season: m.type === 'season' ? num(m.index) : m.type === 'episode' ? num(m.parentIndex) : null,
          addedAt: num(m.addedAt) * 1000,
          poster: plexImg(m.type === 'episode' ? m.grandparentThumb || m.thumb : m.type === 'season' ? m.thumb || m.parentThumb : m.thumb),
        });
      }
    }));
  }
  if (jf) {
    jobs.push(jfCall('/Items?SortBy=DateCreated&SortOrder=Descending&IncludeItemTypes=Movie,Episode&Recursive=true&Limit=30&Fields=DateCreated').then((d) => {
      for (const it of (d && d.Items) || []) {
        const isEp = it.Type === 'Episode';
        items.push({
          server: 'jellyfin', kind: isEp ? 'show' : 'movie', title: isEp ? it.SeriesName : it.Name,
          year: isEp ? null : num(it.ProductionYear) || null, season: isEp ? num(it.ParentIndexNumber) : null,
          addedAt: Date.parse(it.DateCreated) || 0, poster: jfImg(isEp ? it.SeriesId : it.Id),
        });
      }
    }));
  }
  const parts = await Promise.allSettled(jobs);
  items.sort((a, b) => b.addedAt - a.addedAt);
  const groups = new Map();
  for (const it of items) {
    const key = `${it.kind}|${it.title}`.toLowerCase();
    const g = groups.get(key);
    if (!g) groups.set(key, { ...it, seasons: new Set(it.season != null ? [it.season] : []) });
    else { if (it.season != null) g.seasons.add(it.season); if (!g.poster) g.poster = it.poster; }
  }
  return {
    configured: true,
    errors: parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message),
    items: [...groups.values()].slice(0, 14).map((g) => {
      const seasons = [...g.seasons].sort((x, y) => x - y);
      return {
        kind: g.kind, title: g.title, year: g.year || null, addedAt: g.addedAt, poster: g.poster,
        detail: g.kind === 'movie' ? String(g.year || '') : seasons.length === 1 ? `Season ${seasons[0]}` : seasons.length ? `${seasons.length} seasons` : 'New episodes',
      };
    }),
  };
});

/* ---------- Books (the Audiobookshelf account the token belongs to) ---------- */

const bookShape = (it, progress) => {
  const md = (it.media && it.media.metadata) || {};
  return {
    id: it.id, title: md.title || it.title || 'Untitled', author: md.authorName || (md.authors || []).map((a) => a.name).join(', ') || '',
    narrator: md.narratorName || '', durationSec: num(it.media && it.media.duration), cover: absImg(it.id),
    progress: progress ? Math.round(num(progress.progress) * 100) : null, addedAt: num(it.addedAt),
  };
};

export const books = remember(30000, async () => {
  if (!svc('audiobookshelf')) return { configured: false, inProgress: [], recent: [] };
  const [me, libs, prog] = await Promise.all([
    absCall('/api/me'),
    absCall('/api/libraries'),
    absCall('/api/me/items-in-progress?limit=8').catch(() => ({ libraryItems: [] })),
  ]);
  const progress = new Map(((me && me.mediaProgress) || []).map((p) => [p.libraryItemId, p]));
  const inProgress = ((prog && prog.libraryItems) || []).slice(0, 8).map((it) => bookShape(it, progress.get(it.id)));
  const bookLibs = ((libs && libs.libraries) || []).filter((l) => l.mediaType === 'book').slice(0, 4);
  const recentLists = await Promise.allSettled(bookLibs.map((l) => absCall(`/api/libraries/${encodeURIComponent(l.id)}/items?sort=addedAt&desc=1&limit=12&minified=1`)));
  const recent = recentLists.flatMap((r) => (r.status === 'fulfilled' ? (r.value && r.value.results) || [] : []))
    .sort((a, b) => num(b.addedAt) - num(a.addedAt)).slice(0, 12).map((it) => bookShape(it, progress.get(it.id)));
  return { configured: true, account: me && me.username, inProgress, recent };
});

/* ---------- Artwork (fetched here, so keys never reach the browser) ---------- */

export async function image(kind, query) {
  if (kind === 'plex' && svc('plex') && PLEX_IMG.test(query.get('path') || '')) {
    const s = svc('plex');
    const qs = new URLSearchParams({ width: '240', height: '360', minSize: '1', upscale: '1', url: query.get('path') });
    return request(`${s.url}/photo/:/transcode?${qs}`, { raw: true, service: 'Plex', headers: { 'X-Plex-Token': s.key, Accept: 'image/*' } });
  }
  if (kind === 'jellyfin' && svc('jellyfin') && JF_ID.test(query.get('id') || '')) {
    const s = svc('jellyfin');
    return request(`${s.url}/Items/${query.get('id')}/Images/Primary?fillHeight=360&quality=85`, { raw: true, service: 'Jellyfin', headers: { ...jfHeaders(s), Accept: 'image/*' } });
  }
  if (kind === 'audiobookshelf' && svc('audiobookshelf') && ABS_ID.test(query.get('id') || '')) {
    const s = svc('audiobookshelf');
    return request(`${s.url}/api/items/${query.get('id')}/cover?width=300`, { raw: true, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key}`, Accept: 'image/*' } });
  }
  throw new UpstreamError('Unknown image', 404);
}
