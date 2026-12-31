// Home Assistant: the alarm (arm, disarm), scenes and scripts, lights and fans (on/off, dim, color), vacuums, switches and plugs, blinds, locks, garage doors, door and
// window sensors, smoke/leak alarms, low batteries, the thermostat (set point and mode), temperature and humidity, TVs and
// speakers (power, volume, playback, apps and a remote), typed commands for Amazon Echos, recent activity and camera snapshots.
// Uses a long-lived access token (your HA profile → Security → Long-lived access tokens).
// SignalBox finds these by entity type, so there's nothing to set up beyond the token. Each person can pick which ones
// their card shows and in what order (view() below; auth.js keeps the choice).

import { createHash } from 'node:crypto';
import * as ws from '../ws.js';
import { links, need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
// After a button press only what Home Assistant says about the devices is asked again, not the list of who's who
const forget = () => { caches.forEach((c) => c.clear()); last = null; };
export const clearCaches = () => { forget(); registry = { at: 0, map: null, busy: null }; };
let last = null; // { at, o }: the newest overview, so a remote's buttons don't wait for a fresh one
let registry = { at: 0, map: null, busy: null };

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

/* Home Assistant's entity registry says which integration and device each thing belongs to, and which ones are only settings
   or diagnostics (a camera's "motion detection" switch, a server's CPU temperature). It's only offered over its WebSocket.
   Without it (a proxy that blocks WebSockets, say) the card still works, but guesses more carefully. */
async function readRegistry() {
  const s = need('homeassistant');
  const c = await ws.connect(`${s.url}/api/websocket`, { timeout: 4000, max: 16 * 1024 * 1024 });
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), 5000);
      const end = (fn, v) => { clearTimeout(timer); fn(v); };
      c.on('close', () => end(reject, new Error('closed')));
      c.on('message', (text, binary) => {
        if (binary) return;
        let m;
        try { m = JSON.parse(text); } catch { return; }
        if (m.type === 'auth_required') c.send(JSON.stringify({ type: 'auth', access_token: s.key || '' }));
        else if (m.type === 'auth_ok') c.send(JSON.stringify({ id: 1, type: 'config/entity_registry/list_for_display' }));
        else if (m.type === 'auth_invalid') end(reject, new Error('token refused'));
        else if (m.type === 'result') {
          if (!m.success || !m.result || !Array.isArray(m.result.entities)) return end(reject, new Error('no list'));
          end(resolve, new Map(m.result.entities.filter((e) => e && typeof e.ei === 'string')
            .map((e) => [e.ei, { platform: String(e.pl || ''), device: e.di || null, extra: e.ec != null, hidden: !!e.hb, label: typeof e.en === 'string' ? e.en : '' }])));
        }
      });
    });
  } finally { c.close(); }
}
/** id -> { platform, device, extra, hidden, label }, or null when Home Assistant won't say. Kept 5 minutes (a failure: 1). */
async function whoIsWho() {
  const mine = registry;
  if (mine.busy) return mine.busy;
  if (Date.now() < mine.at) return mine.map;
  mine.busy = readRegistry().then((map) => { mine.map = map; mine.at = Date.now() + 300000; }, () => { mine.at = Date.now() + 60000; })
    .then(() => { mine.busy = null; return mine.map; });
  return mine.busy;
}

const states = remember(3000, async () => (await call('/states')) || []);
const nameOf = (e) => (e.attributes && e.attributes.friendly_name) || e.entity_id;
const usable = (e) => !['unavailable', 'unknown'].includes(e.state) || e.entity_id.startsWith('camera.');

/* ---------- TVs and speakers ---------- */

