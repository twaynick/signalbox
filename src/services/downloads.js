// Download clients: SABnzbd and NZBGet (usenet), qBittorrent, Transmission and Deluge (torrents), shown as one list.

import { need, svc } from './catalog.js';
import { blockQueued, queue as arrQueue } from './arr.js';
import * as more from './clients.js';
import { blockMusic, musicQueue } from './lidarr.js';
import { isSettled, needsHelp } from '../imports.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); qbSid = null; more.clearCaches(); };
const MORE = Object.keys(more.QUEUES);
export const USENET = new Set(['sabnzbd', 'nzbget']);

/* ---------- SABnzbd ---------- */

function sabCall(params, conn, timeout = 8000) {
  const s = conn || need('sabnzbd');
  const qs = new URLSearchParams({ output: 'json', apikey: s.key || '', ...params });
  return request(`${s.url}/api?${qs}`, { service: 'SABnzbd', timeout });
}

export async function testSab(conn) {
  const q = await sabCall({ mode: 'queue', limit: '1' }, conn, 6000);
  if (q && q.error) throw new UpstreamError(`SABnzbd says: ${String(q.error).slice(0, 80)}`, 400);
  if (!q || !q.queue) throw new UpstreamError('That doesn\'t look like SABnzbd', 400);
  return { version: q.queue.version || '' };
}

// "0:05:12" or "1:02:03:04" → seconds
const hms = (t) => {
  const p = String(t || '').split(':').map(Number);
  if (p.length < 2 || p.some((n) => !Number.isFinite(n))) return null;
  while (p.length < 4) p.unshift(0);
  const [d, h, m, s] = p.slice(-4);
  return d * 86400 + h * 3600 + m * 60 + s;
};

const sabQueue = remember(1500, async () => {
  const q = await sabCall({ mode: 'queue', limit: '100' });
  const queue = q && q.queue;
  if (!queue) throw new UpstreamError('SABnzbd sent an unexpected answer');
  const paused = queue.paused === true || queue.paused === 'True' || queue.status === 'Paused';
  return {
    client: 'sabnzbd', name: 'SABnzbd', paused,
    speedBps: paused ? 0 : num(queue.kbpersec) * 1024,
    // SABnzbd reports free space in GB, for its download folder (diskspace1) and finished folder (diskspace2)
    freeBytes: queue.diskspace1 != null ? num(queue.diskspace1) * 1073741824 : null,
    limitPct: Math.max(1, Math.min(100, num(queue.speedlimit, 100) || 100)),
    items: (queue.slots || []).map((s) => ({
      client: 'sabnzbd', id: s.nzo_id, name: s.filename, percent: num(s.percentage),
      sizeBytes: num(s.mb) * 1048576, leftBytes: num(s.mbleft) * 1048576,
      secondsLeft: hms(s.timeleft), state: String(s.status || '').toLowerCase(),
    })),
  };
});

/* After the download: SABnzbd verifies, repairs, unpacks and moves each one (these sit in its history
   while they happen), then Radarr/Sonarr import it into the library. */
