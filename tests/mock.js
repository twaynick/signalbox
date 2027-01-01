// Pretend versions of every service SignalBox connects to (Radarr, Sonarr, download clients, media servers, request apps, Lidarr, Navidrome)
// and Plex's watchlist service for the tests.
// Each runs on its own port and answers just enough of the real API for SignalBox.

import http from 'node:http';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { deflateSync, crc32 } from 'node:zlib';
import { createReadStream, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MOVIE_FILES, EPISODE_FILES, SEV_FILES } from './media.js';
import { pretendScreen, REAL } from './mock-vnc.js';
import * as ws from '../src/ws.js';
import { handlers2, makeState2, minecraftServer, SECURE2 } from './mock2.js';
import { immichHandler } from './mock-immich.js';
import { makeEpub, makeCbz, PDF } from './books.js';

export const PVE_LOGIN = { user: 'root@pam', password: 'pve-root-pass' };

// A small two-tone poster so artwork shows up in screenshots (and doesn't 404)
export function posterPng(seed, w = 60, h = 90) {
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
// A comic page, big enough to look like one in screenshots
const bigPage = new Map();
function bigPng(res, seed) {
  if (!bigPage.has(seed)) bigPage.set(seed, posterPng(seed, 600, 920));
  res.writeHead(200, { 'Content-Type': 'image/png' });
  res.end(bigPage.get(seed));
}
function png(res, seed, square = false) {
  res.writeHead(200, { 'Content-Type': 'image/png' });
  res.end(posterPng(seed, 60, square ? 60 : 90));
}

export const KEYS = { trailarr: 'trailarr-api-key', radarr: 'radarr-key', sonarr: 'sonarr-key', sabnzbd: 'sab-key', jellyfin: 'jf-key', plex: 'plex-token', audiobookshelf: 'abs-token', seerr: 'seerr-key', pulsarr: 'pulsarr-key', prowlarr: 'prowlarr-key', bazarr: 'bazarr-key', emby: 'emby-key', tautulli: 'tautulli-key', lidarr: 'lidarr-key', immich: 'immich-key', uptimekuma: 'uk_kuma-key', proxmox: 'root@pam!signalbox=0f4a3c1e-7d2b-4b8e-9a51-2c6d8e9f0a1b', portainer: 'ptr_portainer-key', homeassistant: 'ha-long-lived-token', paperless: 'paperless-token', speedtest: 'speedtest-token', syncthing: 'st-api-key', tdarr: 'tapi_tdarr-key', gluetun: 'gluetunApiKey22chars0x', kavita: 'kavita-api-key', komga: 'komga-api-key', bookorbit: 'bok_bookorbit-key', unifi: 'unifi-integration-key', unraid: 'unraid-api-key', truenas: '1-truenasApiKeyAbc', tailscale: 'tskey-client-kXYZ123CNTRL-secretpart', ntfy: 'tk_ntfyaccesstoken123', mealie: 'mealie-api-token', authentik: 'ak-api-token' };
export const LOGINS = { transmission: { username: 'tr', password: 'tr-pass' }, deluge: { username: '', password: 'deluge-pass' }, nzbget: { username: 'nzbget', password: 'tegbzn6789' }, navidrome: { username: 'tanner', password: 'nd-pass' }, pihole: { username: '', password: 'pihole-app-pass' }, adguard: { username: 'admin', password: 'adguard-pass' }, glances: { username: '', password: '' }, beszel: { username: 'tanner@example.com', password: 'beszel-pass' }, nextcloud: { username: 'admin', password: 'nc-app-pass-12345' }, npm: { username: 'admin@example.com', password: 'npm-password' }, gatus: { username: 'gatus', password: 'gatus-password' }, grimmory: { username: 'tanner', password: 'grimmory-pass' }, frigate: { username: 'tanner', password: 'frigate-pass' }, calibreweb: { username: 'tanner', password: 'cw-pass' }, synology: { username: 'signalbox', password: 'syno-pass' }, rtorrent: { username: 'rt', password: 'rt-pass' }, dockge: { username: 'admin', password: 'dockge-pass' }, komodo: { username: 'K-komodokey', password: 'S-komodosecret' }, freshrss: { username: 'tanner', password: 'fresh-api-pass' } };
export const QB = { username: 'admin', password: 'qb-pass' };

const DAY = 86400000;
const HOUR = 3600000;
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
    pveMade: [], // { kind: 'lxc' | 'qemu' | 'clone' | 'config' | 'download', node, params } for New container / New VM
    pveDeny: false, // act like an API token without VM.Allocate
    pveNoFeatures: false, // act like an older Proxmox that only lets root@pam set container features
    pveFailTask: false, // the next create task fails, like a full disk
    pveDid: [], pveSnaps: {}, pveCfg: {}, pveSlow: null, // looking after one machine
    pveBackups: [
      { volid: 'local:backup/vzdump-lxc-110-2026_12_28-02_00_01.tar.zst', vmid: 110, ctime: Math.floor(Date.now() / 1000) - 86400, size: 2.0e9, notes: 'signalbox' },
      { volid: 'local:backup/vzdump-lxc-110-2026_12_21-02_00_01.tar.zst', vmid: 110, ctime: Math.floor(Date.now() / 1000) - 8 * 86400, size: 1.9e9, protected: 1 },
    ],
    pveTokenTerminals: true, // set false to act like a Proxmox that refuses API tokens for terminals
    pveLogins: 0,
    pveTickets: new Map(), // vncticket -> { user, path, port }
    termLines: [], // what was typed, line by line
    termSizes: [],
    termOpen: 0,
    containerActions: [],
    haCalls: [],
    speedRuns: 0,
    syncScans: 0,
    npmLogins: 0,
    kavitaLogins: 0,
    reads: [],
    frigateLogins: 0,
    synoLogins: 0,
    synoQueryStrings: [],
    rtPauses: [],
    rtPaused: false,
    dockgeLogins: 0,
    dockgePongs: 0,
    stackActions: [],
    freshrssLogins: 0,
    ntfySent: [],
    tailscaleTokens: 0,
    unraidQueries: [],
    truenasCalls: [],
    beszelLogins: 0,
    movies: [
      { id: 1, tmdbId: 974576, title: 'Conclave', year: 2024, hasFile: false, isAvailable: true, monitored: true, runtime: 120 },
      { id: 2, tmdbId: 516729, certification: 'PG', title: 'Paddington in Peru', year: 2024, path: '/data/movies/Paddington in Peru (2024)', youTubeTrailerId: 'NTvudSGfHRI', hasFile: true, isAvailable: true, monitored: true, runtime: 106, overview: 'Paddington travels to Peru to visit his beloved Aunt Lucy.', genres: ['Family', 'Comedy'], keywords: ['bear', 'based on children\'s book', 'jungle'], movieFile: file(201, MOVIE_FILES[2], { videoCodec: 'x264', audioCodec: 'AAC' }) },
      { id: 3, tmdbId: 426063, title: 'Nosferatu', year: 2024, hasFile: false, isAvailable: true, monitored: true, runtime: 132 },
      { id: 5, tmdbId: 105, collection: { title: 'Back to the Future Collection', tmdbId: 264 }, certification: 'PG', title: 'Back to the Future', year: 1985, hasFile: true, isAvailable: true, monitored: true, runtime: 116, overview: 'Marty McFly is accidentally sent thirty years into the past.', genres: ['Adventure', 'Comedy'], movieFile: file(205, MOVIE_FILES[5], { videoCodec: 'XviD', audioCodec: 'MP3', resolution: '720x400' }, 'DVD', 7.0e8) },
      { id: 6, tmdbId: 402431, certification: 'PG', title: 'Wicked', year: 2024, hasFile: true, isAvailable: true, monitored: true, runtime: 160, overview: 'Elphaba and Glinda meet at Shiz University.', genres: ['Fantasy', 'Musical'], movieFile: file(206, MOVIE_FILES[6], { videoCodec: 'h264', audioCodec: 'EAC3', audioLanguages: 'English / Spanish' }) },
      ...(hostile ? [
        { id: 7, tmdbId: 999007, title: 'Outside', year: 2020, hasFile: true, isAvailable: true, monitored: true, runtime: 90, movieFile: file(207, MOVIE_FILES[7], { videoCodec: 'x264', audioCodec: 'AAC' }) },
        { id: 8, tmdbId: 999008, title: 'Linked', year: 2020, hasFile: true, isAvailable: true, monitored: true, runtime: 90, movieFile: file(208, MOVIE_FILES[8], { videoCodec: 'x264', audioCodec: 'AAC' }) },
      ] : []),
      { id: 4, tmdbId: 900001, title: 'Starfall Harbor', year: 2027, hasFile: false, isAvailable: false, monitored: true, runtime: 0, digitalRelease: iso(now + 78 * DAY), inCinemas: iso(now + 20 * DAY) },
    ],
    // Radarr's collections: every movie in them, in the library or not
    collections: [
      { id: 1, tmdbId: 264, title: 'Back to the Future Collection', overview: 'Marty McFly and Doc Brown travel through time.', images: [], movies: [
        { tmdbId: 196, title: 'Back to the Future Part III', year: 1990, runtime: 118, images: [], isExisting: false },
        { tmdbId: 105, title: 'Back to the Future', year: 1985, runtime: 116, images: [], isExisting: true },
        { tmdbId: 165, title: 'Back to the Future Part II', year: 1989, runtime: 108, images: [], isExisting: false },
        { tmdbId: 999105, title: 'A short nobody wanted', year: 1991, runtime: 5, images: [], isExcluded: true },
      ] },
    ],
    // Not in Radarr yet: only found by search
    movieCatalog: [
      { tmdbId: 693134, certification: 'PG-13', title: 'Dune: Part Two', year: 2024, runtime: 166, overview: 'Paul Atreides unites with the Fremen.', youTubeTrailerId: 'Way9Dexny3w' },
      { tmdbId: 1184918, certification: 'PG', title: 'The Wild Robot', year: 2024, runtime: 102, overview: 'A robot shipwrecked on an island learns to adapt.' },
      { tmdbId: 1064213, certification: 'R', title: 'Anora', year: 2024, runtime: 139, overview: 'A young woman from Brooklyn meets the son of an oligarch.' },
    ],
    series: [
      { id: 10, tvdbId: 422598, tmdbId: 136316, certification: 'TV-MA', title: 'The Bear', titleSlug: 'the-bear', year: 2022, path: '/data/tv/The Bear', network: 'FX', monitored: true, overview: 'A young chef returns home to run his family\'s sandwich shop.', statistics: { episodeFileCount: 3, episodeCount: 8, totalEpisodeCount: 38, lastAired: iso(now - 3 * DAY) }, seasons: [{ seasonNumber: 4, statistics: { episodeFileCount: 3 } }], nextAiring: null },
      { id: 11, tvdbId: 371980, certification: 'TV-MA', title: 'Severance', year: 2022, network: 'Apple TV+', monitored: true, overview: 'Mark leads a team of office workers whose memories have been surgically divided.', statistics: { episodeFileCount: 19, episodeCount: 19, totalEpisodeCount: 19, lastAired: iso(now - 30 * DAY) }, seasons: [{ seasonNumber: 2, statistics: { episodeFileCount: 4 } }], nextAiring: iso(now + 40 * DAY) },
    ],
    seriesCatalog: [
      { tvdbId: 403245, tmdbId: 136315, title: 'Shrinking', year: 2023, network: 'Apple TV+', overview: 'A grieving therapist starts telling his clients exactly what he thinks.' },
      { tvdbId: 397424, title: 'Only Murders in the Building', year: 2021, network: 'Hulu', overview: 'Three strangers share an obsession with true crime.' },
      { tvdbId: 450001, title: 'Pluribus', year: 2025, network: 'Apple TV+', overview: 'The most miserable person on Earth must save the world from happiness.' },
    ],
    // Newest first, as Radarr and Sonarr keep it. Paddington only got a better copy: the old file was swapped for it.
    movieHistory: [
      { id: 53, movieId: 2, eventType: 'downloadFolderImported', date: iso(now - HOUR), data: {} },
      { id: 52, movieId: 2, eventType: 'movieFileDeleted', date: iso(now - HOUR - 5000), data: { reason: 'Upgrade' } },
      { id: 51, movieId: 6, eventType: 'downloadFolderImported', date: iso(now - 2 * HOUR), data: {} },
      { id: 50, movieId: 1, eventType: 'grabbed', date: iso(now - 3 * HOUR), data: {} },
    ],
    seriesHistory: [
      { id: 61, seriesId: 10, episodeId: 303, eventType: 'downloadFolderImported', date: iso(now - 2 * DAY), data: {} },
      { id: 60, seriesId: 10, episodeId: 302, eventType: 'downloadFolderImported', date: iso(now - 9 * DAY), data: {} },
    ],
    movieQueue: [
      { id: 901, downloadId: 'SABnzbd_nzo_1', movieId: 1, title: 'Conclave.2024.1080p.WEB-DL', size: 8e9, sizeleft: 2.88e9, timeleft: '00:06:10', status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok', downloadClient: 'SABnzbd', protocol: 'usenet' },
    ],
    seriesQueue: [
      { id: 902, seriesId: 999, title: 'Other.Show.S01.1080p.WEB', size: 9e9, sizeleft: 0, timeleft: '00:00:00', status: 'completed', trackedDownloadState: 'importing', trackedDownloadStatus: 'ok', downloadClient: 'SABnzbd', protocol: 'usenet', episode: { seasonNumber: 1, episodeNumber: 1 } },
      { id: 903, seriesId: 10, title: 'The.Bear.S04E04.1080p', size: 2e9, sizeleft: 1.1e9, timeleft: '00:04:30', status: 'downloading', trackedDownloadState: 'downloading', trackedDownloadStatus: 'ok', downloadClient: 'qBittorrent', protocol: 'torrent', episode: { seasonNumber: 4, episodeNumber: 4 } },
    ],
    episodes: [
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: 300 + n, seriesId: 10, seasonNumber: 4, episodeNumber: n, title: ['Groundhog Day', 'Worms', 'Scallops', 'Soubise', 'Replicants', 'Sophie', 'Bears', 'Green'][n - 1], hasFile: n <= 3, episodeFileId: n <= 3 ? 3000 + n : 0, runtime: 32, airDateUtc: iso(now - (10 - n) * DAY), overview: `Episode ${n} of the fourth season.` })),
      ...[1, 2, 3, 4].map((n) => ({ id: 400 + n, seriesId: 11, seasonNumber: 2, episodeNumber: n, title: ['Hello, Ms. Cobel', 'Goodbye, Mrs. Selvig', 'Who Is Alive?', 'Woe\'s Hollow'][n - 1], hasFile: true, episodeFileId: 4000 + n, runtime: 50, airDateUtc: iso(now - (60 - n * 7) * DAY), overview: 'Lumon has a new hire.' })),
    ],
    episodeFiles: [
      ...[1, 2, 3].map((n) => ({ ...file(3000 + n, EPISODE_FILES(n), { videoCodec: 'h264', audioCodec: 'AAC' }), seriesId: 10 })),
      ...[1, 2, 3, 4].map((n) => ({ ...file(4000 + n, SEV_FILES(n), { videoCodec: 'x264', audioCodec: 'AAC' }), seriesId: 11 })),
    ],
    tautulliHistory: null,
    watch: { accounts: [{ id: 0, name: '' }, { id: 1, name: 'tannerplex' }, { id: 5550002, name: 'momflix' }], history: [], plexMom: [], plexTvPins: new Map(), plex: [], jellyfin: [], writes: [] },
    sabPaused: false, sabHeld: new Set(), sabGone: new Set(), sabTop: null, qbGone: new Set(), qbQueueing: true, nzbGone: new Set(), rtGone: new Set(), dlActs: [], autoRedownload: true,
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
    seerrTitles: { 'movie:1184918': { title: 'The Wild Robot', releaseDate: '2024-09-12', posterPath: '/wild.jpg' }, 'movie:426063': { title: 'Nosferatu', releaseDate: '2024-12-25', posterPath: '/nosf.jpg' }, 'tv:136315': { name: 'Shrinking', firstAirDate: '2023-01-27', posterPath: '/shrink.jpg', externalIds: { tvdbId: 403245 }, credits: { cast: [{ id: 9001, name: 'Ada Brooks', character: 'Dana', profilePath: '/mock-person-0.jpg' }] }, relatedVideos: [{ site: 'YouTube', key: 'teaserShrnk1', type: 'Teaser', name: 'Teaser' }, { site: 'YouTube', key: 'trailShrnk22', type: 'Trailer', name: 'Official Trailer' }] }, 'tv:136316': { keywords: [{ id: 1, name: 'chicago, illinois' }, { id: 2, name: 'chef' }, { id: 3, name: 'christmas' }], name: 'The Bear', firstAirDate: '2022-06-23', posterPath: '/bear.jpg', relatedVideos: [{ site: 'YouTube', key: 'bearTrailer1', type: 'Trailer', name: 'Season 4 Trailer' }] } },
    seerrDecisions: [], seerrIssues: [], manualFiles: {}, manualChecks: [], manualHistory: [], manualCommands: new Map(), manualDelay: 50, manualFails: new Set(),
    // Ada Brooks from the mock cast lists, as Seerr knows her
    seerrPeople: { 9001: {
      id: 9001, name: 'Ada Brooks', birthday: '1984-05-02', placeOfBirth: 'Leeds, England', profilePath: '/mock-person-0.jpg',
      biography: 'Ada Brooks started out in a touring theatre company before her first film role in 2006. She has since moved between big adventures and small dramas, and won over critics as the ship\'s captain in Conclave.\n\nShe lives in Yorkshire and restores old radios.',
      cast: [
        { id: 516729, mediaType: 'movie', title: 'Paddington in Peru', releaseDate: '2024-11-08', character: 'Captain Reyes', voteCount: 900, popularity: 30, posterPath: '/pad.jpg' },
        { id: 105, mediaType: 'movie', title: 'Back to the Future', releaseDate: '1985-07-03', character: 'Diner Waitress', voteCount: 19000, popularity: 60, posterPath: '/bttf.jpg' },
        { id: 974576, mediaType: 'movie', title: 'Conclave', releaseDate: '2024-10-25', character: 'Sister Agnes', voteCount: 2500, popularity: 20, posterPath: '/con.jpg' },
        { id: 693134, mediaType: 'movie', title: 'Dune: Part Two', releaseDate: '2024-02-27', character: 'Fremen Guard', voteCount: 6000, popularity: 90, posterPath: '/dune.jpg' },
        { id: 1184918, mediaType: 'movie', title: 'The Wild Robot', releaseDate: '2024-09-12', character: 'Roz (voice)', voteCount: 4000, popularity: 80, posterPath: '/wild.jpg' },
        { id: 1184918, mediaType: 'movie', title: 'The Wild Robot', releaseDate: '2024-09-12', character: 'Rummage (voice)', voteCount: 4000, popularity: 80, posterPath: '/wild.jpg' },
        { id: 136316, mediaType: 'tv', name: 'The Bear', firstAirDate: '2022-06-23', character: 'Health Inspector', episodeCount: 3, voteCount: 900, popularity: 50, posterPath: '/bear.jpg' },
        { id: 95396, mediaType: 'tv', name: 'Severance', firstAirDate: '2022-02-17', character: 'Ms. Doyle', episodeCount: 10, voteCount: 2000, popularity: 70, posterPath: '/sev.jpg' },
        { id: 136315, mediaType: 'tv', name: 'Shrinking', firstAirDate: '2023-01-26', character: 'Dana', episodeCount: 1, voteCount: 500, popularity: 40, posterPath: '/shr.jpg' },
        { id: 777, mediaType: 'tv', name: 'The Late Chat', firstAirDate: '2015-01-01', character: 'Self - Guest', episodeCount: 4, voteCount: 300, popularity: 90, posterPath: '/chat.jpg', genreIds: [10767] },
      ],
    } },
    // …and as Wikidata does: well-known titles only
    wikidata: { 9001: { name: 'Ada Brooks', about: 'English actress', born: '1984-05-02T00:00:00Z', works: [{ movie: 693134, known: 60 }, { show: 403245, known: 40 }, { movie: 1064213, known: 30 }, { show: 422598, known: 20 }, { movie: 424242, known: 2 }] } },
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

const lookupMovie = (m) => ({ ...m, images: m.images || [], id: m.id || 0, overview: m.overview || '' });
const lookupShow = (s) => ({ ...s, images: s.images || [], id: s.id || 0, seasons: [{ seasonNumber: 1 }, { seasonNumber: 2 }], overview: s.overview || '' });