// What a media player can do is a sum of these (Home Assistant's MediaPlayerEntityFeature)
const MP = { pause: 1, volume: 4, mute: 8, prev: 16, next: 32, on: 128, off: 256, step: 1024, source: 2048, play: 16384 };
// Remote buttons, in the words each integration's remote.send_command wants
const REMOTES = {
  roku: { up: 'up', down: 'down', left: 'left', right: 'right', ok: 'select', back: 'back', home: 'home', menu: 'info' },
  androidtv_remote: { up: 'DPAD_UP', down: 'DPAD_DOWN', left: 'DPAD_LEFT', right: 'DPAD_RIGHT', ok: 'DPAD_CENTER', back: 'BACK', home: 'HOME', menu: 'MENU' },
  androidtv: { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', ok: 'ENTER', back: 'BACK', home: 'HOME', menu: 'MENU' },
  samsungtv: { up: 'KEY_UP', down: 'KEY_DOWN', left: 'KEY_LEFT', right: 'KEY_RIGHT', ok: 'KEY_ENTER', back: 'KEY_RETURN', home: 'KEY_HOME' },
  apple_tv: { up: 'up', down: 'down', left: 'left', right: 'right', ok: 'select', back: 'menu', home: 'home' },
  braviatv: { up: 'Up', down: 'Down', left: 'Left', right: 'Right', ok: 'Confirm', back: 'Return', home: 'Home' },
  webostv: { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', ok: 'ENTER', back: 'BACK', home: 'HOME', menu: 'MENU' }, // webostv.button, no remote entity
};
const PICTURE = /^\/api\/media_player_proxy\/[^/?#]+\?[^#]*$/;

function player(e, all, who) {
  const a = e.attributes || {};
  const f = num(a.supported_features);
  const has = (bit) => !!(f & bit);
  const me = who && who.get(e.entity_id);
  // Its remote is a separate entity: the one on the same device, or (when Home Assistant won't say) of the same name
  let remote = null;
  if (me && me.platform === 'webostv') remote = { brand: 'webostv', id: e.entity_id };
  else {
    const slug = e.entity_id.slice('media_player.'.length);
    for (const r of all) {
      if (!r.entity_id.startsWith('remote.') || r.state === 'unavailable') continue;
      const it = who && who.get(r.entity_id);
      if (who ? it && me && me.device && it.device === me.device && REMOTES[it.platform]
        // A Roku's list of apps starts with its own Home
        : r.entity_id === `remote.${slug}` && Array.isArray(a.source_list) && a.source_list[0] === 'Home') { remote = { brand: it ? it.platform : 'roku', id: r.entity_id }; break; }
    }
  }
  const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 120) : null);
  const picture = typeof a.entity_picture === 'string' && PICTURE.test(a.entity_picture) ? a.entity_picture : null;
  // Alexa Media Player's Echos don't say they're speakers, and it adds phones and groups as players too
  const echo = !!me && me.platform === 'alexa_media';
  const known = ['tv', 'receiver', 'speaker', 'projector'].includes(a.device_class) || (echo && !NOT_ECHOS.test(nameOf(e)));
  return {
    id: e.entity_id, name: nameOf(e), kind: known ? a.device_class || 'speaker' : 'player', state: e.state,
    app: text(a.app_name) || text(a.source), title: text(a.media_title), by: text(a.media_series_title) || text(a.media_artist),
    percent: typeof a.volume_level === 'number' ? Math.round(a.volume_level * 100) : null, muted: a.is_volume_muted === true,
    can: { on: has(MP.on), off: has(MP.off), slide: has(MP.volume), step: has(MP.step) || has(MP.volume), mute: has(MP.mute), prev: has(MP.prev), next: has(MP.next), play: has(MP.play) || has(MP.pause) },
    apps: has(MP.source) && Array.isArray(a.source_list) ? a.source_list.filter((x) => typeof x === 'string' && x).slice(0, 80) : [],
    source: text(a.source), brand: remote ? remote.brand : null, remoteId: remote ? remote.id : null,
    image: picture ? `/api/img/homeassistant?entity=${encodeURIComponent(e.entity_id)}&v=${createHash('sha1').update(picture).digest('hex').slice(0, 12)}` : null,
    // Phones, browsers and the like that some integrations add as players are only there to pick
    auto: known && !(me && me.hidden),
  };
}

/* ---------- Amazon Echos ---------- */

// A typed command does what saying it would, so it also reaches things only Alexa knows about. Both integrations can send one:
// Home Assistant's own Alexa Devices has an action for it (by device), and Alexa Media Player "plays" it as custom media.
const NOT_ECHOS = /\b(alexa apps?|this device)$/i;
const ALEXA_SWITCH = /\b(do not disturb|shuffle|repeat)( switch)?$/i;
function echosOf(all, who) {
  if (!who) return [];
  const found = new Map();
  for (const e of all) {
    const me = who.get(e.entity_id);
    if (!me || !['alexa_devices', 'alexa_media'].includes(me.platform) || e.state === 'unavailable') continue;
    const isPlayer = e.entity_id.startsWith('media_player.');
    if (me.platform === 'alexa_media') {
      if (isPlayer && !NOT_ECHOS.test(nameOf(e))) found.set(e.entity_id, { id: e.entity_id, name: nameOf(e), device: null });
    } else if (me.device && e.entity_id.startsWith('notify.') && /_speak$/.test(e.entity_id)) {
      // Only what can talk takes a command, which leaves out speaker groups and Fire TVs. Named after its player, when it has one.
      const p = all.find((x) => x.entity_id.startsWith('media_player.') && (who.get(x.entity_id) || {}).device === me.device);
      found.set(me.device, p ? { id: p.entity_id, name: nameOf(p), device: me.device } : { id: e.entity_id, name: nameOf(e).replace(/\s+speak$/i, ''), device: me.device });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40);
}

/** The routines made in the Alexa app: Alexa Devices has a button for each. Home Assistant puts the account's email in front of their names. */
function routinesOf(all, who) {
  if (!who) return [];
  return all.filter((e) => e.entity_id.startsWith('button.') && e.state !== 'unavailable').map((e) => [e, who.get(e.entity_id)])
    .filter(([, me]) => me && me.platform === 'alexa_devices' && !me.extra)
    .map(([e, me]) => ({ id: e.entity_id, name: me.label || nameOf(e).replace(/^\S+@\S+\s+/, ''), auto: !me.hidden })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- Temperature and humidity ---------- */

const MACHINE = /\b(cpu|gpu|ssd|hdd|nvme|disk|drive|core|processor|package|composite|chip(set)?|mainboard|board|battery|ups|server|coolant|water heater|hot water)\b/i;
const MACHINES = new Set(['systemmonitor', 'glances', 'synology_dsm', 'proxmoxve', 'unifi', 'nut', 'hassio', 'qnap', 'truenas', 'unraid', 'scrutiny', 'esphome_dashboard', 'apcupsd', 'fritz', 'asuswrt']);
function rooms(list, who, climateDevices) {
  const bare = (e) => nameOf(e).replace(/\s*\b(air )?(temperature|humidity)$/i, '').trim() || nameOf(e);
  const make = (e) => {
    const me = who && who.get(e.entity_id);
    return {
      id: e.entity_id, name: bare(e), device: me ? me.device : null, temp: null, humidity: null,
      auto: !(me && (me.extra || me.hidden || MACHINES.has(me.platform) || (me.device && climateDevices.has(me.device)))) && !MACHINE.test(nameOf(e)),
    };
  };
  const value = (e) => Math.round(Number(e.state) * 10) / 10;
  const good = (cls) => list.filter((e) => e.attributes && e.attributes.device_class === cls && e.state !== '' && Number.isFinite(Number(e.state)));
  const temps = good('temperature').map((e) => ({ ...make(e), temp: value(e) }));
  const out = [...temps];
  for (const e of good('humidity')) {
    const h = { ...make(e), humidity: value(e) };
    const same = temps.filter((t) => t.humidity === null && h.device && t.device === h.device);
    const mate = temps.find((t) => t.humidity === null && t.name.toLowerCase() === h.name.toLowerCase()) || (same.length === 1 ? same[0] : null);
    if (mate) mate.humidity = h.humidity; else out.push(h);
  }
  return out.map(({ device, ...x }) => x).sort((a, b) => a.name.localeCompare(b.name));
}

// Switches some integrations add that aren't plugs: a blocker's filters, a router's rules
const NOT_PLUGS = new Set(['adguard', 'pi_hole', 'unifi', 'browser_mod', 'hacs', 'uptime_kuma', 'nextdns', 'qbittorrent', 'transmission', 'sabnzbd']);
const COVERS = { opens: 1, closes: 2, position: 4, stop: 8 };

/* ---------- Light colors, vacuums, scenes and scripts ---------- */

const COLOR_MODES = ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'];
const numbers = (v, n) => (Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x)) ? v : null);
/** What color a light has now and what it could have. Home Assistant works out whites for color bulbs that don't have their own. */
function colorsOf(e) {
  const a = e.attributes || {};
  const modes = Array.isArray(a.supported_color_modes) ? a.supported_color_modes : [];
  const color = modes.some((m) => COLOR_MODES.includes(m));
  const temp = modes.includes('color_temp');
  const on = e.state === 'on';
  const min = temp ? num(a.min_color_temp_kelvin, 2000) : 2000;
  const max = temp ? num(a.max_color_temp_kelvin, 6500) : 6500;
  const white = on && a.color_mode === 'color_temp';
  return {
    color, whites: (color || temp) && min > 0 && max > min ? { min, max } : null,
    kelvin: white && num(a.color_temp_kelvin) > 0 ? Math.round(num(a.color_temp_kelvin)) : null,
    hs: on && color && !white ? numbers(a.hs_color, 2) : null, rgb: on ? numbers(a.rgb_color, 3) : null,
  };
}

// What a vacuum can do is a sum of these (Home Assistant's VacuumEntityFeature)
const VAC = { pause: 4, stop: 8, dock: 16, speed: 32, find: 512, start: 8192 };
function vacuum(e, all, who) {
  const a = e.attributes || {};
  const f = num(a.supported_features);
  const me = who && who.get(e.entity_id);
  // The battery is its own sensor on the same device now. Older versions of Home Assistant had it on the vacuum itself.
  const own = me && me.device && all.find((x) => x.entity_id.startsWith('sensor.') && x.attributes && x.attributes.device_class === 'battery' && Number.isFinite(parseFloat(x.state)) && (who.get(x.entity_id) || {}).device === me.device);
  const battery = own ? Number(own.state) : a.battery_level;
  return {
    id: e.entity_id, name: nameOf(e), state: e.state, battery: Number.isFinite(battery) ? Math.round(battery) : null,
    can: { start: !!(f & VAC.start), pause: !!(f & VAC.pause), stop: !!(f & VAC.stop), dock: !!(f & VAC.dock), find: !!(f & VAC.find) },
    speeds: f & VAC.speed && Array.isArray(a.fan_speed_list) ? a.fan_speed_list.filter((x) => typeof x === 'string' && x).slice(0, 20) : [],
    speed: typeof a.fan_speed === 'string' ? a.fan_speed : null, auto: !(me && (me.extra || me.hidden)),
  };
}

// A scene or script with a name like this could unlock, open or stop something, so its button asks first
const CAREFUL = /\b(unlock|open|disarm|doors?|gates?|garage|restart|reboot|shut ?down|reset)\b/i;
function preset(e, who) {
  const me = who && who.get(e.entity_id);
  return { id: e.entity_id, name: nameOf(e), ask: CAREFUL.test(nameOf(e)), auto: !(me && (me.extra || me.hidden)) };
}

const everything = remember(3000, async () => {
  const [raw, who] = await Promise.all([states(), whoIsWho()]);
  const all = raw.filter((e) => ENTITY.test(e.entity_id || ''));
  const devicesOf = (...domains) => new Set(!who ? [] : all.filter((e) => domains.includes(e.entity_id.split('.')[0])).map((e) => (who.get(e.entity_id) || {}).device).filter(Boolean));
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
      ...colorsOf(e),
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
  const byName = (a, b) => a.name.localeCompare(b.name);
  const busyDevices = devicesOf('media_player', 'camera', 'climate', 'lock', 'alarm_control_panel', 'vacuum');
  const switches = [...of('switch').map((e) => {
    const me = who && who.get(e.entity_id);
    const plain = who ? !me || !(me.extra || me.hidden || NOT_PLUGS.has(me.platform) || busyDevices.has(me.device) || (/^alexa_/.test(me.platform) && ALEXA_SWITCH.test(nameOf(e)))) : cls(e) === 'outlet';
    return { id: e.entity_id, name: nameOf(e), on: e.state === 'on', auto: plain };
  }), ...of('input_boolean').map((e) => ({ id: e.entity_id, name: nameOf(e), on: e.state === 'on', auto: false }))].sort(byName);
  const blinds = of('cover').filter((e) => !['garage', 'gate'].includes(cls(e))).map((e) => {
    const a = e.attributes || {};
    const f = Number.isInteger(a.supported_features) ? a.supported_features : COVERS.opens | COVERS.closes;
    const me = who && who.get(e.entity_id);
    return {
      id: e.entity_id, name: nameOf(e), state: e.state, percent: a.current_position != null ? Math.round(num(a.current_position)) : null,
      opens: !!(f & COVERS.opens), closes: !!(f & COVERS.closes), stops: !!(f & COVERS.stop), slides: !!(f & COVERS.position) && a.current_position != null,
      // Could be a door: it asks first
      ask: !['blind', 'curtain', 'shade', 'shutter', 'awning', 'window', 'damper'].includes(cls(e)), auto: !(me && (me.extra || me.hidden)),
    };
  }).sort(byName);
  // A scene is "unknown" until the first time somebody uses it
  const scenes = all.filter((e) => e.entity_id.startsWith('scene.') && e.state !== 'unavailable').map((e) => preset(e, who)).sort(byName);
  const scripts = of('script').map((e) => ({ ...preset(e, who), on: e.state === 'on' })).sort(byName);
  const vacuums = of('vacuum').map((e) => vacuum(e, all, who)).sort(byName);
  // A TV that's off is often "unavailable", so TVs stay on the card then and say so
  const tvs = all.filter((e) => e.entity_id.startsWith('media_player.') && (usable(e) || ['tv', 'receiver', 'projector'].includes(cls(e)))).map((e) => player(e, all, who))
    .sort((a, b) => (b.kind === 'tv') - (a.kind === 'tv') || byName(a, b));
  const sensors = rooms(of('sensor'), who, devicesOf('climate'));
  const cameras = of('camera').filter((e) => e.state !== 'unavailable').map((e) => ({ id: e.entity_id, name: nameOf(e), image: `/api/img/homeassistant?entity=${encodeURIComponent(e.entity_id)}` }));
  const o = {
    alarms, scenes, scripts, lights, fans, vacuums, switches, blinds, locks, garages, climate, sensors, cameras, tvs, doors, echos: echosOf(all, who), routines: routinesOf(all, who),
    links: links('homeassistant'), safety: [...safety].sort((a, b) => b.alert - a.alert).slice(0, 12), alerts: safety.filter((s) => s.alert).length + alarms.filter((a) => a.state === 'triggered').length,
    issues: issues.slice(0, 12), issueCount: issues.length, watched: safety.length + issueSensors.length + alarms.length, lowBatteries: lowBatteries.slice(0, 20),
  };
  last = { at: Date.now(), o };
  return o;
});

/* ---------- What one person's card shows ---------- */

// The kinds a person can pick from, in the picker's order, and how many show by themselves. The alarm, smoke and leak
// sensors and low batteries aren't here on purpose: those can't be switched off one by one.
const KINDS = { scenes: 12, scripts: 12, tvs: 12, lights: 40, fans: 12, vacuums: 6, switches: 24, blinds: 16, climate: 12, sensors: 8, locks: 20, garages: 20, doors: 20, cameras: 8, routines: 12 };

/** One kind's devices for this person: theirs first, in their order, then the rest (new ones too) in the usual order. */
function pick(list, kind, { hide, show, order }) {
  const at = new Map(order.map((id, i) => [id, i]));
  const sorted = list.map((x, i) => [x, at.has(x.id) ? at.get(x.id) : order.length + i]).sort((a, b) => a[1] - b[1]).map(([x]) => x);
  let room = KINDS[kind];
  return sorted.map((x) => {
    let on = show.includes(x.id);
    if (!on && !hide.includes(x.id) && x.auto !== false && room > 0) { on = true; room -= 1; }
    return [x, on];
  });
}
const NONE = { hide: [], show: [], order: [] };
const shownOf = (o, kind, mine) => pick(o[kind], kind, mine).filter(([, on]) => on).map(([x]) => x);
const plain = ({ auto, remoteId, ...x }) => x;

export async function overview(mine = NONE) {
  const o = await everything();
  const kinds = Object.fromEntries(Object.keys(KINDS).map((k) => [k, shownOf(o, k, mine).map(plain)]));
  // A TV's remote can show any camera, also one that isn't on the card
  kinds.allCameras = o.cameras;
  const counted = (list) => list.filter((x) => !mine.hide.includes(x.id)); // past the limit still counts, hidden doesn't
  return { ...o, ...kinds, echos: o.echos.map(({ id, name }) => ({ id, name })), lightsOn: counted(o.lights).filter((l) => l.on).length, doorsOpen: counted(o.doors).filter((d) => d.open).length };
}

/** Everything that could be on the card, for the picker */
export async function devices(mine = NONE) {
  const o = await everything();
  return { kinds: Object.keys(KINDS).map((k) => ({ kind: k, items: pick(o[k], k, mine).map(([x, on]) => ({ id: x.id, name: x.name, on })) })).filter((k) => k.items.length) };
}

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
    forget();
  }
  return { ok: true };
}

