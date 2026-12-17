// Pretend versions of every service SignalBox connects to (Radarr, Sonarr, download clients, media servers, request apps, Lidarr, Navidrome)
// and Plex's watchlist service for the tests.
// Each runs on its own port and answers just enough of the real API for SignalBox.

import http from 'node:http';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync, crc32 } from 'node:zlib';
import { createReadStream, statSync } from 'node:fs';
import { join } from 'node:path';
import { MOVIE_FILES, EPISODE_FILES, SEV_FILES } from './media.js';
import * as ws from '../src/ws.js';

export const PVE_LOGIN = { user: 'root@pam', password: 'pve-root-pass' };

// A small two-tone poster so artwork shows up in screenshots (and doesn't 404)
function posterPng(seed, w = 60, h = 90) {
  let x = 0;
  for (const ch of String(seed)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = x % 360;
  const rgb = (l) => { const c = (1 - Math.abs(2 * l - 1)) * 0.6; const hp = hue / 60; const X = c * (1 - Math.abs((hp % 2) - 1)); const [r, g, b] = hp < 1 ? [c, X, 0] : hp < 2 ? [X, c, 0] : hp < 3 ? [0, c, X] : hp < 4 ? [0, X, c] : hp < 5 ? [X, 0, c] : [c, 0, X]; const m = l - c / 2; return [r + m, g + m, b + m].map((v) => Math.round(v * 255)); };
  const rows = [];
  for (let y = 0; y < h; y++) {
    const [r, g, b] = rgb(0.18 + 0.3 * (y / h));
    const row = Buffer.alloc(1 + w * 3);
    for (let i = 0; i < w; i++) row.set([r, g, b], 1 + i * 3);
    rows.push(row);
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
function png(res, seed, square = false) {
  res.writeHead(200, { 'Content-Type': 'image/png' });
  res.end(posterPng(seed, 60, square ? 60 : 90));
}

export const KEYS = { radarr: 'radarr-key', sonarr: 'sonarr-key', sabnzbd: 'sab-key', jellyfin: 'jf-key', plex: 'plex-token', audiobookshelf: 'abs-token', seerr: 'seerr-key', pulsarr: 'pulsarr-key', prowlarr: 'prowlarr-key', bazarr: 'bazarr-key', emby: 'emby-key', tautulli: 'tautulli-key', lidarr: 'lidarr-key', immich: 'immich-key', uptimekuma: 'uk_kuma-key', proxmox: 'root@pam!signalbox=0f4a3c1e-7d2b-4b8e-9a51-2c6d8e9f0a1b', portainer: 'ptr_portainer-key', homeassistant: 'ha-long-lived-token', paperless: 'paperless-token', speedtest: 'speedtest-token' };
export const LOGINS = { transmission: { username: 'tr', password: 'tr-pass' }, deluge: { username: '', password: 'deluge-pass' }, nzbget: { username: 'nzbget', password: 'tegbzn6789' }, navidrome: { username: 'tanner', password: 'nd-pass' }, pihole: { username: '', password: 'pihole-app-pass' }, adguard: { username: 'admin', password: 'adguard-pass' } };
export const QB = { username: 'admin', password: 'qb-pass' };

const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();

const file = (id, path, mediaInfo, quality = 'WEBDL-1080p', size = 1.4e9) => ({
  id, path, relativePath: path.split('/').slice(-2).join('/'), size, dateAdded: new Date(Date.now() - id * 3600e3).toISOString(),
  quality: { quality: { name: quality } }, mediaInfo: { resolution: '1920x1080', subtitles: 'English', audioChannels: 2, ...mediaInfo },
});

export function makeState({ hostile = false } = {}) {
  const now = Date.now();
  return {
    calls: [],
    commands: [],
    clientPauses: [],
    piholeLogins: 0,
    blockingCalls: [],
    proxmoxActions: [],
    pveTokenTerminals: true, // set false to act like a Proxmox that refuses API tokens for terminals
    pveLogins: 0,
    pveTickets: new Map(), // vncticket -> { user, path, port }
    termLines: [], // what was typed, line by line
    termSizes: [],
    termOpen: 0,
    containerActions: [],
    haCalls: [],
    speedRuns: 0,
    movies: [
      { id: 1, tmdbId: 974576, title: 'Conclave', year: 2024, hasFile: false, isAvailable: true, monitored: true, runtime: 120 },
      { id: 2, tmdbId: 516729, title: 'Paddington in Peru', year: 2024, hasFile: true, isAvailable: true, monitored: true, runtime: 106, overview: 'Paddington travels to Peru to visit his beloved Aunt Lucy.', genres: ['Family', 'Comedy'], movieFile: file(201, MOVIE_FILES[2], { videoCodec: 'x264', audioCodec: 'AAC' }) },
      { id: 3, tmdbId: 426063, title: 'Nosferatu', year: 2024, hasFile: false, isAvailable: true, monitored: true, runtime: 132 },
      { id: 5, tmdbId: 105, title: 'Back to the Future', year: 1985, hasFile: true, isAvailable: true, monitored: true, runtime: 116, overview: 'Marty McFly is accidentally sent thirty years into the past.', genres: ['Adventure', 'Comedy'], movieFile: file(205, MOVIE_FILES[5], { videoCodec: 'XviD', audioCodec: 'MP3', resolution: '720x400' }, 'DVD', 7.0e8) },
      { id: 6, tmdbId: 402431, title: 'Wicked', year: 2024, hasFile: true, isAvailable: true, monitored: true, runtime: 160, overview: 'Elphaba and Glinda meet at Shiz University.', genres: ['Fantasy', 'Musical'], movieFile: file(206, MOVIE_FILES[6], { videoCodec: 'h264', audioCodec: 'EAC3', audioLanguages: 'English / Spanish' }) },
      ...(hostile ? [
        { id: 7, tmdbId: 999007, title: 'Outside', year: 2020, hasFile: true, isAvailable: true, monitored: true, runtime: 90, movieFile: file(207, MOVIE_FILES[7], { videoCodec: 'x264', audioCodec: 'AAC' }) },
        { id: 8, tmdbId: 999008, title: 'Linked', year: 2020, hasFile: true, isAvailable: true, monitored: true, runtime: 90, movieFile: file(208, MOVIE_FILES[8], { videoCodec: 'x264', audioCodec: 'AAC' }) },
      ] : []),
      { id: 4, tmdbId: 900001, title: 'Starfall Harbor', year: 2027, hasFile: false, isAvailable: false, monitored: true, runtime: 0, digitalRelease: iso(now + 78 * DAY), inCinemas: iso(now + 20 * DAY) },
    ],
    // Not in Radarr yet: only found by search
    movieCatalog: [
      { tmdbId: 693134, title: 'Dune: Part Two', year: 2024, runtime: 166, overview: 'Paul Atreides unites with the Fremen.' },
      { tmdbId: 1184918, title: 'The Wild Robot', year: 2024, runtime: 102, overview: 'A robot shipwrecked on an island learns to adapt.' },
      { tmdbId: 1064213, title: 'Anora', year: 2024, runtime: 139, overview: 'A young woman from Brooklyn meets the son of an oligarch.' },
    ],
    series: [
      { id: 10, tvdbId: 422598, title: 'The Bear', titleSlug: 'the-bear', year: 2022, network: 'FX', monitored: true, overview: 'A young chef returns home to run his family\'s sandwich shop.', statistics: { episodeFileCount: 3, episodeCount: 8, totalEpisodeCount: 38, lastAired: iso(now - 3 * DAY) }, seasons: [{ seasonNumber: 4, statistics: { episodeFileCount: 3 } }], nextAiring: null },
      { id: 11, tvdbId: 371980, title: 'Severance', year: 2022, network: 'Apple TV+', monitored: true, overview: 'Mark leads a team of office workers whose memories have been surgically divided.', statistics: { episodeFileCount: 19, episodeCount: 19, totalEpisodeCount: 19, lastAired: iso(now - 30 * DAY) }, seasons: [{ seasonNumber: 2, statistics: { episodeFileCount: 4 } }], nextAiring: iso(now + 40 * DAY) },
    ],
    seriesCatalog: [
      { tvdbId: 403245, title: 'Shrinking', year: 2023, network: 'Apple TV+', overview: 'A grieving therapist starts telling his clients exactly what he thinks.' },
      { tvdbId: 397424, title: 'Only Murders in the Building', year: 2021, network: 'Hulu', overview: 'Three strangers share an obsession with true crime.' },
      { tvdbId: 450001, title: 'Pluribus', year: 2025, network: 'Apple TV+', overview: 'The most miserable person on Earth must save the world from happiness.' },
    ],
    movieQueue: [
      { movieId: 1, title: 'Conclave.2024.1080p.WEB-DL', size: 8e9, sizeleft: 2.88e9, timeleft: '00:06:10', status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok', downloadClient: 'SABnzbd', protocol: 'usenet' },
    ],
    seriesQueue: [
      { seriesId: 999, title: 'Other.Show.S01.1080p.WEB', size: 9e9, sizeleft: 0, timeleft: '00:00:00', status: 'completed', trackedDownloadState: 'importing', trackedDownloadStatus: 'ok', downloadClient: 'SABnzbd', protocol: 'usenet', episode: { seasonNumber: 1, episodeNumber: 1 } },
      { seriesId: 10, title: 'The.Bear.S04E04.1080p', size: 2e9, sizeleft: 1.1e9, timeleft: '00:04:30', status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok', downloadClient: 'qBittorrent', protocol: 'torrent', episode: { seasonNumber: 4, episodeNumber: 4 } },
    ],
    episodes: [
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: 300 + n, seriesId: 10, seasonNumber: 4, episodeNumber: n, title: ['Groundhog Day', 'Worms', 'Scallops', 'Soubise', 'Replicants', 'Sophie', 'Bears', 'Green'][n - 1], hasFile: n <= 3, episodeFileId: n <= 3 ? 3000 + n : 0, runtime: 32, airDateUtc: iso(now - (10 - n) * DAY), overview: `Episode ${n} of the fourth season.` })),
      ...[1, 2, 3, 4].map((n) => ({ id: 400 + n, seriesId: 11, seasonNumber: 2, episodeNumber: n, title: ['Hello, Ms. Cobel', 'Goodbye, Mrs. Selvig', 'Who Is Alive?', 'Woe\'s Hollow'][n - 1], hasFile: true, episodeFileId: 4000 + n, runtime: 50, airDateUtc: iso(now - (60 - n * 7) * DAY), overview: 'Lumon has a new hire.' })),
    ],
    episodeFiles: [
      ...[1, 2, 3].map((n) => ({ ...file(3000 + n, EPISODE_FILES(n), { videoCodec: 'h264', audioCodec: 'AAC' }), seriesId: 10 })),
      ...[1, 2, 3, 4].map((n) => ({ ...file(4000 + n, SEV_FILES(n), { videoCodec: 'x264', audioCodec: 'AAC' }), seriesId: 11 })),
    ],
    sabPaused: false,
    qbStopped: false,
    releaseDelay: 300,
    sabLimit: 100,
    sabLineSpeed: '100M',
    releaseCache: new Map(),
    grabs: [],
    deletes: [],
    qbFails: 0,
    jfWatchlistPlugin: true,
    // Seerr: 1 pending, 2 approved, 3 declined, 4 failed, 5 completed
    seerrRequests: [
      { id: 41, status: 1, type: 'movie', createdAt: iso(now - 2 * 3600e3), media: { mediaType: 'movie', tmdbId: 1184918, status: 2 }, requestedBy: { id: 3, displayName: 'Mom', username: 'mom' }, seasons: [] },
      { id: 42, status: 2, type: 'movie', createdAt: iso(now - 26 * 3600e3), media: { mediaType: 'movie', tmdbId: 426063, status: 3 }, requestedBy: { id: 4, displayName: 'Grandpa Joe', plexUsername: 'grandpajoe' }, seasons: [] },
      { id: 43, status: 3, type: 'tv', createdAt: iso(now - 50 * 3600e3), media: { mediaType: 'tv', tmdbId: 136315, tvdbId: 403245, status: 1 }, requestedBy: { id: 4, displayName: 'Grandpa Joe' }, seasons: [{ seasonNumber: 1 }] },
    ],
    seerrTitles: { 'movie:1184918': { title: 'The Wild Robot', releaseDate: '2024-09-12', posterPath: '/wild.jpg' }, 'movie:426063': { title: 'Nosferatu', releaseDate: '2024-12-25', posterPath: '/nosf.jpg' }, 'tv:136315': { name: 'Shrinking', firstAirDate: '2023-01-27', posterPath: '/shrink.jpg' } },
    seerrDecisions: [],
    pulsarrUsers: [
      { id: 1, name: 'tannerplex', alias: null, display_name: 'Tanner', is_primary_token: true },
      { id: 2, name: 'momflix', alias: 'Mom', display_name: null, is_primary_token: false },
    ],
    // Pulsarr watchlist rows, in its recent-requests shape
    pulsarrItems: [
      { id: 7, source: 'approval', title: 'Anora', key: 'k7', contentType: 'movie', guids: ['tmdb:1064213'], thumb: null, status: 'pending_approval', userId: 2, userName: 'momflix', createdAt: iso(now - 3600e3) },
      { id: 101, source: 'watchlist', title: 'Paddington in Peru', key: 'k101', contentType: 'movie', guids: ['tmdb:516729', 'imdb:tt5676'], thumb: null, status: 'notified', userId: 2, userName: 'momflix', createdAt: iso(now - 5 * DAY) },
      { id: 102, source: 'watchlist', title: 'Severance', key: 'k102', contentType: 'show', guids: ['tvdb:371980', 'tmdb:95396'], thumb: null, status: 'grabbed', userId: 1, userName: 'tannerplex', createdAt: iso(now - 9 * DAY) },
      { id: 103, source: 'watchlist', title: 'Pluribus', key: 'k103', contentType: 'show', guids: ['tvdb:450001'], thumb: null, status: 'pending', userId: 1, userName: 'tannerplex', createdAt: iso(now - 4 * 3600e3) },
    ],
    pulsarrDecisions: [],
    prowlarrTests: 0,
    bazarrSearches: [],
  };
}

// Release lists in Radarr's and Sonarr's shape. Their own order: best first.
const rel = (guid, title, quality, resolution, size, ageHours, extra = {}) => ({
  guid, title, indexerId: extra.torrent ? 2 : 1, indexer: extra.torrent ? 'TorrentPlace' : 'NZBGeek', protocol: extra.torrent ? 'torrent' : 'usenet',
  quality: { quality: { name: quality, resolution } }, size, age: Math.floor(ageHours / 24), ageHours, approved: !extra.rejections,
  rejections: extra.rejections || [], seeders: extra.torrent ? extra.seeders : null, leechers: extra.torrent ? 3 : null,
  fullSeason: !!extra.fullSeason, episodeNumbers: extra.episodes || [], languages: [{ id: 1, name: 'English' }], customFormatScore: extra.score || 0,
});
function movieReleases(id) {
  return [
    rel(`m${id}-1`, `Movie.${id}.2024.1080p.WEB-DL.DDP5.1.H.264-GRP`, 'WEBDL-1080p', 1080, 6.2e9, 30),
    rel(`m${id}-2`, `Movie.${id}.2024.2160p.UHD.BluRay.x265-HDR`, 'Bluray-2160p', 2160, 41e9, 200, { torrent: true, seeders: 42 }),
    rel(`m${id}-3`, `Movie.${id}.2024.720p.WEBRip.x264`, 'WEBRip-720p', 720, 1.4e9, 900),
    rel(`m${id}-4`, `Movie.${id}.2024.CAM.x264`, 'CAM', 480, 0.9e9, 2000, { rejections: ['CAM is not wanted in profile'] }),
  ];
}
function showReleases(seriesId, season, episodeId) {
  const s = Number(season) || 4;
  if (episodeId) return [rel(`e${episodeId}-1`, `Show.S04E05.1080p.WEB.h264`, 'WEBDL-1080p', 1080, 1.9e9, 10, { episodes: [5] })];
  return [
    rel(`s${seriesId}-${s}-1`, `The.Bear.S0${s}E04.1080p.WEB.h264-GRP`, 'WEBDL-1080p', 1080, 1.8e9, 20, { episodes: [4] }),
    rel(`s${seriesId}-${s}-2`, `The.Bear.S0${s}.COMPLETE.1080p.WEB.h264-PACK`, 'WEBDL-1080p', 1080, 14.6e9, 50, { fullSeason: true, episodes: [1, 2, 3, 4, 5, 6, 7, 8] }),
    rel(`s${seriesId}-${s}-3`, `The.Bear.S0${s}.2160p.WEB.H265-PACK`, 'WEBDL-2160p', 2160, 38e9, 70, { fullSeason: true, torrent: true, seeders: 120, episodes: [1, 2, 3, 4, 5, 6, 7, 8] }),
    rel(`s${seriesId}-${s}-4`, `The.Bear.S0${s}E05.720p.HDTV.x264`, 'HDTV-720p', 720, 0.7e9, 5, { episodes: [5] }),
    rel(`s${seriesId}-${s}-5`, `The.Bear.S0${s}.480p.WEB.x264`, 'WEBDL-480p', 480, 3.1e9, 400, { fullSeason: true, rejections: ['480p is not wanted in profile', 'Release is older than the newest copy'] }),
  ];
}

const lookupMovie = (m) => ({ ...m, images: [], id: m.id || 0, overview: m.overview || '' });
const lookupShow = (s) => ({ ...s, images: [], id: s.id || 0, seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }], overview: s.overview || '' });

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

