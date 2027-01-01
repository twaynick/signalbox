// SignalBox on a TV (Android TV / Google TV, Fire TV, and any TV with a modern browser).
// The same server API as the Roku app (/api/tv/…, a TV token instead of a sign-in cookie), drawn as a
// 1920 × 1080 page and driven entirely by the remote's arrows, OK and Back. Served by SignalBox at /tv/.

import { watchTogether } from '../together.js';
import { answered, catchUp, fadeIn, growPoster, leave, move as sway, posterOf, returnPoster, slideTo, spot, starsUp, still } from '../motion.js';

const SVG = 'http://www.w3.org/2000/svg';

/* ---------- Older TVs ----------
 * LG and Samsung TVs from 2019–2020 run Chromium 68–79. That's fine for this page except for a few newer things,
 * filled in here: replaceChildren() (Chromium 86) and gap in flex rows (84; tv.css spaces them with margins instead
 * under .nofgap). ?oldtv=1 forces the fallbacks, to check how they look. */
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function replaceChildren(...nodes) { this.textContent = ''; this.append(...nodes); };
}
function flatten(list) { return list.reduce((all, k) => all.concat(Array.isArray(k) ? flatten(k) : [k]), []); }
const NOFGAP = (function flexGap() {
  const forced = /[?&]oldtv=1\b/.test(location.search);
  const t = document.createElement('div');
  t.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
  t.append(document.createElement('div'), document.createElement('div'));
  document.documentElement.append(t);
  const ok = t.scrollHeight === 1;
  t.remove();
  if (forced || !ok) document.documentElement.classList.add('nofgap');
  return forced || !ok;
})();
/* The SignalBox icon set: 24-unit grid, round 2-unit strokes (s) and a few filled shapes (f). The Roku has the same icons as PNGs (roku/images/nav_*.png). */
const ICON = {
  home: {s: "M3.5 11 12 4l8.5 7M6 9.5V19a1 1 0 0 0 1 1h3.5v-5h3v5H17a1 1 0 0 0 1-1V9.5"},
  search: {s: "M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5 20 20"},
  list: {s: "M7 3.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V4.5a1 1 0 0 1 1-1z"},
  grid: {s: "M5 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM5 14h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM15 14h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z"},
  movie: {s: "M4 10.5h16v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10.5l-.5-2.4a1.5 1.5 0 0 1 1.1-1.8l12.4-2.9a1.5 1.5 0 0 1 1.8 1.1l.5 2.1zM8.6 5.4l2 3.2M13.7 4.2l2 3.2"},
  show: {s: "M5 7.5h14a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9.5a2 2 0 0 1 2-2zM8.5 3.5 12 7l3.5-3.5M6.5 14c1.2-1.8 2.3-1.8 3.5 0s2.3 1.8 3.5 0 2.3-1.8 3.5 0"},
  music: {s: "M9 17.5V6l11-2v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM9 9.5l11-2"},
  book: {s: "M4 15.5V12a8 8 0 0 1 16 0v3.5M4 14h2.5A1.5 1.5 0 0 1 8 15.5v3A1.5 1.5 0 0 1 6.5 20H6a2 2 0 0 1-2-2zM20 14h-2.5a1.5 1.5 0 0 0-1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5h.5a2 2 0 0 0 2-2z"},
  photo: {s: "M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5zM3.5 16l5-5 4.5 4.5 2.5-2.5 5 5M15.5 7.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"},
  download: {s: "M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 15.5v3A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-3"},
  gear: {s: "M4 7h9M17 7h3M15 4.5v5M4 17h3M11 17h9M9 14.5v5"},
  person: {s: "M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4.5 20.5a7.5 7.5 0 0 1 15 0"},
  bell: {s: "M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21h4"},
  check: {s: "M5 12.5 9.5 17 19 7.5"},
  play: {f: "M8 5.2v13.6a1 1 0 0 0 1.5.9l10.8-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2z"},
  pause: { f: 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z' },
  back: { s: 'M15 5l-7 7 7 7' },
  plus: { s: 'M12 5v14M5 12h14' },
  restart: { s: 'M4.5 12.5A7.5 7.5 0 1 0 7 6.6M4.5 3.5v4h4' },
  star: { s: 'M12 2.8l2.83 5.74 6.33.92-4.58 4.46 1.08 6.3L12 17.24l-5.66 2.98 1.08-6.3-4.58-4.46 6.33-.92z' },
  starred: { f: 'M12 2.8l2.83 5.74 6.33.92-4.58 4.46 1.08 6.3L12 17.24l-5.66 2.98 1.08-6.3-4.58-4.46 6.33-.92z' },
  marked: { f: 'M7 3h10a1.5 1.5 0 0 1 1.5 1.5V21l-6.5-4.2L5.5 21V4.5A1.5 1.5 0 0 1 7 3z' },
  checked: { s: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM8 12.3l2.8 2.7L16.2 9.6' },
  episodes: { s: 'M4.5 6.5h15M4.5 12h15M4.5 17.5h9' },
  together: { f: 'M8.5 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM16 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM2 19.5a6.5 6.5 0 0 1 13 0zM16.7 19.5a8 8 0 0 0-2.1-5.6A5.5 5.5 0 0 1 22 19.5z' },
  playlist: { s: 'M4 6h12M4 11h12M4 16h6M17.5 13.5v7M14 17h7' },
  shuffle: { s: 'M3.5 7h3.2c1.2 0 2.3.6 3 1.6l4.6 6.8c.7 1 1.8 1.6 3 1.6h2.7M3.5 17h3.2c1.2 0 2.3-.6 3-1.6l4.6-6.8c.7-1 1.8-1.6 3-1.6h2.7M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5' },
  pencil: { s: 'M4.5 19.5l1-4L16 5a1.6 1.6 0 0 1 2.3 0l.7.7a1.6 1.6 0 0 1 0 2.3L8.5 18.5zM14 7l3 3' },
  trash: { s: 'M4.5 7h15M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 11v5M13.8 11v5' },
  tag: { s: 'M4.5 5.5a1 1 0 0 1 1-1h6.1l7.5 7.5a1.4 1.4 0 0 1 0 2l-5.1 5.1a1.4 1.4 0 0 1-2 0L4.5 11.6zM8.7 8.7v.01' },
  stack: { s: 'M6 9.5h12a1.5 1.5 0 0 1 1.5 1.5v7.5A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5V11A1.5 1.5 0 0 1 6 9.5zM6.5 6.7h11M8.5 4h7' },
  cc: { f: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm3 4a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h3v-1.5H7a.5.5 0 0 1-.5-.5v-2a.5.5 0 0 1 .5-.5h3V9zm7 0a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h3v-1.5h-3a.5.5 0 0 1-.5-.5v-2a.5.5 0 0 1 .5-.5h3V9z' },
};
const VERSION_KEY = 'sbtv';

/* ---------- Little helpers ---------- */

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  // On older TVs a button's icon is spaced from its words by a margin, which needs the words in an element
  const wrap = NOFGAP && / ?btn\b/.test(el.className);
  for (const k of flatten(kids)) if (k != null && k !== false) el.append(k instanceof Node ? k : wrap ? h('span', { text: String(k) }) : document.createTextNode(String(k)));
  return el;
}
function icon(name) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const d = ICON[name] || {};
  if (d.s) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d.s);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '2');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    s.append(p);
  }
  if (d.f) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d.f);
    s.append(p);
  }
  return s;
}
/** A page button like Plex's: only its icon until the remote lands on it, then its words slide out */
function ibtn(ic, label, attrs) {
  return h('button', { type: 'button', ...attrs, class: `btn ib f${attrs.class ? ` ${attrs.class}` : ''}`, 'aria-label': label }, icon(ic), h('span', { class: 'bl', text: label }));
}
const clock = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
};
const airDay = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- This TV: its token, the server, the person watching ---------- */

const saved = () => { try { return JSON.parse(localStorage.getItem(VERSION_KEY) || '{}'); } catch { return {}; } };
const S = { ...saved(), me: null, profile: sessionStorage.getItem('sbtv.profile') || '' };
function keep(patch) {
  Object.assign(S, patch);
  const { token, mediaKey, shared, name } = S;
  localStorage.setItem(VERSION_KEY, JSON.stringify({ token, mediaKey, shared, name }));
}
function forget() {
  localStorage.removeItem(VERSION_KEY);
  sessionStorage.removeItem('sbtv.profile');
  Object.assign(S, { token: '', mediaKey: '', shared: false, name: '', me: null, profile: '' });
  soundOff();
}

/**
 * The app this page runs in, when it's one of the SignalBox TV apps rather than a plain browser.
 * Android TV / Fire TV hand us window.SignalBoxApp. The LG and Samsung apps show this page in a frame of their own
 * start page (with ?app=lg|samsung) and do what we ask through postMessage.
 */
const shell = window.SignalBoxApp || framedShell();
function framedShell() {
  const q = new URLSearchParams(location.search);
  const app = q.get('app');
  if (window.parent === window || !/^(lg|samsung)$/.test(app || '')) return null;
  const tell = (what) => window.parent.postMessage({ sb: what }, '*');
  return {
    platform: app,
    deviceName: () => q.get('name') || (app === 'lg' ? 'LG TV' : 'Samsung TV'),
    model: () => q.get('model') || (app === 'lg' ? 'LG webOS TV' : 'Samsung Tizen TV'),
    changeServer: () => tell('changeServer'),
    exit: () => tell('exit'),
  };
}
function deviceName() {
  try { if (shell && shell.deviceName) return String(shell.deviceName()).slice(0, 40); } catch { /* ignore */ }
  const ua = navigator.userAgent;
  if (/AFT\w+|Fire TV/i.test(ua)) return 'Fire TV';
  if (/Web0S|webOS/i.test(ua)) return 'LG TV';
  if (/Tizen/i.test(ua)) return 'Samsung TV';
  if (/Android/i.test(ua)) return 'Android TV';
  return 'TV browser';
}
function modelName() {
  try { if (shell && shell.model) return String(shell.model()).slice(0, 60); } catch { /* ignore */ }
  const ua = navigator.userAgent;
  const m = /Android [\d.]+; ([^;)]+)/.exec(ua);
  return m ? m[1].trim() : deviceName();
}

class ApiError extends Error { constructor(msg, status, data = {}) { super(msg); this.status = status; this.data = data; } }

async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  const headers = {};
  if (S.token) headers.Authorization = `Bearer ${S.token}`;
  if (S.profile) headers['X-SignalBox-Profile'] = S.profile;
  if (method !== 'GET') { headers['Content-Type'] = 'application/json'; headers['X-SignalBox'] = '1'; }
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', keepalive });
  } catch {
    throw new ApiError('Can\'t reach SignalBox. Check that the server is on and this TV is on the same network.', 0);
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && S.token && path.startsWith('/api/tv/') && !path.startsWith('/api/tv/pair/')) {
    // Unlinked on the server (Settings → TVs): back to the link screen
    forget();
    boot();
    throw new ApiError(data.error || 'This TV isn\'t linked anymore', 401);
  }
  if (!res.ok) throw new ApiError(data.error || `Something went wrong (${res.status})`, res.status, data);
  return data;
}

/** Pictures and video from SignalBox itself carry this TV's media key; TMDB pictures are used as they are */
function media(url) {
  if (!url) return '';
  if (/^https?:/.test(url)) return url;
  const q = new URLSearchParams({ k: S.mediaKey || '' });
  if (S.profile) q.set('p', S.profile);
  return `${url}${url.includes('?') ? '&' : '?'}${q}`;
}

/* ---------- Fitting the 1920 × 1080 stage on the screen ---------- */

const stage = document.getElementById('stage');

// The startup logo (splash.js) goes once there's something to look at and it has finished drawing
const hideSplash = () => window.sbReady();
const splashUp = () => !!document.querySelector('#splash:not(.out)');
const rolling = () => h('img', { class: 'roll', src: '../loading.svg', alt: '' });
function fit() {
  const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  const x = (window.innerWidth - 1920 * s) / 2, y = (window.innerHeight - 1080 * s) / 2;
  stage.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
}
window.addEventListener('resize', fit);
fit();

/* ---------- Focus: the remote moves a single highlight between .f elements ---------- */

let current = null;
const layers = []; // dialogs on top of the screen: focus stays inside the top one

function scope() { return layers.length ? layers[layers.length - 1] : screens.length ? screens[screens.length - 1].el : stage; }
function focusables(root = scope()) {
  return [...root.querySelectorAll('.f')].filter((el) => !el.closest('[hidden]') && !el.disabled && el.offsetParent !== null);
}
function focus(el, { scroll = true } = {}) {
  if (!el) return;
  if (el === MU.np && current !== el) npWas = current; // where Back, Left and Down go from the now-playing card
  // From one tab or season to the next, the highlight glides over
  const tabs = current && current !== el && el.closest('.tabs, .seasons');
  const from = tabs && current.classList.contains('on') && tabs.contains(current) ? spot(tabs, current) : null;
  if (tabs && !from && tabs._slide) tabs._slide.end();
  if (current && current !== el) {
    const g0 = current.closest('.tabs, .seasons');
    if (g0 && g0 !== tabs && g0._slide) g0._slide.end();
    current.classList.remove('on');
    const g = current.closest('[data-group]');
    if (g) g._last = current;
  }
  current = el;
  el.classList.add('on');
  if (from) { const cs = getComputedStyle(el); const [on, off] = [cs.color, getComputedStyle(tabs.querySelector('.f:not(.on)')).color]; slideTo(tabs, el, from); sway(el, [{ color: off }, { color: on }], 180); }
  if (el.tagName === 'INPUT') el.focus(); else if (document.activeElement && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
  if (scroll) reveal(el);
  el.dispatchEvent(new CustomEvent('focused'));
}
/** Rows and pages glide to their new place. `_to` is where one is going, so a held-down button adds up instead of
 *  starting from halfway. */
const gliding = new Set();
function glide(el, prop, by) {
  const from = el[prop];
  const g = el._glide;
  const to = Math.max(0, Math.min(prop === 'scrollTop' ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth, (g ? g.to : from) + by));
  if (g) cancelAnimationFrame(g.raf);
  if (still() || Math.abs(to - from) < 2) { settle(el, prop, to); return; }
  const me = { to, prop, raf: 0, at: from };
  el._glide = me;
  gliding.add(el);
  const t0 = performance.now();
  const step = (now) => {
    if (!el.isConnected || Math.abs(el[prop] - me.at) > 2) { el._glide = null; gliding.delete(el); return; } // something else moved it
    const k = Math.min(1, Math.max(0, now - t0) / 200);
    if (k === 1) { settle(el, prop, to); return; }
    el[prop] = from + (to - from) * (1 - (1 - k) ** 3);
    me.at = el[prop];
    me.raf = requestAnimationFrame(step);
  };
  me.raf = requestAnimationFrame(step);
}
function settle(el, prop, to) { el._glide = null; gliding.delete(el); el[prop] = to; }
/** How far el still has to go, in stage pixels */
const ahead = (el, prop) => (el._glide ? el._glide.to - el[prop] : 0);

/** Scrolls the rows and the page so the highlighted thing is on screen, with some room around it */
function reveal(el) {
  const hs = el.closest('.hs, .seasons');
  if (hs) {
    const r = el.getBoundingClientRect(), c = hs.getBoundingClientRect(), s = scale();
    const pad = 64 * s, off = ahead(hs, 'scrollLeft') * s;
    if (r.right - off > c.right - pad) glide(hs, 'scrollLeft', (r.right - off - c.right + pad) / s);
    else if (r.left - off < c.left + pad) glide(hs, 'scrollLeft', -(c.left + pad - r.left + off) / s);
  }
  const vs = el.closest('.vs');
  if (vs) {
    const r = el.getBoundingClientRect(), c = vs.getBoundingClientRect(), s = scale();
    const row = el.closest('.row, .ep, .section, .panel, .grid-cell') || el;
    const rr = row.getBoundingClientRect();
    const top = el.closest('[data-top]');
    // Below the now-playing card, not under it
    const clear = Math.max(40 * s, npUp() ? MU.np.getBoundingClientRect().bottom - c.top : 0);
    const off = ahead(vs, 'scrollTop') * s;
    if (top) glide(vs, 'scrollTop', -vs.scrollHeight);
    else if (rr.bottom - off > c.bottom - 40 * s) glide(vs, 'scrollTop', (rr.bottom - off - c.bottom + 60 * s) / s);
    else if (rr.top - off < c.top + clear) glide(vs, 'scrollTop', -(c.top + clear + 20 * s - rr.top + off) / s);
    void r;
  }
}
const scale = () => stage.getBoundingClientRect().width / 1920;

function move(dir) {
  // Sideways, only the row itself is on its way, and everything in it alike. Up and down compare rows, so those have to be where they're going.
  if (dir === 'up' || dir === 'down') [...gliding].forEach((el) => { const g = el._glide; if (g && g.prop === 'scrollLeft') { cancelAnimationFrame(g.raf); settle(el, g.prop, g.to); } });
  let list = focusables();
  if (!current || !list.includes(current)) { focus(list[0]); return true; }
  // Up and down in the menu stay in the menu (down past Settings is the name: switch profile), and outside it
  // they stay outside: only left goes there
  const inRail = current.closest('.rail');
  if (dir === 'up' || dir === 'down') list = list.filter((el) => (inRail ? inRail.contains(el) : !el.closest('.rail')));
  const a = current.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === current) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    let main, side;
    if (dir === 'right') { if (b.left < a.right - 6 && bx <= ax + 2) continue; main = b.left - a.right; side = Math.abs(by - ay); if (bx <= ax) continue; }
    else if (dir === 'left') { if (b.right > a.left + 6 && bx >= ax - 2) continue; main = a.left - b.right; side = Math.abs(by - ay); if (bx >= ax) continue; }
    else if (dir === 'down') { if (by <= ay + 2) continue; main = b.top - a.bottom; side = Math.abs(bx - ax); }
    else { if (by >= ay - 2) continue; main = a.top - b.bottom; side = Math.abs(bx - ax); }
    // Things in the same row or column win over nearer things that are off to the side
    const score = Math.max(0, main) + side * (dir === 'up' || dir === 'down' ? 0.6 : 3);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (!best) return false;
  // Right from the last one in a row, with something playing: the card in the corner, not a longer row above or below
  if (dir === 'right' && npUp() && current.closest('.hs, .grid, .phgrid')) {
    const b = best.getBoundingClientRect();
    if (b.top >= a.bottom || b.bottom <= a.top) return false;
  }
  // Coming back into a row: the item that had the focus last time
  const g = best.closest('[data-group]');
  if (g && g !== current.closest('[data-group]')) {
    const here = g.querySelector('.here.f'); // the menu opens on the section you're in
    if (here && list.includes(here)) best = here;
    else if (g._last && g._last.isConnected && list.includes(g._last)) best = g._last;
  }
  focus(best);
  return true;
}

/* ---------- Screens ---------- */

const screens = []; // { el, back, key, resume }

function show(make, ...args) {
  if (current && current === MU.np) npLeave();
  if (make !== mainScreen) hideSplash(); // Home takes it away itself, once its rows are there
  const prev = screens[screens.length - 1];
  if (prev) { prev.focusWas = current; prev.el.hidden = true; if (prev.pause) prev.pause(); }
  const film = make === playerScreen && prev && !onward && !still();
  const sc = { el: h('div', { class: 'screen' }), make };
  screens.push(sc);
  npFit();
  stage.append(sc.el);
  current = null;
  make(sc, ...args);
  if (film) lightsDown(prev.el, sc.el);
  themeFollow();
  return sc;
}
/** Play: the page goes down to black, and the picture comes up out of it. The player is there from the start, so it can load. */
function lightsDown(page, film) {
  const box = film.querySelector('.player');
  if (!box || !box.animate) return;
  page.classList.add('going'); // still to be seen, though it's hidden for everything else
  setTimeout(() => page.classList.remove('going'), 270);
  sway(box, [{ opacity: 0 }, { opacity: 1 }], 260, { easing: 'ease-in' });
  [...box.children].forEach((x) => { if (!x.matches('.vmark')) sway(x, [{ opacity: 0 }, { opacity: getComputedStyle(x).opacity }], 380, { delay: 260, fill: 'backwards', easing: 'ease-out' }); });
}
let onward = false; // from one video to the next: no page in between
function replace(make, ...args) {
  const top = screens.pop();
  if (top) { if (top.close) top.close(); top.el.remove(); }
  onward = !!top && top.make === playerScreen;
  try { return show(make, ...args); } finally { onward = false; }
}
function back() {
  if (layers.length) { closeLayer(); return; }
  const top = screens[screens.length - 1];
  if (top && top.back && top.back() === true) return;
  if (screens.length <= 1) { exitApp(); return; }
  screens.pop();
  if (top.close) top.close();
  top.el.remove();
  const prev = screens[screens.length - 1];
  prev.el.hidden = false;
  if (top.make === playerScreen && !still()) { const d = h('div', { class: 'blackout' }); stage.append(d); leave(d, [{ opacity: 1 }, { opacity: 0 }], 260); }
  if (top.make === detailsScreen && prev.focusWas && prev.focusWas.isConnected && prev.focusWas.matches('.card')) returnPoster(prev.focusWas.querySelector('.pic'));
  current = null;
  npFit();
  themeFollow();
  if (prev.focusWas && prev.focusWas.isConnected) focus(prev.focusWas); else focus(focusables()[0]);
  if (prev.resume) prev.resume();
}
function clearScreens() {
  themeStop();
  while (layers.length) closeLayer();
  for (const s of screens) { if (s.close) s.close(); s.el.remove(); }
  screens.length = 0;
  current = null;
}

/** A pop-up with a title, a message and buttons; resolves with the index picked, or -1 for Back */
function ask({ kicker = '', title, text = '', buttons, danger = -1, at = 0 }) {
  return new Promise((resolve) => {
    const was = current;
    const done = (i) => { closeLayer(); resolve(i); };
    const box = h('div', { class: 'box' },
      kicker ? h('div', { class: 'kicker', text: kicker }) : null,
      h('h2', { text: title }), text ? h('p', { text }) : null,
      h('div', { class: 'list' }, buttons.map((b, i) => h('button', { class: `btn f${i === danger ? ' danger' : ''}`, type: 'button', text: b, onclick: () => done(i) }))));
    const el = h('div', { class: 'dialog', role: 'dialog' }, box);
    el._resolve = () => resolve(-1);
    el._was = was;
    stage.append(el);
    layers.push(el);
    current = null;
    focus(focusables(el)[at] || focusables(el)[0]);
  });
}
/** Four numbers for a profile's PIN, from the on-screen pad or the remote's number keys. Resolves with them, or null for Back. */
function pinPad(name, problem = '', o = {}) {
  const size = o.size || 4;
  return new Promise((resolve) => {
    const was = current;
    let pin = '';
    const dots = Array.from({ length: size }, (_, i) => i).map(() => h('span', { class: 'pdot' }));
    const paint = () => dots.forEach((d, i) => { d.classList.toggle('on', i < pin.length); if (o.show) d.textContent = pin[i] || ''; });
    const finish = (v) => { document.removeEventListener('keydown', digits, true); el._resolve = null; closeLayer(); resolve(v); };
    const press = (d) => {
      if (d === 'del') pin = pin.slice(0, -1); else if (pin.length < size) pin += d;
      paint();
      if (pin.length === size) setTimeout(() => finish(pin), 150);
    };
    const digits = (e) => { if (/^[0-9]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); press(e.key); } };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0'].map((d) => h('button', { class: `btn f${d === 'del' ? ' del' : ''}`, type: 'button', text: d === 'del' ? 'Delete' : d, onclick: () => press(d) }));
    const box = h('div', { class: 'box pinbox' }, h('div', { class: 'kicker', text: o.kicker || 'PIN' }), h('h2', { text: o.title || `${name}'s profile` }),
      h('p', { class: problem ? 'bad' : '', text: problem || o.note || 'Enter the 4-number PIN.' }), h('div', { class: `pdots${o.show ? ' show' : ''}` }, dots), h('div', { class: 'pad' }, keys));
    const el = h('div', { class: 'dialog', role: 'dialog' }, box);
    el._resolve = () => { document.removeEventListener('keydown', digits, true); resolve(null); };
    el._was = was;
    stage.append(el);
    layers.push(el);
    current = null;
    document.addEventListener('keydown', digits, true);
    focus(keys[0]);
  });
}
function closeLayer() {
  const el = layers.pop();
  if (!el) return;
  leave(el, [{ opacity: 1 }, { opacity: 0 }], 130);
  if (el._resolve) { const r = el._resolve; el._resolve = null; setTimeout(() => r(), 0); }
  current = null;
  if (el._was && el._was.isConnected) focus(el._was, { scroll: false });
}

let toastTimer = 0;
function toast(title, sub = '', level = 'ok') {
  stage.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h('div', { class: `toast ${level === 'ok' ? '' : level}`, role: 'status' }, icon(level === 'ok' ? 'check' : 'bell'), h('div', {}, h('b', { text: title }), sub ? h('span', { text: sub }) : null));
  // See-through but not blurred over a video (tv.css)
  if (stage.querySelector('.screen:not([hidden]) .player')) t.classList.add('flat');
  stage.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => leave(t, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(24px)' }], 200), level === 'ok' ? 4000 : 9000);
}

async function exitApp() {
  // LG's rules: Back on the first page goes straight to the TV's Home screen, no "are you sure?"
  if (!(shell && shell.platform === 'lg')) {
    const i = await ask({ title: 'Leave SignalBox?', buttons: ['Stay', 'Leave'] });
    if (i !== 1) return;
  }
  try { if (shell && shell.exit) { shell.exit(); return; } } catch { /* ignore */ }
  window.close();
}

/* ---------- The remote ---------- */

const KEYS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Up: 'up', Down: 'down', Left: 'left', Right: 'right',
  Enter: 'ok', ' ': 'ok', Escape: 'back', Backspace: 'back', GoBack: 'back', BrowserBack: 'back', XF86Back: 'back',
  MediaPlayPause: 'play', MediaPlay: 'play', MediaPause: 'play', MediaFastForward: 'ff', MediaRewind: 'rew', MediaTrackNext: 'ff', MediaTrackPrevious: 'rew',
  ContextMenu: 'menu', Menu: 'menu',
};
const CODES = { 93: 'menu', 461: 'back', 10009: 'back', 4: 'back', 415: 'play', 19: 'play', 179: 'play', 10252: 'play', 417: 'ff', 412: 'rew', 228: 'ff', 227: 'rew' };

document.addEventListener('keydown', (e) => {
  let k = KEYS[e.key] || CODES[e.keyCode];
  if (!k) return;
  if (splashUp() && k !== 'back') { e.preventDefault(); return; } // nothing to press yet: the logo is still up
  const inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
  if (inInput) {
    const inp = document.activeElement;
    // Typing: Backspace deletes, and the caret moves until it reaches either end
    if (k === 'back' && e.key === 'Backspace') return;
    if (k === 'ok' && e.key === ' ') return;
    if (k === 'left' && inp.selectionStart > 0) return;
    if (k === 'right' && inp.selectionEnd < inp.value.length) return;
    if (k === 'ok') { inp.dispatchEvent(new CustomEvent('done')); e.preventDefault(); return; }
  }
  e.preventDefault();
  document.body.classList.remove('mouse');
  // On the now-playing card: OK opens it; Left, Down and Back go back to the page
  if (current && current === MU.np && !layers.length && k !== 'play' && k !== 'ff' && k !== 'rew') {
    if (k === 'ok') current.click();
    else if (k === 'left' || k === 'down' || k === 'back') npLeave();
    return;
  }
  const top = layers.length ? null : screens[screens.length - 1];
  if (top && top.key && top.key(k, e) === true) return;
  if ((k === 'play' || k === 'ff' || k === 'rew') && !layers.length && muKey(k)) return;
  if (k === 'back') { back(); return; }
  if (k === 'ok') {
    if (current) { if (current.matches('.btn')) sway(current, [{ transform: 'none' }, { transform: 'scale(.95)' }, { transform: 'none' }], 160); current.click(); }
    return;
  }
  if (['up', 'down', 'left', 'right'].includes(k)) {
    if (move(k)) return;
    // Past the top or the right edge of a page: the now-playing card, when there is one (holding the button down stops at the edge)
    if ((k === 'up' || k === 'right') && !e.repeat && !layers.length && npUp() && !(current && current.closest('.rail'))) focus(MU.np, { scroll: false });
    else if (top && top.edge) top.edge(k);
  }
});
// A mouse (or the Fire TV's pointer mode) works too
document.addEventListener('mousemove', () => document.body.classList.add('mouse'));
document.addEventListener('mouseover', (e) => { const f = e.target.closest && e.target.closest('.f'); if (f && document.body.classList.contains('mouse')) focus(f, { scroll: false }); });
// The Android app passes the remote's Back button in here
window.sbBack = () => back();