/** Something to say to an Echo: one line, not too long */
const isCommand = (v) => typeof v === 'string' && v.trim() !== '' && v.length <= 200 && !/[\x00-\x1f\x7f]/.test(v);

/** The Home Assistant service behind one TV or speaker button: [domain, service, data] */
function tvCall(t, what, value) {
  const sorry = () => new UpstreamError(`${t.name} can't do that`, 400);
  const mp = (service, can, more = {}) => { if (!can) throw sorry(); return ['media_player', service, { entity_id: t.id, ...more }]; };
  switch (what) {
    case 'on': return mp('turn_on', t.can.on);
    case 'off': return mp('turn_off', t.can.off);
    case 'play': return mp('media_play_pause', t.can.play);
    case 'prev': return mp('media_previous_track', t.can.prev);
    case 'next': return mp('media_next_track', t.can.next);
    case 'louder': return mp('volume_up', t.can.step);
    case 'quieter': return mp('volume_down', t.can.step);
    case 'mute': return mp('volume_mute', t.can.mute, { is_volume_muted: !t.muted });
    case 'volume': {
      const pct = Math.round(num(value, -1));
      if (!(pct >= 0 && pct <= 100)) throw new UpstreamError('Volume is 0 to 100', 400);
      return mp('volume_set', t.can.slide, { volume_level: pct / 100 });
    }
    case 'app': {
      if (!t.apps.includes(value)) throw new UpstreamError(`${t.name} doesn't have that app or input`, 400);
      return mp('select_source', true, { source: value });
    }
    case 'key': {
      const key = t.brand && Object.hasOwn(REMOTES[t.brand], String(value)) ? REMOTES[t.brand][value] : null;
      if (!key) throw sorry();
      return t.brand === 'webostv' ? ['webostv', 'button', { entity_id: t.id, button: key }] : ['remote', 'send_command', { entity_id: t.remoteId, command: [key] }];
    }
    // Rokus take typed text ("Lit_…"), for their search boxes
    case 'text': {
      if (t.brand !== 'roku') throw sorry();
      if (typeof value !== 'string' || !/^[\x20-\x7e]{1,100}$/.test(value)) throw new UpstreamError('Type up to 100 plain letters, numbers or signs', 400);
      return ['remote', 'send_command', { entity_id: t.remoteId, command: [`Lit_${value}`] }];
    }
    default: throw new UpstreamError('Unknown action', 400);
  }
}

