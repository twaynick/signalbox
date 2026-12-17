// Storage servers: Unraid, TrueNAS and Synology on one card. Array or pool health, space, disks with problems,
// apps and VMs running, and unread alerts. Both usually run HTTPS with a self-signed certificate,
// which gets pinned the first time an admin saves them (see ../pinned.js).
//
// Unraid: its GraphQL API (/graphql, header x-api-key), built into Unraid 7.2+ (a plugin before that).
// TrueNAS: the JSON-RPC 2.0 WebSocket API at /api/current (25.04+), or the older REST API (/api/v2.0).

import { byId, links, need, svc } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';
import { isCertError, pinnedRequest, pinNote, pinTls, trustOnFirstUse } from '../pinned.js';
import * as ws from '../ws.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); synoSessions.clear(); };
const pinOf = (s, pin) => (pin === undefined ? s.pin || null : pin);
const KB = 1024;

/* ---------- Unraid ---------- */

async function gql(query, { conn, pin, timeout = 10000 } = {}) {
  const s = conn || need('unraid');
  let r;
  try {
    r = await pinnedRequest(`${String(s.url).replace(/\/graphql\/?$/, '')}/graphql`, { method: 'POST', body: { query }, headers: { 'x-api-key': s.key || '' }, pin: pinOf(s, pin), timeout, service: 'Unraid' });
  } catch (err) {
    if (/answered 30[1278]/.test(err.message)) throw new UpstreamError('Unraid sent SignalBox to another address. Use its https:// address (Settings → Management Access shows it).', 400);
    throw err;
  }
  if (r && Array.isArray(r.errors) && r.errors.length && !r.data) {
    const msg = String(r.errors[0].message || 'error');
    if (/forbidden|unauthori[sz]ed|permission/i.test(msg)) throw new UpstreamError('Unraid refused the API key (or it can\'t read this part)', 400);
    throw new UpstreamError(`Unraid: ${msg.slice(0, 120)}`, 502);
  }
  if (r && Array.isArray(r.errors) && r.errors.length && r.data && Object.values(r.data).every((v) => v == null)) throw new UpstreamError(`Unraid: ${String(r.errors[0].message || 'error').slice(0, 120)}`, 502);
  if (!r || !r.data) throw new UpstreamError('That doesn\'t look like Unraid\'s API', 400);
  return r.data;
}

const UNRAID_INFO = ['{ info { os { hostname uptime } versions { core { unraid } } } }', '{ info { os { hostname uptime } versions { unraid } } }'];
async function unraidInfo(opts) {
  for (const q of UNRAID_INFO) {
    try {
      const d = await gql(q, opts);
      const i = d.info || {};
      const v = i.versions || {};
      return { hostname: (i.os && i.os.hostname) || '', uptime: i.os && i.os.uptime, version: String((v.core && v.core.unraid) || v.unraid || '') };
    } catch (err) {
      if (/refused|unreachable|timed out|certificate|another address/.test(err.message)) throw err;
    }
  }
  return { hostname: '', uptime: null, version: '' };
}

export async function testUnraid(conn) {
  const { result, pin } = await trustOnFirstUse(conn, async (p) => {
    let d;
    try {
      d = await gql('{ array { state } }', { conn, pin: p, timeout: 8000 });
    } catch (err) {
      if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Unraid refused the API key. Make one under Settings → Management Access → API Keys (Viewer is enough).', 400);
      if (/answered 404|isn't JSON/.test(err.message)) throw new UpstreamError('That doesn\'t look like Unraid\'s API. It needs Unraid 7.2 or newer (or the Unraid Connect plugin on older versions).', 400);
      throw err;
    }
    if (!d.array) throw new UpstreamError('That doesn\'t look like Unraid', 400);
    return { info: await unraidInfo({ conn, pin: p, timeout: 8000 }), state: String(d.array.state || '') };
  }, 'Unraid');
  return { version: result.info.version, note: [pinNote(pin), `Array ${result.state.toLowerCase() || 'unknown'}`].filter(Boolean).join('. '), ...(pin ? { pin } : {}) };
}

