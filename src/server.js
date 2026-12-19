// SignalBox: one small Node server that serves the web app, signs people in, and talks to your services.
// No dependencies beyond Node 22. Settings, people and requests live in /config/signalbox.json.

import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import * as store from './store.js';
import * as auth from './auth.js';
import * as services from './services/index.js';
import * as catalog from './services/catalog.js';
import * as arr from './services/arr.js';
import * as downloads from './services/downloads.js';
import * as media from './services/media.js';
import * as requests from './requests.js';
import * as synced from './synced.js';
import * as prowlarr from './services/prowlarr.js';
import * as bazarr from './services/bazarr.js';
import * as tautulli from './services/tautulli.js';
import * as lidarr from './services/lidarr.js';
import * as navidrome from './services/navidrome.js';
import * as immich from './services/immich.js';
import * as dns from './services/dns.js';
import * as uptimekuma from './services/uptimekuma.js';
import * as gluetun from './services/gluetun.js';
import * as scrutiny from './services/scrutiny.js';
import * as proxies from './services/proxies.js';
import * as readers from './services/readers.js';
import * as frigate from './services/frigate.js';
import * as unifi from './services/unifi.js';
import * as nas from './services/nas.js';
import * as tailscale from './services/tailscale.js';
import * as stacks from './services/stacks.js';
import * as ntfy from './services/ntfy.js';
import * as mealie from './services/mealie.js';
import * as freshrss from './services/freshrss.js';
import * as authentik from './services/authentik.js';
import * as alerts from './alerts.js';
import * as media2 from './services/media2.js';
import * as arr2 from './services/arr2.js';
import * as files from './services/files.js';
import * as network2 from './services/network2.js';
import * as monitor2 from './services/monitor2.js';
import * as everyday2 from './services/everyday2.js';
import { mergeCards } from './services/kit.js';
import * as proxmox from './services/proxmox.js';
import * as homeassistant from './services/homeassistant.js';
import * as containers from './services/containers.js';
import * as paperless from './services/paperless.js';
import * as speedtest from './services/speedtest.js';
import * as hosts from './services/hosts.js';
import * as syncthing from './services/syncthing.js';
import * as tdarr from './services/tdarr.js';
import * as nextcloud from './services/nextcloud.js';
import * as library from './library.js';
import * as books from './books.js';
import * as progress from './progress.js';
import { createReadStream, statSync } from 'node:fs';
import * as transcode from './transcode.js';
import * as tv from './tv.js';
import * as logos from './logos.js';
import * as releases from './releases.js';
import * as term from './term.js';
import * as ws from './ws.js';
import { qrPng } from './qr.js';
import * as reader from './reader.js';
import * as subs from './subs.js';
import * as bif from './bif.js';
import { isInt, pump, redact, UpstreamError } from './util.js';

const VERSION = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
const PORT = Number(process.env.PORT) || 1111;
const TRUST_PROXY = process.env.SB_TRUST_PROXY === '1';
const PUBLIC = new URL('../public/', import.meta.url).pathname;
const MAX_BODY = 16 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "connect-src 'self'",
  "img-src 'self' data: https://image.tmdb.org https://artworks.thetvdb.com", "media-src 'self' blob:", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
].join('; ');
// The LG and Samsung TV apps show the TV page (/tv/) inside their own start page, which is a local file on the TV.
// Only those local pages may frame it; no website can.
const CSP_TV = CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self' file:");

/** Security headers for every answer; pass null for a header to leave it out */
function headers(extra = {}) {
  const h = {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Content-Security-Policy': CSP, ...extra,
  };
  for (const k of Object.keys(h)) if (h[k] == null) delete h[k];
  return h;
}

const gzipOk = (req) => !!req && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));

function send(res, status, data, extra = {}) {
  let body = Buffer.from(JSON.stringify(data));
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra };
  // Big lists (the whole library, history) shrink to about a fifth, which matters most on a phone away from home.
  // Only for browsers: the TV app gets plain answers, since not every Roku handles compressed ones.
  if (body.length > 4096 && gzipOk(res.req) && !String(res.req.url || '').startsWith('/api/tv/')) { body = gzipSync(body, { level: 5 }); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
  h['Content-Length'] = String(body.length);
  res.writeHead(status, headers(h));
  res.end(body);
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new UpstreamError('Request too large', 413);
    chunks.push(c);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    throw new UpstreamError('Bad JSON', 400);
  }
}

