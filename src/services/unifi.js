// UniFi Network: devices (gateways, switches, access points) up or down, and how many clients are on,
// through the official Network Integration API with an API key (UniFi Network → Settings → Control Plane →
// Integrations). Consoles use a self-signed certificate, which gets pinned on first use.

import { links, need } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';
import { pinnedRequest, pinNote, trustOnFirstUse } from '../pinned.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); prefixes.clear(); };

// UniFi OS consoles (UDM, UCG, Cloud Key) serve it under /proxy/network; a self-hosted Network server may not
const PREFIXES = ['/proxy/network/integration/v1', '/integration/v1'];
const prefixes = new Map(); // url → the prefix that worked
const root = (s) => String(s.url).replace(/\/(proxy\/network\/)?integration\/v1\/?$/, '');

async function call(path, { conn, pin, timeout = 8000 } = {}) {
  const s = conn || need('unifi');
  const p = pin === undefined ? s.pin || null : pin;
  const go = (prefix) => pinnedRequest(`${root(s)}${prefix}${path}`, { headers: { 'X-API-KEY': s.key || '' }, pin: p, timeout, service: 'UniFi' });
  const known = prefixes.get(root(s));
  if (known) return go(known);
  let last;
  for (const prefix of PREFIXES) {
    try {
      const r = await go(prefix);
      prefixes.set(root(s), prefix);
      return r;
    } catch (err) {
      if (!/answered 404/.test(err.message)) throw err;
      last = err;
    }
  }
  throw last;
}

export async function test(conn) {
  const { result, pin } = await trustOnFirstUse(conn, async (p) => {
    let info;
    try {
      info = await call('/info', { conn, pin: p, timeout: 6000 });
    } catch (err) {
      if (/answered 40[13]/.test(err.message)) throw new UpstreamError('UniFi refused the API key. Make one under UniFi Network → Settings → Control Plane → Integrations.', 400);
      if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like UniFi Network, or it\'s too old for the Integration API (Network 9.0 or newer). Use the console\'s address, like https://192.168.1.1', 400);
      throw err;
    }
    if (!info || !info.applicationVersion) throw new UpstreamError('That doesn\'t look like UniFi Network', 400);
    const sites = await call('/sites?limit=50', { conn, pin: p, timeout: 6000 });
    return { version: String(info.applicationVersion), sites: num(sites && (sites.totalCount ?? (sites.data || []).length)) };
  }, 'UniFi');
  prefixes.delete(root(conn));
  return { version: result.version, note: [pinNote(pin), `${result.sites} ${result.sites === 1 ? 'site' : 'sites'}`].filter(Boolean).join('. '), ...(pin ? { pin } : {}) };
}

const STATE = { ONLINE: 'Online', OFFLINE: 'Offline', PENDING_ADOPTION: 'Waiting to adopt', UPDATING: 'Updating', GETTING_READY: 'Getting ready', ADOPTING: 'Adopting', DELETING: 'Removing', CONNECTION_INTERRUPTED: 'Connection lost', ISOLATED: 'Isolated' };
const ID = /^[0-9a-f-]{8,40}$/i;

async function site(x) {
  const id = String(x.id || '');
  if (!ID.test(id)) return null;
  const [devices, clients] = await Promise.all([
    call(`/sites/${id}/devices?limit=200`),
    call(`/sites/${id}/clients?limit=200`).catch(() => null),
  ]);
  const list = ((devices && devices.data) || []).map((d) => {
    const state = String(d.state || '').toUpperCase();
    return {
      id: String(d.id || ''), name: d.name || d.model || d.macAddress || 'Device', model: d.model || '', ip: d.ipAddress || '',
      state: STATE[state] || (state ? state.charAt(0) + state.slice(1).toLowerCase().replace(/_/g, ' ') : 'Unknown'),
      online: state === 'ONLINE', busy: ['UPDATING', 'GETTING_READY', 'ADOPTING', 'PENDING_ADOPTION'].includes(state),
      update: !!d.firmwareUpdatable,
    };
  }).sort((a, b) => Number(a.online) - Number(b.online) || a.name.localeCompare(b.name));
  const cl = (clients && clients.data) || [];
  const type = (t) => cl.filter((c) => String(c.type || '').toUpperCase() === t).length;
  return {
    name: x.name || x.internalReference || 'Default',
    devices: list,
    online: list.filter((d) => d.online).length,
    offline: list.filter((d) => !d.online && !d.busy).length,
    clients: clients ? { total: num(clients.totalCount ?? cl.length), wired: type('WIRED'), wireless: type('WIRELESS'), vpn: type('VPN') } : null,
  };
}

export const overview = remember(20000, async () => {
  const sites = await call('/sites?limit=10');
  const out = (await Promise.all(((sites && sites.data) || []).slice(0, 10).map(site))).filter(Boolean);
  return {
    sites: out,
    devices: out.reduce((a, x) => a + x.devices.length, 0),
    online: out.reduce((a, x) => a + x.online, 0),
    offline: out.reduce((a, x) => a + x.offline, 0),
    clients: out.reduce((a, x) => a + (x.clients ? x.clients.total : 0), 0),
    links: links('unifi'),
  };
});