/** Jellyfin and Emby: a message to an app, or asking it to stop. They answer 204 whether the app listens or not. */
function stopOn(state, server, req, res, url) {
  const [, id, what] = /\/Sessions\/(\w+)\/(Message|Playing\/Stop)$/.exec(url.pathname);
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    state.stops.push(what === 'Message' ? { server, id, text: url.searchParams.get('Text') || JSON.parse(raw).Text } : { server, id, stop: true });
    if (what !== 'Message' && !state.stopIgnored) state.stopped.push(id);
    res.writeHead(204).end();
  });
}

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
  // Some to browse by category
  const about = { 'Paper Lanterns': [['Family', 'Comedy'], ['christmas', 'santa claus']], 'Night Shift': [['Horror', 'Thriller'], ['halloween', 'vampire']], 'North Star': [['Comedy', 'Romance'], ['christmas eve']],
    Orbit: [['Science Fiction', 'Drama'], ['astronaut', 'time travel']], 'Red Canyon': [['Western', 'Action'], ['heist', 'based on true story']], 'Last Light': [['Animation', 'Family'], ['christmas']], Saltwater: [['Drama', 'Romance'], ['coming of age']],
    'The Quiet Hour': [['Documentary'], []], 'Glass Garden': [['Fantasy', 'Family'], ['christmas']] };
  for (const m of state.movies) if (m.id >= 50 && about[m.title]) [m.genres, m.keywords] = about[m.title];
  // A series with four movies here and one that isn't
  for (const m of state.movies) if (m.id >= 50 && m.id < 54) m.collection = { title: 'Harbor Lights Collection', tmdbId: 7001 };
  state.collections.push({ id: 2, tmdbId: 7001, title: 'Harbor Lights Collection', overview: 'A lighthouse keeper, a radio signal and the town that never quite sleeps.', images: pics('collection-7001'), movies: [
    ...state.movies.filter((m) => m.collection && m.collection.tmdbId === 7001).map((m) => ({ tmdbId: m.tmdbId, title: m.title, year: m.year, runtime: m.runtime, images: [], isExisting: true })),
    { tmdbId: 800900, title: 'The Last Lighthouse', year: 2027, runtime: 0, images: [], isExisting: false },
  ] });
  for (const c of state.collections) for (const m of c.movies) m.images = pics(`movie-${m.tmdbId}`);
  for (const m of state.movies) m.images = pics(`movie-${m.id}`);
  for (const m of state.movieCatalog) m.images = pics(`movie-${m.tmdbId}`);
  for (const s of state.seriesCatalog) s.images = pics(`show-${s.tvdbId}`);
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
    if (p === '/rootfolder') return json(res, 200, [{ path: kind === 'movie' ? '/data/movies' : '/data/tv', freeSpace: (state.disk && state.disk.free) ?? 2.4e12 }]);
    // Every mount the app can see, like the real thing (Docker adds /config, /etc/hosts and so on)
    if (p === '/diskspace') return json(res, 200, [
      { path: '/', label: '', freeSpace: 40e9, totalSpace: 64e9 },
      { path: '/config', label: '', freeSpace: 40e9, totalSpace: 64e9 },
      { path: '/data', label: '', freeSpace: (state.disk && state.disk.free) ?? 2.4e12, totalSpace: (state.disk && state.disk.total) ?? 8e12 },
    ]);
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
    if (p === '/health') return json(res, 200, (state.arrHealth && state.arrHealth[kind]) || []);
    if (p === '/history' && q.get('downloadId')) return json(res, 200, { records: state.manualHistory.filter((r) => r.downloadId === q.get('downloadId') && q.get('eventType') === '3') });
    // Manual Import: the files in a finished download, the same files with another title, and the import itself
    if (p === '/manualimport' && req.method === 'GET') return setTimeout(() => (state.manualDown ? json(res, 500, { message: 'Access to the path is denied.' }) : json(res, 200, state.manualFiles[q.get('downloadId')] || [])), state.manualDelay);
    if (p === '/manualimport' && req.method === 'POST') {
      const list = JSON.parse(await body(req));
      state.manualChecks.push(...list);
      return json(res, 200, list.map((x) => ({ ...x, quality: x.quality, languages: [{ id: 1, name: 'English' }], rejections: x.movieId === 6 || (x.episodeIds || []).includes(303) ? [{ reason: 'Not an upgrade for existing file', type: 'permanent' }] : [] })));
    }
    const cmd = /^\/command\/(\d+)$/.exec(p);
    if (cmd && req.method === 'GET') { const c = state.manualCommands.get(Number(cmd[1])); return c ? json(res, 200, { id: Number(cmd[1]), status: Date.now() < c.until ? 'started' : 'completed' }) : json(res, 404, { message: 'NotFound' }); }
    if (p === '/command' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      state.commands.push({ kind, ...b });
      state.manualCommands.set(state.commands.length, { until: Date.now() + (b.name === 'ManualImport' ? state.manualDelay * 4 : 0) });
      if (b.name === 'CheckHealth' && state.arrHealth) state.arrHealth[kind] = (state.arrHealth[kind] || []).filter((x) => !x.fixed);
      if (b.name === 'ManualImport') {
        // It says "completed" whether or not the files got in; only the history tells
        const ok = b.files.filter((f) => !state.manualFails.has(f.path));
        for (const f of ok) state.manualHistory.push({ id: 5000 + state.manualHistory.length, downloadId: f.downloadId, eventType: 'downloadFolderImported', date: new Date().toISOString(), data: { droppedPath: f.path } });
        const q2 = kind === 'movie' ? 'movieQueue' : 'seriesQueue';
        if (ok.length) state[q2] = state[q2].filter((r) => r.downloadId !== ok[0].downloadId);
      }
      return json(res, 201, { id: state.commands.length, name: b.name, status: 'queued' });
    }

    if (kind === 'movie') {
      if (p === '/credit') {
        const names = [['Ada Brooks', 'Captain Reyes'], ['Milo Grant', 'Jonah'], ['Priya Shah', 'Dr. Lane'], ['Owen Hale', 'The Mayor'], ['Lena Ortiz', 'Sam'], ['Theo King', 'Officer Park'], ['Rosa Vance', 'Grandma June']];
        return json(res, 200, names.map(([personName, character], i) => ({ personName, personTmdbId: 9001 + i, character, type: 'cast', order: i, images: state.art ? [{ coverType: 'headshot', remoteUrl: TMDB(`person-${i}`) }] : [] })));
      }
      // Radarr's Discover page: TMDB's trending and popular movies, plus whatever the admin's import lists hold
      if (p === '/importlist/movie') {
        state.discoverCalls = (state.discoverCalls || 0) + 1;
        if (state.discoverDown) return json(res, 503, { message: 'down' });
        const all = [...state.movies, ...state.movieCatalog];
        const row = (tmdbId, extra) => ({ ...lookupMovie(all.find((x) => x.tmdbId === tmdbId)), images: (all.find((x) => x.tmdbId === tmdbId) || {}).images || [], id: 0, isTrending: false, isPopular: false, isExcluded: false, ...extra });
        if (state.oldRadarr) return json(res, 200, [row(1064213, {})]);
        return json(res, 200, [row(693134, { isTrending: true }), row(516729, { isTrending: true, isPopular: true }), row(974576, { isTrending: true }), row(1184918, { isPopular: true }), row(105, {}), row(1064213, { isTrending: true, isExcluded: true })]);
      }
      if (p === '/movie/lookup') {
        const term = q.get('term') || '';
        const all = [...state.movies, ...state.movieCatalog];
        const m = /^tmdb:(\d+)$/.exec(term);
        const hits = m ? all.filter((x) => x.tmdbId === Number(m[1])) : all.filter((x) => x.title.toLowerCase().includes(term.toLowerCase()));
        // state.lookupForgets: like the Radarr Tanner hit, the lookup says a library movie has no file (or isn't in the library)
        if (state.lookupForgets === 'gone') return json(res, 200, []);
        if (state.lookupForgets) return json(res, 200, hits.map(lookupMovie).map((x) => ({ ...x, hasFile: false, id: state.lookupForgets === 'id' ? 0 : x.id })));
        return json(res, 200, hits.map(lookupMovie));
      }
      if (p === '/collection' && req.method === 'GET') return state.oldRadarr ? json(res, 404, { message: 'NotFound' }) : json(res, 200, state.collections);
      if (p === '/movie' && req.method === 'GET') return json(res, 200, state.movies.filter((x) => !q.get('tmdbId') || x.tmdbId === Number(q.get('tmdbId'))));
      if (p === '/movie' && req.method === 'POST') {
        const b = JSON.parse(await body(req));
        const added = { id: 100 + state.movies.length, tmdbId: b.tmdbId, youTubeTrailerId: (state.movieCatalog.find((x) => x.tmdbId === b.tmdbId) || {}).youTubeTrailerId, title: b.title, year: b.year, hasFile: false, isAvailable: true, monitored: true, qualityProfileId: b.qualityProfileId, rootFolderPath: b.rootFolderPath, addOptions: b.addOptions };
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
      if (p === '/history') return state.historyDown ? json(res, 500, {}) : json(res, 200, { records: state.movieHistory });
      if (p === '/queue') return json(res, 200, { records: state.movieQueue.filter((r) => r.movieId || q.get('includeUnknownMovieItems') === 'true') });
      if (/^\/queue\/\d+$/.test(p) && req.method === 'DELETE') {
        state.dlActs.push(`radarr:block:${p.split('/').pop()}:${url.searchParams.get('blocklist')}:${url.searchParams.get('skipRedownload')}`);
        state.movieQueue = state.movieQueue.filter((r) => String(r.id) !== p.split('/').pop());
        return json(res, 200, {});
      }
      if (p === '/config/downloadclient') return json(res, 200, { autoRedownloadFailed: state.autoRedownload });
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
        const added = { id: 100 + state.series.length, tvdbId: b.tvdbId, tmdbId: (state.seriesCatalog.find((x) => x.tvdbId === b.tvdbId) || {}).tmdbId, title: b.title, year: b.year, monitored: true, statistics: { episodeFileCount: 0, episodeCount: 10, totalEpisodeCount: 10 }, addOptions: b.addOptions, seasons: (b.seasons || []).map((x) => ({ seasonNumber: x.seasonNumber, monitored: true, statistics: { episodeFileCount: 0, episodeCount: 5 } })) };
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
      if (state.sonarrBusy) return json(res, 503, { message: 'busy' });
      if (p === '/episode/monitor' && req.method === 'PUT') {
        const b = JSON.parse(await body(req));
        if (state.monitorFails) return json(res, 500, { message: 'database is locked' });
        for (const e of state.episodes) if (b.episodeIds.includes(e.id)) e.monitored = b.monitored;
        return json(res, 202, {});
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
      if (p === '/history') return json(res, 200, { records: state.seriesHistory.map((r) => ({ ...r, episode: q.get('includeEpisode') === 'true' ? state.episodes.find((e) => e.id === r.episodeId) : undefined })) });
      if (p === '/queue') return json(res, 200, { records: state.seriesQueue.filter((r) => r.seriesId || q.get('includeUnknownSeriesItems') === 'true') });
      if (/^\/queue\/\d+$/.test(p) && req.method === 'DELETE') {
        state.dlActs.push(`sonarr:block:${p.split('/').pop()}:${url.searchParams.get('blocklist')}:${url.searchParams.get('skipRedownload')}`);
        state.seriesQueue = state.seriesQueue.filter((r) => String(r.id) !== p.split('/').pop());
        return json(res, 200, {});
      }
      if (p === '/config/downloadclient') return json(res, 200, { autoRedownloadFailed: state.autoRedownload });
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
    if (mode === 'queue' && q.get('name')) {
      const v = q.get('value');
      state.dlActs.push(`sab:${q.get('name')}:${v}:${q.get('del_files') || ''}`);
      if (q.get('name') === 'delete') state.sabGone.add(v); else if (q.get('name') === 'pause') state.sabHeld.add(v); else state.sabHeld.delete(v);
      return json(res, 200, { status: true, nzo_ids: [v] });
    }
    if (mode === 'switch') { state.dlActs.push(`sab:switch:${q.get('value')}:${q.get('value2')}`); state.sabTop = q.get('value'); return json(res, 200, { result: { position: 0, priority: 0 } }); }
    if (mode === 'retry' || mode === 'cancel_pp') { state.dlActs.push(`sab:${mode}:${q.get('value')}`); state.sabGone.add(q.get('value')); return json(res, 200, { status: true }); }
    if (mode === 'history' && q.get('name') === 'delete') { state.dlActs.push(`sab:history:${q.get('value')}:${q.get('del_files') || ''}`); state.sabGone.add(q.get('value')); return json(res, 200, { status: true }); }
    if (mode === 'history') {
      const now = Math.floor(Date.now() / 1000);
      const slots = [
        ...(state.sabExtraHistory || []),
        { nzo_id: 'SABnzbd_nzo_h1', name: 'Wicked.2024.1080p.WEB-DL', status: 'Extracting', action_line: 'Unpacking: 03/10', bytes: 6.1e9, completed: 0, download_time: 0, category: 'movies' },
        { nzo_id: 'SABnzbd_nzo_h2', name: 'The.Bear.S04E03.1080p', status: 'Completed', bytes: 1.9e9, completed: now - 3600, download_time: 140, category: 'tv', fail_message: '' },
        { nzo_id: 'SABnzbd_nzo_h3', name: 'Broken.Movie.2023.1080p', status: 'Failed', bytes: 4.2e9, completed: now - 7200, download_time: 300, category: 'movies', fail_message: 'Repair failed, not enough repair blocks (14 short)' },
        { nzo_id: 'SABnzbd_nzo_h4', name: 'Severance.S02E04.1080p', status: 'Completed', bytes: 2.4e9, completed: now - 86400, download_time: 200, category: 'tv', fail_message: '' },
      ].filter((x) => !state.sabGone.has(x.nzo_id));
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
            { nzo_id: 'SABnzbd_nzo_1', filename: 'Conclave.2024.1080p.WEB-DL', percentage: '64', mb: '7629', mbleft: '2746', timeleft: '0:06:10', status: state.sabPaused || state.sabHeld.has('SABnzbd_nzo_1') ? 'Paused' : 'Downloading' },
            { nzo_id: 'SABnzbd_nzo_2', filename: 'Some.Show.S02E01.1080p', percentage: '0', mb: '1800', mbleft: '1800', timeleft: '0:00:00', status: state.sabHeld.has('SABnzbd_nzo_2') ? 'Paused' : 'Queued' },
          ].filter((x) => !state.sabGone.has(x.nzo_id)).sort((a, b) => (b.nzo_id === state.sabTop) - (a.nzo_id === state.sabTop)),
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
      ].filter((t) => !state.qbGone.has(t.hash)));
    }
    if (p === '/torrents/delete' || p === '/torrents/topPrio' || p === '/torrents/stop' || p === '/torrents/start') {
      const f = new URLSearchParams(await body(req));
      if (f.get('hashes') !== 'all') {
        state.dlActs.push(`qb:${p.split('/').pop()}:${f.get('hashes').slice(0, 4)}:${f.get('deleteFiles') || ''}`);
        if (p === '/torrents/topPrio' && !state.qbQueueing) { res.writeHead(409); return res.end(); }
        if (p === '/torrents/delete') state.qbGone.add(f.get('hashes'));
        if (/stop|start/.test(p)) state.qbStopped = p === '/torrents/stop';
        res.writeHead(200); return res.end();
      }
    }
    if (p === '/torrents/stop') { state.qbStopped = true; res.writeHead(200); return res.end(); }
    if (p === '/torrents/start') { state.qbStopped = false; res.writeHead(200); return res.end(); }
    res.writeHead(404); res.end();
  };
}