// Uptime is a boot time (ISO) on current Unraid, seconds on some versions
const upSeconds = (u) => (u == null ? null : Number.isFinite(Number(u)) ? num(u) : Date.parse(u) ? Math.max(0, Math.round((Date.now() - Date.parse(u)) / 1000)) : null);
const nice = (s) => String(s || '').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const DISK_STATUS = { DISK_OK: 'OK', DISK_INVALID: 'Invalid', DISK_WRONG: 'Wrong disk', DISK_DSBL: 'Disabled', DISK_NP_DSBL: 'Missing (disabled)', DISK_DSBL_NEW: 'New, disabled', DISK_NEW: 'New', DISK_NP_MISSING: 'Missing' };

async function unraid() {
  const opt = (q) => gql(q).catch(() => null);
  const [a, info, docker, vms, notes, parity] = await Promise.all([
    gql('{ array { state capacity { kilobytes { free used total } } disks { name status temp numErrors } parities { name status temp numErrors } caches { name status temp numErrors fsSize fsUsed } } }'),
    unraidInfo(),
    opt('{ docker { containers { names state } } }'),
    opt('{ vms { domains { name state } } }'),
    opt('{ notifications { overview { unread { info warning alert total } } } }'),
    opt('{ array { parityCheckStatus { status progress running errors } } }'),
  ]);
  const arr = a.array || {};
  const kb = (arr.capacity && arr.capacity.kilobytes) || {};
  const disks = [...(arr.parities || []).map((d) => ({ ...d, role: 'Parity' })), ...(arr.disks || []).map((d) => ({ ...d, role: 'Array' })), ...(arr.caches || []).map((d) => ({ ...d, role: 'Pool' }))]
    .filter((d) => d && d.status !== 'DISK_NP')
    .map((d) => ({ name: d.name || '', role: d.role, status: DISK_STATUS[d.status] || nice(d.status), ok: d.status === 'DISK_OK', temp: d.temp == null ? null : num(d.temp), errors: num(d.numErrors) }));
  const state = String(arr.state || 'UNKNOWN');
  const pc = parity && parity.array && parity.array.parityCheckStatus;
  const caches = (arr.caches || []).filter((c) => num(c.fsSize) > 0).map((c) => ({ name: c.name, status: 'OK', ok: true, sizeBytes: num(c.fsSize) * KB, usedBytes: num(c.fsUsed) * KB }));
  const containers = (docker && docker.docker && docker.docker.containers) || [];
  const domains = (vms && vms.vms && vms.vms.domains) || [];
  const unread = (notes && notes.notifications && notes.notifications.overview && notes.notifications.overview.unread) || null;
  return {
    hostname: info.hostname, version: info.version, uptime: upSeconds(info.uptime),
    state: nice(state), ok: state === 'STARTED',
    pools: [{ name: 'Array', status: nice(state), ok: state === 'STARTED', sizeBytes: num(kb.total) * KB, usedBytes: num(kb.used) * KB,
      scan: pc && (pc.running || /running|paused/i.test(String(pc.status || ''))) ? { label: /paused/i.test(String(pc.status)) ? 'Parity check paused' : 'Parity check', pct: Math.round(num(pc.progress)) } : null }, ...caches],
    disks,
    apps: docker ? { running: containers.filter((c) => /running/i.test(String(c.state))).length, total: containers.length, label: 'containers' } : null,
    vms: vms ? { running: domains.filter((d) => /running/i.test(String(d.state))).length, total: domains.length } : null,
    alerts: unread ? { warning: num(unread.warning), critical: num(unread.alert), list: [] } : null,
  };
}

/* ---------- TrueNAS ---------- */

const isHttps = (s) => /^https:/i.test(String(s.url));
const tnRoot = (s) => String(s.url).replace(/\/(api\/(current|v2\.0)|websocket)\/?$/, '');