const PP_STAGE = {
  queued: 'Waiting to unpack', quickcheck: 'Checking', verifying: 'Verifying', repairing: 'Repairing',
  fetching: 'Fetching repair blocks', extracting: 'Unpacking', moving: 'Moving', running: 'Running script',
};
/** "Unpacking: 03/10", "Repairing: 23%" → a percentage, when the line has one. */
export function percentOf(line) {
  const pct = /(\d+(?:\.\d+)?)\s*%/.exec(line || '');
  if (pct) return Math.min(100, Math.round(Number(pct[1])));
  const frac = /(\d+)\s*\/\s*(\d+)/.exec(line || '');
  if (frac && Number(frac[2]) > 0) return Math.min(100, Math.round((Number(frac[1]) / Number(frac[2])) * 100));
  return null;
}
const sabRecent = remember(1500, async () => {
  const d = await sabCall({ mode: 'history', limit: '10' });
  return (d && d.history && d.history.slots) || [];
});
async function sabPostProcessing() {
  return (await sabRecent()).filter((x) => PP_STAGE[String(x.status || '').toLowerCase()]).map((x) => ({
    client: 'sabnzbd', id: String(x.nzo_id || ''), name: String(x.name || ''), stage: PP_STAGE[String(x.status).toLowerCase()],
    detail: String(x.action_line || '').slice(0, 160), percent: percentOf(x.action_line), sizeBytes: num(x.bytes),
  }));
}
const IMPORT_STATE = { importpending: 'Waiting to import', importing: 'Importing', importblocked: 'Needs a manual import', failedpending: 'Import failed' };
async function importsNow() {
  const kinds = [svc('radarr') ? 'movie' : null, svc('sonarr') ? 'show' : null].filter(Boolean);
  const parts = await Promise.allSettled(kinds.map((k) => arrQueue(k)));
  const out = [];
  parts.forEach((p, i) => {
    if (p.status !== 'fulfilled') return;
    const seen = new Set();
    for (const r of p.value) {
      const stage = IMPORT_STATE[r.state];
      const key = r.downloadId || r.title;
      if (!stage || seen.has(key) || isSettled(r)) continue; // a season pack is one download, listed once per episode
      seen.add(key);
      const problem = r.health === 'warning' || r.health === 'error' || r.state === 'importblocked' || r.state === 'failedpending';
      out.push({ client: kinds[i] === 'movie' ? 'radarr' : 'sonarr', name: r.title, by: kinds[i] === 'movie' ? 'Radarr' : 'Sonarr', stage, problem, detail: String(r.problem || '').slice(0, 160), ...(r.queueId && needsHelp(r) ? { queueId: r.queueId } : {}) });
    }
  });
  if (svc('lidarr')) {
    const seen = new Set();
    for (const r of await musicQueue().catch(() => [])) {
      const stage = IMPORT_STATE[r.state];
      if (!stage || seen.has(r.title)) continue; // an album is one download, listed once per track
      seen.add(r.title);
      out.push({ client: 'lidarr', name: r.title, by: 'Lidarr', stage, problem: r.problem != null && r.problem !== '' || r.state === 'importblocked' || r.state === 'failedpending', detail: String(r.problem || '').slice(0, 160) });
    }
  }
  // The ones that wait for a person first: they'd never leave the list by themselves
  return out.sort((a, b) => Number(b.problem) - Number(a.problem)).slice(0, 20);
}

/** Data downloaded today and this month (SABnzbd counts these itself). */
const sabUsage = remember(60000, async () => {
  const st = await sabCall({ mode: 'server_stats' });
  return { today: num(st && st.day), month: num(st && st.month) };
});

/** SABnzbd's "Maximum line speed": percentage limits mean nothing without it. */
const sabLineSpeed = remember(5 * 60000, async () => {
  const c = await sabCall({ mode: 'get_config', section: 'misc', keyword: 'bandwidth_max' });
  const misc = (c && c.config && c.config.misc) || {};
  return String(misc.bandwidth_max || '').trim();
});

/* ---------- qBittorrent ---------- */

let qbSid = null;

async function qbFetch(path, { method = 'GET', form, conn, retry = true, timeout = 8000 } = {}) {
  const s = conn || need('qbittorrent');
  const headers = { Accept: 'application/json' };
  if (qbSid && !conn) headers.Cookie = qbSid;
  if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  let res;
  try {
    res = await fetch(`${s.url}/api/v2${path}`, { method, headers, body: form ? new URLSearchParams(form) : undefined, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`qBittorrent ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  if ((res.status === 401 || res.status === 403) && retry && path !== '/auth/login') {
    const sid = await qbLogin(s);
    if (conn) return qbFetchWith(sid, s, path, { method, form, timeout });
    qbSid = sid;
    return qbFetch(path, { method, form, retry: false, timeout });
  }
  return res;
}

async function qbFetchWith(sid, s, path, { method, form, timeout }) {
  const headers = { Accept: 'application/json', ...(sid ? { Cookie: sid } : {}) };
  if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  return fetch(`${s.url}/api/v2${path}`, { method, headers, body: form ? new URLSearchParams(form) : undefined, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
}

async function qbLogin(s) {
  if (!s.username && !s.password) throw new UpstreamError('qBittorrent wants a username and password', 400);
  let res;
  try {
    res = await fetch(`${s.url}/api/v2/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: s.username || '', password: s.password || '' }), signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new UpstreamError('qBittorrent is unreachable', 504);
  }
  const text = await res.text();
  if (res.status === 403) throw new UpstreamError('qBittorrent has locked out this address after too many wrong passwords. Wait a while, then try again.', 400);
  if (!res.ok || !/ok/i.test(text)) throw new UpstreamError('qBittorrent didn\'t accept that username and password', 400);
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
  const pair = (cookies.find((c) => /SID=/i.test(c)) || '').split(';')[0];
  if (!pair) throw new UpstreamError('qBittorrent signed in but sent no session', 502);
  return pair;
}

