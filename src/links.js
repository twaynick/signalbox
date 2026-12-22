// The Links card: each person's own bookmarks, with every site's icon.
//
// SignalBox gets the icon from the site itself, once, and keeps a copy, so browsers don't have to ask the site and
// no icon service hears about anyone's links. A link that's plainly one of the services SignalBox knows (Radarr at
// radarr.example.com) uses that service's logo instead: behind a sign-in page like Cloudflare Access, all the server
// would find is the sign-in page's icon.
//
// This makes the server open addresses people type, so what it may open depends on who's asking. An admin's links can
// be anywhere on the home network (they can already connect a service anywhere). Everyone else's icons only come from
// public addresses, on the usual web ports. That's checked for the address a name leads to, on every redirect, and
// nobody is told why an icon couldn't be had, so this can't be used to look around the network.

import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { join } from 'node:path';
import zlib from 'node:zlib';
import * as store from './store.js';
import * as logos from './logos.js';
import { isLocked, userById } from './auth.js';
import { CATALOG } from './services/catalog.js';
import { UpstreamError } from './util.js';

export const MAX_LINKS = 100;
export const CACHE_MAX = 50 * 1024 * 1024;
const MAX_PAGE = 1024 * 1024; // the icons are named near the top of a page, so the rest isn't read
const MAX_ICON = 1024 * 1024;
const BUDGET = 15000; // for everything it takes to find one icon
const STEP = 6000; // for one answer
const RETRY_AFTER = 60 * 60 * 1000;
const AT_ONCE = 4;
export const dir = () => join(store.configDir, 'cache', 'links');

/* ---------- The links ---------- */

const text = (v, max) => [...String(typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()].slice(0, max).join('');
const isLocalName = (host) => !!isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(host);

/** What somebody typed, as a full address: "github.com" gets https, something on the home network http. */
export function address(raw, what = 'address') {
  const bad = new UpstreamError(`That ${what} doesn't look right. It should be something like https://example.com or http://192.168.1.10:8080.`, 400);
  let s = String(typeof raw === 'string' ? raw : '').trim();
  if (!s || s.length > 2000 || /\s/.test(s)) throw bad;
  try {
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      const guess = new URL(`http://${s}`);
      s = `${isLocalName(guess.hostname) && !/^(443|8443|8006|9443)$/.test(guess.port) ? 'http' : 'https'}://${s}`;
    }
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname) throw bad;
    if (u.username || u.password) throw new UpstreamError('Leave the name and password out of the address', 400);
    return u.href;
  } catch (err) { throw err instanceof UpstreamError ? err : bad; }
}

const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const BY_NAME = new Map(CATALOG.flatMap((c) => [c.id, c.name, c.name.replace(/ VE$/, '')].map((n) => [plain(n), c.id])));
const BY_HOST = new Map(CATALOG.flatMap((c) => [c.id, c.logo || c.id].map((n) => [n, c.id])));
for (const m of [BY_NAME, BY_HOST]) m.delete('npm'); // far more often the JavaScript package site

/** The service a link is plainly for, going by its name or the first part of its address. */
export function serviceOf(link) {
  const named = BY_NAME.get(plain(link.name));
  if (named) return named;
  const host = new URL(link.url).hostname;
  if (isIP(host)) return null;
  // radarr.example.com or radarr.lan, but not a service's own site (gitea.com)
  return host.split('.').length > 2 || isLocalName(host) ? BY_HOST.get(host.split('.')[0]) || null : null;
}

