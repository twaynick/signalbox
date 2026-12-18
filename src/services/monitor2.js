// Monitoring extras: Netdata (the agent's own API: alerts and the host), Healthchecks (scheduled job
// check-ins) and CrowdSec (blocked IPs, through the local API with a bouncer key).

import { links, need } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, base, bearer, tested, ago, bytes, str } from './kit.js';

const { remember, clear } = cacheSet();
export const clearCaches = clear;

/* ---------- Netdata: the agent's v1 API; a bearer token only if you turned on its protection ---------- */

function nd(path, conn) {
  const s = conn || need('netdata');
  return request(`${base(s)}/api/v1${path}`, { service: 'Netdata', timeout: 8000, headers: s.key ? bearer(s.key) : {} });
}

export function testNetdata(conn) {
  return tested(async () => {
    const i = await nd('/info', conn);
    if (!i || !i.version) throw new UpstreamError('That doesn\'t look like a Netdata agent', 400);
    return { version: str(i.version, 30).replace(/^v/, '') };
  }, { name: 'Netdata', refused: 'Netdata refused that token', notIt: 'That doesn\'t look like a Netdata agent (it\'s usually port 19999)' });
}

export const netdataCard = remember(30000, async () => {
  const [i, a] = await Promise.all([nd('/info'), nd('/alarms?active').catch(() => null)]);
  const alarms = Object.values((a && a.alarms) || {}).filter((x) => x.status === 'WARNING' || x.status === 'CRITICAL');
  alarms.sort((x, y) => (x.status === 'CRITICAL' ? 0 : 1) - (y.status === 'CRITICAL' ? 0 : 1));
  const crit = alarms.filter((x) => x.status === 'CRITICAL').length;
  return {
    sum: alarms.length ? `${alarms.length} alert${alarms.length === 1 ? '' : 's'}` : 'All clear',
    stats: [
      { label: 'Host', value: str(i.os_name || i.host_labels && i.host_labels._hostname, 30) || 'Netdata' },
      { label: 'Cores', value: String(num(i.cores_total)) }, { label: 'Memory', value: i.ram_total ? bytes(i.ram_total) : '?' },
      { label: 'Critical', value: String(crit), tone: crit ? 'bad' : 'ok' },
    ],
    sections: [{ title: 'Alerts', rows: alarms.slice(0, 8).map((x) => ({ title: str(x.name || x.chart, 80), sub: str(x.info || x.chart, 140), right: str(x.value_string, 30), tone: x.status === 'CRITICAL' ? 'bad' : 'warn' })), empty: 'No warnings or critical alerts.' }],
    links: links('netdata'),
  };
});

/* ---------- Healthchecks: a read-only API key (Project → Settings → API Access) ---------- */

function hc(path, conn) {
  const s = conn || need('healthchecks');
  return request(`${base(s)}/api/v3${path}`, { service: 'Healthchecks', timeout: 8000, headers: { 'X-Api-Key': s.key || '' } });
}

export function testHealthchecks(conn) {
  return tested(async () => {
    const r = await hc('/checks/', conn);
    if (!r || !Array.isArray(r.checks)) throw new UpstreamError('That doesn\'t look like Healthchecks', 400);
    return { version: '' };
  }, { name: 'Healthchecks', refused: 'Healthchecks refused that API key' });
}

const HC = { up: ['Up', 'ok'], down: ['Down', 'bad'], grace: ['Late', 'warn'], paused: ['Paused', 'muted'], new: ['New', 'muted'], started: ['Running', 'ok'] };
export const healthchecksCard = remember(60000, async () => {
  const list = ((await hc('/checks/')) || {}).checks || [];
  const rank = { down: 0, grace: 1, started: 2, up: 3, new: 4, paused: 5 };
  list.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  const down = list.filter((c) => c.status === 'down').length;
  const late = list.filter((c) => c.status === 'grace').length;
  return {
    sum: down ? `${down} down` : late ? `${late} late` : 'All on time',
    stats: [{ label: 'Checks', value: String(list.length) }, { label: 'Down', value: String(down), tone: down ? 'bad' : 'ok' }, { label: 'Late', value: String(late), tone: late ? 'warn' : undefined }],
    sections: [{ title: 'Jobs', rows: list.slice(0, 10).map((c) => { const [label, tone] = HC[c.status] || [str(c.status, 12), 'muted']; return { title: str(c.name || c.slug || 'Check', 80), sub: c.last_ping ? `Last check-in ${ago(Date.parse(c.last_ping))}` : 'Never checked in', right: label, tone }; }), empty: 'No checks yet.' }],
    links: links('healthchecks'),
  };
});

/* ---------- CrowdSec: the local API (LAPI) with a bouncer key (cscli bouncers add signalbox) ---------- */

function cs(path, conn) {
  const s = conn || need('crowdsec');
  return request(`${base(s)}/v1${path}`, { service: 'CrowdSec', timeout: 8000, headers: { 'X-Api-Key': s.key || '' } });
}

export function testCrowdsec(conn) {
  return tested(async () => {
    const d = await cs('/decisions', conn);
    if (d !== null && !Array.isArray(d)) throw new UpstreamError('That doesn\'t look like the CrowdSec local API', 400);
    return { version: '' };
  }, { name: 'CrowdSec', refused: 'CrowdSec refused that bouncer key', notIt: 'That doesn\'t look like the CrowdSec local API (it\'s usually port 8080)' });
}

export const crowdsecCard = remember(60000, async () => {
  const d = (await cs('/decisions')) || [];
  const bans = d.filter((x) => x.type === 'ban');
  const byScenario = new Map();
  for (const x of d) { const k = str(x.scenario || x.origin || 'other', 80); byScenario.set(k, (byScenario.get(k) || 0) + 1); }
  const local = d.filter((x) => x.origin === 'crowdsec' || x.origin === 'cscli');
  return {
    sum: `${d.length.toLocaleString('en-US')} blocked`,
    stats: [{ label: 'Decisions', value: d.length.toLocaleString('en-US') }, { label: 'Bans', value: bans.length.toLocaleString('en-US') }, { label: 'From your machines', value: local.length.toLocaleString('en-US'), tone: local.length ? 'warn' : undefined }],
    sections: [
      { title: 'Latest from your machines', rows: local.slice(-6).reverse().map((x) => ({ title: str(x.value, 60), sub: str(x.scenario, 80), right: `${str(x.type, 12)} · ${str(x.duration, 20)}`, tone: 'warn' })), empty: 'Nothing blocked by your own machines right now.' },
      { title: 'Why', rows: [...byScenario.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => ({ title: k, right: n.toLocaleString('en-US') })) },
    ],
    links: null,
  };
});