/* ---------- Starting up ---------- */

async function boot() {
  clearScreens();
  if (!S.token) { show(signInChoice); return; }
  let me;
  try {
    me = await api('/api/tv/me');
  } catch (err) {
    if (err.status === 401) return;
    show(errorScreen, err.message, boot);
    return;
  }
  S.me = me;
  keep({ shared: me.tv.shared, name: me.tv.name });
  if (me.theme) document.documentElement.dataset.theme = me.theme;
  await window.sbDrawn;
  if (me.tv.shared && !me.user) { show(profileScreen); return; }
  if (me.welcome || me.pickAvatar) { show(welcomeScreen); return; }
  show(mainScreen, 'home');
}

/* ---------- First time: two quick questions (color, subtitles), asked once per person ---------- */

const THEMES = [['cyan', 'Cyan', '#00e5ff'], ['amber', 'Amber', '#ffb020'], ['green', 'Green', '#00ff9d'], ['violet', 'Violet', '#a78bfa'], ['pink', 'Pink', '#ff4fd8']];

const AVATARS = ['robot', 'ghost', 'cat', 'bear', 'fox', 'owl', 'alien', 'rocket', 'planet', 'star', 'bolt', 'headphones', 'popcorn', 'gamepad', 'crown', 'leaf'];
/** A profile's face: their picture when they picked one, else their initial on their color */
// Colours people can put behind their picture or letter (same list as the server and the web)
const AVATAR_BGS = [['cyan', '#2ee6ff', '#0062e6'], ['blue', '#4f8cff', '#1e3a8a'], ['violet', '#b9a3ff', '#6a2fd6'], ['pink', '#ff6be0', '#a21caf'],
  ['red', '#ff6b84', '#b4183a'], ['orange', '#ff9a3d', '#d9480f'], ['amber', '#ffd04d', '#c2570c'], ['lime', '#a8ea6a', '#0f9b62'],
  ['green', '#3df5b0', '#047857'], ['teal', '#2dd4bf', '#0b6e64'], ['brown', '#d39b6a', '#7a4524'], ['slate', '#8a9bb5', '#2a3547']];
function bgCss(bg) {
  for (let i = 0; i < AVATAR_BGS.length; i++) if (AVATAR_BGS[i][0] === bg) return `radial-gradient(circle at 30% 18%, rgba(255,255,255,.28), rgba(255,255,255,0) 41%), linear-gradient(135deg, ${AVATAR_BGS[i][1]}, ${AVATAR_BGS[i][2]})`;
  return null;
}
/** A profile's face: their picture when they picked one (on their background color, if they picked one), else their initial */
function face(p, cls = 'av') {
  const back = p && bgCss(p.avatarBg);
  if (p && AVATARS.indexOf(p.avatar) >= 0) {
    if (!back) return h('div', { class: `${cls} pic` }, h('img', { src: `/avatars/${p.avatar}.svg`, alt: '' }));
    return h('div', { class: `${cls} pic`, style: `background:${back}` }, h('img', { src: `/avatars/line/${p.avatar}.svg`, alt: '' }));
  }
  return h('div', { class: cls, style: `background:${back || (/^#[0-9a-f]{6}$/i.test((p && p.color) || '') ? p.color : '#00e5ff')}`, text: ((p && p.name) || '?').slice(0, 1).toUpperCase() });
}

/** The picture on the highlighted button moves once (2.4 s): the moving drawing in /avatars/move/ starts and ends on the still one */
const moves = {};
let moveNo = 0;
async function movePic(btn) {
  const img = btn.querySelector('.pic img');
  const still = img && img.getAttribute('src');
  const at = /^\/avatars\/((?:line\/)?[a-z]+)\.svg$/.exec(still || '');
  if (!at || img.dataset.moving || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  img.dataset.moving = '1';
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  try {
    await wait(250); // not for the ones you only pass on the way
    if (current === btn && img.isConnected) {
      if (!moves[at[1]]) {
        const r = await fetch(`/avatars/move/${at[1]}.svg`);
        if (!r.ok) throw new Error('no moving one');
        moves[at[1]] = await r.text();
      }
      // A new address every time, or the second play would start at its end
      const src = `data:image/svg+xml,${encodeURIComponent(`${moves[at[1]]}<!--${++moveNo}-->`)}`;
      await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = src; });
      await wait(2500);
    }
  } catch { /* it just stays still */ }
  img.onload = img.onerror = null;
  if (img.getAttribute('src') !== still) img.src = still;
  delete img.dataset.moving;
}
document.addEventListener('focused', (e) => { if (e.target.querySelector) movePic(e.target); }, true);

// mode 'pic': only the picture (from Settings, or for people who answered the rest before pictures existed)
function welcomeScreen(sc, mode) {
  const me = S.me;
  const wrap = h('div', { class: 'welcome' });
  sc.el.append(wrap);
  const fromSettings = mode === 'pic';
  const steps = [];
  if (fromSettings || me.pickAvatar) steps.push('pic');
  if (!fromSettings && me.welcome) steps.push('color', 'subs');
  let at = 0;
  const kicker = () => (fromSettings ? 'Settings' : steps.length > 1 ? `Welcome · ${at + 1} of ${steps.length}` : 'Welcome');
  const setLook = (t) => { document.documentElement.dataset.theme = t; };
  const finish = async (answered) => {
    if (fromSettings) { replace(mainScreen, 'settings'); return; }
    if (me.welcome) { try { await api('/api/tv/welcome', { method: 'POST', body: {} }); } catch { /* asked once more next time, at worst */ } }
    me.welcome = false;
    replace(mainScreen, 'home');
    if (answered && steps.indexOf('color') >= 0) toast('You\'re all set', 'Change your color or picture any time in Settings');
  };
  const next = () => { at++; if (at >= steps.length) finish(true); else paint(); };
  const picture = () => {
    const name = me.user && me.user.name;
    const u = me.user || {};
    const send = async (id) => {
      try {
        const r = await api('/api/tv/avatar', { method: 'POST', body: { avatar: id } });
        u.avatar = r.avatar || null;
        me.pickAvatar = false;
        next();
      } catch (err) { toast('Couldn\'t save your picture', err.message, 'bad'); }
    };
    // A color from the bottom row is saved straight away and the pictures above are drawn on it
    const sendBg = async (bg) => {
      try {
        const r = await api('/api/tv/avatar', { method: 'POST', body: { bg } });
        u.avatarBg = r.avatarBg || null;
        paintPicks();
      } catch (err) { toast('Couldn\'t save the color', err.message, 'bad'); }
    };
    const cur = u.avatar || '';
    // First: just the first letter of their name (the same as having no picture)
    const letter = h('button', { class: `pic-pick letter f${fromSettings && !cur ? ' sel' : ''}`, type: 'button', 'data-pic': '', 'aria-label': 'Just my first letter', onclick: () => send('') });
    const picks = [letter, ...AVATARS.map((id) => h('button', { class: `pic-pick f${cur === id ? ' sel' : ''}`, type: 'button', 'data-pic': id, 'aria-label': id, onclick: () => send(id) }))];
    const bgBtns = [['', null], ...AVATAR_BGS].map(([id]) => h('button', { class: `bg-pick f${id ? '' : ' own'}`, type: 'button', 'data-bg': id, 'aria-label': id ? `${id} background` : 'Each picture\'s own color', onclick: () => sendBg(id) },
      h('span', { style: id ? `background:${bgCss(id)}` : '' })));
    const paintPicks = () => {
      letter.replaceChildren(face({ name: u.name, color: u.color, avatarBg: u.avatarBg }));
      for (let i = 1; i < picks.length; i++) picks[i].replaceChildren(face({ avatar: AVATARS[i - 1], avatarBg: u.avatarBg }, 'avf'));
      bgBtns.forEach((b) => b.classList.toggle('sel', (b.dataset.bg || null) === (u.avatarBg || null)));
    };
    paintPicks();
    wrap.replaceChildren(
      h('div', { class: 'kicker', text: kicker() }),
      h('h1', { text: name && !fromSettings ? `Hi ${name}, pick your picture` : 'Pick your picture' }),
      h('p', { class: 'lead', text: 'It shows on Who\'s watching. The first one is just your first letter.' }),
      h('div', { class: 'pics', 'data-group': 'pics' }, picks),
      h('div', { class: 'bgrow' }, h('span', { class: 'lbl', text: 'Background' }), h('div', { class: 'bgs', 'data-group': 'bgs' }, bgBtns)),
      h('p', { class: 'wl-hint', text: fromSettings ? 'OK to choose · Back to keep the one you have' : 'OK to choose · Back to skip these questions' }));
    focus(picks[cur ? AVATARS.indexOf(cur) + 1 : fromSettings ? 0 : 1]);
  };
  const color = () => {
    const name = me.user && me.user.name;
    const picks = THEMES.map(([id, label, hex]) => {
      const b = h('button', { class: 'swatch f', type: 'button', onclick: () => choose(id) },
        h('span', { class: 'chip', style: `background:${hex}` }), h('span', { text: label }));
      // A preview: the page takes the color you're on
      b.addEventListener('focused', () => setLook(id));
      return b;
    });
    const choose = async (id) => {
      try {
        if (id !== (me.theme || 'cyan')) await api('/api/tv/theme', { method: 'POST', body: { theme: id } });
        me.theme = id;
        setLook(id);
        next();
      } catch (err) { toast('Couldn\'t save your color', err.message, 'bad'); }
    };
    wrap.replaceChildren(
      h('div', { class: 'kicker', text: kicker() }),
      h('h1', { text: name && at === 0 ? `Hi ${name}, pick your color` : 'Pick your color' }),
      h('p', { class: 'lead', text: 'It\'s the highlight color on this TV, your other TVs and the SignalBox web app. You can change it any time in Settings.' }),
      h('div', { class: 'swatches', 'data-group': 'swatches' }, picks),
      h('p', { class: 'wl-hint', text: at === 0 ? 'OK to choose · Back to skip these questions' : 'OK to choose · Back to go back' }));
    focus(picks[Math.max(0, THEMES.findIndex((t) => t[0] === (me.theme || 'cyan')))]);
  };
  const subtitles = () => {
    const opts = [
      ['', 'Only when a scene needs them', 'Like a few lines in another language. Turn on more from any movie\'s page.'],
      ['eng', 'Always on, in English', 'When a movie or episode has English subtitles'],
      ['off', 'Off', 'Turn them on for one movie from its page when you want them'],
    ];
    const now = localStorage.getItem('sbtv.subs') || '';
    const btns = opts.map(([id, label, note]) => h('button', { class: 'choice f', type: 'button', onclick: () => { localStorage.setItem('sbtv.subs', id); next(); } },
      h('span', { class: 'cn', text: label }), h('span', { class: 'cs', text: note })));
    wrap.replaceChildren(
      h('div', { class: 'kicker', text: kicker() }),
      h('h1', { text: 'Subtitles on this TV' }),
      h('p', { class: 'lead', text: 'What should happen when a movie or episode has subtitles? You can still pick other ones from any movie\'s page.' }),
      h('div', { class: 'choices', 'data-group': 'choices' }, btns),
      h('p', { class: 'wl-hint', text: 'OK to choose · Back to change your color' }));
    focus(btns[Math.max(0, opts.findIndex((o) => o[0] === now))]);
  };
  const paint = () => ({ pic: picture, color, subs: subtitles })[steps[at]]();
  // Back: one step back; on the first, skip the rest (keeping the color they had, and not asking for a picture again)
  sc.back = () => {
    if (at > 0) { at--; paint(); return true; }
    setLook(me.theme || 'cyan');
    if (fromSettings) { finish(false); return true; }
    if (steps[0] === 'pic') { me.pickAvatar = false; api('/api/tv/avatar', { method: 'POST', body: { avatar: '' } }).catch(() => {}); }
    finish(false);
    return true;
  };
  paint();
}

function errorScreen(sc, message, retry) {
  sc.el.append(h('div', { class: 'signin' },
    h('h1', { text: 'Something\'s not right' }), h('p', { class: 'note', text: message }),
    h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: retry })));
  focus(focusables()[0]);
}

/* ---------- Linking this TV ---------- */

// Use my phone: a code typed on a phone (or the QR)
function pairScreen(sc) {
  let pair = null, timer = 0, stopped = false;
  const codeEl = h('div', { class: 'code', text: '···-···' });
  const qr = h('img', { alt: 'QR code to link this TV', width: 376, height: 376 });
  const err = h('div', { class: 'err' });
  const signIn = h('button', { class: 'btn f', type: 'button', text: 'Sign in on this TV', onclick: () => replace(signInScreen) });
  const other = shell && shell.changeServer ? h('button', { class: 'btn f', type: 'button', text: 'Change server', onclick: () => shell.changeServer() }) : null;
  sc.el.append(h('div', { class: 'pair' },
    h('div', {},
      h('div', { class: 'logo' }, h('img', { src: '../logo.svg', alt: '' }), h('span', { class: 'word' }, 'SIGNAL', h('span', { class: 'b', text: 'BOX' }))),
      h('h1', { text: 'Link this TV' }),
      h('ol', {},
        h('li', {}, 'Scan the code with your phone, ', h('b', { text: 'or' })),
        h('li', {}, 'open SignalBox, go to ', h('b', { text: 'Settings → TVs' }), ' and type the code below.')),
      codeEl, err,
      h('div', { class: 'actions' }, signIn, other)),
    h('div', { class: 'side' }, h('div', { class: 'qr' }, qr), h('div', { class: 'note', text: `This TV: ${deviceName()} · ${location.host}` }))));
  focus(signIn);
  const start = async () => {
    try {
      pair = await api('/api/tv/pair/start', { method: 'POST', body: { deviceName: deviceName(), model: modelName() } });
      codeEl.textContent = pair.code;
      qr.src = `/api/tv/pair/qr.png?${new URLSearchParams({ pairId: pair.pairId, poll: pair.poll, scale: '8' })}`;
      err.textContent = '';
      poll();
    } catch (e) {
      err.textContent = e.message;
      timer = setTimeout(start, 5000);
    }
  };
  const poll = async () => {
    if (stopped) return;
    try {
      const r = await api('/api/tv/pair/poll', { method: 'POST', body: { pairId: pair.pairId, poll: pair.poll } });
      if (r.status === 'linked') { linked(r); return; }
      if (r.status === 'expired') { start(); return; }
    } catch (e) { err.textContent = e.message; }
    timer = setTimeout(poll, 3000);
  };
  sc.close = () => { stopped = true; clearTimeout(timer); };
  sc.resume = () => { if (stopped) { stopped = false; start(); } };
  start();
}

function linked(r) {
  keep({ token: r.token, mediaKey: r.mediaKey, shared: !!r.shared, name: r.name || '' });
  toast('This TV is linked', r.name || '');
  boot();
}

// First screen on a TV that isn't linked: how do you want to sign in? Like a streaming app.
// A public demo server (SB_DEMO_USER) adds Try the demo as the first button.
function signInChoice(sc) {
  let held = null, busy = false;
  const fresh = async () => (held = await api('/api/tv/pair/start', { method: 'POST', body: { deviceName: deviceName(), model: modelName(), ...(held ? { pairId: held.pairId, poll: held.poll } : {}) } }));
  const err = h('div', { class: 'err' });
  const tv = h('button', { class: 'btn primary f', type: 'button', text: 'Sign in on this TV', onclick: () => show(signInScreen) });
  const phone = h('button', { class: 'btn f', type: 'button', text: 'Use my phone', onclick: () => show(pairScreen) });
  const other = shell && shell.changeServer ? h('button', { class: 'btn f', type: 'button', text: 'Change server', onclick: () => shell.changeServer() }) : null;
  const actions = h('div', { class: 'actions' }, tv, phone, other);
  sc.el.append(h('div', { class: 'signin' },
    h('div', { class: 'logo' }, h('img', { src: '../logo.svg', alt: '' }), h('span', { class: 'word' }, 'SIGNAL', h('span', { class: 'b', text: 'BOX' }))),
    h('h1', { text: 'How do you want to sign in?' }),
    h('p', { class: 'note', text: `On this TV, type the username and password you use for SignalBox. With your phone, scan a QR code or type a short code instead. Server: ${location.host}` }),
    err, actions));
  focus(tv);
  // Only a demo server says demo: true here
  fresh().then((p) => {
    if (!p || !p.demo || !sc.el.isConnected) return;
    const demo = h('button', { class: 'btn primary f', type: 'button', text: 'Try the demo', onclick: async () => {
      if (busy) return;
      busy = true;
      try {
        const q = await fresh();
        const r = await api('/api/tv/pair/demo', { method: 'POST', body: { pairId: q.pairId, poll: q.poll } });
        if (r && r.status === 'linked') { linked(r); return; }
      } catch (e) { err.textContent = e.message; }
      busy = false;
    } });
    tv.classList.remove('primary');
    actions.prepend(demo);
    if (current === tv) focus(demo);
  }).catch(() => {});
}

