// Network extras: OPNsense and pfSense (gateways, traffic, updates), wg-easy (VPN peers), Caddy (sites served),
// Cloudflare Tunnels and Pangolin (tunnel health, sites).

import { links, need } from './catalog.js';
import { num, request, UpstreamError } from '../util.js';
import { cacheSet, basic, bearer, base, tested, ago, bytes, str } from './kit.js';
import { pinnedRequest, pinNote, trustOnFirstUse } from '../pinned.js';

const { remember, clear } = cacheSet();
export const clearCaches = clear;

const gwTone = (st) => (/^(none|online|up)$/i.test(st) ? 'ok' : /loss|delay|warn/i.test(st) ? 'warn' : 'bad');
const gwLabel = (st) => (/^(none|online|up)$/i.test(st) ? 'Online' : /down|offline/i.test(st) ? 'Down' : /loss/i.test(st) ? 'Packet loss' : /delay/i.test(st) ? 'Slow' : str(st, 20) || 'Unknown');

/* ---------- OPNsense: an API key and secret (System → Access → Users → your user → API keys) ---------- */

function opn(path, conn, pin) {
  const s = conn || need('opnsense');
  return pinnedRequest(`${base(s)}/api${path}`, { service: 'OPNsense', timeout: 8000, headers: basic(s.username, s.password), pin: pin === undefined ? s.pin || null : pin });
}

export async function testOpnsense(conn) {
  const { result, pin } = await trustOnFirstUse(conn, (p) => tested(async () => {
    const fw = await opn('/core/firmware/status', conn, p);
    if (!fw || !fw.product) throw new UpstreamError('That doesn\'t look like OPNsense', 400);
    return { version: str(fw.product.product_version, 20) };
  }, { name: 'OPNsense', refused: 'OPNsense refused that key and secret (the user needs the gateway, diagnostics and firmware privileges)' }), 'OPNsense');
  return { ...result, note: pinNote(pin), ...(pin ? { pin } : {}) };
}

export const opnsenseCard = remember(30000, async () => {
  const [gw, fw, tr] = await Promise.all([opn('/routes/gateway/status'), opn('/core/firmware/status').catch(() => null), opn('/diagnostics/traffic/interface').catch(() => null)]);
  const gws = ((gw && gw.items) || []).map((g) => ({ title: str(g.name), sub: [g.address, g.delay && g.delay !== '~' ? `${g.delay} delay` : '', g.loss && g.loss !== '~' ? `${g.loss} loss` : ''].filter(Boolean).map((v) => str(v, 30)).join(' · '), right: gwLabel(g.status), tone: gwTone(g.status) }));
  const ifs = Object.entries((tr && tr.interfaces) || {}).slice(0, 6).map(([k, v]) => ({ title: str(v.name || k, 30), right: `↓ ${bytes(v['bytes received'])} · ↑ ${bytes(v['bytes transmitted'])}` }));
  const update = fw && /update|upgrade/.test(String(fw.status || ''));
  return {
    sum: gws.every((g) => g.tone === 'ok') ? 'All gateways up' : `${gws.filter((g) => g.tone !== 'ok').length} need attention`,
    stats: [{ label: 'Version', value: str(fw && fw.product && fw.product.product_version, 20) || '?' }, { label: 'Updates', value: update ? 'Available' : 'Up to date', tone: update ? 'warn' : 'ok' }],
    sections: [{ title: 'Gateways', rows: gws, empty: 'No gateways set up.' }, ...(ifs.length ? [{ title: 'Traffic since boot', rows: ifs }] : [])],
    links: links('opnsense'),
  };
});

/* ---------- pfSense: the REST API package (pfrest), X-API-Key ---------- */

function pf(path, conn, pin) {
  const s = conn || need('pfsense');
  return pinnedRequest(`${base(s)}/api/v2${path}`, { service: 'pfSense', timeout: 8000, headers: { 'X-API-Key': s.key || '' }, pin: pin === undefined ? s.pin || null : pin }).then((r) => (r && 'data' in r ? r.data : r));
}