async function qbJson(path, opts) {
  const res = await qbFetch(path, opts);
  if (!res.ok) throw new UpstreamError(`qBittorrent answered ${res.status}`, 502);
  const text = await res.text();
  try { return JSON.parse(text); } catch { return text; }
}

export async function testQb(conn) {
  const res = await qbFetch('/app/version', { conn });
  if (res.status === 403 || res.status === 401) throw new UpstreamError('qBittorrent wants a username and password', 400);
  if (!res.ok) throw new UpstreamError(`qBittorrent answered ${res.status}`, 400);
  const v = (await res.text()).trim();
  if (!/^v?\d/.test(v)) throw new UpstreamError('That doesn\'t look like qBittorrent', 400);
  return { version: v };
}

const DONE = /^(uploading|stalledup|pausedup|stoppedup|queuedup|forcedup|checkingup)$/i;
const QB_STATE = {
  downloading: 'downloading', forceddl: 'downloading', metadl: 'getting info', forcedmetadl: 'getting info', stalleddl: 'stalled',
  pauseddl: 'paused', stoppeddl: 'paused', queueddl: 'queued', checkingdl: 'checking', checkingresumedata: 'checking',
  allocating: 'allocating', moving: 'moving', error: 'error', missingfiles: 'missing files',
};

const qbQueue = remember(1500, async () => {
  const [list, info] = await Promise.all([
    qbJson('/torrents/info?filter=all&sort=added_on&reverse=true&limit=60'),
    qbJson('/transfer/info').catch(() => ({})),
  ]);
  const items = (Array.isArray(list) ? list : []).filter((t) => !DONE.test(t.state || '') && num(t.progress) < 1).map((t) => {
    const eta = num(t.eta, -1);
    return {
      client: 'qbittorrent', id: t.hash, name: t.name, percent: Math.floor(num(t.progress) * 1000) / 10,
      sizeBytes: num(t.size), leftBytes: num(t.amount_left), speedBps: num(t.dlspeed),
      secondsLeft: eta >= 0 && eta < 8640000 ? eta : null,
      state: QB_STATE[String(t.state || '').toLowerCase()] || String(t.state || ''),
    };
  });
  const paused = items.length > 0 && items.every((t) => t.state === 'paused');
  // Finished torrents being moved to their final folder or checked
  const post = (Array.isArray(list) ? list : []).filter((t) => /^(moving|checkingup|checkingresumedata)$/i.test(t.state || '') && num(t.progress) >= 1)
    .map((t) => ({ client: 'qbittorrent', id: String(t.hash || ''), name: t.name, stage: /moving/i.test(t.state) ? 'Moving' : 'Checking', detail: '', percent: null, sizeBytes: num(t.size) }));
  return { client: 'qbittorrent', name: 'qBittorrent', paused, speedBps: num(info && info.dl_info_speed), items, post };
});

/* ---------- Together ---------- */

/** Finished downloads the clients are still unpacking, repairing or moving, for Watchlist on the web and the TV.
 *  Quietly empty when a client doesn't answer: Watchlist then just says "Almost ready". */
export async function postStages() {
  const jobs = [];
  if (svc('sabnzbd')) jobs.push(sabPostProcessing());
  if (svc('qbittorrent')) jobs.push(qbQueue().then((q) => q.post));
  for (const id of MORE) if (svc(id)) jobs.push(more.QUEUES[id]().then((q) => q.post));
  const parts = await Promise.allSettled(jobs);
  return parts.filter((p) => p.status === 'fulfilled').flatMap((p) => p.value);
}

