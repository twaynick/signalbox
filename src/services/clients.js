// More download clients: Transmission and Deluge (torrents) and NZBGet (usenet).
// Each one gives downloads.js the same shape as SABnzbd and qBittorrent:
//   queue()    → { client, name, paused, speedBps, freeBytes?, today?, month?, items, post }
//   pause(bool), history(n) → [{ client, name, ok, status, message, sizeBytes, finishedAt, seconds, category }]

import { need } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); trSession = null; delugeCookie = null; };

const basic = (s) => (s.username || s.password ? { Authorization: `Basic ${Buffer.from(`${s.username || ''}:${s.password || ''}`).toString('base64')}` } : {});

async function post(name, url, { headers = {}, body, timeout = 8000 }) {
  try {
    return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`${name} ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
}
async function jsonOf(name, res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new UpstreamError(`That doesn't look like ${name}`, 502); }
}

/* ---------- Transmission ----------
   The RPC that works on Transmission 2.x, 3.x and 4.x. (4.1 added JSON-RPC 2.0 with snake_case names and
   still answers this one.) Every client must echo the X-Transmission-Session-Id it gets back with a 409. */

let trSession = null;
const trUrl = (s) => (/\/rpc$/.test(s.url) ? s.url : `${s.url}/transmission/rpc`);

async function trCall(method, args = {}, conn = null, timeout = 8000) {
  const s = conn || need('transmission');
  let session = conn ? null : trSession;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await post('Transmission', trUrl(s), { headers: { ...basic(s), ...(session ? { 'X-Transmission-Session-Id': session } : {}) }, body: { method, arguments: args }, timeout });
    if (res.status === 409) {
      session = res.headers.get('x-transmission-session-id');
      if (!conn) trSession = session;
      if (!session) break;
      continue;
    }
    if (res.status === 401) throw new UpstreamError('Transmission didn\'t accept that username and password', 400);
    if (res.status === 403) throw new UpstreamError('Transmission refused this address. Add SignalBox\'s IP to its rpc-whitelist (or turn the whitelist off).', 400);
    if (!res.ok) throw new UpstreamError(`Transmission answered ${res.status}`, 502);
    const d = await jsonOf('Transmission', res);
    if (d.result !== 'success') throw new UpstreamError(`Transmission says: ${String(d.result || 'error').slice(0, 80)}`, 502);
    return d.arguments || {};
  }
  throw new UpstreamError('That doesn\'t look like Transmission', 400);
}

export async function testTransmission(conn) {
  const a = await trCall('session-get', {}, conn, 6000);
  if (!a.version) throw new UpstreamError('That doesn\'t look like Transmission', 400);
  return { version: String(a.version).split(' ')[0] };
}

const TR_STATE = { 0: 'paused', 1: 'queued', 2: 'checking', 3: 'queued', 4: 'downloading', 5: 'queued', 6: 'seeding' };
const TR_FIELDS = ['id', 'hashString', 'name', 'status', 'percentDone', 'rateDownload', 'eta', 'totalSize', 'sizeWhenDone', 'leftUntilDone', 'error', 'errorString', 'doneDate', 'addedDate', 'downloadDir', 'uploadRatio'];
const trTorrents = remember(1500, async () => (await trCall('torrent-get', { fields: TR_FIELDS })).torrents || []);
const trDir = remember(5 * 60000, async () => (await trCall('session-get', {}))['download-dir'] || '');

export const transmissionQueue = remember(1500, async () => {
  const [list, stats, dir] = await Promise.all([trTorrents(), trCall('session-stats').catch(() => ({})), trDir().catch(() => '')]);
  const free = dir ? await trCall('free-space', { path: dir }).catch(() => null) : null;
  const items = list.filter((t) => num(t.leftUntilDone) > 0 || num(t.percentDone) < 1).map((t) => {
    const eta = num(t.eta, -1);
    return {
      client: 'transmission', id: String(t.hashString || t.id), name: String(t.name || ''), percent: Math.floor(num(t.percentDone) * 1000) / 10,
      sizeBytes: num(t.sizeWhenDone || t.totalSize), leftBytes: num(t.leftUntilDone), speedBps: num(t.rateDownload),
      secondsLeft: eta >= 0 ? eta : null, state: t.error ? 'error' : TR_STATE[t.status] || 'queued',
    };
  });
  const post = list.filter((t) => t.status === 2 && num(t.percentDone) >= 1)
    .map((t) => ({ client: 'transmission', id: String(t.hashString || ''), name: String(t.name || ''), stage: 'Checking', detail: '', percent: null, sizeBytes: num(t.totalSize) }));
  return {
    client: 'transmission', name: 'Transmission', paused: items.length > 0 && items.every((t) => t.state === 'paused'),
    speedBps: num(stats.downloadSpeed), freeBytes: free && free['size-bytes'] != null ? num(free['size-bytes']) : null, items, post,
  };
});