// For looking at the TV app: TMDB-style picture addresses (the simulator test answers them with
// generated pictures), more titles, season posters, episode stills and cast photos
const TMDB = (name) => `https://image.tmdb.org/t/p/original/mock-${name}.jpg`;
const pics = (name, extra = []) => [{ coverType: 'poster', remoteUrl: TMDB(`${name}-poster`) }, { coverType: 'fanart', remoteUrl: TMDB(`${name}-fanart`) }, ...extra];
function addArt(state) {
  const more = ['Moonlit Harbor', 'The Long Signal', 'Paper Lanterns', 'Copper Valley', 'Night Shift', 'Glass Garden', 'North Star', 'The Quiet Hour', 'Saltwater', 'Red Canyon', 'Last Light', 'Orbit'];
  more.forEach((title, i) => state.movies.push({
    id: 50 + i, tmdbId: 800000 + i, title, year: 2010 + i, hasFile: true, isAvailable: true, monitored: true, runtime: 95 + i * 3, certification: 'PG-13',
    overview: `${title} is a pretend movie so the TV pages have something to show.`, genres: ['Drama', 'Adventure'],
    movieFile: file(500 + i, `/data/movies/${title}.mkv`, { videoCodec: 'x265', audioCodec: 'DTS' }, 'Bluray-1080p'),
  }));
  for (const m of state.movies) m.images = pics(`movie-${m.id}`);
  for (const s of state.series) {
    s.images = pics(`show-${s.id}`);
    s.seasons = (s.seasons || []).map((x) => ({ ...x, images: [{ coverType: 'poster', remoteUrl: TMDB(`show-${s.id}-season-${x.seasonNumber}`) }] }));
  }
  for (const e of state.episodes) {
    e.images = [{ coverType: 'screenshot', remoteUrl: TMDB(`episode-${e.id}-still`) }];
    e.overview = e.overview || `Episode ${e.episodeNumber} of season ${e.seasonNumber}: things get complicated, then a little better.`;
  }
  state.art = true;
}