/** What the dashboard buttons may do, and the Home Assistant service each one calls. */
export async function act(b, mine = NONE) {
  const action = String(b.action || '');
  const entity = String(b.entity || '');
  // A press on a remote is checked against what was there a moment ago, so ten quick presses don't each wait for a fresh list
  const quick = ['tv.key', 'tv.text', 'tv.louder', 'tv.quieter'].includes(action);
  const o = quick && last && Date.now() - last.at < 60000 ? last.o : await everything();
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
    case 'light.color': {
      const l = find(o.lights);
      const hs = numbers(b.value, 2);
      if (!l.color) throw new UpstreamError(`${l.name} can't change color`, 400);
      if (!hs || hs[0] < 0 || hs[0] > 360 || hs[1] < 0 || hs[1] > 100) throw new UpstreamError('That isn\'t a color', 400);
      [domain, service, data] = ['light', 'turn_on', { entity_id: entity, hs_color: hs }];
      break;
    }
    case 'light.white': {
      const l = find(o.lights);
      const k = Math.round(num(b.value, -1));
      if (!l.whites) throw new UpstreamError(`${l.name} only has one white`, 400);
      if (!(k >= l.whites.min && k <= l.whites.max)) throw new UpstreamError(`Pick ${l.whites.min} to ${l.whites.max} K`, 400);
      [domain, service, data] = ['light', 'turn_on', { entity_id: entity, color_temp_kelvin: k }];
      break;
    }
    case 'scene.run': find(o.scenes); [domain, service, data] = ['scene', 'turn_on', { entity_id: entity }]; break;
    case 'script.run': case 'script.stop': find(o.scripts); [domain, service, data] = ['script', action === 'script.run' ? 'turn_on' : 'turn_off', { entity_id: entity }]; break;
    case 'vacuum.start': case 'vacuum.pause': case 'vacuum.stop': case 'vacuum.dock': case 'vacuum.find': {
      const v = find(o.vacuums);
      const what = action.slice(7);
      if (!v.can[what]) throw new UpstreamError(`${v.name} can't do that`, 400);
      [domain, service, data] = ['vacuum', { dock: 'return_to_base', find: 'locate' }[what] || what, { entity_id: entity }];
      break;
    }
    case 'vacuum.speed': {
      const v = find(o.vacuums);
      if (!v.speeds.includes(b.value)) throw new UpstreamError(`${v.name} doesn't have that setting`, 400);
      [domain, service, data] = ['vacuum', 'set_fan_speed', { entity_id: entity, fan_speed: b.value }];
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
      const on = o.lights.filter((l) => l.on && !mine.hide.includes(l.id)).map((l) => l.id);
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
    case 'switch.toggle': find(o.switches); [domain, service, data] = [entity.split('.')[0], 'toggle', { entity_id: entity }]; break;
    case 'blind.open': case 'blind.close': case 'blind.stop': {
      const c = find(o.blinds);
      const what = action.slice(6);
      if (!c[{ open: 'opens', close: 'closes', stop: 'stops' }[what]]) throw new UpstreamError(`${c.name} can't do that`, 400);
      [domain, service, data] = ['cover', `${what}_cover`, { entity_id: entity }];
      break;
    }
    case 'blind.position': {
      const c = find(o.blinds);
      const pct = Math.round(num(b.value, -1));
      if (!c.slides || !(pct >= 0 && pct <= 100)) throw new UpstreamError('Position is 0 to 100', 400);
      [domain, service, data] = ['cover', 'set_cover_position', { entity_id: entity, position: pct }];
      break;
    }
    case 'routine.run': find(o.routines); [domain, service, data] = ['button', 'press', { entity_id: entity }]; break;
    case 'echo.say': {
      const e = find(o.echos);
      const say = typeof b.value === 'string' ? b.value.trim() : '';
      if (!isCommand(say)) throw new UpstreamError('Type a command of up to 200 characters', 400);
      [domain, service, data] = e.device ? ['alexa_devices', 'send_text_command', { device_id: e.device, text_command: say }]
        : ['media_player', 'play_media', { entity_id: e.id, media_content_type: 'custom', media_content_id: say }];
      break;
    }
    default: {
      if (!action.startsWith('tv.')) throw new UpstreamError('Unknown action', 400);
      [domain, service, data] = tvCall(find(o.tvs), action.slice(3), b.value);
    }
  }
  try {
    await call(`/services/${domain}/${service}`, { method: 'POST', body: data, timeout: /^(echo|routine|scene|vacuum)\./.test(action) ? 20000 : 8000 });
  } catch (err) {
    if (action === 'echo.say' && /answered 400/.test(err.message)) throw new UpstreamError('Home Assistant didn\'t take that. It may need an update before it can send commands to an Echo.', 502, err.detail);
    if (/^(echo|routine)\./.test(action) && /answered 5\d\d/.test(err.message)) throw new UpstreamError('Alexa didn\'t take that. Try again in a minute, and check that the Echo is online.', 502, err.detail);
    if (action.startsWith('tv.') && /answered 5\d\d/.test(err.message)) throw new UpstreamError('It didn\'t answer. It may be off or asleep.', 502);
    throw err;
  }
  if (!quick) forget();
  return { ok: true };
}

