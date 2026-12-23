// Home Assistant: the alarm (arm, disarm), lights and fans (on/off, dim), locks, garage doors, door and window sensors, smoke/leak
// alarms, low batteries, the thermostat (set point and mode), recent activity and camera snapshots.
// Uses a long-lived access token (your HA profile → Security → Long-lived access tokens).
// SignalBox finds these by entity type, so there's nothing to set up beyond the token.

import { links, need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

export const ENTITY = /^[a-z_]{1,40}\.[a-z0-9_]{1,120}$/;

// Alarm panels: what they can do is a sum of these (Home Assistant's AlarmControlPanelEntityFeature)
const ARM_HOME = 1;
const ARM_AWAY = 2;
const ALARM_CODE = /^[\x20-\x7e]{1,32}$/;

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
  // A panel that's stopped answering stays on the card and says so: one that vanished would look like no alarm at all
  const alarms = all.filter((e) => e.entity_id.startsWith('alarm_control_panel.') && !(e.attributes && e.attributes.hidden)).map((e) => {
    const a = e.attributes || {};
    const can = Number.isInteger(a.supported_features) ? a.supported_features : ARM_HOME | ARM_AWAY;
    const format = ['number', 'text'].includes(a.code_format) ? a.code_format : null;
    return { id: e.entity_id, name: nameOf(e), state: e.state, home: !!(can & ARM_HOME), away: !!(can & ARM_AWAY), code: format, codeToArm: !!format && a.code_arm_required !== false };
  }).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 4);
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
      modes: (Array.isArray(a.hvac_modes) ? a.hvac_modes : []).filter((m) => typeof m === 'string' && /^[a-z_]{1,20}$/.test(m)).slice(0, 6),
    };
  });
  const fans = of('fan').map((e) => ({ id: e.entity_id, name: nameOf(e), on: e.state === 'on', percent: e.state === 'on' && e.attributes.percentage != null ? Math.round(num(e.attributes.percentage)) : null, fan: true }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cls = (e) => (e.attributes && e.attributes.device_class) || '';
  const doors = of('binary_sensor').filter((e) => ['door', 'garage_door', 'window', 'opening'].includes(cls(e)))
    .map((e) => ({ id: e.entity_id, name: nameOf(e), open: e.state === 'on', kind: cls(e) })).sort((a, b) => a.name.localeCompare(b.name));
  // Malfunction / trouble sensors (alarm panels make two per zone) are like twaynick-dashboard's: counted,
  // and named only while one is actually reporting a problem. The rest of the safety sensors are listed.
  const isIssue = (e) => cls(e) === 'problem' || /malfunction|trouble/i.test(`${e.entity_id} ${nameOf(e)}`);
  const issueSensors = of('binary_sensor').filter(isIssue);
  const issues = issueSensors.filter((e) => e.state === 'on').map((e) => ({ id: e.entity_id, name: nameOf(e) })).sort((a, b) => a.name.localeCompare(b.name));
  const safety = of('binary_sensor').filter((e) => ['smoke', 'carbon_monoxide', 'gas', 'moisture', 'safety'].includes(cls(e)) && !isIssue(e))
    .map((e) => ({ id: e.entity_id, name: nameOf(e), alert: e.state === 'on', kind: cls(e) })).sort((a, b) => a.name.localeCompare(b.name));
  const lowBatteries = of('sensor').filter((e) => cls(e) === 'battery' && Number.isFinite(Number(e.state)) && Number(e.state) <= 20)
    .map((e) => ({ id: e.entity_id, name: nameOf(e).replace(/\s*battery( level)?$/i, ''), percent: Math.round(Number(e.state)) }));
  const cameras = of('camera').filter((e) => e.state !== 'unavailable').map((e) => ({ id: e.entity_id, name: nameOf(e), image: `/api/img/homeassistant?entity=${encodeURIComponent(e.entity_id)}` }));
  return {
    alarms, lights: lights.slice(0, 40), lightsOn: lights.filter((l) => l.on).length, fans: fans.slice(0, 12), locks, garages, climate, cameras: cameras.slice(0, 8),
    links: links('homeassistant'), doors: doors.slice(0, 20), doorsOpen: doors.filter((d) => d.open).length, safety: safety.slice(0, 12), alerts: safety.filter((s) => s.alert).length + alarms.filter((a) => a.state === 'triggered').length,
    issues: issues.slice(0, 12), issueCount: issues.length, watched: safety.length + issueSensors.length + alarms.length, lowBatteries: lowBatteries.slice(0, 20),
  };
});

