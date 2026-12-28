// Pretend versions of the services added in 0.28 (the P3 rows of the compatibility sheet).
// Each answers just enough of the real API for SignalBox; startMocks() in mock.js runs them.

import net from 'node:net';
import { createHash, createHmac, createCipheriv, createDecipheriv } from 'node:crypto';

// MyJDownloader's AES-128-CBC: iv is the first half of the token, key the second
const encrypt = (token, text) => { const c = createCipheriv('aes-128-cbc', token.subarray(16, 32), token.subarray(0, 16)); return Buffer.concat([c.update(text, 'utf8'), c.final()]).toString('base64'); };
const decrypt = (token, b64) => { const d = createDecipheriv('aes-128-cbc', token.subarray(16, 32), token.subarray(0, 16)); return Buffer.concat([d.update(Buffer.from(b64.trim(), 'base64')), d.final()]).toString('utf8'); };

export const KEYS2 = {
  jellystat: 'jellystat-key', lazylibrarian: 'll-key', autobrr: 'autobrr-key', ombi: 'ombi-key', photoprism: 'pp-app-pass', seafile: 'seafile-token',
  technitium: 'tn-token', pfsense: 'pf-key', cloudflared: 'cf-token', pangolin: 'pangolin-key', netdata: '', healthchecks: 'hc-key', crowdsec: 'cs-bouncer',
  tandoor: 'tandoor-token', karakeep: 'kk-key', linkwarden: 'lw-token', gitea: 'gitea-token', forgejo: 'forgejo-token', n8n: 'n8n-key', gotify: 'gotify-app-token', romm: 'romm-token',
};
export const LOGINS2 = {
  kodi: { username: 'kodi', password: 'kodi-pass' }, storyteller: { username: 'tanner', password: 'st-pass' }, jdownloader: { username: 'Tanner@Example.com', password: 'jd-pass' },
  filebrowser: { username: 'admin', password: 'fb-pass' }, opnsense: { username: 'opn-key', password: 'opn-secret' }, wgeasy: { username: 'admin', password: 'wg-pass' },
};
export const CF_ACCOUNT = '0123456789abcdef0123456789abcdef';
export const SECURE2 = ['opnsense', 'pfsense'];

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}
async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}
const iso = (minsAgo) => new Date(Date.now() - minsAgo * 60000).toISOString();
const basicOk = (req, { username, password }) => req.headers.authorization === `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
const bearerOk = (req, key) => req.headers.authorization === `Bearer ${key}`;

export function makeState2() {
  return {
    kodi: { playing: true, speed: 1, stops: 0 },
    ll: { searched: 0 },
    ombi: {
      movies: [
        { id: 11, title: 'Flow', theMovieDbId: 823219, releaseDate: '2024-10-25T00:00:00', posterPath: '/flow.jpg', requestedDate: iso(60), approved: false, denied: false, available: false, requestedUser: { userName: 'mom', alias: 'Mom' } },
        { id: 12, title: 'The Brutalist', theMovieDbId: 549509, releaseDate: '2024-12-20T00:00:00', posterPath: '/brut.jpg', requestedDate: iso(600), approved: true, denied: false, available: false, requestedUser: { userName: 'jake' } },
      ],
      tv: [{ id: 21, title: 'The Bear', tvDbId: 403245, releaseDate: '2022-06-23T00:00:00', posterPath: '/bear.jpg', childRequests: [{ id: 31, requestedDate: iso(120), approved: false, denied: false, requestedUser: { userName: 'mom', alias: 'Mom' }, seasonRequests: [{ seasonNumber: 2 }] }] }],
      calls: [],
    },
    jd: { paused: false, state: 'RUNNING', calls: [] },
    technitium: { enableBlocking: true, till: null, calls: [] },
    gotify: { messages: [] },
  };
}

/* ---------- Kodi ---------- */
function kodiHandler(st) {
  return async (req, res, url) => {
    if (url.pathname.startsWith('/image/')) {
      if (!basicOk(req, LOGINS2.kodi)) return json(res, 401, {});
      if (decodeURIComponent(url.pathname.slice(7)) !== 'image://https%3a%2f%2fart.example%2fflow.jpg/') return json(res, 404, {});
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    }
    if (url.pathname !== '/jsonrpc' || req.method !== 'POST') return json(res, 404, {});
    if (!basicOk(req, LOGINS2.kodi)) return json(res, 401, {});
    const r = JSON.parse(await body(req));
    const k = st.kodi;
    const out = (result) => json(res, 200, { jsonrpc: '2.0', id: r.id, result });
    switch (r.method) {
      case 'Application.GetProperties': return out({ name: 'Kodi', version: { major: 21, minor: 2, tag: 'stable' } });
      case 'Player.GetActivePlayers': return out(k.playing ? [{ playerid: 1, playertype: 'internal', type: 'video' }] : []);
      case 'Player.GetItem': return out({ item: { type: 'episode', label: 'Hello, Ms. Cobel', title: 'Hello, Ms. Cobel', showtitle: 'Severance', season: 2, episode: 1 } });
      case 'Player.GetProperties': return out({ percentage: 42.5, speed: k.speed, time: { hours: 0, minutes: 21, seconds: 4 }, totaltime: { hours: 0, minutes: 50, seconds: 12 } });
      case 'Player.PlayPause': k.speed = k.speed ? 0 : 1; return out({ speed: k.speed });
      case 'Player.Stop': k.playing = false; k.stops++; return out('OK');
      case 'VideoLibrary.GetRecentlyAddedMovies': return out({ movies: [{ movieid: 7, label: 'Flow', title: 'Flow', year: 2024, dateadded: '2024-12-01 20:15:00' }], limits: { start: 0, end: 1, total: 1 } });
      case 'VideoLibrary.GetRecentlyAddedEpisodes': return out({ episodes: [{ episodeid: 31, label: '1x01. Pilot', showtitle: 'Silo', season: 1, tvshowid: 4, dateadded: '2024-11-30 09:00:00' }], limits: { start: 0, end: 1, total: 1 } });
      case 'VideoLibrary.GetMovieDetails': return out({ moviedetails: { movieid: r.params.movieid, label: 'Flow', art: r.params.movieid === 7 ? { poster: 'image://https%3a%2f%2fart.example%2fflow.jpg/' } : {} } });
      case 'VideoLibrary.GetTVShowDetails': return out({ tvshowdetails: { tvshowid: r.params.tvshowid, label: 'Silo', art: { poster: 'image://https%3a%2f%2fart.example%2fflow.jpg/' } } });
      default: return json(res, 200, { jsonrpc: '2.0', id: r.id, error: { code: -32601, message: 'Method not found.' } });
    }
  };
}

/* ---------- Jellystat ---------- */
function jellystatHandler(st) {
  return async (req, res, url) => {
    if (req.headers['x-api-token'] !== KEYS2.jellystat) return json(res, 401, { error: 'Unauthorized' });
    const p = url.pathname;
    if (p === '/stats/getLibraryOverview') return json(res, 200, [{ Name: 'Movies', Library_Count: 812, CollectionType: 'movies' }, { Name: 'Shows', Library_Count: 96, CollectionType: 'tvshows' }]);
    if (p === '/api/getHistory') return json(res, 200, { current_page: 1, pages: 1, size: 8, results: [
      { NowPlayingItemName: 'Hello, Ms. Cobel', SeriesName: 'Severance', SeasonNumber: 2, EpisodeNumber: 1, UserName: 'Mom', Client: 'Roku', ActivityDateInserted: iso(30) },
      { NowPlayingItemName: 'Dune: Part Two', UserName: 'Tanner', DeviceName: 'iPhone', ActivityDateInserted: iso(240) },
    ] });
    if (p === '/api/getUserHistory' && req.method === 'POST') {
      const { userid } = JSON.parse(await body(req));
      return json(res, 200, { pages: 1, results: (st.jellystatHistory || []).filter((x) => x.UserId === userid) });
    }
    if (p === '/stats/getMostViewedByType' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      return json(res, 200, b.type === 'Movie' ? [{ Name: 'Dune: Part Two', Plays: 4 }, { Name: 'Paddington', Plays: 1 }] : [{ Name: 'Severance', Plays: 9 }]);
    }
    return json(res, 404, {});
  };
}

/* ---------- Maintainerr (no key) ---------- */
function maintainerrHandler() {
  return (req, res, url) => {
    if (url.pathname === '/api/collections') return json(res, 200, [{ id: 1, title: 'Old movies nobody watched', isActive: true, deleteAfterDays: 30, type: 1 }, { id: 2, title: 'Off', isActive: false, deleteAfterDays: 5 }]);
    if (url.pathname === '/api/collections/media') {
      if (url.searchParams.get('collectionId') !== '1') return json(res, 200, []);
      return json(res, 200, [{ id: 1, tmdbId: 974576, addDate: new Date(Date.now() - 28.5 * 86400000).toISOString() }, { id: 2, tmdbId: 999999, addDate: new Date(Date.now() - 2 * 86400000).toISOString() }]);
    }
    return json(res, 404, {});
  };
}

/* ---------- Storyteller (form sign-in, bearer) ---------- */
function storytellerHandler() {
  const TOKEN = 'st-access-token';
  return async (req, res, url) => {
    if (url.pathname === '/api/token' && req.method === 'POST') {
      const f = new URLSearchParams(await body(req));
      if (f.get('username') !== LOGINS2.storyteller.username || f.get('password') !== LOGINS2.storyteller.password) return json(res, 401, { detail: 'Incorrect username or password' });
      return json(res, 200, { access_token: TOKEN, token_type: 'bearer' });
    }
    if (!bearerOk(req, TOKEN)) return json(res, 401, {});
    if (url.pathname === '/api/books') {
      const all = [
        { uuid: 'a', title: 'Piranesi', authors: [{ name: 'Susanna Clarke' }], processing_status: { is_processing: false, is_queued: false } },
        { uuid: 'b', title: 'Project Hail Mary', authors: [{ name: 'Andy Weir' }], processing_status: { is_processing: true, is_queued: false } },
        { uuid: 'c', title: 'The Hobbit', authors: [{ name: 'J. R. R. Tolkien' }] },
      ];
      return json(res, 200, url.searchParams.has('synced') ? all.slice(0, 1) : all);
    }
    return json(res, 404, {});
  };
}

/* ---------- RomM ---------- */
function rommHandler() {
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.romm)) return json(res, 403, { detail: 'Forbidden' });
    if (url.pathname === '/api/stats') return json(res, 200, { PLATFORMS: 6, ROMS: 1342, SAVES: 41, STATES: 12, SCREENSHOTS: 3, TOTAL_FILESIZE_BYTES: 412 * 2 ** 30 });
    if (url.pathname === '/api/heartbeat') return json(res, 200, { SYSTEM: { VERSION: '4.1.0' } });
    if (url.pathname === '/api/roms') return json(res, 200, { items: [{ name: 'Chrono Trigger', platform_display_name: 'Super Nintendo', created_at: iso(90) }, { name: 'Metroid Prime', platform_display_name: 'GameCube', created_at: iso(3000) }], total: 2 });
    return json(res, 404, {});
  };
}

/* ---------- LazyLibrarian (key in the query, like the real one) ---------- */
function lazylibrarianHandler(st) {
  return (req, res, url) => {
    if (url.pathname !== '/api') return json(res, 404, {});
    if (url.searchParams.get('apikey') !== KEYS2.lazylibrarian) { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('Incorrect API key'); }
    const cmd = url.searchParams.get('cmd');
    if (cmd === 'getVersion') return json(res, 200, { install_type: 'docker', current_version: 'a1b2c3d4e5f6', latest_version: 'a1b2c3d4e5f6' });
    if (cmd === 'getWanted') return json(res, 200, [{ BookName: 'The Will of the Many', AuthorName: 'James Islington', BookDate: '2023-05-23' }, { BookName: 'Mistborn', AuthorName: 'Brandon Sanderson', BookDate: '2006-07-17' }]);
    if (cmd === 'getSnatched') return json(res, 200, [{ BookName: 'Dune' }]);
    if (cmd === 'forceBookSearch') { st.ll.searched++; res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('OK'); }
    return json(res, 200, {});
  };
}

/* ---------- autobrr ---------- */
function autobrrHandler() {
  return (req, res, url) => {
    if (req.headers['x-api-token'] !== KEYS2.autobrr) return json(res, 401, {});
    if (url.pathname === '/api/config') return json(res, 200, { version: 'v1.62.0', host: '0.0.0.0', port: 7474 });
    if (url.pathname === '/api/release/stats') return json(res, 200, { total_count: 1520, filtered_count: 80, filter_rejected_count: 1440, push_approved_count: 61, push_rejected_count: 17, push_error_count: 2 });
    if (url.pathname === '/api/release') return json(res, 200, { data: [
      { name: 'Severance.S02E02.1080p.WEB.h264', indexer: { name: 'TorrentLeech' }, filter: 'TV 1080p', timestamp: iso(15), action_status: [{ status: 'PUSH_APPROVED' }] },
      { name: 'Some.Movie.2024.2160p', indexer: { name: 'IPT' }, filter: 'Movies', timestamp: iso(70), action_status: [{ status: 'PUSH_ERROR' }] },
    ], count: 2 });
    if (url.pathname === '/api/filters') return json(res, 200, [{ id: 1, name: 'TV 1080p', enabled: true }, { id: 2, name: 'Movies', enabled: true }, { id: 3, name: 'Old', enabled: false }]);
    return json(res, 404, {});
  };
}

/* ---------- Ombi ---------- */
function ombiHandler(st) {
  return async (req, res, url) => {
    if (req.headers.apikey !== KEYS2.ombi) return json(res, 401, {});
    const p = url.pathname;
    const o = st.ombi;
    if (p === '/api/v1/Request/movie/total') return json(res, 200, o.movies.length);
    if (p === '/api/v1/Status/info') return json(res, 200, { version: '4.47.1' });
    if (p === '/api/v1/Request/movie') return json(res, 200, o.movies);
    if (p === '/api/v1/Request/tvlite') return json(res, 200, o.tv);
    const m = p.match(/^\/api\/v1\/Request\/(movie|tv)\/(approve|deny)$/);
    if (m) {
      const b = JSON.parse(await body(req));
      o.calls.push({ kind: m[1], what: m[2], method: req.method, ...b });
      const list = m[1] === 'movie' ? o.movies : o.tv.flatMap((t) => t.childRequests);
      const r = list.find((x) => x.id === b.id);
      if (!r) return json(res, 200, { isError: true, errorMessage: 'Request does not exist' });
      if (m[2] === 'approve') r.approved = true; else { r.denied = true; r.deniedReason = b.reason; }
      return json(res, 200, { result: true, isError: false });
    }
    return json(res, 404, {});
  };
}

/* ---------- MyJDownloader: the real derivation, so a wrong password fails the same way ---------- */
function jdHandler(st) {
  const sha = (...parts) => createHash('sha256').update(Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(String(p)))))).digest();
  const { username, password } = LOGINS2.jdownloader;
  const login = sha(username.toLowerCase() + password + 'server');
  const device = sha(username.toLowerCase() + password + 'device');
  const sessiontoken = 'ab12cd34ef56ab12cd34ef56ab12cd34';
  const stBuf = Buffer.from(sessiontoken, 'hex');
  const serverToken = sha(login, stBuf);
  const deviceToken = sha(device, stBuf);
  const signedBy = (url, key) => {
    const q = url.pathname + url.search.replace(/&signature=[0-9a-f]+$/, '');
    return url.searchParams.get('signature') === createHmac('sha256', key).update(q).digest('hex');
  };
  const enc = (res, key, data) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(encrypt(key, JSON.stringify(data))); };
  const links = [
    { uuid: 1, name: 'Linux.ISO.part1.rar', bytesLoaded: 600 * 2 ** 20, bytesTotal: 1000 * 2 ** 20, speed: 4 * 2 ** 20, running: true, finished: false, enabled: true, eta: 100, status: 'Downloading' },
    { uuid: 2, name: 'Linux.ISO.part2.rar', bytesLoaded: 0, bytesTotal: 1000 * 2 ** 20, speed: 0, running: false, finished: false, enabled: true },
    { uuid: 3, name: 'Podcast episode 12.mp3', bytesLoaded: 80 * 2 ** 20, bytesTotal: 80 * 2 ** 20, finished: true, enabled: true, finishedDate: Date.now() - 3600000, status: 'Finished' },
  ];
  return async (req, res, url) => {
    if (url.pathname === '/my/connect') {
      if (url.searchParams.get('email') !== username.toLowerCase() || !signedBy(url, login)) return json(res, 403, { src: 'MYJD', type: 'AUTH_FAILED' });
      return enc(res, login, { sessiontoken, regaintoken: 'r', rid: Number(url.searchParams.get('rid')) });
    }
    if (url.pathname === '/my/listdevices') {
      if (url.searchParams.get('sessiontoken') !== sessiontoken || !signedBy(url, serverToken)) return json(res, 403, { src: 'MYJD', type: 'TOKEN_INVALID' });
      return enc(res, serverToken, { list: [{ id: 'dev1', type: 'jd', name: 'JDownloader@nas' }], rid: Number(url.searchParams.get('rid')) });
    }
    const m = url.pathname.match(/^\/t_([0-9a-f]+)_(\w+)(\/.+)$/);
    if (m && req.method === 'POST') {
      if (m[1] !== sessiontoken || m[2] !== 'dev1') return json(res, 403, { src: 'MYJD', type: 'TOKEN_INVALID' });
      const b = JSON.parse(decrypt(deviceToken, await body(req)));
      st.jd.calls.push({ path: m[3], params: b.params });
      const out = (data) => enc(res, deviceToken, { data, rid: b.rid });
      switch (m[3]) {
        case '/downloadsV2/queryLinks': return out(links);
        case '/downloadsV2/cleanup': { const ids = JSON.parse(b.params[0]); for (const x of ids) links.splice(links.findIndex((l) => l.uuid === x), 1); return out(true); }
        case '/downloadcontroller/getCurrentState': return out(st.jd.state);
        case '/downloadcontroller/getSpeedInBps': return out(st.jd.state === 'RUNNING' ? 4 * 2 ** 20 : 0);
        case '/downloadcontroller/pause': st.jd.state = b.params[0] === 'true' ? 'PAUSE' : 'RUNNING'; return out(true);
        case '/downloadcontroller/start': st.jd.state = 'RUNNING'; return out(true);
        default: return json(res, 404, {});
      }
    }
    return json(res, 404, {});
  };
}

/* ---------- PhotoPrism ---------- */
function photoprismHandler() {
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.photoprism)) return json(res, 401, { error: 'Unauthorized' });
    if (url.pathname === '/api/v1/config') return json(res, 200, { version: '240915-e1280b2fb-Linux-AMD64', count: { all: 18450, photos: 17920, videos: 530, albums: 44, review: 12 } });
    if (url.pathname === '/api/v1/photos') return json(res, 200, [{ Title: 'Lake at sunset', PlaceLabel: 'Duluth, Minnesota', CameraModel: 'iPhone 15', TakenAt: iso(300) }]);
    return json(res, 404, {});
  };
}

/* ---------- FileBrowser ---------- */
function filebrowserHandler(st) {
  const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyIjoxfQ.c2lnbmF0dXJl';
  st.fbLogins = 0;
  return async (req, res, url) => {
    if (url.pathname === '/api/login' && req.method === 'POST') {
      const b = JSON.parse(await body(req));
      if (b.username !== LOGINS2.filebrowser.username || b.password !== LOGINS2.filebrowser.password) { res.writeHead(403); return res.end('403 Forbidden'); }
      st.fbLogins++;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(TOKEN);
    }
    if (req.headers['x-auth'] !== TOKEN) return json(res, 401, {});
    if (url.pathname === '/api/usage/') return json(res, 200, { total: 4 * 2 ** 40, used: 3.7 * 2 ** 40 });
    if (url.pathname === '/api/shares') return json(res, 200, [{ hash: 'x' }, { hash: 'y' }]);
    return json(res, 404, {});
  };
}

/* ---------- Seafile ---------- */
function seafileHandler() {
  return (req, res, url) => {
    if (req.headers.authorization !== `Token ${KEYS2.seafile}`) return json(res, 401, { detail: 'Invalid token' });
    if (url.pathname === '/api2/account/info/') return json(res, 200, { usage: 52 * 2 ** 30, total: -2, email: 'x' });
    if (url.pathname === '/api2/server-info/') return json(res, 200, { version: '11.0.12' });
    if (url.pathname === '/api2/repos/') return json(res, 200, [{ name: 'Documents', size: 3 * 2 ** 30, mtime: Math.floor(Date.now() / 1000) - 600 }, { name: 'Taxes', size: 2 ** 28, mtime: Math.floor(Date.now() / 1000) - 86400 * 9, encrypted: true }]);
    return json(res, 404, {});
  };
}

/* ---------- Technitium ---------- */
function technitiumHandler(st) {
  return (req, res, url) => {
    if (!url.pathname.startsWith('/api/')) return json(res, 404, {});
    if (!bearerOk(req, KEYS2.technitium)) return json(res, 200, { status: 'invalid-token', errorMessage: 'Invalid token or session expired.' });
    const t = st.technitium;
    const ok = (response) => json(res, 200, { status: 'ok', response });
    t.calls.push(url.pathname + url.search);
    switch (url.pathname) {
      case '/api/settings/get': return ok({ version: '13.6', enableBlocking: t.enableBlocking, temporaryDisableBlockingTill: t.till });
      case '/api/dashboard/stats/get': return ok({ stats: { totalQueries: 20000, totalBlocked: 3000, totalClients: 14, blockListZones: 250000, blockedZones: 12 } });
      case '/api/dashboard/stats/getTop': return ok({ topBlockedDomains: [{ name: 'ads.example.com', hits: 900 }, { name: 'tracker.example.net', hits: 400 }] });
      case '/api/settings/temporaryDisableBlocking': t.till = new Date(Date.now() + Number(url.searchParams.get('minutes')) * 60000).toISOString(); return ok({ temporaryDisableBlockingTill: t.till });
      case '/api/settings/set': if (url.searchParams.get('enableBlocking') === 'true') { t.enableBlocking = true; t.till = null; } return ok({});
      default: return json(res, 404, {});
    }
  };
}

/* ---------- OPNsense (https) ---------- */
function opnsenseHandler() {
  return (req, res, url) => {
    if (!basicOk(req, LOGINS2.opnsense)) return json(res, 401, { status: 401, message: 'Authentication Failed' });
    if (url.pathname === '/api/core/firmware/status') return json(res, 200, { product: { product_version: '25.7.4', product_name: 'OPNsense' }, status: 'update', status_msg: 'There are 3 updates available' });
    if (url.pathname === '/api/routes/gateway/status') return json(res, 200, { items: [{ name: 'WAN_DHCP', address: '203.0.113.1', status: 'none', delay: '8.2 ms', loss: '0.0 %' }, { name: 'WAN_LTE', address: '10.64.0.1', status: 'down', delay: '~', loss: '~' }], status: 'ok' });
    if (url.pathname === '/api/diagnostics/traffic/interface') return json(res, 200, { interfaces: { wan: { name: 'WAN', 'bytes received': 512 * 2 ** 30, 'bytes transmitted': 40 * 2 ** 30 } } });
    return json(res, 404, {});
  };
}

/* ---------- pfSense REST API (https) ---------- */
function pfsenseHandler() {
  const wrap = (res, data) => json(res, 200, { code: 200, status: 'ok', response_id: 'SUCCESS', message: '', data });
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS2.pfsense) return json(res, 401, { code: 401, status: 'unauthorized', data: [] });
    if (url.pathname === '/api/v2/system/version') return wrap(res, { version: '2.8.0-RELEASE', base: '2.8.0' });
    if (url.pathname === '/api/v2/status/gateways') return wrap(res, [{ name: 'WAN_DHCP', monitorip: '1.1.1.1', delay: '9.1ms', loss: '0.0%', status: 'online' }]);
    if (url.pathname === '/api/v2/status/system') return wrap(res, { cpu_usage: 7.4, mem_usage: 31, uptime: '12 Days 03 Hours' });
    if (url.pathname === '/api/v2/status/interfaces') return wrap(res, [{ name: 'wan', descr: 'WAN', status: 'up', inbytes: 2 ** 34, outbytes: 2 ** 31 }]);
    return json(res, 404, {});
  };
}

/* ---------- wg-easy 15 ---------- */
function wgeasyHandler() {
  return (req, res, url) => {
    if (!basicOk(req, LOGINS2.wgeasy)) return json(res, 401, {});
    if (url.pathname === '/api/client') return json(res, 200, [
      { id: 1, name: 'Tanner iPhone', ipv4Address: '10.8.0.2', enabled: true, latestHandshakeAt: iso(1), transferRx: 2 ** 30, transferTx: 2 ** 27 },
      { id: 2, name: 'Laptop', ipv4Address: '10.8.0.3', enabled: true, latestHandshakeAt: iso(600), transferRx: 0, transferTx: 0 },
      { id: 3, name: 'Old tablet', ipv4Address: '10.8.0.4', enabled: false, latestHandshakeAt: null },
    ]);
    return json(res, 404, {});
  };
}

/* ---------- Caddy admin API ---------- */
function caddyHandler(st) {
  return (req, res, url) => {
    // Like Caddy 2.11 and newer: anything that looks like a browser needs an allowed origin
    if (st.caddyRefuses || 'sec-fetch-mode' in req.headers || 'origin' in req.headers) return json(res, 403, { error: "client is not allowed to access from origin ''" });
    if (url.pathname === '/config/') return json(res, 200, { apps: { http: { servers: { srv0: { listen: [':443'], routes: [
      { match: [{ host: ['jellyfin.example.com'] }], handle: [{ handler: 'subroute', routes: [{ handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: '192.168.1.20:8096' }] }] }] }] },
      { match: [{ host: ['signalbox.example.com'] }], handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: '192.168.1.20:8484' }] }] },
      // A sign-in check in front: its own error page and the site behind it
      { match: [{ host: ['radarr.example.com'] }], handle: [{ handler: 'subroute', routes: [{ handle: [{ handler: 'static_response', status_code: 403 }] }, { handle: [{ handler: 'reverse_proxy', upstreams: [{ dial: '192.168.1.20:7878' }] }] }] }] },
      { match: [{ host: ['static.example.com'] }], handle: [{ handler: 'file_server', root: '/srv' }] },
    ] } } } } });
    if (url.pathname === '/reverse_proxy/upstreams') return json(res, 200, [{ address: '192.168.1.20:8096', num_requests: 0, fails: 0 }, { address: '192.168.1.20:8484', num_requests: 1, fails: 2 }]);
    return json(res, 404, {});
  };
}

/* ---------- Cloudflare Tunnels ---------- */
function cloudflareHandler() {
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.cloudflared)) return json(res, 403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });
    if (url.pathname === `/accounts/${CF_ACCOUNT}/cfd_tunnel`) return json(res, 200, { success: true, result: [
      { id: 't1', name: 'home', status: 'healthy', connections: [{ colo_name: 'ORD' }, { colo_name: 'DFW' }] },
      { id: 't2', name: 'cabin', status: 'down', connections: [] },
    ] });
    return json(res, 404, { success: false });
  };
}

/* ---------- Pangolin integration API ---------- */
function pangolinHandler() {
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.pangolin)) return json(res, 401, { success: false });
    if (url.pathname === '/v1/org/home/sites') return json(res, 200, { data: { sites: [{ siteId: 1, name: 'House', type: 'newt', online: true }, { siteId: 2, name: 'Garage Pi', type: 'newt', online: false }], pagination: {} }, success: true });
    if (url.pathname === '/v1/org/home/resources') return json(res, 200, { data: { resources: [{ name: 'Jellyfin', fullDomain: 'jf.example.com', enabled: true }] }, success: true });
    return json(res, 404, { success: false });
  };
}

/* ---------- Netdata, Healthchecks, CrowdSec ---------- */
function netdataHandler() {
  return (req, res, url) => {
    if (url.pathname === '/api/v1/info') return json(res, 200, { version: 'v2.7.1', os_name: 'Debian GNU/Linux', cores_total: '8', ram_total: String(32 * 2 ** 30) });
    if (url.pathname === '/api/v1/alarms') return json(res, 200, { alarms: {
      'disk.root': { name: 'disk_space_usage', chart: 'disk_space._', status: 'WARNING', info: 'Disk / is 85% full', value_string: '85%' },
      'ram': { name: 'ram_in_use', chart: 'system.ram', status: 'CRITICAL', info: 'RAM is almost full', value_string: '97%' },
      'ok': { name: 'cpu', status: 'CLEAR' },
    } });
    return json(res, 404, {});
  };
}
function healthchecksHandler() {
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS2.healthchecks) return json(res, 401, { error: 'wrong api key' });
    if (url.pathname === '/api/v3/checks/') return json(res, 200, { checks: [
      { name: 'Nightly backup', status: 'up', last_ping: iso(300) },
      { name: 'Certificate renew', status: 'down', last_ping: iso(60 * 50) },
      { name: 'Photos sync', status: 'grace', last_ping: iso(70) },
      { name: 'Paused job', status: 'paused', last_ping: null },
    ] });
    return json(res, 404, {});
  };
}
function crowdsecHandler() {
  return (req, res, url) => {
    if (req.headers['x-api-key'] !== KEYS2.crowdsec) return json(res, 403, { message: 'access forbidden' });
    if (url.pathname === '/v1/decisions') return json(res, 200, [
      { origin: 'crowdsec', scenario: 'crowdsecurity/ssh-bf', type: 'ban', value: '198.51.100.7', duration: '3h59m' },
      { origin: 'CAPI', scenario: 'crowdsecurity/http-probing', type: 'ban', value: '203.0.113.9', duration: '150h' },
      { origin: 'CAPI', scenario: 'crowdsecurity/http-probing', type: 'ban', value: '203.0.113.10', duration: '150h' },
    ]);
    return json(res, 404, {});
  };
}

/* ---------- Karakeep, Linkwarden, n8n, Gitea/Forgejo, Tandoor, Gotify ---------- */
function karakeepHandler() {
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.karakeep)) return json(res, 401, {});
    if (url.pathname === '/api/v1/bookmarks') return json(res, 200, { bookmarks: [{ title: 'How DNS works', createdAt: iso(20), content: { type: 'link', url: 'https://www.example.com/dns' } }, { createdAt: iso(800), content: { type: 'text', text: 'note' } }], nextCursor: null });
    return json(res, 404, {});
  };
}
function linkwardenHandler() {
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.linkwarden)) return json(res, 401, {});
    if (url.pathname === '/api/v1/links') return json(res, 200, { response: [{ name: 'Selfhosted guide', url: 'https://example.org/guide', createdAt: iso(45), collection: { name: 'Homelab' } }, { name: 'Bad link', url: 'javascript:alert(1)', createdAt: iso(90) }] });
    return json(res, 404, {});
  };
}
function n8nHandler() {
  return (req, res, url) => {
    if (req.headers['x-n8n-api-key'] !== KEYS2.n8n) return json(res, 401, { message: 'unauthorized' });
    if (url.pathname === '/api/v1/workflows') return json(res, 200, { data: [{ id: 'w1', name: 'Backup reminder', active: true }, { id: 'w2', name: 'RSS to ntfy', active: true }, { id: 'w3', name: 'Draft', active: false }], nextCursor: null });
    if (url.pathname === '/api/v1/executions') return json(res, 200, { data: [{ id: 9, workflowId: 'w2', mode: 'trigger', status: 'error', startedAt: iso(100), stoppedAt: iso(99) }, { id: 3, workflowId: 'w1', mode: 'manual', status: 'error', startedAt: iso(60 * 24 * 10), stoppedAt: iso(60 * 24 * 10) }] });
    return json(res, 404, {});
  };
}
function forgeHandler(key, version) {
  return (req, res, url) => {
    if (url.pathname === '/api/v1/version') return json(res, 200, { version });
    if (req.headers.authorization !== `token ${key}`) return json(res, 401, { message: 'token is required' });
    if (url.pathname === '/api/v1/user') return json(res, 200, { login: 'tanner' });
    if (url.pathname === '/api/v1/repos/search') return json(res, 200, { ok: true, data: [{ full_name: 'tanner/homelab' }, { full_name: 'tanner/dotfiles' }] });
    if (url.pathname === '/api/v1/repos/issues/search') {
      const pulls = url.searchParams.get('type') === 'pulls';
      return json(res, 200, pulls ? [{ title: 'Bump Caddy', repository: { full_name: 'tanner/homelab' }, updated_at: iso(30), html_url: 'https://git.example.com/tanner/homelab/pulls/4' }] : [{ title: 'Backups fail on Sundays', repository: { full_name: 'tanner/homelab' }, updated_at: iso(200), html_url: 'https://git.example.com/tanner/homelab/issues/3' }]);
    }
    return json(res, 404, {});
  };
}
function tandoorHandler() {
  const day = (n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  return (req, res, url) => {
    if (!bearerOk(req, KEYS2.tandoor)) return json(res, 403, { detail: 'Authentication credentials were not provided.' });
    if (url.pathname === '/api/recipe/') return json(res, 200, { count: 57, results: [{ id: 7, name: 'Chicken tikka masala', working_time: 20, waiting_time: 25 }] });
    if (url.pathname === '/api/meal-plan/') return json(res, 200, [{ from_date: `${day(0)}T00:00:00`, meal_type: { name: 'Dinner' }, recipe: { id: 7, name: 'Chicken tikka masala', working_time: 20, waiting_time: 25 } }, { from_date: `${day(1)}T00:00:00`, meal_type: { name: 'Lunch' }, title: 'Leftovers' }]);
    return json(res, 404, {});
  };
}
function gotifyHandler(st) {
  return async (req, res, url) => {
    if (url.pathname === '/version') return json(res, 200, { version: '2.6.3', commit: 'x', buildDate: 'y' });
    if (url.pathname === '/message' && req.method === 'POST') {
      if (req.headers['x-gotify-key'] !== KEYS2.gotify) return json(res, 401, { error: 'Unauthorized', errorCode: 401 });
      const m = JSON.parse(await body(req));
      st.gotify.messages.push(m);
      return json(res, 200, { id: st.gotify.messages.length, ...m });
    }
    return json(res, 404, {});
  };
}

/* ---------- Up/down only ---------- */
const autheliaHandler = () => (req, res, url) => (url.pathname === '/api/health' ? json(res, 200, { status: 'OK' }) : json(res, 404, {}));
const pocketidHandler = () => (req, res, url) => { if (url.pathname === '/healthz') { res.writeHead(204); return res.end(); } return json(res, 404, {}); };
const actualHandler = () => (req, res, url) => (url.pathname === '/health' ? json(res, 200, { status: 'UP' }) : url.pathname === '/info' ? json(res, 200, { build: { name: '@actual-app/sync-server', version: '25.12.0' } }) : json(res, 404, {}));
const scryptedHandler = () => (req, res, url) => (url.pathname === '/login' && req.method === 'GET' ? json(res, 200, { hasLogin: true, error: 'Not logged in.' }) : json(res, 404, {}));

export function handlers2(st) {
  return {
    kodi: kodiHandler(st), jellystat: jellystatHandler(st), maintainerr: maintainerrHandler(), storyteller: storytellerHandler(), romm: rommHandler(),
    lazylibrarian: lazylibrarianHandler(st), autobrr: autobrrHandler(), ombi: ombiHandler(st), jdownloader: jdHandler(st),
    photoprism: photoprismHandler(), filebrowser: filebrowserHandler(st), seafile: seafileHandler(), technitium: technitiumHandler(st),
    opnsense: opnsenseHandler(), pfsense: pfsenseHandler(), wgeasy: wgeasyHandler(), caddy: caddyHandler(st), cloudflared: cloudflareHandler(), pangolin: pangolinHandler(),
    netdata: netdataHandler(), healthchecks: healthchecksHandler(), crowdsec: crowdsecHandler(),
    karakeep: karakeepHandler(), linkwarden: linkwardenHandler(), n8n: n8nHandler(), gitea: forgeHandler(KEYS2.gitea, '1.25.1'), forgejo: forgeHandler(KEYS2.forgejo, '13.0.2+gitea-1.22.0'),
    tandoor: tandoorHandler(), gotify: gotifyHandler(st),
    authelia: autheliaHandler(), pocketid: pocketidHandler(), actual: actualHandler(), scrypted: scryptedHandler(),
  };
}

/* ---------- Minecraft: a TCP server that answers the status ping ---------- */
const varint = (n) => { const out = []; let v = n >>> 0; do { let b = v & 0x7f; v >>>= 7; if (v) b |= 0x80; out.push(b); } while (v); return Buffer.from(out); };
export function minecraftServer() {
  const status = { version: { name: '1.21.4', protocol: 769 }, players: { max: 20, online: 2, sample: [{ name: 'tanner_t', id: 'a' }, { name: '§cBad Name!', id: 'b' }] }, description: { text: 'Home server', extra: [{ text: ' §ahi' }] } };
  return net.createServer((sock) => {
    let got = Buffer.alloc(0);
    sock.on('data', (d) => {
      got = Buffer.concat([got, d]);
      // handshake + status request arrive together; answer once we've seen the 2-byte status request
      if (got.length >= 2 && got.subarray(-2).equals(Buffer.from([1, 0]))) {
        const s = Buffer.from(JSON.stringify(status));
        const pkt = Buffer.concat([varint(0), varint(s.length), s]);
        sock.end(Buffer.concat([varint(pkt.length), pkt]));
      }
    });
    sock.on('error', () => {});
  });
}