function arrHandler(state, kind) {
  const key = kind === 'movie' ? KEYS.radarr : KEYS.sonarr;
  return async (req, res, url) => {
    if (req.headers['x-api-key'] !== key) return json(res, 401, { error: 'Unauthorized' });
    const p = url.pathname.replace(/^\/api\/v3/, '');
    const q = url.searchParams;
    state.calls.push(`${kind}:${req.method} ${p}`);
    if (p === '/system/status') return json(res, 200, { appName: kind === 'movie' ? 'Radarr' : 'Sonarr', version: kind === 'movie' ? '5.14.0.9383' : '4.0.11.2680' });
    if (p === '/qualityprofile') return json(res, 200, [{ id: 4, name: 'HD-1080p' }, { id: 5, name: 'Ultra-HD' }]);
    if (p === '/rootfolder') return json(res, 200, [{ path: kind === 'movie' ? '/data/movies' : '/data/tv', freeSpace: 2.4e12 }]);
    if (p === '/config/indexer') return json(res, 200, { rssSyncInterval: 15 });
    if (p === '/calendar') return json(res, 200, []);
    // Manual search: what the indexers have for a movie, a season or an episode (after a pretend wait)
    if (p === '/release' && req.method === 'GET') {
      await new Promise((r) => setTimeout(r, state.releaseDelay));
      const list = kind === 'movie' ? movieReleases(Number(q.get('movieId'))) : showReleases(Number(q.get('seriesId') || 10), q.get('seasonNumber'), q.get('episodeId'));
      for (const r of list) state.releaseCache.set(`${r.guid}|${r.indexerId}`, { kind, ...r });
      return json(res, 200, list);
    }
    if (p === '/release' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      const r = state.releaseCache.get(`${b.guid}|${b.indexerId}`);
      if (!r || r.kind !== kind) return json(res, 404, { message: 'Couldn\'t find requested release in cache, try searching again' });
      state.grabs.push({ kind, guid: b.guid, indexerId: b.indexerId, title: r.title });
      return json(res, 200, r);
    }
    if (p === '/command' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      state.commands.push({ kind, ...b });
      return json(res, 201, { id: state.commands.length, name: b.name, status: 'queued' });
    }

    if (kind === 'movie') {
      if (p === '/credit') {
        const names = [['Ada Brooks', 'Captain Reyes'], ['Milo Grant', 'Jonah'], ['Priya Shah', 'Dr. Lane'], ['Owen Hale', 'The Mayor'], ['Lena Ortiz', 'Sam'], ['Theo King', 'Officer Park'], ['Rosa Vance', 'Grandma June']];
        return json(res, 200, names.map(([personName, character], i) => ({ personName, character, type: 'cast', order: i, images: state.art ? [{ coverType: 'headshot', remoteUrl: TMDB(`person-${i}`) }] : [] })));
      }
      if (p === '/movie/lookup') {
        const term = q.get('term') || '';
        const all = [...state.movies, ...state.movieCatalog];
        const m = /^tmdb:(\d+)$/.exec(term);
        const hits = m ? all.filter((x) => x.tmdbId === Number(m[1])) : all.filter((x) => x.title.toLowerCase().includes(term.toLowerCase()));
        return json(res, 200, hits.map(lookupMovie));
      }
      if (p === '/movie' && req.method === 'GET') return json(res, 200, state.movies.filter((x) => !q.get('tmdbId') || x.tmdbId === Number(q.get('tmdbId'))));
      if (p === '/movie' && req.method === 'POST') {
        const b = JSON.parse(await body(req));
        const added = { id: 100 + state.movies.length, tmdbId: b.tmdbId, title: b.title, year: b.year, hasFile: false, isAvailable: true, monitored: true, qualityProfileId: b.qualityProfileId, rootFolderPath: b.rootFolderPath, addOptions: b.addOptions };
        state.movies.push(added);
        return json(res, 201, added);
      }
      const one = /^\/movie\/(\d+)$/.exec(p);
      if (one && req.method === 'DELETE') {
        state.deletes.push({ kind, what: 'movie', id: Number(one[1]), query: Object.fromEntries(q) });
        state.movies = state.movies.filter((x) => x.id !== Number(one[1]));
        return json(res, 200, {});
      }
      if (one && req.method === 'PUT') {
        const b = JSON.parse(await body(req));
        const m = state.movies.find((x) => x.id === Number(one[1]));
        Object.assign(m, { monitored: b.monitored });
        return json(res, 202, m);
      }
      const mf = /^\/moviefile\/(\d+)$/.exec(p);
      if (mf && req.method === 'DELETE') {
        const m = state.movies.find((x) => x.movieFile && x.movieFile.id === Number(mf[1]));
        if (!m) return json(res, 404, { message: 'NotFound' });
        state.deletes.push({ kind, what: 'moviefile', id: Number(mf[1]) });
        m.hasFile = false; delete m.movieFile;
        return json(res, 200, {});
      }
      if (one) {
        const m = state.movies.find((x) => x.id === Number(one[1]));
        return m ? json(res, 200, m) : json(res, 404, { message: 'NotFound' });
      }
      if (p === '/queue') return json(res, 200, { records: state.movieQueue });
    } else {
      if (p === '/series/lookup') {
        const term = q.get('term') || '';
        const all = [...state.series, ...state.seriesCatalog];
        const m = /^tvdb:(\d+)$/.exec(term);
        const hits = m ? all.filter((x) => x.tvdbId === Number(m[1])) : all.filter((x) => x.title.toLowerCase().includes(term.toLowerCase()));
        return json(res, 200, hits.map(lookupShow));
      }
      if (p === '/series' && req.method === 'GET') return json(res, 200, state.series.filter((x) => !q.get('tvdbId') || x.tvdbId === Number(q.get('tvdbId'))));
      if (p === '/series' && req.method === 'POST') {
        const b = JSON.parse(await body(req));
        const added = { id: 100 + state.series.length, tvdbId: b.tvdbId, title: b.title, year: b.year, monitored: true, statistics: { episodeFileCount: 0, episodeCount: 10, totalEpisodeCount: 10 }, addOptions: b.addOptions };
        state.series.push(added);
        return json(res, 201, added);
      }
      const one = /^\/series\/(\d+)$/.exec(p);
      if (one && req.method === 'DELETE') {
        state.deletes.push({ kind, what: 'series', id: Number(one[1]), query: Object.fromEntries(q) });
        state.series = state.series.filter((x) => x.id !== Number(one[1]));
        return json(res, 200, {});
      }
      if (one && req.method === 'PUT') {
        const b = JSON.parse(await body(req));
        const x = state.series.find((y) => y.id === Number(one[1]));
        x.seasons = b.seasons;
        return json(res, 202, x);
      }
      if (p === '/episodefile/bulk' && req.method === 'DELETE') {
        const b = JSON.parse(await body(req));
        state.deletes.push({ kind, what: 'episodefiles', ids: b.episodeFileIds });
        state.episodeFiles = state.episodeFiles.filter((f) => !b.episodeFileIds.includes(f.id));
        for (const e of state.episodes) if (b.episodeFileIds.includes(e.episodeFileId)) { e.hasFile = false; e.episodeFileId = 0; }
        return json(res, 200, {});
      }
      if (one) {
        const s = state.series.find((x) => x.id === Number(one[1]));
        return s ? json(res, 200, s) : json(res, 404, { message: 'NotFound' });
      }
      if (p === '/queue') return json(res, 200, { records: state.seriesQueue });
      if (p === '/episode') return json(res, 200, state.episodes.filter((e) => e.seriesId === Number(q.get('seriesId'))));
      if (p === '/episodefile') return json(res, 200, state.episodeFiles.filter((f) => f.seriesId === Number(q.get('seriesId'))));
      const ep = /^\/episode\/(\d+)$/.exec(p);
      if (ep) {
        const e = state.episodes.find((x) => x.id === Number(ep[1]));
        return e ? json(res, 200, e) : json(res, 404, { message: 'NotFound' });
      }
    }
    return json(res, 404, { message: 'NotFound' });
  };
}

function sabHandler(state) {
  return (req, res, url) => {
    const q = url.searchParams;
    if (q.get('apikey') !== KEYS.sabnzbd) return json(res, 200, { status: false, error: 'API Key Incorrect' });
    const mode = q.get('mode');
    if (mode === 'pause') { state.sabPaused = true; return json(res, 200, { status: true }); }
    if (mode === 'resume') { state.sabPaused = false; return json(res, 200, { status: true }); }
    if (mode === 'history') {
      const now = Math.floor(Date.now() / 1000);
      const slots = [
        ...(state.sabExtraHistory || []),
        { name: 'Wicked.2024.1080p.WEB-DL', status: 'Extracting', action_line: 'Unpacking: 03/10', bytes: 6.1e9, completed: 0, download_time: 0, category: 'movies' },
        { name: 'The.Bear.S04E03.1080p', status: 'Completed', bytes: 1.9e9, completed: now - 3600, download_time: 140, category: 'tv', fail_message: '' },
        { name: 'Broken.Movie.2023.1080p', status: 'Failed', bytes: 4.2e9, completed: now - 7200, download_time: 300, category: 'movies', fail_message: 'Repair failed, not enough repair blocks (14 short)' },
        { name: 'Severance.S02E04.1080p', status: 'Completed', bytes: 2.4e9, completed: now - 86400, download_time: 200, category: 'tv', fail_message: '' },
      ];
      const list = q.get('failed_only') === '1' ? slots.filter((x) => x.status === 'Failed') : slots;
      return json(res, 200, { history: { noofslots: list.length, slots: list.slice(Number(q.get('start') || 0), Number(q.get('start') || 0) + Number(q.get('limit') || 10)) } });
    }
    if (mode === 'server_stats') return json(res, 200, { day: 48.2e9, week: 210e9, month: 812e9, total: 9.1e12, servers: {} });
    if (mode === 'get_config') return json(res, 200, { config: { misc: { bandwidth_max: state.sabLineSpeed } } });
    if (mode === 'config' && q.get('name') === 'speedlimit') { state.sabLimit = Number(q.get('value')); return json(res, 200, { status: true }); }
    if (mode === 'queue') {
      return json(res, 200, {
        queue: {
          version: '4.4.1', paused: state.sabPaused, diskspace1: '812.40', diskspace2: '3120.55', speedlimit: String(state.sabLimit), speedlimit_abs: '', mbleft: '4546', timeleft: '0:08:12', status: state.sabPaused ? 'Paused' : 'Downloading', kbpersec: state.sabPaused ? '0' : '52000',
          slots: [
            { nzo_id: 'SABnzbd_nzo_1', filename: 'Conclave.2024.1080p.WEB-DL', percentage: '64', mb: '7629', mbleft: '2746', timeleft: '0:06:10', status: state.sabPaused ? 'Paused' : 'Downloading' },
            { nzo_id: 'SABnzbd_nzo_2', filename: 'Some.Show.S02E01.1080p', percentage: '0', mb: '1800', mbleft: '1800', timeleft: '0:00:00', status: 'Queued' },
          ],
        },
      });
    }
    return json(res, 200, { status: false, error: 'not implemented' });
  };
}

function qbHandler(state) {
  return async (req, res, url) => {
    const p = url.pathname.replace(/^\/api\/v2/, '');
    if (p === '/auth/login') {
      const f = new URLSearchParams(await body(req));
      if (f.get('username') === QB.username && f.get('password') === QB.password) {
        res.writeHead(200, { 'Set-Cookie': 'SID=mock-sid; HttpOnly; path=/', 'Content-Type': 'text/plain' });
        return res.end('Ok.');
      }
      state.qbFails++;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('Fails.');
    }
    if (!/SID=mock-sid/.test(req.headers.cookie || '')) { res.writeHead(403); return res.end('Forbidden'); }
    if (p === '/app/version') { res.writeHead(200); return res.end('v5.0.2'); }
    if (p === '/transfer/info') return json(res, 200, { dl_info_speed: state.qbStopped ? 0 : 9.5e6 });
    if (p === '/torrents/info') {
      return json(res, 200, [
        { hash: 'a'.repeat(40), name: 'The.Bear.S04E04.1080p', progress: 0.45, size: 2e9, amount_left: 1.1e9, eta: 270, state: state.qbStopped ? 'stoppedDL' : 'downloading', dlspeed: 9.5e6 },
        { hash: 'b'.repeat(40), name: 'Seeding.Thing.2023', progress: 1, size: 1e9, amount_left: 0, eta: 8640000, state: 'stalledUP', dlspeed: 0, added_on: Math.floor(Date.now() / 1000) - 9000, completion_on: Math.floor(Date.now() / 1000) - 5400 },
        { hash: 'c'.repeat(40), name: 'Moving.Movie.2022.2160p', progress: 1, size: 3e10, amount_left: 0, eta: 8640000, state: 'moving', dlspeed: 0, added_on: Math.floor(Date.now() / 1000) - 4000, completion_on: Math.floor(Date.now() / 1000) - 60 },
      ]);
    }
    if (p === '/torrents/stop') { state.qbStopped = true; res.writeHead(200); return res.end(); }
    if (p === '/torrents/start') { state.qbStopped = false; res.writeHead(200); return res.end(); }
    res.writeHead(404); res.end();
  };
}

