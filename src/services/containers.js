// Docker containers: straight from a Docker socket proxy (tecnativa/docker-socket-proxy,
// linuxserver/socket-proxy) or through Portainer, which reaches every environment it manages.
// Start, stop and restart need the proxy to allow them (ALLOW_RESTARTS=1 / ALLOW_START=1 /
// ALLOW_STOP=1; tecnativa's may also need POST=1).

import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

const CID = /^[0-9a-f]{12,64}$/;

/* ---------- Docker (through a socket proxy; no auth of its own) ---------- */
function docker(path, { method = 'GET', conn, timeout = 8000 } = {}) {
  const s = conn || need('docker');
  return request(`${s.url}${path}`, { method, timeout, service: 'Docker', ...(method === 'POST' ? { body: undefined } : {}) });
}
export async function testDocker(conn) {
  let v;
  try { v = await docker('/version', { conn, timeout: 6000 }); } catch (err) {
    if (/answered 403/.test(err.message)) throw new UpstreamError('The socket proxy refused /version. Set VERSION=1 (and CONTAINERS=1) on it.', 400);
    throw err;
  }
  if (!v || !v.ApiVersion) throw new UpstreamError('That doesn\'t look like the Docker API (point it at a socket proxy, like http://socket-proxy:2375)', 400);
  await docker('/containers/json?limit=1', { conn, timeout: 6000 }).catch(() => { throw new UpstreamError('The socket proxy refused the container list. Set CONTAINERS=1 on it.', 400); });
  return { version: String(v.Version || '') };
}

/* ---------- Portainer ---------- */
function portainer(path, { method = 'GET', conn, timeout = 10000 } = {}) {
  const s = conn || need('portainer');
  return request(`${s.url}/api${path}`, { method, timeout, service: 'Portainer', headers: { 'X-API-Key': s.key || '' } });
}
export async function testPortainer(conn) {
  const st = await portainer('/system/status', { conn, timeout: 6000 }).catch(() => null);
  if (!st || !st.Version) throw new UpstreamError('That doesn\'t look like Portainer', 400);
  try { await portainer('/endpoints', { conn, timeout: 6000 }); } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Portainer refused that access token', 400);
    throw err;
  }
  return { version: String(st.Version) };
}

const shape = (host, hostId, c) => {
  const health = /\((healthy|unhealthy|health: starting)\)/.exec(c.Status || '');
  return {
    id: String(c.Id || '').slice(0, 64), host, hostId, name: String(((c.Names || [])[0] || '').replace(/^\//, '') || c.Id.slice(0, 12)),
    image: String(c.Image || '').replace(/@sha256:.*$/, ''), state: String(c.State || ''), status: String(c.Status || ''),
    health: health ? health[1].replace('health: ', '') : null, stack: (c.Labels && (c.Labels['com.docker.compose.project'] || c.Labels['com.docker.stack.namespace'])) || null,
  };
};

export const overview = remember(5000, async () => {
  const hosts = [];
  const errors = [];
  if (svc('docker')) {
    try { hosts.push({ id: 'docker', name: 'Docker', containers: ((await docker('/containers/json?all=1')) || []).map((c) => shape('Docker', 'docker', c)) }); } catch (err) { errors.push(`Docker: ${err.message}`); }
  }
  if (svc('portainer')) {
    try {
      const eps = ((await portainer('/endpoints')) || []).filter((e) => [1, 2, 4, 6].includes(num(e.Type))); // Docker environments
      const lists = await Promise.allSettled(eps.map((e) => portainer(`/endpoints/${num(e.Id)}/docker/containers/json?all=1`)));
      eps.forEach((e, i) => {
        if (lists[i].status === 'fulfilled') hosts.push({ id: `portainer-${num(e.Id)}`, name: e.Name || `Environment ${e.Id}`, containers: (lists[i].value || []).map((c) => shape(e.Name, `portainer-${num(e.Id)}`, c)) });
        else errors.push(`Portainer (${e.Name}): ${lists[i].reason.message}`);
      });
    } catch (err) { errors.push(`Portainer: ${err.message}`); }
  }
  for (const hst of hosts) {
    const order = (c) => (c.state !== 'running' && c.state !== 'exited' && c.state !== 'created' ? 0 : c.health === 'unhealthy' ? 1 : c.state === 'running' ? 3 : 2);
    hst.containers.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
    hst.running = hst.containers.filter((c) => c.state === 'running').length;
  }
  const all = hosts.flatMap((x) => x.containers);
  return { hosts, running: all.filter((c) => c.state === 'running').length, total: all.length, unhealthy: all.filter((c) => c.health === 'unhealthy').length, errors };
});

const SAID = { start: 'Starting', stop: 'Stopping', restart: 'Restarting' };
export async function act(hostId, id, action) {
  if (!SAID[action] || !CID.test(id) || !/^(docker|portainer-\d{1,9})$/.test(hostId)) throw new UpstreamError('Unknown container or action', 400);
  const o = await overview();
  const host = o.hosts.find((x) => x.id === hostId);
  const c = host && host.containers.find((x) => x.id === id);
  if (!c) throw new UpstreamError('That container isn\'t listed', 404);
  try {
    if (hostId === 'docker') await docker(`/containers/${id}/${action}`, { method: 'POST', timeout: 30000 });
    else await portainer(`/endpoints/${hostId.slice(10)}/docker/containers/${id}/${action}`, { method: 'POST', timeout: 30000 });
  } catch (err) {
    if (/answered 403/.test(err.message) && hostId === 'docker') throw new UpstreamError(`The socket proxy doesn't allow that. Set ALLOW_${action === 'restart' ? 'RESTARTS' : action.toUpperCase()}=1 on it (tecnativa's may also need POST=1).`, 400);
    if (/answered 304/.test(err.message)) return { ok: true, message: `${c.name} was already ${action === 'stop' ? 'stopped' : 'running'}` };
    throw err;
  }
  clearCaches();
  return { ok: true, message: `${SAID[action]} ${c.name}` };
}
