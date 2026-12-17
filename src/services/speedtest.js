// Speedtest Tracker: the latest internet speed test, the last few, and starting a new one.
// Uses an API token (Speedtest Tracker → API Tokens) with "Read results" (and "Run speedtest" for the button).

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { method = 'GET', conn, timeout = 8000 } = {}) {
  const s = conn || need('speedtest');
  return request(`${s.url}/api/v1${path}`, { method, timeout, service: 'Speedtest Tracker', headers: { Authorization: `Bearer ${s.key || ''}` }, ...(method === 'POST' ? { body: {} } : {}) });
}

export async function test(conn) {
  try {
    await call('/results?per_page=1', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Speedtest Tracker refused that token (it needs the "Read results" ability)', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Speedtest Tracker 1.x (its API is under /api/v1)', 400);
    throw err;
  }
  return { version: '' };
}

const mbps = (bits, bytes) => Math.round((bits != null ? num(bits) : num(bytes) * 8) / 1e4) / 100;
const shape = (r) => ({
  id: num(r.id), at: r.created_at || null, status: String(r.status || '').toLowerCase(), healthy: r.healthy !== false,
  down: mbps(r.download_bits, r.download), up: mbps(r.upload_bits, r.upload), ping: Math.round(num(r.ping) * 10) / 10,
  isp: (r.data && r.data.isp) || '', server: (r.data && r.data.server && [r.data.server.name, r.data.server.location].filter(Boolean).join(' · ')) || '',
});

export const overview = remember(60000, async () => {
  const list = await call('/results?per_page=20');
  const results = ((list && list.data) || []).map(shape).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const done = results.filter((r) => r.status === 'completed');
  const avg = (k) => (done.length ? Math.round((done.reduce((a, r) => a + r[k], 0) / done.length) * 10) / 10 : null);
  return { latest: done[0] || null, running: results.some((r) => r.status === 'started' || r.status === 'running' || r.status === 'checking'), recent: done.slice(0, 12).reverse(), avgDown: avg('down'), avgUp: avg('up'), lastFailed: results[0] && results[0].status === 'failed' ? results[0] : null };
});

export async function run() {
  try {
    await call('/speedtests/run', { method: 'POST', timeout: 15000 });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('The token can\'t start tests. Give it the "Run speedtest" ability in Speedtest Tracker.', 400);
    throw err;
  }
  clearCaches();
  return { ok: true, message: 'Speed test started' };
}
