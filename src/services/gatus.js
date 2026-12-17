// Gatus: every endpoint it checks, up or down, with response time and 24-hour uptime.
// Reads /api/v1/endpoints/statuses; basic auth only when Gatus has security.basic turned on.

import { need } from './catalog.js';
import { cached, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const basic = (s) => (s.username || s.password ? { Authorization: `Basic ${Buffer.from(`${s.username || ''}:${s.password || ''}`).toString('base64')}` } : {});

function call(path, { conn, timeout = 8000, raw = false } = {}) {
  const s = conn || need('gatus');
  return request(`${s.url}${path}`, { timeout, raw, service: 'Gatus', headers: basic(s) });
}

export async function test(conn) {
  let list;
  try {
    list = await call('/api/v1/endpoints/statuses', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 401/.test(err.message)) throw new UpstreamError(conn && (conn.username || conn.password) ? 'Gatus refused that username and password' : 'Gatus asks for a sign-in. Enter the username and password from its security.basic settings', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Gatus (it\'s usually port 8080)', 400);
    throw err;
  }
  if (!Array.isArray(list)) throw new UpstreamError('That doesn\'t look like Gatus', 400);
  return { version: '', note: `${list.length} endpoints` };
}

/** 24-hour uptime as a percentage (Gatus answers with a ratio like 0.9987), or null */
async function uptime24h(key) {
  try {
    const res = await call(`/api/v1/endpoints/${encodeURIComponent(key)}/uptimes/24h`, { raw: true });
    if (!res.ok) return null;
    const n = Number((await res.text()).trim());
    return Number.isFinite(n) ? Math.round(n * 10000) / 100 : null;
  } catch { return null; }
}

export const overview = remember(30000, async () => {
  const list = await call('/api/v1/endpoints/statuses');
  const eps = (Array.isArray(list) ? list : []).map((e) => {
    const results = Array.isArray(e.results) ? e.results : [];
    const last = results[results.length - 1];
    return {
      id: String(e.key || e.name),
      key: String(e.key || ''),
      name: e.group ? `${e.group} / ${e.name}` : String(e.name || e.key || ''),
      status: !last ? 'pending' : last.success ? 'up' : 'down',
      ms: last && Number(last.duration) > 0 ? Math.round(Number(last.duration) / 1e6) : null,
      error: last && !last.success && Array.isArray(last.errors) && last.errors.length ? String(last.errors[0]).slice(0, 200) : '',
    };
  });
  // Uptime is one request per endpoint: only for the first 60, the rest show without it
  const ups = await Promise.all(eps.slice(0, 60).map((e) => (e.key ? uptime24h(e.key) : null)));
  return eps.map((e, i) => ({ id: e.id, name: e.name, type: 'gatus', status: e.status, ms: e.ms, uptime24h: ups[i] ?? null, certDays: null, error: e.error }));
});