function jfHandler(state) {
  return (req, res, url) => {
    if (req.headers['x-emby-token'] !== KEYS.jellyfin) return json(res, 401, {});
    if (url.pathname === '/Plugins') return json(res, 200, [{ Name: 'Playback Reporting', Version: '16.0.0.0', Status: 'Active' }, ...(state.jfWatchlistPlugin ? [{ Name: 'Jellyfin Enhanced', Version: '11.2.0.0', Status: 'Active' }] : [])]);
    if (url.pathname === '/Users') return json(res, 200, [{ Id: 'a1'.repeat(16), Name: 'tanner' }, { Id: 'b2'.repeat(16), Name: 'Mom' }]);
    if (url.pathname === '/Items' && url.searchParams.get('Filters') === 'Likes') {
      const uid = url.searchParams.get('userId');
      const items = uid === 'b2'.repeat(16)
        ? [{ Type: 'Movie', Name: 'Back to the Future', ProductionYear: 1985, Id: '2'.repeat(32), ProviderIds: { Tmdb: '105', Imdb: 'tt0088763' }, DateCreated: new Date(Date.now() - 20 * DAY).toISOString() },
          { Type: 'Movie', Name: 'Paddington in Peru', ProductionYear: 2024, Id: 'c'.repeat(32), ProviderIds: { Tmdb: '516729' }, DateCreated: new Date(Date.now() - DAY).toISOString() }]
        : [];
      return json(res, 200, { Items: items, TotalRecordCount: items.length });
    }
    const im = /^\/Items\/([a-f0-9]{32})\/Images\/Primary$/.exec(url.pathname);
    if (im) return png(res, im[1]);
    if (url.pathname === '/System/Info') return json(res, 200, { Version: '10.10.3', ServerName: 'mock' });
    if (url.pathname === '/Sessions') {
      return json(res, 200, [{ Id: 's1', UserName: 'mom', DeviceName: 'Living Room Roku', PlayState: { PositionTicks: 26e9, IsPaused: false, PlayMethod: 'DirectPlay' }, NowPlayingItem: { Type: 'Movie', Name: 'Paddington in Peru', ProductionYear: 2024, Id: 'c'.repeat(32), RunTimeTicks: 106 * 60e7, MediaStreams: [{ Type: 'Video', Height: 1080 }], MediaSources: [{ Bitrate: 8200000 }] } }]);
    }
    if (url.pathname === '/Items') {
      return json(res, 200, { Items: [
        { Type: 'Movie', Name: 'Paddington in Peru', ProductionYear: 2024, Id: 'c'.repeat(32), DateCreated: new Date(Date.now() - DAY).toISOString() },
        { Type: 'Episode', SeriesName: 'The Bear', SeriesId: 'd'.repeat(32), ParentIndexNumber: 4, IndexNumber: 3, Name: 'Ep 3', Id: 'e'.repeat(32), DateCreated: new Date(Date.now() - 2 * DAY).toISOString() },
        { Type: 'Episode', SeriesName: 'Severance', SeriesId: 'f'.repeat(32), ParentIndexNumber: 2, IndexNumber: 10, Name: 'Finale', Id: '1'.repeat(32), DateCreated: new Date(Date.now() - 4 * DAY).toISOString() },
      ] });
    }
    return json(res, 404, {});
  };
}

function plexHandler() {
  return (req, res, url) => {
    if (req.headers['x-plex-token'] !== KEYS.plex) return json(res, 401, {});
    if (url.pathname === '/') return json(res, 200, { MediaContainer: { version: '1.43.6.11212-fa660d0cd', machineIdentifier: 'mock' } });
    if (url.pathname === '/status/sessions') {
      return json(res, 200, { MediaContainer: { Metadata: [{ type: 'episode', grandparentTitle: 'Severance', grandparentThumb: '/library/metadata/55/thumb', parentIndex: 2, index: 3, title: 'Who Is Alive?', sessionKey: '7', viewOffset: 900000, duration: 2900000, User: { title: 'tanner' }, Player: { title: 'Bedroom TV', state: 'playing' }, Session: { bandwidth: 20000 }, Media: [{ videoResolution: '4k' }], TranscodeSession: { videoDecision: 'transcode' } }] } });
    }
    if (url.pathname === '/photo/:/transcode') return png(res, url.searchParams.get('url'));
    if (url.pathname === '/library/recentlyAdded') return json(res, 200, { MediaContainer: { Metadata: [] } });
    return json(res, 404, {});
  };
}

function seerrHandler(state) {
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/v1/status') return json(res, 200, { version: '3.0.1', commitTag: 'mock' });
    if (req.headers['x-api-key'] !== KEYS.seerr) return json(res, 403, { message: 'You do not have permission to access this endpoint' });
    if (p === '/api/v1/request/count') return json(res, 200, { total: state.seerrRequests.length, pending: state.seerrRequests.filter((r) => r.status === 1).length });
    if (p === '/api/v1/request') return json(res, 200, { pageInfo: { pages: 1, results: state.seerrRequests.length }, results: state.seerrRequests });
    const d = /^\/api\/v1\/request\/(\d+)\/(approve|decline)$/.exec(p);
    if (d && req.method === 'POST') {
      const r = state.seerrRequests.find((x) => x.id === Number(d[1]));
      if (!r) return json(res, 404, { message: 'Request not found.' });
      if (r.status !== 1) return json(res, 400, { message: 'Only pending requests can be approved or declined.' });
      r.status = d[2] === 'approve' ? 2 : 3;
      state.seerrDecisions.push([r.id, d[2]]);
      return json(res, 200, r);
    }
    const t = /^\/api\/v1\/(movie|tv)\/(\d+)$/.exec(p);
    if (t) { const hit = state.seerrTitles[`${t[1]}:${t[2]}`]; return hit ? json(res, 200, hit) : json(res, 404, {}); }
    return json(res, 404, {});
  };
}

function pulsarrHandler(state) {
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/health') return json(res, 200, { status: 'healthy' });
    if (req.headers['x-api-key'] !== KEYS.pulsarr) return json(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'Authentication required' });
    const rows = () => state.pulsarrItems.map((x) => ({ ...x, statusTimes: { requested: null, grabbed: null, notified: null }, primaryInstance: null, allInstances: [] }));
    if (p === '/v1/users/list') return json(res, 200, { success: true, message: 'ok', users: state.pulsarrUsers });
    if (p === '/v1/system/update-status') return json(res, 200, { success: true, currentVersion: '1.2.0', latestVersion: '1.2.0', updateAvailable: false });
    if (p === '/v1/stats/recent-requests') return json(res, 200, { success: true, items: rows().slice(0, Number(url.searchParams.get('limit')) || 10) });
    const w = /^\/v1\/users\/(\d+)\/watchlist$/.exec(p);
    if (w) {
      const u = state.pulsarrUsers.find((x) => x.id === Number(w[1]));
      if (!u) return json(res, 404, { message: 'User not found' });
      const items = rows().filter((x) => x.userId === u.id);
      return json(res, 200, { success: true, message: 'ok', data: { user: { id: u.id, name: u.name }, items, total: items.length } });
    }
    const a = /^\/v1\/approval\/requests\/(\d+)\/(approve|reject)$/.exec(p);
    if (a && req.method === 'POST') {
      const it = state.pulsarrItems.find((x) => x.source === 'approval' && x.id === Number(a[1]));
      if (!it) return json(res, 404, { message: 'Approval request not found' });
      state.pulsarrDecisions.push([it.id, a[2], JSON.parse((await body(req)) || '{}')]);
      if (a[2] === 'approve') Object.assign(it, { source: 'watchlist', id: 500 + it.id, status: 'requested' });
      else state.pulsarrItems = state.pulsarrItems.filter((x) => x !== it);
      return json(res, 200, { success: true, message: 'done' });
    }
    return json(res, 404, {});
  };
}

function prowlarrHandler(state) {
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.prowlarr) return json(res, 401, {});
    const p = url.pathname;
    const now = Date.now();
    if (p === '/api/v1/system/status') return json(res, 200, { appName: 'Prowlarr', version: '2.3.0.5236' });
    if (p === '/api/v1/indexer') return json(res, 200, [{ id: 1, name: 'NZBGeek', enable: true, protocol: 'usenet' }, { id: 2, name: 'TorrentPlace', enable: true, protocol: 'torrent' }, { id: 3, name: 'Old Indexer', enable: false, protocol: 'usenet' }]);
    if (p === '/api/v1/indexerstatus') return json(res, 200, [{ id: 9, indexerId: 2, disabledTill: iso(now + 2 * 3600e3), initialFailure: iso(now - 3600e3), mostRecentFailure: iso(now - 600e3) }, { id: 10, indexerId: 1, disabledTill: iso(now - 3600e3) }]);
    if (p === '/api/v1/health') return json(res, 200, [{ source: 'IndexerStatusCheck', type: 'warning', message: 'Indexers unavailable due to failures: TorrentPlace' }, { source: 'UpdateCheck', type: 'notice', message: 'New update available' }]);
    if (p === '/api/v1/indexerstats') {
      return json(res, 200, { id: 1, indexers: [
        { indexerId: 1, indexerName: 'NZBGeek', averageResponseTime: 420, numberOfQueries: 40, numberOfRssQueries: 96, numberOfGrabs: 3, numberOfFailedQueries: 0, numberOfFailedGrabs: 0, numberOfFailedRssQueries: 0 },
        { indexerId: 2, indexerName: 'TorrentPlace', averageResponseTime: 2100, numberOfQueries: 12, numberOfRssQueries: 30, numberOfGrabs: 0, numberOfFailedQueries: 7, numberOfFailedGrabs: 0, numberOfFailedRssQueries: 5 },
      ], userAgents: [], hosts: [] });
    }
    if (p === '/api/v1/indexer/testall' && req.method === 'POST') {
      state.prowlarrTests += 1;
      return json(res, 400, [{ id: 1, isValid: true, validationFailures: [] }, { id: 2, isValid: false, validationFailures: [{ propertyName: '', errorMessage: 'Unable to connect to indexer, check the log above the ValidationFailure for more details' }] }]);
    }
    return json(res, 404, {});
  };
}

function bazarrHandler(state) {
  const sub = (code2, name, extra = {}) => ({ name, code2, code3: code2 === 'en' ? 'eng' : 'spa', path: `/data/x.${code2}.srt`, forced: false, hi: false, ...extra });
  const miss = (code2, name) => ({ name, code2, code3: code2 === 'en' ? 'eng' : 'spa', forced: false, hi: false });
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.bazarr) return json(res, 401, { message: 'Unauthorized' });
    const p = url.pathname;
    if (p === '/api/system/status') return json(res, 200, { data: { bazarr_version: 'v1.5.3', sonarr_version: '4.0.15', radarr_version: '5.26.2' } });
    if (p === '/api/badges') return json(res, 200, { episodes: 1, movies: 1, providers: 1, status: 0, announcements: 0 });
    if (p === '/api/movies/wanted') return json(res, 200, { data: [{ title: 'Wicked', radarrId: 6, missing_subtitles: [miss('es', 'Spanish')] }], total: 1 });
    if (p === '/api/episodes/wanted') return json(res, 200, { data: [{ seriesTitle: 'The Bear', episode_number: '4x02', episodeTitle: 'Worms', sonarrSeriesId: 10, sonarrEpisodeId: 302, missing_subtitles: [miss('es', 'Spanish')] }], total: 1 });
    if (p === '/api/movies' && req.method === 'GET') {
      const id = Number(url.searchParams.get('radarrid[]'));
      const all = { 2: { radarrId: 2, title: 'Paddington in Peru', subtitles: [sub('en', 'English'), sub('en', 'English', { forced: true })], missing_subtitles: [] }, 6: { radarrId: 6, title: 'Wicked', subtitles: [sub('en', 'English')], missing_subtitles: [miss('es', 'Spanish')] } };
      return json(res, 200, { data: all[id] ? [all[id]] : [], total: all[id] ? 1 : 0 });
    }
    if (p === '/api/episodes' && req.method === 'GET') {
      const id = Number(url.searchParams.get('seriesid[]'));
      const eps = id === 10 ? [1, 2, 3].map((n) => ({ sonarrSeriesId: 10, sonarrEpisodeId: 300 + n, season: 4, episode: n, subtitles: [sub('en', 'English')], missing_subtitles: n === 2 ? [miss('es', 'Spanish')] : [] })) : [];
      return json(res, 200, { data: eps, total: eps.length });
    }
    if ((p === '/api/movies' || p === '/api/series') && req.method === 'PATCH') {
      state.bazarrSearches.push([p.slice(5), url.searchParams.get('radarrid') || url.searchParams.get('seriesid') || '', url.searchParams.get('action')]);
      res.writeHead(204); return res.end();
    }
    return json(res, 404, {});
  };
}