// Username and password on the TV, from "How do you want to sign in?"
function signInScreen(sc) {
  // A fresh code for each try (it gives up the one before, so they don't pile up on the server)
  let held = null;
  const fresh = async () => (held = await api('/api/tv/pair/start', { method: 'POST', body: { deviceName: deviceName(), model: modelName(), ...(held ? { pairId: held.pairId, poll: held.poll } : {}) } }));
  const user = h('input', { class: 'f', id: 'tv-user', type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
  const pw = h('input', { class: 'f', id: 'tv-pw', type: 'password', autocomplete: 'current-password' });
  const err = h('div', { class: 'err' });
  const go = h('button', { class: 'btn primary f', type: 'button', text: 'Sign in', onclick: () => submit() });
  user.addEventListener('done', () => focus(pw));
  pw.addEventListener('done', () => submit());
  let busy = false;
  const submit = async () => {
    if (busy) return;
    if (!user.value.trim() || !pw.value) { err.textContent = 'Type your username and password.'; return; }
    busy = true;
    go.textContent = 'Signing in…';
    try {
      const p = await fresh();
      const body = { pairId: p.pairId, poll: p.poll, username: user.value.trim(), password: pw.value };
      let r = null;
      for (let problem = ''; ;) {
        try { r = await api('/api/tv/pair/password', { method: 'POST', body }); break; } catch (e) {
          // Two-factor sign-in: ask for the code, and again if it was wrong
          if (!e.data || !e.data.needTfa || e.status === 429) throw e;
          if (body.code) problem = e.message;
          const code = await pinPad('', problem, { size: 6, show: true, kicker: 'Two-factor sign-in', title: 'One more step', note: 'Type the code from your authenticator app.' });
          if (code == null) break;
          body.code = code;
        }
      }
      if (r && r.status === 'linked') { linked(r); return; }
      err.textContent = r ? 'That didn\'t work. Try again.' : '';
    } catch (e) {
      err.textContent = e.status === 404 ? 'This SignalBox is too old for signing in on the TV. Update it, or go back and choose Use my phone.' : e.message;
    }
    busy = false;
    go.textContent = 'Sign in';
  };
  const actions = h('div', { class: 'actions' }, go, h('button', { class: 'btn f', type: 'button', text: 'Back', onclick: () => back() }));
  sc.el.append(h('div', { class: 'signin' },
    h('h1', { text: 'Sign in on this TV' }),
    h('p', { class: 'note', text: 'Use the username and password you use for SignalBox on your phone or computer.' }),
    h('div', { class: 'field' }, h('label', { for: 'tv-user', text: 'Username' }), user),
    h('div', { class: 'field' }, h('label', { for: 'tv-pw', text: 'Password' }), pw),
    err, actions));
  focus(user);
}

/* ---------- Who's watching (shared TVs) ---------- */

// Pick someone, or add someone (the last one, "Add profile"). The order comes from Settings → People on the web.
const PER_ROW = 6;
function profileScreen(sc) {
  const tiles = (S.me.profiles || []).map((p) => h('button', { class: 'face-pick f', type: 'button', onclick: () => pick(p) },
    face(p),
    h('div', { class: 'nm', text: p.pin ? `${p.name} · PIN` : p.name })));
  tiles.push(h('button', { class: 'face-pick add f', type: 'button', onclick: () => show(addProfileScreen) },
    h('div', { class: 'av' }, icon('plus')), h('div', { class: 'nm', text: 'Add profile' })));
  const pick = async (p) => {
    let profile = String(p.id);
    if (p.pin) {
      // A PIN on this profile: SignalBox checks it and hands back what to send from now on
      let msg = '';
      for (;;) {
        const pin = await pinPad(p.name, msg);
        if (pin == null) return;
        try { profile = (await api('/api/tv/profile', { method: 'POST', body: { id: p.id, pin } })).profile; break; } catch (err) { msg = err.message; }
      }
    }
    enter(profile);
  };
  sc.el.classList.toggle('manyfaces', tiles.length > PER_ROW);
  sc.el.append(h('div', { class: 'profiles' }, h('h1', { text: 'Who\'s watching?' }),
    h('div', { class: `faces${tiles.length > 2 * PER_ROW ? ' vs' : ''}`, 'data-group': 'faces' }, tiles))); // more than two rows: they scroll
  focus(tiles[0]);
}
const enter = (profile) => {
  S.profile = profile;
  sessionStorage.setItem('sbtv.profile', S.profile);
  boot();
};

/** Add profile: a name, what they can watch, and an admin's PIN when every admin has one. Then straight in as them,
 *  where the first-time questions (picture, color) come next. */
function addProfileScreen(sc) {
  const name = h('input', { class: 'f', id: 'tv-new', type: 'text', maxlength: '40', autocomplete: 'off', spellcheck: 'false' });
  const err = h('div', { class: 'err' });
  let busy = false;
  const go = async () => {
    if (busy) return;
    const who = name.value.trim();
    if (!who) { err.textContent = 'Type a name'; return; }
    err.textContent = '';
    busy = true;
    try {
      const i = await ask({ kicker: 'Add profile', title: 'What can they watch?', text: 'An admin can change this later on the web.',
        buttons: ['Anything', 'Teens: up to PG-13 and TV-14', 'Kids: up to PG and TV-PG', 'Little kids: G, TV-Y7 and TV-G'] });
      if (i < 0) return;
      let pin = '', msg = '', wants = S.me.addPin;
      for (;;) {
        if (wants) {
          pin = await pinPad('', msg, { kicker: 'Add profile', title: 'Admin PIN', note: 'Adding a profile needs an admin\'s 4-number PIN.' });
          if (pin == null) return;
        }
        try {
          const r = await api('/api/tv/profiles/add', { method: 'POST', body: { name: who, limit: ['', 'teens', 'kids', 'little'][i], pin } });
          enter(String(r.id));
          return;
        } catch (e) {
          // 403: a wrong PIN, or one is wanted since this page was drawn
          if (e.status !== 403 && e.status !== 429) throw e;
          msg = wants ? e.message : '';
          wants = S.me.addPin = true;
        }
      }
    } catch (e) { err.textContent = e.message; } finally { busy = false; }
  };
  name.addEventListener('done', go);
  sc.el.append(h('div', { class: 'signin' },
    h('h1', { text: 'Add profile' }),
    h('p', { class: 'note', text: 'They get their own Watchlist and their own place in what they\'re watching.' }),
    h('div', { class: 'field' }, h('label', { for: 'tv-new', text: 'Name' }), name),
    err, h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Next', onclick: go }), h('button', { class: 'btn f', type: 'button', text: 'Back', onclick: () => back() }))));
  focus(name);
}

/* ---------- The main screen: menu on the left, a section on the right ---------- */

const SECTIONS = [['home', 'home', 'Home'], ['search', 'search', 'Search'], ['list', 'list', 'Watchlist'], ['library', 'grid', 'Library']];

function mainScreen(sc, section) {
  const rail = h('nav', { class: 'rail', 'data-group': 'rail', 'aria-label': 'Menu' });
  const main = h('div', { class: 'main' });
  sc.el.append(main, rail);
  const items = [...SECTIONS, ...(S.me.music ? [['music', 'music', 'Music']] : []), ...(S.me.books ? [['books', 'book', 'Books']] : []), ...(S.me.photos || immichOn() ? [['photos', 'photo', 'Photos']] : []), ...(S.me.downloads ? [['downloads', 'download', 'Downloads']] : []), ['settings', 'gear', 'Settings']];
  if (items.length > 8) rail.classList.add('many'); // closer together, so Settings stays clear of the name
  rail.append(h('img', { class: 'mark', src: '../logo.svg', alt: '' }), h('div', { class: 'word' }, 'SIGNAL', h('span', { class: 'b', text: 'BOX' })));
  const btns = items.map(([id, ic, label]) => {
    const b = h('button', { class: 'ri f', type: 'button', 'data-id': id }, icon(ic), h('span', { text: label }));
    b.addEventListener('click', () => open(id, true));
    return b;
  });
  // Whose TV it is, in the bottom corner: their picture, and the name beside it while the menu is open.
  // On a shared TV it's the button that switches profiles (down past Settings)
  const name = (S.me.user && S.me.user.name) || '';
  const inWho = [name ? face(S.me.user, 'wav') : null, h('div', { class: 'wn' }, h('b', { text: name }), S.me.tv.shared ? h('small', { text: 'Switch profile' }) : null)];
  const who = S.me.tv.shared
    ? h('button', { class: 'who f', type: 'button', 'data-id': 'profiles', 'aria-label': `${name}: switch profile`, onclick: () => { bkStop(); S.profile = ''; sessionStorage.removeItem('sbtv.profile'); replace(profileScreen); } }, inWho)
    : h('div', { class: 'who' }, inWho);
  rail.append(...btns, who);
  let section$ = null;
  const open = (id, fromRail = false) => {
    if (section$ && section$.close) section$.close();
    btns.forEach((b) => b.classList.toggle('here', b.dataset.id === id));
    main.replaceChildren();
    section$ = { id };
    sc.section = section$;
    ({ home: homeSection, search: searchSection, list: listSection, library: librarySection, settings: settingsSection, downloads: downloadsSection, music: musicSection, books: booksSection, photos: photosSection })[id](main, section$);
    // From the menu: the highlight moves into the section as soon as it has something to land on
    section$.wantFocus = true;
    if (fromRail) { const first = section$.first ? section$.first() : focusables(main)[0]; if (first) { section$.wantFocus = false; focus(first); } }
  };
  const railOpen = () => rail.contains(current);
  const paintRail = () => rail.classList.toggle('open', railOpen());
  stage.addEventListener('focused', paintRail, true);
  sc.close = () => { stage.removeEventListener('focused', paintRail, true); if (section$ && section$.close) section$.close(); };
  sc.pause = () => { if (section$ && section$.pause) section$.pause(); };
  sc.key = (k) => !!(section$ && section$.key && section$.key(k));
  sc.resume = () => { if (section$ && section$.resume) section$.resume(); paintRail(); };
  sc.back = () => {
    if (railOpen()) {
      if (section$.id !== 'home') { open('home', true); return true; }
      return false; // Back on the menu at Home: leave the app
    }
    focus(btns.find((b) => b.dataset.id === section$.id) || btns[0]);
    return true;
  };
  sc.edge = (dir) => { if (dir === 'left' && !railOpen()) focus(btns.find((b) => b.dataset.id === section$.id)); };
  open(section, false);
  sc.ready = () => {
    if (current && !section$.wantFocus) return;
    if (current && !rail.contains(current)) return;
    const first = section$.first ? section$.first() : focusables(main)[0];
    if (first) { section$.wantFocus = false; focus(first); } else if (!current) focus(btns.find((b) => b.dataset.id === section$.id) || btns[0]);
  };
}

/* A poster card. `sub` is the grey line under the title. */
function card(x, { sub = '', badge = null, pct = 0, onclick, onfocus, onplay } = {}) {
  const img = x.poster ? h('img', { src: media(x.poster), alt: '', loading: 'lazy', decoding: 'async' }) : null;
  const fill = pct > 0 ? h('i', { style: `width:${Math.min(100, pct)}%` }) : null;
  if (fill && x.id != null) catchUp(fill, `${x.kind}:${x.id}`, Math.min(100, pct));
  if (img) fadeIn(img);
  const pic = h('div', { class: 'pic' }, img || h('div', { class: 'ph', text: x.title || '' }),
    badge ? h('div', { class: `badge c-${badge.color || 'cyan'}`, text: badge.text }) : null,
    fill ? h('div', { class: 'bar' }, fill) : null);
  if (img) img.addEventListener('error', () => img.replaceWith(h('div', { class: 'ph', text: x.title || '' })), { once: true });
  const el = h('button', { class: 'card f', type: 'button', onclick }, pic, h('div', { class: 't', text: x.title || '' }), h('div', { class: 'd', text: sub || (x.year ? String(x.year) : '') }));
  if (onfocus) el.addEventListener('focused', onfocus);
  if (onplay) el._play = onplay;
  return el;
}
function row(title, cards, cls = '') {
  if (!cards.length) return null;
  return h('section', { class: `row${cls ? ` ${cls}` : ''}` }, h('h2', { text: title }), h('div', { class: 'hs', 'data-group': title }, cards));
}
const STATE_COLOR = { ready: 'green', downloading: 'cyan', partial: 'amber', unpacking: 'violet', importing: 'violet', queued: 'cyan', waiting: 'amber', searching: 'amber', unreleased: 'muted', stuck: 'red', denied: 'red', missing: 'red', paused: 'muted' };

function openItem(x) {
  if (x.kind !== 'movie' && x.kind !== 'show') return;
  const p = current && current.matches('.card') ? posterOf(current.querySelector('.pic')) : null;
  show(detailsScreen, x.kind, x.id);
  growPoster(p);
}
function play(kind, id, opts = {}) { show(playerScreen, kind, id, opts); }

/** Watch together: who to ask, where to start, and then the player, which waits for them */
async function startTogether(kind, id, title, at) {
  let friends;
  try { friends = (await api('/api/tv/together')).friends; } catch (err) { toast('Couldn\'t open that', err.message, 'bad'); return; }
  const i = await ask({ kicker: 'Watch together', title: friends.length ? 'Who do you want to ask?' : `Watch ${title} together`,
    text: friends.length ? 'It shows up on their Home. You can ask more people in a moment.' : 'You get a code to give them. It plays for all of you at the same time.',
    buttons: [...friends.map((f) => f.name), friends.length ? 'Just show me a code' : 'Show me a code'] });
  if (i == null || i < 0) return;
  let pos = 0;
  if (at > 0) {
    const j = await ask({ kicker: 'Watch together', title: 'Where do you want to start?', buttons: [`From ${clock(at)}`, 'From the start'] });
    if (j == null || j < 0) return;
    pos = j === 0 ? at : 0;
  }
  try {
    const r = await api('/api/tv/together', { method: 'POST', body: { kind, id, pos, invite: friends[i] ? [friends[i].id] : [] } });
    if (r.failed.length) toast(r.failed[0], '', 'bad');
    play(kind, id, { together: r.code });
  } catch (err) { toast('Couldn\'t start that', err.message, 'bad'); }
}

/* ---------- Home ---------- */

const HOME_ROWS = ['continue', 'movies', 'shows', 'list', 'picked', 'listening', 'trending', 'music']; // servers from before people could choose don't send theirs

function homeSection(main, sec) {
  const bd = h('div', { class: 'backdrop' });
  const kicker = h('div', { class: 'kicker' }), title = h('h1'), facts = h('div', { class: 'facts' }), text = h('div', { class: 'text' });
  const rows = h('div', { class: 'rows' });
  const vs = h('div', { class: 'vs below' }, rows);
  main.append(bd, h('div', { class: 'shade' }), h('div', { class: 'hero' }, kicker, title, facts, text), vs);
  let lastSig = '', timer = 0, bdTimer = 0;
  // The remote's Play button on a Continue watching poster plays it without opening the page
  sec.key = (k) => { if (k === 'play' && current && current._play && main.contains(current)) { current._play(); return true; } return false; };
  const hero = (x, kick) => {
    kicker.textContent = kick; title.textContent = x.title || ''; facts.textContent = x.facts || ''; text.textContent = x.text || '';
    clearTimeout(bdTimer);
    bdTimer = setTimeout(() => {
      if (!x.fanart) { bd.classList.remove('show'); return; }
      const url = media(x.fanart);
      const im = new Image();
      im.onload = () => { bd.style.backgroundImage = `url("${url}")`; bd.classList.add('show'); };
      im.src = url;
    }, 250);
  };
  const paint = (d) => {
    const was = current && rows.contains(current) ? { row: current.closest('.row') && current.closest('.row').querySelector('h2').textContent, n: [...rows.children].indexOf(current.closest('.row')), i: [...current.parentNode.children].indexOf(current) } : null;
    const made = {}; // by the row's id, then shown in this person's order
    // Someone's waiting: first thing on the page
    const waiting = row('Watch together', (d.together || []).map((x) => card(x, {
      sub: x.people.length ? `With ${x.who}` : `${x.who} asked you`,
      onclick: () => play(x.kind, x.id, { together: x.code }),
      onfocus: () => hero({ title: x.title, facts: x.detail, fanart: x.fanart, text: 'Play it at the same time, each on your own screen. When one of you pauses, it pauses for everyone.' }, x.joined ? 'Watch together' : `${x.who} wants to watch with you`),
    })));
    made.continue = row('Continue watching', (d.continue || []).map((x) => card(x, {
      sub: x.detail, pct: x.pct,
      // OK opens the movie or episode's page (like Plex); Play/Pause on the remote plays it straight away
      onclick: () => show(detailsScreen, x.kind, x.id),
      onplay: () => play(x.kind, x.id),
      onfocus: () => hero({ title: x.title, facts: x.up ? `Up next · ${x.detail}` : x.detail, fanart: x.fanart, text: x.overview }, x.up ? 'Up next' : 'Continue watching'),
    })));
    for (const [id, t] of [['movies', 'Recently added movies'], ['shows', 'Recently added shows']]) {
      made[id] = row(t, (d[id] || []).map((x) => card(x, {
        onclick: () => openItem(x),
        onfocus: () => hero({ title: x.title, facts: x.year ? String(x.year) : '', fanart: x.fanart, text: x.overview }, t),
      })));
    }
    made.list = row('Watchlist', (d.myList || []).map((x) => card(x, {
      sub: x.label, badge: { text: x.label, color: STATE_COLOR[x.state] || 'cyan' }, pct: x.state === 'downloading' ? x.pct : 0,
      onclick: () => { if (x.state === 'ready' || x.state === 'partial') listOpen(x); },
      onfocus: () => hero({ title: x.title, facts: x.label, text: x.why }, x.from ? `On your ${x.from}` : 'On your Watchlist'),
    })));
    // From their star ratings (nothing until they've liked something)
    made.picked = row('Picked for you', (d.picked || []).map((x) => card(x, {
      sub: [x.year, x.kind === 'show' ? 'Show' : 'Movie'].filter(Boolean).join(' · '),
      onclick: () => openItem(x),
      onfocus: () => hero({ title: x.title, facts: x.why || (x.year ? String(x.year) : ''), fanart: x.fanart, text: x.overview }, 'Picked for you'),
    })));
    // Audiobooks you've started, here or on the web: OK opens the book on Resume
    made.listening = row('Continue listening', (d.listening || []).map((b) => bookCard(b, () => hero({ title: b.title, facts: [b.author, b.left ? `${mins(Math.max(1, Math.round(b.left / 60)))} left` : ''].filter(Boolean).join(' · ') }, 'Continue listening'))), 'sq');
    // Popular right now, in the library or not: what you have opens its page, the rest can go on your Watchlist
    made.trending = row('Trending', (d.trending || []).map((x) => {
      const what = [x.year, x.type === 'movie' ? 'Movie' : 'Show'].filter(Boolean).join(' · ');
      return card(x, {
        sub: what,
        badge: x.hasFile ? { text: 'Watch', color: 'green' } : x.libraryId ? { text: 'Tracked', color: 'amber' } : x.listed ? { text: 'On Watchlist', color: 'amber' } : null,
        onclick: () => (x.libraryId ? show(detailsScreen, x.type, x.libraryId) : show(titleScreen, x.type, x.extId)),
        onfocus: () => hero({ title: x.title, facts: [what, x.rating].filter(Boolean).join(' · '), fanart: x.fanart, text: x.overview }, 'Trending'),
      });
    }));
    // Newest albums too (like Plex's Recently added in Music): OK opens the album
    made.music = row('Recently added music', (d.music || []).map((a) => card({ title: a.title, poster: a.cover }, {
      sub: [a.artist, a.year].filter(Boolean).join(' · '),
      onclick: () => show(albumScreen, a.id),
      onfocus: () => hero({ title: a.title, facts: [a.artist, a.year].filter(Boolean).join(' · ') }, 'New music'),
    })), 'sq');
    // The usual order: Continue watching, what's new, then the Watchlist (Tanner). Each person can change it (src/homerows.js)
    rows.replaceChildren(...[waiting, ...(d.rows || HOME_ROWS).map((id) => made[id])].filter(Boolean));
    if (!rows.children.length) {
      rows.append(h('p', { class: 'empty', text: (d.rows || HOME_ROWS).length < HOME_ROWS.length
        ? 'There\'s nothing in the rows you picked right now. You can turn on more under Settings > Home rows.'
        : 'Nothing here yet. Connect Radarr and Sonarr in SignalBox on the web, then come back.' }));
    }
    // Keep the highlight where it was when only the numbers changed
    if (was) {
      const r = [...rows.querySelectorAll('.row')].find((x) => x.querySelector('h2').textContent === was.row);
      const cards = r ? r.querySelectorAll('.card') : [];
      focus(cards[Math.min(was.i, cards.length - 1)] || focusables(rows)[0], { scroll: !r || [...rows.children].indexOf(r) !== was.n });
    }
    alerts(d.alerts);
  };
  const load = async () => {
    try {
      const d = await api('/api/tv/home');
      const sig = JSON.stringify(d);
      if (sig !== lastSig) { lastSig = sig; paint(d); }
      if (screens.length && screens[screens.length - 1].ready) screens[screens.length - 1].ready();
    } catch (err) {
      if (!lastSig) rows.replaceChildren(h('p', { class: 'empty', text: err.message }));
    }
    hideSplash();
    clearTimeout(timer);
    timer = setTimeout(load, 60000);
  };
  sec.first = () => focusables(rows)[0];
  sec.close = () => { clearTimeout(timer); clearTimeout(bdTimer); };
  sec.pause = () => clearTimeout(timer);
  sec.resume = () => load();
  load();
}

/** Things that need an admin, on their own TV: a toast, once for each new set */
function alerts(list) {
  if (!Array.isArray(list)) return;
  const key = list.map((a) => a.key).join('|');
  if (key === (sessionStorage.getItem('sbtv.alerts') || '')) return;
  sessionStorage.setItem('sbtv.alerts', key);
  if (!list.length) return;
  const more = list.length > 1 ? ` (+${list.length - 1} more)` : '';
  toast(`${list[0].title}${more}`, list[0].detail || '', String(list[0].key).startsWith('down:') ? 'bad' : 'warn');
}

function listOpen(x) {
  if (x.libraryId && (x.type === 'movie' || x.type === 'show')) { show(detailsScreen, x.type, x.libraryId); return; }
  // Not here yet: its page says what's happening, and has the trailer while you wait
  if (x.extId && (x.type === 'movie' || x.type === 'show')) show(titleScreen, x.type, x.extId);
}

/* ---------- Trailers ---------- */

const YT_ID = /^[\w-]{6,20}$/;

/** A YouTube trailer, full screen. Play/Pause and OK pause it; Back leaves. */
function youtubeScreen(sc, yt) {
  if (!YT_ID.test(yt || '')) { setTimeout(back, 0); return; }
  soundOff(); // the trailer has sound; music or a book would play over it
  const f = h('iframe', { class: 'yt', tabindex: '-1', title: 'Trailer', allow: 'autoplay; encrypted-media; fullscreen', referrerpolicy: 'strict-origin-when-cross-origin',
    src: `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&iv_load_policy=3&origin=${encodeURIComponent(location.origin)}` });
  let paused = false;
  const hint = h('div', { class: 'yt-hint', text: 'Play/Pause to pause · Back to leave' });
  sc.el.append(h('div', { class: 'ytv' }, f, hint));
  setTimeout(() => hint.classList.add('gone'), 4000);
  const cmd = (func) => { try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*'); } catch { /* not loaded yet */ } };
  sc.key = (k) => {
    if (k === 'play' || k === 'ok') { paused = !paused; cmd(paused ? 'pauseVideo' : 'playVideo'); return true; }
    return k === 'up' || k === 'down' || k === 'left' || k === 'right';
  };
  // Keep the remote's keys here, not in YouTube's player
  f.addEventListener('load', () => { if (document.activeElement === f) f.blur(); });
}

/** After a few seconds on a movie's page (not a show's), its trailer plays muted behind the artwork (a trailer file first, then YouTube).
 *  Off under Settings → Playback. Gone when the player opens or the page closes. */
function startPreview(sc, bd, local, yt) {
  if ((S.me.play && S.me.play.previews === false) || bd.querySelector('.pvw') || (!local && !YT_ID.test(yt || ''))) return;
  clearTimeout(sc.pvTimer);
  sc.pvTimer = setTimeout(() => {
    if (!bd.isConnected || sc.el.hidden || bd.querySelector('.pvw')) return;
    if (BK.book && !BK.el.paused) return; // some TVs can only play one thing: the book goes on
    const tube = () => {
      if (!YT_ID.test(yt || '')) return;
      const f = h('iframe', { class: 'pvw yt', tabindex: '-1', title: '', allow: 'autoplay; encrypted-media', referrerpolicy: 'strict-origin-when-cross-origin',
        src: `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&mute=1&controls=0&loop=1&playlist=${yt}&playsinline=1&rel=0&disablekb=1&iv_load_policy=3` });
      f.addEventListener('load', () => setTimeout(() => { f.classList.add('in'); playing(bd, true); }, 1800));
      bd.append(f);
    };
    if (!local) { tube(); return; }
    const v = h('video', { class: 'pvw', autoplay: true, loop: true, playsinline: true, tabindex: '-1', src: media(`/api/stream/extra/${local.id}`) });
    v.muted = true;
    v.addEventListener('playing', () => { v.classList.add('in'); playing(bd, true); }, { once: true });
    v.addEventListener('error', () => { v.remove(); tube(); }, { once: true });
    bd.append(v);
  }, 4000);
}
/* A show's theme, quietly, once, when its page opens. It goes on into its episodes' pages and stops anywhere else.
   Some TVs can only play one sound, so it never starts while there's music or a book, not even paused. */
const TH = { el: null, id: null, sc: null };
function themePlay(sc, id) {
  if (S.me.play && S.me.play.themeMusic === false) return;
  if (TH.el && TH.id === id) { TH.sc = sc; return; } // back on this show from one of its episodes
  api(`/api/tv/show/${id}/theme`).then(({ url }) => {
    if (!url || sc !== screens[screens.length - 1] || document.hidden || muCur() || BK.book) return;
    themeStop();
    Object.assign(TH, { el: new Audio(media(url)), id, sc });
    TH.el.addEventListener('ended', themeStop);
    TH.el.play().catch(() => {});
  }).catch(() => {}); // a server from before themes
}
function themeStop() {
  const { el } = TH;
  if (!el) return;
  TH.el = TH.id = TH.sc = null;
  el.pause();
  el.removeAttribute('src');
  el.load();
}
/** Another page came up: does the theme go on there? */
function themeFollow() {
  const top = screens[screens.length - 1];
  if (TH.el && top !== TH.sc && !(screens.includes(TH.sc) && top.episode)) themeStop();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) themeStop(); });

/** The picture stays up while its trailer plays. The page is marked too, so the menu over it stops blurring (tv.css). */
function playing(bd, on) {
  bd.classList.toggle('pv-in', on);
  if (bd.parentElement) bd.parentElement.classList.toggle('pv-on', on);
}
function stopPreview(sc, bd) {
  clearTimeout(sc.pvTimer);
  bd.querySelectorAll('.pvw').forEach((x) => { if (x.tagName === 'VIDEO') { x.pause(); x.removeAttribute('src'); x.load(); } x.remove(); });
  playing(bd, false);
}

/* ---------- Search ---------- */

function searchSection(main, sec) {
  const input = h('input', { class: 'f', type: 'search', placeholder: S.me.music && S.me.books ? 'A movie, show, album or audiobook' : S.me.music ? 'A movie, show, artist or album' : S.me.books ? 'A movie, show or audiobook' : 'A movie or show', id: 'tv-search', autocomplete: 'off', spellcheck: 'false', 'data-top': '' });
  const out = h('div', { class: 'rows' });
  const note = h('p', { class: 'empty', text: 'Type a title. Things you don\'t have yet can go on your Watchlist.' });
  main.append(h('div', { class: 'vs' },
    h('div', { class: 'head' }, h('h1', { text: 'Search' })),
    h('div', { class: 'field', style: 'margin:0 64px 40px;width:1100px' }, input), note, out));
  let timer = 0, n = 0;
  const run = async () => {
    const term = input.value.trim();
    const mine = ++n;
    if (term.length < 2) { out.replaceChildren(); note.hidden = false; return; }
    note.hidden = true;
    try {
      const d = await api(`/api/tv/search?term=${encodeURIComponent(term)}`);
      if (mine !== n) return;
      const have = [], add = [];
      for (const x of d.results || []) {
        const kind = x.type === 'movie' ? 'movie' : 'show';
        const c = card({ ...x, kind }, {
          sub: [x.year, x.libraryId ? (x.hasFile === false ? 'In the library' : 'In your library') : ''].filter(Boolean).join(' · '),
          onclick: () => (x.libraryId ? show(detailsScreen, kind, x.libraryId) : show(titleScreen, kind, x.extId)),
        });
        (x.libraryId ? have : add).push(c);
      }
      const albums = ((d.music && d.music.albums) || []).map(albumCard);
      const artists = ((d.music && d.music.artists) || []).map(artistCard);
      const found = (d.books || []).map((b) => bookCard(b));
      const cats = (d.categories || []).map(categoryCard);
      out.replaceChildren(...[row('Categories', cats), row('In your library', have), row('Artists', artists, 'sq'), row('Albums', albums, 'sq'), row('Audiobooks', found, 'sq'), row('Add to your Watchlist', add)].filter(Boolean));
      if (!cats.length && !have.length && !add.length && !albums.length && !artists.length && !found.length) out.append(h('p', { class: 'empty', text: `Nothing called “${term}”.` }));
    } catch (err) { out.replaceChildren(h('p', { class: 'empty', text: err.message })); }
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 600); });
  input.addEventListener('done', () => { clearTimeout(timer); run(); const f = focusables(out)[0]; if (f) focus(f); });
  sec.first = () => input;
  sec.close = () => clearTimeout(timer);
}

/** A face in the Cast row; OK opens everything else they're in */
function personTile(c) {
  return h('div', { class: 'person f', tabindex: '-1', 'data-key': c.id ? `person-${c.id}` : null, onclick: c.id ? () => show(personScreen, c.id) : null },
    h('div', { class: 'face' }, c.photo ? h('img', { src: media(c.photo), alt: '', loading: 'lazy' }) : (c.name || '?').slice(0, 1)),
    h('div', { class: 't', text: c.name }), h('div', { class: 'd', text: c.role || '' }));
}

/** Someone from the cast: who they are, what they're in that you have, then the movies and shows you don't */
function personScreen(sc, id) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen who-page' }, vs));
  const load = async () => {
    let p;
    try { p = await api(`/api/tv/person/${id}`); } catch (err) {
      if (!sc.el.isConnected) return;
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: load }))));
      if (!sc.el.hidden) focus(focusables()[0]);
      return;
    }
    if (!sc.el.isConnected) return;
    const tile = (x) => card(x, {
      sub: [x.year, x.role].filter(Boolean).join(' · '),
      badge: x.hasFile ? null : x.libraryId ? { text: 'Tracked', color: 'amber' } : x.listed ? { text: 'On Watchlist', color: 'amber' } : null,
      onclick: () => (x.libraryId ? show(detailsScreen, x.type, x.libraryId) : show(titleScreen, x.type, x.extId)),
    });
    const rows = [row('In your library', p.library.map(tile)), row('Movies', p.movies.map(tile)), row('Shows', p.shows.map(tile))].filter(Boolean);
    if (rows[0]) rows[0].querySelector('.hs').dataset.top = ''; // the top row keeps the name and photo in view
    vs.replaceChildren(h('div', { class: 'who' },
      h('div', { class: 'face' }, p.photo ? h('img', { src: media(p.photo), alt: '' }) : (p.name || '?').slice(0, 1)),
      h('div', {}, h('h1', { text: p.name }), h('div', { class: 'facts', text: p.facts.join(' · ') }), p.bio || p.note ? h('div', { class: 'text', text: p.note || p.bio }) : null)),
    ...rows);
    if (!rows.length) vs.append(h('p', { class: 'empty', text: 'Nothing else found for them.' }));
    if (!sc.el.hidden) focus(focusables(vs)[0]);
  };
  load();
}

/** Settings → Your year: hours, top shows and top movies of whoever is watching */
function yearScreen(sc) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen year-page' }, vs));
  const time = (sec) => (sec < 36000 ? mins(Math.round(sec / 60)) : `${Math.round(sec / 3600)} h`);
  const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  let turn = 0;
  const load = async (year = '', tries = 0, mine = ++turn) => {
    let d;
    try { d = await api(`/api/tv/year${year ? `?year=${year}` : ''}`); } catch (err) {
      if (!sc.el.isConnected || mine !== turn || tries) return;
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: () => load(year) }))));
      if (!sc.el.hidden) focus(focusables()[0]);
      return;
    }
    if (!sc.el.isConnected || mine !== turn) return;
    // A long history in Plex or Jellyfin takes a while to read: ask again until it's all there
    if (d.pending && tries < 60) load(String(d.year), tries + 1, mine);
    if (d.pending && tries) return;
    const tile = (x) => card(x, {
      sub: [x.kind === 'show' ? (x.count ? some(x.count, 'episode') : '') : x.count > 1 ? `${x.count} times` : x.count ? '' : 'Not finished', time(x.sec)].filter(Boolean).join(' · '),
      onclick: () => (x.id ? show(detailsScreen, x.kind, x.id) : toast(x.title, 'It isn\'t in the library anymore')),
    });
    const small = d.sec < 3600;
    const n = small ? Math.round(d.sec / 60) : d.sec < 36000 ? d.hours : Math.round(d.sec / 3600);
    const added = [d.added.movies ? some(d.added.movies, 'movie') : '', d.added.shows ? some(d.added.shows, 'show') : ''].filter(Boolean).join(' and ');
    const more = [added ? `Added to the library: ${added}` : '', d.day ? `Biggest day: ${d.day.date}, ${time(d.day.sec)}` : '', d.streak ? `Longest streak: ${d.streak} days in a row` : '', d.screen ? `Mostly on: ${d.screen}` : ''].filter(Boolean).join('  ·  ');
    const rows = [row('Top shows', d.topShows.map(tile)), row('Top movies', d.topMovies.map(tile))].filter(Boolean);
    const years = d.years.length > 1 ? h('div', { class: 'themes', 'data-group': 'years' }, d.years.map((y) => h('button', { class: `btn f${y === d.year ? ' sel' : ''}`, type: 'button', 'data-top': '', text: String(y), onclick: () => load(y) }))) : null;
    if (rows[0]) rows[0].querySelector('.hs').dataset.top = ''; // the numbers stay in view with the top row
    vs.replaceChildren(h('div', { class: 'yr' },
      h('div', { class: 'lbl', text: 'Year in review' }),
      h('h1', { text: `Your ${d.year}${d.final ? '' : ' so far'}` }),
      d.plays ? h('div', { class: 'yr-big' }, h('b', { text: n.toLocaleString() }), h('span', { text: `${small ? 'minute' : 'hour'}${n === 1 ? '' : 's'} watched` })) : null,
      d.plays ? h('div', { class: 'facts', text: [`${some(d.movies, 'movie')} finished`, `${some(d.episodes, 'episode')} finished`, some(d.shows, 'show')].join('  ·  ') })
        : h('div', { class: 'facts', text: d.final ? `Nothing counted in ${d.year}.` : 'Nothing here yet. Play a movie or an episode and it\'ll show up here.' }),
      more ? h('div', { class: 'facts', text: more }) : null,
      d.pending || d.note ? h('div', { class: 'facts', text: d.pending ? 'Still reading your history from Plex and Jellyfin…' : d.note }) : null, years), ...rows);
    if (!rows.length && !years) vs.querySelector('.yr').append(h('div', { class: 'actions' }, h('button', { class: 'btn f', type: 'button', text: 'Back', onclick: back })));
    if (!sc.el.hidden) focus((year && !tries && vs.querySelector('.btn.sel')) || (rows[0] && rows[0].querySelector('.f')) || focusables(vs)[0]);
  };
  load();
}

/** A movie or show that isn't in the library: the same page as one that is, with Add to Watchlist where Play would be */
function titleScreen(sc, kind, extId) {
  const bd = h('div', { class: 'backdrop' });
  const vs = h('div', { class: 'vs' });
  sc.el.append(h('div', { class: 'screen details' }, bd, h('div', { class: 'shade' }), vs));
  vs.append(h('div', { class: 'boot' }, rolling()));
  let info = null;
  let yt = null;
  const load = async () => {
    try {
      info = await api(`/api/tv/title/${kind}/${extId}`);
    } catch (err) {
      if (!sc.el.isConnected) return;
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: load }))));
      focus(focusables()[0]);
      return;
    }
    if (!sc.el.isConnected || sc.el.hidden) return;
    // It's in the library by now: that page has everything
    if (info.libraryId) { replace(detailsScreen, kind, info.libraryId); return; }
    if (info.fanart) { const u = media(info.fanart); const im = new Image(); im.onload = () => { bd.style.backgroundImage = `url("${u}")`; bd.classList.add('show'); }; im.src = u; }
    paint();
    if (yt) return;
    const q = info.tmdbId ? `?tmdb=${info.tmdbId}` : '';
    yt = info.trailer || await api(`/api/tv/trailer/${kind}/${info.extId}${q}`).then((d) => d.youtube, () => null);
    if (yt && sc.el.isConnected) { trailerButton(); if (kind === 'movie') startPreview(sc, bd, null, yt); }
  };
  const trailerButton = () => {
    const a = vs.querySelector('.actions');
    if (a && YT_ID.test(yt || '') && !a.querySelector('[data-key="trailer"]')) a.append(ibtn('movie', 'Trailer', { 'data-key': 'trailer', onclick: () => show(youtubeScreen, yt) }));
  };
  const addIt = async () => {
    try {
      const r = await api('/api/tv/list', { method: 'POST', body: { type: kind, extId: info.extId } });
      toast('Added to your Watchlist', r && r.request && r.request.status === 'pending' ? 'Waiting for the admin\'s OK' : 'It\'s on its way. Follow it on your Watchlist.');
      await load();
    } catch (err) { toast('Couldn\'t add it', err.message, 'bad'); }
  };
  // Added without searching, so the admin picks the release themselves
  const addAndPick = async () => {
    try {
      const r = await api('/api/tv/list/pick', { method: 'POST', body: { type: kind, extId: info.extId } });
      show(releasesScreen, r.kind, r.id);
    } catch (err) { toast('Couldn\'t add it', err.message, 'bad'); }
  };
  const paint = () => {
    const key = current && vs.contains(current) ? current.dataset.key : null;
    const facts = [info.year, kind === 'movie' ? (info.runtime ? mins(info.runtime) : '') : (info.seasons ? `${info.seasons} season${info.seasons === 1 ? '' : 's'}` : ''), info.network, info.rating, ...(info.genres || [])].filter(Boolean).join(' · ');
    const actions = h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' },
      info.listed ? ibtn('checked', 'On your Watchlist', { class: 'seen', 'data-key': 'add', onclick: () => toast(info.progress ? info.progress.label : 'On your Watchlist', info.progress ? info.progress.why : '') })
        : ibtn('plus', 'Add to Watchlist', { class: 'primary', 'data-key': 'add', onclick: addIt }),
      S.me.releases ? ibtn('search', info.listed ? 'Pick a release' : 'Add and pick a release', { 'data-key': 'releases', onclick: addAndPick }) : null);
    const parts = [h('div', { class: 'hero' },
      h('div', { class: 'kicker', text: kind === 'movie' ? 'Movie' : 'Show' }), h('h1', { text: info.title }), h('div', { class: 'facts', text: facts }),
      info.overview ? h('div', { class: 'text', text: info.overview }) : null,
      h('div', { class: 'chips' }, h('span', { class: 'chip', text: info.progress ? info.progress.label : 'Not in your library' })), actions)];
    if (info.cast.length) {
      parts.push(h('section', { class: 'row section' }, h('h2', { text: 'Cast' }), h('div', { class: 'hs', 'data-group': 'cast' },
        info.cast.map(personTile))));
    }
    const like = row('Like this, in your library', info.similar.map((x) => card(x, { onclick: () => show(detailsScreen, x.kind, x.id) })));
    if (like) { like.classList.add('section'); parts.push(like); }
    vs.replaceChildren(...parts);
    trailerButton();
    focus((key && vs.querySelector(`[data-key="${key}"]`)) || focusables(vs)[0]);
  };
  sc.resume = () => load();
  sc.pause = () => stopPreview(sc, bd);
  sc.close = () => stopPreview(sc, bd);
  load();
}