/** Several JSON-RPC calls over one WebSocket, after signing in with the API key. */
async function rpc(s, pin, calls, timeout = 10000) {
  const url = `${tnRoot(s).replace(/^http/i, 'ws')}/api/current`;
  let c;
  try {
    c = await ws.connect(url, { tlsOptions: pin ? pinTls(pin) : {}, timeout });
  } catch (err) {
    if (err.status === 404) return null; // older TrueNAS: no JSON-RPC API, use REST
    if (/certificate changed/.test(err.message) || (pin && isCertError(err))) throw new UpstreamError('TrueNAS\'s certificate isn\'t the one SignalBox trusted when it was connected. If you replaced it, save TrueNAS again in Settings → Services.', 502);
    if (!pin && isCertError(err)) throw Object.assign(new UpstreamError('TrueNAS\'s certificate isn\'t trusted', 400), { certError: true });
    if (err.status) throw new UpstreamError(`TrueNAS answered ${err.status}`, 502);
    throw new UpstreamError(`TrueNAS ${/timed out/.test(err.message) ? 'timed out' : 'is unreachable'}`, 504);
  }
  return new Promise((resolve, reject) => {
    const waiting = new Map();
    let id = 0;
    const timer = setTimeout(() => { c.close(); reject(new UpstreamError('TrueNAS timed out', 504)); }, timeout);
    const done = (fn, v) => { clearTimeout(timer); c.close(); fn(v); };
    const send = (method, params = []) => new Promise((res, rej) => { id += 1; waiting.set(id, { res, rej }); c.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })); });
    c.on('message', (text, binary) => {
      if (binary) return;
      let m;
      try { m = JSON.parse(text); } catch { return; }
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.error) w.rej(Object.assign(new Error(String((m.error.data && m.error.data.reason) || m.error.message || 'error')), { rpc: true }));
      else w.res(m.result);
    });
    c.on('close', () => { for (const w of waiting.values()) w.rej(new UpstreamError('TrueNAS closed the connection', 502)); waiting.clear(); });
    (async () => {
      const ok = await send('auth.login_with_api_key', [s.key || '']).catch(() => false);
      if (!ok) throw new UpstreamError('TrueNAS refused the API key', 400);
      return Promise.all(calls.map(([method, params, optional]) => send(method, params).catch((err) => (optional ? null : Promise.reject(err.rpc ? new UpstreamError(`TrueNAS: ${err.message.slice(0, 120)}`, 502) : err)))));
    })().then((v) => done(resolve, v), (err) => done(reject, err));
  });
}

function rest(s, pin, path, timeout = 8000) {
  return pinnedRequest(`${tnRoot(s)}/api/v2.0${path}`, { headers: { Authorization: `Bearer ${s.key || ''}` }, pin, timeout, service: 'TrueNAS' });
}

const POOL_FIELDS = ['name', 'status', 'healthy', 'warning', 'size', 'allocated', 'free', 'scan'];
async function truenasRaw(s, pin, timeout = 10000) {
  const viaRpc = await rpc(s, pin, [
    ['system.info', []],
    ['pool.query', [[], { select: POOL_FIELDS }]],
    ['alert.list', [], true],
    ['app.query', [[], { select: ['name', 'state'] }], true],
    ['virt.instance.query', [[], { select: ['name', 'status'] }], true],
  ], timeout);
  if (viaRpc) { const [info, pools, alerts, apps, vms] = viaRpc; return { info, pools, alerts, apps, vms, api: 'current' }; }
  const opt = (p) => rest(s, pin, p, timeout).catch(() => null);
  const [info, pools, alerts, apps] = await Promise.all([rest(s, pin, '/system/info', timeout), rest(s, pin, '/pool', timeout), opt('/alert/list'), opt('/app')]);
  return { info, pools, alerts, apps, vms: null, api: 'v2.0' };
}

export async function testTruenas(conn) {
  if (!isHttps(conn)) throw new UpstreamError('Use the https:// address. TrueNAS switches off an API key that\'s ever sent over plain http.', 400);
  const { result, pin } = await trustOnFirstUse(conn, async (p) => {
    let r;
    try {
      r = await truenasRaw(conn, p, 8000);
    } catch (err) {
      if (/answered 40[13]/.test(err.message)) throw new UpstreamError('TrueNAS refused the API key', 400);
      if (/answered 404|isn't JSON/.test(err.message)) throw new UpstreamError('That doesn\'t look like TrueNAS', 400);
      throw err;
    }
    if (!r.info || !r.info.version) throw new UpstreamError('That doesn\'t look like TrueNAS', 400);
    return r;
  }, 'TrueNAS');
  return { version: String(result.info.version).replace(/^TrueNAS-(SCALE-)?/, ''), note: [pinNote(pin), `${(result.pools || []).length} ${(result.pools || []).length === 1 ? 'pool' : 'pools'}`].filter(Boolean).join('. '), ...(pin ? { pin } : {}) };
}