const mine = (actor) => {
  const u = userById(actor.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  return u;
};
const toChange = (actor) => {
  const u = mine(actor);
  if (isLocked(u)) throw new UpstreamError('This is a shared demo account, so its links can\'t be changed', 403);
  if (!Array.isArray(u.bookmarks)) u.bookmarks = [];
  return u;
};
const one = (u, id) => {
  const l = (u.bookmarks || []).find((x) => x.id === Number(id));
  if (!l) throw new UpstreamError('That link isn\'t there any more', 404);
  return l;
};
const stamp = () => Date.now().toString(36);

export function list(actor) {
  const on = logos.enabled();
  return {
    max: MAX_LINKS,
    links: (mine(actor).bookmarks || []).map((l) => ({
      id: l.id, name: l.name, url: l.url, note: l.note || '', group: l.group || '', icon: l.icon || '', v: l.v,
      svc: on && !l.icon ? serviceOf(l) : null, picture: on,
    })),
  };
}

function fill(link, b) {
  const was = `${link.url} ${link.icon || ''}`;
  if (b.url !== undefined) link.url = address(b.url);
  if (b.name !== undefined) link.name = text(b.name, 40);
  if (!link.name) link.name = new URL(link.url).hostname.replace(/^www\./, '').slice(0, 40);
  if (b.note !== undefined) link.note = text(b.note, 80);
  if (b.group !== undefined) link.group = text(b.group, 30);
  if (b.icon !== undefined) link.icon = String(b.icon || '').trim() ? address(b.icon, 'picture address') : '';
  if (was !== `${link.url} ${link.icon || ''}`) link.v = stamp();
  return link;
}

export function add(actor, b) {
  const u = toChange(actor);
  if (u.bookmarks.length >= MAX_LINKS) throw new UpstreamError(`That's the most links one person can have (${MAX_LINKS})`, 400);
  const link = fill({ url: '', name: '' }, { ...b, url: b.url ?? '' });
  u.bookmarks.push({ id: store.nextId(), ...link });
  store.save();
  return list(actor);
}

export function edit(actor, id, b) {
  const u = toChange(actor);
  Object.assign(one(u, id), fill({ ...one(u, id) }, b));
  store.save();
  return list(actor);
}

export function remove(actor, id) {
  const u = toChange(actor);
  const l = one(u, id);
  u.bookmarks = u.bookmarks.filter((x) => x !== l);
  store.save();
  return list(actor);
}

/** A new order, and with `id` and `group`, the group that one was dropped in. */
export function arrange(actor, b) {
  const u = toChange(actor);
  if (!Array.isArray(b.ids)) throw new UpstreamError('That order doesn\'t look right', 400);
  const at = new Map(b.ids.map((id, i) => [Number(id), i]));
  if (b.id !== undefined) one(u, b.id).group = text(b.group, 30);
  // One added on another screen in the meantime isn't in the list: it stays at the end
  u.bookmarks = [...u.bookmarks].sort((x, y) => (at.get(x.id) ?? 1e6) - (at.get(y.id) ?? 1e6));
  store.save();
  return list(actor);
}

/** Get a link's icon from the site again. */
export function refresh(actor, id) {
  const u = toChange(actor);
  const l = one(u, id);
  const key = keyOf(l, actor.role === 'admin');
  failedAt.delete(key);
  rmSync(join(dir(), key), { force: true });
  l.v = stamp();
  store.save();
  return list(actor);
}

/* ---------- Where the server may go ---------- */

const PRIVATE = new BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) PRIVATE.addSubnet(a, n);
// Where cloud servers keep their credentials, and never where a web page is
const NEVER = new BlockList();
NEVER.addSubnet('169.254.0.0', 16);
NEVER.addSubnet('fe80::', 10, 'ipv6');
NEVER.addAddress('fd00:ec2::254', 'ipv6');

const v4of = (ip) => { // ::ffff:a00:1 is 10.0.0.1 in disguise
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (m) { const n = parseInt(m[1], 16) * 65536 + parseInt(m[2], 16); return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); }
  return /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] || ip;
};
const isPrivate = (raw) => { const ip = v4of(raw); return isIP(ip) === 4 ? PRIVATE.check(ip) : true; };
/** May the server open this address? `lan`: for an admin. IPv6 is left out for everyone else, because devices at home
 *  have public-looking IPv6 addresses too. */
export function mayOpen(raw, lan) {
  const ip = v4of(raw);
  if (NEVER.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')) return false;
  return lan || !isPrivate(ip);
}

async function route(u, lan) {
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('not a web address');
  if (!lan && u.port && u.port !== '80' && u.port !== '443') throw new Error('not a usual web port');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const all = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  // One bad address among good ones is a trick, except that IPv6 ones are simply not used for members
  const use = lan ? all : all.filter((a) => a.family === 4);
  if (!use.length || !use.every((a) => mayOpen(a.address, lan))) throw new Error('not allowed');
  return use.sort((a, b) => a.family - b.family);
}

/** One request, to exactly the addresses that were checked (a second lookup could give a different answer). */
function ask(u, to, signal) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      agent: false, signal,
      lookup: (_h, o, cb) => (o.all ? cb(null, to) : cb(null, to[0].address, to[0].family)),
      // Things at home (Proxmox, a router) have certificates they made themselves. Nothing secret is sent, only a picture asked for
      rejectUnauthorized: !to.every((a) => isPrivate(a.address)),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SignalBox)', Accept: 'text/html,image/*,*/*;q=0.8', 'Accept-Encoding': 'gzip, br', 'Accept-Language': 'en' },
    }, resolve);
    req.on('error', reject);
    req.end();
  });
}