/* ---------- Watchlist ---------- */

function listSection(main, sec) {
  const grid = h('div', { class: 'grid', 'data-group': 'list' });
  const count = h('span', { class: 'count' });
  main.append(h('div', { class: 'vs' }, h('div', { class: 'head' }, h('h1', { text: 'Watchlist' }), count), grid));
  const subOf = (x) => (x.progress.speed && (x.progress.state === 'downloading' || x.progress.state === 'partial') ? x.progress.speed : '') || x.from || (x.type === 'movie' ? 'Movie' : 'Show');
  const pctOf = (x) => (x.progress.state === 'downloading' ? x.progress.pct : x.progress.state === 'partial' && x.progress.downloadPct != null ? x.progress.downloadPct : 0);
  let ids = '';
  async function load(first) {
    let d;
    try { d = await api('/api/tv/list'); } catch (err) { if (first) grid.replaceWith(h('p', { class: 'empty', text: err.message })); return; }
    const items = d.items || [];
    const now = items.map((x) => x.id).join(',');
    if (!first && now === ids) {
      // Same titles: change the numbers in place so the highlight stays put
      grid.querySelectorAll('.card').forEach((c, i) => {
        const x = items[i];
        c._item = x;
        const b = c.querySelector('.badge');
        if (b) { b.textContent = x.progress.label; b.className = `badge c-${STATE_COLOR[x.progress.state] || 'cyan'}`; }
        c.querySelector('.d').textContent = subOf(x);
        const pct = pctOf(x);
        let bar = c.querySelector('.bar');
        if (pct > 0 && !bar) { bar = h('div', { class: 'bar' }, h('i')); c.querySelector('.pic').append(bar); }
        if (bar) { if (pct > 0) bar.firstChild.style.width = `${Math.min(100, pct)}%`; else bar.remove(); }
      });
      return;
    }
    const had = current && grid.contains(current) ? [...grid.children].indexOf(current) : -1;
    ids = now;
    count.textContent = `${items.length} ${items.length === 1 ? 'title' : 'titles'}`;
    grid.replaceChildren(...items.map((x) => card(x, {
      sub: subOf(x),
      badge: { text: x.progress.label, color: STATE_COLOR[x.progress.state] || 'cyan' },
      pct: pctOf(x),
      onclick: () => listOpen(x),
    })));
    // Admins on their own TV: the remote's menu key on a title opens Find releases
    grid.querySelectorAll('.card').forEach((c, i) => { c._item = items[i]; });
    if (had >= 0 && grid.children.length) focus(grid.children[Math.min(had, grid.children.length - 1)]);
    if (first) {
      if (!items.length) grid.append(h('p', { class: 'empty', style: 'grid-column:1/-1', text: 'Your Watchlist is empty. Use Search to add something.' }));
      if (screens[screens.length - 1].ready) screens[screens.length - 1].ready();
    }
  }
  load(true);
  // Live numbers while this section is on screen
  const tick = setInterval(() => { if (!document.contains(grid)) clearInterval(tick); else if (!document.hidden) load(false); }, 3000);
  sec.first = () => focusables(grid)[0];
  if (S.me.releases) {
    main.querySelector('.head').append(h('span', { class: 'count', text: 'Menu key on a title: find releases' }));
    sec.key = (k) => {
      if (k !== 'menu' || !current || !current._item) return false;
      const x = current._item;
      if (x.libraryId) show(releasesScreen, x.type, x.libraryId);
      else if (x.extId) {
        toast(`Adding ${x.title}`, 'Then you can pick a release.');
        api('/api/tv/list/pick', { method: 'POST', body: { type: x.type, extId: x.extId } })
          .then((r) => show(releasesScreen, r.kind, r.id)).catch((err) => toast('Couldn\'t add it', err.message, 'bad'));
      }
      return true;
    };
  }
}

/* ---------- Downloads (an admin's own TV; the server checks that too) ---------- */

const dlSize = (b) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let n = Number(b) || 0; while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; } return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`; };
const dlRate = (bps) => `${dlSize(bps)}/s`;
function dlTime(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86400)} d ${Math.round((s % 86400) / 3600)} h`;
}

function downloadsSection(main, sec) {
  const speed = h('div', { class: 'dl-speed' }), sum = h('div', { class: 'dl-sum' });
  const toggle = h('button', { class: 'btn f', type: 'button', 'data-top': '', hidden: true, onclick: () => setPaused(!paused) });
  const list = h('div', { class: 'eps dl-list', 'data-group': 'downloads' });
  const empty = h('p', { class: 'empty', hidden: true });
  main.append(h('div', { class: 'vs' },
    h('div', { class: 'head' }, h('h1', { text: 'Downloads' }), h('span', { class: 'count', text: 'Updates live' })),
    h('div', { class: 'dl-top' }, h('div', {}, speed, sum), toggle),
    empty, list,
    h('p', { class: 'dl-hint', text: 'OK on a download to pause or remove it. Play/Pause on the remote pauses or resumes everything' })));
  let paused = false, busy = false, timer = 0, ok = false, asking = false;

  const rowEl = (x, after) => {
    const bits = [];
    if (!after && x.state === 'downloading') {
      if (x.speedBps > 0) bits.push(dlRate(x.speedBps));
      if (x.secondsLeft != null) bits.push(`${dlTime(x.secondsLeft)} left`);
      if (x.leftBytes > 0) bits.push(`${dlSize(x.leftBytes)} to go`);
    }
    const why = after ? (x.why || '') : bits.join('  ·  ');
    return h('button', { class: 'ep dl f', type: 'button', 'data-rid': after ? `after:${x.title}` : x.id, onclick: after || !(x.can || []).length ? null : () => manage(x) },
      h('div', { class: 'dl-body' },
        h('div', { class: 'dl-line' }, h('h3', { text: x.title }), h('span', { class: `dl-label c-${STATE_COLOR[x.state] || 'cyan'}`, text: x.label })),
        h('div', { class: 'dl-bar' }, h('i', { class: `bg-${STATE_COLOR[x.state] || 'cyan'}`, style: `width:${Math.max(0, Math.min(100, x.pct || 0))}%` })),
        why ? h('div', { class: 'meta', text: why }) : null));
  };

  const paint = (d) => {
    ok = true;
    if (!d.configured) {
      toggle.hidden = true; speed.textContent = ''; sum.textContent = '';
      empty.hidden = false; empty.textContent = 'No download client is connected yet. Connect SABnzbd, qBittorrent or another one in Settings → Services on the web.';
      list.replaceChildren();
      return;
    }
    paused = !!d.paused;
    toggle.hidden = false;
    toggle.replaceChildren(icon(paused ? 'play' : 'pause'), h('span', { text: paused ? 'Resume all' : 'Pause all' }));
    speed.textContent = paused ? 'Paused' : dlRate(d.speedBps);
    speed.className = `dl-speed ${paused ? 'c-amber' : 'c-cyan'}`;
    const parts = [];
    if (d.items.length) parts.push(`${d.items.length} in the queue`);
    if (d.secondsLeft != null && !paused) parts.push(`${dlTime(d.secondsLeft)} left`);
    if (d.leftBytes > 0) parts.push(`${dlSize(d.leftBytes)} to go`);
    if (d.freeBytes != null) parts.push(`${dlSize(d.freeBytes)} free`);
    if (d.clients.length) parts.push(d.clients.length > 3 ? `${d.clients.length} clients` : d.clients.map((c) => c.name).join(', '));
    sum.textContent = parts.join('  ·  ');
    // Keep the highlight on the same download when the list is redrawn
    const was = current && list.contains(current) ? current.dataset.rid : null;
    const at = was ? [...list.children].indexOf(current) : 0;
    const rows = [...d.items.map((x) => rowEl(x, false)), ...d.after.map((x) => rowEl(x, true))];
    list.replaceChildren(...rows);
    empty.hidden = rows.length > 0;
    empty.textContent = rows.length ? '' : 'Nothing is downloading right now.';
    if (was) { const again = rows.find((r) => r.dataset.rid === was); focus(again || rows[Math.min(at, rows.length - 1)] || toggle, { scroll: false }); }
    const top = screens[screens.length - 1];
    if (top && top.ready) top.ready();
  };

  /** What to do with one download: pause, move up, remove. Removing asks once more. */
  async function manage(x) {
    asking = true;
    const opts = [['pause', 'Pause'], ['resume', 'Resume'], ['top', 'Move to the top'], ['remove', 'Remove'], ['replace', 'Remove and find another']].filter(([k]) => x.can.includes(k));
    const i = await ask({ kicker: 'Download', title: x.title, buttons: [...opts.map(([, label]) => label), 'Cancel'] });
    let act = i >= 0 && opts[i] ? opts[i][0] : null;
    if (act === 'remove' || act === 'replace') {
      const text = act === 'replace' ? `${x.by} blocks this release and looks for a different one.` : x.client === 'rtorrent' ? 'What\'s already downloaded stays on the disk.' : `What's already downloaded is deleted too.${x.by ? ` ${x.by} may download it again later, because it's still wanted there.` : ''}`;
      if (await ask({ kicker: 'Remove this download?', title: x.title, text, buttons: ['Remove', 'Keep it'], danger: 0 }) !== 0) act = null;
    }
    asking = false;
    if (!act || busy) return;
    busy = true;
    try {
      const d = await api('/api/tv/downloads/item', { method: 'POST', body: { id: x.id, act } });
      toast(d.message, x.title);
      if (!sec.closed) paint(d);
    } catch (err) { toast('Couldn\'t do that', err.message, 'bad'); }
    busy = false;
  }

  const load = async () => {
    clearTimeout(timer);
    // Not while a question is up: it would lose its place in the list
    try { const d = await api('/api/tv/downloads'); if (!asking) paint(d); } catch (err) {
      if (!ok) { empty.hidden = false; empty.textContent = err.message; }
    }
    if (!sec.closed) timer = setTimeout(load, 4000);
  };
  async function setPaused(want) {
    if (busy || toggle.hidden) return;
    busy = true;
    try {
      const d = await api(`/api/tv/downloads/${want ? 'pause' : 'resume'}`, { method: 'POST', body: {} });
      toast(d.paused ? 'Downloads paused' : 'Downloads resumed', d.paused ? 'Press Play/Pause again to resume' : '');
      paint(d);
    } catch (err) { toast('Couldn\'t do that', err.message, 'bad'); }
    busy = false;
  }
  sec.first = () => (list.firstChild || (toggle.hidden ? null : toggle));
  sec.key = (k) => { if (k === 'play') { setPaused(!paused); return true; } return false; };
  sec.close = () => { sec.closed = true; clearTimeout(timer); };
  sec.pause = () => clearTimeout(timer);
  sec.resume = () => { if (!sec.closed) load(); };
  load();
}

/* ---------- Library ---------- */

/** Everything with files. With `cat` (a category), only what's in it, and no tabs for the rest. */
function librarySection(main, sec, cat = null) {
  const split = !cat || (cat.movies > 0 && cat.shows > 0);
  const tabs = [['all', 'All', 'grid'], ['movies', 'Movies', 'movie'], ['shows', 'Shows', 'show'], ['categories', 'Categories', 'tag'], ['collections', 'Collections', 'stack'], ['playlists', 'Playlists', 'playlist']].slice(0, cat ? (split ? 3 : 0) : 6).map(([id, label, ic]) => h('button', { class: 'btn f', type: 'button', 'data-tab': id, 'data-top': '', onclick: () => load(id) }, icon(ic), label));
  const grid = h('div', { class: 'grid', 'data-group': 'library' });
  const count = h('span', { class: 'count' });
  const vs = h('div', { class: 'vs' }, h('div', { class: 'head libhead' }, h('div', { class: 'name' }, h('h1', { text: cat ? cat.title : 'Library' }), count), tabs.length ? h('div', { class: 'tabs', 'data-group': 'tabs' }, tabs) : null), grid);
  main.append(vs);
  let tab = 'all', offset = 0, total = 0, loading = false, seq = 0;
  // Categories, collections and playlists come all at once
  const lists = async (id, my) => {
    let d;
    try { d = await api(`/api/tv/${id}`); } catch (err) { if (my === seq) grid.append(h('p', { class: 'empty', text: err.message })); return; }
    if (my !== seq) return;
    const items = d.items || [];
    const own = id === 'playlists';
    count.textContent = `${items.length} ${items.length !== 1 ? id : id === 'categories' ? 'category' : id.slice(0, -1)}`;
    if (own) grid.append(h('button', { class: 'card f newlist', type: 'button', onclick: () => newPlaylist() }, h('div', { class: 'pic' }, icon('plus')), h('div', { class: 't', text: 'New playlist' }), h('div', { class: 'd', text: '\u00a0' })));
    grid.append(...items.map(own ? playlistCard : id === 'categories' ? categoryCard : collectionCard));
    if (!items.length) grid.append(h('p', { class: 'empty', text: own ? 'Make one here, or pick Add to playlist on any movie, show or episode.' : id === 'categories' ? 'They show up once you have movies or shows.' : 'When you have two or more movies from the same series, they show up here together.' }));
  };
  const more = async () => {
    if (loading || offset >= total) return;
    loading = true;
    const my = seq;
    try {
      const d = await api(`/api/tv/library/${tab}?sort=added&limit=60&offset=${offset}${cat ? `&cat=${encodeURIComponent(cat.id)}` : ''}`);
      if (my !== seq) return; // they've picked another tab
      total = d.total || 0;
      offset += (d.items || []).length;
      count.textContent = `${total} ${total === 1 ? 'title' : 'titles'}`;
      grid.append(...(d.items || []).map((x) => card(x, {
        sub: [x.year, x.kind === 'show' ? `${x.episodes} ep` : ''].filter(Boolean).join(' · '),
        onclick: () => openItem(x),
        onfocus: (e) => { const cards = grid.children; const i = [...cards].indexOf(e.target); if (i > cards.length - 13) more(); },
      })));
    } catch (err) { if (my !== seq) return; grid.append(h('p', { class: 'empty', text: err.message })); }
    loading = false;
  };
  const load = async (id) => {
    const my = ++seq;
    const swap = tab !== id;
    tab = id; offset = 0; total = 1; loading = false;
    tabs.forEach((b) => b.classList.toggle('sel', b.dataset.tab === id));
    grid.replaceChildren();
    vs.scrollTop = 0;
    if (['categories', 'collections', 'playlists'].includes(id)) { offset = total; await lists(id, my); } else await more();
    if (my !== seq) return;
    if (swap) sway(grid, [{ opacity: 0 }, { opacity: 1 }], 240);
    if (screens[screens.length - 1].ready) screens[screens.length - 1].ready();
  };
  // Back from a playlist that was changed or deleted
  sec.resume = async () => {
    if (tab !== 'playlists') return;
    const i = current && grid.contains(current) ? [...grid.children].indexOf(current) : -1;
    await load('playlists');
    if (i >= 0 && !vs.closest('[hidden]')) focus(grid.children[Math.min(i, grid.children.length - 1)]);
  };
  sec.first = () => focusables(grid)[0] || (offset >= total && total === 0 ? tabs[0] : null);
  load('all');
}

/* ---------- Collections and playlists ---------- */

const titles = (n) => `${n} ${n === 1 ? 'title' : 'titles'}`;
/** A playlist's picture: four posters from it, or one while it has fewer */
function fourUp(el, posters) {
  if ((posters || []).length < 4) return el;
  el.replaceChildren(h('div', { class: 'four' }, posters.map((p) => h('img', { src: media(p), alt: '', loading: 'lazy' }))));
  return el;
}
function collectionCard(c) {
  return card(c, { sub: [`${c.count} movies`, c.years].filter(Boolean).join(' · '), pct: c.watched < c.count ? (c.watched / c.count) * 100 : 0,
    badge: c.watched === c.count ? { text: 'Watched', color: 'green' } : null, onclick: () => show(listScreen, 'collection', c.id) });
}
function categoryCard(c) {
  const el = card(c, { sub: [c.movies ? `${c.movies} ${c.movies === 1 ? 'movie' : 'movies'}` : '', c.shows ? `${c.shows} ${c.shows === 1 ? 'show' : 'shows'}` : ''].filter(Boolean).join(' · '), onclick: () => show(categoryScreen, c) });
  fourUp(el.querySelector('.pic'), c.posters);
  return el;
}
/** One category, on a page of its own: Back goes to where it was picked */
function categoryScreen(sc, c) {
  const main = h('div', { class: 'catpage' });
  sc.el.append(main);
  const sec = {};
  sc.ready = () => { if (sc.el.hidden || (current && !current.closest('.tabs'))) return; const f = sec.landed ? null : sec.first(); if (f) { sec.landed = true; focus(f); } };
  librarySection(main, sec, c);
}
function playlistCard(p) {
  const el = card(p, { sub: titles(p.count), onclick: () => show(listScreen, 'playlist', p.id) });
  fourUp(el.querySelector('.pic'), p.posters);
  return el;
}
/** A movie of a collection. The ones that aren't here yet open a page where they can be added. */
function seriesCard(x, { onclick, onplay } = {}) {
  const p = x.progress;
  return card(x, {
    sub: x.year ? String(x.year) : '', pct: p && !p.done ? p.pct : 0, onplay: x.hasFile ? onplay : null,
    badge: p && p.done ? { text: 'Watched', color: 'green' } : x.hasFile ? null : { text: x.libraryId ? 'Not on disk' : x.listed ? 'On Watchlist' : 'Not in library', color: 'amber' },
    onclick: onclick || (() => (x.libraryId ? show(detailsScreen, 'movie', x.libraryId) : show(titleScreen, 'movie', x.extId))),
  });
}

/** Type a playlist's name. `save` gets it, and its error is shown here so the name isn't lost. */
function listNameScreen(sc, { title, value = '', go = 'Save', save }) {
  const name = h('input', { class: 'f', id: 'pl-name', type: 'text', maxlength: '60', autocomplete: 'off', spellcheck: 'false' });
  name.value = value;
  const err = h('div', { class: 'err' });
  let busy = false;
  const done = async () => {
    if (busy) return;
    if (!name.value.trim()) { err.textContent = 'Give the playlist a name'; return; }
    busy = true;
    try { await save(name.value.trim()); if (screens[screens.length - 1] === sc) back(); } catch (e) { err.textContent = e.message; busy = false; }
  };
  name.addEventListener('done', done);
  sc.el.append(h('div', { class: 'signin' }, h('h1', { text: title }),
    h('div', { class: 'field' }, h('label', { for: 'pl-name', text: 'Name' }), name), err,
    h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: go, onclick: done }), h('button', { class: 'btn f', type: 'button', text: 'Back', onclick: () => back() }))));
  focus(name);
}
/** Make a playlist, with something in it if `what` is given */
function newPlaylist(what = null) {
  show(listNameScreen, { title: 'New playlist', go: 'Make it', save: async (name) => {
    const r = await api('/api/tv/playlists', { method: 'POST', body: { name, ...(what || {}) } });
    toast(what ? `Added to ${r.title}` : `Made ${r.title}`, what && r.added > 1 ? titles(r.added) : '');
  } });
}
/** Add to playlist: pick one (the ones it's in already have a tick, and picking those takes it out), or make a new one */
async function playlistMenu(what, title) {
  let items;
  try { items = (await api(`/api/tv/playlists?${new URLSearchParams(what)}`)).items || []; } catch (err) { toast('Couldn\'t get your playlists', err.message, 'bad'); return; }
  const i = await pick({ kicker: title, title: 'Add to playlist', items: [...items.map((p) => ({ text: p.title, on: p.has })), 'New playlist'] });
  if (i < 0) return;
  if (i === items.length) { newPlaylist(what); return; }
  const p = items[i];
  try {
    const r = await api(`/api/tv/playlists/${p.id}/${p.has ? 'remove' : 'add'}`, { method: 'POST', body: what });
    const n = p.has ? r.removed : r.added;
    toast(p.has ? `Removed from ${p.title}` : `Added to ${p.title}`, n > 1 ? titles(n) : title);
  } catch (err) { toast('Couldn\'t change that playlist', err.message, 'bad'); }
}

/** A collection (posters, in the order they came out) or a playlist (one below the other, in its own order) */
function listScreen(sc, kind, id) {
  const bd = h('div', { class: 'backdrop' });
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen details lists' }, bd, h('div', { class: 'shade' }), vs));
  const own = kind === 'playlist';
  const url = own ? `/api/tv/playlists/${id}` : `/api/tv/collection/${id}`;
  const list = `${own ? 'p' : 'c'}${id}`;
  let d = null;
  let editing = false;
  const start = (x, seed) => play(x.kind, x.id, { list, seed, start: seed || x.again || (x.progress && x.progress.done) ? 0 : null });
  const load = async () => {
    try { d = await api(url); } catch (err) {
      if (!sc.el.isConnected) return;
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: load }))));
      if (!sc.el.hidden) focus(focusables()[0]);
      return;
    }
    if (!sc.el.isConnected) return;
    if (d.fanart) { const u = media(d.fanart); const im = new Image(); im.onload = () => { bd.style.backgroundImage = `url("${u}")`; bd.classList.add('show'); }; im.src = u; }
    paint();
  };
  const change = async (path, body, keyAfter) => {
    try { await api(`${url}/${path}`, { method: 'POST', body }); } catch (err) { toast('Couldn\'t change the playlist', err.message, 'bad'); }
    await load();
    const el = keyAfter && vs.querySelector(`[data-key="${keyAfter}"]`);
    if (el && !sc.el.hidden) focus(el);
  };
  const editItem = async (x) => {
    const i = d.items.indexOf(x);
    const opts = [];
    const shift = (by) => { const keys = d.items.map((y) => y.key); keys.splice(i, 1); keys.splice(by, 0, x.key); return () => change('order', { keys }, `i${x.key}`); };
    if (i > 0) opts.push(['Move up', shift(i - 1)]);
    if (i < d.items.length - 1) opts.push(['Move down', shift(i + 1)]);
    if (i > 1) opts.push(['Move to the top', shift(0)]);
    opts.push(['Remove from playlist', () => { const n = d.items[i + 1] || d.items[i - 1]; return change('remove', { key: x.key }, n ? `i${n.key}` : null); }]);
    if (!x.gone) opts.push(['Open its page', () => show(detailsScreen, x.kind, x.id)]);
    const n = await pick({ kicker: x.title, title: 'Change', items: opts.map((o) => o[0]) });
    if (n >= 0) opts[n][1]();
  };
  const line = (x) => {
    const p = x.progress;
    const pct = p && !p.done && p.dur ? (p.pos / p.dur) * 100 : 0;
    const el = h('button', { class: `ep f${x.gone ? ' gone' : ''}`, type: 'button', 'data-key': `i${x.key}`, onclick: () => (editing || x.gone ? editItem(x) : start(x)) },
      h('div', { class: 'still' }, x.still ? h('img', { src: media(x.still), alt: '', loading: 'lazy' }) : null, pct ? h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })) : null),
      h('div', {}, h('h3', { text: x.title }), h('div', { class: 'meta', text: [x.sub, x.runtime ? mins(x.runtime) : ''].filter(Boolean).join(' · ') }), p && p.done ? h('div', { class: 'done', text: 'WATCHED' }) : null));
    el._item = x;
    return el;
  };
  const paint = () => {
    const key = current && vs.contains(current) ? current.dataset.key : null;
    if (!d.items.length) editing = false;
    const actions = h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' });
    const act = (ic, label, k, fn, cls = '') => actions.append(ibtn(ic, label, { class: cls, 'data-key': k, onclick: fn }));
    if (d.play) act('play', d.play.resume ? `Resume ${d.play.label}` : d.play.again ? 'Watch again' : own ? 'Play' : `Play ${d.play.label}`, 'play', () => start(d.play), 'primary');
    if (d.shuffle) act('shuffle', 'Shuffle', 'shuffle', () => start(d.shuffle, d.shuffle.seed));
    if (!own) act('playlist', 'Add to playlist', 'playlist', () => playlistMenu({ kind: 'collection', id: d.id }, d.title));
    if (own) {
      if (d.items.length) act('episodes', editing ? 'Done changing' : 'Change order or remove', 'edit', () => { editing = !editing; paint(); }, editing ? 'seen' : '');
      act('pencil', 'Rename', 'rename', () => show(listNameScreen, { title: 'Rename playlist', value: d.title, save: (name) => api(`${url}/rename`, { method: 'POST', body: { name } }) }));
      act('trash', 'Delete playlist', 'delete', async () => {
        if (await ask({ title: `Delete ${d.title}?`, text: 'Only the playlist goes away. The movies and episodes in it stay in the library.', buttons: ['Keep it', 'Delete playlist'], danger: 1 }) !== 1) return;
        try { await api(`${url}/delete`, { method: 'POST', body: {} }); toast(`Deleted ${d.title}`); back(); } catch (err) { toast('Couldn\'t delete it', err.message, 'bad'); }
      });
    }
    const missing = own ? 0 : d.items.length - d.count;
    const facts = [own ? titles(d.items.length) : `${d.count} movies`, d.minutes ? mins(d.minutes) : '', missing ? `${missing} you don't have` : ''].filter(Boolean).join(' · ');
    const text = own ? (editing ? 'Press OK on a title to move it or take it out.' : '') : d.overview;
    vs.replaceChildren(h('div', { class: 'hero' }, h('div', { class: 'kicker', text: own ? 'Playlist' : 'Collection' }), h('h1', { text: d.title }), h('div', { class: 'facts', text: facts }), text ? h('div', { class: 'text', text }) : null, actions),
      !d.items.length ? h('p', { class: 'empty', text: 'Nothing in here yet. Open a movie, show or episode and pick Add to playlist.' })
        : own ? h('div', { class: 'eps', 'data-group': 'eps' }, d.items.map(line))
          : h('div', { class: 'grid', 'data-group': 'movies' }, d.items.map((x) => { const el = seriesCard(x, { onplay: () => start({ ...x, kind: 'movie' }) }); el.dataset.key = `m${x.extId}`; return el; })));
    if (!sc.el.hidden) focus((key && vs.querySelector(`[data-key="${key}"]`)) || focusables(vs)[0]);
  };
  // The remote's Play plays from the highlighted one on; menu (*) moves it or takes it out
  sc.key = (k) => {
    if (!current || !vs.contains(current)) return false;
    const x = current._item;
    if (k === 'play' && current._play) { current._play(); return true; }
    if (k === 'play' && x && !x.gone) { start(x); return true; }
    if (k === 'menu' && x) { editItem(x); return true; }
    return false;
  };
  sc.resume = () => load();
  load();
}

/* ---------- Music (Navidrome) ---------- */

// One player for the whole app, so music keeps going while you look around
const MU = { el: null, queue: [], i: 0, album: null, np: null, onchange: null };
const muCur = () => MU.queue[MU.i] || null;
// The card in the top corner says what's on, for as long as there's something to go back to (also paused).
// Up or Right past the edge of a page gets to it, and OK opens it.
let npWas = null;
/** Its words changed */
function npFill(...kids) {
  MU.np.replaceChildren(...kids);
  if (MU.np.textContent === npSays) return;
  npSays = MU.np.textContent;
  clearTimeout(npTimer);
  npTimer = setTimeout(() => { npTimer = 0; npFit(); }, 8000);
  npFit();
}
const npUp = () => !!MU.np && !MU.np.hidden;
let npWant = false, npSays = '', npTimer = 0;
function npShow(want) {
  npWant = want;
  npFit();
}
/** Whether the card belongs on the page that's open. Over a full-screen photo it only shows for a moment when it changes. */
function npFit() {
  if (!MU.np) return;
  const top = screens[screens.length - 1];
  const make = top && top.make;
  let on = npWant && ![playerScreen, profileScreen, addProfileScreen, welcomeScreen, pairScreen, signInChoice, signInScreen, errorScreen].includes(make);
  if (on && make === photoViewer) on = npTimer !== 0;
  if (!on && current && current === MU.np) npLeave();
  MU.np.hidden = !on;
  stage.classList.toggle('np-up', on); // pages make room for it (tv.css)
}
/** Off the card, back to where they were on the page */
function npLeave() {
  const was = npWas;
  npWas = null;
  MU.np.classList.remove('on');
  current = null;
  const list = focusables();
  if (list.includes(was)) focus(was, { scroll: false }); else focus(list[0]);
}
function npOpen() {
  if (BK.book) { show(bookScreen, BK.book.id); return; }
  const s = muCur();
  const id = s && (MU.album || s.albumId);
  if (!id || screens[screens.length - 1].album === id) npLeave(); else show(albumScreen, id); // on its album already
}
function muBar() {
  if (!MU.np) { MU.np = h('button', { class: 'np f', type: 'button', hidden: true, onclick: npOpen }); stage.append(MU.np); }
  if (BK.book) { bkBar(); return; }
  const s = muCur();
  npShow(!!s && !!MU.el);
  if (!s) return;
  npFill(...(s.cover ? [h('img', { src: media(s.cover), alt: '' })] : []),
    h('div', {}, h('b', { text: s.title }), h('span', { text: `${MU.el && MU.el.paused ? 'Paused' : 'Playing'} · ${s.artist}` })));
  if (MU.onchange) MU.onchange();
}
function muLoad(i) {
  if (!MU.el) {
    MU.el = new Audio();
    MU.el.addEventListener('ended', () => { if (MU.i < MU.queue.length - 1) muLoad(MU.i + 1); else muBar(); });
    MU.el.addEventListener('play', muBar);
    MU.el.addEventListener('pause', muBar);
  }
  themeStop();
  bkStop(); // one thing plays at a time
  MU.i = i;
  const s = muCur();
  MU.el.src = media(s.stream);
  MU.el.play().catch(() => {});
  api(`/api/tv/music/played/${encodeURIComponent(s.id)}`, { method: 'POST', body: { done: false } }).catch(() => {});
  muBar();
}
function muPlay(songs, i = 0, album = null) { MU.queue = songs.slice(); MU.album = album; muLoad(i); }
function muToggle() { if (!MU.el || !muCur()) return false; if (MU.el.paused) MU.el.play().catch(() => {}); else MU.el.pause(); return true; }
function muStop() { if (MU.el) { MU.el.pause(); MU.el.removeAttribute('src'); MU.el.load(); } MU.queue = []; muBar(); }
/** Play/Pause, ▶▶ and ◀◀ on the remote run the music (or the book) while nothing else wants them */
function muKey(k) {
  if (BK.book) return bkKey(k);
  if (!MU.el || !muCur()) return false;
  if (k === 'play') return muToggle();
  if (k === 'ff') { if (MU.i < MU.queue.length - 1) muLoad(MU.i + 1); return true; }
  if (k === 'rew') { if (MU.el.currentTime > 4 || MU.i === 0) MU.el.currentTime = 0; else muLoad(MU.i - 1); return true; }
  return false;
}
const shuffled = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

