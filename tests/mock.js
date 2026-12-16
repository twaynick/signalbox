// Pretend Radarr, Sonarr, SABnzbd, qBittorrent, Jellyfin, Plex and Audiobookshelf for the tests.
// Each runs on its own port and answers just enough of the real API for SignalBox.

import http from 'node:http';
import { deflateSync, crc32 } from 'node:zlib';
import { createReadStream, statSync } from 'node:fs';
import { join } from 'node:path';
import { MOVIE_FILES, EPISODE_FILES, SEV_FILES } from './media.js';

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

export const KEYS = { radarr: 'radarr-key', sonarr: 'sonarr-key', sabnzbd: 'sab-key', jellyfin: 'jf-key', plex: 'plex-token', audiobookshelf: 'abs-token' };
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

function jfHandler() {
  return (req, res, url) => {
    if (req.headers['x-emby-token'] !== KEYS.jellyfin) return json(res, 401, {});
    const im = /^\/Items\/([a-f0-9]{32})\/Images\/Primary$/.exec(url.pathname);
    if (im) return png(res, im[1]);
    if (url.pathname === '/System/Info') return json(res, 200, { Version: '10.10.3', ServerName: 'mock' });
    if (url.pathname === '/Sessions') {
      return json(res, 200, [{ Id: 's1', UserName: 'mom', DeviceName: 'Living Room Roku', PlayState: { PositionTicks: 26e9 * 10, IsPaused: false, PlayMethod: 'DirectPlay' }, NowPlayingItem: { Type: 'Movie', Name: 'Paddington in Peru', ProductionYear: 2024, Id: 'c'.repeat(32), RunTimeTicks: 106 * 60e7, MediaStreams: [{ Type: 'Video', Height: 1080 }] } }]);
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
      return json(res, 200, { MediaContainer: { Metadata: [{ type: 'episode', grandparentTitle: 'Severance', grandparentThumb: '/library/metadata/55/thumb', parentIndex: 2, index: 3, title: 'Who Is Alive?', sessionKey: '7', viewOffset: 900000, duration: 2900000, User: { title: 'tanner' }, Player: { title: 'Bedroom TV', state: 'playing' }, Media: [{ videoResolution: '4k' }], TranscodeSession: { videoDecision: 'transcode' } }] } });
    }
    if (url.pathname === '/photo/:/transcode') return png(res, url.searchParams.get('url'));
    if (url.pathname === '/library/recentlyAdded') return json(res, 200, { MediaContainer: { Metadata: [] } });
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
    // Stands in for the dashboard-icons site: a square PNG for every name, except "missing"
    logos: (req, res, url) => (/^\/(?!missing)[a-z]+\.png$/.test(url.pathname) ? png(res, url.pathname, true) : json(res, 404, {})),
  };
  const servers = {};
  const urls = {};
  for (const [name, h] of Object.entries(handlers)) {
    const s = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://mock');
      Promise.resolve(h(req, res, url)).catch((e) => json(res, 500, { error: e.message }));
    });
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    servers[name] = s;
    urls[name] = `http://127.0.0.1:${s.address().port}`;
  }
  return { state, urls, stop: () => Promise.all(Object.values(servers).map((s) => new Promise((r) => s.close(r)))) };
}
