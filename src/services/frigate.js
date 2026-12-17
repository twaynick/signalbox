// Frigate (NVR): each camera's latest snapshot, recent detections, detector speed and recording storage.
// Two ways in: the authenticated port 8971 (HTTPS, usually a self-signed certificate, which gets pinned on
// first use) with a Frigate username and password, or the internal port 5000, which has no sign-in at all.

import { links, need, svc } from './catalog.js';
import { cached, num, UpstreamError } from '../util.js';
import { pinnedRequest, pinNote, trustOnFirstUse } from '../pinned.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => { caches.forEach((c) => c.clear()); cookies.clear(); };

export const CAMERA = /^[A-Za-z0-9_-]{1,64}$/;
export const EVENT = /^\d{6,12}\.\d{1,8}-[a-z0-9]{1,16}$/;
const cookies = new Map(); // url|user → { cookie, until }
const pending = new Map();
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function signIn(s, pin, timeout) {
  const r = await pinnedRequest(`${s.url}/api/login`, { method: 'POST', body: { user: s.username, password: s.password || '' }, raw: true, pin, timeout, service: 'Frigate' });
  if (r.status === 401 || r.status === 400 || r.status === 429) throw new UpstreamError(r.status === 429 ? 'Frigate is limiting sign-ins right now. Wait a minute and try again.' : 'Frigate refused that username and password', 400);
  if (r.status === 404) throw new UpstreamError('That doesn\'t look like Frigate (use port 8971 to sign in, or 5000 without)', 400);
  if (!r.ok) throw new UpstreamError(`Frigate answered ${r.status}`, 502);
  // The token comes back as a cookie (frigate_token, unless the cookie name was changed in its config)
  const set = r.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => JWT.test(c.slice(c.indexOf('=') + 1)));
  if (!set) throw new UpstreamError('Frigate signed in but sent no token back', 502);
  return set;
}

function cookieFor(s, pin, timeout) {
  const who = `${s.url}|${s.username}`;
  const c = cookies.get(who);
  if (c && Date.now() < c.until) return Promise.resolve(c.cookie);
  if (!pending.has(who)) {
    pending.set(who, signIn(s, pin, timeout).then((cookie) => { cookies.set(who, { cookie, until: Date.now() + 20 * 60000 }); return cookie; }).finally(() => pending.delete(who)));
  }
  return pending.get(who);
}

/** A call to Frigate's API. raw: a Response (images, the plain-text version). */
async function call(path, { conn, pin, raw = false, timeout = 8000 } = {}) {
  const s = conn || need('frigate');
  const p = pin === undefined ? s.pin || null : pin;
  const go = async () => {
    const headers = s.username ? { Cookie: await cookieFor(s, p, timeout) } : {};
    if (raw) headers.Accept = '*/*';
    return pinnedRequest(`${s.url}${path}`, { headers, raw: true, pin: p, timeout, service: 'Frigate' });
  };
  let r = await go();
  if (r.status === 401 && s.username) { cookies.delete(`${s.url}|${s.username}`); r = await go(); }
  if (raw) return r;
  if (r.status === 401 || r.status === 403) throw new UpstreamError(s.username ? 'Frigate refused that sign-in' : 'Frigate wants a sign-in here. Enter a Frigate username and password, or use the internal port 5000.', 400);
  if (!r.ok) throw new UpstreamError(`Frigate answered ${r.status}`, r.status === 404 ? 404 : 502);
  try { return await r.json(); } catch { throw new UpstreamError('Frigate sent something that isn\'t JSON', 502); }
}