function embyHandler() {
  return (req, res, url) => {
    if (req.headers['x-emby-token'] !== KEYS.emby) return json(res, 401, {});
    const p = url.pathname.replace(/^\/emby/, '');
    if (!url.pathname.startsWith('/emby/')) return json(res, 404, {});
    const im = /^\/Items\/(\d+)\/Images\/Primary$/.exec(p);
    if (im) return png(res, `emby${im[1]}`);
    if (p === '/System/Info') return json(res, 200, { Version: '4.9.1.80', ServerName: 'mock-emby', Id: 'abc' });
    if (p === '/Sessions') {
      return json(res, 200, [{ Id: 'e1', UserName: 'grandpa', DeviceName: 'Den TV', Client: 'Emby for Roku', PlayState: { PositionTicks: 12e9, IsPaused: true, PlayMethod: 'Transcode' }, NowPlayingItem: { Type: 'Episode', SeriesName: 'Severance', SeriesId: '512', ParentIndexNumber: 2, IndexNumber: 1, Name: 'Hello, Ms. Cobel', Id: '777', RunTimeTicks: 50 * 60e7, MediaStreams: [{ Type: 'Video', Height: 720 }] }, TranscodingInfo: { Bitrate: 4000000 } }]);
    }
    if (p === '/Items') {
      return json(res, 200, { Items: [{ Type: 'Movie', Name: 'Wicked', ProductionYear: 2024, Id: '901', DateCreated: new Date(Date.now() - 3600e3).toISOString() }] });
    }
    return json(res, 404, {});
  };
}

function tautulliHandler() {
  return (req, res, url) => {
    if (url.pathname !== '/api/v2') return json(res, 404, {});
    const ok = (data) => json(res, 200, { response: { result: 'success', message: null, data } });
    if (url.searchParams.get('apikey') !== KEYS.tautulli) return json(res, 200, { response: { result: 'error', message: 'Invalid apikey', data: {} } });
    const now = Math.floor(Date.now() / 1000);
    switch (url.searchParams.get('cmd')) {
      case 'get_tautulli_info': return ok({ tautulli_version: 'v2.16.0', tautulli_branch: 'master' });
      case 'get_home_stats': return ok([
        { stat_id: 'top_movies', stat_type: 'total_plays', rows: [{ title: 'Paddington in Peru', year: 2024, total_plays: 4, media_type: 'movie' }] },
        { stat_id: 'top_tv', stat_type: 'total_plays', rows: [{ title: 'Severance', grandparent_title: 'Severance', total_plays: 9, media_type: 'episode' }] },
        { stat_id: 'top_users', stat_type: 'total_plays', rows: [{ friendly_name: 'Tanner', user: 'tannerplex', total_plays: 8, total_duration: 30600 }, { friendly_name: 'Mom', user: 'momflix', total_plays: 6, total_duration: 18000 }] },
        { stat_id: 'last_watched', rows: [] },
      ]);
      case 'get_plays_by_date': return ok({ categories: ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'], series: [{ name: 'TV', data: [1, 2, 0, 3, 1, 2, 0] }, { name: 'Movies', data: [0, 1, 1, 0, 2, 0, 1] }, { name: 'Music', data: [0, 0, 0, 0, 0, 0, 0] }] });
      case 'get_history': return ok({ recordsFiltered: 2, data: [
        { date: now - 1800, friendly_name: 'Mom', media_type: 'movie', title: 'Paddington in Peru', year: 2024, percent_complete: 100 },
        { date: now - 7200, friendly_name: 'Tanner', media_type: 'episode', grandparent_title: 'Severance', title: 'Woe\'s Hollow', percent_complete: 64 },
      ] });
      default: return json(res, 200, { response: { result: 'error', message: 'Unknown command', data: {} } });
    }
  };
}

// Transmission's RPC (the pre-4.1 protocol, which 4.x still answers), with the 409 session-id handshake
function transmissionHandler(state) {
  const SID = 'sid-abc123';
  const now = Math.floor(Date.now() / 1000);
  const torrents = [
    { id: 1, hashString: 'a1'.repeat(20), name: 'Linux.Mint.22.iso', status: 4, percentDone: 0.42, rateDownload: 3.2e6, eta: 900, totalSize: 2.9e9, sizeWhenDone: 2.9e9, leftUntilDone: 1.68e9, error: 0, errorString: '', doneDate: 0, addedDate: now - 600, downloadDir: '/downloads/iso', uploadRatio: 0 },
    { id: 2, hashString: 'b2'.repeat(20), name: 'Big.Buck.Bunny.2008.1080p', status: 6, percentDone: 1, rateDownload: 0, eta: -1, totalSize: 7.0e8, sizeWhenDone: 7.0e8, leftUntilDone: 0, error: 0, errorString: '', doneDate: now - 5400, addedDate: now - 9000, downloadDir: '/downloads/movies', uploadRatio: 1.3 },
  ];
  return async (req, res, url) => {
    if (url.pathname !== '/transmission/rpc' || req.method !== 'POST') return json(res, 404, {});
    const want = `Basic ${Buffer.from(`${LOGINS.transmission.username}:${LOGINS.transmission.password}`).toString('base64')}`;
    if (req.headers.authorization !== want) { res.writeHead(401); return res.end(); }
    if (req.headers['x-transmission-session-id'] !== SID) { res.writeHead(409, { 'X-Transmission-Session-Id': SID }); return res.end('<h1>409: Conflict</h1>'); }
    const b = JSON.parse(await body(req));
    const okA = (a) => json(res, 200, { result: 'success', arguments: a });
    switch (b.method) {
      case 'session-get': return okA({ version: '4.0.6 (38c164933e)', 'download-dir': '/downloads', 'rpc-version': 17 });
      case 'session-stats': return okA({ downloadSpeed: torrents.reduce((a, t) => a + (t.status === 4 ? t.rateDownload : 0), 0), uploadSpeed: 0 });
      case 'free-space': return okA({ path: b.arguments.path, 'size-bytes': 1.2e12 });
      case 'torrent-get': return okA({ torrents: torrents.map((t) => Object.fromEntries((b.arguments.fields || Object.keys(t)).map((f) => [f, t[f]]))) });
      case 'torrent-stop': case 'torrent-start':
        state.clientPauses.push(`transmission:${b.method}`);
        for (const t of torrents) if (t.percentDone < 1) t.status = b.method === 'torrent-stop' ? 0 : 4;
        return okA({});
      default: return json(res, 200, { result: 'method name not recognized' });
    }
  };
}

// Deluge's Web UI JSON-RPC: auth.login sets a _session_id cookie
function delugeHandler(state) {
  const now = Math.floor(Date.now() / 1000);
  const torrents = {
    ['c3'.repeat(20)]: { name: 'Ubuntu 24.04 Desktop', state: 'Downloading', progress: 71.5, download_payload_rate: 1.1e6, eta: 420, total_wanted: 6.1e9, total_done: 4.36e9, time_added: now - 3000, completed_time: 0, save_path: '/downloads', message: 'OK', label: 'iso' },
    ['d4'.repeat(20)]: { name: 'Sintel.2010.720p', state: 'Seeding', progress: 100, download_payload_rate: 0, eta: 0, total_wanted: 6.5e8, total_done: 6.5e8, time_added: now - 90000, completed_time: now - 86000, save_path: '/downloads', message: 'OK', label: 'movies' },
  };
  let connected = false;
  return async (req, res, url) => {
    if (url.pathname !== '/json' || req.method !== 'POST') return json(res, 404, {});
    const b = JSON.parse(await body(req));
    const reply = (result, extra = {}) => { res.writeHead(200, { 'Content-Type': 'application/json', ...extra }); res.end(JSON.stringify({ result, error: null, id: b.id })); };
    if (b.method === 'auth.login') return b.params[0] === LOGINS.deluge.password ? reply(true, { 'Set-Cookie': '_session_id=deluge-sess; Path=/json' }) : reply(false);
    if (!/_session_id=deluge-sess/.test(req.headers.cookie || '')) return json(res, 200, { result: null, error: { message: 'Not authenticated', code: 1 }, id: b.id });
    switch (b.method) {
      case 'web.connected': return reply(connected);
      case 'web.get_hosts': return reply([['host1', '127.0.0.1', 58846, 'localclient']]);
      case 'web.connect': connected = true; return reply([]);
      case 'daemon.info': return reply('2.1.1');
      case 'web.update_ui': return reply({ torrents, stats: { download_rate: Object.values(torrents).reduce((a, t) => a + t.download_payload_rate, 0), upload_rate: 0, free_space: 9.8e11 }, connected });
      case 'core.pause_torrents': case 'core.resume_torrents':
        state.clientPauses.push(`deluge:${b.method}:${b.params[0].length}`);
        for (const id of b.params[0]) if (torrents[id].progress < 100) torrents[id].state = b.method === 'core.pause_torrents' ? 'Paused' : 'Downloading';
        return reply(null);
      default: return json(res, 200, { result: null, error: { message: `Unknown method ${b.method}`, code: 2 }, id: b.id });
    }
  };
}

// NZBGet JSON-RPC (positional params, HTTP basic auth)
function nzbgetHandler(state) {
  let paused = false;
  const now = Math.floor(Date.now() / 1000);
  const MB = 1048576;
  return async (req, res, url) => {
    if (url.pathname !== '/jsonrpc' || req.method !== 'POST') return json(res, 404, {});
    const want = `Basic ${Buffer.from(`${LOGINS.nzbget.username}:${LOGINS.nzbget.password}`).toString('base64')}`;
    if (req.headers.authorization !== want) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="NZBGet"' }); return res.end(); }
    const b = JSON.parse(await body(req));
    const ok = (result) => json(res, 200, { version: '1.1', result });
    switch (b.method) {
      case 'version': return ok('25.4');
      case 'status': return ok({ DownloadRateLo: paused ? 0 : 12.5 * MB, DownloadRateHi: 0, DownloadPaused: paused, FreeDiskSpaceMB: 812400, FreeDiskSpaceLo: 0, FreeDiskSpaceHi: 198, DaySizeMB: 9000, MonthSizeMB: 120000, RemainingSizeMB: 2600 });
      case 'listgroups': return ok([
        { NZBID: 41, NZBName: 'The.Bear.S04E02.1080p.WEB.h264', Status: paused ? 'PAUSED' : 'DOWNLOADING', FileSizeMB: 2600, RemainingSizeMB: 1300, Category: 'tv', PostInfoText: '' },
        { NZBID: 40, NZBName: 'Conclave.2024.1080p.BluRay.x264', Status: 'UNPACKING', FileSizeMB: 9000, RemainingSizeMB: 0, Category: 'movies', PostInfoText: 'Unpacking Conclave.2024.1080p.BluRay.x264', PostStageProgress: 450 },
      ]);
      case 'history': return ok([
        { NZBID: 39, Name: 'Severance.S02E09.1080p.WEB', Status: 'SUCCESS/ALL', Kind: 'NZB', HistoryTime: now - 3600, FileSizeMB: 2100, DownloadTimeSec: 260, Category: 'tv' },
        { NZBID: 38, Name: 'Broken.Upload.2024', Status: 'FAILURE/PAR', Kind: 'NZB', HistoryTime: now - 7200, FileSizeMB: 800, DownloadTimeSec: 90, Category: 'movies' },
      ]);
      case 'pausedownload': paused = true; state.clientPauses.push('nzbget:pause'); return ok(true);
      case 'resumedownload': paused = false; state.clientPauses.push('nzbget:resume'); return ok(true);
      default: return json(res, 200, { version: '1.1', error: { name: 'JsonRpcError', code: 1, message: 'Invalid procedure' } });
    }
  };
}

// Lidarr API v1
function lidarrHandler(state) {
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString();
  return async (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.lidarr) return json(res, 401, { error: 'Unauthorized' });
    const p = url.pathname;
    if (p === '/api/v1/system/status') return json(res, 200, { appName: 'Lidarr', version: '2.13.3.4711' });
    if (p === '/api/v1/artist') return json(res, 200, [
      { id: 1, artistName: 'Radiohead', statistics: { albumCount: 9, trackFileCount: 98, trackCount: 110, totalTrackCount: 110, sizeOnDisk: 4.2e9 } },
      { id: 2, artistName: 'Phoebe Bridgers', statistics: { albumCount: 3, trackFileCount: 30, trackCount: 30, totalTrackCount: 30, sizeOnDisk: 1.1e9 } },
    ]);
    if (p === '/api/v1/wanted/missing') return json(res, 200, { totalRecords: 2, records: [
      { title: 'Hail to the Thief', releaseDate: '2003-06-09T00:00:00Z', artist: { artistName: 'Radiohead' } },
      { title: 'Amnesiac', releaseDate: '2001-06-04T00:00:00Z', artist: { artistName: 'Radiohead' } },
    ] });
    if (p === '/api/v1/calendar') return json(res, 200, [{ title: 'Kid A Mnesia Live', releaseDate: day(12), artist: { artistName: 'Radiohead' } }]);
    if (p === '/api/v1/queue') return json(res, 200, { records: [
      { title: 'Radiohead - In Rainbows (2007) [FLAC]', size: 3e8, sizeleft: 0, status: 'completed', trackedDownloadState: 'importing', album: { title: 'In Rainbows' }, artist: { artistName: 'Radiohead' }, statusMessages: [] },
      { title: 'Radiohead - In Rainbows (2007) [FLAC]', size: 3e8, sizeleft: 0, status: 'completed', trackedDownloadState: 'importing', album: { title: 'In Rainbows' }, artist: { artistName: 'Radiohead' }, statusMessages: [] },
    ] });
    if (p === '/api/v1/command' && req.method === 'POST') { state.commands.push({ app: 'lidarr', ...JSON.parse(await body(req)) }); return json(res, 201, { id: 1 }); }
    return json(res, 404, {});
  };
}

// Navidrome's Subsonic API: token auth is md5(password + salt)
function navidromeHandler() {
  return async (req, res, url) => {
    const q = url.searchParams;
    const m = /^\/rest\/(\w+)$/.exec(url.pathname);
    if (!m) return json(res, 404, {});
    const { createHash } = await import('node:crypto');
    const good = q.get('u') === LOGINS.navidrome.username && q.get('t') === createHash('md5').update(LOGINS.navidrome.password + q.get('s')).digest('hex');
    const sub = (data) => json(res, 200, { 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.58.0 (abc)', openSubsonic: true, ...data } });
    if (!good) return json(res, 200, { 'subsonic-response': { status: 'failed', version: '1.16.1', type: 'navidrome', error: { code: 40, message: 'Wrong username or password' } } });
    if (m[1] === 'ping') return sub({});
    if (m[1] === 'getNowPlaying') return sub({ nowPlaying: { entry: [{ id: 'mf-1', title: 'Weird Fishes/Arpeggi', artist: 'Radiohead', album: 'In Rainbows', duration: 318, coverArt: 'al-inrainbows_0', suffix: 'flac', bitRate: 920, username: 'jake', playerName: 'Feishin', playerId: 3, minutesAgo: 2 }] } });
    if (m[1] === 'getAlbumList2') return sub({ albumList2: { album: ['In Rainbows|Radiohead|2007', 'Punisher|Phoebe Bridgers|2020', 'OK Computer|Radiohead|1997', 'Stranger in the Alps|Phoebe Bridgers|2017'].map((x, i) => { const [name, artist, year] = x.split('|'); return { id: `al-${i}`, name, artist, year: Number(year), coverArt: `al-${i}_0` }; }) } });
    if (m[1] === 'getCoverArt') return png(res, q.get('id'), true);
    return sub({});
  };
}

// Immich
const IMMICH_IDS = Array.from({ length: 8 }, (_, i) => `0b6a${i}c3e-1f2d-4a5b-8c9d-${String(i).padStart(12, '0')}`);
function immichHandler() {
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/server/version') return json(res, 200, { major: 2, minor: 4, patch: 1 });
    if (req.headers['x-api-key'] !== KEYS.immich) return json(res, 401, { message: 'Invalid API key' });
    if (p === '/api/server/statistics') return json(res, 200, { photos: 48213, videos: 1920, usage: 412e9, usagePhotos: 300e9, usageVideos: 112e9, usageByUser: [
      { userName: 'Tanner', photos: 30111, videos: 1200, usage: 260e9 }, { userName: 'Mom', photos: 18102, videos: 720, usage: 152e9 }] });
    if (p === '/api/server/storage') return json(res, 200, { diskUseRaw: 1.4e12, diskSizeRaw: 4e12, diskUsagePercentage: 35, diskAvailableRaw: 2.6e12 });
    if (p === '/api/queues') return json(res, 200, [
      { name: 'thumbnailGeneration', isPaused: false, statistics: { active: 2, waiting: 140, delayed: 0, failed: 0, completed: 0, paused: 0 } },
      { name: 'smartSearch', isPaused: false, statistics: { active: 0, waiting: 0, delayed: 0, failed: 3, completed: 0, paused: 0 } },
      { name: 'faceDetection', isPaused: false, statistics: { active: 0, waiting: 0, delayed: 0, failed: 0, completed: 0, paused: 0 } }]);
    if (p === '/api/search/metadata' && req.method === 'POST') return json(res, 200, { assets: { items: IMMICH_IDS.map((id, i) => ({ id, type: i === 2 ? 'VIDEO' : 'IMAGE', fileCreatedAt: new Date(Date.now() - i * 3600e3).toISOString() })) } });
    const th = /^\/api\/assets\/([0-9a-f-]+)\/thumbnail$/.exec(p);
    if (th) return png(res, th[1], true);
    return json(res, 404, {});
  };
}

// Pi-hole v6
function piholeHandler(state) {
  let blocking = true;
  let timer = null;
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/auth' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      state.piholeLogins += 1;
      if (b.password !== LOGINS.pihole.password) return json(res, 401, { session: { valid: false, sid: null }, error: { key: 'unauthorized' } });
      return json(res, 200, { session: { valid: true, totp: false, sid: 'ph-sid-1', csrf: 'x', validity: 1800 } });
    }
    if (req.headers['x-ftl-sid'] !== 'ph-sid-1') return json(res, 401, { error: { key: 'unauthorized', message: 'Unauthorized' } });
    if (p === '/api/info/version') return json(res, 200, { version: { core: { local: { version: 'v6.2.1' } }, web: { local: { version: 'v6.2' } }, ftl: { local: { version: 'v6.3' } } } });
    if (p === '/api/stats/summary') return json(res, 200, { queries: { total: 40210, blocked: 9120, percent_blocked: 22.68 }, clients: { active: 23, total: 31 }, gravity: { domains_being_blocked: 1203344 } });
    if (p === '/api/stats/top_domains') return json(res, 200, { domains: [{ domain: 'ads.example-tracker.com', count: 812 }, { domain: 'telemetry.tv-maker.com', count: 433 }] });
    if (p === '/api/dns/blocking' && req.method === 'GET') return json(res, 200, { blocking: blocking ? 'enabled' : 'disabled', timer });
    if (p === '/api/dns/blocking' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      blocking = b.blocking; timer = b.timer;
      state.blockingCalls.push(`pihole:${b.blocking}:${b.timer}`);
      return json(res, 200, { blocking: blocking ? 'enabled' : 'disabled', timer });
    }
    return json(res, 404, {});
  };
}

