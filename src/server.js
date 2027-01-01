// SignalBox: one small Node server that serves the web app, signs people in, and talks to your services.
// No dependencies beyond Node 22. Settings, people and requests live in /config/signalbox.json.

import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import * as store from './store.js';
import * as backup from './backup.js';
import * as auth from './auth.js';
import * as gone from './gone.js';
import * as homerows from './homerows.js';
import * as services from './services/index.js';
import * as catalog from './services/catalog.js';
import * as arr from './services/arr.js';
import * as recent from './recent.js';
import * as downloads from './services/downloads.js';
import * as media from './services/media.js';
import * as requests from './requests.js';
import * as synced from './synced.js';
import * as watchsync from './watchsync.js';
import * as booksync from './booksync.js';
import * as plexlink from './plexlink.js';
import * as prowlarr from './services/prowlarr.js';
import * as bazarr from './services/bazarr.js';
import * as tautulli from './services/tautulli.js';
import * as lidarr from './services/lidarr.js';
import * as navidrome from './services/navidrome.js';
import * as trailarr from './services/trailarr.js';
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
import * as push from './push.js';
import * as notify from './notify.js';
import * as media2 from './services/media2.js';
import * as arr2 from './services/arr2.js';
import * as files from './services/files.js';
import * as network2 from './services/network2.js';
import * as monitor2 from './services/monitor2.js';
import * as github from './services/github.js';
import * as zipimport from './zipimport.js';
import * as githubSignIn from './services/githubsignin.js';
import * as everyday2 from './services/everyday2.js';
import { mergeCards } from './services/kit.js';
import * as proxmox from './services/proxmox.js';
import * as pvecreate from './services/pvecreate.js';
import * as pveguest from './services/pveguest.js';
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
import * as collections from './collections.js';
import * as categories from './categories.js';
import * as ratings from './ratings.js';
import * as playlists from './playlists.js';
import * as progress from './progress.js';
import * as together from './together.js';
import * as stats from './stats.js';
import * as year from './year.js';
import { createReadStream, statSync } from 'node:fs';
import * as transcode from './transcode.js';
import * as glass from './glass.js';
import * as tv from './tv.js';
import * as markers from './markers.js';
import * as extras from './extras.js';
import * as themes from './themes.js';
import * as trailers from './trailers.js';
import * as trailercheck from './trailercheck.js';
import * as trailerpicks from './trailerpicks.js';
import * as discover from './discover.js';
import * as people from './people.js';
import * as credits from './credits.js';
import * as ytfetch from './ytfetch.js';
import * as cast from './cast.js';
import * as offline from './offline.js';
import * as music from './music.js';
import * as photos from './photos.js';
import * as immichlib from './immichlib.js';
import * as logos from './logos.js';
import * as links from './links.js';
import * as releases from './releases.js';
import * as imports from './imports.js';
import * as term from './term.js';
import * as ws from './ws.js';
import { qrPng } from './qr.js';
import * as reader from './reader.js';
import * as subs from './subs.js';
import * as picsubs from './picsubs.js';
import * as bif from './bif.js';
import * as cleanup from './cleanup.js';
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
  "default-src 'self'", "script-src 'self' https://www.gstatic.com", "style-src 'self'", "font-src 'self'", "connect-src 'self'",
  "img-src 'self' data: https://image.tmdb.org https://artworks.thetvdb.com https://static.tvmaze.com", "media-src 'self' blob:", "frame-src https://www.youtube-nocookie.com", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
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