function albumCard(a) {
  return card({ title: a.title, poster: a.cover }, { sub: [a.artist, a.year].filter(Boolean).join(' · '), onclick: () => show(albumScreen, a.id) });
}

/** An artist's round tile; OK opens their page */
function artistCard(a) {
  const c = card({ title: a.name, poster: a.cover }, { sub: `${a.albums} ${a.albums === 1 ? 'album' : 'albums'}`, onclick: () => show(artistScreen, a.id) });
  c.classList.add('round');
  return c;
}

function musicSection(main, sec) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'head' }, h('h1', { text: 'Music' })));
  const rows = h('div', { class: 'rows music' }, h('div', { class: 'boot' }, rolling()));
  vs.append(rows);
  main.append(vs);
  (async () => {
    let d;
    try { d = await api('/api/tv/music/home'); } catch (err) { rows.replaceChildren(h('p', { class: 'empty', text: err.message })); return; }
    const list = [
      row('Recently added', (d.newest || []).map(albumCard)), row('Played lately', (d.recent || []).map(albumCard)),
      row('Played most', (d.frequent || []).map(albumCard)), row('Artists', (d.artists || []).map(artistCard)), row('All albums', (d.all || []).map(albumCard)), row('Something different', (d.random || []).map(albumCard)),
    ].filter(Boolean);
    rows.replaceChildren(...(list.length ? list : [h('p', { class: 'empty', text: 'No music yet. Navidrome shows albums once it has scanned your music.' })]));
    if (screens[screens.length - 1].ready) screens[screens.length - 1].ready();
  })();
}

/** One artist: Play and Shuffle for everything of theirs, and their albums, newest first */
function artistScreen(sc, id) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen album artist' }, vs));
  let asking = false;
  const playAll = async (shuffle) => {
    if (asking) return;
    asking = true;
    try {
      const { songs } = await api(`/api/tv/music/artist/${encodeURIComponent(id)}/songs`);
      if (!sc.el.isConnected || sc.el.hidden) return; // they went on to something else while it loaded
      if (!songs.length) throw new Error('No songs found.');
      muPlay(shuffle ? shuffled(songs) : songs);
    } catch (err) { toast('Couldn\'t play that', err.message, 'bad'); } finally { asking = false; }
  };
  const load = async () => {
    let a;
    try { a = await api(`/api/tv/music/artist/${encodeURIComponent(id)}`); } catch (err) {
      if (!sc.el.isConnected) return;
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: load }))));
      if (!sc.el.hidden) focus(focusables()[0]);
      return;
    }
    if (!sc.el.isConnected) return;
    const n = a.albums.length, songs = a.albums.reduce((t, x) => t + (x.songs || 0), 0);
    const actions = h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' },
      h('button', { class: 'btn primary f', type: 'button', onclick: () => playAll(false) }, icon('play'), 'Play'),
      h('button', { class: 'btn f', type: 'button', onclick: () => playAll(true) }, icon('shuffle'), 'Shuffle'));
    vs.replaceChildren(h('div', { class: 'ahead' },
      h('div', { class: 'cover' }, a.cover ? h('img', { src: media(a.cover), alt: '' }) : h('span', { text: (a.name || '?').slice(0, 1) })),
      h('div', { class: 'info' }, h('div', { class: 'kicker', text: 'Artist' }), h('h1', { text: a.name }),
        h('div', { class: 'facts', text: [`${n} ${n === 1 ? 'album' : 'albums'}`, songs ? `${songs} ${songs === 1 ? 'song' : 'songs'}` : ''].filter(Boolean).join(' · ') }), actions)),
    h('h2', { text: 'Albums' }),
    h('div', { class: 'grid', 'data-group': 'albums' }, a.albums.map((x) => card({ title: x.title, poster: x.cover }, { sub: x.year ? String(x.year) : '', onclick: () => show(albumScreen, x.id, a.id) }))));
    vs.querySelector('.grid')._last = vs.querySelector('.grid .card'); // down goes to the newest album first
    if (!sc.el.hidden) focus(actions.firstChild);
  };
  load();
}

/** One album. `from` is the artist whose page they came from: no button to it then, Back goes there. */
function albumScreen(sc, id, from = null) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen album' }, vs));
  let al = null;
  sc.album = id;
  const rows = [];
  const paintOn = () => {
    const s = muCur();
    for (const r of rows) r.classList.toggle('now', !!s && (MU.album || s.albumId) === al.id && r.dataset.id === s.id);
  };
  const load = async () => {
    try { al = await api(`/api/tv/music/album/${encodeURIComponent(id)}`); } catch (err) {
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message })));
      return;
    }
    const total = al.songs.reduce((a, s) => a + (s.duration || 0), 0);
    const actions = h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' },
      h('button', { class: 'btn primary f', type: 'button', onclick: () => muPlay(al.songs, 0, al.id) }, icon('play'), 'Play'),
      h('button', { class: 'btn f', type: 'button', text: 'Shuffle', onclick: () => muPlay(shuffled(al.songs), 0, al.id) }),
      al.artistId && al.artistId !== from ? h('button', { class: 'btn f', type: 'button', 'data-key': 'artist', onclick: () => show(artistScreen, al.artistId) }, icon('person'), 'Go to artist') : null);
    const songs = h('div', { class: 'songs', 'data-group': 'songs' }, al.songs.map((s, i) => {
      const r = h('button', { class: 'song f', type: 'button', 'data-id': s.id, onclick: () => muPlay(al.songs, i, al.id) },
        h('span', { class: 'n', text: String(s.track || i + 1) }), h('span', { class: 't', text: s.title }),
        s.artist && s.artist !== al.artist ? h('span', { class: 'a', text: s.artist }) : null, h('span', { class: 'len', text: clock(s.duration || 0) }));
      rows.push(r);
      return r;
    }));
    vs.replaceChildren(h('div', { class: 'ahead' },
      h('div', { class: 'cover' }, al.cover ? h('img', { src: media(al.cover), alt: '' }) : null),
      h('div', { class: 'info' }, h('div', { class: 'kicker', text: 'Album' }), h('h1', { text: al.title }), h('div', { class: 'facts', text: [al.artist, al.year, al.genre, `${al.songs.length} songs`, total ? mins(Math.round(total / 60)) : ''].filter(Boolean).join(' · ') }), actions)),
      songs);
    paintOn();
    focus(actions.firstChild);
  };
  MU.onchange = paintOn;
  sc.close = () => { if (MU.onchange === paintOn) MU.onchange = null; };
  sc.resume = () => { MU.onchange = paintOn; paintOn(); };
  load();
}

/* ---------- Audiobooks (Audiobookshelf) ---------- */

// The book that's on. Like the music it keeps going while you look around. `want` is where it's on its way to
// (a resume or a skip that hasn't landed yet): until then the player's own clock says 0, which must not be saved.
const BK = { el: null, book: null, track: 0, base: 0, want: null, converted: false, seekTimer: 0, saveTimer: 0, onchange: null, page: null };
const SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];
const bkSpeed = () => { const v = Number(localStorage.getItem('sbtv.bookSpeed')); return SPEEDS.includes(v) ? v : 1; };
const bkPos = () => (!BK.book ? 0 : BK.want != null ? BK.want : BK.book.tracks[BK.track].start + BK.base + (BK.el.currentTime || 0));
const bkChapter = (b, at) => b.chapters.find((c) => at >= c.start && at < c.end) || null;
const soundOff = () => { muStop(); bkStop(); };

/** Where this person is in the book, for every device they use */
function bkSave({ done = false, keepalive = false } = {}) {
  const b = BK.book;
  if (!b || !S.token) return Promise.resolve();
  const dur = Math.floor(b.durationSec);
  return api('/api/tv/progress', { method: 'POST', keepalive, body: { key: `book:${b.id}`, pos: done ? dur : Math.floor(bkPos()), dur, done } }).catch(() => {});
}
function bkBar() {
  const b = BK.book;
  if (!b) return;
  const at = bkPos(), c = bkChapter(b, at);
  npShow(BK.page !== b.id); // its own page has all of this
  const sig = `${b.id}|${BK.el.paused}|${c ? c.start : ''}`;
  if (sig !== BK.sig || !MU.np.firstChild) {
    BK.sig = sig;
    npFill(...(b.cover ? [h('img', { src: media(b.cover), alt: '' })] : []),
      h('div', {}, h('b', { text: b.title }), h('span', { text: `${BK.el.paused ? 'Paused' : 'Playing'} · ${c ? c.title : b.author}` })));
  }
  if (BK.onchange) BK.onchange();
}
function bkEl() {
  if (BK.el) return;
  const el = (BK.el = new Audio());
  el.preload = 'auto';
  el.addEventListener('ended', () => {
    if (!BK.book) return;
    if (BK.track < BK.book.tracks.length - 1) { bkGo(BK.book.tracks[BK.track + 1].start); return; }
    bkSave({ done: true });
    const { id, title } = BK.book;
    // The next one in the series, if there is one and they haven't turned that off
    api(`/api/tv/books/item/${encodeURIComponent(id)}/next`).catch(() => ({})).then(({ next }) => {
      if (!BK.book || BK.book.id !== id || !BK.el.ended) return; // they went on to something else
      if (next && next.tracks.length) {
        const page = BK.page === id && !layers.length;
        bkPlay(next, next.progress && !next.progress.done ? next.progress.pos : 0, true);
        toast('Next in the series', next.title);
        if (page) replace(bookScreen, next.id);
      } else { bkStop(false); toast('That\'s the end', title); }
    });
  });
  el.addEventListener('timeupdate', () => { if (BK.book) bkBar(); });
  el.addEventListener('play', () => { if (BK.book) bkBar(); });
  el.addEventListener('pause', () => { if (BK.book && !el.ended) { bkBar(); bkSave(); } });
  el.addEventListener('error', () => {
    if (!BK.book || !el.getAttribute('src')) return;
    // The TV can't play this file after all: ask SignalBox to convert it, once
    if (!BK.converted) { const at = bkPos(); BK.convert = true; bkGo(at); return; }
    const at = bkPos();
    BK.want = at;
    bkSave();
    bkStop(false);
    toast('That book didn\'t play', 'Check that Audiobookshelf is running, then try again.', 'bad');
  });
  // Turning the TV off or leaving the app
  const leave = () => { if (BK.book && !el.paused) bkSave({ keepalive: true }); };
  window.addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
}
/** Goes to a place in the book, in whichever of its files that is, and plays from there (or waits there) */
function bkGo(at, play = true) {
  const b = BK.book, el = BK.el;
  at = Math.max(0, Math.min(Math.max(0, b.durationSec - 1), at));
  let i = 0;
  b.tracks.forEach((t, n) => { if (at >= t.start) i = n; });
  const t = b.tracks[i], into = Math.max(0, at - t.start);
  const convert = !!BK.convert || !t.direct;
  BK.want = at;
  const land = () => { if (BK.want !== at) return; BK.want = null; bkBar(); bkSave(); };
  // Converted audio can't be skipped through, so it starts where it's needed
  if (!convert && !BK.converted && i === BK.track && el.readyState >= 1 && el.getAttribute('src')) {
    el.currentTime = into;
    el.addEventListener('seeked', land, { once: true });
  } else {
    BK.track = i; BK.converted = convert; BK.base = convert ? into : 0;
    el.src = media(convert ? `${t.convert}&start=${Math.floor(into)}` : t.stream);
    el.addEventListener('loadedmetadata', () => {
      if (BK.want !== at) return;
      if (convert || into < 1) { land(); return; }
      el.addEventListener('seeked', land, { once: true });
      el.currentTime = into;
    }, { once: true });
  }
  el.defaultPlaybackRate = bkSpeed();
  el.playbackRate = bkSpeed();
  if (play) el.play().catch(() => {});
  bkBar();
}
function bkPlay(book, at = 0, after = false) {
  if (!book.tracks.length) return;
  themeStop();
  muStop();
  bkEl();
  if (BK.book && BK.book.id !== book.id) { if (!after) bkSave(); BK.el.pause(); BK.el.removeAttribute('src'); }
  if (!BK.book || BK.book.id !== book.id) { BK.book = book; BK.track = 0; BK.converted = false; BK.convert = false; BK.el.removeAttribute('src'); }
  clearInterval(BK.saveTimer);
  BK.saveTimer = setInterval(() => { if (BK.book && !BK.el.paused) bkSave(); }, 15000);
  bkGo(at);
}
function bkToggle() { if (BK.el.paused) BK.el.play().catch(() => {}); else BK.el.pause(); }
/** Skips add up while the button is held or pressed again, and then it jumps once */
function bkSkip(by) {
  const to = Math.max(0, Math.min(BK.book.durationSec - 1, bkPos() + by));
  BK.want = to;
  bkBar();
  clearTimeout(BK.seekTimer);
  BK.seekTimer = setTimeout(() => { if (BK.book) bkGo(to, !BK.el.paused); }, 500);
}
function bkStop(save = true) {
  if (!BK.book) return;
  if (save) bkSave();
  const el = BK.el;
  BK.book = null;
  BK.want = null;
  clearInterval(BK.saveTimer);
  clearTimeout(BK.seekTimer);
  el.pause(); el.removeAttribute('src'); el.load();
  if (MU.np) { npShow(false); MU.np.replaceChildren(); }
  if (BK.onchange) BK.onchange();
}
function bkKey(k) {
  if (k === 'play') bkToggle(); else bkSkip(k === 'ff' ? 30 : -30);
  return true;
}

function bookCard(b, onfocus) {
  return card({ title: b.title, poster: b.cover }, { sub: b.author || '', pct: b.pct, badge: b.done ? { text: 'Finished', color: 'green' } : null, onclick: () => show(bookScreen, b.id), onfocus });
}

/** Books: what you're listening to, what's new, then every book A to Z (a heading per library when there are several) */
function booksSection(main, sec) {
  const rows = h('div', { class: 'rows music' }, h('div', { class: 'boot' }, rolling()));
  const all = h('div', { class: 'allbooks' });
  main.append(h('div', { class: 'vs' }, h('div', { class: 'head' }, h('h1', { text: 'Books' })), rows, all));
  let libs = [], n = 0, offset = 0, grid = null, loading = false, sig = '';
  const more = async () => {
    if (loading || n >= libs.length) return;
    loading = true;
    const lib = libs[n];
    if (!grid) {
      grid = h('div', { class: 'grid', 'data-group': `books-${lib.id}` });
      all.append(h('h2', { text: libs.length > 1 ? lib.name : 'All books' }), grid);
    }
    try {
      const d = await api(`/api/tv/books/list?sort=title&limit=60&offset=${offset}&library=${encodeURIComponent(lib.id)}`);
      const got = d.items || [];
      const cards = got.map((b) => bookCard(b, (e) => { const list = [...all.querySelectorAll('.card')]; if (list.indexOf(e.target) > list.length - 13) more(); }));
      grid.append(...cards);
      offset += got.length;
      if (!got.length || offset >= d.total) { n++; offset = 0; grid = null; }
    } catch (err) { grid.append(h('p', { class: 'empty', text: err.message })); n = libs.length; }
    loading = false;
    if (n < libs.length && all.querySelectorAll('.card').length < 13 && all.isConnected) more();
  };
  const load = async (first) => {
    let d;
    try { d = await api('/api/tv/books/home'); } catch (err) { if (first) rows.replaceChildren(h('p', { class: 'empty', text: err.message })); return; }
    const s = JSON.stringify([d.reading, d.recent]);
    if (s !== sig) {
      sig = s;
      const at = current && rows.contains(current) ? { row: current.closest('.row').querySelector('h2').textContent, i: [...current.parentNode.children].indexOf(current) } : null;
      const list = [row('Continue listening', d.reading.map((b) => bookCard(b))), row('Recently added', d.recent.map((b) => bookCard(b)))].filter(Boolean);
      rows.replaceChildren(...(list.length ? list : [h('p', { class: 'empty', text: 'No books yet. They show up here once Audiobookshelf has scanned them.' })]));
      if (at) {
        const r = [...rows.querySelectorAll('.row')].find((x) => x.querySelector('h2').textContent === at.row);
        const cards = r ? r.querySelectorAll('.card') : [];
        focus(cards[Math.min(at.i, cards.length - 1)] || focusables(rows)[0]);
      }
    }
    if (first) {
      libs = d.libraries.filter((l) => l.total > 0);
      more();
      if (screens[screens.length - 1].ready) screens[screens.length - 1].ready();
    }
  };
  sec.first = () => focusables(rows)[0];
  sec.resume = () => load(false); // back from a book: it's in Continue listening now, or further along
  load(true);
}

/** One book: what it is, the player, and its chapters */
function bookScreen(sc, id) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen album book' }, vs));
  let b = null, rows = [], place = 0, list = null;
  const mine = () => !!BK.book && !!b && BK.book.id === b.id;
  const playBtn = h('button', { class: 'btn primary f', type: 'button', onclick: () => { if (mine()) bkToggle(); else bkPlay(b, place); } });
  const skipBtn = (by, label) => h('button', { class: 'btn f', type: 'button', text: label, 'aria-label': `${by < 0 ? 'Back' : 'Forward'} 30 seconds`, onclick: () => { if (mine()) bkSkip(by); else { place = Math.max(0, Math.min(b.durationSec - 1, place + by)); paint(); } } });
  const speedBtn = h('button', { class: 'btn f', type: 'button', onclick: () => pickSpeed() });
  const overBtn = h('button', { class: 'btn f', type: 'button', text: 'Start over', onclick: () => { focus(playBtn); bkPlay(b, 0); } });
  const fill = h('div', { class: 'pos' }), tNow = h('span'), tMid = h('span', { class: 'chname' }), tEnd = h('span');
  let shown = '';
  const paint = () => {
    if (!b) return;
    const on = mine();
    if (on) place = bkPos(); else if (place > b.durationSec - 2) place = 0; // finished: from the top again
    const at = place;
    const going = on && !BK.el.paused;
    const label = going ? 'Pause' : at > 10 ? (on ? 'Play' : `Resume at ${clock(at)}`) : 'Play';
    if (label !== shown) { shown = label; playBtn.replaceChildren(icon(going ? 'pause' : 'play'), h('span', { text: label })); }
    speedBtn.textContent = `Speed ${bkSpeed()}×`;
    overBtn.hidden = !(at > 10);
    // The bar is the chapter you're in, or the whole book if it has none
    const c = bkChapter(b, at);
    const from = c ? c.start : 0, len = (c ? c.end : b.durationSec) - from;
    fill.style.width = `${len > 0 ? Math.min(100, ((at - from) / len) * 100) : 0}%`;
    tNow.textContent = clock(at - from);
    tMid.textContent = c ? `${c.title} · ${clock(b.durationSec - at)} left in the ${b.podcast ? 'episode' : 'book'}` : '';
    tEnd.textContent = `-${clock(from + len - at)}`;
    rows.forEach((r, i) => r.classList.toggle('now', b.chapters[i] === c && (on || at > 10)));
    // Down from the buttons lands on the chapter you're in
    if (list && !list.contains(current)) list._last = rows[b.chapters.indexOf(c)] || null;
  };
  const pickSpeed = async () => {
    const i = await ask({ kicker: 'Speed', title: 'How fast should it read?', buttons: SPEEDS.map((v) => (v === 1 ? 'Normal' : `${v}×`)), at: SPEEDS.indexOf(bkSpeed()) });
    if (i < 0) return;
    localStorage.setItem('sbtv.bookSpeed', String(SPEEDS[i]));
    if (BK.el) { BK.el.defaultPlaybackRate = SPEEDS[i]; BK.el.playbackRate = SPEEDS[i]; }
    paint();
  };
  const load = async () => {
    try { b = await api(`/api/tv/books/item/${encodeURIComponent(id)}`); } catch (err) {
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message })));
      return;
    }
    if (sc.closed) return;
    BK.page = b.id;
    place = b.progress && !b.progress.done ? b.progress.pos : 0;
    const facts = [b.author, b.narrator ? `Read by ${b.narrator}` : '', b.durationSec ? mins(Math.round(b.durationSec / 60)) : '', b.publishedYear].filter(Boolean).join(' · ');
    const playable = b.tracks.length > 0;
    const actions = h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' }, playBtn, skipBtn(-30, '−30 s'), skipBtn(30, '+30 s'), speedBtn, overBtn);
    rows = b.chapters.map((c, i) => h('button', { class: 'song f', type: 'button', onclick: () => bkPlay(b, c.start) },
      h('span', { class: 'n', text: String(i + 1) }), h('span', { class: 't', text: c.title }), h('span', { class: 'len', text: clock(c.start) })));
    list = rows.length && playable ? h('div', { class: 'songs', 'data-group': 'chapters' }, rows) : null;
    vs.replaceChildren(...[h('div', { class: 'ahead' },
      h('div', { class: 'cover' }, b.cover ? h('img', { src: media(b.cover), alt: '' }) : null),
      h('div', { class: 'info' }, h('div', { class: 'kicker', text: b.series || 'Audiobook' }), h('h1', { text: b.title }), h('div', { class: 'facts', text: facts }),
        b.description ? h('p', { class: 'about', text: b.description }) : null,
        playable ? actions : h('p', { class: 'facts', text: 'This one is an ebook, so there\'s nothing to listen to.' }))),
    playable ? h('div', { class: 'bkbar' }, h('div', { class: 'track' }, fill), h('div', { class: 'times' }, tNow, tMid, tEnd)) : null, list].filter(Boolean));
    paint();
    if (MU.np) muBar();
    if (playable) focus(playBtn);
  };
  const here = () => { BK.onchange = paint; if (b) BK.page = b.id; };
  const away = () => { if (BK.onchange === paint) BK.onchange = null; if (b && BK.page === b.id) BK.page = null; if (MU.np) muBar(); };
  here();
  // A long book has a lot of chapters above the one you're in, so Left goes straight back to the buttons
  sc.edge = (dir) => { if (dir === 'left' && list && list.contains(current)) focus(playBtn); };
  // Play/Pause on the remote starts this book when nothing else is on
  sc.key = (k) => { if (k === 'play' && b && b.tracks.length && !mine() && !layers.length) { bkPlay(b, place); return true; } return false; };
  sc.pause = away;
  sc.close = () => { sc.closed = true; away(); };
  sc.resume = () => { here(); paint(); if (MU.np) muBar(); };
  load();
}

/* ---------- Photos (folders on the server, and the person's own Immich library where it's turned on) ---------- */

// Immich's times are the clock where the photo was taken (x.wall), so they're shown as they are; folders' are real times
const phOpts = (x, o) => (x.wall ? { ...o, timeZone: 'UTC' } : o);
const phMonthName = (x) => new Date(x.t).toLocaleDateString(undefined, phOpts(x, { month: 'long', year: 'numeric' }));
const phMonthKey = (x) => { const d = new Date(x.t); return x.wall ? `${d.getUTCFullYear()}-${d.getUTCMonth()}` : `${d.getFullYear()}-${d.getMonth()}`; };
const phCount = (n) => `${n.toLocaleString()} ${n === 1 ? 'item' : 'items'}`;
const immichOn = () => S.me.immich === 'on';

function phCard(x, onclick) {
  const img = h('img', { src: media(x.thumb), alt: '', loading: 'lazy', decoding: 'async' });
  const el = h('button', { class: 'phc f', type: 'button', onclick }, img, x.v ? h('span', { class: 'dur', text: x.dur ? `▶ ${clock(x.dur)}` : '▶' }) : null);
  img.addEventListener('error', () => img.remove(), { once: true });
  return el;
}
function phAlbumCard(a, onclick) {
  return card({ title: a.name, poster: a.coverUrl }, { sub: a.count == null ? '' : phCount(a.count), onclick });
}

/** A long list of photos under month headings, fetched a page at a time as the highlight nears its end. `url` ends in ? or &. */
function phFeed(url, body, { count = null, empty = 'Nothing here yet.' } = {}) {
  const items = [];
  let offset = 0, total = 1, loading = null, lastKey = '', grid = null, gone = false;
  const page = async () => {
    try {
      const d = await api(`${url}offset=${offset}&limit=120`);
      if (gone) return;
      total = d.total;
      for (const x of d.items) {
        const k = phMonthKey(x);
        if (k !== lastKey) { lastKey = k; grid = h('div', { class: 'phgrid', 'data-group': `m${k}` }); body.append(h('h2', { class: 'phm', text: phMonthName(x) }), grid); }
        const i = items.length;
        items.push(x);
        const c = phCard(x, () => show(photoViewer, items, i, { more, total: () => total }));
        c.addEventListener('focused', () => { if (i > items.length - 18) more(); });
        grid.append(c);
      }
      const next = d.next == null ? offset + d.items.length : d.next;
      if (next <= offset) total = offset; else offset = next;
      if (count) count.textContent = phCount(d.total);
      if (!items.length && offset >= total) body.append(h('p', { class: 'empty', text: empty }));
    } catch (err) { if (!gone) { total = offset; body.append(h('p', { class: 'empty', text: err.message })); } }
  };
  const more = () => {
    if (loading || gone || offset >= total) return loading || Promise.resolve();
    loading = page().then(() => { loading = null; });
    return loading;
  };
  return { items, more, total: () => total, done: () => offset >= total, stop: () => { gone = true; } };
}

const imPage = (view, id, order) => `/api/tv/immich/page?view=${view}${id ? `&id=${id}` : ''}${order ? `&order=${order}` : ''}&`;