// AdGuard Home
function adguardHandler(state) {
  let on = true;
  let dur = 0;
  return async (req, res, url) => {
    const want = `Basic ${Buffer.from(`${LOGINS.adguard.username}:${LOGINS.adguard.password}`).toString('base64')}`;
    if (req.headers.authorization !== want) return json(res, 401, {});
    const p = url.pathname;
    if (p === '/control/status') return json(res, 200, { version: 'v0.107.62', protection_enabled: on, protection_disabled_duration: dur, running: true });
    if (p === '/control/stats') return json(res, 200, { num_dns_queries: 12000, num_blocked_filtering: 1500, avg_processing_time: 0.004, top_blocked_domains: [{ 'ads.example-tracker.com': 300 }, { 'beacon.shop.example': 120 }] });
    if (p === '/control/protection' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      on = b.enabled; dur = b.duration || 0;
      state.blockingCalls.push(`adguard:${b.enabled}:${b.duration || ''}`);
      return json(res, 200, {});
    }
    return json(res, 404, {});
  };
}

// Uptime Kuma's /metrics (API key as the basic-auth password)
function uptimeKumaHandler() {
  const lab = (id, name, type) => `monitor_id="${id}",monitor_name="${name}",monitor_type="${type}",monitor_url="https://x",monitor_hostname="null",monitor_port="null"`;
  const mons = [[1, 'Plex', 'http', 1, 42, 0.9998], [2, 'NAS', 'ping', 0, -1, 0.91], [3, 'Home Assistant', 'http', 1, 18, 1], [4, 'Backups', 'push', 2, -1, 0.5], [5, 'Media', 'group', 1, -1, 1]];
  return async (req, res, url) => {
    if (url.pathname !== '/metrics') return json(res, 404, {});
    if (req.headers.authorization !== `Basic ${Buffer.from(`:${KEYS.uptimekuma}`).toString('base64')}`) { res.writeHead(401); return res.end('Unauthorized'); }
    const lines = ['# HELP monitor_status Monitor Status (1 = UP, 0= DOWN, 2= PENDING, 3= MAINTENANCE)', '# TYPE monitor_status gauge', 'app_version{version="2.0.2",major="2",minor="0",patch="2"} 1'];
    for (const [id, name, type, st, ms, up] of mons) {
      lines.push(`monitor_status{${lab(id, name, type)}} ${st}`, `monitor_response_time{${lab(id, name, type)}} ${ms}`, `monitor_uptime_ratio{${lab(id, name, type)},window="1d"} ${up}`, `monitor_uptime_ratio{${lab(id, name, type)},window="30d"} 0.99`);
      if (name === 'Home Assistant') lines.push(`monitor_cert_days_remaining{${lab(id, name, type)}} 9`);
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' });
    res.end(lines.join('\n') + '\n');
  };
}

// Proxmox VE (served over HTTPS with a self-signed certificate when openssl is around, like a real one)
function proxmoxHandler(state) {
  const guests = [
    { type: 'qemu', vmid: 100, name: 'homeassistant', node: 'pve', status: 'running', cpu: 0.031, maxcpu: 2, mem: 3.1e9, maxmem: 4.29e9, uptime: 912000, template: 0 },
    { type: 'lxc', vmid: 110, name: 'signalbox', node: 'pve', status: 'running', cpu: 0.12, maxcpu: 4, mem: 1.2e9, maxmem: 8.59e9, uptime: 86400 },
    { type: 'lxc', vmid: 111, name: 'old-test', node: 'pve', status: 'stopped', cpu: 0, maxcpu: 1, mem: 0, maxmem: 1.07e9, uptime: 0 },
    { type: 'qemu', vmid: 9000, name: 'debian-template', node: 'pve', status: 'stopped', template: 1 },
  ];
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api2/json/access/ticket' && req.method === 'POST') {
      const f = new URLSearchParams(await body(req));
      if (f.get('username') !== PVE_LOGIN.user || f.get('password') !== PVE_LOGIN.password) return json(res, 401, { data: null });
      state.pveLogins++;
      return json(res, 200, { data: { username: PVE_LOGIN.user, ticket: 'PVE:root@pam:6750AB12::sig+/=', CSRFPreventionToken: '6750AB12:csrf' } });
    }
    const who = pveAuth(req, req.method === 'POST');
    if (!who) return json(res, 401, { data: null });
    const tp = /^\/api2\/json(\/nodes\/(\w+)(?:\/lxc\/(\d+))?)\/termproxy$/.exec(p);
    if (tp && req.method === 'POST') {
      if (tp[3] && !guests.some((g) => g.type === 'lxc' && String(g.vmid) === tp[3] && g.status === 'running')) return json(res, 500, { data: null });
      const ticket = `PVEVNC:${Math.random().toString(36).slice(2)}::x`;
      const port = 5900 + state.pveTickets.size;
      state.pveTickets.set(ticket, { user: who, path: tp[1], port });
      return json(res, 200, { data: { port: String(port), ticket, user: who, upid: 'UPID:pve:1:termproxy' } });
    }
    if (p === '/api2/json/version') return json(res, 200, { data: { version: '9.1.2', release: '9.1', repoid: 'abc' } });
    if (p === '/api2/json/cluster/resources') return json(res, 200, { data: [
      { type: 'node', node: 'pve', id: 'node/pve', status: 'online', cpu: 0.18, maxcpu: 16, mem: 41e9, maxmem: 64e9, disk: 30e9, maxdisk: 100e9, uptime: 1209600 },
      ...guests.map((g) => ({ ...g, id: `${g.type}/${g.vmid}` })),
      { type: 'storage', id: 'storage/pve/local', node: 'pve', storage: 'local' },
    ] });
    const act = /^\/api2\/json\/nodes\/(\w+)\/(qemu|lxc)\/(\d+)\/status\/(start|shutdown|reboot)$/.exec(p);
    if (act && req.method === 'POST') {
      state.proxmoxActions.push(`${act[2]}/${act[3]}/${act[4]}`);
      const g = guests.find((x) => String(x.vmid) === act[3]);
      if (g && act[4] === 'start') g.status = 'running';
      if (g && act[4] === 'shutdown') g.status = 'stopped';
      return json(res, 200, { data: `UPID:pve:000ABC:${act[4]}` });
    }
    return json(res, 404, { data: null });
  };
}

