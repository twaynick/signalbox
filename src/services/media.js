// Plex, Jellyfin, Emby and Audiobookshelf: what's playing, what was just added, books in progress, and artwork.

import { svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';
import * as navidrome from './navidrome.js';
import { kodiImage, kodiRecent } from './media2.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const plexCall = (path, conn, opts = {}) => {
  const s = conn || svc('plex');
  return request(`${s.url}${path}`, { ...opts, service: 'Plex', headers: { 'X-Plex-Token': s.key || '' } });
};
const jfHeaders = (s) => ({ Authorization: `MediaBrowser Token="${s.key || ''}"`, 'X-Emby-Token': s.key || '' });
export const jfCall = (path, conn, opts = {}) => {
  const s = conn || svc('jellyfin');
  return request(`${s.url}${path}`, { ...opts, service: 'Jellyfin', headers: jfHeaders(s) });
};
// Emby speaks almost the same API as Jellyfin (they share a past), under /emby, with X-Emby-Token
export const embyCall = (path, conn, opts = {}) => {
  const s = conn || svc('emby');
  const base = String(s.url || '').replace(/\/emby\/?$/i, '');
  return request(`${base}/emby${path}`, { ...opts, service: 'Emby', headers: { 'X-Emby-Token': s.key || '' } });
};
const absCall = (path, conn, opts = {}) => {
  const s = conn || svc('audiobookshelf');
  return request(`${s.url}${path}`, { ...opts, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key || ''}` } });
};

const PLEX_IMG = /^\/library\/metadata\/\d+\/(thumb|art)(\/\d+)?$/;
const JF_ID = /^[a-f0-9]{32}$/i;
const ABS_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const EMBY_ID = /^[a-zA-Z0-9]{1,40}$/; // Emby ids are short numbers; newer builds may use GUIDs
const plexImg = (path) => (path && PLEX_IMG.test(path) ? `/api/img/plex?path=${encodeURIComponent(path)}` : null);
const jfImg = (id) => (id && JF_ID.test(id) ? `/api/img/jellyfin?id=${id}` : null);
const embyImg = (id) => (id != null && EMBY_ID.test(String(id)) ? `/api/img/emby?id=${id}` : null);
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

export async function testEmby(conn) {
  let d;
  try { d = await embyCall('/System/Info', conn, { timeout: 6000 }); } catch (err) {
    if (/answered 401|answered 403/.test(err.message)) throw new UpstreamError('Emby refused the API key. Make one in Emby → Settings → Advanced → API Keys.', 400);
    if (/unreachable|timed out/.test(err.message)) throw new UpstreamError(`Can't reach Emby at ${conn.url}`, 400);
    throw err;
  }
  if (!d || !d.Version) throw new UpstreamError('That doesn\'t look like Emby', 400);
  if (/jellyfin/i.test(d.ProductName || '')) throw new UpstreamError('That\'s Jellyfin, not Emby. Add it as Jellyfin instead.', 400);
  return { version: d.Version };
}

export async function testAbs(conn) {
  const me = await absCall('/api/me', conn, { timeout: 6000 });
  if (!me || !me.username) throw new UpstreamError('That doesn\'t look like Audiobookshelf', 400);
  const status = await absCall('/status', conn, { timeout: 6000 }).catch(() => null);
  return { version: (status && status.serverVersion) || '', as: me.username };
}

/* ---------- Now playing ---------- */

// `item` is what's playing, so a stop can't hit the next thing by mistake. `stopId` stays on the server.
const codec = (name, kbps) => (name ? `${String(name).toUpperCase()}${kbps ? ` ${kbps} kbps` : ''}` : '');
const byline = (artist, album) => [artist, album].filter(Boolean).join(' · ');

function plexTrack(m) {
  const media = (m.Media && m.Media[0]) || {};
  const tc = m.TranscodeSession;
  const kbps = num(media.bitrate);
  return {
    kind: 'music', year: null, link: null, square: true,
    // originalTitle is the track's own artist, when the album has several
    title: m.title || '', detail: byline(m.originalTitle || m.grandparentTitle, m.parentTitle),
    quality: codec(media.audioCodec, kbps),
    method: tc && tc.audioDecision === 'transcode' ? 'Transcoding' : 'Direct Play',
    kbps: num(m.Session && m.Session.bandwidth) || kbps,
    poster: plexImg(m.parentThumb) || plexImg(m.thumb) || plexImg(m.grandparentThumb),
  };
}