const UNZIP = { gzip: zlib.createGunzip, br: zlib.createBrotliDecompress, deflate: zlib.createInflate };
async function read(res, max, cut) {
  const make = UNZIP[String(res.headers['content-encoding'] || '').trim()];
  let src = res;
  if (make) { src = make(); res.on('error', (e) => src.destroy(e)); res.pipe(src); }
  const parts = [];
  let size = 0;
  try {
    for await (const part of src) {
      parts.push(part);
      size += part.length;
      if (size > max) { if (cut) break; throw new Error('too big'); }
    }
  } finally { res.destroy(); }
  return Buffer.concat(parts);
}

/** GET with a few redirects, each one checked like the first. */
async function grab(url, lan, { max, cut = false, until }) {
  let u = new URL(url);
  for (let hop = 0; hop < 6; hop++) {
    const signal = AbortSignal.any([until, AbortSignal.timeout(STEP)]);
    const to = await route(u, lan);
    const res = await ask(u, to, signal);
    const next = res.statusCode >= 300 && res.statusCode < 400 && res.headers.location;
    if (next) { res.destroy(); u = new URL(next, u); continue; }
    return { status: res.statusCode, url: u, body: await read(res, max, cut) };
  }
  throw new Error('too many redirects');
}

/* ---------- Finding an icon ---------- */

/** What kind of picture this is, going by what's in it. Null for anything else, like a "not found" page. */
export function kindOf(buf) {
  if (buf.length < 24) return null;
  const hex = buf.subarray(0, 8).toString('hex');
  if (hex === '89504e470d0a1a0a') return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('00000100')) return 'image/x-icon';
  if (hex.startsWith('47494638')) return 'image/gif';
  if (hex.startsWith('52494646') && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  const start = buf.subarray(0, 4096).toString('utf8').replace(/^\ufeff/, '').replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/^\s*<\?xml[^>]*>/, '').replace(/^\s*<!DOCTYPE\s+svg[^[>]*(\[[\s\S]*?\])?\s*>/i, '').trimStart();
  return /^<svg[\s>]/i.test(start) ? 'image/svg+xml' : null;
}

const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#x2f;/gi, '/').replace(/&quot;/g, '"');
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)].map((m) => [m[1].toLowerCase(), unescape(m[2] ?? m[3] ?? m[4])]));
const biggest = (sizes) => Math.max(0, ...[...String(sizes || '').matchAll(/(\d+)x\d+/gi)].map((m) => Number(m[1])));
// Drawings are sharp at any size. After that, bigger is better, up to what the circle can show on a sharp screen
const worth = (href, type, size, guess) => (/svg/.test(type || '') || /\.svg(\?|$)|^data:image\/svg/i.test(href) ? 300 : Math.min(size || guess, 256) - (size > 512 ? 100 : 0));