/** What every client is downloading right now, with its own speed, so Watchlist can show live numbers
 *  instead of Radarr/Sonarr's copy (they only ask the clients about once a minute).
 *  Usenet clients only give one speed for everything, so it goes to the item that's downloading. */
export async function liveItems() {
  const jobs = [];
  if (svc('sabnzbd')) jobs.push(sabQueue());
  if (svc('qbittorrent')) jobs.push(qbQueue());
  for (const id of MORE) if (svc(id)) jobs.push(more.QUEUES[id]());
  const parts = await Promise.allSettled(jobs);
  return parts.filter((p) => p.status === 'fulfilled').flatMap(({ value: c }) => {
    const active = c.items.find((x) => /^(downloading|grabbing|fetching)/.test(String(x.state || '').toLowerCase())) || (USENET.has(c.client) ? c.items[0] : null);
    return c.items.map((x) => ({ ...x, speedBps: x.speedBps != null ? x.speedBps : (x === active && !c.paused ? c.speedBps : 0) }));
  });
}

export async function all() {
  const jobs = [];
  if (svc('sabnzbd')) jobs.push(sabQueue());
  if (svc('qbittorrent')) jobs.push(qbQueue());
  for (const id of MORE) if (svc(id)) jobs.push(more.QUEUES[id]());
  if (!jobs.length) return { configured: false, clients: [], items: [], speedBps: 0, errors: [] };
  const parts = await Promise.allSettled(jobs);
  const clients = parts.filter((p) => p.status === 'fulfilled').map((p) => p.value);
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  const items = clients.flatMap((c) => c.items);
  const speedBps = clients.reduce((a, c) => a + c.speedBps, 0);
  const leftBytes = items.reduce((a, x) => a + (x.leftBytes || 0), 0);
  const sab = clients.find((c) => c.client === 'sabnzbd');
  const nzb = clients.find((c) => c.client === 'nzbget' && c.today != null);
  const [usage, sabPost, imports, wanted] = await Promise.all([
    sab ? sabUsage().catch(() => null) : null,
    sab ? sabPostProcessing().catch(() => []) : [],
    importsNow().catch(() => []),
    tracked(),
  ]);
  return {
    configured: true,
    clients: clients.map((c) => ({ client: c.client, name: c.name, paused: c.paused, speedBps: c.speedBps, count: c.items.length })),
    items: items.map((x) => withActions(x, wanted, queueActions(x))),
    speedBps,
    // The numbers for the dashboard's Downloads card
    leftBytes,
    secondsLeft: speedBps > 0 && leftBytes > 0 ? Math.round(leftBytes / speedBps) : null,
    freeBytes: (clients.find((c) => c.freeBytes != null) || {}).freeBytes ?? null,
    // Data used: SABnzbd and NZBGet count it themselves
    today: usage || nzb ? (usage ? usage.today : 0) + (nzb ? nzb.today || 0 : 0) : null,
    month: usage || nzb ? (usage ? usage.month : 0) + (nzb ? nzb.month || 0 : 0) : null,
    limit: sab ? { client: 'sabnzbd', pct: sab.limitPct } : null,
    // Downloaded, not in the library yet: unpacking and moving, then Radarr/Sonarr importing
    postProcessing: [...sabPost, ...clients.flatMap((c) => c.post || [])].map((x) => withActions(x, wanted, USENET.has(x.client) && x.id ? ['stop'] : [])),
    imports,
    errors,
  };
}

/** Speed limit buttons: Full, 50% or 25% of SABnzbd's maximum line speed. */
export async function setLimit(pct) {
  pct = Number(pct);
  if (![100, 50, 25].includes(pct)) throw new UpstreamError('Pick Full, 50% or 25%', 400);
  if (!svc('sabnzbd')) throw new UpstreamError('Speed limits work with SABnzbd, which isn\'t connected', 400);
  if (pct < 100 && !(await sabLineSpeed())) {
    throw new UpstreamError('Set "Maximum line speed" in SABnzbd (Settings → General) first, so 50% has something to be half of.', 400);
  }
  const r = await sabCall({ mode: 'config', name: 'speedlimit', value: String(pct) });
  if (r && r.error) throw new UpstreamError(`SABnzbd says: ${String(r.error).slice(0, 80)}`, 502);
  caches.forEach((c) => c.clear());
  return { ok: true, pct, message: pct === 100 ? 'Downloads at full speed' : `Downloads limited to ${pct}%` };
}

