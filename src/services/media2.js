// Media extras: Kodi (what's playing, play/pause/stop), Jellystat (Jellyfin watch history and most watched),
// Maintainerr (what's due to be removed), Storyteller (books synced with their audiobooks) and RomM (games).

import { links, need, svc } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, basic, bearer, base, postForm, tested, ago, bytes, str } from './kit.js';
import { allMovies, allShows } from '../library.js';

const { remember, clear } = cacheSet();
export const clearCaches = () => { clear(); stToken = null; };

/* ---------- Kodi: JSON-RPC over HTTP (Settings → Services → Control → Allow remote control via HTTP) ---------- */

async function kodi(method, params, conn, timeout = 6000) {
  const s = conn || need('kodi');
  const r = await request(`${base(s)}/jsonrpc`, {
    method: 'POST', body: { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }, service: 'Kodi', timeout,
    headers: s.username || s.password ? basic(s.username || 'kodi', s.password) : {},
  });
  if (r && r.error) throw new UpstreamError(`Kodi said: ${str(r.error.message, 120)}`, 502);
  return r ? r.result : null;
}

export function testKodi(conn) {
  return tested(async () => {
    const v = await kodi('Application.GetProperties', { properties: ['name', 'version'] }, conn);
    if (!v || !v.version) throw new UpstreamError('That doesn\'t look like Kodi', 400);
    return { version: `${num(v.version.major)}.${num(v.version.minor)}` };
  }, { name: 'Kodi', refused: 'Kodi didn\'t accept that username and password', notIt: 'That doesn\'t look like Kodi. Turn on Settings → Services → Control → Allow remote control via HTTP, and use that port (usually 8080).' });
}

const clock = (t) => (t ? `${t.hours ? `${t.hours}:` : ''}${String(num(t.minutes)).padStart(t.hours ? 2 : 1, '0')}:${String(num(t.seconds)).padStart(2, '0')}` : '');

export const kodiCard = remember(3000, async () => {
  const players = (await kodi('Player.GetActivePlayers')) || [];
  const rows = await Promise.all(players.slice(0, 3).map(async (p) => {
    const id = num(p.playerid);
    const [it, pr] = await Promise.all([
      kodi('Player.GetItem', { playerid: id, properties: ['title', 'showtitle', 'season', 'episode', 'artist', 'album'] }),
      kodi('Player.GetProperties', { playerid: id, properties: ['percentage', 'time', 'totaltime', 'speed'] }),
    ]);
    const item = (it && it.item) || {};
    const show = item.showtitle ? `${item.showtitle} · S${num(item.season)} · E${num(item.episode)}` : '';
    const artist = Array.isArray(item.artist) && item.artist.length ? item.artist.join(', ') : '';
    const paused = pr && num(pr.speed) === 0;
    return {
      title: str(item.title || item.label || 'Something'), sub: show || artist || str(p.type),
      right: pr ? `${clock(pr.time)} / ${clock(pr.totaltime)}` : '', pct: pr ? Math.round(num(pr.percentage)) : null, tone: paused ? 'warn' : 'ok',
      acts: [{ label: paused ? 'Play' : 'Pause', what: 'playpause', id }, { label: 'Stop', what: 'stop', id, confirm: 'Stop playback on Kodi?' }],
    };
  }));
  return {
    sum: rows.length ? `${rows.length} playing` : 'Idle',
    sections: [{ rows, empty: 'Nothing playing on Kodi right now.' }],
    links: links('kodi'),
  };
});

export async function kodiAct(what, id) {
  if (!['playpause', 'stop'].includes(what) || !Number.isInteger(id) || id < 0 || id > 9) throw new UpstreamError('Unknown action', 400);
  await kodi(what === 'stop' ? 'Player.Stop' : 'Player.PlayPause', { playerid: id });
  kodiCard.clear();
  return { ok: true };
}