export async function image(query) {
  const entity = query.get('entity') || '';
  if (!svc('homeassistant') || !ENTITY.test(entity)) throw new UpstreamError('Unknown image', 404);
  if (entity.startsWith('media_player.')) {
    // What's on: Home Assistant serves it itself, at an address only it hands out
    const e = (await states()).find((x) => x.entity_id === entity);
    const at = e && e.attributes && e.attributes.entity_picture;
    if (typeof at !== 'string' || !PICTURE.test(at)) throw new UpstreamError('Unknown image', 404);
    return call(at.slice('/api'.length), { raw: true, timeout: 10000 });
  }
  if (!entity.startsWith('camera.') || !(await everything()).cameras.some((c) => c.id === entity)) throw new UpstreamError('Unknown image', 404);
  // Home Assistant makes the picture smaller when it can, and otherwise sends it as it is. It gives a camera 10 seconds itself.
  const size = query.get('size') === 'small' ? '?width=640&height=360' : query.get('size') === 'medium' ? '?width=1280&height=720' : '';
  return call(`/camera_proxy/${entity}${size}`, { raw: true, timeout: 15000 });
}

const logbook = remember(10000, async () => {
  const since = new Date(Date.now() - 24 * 3600000).toISOString();
  const list = await call(`/logbook/${encodeURIComponent(since)}`, { timeout: 10000 }).catch(() => []);
  return Array.isArray(list) ? list : [];
});