async function readJson(req, max = MAX_BODY) {
  if (Number(req.headers['content-length']) > max) throw new UpstreamError('Request too large', 413);
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new UpstreamError('Request too large', 413);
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
/** SB_PUBLIC_URL, when it's set to something usable */
function homeAddress() {
  const env = String(process.env.SB_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^/?#\s]+$/i.test(env) ? env : '';
}
/** The address phones should open: SB_PUBLIC_URL if set, else the address the TV itself used to reach SignalBox. */
function publicBase(req) {
  const env = homeAddress();
  if (env) return env;
  const host = String(req.headers.host || '').trim();
  const ok = /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) || /^\[[0-9a-f:.]+\](:\d{1,5})?$/i.test(host);
  return `${isHttps(req) ? 'https' : 'http'}://${ok ? host : 'localhost'}`;
}
/** The address this browser has SignalBox open at. (A POST's Origin was already checked against the Host.) */
const originOf = (req) => { const o = String(req.headers.origin || ''); return /^https?:\/\/[^/?#\s]+$/i.test(o) ? o : publicBase(req); };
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

const homeDevices = async (mine) => ({ ...await homeassistant.devices(mine), mine });

const ANY = 'any';
const ADMIN = 'admin';
const id = (m) => Number(m[1]);

/** The same for the web app (/api/playlists) and TVs (/api/tv/playlists) */
function playlistRoutes(base) {
  const at = (path) => new RegExp(`^${base}/playlists${path}$`);
  return [
    ['GET', at(''), (_m, _b, q, u) => playlists.list(u, q)],
    ['POST', at(''), (_m, b, _q, u) => playlists.create(u, b)],
    ['GET', at('/(\\d{1,10})'), (m, _b, _q, u) => playlists.one(u, m[1])],
    ['POST', at('/(\\d{1,10})/(add|remove|order|rename|delete)'), (m, b, _q, u) => ({ add: playlists.add, remove: playlists.take, order: playlists.arrange, rename: playlists.rename, delete: playlists.remove })[m[2]](u, m[1], b)],
  ];
}
/** A collection's page, with where Play and Shuffle start */
async function collectionPage(u, cid) {
  const c = await collections.one(u, cid);
  return { ...c, play: playlists.startOf(c.items), shuffle: playlists.shuffleOf(c.items) };
}
/** A movie or episode opened from a playlist or collection (?list=p12&seed=34): what comes next is the next one in there */
async function fromList(u, q, kind, info) {
  const f = q.get('list') ? await playlists.following(u, q.get('list'), q.get('seed'), kind, info.id) : null;
  return f ? { ...info, ...f } : info;
}

/** Watch together, the same for the web app and TVs. `home` is the address to send friends to. */
function togetherRoutes(base) {
  const at = (path) => new RegExp(`^${base}/together${path}$`);
  const code = '/([A-Za-z0-9]{3}-?[A-Za-z0-9]{3})';
  const on = (t) => (t ? t.name : '');
  return [
    ['GET', at(''), async (_m, _b, _q, u) => ({ ...(await together.list(u)), home: homeAddress() })],
    ['POST', at(''), (_m, b, _q, u) => together.create(u, b)],
    ['GET', at(code), (m, _b, _q, u) => together.look(u, m[1])],
    ['POST', at(`${code}/join`), (m, b, _q, u, t) => together.join(u, m[1], b, on(t))],
    ['POST', at(`${code}/sync`), (m, b, _q, u) => together.sync(u, m[1], b)],
    ['GET', at(`${code}/wait`), (m, _b, q, u) => together.wait(u, m[1], q)],
    ['POST', at(`${code}/invite`), (m, b, _q, u) => together.invite(u, m[1], b)],
    ['POST', at(`${code}/leave`), (m, b, _q, u) => together.goodbye(u, m[1], b)],
  ];
}

// [method, path, who may call it, handler(match, body, query, user, req, res)]
const routes = [
  ['GET', /^\/api\/me$/, ANY, async (_m, _b, _q, { sessionHash, ...u }) => ({ user: u, dashboard: auth.dashboardOf(u.id), theme: auth.themeOf(u.id), letters: auth.lettersOf(u.id), welcome: auth.needsWelcome(u.id), play: auth.playPrefsOf(u.id), bar: auth.barOf(u.id), connected: services.connected(), version: VERSION, logos: logos.enabled(), discover: discover.enabled(), photos: photos.enabled(u), immich: immichlib.enabled(u), canConvert: transcode.settings().enabled && !!(await transcode.tools()).ffmpeg })],
  // Year in review: always their own
  ['GET', /^\/api\/me\/year$/, ANY, (_m, _b, q, u) => year.review(u, q.get('year'))],
  ['GET', /^\/api\/me\/year\/banner$/, ANY, (_m, _b, _q, u) => year.banner(u)],
  ['POST', /^\/api\/me\/year\/hide$/, ANY, (_m, b, _q, u) => year.hideBanner(u, b.year)],
  ['POST', /^\/api\/me\/dashboard$/, ANY, (_m, b, _q, u) => auth.setDashboard(u, b)],
  ['POST', /^\/api\/me\/theme$/, ANY, (_m, b, _q, u) => auth.setTheme(u, b.theme)],
  ['POST', /^\/api\/me\/letters$/, ANY, (_m, b, _q, u) => auth.setLetters(u, b.letters)],
  ['POST', /^\/api\/me\/welcome$/, ANY, (_m, _b, _q, u) => auth.welcomed(u)],
  ['POST', /^\/api\/me\/pin$/, ANY, (_m, b, _q, u) => auth.setOwnPin(u, b)],
  ['POST', /^\/api\/me\/name$/, ANY, (_m, b, _q, u) => auth.setOwnName(u, b.name)],
  ['POST', /^\/api\/me\/avatar$/, ANY, (_m, b, _q, u) => auth.setAvatar(u, b.avatar, b.bg)],
  // Connect Plex: their own Plex account, for their own watch progress
  ['GET', /^\/api\/me\/plex$/, ANY, async (_m, _b, _q, u) => ({ ...plexlink.status(u), sync: await watchsync.mine(u, 'plex') })],
  ['POST', /^\/api\/me\/plex\/start$/, ANY, (_m, _b, _q, u) => plexlink.begin(u)],
  ['POST', /^\/api\/me\/plex\/check$/, ANY, async (_m, _b, _q, u) => {
    const r = await plexlink.check(u);
    if (r.linked) { await watchsync.relinked(u); watchsync.sync(u); }
    return r;
  }],
  ['POST', /^\/api\/me\/plex\/cancel$/, ANY, (_m, _b, _q, u) => plexlink.cancel(u)],
  ['POST', /^\/api\/me\/plex\/disconnect$/, ANY, async (_m, _b, _q, u) => { const r = plexlink.disconnect(u); await watchsync.relinked(u); return r; }],
  ['GET', /^\/api\/me\/tv-rows$/, ANY, (_m, _b, _q, u) => homerows.get(u)],
  ['POST', /^\/api\/me\/tv-rows$/, ANY, (_m, b, _q, u) => homerows.set(u, b)],
  ['POST', /^\/api\/me\/bar$/, ANY, (_m, b, _q, u) => auth.setBar(u, b.bar)],
  ['POST', /^\/api\/me\/play$/, ANY, (_m, b, _q, u) => ({ play: auth.setPlayPrefs(u, b) })],
  // Notifications on their phone or computer, each device turned on from that device
  ['GET', /^\/api\/me\/push$/, ANY, (_m, _b, _q, u) => push.status(u)],
  ['POST', /^\/api\/me\/push\/on$/, ANY, (_m, b, _q, u, req) => push.turnOn(u, b, originOf(req))],
  ['POST', /^\/api\/me\/push\/off$/, ANY, (_m, b, _q, u) => push.turnOff(u, b.id)],
  ['POST', /^\/api\/me\/push\/prefs$/, ANY, (_m, b, _q, u) => push.setPrefs(u, b)],
  ['POST', /^\/api\/me\/push\/test$/, ANY, (_m, b, _q, u) => push.test(u, b.id)],
  // The Links card: their own links to anything
  ['GET', /^\/api\/me\/links$/, ANY, (_m, _b, _q, u) => links.list(u)],
  ['POST', /^\/api\/me\/links$/, ANY, (_m, b, _q, u) => links.add(u, b)],
  ['POST', /^\/api\/me\/links\/order$/, ANY, (_m, b, _q, u) => links.arrange(u, b)],
  ['POST', /^\/api\/me\/links\/(\d{1,10})$/, ANY, (m, b, _q, u) => links.edit(u, m[1], b)],
  ['POST', /^\/api\/me\/links\/(\d{1,10})\/delete$/, ANY, (m, _b, _q, u) => links.remove(u, m[1])],
  ['POST', /^\/api\/me\/links\/(\d{1,10})\/refresh$/, ANY, (m, _b, _q, u) => links.refresh(u, m[1])],
  // What the getting-started guide can tick off by itself
  ['GET', /^\/api\/guide$/, ANY, (_m, _b, _q, u) => guide(u)],
  ['POST', /^\/api\/me\/password$/, ANY, async (_m, b, _q, u) => { await auth.changeOwnPassword(u, b); return { ok: true }; }],
  // Two-factor sign-in: start gives the QR code, finish (with a code from the app) turns it on
  ['GET', /^\/api\/me\/two-factor$/, ANY, (_m, _b, _q, u) => auth.twoFactorOf(u)],
  ['POST', /^\/api\/me\/two-factor\/start$/, ANY, (_m, b, _q, u, req) => auth.startTwoFactor(u, b, clientIp(req))],
  ['POST', /^\/api\/me\/two-factor\/finish$/, ANY, (_m, b, _q, u) => auth.finishTwoFactor(u, b)],
  ['POST', /^\/api\/me\/two-factor\/off$/, ANY, (_m, b, _q, u, req) => auth.stopTwoFactor(u, b, clientIp(req))],
  ['POST', /^\/api\/me\/two-factor\/recovery$/, ANY, (_m, b, _q, u, req) => auth.freshRecoveryCodes(u, b, clientIp(req))],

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
  ['POST', /^\/api\/playing\/stop$/, ADMIN, (_m, b) => media.stopStream(b)],
  ['GET', /^\/api\/health$/, ADMIN, () => services.health()],
  // The bell: things that need an admin (a service down, a disk almost full, a stuck download, a new version)
  ['GET', /^\/api\/alerts$/, ADMIN, (_m, _b, _q, u) => alerts.forUser(u)],
  ['POST', /^\/api\/alerts\/seen$/, ADMIN, (_m, b, _q, u) => alerts.markSeen(u, b.keys)],
  ['GET', /^\/api\/recent$/, ANY, async (_m, _b, _q, u) => {
    const d = await section(recent.recentlyAdded);
    if (!d.items) return d;
    return { ...d, items: await keepAllowed(u, d.items) };
  }],
  ['GET', /^\/api\/calendar$/, ANY, async (_m, _b, _q, u) => {
    const d = await section(() => arr.calendar(services.connected()));
    return d.items ? { ...d, items: await keepAllowed(u, d.items) } : d;
  }],
  ['GET', /^\/api\/books$/, ADMIN, () => section(media.books)],

  // Search and lists
  ['GET', /^\/api\/search$/, ANY, (_m, _b, q, u) => searchFor(u, q)],
  // Popular movies and shows, in the library or not
  ['GET', /^\/api\/discover$/, ANY, (_m, _b, _q, u) => discover.forUser(u, { wait: 8000 })],
  // The page for a movie or show that isn't in the library: m[2] is its TMDB id (movies) or TVDB id (shows)
  ['GET', /^\/api\/title\/(movie|show)\/(\d{1,10}|tmdb-\d{1,10})$/, ANY, (m, _b, _q, u) => discover.title(u, m[1], m[2])],
  ['GET', /^\/api\/person\/(\d{1,10}|tvmaze-\d{1,10})$/, ANY, (m, _b, _q, u) => people.person(u, m[1])],
  // Their own requests plus their Plex / Jellyfin watchlists
  ['GET', /^\/api\/list$/, ANY, (_m, _b, _q, u) => synced.myList(u)],
  ['POST', /^\/api\/list$/, ANY, (_m, b, _q, u) => requests.create(u, b)],
  ['POST', /^\/api\/list\/(\d+)\/remove$/, ANY, (m, _b, _q, u) => requests.remove(u, id(m))],

  // Requests (admin)
  ['GET', /^\/api\/requests$/, ADMIN, (_m, _b, _q, u) => synced.everyone(u)],
  ['GET', /^\/api\/problems$/, ADMIN, (_m, _b, q) => section(() => synced.problems(q.get('show')))],
  ['GET', /^\/api\/problems\/(\d{1,10})$/, ADMIN, (m) => synced.problem(m[1])],
  ['POST', /^\/api\/problems\/(\d{1,10})$/, ADMIN, (m, b) => synced.answerProblem(m[1], b)],
  ['POST', /^\/api\/requests\/ext\/seerr\/(\d{1,10})\/retry$/, ADMIN, (m) => synced.retry(m[1])],
  ['POST', /^\/api\/requests\/ext\/(seerr|pulsarr|ombi|ombitv)\/(\d{1,10})\/(approve|deny)$/, ADMIN, (m, b) => synced.decide(m[1], m[2], m[3], b.note)],
  ['POST', /^\/api\/requests\/(\d+)\/approve$/, ADMIN, (m, b, _q, u) => requests.approve(u, id(m), b)],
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
  // What people watch in SignalBox itself, admins only for the same reason
  ['GET', /^\/api\/stats\/signalbox$/, ADMIN, (_m, _b, q) => stats.summary(q.get('days'))],
  // Music card: Lidarr (what's missing, coming out, downloading) and Navidrome (newest albums)
  ['GET', /^\/api\/music$/, ADMIN, async () => {
    const [lid, nd] = await Promise.all([catalog.svc('lidarr') ? section(lidarr.overview) : null, catalog.svc('navidrome') ? section(async () => ({ albums: await navidrome.newest() })) : null]);
    return { lidarr: lid, navidrome: nd };
  }],
  ['POST', /^\/api\/music\/search$/, ADMIN, () => lidarr.searchMissing()],
  // The music library (Navidrome), for everyone
  ['GET', /^\/api\/music\/home$/, ANY, () => music.home()],
  ['GET', /^\/api\/music\/albums$/, ANY, (_m, _b, q) => music.albums(q.get('offset'), Number(q.get('size')) || 60, q.get('sort') || undefined)],
  ['GET', /^\/api\/music\/artists$/, ANY, () => music.artists()],
  ['GET', /^\/api\/music\/artist\/([a-zA-Z0-9_-]{1,80})$/, ANY, (m) => music.artist(m[1])],
  ['GET', /^\/api\/music\/album\/([a-zA-Z0-9_-]{1,80})$/, ANY, (m) => music.album(m[1])],
  ['GET', /^\/api\/music\/find$/, ANY, (_m, _b, q) => music.search(q.get('q'))],
  // Photos (folders on disk), for everyone who can see the folder
  ['GET', /^\/api\/photos\/home$/, ANY, (_m, _b, _q, u) => photos.home(u)],
  ['GET', /^\/api\/photos\/timeline$/, ANY, (_m, _b, q, u) => photos.timeline(u, { offset: q.get('offset'), limit: q.get('limit'), month: q.get('month') || '' })],
  ['GET', /^\/api\/photos\/album\/([0-9a-f]{8})$/, ANY, (m, _b, q, u) => photos.album(u, m[1], q.get('path') || '')],
  ['GET', /^\/api\/photos\/info\/([0-9a-f]{16})$/, ANY, (m, _b, _q, u) => photos.info(u, m[1])],
  ['POST', /^\/api\/music\/played\/([a-zA-Z0-9_-]{1,80})$/, ANY, (m, b) => music.scrobble(m[1], b.done !== false)],
  // Homelab cards (admins): photos, ad blocking, uptime, servers
  ['GET', /^\/api\/photos$/, ADMIN, async (_m, _b, _q, u) => {
    const d = await section(immich.overview);
    // The latest uploads are one person's own photos: only the admin whose library it is sees them
    return immichlib.enabled(u) || !d.recent ? d : { ...d, recent: [] };
  }],

  // The Immich library, for the admin who connected it (immichlib.guard, checked for every /api/immich/ address)
  ['GET', /^\/api\/immich\/home$/, ADMIN, () => immichlib.home()],
  ['GET', /^\/api\/immich\/buckets$/, ADMIN, (_m, _b, q) => immichlib.buckets(q)],
  ['GET', /^\/api\/immich\/bucket$/, ADMIN, (_m, _b, q) => immichlib.bucket(q)],
  ['GET', /^\/api\/immich\/search$/, ADMIN, (_m, _b, q) => immichlib.search(q)],
  ['GET', /^\/api\/immich\/asset\/([0-9a-f-]{36})$/, ADMIN, (m) => immichlib.asset(m[1])],
  ['POST', /^\/api\/immich\/asset\/([0-9a-f-]{36})$/, ADMIN, (m, b) => immichlib.saveAsset(m[1], b)],
  ['POST', /^\/api\/immich\/do$/, ADMIN, (_m, b) => immichlib.act(b)],
  ['POST', /^\/api\/immich\/trash\/empty$/, ADMIN, (_m, b) => immichlib.emptyTrash(b)],
  ['POST', /^\/api\/immich\/trash\/restore$/, ADMIN, () => immichlib.restoreTrash()],
  ['GET', /^\/api\/immich\/albums$/, ADMIN, () => immichlib.albums()],
  ['POST', /^\/api\/immich\/albums$/, ADMIN, (_m, b) => immichlib.newAlbum(b)],
  ['GET', /^\/api\/immich\/album\/([0-9a-f-]{36})$/, ADMIN, (m) => immichlib.getAlbum(m[1])],
  ['POST', /^\/api\/immich\/album\/([0-9a-f-]{36})$/, ADMIN, (m, b) => immichlib.saveAlbum(m[1], b)],
  ['POST', /^\/api\/immich\/album\/([0-9a-f-]{36})\/(add|remove)$/, ADMIN, (m, b) => immichlib.albumAssets(m[1], b, m[2] === 'add')],
  ['POST', /^\/api\/immich\/album\/([0-9a-f-]{36})\/delete$/, ADMIN, (m, b) => immichlib.removeAlbum(m[1], b)],
  ['GET', /^\/api\/immich\/people$/, ADMIN, () => immichlib.people()],
  ['GET', /^\/api\/immich\/person\/([0-9a-f-]{36})$/, ADMIN, (m) => immichlib.person(m[1])],
  ['POST', /^\/api\/immich\/person\/([0-9a-f-]{36})$/, ADMIN, (m, b) => immichlib.savePerson(m[1], b)],
  ['POST', /^\/api\/immich\/zip$/, ADMIN, (_m, b, _q, u) => immichlib.zipTicket(u, b)],
  ['POST', /^\/api\/immich\/upload$/, ADMIN, (_m, b, _q, u) => immichlib.uploadStart(u, b)],
  ['POST', /^\/api\/immich\/upload\/([0-9a-f]{32})\/finish$/, ADMIN, (m, _b, _q, u) => immichlib.uploadFinish(u, m[1])],
  ['POST', /^\/api\/immich\/upload\/([0-9a-f]{32})\/cancel$/, ADMIN, (m, _b, _q, u) => immichlib.uploadCancel(u, m[1])],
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
  ['GET', /^\/api\/github$/, ADMIN, async (_m, _b, _q, u) => ({ ...await github.card(), zips: zipimport.waiting(u) })],
  ['GET', /^\/api\/github\/repo$/, ADMIN, (_m, _b, q) => github.detail({ dir: q.get('dir'), name: q.get('name') })],
  ['GET', /^\/api\/github\/(diff|history|refs|conflict|losses|builds|build|joblog)$/, ADMIN, (m, _b, q) => github.look[m[1]](q)],
  ['POST', /^\/api\/github\/signin$/, ADMIN, (_m, b, _q, u) => (b.id ? githubSignIn.check(b.id, u, (conn) => services.save('github', conn, u)) : githubSignIn.start(u))],
  ['POST', /^\/api\/github\/act$/, ADMIN, (_m, b, _q, u) => github.act(b, u)],
  ['GET', /^\/api\/github\/zip\/([0-9a-f]{32})$/, ADMIN, (m, _b, _q, u) => zipimport.look(u, m[1])],
  ['POST', /^\/api\/github\/zip$/, ADMIN, (_m, b, _q, u) => zipimport.start(u, b)],
  ['GET', /^\/api\/github\/zipkey$/, ADMIN, (_m, _b, _q, u) => ({ key: zipimport.keyInfo(u) })],
  ['POST', /^\/api\/github\/zipkey$/, ADMIN, (_m, b, _q, u) => (b.off === true ? zipimport.dropKey(u) : zipimport.newKey(u))],
  ['GET', /^\/api\/lab\/([a-z0-9]{2,20})$/, ADMIN, (m) => labCard(m[1])],
  ['POST', /^\/api\/lab\/([a-z0-9]{2,20})\/act$/, ADMIN, (m, b) => labAct(m[1], b)],
  ['GET', /^\/api\/news$/, ADMIN, () => section(freshrss.overview)],
  ['GET', /^\/api\/identity$/, ADMIN, () => section(authentik.overview)],
  ['GET', /^\/api\/servers$/, ADMIN, () => section(proxmox.overview)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/(start|shutdown|reboot|stop)$/, ADMIN, (m) => proxmox.act(m[1], m[2], m[3], m[4])],
  // One machine: its settings, history, snapshots, backups and tasks (see services/pveguest.js)
  ['GET', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)$/, ADMIN, (m) => pveguest.guest(m[1], m[2], m[3])],
  ['GET', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/chart$/, ADMIN, (m, _b, q) => pveguest.chart({ node: m[1], type: m[2], vmid: m[3] }, q.get('frame') || 'hour')],
  ['GET', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/snapshots$/, ADMIN, (m) => pveguest.snapshots(m[1], m[2], m[3])],
  ['GET', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/backups$/, ADMIN, (m) => pveguest.backups(m[1], m[2], m[3])],
  ['GET', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/tasks$/, ADMIN, (m) => pveguest.tasks({ node: m[1], type: m[2], vmid: m[3] })],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/config$/, ADMIN, (m, b, _q, u) => pveguest.configure(m[1], m[2], m[3], b, u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/grow$/, ADMIN, (m, b, _q, u) => pveguest.grow(m[1], m[2], m[3], b, u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/move$/, ADMIN, (m, b, _q, u) => pveguest.move(m[1], m[2], m[3], b, u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/snapshots$/, ADMIN, (m, b, _q, u) => pveguest.snapshot(m[1], m[2], m[3], b, u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/snapshots\/([\w-]{2,40})\/(rollback|delete)$/, ADMIN, (m, _b, _q, u) => pveguest.snapshotAct(m[1], m[2], m[3], m[4], m[5], u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/backups$/, ADMIN, (m, b, _q, u) => pveguest.backup(m[1], m[2], m[3], b, u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/backups\/restore$/, ADMIN, (m, b, _q, u) => pveguest.restore(m[1], m[2], m[3], b, u)],
  ['POST', /^\/api\/servers\/([^/]+)\/(qemu|lxc)\/(\d+)\/backups\/delete$/, ADMIN, (m, b, _q, u) => pveguest.deleteBackup(m[1], m[2], m[3], b, u)],
  // One node, and any task's log
  ['GET', /^\/api\/servers\/node\/([^/]+)$/, ADMIN, (m) => pveguest.node(m[1])],
  ['GET', /^\/api\/servers\/node\/([^/]+)\/chart$/, ADMIN, (m, _b, q) => pveguest.chart({ node: m[1] }, q.get('frame') || 'hour')],
  ['GET', /^\/api\/servers\/node\/([^/]+)\/tasks$/, ADMIN, (m, _b, q) => pveguest.tasks({ node: m[1] }, { failed: q.get('failed') === '1' })],
  ['POST', /^\/api\/servers\/node\/([^/]+)\/(reboot|shutdown|wake)$/, ADMIN, (m, _b, _q, u) => pveguest.nodePower(m[1], m[2], u)],
  ['GET', /^\/api\/servers\/task$/, ADMIN, (_m, _b, q) => pveguest.task(q.get('node') || '', q.get('upid') || '')],
  // New containers and VMs: the form's choices, then a job that makes it (see services/pvecreate.js)
  ['GET', /^\/api\/servers\/new$/, ADMIN, (_m, _b, q) => pvecreate.options(q.get('node') || '')],
  ['POST', /^\/api\/servers\/new$/, ADMIN, (_m, b, _q, u) => pvecreate.create(b, u)],
  ['GET', /^\/api\/servers\/jobs\/([\w-]{12})$/, ADMIN, (m) => pvecreate.status(m[1])],
  // A terminal (node shell or LXC console): a one-time ticket for the WebSocket at /api/term/ws
  ['POST', /^\/api\/term\/open$/, ADMIN, (_m, b, _q, u) => term.start(b, u)],
  ['GET', /^\/api\/containers$/, ADMIN, () => section(containers.overview)],
  ['POST', /^\/api\/containers\/([a-z0-9-]+)\/([0-9a-f]+)\/(start|stop|restart)$/, ADMIN, (m) => containers.act(m[1], m[2], m[3])],
  ['GET', /^\/api\/home$/, ADMIN, (_m, _b, _q, u) => section(async () => ({ ...await homeassistant.overview(auth.homeDevicesOf(u.id)), alexa: auth.alexaOf(u.id), tvCameras: auth.tvCamerasOf(u.id) }))],
  ['POST', /^\/api\/home\/tv-camera$/, ADMIN, (_m, b, _q, u) => auth.setTvCamera(u, b)],
  ['POST', /^\/api\/home\/alexa$/, ADMIN, (_m, b, _q, u) => auth.setAlexa(u, b)],
  ['POST', /^\/api\/home\/action$/, ADMIN, (_m, b, _q, u) => homeassistant.act(b, auth.homeDevicesOf(u.id))],
  ['GET', /^\/api\/home\/devices$/, ADMIN, (_m, _b, _q, u) => homeDevices(auth.homeDevicesOf(u.id))],
  ['POST', /^\/api\/home\/devices$/, ADMIN, (_m, b, _q, u) => homeDevices(auth.setHomeDevices(u, b))],
  ['GET', /^\/api\/home\/activity$/, ADMIN, (_m, _b, _q, u) => section(() => homeassistant.activity(auth.homeDevicesOf(u.id)))],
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
  ['POST', /^\/api\/downloads\/item$/, ADMIN, (_m, b) => downloads.act(b)],
  ['GET', /^\/api\/downloads\/history$/, ADMIN, (_m, _b, q) => downloads.history(q)],
  ['POST', /^\/api\/downloads\/limit$/, ADMIN, (_m, b) => downloads.setLimit(b.pct)],

  // Settings → Services
  ['GET', /^\/api\/settings\/services$/, ADMIN, () => ({ services: catalog.listForAdmin().map((s) => (s.id === 'github' ? { ...s, signIn: !!githubSignIn.clientId() } : s)) })],
  ['POST', /^\/api\/settings\/services\/([a-z0-9]+)\/test$/, ADMIN, (m, b) => services.test(m[1], b)],
  ['POST', /^\/api\/settings\/services\/([a-z0-9]+)\/save$/, ADMIN, (m, b, _q, u) => services.save(m[1], b, u)],
  ['POST', /^\/api\/settings\/services\/([a-z0-9]+)\/remove$/, ADMIN, (m) => services.remove(m[1])],

  // Settings → Requests
  ['GET', /^\/api\/settings\/requests$/, ADMIN, async () => {
    const c = services.connected();
    const [movie, show] = await Promise.all([
      c.radarr ? section(() => arr.getOptions('movie')) : null,
      c.sonarr ? section(() => arr.getOptions('show')) : null,
    ]);
    return { settings: { ...store.get().requestSettings, memberAutoApprove: requests.everyoneAuto() }, options: { movie, show }, monitorChoices: arr.SHOW_MONITOR };
  }],
  ['POST', /^\/api\/settings\/requests$/, ADMIN, (_m, b) => {
    const s = store.get().requestSettings;
    if (b.memberAutoApprove !== undefined) requests.setEveryoneAuto(b.memberAutoApprove);
    if (b.discover !== undefined) s.discover = b.discover === true;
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
  ['GET', /^\/api\/library\/movie\/(\d+)$/, ANY, async (m, _b, q, u) => fromList(u, q, 'movie', await withWatchlist(u, 'movie', await library.movie(u, m[1])))],
  ['GET', /^\/api\/library\/show\/(\d+)$/, ANY, async (m, _b, _q, u) => withWatchlist(u, 'show', await library.show(u, m[1]))],
  // Movies that belong together, and each person's own playlists
  ['GET', /^\/api\/categories$/, ANY, (_m, _b, q, u) => (q.has('q') ? categories.find(u, q.get('q')).then((items) => ({ items })) : categories.list(u, { only: categoryKind(q) }))],
  ['GET', /^\/api\/collections$/, ANY, (_m, _b, _q, u) => collections.list(u)],
  ['GET', /^\/api\/collection\/(\d{1,10})$/, ANY, (m, _b, _q, u) => collectionPage(u, m[1])],
  ['GET', /^\/api\/library\/movie\/(\d{1,10})\/collection$/, ANY, async (m, _b, _q, u) => ({ collection: await collections.ofMovie(u, m[1]) })],
  ...togetherRoutes('/api').map(([method, path, fn]) => [method, path, ANY, (m, b, q, u) => fn(m, b, q, u)]),
  ...playlistRoutes('/api').map(([method, path, fn]) => [method, path, ANY, fn]),
  ['POST', /^\/api\/library\/(movie|show)\/(\d+)\/(search|refresh)$/, ADMIN, (m) => library.command(m[1], m[2], m[3])],
  ['GET', /^\/api\/library\/show\/(\d+)\/files$/, ADMIN, (m) => library.showFiles(m[1])],
  ['POST', /^\/api\/library\/(movie|show)\/(\d+)\/delete$/, ADMIN, (m, b) => library.removeFiles(m[1], m[2], b)],
  ['POST', /^\/api\/library\/show\/(\d+)\/season\/(\d{1,3})\/search$/, ADMIN, (m) => library.command('show', m[1], 'search', m[2])],
  // Manual release search (admin): start a search, check on it, grab one
  // Downloads that Radarr or Sonarr can't import by themselves, and what they say is wrong with themselves
  ['POST', /^\/api\/stuck$/, ADMIN, (_m, b) => imports.open(b)],
  ['POST', /^\/api\/stuck\/remove$/, ADMIN, (_m, b) => imports.drop(b)],
  ['GET', /^\/api\/stuck\/episodes\/(\d{1,10})$/, ADMIN, (m) => imports.episodes(m[1])],
  ['GET', /^\/api\/stuck\/find\/(movie|show)$/, ADMIN, (m, _b, q) => imports.find(m[1], q.get('q'))],
  ['GET', /^\/api\/stuck\/job\/([\w-]{1,20})$/, ADMIN, (m) => imports.get(m[1])],
  ['POST', /^\/api\/stuck\/job\/([\w-]{1,20})\/file$/, ADMIN, (m, b) => imports.change(m[1], b)],
  ['POST', /^\/api\/stuck\/job\/([\w-]{1,20})\/start$/, ADMIN, (m, b) => imports.start(m[1], b)],
  ['GET', /^\/api\/arr\/health$/, ADMIN, async () => { const c = services.connected(); return { ...await arr.health(c), links: { radarr: catalog.links('radarr'), sonarr: catalog.links('sonarr') } }; }],
  ['POST', /^\/api\/arr\/health\/check$/, ADMIN, () => arr.recheck(services.connected())],
  ['POST', /^\/api\/releases\/search$/, ADMIN, (_m, b) => releases.start(b)],
  ['GET', /^\/api\/releases\/job\/([\w-]{1,20})$/, ADMIN, (m) => releases.get(m[1])],
  ['POST', /^\/api\/releases\/grab$/, ADMIN, (_m, b) => releases.grab(b)],
  ['GET', /^\/api\/library\/(movie|show)\/(\d+)\/similar$/, ANY, (m, _b, _q, u) => library.similar(u, m[1], m[2])],
  // Star ratings, and what they suggest
  ['POST', /^\/api\/library\/(movie|show)\/(\d{1,10})\/rate$/, ANY, (m, b, _q, u) => ratings.rate(u, m[1], m[2], b)],
  ['GET', /^\/api\/picks$/, ANY, (_m, _b, _q, u) => ratings.picks(u)],
  // Who's in it. Apart from the page itself, which doesn't wait for it
  ['GET', /^\/api\/library\/(show|episode)\/(\d{1,10})\/cast$/, ANY, (m, _b, _q, u) => (m[1] === 'show' ? credits.forShow(u, m[2]) : credits.forEpisode(u, m[2]))],
  ['GET', /^\/api\/library\/episode\/(\d+)$/, ANY, async (m, _b, q, u) => fromList(u, q, 'episode', await library.episodePage(u, m[1]))],
  // Trailers and extras next to the files (and Radarr's YouTube trailer, for the web)
  ['GET', /^\/api\/library\/(movie|show)\/(\d{1,10})\/extras$/, ANY, (m, _b, _q, u) => extrasOf(u, m[1], m[2])],
  // The show's theme, as { url } (null: none, or turned off for them)
  ['GET', /^\/api\/library\/show\/(\d{1,10})\/theme$/, ANY, (m, _b, _q, u) => themeOf(u, m[1])],
  // A trailer for anything, owned or not (search results, requests): m[2] is the TMDB id (movies) or TVDB id (shows)
  ['GET', /^\/api\/trailer\/(movie|show)\/(\d{1,10})$/, ANY, (m, _b, q) => trailers.find(m[1], m[2], q.get('tmdb'))],
  ['GET', /^\/api\/settings\/trailers$/, ADMIN, () => trailers.settings()],
  // Runs yt-dlp on one YouTube trailer (without keeping it) and says what happened, in yt-dlp's own words too
  ['POST', /^\/api\/settings\/trailers\/test$/, ADMIN, (_m, b) => ytfetch.test(/^[\w-]{6,20}$/.test(b.video || '') ? b.video : undefined)],
  ['POST', /^\/api\/settings\/trailers$/, ADMIN, (_m, b) => { const r = trailers.save(b); if (typeof b.tmdbKey === 'string') discover.clearCaches(); return r; }],
  // Admin: ask Trailarr for this title's trailer now (the ⋯ menu on a movie or show page)
  ['POST', /^\/api\/trailarr\/get\/(movie|show)\/(\d{1,10})$/, ADMIN, (m, b) => askTrailarr(m[1], m[2], String(b.youtube || ''))],
  // Admin: which trailer a show gets, and the ones Trailarr saved that aren't the show's own
  ['GET', /^\/api\/trailers\/(movie|show)\/(\d{1,10})$/, ADMIN, (m) => trailercheck.choices(m[1], m[2])],
  ['POST', /^\/api\/trailers\/(movie|show)\/(\d{1,10})$/, ADMIN, (m, b) => trailercheck.choose(m[1], m[2], b.video)],
  ['GET', /^\/api\/trailers\/list$/, ADMIN, () => trailercheck.everyTrailer()],
  ['POST', /^\/api\/trailers\/delete$/, ADMIN, (_m, b) => trailercheck.removeMany(b.items, b.then)],
  // Without a kind it's shows, like before 0.133.0 (a page that was still open)
  ['GET', /^\/api\/trailers\/check(?:\/(movie|show))?$/, ADMIN, (m) => trailercheck.status(m[1] || 'show')],
  ['POST', /^\/api\/trailers\/check(?:\/(movie|show))?$/, ADMIN, (m) => trailercheck.start(m[1] || 'show')],
  ['GET', /^\/api\/trailers\/searching(?:\/(movie|show))?$/, ADMIN, (m) => trailercheck.searching(m[1] || 'show')],
  ['POST', /^\/api\/trailers\/searching(?:\/(movie|show))?$/, ADMIN, (m, b) => trailercheck.setSearching(m[1] || 'show', b.on === true)],
  // Downloads for watching offline: how one stands, and starting it (converting for phones if needed)
  ['GET', /^\/api\/offline\/places$/, ANY, (_m, _b, q, u) => progress.places(u, q.get('keys'))],
  ['GET', /^\/api\/offline\/(movie|episode)\/(\d{1,10})$/, ANY, async (m, _b, q, u) => {
    await library.guard(u, m[1], m[2]);
    return offline.status(await offline.fileOf(m[1], m[2], library.fileFor), { height: q.get('height'), audio: q.get('audio'), who: offlineWho(u, q.get('me')), tell: offlineTell(u, q.get('push'), q.get('name')) });
  }],
  ['POST', /^\/api\/offline\/(movie|episode)\/(\d{1,10})$/, ANY, async (m, b, _q, u) => {
    await library.guard(u, m[1], m[2]);
    return offline.status(await offline.fileOf(m[1], m[2], library.fileFor), { height: b.height, audio: b.audio, start: !b.stop, again: b.again === true, quiet: !!b.stop, drop: b.stop === true && b.drop === true, who: offlineWho(u, b.me), tell: offlineTell(u, b.push, b.name) });
  }],
  // Play on a Roku: the TVs this person can send something to, and sending it
  ['GET', /^\/api\/cast\/tvs$/, ANY, (_m, _b, _q, u) => ({ tvs: tv.castTargets(u) })],
  ['POST', /^\/api\/cast\/tvs\/(\d{1,10})\/play$/, ANY, async (m, b, _q, u) => {
    const kind = String(b.kind || '');
    if (kind !== 'movie' && kind !== 'episode') throw new UpstreamError('Only movies and episodes can be sent to a TV', 400);
    if (!/^\d{1,10}$/.test(String(b.id || ''))) throw new UpstreamError('Bad item', 400);
    await library.guard(u, kind, b.id);
    return tv.launchOn(u, m[1], kind, String(b.id));
  }],
  // Casting: a key for the Chromecast or Apple TV to fetch this one video with
  ['POST', /^\/api\/cast\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})$/, ANY, async (m, _b, _q, u) => {
    await library.guard(u, m[1], m[2]);
    await library.fileFor(m[1], m[2]);
    return cast.issue(u, m[1], m[2]);
  }],
  ['GET', /^\/api\/library\/extra\/([ms]\d{1,10}-[0-9a-f]{12})$/, ANY, (m, _b, _q, u) => extraInfo(u, m[1])],
  ['GET', /^\/api\/continue$/, ANY, async (_m, _b, _q, u) => {
    await Promise.all([watchsync.fresh(u), booksync.fresh(u)]);
    const [watching, listening] = await Promise.all([section(() => progress.continueWatching(u)), section(() => progress.continueListening(u))]);
    return { watching, listening };
  }],
  ['POST', /^\/api\/progress$/, ANY, (_m, b, _q, u) => progress.save(u, b)],
  ['POST', /^\/api\/progress\/clear$/, ANY, (_m, b, _q, u) => progress.clearOne(u, b.key)],
  ['POST', /^\/api\/progress\/mark$/, ANY, (_m, b, _q, u) => progress.mark(u, b)],

  // Books (everyone)
  ['GET', /^\/api\/books\/list$/, ANY, async (_m, _b, q, u) => {
    const [d] = await Promise.all([books.list(q), booksync.fresh(u)]);
    const map = library.progressMap(u);
    return { ...d, items: d.items.map((x) => ({ ...x, progress: library.progressOf(map, `book:${x.id}`) })) };
  }],
  ['GET', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)$/, ANY, async (m, _b, _q, u) => bookFor(u, books.item, m[1])],

  // Podcasts, from the same Audiobookshelf. An episode plays as a book does, through the addresses above and below
  ['GET', /^\/api\/podcasts$/, ANY, async (_m, _b, q, u) => {
    const [d] = await Promise.all([books.podcasts(q), booksync.fresh(u)]);
    const map = library.progressMap(u);
    const recent = d.recent.map((x) => ({ ...x, progress: library.progressOf(map, `book:${x.id}`) }));
    // New is what they haven't heard; a search finds everything
    return { ...d, recent: q.get('q') ? recent : recent.filter((x) => !(x.progress && x.progress.done)).slice(0, 60) };
  }],
  ['GET', /^\/api\/podcasts\/([a-zA-Z0-9_-]{1,64})$/, ANY, async (m, _b, _q, u) => {
    const [d] = await Promise.all([books.podcast(m[1]), booksync.fresh(u, { within: 3000, wait: 2000 })]);
    const map = library.progressMap(u);
    return { ...d, episodes: d.episodes.map((x) => ({ ...x, progress: library.progressOf(map, `book:${x.id}`) })) };
  }],

  // The other books in its series, and the one to play when this one ends (null when they turned that off)
  ['GET', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/series$/, ANY, async (m, _b, _q, u) => {
    const map = library.progressMap(u);
    return { series: (await books.seriesOf(m[1])).map((s) => ({ ...s, items: s.items.map((x) => ({ ...x, progress: library.progressOf(map, `book:${x.id}`) })) })) };
  }],
  ['GET', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/next$/, ANY, (m, _b, _q, u) => nextBook(u, books.item, m[1])],
  ['GET', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/bookmarks$/, ANY, (m, _b, _q, u) => booksync.bookmarks(u, m[1])],
  ['POST', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/bookmarks$/, ANY, async (m, b, _q, u) => { await books.item(m[1]); return booksync.addBookmark(u, m[1], b); }],
  ['POST', /^\/api\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/bookmarks\/(\d{1,7})\/remove$/, ANY, (m, _b, _q, u) => booksync.removeBookmark(u, m[1], m[2])],

  // What to do with a file: play it as it is, or convert audio or video while it plays
  ['GET', /^\/api\/play\/(movie|episode)\/(\d{1,10})\/markers$/, ANY, (m, _b, _q, u) => markersLater(u, m[1], m[2])],
  ['GET', /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})$/, ANY, async (m, _b, q, u) => {
    await library.guard(u, m[1], m[2]);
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
      markers: markersFor(m[1], m[2], file), prefs: auth.playPrefsOf(u.id),
      duration: p.duration, mode: d.mode, why: d.why, audio: d.audio, height: d.height || null, auto: !!d.auto, thumbs: true,
      canConvert: conv.enabled, maxHeight: conv.maxHeight, busy: transcode.activeSessions().length >= conv.maxSessions,
      video: p.video ? { codec: transcode.nice(p.video.codec), height: p.video.height, hdr: p.video.hdr } : null,
      audioTracks: p.audio.map((a) => ({ n: a.n, label: transcode.audioLabel(a), default: a.default })),
      subtitles: await subs.tracks(file, p),
    };
  }],

  // Settings → Video playback
  ['GET', /^\/api\/settings\/convert$/, ADMIN, async () => ({ settings: transcode.settings(), tools: await transcode.tools(), methods: transcode.METHODS, heights: transcode.HEIGHTS, active: transcode.activeSessions(), previews: { ...bif.aheadStatus(), sizes: transcode.PREVIEW_SIZES, free: bif.diskFree() }, markers: markers.status() })],
  ['POST', /^\/api\/settings\/convert$/, ADMIN, (_m, b) => { const was = bif.capBytes(); const st = transcode.saveSettings(b); if (bif.capBytes() !== was) bif.limitChanged(); previewsAhead(); markersAhead(); return { settings: st }; }],
  ['GET', /^\/api\/library\/(movie|show|episode)\/(\d+)\/subtitles$/, ANY, (m) => subtitlesOf(m[1], m[2])],
  ['GET', /^\/api\/settings\/backup$/, ADMIN, (_m, _b, _q, u) => backup.status(u)],
  ['POST', /^\/api\/settings\/backup$/, ADMIN, (_m, b, _q, u, req) => backup.make(u, b, clientIp(req), VERSION)],
  ['GET', /^\/api\/settings\/cache$/, ADMIN, () => cleanup.status()],
  ['POST', /^\/api\/settings\/cache$/, ADMIN, (_m, b) => cleanup.save(b)],
  ['POST', /^\/api\/settings\/cache\/clear$/, ADMIN, (_m, b) => cleanup.clear(String((b && b.id) || ''))],
  ['POST', /^\/api\/settings\/cache\/run$/, ADMIN, () => ({ removed: cleanup.run(), ...cleanup.status() })],
  ['POST', /^\/api\/settings\/convert\/test$/, ADMIN, (_m, b) => transcode.testMethod(b.method)],
  ['GET', /^\/api\/settings\/playback$/, ADMIN, () => library.playbackSettings()],
  ['POST', /^\/api\/settings\/playback$/, ADMIN, (_m, b) => library.savePlayback(b)],
  ['POST', /^\/api\/settings\/playback\/check$/, ADMIN, () => library.checkPlayback()],
  ['GET', /^\/api\/settings\/photos$/, ADMIN, () => photos.settings()],
  ['POST', /^\/api\/settings\/photos$/, ADMIN, (_m, b) => photos.saveSettings(b)],
  ['POST', /^\/api\/settings\/photos\/rescan$/, ADMIN, () => photos.rescan()],

  // Settings → People
  ['GET', /^\/api\/people$/, ADMIN, () => ({ people: auth.listUsers(), order: tv.order() })],
  // The order of "Who's watching?" on Shared TVs
  ['POST', /^\/api\/people\/order$/, ADMIN, (_m, b) => tv.setOrder(b)],
  ['POST', /^\/api\/people$/, ADMIN, async (_m, b) => ({ person: await auth.addMember(b) })],
  ['GET', /^\/api\/people\/links$/, ADMIN, async () => { const [l, watch] = await Promise.all([synced.linkOptions(), watchsync.options()]); return { ...l, watch: withBooks(watch) }; }],
  ['POST', /^\/api\/people\/(\d+)\/sync$/, ADMIN, async (m) => { const r = await watchsync.syncNow(id(m)); if ((booksync.owner() || {}).id === id(m)) await booksync.syncNow(); return { now: [...r.now, ...booksync.status(id(m))] }; }],
  ['POST', /^\/api\/people\/(\d+)$/, ADMIN, async (m, b, _q, u) => {
    const watch = b.links ? watchsync.cleanLinks(b.links) : {};
    const listen = b.links ? booksync.cleanLinks(b.links) : {};
    const person = await auth.updateUser(u, id(m), { ...b, links: b.links ? { ...synced.cleanLinks(b.links), ...watch, ...listen } : undefined });
    if (Object.keys(watch).length) {
      const who = auth.userById(id(m));
      await watchsync.relinked(who).catch(() => {});
      watchsync.sync(who);
    }
    if (listen.books) await booksync.relinked(id(m));
    return { person };
  }],
  ['POST', /^\/api\/people\/(\d+)\/remove$/, ADMIN, (m, _b, _q, u) => { auth.removeUser(u, id(m)); progress.forget(id(m)); watchsync.forget(id(m)); booksync.forget(id(m)); return { ok: true }; }],

  // An admin connecting someone's Plex for them
  ['POST', /^\/api\/people\/(\d+)\/plex\/(start|check|cancel|disconnect)$/, ADMIN, async (m, _b, _q, u) => {
    const who = plexlink.person(id(m));
    if (m[2] === 'start') return plexlink.begin(who);
    if (m[2] === 'cancel') return plexlink.cancel(who);
    const r = m[2] === 'check' ? await plexlink.check(who, u) : plexlink.disconnect(who);
    if (r.linked || m[2] === 'disconnect') { await watchsync.relinked(who); watchsync.sync(who); }
    return r;
  }],

  // TVs linked to SignalBox
  ['GET', /^\/api\/tvs$/, ANY, (_m, _b, _q, u) => ({ ...tv.devices(u), immich: immichlib.tvChoices(u), ...(u.role === 'admin' ? { releasesNoPin: releasesNoPin() } : {}) })],
  // Find releases on Shared TVs: only for admin profiles with a PIN (default), or for every admin profile
  ['POST', /^\/api\/tvs\/releases-pin$/, ADMIN, (_m, b) => {
    store.get().requestSettings.tvReleasesNoPin = b.noPin === true;
    store.saveNow();
    return { releasesNoPin: releasesNoPin() };
  }],
  ['GET', /^\/api\/tvs\/pending$/, ANY, (_m, _b, q) => tv.waiting(q.get('code'))],
  ['POST', /^\/api\/tvs\/link$/, ANY, (_m, b, _q, u) => tv.link(u, b)],
  ['POST', /^\/api\/tvs\/(\d+)\/remove$/, ANY, (m, _b, _q, u) => tv.remove(u, id(m))],
  // Which TVs show the Immich library: only its owner can see or change this
  ['POST', /^\/api\/tvs\/(\d+)\/immich$/, ADMIN, (m, b, _q, u) => immichlib.setTv(u, id(m), b)],
  ['POST', /^\/api\/tvs\/(\d+)\/rename$/, ANY, (m, b, _q, u) => tv.rename(u, id(m), b)],
];

/** A movie or show page, plus whether it's on this person's Watchlist (for its button) */
/** A movie or show page with what's this person's own: whether it's on their Watchlist, and the stars they gave it */
const withWatchlist = async (u, kind, page) => {
  const [watchlist, stars] = await Promise.all([synced.onList(u, kind, page.id).catch(() => null), ratings.of(u, kind, page.id).catch(() => 0)]);
  return { ...page, watchlist, stars };
};

/* ---------- The TV app's API (Authorization: Bearer sbtv_…) ---------- */

const tvShape = (x, kind) => ({ kind, id: x.id, title: x.title, year: x.year || null, poster: x.poster || null, fanart: x.fanart || null, overview: x.overview || '' });

/** Where a Watchlist item came from, for the TV's small grey line ("Plex watchlist", "Plex + Jellyfin watchlists"). */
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
  if (u.role !== 'admin') return { role: 'member', avatar: !!auth.avatarOf(auth.userById(u.id)), list: db.requests.some((r) => r.userId === u.id), tv: tvs.length > 0 };
  const ntfyConn = catalog.svc('ntfy');
  return {
    role: 'admin',
    avatar: !!auth.avatarOf(auth.userById(u.id)),
    arr: !!(c.radarr || c.sonarr),
    downloads: ['sabnzbd', 'nzbget', 'qbittorrent', 'transmission', 'deluge', 'rtorrent', 'jdownloader'].some((id) => c[id]),
    player: !!(c.plex || c.jellyfin || c.emby),
    people: db.users.length > 1,
    tv: tvs.length > 0,
    away: !!process.env.SB_PUBLIC_URL || catalog.CATALOG.some((x) => { const s = catalog.svc(x.id); return !!(s && s.publicUrl); }),
    alerts: !!(ntfyConn && ntfyConn.alertTopic) || !!catalog.svc('gotify') || push.adminsWant('alerts'),
    layout: (() => { const d = auth.dashboardOf(u.id); return !!d.tabs || d.order.length > 0 || d.hidden.length > 0 || Object.keys(d.cards).length > 0; })(),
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
  trailarr: [['trailarr', trailarr.card]],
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
  ['POST', /^\/api\/tv\/hello$/, false, (_m, b, _q, _u, t) => tv.hello(t, b)],
  ['GET', /^\/api\/tv\/me$/, false, (_m, _b, _q, u, t) => ({
    tv: { id: t.id, name: t.name, shared: t.shared }, user: u ? { id: u.id, name: u.displayName, color: u.color, avatar: auth.avatarOf(u), avatarBg: auth.avatarBgOf(u), role: u.role, limit: u.limit || null, rename: !t.shared && auth.canRename(auth.userById(u.id)) } : null,
    profiles: tv.profiles(t), addPin: t.shared && auth.addNeedsPin(), connected: services.connected(), version: VERSION,
    downloads: !!u && u.role === 'admin' && !t.shared,
    // On a Shared TV only for an admin profile with a PIN (anyone in the room can pick a profile without one)
    releases: !!u && u.role === 'admin' && (!t.shared || sharedOk(u)) && !!(services.connected().radarr || services.connected().sonarr),
    // For an admin who doesn't get it: why, so the TV can say so when they press * (members never hear about it)
    releasesWhy: u && u.role === 'admin'
      ? (!(services.connected().radarr || services.connected().sonarr) ? 'Connect Radarr or Sonarr in Settings > Services on the web first.'
        : t.shared && !sharedOk(u) ? 'On a Shared TV it needs a PIN on your profile. Set one under Account > Profile PIN on the web, or allow it without a PIN under Settings > TVs.' : null)
      : null,
    // Music (Navidrome) and Photos (folders) sections on the TV
    music: !!services.connected().navidrome, books: books.connected(), photos: u ? photos.enabled(u) : false,
    // The person's own Immich library: 'on', or for its owner why not ('off', 'pin'). Null for everyone else
    immich: u ? immichlib.onTv(u) : null,
    theme: u ? auth.themeOf(u.id) : null,
    play: u ? auth.playPrefsOf(u.id) : null,
    // First time this person uses a TV app: it asks their colour and how they like subtitles
    welcome: u ? auth.needsTvWelcome(u.id) : false,
    // Asked on the TV (with the first-run questions, or on its own for people set up before there were pictures)
    pickAvatar: u ? auth.needsAvatar(u.id) : false,
  })],
  ['POST', /^\/api\/tv\/welcome$/, true, (_m, _b, _q, u) => auth.tvWelcomed(u)],
  // A shared TV picking a profile that has a PIN
  ['POST', /^\/api\/tv\/profile$/, false, (_m, b, _q, _u, t) => tv.unlockProfile(t, b)],
  // Who's watching: adding someone
  ['POST', /^\/api\/tv\/profiles\/add$/, false, (_m, b, _q, _u, t) => tv.addProfile(t, b)],
  ['POST', /^\/api\/tv\/play$/, true, (_m, b, _q, u) => ({ play: auth.setPlayPrefs(u, b) })],
  // The colour theme, picked on the TV: the person's own, so the web app follows it too
  ['POST', /^\/api\/tv\/theme$/, true, (_m, b, _q, u) => auth.setTheme(u, b.theme)],
  // Which rows are on Home in the TV apps, and in what order
  ['GET', /^\/api\/tv\/rows$/, true, (_m, _b, _q, u) => homerows.get(u)],
  ['POST', /^\/api\/tv\/rows$/, true, (_m, b, _q, u) => homerows.set(u, b)],
  // Their own name, on their own TV only (on a Shared TV anyone could rename anyone)
  ['POST', /^\/api\/tv\/name$/, true, (_m, b, _q, u, t) => {
    if (t.shared) throw new UpstreamError('On a Shared TV names can\'t be changed. Do it under Account on the web.', 403);
    return { name: auth.setOwnName(u, b.name).displayName };
  }],
  ['POST', /^\/api\/tv\/avatar$/, true, (_m, b, _q, u) => auth.setAvatar(u, b.avatar, b.bg)],
  // "Unlink this TV" on the TV itself: forget it on the server too, so its token and media key stop working
  // Year in review
  ['GET', /^\/api\/tv\/year$/, true, (_m, _b, q, u) => year.review(u, q.get('year'))],
  ['POST', /^\/api\/tv\/unlink$/, false, (_m, _b, _q, _u, t) => tv.remove({ role: 'admin' }, t.id)],
  ['GET', /^\/api\/tv\/home$/, true, async (_m, _b, _q, u, t) => {
    const c = services.connected();
    // A row they hid is sent empty and isn't looked up, so it's also gone in TV apps from before they could choose
    const rows = homerows.shown(u.id);
    const on = (id) => rows.includes(id);
    const [cont, list, movies, shows, songs, trending, listening, picked] = await Promise.all([
      on('continue') ? section(() => watchsync.fresh(u).then(() => progress.continueWatching(u))) : {},
      on('list') ? section(() => synced.myList(u)) : {},
      c.radarr && on('movies') ? library.allMovies().catch(() => []) : [],
      c.sonarr && on('shows') ? library.allShows().catch(() => []) : [],
      c.navidrome && on('music') ? music.albums(0, 20, 'newest').then((d) => d.items).catch(() => []) : [],
      // Not ready yet (just after a restart)? Home doesn't wait for it: the TV asks again soon
      on('trending') ? discover.forUser(u, { wait: 1500, limit: 30 }).then((d) => d.items).catch(() => []) : [],
      c.audiobookshelf && on('listening') ? booksync.fresh(u).then(() => progress.continueListening(u)).then((d) => d.items).catch(() => []) : [],
      on('picked') ? ratings.picks(u).then((d) => d.items).catch(() => []) : [],
    ]);
    return {
      // From their star ratings (empty until they've liked something)
      picked,
      // Their rows, top to bottom (by id, src/homerows.js)
      rows,
      // People to watch together with right now
      together: (await together.list(u, false).catch(() => ({ rooms: [] }))).rooms,
      // Audiobooks they started, on the web or on a TV
      listening: listening.map((x) => tvBook(x)),
      continue: (cont.items || []).map((x) => ({ ...x, poster: x.poster || null })),
      myList: (list.items || []).slice(0, 20).map((r) => ({ id: String(r.id), type: r.type, title: r.title, year: r.year, poster: r.poster, state: r.progress.state, label: r.progress.label, pct: r.progress.pct, why: r.progress.why, from: tvFrom(r) })),
      movies: movies.filter((x) => x.hasFile && library.ratingOk(u, x.rating)).sort((a, b) => b.added - a.added).slice(0, 30).map((x) => tvShape(x, 'movie')),
      shows: shows.filter((x) => x.episodesOnDisk > 0 && library.ratingOk(u, x.rating)).sort((a, b) => b.added - a.added).slice(0, 30).map((x) => tvShape(x, 'show')),
      // Newest albums, so Home has music on it too (like Plex's Recently added in Music)
      music: songs,
      // Popular right now, whether or not it's in the library (libraryId and hasFile say)
      trending,
      // What needs an admin's attention, shown as a toast on their own TV (never on a shared one)
      alerts: u.role === 'admin' && !t.shared ? await alerts.forTv() : [],
    };
  }],
  // Music: albums from Navidrome, each song with the address to play it from
  ['GET', /^\/api\/tv\/music\/home$/, true, async () => {
    const [d, all, people] = await Promise.all([music.home(), music.albums(0, 60, 'alphabeticalByName').catch(() => ({ items: [] })), music.artists().catch(() => ({ items: [] }))]);
    return { ...d, all: all.items, artists: people.items.slice(0, 200) };
  }],
  ['GET', /^\/api\/tv\/music\/album\/([a-zA-Z0-9_-]{1,80})$/, true, async (m) => {
    const a = await music.album(m[1]);
    return { ...a, songs: a.songs.map(tvSong) };
  }],
  ['GET', /^\/api\/tv\/music\/artist\/([a-zA-Z0-9_-]{1,80})$/, true, (m) => music.artist(m[1])],
  // Everything by an artist, for Play and Shuffle on their page
  ['GET', /^\/api\/tv\/music\/artist\/([a-zA-Z0-9_-]{1,80})\/songs$/, true, async (m) => ({ songs: (await music.artistSongs(m[1])).map(tvSong) })],
  ['POST', /^\/api\/tv\/music\/played\/([a-zA-Z0-9_-]{1,80})$/, true, (m, b) => music.scrobble(m[1], b.done !== false)],
  // Audiobooks from Audiobookshelf. Their place in each book is the same one the web app uses
  ['GET', /^\/api\/tv\/books\/home$/, true, async (_m, _b, _q, u) => {
    const [d, reading] = await Promise.all([books.tvHome(), booksync.fresh(u).then(() => progress.continueListening(u))]);
    const map = library.progressMap(u);
    return { ...d, reading: reading.items.map((x) => tvBook(x)), recent: d.recent.map((x) => tvBook(x, map)) };
  }],
  ['GET', /^\/api\/tv\/books\/list$/, true, async (_m, _b, q, u) => {
    const [d] = await Promise.all([books.tvList(q), booksync.fresh(u)]);
    const map = library.progressMap(u);
    return { library: d.library, total: d.total, offset: d.offset, items: d.items.map((x) => tvBook(x, map)) };
  }],
  ['GET', /^\/api\/tv\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)$/, true, async (m, _b, _q, u) => bookFor(u, books.tvItem, m[1])],
  ['GET', /^\/api\/tv\/books\/item\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/next$/, true, (m, _b, _q, u) => nextBook(u, books.tvItem, m[1])],
  // Photos: the same timeline and albums as the web, with the picture addresses filled in
  ['GET', /^\/api\/tv\/photos\/home$/, true, async (_m, _b, _q, u) => tvPhotos(await photos.home(u))],
  ['GET', /^\/api\/tv\/photos\/timeline$/, true, async (_m, _b, q, u) => tvPhotos(await photos.timeline(u, { offset: q.get('offset'), limit: q.get('limit') || 120, month: q.get('month') || '' }))],
  ['GET', /^\/api\/tv\/photos\/album\/([0-9a-f]{8})$/, true, async (m, _b, q, u) => tvPhotos(await photos.album(u, m[1], q.get('path') || ''))],
  // The Immich library, on TVs where its owner turned it on (immichlib.guard, checked for every /api/tv/immich/ address)
  ['GET', /^\/api\/tv\/immich\/page$/, true, async (_m, _b, q) => { const d = await immichlib.page(q); immichlib.warm(d.items.map((x) => x.id)); return immichTv(d); }],
  ['GET', /^\/api\/tv\/immich\/albums$/, true, async () => ({ albums: (await immichlib.albums()).albums.filter((a) => a.count > 0).map((a) => ({ id: a.id, name: a.name, count: a.count, order: a.order, coverUrl: a.cover ? `/api/immich/thumb/${a.cover}` : null })) })],
  // People without a name are left out: there are often hundreds, and nothing to tell them apart by from the sofa
  ['GET', /^\/api\/tv\/immich\/people$/, true, async () => ({ people: (await immichlib.people()).people.filter((p) => p.name).map((p) => ({ id: p.id, name: p.name, coverUrl: `/api/immich/face/${p.id}` })) })],
  ['GET', /^\/api\/tv\/immich\/info\/([0-9a-f-]{36})$/, true, (m) => immichlib.caption(m[1])],
  ['GET', /^\/api\/tv\/library\/(all|movies|shows)$/, true, (m, _b, q, u) => (m[1] === 'all' ? library.everything(u, q) : m[1] === 'movies' ? library.movies(u, q) : library.shows(u, q))],
  ['GET', /^\/api\/tv\/categories$/, true, (_m, _b, q, u) => categories.list(u, { only: categoryKind(q) })],
  ['GET', /^\/api\/tv\/collections$/, true, (_m, _b, _q, u) => collections.list(u)],
  ['GET', /^\/api\/tv\/collection\/(\d{1,10})$/, true, (m, _b, _q, u) => collectionPage(u, m[1])],
  ['GET', /^\/api\/tv\/movie\/(\d{1,10})\/collection$/, true, async (m, _b, _q, u) => ({ collection: await collections.ofMovie(u, m[1]) })],
  ...togetherRoutes('/api/tv').map(([method, path, fn]) => [method, path, true, fn]),
  ...playlistRoutes('/api/tv').map(([method, path, fn]) => [method, path, true, fn]),
  ['GET', /^\/api\/tv\/movie\/(\d+)$/, true, async (m, _b, _q, u) => withWatchlist(u, 'movie', await library.movie(u, m[1]))],
  ['GET', /^\/api\/tv\/show\/(\d+)$/, true, async (m, _b, _q, u) => withWatchlist(u, 'show', await library.show(u, m[1]))],
  ['GET', /^\/api\/tv\/title\/(movie|show)\/(\d{1,10}|tmdb-\d{1,10})$/, true, (m, _b, _q, u) => discover.title(u, m[1], m[2])],
  ['GET', /^\/api\/tv\/person\/(\d{1,10}|tvmaze-\d{1,10})$/, true, (m, _b, _q, u) => people.person(u, m[1])],
  ['GET', /^\/api\/tv\/(movie|show)\/(\d+)\/similar$/, true, (m, _b, _q, u) => library.similar(u, m[1], m[2])],
  ['POST', /^\/api\/tv\/(movie|show)\/(\d{1,10})\/rate$/, true, (m, b, _q, u) => ratings.rate(u, m[1], m[2], b)],
  // Picture subtitles around `at` seconds (the TV gets the pictures with its media key)
  ['GET', /^\/api\/tv\/subs\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/(e\d{1,3})$/, true, async (m, _b, q, u) => {
    await library.guard(u, m[1], m[2]);
    return subs.pictures(await library.fileFor(m[1], m[2]), m[3], q.get('at'));
  }],
  ['GET', /^\/api\/tv\/(movie|show|episode)\/(\d+)\/subtitles$/, true, (m) => subtitlesOf(m[1], m[2])],
  // Who's in it. Apart from the page itself, which doesn't wait for it
  ['GET', /^\/api\/tv\/(show|episode)\/(\d{1,10})\/cast$/, true, (m, _b, _q, u) => (m[1] === 'show' ? credits.forShow(u, m[2]) : credits.forEpisode(u, m[2]))],
  ['GET', /^\/api\/tv\/episode\/(\d+)$/, true, (m, _b, _q, u) => library.episodePage(u, m[1])],
  ['GET', /^\/api\/tv\/(movie|show)\/(\d{1,10})\/extras$/, true, (m, _b, _q, u) => extrasOf(u, m[1], m[2])],
  ['GET', /^\/api\/tv\/show\/(\d{1,10})\/theme$/, true, (m, _b, _q, u) => themeOf(u, m[1])],
  ['GET', /^\/api\/tv\/trailer\/(movie|show)\/(\d{1,10})$/, true, (m, _b, q) => trailers.find(m[1], m[2], q.get('tmdb'))],
  ['GET', /^\/api\/tv\/extra\/([ms]\d{1,10}-[0-9a-f]{12})$/, true, (m, _b, _q, u) => extraInfo(u, m[1])],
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
  ['POST', /^\/api\/tv\/downloads\/item$/, true, async (_m, b, _q, u, t) => {
    adminTv(u, t);
    const [client, ...rest] = String(b.id || '').split(':');
    const r = await downloads.act({ client, id: rest.join(':'), act: b.act });
    return { ...r, ...(await tvDownloads()) };
  }],
  // Find releases, for an admin on their own TV: search the indexers through Radarr/Sonarr and grab one, like the web
  ['POST', /^\/api\/tv\/releases\/search$/, true, (_m, b, q, u, t) => { releaseTv(u, t); return releases.forTv(releases.start(b), q); }],
  ['GET', /^\/api\/tv\/releases\/job\/([\w-]{1,20})$/, true, (m, _b, q, u, t) => { releaseTv(u, t); return releases.forTv(releases.get(m[1]), q); }],
  ['POST', /^\/api\/tv\/releases\/grab$/, true, (_m, b, _q, u, t) => { releaseTv(u, t); return releases.grab(b); }],
  // Admins on their own TV can add a title without searching, then pick a release for it straight away
  ['POST', /^\/api\/tv\/list\/pick$/, true, async (_m, b, _q, u, t) => {
    releaseTv(u, t);
    const r = await requests.create(u, { ...b, search: false });
    const lib = r.request && r.request.libraryId;
    if (!lib && r.request && r.request.status === 'pending') throw new UpstreamError('It\'s waiting for approval. Approve it in Requests on the web first.', 409);
    if (!lib) throw new UpstreamError(r.request && r.request.error ? r.request.error : 'It couldn\'t be added', 502);
    library.clearCaches(); // so the TV can open it straight away
    return { ...r, kind: r.request.type, id: lib };
  }],
  ['GET', /^\/api\/tv\/search$/, true, async (_m, _b, q, u) => {
    // One search for everything, like the web: titles to watch or add, music (Navidrome) and audiobooks (Audiobookshelf)
    const wanted = String(q.get('term') || '').trim();
    const [r, cats, mu, bk] = await Promise.all([
      searchFor(u, q),
      categories.find(u, wanted).catch(() => []),
      services.connected().navidrome && wanted.length >= 2 ? tvMusicSearch(wanted).catch(() => null) : null,
      books.connected() && wanted.length >= 2 ? books.tvSearch(wanted).catch(() => null) : null,
    ]);
    const map = bk ? library.progressMap(u) : null;
    return { ...r, categories: cats, ...(mu ? { music: mu } : {}), ...(bk ? { books: bk.map((x) => tvBook(x, map)) } : {}) };
  }],
  ['POST', /^\/api\/tv\/progress$/, true, (_m, b, _q, u, t) => progress.save(u, b, t.name)],
  ['POST', /^\/api\/tv\/progress\/mark$/, true, (_m, b, _q, u) => progress.mark(u, b)],
  // How the TV should play something: the file as it is, or converted HLS. URLs are relative; the TV adds its media key.
  // A YouTube trailer on a TV that can't play YouTube (Roku): the server fetches it once, then the TV plays the file.
  // The TV asks until it's ready ({state: fetching|ready|failed, why}).
  ['GET', /^\/api\/tv\/trailer\/fetch\/([\w-]{6,20})$/, true, (m) => ytfetch.status(m[1])],
  // A title in Radarr/Sonarr with no trailer file yet: Trailarr gets it and saves it next to the title, then the TV plays
  // it as an extra. Same answers as above, plus extra (the trailer's id) once it's there.
  ['GET', /^\/api\/tv\/trailer\/get\/(movie|show)\/(\d{1,10})$/, true, (m, _b, q, u) => trailarrTrailer(u, m[1], m[2], q.get('yt'))],
  ['GET', /^\/api\/tv\/play\/yt\/([\w-]{6,20})$/, true, (m, _b, _q, u) => {
    const st = ytfetch.status(m[1], { start: false });
    if (st.state !== 'ready') throw new UpstreamError(st.why || 'The trailer isn\'t on the server yet', 409);
    return { mode: 'direct', url: `/api/stream/yt/${m[1]}`, streamFormat: 'mp4', resume: 0, duration: 0, why: [], title: 'Trailer', next: null, markers: null, prefs: auth.playPrefsOf(u.id), subtitles: [], previews: null, audioTracks: [] };
  }],
  ['GET', /^\/api\/tv\/markers\/(movie|episode)\/(\d{1,10})$/, true, (m, _b, _q, u) => markersLater(u, m[1], m[2])],
  ['GET', /^\/api\/tv\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})$/, true, (m, _b, q, u) => tvPlay(m, q, u)],
  // Home: a trailer to play behind the page while a poster stays highlighted. Only one already on the server
  // (a trailer file, or a YouTube one fetched before), so moving along a row never starts downloads.
  ['GET', /^\/api\/tv\/preview\/(movie|show)\/(\d{1,10})$/, true, (m, _b, q, u) => homePreview(m[1], m[2], q, u)],
];