export async function test(conn) {
  if (conn.username && !conn.password) throw new UpstreamError('Enter the password for that Frigate user', 400);
  const { result, pin } = await trustOnFirstUse(conn, async (p) => {
    const v = await call('/api/version', { conn, pin: p, raw: true, timeout: 6000 });
    if (v.status === 401 || v.status === 403) throw new UpstreamError(conn.username ? 'Frigate refused that sign-in' : 'Frigate wants a sign-in on this port. Enter a Frigate username and password, or use the internal port 5000.', 400);
    const text = v.ok ? (await v.text()).trim() : '';
    if (!/^\d+\.\d+/.test(text)) throw new UpstreamError('That doesn\'t look like Frigate (it\'s usually port 8971, or 5000 without a sign-in)', 400);
    const st = await call('/api/stats', { conn, pin: p, timeout: 6000 });
    return { version: text.replace(/-.*$/, ''), cameras: Object.keys(camerasOf(st)).length };
  }, 'Frigate');
  cookies.delete(`${conn.url}|${conn.username}`); // a test never leaves a sign-in for another address behind
  const note = [pinNote(pin), `${result.cameras} ${result.cameras === 1 ? 'camera' : 'cameras'}`].filter(Boolean).join('. ');
  return { version: result.version, note, ...(pin ? { pin } : {}) };
}

// Frigate 0.14+ puts cameras under stats.cameras; older versions put them at the top level
function camerasOf(st) {
  if (st && st.cameras && typeof st.cameras === 'object') return st.cameras;
  return Object.fromEntries(Object.entries(st || {}).filter(([, v]) => v && typeof v === 'object' && 'camera_fps' in v));
}

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const overview = remember(10000, async () => {
  const [st, events] = await Promise.all([call('/api/stats'), call('/api/events?limit=12&include_thumbnails=0').catch(() => [])]);
  const service = (st && st.service) || {};
  const cams = Object.entries(camerasOf(st)).filter(([name]) => CAMERA.test(name)).map(([name, c]) => ({
    name, label: label(name), fps: Math.round(num(c.camera_fps) * 10) / 10, detectFps: Math.round(num(c.detection_fps) * 10) / 10,
    online: num(c.camera_fps) > 0, detecting: c.detection_enabled !== false && c.detection_enabled !== 0,
  })).sort((a, b) => a.name.localeCompare(b.name));
  const detectors = Object.entries(st.detectors || {}).map(([name, d]) => ({ name, ms: Math.round(num(d.inference_speed) * 10) / 10 }));
  // Storage: Frigate reports each mount in MB; the recordings mount is the one that fills up
  const mounts = Object.entries(service.storage || {}).filter(([, m]) => m && num(m.total) > 0);
  const rec = mounts.find(([p]) => /recordings/.test(p)) || mounts.sort((a, b) => num(b[1].total) - num(a[1].total))[0];
  const MB = 1024 * 1024;
  const web = links('frigate') || {};
  return {
    version: String(service.version || '').replace(/-.*$/, ''),
    update: service.latest_version && service.version && !String(service.version).startsWith(service.latest_version) && /^\d/.test(service.latest_version) ? String(service.latest_version) : '',
    uptime: num(service.uptime),
    cameras: cams,
    online: cams.filter((c) => c.online).length,
    detectors,
    storage: rec ? { path: rec[0], usedBytes: num(rec[1].used) * MB, totalBytes: num(rec[1].total) * MB, pct: Math.round((num(rec[1].used) / num(rec[1].total)) * 1000) / 10 } : null,
    events: (Array.isArray(events) ? events : []).filter((e) => EVENT.test(String(e.id || ''))).map((e) => ({
      id: e.id, camera: label(e.camera), label: label(e.label),
      sub: Array.isArray(e.sub_label) ? String(e.sub_label[0] || '') : String(e.sub_label || ''),
      score: Math.round(num(e.top_score ?? (e.data && e.data.top_score) ?? (e.data && e.data.score)) * 100) || null,
      at: num(e.start_time) * 1000, live: e.end_time == null,
      thumb: `/api/img/frigate?event=${encodeURIComponent(e.id)}`,
    })),
    web: { local: web.local || '', remote: web.remote || '' },
  };
});

/** A camera's latest frame or an event's thumbnail, fetched with SignalBox's own sign-in. */
export async function image(query) {
  if (!svc('frigate')) throw new UpstreamError('Unknown image', 404);
  const cam = String(query.get('cam') || '');
  const ev = String(query.get('event') || '');
  if (cam && CAMERA.test(cam)) return call(`/api/${cam}/latest.jpg?h=360`, { raw: true });
  if (ev && EVENT.test(ev)) return call(`/api/events/${ev}/thumbnail.jpg`, { raw: true });
  throw new UpstreamError('Unknown image', 404);
}
