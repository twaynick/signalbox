// Host stats: Glances (one machine, its own REST API) and Beszel (a hub that watches many machines).
// Both end up as the same shape on the dashboard's Hosts card: CPU, memory, disk, load, uptime, temperature.

import { svc, need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); glancesApi.clear(); beszelToken = null; };

const basic = (s) => (s.username || s.password ? { Authorization: `Basic ${Buffer.from(`${s.username || 'glances'}:${s.password || ''}`).toString('base64')}` } : {});
const round1 = (n) => Math.round(num(n) * 10) / 10;

/* ---------- Glances (4.x: /api/4, 5.x: /api/5, which wraps lists in { data: [...] }) ---------- */

const glancesApi = new Map(); // url -> '4' | '5'
const unwrap = (d) => (d && !Array.isArray(d) && Array.isArray(d.data) ? d.data : d);

async function glancesVersion(s) {
  if (glancesApi.has(s.url)) return glancesApi.get(s.url);
  for (const v of ['4', '5']) {
    try {
      await request(`${s.url}/api/${v}/system`, { headers: basic(s), timeout: 6000, service: 'Glances' });
      glancesApi.set(s.url, v);
      return v;
    } catch (err) {
      if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Glances refused the username or password (the username is usually "glances")', 400);
      if (!/answered 404/.test(err.message)) throw err;
    }
  }
  throw new UpstreamError('That doesn\'t look like Glances 4 or newer (start it with glances -w)', 400);
}

async function glances(s, path) {
  const v = await glancesVersion(s);
  return unwrap(await request(`${s.url}/api/${v}/${path}`, { headers: basic(s), timeout: 8000, service: 'Glances' }));
}

export async function testGlances(conn) {
  glancesApi.delete(conn.url);
  const v = await glancesVersion(conn);
  const sys = await glances(conn, 'system');
  return { version: `API ${v}`, ...(sys && sys.hostname ? { as: sys.hostname } : {}) };
}

/** Uptime as Glances says it ("3 days, 4:05:06") turned into seconds. */
function uptimeSeconds(u) {
  if (typeof u === 'number') return u;
  const m = /(?:(\d+) days?, )?(\d+):(\d+):(\d+)/.exec(String(u || ''));
  return m ? num(m[1]) * 86400 + num(m[2]) * 3600 + num(m[3]) * 60 + num(m[4]) : 0;
}

async function glancesHost() {
  const s = need('glances');
  const [sys, quick, fs, load, up, sensors] = await Promise.all([
    glances(s, 'system'), glances(s, 'quicklook'), glances(s, 'fs').catch(() => []), glances(s, 'load').catch(() => null),
    glances(s, 'uptime').catch(() => ''), glances(s, 'sensors').catch(() => []),
  ]);
  const disks = (Array.isArray(fs) ? fs : []).filter((d) => d && d.mnt_point && num(d.size) > 1e9 && !/^\/(boot|snap|run|dev|proc|sys)\b/.test(d.mnt_point))
    .map((d) => ({ name: d.mnt_point, pct: round1(d.percent), used: num(d.used), size: num(d.size) }))
    .sort((a, b) => (a.name === '/' ? -1 : b.name === '/' ? 1 : b.size - a.size)).slice(0, 4);
  const temps = (Array.isArray(sensors) ? sensors : []).filter((x) => /temperature/.test(x.type || '') && num(x.value) > 0).map((x) => num(x.value));
  return {
    id: 'glances', source: 'glances', name: (sys && sys.hostname) || 'Glances', up: true,
    os: sys ? [sys.linux_distro || sys.os_name, sys.platform].filter(Boolean).join(' · ') : '',
    cpu: round1(quick && quick.cpu), mem: round1(quick && quick.mem), disk: disks.length ? disks[0].pct : null, disks,
    load: load ? [round1(load.min1), round1(load.min5), round1(load.min15)] : null, cores: load ? num(load.cpucore) : 0,
    uptime: uptimeSeconds(up), temp: temps.length ? Math.round(Math.max(...temps)) : null,
  };
}