export async function transmissionPause(paused) {
  await trCall(paused ? 'torrent-stop' : 'torrent-start', {}); // no ids = every torrent
  caches.forEach((c) => c.clear());
}

export async function transmissionHistory(n) {
  return (await trTorrents()).filter((t) => num(t.doneDate) > 0 && num(t.percentDone) >= 1).sort((a, b) => b.doneDate - a.doneDate).slice(0, n).map((t) => ({
    client: 'transmission', name: String(t.name || ''), ok: !t.error, status: t.error ? 'Error' : TR_STATE[t.status] === 'seeding' ? 'Seeding' : 'Completed',
    message: t.error ? String(t.errorString || '').slice(0, 200) : '', sizeBytes: num(t.sizeWhenDone || t.totalSize), finishedAt: num(t.doneDate) * 1000,
    seconds: num(t.addedDate) ? num(t.doneDate) - num(t.addedDate) : null, category: String(t.downloadDir || '').split('/').filter(Boolean).pop() || '',
  }));
}

/* ---------- Deluge (Web UI, /json) ----------
   Sign in with the Web UI password, then make sure the Web UI is connected to a daemon. */

let delugeCookie = null;
let rpcId = 0;

async function delugeRaw(s, cookie, method, params, timeout) {
  const res = await post('Deluge', `${s.url}/json`, { headers: cookie ? { Cookie: cookie } : {}, body: { method, params, id: ++rpcId }, timeout });
  if (!res.ok) throw new UpstreamError(`Deluge answered ${res.status}`, 502);
  return { res, d: await jsonOf('Deluge', res) };
}

async function delugeLogin(s) {
  const { res, d } = await delugeRaw(s, null, 'auth.login', [s.password || ''], 8000);
  if (d.result !== true) throw new UpstreamError('Deluge didn\'t accept that password', 400);
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') || ''];
  const pair = (cookies.find((c) => /_session_id=/.test(c)) || '').split(';')[0];
  if (!pair) throw new UpstreamError('Deluge signed in but sent no session', 502);
  // The Web UI can run without a daemon attached: connect to the first one it knows
  const { d: conn } = await delugeRaw(s, pair, 'web.connected', [], 8000);
  if (conn.result !== true) {
    const { d: hosts } = await delugeRaw(s, pair, 'web.get_hosts', [], 8000);
    const first = (hosts.result || [])[0];
    if (!first) throw new UpstreamError('Deluge\'s Web UI isn\'t connected to a Deluge daemon. Open the Web UI once and connect it.', 400);
    await delugeRaw(s, pair, 'web.connect', [first[0]], 10000);
  }
  return pair;
}

async function delugeCall(method, params = [], conn = null, timeout = 8000) {
  const s = conn || need('deluge');
  let cookie = conn ? await delugeLogin(s) : delugeCookie || (delugeCookie = await delugeLogin(s));
  let { d } = await delugeRaw(s, cookie, method, params, timeout);
  if (d.error && /auth/i.test(String(d.error.message || '')) && !conn) {
    cookie = delugeCookie = await delugeLogin(s);
    ({ d } = await delugeRaw(s, cookie, method, params, timeout));
  }
  if (d.error) throw new UpstreamError(`Deluge says: ${String(d.error.message || 'error').slice(0, 80)}`, 502);
  return d.result;
}

export async function testDeluge(conn) {
  const v = await delugeCall('daemon.info', [], conn, 6000).catch(() => null);
  if (v == null) {
    const ui = await delugeCall('web.update_ui', [['name'], {}], conn, 6000);
    if (!ui || !ui.stats) throw new UpstreamError('That doesn\'t look like Deluge', 400);
    return { version: '' };
  }
  return { version: String(v) };
}

const DL_FIELDS = ['name', 'state', 'progress', 'download_payload_rate', 'eta', 'total_wanted', 'total_done', 'time_added', 'completed_time', 'save_path', 'message', 'label'];
const delugeUi = remember(1500, () => delugeCall('web.update_ui', [DL_FIELDS, {}]));

