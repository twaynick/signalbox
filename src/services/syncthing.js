// Syncthing: folders (in sync, syncing, errors) and devices (connected or not), and "Rescan all".
// Uses the API key from Syncthing → Actions → Settings → General, sent as X-API-Key.

import { need } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { method = 'GET', conn, timeout = 8000 } = {}) {
  const s = conn || need('syncthing');
  return request(`${s.url}/rest${path}`, { method, timeout, service: 'Syncthing', headers: { 'X-API-Key': s.key || '' } });
}

export async function test(conn) {
  let v;
  try {
    v = await call('/system/version', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Syncthing refused the API key', 400);
    if (/answered 404/.test(err.message)) throw new UpstreamError('That doesn\'t look like Syncthing (use the address of its web GUI, usually port 8384)', 400);
    throw err;
  }
  if (!v || !v.version) throw new UpstreamError('That doesn\'t look like Syncthing', 400);
  return { version: String(v.version).replace(/^v/, '') };
}

export const overview = remember(10000, async () => {
  const [status, folders, devices, conns] = await Promise.all([call('/system/status'), call('/config/folders'), call('/config/devices'), call('/system/connections')]);
  const me = status && status.myID;
  const live = (conns && conns.connections) || {};
  const states = await Promise.all((folders || []).map((f) => (f.paused ? null : call(`/db/status?folder=${encodeURIComponent(f.id)}`).catch(() => null))));
  const folderList = (folders || []).map((f, i) => {
    const st = states[i] || {};
    const global = num(st.globalBytes);
    const need = num(st.needBytes);
    const errors = num(st.errors) + num(st.pullErrors);
    const state = f.paused ? 'paused' : errors ? 'error' : String(st.state || 'unknown');
    return {
      id: f.id, label: f.label || f.id, state, errors, files: num(st.globalFiles), bytes: global, needBytes: need,
      pct: global ? Math.round(((global - need) / global) * 1000) / 10 : 100,
      shared: (f.devices || []).filter((d) => d.deviceID !== me).length,
    };
  }).sort((a, b) => a.label.localeCompare(b.label));
  const deviceList = (devices || []).filter((d) => d.deviceID !== me).map((d) => {
    const c = live[d.deviceID] || {};
    return { id: d.deviceID.slice(0, 7), name: d.name || d.deviceID.slice(0, 7), connected: !!c.connected, paused: !!(d.paused || c.paused), address: c.connected ? String(c.address || '') : '' };
  }).sort((a, b) => (a.connected === b.connected ? a.name.localeCompare(b.name) : a.connected ? -1 : 1));
  const t = (conns && conns.total) || {};
  return {
    folders: folderList, devices: deviceList, uptime: num(status && status.uptime),
    inSync: folderList.filter((f) => f.state === 'idle' && !f.needBytes).length, problems: folderList.filter((f) => f.state === 'error').length,
    online: deviceList.filter((d) => d.connected).length, inBytes: num(t.inBytesTotal), outBytes: num(t.outBytesTotal),
  };
});

export async function rescan() {
  await call('/db/scan', { method: 'POST', timeout: 15000 });
  clearCaches();
  return { ok: true, message: 'Syncthing is rescanning every folder' };
}