/** What plays next gets its fast-forward previews made now, so they're there from its first second */
async function nextPreviews(kind, next) {
  if (!next) return;
  try { await bif.start(await library.fileFor(next.kind || kind, next.id), { later: true }); } catch { /* no file, or ffmpeg can't read it (bif.js logs that) */ }
}

/** What a TV's player can pick from: 0 is as good as this TV gets it, then every quality below that */
function tvQualities(plain, v, caps, conv) {
  if (!v || !conv.enabled) return [];
  const top = plain.mode === 'direct' ? v.height : plain.height;
  const lower = transcode.HEIGHTS.filter((x) => x <= conv.maxHeight && x <= caps.maxHeight && x < top - 8);
  return lower.length ? [{ height: 0, label: plain.mode === 'direct' ? 'Original' : `Best (${top}p)` }, ...lower.map((x) => ({ height: x, label: `${x}p · ${transcode.MBPS[x]} Mbps` }))] : [];
}

/** 1920×800 is what people call 1080p */
const sizeName = (v) => (v.width >= 3200 || v.height >= 1700 ? '4K' : v.width >= 1800 || v.height >= 1000 ? '1080p' : v.width >= 1200 || v.height >= 700 ? '720p' : `${v.height}p`);

/** How a TV plays a movie, episode or extra (m[1] kind, m[2] id): the file as it is, or converted HLS.
 *  q: height = a lower quality they picked, audio = the track they picked, alang = the language they picked in the episode
 *  before this one, tracks=1 = the TV can switch audio tracks itself */