async function plexSessions() {
  const data = await plexCall('/status/sessions');
  return ((data && data.MediaContainer && data.MediaContainer.Metadata) || [])
    .filter((m) => m.type === 'movie' || m.type === 'episode' || m.type === 'track')
    .map((m) => {
      const stopId = String((m.Session && m.Session.id) || '');
      const same = { item: String(m.ratingKey || ''), stopId, canStop: !!stopId };
      if (m.type === 'track') {
        return {
          id: `plex-${m.sessionKey || m.ratingKey}`, server: 'plex', user: (m.User && m.User.title) || '', device: (m.Player && (m.Player.title || m.Player.product)) || '',
          state: (m.Player && m.Player.state) || 'playing', positionMs: num(m.viewOffset), durationMs: num(m.duration), ...plexTrack(m), ...same,
        };
      }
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
        kbps: num(m.Session && m.Session.bandwidth), // what this stream uses on the network
        poster: plexImg(m.type === 'episode' ? m.grandparentThumb || m.thumb : m.thumb), ...same,
      };
    });
}

async function jfSessions(server = 'jellyfin') {
  const emby = server === 'emby';
  const list = (await (emby ? embyCall : jfCall)('/Sessions?ActiveWithinSeconds=120')) || [];
  const img = emby ? embyImg : jfImg;
  return list.filter((s) => s.NowPlayingItem && ['Movie', 'Episode', 'Audio'].includes(s.NowPlayingItem.Type)).map((s) => {
    const it = s.NowPlayingItem;
    const ps = s.PlayState || {};
    const video = (it.MediaStreams || []).find((x) => x.Type === 'Video');
    const track = it.Type === 'Audio';
    const sound = track ? (it.MediaStreams || []).find((x) => x.Type === 'Audio') || {} : null;
    return {
      id: `${emby ? 'emby' : 'jf'}-${s.Id}`, server, kind: track ? 'music' : it.Type === 'Episode' ? 'show' : 'movie', year: it.Type === 'Movie' ? num(it.ProductionYear) || null : null,
      title: it.Type === 'Episode' ? it.SeriesName : it.Name,
      detail: it.Type === 'Episode' ? `${ep(it.ParentIndexNumber, it.IndexNumber)} · ${it.Name}` : String(it.ProductionYear || ''),
      user: s.UserName || '', device: s.DeviceName || s.Client || '',
      state: ps.IsPaused ? 'paused' : 'playing', quality: res(num(video && video.Height)),
      method: ps.PlayMethod === 'Transcode' ? 'Transcoding' : ps.PlayMethod === 'DirectStream' ? 'Direct Stream' : 'Direct Play',
      positionMs: Math.round(num(ps.PositionTicks) / 10000), durationMs: Math.round(num(it.RunTimeTicks) / 10000),
      // Transcodes report their bitrate; for direct play, the file's own bitrate
      kbps: Math.round(num((s.TranscodingInfo && s.TranscodingInfo.Bitrate) || ((it.MediaSources || [])[0] || {}).Bitrate || it.Bitrate) / 1000),
      poster: img(it.Type === 'Episode' ? it.SeriesId : it.Id),
      ...(track ? {
        link: null, square: true, detail: byline((it.Artists || [])[0] || it.AlbumArtist, it.Album),
        quality: codec(sound.Codec, Math.round(num(sound.BitRate) / 1000)),
        poster: img(it.AlbumPrimaryImageTag && it.AlbumId ? it.AlbumId : it.Id),
      } : {}),
      // An app that can't be controlled from outside takes the command and ignores it
      item: String(it.Id || ''), stopId: String(s.Id), canStop: s.SupportsRemoteControl !== false,
    };
  });
}