/** Arm or disarm. The code goes to Home Assistant and nowhere else: it isn't kept, and because Home Assistant's
 *  answer could repeat it, that answer never reaches the log either (these errors have no detail). */
async function alarmAct(panel, service, code) {
  const has = code !== undefined && code !== null && code !== '';
  if (has && (typeof code !== 'string' || !ALARM_CODE.test(code))) throw new UpstreamError('That doesn\'t look like an alarm code', 400);
  const needs = service === 'alarm_disarm' ? !!panel.code : panel.codeToArm;
  const refuse = (text, status) => { const e = new UpstreamError(text, status); e.extra = { needsCode: true }; return e; };
  if (needs && !has) throw refuse('Enter the alarm code', 400);
  try {
    await call(`/services/alarm_control_panel/${service}`, { method: 'POST', body: { entity_id: panel.id, ...(has ? { code } : {}) }, timeout: 20000 });
  } catch (err) {
    if (err.status === 504) throw new UpstreamError(/timed out/.test(err.message) ? 'Home Assistant didn\'t answer in time. Check what the alarm says before you try again.' : 'Home Assistant is unreachable', 504);
    if (/answered (400|500)/.test(err.message)) throw refuse(has ? 'The alarm didn\'t accept that. Check the code and try again.' : 'The alarm didn\'t accept that. It may need a code.', 422);
    throw new UpstreamError(err.message, err.status || 502);
  } finally {
    clearCaches();
  }
  return { ok: true };
}

/** What the dashboard buttons may do, and the Home Assistant service each one calls. */
export async function act(b) {
  const action = String(b.action || '');
  const entity = String(b.entity || '');
  const o = await overview();
  const find = (list) => list.find((x) => x.id === entity) || (() => { throw new UpstreamError('Home Assistant doesn\'t list that', 404); })();
  let domain, service, data;
  switch (action) {
    case 'alarm.arm_home': case 'alarm.arm_away': {
      const a = find(o.alarms);
      if (!(action === 'alarm.arm_home' ? a.home : a.away)) throw new UpstreamError('That alarm doesn\'t have that mode', 400);
      return alarmAct(a, `alarm_${action.slice(6)}`, b.code);
    }
    case 'alarm.disarm': return alarmAct(find(o.alarms), 'alarm_disarm', b.code);
    case 'light.toggle': find(o.lights); [domain, service, data] = ['light', 'toggle', { entity_id: entity }]; break;
    case 'light.dim': {
      find(o.lights);
      const pct = Math.round(num(b.value, -1));
      if (!(pct >= 1 && pct <= 100)) throw new UpstreamError('Brightness is 1 to 100', 400);
      [domain, service, data] = ['light', 'turn_on', { entity_id: entity, brightness_pct: pct }];
      break;
    }
    case 'fan.toggle': find(o.fans); [domain, service, data] = ['fan', 'toggle', { entity_id: entity }]; break;
    case 'climate.mode': {
      const c = find(o.climate);
      const m = String(b.value || '');
      if (!c.modes.includes(m)) throw new UpstreamError('That thermostat doesn\'t have that mode', 400);
      [domain, service, data] = ['climate', 'set_hvac_mode', { entity_id: entity, hvac_mode: m }];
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

/** What happened in the last 24 hours to the things on the card (newest first, at most 8) */
export const activity = remember(10000, async () => {
  const o = await overview();
  const ids = new Set([...o.alarms, ...o.lights, ...o.fans, ...o.locks, ...o.garages, ...o.doors, ...o.safety, ...o.climate].map((x) => x.id));
  if (!ids.size) return { items: [] };
  const since = new Date(Date.now() - 24 * 3600000).toISOString();
  const list = (await call(`/logbook/${encodeURIComponent(since)}`, { timeout: 10000 }).catch(() => [])) || [];
  const items = (Array.isArray(list) ? list : [])
    .filter((x) => x && ids.has(x.entity_id) && x.when)
    .map((x) => ({ at: Date.parse(x.when), text: `${String(x.name || x.entity_id).slice(0, 80)} ${String(x.message || x.state || '').slice(0, 80).replace(/_/g, ' ')}`.trim() }))
    .filter((x) => Number.isFinite(x.at))
    .sort((a, b) => b.at - a.at).slice(0, 8);
  return { items };
});