function photosSection(main, sec) {
  const defs = immichOn()
    ? [['timeline', 'Timeline'], ['favorites', 'Favorites'], ['imalbums', 'Albums'], ['people', 'People'], ...(S.me.photos ? [['folders', 'Folders']] : [])]
    : [['timeline', 'Timeline'], ['albums', 'Albums']];
  const tabs = defs.map(([id, label]) => h('button', { class: 'btn f', type: 'button', 'data-tab': id, 'data-top': '', text: label, onclick: () => load(id) }));
  const body = h('div', { class: 'phbody' });
  const count = h('span', { class: 'count' });
  const vs = h('div', { class: 'vs' }, h('div', { class: 'head' }, h('h1', { text: 'Photos' }), h('div', { class: 'tabs', 'data-group': 'tabs' }, tabs), count), body);
  main.append(vs);
  let feed = null, tab = '';
  const feeds = {
    timeline: () => phFeed(immichOn() ? imPage('timeline') : '/api/tv/photos/timeline?', body, { count }),
    favorites: () => phFeed(imPage('favorites'), body, { count, empty: 'No favorites yet. The ones you mark in Immich or on the web show up here.' }),
  };
  const grid = (cards, empty) => (cards.length ? h('div', { class: 'grid', 'data-group': 'albums' }, cards) : h('p', { class: 'empty', text: empty }));
  const lists = {
    imalbums: async () => grid((await api('/api/tv/immich/albums')).albums.map((a) => phAlbumCard(a, () => show(immichScreen, a.name, imPage('album', a.id, a.order)))), 'No albums yet.'),
    people: async () => { const g = grid((await api('/api/tv/immich/people')).people.map((p) => phAlbumCard(p, () => show(immichScreen, p.name, imPage('person', p.id)))), 'Give people a name in Immich or on the web, and they show up here.'); g.classList.add('phpeople'); return g; },
    albums: async () => grid(await folderCards(), 'No albums yet.'),
    folders: async () => grid([phAlbumCard({ name: 'Everything', count: null, coverUrl: null }, () => show(immichScreen, 'Everything', '/api/tv/photos/timeline?')), ...(await folderCards())], ''),
  };
  const load = async (id) => {
    tab = id;
    tabs.forEach((b) => b.classList.toggle('sel', b.dataset.tab === id));
    if (feed) feed.stop();
    feed = null;
    body.replaceChildren();
    count.textContent = '';
    vs.scrollTop = 0;
    if (feeds[id]) { const f = feed = feeds[id](); await f.more(); if (feed !== f) return; } else {
      let el;
      try { el = await lists[id](); } catch (err) { el = h('p', { class: 'empty', text: err.message }); }
      if (tab !== id || feed) return;
      body.replaceChildren(el);
    }
    if (screens[screens.length - 1].ready) screens[screens.length - 1].ready();
  };
  sec.first = () => focusables(body)[0] || (!feed || feed.done() ? tabs[0] : null);
  sec.close = () => { tab = ''; if (feed) feed.stop(); };
  load('timeline');
}

/** The photo folders as album cards. With one folder, its own folders are the albums. */
async function folderCards() {
  const d = await api('/api/tv/photos/home');
  if (d.albums.length !== 1) return d.albums.map((x) => phAlbumCard(x, () => show(photoAlbumScreen, x.id, '')));
  const a = await api(`/api/tv/photos/album/${d.albums[0].id}`);
  return [...a.dirs.map((x) => phAlbumCard(x, () => show(photoAlbumScreen, a.id, x.path))), ...(a.items.length ? [phAlbumCard({ name: 'Everything else', count: a.items.length, coverUrl: a.items[0].thumb }, () => show(photoAlbumScreen, a.id, ''))] : [])];
}

/** One album or person from Immich (or all the photo folders together), as long as it is */
function immichScreen(sc, name, url) {
  const count = h('span', { class: 'count' });
  const slides = h('button', { class: 'btn primary f', type: 'button', disabled: true }, icon('play'), 'Slideshow');
  const body = h('div', { class: 'phbody' });
  const vs = h('div', { class: 'vs' }, h('div', { class: 'head' }, h('h1', { text: name }), h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' }, slides), count), body);
  sc.el.append(h('div', { class: 'screen phalbum' }, vs));
  const feed = phFeed(url, body, { count });
  slides.addEventListener('click', () => show(photoViewer, feed.items, 0, { slideshow: true, more: feed.more, total: feed.total }));
  sc.close = () => feed.stop();
  feed.more().then(() => { slides.disabled = !feed.items.length; const f = focusables(vs)[0]; if (f) focus(f); });
}

function photoAlbumScreen(sc, id, path) {
  const vs = h('div', { class: 'vs' }, h('div', { class: 'boot' }, rolling()));
  sc.el.append(h('div', { class: 'screen phalbum' }, vs));
  (async () => {
    let a;
    try { a = await api(`/api/tv/photos/album/${id}?path=${encodeURIComponent(path || '')}`); } catch (err) { vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }))); return; }
    const pics = a.items.filter((x) => !x.v).length;
    const actions = a.items.length ? h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' },
      h('button', { class: 'btn primary f', type: 'button', disabled: !pics, onclick: () => show(photoViewer, a.items, Math.max(0, a.items.findIndex((x) => !x.v)), { slideshow: true }) }, icon('play'), 'Slideshow')) : null;
    vs.replaceChildren(...[h('div', { class: 'head' }, h('h1', { text: a.name }), actions, h('span', { class: 'count', text: `${a.count} ${a.count === 1 ? 'item' : 'items'}` })),
      a.dirs.length ? h('div', { class: 'grid', 'data-group': 'dirs' }, a.dirs.map((x) => phAlbumCard(x, () => show(photoAlbumScreen, id, x.path)))) : null,
      a.items.length ? h('div', { class: 'phgrid', 'data-group': 'pics' }, a.items.map((x, i) => phCard(x, () => show(photoViewer, a.items, i, {})))) : null].filter(Boolean));
    focus(focusables(vs)[0]);
  })();
}

/** Full screen: ◀ ▶ move, OK shows the details, Play/Pause runs the slideshow, Back leaves. */
function photoViewer(sc, items, start, { slideshow = false, more = null, total = null } = {}) {
  let i = start, playing = false, timer = 0, infoOn = false, hideTimer = 0;
  const pic = h('div', { class: 'pv-pic' });
  const title = h('b'), when = h('span');
  const info = h('div', { class: 'pv-info' }, title, when);
  const hint = h('div', { class: 'pv-hint' });
  sc.el.append(h('div', { class: 'pv' }, pic, info, hint));
  const showChrome = () => { sc.el.classList.add('chrome'); clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!infoOn) sc.el.classList.remove('chrome'); }, 3500); };
  const words = () => {
    const x = items[i];
    title.textContent = x.name;
    when.textContent = [new Date(x.t).toLocaleString(undefined, phOpts(x, { dateStyle: 'long', timeStyle: 'short' })), x.sub, `${i + 1} of ${total ? Math.max(total(), items.length) : items.length}`].filter(Boolean).join(' · ');
  };
  // Immich photos: what it shows or where it was, asked for once the photo is on screen
  const about = async (x) => {
    if (x.told) return;
    x.told = true;
    try { const d = await api(x.info); x.name = d.title; x.sub = d.sub; if (items[i] === x) words(); } catch { x.told = false; }
  };
  // The photos on either side load ahead: the one they're heading for first
  let dir = 1, ahead = [];
  const loadAhead = () => { ahead = [i + dir, i - dir].map((j) => items[j]).filter((x) => x && !x.v).map((x) => { const im = new Image(); im.src = media(x.full); return im; }); };
  const paint = () => {
    const x = items[i];
    clearTimeout(timer);
    words();
    if (x.info && !playing) about(x);
    hint.textContent = playing ? 'Slideshow · Play/Pause to stop · Back to leave' : '◀ ▶ move · Play/Pause slideshow · OK details · Back to leave';
    let el;
    if (x.v) {
      el = h('video', { src: media(x.file), autoplay: true, playsinline: true });
      el.addEventListener('ended', () => { if (playing) go(1); });
      el.addEventListener('error', () => el.replaceWith(h('p', { class: 'pv-cant', text: 'This TV can\'t play this video.' })), { once: true });
    } else {
      const full = h('img', { src: media(x.full), alt: '' });
      el = full;
      // Not loaded yet: the small copy from the grid, stretched, until it is
      if (!full.complete) {
        el = h('img', { class: 'small', src: media(x.thumb), alt: '' });
        const small = el;
        full.className = 'after';
        full.addEventListener('load', () => { if (small.isConnected) small.replaceWith(full); if (items[i] === x) loadAhead(); }, { once: true });
        full.addEventListener('error', () => { if (small.isConnected) small.replaceWith(h('p', { class: 'pv-cant', text: 'This photo couldn\'t be shown.' })); }, { once: true });
      } else loadAhead();
      if (playing) timer = setTimeout(() => go(1), 6000);
    }
    pic.replaceChildren(el);
    if (more && i >= items.length - 4) more();
  };
  const go = async (d) => {
    let j = i + d;
    if (j >= items.length && more) await more();
    if (j >= items.length) { if (!playing) return; j = 0; }
    if (j < 0) return;
    i = j;
    dir = d;
    paint();
  };
  const toggle = () => { playing = !playing; sc.el.classList.toggle('playing', playing); if (playing) sc.el.classList.remove('chrome'); else showChrome(); paint(); };
  sc.key = (k) => {
    if (k === 'right') { go(1); if (!playing) showChrome(); return true; }
    if (k === 'left') { go(-1); if (!playing) showChrome(); return true; }
    if (k === 'play') { const x = items[i]; if (x && x.v && !playing) { const v = pic.querySelector('video'); if (v) { if (v.paused) v.play(); else v.pause(); } return true; } toggle(); return true; }
    if (k === 'ok') { infoOn = !infoOn; sc.el.classList.toggle('chrome', infoOn); if (!infoOn) clearTimeout(hideTimer); return true; }
    if (k === 'up' || k === 'down') { showChrome(); return true; }
    return false;
  };
  sc.close = () => { clearTimeout(timer); clearTimeout(hideTimer); };
  sc.pause = () => { clearTimeout(timer); };
  if (slideshow) { playing = true; sc.el.classList.add('playing'); } else showChrome();
  paint();
}

/* ---------- Settings ---------- */

function settingsSection(main) {
  const me = S.me;
  const themes = ['cyan', 'amber', 'green', 'violet', 'pink'];
  const colors = { cyan: '#00e5ff', amber: '#ffb020', green: '#00ff9d', violet: '#a78bfa', pink: '#ff4fd8' };
  const themeBtns = themes.map((t) => h('button', { class: `btn f${(me.theme || 'cyan') === t ? ' sel' : ''}`, type: 'button', 'data-top': '', onclick: () => setTheme(t) },
    h('span', { class: 'dot', style: `color:${colors[t]}` }), t));
  const setTheme = async (t) => {
    try {
      await api('/api/tv/theme', { method: 'POST', body: { theme: t } });
      me.theme = t;
      document.documentElement.dataset.theme = t;
      themeBtns.forEach((b, i) => b.classList.toggle('sel', themes[i] === t));
    } catch (err) { toast('Couldn\'t change it', err.message, 'bad'); }
  };
  const unlink = async () => {
    const i = await ask({ title: 'Unlink this TV?', text: 'It stops working with SignalBox until someone links it again.', buttons: ['Cancel', 'Unlink'], danger: 1 });
    if (i !== 1) return;
    try { await api('/api/tv/unlink', { method: 'POST', body: {} }); } catch { /* it's being forgotten anyway */ }
    forget();
    boot();
  };
  // Playback: each button moves to its next choice and saves it for this person
  const pf = me.play || { skipIntro: 'button', skipCredits: 'button', autoplay: true, askAfter: 3 };
  const SKIP = { button: 'Skip button', auto: 'Skip by itself', off: 'Don\'t skip' };
  const nextOf = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
  const lines = [
    ['Intros', () => SKIP[pf.skipIntro], () => ({ skipIntro: nextOf(['button', 'auto', 'off'], pf.skipIntro) })],
    ['Credits', () => SKIP[pf.skipCredits], () => ({ skipCredits: nextOf(['button', 'auto', 'off'], pf.skipCredits) })],
    ['Next episode', () => (pf.autoplay ? 'Plays by itself' : 'Waits for me'), () => ({ autoplay: !pf.autoplay })],
    ['Still watching?', () => (pf.askAfter ? `Ask after ${pf.askAfter}` : 'Never ask'), () => ({ askAfter: nextOf([3, 4, 5, 8, 0, 2], pf.askAfter) })],
    ['Trailer previews', () => (pf.previews !== false ? 'On' : 'Off'), () => ({ previews: pf.previews === false })],
    ['Theme music', () => (pf.themeMusic !== false ? 'On' : 'Off'), () => ({ themeMusic: pf.themeMusic === false })],
    ...(me.books ? [['Next book in a series', () => (pf.nextBook !== false ? 'Plays by itself' : 'Waits for me'), () => ({ nextBook: pf.nextBook === false })]] : []),
  ];
  const playBtns = lines.map(([name, val, change]) => {
    const v = h('b', { text: val() });
    const b = h('button', { class: 'btn f', type: 'button' }, `${name}: `, v);
    b.addEventListener('click', async () => {
      try { Object.assign(pf, (await api('/api/tv/play', { method: 'POST', body: change() })).play); me.play = pf; v.textContent = val(); } catch (err) { toast('Couldn\'t change it', err.message, 'bad'); }
    });
    return b;
  });
  // Kept on this TV, and the settings in the player change the same thing
  const quality = () => { const x = localStorage.getItem('sbtv.quality') || ''; return QUALITIES[x] ? x : ''; };
  const qv = h('b', { text: QUALITIES[quality()] });
  playBtns.unshift(h('button', { class: 'btn f qualbtn', type: 'button', onclick: () => {
    localStorage.setItem('sbtv.quality', nextOf(['', ...(caps().get('maxHeight') === '2160' ? ['2160'] : []), '1080', '720', '480'], quality()));
    qv.textContent = QUALITIES[quality()];
  } }, 'Video quality on this TV: ', qv));
  main.append(h('div', { class: 'vs' },
    h('div', { class: 'head' }, h('h1', { text: 'Settings' })),
    me.user ? h('div', { class: 'panel' }, h('div', { class: 'lbl', text: 'Color' }), h('div', { class: 'themes', 'data-group': 'themes' }, themeBtns)) : null,
    me.user ? h('div', { class: 'panel' }, h('div', { class: 'lbl', text: me.user.rename ? 'Name and picture' : 'Picture' }), h('div', { class: 'themes', 'data-group': 'pic' },
      me.user.rename ? h('button', { class: 'btn f namebtn', type: 'button', onclick: () => show(nameScreen) }, 'Name: ', h('b', { text: me.user.name })) : null,
      h('button', { class: 'btn f picbtn', type: 'button', onclick: () => replace(welcomeScreen, 'pic') }, face(me.user, 'wav'), me.user.avatar ? 'Change picture' : 'Pick a picture'))) : null,
    me.user ? h('div', { class: 'panel' }, h('div', { class: 'lbl', text: 'Playback' }), h('div', { class: 'themes', 'data-group': 'play' }, playBtns)) : null,
    me.user ? h('div', { class: 'panel' }, h('div', { class: 'lbl', text: 'Home' }), h('div', { class: 'themes', 'data-group': 'homerows' }, h('button', { class: 'btn f rowsbtn', type: 'button', text: 'Home rows', onclick: () => show(homeRowsScreen) }))) : null,
    me.user ? h('div', { class: 'panel' }, h('div', { class: 'lbl', text: 'Year in review' }), h('div', { class: 'themes', 'data-group': 'year' }, h('button', { class: 'btn f yearbtn', type: 'button', text: 'See your year', onclick: () => show(yearScreen) }))) : null,
    h('div', { class: 'panel' }, h('div', { class: 'lbl', text: 'This TV' }),
      h('dl', { class: 'kv' },
        h('dt', { text: 'Name' }), h('dd', { text: me.tv.name }),
        h('dt', { text: 'Linked to' }), h('dd', { text: me.tv.shared ? 'Everyone (shared TV)' : (me.user && me.user.name) || '' }),
        me.immich ? h('dt', { text: 'Immich photos' }) : null, me.immich ? h('dd', { class: 'im-state', text: { on: 'On', off: 'Off. Turn it on under Settings > TVs on the web', pin: 'Needs a PIN on your profile (Account on the web)' }[me.immich] }) : null,
        h('dt', { text: 'Server' }), h('dd', { text: `${location.host} · SignalBox ${me.version}` }))),
    h('div', { class: 'actions', style: 'margin:0 64px' },
      shell && shell.changeServer ? h('button', { class: 'btn f', type: 'button', text: 'Change server', onclick: () => shell.changeServer() }) : null,
      h('button', { class: 'btn danger f', type: 'button', text: 'Unlink this TV', onclick: unlink }))));
}

/** Settings → Home rows: which rows are on Home, and in what order. Saved as they go, for this person on every TV. */
function homeRowsScreen(sc) {
  const list = h('div', { class: 'hr-list' });
  const usual = h('button', { class: 'btn f', type: 'button', text: 'Back to the usual rows', onclick: () => save({ reset: true }, true) });
  const foot = h('div', { class: 'actions' }, usual);
  sc.el.append(h('div', { class: 'screen' }, h('div', { class: 'vs' },
    h('div', { class: 'head' }, h('h1', { text: 'Home rows' })),
    h('p', { class: 'hr-note', text: 'Pick what\'s on your Home and in what order. It\'s the same on every TV you use.' }), list, foot)));
  let rows = [];
  let saving = Promise.resolve();
  let n = 0;
  const save = (body, all) => {
    const mine = ++n;
    // One after another, so a slower earlier save can't land on top of a newer one
    saving = saving.then(async () => {
      try {
        const d = await api('/api/tv/rows', { method: 'POST', body });
        if (mine === n && sc.el.isConnected && all) { rows = d.rows; paint(); }
      } catch (err) { if (sc.el.isConnected) { toast('Couldn\'t save your rows', err.message, 'bad'); if (mine === n) load(); } }
    });
  };
  const changed = (id, what) => {
    save({ order: rows.map((r) => r.id), off: rows.filter((r) => !r.on).map((r) => r.id) });
    paint(id, what);
  };
  const paint = (id, what) => {
    const only = rows.filter((r) => r.on).length === 1;
    const at = (r, i, d) => h('button', { class: `btn f hr-${d < 0 ? 'up' : 'down'}`, type: 'button', disabled: !rows[i + d], text: d < 0 ? 'Up' : 'Down', onclick: () => { [rows[i], rows[i + d]] = [rows[i + d], rows[i]]; changed(r.id, d < 0 ? 'up' : 'down'); } });
    list.replaceChildren(...rows.map((r, i) => h('div', { class: `hr${r.on ? '' : ' off'}`, 'data-id': r.id },
      h('b', { text: r.name }),
      h('button', { class: `btn f hr-on${r.on ? ' sel' : ''}`, type: 'button', text: r.on ? 'Shown' : 'Hidden', onclick: () => {
        if (r.on && only) { toast('Keep at least one row', 'Home would be empty without it.', 'warn'); return; }
        r.on = !r.on; changed(r.id, 'on');
      } }), at(r, i, -1), at(r, i, 1))));
    const line = id && list.querySelector(`[data-id="${id}"]`);
    // At the top or bottom the button they pressed is off now: the other one takes over
    if (!sc.el.hidden) focus((line && (line.querySelector(`.hr-${what}:not([disabled])`) || line.querySelector(what === 'up' ? '.hr-down' : '.hr-up'))) || focusables(list)[0]);
  };
  const load = async () => {
    try { rows = (await api('/api/tv/rows')).rows; if (sc.el.isConnected) paint(); } catch (err) {
      if (sc.el.isConnected) { list.replaceChildren(h('p', { class: 'empty', text: err.message })); focus(usual); }
    }
  };
  load();
}

// Settings → Name: what everyone here sees; the username they sign in with stays the same
function nameScreen(sc) {
  const name = h('input', { class: 'f', id: 'tv-name', type: 'text', maxlength: '40', autocomplete: 'off', spellcheck: 'false' });
  name.value = S.me.user.name;
  const err = h('div', { class: 'err' });
  const go = h('button', { class: 'btn primary f', type: 'button', text: 'Save', onclick: () => save() });
  name.addEventListener('done', () => save());
  let busy = false;
  const save = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await api('/api/tv/name', { method: 'POST', body: { name: name.value } });
      S.me.user.name = r.name;
      back();
      replace(mainScreen, 'settings');
      toast('Saved', `You're ${r.name} now`);
    } catch (e) { err.textContent = e.message; busy = false; }
  };
  sc.el.append(h('div', { class: 'signin' },
    h('h1', { text: 'Your name' }),
    h('p', { class: 'note', text: 'Shown on your profile and next to your requests. You still sign in with the same username.' }),
    h('div', { class: 'field' }, h('label', { for: 'tv-name', text: 'Name' }), name),
    err, h('div', { class: 'actions' }, go, h('button', { class: 'btn f', type: 'button', text: 'Back', onclick: () => back() }))));
  focus(name);
}

/* ---------- Movie, show and episode pages ---------- */

function detailsScreen(sc, kind, id) {
  const bd = h('div', { class: 'backdrop' });
  const vs = h('div', { class: 'vs' });
  sc.el.append(h('div', { class: 'screen details' }, bd, h('div', { class: 'shade' }), vs));
  vs.append(h('div', { class: 'boot' }, rolling()));
  let info = null;
  let themed = kind !== 'show';
  sc.episode = kind === 'episode';
  let people = null; // who's in a show or episode: it comes a moment after the page, and is kept for when it's drawn again
  const load = async () => {
    try {
      info = await api(`/api/tv/${kind}/${id}`);
      if (!themed) { themed = true; themePlay(sc, Number(id)); }
    } catch (err) {
      vs.replaceChildren(h('div', { class: 'hero' }, h('h1', { text: 'Couldn\'t open this' }), h('p', { class: 'facts', text: err.message }),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary f', type: 'button', text: 'Try again', onclick: load }))));
      focus(focusables()[0]);
      return;
    }
    if (info.fanart) { const u = media(info.fanart); const im = new Image(); im.onload = () => { bd.style.backgroundImage = `url("${u}")`; bd.classList.add('show'); }; im.src = u; }
    paint();
  };
  let saving = false;
  const toggleWatchlist = async () => {
    const w = info.watchlist;
    const adding = !w.id;
    const other = w.sources.map((x) => (x === 'plex' ? 'Plex' : 'Jellyfin')).join(' and ');
    if (!w.id && other) { toast(`It's on your ${other} watchlist`, `Take it off in ${other}, and it leaves your Watchlist here too.`); return; }
    if (saving) return;
    saving = true;
    try {
      if (w.id) {
        await api(`/api/tv/list/${w.id}/remove`, { method: 'POST', body: {} });
        toast('Removed from your Watchlist', other ? `It's still on your ${other} watchlist, so it keeps showing there.` : info.title);
      } else {
        await api('/api/tv/list', { method: 'POST', body: { type: kind, extId: w.extId } });
        toast('Added to your Watchlist', info.title);
      }
      await load();
      if (adding) answered(vs.querySelector('[data-key="watchlist"]'));
    } catch (err) { toast('Couldn\'t change your Watchlist', err.message, 'bad'); }
    saving = false;
  };
  const paint = () => {
    const keepFocus = current && vs.contains(current) ? current.dataset.key : null;
    const isEp = kind === 'episode';
    const facts = (isEp ? [info.runtime ? mins(info.runtime) : '', airDay(info.airDate), info.rating]
      : [info.year, kind === 'movie' && info.runtime ? mins(info.runtime) : info.network, ...(info.genres || []).slice(0, 3)]).filter(Boolean).join(' · ');
    const actions = h('div', { class: 'actions', 'data-group': 'actions', 'data-top': '' });
    let progress = null;
    if (kind === 'movie' || isEp) {
      const p = info.progress;
      const resume = p && !p.done && p.pos > 30;
      if (info.file) {
        actions.append(ibtn('play', resume ? `Resume ${clock(p.pos)}` : 'Play', { class: 'primary', 'data-key': 'play', onclick: () => play(kind, info.id, { start: resume ? null : 0 }) }));
        if (resume) actions.append(ibtn('restart', 'Start over', { 'data-key': 'over', onclick: () => play(kind, info.id, { start: 0 }) }));
        if (resume && p.dur) progress = h('div', { class: 'progress' }, h('i', { style: `width:${Math.min(100, (p.pos / p.dur) * 100)}%` }));
      } else actions.append(h('span', { class: 'chip', text: 'Not downloaded yet' }));
    } else {
      const next = (info.episodes || []).find((e) => e.id === info.next);
      if (next) {
        const p = next.progress;
        const resume = p && !p.done && p.pos > 30;
        actions.append(ibtn('play', `${resume ? 'Resume' : 'Play'} S${next.season} · E${next.number}`, { class: 'primary', 'data-key': 'play', onclick: () => play('episode', next.id) }));
      } else if ((info.episodes || []).length) {
        // Seen it all: start again from the first episode
        const first = info.episodes[0];
        actions.append(ibtn('play', `Watch again S${first.season} · E${first.number}`, { class: 'primary', 'data-key': 'play', onclick: () => play('episode', first.id, { start: 0 }) }));
      }
    }
    // Right next to Play: remember it for later, whether or not it's downloaded
    const w = info.watchlist;
    if (w && w.extId) {
      const on = !!w.id || w.sources.length > 0;
      const wb = ibtn(on ? 'marked' : 'list', w.id ? 'Remove from Watchlist' : on ? 'On your Watchlist' : 'Add to Watchlist', { class: on ? 'seen' : '', 'data-key': 'watchlist', onclick: toggleWatchlist });
      const pb = actions.querySelector('[data-key="play"]');
      if (pb) pb.after(wb); else actions.append(wb);
    }
    // Mark watched / unwatched, like Plex: the movie, or this season or the whole show
    if ((kind === 'movie' || isEp) && info.file) {
      const done = !!(info.progress && info.progress.done);
      actions.append(ibtn(done ? 'checked' : 'check', done ? 'Mark unwatched' : 'Mark watched', { class: done ? 'seen' : '', 'data-key': 'watched', onclick: () => markWatched({ kind, id: info.id, watched: !done }) }));
    } else if (kind === 'show' && (info.episodes || []).length) {
      actions.append(ibtn('checked', 'Watched…', { 'data-key': 'watched', onclick: watchedMenu }));
    }
    // Movies and shows get stars (servers before they had them don't say)
    if (!isEp && info.stars != null) actions.append(ibtn(info.stars ? 'starred' : 'star', info.stars ? `Your rating: ${info.stars} of 5` : 'Rate it', { class: info.stars ? 'rated' : '', 'data-key': 'rate', onclick: rate }));
    if (info.file || (info.episodes || []).length) actions.append(ibtn('playlist', 'Add to playlist', { 'data-key': 'playlist', onclick: addToPlaylist }));
    if ((kind === 'movie' || isEp) && info.file) {
      const p = info.progress;
      actions.append(ibtn('together', 'Watch together', { 'data-key': 'together', onclick: () => startTogether(kind, info.id, info.title, p && !p.done && p.pos > 30 ? p.pos : 0) }));
    }
    // Admins on their own TV: search the indexers and grab a release, like Find releases on the web
    if (isEp) actions.append(ibtn('episodes', 'All episodes', { 'data-key': 'show', onclick: () => show(detailsScreen, 'show', info.seriesId) }));
    if (S.me.releases) actions.append(ibtn('search', 'Find releases', { 'data-key': 'releases', onclick: () => (isEp ? show(releasesScreen, 'show', info.seriesId, info.season, info.id) : show(releasesScreen, kind, info.id)) }));
    let chips = null;
    if (info.file) {
      const pl = info.file.play || {};
      chips = h('div', { class: 'chips' }, [info.file.resolution ? info.file.resolution.replace(/^\d+x/, '') + 'p' : null, pl.label, info.file.subtitles ? `Subtitles: ${info.file.subtitles}` : null].filter(Boolean).map((t) => h('span', { class: 'chip', text: t })));
    }
    const parts = [h('div', { class: 'hero' },
      h('div', { class: 'kicker', text: kind === 'movie' ? 'Movie' : isEp ? `${info.show} · Season ${info.season} · Episode ${info.number}` : 'Show' }),
      h('h1', { class: isEp ? 'ep-title' : '', text: info.title }), h('div', { class: 'facts', text: facts }),
      info.overview ? h('div', { class: 'text', text: info.overview }) : null,
      chips, progress, actions)];
    if (kind === 'show') parts.push(seasonsPart());
    if ((info.cast || []).length) {
      parts.push(h('section', { class: 'row section' }, h('h2', { text: 'Cast' }), h('div', { class: 'hs', 'data-group': 'cast' },
        info.cast.map(personTile))));
    }
    const castSlot = h('div');
    if (kind !== 'movie') parts.push(castSlot);
    if (isEp && (info.episodes || []).length > 1) {
      const r = row(`Season ${info.season}`, info.episodes.map((e) => {
        const p = e.progress;
        const el = card({ title: e.title, poster: e.still }, {
          sub: `Episode ${e.number}`, pct: p && !p.done ? p.pct : 0, badge: p && p.done ? { text: 'Watched', color: 'green' } : null,
          onclick: () => { if (e.id !== info.id) replace(detailsScreen, 'episode', e.id); }, onplay: () => play('episode', e.id),
        });
        el.classList.add('wide');
        el.dataset.key = `ep${e.id}`;
        return el;
      }));
      r.classList.add('section');
      parts.push(r);
    }
    if (people) putCast(castSlot);
    const extrasSlot = h('div');
    const similar = h('div');
    const series = h('div');
    if (kind === 'movie') parts.push(series);
    parts.push(extrasSlot, similar);
    vs.replaceChildren(...parts);
    const again = keepFocus && vs.querySelector(`[data-key="${keepFocus}"]`);
    focus(again || focusables(vs)[0]);
    if (kind !== 'movie' && !people) {
      api(`/api/tv/${kind}/${id}/cast`).then((d) => { people = d; if (castSlot.isConnected) putCast(castSlot); }).catch(() => {});
    }
    if (isEp) return;
    if (kind === 'movie') {
      api(`/api/tv/movie/${id}/collection`).then(({ collection: c }) => {
        if (!c || !series.isConnected) return;
        const r = row(c.title, [...c.items.map((x) => {
          const here = x.id === info.id;
          const el = seriesCard(x, { onclick: here ? () => show(listScreen, 'collection', c.id) : x.libraryId ? () => replace(detailsScreen, 'movie', x.libraryId) : null });
          if (here) el.classList.add('here');
          return el;
        }), h('button', { class: 'card f newlist', type: 'button', onclick: () => show(listScreen, 'collection', c.id) }, h('div', { class: 'pic' }, icon('stack')), h('div', { class: 't', text: 'See them all' }), h('div', { class: 'd', text: '\u00a0' }))]);
        r.classList.add('section');
        series.replaceWith(r);
      }).catch(() => {});
    }
    // Trailers and extras from the movie's folder: a Trailer button up top, and a row of the rest
    api(`/api/tv/${kind}/${id}/extras`).then((d) => {
      const items = d.items || [];
      const trailer = items.find((x) => x.type === 'trailer');
      const yt = YT_ID.test(d.youtube || '') ? d.youtube : null;
      if ((trailer || yt) && !actions.querySelector('[data-key="trailer"]')) actions.append(ibtn('movie', 'Trailer', { 'data-key': 'trailer', onclick: () => (trailer ? play('extra', trailer.id) : show(youtubeScreen, yt)) }));
      if (kind === 'movie') startPreview(sc, bd, trailer, yt);
      // A show's trailer can take a few seconds to look up the first time
      if (d.later && !trailer && d.extId) {
        api(`/api/tv/trailer/show/${d.extId}`).then(({ youtube }) => {
          if (YT_ID.test(youtube || '') && sc.el.isConnected && !actions.querySelector('[data-key="trailer"]')) actions.append(ibtn('movie', 'Trailer', { 'data-key': 'trailer', onclick: () => show(youtubeScreen, youtube) }));
        }).catch(() => {});
      }
      if (!items.length) return;
      const r = row('Trailers and extras', items.map((x) => {
        const el = card({ title: x.title, poster: `/api/play/extra/${x.id}/thumb?t=20` }, { sub: x.season ? `${x.label} · Season ${x.season}` : x.label, onclick: () => play('extra', x.id) });
        el.classList.add('wide');
        return el;
      }));
      if (r) { r.classList.add('section'); extrasSlot.replaceWith(r); }
    }).catch(() => {});
    api(`/api/tv/${kind}/${id}/similar`).then((d) => {
      const r = row('More like this', (d.items || []).map((x) => card(x, { onclick: () => replace(detailsScreen, x.kind, x.id) })));
      if (r) { r.classList.add('section'); similar.replaceWith(r); }
    }).catch(() => {});
  };
  // Guest stars get a row of their own on an episode's page
  const putCast = (slot) => {
    const part = (title, list) => (list && list.length ? h('section', { class: 'row section' }, h('h2', { text: title }), h('div', { class: 'hs', 'data-group': title }, list.map(personTile))) : null);
    slot.append(...[part('Guest stars', people.guests), part('Cast', people.cast)].filter(Boolean));
  };
  let season = null;
  const seasonsPart = () => {
    const eps = info.episodes || [];
    const seasons = [...new Set(eps.map((e) => e.season))].sort((a, b) => a - b);
    if (!seasons.length) return h('p', { class: 'empty', text: 'No episodes downloaded yet.' });
    const nextEp = eps.find((e) => e.id === info.next);
    if (season == null || !seasons.includes(season)) season = nextEp ? nextEp.season : seasons[0];
    const list = h('div', { class: 'eps', 'data-group': 'eps' });
    const fill = () => {
      list.replaceChildren(...eps.filter((e) => e.season === season).map((e) => {
        const p = e.progress;
        const pct = p && p.dur ? (p.done ? 100 : (p.pos / p.dur) * 100) : 0;
        const el = h('button', { class: 'ep f', type: 'button', 'data-key': `ep${e.id}`, onclick: () => show(detailsScreen, 'episode', e.id) },
          h('div', { class: 'still' }, e.still ? h('img', { src: media(e.still), alt: '', loading: 'lazy' }) : null, pct > 0 && !(p && p.done) ? h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })) : null),
          h('div', {},
            h('div', { class: 'n', text: `Episode ${e.number}` }),
            h('h3', { text: e.title || `Episode ${e.number}` }),
            h('div', { class: 'meta', text: [e.runtime ? mins(e.runtime) : '', airDay(e.airDate)].filter(Boolean).join(' · ') }),
            p && p.done ? h('div', { class: 'done', text: 'WATCHED' }) : null,
            e.overview ? h('div', { class: 'ov', text: e.overview }) : null));
        el._ep = e;
        el._play = () => play('episode', e.id);
        return el;
      }));
    };
    const tabs = seasons.map((n) => h('button', { class: `btn f${n === season ? ' sel' : ''}`, type: 'button', 'data-key': `s${n}`, text: `Season ${n}` }));
    tabs.forEach((b, i) => b.addEventListener('focused', () => {
      if (seasons[i] === season) return;
      season = seasons[i];
      tabs.forEach((t, j) => t.classList.toggle('sel', j === i));
      fill();
      sway(list, [{ opacity: 0 }, { opacity: 1 }], 240);
    }));
    fill();
    return h('section', { class: 'section' }, h('div', { class: 'seasons', 'data-group': 'seasons' }, tabs), list);
  };
  const markWatched = async (body) => {
    try {
      const r = await api('/api/tv/progress/mark', { method: 'POST', body });
      toast(r.watched ? 'Marked watched' : 'Marked unwatched', r.count > 1 ? `${r.count} episodes` : '');
      await load();
      if (r.watched && body.kind === kind) answered(vs.querySelector('[data-key="watched"].seen'));
    } catch (err) { toast('Couldn\'t save that', err.message, 'bad'); }
  };
  // From a show's page: the season on screen, or all of it
  const addToPlaylist = async () => {
    if (kind === 'show') {
      const n = season != null ? season : info.episodes[0].season;
      const i = await pick({ kicker: info.title, title: 'Add to playlist', items: [`Season ${n}`, 'The whole show'] });
      if (i < 0) return;
      playlistMenu(i ? { kind: 'show', id: info.id } : { kind: 'season', id: info.id, season: n }, i ? info.title : `${info.title}, Season ${n}`);
      return;
    }
    playlistMenu({ kind, id: info.id }, kind === 'episode' ? `${info.show} · S${info.season} · E${info.number}` : info.title);
  };
  const rate = async () => {
    const n = await pickStars(info.title, info.stars);
    if (n < 0 || n === info.stars) return;
    try {
      const r = await api(`/api/tv/${kind}/${info.id}/rate`, { method: 'POST', body: { stars: n } });
      if (n >= 4 && r.rated === 1) toast('Your first rating', 'Picked for you, on Home, gets better the more you rate.');
      else toast(n ? `You gave it ${n} star${n === 1 ? '' : 's'}` : 'Rating removed', info.title);
      await load();
    } catch (err) { toast('Couldn\'t save your rating', err.message, 'bad'); }
  };
  const watchedMenu = async () => {
    const eps = info.episodes || [];
    const n = season != null ? season : eps[0].season;
    const inSeason = eps.filter((e) => e.season === n);
    const seasonDone = inSeason.every((e) => e.progress && e.progress.done);
    const showDone = eps.every((e) => e.progress && e.progress.done);
    const opts = [
      { text: `Season ${n}: mark ${seasonDone ? 'unwatched' : 'watched'}`, body: { kind: 'season', id: info.id, season: n, watched: !seasonDone } },
      { text: `Whole show: mark ${showDone ? 'unwatched' : 'watched'}`, body: { kind: 'show', id: info.id, watched: !showDone } },
    ];
    const next = eps.find((e) => e.id === info.next);
    if (next) opts.unshift({ text: `S${next.season} · E${next.number}: mark watched`, body: { kind: 'episode', id: next.id, watched: true } });
    const i = await pick({ kicker: info.title, title: 'Mark as watched', items: opts.map((o) => o.text) });
    if (i >= 0) markWatched(opts[i].body);
  };
  // The remote's Play button plays the highlighted episode without opening its page, and the menu (*) button
  // marks it watched, or unwatched if it already is
  sc.key = (k) => {
    if (k === 'play' && current && current._play && vs.contains(current)) { current._play(); return true; }
    if (k !== 'menu' || !current || !current._ep || !vs.contains(current)) return false;
    const e = current._ep;
    markWatched({ kind: 'episode', id: e.id, watched: !(e.progress && e.progress.done) });
    return true;
  };
  sc.resume = () => load(); // back from the player: fresh progress
  sc.pause = () => stopPreview(sc, bd);
  sc.close = () => stopPreview(sc, bd);
  load();
}

