// SignalBox's own alerts, sent to an ntfy topic when one is set (Settings → Services → ntfy), to Gotify when it's connected,
// and to admins' phones that have notifications on (push.js):
// a service that stops answering (after two checks in a row, so a blip doesn't wake anyone),
// the same service coming back, what those services themselves say is wrong (the VPN stopped, a monitor or a Proxmox
// node is down, a Proxmox backup failed, smoke, a leak, the alarm, an import that's stuck), requests waiting for approval here or in Seerr,
// Pulsarr and Ombi, problems people report in Seerr, what Radarr and Sonarr say is wrong with themselves, a disk almost full and a new SignalBox version.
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
import * as gluetun from './services/gluetun.js';
import * as homeassistant from './services/homeassistant.js';
import * as proxmox from './services/proxmox.js';
import * as pveguest from './services/pveguest.js';
import * as synced from './synced.js';
import * as seerr from './services/seerr.js';
import * as uptimekuma from './services/uptimekuma.js';
import * as requests from './requests.js';
import * as push from './push.js';

const VERSION = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
const state = { started: false, down: new Map(), alerted: new Set(), pending: null, primed: false, pushed: new Set(), watched: new Map(), asked: new Map() };
export const reset = () => { state.down.clear(); state.alerted.clear(); state.pending = null; state.primed = false; state.pushed.clear(); state.watched.clear(); state.asked.clear(); snap.at = 0; snap.list = []; now.clear(); latest.clear(); };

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

const low = (s) => String(s || '').toLowerCase();

/** What the services that do answer say is wrong. `fine` has the keys of what they say is all right, because something
 *  that's only missing from the list (a paused monitor, a sensor that lost its connection) hasn't been fixed.
 *  A service that doesn't answer is left out here: it's already on the list as down. */
