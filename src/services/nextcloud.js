// Nextcloud: version, free space, users, files, shares, active users and app updates,
// from the Server info app (built in) at /ocs/v2.php/apps/serverinfo/api/v1/info.
// Signs in as an admin with an app password (Personal settings → Security → Devices & sessions).

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function info(conn, timeout = 10000) {
  const s = conn || need('nextcloud');
  return request(`${s.url}/ocs/v2.php/apps/serverinfo/api/v1/info?format=json&skipApps=false&skipUpdate=true`, {
    timeout, service: 'Nextcloud',
    headers: { 'OCS-APIRequest': 'true', Authorization: `Basic ${Buffer.from(`${s.username || ''}:${s.password || ''}`).toString('base64')}` },
  });
}

export async function test(conn) {
  let r;
  try {
    r = await info(conn, 8000);
  } catch (err) {
    if (/answered 401/.test(err.message)) throw new UpstreamError('Nextcloud refused that username and app password', 400);
    if (/answered 403/.test(err.message)) throw new UpstreamError('That user isn\'t a Nextcloud admin (Server info is for admins)', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Nextcloud, or its Server info app is turned off', 400);
    throw err;
  }
  const d = r && r.ocs && r.ocs.data;
  if (!d || !d.nextcloud) throw new UpstreamError('That doesn\'t look like Nextcloud', 400);
  return { version: String((d.nextcloud.system && d.nextcloud.system.version) || '') };
}

export const overview = remember(60000, async () => {
  const r = await info();
  const d = (r && r.ocs && r.ocs.data) || {};
  const sys = (d.nextcloud && d.nextcloud.system) || {};
  const st = (d.nextcloud && d.nextcloud.storage) || {};
  const sh = (d.nextcloud && d.nextcloud.shares) || {};
  const au = d.activeUsers || {};
  const apps = sys.apps || {};
  const updates = apps.app_updates && typeof apps.app_updates === 'object' ? Object.keys(apps.app_updates) : [];
  const php = (d.server && d.server.php) || {};
  const db = (d.server && d.server.database) || {};
  return {
    version: String(sys.version || ''), freeBytes: sys.freespace != null ? num(sys.freespace) : null,
    users: num(st.num_users), files: num(st.num_files), shares: num(sh.num_shares),
    active: { now: num(au.last5minutes), hour: num(au.last1hour), day: num(au.last24hours) },
    appUpdates: num(apps.num_updates_available) || updates.length, appUpdateNames: updates.slice(0, 8),
    php: String(php.version || ''), database: [db.type, db.version].filter(Boolean).join(' '), dbBytes: num(db.size),
  };
});