export async function testPfsense(conn) {
  const { result, pin } = await trustOnFirstUse(conn, (p) => tested(async () => {
    const v = await pf('/system/version', conn, p);
    if (!v || !v.version) throw new UpstreamError('That doesn\'t look like pfSense with the REST API package', 400);
    return { version: str(v.version, 20) };
  }, { name: 'pfSense', refused: 'pfSense refused that API key', notIt: 'That doesn\'t look like pfSense with the REST API package (pfrest) installed' }), 'pfSense');
  return { ...result, note: pinNote(pin), ...(pin ? { pin } : {}) };
}

export const pfsenseCard = remember(30000, async () => {
  const [gw, sys, ifs] = await Promise.all([pf('/status/gateways'), pf('/status/system').catch(() => null), pf('/status/interfaces').catch(() => [])]);
  const gws = (Array.isArray(gw) ? gw : []).map((g) => ({ title: str(g.name), sub: [g.monitorip, g.delay ? `${g.delay} delay` : '', g.loss ? `${g.loss} loss` : ''].filter(Boolean).map((v) => str(v, 30)).join(' · '), right: gwLabel(g.status), tone: gwTone(g.status) }));
  return {
    sum: gws.every((g) => g.tone === 'ok') ? 'All gateways up' : `${gws.filter((g) => g.tone !== 'ok').length} need attention`,
    stats: sys ? [{ label: 'CPU', value: `${Math.round(num(sys.cpu_usage))}%` }, { label: 'Memory', value: `${Math.round(num(sys.mem_usage))}%` }, { label: 'Up', value: str(sys.uptime, 30) }] : [],
    sections: [
      { title: 'Gateways', rows: gws, empty: 'No gateways set up.' },
      { title: 'Interfaces', rows: (Array.isArray(ifs) ? ifs : []).slice(0, 6).map((i) => ({ title: str(i.descr || i.name, 30), right: `↓ ${bytes(i.inbytes)} · ↑ ${bytes(i.outbytes)}`, tone: /up|associated/i.test(String(i.status)) ? undefined : 'muted' })) },
    ],
    links: links('pfsense'),
  };
});

/* ---------- wg-easy v15: the admin username and password (HTTP basic auth) ---------- */

function wg(path, conn) {
  const s = conn || need('wgeasy');
  return request(`${base(s)}/api${path}`, { service: 'wg-easy', timeout: 8000, headers: basic(s.username, s.password) });
}

export function testWgeasy(conn) {
  return tested(async () => {
    const c = await wg('/client', conn);
    if (!Array.isArray(c) && !(c && Array.isArray(c.clients))) throw new UpstreamError('That doesn\'t look like wg-easy 15', 400);
    return { version: '' };
  }, { name: 'wg-easy', refused: 'wg-easy didn\'t accept that username and password (accounts with two-factor sign-in can\'t be used)', notIt: 'That doesn\'t look like wg-easy 15 or newer' });
}

export const wgeasyCard = remember(15000, async () => {
  const r = await wg('/client');
  const list = Array.isArray(r) ? r : (r && r.clients) || [];
  const online = (c) => c.latestHandshakeAt && Date.now() - Date.parse(c.latestHandshakeAt) < 3 * 60000;
  const on = list.filter(online).length;
  return {
    sum: `${on} connected`,
    stats: [{ label: 'Peers', value: String(list.length) }, { label: 'Connected', value: String(on), tone: on ? 'ok' : undefined }, { label: 'Turned off', value: String(list.filter((c) => c.enabled === false).length) }],
    sections: [{
      title: 'Peers',
      rows: list.slice().sort((a, b) => (Date.parse(b.latestHandshakeAt) || 0) - (Date.parse(a.latestHandshakeAt) || 0)).slice(0, 8).map((c) => ({
        title: str(c.name || 'Peer', 60), sub: [c.ipv4Address, c.transferRx != null ? `↓ ${bytes(c.transferRx)} · ↑ ${bytes(c.transferTx)}` : ''].filter(Boolean).map((v) => str(v, 60)).join(' · '),
        right: c.enabled === false ? 'Off' : online(c) ? 'Connected' : c.latestHandshakeAt ? ago(Date.parse(c.latestHandshakeAt)) : 'Never', tone: c.enabled === false ? 'muted' : online(c) ? 'ok' : undefined,
      })),
      empty: 'No peers yet.',
    }],
    links: links('wgeasy'),
  };
});