async function inside(health) {
  const bad = [];
  const fine = new Set();
  const up = (...ids) => ids.some((id) => health.some((x) => x.id === id && x.up));
  const add = (a) => bad.push({ level: 'bad', detail: '', href: '#/', ...a });
  await Promise.allSettled([
    up('gluetun') && gluetun.overview().then((v) => {
      if (v.up) fine.add('vpn');
      else if (v.status !== 'unknown') add({ key: 'vpn', kind: 'vpn', href: '#/?card=vpn', svc: 'gluetun', svcName: 'Gluetun', title: 'The VPN isn\'t connected', back: 'The VPN is connected again', detail: `Gluetun says it's ${v.status}.` });
    }),
    up('uptimekuma', 'gatus') && uptimekuma.combined().then((d) => {
      for (const m of d.monitors) {
        const key = `monitor:${m.source}:${m.id ?? m.name}`;
        if (m.status === 'up') fine.add(key);
        if (m.status !== 'down') continue;
        // Often it watches the same services SignalBox does: one that's already on the list isn't repeated
        const same = health.filter((x) => low(m.name).includes(low(x.name)) || (low(m.name).length > 3 && low(x.name).includes(low(m.name))));
        if (same.some((x) => !x.up)) continue;
        const by = m.source === 'gatus' ? 'Gatus' : 'Uptime Kuma';
        add({ key, kind: 'monitor', href: '#/?card=uptime', svc: m.source, svcName: by, title: `${m.name} is down`, back: `${m.name} is back up`, detail: `${by} can't reach it.`, twin: same.length > 0 });
      }
    }),
    up('proxmox') && proxmox.overview().then((d) => {
      for (const n of d.nodes) {
        if (n.online) fine.add(`node:${n.name}`);
        else add({ key: `node:${n.name}`, kind: 'node', href: '#/?card=servers', svc: 'proxmox', svcName: 'Proxmox VE', title: `${n.name} is offline`, back: `${n.name} is online again`, detail: 'Proxmox can\'t reach that node.' });
      }
    }),
    up('proxmox') && pveguest.failedTasks().then((ts) => {
      const did = { vzdump: 'Backup failed', vzrestore: 'Restore failed', qmrestore: 'Restore failed', replication: 'Replication failed' };
      for (const t of ts) add({ key: `task:${t.upid}`, kind: 'task', href: '#/?card=servers', svc: 'proxmox', svcName: 'Proxmox VE', title: `${did[t.type] || 'Move to another node failed'}: ${t.about || t.node}`, detail: `${t.error || 'Proxmox didn\'t say why'}. Its log is in the Servers card, under ${t.node}.` });
    }),
    up('homeassistant') && homeassistant.overview().then((d) => {
      const what = { smoke: 'Smoke', carbon_monoxide: 'Carbon monoxide', gas: 'Gas', moisture: 'Water leak' };
      for (const s of d.safety) {
        if (s.alert && what[s.kind]) add({ key: `danger:${s.id}`, kind: 'danger', href: '#/?card=home', svc: 'homeassistant', svcName: 'Home Assistant', title: `${what[s.kind]}: ${s.name}`, detail: 'Home Assistant says this sensor is going off.' });
      }
      for (const a of d.alarms) {
        if (a.state === 'triggered') add({ key: `danger:${a.id}`, kind: 'danger', href: '#/?card=home', svc: 'homeassistant', svcName: 'Home Assistant', title: `${a.name} is going off`, detail: 'Home Assistant says the alarm was triggered.' });
      }
    }),
  ]);
  return { bad, fine };
}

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
  const { bad, fine } = await inside(h.services);
  list.push(...bad);
  const seen = new Set();
  for (const d of ds) {
    const level = diskLevel(d);
    const where = d.where.replace(/\/+$/, '');
    if (!level || seen.has(where)) continue;
    seen.add(where);
    add({ key: `disk:${where}`, kind: 'disk', level, title: `Disk almost full: ${where}`, detail: `${fmtGB(d.free)} free${d.total ? ` of ${fmtGB(d.total)}` : ''} (from ${d.by}). New downloads will stop when it's full.`, href: '#/library?sort=size' });
  }
  // Proxmox's own storage. A full one can stop every machine on it
  if (h.services.some((x) => x.id === 'proxmox' && x.up)) {
    for (const s of (await proxmox.overview().catch(() => ({ storages: [] }))).storages) {
      const level = s.pct >= 95 ? 'bad' : s.pct >= 90 ? 'warn' : null;
      if (level) add({ key: `disk:pve:${s.key}`, kind: 'disk', level, svc: 'proxmox', svcName: 'Proxmox VE', title: `Proxmox storage almost full: ${s.id}${s.node ? ` on ${s.node}` : ''}`, detail: `${fmtGB(s.free)} free of ${fmtGB(s.total)}. Old backups and snapshots are the usual cause.`, href: '#/?card=servers' });
    }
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
    add({ key: `stuck:${x.client}:${x.name}`, kind: 'stuck', svc: x.client, svcName: x.by, title: `Stuck in ${x.by}: ${x.name}`, detail: x.detail || `${x.by} couldn't move it into the library.`, href: x.queueId ? `#/downloads?fix=${x.client}-${x.queueId}` : '#/downloads' });
  }
  // What Radarr and Sonarr say is wrong with themselves. Two things are left out: a new version, and a download client that's already on this list as down
  const clientDown = h.services.some((x) => !x.up && (byId(x.id) || {}).category === 'Downloads');
  const told = new Set();
  for (const x of (await arr.health(services.connected()).catch(() => ({ items: [] }))).items) {
    const key = `health:${x.app}:${x.source || x.message}`;
    if (told.has(key) || /^UpdateCheck$/i.test(x.source) || (clientDown && /^DownloadClient/i.test(x.source))) continue;
    told.add(key);
    add({ key, kind: x.level === 'bad' ? 'health' : 'healthnote', level: x.level, svc: x.app, svcName: x.appName, title: `${x.appName} says something's wrong`, detail: x.message, href: '#/downloads?show=health' });
  }
  if (h.services.some((x) => x.id === 'seerr' && x.up)) {
    for (const x of (await seerr.issues('open').catch(() => ({ items: [] }))).items.slice(0, 10)) {
      add({ key: `problem:${x.id}`, kind: 'problem', svc: 'seerr', svcName: 'Seerr', title: `Reported: ${x.title}`, detail: `${x.who.name || 'Someone'}: ${x.message || 'no message'}`.slice(0, 200), href: `#/requests?problem=${x.id}` });
    }
  }
  for (const x of (dl && dl.items) || []) {
    if (x.state !== 'error') continue;
    add({ key: `stuck:${x.client}:${x.name}`, kind: 'stuck', svc: x.client, svcName: (byId(x.client) || {}).name || x.client, title: `Download failed: ${x.name}`, detail: 'The download client reported an error.', href: '#/downloads' });
  }
  if (ver && newer(VERSION, ver)) {
    add({ key: `update:${ver}`, kind: 'update', level: 'info', title: `SignalBox ${ver} is out`, detail: `You're on ${VERSION}. Run signalbox-update (or docker compose pull, then up -d) to update.`, href: `https://github.com/twaynick/signalbox/releases/tag/v${ver}` });
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  // Smoke, a leak or the alarm goes above everything else
  const first = (a) => (a.kind === 'danger' ? -1 : rank[a.level]);
  return { list: list.sort((a, b) => first(a) - first(b)), fine };
}