function jfHandler(state) {
  return async (req, res, url) => {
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
    if (state.watch.jellyfinDown) return json(res, 500, {});
    if (state.themes && url.pathname === '/Items' && url.searchParams.get('IncludeItemTypes') === 'Series' && !url.searchParams.get('userId')) return json(res, 200, { Items: [{ Type: 'Series', Name: 'Pluribus', ProductionYear: 2025, Id: '5'.repeat(32), ProviderIds: { Tvdb: '450001' } }, { Type: 'Series', Name: 'The Bear', ProductionYear: 2022, Id: 'd'.repeat(32), ProviderIds: { Tvdb: '422598' } }] });
    const song = /^\/Items\/([0-9a-f]{32})\/ThemeSongs$/.exec(url.pathname);
    if (song) return json(res, 200, { OwnerId: song[1], TotalRecordCount: 1, Items: song[1][0] === 'd' ? [{ Id: '6'.repeat(32), Name: 'theme', Type: 'Audio' }] : [] });
    if (url.pathname === `/Audio/${'6'.repeat(32)}/stream` && url.searchParams.get('static') === 'true') return sound(state, res, 'jellyfin');
    if (await watchJellyfin(state, req, res, url)) return undefined;
    const im = /^\/Items\/([a-f0-9]{32})\/Images\/Primary$/.exec(url.pathname);
    if (im) return png(res, im[1]);
    if (url.pathname === '/System/Info') return json(res, 200, { Version: '10.10.3', ServerName: 'mock' });
    if (req.method === 'POST' && /^\/Sessions\/\w+\/(Message|Playing\/Stop)$/.test(url.pathname)) return stopOn(state, 'jellyfin', req, res, url);
    if (url.pathname === '/Sessions') {
      return json(res, 200, [...(state.music ? [{ Id: 's2', UserName: 'jake', DeviceName: 'Pixel 9', Client: 'Finamp', SupportsRemoteControl: false, PlayState: { PositionTicks: 60e7, IsPaused: false, PlayMethod: 'DirectPlay' }, NowPlayingItem: { Type: 'Audio', Name: 'Kyoto', Artists: ['Phoebe Bridgers'], AlbumArtist: 'Phoebe Bridgers', Album: 'Punisher', AlbumId: '7'.repeat(32), AlbumPrimaryImageTag: 'x', Id: '8'.repeat(32), RunTimeTicks: 184e7, MediaStreams: [{ Type: 'Audio', Codec: 'flac', BitRate: 912000 }] } }] : []), { Id: 's1', UserName: 'mom', DeviceName: 'Living Room Roku', PlayState: { PositionTicks: 26e9, IsPaused: false, PlayMethod: 'DirectPlay' }, NowPlayingItem: { Type: 'Movie', Name: 'Paddington in Peru', ProductionYear: 2024, Id: 'c'.repeat(32), RunTimeTicks: 106 * 60e7, MediaStreams: [{ Type: 'Video', Height: 1080 }], MediaSources: [{ Bitrate: 8200000 }] } }].filter((x) => !state.stopped.includes(x.Id)));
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

/* Watch progress, kept the way each server keeps it. state.watch.plex: [Plex items]; state.watch.jellyfin: [Jellyfin items],
   with everyone's UserData under `users`. Tests add to these; writes from SignalBox change them. */
async function watchJellyfin(state, req, res, url) {
  const done = (...a) => { json(...a); return true; };
  const all = state.watch.jellyfin;
  const q = url.searchParams;
  const uid = q.get('userId');
  const blankData = { Played: false, PlaybackPositionTicks: 0, PlayCount: 0 };
  const shape = (i) => { const { users, ...rest } = i; return { ...rest, UserData: { ...blankData, ...((users || {})[uid] || {}) } }; };
  if (url.pathname === '/Items' && uid && /Movie|Series/.test(q.get('IncludeItemTypes') || '') || (url.pathname === '/Items' && q.get('Ids'))) {
    const types = (q.get('IncludeItemTypes') || 'Movie,Episode,Series').split(',');
    let list = all.filter((i) => types.includes(i.Type)).map(shape);
    if (q.get('Ids')) list = list.filter((i) => q.get('Ids').split(',').includes(i.Id));
    if (q.get('Filters') === 'IsPlayed') list = list.filter((i) => i.UserData.Played);
    if (q.get('Filters') === 'IsResumable') list = list.filter((i) => i.UserData.PlaybackPositionTicks > 0);
    if (q.get('SortBy') === 'DatePlayed') list.sort((a, b) => (Date.parse(b.UserData.LastPlayedDate) || 0) - (Date.parse(a.UserData.LastPlayedDate) || 0));
    const from = Number(q.get('StartIndex') || 0);
    return done(res, 200, { Items: list.slice(from, from + Number(q.get('Limit') || 1e6)) });
  }
  const eps = /^\/Shows\/([a-f0-9]{32})\/Episodes$/.exec(url.pathname);
  if (eps) return done(res, 200, { Items: all.filter((i) => i.Type === 'Episode' && i.SeriesId === eps[1]).map(shape) });
  const played = /^\/UserPlayedItems\/([a-f0-9]{32})$/.exec(url.pathname);
  const data = /^\/UserItems\/([a-f0-9]{32})\/UserData$/.exec(url.pathname);
  const oldPlayed = /^\/Users\/([a-f0-9]{32})\/PlayedItems\/([a-f0-9]{32})$/.exec(url.pathname);
  const oldData = /^\/Users\/([a-f0-9]{32})\/Items\/([a-f0-9]{32})\/UserData$/.exec(url.pathname);
  if ((played || data) && state.watch.jellyfinOld) return done(res, 404, {});
  if (!played && !data && !oldPlayed && !oldData) return false;
  const who = played || data ? uid : (oldPlayed || oldData)[1];
  const it = all.find((i) => i.Id === (played || data || [])[1] || i.Id === (oldPlayed || oldData || [])[2]);
  if (!it) return done(res, 404, {});
  it.users = it.users || {};
  const cur = { ...blankData, ...(it.users[who] || {}) };
  const b = data || oldData ? JSON.parse(await body(req) || '{}') : null;
  if (b) Object.assign(cur, b);
  else if (req.method === 'DELETE') Object.assign(cur, blankData, { LastPlayedDate: undefined });
  else Object.assign(cur, { Played: true, PlaybackPositionTicks: 0, PlayCount: cur.PlayCount + 1, LastPlayedDate: q.get('datePlayed') });
  it.users[who] = cur;
  state.watch.writes.push(`jellyfin ${req.method} ${url.pathname}`);
  return done(res, 200, cur);
}

function watchPlex(state, req, res, url, all) {
  const done = (...x) => { json(...x); return true; };
  const q = url.searchParams;
  const list = (l) => done(res, 200, { MediaContainer: { size: l.length, Metadata: l } });
  if (url.pathname === '/library/sections') return done(res, 200, { MediaContainer: { Directory: [{ key: '1', type: 'movie' }, { key: '2', type: 'show' }, { key: '3', type: 'artist' }] } });
  const sec = /^\/library\/sections\/(\d+)\/all$/.exec(url.pathname);
  if (sec) {
    const type = { 1: 'movie', 2: 'show', 4: 'episode' }[q.get('type')];
    let l = all.filter((m) => m.type === type);
    if (/lastViewedAt:desc/.test(q.get('sort') || '') && !state.watch.plexIgnoresSort) l = [...l].sort((a, b) => (b.lastViewedAt || 0) - (a.lastViewedAt || 0));
    const from = Number(q.get('X-Plex-Container-Start') || 0);
    return list(l.slice(from, from + Number(q.get('X-Plex-Container-Size') || 1e6)));
  }
  if (url.pathname === '/library/onDeck') return list(all.filter((m) => m.viewOffset));
  const leaves = /^\/library\/metadata\/(\d+)\/allLeaves$/.exec(url.pathname);
  if (leaves) return list(all.filter((m) => m.type === 'episode' && m.grandparentRatingKey === leaves[1]));
  const meta = /^\/library\/metadata\/([\d,]+)$/.exec(url.pathname);
  if (meta) { const l = all.filter((m) => meta[1].split(',').includes(m.ratingKey)); return l.length ? list(l) : done(res, 404, {}); }
  const act = /^\/:\/(scrobble|unscrobble|timeline)$/.exec(url.pathname);
  if (!act) return false;
  const m = all.find((x) => x.ratingKey === (q.get('ratingKey') || q.get('key')));
  if (!m) return done(res, 404, {});
  // The real one ignores a position without these
  if (act[1] === 'timeline' && (!q.get('duration') || !q.get('X-Plex-Client-Identifier'))) { res.writeHead(200); res.end(); return true; }
  if (act[1] === 'timeline') Object.assign(m, { viewOffset: Number(q.get('time')) }); else delete m.viewOffset;
  if (act[1] === 'scrobble') m.viewCount = (m.viewCount || 0) + 1;
  if (act[1] === 'unscrobble') { delete m.viewCount; delete m.lastViewedAt; } else m.lastViewedAt = Math.floor(Date.now() / 1000);
  state.watch.writes.push(`plex${all === state.watch.plexMom ? ' mom' : ''} ${act[1]} ${m.ratingKey}`);
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('');
  return true;
}

/** Downloads that Radarr and Sonarr can't import by themselves, what they say is wrong with themselves, and problems people
 *  reported in Seerr (SB_MOCK_STUCK=1, tests/imports.test.js, tests/ui_imports.py). */
export function addStuck(state) {
  const q = (n) => ({ quality: { id: n, name: n === 3 ? 'WEBDL-1080p' : 'Bluray-2160p', resolution: n === 3 ? 1080 : 2160 }, revision: { version: 1, real: 0 } });
  const en = [{ id: 1, name: 'English' }];
  const row = (id, downloadId, title, why, more) => ({ id, downloadId, title, size: 6e9, sizeleft: 0, status: 'completed', trackedDownloadState: 'importBlocked', trackedDownloadStatus: 'warning', downloadClient: 'SABnzbd', protocol: 'usenet', statusMessages: [{ title, messages: [why] }], ...more });
  const movie = (id) => state.movies.find((m) => m.id === id);
  const ep = (id) => state.episodes.find((e) => e.id === id);
  const dir = '/data/downloads/complete';
  state.movieQueue.push(
    row(911, 'SABnzbd_nzo_stuck1', 'Conclave.2024.PROPER.1080p.WEB-DL', 'Found matching movie via grab history, but release was matched to movie by ID. Manual Import required.', { movieId: 1 }),
    row(912, 'SABnzbd_nzo_stuck2', 'wckd.2160p.x265-GRP', 'Movie title mismatch, automatic import is not possible. Manual Import required.', {}),
    row(913, 'SABnzbd_nzo_stuck3', 'Nothing.Inside.2024.1080p', 'No files found are eligible for import in /data/downloads/complete/Nothing.Inside.2024.1080p', { movieId: 1 }));
  for (const [i, e] of [305, 306].entries()) state.seriesQueue.push(row(921 + i, 'SABnzbd_nzo_stuck4', 'The.Bear.S04.Extras.1080p.WEB', 'One or more episodes expected in this release were not imported or missing from the release', { seriesId: 10, episode: { id: e, seasonNumber: 4, episodeNumber: e - 300 } }));
  Object.assign(state.manualFiles, {
    SABnzbd_nzo_stuck1: [
      { id: 1, path: `${dir}/Conclave.2024.PROPER/conclave.mkv`, relativePath: 'conclave.mkv', folderName: 'Conclave.2024.PROPER', name: 'conclave', size: 5.9e9, movie: movie(1), quality: q(3), languages: en, releaseGroup: 'GRP', indexerFlags: 0, rejections: [] },
      { id: 2, path: `${dir}/Conclave.2024.PROPER/sample.mkv`, relativePath: 'sample.mkv', folderName: 'Conclave.2024.PROPER', name: 'sample', size: 4e7, movie: movie(1), quality: q(3), languages: en, releaseGroup: 'GRP', indexerFlags: 0, rejections: [{ reason: 'Sample', type: 'permanent' }] }],
    SABnzbd_nzo_stuck2: [{ id: 3, path: `${dir}/wckd/wckd.mkv`, relativePath: 'wckd.mkv', folderName: 'wckd', name: 'wckd', size: 3.1e10, quality: q(19), languages: [{ id: 0, name: 'Unknown' }], releaseGroup: 'GRP', indexerFlags: 0, rejections: [{ reason: 'Unknown Movie', type: 'permanent' }] }],
    SABnzbd_nzo_stuck4: [
      { id: 4, path: `${dir}/bear/The.Bear.S04E05.mkv`, relativePath: 'The.Bear.S04E05.mkv', folderName: 'bear', name: 'The.Bear.S04E05', size: 2e9, series: state.series.find((x) => x.id === 10), seasonNumber: 4, episodes: [ep(305)], quality: q(3), languages: en, releaseGroup: 'GRP', indexerFlags: 0, releaseType: 'singleEpisode', rejections: [] },
      { id: 5, path: `${dir}/bear/bear.special.mkv`, relativePath: 'bear.special.mkv', folderName: 'bear', name: 'bear.special', size: 1.9e9, series: state.series.find((x) => x.id === 10), episodes: [], quality: q(3), languages: en, releaseGroup: 'GRP', indexerFlags: 0, releaseType: 'unknown', rejections: [{ reason: 'Unable to parse file', type: 'permanent' }] }],
  });
  state.arrHealth = {
    movie: [
      { id: 1, source: 'IndexerStatusCheck', type: 'warning', message: 'Indexers unavailable due to failures: TorrentPlace', wikiUrl: 'https://wiki.servarr.com/radarr/system#indexers-are-unavailable-due-to-failures', fixed: true },
      { id: 2, source: 'UpdateCheck', type: 'warning', message: 'New update is available: 5.15.0', wikiUrl: 'https://wiki.servarr.com/radarr/system#new-update-is-available' },
      { id: 3, source: 'ProxyCheck', type: 'ok', message: 'Fine' }],
    show: [{ id: 4, source: 'RootFolderCheck', type: 'error', message: 'Missing root folder: /data/tv2', wikiUrl: 'https://wiki.servarr.com/sonarr/system#missing-root-folder' }],
  };
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const mom = { id: 3, displayName: 'Mom', username: 'mom' };
  state.seerrIssues.push(
    { id: 12, issueType: 3, status: 1, problemSeason: 4, problemEpisode: 2, createdAt: at(3), updatedAt: at(3), createdBy: mom, media: { mediaType: 'tv', tmdbId: 136316, tvdbId: 422598 }, comments: [{ id: 21, message: 'The subtitles are about ten seconds late.', createdAt: at(3), user: mom }] },
    { id: 11, issueType: 1, status: 1, problemSeason: 0, problemEpisode: 0, createdAt: at(30), updatedAt: at(20), createdBy: { id: 4, displayName: 'Grandpa Joe' }, media: { mediaType: 'movie', tmdbId: 426063 }, comments: [{ id: 19, message: 'It stops after an hour.\nEvery time.', createdAt: at(30), user: { id: 4, displayName: 'Grandpa Joe' } }, { id: 20, message: 'Which TV?', createdAt: at(20), user: { id: 1, displayName: 'Tanner' } }] },
    { id: 9, issueType: 4, status: 2, problemSeason: 0, problemEpisode: 0, createdAt: at(300), updatedAt: at(200), createdBy: mom, media: { mediaType: 'movie', tmdbId: 1184918 }, comments: [{ id: 15, message: 'Wrong movie.', createdAt: at(300), user: mom }] });
}

/** A few titles in both servers: one half-watched episode in Plex and one half-watched movie in Jellyfin. */
export function addWatch(state) {
  const ago = (min) => Date.now() - min * 60000;
  const sev = '7'.repeat(32);
  const tanner = 'a1'.repeat(16);
  state.watch.plex.push(
    { type: 'movie', ratingKey: '900', title: 'Wicked', year: 2024, duration: 9600000, Guid: [{ id: 'tmdb://402431' }] },
    { type: 'movie', ratingKey: '901', title: 'Paddington in Peru', year: 2024, duration: 6360000, Guid: [{ id: 'tmdb://516729' }], viewCount: 1, lastViewedAt: Math.floor(ago(3000) / 1000) },
    { type: 'movie', ratingKey: '902', title: 'Not In Radarr', year: 1999, duration: 6360000, Guid: [{ id: 'tmdb://1' }], viewCount: 1, lastViewedAt: Math.floor(ago(10) / 1000) },
    { type: 'show', ratingKey: '910', title: 'Severance', year: 2022, Guid: [{ id: 'tvdb://371980' }] },
    ...[1, 2, 3, 4].map((n) => ({ type: 'episode', ratingKey: String(910 + n), grandparentRatingKey: '910', grandparentTitle: 'Severance', parentIndex: 2, index: n, duration: 3000000,
      ...(n < 3 ? { viewCount: 1, lastViewedAt: Math.floor(ago(200 - n) / 1000) } : n === 3 ? { viewOffset: 1500000, lastViewedAt: Math.floor(ago(30) / 1000) } : {}) })));
  state.watch.jellyfin.push(
    { Type: 'Movie', Id: '8'.repeat(32), Name: 'Wicked', ProductionYear: 2024, RunTimeTicks: 9600e7, ProviderIds: { Tmdb: '402431' }, users: { [tanner]: { PlaybackPositionTicks: 2700e7, LastPlayedDate: new Date(ago(5)).toISOString() } } },
    { Type: 'Movie', Id: '9'.repeat(32), Name: 'Back to the Future', ProductionYear: 1985, RunTimeTicks: 6960e7, ProviderIds: { Tmdb: '105' }, users: { [tanner]: { Played: true } } },
    { Type: 'Series', Id: sev, Name: 'Severance', ProductionYear: 2022, ProviderIds: { Tvdb: '371980' } },
    ...[1, 2, 3, 4].map((n) => ({ Type: 'Episode', Id: String(n).repeat(31) + 'e', SeriesId: sev, SeriesName: 'Severance', ParentIndexNumber: 2, IndexNumber: n, Name: `Episode ${n}`, RunTimeTicks: 3000e7, users: {} })));
}

function plexHandler(state) {
  return (req, res, url) => {
    const friend = req.headers['x-plex-token'] === MOM_PLEX.server && !state.watch.momSignedOut;
    if (req.headers['x-plex-token'] !== KEYS.plex && !friend) return json(res, 401, {});
    if (url.pathname === '/') return json(res, 200, { MediaContainer: { version: '1.43.6.11212-fa660d0cd', machineIdentifier: 'mock' } });
    // The owner's key reads everyone's history; a friend's only sees their own account
    if (url.pathname === '/accounts' && !friend) return state.watch.historyDown ? json(res, 500, {}) : json(res, 200, { MediaContainer: { Account: state.watch.accounts } });
    if (url.pathname === '/status/sessions/history/all' && !friend) {
      const q = url.searchParams;
      const from = Number(q.get('X-Plex-Container-Start') || 0);
      const list = state.watch.history.filter((x) => (state.watch.plexIgnoresAccount || String(x.accountID) === q.get('accountID')) && x.viewedAt >= Number(q.get('viewedAt>') || 0)).sort((a, b) => b.viewedAt - a.viewedAt);
      return setTimeout(() => json(res, 200, { MediaContainer: { totalSize: list.length, Metadata: list.slice(from, from + Number(q.get('X-Plex-Container-Size') || 100)) } }), state.watch.historySlow || 0);
    }
    if (url.pathname === '/status/sessions/terminate') {
      state.stops.push({ server: 'plex', id: url.searchParams.get('sessionId'), text: url.searchParams.get('reason') });
      if (state.noPlexPass) return json(res, 403, {});
      if (!state.stopIgnored) state.stopped.push(url.searchParams.get('sessionId'));
      return res.writeHead(200).end();
    }
    if (url.pathname === '/status/sessions') {
      return json(res, 200, { MediaContainer: { Metadata: [...(state.music ? [{ type: 'track', ratingKey: '903', title: 'Weird Fishes/Arpeggi', grandparentTitle: 'Radiohead', parentTitle: 'In Rainbows', parentThumb: '/library/metadata/902/thumb/1', thumb: '/library/metadata/902/thumb/1', sessionKey: '9', viewOffset: 60000, duration: 318000, User: { title: 'dad' }, Player: { title: 'Kitchen speaker', product: 'Plexamp', state: 'playing' }, Session: { id: 'plexmusic9' }, Media: [{ audioCodec: 'flac', bitrate: 920 }] }] : []), { type: 'episode', ratingKey: '551', grandparentTitle: 'Severance', grandparentThumb: '/library/metadata/55/thumb', parentIndex: 2, index: 3, title: 'Who Is Alive?', sessionKey: '7', viewOffset: 900000, duration: 2900000, User: { title: 'tanner' }, Player: { title: 'Bedroom TV', state: 'playing' }, Session: { id: 'plexvideo7', bandwidth: 20000 }, Media: [{ videoResolution: '4k' }], TranscodeSession: { videoDecision: 'transcode' } }].filter((x) => !state.stopped.includes(x.Session.id)) } });
    }
    if (url.pathname === '/photo/:/transcode') return png(res, url.searchParams.get('url'));
    if (state.plexShows && url.pathname.startsWith('/library/metadata/')) {
      const want = url.pathname.split('/').pop().split(',');
      return json(res, 200, { MediaContainer: { Metadata: state.plexShows.filter((x) => want.includes(x.ratingKey)).map((x) => (url.searchParams.get('includeGuids') === '1' ? x : { ...x, Guid: undefined })) } });
    }
    if (watchPlex(state, req, res, url, friend ? state.watch.plexMom : state.watch.plex)) return undefined;
    if (state.themes && url.pathname === '/library/metadata/910/theme/1700000000') return sound(state, res, 'plex');
    if (url.pathname === '/library/recentlyAdded') return json(res, 200, { MediaContainer: { Metadata: state.plexRecent || [] } });
    return json(res, 404, {});
  };
}

// Stands in for api.tvmaze.com: what aired in the US, and what came out on streaming, for one day
function tvmazeHandler(state) {
  return (req, res) => {
    const url = new URL(req.url, 'http://x');
    state.tvmazeCalls = (state.tvmazeCalls || 0) + 1;
    if (state.tvmazeDown) return json(res, 500, {});
    const show = (id, name, tvdb, weight, type = 'Scripted', days = ['Sunday']) => ({ id, name, type, weight, schedule: { days }, rating: { average: 8 }, externals: { thetvdb: tvdb } });
    // A show's cast and episodes, an episode's guest stars and crew, and someone's parts. The real lookup answers with a redirect.
    const who = (id, name, i, extra = {}) => ({ id, name, birthday: null, deathday: null, country: { name: 'United Kingdom' }, image: state.art ? { medium: `https://static.tvmaze.com/mock-person-${i}.jpg` } : null, ...extra });
    const people = {
      501: who(501, 'Ada Brooks', 0, { birthday: '1984-05-02' }), 502: who(502, 'Theo Lindqvist', 1), 503: who(503, 'Mara Okafor', 2), 504: who(504, 'Sam Whitlock', 3),
      505: who(505, 'Ines Duarte', 4), 506: who(506, 'Ravi Menon', 5), 507: who(507, 'June Castellan', 6),
    };
    const part = (id, name, extra = {}) => ({ person: people[id], character: { name }, self: false, voice: false, ...extra });
    if (url.pathname === '/lookup/shows') {
      if (url.searchParams.get('thetvdb') !== '422598') return json(res, 404, null);
      res.writeHead(301, { Location: 'https://api.tvmaze.com/shows/4' });
      return res.end();
    }
    if (url.pathname === '/shows/4') {
      const eps = state.episodes.filter((e) => e.seriesId === 10).map((e) => ({ id: 7000 + e.episodeNumber, season: 4, number: e.episodeNumber, name: e.title, airstamp: e.airDateUtc }));
      return json(res, 200, { ...show(4, 'The Bear', 422598, 97), premiered: '2022-06-23', _embedded: {
        cast: [part(502, 'Carmy'), part(503, 'Sydney'), part(504, 'Richie'), part(505, 'Tina'), part(505, 'Tina\'s mother')], episodes: state.tvmazeEpisodes ? state.tvmazeEpisodes(eps) : eps } });
    }
    const ep = /^\/episodes\/(\d+)$/.exec(url.pathname);
    if (ep) {
      return json(res, 200, { id: Number(ep[1]), _embedded: ep[1] === '7002' ? {
        guestcast: [part(501, 'Health Inspector'), part(506, 'Uncle Jimmy', { voice: true }), part(504, 'Richie')],
        guestcrew: [{ guestCrewType: 'Director', person: people[507] }, { guestCrewType: 'Writer', person: people[503] }],
      } : { guestcast: [], guestcrew: [] } });
    }
    const p = /^\/people\/(\d+)(\/castcredits|\/guestcastcredits)?$/.exec(url.pathname);
    if (p && people[p[1]]) {
      if (!p[2]) return json(res, 200, people[p[1]]);
      if (p[2] === '/castcredits') return json(res, 200, p[1] === '502' ? [{ self: false, _links: { character: { name: 'Carmy' } }, _embedded: { show: show(4, 'The Bear', 422598, 97) } }, { self: false, _links: { character: { name: 'Ned' } }, _embedded: { show: show(1, 'Shrinking', 403245, 98) } }] : []);
      return json(res, 200, p[1] === '506' ? [{ self: false, _links: { character: { name: 'Uncle Jimmy' } }, _embedded: { episode: { id: 7002, _links: { show: { href: 'https://api.tvmaze.com/shows/4' } } } } }] : []);
    }
    if (url.pathname === '/schedule/web') return json(res, 200, [{ _embedded: { show: show(1, 'Shrinking', 403245, 98) } }, { _embedded: { show: show(2, 'Severance', 371980, 99) } }, { _embedded: { show: show(3, 'No TheTVDB id', null, 100) } }]);
    if (url.pathname === '/schedule') return json(res, 200, [{ show: show(4, 'The Bear', 422598, 97) }, { show: show(5, 'Nightly News', 139911, 100, 'News') }, { show: show(6, 'Daily Soap', 75332, 100, 'Scripted', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) }]);
    return json(res, 404, {});
  };
}

/** Wikidata's query service: someone's details, then the ids of what they're in (state.wikidata = { name, …, works: [{ movie|show, known }] }) */
function wikidataHandler(state) {
  return (req, res) => {
    const q = new URL(req.url, 'http://x').searchParams.get('query') || '';
    state.wikidataCalls = (state.wikidataCalls || 0) + 1;
    if (state.wikidataDown) return json(res, 500, {});
    // Whose TMDB id is it, by name (birthdays come back too)
    const named = /VALUES \?name \{ "([^"]+)"@en/.exec(q);
    if (named) {
      const hits = Object.entries(state.wikidata).filter(([, x]) => x.name === named[1]);
      return json(res, 200, { results: { bindings: hits.map(([id, x]) => ({ id: { value: id }, born: { value: x.born } })) } });
    }
    const p = state.wikidata[(/P4985 "(\d+)"/.exec(q) || [])[1]];
    const rows = !p ? [] : /wdt:P161/.test(q) ? p.works : [{ name: p.name, about: p.about, born: p.born }];
    return json(res, 200, { results: { bindings: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { type: 'literal', value: String(v) }]))) } });
  };
}

