// SignalBox's own alerts, sent to an ntfy topic when one is set (Settings → Services → ntfy), to Gotify when it's connected,
// and to admins' phones that have notifications on (push.js):
// a service that stops answering (after two checks in a row, so a blip doesn't wake anyone),
// the same service coming back, requests waiting for approval, a disk almost full and a new SignalBox version.
// The same list feeds the bell in the web app's header and the toast on an admin's own TV.

import { readFile } from 'node:fs/promises';
import { byId, links, svc } from './services/catalog.js';
import * as services from './services/index.js';
import * as offline from './offline.js';
import * as arr from './services/arr.js';
import * as downloads from './services/downloads.js';
import * as store from './store.js';
import { userById } from './auth.js';
import { cached, request } from './util.js';
import * as ntfy from './services/ntfy.js';
import { gotifySend } from './services/everyday2.js';
import * as requests from './requests.js';
import * as push from './push.js';

const VERSION = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
const state = { started: false, down: new Map(), alerted: new Set(), pending: null, primed: false, pushed: new Set() };
export const reset = () => { state.down.clear(); state.alerted.clear(); state.pending = null; state.primed = false; state.pushed.clear(); snap.at = 0; snap.list = []; now.clear(); latest.clear(); };

/* ---------- What needs attention right now ---------- */

const GB = 1e9;
const fmtGB = (b) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : `${Math.max(0, Math.round(b / GB))} GB`);

/** Compares "0.36.0" with "0.37.1": true when b is newer. */
export function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((pb[i] || 0) !== (pa[i] || 0)) return (pb[i] || 0) > (pa[i] || 0); }
  return false;
}

/** The newest SignalBox version tagged on GitHub, checked every 6 hours. SB_UPDATE_URL=off turns it off. */
const latest = cached(6 * 3600000, async () => {
  const url = process.env.SB_UPDATE_URL || 'https://api.github.com/repos/twaynick/signalbox/tags?per_page=30';
  if (url === 'off') return null;
  const tags = await request(url, { timeout: 5000, service: 'GitHub', headers: { 'User-Agent': 'SignalBox', Accept: 'application/vnd.github+json' } });
  const versions = (Array.isArray(tags) ? tags : []).map((t) => String(t && t.name || '')).filter((n) => /^v?\d+\.\d+\.\d+$/.test(n));
  return versions.reduce((best, v) => (!best || newer(best, v) ? v.replace(/^v/, '') : best), null);
});

/** How full each library disk is: Radarr's and Sonarr's root folders (matched to the mount they sit on) and SABnzbd's download folder. */
async function disks() {
  const out = [];
  for (const [kind, id] of [['movie', 'radarr'], ['show', 'sonarr']]) {
    if (!svc(id)) continue;
    const c = arr.client(kind);
    const [roots, mounts] = await Promise.all([c.call('/rootfolder', { timeout: 6000 }).catch(() => []), c.call('/diskspace', { timeout: 6000 }).catch(() => [])]);
    for (const r of roots || []) {
      if (r == null || r.freeSpace == null) continue;
      const m = (mounts || []).filter((d) => d && d.path && String(r.path).startsWith(d.path)).sort((a, b) => b.path.length - a.path.length)[0];
      out.push({ where: r.path, by: byId(id).name, free: Number(r.freeSpace), total: m && m.totalSpace ? Number(m.totalSpace) : null });
    }
  }
  return out;
}

const diskLevel = (d) => {
  if (d.free < 5 * GB || (d.total && d.free / d.total < 0.03)) return 'bad';
  if (d.total ? d.free / d.total < 0.1 : d.free < 20 * GB) return 'warn';
  return null;
};

