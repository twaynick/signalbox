// Prowlarr: the indexer manager behind Radarr and Sonarr. SignalBox shows whether its indexers are
// healthy, which ones are failing and why, and today's searches and grabs; admins can test them all.
// API v1, X-Api-Key header. Checked against Prowlarr's openapi.json (2026-12).

import { svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, conn, opts = {}) {
  const s = conn || svc('prowlarr');
  if (!s) throw new UpstreamError('Prowlarr isn\'t connected', 400);
  return request(`${s.url}/api/v1${path}`, { timeout: 5000, ...opts, service: 'Prowlarr', headers: { 'X-Api-Key': s.key || '' } });
}

function friendly(err, conn) {
  if (/answered 401|answered 403/.test(err.message)) return new UpstreamError('Prowlarr refused the API key. Copy it from Settings → General → Security.', 400);
  if (/unreachable|timed out/.test(err.message)) return new UpstreamError(`Can't reach Prowlarr at ${conn.url}`, 400);
  if (/answered 404/.test(err.message)) return new UpstreamError('That address answered, but it isn\'t Prowlarr', 400);
  return err;
}

export async function test(conn) {
  try {
    const s = await call('/system/status', conn);
    if (!s || !s.version) throw new UpstreamError('That doesn\'t look like Prowlarr', 400);
    if (s.appName && !/prowlarr/i.test(s.appName)) throw new UpstreamError(`That's ${s.appName}, not Prowlarr`, 400);
    return { version: s.version };
  } catch (err) {
    throw friendly(err, conn);
  }
}

const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const words = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);

/** Everything the dashboard card shows, in one go. */
export const summary = remember(60000, async () => {
  const [indexers, status, health, stats] = await Promise.all([
    call('/indexer', null, { timeout: 8000 }),
    call('/indexerstatus'),
    call('/health').catch(() => []),
    call(`/indexerstats?startDate=${encodeURIComponent(midnight().toISOString())}`, null, { timeout: 8000 }).catch(() => null),
  ]);
  const list = indexers || [];
  const name = new Map(list.map((i) => [i.id, i.name]));
  const now = Date.now();
  const failing = (status || [])
    .filter((s) => s.disabledTill && Date.parse(s.disabledTill) > now && name.has(s.indexerId))
    .map((s) => ({ id: s.indexerId, name: name.get(s.indexerId), until: s.disabledTill, since: s.initialFailure || s.mostRecentFailure || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const per = ((stats && stats.indexers) || []).filter((x) => name.has(x.indexerId));
  const sum = (k) => per.reduce((a, x) => a + num(x[k]), 0);
  return {
    total: list.length,
    enabled: list.filter((i) => i.enable).length,
    failing,
    health: (health || []).filter((x) => x.type === 'error' || x.type === 'warning').map((x) => ({ type: x.type, message: words(x.message) })).slice(0, 5),
    today: {
      queries: sum('numberOfQueries') + sum('numberOfRssQueries'),
      grabs: sum('numberOfGrabs'),
      failed: sum('numberOfFailedQueries') + sum('numberOfFailedGrabs') + sum('numberOfFailedRssQueries'),
    },
    busiest: per.map((x) => ({ name: x.indexerName || name.get(x.indexerId), queries: num(x.numberOfQueries) + num(x.numberOfRssQueries), grabs: num(x.numberOfGrabs), ms: num(x.averageResponseTime) }))
      .filter((x) => x.queries || x.grabs).sort((a, b) => b.grabs - a.grabs || b.queries - a.queries).slice(0, 5),
  };
});

/** Tests every indexer. Prowlarr answers 400 when any fail, with the failures in the body. */
export async function testAll() {
  const s = svc('prowlarr');
  if (!s) throw new UpstreamError('Prowlarr isn\'t connected', 400);
  const res = await request(`${s.url}/api/v1/indexer/testall`, { method: 'POST', timeout: 60000, raw: true, service: 'Prowlarr', headers: { 'X-Api-Key': s.key || '', 'Content-Type': 'application/json', Accept: 'application/json' } });
  if (res.status !== 200 && res.status !== 400) throw new UpstreamError(`Prowlarr answered ${res.status}`, 502);
  let body = [];
  try { body = JSON.parse((await res.text()) || '[]'); } catch { body = []; }
  const names = new Map(((await call('/indexer').catch(() => [])) || []).map((i) => [i.id, i.name]));
  clearCaches();
  const results = (Array.isArray(body) ? body : []).map((r) => ({
    name: names.get(r.id) || `Indexer ${r.id}`, ok: !!r.isValid,
    why: (r.validationFailures || []).map((f) => words(f.errorMessage)).filter(Boolean).join(' · '),
  }));
  const bad = results.filter((r) => !r.ok);
  return { ok: !bad.length, tested: results.length, failed: bad, message: bad.length ? `${bad.length} of ${results.length} indexers failed` : `All ${results.length} indexers work` };
}
