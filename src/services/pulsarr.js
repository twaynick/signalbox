// Pulsarr: picks up what people add to their Plex watchlists and sends it to Radarr/Sonarr.
// SignalBox reads its requests (for the Requests page), each Plex user's watchlist (for the Watchlist page),
// and approves or rejects what's waiting in Pulsarr's approval queue.
// API: /v1 routes (no /api prefix), X-API-Key header. Checked against Pulsarr 1.2.0.

import { svc } from './catalog.js';
import { cached, isInt, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, conn, opts = {}) {
  const s = conn || svc('pulsarr');
  if (!s) throw new UpstreamError('Pulsarr isn\'t connected', 400);
  return request(`${s.url}${path}`, { timeout: 5000, ...opts, service: 'Pulsarr', headers: { 'X-API-Key': s.key || '' } });
}

/** A friendlier message for the two things that usually go wrong. */
function friendly(err, conn) {
  if (/answered 401|answered 403/.test(err.message)) return new UpstreamError('Pulsarr refused the API key. Make one under System → API keys.', 400);
  if (/unreachable|timed out/.test(err.message)) return new UpstreamError(`Can't reach Pulsarr at ${conn.url}`, 400);
  if (/answered 404/.test(err.message)) return new UpstreamError('That address answered, but it isn\'t Pulsarr (or it\'s older than 0.9)', 400);
  return err;
}

export async function test(conn) {
  try {
    const users = await call('/v1/users/list', conn);
    if (!users || !Array.isArray(users.users)) throw new UpstreamError('That doesn\'t look like Pulsarr', 400);
    const st = await call('/v1/system/update-status', conn).catch(() => null);
    return { version: (st && st.currentVersion) || '', users: users.users.length };
  } catch (err) {
    throw friendly(err, conn);
  }
}

/** Plex users Pulsarr follows: { id, name } where name is what people know them by. */
export const users = remember(5 * 60000, async () => {
  const d = await call('/v1/users/list');
  return ((d && d.users) || []).map((u) => ({
    id: num(u.id), name: u.alias || u.display_name || u.name || `User ${u.id}`, plexName: u.name || '', alias: u.alias || '', displayName: u.display_name || '', primary: !!u.is_primary_token,
  }));
});

/** tmdb:123 / tvdb:456 / imdb:tt123 → { tmdb, tvdb, imdb } */
export function ids(guids) {
  const out = {};
  for (const g of guids || []) {
    const m = /^(tmdb|tvdb|imdb):\/?\/?(.+)$/i.exec(String(g));
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'imdb') out.imdb = m[2];
    else if (isInt(m[2])) out[k] = Number(m[2]);
  }
  return out;
}

/** Pulsarr's statuses in SignalBox's words: pending (needs an OK), approved (sent, or about to be). */
const STATUS = { pending_approval: 'pending', pending: 'approved', requested: 'approved', grabbed: 'approved', notified: 'approved' };

function shape(it) {
  const type = it.contentType === 'show' ? 'show' : 'movie';
  return {
    source: 'pulsarr', sourceId: `${it.source === 'approval' ? 'a' : 'w'}${num(it.id)}`, approvalId: it.source === 'approval' ? num(it.id) : null,
    type, title: String(it.title || '').slice(0, 200), year: null, ids: ids(it.guids),
    status: STATUS[it.status] || 'approved', routed: it.status !== 'pending' && it.status !== 'pending_approval',
    createdAt: Date.parse(it.createdAt) || 0, who: { name: it.userName || '', pulsarrId: num(it.userId) },
  };
}

/** The newest requests across everyone (pending approvals first), at most 50: Pulsarr's own limit. */
export const requests = remember(30000, async () => {
  const d = await call('/v1/stats/recent-requests?limit=50', null, { timeout: 8000 });
  return ((d && d.items) || []).map(shape);
});

/** One Plex user's watchlist, newest first (includes things waiting for approval). */
export const watchlist = remember(60000, async (userId) => {
  if (!isInt(userId)) throw new UpstreamError('Bad Pulsarr user', 400);
  const d = await call(`/v1/users/${userId}/watchlist`, null, { timeout: 8000 });
  return ((d && d.data && d.data.items) || []).map(shape);
});

export async function approve(approvalId) {
  if (!isInt(approvalId)) throw new UpstreamError('Bad request id', 400);
  await call(`/v1/approval/requests/${approvalId}/approve`, null, { method: 'POST', body: { notes: 'Approved in SignalBox' } });
  clearCaches();
  return { ok: true };
}

export async function reject(approvalId, reason) {
  if (!isInt(approvalId)) throw new UpstreamError('Bad request id', 400);
  await call(`/v1/approval/requests/${approvalId}/reject`, null, { method: 'POST', body: reason ? { reason: String(reason).slice(0, 200) } : {} });
  clearCaches();
  return { ok: true };
}