function seerrHandler(state) {
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/v1/status') return json(res, 200, { version: '3.0.1', commitTag: 'mock' });
    if (req.headers['x-api-key'] !== KEYS.seerr) return json(res, 403, { message: 'You do not have permission to access this endpoint' });
    if (p === '/api/v1/request/count') return json(res, 200, { total: state.seerrRequests.length, pending: state.seerrRequests.filter((r) => r.status === 1).length });
    if (p === '/api/v1/discover/trending') {
      if (!state.seerrTrending) return json(res, 500, { message: 'Unable to retrieve trending items.' });
      return json(res, 200, { page: 1, results: new URL(req.url, 'http://x').searchParams.get('page') === '1' ? state.seerrTrending : [] });
    }
    if (p === '/api/v1/request') return json(res, 200, { pageInfo: { pages: 1, results: state.seerrRequests.length }, results: state.seerrRequests });
    if (p === '/api/v1/issue') {
      if (state.seerrOld) return json(res, 404, { message: 'not found' });
      const want = url.searchParams.get('filter') === 'resolved' ? 2 : 1;
      const list = state.seerrIssues.filter((x) => x.status === want);
      // Like the real list, comments come without who wrote them
      return json(res, 200, { pageInfo: { results: list.length }, results: list.map((x) => ({ ...x, comments: x.comments.map(({ user: _u, ...c }) => c) })) });
    }
    const iss = /^\/api\/v1\/issue\/(\d+)(?:\/(comment|open|resolved))?$/.exec(p);
    if (iss) {
      const x = state.seerrIssues.find((y) => y.id === Number(iss[1]));
      if (!x) return json(res, 500, { message: 'Issue not found.' });
      if (req.method === 'POST' && iss[2] === 'comment') x.comments.push({ id: 900 + x.comments.length, message: JSON.parse(await body(req)).message, createdAt: new Date().toISOString(), user: { id: 1, displayName: 'Tanner' } });
      else if (req.method === 'POST' && iss[2]) x.status = iss[2] === 'open' ? 1 : 2;
      return json(res, 200, x);
    }
    const d = /^\/api\/v1\/request\/(\d+)\/(approve|decline)$/.exec(p);
    if (d && req.method === 'POST') {
      const r = state.seerrRequests.find((x) => x.id === Number(d[1]));
      if (!r) return json(res, 404, { message: 'Request not found.' });
      if (r.status !== 1) return json(res, 400, { message: 'Only pending requests can be approved or declined.' });
      r.status = d[2] === 'approve' ? 2 : 3;
      state.seerrDecisions.push([r.id, d[2]]);
      return json(res, 200, r);
    }
    const again = /^\/api\/v1\/request\/(\d+)\/retry$/.exec(p);
    if (again && req.method === 'POST') {
      const r = state.seerrRequests.find((x) => x.id === Number(again[1]));
      if (!r) return json(res, 404, { message: 'Request not found.' });
      r.status = 2;
      state.seerrDecisions.push([r.id, 'retry']);
      return json(res, 200, r);
    }
    const who = /^\/api\/v1\/person\/(\d+)(\/combined_credits)?$/.exec(p);
    if (who) { const hit = state.seerrPeople[who[1]]; return hit ? json(res, 200, who[2] ? { id: hit.id, cast: hit.cast, crew: [] } : { ...hit, cast: undefined }) : json(res, 500, { message: 'Unable to retrieve person.' }); }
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

/** A show's theme from a media server: state.themes says which file, and counts who asked */
function sound(state, res, who) {
  state.themes.asked.push(who);
  const b = readFileSync(state.themes.file);
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': String(b.length) });
  res.end(b);
}

function embyHandler(state) {
  return (req, res, url) => {
    if (req.headers['x-emby-token'] !== KEYS.emby) return json(res, 401, {});
    const p = url.pathname.replace(/^\/emby/, '');
    if (!url.pathname.startsWith('/emby/')) return json(res, 404, {});
    const im = /^\/Items\/(\d+)\/Images\/Primary$/.exec(p);
    if (im) return png(res, `emby${im[1]}`);
    if (p === '/System/Info') return json(res, 200, { Version: '4.9.1.80', ServerName: 'mock-emby', Id: 'abc' });
    if (req.method === 'POST' && /^\/Sessions\/\w+\/(Message|Playing\/Stop)$/.test(p)) return stopOn(state, 'emby', req, res, url);
    if (p === '/Sessions') {
      return json(res, 200, [{ Id: 'e1', UserName: 'grandpa', DeviceName: 'Den TV', Client: 'Emby for Roku', PlayState: { PositionTicks: 12e9, IsPaused: true, PlayMethod: 'Transcode' }, NowPlayingItem: { Type: 'Episode', SeriesName: 'Severance', SeriesId: '512', ParentIndexNumber: 2, IndexNumber: 1, Name: 'Hello, Ms. Cobel', Id: '777', RunTimeTicks: 50 * 60e7, MediaStreams: [{ Type: 'Video', Height: 720 }] }, TranscodingInfo: { Bitrate: 4000000 } }].filter((x) => !state.stopped.includes(x.Id)));
    }
    if (p === '/Items') {
      return json(res, 200, { Items: [{ Type: 'Movie', Name: 'Wicked', ProductionYear: 2024, Id: '901', DateCreated: new Date(Date.now() - 3600e3).toISOString() }] });
    }
    return json(res, 404, {});
  };
}

function tautulliHandler(state) {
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
      case 'get_history': if (state.tautulliHistory && url.searchParams.get('grouping') === '0') {
        const q = url.searchParams;
        const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
        const list = state.tautulliHistory.filter((x) => (q.get('user') ? x.user === q.get('user') : String(x.user_id) === q.get('user_id')) && (!q.get('after') || day(x.date) >= q.get('after')) && (!q.get('before') || day(x.date) <= q.get('before')));
        return ok({ recordsFiltered: list.length, data: list.slice(Number(q.get('start') || 0), Number(q.get('start') || 0) + Number(q.get('length') || 25)) });
      } return ok({ recordsFiltered: 2, data: [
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
      case 'torrent-remove': case 'queue-move-top':
        state.dlActs.push(`tr:${b.method}:${b.arguments.ids.join()}:${b.arguments['delete-local-data'] ?? ''}`);
        if (b.method === 'torrent-remove') torrents.splice(0, torrents.length, ...torrents.filter((t) => !b.arguments.ids.includes(t.hashString)));
        return okA({});
      case 'torrent-stop': case 'torrent-start':
        if (b.arguments.ids) {
          state.dlActs.push(`tr:${b.method}:${b.arguments.ids.join()}:`);
          for (const t of torrents) if (b.arguments.ids.includes(t.hashString)) t.status = b.method === 'torrent-stop' ? 0 : 4;
          return okA({});
        }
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
      case 'core.remove_torrent': state.dlActs.push(`deluge:remove:${b.params[0]}:${b.params[1]}`); delete torrents[b.params[0]]; return reply(true);
      case 'core.queue_top': state.dlActs.push(`deluge:top:${b.params[0].join()}`); return reply(null);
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
  let held = false;
  const groups = () => [
    { NZBID: 41, NZBName: 'The.Bear.S04E02.1080p.WEB.h264', Status: paused || held ? 'PAUSED' : 'DOWNLOADING', FileSizeMB: 2600, RemainingSizeMB: 1300, Category: 'tv', PostInfoText: '' },
    { NZBID: 40, NZBName: 'Conclave.2024.1080p.BluRay.x264', Status: 'UNPACKING', FileSizeMB: 9000, RemainingSizeMB: 0, Category: 'movies', PostInfoText: 'Unpacking Conclave.2024.1080p.BluRay.x264', PostStageProgress: 450 },
  ];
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
      case 'listgroups': return ok(groups().filter((g) => !state.nzbGone.has(g.NZBID)));
      case 'editqueue': {
        const [cmd, param, ids] = b.params;
        if (b.params.length !== 3 || param !== '' || !Array.isArray(ids)) return ok(false);
        state.dlActs.push(`nzbget:${cmd}:${ids.join()}`);
        if (/Delete|Redownload/.test(cmd)) state.nzbGone.add(ids[0]);
        if (cmd === 'GroupPause') held = true; else if (cmd === 'GroupResume') held = false;
        return ok(true);
      }
      case 'history': return ok([
        { NZBID: 39, Name: 'Severance.S02E09.1080p.WEB', Status: 'SUCCESS/ALL', Kind: 'NZB', HistoryTime: now - 3600, FileSizeMB: 2100, DownloadTimeSec: 260, Category: 'tv' },
        { NZBID: 38, Name: 'Broken.Upload.2024', Status: 'FAILURE/PAR', Kind: 'NZB', HistoryTime: now - 7200, FileSizeMB: 800, DownloadTimeSec: 90, Category: 'movies' },
      ].filter((x) => !state.nzbGone.has(x.NZBID)));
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
    // The music library: two artists, four albums, three songs each
    const ALB = [['al-0', 'In Rainbows', 'Radiohead', 'ar-1', 2007], ['al-1', 'Punisher', 'Phoebe Bridgers', 'ar-2', 2020], ['al-2', 'OK Computer', 'Radiohead', 'ar-1', 1997], ['al-3', 'Stranger in the Alps', 'Phoebe Bridgers', 'ar-2', 2017]];
    const songsOf = (a) => [1, 2, 3].map((n) => ({ id: `so-${a[0]}-${n}`, title: `${a[1]} song ${n}`, album: a[1], albumId: a[0], artist: a[2], artistId: a[3], track: n, discNumber: 1, duration: 200 + n, suffix: n === 3 ? 'opus' : 'mp3', bitRate: 320, coverArt: `${a[0]}_0` }));
    const albumOf = (a) => ({ id: a[0], name: a[1], artist: a[2], artistId: a[3], year: a[4], songCount: 3, duration: 609, coverArt: `${a[0]}_0`, genre: 'Rock' });
    if (m[1] === 'getArtists') return sub({ artists: { index: [{ name: 'P', artist: [{ id: 'ar-2', name: 'Phoebe Bridgers', albumCount: 2, coverArt: 'ar-2' }] }, { name: 'R', artist: [{ id: 'ar-1', name: 'Radiohead', albumCount: 2, coverArt: 'ar-1' }] }] } });
    if (m[1] === 'getArtist') { const as = ALB.filter((a) => a[3] === q.get('id')); return as.length ? sub({ artist: { id: q.get('id'), name: as[0][2], albumCount: as.length, coverArt: q.get('id'), album: as.map(albumOf) } }) : json(res, 200, { 'subsonic-response': { status: 'failed', error: { code: 70, message: 'Artist not found' } } }); }
    if (m[1] === 'getAlbum') { const a = ALB.find((x) => x[0] === q.get('id')); return a ? sub({ album: { ...albumOf(a), song: songsOf(a) } }) : json(res, 200, { 'subsonic-response': { status: 'failed', error: { code: 70, message: 'Album not found' } } }); }
    if (m[1] === 'search3') { const t = String(q.get('query') || '').toLowerCase(); const as = ALB.filter((a) => `${a[1]} ${a[2]}`.toLowerCase().includes(t)); const ar = [...new Map(ALB.filter((a) => a[2].toLowerCase().includes(t)).map((a) => [a[3], { id: a[3], name: a[2], albumCount: ALB.filter((x) => x[3] === a[3]).length, coverArt: a[3] }])).values()]; return sub({ searchResult3: { artist: ar, album: as.map(albumOf), song: as.flatMap(songsOf).filter((x) => x.title.toLowerCase().includes(t)) } }); }
    if (m[1] === 'scrobble') { (navidromeHandler.scrobbles = navidromeHandler.scrobbles || []).push(`${q.get('id')}:${q.get('submission')}`); return sub({}); }
    if (m[1] === 'stream') {
      // A quiet tone as WAV, one second or SB_MOCK_SONG_S (or "MP3" when asked to convert: the test only checks the format was asked for)
      const rate = 8000; const n = rate * (Number(process.env.SB_MOCK_SONG_S) || 1); const data = Buffer.alloc(n * 2);
      for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / 8) * 2000), i * 2);
      const hdr = Buffer.alloc(44); hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + data.length, 4); hdr.write('WAVEfmt ', 8); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(rate, 24); hdr.writeUInt32LE(rate * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(data.length, 40);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'X-Format': q.get('format') || '' });
      return res.end(Buffer.concat([hdr, data]));
    }
    return sub({});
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
function uptimeKumaHandler(state) {
  const lab = (id, name, type) => `monitor_id="${id}",monitor_name="${name}",monitor_type="${type}",monitor_url="https://x",monitor_hostname="null",monitor_port="null"`;
  const mons = [[1, 'Plex', 'http', 1, 42, 0.9998], [2, 'NAS', 'ping', 0, -1, 0.91], [3, 'Home Assistant', 'http', 1, 18, 1], [4, 'Backups', 'push', 2, -1, 0.5], [5, 'Media', 'group', 1, -1, 1]];
  return async (req, res, url) => {
    if (url.pathname !== '/metrics') return json(res, 404, {});
    if (req.headers.authorization !== `Basic ${Buffer.from(`:${KEYS.uptimekuma}`).toString('base64')}`) { res.writeHead(401); return res.end('Unauthorized'); }
    const lines = ['# HELP monitor_status Monitor Status (1 = UP, 0= DOWN, 2= PENDING, 3= MAINTENANCE)', '# TYPE monitor_status gauge', 'app_version{version="2.0.2",major="2",minor="0",patch="2"} 1'];
    for (const [id, name, type, was, ms, up] of mons) {
      const st = (state.monitors && state.monitors[name]) ?? was;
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
      const full = 'PVE:root@pam:6750AB12::sig+/=';
      const half = 'PVE:root@pam:6750AB00:!tfa!%7B%22totp%22%3Atrue%7D::half';
      if (f.get('username') !== PVE_LOGIN.user) return json(res, 401, { data: null });
      // Renewing: a valid ticket stands in for the password
      if (f.get('password') === full) { state.pveRenewals = (state.pveRenewals || 0) + 1; return json(res, 200, { data: { username: PVE_LOGIN.user, ticket: full, CSRFPreventionToken: '6750AB12:csrf' } }); }
      // Two-factor, second step: the half ticket plus "totp:<code>"
      if (f.get('tfa-challenge')) {
        if (f.get('tfa-challenge') !== half || f.get('password') !== 'totp:123456') return json(res, 401, { data: null });
        state.pveLogins++;
        return json(res, 200, { data: { username: PVE_LOGIN.user, ticket: full, CSRFPreventionToken: '6750AB12:csrf' } });
      }
      if (f.get('password') !== PVE_LOGIN.password) return json(res, 401, { data: null });
      if (state.pveTfa) return json(res, 200, { data: { username: PVE_LOGIN.user, ticket: half, CSRFPreventionToken: '6750AB00:csrf' } });
      state.pveLogins++;
      return json(res, 200, { data: { username: PVE_LOGIN.user, ticket: 'PVE:root@pam:6750AB12::sig+/=', CSRFPreventionToken: '6750AB12:csrf' } });
    }
    const who = pveAuth(req, req.method === 'POST');
    if (!who) return json(res, 401, { data: null });
    const tp = /^\/api2\/json(\/nodes\/(\w+)(?:\/(?:lxc|qemu)\/(\d+))?)\/(termproxy|vncproxy)$/.exec(p);
    if (tp && req.method === 'POST') {
      if (tp[3] && !guests.some((g) => String(g.vmid) === tp[3] && g.status === 'running')) return json(res, 500, { data: null });
      const ticket = `PVEVNC:${Math.random().toString(36).slice(2)}::x`;
      const port = 5900 + state.pveTickets.size;
      // The screen's password: Proxmox makes one, and older versions take the ticket itself
      const vnc = tp[4] === 'termproxy' ? '' : REAL ? REAL[3] : state.pveOldVnc ? ticket : `pw${Math.random().toString(36).slice(2, 8)}`;
      state.pveTickets.set(ticket, { user: who, path: tp[1], port, vnc });
      if (vnc) return json(res, 200, { data: { port, ticket, user: who, upid: 'UPID:pve:1:vncproxy', cert: 'x', ...(vnc === ticket ? {} : { password: vnc }) } });
      return json(res, 200, { data: { port: String(port), ticket, user: who, upid: 'UPID:pve:1:termproxy' } });
    }
    if (p === '/__vnc') return json(res, 200, state.vnc || {}); // what the VM's screen got, for the browser test
    if (p === '/api2/json/version') return json(res, 200, { data: { version: '9.1.2', release: '9.1', repoid: 'abc' } });
    if (p === '/api2/json/cluster/resources' && url.searchParams.get('type') === 'vm') return json(res, 200, { data: guests.map((g) => ({ ...g, id: `${g.type}/${g.vmid}` })) });
    if (p === '/api2/json/cluster/resources') return json(res, 200, { data: [
      { type: 'node', node: 'pve', id: 'node/pve', status: 'online', cpu: 0.18, maxcpu: 16, mem: 41e9, maxmem: 64e9, disk: 30e9, maxdisk: 100e9, uptime: 1209600 },
      ...(state.pveOther ? [{ type: 'node', node: 'pve2', id: 'node/pve2', status: state.pveOther }] : []),
      ...guests.map((g) => ({ ...g, id: `${g.type}/${g.vmid}` })),
      { type: 'storage', id: 'storage/pve/local', node: 'pve', storage: 'local', status: 'available', disk: state.pveFull || 38e9, maxdisk: 100e9, shared: 0 },
    ] });
    // Making containers and VMs (New container / New VM on the Servers card)
    if (p === '/api2/json/cluster/nextid') {
      let id = 100;
      while (guests.some((g) => g.vmid === id)) id++;
      return json(res, 200, { data: String(id) });
    }
    if (p === '/api2/json/nodes/pve/storage') return json(res, 200, { data: [
      { storage: 'local', type: 'dir', content: 'iso,vztmpl,backup', active: 1, enabled: 1, avail: 62e9, used: 38e9, total: 100e9, shared: 0 },
      { storage: 'local-lvm', type: 'lvmthin', content: 'rootdir,images', active: 1, enabled: 1, avail: 640e9, used: 260e9, total: 900e9, shared: 0 },
    ] });
    const content = /^\/api2\/json\/nodes\/pve\/storage\/local\/content$/.test(p) ? url.searchParams.get('content') : null;
    if (content === 'vztmpl') return json(res, 200, { data: [{ volid: 'local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst', content: 'vztmpl', format: 'tzst', size: 126e6 }, ...state.pveMade.filter((m) => m.kind === 'download').map((m) => ({ volid: `local:vztmpl/${m.params.template}`, content: 'vztmpl', size: 3e6 }))] });
    if (content === 'iso') return json(res, 200, { data: [{ volid: 'local:iso/ubuntu-24.04.1-live-server-amd64.iso', content: 'iso', format: 'iso', size: 2.7e9 }, { volid: 'local:iso/Win11_24H2_English_x64.iso', content: 'iso', format: 'iso', size: 5.8e9 }] });
    if (p === '/api2/json/nodes/pve/storage/local-lvm/content') return json(res, 200, { data: [] });
    if (p === '/api2/json/nodes/pve/network') return json(res, 200, { data: [{ iface: 'vmbr0', type: 'bridge', active: 1 }, { iface: 'vmbr1', type: 'bridge', active: 1 }] });
    if (p === '/api2/json/nodes/pve/aplinfo' && req.method === 'GET') return json(res, 200, { data: [
      { type: 'lxc', section: 'system', os: 'debian-12', template: 'debian-12-standard_12.7-1_amd64.tar.zst', headline: 'Debian 12 Bookworm (standard)' },
      { type: 'lxc', section: 'system', os: 'alpine', template: 'alpine-3.22-default_20250617_amd64.tar.xz', headline: 'Alpine Linux 3.22' },
      { type: 'lxc', section: 'system', os: 'ubuntu-24.04', template: 'ubuntu-24.04-standard_24.04-2_amd64.tar.zst', headline: 'Ubuntu 24.04 Noble (standard)' },
      { type: 'lxc', section: 'turnkeylinux', os: 'debian-12', template: 'debian-12-turnkey-wordpress_18.0-1_amd64.tar.gz', headline: 'TurnKey WordPress' },
    ] });
    const pveTask = (kind) => `UPID:pve:0001${String(state.pveMade.length).padStart(4, '0')}:00ABCDEF:6750AB12:${kind}:${state.pveMade.length}:root@pam!signalbox:`;
    const deny = (path, priv) => { res.writeHead(403, `Permission check failed (${path}, ${priv})`, { 'Content-Type': 'application/json' }); res.end('{"data":null}'); };
    if (req.method === 'POST' && p === '/api2/json/nodes/pve/aplinfo') {
      const f = Object.fromEntries(new URLSearchParams(await body(req)));
      state.pveMade.push({ kind: 'download', node: 'pve', params: f });
      return json(res, 200, { data: pveTask('download') });
    }
    const make = /^\/api2\/json\/nodes\/(\w+)\/(lxc|qemu)$/.exec(p);
    if (make && req.method === 'POST') {
      const f = Object.fromEntries(new URLSearchParams(await body(req)));
      if (state.pveDeny) return deny(`/vms/${f.vmid}`, 'VM.Allocate');
      if (!f.force && guests.some((g) => String(g.vmid) === f.vmid)) { res.writeHead(500, `${make[2] === 'lxc' ? 'CT' : 'VM'} ${f.vmid} already exists on node 'pve'`, { 'Content-Type': 'application/json' }); return res.end('{"data":null}'); }
      if (make[2] === 'lxc' && f.features && state.pveNoFeatures) { res.writeHead(403, 'changing feature flags (except nesting) is only allowed for root@pam', { 'Content-Type': 'application/json' }); return res.end('{"data":null}'); }
      if (f.restore || f.archive) { state.pveDid.push(['restore', make[2], f]); return json(res, 200, { data: pveTask('vzrestore') }); }
      if (make[2] === 'lxc' && f.hostname && !/^[a-z0-9.-]+$/i.test(f.hostname)) return json(res, 400, { data: null, errors: { hostname: 'value does not match the regex pattern' } });
      state.pveMade.push({ kind: make[2], node: make[1], params: f });
      const upid = pveTask(make[2] === 'lxc' ? 'vzcreate' : 'qmcreate');
      if (state.pveFailTask) { state.pveFailTask = false; state.pveFailed = upid; return json(res, 200, { data: upid }); }
      guests.push({ type: make[2], vmid: Number(f.vmid), name: f.hostname || f.name, node: make[1], status: 'stopped', cpu: 0, maxcpu: Number(f.cores), mem: 0, maxmem: Number(f.memory) * 1048576, uptime: 0 });
      return json(res, 200, { data: upid });
    }
    const clone = /^\/api2\/json\/nodes\/(\w+)\/qemu\/(\d+)\/clone$/.exec(p);
    if (clone && req.method === 'POST') {
      const f = Object.fromEntries(new URLSearchParams(await body(req)));
      state.pveMade.push({ kind: 'clone', node: clone[1], from: Number(clone[2]), params: f });
      guests.push({ type: 'qemu', vmid: Number(f.newid), name: f.name, node: clone[1], status: 'stopped', cpu: 0, maxcpu: 2, mem: 0, maxmem: 2147483648, uptime: 0 });
      return json(res, 200, { data: pveTask('qmclone') });
    }
    // Looking after one machine or node (services/pveguest.js). Every change is kept in state.pveDid.
    const did = state.pveDid;
    const pveRow = (type, id, extra = {}) => ({ upid: `UPID:pve:00010001:00ABCDEF:6750AB12:${type}:${id}:root@pam:`, node: 'pve', type, id: String(id), user: 'root@pam', starttime: Math.floor(Date.now() / 1000) - 7200, endtime: Math.floor(Date.now() / 1000) - 7100, status: 'OK', ...extra });
    if (p === '/api2/json/cluster/tasks') return json(res, 200, { data: [pveRow('vncproxy', 100, { status: 'connection timed out' }), ...(state.pveTasks || []).map((t) => pveRow(t.type, t.id, t))] });
    if (p === '/api2/json/cluster/backup-info/not-backed-up') return json(res, 200, { data: [{ vmid: 111, type: 'lxc', name: 'old-test' }] });
    if (p === '/api2/json/nodes/pve/tasks') {
      const all = [pveRow('vzdump', 110), pveRow('qmstart', 100, { upid: 'UPID:pve:00010002:00ABCDEF:6750AB12:qmstart:100:root@pam:' }), pveRow('vzdump', 100, { upid: 'UPID:pve:FA11ED00:00ABCDEF:6750AB12:vzdump:100:root@pam:', status: 'job errors' })];
      const id = url.searchParams.get('vmid');
      return json(res, 200, { data: all.filter((t) => (!id || t.id === id) && (url.searchParams.get('errors') !== '1' || t.status !== 'OK')) });
    }
    if (p === '/api2/json/nodes/pve/status') {
      if (req.method === 'POST') { did.push(['node', Object.fromEntries(new URLSearchParams(await body(req)))]); return json(res, 200, { data: null }); }
      return json(res, 200, { data: { pveversion: 'pve-manager/9.1.2/abcdef', 'current-kernel': { release: '6.17.2-1-pve' }, cpuinfo: { model: 'AMD Ryzen 7 5700G' }, loadavg: ['0.42', '0.51', '0.60'], swap: { used: 1e9, total: 8e9 } } });
    }
    if (p === '/api2/json/nodes/pve2/wakeonlan' && req.method === 'POST') { did.push(['wake', 'pve2']); return json(res, 200, { data: 'aa:bb:cc:dd:ee:ff' }); }
    if (p === '/api2/json/nodes/pve/apt/update') return json(res, 200, { data: [{ Package: 'pve-manager', OldVersion: '9.1.2', Version: '9.1.4' }, { Package: 'libssl3t64', OldVersion: '3.5.1-1', Version: '3.5.4-1' }] });
    if (/^\/api2\/json\/nodes\/pve\/(?:(?:qemu|lxc)\/\d+\/)?rrddata$/.test(p)) {
      const now = Math.floor(Date.now() / 60000) * 60;
      const guest = /(qemu|lxc)/.test(p);
      return json(res, 200, { data: Array.from({ length: 180 }, (_, i) => (i > 40 && i < 50 ? { time: now - (180 - i) * 60 } : { time: now - (180 - i) * 60, cpu: 0.08 + 0.05 * Math.sin(i / 9) + (i % 37 === 0 ? 0.2 : 0), [guest ? 'mem' : 'memused']: 1.1e9 + 2e8 * Math.sin(i / 20), [guest ? 'maxmem' : 'memtotal']: guest ? 8.59e9 : 64e9, netin: 40000 + 30000 * Math.sin(i / 5), netout: 9000 + 6000 * Math.cos(i / 7) })) });
    }
    const one = /^\/api2\/json\/nodes\/pve\/(qemu|lxc)\/(\d+)\/(.+)$/.exec(p);
    if (one && guests.some((g) => String(g.vmid) === one[2])) {
      const g = guests.find((x) => String(x.vmid) === one[2]);
      const snaps = (state.pveSnaps[g.vmid] = state.pveSnaps[g.vmid] || []);
      const f = req.method === 'GET' || req.method === 'DELETE' ? {} : null;
      const read = async () => f || Object.fromEntries(new URLSearchParams(await body(req)));
      const upid = (type) => `UPID:pve:${String(did.length).padStart(8, '0')}:00ABCDEF:6750AB12:${type}:${g.vmid}:root@pam!signalbox:`;
      if (one[3] === 'config' && req.method === 'GET') return json(res, 200, { data: one[1] === 'lxc'
        ? { hostname: g.name, cores: 4, memory: 8192, swap: 512, ostype: 'debian', onboot: 1, rootfs: `local-lvm:vm-${g.vmid}-disk-0,size=16G`, mp0: '/tank/media,mp=/media', description: 'Runs SignalBox\n', ...state.pveCfg[g.vmid] }
        : { name: g.name, cores: 1, sockets: 2, memory: '4096', ostype: 'l26', scsi0: `local-lvm:vm-${g.vmid}-disk-0,iothread=1,size=32G`, ide2: 'none,media=cdrom', ...state.pveCfg[g.vmid] } });
      if (one[3] === 'config' && req.method === 'PUT' && one[1] === 'lxc') { const b = await read(); did.push(['config', g.vmid, b]); state.pveCfg[g.vmid] = { ...state.pveCfg[g.vmid], ...b }; return json(res, 200, { data: null }); }
      if (one[3] === 'feature') return json(res, 200, { data: { hasFeature: g.vmid === 111 ? 0 : 1 } });
      if (one[3] === 'interfaces') return json(res, 200, { data: [{ name: 'lo', inet: '127.0.0.1/8' }, { name: 'eth0', inet: '192.168.1.60/24', inet6: 'fe80::1/64' }, { name: 'docker0', inet: '172.17.0.1/16' }] });
      if (one[3] === 'agent/network-get-interfaces') return json(res, 200, { data: { result: [{ name: 'lo', 'ip-addresses': [{ 'ip-address': '127.0.0.1' }] }, { name: 'enp6s18', 'ip-addresses': [{ 'ip-address': '192.168.1.61' }] }] } });
      if (one[3] === 'snapshot' && req.method === 'GET') return json(res, 200, { data: [...snaps, { name: 'current', description: 'You are here!', ...(snaps.length ? { parent: snaps.at(-1).name } : {}) }] });
      if (one[3] === 'snapshot' && req.method === 'POST') { const b = await read(); did.push(['snapshot', g.vmid, b]); snaps.push({ name: b.snapname, description: b.description, snaptime: Math.floor(Date.now() / 1000), vmstate: Number(b.vmstate || 0) }); return json(res, 200, { data: upid('vzsnapshot') }); }
      const sn = /^snapshot\/([\w-]+)(\/rollback)?$/.exec(one[3]);
      if (sn && req.method !== 'GET') {
        const b = await read();
        did.push([sn[2] ? 'rollback' : 'delsnapshot', g.vmid, sn[1], b]);
        if (!sn[2]) state.pveSnaps[g.vmid] = snaps.filter((s) => s.name !== sn[1]);
        return json(res, 200, { data: upid('vzrollback') });
      }
      if (one[3] === 'resize' && req.method === 'PUT') { did.push(['resize', g.vmid, await read()]); return json(res, 200, { data: upid('resize') }); }
      if (one[3] === 'migrate' && req.method === 'POST') { did.push(['migrate', g.vmid, await read()]); return json(res, 200, { data: upid('vzmigrate') }); }
    }
    if (p === '/api2/json/nodes/pve/vzdump' && req.method === 'POST') {
      const b = Object.fromEntries(new URLSearchParams(await body(req)));
      did.push(['vzdump', b]);
      state.pveBackups.unshift({ volid: `local:backup/vzdump-lxc-${b.vmid}-2026_12_29-12_00_0${state.pveBackups.length}.tar.zst`, vmid: Number(b.vmid), ctime: Math.floor(Date.now() / 1000), size: 2.1e9, notes: 'made with SignalBox' });
      const u = `UPID:pve:B0${String(did.length).padStart(6, '0')}:00ABCDEF:6750AB12:vzdump:${b.vmid}:root@pam!signalbox:`;
      state.pveSlow = { upid: u, looks: 2 };
      return json(res, 200, { data: u });
    }
    if (p === '/api2/json/nodes/pve/storage/local/content' && url.searchParams.get('content') === 'backup') return json(res, 200, { data: state.pveBackups.filter((b) => String(b.vmid) === url.searchParams.get('vmid')) });
    if (p.startsWith('/api2/json/nodes/pve/storage/local/content/') && req.method === 'DELETE') {
      const v = decodeURIComponent(p.split('/content/')[1]);
      did.push(['delbackup', v]);
      state.pveBackups = state.pveBackups.filter((b) => b.volid !== v);
      return json(res, 200, { data: 'UPID:pve:00010009:00ABCDEF:6750AB12:imgdel::root@pam!signalbox:' });
    }
    const cfg = /^\/api2\/json\/nodes\/(\w+)\/qemu\/(\d+)\/config$/.exec(p);
    if (cfg && req.method === 'PUT') {
      state.pveMade.push({ kind: 'config', node: cfg[1], vmid: Number(cfg[2]), params: Object.fromEntries(new URLSearchParams(await body(req))) });
      return json(res, 200, { data: null });
    }
    const task = /^\/api2\/json\/nodes\/(\w+)\/tasks\/([^/]+)\/(status|log)$/.exec(p);
    if (task) {
      const upid = decodeURIComponent(task[2]);
      const slow = state.pveSlow && state.pveSlow.upid === upid ? state.pveSlow : null;
      if (slow && slow.looks > 0) {
        if (task[3] === 'log') return json(res, 200, { total: 2, data: [{ n: 1, t: 'INFO: starting new backup job' }, { n: 2, t: 'INFO:  42% (6.7 GiB of 16.0 GiB) in 12s' }] });
        slow.looks -= 1;
        return json(res, 200, { data: { upid, status: 'running', starttime: Math.floor(Date.now() / 1000) - 12 } });
      }
      const failed = upid === state.pveFailed || upid.includes('FA11ED');
      if (task[3] === 'log') return json(res, 200, { data: [{ n: 1, t: 'Logical volume "vm-120-disk-0" created.' }, { n: 2, t: 'unable to create CT 120 - no space left on device' }, { n: 3, t: 'TASK ERROR: unable to create CT 120 - no space left on device' }] });
      return json(res, 200, { data: { upid, status: 'stopped', exitstatus: failed ? 'unable to create CT 120 - no space left on device' : 'OK' } });
    }
    const act = /^\/api2\/json\/nodes\/(\w+)\/(qemu|lxc)\/(\d+)\/status\/(start|shutdown|reboot|stop)$/.exec(p);
    if (act && req.method === 'POST') {
      state.proxmoxActions.push(`${act[2]}/${act[3]}/${act[4]}`);
      const g = guests.find((x) => String(x.vmid) === act[3]);
      if (g && act[4] === 'start') g.status = 'running';
      if (g && (act[4] === 'shutdown' || act[4] === 'stop')) g.status = 'stopped';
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
    const m = /^\/api2\/json(\/nodes\/\w+(?:\/(?:lxc|qemu)\/\d+)?)\/vncwebsocket$/.exec(url.pathname);
    const who = pveAuth(req, false);
    const t = state.pveTickets.get(url.searchParams.get('vncticket') || '');
    if (!m || !who || !t || t.path !== m[1] || String(t.port) !== url.searchParams.get('port')) return ws.refuse(socket, 401, 'Unauthorized');
    if (req.headers['sec-websocket-protocol'] !== 'binary') return ws.refuse(socket, 400, 'Bad Request');
    const c = ws.accept(req, socket, head, 'binary');
    if (!c) return;
    if (t.vnc) { state.pveTickets.delete(url.searchParams.get('vncticket')); pretendScreen(c, t.vnc, state); return; }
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
const hsRgb = (hue, sat) => [5, 3, 1].map((n) => { const k = (n + hue / 60) % 6; return Math.round(255 * (1 - (sat / 100) * Math.max(0, Math.min(k, 4 - k, 1)))); });
function homeAssistantHandler(state) {
  const ents = {
    'alarm_control_panel.house': { state: 'disarmed', attributes: { friendly_name: 'Alarm', code_format: 'number', code_arm_required: false, supported_features: 3 } },
    'light.kitchen': { state: 'on', attributes: { friendly_name: 'Kitchen', brightness: 191, supported_color_modes: ['color_temp', 'hs'], color_mode: 'color_temp', color_temp_kelvin: 2700, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500, hs_color: [28.391, 65.659], rgb_color: [255, 167, 88] } },
    'scene.movie_night': { state: 'unknown', attributes: { friendly_name: 'Movie night' } },
    'scene.bright': { state: '2026-12-30T01:00:00+00:00', attributes: { friendly_name: 'Bright' } },
    'scene.gone': { state: 'unavailable', attributes: { friendly_name: 'Gone' } },
    'script.good_night': { state: 'off', attributes: { friendly_name: 'Good night' } },
    'script.open_garage': { state: 'off', attributes: { friendly_name: 'Open the garage' } },
    'script.helper': { state: 'off', attributes: { friendly_name: 'Helper' } },
    'vacuum.rosie': { state: 'docked', attributes: { friendly_name: 'Rosie', supported_features: 13116, fan_speed_list: ['quiet', 'standard', 'max'], fan_speed: 'standard' } },
    'sensor.rosie_battery': { state: '86', attributes: { friendly_name: 'Rosie Battery', device_class: 'battery' } },
    'switch.rosie_child_lock': { state: 'off', attributes: { friendly_name: 'Rosie Child lock' } },
    'light.porch': { state: 'off', attributes: { friendly_name: 'Porch', supported_color_modes: ['onoff'] } },
    'light.broken': { state: 'unavailable', attributes: { friendly_name: 'Broken bulb' } },
    'lock.front_door': { state: 'locked', attributes: { friendly_name: 'Front door' } },
    'cover.garage_door': { state: 'closed', attributes: { friendly_name: 'Garage door', device_class: 'garage' } },
    'cover.blinds': { state: 'open', attributes: { friendly_name: 'Blinds', device_class: 'blind', supported_features: 15, current_position: 60 } },
    'cover.side_door': { state: 'closed', attributes: { friendly_name: 'Side door', supported_features: 3 } },
    'media_player.living_room_tv': { state: 'playing', attributes: { friendly_name: 'Living Room TV', device_class: 'tv', supported_features: 24505 + 131072, app_name: 'SignalBox', source: 'SignalBox', source_list: ['Home', 'Hulu', 'Netflix', 'SignalBox', 'YouTube'], entity_picture: '/api/media_player_proxy/media_player.living_room_tv?token=mock-picture-token&cache=1' } },
    'remote.living_room_tv': { state: 'on', attributes: { friendly_name: 'Living Room TV' } },
    'media_player.bedroom_tv': { state: 'off', attributes: { friendly_name: 'Bedroom TV', device_class: 'tv', supported_features: 24505 + 131072, source_list: ['Home', 'Netflix'] } },
    'remote.bedroom_roku': { state: 'off', attributes: { friendly_name: 'Bedroom TV' } },
    'media_player.kitchen_speaker': { state: 'playing', attributes: { friendly_name: 'Kitchen speaker', device_class: 'speaker', supported_features: 16437, volume_level: 0.35, is_volume_muted: false, media_title: 'Paranoid Android', media_artist: 'Radiohead' } },
    'media_player.kitchen_echo': { state: 'idle', attributes: { friendly_name: 'Kitchen Echo', device_class: 'speaker', supported_features: 5132, volume_level: 0.4, is_volume_muted: false } },
    'notify.kitchen_echo_speak': { state: 'unknown', attributes: { friendly_name: 'Kitchen Echo Speak' } },
    'media_player.everywhere': { state: 'idle', attributes: { friendly_name: 'Everywhere', device_class: 'speaker', supported_features: 5132, volume_level: 0.3 } },
    'notify.everywhere_announce': { state: 'unknown', attributes: { friendly_name: 'Everywhere Announce' } },
    'button.me_example_com_lights_off_at_sunrise': { state: 'unknown', attributes: { friendly_name: 'me@example.com Lights off at sunrise' } },
    'button.me_example_com_movie_time': { state: 'unknown', attributes: { friendly_name: 'me@example.com Movie time' } },
    'button.kitchen_echo_restart': { state: 'unknown', attributes: { friendly_name: 'Kitchen Echo Restart', device_class: 'restart' } },
    'notify.office_echo_speak': { state: 'unknown', attributes: { friendly_name: 'Office Echo Speak' } },
    'switch.office_echo_do_not_disturb': { state: 'off', attributes: { friendly_name: 'Office Echo Do not disturb' } },
    'media_player.den_dot': { state: 'idle', attributes: { friendly_name: 'Den Dot', supported_features: 22461 } },
    'media_player.tanners_alexa_apps': { state: 'idle', attributes: { friendly_name: "Tanner's Alexa Apps", supported_features: 22461 } },
    'media_player.pixel_phone': { state: 'idle', attributes: { friendly_name: 'Pixel phone', supported_features: 1 } },
    'switch.coffee_maker': { state: 'on', attributes: { friendly_name: 'Coffee maker', device_class: 'outlet' } },
    'switch.christmas_tree': { state: 'off', attributes: { friendly_name: 'Christmas tree' } },
    'switch.driveway_motion_detection': { state: 'on', attributes: { friendly_name: 'Driveway Motion detection' } },
    'input_boolean.guest_mode': { state: 'off', attributes: { friendly_name: 'Guest mode' } },
    'sensor.bedroom_temperature': { state: '70.64', attributes: { friendly_name: 'Bedroom Temperature', device_class: 'temperature', unit_of_measurement: '°F' } },
    'sensor.bedroom_humidity': { state: '45', attributes: { friendly_name: 'Bedroom Humidity', device_class: 'humidity', unit_of_measurement: '%' } },
    'sensor.server_cpu_temperature': { state: '122', attributes: { friendly_name: 'Server CPU Temperature', device_class: 'temperature', unit_of_measurement: '°F' } },
    'climate.hallway': { state: 'heat', attributes: { friendly_name: 'Thermostat', hvac_action: 'heating', current_temperature: 68, temperature: 70, min_temp: 50, max_temp: 90, target_temp_step: 1 } },
    'camera.driveway': { state: 'idle', attributes: { friendly_name: 'Driveway' } },
    'camera.living_room': { state: 'idle', attributes: { friendly_name: 'Living Room' } },
    'sensor.junk': { state: '3', attributes: {} },
    'fan.living_room': { state: 'on', attributes: { friendly_name: 'Living Room Fan', percentage: 50 } },
    'binary_sensor.back_door': { state: 'on', attributes: { friendly_name: 'Back door', device_class: 'door' } },
    'binary_sensor.office_window': { state: 'off', attributes: { friendly_name: 'Office window', device_class: 'window' } },
    'binary_sensor.smoke_hall': { state: 'off', attributes: { friendly_name: 'Hall smoke', device_class: 'smoke' } },
    'binary_sensor.back_door_malfunction': { state: 'off', attributes: { friendly_name: 'Back Door Malfunction', device_class: 'safety' } },
    'binary_sensor.back_door_trouble': { state: 'off', attributes: { friendly_name: 'Back Door Trouble', device_class: 'problem' } },
    'binary_sensor.garage_door_trouble': { state: 'on', attributes: { friendly_name: 'Garage Door Trouble', device_class: 'problem' } },
    'sensor.porch_sensor_battery': { state: '12', attributes: { friendly_name: 'Porch sensor battery', device_class: 'battery' } },
  };
  ents['climate.hallway'].attributes.hvac_modes = ['off', 'heat', 'cool', 'heat_cool'];
  return async (req, res, url) => {
    if (req.headers.authorization !== `Bearer ${KEYS.homeassistant}`) return json(res, 401, { message: 'Unauthorized' });
    const p = url.pathname;
    // Tests only: change what a pretend thing says, as if it happened in the house
    if (p === '/__set' && req.method === 'POST') { const b = JSON.parse(await body(req)); Object.assign(ents[b.id].attributes, b.attributes || {}); if (b.state) ents[b.id].state = b.state; if ('silent' in b) state.haSilent = b.silent; return json(res, 200, {}); }
    if (p === '/api/config') return json(res, 200, { version: '2026.12.2', location_name: 'Home' });
    if (p === '/api/states') return json(res, 200, Object.entries(ents).map(([entity_id, e]) => ({ entity_id, ...e })));
    if (p.startsWith('/api/logbook/')) return json(res, 200, [
      { when: new Date(Date.now() - 3600000).toISOString(), name: 'Front door', message: 'was locked', entity_id: 'lock.front_door' },
      { when: new Date(Date.now() - 600000).toISOString(), name: 'Back door', message: 'was opened', entity_id: 'binary_sensor.back_door' },
      { when: new Date(Date.now() - 7200000).toISOString(), name: 'Office window', state: 'off', entity_id: 'binary_sensor.office_window' },
      { when: new Date(Date.now() - 7300000).toISOString(), name: 'Office window', state: 'on', entity_id: 'binary_sensor.office_window' },
      { when: new Date(Date.now() - 300000).toISOString(), name: 'Not on the card', message: 'changed', entity_id: 'sensor.junk' },
    ]);
    const pic = /^\/api\/media_player_proxy\/(media_player\.\w+)$/.exec(p);
    if (pic) return url.searchParams.get('token') === 'mock-picture-token' ? png(res, pic[1], true) : json(res, 401, {});
    const cam = /^\/api\/camera_proxy\/(camera\.\w+)$/.exec(p);
    if (cam) { state.haCamSize = url.search; return png(res, cam[1], true); }
    const sv = /^\/api\/services\/(\w+)\/(\w+)$/.exec(p);
    if (sv && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      state.haCalls.push(`${sv[1]}.${sv[2]} ${JSON.stringify(b)}`);
      if (sv[1] === 'alarm_control_panel') {
        const e = ents[b.entity_id];
        const arm = sv[2] !== 'alarm_disarm';
        // A wrong code: HA's own panels answer 400 and say so; some brands say nothing and just don't change
        if (b.code !== '1234' && (!arm || e.attributes.code_arm_required)) {
          return state.haSilent ? json(res, 200, []) : json(res, 400, { message: `Invalid alarm code provided: ${b.code}` });
        }
        const to = arm ? sv[2].replace('alarm_arm_', 'armed_') : 'disarmed';
        if (!arm) e.state = to;
        else { e.state = 'arming'; setTimeout(() => { if (e.state === 'arming') e.state = to; }, state.haArmMs ?? 3000); }
        return json(res, 200, []);
      }
      if (state.haAlexaDown && sv[1] === 'alexa_devices') return json(res, 500, { message: 'Server got itself in trouble' });
      const ids = [].concat(b.entity_id);
      for (const id of ids) {
        const e = ents[id];
        if (!e) continue;
        if (sv[2] === 'toggle') e.state = e.state === 'on' ? 'off' : 'on';
        if (sv[2] === 'turn_off') e.state = 'off';
        if (sv[1] === 'media_player' && sv[2] === 'turn_on') e.state = 'idle';
        else if (sv[1] === 'scene') e.state = new Date().toISOString();
        else if (sv[2] === 'turn_on') {
          e.state = 'on';
          if (b.brightness_pct) e.attributes.brightness = Math.round((b.brightness_pct / 100) * 255);
          if (b.hs_color) Object.assign(e.attributes, { color_mode: 'hs', hs_color: b.hs_color, rgb_color: hsRgb(...b.hs_color), color_temp_kelvin: null });
          if (b.color_temp_kelvin) Object.assign(e.attributes, { color_mode: 'color_temp', color_temp_kelvin: b.color_temp_kelvin, rgb_color: b.color_temp_kelvin > 4500 ? [235, 238, 255] : [255, 167, 88] });
        }
        if (sv[1] === 'vacuum') {
          const to = { start: 'cleaning', pause: 'paused', stop: 'idle', return_to_base: 'returning' }[sv[2]];
          if (to) e.state = to;
          if (b.fan_speed) e.attributes.fan_speed = b.fan_speed;
        }
        if (sv[2] === 'lock' || sv[2] === 'unlock') e.state = `${sv[2]}ed`;
        if (sv[2] === 'open_cover') e.state = 'open';
        if (sv[2] === 'close_cover') e.state = 'closed';
        // Like a cloud thermostat (Nest, ecobee): HA answers at once but reports the new set point a few seconds later
        if (sv[2] === 'set_temperature') setTimeout(() => { e.attributes.temperature = b.temperature; }, state.haLagMs ?? 3000);
        if (sv[2] === 'media_play_pause') e.state = e.state === 'playing' ? 'paused' : 'playing';
        if (sv[2] === 'volume_set') e.attributes.volume_level = b.volume_level;
        if (sv[2] === 'volume_mute') e.attributes.is_volume_muted = b.is_volume_muted;
        if (sv[2] === 'select_source') Object.assign(e.attributes, { source: b.source, app_name: b.source });
        if (sv[2] === 'set_cover_position') { e.attributes.current_position = b.position; e.state = b.position ? 'open' : 'closed'; }
        if (sv[2] === 'set_hvac_mode') e.state = b.hvac_mode;
      }
      return json(res, 200, []);
    }
    return json(res, 404, { message: 'Not found' });
  };
}

// Home Assistant's WebSocket, only for its list of which device and integration each entity belongs to
function homeAssistantUpgrade(state) {
  const roku = (n) => ({ pl: 'roku', di: `dev-${n}` });
  const entities = Object.entries({
    'media_player.living_room_tv': roku('living'), 'remote.living_room_tv': roku('living'), 'media_player.bedroom_tv': roku('bedroom'), 'remote.bedroom_roku': roku('bedroom'),
    'switch.coffee_maker': { pl: 'tplink', di: 'dev-coffee' }, 'switch.christmas_tree': { pl: 'zha', di: 'dev-tree' }, 'camera.driveway': { pl: 'onvif', di: 'dev-cam' },
    'switch.driveway_motion_detection': { pl: 'onvif', di: 'dev-cam', ec: 0 }, 'sensor.bedroom_temperature': { pl: 'zha', di: 'dev-bed' }, 'sensor.bedroom_humidity': { pl: 'zha', di: 'dev-bed' },
    'sensor.server_cpu_temperature': { pl: 'glances', di: 'dev-server' },
    'media_player.kitchen_echo': { pl: 'alexa_devices', di: 'dev-echo1' }, 'notify.kitchen_echo_speak': { pl: 'alexa_devices', di: 'dev-echo1' },
    'media_player.everywhere': { pl: 'alexa_devices', di: 'dev-all' }, 'notify.everywhere_announce': { pl: 'alexa_devices', di: 'dev-all' },
    'button.me_example_com_lights_off_at_sunrise': { pl: 'alexa_devices', di: 'dev-account', en: 'Lights off at sunrise' }, 'button.me_example_com_movie_time': { pl: 'alexa_devices', di: 'dev-account' },
    'button.kitchen_echo_restart': { pl: 'alexa_devices', di: 'dev-echo1', ec: 0 },
    'notify.office_echo_speak': { pl: 'alexa_devices', di: 'dev-echo2' }, 'switch.office_echo_do_not_disturb': { pl: 'alexa_devices', di: 'dev-echo2' },
    'script.helper': { pl: 'script', hb: true }, 'vacuum.rosie': { pl: 'roborock', di: 'dev-rosie' }, 'sensor.rosie_battery': { pl: 'roborock', di: 'dev-rosie', ec: 1 }, 'switch.rosie_child_lock': { pl: 'roborock', di: 'dev-rosie' },
    'media_player.den_dot': { pl: 'alexa_media', di: 'dev-dot' }, 'media_player.tanners_alexa_apps': { pl: 'alexa_media', di: 'dev-apps' },
  }).map(([ei, x]) => ({ ei, ...x }));
  return (req, socket, head) => {
    if (req.url !== '/api/websocket' || state.haNoSocket) return ws.refuse(socket, 404, 'Not Found');
    const c = ws.accept(req, socket, head);
    if (!c) return;
    let ok = false;
    c.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.12.2' }));
    c.on('message', (text) => {
      const m = JSON.parse(text);
      if (m.type === 'auth') { ok = m.access_token === KEYS.homeassistant; return c.send(JSON.stringify({ type: ok ? 'auth_ok' : 'auth_invalid' })); }
      if (ok && m.type === 'config/entity_registry/list_for_display') c.send(JSON.stringify({ id: m.id, type: 'result', success: true, result: { entity_categories: { 0: 'config', 1: 'diagnostic' }, entities } }));
    });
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

// Mom's Plex: the key to her whole account (SignalBox must not keep it), and the key to this server as her
export const MOM_PLEX = { account: 'mom-account-token', server: 'mom-server-token' };

// Stands in for plex.tv's sign-in. A test "signs in" by putting a token on the pin.
function plexTvHandler(state) {
  return (req, res, url) => {
    const p = url.pathname;
    const pins = state.watch.plexTvPins;
    const client = req.headers['x-plex-client-identifier'];
    if (p === '/api/v2/pins' && req.method === 'POST') {
      if (!client || !req.headers['x-plex-product'] || url.searchParams.get('strong') !== 'true') return json(res, 400, {});
      const id = 7000 + pins.size;
      pins.set(id, { client, authToken: null });
      return json(res, 201, { id, code: `code-${id}`, authToken: null });
    }
    const pin = /^\/api\/v2\/pins\/(\d+)$/.exec(p);
    if (pin) { const x = pins.get(Number(pin[1])); return x && x.client === client ? json(res, 200, { id: Number(pin[1]), authToken: x.authToken }) : json(res, 404, {}); }
    const who = { [MOM_PLEX.account]: 'momflix', 'stranger-token': 'stranger', 'owner-token': 'tannerplex' }[req.headers['x-plex-token']];
    if (!who) return json(res, 401, {});
    if (p === '/api/v2/user') return json(res, 200, { id: 5, uuid: `uuid-${who}`, username: who });
    if (p === '/api/v2/resources') return json(res, 200, [{ name: 'Someone else\'s', clientIdentifier: 'other', accessToken: 'nope' }, ...(who === 'momflix' ? [{ name: 'Home', clientIdentifier: 'mock', accessToken: MOM_PLEX.server, owned: false }] : who === 'tannerplex' ? [{ name: 'Home', clientIdentifier: 'mock', accessToken: KEYS.plex, owned: true }] : [])]);
    return json(res, 404, {});
  };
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

const SHELF = { li_1: '1', li_2: '2', li_3: '10' }; // their numbers in the series, which aren't in order as text
const BOOK = (id) => ({
  id, libraryId: 'lib_books', mediaType: 'book', addedAt: Date.now() - 86400000,
  media: {
    duration: 60,
    metadata: { title: { li_1: 'Project Hail Mary', li_2: 'Dungeon Crawler Carl', li_3: 'The Hobbit' }[id], authorName: { li_1: 'Andy Weir', li_2: 'Matt Dinniman', li_3: 'J.R.R. Tolkien' }[id], narratorName: 'Ray Porter', description: '<p>A lone astronaut must save the earth &amp; himself.</p>', publishedYear: '2021', genres: ['Science Fiction'], seriesName: `The Long Shelf #${SHELF[id]}`, series: [{ id: 'se_1', name: 'The Long Shelf', sequence: SHELF[id] }] },
    // The Hobbit says it's Opus, which a Roku can't play, and has no chapters
    audioFiles: ['ino1', 'ino2'].map((ino, i) => ({ index: i + 1, ino, duration: 30, ...(id === 'li_3' ? { codec: 'opus', mimeType: 'audio/ogg' } : { codec: 'mp3', mimeType: 'audio/mpeg' }) })),
    chapters: id === 'li_3' ? [] : [{ id: 0, start: 0, end: 15, title: 'Chapter 1' }, { id: 1, start: 15, end: 30, title: 'Chapter 2' }, { id: 2, start: 30, end: 45, title: 'Chapter 3' }, { id: 3, start: 45, end: 60, title: 'Chapter 4' }],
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

// Two podcasts, for the tests that ask for them (state.pods). The files are the books' own, 30 seconds each.
const ep = (id, title, ago, more = {}) => ({ id, title, subtitle: null, description: null, season: null, episode: null, publishedAt: Date.now() - ago * DAY, addedAt: Date.now() - DAY, duration: 30, chapters: [], audioFile: { ino: 'ino1', duration: 30, codec: 'mp3', mimeType: 'audio/mpeg' }, ...more });
const PODS = {
  pod_1: { title: 'Signal Path', author: 'Ada Reyes', type: 'episodic', description: '<p>A weekly show about radios &amp; the people who build them.</p><p>New on Mondays.</p>', genres: ['Technology'],
    // Not in order, as Audiobookshelf sends them
    episodes: [ep('ep_2', 'Two antennas, one roof', 9, { chapters: [{ id: 0, start: 0, end: 10, title: 'Hello' }, { id: 1, start: 10, end: 30, title: 'The roof' }] }), ep('ep_1', 'Why we started', 16), ep('ep_3', 'The \u201cquiet\u201d band', 2, { subtitle: 'What lives below 30 MHz', description: '<p>We listen to the <b>quiet</b> band.</p><ul><li>Beacons</li><li>Time signals</li></ul><script>alert(1)</script><p>Thanks &#38; see you</p>' }), ep('ep_4', 'Still downloading', 1, { audioFile: null })] },
  pod_2: { title: 'Night Radio', author: 'Sam Okafor', type: 'serial', description: 'A story in parts.', genres: [],
    // Put there by hand: no dates, so their numbers say the order
    episodes: [ep('n_10', 'Part 10', 0, { publishedAt: null, episode: '10' }), ep('n_2', 'Part 2', 0, { publishedAt: null, episode: '2' }), ep('n_1', 'Part 1', 0, { publishedAt: null, episode: '1' })] },
};
const POD = (id, full = true) => { const { episodes, ...metadata } = PODS[id]; return { id, libraryId: 'lib_pods', mediaType: 'podcast', addedAt: Date.now() - 20 * DAY, media: { metadata, ...(full ? { episodes } : { numEpisodes: episodes.length }) } }; };

function absHandler(state, media) {
  return (req, res, url) => {
    if (url.pathname === '/status') return json(res, 200, { serverVersion: '2.17.5', isInit: true });
    if (req.headers.authorization !== `Bearer ${KEYS.audiobookshelf}`) return json(res, 401, {});
    const cover = /^\/api\/items\/([\w-]+)\/cover$/.exec(url.pathname);
    if (cover) return png(res, cover[1], true);
    // Whose key it is, and where they are in their books (what 3.0.1 does, checked against the real one)
    const abs = state.abs ||= { id: 'abs-root', username: 'root', progress: [{ libraryItemId: 'li_1', progress: 0.42 }, { libraryItemId: 'li_2', progress: 0.08 }], bookmarks: [], sent: [] };
    if (url.pathname === '/api/me') return json(res, 200, { id: abs.id, username: abs.username, mediaProgress: abs.progress, bookmarks: abs.bookmarks });
    const prog = /^\/api\/me\/progress\/([\w-]+)(?:\/([\w-]+))?$/.exec(url.pathname);
    if (state.pods) {
      const pod = /^\/api\/items\/(pod_\d)(\/file\/ino1)?$/.exec(url.pathname);
      if (pod && !PODS[pod[1]]) return json(res, 404, {});
      if (pod && pod[2]) return media ? sendRange(req, res, join(media.books, 'part1.mp3'), 'audio/mpeg') : json(res, 404, {});
      if (pod) return json(res, 200, POD(pod[1]));
      if (url.pathname === '/api/libraries/lib_pods/items') return json(res, 200, { total: 2, results: ['pod_1', 'pod_2'].map((id) => POD(id, false)) });
      // Without the ones this account has finished, like the real one
      if (url.pathname === '/api/libraries/lib_pods/recent-episodes') return json(res, 200, { episodes: Object.entries(PODS).flatMap(([id, p]) => p.episodes.map((e) => ({ ...e, libraryItemId: id }))).filter((e) => !abs.progress.some((x) => x.episodeId === e.id && x.isFinished)), limit: 100, page: 0 });
      if (url.pathname === '/api/libraries/lib_pods/search') {
        const q = (url.searchParams.get('q') || '').toLowerCase();
        return json(res, 200, { podcast: [], episodes: Object.keys(PODS).flatMap((id) => PODS[id].episodes.filter((e) => e.title.toLowerCase().includes(q)).map((e) => ({ libraryItem: { ...POD(id, false), recentEpisode: e } }))) });
      }
    }
    if (prog && req.method === 'DELETE') {
      const n = abs.progress.length;
      abs.progress = abs.progress.filter((p) => p.id !== prog[1]);
      res.writeHead(abs.progress.length < n ? 200 : 404).end('OK');
      return undefined;
    }
    const mark = /^\/api\/me\/item\/([\w-]+)\/bookmark(?:\/(\d+))?$/.exec(url.pathname);
    if ((prog && req.method === 'PATCH') || mark) {
      let raw = '';
      req.on('data', (d) => { raw += d; });
      req.on('end', () => {
        const b = raw ? JSON.parse(raw) : {};
        const id = (prog || mark)[1];
        const episodeId = (prog && prog[2]) || null;
        if (episodeId ? !(PODS[id] && PODS[id].episodes.some((e) => e.id === episodeId)) : !/^li_\d$/.test(id)) return res.writeHead(404).end('Not Found');
        if (mark) {
          const at = abs.bookmarks.findIndex((x) => x.libraryItemId === id && x.time === (mark[2] ? Number(mark[2]) : b.time));
          if (req.method === 'POST') abs.bookmarks.push({ libraryItemId: id, time: b.time, title: b.title, createdAt: Date.now() });
          else if (at < 0) return res.writeHead(404).end('Not Found');
          else if (req.method === 'DELETE') abs.bookmarks.splice(at, 1);
          else abs.bookmarks[at].title = b.title;
          return res.writeHead(200).end('OK');
        }
        abs.sent.push({ id, ...b });
        let p = abs.progress.find((x) => x.libraryItemId === id && (x.episodeId || null) === episodeId);
        const fresh = !p;
        if (!p) abs.progress.push(p = { id: `p-${id}-${episodeId || ''}${Date.now()}`, libraryItemId: id, episodeId, currentTime: 0, isFinished: false, hideFromContinueListening: false });
        if (b.isFinished === false && p.isFinished) { b.currentTime = 0; b.progress = 0; } // started over, as Audiobookshelf does
        Object.assign(p, b.isFinished ? { isFinished: true, progress: 1 } : { isFinished: false, currentTime: b.currentTime, progress: b.progress, hideFromContinueListening: false }, b.duration ? { duration: b.duration } : {});
        p.lastUpdate = fresh || !b.lastUpdate ? Date.now() : b.lastUpdate;
        return res.writeHead(200).end('OK');
      });
      return undefined;
    }
    if (url.pathname === '/api/libraries') return json(res, 200, { libraries: [{ id: 'lib_books', name: 'Audiobooks', mediaType: 'book' }, ...(state.pods ? [{ id: 'lib_pods', name: 'Podcasts', mediaType: 'podcast' }] : [])] });
    const item = (id, title, author, narrator, duration, ago) => ({ id, addedAt: Date.now() - ago * DAY, media: { duration, metadata: { title, authorName: author, narratorName: narrator } } });
    if (url.pathname === '/api/me/items-in-progress') return json(res, 200, { libraryItems: [item('li_1', 'Project Hail Mary', 'Andy Weir', 'Ray Porter', 58000, 30), item('li_2', 'Dungeon Crawler Carl', 'Matt Dinniman', 'Jeff Hays', 49000, 12)] });
    const one = /^\/api\/items\/(li_\d)$/.exec(url.pathname);
    if (one) return json(res, 200, BOOK(one[1]));
    const f = /^\/api\/items\/(li_\d)\/file\/(ino[12])$/.exec(url.pathname);
    if (f && media) return sendRange(req, res, join(media.books, f[2] === 'ino1' ? 'part1.mp3' : 'part2.mp3'), 'audio/mpeg');
    if (url.pathname === '/api/libraries/lib_books/search') return json(res, 200, { book: ['li_1', 'li_2', 'li_3'].map(BOOK).filter((b) => b.media.metadata.title.toLowerCase().includes((url.searchParams.get('q') || '').toLowerCase())).map((libraryItem) => ({ libraryItem })) });
    // One series: the filter is the id in base64, and the books come in no particular order, with an ebook among them
    if (url.pathname === '/api/libraries/lib_books/items' && url.searchParams.get('filter')) {
      if (url.searchParams.get('filter') !== `series.${Buffer.from('se_1').toString('base64')}`) return json(res, 200, { total: 0, results: [] });
      const min = (id, sequence, duration = 60) => ({ id, media: { duration, metadata: { title: duration ? BOOK(id).media.metadata.title : 'A Short Story', authorName: 'Andy Weir', series: { id: 'se_1', name: 'The Long Shelf', sequence } } } });
      return json(res, 200, { total: 4, results: [min('li_3', SHELF.li_3), min('li_2', SHELF.li_2), min('li_9', '1.5', 0), min('li_1', SHELF.li_1)] });
    }
    if (url.pathname === '/api/libraries/lib_books/items') return json(res, 200, { total: 3, results: [item('li_3', 'The Hobbit', 'J.R.R. Tolkien', 'Andy Serkis', 37000, 1), item('li_2', 'Dungeon Crawler Carl', 'Matt Dinniman', 'Jeff Hays', 49000, 12), item('li_1', 'Project Hail Mary', 'Andy Weir', 'Ray Porter', 58000, 30)] });
    return json(res, 404, {});
  };
}

// Glances 4: one machine's stats (no password)
function glancesHandler() {
  return (req, res, url) => {
    const p = url.pathname;
    if (!p.startsWith('/api/4/')) return json(res, 404, { detail: 'Not Found' });
    const k = p.slice(7);
    if (k === 'system') return json(res, 200, { os_name: 'Linux', hostname: 'pve', platform: '64bit', linux_distro: 'Debian GNU/Linux 12', os_version: '6.8.12-4-pve', hr_name: 'Debian GNU/Linux 12 64bit' });
    if (k === 'quicklook') return json(res, 200, { cpu: 23.4, mem: 61.2, swap: 3.1, load: 12.5, cpu_name: 'Intel Core i5-12500', cpu_hz_current: 3.1e9 });
    if (k === 'load') return json(res, 200, { min1: 1.02, min5: 0.87, min15: 0.75, cpucore: 12 });
    if (k === 'uptime') return json(res, 200, '14 days, 3:12:45');
    if (k === 'fs') return json(res, 200, [
      { device_name: '/dev/mapper/pve-root', fs_type: 'ext4', mnt_point: '/', size: 100e9, used: 30e9, free: 70e9, percent: 30 },
      { device_name: 'tank', fs_type: 'zfs', mnt_point: '/tank', size: 16e12, used: 11.2e12, free: 4.8e12, percent: 70 },
      { device_name: '/dev/sda1', fs_type: 'vfat', mnt_point: '/boot/efi', size: 5e8, used: 1e7, free: 4.9e8, percent: 2 },
    ]);
    if (k === 'sensors') return json(res, 200, [{ label: 'Package id 0', value: 54, unit: 'C', type: 'temperature_core' }, { label: 'Core 0', value: 51, unit: 'C', type: 'temperature_core' }, { label: 'fan1', value: 1200, unit: 'R', type: 'fan_speed' }]);
    return json(res, 404, { detail: 'Not Found' });
  };
}

// Beszel (PocketBase): sign in, then the systems collection
function beszelHandler(state) {
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/collections/users/auth-with-password' && req.method === 'POST') {
      const b = JSON.parse((await body(req)) || '{}');
      if (b.identity !== LOGINS.beszel.username || b.password !== LOGINS.beszel.password) return json(res, 400, { code: 400, message: 'Failed to authenticate.', data: {} });
      state.beszelLogins++;
      return json(res, 200, { token: 'pb-token-abc', record: { id: 'u1', email: b.identity } });
    }
    if (p === '/api/collections/_superusers/auth-with-password') return json(res, 400, { code: 400, message: 'Failed to authenticate.' });
    if (req.headers.authorization !== 'pb-token-abc') return json(res, 401, { code: 401, message: 'The request requires valid record authorization token.' });
    if (p === '/api/collections/systems/records') return json(res, 200, { page: 1, perPage: 200, totalItems: 3, items: [
      { id: 'sys1', name: 'nas', host: '192.168.1.20', status: 'up', info: { cpu: 8.2, mp: 44.1, dp: 81.5, u: 3888000, la: [0.4, 0.5, 0.6], t: 8, v: '0.18.2', dt: 41, pu: [12, 3], sv: [40, 1] } },
      { id: 'sys2', name: 'pve', host: '192.168.1.10', status: 'up', info: { cpu: 21.9, mp: 60.8, dp: 30.2, u: 1220000, la: [1, 0.9, 0.8], t: 12, v: '0.18.2', dt: 55 } },
      { id: 'sys3', name: 'pi-garage', host: '192.168.1.40', status: 'down', info: { cpu: 0, mp: 0, dp: 0, u: 0, v: '0.17.0' } },
    ] });
    return json(res, 404, { code: 404, message: 'Not found' });
  };
}

// Syncthing REST API
function syncthingHandler(state) {
  const me = 'MYID000-AAAAAAA-BBBBBBB-CCCCCCC-DDDDDDD-EEEEEEE-FFFFFFF-GGGGGGG';
  const phone = 'PHONE01-AAAAAAA-BBBBBBB-CCCCCCC-DDDDDDD-EEEEEEE-FFFFFFF-GGGGGGG';
  const laptop = 'LAPTOP1-AAAAAAA-BBBBBBB-CCCCCCC-DDDDDDD-EEEEEEE-FFFFFFF-GGGGGGG';
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.syncthing) return json(res, 403, {});
    const p = url.pathname;
    if (p === '/rest/system/version') return json(res, 200, { version: 'v1.29.2', os: 'linux', arch: 'amd64' });
    if (p === '/rest/system/status') return json(res, 200, { myID: me, uptime: 86400 * 5 });
    if (p === '/rest/config/folders') return json(res, 200, [
      { id: 'photos', label: 'Phone photos', path: '/data/photos', paused: false, devices: [{ deviceID: me }, { deviceID: phone }] },
      { id: 'docs', label: 'Documents', path: '/data/docs', paused: false, devices: [{ deviceID: me }, { deviceID: laptop }, { deviceID: phone }] },
      { id: 'old', label: 'Old backups', path: '/data/old', paused: true, devices: [{ deviceID: me }] },
    ]);
    if (p === '/rest/config/devices') return json(res, 200, [{ deviceID: me, name: 'pve' }, { deviceID: phone, name: 'Pixel', paused: false }, { deviceID: laptop, name: 'Laptop', paused: false }]);
    if (p === '/rest/system/connections') return json(res, 200, { total: { inBytesTotal: 5e9, outBytesTotal: 2e9 }, connections: { [phone]: { connected: true, paused: false, address: '192.168.1.50:22000' }, [laptop]: { connected: false, paused: false, address: '' } } });
    if (p === '/rest/db/status') {
      const f = url.searchParams.get('folder');
      if (f === 'photos') return json(res, 200, { state: 'syncing', globalBytes: 20e9, needBytes: 5e9, globalFiles: 4200, errors: 0, pullErrors: 0 });
      if (f === 'docs') return json(res, 200, { state: 'idle', globalBytes: 2e9, needBytes: 0, globalFiles: 980, errors: 0, pullErrors: 2 });
      return json(res, 404, {});
    }
    if (p === '/rest/db/scan' && req.method === 'POST') { state.syncScans++; return json(res, 200, {}); }
    return json(res, 404, {});
  };
}

// Tdarr server API
function tdarrHandler() {
  return async (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.tdarr) return json(res, 401, { message: 'Unauthorized' });
    const p = url.pathname;
    if (p === '/api/v2/status') return json(res, 200, { status: 'good', version: '2.45.01' });
    if (p === '/api/v2/cruddb' && req.method === 'POST') {
      const b = JSON.parse((await body(req)) || '{}');
      if (b.data && b.data.collection === 'StatisticsJSONDB' && b.data.docID === 'statistics') return json(res, 200, {
        _id: 'statistics', totalFileCount: 5120, totalTranscodeCount: 1830, totalHealthCheckCount: 4990, sizeDiff: 812.4,
        table1Count: 42, table1ViewableCount: 40, table2Count: 1830, table3Count: 7, table4Count: 12, table5Count: 4990, table6Count: 2,
      });
      return json(res, 400, {});
    }
    if (p === '/api/v2/get-nodes') return json(res, 200, {
      node1: { _id: 'node1', nodeName: 'pve-gpu', workers: {
        w1: { file: '/media/tv/The Bear/Season 4/The.Bear.S04E01.mkv', percentage: 63.2, workerType: 'transcodegpu', ETA: '0:04:10', fps: 212 },
        w2: { file: '/media/movies/Dune (2021)/Dune.2021.mkv', percentage: 12.5, workerType: 'healthcheckcpu', ETA: '0:21:00', fps: 0 },
      } },
    });
    return json(res, 404, {});
  };
}

// Nextcloud Server info
function nextcloudHandler() {
  return (req, res, url) => {
    const want = `Basic ${Buffer.from(`${LOGINS.nextcloud.username}:${LOGINS.nextcloud.password}`).toString('base64')}`;
    if (url.pathname !== '/ocs/v2.php/apps/serverinfo/api/v1/info') return json(res, 404, {});
    if (req.headers.authorization !== want) return json(res, 401, { ocs: { meta: { status: 'failure', statuscode: 997 } } });
    if (req.headers['ocs-apirequest'] !== 'true') return json(res, 412, {});
    return json(res, 200, { ocs: { meta: { status: 'ok', statuscode: 200 }, data: {
      nextcloud: {
        system: { version: '31.0.4.1', freespace: 1.9e12, apps: { num_installed: 54, num_updates_available: 2, app_updates: { calendar: '5.2.1', deck: '1.15.0' } } },
        storage: { num_users: 4, num_files: 183422, num_storages: 6 },
        shares: { num_shares: 37 },
      },
      server: { webserver: 'Apache', php: { version: '8.3.14' }, database: { type: 'pgsql', version: '16.4', size: 512e6 } },
      activeUsers: { last5minutes: 1, last1hour: 2, last24hours: 3 },
    } } });
  };
}

// Gluetun control server (3.40+: every route needs a role; this one uses an API key)
function gluetunHandler(state) {
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.gluetun) return json(res, 401, { error: 'unauthorized' });
    const p = url.pathname;
    if (p === '/v1/vpn/status') return json(res, 200, { status: state.vpn || 'running' });
    if (p === '/v1/publicip/ip') return json(res, 200, { public_ip: '185.65.134.77', region: 'Zurich', country: 'Switzerland', city: 'Zurich', organization: 'M247 Europe SRL' });
    if (p === '/v1/portforward') return json(res, 200, { port: 51413 });
    if (p === '/v1/dns/status') return json(res, 401, { error: 'unauthorized' }); // not in this role: left out
    return json(res, 404, {});
  };
}

// Scrutiny web app
function scrutinyHandler() {
  const at = new Date(Date.now() - 3600e3).toISOString();
  const drive = (wwn, name, model, cap, status, temp, hours, extra = {}) => ({ device: { wwn, device_name: name, model_name: model, capacity: cap, device_status: status, device_protocol: 'ATA', host_id: 'pve', archived: false, ...extra }, smart: { collector_date: at, temp, power_on_hours: hours } });
  return (req, res, url) => {
    if (url.pathname === '/api/health') return json(res, 200, { success: true });
    if (url.pathname === '/api/summary') return json(res, 200, { success: true, data: { summary: {
      '0x5000c500a1': drive('0x5000c500a1', 'sda', 'ST8000VN004', 8e12, 0, 34, 21880),
      '0x5000c500a2': drive('0x5000c500a2', 'sdb', 'ST8000VN004', 8e12, 2, 41, 30120),
      '0x5000c500a3': drive('0x5000c500a3', 'sdc', 'WDC WD40EFRX', 4e12, 1, 46, 52010, { friendly_name: 'Old parity' }),
      '0x5000c500a4': drive('0x5000c500a4', 'nvme0', 'Samsung 980 PRO', 1e12, 0, 38, 9000, { device_protocol: 'NVMe' }),
      '0x5000c500a5': drive('0x5000c500a5', 'sdz', 'Retired', 2e12, 1, 30, 1, { archived: true }),
    } } });
    return json(res, 404, {});
  };
}

// Gatus with security.basic turned on
function gatusHandler(state) {
  const ns = (ms) => ms * 1e6;
  const r = (ok, ms, err) => ({ status: ok ? 200 : 0, hostname: 'x', duration: ns(ms), success: ok, timestamp: new Date().toISOString(), ...(err ? { errors: [err] } : {}) });
  const eps = [
    { name: 'Home Assistant', group: 'home', key: 'home_home-assistant', results: [r(true, 40), r(true, 38)] },
    { name: 'Website', group: 'public', key: 'public_website', results: [r(true, 120), r(false, 10002, 'context deadline exceeded')] },
    { name: 'Router', group: '', key: '_router', results: [r(true, 3)] },
  ];
  const up = { 'home_home-assistant': '1', public_website: '0.9712', _router: '0.99999' };
  return (req, res, url) => {
    if (req.headers.authorization !== `Basic ${Buffer.from(`${LOGINS.gatus.username}:${LOGINS.gatus.password}`).toString('base64')}`) { res.writeHead(401); return res.end(); }
    const p = url.pathname;
    if (p === '/api/v1/endpoints/statuses') return json(res, 200, state.monitors ? eps.map((e) => ({ ...e, results: [r(state.monitors[e.name] !== 0, 5)] })) : eps);
    const m = /^\/api\/v1\/endpoints\/([^/]+)\/uptimes\/24h$/.exec(p);
    if (m && up[decodeURIComponent(m[1])]) { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(up[decodeURIComponent(m[1])]); }
    return json(res, 404, {});
  };
}

// Traefik API (api.insecure, no sign-in)
function traefikHandler() {
  return (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/version') return json(res, 200, { Version: '3.5.2', Codename: 'chabichou', startDate: new Date().toISOString() });
    if (p === '/api/http/routers') return json(res, 200, [
      { name: 'jellyfin@docker', provider: 'docker', status: 'enabled', rule: 'Host(`jellyfin.example.com`)', service: 'jellyfin', tls: { certResolver: 'le' }, entryPoints: ['websecure'] },
      { name: 'grafana@docker', provider: 'docker', status: 'disabled', rule: 'Host(`grafana.example.com`) || Host(`stats.example.com`)', service: 'grafana', error: ['the service "grafana@docker" does not exist'] },
      { name: 'wiki@file', provider: 'file', status: 'enabled', rule: 'Host(`wiki.example.com`)', service: 'wiki' },
      { name: 'api@internal', provider: 'internal', status: 'enabled', rule: 'PathPrefix(`/api`)', service: 'api@internal' },
    ]);
    if (p === '/api/http/services') return json(res, 200, [
      { name: 'jellyfin@docker', provider: 'docker', status: 'enabled', loadBalancer: { servers: [{ url: 'http://172.18.0.5:8096' }] }, serverStatus: { 'http://172.18.0.5:8096': 'UP' } },
      { name: 'wiki@file', provider: 'file', status: 'enabled', loadBalancer: { servers: [{ url: 'http://192.168.1.40:3000' }] }, serverStatus: { 'http://192.168.1.40:3000': 'DOWN' } },
    ]);
    return json(res, 404, {});
  };
}

// Nginx Proxy Manager admin API
function npmHandler(state) {
  const token = 'npm-jwt-token';
  const soon = new Date(Date.now() + 6 * 86400e3).toISOString();
  const later = new Date(Date.now() + 70 * 86400e3).toISOString();
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/' || p === '/api') return json(res, 200, { status: 'OK', setup: true, version: { major: 2, minor: 13, revision: 4 } });
    if (p === '/api/tokens' && req.method === 'POST') {
      const b = JSON.parse((await body(req)) || '{}');
      if (b.identity !== LOGINS.npm.username || b.secret !== LOGINS.npm.password) return json(res, 401, { error: { code: 401, message: 'Invalid email or password' } });
      state.npmLogins++;
      return json(res, 200, { token, expires: new Date(Date.now() + 86400e3).toISOString() });
    }
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { error: { message: 'Unauthorized' } });
    if (p === '/api/nginx/proxy-hosts') return json(res, 200, [
      { id: 1, domain_names: ['sonarr.example.com'], forward_scheme: 'http', forward_host: '192.168.1.20', forward_port: 8989, enabled: true, certificate_id: 3, meta: { nginx_online: true, nginx_err: null }, certificate: { id: 3, nice_name: 'sonarr', expires_on: soon, provider: 'letsencrypt' } },
      { id: 2, domain_names: ['photos.example.com'], forward_scheme: 'http', forward_host: '192.168.1.30', forward_port: 2283, enabled: true, certificate_id: 4, meta: { nginx_online: false, nginx_err: 'nginx: [emerg] host not found in upstream "immich"\nnginx: configuration file test failed' }, certificate: { id: 4, nice_name: 'photos', expires_on: later, provider: 'letsencrypt' } },
      { id: 3, domain_names: ['old.example.com'], forward_scheme: 'http', forward_host: '192.168.1.99', forward_port: 80, enabled: false, certificate_id: 0, meta: {}, certificate: null },
    ]);
    return json(res, 404, {});
  };
}