/* ---------- Caddy: its admin API (no key; it has to listen beyond localhost) ---------- */

const CADDY_REFUSED = 'Caddy answered but refused SignalBox. Check that the global options in your Caddyfile have "admin 0.0.0.0:2019", then restart Caddy (the first time, a reload isn\'t enough).';

// Not request(): Node's fetch() always sends Sec-Fetch-Mode, and since 2.11 Caddy treats anything with that
// header as a web page and answers 403 unless its origin is on the allowed list. pinnedRequest() uses node:http.
async function cd(path, conn) {
  const s = conn || need('caddy');
  try {
    return await pinnedRequest(`${base(s)}${path}`, { service: 'Caddy', timeout: 6000 });
  } catch (err) {
    if (err.upstream && (err.upstream.status === 401 || err.upstream.status === 403)) throw new UpstreamError(CADDY_REFUSED, 502, err.detail);
    throw err;
  }
}

/** Every host name in the config once, with where it goes. A host's own error pages and redirects aren't listed beside its proxy. */
export function caddySites(config) {
  const out = [];
  const servers = (config && config.apps && config.apps.http && config.apps.http.servers) || {};
  const walk = (routes, hosts) => {
    for (const r of routes || []) {
      const here = (r.match || []).flatMap((m) => m.host || []);
      const hs = here.length ? here : hosts;
      for (const hd of r.handle || []) {
        if (hd.handler === 'reverse_proxy') for (const h of hs) out.push({ host: str(h, 120), to: (hd.upstreams || []).map((u) => str(u.dial, 80)).join(', ') });
        else if (hd.handler === 'subroute') walk(hd.routes, hs);
        else if (hd.handler === 'file_server' || hd.handler === 'static_response') for (const h of hs) out.push({ host: str(h, 120), to: hd.handler === 'file_server' ? 'Files' : 'Fixed page' });
      }
    }
  };
  for (const srv of Object.values(servers)) walk(srv.routes, []);
  const byHost = new Map();
  for (const { host, to } of out) byHost.set(host, (byHost.get(host) || new Set()).add(to));
  return [...byHost].map(([host, tos]) => {
    const real = [...tos].filter((t) => t && t !== 'Fixed page');
    return { host, to: real.join(', ') || [...tos].join('') };
  });
}

export function testCaddy(conn) {
  return tested(async () => {
    const c = await cd('/config/', conn);
    if (c === null || typeof c !== 'object') throw new UpstreamError('That doesn\'t look like Caddy\'s admin API', 400);
    return { version: '' };
  }, { name: 'Caddy', notIt: 'That doesn\'t look like Caddy\'s admin API (it\'s usually port 2019)' });
}

export const caddyCard = remember(60000, async () => {
  const [c, ups] = await Promise.all([cd('/config/'), cd('/reverse_proxy/upstreams').catch(() => [])]);
  const sites = caddySites(c);
  const bad = new Set((Array.isArray(ups) ? ups : []).filter((u) => num(u.fails) > 0).map((u) => u.address));
  const failing = (x) => x.to.split(', ').some((d) => bad.has(d));
  sites.sort((a, b) => failing(b) - failing(a));
  return {
    sum: `${sites.length} ${sites.length === 1 ? 'site' : 'sites'}`,
    stats: [{ label: 'Sites', value: String(sites.length) }, { label: 'Upstreams failing', value: String(bad.size), tone: bad.size ? 'bad' : 'ok' }],
    sections: [{ title: 'Sites', rows: sites.slice(0, 50).map((x) => ({ title: x.host, sub: x.to, right: failing(x) ? 'Failing' : '', tone: failing(x) ? 'bad' : undefined })), empty: 'No sites with host names in the config.' }],
    links: null,
  };
});

/* ---------- Cloudflare Tunnels: an API token with Account → Cloudflare Tunnel → Read, plus the account ID ---------- */