export async function pauseAll(paused) {
  const jobs = [];
  if (svc('sabnzbd')) jobs.push(sabCall({ mode: paused ? 'pause' : 'resume' }));
  if (svc('qbittorrent')) {
    jobs.push((async () => {
      // qBittorrent 5 renamed pause/resume to stop/start
      const v5 = paused ? '/torrents/stop' : '/torrents/start';
      const v4 = paused ? '/torrents/pause' : '/torrents/resume';
      let res = await qbFetch(v5, { method: 'POST', form: { hashes: 'all' } });
      if (res.status === 404) res = await qbFetch(v4, { method: 'POST', form: { hashes: 'all' } });
      if (!res.ok) throw new UpstreamError(`qBittorrent answered ${res.status}`);
    })());
  }
  for (const id of MORE) if (svc(id)) jobs.push(more.PAUSE[id](paused));
  const parts = await Promise.allSettled(jobs);
  caches.forEach((c) => c.clear());
  more.clearCaches();
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  if (errors.length === parts.length && errors.length) throw new UpstreamError(errors[0]);
  return { ok: true, errors };
}

/* ---------- One download at a time: pause, move up, remove, stop unpacking, retry ---------- */

const NAMES = { sabnzbd: 'SABnzbd', nzbget: 'NZBGet', qbittorrent: 'qBittorrent', transmission: 'Transmission', deluge: 'Deluge', rtorrent: 'rTorrent', jdownloader: 'JDownloader' };
// These can delete a torrent's (or a link's) files along with it. rTorrent only forgets the torrent.
const DELETES_FILES = new Set(['qbittorrent', 'transmission', 'deluge', 'jdownloader']);

function queueActions(x) {
  if (!x.id) return [];
  if (x.client === 'jdownloader') return ['remove']; // it only pauses everything at once
  const held = x.held ?? /^(paused|error|missing files)$/.test(x.state);
  return [held ? 'resume' : 'pause', ...(x.client === 'rtorrent' ? [] : ['top']), 'remove'];
}
const historyActions = (x) => (!x.id ? [] : !x.ok && USENET.has(x.client) ? ['retry', 'remove'] : ['remove']);

/** What Radarr, Sonarr and Lidarr are waiting for, by download id and by name. Quietly empty when they don't answer. */
async function tracked() {
  const apps = [['radarr', 'Radarr', () => arrQueue('movie')], ['sonarr', 'Sonarr', () => arrQueue('show')], ['lidarr', 'Lidarr', () => musicQueue()]].filter(([id]) => svc(id));
  const found = new Map();
  const parts = await Promise.allSettled(apps.map(([, , get]) => get()));
  parts.forEach((p, i) => {
    if (p.status !== 'fulfilled') return;
    for (const r of p.value) {
      if (!r.queueId || r.unknown) continue;
      const hit = { app: apps[i][0], name: apps[i][1], queueId: r.queueId };
      for (const k of [r.downloadId && `id:${r.downloadId.toLowerCase()}`, r.title && `name:${r.title}`]) if (k && !found.has(k)) found.set(k, hit);
    }
  });
  return found;
}
const trackerOf = (x, wanted) => wanted.get(`id:${String(x.id || '').toLowerCase()}`) || wanted.get(`name:${x.name}`) || null;

/** `can`: the buttons it gets. `by`: the app that asked for it, which can also block it and look for another. */
function withActions({ held, ...x }, wanted, can) {
  const t = can.includes('remove') ? trackerOf(x, wanted) : null;
  return { ...x, can: t ? [...can, 'replace'] : can, by: t ? t.name : null, files: can.includes('remove') && DELETES_FILES.has(x.client) };
}

const refresh = () => { caches.forEach((c) => c.clear()); more.refresh(); };
const queueOf = (client) => (client === 'sabnzbd' ? sabQueue() : client === 'qbittorrent' ? qbQueue() : more.QUEUES[client]());