async function tvPlay(m, q, u) {
    await library.guard(u, m[1], m[2]);
  const file = await library.fileFor(m[1], m[2]);
  const tl = await transcode.tools();
  const caps = tvCaps(q);
  let info = m[1] === 'movie' ? await library.movie(u, m[2]) : m[1] === 'extra' ? await extraInfo(u, m[2]) : await library.episode(u, m[2]);
  if (m[1] !== 'extra') info = await fromList(u, q, m[1], info);
  const resume = info.progress && !info.progress.done && info.progress.pos > 30 ? Math.floor(info.progress.pos) : 0;
  const title = m[1] === 'movie' ? info.title : m[1] === 'extra' ? `${info.parent.title} · ${info.label} · ${info.title}` : `${info.show} · S${info.season} · E${info.number} · ${info.title}`;
  const ext = file.ext.replace('.', '');
  const fmt = ext === 'mkv' ? 'mkv' : 'mp4';
  if (!tl.ffmpeg) return { mode: 'direct', url: `/api/stream/${m[1]}/${m[2]}`, streamFormat: fmt, resume, duration: 0, why: [], title, next: info.next || null, markers: null, prefs: auth.playPrefsOf(u.id) };
  const p = await transcode.probe(file);
  const conv = transcode.settings();
  const def = p.audio.find((a) => a.default) || p.audio[0];
  let audio = p.audio.some((a) => String(a.n) === q.get('audio')) ? Number(q.get('audio')) : null;
  if (audio == null && q.get('alang') && (caps.tracks || conv.enabled)) {
    const same = def && def.language === q.get('alang') ? def : p.audio.find((a) => a.language === q.get('alang'));
    if (same) audio = same.n;
  }
  const plain = transcode.decide(p, caps, { audio });
  const wanted = conv.enabled && transcode.HEIGHTS.includes(Number(q.get('height'))) ? Math.min(Number(q.get('height')), caps.maxHeight) : 0;
  let d = wanted ? transcode.decide(p, caps, { audio, height: wanted }) : plain;
  // No room to convert it now, and it plays fine as it is: rather that than an error
  const busy = plain.mode === 'direct' && d.mode === 'full' && q.get('force') !== '1' && transcode.activeSessions().filter((x) => x.userId !== u.id).length >= conv.maxSessions;
  if (busy) d = plain;
  // The TV tried the file as it is and couldn't play it: convert, whatever the decision said
  if (q.get('force') === '1' && d.mode === 'direct') d = { ...d, mode: 'full', why: ['This TV couldn\'t play the file as it is'], height: Math.min(wanted || caps.maxHeight, conv.maxHeight, (p.video && p.video.height) || 1080) };
  if (d.mode === 'none') throw new UpstreamError(d.why.join('. '), 422);
  const forced = q.get('force') === '1' && plain.mode === 'direct';
  const qualities = tvQualities(forced ? { mode: 'full', height: Math.min(caps.maxHeight, conv.maxHeight, p.video.height) } : plain, p.video, caps, conv);
  // Captions follow the TV's own caption setting; previews show while fast-forwarding (made in the background the first time)
  const all = await subs.tracks(file, p);
  const subtitles = all.filter((t) => !t.picture).map((t) => ({ url: `/api/play/${m[1]}/${m[2]}/subs/${t.id}.vtt`, language: t.language, label: t.label, forced: t.forced }));
  // Picture ones are drawn by the app, and listed apart because older TV apps would take them for text
  const pictures = all.filter((t) => t.picture).map((t) => ({ url: `/api/tv/subs/${m[1]}/${m[2]}/${t.id}`, base: `/api/play/${m[1]}/${m[2]}/subs/${t.id}/`, language: t.language, label: t.label, forced: t.forced }));
  const previews = bif.ready(file) ? `/api/play/${m[1]}/${m[2]}/bif` : null;
  nextPreviews(m[1], info.next);
  const base = { markers: markersFor(m[1], m[2], file), prefs: auth.playPrefsOf(u.id), duration: p.duration, resume, why: d.why, audio: d.audio, title, audioTracks: p.audio.map((a) => ({ n: a.n, label: transcode.audioLabel(a), language: a.language, default: a.default })), next: info.next || null, from: info.from || null, subtitles, pictures, previews,
    qualities, quality: qualities.some((x) => x.height === wanted) && !busy ? wanted : 0, busy };
  // audioSwitch: the TV has to switch to track `audio` itself once it plays
  if (d.mode === 'direct') return { ...base, now: `${sizeName(p.video)} ${transcode.nice(p.video.codec)}, played as it is`, audioSwitch: caps.tracks && audio != null, mode: 'direct', url: `/api/stream/${m[1]}/${m[2]}`, streamFormat: fmt };
  if (!transcode.settings().enabled) throw new UpstreamError('This file needs converting for the TV, and converting is turned off in Settings → Video playback', 409);
  const qs = new URLSearchParams({ audio: String(d.audio), height: String(d.height || 1080) });
  return { ...base, now: `Your server converts it to ${d.height}p`, mode: 'hls', height: d.height, url: `/api/play/${m[1]}/${m[2]}/hls/index.m3u8?${qs}`, streamFormat: 'hls' };
}