/* ---------- Beszel (PocketBase: sign in, then read the systems collection) ---------- */

let beszelToken = null; // { key, token, at }

async function beszelLogin(s, fresh = false) {
  const key = `${s.url}|${s.username}|${s.password}`;
  if (!fresh && beszelToken && beszelToken.key === key && Date.now() - beszelToken.at < 6 * 3600000) return beszelToken.token;
  // A normal Beszel user first (sees the systems shared with it), then the PocketBase superuser
  for (const path of ['/api/collections/users/auth-with-password', '/api/collections/_superusers/auth-with-password']) {
    try {
      const r = await request(`${s.url}${path}`, { method: 'POST', body: { identity: s.username, password: s.password }, timeout: 8000, service: 'Beszel' });
      if (r && r.token) { beszelToken = { key, token: r.token, at: Date.now() }; return r.token; }
    } catch (err) {
      if (!/answered (400|401|403|404)/.test(err.message)) throw err;
    }
  }
  throw new UpstreamError('Beszel refused that email and password', 400);
}

async function beszelSystems(s, retry = true) {
  const token = await beszelLogin(s);
  try {
    const r = await request(`${s.url}/api/collections/systems/records?page=1&perPage=200&sort=name`, { headers: { Authorization: token }, timeout: 8000, service: 'Beszel' });
    return (r && r.items) || [];
  } catch (err) {
    if (retry && /answered 40[13]/.test(err.message)) { beszelToken = null; return beszelSystems(s, false); }
    throw err;
  }
}

export async function testBeszel(conn) {
  beszelToken = null;
  await beszelLogin(conn, true);
  const list = await beszelSystems(conn);
  beszelToken = null;
  return { version: '', note: `Sees ${list.length} ${list.length === 1 ? 'system' : 'systems'}` };
}

async function beszelHosts() {
  const list = await beszelSystems(need('beszel'));
  return list.map((x) => {
    const i = x.info || {};
    const status = String(x.status || 'pending');
    return {
      id: `beszel/${x.id}`, source: 'beszel', name: x.name || x.host || 'System', up: status === 'up', status,
      os: '', cpu: round1(i.cpu), mem: round1(i.mp), disk: i.dp != null ? round1(i.dp) : null, disks: [],
      load: Array.isArray(i.la) ? i.la.map(round1) : null, cores: num(i.t || i.c), uptime: num(i.u), temp: i.dt ? Math.round(num(i.dt)) : null,
      updates: Array.isArray(i.pu) ? num(i.pu[0]) : null, failedServices: Array.isArray(i.sv) ? num(i.sv[1]) : 0,
    };
  });
}

/* ---------- Both, for the Hosts card ---------- */

export const overview = remember(10000, async () => {
  const errors = [];
  const parts = await Promise.all([
    svc('glances') ? glancesHost().then((h) => [h]).catch((e) => { errors.push(`Glances: ${e.message}`); return []; }) : [],
    svc('beszel') ? beszelHosts().catch((e) => { errors.push(`Beszel: ${e.message}`); return []; }) : [],
  ]);
  const hosts = parts.flat();
  // The same machine in both: keep Beszel's entry, it has the status light
  const seen = new Set(hosts.filter((h) => h.source === 'beszel').map((h) => h.name.toLowerCase()));
  const list = hosts.filter((h) => h.source === 'beszel' || !seen.has(h.name.toLowerCase()))
    .sort((a, b) => (a.up === b.up ? a.name.localeCompare(b.name) : a.up ? 1 : -1));
  if (!list.length && errors.length) throw new UpstreamError(errors.join(' · '), 502);
  return { hosts: list, down: list.filter((h) => !h.up && h.status !== 'paused').length, errors };
});