// Vaultwarden
function vaultwardenHandler() {
  return (req, res, url) => {
    if (url.pathname === '/api/alive') return json(res, 200, new Date().toISOString());
    if (url.pathname === '/api/version') return json(res, 200, '1.35.1');
    return json(res, 404, {});
  };
}

// Readers: Kavita, Komga, Grimmory and BookOrbit
function kavitaHandler(state) {
  const token = 'kavita-jwt';
  const series = (id, name, pagesRead, pages, libraryId = 1, libraryName = 'Manga') => ({ id, name, pagesRead, pages, libraryId, libraryName });
  return async (req, res, url) => {
    const p = url.pathname.toLowerCase();
    const q = url.searchParams;
    if (p === '/api/plugin/authenticate' && req.method === 'POST') {
      if (q.get('apiKey') !== KEYS.kavita || q.get('pluginName') !== 'SignalBox') return json(res, 401, 'Unauthorized');
      state.kavitaLogins++;
      return json(res, 200, { username: 'tanner', token, refreshToken: 'r', apiKey: KEYS.kavita });
    }
    if (p === '/api/plugin/version') return q.get('apiKey') === KEYS.kavita ? json(res, 200, '0.8.8.3') : json(res, 401, '');
    // The reader: pages and PDFs open with the API key in the address (Kavita allows that for these two)
    const CH = { 70: { seriesFormat: 1, pages: 5, seriesId: 7, title: 'Frieren - Vol. 2', subtitle: 'Volume 2' }, 90: { seriesFormat: 3, pages: 2, seriesId: 9, title: 'Dune' }, 120: { seriesFormat: 4, pages: 3, seriesId: 12, title: 'Dandadan' } };
    if (p === '/api/reader/image') return q.get('apiKey') === KEYS.kavita && CH[q.get('chapterId')] ? bigPng(res, `kvpage${q.get('chapterId')}-${q.get('page')}`) : json(res, 400, '');
    if (p === '/api/reader/pdf') { if (q.get('apiKey') !== KEYS.kavita) return json(res, 400, ''); res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF); }
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, '');
    if (p === '/api/stats/server/stats') return json(res, 200, { chapterCount: 5400, volumeCount: 610, seriesCount: 212, totalFiles: 5420, totalSize: 182e9 });
    if (p === '/api/series/on-deck' && req.method === 'POST') return json(res, 200, [series(7, 'Frieren', 180, 400), series(9, 'Dune', 300, 600, 2, 'Books')]);
    if (p === '/api/series/recently-added-v2' && req.method === 'POST') {
      const b = JSON.parse((await body(req)) || '{}');
      if (!Array.isArray(b.statements)) return json(res, 400, {});
      return json(res, 200, [series(12, 'Dandadan', 0, 300), series(7, 'Frieren', 180, 400)]);
    }
    if (p === '/api/image/series-cover') return png(res, `kv${q.get('seriesId')}`);
    if (p === '/api/reader/continue-point') return json(res, 200, { 7: { id: 70 }, 9: { id: 90 }, 12: { id: 120 } }[q.get('seriesId')] || null);
    if (p === '/api/reader/chapter-info') { const c = CH[q.get('chapterId')]; return c ? json(res, 200, { ...c, volumeId: 3, libraryId: 1, seriesName: c.title }) : json(res, 400, 'perform-scan'); }
    if (p === '/api/reader/get-progress') return json(res, 200, { pageNum: 2, chapterId: Number(q.get('chapterId')) });
    if (p === '/api/reader/progress' && req.method === 'POST') { state.reads.push({ svc: 'kavita', ...JSON.parse(await body(req)) }); return json(res, 200, true); }
    if (p === '/api/download/chapter') { if (q.get('chapterId') !== '90') return json(res, 400, 'permission-denied'); res.writeHead(200, { 'Content-Type': 'application/epub+zip' }); return res.end(makeEpub('Dune')); }
    return json(res, 404, {});
  };
}