async function homePreview(kind, id, q, u) {
  const none = { none: true };
  if (!auth.playPrefsOf(u.id).previews) return none;
  const x = (kind === 'movie' ? await library.allMovies() : await library.allShows()).find((y) => y.id === Number(id));
  if (!x || !library.ratingOk(u, x.rating)) return none;
  const t = (await extras.list(kind, id).catch(() => [])).find((e) => e.type === 'trailer' && e.season == null);
  if (t) {
    const plan = await tvPlay([null, 'extra', t.id], q, u).catch(() => null);
    return plan && (plan.mode === 'direct' || plan.mode === 'hls') ? { url: plan.url, streamFormat: plan.streamFormat } : none;
  }
  let kept = false;
  try { kept = !!x.trailer && ytfetch.enabled() && ytfetch.status(x.trailer, { start: false }).state === 'ready'; } catch { /* not a YouTube id */ }
  if (kept) return { url: `/api/stream/yt/${x.trailer}`, streamFormat: 'mp4' };
  return none;
}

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
    const tracks = (await subs.tracks(file)).map((t) => ({ language: t.language, label: t.label, forced: !!t.forced, sdh: !!t.sdh, picture: !!t.picture }));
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
/* ---------- Trailers and extras ---------- */

async function extrasOf(u, kind, id) {
  const list = kind === 'movie' ? await library.allMovies() : await library.allShows();
  const x = list.find((y) => y.id === Number(id));
  if (!x) throw new UpstreamError(`That ${kind} isn't in ${kind === 'movie' ? 'Radarr' : 'Sonarr'}`, 404);
  if (!library.ratingOk(u, x.rating)) throw new UpstreamError('That one isn\'t available on this profile', 403);
  const items = (await extras.list(kind, id)).map(extras.shape);
  // No trailer from Radarr (or a show): look one up, but don't hold the page up for long
  let youtube = x.trailer || null;
  const extId = kind === 'movie' ? x.tmdbId : x.tvdbId;
  if (!youtube && extId) youtube = (await Promise.race([trailers.find(kind, extId, x.tmdbId).catch(() => ({})), new Promise((r) => { setTimeout(() => r({}), 4000).unref?.(); })])).youtube || null;
  // previews: this person's "play trailers behind the page" choice, so a TV needn't ask separately. Only movies do that
  // later: a show's trailer is still being looked up; the page asks /api/trailer/show for it
  return { items, youtube, later: !youtube && kind === 'show' && !!extId, extId, thumbs: true, previews: kind === 'movie' && auth.playPrefsOf(u.id).previews, trailarr: !!catalog.svc('trailarr') };
}

