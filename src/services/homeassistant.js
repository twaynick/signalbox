// Home Assistant: lights (on/off, dim), locks, garage doors, the thermostat and camera snapshots.
// Uses a long-lived access token (your HA profile → Security → Long-lived access tokens).
// SignalBox finds these by entity type, so there's nothing to set up beyond the token.

import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const ENTITY = /^[a-z_]{1,40}\.[a-z0-9_]{1,120}$/;

function call(path, { method = 'GET', body, conn, timeout = 8000, raw = false } = {}) {
  const s = conn || need('homeassistant');
  return request(`${s.url}/api${path}`, { method, body, timeout, raw, service: 'Home Assistant', headers: { Authorization: `Bearer ${s.key || ''}` } });
}

export async function test(conn) {
  let c;
  try {
    c = await call('/config', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 401/.test(err.message)) throw new UpstreamError('Home Assistant refused that token. Make a long-lived access token on your HA profile page.', 400);
    throw err;
  }
  if (!c || !c.version) throw new UpstreamError('That doesn\'t look like Home Assistant', 400);
  return { version: String(c.version) };
}

const states = remember(3000, async () => (await call('/states')) || []);
const nameOf = (e) => (e.attributes && e.attributes.friendly_name) || e.entity_id;
const usable = (e) => !['unavailable', 'unknown'].includes(e.state) || e.entity_id.startsWith('camera.');

export const overview = remember(3000, async () => {
  const all = (await states()).filter((e) => ENTITY.test(e.entity_id || ''));
  const of = (domain) => all.filter((e) => e.entity_id.startsWith(`${domain}.`) && usable(e) && !(e.attributes && e.attributes.hidden));
  const lights = of('light').map((e) => {
    const modes = (e.attributes && e.attributes.supported_color_modes) || [];
    return {
      id: e.entity_id, name: nameOf(e), on: e.state === 'on',
      dimmable: modes.some((m) => m !== 'onoff'),
      percent: e.state === 'on' && e.attributes.brightness != null ? Math.round((num(e.attributes.brightness) / 255) * 100) : null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const locks = of('lock').map((e) => ({ id: e.entity_id, name: nameOf(e), state: e.state }));
  const garages = of('cover').filter((e) => ['garage', 'gate'].includes(e.attributes && e.attributes.device_class)).map((e) => ({ id: e.entity_id, name: nameOf(e), state: e.state }));
  const climate = of('climate').map((e) => {
    const a = e.attributes || {};
    return {
      id: e.entity_id, name: nameOf(e), mode: e.state, action: a.hvac_action || null,
      current: a.current_temperature != null ? num(a.current_temperature) : null, target: a.temperature != null ? num(a.temperature) : null,
      min: num(a.min_temp, 45), max: num(a.max_temp, 95), step: num(a.target_temp_step, 1) || 1,
    };
  });
  const cameras = of('camera').filter((e) => e.state !== 'unavailable').map((e) => ({ id: e.entity_id, name: nameOf(e), image: `/api/img/homeassistant?entity=${encodeURIComponent(e.entity_id)}` }));
  return { lights: lights.slice(0, 40), lightsOn: lights.filter((l) => l.on).length, locks, garages, climate, cameras: cameras.slice(0, 8) };
});

/** What the dashboard buttons may do, and the Home Assistant service each one calls. */
export async function act(b) {
  const action = String(b.action || '');
  const entity = String(b.entity || '');
  const o = await overview();
  const find = (list) => list.find((x) => x.id === entity) || (() => { throw new UpstreamError('Home Assistant doesn\'t list that', 404); })();
  let domain, service, data;
  switch (action) {
    case 'light.toggle': find(o.lights); [domain, service, data] = ['light', 'toggle', { entity_id: entity }]; break;
    case 'light.dim': {
      find(o.lights);
      const pct = Math.round(num(b.value, -1));
      if (!(pct >= 1 && pct <= 100)) throw new UpstreamError('Brightness is 1 to 100', 400);
      [domain, service, data] = ['light', 'turn_on', { entity_id: entity, brightness_pct: pct }];
      break;
    }
    case 'lights.off': {
      const on = o.lights.filter((l) => l.on).map((l) => l.id);
      if (!on.length) return { ok: true, message: 'All lights are already off' };
      [domain, service, data] = ['light', 'turn_off', { entity_id: on }];
      break;
    }
    case 'lock.lock': case 'lock.unlock': find(o.locks); [domain, service, data] = ['lock', action.slice(5), { entity_id: entity }]; break;
    case 'cover.open': case 'cover.close': find(o.garages); [domain, service, data] = ['cover', `${action.slice(6)}_cover`, { entity_id: entity }]; break;
    case 'climate.temp': {
      const c = find(o.climate);
      const t = num(b.value, NaN);
      if (!Number.isFinite(t) || t < c.min || t > c.max) throw new UpstreamError(`Pick ${c.min}° to ${c.max}°`, 400);
      [domain, service, data] = ['climate', 'set_temperature', { entity_id: entity, temperature: t }];
      break;
    }
    default: throw new UpstreamError('Unknown action', 400);
  }
  await call(`/services/${domain}/${service}`, { method: 'POST', body: data });
  clearCaches();
  return { ok: true };
}

export async function image(query) {
  const entity = query.get('entity') || '';
  if (!svc('homeassistant') || !ENTITY.test(entity) || !entity.startsWith('camera.')) throw new UpstreamError('Unknown image', 404);
  const o = await overview();
  if (!o.cameras.some((c) => c.id === entity)) throw new UpstreamError('Unknown image', 404);
  return call(`/camera_proxy/${entity}`, { raw: true, timeout: 10000 });
}