export const delugeQueue = remember(1500, async () => {
  const ui = (await delugeUi()) || {};
  const all = Object.entries(ui.torrents || {});
  const items = all.filter(([, t]) => num(t.progress) < 100).map(([hash, t]) => {
    const eta = num(t.eta, 0);
    const st = String(t.state || '').toLowerCase();
    return {
      client: 'deluge', id: hash, name: String(t.name || ''), percent: Math.floor(num(t.progress) * 10) / 10,
      sizeBytes: num(t.total_wanted), leftBytes: Math.max(0, num(t.total_wanted) - num(t.total_done)), speedBps: num(t.download_payload_rate),
      secondsLeft: eta > 0 ? eta : null, state: st,
    };
  });
  const post = all.filter(([, t]) => /^(moving|checking)$/i.test(t.state || '') && num(t.progress) >= 100)
    .map(([hash, t]) => ({ client: 'deluge', id: hash, name: String(t.name || ''), stage: /moving/i.test(t.state) ? 'Moving' : 'Checking', detail: '', percent: null, sizeBytes: num(t.total_wanted) }));
  const stats = ui.stats || {};
  return {
    client: 'deluge', name: 'Deluge', paused: items.length > 0 && items.every((t) => t.state === 'paused'),
    speedBps: num(stats.download_rate), freeBytes: stats.free_space != null && num(stats.free_space) >= 0 ? num(stats.free_space) : null, items, post,
  };
});

export async function delugePause(paused) {
  const ids = Object.keys(((await delugeUi()) || {}).torrents || {});
  if (!ids.length) return;
  // Deluge 2 names them pause_torrents/resume_torrents; 1.3 used the singular
  const [two, one] = paused ? ['core.pause_torrents', 'core.pause_torrent'] : ['core.resume_torrents', 'core.resume_torrent'];
  try { await delugeCall(two, [ids]); } catch { await delugeCall(one, [ids]); }
  caches.forEach((c) => c.clear());
}

export async function delugeHistory(n) {
  const ui = (await delugeUi()) || {};
  return Object.values(ui.torrents || {}).filter((t) => num(t.progress) >= 100).sort((a, b) => num(b.completed_time || b.time_added) - num(a.completed_time || a.time_added)).slice(0, n).map((t) => ({
    client: 'deluge', name: String(t.name || ''), ok: !/error/i.test(t.state || ''), status: String(t.state || ''),
    message: /error/i.test(t.state || '') ? String(t.message || '').slice(0, 200) : '', sizeBytes: num(t.total_wanted),
    finishedAt: num(t.completed_time || t.time_added) * 1000, seconds: num(t.completed_time) && num(t.time_added) ? num(t.completed_time) - num(t.time_added) : null, category: String(t.label || ''),
  }));
}

/* ---------- NZBGet (JSON-RPC, positional params, HTTP basic auth) ---------- */

async function nzbCall(method, params = [], conn = null, timeout = 8000) {
  const s = conn || need('nzbget');
  const res = await post('NZBGet', `${s.url}/jsonrpc`, { headers: basic(s), body: { method, params }, timeout });
  if (res.status === 401) throw new UpstreamError('NZBGet didn\'t accept that username and password', 400);
  if (!res.ok) throw new UpstreamError(`NZBGet answered ${res.status}`, 502);
  const d = await jsonOf('NZBGet', res);
  if (d.error) throw new UpstreamError(`NZBGet says: ${String(d.error.message || d.error).slice(0, 80)}`, 502);
  return d.result;
}
const big = (o, name) => (o[`${name}Hi`] != null || o[`${name}Lo`] != null ? num(o[`${name}Hi`]) * 4294967296 + num(o[`${name}Lo`]) : null);
const mb = (v) => num(v) * 1048576;

export async function testNzbget(conn) {
  const v = await nzbCall('version', [], conn, 6000);
  if (typeof v !== 'string' || !v) throw new UpstreamError('That doesn\'t look like NZBGet', 400);
  return { version: v };
}