function cf(path, conn) {
  const s = conn || need('cloudflared');
  if (!/^[0-9a-f]{32}$/i.test(String(s.account || ''))) throw new UpstreamError('Enter your Cloudflare account ID (32 letters and numbers, on the right of the Cloudflare dashboard\'s overview page)', 400);
  return request(`${base(s)}/accounts/${s.account}${path}`, { service: 'Cloudflare', timeout: 10000, headers: bearer(s.key) });
}

export function testCloudflared(conn) {
  return tested(async () => {
    const r = await cf('/cfd_tunnel?is_deleted=false&per_page=1', conn);
    if (!r || r.success !== true) throw new UpstreamError('Cloudflare didn\'t accept that token', 400);
    return { version: '' };
  }, { name: 'Cloudflare', refused: 'Cloudflare refused that token. It needs Account → Cloudflare Tunnel → Read, for this account.' });
}

const CF_TONE = { healthy: 'ok', degraded: 'warn', down: 'bad', inactive: 'muted' };
export const cloudflaredCard = remember(60000, async () => {
  const r = await cf('/cfd_tunnel?is_deleted=false&per_page=50');
  const list = (r && r.result) || [];
  const down = list.filter((t) => t.status === 'down' || t.status === 'degraded').length;
  return {
    sum: down ? `${down} need attention` : `${list.length} healthy`,
    sections: [{
      title: 'Cloudflare Tunnels',
      rows: list.map((t) => ({
        title: str(t.name, 80), sub: (t.connections || []).length ? `${t.connections.length} connection${t.connections.length === 1 ? '' : 's'} · ${[...new Set(t.connections.map((c) => str(c.colo_name, 10)))].join(', ')}` : 'No connections',
        right: str(t.status, 20).replace(/^./, (c) => c.toUpperCase()), tone: CF_TONE[t.status] || 'muted',
      })),
      empty: 'No tunnels in this account.',
    }],
    links: links('cloudflared'),
  };
});

/* ---------- Pangolin: the integration API (an organization API key and the org ID) ---------- */

function pg(path, conn) {
  const s = conn || need('pangolin');
  const org = String(s.org || '');
  if (!/^[\w-]{1,64}$/.test(org)) throw new UpstreamError('Enter your Pangolin organization ID', 400);
  return request(`${base(s).replace(/\/v1$/, '')}/v1/org/${encodeURIComponent(org)}${path}`, { service: 'Pangolin', timeout: 8000, headers: bearer(s.key) }).then((r) => (r && r.data ? r.data : r));
}

export function testPangolin(conn) {
  return tested(async () => {
    const d = await pg('/sites?limit=1', conn);
    if (!d || !Array.isArray(d.sites)) throw new UpstreamError('That doesn\'t look like Pangolin\'s integration API', 400);
    return { version: '' };
  }, { name: 'Pangolin', refused: 'Pangolin refused that API key (it needs to list sites and resources in this organization)', notIt: 'That doesn\'t look like Pangolin\'s integration API. Use its address, like https://api.example.com/v1.' });
}

export const pangolinCard = remember(60000, async () => {
  const [d, r] = await Promise.all([pg('/sites?limit=100'), pg('/resources?limit=100').catch(() => null)]);
  const sites = (d && d.sites) || [];
  const res = (r && r.resources) || [];
  const off = sites.filter((x) => x.online === false).length;
  return {
    sum: off ? `${off} site${off === 1 ? '' : 's'} offline` : `${sites.length} sites online`,
    stats: [{ label: 'Sites', value: String(sites.length) }, { label: 'Offline', value: String(off), tone: off ? 'bad' : 'ok' }, { label: 'Resources', value: String(res.length) }],
    sections: [
      { title: 'Pangolin sites', rows: sites.slice(0, 8).map((x) => ({ title: str(x.name, 80), sub: str(x.type, 20), right: x.online === false ? 'Offline' : x.online ? 'Online' : 'Local', tone: x.online === false ? 'bad' : x.online ? 'ok' : 'muted' })), empty: 'No sites yet.' },
      ...(res.length ? [{ title: 'Pangolin resources', rows: res.slice(0, 8).map((x) => ({ title: str(x.name, 80), sub: str(x.fullDomain || '', 120), right: x.enabled === false ? 'Off' : '', tone: x.enabled === false ? 'muted' : undefined })) }] : []),
    ],
    links: links('pangolin'),
  };
});