/* ---------- Find releases (an admin's own TV; the server checks that too) ---------- */

/** A pop-up list to pick one thing from (seasons, episodes); resolves with the index, or -1 for Back */
/** Five stars in a row: they fill up to the one the remote is on. Resolves with 1 to 5, 0 to take the rating off, or -1 for Back. */
function pickStars(title, stars) {
  return new Promise((resolve) => {
    const was = current;
    const done = (n) => { closeLayer(); resolve(n); };
    const btns = [1, 2, 3, 4, 5].map((n) => h('button', { class: 'star f', type: 'button', 'aria-label': `${n} star${n === 1 ? '' : 's'}`, onclick: () => done(n) }, icon('starred')));
    const fill = (n) => btns.forEach((b, i) => b.classList.toggle('lit', i < n));
    btns.forEach((b, i) => b.addEventListener('focused', () => fill(i + 1)));
    const off = stars ? h('button', { class: 'btn f', type: 'button', text: 'Remove my rating', onclick: () => done(0) }) : null;
    if (off) off.addEventListener('focused', () => fill(0));
    const el = h('div', { class: 'dialog', role: 'dialog' }, h('div', { class: 'box' }, h('div', { class: 'kicker', text: 'Your rating' }), h('h2', { text: title }),
      h('div', { class: 'starline', 'data-group': 'stars' }, btns), off ? h('div', { class: 'list' }, off) : null));
    el._resolve = () => resolve(-1);
    el._was = was;
    stage.append(el);
    layers.push(el);
    current = null;
    fill(stars || 3);
    focus(btns[(stars || 3) - 1]);
    starsUp(btns, stars || 3);
  });
}
function pick({ kicker = '', title, items, start = 0 }) {
  return new Promise((resolve) => {
    const was = current;
    const done = (i) => { closeLayer(); resolve(i); };
    const btns = items.map((t, i) => h('button', { class: `btn f${i === start ? ' sel' : ''}`, type: 'button', onclick: () => done(i) }, t.text || t, t.value ? h('span', { class: 'val', text: t.value }) : null, t.on ? icon('check') : null));
    btns.forEach((b) => b.addEventListener('focused', () => { if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); }));
    const el = h('div', { class: 'dialog', role: 'dialog' }, h('div', { class: 'box' },
      kicker ? h('div', { class: 'kicker', text: kicker }) : null, h('h2', { text: title }), h('div', { class: 'list picklist' }, btns)));
    el._resolve = () => resolve(-1);
    el._was = was;
    stage.append(el);
    layers.push(el);
    current = null;
    focus(btns[start] || btns[0]);
  });
}

function releasesScreen(sc, kind, id, startSeason, startEp) {
  const show_ = kind === 'show';
  const kicker = h('div', { class: 'kicker' });
  const title = h('h1', { text: '' });
  const sub = h('div', { class: 'facts' });
  const tools = h('div', { class: 'actions rel-tools', 'data-group': 'reltools', 'data-top': '' });
  const status = h('p', { class: 'rel-status' });
  const bar = h('div', { class: 'dl-bar rel-bar', hidden: true }, h('i', { class: 'bg-cyan', style: 'width:0%' }));
  const list = h('div', { class: 'eps rel-list', 'data-group': 'releases' });
  sc.el.append(h('div', { class: 'vs rel' }, h('div', { class: 'hero' }, kicker, title, sub, tools), status, bar, list,
    h('p', { class: 'dl-hint', text: 'OK on a release grabs it · Results are kept for 5 minutes' })));
  const P = { info: null, app: show_ ? 'Sonarr' : 'Radarr', season: null, ep: null, mode: '', sort: 'best', quality: 'all', job: null, seq: 0, timer: 0, searching: false };
  const seasons = () => (P.info && P.info.admin && P.info.admin.seasons) || [];
  const seasonEps = () => ((P.info && P.info.admin && P.info.admin.episodes) || []).filter((e) => e.season === P.season);
  const epCount = () => { const x = seasons().find((y) => y.number === P.season); return (x && x.want) || seasonEps().length; };
  const picked = () => (P.ep ? seasonEps().find((e) => e.id === P.ep) || null : null);
  const query = () => `?eps=${epCount()}&sort=${P.sort}&quality=${P.quality}${P.mode ? `&mode=${P.mode}` : ''}`;
  const MODES = { packs: 'Season packs', episodes: 'Episodes', all: 'All releases' };
  const SORTS = { best: 'Best first', size: 'Smallest first', age: 'Newest first' };
  const QUALITIES = [['all', 'Any quality'], ['2160', '4K only'], ['1080', '1080p only'], ['720', '720p only'], ['sd', 'SD only']];
  const cycle = (list, now) => list[(list.indexOf(now) + 1) % list.length];

  const tool = (key, text, run) => h('button', { class: 'btn f', type: 'button', 'data-key': key, text, onclick: run });
  function tools$() {
    const was = current && tools.contains(current) ? current.dataset.key : null;
    const e = picked();
    const b = [];
    if (show_ && P.season != null) {
      b.push(tool('season', `Season ${P.season}`, pickSeason));
      b.push(tool('episode', e ? `Episode ${e.number}` : 'Whole season', pickEpisode));
      if (!e) b.push(tool('mode', MODES[P.mode] || MODES.all, () => { P.mode = cycle(['packs', 'episodes', 'all'], P.mode || 'all'); refilter(); }));
    }
    b.push(tool('sort', SORTS[P.sort], () => { P.sort = cycle(['best', 'size', 'age'], P.sort); refilter(); }));
    b.push(tool('quality', QUALITIES.find((q) => q[0] === P.quality)[1], () => { P.quality = cycle(QUALITIES.map((q) => q[0]), P.quality); refilter(); }));
    b.push(tool('again', 'Search again', () => search(true)));
    tools.replaceChildren(...b);
    if (was) focus(tools.querySelector(`[data-key="${was}"]`) || b[0], { scroll: false });
  }

  async function search(fresh) {
    clearTimeout(P.timer);
    const my = ++P.seq;
    P.job = null;
    list.replaceChildren();
    const e = picked();
    if (e) P.mode = 'all';
    let body;
    if (!show_) { sub.textContent = 'Movie'; body = { kind: 'movie', id: P.info.id, fresh }; }
    else if (e) { sub.textContent = [`Season ${P.season}`, `Episode ${e.number}`, e.title].filter(Boolean).join(' · '); body = { kind: 'episode', id: e.id, fresh }; }
    else {
      const x = seasons().find((y) => y.number === P.season);
      sub.textContent = `Season ${P.season}${x && x.want ? ` · ${x.have} of ${x.want} episodes on disk` : ''}`;
      body = { kind: 'season', id: P.info.id, season: P.season, fresh };
    }
    tools$();
    waiting(0, 120);
    try { take(await api(`/api/tv/releases/search${query()}`, { method: 'POST', body }), my); } catch (err) { if (my === P.seq) failed(err.message); }
  }
  async function poll(my) {
    if (my !== P.seq || !P.job || sc.closed) return;
    try { take(await api(`/api/tv/releases/job/${P.job}${query()}`), my); } catch (err) { if (my === P.seq) failed(err.message); }
  }
  async function refilter() {
    tools$();
    if (!P.job || P.searching) return;
    const my = ++P.seq;
    try { take(await api(`/api/tv/releases/job/${P.job}${query()}`), my); } catch (err) { if (my === P.seq) failed(err.message); }
  }
  function waiting(elapsed, limit) {
    P.searching = true;
    status.className = 'rel-status';
    status.textContent = `Asking your indexers through ${P.app}… ${elapsed} s · usually 10 to 90 seconds`;
    bar.hidden = false;
    bar.firstChild.style.width = `${Math.min(95, (elapsed / (limit || 120)) * 100)}%`;
  }
  function failed(text) {
    P.searching = false;
    clearTimeout(P.timer);
    bar.hidden = true;
    status.className = 'rel-status c-red';
    status.textContent = `${text} Use Search again to try again.`;
  }
  function take(d, my) {
    if (my !== P.seq) return;
    P.job = d.job;
    if (d.status === 'searching') {
      waiting(d.elapsed, d.timeout);
      clearTimeout(P.timer);
      P.timer = setTimeout(() => poll(my), 2000);
      return;
    }
    P.searching = false;
    bar.hidden = true;
    if (d.status === 'failed') return failed(d.error || 'The search failed.');
    if (d.mode) P.mode = d.mode;
    tools$();
    const e = picked();
    const parts = [`${d.total} ${d.total === 1 ? 'release' : 'releases'}`];
    if (show_ && !e) parts.push(`${d.packs} ${d.packs === 1 ? 'season pack' : 'season packs'}`);
    if (d.matching > d.shown) parts.push(`showing the first ${d.shown} of ${d.matching}`);
    else if (d.matching < d.total) parts.push(`showing ${d.matching}`);
    status.className = 'rel-status';
    if (!d.total) status.textContent = `Your indexers have nothing for this ${e ? 'episode' : show_ ? 'season' : 'movie'} right now. Try again later, or check your indexers in ${P.app}.`;
    else if (!d.rows.length && P.mode === 'packs' && !d.packs) status.textContent = 'No season packs yet. Switch to Episodes, or pick one episode. Packs usually show up once a season has finished airing.';
    else if (!d.rows.length) status.textContent = `${parts.join(' · ')} · nothing matches these filters`;
    else status.textContent = parts.join(' · ');
    const was = current && list.contains(current) ? current.dataset.guid : null;
    list.replaceChildren(...d.rows.map(rowEl));
    if (was) { const again = [...list.children].find((r) => r.dataset.guid === was); focus(again || list.firstChild || tools.firstChild, { scroll: false }); }
    if (sc.ready) sc.ready();
  }
  function rowEl(r) {
    const size = h('span', { class: `dl-label ${r.grabbed ? 'c-green' : 'c-cyan'}`, text: r.grabbed ? 'Grabbed' : r.size });
    const el = h('button', { class: `ep dl rel-row f${r.rejected ? ' bad' : ''}`, type: 'button', 'data-guid': r.guid, onclick: () => grab(r, el, size) },
      h('div', { class: 'dl-body' },
        h('div', { class: 'dl-line' }, h('h3', { text: r.title }), h('div', { class: 'rel-size' }, size, r.perEp ? h('span', { class: 'rel-per', text: r.perEp }) : null)),
        h('div', { class: 'meta', text: r.facts }),
        r.why ? h('div', { class: `rel-why ${r.rejected ? 'c-amber' : 'c-green'}`, text: r.why }) : null));
    return el;
  }
  async function grab(r, el, size) {
    if (r.grabbed) { toast('Already grabbed', 'It\'s in Downloads.'); return; }
    const i = await ask({ kicker: 'Grab this release', title: `${r.size}${r.perEp ? ` (${r.perEp})` : ''} · ${P.info.title}`, text: r.rejected ? `${r.title}. ${r.why}.` : r.title, buttons: [r.rejected ? 'Grab anyway' : 'Grab it', 'Cancel'] });
    if (i !== 0 || P.grabbing) return;
    P.grabbing = true;
    try {
      const out = await api('/api/tv/releases/grab', { method: 'POST', body: { job: P.job, guid: r.guid, indexerId: r.indexerId } });
      r.grabbed = true;
      size.textContent = 'Grabbed';
      size.className = 'dl-label c-green';
      toast(out.message, 'It shows in Downloads in a moment.');
    } catch (err) { toast('Couldn\'t grab it', err.message, 'bad'); }
    P.grabbing = false;
    if (el.isConnected) focus(el, { scroll: false });
  }
  async function pickSeason() {
    const list_ = seasons();
    const i = await pick({ kicker: 'Pick a season', title: P.info.title, items: list_.map((x) => `Season ${x.number}${x.want ? ` · ${x.have} of ${x.want} on disk` : ''}`), start: Math.max(0, list_.findIndex((x) => x.number === P.season)) });
    if (i < 0 || list_[i].number === P.season) return;
    P.season = list_[i].number; P.ep = null; P.mode = '';
    search(false);
  }
  async function pickEpisode() {
    const eps = seasonEps();
    const items = ['Whole season', ...eps.map((e) => `Episode ${e.number}${e.title ? ` · ${e.title}` : ''} (${e.hasFile ? 'on disk' : e.aired ? 'missing' : 'not out yet'})`)];
    const i = await pick({ kicker: 'Search one episode', title: `Season ${P.season}`, items, start: P.ep ? eps.findIndex((e) => e.id === P.ep) + 1 : 0 });
    if (i < 0) return;
    if (i === 0) { if (!P.ep) return; P.ep = null; P.mode = ''; } else { if (eps[i - 1].id === P.ep) return; P.ep = eps[i - 1].id; }
    search(false);
  }

  sc.close = () => { sc.closed = true; clearTimeout(P.timer); };
  sc.pause = () => clearTimeout(P.timer);
  sc.resume = () => { if (P.searching) poll(P.seq); };
  (async () => {
    status.textContent = 'Loading…';
    // A show added a moment ago: Sonarr can take a few seconds to list its seasons
    for (let tries = 0; ; tries++) {
      try { P.info = await api(`/api/tv/${kind}/${id}`); } catch (err) { status.textContent = err.message; return; }
      if (!show_ || seasons().length || tries >= 5 || sc.closed) break;
      status.textContent = 'Sonarr is still reading this show…';
      await wait(3000);
    }
    kicker.textContent = `Find releases · ${P.app}`;
    title.textContent = P.info.title;
    if (show_) {
      const list_ = seasons();
      if (!list_.length) { status.textContent = 'Sonarr doesn\'t list any seasons for this show yet.'; tools$(); focus(focusables(sc.el)[0]); return; }
      P.season = (list_.find((x) => x.number === startSeason) || list_.find((x) => x.want > x.have) || list_[0]).number;
      if (startEp) P.ep = startEp;
    }
    await search(false);
    focus(tools.firstChild);
  })();
}

/* ---------- The player ---------- */

function caps() {
  const ms = window.MediaSource;
  const ok = (t) => { try { return (ms && ms.isTypeSupported(t)) || document.createElement('video').canPlayType(t) === 'probably'; } catch { return false; } };
  const q = new URLSearchParams();
  if (ok('video/mp4; codecs="hvc1.1.6.L120.90"') || ok('video/mp4; codecs="hev1.1.6.L120.90"')) q.set('hevc', '1');
  if (ok('video/mp4; codecs="hvc1.2.4.L120.90"')) q.set('hevc10', '1');
  if (ok('video/webm; codecs="vp9"')) q.set('vp9', '1');
  if (ok('video/mp4; codecs="av01.0.05M.08"')) q.set('av1', '1');
  if (ok('audio/mp4; codecs="ac-3"')) q.set('ac3', '1');
  if (ok('audio/mp4; codecs="ec-3"')) q.set('eac3', '1');
  q.set('maxHeight', window.screen && window.screen.height * (window.devicePixelRatio || 1) >= 2000 ? '2160' : '1080');
  return q;
}

function parseVtt(text) {
  const cues = [];
  const t = (s) => { const p = s.trim().split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const words = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (words) cues.push({ start: t(a), end: t(b.trim().split(/\s/)[0]), text: words });
  }
  return cues;
}

// Episodes that played one after another with nobody pressing a key (for "Are you still watching?")
let autoChain = 0;
// Sleep timer: { at } = a time of day to stop, { end } = after the one that's playing. The time carries on into the next episode.
const VS = { at: 0, end: false };

// The audio language they picked. It goes along to the next episode, and is forgotten when they leave the player.
let audioLang = '';
const QUALITIES = { '': 'Original', 2160: '4K', 1080: '1080p', 720: '720p', 480: '480p' }; // kept on this TV (sbtv.quality)
const CAP_SIZES = { small: 'Small', '': 'Normal', large: 'Large' };
const CAP_SCALE = { small: 0.75, '': 1, large: 1.35 };
const savedShifts = () => { try { return JSON.parse(localStorage.getItem('sbtv.capshift')) || {}; } catch { return {}; } };

