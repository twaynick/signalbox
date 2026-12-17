// Tdarr: the transcode and health-check queues, what's done, what failed, space saved,
// and what each node is working on right now. Tdarr's server API is on port 8265.
// An API key is only needed when Tdarr's authentication is turned on (sent as x-api-key).

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const headers = (s) => (s.key ? { 'x-api-key': s.key } : {});
const STATS = { data: { collection: 'StatisticsJSONDB', mode: 'getById', docID: 'statistics' } };

function stats(conn, timeout = 8000) {
  const s = conn || need('tdarr');
  return request(`${s.url}/api/v2/cruddb`, { method: 'POST', body: STATS, headers: headers(s), timeout, service: 'Tdarr' });
}

export async function test(conn) {
  let st;
  try {
    st = await stats(conn, 6000);
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Tdarr refused the API key (Tdarr → Tools → API keys)', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Tdarr\'s server (usually port 8265)', 400);
    throw err;
  }
  if (!st || typeof st !== 'object' || !('totalFileCount' in st || 'table1Count' in st)) throw new UpstreamError('That doesn\'t look like Tdarr', 400);
  let version = '';
  try { const s = await request(`${conn.url}/api/v2/status`, { headers: headers(conn), timeout: 4000, service: 'Tdarr' }); version = String((s && s.version) || ''); } catch { /* older Tdarr */ }
  return { version };
}

const count = (st, n) => num(st[`table${n}ViewableCount`] || st[`table${n}Count`]);

export const overview = remember(10000, async () => {
  const s = need('tdarr');
  const [st, nodes] = await Promise.all([stats(), request(`${s.url}/api/v2/get-nodes`, { headers: headers(s), timeout: 8000, service: 'Tdarr' }).catch(() => ({}))]);
  const working = [];
  for (const n of Object.values(nodes || {})) {
    for (const w of Object.values((n && n.workers) || {})) {
      const file = String(w.file || w.originalfile || '').split(/[\\/]/).pop();
      if (!file) continue;
      working.push({ node: String(n.nodeName || n._id || 'Node'), file, pct: Math.round(num(w.percentage) * 10) / 10, type: String(w.workerType || ''), eta: String(w.ETA || ''), fps: num(w.fps) });
    }
  }
  return {
    queue: count(st, 1) + count(st, 4), transcodeQueue: count(st, 1), healthQueue: count(st, 4),
    done: count(st, 2) + count(st, 5), failed: count(st, 3) + count(st, 6), transcodeFailed: count(st, 3), healthFailed: count(st, 6),
    files: num(st.totalFileCount), transcodes: num(st.totalTranscodeCount), healthChecks: num(st.totalHealthCheckCount),
    savedBytes: Math.round(num(st.sizeDiff) * 1e9), nodes: Object.keys(nodes || {}).length, working: working.sort((a, b) => b.pct - a.pct).slice(0, 8),
  };
});