const clientIp = (req) => {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',').pop().trim();
  return req.socket.remoteAddress || '';
};
/** The address phones should open: SB_PUBLIC_URL if set, else the address the TV itself used to reach SignalBox. */
function publicBase(req) {
  const env = String(process.env.SB_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/?#\s]+$/i.test(env)) return env;
  const host = String(req.headers.host || '').trim();
  const ok = /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) || /^\[[0-9a-f:.]+\](:\d{1,5})?$/i.test(host);
  return `${isHttps(req) ? 'https' : 'http'}://${ok ? host : 'localhost'}`;
}
const isHttps = (req) => !!req.socket.encrypted || (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');

/** Runs one card's loader; a broken service shows as an error on its card only. */
async function section(fn) {
  try {
    return await fn();
  } catch (err) {
    console.error(`[signalbox] ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
    return { configured: true, error: err.message };
  }
}

const ANY = 'any';
const ADMIN = 'admin';
const id = (m) => Number(m[1]);

// [method, path, who may call it, handler(match, body, query, user, req, res)]
const routes = [
  ['GET', /^\/api\/me$/, ANY, async (_m, _b, _q, { sessionHash, ...u }) => ({ user: u, dashboard: auth.dashboardOf(u.id), theme: auth.themeOf(u.id), connected: services.connected(), version: VERSION, logos: logos.enabled(), canConvert: transcode.settings().enabled && !!(await transcode.tools()).ffmpeg })],
  ['POST', /^\/api\/me\/dashboard$/, ANY, (_m, b, _q, u) => auth.setDashboard(u, b)],
  ['POST', /^\/api\/me\/theme$/, ANY, (_m, b, _q, u) => auth.setTheme(u, b.theme)],
  // What the getting-started guide can tick off by itself
  ['GET', /^\/api\/guide$/, ANY, (_m, _b, _q, u) => guide(u)],
  ['POST', /^\/api\/me\/password$/, ANY, async (_m, b, _q, u) => { await auth.changeOwnPassword(u, b); return { ok: true }; }],

  // Dashboard
  ['GET', /^\/api\/live$/, ANY, async (_m, _b, _q, u) => {
    if (u.role !== 'admin') return { at: Date.now(), pending: requests.pendingCount() };
    const pending = await synced.pendingCount();
    const [dl, playing, ours] = await Promise.all([section(downloads.all), section(media.nowPlaying), progress.watchingNow().catch(() => [])]);
    let play = playing;
    if (ours.length) {
      // People watching in SignalBox's own player, alongside Plex and Jellyfin
      const theirs = playing && !playing.error && playing.sessions ? playing.sessions : [];
      const errors = [...((playing && playing.errors) || []), ...(playing && playing.error ? [playing.error] : [])];
      play = { configured: true, sessions: [...ours, ...theirs], errors };
    }
    if (play && play.sessions) {
      play = { ...play, sessions: await Promise.all(play.sessions.map(async (x) => (x.link !== undefined ? x : { ...x, link: await library.linkFor(x.kind, x.title, x.year) }))) };
    }
    if (play && play.sessions) play = { ...play, totalKbps: play.sessions.reduce((t, x) => t + (Number(x.kbps) || 0), 0) };
    return { at: Date.now(), downloads: dl, playing: play, pending };
  }],
  ['GET', /^\/api\/health$/, ADMIN, () => services.health()],
  // The bell: things that need an admin (a service down, a disk almost full, a stuck download, a new version)
  ['GET', /^\/api\/alerts$/, ADMIN, (_m, _b, _q, u) => alerts.forUser(u)],
  ['POST', /^\/api\/alerts\/seen$/, ADMIN, (_m, b, _q, u) => alerts.markSeen(u, b.keys)],
  ['GET', /^\/api\/recent$/, ANY, async () => {
    const d = await section(media.recentlyAdded);
    if (!d.items) return d;
    return { ...d, items: await Promise.all(d.items.map(async (x) => ({ ...x, link: await library.linkFor(x.kind, x.title, x.year) }))) };
  }],
  ['GET', /^\/api\/calendar$/, ANY, () => section(() => arr.calendar(services.connected()))],
  ['GET', /^\/api\/books$/, ADMIN, () => section(media.books)],

  // Search and lists
  ['GET', /^\/api\/search$/, ANY, (_m, _b, q) => arr.search(q.get('term'), q.get('type'), services.connected())],
  // Their own requests plus their Plex / Jellyfin watchlists
  ['GET', /^\/api\/list$/, ANY, (_m, _b, _q, u) => synced.myList(u)],
  ['POST', /^\/api\/list$/, ANY, (_m, b, _q, u) => requests.create(u, b)],
  ['POST', /^\/api\/list\/(\d+)\/remove$/, ANY, (m, _b, _q, u) => requests.remove(u, id(m))],

  // Requests (admin)
  ['GET', /^\/api\/requests$/, ADMIN, (_m, _b, _q, u) => synced.everyone(u)],
  ['POST', /^\/api\/requests\/ext\/(seerr|pulsarr|ombi|ombitv)\/(\d{1,10})\/(approve|deny)$/, ADMIN, (m, b) => synced.decide(m[1], m[2], m[3], b.note)],
  ['POST', /^\/api\/requests\/(\d+)\/approve$/, ADMIN, (m, _b, _q, u) => requests.approve(u, id(m))],
  ['POST', /^\/api\/requests\/(\d+)\/deny$/, ADMIN, (m, b, _q, u) => requests.deny(u, id(m), b.note)],

  // Indexers (Prowlarr) and subtitles (Bazarr)
  ['GET', /^\/api\/indexers$/, ADMIN, () => section(prowlarr.summary)],
  ['POST', /^\/api\/indexers\/test$/, ADMIN, () => prowlarr.testAll()],
  ['GET', /^\/api\/subtitles\/overview$/, ADMIN, () => section(bazarr.overview)],
  ['POST', /^\/api\/subtitles\/search$/, ADMIN, () => bazarr.search('all')],
  // Which subtitles a title has is fine for everyone to see; only admins start a search
  ['GET', /^\/api\/subtitles\/(movie|show)\/(\d{1,10})$/, ANY, async (m) => {
    if (!catalog.svc('bazarr')) return { connected: false };
    const d = await section(() => (m[1] === 'movie' ? bazarr.forMovie(m[2]) : bazarr.forShow(m[2])));
    return { connected: true, ...(d || { have: [], missing: [], unknown: true }) };
  }],
  ['POST', /^\/api\/subtitles\/(movie|show)\/(\d{1,10})\/search$/, ADMIN, (m) => bazarr.search(m[1], m[2])],

  // Plex stats (Tautulli), admin: who watched what is private to the household's admins
  ['GET', /^\/api\/stats\/week$/, ADMIN, () => section(tautulli.week)],
  // Music card: Lidarr (what's missing, coming out, downloading) and Navidrome (newest albums)
  ['GET', /^\/api\/music$/, ADMIN, async () => {
    const [lid, nd] = await Promise.all([catalog.svc('lidarr') ? section(lidarr.overview) : null, catalog.svc('navidrome') ? section(async () => ({ albums: await navidrome.newest() })) : null]);
    return { lidarr: lid, navidrome: nd };
  }],
  ['POST', /^\/api\/music\/search$/, ADMIN, () => lidarr.searchMissing()],
  // Homelab cards (admins): photos, ad blocking, uptime, servers
  ['GET', /^\/api\/photos$/, ADMIN, () => section(immich.overview)],
  ['GET', /^\/api\/adblock$/, ADMIN, () => section(dns.overview)],
  ['POST', /^\/api\/adblock$/, ADMIN, (_m, b) => dns.setBlocking(b.minutes)],
  ['GET', /^\/api\/uptime$/, ADMIN, () => section(uptimekuma.combined)],
  ['GET', /^\/api\/vpn$/, ADMIN, () => section(gluetun.overview)],
  ['GET', /^\/api\/drives$/, ADMIN, () => section(scrutiny.overview)],
  ['GET', /^\/api\/proxies$/, ADMIN, () => section(proxies.overview)],
  ['GET', /^\/api\/reading$/, ADMIN, () => section(readers.overview)],
  // The reader: open a book from the Reading card, then its pages or chapters (pictures and PDFs are below)
  ['GET', /^\/api\/read\/open\/(kavita|komga|calibreweb)\/([\w-]{1,44})$/, ADMIN, (m, _b, _q, u) => reader.open(u, m[1], m[2])],
  ['GET', /^\/api\/read\/([0-9a-f]{24})\/chapter\/(\d{1,5})$/, ADMIN, (m) => reader.chapter(m[1], m[2])],
  ['POST', /^\/api\/read\/([0-9a-f]{24})\/progress$/, ADMIN, (m, b, _q, u) => reader.saveProgress(u, m[1], b)],
  ['GET', /^\/api\/cameras$/, ADMIN, () => section(frigate.overview)],
  ['GET', /^\/api\/network$/, ADMIN, () => section(unifi.overview)],
  ['GET', /^\/api\/nas$/, ADMIN, () => section(nas.overview)],
  ['GET', /^\/api\/tailnet$/, ADMIN, () => section(tailscale.overview)],
  ['GET', /^\/api\/stacks$/, ADMIN, () => section(stacks.overview)],
  ['POST', /^\/api\/stacks\/(dockge|komodo)\/([A-Za-z0-9._-]{1,100})\/(start|stop|restart)$/, ADMIN, (m) => stacks.act(m[1], m[2], m[3])],
  ['GET', /^\/api\/notifications$/, ADMIN, () => section(ntfy.overview)],
  ['GET', /^\/api\/meals$/, ADMIN, () => section(meals)],
  // The simpler cards (0.28.0): one shape for all of them, painted by paintLab() on the dashboard
  ['GET', /^\/api\/lab\/([a-z0-9]{2,20})$/, ADMIN, (m) => labCard(m[1])],
  ['POST', /^\/api\/lab\/([a-z0-9]{2,20})\/act$/, ADMIN, (m, b) => labAct(m[1], b)],
  ['GET', /^\/api\/news$/, ADMIN, () => section(freshrss.overview)],
  ['GET', /^\/api\/identity$/, ADMIN, () => section(authentik.overview)],
  ['GET', /^\/api\/servers$/, ADMIN, () => section(proxmox.overview)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/(start|shutdown|reboot)$/, ADMIN, (m) => proxmox.act(m[1], m[2], m[3], m[4])],
  // A terminal (node shell or LXC console): a one-time ticket for the WebSocket at /api/term/ws
  ['POST', /^\/api\/term\/open$/, ADMIN, (_m, b, _q, u) => term.start(b, u)],
  ['GET', /^\/api\/containers$/, ADMIN, () => section(containers.overview)],
  ['POST', /^\/api\/containers\/([a-z0-9-]+)\/([0-9a-f]+)\/(start|stop|restart)$/, ADMIN, (m) => containers.act(m[1], m[2], m[3])],
  ['GET', /^\/api\/home$/, ADMIN, () => section(homeassistant.overview)],
  ['POST', /^\/api\/home\/action$/, ADMIN, (_m, b) => homeassistant.act(b)],
  ['GET', /^\/api\/home\/activity$/, ADMIN, () => section(homeassistant.activity)],
  ['GET', /^\/api\/documents$/, ADMIN, () => section(paperless.overview)],
  ['GET', /^\/api\/speed$/, ADMIN, () => section(speedtest.overview)],
  ['POST', /^\/api\/speed\/run$/, ADMIN, () => speedtest.run()],
  ['GET', /^\/api\/hosts$/, ADMIN, () => section(hosts.overview)],
  ['GET', /^\/api\/sync$/, ADMIN, () => section(syncthing.overview)],
  ['POST', /^\/api\/sync\/rescan$/, ADMIN, () => syncthing.rescan()],
  ['GET', /^\/api\/tdarr$/, ADMIN, () => section(tdarr.overview)],
  ['GET', /^\/api\/nextcloud$/, ADMIN, () => section(nextcloud.overview)],

  // Downloads (admin)
  ['GET', /^\/api\/downloads$/, ADMIN, () => downloads.all()],
  ['POST', /^\/api\/downloads\/(pause|resume)$/, ADMIN, (m) => downloads.pauseAll(m[1] === 'pause')],
  ['GET', /^\/api\/downloads\/history$/, ADMIN, (_m, _b, q) => downloads.history(q)],
  ['POST', /^\/api\/downloads\/limit$/, ADMIN, (_m, b) => downloads.setLimit(b.pct)],

  // Settings → Services
  ['GET', /^\/api\/settings\/services$/, ADMIN, () => ({ services: catalog.listForAdmin() })],
  ['POST', /^\/api\/settings\/services\/([a-z0-9]+)\/test$/, ADMIN, (m, b) => services.test(m[1], b)],
  ['POST', /^\/api\/settings\/services\/([a-z0-9]+)\/save$/, ADMIN, (m, b) => services.save(m[1], b)],
  ['POST', /^\/api\/settings\/services\/([a-z0-9]+)\/remove$/, ADMIN, (m) => services.remove(m[1])],

  // Settings → Requests
  ['GET', /^\/api\/settings\/requests$/, ADMIN, async () => {
    const c = services.connected();
    const [movie, show] = await Promise.all([
      c.radarr ? section(() => arr.getOptions('movie')) : null,
      c.sonarr ? section(() => arr.getOptions('show')) : null,
    ]);
    return { settings: store.get().requestSettings, options: { movie, show }, monitorChoices: arr.SHOW_MONITOR };
  }],
  ['POST', /^\/api\/settings\/requests$/, ADMIN, (_m, b) => {
    const s = store.get().requestSettings;
    if (b.memberAutoApprove !== undefined) s.memberAutoApprove = !!b.memberAutoApprove;
    for (const kind of ['movie', 'show']) {
      const x = b[kind];
      if (!x || typeof x !== 'object') continue;
      if (x.qualityProfileId !== undefined) s[kind].qualityProfileId = isInt(x.qualityProfileId) ? Number(x.qualityProfileId) : null;
      if (x.rootFolderPath !== undefined) s[kind].rootFolderPath = typeof x.rootFolderPath === 'string' ? x.rootFolderPath.slice(0, 500) : null;
      if (kind === 'show' && x.monitor !== undefined && arr.SHOW_MONITOR.includes(x.monitor)) s.show.monitor = x.monitor;
    }
    store.saveNow();
    return { settings: s };
  }],

  // Library and the video player (everyone)
  ['GET', /^\/api\/library\/all$/, ANY, (_m, _b, q, u) => library.everything(u, q)],
  ['GET', /^\/api\/library\/movies$/, ANY, (_m, _b, q, u) => library.movies(u, q)],
  ['GET', /^\/api\/library\/shows$/, ANY, (_m, _b, q, u) => library.shows(u, q)],
  ['GET', /^\/api\/library\/movie\/(\d+)$/, ANY, (m, _b, _q, u) => library.movie(u, m[1])],
  ['GET', /^\/api\/library\/show\/(\d+)$/, ANY, (m, _b, _q, u) => library.show(u, m[1])],
  ['POST', /^\/api\/library\/(movie|show)\/(\d+)\/(search|refresh)$/, ADMIN, (m) => library.command(m[1], m[2], m[3])],
  ['POST', /^\/api\/library\/(movie|show)\/(\d+)\/delete$/, ADMIN, (m, b) => library.removeFiles(m[1], m[2], b)],
  ['POST', /^\/api\/library\/show\/(\d+)\/season\/(\d{1,3})\/search$/, ADMIN, (m) => library.command('show', m[1], 'search', m[2])],
  // Manual release search (admin): start a search, check on it, grab one
  ['POST', /^\/api\/releases\/search$/, ADMIN, (_m, b) => releases.start(b)],
  ['GET', /^\/api\/releases\/job\/([\w-]{1,20})$/, ADMIN, (m) => releases.get(m[1])],
  ['POST', /^\/api\/releases\/grab$/, ADMIN, (_m, b) => releases.grab(b)],
  ['GET', /^\/api\/library\/(movie|show)\/(\d+)\/similar$/, ANY, (m, _b, _q, u) => library.similar(u, m[1], m[2])],
  ['GET', /^\/api\/library\/episode\/(\d+)$/, ANY, (m, _b, _q, u) => library.episode(u, m[1])],
  ['GET', /^\/api\/continue$/, ANY, async (_m, _b, _q, u) => {
    const [watching, listening] = await Promise.all([section(() => progress.continueWatching(u)), section(() => progress.continueListening(u))]);
    return { watching, listening };
  }],
  ['POST', /^\/api\/progress$/, ANY, (_m, b, _q, u) => progress.save(u, b)],
  ['POST', /^\/api\/progress\/clear$/, ANY, (_m, b, _q, u) => progress.clearOne(u, b.key)],

  // Books (everyone)
  ['GET', /^\/api\/books\/list$/, ANY, async (_m, _b, q, u) => {
    const d = await books.list(q);
    const map = library.progressMap(u);
    return { ...d, items: d.items.map((x) => ({ ...x, progress: library.progressOf(map, `book:${x.id}`) })) };
  }],
  ['GET', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64})$/, ANY, async (m, _b, _q, u) => ({ ...(await books.item(m[1])), progress: library.progressOf(library.progressMap(u), `book:${m[1]}`) })],

  // What to do with a file: play it as it is, or convert audio or video while it plays
  ['GET', /^\/api\/play\/(movie|episode)\/(\d{1,10})$/, ANY, async (m, _b, q) => {
    const file = await library.fileFor(m[1], m[2]);
    const tl = await transcode.tools();
    if (!tl.ffmpeg) return { duration: 0, mode: 'direct', why: [], audioTracks: [], canConvert: false, note: 'ffmpeg isn\'t installed, so files play as they are' };
    const p = await transcode.probe(file);
    const caps = { hevc: q.get('hevc') === '1', ac3: q.get('ac3') === '1', eac3: q.get('eac3') === '1', mkv: q.get('mkv') !== '0' };
    let d = transcode.decide(p, caps, { audio: q.get('audio'), height: q.get('height') });
    const conv = transcode.settings();
    // Safari and iPhones: anything that needs converting plays as HLS, which they handle natively
    if (q.get('hls') === '1' && d.mode !== 'direct' && d.mode !== 'none') {
      d = { ...d, mode: 'hls', auto: !Number(q.get('height')), height: Math.min(Number(q.get('height')) || conv.maxHeight, conv.maxHeight, (p.video && p.video.height) || 1080) };
    }
    bif.ready(file); // gets the TV's fast-forward previews made in the background, if they aren't yet
    return {
      duration: p.duration, mode: d.mode, why: d.why, audio: d.audio, height: d.height || null, auto: !!d.auto, thumbs: true,
      canConvert: conv.enabled, maxHeight: conv.maxHeight, busy: transcode.activeSessions().length >= conv.maxSessions,
      video: p.video ? { codec: transcode.nice(p.video.codec), height: p.video.height, hdr: p.video.hdr } : null,
      audioTracks: p.audio.map((a) => ({ n: a.n, label: transcode.audioLabel(a), default: a.default })),
      subtitles: await subs.tracks(file, p),
    };
  }],

  // Settings → Video playback
  ['GET', /^\/api\/settings\/convert$/, ADMIN, async () => ({ settings: transcode.settings(), tools: await transcode.tools(), methods: transcode.METHODS, heights: transcode.HEIGHTS, active: transcode.activeSessions(), previews: bif.aheadStatus() })],
  ['POST', /^\/api\/settings\/convert$/, ADMIN, (_m, b) => { const st = transcode.saveSettings(b); previewsAhead(); return { settings: st }; }],
  ['GET', /^\/api\/library\/(movie|show|episode)\/(\d+)\/subtitles$/, ANY, (m) => subtitlesOf(m[1], m[2])],
  ['POST', /^\/api\/settings\/convert\/test$/, ADMIN, (_m, b) => transcode.testMethod(b.method)],
  ['GET', /^\/api\/settings\/playback$/, ADMIN, () => library.playbackSettings()],
  ['POST', /^\/api\/settings\/playback$/, ADMIN, (_m, b) => library.savePlayback(b)],
  ['POST', /^\/api\/settings\/playback\/check$/, ADMIN, () => library.checkPlayback()],

  // Settings → People
  ['GET', /^\/api\/people$/, ADMIN, () => ({ people: auth.listUsers() })],
  ['POST', /^\/api\/people$/, ADMIN, async (_m, b) => ({ person: await auth.addMember(b) })],
  ['GET', /^\/api\/people\/links$/, ADMIN, () => synced.linkOptions()],
  ['POST', /^\/api\/people\/(\d+)$/, ADMIN, async (m, b, _q, u) => ({ person: await auth.updateUser(u, id(m), { ...b, links: b.links ? synced.cleanLinks(b.links) : undefined }) })],
  ['POST', /^\/api\/people\/(\d+)\/remove$/, ADMIN, (m, _b, _q, u) => { auth.removeUser(u, id(m)); tv.forgetUser(id(m)); store.saveNow(); return { ok: true }; }],

  // TVs linked to SignalBox
  ['GET', /^\/api\/tvs$/, ANY, (_m, _b, _q, u) => tv.devices(u)],
  ['GET', /^\/api\/tvs\/pending$/, ANY, (_m, _b, q) => tv.waiting(q.get('code'))],
  ['POST', /^\/api\/tvs\/link$/, ANY, (_m, b, _q, u) => tv.link(u, b)],
  ['POST', /^\/api\/tvs\/(\d+)\/remove$/, ANY, (m, _b, _q, u) => tv.remove(u, id(m))],
  ['POST', /^\/api\/tvs\/(\d+)\/rename$/, ANY, (m, b, _q, u) => tv.rename(u, id(m), b)],
];

/* ---------- The TV app's API (Authorization: Bearer sbtv_…) ---------- */

const tvShape = (x, kind) => ({ kind, id: x.id, title: x.title, year: x.year || null, poster: x.poster || null, fanart: x.fanart || null, overview: x.overview || '' });

/** Where a My list item came from, for the TV's small grey line ("Plex watchlist", "Plex + Jellyfin watchlists"). */
function tvFrom(x) {
  const names = { plex: 'Plex', jellyfin: 'Jellyfin' };
  const outside = (x.sources || [x.source]).filter((s) => names[s]).map((s) => names[s]);
  if (!outside.length) return '';
  return outside.length === 1 ? `${outside[0]} watchlist` : `${outside.join(' + ')} watchlists`;
}

/** Each step of the getting-started guide that SignalBox can check for itself. */
function guide(u) {
  const c = services.connected();
  const db = store.get();
  const tvs = tv.devices(u).tvs;
  if (u.role !== 'admin') return { role: 'member', list: db.requests.some((r) => r.userId === u.id), tv: tvs.length > 0 };
  const ntfyConn = catalog.svc('ntfy');
  return {
    role: 'admin',
    arr: !!(c.radarr || c.sonarr),
    downloads: ['sabnzbd', 'nzbget', 'qbittorrent', 'transmission', 'deluge', 'rtorrent', 'jdownloader'].some((id) => c[id]),
    player: !!(c.plex || c.jellyfin || c.emby),
    people: db.users.length > 1,
    tv: tvs.length > 0,
    away: !!process.env.SB_PUBLIC_URL || catalog.CATALOG.some((x) => { const s = catalog.svc(x.id); return !!(s && s.publicUrl); }),
    alerts: !!(ntfyConn && ntfyConn.alertTopic) || !!catalog.svc('gotify'),
    layout: (() => { const d = auth.dashboardOf(u.id); return d.order.length > 0 || d.hidden.length > 0; })(),
  };
}

/* ---------- Lab cards: the simpler services, grouped into dashboard cards ---------- */

const LAB = {
  kodi: [['kodi', media2.kodiCard]],
  jellystat: [['jellystat', media2.jellystatCard]],
  maintainerr: [['maintainerr', media2.maintainerrCard]],
  storyteller: [['storyteller', media2.storytellerCard]],
  lazylibrarian: [['lazylibrarian', arr2.lazylibrarianCard]],
  autobrr: [['autobrr', arr2.autobrrCard]],
  photoprism: [['photoprism', files.photoprismCard]],
  files: [['filebrowser', files.filebrowserCard], ['seafile', files.seafileCard]],
  firewall: [['opnsense', network2.opnsenseCard], ['pfsense', network2.pfsenseCard]],
  wgeasy: [['wgeasy', network2.wgeasyCard]],
  caddy: [['caddy', network2.caddyCard]],
  tunnels: [['cloudflared', network2.cloudflaredCard], ['pangolin', network2.pangolinCard]],
  netdata: [['netdata', monitor2.netdataCard]],
  healthchecks: [['healthchecks', monitor2.healthchecksCard]],
  crowdsec: [['crowdsec', monitor2.crowdsecCard]],
  bookmarks: [['karakeep', everyday2.karakeepCard], ['linkwarden', everyday2.linkwardenCard]],
  n8n: [['n8n', everyday2.n8nCard]],
  code: [['gitea', everyday2.giteaCard], ['forgejo', everyday2.forgejoCard]],
  games: [['romm', media2.rommCard], ['minecraft', everyday2.minecraftCard]],
};
const LAB_ACTS = {
  kodi: (b) => media2.kodiAct(String(b.what || ''), Number(b.id)),
  lazylibrarian: (b) => arr2.lazylibrarianAct(String(b.what || '')),
};

async function labCard(group) {
  const members = (LAB[group] || []).filter(([id]) => catalog.svc(id));
  if (!members.length) throw new UpstreamError('Not connected', 404);
  const parts = await Promise.all(members.map(async ([id, fn]) => {
    const name = catalog.byId(id).name;
    try {
      const card = await fn();
      // Buttons say which service they belong to, so one card can hold two services
      for (const sec of card.sections || []) for (const r of sec.rows || []) for (const a of r.acts || []) a.svc = id;
      for (const a of card.actions || []) a.svc = id;
      return { id, name, card };
    } catch (err) {
      return { id, name, error: err.message };
    }
  }));
  return mergeCards(parts);
}

async function labAct(id, body) {
  if (!LAB_ACTS[id] || !catalog.svc(id)) throw new UpstreamError('Unknown action', 404);
  return LAB_ACTS[id](body || {});
}

/** Mealie and Tandoor together on the Meals card. */
async function meals() {
  const parts = await Promise.allSettled([catalog.svc('mealie') ? mealie.overview() : null, catalog.svc('tandoor') ? everyday2.tandoorMeals() : null]);
  const [m, t] = parts.map((p) => (p.status === 'fulfilled' ? p.value : null));
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  if (!m && !t && errors.length) throw new UpstreamError(errors[0], 502);
  const tag = (list, src) => (list || []).map((x) => ({ ...x, src, ...(x.recipe ? { recipe: { ...x.recipe, src } } : {}) }));
  const ORDER = { breakfast: 0, lunch: 1, dinner: 2, side: 3, snack: 4, dessert: 5, drink: 6 };
  const today = (m && m.today) || new Date().toISOString().slice(0, 10);
  return {
    recipes: (m && m.recipes != null) || (t && t.recipes != null) ? ((m && m.recipes) || 0) + ((t && t.recipes) || 0) : null,
    today,
    meals: [...tag(m && m.meals, 'mealie'), ...tag(t && t.meals, 'tandoor')].sort((a, b) => a.date.localeCompare(b.date) || (ORDER[a.type] ?? 9) - (ORDER[b.type] ?? 9)),
    recent: [...tag(m && m.recent, 'mealie'), ...tag(t && t.recent, 'tandoor')].slice(0, 8),
    links: { mealie: m ? m.links : null, tandoor: t ? t.links : null },
    errors,
  };
}

const tvRoutes = [
  ['GET', /^\/api\/tv\/me$/, false, (_m, _b, _q, u, t) => ({
    tv: { id: t.id, name: t.name, shared: t.shared }, user: u ? { id: u.id, name: u.displayName, color: u.color, role: u.role } : null,
    profiles: tv.profiles(t), connected: services.connected(), version: VERSION,
    downloads: !!u && u.role === 'admin' && !t.shared,
    theme: u ? auth.themeOf(u.id) : null,
  })],
  // The colour theme, picked on the TV: the person's own, so the web app follows it too
  ['POST', /^\/api\/tv\/theme$/, true, (_m, b, _q, u) => auth.setTheme(u, b.theme)],
  // "Unlink this TV" on the TV itself: forget it on the server too, so its token and media key stop working
  ['POST', /^\/api\/tv\/unlink$/, false, (_m, _b, _q, _u, t) => tv.remove({ role: 'admin' }, t.id)],
  ['GET', /^\/api\/tv\/home$/, true, async (_m, _b, _q, u, t) => {
    const c = services.connected();
    const [cont, list, movies, shows] = await Promise.all([
      section(() => progress.continueWatching(u)),
      section(() => synced.myList(u)),
      c.radarr ? library.allMovies().catch(() => []) : [],
      c.sonarr ? library.allShows().catch(() => []) : [],
    ]);
    return {
      continue: (cont.items || []).map((x) => ({ ...x, poster: x.poster || null })),
      myList: (list.items || []).slice(0, 20).map((r) => ({ id: String(r.id), type: r.type, title: r.title, year: r.year, poster: r.poster, state: r.progress.state, label: r.progress.label, pct: r.progress.pct, why: r.progress.why, from: tvFrom(r) })),
      movies: movies.filter((x) => x.hasFile).sort((a, b) => b.added - a.added).slice(0, 30).map((x) => tvShape(x, 'movie')),
      shows: shows.filter((x) => x.episodesOnDisk > 0).sort((a, b) => b.added - a.added).slice(0, 30).map((x) => tvShape(x, 'show')),
      // What needs an admin's attention, shown as a toast on their own TV (never on a shared one)
      alerts: u.role === 'admin' && !t.shared ? await alerts.forTv() : [],
    };
  }],
  ['GET', /^\/api\/tv\/library\/(all|movies|shows)$/, true, (m, _b, q, u) => (m[1] === 'all' ? library.everything(u, q) : m[1] === 'movies' ? library.movies(u, q) : library.shows(u, q))],
  ['GET', /^\/api\/tv\/movie\/(\d+)$/, true, (m, _b, _q, u) => library.movie(u, m[1])],
  ['GET', /^\/api\/tv\/show\/(\d+)$/, true, (m, _b, _q, u) => library.show(u, m[1])],
  ['GET', /^\/api\/tv\/(movie|show)\/(\d+)\/similar$/, true, (m, _b, _q, u) => library.similar(u, m[1], m[2])],
  ['GET', /^\/api\/tv\/(movie|show|episode)\/(\d+)\/subtitles$/, true, (m) => subtitlesOf(m[1], m[2])],
  ['GET', /^\/api\/tv\/episode\/(\d+)$/, true, (m, _b, _q, u) => library.episode(u, m[1])],
  // Same list as the web: their requests plus their Plex / Jellyfin watchlist
  ['GET', /^\/api\/tv\/list$/, true, async (_m, _b, _q, u) => {
    const l = await synced.myList(u);
    return { ...l, items: l.items.map((x) => ({ ...x, id: String(x.id), from: tvFrom(x) })) };
  }],
  ['POST', /^\/api\/tv\/list$/, true, (_m, b, _q, u) => requests.create(u, b)],
  ['POST', /^\/api\/tv\/list\/(\d+)\/remove$/, true, (m, _b, _q, u) => requests.remove(u, id(m))],
  // Downloads, for an admin on their own TV only (anyone can pick any profile on a shared TV, so not there)
  ['GET', /^\/api\/tv\/downloads$/, true, async (_m, _b, _q, u, t) => tvDownloads(adminTv(u, t))],
  ['POST', /^\/api\/tv\/downloads\/(pause|resume)$/, true, async (m, _b, _q, u, t) => { adminTv(u, t); const r = await downloads.pauseAll(m[1] === 'pause'); return { ...r, ...(await tvDownloads()) }; }],
  ['GET', /^\/api\/tv\/search$/, true, (_m, _b, q) => arr.search(q.get('term'), q.get('type'), services.connected())],
  ['POST', /^\/api\/tv\/progress$/, true, (_m, b, _q, u) => progress.save(u, b)],
  // How the TV should play something: the file as it is, or converted HLS. URLs are relative; the TV adds its media key.
  ['GET', /^\/api\/tv\/play\/(movie|episode)\/(\d{1,10})$/, true, async (m, _b, q, u) => {
    const file = await library.fileFor(m[1], m[2]);
    const tl = await transcode.tools();
    const caps = tvCaps(q);
    const info = m[1] === 'movie' ? await library.movie(u, m[2]) : await library.episode(u, m[2]);
    const resume = info.progress && !info.progress.done && info.progress.pos > 30 ? Math.floor(info.progress.pos) : 0;
    const title = m[1] === 'movie' ? info.title : `${info.show} · S${info.season} · E${info.number} · ${info.title}`;
    const ext = file.ext.replace('.', '');
    const fmt = ext === 'mkv' ? 'mkv' : 'mp4';
    if (!tl.ffmpeg) return { mode: 'direct', url: `/api/stream/${m[1]}/${m[2]}`, streamFormat: fmt, resume, duration: 0, why: [], title, next: info.next || null };
    const p = await transcode.probe(file);
    let d = transcode.decide(p, caps, { audio: q.get('audio') });
    // The TV tried the file as it is and couldn't play it: convert, whatever the decision said
    if (q.get('force') === '1' && d.mode === 'direct') d = { ...d, mode: 'full', why: ['This TV couldn\'t play the file as it is'], height: Math.min(caps.maxHeight, transcode.settings().maxHeight, (p.video && p.video.height) || 1080) };
    if (d.mode === 'none') throw new UpstreamError(d.why.join('. '), 422);
    // Captions follow the TV's own caption setting; previews show while fast-forwarding (made in the background the first time)
    const subtitles = (await subs.tracks(file, p)).map((t) => ({ url: `/api/play/${m[1]}/${m[2]}/subs/${t.id}.vtt`, language: t.language, label: t.label, forced: t.forced }));
    const previews = bif.ready(file) ? `/api/play/${m[1]}/${m[2]}/bif` : null;
    const base = { duration: p.duration, resume, why: d.why, audio: d.audio, title, audioTracks: p.audio.map((a) => ({ n: a.n, label: transcode.audioLabel(a), default: a.default })), next: info.next || null, subtitles, previews };
    if (d.mode === 'direct') return { ...base, mode: 'direct', url: `/api/stream/${m[1]}/${m[2]}`, streamFormat: fmt };
    if (!transcode.settings().enabled) throw new UpstreamError('This file needs converting for the TV, and converting is turned off in Settings → Video playback', 409);
    const qs = new URLSearchParams({ audio: String(d.audio), height: String(d.height || 1080) });
    return { ...base, mode: 'hls', height: d.height, url: `/api/play/${m[1]}/${m[2]}/hls/index.m3u8?${qs}`, streamFormat: 'hls' };
  }],
];

/** Which subtitles a movie, episode or show has (a show: its first episode with a file), for the pages' Subtitles list */
async function subtitlesOf(kind, id) {
  let fileKind = kind;
  let fileId = id;
  let from = null;
  if (kind === 'show') {
    const e = await library.firstEpisode(id).catch(() => null);
    if (!e) return { tracks: [], from: null, note: 'No episodes on disk yet' };
    fileKind = 'episode';
    fileId = e.id;
    from = `S${e.season} · E${e.number}`;
  }
  try {
    const file = await library.fileFor(fileKind, fileId);
    if (!(await transcode.tools()).ffmpeg) return { tracks: [], from, note: 'Subtitles need ffmpeg, which this install doesn\'t have' };
    const tracks = (await subs.tracks(file)).map((t) => ({ language: t.language, label: t.label, forced: !!t.forced, sdh: !!t.sdh }));
    return { tracks, from, note: tracks.length ? null : 'None in the file or next to it' };
  } catch (err) {
    return { tracks: [], from, note: err.message };
  }
}

/** Fast-forward previews for the whole library, made one at a time when nothing else needs them.
 *  Runs 3 minutes after start, then every 6 hours, and again when the setting is turned on. */
let aheadTimer = null;
async function previewsAhead() {
  clearTimeout(aheadTimer);
  aheadTimer = setTimeout(previewsAhead, 6 * 3600 * 1000);
  aheadTimer.unref?.();
  if (!transcode.settings().previewsAhead) return bif.stopAhead();
  if (bif.aheadStatus().on) return;
  if (!(await transcode.tools()).ffmpeg) return;
  try { bif.makeAhead(await library.everyFile()); } catch { /* Radarr/Sonarr not reachable: try next time */ }
}
export function startPreviewsAhead(delay = 180000) {
  clearTimeout(aheadTimer);
  aheadTimer = setTimeout(previewsAhead, delay);
  aheadTimer.unref?.();
}

/** Everything the TV gets: TMDB pictures at the size a TV tile needs (w342 instead of w500, so rows fill
 *  in faster), and no characters the TV's fonts lack (an arrow shows as an empty box on a Roku). */
export function forTv(v) {
  if (typeof v === 'string') return v.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)w500\//, '$1w342/').replace(/→/g, '>').replace(/✓/g, '');
  if (Array.isArray(v)) return v.map(forTv);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, forTv(x)]));
  return v;
}

function adminTv(u, t) {
  if (!u || u.role !== 'admin') throw new UpstreamError('Downloads are only for admins', 403);
  if (t.shared) throw new UpstreamError('Downloads only show on an admin\'s own TV, not a shared one', 403);
  return u;
}

/** The Downloads screen on the TV: the same numbers as the web, trimmed to what fits on screen. */
async function tvDownloads() {
  const d = await downloads.all();
  const st = (x) => (x.state === 'error' ? 'stuck' : x.state === 'paused' ? 'waiting' : x.state === 'queued' ? 'queued' : 'downloading');
  const label = (x) => (x.state === 'error' ? 'Error' : x.state === 'paused' ? 'Paused' : x.state === 'queued' ? 'Queued' : `${Math.floor(x.percent || 0)}%`);
  const items = (d.items || []).slice(0, 40).map((x) => ({
    id: `${x.client}:${String(x.id).slice(0, 60)}`, title: String(x.name || '').slice(0, 160), state: st(x), label: label(x), pct: Math.max(0, Math.min(100, Number(x.percent) || 0)),
    client: x.client, speedBps: x.speedBps || 0, leftBytes: x.leftBytes || 0, secondsLeft: x.secondsLeft ?? null,
  }));
  const after = [
    ...(d.postProcessing || []).map((x) => ({ title: String(x.name || '').slice(0, 160), label: String(x.stage || 'Unpacking').slice(0, 30), pct: Number(x.percent) || 0, state: 'unpacking', why: String(x.detail || '').slice(0, 160) })),
    ...(d.imports || []).map((x) => ({ title: String(x.name || '').slice(0, 160), label: String(x.stage || 'Importing').slice(0, 30), pct: 100, state: x.problem ? 'stuck' : 'importing', why: [x.by, x.detail].filter(Boolean).join(' · ').slice(0, 200) })),
  ].slice(0, 20);
  return {
    configured: d.configured !== false, speedBps: d.speedBps || 0, leftBytes: d.leftBytes || 0, secondsLeft: d.secondsLeft ?? null, freeBytes: d.freeBytes ?? null,
    paused: (d.clients || []).length > 0 && d.clients.every((c) => c.paused),
    clients: (d.clients || []).map((c) => ({ name: c.name, paused: !!c.paused, count: c.count })), items, after, errors: d.errors || [],
  };
}

function tvCaps(q) {
  const on = (k) => q.get(k) === '1';
  return { client: 'roku', hevc: on('hevc'), hevc10: on('hevc10'), vp9: on('vp9'), av1: on('av1'), ac3: on('ac3'), eac3: on('eac3'), dts: on('dts'), maxHeight: Number(q.get('maxHeight')) || 1080 };
}

async function pipeImage(res, upstream) {
  const type = upstream.headers.get('content-type') || '';
  if (!upstream.ok || !type.startsWith('image/') || type.includes('svg')) {
    res.writeHead(404, headers({ 'Cache-Control': 'no-store' }));
    return res.end();
  }
  res.writeHead(200, headers({ 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' }));
  pump(Readable.fromWeb(upstream.body), res);
}

async function api(req, res, url) {
  const p = url.pathname;

  // Signed out
  if (p === '/api/state' && req.method === 'GET') {
    return send(res, 200, { setup: auth.needsSetup(), user: auth.who(req), version: VERSION });
  }
  if (req.method === 'POST') {
    // Every change must come from this app's own pages (a header other sites can't send without asking)
    if (req.headers['x-signalbox'] !== '1') return send(res, 403, { error: 'Missing app header' });
    const origin = req.headers.origin;
    if (origin && origin !== 'null') {
      let host = '';
      try { host = new URL(origin).host; } catch { /* bad origin */ }
      if (host !== req.headers.host) return send(res, 403, { error: 'Cross-site request refused' });
    }
  }
  // A TV asking for a code, then checking whether someone has typed it in yet
  if (p === '/api/tv/pair/start' && req.method === 'POST') return send(res, 200, tv.startPair(tv.tvBody(await readJson(req))));
  if (p === '/api/tv/pair/poll' && req.method === 'POST') return send(res, 200, tv.pollPair(tv.tvBody(await readJson(req))));
  // …or signing in on the TV itself, with the remote's keyboard
  if (p === '/api/tv/pair/password' && req.method === 'POST') return send(res, 200, await tv.linkWithPassword(tv.tvBody(await readJson(req)), clientIp(req)));
  // The TV's pairing screen shows this QR code: scanning it opens /link?code=… on a phone.
  // Only the TV that asked for the code can get it (its pairId and poll secret).
  if (p === '/api/tv/pair/qr.png' && req.method === 'GET') {
    const code = tv.codeFor(url.searchParams.get('pairId'), url.searchParams.get('poll'));
    if (!code) return send(res, 404, { error: 'That code has expired' });
    const size = Math.max(2, Math.min(16, Number(url.searchParams.get('scale')) || 8));
    const img = qrPng(`${publicBase(req)}/link?code=${code}`, { scale: size });
    res.writeHead(200, headers({ 'Content-Type': 'image/png', 'Content-Length': String(img.length), 'Cache-Control': 'no-store' }));
    return res.end(img);
  }

  // A linked TV
  if (p.startsWith('/api/tv/') && req.headers.authorization) {
    const t = tv.fromRequest(req);
    if (!t) return send(res, 401, { error: 'This TV isn\'t linked anymore' });
    for (const [method, re, needsUser, fn] of tvRoutes) {
      const m = p.match(re);
      if (!m || req.method !== method) continue;
      if (needsUser && !t.user) return send(res, 409, { error: 'Pick a profile first' });
      const body = method === 'POST' ? tv.tvBody(await readJson(req)) : {};
      return send(res, 200, forTv(await fn(m, body, url.searchParams, t.user, t.tv)));
    }
    return send(res, 404, { error: 'Not found' });
  }

  if (p === '/api/setup' && req.method === 'POST') {
    const b = await readJson(req);
    await auth.createFirstAdmin(b, clientIp(req));
    const { token, user } = await auth.signIn({ username: b.username, password: b.password }, clientIp(req));
    return send(res, 200, { user }, { 'Set-Cookie': auth.cookie(token, isHttps(req)) });
  }
  if (p === '/api/login' && req.method === 'POST') {
    const b = await readJson(req);
    const { token, user } = await auth.signIn(b, clientIp(req));
    return send(res, 200, { user }, { 'Set-Cookie': auth.cookie(token, isHttps(req)) });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    const u = auth.who(req);
    if (u) auth.signOut(u.sessionHash);
    return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookie('', isHttps(req)) });
  }

  // Signed in from here on (a TV's media key also works, for pictures and video only)
  let user = auth.who(req);
  if (!user && req.method === 'GET' && /^\/api\/(stream\/|img\/|play\/(movie|episode)\/\d+\/(hls\/|subs\/|bif$))/.test(p)) {
    const t = tv.fromMediaKey(url);
    if (t) user = t.user;
  }
  if (!user) return send(res, 401, { error: 'Please sign in' });

  // Media: video files straight from disk, book audio through Audiobookshelf
  const vid = /^\/api\/stream\/(movie|episode)\/(\d{1,10})$/.exec(p);
  if (vid && (req.method === 'GET' || req.method === 'HEAD')) return streamFile(req, res, await library.fileFor(vid[1], vid[2]));
  const hls = /^\/api\/play\/(movie|episode)\/(\d{1,10})\/hls\/(master\.m3u8|index\.m3u8|(\d{1,6})\.ts)$/.exec(p);
  if (hls && req.method === 'GET') {
    const q = url.searchParams;
    const file = await library.fileFor(hls[1], hls[2]);
    const probe = await transcode.probe(file);
    const audio = Math.max(0, Math.min(probe.audio.length - 1, Number(q.get('audio')) || 0));
    const height = Math.min(Number(q.get('height')) || 1080, transcode.settings().maxHeight);
    if (hls[3] === 'master.m3u8') {
      const keep = new URLSearchParams();
      for (const k of ['k', 'p']) if (q.get(k)) keep.set(k, q.get(k));
      keep.set('audio', String(audio));
      res.writeHead(200, headers({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }));
      return res.end(transcode.hlsMaster(probe, keep.toString()));
    }
    if (hls[3] === 'index.m3u8') {
      const keep = new URLSearchParams();
      for (const k of ['k', 'p']) if (q.get(k)) keep.set(k, q.get(k));
      keep.set('audio', String(audio));
      keep.set('height', String(height));
      res.writeHead(200, headers({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }));
      return res.end(transcode.hlsPlaylist(probe.duration, keep.toString()));
    }
    let title = '';
    try { title = hls[1] === 'movie' ? ((await library.allMovies()).find((x) => x.id === Number(hls[2])) || {}).title : (await library.episode(user, hls[2])).show; } catch { /* only for the admin's list */ }
    return transcode.hlsSegment(req, res, { key: `${user.id}|${hls[1]}:${hls[2]}|${audio}|${height}`, user, file, p: probe, n: Number(hls[4]), audio, height, title });
  }
  // A preview picture for the seek bar, in 10-second steps
  const th = /^\/api\/play\/(movie|episode)\/(\d{1,10})\/thumb$/.exec(p);
  if (th && req.method === 'GET') {
    const t = Math.max(0, Math.min(172800, Math.round((Number(url.searchParams.get('t')) || 0) / 10) * 10));
    const img = await transcode.thumbnail(await library.fileFor(th[1], th[2]), t);
    res.writeHead(200, headers({ 'Content-Type': 'image/jpeg', 'Content-Length': String(img.length), 'Cache-Control': 'private, max-age=86400' }));
    return res.end(img);
  }
  // Subtitles as WebVTT. `shift` moves every cue (the web player's converted streams start partway into the file).
  const sub = /^\/api\/play\/(movie|episode)\/(\d{1,10})\/subs\/([ex]\d{1,3})\.vtt$/.exec(p);
  if (sub && req.method === 'GET') {
    const shift = Math.max(-172800, Math.min(0, Number(url.searchParams.get('shift')) || 0));
    const text = subs.shiftVtt(await subs.vtt(await library.fileFor(sub[1], sub[2]), sub[3]), shift);
    const body = Buffer.from(text);
    res.writeHead(200, headers({ 'Content-Type': 'text/vtt; charset=utf-8', 'Content-Length': String(body.length), 'Cache-Control': 'private, max-age=3600' }));
    return res.end(body);
  }
  // Fast-forward previews for the TV (Roku's BIF format). Not made yet: 404, and it starts being made.
  const bf = /^\/api\/play\/(movie|episode)\/(\d{1,10})\/bif$/.exec(p);
  if (bf && (req.method === 'GET' || req.method === 'HEAD')) {
    const done = bif.ready(await library.fileFor(bf[1], bf[2]));
    if (!done) return send(res, 404, { error: 'Previews are still being made' });
    res.writeHead(200, headers({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(statSync(done).size), 'Cache-Control': 'private, max-age=86400' }));
    if (req.method === 'HEAD') return res.end();
    return pump(createReadStream(done), res);
  }
  const conv = /^\/api\/play\/(movie|episode)\/(\d{1,10})\/stream$/.exec(p);
  if (conv && req.method === 'GET') {
    const q = url.searchParams;
    const file = await library.fileFor(conv[1], conv[2]);
    const probe = await transcode.probe(file);
    const caps = { hevc: q.get('hevc') === '1', ac3: q.get('ac3') === '1', eac3: q.get('eac3') === '1', mkv: q.get('mkv') !== '0' };
    const d = transcode.decide(probe, caps, { audio: q.get('audio'), height: q.get('height') });
    // The browser can ask for more conversion than needed (say, a lower quality), never less
    const mode = d.mode === 'full' || q.get('mode') === 'full' ? 'full' : 'audio';
    const height = Math.min(Number(q.get('height')) || transcode.settings().maxHeight, transcode.settings().maxHeight);
    let title = '';
    try { title = conv[1] === 'movie' ? ((await library.allMovies()).find((x) => x.id === Number(conv[2])) || {}).title : (await library.episode(user, conv[2])).show; } catch { /* only for the admin's list */ }
    return transcode.stream(req, res, user, file, probe, { mode, start: Math.max(0, Math.min(Number(q.get('start')) || 0, probe.duration || 0)), audio: d.audio, height, title });
  }
  const aud = /^\/api\/stream\/book\/([a-zA-Z0-9_-]{1,64})\/([a-zA-Z0-9_-]{1,64})$/.exec(p);
  if (aud && (req.method === 'GET' || req.method === 'HEAD')) return books.stream(req, res, aud[1], aud[2]);

  const lg = /^\/api\/logo\/([a-z0-9]+)\.png$/.exec(p);
  if (lg && req.method === 'GET') {
    const buf = await logos.get(lg[1]);
    if (!buf) { res.writeHead(404, headers({ 'Cache-Control': 'no-store' })); return res.end(); }
    res.writeHead(200, headers({ 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=604800' }));
    return res.end(buf);
  }
  const img = /^\/api\/img\/(plex|jellyfin|emby|audiobookshelf|navidrome|immich|homeassistant|paperless|reader|frigate|mealie)$/.exec(p);
  if (img && req.method === 'GET') {
    const other = { immich, homeassistant, paperless, reader: readers, frigate, mealie }[img[1]];
    // Homelab pictures (cameras, photos, documents) are on admin-only cards, so only admins get them
    if (other && user.role !== 'admin') return send(res, 403, { error: 'Only an admin can see that' });
    return pipeImage(res, await (other ? other.image(url.searchParams) : media.image(img[1], url.searchParams)));
  }

  const rd = /^\/api\/read\/([0-9a-f]{24})\/(page\/(\d{1,5})|res|file)$/.exec(p);
  if (rd && req.method === 'GET') {
    if (user.role !== 'admin') return send(res, 403, { error: 'Only an admin can do that' });
    if (rd[2] === 'file') {
      const f = await reader.pdf(rd[1]);
      // The browser's PDF viewer shows it inside the reader page, so this one response may be framed by SignalBox itself
      const h = headers({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'" });
      if (f.file) { res.writeHead(200, { ...h, 'Content-Length': statSync(f.file).size }); return pump(createReadStream(f.file), res); }
      if (!f.res.ok) return send(res, 502, { error: `The PDF couldn't be fetched (${f.res.status})` });
      res.writeHead(200, h);
      return pump(Readable.fromWeb(f.res.body), res);
    }
    const got = rd[3] !== undefined ? await reader.page(rd[1], rd[3]) : reader.resource(rd[1], url.searchParams.get('p'));
    if (got.res) return pipeImage(res, got.res);
    res.writeHead(200, headers({ 'Content-Type': got.type, 'Content-Length': got.bytes.length, 'Cache-Control': 'private, max-age=86400' }));
    return res.end(got.bytes);
  }

  for (const [method, re, who, fn] of routes) {
    const m = p.match(re);
    if (!m) continue;
    if (req.method !== method) continue;
    if (who === ADMIN && user.role !== 'admin') return send(res, 403, { error: 'Only an admin can do that' });
    const body = method === 'POST' ? await readJson(req) : {};
    const { sessionHash, ...me } = user;
    const result = await fn(m, body, url.searchParams, { ...me, sessionHash }, req, res);
    return send(res, 200, result);
  }
  return send(res, 404, { error: 'Not found' });
}

const VIDEO_TYPE = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm' };

/** Sends a file with byte ranges, so the player can seek without downloading everything. */
function streamFile(req, res, file) {
  const type = VIDEO_TYPE[file.ext] || 'application/octet-stream';
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  let start = 0;
  let end = file.size - 1;
  let status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), file.size - 1);
    } else {
      start = Math.max(0, file.size - Number(range[2])); // the last N bytes
    }
    if (start > end || start >= file.size) {
      res.writeHead(416, { ...base, 'Content-Range': `bytes */${file.size}` });
      return res.end();
    }
    status = 206;
    base['Content-Range'] = `bytes ${start}-${end}/${file.size}`;
  }
  res.writeHead(status, { ...base, 'Content-Length': String(end - start + 1) });
  if (req.method === 'HEAD') return res.end();
  const rs = createReadStream(file.path, { start, end, highWaterMark: 256 * 1024 });
  pump(rs, res);
}