const BAD_ALERT = new Set(['WARNING', 'ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY']);
async function truenas() {
  const s = need('truenas');
  const r = await truenasRaw(s, s.pin || null);
  const i = r.info || {};
  const pools = (r.pools || []).map((p) => {
    const scan = p.scan || {};
    const running = String(scan.state || '').toUpperCase() === 'SCANNING';
    return {
      name: p.name, status: nice(p.status), ok: p.healthy !== false && String(p.status || '').toUpperCase() === 'ONLINE',
      sizeBytes: num(p.size), usedBytes: num(p.allocated),
      scan: running ? { label: String(scan.function || '').toUpperCase() === 'RESILVER' ? 'Resilver' : 'Scrub', pct: Math.round(num(scan.percentage)) } : null,
    };
  });
  const alerts = (r.alerts || []).filter((a) => !a.dismissed && BAD_ALERT.has(String(a.level || '').toUpperCase()));
  const apps = r.apps || null;
  const vms = r.vms || null;
  return {
    hostname: i.hostname || '', version: String(i.version || '').replace(/^TrueNAS-(SCALE-)?/, ''), uptime: i.uptime_seconds != null ? Math.round(num(i.uptime_seconds)) : null,
    state: pools.every((p) => p.ok) ? 'Healthy' : 'Needs attention', ok: pools.every((p) => p.ok),
    pools, disks: [],
    apps: apps ? { running: apps.filter((a) => /running/i.test(String(a.state))).length, total: apps.length, label: 'apps' } : null,
    vms: vms ? { running: vms.filter((v) => /running/i.test(String(v.status))).length, total: vms.length } : null,
    alerts: { warning: alerts.filter((a) => /WARNING/i.test(a.level)).length, critical: alerts.filter((a) => !/WARNING/i.test(a.level)).length,
      list: alerts.slice(0, 5).map((a) => String(a.formatted || a.text || '').replace(/<[^>]*>/g, '').slice(0, 200)) },
  };
}

/* ---------- Synology DSM ---------- */
// The DSM Web API at /webapi/entry.cgi. Signs in with a DSM user (an administrator, since storage info is
// admin-only) and keeps the session for a while. Everything goes in POST bodies, so the password never
// ends up in an address or a log.

const synoSessions = new Map(); // url|user → { sid, until }
const synoPending = new Map();
const SYNO_AUTH_ERR = { 400: 'Synology refused that username and password', 401: 'That Synology account is disabled', 402: 'That Synology user isn\'t allowed to sign in here', 403: 'That Synology account uses two-step sign-in, which SignalBox can\'t do. Make a separate admin user without it.', 404: 'That Synology account uses two-step sign-in, which SignalBox can\'t do. Make a separate admin user without it.', 406: 'That Synology account has to set up two-step sign-in first', 407: 'Synology blocked this address after too many tries. Unblock it under Control Panel → Security → Protection.' };

async function synoRaw(s, pin, form, timeout) {
  const r = await pinnedRequest(`${String(s.url).replace(/\/webapi\/?.*$/, '')}/webapi/entry.cgi`, { method: 'POST', body: new URLSearchParams(form).toString(), pin, timeout, service: 'Synology' });
  if (!r || typeof r.success !== 'boolean') throw new UpstreamError('That doesn\'t look like Synology DSM', 400);
  return r;
}

async function synoSignIn(s, pin, timeout) {
  const r = await synoRaw(s, pin, { api: 'SYNO.API.Auth', version: '6', method: 'login', account: s.username || '', passwd: s.password || '', session: 'SignalBox', format: 'sid' }, timeout);
  if (!r.success) { const code = num(r.error && r.error.code); throw new UpstreamError(SYNO_AUTH_ERR[code] || `Synology refused the sign-in (error ${code})`, 400); }
  return r.data.sid;
}