/** What's new in Kodi's own library, for Recently added. Kodi is often a box that's switched off, so it isn't waited on for long. */
export async function kodiRecent() {
  const limits = { start: 0, end: 60 };
  const [m, e] = await Promise.all([
    kodi('VideoLibrary.GetRecentlyAddedMovies', { properties: ['title', 'year', 'dateadded', 'uniqueid'], limits }, null, 2500),
    kodi('VideoLibrary.GetRecentlyAddedEpisodes', { properties: ['showtitle', 'season', 'tvshowid', 'dateadded'], limits }, null, 2500),
  ]);
  const at = (x) => Date.parse(String(x.dateadded || '').replace(' ', 'T')) || 0;
  const ids = (u) => Object.fromEntries(['tmdb', 'imdb'].filter((k) => u && u[k]).map((k) => [k, String(u[k])]));
  const pic = (kind, id) => (Number.isInteger(id) && id > 0 ? `/api/img/kodi?${kind}=${id}` : null);
  return [
    ...((m && m.movies) || []).map((x) => ({ server: 'kodi', kind: 'movie', title: x.title || x.label, year: num(x.year) || null, season: null, ids: ids(x.uniqueid), addedAt: at(x), poster: pic('movie', x.movieid) })),
    ...((e && e.episodes) || []).map((x) => ({ server: 'kodi', kind: 'show', title: x.showtitle, year: null, season: num(x.season), addedAt: at(x), poster: pic('show', x.tvshowid) })),
  ].filter((x) => x.title);
}

/** A movie's or show's poster. Only ids are taken: Kodi's /image/ opens any address or file it's given, so it has to come from Kodi. */
export async function kodiImage(query) {
  const kind = query.has('movie') ? 'movie' : 'show';
  const id = query.get(kind) || '';
  if (!/^\d{1,9}$/.test(id)) throw new UpstreamError('Unknown image', 404);
  const d = kind === 'movie' ? await kodi('VideoLibrary.GetMovieDetails', { movieid: Number(id), properties: ['art'] })
    : await kodi('VideoLibrary.GetTVShowDetails', { tvshowid: Number(id), properties: ['art'] });
  const art = ((d && (d.moviedetails || d.tvshowdetails)) || {}).art || {};
  if (!art.poster) throw new UpstreamError('No poster', 404);
  const s = need('kodi');
  return request(`${base(s)}/image/${encodeURIComponent(art.poster)}`, { raw: true, service: 'Kodi', headers: { ...(s.username || s.password ? basic(s.username || 'kodi', s.password) : {}), Accept: 'image/*' } });
}

/* ---------- Jellystat: x-api-token (Jellystat → Settings → API Keys) ---------- */

function js(path, { conn, method = 'GET', body } = {}) {
  const s = conn || need('jellystat');
  return request(`${base(s)}${path}`, { method, body, service: 'Jellystat', timeout: 8000, headers: { 'x-api-token': s.key || '' } });
}

export function testJellystat(conn) {
  return tested(async () => {
    const libs = await js('/stats/getLibraryOverview', { conn });
    if (!Array.isArray(libs)) throw new UpstreamError('That doesn\'t look like Jellystat', 400);
    return { version: '' };
  }, { name: 'Jellystat', refused: 'Jellystat refused that API key' });
}

/** One Jellyfin user's sessions between two moments. Jellystat dates a session by when it ended. */
export async function jellystatHistory(userid, from, to) {
  const out = [];
  for (let page = 1; page <= 100; page++) {
    const d = await js(`/api/getUserHistory?size=500&page=${page}&sort=ActivityDateInserted&desc=true`, { method: 'POST', body: { userid } });
    const list = (d && d.results) || [];
    let older = false;
    for (const x of list) {
      const end = Date.parse(x.ActivityDateInserted) || 0;
      if (end < from) older = true;
      if (x.UserId !== undefined && String(x.UserId) !== String(userid)) continue; // never anyone else's
      if (end < from || end >= to) continue;
      const sec = num(x.PlaybackDuration);
      const ep = !!x.SeriesName;
      if (ep && x.EpisodeNumber == null) continue;
      out.push({ type: ep ? 'episode' : 'movie', ref: String(x.NowPlayingItemId || ''), title: str(ep ? x.SeriesName : x.NowPlayingItemName), season: num(x.SeasonNumber), number: num(x.EpisodeNumber),
        start: end - sec * 1000, end, sec, done: null, on: str(x.DeviceName || x.Client, 60) });
    }
    if (list.length < 500 || older) break;
  }
  return out;
}