async function showOn(u, id) {
  const x = (await library.allShows()).find((y) => y.id === Number(id));
  if (!x) throw new UpstreamError('That show isn\'t in Sonarr', 404);
  if (!library.ratingOk(u, x.rating)) throw new UpstreamError('That one isn\'t available on this profile', 403);
  return x;
}
async function themeOf(u, id) {
  const x = await showOn(u, id);
  if (!auth.playPrefsOf(u.id).themeMusic) return { url: null };
  return themes.forShow({ id: x.id, title: x.title, year: x.year, ids: { tvdb: x.tvdbId, tmdb: x.tmdbId, imdb: x.imdbId } });
}

/** Trailarr gets a title's trailer. For a show SignalBox says which video, so the TV and the web have the same one. */
async function askTrailarr(kind, id, yt) {
  const x = (kind === 'movie' ? await library.allMovies() : await library.allShows()).find((y) => y.id === Number(id));
  const extId = x && (kind === 'movie' ? x.tmdbId : x.tvdbId);
  // A movie Radarr has a trailer for needs no looking up, unless an admin chose something (x.trailer is that choice then)
  const d = !extId ? {} : kind === 'movie' && x.trailer ? { youtube: x.trailer } : await trailers.find(kind, extId, x.tmdbId);
  if (d.none) throw new UpstreamError(d.why, 409);
  yt = (kind === 'movie' && !trailerpicks.pickOf('movie', extId) && yt) || d.youtube || yt;
  return trailarr.getTrailer(kind, id, yt);
}

const asked = new Map(); // "movie:12" → when we asked Trailarr for it

/** {state: ready, extra} when a trailer file is next to the title; otherwise asks Trailarr once and answers fetching,
 *  or failed (with Trailarr's own reason when it has one) if nothing turns up in 10 minutes. */
async function trailarrTrailer(u, kind, id, yt) {
  const x = (kind === 'movie' ? await library.allMovies() : await library.allShows()).find((y) => y.id === Number(id));
  if (!x) throw new UpstreamError(`That ${kind} isn't in ${kind === 'movie' ? 'Radarr' : 'Sonarr'}`, 404);
  if (!library.ratingOk(u, x.rating)) throw new UpstreamError('That one isn\'t available on this profile', 403);
  extras.forget(kind, id);
  const t = (await extras.list(kind, id)).find((x) => x.type === 'trailer' && x.season == null);
  const key = `${kind}:${Number(id)}`;
  if (t) { asked.delete(key); return { state: 'ready', extra: t.id }; }
  if (!catalog.svc('trailarr')) return { state: 'failed', why: 'Trailarr isn\'t connected to SignalBox' };
  const at = asked.get(key);
  if (at && at > Date.now() - 10 * 60000) return { state: 'fetching' };
  if (at) {
    asked.delete(key);
    return { state: 'failed', why: (await trailarr.whyFailed(kind, id).catch(() => '')) || 'Trailarr couldn\'t get the trailer' };
  }
  try {
    await askTrailarr(kind, id, yt);
  } catch (err) {
    return { state: 'failed', why: err.message };
  }
  asked.set(key, Date.now());
  if (asked.size > 200) asked.delete(asked.keys().next().value);
  return { state: 'fetching' };
}

async function extraInfo(u, token) {
  await library.guard(u, 'extra', token);
  const x = await extras.find(token);
  const list = x.parent.kind === 'movie' ? await library.allMovies() : await library.allShows();
  const p = list.find((y) => y.id === x.parent.id) || {};
  return { ...extras.shape(x), parent: { kind: x.parent.kind, id: x.parent.id, title: p.title || '' }, poster: p.poster || null, fanart: p.fanart || null, progress: null, next: null };
}

/** A song with the address a TV plays it from (converted to MP3 when TVs can't play the file) */
const tvSong = (x) => ({ ...x, stream: `/api/music/stream/${encodeURIComponent(x.id)}${TV_AUDIO[x.suffix] ? '' : '?f=mp3'}`, format: TV_AUDIO[x.suffix] || 'mp3' });

/** Music for a TV search: the artists that match, then albums: the best two artists' own, and those whose title matches. */
async function tvMusicSearch(term) {
  const r = await music.search(term);
  const seen = new Set();
  const albums = [];
  const take = (a) => { if (!seen.has(a.id) && albums.length < 24) { seen.add(a.id); albums.push(a); } };
  const byArtist = await Promise.all(r.artists.slice(0, 2).map((a) => music.artist(a.id).then((x) => x.albums).catch(() => [])));
  byArtist.flat().forEach(take);
  r.albums.forEach(take);
  return { artists: r.artists, albums };
}

/* ---------- Kids' limits on lists that come from elsewhere ---------- */