/** A DSM API call, signed in. Gives back data, or null for an optional call that failed. */
async function syno(api, method, version, extra = {}, { conn, pin, timeout = 10000, optional = false } = {}) {
  const s = conn || need('synology');
  const p = pinOf(s, pin);
  const who = `${s.url}|${s.username}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let sess = conn ? null : synoSessions.get(who);
    if (!sess || Date.now() > sess.until) {
      if (conn) sess = { sid: await synoSignIn(s, p, timeout) };
      else {
        // Calls made at the same time share one sign-in
        if (!synoPending.has(who)) synoPending.set(who, synoSignIn(s, p, timeout).then((sid) => { const x = { sid, until: Date.now() + 15 * 60000 }; synoSessions.set(who, x); return x; }).finally(() => synoPending.delete(who)));
        sess = await synoPending.get(who);
      }
    }
    const r = await synoRaw(s, p, { api, method, version: String(version), _sid: sess.sid, ...extra }, timeout);
    if (r.success) return r.data;
    const code = num(r.error && r.error.code);
    if ([105, 106, 107, 119].includes(code) && attempt === 0 && !conn) { synoSessions.delete(who); continue; }
    if (optional) return null;
    throw new UpstreamError(code === 105 ? 'That Synology user can\'t read storage info. Use an administrator account.' : `Synology answered error ${code}`, code === 105 ? 400 : 502);
  }
  return null;
}

export async function testSynology(conn) {
  if (!conn.username) throw new UpstreamError('Enter a DSM username and password', 400);
  const { result, pin } = await trustOnFirstUse(conn, async (p) => {
    const info = await syno('SYNO.Core.System', 'info', 1, {}, { conn, pin: p, timeout: 8000 });
    await syno('SYNO.Storage.CGI.Storage', 'load_info', 1, {}, { conn, pin: p, timeout: 10000 });
    return info;
  }, 'Synology');
  const ver = String(result.firmware_ver || '').replace(/^DSM\s*/, '');
  return { version: ver, note: [pinNote(pin), result.model ? `${result.model}` : ''].filter(Boolean).join('. '), ...(pin ? { pin } : {}) };
}

// DSM's up_time is "hours:minutes:seconds", where hours keeps counting past 24
const synoUptime = (t) => { const m = /^(\d+):(\d+):(\d+)$/.exec(String(t || '')); return m ? num(m[1]) * 3600 + num(m[2]) * 60 + num(m[3]) : null; };

async function synology() {
  const [info, st, docker] = await Promise.all([
    syno('SYNO.Core.System', 'info', 1),
    syno('SYNO.Storage.CGI.Storage', 'load_info', 1),
    syno('SYNO.Docker.Container', 'list', 1, { limit: '-1', offset: '0', type: 'all' }, { optional: true }).catch(() => null),
  ]);
  const vols = (st.volumes || []).map((v) => {
    const status = String(v.status || '').toLowerCase();
    return { name: String(v.display_name || v.vol_path || v.id || 'Volume').replace(/^\/volume/, 'Volume '), status: nice(status || 'unknown'), ok: status === 'normal', sizeBytes: num(v.size && v.size.total), usedBytes: num(v.size && v.size.used), scan: /check|repair|expand|scrub/i.test(String(v.progress && v.progress.step || '')) ? { label: nice(v.progress.step), pct: Math.round(num(v.progress.percent)) } : null };
  });
  const disks = (st.disks || []).map((d) => {
    const status = String(d.status || '').toLowerCase();
    const smart = String(d.smart_status || 'normal').toLowerCase();
    return { name: String(d.name || d.id || 'Drive'), role: '', status: status === 'normal' ? (smart === 'normal' ? 'OK' : `SMART ${smart}`) : nice(status), ok: status === 'normal' && smart === 'normal', temp: d.temp == null ? null : num(d.temp), errors: 0 };
  });
  const containers = (docker && docker.containers) || null;
  return {
    hostname: String(info.server_name || info.hostname || info.model || 'Synology'), version: String(info.firmware_ver || '').replace(/^DSM\s*/, ''), uptime: synoUptime(info.up_time),
    state: vols.every((v) => v.ok) ? 'Healthy' : 'Needs attention', ok: vols.every((v) => v.ok),
    pools: vols, disks,
    apps: containers ? { running: containers.filter((c) => /running/i.test(String(c.status || c.State || ''))).length, total: containers.length, label: 'containers' } : null,
    vms: null, alerts: null,
  };
}

/* ---------- Together ---------- */

const LOAD = { unraid, truenas, synology };
export const IDS = ['unraid', 'truenas', 'synology'];

export const overview = remember(30000, async () => {
  const errors = [];
  const servers = (await Promise.all(IDS.filter((id) => svc(id)).map(async (id) => {
    try { return { id, kind: byId(id).name, links: links(id), ...(await LOAD[id]()) }; } catch (err) { errors.push(`${byId(id).name}: ${err.message}`); return null; }
  }))).filter(Boolean);
  if (!servers.length && errors.length) throw new UpstreamError(errors.join(' · '), 502);
  return { servers, errors };
});