function komgaHandler(state) {
  return async (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.komga) return json(res, 401, {});
    const p = url.pathname;
    const q = url.searchParams;
    if (p === '/api/v1/libraries') return json(res, 200, [{ id: 'L1', name: 'Comics' }]);
    if (p === '/actuator/info') return json(res, 200, { build: { version: '1.23.4' } });
    if (p === '/api/v1/series' && q.get('size') === '1') return json(res, 200, { content: [], totalElements: 88 });
    if (p === '/api/v1/books' && q.get('read_status') === 'IN_PROGRESS') return json(res, 200, { content: [{ id: '0B7K', name: 'Saga 058', seriesTitle: 'Saga', metadata: { title: 'Chapter Fifty-Eight' }, media: { pagesCount: 40 }, readProgress: { page: 10 } }], totalElements: 1 });
    if (p === '/api/v1/books' && q.get('size') === '1') return json(res, 200, { content: [], totalElements: 1311 });
    if (p === '/api/v1/series/latest') return json(res, 200, { content: [{ id: '0S1A', name: 'Monstress', booksCount: 9, metadata: { title: 'Monstress' } }] });
    if (/^\/api\/v1\/(books|series)\/[A-Za-z0-9]+\/thumbnail$/.test(p)) return png(res, p);
    const BOOKS = { '0B7K': { name: 'Saga 058', seriesTitle: 'Saga', media: { status: 'READY', mediaProfile: 'DIVINA', pagesCount: 40 }, readProgress: { page: 10, completed: false } }, '0B02': { name: 'Monstress 2', seriesTitle: 'Monstress', media: { status: 'READY', mediaProfile: 'EPUB', pagesCount: 2 } }, '0B03': { name: 'Art book', seriesTitle: 'Monstress', media: { status: 'READY', mediaProfile: 'PDF', pagesCount: 1 } } };
    if (p === '/api/v1/series/0S1A/books') return json(res, 200, { content: [{ id: '0B01', readProgress: { completed: true } }, { id: '0B02', readProgress: null }, { id: '0B03' }] });
    let mb;
    if ((mb = /^\/api\/v1\/books\/(\w+)$/.exec(p)) && BOOKS[mb[1]]) return json(res, 200, { id: mb[1], ...BOOKS[mb[1]], metadata: { title: BOOKS[mb[1]].name } });
    if ((mb = /^\/api\/v1\/books\/0B7K\/pages\/(\d+)$/.exec(p))) return Number(mb[1]) >= 1 && Number(mb[1]) <= 40 ? bigPng(res, `kmpage${mb[1]}`) : json(res, 400, {});
    if (p === '/api/v1/books/0B02/file') { res.writeHead(200, { 'Content-Type': 'application/epub+zip' }); return res.end(makeEpub('Monstress 2')); }
    if (p === '/api/v1/books/0B03/file') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end(PDF); }
    if ((mb = /^\/api\/v1\/books\/(\w+)\/read-progress$/.exec(p)) && req.method === 'PATCH') { state.reads.push({ svc: 'komga', book: mb[1], ...JSON.parse(await body(req)) }); res.writeHead(204); return res.end(); }
    return json(res, 404, {});
  };
}