// Who a Proxmox request is from: an API token, or a signed-in user's cookie (plus CSRF token on changes)
function pveAuth(req, change) {
  if (req.headers.authorization === `PVEAPIToken=${KEYS.proxmox}`) return KEYS.proxmox.split('=')[0];
  if (String(req.headers.cookie || '') === 'PVEAuthCookie=PVE:root@pam:6750AB12::sig+/=' && (!change || req.headers.csrfpreventiontoken === '6750AB12:csrf')) return PVE_LOGIN.user;
  return null;
}

// Proxmox's terminal WebSocket: "user:ticket\n" first, then "OK", then a pretend shell that echoes
function proxmoxUpgrade(state) {
  return (req, socket, head) => {
    const url = new URL(req.url, 'http://mock');
    const m = /^\/api2\/json(\/nodes\/\w+(?:\/lxc\/\d+)?)\/vncwebsocket$/.exec(url.pathname);
    const who = pveAuth(req, false);
    const t = state.pveTickets.get(url.searchParams.get('vncticket') || '');
    if (!m || !who || !t || t.path !== m[1] || String(t.port) !== url.searchParams.get('port')) return ws.refuse(socket, 401, 'Unauthorized');
    if (req.headers['sec-websocket-protocol'] !== 'binary') return ws.refuse(socket, 400, 'Bad Request');
    const c = ws.accept(req, socket, head, 'binary');
    if (!c) return;
    let authed = false;
    let line = '';
    const prompt = t.path.includes('/lxc/') ? 'root@signalbox:~# ' : 'root@pve:~# ';
    const out = (text) => c.send(Buffer.from(text, 'utf8'));
    c.on('close', () => { if (authed) state.termOpen--; });
    c.on('message', (data) => {
      const msg = Buffer.isBuffer(data) ? data.toString('utf8') : data;
      if (!authed) {
        // Older Proxmox: termproxy can't check a ticket that belongs to a token, so it just hangs up
        if (msg !== `${t.user}:${url.searchParams.get('vncticket')}\n` || (t.user.includes('!') && !state.pveTokenTerminals)) return c.close(1000);
        authed = true;
        state.termOpen++;
        state.pveTickets.delete(url.searchParams.get('vncticket'));
        out(`OK\x1b[1;32mWelcome to the pretend ${t.path.includes('/lxc/') ? 'container' : 'node'}\x1b[0m\r\n${prompt}`);
        return;
      }
      if (msg === '2') return;
      const rs = /^1:(\d+):(\d+):$/.exec(msg);
      if (rs) { state.termSizes.push(`${rs[1]}x${rs[2]}`); return; }
      const inp = /^0:(\d+):([\s\S]*)$/.exec(msg);
      if (!inp || Buffer.byteLength(inp[2]) !== Number(inp[1])) return c.close(1002);
      for (const ch of inp[2]) {
        if (ch === '\r') {
          state.termLines.push(line);
          const reply = line === 'ls' ? '\x1b[1;34mdocker\x1b[0m  \x1b[1;34mmedia\x1b[0m  notes.txt\r\n' : line === 'clear' ? '\x1b[H\x1b[2J' : line ? `${line.split(' ')[0]}: pretend output\r\n` : '';
          line = '';
          out(`\r\n${reply}${prompt}`);
        } else if (ch === '\x7f') {
          if (line) { line = line.slice(0, -1); out('\b \b'); }
        } else if (ch >= ' ') { line += ch; out(ch); }
      }
    });
  };
}

// Docker Engine API, as a socket proxy passes it through
const CT = (n) => String(n).repeat(64).slice(0, 64);
function dockerContainers() {
  return [
    { Id: CT('a'), Names: ['/signalbox'], Image: 'ghcr.io/twaynick/signalbox:0.18.0', State: 'running', Status: 'Up 2 hours (healthy)', Labels: { 'com.docker.compose.project': 'media' } },
    { Id: CT('b'), Names: ['/sonarr'], Image: 'lscr.io/linuxserver/sonarr:latest', State: 'running', Status: 'Up 3 days (unhealthy)', Labels: {} },
    { Id: CT('c'), Names: ['/old-backup'], Image: 'restic/restic', State: 'exited', Status: 'Exited (0) 5 hours ago', Labels: {} },
  ];
}
function dockerHandler(state) {
  const list = dockerContainers();
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/version') return json(res, 200, { Version: '28.3.2', ApiVersion: '1.51' });
    if (p === '/containers/json') return json(res, 200, list);
    const m = /^\/containers\/([0-9a-f]+)\/(start|stop|restart)$/.exec(p);
    if (m && req.method === 'POST') {
      state.containerActions.push(`docker:${m[1].slice(0, 1)}:${m[2]}`);
      const c = list.find((x) => x.Id === m[1]);
      if (!c) return json(res, 404, { message: 'No such container' });
      if (m[2] === 'start' && c.State === 'running') { res.writeHead(304); return res.end(); }
      c.State = m[2] === 'stop' ? 'exited' : 'running';
      c.Status = m[2] === 'stop' ? 'Exited (0) 1 second ago' : 'Up 1 second';
      res.writeHead(204); return res.end();
    }
    return json(res, 404, { message: 'page not found' });
  };
}
function portainerHandler(state) {
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/system/status') return json(res, 200, { Version: '2.33.1', InstanceID: 'x' });
    if (req.headers['x-api-key'] !== KEYS.portainer) return json(res, 401, { message: 'Unauthorized' });
    if (p === '/api/endpoints') return json(res, 200, [{ Id: 2, Name: 'nas', Type: 1, Status: 1 }, { Id: 3, Name: 'k8s', Type: 5, Status: 1 }]);
    if (p === '/api/endpoints/2/docker/containers/json') return json(res, 200, [{ Id: CT('d'), Names: ['/immich_server'], Image: 'ghcr.io/immich-app/immich-server:release', State: 'running', Status: 'Up 6 days', Labels: {} }]);
    const m = /^\/api\/endpoints\/(\d+)\/docker\/containers\/([0-9a-f]+)\/(start|stop|restart)$/.exec(p);
    if (m && req.method === 'POST') { state.containerActions.push(`portainer${m[1]}:${m[2].slice(0, 1)}:${m[3]}`); res.writeHead(204); return res.end(); }
    return json(res, 404, {});
  };
}

// Home Assistant
function homeAssistantHandler(state) {
  const ents = {
    'light.kitchen': { state: 'on', attributes: { friendly_name: 'Kitchen', brightness: 191, supported_color_modes: ['brightness'] } },
    'light.porch': { state: 'off', attributes: { friendly_name: 'Porch', supported_color_modes: ['onoff'] } },
    'light.broken': { state: 'unavailable', attributes: { friendly_name: 'Broken bulb' } },
    'lock.front_door': { state: 'locked', attributes: { friendly_name: 'Front door' } },
    'cover.garage_door': { state: 'closed', attributes: { friendly_name: 'Garage door', device_class: 'garage' } },
    'cover.blinds': { state: 'open', attributes: { friendly_name: 'Blinds', device_class: 'blind' } },
    'climate.hallway': { state: 'heat', attributes: { friendly_name: 'Thermostat', hvac_action: 'heating', current_temperature: 68, temperature: 70, min_temp: 50, max_temp: 90, target_temp_step: 1 } },
    'camera.driveway': { state: 'idle', attributes: { friendly_name: 'Driveway' } },
    'sensor.junk': { state: '3', attributes: {} },
  };
  return async (req, res, url) => {
    if (req.headers.authorization !== `Bearer ${KEYS.homeassistant}`) return json(res, 401, { message: 'Unauthorized' });
    const p = url.pathname;
    if (p === '/api/config') return json(res, 200, { version: '2026.12.2', location_name: 'Home' });
    if (p === '/api/states') return json(res, 200, Object.entries(ents).map(([entity_id, e]) => ({ entity_id, ...e })));
    const cam = /^\/api\/camera_proxy\/(camera\.\w+)$/.exec(p);
    if (cam) return png(res, cam[1], true);
    const sv = /^\/api\/services\/(\w+)\/(\w+)$/.exec(p);
    if (sv && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      state.haCalls.push(`${sv[1]}.${sv[2]} ${JSON.stringify(b)}`);
      const ids = [].concat(b.entity_id);
      for (const id of ids) {
        const e = ents[id];
        if (!e) continue;
        if (sv[2] === 'toggle') e.state = e.state === 'on' ? 'off' : 'on';
        if (sv[2] === 'turn_off') e.state = 'off';
        if (sv[2] === 'turn_on') { e.state = 'on'; e.attributes.brightness = Math.round((b.brightness_pct / 100) * 255); }
        if (sv[2] === 'lock' || sv[2] === 'unlock') e.state = `${sv[2]}ed`;
        if (sv[2] === 'open_cover') e.state = 'open';
        if (sv[2] === 'close_cover') e.state = 'closed';
        if (sv[2] === 'set_temperature') e.attributes.temperature = b.temperature;
      }
      return json(res, 200, []);
    }
    return json(res, 404, { message: 'Not found' });
  };
}