/** The download as the client has it right now, so a tap on an old screen can't hit something else (or everything). */
async function findNow(client, id, where) {
  if (where === 'history') return (await historyOf(client, 2000)).find((x) => x.id === id);
  const q = await queueOf(client);
  if (where === 'post') return (client === 'sabnzbd' ? await sabPostProcessing() : q.post).find((x) => x.id === id);
  return q.items.find((x) => x.id === id);
}

async function sabAct(act, item) {
  const value = item.id;
  let r;
  if (act === 'pause' || act === 'resume') r = await sabCall({ mode: 'queue', name: act, value });
  else if (act === 'top') r = await sabCall({ mode: 'switch', value, value2: '0' });
  else if (act === 'remove') r = await sabCall({ mode: 'queue', name: 'delete', value, del_files: '1' }, null, 20000);
  else if (act === 'retry') r = await sabCall({ mode: 'retry', value }, null, 20000);
  // Still waiting to be unpacked: take it out. Already being unpacked: stop that, and SABnzbd files it under failed.
  else if (act === 'stop' && item.stage !== PP_STAGE.queued) r = await sabCall({ mode: 'cancel_pp', value }, null, 20000);
  else r = await sabCall({ mode: 'history', name: 'delete', value, ...(act === 'stop' || !item.ok ? { del_files: '1' } : {}) }, null, 20000);
  if (r && (r.error || r.status === false)) throw new UpstreamError(r.error ? `SABnzbd says: ${String(r.error).slice(0, 80)}` : 'SABnzbd couldn\'t do that. It may have just finished.', 502);
}

async function qbAct(act, item, files) {
  const post = async (path, form = {}) => qbFetch(`/torrents/${path}`, { method: 'POST', form: { hashes: item.id, ...form }, timeout: 20000 });
  let res;
  if (act === 'remove') res = await post('delete', { deleteFiles: files ? 'true' : 'false' });
  else if (act === 'top') res = await post('topPrio');
  else {
    res = await post(act === 'pause' ? 'stop' : 'start'); // qBittorrent 5's names
    if (res.status === 404) res = await post(act);
  }
  if (act === 'top' && res.status === 409) throw new UpstreamError('Turn on "Torrent Queueing" in qBittorrent (Options → BitTorrent) to move downloads up.', 409);
  if (!res.ok) throw new UpstreamError(`qBittorrent answered ${res.status}`, 502);
}

/** Do one thing to one download. `where`: queue (default), post (unpacking) or history. */
export async function act(b) {
  const client = String(b.client || '');
  const id = String(b.id || '');
  const what = String(b.act || '');
  const where = ['post', 'history'].includes(b.where) ? b.where : 'queue';
  if (!NAMES[client] || !svc(client)) throw new UpstreamError('That download client isn\'t connected', 400);
  if (!/^[\w-]{1,80}$/.test(id)) throw new UpstreamError('Bad id', 400);
  refresh();
  const item = await findNow(client, id, where);
  if (!item) throw new UpstreamError(where === 'queue' ? 'That one isn\'t in the queue any more. It may have just finished.' : 'That one isn\'t there any more.', 409);
  const allowed = where === 'queue' ? [...queueActions(item), 'pause', 'resume'].filter((a) => client !== 'jdownloader' || a === 'remove') : where === 'post' ? (USENET.has(client) ? ['stop'] : []) : historyActions(item);
  const removes = what === 'remove' || what === 'replace';
  if (!allowed.includes(what === 'replace' ? 'remove' : what)) throw new UpstreamError(`${NAMES[client]} can't do that from here`, 400);
  // Leaving the queue takes the half-finished files along. From History they stay, unless asked.
  const files = removes && DELETES_FILES.has(client) && (where === 'queue' || b.files === true);
  let message;
  try {
    let searching = true;
    let app = null;
    if (what === 'replace') {
      app = trackerOf(item, await tracked());
      if (!app) throw new UpstreamError('Radarr or Sonarr isn\'t keeping track of this one any more, so it can only be removed.', 409);
      searching = app.app === 'lidarr' ? await blockMusic(app.queueId) : await blockQueued(app.app === 'radarr' ? 'movie' : 'show', app.queueId);
      more.refresh();
      caches.forEach((c) => c.clear());
    }
    // They take it out of the client themselves; this is for when the client still has it
    if (what !== 'replace' || await findNow(client, id, where).catch(() => null)) {
      const doing = what === 'replace' ? 'remove' : what;
      if (client === 'sabnzbd') await sabAct(doing === 'remove' && where === 'history' ? 'forget' : doing, item);
      else if (client === 'qbittorrent') await qbAct(doing, item, files);
      else await more.ACT[client](doing === 'remove' && where === 'history' && client === 'nzbget' ? 'forget' : doing, id, files);
    }
    message = {
      pause: 'Paused', resume: 'Resumed', top: 'Moved to the top', stop: 'Stopped', retry: 'Downloading it again',
      remove: where === 'history' ? 'Removed from history' : 'Removed from the queue',
      replace: app && (searching ? `Removed. ${app.name} is looking for another one` : `Removed and blocked. ${app.name} won't search by itself because "Redownload Failed" is off in its settings`),
    }[what];
  } finally { refresh(); }
  return { ok: true, message, name: item.name };
}