function grimmoryHandler() {
  const token = 'grimmory-jwt';
  const book = (id, title, authors, readProgress) => ({ id, title, authors, readProgress, libraryId: 1, readStatus: readProgress ? 'READING' : 'UNREAD' });
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/v1/healthcheck') return json(res, 200, { status: 200, message: 'Pong', data: { status: 'UP', version: 'v2.3.1' } });
    if (p === '/api/v1/auth/login' && req.method === 'POST') {
      const b = JSON.parse((await body(req)) || '{}');
      if (b.username !== LOGINS.grimmory.username || b.password !== LOGINS.grimmory.password) return json(res, 401, { message: 'Invalid credentials' });
      return json(res, 200, { accessToken: token, refreshToken: 'r', isDefaultPassword: false });
    }
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, {});
    if (p === '/api/v1/app/books') return json(res, 200, { content: [], page: 0, size: 1, totalElements: 2140, totalPages: 2140 });
    if (p === '/api/v1/app/books/continue-reading') return json(res, 200, [book(41, 'Project Hail Mary', ['Andy Weir'], 62.5)]);
    if (p === '/api/v1/app/books/recently-added') return json(res, 200, [book(77, 'The Wager', ['David Grann'], null), book(41, 'Project Hail Mary', ['Andy Weir'], 62.5)]);
    if (/^\/api\/v1\/media\/book\/\d+\/thumbnail$/.test(p)) return png(res, p);
    return json(res, 404, {});
  };
}

function bookorbitHandler() {
  const card = (id, title, authors, readingProgress, extra = {}) => ({ id, title, authors, readingProgress, hasCover: true, seriesName: null, ...extra });
  return (req, res, url) => {
    const p = url.pathname;
    if (req.headers['x-api-key'] !== KEYS.bookorbit) return json(res, 401, { message: 'Unauthorized' });
    if (p === '/api/v1/auth/me') return json(res, 200, { id: 1, username: 'tanner', authenticationMethod: 'api_key' });
    if (p === '/api/v1/dashboard/widgets/library-overview') return json(res, 200, { totalBooks: 934, totalAuthors: 401, totalSeries: 77, totalStorageBytes: 41e9, booksAddedThisYear: 120 });
    if (p === '/api/v1/dashboard/scrollers/continue-reading') return json(res, 200, { books: [card(5, 'Piranesi', ['Susanna Clarke'], 0.4)], total: 1 });
    if (p === '/api/v1/dashboard/scrollers/continue-listening') return json(res, 200, { books: [card(6, 'Dungeon Crawler Carl', ['Matt Dinniman'], 0.85), card(5, 'Piranesi', ['Susanna Clarke'], 0.4)], total: 2 });
    if (p === '/api/v1/dashboard/scrollers/recently-added') return json(res, 200, { books: [card(9, 'Orbital', ['Samantha Harvey'], null, { hasCover: false })], total: 1 });
    if (/^\/api\/v1\/books\/\d+\/cover$/.test(p)) return png(res, p);
    return json(res, 404, {});
  };
}

/** Starts every pretend service. Returns their URLs, the shared state, and a stop() function. */
// Frigate on its authenticated port: /api/login gives a JWT cookie; everything else needs it
const FRIGATE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0YW5uZXIifQ.c2lnbmF0dXJl';
function frigateHandler(state) {
  const now = Date.now() / 1000;
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/login' && req.method === 'POST') {
      const b = JSON.parse((await body(req)) || '{}');
      if (b.user !== LOGINS.frigate.username || b.password !== LOGINS.frigate.password) return json(res, 401, { message: 'Login failed' });
      state.frigateLogins++;
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': [`frigate_token=${FRIGATE_JWT}; Path=/; HttpOnly; Secure`] });
      return res.end('{}');
    }
    if (req.headers.cookie !== `frigate_token=${FRIGATE_JWT}`) return json(res, 401, { message: 'Unauthorized' });
    if (p === '/api/version') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('0.16.2-4d58206'); }
    if (p === '/api/stats') return json(res, 200, {
      cameras: { front_door: { camera_fps: 5.1, detection_fps: 1.2, process_fps: 5, skipped_fps: 0, detection_enabled: 1 }, driveway: { camera_fps: 5, detection_fps: 0.4, process_fps: 5, skipped_fps: 0, detection_enabled: 1 }, garage: { camera_fps: 0, detection_fps: 0, process_fps: 0, skipped_fps: 0, detection_enabled: 0 } },
      detectors: { coral: { inference_speed: 8.7, pid: 400 } },
      service: { uptime: 302400, version: '0.16.2-4d58206', latest_version: '0.16.3', storage: { '/media/frigate/recordings': { total: 1907729, used: 1201000, free: 706729, mount_type: 'ext4' }, '/tmp/cache': { total: 1000, used: 10, free: 990, mount_type: 'tmpfs' } } },
    });
    if (p === '/api/events') return json(res, 200, [
      { id: `${Math.floor(now - 120)}.512345-ab12cd`, camera: 'front_door', label: 'person', sub_label: ['Tanner', 0.92], top_score: 0.88, start_time: now - 120, end_time: null, has_snapshot: true },
      { id: `${Math.floor(now - 3600)}.100000-ef34gh`, camera: 'driveway', label: 'car', sub_label: null, top_score: 0.81, start_time: now - 3600, end_time: now - 3500, has_snapshot: true },
      { id: '../../etc/passwd', camera: 'driveway', label: 'car', start_time: now },
    ]);
    if (/^\/api\/(front_door|driveway)\/latest\.jpg$/.test(p)) return png(res, p);
    if (/^\/api\/events\/[\d.]+-[a-z0-9]+\/thumbnail\.jpg$/.test(p)) return png(res, p, true);
    return json(res, 404, { message: 'Not found' });
  };
}

// UniFi Network Integration API on a UniFi OS console (under /proxy/network)
function unifiHandler() {
  const SITE = '88f7af54-98f8-306a-a1c7-c9349722b1f6';
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.unifi) return json(res, 401, { statusCode: 401, statusName: 'UNAUTHORIZED', message: 'Missing credentials' });
    const p = url.pathname.replace(/^\/proxy\/network\/integration\/v1/, '');
    if (p === url.pathname) return json(res, 404, {});
    if (p === '/info') return json(res, 200, { applicationVersion: '10.0.160' });
    if (p === '/sites') return json(res, 200, { offset: 0, limit: 50, count: 1, totalCount: 1, data: [{ id: SITE, internalReference: 'default', name: 'Default' }] });
    if (p === `/sites/${SITE}/devices`) return json(res, 200, { offset: 0, limit: 200, count: 4, totalCount: 4, data: [
      { id: 'a1b2c3d4-0001-4000-8000-000000000001', name: 'Gateway', model: 'UCG Ultra', macAddress: '94:2a:6f:00:00:01', ipAddress: '192.168.1.1', state: 'ONLINE', features: ['switching'] },
      { id: 'a1b2c3d4-0002-4000-8000-000000000002', name: 'Office Switch', model: 'USW Lite 8 PoE', macAddress: '94:2a:6f:00:00:02', ipAddress: '192.168.1.2', state: 'ONLINE', firmwareUpdatable: true },
      { id: 'a1b2c3d4-0003-4000-8000-000000000003', name: 'Living Room AP', model: 'U7 Pro', macAddress: '94:2a:6f:00:00:03', ipAddress: '192.168.1.3', state: 'ONLINE' },
      { id: 'a1b2c3d4-0004-4000-8000-000000000004', name: 'Garage AP', model: 'U6 Mesh', macAddress: '94:2a:6f:00:00:04', ipAddress: '192.168.1.4', state: 'OFFLINE' },
    ] });
    if (p === `/sites/${SITE}/clients`) return json(res, 200, { offset: 0, limit: 200, count: 5, totalCount: 5, data: [
      { type: 'WIRED', name: 'pve' }, { type: 'WIRED', name: 'nas' }, { type: 'WIRELESS', name: 'iPhone' }, { type: 'WIRELESS', name: 'Roku' }, { type: 'VPN', name: 'laptop' },
    ] });
    return json(res, 404, {});
  };
}

// Unraid's GraphQL API: answers the handful of queries SignalBox sends
function unraidHandler(state) {
  return async (req, res, url) => {
    if (url.pathname !== '/graphql' || req.method !== 'POST') return json(res, 404, {});
    if (req.headers['x-api-key'] !== KEYS.unraid) return json(res, 401, { errors: [{ message: 'Unauthorized' }] });
    const q = JSON.parse((await body(req)) || '{}').query || '';
    state.unraidQueries.push(q.replace(/\s+/g, ' ').slice(0, 60));
    if (q.includes('parityCheckStatus')) return json(res, 200, { data: { array: { parityCheckStatus: { status: 'RUNNING', progress: 42, running: true, errors: 0 } } } });
    if (q.includes('versions { core')) return json(res, 200, { errors: [{ message: 'Cannot query field "core" on type "InfoVersions".' }] });
    if (q.includes('info {')) return json(res, 200, { data: { info: { os: { hostname: 'tower', uptime: new Date(Date.now() - 864000000).toISOString() }, versions: { unraid: '7.1.4' } } } });
    if (q.includes('capacity')) return json(res, 200, { data: { array: {
      state: 'STARTED', capacity: { kilobytes: { free: '9000000000', used: '15000000000', total: '24000000000' } },
      parities: [{ name: 'parity', status: 'DISK_OK', temp: 34, numErrors: 0 }],
      disks: [{ name: 'disk1', status: 'DISK_OK', temp: 36, numErrors: 0 }, { name: 'disk2', status: 'DISK_OK', temp: 52, numErrors: 0 }, { name: 'disk3', status: 'DISK_DSBL', temp: null, numErrors: 12 }, { name: 'disk4', status: 'DISK_NP', temp: null, numErrors: 0 }],
      caches: [{ name: 'cache', status: 'DISK_OK', temp: 41, numErrors: 0, fsSize: 1000000000, fsUsed: 250000000 }],
    } } });
    if (q.includes('array { state }')) return json(res, 200, { data: { array: { state: 'STARTED' } } });
    if (q.includes('docker')) return json(res, 200, { data: { docker: { containers: [{ names: ['/plex'], state: 'RUNNING' }, { names: ['/signalbox'], state: 'RUNNING' }, { names: ['/old'], state: 'EXITED' }] } } });
    if (q.includes('vms')) return json(res, 200, { data: { vms: { domains: [{ name: 'Windows 11', state: 'SHUTOFF' }, { name: 'HAOS', state: 'RUNNING' }] } } });
    if (q.includes('notifications')) return json(res, 200, { data: { notifications: { overview: { unread: { info: 3, warning: 1, alert: 0, total: 4 } } } } });
    return json(res, 200, { errors: [{ message: 'Unknown query' }] });
  };
}

// TrueNAS 25.x: JSON-RPC 2.0 over the WebSocket at /api/current
const TN_POOLS = [
  { name: 'tank', status: 'ONLINE', healthy: true, warning: false, size: 32e12, allocated: 20e12, free: 12e12, scan: { function: 'SCRUB', state: 'SCANNING', percentage: 63.2 } },
  { name: 'fast', status: 'DEGRADED', healthy: false, warning: false, size: 2e12, allocated: 0.5e12, free: 1.5e12, scan: { function: 'SCRUB', state: 'FINISHED', percentage: 100 } },
];
const TN_INFO = { version: 'TrueNAS-25.10.1', hostname: 'truenas', uptime_seconds: 432000.5, physmem: 68719476736 };
const TN_ALERTS = [{ level: 'CRITICAL', formatted: 'Pool fast state is DEGRADED: One or more devices has been removed.', dismissed: false }, { level: 'INFO', formatted: 'Update available', dismissed: false }, { level: 'WARNING', formatted: 'Old', dismissed: true }];
function truenasUpgrade(state) {
  return (req, socket, head) => {
    if (new URL(req.url, 'http://mock').pathname !== '/api/current') return ws.refuse(socket, 404, 'Not Found');
    const c = ws.accept(req, socket, head);
    if (!c) return;
    let authed = false;
    c.on('message', (text) => {
      const m = JSON.parse(text);
      const reply = (result) => c.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
      const fail = (message) => c.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32001, message, data: { reason: message } } }));
      state.truenasCalls.push(m.method);
      if (m.method === 'auth.login_with_api_key') { authed = m.params[0] === KEYS.truenas; return reply(authed); }
      if (!authed) return fail('Not authenticated');
      if (m.method === 'system.info') return reply(TN_INFO);
      if (m.method === 'pool.query') return reply(TN_POOLS.map((p) => Object.fromEntries(m.params[1].select.map((k) => [k, p[k]]))));
      if (m.method === 'alert.list') return reply(TN_ALERTS);
      if (m.method === 'app.query') return reply([{ name: 'jellyfin', state: 'RUNNING' }, { name: 'immich', state: 'STOPPED' }]);
      return fail('Method does not exist');
    });
  };
}
// TrueNAS 24.10 and older: no /api/current, only REST at /api/v2.0
function truenasOldHandler() {
  return (req, res, url) => {
    if (req.headers.authorization !== `Bearer ${KEYS.truenas}`) return json(res, 401, {});
    if (url.pathname === '/api/v2.0/system/info') return json(res, 200, { ...TN_INFO, version: 'TrueNAS-SCALE-24.10.2' });
    if (url.pathname === '/api/v2.0/pool') return json(res, 200, [TN_POOLS[0]]);
    if (url.pathname === '/api/v2.0/alert/list') return json(res, 200, []);
    return json(res, 404, {});
  };
}

// Tailscale's API: an OAuth client secret gets a one-hour token, which lists the tailnet's machines
function tailscaleHandler(state) {
  const token = 'tskey-oauth-token-1';
  return async (req, res, url) => {
    if (url.pathname === '/api/v2/oauth/token' && req.method === 'POST') {
      const f = new URLSearchParams(await body(req));
      if (f.get('client_secret') !== KEYS.tailscale || !f.get('client_id')) return json(res, 401, { message: 'invalid client' });
      state.tailscaleTokens++;
      return json(res, 200, { access_token: token, token_type: 'Bearer', expires_in: 3600, scope: 'devices:core:read' });
    }
    if (req.headers.authorization !== `Bearer ${token}`) return json(res, 401, { message: 'API token invalid' });
    const now = Date.now();
    if (url.pathname === '/api/v2/tailnet/-/devices') return json(res, 200, { devices: [
      { name: 'pve.tail1234.ts.net', hostname: 'pve', os: 'linux', user: 'tanner@github', addresses: ['100.64.0.1', 'fd7a:115c:a1e0::1'], connectedToControl: true, lastSeen: iso(now), updateAvailable: true, keyExpiryDisabled: true, expires: '0001-01-01T00:00:00Z', clientVersion: '1.90.6-t123', authorized: true },
      { name: 'iphone.tail1234.ts.net', hostname: 'iPhone', os: 'iOS', user: 'tanner@github', addresses: ['100.64.0.2'], connectedToControl: false, lastSeen: iso(now - 3 * 3600000), updateAvailable: false, keyExpiryDisabled: false, expires: iso(now + 5 * DAY), clientVersion: '1.90.4', authorized: true },
      ...(state.oldKey ? [{ name: 'old-pc.tail1234.ts.net', hostname: 'old-pc', os: 'windows', user: 'tanner@github', addresses: ['100.64.0.9'], connectedToControl: false, lastSeen: iso(now - 90 * DAY), keyExpiryDisabled: false, expires: iso(now - 30 * DAY), clientVersion: '1.60.0' }] : []),
      { name: 'new-laptop.tail1234.ts.net', hostname: 'new-laptop', os: 'windows', user: 'tanner@github', addresses: ['100.64.0.3'], connectedToControl: true, lastSeen: iso(now), keyExpiryDisabled: false, expires: iso(now + 170 * DAY), clientVersion: '1.90.6', authorized: false },
    ] });
    return json(res, 404, {});
  };
}

// Calibre-Web: OPDS with HTTP basic auth
function calibrewebHandler() {
  const entry = (id, title, author) => `<entry><title>${title}</title><id>urn:uuid:${id}</id><author><name>${author}</name></author>
    <link type="image/jpeg" href="/opds/cover/${id}" rel="http://opds-spec.org/image"/><link rel="http://opds-spec.org/acquisition" href="/opds/download/${id}/epub/" type="application/epub+zip"/></entry>`;
  return (req, res, url) => {
    const want = `Basic ${Buffer.from(`${LOGINS.calibreweb.username}:${LOGINS.calibreweb.password}`).toString('base64')}`;
    if (req.headers.authorization !== want) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="calibre-web"' }); return res.end(); }
    if (url.pathname === '/opds/stats') return json(res, 200, { books: 1342, authors: 610, categories: 88, series: 140 });
    if (url.pathname === '/opds/new') {
      res.writeHead(200, { 'Content-Type': 'application/atom+xml; charset=utf-8' });
      return res.end(`<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Calibre-Web</title>${entry(41, 'Project Hail Mary', 'Andy Weir')}${entry(40, 'Piranesi &amp; Other Stories', 'Susanna Clarke')}</feed>`);
    }
    if (/^\/opds\/cover\/\d+$/.test(url.pathname)) return png(res, url.pathname);
    // Book 40 is an EPUB, 41 only has a CBZ
    if (url.pathname === '/opds/download/40/epub/') { res.writeHead(200, { 'Content-Type': 'application/epub+zip' }); return res.end(makeEpub('Piranesi & Other Stories')); }
    if (url.pathname === '/opds/download/41/cbz/') { res.writeHead(200, { 'Content-Type': 'application/zip' }); return res.end(makeCbz()); }
    return json(res, 404, {});
  };
}

// Synology DSM's Web API (entry.cgi, POST form)
function synologyHandler(state) {
  const SID = 'syno-sid-1';
  return async (req, res, url) => {
    if (url.pathname !== '/webapi/entry.cgi' || req.method !== 'POST') return json(res, 404, {});
    const f = new URLSearchParams(await body(req));
    if (url.search) state.synoQueryStrings.push(url.search);
    const api = f.get('api');
    if (api === 'SYNO.API.Auth' && f.get('method') === 'login') {
      if (f.get('account') === 'twofa') return json(res, 200, { success: false, error: { code: 403 } });
      if (f.get('account') !== LOGINS.synology.username || f.get('passwd') !== LOGINS.synology.password) return json(res, 200, { success: false, error: { code: 400 } });
      state.synoLogins++;
      return json(res, 200, { success: true, data: { sid: SID } });
    }
    if (f.get('_sid') !== SID) return json(res, 200, { success: false, error: { code: 119 } });
    if (api === 'SYNO.Core.System') return json(res, 200, { success: true, data: { model: 'DS923+', firmware_ver: 'DSM 7.2.2-72806 Update 4', up_time: '250:10:05', sys_temp: 41, ram_size: 4096 } });
    if (api === 'SYNO.Storage.CGI.Storage') return json(res, 200, { success: true, data: {
      volumes: [{ id: 'volume_1', vol_path: '/volume1', status: 'normal', size: { total: '15994000000000', used: '9000000000000' } }, { id: 'volume_2', vol_path: '/volume2', status: 'degraded', size: { total: '3998000000000', used: '1000000000000' } }],
      disks: [{ id: 'sata1', name: 'Drive 1', status: 'normal', smart_status: 'normal', temp: 35 }, { id: 'sata2', name: 'Drive 2', status: 'normal', smart_status: 'normal', temp: 37 }, { id: 'sata3', name: 'Drive 3', status: 'crashed', smart_status: 'failing', temp: 44 }],
    } });
    if (api === 'SYNO.Docker.Container') return json(res, 200, { success: true, data: { containers: [{ name: 'plex', status: 'running' }, { name: 'old', status: 'stopped' }] } });
    return json(res, 200, { success: false, error: { code: 102 } });
  };
}