/** What happened in the last 24 hours to the things on the card (newest first, at most 8) */
export async function activity(mine = NONE) {
  const o = await overview(mine);
  const ids = new Set([...o.alarms, ...o.scenes, ...o.scripts, ...o.lights, ...o.fans, ...o.vacuums, ...o.switches, ...o.blinds, ...o.locks, ...o.garages, ...o.doors, ...o.safety, ...o.climate, ...o.tvs].map((x) => x.id));
  if (!ids.size) return { items: [] };
  const doors = new Set(o.doors.map((x) => x.id)); // Home Assistant only says "on" and "off" for these
  // A scene's state is the time it was used, and a script's is on while it runs
  const used = (id) => /^(scene|script)\./.test(id);
  const items = (await logbook())
    .filter((x) => x && ids.has(x.entity_id) && x.when && !(used(x.entity_id) && ['off', 'unknown', 'unavailable'].includes(x.state)))
    .map((x) => (used(x.entity_id) ? { ...x, message: 'was used' } : x))
    .map((x) => ({ at: Date.parse(x.when), text: `${String(x.name || x.entity_id).slice(0, 80)} ${String(x.message || (doors.has(x.entity_id) && { on: 'opened', off: 'closed' }[x.state]) || x.state || '').slice(0, 80).replace(/_/g, ' ')}`.trim() }))
    .filter((x) => Number.isFinite(x.at))
    .sort((a, b) => b.at - a.at)
    // A script is in there twice: when it was started and when it began to run
    .filter((x, i, list) => !(x.text.endsWith(' was used') && list.slice(0, i).some((y) => y.text === x.text && y.at - x.at < 5000))).slice(0, 8);
  return { items };
}