/* ---------- History: what finished (or failed), newest first, from both clients ---------- */

/** One client's finished and failed downloads, newest first. */
async function historyOf(client, n, want = 'all') {
  const lots = Math.min(2000, n * (want === 'all' ? 1 : 3) + 20);
  if (client === 'sabnzbd') {
    const d = await sabCall({ mode: 'history', start: '0', limit: String(lots), ...(want === 'failed' ? { failed_only: '1' } : {}) }, null, 15000);
    return ((d && d.history && d.history.slots) || []).filter((x) => !PP_STAGE[String(x.status || '').toLowerCase()]).map((x) => ({
      client: 'sabnzbd', id: String(x.nzo_id || ''), name: String(x.name || ''), ok: String(x.status) === 'Completed', status: String(x.status || ''),
      message: String(x.fail_message || '').slice(0, 200), sizeBytes: num(x.bytes), finishedAt: num(x.completed) * 1000,
      seconds: num(x.download_time) || null, category: String(x.category || ''),
    }));
  }
  if (client === 'qbittorrent') {
    const list = await qbJson(`/torrents/info?filter=completed&sort=completion_on&reverse=true&limit=${Math.min(2000, n + 20)}`);
    return (Array.isArray(list) ? list : []).filter((t) => num(t.completion_on) > 0 && !/^(moving|checking)/i.test(t.state || '')).map((t) => ({
      client: 'qbittorrent', id: String(t.hash || ''), name: String(t.name || ''), ok: !/error|missing/i.test(t.state || ''), status: String(t.state || ''),
      message: /error|missing/i.test(t.state || '') ? 'qBittorrent reports a problem with the files' : '', sizeBytes: num(t.size),
      finishedAt: num(t.completion_on) * 1000, seconds: num(t.completion_on) && num(t.added_on) ? num(t.completion_on) - num(t.added_on) : null, category: String(t.category || ''),
    }));
  }
  return more.HISTORY[client](lots);
}

export async function history(q) {
  const limit = Math.max(1, Math.min(200, Math.floor(num(q.get('limit'), 30)) || 30));
  const offset = Math.max(0, Math.min(2000, Math.floor(num(q.get('offset')))));
  const want = q.get('status') === 'failed' ? 'failed' : q.get('status') === 'done' ? 'done' : 'all';
  const n = offset + limit;
  const jobs = Object.keys(NAMES).filter((id) => svc(id)).map((id) => historyOf(id, n, want).then((items) => ({ items })));
  if (!jobs.length) return { configured: false, items: [], total: 0, errors: [] };
  const parts = await Promise.allSettled(jobs);
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  let items = parts.filter((p) => p.status === 'fulfilled').flatMap((p) => p.value.items);
  if (want === 'failed') items = items.filter((x) => !x.ok);
  if (want === 'done') items = items.filter((x) => x.ok);
  items.sort((a, b) => b.finishedAt - a.finishedAt);
  const [usage, wanted] = await Promise.all([svc('sabnzbd') ? sabUsage().catch(() => null) : null, tracked()]);
  return {
    configured: true, offset, items: items.slice(offset, offset + limit).map((x) => withActions(x, wanted, historyActions(x))), more: items.length > offset + limit,
    today: usage ? usage.today : null, month: usage ? usage.month : null, errors,
  };
}
