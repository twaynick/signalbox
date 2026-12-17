// Gluetun: is the VPN up, what public IP and country the internet sees, and the forwarded port.
// Read from its HTTP control server (port 8000). Current Gluetun versions need a role for every route, so
// SignalBox sends an API key (X-API-Key) from a role the admin set up; older versions need none.

import { need } from './catalog.js';
import { cached, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { conn, timeout = 8000 } = {}) {
  const s = conn || need('gluetun');
  return request(`${s.url}${path}`, { timeout, service: 'Gluetun', headers: s.key ? { 'X-API-Key': s.key } : {} });
}

// Newer Gluetun has /v1/vpn/status; versions before 3.33 only /v1/openvpn/status
async function vpnStatus(conn, timeout) {
  try {
    return await call('/v1/vpn/status', { conn, timeout });
  } catch (err) {
    if (!/answered 404/.test(err.message)) throw err;
    return call('/v1/openvpn/status', { conn, timeout });
  }
}

export async function test(conn) {
  let st;
  try {
    st = await vpnStatus(conn, 6000);
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError(conn && conn.key ? 'Gluetun refused the API key. Check the role in its control server settings allows GET /v1/vpn/status' : 'Gluetun wants a sign-in. Give SignalBox a role with an API key (see the ⓘ) and enter the key', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Gluetun\'s control server (it\'s usually port 8000)', 400);
    throw err;
  }
  if (!st || typeof st.status !== 'string') throw new UpstreamError('That doesn\'t look like Gluetun\'s control server', 400);
  return { version: '', note: `VPN ${st.status}` };
}

// A route the role doesn't allow (401/403) or an old Gluetun lacks (404) is simply left out
const optional = (p) => p.catch((err) => { if (/answered (40[134])/.test(err.message)) return null; throw err; });

export const overview = remember(15000, async () => {
  const [st, ip, pf, dnsSt] = await Promise.all([
    vpnStatus(),
    optional(call('/v1/publicip/ip')),
    optional(call('/v1/portforward').catch((err) => (/answered 404/.test(err.message) ? call('/v1/openvpn/portforwarded') : Promise.reject(err)))),
    optional(call('/v1/dns/status')),
  ]);
  const status = String((st && st.status) || 'unknown');
  return {
    status,
    up: status === 'running',
    ip: (ip && (ip.public_ip || ip.ip)) || '',
    country: (ip && ip.country) || '',
    region: (ip && ip.region) || '',
    city: (ip && ip.city) || '',
    org: (ip && ip.organization) || '',
    port: pf && Number(pf.port) > 0 ? Number(pf.port) : null,
    dns: dnsSt ? String(dnsSt.status || '') : '',
  };
});