export const nowPlaying = remember(3000, async () => {
  const plex = svc('plex');
  const jf = svc('jellyfin');
  const emby = svc('emby');
  const nd = svc('navidrome');
  if (!plex && !jf && !emby && !nd) return { configured: false, sessions: [] };
  const parts = await Promise.allSettled([plex ? plexSessions() : [], jf ? jfSessions() : [], emby ? jfSessions('emby') : [], nd ? navidrome.sessions() : []]);
  return {
    configured: true,
    sessions: parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])).map(({ stopId, ...s }) => s),
    errors: parts.map((p, i) => (p.status === 'rejected' ? `${['Plex', 'Jellyfin', 'Emby', 'Navidrome'][i]}: ${p.reason.message}` : null)).filter(Boolean),
  };
});

const SERVER_OF = { plex: ['plex', 'Plex'], jf: ['jellyfin', 'Jellyfin'], emby: ['emby', 'Emby'] };

/**
 * Stops one stream on Plex, Jellyfin or Emby. `item` is what the person pressing Stop saw playing there.
 * Plex ends it itself, which needs Plex Pass. Jellyfin and Emby ask the app that's playing, and say nothing about
 * whether it listened, so this looks again for a few seconds. Resolves with { stopped }.
 */
export async function stopStream({ id, item, message } = {}) {
  const m = /^(plex|jf|emby)-(.{1,200})$/.exec(String(id || ''));
  if (!m) throw new UpstreamError('That stream can\'t be stopped from here', 400);
  const [server, name] = SERVER_OF[m[1]];
  if (!svc(server)) throw new UpstreamError(`${name} isn't connected`, 400);
  const find = async () => (await (server === 'plex' ? plexSessions() : jfSessions(server))).find((x) => x.id === m[0]);
  const s = await find();
  nowPlaying.clear();
  if (!s) return { stopped: true };
  if (s.kind !== 'music' && s.item !== String(item || '')) throw new UpstreamError(`That one is over. ${s.title} is playing there now.`, 409);
  if (!s.canStop) throw new UpstreamError(`${s.device || 'That app'} doesn't let ${name} stop it`, 409);
  const said = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  let r;
  if (server === 'plex') {
    r = await plexCall(`/status/sessions/terminate?${new URLSearchParams({ sessionId: s.stopId, reason: said || 'The server\'s owner stopped this stream.' })}`, null, { raw: true });
    if (r.status === 401 || r.status === 403) { await r.arrayBuffer().catch(() => {}); throw new UpstreamError('Plex didn\'t allow it. Stopping a stream needs Plex Pass, and the token of the account that owns the server.', 502); }
  } else {
    const call = mbCall(server);
    const at = `/Sessions/${encodeURIComponent(s.stopId)}`;
    if (said) {
      const text = { Header: 'SignalBox', Text: said, TimeoutMs: 10000 };
      // Not every app shows messages, and that's no reason to leave the stream running
      await (server === 'emby' ? call(`${at}/Message?${new URLSearchParams(text)}`, null, { method: 'POST', raw: true }) : call(`${at}/Message`, null, { method: 'POST', body: text, raw: true }))
        .then((x) => x.arrayBuffer()).catch(() => {});
    }
    r = await call(`${at}/Playing/Stop`, null, { method: 'POST', raw: true, ...(server === 'emby' ? { body: { Command: 'Stop' } } : {}) });
  }
  await r.arrayBuffer().catch(() => {});
  if (!r.ok && r.status !== 404) throw new UpstreamError(`${name} answered ${r.status}`, 502);
  for (let i = 0; i < 10; i++) {
    await new Promise((ok) => setTimeout(ok, 500));
    const now = await find().catch(() => s);
    if (!now || (s.kind !== 'music' && now.item !== s.item)) { nowPlaying.clear(); return { stopped: true }; }
  }
  nowPlaying.clear();
  return { stopped: false };
}

/* ---------- What each media server added lately (src/recent.js makes one list of it, with Radarr and Sonarr) ---------- */

const plexIds = (m) => Object.fromEntries((m.Guid || []).map((g) => /^(tmdb|tvdb|imdb):\/\/(\w+)$/.exec(g.id || '')).filter(Boolean).map((x) => [x[1], x[2]]));
/** Jellyfin's or Emby's, which answer alike */
export const mbCall = (server) => (server === 'emby' ? embyCall : jfCall);
export const jfIds = (it) => Object.fromEntries(Object.entries(it.ProviderIds || {}).map(([k, v]) => [k.toLowerCase(), v]).filter(([k, v]) => v && ['tmdb', 'tvdb', 'imdb'].includes(k)));