// rTorrent's XML-RPC (as the web server in front of it passes it through, with basic auth)
function rtorrentHandler(state) {
  const v = (x) => (typeof x === 'number' ? `<value><i8>${x}</i8></value>` : `<value><string>${String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string></value>`);
  const reply = (res, inner) => { res.writeHead(200, { 'Content-Type': 'text/xml' }); res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<methodResponse>\n<params>\n<param>${inner}</param>\n</params>\n</methodResponse>`); };
  const now = Math.floor(Date.now() / 1000);
  return async (req, res, url) => {
    if (url.pathname !== '/RPC2' || req.method !== 'POST') return json(res, 404, {});
    const want = `Basic ${Buffer.from(`${LOGINS.rtorrent.username}:${LOGINS.rtorrent.password}`).toString('base64')}`;
    if (req.headers.authorization !== want) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="rtorrent"' }); return res.end(); }
    const xml = await body(req);
    const method = (/<methodName>([^<]+)<\/methodName>/.exec(xml) || [])[1];
    const strings = [...xml.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);
    if (method === 'system.client_version') return reply(res, v('0.9.8'));
    if (/^d\.(erase|pause|start|resume)$/.test(method)) { state.dlActs.push(`rt:${method}:${strings[0]}`); if (method === 'd.erase') state.rtGone.add(strings[0]); return reply(res, v(0)); }
    if (method === 'd.multicall2') {
      if (strings.includes('d.pause=') || strings.includes('d.resume=')) { state.rtPauses.push(strings.includes('d.pause=') ? 'pause' : 'resume'); state.rtPaused = strings.includes('d.pause='); return reply(res, '<value><array><data/></array></value>'); }
      const rows = [
        ['AAAA1111', 'Debian 13 DVD', 4e9, 1e9, state.rtPaused ? 0 : 2500000, 1, state.rtPaused ? 0 : 1, 0, '', 0, 0, now - 600, '/downloads/linux', 'linux', 800e9],
        ['BBBB2222', 'Big Buck Bunny 4K', 2e9, 2e9, 0, 1, 1, 1, '', 0, now - 3600, now - 7200, '/downloads/movies', 'movies', 800e9],
      ].filter((r) => !state.rtGone.has(r[0]));
      const cols = strings.slice(2);
      return reply(res, `<value><array><data>${rows.map((r) => `<value><array><data>${cols.map((_, i) => v(r[i])).join('')}</data></array></value>`).join('')}</data></array></value>`);
    }
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    return res.end('<?xml version="1.0"?><methodResponse><fault><value><struct><member><name>faultCode</name><value><i4>-506</i4></value></member><member><name>faultString</name><value><string>Method not defined</string></value></member></struct></value></fault></methodResponse>');
  };
}

// Dockge: Socket.IO (Engine.IO v4) over a WebSocket, only what SignalBox uses
function dockgeUpgrade(state) {
  const stacks = { immich: { name: 'immich', status: 3, isManagedByDockge: true }, nextcloud: { name: 'nextcloud', status: 4, isManagedByDockge: true }, draft: { name: 'draft', status: 1, isManagedByDockge: true } };
  return (req, socket, head) => {
    const url = new URL(req.url, 'http://mock');
    if (url.pathname !== '/socket.io/' || url.searchParams.get('EIO') !== '4' || url.searchParams.get('transport') !== 'websocket') return ws.refuse(socket, 400, 'Bad Request');
    const c = ws.accept(req, socket, head);
    if (!c) return;
    let user = null;
    c.send('0{"sid":"abc","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
    const list = () => c.send(`42${JSON.stringify(['agent', 'stackList', { ok: true, stackList: stacks, endpoint: '' }])}`);
    c.on('message', (text) => {
      if (text === '40') { c.send('40{"sid":"def"}'); c.send('2'); return; }
      if (text === '3') { state.dockgePongs++; return; }
      const m = /^42(\d+)(\[[\s\S]*)$/.exec(text);
      if (!m) return;
      const [event, ...args] = JSON.parse(m[2]);
      const ack = (v) => c.send(`43${m[1]}${JSON.stringify([v])}`);
      if (event === 'login') {
        if (args[0].username !== LOGINS.dockge.username || args[0].password !== LOGINS.dockge.password) return ack({ ok: false, msg: 'authIncorrectCreds' });
        user = args[0].username;
        state.dockgeLogins++;
        ack({ ok: true, token: 'jwt' });
        return setTimeout(list, 20);
      }
      if (!user) return ack({ ok: false, msg: 'You are not logged in.' });
      if (event === 'agent' && args[0] === '' && /^(start|stop|restart)Stack$/.test(args[1])) {
        const st = stacks[args[2]];
        if (!st) return ack({ ok: false, msg: 'Stack not found' });
        state.stackActions.push(`dockge:${args[1]}:${args[2]}`);
        st.status = args[1] === 'stopStack' ? 4 : 3;
        return ack({ ok: true, msg: 'Done' });
      }
      return ack({ ok: false, msg: 'Unknown' });
    });
  };
}

// Komodo Core: POST /read/<Type> and /execute/<Type> with an API key and secret
function komodoHandler(state) {
  return async (req, res, url) => {
    if (req.headers['x-api-key'] !== LOGINS.komodo.username || req.headers['x-api-secret'] !== LOGINS.komodo.password) return json(res, 401, { error: 'invalid api key', trace: [] });
    const m = /^\/(read|execute)\/(\w+)$/.exec(url.pathname);
    if (!m || req.method !== 'POST') return json(res, 404, {});
    const b = JSON.parse((await body(req)) || '{}');
    if (m[2] === 'GetVersion') return json(res, 200, { version: '1.19.5' });
    if (m[2] === 'GetStacksSummary') return json(res, 200, { total: 3, running: 1, stopped: 0, down: 1, unhealthy: 1, unknown: 0 });
    if (m[2] === 'ListStacks') return json(res, 200, [
      { id: '6650a1b2c3d4e5f6a7b8c9d0', name: 'arr-stack', info: { state: 'running', server_name: 'pve-docker', server_id: 's1' } },
      { id: '6650a1b2c3d4e5f6a7b8c9d1', name: 'monitoring', info: { state: 'unhealthy', server_name: 'pve-docker', server_id: 's1' } },
      { id: '6650a1b2c3d4e5f6a7b8c9d2', name: 'games', info: { state: 'down', server_name: 'old-box', server_id: 's2' } },
    ]);
    if (m[2] === 'ListServers') return json(res, 200, [{ name: 'pve-docker', info: { state: 'Ok' } }, { name: 'old-box', info: { state: 'NotOk' } }]);
    if (m[1] === 'execute' && /^(Start|Stop|Restart)Stack$/.test(m[2])) { state.stackActions.push(`komodo:${m[2]}:${b.stack}`); return json(res, 200, { id: 'update1', operation: m[2] }); }
    return json(res, 404, {});
  };
}

// ntfy: health, stats and polling topics (newline-delimited JSON), with an access token
function ntfyHandler(state) {
  return async (req, res, url) => {
    if (url.pathname === '/' && req.method === 'POST') {
      const m = JSON.parse((await body(req)) || '{}');
      if (m.topic === 'locked' && req.headers.authorization !== `Bearer ${KEYS.ntfy}`) return json(res, 403, { code: 40301, http: 403, error: 'forbidden' });
      state.ntfySent.push(m);
      return json(res, 200, { id: 'x', event: 'message', topic: m.topic });
    }
    if (url.pathname === '/v1/health') return json(res, 200, { healthy: true });
    if (url.pathname === '/v1/stats') return json(res, 200, { messages: 48213, messages_rate: 0.02 });
    const m = /^\/([-_A-Za-z0-9,]+)\/json$/.exec(url.pathname);
    if (!m || url.searchParams.get('poll') !== '1') return json(res, 404, { code: 40401, http: 404, error: 'page not found' });
    const topics = m[1].split(',');
    if (topics.includes('private') && req.headers.authorization !== `Bearer ${KEYS.ntfy}`) return json(res, 403, { code: 40301, http: 403, error: 'forbidden' });
    const now = Math.floor(Date.now() / 1000);
    const all = [
      { id: 'a1', time: now - 600, event: 'message', topic: 'backups', title: 'Backup failed', message: 'restic: repository is locked', priority: 5, tags: ['warning'] },
      { id: 'a2', time: now - 3600, event: 'message', topic: 'alerts', message: 'Disk 3 on tower is getting warm (52°C)', priority: 4 },
      { id: 'a3', time: now - 7200, event: 'message', topic: 'backups', title: 'Backup done', message: 'Nightly backup finished in 14 min', priority: 3, click: 'https://example.com/report' },
      { id: 'a4', time: now - 7300, event: 'keepalive', topic: 'alerts' },
    ].filter((x) => topics.includes(x.topic));
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    return res.end(all.map((x) => JSON.stringify(x)).join('\n') + (all.length ? '\n' : ''));
  };
}

// Mealie's API, with a Bearer token
function mealieHandler() {
  const R = (id, name, slug, created) => ({ id, name, slug, image: 'abc', totalTime: '45 minutes', createdAt: created });
  const ids = ['5b6c1d2e-0000-4000-8000-000000000001', '5b6c1d2e-0000-4000-8000-000000000002', '5b6c1d2e-0000-4000-8000-000000000003'];
  return (req, res, url) => {
    if (req.headers.authorization !== `Bearer ${KEYS.mealie}`) return json(res, 401, { detail: 'Not authenticated' });
    const p = url.pathname;
    if (p === '/api/users/self') return json(res, 200, { username: 'tanner', fullName: 'Tanner', groupSlug: 'home', householdSlug: 'family' });
    if (p === '/api/app/about') return json(res, 200, { version: 'v3.5.0', production: true });
    if (p === '/api/households/statistics') return json(res, 200, { totalRecipes: 214, totalUsers: 2, totalCategories: 12, totalTags: 30, totalTools: 4 });
    if (p === '/api/households/mealplans') {
      const d = (n) => { const t = new Date(Date.now() + n * 86400000); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
      if (url.searchParams.get('start_date') !== d(0)) return json(res, 200, { items: [] });
      return json(res, 200, { page: 1, per_page: 100, total: 3, items: [
        { id: 1, date: d(0), entryType: 'dinner', title: '', recipe: R(ids[0], 'Chicken Tikka Masala', 'chicken-tikka-masala') },
        { id: 2, date: d(0), entryType: 'breakfast', title: 'Leftover pancakes', recipe: null },
        { id: 3, date: d(2), entryType: 'dinner', title: '', recipe: R(ids[1], 'Smash Burgers', 'smash-burgers') },
      ] });
    }
    if (p === '/api/recipes') return json(res, 200, { page: 1, per_page: 10, total: 214, items: [R(ids[2], 'Sourdough Focaccia', 'sourdough-focaccia'), R(ids[1], 'Smash Burgers', 'smash-burgers')] });
    if (/^\/api\/media\/recipes\/[0-9a-f-]{36}\/images\/min-original\.webp$/.test(p)) return png(res, p);
    return json(res, 404, {});
  };
}

// FreshRSS's Google Reader API
function freshrssHandler(state) {
  const token = 'tanner/0123456789abcdef';
  return async (req, res, url) => {
    const p = url.pathname;
    if (p === '/api/greader.php/accounts/ClientLogin' && req.method === 'POST') {
      const f = new URLSearchParams(await body(req));
      if (f.get('Email') !== LOGINS.freshrss.username || f.get('Passwd') !== LOGINS.freshrss.password) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end('Unauthorized!'); }
      state.freshrssLogins++;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`SID=${token}\nLSID=null\nAuth=${token}\n`);
    }
    if (req.headers.authorization !== `GoogleLogin auth=${token}`) { res.writeHead(401, { 'Content-Type': 'text/plain' }); return res.end('Unauthorized!'); }
    if (p === '/api/greader.php/reader/api/0/unread-count') return json(res, 200, { max: 142, unreadcounts: [{ id: 'feed/1', count: 100 }, { id: 'feed/2', count: 42 }, { id: 'feed/3', count: 0 }, { id: 'user/-/label/Tech', count: 142 }, { id: 'user/-/state/com.google/reading-list', count: 142 }] });
    if (p === '/api/greader.php/reader/api/0/stream/contents/user/-/state/com.google/reading-list') {
      const now = Math.floor(Date.now() / 1000);
      return json(res, 200, { items: [
        { title: 'Proxmox VE 9.2 released', published: now - 1800, canonical: [{ href: 'https://example.com/pve92' }], origin: { title: 'Proxmox news' } },
        { title: 'Self-hosting tips &amp; tricks', published: now - 7200, canonical: [{ href: 'javascript:alert(1)' }], origin: { title: 'selfh.st' } },
      ] });
    }
    return json(res, 404, {});
  };
}

// authentik's API, with an admin's token
function authentikHandler() {
  return (req, res, url) => {
    if (req.headers.authorization !== `Bearer ${KEYS.authentik}`) return json(res, 403, { detail: 'Authentication credentials were not provided.' });
    const p = url.pathname;
    const now = Date.now();
    if (p === '/api/v3/admin/version/') return json(res, 200, { version_current: '2025.10.2', version_latest: '2025.12.1', version_latest_valid: true, build_hash: 'x', outdated: true, outpost_outdated: false });
    if (p === '/api/v3/core/users/') return json(res, 200, { pagination: { count: 6 }, results: [] });
    if (p === '/api/v3/core/applications/') return json(res, 200, { pagination: { count: 11 }, results: [] });
    if (p === '/api/v3/events/events/' && url.searchParams.get('action') === 'login') return json(res, 200, { pagination: { count: 400 }, results: [
      { action: 'login', created: iso(now - 300000), user: { username: 'tanner', pk: 1 }, client_ip: '192.168.1.50' },
      { action: 'login', created: iso(now - 7200000), user: { username: 'mom', pk: 2 }, client_ip: '10.0.0.8' },
    ] });
    if (p === '/api/v3/events/events/' && url.searchParams.get('action') === 'login_failed') return json(res, 200, { pagination: { count: 90 }, results: [
      { action: 'login_failed', created: iso(now - 600000), user: { username: 'AnonymousUser' }, context: { username: 'admin' }, client_ip: '203.0.113.9' },
      { action: 'login_failed', created: iso(now - 3 * DAY), user: { username: 'AnonymousUser' }, context: { username: 'root' }, client_ip: '203.0.113.10' },
    ] });
    return json(res, 404, {});
  };
}

/* ---------- Trailarr: /api/v1 with X-API-KEY. A download "saves" a trailer into the title's folder a moment later ---------- */
function trailarrHandler(state, media) {
  const items = [
    { id: 1, arr_id: 2, is_movie: true, title: 'Paddington in Peru', year: 2024, txdb_id: '516729', monitor: false, downloaded_at: '2026-12-01T10:00:00' },
    { id: 2, arr_id: 10, is_movie: false, title: 'The Bear', year: 2022, txdb_id: '422598', monitor: true, downloaded_at: null },
    { id: 3, arr_id: 6, is_movie: true, title: 'Wicked', year: 2024, txdb_id: '402431', monitor: true, downloaded_at: null },
  ];
  const profiles = [
    { id: 1, enabled: true, for_movies: true, per_season: false, video_type: 'trailer', priority: 0, search_youtube: true, customfilter: { filter_name: 'Movies' } },
    { id: 2, enabled: false, for_movies: false, per_season: false, video_type: 'trailer', priority: 5, customfilter: { filter_name: 'Old shows' } },
    { id: 3, enabled: true, for_movies: false, per_season: false, video_type: 'trailer', priority: 1, search_youtube: true, always_search: true, customfilter: { filter_name: 'Shows' } },
    { id: 4, enabled: true, for_movies: false, per_season: false, video_type: 'featurette', priority: 9, customfilter: { filter_name: 'Featurettes' } },
  ];
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS.trailarr) return json(res, 401, { detail: 'Invalid API Key' });
    const p = url.pathname.replace(/^\/api\/v1/, '');
    if (p === '/settings/') return json(res, 200, { api_key: KEYS.trailarr, version: '0.15.2', ytdlp_version: '2026.12.01' });
    if (p === '/settings/stats') return json(res, 200, { trailers_downloaded: 812, trailers_detected: 830, movies_count: 900, movies_monitored: 70, series_count: 120, series_monitored: 18 });
    if (p === '/media/all_raw') return json(res, 200, items);
    if (p === '/media/downloading') return json(res, 200, state.trailarr.downloads.map((d) => ({ media_id: d.id, profile_id: d.profile, queued: false })));
    if (p === '/media/failing') return json(res, 200, [{ media_id: 3, title: 'Wicked', is_movie: true, profile_id: 1, profile_name: 'Movies', attempt_count: 3, last_error: 'Sign in to confirm you\'re not a bot. Add cookies in Settings > Connections.', next_eligible_at: '2026-12-21T10:00:00', upgrade: false }]);
    if (p === '/trailerprofiles/') return json(res, 200, profiles);
    // Straight from its database: yes and no are 1 and 0, and a deleted trailer keeps its line
    if (p === '/media/downloads_raw') return json(res, 200, state.trailarr.files.map(({ onDisk, ...f }, i) => ({ id: i + 1, ...f, file_exists: f.file_exists === undefined ? 1 : Number(f.file_exists) })));
    if (p === '/logs/raw') return json(res, 200, (url.searchParams.get('level') === 'ERROR' ? state.trailarr.logs : [{ id: state.trailarr.logs.length, message: 'x' }]).slice(0, Number(url.searchParams.get('limit'))));
    const scan = /^\/media\/(\d+)\/rescan_files$/.exec(p);
    if (scan && req.method === 'POST') {
      for (const f of state.trailarr.files) if (f.media_id === Number(scan[1]) && f.onDisk === false) f.file_exists = 0;
      return json(res, 200, 'scanned');
    }
    const set = /^\/trailerprofiles\/(\d+)\/setting$/.exec(p);
    if (set && req.method === 'POST') {
      return body(req).then((t) => { const b = JSON.parse(t); const pr = profiles.find((x) => x.id === Number(set[1])); pr[b.key] = b.value; json(res, 200, pr); });
    }
    const vid = /^\/media\/(\d+)\/videos$/.exec(p);
    if (vid && req.method === 'POST') { state.trailarr.videos.push([Number(vid[1]), url.searchParams.get('yt_id')]); return json(res, 201, {}); }
    const mon = /^\/media\/(\d+)\/monitor$/.exec(p);
    if (mon && req.method === 'POST') { const it = items.find((x) => x.id === Number(mon[1])); it.monitor = url.searchParams.get('monitor') !== 'false'; state.trailarr.monitored.push([it.id, it.monitor]); return json(res, 200, 'ok'); }
    if (/^\/media\/\d+\/videos\/[\w-]+$/.test(p) && req.method === 'DELETE') return json(res, 200, 'removed');
    if (p === '/files/delete' && req.method === 'DELETE') {
      // false when there's no such file (or it isn't allowed to), and then its database stays as it was
      const at = state.trailarr.files.filter((f) => f.path === url.searchParams.get('path'));
      if (state.trailarr.readOnly || !at.some((f) => f.file_exists && f.onDisk !== false)) return json(res, 200, false);
      for (const f of at) f.file_exists = 0;
      state.trailarr.deleted.push(url.searchParams.get('path'));
      return json(res, 200, true);
    }
    const dl = /^\/media\/(\d+)\/download$/.exec(p);
    if (dl && req.method === 'POST') {
      const it = items.find((x) => x.id === Number(dl[1]));
      if (!it) return json(res, 404, { detail: 'Media not found' });
      const profile = profiles.find((x) => x.id === Number(url.searchParams.get('profile_id')));
      if (!profile || profile.for_movies !== it.is_movie) return json(res, 409, { detail: 'The profile does not suit the media item' });
      const yt = url.searchParams.get('yt_id') || '';
      state.trailarr.downloads.push({ id: it.id, profile: profile.id, yt });
      state.trailarr.asked.push([it.id, yt]);
      const done = () => {
        state.trailarr.downloads = state.trailarr.downloads.filter((d) => d.id !== it.id);
        if (yt.startsWith('gone')) state.trailarr.logs.unshift({ id: state.trailarr.logs.length + 1, level: 'ERROR', mediaid: it.id, message: `Trailarr could not download the trailer for '${it.title}': Video unavailable` });
        else state.trailarr.files.push({ media_id: it.id, path: `/data/${it.is_movie ? 'movies' : 'tv'}/${it.title}/${it.title} (${it.year})-trailer.mkv`, youtube_id: yt, file_exists: 1, video_type: 'trailer', season_number: null });
      };
      // Like Trailarr: "{title} ({year})-trailer.mkv" next to the title, a little later
      if (media && !it.is_movie) {
        setTimeout(() => {
          const dir = join(media.tv, it.title);
          const src = join(media.root, dirname(MOVIE_FILES[2]).replace(/^\/data\//, ''), 'Trailers', 'Official Trailer.mp4');
          if (existsSync(dir) && existsSync(src)) copyFileSync(src, join(dir, `${it.title} (${it.year})-trailer.mp4`));
          done();
        }, Number(process.env.SB_MOCK_TRAILARR_MS || 1200)).unref?.();
      } else setTimeout(done, Number(process.env.SB_MOCK_TRAILARR_MS || 1200)).unref?.();
      return json(res, 200, 'Downloading trailer for media');
    }
    return json(res, 404, { detail: 'Not Found' });
  };
}

export async function startMocks({ media = null, hostile = false, art = false } = {}) {
  const state = makeState({ hostile });
  state.trailarr = { downloads: [], asked: [], files: [], videos: [], deleted: [], logs: [], monitored: [] };
  // YouTube is never really asked in tests: a pretend yt-dlp, and pretend titles for videos
  process.env.SB_YTDLP ||= new URL('./fake-ytdlp.mjs', import.meta.url).pathname;
  state.youtube = { 'wrongMovie1': ['The Bear (1988) Official Trailer', 'Classic Trailers'], 'networkOwn1': ['The Bear | Official Trailer | FX', 'FX Networks'], 'bearTrailer1': ['The Bear | Trailer | FX', 'FX Networks'],
    'wrongMovie2': ['Paddington 2 | Official Trailer', 'Trailer Park'], 'wrongMovie3': ['Wicked Trailer', 'Clip Corner'], 'NTvudSGfHRI': ['PADDINGTON IN PERU - Official Trailer', 'Sony Pictures Entertainment'] };
  state.v2 = makeState2();
  // Now playing: music too, the streams that were stopped (by their session's id), and what was asked
  Object.assign(state, { music: false, stopped: [], stops: [], stopIgnored: false, noPlexPass: false });
  if (art) addArt(state);
  const handlers = {
    radarr: arrHandler(state, 'movie'), sonarr: arrHandler(state, 'show'), sabnzbd: sabHandler(state), qbittorrent: qbHandler(state),
    jellyfin: jfHandler(state), plex: plexHandler(state), audiobookshelf: absHandler(state, media),
    tvmaze: tvmazeHandler(state), wikidata: wikidataHandler(state), seerr: seerrHandler(state), pulsarr: pulsarrHandler(state), plexDiscover: plexDiscoverHandler(state), plexTv: plexTvHandler(state),
    prowlarr: prowlarrHandler(state), bazarr: bazarrHandler(state), emby: embyHandler(state), tautulli: tautulliHandler(state),
    transmission: transmissionHandler(state), deluge: delugeHandler(state), nzbget: nzbgetHandler(state), lidarr: lidarrHandler(state), navidrome: navidromeHandler(state),
    immich: immichHandler(state, KEYS.immich, media ? readFileSync(join(media.root, 'outside.mp4')) : null), pihole: piholeHandler(state), adguard: adguardHandler(state), uptimekuma: uptimeKumaHandler(state), proxmox: proxmoxHandler(state),
    docker: dockerHandler(state), portainer: portainerHandler(state), homeassistant: homeAssistantHandler(state), paperless: paperlessHandler(state), speedtest: speedtestHandler(state),
    glances: glancesHandler(state), beszel: beszelHandler(state), syncthing: syncthingHandler(state), tdarr: tdarrHandler(state), nextcloud: nextcloudHandler(state),
    gluetun: gluetunHandler(state), scrutiny: scrutinyHandler(state), gatus: gatusHandler(state), traefik: traefikHandler(state), npm: npmHandler(state), vaultwarden: vaultwardenHandler(state),
    kavita: kavitaHandler(state), komga: komgaHandler(state), grimmory: grimmoryHandler(state), bookorbit: bookorbitHandler(state),
    calibreweb: calibrewebHandler(state), frigate: frigateHandler(state), unifi: unifiHandler(state), unraid: unraidHandler(state),
    truenas: (req, res) => json(res, 404, {}), truenasold: truenasOldHandler(state), tailscale: tailscaleHandler(state),
    synology: synologyHandler(state), rtorrent: rtorrentHandler(state), dockge: (req, res) => json(res, 404, {}), komodo: komodoHandler(state),
    ntfy: ntfyHandler(state), mealie: mealieHandler(state), freshrss: freshrssHandler(state), authentik: authentikHandler(state),
    trailarr: trailarrHandler(state, media),
    oembed: (req, res, url) => {
      const v = state.youtube[new URL(url.searchParams.get('url')).searchParams.get('v')];
      if (v === null) return json(res, 404, {});
      return json(res, 200, { title: v ? v[0] : 'Some video', author_name: v ? v[1] : 'Someone' });
    },
    // Stands in for the dashboard-icons site: a square PNG for every name, except "missing" and names
    // that site doesn't use (it has home-assistant.png, not homeassistant.png)
    ...handlers2(state.v2),
    // Stands in for GitHub's list of SignalBox's tags, for "a new version is out"
    github: (req, res, url) => (url.pathname === '/tags' ? json(res, 200, state.tags || [{ name: 'v0.1.0' }]) : json(res, 404, {})),
    logos: (req, res, url) => (/^\/(?!missing|homeassistant\.png)[a-z0-9-]+\.png$/.test(url.pathname) ? png(res, url.pathname, true) : json(res, 404, {})),
  };
  const servers = {};
  const urls = {};
  const tlsCert = selfSigned();
  for (const [name, h] of Object.entries(handlers)) {
    const handle = (req, res) => {
      const url = new URL(req.url, 'http://mock');
      Promise.resolve(h(req, res, url)).catch((e) => json(res, 500, { error: e.message }));
    };
    const secure = ['proxmox', 'frigate', 'unifi', 'truenas', 'truenasold', 'synology', ...SECURE2].includes(name) && tlsCert;
    const s = secure ? https.createServer(tlsCert, handle) : http.createServer(handle);
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    if (name === 'proxmox') s.on('upgrade', proxmoxUpgrade(state));
    if (name === 'homeassistant') s.on('upgrade', homeAssistantUpgrade(state));
    if (name === 'truenas') s.on('upgrade', truenasUpgrade(state));
    if (name === 'dockge') s.on('upgrade', dockgeUpgrade(state));
    if (name === 'truenasold') s.on('upgrade', (_req, socket) => ws.refuse(socket, 404, 'Not Found'));
    servers[name] = s;
    urls[name] = `${secure ? 'https' : 'http'}://127.0.0.1:${s.address().port}`;
  }
  const mc = minecraftServer();
  await new Promise((r) => mc.listen(0, '127.0.0.1', r));
  servers.minecraft = mc;
  urls.minecraft = `http://127.0.0.1:${mc.address().port}`;
  // The Trending list asks TVmaze by itself, so no test may reach the real one
  process.env.SB_TVMAZE_URL = urls.tvmaze;
  process.env.SB_OEMBED_URL = urls.oembed;
  return { state, urls, stop: () => Promise.all(Object.values(servers).map((s) => new Promise((r) => s.close(r)))) };
}