/** Drops what a profile with a rating limit may not see (items carry a Library link like "#/movie/12"). */
async function keepAllowed(u, items) {
  if (library.limitAge(u) == null) return items;
  const ok = await Promise.all(items.map((x) => library.linkOk(u, x.link)));
  return items.filter((_x, i) => ok[i]);
}

/** Search for something to add: a limited profile only sees titles rated within its limit. */
const categoryKind = (q) => (['movies', 'shows'].includes(q.get('tab')) ? q.get('tab') : '');

async function searchFor(u, q) {
  const conn = services.connected();
  const r = await arr.search(q.get('term'), q.get('type'), conn);
  // What's really in the library wins over what the lookup says (and library titles it missed are added)
  r.results = await library.withLibrary(String(q.get('term') || '').trim(), q.get('type'), r.results, conn).catch(() => r.results);
  if (library.limitAge(u) == null) return r;
  return { ...r, results: r.results.filter((x) => library.ratingOk(u, x.rating)) };
}

/* ---------- Intros and credits (Skip intro, Skip credits, Up next at the credits) ---------- */

/** What's known about a file's intro and credits. Not looked at yet: null, and its season (or the movie) goes first in line.
 *  old: from before SignalBox got better at it, and being looked at again. */
function markersFor(kind, id, file) {
  if (!transcode.settings().markers || kind === 'extra') return null;
  const got = markers.forPlayer(file);
  if (got && (kind === 'movie' || markers.known(file))) return got;
  if (kind === 'movie') markers.soon(`movie:${id}`, () => markers.movie(file));
  else {
    markers.soon(`episode:${id}`, async () => {
      const s = await library.seasonOf(id);
      if (s) await markers.season(await library.seasonFiles(s.seriesId, s.season), file.path);
    });
  }
  return got && { ...got, old: true };
}

/** For a player that started before the credits were found: it asks again now and then while it plays. */
async function markersLater(u, kind, id) {
  await library.guard(u, kind, id);
  const on = transcode.settings().markers && !!(await transcode.tools()).ffmpeg;
  return { on, markers: on ? markersFor(kind, id, await library.fileFor(kind, id)) : null };
}

let markersTimer = null;
async function markersAhead() {
  clearTimeout(markersTimer);
  markersTimer = setTimeout(markersAhead, 6 * 3600 * 1000);
  markersTimer.unref?.();
  if (!transcode.settings().markers) return markers.stopAhead();
  if (markers.status().on) return;
  if (!(await transcode.tools()).ffmpeg) return;
  let src;
  try { src = await library.everySeasonAndMovie(); } catch { return; }
  markers.ahead({
    total: src.total,
    async next() {
      const j = await src.next();
      if (!j) return null;
      if (j.kind === 'movie') {
        return { key: `movie:${j.id}`, ahead: true, run: async () => markers.movie(await library.fileFor('movie', j.id)) };
      }
      return { key: `season:${j.seriesId}:${j.season}`, ahead: true, run: async () => markers.season(await library.seasonFiles(j.seriesId, j.season)) };
    },
  });
}
export function startMarkersAhead(delay = 240000) {
  clearTimeout(markersTimer);
  markersTimer = setTimeout(markersAhead, delay);
  markersTimer.unref?.();
}

export function startPreviewsAhead(delay = 180000) {
  clearTimeout(aheadTimer);
  aheadTimer = setTimeout(previewsAhead, delay);
  aheadTimer.unref?.();
}

/** Everything the TV gets: TMDB pictures at the size a TV tile needs (w342 instead of w500, so rows fill
 *  in faster), and no characters the TV's fonts lack (an arrow shows as an empty box on a Roku). */
// What a TV's own player plays as it is (and the Roku's name for it); anything else Navidrome converts to MP3 on the way
const TV_AUDIO = { mp3: 'mp3', m4a: 'mp4', flac: 'flac' };

/** A book's tile on a TV. `map` is the person's progress; without it the book brings its own percentage. */
/** One book, and where this person is in it right now, also when they last listened in Audiobookshelf. */
async function bookFor(u, get, id) {
  const [b] = await Promise.all([get(id), booksync.fresh(u, { within: 3000, wait: 2000 })]);
  return { ...b, progress: library.progressOf(library.progressMap(u), `book:${id}`) };
}
async function nextBook(u, get, id) {
  if (!auth.playPrefsOf(u.id).nextBook) return { next: null };
  const map = library.progressMap(u);
  const next = await books.nextOf(id, (x) => !!(map[`book:${x}`] || {}).done);
  return { next: next ? await bookFor(u, get, next) : null };
}
/** For Settings → People: books next to Plex and Jellyfin. */
function withBooks(watch) {
  const b = booksync.options();
  return { ...watch, audiobookshelf: b.on, people: watch.people.map((p) => ({ ...p, audiobookshelf: b.links[p.id], now: [...p.now, ...booksync.status(p.id)] })) };
}

function tvBook(x, map) {
  const p = map ? library.progressOf(map, `book:${x.id}`) : null;
  return { id: x.id, title: x.title, author: x.author, cover: x.cover, durationSec: x.durationSec || 0, pct: p ? (p.done ? 0 : p.pct) : x.pct || 0, done: !!(p && p.done), left: x.left || null };
}

/** Photo lists for TVs: each picture with its grid and full-screen addresses */
function tvPhotos(d) {
  const pic = (x) => ({ ...x, thumb: `/api/photos/thumb/${x.id}`, full: `/api/photos/thumb/${x.id}?size=l`, file: x.v ? `/api/photos/file/${x.id}` : null });
  const cover = (id) => (id ? `/api/photos/thumb/${id}` : null);
  return {
    ...d,
    ...(d.items ? { items: d.items.map(pic) } : {}),
    ...(d.albums ? { albums: d.albums.map((a) => ({ ...a, coverUrl: cover(a.cover) })) } : {}),
    ...(d.dirs ? { dirs: d.dirs.map((a) => ({ ...a, coverUrl: cover(a.cover) })) } : {}),
  };
}

/** Immich photos for TVs. `wall`: t is the clock where the photo was taken, so it's shown as it is, not in the TV's time zone */
const immichTv = (d) => ({ ...d, items: d.items.map((x) => ({ id: x.id, v: x.v, t: x.t, dur: x.dur, name: '', wall: true, thumb: `/api/immich/thumb/${x.id}`, full: `/api/immich/thumb/${x.id}?size=l`, file: x.v ? `/api/immich/video/${x.id}` : null, info: `/api/tv/immich/info/${x.id}` })) });

export function forTv(v) {
  if (typeof v === 'string') return v.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)w500\//, '$1w342/').replace(/→/g, '>').replace(/✓/g, '');
  if (Array.isArray(v)) return v.map(forTv);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, forTv(x)]));
  return v;
}

function releaseTv(u, t) {
  if (!u || u.role !== 'admin') throw new UpstreamError('Finding releases is only for admins', 403);
  // A Shared TV is fine when the admin's profile has a PIN: the TV only acts as them after the PIN was typed
  if (t.shared && !sharedOk(u)) throw new UpstreamError('On a Shared TV, finding releases needs a PIN on your profile. Set one under Account > Profile PIN on the web, or allow it without a PIN under Settings > TVs.', 403);
  return u;
}
const releasesNoPin = () => store.get().requestSettings.tvReleasesNoPin === true;
const sharedOk = (u) => !!u.hasPin || releasesNoPin();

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
    id: `${x.client}:${String(x.id).slice(0, 80)}`, title: String(x.name || '').slice(0, 160), state: st(x), label: label(x), pct: Math.max(0, Math.min(100, Number(x.percent) || 0)),
    client: x.client, speedBps: x.speedBps || 0, leftBytes: x.leftBytes || 0, secondsLeft: x.secondsLeft ?? null,
    can: x.can || [], by: x.by || '',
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
  return { client: 'roku', hevc: on('hevc'), hevc10: on('hevc10'), vp9: on('vp9'), av1: on('av1'), ac3: on('ac3'), eac3: on('eac3'), dts: on('dts'), tracks: on('tracks'), maxHeight: Number(q.get('maxHeight')) || 1080 };
}

async function pipeImage(res, upstream, keep = 86400) {
  const type = upstream.headers.get('content-type') || '';
  if (!upstream.ok || !type.startsWith('image/') || type.includes('svg')) {
    res.writeHead(404, headers({ 'Cache-Control': 'no-store' }));
    return res.end();
  }
  res.writeHead(200, headers({ 'Content-Type': type, 'Cache-Control': `private, max-age=${keep}` }));
  pump(Readable.fromWeb(upstream.body), res);
}

/** A backup is in place: say so, then start over with it */
function restored(res, answer) {
  res.once('close', () => {
    transcode.killAll();
    picsubs.stopAll();
    setTimeout(backup.startOver, 400);
  });
  send(res, 200, answer, { 'Set-Cookie': auth.cookie('', isHttps(res.req)), Connection: 'close' });
}

