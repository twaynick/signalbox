// authentik: who's been signing in, failed sign-ins, how many users and apps, and whether an update is out.
// Needs an API token for an admin user (authentik → Admin interface → Directory → Tokens and App passwords).

import { links, need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { conn, timeout = 8000 } = {}) {
  const s = conn || need('authentik');
  return request(`${String(s.url).replace(/\/api\/v3\/?$/, '')}/api/v3${path}`, { timeout, service: 'authentik', headers: { Authorization: `Bearer ${s.key || ''}` } });
}

export async function test(conn) {
  let v;
  try {
    v = await call('/admin/version/', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('authentik refused that token. It needs to belong to an admin (superuser).', 400);
    if (/answered 404|isn't JSON/.test(err.message)) throw new UpstreamError('That doesn\'t look like authentik (it\'s usually port 9000 or 9443)', 400);
    throw err;
  }
  if (!v || !v.version_current) throw new UpstreamError('That doesn\'t look like authentik', 400);
  return { version: String(v.version_current) };
}

const DAY = 86400000;
export const overview = remember(60000, async () => {
  const [v, users, apps, logins, failed] = await Promise.all([
    call('/admin/version/'),
    call('/core/users/?page_size=1&is_active=true').catch(() => null),
    call('/core/applications/?page_size=1').catch(() => null),
    call('/events/events/?action=login&ordering=-created&page_size=8').catch(() => null),
    call('/events/events/?action=login_failed&ordering=-created&page_size=50').catch(() => null),
  ]);
  const ev = (e) => ({
    // A failed sign-in is "AnonymousUser"; the name that was tried is in the context
    user: String((e.context && e.context.username) || (e.user && e.user.username !== 'AnonymousUser' && e.user.username) || ''),
    ip: String(e.client_ip || ''),
    at: Date.parse(e.created || '') || null,
  });
  const failedList = ((failed && failed.results) || []).filter((e) => Date.parse(e.created || '') > Date.now() - DAY);
  return {
    version: String(v.version_current || ''),
    update: v.outdated && v.version_latest ? String(v.version_latest) : '',
    outpostsOutdated: !!v.outpost_outdated,
    users: users && users.pagination ? num(users.pagination.count) : null,
    apps: apps && apps.pagination ? num(apps.pagination.count) : null,
    logins: ((logins && logins.results) || []).map(ev),
    failed: failedList.length, // in the last 24 hours (of the 50 newest)
    failedRecent: failedList.map(ev).slice(0, 5),
    links: links('authentik'),
  };
});
