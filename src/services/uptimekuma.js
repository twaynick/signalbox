// Uptime Kuma: every monitor's status, response time and 24-hour uptime, read from its /metrics
// page (Prometheus format) with an API key (Settings → API Keys), which is how it shares them.

import { need, svc } from './catalog.js';
import * as gatus from './gatus.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); combined.clear(); };

async function metrics(conn, timeout = 8000) {
  const s = conn || need('uptimekuma');
  const res = await request(`${s.url}/metrics`, { raw: true, timeout, service: 'Uptime Kuma', headers: { Accept: 'text/plain', Authorization: `Basic ${Buffer.from(`:${s.key || ''}`).toString('base64')}` } });
  if (res.status === 401 || res.status === 403) throw new UpstreamError('Uptime Kuma refused the API key', 400);
  if (!res.ok) throw new UpstreamError(`Uptime Kuma answered ${res.status}`, 502);
  return res.text();
}

/** 'monitor_status{monitor_name="NAS",monitor_type="http"} 1' → { name, labels, value } */
export function parse(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    if (!line || line[0] === '#') continue;
    const m = /^([a-zA-Z_:][\w:]*)(?:\{(.*)\})?\s+(\S+)/.exec(line);
    if (!m) continue;
    const labels = {};
    const re = /(\w+)="((?:[^"\\]|\\.)*)"/g;
    let l;
    while ((l = re.exec(m[2] || ''))) labels[l[1]] = l[2].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
    out.push({ name: m[1], labels, value: Number(m[3]) });
  }
  return out;
}

export async function test(conn) {
  const text = await metrics(conn, 6000);
  if (!/monitor_status|uptime_kuma|process_cpu/i.test(text)) throw new UpstreamError('That doesn\'t look like Uptime Kuma', 400);
  const app = parse(text).find((x) => x.name === 'app_version');
  return { version: app ? app.labels.version || '' : '' };
}

const STATUS = { 0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance' };

export const overview = remember(15000, async () => {
  const rows = parse(await metrics());
  const byId = new Map();
  const get = (lb) => {
    const key = lb.monitor_id || lb.monitor_name;
    if (!byId.has(key)) byId.set(key, { id: String(key), name: lb.monitor_name || '', type: lb.monitor_type || '', status: 'pending', ms: null, uptime24h: null, certDays: null });
    return byId.get(key);
  };
  for (const r of rows) {
    if (!r.labels.monitor_name) continue;
    if (r.name === 'monitor_status') get(r.labels).status = STATUS[r.value] || 'pending';
    else if (r.name === 'monitor_response_time' && r.value >= 0) get(r.labels).ms = Math.round(r.value);
    else if (r.name === 'monitor_uptime_ratio' && r.labels.window === '1d') get(r.labels).uptime24h = Math.round(r.value * 10000) / 100;
    else if (r.name === 'monitor_cert_days_remaining' && r.value > 0) get(r.labels).certDays = Math.floor(r.value);
  }
  // Groups show up as monitors too but have no status of their own
  const monitors = [...byId.values()].filter((m) => m.type !== 'group');
  const order = { down: 0, pending: 1, maintenance: 2, up: 3 };
  monitors.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  return {
    monitors, up: monitors.filter((m) => m.status === 'up').length, down: monitors.filter((m) => m.status === 'down').length, total: monitors.length,
    certsSoon: monitors.filter((m) => m.certDays != null && m.certDays <= 14).map((m) => ({ name: m.name, days: m.certDays })),
  };
});

/** The Uptime card: Uptime Kuma's monitors and Gatus's endpoints together, down ones first. */
export const combined = cached(10000, async () => {
  const errors = [];
  const parts = await Promise.all([
    svc('uptimekuma') ? overview().then((d) => d.monitors.map((m) => ({ ...m, source: 'uptimekuma' }))).catch((e) => { errors.push(`Uptime Kuma: ${e.message}`); return null; }) : [],
    svc('gatus') ? gatus.overview().then((list) => list.map((m) => ({ ...m, source: 'gatus' }))).catch((e) => { errors.push(`Gatus: ${e.message}`); return null; }) : [],
  ]);
  if (parts.every((p) => p === null || !p.length) && errors.length) throw new UpstreamError(errors.join(' · '), 502);
  const monitors = parts.filter(Boolean).flat();
  const order = { down: 0, pending: 1, maintenance: 2, up: 3 };
  monitors.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  return {
    monitors, errors, up: monitors.filter((m) => m.status === 'up').length, down: monitors.filter((m) => m.status === 'down').length, total: monitors.length,
    certsSoon: monitors.filter((m) => m.certDays != null && m.certDays <= 14).map((m) => ({ name: m.name, days: m.certDays })),
  };
});
