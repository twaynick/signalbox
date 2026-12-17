// Ad blocking: Pi-hole (v6 REST API) and AdGuard Home. Today's queries, how many were blocked,
// and pausing blocking for a few minutes (both, with one button).

import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); phSid = undefined; };

/* ---------- Pi-hole v6 ----------
   Sign in once with the password (or an app password) and keep the session: Pi-hole allows only a few
   at a time, so SignalBox reuses one instead of signing in for every request. */

let phSid; // undefined = not signed in yet; else a promise of the session id (null when Pi-hole has no password)

async function phLogin(s) {
  let r;
  try {
    r = await request(`${s.url}/api/auth`, { method: 'POST', body: { password: s.password || '' }, service: 'Pi-hole', timeout: 8000 });
  } catch (err) {
    if (/answered 401/.test(err.message)) throw new UpstreamError('Pi-hole didn\'t accept that password', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Pi-hole 6 (SignalBox needs Pi-hole v6 or newer)', 400);
    if (/answered 429/.test(err.message)) throw new UpstreamError('Pi-hole is refusing sign-ins for a moment (too many tries). Wait a minute.', 400);
    throw err;
  }
  const sess = r && r.session;
  if (!sess || !sess.valid) throw new UpstreamError('Pi-hole didn\'t accept that password', 400);
  return sess.sid || null;
}

async function ph(path, { method = 'GET', body, conn } = {}) {
  const s = conn || need('pihole');
  let sid;
  if (conn) sid = await phLogin(s);
  else {
    // Requests made at the same moment share one sign-in
    if (phSid === undefined) phSid = phLogin(s).catch((err) => { phSid = undefined; throw err; });
    sid = await phSid;
  }
  const stale = phSid;
  const go = () => request(`${s.url}/api${path}`, { method, body, service: 'Pi-hole', timeout: 8000, headers: sid ? { 'X-FTL-SID': sid } : {} });
  try {
    return await go();
  } catch (err) {
    if (conn || !/answered 401/.test(err.message)) throw err;
    // The session ran out: sign in again once (and only once, if several requests noticed together)
    if (phSid === stale) phSid = phLogin(s).catch((e) => { phSid = undefined; throw e; });
    sid = await phSid;
    return go();
  }
}

export async function testPihole(conn) {
  const v = await ph('/info/version', { conn }).catch(() => null);
  const core = v && v.version && v.version.core && v.version.core.local;
  if (!core) {
    const st = await ph('/stats/summary', { conn });
    if (!st || !st.queries) throw new UpstreamError('That doesn\'t look like Pi-hole 6', 400);
  }
  return { version: core ? String(core.version || '').replace(/^v/, '') : '' };
}

const pihole = remember(10000, async () => {
  const [st, bl, top] = await Promise.all([ph('/stats/summary'), ph('/dns/blocking'), ph('/stats/top_domains?blocked=true&count=5').catch(() => null)]);
  const q = (st && st.queries) || {};
  return {
    id: 'pihole', name: 'Pi-hole', queries: num(q.total), blocked: num(q.blocked), pct: Math.round(num(q.percent_blocked) * 10) / 10,
    listSize: num(st && st.gravity && st.gravity.domains_being_blocked), clients: num(st && st.clients && st.clients.active),
    on: bl && bl.blocking === 'enabled', resumeIn: bl && bl.timer ? Math.round(num(bl.timer)) : null,
    top: ((top && top.domains) || []).map((d) => ({ domain: String(d.domain || ''), count: num(d.count) })),
  };
});

/* ---------- AdGuard Home (HTTP basic auth) ---------- */

const basic = (s) => ({ Authorization: `Basic ${Buffer.from(`${s.username || ''}:${s.password || ''}`).toString('base64')}` });
async function ag(path, { method = 'GET', body, conn } = {}) {
  const s = conn || need('adguard');
  try {
    return await request(`${s.url}/control${path}`, { method, body, service: 'AdGuard Home', timeout: 8000, headers: basic(s) });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('AdGuard Home didn\'t accept that username and password', 400);
    throw err;
  }
}

export async function testAdguard(conn) {
  const st = await ag('/status', { conn });
  if (!st || st.version == null || st.protection_enabled == null) throw new UpstreamError('That doesn\'t look like AdGuard Home', 400);
  return { version: String(st.version).replace(/^v/, '') };
}

const adguard = remember(10000, async () => {
  const [st, stats] = await Promise.all([ag('/status'), ag('/stats')]);
  const total = num(stats && stats.num_dns_queries);
  const blocked = num(stats && stats.num_blocked_filtering);
  return {
    id: 'adguard', name: 'AdGuard Home', queries: total, blocked, pct: total ? Math.round((blocked / total) * 1000) / 10 : 0,
    listSize: null, clients: null, on: !!st.protection_enabled,
    resumeIn: st.protection_disabled_duration ? Math.round(num(st.protection_disabled_duration) / 1000) : null,
    top: ((stats && stats.top_blocked_domains) || []).slice(0, 5).map((o) => { const [domain, count] = Object.entries(o)[0] || ['', 0]; return { domain, count: num(count) }; }),
  };
});

/* ---------- Together ---------- */

export async function overview() {
  const jobs = [];
  if (svc('pihole')) jobs.push(pihole());
  if (svc('adguard')) jobs.push(adguard());
  const parts = await Promise.allSettled(jobs);
  const servers = parts.filter((p) => p.status === 'fulfilled').map((p) => p.value);
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  const queries = servers.reduce((a, x) => a + x.queries, 0);
  const blocked = servers.reduce((a, x) => a + x.blocked, 0);
  return { servers, queries, blocked, pct: queries ? Math.round((blocked / queries) * 1000) / 10 : 0, errors };
}

/** Pause blocking everywhere for `minutes` (1 to 60), or turn it back on (minutes = 0). */
export async function setBlocking(minutes) {
  const m = Math.floor(num(minutes, -1));
  if (!(m >= 0 && m <= 60)) throw new UpstreamError('Pick 0 to 60 minutes', 400);
  const jobs = [];
  if (svc('pihole')) jobs.push(ph('/dns/blocking', { method: 'POST', body: m ? { blocking: false, timer: m * 60 } : { blocking: true, timer: null } }));
  if (svc('adguard')) jobs.push(ag('/protection', { method: 'POST', body: m ? { enabled: false, duration: m * 60000 } : { enabled: true } }));
  if (!jobs.length) throw new UpstreamError('Connect Pi-hole or AdGuard Home first', 400);
  const parts = await Promise.allSettled(jobs);
  caches.forEach((c) => c.clear());
  const errors = parts.filter((p) => p.status === 'rejected').map((p) => p.reason.message);
  if (errors.length === parts.length) throw new UpstreamError(errors[0], 502);
  return { ok: true, errors, message: m ? `Ad blocking paused for ${m} min` : 'Ad blocking is back on' };
}