async function api(req, res, url) {
  if (backup.restarting()) return send(res, 503, { error: 'SignalBox is starting again with the restored backup' });
  const p = url.pathname;

  // Signed out
  if (p === '/api/state' && req.method === 'GET') {
    return send(res, 200, { setup: auth.needsSetup(), user: auth.who(req), version: VERSION });
  }
  // A zip shared from a phone, with a key that's good for nothing else (zipimport.js). The answer is a sentence to show.
  if (p.startsWith('/api/import')) {
    const say = (status, text) => { res.writeHead(status, headers({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })); res.end(text); };
    // What goes wrong most when somebody makes the Shortcut
    if (p !== '/api/import') return say(404, 'The address is wrong: there\'s something after /api/import. In the Shortcut, take Shortcut Input out of the address. It belongs under Request Body, as the File.');
    if (req.method !== 'POST') return say(405, 'In the Shortcut, open the options of Get Contents of URL and set Method to POST.');
    try { const z = await zipimport.receive(req, url.searchParams.get('name')); return say(200, `${z.name} is in SignalBox. Open the GitHub card to see what changes.`); } catch (err) { if (!(err instanceof UpstreamError)) throw err; return say(err.status || 400, err.message); }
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
  if (p === '/api/tv/pair/start' && req.method === 'POST') return send(res, 200, { ...tv.startPair(tv.tvBody(await readJson(req))), ...(tv.demoUser() ? { demo: true } : {}) });
  if (p === '/api/tv/pair/demo' && req.method === 'POST') return send(res, 200, tv.linkDemo(tv.tvBody(await readJson(req))));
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

  // A QR code for a YouTube trailer, for TVs that can't play YouTube themselves (Roku): scan it to watch on a phone.
  // It only ever holds a YouTube link, so it needs no sign-in (a Roku Poster can't send one).
  if (p === '/api/tv/trailer/qr.png' && req.method === 'GET') {
    const v = url.searchParams.get('v') || '';
    if (!/^[\w-]{6,20}$/.test(v)) return send(res, 400, { error: 'Bad video' });
    const img = qrPng(`https://www.youtube.com/watch?v=${v}`, { scale: Math.max(2, Math.min(16, Number(url.searchParams.get('scale')) || 8)) });
    res.writeHead(200, headers({ 'Content-Type': 'image/png', 'Content-Length': String(img.length), 'Cache-Control': 'public, max-age=86400' }));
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
      if (p.startsWith('/api/tv/immich/')) immichlib.guard(t.user);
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
  // A new server can start from a backup of the old one, with the same setup code
  if (p === '/api/setup/restore/check' && req.method === 'POST') return send(res, 200, await backup.lookFirst(await readJson(req, backup.MAX_REQUEST), clientIp(req), VERSION));
  if (p === '/api/setup/restore' && req.method === 'POST') return restored(res, await backup.restoreFirst(await readJson(req, backup.MAX_REQUEST), clientIp(req), VERSION));
  if (p === '/api/login' && req.method === 'POST') {
    const b = await readJson(req);
    const { token, ...r } = await auth.signIn(b, clientIp(req));
    return send(res, 200, r, { 'Set-Cookie': auth.cookie(token, isHttps(req)) });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    const u = auth.who(req);
    if (u) auth.signOut(u.sessionHash);
    return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookie('', isHttps(req)) });
  }

  // Signed in from here on (a TV's media key also works, for pictures and video only)
  let user = auth.who(req);
  if (!user && req.method === 'GET' && /^\/api\/(stream\/|img\/|tv\/glass\.png$|music\/(stream|cover)\/|photos\/(thumb|file)\/|immich\/(thumb|face|video)\/|play\/(movie|episode|extra)\/[\w-]+\/(hls\/|subs\/|bif$|thumb$))/.test(p)) {
    const t = tv.fromMediaKey(url);
    if (t) user = t.user;
    // A Chromecast or Apple TV playing something cast from a phone: only that item's media, from any page
    const c = !t && /^\/api\/(?:stream|play)\/(movie|episode|extra)\/([\w-]+)/.exec(p);
    if (c) {
      user = cast.fromKey(url, c[1], c[2]);
      if (user) res.setHeader('Access-Control-Allow-Origin', '*');
    }
  }
  if (!user) return send(res, 401, { error: 'Please sign in' });

  // The blurred bit of a backdrop behind the Roku menu
  if (p === '/api/tv/glass.png' && req.method === 'GET') {
    const img = await glass.menuStrip(url.searchParams.get('src'), url.searchParams.get('w'));
    res.writeHead(200, headers({ 'Content-Type': 'image/png', 'Content-Length': String(img.length), 'Cache-Control': 'private, max-age=604800' }));
    return res.end(img);
  }

  // Media: video files straight from disk, book audio through Audiobookshelf
  // Music: the audio and the pictures, through SignalBox
  const mus = /^\/api\/music\/stream\/([a-zA-Z0-9_-]{1,80})$/.exec(p);
  if (mus && (req.method === 'GET' || req.method === 'HEAD')) return music.stream(req, res, mus[1], url.searchParams.get('f'));
  const mcov = /^\/api\/music\/cover\/([a-zA-Z0-9_-]{1,80})$/.exec(p);
  if (mcov && req.method === 'GET') {
    const im = await music.coverArt(mcov[1], url.searchParams.get('size'));
    res.writeHead(200, headers({ 'Content-Type': im.type, 'Content-Length': String(im.body.length), 'Cache-Control': 'private, max-age=86400' }));
    return res.end(im.body);
  }
  // Photos: a shrunk copy for the grid and the viewer, or the original
  const pth = /^\/api\/photos\/(thumb|file)\/([0-9a-f]{16})$/.exec(p);
  if (pth && (req.method === 'GET' || req.method === 'HEAD')) {
    if (pth[1] === 'thumb') {
      const out = await photos.thumb(user, pth[2], url.searchParams.get('size') === 'l' ? 'l' : 's');
      const st = await stat(out);
      return streamFile(req, res, { path: out, size: st.size, ext: '.jpg' }, { cache: 'private, max-age=604800' });
    }
    const f = await photos.fileFor(user, pth[2]);
    const st = await stat(f.path);
    const dl = url.searchParams.get('dl') === '1';
    return streamFile(req, res, { path: f.path, size: st.size, ext: f.ext }, { download: dl ? f.item.name : null });
  }
  // The Immich library: only the person it belongs to gets past here
  if (p.startsWith('/api/immich/')) {
    immichlib.guard(user);
    const im = /^\/api\/immich\/(thumb|face|video|file)\/([0-9a-f-]{36})$/.exec(p);
    if (im && (req.method === 'GET' || req.method === 'HEAD')) {
      if (im[1] === 'thumb' && url.searchParams.get('size') === 'l') return pipeImage(res, await immichlib.thumb(im[2], true, res));
      if (im[1] === 'thumb') {
        const pic = await immichlib.smallThumb(im[2]);
        if (!pic) { res.writeHead(404, headers({ 'Cache-Control': 'no-store' })); return res.end(); }
        res.writeHead(200, headers({ 'Content-Type': pic.type, 'Content-Length': String(pic.body.length), 'Cache-Control': 'private, max-age=86400' }));
        return res.end(pic.body);
      }
      if (im[1] === 'face') return pipeImage(res, await immichlib.face(im[2], res));
      return im[1] === 'video' ? immichlib.video(req, res, im[2]) : immichlib.original(req, res, im[2]);
    }
    const z = /^\/api\/immich\/zip\/([0-9a-f]{32})$/.exec(p);
    if (z && req.method === 'GET') return immichlib.zip(req, res, user, z[1]);
    const part = /^\/api\/immich\/upload\/([0-9a-f]{32})$/.exec(p);
    if (part && req.method === 'POST') return send(res, 200, await immichlib.uploadPart(req, user, part[1], Number(url.searchParams.get('at') || 0)));
  }
  // A finished download (the file as it is, or the copy made for phones)
  const off = /^\/api\/offline\/(movie|episode)\/(\d{1,10})\/file$/.exec(p);
  if (off && (req.method === 'GET' || req.method === 'HEAD')) {
    await library.guard(user, off[1], off[2]);
    const f = await offline.fileToSend(await offline.fileOf(off[1], off[2], library.fileFor), { height: url.searchParams.get('height'), audio: url.searchParams.get('audio'), v: url.searchParams.get('v') });
    return streamFile(req, res, f, { part: url.searchParams.get('part') });
  }
  const ytv = /^\/api\/stream\/yt\/([\w-]{6,20})$/.exec(p);
  if (ytv && (req.method === 'GET' || req.method === 'HEAD')) return streamFile(req, res, ytfetch.file(ytv[1]), { cache: 'private, max-age=86400' });
  const thm = /^\/api\/stream\/theme\/(\d{1,10})\/([0-9a-f]{20})$/.exec(p);
  if (thm && (req.method === 'GET' || req.method === 'HEAD')) { await showOn(user, thm[1]); return streamFile(req, res, themes.file(thm[2]), { cache: 'private, max-age=86400' }); }
  const vid = /^\/api\/stream\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})$/.exec(p);
  if (vid && (req.method === 'GET' || req.method === 'HEAD')) { await library.guard(user, vid[1], vid[2]); return streamFile(req, res, await library.fileFor(vid[1], vid[2])); }
  const hls = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/hls\/(master\.m3u8|index\.m3u8|(\d{1,6})\.ts)$/.exec(p);
  if (hls && req.method === 'GET') {
    const q = url.searchParams;
    await library.guard(user, hls[1], hls[2]);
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
  const th = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/thumb$/.exec(p);
  if (th && req.method === 'GET') {
    await library.guard(user, th[1], th[2]);
    const t = Math.max(0, Math.min(172800, Math.round((Number(url.searchParams.get('t')) || 0) / 10) * 10));
    const file = await library.fileFor(th[1], th[2]);
    // A trailer's picture is asked for a little way in; a clip shorter than that uses its first frame
    const wait = th[1] === 'extra'; // a movie can have a whole row of extras, all asked for at once
    const img = await transcode.thumbnail(file, t, { wait }).catch((err) => { if (wait && t > 0) return transcode.thumbnail(file, 0, { wait }); throw err; });
    res.writeHead(200, headers({ 'Content-Type': 'image/jpeg', 'Content-Length': String(img.length), 'Cache-Control': 'private, max-age=86400' }));
    return res.end(img);
  }
  // Picture subtitles: which pictures to show when (around `at` seconds), and the pictures themselves
  const pic = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/subs\/(e\d{1,3})(?:\.json|\/([\d-]{1,14})\.png)$/.exec(p);
  if (pic && req.method === 'GET') {
    await library.guard(user, pic[1], pic[2]);
    const file = await library.fileFor(pic[1], pic[2]);
    if (!pic[4]) return send(res, 200, await subs.pictures(file, pic[3], url.searchParams.get('at')));
    const body = await subs.picture(file, pic[3], pic[4]);
    res.writeHead(200, headers({ 'Content-Type': 'image/png', 'Content-Length': String(body.length), 'Cache-Control': 'private, max-age=604800' }));
    return res.end(body);
  }
  // Subtitles as WebVTT. `shift` moves every cue (the web player's converted streams start partway into the file, and a
  // Roku can't move them itself when they're early or late).
  const sub = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/subs\/([ex]\d{1,3})\.vtt$/.exec(p);
  if (sub && req.method === 'GET') {
    await library.guard(user, sub[1], sub[2]);
    const shift = Math.max(-172800, Math.min(60, Number(url.searchParams.get('shift')) || 0));
    const text = subs.shiftVtt(await subs.vtt(await library.fileFor(sub[1], sub[2]), sub[3]), shift);
    const body = Buffer.from(text);
    res.writeHead(200, headers({ 'Content-Type': 'text/vtt; charset=utf-8', 'Content-Length': String(body.length), 'Cache-Control': 'private, max-age=3600' }));
    return res.end(body);
  }
  // Fast-forward previews for the TV (Roku's BIF format). Not made yet: 404, and it starts being made.
  const bf = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/bif$/.exec(p);
  if (bf && (req.method === 'GET' || req.method === 'HEAD')) {
    await library.guard(user, bf[1], bf[2]);
    const done = bif.ready(await library.fileFor(bf[1], bf[2]));
    if (!done) return send(res, 404, { error: 'Previews are still being made' });
    res.writeHead(200, headers({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(statSync(done).size), 'Cache-Control': 'private, max-age=86400' }));
    if (req.method === 'HEAD') return res.end();
    return pump(createReadStream(done), res);
  }
  // Where a conversion that keeps the video as it is really starts, when it's asked to start at `t`
  const kf = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/start$/.exec(p);
  if (kf && req.method === 'GET') {
    await library.guard(user, kf[1], kf[2]);
    return send(res, 200, { at: await transcode.startPoint(await library.fileFor(kf[1], kf[2]), Math.min(Number(url.searchParams.get('t')) || 0, 400 * 3600)) });
  }
  const conv = /^\/api\/play\/(movie|episode|extra)\/(\d{1,10}|[ms]\d{1,10}-[0-9a-f]{12})\/stream$/.exec(p);
  if (conv && req.method === 'GET') {
    const q = url.searchParams;
    await library.guard(user, conv[1], conv[2]);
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
  const aud = /^\/api\/stream\/book\/([a-zA-Z0-9_-]{1,64}(?:\.[a-zA-Z0-9_-]{1,64})?)\/([a-zA-Z0-9_-]{1,64})$/.exec(p);
  if (aud && (req.method === 'GET' || req.method === 'HEAD')) {
    const q = url.searchParams;
    return q.get('convert') === '1' ? books.convert(req, res, aud[1], aud[2], { start: q.get('start'), speed: q.get('speed') }) : books.stream(req, res, aud[1], aud[2]);
  }

  const lg = /^\/api\/logo\/([a-z0-9]+)\.png$/.exec(p);
  if (lg && req.method === 'GET') {
    const buf = await logos.get(lg[1]);
    if (!buf) { res.writeHead(404, headers({ 'Cache-Control': 'no-store' })); return res.end(); }
    res.writeHead(200, headers({ 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=604800' }));
    return res.end(buf);
  }
  const li = /^\/api\/me\/links\/(\d{1,10})\/icon$/.exec(p);
  if (li && req.method === 'GET') {
    const ic = await links.icon(user, li[1]);
    if (!ic) { res.writeHead(404, headers({ 'Cache-Control': 'no-store' })); return res.end(); }
    // It came from somebody else's site, and an SVG can hold scripts: opened by itself, it may do nothing at all
    res.writeHead(200, headers({ 'Content-Type': ic.type, 'Content-Length': String(ic.body.length), 'Cache-Control': 'private, max-age=604800', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" }));
    return res.end(ic.body);
  }
  const img = /^\/api\/img\/(plex|jellyfin|emby|kodi|audiobookshelf|navidrome|immich|homeassistant|paperless|reader|frigate|mealie)$/.exec(p);
  if (img && req.method === 'GET') {
    const other = { immich, homeassistant, paperless, reader: readers, frigate, mealie }[img[1]];
    // Homelab pictures (cameras, photos, documents) are on admin-only cards, so only admins get them
    if (other && user.role !== 'admin') return send(res, 403, { error: 'Only an admin can see that' });
    if (img[1] === 'immich') immichlib.guard(user);
    return pipeImage(res, await (other ? other.image(url.searchParams) : media.image(img[1], url.searchParams)),
      // A camera's picture is only good for a moment
      img[1] === 'homeassistant' && (url.searchParams.get('entity') || '').startsWith('camera.') ? 60 : undefined);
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

  // Backups: the file itself, and uploads far bigger than any other request
  const bak = /^\/api\/settings\/(backup\/file\/([0-9a-f]{32})|restore|restore\/check)$/.exec(p);
  if (bak && req.method === (bak[2] ? 'GET' : 'POST')) {
    if (user.role !== 'admin') return send(res, 403, { error: 'Only an admin can do that' });
    if (bak[2]) {
      const f = backup.download(user, bak[2]);
      res.writeHead(200, headers({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(f.body.length), 'Content-Disposition': `attachment; filename="${f.name}"`, 'Cache-Control': 'private, no-store' }));
      return res.end(f.body);
    }
    const body = await readJson(req, backup.MAX_REQUEST);
    if (bak[1] === 'restore') return restored(res, await backup.restore(user, body, clientIp(req), VERSION));
    return send(res, 200, await backup.look(body, VERSION));
  }

  // A zip for a repo, in parts
  const zipPart = /^\/api\/github\/zip\/([0-9a-f]{32})\/part$/.exec(p);
  if (zipPart && req.method === 'POST') {
    if (user.role !== 'admin') return send(res, 403, { error: 'Only an admin can do that' });
    return send(res, 200, await zipimport.part(req, user, zipPart[1], Number(url.searchParams.get('at'))));
  }

  for (const [method, re, who, fn] of routes) {
    const m = p.match(re);
    if (!m) continue;
    if (req.method !== method) continue;
    if (who === ADMIN && user.role !== 'admin') return send(res, 403, { error: 'Only an admin can do that' });
    const body = method === 'POST' ? await readJson(req, p === '/api/github/act' ? 256 * 1024 : MAX_BODY) : {}; // a commit names its files
    const { sessionHash, ...me } = user;
    const result = await fn(m, body, url.searchParams, { ...me, sessionHash }, req, res);
    return send(res, 200, result);
  }
  return send(res, 404, { error: 'Not found' });
}

const VIDEO_TYPE = {
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.webm': 'video/webm',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.heic': 'image/heic', '.heif': 'image/heif', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.bmp': 'image/bmp',
};

/** Which device wants a download: its own made-up id, or just the person for a page from before 0.110.1 */
const offlineWho = (user, me) => `${user.id}:${typeof me === 'string' && /^[\w-]{6,40}$/.test(me) ? me : ''}`;

/** How a phone hears that its download can be saved: `device` is its id on the Account page, `name` what's being downloaded. */
function offlineTell(user, device, name) {
  if (typeof device !== 'string' || !/^[\w-]{4,64}$/.test(device)) return null;
  const what = typeof name === 'string' && name.trim() ? name : 'Your download';
  return { device: `${user.id}:${device}`, send: (worked) => push.notify(user.id, 'offline', worked
    ? { title: `${what} is ready to save`, body: 'Open SignalBox to save it to this device.', page: '#/offline', tag: 'offline' }
    : { title: `${what} couldn't be converted`, body: 'Open SignalBox to try again.', page: '#/offline', tag: 'offline' }, device).catch(() => {}) };
}

/** Sends a file with byte ranges, so the player can seek without downloading everything. */
function streamFile(req, res, file, { cache = 'private, no-store', download = null, part = null } = {}) {
  const type = VIDEO_TYPE[file.ext] || 'application/octet-stream';
  const disp = download ? `attachment; filename="${String(download).replace(/[^\w .()-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(download)}` : 'inline';
  const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': disp };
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
  if (part != null) { // one piece of a download, as a file of its own: browsers don't keep "206" answers
    start = /^\d{1,6}$/.test(part) ? Number(part) * offline.PIECE : file.size;
    if (start >= file.size) throw new UpstreamError('There\'s no such piece', 404);
    end = Math.min(start + offline.PIECE, file.size) - 1;
    status = 200;
    delete base['Accept-Ranges'];
    delete base['Content-Range'];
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

const QUIET = Number(process.env.SB_UPLOAD_QUIET_MS) || 60000;
export function createServer() {
  year.begin();
  const server = http.createServer(async (req, res) => {
    // A request has two minutes to come in. A zip may take longer on a slow connection, as long as it keeps coming.
    const zip = /^\/api\/(import|github\/zip\/)/.test(req.url);
    let had = -1;
    const late = setInterval(() => { if (req.complete) clearInterval(late); else if (!zip || req.socket.bytesRead === had) req.destroy(); else had = req.socket.bytesRead; }, zip ? QUIET : 120000).unref();
    req.on('close', () => clearInterval(late));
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
  server.requestTimeout = 0; // the timer above does this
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
  backup.settle();
  store.load();
  gone.tidy();
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`[signalbox] v${VERSION} listening on :${PORT}`);
    alerts.start();
    notify.start();
    watchsync.start();
    booksync.start();
    startPreviewsAhead();
    startMarkersAhead();
    categories.startAhead();
    trailercheck.begin();
    photos.start();
    cleanup.start();
    backup.started();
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
  const stop = () => { transcode.killAll(); picsubs.stopAll(); try { store.saveNow(); } catch { /* ignore */ } process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.on('unhandledRejection', (err) => console.error('[signalbox] unhandled', redact(err && err.message)));
}