const now = cached(20000, gather);
const snap = { at: 0, list: [] };

/** Everything that needs an admin's attention, freshly checked (at most every 20 seconds). */
export async function current() {
  const list = (await now()).list.slice(0, 30).map(({ back, twin, ...a }) => a);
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
const on = () => ntfyOn() || !!svc('gotify') || push.adminsWant('alerts') || push.adminsWant('requests');

/** How many checks in a row (one a minute) something has to be wrong before it's sent. Smoke doesn't wait. */
const PATIENCE = { danger: 1, vpn: 2, node: 2, monitor: 2, stuck: 3, task: 1, health: 5 };
const LOOKS = { danger: ['rotating_light', 5], vpn: ['lock', 4], node: ['rotating_light', 4], monitor: ['rotating_light', 4], stuck: ['package', 3], task: ['floppy_disk', 4], health: ['wrench', 3] };

/** What's wrong inside the services: said once when it has lasted, and once more when it's fixed. */
async function checkInside({ list, fine }, send) {
  const wrong = new Map(list.filter((a) => PATIENCE[a.kind]).map((a) => [a.key, a]));
  const news = [];
  for (const [key, a] of wrong) {
    let w = state.watched.get(key);
    // An import that was already stuck, a backup that had already failed or something Radarr already complained about when SignalBox started isn't news, or every update would send them all again
    if (!w) { w = { n: 0, sent: ['stuck', 'task', 'health'].includes(a.kind) && !state.primed, a, gone: 0 }; state.watched.set(key, w); }
    w.n += 1;
    w.gone = 0;
    // SignalBox checks this one itself, so its own word goes first
    if (!w.sent && w.n >= PATIENCE[a.kind] + (a.twin ? 1 : 0)) { w.sent = true; news.push(a); }
  }
  const back = [];
  for (const [key, w] of state.watched) {
    if (wrong.has(key)) continue;
    w.n = 0;
    w.gone += 1;
    if (fine.has(key)) {
      if (w.sent && w.a.back) back.push(w.a);
      state.watched.delete(key);
    } else if (!w.sent || w.gone >= (w.a.kind === 'danger' ? 5 : 10)) state.watched.delete(key);
  }
  const more = { monitor: (n) => `${n} monitors are down`, stuck: (n) => `${n} downloads are stuck`, task: (n) => `${n} Proxmox tasks failed` };
  for (const kind of Object.keys(PATIENCE)) {
    const some = news.filter((a) => a.kind === kind);
    const [tag, priority] = LOOKS[kind];
    const page = kind === 'stuck' || kind === 'health' ? '#/downloads' : '#/';
    // A power cut or a full disk breaks a lot at once: that's one message, not twenty
    if (more[kind] && some.length > 3) await send({ title: more[kind](some.length), message: some.map((a) => a.title.replace(/ is down$/, '')).join(', ').slice(0, 280), priority, tags: [tag], page, tag: `many:${kind}` });
    else for (const a of some) await send({ title: a.title, message: a.detail, priority, tags: [tag], click: (links(a.svc) || {}).local || '', page: a.href, tag: a.key });
  }
  if (back.length > 3) await send({ title: `${back.length} things are working again`, message: back.map((a) => a.back).join(', ').slice(0, 280), priority: 3, tags: ['white_check_mark'], page: '#/', tag: 'many:back' });
  else for (const a of back) await send({ title: a.back, message: 'Everything there looks fine again.', priority: 3, tags: ['white_check_mark'], page: '#/', tag: a.key });
}

/** Requests waiting in Seerr, Pulsarr or Ombi that weren't there last time. SignalBox's own go to phones from requests.js. */
async function checkAsked(sendAsked) {
  for (const [source, { name, items }] of await synced.waiting()) {
    const known = state.asked.get(source);
    const ids = new Set(items.map((x) => x.id));
    // The first time a source answers, everything in it counts as known
    if (known) {
      const fresh = items.filter((x) => !known.has(x.id));
      if (fresh.length > 3) await sendAsked({ title: `${fresh.length} new requests in ${name}`, message: fresh.map((x) => x.title).join(', ').slice(0, 280), tag: `asked:${source}` });
      else for (const x of fresh) await sendAsked({ title: `${x.who || 'Someone'} asked for ${x.title}`, message: `It's waiting in ${name}. Approve or decline it on the Requests page.`, tag: `asked:${source}:${x.id}` });
    }
    state.asked.set(source, ids);
  }
  // The same for problems people report in Seerr
  if (!svc('seerr')) return;
  const { items } = await seerr.issues('open');
  const known = state.asked.get('problems');
  if (known) {
    const fresh = items.filter((x) => !known.has(x.id));
    if (fresh.length > 3) await sendAsked({ title: `${fresh.length} new problems reported in Seerr`, message: fresh.map((x) => x.title).join(', ').slice(0, 280), tag: 'problems' });
    else for (const x of fresh) await sendAsked({ title: `${x.who.name || 'Someone'} reported a problem: ${x.title}`, message: x.message.slice(0, 280) || 'They didn\'t say more.', page: `#/requests?problem=${x.id}`, tag: `problem:${x.id}` });
  }
  // Ones seen before stay known, so opening an old one again isn't news
  state.asked.set('problems', new Set([...(known || []), ...items.map((x) => x.id)]));
}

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
  now.clear(); // two checks in a row have to be two looks
  const look = await now().catch(() => null);
  if (look) {
    await current(); // the TV's toast reads this list
    await checkInside(look, send);
  }
  const extra = state.primed && look ? look.list.filter((a) => a.kind === 'disk' || a.kind === 'update') : [];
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
  await checkAsked(async (m) => {
    const a = { ...m, priority: 3, tags: ['inbox_tray'] };
    const ways = [ntfyOn() ? ntfy.publish(a) : null, svc('gotify') ? gotifySend(a) : null].filter(Boolean);
    const done = await Promise.allSettled(ways);
    for (const d of done) if (d.status === 'rejected') console.error(`[signalbox] alert not sent: ${d.reason.message}`);
    const phones = push.adminsWant('requests');
    if (phones) push.notifyAdmins('requests', { title: m.title, body: m.message, page: m.page || '#/requests', tag: m.tag }).catch(() => {});
    if (phones || done.some((d) => d.status === 'fulfilled')) sent.push(m.title);
  }).catch(() => {});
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