export const jellystatCard = remember(60000, async () => {
  const [libs, hist, movies, shows] = await Promise.all([
    js('/stats/getLibraryOverview').catch(() => []),
    js('/api/getHistory?size=8&page=1').catch(() => null),
    js('/stats/getMostViewedByType', { method: 'POST', body: { days: 7, type: 'Movie' } }).catch(() => []),
    js('/stats/getMostViewedByType', { method: 'POST', body: { days: 7, type: 'Series' } }).catch(() => []),
  ]);
  const top = (l) => (Array.isArray(l) ? l : []).slice(0, 5).map((x) => ({ title: str(x.Name), right: `${num(x.Plays)} play${num(x.Plays) === 1 ? '' : 's'}` }));
  const recent = ((hist && hist.results) || []).map((x) => ({
    title: str(x.SeriesName ? `${x.SeriesName} · S${num(x.SeasonNumber)}E${num(x.EpisodeNumber)}` : x.NowPlayingItemName),
    sub: [x.UserName, x.Client || x.DeviceName].filter(Boolean).map((v) => str(v, 40)).join(' · '),
    right: ago(Date.parse(x.ActivityDateInserted)),
  }));
  return {
    sum: 'Last 7 days',
    stats: (Array.isArray(libs) ? libs : []).slice(0, 4).map((l) => ({ label: str(l.Name, 30), value: num(l.Library_Count).toLocaleString('en-US') })),
    sections: [
      { title: 'Watched lately', rows: recent, empty: 'No plays yet.' },
      { title: 'Most watched movies', rows: top(movies), empty: 'No movie plays this week.', half: true },
      { title: 'Most watched shows', rows: top(shows), empty: 'No show plays this week.', half: true },
    ],
    links: links('jellystat'),
  };
});

/* ---------- Maintainerr: no key; its collections and when each title is due to go ---------- */

function mt(path, conn) {
  const s = conn || need('maintainerr');
  return request(`${base(s)}/api${path}`, { service: 'Maintainerr', timeout: 8000 });
}

export function testMaintainerr(conn) {
  return tested(async () => {
    const c = await mt('/collections', conn);
    if (!Array.isArray(c)) throw new UpstreamError('That doesn\'t look like Maintainerr', 400);
    return { version: '' };
  }, { name: 'Maintainerr', notIt: 'That doesn\'t look like Maintainerr (it\'s usually port 6246)' });
}

export const maintainerrCard = remember(5 * 60000, async () => {
  const cols = ((await mt('/collections')) || []).filter((c) => c && c.isActive !== false).slice(0, 10);
  const [movies, shows] = await Promise.all([svc('radarr') ? allMovies().catch(() => []) : [], svc('sonarr') ? allShows().catch(() => []) : []]);
  const byTmdb = new Map(movies.map((m) => [m.tmdbId, m.title]));
  const byTvdb = new Map(shows.map((m) => [m.tvdbId, m.title]));
  const due = [];
  let total = 0;
  for (const c of cols) {
    const media = await mt(`/collections/media?collectionId=${num(c.id)}`).catch(() => []);
    const list = Array.isArray(media) ? media : [];
    total += list.length;
    for (const m of list) {
      const added = Date.parse(m.addDate) || 0;
      const at = added && num(c.deleteAfterDays) ? added + num(c.deleteAfterDays) * 86400000 : 0;
      const title = (m.tmdbId && byTmdb.get(num(m.tmdbId))) || (m.tvdbId && byTvdb.get(num(m.tvdbId))) || (m.tmdbId ? `TMDB ${num(m.tmdbId)}` : `TVDB ${num(m.tvdbId)}`);
      due.push({ title: str(title), sub: str(c.title, 60), at });
    }
  }
  due.sort((a, b) => (a.at || Infinity) - (b.at || Infinity));
  const when = (at) => { if (!at) return ''; const d = Math.ceil((at - Date.now()) / 86400000); return d <= 0 ? 'Any time now' : d === 1 ? 'Tomorrow' : `In ${d} days`; };
  return {
    sum: `${total} leaving`,
    stats: [{ label: 'Rules', value: String(cols.length) }, { label: 'Leaving soon', value: String(total), tone: total ? 'warn' : 'ok' }],
    sections: [{ title: 'Next to go', rows: due.slice(0, 8).map((d) => ({ title: d.title, sub: d.sub, right: when(d.at), tone: d.at && d.at - Date.now() < 3 * 86400000 ? 'warn' : undefined })), empty: 'Nothing is lined up to be removed.' }],
    links: links('maintainerr'),
  };
});

/* ---------- Storyteller: sign in for a token, then its books ---------- */