// Paperless-ngx
function paperlessHandler() {
  const docs = [
    { id: 31, title: 'Electric bill December', added: new Date(Date.now() - 3600e3).toISOString(), correspondent: 1, tags: [1] },
    { id: 30, title: 'Car insurance renewal', added: new Date(Date.now() - 86400e3).toISOString(), correspondent: 2, tags: [1] },
    { id: 29, title: 'W-2 2025', added: new Date(Date.now() - 3 * 86400e3).toISOString(), correspondent: null, tags: [] },
  ];
  return async (req, res, url) => {
    if (req.headers.authorization !== `Token ${KEYS.paperless}`) return json(res, 401, { detail: 'Invalid token.' });
    const p = url.pathname;
    const send = (data) => { res.writeHead(200, { 'Content-Type': 'application/json', 'X-Version': '2.20.3', 'X-Api-Version': '9' }); res.end(JSON.stringify(data)); };
    if (p === '/api/statistics/') return send({ documents_total: 1342, documents_inbox: 2, inbox_tag: 1, inbox_tags: [1], document_file_type_counts: [{ mime_type: 'application/pdf', mime_type_count: 1300 }], character_count: 1, tag_count: 24, correspondent_count: 57 });
    if (p === '/api/documents/') {
      const inbox = url.searchParams.get('tags__id__in');
      return send({ count: 3, results: docs.filter((d) => !inbox || d.tags.includes(Number(inbox))) });
    }
    if (p === '/api/correspondents/') return send({ results: [{ id: 1, name: 'Power Co' }, { id: 2, name: 'Insurer' }] });
    const th = /^\/api\/documents\/(\d+)\/thumb\/$/.exec(p);
    if (th) return png(res, `doc${th[1]}`);
    return json(res, 404, {});
  };
}

// Speedtest Tracker 1.x
function speedtestHandler(state) {
  const results = [5, 4, 3, 2, 1].map((n, i) => ({ id: n, ping: 12.4 + i, download_bits: (900 - i * 40) * 1e6, upload_bits: (40 - i) * 1e6, download: ((900 - i * 40) * 1e6) / 8, upload: ((40 - i) * 1e6) / 8, status: 'completed', healthy: true, created_at: new Date(Date.now() - i * 3 * 3600e3).toISOString(), data: { isp: 'Fiber Co', server: { name: 'Example Net', location: 'Chicago, IL' } } }));
  return async (req, res, url) => {
    if (req.headers.authorization !== `Bearer ${KEYS.speedtest}`) return json(res, 401, { message: 'Unauthenticated.' });
    if (url.pathname === '/api/v1/results') return json(res, 200, { data: results, meta: { total: results.length } });
    if (url.pathname === '/api/v1/results/latest') return json(res, 200, { data: results[0] });
    if (url.pathname === '/api/v1/speedtests/run' && req.method === 'POST') { state.speedRuns += 1; return json(res, 201, { data: { message: 'ok' } }); }
    return json(res, 404, { message: 'Not found' });
  };
}

/** A throwaway self-signed certificate for the pretend Proxmox (made fresh for each run, never saved). */
function selfSigned() {
  try {
    const dir = mkdtempSync(join(tmpdir(), 'sb-pve-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=pve.lan', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
    return { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) };
  } catch { return null; }
}

// Stands in for discover.provider.plex.tv (the token owner's Plex watchlist)
function plexDiscoverHandler() {
  return (req, res, url) => {
    if (req.headers['x-plex-token'] !== KEYS.plex) return json(res, 401, {});
    if (url.pathname === '/library/sections/watchlist/all') {
      return json(res, 200, { MediaContainer: { size: 2, Metadata: [
        { ratingKey: '5d776b9ad5f1d2001f5e1a01', type: 'movie', title: 'Dune: Part Two', year: 2024, watchlistedAt: Math.floor(Date.now() / 1000) - 3600, Guid: [{ id: 'imdb://tt15239678' }, { id: 'tmdb://693134' }] },
        { ratingKey: '5d776b9ad5f1d2001f5e1a02', type: 'show', title: 'Severance', year: 2022, watchlistedAt: Math.floor(Date.now() / 1000) - 7200 },
      ] } });
    }
    if (url.pathname === '/library/metadata/5d776b9ad5f1d2001f5e1a02') return json(res, 200, { MediaContainer: { Metadata: [{ title: 'Severance', Guid: [{ id: 'tvdb://371980' }, { id: 'tmdb://95396' }] }] } });
    return json(res, 404, {});
  };
}

const BOOK = (id) => ({
  id, mediaType: 'book', addedAt: Date.now() - 86400000,
  media: {
    duration: 60,
    metadata: { title: { li_1: 'Project Hail Mary', li_2: 'Dungeon Crawler Carl', li_3: 'The Hobbit' }[id], authorName: { li_1: 'Andy Weir', li_2: 'Matt Dinniman', li_3: 'J.R.R. Tolkien' }[id], narratorName: 'Ray Porter', description: '<p>A lone astronaut must save the earth &amp; himself.</p>', publishedYear: '2021', genres: ['Science Fiction'] },
    audioFiles: [{ index: 1, ino: 'ino1', duration: 30, mimeType: 'audio/mpeg' }, { index: 2, ino: 'ino2', duration: 30, mimeType: 'audio/mpeg' }],
    chapters: [{ id: 0, start: 0, end: 15, title: 'Chapter 1' }, { id: 1, start: 15, end: 30, title: 'Chapter 2' }, { id: 2, start: 30, end: 45, title: 'Chapter 3' }, { id: 3, start: 45, end: 60, title: 'Chapter 4' }],
  },
});

function sendRange(req, res, path, type) {
  const size = statSync(path).size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : size - Number(m[2]);
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
    return createReadStream(path, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  createReadStream(path).pipe(res);
}

function absHandler(state, media) {
  return (req, res, url) => {
    if (url.pathname === '/status') return json(res, 200, { serverVersion: '2.17.5', isInit: true });
    if (req.headers.authorization !== `Bearer ${KEYS.audiobookshelf}`) return json(res, 401, {});
    const cover = /^\/api\/items\/([\w-]+)\/cover$/.exec(url.pathname);
    if (cover) return png(res, cover[1], true);
    if (url.pathname === '/api/me') return json(res, 200, { username: 'tanner', mediaProgress: [{ libraryItemId: 'li_1', progress: 0.42 }, { libraryItemId: 'li_2', progress: 0.08 }] });
    if (url.pathname === '/api/libraries') return json(res, 200, { libraries: [{ id: 'lib_books', name: 'Audiobooks', mediaType: 'book' }] });
    const item = (id, title, author, narrator, duration, ago) => ({ id, addedAt: Date.now() - ago * DAY, media: { duration, metadata: { title, authorName: author, narratorName: narrator } } });
    if (url.pathname === '/api/me/items-in-progress') return json(res, 200, { libraryItems: [item('li_1', 'Project Hail Mary', 'Andy Weir', 'Ray Porter', 58000, 30), item('li_2', 'Dungeon Crawler Carl', 'Matt Dinniman', 'Jeff Hays', 49000, 12)] });
    const one = /^\/api\/items\/(li_\d)$/.exec(url.pathname);
    if (one) return json(res, 200, BOOK(one[1]));
    const f = /^\/api\/items\/(li_\d)\/file\/(ino[12])$/.exec(url.pathname);
    if (f && media) return sendRange(req, res, join(media.books, f[2] === 'ino1' ? 'part1.mp3' : 'part2.mp3'), 'audio/mpeg');
    if (url.pathname === '/api/libraries/lib_books/search') return json(res, 200, { book: ['li_1', 'li_2', 'li_3'].map(BOOK).filter((b) => b.media.metadata.title.toLowerCase().includes((url.searchParams.get('q') || '').toLowerCase())).map((libraryItem) => ({ libraryItem })) });
    if (url.pathname === '/api/libraries/lib_books/items') return json(res, 200, { total: 3, results: [item('li_3', 'The Hobbit', 'J.R.R. Tolkien', 'Andy Serkis', 37000, 1), item('li_2', 'Dungeon Crawler Carl', 'Matt Dinniman', 'Jeff Hays', 49000, 12), item('li_1', 'Project Hail Mary', 'Andy Weir', 'Ray Porter', 58000, 30)] });
    return json(res, 404, {});
  };
}

/** Starts every pretend service. Returns their URLs, the shared state, and a stop() function. */
export async function startMocks({ media = null, hostile = false, art = false } = {}) {
  const state = makeState({ hostile });
  if (art) addArt(state);
  const handlers = {
    radarr: arrHandler(state, 'movie'), sonarr: arrHandler(state, 'show'), sabnzbd: sabHandler(state), qbittorrent: qbHandler(state),
    jellyfin: jfHandler(state), plex: plexHandler(state), audiobookshelf: absHandler(state, media),
    seerr: seerrHandler(state), pulsarr: pulsarrHandler(state), plexDiscover: plexDiscoverHandler(state),
    prowlarr: prowlarrHandler(state), bazarr: bazarrHandler(state), emby: embyHandler(state), tautulli: tautulliHandler(state),
    transmission: transmissionHandler(state), deluge: delugeHandler(state), nzbget: nzbgetHandler(state), lidarr: lidarrHandler(state), navidrome: navidromeHandler(state),
    immich: immichHandler(state), pihole: piholeHandler(state), adguard: adguardHandler(state), uptimekuma: uptimeKumaHandler(state), proxmox: proxmoxHandler(state),
    docker: dockerHandler(state), portainer: portainerHandler(state), homeassistant: homeAssistantHandler(state), paperless: paperlessHandler(state), speedtest: speedtestHandler(state),
    // Stands in for the dashboard-icons site: a square PNG for every name, except "missing"
    logos: (req, res, url) => (/^\/(?!missing)[a-z]+\.png$/.test(url.pathname) ? png(res, url.pathname, true) : json(res, 404, {})),
  };
  const servers = {};
  const urls = {};
  const tlsCert = selfSigned();
  for (const [name, h] of Object.entries(handlers)) {
    const handle = (req, res) => {
      const url = new URL(req.url, 'http://mock');
      Promise.resolve(h(req, res, url)).catch((e) => json(res, 500, { error: e.message }));
    };
    const secure = name === 'proxmox' && tlsCert;
    const s = secure ? https.createServer(tlsCert, handle) : http.createServer(handle);
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    if (name === 'proxmox') s.on('upgrade', proxmoxUpgrade(state));
    servers[name] = s;
    urls[name] = `${secure ? 'https' : 'http'}://127.0.0.1:${s.address().port}`;
  }
  return { state, urls, stop: () => Promise.all(Object.values(servers).map((s) => new Promise((r) => s.close(r)))) };
}
