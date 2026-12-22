// More download clients: Transmission, Deluge and rTorrent (torrents) and NZBGet (usenet).
// Each one gives downloads.js the same shape as SABnzbd and qBittorrent:
//   queue()    → { client, name, paused, speedBps, freeBytes?, today?, month?, items, post }
//   pause(bool), history(n) → [{ client, name, ok, status, message, sizeBytes, finishedAt, seconds, category }]

import { need } from './catalog.js';
import * as jd from './jdownloader.js';
import { cached, num, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
/** Forget the numbers but stay signed in: for a fresh look right before and after changing something. */
export const refresh = () => { caches.forEach((c) => c.clear()); jd.refresh(); };
export const clearCaches = () => { caches.forEach((c) => c.clear()); trSession = null; delugeCookie = null; jd.clearCaches(); };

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
      secondsLeft: eta >= 0 ? eta : null, held: t.status === 0, state: t.error ? 'error' : TR_STATE[t.status] || 'queued',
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

export async function transmissionAct(act, id, files) {
  const ids = [/^\d+$/.test(id) && id.length < 12 ? Number(id) : id];
  if (act === 'remove') return trCall('torrent-remove', { ids, 'delete-local-data': !!files }, null, 20000);
  return trCall({ pause: 'torrent-stop', resume: 'torrent-start', top: 'queue-move-top' }[act], { ids });
}

export async function transmissionHistory(n) {
  return (await trTorrents()).filter((t) => num(t.doneDate) > 0 && num(t.percentDone) >= 1).sort((a, b) => b.doneDate - a.doneDate).slice(0, n).map((t) => ({
    client: 'transmission', id: String(t.hashString || t.id), name: String(t.name || ''), ok: !t.error, status: t.error ? 'Error' : TR_STATE[t.status] === 'seeding' ? 'Seeding' : 'Completed',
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

export async function delugeAct(act, id, files) {
  if (act === 'remove') {
    if ((await delugeCall('core.remove_torrent', [id, !!files], null, 20000)) === false) throw new UpstreamError('Deluge couldn\'t remove it', 502);
    return;
  }
  if (act === 'top') { await delugeCall('core.queue_top', [[id]]); return; }
  const [two, one] = act === 'pause' ? ['core.pause_torrents', 'core.pause_torrent'] : ['core.resume_torrents', 'core.resume_torrent'];
  try { await delugeCall(two, [[id]]); } catch { await delugeCall(one, [[id]]); }
}

export async function delugeHistory(n) {
  const ui = (await delugeUi()) || {};
  return Object.entries(ui.torrents || {}).map(([hash, t]) => ({ ...t, hash })).filter((t) => num(t.progress) >= 100).sort((a, b) => num(b.completed_time || b.time_added) - num(a.completed_time || a.time_added)).slice(0, n).map((t) => ({
    client: 'deluge', id: t.hash, name: String(t.name || ''), ok: !/error/i.test(t.state || ''), status: String(t.state || ''),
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
      held: state === 'paused', state: state === 'paused' || st.DownloadPaused ? 'paused' : state,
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

const NZB_ACT = { pause: 'GroupPause', resume: 'GroupResume', top: 'GroupMoveTop', remove: 'GroupFinalDelete', stop: 'PostDelete', forget: 'HistoryDelete', retry: 'HistoryRedownload' };
const nzbMajor = remember(10 * 60000, async () => parseInt(String(await nzbCall('version')), 10) || 18);
export async function nzbgetAct(act, id) {
  const cmd = NZB_ACT[act];
  // Before version 18 there was an extra "offset" in the middle
  const ok = await nzbCall('editqueue', (await nzbMajor()) < 18 ? [cmd, 0, '', [Number(id)]] : [cmd, '', [Number(id)]], null, 20000);
  if (ok !== true) throw new UpstreamError('NZBGet couldn\'t do that. It may have just finished.', 409);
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
      client: 'nzbget', id: String(x.NZBID || x.ID || ''), name: String(x.Name || x.NZBName || ''), ok: /^SUCCESS/.test(status), status: status.split('/')[0].toLowerCase().replace(/^./, (c) => c.toUpperCase()),
      message: /^(FAILURE|WARNING|DELETED)/.test(status) ? NZB_WHY[status.split('/')[1]] || `NZBGet says ${status}` : '', sizeBytes: big(x, 'FileSize') ?? mb(x.FileSizeMB),
      finishedAt: num(x.HistoryTime) * 1000, seconds: num(x.DownloadTimeSec) || null, category: String(x.Category || ''),
    };
  });
}

/* ---------- rTorrent (XML-RPC over HTTP, usually the /RPC2 that ruTorrent or a web server exposes) ---------- */

const xmlEsc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function xmlValue(v) {
  if (Array.isArray(v)) return `<value><array><data>${v.map(xmlValue).join('')}</data></array></value>`;
  if (typeof v === 'number' && Number.isInteger(v)) return `<value><i8>${v}</i8></value>`;
  return `<value><string>${xmlEsc(v)}</string></value>`;
}
const unesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/** Parse an XML-RPC response into plain values. Throws its fault string, if it sent one. */
export function parseXmlRpc(xml) {
  const tokens = String(xml).match(/<[^>]+>|[^<]+/g) || [];
  let i = 0;
  const next = () => tokens[i++];
  const skipWs = () => { while (i < tokens.length && !tokens[i].startsWith('<') && !tokens[i].trim()) i++; };
  function value() {
    // at <value>
    skipWs();
    const open = next();
    if (open === '<value/>') return '';
    if (open !== '<value>') throw new Error('bad value');
    skipWs();
    let out;
    const t = tokens[i];
    if (!t.startsWith('<')) { out = unesc(next()); } // bare string
    else if (t === '</value>') out = '';
    else {
      const tag = /^<([a-z0-9.]+)\s*(\/?)>$/i.exec(next());
      if (!tag) throw new Error('bad type');
      const type = tag[1].toLowerCase();
      if (tag[2]) out = type === 'string' ? '' : null;
      else if (type === 'array') {
        skipWs();
        const d = next();
        if (d !== '<data>' && d !== '<data/>') throw new Error('bad array');
        out = [];
        if (d === '<data>') for (;;) { skipWs(); if (tokens[i] === '</data>') { next(); break; } out.push(value()); }
        skipWs(); next(); // </array>
      } else if (type === 'struct') {
        out = {};
        for (;;) {
          skipWs();
          if (tokens[i] === '</struct>') { next(); break; }
          next(); skipWs(); next(); // <member><name>
          const name = tokens[i].startsWith('<') ? '' : unesc(next());
          next(); // </name>
          out[name] = value();
          skipWs(); next(); // </member>
        }
      } else {
        const text = tokens[i] && !tokens[i].startsWith('<') ? unesc(next()) : '';
        next(); // closing tag
        out = /^(i4|i8|int)$/.test(type) ? Number(text) : type === 'boolean' ? text.trim() === '1' : type === 'double' ? Number(text) : text;
      }
    }
    skipWs();
    if (next() !== '</value>') throw new Error('bad value end');
    return out;
  }
  const at = tokens.findIndex((t) => t === '<fault>' || t === '<params>');
  if (at < 0) throw new Error('not XML-RPC');
  const fault = tokens[at] === '<fault>';
  i = at + 1;
  if (!fault) { skipWs(); next(); } // <param>
  const v = value();
  if (fault) throw Object.assign(new Error(String((v && v.faultString) || 'fault')), { fault: true });
  return v;
}

const rtUrl = (s) => (/\/RPC2$|\.php$|\/rpc$/i.test(s.url) ? s.url : `${s.url}/RPC2`);
async function rtCall(method, params = [], conn = null, timeout = 8000) {
  const s = conn || need('rtorrent');
  const body = `<?xml version="1.0"?><methodCall><methodName>${xmlEsc(method)}</methodName><params>${params.map((p) => `<param>${xmlValue(p)}</param>`).join('')}</params></methodCall>`;
  let res;
  try {
    res = await fetch(rtUrl(s), { method: 'POST', headers: { 'Content-Type': 'text/xml', ...basic(s) }, body, signal: AbortSignal.timeout(timeout), redirect: 'manual' });
  } catch (err) {
    throw new UpstreamError(`rTorrent ${err.name === 'TimeoutError' ? 'timed out' : 'is unreachable'}`, 504);
  }
  if (res.status === 401 || res.status === 403) throw new UpstreamError('rTorrent (or the web server in front of it) refused that username and password', 400);
  if (res.status === 404) throw new UpstreamError('Nothing answers XML-RPC there. Use the address of rTorrent\'s RPC2 endpoint, like http://192.168.1.20:8000/RPC2', 400);
  if (!res.ok) throw new UpstreamError(`rTorrent answered ${res.status}`, 502);
  try {
    return parseXmlRpc(await res.text());
  } catch (err) {
    if (err.fault) throw new UpstreamError(`rTorrent says: ${err.message.slice(0, 100)}`, 502);
    throw new UpstreamError('That doesn\'t look like rTorrent\'s XML-RPC', 400);
  }
}

export async function testRtorrent(conn) {
  const v = await rtCall('system.client_version', [], conn, 6000);
  if (typeof v !== 'string' || !v) throw new UpstreamError('That doesn\'t look like rTorrent', 400);
  return { version: v };
}

const RT_FIELDS = ['d.hash=', 'd.name=', 'd.size_bytes=', 'd.completed_bytes=', 'd.down.rate=', 'd.state=', 'd.is_active=', 'd.complete=', 'd.message=', 'd.hashing=', 'd.timestamp.finished=', 'd.timestamp.started=', 'd.directory=', 'd.custom1=', 'd.free_diskspace='];
const rtTorrents = remember(1500, async () => {
  const rows = await rtCall('d.multicall2', ['', 'main', ...RT_FIELDS]);
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    hash: String(r[0] || ''), name: String(r[1] || ''), size: num(r[2]), done: num(r[3]), rate: num(r[4]), started: num(r[5]) === 1, active: num(r[6]) === 1,
    complete: num(r[7]) === 1, message: String(r[8] || ''), hashing: num(r[9]) !== 0, finished: num(r[10]), startedAt: num(r[11]), dir: String(r[12] || ''), label: decodeURIComponent(String(r[13] || '').replace(/\+/g, ' ')), free: num(r[14]),
  }));
});

export const rtorrentQueue = remember(1500, async () => {
  const list = await rtTorrents();
  const items = list.filter((t) => !t.complete).map((t) => {
    const left = Math.max(0, t.size - t.done);
    return {
      client: 'rtorrent', id: t.hash, name: t.name, percent: t.size ? Math.floor((t.done / t.size) * 1000) / 10 : 0, sizeBytes: t.size, leftBytes: left, speedBps: t.rate,
      secondsLeft: t.rate > 0 ? Math.round(left / t.rate) : null, held: !t.started || !t.active,
      state: t.message && /error|unregistered|tracker/i.test(t.message) && !t.rate ? 'error' : t.hashing ? 'checking' : !t.started || !t.active ? 'paused' : t.rate > 0 ? 'downloading' : 'queued',
    };
  });
  const post = list.filter((t) => t.complete && t.hashing).map((t) => ({ client: 'rtorrent', id: t.hash, name: t.name, stage: 'Checking', detail: '', percent: null, sizeBytes: t.size }));
  return {
    client: 'rtorrent', name: 'rTorrent', paused: items.length > 0 && items.every((t) => t.state === 'paused'),
    speedBps: list.reduce((a, t) => a + t.rate, 0), freeBytes: list.length && list[0].free ? list[0].free : null, items, post,
  };
});

export async function rtorrentPause(paused) {
  await rtCall('d.multicall2', ['', paused ? 'started' : 'main', paused ? 'd.pause=' : 'd.resume=']);
  caches.forEach((c) => c.clear());
}

/** rTorrent only forgets a torrent: what it already downloaded stays on the disk. */
export async function rtorrentAct(act, id) {
  if (act === 'remove') return rtCall('d.erase', [id]);
  if (act === 'pause') return rtCall('d.pause', [id]);
  await rtCall('d.start', [id]); // in case it was stopped, not just paused
  return rtCall('d.resume', [id]);
}

export async function rtorrentHistory(n) {
  return (await rtTorrents()).filter((t) => t.complete && t.finished).sort((a, b) => b.finished - a.finished).slice(0, n).map((t) => ({
    client: 'rtorrent', id: t.hash, name: t.name, ok: true, status: t.started && t.active ? 'Seeding' : 'Completed', message: '', sizeBytes: t.size, finishedAt: t.finished * 1000,
    seconds: t.startedAt && t.finished > t.startedAt ? t.finished - t.startedAt : null, category: t.label || t.dir.split('/').filter(Boolean).pop() || '',
  }));
}

export const QUEUES = { transmission: transmissionQueue, deluge: delugeQueue, nzbget: nzbgetQueue, rtorrent: rtorrentQueue, jdownloader: jd.queue };
export const PAUSE = { transmission: transmissionPause, deluge: delugePause, nzbget: nzbgetPause, rtorrent: rtorrentPause, jdownloader: jd.pause };
export const HISTORY = { transmission: transmissionHistory, deluge: delugeHistory, nzbget: nzbgetHistory, rtorrent: rtorrentHistory, jdownloader: jd.history };
export const ACT = { transmission: transmissionAct, deluge: delugeAct, nzbget: nzbgetAct, rtorrent: rtorrentAct, jdownloader: jd.act };