export async function recentItems() {
  const plex = svc('plex');
  const jf = svc('jellyfin');
  const emby = svc('emby');
  const kodi = svc('kodi');
  const items = [];
  const jobs = [];
  if (plex) {
    jobs.push(plexCall('/library/recentlyAdded?X-Plex-Container-Start=0&X-Plex-Container-Size=60&includeGuids=1').then((d) => {
      for (const m of (d && d.MediaContainer && d.MediaContainer.Metadata) || []) {
        if (!['movie', 'episode', 'season'].includes(m.type)) continue;
        const show = m.type === 'season' ? m.parentTitle : m.type === 'episode' ? m.grandparentTitle : null;
        items.push({
          server: 'plex', kind: show ? 'show' : 'movie', title: show || m.title, year: m.type === 'movie' ? num(m.year) || null : null,
          season: m.type === 'season' ? num(m.index) : m.type === 'episode' ? num(m.parentIndex) : null,
          ids: show ? {} : plexIds(m), showId: show ? String((m.type === 'season' ? m.parentRatingKey : m.grandparentRatingKey) || '') : '',
          addedAt: num(m.addedAt) * 1000,
          poster: plexImg(m.type === 'episode' ? m.grandparentThumb || m.thumb : m.type === 'season' ? m.thumb || m.parentThumb : m.thumb),
        });
      }
    }));
  }
  if (jf) {
    jobs.push(jfCall('/Items?SortBy=DateCreated&SortOrder=Descending&IncludeItemTypes=Movie,Episode&Recursive=true&Limit=60&Fields=DateCreated,ProviderIds').then((d) => {
      for (const it of (d && d.Items) || []) {
        const isEp = it.Type === 'Episode';
        items.push({
          server: 'jellyfin', kind: isEp ? 'show' : 'movie', title: isEp ? it.SeriesName : it.Name,
          year: isEp ? null : num(it.ProductionYear) || null, season: isEp ? num(it.ParentIndexNumber) : null,
          ids: isEp ? {} : jfIds(it), showId: isEp ? String(it.SeriesId || '') : '',
          addedAt: Date.parse(it.DateCreated) || 0, poster: jfImg(isEp ? it.SeriesId : it.Id),
        });
      }
    }));
  }
  if (emby) {
    jobs.push(embyCall('/Items?SortBy=DateCreated&SortOrder=Descending&IncludeItemTypes=Movie,Episode&Recursive=true&Limit=60&Fields=DateCreated,ProviderIds').then((d) => {
      for (const it of (d && d.Items) || []) {
        const isEp = it.Type === 'Episode';
        items.push({
          server: 'emby', kind: isEp ? 'show' : 'movie', title: isEp ? it.SeriesName : it.Name,
          year: isEp ? null : num(it.ProductionYear) || null, season: isEp ? num(it.ParentIndexNumber) : null,
          ids: isEp ? {} : jfIds(it), showId: isEp ? String(it.SeriesId || '') : '',
          addedAt: Date.parse(it.DateCreated) || 0, poster: embyImg(isEp ? it.SeriesId : it.Id),
        });
      }
    }));
  }
  if (kodi) jobs.push(kodiRecent().then((list) => { items.push(...list); }));
  const parts = await Promise.allSettled(jobs);
  await showIds(items);
  return { items, errors: parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message) };
}