// The app's own files, kept in memory once read (with a gzip copy for text), and checked by ETag,
// so a returning browser gets "304 Not Modified" instead of downloading 300 KB of app.js again.
const staticCache = new Map(); // path → { mtime, size, body, gz, etag }
const COMPRESS = new Set(['.html', '.js', '.css', '.svg', '.json', '.txt', '.webmanifest']);

async function staticEntry(file) {
  const st = await stat(file);
  if (!st.isFile()) throw new Error('not a file');
  const hit = staticCache.get(file);
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit;
  const body = await readFile(file);
  const ext = extname(file);
  const entry = {
    mtime: st.mtimeMs, size: st.size, ext, body,
    gz: COMPRESS.has(ext) && body.length > 1024 ? gzipSync(body, { level: 9 }) : null,
    etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 20)}"`,
  };
  staticCache.set(file, entry);
  return entry;
}

async function staticFile(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'Bad address' }); }
  // The TV app (/tv/) is its own page; everything else without a file extension is the web app's
  if (rel === '/tv') { res.writeHead(301, headers({ Location: '/tv/', 'Cache-Control': 'no-cache' })); return res.end(); }
  if (rel.startsWith('/tv/') && !extname(rel)) rel = '/tv/index.html';
  if (rel === '/' || !extname(rel)) rel = '/index.html'; // the app handles its own pages
  const file = normalize(join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC) || rel.includes('\0')) return send(res, 404, { error: 'Not found' });
  let e;
  try { e = await staticEntry(file); } catch {
    res.writeHead(404, headers({ 'Content-Type': 'text/plain; charset=utf-8' }));
    return res.end('Not found');
  }
  const h = {
    'Content-Type': TYPES[e.ext] || 'application/octet-stream',
    'Cache-Control': e.ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: e.etag, Vary: 'Accept-Encoding',
  };
  if (rel.startsWith('/tv/')) Object.assign(h, { 'Content-Security-Policy': CSP_TV, 'X-Frame-Options': null });
  if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(e.etag)) {
    res.writeHead(304, headers(h));
    return res.end();
  }
  const body = e.gz && gzipOk(req) ? e.gz : e.body;
  if (body === e.gz) h['Content-Encoding'] = 'gzip';
  h['Content-Length'] = String(body.length);
  res.writeHead(200, headers(h));
  res.end(req.method === 'HEAD' ? undefined : body);
}