let stToken = null; // { token, at }
async function stLogin(s) {
  const r = await postForm(`${base(s)}/api/token`, { username: s.username || '', password: s.password || '' }, { service: 'Storyteller' }).catch((err) => {
    if (/answered 40[05]/.test(err.message)) throw new UpstreamError('Storyteller didn\'t accept that username and password', 400);
    throw err;
  });
  if (!r || !r.access_token) throw new UpstreamError('That doesn\'t look like Storyteller', 400);
  return r.access_token;
}
async function st(path, conn) {
  const s = conn || need('storyteller');
  let token;
  // A test of what was typed signs in fresh; the health check of the saved one reuses the token
  if (conn && conn !== svc('storyteller')) token = await stLogin(s);
  else {
    if (!stToken || Date.now() - stToken.at > 20 * 60000) stToken = { token: stLogin(s).catch((e) => { stToken = null; throw e; }), at: Date.now() };
    token = await stToken.token;
  }
  return request(`${base(s)}/api${path}`, { service: 'Storyteller', timeout: 10000, headers: bearer(token) });
}

export function testStoryteller(conn) {
  return tested(async () => {
    const books = await st('/books', conn);
    if (!Array.isArray(books)) throw new UpstreamError('That doesn\'t look like Storyteller', 400);
    return { version: '' };
  }, { name: 'Storyteller', refused: 'Storyteller didn\'t accept that username and password' });
}

export const storytellerCard = remember(5 * 60000, async () => {
  const [all, synced] = await Promise.all([st('/books'), st('/books?synced').catch(() => null)]);
  const books = Array.isArray(all) ? all : [];
  const ready = new Set((Array.isArray(synced) ? synced : []).map((b) => b.uuid));
  const busy = books.filter((b) => b.processing_status && (b.processing_status.is_processing || b.processing_status.is_queued));
  const authors = (b) => (Array.isArray(b.authors) ? b.authors.map((a) => a && a.name).filter(Boolean).join(', ') : '');
  return {
    sum: `${ready.size} synced`,
    stats: [{ label: 'Books', value: String(books.length) }, { label: 'Synced', value: String(ready.size), tone: 'ok' }, { label: 'Processing', value: String(busy.length), tone: busy.length ? 'warn' : undefined }],
    sections: [{
      title: 'Latest', rows: books.slice(0, 6).map((b) => ({ title: str(b.title || 'Untitled'), sub: str(authors(b), 80), right: ready.has(b.uuid) ? 'Synced' : busy.includes(b) ? 'Processing' : 'Not synced', tone: ready.has(b.uuid) ? 'ok' : busy.includes(b) ? 'warn' : 'muted' })),
      empty: 'No books yet.',
    }],
    links: links('storyteller'),
  };
});

/* ---------- RomM: a Client API token (Administration → Client API Tokens) ---------- */

function rm(path, conn) {
  const s = conn || need('romm');
  return request(`${base(s)}/api${path}`, { service: 'RomM', timeout: 8000, headers: bearer(s.key) });
}

export function testRomm(conn) {
  return tested(async () => {
    const st2 = await rm('/stats', conn);
    if (!st2 || st2.ROMS == null) throw new UpstreamError('That doesn\'t look like RomM', 400);
    const hb = await rm('/heartbeat', conn).catch(() => null);
    return { version: str(hb && hb.SYSTEM && hb.SYSTEM.VERSION, 20) };
  }, { name: 'RomM', refused: 'RomM refused that token (it needs the roms.read scope)' });
}

export const rommCard = remember(5 * 60000, async () => {
  const [s, recent] = await Promise.all([rm('/stats'), rm('/roms?order_by=created_at&order_dir=desc&limit=6').catch(() => null)]);
  const items = Array.isArray(recent) ? recent : (recent && recent.items) || [];
  return {
    sum: `${num(s.ROMS).toLocaleString('en-US')} games`,
    stats: [{ label: 'Platforms', value: String(num(s.PLATFORMS)) }, { label: 'Games', value: num(s.ROMS).toLocaleString('en-US') }, { label: 'Saves', value: String(num(s.SAVES)) }, { label: 'On disk', value: bytes(s.TOTAL_FILESIZE_BYTES) }],
    sections: [{ title: 'Just added', rows: items.slice(0, 6).map((r) => ({ title: str(r.name || r.fs_name_no_ext || 'Game'), sub: str(r.platform_display_name || r.platform_name, 40), right: ago(Date.parse(r.created_at)) })), empty: 'No games yet.' }],
    links: links('romm'),
  };
});