/** Plex, Jellyfin and Emby only give an episode's own ids with it, so the shows' ids are asked for after. Without them a show goes by its name. */
async function showIds(items) {
  const of = (server) => [...new Set(items.filter((x) => x.server === server && x.showId).map((x) => x.showId))].slice(0, 60);
  const put = (server, id, ids, year) => { for (const x of items) if (x.server === server && x.showId === id) { x.ids = ids; x.year = year; } };
  const [p, j, e] = ['plex', 'jellyfin', 'emby'].map(of);
  const mb = (server, call, ids) => call(`/Items?Ids=${ids.join(',')}&Fields=ProviderIds`, null, { timeout: 5000 }).then((d) => {
    for (const it of (d && d.Items) || []) if (it.Type === 'Series') put(server, String(it.Id), jfIds(it), num(it.ProductionYear) || null);
  });
  await Promise.allSettled([
    p.length ? plexCall(`/library/metadata/${p.join(',')}?includeGuids=1`, null, { timeout: 5000 }).then((d) => {
      for (const m of (d && d.MediaContainer && d.MediaContainer.Metadata) || []) if (m.type === 'show') put('plex', String(m.ratingKey), plexIds(m), num(m.year) || null);
    }) : null,
    j.length ? mb('jellyfin', jfCall, j) : null,
    e.length ? mb('emby', embyCall, e) : null,
  ]);
}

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
  if (kind === 'emby' && svc('emby') && EMBY_ID.test(query.get('id') || '')) {
    const s = svc('emby');
    const base = String(s.url).replace(/\/emby\/?$/i, '');
    return request(`${base}/emby/Items/${query.get('id')}/Images/Primary?fillHeight=360&quality=85`, { raw: true, service: 'Emby', headers: { 'X-Emby-Token': s.key, Accept: 'image/*' } });
  }
  if (kind === 'kodi' && svc('kodi')) return kodiImage(query);
  if (kind === 'navidrome') return navidrome.image(query);
  if (kind === 'audiobookshelf' && svc('audiobookshelf') && ABS_ID.test(query.get('id') || '')) {
    const s = svc('audiobookshelf');
    return request(`${s.url}/api/items/${query.get('id')}/cover?width=${query.get('size') === 'l' ? 900 : 300}`, { raw: true, service: 'Audiobookshelf', headers: { Authorization: `Bearer ${s.key}`, Accept: 'image/*' } });
  }
  throw new UpstreamError('Unknown image', 404);
}

/* ---------- Jellyfin watchlist (Jellyfin Enhanced / KefinTweaks) ---------- */
// Those plugins keep each person's watchlist as Jellyfin's "Likes" flag on library items,
// so SignalBox reads that flag, but only once one of them is installed.

const WATCHLIST_PLUGIN = /jellyfin\s*enhanced|kefin|watch\s*list/i;

/** The installed plugin that adds a watchlist, or null. */
export const jfWatchlistPlugin = remember(10 * 60000, async () => {
  const list = (await jfCall('/Plugins', null, { timeout: 5000 })) || [];
  const hit = list.find((p) => WATCHLIST_PLUGIN.test(p.Name || '') && !/disabled|malfunction/i.test(p.Status || ''));
  return hit ? { name: hit.Name, version: hit.Version || '' } : null;
});

export const jfUsers = remember(5 * 60000, async () => ((await jfCall('/Users', null, { timeout: 5000 })) || [])
  .filter((u) => u && JF_ID.test(u.Id || '')).map((u) => ({ id: u.Id, name: u.Name || '' })));

/** One Jellyfin user's watchlist: movies and shows they marked, newest first. */
export const jfWatchlist = remember(60000, async (userId) => {
  if (!JF_ID.test(userId || '')) throw new UpstreamError('Bad Jellyfin user', 400);
  const q = new URLSearchParams({ userId, Recursive: 'true', IncludeItemTypes: 'Movie,Series', Filters: 'Likes', Fields: 'ProviderIds,DateCreated', SortBy: 'DateCreated', SortOrder: 'Descending', Limit: '200' });
  const d = await jfCall(`/Items?${q}`, null, { timeout: 8000 });
  return ((d && d.Items) || []).filter((i) => i.Type === 'Movie' || i.Type === 'Series').map((i) => {
    const p = i.ProviderIds || {};
    const n = (v) => (/^\d{1,10}$/.test(String(v || '')) ? Number(v) : undefined);
    return {
      source: 'jellyfin', sourceId: i.Id, type: i.Type === 'Series' ? 'show' : 'movie', title: String(i.Name || '').slice(0, 200), year: num(i.ProductionYear) || null,
      ids: { tmdb: n(p.Tmdb), tvdb: n(p.Tvdb), imdb: p.Imdb || undefined }, poster: jfImg(i.Id), status: 'approved', createdAt: Date.parse(i.DateCreated) || 0,
    };
  });
});
