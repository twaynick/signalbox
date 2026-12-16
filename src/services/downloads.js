// Download clients: SABnzbd (usenet) and qBittorrent (torrents), shown as one list.

import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); qbSid = null; };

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
  const q = await sabCall({ mode: 'queue', limit: '20' });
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
  return { client: 'qbittorrent', name: 'qBittorrent', paused, speedBps: num(info && info.dl_info_speed), items };
});

/* ---------- Together ---------- */

export async function all() {
  const jobs = [];
  if (svc('sabnzbd')) jobs.push(sabQueue());
  if (svc('qbittorrent')) jobs.push(qbQueue());
  if (!jobs.length) return { configured: false, clients: [], items: [], speedBps: 0, errors: [] };
  const parts = await Promise.allSettled(jobs);
  const clients = parts.filter((p) => p.status === 'fulfilled').map((p) => p.value);
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  const items = clients.flatMap((c) => c.items);
  const speedBps = clients.reduce((a, c) => a + c.speedBps, 0);
  const leftBytes = items.reduce((a, x) => a + (x.leftBytes || 0), 0);
  const sab = clients.find((c) => c.client === 'sabnzbd');
  const usage = sab ? await sabUsage().catch(() => null) : null;
  return {
    configured: true,
    clients: clients.map((c) => ({ client: c.client, name: c.name, paused: c.paused, speedBps: c.speedBps, count: c.items.length })),
    items,
    speedBps,
    // The numbers for the dashboard's Downloads card
    leftBytes,
    secondsLeft: speedBps > 0 && leftBytes > 0 ? Math.round(leftBytes / speedBps) : null,
    freeBytes: sab && sab.freeBytes != null ? sab.freeBytes : null,
    today: usage ? usage.today : null,
    month: usage ? usage.month : null,
    limit: sab ? { client: 'sabnzbd', pct: sab.limitPct } : null,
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
  const parts = await Promise.allSettled(jobs);
  caches.forEach((c) => c.clear());
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  if (errors.length === parts.length && errors.length) throw new UpstreamError(errors[0]);
  return { ok: true, errors };
}