const NZB_PP = {
  PP_QUEUED: 'Waiting to unpack', LOADING_PARS: 'Repairing', VERIFYING_SOURCES: 'Verifying', REPAIRING: 'Repairing', VERIFYING_REPAIRED: 'Verifying',
  RENAMING: 'Renaming', UNPACKING: 'Unpacking', MOVING: 'Moving', POST_UNPACK_RENAMING: 'Renaming', POST_DOWNLOAD_RENAMING: 'Renaming', EXECUTING_SCRIPT: 'Running script', PP_FINISHED: 'Finishing',
};
const nzbStatus = remember(1500, () => nzbCall('status'));
const nzbGroups = remember(1500, () => nzbCall('listgroups', [0]));

export const nzbgetQueue = remember(1500, async () => {
  const [st, groups] = await Promise.all([nzbStatus(), nzbGroups()]);
  const speed = big(st, 'DownloadRate') ?? num(st.DownloadRate);
  const list = Array.isArray(groups) ? groups : [];
  const items = list.filter((g) => !NZB_PP[g.Status]).map((g) => {
    const size = big(g, 'FileSize') ?? mb(g.FileSizeMB);
    const left = big(g, 'RemainingSize') ?? mb(g.RemainingSizeMB);
    const state = String(g.Status || '').toLowerCase();
    return {
      client: 'nzbget', id: String(g.NZBID), name: String(g.NZBName || ''), percent: size ? Math.floor(((size - left) / size) * 1000) / 10 : 0,
      sizeBytes: size, leftBytes: left, secondsLeft: state === 'downloading' && speed > 0 ? Math.round(left / speed) : null,
      state: state === 'paused' || st.DownloadPaused ? 'paused' : state,
    };
  });
  const post = list.filter((g) => NZB_PP[g.Status]).map((g) => ({
    client: 'nzbget', id: String(g.NZBID), name: String(g.NZBName || ''), stage: NZB_PP[g.Status],
    detail: String(g.PostInfoText || '').slice(0, 160), percent: g.PostStageProgress != null && g.Status !== 'PP_QUEUED' ? Math.round(num(g.PostStageProgress) / 10) : null,
    sizeBytes: big(g, 'FileSize') ?? mb(g.FileSizeMB),
  }));
  return {
    client: 'nzbget', name: 'NZBGet', paused: !!st.DownloadPaused, speedBps: st.DownloadPaused ? 0 : speed,
    freeBytes: big(st, 'FreeDiskSpace') ?? (st.FreeDiskSpaceMB != null ? mb(st.FreeDiskSpaceMB) : null),
    today: big(st, 'DaySize') ?? (st.DaySizeMB != null ? mb(st.DaySizeMB) : null),
    month: big(st, 'MonthSize') ?? (st.MonthSizeMB != null ? mb(st.MonthSizeMB) : null),
    items, post,
  };
});

export async function nzbgetPause(paused) {
  await nzbCall(paused ? 'pausedownload' : 'resumedownload');
  caches.forEach((c) => c.clear());
}

const NZB_WHY = {
  PAR: 'Repair failed', UNPACK: 'Unpacking failed', HEALTH: 'Too many missing articles', MOVE: 'Moving the files failed', SCRIPT: 'A post-processing script failed',
  BAD: 'Not a valid download', DUPE: 'Skipped as a duplicate', MANUAL: 'Deleted by hand', DAMAGED: 'Damaged files', SPACE: 'Out of disk space',
};
export async function nzbgetHistory(n) {
  const list = await nzbCall('history', [false], null, 15000);
  return (Array.isArray(list) ? list : []).filter((x) => x.Kind !== 'DUP').slice(0, n).map((x) => {
    const status = String(x.Status || '');
    return {
      client: 'nzbget', name: String(x.Name || x.NZBName || ''), ok: /^SUCCESS/.test(status), status: status.split('/')[0].toLowerCase().replace(/^./, (c) => c.toUpperCase()),
      message: /^(FAILURE|WARNING|DELETED)/.test(status) ? NZB_WHY[status.split('/')[1]] || `NZBGet says ${status}` : '', sizeBytes: big(x, 'FileSize') ?? mb(x.FileSizeMB),
      finishedAt: num(x.HistoryTime) * 1000, seconds: num(x.DownloadTimeSec) || null, category: String(x.Category || ''),
    };
  });
}

export const QUEUES = { transmission: transmissionQueue, deluge: delugeQueue, nzbget: nzbgetQueue };
export const PAUSE = { transmission: transmissionPause, deluge: delugePause, nzbget: nzbgetPause };
export const HISTORY = { transmission: transmissionHistory, deluge: delugeHistory, nzbget: nzbgetHistory };