export function createServer() {
  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, 'http://signalbox');
    } catch {
      return send(res, 400, { error: 'Bad address' });
    }
    // Also how a TV finds SignalBox on the network: it asks every address nearby and looks for app: 'signalbox'
    // Any page may ask (the TV apps' setup screens look for SignalBox on the network); it only says what this is
    if (url.pathname === '/healthz') return send(res, 200, { ok: true, app: 'signalbox', version: VERSION }, { 'Access-Control-Allow-Origin': '*' });
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
      return await staticFile(req, res, url);
    } catch (err) {
      const status = err instanceof UpstreamError ? err.status : 500;
      console.error(`[signalbox] ${req.method} ${url.pathname}: ${err.message}${err.detail ? ` | ${err.detail}` : ''}`);
      if (!res.headersSent) send(res, status, { error: err instanceof UpstreamError ? err.message : 'Something went wrong in SignalBox', ...(err instanceof UpstreamError && err.extra ? err.extra : {}) });
      else res.destroy();
    }
  });
  // WebSockets: only the terminal uses one
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    let url;
    try { url = new URL(req.url, 'http://signalbox'); } catch { return ws.refuse(socket, 400, 'Bad Request'); }
    if (url.pathname === '/api/term/ws' && req.method === 'GET') return term.upgrade(req, socket, head, url);
    return ws.refuse(socket, 404, 'Not Found');
  });
  return server;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  store.load();
  const server = createServer();
  server.requestTimeout = 120000;
  server.listen(PORT, () => {
    console.log(`[signalbox] v${VERSION} listening on :${PORT}`);
    alerts.start();
    startPreviewsAhead();
    const code = auth.setupCode();
    if (code) {
      console.log('');
      console.log('  ┌──────────────────────────────────────────────┐');
      console.log(`  │  SignalBox setup code:  ${code.slice(0, 4)} ${code.slice(4)}            │`);
      console.log('  │  Open SignalBox in a browser and enter it    │');
      console.log('  │  to create the admin account.                │');
      console.log('  └──────────────────────────────────────────────┘');
      console.log('');
    } else {
      const on = catalog.CATALOG.filter((c) => catalog.svc(c.id)).map((c) => c.name);
      console.log(`[signalbox] connected: ${on.join(', ') || 'nothing yet'}`);
    }
  });
  const stop = () => { transcode.killAll(); try { store.saveNow(); } catch { /* ignore */ } process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.on('unhandledRejection', (err) => console.error('[signalbox] unhandled', redact(err && err.message)));
}
