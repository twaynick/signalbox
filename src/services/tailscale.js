// Tailscale: every machine on your tailnet, online or not, its Tailscale IP, and which need attention
// (an update waiting, a key about to expire, waiting for approval). Read from Tailscale's own API.
// Takes either an API access token (tskey-api-…, expires after at most 90 days) or, better, an OAuth
// client secret (tskey-client-…, doesn't expire) with the devices:core:read scope.

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); tokens.clear(); };

export const API = 'https://api.tailscale.com';
const tokens = new Map(); // secret → { token, until }
const pending = new Map();
const base = (s) => String(s.url || API).replace(/\/api\/v2\/?$/, '');

async function oauthToken(s, timeout) {
  const t = tokens.get(s.key);
  if (t && Date.now() < t.until) return t.token;
  if (!pending.has(s.key)) {
    pending.set(s.key, (async () => {
      let res;
      try {
        // Tailscale reads the client from the secret itself; client_id just has to be there
        res = await fetch(`${base(s)}/api/v2/oauth/token`, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeout),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({ client_id: 'signalbox', client_secret: s.key }).toString(),
        });
      } catch {
        throw new UpstreamError('Tailscale is unreachable', 504);
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) throw new UpstreamError('Tailscale refused that OAuth client secret', 400);
      if (!res.ok) throw new UpstreamError(`Tailscale answered ${res.status}`, 502);
      const d = await res.json().catch(() => null);
      if (!d || !d.access_token) throw new UpstreamError('Tailscale sent no access token back', 502);
      tokens.set(s.key, { token: d.access_token, until: Date.now() + Math.max(60, num(d.expires_in, 3600) - 300) * 1000 });
      return d.access_token;
    })().finally(() => pending.delete(s.key)));
  }
  return pending.get(s.key);
}

async function call(path, { conn, timeout = 10000 } = {}) {
  const s = conn || need('tailscale');
  const key = String(s.key || '');
  const bearer = key.startsWith('tskey-client-') ? await oauthToken(s, timeout) : key;
  return request(`${base(s)}/api/v2${path}`, { timeout, service: 'Tailscale', headers: { Authorization: `Bearer ${bearer}` } });
}

export async function test(conn) {
  let d;
  try {
    d = await call('/tailnet/-/devices', { conn, timeout: 8000 });
  } catch (err) {
    tokens.delete(conn.key);
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError(String(conn.key).startsWith('tskey-client-') ? 'Tailscale refused it. Give the OAuth client the Devices → Core → Read scope.' : 'Tailscale refused the access token (they expire after at most 90 days; an OAuth client secret doesn\'t)', 400);
    throw err;
  }
  tokens.delete(conn.key);
  if (!d || !Array.isArray(d.devices)) throw new UpstreamError('That doesn\'t look like the Tailscale API', 400);
  return { version: '', note: `${d.devices.length} ${d.devices.length === 1 ? 'machine' : 'machines'}` };
}

const SOON = 14 * 86400000;
const ONLINE_WINDOW = 5 * 60000;

export const overview = remember(30000, async () => {
  const d = await call('/tailnet/-/devices');
  const now = Date.now();
  const devices = (d.devices || []).map((x) => {
    const seen = Date.parse(x.lastSeen || '') || null;
    const expires = !x.keyExpiryDisabled && Date.parse(x.expires || '') ? Date.parse(x.expires) : null;
    const online = typeof x.connectedToControl === 'boolean' ? x.connectedToControl : !!(seen && now - seen < ONLINE_WINDOW);
    return {
      name: String(x.name || x.hostname || 'Machine').split('.')[0],
      host: x.hostname || '', os: x.os || '', user: String(x.user || '').split('@')[0],
      ip: (x.addresses || []).find((a) => /^100\./.test(a)) || (x.addresses || [])[0] || '',
      online, seen: online ? null : seen,
      update: !!x.updateAvailable, version: String(x.clientVersion || '').split('-')[0],
      expires, expiring: !!(expires && expires >= now && expires - now < SOON), expired: !!(expires && expires < now),
      waiting: x.authorized === false,
    };
  }).sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  return {
    devices,
    online: devices.filter((x) => x.online).length,
    updates: devices.filter((x) => x.update).length,
    expiring: devices.filter((x) => x.expiring).length,
    expired: devices.filter((x) => x.expired).length,
    waiting: devices.filter((x) => x.waiting).length,
  };
});