/** The icons a page names, best first, and its manifest. */
export function iconsIn(html, base) {
  const from = /<base\s[^>]*>/i.exec(html);
  let root = base;
  try { if (from && attrs(from[0]).href) root = new URL(attrs(from[0]).href, base); } catch { /* use the page's own address */ }
  const icons = [];
  let manifest = null;
  for (const [tag] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<link\s(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const a = attrs(tag);
    const rel = String(a.rel || '').toLowerCase().split(/\s+/);
    if (!a.href) continue;
    let href;
    try { href = new URL(a.href, root).href; } catch { continue; }
    if (rel.includes('manifest')) manifest ||= href;
    const apple = rel.some((r) => r.startsWith('apple-touch-icon'));
    if (apple || rel.includes('icon')) icons.push({ href, score: worth(href, a.type, biggest(a.sizes), apple ? 180 : 32) });
  }
  return { icons: icons.sort((x, y) => y.score - x.score), manifest };
}

function fromData(href) {
  const m = /^data:image\/[\w.+-]+((?:;[\w=.-]+)*),([\s\S]*)$/i.exec(href);
  if (!m) return null;
  try { return Buffer.from(/;base64/i.test(m[1]) ? m[2] : decodeURIComponent(m[2]), /;base64/i.test(m[1]) ? 'base64' : 'utf8'); } catch { return null; }
}

// Some drawn icons turn white when the computer is set to dark. The page picks a light or dark circle by looking at the
// icon, and it has to look the same every time for that, so it's always the everyday version
const steady = (buf) => (kindOf(buf) !== 'image/svg+xml' ? buf : Buffer.from(buf.toString('utf8')
  .replace(/\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, '(max-width: 0)').replace(/\(\s*prefers-color-scheme\s*:\s*light\s*\)/gi, '(min-width: 0)')));

async function find(link, lan) {
  const until = AbortSignal.timeout(BUDGET);
  const picture = async (href) => {
    try {
      let buf = null;
      if (href.startsWith('data:')) buf = fromData(href);
      else { const r = await grab(href, lan, { max: MAX_ICON, until }); if (r.status === 200) buf = r.body; }
      return buf && buf.length <= MAX_ICON && kindOf(buf) ? steady(buf) : null;
    } catch { return null; }
  };
  if (link.icon) return picture(link.icon);

  const site = new URL(link.url);
  const own = (x) => new URL(x, site).href;
  const tries = [];
  let page = null;
  try { page = await grab(link.url, lan, { max: MAX_PAGE, cut: true, until }); } catch { /* it may still have the usual files */ }
  if (page && !/(^|\.)cloudflareaccess\.com$/.test(page.url.hostname)) {
    const bare = (h) => h.replace(/^www\./, '');
    // Sent somewhere else, like a company's sign-in page: the site's own file is the better one
    if (bare(page.url.hostname) !== bare(site.hostname)) tries.push(own('/favicon.ico'));
    const { icons, manifest } = iconsIn(page.body.toString('utf8'), page.url);
    if (manifest && !(icons[0] && icons[0].score >= 48)) {
      try {
        const r = await grab(manifest, lan, { max: MAX_PAGE, until });
        for (const i of JSON.parse(r.body.toString('utf8').replace(/^\ufeff/, '')).icons || []) {
          if (/monochrome/.test(i.purpose || '')) continue;
          const href = new URL(i.src, r.url).href;
          icons.push({ href, score: worth(href, i.type, biggest(i.sizes), 32) });
        }
        icons.sort((x, y) => y.score - x.score);
      } catch { /* no manifest after all */ }
    }
    tries.push(...icons.slice(0, 5).map((x) => x.href));
  }
  tries.push(...['/apple-touch-icon.png', '/favicon.ico', '/favicon.svg', '/favicon.png'].map(own));
  for (const href of new Set(tries)) {
    if (until.aborted) break;
    const buf = await picture(href);
    if (buf) return buf;
  }
  return null;
}

/* ---------- Keeping them ---------- */

const failedAt = new Map();
const inflight = new Map();
// Icons found for an admin are kept apart, so typing an address from the home network shows nobody else what's there
const keyOf = (link, lan) => createHash('sha256').update(`${lan ? 'lan' : 'web'}\n${link.icon || link.url}\n${link.icon ? 'icon' : 'page'}`).digest('hex').slice(0, 32);

let busy = 0;
const waiting = [];
async function turn(fn) {
  if (busy >= AT_ONCE) await new Promise((go) => { waiting.push(go); }); else busy++;
  try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else busy--; }
}

/** A link's icon as { type, body }, or null when there isn't one (the page shows letters then). */
export async function icon(actor, id) {
  if (!logos.enabled()) return null;
  const link = { ...one(mine(actor), id) };
  const lan = actor.role === 'admin';
  const key = keyOf(link, lan);
  const file = join(dir(), key);
  try { const body = readFileSync(file); if (kindOf(body)) return { type: kindOf(body), body }; } catch { /* not here yet */ }
  if (Date.now() - (failedAt.get(key) || 0) < RETRY_AFTER) return null;
  if (!inflight.has(key)) {
    inflight.set(key, turn(async () => {
      const body = await find(link, lan).catch(() => null);
      if (!body) { if (failedAt.size > 2000) failedAt.clear(); failedAt.set(key, Date.now()); return null; }
      try {
        mkdirSync(dir(), { recursive: true });
        writeFileSync(`${file}.tmp`, body);
        renameSync(`${file}.tmp`, file);
      } catch { /* a full disk: still show it this time */ }
      return { type: kindOf(body), body };
    }).finally(() => inflight.delete(key)));
  }
  return inflight.get(key);
}