function playerScreen(sc, kind, id, opts = {}) {
  soundOff(); // a video stops the music, and a book keeps its place
  const video = h('video', { playsinline: true, preload: 'auto' });
  const title = h('h1'), sub = h('div', { class: 'mono' });
  const buf = h('div', { class: 'buf' }), pos = h('div', { class: 'pos' }), knob = h('div', { class: 'knob' });
  const tNow = h('span', { text: '0:00' }), tEnd = h('span', { text: '' });
  const hint = h('div', { class: 'hint' });
  const state = h('div', { class: 'state', hidden: true });
  const mark = h('div', { class: 'state vmark', 'aria-hidden': 'true' });
  /** What a press just did, for a moment. Pausing has its own sign, which stays. */
  const flash = (what, side = '') => {
    mark.className = `state vmark ${side}`;
    mark.replaceChildren(what === 'play' ? icon('play') : what);
    if (mark._a) mark._a.cancel();
    mark._a = sway(mark, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none', offset: 0.2 }, { opacity: 1, transform: 'none', offset: 0.6 }, { opacity: 0, transform: 'scale(1.12)' }], 560, { easing: 'ease-out' });
  };
  const osd = h('div', { class: 'osd' }, h('div', { class: 'top' }, title, sub), state,
    h('div', { class: 'bottom' }, h('div', { class: 'track' }, buf, pos, knob), h('div', { class: 'times' }, tNow, tEnd), hint));
  const capLine = h('span'), cap = h('div', { class: 'cap', hidden: true }, capLine);
  const picBox = h('div', { class: 'capics' }); // picture subtitles, laid over the video
  const waitEl = h('div', { class: 'wait' }, rolling());
  sc.el.append(h('div', { class: 'player' }, video, picBox, osd, mark, cap, waitEl));
  let hls = null, plan = null, duration = 0, osdTimer = 0, saveTimer = 0, tried = false, seekTo = null, seekTimer = 0, cues = [], pics = null, picTick = 0, upNext = null, ended = false;
  let tg = null, endTogether = null, loaded = false, heading = null, tgFlash = '', tgFlashT = 0; // watching together (../together.js); heading: where the video is on its way to
  const key = `${kind}:${id}`;
  let audioPick = null, subPick = null, subOn = null, swapping = false; // what they picked in the settings (▼); subOn: the track on screen
  let capShift = Number(savedShifts()[key]) || 0; // seconds later than the file says, for this title
  const capSize = () => { const s = localStorage.getItem('sbtv.capsize') || ''; return CAP_SIZES[s] ? s : ''; };
  const dur = () => duration || (Number.isFinite(video.duration) ? video.duration : 0);

  const showOsd = (stay = false) => {
    osd.classList.remove('off');
    clearTimeout(osdTimer);
    if (!stay && !video.paused) osdTimer = setTimeout(() => osd.classList.add('off'), 4000);
  };
  const paint = () => {
    const d = dur(), at = seekTo != null ? seekTo : video.currentTime;
    const pct = d ? (at / d) * 100 : 0;
    pos.style.width = `${pct}%`;
    knob.style.left = `${pct}%`;
    try { if (video.buffered.length && d) buf.style.width = `${(video.buffered.end(video.buffered.length - 1) / d) * 100}%`; } catch { /* ignore */ }
    tNow.textContent = clock(at);
    tEnd.textContent = d ? `-${clock(d - at)}` : '';
    if (cues.length) {
      const t = video.currentTime - capShift;
      const c = cues.find((x) => t >= x.start && t <= x.end);
      cap.hidden = !c;
      if (c && capLine.textContent !== c.text) capLine.textContent = c.text;
    }
  };
  const save = (extra = {}) => {
    const d = dur();
    if (!d || ended || kind === 'extra') return Promise.resolve();
    return api('/api/tv/progress', { method: 'POST', body: { key, pos: Math.floor(heading != null ? heading : video.currentTime), dur: Math.floor(d), mode: plan ? plan.mode : 'direct', paused: video.paused, ...extra } }).catch(() => {});
  };
  const fail = (msg) => {
    waitEl.hidden = true;
    ask({ title: 'This won\'t play', text: msg, buttons: ['Back'] }).then(() => back());
  };
  // Text subtitles first, then the picture ones from Blu-ray and DVD rips
  const subTracks = () => (plan ? [...(plan.subtitles || []), ...(plan.pictures || [])] : []);
  /** Which pictures come up around here. The server reads them out of the file as it goes, so ask again until it's caught up. */
  const askPics = async (t) => {
    const me = pics;
    if (me.asking || Date.now() - me.askedAt < (me.asked < 6 ? 700 : 2500)) return;
    me.asking = true;
    me.asked += 1;
    me.askedAt = Date.now();
    try {
      const d = await api(`${me.track.url}?at=${Math.max(0, t).toFixed(1)}`);
      Object.assign(me, { box: d.box, size: d.size, dar: d.dar, since: d.since, until: d.until, cues: d.cues });
    } catch { me.askedAt = Date.now() + 10000; } finally { me.asking = false; }
  };
  function paintPics() {
    if (!pics) return;
    const t = video.currentTime - capShift;
    if (t < pics.since || t > pics.until - (pics.until < 1e6 ? 60 : 0)) askPics(t);
    let c = null, next = null;
    for (const x of pics.cues) { if (x.s > t) { next = x; break; } if (t < x.e) c = x; }
    if (next && next.s - t < 20) next.pics.forEach((x) => { if (!pics.seen.has(x[4])) { const im = new Image(); im.src = media(pics.track.base + x[4]); pics.seen.set(x[4], im); if (pics.seen.size > 8) pics.seen.delete(pics.seen.keys().next().value); } });
    const id = c ? String(c.s) : '';
    if (picBox.dataset.at === id) return;
    picBox.dataset.at = id;
    if (!c) { picBox.replaceChildren(); return; }
    // Where the disc had them: over the video's own rectangle, not the black bars
    const W = picBox.clientWidth, H = picBox.clientHeight;
    const dar = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : pics.dar;
    const vw = Math.min(W, H * dar), vh = vw / dar;
    const [bx, by, bw, bh] = pics.box;
    const sx = (vw * bw) / pics.size.w, sy = (vh * bh) / pics.size.h, left = (W - vw) / 2 + bx * vw, top = (H - vh) / 2 + by * vh;
    // Another size: they grow or shrink from the middle of the screen's width and the lowest line
    const k = CAP_SCALE[capSize()], low = Math.max(...c.pics.map((p) => top + (p[1] + p[3]) * sy));
    picBox.replaceChildren(...c.pics.map(([x, y, w, hh, name]) => h('img', { src: media(pics.track.base + name), alt: '',
      style: `left:${W / 2 - (W / 2 - left - x * sx) * k}px;top:${Math.max(0, Math.min(low - (low - top - y * sy) * k, H - hh * sy * k - 20))}px;width:${w * sx * k}px;height:${hh * sy * k}px` })));
  }
  const loadSubs = async () => {
    const want = localStorage.getItem('sbtv.subs') || '';
    const tracks = subTracks();
    const t = want === 'off' ? null : tracks.find((x) => x.url === subPick) || tracks.find((x) => x.language === want && !x.forced) || tracks.find((x) => x.language === want) || (want === '' ? tracks.find((x) => x.forced) : null);
    subOn = t || null;
    cues = [];
    cap.hidden = true;
    capLine.style.fontSize = `${Math.round(44 * CAP_SCALE[capSize()])}px`;
    pics = null;
    picBox.replaceChildren();
    picBox.dataset.at = '';
    clearInterval(picTick);
    if (!t) return;
    if (t.base) { pics = { track: t, cues: [], since: 0, until: -1, asked: 0, askedAt: 0, seen: new Map() }; picTick = setInterval(paintPics, 150); paintPics(); return; }
    try { cues = parseVtt(await (await fetch(media(t.url))).text()); } catch { cues = []; }
  };
  const pickSubs = async () => {
    const tracks = subTracks();
    if (!tracks.length) { toast('No subtitles for this one'); return true; }
    const i = await pick({ kicker: 'Subtitles', title: 'Which ones do you want?', items: ['Off', ...tracks.map((t) => t.label)].map((text, n) => ({ text, on: n === tracks.indexOf(subOn) + 1 })), start: tracks.indexOf(subOn) + 1 });
    if (i < 0 || !here()) return false;
    localStorage.setItem('sbtv.subs', i === 0 ? 'off' : tracks[i - 1].language);
    subPick = i === 0 ? null : tracks[i - 1].url;
    await loadSubs();
    return true;
  };
  /** How to play it, with what they picked in the settings */
  const askPlan = (force) => {
    const q = caps();
    if (force) q.set('force', '1');
    const want = localStorage.getItem('sbtv.quality');
    if (want) q.set('height', want);
    if (audioPick != null) q.set('audio', audioPick); else if (audioLang) q.set('alang', audioLang);
    if (opts.list) { q.set('list', opts.list); if (opts.seed) q.set('seed', opts.seed); } // so what's next comes from the playlist or collection
    return api(`/api/tv/play/${kind}/${id}?${q}`);
  };
  const take = (p) => {
    plan = p;
    duration = p.duration || 0;
    title.textContent = kind === 'movie' ? p.title : String(p.title).split(' · ')[0];
    sub.textContent = kind === 'movie' ? (p.mode === 'hls' ? 'CONVERTING' : '') : String(p.title).split(' · ').slice(1).join(' · ') + (p.mode === 'hls' ? ' · CONVERTING' : '');
    if (p.from) sub.textContent = [sub.textContent, `${p.from.title}, ${p.from.n} of ${p.from.total}`].filter(Boolean).join(' · ');
    if (p.busy) toast('The server is busy', 'It\'s converting for someone else, so this plays as it is.');
  };
  const start = async (force = false) => {
    waitEl.hidden = false;
    let p;
    try { p = await askPlan(force); } catch (err) { fail(err.message); return; }
    take(p);
    loadSubs();
    if (opts.together && !tg) { together(); return; } // the others say where it starts
    attach(tg ? heading || video.currentTime || 0 : opts.start != null ? opts.start : p.resume || 0);
  };
  /** Another quality or audio track: the old one plays on until the server says how, then the new one takes over from there */
  async function swap(undo) {
    if (swapping) { undo(); return; }
    swapping = true;
    let p;
    try { p = await askPlan(tried); } catch (err) { undo(); toast('Couldn\'t change it', err.message, 'bad'); return; } finally { swapping = false; }
    if (sc.closed || ended || (upNext && upNext.classList.contains('zz'))) return; // over by now, or the sleep timer stopped it
    const same = p.url === plan.url;
    take(p);
    if (same) return;
    waitEl.hidden = false;
    attach(heading != null ? heading : video.currentTime || 0);
  }
  function attach(at) {
    loaded = true;
    heading = at;
    const url = media(plan.url);
    if (hls) { hls.destroy(); hls = null; }
    if (plan.mode === 'hls' && !video.canPlayType('application/vnd.apple.mpegurl') && window.Hls && window.Hls.isSupported()) {
      hls = new window.Hls({ enableWorker: false, startPosition: at, maxBufferLength: 30, backBufferLength: 30 });
      hls.on(window.Hls.Events.ERROR, (_e, d) => { if (d.fatal) fail('The converted video stopped loading. Try again in a moment.'); });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else {
      video.src = url;
      if (at) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
    }
    if (!tg) video.play().catch(() => {});
  }
  video.addEventListener('loadedmetadata', () => { heading = null; paint(); });
  video.addEventListener('error', () => {
    // The TV said it could play the file as it is, then couldn't: ask SignalBox to convert it
    if (plan && plan.mode === 'direct' && !tried) { tried = true; opts = { ...opts, start: heading || video.currentTime || opts.start }; start(true); return; }
    fail('This TV couldn\'t play the video.');
  });
  video.addEventListener('waiting', () => { waitEl.hidden = false; });
  for (const e of ['play', 'pause']) video.addEventListener(e, () => { if (tg) tg.happened(e); });
  video.addEventListener('canplay', () => { if (tg) waitEl.hidden = true; });
  video.addEventListener('playing', () => { waitEl.hidden = true; state.hidden = true; showOsd(); });
  video.addEventListener('pause', () => { state.replaceChildren(icon('pause')); if (state.hidden) { state.hidden = false; sway(state, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], 160); } showOsd(true); save(); });
  video.addEventListener('timeupdate', paint);
  video.addEventListener('progress', paint);

  /* ----- Watching together ----- */
  const goTo = (t) => { if (tg) tg.seek(t); else video.currentTime = t; };
  const playPause = () => { if (tg) tg.toggle(); else if (video.paused) video.play().catch(() => {}); else video.pause(); };
  function together() {
    const people = h('div', { class: 'tgp' }), code = h('b', { class: 'mono' }), what = h('p');
    const panel = h('div', { class: 'tgcard' }, h('h2', { text: 'Watching together' }), people, h('div', { class: 'tgc' }, h('span', { text: 'Code' }), code), what);
    const note = h('div', { class: 'tgnote', hidden: true });
    let tap = false;
    sc.el.querySelector('.player').append(panel, note);
    const word = (p) => (p.state === 'loading' ? 'Loading' : p.state === 'away' ? 'Put the phone away' : p.state === 'ended' ? 'Finished' : 'Ready');
    const paintRoom = () => {
      const v = tg && tg.view();
      if (!v) return;
      const held = v.waiting.length ? `Waiting for ${v.waiting.length > 2 ? `${v.waiting.length} people` : v.waiting.join(' and ')}…` : '';
      note.textContent = [tgFlash, tap ? 'Press OK to join in' : v.started ? held : ''].filter(Boolean).join(' · ');
      note.hidden = !note.textContent;
      panel.hidden = v.started;
      code.textContent = v.code;
      people.replaceChildren(...v.people.map((p) => h('div', { class: 'tgr' }, h('b', { text: p.me ? `${p.name} (you)` : p.name }), h('span', { text: word(p) }))), ...v.invited.map((p) => h('div', { class: 'tgr' }, h('b', { text: p.name }), h('span', { text: 'Asked' }))));
      what.textContent = held || (v.people.length > 1 ? 'Press OK to start for everyone.' : 'They can open the invitation on their Home, or type this code under Watch together on the web. Press OK to start for everyone.');
      if (!v.started) { waitEl.hidden = true; state.hidden = true; }
    };
    tg = watchTogether({
      call: (p, body, keepalive) => api(`/api/tv${p}`, body ? { method: 'POST', body, keepalive } : {}),
      code: opts.together, me: opts.me || '',
      // LG and Samsung TVs drop the sound for a moment when the speed changes, so the others follow them instead
      loose: /Web0S|webOS|Tizen/i.test(navigator.userAgent) || !!(shell && /^(lg|samsung)$/.test(shell.platform || '')),
      video: {
        key, dur, now: () => (heading != null ? heading : video.currentTime || 0), loaded: () => loaded,
        ready: () => loaded && heading == null && !video.seeking && video.readyState >= 3,
        paused: () => video.paused, ended: () => video.ended,
        play: () => video.play(), pause: () => video.pause(), rate: (x) => { video.playbackRate = x; },
        jump: (t) => { if (loaded && heading == null) video.currentTime = t; else if (loaded) heading = t; else attach(t); },
      },
      on: {
        room: paintRoom,
        note: (text) => { tgFlash = text; clearTimeout(tgFlashT); tgFlashT = setTimeout(() => { tgFlash = ''; paintRoom(); }, 3500); paintRoom(); showOsd(); },
        item: (v) => {
          // The others go on to the next one, but this one is to stop after the credits
          if (VS.end && nearEnd()) { tg.leave(); endTogether(); toast('The others went on', 'It stops here after this one.'); if (video.paused && !video.ended) video.play().catch(() => {}); return; }
          onward = true;
          const me = v.me; tg.stop(); tg = null; clearInterval(upTick); replace(playerScreen, v.kind, v.id, { together: opts.together, me });
        },
        tap: (on) => { tap = on; paintRoom(); },
        over: (text) => { endTogether(); toast('Watching together ended', text); if (!loaded) attach(0); },
      },
    });
    endTogether = () => { tg = null; panel.remove(); note.remove(); paintHint(); };
    paintHint();
    tg.begin().then(paintRoom, (err) => { tg = null; fail(err.message); });
  }
  const askMore = async () => {
    try {
      const v = tg.view();
      const rest = (await api('/api/tv/together')).friends.filter((f) => !v.people.some((p) => p.uid === f.id));
      const i = await ask({ kicker: `Code ${v.code}`, title: rest.length ? 'Who do you want to ask?' : 'Everyone you can ask is here', text: rest.length ? '' : 'Anyone else can join with the code.', buttons: rest.length ? rest.map((f) => f.name) : ['OK'] });
      if (tg && rest[i]) { await tg.invite(rest[i].id); toast(`Asked ${rest[i].name}`); }
    } catch (err) { toast('Couldn\'t ask', err.message, 'bad'); }
  };

  // Skip intro / Skip credits, and Up next when the credits start (or 20 seconds before the end)
  const skipBtn = h('div', { class: 'skipbtn', hidden: true });
  sc.el.querySelector('.player').append(skipBtn);
  let skipTo = null, autoSkipped = false, upShown = false, upTick = 0;
  const prefs = () => (plan && plan.prefs) || { skipIntro: 'button', skipCredits: 'button', autoplay: true, askAfter: 3 };
  const doSkip = () => {
    if (skipTo === 'end') { video.pause(); finish(); } else if (skipTo != null) { goTo(skipTo); showOsd(); }
    skipBtn.hidden = true;
    skipTo = null;
  };
  video.addEventListener('timeupdate', () => {
    if (!plan || seekTo != null || layers.length) return; // not under a list they have open
    askMarkers();
    const mk = plan.markers || {}, pf = prefs(), t = video.currentTime, d = dur();
    const intro = mk.intro && pf.skipIntro !== 'off' && t >= mk.intro.start && t < mk.intro.end - 1 ? mk.intro : null;
    if (intro && pf.skipIntro === 'auto' && !autoSkipped) { autoSkipped = true; goTo(intro.end); toast('Skipped the intro'); return; }
    const credits = !plan.next && mk.credits && pf.skipCredits !== 'off' && t >= mk.credits.start && t < d - 3;
    if (credits && pf.skipCredits === 'auto' && !autoSkipped) { autoSkipped = true; video.pause(); finish(); return; }
    skipTo = intro ? intro.end : credits ? 'end' : null;
    if (skipTo != null) { skipBtn.textContent = intro ? 'Skip intro' : 'Skip credits'; skipBtn.hidden = false; } else skipBtn.hidden = true;
    if (plan.next && !upShown && !VS.end && d && (mk.credits || d > 120) && t >= (mk.credits ? mk.credits.start : d - 20) && t < d - 1) { upShown = true; showUpNext(false); }
  });
  // The server may still have been looking for the intro and credits when this started: ask again now and then
  let markAt = Date.now(), markWait = 30;
  function askMarkers() {
    if ((plan.markers && !plan.markers.old) || !markWait || (kind !== 'episode' && kind !== 'movie') || Date.now() - markAt < markWait * 1000) return;
    markAt = Date.now();
    if (markWait < 240) markWait *= 2;
    const mine = plan;
    api(`/api/tv/markers/${kind}/${id}`).then((r) => { if (!r.on) markWait = 0; if (r.markers) mine.markers = r.markers; }, () => {});
  }
  const nextName = (n) => n.label || `S${n.season} · E${n.number} · ${n.title || ''}`;
  const goNext = (auto) => {
    onward = true;
    clearInterval(upTick);
    autoChain = auto ? autoChain + 1 : 0;
    if (tg) { tg.next(plan.next.kind || 'episode', plan.next.id); return; } // it opens for everyone
    const { list, seed } = plan.from ? opts : {};
    replace(playerScreen, plan.next.kind || 'episode', plan.next.id, { list, seed });
  };
  function showUpNext(atEnd) {
    const next = plan && plan.next;
    if (!next) return;
    dropCard();
    const pf = prefs();
    if (pf.askAfter > 0 && autoChain >= pf.askAfter) {
      if (!atEnd) { upNext = null; return; }
      upNext = h('div', { class: 'upnext' }, h('div', { class: 'kicker', text: 'Are you still watching?' }), h('h3', { text: `Up next: ${nextName(next)}` }),
        h('div', { class: 'actions', style: 'margin:0' }, h('button', { class: 'btn primary f', type: 'button', text: 'Keep watching', onclick: () => goNext(false) }),
          h('button', { class: 'btn f', type: 'button', text: 'I\'m done', onclick: () => back() })));
      sc.el.querySelector('.player').append(upNext);
      focus(upNext.querySelector('.btn'));
      return;
    }
    let n = pf.autoplay ? (atEnd ? 5 : Math.max(5, Math.min(15, Math.round(dur() - video.currentTime)))) : null;
    const count = h('span');
    const bar = h('div', { class: 'upbar' }, h('i', { style: n != null ? `animation-duration:${n}s` : 'display:none' }));
    upNext = h('div', { class: 'upnext' },
      h('div', { class: 'upimg' }, next.still ? h('img', { src: next.still, alt: '' }) : null, bar),
      h('div', { class: 'uptext' }, h('div', { class: 'kicker' }, 'Up next', count), h('h3', { text: nextName(next) }),
        h('div', { class: 'actions', style: 'margin:0' }, h('button', { class: 'btn primary f', type: 'button', text: 'Play now', onclick: () => goNext(false) }),
          h('button', { class: 'btn f', type: 'button', text: atEnd ? 'Back' : 'Watch credits', onclick: () => { dropCard(); if (atEnd) back(); } }))));
    sc.el.querySelector('.player').append(upNext);
    focus(upNext.querySelector('.btn'));
    if (n != null) {
      count.textContent = ` in ${n}`;
      upTick = setInterval(() => {
        if (!upNext || !upNext.isConnected || screens[screens.length - 1] !== sc) { clearInterval(upTick); upTick = 0; return; }
        n -= 1; count.textContent = ` in ${Math.max(0, n)}`;
        if (n <= 0) goNext(true);
      }, 1000);
    }
  }
  async function finish() {
    await save({ pos: Math.floor(dur()), done: true });
    ended = true;
    while (layers.length) closeLayer();
    if (VS.end) { sleepStop(true); return; }
    const next = plan && plan.next;
    if (!next) { back(); return; }
    showUpNext(true);
  }
  video.addEventListener('ended', finish);

  /* ----- Sleep timer ----- */
  let onward = false, warned = false, faded = false; // onward: leaving for the next episode, so "after this episode" goes along
  function dropCard() { clearInterval(upTick); upTick = 0; if (upNext) upNext.remove(); upNext = null; }
  const nearEnd = () => { const d = dur(), mk = (plan && plan.markers) || {}; return !!d && video.currentTime >= (mk.credits ? mk.credits.start : d - 20); };
  const sleepMins = () => Math.max(1, Math.ceil((VS.at - Date.now()) / 60000));
  const here = () => screens[screens.length - 1] === sc && !ended;
  const last = kind === 'episode' || kind === 'movie' ? `After this ${kind}` : '';
  function paintHint() {
    const on = VS.at ? ` (stops in ${sleepMins()} min)` : VS.end && last ? ` (stops ${last.toLowerCase()})` : '';
    const text = `OK pause · ◀ ▶ skip · ▲ subtitles · ▼ settings${on} · Back to leave`;
    if (hint.textContent !== text) hint.textContent = text;
  }
  /* ----- Settings (▼) ----- */
  // Each of these opens a list, and says whether something was picked: with Back it returns to the settings
  async function pickQuality() {
    const i = await pick({ kicker: 'Quality', title: 'A lower one needs less Wi-Fi', items: plan.qualities.map((x) => ({ text: x.label, on: x.height === plan.quality })), start: Math.max(0, plan.qualities.findIndex((x) => x.height === plan.quality)) });
    const x = plan.qualities[i];
    if (!x || !here()) return false;
    const was = localStorage.getItem('sbtv.quality') || '';
    localStorage.setItem('sbtv.quality', x.height || '');
    if (x.height !== plan.quality) swap(() => localStorage.setItem('sbtv.quality', was));
    return true;
  }
  async function pickAudio() {
    const list = plan.audioTracks;
    const i = await pick({ kicker: 'Audio', title: 'Which one do you want to hear?', items: list.map((x) => ({ text: x.label, on: x.n === plan.audio })), start: Math.max(0, list.findIndex((x) => x.n === plan.audio)) });
    if (!list[i] || !here()) return false;
    if (list[i].n === plan.audio) return true;
    const was = [audioPick, audioLang];
    audioPick = list[i].n;
    audioLang = list[i].language || '';
    swap(() => { [audioPick, audioLang] = was; });
    return true;
  }
  const shiftWord = (s) => (s ? `${Math.abs(s)} second${Math.abs(s) === 1 ? '' : 's'} ${s > 0 ? 'later' : 'earlier'}` : 'As they are');
  async function pickShift() {
    const all = Array.from({ length: 49 }, (_x, n) => (n - 24) / 2);
    const i = await pick({ kicker: 'Subtitle timing', title: 'Early or late? Move them', items: all.map((s) => ({ text: shiftWord(s), on: s === capShift })), start: Math.max(0, all.indexOf(capShift)) });
    if (i < 0 || !here()) return false;
    capShift = all[i];
    const { [key]: _old, ...rest } = savedShifts();
    localStorage.setItem('sbtv.capshift', JSON.stringify(Object.fromEntries([...(capShift ? [[key, capShift]] : []), ...Object.entries(rest)].slice(0, 200))));
    picBox.dataset.at = '';
    paint();
    return true;
  }
  async function pickSize() {
    const ids = Object.keys(CAP_SIZES).sort((a, b) => CAP_SCALE[a] - CAP_SCALE[b]);
    const i = await pick({ kicker: 'Subtitle size', title: 'How big should they be?', items: ids.map((x) => ({ text: CAP_SIZES[x], on: x === capSize() })), start: ids.indexOf(capSize()) });
    if (i < 0 || !here()) return false;
    localStorage.setItem('sbtv.capsize', ids[i]);
    capLine.style.fontSize = `${Math.round(44 * CAP_SCALE[ids[i]])}px`;
    picBox.dataset.at = '';
    return true;
  }
  async function menu() {
    for (let at = ''; plan && here() && !upNext;) { // upNext: the sleep timer stopped it under this
      const track = plan.audioTracks && plan.audioTracks.find((x) => x.n === plan.audio);
      const lines = [
        plan.qualities && plan.qualities.length > 1 ? ['Quality', (plan.qualities.find((x) => x.height === plan.quality) || plan.qualities[0]).label, pickQuality] : null,
        plan.audioTracks && plan.audioTracks.length > 1 ? ['Audio', track ? track.label : '', pickAudio] : null,
        subTracks().length ? ['Subtitles', subOn ? subOn.label : 'Off', pickSubs] : null,
        subOn ? ['Subtitle timing', shiftWord(capShift), pickShift] : null,
        subOn ? ['Subtitle size', CAP_SIZES[capSize()], pickSize] : null,
        ['Sleep timer', VS.at ? `${sleepMins()} min` : VS.end && last ? last : 'Off', sleepMenu],
        tg && tg.view() ? ['Ask someone to watch along', '', async () => { await askMore(); return true; }] : null,
      ].filter(Boolean);
      if (lines.length === 1) { sleepMenu(); return; } // nothing else to set for this one
      const i = await pick({ kicker: plan.now || 'While it plays', title: 'Settings', items: lines.map(([text, value]) => ({ text, value })), start: Math.max(0, lines.findIndex((l) => l[0] === at)) });
      if (!lines[i] || !here()) return;
      at = lines[i][0];
      if (await lines[i][2]()) return;
    }
  }
  async function sleepMenu() {
    const set = (at, end) => () => {
      VS.at = at; VS.end = end; warned = false;
      paintHint();
      showOsd(video.paused);
      toast(at ? `Stops in ${sleepMins()} minutes` : end ? `Stops ${last.toLowerCase()}` : 'Sleep timer is off');
    };
    const lines = [
      VS.at ? ['15 more minutes', () => set(VS.at + 15 * 60000, false)()] : null,
      VS.at || VS.end ? ['Turn it off', set(0, false)] : null,
      ...[15, 30, 45, 60, 90].map((n) => [`${n} minutes`, () => set(Date.now() + n * 60000, false)()]),
      last ? [last, set(0, true)] : null,
    ].filter(Boolean);
    const i = await pick({ kicker: 'Sleep timer', title: VS.at ? `Stops in ${sleepMins()} min` : VS.end && last ? `Stops ${last.toLowerCase()}` : 'When should it stop?', items: lines.map((l) => l[0]) });
    if (!lines[i] || !here()) return false;
    lines[i][1]();
    return true;
  }
  function sleepTick() {
    paintHint();
    const left = VS.at ? (VS.at - Date.now()) / 1000 : Infinity;
    if (faded && (left > 8 || video.paused)) { faded = false; video.volume = 1; }
    if (left > 60) return;
    if (left > 0) {
      if (!warned && (!video.paused || upTick)) { warned = true; toast('Stopping in a minute', 'The sleep timer is under Settings (press down).'); }
      if (left <= 8 && !video.paused) { faded = true; video.volume = Math.max(0.05, left / 8); }
      return;
    }
    if (upTick || !video.paused) sleepStop(ended);
    // It ran out while they had it paused. Still loading, or waiting for the others, isn't that: then it stops once it plays.
    else if (left < -60 || (loaded && heading == null && !(tg && tg.view() && !tg.view().paused))) { VS.at = 0; }
  }
  function sleepStop(atEnd) {
    VS.at = 0;
    VS.end = false;
    dropCard();
    while (layers.length) closeLayer();
    if (tg && endTogether) { tg.leave(); endTogether(); } // the others carry on
    video.pause();
    upShown = true; // not over this card; it comes back when they keep watching
    const next = plan && plan.next;
    // It stays here: on the page behind this, a trailer would start
    upNext = h('div', { class: 'upnext zz' }, h('div', { class: 'uptext' }, h('div', { class: 'kicker', text: 'Sleep timer' }), h('h3', { text: atEnd ? `Stopped ${last.toLowerCase()}` : `Paused at ${clock(video.currentTime)}` }),
      h('div', { class: 'actions', style: 'margin:0' },
        atEnd && !next ? null : h('button', { class: 'btn primary f', type: 'button', text: atEnd ? 'Play the next one' : 'Keep watching', onclick: () => { if (atEnd) goNext(false); else { dropCard(); video.play().catch(() => {}); } } }),
        h('button', { class: 'btn f', type: 'button', text: 'I\'m done', onclick: () => back() }))));
    sc.el.querySelector('.player').append(upNext);
    focus(upNext.querySelector('.btn'));
    paintHint();
  }
  video.addEventListener('playing', () => { if (upNext && upNext.classList.contains('zz')) { dropCard(); upShown = false; } });
  if (VS.at && VS.at < Date.now() - 60000) VS.at = 0; // ran out while nothing was playing
  const sleepTimer = setInterval(sleepTick, 250);
  const skip = (by) => {
    const d = dur();
    if (!d) return;
    flash(by < 0 ? `−${-by}` : `+${by}`, by < 0 ? 'l' : 'r');
    seekTo = Math.max(0, Math.min(d - 2, (seekTo != null ? seekTo : video.currentTime) + by));
    paint();
    showOsd();
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => { goTo(seekTo); seekTo = null; }, 600);
  };
  sc.key = (k) => {
    autoChain = 0; // someone's there
    if (upNext && upNext.isConnected) {
      if (k === 'left' || k === 'right') { move(k); return true; }
      return false;
    }
    if (k === 'ok' && !skipBtn.hidden) { doSkip(); return true; }
    if (k === 'ok' || k === 'play') { if (loaded || video.currentTime > 0) { if (video.paused) flash('play'); } playPause(); showOsd(); return true; }
    if (k === 'left' || k === 'rew') { skip(-10); return true; }
    if (k === 'right' || k === 'ff') { skip(30); return true; }
    if (k === 'up') { pickSubs(); return true; }
    if (k === 'down') { if (tg && tg.view() && !tg.view().started) askMore(); else menu(); return true; }
    return false;
  };
  sc.back = () => { save(); return false; };
  sc.close = () => {
    sc.closed = true;
    if (!onward) { VS.end = false; audioLang = ''; }
    clearInterval(sleepTimer);
    clearInterval(saveTimer); clearInterval(picTick); clearTimeout(osdTimer); clearTimeout(seekTimer); clearInterval(upTick);
    clearTimeout(tgFlashT);
    if (tg) tg.leave();
    if (!ended) save();
    if (hls) hls.destroy();
    video.removeAttribute('src');
    try { video.load(); } catch { /* ignore */ }
  };
  saveTimer = setInterval(() => { if (!video.paused) save(); }, 10000);
  paintHint();
  showOsd(true);
  start();
}

boot();
