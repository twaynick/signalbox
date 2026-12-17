// Reverse proxies: Traefik (its API) and Nginx Proxy Manager (its admin API), shown together
// on one card: each site's domains, where it goes, whether it's working, and certificates
// that are about to expire.

import { need, svc } from './catalog.js';
import { cached, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); npmToken = null; };

const basic = (s) => (s.username || s.password ? { Authorization: `Basic ${Buffer.from(`${s.username || ''}:${s.password || ''}`).toString('base64')}` } : {});
const DAY = 86400000;

/* ---------- Traefik ---------- */

function traefik(path, { conn, timeout = 8000 } = {}) {
  const s = conn || need('traefik');
  return request(`${s.url}${path}`, { timeout, service: 'Traefik', headers: basic(s) });
}

export async function testTraefik(conn) {
  let v;
  try {
    v = await traefik('/api/version', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 401/.test(err.message)) throw new UpstreamError(conn && (conn.username || conn.password) ? 'Traefik refused that username and password' : 'Traefik\'s API is behind a sign-in. Enter its basic auth username and password', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('Traefik\'s API isn\'t at that address. Turn on api (and api.insecure for port 8080), or use your dashboard\'s address', 400);
    throw err;
  }
  if (!v || !v.Version) throw new UpstreamError('That doesn\'t look like Traefik\'s API', 400);
  return { version: String(v.Version).replace(/^v/, '') };
}

/** Host(`a.example.com`) || Host(`b.example.com`) → ['a.example.com', 'b.example.com'] */
export function hostsFromRule(rule) {
  const out = [];
  for (const m of String(rule || '').matchAll(/Host(?:SNI)?\(([^)]*)\)/g)) {
    for (const q of m[1].matchAll(/[`"']([^`"']+)[`"']/g)) out.push(q[1]);
  }
  return out;
}

async function traefikSites() {
  const [routers, services] = await Promise.all([traefik('/api/http/routers'), traefik('/api/http/services').catch(() => [])]);
  const svcByName = new Map((Array.isArray(services) ? services : []).map((x) => [x.name, x]));
  return (Array.isArray(routers) ? routers : []).filter((r) => r.provider !== 'internal').map((r) => {
    const target = svcByName.get(r.service) || svcByName.get(`${r.service}@${r.provider}`) || null;
    const servers = target && target.serverStatus ? Object.entries(target.serverStatus) : [];
    const downServers = servers.filter(([, st]) => String(st).toUpperCase() !== 'UP');
    const errs = Array.isArray(r.error) ? r.error : [];
    let status = r.status === 'disabled' ? 'error' : r.status === 'warning' ? 'warn' : 'ok';
    if (status === 'ok' && servers.length && downServers.length === servers.length) status = 'error';
    else if (status === 'ok' && downServers.length) status = 'warn';
    const lb = target && target.loadBalancer && Array.isArray(target.loadBalancer.servers) ? target.loadBalancer.servers.map((x) => x.url).filter(Boolean) : [];
    return {
      source: 'traefik', id: `traefik:${r.name}`, name: r.name.replace(/@.*$/, ''), domains: hostsFromRule(r.rule), target: lb[0] || r.service || '',
      status, note: errs[0] ? String(errs[0]).slice(0, 200) : downServers.length ? `${downServers.length} of ${servers.length} servers down` : '',
      tls: !!r.tls, certDays: null, enabled: r.status !== 'disabled',
    };
  });
}

/* ---------- Nginx Proxy Manager ---------- */

let npmToken = null; // { token, until, user }

async function npmSignIn(s, timeout = 8000) {
  let r;
  try {
    r = await request(`${s.url}/api/tokens`, { method: 'POST', timeout, service: 'Nginx Proxy Manager', body: { identity: s.username || '', secret: s.password || '' } });
  } catch (err) {
    if (/answered (400|401|403)/.test(err.message)) throw new UpstreamError('Nginx Proxy Manager refused that email and password', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Nginx Proxy Manager (use its admin address, usually port 81)', 400);
    throw err;
  }
  if (r && r.requires_2fa) throw new UpstreamError('That account uses two-factor sign-in. Make a separate Nginx Proxy Manager user without it for SignalBox', 400);
  if (!r || !r.token) throw new UpstreamError('That doesn\'t look like Nginx Proxy Manager', 400);
  const until = Date.parse(r.expires) || Date.now() + 3600000;
  return { token: r.token, until: until - 5 * 60000, user: `${s.url}|${s.username}` };
}

async function npm(path, { conn, timeout = 8000 } = {}) {
  const s = conn || need('npm');
  const key = `${s.url}|${s.username}`;
  if (conn || !npmToken || npmToken.user !== key || Date.now() > npmToken.until) {
    const t = await npmSignIn(s, timeout);
    if (conn) return request(`${s.url}${path}`, { timeout, service: 'Nginx Proxy Manager', headers: { Authorization: `Bearer ${t.token}` } });
    npmToken = t;
  }
  try {
    return await request(`${s.url}${path}`, { timeout, service: 'Nginx Proxy Manager', headers: { Authorization: `Bearer ${npmToken.token}` } });
  } catch (err) {
    if (!/answered 401/.test(err.message)) throw err;
    npmToken = await npmSignIn(s, timeout); // the token ran out early (NPM restarted): once more
    return request(`${s.url}${path}`, { timeout, service: 'Nginx Proxy Manager', headers: { Authorization: `Bearer ${npmToken.token}` } });
  }
}

export async function testNpm(conn) {
  const info = await npm('/api/', { conn, timeout: 6000 });
  const v = info && info.version;
  return { version: v && v.major != null ? `${v.major}.${v.minor}.${v.revision}` : '' };
}

async function npmSites() {
  const hosts = await npm('/api/nginx/proxy-hosts?expand=certificate');
  return (Array.isArray(hosts) ? hosts : []).map((x) => {
    const meta = x.meta || {};
    const cert = x.certificate && x.certificate.expires_on ? x.certificate : null;
    const certDays = cert ? Math.floor((Date.parse(cert.expires_on) - Date.now()) / DAY) : null;
    const enabled = x.enabled !== false && x.enabled !== 0;
    const status = !enabled ? 'off' : meta.nginx_online === false ? 'error' : certDays != null && certDays < 0 ? 'error' : certDays != null && certDays <= 14 ? 'warn' : 'ok';
    return {
      source: 'npm', id: `npm:${x.id}`, name: (x.domain_names || [])[0] || `Host ${x.id}`, domains: x.domain_names || [],
      target: `${x.forward_scheme || 'http'}://${x.forward_host}:${x.forward_port}`,
      status, note: meta.nginx_online === false && meta.nginx_err ? String(meta.nginx_err).split('\n')[0].slice(0, 200) : '',
      tls: !!x.certificate_id, certDays, enabled,
    };
  });
}

/* ---------- Together ---------- */

export const overview = remember(30000, async () => {
  const errors = [];
  const sources = [];
  const parts = await Promise.all([
    svc('traefik') ? traefikSites().then((x) => { sources.push('traefik'); return x; }).catch((e) => { errors.push(`Traefik: ${e.message}`); return []; }) : [],
    svc('npm') ? npmSites().then((x) => { sources.push('npm'); return x; }).catch((e) => { errors.push(`Nginx Proxy Manager: ${e.message}`); return []; }) : [],
  ]);
  const sites = parts.flat();
  if (!sources.length && errors.length) throw new UpstreamError(errors.join(' · '), 502);
  const order = { error: 0, warn: 1, ok: 2, off: 3 };
  sites.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  return {
    sites, errors,
    problems: sites.filter((x) => x.status === 'error').length,
    warnings: sites.filter((x) => x.status === 'warn').length,
    certsSoon: sites.filter((x) => x.certDays != null && x.certDays <= 14).map((x) => ({ name: x.name, days: x.certDays })),
  };
});