async function gather() {
  const list = [];
  const add = (a) => list.push({ level: 'warn', detail: '', href: '', ...a });
  // (Requests waiting already have their own count on Requests, so they aren't repeated here)
  const [h, ds, dl, ver] = await Promise.all([
    services.health().catch(() => ({ services: [] })),
    disks().catch(() => []),
    downloads.all().catch(() => null),
    latest().catch(() => null),
  ]);
  for (const x of h.services) {
    if (!x.up) add({ key: `down:${x.id}`, kind: 'down', level: 'bad', svc: x.id, svcName: x.name, title: `${x.name} is down`, detail: x.error || 'It stopped answering.', href: '#/settings/services' });
  }
  const seen = new Set();
  for (const d of ds) {
    const level = diskLevel(d);
    const where = d.where.replace(/\/+$/, '');
    if (!level || seen.has(where)) continue;
    seen.add(where);
    add({ key: `disk:${where}`, kind: 'disk', level, title: `Disk almost full: ${where}`, detail: `${fmtGB(d.free)} free${d.total ? ` of ${fmtGB(d.total)}` : ''} (from ${d.by}). New downloads will stop when it's full.`, href: '#/library?sort=size' });
  }
  // The disk SignalBox itself is on (often a small container disk): updates and conversions fail when it's full
  const own = offline.diskSpace();
  if (own && own.free < 1.5 * GB) {
    add({ key: 'disk:signalbox', kind: 'disk', level: own.free < 0.75 * GB ? 'bad' : 'warn', title: 'SignalBox\'s own disk is almost full', detail: `${fmtGB(own.free)} free of ${fmtGB(own.total)}. Updates and downloads for your phone stop working when it's full. Empty some cached files or make the disk bigger.`, href: '#/settings/cache' });
  }
  if (dl && dl.freeBytes != null && dl.freeBytes < 10 * GB) {
    add({ key: 'disk:downloads', kind: 'disk', level: dl.freeBytes < 2 * GB ? 'bad' : 'warn', title: 'Download folder almost full', detail: `${fmtGB(dl.freeBytes)} free where SABnzbd downloads to.`, href: '#/downloads' });
  }
  for (const x of (dl && dl.imports) || []) {
    if (!x.problem) continue;
    add({ key: `stuck:${x.client}:${x.name}`, kind: 'stuck', svc: x.client, svcName: x.by, title: `Stuck in ${x.by}: ${x.name}`, detail: x.detail || `${x.by} couldn't move it into the library.`, href: '#/downloads' });
  }
  for (const x of (dl && dl.items) || []) {
    if (x.state !== 'error') continue;
    add({ key: `stuck:${x.client}:${x.name}`, kind: 'stuck', svc: x.client, svcName: (byId(x.client) || {}).name || x.client, title: `Download failed: ${x.name}`, detail: 'The download client reported an error.', href: '#/downloads' });
  }
  if (ver && newer(VERSION, ver)) {
    add({ key: `update:${ver}`, kind: 'update', level: 'info', title: `SignalBox ${ver} is out`, detail: `You're on ${VERSION}. Run signalbox-update (or docker compose pull, then up -d) to update.`, href: `https://github.com/twaynick/signalbox/releases/tag/v${ver}` });
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  return list.sort((a, b) => rank[a.level] - rank[b.level]).slice(0, 30);
}

const now = cached(20000, gather);
const snap = { at: 0, list: [] };

/** Everything that needs an admin's attention, freshly checked (at most every 20 seconds). */
export async function current() {
  const list = await now();
  snap.at = Date.now();
  snap.list = list;
  return list;
}

/** For the TV's Home: the last known list, waiting up to 3 seconds for the very first check so the toast shows on launch. */
export async function forTv() {
  if (!snap.at) await Promise.race([current().catch(() => []), new Promise((r) => setTimeout(r, 3000).unref())]);
  return lastKnown().filter((a) => a.level !== 'info').slice(0, 5).map((a) => ({ key: a.key, title: a.title, detail: a.detail }));
}

/** The last known list without waiting, for the TV (it starts a fresh check in the background when the list is over a minute old). */
export function lastKnown() {
  if (Date.now() - snap.at > 60000) current().catch(() => {});
  return snap.list;
}

/** The bell: what's on now, and which of those this person hasn't opened the bell to see yet. */
export async function forUser(who) {
  const list = await current();
  const u = userById(who.id) || {};
  const seen = new Set((u.alertsSeen || []).filter((k) => list.some((a) => a.key === k)));
  return { at: Date.now(), alerts: list.map((a) => ({ ...a, new: !seen.has(a.key) })), unseen: list.filter((a) => !seen.has(a.key)).length };
}

/** Opening the bell marks everything in it as seen, so the count clears until something new happens. */
export function markSeen(who, keys) {
  const user = userById(who.id);
  if (!user) return { ok: false };
  const list = Array.isArray(keys) ? keys.map(String).filter((k) => k.length < 400).slice(0, 50) : [];
  user.alertsSeen = [...new Set([...list, ...(snap.list.map((a) => a.key).filter((k) => (user.alertsSeen || []).includes(k)))])].slice(0, 60);
  store.save();
  return { ok: true };
}

const ntfyOn = () => { const s = svc('ntfy'); return !!(s && s.alertTopic); };
const on = () => ntfyOn() || !!svc('gotify') || push.adminsWant('alerts');

/** One round: compare with last time and send what changed. Gives back the alerts it sent. */
export async function check() {
  if (!on()) { reset(); return []; }
  const sent = [];
  const send = async (a) => {
    const ways = [ntfyOn() ? ntfy.publish(a) : null, svc('gotify') ? gotifySend(a) : null].filter(Boolean);
    const done = await Promise.allSettled(ways);
    for (const d of done) if (d.status === 'rejected') console.error(`[signalbox] alert not sent: ${d.reason.message}`);
    // (Requests go to phones from requests.js, straight away and by name)
    const phones = a.page && push.adminsWant('alerts');
    if (phones) push.notifyAdmins('alerts', { title: a.title, body: a.message, page: a.page, tag: a.tag }).catch(() => {});
    if (phones || done.some((d) => d.status === 'fulfilled')) sent.push(a.title);
  };
  const h = await services.health();
  for (const x of h.services) {
    if (x.id === 'ntfy' || x.id === 'gotify') continue; // they can't tell us they're down
    if (!x.up) {
      const n = (state.down.get(x.id) || 0) + 1;
      state.down.set(x.id, n);
      if (n === 2 && state.primed && !state.alerted.has(x.id)) {
        state.alerted.add(x.id);
        await send({ title: `${x.name} is down`, message: x.error || 'It stopped answering.', priority: 4, tags: ['rotating_light'], click: (links(x.id) || {}).local || '', page: '#/settings/services', tag: `svc:${x.id}` });
      }
    } else {
      state.down.delete(x.id);
      if (state.alerted.delete(x.id)) await send({ title: `${x.name} is back up`, message: `${byId(x.id).name} is answering again.`, priority: 3, tags: ['white_check_mark'], page: '#/settings/services', tag: `svc:${x.id}` });
    }
  }
  // A disk almost full and a new version: once each (a disk again only after it has had room in between)
  const extra = state.primed ? (await current().catch(() => [])).filter((a) => a.kind === 'disk' || a.kind === 'update') : [];
  for (const a of extra) {
    if (state.pushed.has(a.key)) continue;
    state.pushed.add(a.key);
    await send({ title: a.title, message: a.detail, priority: a.kind === 'disk' ? 4 : 2, tags: [a.kind === 'disk' ? 'floppy_disk' : 'sparkles'], click: a.href.startsWith('https://') ? a.href : '', page: a.href.startsWith('#') ? a.href : '#/', tag: a.key });
  }
  if (state.primed) for (const k of state.pushed) if (k.startsWith('disk:') && !extra.some((a) => a.key === k)) state.pushed.delete(k);
  const pending = requests.pendingCount();
  if (state.primed && state.pending != null && pending > state.pending) {
    await send({ title: pending === 1 ? 'A request is waiting' : `${pending} requests are waiting`, message: 'Someone asked for something new. Approve or decline it on the Requests page.', priority: 3, tags: ['inbox_tray'] });
  }
  state.pending = pending;
  state.primed = true; // the first round only learns what's normal
  return sent;
}

/** Check every minute in the background (the timer never keeps SignalBox running on its own). */
export function start(every = 60000) {
  if (state.started) return;
  state.started = true;
  const t = setInterval(() => { check().catch(() => {}); }, every);
  t.unref();
}
