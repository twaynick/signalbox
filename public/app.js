// SignalBox web app. Plain JavaScript, no build step.
// Every bit of text from a service goes in with textContent, never as HTML.

import { Terminal } from './term.js';
import { watchTogether } from './together.js';
import { answered, carry, catchUp, closeGap, fadeIn, glow, grow, growDetails, growPoster, leave, move, posterOf, returnPoster, ring, slideTo, spot, starsUp, still } from './motion.js';

/* ================= Helpers ================= */

const app = document.getElementById('app');
const S = { me: null, connected: {}, bar: [], version: '', timers: [], lastStates: new Map(), health: null };

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v; // CSSOM, which the strict CSP allows (style attributes it doesn't)
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  add(el, kids);
  return el;
}
function add(el, ...kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
/** Keeps a dashboard card as tall as it was while `fn` swaps what's in it. If the browser measures the page while a card is
 *  empty, the page is too short for where you are near the bottom, and it moves you up for good (Safari on iPhone did). A button that's used again and again goes in with a wrapper made once: taken out of its old one
 *  while the new rows are being made, it would leave the card shorter too early. */
function steady(el, fn) {
  if (!el.isConnected || !el.closest('.card-in, .hero')) return fn();
  const was = el.style.minHeight;
  el.style.minHeight = `${el.getBoundingClientRect().height}px`;
  try { return fn(); } finally { el.style.minHeight = was; }
}
const clear = (el, ...kids) => steady(el, () => { el.replaceChildren(); return add(el, kids); });
/** Like clear(), for lists that are fetched again every few seconds: when nothing changed, the page isn't touched.
 *  Swapping a card for an identical one can move the page under someone who's scrolling (Safari 27 and later).
 *  `data` is what the rows were made from, so buttons never keep working on an older answer. */
function refill(el, data, ...kids) {
  const next = add(document.createElement('div'), kids);
  // Compared with what was last drawn, not with the page: a poster that didn't load has turned into initials there
  const key = `${JSON.stringify(data)}\n${next.innerHTML}`;
  const last = el._drawn;
  if (last && last.key === key && last.first === el.firstChild) return el;
  steady(el, () => el.replaceChildren(...next.childNodes));
  el._drawn = { key, first: el.firstChild };
  return el;
}

async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-SignalBox'] = '1';
  const res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', keepalive });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && !['/login', '/setup', '/state'].includes(path)) {
    S.me = null;
    stopTimers();
    renderLogin('You were signed out. Please sign in again.');
    throw new Error('Signed out');
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Something went wrong (${res.status})`), { data, status: res.status });
  return data;
}

function every(ms, fn) {
  fn();
  const t = setInterval(() => { if (!document.hidden) fn(); }, ms);
  S.timers.push(t);
}
// One listener for the phone menu's More sheet: a tap anywhere else, or Escape, closes it
document.addEventListener('click', (e) => { if (S.more && !S.more.sheet.hidden && !S.more.sheet.contains(e.target)) S.more.close(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.more && !S.more.sheet.hidden) S.more.close(); });
// "/" anywhere (but in a text box or the player) opens Search, like Plex and most sites
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || !S.me) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (/^#\/(watch|offline\/|read)/.test(location.hash) || document.querySelector('.phview')) return;
  e.preventDefault();
  const box = document.getElementById('search-all');
  if (box) { box.focus(); box.select(); } else location.hash = '#/search';
});
function stopTimers() { S.timers.forEach(clearInterval); S.timers = []; }

function toast(text, sub, kind = 'ok') {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast${kind === 'err' ? ' err' : ''}` },
    h('span', { class: 'ic', 'aria-hidden': 'true', text: kind === 'err' ? '!' : '✓' }),
    h('div', null, h('div', { text }), sub ? h('div', { class: 'muted', style: 'font-size:13px', text: sub }) : null));
  box.append(t);
  setTimeout(() => leave(t, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(12px)' }], 200), kind === 'err' ? 7000 : 5000);
}

/** Takes a pop-up away once it has faded out (dialog.sheet in app.css). A browser that can't do that hides it at once. */
function takeAway(dlg) {
  if (still() || !dlg.getAnimations || !dlg.getAnimations().length) { dlg.remove(); return; }
  dlg.setAttribute('aria-hidden', 'true');
  setTimeout(() => dlg.remove(), 200);
}

const fmtBytes = (b) => { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(4, Math.floor(Math.log(b) / Math.log(1024))); return `${(b / 1024 ** i).toFixed(i >= 3 ? 1 : 0)} ${u[i]}`; };
const fmtSpeed = (bps) => { const mb = (bps || 0) / 1048576; return mb >= 1 ? [mb.toFixed(1), 'MB/s'] : [Math.round((bps || 0) / 1024), 'KB/s']; };
const fmtLeft = (s) => { if (s == null) return ''; if (s < 60) return '<1 min'; const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const hr = Math.round(m / 60); if (hr < 24) return `${hr} h ago`; const d = Math.round(hr / 24); if (d < 60) return d === 1 ? 'yesterday' : `${d} days ago`; return d < 700 ? `${Math.round(d / 30.4)} months ago` : `${Math.round(d / 365)} years ago`; };
const whenDay = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const whenTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const initials = (t) => String(t || '?').replace(/^(the|a|an)\s+/i, '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
/** Is this page open on the home network? Then the services' LAN addresses work; away from home, use their remote addresses. */
function atHome() {
  const host = location.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || /\.(local|lan|home|internal|home\.arpa)$/.test(host) || (!host.includes('.') && !host.includes(':'))) return true;
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (ip) { const a = Number(ip[1]); const b = Number(ip[2]); return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31); }
  return /^(fc|fd|fe80:)/.test(host);
}
/** The address to open a service at from here: the LAN one at home, the remote one away (falling back to whichever is set). */
const pickUrl = (local, remote) => (atHome() ? local || remote : remote || local) || null;
const SAFE_IMG = /^(\/api\/img\/|\/api\/music\/cover\/|https:\/\/image\.tmdb\.org\/|https:\/\/artworks\.thetvdb\.com\/|https:\/\/static\.tvmaze\.com\/)/;

function poster(src, title, cls = '', fallback = null) {
  const box = h('div', { class: `poster ${cls}`, 'aria-hidden': 'true' });
  if (src && SAFE_IMG.test(src)) {
    const img = fadeIn(h('img', { src, alt: '', loading: 'lazy' }));
    // A broken picture (TheTVDB has some) falls back to the show's own poster, then to initials
    img.addEventListener('error', () => {
      if (fallback && fallback !== src && SAFE_IMG.test(fallback) && img.dataset.fell !== '1') { img.dataset.fell = '1'; img.src = fallback; return; }
      clear(box, initials(title));
    });
    box.append(img);
  } else box.append(initials(title));
  return box;
}
const AVATARS = ['robot', 'ghost', 'cat', 'bear', 'fox', 'owl', 'alien', 'rocket', 'planet', 'star', 'bolt', 'headphones', 'popcorn', 'gamepad', 'crown', 'leaf'];
// Colours people can put behind their picture or letter (same list on the server and the TV apps)
const AVATAR_BGS = [['cyan', 'Cyan', '#2ee6ff', '#0062e6'], ['blue', 'Blue', '#4f8cff', '#1e3a8a'], ['violet', 'Violet', '#b9a3ff', '#6a2fd6'], ['pink', 'Pink', '#ff6be0', '#a21caf'],
  ['red', 'Red', '#ff6b84', '#b4183a'], ['orange', 'Orange', '#ff9a3d', '#d9480f'], ['amber', 'Amber', '#ffd04d', '#c2570c'], ['lime', 'Lime', '#a8ea6a', '#0f9b62'],
  ['green', 'Green', '#3df5b0', '#047857'], ['teal', 'Teal', '#2dd4bf', '#0b6e64'], ['brown', 'Brown', '#d39b6a', '#7a4524'], ['slate', 'Slate', '#8a9bb5', '#2a3547']];
const bgCss = (bg) => { const c = AVATAR_BGS.find((x) => x[0] === bg); return c ? `radial-gradient(circle at 30% 18%, rgba(255,255,255,.28), rgba(255,255,255,0) 41%), linear-gradient(135deg, ${c[2]}, ${c[3]})` : null; };
function avatar(name, color, size = 30, pic = null, bg = null) {
  const sz = `width:${size}px;height:${size}px`;
  const back = bgCss(bg);
  if (pic && AVATARS.includes(pic)) {
    if (!back) return h('img', { class: 'avatar pic', src: `/avatars/${pic}.svg`, alt: '', width: size, height: size, style: sz });
    return h('span', { class: 'avatar pic', style: `background:${back};${sz}`, 'aria-hidden': 'true' }, h('img', { src: `/avatars/line/${pic}.svg`, alt: '', width: size, height: size }));
  }
  return h('span', { class: 'avatar', style: `background:${back || (/^#[0-9a-f]{6}$/i.test(color || '') ? color : '#8798ad')};${sz}`, 'aria-hidden': 'true', text: initials(name).slice(0, 1) });
}
/** A profile picture moves for a moment (2.4 s) when it's pointed at, reached with Tab, tapped or just picked. The moving
    drawing (/avatars/move/) starts and ends on the still one, so it takes its place and gives it back without a jump. */
const moves = new Map();
let moveNo = 0;
async function movePic(el) {
  const img = el && (el.matches('img') ? el : el.querySelector('img'));
  const at = img && /^\/avatars\/((?:line\/)?[a-z]+)\.svg$/.exec(img.getAttribute('src') || '');
  if (!at || img.dataset.moving || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const still = img.getAttribute('src');
  img.dataset.moving = '1';
  try {
    if (!moves.has(at[1])) {
      const r = await fetch(`/avatars/move/${at[1]}.svg`);
      if (!r.ok) throw new Error('no moving one');
      moves.set(at[1], await r.text());
    }
    // A new address every time: a browser goes on with a picture it already has, so the second play would start at its end
    const src = `data:image/svg+xml,${encodeURIComponent(`${moves.get(at[1])}<!--${++moveNo}-->`)}`;
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = src; });
    await new Promise((ok) => setTimeout(ok, 2500));
  } catch { /* offline: it just stays still */ }
  img.onload = img.onerror = null;
  if (img.getAttribute('src') !== still) img.src = still;
  delete img.dataset.moving;
}
const picIn = (e) => { const el = e.target.closest && e.target.closest('.avatar.pic, .pic-pick, .me'); return el && !(e.relatedTarget && el.contains(e.relatedTarget)) ? el : null; };
document.addEventListener('pointerover', (e) => { const el = picIn(e); if (el) movePic(el); });
document.addEventListener('focusin', (e) => { const el = picIn(e); if (el && el.matches(':focus-visible')) movePic(el); });
function bar(pct, color = 'var(--cyan)', big = false) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return h('div', { class: `trk${big ? ' big' : ''}`, role: 'progressbar', 'aria-valuenow': String(p), 'aria-valuemin': '0', 'aria-valuemax': '100' },
    h('i', { style: `width:${p}%;background:${color};box-shadow:0 0 10px ${color}` }));
}
function busy(btn, on, label) {
  if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; clear(btn, h('span', { class: 'spin', 'aria-hidden': 'true' }), label || btn.textContent); }
  else { btn.disabled = false; clear(btn, label || btn.dataset.label || ''); }
}
function msg(box, text, kind = 'err') { clear(box, text ? h('div', { class: `msg ${kind}`, role: kind === 'err' ? 'alert' : 'status', text }) : null); }

const logo = () => h('img', { src: 'logo.svg', width: 30, height: 30, alt: '' });
// The logo with its wave rolling, wherever something is loading (buttons and to-do steps keep the small ring)
const rolling = (px = 24) => h('img', { class: 'roll', src: 'loading.svg', width: px, height: px, alt: '' });
const wordmark = () => h('span', { class: 'word' }, h('span', { class: 's', text: 'SIGNAL' }), h('span', { class: 'b', text: 'BOX' }));

/* Watchlist state → color */
const STATE_COLOR = {
  downloading: 'var(--cyan)', partial: 'var(--cyan)', unpacking: 'var(--violet)', importing: 'var(--green)', ready: 'var(--green)', queued: '#5fb8c9',
  waiting: 'var(--amber)', searching: 'var(--amber)', unreleased: 'var(--muted)', paused: 'var(--muted)', unknown: 'var(--muted)',
  stuck: 'var(--red)', denied: 'var(--red)', missing: 'var(--red)',
};

/* ================= Start ================= */

async function boot() {
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
  let st;
  try {
    st = await api('/state');
  } catch (err) {
    // No connection: what's downloaded on this device still plays
    if (offlineList().length || offStored().length) { S.offline = true; await offlineSettle().catch(() => {}); window.addEventListener('hashchange', offlineRoute); offlineRoute(); return; }
    clear(app, h('div', { class: 'gate' }, h('div', { class: 'card' }, h('h1', { text: 'Can\'t reach SignalBox' }), h('p', { class: 'sub', text: err.message }))));
    return;
  }
  S.version = st.version;
  if (st.setup) return renderSetup();
  if (!st.user) return renderLogin(location.pathname === '/link' && !location.hash ? 'Sign in to link your TV.' : undefined);
  await loadMe();
  await window.sbDrawn;
  route();
  offlineSync();
  pushSync();
}

async function loadMe() {
  const d = await api('/me');
  S.me = d.user;
  S.connected = d.connected;
  S.photos = !!d.photos;
  S.immich = !!d.immich; // this person's own Immich library
  S.version = d.version;
  S.canConvert = !!d.canConvert;
  S.play = d.play || null;
  S.bar = d.bar || [];
  S.logos = !!d.logos;
  S.discover = d.discover !== false;
  S.dash = { order: [], hidden: [], cards: {}, guide: 'open', ...d.dashboard };
  setTheme(d.theme);
  setLetters(d.letters);
  S.welcome = !!d.welcome;
  offlineResume();
}

// The colour theme is the person's own (their TV follows it too); kept locally as well so the page doesn't flash cyan first
const THEMES = [['cyan', 'Cyan', '#00e5ff'], ['amber', 'Amber', '#ffb020'], ['green', 'Green', '#00ff9d'], ['violet', 'Violet', '#a78bfa'], ['pink', 'Pink', '#ff4fd8']];
function setTheme(t) {
  const name = THEMES.some((x) => x[0] === t) ? t : 'cyan';
  if (name === 'cyan') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = name;
  try { localStorage.setItem('sb.theme', name); } catch { /* private mode */ }
}
try { setTheme(localStorage.getItem('sb.theme')); } catch { /* private mode */ }

// The lettering is their own too: the small spaced-out capitals, or normal words (html[data-letters] in app.css)
const LETTERS = [['classic', 'SignalBox', 'Small spaced-out capitals'], ['plain', 'Everyday', 'Normal words, a little bigger'], ['system', 'Your device\'s font', 'Normal words, in the font this device uses']];
function setLetters(t) {
  const name = LETTERS.some((x) => x[0] === t) ? t : 'classic';
  document.documentElement.dataset.letters = name;
  try { localStorage.setItem('sb.letters', name); } catch { /* private mode */ }
}
try { setLetters(localStorage.getItem('sb.letters')); } catch { /* private mode */ }

window.addEventListener('hashchange', () => { if (S.me) route(true); });

/* Back and forward put a page where you left it, like Plex does. Each history entry gets a number (kept in history.state,
   which is why every replaceState passes it on), and how far down it was is remembered under that number. */
const PLACES = new Map(); // entry number -> { y, and whatever the page itself wants back (the Library: filter, how many) }
const placeNow = () => { if (!PLACES.has(S.nav)) PLACES.set(S.nav, { y: 0 }); return PLACES.get(S.nav); };
const setHash = (url) => history.replaceState(history.state, '', url);
try { history.scrollRestoration = 'manual'; } catch { /* an older browser: it does its own thing */ }
window.addEventListener('scroll', () => { if (S.nav && !S.returning && !S.moving) placeNow().y = window.scrollY; }, { passive: true });
/** Called for every page that opens. True when it's one you came back to. */
function arrive() {
  const at = history.state && history.state.sb;
  const back = Number.isInteger(at) && PLACES.has(at) && at !== S.nav;
  S.nav = Number.isInteger(at) && (back || at === S.nav) ? at : (S.navTop = (S.navTop || Date.now()) + 1);
  if (at !== S.nav) history.replaceState({ ...history.state, sb: S.nav }, '');
  if (PLACES.size > 60) PLACES.delete(PLACES.keys().next().value);
  return back;
}
/** Pages fill in as their answers arrive, so keep trying until there's enough page to scroll to, or you scroll yourself. */
function returnTo(y) {
  if (S.returning) S.returning();
  if (!y) return;
  const EV = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const until = Date.now() + 5000;
  const stop = () => { clearInterval(t); EV.forEach((e) => window.removeEventListener(e, stop)); S.returning = null; placeNow().y = window.scrollY; };
  const go = () => {
    const room = document.scrollingElement.scrollHeight - window.innerHeight;
    if (room >= y - 1 || Date.now() > until) { window.scrollTo(0, Math.min(y, room)); stop(); }
  };
  EV.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  const t = setInterval(go, 60);
  S.returning = stop;
}

/** Scroll to a card on this page. The cards above it can still be filling in, so it aims again on every frame, and keeps
 *  the card in place for a moment after it gets there. Your own scrolling stops it. */
function jumpTo(el) {
  const EV = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = window.scrollY;
  const t0 = performance.now();
  let raf = 0;
  const stop = () => { cancelAnimationFrame(raf); EV.forEach((e) => window.removeEventListener(e, stop)); };
  const step = (now) => {
    if (!el.isConnected || now - t0 > 2500) return stop();
    const room = document.scrollingElement.scrollHeight - window.innerHeight;
    const to = Math.max(0, Math.min(room, el.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(el).scrollMarginTop) || 0)));
    const k = still ? 1 : Math.min(1, Math.max(0, now - t0) / 450);
    const y = from + (to - from) * (1 - (1 - k) ** 3);
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    raf = requestAnimationFrame(step);
  };
  EV.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  S.cleanup.push(stop);
  el.tabIndex = -1;
  el.focus({ preventScroll: true }); // the keyboard and screen readers carry on from the card
  raf = requestAnimationFrame(step);
}

function route(moved = false) {
  if (S.returning) S.returning();
  const left = S.at;
  S.at = location.hash;
  S.entering = moved;
  const back = arrive();
  const y = back ? placeNow().y : 0;
  S.back = back; // a page can put its own things back too, while it's being drawn
  if (moved) { S.moving = true; requestAnimationFrame(() => requestAnimationFrame(() => { S.moving = false; })); }
  const open = moved ? app.querySelector('.watch') : null; // the player they're leaving, or going on from
  const film = WATCH.test(location.hash);
  if (moved && film && !open) dimDown(); else if (!film) lightsOn();
  const bookWas = moved && (left === '#/playing' || location.hash === '#/playing') ? posterOf(document.querySelector(left === '#/playing' ? '.np-cover .poster' : '#player .mini .poster')) : null;
  openPage();
  if (open && !film) { const d = h('div', { class: 'blackout', style: 'z-index:45' }); document.body.append(d); leave(d, [{ opacity: 1 }, { opacity: 0 }], 260); }
  if (bookWas) bookMoves(bookWas, location.hash === '#/playing');
  S.back = false;
  if (back) returnTo(y);
  if (moved) follow(left, back);
}

/* Play: the page goes down to black and the player comes up out of it. The player is put in as soon as it's there, behind the
   black, so the video never waits for this. */
const WATCH = /^#\/(watch|offline\/(movie|episode))\//;
let dim = null;
function dimDown() {
  if (dim || still()) return;
  const el = h('div', { class: 'blackout' });
  document.body.append(el);
  move(el, [{ opacity: 0 }, { opacity: 1 }], 260, { easing: 'ease-in' });
  dim = { el, at: performance.now(), t: setTimeout(() => el.append(rolling(48)), 900), stop: setTimeout(() => lightsOn(), 20000) };
}
/** Takes the black away again, when there's no player after all */
function lightsOn() {
  const d = dim;
  if (!d) return;
  dim = null;
  clearTimeout(d.t); clearTimeout(d.stop);
  leave(d.el, [{ opacity: 1 }, { opacity: 0 }], 260);
}
/** Puts the player on the page. What was there stays under the black until it can't be seen any more. */
function curtain(root) {
  const d = dim;
  if (!d) { clear(app, root); return; }
  dim = null;
  clearTimeout(d.t); clearTimeout(d.stop);
  const old = [...app.childNodes];
  for (const x of old) if (x.setAttribute) { x.inert = true; x.setAttribute('aria-hidden', 'true'); }
  app.append(root);
  const wait = Math.max(0, 260 - (performance.now() - d.at));
  move(root, [{ opacity: 0 }, { opacity: 1 }], 380, { delay: wait, fill: 'backwards', easing: 'ease-out' });
  setTimeout(() => old.forEach((x) => x.remove()), wait);
  setTimeout(() => d.el.remove(), wait + 400);
}

/* The small player for a book opens into the full page: the cover goes to its place there, and back again */
function bookMoves(from, up) {
  const el = document.querySelector(up ? '.np-cover .poster' : '#player:not([hidden]) .mini .poster');
  if (!el) return;
  carry(from, el);
  if (up) {
    document.querySelectorAll('.np-back, .np-grid').forEach((x) => move(x, [{ opacity: 0, transform: 'translateY(70px)' }, { opacity: 1, transform: 'none' }], 320));
    const wash = document.querySelector('.np-wash');
    if (wash) move(wash, [{ opacity: 0 }, { opacity: getComputedStyle(wash).opacity }], 320);
  } else move(el.closest('.mini'), [{ opacity: 0, transform: 'translateY(-30px)' }, { opacity: 1, transform: 'none' }], 300);
}

/* Tabs: the highlight glides to the one that was picked. The page may draw its tabs again (they can be links), so it looks for
   the same row, by name, for a moment. */
const tabsOf = (seg) => [...seg.children].filter((x) => x.matches('button, a'));
const tabOn = (seg) => { const on = tabsOf(seg).filter((x) => x.getAttribute('aria-pressed') === 'true' || x.getAttribute('aria-current') === 'page'); return on.length === 1 ? on[0] : null; };
document.addEventListener('click', (e) => {
  const tab = e.target.closest && e.target.closest('.seg > button, .seg > a');
  if (!tab || still() || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const seg = tab.parentElement;
  const was = tabOn(seg);
  if (!was || was === tab) return;
  const from = spot(seg, was);
  const n = tabsOf(seg).indexOf(was);
  const name = seg.getAttribute('aria-label');
  const until = Date.now() + 700;
  const look = () => {
    const now = seg.isConnected ? seg : name && [...document.querySelectorAll('.seg')].find((x) => x.getAttribute('aria-label') === name);
    const on = now && tabOn(now);
    if (on && tabsOf(now).indexOf(on) !== n) slideTo(now, on, from); else if (Date.now() < until) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}, true);
const swapIn = (...els) => els.forEach((x) => move(x, [{ opacity: 0 }, { opacity: 1 }], 240));

// Anything that folds (<details>) opens and closes smoothly
document.addEventListener('click', (e) => {
  const sum = e.target.closest && e.target.closest('summary');
  if (!sum || e.defaultPrevented || !(sum.parentElement instanceof HTMLDetailsElement) || e.target.closest('a, button, input, select, label')) return;
  if (growDetails(sum.parentElement)) e.preventDefault();
});

/* Opening a movie or show: its poster grows into the artwork, and going back puts it where it was. It starts right away,
   on top of the page, so nothing waits for it. */
const TITLE = /^#\/(movie|show|title\/(movie|show))\/[\w-]+$/;
let pressed = null;
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href^="#/"]');
  pressed = a && TITLE.test(a.getAttribute('href')) && !e.ctrlKey && !e.metaKey && !e.shiftKey ? { to: a.getAttribute('href'), at: Date.now(), poster: posterOf(a.querySelector('.poster')) } : null;
}, true);
function follow(left, back) {
  const p = pressed;
  pressed = null;
  if (p && p.to === location.hash && Date.now() - p.at < 1000) { growPoster(p.poster); return; }
  if (!back || !TITLE.test(left || '') || still()) return;
  // The page fills in and scrolls back first, so look for the poster for a moment
  const until = Date.now() + 900;
  const here = location.hash;
  const look = () => {
    if (location.hash !== here || Date.now() > until) return;
    const a = S.returning ? null : document.querySelector(`#app a[href="${left}"] .poster img`);
    if (a && a.complete) returnPoster(a.parentNode); else requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
/** The words on a movie's or show's page rise into place the first time it's drawn, not when a button redraws it. */
function enter(main) {
  if (!S.entering) return;
  S.entering = false;
  const hero = main.querySelector('.dhero');
  if (hero) [...hero.children].forEach((x, i) => move(x, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 300, { delay: Math.min(i, 4) * 30, fill: 'backwards' }));
}

function openPage() {
  if (S.welcome) return renderWelcome();
  stopTimers();
  themeFollow();
  S.cleanup.splice(0).forEach((fn) => { try { fn(); } catch { /* keep going */ } });
  // A phone that scanned the TV's QR code lands on /link?code=ABC-123
  if (location.pathname === '/link' && !location.hash.replace(/^#\/?/, '')) return renderLink(new URLSearchParams(location.search));
  const hash = location.hash.replace(/^#/, '') || '/';
  const [path, query] = hash.split('?');
  const admin = S.me.role === 'admin';
  window.scrollTo(0, 0);
  if (path === '/search') return renderSearch(new URLSearchParams(query || ''));
  if (path === '/list') return renderList();
  if (path === '/library') return renderLibrary(new URLSearchParams(query || ''));
  let mm;
  if ((mm = /^\/movie\/(\d+)$/.exec(path))) return renderMovie(mm[1]);
  if ((mm = /^\/collection\/(\d{1,10})$/.exec(path))) return renderCollection(mm[1]);
  if ((mm = /^\/playlist\/(\d{1,10})$/.exec(path))) return renderPlaylist(mm[1]);
  if ((mm = /^\/title\/(movie|show)\/(\d{1,10}|tmdb-\d{1,10})$/.exec(path))) return renderTitle(mm[1], mm[2]);
  if ((mm = /^\/person\/(\d{1,10}|tvmaze-\d{1,10})$/.exec(path))) return renderPerson(mm[1]);
  if ((mm = /^\/episode\/(\d+)$/.exec(path))) return renderEpisode(mm[1]);
  if ((mm = /^\/show\/(\d+)$/.exec(path))) return renderShow(mm[1]);
  if ((mm = /^\/show\/(\d+)\/season\/(\d{1,3})$/.exec(path))) return renderSeason(mm[1], mm[2]);
  if ((mm = /^\/watch\/(movie|episode|extra)\/(\d+|[ms]\d+-[0-9a-f]{12})$/.exec(path))) return renderWatch(mm[1], mm[2], new URLSearchParams(query || ''));
  if ((mm = /^\/together(?:\/([A-Za-z0-9]{3}-?[A-Za-z0-9]{3}))?$/.exec(path))) return renderTogether(mm[1]);
  if (path === '/music') return renderMusic();
  if (path === '/music/albums') return renderMusicAlbums(new URLSearchParams(query || ''));
  if (path === '/music/artists') return renderMusicArtists();
  if ((mm = /^\/music\/album\/([\w-]{1,80})$/.exec(path))) return renderMusicAlbum(mm[1]);
  if ((mm = /^\/music\/artist\/([\w-]{1,80})$/.exec(path))) return renderMusicArtist(mm[1]);
  if (path === '/photos') return renderPhotos(new URLSearchParams(query || ''));
  if (path === '/photos/albums') return renderPhotoAlbums();
  if ((mm = /^\/photos\/album\/([0-9a-f]{8})$/.exec(path))) return renderPhotoAlbum(mm[1], new URLSearchParams(query || ''));
  if (S.immich && path.startsWith('/immich')) {
    const iq = new URLSearchParams(query || '');
    if (path === '/immich') return renderImmich('timeline', iq);
    if ((mm = /^\/immich\/(favorites|archive|trash)$/.exec(path))) return renderImmich(mm[1], iq);
    if (path === '/immich/search') return renderImSearch(iq);
    if (path === '/immich/albums') return renderImAlbums();
    if (path === '/immich/people') return renderImPeople();
    if ((mm = new RegExp(`^/immich/(album|person)/(${IM_ID})$`).exec(path))) return mm[1] === 'album' ? renderImAlbum(mm[2]) : renderImPerson(mm[2]);
  }
  if (path === '/offline') return renderOffline();
  if ((mm = /^\/offline\/(movie|episode)\/(\d+)$/.exec(path))) return renderOfflineWatch(mm[1], mm[2]);
  if (path === '/playing') return renderPlaying();
  if (path === '/books') return renderBooks(new URLSearchParams(query || ''));
  if ((mm = /^\/book\/([\w-]{1,64}(?:\.[\w-]{1,64})?)$/.exec(path))) return renderBook(mm[1]);
  if (path === '/podcasts') return renderPodcasts(new URLSearchParams(query || ''));
  if ((mm = /^\/podcast\/([\w-]{1,64})$/.exec(path))) return renderPodcast(mm[1]);
  if (admin && (mm = /^\/read\/(kavita|komga|calibreweb)\/([\w-]{1,44})$/.exec(path))) return renderRead(mm[1], mm[2]);
  if (path === '/year') return renderYear(new URLSearchParams(query || ''));
  if (path === '/account') return renderSettings('account');
  if (path === '/tvs') return renderSettings('tvs');
  if (admin && path === '/requests') return renderRequests(new URLSearchParams(query || ''));
  if (admin && path === '/downloads') return renderDownloads(new URLSearchParams(query || ''));
  if (admin && path.startsWith('/settings')) return renderSettings(path.split('/')[2] || 'services', new URLSearchParams(query || ''));
  return renderDashboard();
}

/* ================= First run and sign in ================= */

function gate(title, sub, form) {
  clear(app, h('div', { class: 'gate' }, h('main', { class: 'card' },
    h('div', { class: 'brand' }, logo(), wordmark()),
    h('h1', { text: title }), h('p', { class: 'sub', text: sub }), form)));
}

function renderSetup() {
  document.title = 'Set up SignalBox';
  const out = h('div');
  const code = h('input', { class: 'input code-input', id: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 9, required: true, placeholder: '0000 0000' });
  const name = h('input', { class: 'input', id: 'dname', autocomplete: 'name', placeholder: 'Tanner' });
  const user = h('input', { class: 'input', id: 'user', autocomplete: 'username', required: true, autocapitalize: 'off', spellcheck: false });
  const pw = h('input', { class: 'input', id: 'pw', type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
  const pw2 = h('input', { class: 'input', id: 'pw2', type: 'password', autocomplete: 'new-password', required: true });
  const go = h('button', { class: 'btn primary', type: 'submit', style: 'width:100%', text: 'Create admin account' });
  const form = h('form', { class: 'stack', novalidate: true },
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Setup code' }), code,
      h('p', { class: 'hint' }, 'It\'s in the container log. Run ', h('code', { class: 'mono', text: 'docker logs signalbox' }), ' on the server.')),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Your name' }), name),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Username' }), user),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Password' }), pw, h('p', { class: 'hint', text: 'At least 10 characters.' })),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Password again' }), pw2),
    out, go,
    h('button', { class: 'btn ghost', type: 'button', style: 'width:100%', text: 'Restore from a backup instead', onclick: renderSetupRestore }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (pw.value !== pw2.value) return msg(out, 'The two passwords don\'t match');
    busy(go, true, 'Creating…');
    try {
      await api('/setup', { method: 'POST', body: { code: code.value, username: user.value.trim(), password: pw.value, displayName: name.value.trim() } });
      await loadMe();
    } catch (err) {
      msg(out, err.message);
      busy(go, false);
      return;
    }
    location.hash = '#/settings/services?welcome=1';
    route();
  });
  gate('Welcome to SignalBox', 'Create the admin account. You\'ll connect your services next.', form);
  code.focus();
}

/** The first time a new person signs in: how should it look? Every pick shows right away and is saved right away. */
function renderWelcome() {
  document.title = 'Welcome · SignalBox';
  const out = h('div');
  const go = h('button', { class: 'btn primary', type: 'button', style: 'width:100%', text: 'Continue', onclick: async () => {
    busy(go, true, 'One moment…');
    try { await api('/me/welcome', { method: 'POST', body: {} }); } catch (err) { busy(go, false); return msg(out, err.message); }
    S.welcome = false;
    route();
  } });
  gate(`Hi, ${S.me.displayName}`, 'Make it look the way you like. You can change both later, under Account.', h('div', { class: 'stack welcome' },
    h('section', { role: 'group', 'aria-labelledby': 'w-letters' }, h('h2', { id: 'w-letters', text: 'Lettering' }), letterPicks(out)),
    h('section', { role: 'group', 'aria-labelledby': 'w-color' }, h('h2', { id: 'w-color', text: 'Color' }), themePicks(out)), out, go));
}

function renderLogin(note) {
  document.title = 'Sign in · SignalBox';
  const out = h('div');
  if (note) msg(out, note, 'ok');
  const user = h('input', { class: 'input', id: 'user', autocomplete: 'username', required: true, autocapitalize: 'off', spellcheck: false });
  const pw = h('input', { class: 'input', id: 'pw', type: 'password', autocomplete: 'current-password', required: true });
  const go = h('button', { class: 'btn primary', type: 'submit', style: 'width:100%', text: 'Sign in' });
  const form = h('form', { class: 'stack' },
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Username' }), user),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Password' }), pw),
    out, go);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(go, true, 'Signing in…');
    try {
      await api('/login', { method: 'POST', body: { username: user.value.trim(), password: pw.value } });
      await loadMe();
    } catch (err) {
      if (err.data && err.data.needTfa) return renderLoginCode(user.value.trim(), pw.value);
      msg(out, err.message);
      busy(go, false);
      pw.select();
      return;
    }
    route();
  });
  gate('Sign in', 'Your homelab, all in one place.', form);
  user.focus();
}

/** The second step for people with two-factor sign-in on: the code from their app, or a recovery code. */
function renderLoginCode(username, password) {
  const out = h('div');
  const lbl = h('span', { class: 'lbl' });
  const code = h('input', { class: 'input code-input', id: 'tfa', required: true, autocapitalize: 'characters', spellcheck: false });
  const go = h('button', { class: 'btn primary', type: 'submit', style: 'width:100%', text: 'Sign in' });
  const swap = h('button', { class: 'btn ghost small', type: 'button' });
  let recovery = false;
  const paint = () => {
    lbl.textContent = recovery ? 'Recovery code' : 'Code from your authenticator app';
    swap.textContent = recovery ? 'Use my authenticator app' : 'Use a recovery code';
    code.value = '';
    code.placeholder = recovery ? 'XXXXX-XXXXX' : '000000';
    code.maxLength = recovery ? 16 : 7; // some apps copy it as "123 456"
    code.inputMode = recovery ? 'text' : 'numeric';
    code.autocomplete = recovery ? 'off' : 'one-time-code';
    code.classList.toggle('long', recovery);
    code.focus();
  };
  swap.addEventListener('click', () => { recovery = !recovery; clear(out); paint(); });
  const form = h('form', { class: 'stack' }, h('label', { class: 'f' }, lbl, code), out, go,
    h('div', { class: 'btns', style: 'justify-content:space-between' }, swap, h('button', { class: 'btn ghost small', type: 'button', text: 'Back', onclick: () => renderLogin() })));
  code.addEventListener('input', () => { if (!recovery && !go.disabled && /^\d{6}$/.test(code.value.replace(/\s/g, ''))) form.requestSubmit(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    busy(go, true, 'Signing in…');
    let r;
    try {
      r = await api('/login', { method: 'POST', body: { username, password, code: code.value } });
      await loadMe();
    } catch (err) {
      msg(out, err.message);
      busy(go, false);
      code.select();
      return;
    }
    route();
    if (r.recoveryLeft !== undefined) {
      const n = r.recoveryLeft;
      toast('Signed in with a recovery code', n ? `You have ${n} left. You can make new ones under Account.` : 'That was the last one. Make new ones under Account.', n > 2 ? 'ok' : 'err');
    }
  });
  gate('One more step', 'Two-factor sign-in is on for this account.', form);
  paint();
}

/* ================= Shell ================= */

function shell(active, ...content) {
  if (S.immich && active === '/photos') active = '/immich'; // one Photos item in the menu for both
  const admin = S.me.role === 'admin';
  const c = S.connected;
  const watchable = [c.radarr || c.sonarr ? ['/library', 'Library'] : null, c.navidrome ? ['/music', 'Music'] : null, S.immich ? ['/immich', 'Photos'] : S.photos ? ['/photos', 'Photos'] : null, c.audiobookshelf ? ['/books', 'Books'] : null].filter(Boolean);
  const saved = offlineList().length || OFF.jobs.size ? [['/offline', 'Offline']] : [];
  const links = admin
    ? [['/', 'Dashboard'], ...watchable, ['/list', 'Watchlist'], ...saved, ['/requests', 'Requests'], ['/downloads', 'Downloads'], ['/settings/services', 'Settings']]
    : [['/', 'Dashboard'], ...watchable, ['/list', 'Watchlist'], ...saved, ['/account', 'Account']];
  const pendingBadge = h('span', { class: 'count', hidden: true });
  const healthPill = h('a', { class: 'pill', href: '#/settings/services', hidden: true, 'aria-label': 'Services' });
  const paintHealth = () => {
    const { up, total } = S.health;
    healthPill.hidden = !total;
    clear(healthPill, h('span', { class: `dot${total - up ? ' down' : ''}` }), `${up} / ${total} up`);
  };
  if (admin && S.health) paintHealth(); // what the last page knew, so the menu doesn't move when the answer comes
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' },
    links.map(([href, label]) => h('a', { class: `nl${active === href ? ' on' : ''}`, href: `#${href}`, 'aria-current': active === href ? 'page' : null }, label, href === '/requests' ? pendingBadge : null)),
    admin ? healthPill : null);
  // Their picture opens the account page, where Sign out is
  const me = h('a', { class: 'me', href: '#/account', 'aria-label': 'Your account', title: `${S.me.displayName} · your account` }, avatar(S.me.displayName, S.me.color, 34, S.me.avatar, S.me.avatarBg));
  const tabCount = h('span', { class: 'count', hidden: true });
  const bell = admin ? alertBell() : null;
  const find = h('a', { class: `find${active === '/search' ? ' on' : ''}`, href: '#/search', 'aria-label': 'Search everything', title: 'Search (press /)' },
    icon('search'), h('span', { class: 'find-t', text: 'Search' }), h('kbd', { text: '/' }));
  let tabs = tabBar(links, active, tabCount);
  clear(app, h('header', { class: 'top' }, h('a', { class: 'brand', href: '#/', 'aria-label': 'SignalBox home' }, logo(), wordmark()), find, nav, bell ? bell.el : null, me),
    h('main', { class: 'page', id: 'main' }, content),
    tabs);
  // The name stays beside the logo as long as the whole menu fits next to it
  const top = nav.parentElement;
  const fitName = () => { top.classList.remove('tight'); top.classList.toggle('tight', nav.scrollWidth > nav.clientWidth + 1); };
  fitName();
  if ('ResizeObserver' in window) { const ro = new ResizeObserver(fitName); for (const e of [top, nav, healthPill]) ro.observe(e); }
  // On a tablet the pages (and the sections of Settings) are one line that slides: start with the open one in view
  for (const line of app.querySelectorAll('.top .nav, .side')) {
    const on = line.querySelector('.on');
    if (on && line.scrollWidth > line.clientWidth) line.scrollLeft = on.offsetLeft - (line.clientWidth - on.offsetWidth) / 2;
  }
  // Account → Bottom bar changes it on the spot
  S.barLinks = links;
  S.drawBar = () => { const next = tabBar(links, active, tabCount); tabs.replaceWith(next); tabs = next; };
  if (admin) {
    const paintPending = () => {
      for (const b of [pendingBadge, tabCount]) { b.hidden = !S.pending; b.textContent = S.pending; }
      pendingBadge.setAttribute('aria-label', `${S.pending} waiting`);
    };
    if (S.pending) paintPending();
    every(15000, async () => {
      try {
        S.pending = (await api('/live')).pending;
        paintPending();
        if (S.onNeeds) S.onNeeds();
      } catch { /* the page shows its own errors */ }
    });
    every(30000, async () => {
      try {
        S.health = await api('/health');
        paintHealth();
      } catch { /* ignore */ }
    });
    every(30000, bell.refresh);
  }
  return document.getElementById('main');
}

/* The bell: what needs an admin's attention (a service down, a disk almost full, a stuck download, a new version).
   The number counts what's new since the bell was last opened; opening it marks those as seen. */
function alertBell() {
  const count = h('span', { class: 'count', hidden: true });
  const btn = h('button', { type: 'button', class: 'bell', 'aria-label': 'Alerts', 'aria-expanded': 'false', 'aria-controls': 'alert-panel', title: 'Alerts' }, icon('bell'), count);
  const panel = h('div', { class: 'alert-panel', id: 'alert-panel', role: 'region', 'aria-label': 'Alerts', hidden: true });
  const el = h('div', { class: 'bell-wrap' }, btn, panel);
  let last = { alerts: S.alerts || [], unseen: S.unseen || 0 }; // what the last page knew
  const paint = () => {
    const d = last;
    count.hidden = !d.unseen;
    count.textContent = d.unseen > 9 ? '9+' : String(d.unseen);
    btn.classList.toggle('bad', d.alerts.some((a) => a.level === 'bad'));
    btn.setAttribute('aria-label', d.alerts.length ? `Alerts: ${d.alerts.length}${d.unseen ? `, ${d.unseen} new` : ''}` : 'Alerts: nothing needs you');
    const row = (a) => {
      const outside = /^https:/.test(a.href);
      return h(a.href ? 'a' : 'div', { class: `alert-row ${a.level}${a.new ? ' new' : ''}`, href: a.href || null, target: outside ? '_blank' : null, rel: outside ? 'noopener' : null },
        a.svc ? svcLogo(a.svc, a.svcName || a.svc, 22) : h('span', { class: `adot ${a.level}`, 'aria-hidden': 'true' }),
        h('span', { class: 'at' }, h('b', { text: a.title }), a.detail ? h('span', { text: a.detail }) : null));
    };
    clear(panel, h('div', { class: 'alert-head' }, h('span', { class: 'lbl', text: 'Needs attention' }), h('span', { class: 'muted', text: d.alerts.length ? String(d.alerts.length) : '' })),
      d.alerts.length ? h('div', { class: 'alert-list' }, d.alerts.map(row)) : h('p', { class: 'alert-none', text: 'All good. Nothing needs you right now.' }));
  };
  // What was new when the panel opened keeps its NEW tag until the panel closes
  const fresh = new Set();
  const refresh = async () => {
    try { last = await api('/alerts'); } catch { return; }
    S.alerts = last.alerts;
    S.unseen = last.unseen;
    if (S.onNeeds) S.onNeeds();
    // Something that wasn't there the last time this page looked: one swing, once for each alert
    const news = last.alerts.filter((a) => a.new).map((a) => a.key);
    const rings = S.rung && panel.hidden && last.unseen > 0 && news.some((k) => !S.rung.has(k));
    S.rung = new Set([...(S.rung || []), ...news]);
    if (!panel.hidden) {
      markSeen();
      last = { ...last, alerts: last.alerts.map((a) => ({ ...a, new: a.new || fresh.has(a.key) })) };
    }
    paint();
    if (rings) ring(btn, count);
  };
  const markSeen = () => {
    for (const a of last.alerts) if (a.new) fresh.add(a.key);
    if (!last.unseen) return;
    api('/alerts/seen', { method: 'POST', body: { keys: last.alerts.map((a) => a.key) } }).catch(() => {});
    last = { ...last, unseen: 0 };
    S.unseen = 0;
  };
  const close = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); fresh.clear(); last = { ...last, alerts: last.alerts.map((a) => ({ ...a, new: false })) }; paint(); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!panel.hidden) { close(); return; }
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    markSeen();
    paint();
    refresh();
  });
  panel.addEventListener('click', (e) => { if (e.target.closest('a')) close(); e.stopPropagation(); });
  const away = () => { if (!panel.hidden) close(); };
  const esc = (e) => { if (e.key === 'Escape' && !panel.hidden) { close(); btn.focus(); } };
  document.addEventListener('click', away);
  document.addEventListener('keydown', esc);
  onLeave(() => { document.removeEventListener('click', away); document.removeEventListener('keydown', esc); });
  paint();
  return { el, refresh };
}

/* On phones the menu moves to a bar along the bottom; anything past four goes under More. Which ones is up to them. */
const TAB = {
  '/': ['Home', 'home'], '/library': ['Library', 'grid'], '/books': ['Books', 'book'], '/list': ['Watchlist', 'list'],
  '/requests': ['Requests', 'bell'], '/downloads': ['Downloads', 'down'], '/offline': ['Offline', 'saved'], '/music': ['Music', 'music'], '/photos': ['Photos', 'photo'], '/immich': ['Photos', 'photo'], '/settings/services': ['Settings', 'gear'], '/account': ['Account', 'person'],
};
const BAR_ORDER = ['/', '/library', '/music', '/photos', '/immich', '/list', '/requests', '/offline', '/books', '/account', '/downloads', '/settings/services'];
// The names a person's choice is saved under (src/auth.js BAR_PAGES)
const BAR_KEY = { '/': 'home', '/library': 'library', '/music': 'music', '/photos': 'photos', '/immich': 'photos', '/list': 'watchlist', '/requests': 'requests', '/offline': 'offline', '/books': 'books', '/account': 'account', '/downloads': 'downloads', '/settings/services': 'settings' };
/** Which pages sit in the bar and which go under More: the person's own pick, or the first ones they have. */
function planBar(links) {
  const own = links.map(([href]) => href);
  const pages = BAR_ORDER.filter((x) => own.includes(x) || x === '/account');
  // Four and More, or five when that's every page in the menu
  const fits = (m) => m.length <= 4 || (m.length === 5 && own.every((x) => m.includes(x)));
  let main = S.bar.map((k) => pages.find((x) => BAR_KEY[x] === k)).filter(Boolean);
  if (!fits(main)) main = main.slice(0, 4);
  if (!main.length) { main = pages.filter((x) => own.includes(x)); if (main.length > 5) main = main.slice(0, 4); }
  const rest = pages.filter((x) => !main.includes(x));
  return { main, rest, fits, more: rest.some((x) => own.includes(x)) };
}
function tabBar(links, active, count) {
  const { main, rest, more } = planBar(links);
  // An admin's Account page counts as Settings in the top menu, but it can have a button of its own here
  if (location.hash.split('?')[0] === '#/account' && (more || main.includes('/account'))) active = '/account';
  const tab = (href) => h('a', { class: `tab${active === href ? ' on' : ''}`, href: `#${href}`, 'aria-current': active === href ? 'page' : null },
    icon(TAB[href][1]), h('span', { text: TAB[href][0] }), href === '/requests' ? count : null);
  const bar = h('nav', { class: 'tabbar', 'aria-label': 'Main' }, main.map(tab));
  slideBar(bar);
  S.more = null;
  if (!more) return bar;
  const choose = h('a', { class: 'more-edit', href: '#/account?bar=1' }, icon('pencil'), 'Choose buttons');
  const sheet = h('div', { class: 'more-sheet', id: 'more-sheet', hidden: true },
    rest.map((href) => h('a', { class: active === href ? 'on' : '', href: `#${href}` }, icon(TAB[href][1]), TAB[href][0])), choose);
  // Requests waiting still show when Requests itself is under More
  const btn = h('button', { type: 'button', class: `tab${rest.includes(active) ? ' on' : ''}`, 'aria-expanded': 'false', 'aria-controls': 'more-sheet' }, icon('more'), h('span', { text: 'More' }), rest.includes('/requests') ? count : null);
  const close = () => { sheet.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    sheet.hidden = !sheet.hidden;
    btn.setAttribute('aria-expanded', String(!sheet.hidden));
  });
  sheet.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  // Already on that page: the address doesn't change, so go to the card from here
  choose.addEventListener('click', () => { const c = document.getElementById('bar-card'); if (c) { c.open = true; c.scrollIntoView(); } });
  S.more = { sheet, close };
  bar.append(btn);
  return h('div', null, sheet, bar);
}

/** Press and hold the bottom bar, then slide: the highlight lifts into a glass lens that follows the finger, and letting go
 *  opens the button under it. The lens shows its own copy of the buttons, because Safari can't bend what's behind an
 *  element; the copies at its rims are squeezed, which reads as glass. Everything that moves is a transform.
 *  Touches are handled here from start to end (a quick tap is passed on as a click), since iPhones otherwise answer a
 *  long press on a link with a preview of the page. Mouse, keyboard and screen readers click the buttons as usual. */
function slideBar(bar) {
  const HOLD = 170; const PAD = 13; const RIM = 11;
  let hold = 0; let raf = 0; let id = null; let g = null; let startX = 0; let startY = 0; let from = null;
  const stop = () => {
    clearTimeout(hold); cancelAnimationFrame(raf); id = null; from = null;
    if (g) { g.lens.remove(); g.tabs.forEach((t) => { t.style.maskImage = t.style.webkitMaskImage = ''; }); bar.classList.remove('lensing'); g = null; }
  };
  const near = (x) => g.mids.reduce((best, m, i) => (Math.abs(m - x) < Math.abs(g.mids[best] - x) ? i : best), 0);
  const clamp = (x) => Math.max(g.mids[0], Math.min(g.mids[g.mids.length - 1], x));
  const copy = (cls) => h('div', { class: cls }, h('div', { class: 'lens-row', style: `width:${bar.clientWidth}px` }, g.tabs.map((t) => {
    const c = t.cloneNode(true);
    c.className = 'tab'; c.removeAttribute('href'); c.removeAttribute('aria-current');
    c.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
    return h('div', { class: 'tab' }, [...c.childNodes]);
  })));
  function draw() {
    const { lens, w, x, tabs, lefts, rows } = g;
    const v = g.still ? 0 : Math.min(.16, Math.abs(g.v) / 90);
    lens.style.transform = `translate(${x - w / 2}px, 0) scale(${1 + v}, ${1 - v * .6})`;
    rows[0].style.transform = `translate(${w / 2 - x}px, 0)`;
    // The rims show a wider slice of the bar, squeezed into a few pixels
    rows[1].style.transform = `scale(.45, 1) translate(${w / 2 - x + RIM * .4}px, 0)`;
    rows[2].style.transform = `translate(${RIM}px, 0) scale(.45, 1) translate(${-(x + w / 2) - RIM * .4}px, 0)`;
    // The real buttons are cut away under the lens, so nothing shows twice
    tabs.forEach((t, i) => {
      const a = x - w / 2 - lefts[i] + 4; const b = x + w / 2 - lefts[i] - 4;
      t.style.maskImage = t.style.webkitMaskImage = b < 0 || a > t.offsetWidth ? '' : `linear-gradient(90deg, #000 ${a}px, transparent ${a}px, transparent ${b}px, #000 ${b}px)`;
    });
  }
  function step() {
    if (!g) return;
    if (!bar.isConnected) { stop(); return; } // the page was drawn again under the finger
    const d = g.to - g.x;
    g.v = g.still ? 0 : d * .3;
    g.x = g.still || Math.abs(d) < .2 ? g.to : g.x + g.v;
    draw();
    if (g.done && Math.abs(g.to - g.x) < 1) {
      const pick = g.pick;
      g.lens.classList.add('down');
      g.done = false;
      setTimeout(() => { stop(); if (pick) pick.click(); }, g.still ? 0 : 130);
      return;
    }
    raf = requestAnimationFrame(step);
  }
  function lift(x) {
    const tabs = [...bar.querySelectorAll(':scope > .tab')];
    const left = bar.getBoundingClientRect().left + bar.clientLeft;
    const lefts = tabs.map((t) => t.offsetLeft);
    g = { tabs, lefts, left, mids: tabs.map((t) => t.offsetLeft + t.offsetWidth / 2), w: tabs[0].offsetWidth + PAD * 2, v: 0, still: matchMedia('(prefers-reduced-motion: reduce)').matches };
    // It lifts off from the open page's button when that's the one being pressed, else from under the finger
    g.x = g.mids[near(x - left)];
    g.to = clamp(x - left);
    g.lens = h('div', { class: 'lens', 'aria-hidden': 'true', style: `width:${g.w}px;--rim:${RIM}px` }, copy('lens-mid'), copy('lens-rim l'), copy('lens-rim r'));
    g.rows = [...g.lens.querySelectorAll('.lens-row')];
    bar.append(g.lens);
    bar.classList.add('lensing');
    if (S.more && !S.more.sheet.hidden) S.more.close();
    draw();
    g.lens.offsetWidth; // so it grows from the button's size
    g.lens.classList.add('up');
    raf = requestAnimationFrame(step);
  }
  bar.addEventListener('touchstart', (e) => {
    if (id !== null || e.touches.length > 1) { e.preventDefault(); return; }
    e.preventDefault();
    const t = e.changedTouches[0];
    id = t.identifier; startX = t.clientX; startY = t.clientY; from = e.target.closest('.tab');
    hold = setTimeout(() => lift(startX), HOLD);
  }, { passive: false });
  const mine = (e) => [...e.changedTouches].find((t) => t.identifier === id);
  bar.addEventListener('touchmove', (e) => {
    const t = mine(e);
    if (!t) return;
    e.preventDefault();
    if (!g && Math.abs(t.clientX - startX) > 9) { clearTimeout(hold); lift(startX); }
    if (g && !g.pick) { g.to = clamp(t.clientX - g.left); g.away = startY - t.clientY > 110; }
  }, { passive: false });
  bar.addEventListener('touchend', (e) => {
    const t = mine(e);
    if (!t) return;
    e.preventDefault();
    clearTimeout(hold);
    if (!g) { const tap = from; stop(); if (tap && Math.abs(t.clientY - startY) < 24) tap.click(); return; }
    // Sliding well off the bar before letting go changes nothing
    if (g.away) { stop(); return; }
    const i = near(clamp(t.clientX - g.left));
    g.pick = g.tabs[i]; g.to = g.mids[i]; g.done = true;
  });
  bar.addEventListener('touchcancel', stop);
}

async function signOut() {
  await pushForget();
  try { await api('/logout', { method: 'POST' }); } catch { /* ignore */ }
  S.me = null;
  stopTimers();
  location.hash = '';
  renderLogin('Signed out.');
}

/* ================= Dashboard ================= */

/** Services that go together share one logo: overlapping circles, each in its own colour. Alone, each keeps its usual logo. */
const COMBOS = [['radarr', 'sonarr'], ['plex', 'jellyfin', 'emby', 'kodi']];
const comboLogo = (ids) => h('span', { class: 'combo', 'aria-hidden': 'true' }, ids.map((id) => svcLogo(id, SVC_NAME[id] || id, 26)));
/** Logos for a list of services, each group in COMBOS as one. */
function logoRow(ids, size = 22) {
  const out = [];
  const done = new Set();
  for (const id of ids) {
    if (done.has(id)) continue;
    const group = (COMBOS.find((g) => g.includes(id)) || [id]).filter((x) => ids.includes(x));
    group.forEach((x) => done.add(x));
    out.push(group.length > 1 ? comboLogo(group) : svcLogo(id, SVC_NAME[id] || id, size));
  }
  return out;
}

/** A dashboard card. `title` is text, or { title, logos: ['radarr', 'sonarr'] } for service logos beside it. */
function card(title, right, ...body) {
  const t = typeof title === 'string' ? { title } : title;
  const ids = (t.logos || []).filter((id) => S.connected[id]);
  return h('section', { class: 'card' }, h('div', { class: 'card-head' },
    h('h2', { class: ids.length ? 'with-logos' : null }, ids.length ? h('span', { class: 'head-logos', 'aria-hidden': 'true' }, logoRow(ids)) : null, t.title), right), body);
}
const SVC_NAME = { radarr: 'Radarr', sonarr: 'Sonarr', sabnzbd: 'SABnzbd', qbittorrent: 'qBittorrent', plex: 'Plex', jellyfin: 'Jellyfin', audiobookshelf: 'Audiobookshelf', prowlarr: 'Prowlarr', bazarr: 'Bazarr', trailarr: 'Trailarr', seerr: 'Seerr', pulsarr: 'Pulsarr', emby: 'Emby', tautulli: 'Tautulli', nzbget: 'NZBGet', transmission: 'Transmission', deluge: 'Deluge', lidarr: 'Lidarr', navidrome: 'Navidrome', immich: 'Immich', pihole: 'Pi-hole', adguard: 'AdGuard Home', uptimekuma: 'Uptime Kuma', proxmox: 'Proxmox VE', docker: 'Docker', portainer: 'Portainer', homeassistant: 'Home Assistant', paperless: 'Paperless-ngx', speedtest: 'Speedtest Tracker', glances: 'Glances', beszel: 'Beszel', syncthing: 'Syncthing', tdarr: 'Tdarr', nextcloud: 'Nextcloud', gluetun: 'Gluetun', scrutiny: 'Scrutiny', gatus: 'Gatus', traefik: 'Traefik', npm: 'Nginx Proxy Manager', vaultwarden: 'Vaultwarden', kavita: 'Kavita', komga: 'Komga', grimmory: 'Grimmory', bookorbit: 'BookOrbit', calibreweb: 'Calibre-Web', frigate: 'Frigate', unifi: 'UniFi Network', tailscale: 'Tailscale', unraid: 'Unraid', truenas: 'TrueNAS', synology: 'Synology', rtorrent: 'rTorrent', dockge: 'Dockge', komodo: 'Komodo', ntfy: 'ntfy', mealie: 'Mealie', freshrss: 'FreshRSS', authentik: 'authentik', kodi: 'Kodi', jellystat: 'Jellystat', maintainerr: 'Maintainerr', storyteller: 'Storyteller', lazylibrarian: 'LazyLibrarian', autobrr: 'autobrr', ombi: 'Ombi', jdownloader: 'JDownloader', photoprism: 'PhotoPrism', filebrowser: 'FileBrowser', seafile: 'Seafile', scrypted: 'Scrypted', technitium: 'Technitium DNS', opnsense: 'OPNsense', pfsense: 'pfSense', wgeasy: 'wg-easy', caddy: 'Caddy', cloudflared: 'Cloudflare Tunnels', pangolin: 'Pangolin', netdata: 'Netdata', healthchecks: 'Healthchecks', authelia: 'Authelia', pocketid: 'Pocket ID', crowdsec: 'CrowdSec', tandoor: 'Tandoor Recipes', karakeep: 'Karakeep', linkwarden: 'Linkwarden', actual: 'Actual Budget', github: 'GitHub', gitea: 'Gitea', forgejo: 'Forgejo', n8n: 'n8n', gotify: 'Gotify', romm: 'RomM', minecraft: 'Minecraft server' };
const DL_CLIENTS = ['sabnzbd', 'nzbget', 'qbittorrent', 'transmission', 'deluge', 'rtorrent', 'jdownloader'];
const USENET = new Set(['sabnzbd', 'nzbget']);
const anyDl = (c) => DL_CLIENTS.some((id) => c[id]);

/* ---------- Their own dashboard layout: order, hidden cards, and the getting-started guide ---------- */

// Each card gets a short key: its id, or its title made into a slug ("Waiting for your OK" → waiting-for-your-ok)
function cardKey(sec) {
  if (sec.dataset.card) return sec.dataset.card;
  const h2 = sec.querySelector('.card-head h2');
  const title = h2 && h2.lastChild ? h2.lastChild.textContent : '';
  const key = sec.id || title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'card';
  sec.dataset.card = key;
  return key;
}
// The words of the title itself, not the logos before it or a tag after it ("Live")
const cardTitle = (sec) => { const h2 = sec.querySelector('.card-head h2'); return (h2 ? [...h2.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim() : '') || sec.dataset.card; };
const SPANS = ['s12', 's8', 's7', 's6', 's5', 's4'];

/** Put saved order first; a card they've never placed (a newly connected service) stays after the card it follows by default. */
function orderedKeys(defaults, saved) {
  const out = saved.filter((k) => defaults.includes(k));
  defaults.forEach((k, i) => {
    if (out.includes(k)) return;
    const before = i ? out.indexOf(defaults[i - 1]) : -1;
    out.splice(before + 1, 0, k);
  });
  return out;
}

// Sizes a person can pick. A card without one is "auto": it has its usual width and stretches to fill its row.
const SIZES = [['third', '1/3', 'a third', 4], ['half', '1/2', 'half', 6], ['wide', '2/3', 'two thirds', 8], ['full', 'Full', 'full width', 12]];
const SIZE_COLS = Object.fromEntries(SIZES.map(([k, , , n]) => [k, n]));

/* What each card can leave out. The painters mark these pieces with data-part, and app.css hides the ones named in
   the card's data-off (add new names there too). `all`: the parts are everything on the card, so one has to stay. */
const LAB_PARTS = { all: true, parts: [['stats', 'Numbers'], ['lists', 'Lists']] };
const CARD_PARTS = {
  home: { all: true, parts: [['security', 'Alarm, locks & doors'], ['scenes', 'Scenes & scripts'], ['lights', 'Lights & fans'], ['switches', 'Switches & plugs'], ['blinds', 'Blinds'], ['tvs', 'TVs & speakers'], ['climate', 'Climate'], ['sensors', 'Temperatures'], ['vacuums', 'Vacuums'], ['alexa', 'Alexa'], ['activity', 'Recent activity'], ['cameras', 'Cameras'], ['chips', 'Status chips']] },
  downloads: { parts: [['numbers', 'Totals'], ['unpacking', 'Unpacking'], ['beside', 'Unpacking on the right'], ['limit', 'Speed buttons']] },
  servers: { all: true, parts: [['nodes', 'Nodes'], ['guests', 'VMs & containers'], ['stopped', 'Stopped ones']] },
  uptime: { parts: [['healthy', 'Monitors that are up']] },
  adblock: { parts: [['servers', 'Blockers'], ['top', 'Most blocked']] },
  'signalbox-stats': { parts: [['chart', 'Chart'], ['who', 'Who watched'], ['most', 'Most watched'], ['lately', 'Lately']] },
  'plex-week': { parts: [['chart', 'Chart'], ['who', 'Who watched'], ['most', 'Most watched']] },
  music: { parts: [['soon', 'Coming out'], ['missing', 'Missing'], ['newest', 'Newest albums']] },
  photos: { parts: [['disk', 'Disk & jobs'], ['who', 'By person'], ['newest', 'Latest uploads']] },
  cameras: { parts: [['events', 'Recent detections'], ['disk', 'Recordings & version']] },
  speed: { parts: [['chart', 'Chart']] },
  documents: { parts: [['lists', 'Inbox'], ['newest', 'Latest']] },
  tailnet: { parts: [['offline', 'Offline machines']] },
  network: { parts: [['lists', 'Devices']] },
  github: { all: true, parts: [['copies', 'On your server'], ['lists', 'Only on GitHub']] },
  meals: { parts: [['newest', 'Newest recipes']] },
  reading: { parts: [['newest', 'Recently added']] },
};

/** Work out each card's columns, a row of 12 at a time. A size somebody picked is kept exactly; auto cards make room
 *  for their neighbour, or stretch when they'd be left next to a gap. */
function fitSpans(cards) {
  let row = [];
  const flex = (el) => !el.dataset.size && el.dataset.span !== 's12';
  const cols = (el) => (el.dataset.size ? SIZE_COLS[el.dataset.size] : Number(el.dataset.span.slice(1)));
  const least = (el) => (flex(el) ? 4 : cols(el));
  const close = () => {
    const free = row.filter(flex);
    const left = 12 - row.filter((x) => !flex(x)).reduce((a, x) => a + cols(x), 0);
    for (const el of row) {
      const usual = free.length === 2 && cols(free[0]) + cols(free[1]) === left;
      const n = flex(el) && !usual ? left / free.length : cols(el);
      SPANS.forEach((x) => el.classList.remove(x));
      el.classList.add(`s${n}`);
    }
    row = [];
  };
  for (const el of cards) {
    const fits = row.reduce((a, x) => a + least(x), least(el)) <= 12;
    if (row.length && (!fits || (flex(el) && row.length > 1 && row.some(flex)))) close();
    row.push(el);
  }
  close();
}

/** Rows past the first `n` only show when the card is wide enough for two columns (see .if-wide in app.css). */
function wideOnly(n, rows) {
  rows.slice(n).forEach((r) => r.classList.add('if-wide'));
  return rows;
}

/** Put a person's choices for one card (size, parts turned off) on the card itself. */
function applyChoices(sec) {
  const c = choiceOf(sec.dataset.card);
  if (c.size) sec.dataset.size = c.size; else delete sec.dataset.size;
  if (c.off && c.off.length) sec.dataset.off = c.off.join(' '); else delete sec.dataset.off;
}

/* Everything under a card's title sits in a box that scrolls once a card narrower than the page gets too tall
   (.card-scroll in app.css), so one long list doesn't stretch its whole row. The bottom fades while there's more. */
const cardSizes = 'ResizeObserver' in window ? new ResizeObserver((all) => all.forEach((x) => { const box = x.target.parentElement; if (box) { foldCard(box.parentElement); scrollEdge(box); } })) : null;
function scrollEdge(box) {
  const more = box.scrollHeight - box.clientHeight;
  const scrolls = more > 2 && getComputedStyle(box).overflowY === 'auto';
  box.style.setProperty('--bar', `${box.offsetWidth - box.clientWidth}px`);
  box.classList.toggle('more', scrolls && box.scrollTop < more - 2);
  // Reachable with Tab, so the arrow keys can scroll it
  if (scrolls) { box.tabIndex = 0; box.setAttribute('role', 'group'); box.setAttribute('aria-label', cardTitle(box.parentElement)); } else for (const x of ['tabindex', 'role', 'aria-label']) box.removeAttribute(x);
}
function scrollBody(sec) {
  if (sec.querySelector('.card-scroll')) return;
  const inner = h('div', { class: 'card-in' }, [...sec.children].filter((x) => !x.matches('.card-head')));
  const box = h('div', { class: 'card-scroll' }, inner);
  sec.append(box);
  box.addEventListener('scroll', () => scrollEdge(box), { passive: true });
  const btn = h('button', { class: 'card-fold', type: 'button', hidden: true });
  btn.addEventListener('click', () => {
    const open = !openCards.has(sec.dataset.card);
    keepOpen(sec.dataset.card, open);
    grow(box, () => foldCard(sec));
    // The button was at the end of a long card: go back to its title, not to whatever is now in that spot
    if (!open && sec.getBoundingClientRect().top < 90) sec.scrollIntoView({ block: 'start' });
  });
  sec.append(btn);
  // Tab, or a screen reader, can reach something further down in a short card: open it, so it can be seen
  inner.addEventListener('focusin', (e) => {
    if (!sec.classList.contains('folded') || e.target.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1) return;
    openCards.add(sec.dataset.card);
    foldCard(sec);
  });
  // Only what's inside is watched. It's as wide as the box, and folding doesn't change its size, so this can't set itself off
  if (cardSizes) { cardSizes.observe(inner); onLeave(() => cardSizes.unobserve(inner)); }
}

/* Phones: a long card starts short, with a button under it that opens the rest. Which ones are open is kept on the device.
   Not the cards people act on (what's playing, downloading or waiting for an OK), and not Home, which has Customize. */
const FOLD_AT = 330; // about six rows
const FOLD_MIN = 90; // no button for less than this
const NEVER_FOLD = new Set(['home', 'playing', 'downloads', 'waiting-for-your-ok']);
const phone = matchMedia('(max-width: 720px)');
const openCards = new Set((() => { try { return JSON.parse(localStorage.getItem('sb.openCards')) || []; } catch { return []; } })());
function keepOpen(key, open) {
  if (open) openCards.add(key); else openCards.delete(key);
  try { localStorage.setItem('sb.openCards', JSON.stringify([...openCards])); } catch { /* private mode */ }
}
function foldCard(sec) {
  const box = sec.querySelector(':scope > .card-scroll');
  const btn = sec.querySelector(':scope > .card-fold');
  const inner = box.firstElementChild;
  const { top, height } = inner.getBoundingClientRect();
  if (!height && !btn.hidden) return; // not on the page right now
  const long = phone.matches && !NEVER_FOLD.has(sec.dataset.card) && height > FOLD_AT + FOLD_MIN;
  const open = openCards.has(sec.dataset.card);
  btn.hidden = !long;
  sec.classList.toggle('folded', long && !open);
  if (!long) return box.style.removeProperty('--fold');
  // End after a whole row when there is one near, and say how many are left
  const rows = [...inner.querySelectorAll('.mon, .li, .svc-tile, .guest, .ct, .stack')].map((el) => ({ el, end: el.getBoundingClientRect().bottom - top })).filter((r) => r.end > 0);
  const ends = rows.map((r) => r.end).filter((y) => y <= FOLD_AT);
  const cut = Math.max(0, ...ends);
  const whole = cut > FOLD_AT * .6;
  box.style.setProperty('--fold', `${whole ? cut : FOLD_AT}px`);
  sec.classList.toggle('fold-fade', !whole);
  const left = rows.filter((r) => r.end > cut);
  const list = whole && left.length && left.every((r) => r.el.parentElement === left[0].el.parentElement) && rows.some((r) => r.end <= cut && r.el.parentElement === left[0].el.parentElement) && Math.max(...left.map((r) => r.end)) > height - 24;
  btn.textContent = open ? 'Show less' : list ? `Show ${left.length} more` : 'Show all';
  btn.setAttribute('aria-expanded', String(open));
  btn.setAttribute('aria-label', `${btn.textContent}: ${cardTitle(sec)}`);
}
phone.addEventListener('change', () => document.querySelectorAll('.g > section.card > .card-fold').forEach((b) => { foldCard(b.parentElement); scrollEdge(b.previousElementSibling); }));

/* Tabs: the dashboard's cards sorted into pages. Until somebody changes theirs they get these, and only the ones with a card on
   them show. A card can be on more than one. Each tab keeps its own order, and its own sizes and parts for its cards (look). */
const TAB_PRESETS = [
  ['overview', 'Overview', ['continue-watching', 'playing', 'waiting-for-your-ok', 'home', 'downloads', 'links']],
  ['media', 'Media', ['library', 'continue-watching', 'recently-added', 'trending', 'my-list', 'books', 'coming-up', 'music', 'reading', 'storyteller', 'lazylibrarian', 'photos', 'photoprism', 'kodi', 'maintainerr', 'trailarr', 'subtitles', 'indexers', 'autobrr', 'tdarr']],
  ['home', 'Home', ['home', 'cameras', 'meals', 'news', 'documents', 'bookmarks', 'games']],
  ['server', 'Server', ['servers', 'uptime', 'services', 'containers', 'stacks', 'hosts', 'netdata', 'nas', 'drives', 'cloud', 'files', 'sync', 'caddy', 'proxy', 'tunnels', 'tailnet', 'vpn', 'wgeasy', 'network', 'firewall', 'crowdsec', 'adblock', 'speed', 'github', 'code', 'healthchecks', 'n8n', 'notify', 'identity']],
  ['stats', 'Stats', ['signalbox-stats', 'plex-week', 'jellystat']],
];
const MAX_TABS = 12;
/** The preset tab a card belongs to, for one that isn't on any tab yet (a service that was just connected) */
const homeTab = (key) => (TAB_PRESETS.find(([id, , keys]) => id !== 'overview' && keys.includes(key)) || TAB_PRESETS.find(([, , keys]) => keys.includes(key)) || TAB_PRESETS[3])[0];

/** This person's tabs, for the cards on their dashboard right now (in their usual order). */
function dashTabs(defaults) {
  const hidden = new Set(S.dash.hidden);
  const keys = orderedKeys(defaults, S.dash.order);
  let tabs;
  if (S.dash.tabs) tabs = S.dash.tabs.map((t) => ({ ...t, cards: [...t.cards], look: { ...t.look } }));
  else if (S.me.role !== 'admin') tabs = [{ id: 'overview', name: 'Overview', cards: [], look: {} }]; // a handful of cards: one page
  else {
    tabs = TAB_PRESETS.map(([id, name, list]) => ({ id, name, cards: list.filter((k) => !hidden.has(k)), look: {} }));
    // They had put their cards in order before there were tabs: keep it on each one
    if (S.dash.order.length) for (const t of tabs) t.cards = [...keys.filter((k) => t.cards.includes(k)), ...t.cards.filter((k) => !keys.includes(k))];
    // Overview has the everyday part of the Home card. All of it is on the Home tab
    const mine = S.dash.cards.home || {};
    const off = new Set([...HOME_PARTS.filter((k) => !['security', 'lights', 'climate'].includes(k)), ...(mine.off || [])]);
    if (HOME_PARTS.some((k) => !off.has(k))) tabs[0].look.home = { ...mine, size: 'wide', off: [...off] };
  }
  const placed = new Set(tabs.flatMap((t) => t.cards));
  for (const k of keys) if (!placed.has(k) && !hidden.has(k)) (tabs.find((t) => t.id === homeTab(k)) || tabs[0]).cards.push(k);
  return tabs;
}
/** Size and parts of a card on the open tab */
const choiceOf = (key) => (S.dashTab && S.dashTab.look[key]) || S.dash.cards[key] || {};
/** Keep the tabs as they are now. One save after another, so a slower earlier one can't land on top of a newer one. */
function saveTabs(hidden = S.dash.hidden) {
  const body = { tabs: S.dashTabs.map(({ id, name, cards, look }) => ({ id, name, cards, look })), hidden };
  S.dash = { ...S.dash, ...body };
  S.dashSaving = (S.dashSaving || Promise.resolve()).then(() => api('/me/dashboard', { method: 'POST', body }));
  const done = S.dashSaving;
  S.dashSaving = done.catch((err) => toast('Couldn\'t save your layout', err.message, 'err'));
  return done;
}
/** A card on no tab at all has been put away: remember that, so it isn't taken for a new one. */
function putAway(keys) {
  const placed = new Set(S.dashTabs.flatMap((t) => t.cards));
  return [...new Set([...S.dash.hidden, ...keys])].filter((k) => !placed.has(k));
}
function openTab(id, first) {
  setHash(id === first ? '#/' : `#/?tab=${id}`);
  route();
}

/** The row of tabs. In edit mode it has all of them, a card can be dropped on one, and there's a button to make another. */
function tabStrip(tabs, editing) {
  const btns = tabs.map((t) => {
    const n = h('span', { class: 'cnt', hidden: true });
    const b = h('button', { type: 'button', 'data-tab': t.id, 'aria-pressed': String(t === S.dashTab), onclick: () => { if (t !== S.dashTab) { openTab(t.id, tabs[0].id); const on = document.querySelector('.rooms [aria-pressed=true]'); if (on) on.focus({ preventScroll: true }); } } }, h('span', { text: t.name }), n);
    b._count = n;
    return b;
  });
  if (editing && tabs.length < MAX_TABS) btns.push(h('button', { type: 'button', class: 'room-new', onclick: () => {
    const id = `t${Date.now().toString(36)}`;
    S.dashTabs.push({ id, name: 'New tab', cards: [], look: {} });
    saveTabs();
    openTab(id);
    const name = document.querySelector('.tab-name');
    if (name) name.select();
  } }, '+ New tab'));
  const el = h('div', { class: 'seg rooms', role: 'group', 'aria-label': 'Dashboard tabs' }, btns);
  const on = btns.find((b) => b.getAttribute('aria-pressed') === 'true');
  requestAnimationFrame(() => { if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; });
  return { el, count: (id, n, bad) => {
    const b = btns.find((x) => x.dataset.tab === id);
    if (!b) return;
    b._count.hidden = !n;
    b._count.textContent = n;
    b._count.classList.toggle('bad', !!bad);
    if (n) b.setAttribute('aria-label', `${b.firstChild.textContent}, ${n} need${n === 1 ? 's' : ''} attention`); else b.removeAttribute('aria-label');
  } };
}

/** Edit mode: the open tab's name, its place, what's on it, and a way to remove it. */
function tabTools(secs) {
  const t = S.dashTab;
  const i = S.dashTabs.indexOf(t);
  const name = h('input', { class: 'input tab-name', value: t.name, maxlength: 24, 'aria-label': 'Name of this tab' });
  name.addEventListener('change', () => {
    t.name = name.value.trim() || t.name;
    name.value = t.name;
    const b = document.querySelector('.rooms [aria-pressed=true]');
    if (b) b.firstChild.textContent = t.name;
    saveTabs();
  });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
  const shift = (by) => { S.dashTabs.splice(i, 1); S.dashTabs.splice(i + by, 0, t); saveTabs(); openTab(t.id); const b = document.querySelector(`[data-by="${by}"]`); if (b && !b.disabled) b.focus(); };
  const arrow = (by, text, label) => h('button', { class: 'btn small icon', type: 'button', 'data-by': by, 'aria-label': label, title: label, text, disabled: S.dashTabs[i + by] ? null : '', onclick: () => shift(by) });
  const del = S.dashTabs.length > 1 ? twoStep('Delete tab', `Delete ${t.name}?`, () => {
    S.dashTabs.splice(i, 1);
    const away = putAway(t.cards.filter((k) => secs.some((x) => x.dataset.card === k)));
    const gone = away.length - S.dash.hidden.length;
    saveTabs(away);
    openTab(S.dashTabs[Math.max(0, i - 1)].id);
    if (gone > 0) toast(`${t.name} is gone`, `${plural(gone, 'card')} from it ${gone === 1 ? 'isn\'t' : 'aren\'t'} on another tab. Add cards has ${gone === 1 ? 'it' : 'them'}.`);
  }) : null;
  return h('div', { class: 'tab-tools' }, name, arrow(-1, '←', 'Move this tab left'), arrow(1, '→', 'Move this tab right'), h('button', { class: 'btn primary small', type: 'button', text: 'Add cards', onclick: () => pickCards(secs) }), del);
}

/** Every card there is, with a switch for the open tab. */
function pickCards(secs) {
  const t = S.dashTab;
  const close = h('button', { class: 'btn small', type: 'button', text: 'Done' });
  let changed = false;
  const names = TAB_PRESETS.map(([id, name]) => [id === 'overview' ? 'Everyday' : name, secs.filter((x) => homeTab(x.dataset.card) === id)]);
  const list = names.filter(([, of]) => of.length).map(([name, of]) => h('section', { class: 'hd-kind' }, h('h3', { class: 'lbl', text: name }), h('div', { class: 'hd-rows' }, of.map((sec) => {
    const k = sec.dataset.card;
    const on = h('input', { type: 'checkbox', checked: t.cards.includes(k) ? '' : null, 'aria-label': `${cardTitle(sec)} on ${t.name}` });
    const where = h('small', { class: 'muted' });
    const say = () => { const also = S.dashTabs.filter((x) => x !== t && x.cards.includes(k)).map((x) => x.name); where.textContent = also.length ? `${on.checked ? 'Also on' : 'On'} ${also.join(', ')}` : on.checked ? '' : 'Not on any tab'; };
    say();
    on.addEventListener('change', () => {
      changed = true;
      t.cards = on.checked ? [...t.cards, k] : t.cards.filter((x) => x !== k);
      saveTabs(putAway(on.checked ? [] : [k]));
      say();
    });
    const logos = sec.querySelector('.head-logos');
    return h('div', { class: 'hd-row' }, h('label', { class: 'switch' }, on, logos ? logos.cloneNode(true) : null, h('span', { class: 'grow ellipsis' }, cardTitle(sec), where)));
  }))));
  const dlg = h('dialog', { class: 'sheet hd-sheet', 'aria-label': `Cards on ${t.name}` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Dashboard' }), h('h2', { text: `Cards on ${t.name}` })), close),
    h('p', { class: 'hint', text: 'A card can be on more than one tab. Services you connect later show up on a tab by themselves.' }), h('div', { class: 'hd-list' }, list));
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { takeAway(dlg); if (changed) route(); });
  document.body.append(dlg);
  dlg.showModal();
  close.focus();
}

/** Apply this person's layout to the grid. Only the open tab's cards stay on the page (the loaders of the others never start). */
function arrangeCards(grid, editing) {
  const secs = [...grid.children].filter((el) => el.matches('section.card'));
  secs.forEach(cardKey);
  const byKey = new Map(secs.map((sec) => [sec.dataset.card, sec]));
  S.dashTabs = dashTabs([...byKey.keys()]);
  const filled = (t) => t.cards.some((k) => byKey.has(k));
  const some = S.dashTabs.filter((t) => editing || filled(t));
  const tabs = some.length ? some : S.dashTabs.slice(0, 1);
  // #/?tab=server opens a tab, and #/?card=uptime the one with that card on it (the open one first, and Overview last)
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const card = byKey.get(q.get('card'));
  const has = (t) => t.cards.includes(q.get('card'));
  const last = card && S.dashTab && tabs.find((t) => t.id === S.dashTab.id && has(t));
  S.dashTab = last || (card && (tabs.find((t) => t.id !== 'overview' && has(t)) || tabs.find(has))) || tabs.find((t) => t.id === q.get('tab')) || tabs[0];
  if (q.has('card')) setHash(S.dashTab === tabs[0] ? '#/' : `#/?tab=${S.dashTab.id}`);
  const mine = S.dashTab.cards.map((k) => byKey.get(k)).filter(Boolean);
  secs.forEach((sec) => { if (!mine.includes(sec)) sec.remove(); });
  for (const sec of mine) {
    if (!sec.dataset.span) sec.dataset.span = SPANS.find((x) => sec.classList.contains(x)) || 's12';
    applyChoices(sec);
    scrollBody(sec);
    grid.append(sec);
  }
  fitSpans(mine);
  return { tabs, secs, target: card && mine.includes(card) ? card : null };
}
// A loader only runs for a card that's on the page
const shown = (el) => !!el && el.isConnected;

async function saveLayout(body) {
  try { S.dash = await api('/me/dashboard', { method: 'POST', body }); } catch (err) { toast('Couldn\'t save your layout', err.message, 'err'); }
}

/** Edit mode: arrows, a button to take it off this tab, and drag and drop on each card. Saved as they go. */
function editCards(grid) {
  const cards = () => [...grid.children].filter((el) => el.matches('section.card'));
  const save = () => {
    fitSpans(cards());
    // Cards of a service that isn't connected right now keep their place on the tab, after the rest
    const now = cards().map((x) => x.dataset.card);
    S.dashTab.cards = [...now, ...S.dashTab.cards.filter((k) => !now.includes(k) && !gone.has(k))];
    saveTabs(putAway([...gone])).catch(() => {});
  };
  const gone = new Set(); // taken off this tab, or moved to another
  const takeOut = (sec) => { gone.add(sec.dataset.card); sec.remove(); save(); if (!cards().length) route(); };
  const choose = (sec, change) => {
    const { size, off = [], order } = { ...choiceOf(sec.dataset.card), ...change };
    S.dashTab.look[sec.dataset.card] = { ...(size ? { size } : {}), ...(off.length ? { off } : {}), ...(order ? { order } : {}) };
    applyChoices(sec);
    save();
    if (sec.dataset.card === 'home' && change.off && S.homeAgain) S.homeAgain();
  };
  let dragging = null;
  for (const sec of cards()) {
    const name = cardTitle(sec);
    const up = h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Move ${name} up`, title: 'Move up', text: '↑' });
    const down = h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Move ${name} down`, title: 'Move down', text: '↓' });
    const out = h('button', { class: 'btn small', type: 'button', 'aria-label': `Take ${name} off this tab`, text: 'Take off' });
    up.addEventListener('click', () => { const p = sec.previousElementSibling; if (p && p.matches('section.card')) { grid.insertBefore(sec, p); save(); up.focus(); } });
    down.addEventListener('click', () => { const n = sec.nextElementSibling; if (n && n.matches('section.card')) { grid.insertBefore(n, sec); save(); down.focus(); } });
    out.addEventListener('click', () => {
      takeOut(sec);
      const left = S.dashTabs.filter((t) => t.cards.includes(sec.dataset.card)).map((t) => t.name);
      toast(`${name} is off this tab`, left.length ? `It's still on ${left.join(', ')}.` : 'Add cards puts it back.');
    });
    // Size: auto, or a width they pick
    const sizes = [['', 'Auto', 'automatic'], ...SIZES].map(([k, text, label]) => h('button', { type: 'button', 'data-size': k, 'aria-label': `Make ${name} ${label}`, title: k ? label[0].toUpperCase() + label.slice(1) : 'Automatic: fills its row', text }));
    const paintSize = () => sizes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.size === (sec.dataset.size || ''))));
    const setSize = (size) => { choose(sec, { size: size || undefined }); paintSize(); };
    sizes.forEach((b) => b.addEventListener('click', () => setSize(b.dataset.size)));
    paintSize();
    // Parts: tap one to leave it out
    const { parts = [], all = false } = CARD_PARTS[sec.dataset.card] || (LAB_CARDS.some(([k]) => k === sec.dataset.card) ? LAB_PARTS : {});
    const off = () => choiceOf(sec.dataset.card).off || [];
    const chips = parts.map(([k, label]) => {
      const b = h('button', { class: 'part', type: 'button', 'data-k': k, 'aria-pressed': String(!off().includes(k)), text: label });
      b.addEventListener('click', () => {
        const next = off().includes(k) ? off().filter((x) => x !== k) : [...off(), k];
        // "Stopped ones" and the status chips can't stand on their own
        if (all && !parts.some(([x]) => x !== 'stopped' && x !== 'chips' && !next.includes(x))) return toast('One part has to stay', `To take the whole card away, press Take off on ${name}.`);
        choose(sec, { off: next });
        b.setAttribute('aria-pressed', String(!next.includes(k)));
      });
      return b;
    });
    sec.prepend(h('div', { class: 'card-edit' }, h('div', { class: 'ce-top' }, h('span', { class: 'grip', 'aria-hidden': 'true', text: '⠿' }), h('b', { class: 'grow ellipsis', text: name }), up, down, out),
      h('div', { class: 'seg small ce-size', role: 'group', 'aria-label': `Size of ${name}` }, sizes),
      chips.length ? h('div', { class: 'ce-parts', role: 'group', 'aria-label': `What ${name} shows` }, chips) : null,
      sec.dataset.card === 'home' ? h('button', { class: 'btn small', type: 'button', text: 'Sections & devices', onclick: pickHomeDevices }) : null));
    // The right edge: pull it to resize. It snaps to the sizes above (which are also the keyboard's way to do this).
    const edge = h('div', { class: 'card-edge', 'aria-hidden': 'true', title: 'Pull to resize' });
    edge.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      sec.draggable = false;
      edge.setPointerCapture(e.pointerId);
      const left = sec.getBoundingClientRect().left;
      const col = (grid.clientWidth + parseFloat(getComputedStyle(grid).columnGap)) / 12;
      const was = sec.dataset.size || '';
      sec.classList.add('sizing');
      const move = (ev) => {
        const want = (ev.clientX - left) / col;
        const [k] = SIZES.reduce((a, x) => (Math.abs(x[3] - want) < Math.abs(a[3] - want) ? x : a));
        if (Math.abs(ev.clientX - e.clientX) < 12 || k === sec.dataset.size) return;
        sec.dataset.size = k;
        fitSpans(cards());
        paintSize();
      };
      const done = (ev) => {
        edge.removeEventListener('pointermove', move);
        edge.removeEventListener('pointerup', done);
        edge.removeEventListener('pointercancel', done);
        sec.classList.remove('sizing');
        sec.draggable = true;
        const now = ev.type === 'pointercancel' ? was : sec.dataset.size || '';
        if (now !== was) setSize(now); else { applyChoices(sec); fitSpans(cards()); paintSize(); }
      };
      edge.addEventListener('pointermove', move);
      edge.addEventListener('pointerup', done);
      edge.addEventListener('pointercancel', done);
    });
    sec.append(edge);
    sec.draggable = true;
    sec.addEventListener('dragstart', (e) => { dragging = sec; sec.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', sec.dataset.card); });
    sec.addEventListener('dragend', () => { sec.classList.remove('dragging'); if (dragging) { dragging = null; save(); } });
    sec.addEventListener('dragover', (e) => {
      if (!dragging || dragging === sec) return;
      e.preventDefault();
      const r = sec.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2 || (e.clientX > r.left + r.width / 2 && e.clientY > r.top);
      grid.insertBefore(dragging, after ? sec.nextSibling : sec);
    });
  }
  // Dropped on another tab: it moves there
  for (const b of document.querySelectorAll('.rooms [data-tab]')) {
    const to = S.dashTabs.find((t) => t.id === b.dataset.tab);
    if (!to || to === S.dashTab) continue;
    b.addEventListener('dragover', (e) => { if (dragging) { e.preventDefault(); b.classList.add('drop'); } });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', (e) => {
      e.preventDefault();
      b.classList.remove('drop');
      if (!dragging) return;
      const sec = dragging;
      const k = sec.dataset.card;
      dragging = null;
      if (!to.cards.includes(k)) to.cards.push(k);
      takeOut(sec);
      toast(`${cardTitle(sec)} moved to ${to.name}`);
    });
  }
}

/** Getting started: what's set up already ticks itself off. Admins get the full list; everyone else a short one. */
function guideCard(force) {
  const admin = S.me.role === 'admin';
  const body = h('div', { class: 'guide-steps' });
  const hideBtn = force ? null : h('button', { class: 'btn small', type: 'button', text: 'Hide the guide' });
  const sec = card('Getting started', hideBtn, h('p', { class: 'muted guide-intro', text: admin
    ? 'A few things to set up, in the order that makes sense. Each one ticks itself off once it\'s done. You can come back to any of them later.'
    : 'A couple of things that make SignalBox nicer to use.' }), body);
  sec.id = 'guide';
  sec.dataset.card = 'guide';
  sec.classList.add('s12', 'guide');
  if (hideBtn) {
    hideBtn.addEventListener('click', async () => {
      sec.remove();
      await saveLayout({ guide: 'hidden' });
      toast('Guide hidden', 'Bring it back from the dashboard\'s Edit layout.');
    });
  }
  const docs = (page) => `https://signalbox.site/docs/${page}/`;
  const steps = admin ? [
    ['arr', 'Connect Radarr and Sonarr', 'This is what lets people add movies and shows to their Watchlist, and it fills your Library.', '#/settings/services?open=radarr', 'Connect', docs('first-setup')],
    ['downloads', 'Add your download client', 'SABnzbd, NZBGet, qBittorrent, Transmission, Deluge, rTorrent or JDownloader. You\'ll see progress on everyone\'s Watchlist and can pause from here.', '#/settings/services?open=sabnzbd', 'Add one', docs('first-setup')],
    ['player', 'Connect Plex, Jellyfin or Emby', 'Optional. SignalBox plays your files on its own, but this adds what people are watching there, and their watchlists.', '#/settings/services?open=plex', 'Connect', docs('services/plex'), true],
    ['avatar', 'Pick a profile picture', 'Optional. It shows on the TV when someone picks who\'s watching.', '#/account?go=picture', 'Pick one', null, true],
    ['people', 'Invite the people you share with', 'Everyone gets their own sign-in, their own Watchlist and their own spot in each show.', '#/settings/people', 'Add people', docs('people-and-requests')],
    ['tv', 'Link a TV', 'Get the SignalBox app from the Roku Streaming Store, then scan the QR code it shows or type its code in Settings → TVs.', '#/tvs', 'Link a TV', docs('roku')],
    ['away', 'Reach it from away', 'Optional. Put SignalBox behind your reverse proxy or Tailscale, and give services a remote address so Open links work away from home.', '#/settings/services', 'Settings', docs('remote-access'), true],
    ['alerts', 'Get alerts on your phone', 'Optional. Turn on notifications on your Account page, and SignalBox tells you when a service goes down or a request needs approving.', '#/account?go=notifications', 'Set up', docs('notifications'), true],
    ['layout', 'Make the dashboard yours', 'Make your own tabs, move cards around and take off the ones you don\'t need. Each person\'s layout is their own.', null, 'Edit layout', null, true],
  ] : [
    ['list', 'Add something to your Watchlist', 'Search for a movie or show and add it. You\'ll see it come in, and it shows up in the Library when it\'s ready.', '#/list', 'Find something', docs('people-and-requests')],
    ['avatar', 'Pick a profile picture', 'It shows on the TV when someone picks who\'s watching.', '#/account?go=picture', 'Pick one', null, true],
    ['tv', 'Link your TV', 'Get the SignalBox app from the Roku Streaming Store, then scan the QR code it shows with your phone.', '#/tvs', 'Link a TV', docs('roku')],
    ['layout', 'Make the dashboard yours', 'Move cards around, take off the ones you don\'t need, or sort them into tabs.', null, 'Edit layout', null, true],
  ];
  const paint = (state) => {
    let left = 0;
    clear(body, steps.map(([key, title, text, href, label, doc, optional]) => {
      const done = !!state[key];
      if (!done && !optional) left++;
      const act = href ? h('a', { class: `btn small${done ? '' : ' primary'}`, href, text: done ? 'Open' : label })
        : h('button', { class: 'btn small', type: 'button', text: label });
      if (!href) act.addEventListener('click', () => { S.dashEdit = true; route(); });
      return h('div', { class: `guide-step${done ? ' done' : ''}`, 'data-step': key },
        h('span', { class: 'guide-tick', 'aria-hidden': 'true', text: done ? '✓' : '' }),
        h('div', { class: 'grow' },
          h('b', null, title, optional ? h('span', { class: 'lbl guide-opt', text: 'Optional' }) : null, done ? h('span', { class: 'sr', text: ' (done)' }) : null),
          h('p', { class: 'muted', text }),
          doc ? h('a', { class: 'lbl', href: doc, target: '_blank', rel: 'noopener', text: 'How to →' }) : null),
        act);
    }));
    const head = sec.querySelector('.card-head h2');
    let count = head.querySelector('.guide-left');
    if (!count) { count = h('span', { class: 'lbl guide-left' }); head.append(count); }
    count.textContent = left ? `${left} to go` : 'All set';
  };
  paint({});
  api('/guide').then(paint, () => {});
  return sec;
}

function renderDashboard() {
  document.title = 'Dashboard · SignalBox';
  const admin = S.me.role === 'admin';
  const c = S.connected;
  const anyService = Object.values(c).some(Boolean);
  const heroTitle = h('h1');
  const day = h('p', { class: 'muted' });
  const hero = h('div', { class: 'dash-top' }, h('div', { class: 'dash-hi' }, heroTitle, day));
  const greet = () => {
    const now = new Date();
    const hour = now.getHours();
    const hi = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    if (heroTitle.dataset.hi !== hi) { heroTitle.dataset.hi = hi; clear(heroTitle, `${hi}, ${S.me.displayName}`); }
    day.textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  };

  const main = shell('/', hero);
  main.classList.add('dash');
  togetherStrip(main);

  if (admin && !anyService) {
    clear(heroTitle, 'Let\'s get ', h('span', { class: 'glow', text: 'connected.' }));
    add(main, guideCard(true));
    return;
  }
  every(60000, greet);

  const grid = h('div', { class: 'g' });

  add(main, grid);

  // Continue watching (everyone)
  let watching;
  if (c.radarr || c.sonarr) {
    const sec = card('Continue watching', h('a', { class: 'lbl', href: '#/library', style: 'color:var(--cyan)', text: 'Library →' }), h('div', { class: 'row-scroll' }));
    sec.classList.add('s12');
    sec.hidden = true;
    grid.append(sec);
    watching = sec;
  }

  // Library: find something you have, or add something new (everyone)
  if (c.radarr || c.sonarr) grid.append(libraryCard());

  // Now playing (admin)
  let playingBody, downBody, pauseBtn;
  if (admin && (c.plex || c.jellyfin || c.emby || c.navidrome || c.radarr || c.sonarr)) {
    playingBody = h('div', { class: 'divided cols2' });
    const sec = card('Now playing', h('span', { class: 'lbl', id: 'playing-sum' }), playingBody);
    sec.querySelector('h2').append(h('span', { class: 'lbl live-tag', text: 'Live' }));
    sec.id = 'playing';
    sec.classList.add('s7');
    grid.append(sec);
  }
  let limitSeg;
  if (admin && anyDl(c)) {
    downBody = h('div');
    limitSeg = speedLimits();
    pauseBtn = h('button', { class: 'btn small', type: 'button', text: 'Pause all' });
    pauseBtn.addEventListener('click', async () => {
      const pausing = pauseBtn.dataset.paused !== '1';
      busy(pauseBtn, true, pausing ? 'Pausing…' : 'Resuming…');
      try { await api(`/downloads/${pausing ? 'pause' : 'resume'}`, { method: 'POST' }); } catch (err) { toast('Couldn\'t change downloads', err.message, 'err'); }
      busy(pauseBtn, false, pausing ? 'Resume all' : 'Pause all');
      pauseBtn.dataset.paused = pausing ? '1' : '0';
    });
    const sec = card({ title: 'Downloads', logos: DL_CLIENTS }, pauseBtn, downBody, limitSeg.el, h('a', { class: 'lbl', href: '#/downloads', style: 'display:block;margin-top:12px;color:var(--cyan)', text: 'All downloads →' }));
    sec.classList.add(playingBody ? 's5' : 's12');
    grid.append(sec);
  }

  // Watchlist (everyone)
  let listBody;
  if (c.radarr || c.sonarr) {
    listBody = h('div', { class: 'divided cols2' });
    const sec = card({ title: 'Watchlist', logos: ['radarr', 'sonarr'] }, h('a', { class: 'lbl', href: '#/list', style: 'color:var(--cyan)', text: 'Open Watchlist →' }), listBody);
    sec.dataset.card = 'my-list'; // its key from when it was called My list, so saved layouts keep it
    sec.classList.add(admin ? 's7' : 's12');
    grid.append(sec);
  }

  // Requests (admin): waiting for an OK, approved, denied
  let waitBody;
  const reqTabs = segTabs([['pending', 'Pending'], ['approved', 'Approved'], ['denied', 'Denied']], 'pending', () => paintRequests());
  let reqItems = null;
  const paintRequests = () => {
    if (!reqItems) return;
    const tab = reqTabs.value();
    const by = { pending: [], approved: [], denied: [] };
    // Library titles somebody saved to watch later were never a request
    reqItems.forEach((x) => { if (by[x.status] && !x.saved) by[x.status].push(x); });
    reqTabs.count('pending', by.pending.length);
    const list = by[tab];
    if (tab !== 'pending') list.sort((a, b) => (b.decidedAt || b.createdAt) - (a.decidedAt || a.createdAt));
    if (!list.length) {
      const EMPTY = { pending: ['All caught up', 'New requests from your people show up here.'], approved: ['None yet', 'Requests you approve show up here.'], denied: ['None', 'Requests you turn down show up here.'] };
      return refill(waitBody, [], h('div', { class: 'empty' }, h('b', { text: EMPTY[tab][0] }), EMPTY[tab][1]));
    }
    refill(waitBody, list.slice(0, 8), wideOnly(4, list.slice(0, 8).map((it) => (tab === 'pending' ? pendingRow(it, () => {}) : decidedRow(it)))));
  };
  if (admin && (c.radarr || c.sonarr)) {
    waitBody = h('div', { class: 'divided cols2' });
    const sec = card('Requests', h('a', { class: 'lbl', href: '#/requests', style: 'color:var(--cyan)', text: 'All requests →' }), reqTabs.el, waitBody);
    sec.dataset.card = 'waiting-for-your-ok'; // its key from before it had tabs, so saved layouts keep it
    sec.classList.add('s5');
    grid.append(sec);
  }

  // Links: their own bookmarks (everyone)
  const linksSec = linksCard();
  grid.append(linksSec);

  // Recently added: Radarr, Sonarr and every media server, each title once (everyone)
  let recentBody;
  if (c.radarr || c.sonarr || c.plex || c.jellyfin || c.emby || c.kodi) {
    recentBody = h('div', { class: 'shelf shelf-x' });
    const sec = card({ title: 'Recently added', logos: ['radarr', 'sonarr', 'plex', 'jellyfin', 'emby', 'kodi'] }, null, recentBody);
    sec.classList.add('s12');
    grid.append(sec);
  }

  // Trending: popular movies and shows, in the library or not (everyone)
  let trendBody;
  let trendNote;
  if (S.discover && (c.radarr || c.sonarr)) {
    trendBody = h('div', { class: 'shelf shelf-x' }, h('p', { class: 'muted', text: 'Looking up what\'s popular…' }));
    trendNote = h('p', { class: 'hint trend-note', hidden: true });
    const sec = card('Trending', null, trendBody, trendNote);
    sec.id = 'trending';
    sec.classList.add('s12');
    grid.append(sec);
  }

  // Coming up
  let calBody;
  if (c.radarr || c.sonarr) {
    calBody = h('div', { class: 'divided cols2' });
    const sec = card({ title: 'Coming up', logos: ['radarr', 'sonarr'] }, h('span', { class: 'lbl', text: 'Next 7 days' }), calBody);
    sec.classList.add(c.audiobookshelf ? 's5' : 's12');
    grid.append(sec);
  }

  // Books: this person's own listening (everyone)
  let booksBody;
  if (c.audiobookshelf) {
    booksBody = h('div');
    const sec = card({ title: 'Continue listening', logos: ['audiobookshelf'] }, h('a', { class: 'lbl', href: '#/books', style: 'color:var(--cyan)', text: 'All books →' }), booksBody);
    sec.id = 'books';
    sec.classList.add(c.radarr || c.sonarr ? 's7' : 's12');
    grid.append(sec);
  }

  // Indexers (Prowlarr) and subtitles (Bazarr), admin
  let idxBody;
  let subBody;
  if (admin && c.prowlarr) {
    idxBody = h('div');
    const sec = card({ title: 'Indexers', logos: ['prowlarr'] }, h('span', { class: 'lbl', text: 'Today' }), idxBody);
    sec.classList.add(c.bazarr ? 's7' : 's12');
    grid.append(sec);
  }
  if (admin && c.bazarr) {
    subBody = h('div');
    const sec = card({ title: 'Subtitles', logos: ['bazarr'] }, h('span', { class: 'lbl', text: 'Missing' }), subBody);
    sec.classList.add(c.prowlarr ? 's5' : 's12');
    grid.append(sec);
  }

  // SignalBox stats: what people watch in SignalBox itself, admin
  let statsBody;
  let statsTabs;
  if (admin && (c.radarr || c.sonarr)) {
    statsBody = h('div');
    statsTabs = segTabs([['7', '7 days'], ['30', '30 days'], ['365', '1 year']], S.statsDays || '7', (v) => { S.statsDays = v; statsBody.load(); });
    const sec = card('SignalBox stats', statsTabs.el, statsBody);
    sec.id = 'signalbox-stats';
    sec.classList.add('s12');
    grid.append(sec);
  }

  // Plex this week (Tautulli), admin
  let weekBody;
  if (admin && c.tautulli) {
    weekBody = h('div');
    const sec = card({ title: 'Plex this week', logos: ['tautulli'] }, h('span', { class: 'lbl', text: 'Last 7 days' }), weekBody);
    sec.id = 'plex-week';
    sec.classList.add('s12');
    grid.append(sec);
  }

  // Music (Lidarr and Navidrome), admin
  let musicBody;
  if (admin && (c.lidarr || c.navidrome)) {
    musicBody = h('div');
    const sec = card({ title: 'Music', logos: ['lidarr', 'navidrome'] }, null, musicBody);
    sec.id = 'music';
    sec.classList.add('s12');
    grid.append(sec);
  }

  // Homelab (admin): servers, uptime, ad blocking, photos
  const lab = {};
  const labCard = (key, opts, right, span) => {
    lab[key] = h('div');
    const sec = card(opts, right, lab[key]);
    sec.id = key;
    sec.classList.add(span);
    grid.append(sec);
  };
  if (admin && c.proxmox) labCard('servers', { title: 'Servers', logos: ['proxmox'] }, null, 's12');
  const uptimeOn = c.uptimekuma || c.gatus;
  const dnsOn = c.pihole || c.adguard || c.technitium;
  if (admin && uptimeOn) labCard('uptime', { title: 'Uptime', logos: ['uptimekuma', 'gatus'].filter((x) => c[x]) }, h('span', { class: 'lbl', id: 'uptime-sum' }), dnsOn ? 's7' : 's12');
  if (admin && dnsOn) labCard('adblock', { title: 'Ad blocking', logos: ['pihole', 'adguard', 'technitium'].filter((x) => c[x]) }, h('span', { class: 'lbl', text: 'Last 24 h' }), uptimeOn ? 's5' : 's12');
  if (admin && (c.traefik || c.npm)) labCard('proxy', { title: 'Reverse proxy', logos: ['traefik', 'npm'].filter((x) => c[x]) }, h('span', { class: 'lbl', id: 'proxy-sum' }), 's12');
  if (admin && c.scrutiny) labCard('drives', { title: 'Drives', logos: ['scrutiny'] }, h('span', { class: 'lbl', id: 'drives-sum' }), c.gluetun ? 's7' : 's12');
  const readers = ['kavita', 'komga', 'grimmory', 'bookorbit', 'calibreweb'].filter((x) => c[x]);
  if (admin && readers.length) labCard('reading', { title: 'Reading', logos: readers }, h('span', { class: 'lbl', id: 'reading-sum' }), 's12');
  if (admin && c.frigate) labCard('cameras', { title: 'Cameras', logos: ['frigate'] }, h('span', { class: 'lbl', id: 'cameras-sum' }), 's12');
  if (admin && (c.unraid || c.truenas || c.synology)) labCard('nas', { title: 'Storage servers', logos: ['unraid', 'truenas', 'synology'].filter((x) => c[x]) }, h('span', { class: 'lbl', id: 'nas-sum' }), 's12');
  if (admin && (c.dockge || c.komodo)) labCard('stacks', { title: 'Stacks', logos: ['dockge', 'komodo'].filter((x) => c[x]) }, h('span', { class: 'lbl', id: 'stacks-sum' }), 's12');
  if (admin && c.ntfy) labCard('notify', { title: 'Notifications', logos: ['ntfy'] }, h('span', { class: 'lbl', id: 'notify-sum' }), c.authentik ? 's7' : 's12');
  if (admin && c.authentik) labCard('identity', { title: 'Sign-ins', logos: ['authentik'] }, null, c.ntfy ? 's5' : 's12');
  const mealsOn = c.mealie || c.tandoor;
  if (admin && mealsOn) labCard('meals', { title: 'Meals', logos: ['mealie', 'tandoor'] }, h('span', { class: 'lbl', id: 'meals-sum' }), c.freshrss ? 's7' : 's12');
  if (admin && c.freshrss) labCard('news', { title: 'News', logos: ['freshrss'] }, h('span', { class: 'lbl', id: 'news-sum' }), mealsOn ? 's5' : 's12');
  if (admin && c.github && /^#\/\?zip=[0-9a-f]{32}$/.test(location.hash)) { const id = location.hash.slice(7); history.replaceState(history.state, '', '#/'); zipSheet({ id }); }
  if (admin && c.github) labCard('github', { title: 'GitHub', logos: ['github'] }, h('span', { class: 'lbl', id: 'github-sum' }), 's6');
  // 0.28.0: the simpler services share one card shape (paintLab)
  for (const [key, title, ids] of LAB_CARDS) {
    const on = ids.filter((x) => c[x]);
    if (admin && on.length) labCard(key, { title, logos: on }, h('span', { class: 'lbl', id: `${key}-sum` }), 's6');
  }
  if (admin && c.gluetun) labCard('vpn', { title: 'VPN', logos: ['gluetun'] }, null, 's6'); // short, like Trailers above it, so they share a row
  if (admin && c.unifi) labCard('network', { title: 'Network', logos: ['unifi'] }, h('span', { class: 'lbl', id: 'network-sum' }), c.tailscale ? 's6' : 's12');
  if (admin && c.tailscale) labCard('tailnet', { title: 'Tailnet', logos: ['tailscale'] }, h('span', { class: 'lbl', id: 'tailnet-sum' }), 's6');
  if (admin && c.homeassistant) labCard('home', { title: 'Home', logos: ['homeassistant'] }, null, 's12');
  if (admin && (c.docker || c.portainer)) labCard('containers', { title: 'Containers', logos: ['docker', 'portainer'] }, h('span', { class: 'lbl', id: 'containers-sum' }), 's12');
  if (admin && c.immich) labCard('photos', { title: 'Photos', logos: ['immich'] }, null, 's12');
  if (admin && c.speedtest) labCard('speed', { title: 'Internet speed', logos: ['speedtest'] }, null, c.paperless ? 's5' : 's12');
  if (admin && c.paperless) labCard('documents', { title: 'Documents', logos: ['paperless'] }, null, c.speedtest ? 's7' : 's12');
  if (admin && (c.glances || c.beszel)) labCard('hosts', { title: 'Hosts', logos: ['beszel', 'glances'] }, h('span', { class: 'lbl', id: 'hosts-sum' }), 's12');
  if (admin && c.syncthing) labCard('sync', { title: 'Syncthing', logos: ['syncthing'] }, h('span', { class: 'lbl', id: 'sync-sum' }), c.tdarr ? 's7' : 's12');
  if (admin && c.tdarr) labCard('tdarr', { title: 'Transcoding', logos: ['tdarr'] }, null, c.syncthing ? 's5' : 's12');
  if (admin && c.nextcloud) labCard('cloud', { title: 'Nextcloud', logos: ['nextcloud'] }, h('span', { class: 'lbl', id: 'cloud-sum' }), 's12');

  // Services (admin)
  let svcBody;
  if (admin) {
    svcBody = h('div', { class: 'tiles svc-tiles' });
    const sec = card('Services', h('a', { class: 'lbl', href: '#/settings/services', style: 'color:var(--cyan)', text: 'Manage →' }), svcBody);
    sec.classList.add('s12');
    grid.append(sec);
  }

  /* --- this person's layout --- */
  const editing = !!S.dashEdit;
  const { tabs, secs, target } = arrangeCards(grid, editing);
  const strip = tabStrip(tabs, editing);
  const layoutBar = h('div', { class: 'layout-bar' });
  if (editing) {
    grid.classList.add('editing');
    const done = h('button', { class: 'btn primary small', type: 'button', text: 'Done' });
    const reset = h('button', { class: 'btn small', type: 'button', text: 'Reset to default' });
    done.addEventListener('click', async () => { await S.dashSaving; S.dashEdit = false; route(); });
    reset.addEventListener('click', async () => { await S.dashSaving; await saveLayout({ reset: true }); route(); });
    const guideBtn = S.dash.guide === 'hidden' ? h('button', { class: 'btn small', type: 'button', text: 'Show the getting-started guide' }) : null;
    if (guideBtn) guideBtn.addEventListener('click', async () => { await saveLayout({ guide: 'open' }); route(); });
    add(layoutBar, [h('p', { class: 'grow muted', text: 'Put cards in order by dragging them or with the arrows, or drop one on another tab. Pick a size, or pull the right edge, and tap the parts you don\'t need. This only changes your own dashboard.' }), guideBtn, reset, done]);
    layoutBar.classList.add('card', 'editing');
    hero.after(layoutBar, strip.el, tabTools(secs));
    if (!grid.children.length) grid.append(h('div', { class: 'tab-empty' }, h('b', { text: 'Nothing on this tab yet' }), h('p', { class: 'muted', text: 'It shows on your dashboard once it has a card.' }), h('button', { class: 'btn primary', type: 'button', text: 'Add cards', onclick: () => pickCards(secs) })));
    editCards(grid);
  } else {
    const edit = h('button', { class: 'btn small ghost', type: 'button', text: 'Edit layout' });
    edit.addEventListener('click', () => { S.dashEdit = true; route(); });
    add(layoutBar, [edit]);
    hero.firstChild.append(layoutBar);
    if (tabs.length > 1) hero.after(strip.el);
  }
  // Year in review and the getting-started guide are on the first tab
  const first = S.dashTab === tabs[0] && !editing;
  if (first) yearBanner(grid);
  if (admin && !editing) needsYou(hero, strip, tabs);
  if (target) requestAnimationFrame(() => jumpTo(target));
  if (S.dash.guide !== 'hidden' && first) main.insertBefore(guideCard(false), grid);

  /* --- loaders --- */
  if (watching && shown(watching)) paintContinue(watching);
  if (shown(playingBody) || shown(downBody)) {
    every(3000, async () => {
      let l;
      try { l = await api('/live'); } catch { return; }
      if (shown(playingBody) && l.playing) paintPlaying(playingBody, l.playing);
      if (shown(downBody) && l.downloads) { paintDownloadsMini(downBody, l.downloads, pauseBtn); limitSeg.show(l.downloads.limit); }
    });
  }
  if (shown(svcBody)) {
    every(30000, async () => {
      let hlt;
      try { hlt = await api('/health'); } catch { return; }
      // The tile opens the service itself (its remote address when away from home); the gear goes to its settings
      refill(svcBody, hlt.services, hlt.services.map((x) => {
        const open = x.links ? pickUrl(x.links.local, x.links.remote) : null;
        return h('div', { class: 'card tile svc-tile', style: 'padding:14px 16px' },
          h('div', { class: 'row' }, svcLogo(x.id, x.name, 24),
            open ? h('a', { class: 'svc-open', href: open, target: '_blank', rel: 'noopener noreferrer', title: `Open ${x.name}`, text: x.name }) : h('b', { style: 'color:var(--white)', text: x.name }),
            h('span', { class: `dot${x.up ? '' : ' down'}`, style: 'margin-left:auto' })),
          h('div', { class: 'row', style: 'margin-top:4px' }, h('span', { class: 'sub grow', text: x.up ? `${x.ms} ms${x.version && x.id === 'vaultwarden' ? ` · v${x.version}` : ''}` : x.error }),
            h('a', { class: 'svc-gear', href: `#/settings/services?open=${x.id}`, 'aria-label': `${x.name} settings`, title: 'Settings', text: '⚙' })));
      }));
    });
  }
  if (shown(linksSec)) linksSec.load();
  if (shown(idxBody)) paintIndexers(idxBody);
  if (shown(subBody)) paintSubtitles(subBody);
  if (shown(statsBody)) paintStats(statsBody, statsTabs.value);
  if (shown(weekBody)) paintWeek(weekBody);
  if (shown(musicBody)) paintMusic(musicBody);
  if (shown(lab.servers)) paintServers(lab.servers);
  if (shown(lab.uptime)) paintUptime(lab.uptime);
  if (shown(lab.adblock)) paintAdblock(lab.adblock);
  if (shown(lab.photos)) paintPhotos(lab.photos);
  if (shown(lab.home)) paintHome(lab.home);
  if (shown(lab.containers)) paintContainers(lab.containers);
  if (shown(lab.speed)) paintSpeed(lab.speed);
  if (shown(lab.documents)) paintDocuments(lab.documents);
  if (shown(lab.hosts)) paintHosts(lab.hosts);
  if (shown(lab.sync)) paintSync(lab.sync);
  if (shown(lab.tdarr)) paintTdarr(lab.tdarr);
  if (shown(lab.cloud)) paintCloud(lab.cloud);
  if (shown(lab.proxy)) paintProxy(lab.proxy);
  if (shown(lab.drives)) paintDrives(lab.drives);
  if (shown(lab.vpn)) paintVpn(lab.vpn);
  if (shown(lab.reading)) paintReading(lab.reading);
  if (shown(lab.cameras)) paintCameras(lab.cameras);
  if (shown(lab.nas)) paintNas(lab.nas);
  if (shown(lab.network)) paintNetwork(lab.network);
  if (shown(lab.tailnet)) paintTailnet(lab.tailnet);
  if (shown(lab.stacks)) paintStacks(lab.stacks);
  if (shown(lab.notify)) paintNotify(lab.notify);
  if (shown(lab.identity)) paintIdentity(lab.identity);
  if (shown(lab.meals)) paintMeals(lab.meals);
  if (shown(lab.news)) paintNews(lab.news);
  if (shown(lab.github)) paintGithub(lab.github);
  for (const [key] of LAB_CARDS) if (shown(lab[key])) paintLab(lab[key], key);
  if (shown(listBody)) {
    every(3000, async () => {
      let d;
      try { d = await api('/list'); } catch (err) { clear(listBody, h('p', { class: 'err-line', text: err.message })); return; }
      watchReady(d.items);
      if (!d.items.length) {
        clear(listBody, h('div', { class: 'empty' }, h('b', { text: 'Nothing on your Watchlist yet' }), 'Add a movie or show and watch it come in here.', h('div', { style: 'margin-top:14px' }, h('a', { class: 'btn primary', href: '#/list', text: 'Find something' }))));
        return;
      }
      refill(listBody, d.items, wideOnly(admin ? 4 : 6, d.items.slice(0, 8).map((it) => {
        const color = STATE_COLOR[it.progress.state] || 'var(--cyan)';
        return maybeLink(listHref(it), { class: 'li' }, poster(it.poster, it.title),
          h('div', { class: 'grow' },
            h('div', { class: 'row', style: 'justify-content:space-between' }, h('b', { class: 'ellipsis', text: it.title }), h('span', { class: 'mono', style: `color:${color};font-size:12px;letter-spacing:calc(.12em * var(--spread, 1));text-transform:var(--caps, uppercase);white-space:nowrap`, text: it.progress.label })),
            h('div', { style: 'margin:8px 0 6px' }, bar(it.progress.pct, color)),
            h('div', { class: 'meta', text: it.progress.why })));
      })));
    });
  }
  if (shown(waitBody)) {
    every(5000, async () => {
      let d;
      try { d = await api('/requests'); } catch (err) { clear(waitBody, h('p', { class: 'err-line', text: err.message })); return; }
      // Don't redraw under someone typing a reason for denying
      if (waitBody.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
      reqItems = d.items;
      paintRequests();
    });
  }
  if (shown(recentBody)) {
    api('/recent').then((d) => {
      if (d.error) return clear(recentBody, h('p', { class: 'err-line', text: d.error }));
      if (!d.items || !d.items.length) return clear(recentBody, h('p', { class: 'muted', text: 'Nothing new yet.' }));
      clear(recentBody, d.items.slice(0, 20).map((it) => maybeLink(it.link, { title: it.link ? `Open ${it.title}` : null }, poster(it.poster, it.title, 'lg'), h('div', { class: 't ellipsis', text: it.title }), h('div', { class: 'd', text: `${it.detail} · ${ago(it.addedAt)}` }))));
    }).catch(() => {});
  }
  if (shown(trendBody)) {
    const load = (again) => api('/discover').then((d) => {
      if (!trendBody.isConnected) return;
      if (d.items.length) clear(trendBody, d.items.map(trendTile));
      else if (!d.loading) clear(trendBody, h('p', { class: d.error ? 'err-line' : 'muted', text: d.error || 'Nothing to show right now.' }));
      trendNote.hidden = !(d.sources && d.sources.show === 'tvmaze');
      if (!trendNote.hidden) clear(trendNote, 'Shows are picked from ', h('a', { href: 'https://www.tvmaze.com', target: '_blank', rel: 'noopener noreferrer', text: 'TVmaze' }), ': popular ones with new episodes this week.');
      // Part of it is still being looked up (only the first time after a restart)
      if (d.loading && again) setTimeout(() => { if (shown(trendBody)) load(again - 1); }, 6000);
    }).catch((err) => clear(trendBody, h('p', { class: 'err-line', text: err.message })));
    load(5);
  }
  if (shown(calBody)) {
    api('/calendar').then((d) => {
      if (d.error) return clear(calBody, h('p', { class: 'err-line', text: d.error }));
      if (!d.items || !d.items.length) return clear(calBody, h('p', { class: 'muted', text: 'Nothing airing or releasing in the next week.' }));
      clear(calBody, wideOnly(6, d.items.slice(0, 12).map((it) => maybeLink(it.link, { class: 'li', style: 'padding:10px 0' },
        h('div', { class: 'mono', style: 'width:92px;flex:none;color:var(--cyan);font-size:13px', text: whenDay(it.at) }),
        h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: 'display:block', text: it.title }), h('div', { class: 'meta', text: `${it.detail}${it.type === 'episode' ? ` · ${whenTime(it.at)}` : ''}` })),
        it.hasFile ? h('span', { class: 'tag', style: 'color:var(--green)', text: 'Ready' }) : null))));
    }).catch(() => {});
  }
  if (shown(booksBody)) {
    (async () => {
      let d;
      try { d = await api('/continue'); } catch { return; }
      const l = d.listening || {};
      if (l.error) return clear(booksBody, h('p', { class: 'err-line', text: l.error }));
      if ((l.items || []).length) {
        clear(booksBody, h('div', { class: 'divided' }, l.items.slice(0, 4).map((b) => h('a', { class: 'li', href: `#/book/${b.id}`, style: 'color:inherit' },
          poster(b.cover, b.title, 'book'),
          h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: 'display:block', text: b.title }),
            h('div', { class: 'meta', text: [b.author, `${hoursMin(b.left)} left`].filter(Boolean).join(' · ') }),
            h('div', { style: 'margin-top:8px' }, bar(b.pct, 'var(--amber)'))),
          h('span', { class: 'mono', style: 'color:var(--amber)', text: `${b.pct}%` })))));
        return;
      }
      let r;
      try { r = await api('/books/list?limit=4'); } catch (err) { return clear(booksBody, h('p', { class: 'err-line', text: err.message })); }
      if (!r.items.length) return clear(booksBody, h('p', { class: 'muted', text: 'No books yet.' }));
      clear(booksBody, h('p', { class: 'muted', style: 'margin-bottom:10px', text: 'Nothing in progress. Newest in the library:' }),
        h('div', { class: 'divided' }, r.items.map((b) => h('a', { class: 'li', href: `#/book/${b.id}`, style: 'color:inherit' }, poster(b.cover, b.title, 'book'),
          h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: 'display:block', text: b.title }), h('div', { class: 'meta', text: [b.author, b.durationSec ? hoursMin(b.durationSec) : ''].filter(Boolean).join(' · ') }))))));
    })();
  }
}

/** What needs an admin, next to the greeting: requests that are waiting and what's under the bell. Each one goes to its card or
 *  page, and a tab with something wrong on it says how many. Plain news, like a new version, stays under the bell. */
function needsYou(hero, strip, tabs) {
  const box = h('div', { class: 'needs' });
  hero.append(box);
  const chip = (level, text, href) => h(href ? 'a' : 'span', { class: `need ${level}`, href: href || null, title: text }, h('span', { class: 'd', 'aria-hidden': 'true' }), h('span', { class: 'ellipsis', text }));
  let was = '';
  S.onNeeds = () => {
    if (!box.isConnected || !S.alerts) return;
    const now = JSON.stringify([S.alerts, S.pending]);
    if (now === was) return;
    was = now;
    const all = S.alerts.filter((a) => a.level !== 'info');
    const list = [...all.filter((a) => a.level === 'bad'), ...(S.pending ? [{ level: 'warn', title: `${plural(S.pending, 'request')} waiting`, href: '#/requests' }] : []), ...all.filter((a) => a.level !== 'bad')];
    const max = list.length > 4 ? 3 : 4;
    clear(box, list.length ? list.slice(0, max).map((a) => chip(a.level, a.title, a.href)) : chip('ok', 'All signals green'),
      list.length > max ? h('button', { class: 'need', type: 'button', text: `${list.length - max} more`, onclick: (e) => { e.stopPropagation(); const b = document.querySelector('.top .bell'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); } }) : null);
    for (const t of tabs) {
      if (t.id === 'overview') continue; // it has the list itself
      const here = all.filter((a) => { const key = a.kind === 'down' ? 'services' : (/[?&]card=([a-z0-9-]+)/.exec(a.href) || [])[1]; return key && t.cards.includes(key); });
      strip.count(t.id, here.length, here.some((a) => a.level === 'bad'));
    }
  };
  S.onNeeds();
}

/* Prowlarr: are the indexers working, and what did they do today */
const statBox = (n, label, color) => h('div', { class: 'stat' }, h('b', { style: color ? `color:${color}` : null, text: String(n) }), h('span', { class: 'lbl', text: label }));
async function paintIndexers(body) {
  const resultBox = h('div');
  const testBtn = h('button', { class: 'btn small', type: 'button', text: 'Test all indexers' });
  const testRow = h('div', { class: 'btns', style: 'margin-top:12px' }, testBtn);
  testBtn.addEventListener('click', async () => {
    busy(testBtn, true, 'Testing…');
    try {
      const r = await api('/indexers/test', { method: 'POST' });
      clear(resultBox, h('p', { class: r.ok ? 'ok-line' : 'err-line', style: 'margin-top:10px', text: r.message }),
        r.failed.map((f) => h('p', { class: 'meta', style: 'margin-top:4px', text: `${f.name}: ${f.why || 'failed'}` })));
      load();
    } catch (err) { clear(resultBox, h('p', { class: 'err-line', style: 'margin-top:10px', text: err.message })); }
    busy(testBtn, false, 'Test all indexers');
  });
  async function load() {
    let d;
    try { d = await api('/indexers'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    const working = d.enabled - d.failing.length;
    clear(body,
      h('div', { class: 'stats' },
        statBox(`${working}/${d.enabled}`, 'Working', d.failing.length ? 'var(--amber)' : 'var(--green)'),
        statBox(d.today.grabs, 'Grabs'), statBox(d.today.queries, 'Searches'),
        d.today.failed ? statBox(d.today.failed, 'Failed', 'var(--red)') : null),
      d.failing.length ? h('div', { class: 'divided', style: 'margin-top:10px' }, d.failing.map((f) => h('div', { class: 'li', style: 'padding:8px 0' },
        h('span', { class: 'dot down' }), h('b', { class: 'grow', text: f.name }), h('span', { class: 'meta', text: `paused until ${whenTime(f.until)}` })))) : null,
      d.health.map((x) => h('p', { class: x.type === 'error' ? 'err-line' : 'meta', style: `margin-top:8px${x.type === 'warning' ? ';color:var(--amber)' : ''}`, text: x.message })),
      !d.failing.length && d.busiest.length ? h('p', { class: 'meta', style: 'margin-top:10px', text: `Busiest: ${d.busiest.slice(0, 3).map((b) => `${b.name} (${plural(b.grabs, 'grab')})`).join(' · ')}` }) : null,
      testRow, resultBox);
  }
  load();
  every(60000, load);
}

/* What people watch in SignalBox itself (src/stats.js), over a week, a month or a year */
function paintStats(body, days) {
  const time = (x) => `${x.hours} h`;
  const row = (x, sub, right) => maybeLink(x.link, { class: 'li st-row' }, poster(x.poster, x.title, 'sm'),
    h('span', { class: 'grow' }, h('b', { class: 'ellipsis', text: x.title }), h('span', { class: 'meta ellipsis', text: sub })), right ? h('span', { class: 'meta', text: right }) : null);
  const top = (label, list) => (list.length ? [h('p', { class: 'lbl', text: label }), h('div', { class: 'divided' }, list.map((x) => row(x, [x.year, plural(x.plays, 'play'), time(x)].filter(Boolean).join(' · '))))] : null);
  const barName = (b, n) => new Date(`${b.day}T12:00:00`).toLocaleDateString(undefined, n === 12 ? { month: 'long', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
  // Every bar has a name under it for a week or a year; 30 days only have room for a date now and then
  const barLabel = (b, i, n) => (n === 7 ? weekday(b.day) : n === 12 ? new Date(`${b.day}T12:00:00`).toLocaleDateString(undefined, { month: 'short' }).slice(0, 3) : (n - 1 - i) % 7 === 0 ? String(Number(b.day.slice(-2))) : '\u00a0');
  body.load = async () => {
    const want = days();
    let d;
    try { d = await api(`/stats/signalbox?days=${want}`); } catch (err) { d = { error: err.message }; }
    if (want !== days()) return; // another tab was picked while this one was loading
    if (d.error) return refill(body, d, h('p', { class: 'err-line', text: d.error }));
    if (!d.ever) return refill(body, d, h('div', { class: 'empty' }, h('b', { text: 'Nothing watched yet' }), 'Movies and episodes people play in SignalBox get counted here, starting now.'));
    const most = Math.max(1, ...d.bars.map((x) => x.plays));
    const n = d.bars.length;
    refill(body, d,
      h('div', { class: 'stats' },
        statBox(d.plays, d.plays === 1 ? 'play' : 'plays'),
        statBox(d.hours, 'Hours'),
        statBox(d.people.length, d.people.length === 1 ? 'person' : 'people')),
      h('div', { class: `week-bars${n === 30 ? ' many' : ''}`, 'data-part': 'chart', role: 'img', 'aria-label': `Plays: ${d.bars.filter((x) => x.plays).map((x) => `${barName(x, n)}, ${x.plays}`).join('; ') || 'none'}` },
        d.bars.map((x, i) => h('div', { class: 'wb', title: `${barName(x, n)}: ${plural(x.plays, 'play')} · ${time(x)}` },
          h('i', { style: `height:${Math.round((x.plays / most) * 100)}%` }), h('span', { text: barLabel(x, i, n) })))),
      !d.plays ? h('p', { class: 'meta', style: 'margin-top:12px', text: `Nobody watched anything in the last ${want === '365' ? 'year' : `${want} days`}.` })
        : h('div', { class: 'week-cols' },
          h('div', { 'data-part': 'who' }, h('p', { class: 'lbl', text: 'Who watched' }),
            h('div', { class: 'divided' }, d.people.slice(0, 8).map((u) => h('div', { class: 'li st-row' }, avatar(u.name, u.color, 30, u.avatar, u.avatarBg), h('b', { class: 'grow ellipsis', text: u.name }), h('span', { class: 'meta', text: `${plural(u.plays, 'play')} · ${time(u)}` }))))),
          h('div', { class: 'st-most', 'data-part': 'most' }, top('Top shows', d.shows), top('Top movies', d.movies)),
          h('div', { 'data-part': 'lately' }, h('p', { class: 'lbl', text: 'Lately' }),
            h('div', { class: 'divided' }, d.recent.map((r) => row(r, [r.user, r.on, r.sub].filter(Boolean).join(' · '), ago(r.at)))))));
  };
  every(60000, body.load);
}

/* Tautulli: who watched what on Plex in the last 7 days */
async function paintWeek(body) {
  async function load() {
    let d;
    try { d = await api('/stats/week'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    const most = Math.max(1, ...d.perDay.map((x) => x.plays));
    const hours = d.users.reduce((a, u) => a + u.hours, 0);
    clear(body,
      h('div', { class: 'stats' },
        statBox(d.plays, plural(d.plays, 'play').replace(/^\d+ /, '')),
        statBox(Math.round(hours * 10) / 10, 'Hours'),
        statBox(d.users.length, plural(d.users.length, 'person').replace(/^\d+ /, '').replace('persons', 'people'))),
      d.perDay.length ? h('div', { class: 'week-bars', 'data-part': 'chart', role: 'img', 'aria-label': d.perDay.map((x) => `${x.day}: ${x.plays}`).join(', ') },
        d.perDay.map((x) => h('div', { class: 'wb', title: `${x.day}: ${plural(x.plays, 'play')}` },
          h('i', { style: `height:${Math.round((x.plays / most) * 100)}%` }), h('span', { text: weekday(x.day) })))) : null,
      h('div', { class: 'week-cols' },
        h('div', { 'data-part': 'who' }, h('p', { class: 'lbl', text: 'Who watched' }),
          d.users.length ? h('div', { class: 'divided' }, d.users.map((u) => h('div', { class: 'li', style: 'padding:6px 0' }, h('b', { class: 'grow ellipsis', text: u.name }), h('span', { class: 'meta', text: `${plural(u.plays, 'play')} · ${u.hours} h` }))))
            : h('p', { class: 'meta', text: 'Nobody yet.' })),
        h('div', { 'data-part': 'most' }, h('p', { class: 'lbl', text: 'Most watched' }),
          d.topShow ? h('p', { class: 'meta' }, 'Show: ', h('b', { text: d.topShow.title }), ` · ${plural(d.topShow.plays, 'play')}`) : null,
          d.topMovie ? h('p', { class: 'meta' }, 'Movie: ', h('b', { text: `${d.topMovie.title}${d.topMovie.year ? ` (${d.topMovie.year})` : ''}` }), ` · ${plural(d.topMovie.plays, 'play')}`) : null,
          !d.topShow && !d.topMovie ? h('p', { class: 'meta', text: 'Nothing yet.' }) : null,
          d.recent.length ? [h('p', { class: 'lbl', style: 'margin-top:12px', text: 'Lately' }),
            h('div', { class: 'divided' }, d.recent.map((r) => h('div', { class: 'li', style: 'padding:6px 0' },
              h('span', { class: 'grow ellipsis', text: r.title }), h('span', { class: 'meta', text: [r.user, r.at ? ago(r.at) : ''].filter(Boolean).join(' · ') }))))] : null)));
  }
  load();
  every(5 * 60000, load);
}
const weekday = (d) => { const t = Date.parse(`${d}T12:00:00`); return Number.isNaN(t) ? String(d).slice(-2) : new Date(t).toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2); };

/* Lidarr and Navidrome: the music library, what's missing or coming out, and the newest albums */
async function paintMusic(body) {
  const searchBtn = h('button', { class: 'btn small', type: 'button', text: 'Search for missing albums' });
  const searchRow = h('div', { class: 'btns', style: 'margin-top:10px' }, searchBtn);
  searchBtn.addEventListener('click', async () => {
    busy(searchBtn, true, 'Asking Lidarr…');
    try { const r = await api('/music/search', { method: 'POST' }); toast(r.message, 'New albums show up here once they\'re imported.'); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    busy(searchBtn, false, 'Search for missing albums');
  });
  const albumRow = (a, right) => h('div', { class: 'li', style: 'padding:6px 0' },
    h('span', { class: 'grow ellipsis' }, h('b', { text: a.title }), a.artist ? h('span', { class: 'meta', text: ` · ${a.artist}` }) : null), right ? h('span', { class: 'meta', text: right }) : null);
  const shortDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
  async function load() {
    let d;
    try { d = await api('/music'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
    const l = d.lidarr;
    const nd = d.navidrome;
    const lidarrPart = !l ? null : l.error ? h('p', { class: 'err-line', text: `Lidarr: ${l.error}` }) : [
      h('div', { class: 'stats' },
        statBox(l.artists, plural(l.artists, 'artist').replace(/^\d+ /, '')),
        statBox(l.albums, plural(l.albums, 'album').replace(/^\d+ /, '')),
        statBox(l.tracksTotal ? `${Math.round((l.tracks / l.tracksTotal) * 100)}%` : l.tracks, 'Tracks on disk'),
        l.missing != null ? statBox(l.missing, 'Missing', l.missing ? 'var(--amber)' : 'var(--green)') : null,
        statBox(fmtBytes(l.sizeBytes), 'On disk')),
      h('div', { class: 'week-cols' },
        h('div', { 'data-part': 'soon' }, h('p', { class: 'lbl', text: 'Coming out · 30 days' }),
          l.upcoming.length ? h('div', { class: 'divided' }, l.upcoming.map((a) => albumRow(a, shortDate(a.date)))) : h('p', { class: 'meta', text: 'Nothing announced.' }),
          l.downloading.length ? [h('p', { class: 'lbl', style: 'margin-top:12px', text: 'Downloading' }), h('div', { class: 'divided' }, l.downloading.map((q) => albumRow({ title: q.title }, q.state === 'importing' || q.state === 'importpending' ? 'Importing' : `${q.percent}%`)))] : null),
        h('div', { 'data-part': 'missing' }, h('p', { class: 'lbl', text: 'Missing' }),
          l.missingList.length ? h('div', { class: 'divided' }, l.missingList.map((a) => albumRow(a, a.date ? String(new Date(a.date).getFullYear()) : ''))) : h('p', { class: 'meta', text: 'Nothing missing.' }),
          l.missing ? searchRow : null))];
    const ndPart = !nd ? null : nd.error ? h('p', { class: 'err-line', text: `Navidrome: ${nd.error}` }) : nd.albums.length ? h('div', { 'data-part': 'newest' },
      h('p', { class: 'lbl', style: 'margin-top:16px', text: 'Newest in Navidrome' }),
      h('div', { class: 'recent-grid album-grid' }, nd.albums.slice(0, 6).map((a) => h('div', { class: 'pcard' }, h('div', { class: 'pwrap' }, poster(a.poster, a.title, 'lg book')), h('div', { class: 't', text: a.title }), h('div', { class: 'd', text: [a.artist, a.year].filter(Boolean).join(' · ') }))))) : null;
    clear(body, lidarrPart, ndPart);
  }
  load();
  every(2 * 60000, load);
}

/* ---------- Homelab cards ---------- */

const fmtUp = (sec) => { if (!sec) return ''; const d = Math.floor(sec / 86400); const hr = Math.floor((sec % 86400) / 3600); return d ? `up ${d} d ${hr} h` : `up ${hr} h ${Math.floor((sec % 3600) / 60)} min`; };
const meter = (label, pct, extra) => h('div', { class: 'meter' }, h('div', { class: 'row' }, h('span', { class: 'lbl grow', text: label }), h('span', { class: 'mono meta', text: extra || `${Math.round(pct)}%` })),
  bar(pct, pct >= 90 ? 'var(--red)' : pct >= 75 ? 'var(--amber)' : 'var(--cyan)'));

/** A button that asks "sure?" on the first press and acts on the second (within 5 seconds). */
function twoStep(label, sure, fn, cls = 'btn small') {
  const b = h('button', { class: cls, type: 'button', text: label });
  let armed = null;
  b.addEventListener('click', async () => {
    if (!armed) {
      b.textContent = sure;
      b.classList.add('warn');
      armed = setTimeout(() => { armed = null; b.textContent = label; b.classList.remove('warn'); }, 5000);
      return;
    }
    clearTimeout(armed);
    armed = null;
    b.classList.remove('warn');
    busy(b, true, '…');
    try { await fn(); } finally { busy(b, false, label); }
  });
  return b;
}

/* Proxmox: nodes and the VMs and containers on them */
/** A link to Proxmox's own console: the node shell, an LXC's console (xterm.js) or a VM's screen (noVNC). */
function consoleLink(web, node, guest) {
  const base = pickUrl(web.local, web.remote);
  if (!base) return null;
  const q = new URLSearchParams(guest
    ? (guest.kind === 'LXC' ? { console: 'lxc', xtermjs: '1', vmid: String(guest.vmid), vmname: guest.name, node, cmd: '' } : { console: 'kvm', novnc: '1', vmid: String(guest.vmid), vmname: guest.name, node, resize: 'off', cmd: '' })
    : { console: 'shell', xtermjs: '1', vmid: '0', vmname: '', node, cmd: '' });
  return h('a', { class: 'btn small ghost ext', href: `${base}/?${q}`, target: '_blank', rel: 'noopener noreferrer', title: guest ? `Open ${guest.name}'s console in Proxmox` : `Open ${node}'s shell in Proxmox`, 'aria-label': guest ? `${guest.name} console in Proxmox` : `${node} shell in Proxmox`, text: '↗' });
}

/* A terminal inside SignalBox: the node shell or an LXC console, relayed by the server (see src/term.js) */
const TERM_KEYS = [['Esc', '\x1b'], ['Tab', '\t'], ['Ctrl', null], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['|', '|'], ['~', '~'], ['/', '/'], ['-', '-']];
async function openTerminal(target, label, btn) {
  let ticket;
  if (btn) busy(btn, true, '…');
  try { ticket = await api('/term/open', { method: 'POST', body: target }); } catch (err) {
    if (btn) busy(btn, false, label);
    // The console user has two-factor sign-in: ask for the code, then try again with it
    if (err.data && err.data.needTfa) { const code = await askTfa(err.message); if (code) openTerminal({ ...target, tfa: code }, label, btn); return; }
    toast(`Couldn't open the ${target.type === 'qemu' ? 'screen' : 'terminal'}`, err.message, 'err');
    return;
  } finally { if (btn) busy(btn, false, label); }
  if (ticket.screen) { openScreen(ticket, target); return; }
  const status = h('span', { class: 'pill term-state', text: 'Connecting…' });
  const sub = h('span', { class: 'meta ellipsis term-title' });
  const screen = h('div', { class: 'term-box' });
  const again = h('button', { class: 'btn small', type: 'button', text: 'Reconnect', hidden: true });
  const close = () => { if (dlg.open) dlg.close(); };
  const keys = h('div', { class: 'term-keys', role: 'toolbar', 'aria-label': 'Terminal keys' });
  // Copy and Paste: mousedown is cancelled so pressing them doesn't drop the selection or the phone's keyboard
  const clipBtn = (text, label, fn) => {
    const b = h('button', { class: 'btn small term-clip', type: 'button', text, title: label, 'aria-label': label, tabindex: '-1' });
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', fn);
    return b;
  };
  const doCopy = async () => {
    const sel = !!term.selectedText();
    const t = term.copyText();
    if (!t) { toast('Nothing to copy yet'); return; }
    const ok = await copyText(t);
    getSelection().removeAllRanges();
    term.focus();
    if (ok) toast(sel ? 'Copied' : 'Copied the screen', sel ? `${t.length} characters` : 'Select some text first to copy just that.');
    else showCopyBox(t);
  };
  const doPaste = async () => {
    const t = await readClipboard();
    if (t) { term.paste(t); term.focus(); return; }
    const typed = await askPaste();
    if (typed) term.paste(typed);
    term.focus();
  };
  const copyBtn = clipBtn('Copy', 'Copy the selection, or the whole screen', doCopy);
  const pasteBtn = clipBtn('Paste', 'Paste into the terminal', doPaste);
  const dlg = h('dialog', { class: 'sheet term-sheet', 'aria-label': `Terminal: ${ticket.title}` },
    h('div', { class: 'term-head' },
      svcLogo('proxmox', 'Proxmox', 22),
      h('div', { class: 'grow ellipsis' }, h('b', { text: ticket.title }), ' ', sub),
      status, again, copyBtn, pasteBtn,
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close terminal', text: '✕', onclick: close })),
    screen, keys);
  // Escape belongs to the shell (vim, less), not to the dialog
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  let sock = null;
  let ready = false;
  const send = (m) => { if (sock && ready && sock.readyState === 1) sock.send(m); };
  const term = new Terminal(screen, { onData: (d) => send(`i${d}`), onResize: (c, r) => send(`r${c}x${r}`), onTitle: (t) => { sub.textContent = t; } });
  term.onCtrl = (on) => ctrlBtn && ctrlBtn.classList.toggle('on', on);
  term.onCopy = () => toast('Copied');
  term.onCopyKey = (t) => { copyText(t).then((ok) => { if (ok) toast('Copied'); else showCopyBox(t); }); };
  let ctrlBtn = null;
  for (const [k, seq] of TERM_KEYS) {
    const b = h('button', { class: 'btn small', type: 'button', text: k, tabindex: '-1' });
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the keyboard up
    b.addEventListener('click', () => { if (seq == null) term.armCtrl(!term.ctrl); else term.onData(seq); term.focus(); });
    if (seq == null) ctrlBtn = b;
    keys.append(b);
  }
  const ro = new ResizeObserver(() => term.fit());
  ro.observe(screen);
  // Phones: keep the prompt and the key bar above the on-screen keyboard
  const vv = window.visualViewport;
  const fitKeyboard = () => { if (vv && innerWidth <= 640) dlg.style.height = `${Math.round(vv.height)}px`; };
  if (vv) { vv.addEventListener('resize', fitKeyboard); fitKeyboard(); }
  term.fit();
  const paint = (text, kind) => { status.textContent = text; status.className = `pill term-state ${kind || ''}`; };
  function connect(t) {
    ready = false;
    again.hidden = true;
    pasteBtn.hidden = false;
    paint('Connecting…');
    sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/term/ws?ticket=${encodeURIComponent(t)}`);
    sock.binaryType = 'arraybuffer';
    let ended = '';
    sock.onmessage = (e) => {
      if (typeof e.data !== 'string') { term.write(new Uint8Array(e.data)); return; }
      let n;
      try { n = JSON.parse(e.data); } catch { return; }
      if (n.t === 'status') paint(n.text.replace(/^Connecting to .*/, 'Connecting…'));
      if (n.t === 'ready') { ready = true; paint('Connected', 'ok'); term.fit(); send(`r${term.cols}x${term.rows}`); term.focus(); }
      if (n.t === 'end') ended = n.text || '';
    };
    sock.onclose = () => {
      const was = ready;
      ready = false;
      paint(was ? 'Disconnected' : 'Couldn\'t connect', 'off');
      if (ended || !was) term.write(`\r\n\x1b[33m${ended || 'SignalBox couldn\'t reach the terminal.'}\x1b[0m\r\n`);
      else term.write('\r\n\x1b[2m[disconnected]\x1b[0m\r\n');
      // Nothing to paste into now, and on a phone Reconnect needs the room
      if (dlg.open) { again.hidden = false; pasteBtn.hidden = true; }
    };
  }
  again.addEventListener('click', async () => {
    busy(again, true, '…');
    try { const r = await api('/term/open', { method: 'POST', body: target }); term.write('\r\n'); connect(r.ticket); } catch (err) { term.write(`\r\n\x1b[33m${err.message}\x1b[0m\r\n`); }
    busy(again, false, 'Reconnect');
  });
  dlg.addEventListener('close', () => { ro.disconnect(); if (vv) vv.removeEventListener('resize', fitKeyboard); if (sock) sock.close(); takeAway(dlg); });
  connect(ticket.ticket);
}
/* The clipboard. navigator.clipboard only works on https (or localhost), and SignalBox is often opened
   at a plain http LAN address, so each has a fallback: copying through a hidden text box, and pasting
   through a small box the person pastes into themselves (long-press → Paste on a phone). */
async function copyText(t) {
  try { if (window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); return true; } } catch { /* fall through */ }
  const ta = h('textarea', { class: 'clip-tmp', readonly: true, 'aria-hidden': 'true' });
  ta.value = t;
  (document.querySelector('dialog[open]') || document.body).append(ta);
  ta.select();
  ta.setSelectionRange(0, t.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}
async function readClipboard() {
  try { if (window.isSecureContext && navigator.clipboard && navigator.clipboard.readText) return await navigator.clipboard.readText(); } catch { /* not allowed: ask instead */ }
  return '';
}
/** A box to paste into, when the page can't read the clipboard itself. Resolves with the text, or '' if cancelled. */
function askPaste({ title = 'Paste into the terminal', send: sendText = 'Send to the terminal', hint = '' } = {}) {
  return new Promise((resolve) => {
    const box = h('textarea', { class: 'input mono', rows: 5, spellcheck: false, autocapitalize: 'off', 'aria-label': 'Text to paste', placeholder: 'Paste here' });
    box.setAttribute('autocorrect', 'off');
    const send = h('button', { class: 'btn primary', type: 'submit', text: sendText });
    const cancel = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
    let done = false;
    const finish = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); takeAway(dlg); resolve(v); };
    const form = h('form', { class: 'stack' },
      h('h2', { text: title }),
      h('p', { class: 'hint', text: hint || 'Paste here (long-press and Paste on a phone, or Ctrl+V / Cmd+V), then send it. Your browser only lets SignalBox read the clipboard by itself on an https address.' }),
      box, h('div', { class: 'btns' }, send, cancel));
    const dlg = h('dialog', { class: 'sheet paste-sheet' }, form);
    form.addEventListener('submit', (e) => { e.preventDefault(); finish(box.value); });
    cancel.addEventListener('click', () => finish(''));
    dlg.addEventListener('close', () => finish(''));
    document.body.append(dlg);
    dlg.showModal();
    box.focus();
  });
}
/** When copying is blocked too: show the text selected in a box, ready for the person to copy. */
function showCopyBox(t) {
  const box = h('textarea', { class: 'input mono', rows: 8, readonly: true, spellcheck: false, 'aria-label': 'Text to copy' });
  box.value = t;
  const dlg = h('dialog', { class: 'sheet paste-sheet' },
    h('div', { class: 'stack' },
      h('h2', { text: 'Copy from the terminal' }),
      h('p', { class: 'hint', text: 'Your browser didn\'t let SignalBox copy this by itself. It\'s selected below, so press Ctrl+C / Cmd+C, or long-press and Copy on a phone.' }),
      box, h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'button', text: 'Done', onclick: () => dlg.close() }))));
  dlg.addEventListener('close', () => takeAway(dlg));
  document.body.append(dlg);
  dlg.showModal();
  box.focus();
  box.select();
}
/* A VM's screen inside SignalBox: noVNC (public/screen.js), over the same kind of connection as a terminal */
async function openScreen(ticket, target) {
  const status = h('span', { class: 'pill term-state', text: 'Connecting…' });
  const box = h('div', { class: 'scr-box' });
  const note = h('p', { class: 'scr-note', role: 'status' });
  const again = h('button', { class: 'btn small', type: 'button', text: 'Reconnect', hidden: true });
  const close = () => { if (dlg.open) dlg.close(); };
  let scr = null;
  let sock = null;
  let shut = false;
  // Pressing a button never takes the focus (or the phone's keyboard) away from the screen
  const key = (text, fn, props = {}) => { const b = h('button', { class: 'btn small', type: 'button', text, tabindex: '-1', onclick: () => { if (scr) fn(b); }, ...props }); b.addEventListener('mousedown', (e) => e.preventDefault()); return b; };
  const typeText = async () => {
    const t = await askPaste({ title: 'Type a text', send: 'Type it', hint: 'Handy for a long password. SignalBox types it key by key, the way a US keyboard would, so if the VM is set to another layout some characters come out different.' });
    if (t && scr) await scr.type(t);
  };
  const cad = () => scr.ctrlAltDel();
  const zoom = (b) => { scr.zoom(!scr.zoomed); b.setAttribute('aria-pressed', String(scr.zoomed)); b.classList.toggle('on', scr.zoomed); };
  const holds = Object.fromEntries(['Ctrl', 'Alt', 'Win'].map((n) => [n, key(n, () => scr.hold(n))]));
  const keys = h('div', { class: 'term-keys', role: 'toolbar', 'aria-label': 'Keys' },
    key('Keyboard', () => scr.keyboard()), key('Zoom', zoom, { title: 'Real size: drag to move around' }), ['Esc', 'Tab'].map((n) => key(n, () => scr.key(n))), Object.values(holds),
    ['↑', '↓', '←', '→', 'Enter', 'Delete', 'F2', 'F8', 'F10', 'F12'].map((n) => key(n, () => scr.key(n))), key('Ctrl+Alt+Del', cad), key('Type a text', typeText));
  const dlg = h('dialog', { class: 'sheet term-sheet scr-sheet', 'aria-label': `Screen: ${ticket.title}` },
    h('div', { class: 'term-head' }, svcLogo('proxmox', 'Proxmox', 22), h('div', { class: 'grow ellipsis' }, h('b', { text: ticket.title })), status, again,
      key('Type a text', typeText, { class: 'btn small scr-wide' }), key('Ctrl+Alt+Del', cad, { class: 'btn small scr-wide' }), key('Real size', zoom, { class: 'btn small scr-wide', title: 'Drag to move around' }),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close screen', text: '✕', onclick: close })),
    box, note, keys);
  dlg.addEventListener('cancel', (e) => e.preventDefault()); // Escape belongs to the VM
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  const vv = window.visualViewport;
  const fitKeyboard = () => { if (vv && innerWidth <= 640) dlg.style.height = `${Math.round(vv.height)}px`; };
  if (vv) { vv.addEventListener('resize', fitKeyboard); fitKeyboard(); }
  dlg.addEventListener('close', () => { shut = true; if (vv) vv.removeEventListener('resize', fitKeyboard); if (scr) scr.stop(); if (sock) sock.close(); takeAway(dlg); });
  const paint = (text, kind) => { status.textContent = text; status.className = `pill term-state ${kind || ''}`; };
  function connect(t) {
    again.hidden = true;
    note.textContent = '';
    paint('Connecting…');
    const mine = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/term/ws?ticket=${encodeURIComponent(t)}`);
    sock = mine;
    mine.binaryType = 'arraybuffer';
    let feed = null;
    let ended = '';
    mine.onmessage = (e) => {
      if (typeof e.data !== 'string') { if (feed) feed.data(e.data); return; }
      let n;
      try { n = JSON.parse(e.data); } catch { return; }
      if (n.t === 'ready') feed = scr.start(mine, n.password);
      if (n.t === 'end') ended = n.text || '';
    };
    mine.onclose = () => {
      if (shut || sock !== mine) return;
      if (feed) feed.closed();
      paint('Disconnected', 'off');
      note.textContent = ended || note.textContent || 'SignalBox lost the screen.';
      again.hidden = false;
    };
  }
  again.addEventListener('click', async () => {
    busy(again, true, '…');
    try { connect((await api('/term/open', { method: 'POST', body: target })).ticket); } catch (err) { note.textContent = err.message; }
    busy(again, false, 'Reconnect');
  });
  try {
    const { Screen } = await import('./screen.js');
    if (shut) return;
    scr = new Screen(box, {
      onState: (x) => { if (x === 'on') paint('Connected', 'ok'); if (x === 'refused') note.textContent = 'The VM\'s screen didn\'t accept the password Proxmox gave for it.'; },
      onHeld: (set) => { for (const [n, b] of Object.entries(holds)) { b.classList.toggle('on', set.has(n)); b.setAttribute('aria-pressed', String(set.has(n))); } },
    });
  } catch (err) { paint('Couldn\'t start', 'off'); note.textContent = `This browser couldn't load the screen viewer (${err.message}).`; return; }
  connect(ticket.ticket);
}

/** A small sheet asking for the Proxmox two-factor code. Resolves with the code, or '' if cancelled. */
function askTfa(why) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'input mono', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 64, placeholder: '123456', 'aria-label': 'Two-factor code', style: 'font-size:22px;letter-spacing:.2em;text-align:center' });
    const ok = h('button', { class: 'btn primary', type: 'submit', text: 'Sign in' });
    const cancel = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
    let done = false;
    const finish = (v) => { if (done) return; done = true; if (dlg.open) dlg.close(); takeAway(dlg); resolve(v); };
    const form = h('form', { class: 'stack' },
      h('div', { class: 'row' }, svcLogo('proxmox', 'Proxmox', 26), h('h2', { text: 'Proxmox two-factor code' })),
      h('p', { class: 'muted', text: why }),
      input,
      h('p', { class: 'hint', text: 'A recovery key works too. SignalBox keeps the sign-in (not the code) and renews it, so you\'re asked again only after a restart or a day without terminals.' }),
      h('div', { class: 'btns' }, ok, cancel));
    const dlg = h('dialog', { class: 'sheet', style: 'max-width:440px' }, form);
    form.addEventListener('submit', (e) => { e.preventDefault(); finish(input.value.trim()); });
    cancel.addEventListener('click', () => finish(''));
    dlg.addEventListener('close', () => finish(''));
    document.body.append(dlg);
    dlg.showModal();
    input.focus();
  });
}

function termButton(label, target, title) {
  const b = h('button', { class: 'btn small', type: 'button', text: label, title });
  b.addEventListener('click', () => openTerminal(target, label, b));
  return b;
}

/* A running guest's first two button slots: Terminal (a container) or Screen (a VM), and ↗ for Proxmox's own console */
function guestConsole(web, g) {
  const link = consoleLink(web, g.node, g);
  const lxc = g.kind === 'LXC';
  const term = termButton(lxc ? 'Terminal' : 'Screen', { node: g.node, type: lxc ? 'lxc' : 'qemu', vmid: g.vmid }, lxc ? `Open a terminal in ${g.name}` : `See ${g.name}'s screen`);
  term.classList.add('slot1');
  return [term, link || h('span', { 'aria-hidden': 'true' })];
}

async function paintServers(body) {
  // "+ New" in the card's head: a new container or VM
  const head = body.closest('.card') && body.closest('.card').querySelector('.card-head');
  if (head && !head.querySelector('.pve-new-btn')) head.append(h('button', { class: 'btn small pve-new-btn', type: 'button', text: '+ New', title: 'Make a new container or VM', onclick: () => openNewGuest(() => load()) }));
  async function act(g, action) {
    const [node, type, vmid] = g.id.split('/');
    try { const r = await api(`/servers/${encodeURIComponent(node)}/${type}/${vmid}/${action}`, { method: 'POST' }); toast(r.message, 'Proxmox is on it. This card catches up in a few seconds.'); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    setTimeout(load, 3000);
  }
  async function load() {
    let d;
    try { d = await api('/servers'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    clear(body,
      h('div', { class: 'node-grid', 'data-part': 'nodes' }, d.nodes.map((n) => h('div', { class: 'node' },
        h('div', { class: 'node-head' }, h('span', { class: `dot${n.online ? '' : ' down'}` }),
          h('div', { class: 'grow node-name' }, h('button', { class: 'pve-open ellipsis', type: 'button', text: n.name, title: `More about ${n.name}`, onclick: () => openNode(n.name) }), h('span', { class: 'meta mono', text: n.online ? fmtUp(n.uptime) : 'offline' })),
          n.online ? h('span', { class: 'btns' }, termButton('Shell', { node: n.name, type: 'node' }, `Open ${n.name}'s shell here`), consoleLink(d.web, n.name)) : null),
        n.online ? [meter('CPU', n.cpuPct, `${n.cpuPct}% of ${n.cores}`), meter('Memory', n.memPct, `${fmtBytes(n.memBytes)} / ${fmtBytes(n.memTotal)}`), meter('Root disk', n.diskPct)] : null))),
      (d.storages || []).filter((s) => s.pct >= 90).map((s) => h('p', { class: 'meta warn-text', 'data-part': 'nodes', style: 'margin-top:10px', text: `${s.id}${s.node && d.nodes.length > 1 ? ` on ${s.node}` : ''} is ${Math.round(s.pct)}% full, ${fmtBytes(s.free)} left` })),
      h('p', { class: 'lbl', 'data-part': 'guests', style: 'margin-top:14px', text: `VMs and containers · ${d.running} of ${d.total} running` }),
      h('div', { class: 'divided guests', 'data-part': 'guests' }, d.guests.map((g) => {
        const on = g.status === 'running';
        return h('div', { class: 'li guest', 'data-id': g.id, 'data-part': on ? null : 'stopped' },
          h('span', { class: `dot${on ? '' : ' off'}` }),
          h('span', { class: 'tag', text: g.kind }),
          h('span', { class: 'grow ellipsis' }, h('button', { class: 'pve-open', type: 'button', text: g.name, title: `Snapshots, backups and settings of ${g.name}`, onclick: () => openGuest(g, load) }), h('span', { class: 'meta', text: ` · ${g.vmid}${d.nodes.length > 1 ? ` · ${g.node}` : ''}` })),
          h('span', { class: 'mono meta g-stats', text: on ? `CPU ${g.cpuPct}% · ${fmtBytes(g.memBytes)} · ${fmtUp(g.uptime)}` : g.status }),
          h('span', { class: `btns${on ? ' slots' : ''}` }, on ? guestConsole(d.web, g) : null, on
            ? [twoStep('Reboot', `Reboot ${g.name}?`, () => act(g, 'reboot')), twoStep('Shut down', `Shut down ${g.name}?`, () => act(g, 'shutdown'))]
            : twoStep('Start', `Start ${g.name}?`, () => act(g, 'start'))));
      })));
  }
  load();
  every(15000, load);
}

/* One machine or node, opened from its name on the Servers card (see src/services/pveguest.js) */

/** Keeps asking about a Proxmox task until it's done, also after the sheet closes: a backup can take an hour.
 *  Shows it in `box` and says how it ended. Resolves with true when it worked. */
async function followTask(r, box, { done = 'Done', onLog = null } = {}) {
  if (!r.task) { toast(r.message); return true; }
  const { node, upid } = r.task;
  const line = h('span', { class: 'grow', text: `${r.message}…` });
  const pct = h('span', { class: 'mono meta' });
  const row = h('div', { class: 'pve-busy', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), line, pct, h('button', { class: 'btn small', type: 'button', text: 'Log', onclick: () => openTaskLog(node, upid, r.message) }));
  box.append(row);
  let misses = 0;
  for (let n = 0; ; n++) {
    await new Promise((ok) => { setTimeout(ok, n < 20 ? 1200 : 5000); });
    let t;
    try { t = await api(`/servers/task?${new URLSearchParams({ node, upid })}`); misses = 0; } catch (err) {
      if (!S.me || ++misses >= 5) { row.remove(); if (S.me) toast('Lost track of that', `${err.message}. Look under Tasks.`, 'err'); return false; }
      continue;
    }
    if (t.state === 'running') { pct.textContent = t.pct != null ? `${Math.round(t.pct)}%` : ''; continue; }
    row.remove();
    if (t.state === 'failed') { toast(`That didn't work: ${r.message}`, t.error, 'err'); if (onLog) onLog(t); return false; }
    toast(done, t.state === 'warn' ? 'It finished with warnings. They\'re in its log, under Tasks.' : '');
    return true;
  }
}

function pveSheet(label, eyebrow, name, tabs) {
  const close = () => { if (dlg.open) dlg.close(); };
  const busyBox = h('div', { class: 'pve-tasks' });
  const body = h('div', { class: 'pve-body' });
  const lead = h('p', { class: 'lbl', text: eyebrow });
  let tab = '';
  const btns = tabs.map(([k, text, paint]) => h('button', { type: 'button', text, 'data-tab': k, onclick: () => show(k, paint) }));
  const dlg = h('dialog', { class: 'sheet pve-sheet', 'aria-label': label },
    h('div', { class: 'sheet-head' }, svcLogo('proxmox', 'Proxmox', 26), h('div', { class: 'grow', style: 'min-width:0' }, lead, h('h2', { class: 'ellipsis', text: name })),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })),
    h('div', { class: 'seg small pve-tabs', role: 'group', 'aria-label': 'Show' }, btns), busyBox, body);
  // Each showing gets its own box, so a slow answer for a tab you left never lands in the one you're on
  async function show(k, paint) {
    tab = k;
    btns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === k ? 'true' : 'false'));
    const box = h('div', { class: 'stack' }, h('p', { class: 'meta' }, rolling(), ' Asking Proxmox…'));
    body.replaceChildren(box);
    try { await paint(box); } catch (err) {
      clear(box, h('p', { class: 'err-line', text: err.message }), h('div', null, h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: () => show(k, paint) })));
    }
  }
  dlg.addEventListener('close', () => takeAway(dlg));
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  const again = (k = tab) => { const t = tabs.find((x) => x[0] === k); if (dlg.open && t && tab === k) show(k, t[2]); };
  show(tabs[0][0], tabs[0][2]);
  return { dlg, busyBox, again, close };
}

/* A small line chart: one thing over time. Point at it, or slide a finger over it, to read a moment. */
const svgEl = (tag, attrs) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const niceTop = (v, steps) => steps.find((s) => s >= v) || v;
function lineChart(title, points, key, { top, fmt, frame }) {
  const W = 300; const H = 72;
  const vals = points.map((p) => p[key]);
  const some = vals.filter((v) => v != null);
  const say = h('span', { class: 'mono meta' });
  if (some.length < 2) return h('div', { class: 'pve-chart' }, h('div', { class: 'row' }, h('span', { class: 'lbl grow', text: title })), h('p', { class: 'meta', text: 'Nothing recorded for this time' }));
  const last = some[some.length - 1];
  const max = top(Math.max(...some)) || 1;
  const x = (i) => (i / (points.length - 1)) * W;
  const y = (v) => H - 1 - (Math.min(v, max) / max) * (H - 3);
  let line = ''; let area = ''; let from = null; let prev = 0;
  vals.forEach((v, i) => {
    if (v == null) { if (from != null) area += `L${x(prev)} ${H}Z`; from = null; return; }
    line += `${from == null ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    area += from == null ? `M${x(i)} ${H}L${x(i).toFixed(1)} ${y(v).toFixed(1)}` : `L${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    if (from == null) from = i;
    prev = i;
  });
  if (from != null) area += `L${x(prev)} ${H}Z`;
  const cross = svgEl('line', { class: 'x', x1: 0, x2: 0, y1: 0, y2: H, visibility: 'hidden' });
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `${title}: now ${fmt(last)}, highest ${fmt(Math.max(...some))}, lowest ${fmt(Math.min(...some))}` });
  svg.append(svgEl('line', { class: 'g', x1: 0, x2: W, y1: H / 2, y2: H / 2 }), svgEl('line', { class: 'g', x1: 0, x2: W, y1: H - 0.5, y2: H - 0.5 }), svgEl('path', { class: 'a', d: area }), svgEl('path', { class: 'l', d: line }), cross);
  const when = (t) => new Date(t).toLocaleString(undefined, frame === 'hour' || frame === 'day' ? { hour: 'numeric', minute: '2-digit' } : frame === 'week' ? { weekday: 'short', hour: 'numeric' } : { month: 'short', day: 'numeric' });
  const rest = () => { cross.setAttribute('visibility', 'hidden'); say.textContent = fmt(last); };
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    say.textContent = `${vals[i] == null ? 'no data' : fmt(vals[i])} · ${when(points[i].t)}`;
  });
  svg.addEventListener('pointerleave', rest);
  svg.addEventListener('pointercancel', rest);
  rest();
  return h('div', { class: 'pve-chart' }, h('div', { class: 'row' }, h('span', { class: 'lbl grow', text: title }), say), svg,
    h('div', { class: 'row pve-axis mono' }, h('span', { class: 'grow', text: when(points[0].t) }), h('span', { text: `top ${fmt(max)}` })));
}
function pveCharts(path) {
  const box = h('div', { class: 'pve-charts' });
  let frame = 'hour';
  const btns = [['hour', 'Hour'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']].map(([k, text]) => h('button', { type: 'button', text, 'aria-pressed': k === frame ? 'true' : 'false', onclick: (e) => { frame = k; btns.forEach((b) => b.setAttribute('aria-pressed', b === e.target ? 'true' : 'false')); load(); } }));
  const NET = [1024, 1048576, 1073741824].flatMap((n) => [1, 2, 5, 10, 20, 50, 100, 200, 500].map((x) => x * n));
  const rate = (v) => `${fmtBytes(Math.round(v))}/s`;
  async function load() {
    const want = frame;
    let d;
    try { d = await api(`${path}/chart?frame=${want}`); } catch (err) { if (want === frame) clear(box, h('p', { class: 'err-line', text: err.message })); return; }
    if (want !== frame) return;
    const o = { frame };
    clear(box,
      lineChart('CPU', d.points, 'cpu', { ...o, top: (m) => niceTop(m, [5, 10, 25, 50, 100]), fmt: (v) => `${Math.round(v * 10) / 10}%` }),
      lineChart('Memory', d.points, 'mem', { ...o, top: (m) => Math.max(m, d.memTotal), fmt: fmtBytes }),
      lineChart('Network in', d.points, 'in', { ...o, top: (m) => niceTop(m, NET), fmt: rate }),
      lineChart('Network out', d.points, 'out', { ...o, top: (m) => niceTop(m, NET), fmt: rate }));
  }
  load();
  return h('section', null, h('div', { class: 'seg small pve-frames', role: 'group', 'aria-label': 'Time range' }, btns), box);
}

const TOOK = (s) => (s == null ? '' : s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : hoursMin(s));
function openTaskLog(node, upid, title) {
  let timer = null;
  const state = h('p', { class: 'meta' });
  const out = h('pre', { class: 'pve-log mono', tabindex: '0', text: '' });
  const close = () => { if (dlg.open) dlg.close(); };
  const dlg = h('dialog', { class: 'sheet pve-sheet', 'aria-label': `Log: ${title}` },
    h('div', { class: 'sheet-head' }, svcLogo('proxmox', 'Proxmox', 26), h('div', { class: 'grow', style: 'min-width:0' }, h('p', { class: 'lbl', text: '// Task log' }), h('h2', { class: 'ellipsis', text: title })),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })), state, out);
  dlg.addEventListener('close', () => { clearTimeout(timer); takeAway(dlg); });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  async function load() {
    let t;
    try { t = await api(`/servers/task?${new URLSearchParams({ node, upid })}`); } catch (err) { clear(state, h('span', { class: 'err-line', text: err.message })); return; }
    if (!dlg.open) return;
    const low = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    clear(state, t.state === 'running' ? `Still running${t.pct != null ? ` · ${Math.round(t.pct)}%` : ''}` : t.state === 'failed' ? h('span', { class: 'err-line', text: `Failed: ${t.error}` }) : t.state === 'warn' ? 'Finished with warnings' : 'Finished', t.started ? ` · started ${ago(t.started)}` : '');
    out.textContent = t.lines.join('\n') || 'Nothing in its log.';
    if (low) out.scrollTop = out.scrollHeight;
    if (t.state === 'running') timer = setTimeout(load, 2000);
  }
  load();
}

function taskRows(items, none) {
  if (!items.length) return h('p', { class: 'meta', text: none });
  const LOOK = { ok: ['', 'Worked'], warn: [' warn', 'Finished with warnings'], failed: [' down', 'Failed'], running: [' run', 'Running'] };
  return h('div', { class: 'divided' }, items.map((t) => h('button', { class: 'li pve-task', type: 'button', onclick: () => openTaskLog(t.node, t.upid, `${t.title}${t.about ? ` · ${t.about}` : ''}`) },
    h('span', { class: `dot${LOOK[t.state][0]}`, title: LOOK[t.state][1] }),
    h('span', { class: 'grow', style: 'min-width:0' }, h('b', { text: t.title }), t.about ? h('span', { class: 'meta', text: ` · ${t.about}` }) : null,
      h('span', { class: 'meta pve-sub', text: `${LOOK[t.state][1]} · ${ago(t.at)}${t.took != null ? ` · took ${TOOK(t.took)}` : ''}` }), t.error ? h('span', { class: 'err-line pve-sub', text: t.error }) : null),
    h('span', { class: 'meta', 'aria-hidden': 'true', text: '›' }))));
}

function openGuest(g, reload = () => {}) {
  const [node, type, vmid] = g.id.split('/');
  const path = `/servers/${encodeURIComponent(node)}/${type}/${vmid}`;
  const lxc = type === 'lxc';
  let off = g.status !== 'running'; // kept up to date by the Overview tab
  const sheet = pveSheet(`${g.name} in Proxmox`, `// ${lxc ? 'Container' : 'VM'} ${vmid} · ${node}`, g.name, [['info', 'Overview', info], ['snaps', 'Snapshots', snaps], ['backups', 'Backups', backups], ['tasks', 'Tasks', async (box) => clear(box, taskRows((await api(`${path}/tasks`)).items, 'Proxmox has no tasks on record for it.'))]]);
  /** Sends something, follows the task it started, then draws the tab it belongs to again. */
  const send = async (url, body, { done, tab, after } = {}) => {
    let r;
    try { r = await api(`${path}${url}`, { method: 'POST', body }); } catch (err) { toast('That didn\'t work', err.message, 'err'); return false; }
    // Not waited for: the button is free again while Proxmox works
    followTask(r, sheet.busyBox, { done }).then((ok) => { if (S.me) { reload(); if (ok && after) after(r); else sheet.again(tab); } });
    return true;
  };

  async function info(box) {
    const d = await api(path);
    const on = d.status === 'running';
    off = !on;
    const power = (label, sure, action, done) => twoStep(label, sure, () => send(`/${action}`, undefined, { done, tab: 'info' }));
    const err = h('div');
    const cores = h('input', { class: 'input', type: 'number', min: d.sockets, max: 512, step: d.sockets, inputmode: 'numeric', value: d.cores ? String(d.cores) : '', placeholder: 'all of them', 'aria-label': 'CPU cores' });
    const memory = h('input', { class: 'input', type: 'number', min: 16, max: 4194304, inputmode: 'numeric', value: String(d.memoryMb), 'aria-label': 'Memory in MB' });
    const onboot = h('input', { type: 'checkbox', checked: d.onboot });
    const save = h('button', { class: 'btn small primary', type: 'submit', text: 'Save' });
    const form = h('form', { class: 'stack' }, h('div', { class: 'form-grid' },
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'CPU cores' }), cores), h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Memory (MB)' }), memory)),
    h('div', { class: 'row pve-checks' }, h('label', { class: 'mini-switch grow' }, onboot, h('span', { text: 'Start when Proxmox boots' })), save), err);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      busy(save, true, 'Saving…');
      try {
        const r = await api(`${path}/config`, { method: 'POST', body: { ...(cores.value ? { cores: Number(cores.value) } : {}), memoryMb: Number(memory.value), onboot: onboot.checked } });
        toast(r.message, r.restart ? 'New cores and memory count after you shut it down and start it again.' : '');
        msg(err, '');
        reload();
      } catch (er) { msg(err, er.message); }
      busy(save, false, 'Save');
    });
    const disk = (x) => {
      const add = h('input', { class: 'input', type: 'number', min: 1, max: 16384, inputmode: 'numeric', value: '8', 'aria-label': `GB to add to ${x.id}` });
      const more = h('div', { class: 'pve-grow', hidden: true }, h('div', { class: 'row' }, h('span', { class: 'meta', text: 'Add' }), add, h('span', { class: 'meta', text: 'GB' }),
        twoStep('Make it bigger', 'Sure? It can\'t shrink again', () => send('/grow', { disk: x.id, addGb: Number(add.value) }, { done: `${d.name}'s disk is bigger`, tab: 'info' }))),
      lxc ? null : h('p', { class: 'hint', text: 'Only the disk grows. Make the partition bigger inside the VM afterwards.' }));
      return h('div', { class: 'pve-disk' }, h('div', { class: 'li' }, h('span', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'mono', text: x.at || x.id }), h('span', { class: 'meta pve-sub', text: x.bind ? `The folder ${x.from} on ${node}` : `${x.at && x.at !== x.id ? `${x.id} on ` : ''}${x.storage}` })),
        h('span', { class: 'mono meta', text: x.size.replace(/([KMGT])$/, ' $1B') }),
        x.bind || !x.size ? null : h('button', { class: 'btn small', type: 'button', text: 'Bigger', 'aria-expanded': 'false', onclick: (e) => { more.hidden = !more.hidden; e.target.setAttribute('aria-expanded', String(!more.hidden)); } })), more);
    };
    const to = d.moveTo.length ? h('select', { class: 'input', 'aria-label': 'Move to' }, d.moveTo.map((n) => h('option', { value: n, text: n }))) : null;
    const own = /signalbox/i.test(d.name);
    clear(box,
      h('div', { class: 'row pve-state' }, h('span', { class: `dot${on ? '' : ' off'}` }), h('b', { text: on ? 'Running' : d.status }), h('span', { class: 'meta', text: [on ? fmtUp(d.uptime) : '', d.os].filter(Boolean).join(' · ') }), d.protected ? h('span', { class: 'tag', text: 'Protected' }) : null),
      d.ips.length ? h('div', { class: 'row pve-ips' }, d.ips.map((ip) => h('button', { class: 'btn small mono', type: 'button', text: ip, title: 'Copy', onclick: async () => { if (await copyText(ip)) toast(`Copied ${ip}`); } }))) : null,
      d.locked ? h('p', { class: 'meta warn-text', text: `Proxmox has it locked while something runs (${d.locked}).` }) : null,
      own && on ? h('p', { class: 'meta warn-text', text: 'This looks like the machine SignalBox runs on. If it stops, SignalBox stops too, and you\'ll need Proxmox itself to start it again.' }) : null,
      h('div', { class: 'btns' }, on
        ? [guestConsole(d.web, { ...g, name: d.name, kind: d.kind }), power('Reboot', `Reboot ${d.name}?`, 'reboot', `${d.name} rebooted`), power('Shut down', `Shut down ${d.name}?`, 'shutdown', `${d.name} is off`), power('Force stop', 'Pull the plug?', 'stop', `${d.name} is off`)]
        : power('Start', `Start ${d.name}?`, 'start', `${d.name} is running`)),
      pveCharts(path),
      h('h3', { text: 'Settings' }), form,
      h('h3', { text: 'Disks' }), d.disks.length ? h('div', { class: 'divided' }, d.disks.map(disk)) : h('p', { class: 'meta', text: 'No disks.' }),
      to ? [h('h3', { text: 'Move to another node' }), h('div', { class: 'row pve-move' }, to, twoStep('Move', `Move ${d.name}?`, () => send('/move', { to: to.value }, { done: `${d.name} moved`, after: () => sheet.close() }))),
        h('p', { class: 'hint', text: lxc ? (on ? 'It shuts down, moves and starts again over there.' : 'It stays off over there.') : (on ? 'It keeps running while it moves. Disks that aren\'t on shared storage are copied, which can take a while.' : 'Disks that aren\'t on shared storage are copied, which can take a while.') })] : null,
      d.notes ? [h('h3', { text: 'Notes' }), h('p', { class: 'pve-notes', text: d.notes.replace(/<[^>]+>/g, '').trim() })] : null);
  }

  async function snaps(box) {
    const [d, me] = await Promise.all([api(`${path}/snapshots`), api(path)]);
    off = me.status !== 'running';
    const now = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const name = h('input', { class: 'input mono', value: `snap-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`, maxlength: 40, required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Snapshot name' });
    const note = h('input', { class: 'input', placeholder: 'Before the update', maxlength: 200, 'aria-label': 'Note' });
    const ram = !lxc && !off ? h('input', { type: 'checkbox' }) : null;
    const err = h('div');
    const go = h('button', { class: 'btn small primary', type: 'submit', text: 'Take a snapshot' });
    const form = h('form', { class: 'stack' }, h('div', { class: 'form-grid' }, h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Name' }), name), h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Note (optional)' }), note)),
      ram ? h('label', { class: 'mini-switch' }, ram, h('span', { text: 'Save its memory too, so it goes back to exactly this moment' })) : null, err, h('div', null, go));
    form.addEventListener('submit', async (e) => { e.preventDefault(); busy(go, true, 'Sending…'); await send('/snapshots', { name: name.value, note: note.value, memory: !!(ram && ram.checked) }, { done: `Snapshot of ${g.name} taken`, tab: 'snaps' }); busy(go, false, 'Take a snapshot'); });
    clear(box, h('p', { class: 'muted', text: `A snapshot remembers how ${g.name} is now, so you can go back if an update goes wrong. It lives on the same disk, so it isn't a backup.` }),
      me.canSnapshot === false ? h('p', { class: 'meta warn-text', text: 'Proxmox can\'t snapshot this one. Its storage doesn\'t support it, or a folder of the node is mounted in it. A backup works.' }) : form,
      d.items.length ? h('div', { class: 'divided' }, d.items.map((s) => h('div', { class: 'li pve-item' },
        h('span', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'mono', text: s.name }), s.memory ? h('span', { class: 'tag', style: 'margin-left:8px', text: 'With memory' }) : null,
          h('span', { class: 'meta pve-sub', text: `${s.at ? `${whenDay(s.at)}, ${whenTime(s.at)} · ${ago(s.at)}` : ''}${s.latest ? ' · the latest' : ''}` }), s.note ? h('span', { class: 'pve-sub', text: s.note }) : null),
        h('span', { class: 'btns' }, twoStep('Go back', 'Lose everything since?', () => send(`/snapshots/${s.name}/rollback`, undefined, { done: `${g.name} is back at ${s.name}`, tab: 'snaps' })),
          twoStep('Delete', `Delete ${s.name}?`, () => send(`/snapshots/${s.name}/delete`, undefined, { done: 'Snapshot deleted', tab: 'snaps' })))))) : h('p', { class: 'meta', text: 'No snapshots yet.' }));
  }

  async function backups(box) {
    const [d, me] = await Promise.all([api(`${path}/backups`), api(path)]);
    off = me.status !== 'running';
    const where = h('select', { class: 'input', 'aria-label': 'Save it to' }, d.stores.map((s) => h('option', { value: s.id, text: `${s.id} · ${fmtBytes(s.free)} free` })));
    const mode = h('select', { class: 'input', 'aria-label': 'While it runs' }, [['snapshot', 'Keep it running'], ['suspend', 'Pause it for a moment'], ['stop', 'Shut it down, then start it again']].map(([v, t]) => h('option', { value: v, text: t })));
    const go = h('button', { class: 'btn small primary', type: 'button', text: 'Back up now' });
    go.addEventListener('click', async () => { busy(go, true, 'Sending…'); await send('/backups', { storage: where.value, mode: mode.value }, { done: `${g.name} is backed up`, tab: 'backups' }); busy(go, false, 'Back up now'); });
    const item = (x) => {
      let over = false;
      const say = h('p', { class: 'hint' });
      const act = h('div');
      const segs = [[false, 'As a copy'], [true, `Replace ${g.name}`]].map(([v, text]) => h('button', { type: 'button', text, onclick: () => { over = v; draw(); } }));
      const draw = () => {
        segs.forEach((b, i) => b.setAttribute('aria-pressed', String((i === 1) === over)));
        say.textContent = !over ? 'Makes a new machine with the next free ID and leaves this one alone. The copy stays off. If it has a fixed IP address, don\'t run both at once.'
          : off ? `Everything on ${g.name} now is replaced with this backup, and its snapshots are lost.` : `Shut down ${g.name} first (under Overview), then come back here.`;
        clear(act, over && !off ? null : twoStep(over ? `Replace ${g.name}` : 'Restore a copy', over ? 'Lose what\'s on it now?' : 'Sure?', () => send('/backups/restore', { volid: x.volid, over }, { done: over ? `${g.name} is restored` : 'The copy is ready', tab: 'backups' }), `btn small${over ? ' danger' : ''}`));
      };
      draw();
      const more = h('div', { class: 'stack pve-restore', hidden: true }, h('div', { class: 'seg small', role: 'group', 'aria-label': 'How to restore' }, segs), say, act);
      return h('div', null, h('div', { class: 'li pve-item' },
        h('span', { class: 'grow', style: 'min-width:0' }, h('b', { text: `${whenDay(x.at)}, ${whenTime(x.at)}` }), h('span', { class: 'meta pve-sub', text: [ago(x.at), x.storage, fmtBytes(x.size), x.protected ? 'protected' : '', x.verified === 'ok' ? 'verified' : ''].filter(Boolean).join(' · ') }),
          x.verified && x.verified !== 'ok' ? h('span', { class: 'err-line pve-sub', text: 'The backup server couldn\'t verify this one.' }) : null, x.note ? h('span', { class: 'pve-sub', text: x.note }) : null),
        h('span', { class: 'btns' }, h('button', { class: 'btn small', type: 'button', text: 'Restore', 'aria-expanded': 'false', onclick: (e) => { more.hidden = !more.hidden; e.target.setAttribute('aria-expanded', String(!more.hidden)); } }),
          x.protected ? null : twoStep('Delete', 'Delete this backup?', () => send('/backups/delete', { volid: x.volid }, { done: 'Backup deleted', tab: 'backups' })))), more);
    };
    clear(box, d.errors.map((e) => h('p', { class: 'err-line', text: e })),
      d.scheduled === false ? h('p', { class: 'meta warn-text', text: `No scheduled backup in Proxmox includes ${g.name}. You can add it under Datacenter → Backup.` }) : d.scheduled ? h('p', { class: 'meta', text: 'It\'s in a scheduled backup.' }) : null,
      d.stores.length ? h('div', { class: 'stack' }, h('div', { class: 'form-grid' }, h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Save it to' }), where), off ? null : h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'While it runs' }), mode)), h('div', null, go))
        : h('p', { class: 'meta', text: `No storage on ${node} can hold backups. Turn on "Backup" for one in Proxmox (Datacenter → Storage).` }),
      d.items.length ? h('div', { class: 'divided' }, d.items.map(item)) : h('p', { class: 'meta', text: 'No backups of it found.' }));
  }
}

function openNode(name) {
  const path = `/servers/node/${encodeURIComponent(name)}`;
  const sheet = pveSheet(`${name} in Proxmox`, '// Proxmox node', name, [['info', 'Overview', info], ['tasks', 'Tasks', tasks]]);
  const power = (label, sure, action) => twoStep(label, sure, async () => { try { const r = await api(`${path}/${action}`, { method: 'POST' }); toast(r.message); } catch (err) { toast('That didn\'t work', err.message, 'err'); } });
  async function info(box) {
    const d = await api(path);
    if (!d.online) {
      return clear(box, h('div', { class: 'row pve-state' }, h('span', { class: 'dot down' }), h('b', { text: 'Offline' })),
        d.others ? [h('p', { class: 'muted', text: 'If Wake-on-LAN is set up for it in Proxmox (the node → System → Options), another node can wake it.' }), h('div', { class: 'btns' }, power('Wake it up', `Wake ${name}?`, 'wake'))] : null);
    }
    const what = { images: 'VM disks', rootdir: 'containers', backup: 'backups', iso: 'ISOs', vztmpl: 'templates', snippets: 'snippets', import: 'imports' };
    clear(box,
      h('div', { class: 'row pve-state' }, h('span', { class: 'dot' }), h('b', { text: 'Online' }), h('span', { class: 'meta', text: [fmtUp(d.uptime), d.version ? `Proxmox VE ${d.version}` : ''].filter(Boolean).join(' · ') })),
      h('p', { class: 'meta', text: [d.cpu, d.cores ? `${d.cores} threads` : '', d.load.length ? `load ${d.load.join(' ')}` : '', d.swap ? `swap ${fmtBytes(d.swap.used)} of ${fmtBytes(d.swap.total)}` : ''].filter(Boolean).join(' · ') }),
      h('div', { class: 'btns' }, termButton('Shell', { node: name, type: 'node' }, `Open ${name}'s shell here`), power('Reboot', `Reboot ${name} and all on it?`, 'reboot'), power('Shut down', `Shut down ${name} and all on it?`, 'shutdown')),
      h('p', { class: 'hint', text: d.guests ? `${d.guests} running ${d.guests === 1 ? 'machine stops' : 'machines stop'} with it. If SignalBox is one of them, this page stops too.` : 'Nothing is running on it.' }),
      pveCharts(path),
      h('h3', { text: 'Storage' }), d.storages.length ? h('div', { class: 'pve-stores' }, d.storages.map((s) => h('div', null, s.active && s.total ? meter(s.id, s.pct, `${fmtBytes(s.free)} free of ${fmtBytes(s.total)}`) : h('p', { class: 'meta warn-text', text: `${s.id} isn't available` }), h('p', { class: 'hint', text: `${s.type}${s.shared ? ', shared' : ''}. Holds ${s.holds.map((x) => what[x] || x).join(', ') || 'nothing'}.` })))) : h('p', { class: 'meta', text: 'The token may not see any storage.' }),
      h('h3', { text: 'Updates' }), d.updates == null ? h('p', { class: 'meta', text: 'The token may not see updates. It needs Sys.Audit, or Sys.Modify on older Proxmox versions.' })
        : !d.updates.length ? h('p', { class: 'meta', text: 'Nothing to update, as of Proxmox\'s last check.' })
          : h('details', { class: 'pve-more' }, h('summary', { text: `${d.updates.length} ${d.updates.length === 1 ? 'update is' : 'updates are'} waiting` }), h('p', { class: 'hint', text: 'To install them, open the Shell and run: apt update && apt dist-upgrade' }),
            h('div', { class: 'divided' }, d.updates.map((u) => h('div', { class: 'li' }, h('b', { class: 'grow ellipsis', text: u.name }), h('span', { class: 'mono meta', text: u.to }))))));
  }
  let failed = false;
  async function tasks(box) {
    const items = (await api(`${path}/tasks${failed ? '?failed=1' : ''}`)).items;
    clear(box, h('div', { class: 'seg small', role: 'group', 'aria-label': 'Which tasks' }, [[false, 'All'], [true, 'Failed']].map(([v, text]) => h('button', { type: 'button', text, 'aria-pressed': String(v === failed), onclick: () => { failed = v; sheet.again('tasks'); } }))),
      taskRows(items, failed ? 'No failed tasks on record.' : 'No tasks on record.'));
  }
}

/* New container / New VM (Proxmox): a form built from what Proxmox lists, then the steps as Proxmox works */
const PVE_MEM = [[512, '512 MB'], [1024, '1 GB'], [2048, '2 GB'], [4096, '4 GB'], [8192, '8 GB'], [12288, '12 GB'], [16384, '16 GB'], [32768, '32 GB'], [65536, '64 GB']];
function openNewGuest(onMade, first = 'lxc') {
  const F = { type: first, node: '', o: null, ipMode: 'dhcp', vmFrom: 'iso', poll: null, values: {} };
  const title = h('h2', { text: 'New container' });
  const body = h('div', { class: 'pve-new-body' });
  const close = () => { clearInterval(F.poll); if (dlg.open) dlg.close(); };
  const seg = (list, get, set, label) => {
    const btns = list.map(([k, text]) => h('button', { type: 'button', 'aria-pressed': k === get() ? 'true' : 'false', text, onclick: () => { set(k); btns.forEach((b, i) => b.setAttribute('aria-pressed', list[i][0] === k ? 'true' : 'false')); } }));
    return h('div', { class: 'seg small', role: 'group', 'aria-label': label }, btns);
  };
  const typeSeg = seg([['lxc', 'Container (LXC)'], ['qemu', 'Virtual machine']], () => F.type, (k) => { keep(); F.type = k; paint(); }, 'What to make');
  const dlg = h('dialog', { class: 'sheet pve-new', 'aria-label': 'New container or VM' },
    h('div', { class: 'sheet-head' },
      svcLogo('proxmox', 'Proxmox', 26),
      h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Proxmox VE' }), title),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })),
    typeSeg, body);
  dlg.addEventListener('close', () => { clearInterval(F.poll); takeAway(dlg); });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  load('');

  async function load(node) {
    clear(body, h('p', { class: 'meta', style: 'margin-top:16px' }, rolling(), ' Asking Proxmox what it has…'));
    try { F.o = await api(`/servers/new${node ? `?node=${encodeURIComponent(node)}` : ''}`); } catch (err) {
      return clear(body, h('p', { class: 'err-line', style: 'margin-top:16px', text: err.message }), h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: () => load(node) }));
    }
    F.node = F.o.node;
    paint();
  }

  // Inputs keep what was typed when switching between container and VM, or going back after an error
  // Name, ID and network carry over between the two; sizes and the rest are kept per kind (a VM wants more than a container)
  const SHARED = new Set(['name', 'vmid', 'node', 'bridge', 'vlan', 'start', 'onboot']);
  const bag = (k) => (SHARED.has(k) ? F.values : (F.values[`_${F.type}`] = F.values[`_${F.type}`] || {}));
  const val = (k, d) => (bag(k)[k] !== undefined ? bag(k)[k] : d);
  function keep() { for (const el of body.querySelectorAll('[data-k]')) bag(el.dataset.k)[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; }
  const field = (label, input, hint) => h('label', { class: 'f' }, h('span', { class: 'lbl', text: label }), input, hint ? h('p', { class: 'hint', text: hint }) : null);
  const input = (k, d, props = {}) => h('input', { class: 'input', 'data-k': k, value: val(k, d), ...props });
  const select = (k, opts, d, props = {}) => {
    const cur = String(val(k, d));
    return h('select', { class: 'input', 'data-k': k, ...props }, opts.map((x) => (x.group
      ? h('optgroup', { label: x.group }, x.items.map(([v, t]) => h('option', { value: v, text: t, selected: String(v) === cur })))
      : h('option', { value: x[0], text: x[1], selected: String(x[0]) === cur }))));
  };
  const check = (k, d, text) => h('label', { class: 'mini-switch' }, h('input', { type: 'checkbox', 'data-k': k, checked: !!val(k, d) }), h('span', { text }));
  const storeOpts = (list) => list.map((s) => [s.id, `${s.id} · ${s.free} GB free${s.type ? ` (${s.type})` : ''}`]);
  const get = (k) => { const el = body.querySelector(`[data-k="${k}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : undefined; };

  function paint() {
    clearInterval(F.poll);
    const o = F.o;
    if (!o) return;
    typeSeg.hidden = false;
    const lxc = F.type === 'lxc';
    title.textContent = lxc ? 'New container' : 'New VM';
    const err = h('div', { class: 'pve-err' });
    const nodePick = o.nodes.length > 1 ? field('Node', select('node', o.nodes.map((n) => [n, n]), o.node, { onchange: (e) => { keep(); load(e.target.value); } })) : null;
    const used = new Set(o.used);
    const idHint = h('p', { class: 'hint' });
    const idIn = input('vmid', o.nextId, { type: 'number', min: 100, max: 999999999, inputmode: 'numeric', required: true });
    const idCheck = () => { idHint.textContent = used.has(Number(idIn.value)) ? `${idIn.value} is taken. ${o.nextId} is free.` : ''; };
    idIn.addEventListener('input', idCheck);
    const top = h('div', { class: 'form-grid' },
      field('Name', input('name', '', { placeholder: lxc ? 'media-box' : 'ubuntu-server', required: true, maxlength: 63, autocomplete: 'off', spellcheck: false, pattern: '[A-Za-z0-9]([A-Za-z0-9.\\-]*[A-Za-z0-9])?' })),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'ID' }), idIn, idHint));
    const parts = [];
    let disk = null;
    const memOpts = PVE_MEM.filter(([m]) => lxc || m >= 512);
    const cpuMem = h('div', { class: 'form-grid' },
      field('CPU cores', input('cores', 2, { type: 'number', min: 1, max: 512, inputmode: 'numeric' })),
      field('Memory', select('memory', memOpts, lxc ? 2048 : 4096)));
    if (lxc) {
      const tGroups = [];
      if (o.templates.length) tGroups.push({ group: 'Downloaded', items: o.templates.map((t) => [`have:${t.volid}`, `${t.name}${o.storages.vztmpl.length > 1 ? ` (${t.storage})` : ''}`]) });
      if (o.downloads.length && o.storages.vztmpl.length) tGroups.push({ group: 'Download from Proxmox first', items: o.downloads.map((d) => [`get:${d.template}`, d.name]) });
      if (!tGroups.length) return clear(body, h('p', { class: 'err-line', style: 'margin-top:16px', text: 'Proxmox has no container templates, and no storage that can hold one. Turn on "Container template" for a storage in Proxmox (Datacenter → Storage), then try again.' }));
      const firstDebian = (o.templates.find((t) => /debian/i.test(t.name)) || o.templates[0]);
      const tPick = select('template', tGroups, firstDebian ? `have:${firstDebian.volid}` : `get:${(o.downloads.find((d) => /debian/i.test(d.name)) || o.downloads[0]).template}`);
      const tStore = o.storages.vztmpl.length > 1 ? field('Save the template to', select('templateStorage', storeOpts(o.storages.vztmpl), o.storages.vztmpl[0].id)) : null;
      const sync = () => { if (tStore) tStore.hidden = !tPick.value.startsWith('get:'); };
      tPick.addEventListener('change', sync);
      sync();
      parts.push(field('Template', tPick, o.downloads.length ? 'Ones under "Download from Proxmox first" take a minute or two the first time.' : null), tStore);
      if (!o.storages.rootdir.length) return clear(body, h('p', { class: 'err-line', style: 'margin-top:16px', text: 'No storage on this node can hold container disks. Turn on "Container" for one in Proxmox (Datacenter → Storage).' }));
      disk = h('div', { class: 'form-grid' },
        field('Disk on', select('storage', storeOpts(o.storages.rootdir), o.storages.rootdir[0].id)),
        field('Disk size (GB)', input('disk', 8, { type: 'number', min: 1, max: 65536, inputmode: 'numeric' })));
    } else {
      if (!o.storages.images.length) return clear(body, h('p', { class: 'err-line', style: 'margin-top:16px', text: 'No storage on this node can hold VM disks. Turn on "Disk image" for one in Proxmox (Datacenter → Storage).' }));
      const fromSeg = o.clones.length ? seg([['iso', 'Install from an ISO'], ['clone', 'Copy a template']], () => F.vmFrom, (k) => { keep(); F.vmFrom = k; paint(); }, 'Start from') : null;
      parts.push(fromSeg);
      if (F.vmFrom === 'clone' && o.clones.length) {
        parts.push(field('Template', select('clone', o.clones.map((c) => [c.vmid, `${c.name} (${c.vmid})`]), o.clones[0].vmid), 'A full copy, so it doesn\'t depend on the template afterwards. It keeps the template\'s disk and settings; cores and memory below replace the template\'s.'));
        disk = field('Copy its disk to', select('storage', storeOpts(o.storages.images), o.storages.images[0].id));
      } else {
        const osPick = select('os', [['linux', 'Linux'], ['windows', 'Windows 10 or 11'], ['other', 'Something else']], 'linux');
        const winHint = h('p', { class: 'hint', text: 'Windows gets UEFI, a TPM and a SATA disk, so it installs without extra drivers.' });
        const syncOs = () => { winHint.hidden = osPick.value !== 'windows'; };
        osPick.addEventListener('change', syncOs);
        syncOs();
        const isoPick = select('iso', [['', 'No disc for now'], ...o.isos.map((i) => [i.volid, `${i.name}${o.storages.iso.length > 1 ? ` (${i.storage})` : ''}`])], (o.isos[0] || {}).volid || '');
        parts.push(h('div', { class: 'form-grid' },
          field('Install disc (ISO)', isoPick, o.isos.length ? null : 'No ISOs yet. Upload one in Proxmox (a storage → ISO Images) and it shows up here.'),
          h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Operating system' }), osPick, winHint)));
        disk = h('div', { class: 'form-grid' },
          field('Disk on', select('storage', storeOpts(o.storages.images), o.storages.images[0].id)),
          field('Disk size (GB)', input('disk', 32, { type: 'number', min: 1, max: 65536, inputmode: 'numeric' })));
      }
    }
    // Network: a bridge, an optional VLAN, and (containers) DHCP or a fixed address
    const bridge = o.bridgesKnown ? select('bridge', o.bridges.map((b) => [b, b]), o.bridges.includes('vmbr0') ? 'vmbr0' : o.bridges[0]) : input('bridge', 'vmbr0', { maxlength: 32, spellcheck: false });
    const netRow = h('div', { class: 'form-grid' }, field('Network bridge', bridge), field('VLAN tag (optional)', input('vlan', '', { type: 'number', min: 1, max: 4094, inputmode: 'numeric', placeholder: 'none' })));
    let ipBox = null;
    if (lxc) {
      const fixed = h('div', { class: 'form-grid', hidden: F.ipMode !== 'static' },
        field('Address', input('ip', '', { placeholder: '192.168.1.50/24', spellcheck: false, inputmode: 'decimal' })),
        field('Gateway', input('gw', '', { placeholder: '192.168.1.1', spellcheck: false, inputmode: 'decimal' })));
      ipBox = h('div', { class: 'stack' }, h('div', { class: 'row' }, h('span', { class: 'lbl', text: 'IPv4' }), seg([['dhcp', 'DHCP'], ['static', 'Fixed address']], () => F.ipMode, (k) => { F.ipMode = k; fixed.hidden = k !== 'static'; }, 'IPv4 address')), fixed);
    }
    const sign = lxc ? h('div', { class: 'stack' },
      field('Root password', input('password', '', { type: 'password', autocomplete: 'new-password', minlength: 5, maxlength: 128 }), 'Or leave it empty and add an SSH key below. You need one of the two to sign in.'),
      field('SSH public keys (optional)', h('textarea', { class: 'input mono', 'data-k': 'sshKeys', rows: 2, spellcheck: false, placeholder: 'ssh-ed25519 AAAA… you@laptop', text: val('sshKeys', '') }))) : null;
    const opts = h('div', { class: 'row pve-checks' },
      lxc ? check('nesting', true, 'Nesting (for Docker inside)') : null,
      lxc ? null : (F.vmFrom === 'clone' && o.clones.length ? null : check('agent', true, 'QEMU guest agent')),
      check('start', true, 'Start it when it\'s made'),
      check('onboot', false, 'Start when Proxmox boots'));
    const more = lxc ? h('details', { class: 'pve-more' }, h('summary', { text: 'More options' }),
      h('div', { class: 'form-grid' }, field('Swap', select('swap', [[0, 'None'], [512, '512 MB'], [1024, '1 GB'], [2048, '2 GB']], 512)), h('div')),
      h('p', { class: 'hint', text: 'Containers are made unprivileged, which is safer and what Proxmox suggests.' })) : null;
    const submit = h('button', { class: 'btn primary', type: 'submit', text: lxc ? 'Make the container' : 'Make the VM' });
    const formEl = h('form', { class: 'stack', style: 'margin-top:16px' }, nodePick, top, parts, cpuMem, disk, netRow, ipBox, sign, more, opts,
      o.notes.length ? o.notes.map((n) => h('p', { class: 'hint', text: n })) : null,
      err, h('div', { class: 'btns' }, submit, h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: close })));
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      keep();
      const b = { type: F.type, node: F.node, vmid: Number(get('vmid')), name: get('name'), cores: Number(get('cores')), memory: Number(get('memory')), bridge: get('bridge'), vlan: get('vlan') || null, start: get('start'), onboot: get('onboot') };
      if (lxc) {
        const t = get('template');
        Object.assign(b, { storage: get('storage'), disk: Number(get('disk')), swap: Number(get('swap')), password: get('password'), sshKeys: get('sshKeys'), nesting: get('nesting'), ip: F.ipMode === 'static' ? get('ip') : 'dhcp', gw: F.ipMode === 'static' ? get('gw') : '' });
        if (t.startsWith('get:')) Object.assign(b, { download: t.slice(4), templateStorage: get('templateStorage') }); else b.template = t.slice(5);
        if (!b.password && !b.sshKeys) return msg(err, 'Set a root password or add an SSH key, or you won\'t be able to sign in to it.');
      } else if (F.vmFrom === 'clone' && o.clones.length) Object.assign(b, { clone: Number(get('clone')), storage: get('storage') });
      else Object.assign(b, { storage: get('storage'), disk: Number(get('disk')), iso: get('iso'), os: get('os'), agent: get('agent') });
      busy(submit, true, 'Sending…');
      let j;
      try { j = await api('/servers/new', { method: 'POST', body: b }); } catch (er) { busy(submit, false); return msg(err, er.message); }
      if (F.values._lxc) delete F.values._lxc.password; // not kept around after it's sent
      progress(j);
    });
    clear(body, formEl);
    idCheck();
  }

  // The steps, as Proxmox works through them
  function progress(j) {
    typeSeg.hidden = true;
    const MARK = { wait: '○', run: '', ok: '✓', fail: '✕' };
    const list = h('ol', { class: 'pve-steps' });
    const note = h('div');
    const foot = h('div', { class: 'btns' });
    clear(body, h('div', { class: 'stack', style: 'margin-top:8px' }, list, note, foot));
    const show = (x) => {
      clear(list, x.steps.map((s) => h('li', { class: `st-${s.state}` }, s.state === 'run' ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : h('span', { class: 'mk', 'aria-hidden': 'true', text: MARK[s.state] }), h('span', { text: s.text }))));
      if (x.state === 'running') { clear(note, h('p', { class: 'meta', text: `Proxmox is working on it · ${x.elapsed} s` })); clear(foot, h('button', { class: 'btn', type: 'button', text: 'Close (it keeps going)', onclick: close })); return; }
      clearInterval(F.poll);
      onMade();
      if (x.state === 'done') {
        const what = x.type === 'lxc' ? 'Container' : 'VM';
        const started = x.steps.some((s) => /^Start /.test(s.text));
        clear(note, h('div', { class: 'msg ok', role: 'status', text: `${what} ${x.name} (${x.vmid}) is ready${started ? ' and running' : ''}.` }), (x.notes || []).map((n) => h('p', { class: 'hint warn-text', text: n })));
        clear(foot,
          x.type === 'lxc' && started ? termButton('Open its terminal', { node: x.node, type: 'lxc', vmid: x.vmid }, `Open a terminal in ${x.name}`) : null,
          x.type === 'qemu' && started ? termButton('Open its screen', { node: x.node, type: 'qemu', vmid: x.vmid }, `See ${x.name}'s screen`) : null,
          h('button', { class: 'btn', type: 'button', text: 'Make another', onclick: () => { F.values = { ...F.values, name: '', vmid: undefined }; load(F.node); } }),
          h('button', { class: 'btn primary', type: 'button', text: 'Done', onclick: close }));
        toast(`${what} ${x.name} is ready`, `${x.vmid} on ${x.node}`);
      } else {
        clear(note, h('div', { class: 'msg err', role: 'alert', text: x.error }));
        clear(foot, h('button', { class: 'btn primary', type: 'button', text: 'Back to the form', onclick: () => { typeSeg.hidden = false; load(F.node); } }), h('button', { class: 'btn', type: 'button', text: 'Close', onclick: close }));
      }
    };
    show(j);
    if (j.state === 'running') {
      F.poll = setInterval(async () => {
        try { show(await api(`/servers/jobs/${j.id}`)); } catch (er) { clearInterval(F.poll); clear(note, h('p', { class: 'err-line', text: er.message })); }
      }, 1200);
    }
  }
}

/* Uptime Kuma: what's down first, then everything else */
async function paintUptime(body) {
  async function load() {
    let d;
    try { d = await api('/uptime'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('uptime-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.down ? `${d.down} down` : `${d.up}/${d.total} up`; sum.style.color = d.down ? 'var(--red)' : ''; }
    const both = new Set(d.monitors.map((m) => m.source)).size > 1;
    clear(body, (d.errors || []).map((e) => h('p', { class: 'err-line', text: e })),
      d.certsSoon.length ? h('p', { class: 'meta', style: 'color:var(--amber);margin-bottom:8px', text: `Certificates expiring soon: ${d.certsSoon.map((x) => `${x.name} (${x.days} d)`).join(', ')}` }) : null,
      d.monitors.length ? h('div', { class: 'mon-grid' }, d.monitors.map((m) => h('div', { class: `mon ${m.status}`, 'data-part': m.status === 'up' ? 'healthy' : null, title: `${m.name}: ${m.status}${m.error ? ` · ${m.error}` : ''}${both ? ` (${SVC_NAME[m.source] || ''})` : ''}` },
        h('span', { class: `dot${m.status === 'up' ? '' : m.status === 'down' ? ' down' : ' off'}` }),
        h('span', { class: 'grow ellipsis', text: m.name }),
        h('span', { class: 'mono meta', text: m.status === 'up' ? [m.ms != null ? `${m.ms} ms` : '', m.uptime24h != null ? `${m.uptime24h}%` : ''].filter(Boolean).join(' · ') : m.status })))) : h('p', { class: 'meta', text: 'No monitors yet.' }));
  }
  load();
  every(30000, load);
}

/* Pi-hole / AdGuard Home: blocked today, and a pause button */
async function paintAdblock(body) {
  const set = async (minutes, btn) => {
    busy(btn, true, '…');
    try { const r = await api('/adblock', { method: 'POST', body: { minutes } }); toast(r.message, (r.errors || []).join(' · ')); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    load();
  };
  async function load() {
    let d;
    try { d = await api('/adblock'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    const off = d.servers.filter((x) => !x.on);
    const btn = h('button', { class: `btn small${off.length ? ' good' : ''}`, type: 'button', text: off.length ? 'Turn blocking back on' : 'Pause for 5 min' });
    btn.addEventListener('click', () => set(off.length ? 0 : 5, btn));
    const merged = new Map();
    for (const t of d.servers.flatMap((x) => x.top)) merged.set(t.domain, (merged.get(t.domain) || 0) + t.count);
    const top = [...merged].map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count).slice(0, 4);
    clear(body, (d.errors || []).map((e) => h('p', { class: 'err-line', text: e })),
      h('div', { class: 'stats' }, statBox(d.queries.toLocaleString(), 'Queries'), statBox(d.blocked.toLocaleString(), 'Blocked', 'var(--green)'), statBox(`${d.pct}%`, 'Blocked share')),
      h('div', { class: 'divided', 'data-part': 'servers', style: 'margin-top:10px' }, d.servers.map((x) => h('div', { class: 'li', style: 'padding:7px 0' },
        svcLogo(x.id, x.name, 20, true), h('b', { class: 'grow', text: x.name }),
        h('span', { class: 'meta', style: x.on ? 'color:var(--green)' : 'color:var(--amber)', text: x.on ? 'Blocking' : x.resumeIn ? `Paused · back in ${fmtLeft(x.resumeIn)}` : 'Off' })))),
      top.length ? h('p', { class: 'meta', 'data-part': 'top', style: 'margin-top:8px', text: `Most blocked: ${top.map((t) => t.domain).join(', ')}` }) : null,
      h('div', { class: 'btns', style: 'margin-top:12px' }, btn));
  }
  load();
  every(30000, load);
}

/* Immich: library size, storage, jobs, latest uploads */
async function paintPhotos(body) {
  async function load() {
    let d;
    try { d = await api('/photos'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    clear(body,
      h('div', { class: 'stats' }, statBox(d.photos.toLocaleString(), 'Photos'), statBox(d.videos.toLocaleString(), 'Videos'), statBox(fmtBytes(d.usageBytes), 'Library'),
        d.jobs.failed ? statBox(d.jobs.failed, 'Failed jobs', 'var(--red)') : null),
      S.immich ? h('div', { class: 'btns', style: 'margin:14px 0' }, h('a', { class: 'btn primary', href: '#/immich', text: 'Open library' }), h('a', { class: 'btn', href: '#/immich/albums', text: 'Albums' })) : null,
      h('div', { class: 'week-cols' },
        h('div', { 'data-part': 'disk' },
          d.disk ? meter('Disk', d.disk.pct, `${fmtBytes(d.disk.usedBytes)} / ${fmtBytes(d.disk.sizeBytes)}`) : null,
          h('p', { class: 'lbl', style: 'margin-top:12px', text: 'Background jobs' }),
          d.jobs.busy.length ? h('div', { class: 'divided' }, d.jobs.busy.map((j) => h('div', { class: 'li', style: 'padding:6px 0' }, h('span', { class: 'grow', text: j.label }), h('span', { class: 'meta', text: `${j.active} running · ${j.waiting} waiting${j.paused ? ' · paused' : ''}` }))))
            : h('p', { class: 'meta', text: 'All caught up.' })),
        h('div', { 'data-part': 'who' }, h('p', { class: 'lbl', text: 'By person' }),
          h('div', { class: 'divided' }, d.users.slice(0, 5).map((u) => h('div', { class: 'li', style: 'padding:6px 0' }, h('b', { class: 'grow ellipsis', text: u.name }), h('span', { class: 'meta', text: `${u.photos.toLocaleString()} photos · ${fmtBytes(u.usageBytes)}` })))))),
      d.recent.length ? h('div', { 'data-part': 'newest' }, h('p', { class: 'lbl', style: 'margin-top:14px', text: 'Latest uploads' }),
        h('div', { class: 'thumbs' }, d.recent.map((a, i) => h('button', { class: 'thumb', type: 'button', 'aria-label': `Open ${a.video ? 'video' : 'photo'}, ${imTitle(a)}`, onclick: () => imViewer(d.recent.map((x) => ({ ...x, v: x.video })), i, { closed: load }) }, h('img', { src: a.thumb, alt: '', loading: 'lazy' }), a.video ? h('span', { class: 'vid', text: '▶' }) : null)))) : null);
  }
  load();
  every(60000, load);
}

/* Rows that scroll sideways (Cast, seasons, Recently added…) are each put in a .hrow, which fades the side that has more
   and gives a mouse round arrow buttons, next to the scroll bar underneath. It happens as rows are added to the page, so a new row
   only needs one of these classes. The buttons are left out for the keyboard and screen readers: the row itself is enough. */
const HROWS = '.row-scroll, .shelf-x, .rd-row';
function paintRow(row) {
  const wrap = row.parentElement;
  if (!wrap || !wrap.classList.contains('hrow')) return;
  const max = row.scrollWidth - row.clientWidth;
  wrap.classList.toggle('more-l', max > 2 && row.scrollLeft > 2);
  wrap.classList.toggle('more-r', max > 2 && row.scrollLeft < max - 2);
  // Level with the pictures, not with the names under them
  const pic = row.firstElementChild && row.firstElementChild.querySelector('.face, .pwrap, .poster, .rd-cover, .still, img');
  const r = pic && pic.getBoundingClientRect();
  if (r && r.height) wrap.style.setProperty('--mid', `${Math.round(r.top + r.height / 2 - wrap.getBoundingClientRect().top)}px`);
  else wrap.style.removeProperty('--mid');
}
const rowSizes = new ResizeObserver((all) => { for (const { target } of all) { if (target.isConnected) paintRow(target); else rowSizes.unobserve(target); } });
function wrapRow(row) {
  if (!row.isConnected || row.parentElement.classList.contains('hrow')) return;
  const step = (dir) => row.scrollBy({ left: dir * Math.max(200, row.clientWidth - 140), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const arrow = (side, dir, pic) => h('button', { class: `harrow ${side}`, type: 'button', tabindex: '-1', 'aria-hidden': 'true', onclick: () => step(dir) }, icon(pic));
  const wrap = h('div', { class: 'hrow' }, arrow('l', -1, 'back'), arrow('r', 1, 'fwd'));
  row.before(wrap);
  wrap.prepend(row); // one move, so the page is never without the row
  rowSizes.observe(row);
}
new MutationObserver((changes) => {
  const changed = new Set();
  for (const { target, addedNodes } of changes) {
    if (target.matches(HROWS)) changed.add(target);
    for (const n of addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches(HROWS)) wrapRow(n);
      n.querySelectorAll(HROWS).forEach(wrapRow);
    }
  }
  changed.forEach(paintRow);
}).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener('scroll', (e) => { if (e.target.nodeType === 1 && e.target.matches(HROWS)) paintRow(e.target); }, { capture: true, passive: true });

/** Asks for the alarm's code and sends it. The sheet stays open, with the reason, until the alarm takes it. The code
 *  is only ever in the box: it's wiped as it's sent, and it isn't a password field, so browsers don't offer to save it. */
function askAlarmCode({ title, yes, danger, why, format, send }) {
  const input = h('input', { class: 'input mono alarm-code', type: 'text', inputmode: format === 'number' ? 'numeric' : 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: 32, 'aria-label': 'Alarm code', 'data-1p-ignore': '', 'data-lpignore': 'true' });
  const go = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'submit', text: yes });
  const cancel = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
  const note = h('div');
  const form = h('form', { class: 'stack' }, h('h2', { text: title }), h('p', { class: 'hint', text: 'SignalBox passes the code to Home Assistant and doesn\'t keep it.' }), input, note, h('div', { class: 'btns' }, go, cancel));
  const dlg = h('dialog', { class: 'sheet code-sheet', 'aria-label': title }, form);
  if (why) msg(note, why);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = input.value;
    if (!code || go.disabled) { input.focus(); return; }
    input.value = '';
    msg(note, '');
    busy(go, true, 'Sending…');
    try { await send(code); dlg.close(); } catch (err) { busy(go, false, yes); msg(note, err.message); input.focus(); }
  });
  cancel.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { input.value = ''; takeAway(dlg); });
  document.body.append(dlg);
  dlg.showModal();
  input.focus();
}

/* Which Home Assistant devices this person's Home card shows, and in what order. Saved as they go. */
const HOME_KINDS = { scenes: 'Scenes', scripts: 'Scripts', tvs: 'TVs & speakers', lights: 'Lights', fans: 'Fans', vacuums: 'Vacuums', switches: 'Switches & plugs', blinds: 'Blinds & covers', climate: 'Thermostats', sensors: 'Temperature & humidity', locks: 'Locks', garages: 'Garage doors & gates', doors: 'Doors & windows', cameras: 'Cameras', routines: 'Alexa routines' };
async function pickHomeDevices() {
  const list = h('div', { class: 'hd-list' }, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const note = h('div');
  const find = h('input', { class: 'input', type: 'search', placeholder: 'Find a device', 'aria-label': 'Find a device', autocomplete: 'off', hidden: true });
  const close = h('button', { class: 'btn small', type: 'button', text: 'Done' });
  const reset = h('button', { class: 'btn small', type: 'button', text: 'Reset' });
  const dlg = h('dialog', { class: 'sheet hd-sheet', 'aria-label': 'Customize Home' },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Home' }), h('h2', { text: 'Customize' })), reset, close),
    h('p', { class: 'hint', text: 'Turn on what you want on your Home card, and use the arrows or drag to put things in order. The sections come first, and count for this tab. Then the devices in each one, which are the same on every tab. This only changes your own dashboard. New devices from Home Assistant show up by themselves.' }), find, note, list);
  let kinds = [];
  const mine = { hide: new Set(), show: new Set(), order: [] };
  let saving = Promise.resolve();
  const save = () => {
    const body = { hide: [...mine.hide], show: [...mine.show], order: mine.order };
    saving = saving.then(() => api('/home/devices', { method: 'POST', body })).then(() => msg(note, ''), (err) => msg(note, `That wasn't saved: ${err.message}`));
  };
  const read = (d) => {
    kinds = d.kinds;
    for (const k of ['hide', 'show']) mine[k] = new Set(d.mine[k]);
    mine.order = d.mine.order;
    const { off = [] } = homeChoice();
    const names = Object.fromEntries(CARD_PARTS.home.parts);
    kinds = [{ sections: true, kind: 'Sections', items: homeOrder().map((id) => ({ id, name: names[id], on: !off.includes(id) })) }, ...kinds];
  };
  // The sections are kept with the card's size, so they're saved with the layout
  const putHome = (order, off) => {
    const { size } = homeChoice();
    S.dashTab.look.home = { ...(size ? { size } : {}), ...(off.length ? { off } : {}), ...(order ? { order } : {}) };
    const sec = document.getElementById('home');
    if (sec) {
      applyChoices(sec);
      sec.querySelectorAll('.ce-parts .part').forEach((b) => b.setAttribute('aria-pressed', String(!off.includes(b.dataset.k))));
    }
    saveTabs().then(() => msg(note, ''), (err) => msg(note, `That wasn't saved: ${err.message}`));
  };
  const saveSections = (k) => {
    const order = k.items.map((x) => x.id);
    const off = [...k.items.filter((x) => !x.on).map((x) => x.id), ...(homeChoice().off || []).filter((x) => x === 'chips')];
    putHome(order.join() === HOME_PARTS.join() ? null : order, off);
  };
  // Only the kinds somebody put in order are kept that way, so the others stay A to Z when something new comes along
  const reorder = (k) => { if (k.sections) return saveSections(k); const ids = k.items.map((x) => x.id); mine.order = [...mine.order.filter((x) => !ids.includes(x)), ...ids]; save(); };
  function paint() {
    find.hidden = kinds.reduce((n, k) => n + (k.sections ? 0 : k.items.length), 0) < 15;
    clear(list, kinds.length ? kinds.map((k) => {
      const box = h('div', { class: 'hd-rows' });
      const move = (row, by, btn) => {
        const rows = [...box.children].filter((x) => !x.hidden);
        const to = rows[rows.indexOf(row) + by];
        if (!to) return;
        if (by < 0) to.before(row); else to.after(row);
        keep();
        btn.focus();
      };
      const keep = () => { const at = [...box.children].map((x) => x.dataset.id); k.items.sort((a, b) => at.indexOf(a.id) - at.indexOf(b.id)); reorder(k); };
      let dragging = null;
      add(box, k.items.map((x) => {
        const on = h('input', { type: 'checkbox', checked: x.on ? '' : null, 'aria-label': `Show ${x.name}` });
        on.addEventListener('change', () => {
          if (k.sections && !on.checked && k.items.filter((y) => y.on).length === 1) { on.checked = true; msg(note, 'One section has to stay. To take the whole card off, use Edit layout.'); return; }
          x.on = on.checked;
          row.classList.toggle('off', !x.on);
          if (k.sections) { saveSections(k); return; }
          mine.hide.delete(x.id); mine.show.delete(x.id);
          (x.on ? mine.show : mine.hide).add(x.id);
          save();
        });
        const up = h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Move ${x.name} up`, title: 'Move up', text: '↑', onclick: () => move(row, -1, up) });
        const down = h('button', { class: 'btn small icon', type: 'button', 'aria-label': `Move ${x.name} down`, title: 'Move down', text: '↓', onclick: () => move(row, 1, down) });
        const row = h('div', { class: `hd-row${x.on ? '' : ' off'}`, 'data-id': x.id, draggable: 'true' }, h('label', { class: 'switch' }, on, h('span', { class: 'grow ellipsis', title: k.sections ? null : x.id, text: x.name })), up, down);
        row.addEventListener('dragstart', (e) => { dragging = row; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.name); });
        row.addEventListener('dragend', () => { row.classList.remove('dragging'); if (dragging) { dragging = null; keep(); } });
        row.addEventListener('dragover', (e) => {
          if (!dragging) return;
          e.preventDefault();
          if (dragging === row) return;
          const r = row.getBoundingClientRect();
          if (e.clientY < r.top + r.height / 2) row.before(dragging); else row.after(dragging);
        });
        return row;
      }));
      return h('section', { class: 'hd-kind' }, h('h3', { class: 'lbl', text: HOME_KINDS[k.kind] || k.kind }), box);
    }) : h('p', { class: 'muted', text: 'Home Assistant doesn\'t list any devices this card can show.' }));
    search();
  }
  function search() {
    const q = find.hidden ? '' : find.value.trim().toLowerCase();
    for (const sec of list.querySelectorAll('.hd-kind')) {
      const rows = [...sec.querySelectorAll('.hd-row')];
      rows.forEach((r) => { r.hidden = !!q && !r.textContent.toLowerCase().includes(q) && !r.dataset.id.includes(q); });
      sec.hidden = rows.every((r) => r.hidden);
    }
  }
  find.addEventListener('input', search);
  close.addEventListener('click', () => dlg.close());
  reset.addEventListener('click', async () => {
    await saving;
    putHome(null, (homeChoice().off || []).filter((x) => x === 'chips'));
    try { read(await api('/home/devices', { method: 'POST', body: { reset: true } })); paint(); msg(note, ''); } catch (err) { msg(note, err.message); }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', async () => { takeAway(dlg); await saving; await S.dashSaving; if (S.homeAgain) S.homeAgain(); });
  document.body.append(dlg);
  dlg.showModal();
  close.focus();
  try { read(await api('/home/devices')); paint(); } catch (err) { clear(list); msg(note, err.message); }
}

/* The Home card's sections. On a narrow card they're one long column in this order; a wide one has up to three columns,
   filled from left to right, with the TVs and cameras across the whole card. */
const HOME_WIDE = new Set(['tvs', 'cameras']);
const HOME_COLUMNS = [['security', 'scenes'], ['lights', 'switches', 'blinds'], ['climate', 'sensors', 'vacuums', 'alexa', 'activity']];
const HOME_PARTS = [...HOME_COLUMNS.flat(), ...HOME_WIDE];
const homeChoice = () => choiceOf('home');
const homeOrder = () => (homeChoice().order ? orderedKeys(HOME_PARTS, homeChoice().order) : HOME_PARTS);
function homeRows(order, off, make, tall) {
  const usual = order.join() === HOME_PARTS.join();
  const rows = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    let cols;
    if (usual) cols = HOME_COLUMNS.map((c) => run.filter(([k]) => c.includes(k))).filter((c) => c.length);
    else {
      // Cut the run in up to three pieces, in order, so the tallest piece is as short as it can be
      const height = (list) => list.reduce((n, [k]) => n + (tall[k] || 1), 0);
      let best = Infinity;
      for (let a = 1; a <= run.length; a++) {
        for (let b = a; b <= run.length; b++) {
          const cut = [run.slice(0, a), run.slice(a, b), run.slice(b)].filter((c) => c.length);
          const most = Math.max(...cut.map(height)) - cut.length / 100; // when it's a tie, more columns
          if (most < best) { best = most; cols = cut; }
        }
      }
    }
    rows.push(h('div', { class: 'ha-grid' }, cols.map((c) => h('div', { class: 'ha-col ha-stack' }, c.map(([, el]) => el)))));
    run = [];
  };
  for (const k of order) {
    const el = off.includes(k) ? null : make(k);
    if (!el) continue;
    if (HOME_WIDE.has(k)) { flush(); rows.push(el); } else run.push([k, el]);
  }
  flush();
  return rows;
}

/** The commands on the Alexa section: add, change, move or remove them. Saved all at once. */
function editAlexa(echos, commands, changed) {
  const rows = h('div', { class: 'al-rows' });
  const note = h('div');
  const row = (c) => {
    const text = h('input', { class: 'input', type: 'text', maxlength: 200, value: c.say, placeholder: 'Turn off all the lights', 'aria-label': 'Command', autocomplete: 'off' });
    // An Echo that isn't there right now stays picked
    const list = c.echo && !echos.some((x) => x.id === c.echo) ? [...echos, { id: c.echo, name: 'An Echo that\'s offline' }] : echos;
    const where = h('select', { class: 'input select', 'aria-label': 'Send it to' }, h('option', { value: '', text: 'The Echo picked on the card' }), list.map((x) => h('option', { value: x.id, selected: x.id === c.echo, text: x.name })));
    const el = h('div', { class: 'al-row' }, text, where);
    const btn = (label, sign, fn) => h('button', { class: 'btn small icon', type: 'button', 'aria-label': label, title: label, text: sign, onclick: fn });
    const up = btn('Move up', '↑', () => { if (el.previousElementSibling) { el.previousElementSibling.before(el); up.focus(); } });
    const down = btn('Move down', '↓', () => { if (el.nextElementSibling) { el.nextElementSibling.after(el); down.focus(); } });
    el.append(h('div', { class: 'al-acts' }, up, down, btn('Remove', '✕', () => el.remove())));
    el.read = () => ({ say: text.value.trim(), ...(where.value ? { echo: where.value } : {}) });
    return el;
  };
  add(rows, commands.map(row));
  const more = h('button', { class: 'btn', type: 'button', text: 'Add a command', onclick: () => { const r = row({ say: '' }); rows.append(r); r.querySelector('input').focus(); } });
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save' });
  const close = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
  const form = h('form', null, h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Home' }), h('h2', { text: 'Alexa commands' }))),
    h('p', { class: 'hint', text: 'Write them the way you\'d say them, without “Alexa”. “The lights” can mean the ones in the Echo\'s own room, so pick the right Echo for those, or say “all”.' }), rows, more, note, h('div', { class: 'btns', style: 'margin-top:18px' }, save, close));
  const dlg = h('dialog', { class: 'sheet hd-sheet', 'aria-label': 'Alexa commands' }, form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(save, true, 'Saving…');
    try { await api('/home/alexa', { method: 'POST', body: { commands: [...rows.children].map((x) => x.read()).filter((c) => c.say) } }); dlg.close(); changed(); } catch (err) { busy(save, false, 'Save'); msg(note, err.message); }
  });
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => takeAway(dlg));
  document.body.append(dlg);
  dlg.showModal();
}

/* What a TV or speaker is up to, in a few words */
function tvState(t) {
  if (t.state === 'unavailable') return 'Off, or can\'t be reached';
  if (t.state === 'off' || t.state === 'standby') return 'Off';
  const what = t.title ? [t.title, t.by || t.app] : [t.app];
  return [t.state === 'paused' ? 'Paused' : null, ...what].filter(Boolean).join(' · ') || (t.state === 'playing' ? 'Playing' : t.state === 'idle' && t.kind === 'speaker' ? 'Idle' : 'On');
}
const tvOn = (t) => !['off', 'standby', 'unavailable', 'unknown'].includes(t.state);

/** The buttons a TV or speaker has: playback and volume. `send(what, value)` presses one. */
function tvButtons(t, send, sliding) {
  const b = (name, label, what) => { const x = h('button', { class: 'btn small icon', type: 'button', 'aria-label': `${label}: ${t.name}`, title: label }, icon(name)); x.addEventListener('click', () => send(what)); return x; };
  const roku = t.brand === 'roku'; // its "previous" and "next" are the remote's ◀◀ and ▶▶
  const playing = t.state === 'playing' || t.state === 'buffering';
  const play = t.state === 'idle' ? [] : [t.can.prev ? b(roku ? 'rew' : 'prevch', roku ? 'Rewind' : 'Previous', 'prev') : null, t.can.play ? b(playing ? 'pause' : 'play', playing ? 'Pause' : 'Play', 'play') : null, t.can.next ? b(roku ? 'ff' : 'nextch', roku ? 'Fast forward' : 'Next', 'next') : null].filter(Boolean);
  let slider = null;
  // An Echo doesn't always say how loud it is. Louder and quieter do nothing then, but setting a volume works
  const unknown = t.kind === 'speaker' && t.percent === null;
  if (t.can.slide && (t.percent !== null || unknown)) {
    slider = h('input', { type: 'range', class: `ha-dim grow${unknown ? ' unknown' : ''}`, min: '0', max: '100', step: '1', value: String(t.percent || 0), 'aria-label': `${t.name} volume` });
    if (unknown) { slider.title = 'Home Assistant doesn\'t know this volume yet'; slider.setAttribute('aria-valuetext', 'Not known yet'); }
    slider.style.setProperty('--pct', `${t.percent || 0}%`);
    slider.addEventListener('input', () => { sliding(true); slider.classList.remove('unknown'); slider.removeAttribute('aria-valuetext'); slider.style.setProperty('--pct', `${slider.value}%`); });
    slider.addEventListener('change', () => { sliding(false); send('volume', Number(slider.value)); });
  }
  const mute = t.can.mute ? b(t.muted ? 'mute' : 'vol', t.muted ? 'Unmute' : 'Mute', 'mute') : null;
  const volume = slider ? [mute, slider] : t.can.step ? [b('voldown', 'Quieter', 'quieter'), mute, b('volup', 'Louder', 'louder')] : [mute];
  return [play.length ? h('div', { class: 'tv-btns' }, play) : null, volume.some(Boolean) ? h('div', { class: `tv-btns tv-vol${slider ? ' grow' : ''}` }, volume) : null];
}

/** The next picture from a Home Assistant camera. size: "small" for the card, "medium" for a remote, or as big as it comes. */
const snap = (cam, size) => `${cam.image}${size ? `&size=${size}` : ''}&t=${Date.now()}`;
/** Loads a picture off-screen, then calls done(the loaded picture), or done(null) when it didn't come. Returns a way to call it off. */
function fetchPicture(url, done) {
  const next = new Image();
  let timer = null;
  const end = (ok) => { clearTimeout(timer); next.onload = null; next.onerror = null; if (!ok) next.src = ''; };
  next.onload = () => { end(true); done(next); };
  next.onerror = () => { end(false); done(null); };
  timer = setTimeout(() => { end(false); done(null); }, 25000); // a connection that went away can hang for minutes
  next.src = url;
  return () => end(false);
}
/** Puts a loaded picture where the old one was. Using it as it is, instead of its address, means it's never downloaded twice. */
function swapPicture(old, next) {
  next.alt = old.alt;
  next.className = old.className;
  next.style.transformOrigin = old.style.transformOrigin;
  old.replaceWith(next);
  return next;
}
/** A copy of a picture that's on the page, without asking the server for it again. */
function copyPicture(img) {
  if (!img.naturalWidth) return null;
  const c = h('canvas', { width: img.naturalWidth, height: img.naturalHeight });
  c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}
/** Keeps a picture live, with a new one a second after the last. which() is the camera, or null for none. show(picture) puts it up, and told(shown, failed) hears how it goes. */
function liveCamera(which, show, told, size) {
  let timer = null;
  let failed = 0;
  let cancel = () => {};
  const tick = () => {
    const cam = which();
    if (!cam) return;
    if (document.hidden) { timer = setTimeout(tick, 1000); return; }
    cancel = fetchPicture(snap(cam, size), (got) => {
      if (got) show(got);
      failed = got ? 0 : failed + 1;
      told(!!got, failed);
      timer = setTimeout(tick, got ? 1000 : 3000);
    });
  };
  const stop = () => { clearTimeout(timer); cancel(); };
  return { stop, now: () => { stop(); failed = 0; tick(); } };
}

/** The camera that looks at a TV, for in its remote. cams: { list, of: { [tv]: { camera, zoom } }, shown(id) }, where shown() is a copy of the picture the card already has. */
function tvCamera(t, cams, changed) {
  let mine = cams.of[t.id] || null;
  const cam = () => (mine && cams.list.find((c) => c.id === mine.camera)) || null;
  const note = h('span', { class: 'tv-cam-note', role: 'status' });
  const say = (text) => { note.textContent = text; note.hidden = !text; };
  let fresh = false; // a live picture has come in since this camera was picked
  let img = h('img', { alt: '' });
  const view = h('button', { class: 'tv-cam', type: 'button' }, img, note);
  const pick = h('select', { class: 'input', 'aria-label': 'Camera' }, h('option', { value: '', text: 'No camera' }), cams.list.map((c) => h('option', { value: c.id, text: c.name })));
  const live = liveCamera(cam, (got) => { img = swapPicture(img, got); }, (ok, failed) => {
    if (ok) { fresh = true; say(''); } else if (!fresh || failed > 2) say(img.getAttribute('src') ? 'This is an older picture. Trying to get a new one…' : 'No picture from this camera yet. Trying again…');
  }, 'medium');
  /** Start with the picture the card already has, if there is one, until the first live one is in. */
  const start = () => {
    live.stop();
    fresh = false;
    const c = cam();
    const had = c && cams.shown(c.id);
    if (had) img.src = had; else img.removeAttribute('src');
    say(c ? 'Loading the live picture…' : '');
    live.now();
  };
  function paint() {
    const c = cam();
    pick.value = c ? c.id : '';
    view.hidden = !c;
    if (!c) return;
    img.alt = `${c.name} camera`;
    img.classList.toggle('zoomed', !!mine.zoom);
    if (mine.zoom) img.style.transformOrigin = `${mine.zoom[0]}% ${mine.zoom[1]}%`;
    view.setAttribute('aria-label', mine.zoom ? 'Zoom out' : 'Zoom in');
    view.title = mine.zoom ? 'Zoom out' : 'Zoom in where you tap';
  }
  const save = (next) => {
    mine = next;
    if (next) cams.of[t.id] = next; else delete cams.of[t.id];
    paint();
    changed(!!cam());
    api('/home/tv-camera', { method: 'POST', body: { tv: t.id, camera: next ? next.camera : null, zoom: next ? next.zoom : null } }).catch((err) => toast('Couldn\'t save that', err.message, 'err'));
  };
  pick.addEventListener('change', () => { save(pick.value ? { camera: pick.value, zoom: null } : null); start(); });
  view.addEventListener('click', (e) => {
    const r = view.getBoundingClientRect();
    // Pressed with the keyboard: there's no spot, so the middle
    const at = e.detail ? [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100].map((n) => Math.max(0, Math.min(100, Math.round(n)))) : [50, 50];
    save({ camera: mine.camera, zoom: mine.zoom ? null : at });
  });
  paint();
  return { view, on: () => !!cam(), stop: live.stop, start, row: h('label', { class: 'tv-cam-row' }, h('span', { class: 'lbl', text: 'Camera' }), pick) };
}

/** The big remote for one TV: the camera that looks at it, arrows, Back, Home, volume, its apps, and typing on a Roku. */
function openRemote(first, find, changed, cams) {
  let t = first;
  let sliding = false;
  const note = h('div');
  // One after another, so quick presses arrive in the order they were made
  let line = Promise.resolve();
  const send = (what, value) => {
    line = line.then(() => api('/home/action', { method: 'POST', body: { action: `tv.${what}`, entity: t.id, ...(value === undefined ? {} : { value }) } }))
      .then(() => { msg(note, ''); if (!['key', 'text', 'louder', 'quieter'].includes(what)) soon(); return true; }, (err) => { msg(note, err.message); return false; });
    return line;
  };
  const status = h('p', { class: 'muted ellipsis' });
  const power = h('button', { class: 'btn small icon', type: 'button' }, icon('power'));
  power.addEventListener('click', () => send(tvOn(t) ? 'off' : 'on'));
  const close = h('button', { class: 'btn small', type: 'button', text: 'Close' });
  const key = (k, name, label, cls = '') => h('button', { class: `btn ${cls}`, type: 'button', 'aria-label': label, title: label, 'data-key': k, onclick: () => send('key', k) }, name ? icon(name) : 'OK');
  const pad = t.brand ? h('div', { class: 'tv-pad', role: 'group', 'aria-label': 'Arrows' }, key('up', 'up', 'Up', 'k-up'), key('left', 'back', 'Left', 'k-left'), key('ok', null, 'OK', 'k-ok'), key('right', 'fwd', 'Right', 'k-right'), key('down', 'dn', 'Down', 'k-down')) : null;
  const word = (k, text) => h('button', { class: 'btn', type: 'button', text, 'data-key': k, onclick: () => send('key', k) });
  const words = t.brand ? h('div', { class: 'tv-words' }, word('back', 'Back'), word('home', 'Home'), ['roku', 'androidtv', 'androidtv_remote', 'webostv'].includes(t.brand) ? word('menu', t.brand === 'roku' ? '✱ Options' : 'Menu') : null) : null;
  const buttons = h('div', { class: 'tv-row' });
  const apps = h('div', { class: 'tv-apps' });
  const text = h('input', { class: 'input', type: 'text', maxlength: 100, placeholder: 'Type on the TV', 'aria-label': 'Type on the TV', autocomplete: 'off', autocapitalize: 'off' });
  const typing = t.brand === 'roku' ? h('form', { class: 'tv-type' }, text, h('button', { class: 'btn', type: 'submit', text: 'Send' })) : null;
  if (typing) typing.addEventListener('submit', async (e) => { e.preventDefault(); const v = text.value; if (v && await send('text', v) && text.value === v) text.value = ''; });
  const eye = cams.list.length ? tvCamera(t, cams, (on) => dlg.classList.toggle('with-cam', on)) : null;
  const dlg = h('dialog', { class: 'sheet tv-sheet', 'aria-label': `${t.name} remote` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow', style: 'min-width:0' }, h('h2', { class: 'ellipsis', text: t.name }), status), power, close), note, h('div', { class: 'tv-split' }, eye ? eye.view : null, h('div', { class: 'tv-ctl' }, eye ? eye.row : null, pad, words, buttons, typing, apps)));
  if (eye) dlg.classList.toggle('with-cam', eye.on());
  function paint() {
    const on = tvOn(t);
    status.textContent = tvState(t);
    const can = on ? t.can.off : t.can.on && t.state !== 'unavailable';
    power.hidden = !can;
    power.setAttribute('aria-label', on ? 'Turn off' : 'Turn on');
    power.title = on ? 'Turn off' : 'Turn on';
    power.classList.toggle('on', on);
    if (!sliding) refill(buttons, [t.state, t.percent, t.muted], on ? tvButtons(t, send, (x) => { sliding = x; }) : null);
    refill(apps, [t.apps, t.source], t.apps.length && on ? [h('p', { class: 'lbl', text: 'Apps & inputs' }), h('div', { class: 'tv-appgrid' }, t.apps.map((a) => h('button', { class: `part${a === t.source ? ' on' : ''}`, type: 'button', 'aria-pressed': String(a === t.source), text: a, onclick: () => send('app', a) })))] : null);
  }
  const look = () => find(t.id).then((x) => { if (x && dlg.open) { t = x; paint(); } }).catch(() => {});
  const soon = () => { look(); setTimeout(look, 1500); };
  dlg.addEventListener('keydown', (e) => {
    const k = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
    if (!k || !t.brand || e.target.matches('input, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    send('key', k);
  });
  const timer = setInterval(() => { if (!document.hidden) look(); }, 5000);
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { clearInterval(timer); if (eye) eye.stop(); takeAway(dlg); changed(); });
  document.body.append(dlg);
  paint();
  dlg.showModal();
  close.focus();
  if (eye) eye.start();
}

/* The color of a light. Colors are a hue (0 to 360) and how strong it is (0 to 100), whites are in kelvin. */
const hueCss = ([hue, strong]) => `hsl(${Math.round(hue)} 100% ${Math.round(100 - strong / 2)}%)`;
const LIGHT_COLORS = [['Red', 0, 100], ['Orange', 28, 100], ['Yellow', 52, 95], ['Green', 120, 100], ['Teal', 174, 90], ['Blue', 230, 100], ['Purple', 275, 90], ['Pink', 325, 75]];
const LIGHT_WHITES = [['Candle', 2200, '#ffb469'], ['Warm white', 2700, '#ffd2a1'], ['Neutral white', 4000, '#fff1e2'], ['Daylight', 5500, '#eaf0ff']];
/** What the round button on a light's tile looks like: its color now, or what it could be when it's off */
const lightDot = (l) => (l.rgb ? `rgb(${l.rgb.map((n) => Math.round(n)).join(' ')})` : null);
/** A light on its own, with its brightness, colors and whites. `find(id)` asks how it is now. */
function openLight(l, find, changed) {
  const note = h('div');
  const status = h('p', { class: 'muted ellipsis' });
  const dot = h('span', { class: 'lt-now', 'aria-hidden': 'true' });
  let line = Promise.resolve(); // one at a time, in order
  let waiting = 0;
  let sliding = false;
  let sentAt = 0;
  // `now` is what it will be. It shows right away, and Home Assistant's own answer takes over a few seconds later.
  const send = (action, value, now) => {
    waiting += 1;
    sentAt = Date.now();
    l = { ...l, ...now };
    paint();
    line = line.then(() => api('/home/action', { method: 'POST', body: { action, entity: l.id, ...(value === undefined ? {} : { value }) } }))
      .then(() => msg(note, ''), (err) => { msg(note, err.message); sentAt = 0; })
      .then(() => { waiting -= 1; sentAt = sentAt && Date.now(); if (!waiting) setTimeout(look, sentAt ? 4200 : 0); });
  };
  const lit = (more) => ({ on: true, percent: l.percent || 100, ...more });
  const setColor = (hs) => send('light.color', hs, lit({ hs, kelvin: null, rgb: null }));
  const setWhite = (k) => send('light.white', k, lit({ hs: null, kelvin: k, rgb: null }));
  const slider = (label, cls, min, max, step, words, done) => {
    const r = h('input', { type: 'range', class: `ha-dim ${cls}`, min, max, step, 'aria-label': label });
    r.show = (v) => { if (document.activeElement !== r || !sliding) r.value = String(v); r.setAttribute('aria-valuetext', words(Number(r.value))); r.style.setProperty('--pct', `${r.value}%`); };
    r.addEventListener('input', () => { sliding = true; r.setAttribute('aria-valuetext', words(Number(r.value))); r.style.setProperty('--pct', `${r.value}%`); tint(); });
    r.addEventListener('change', () => { sliding = false; done(Number(r.value)); });
    return r;
  };
  const kelvins = l.whites || { min: 2000, max: 6500 };
  const dim = slider('Brightness', '', 1, 100, 1, (v) => `${v}%`, (v) => send('light.dim', v, { on: true, percent: v }));
  const hue = slider('Color', 'lt-hue', 0, 360, 1, (v) => nameHue(v), (v) => setColor([v, Number(strong.value)]));
  const strong = slider('How strong the color is', 'lt-strong', 0, 100, 1, (v) => `${v}%`, (v) => setColor([Number(hue.value), v]));
  const white = slider('Warm to cool white', 'lt-white', kelvins.min, kelvins.max, 50, (v) => `${v} K`, setWhite);
  const tint = () => strong.style.setProperty('--full', hueCss([Number(hue.value), 100]));
  const nameHue = (v) => LIGHT_COLORS.map(([name, x]) => [name, Math.min(Math.abs(x - v), 360 - Math.abs(x - v))]).sort((a, b) => a[1] - b[1])[0][0];
  const pick = (name, css, go, on) => { const b = h('button', { class: 'lt-pick', type: 'button', 'aria-label': name, title: name, style: `--c:${css}`, onclick: go }); b.on = on; return b; };
  const picks = [
    ...(l.whites ? LIGHT_WHITES.filter(([, k]) => k >= l.whites.min && k <= l.whites.max).map(([name, k, css]) => pick(name, css, () => setWhite(k), () => l.kelvin !== null && Math.abs(l.kelvin - k) < 60)) : []),
    ...(l.color ? LIGHT_COLORS.map(([name, x, y]) => pick(name, hueCss([x, y]), () => setColor([x, y]), () => !!l.hs && Math.abs(l.hs[0] - x) < 4 && Math.abs(l.hs[1] - y) < 4)) : []),
  ];
  const field = (label, ...kids) => h('div', { class: 'lt-field' }, h('p', { class: 'lbl', text: label }), kids);
  const power = h('button', { class: 'btn small icon', type: 'button', onclick: () => send('light.toggle', undefined, { on: !l.on, rgb: null, ...(l.on ? {} : { percent: l.percent || null }) }) }, icon('power'));
  const close = h('button', { class: 'btn small', type: 'button', text: 'Close' });
  const dlg = h('dialog', { class: 'sheet lt-sheet', 'aria-label': `${l.name} color` },
    h('div', { class: 'sheet-head' }, dot, h('div', { class: 'grow', style: 'min-width:0' }, h('h2', { class: 'ellipsis', text: l.name }), status), power, close), note,
    field('Brightness', dim), h('div', { class: 'lt-picks', role: 'group', 'aria-label': 'Colors' }, picks),
    l.color ? field('Color', hue, strong) : null, l.whites ? field('White, warm to cool', white) : null);
  function paint() {
    const what = !l.on ? 'Off' : ['On', l.percent !== null ? `${l.percent}%` : null, l.kelvin !== null ? `${l.kelvin} K` : l.hs && l.hs[1] > 8 ? nameHue(l.hs[0]) : null].filter(Boolean).join(' · ');
    status.textContent = what;
    power.classList.toggle('on', l.on);
    power.setAttribute('aria-label', l.on ? 'Turn off' : 'Turn on');
    power.title = l.on ? 'Turn off' : 'Turn on';
    dot.style.background = !l.on ? '' : l.hs ? hueCss(l.hs) : lightDot(l) || (l.kelvin !== null ? LIGHT_WHITES.reduce((a, b) => (Math.abs(b[1] - l.kelvin) < Math.abs(a[1] - l.kelvin) ? b : a))[2] : '');
    for (const b of picks) b.setAttribute('aria-pressed', String(l.on && b.on()));
    if (sliding) return;
    dim.show(l.on ? l.percent || 100 : 1);
    if (!l.on) dim.style.setProperty('--pct', '0%');
    if (l.hs || !hue.shown) { const [x, y] = l.hs || [28, 100]; hue.show(x); strong.show(y); hue.shown = true; }
    if (l.kelvin !== null || !white.shown) { white.show(l.kelvin ?? Math.max(kelvins.min, 2700)); white.shown = true; }
    tint();
  }
  function look() {
    if (!dlg.open || waiting || Date.now() - sentAt < 4000) return;
    find(l.id).then((x) => { if (x && dlg.open && !waiting && Date.now() - sentAt >= 4000) { l = x; paint(); } }).catch(() => {});
  }
  const timer = setInterval(() => { if (!document.hidden) look(); }, 5000);
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { clearInterval(timer); takeAway(dlg); line.then(changed); });
  document.body.append(dlg);
  paint();
  dlg.showModal();
  close.focus();
}

/* Home Assistant, laid out like twaynick-dashboard: Security, scenes | Lights & fans, plugs, blinds | Climate, temperatures, vacuums +
   recent activity, TVs and cameras underneath, and status chips (doors, alarms, batteries) plus "Open HA" in the card's header. */
async function paintHome(body) {
  let dimming = false;
  let pendingTemp = null; // { id, value } while + / − are being pressed
  let tempTimer = null;
  // What was just sent to a thermostat, shown until Home Assistant reports it (cloud thermostats take a few
  // seconds), so the card doesn't jump back to the old set point in the meantime. Key: `${entity}:temp|mode`.
  const held = new Map();
  const heldValue = (key, actual) => {
    const x = held.get(key);
    if (!x) return actual;
    if (x.value === actual || Date.now() > x.until) { held.delete(key); return actual; }
    return x.value;
  };
  const head = body.closest('.card') && body.closest('.card').querySelector('.card-head');
  const chips = h('span', { class: 'ha-chipset', 'data-part': 'chips' });
  const openHa = h('span', { class: 'ha-links' });
  if (head) head.append(h('div', { class: 'ha-chips' }, chips, openHa));
  // Lights and plugs glow when they change, for a few seconds after a press here; not when someone else turns one on
  let pressedAt = 0;
  let litWas = new Map();
  const showLit = () => {
    const lit = new Map();
    for (const el of body.querySelectorAll('.ha-tile[data-light]')) {
      const [id, on] = [el.dataset.light, el.classList.contains('on')];
      lit.set(id, on);
      if (Date.now() - pressedAt < 8000 && litWas.has(id) && litWas.get(id) !== on) glow(el, el.querySelector('.ha-switch'), on);
    }
    litWas = lit;
  };
  const doAct = async (payload, el, onFail) => {
    pressedAt = Date.now();
    if (el) el.disabled = true;
    try { await api('/home/action', { method: 'POST', body: payload }); } catch (err) { if (onFail) onFail(); toast('That didn\'t work', err.message, 'err'); }
    if (el) el.disabled = false;
    load();
  };
  const safetyChips = (list) => {
    const alarms = list.filter((x) => x.alert);
    const calm = list.filter((x) => !x.alert);
    return [...alarms.map((x) => chip(`${x.name} ALERT`, 'bad')),
      ...(calm.length <= 2 ? calm.map((x) => chip(`${x.name} OK`, 'ok')) : [chip(`${calm.length} ${alarms.length ? 'others' : 'detectors'} OK`, 'ok')])];
  };
  const chip = (text, kind) => h('span', { class: `ha-chip ${kind}` }, h('span', { class: `dot${kind === 'ok' ? '' : kind === 'warn' ? ' warn' : ' down'}` }), text);
  const sub = (text, color) => h('small', { style: color ? `color:${color}` : null, text });
  // A light or fan: name, state and a switch; a slider underneath when it dims
  function toggleTile(l) {
    const t = h('button', { class: `ha-toggle${l.on ? ' on' : ''}`, type: 'button', 'aria-pressed': l.on ? 'true' : 'false' },
      h('span', { class: 'ha-tt' }, h('b', { class: 'ellipsis', text: l.name }), h('small', { text: l.on ? (l.percent != null ? `On · ${l.percent}%` : 'On') : 'Off' })),
      h('span', { class: 'ha-switch', 'aria-hidden': 'true' }, h('span')));
    t.addEventListener('click', () => doAct({ action: l.action || (l.fan ? 'fan.toggle' : 'light.toggle'), entity: l.id }, t));
    if (!l.dimmable) return h('div', { class: `ha-tile${l.on ? ' on' : ''}`, 'data-light': l.id }, t);
    const start = l.on ? l.percent || 100 : 0;
    const r = h('input', { type: 'range', class: 'ha-dim', min: '1', max: '100', step: '1', value: String(start || 1), 'aria-label': `${l.name} brightness` });
    r.style.setProperty('--pct', `${start}%`);
    r.addEventListener('input', () => { dimming = true; t.querySelector('small').textContent = `On · ${r.value}%`; r.style.setProperty('--pct', `${r.value}%`); });
    r.addEventListener('change', () => { dimming = false; doAct({ action: 'light.dim', entity: l.id, value: Number(r.value) }, r); });
    if (!l.color && !l.whites) return h('div', { class: `ha-tile${l.on ? ' on' : ''}`, 'data-light': l.id }, t, r);
    // Lights with colors have a round button in their color, which opens the rest
    const dot = h('button', { class: `ha-dot${l.color ? ' color' : ''}`, type: 'button', 'aria-label': `${l.color ? 'Color' : 'White'} of ${l.name}`, title: l.color ? 'Color' : 'Warm or cool white', onclick: () => openLight(l, (id) => api('/home').then((d) => (d.lights || []).find((x) => x.id === id)), load) }, h('span', { style: lightDot(l) ? `background:${lightDot(l)}` : null }));
    return h('div', { class: `ha-tile${l.on ? ' on' : ''}`, 'data-light': l.id }, t, h('div', { class: 'ha-dimrow' }, r, dot));
  }
  /* Scenes and scripts: one press each. One that could unlock or open something asks first, and a script that's running can be stopped. */
  function presetButton(x, kind) {
    const go = async () => {
      const stop = kind === 'script' && x.on;
      try { await api('/home/action', { method: 'POST', body: { action: stop ? 'script.stop' : `${kind}.run`, entity: x.id } }); toast(stop ? 'Script stopped' : kind === 'scene' ? 'Scene is on' : 'Script started', x.name); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
      load();
      setTimeout(load, 2500);
    };
    const cls = `part${x.on ? ' on' : ''}`;
    if (x.on) return h('button', { class: cls, type: 'button', title: 'Running. Press to stop it.', text: `${x.name} · Stop`, onclick: go });
    if (x.ask) return twoStep(x.name, `${x.name}?`, go, cls);
    return h('button', { class: cls, type: 'button', text: x.name, onclick: async (e) => { const b = e.currentTarget; b.disabled = true; await go(); b.disabled = false; } });
  }
  function vacuumBox(v) {
    const says = { cleaning: ['Cleaning', 'var(--cyan)'], docked: ['On its dock', 'var(--muted)'], idle: ['Stopped', 'var(--muted)'], paused: ['Paused', 'var(--amber)'], returning: ['Going back to its dock', 'var(--cyan)'], error: ['Needs help', 'var(--red)'] }[v.state] || [v.state.replace(/_/g, ' '), 'var(--muted)'];
    const press = (what, text) => { const b = h('button', { class: 'btn small', type: 'button', text, 'aria-label': `${text}: ${v.name}` }); b.addEventListener('click', () => { doAct({ action: `vacuum.${what}`, entity: v.id }, b); setTimeout(load, 2500); }); return b; };
    const busyNow = v.state === 'cleaning';
    const buttons = [!busyNow && v.can.start ? press('start', v.state === 'paused' ? 'Resume' : 'Clean') : null,
      busyNow && v.can.pause ? press('pause', 'Pause') : null, (busyNow || v.state === 'returning') && v.can.stop && !(busyNow && v.can.pause) ? press('stop', 'Stop') : null,
      v.can.dock && !['docked', 'returning'].includes(v.state) ? press('dock', 'Dock') : null, v.can.find ? press('find', 'Find it') : null].filter(Boolean);
    const speed = v.speeds.length > 1 ? h('select', { class: 'input select ha-speed', 'aria-label': `${v.name}: suction`, onchange: (e) => { e.target.blur(); doAct({ action: 'vacuum.speed', entity: v.id, value: e.target.value }, e.target); } },
      v.speeds.includes(v.speed) ? null : h('option', { value: '', disabled: true, selected: true, text: 'Suction' }), v.speeds.map((x) => h('option', { value: x, selected: x === v.speed, text: `${x.charAt(0).toUpperCase()}${x.slice(1).replace(/_/g, ' ')}` }))) : null;
    return h('div', { class: 'ha-box ha-vacuum', 'data-id': v.id }, h('div', { class: 'ha-line' }, h('span', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'ellipsis', style: 'display:block', text: v.name }), sub(`${says[0]}${v.battery !== null ? ` · ${v.battery}%` : ''}`, says[1])), speed),
      buttons.length ? h('div', { class: 'ha-split' }, buttons) : null);
  }
  // Plugs and switches are the same tile without the dimmer
  const plugTile = (x) => toggleTile({ ...x, action: 'switch.toggle' });
  function blindBox(c) {
    const press = (what, text, off) => {
      const go = () => doAct({ action: `blind.${what}`, entity: c.id });
      const b = c.ask && what !== 'stop' ? twoStep(text, `${text}?`, go) : h('button', { class: 'btn small', type: 'button', text, onclick: go });
      b.setAttribute('aria-label', `${text} ${c.name}`);
      b.disabled = off;
      return b;
    };
    const moving = c.state === 'opening' || c.state === 'closing';
    const words = `${c.state.charAt(0).toUpperCase()}${c.state.slice(1).replace(/_/g, ' ')}${c.state !== 'closed' && c.percent !== null && c.percent > 0 && c.percent < 100 ? ` · ${c.percent}%` : ''}`;
    let r = null;
    if (c.slides) {
      r = h('input', { type: 'range', class: 'ha-dim', min: '0', max: '100', step: '1', value: String(c.percent), 'aria-label': `${c.name}: how far open` });
      r.style.setProperty('--pct', `${c.percent}%`);
      r.addEventListener('input', () => { dimming = true; r.style.setProperty('--pct', `${r.value}%`); });
      r.addEventListener('change', () => { dimming = false; doAct({ action: 'blind.position', entity: c.id, value: Number(r.value) }, r); });
    }
    return h('div', { class: 'ha-box ha-blind' }, h('span', null, h('b', { class: 'ellipsis', style: 'display:block', text: c.name }), sub(words, moving ? 'var(--amber)' : 'var(--muted)')), r,
      h('div', { class: 'ha-split' }, c.opens ? press('open', 'Open', c.state === 'open' && (c.percent === null || c.percent === 100)) : null, c.stops ? press('stop', 'Stop', false) : null, c.closes ? press('close', 'Close', c.state === 'closed') : null));
  }
  /* TVs and speakers. After a press the card looks again a moment later, because a TV takes a second to say what it's doing. */
  let tvCams = { list: [], of: {}, shown: () => null };
  const findTv = (id) => api('/home').then((d) => (d.tvs || []).find((x) => x.id === id));
  function tvTile(t) {
    const on = tvOn(t);
    const send = async (what, value) => {
      try { await api('/home/action', { method: 'POST', body: { action: `tv.${what}`, entity: t.id, ...(value === undefined ? {} : { value }) } }); } catch (err) { return toast('That didn\'t work', err.message, 'err'); }
      if (what === 'louder' || what === 'quieter') return undefined;
      load();
      setTimeout(load, 1500);
      return setTimeout(load, 5000);
    };
    const power = (on ? t.can.off : t.can.on) && t.state !== 'unavailable' ? h('button', { class: `btn small icon tv-power${on ? ' on' : ''}`, type: 'button', 'aria-label': `Turn ${on ? 'off' : 'on'} ${t.name}`, title: on ? 'Turn off' : 'Turn on', onclick: () => send(on ? 'off' : 'on') }, icon('power')) : null;
    const face = h('span', { class: 'tv-face' }, icon(t.kind === 'speaker' ? 'music' : 'tv'));
    if (on && t.image) { const img = h('img', { src: t.image, alt: '' }); img.addEventListener('error', () => img.remove()); face.append(img); }
    const remote = t.state !== 'unavailable' && (t.brand || (on && t.apps.length)) ? h('button', { class: 'btn small tbtn', type: 'button', 'aria-label': `Remote for ${t.name}`, onclick: () => { stopCameras(); openRemote(t, findTv, load, tvCams); } }, icon('remote'), h('span', { text: t.brand ? 'Remote' : 'Inputs' })) : null;
    // A speaker with nothing playing only needs its volume, so it fits on one line
    if (t.kind === 'speaker' && t.state === 'idle' && !remote) {
      return h('div', { class: 'ha-tile ha-tv quiet', 'data-id': t.id }, h('div', { class: 'ha-line' }, face, h('span', { class: 'ha-tt grow' }, h('b', { class: 'ellipsis', text: t.name }), h('small', { text: tvState(t) })), tvButtons({ ...t, can: { ...t.can, mute: false } }, send, (x) => { dimming = x; }), power));
    }
    return h('div', { class: `ha-tile ha-tv${on ? ' on' : ''}`, 'data-id': t.id },
      h('div', { class: 'ha-line' }, face, h('span', { class: 'ha-tt grow' }, h('b', { class: 'ellipsis', text: t.name }), h('small', { class: 'ellipsis', text: tvState(t) })), on ? null : remote, power),
      on ? h('div', { class: 'tv-row' }, tvButtons(t, send, (x) => { dimming = x; }), remote) : null);
  }
  function row(title, state, color, btn) {
    return h('div', { class: 'ha-row' }, h('span', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'ellipsis', style: 'display:block', text: title }), sub(state, color)), btn);
  }
  function thermostat(c) {
    const target = pendingTemp && pendingTemp.id === c.id ? pendingTemp.value : heldValue(`${c.id}:temp`, c.target);
    const mode = heldValue(`${c.id}:mode`, c.mode);
    const shown = h('span', { class: 'ha-temp', text: target != null ? `${Math.round(target)}°` : '–' });
    const nudge = (dir) => () => {
      const base = pendingTemp && pendingTemp.id === c.id ? pendingTemp.value : heldValue(`${c.id}:temp`, c.target);
      if (base == null) return;
      pendingTemp = { id: c.id, value: Math.max(c.min, Math.min(c.max, base + dir * c.step)) };
      shown.textContent = `${Math.round(pendingTemp.value)}°`;
      clearTimeout(tempTimer);
      tempTimer = setTimeout(() => {
        const v = pendingTemp.value;
        held.set(`${c.id}:temp`, { value: v, until: Date.now() + 45000 });
        pendingTemp = null;
        doAct({ action: 'climate.temp', entity: c.id, value: v }, null, () => held.delete(`${c.id}:temp`));
      }, 900);
    };
    const minus = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Cooler', text: '−', onclick: nudge(-1) });
    const plus = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Warmer', text: '+', onclick: nudge(1) });
    const doing = c.action === 'heating' ? 'Heating' : c.action === 'cooling' ? 'Cooling' : mode === 'off' ? 'Off' : 'Idle';
    const color = c.action === 'heating' ? 'var(--amber)' : c.action === 'cooling' ? 'var(--cyan)' : 'var(--muted)';
    const modes = c.modes.map((m) => {
      const b = h('button', { class: `btn small${mode === m ? ' on' : ''}`, type: 'button', 'aria-pressed': String(mode === m), text: m.replace(/_/g, ' ') });
      b.addEventListener('click', () => {
        held.set(`${c.id}:mode`, { value: m, until: Date.now() + 45000 });
        b.parentNode.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        doAct({ action: 'climate.mode', entity: c.id, value: m }, b, () => held.delete(`${c.id}:mode`));
      });
      return b;
    });
    return h('div', { class: 'ha-box' },
      h('div', { class: 'ha-line' }, h('span', { class: 'grow' }, h('b', { text: c.name }), sub(`${doing}${c.current != null ? ` · inside ${Math.round(c.current)}°` : ''}`, color)),
        h('span', { class: 'ha-line' }, minus, shown, plus)),
      modes.length ? h('div', { class: 'ha-split' }, modes) : null);
  }
  /* The alarm. It shows what Home Assistant reports, never what was just pressed: after a press it says it's waiting
     until the panel really changes. The box is kept across redraws, so it can follow a countdown on its own. */
  const alarmHost = h('div', { class: 'ha-alarms' });
  const alarmWait = new Map(); // id -> { from, until } after a press
  const ALARM = { disarmed: ['Disarmed', 'var(--muted)'], armed_home: ['Armed · home', 'var(--green)'], armed_away: ['Armed · away', 'var(--green)'], armed_night: ['Armed · night', 'var(--green)'],
    armed_vacation: ['Armed · vacation', 'var(--green)'], armed_custom_bypass: ['Armed · some sensors skipped', 'var(--green)'], arming: ['Arming…', 'var(--amber)'],
    pending: ['Entry delay · disarm now', 'var(--red)'], disarming: ['Disarming…', 'var(--amber)'], triggered: ['ALARM GOING OFF', 'var(--red)'] };
  let alarmFast = false; // something is counting down or on its way: look every couple of seconds
  function alarmBox(a, wait) {
    const known = ALARM[a.state];
    const label = known ? known[0] : a.state === 'unavailable' || a.state === 'unknown' ? 'Home Assistant can\'t reach it' : a.state.replace(/_/g, ' ');
    const send = async (action, code) => {
      await api('/home/action', { method: 'POST', body: { action, entity: a.id, ...(code ? { code } : {}) } });
      alarmWait.set(a.id, { from: a.state, until: Date.now() + 25000 });
      loadAlarms();
    };
    const button = (text, action, ask, needs, danger) => {
      const sheet = (why) => askAlarmCode({ title: `${text}: ${a.name}`, yes: text, danger, why, format: a.code, send: (code) => send(action, code) });
      if (needs) return h('button', { class: `btn small${danger ? ' danger' : ''}`, type: 'button', text, onclick: () => sheet() });
      return twoStep(text, ask, async () => {
        try { await send(action); } catch (err) { if (err.data && err.data.needsCode) sheet(err.message); else toast('That didn\'t work', err.message, 'err'); }
      }, `btn small${danger ? ' danger' : ''}`);
    };
    const alert = a.state === 'triggered' || a.state === 'pending';
    const buttons = a.state === 'disarmed' ? [a.home ? button('Arm home', 'alarm.arm_home', 'Arm home?', a.codeToArm) : null, a.away ? button('Arm away', 'alarm.arm_away', 'Arm away?', a.codeToArm) : null]
      : known && a.state !== 'disarming' ? [button('Disarm', 'alarm.disarm', 'Disarm it?', !!a.code, alert)] : [];
    return h('div', { class: `ha-box ha-alarm${alert ? ' alert' : ''}`, 'data-state': a.state },
      h('span', { role: alert ? 'alert' : null }, h('b', { class: 'ellipsis', style: 'display:block', text: a.name }), sub(label, known ? known[1] : 'var(--amber)')),
      wait === 'waiting' ? h('small', { class: 'meta', text: 'Sent. Waiting for the panel…' }) : wait === 'nothing' ? h('small', { style: 'color:var(--amber)', text: 'The panel hasn\'t changed. If it needs a code, check it and try again.' }) : null,
      buttons.some(Boolean) ? h('div', { class: 'ha-split' }, buttons) : null);
  }
  function paintAlarms(list) {
    const rows = list.map((a) => {
      const w = alarmWait.get(a.id);
      if (w && (w.from !== a.state || Date.now() > w.until + 20000)) alarmWait.delete(a.id);
      return [a, !alarmWait.has(a.id) ? null : Date.now() < w.until ? 'waiting' : 'nothing'];
    });
    alarmFast = rows.some(([a, w]) => w || ['arming', 'pending', 'disarming', 'triggered'].includes(a.state));
    refill(alarmHost, rows, rows.map(([a, w]) => alarmBox(a, w)));
  }
  function loadAlarms() { api('/home').then((d) => { if (d.alarms) paintAlarms(d.alarms); }).catch(() => {}); }
  /* Alexa: commands to press, or one to type, sent to an Echo as if somebody had said it there. The box is kept across
     redraws, so what's being typed stays. */
  let echos = [];
  let alexa = { commands: [], echo: null };
  const say = async (text, echo, btn) => {
    const to = echos.find((x) => x.id === echo) || echos.find((x) => x.id === alexa.echo) || echos[0];
    if (btn) btn.disabled = true;
    try {
      await api('/home/action', { method: 'POST', body: { action: 'echo.say', entity: to.id, value: text } });
      toast(`Sent to ${to.name}`, `“${text}”`);
      setTimeout(load, 3000);
      return true;
    } catch (err) { toast('That didn\'t work', err.message, 'err'); return false; } finally { if (btn) btn.disabled = false; }
  };
  const alexaPick = h('div');
  const alexaBtns = h('div', { class: 'tv-appgrid alexa-btns' });
  const alexaRoutines = h('div', { class: 'ha-routines' });
  const alexaText = h('input', { class: 'input', type: 'text', maxlength: 200, placeholder: 'Ask Alexa anything', 'aria-label': 'Ask Alexa anything', autocomplete: 'off', enterkeyhint: 'send' });
  const alexaGo = h('button', { class: 'btn', type: 'submit', text: 'Send' });
  const alexaForm = h('form', { class: 'tv-type' }, alexaText, alexaGo);
  alexaForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = alexaText.value.trim();
    if (!text || alexaGo.disabled) return;
    if (await say(text, null, alexaGo)) { alexaText.value = ''; alexaText.blur(); }
  });
  const alexaHost = h('div', { class: 'ha-box ha-alexa' }, alexaPick, alexaBtns, alexaForm, alexaRoutines);
  const alexaEdit = h('button', { class: 'btn small', type: 'button', 'aria-label': 'Edit Alexa commands', text: 'Edit', onclick: () => editAlexa(echos, alexa.commands, load) });
  function paintAlexa(d) {
    echos = d.echos;
    alexa = d.alexa;
    refill(alexaRoutines, d.routines, d.routines.length ? [h('p', { class: 'lbl', text: 'Routines' }), h('div', { class: 'tv-appgrid' }, d.routines.map((r) => h('button', { class: 'part', type: 'button', text: r.name, onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { await api('/home/action', { method: 'POST', body: { action: 'routine.run', entity: r.id } }); toast('Routine started', r.name); setTimeout(load, 3000); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
      b.disabled = false;
    } })))] : null);
    for (const x of [alexaPick, alexaBtns, alexaForm]) x.hidden = !echos.length;
    if (!echos.length) return;
    const now = echos.some((x) => x.id === alexa.echo) ? alexa.echo : echos[0].id;
    refill(alexaPick, [echos, now], echos.length > 1 ? h('select', { class: 'input select', 'aria-label': 'Which Echo', onchange: (e) => {
      alexa.echo = e.target.value;
      e.target.blur();
      api('/home/alexa', { method: 'POST', body: { echo: alexa.echo } }).catch((err) => toast('That wasn\'t saved', err.message, 'err'));
    } }, echos.map((x) => h('option', { value: x.id, selected: x.id === now, text: x.name }))) : h('b', { text: echos[0].name }));
    refill(alexaBtns, alexa.commands, alexa.commands.map((c) => h('button', { class: 'part', type: 'button', text: c.say, onclick: (e) => say(c.say, c.echo, e.currentTarget) })));
  }
  const activity = h('div', { class: 'ha-activity' }, h('span', { class: 'meta', text: '…' }));
  let actAt = 0;
  function loadActivity() {
    if (Date.now() - actAt < 30000 && activity.dataset.done) return;
    actAt = Date.now();
    api('/home/activity').then((d) => {
      activity.dataset.done = '1';
      seen = (d && d.items) || [];
      paintActivity();
    }).catch(() => {});
  }
  // The newest three, and the rest when somebody asks for them
  let seen = [];
  let allSeen = false;
  function paintActivity() {
    const items = allSeen ? seen : seen.slice(0, 3);
    clear(activity, items.length ? items.map((x) => h('div', { class: 'ha-line' }, h('span', { class: 'grow ellipsis', text: x.text }), h('span', { class: 'meta', text: ago(x.at) })))
      : h('span', { class: 'meta', text: 'Quiet in the last 24 hours.' }),
      seen.length > 3 ? h('button', { class: 'ha-morebtn', type: 'button', 'aria-expanded': String(allSeen), text: allSeen ? 'Show less' : `Show ${seen.length - 3} more`, onclick: () => { grow(activity, () => { allSeen = !allSeen; paintActivity(); }); activity.querySelector('.ha-morebtn').focus({ preventScroll: true }); } }) : null);
  }
  /* Cameras, like twaynick-dashboard: each tile is made once and kept across redraws, and a new snapshot is
     loaded off-screen and swapped in, so nothing flickers. Tapping one opens a big view that updates every second. */
  const camTiles = new Map();
  const camsOff = () => { const x = body.closest('.card'); return !!x && (x.dataset.off || '').split(' ').includes('cameras'); };
  let camOpen = false;
  function cameraTile(cam) {
    const had = camTiles.get(cam.id);
    if (had) { had.cam = cam; return had.el; }
    const img = h('img', { alt: `${cam.name} camera` });
    const el = h('button', { class: 'ha-cam', type: 'button', 'aria-label': `Open the ${cam.name} camera` },
      h('span', { class: 'ha-cam-img' }, img, h('span', { class: 'ha-cam-tag', text: cam.name })), h('span', { class: 'ha-cam-name', text: cam.name }));
    const tile = { el, img, cam };
    el.addEventListener('click', () => openCamera(tile.cam));
    camTiles.set(cam.id, tile);
    freshen(tile);
    return el;
  }
  function refreshCameras() {
    if (camOpen || document.querySelector('dialog.tv-sheet[open]') || !body.isConnected || camsOff()) return;
    const r = body.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return; // scrolled away
    for (const t of camTiles.values()) freshen(t);
  }
  /** One at a time for each camera: on a slow connection they'd pile up and hold up everything else. */
  function freshen(t) {
    if (!t.cancel) t.cancel = fetchPicture(snap(t.cam, 'small'), (got) => { t.cancel = null; if (got) t.img = swapPicture(t.img, got); });
  }
  /** Makes room for a camera that's opened big, or with a remote. */
  function stopCameras() {
    for (const t of camTiles.values()) if (t.cancel) { t.cancel(); t.cancel = null; }
  }
  function openCamera(cam) {
    stopCameras();
    // The card's picture first, until the live one is in
    const first = (c) => { const x = camTiles.get(c.id); return (x && copyPicture(x.img)) || null; };
    let big = h('img', { alt: `${cam.name} camera`, src: first(cam) });
    const stamp = h('span', { class: 'lbl', role: 'status', text: 'Loading…' });
    const close = h('button', { class: 'btn small', type: 'button', text: 'Close' });
    const others = [...camTiles.values()].map((t) => t.cam);
    const pick = others.length > 1 ? h('div', { class: 'seg small' }, others.map((x) => h('button', { type: 'button', 'aria-pressed': String(x.id === cam.id), 'data-id': x.id, text: x.name }))) : null;
    const dlg = h('dialog', { class: 'sheet cam-sheet', 'aria-label': `${cam.name} camera` },
      h('div', { class: 'cam-head' }, h('h2', { class: 'grow ellipsis', text: cam.name }), stamp, close),
      h('div', { class: 'cam-big' }, big), pick);
    let cur = cam;
    const live = liveCamera(() => cur, (got) => { big = swapPicture(big, got); }, (ok, failed) => { if (ok) stamp.textContent = 'Live · every second'; else if (failed > 2) stamp.textContent = 'Can\'t reach the camera right now'; });
    if (pick) pick.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-id]');
      if (!b) return;
      cur = others.find((x) => x.id === b.dataset.id) || cur;
      pick.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      dlg.querySelector('h2').textContent = cur.name;
      big.alt = `${cur.name} camera`;
      const had = first(cur);
      if (had) big.src = had; else big.removeAttribute('src');
      stamp.textContent = 'Loading…';
      live.now();
    });
    close.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // a click on the dark backdrop
    dlg.addEventListener('close', () => { live.stop(); camOpen = false; takeAway(dlg); });
    document.body.append(dlg);
    camOpen = true;
    dlg.showModal();
    close.focus();
    live.now();
  }
  // What the card was last drawn from. It's empty after a press, so the card is drawn again whatever the answer is.
  let drawn = '';
  function load(polled) {
    if (polled !== true) drawn = '';
    // Don't redraw under a finger or an armed "Unlock?", but the alarm is always kept up to date
    if (dimming || pendingTemp != null || body.querySelector('button.warn') || ((alexaHost.contains(document.activeElement) || (body.contains(document.activeElement) && document.activeElement.matches('.ha-speed'))) && document.activeElement.matches('input, select'))) return loadAlarms();
    api('/home').then((d) => {
      if (d.error) { drawn = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
      const open = d.links ? pickUrl(d.links.local, d.links.remote) : null;
      paintAlarms(d.alarms);
      loadActivity();
      // Nothing new since last time: leave the page alone. (A thermostat that's still catching up is always drawn.)
      const key = JSON.stringify([d, homeOrder(), homeChoice().off]);
      if (key === drawn && !held.size) return undefined;
      drawn = key;
      clear(chips,
        d.alarms.filter((a) => a.state === 'triggered').map((a) => chip(`${a.name} GOING OFF`, 'bad')),
        d.doors.length ? chip(d.doorsOpen ? `${plural(d.doorsOpen, 'door')} open` : 'Doors closed', d.doorsOpen ? 'warn' : 'ok') : null,
        // Like twaynick-dashboard: one chip for the house's health; alarms first, then sensors reporting trouble
        d.safety.length || d.watched ? chip(d.alerts ? plural(d.alerts, 'alarm') : d.issueCount ? plural(d.issueCount, 'issue') : 'All systems normal', d.alerts || d.issueCount ? 'bad' : 'ok') : null,
        chip(d.lowBatteries.length ? `${d.lowBatteries.length} low batter${d.lowBatteries.length === 1 ? 'y' : 'ies'}` : 'Batteries fine', d.lowBatteries.length ? 'warn' : 'ok'),
        // Smoke, CO, gas and leak sensors sit with the other chips: each by name when there are a few, or one
        // chip for all of them, and any that's going off always by name
        safetyChips(d.safety));
      clear(openHa, h('button', { class: 'btn small', type: 'button', title: 'Choose what shows, and in what order', text: 'Customize', onclick: pickHomeDevices }), open ? h('a', { class: 'btn small', href: open, target: '_blank', rel: 'noopener', text: 'Open HA ↗' }) : null);
      const allOff = h('button', { class: 'btn small', type: 'button', text: 'All lights off' });
      allOff.addEventListener('click', () => doAct({ action: 'lights.off' }, allOff));
      paintAlexa(d);
      tvCams = { list: d.allCameras, of: d.tvCameras, shown: (id) => { const x = camTiles.get(id); return x ? copyPicture(x.img) : null; } };
      const security = [
        d.alarms.length ? alarmHost : null,
        ...d.locks.map((l) => {
          const locked = l.state === 'locked';
          const b = locked ? twoStep('Unlock', `Unlock ${l.name}?`, () => doAct({ action: 'lock.unlock', entity: l.id })) : h('button', { class: 'btn small', type: 'button', text: 'Lock' });
          if (!locked) b.addEventListener('click', () => doAct({ action: 'lock.lock', entity: l.id }, b));
          return row(l.name, locked ? 'Locked' : l.state === 'unlocked' ? 'Unlocked' : l.state, locked ? 'var(--green)' : 'var(--red)', b);
        }),
        ...d.garages.map((g) => {
          const closed = g.state === 'closed';
          const b = twoStep(closed ? 'Open' : 'Close', `${closed ? 'Open' : 'Close'} ${g.name}?`, () => doAct({ action: closed ? 'cover.open' : 'cover.close', entity: g.id }));
          return row(g.name, g.state.charAt(0).toUpperCase() + g.state.slice(1), closed ? 'var(--green)' : 'var(--amber)', b);
        }),
        d.doors.length ? h('div', { class: 'ha-doors' }, d.doors.map((x) => h('div', { class: 'ha-door' }, h('b', { class: 'ellipsis', text: x.name }), h('span', { style: `color:${x.open ? 'var(--amber)' : 'var(--green)'}`, text: x.open ? 'Open' : 'Closed' })))) : null,
        // Malfunction / trouble sensors show up only while they report a problem
        d.issues && d.issues.length ? h('div', { class: 'ha-chiprow' }, d.issues.map((x) => chip(x.name, 'bad'))) : null,
        d.lowBatteries.length ? h('p', { class: 'meta', text: `Low: ${d.lowBatteries.map((x) => `${x.name} ${x.percent}%`).join(', ')}` }) : null,
      ].filter(Boolean);
      const toggles = [...d.lights, ...d.fans];
      const lbl = (text) => h('p', { class: 'lbl', text });
      const part = (k, ...kids) => h('div', { class: HOME_WIDE.has(k) ? 'ha-wide' : 'ha-col', 'data-part': k }, kids);
      const parts = {
        security: () => (security.length ? part('security', lbl('Security'), security) : null),
        scenes: () => (d.scenes.length || d.scripts.length ? part('scenes', lbl(!d.scripts.length ? 'Scenes' : !d.scenes.length ? 'Scripts' : 'Scenes & scripts'), h('div', { class: 'ha-presets' }, d.scenes.map((x) => presetButton(x, 'scene')), d.scripts.map((x) => presetButton(x, 'script')))) : null),
        vacuums: () => (d.vacuums.length ? part('vacuums', lbl(d.vacuums.length > 1 ? 'Vacuums' : 'Vacuum'), d.vacuums.map(vacuumBox)) : null),
        lights: () => (toggles.length || !(d.switches.length || d.blinds.length || d.scenes.length || d.scripts.length || d.vacuums.length) ? part('lights', h('div', { class: 'ha-line' }, h('p', { class: 'lbl grow', text: `Lights${d.fans.length ? ' & fans' : ''} · ${d.lightsOn + d.fans.filter((f) => f.on).length} on` }), d.lightsOn ? allOff : null),
          toggles.length ? h('div', { class: 'ha-toggles' }, toggles.map(toggleTile)) : h('p', { class: 'meta', text: 'No lights.' })) : null),
        switches: () => (d.switches.length ? part('switches', lbl(`Switches & plugs · ${d.switches.filter((x) => x.on).length} on`), h('div', { class: 'ha-toggles' }, d.switches.map(plugTile))) : null),
        blinds: () => (d.blinds.length ? part('blinds', lbl('Blinds'), d.blinds.map(blindBox)) : null),
        climate: () => (d.climate.length ? part('climate', lbl('Climate'), d.climate.map(thermostat)) : null),
        sensors: () => (d.sensors.length ? part('sensors', lbl('Temperatures'), h('div', { class: 'ha-doors' }, d.sensors.map((x) => h('div', { class: 'ha-door' }, h('b', { class: 'ellipsis', text: x.name }), h('span', { style: 'white-space:nowrap', text: [x.temp !== null ? `${x.temp}°` : null, x.humidity !== null ? `${Math.round(x.humidity)}%` : null].filter(Boolean).join(' · ') }))))) : null),
        alexa: () => (d.echos.length || d.routines.length ? part('alexa', h('div', { class: 'ha-line' }, h('p', { class: 'lbl grow', text: 'Alexa' }), d.echos.length ? alexaEdit : null), alexaHost) : null),
        activity: () => part('activity', lbl('Recent activity'), activity),
        tvs: () => (d.tvs.length ? part('tvs', lbl(d.tvs.every((t) => t.kind === 'tv') ? 'TVs' : 'TVs & speakers'), h('div', { class: 'ha-tvs' }, d.tvs.map(tvTile))) : null),
        cameras: () => (d.cameras.length ? part('cameras', lbl('Cameras'), h('div', { class: 'ha-cams', style: `--cols:${Math.max(2, Math.min(4, d.cameras.length))}` }, d.cameras.map(cameraTile))) : null),
      };
      // Rough heights, for sharing sections out over the columns
      const tall = { security: security.length + (d.alarms.length ? 1 : 0), scenes: 1 + (d.scenes.length + d.scripts.length) / 3, vacuums: 1 + d.vacuums.length * 1.5, lights: 1 + toggles.length / 2, switches: 1 + d.switches.length / 2, blinds: 1 + d.blinds.length * 1.5, climate: 1 + d.climate.length * 1.5, sensors: 1 + d.sensors.length / 4, alexa: 3, activity: 2 };
      // A section that's turned off isn't made at all, so no camera pictures are loaded for nothing
      steady(body, () => clear(body, homeRows(homeOrder(), homeChoice().off || [], (k) => parts[k](), tall)));
      showLit();
      for (const id of camTiles.keys()) if (!d.cameras.some((x) => x.id === id)) camTiles.delete(id);
    }).catch((err) => { drawn = ''; clear(body, h('p', { class: 'err-line', text: err.message })); });
  }
  S.homeAgain = () => { actAt = 0; if (body.isConnected) load(); };
  every(10000, () => load(true));
  every(2500, () => { if (alarmFast) loadAlarms(); });
  every(5000, refreshCameras);
}

/* Docker / Portainer: containers on each host */
async function paintContainers(body) {
  const act = async (c, action) => {
    try { const r = await api(`/containers/${c.hostId}/${c.id}/${action}`, { method: 'POST' }); toast(r.message); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    setTimeout(load, 1500);
  };
  let open = new Set();
  async function load() {
    let d;
    try { d = await api('/containers'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('containers-sum');
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    if (sum) { sum.textContent = `${d.running}/${d.total} running${d.unhealthy ? ` · ${d.unhealthy} unhealthy` : ''}`; sum.style.color = d.unhealthy ? 'var(--amber)' : ''; }
    if (!open.size && d.hosts[0]) open.add(d.hosts[0].id); // the first host starts open
    for (const hst of d.hosts) if (hst.containers.some((c) => c.health === 'unhealthy')) open.add(hst.id); // and any with a problem
    clear(body, d.errors.map((e) => h('p', { class: 'err-line', text: e })), d.hosts.map((hst) => {
      const det = h('details', { class: 'ct-host', open: open.has(hst.id) ? '' : null },
        h('summary', {}, h('b', { text: hst.name }), h('span', { class: 'meta', text: ` · ${hst.running} of ${hst.containers.length} running` })),
        h('div', { class: 'divided' }, hst.containers.map((c) => {
          const on = c.state === 'running';
          return h('div', { class: 'li ct', 'data-name': c.name },
            h('span', { class: `dot${on ? (c.health === 'unhealthy' ? ' warn' : '') : c.state === 'exited' ? ' off' : ' down'}` }),
            h('span', { class: 'grow ellipsis' }, h('b', { text: c.name }), h('span', { class: 'meta', text: ` · ${c.image}` })),
            h('span', { class: 'mono meta ct-status', style: c.health === 'unhealthy' ? 'color:var(--amber)' : '', text: c.status }),
            h('span', { class: 'btns' }, on ? [twoStep('Restart', `Restart ${c.name}?`, () => act(c, 'restart')), twoStep('Stop', `Stop ${c.name}?`, () => act(c, 'stop'))]
              : twoStep('Start', `Start ${c.name}?`, () => act(c, 'start'))));
        })));
      det.addEventListener('toggle', () => { if (det.open) open.add(hst.id); else open.delete(hst.id); });
      return det;
    }));
  }
  load();
  every(15000, load);
}

/* Speedtest Tracker: latest result, a small chart of the last tests, run one */
async function paintSpeed(body) {
  const runBtn = h('button', { class: 'btn small', type: 'button', text: 'Run a test' });
  const runRow = h('div', { class: 'btns', style: 'margin-top:12px' }, runBtn);
  runBtn.addEventListener('click', async () => {
    busy(runBtn, true, 'Starting…');
    try { const r = await api('/speed/run', { method: 'POST' }); toast(r.message, 'It takes about a minute; this card updates by itself.'); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    busy(runBtn, false, 'Run a test');
    setTimeout(load, 60000);
  });
  async function load() {
    let d;
    try { d = await api('/speed'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    const l = d.latest;
    const most = Math.max(1, ...d.recent.map((r) => r.down));
    clear(body,
      l ? [h('div', { class: 'stats' }, statBox(l.down, 'Down Mbps', 'var(--cyan)'), statBox(l.up, 'Up Mbps', 'var(--green)'), statBox(l.ping, 'Ping ms')),
        h('p', { class: 'meta', style: 'margin-top:6px', text: [ago(Date.parse(l.at)), l.isp, l.server].filter(Boolean).join(' · ') })] : h('p', { class: 'meta', text: 'No tests yet.' }),
      d.lastFailed ? h('p', { class: 'err-line', text: `The last test failed (${ago(Date.parse(d.lastFailed.at))}).` }) : null,
      d.recent.length > 1 ? h('div', { class: 'week-bars speed-bars', 'data-part': 'chart', role: 'img', 'aria-label': `Last ${d.recent.length} tests: ${d.recent.map((r) => r.down).join(', ')} Mbps down` },
        d.recent.map((r) => h('div', { class: 'wb', title: `${new Date(r.at).toLocaleString()} · ${r.down} down / ${r.up} up` }, h('i', { style: `height:${Math.round((r.down / most) * 100)}%` })))) : null,
      d.avgDown != null ? h('p', { class: 'meta', text: `Average of the last ${d.recent.length}: ${d.avgDown} down · ${d.avgUp} up` }) : null,
      d.running ? h('div', { class: 'btns', style: 'margin-top:12px' }, h('span', { class: 'meta', text: 'A test is running…' })) : runRow);
  }
  load();
  every(5 * 60000, load);
}

/* Paperless-ngx: documents and the inbox */
async function paintDocuments(body) {
  async function load() {
    let d;
    try { d = await api('/documents'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    const row = (x) => h('div', { class: 'li', style: 'padding:6px 0' }, h('span', { class: 'grow ellipsis' }, h('b', { text: x.title }), x.correspondent ? h('span', { class: 'meta', text: ` · ${x.correspondent}` }) : null), h('span', { class: 'meta', text: x.added ? ago(Date.parse(x.added)) : '' }));
    clear(body,
      h('div', { class: 'stats' }, statBox(d.total.toLocaleString(), 'Documents'), statBox(d.inbox, 'In the inbox', d.inbox ? 'var(--amber)' : 'var(--green)'), statBox(d.correspondents, 'Correspondents')),
      d.inboxList.length ? h('div', { 'data-part': 'lists' }, h('p', { class: 'lbl', style: 'margin-top:12px', text: 'Waiting in the inbox' }), h('div', { class: 'divided' }, d.inboxList.map(row))) : null,
      d.latest.length ? h('div', { 'data-part': 'newest' }, h('p', { class: 'lbl', style: 'margin-top:12px', text: 'Latest' }), h('div', { class: 'doc-thumbs' }, d.latest.map((x) => h('figure', { class: 'doc' }, h('img', { src: x.thumb, alt: '', loading: 'lazy' }), h('figcaption', { class: 'ellipsis', text: x.title }))))) : null);
  }
  load();
  every(2 * 60000, load);
}

/* Glances + Beszel: every machine's CPU, memory and disk, down ones first */
async function paintHosts(body) {
  async function load() {
    let d;
    try { d = await api('/hosts'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('hosts-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.down ? `${d.down} down` : `${d.hosts.length} up`; sum.classList.toggle('bad', !!d.down); }
    clear(body,
      d.errors.length ? h('p', { class: 'err-line', text: d.errors.join(' · ') }) : null,
      h('div', { class: 'host-grid' }, d.hosts.map((x) => h('div', { class: `host${x.up ? '' : ' is-down'}`, 'data-name': x.name },
        h('div', { class: 'row' }, h('span', { class: `dot${x.up ? '' : x.status === 'paused' ? ' off' : ' down'}` }), h('b', { class: 'grow ellipsis', text: x.name }),
          h('span', { class: 'meta', text: x.up ? [x.temp != null ? `${x.temp}°C` : '', fmtUp(x.uptime)].filter(Boolean).join(' · ') : x.status === 'paused' ? 'paused' : 'down' })),
        x.up ? [meter('CPU', x.cpu, `${x.cpu}%${x.cores ? ` of ${x.cores}` : ''}`), meter('Memory', x.mem),
          x.disks.length ? x.disks.map((k) => meter(k.name === '/' ? 'Root disk' : k.name, k.pct, `${fmtBytes(k.used)} / ${fmtBytes(k.size)}`)) : x.disk != null ? meter('Disk', x.disk) : null,
          [x.load ? `load ${x.load.join(' ')}` : '', x.updates ? `${x.updates} ${x.updates === 1 ? 'update' : 'updates'}` : '', x.failedServices ? `${x.failedServices} failed ${x.failedServices === 1 ? 'service' : 'services'}` : ''].some(Boolean)
            ? h('p', { class: 'meta host-foot' }, x.load ? `load ${x.load.join(' ')}` : null, x.updates ? h('span', { class: 'warn-text', text: ` · ${x.updates} ${x.updates === 1 ? 'update' : 'updates'}` }) : null, x.failedServices ? h('span', { class: 'bad-text', text: ` · ${x.failedServices} failed ${x.failedServices === 1 ? 'service' : 'services'}` }) : null) : null]
          : h('p', { class: 'meta host-foot', text: x.status === 'paused' ? 'Paused in Beszel.' : 'Beszel can\'t reach this machine\'s agent.' })))));
  }
  load();
  every(15000, load);
}

/* Syncthing: folders and devices */
const SYNC_STATE = { idle: 'Up to date', syncing: 'Syncing', 'sync-preparing': 'Preparing', scanning: 'Scanning', 'scan-waiting': 'Waiting to scan', 'sync-waiting': 'Waiting to sync', error: 'Errors', paused: 'Paused', unknown: 'Unknown' };
async function paintSync(body) {
  const scanBtn = h('button', { class: 'btn small', type: 'button', text: 'Rescan all' });
  const scanRow = h('div', { class: 'btns', style: 'margin-top:12px' }, scanBtn);
  scanBtn.addEventListener('click', async () => {
    busy(scanBtn, true, 'Asking…');
    try { const r = await api('/sync/rescan', { method: 'POST' }); toast(r.message); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    busy(scanBtn, false, 'Rescan all');
    setTimeout(load, 2000);
  });
  async function load() {
    let d;
    try { d = await api('/sync'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('sync-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.problems ? `${d.problems} with errors` : `${d.inSync}/${d.folders.length} in sync`; sum.classList.toggle('bad', !!d.problems); }
    clear(body,
      h('div', { class: 'divided' }, d.folders.map((f) => h('div', { class: 'li sync-folder', 'data-id': f.id },
        h('span', { class: `dot${f.state === 'error' ? ' down' : f.state === 'paused' ? ' off' : f.state === 'idle' ? '' : ' warn'}` }),
        h('span', { class: 'grow ellipsis' }, h('b', { text: f.label }), h('span', { class: 'meta', text: f.state === 'paused' ? (f.shared ? ` · ${plural(f.shared, 'device')}` : '') : ` · ${f.files.toLocaleString()} files · ${fmtBytes(f.bytes)}${f.shared ? ` · ${plural(f.shared, 'device')}` : ''}` })),
        h('span', { class: `mono meta sync-state ${f.state}`, text: f.state === 'error' ? `${plural(f.errors, 'error')}` : f.state === 'syncing' ? `Syncing ${f.pct}% · ${fmtBytes(f.needBytes)} to go` : SYNC_STATE[f.state] || f.state })))),
      h('p', { class: 'lbl', style: 'margin-top:12px', text: `Devices · ${d.online} of ${d.devices.length} connected` }),
      h('div', { class: 'chips sync-devices' }, d.devices.map((x) => h('span', { class: `chip${x.connected ? ' on' : ''}`, title: x.address || (x.paused ? 'Paused' : 'Not connected') }, h('span', { class: `dot${x.connected ? '' : ' off'}` }), x.name))),
      scanRow);
  }
  load();
  every(15000, load);
}

/* Traefik / Nginx Proxy Manager: every site, broken ones first, certificates running out */
const PROXY_STATE = { error: 'Not working', warn: 'Check', ok: 'Working', off: 'Turned off' };
async function paintProxy(body) {
  let showAll = false;
  async function load() {
    let d;
    try { d = await api('/proxies'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('proxy-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.problems ? `${d.problems} not working` : `${d.sites.filter((x) => x.status !== 'off').length} sites`; sum.classList.toggle('bad', !!d.problems); }
    const both = new Set(d.sites.map((x) => x.source)).size > 1;
    const list = showAll ? d.sites : d.sites.slice(0, 12);
    const more = d.sites.length > list.length ? h('button', { class: 'btn small ghost', type: 'button', text: `Show all ${d.sites.length}` }) : null;
    if (more) more.addEventListener('click', () => { showAll = true; load(); });
    clear(body, (d.errors || []).map((e) => h('p', { class: 'err-line', text: e })),
      d.certsSoon.length ? h('p', { class: 'meta', style: 'color:var(--amber);margin-bottom:8px', text: `Certificates expiring soon: ${d.certsSoon.map((x) => `${x.name} (${x.days < 0 ? 'expired' : x.days === 0 ? 'today' : `${x.days} d`})`).join(', ')}` }) : null,
      d.sites.length ? h('div', { class: 'divided' }, list.map((x) => h('div', { class: `li proxy-site ${x.status}`, 'data-id': x.id },
        h('span', { class: `dot${x.status === 'error' ? ' down' : x.status === 'warn' ? ' warn' : x.status === 'off' ? ' off' : ''}` }),
        both ? svcLogo(x.source, SVC_NAME[x.source], 18, true) : null,
        h('span', { class: 'grow ellipsis' },
          h('b', { text: x.domains[0] || x.name }), x.domains.length > 1 ? h('span', { class: 'meta', text: ` +${x.domains.length - 1}` }) : null,
          h('span', { class: 'meta proxy-target', text: x.target ? ` → ${x.target}` : '' }),
          x.note ? h('span', { class: 'meta proxy-note', text: x.note }) : null),
        h('span', { class: `mono meta proxy-state ${x.status}`, text: x.status === 'warn' && x.certDays != null && x.certDays <= 14 ? `Cert ${x.certDays < 0 ? 'expired' : `${x.certDays} d`}` : PROXY_STATE[x.status] })))) : h('p', { class: 'meta', text: 'No sites yet.' }),
      more ? h('div', { class: 'btns', style: 'margin-top:10px' }, more) : null);
  }
  load();
  every(30000, load);
}

/* Scrutiny: drive health */
const tb = (b) => (b >= 1e12 ? `${Math.round(b / 1e11) / 10} TB` : `${Math.round(b / 1e9)} GB`);
async function paintDrives(body) {
  async function load() {
    let d;
    try { d = await api('/drives'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('drives-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.failed ? `${d.failed} failing` : d.warn ? `${d.warn} to watch` : `${d.drives.length} healthy`; sum.classList.toggle('bad', !!d.failed); }
    const hosts = new Set(d.drives.map((x) => x.host).filter(Boolean)).size > 1;
    clear(body, d.drives.length ? h('div', { class: 'divided' }, d.drives.map((x) => h('div', { class: `li drive ${x.status}`, 'data-id': x.id },
      h('span', { class: `dot${x.status === 'failed' ? ' down' : x.status === 'warn' ? ' warn' : ''}` }),
      h('span', { class: 'grow ellipsis' }, h('b', { text: x.name }),
        h('span', { class: 'meta', text: ` · ${[hosts ? x.host : '', x.name !== x.device.replace('/dev/', '') ? x.device : '', x.model, x.bytes ? tb(x.bytes) : ''].filter(Boolean).join(' · ')}` })),
      h('span', { class: 'mono meta drive-info', text: [x.temp != null ? `${x.temp}°C` : '', x.hours != null ? `${x.hours >= 8760 ? `${Math.round(x.hours / 876) / 10} yr` : `${x.hours} h`}` : ''].filter(Boolean).join(' · ') }),
      h('span', { class: `mono meta drive-state ${x.status}`, text: x.status === 'failed' ? 'Failing' : x.status === 'warn' ? 'Watch' : 'OK' })))) : h('p', { class: 'meta', text: 'Scrutiny hasn\'t reported any drives yet.' }));
  }
  load();
  every(60000, load);
}

/* Gluetun: VPN up or down, public IP, forwarded port */
async function paintVpn(body) {
  async function load() {
    let d;
    try { d = await api('/vpn'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    const where = [d.city, d.region && d.region !== d.city ? d.region : '', d.country].filter(Boolean).join(', ');
    clear(body,
      h('div', { class: `vpn-state ${d.up ? 'up' : 'down'}` }, h('span', { class: `dot${d.up ? '' : ' down'}` }), h('b', { text: d.up ? 'Connected' : d.status === 'stopped' ? 'Stopped' : `VPN ${d.status}` })),
      h('dl', { class: 'vpn-facts' },
        d.ip ? [h('dt', { text: 'Public IP' }), h('dd', { class: 'mono', text: d.ip })] : null,
        where ? [h('dt', { text: 'Location' }), h('dd', { text: where })] : null,
        d.org ? [h('dt', { text: 'Network' }), h('dd', { text: d.org })] : null,
        d.port ? [h('dt', { text: 'Forwarded port' }), h('dd', { class: 'mono', text: String(d.port) })] : null,
        d.dns ? [h('dt', { text: 'DNS' }), h('dd', { text: d.dns === 'running' ? 'Running' : d.dns })] : null));
  }
  load();
  every(20000, load);
}

/* Frigate: camera snapshots, recent detections, detector speed, storage */
async function paintCameras(body) {
  let tick = 0;
  async function load() {
    let d;
    try { d = await api('/cameras'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('cameras-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    tick += 1;
    const off = d.cameras.length - d.online;
    if (sum) { sum.textContent = off ? `${off} offline` : `${d.online} live`; sum.classList.toggle('bad', !!off); }
    const base = d.web ? pickUrl(d.web.local, d.web.remote) : '';
    const cam = (c) => {
      const inner = [c.online ? h('img', { src: `/api/img/frigate?cam=${encodeURIComponent(c.name)}&t=${tick}`, alt: '', loading: 'lazy' }) : h('span', { class: 'cam-off', text: 'Offline' }),
        h('span', { class: 'cam-name' }, h('span', { class: `dot${c.online ? '' : ' down'}` }), c.label, c.online && !c.detecting ? h('span', { class: 'cam-tag', text: 'detect off' }) : null)];
      return base ? h('a', { class: 'cam', href: `${base}/#${encodeURIComponent(c.name)}`, target: '_blank', rel: 'noopener noreferrer', title: `Open ${c.label} in Frigate` }, inner) : h('div', { class: 'cam' }, inner);
    };
    const ev = (e) => h('div', { class: 'li cam-ev' },
      h('span', { class: 'cam-thumb' }, h('img', { src: e.thumb, alt: '', loading: 'lazy' })),
      h('span', { class: 'grow ellipsis' }, h('b', { text: e.sub ? `${e.label}: ${e.sub}` : e.label }), h('span', { class: 'meta', text: ` · ${e.camera}${e.score ? ` · ${e.score}%` : ''}` })),
      h('span', { class: 'mono meta', text: e.live ? 'now' : ago(e.at) }));
    clear(body,
      d.cameras.length ? h('div', { class: 'cam-grid' }, d.cameras.map(cam)) : h('p', { class: 'meta', text: 'Frigate has no cameras set up yet.' }),
      d.events.length ? h('div', { 'data-part': 'events' }, h('p', { class: 'lbl', style: 'margin-top:14px', text: 'Recent detections' }), h('div', { class: 'divided cols2' }, d.events.slice(0, 6).map(ev))) : null,
      h('div', { 'data-part': 'disk' }, d.storage ? meter(`Recordings · ${fmtBytes(d.storage.usedBytes)} of ${fmtBytes(d.storage.totalBytes)}`, d.storage.pct) : null,
      h('p', { class: 'meta', style: 'margin-top:10px', text: [d.detectors.map((x) => `${x.name} ${x.ms} ms`).join(', '), d.version ? `v${d.version}` : '', d.update ? `${d.update} available` : '', fmtUp(d.uptime)].filter(Boolean).join(' · ') })));
  }
  load();
  every(15000, load);
}

/* UniFi: devices up or down, clients */
async function paintNetwork(body) {
  async function load() {
    let d;
    try { d = await api('/network'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('network-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.offline ? `${d.offline} offline` : `${d.online} online`; sum.classList.toggle('bad', !!d.offline); }
    const many = d.sites.length > 1;
    clear(body,
      h('div', { class: 'stats' }, statBox(`${d.online}/${d.devices}`, 'Devices online', d.offline ? 'var(--amber)' : 'var(--green)'), statBox(d.clients, d.clients === 1 ? 'Client' : 'Clients', 'var(--cyan)'),
        d.sites.length === 1 && d.sites[0].clients ? [statBox(d.sites[0].clients.wireless, 'Wi-Fi'), statBox(d.sites[0].clients.wired, 'Wired')] : null),
      d.sites.map((s) => [many ? h('p', { class: 'lbl', style: 'margin-top:12px', text: `${s.name}${s.clients ? ` · ${plural(s.clients.total, 'client')}` : ''}` }) : null,
        h('div', { class: 'divided cols2', 'data-part': 'lists', style: many ? null : 'margin-top:10px' }, s.devices.map((x) => h('div', { class: 'li net-dev' },
          h('span', { class: `dot${x.online ? '' : x.busy ? ' warn' : ' down'}` }),
          h('span', { class: 'grow ellipsis' }, h('b', { text: x.name }), h('span', { class: 'meta', text: [x.model && x.model !== x.name ? ` · ${x.model}` : '', x.ip ? ` · ${x.ip}` : ''].join('') })),
          x.update ? h('span', { class: 'meta warn-text', text: 'Update' }) : null,
          h('span', { class: `mono meta${x.online ? '' : x.busy ? ' warn-text' : ' bad-text'}`, text: x.state }))))]));
  }
  load();
  every(30000, load);
}

/* Unraid + TrueNAS: storage servers */
async function paintNas(body) {
  async function load() {
    let d;
    try { d = await api('/nas'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('nas-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    const bad = d.servers.filter((x) => !x.ok || x.disks.some((k) => !k.ok) || (x.alerts && x.alerts.critical)).length;
    if (sum) { sum.textContent = bad ? `${bad} need${bad === 1 ? 's' : ''} attention` : 'all healthy'; sum.classList.toggle('bad', !!bad); }
    const server = (x) => {
      const open = x.links ? pickUrl(x.links.local, x.links.remote) : '';
      const problems = x.disks.filter((k) => !k.ok || k.errors);
      const hot = x.disks.filter((k) => k.ok && k.temp != null && k.temp >= 50);
      return h('div', { class: 'node nas', 'data-id': x.id },
        h('div', { class: 'row' }, h('span', { class: `dot${x.ok ? '' : ' down'}` }), svcLogo(x.id, x.kind, 18, true),
          open ? h('a', { class: 'grow svc-open', href: open, target: '_blank', rel: 'noopener noreferrer', title: `Open ${x.kind}`, text: x.hostname || x.kind }) : h('b', { class: 'grow', text: x.hostname || x.kind }),
          h('span', { class: `meta${x.ok ? '' : ' bad-text'}`, text: x.state })),
        x.pools.filter((p) => p.sizeBytes).map((p) => [meter(`${p.name}${p.ok ? '' : ` · ${p.status}`} · ${fmtBytes(p.sizeBytes - p.usedBytes)} free`, (p.usedBytes / p.sizeBytes) * 100),
          p.scan ? h('p', { class: 'meta', text: `${p.scan.label} ${p.scan.pct}%` }) : null]),
        problems.length ? h('p', { class: 'meta bad-text', style: 'margin-top:8px', text: problems.map((k) => `${k.name}: ${k.ok ? `${k.errors} errors` : k.status}`).join(' · ') }) : null,
        hot.length ? h('p', { class: 'meta warn-text', style: 'margin-top:4px', text: `Running warm: ${hot.map((k) => `${k.name} ${k.temp}°C`).join(', ')}` }) : null,
        x.alerts && (x.alerts.critical || x.alerts.warning) ? h('p', { class: `meta ${x.alerts.critical ? 'bad-text' : 'warn-text'}`, style: 'margin-top:4px', text: `${[x.alerts.critical ? plural(x.alerts.critical, x.id === 'unraid' ? 'unread alert' : 'alert') : '', x.alerts.warning ? plural(x.alerts.warning, 'warning') : ''].filter(Boolean).join(', ')}${x.alerts.list.length ? `: ${x.alerts.list[0]}` : ''}` }) : null,
        h('p', { class: 'meta', style: 'margin-top:8px', text: [x.apps ? `${x.apps.running}/${x.apps.total} ${x.apps.label} running` : '', x.vms && x.vms.total ? `${x.vms.running}/${x.vms.total} VMs` : '', x.version ? `${x.kind} ${x.version}` : x.kind, fmtUp(x.uptime)].filter(Boolean).join(' · ') }));
    };
    clear(body, (d.errors || []).map((e) => h('p', { class: 'err-line', text: e })), h('div', { class: 'node-grid' }, d.servers.map(server)));
  }
  load();
  every(60000, load);
}

/* Tailscale: machines on the tailnet */
async function paintTailnet(body) {
  async function load() {
    let d;
    try { d = await api('/tailnet'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('tailnet-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) sum.textContent = `${d.online} of ${d.devices.length} online`;
    const notes = (x) => [x.waiting ? 'needs approval' : '', x.expired ? 'key expired' : x.expiring ? `key expires ${new Date(x.expires).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '', x.update ? 'update available' : ''].filter(Boolean);
    clear(body,
      d.expired || d.expiring || d.updates || d.waiting ? h('p', { class: 'meta warn-text', style: 'margin-bottom:8px', text: [d.waiting ? `${plural(d.waiting, 'machine')} waiting for approval` : '', d.expired ? `${plural(d.expired, 'key')} expired` : '', d.expiring ? `${plural(d.expiring, 'key')} expiring soon` : '', d.updates ? `${plural(d.updates, 'update')} available` : ''].filter(Boolean).join(' · ') }) : null,
      h('div', { class: 'mon-grid ts-grid' }, d.devices.map((x) => h('div', { class: `mon ts${x.online ? '' : ' off'}`, 'data-part': x.online ? null : 'offline', title: [x.host, x.os, x.user, x.version].filter(Boolean).join(' · ') },
        h('span', { class: `dot${x.online ? '' : ' off'}` }),
        h('span', { class: 'grow ellipsis' }, h('b', { text: x.name }), h('span', { class: 'meta', text: ` ${x.os}` }), notes(x).length ? h('span', { class: 'meta warn-text', text: ` · ${notes(x).join(', ')}` }) : null),
        h('span', { class: 'mono meta', text: x.online ? x.ip : x.seen ? ago(x.seen) : 'offline' })))));
  }
  load();
  every(60000, load);
}

/* Dockge + Komodo: compose stacks */
async function paintStacks(body) {
  const act = async (src, x, action) => {
    try { const r = await api(`/stacks/${src}/${encodeURIComponent(x.id)}/${action}`, { method: 'POST' }); toast(r.message); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    setTimeout(load, 2000);
  };
  const LABEL = { running: 'Running', stopped: 'Stopped', unhealthy: 'Unhealthy', busy: 'Working…', draft: 'Not deployed', unknown: 'Unknown' };
  async function load() {
    let d;
    try { d = await api('/stacks'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('stacks-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    const bad = d.sources.flatMap((s) => s.stacks).filter((x) => x.state === 'unhealthy').length;
    if (sum) { sum.textContent = `${d.running}/${d.total} running${bad ? ` · ${bad} unhealthy` : ''}`; sum.style.color = bad ? 'var(--amber)' : ''; }
    const many = d.sources.length > 1;
    clear(body, d.errors.map((e) => h('p', { class: 'err-line', text: e })), d.sources.map((src) => [
      many ? h('p', { class: 'lbl', style: 'margin-top:8px', text: src.name }) : null,
      src.servers.some((sv) => sv.state && sv.state !== 'Ok') ? h('p', { class: 'meta warn-text', text: `Not reachable: ${src.servers.filter((sv) => sv.state === 'NotOk').map((sv) => sv.name).join(', ') || 'a server'}` }) : null,
      h('div', { class: 'divided' }, src.stacks.map((x) => {
        const on = x.state === 'running' || x.state === 'unhealthy';
        return h('div', { class: 'li stack', 'data-name': x.name },
          h('span', { class: `dot${x.state === 'running' ? '' : x.state === 'unhealthy' || x.state === 'busy' ? ' warn' : ' off'}` }),
          h('span', { class: 'grow ellipsis' }, h('b', { text: x.name }), x.server ? h('span', { class: 'meta', text: ` · ${x.server}` }) : null),
          h('span', { class: `mono meta${x.state === 'unhealthy' ? ' warn-text' : ''}`, text: LABEL[x.state] || x.state }),
          x.state === 'draft' || x.state === 'busy' ? null : h('span', { class: 'btns' }, on ? [twoStep('Restart', `Restart ${x.name}?`, () => act(src.id, x, 'restart')), twoStep('Stop', `Stop ${x.name}?`, () => act(src.id, x, 'stop'))]
            : twoStep('Start', `Start ${x.name}?`, () => act(src.id, x, 'start'))));
      }))]));
  }
  load();
  every(15000, load);
}

/* ntfy: latest notifications */
async function paintNotify(body) {
  async function load() {
    let d;
    try { d = await api('/notifications'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('notify-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) { sum.textContent = d.healthy === false ? 'unhealthy' : d.topics.length ? d.topics.join(' · ') : ''; sum.classList.toggle('bad', d.healthy === false); }
    clear(body,
      !d.topics.length ? h('p', { class: 'meta', text: 'Pick the topics to show in Settings → Services → ntfy.' })
        : d.messages.length ? h('div', { class: 'divided cols2' }, d.messages.slice(0, 8).map((m) => h('div', { class: `li ntfy p${m.priority}` },
          h('span', { class: `dot${m.priority >= 5 ? ' down' : m.priority === 4 ? ' warn' : ' off'}` }),
          h('span', { class: 'grow', style: 'min-width:0' },
            h('span', { class: 'ellipsis', style: 'display:block' }, h('b', { text: m.title || m.message.split('\n')[0] }), h('span', { class: 'meta', text: ` · ${m.topic}` })),
            m.title ? h('span', { class: 'meta ellipsis', style: 'display:block', text: m.message.replace(/\s+/g, ' ') }) : null),
          m.click ? h('a', { class: 'lbl', href: m.click, target: '_blank', rel: 'noopener noreferrer', text: 'Open ↗' }) : null,
          h('span', { class: 'mono meta', style: 'flex:none', text: ago(m.at) }))))
        : h('p', { class: 'meta', text: 'Nothing on these topics in the last two days.' }),
      d.total != null ? h('p', { class: 'meta', style: 'margin-top:10px', text: `${d.total.toLocaleString()} messages sent through this server` }) : null);
  }
  load();
  every(30000, load);
}

/* Mealie: this week's meals, newest recipes */
async function paintMeals(body) {
  async function load() {
    let d;
    try { d = await api('/meals'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('meals-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) sum.textContent = d.recipes != null ? `${d.recipes.toLocaleString()} recipes` : '';
    // Mealie and Tandoor recipes each open in their own app
    const baseOf = (r) => { const l = d.links && r && d.links[r.src]; return l ? pickUrl(l.local, l.remote) || '' : ''; };
    const link = (r, inner, cls) => (r && r.path && baseOf(r) ? h('a', { class: cls, href: baseOf(r) + r.path, target: '_blank', rel: 'noopener noreferrer' }, inner) : h('span', { class: cls }, inner));
    const days = [];
    for (const m of d.meals) { const last = days[days.length - 1]; if (last && last.date === m.date) last.meals.push(m); else days.push({ date: m.date, meals: [m] }); }
    const dayName = (iso) => { if (iso === d.today) return 'Today'; const dt = new Date(`${iso}T12:00:00`); return dt.toLocaleDateString(undefined, { weekday: 'long' }); };
    clear(body,
      h('p', { class: 'lbl', text: 'This week' }),
      days.length ? h('div', { class: 'divided' }, days.map((day) => h('div', { class: 'li meal-day' },
        h('b', { class: 'meal-when', text: dayName(day.date) }),
        h('span', { class: 'grow' }, day.meals.map((m, i) => [i ? ' · ' : '', m.type !== 'dinner' ? h('span', { class: 'meta', text: `${m.type[0].toUpperCase()}${m.type.slice(1)}: ` }) : null, link(m.recipe, m.title, 'meal-name')])))))
        : h('p', { class: 'meta', text: 'Nothing planned this week yet.' }),
      d.recent.length ? h('div', { 'data-part': 'newest' }, h('p', { class: 'lbl', style: 'margin-top:14px', text: 'Newest recipes' }), h('div', { class: 'rd-row meal-row' }, d.recent.map((r) => link(r,
        [h('span', { class: 'rd-cover' }, r.image ? h('img', { src: r.image, alt: '', loading: 'lazy' }) : h('span', { class: 'rd-nocover', text: r.name.slice(0, 1) })), h('span', { class: 't ellipsis', text: r.name }), r.time ? h('span', { class: 'd ellipsis', text: r.time }) : null], 'rd-book')))) : null);
  }
  load();
  every(10 * 60000, load);
}

/* The simpler services (0.28.0): one card shape from /api/lab/<key> */
const LAB_CARDS = [
  ['kodi', 'Kodi', ['kodi']],
  ['jellystat', 'Jellyfin stats', ['jellystat']],
  ['maintainerr', 'Leaving soon', ['maintainerr']],
  ['autobrr', 'autobrr', ['autobrr']],
  ['lazylibrarian', 'Wanted books', ['lazylibrarian']],
  ['storyteller', 'Storyteller', ['storyteller']],
  ['photoprism', 'PhotoPrism', ['photoprism']],
  ['files', 'Files', ['filebrowser', 'seafile']],
  ['firewall', 'Firewall', ['opnsense', 'pfsense']],
  ['tunnels', 'Tunnels', ['cloudflared', 'pangolin']],
  ['wgeasy', 'VPN peers', ['wgeasy']],
  ['caddy', 'Caddy', ['caddy']],
  ['netdata', 'Netdata', ['netdata']],
  ['healthchecks', 'Scheduled jobs', ['healthchecks']],
  ['crowdsec', 'CrowdSec', ['crowdsec']],
  ['bookmarks', 'Bookmarks', ['karakeep', 'linkwarden']],
  ['n8n', 'Automations', ['n8n']],
  ['code', 'Code', ['gitea', 'forgejo']],
  ['games', 'Games', ['romm', 'minecraft']],
  ['trailarr', 'Trailers', ['trailarr']],
];
const TONE = { ok: 'var(--green)', warn: 'var(--amber)', bad: 'var(--red)', muted: 'var(--muted)' };
async function paintLab(body, key) {
  async function act(a) {
    try {
      const r = await api(`/lab/${a.svc}/act`, { method: 'POST', body: { what: a.what, ...(a.id != null ? { id: a.id } : {}) } });
      toast(r.message || 'Done');
      setTimeout(load, 600);
    } catch (err) { toast('That didn\'t work', err.message, 'err'); }
  }
  const button = (a) => (a.confirm ? twoStep(a.label, a.confirm, () => act(a)) : (() => { const b = h('button', { class: 'btn small', type: 'button', text: a.label }); b.addEventListener('click', () => act(a)); return b; })());
  async function load() {
    let d;
    try { d = await api(`/lab/${key}`); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById(`${key}-sum`);
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) sum.textContent = d.sum || '';
    const sections = d.sections || [];
    const halves = sections.filter((x) => x.half);
    const row = (r) => {
      const title = r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', class: 'ellipsis', text: r.title }) : h('b', { class: 'ellipsis', text: r.title });
      return h('div', { class: 'li lab-row' },
        h('div', { class: 'grow', style: 'min-width:0' }, title, r.sub ? h('div', { class: 'meta ellipsis', text: r.sub }) : null, r.pct != null ? h('div', { style: 'margin-top:6px' }, bar(r.pct, TONE[r.tone] || 'var(--cyan)')) : null),
        r.right ? h('span', { class: 'mono lab-right', style: r.tone ? `color:${TONE[r.tone]}` : null, text: r.right }) : null,
        (r.acts || []).length ? h('span', { class: 'btns' }, r.acts.map(button)) : null);
    };
    const sec = (x) => h('div', { class: 'lab-sec' }, x.title ? h('p', { class: 'lbl', text: x.title }) : null,
      (x.rows || []).length ? h('div', { class: 'divided' }, x.rows.map(row)) : x.empty ? h('p', { class: 'meta', text: x.empty }) : null);
    clear(body,
      (d.errors || []).map((e) => h('p', { class: 'err-line', text: e })),
      (d.stats || []).length ? h('div', { class: 'stats lab-stats', 'data-part': 'stats' }, d.stats.map((x) => statBox(x.value, x.label, TONE[x.tone]))) : null,
      sections.length > halves.length ? h('div', { class: 'lab-secs', 'data-part': 'lists' }, sections.filter((x) => !x.half).map(sec)) : null,
      halves.length ? h('div', { class: 'lab-halves', 'data-part': 'lists' }, halves.map(sec)) : null,
      (d.actions || []).length ? h('div', { class: 'btns', style: 'margin-top:12px' }, d.actions.map(button)) : null);
  }
  load();
  every(key === 'kodi' ? 5000 : 60000, load);
}

/* GitHub: the copies of your repos on the server (fetch, pull, commit, push) and the rest of them on GitHub */
const BUILD = { ok: ['', 'Build passed'], failed: [' down', 'Build failed'], running: [' warn', 'Building'], other: [' off', 'Build stopped'] };
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const repoName = (r) => (r.name || r.dir).split('/').pop();
const buildNote = (b, repo, after) => (b ? h('button', { class: 'gh-build', type: 'button', title: `${b.name}: ${b.title}`, onclick: () => buildSheet(repo, b, after) }, h('span', { class: `dot${BUILD[b.state][0]}` }), BUILD[b.state][1]) : null);
/** Where a copy on the server stands, in a few words, and its color. */
function repoState(r) {
  if (r.busy) return [`${r.busy}…`, 'var(--cyan)'];
  if (r.broken) return ['Git can\'t read it', 'var(--red)'];
  if (r.midway || r.conflicts) return [r.conflicts ? `${count(r.conflicts, 'file')} to settle` : `The ${r.midway} isn't finished`, 'var(--amber)'];
  if (!r.branch) return ['Showing an older version', 'var(--amber)'];
  const bits = [r.behind ? `${r.behind} to pull` : '', r.ahead ? `${r.ahead} to push` : '', r.changed ? `${count(r.changed, 'file')} changed` : '', !r.upstream && !r.empty && r.remote ? 'Not on GitHub yet' : ''].filter(Boolean);
  return bits.length ? [bits.join(' · '), 'var(--amber)'] : r.empty ? ['No commits yet', 'var(--muted)'] : r.remote ? ['Up to date', 'var(--green)'] : ['Only on the server', 'var(--muted)'];
}
async function gitAct(body) {
  try {
    const r = await api('/github/act', { method: 'POST', body });
    toast(r.message);
    return r;
  } catch (err) { toast('That didn\'t work', err.message, 'err'); return null; }
}
/** Fetch, Pull and Push for one copy. Only the ones that would do something, unless `every` asks for all three. */
function gitButtons(r, after, every = false) {
  const act = (what) => async () => { await gitAct({ what, dir: r.dir }); await after(); };
  const plainBtn = (label, what, cls = 'btn small') => { const b = h('button', { class: cls, type: 'button', text: label, 'aria-label': `${label} ${repoName(r)}` }); b.addEventListener('click', async () => { busy(b, true, `${label}…`); await act(what)(); if (b.isConnected) busy(b, false, label); }); return b; };
  if (r.broken || r.busy || !r.remote) return [];
  const canPush = r.branch && !r.empty && !r.midway && !(r.ahead && r.behind) && (r.ahead || !r.upstream);
  return [every ? plainBtn('Fetch', 'fetch') : null,
    !r.midway && r.branch && (r.behind || (every && r.upstream)) ? plainBtn('Pull', 'pull', `btn small${r.behind ? ' primary' : ''}`) : null,
    canPush ? twoStep('Push', r.upstream ? `Push ${count(r.ahead, 'commit')}?` : `Push ${r.branch}?`, act('push')) : null].filter(Boolean);
}
async function paintGithub(body) {
  let all = false;
  let last = null;
  const fetchAll = h('button', { class: 'btn small', type: 'button', text: 'Fetch all' });
  fetchAll.addEventListener('click', async () => { busy(fetchAll, true, 'Fetching…'); await gitAct({ what: 'fetchall' }); await load(); busy(fetchAll, false, 'Fetch all'); });
  const head = h('div', { class: 'gh-head' }, h('p', { class: 'lbl grow', text: 'On your server' }), fetchAll);
  const openRepo = (r, title) => { const b = h('button', { class: 'gh-open ellipsis', type: 'button', title: r.name || r.dir, text: title }); b.addEventListener('click', () => repoSheet(r.dir ? { dir: r.dir } : { name: r.name }, load)); return b; };
  const lock = (r) => (r && r.private ? h('span', { class: 'gh-lock', role: 'img', 'aria-label': 'Private', title: 'Private' }, icon('lock')) : null);
  function draw(d) {
    last = d;
    const sum = document.getElementById('github-sum');
    const pull = d.server.filter((r) => r.behind).length;
    const push = d.server.filter((r) => r.ahead).length;
    if (sum) sum.textContent = [pull ? `${pull} to pull` : '', push ? `${push} to push` : ''].filter(Boolean).join(' · ') || count(d.server.filter((r) => r.hub).length + d.rest.length, 'repo');
    const mine = d.server.map((r) => {
      const [text, color] = repoState(r);
      return h('div', { class: 'li gh-row', 'data-repo': r.dir },
        h('div', { class: 'grow', style: 'min-width:0' },
          h('div', { class: 'gh-title' }, openRepo(r, repoName(r)), r.branch ? h('span', { class: 'mono meta ellipsis', text: r.branch }) : null, lock(r.hub)),
          h('div', { class: 'gh-meta meta' }, r.hub ? buildNote(r.hub.build, r.hub.name, load) : null, h('span', { class: 'ellipsis', text: r.last ? `${ago(r.last.at)} · ${r.last.title}` : 'Nothing committed yet' })),
          r.error ? h('div', { class: 'gh-err', text: r.error }) : null),
        h('span', { class: 'mono gh-state', style: `color:${color}`, text }),
        h('span', { class: 'btns' }, gitButtons(r, load)));
    });
    const copying = d.clones.map((c) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('b', { text: c.dir }), c.error ? h('div', { class: 'gh-err', text: c.error }) : null), h('span', { class: 'mono gh-state', style: `color:var(--${c.busy ? 'cyan' : 'red'})`, text: c.busy ? 'Copying…' : 'Didn\'t work' })));
    const zips = (d.zips || []).map((z) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'ellipsis', style: 'display:block', text: z.name }), h('div', { class: 'meta', text: `Came in ${ago(z.at)} · not in a repo yet` })), h('span', { class: 'btns' }, h('button', { class: 'btn small primary', type: 'button', text: 'Open', 'aria-label': `Open ${z.name}`, onclick: () => zipSheet({ id: z.id, after: load }) }))));
    const rest = (all ? d.rest : d.rest.slice(0, 6)).map((r) => h('div', { class: 'li gh-row' },
      h('div', { class: 'grow', style: 'min-width:0' },
        h('div', { class: 'gh-title' }, openRepo(r, repoName(r)), lock(r)),
        h('div', { class: 'gh-meta meta' }, buildNote(r.build, r.name, load), h('span', { class: 'ellipsis', text: [r.pushedAt ? `Pushed ${ago(r.pushedAt)}` : '', r.open ? `${r.open} open` : '', r.about].filter(Boolean).join(' · ') }))),
      d.folder.writable ? h('span', { class: 'btns' }, twoStep('Copy to server', `Copy ${repoName(r)}?`, async () => { await gitAct({ what: 'clone', name: r.name }); await load(); }, 'btn small gh-copy')) : null));
    const more = d.rest.length > 6 ? h('button', { class: 'ha-morebtn', type: 'button', text: all ? 'Show fewer' : `Show all ${d.rest.length}` }) : null;
    if (more) more.addEventListener('click', () => { all = !all; draw(last); });
    fetchAll.hidden = !d.server.some((r) => r.remote);
    refill(body, [d, all], d.error ? h('p', { class: 'err-line', text: d.error }) : null,
      zips.length ? h('div', { class: 'divided' }, zips) : null,
      h('div', { 'data-part': 'copies' }, h('div', { class: 'gh-headslot' }),
        !d.folder.there ? h('p', { class: 'meta warn-text' }, 'SignalBox can\'t find its repos folder. ', h('a', { href: 'https://signalbox.site/docs/services/github/', target: '_blank', rel: 'noopener noreferrer', text: 'How to set it up ↗' }))
          : [!d.folder.writable ? h('p', { class: 'meta warn-text', text: 'SignalBox can\'t write in the repos folder. On the server, make user 10001 its owner.' }) : null,
            mine.length || copying.length ? h('div', { class: 'divided' }, mine, copying) : h('p', { class: 'meta', text: 'Nothing here yet. Copy a repo from the list below.' })]),
      d.rest.length ? h('div', { class: 'gh-rest', 'data-part': 'lists' }, h('p', { class: 'lbl', text: d.server.length ? 'Only on GitHub' : 'On GitHub' }), h('div', { class: 'divided' }, rest), more) : null,
      h('div', { class: 'btns gh-tools' }, h('button', { class: 'btn small', type: 'button', text: 'New repo', onclick: () => newRepo(load) }), h('button', { class: 'btn small', type: 'button', text: 'Import zip', onclick: () => zipSheet({ after: load }) }), d.folder.writable ? h('button', { class: 'btn small', type: 'button', text: 'Copy another repo', onclick: () => copyByName(load) }) : null));
    // Made once and moved, so pressing Fetch all isn't undone by a redraw
    const slot = body.querySelector('.gh-headslot');
    if (slot && head.parentElement !== slot) slot.replaceChildren(head);
  }
  async function load() {
    // Not while someone's about to confirm a push or a copy: a redraw would take the button away
    if (body.querySelector('.btn.warn')) return;
    try { const d = await api('/github'); if (!body.querySelector('.btn.warn')) draw(d); } catch (err) { if (!last) clear(body, h('p', { class: 'err-line', text: err.message })); }
  }
  every(20000, load);
}

/** A small window that asks for a few things. fields: [key, label, { value, placeholder, check, options, big, need }]; send(values) says if it worked. */
function askGit({ title, hint, fields, yes, send }) {
  const els = fields.map(([k, label, o = {}]) => {
    const el = o.check ? h('input', { type: 'checkbox', checked: o.value ? '' : null }) : o.options ? h('select', { class: 'input' }, o.options.map(([v, t]) => h('option', { value: v, text: t }))) : h(o.big ? 'textarea' : 'input', { class: 'input', ...(o.big ? { rows: 3 } : { type: 'text' }), placeholder: o.placeholder || '', maxlength: o.big ? 5000 : 200, autocomplete: 'off', autocapitalize: o.big ? null : 'off', spellcheck: o.big ? null : 'false' });
    if (!o.check && o.value) el.value = o.value;
    return { k, el, o, row: o.check ? h('label', { class: 'gh-check' }, el, h('span', { text: label })) : h('label', { class: 'gh-field' }, h('span', { class: 'lbl', text: label }), el) };
  });
  const go = h('button', { class: 'btn primary', type: 'submit', text: yes });
  const cancel = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
  const form = h('form', { class: 'stack' }, h('h2', { text: title }), hint ? h('p', { class: 'hint', text: hint }) : null, els.map((x) => x.row), h('div', { class: 'btns' }, go, cancel));
  const dlg = h('dialog', { class: 'sheet code-sheet', 'aria-label': title }, form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const empty = els.find((x) => x.o.need && !x.el.value.trim());
    if (empty) { empty.el.focus(); return; }
    busy(go, true, yes);
    const ok = await send(Object.fromEntries(els.map((x) => [x.k, x.o.check ? x.el.checked : x.el.value.trim()])));
    if (ok) dlg.close(); else busy(go, false, yes);
  });
  cancel.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => takeAway(dlg));
  document.body.append(dlg);
  dlg.showModal();
  if (els[0]) els[0].el.focus();
}
const newRepo = (after, dir) => askGit({ title: dir ? 'Put it on GitHub' : 'New repo', yes: 'Make it', hint: dir ? 'Makes a repo on GitHub and pushes this one to it.' : 'Makes a repo on GitHub, with a copy on your server.',
  fields: [['name', 'Name', { need: true, value: dir ? dir.split('/').pop() : '' }], ['about', 'Description (optional)'], ['public', 'Anyone can see it', { check: true }]],
  send: async (v) => { const r = await gitAct({ what: 'create', ...(dir ? { dir } : {}), ...v }); if (r) await after(); return r; } });
const copyByName = (after) => askGit({ title: 'Copy another repo', yes: 'Copy to server', hint: 'Any repo on GitHub that your token can read, also somebody else\'s.', fields: [['name', 'Address, or owner/name', { need: true, placeholder: 'https://github.com/owner/name' }]],
  send: async (v) => { const r = await gitAct({ what: 'clone', name: v.name }); if (r) await after(); return r; } });

/** Puts a zip in a repo: pick it (or take one that was shared), see what changes, then commit, push and tag in one go. */
async function zipSheet({ id = '', dir = '', after = () => {} } = {}) {
  const close = h('button', { class: 'btn small', type: 'button', text: 'Done' });
  const body = h('div', { class: 'gh-body gh-zip' }, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const dlg = h('dialog', { class: 'sheet gh-sheet', 'aria-label': 'Import zip' }, h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// GitHub' }), h('h2', { text: 'Import zip' })), close), body);
  let turn = 0;
  let sending = false;
  let want = dir ? `d:${dir}` : ''; // the repo that was chosen: d:folder on the server, n:name on GitHub, or nothing yet
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { turn++; takeAway(dlg); after(); });
  document.body.append(dlg);
  dlg.showModal();
  const post = (path, b) => api(path, { method: 'POST', body: b });
  const bad = (text) => h('p', { class: 'err-line', text });
  const spin = (text) => h('p', { class: 'muted', role: 'status' }, rolling(), ` ${text}`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const repoPick = (card, none) => {
    const sel = h('select', { class: 'input' }, h('option', { value: '', text: none }),
      (card.server || []).length ? h('optgroup', { label: 'On your server' }, card.server.filter((r) => !r.broken).map((r) => h('option', { value: `d:${r.dir}`, text: repoName(r) }))) : null,
      (card.rest || []).length && card.folder.writable ? h('optgroup', { label: 'On GitHub (copied to your server first)' }, card.rest.map((r) => h('option', { value: `n:${r.name}`, text: repoName(r) }))) : null);
    if ([...sel.options].some((o) => o.value === want)) sel.value = want;
    return sel;
  };
  const throwAway = () => { const b = h('button', { class: 'btn danger', type: 'button', text: 'Throw the zip away' }); b.addEventListener('click', async () => { busy(b, true); if (await gitAct({ what: 'zipforget', id })) dlg.close(); else busy(b, false); }); return b; };
  const goesIn = (sel) => h('label', { class: 'gh-field' }, h('span', { class: 'lbl', text: 'Goes in' }), sel);

  async function upload(f, bar) {
    const mine = ++turn;
    const u = await post('/github/zip', { name: f.name, size: f.size });
    for (let at = 0; at < f.size; at += u.part) {
      for (let tries = 0; ; tries++) {
        if (mine !== turn) return '';
        try {
          const res = await fetch(`/api/github/zip/${u.id}/part?at=${at}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-SignalBox': '1', 'Content-Type': 'application/octet-stream' }, body: f.slice(at, at + u.part) });
          if (res.ok) break;
          const d = await res.json().catch(() => ({}));
          throw Object.assign(new Error(d.error || `Error ${res.status}`), { final: res.status !== 409 && res.status < 500 });
        } catch (err) {
          if (err.final || tries >= 4) throw new Error(err instanceof TypeError ? 'The connection dropped' : err.message);
          await wait(1000 * 2 ** tries);
        }
      }
      bar.style.width = `${Math.round(Math.min(1, (at + u.part) / f.size) * 100)}%`;
    }
    return u.id;
  }

  async function pick(error = '') {
    const mine = ++turn;
    id = '';
    const [card, key] = await Promise.all([api('/github').catch(() => ({})), api('/github/zipkey').catch(() => ({ key: null }))]);
    if (mine !== turn) return;
    const file = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true, 'aria-label': 'Zip file' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      const bar = h('i', { style: 'width:0%' });
      clear(body, h('p', { class: 'ellipsis', text: f.name }), h('div', { class: 'bar' }, bar), h('p', { class: 'meta', role: 'status', text: 'Sending it to your server…' }));
      try { const got = await upload(f, bar); if (got) { id = got; choose(); } } catch (err) { pick(err.message); }
    });
    const zips = card.zips || [];
    const sel = repoPick(card, 'The repo that matches the zip');
    const hint = h('p', { class: 'meta' });
    const say = () => { hint.textContent = sel.value ? `The files go in ${sel.selectedOptions[0].text}. You see what changes before anything is committed.` : 'SignalBox looks for the repo with the same files, and shows you which one before anything is committed.'; };
    sel.addEventListener('change', () => { want = sel.value; say(); });
    say();
    clear(body, error ? bad(error) : null, h('p', { class: 'muted', text: 'Puts the files from a zip in one of your repos.' }), goesIn(sel), hint,
      h('div', { class: 'btns' }, file, h('button', { class: 'btn primary', type: 'button', text: 'Pick a zip', onclick: () => file.click() })),
      zips.length ? h('section', { class: 'gh-part' }, h('h3', { class: 'lbl', text: 'Already here' }), h('div', { class: 'divided' }, zips.map((z) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'ellipsis', style: 'display:block', text: z.name }), h('span', { class: 'meta', text: `Came in ${ago(z.at)}` })),
        h('span', { class: 'btns' }, h('button', { class: 'btn small', type: 'button', text: 'Open', onclick: () => { id = z.id; choose(); } }), twoStep('Throw away', 'Throw it away?', async () => { await gitAct({ what: 'zipforget', id: z.id }); await pick(); })))))) : null,
      shareHelp(key.key));
  }

  async function choose() {
    const mine = ++turn;
    clear(body, spin('Opening the zip…'));
    let z;
    let card;
    try { [z, card] = await Promise.all([api(`/github/zip/${id}`), api('/github')]); } catch (err) { if (mine === turn) pick(err.message); return; }
    if (mine !== turn) return;
    const under = h('div', { class: 'gh-zipbody' });
    const sel = repoPick(card, 'Pick a repo');
    if (!sel.value && z.dir && card.server.some((r) => r.dir === z.dir)) sel.value = `d:${z.dir}`;
    const go = () => { const v = sel.value; if (!v) { turn++; clear(under, h('div', { class: 'btns' }, throwAway())); return; } look(v, under, sel); };
    sel.addEventListener('change', () => { want = sel.value; go(); });
    clear(body, h('div', { class: 'gh-ziphead' }, h('b', { class: 'ellipsis', text: z.name }), h('button', { class: 'btn small ghost', type: 'button', text: 'Another zip', onclick: () => { if (!sending) pick(); } })), goesIn(sel), under);
    go();
  }

  /** The repo has to be on the server first */
  async function bring(name, mine) {
    const r = await post('/github/act', { what: 'clone', name });
    for (let last = !r.running; ; last = false) {
      const c = await api('/github');
      const got = c.server.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (got) return got.dir;
      const failed = c.clones.find((x) => x.error && x.dir === name.split('/')[1].replace(/^\.+/, ''));
      if (failed || last) throw new Error(failed ? failed.error : 'The copy didn\'t work');
      if (mine !== turn) return '';
      await wait(3000);
    }
  }

  async function look(v, under, sel) {
    const mine = ++turn;
    let p;
    try {
      let at = v.slice(2);
      if (v[0] === 'n') { clear(under, spin('Copying the repo to your server…')); at = await bring(at, mine); if (mine !== turn) return; sel.selectedOptions[0].value = `d:${at}`; want = sel.value; }
      clear(under, spin('Looking at what changes…'));
      p = await post('/github/act', { what: 'zipplan', id, dir: at });
    } catch (err) {
      if (mine === turn) clear(under, bad(err.message), h('div', { class: 'btns' }, h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: () => look(sel.value, under, sel) }), throwAway()));
      return;
    }
    if (mine === turn) show(p, under, sel);
  }

  function show(p, under, sel) {
    const files = (label, l, cls) => (l.n ? h('details', { class: `gh-list ${cls}` }, h('summary', null, h('b', { text: String(l.n) }), ` ${label}`), h('div', { class: 'mono' }, l.files.map((f) => h('div', { class: 'gh-path', text: f })), l.n > l.files.length ? h('div', { class: 'meta', text: `and ${l.n - l.files.length} more` }) : null)) : null);
    const check = (text, on) => { const el = h('input', { type: 'checkbox', checked: on ? '' : null }); el.addEventListener('change', paint); return { el, row: h('label', { class: 'gh-check' }, el, h('span', { text })) }; };
    const text = h('textarea', { class: 'input', rows: 2, maxlength: 5000, 'aria-label': 'Commit message', placeholder: 'What did you change?' });
    text.value = p.message;
    const remove = check(`Also delete the ${count(p.missing.n, 'file')} that ${p.missing.n === 1 ? 'isn\'t' : 'aren\'t'} in the zip`, false);
    const secrets = check(`Also add ${p.secret.join(', ')}. ${p.secret.length === 1 ? 'It' : 'They'} may hold a password.`, false);
    const push = check(`Push ${p.branch} to GitHub`, true);
    const tag = h('input', { class: 'input', type: 'text', maxlength: 200, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'No tag', 'aria-label': 'Tag (optional)' });
    tag.value = p.tag;
    const go = h('button', { class: 'btn primary', type: 'button' });
    const out = h('div');
    const doPush = () => p.remote && push.el.checked;
    const n = () => p.added.n + p.changed.n - (secrets.el.checked ? 0 : p.secret.length) + (remove.el.checked ? p.missing.n : 0);
    const tagRow = h('label', { class: 'gh-field' }, h('span', { class: 'lbl', text: 'Tag it (optional)' }), tag);
    const same = h('p', { class: 'gh-same', role: 'status' });
    const rest = h('div', null, h('label', { class: 'gh-field' }, h('span', { class: 'lbl', text: 'Message' }), text), p.remote ? push.row : null, tagRow);
    function paint() {
      const t = tag.value.trim();
      const none = !n();
      same.hidden = !none;
      if (none) same.textContent = `${p.secret.length ? `Apart from ${p.secret.join(', ')}, ` : ''}${p.repo.split('/').pop()} already has everything in this zip, so there's nothing to commit.${p.missing.n ? ` It also has ${count(p.missing.n, 'file')} that ${p.missing.n === 1 ? 'isn\'t' : 'aren\'t'} in the zip.` : ''}`;
      rest.hidden = none;
      go.hidden = none;
      tagRow.hidden = !doPush();
      go.textContent = !doPush() ? 'Commit' : t ? 'Commit, push and tag' : 'Commit and push';
      go.disabled = sending || !text.value.trim() || !n();
    }
    for (const el of [text, tag]) el.addEventListener('input', paint);
    go.addEventListener('click', async () => {
      const t = doPush() ? tag.value.trim() : '';
      const message = text.value.trim();
      sending = true;
      sel.disabled = true;
      under.inert = true;
      busy(go, true, 'Committing…');
      const act = async (b) => { const r = await post('/github/act', { dir: p.repo, ...b }); if (r.running) { let s; do { await wait(2000); s = (await api(`/github/repo?${new URLSearchParams({ dir: p.repo })}`)).local; } while (s.busy); if (s.error) throw new Error(s.error); } return r; };
      let did = '';
      try {
        await act({ what: 'zip', id, plan: p.plan, message, remove: remove.el.checked, secrets: secrets.el.checked });
        did = 'Committed';
        if (doPush()) { go.textContent = 'Pushing…'; await act({ what: 'push' }); did = 'Committed and pushed'; }
        if (t) { go.textContent = 'Tagging…'; await act({ what: 'tag', name: t, message, push: true }); did = `Committed, pushed and tagged ${t}`; }
        toast(did);
        dlg.close();
      } catch (err) {
        if (did) { toast(did === 'Committed' ? 'Committed, but not pushed' : 'Pushed, but not tagged', err.message, 'err'); dlg.close(); } else { busy(go, false); clear(out, bad(err.message)); }
      }
      sending = false;
      sel.disabled = false;
      under.inert = false;
      if (dlg.isConnected) paint();
    });
    clear(under, p.few ? h('p', { class: 'warn-text', text: 'Hardly any of these files are in this repo already. Is it the right one?' }) : null,
      [same, p.added.n || p.changed.n || p.missing.n || p.ignored.n ? h('div', { class: 'gh-lists' }, files(p.added.n === 1 ? 'new file' : 'new files', p.added, 'add'), files(p.changed.n === 1 ? 'changed file' : 'changed files', p.changed, 'chg'), files('not in the zip', p.missing, 'mis'), files('left out by .gitignore', p.ignored, 'ign')) : null,
        p.links ? h('p', { class: 'meta', text: `${count(p.links, 'link')} in the zip ${p.links === 1 ? 'is' : 'are'} left out.` }) : null,
        p.missing.n ? remove.row : null, p.secret.length ? secrets.row : null, rest, out, h('div', { class: 'btns' }, go, throwAway())]);
    paint();
  }

  /** How to send a zip here from the iPhone's Share button. A web app can't be in that list, but a Shortcut can. */
  function shareHelp(key) {
    const box = h('div', { class: 'gh-token-in' });
    const copy = (label, v) => h('div', { class: 'gh-copyline' }, h('span', { class: 'lbl', text: label }), h('button', { class: 'btn small mono ellipsis', type: 'button', title: 'Copy', text: v, 'aria-label': `Copy ${label}`, onclick: async () => { if (await copyText(v)) toast('Copied'); } }));
    const make = async () => { try { const r = await post('/github/zipkey', {}); draw({ at: Date.now(), used: 0 }, r.key); } catch (err) { toast('That didn\'t work', err.message, 'err'); } };
    const steps = (secret) => h('ol', { class: 'gh-steps' },
      h('li', null, 'Open the Shortcuts app, press + and name it “Send to SignalBox”.'),
      h('li', null, 'Press the i at the bottom, turn on Show in Share Sheet and press Done.'),
      h('li', null, 'At the top it says it receives input from the Share Sheet. Tap the kinds of input and leave only Files on.'),
      h('li', null, 'Add the action Get Contents of URL, with this address. If the Shortcuts app put Shortcut Input in the address, take that out first.', copy('Address', `${location.origin}/api/import`)),
      h('li', null, 'Open the action\'s options. Set Method to POST, and add a header:', copy('Key', 'Authorization'), copy('Text', secret ? `Bearer ${secret}` : 'Bearer …')),
      h('li', null, 'Set Request Body to File, and pick Shortcut Input for the file. This is the only place it goes.'),
      h('li', null, 'Add the action Show Notification with Contents of URL, so you see whether it worked.'));
    function draw(k, secret = '') {
      clear(box, h('p', { class: 'hint', text: 'iPhones don\'t let a web app into the Share menu, but a Shortcut can be there. The one you make here sends a zip to SignalBox. After that you pick the repo and look at the changes here, like with any other zip.' }),
        secret ? [h('p', { class: 'hint warn-text', text: 'Copy the key now. SignalBox doesn\'t show it again.' }), steps(secret)] : k ? h('p', { class: 'meta', text: `There's a key from ${ago(k.at)}, ${k.used ? `last used ${ago(k.used)}` : 'not used yet'}.` }) : null,
        h('p', { class: 'hint', text: 'The key can only drop off a zip. It can\'t see your repos, commit or push.' }),
        h('div', { class: 'btns' }, k ? twoStep('Make a new key', 'Replace the old key?', make) : h('button', { class: 'btn small', type: 'button', text: 'Make a key', onclick: make }), k ? twoStep('Turn it off', 'Turn the key off?', async () => { try { toast((await post('/github/zipkey', { off: true })).message); draw(null); } catch (err) { toast('That didn\'t work', err.message, 'err'); } }) : null));
    }
    draw(key);
    return h('details', { class: 'gh-token' }, h('summary', { text: 'Send zips from the iPhone\'s Share button' }), box);
  }

  if (id) choose(); else pick();
}

/** What changed in a file: added lines green, removed ones red. With `pick`, a tap on a line takes it in or out of the commit. */
function diffView(d, pick) {
  if (d.big) return h('p', { class: 'meta', text: 'This file is too big to show.' });
  if (d.binary) return h('p', { class: 'meta', text: 'Not a text file, so there\'s nothing to show.' });
  if (!d.hunks.length) return h('p', { class: 'meta', text: d.kind === 'new' ? 'An empty file.' : 'Nothing in the text changed.' });
  return h('div', { class: 'gh-diff', role: 'group', 'aria-label': `Changes in ${d.path}` }, d.hunks.map((k) => {
    let a = k.old;
    let b = k.now;
    return h('div', { class: 'gh-hunk' }, h('div', { class: 'gh-hh', text: `Line ${k.now}${k.title ? ` · ${k.title}` : ''}` }), k.lines.map((l) => {
      const no = l.t === '-' ? a++ : l.t === '\\' ? '' : b++;
      if (l.t === ' ') a++;
      const cls = `gh-l${l.t === '+' ? ' add' : l.t === '-' ? ' del' : l.t === '\\' ? ' note' : ''}`;
      const inner = [h('span', { class: 'no', text: String(no) }), h('span', { class: 'sg', text: l.t === '\\' ? '' : l.t }), h('code', { text: l.s || ' ' })];
      if (!pick || l.n == null) return h('div', { class: cls }, inner);
      const el = h('button', { class: cls, type: 'button', 'aria-pressed': String(pick.has(l.n)), 'aria-label': `${l.t === '+' ? 'Added' : 'Removed'}: ${l.s}` }, inner);
      el.addEventListener('click', () => { const on = !pick.has(l.n); pick.set(l.n, on); el.setAttribute('aria-pressed', String(on)); });
      return el;
    }));
  }), d.cut ? h('p', { class: 'meta', text: 'There\'s more, but this is as much as fits here.' }) : null);
}

/** One repo in its own window. A copy on the server has everything a Git app does; one that's only on GitHub has its builds and pull requests. */
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** 125 s as "2m 5s" */
const took = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; };
const BY = { push: 'A push', pull_request: 'A pull request', schedule: 'Its schedule', workflow_dispatch: 'Hand', release: 'A release' };
/** One build: how each job is doing, what went wrong, and stopping it or running it again. b: the build as a list has it. */
function buildSheet(repo, b, after) {
  let d = null;
  let timer = 0;
  let off = 0; // how far this device's clock is from the server's
  let changed = false;
  const rows = new Map();
  const line = h('p', { class: 'gh-now', 'aria-live': 'polite' });
  const facts = h('div', { class: 'gh-facts' });
  const jobsBox = h('div', { class: 'divided' });
  const files = h('div', { class: 'gh-part', hidden: true });
  const btns = h('div', { class: 'btns gh-tools' });
  const err = h('div');
  const dlg = h('dialog', { class: 'sheet gh-sheet gh-build-sheet', 'aria-label': `Build ${b.title || b.name}` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow', style: 'min-width:0' }, h('p', { class: 'lbl ellipsis', text: `// ${repo}` }), h('h2', { class: 'ellipsis', text: b.title || b.name })), h('button', { class: 'btn small', type: 'button', text: 'Done', onclick: () => dlg.close() })),
    line, facts, err, jobsBox, files, btns);
  const now = () => Date.now() - off;
  const live = (x) => x.state === 'running' || x.state === 'waiting';
  const time = (x) => (x.from ? took((x.to || now()) - x.from) : '');
  const mark = (x) => (x.state === 'running' ? h('span', { class: 'spin', 'aria-hidden': 'true' }) : h('span', { class: `dot${x.state === 'waiting' ? ' off' : BUILD[x.state][0]}`, 'aria-hidden': 'true' }));
  const says = (x) => { const t = time(x); return x.state === 'running' ? `Running${t ? ` for ${t}` : ''}` : x.state === 'ok' ? `Passed${t ? ` in ${t}` : ''}` : x.state === 'failed' ? `${cap(x.result)}${t ? ` after ${t}` : ''}` : cap(x.result); };

  function jobRow(id) {
    let j;
    let logged = false;
    const dot = h('span', { class: 'gh-mark' });
    const name = h('b', { class: 'ellipsis' });
    const sub = h('span', { class: 'meta ellipsis' });
    const steps = h('div', { class: 'gh-steplist' });
    const log = h('div');
    const under = h('div', { class: 'gh-under', hidden: true }, steps, log);
    const head = h('button', { class: 'li gh-bopen', type: 'button', 'aria-expanded': 'false', onclick: () => open(under.hidden) }, dot, h('span', { class: 'grow' }, name, sub), h('span', { class: 'gh-chev', 'aria-hidden': 'true', text: '›' }));
    function open(yes) { under.hidden = !yes; head.setAttribute('aria-expanded', String(yes)); if (yes) { tick(); offerLog(); } }
    function offerLog() {
      if (logged || !j || live(j) || j.result === 'skipped') return;
      logged = true;
      if (j.state === 'failed') readLog();
      else clear(log, h('div', { class: 'btns gh-tools' }, h('button', { class: 'btn small', type: 'button', text: 'Show the log', onclick: readLog })));
    }
    async function readLog() {
      clear(log, h('p', { class: 'meta', text: 'Getting the log…' }));
      let x;
      try { x = await api(`/github/joblog?${new URLSearchParams({ name: repo, job: id })}`); } catch (e) { clear(log, h('p', { class: 'err-line', text: e.message }), h('div', { class: 'btns gh-tools' }, h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: readLog }))); return; }
      const bad = /^\s*(not ok\b|✖|✗|Error:|\w*Error\b|FAIL|npm ERR!|npm error)/;
      const pre = h('div', { class: 'gh-log', tabindex: '0', role: 'region', 'aria-label': `Log of ${j.name}` }, x.lines.map((t) => h('div', { class: bad.test(t) ? 'bad' : null, text: t || ' ' })));
      const all = `${repo} · ${d.title} · ${j.name}${x.step ? ` · ${x.step}` : ''}\n\n${x.lines.join('\n')}`;
      clear(log, h('div', { class: 'gh-loghead' }, h('span', { class: 'meta grow', text: x.step ? `“${x.step}” ${x.more ? `went wrong. The last ${x.lines.length} lines:` : 'went wrong:'}` : x.more ? `The last ${x.lines.length} lines of the log:` : 'The log:' }),
        h('button', { class: 'btn small', type: 'button', text: 'Copy', 'aria-label': 'Copy the log', onclick: async () => { if (await copyText(all)) toast('Copied'); } })), x.lines.length ? pre : h('p', { class: 'meta', text: 'It\'s empty.' }));
      pre.scrollTop = pre.scrollHeight;
    }
    const tick = () => {
      const at = j.state === 'running' ? j.steps.find((s) => s.state === 'running') : null;
      const text = `${says(j)}${at ? ` · ${at.name}` : ''}`;
      if (sub.textContent !== text) sub.textContent = text;
      if (!under.hidden) j.steps.forEach((s, i) => { const el = steps.children[i] && steps.children[i].lastChild; const t = s.state === 'waiting' ? '' : s.state === 'other' ? cap(s.result) : time(s); if (el && el.textContent !== t) el.textContent = t; });
    };
    return { el: h('div', { class: 'gh-job' }, head, under), tick, update(x) {
      const first = !j;
      const was = j && j.state;
      j = x;
      name.textContent = j.name;
      if (was !== j.state) clear(dot, mark(j));
      refill(steps, j.steps.map((s) => [s.name, s.state]), j.steps.map((s) => h('div', { class: 'gh-step' }, h('span', { class: 'gh-mark' }, mark(s)), h('span', { class: 'grow', text: s.name }), h('span', { class: 'mono meta' }))));
      if (j.state === 'failed' && (first || was !== 'failed')) open(true); else if (!under.hidden) offerLog();
      tick();
    } };
  }
  const act = async (body) => { const r = await gitAct({ name: repo, id: b.id, ...body }); if (r) { changed = true; await new Promise((ok) => { setTimeout(ok, 1500); }); } await load(); };
  function draw() {
    const jobs = d.jobs;
    const done = jobs.filter((j) => !live(j)).length;
    const [cls, color] = { ok: ['', 'green'], failed: ['', 'red'], running: ['', 'amber'], waiting: ['', 'amber'], other: ['', 'muted'] }[d.state];
    refill(line, [d.state, d.result, done, jobs.length], h('b', { class: cls, style: `color:var(--${color})`, text: cap(d.result) }), live(d) && jobs.length ? ` · ${done} of ${count(jobs.length, 'job')} done` : '');
    const web = `${d.url.split('/actions/')[0]}/commit/${d.sha}`;
    const fact = (label, ...v) => h('div', null, h('span', { class: 'lbl', text: label }), h('span', { class: 'gh-fact' }, v));
    refill(facts, [d.attempt, d.from, ago(d.from), d.sha], fact('Build', `${d.name} #${d.number}${d.attempt > 1 ? `, try ${d.attempt}` : ''}`), fact('Time', h('span', { 'data-time': '' })),
      fact('Started', cap(ago(d.from))), fact('Started by', [d.by, BY[d.event] && `(${BY[d.event].toLowerCase()})`].filter(Boolean).join(' ')), fact(/^v?\d+\./.test(d.on) ? 'Tag' : 'Branch', d.on), fact('Commit', h('a', { class: 'mono', href: web, target: '_blank', rel: 'noopener noreferrer', text: d.sha.slice(0, 7) }), ` ${d.message}`));
    for (const [id, r] of rows) if (!jobs.some((j) => j.id === id)) { r.el.remove(); rows.delete(id); }
    for (const j of jobs) { if (!rows.has(j.id)) { rows.set(j.id, jobRow(j.id)); jobsBox.append(rows.get(j.id).el); } rows.get(j.id).update(j); }
    files.hidden = !d.files.length;
    refill(files, d.files, h('p', { class: 'lbl', text: 'Files it made' }), h('div', { class: 'divided' }, d.files.map((f) => h('div', { class: 'li gh-row' }, h('span', { class: 'grow gh-path', text: f.name }), h('span', { class: 'meta', text: f.gone ? 'Gone from GitHub' : fmtBytes(f.size) })))));
    if (!btns.querySelector('.btn.warn') || btns.dataset.state !== d.state) {
      btns.dataset.state = d.state;
      refill(btns, [d.state, d.attempt], live(d) ? twoStep('Cancel build', 'Stop this build?', () => act({ what: 'stopbuild' }), 'btn small danger') : null,
        d.state === 'failed' ? twoStep('Run failed jobs again', 'Start them again?', () => act({ what: 'rerun', failed: true }), 'btn small primary') : null,
        live(d) ? null : twoStep('Run again', 'Start the whole build again?', () => act({ what: 'rerun' })),
        h('a', { class: 'btn small', href: d.url, target: '_blank', rel: 'noopener noreferrer', text: 'On GitHub ↗' }));
    }
    tick();
  }
  function tick() {
    if (!d) return;
    const t = facts.querySelector('[data-time]');
    const text = time(d);
    if (t && t.textContent !== text) t.textContent = text;
    for (const r of rows.values()) r.tick();
  }
  async function load() {
    clearTimeout(timer);
    try {
      const x = await api(`/github/build?${new URLSearchParams({ name: repo, id: b.id })}`);
      if (!dlg.isConnected) return;
      if (d && d.state !== x.state) changed = true;
      d = x;
      if (x.now) off = Date.now() - x.now;
      clear(err);
      draw();
    } catch (e) { if (!dlg.isConnected) return; clear(err, h('p', { class: 'err-line', text: e.message })); }
    clearTimeout(timer);
    timer = setTimeout(again, !d || live(d) ? 6000 : 30000);
  }
  const again = () => { if (document.hidden) timer = setTimeout(again, 3000); else load(); };
  const clock = setInterval(() => { if (d && live(d) && !document.hidden) tick(); }, 1000);
  dlg.addEventListener('close', () => { clearTimeout(timer); clearInterval(clock); takeAway(dlg); if (changed && after) after(); });
  clear(line, 'Loading…');
  document.body.append(dlg);
  dlg.showModal();
  load();
}
async function repoSheet(which, after) {
  const title = h('h2', { class: 'ellipsis', text: (which.dir || which.name).split('/').pop() });
  const sub = h('p', { class: 'lbl', text: '// GitHub' });
  const close = h('button', { class: 'btn small', type: 'button', text: 'Done' });
  const now = h('div', { class: 'gh-now' });
  const body = h('div', { class: 'gh-body' }, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const dir = which.dir;
  let tab = 'changes';
  const tabs = dir ? segTabs([['changes', 'Changes'], ['history', 'History'], ['branches', 'Branches'], ['tags', 'Tags'], ['hub', 'GitHub']], tab, (v) => { tab = v; dlg.scrollTop = 0; show(); }) : null;
  if (tabs) tabs.el.classList.add('gh-tabs');
  const dlg = h('dialog', { class: 'sheet gh-sheet', 'aria-label': title.textContent }, h('div', { class: 'sheet-head' }, h('div', { class: 'grow', style: 'min-width:0' }, sub, title), close), now, tabs ? tabs.el : null, body);
  let timer = null;
  close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => { clearTimeout(timer); takeAway(dlg); after(); });
  document.body.append(dlg);
  dlg.showModal();

  let d = null; // the repo's state, builds and pull requests
  let refs = null; // branches, tags, put aside
  let turn = 0; // only the newest answer is drawn
  const look = (what, q = {}) => api(`/github/${what}?${new URLSearchParams({ dir, ...q })}`);
  const part = (name, ...kids) => h('section', { class: 'gh-part' }, name ? h('h3', { class: 'lbl', text: name }) : null, kids);
  const btn = (label, fn, cls = 'btn small', aria) => { const b = h('button', { class: cls, type: 'button', text: label, 'aria-label': aria || null }); b.addEventListener('click', async () => { if (b.disabled) return; busy(b, true, '…'); try { await fn(); } finally { if (b.isConnected) busy(b, false, label); } }); return b; };
  const open = (label, fn, aria) => { const b = h('button', { class: 'btn small', type: 'button', text: label, 'aria-label': aria || null }); b.addEventListener('click', fn); return b; };
  /** Nothing can be pressed until fn is done: a press on what's about to be redrawn would be lost. */
  let held = 0;
  const hold = async (fn) => { held++; body.inert = true; try { return await fn(); } finally { if (!--held) body.inert = false; } };
  /** Does something to this copy, then shows how it is now. */
  const act = (what, x = {}) => hold(async () => { const r = await gitAct({ what, dir, ...x }); await load(); return r; });
  const ask = (o) => askGit({ ...o, send: async (v) => act(o.what, { ...(o.with || {}), ...v }) });
  const ext = (text, href) => h('a', { class: 'lbl', href, target: '_blank', rel: 'noopener noreferrer', text: `${text} ↗` });
  const hubUrl = () => (d.hub && d.hub.url) || (d.local && /^[\w.-]+\/[\w.-]+$/.test(d.local.name) ? `https://github.com/${d.local.name}` : '');

  /* --- Changes --- */
  let words = ''; // what's typed and ticked stays through a refresh
  let amending = false;
  const picked = new Map(); // path -> ticked or not
  const lines = new Map(); // path -> { id, on: Set, all } when only some lines are picked
  const opened = new Set(); // files whose changes are showing
  const KIND = { new: 'New', changed: 'Changed', deleted: 'Deleted', conflict: 'On both sides' };
  function conflictRows(r) {
    const files = r.files.filter((f) => f.kind === 'conflict');
    return part('Changed on both sides', h('p', { class: 'meta', text: 'The same lines changed in two places. Pick whose to keep for each file, or edit it.' }), h('div', { class: 'divided' }, files.map((f) => h('div', { class: 'li gh-row' }, h('span', { class: 'grow mono gh-path', text: f.path }), h('span', { class: 'btns' },
      twoStep('Keep mine', 'Keep mine?', () => act('settle', { path: f.path, keep: 'mine' })), twoStep('Keep theirs', 'Keep theirs?', () => act('settle', { path: f.path, keep: 'theirs' })),
      btn('Edit', async () => {
        let c;
        try { c = await look('conflict', { path: f.path }); } catch (err) { toast('That didn\'t work', err.message, 'err'); return; }
        if (c.text == null) { toast('This file can\'t be edited here', 'Pick one side.', 'err'); return; }
        const box = h('textarea', { class: 'input mono gh-edit', rows: 16, spellcheck: 'false', 'aria-label': f.path });
        box.value = c.text;
        const save = h('button', { class: 'btn primary', type: 'button', text: 'Save' });
        const no = h('button', { class: 'btn', type: 'button', text: 'Cancel' });
        const ed = h('dialog', { class: 'sheet gh-sheet', 'aria-label': `Edit ${f.path}` }, h('h2', { class: 'gh-path', text: f.path }), h('p', { class: 'hint', text: 'Your side is between <<<<<<< and =======, the other side is between ======= and >>>>>>>. Leave the text the way it should be, and take out those three marks.' }), box, h('div', { class: 'btns' }, save, no));
        save.addEventListener('click', async () => { busy(save, true, 'Saving…'); if (await act('settle', { path: f.path, text: box.value })) ed.close(); else busy(save, false, 'Save'); });
        no.addEventListener('click', () => ed.close());
        ed.addEventListener('close', () => takeAway(ed));
        document.body.append(ed);
        ed.showModal();
      }))))));
  }
  function changes(r) {
    const files = r.files.filter((f) => f.kind !== 'conflict');
    for (const m of [picked, lines]) for (const p of m.keys()) if (!files.some((f) => f.path === p)) m.delete(p);
    const go = h('button', { class: 'btn primary', type: 'submit' });
    const text = h('textarea', { class: 'input', rows: 2, maxlength: 5000, placeholder: 'What did you change?', 'aria-label': 'Commit message' });
    text.value = words;
    const some = (f) => { const l = lines.get(f.path); return l && l.on.size < l.all ? l : null; };
    const on = (f) => (some(f) ? some(f).on.size > 0 : picked.has(f.path) ? picked.get(f.path) : !f.secret);
    const chosen = () => files.filter(on);
    const boxes = new Map();
    const tools = h('span', { class: 'btns' });
    const paint = () => {
      const n = chosen().length;
      go.textContent = amending ? 'Change last commit' : `Commit ${count(n, 'file')}`;
      go.disabled = (!n && !amending) || !text.value.trim();
      for (const f of files) { const b = boxes.get(f.path); b.checked = on(f); b.indeterminate = !!some(f) && on(f); }
      tools.hidden = !n || !!r.midway;
    };
    text.addEventListener('input', () => { words = text.value; paint(); });
    const rows = files.map((f) => {
      const box = h('input', { type: 'checkbox', 'aria-label': f.path });
      boxes.set(f.path, box);
      const under = h('div', { class: 'gh-under', hidden: true });
      const name = h('button', { class: 'gh-open mono gh-path', type: 'button', 'aria-expanded': 'false', text: f.path });
      box.addEventListener('change', () => { picked.set(f.path, box.checked); if (lines.delete(f.path) && !under.hidden) draw(); paint(); });
      async function draw() {
        let x;
        try { x = await look('diff', { path: f.path }); } catch (err) { clear(under, h('p', { class: 'err-line', text: err.message })); return; }
        let pick = null;
        if (x.pick && !amending) {
          let l = lines.get(f.path);
          if (!l || l.id !== x.id) { l = { id: x.id, all: x.lines, on: new Set(on(f) ? Array.from({ length: x.lines }, (_, i) => i) : []) }; }
          pick = { has: (n) => l.on.has(n), set: (n, yes) => { if (yes) l.on.add(n); else l.on.delete(n); lines.set(f.path, l); picked.set(f.path, l.on.size > 0); if (l.on.size === l.all) lines.delete(f.path); paint(); } };
        }
        clear(under, pick ? h('p', { class: 'hint', text: 'Tap a line to leave it out of the commit.' }) : null, diffView(x, pick), f.kind === 'new' ? h('div', { class: 'btns' }, btn('Ignore this file', () => act('ignore', { path: f.path }))) : null);
      }
      const toggle = (yes) => { under.hidden = !yes; name.setAttribute('aria-expanded', String(yes)); if (yes) { opened.add(f.path); if (!under.firstChild) add(under, [h('p', { class: 'meta', text: 'Loading…' })]); draw(); } else opened.delete(f.path); };
      name.addEventListener('click', () => toggle(under.hidden));
      if (opened.has(f.path)) toggle(true);
      return h('div', { class: 'gh-file' }, h('div', { class: 'gh-frow' }, box, h('span', { class: 'grow' }, name), h('span', { class: `meta${f.secret ? ' warn-text' : ''}`, text: f.secret ? 'May hold a password' : KIND[f.kind] })), under);
    });
    const put = async (x) => { const l = chosen(); if (l.some(some)) toast('The whole files go', 'Putting aside and discarding don\'t work line by line.'); await act('aside', { files: l.map((f) => f.path), ...x }); };
    add(tools, [btn('Put aside', () => put({})), twoStep('Discard', 'Discard the ticked files?', () => put({ discard: true }))]);
    const form = h('form', null, h('div', { class: 'gh-files' }, rows), r.changed > r.files.length ? h('p', { class: 'meta', text: `and ${r.changed - r.files.length} more. Commit these first to see them.` }) : null,
      r.midway ? null : [text, h('div', { class: 'btns' }, go, amending ? btn('Never mind', async () => { amending = false; words = ''; show(); }, 'btn') : null, tools), h('p', { class: 'hint', text: amending ? 'The ticked files are added to your last commit.' : 'A commit stays on your server until you push it.' })]);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const l = chosen();
      const parts = l.filter(some).map((f) => ({ path: f.path, id: some(f).id, lines: [...some(f).on] }));
      const whole = l.filter((f) => !some(f)).map((f) => f.path);
      if (amending && parts.length) { toast('Tick whole files to change a commit', '', 'err'); return; }
      busy(go, true, 'Committing…');
      const done = await gitAct({ what: amending ? 'amend' : parts.length ? 'commitlines' : 'commit', dir, message: words, files: whole, ...(parts.length ? { parts } : {}) });
      if (done) { words = ''; amending = false; picked.clear(); lines.clear(); }
      await load();
    });
    paint();
    return part(files.length ? 'Changed on the server' : amending ? 'Your last commit' : null, form);
  }
  const waiting = (name, list, n, ...tools) => (list && list.length ? part(name, h('div', { class: 'divided' }, list.map((c) => h('div', { class: 'li gh-commit' }, h('span', { class: 'mono meta', text: c.id }), h('span', { class: 'grow ellipsis', title: c.title, text: c.title }), h('span', { class: 'mono meta', text: ago(c.at) })))), n > list.length ? h('p', { class: 'meta', text: `and ${n - list.length} more` }) : null, h('div', { class: 'btns gh-tools' }, tools)) : null);
  function changesTab(r) {
    const mayChange = r.outgoing.length > 0 && !r.midway && !r.conflicts;
    return [r.conflicts ? conflictRows(r) : null,
      r.files.some((f) => f.kind !== 'conflict') || amending ? changes(r) : r.conflicts || r.midway ? null : h('p', { class: 'meta gh-part', text: r.broken ? '' : 'No changed files.' }),
      !amending && !r.broken && !r.midway && !r.conflicts ? h('div', { class: 'btns gh-tools' }, open('Import zip', () => zipSheet({ dir, after: load }))) : null,
      waiting('To push', r.outgoing, r.waiting, mayChange && !amending ? [twoStep('Undo last commit', 'Undo it?', async () => { const x = await act('undo'); if (x && !words) { words = x.commitMessage || ''; show(); } }),
        btn('Change last commit', () => hold(async () => { try { const [c] = (await look('history')).commits; words = (await look('diff', { commit: c.id })).message; amending = true; show(); } catch (err) { toast('That didn\'t work', err.message, 'err'); } }))] : null),
      waiting('To pull', r.incoming, r.behind, r.ahead && r.behind && !r.midway ? twoStep('Merge', 'Merge GitHub\'s version?', () => act('merge')) : null),
      refs && refs.aside.length ? part('Put aside', h('div', { class: 'divided' }, refs.aside.map((x) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'ellipsis', style: 'display:block', title: x.title, text: x.title }), h('span', { class: 'meta', text: ago(x.at) })), h('span', { class: 'btns' }, btn('Bring back', () => act('bringback', { id: x.id })), twoStep('Delete', 'Delete for good?', () => act('dropaside', { id: x.id }))))))) : null];
  }

  /* --- History --- */
  let hist = [];
  let more = false;
  let from = ''; // another branch's history
  let commitOpen = '';
  async function historyTab(mine) {
    const x = await look('history', { branch: from });
    if (mine !== turn) return null;
    hist = x.commits;
    more = x.more;
    const list = h('div', { class: 'divided' });
    const branchPick = refs ? h('select', { class: 'input', 'aria-label': 'Branch' }, [['', refs.branch ? `${refs.branch} (where you are)` : 'Where you are'], ...[...refs.local.filter((b) => !b.current), ...refs.away].map((b) => [b.name, b.name])].map(([v, t]) => h('option', { value: v, text: t, selected: v === from ? '' : null }))) : null;
    if (branchPick) branchPick.addEventListener('change', () => { from = branchPick.value; commitOpen = ''; show(); });
    const next = btn('Show more', async () => { const y = await look('history', { branch: from, skip: String(hist.length) }).catch((err) => { toast('That didn\'t work', err.message, 'err'); return null; }); if (!y) return; const at = hist.length; hist.push(...y.commits); more = y.more; next.hidden = !more; add(list, y.commits.map((c, i) => row(c, at + i))); });
    next.hidden = !more;
    const names = () => (refs ? [...refs.local.filter((b) => !b.current), ...refs.away].map((b) => [b.name, b.name]) : []);
    function row(c, i) {
      const under = h('div', { class: 'gh-under', hidden: true });
      const name = h('button', { class: 'gh-open ellipsis', type: 'button', 'aria-expanded': 'false', title: c.title, text: c.title || '(no message)' });
      async function draw() {
        let x2;
        try { x2 = await look('diff', { commit: c.id }); } catch (err) { clear(under, h('p', { class: 'err-line', text: err.message })); return; }
        const rest = x2.message.slice(c.title.length).trim();
        const below = hist[i + 1];
        const can = !from && d.local.branch && !d.local.midway;
        clear(under, rest ? h('p', { class: 'gh-msg', text: rest }) : null, h('p', { class: 'mono meta', text: x2.id.slice(0, 10) }),
          h('div', { class: 'gh-files flat' }, x2.files.map((f) => {
            const u = h('div', { class: 'gh-under', hidden: true });
            const b = h('button', { class: 'gh-open mono gh-path', type: 'button', 'aria-expanded': 'false', text: f.path });
            b.addEventListener('click', async () => { u.hidden = !u.hidden; b.setAttribute('aria-expanded', String(!u.hidden)); if (u.hidden || u.firstChild) return; try { clear(u, diffView(await look('diff', { commit: c.id, path: f.path }))); } catch (err) { clear(u, h('p', { class: 'err-line', text: err.message })); } });
            return h('div', { class: 'gh-file' }, h('div', { class: 'gh-frow' }, h('span', { class: 'grow' }, b), h('span', { class: 'meta', text: KIND[f.kind] })), u);
          }), x2.more ? h('p', { class: 'meta', text: `and ${x2.more} more` }) : null),
          h('div', { class: 'btns gh-tools' },
            open('Tag', () => tagForm(c)), open('New branch here', () => ask({ what: 'branch', with: { commit: c.id }, title: 'New branch', yes: 'Make it', hint: `Starts at “${c.title}”.`, fields: [['name', 'Name', { need: true }], ...asideField()] })),
            can ? twoStep('Revert', 'Take it out again?', () => act('revert', { commit: c.id })) : null,
            !d.local.midway && names().length ? open('Copy to a branch', () => ask({ what: 'copyto', with: { commit: c.id }, title: 'Copy to a branch', yes: 'Copy', hint: 'Puts the same changes on another branch, and switches to it.', fields: [['name', 'Branch', { options: names() }]] })) : null,
            !d.local.midway && !(i === 0 && !from) ? twoStep('Look at this version', 'Show the files as they were?', () => act('switch', { commit: c.id, aside: true })) : null,
            can && i > 0 && hist[i - 1].here ? twoStep('Go back to here', `Undo the ${count(i, 'commit')} after it?`, () => act('resetto', { commit: c.id })) : null,
            can && c.here && i > 0 && hist[i - 1].here ? btn('Move up', () => act('rearrange', { commit: c.id, how: 'later' })) : null,
            can && c.here && below && below.here ? btn('Move down', () => act('rearrange', { commit: c.id, how: 'earlier' })) : null,
            can && c.here && below && below.here ? open('Join with the one below', () => ask({ what: 'rearrange', with: { commit: c.id, how: 'join' }, title: 'Join two commits', yes: 'Join them', fields: [['message', 'Message', { big: true, need: true, value: `${below.title}\n\n${c.title}` }]] })) : null,
            hubUrl() && !c.here ? ext('On GitHub', `${hubUrl()}/commit/${c.id}`) : null));
      }
      const toggle = (yes) => { under.hidden = !yes; name.setAttribute('aria-expanded', String(yes)); commitOpen = yes ? c.id : ''; if (yes) draw(); };
      name.addEventListener('click', () => toggle(under.hidden));
      if (commitOpen === c.id) toggle(true);
      return h('div', { class: 'li gh-c' }, h('div', { class: 'gh-title' }, name, c.tags.map((t) => h('span', { class: 'tag', text: t })), c.here ? h('span', { class: 'meta warn-text', text: 'Not on GitHub' }) : null), h('div', { class: 'meta', text: `${c.by} · ${ago(c.at)}` }), under);
    }
    add(list, hist.map(row));
    return [branchPick, hist.length ? list : h('p', { class: 'meta', text: 'Nothing committed yet.' }), h('div', { class: 'btns gh-tools' }, next)];
  }

  /* --- Branches --- */
  const asideField = () => (d.local.changed && !d.local.conflicts ? [['aside', 'Leave my changed files here (they\'re put aside)', { check: true }]] : []);
  const goTo = (what, x, text) => { if (!asideField().length) return btn(text, () => act(what, x)); return open(text, () => ask({ what, with: x, title: `${text}: ${x.name || `#${x.number}`}`, yes: text, hint: `You have ${count(d.local.changed, 'changed file')}. They come along, unless you put them aside.`, fields: asideField() })); };
  function branchesTab(r) {
    const cur = refs.branch;
    const url = hubUrl();
    const free = !r.midway && !r.conflicts;
    return [h('div', { class: 'btns gh-tools' }, free ? open('New branch', () => ask({ what: 'branch', title: 'New branch', yes: 'Make it', fields: [['name', 'Name', { need: true, placeholder: 'fix-the-thing' }], ['from', 'Starts from', { options: [['', cur || 'Where you are'], ...refs.local.filter((b) => !b.current).map((b) => [b.name, b.name])] }], ...asideField()] })) : null,
      url && r.upstream && refs.main && cur !== refs.main ? ext('Open a pull request', `${url}/compare/${encodeURIComponent(refs.main)}...${encodeURIComponent(cur)}?expand=1`) : null),
    part('On your server', h('div', { class: 'divided' }, refs.local.map((b) => h('div', { class: 'li gh-row' },
      h('div', { class: 'grow', style: 'min-width:0' }, h('div', { class: 'gh-title' }, h('b', { class: 'gh-path', text: b.name }), b.current ? h('span', { class: 'tag', style: 'color:var(--cyan)', text: 'You\'re here' }) : null, !b.upstream ? h('span', { class: 'meta', text: b.gone ? 'Gone from GitHub' : 'Not on GitHub' }) : b.ahead || b.behind ? h('span', { class: 'meta warn-text', text: [b.behind ? `${b.behind} to pull` : '', b.ahead ? `${b.ahead} to push` : ''].filter(Boolean).join(' · ') }) : null), h('div', { class: 'meta ellipsis', text: `${b.title} · ${ago(b.at)}` })),
      h('span', { class: 'btns' }, b.current || !free ? null : goTo('switch', { name: b.name }, 'Switch'),
        b.current || !free || !cur ? null : open('Merge', () => ask({ what: 'merge', with: { name: b.name }, title: `Merge ${b.name} into ${cur}`, yes: 'Merge', fields: [['squash', 'As one commit', { check: true }]] }), `Merge ${b.name}`),
        b.current || !free || !cur || cur === refs.main ? null : twoStep('Rebase', `Put ${cur} on top of ${b.name}?`, () => act('rebase', { name: b.name })),
        open('Rename', () => ask({ what: 'rename', with: { name: b.name }, title: `Rename ${b.name}`, yes: 'Rename', fields: [['to', 'New name', { need: true, value: b.name }]] }), `Rename ${b.name}`),
        b.current ? null : twoStep('Delete', b.only ? `Lose ${count(b.only, 'commit')}?` : 'Delete it?', () => act('delbranch', { name: b.name, lose: b.only || 0 }))))))),
    refs.away.length ? part('Only on GitHub', h('div', { class: 'divided' }, refs.away.map((b) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('b', { class: 'gh-path', text: b.name }), h('div', { class: 'meta ellipsis', text: `${b.title} · ${ago(b.at)}` })), h('span', { class: 'btns' }, free ? goTo('switch', { name: b.name }, 'Switch') : null, b.name === refs.main ? null : twoStep('Delete', 'Delete it from GitHub?', () => act('delbranch', { name: b.name }))))))) : null];
  }

  /* --- Tags --- */
  const tagForm = (c) => ask({ what: 'tag', with: c ? { commit: c.id } : {}, title: 'New tag', yes: 'Make tag', hint: c ? `On “${c.title}”.` : 'On the newest commit of the branch you\'re on.', fields: [['name', 'Name', { need: true, placeholder: refs && refs.tags[0] ? `The last one is ${refs.tags[0].name}` : 'v1.0.0' }], ['message', 'What\'s in it (optional)', { big: true }], ...(d.local.remote ? [['push', 'Push it to GitHub right away', { check: true, value: true }]] : [])] });
  const tagsTab = (r) => [h('div', { class: 'btns gh-tools' }, r.empty ? null : open('New tag', () => tagForm())),
    refs.tags.length ? h('div', { class: 'divided' }, refs.tags.map((t) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('div', { class: 'gh-title' }, h('b', { class: 'gh-path', text: t.name }), t.pushed === false ? h('span', { class: 'meta warn-text', text: 'Not on GitHub' }) : null), h('div', { class: 'meta ellipsis', text: [t.title === t.name ? '' : t.title, ago(t.at)].filter(Boolean).join(' · ') })),
      h('span', { class: 'btns' }, t.pushed === false ? [twoStep('Push', 'Push this tag?', () => act('pushtag', { name: t.name })), twoStep('Delete', 'Delete it?', () => act('deltag', { name: t.name }))]
        : open('Delete', () => ask({ what: 'deltag', with: { name: t.name, hub: true }, title: `Delete the tag ${t.name}?`, yes: 'Delete', hint: r.remote ? 'It goes from your server and from GitHub. The commit it\'s on stays. If there\'s a release for it, GitHub turns that into a draft. Images and packages that were built from it stay.' : 'The commit it\'s on stays.', fields: [] }), `Delete ${t.name}`))))) : h('p', { class: 'meta', text: 'No tags yet. A tag gives a commit a name, like v1.0.0.' })];

  /* --- GitHub --- */
  /** The newest builds, kept up to date on their own while they're in view. */
  function buildsPart(name) {
    if (!name) return null;
    const list = h('div', { class: 'divided' });
    const box = part('Builds', list);
    const draw = (l) => {
      box.hidden = !l.length;
      refill(list, l.map((b) => [b, ago(b.at)]), l.map((b) => h('button', { class: 'li gh-bopen', type: 'button', onclick: () => buildSheet(name, b, () => { look2(); if (after) after(); }) }, h('span', { class: `dot${BUILD[b.state][0]}` }),
        h('span', { class: 'grow' }, h('b', { class: 'ellipsis', text: b.title || b.name }), h('span', { class: 'meta ellipsis', text: [b.title === b.name ? '' : b.name, b.on === b.title ? '' : b.on, cap(b.result), b.done && b.jobs ? `${b.done} of ${count(b.jobs, 'job')} done` : '', ago(b.at)].filter(Boolean).join(' · ') })),
        h('span', { class: 'gh-chev', 'aria-hidden': 'true', text: '›' }))));
    };
    const look2 = async () => { try { const x = await api(`/github/builds?${new URLSearchParams({ name })}`); d.builds = x.builds; if (box.isConnected) draw(x.builds); } catch { /* the next one may work */ } };
    const t = setInterval(() => { if (!dlg.isConnected || (box.parentNode && !box.isConnected)) clearInterval(t); else if (!document.hidden && box.isConnected && !document.querySelector('.gh-build-sheet')) look2(); }, 10000);
    draw(d.builds);
    return box;
  }
  function hubTab() {
    const r = d.local;
    const url = hubUrl();
    return [!r && d.hub && d.hub.about ? h('p', { class: 'muted', text: d.hub.about }) : null,
      r && !r.remote && !r.broken ? h('div', { class: 'gh-part' }, h('p', { class: 'meta', text: 'This repo is only on your server.' }), h('div', { class: 'btns gh-tools' }, open('Put it on GitHub', () => newRepo(load, dir)))) : null,
      buildsPart((d.hub || r || which).name),
      d.pulls.length ? part('Open pull requests', h('div', { class: 'divided' }, d.pulls.map((p) => h('div', { class: 'li gh-row' }, h('div', { class: 'grow', style: 'min-width:0' }, h('a', { class: 'ellipsis', href: p.url, target: '_blank', rel: 'noopener noreferrer', text: p.title }), h('div', { class: 'meta', text: `#${p.number} · ${p.by}` })), r && !r.midway && !r.conflicts ? h('span', { class: 'btns' }, goTo('trypull', { number: p.number }, 'Try it')) : null)))) : null,
      url ? h('div', { class: 'gh-part gh-links' }, ext('Open on GitHub', url), ext('New issue', `${url}/issues/new`), ext('Releases', `${url}/releases`)) : null,
      r && !r.broken ? h('div', { class: 'btns gh-tools' }, open('Change where it goes', () => ask({ what: 'remote', title: 'Which repo on GitHub?', yes: 'Save', hint: 'Fetch, pull and push use this repo from now on.', fields: [['url', 'Address, or owner/name', { need: true, value: r.name }]] })), open('Remove from server', removeIt)) : null];
  }

  async function removeIt() {
    let l;
    try { l = await look('losses'); } catch (err) { toast('That didn\'t work', err.message, 'err'); return; }
    const gone = [l.commits ? `${count(l.commits, 'commit')} you haven't pushed` : '', l.changed ? count(l.changed, 'changed file') : '', l.aside ? `${count(l.aside, 'change')} you put aside` : '', l.ignored ? 'files that Git ignores, like .env or downloaded packages' : ''].filter(Boolean);
    askGit({ title: `Remove ${title.textContent} from the server`, yes: 'Remove', hint: `Deletes the copy on your server.${d.local.remote ? ' What\'s on GitHub stays there.' : ' It isn\'t on GitHub, so this is the only one SignalBox knows of.'}${gone.length ? ` These would be gone for good: ${gone.join(', ')}.` : ''}`,
      fields: gone.length ? [['sure', 'Delete those too', { check: true }]] : [], send: async (v) => { const r = await gitAct({ what: 'remove', dir, sure: !!v.sure }); if (r) dlg.close(); return r; } });
  }

  /** Draws the tab that's open, with what's known now. */
  async function show() {
    if (!d || !dlg.isConnected) return;
    const mine = ++turn;
    const r = d.local;
    const at = dlg.scrollTop;
    let kids;
    try {
      if (!r || tab === 'hub') kids = hubTab();
      else if (r.broken) kids = [h('p', { class: 'err-line', text: r.error })];
      else {
        if (tab !== 'changes' && !refs) return;
        kids = tab === 'changes' ? changesTab(r) : tab === 'history' ? await historyTab(mine) : tab === 'branches' ? branchesTab(r) : tagsTab(r);
      }
    } catch (err) { kids = [h('p', { class: 'err-line', text: err.message })]; }
    if (mine !== turn || !dlg.isConnected) return;
    clear(body, kids);
    dlg.scrollTop = at;
  }
  async function load() {
    clearTimeout(timer);
    let x;
    try {
      [x, refs] = await Promise.all([api(`/github/repo?${new URLSearchParams(dir ? { dir } : { name: which.name })}`), dir ? look('refs').catch(() => refs) : null]);
    } catch (err) { if (dlg.isConnected) { if (d) toast('That didn\'t load', err.message, 'err'); else clear(body, h('p', { class: 'err-line', text: err.message })); } return; }
    if (!dlg.isConnected) return;
    d = x;
    const r = d.local;
    sub.textContent = `// ${d.hub ? d.hub.name : r && r.name ? r.name : 'GitHub'}`;
    if (r) {
      const [text, color] = repoState(r);
      tabs.count('changes', r.changed || 0);
      clear(now, h('p', null, h('b', { style: `color:${color}`, text }), h('span', { class: 'meta', text: [r.branch ? ` on ${r.branch}` : '', r.fetchedAt ? `fetched ${ago(r.fetchedAt)}` : ''].filter(Boolean).join(' · ') })),
        r.midway ? h('div', { class: 'btns' }, r.conflicts ? null : btn('Finish', () => act('finish'), 'btn small primary'), twoStep('Cancel it', 'Put everything back?', () => act('cancel'))) : h('div', { class: 'btns' }, gitButtons(r, load, true)),
        r.error && !r.broken ? h('p', { class: 'err-line', text: r.error }) : null,
        !r.broken && !r.writable ? h('p', { class: 'meta warn-text', text: 'SignalBox can only read this folder. On the server, make user 10001 its owner.' }) : null);
    }
    await show();
    if (r && r.busy) timer = setTimeout(load, 3000);
  }
  load();
}

/* FreshRSS: unread articles */
async function paintNews(body) {
  async function load() {
    let d;
    try { d = await api('/news'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('news-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) sum.textContent = `${d.unread.toLocaleString()} unread`;
    clear(body, d.items.length ? h('div', { class: 'divided cols2' }, d.items.slice(0, 8).map((x) => h('div', { class: 'li news' },
      h('span', { class: 'grow ellipsis' }, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer', text: x.title }) : h('b', { text: x.title }), x.feed ? h('span', { class: 'meta', text: ` · ${x.feed}` }) : null),
      x.at ? h('span', { class: 'mono meta', style: 'flex:none', text: ago(x.at) }) : null))) : h('p', { class: 'meta', text: 'All caught up.' }));
  }
  load();
  every(5 * 60000, load);
}

/* authentik: sign-ins */
async function paintIdentity(body) {
  async function load() {
    let d;
    try { d = await api('/identity'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    clear(body,
      h('div', { class: 'stats' }, d.users != null ? statBox(d.users, d.users === 1 ? 'User' : 'Users') : null, d.apps != null ? statBox(d.apps, d.apps === 1 ? 'App' : 'Apps', 'var(--cyan)') : null,
        statBox(d.failed, 'Failed sign-ins today', d.failed ? 'var(--amber)' : null)),
      d.failedRecent.length ? h('p', { class: 'meta warn-text', style: 'margin-top:10px', text: `Failed: ${d.failedRecent.map((e) => [e.user || 'unknown', e.ip].filter(Boolean).join(' from ')).join(', ')}` }) : null,
      d.logins.length ? [h('p', { class: 'lbl', style: 'margin-top:12px', text: 'Latest sign-ins' }), h('div', { class: 'divided' }, d.logins.slice(0, 5).map((e) => h('div', { class: 'li' },
        h('span', { class: 'grow ellipsis' }, h('b', { text: e.user || 'unknown' }), e.ip ? h('span', { class: 'meta mono', text: ` · ${e.ip}` }) : null),
        e.at ? h('span', { class: 'mono meta', text: ago(e.at) }) : null)))] : null,
      h('p', { class: 'meta', style: 'margin-top:10px', text: [d.version ? `authentik ${d.version}` : '', d.update ? `${d.update} available` : '', d.outpostsOutdated ? 'an outpost needs updating' : ''].filter(Boolean).join(' · ') }));
  }
  load();
  every(60000, load);
}

/* Kavita, Komga, Grimmory, BookOrbit, Calibre-Web: continue reading, recently added, library totals */
function interleave(lists, max) {
  const out = [];
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length && out.length < max) out.push(l[i]);
  return out;
}
const READABLE = new Set(['kavita', 'komga', 'calibreweb']);
async function paintReading(body) {
  async function load() {
    let d;
    try { d = await api('/reading'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('reading-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    const many = d.sources.length > 1;
    const book = (x, src) => {
      const base = src.links ? pickUrl(src.links.local, src.links.remote) : '';
      const cover = x.cover ? h('img', { src: x.cover, alt: '', loading: 'lazy' }) : h('span', { class: 'rd-nocover', text: x.title.slice(0, 1) });
      const inner = [h('span', { class: 'rd-cover' }, cover, many ? svcLogo(src.id, src.name, 18, true) : null,
        x.pct != null ? h('span', { class: 'trk' }, h('i', { style: `width:${x.pct}%` })) : null),
        h('span', { class: 't ellipsis', text: x.title }), h('span', { class: 'd ellipsis', text: x.pct != null ? `${x.pct}%${x.sub ? ` · ${x.sub}` : ''}` : x.sub })];
      // Kavita, Komga and Calibre-Web books open in SignalBox's own reader; the others in their app
      const [, ref] = x.id.split(':');
      if (READABLE.has(src.id) && ref) return h('a', { class: 'rd-book', href: `#/read/${src.id}/${encodeURIComponent(ref)}`, title: `Read ${x.title}` }, inner);
      return base ? h('a', { class: 'rd-book', href: base + x.path, target: '_blank', rel: 'noopener noreferrer', title: `Open in ${src.name}` }, inner) : h('div', { class: 'rd-book' }, inner);
    };
    const tag = (src) => (x) => ({ x, src });
    const reading = interleave(d.sources.map((src) => src.reading.map(tag(src))), 12);
    const recent = interleave(d.sources.map((src) => src.recent.map(tag(src))), 12);
    const totals = d.sources.filter((src) => src.totals).map((src) => [src.name, [src.totals.series != null ? `${src.totals.series.toLocaleString()} series` : '', src.totals.books != null ? `${src.totals.books.toLocaleString()} ${src.totals.books === 1 ? 'book' : 'books'}` : '', src.totals.bytes ? fmtBytes(src.totals.bytes) : ''].filter(Boolean).join(' · ')]);
    if (sum) sum.textContent = reading.length ? `${reading.length} in progress` : '';
    clear(body, (d.errors || []).map((e) => h('p', { class: 'err-line', text: e })),
      h('p', { class: 'lbl', text: 'Continue reading' }),
      reading.length ? h('div', { class: 'rd-row' }, reading.map(({ x, src }) => book(x, src))) : h('p', { class: 'meta', text: 'Nothing in progress on this account.' }),
      recent.length ? h('div', { 'data-part': 'newest' }, h('p', { class: 'lbl', style: 'margin-top:14px', text: 'Recently added' }), h('div', { class: 'rd-row' }, recent.map(({ x, src }) => book(x, src)))) : null,
      totals.length ? h('p', { class: 'meta rd-totals', style: 'margin-top:12px' }, totals.map(([n, t], i) => [i ? ' · ' : '', h('b', { text: n }), t ? ` ${t}` : ''])) : null);
  }
  load();
  every(60000, load);
}

/* Tdarr: queue, done, failed, saved, and what the nodes are working on */
async function paintTdarr(body) {
  async function load() {
    let d;
    try { d = await api('/tdarr'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    clear(body,
      h('div', { class: 'stats' }, statBox(d.queue.toLocaleString(), 'In the queue'), statBox(d.done.toLocaleString(), 'Done', 'var(--green)'),
        statBox(d.failed, 'Failed', d.failed ? 'var(--red)' : null), statBox(fmtBytes(d.savedBytes), 'Space saved', 'var(--cyan)')),
      d.working.length ? h('div', { class: 'divided tdarr-work', style: 'margin-top:10px' }, d.working.map((w) => h('div', { class: 'tdarr-job' },
        h('div', { class: 'row' }, h('span', { class: 'grow ellipsis', title: w.file, text: w.file }), h('span', { class: 'mono meta', text: `${w.pct}%${w.eta ? ` · ${w.eta}` : ''}` })),
        h('div', { class: 'trk' }, h('i', { style: `width:${Math.max(0, Math.min(100, w.pct))}%` })),
        h('p', { class: 'meta', text: [w.node, /health/i.test(w.type) ? 'Health check' : 'Transcode', /gpu/i.test(w.type) ? 'GPU' : /cpu/i.test(w.type) ? 'CPU' : '', w.fps ? `${w.fps} fps` : ''].filter(Boolean).join(' · ') }))))
        : h('p', { class: 'meta', style: 'margin-top:10px', text: d.nodes ? 'Nothing is being worked on right now.' : 'No Tdarr nodes are connected.' }));
  }
  load();
  every(10000, load);
}

/* Nextcloud: the server at a glance */
async function paintCloud(body) {
  async function load() {
    let d;
    try { d = await api('/nextcloud'); } catch (err) { d = { error: err.message }; }
    const sum = document.getElementById('cloud-sum');
    if (d.error) { if (sum) sum.textContent = ''; return clear(body, h('p', { class: 'err-line', text: d.error })); }
    if (sum) sum.textContent = d.version ? `v${d.version}` : '';
    clear(body,
      h('div', { class: 'stats' }, statBox(d.users, d.users === 1 ? 'User' : 'Users'), statBox(d.files.toLocaleString(), 'Files'), statBox(d.shares, 'Shares'),
        d.freeBytes != null ? statBox(fmtBytes(d.freeBytes), 'Free space', 'var(--cyan)') : null, statBox(d.active.day, 'Active today', 'var(--green)')),
      d.appUpdates ? h('p', { class: 'meta warn-text', style: 'margin-top:10px', text: `${plural(d.appUpdates, 'app update')} waiting${d.appUpdateNames.length ? `: ${d.appUpdateNames.join(', ')}` : ''}` }) : null,
      h('p', { class: 'meta', style: 'margin-top:6px', text: [d.php ? `PHP ${d.php}` : '', d.database ? `${d.database}${d.dbBytes ? ` · ${fmtBytes(d.dbBytes)}` : ''}` : '', d.active.now ? `${d.active.now} online now` : ''].filter(Boolean).join(' · ') }));
  }
  load();
  every(2 * 60000, load);
}

/* Bazarr: what's missing subtitles */
let langNames = null;
try { langNames = new Intl.DisplayNames(['en'], { type: 'language' }); } catch { /* an older browser: the codes will do */ }
const langName = (code) => { try { return (langNames && langNames.of(String(code).toLowerCase())) || code; } catch { return code; } };
/** The same with the language written out, for where there's room: "English, English (forced)" */
const subNames = (list) => list.map((l) => `${langName(l.code)}${l.forced ? ' (forced)' : ''}${l.hi ? ' (SDH)' : ''}`).join(', ');
const subCodes = (list) => list.map((l) => `${l.code}${l.forced ? ' forced' : ''}${l.hi ? ' HI' : ''}`).join(', ');
async function paintSubtitles(body) {
  const allBtn = h('button', { class: 'btn small', type: 'button', text: 'Search for all missing' });
  const allRow = h('div', { class: 'btns', style: 'margin-top:12px' }, allBtn);
  allBtn.addEventListener('click', async () => {
    busy(allBtn, true, 'Asking Bazarr…');
    try { const r = await api('/subtitles/search', { method: 'POST' }); toast(r.message, 'New subtitles show up on each title\'s page.'); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    busy(allBtn, false, 'Search for all missing');
  });
  async function load() {
    let d;
    try { d = await api('/subtitles/overview'); } catch (err) { d = { error: err.message }; }
    if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
    clear(body,
      h('div', { class: 'stats' },
        statBox(d.movies, plural(d.movies, 'movie').replace(/^\d+ /, ''), d.movies ? 'var(--amber)' : 'var(--green)'),
        statBox(d.episodes, plural(d.episodes, 'episode').replace(/^\d+ /, ''), d.episodes ? 'var(--amber)' : 'var(--green)'),
        d.providers ? statBox(d.providers, 'Providers down', 'var(--red)') : null),
      d.wanted.length ? h('div', { class: 'divided', style: 'margin-top:10px' }, d.wanted.map((w) => maybeLink(w.libraryId ? `#/${w.kind}/${w.libraryId}` : null, { class: 'li', style: 'padding:8px 0' },
        h('b', { class: 'grow ellipsis', text: w.title }), h('span', { class: 'tag', style: 'color:var(--amber)', text: subCodes(w.missing) })))) : h('p', { class: 'meta', style: 'margin-top:10px', text: 'Nothing is missing subtitles.' }),
      d.movies || d.episodes ? allRow : null);
  }
  load();
  every(60000, load);
}

/** Subtitle chips for a movie page (from Bazarr): what it has, and what's missing. */
function subtitleChips(kind, id) {
  const box = h('div', { class: 'chips subs-chips', hidden: true });
  if (!S.connected.bazarr || kind === 'episode') {
    // No Bazarr (or one episode): what SignalBox itself finds in the file and next to it (a show: its first episode)
    api(`/library/${kind}/${id}/subtitles`).then((d) => {
      const langs = [...new Set((d.tracks || []).filter((t) => !t.forced).map((t) => t.label.replace(/ \(.*\)$/, '')))];
      add(box, langs.length ? h('span', { class: 'chip ok', title: d.from ? `Subtitles in ${d.from}` : 'Subtitles in the file or next to it', text: `Subtitles: ${langs.slice(0, 4).join(', ')}${langs.length > 4 ? ` +${langs.length - 4}` : ''}` })
        : h('span', { class: 'chip', title: d.note || '', text: 'No subtitles' }));
      box.hidden = false;
    }).catch(() => {});
    return box;
  }
  api(`/subtitles/${kind}/${id}`).then((d) => {
    if (!d || !d.connected || d.error || d.unknown) return;
    if (kind === 'movie') {
      add(box, d.have.length ? h('span', { class: 'chip ok', title: 'Subtitles (Bazarr)', text: `Subtitles: ${subNames(d.have)}` }) : null,
        d.missing.length ? h('span', { class: 'chip maybe', title: 'Bazarr is still looking for these', text: `Subtitles missing: ${subNames(d.missing)}` }) : null);
    } else if (d.missingEpisodes) {
      add(box, h('span', { class: 'chip maybe', text: `Subtitles missing on ${plural(d.missingEpisodes, 'episode')}` }));
    }
    box.hidden = !box.childElementCount;
    // Bazarr's list covers what's inside the file too, so that chip would say the same thing twice
    if (kind === 'movie' && d.have.length && box.parentElement) box.parentElement.querySelectorAll('.file-subs').forEach((x) => x.remove());
  }).catch(() => {});
  return box;
}

/* Now playing, laid out like twaynick-dashboard: the server's logo, the title with the episode,
   who and where, quality and how it plays (green for direct play, amber for transcoding), and times under the bar.
   Servers report positions every few seconds, so a playing stream's clock is carried forward in between. */
const SERVER_NAME = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby', navidrome: 'Navidrome', signalbox: 'SignalBox' };
const BAR_COLOR = { plex: 'var(--amber)', jellyfin: 'var(--cyan)', emby: 'var(--green)', navidrome: 'var(--violet)', signalbox: 'var(--cyan)' };
const streamClock = new Map();
function shownPosition(s) {
  const now = Date.now();
  const prev = streamClock.get(String(s.id));
  let pos = s.positionMs;
  if (prev && s.state !== 'paused' && prev.state !== 'paused') {
    const est = prev.pos + (now - prev.at);
    if (pos < est && est - pos < 15000) pos = s.durationMs ? Math.min(est, s.durationMs) : est;
  }
  streamClock.set(String(s.id), { pos, at: now, state: s.state });
  return pos;
}
const msClock = (ms) => clock(Math.max(0, Math.round((ms || 0) / 1000)));

function streamRow(s) {
  const pos = shownPosition(s);
  const pct = s.durationMs ? Math.min(100, (pos / s.durationMs) * 100) : 0;
  const how = s.method === 'Transcoding' || /^Converting/.test(s.method || '') ? 'warn' : s.method === 'Direct Play' ? 'ok' : '';
  const srv = s.server === 'signalbox' ? h('img', { class: 'np-srv', src: 'logo.svg', alt: 'SignalBox', title: 'SignalBox' }) : svcLogo(s.server, SERVER_NAME[s.server] || s.server, 18, true);
  srv.classList.add('np-srv');
  const row = maybeLink(s.link, { class: `np-row${s.kind === 'music' ? ' music' : ''}`, 'data-sid': String(s.id) }, poster(s.poster, s.title, s.kind === 'music' ? 'book' : ''),
    h('div', { class: 'grow' },
      h('div', { class: 'np-line' }, srv, h('b', { class: 'ellipsis', text: s.title }), s.detail ? h('span', { class: 'np-detail ellipsis', text: s.detail }) : null),
      h('div', { class: 'np-meta' },
        [s.user, s.device].filter(Boolean).join(' · '),
        s.quality || s.method ? [s.user || s.device ? ' · ' : '', h('span', { class: how, text: [s.quality, s.method].filter(Boolean).join(' · ') })] : null,
        s.state === 'paused' ? h('span', { class: 'np-paused', text: ' · Paused' }) : null),
      bar(pct, s.state === 'paused' ? 'var(--muted)' : BAR_COLOR[s.server] || 'var(--cyan)'),
      h('div', { class: 'np-times' }, h('span', { class: 'np-pos', text: msClock(pos) }), h('span', { text: msClock(s.durationMs) }))));
  row._dur = s.durationMs;
  // Beside the row and not in it: the row is a link to the title's page
  const stop = s.canStop ? dlBtn('close', `Stop ${s.title}${s.user ? ` for ${s.user}` : ''}`, () => stopStream(s, stop)) : null;
  if (stop) stop.disabled = stopping.has(s.id);
  return h('div', { class: 'np-item' }, row, stop);
}

/** Asks first, with room for a word to the person watching. */
const stopping = new Set();
async function stopStream(s, btn) {
  const words = h('input', { class: 'input', maxlength: 200, 'aria-label': 'Message (optional)', placeholder: 'Message (optional)', autocomplete: 'off' });
  const who = [s.user, s.device].filter(Boolean).join(' · ');
  const go = await imAsk({ title: `Stop ${s.title}?`, label: `// ${SERVER_NAME[s.server]}${who ? ` · ${who}` : ''}`, yes: 'Stop', danger: true,
    body: () => [words, h('p', { class: 'hint', text: 'The message shows up where it\'s playing, if that app can show one.' })], value: () => ({ message: words.value.trim() }) });
  if (!go) return;
  stopping.add(s.id);
  btn.disabled = true;
  const free = () => { stopping.delete(s.id); for (const b of document.querySelectorAll('.np-item')) if (b.firstChild.dataset.sid === String(s.id) && b.lastChild !== b.firstChild) b.lastChild.disabled = false; };
  try {
    const r = await api('/playing/stop', { method: 'POST', body: { id: s.id, item: s.item, message: go.message } });
    if (r.stopped) toast(`Stopped ${s.title}`, who);
    else toast(`${s.title} is still playing`, `${s.device || 'The app'} was asked to stop, but hasn't yet.`, 'err');
    setTimeout(free, r.stopped ? 5000 : 0); // the row goes with the next check
  } catch (err) { free(); toast(`Couldn't stop ${s.title}`, err.message, 'err'); }
}

/** Between polls: move the bars and times of playing streams, without redrawing. */
function tickStreams(body) {
  for (const row of body.querySelectorAll('.np-row')) {
    const c = streamClock.get(row.dataset.sid);
    if (!c || c.state === 'paused' || !row._dur) continue;
    const pos = Math.min(row._dur, c.pos + (Date.now() - c.at));
    const fill = row.querySelector('.trk > i');
    if (fill) fill.style.width = `${Math.min(100, (pos / row._dur) * 100)}%`;
    row.querySelector('.np-pos').textContent = msClock(pos);
  }
}

function paintPlaying(body, p) {
  if (p.error) return clear(body, h('p', { class: 'err-line', text: p.error }));
  const ss = p.sessions || [];
  const sum = document.getElementById('playing-sum');
  const tc = ss.filter((s) => s.method === 'Transcoding').length;
  if (sum) sum.textContent = p.totalKbps ? `${(p.totalKbps / 1000).toFixed(1)} Mbps total` : ss.length ? `${ss.length} stream${ss.length === 1 ? '' : 's'}${tc ? ` · ${tc} transcode` : ''}` : '';
  if (!ss.length) {
    if (body.dataset.idle === '1') return; // already says so; it doesn't need redrawing every few seconds
    body.dataset.idle = '1';
    body.dataset.sig = '';
    clear(body, h('div', { class: 'empty' }, h('b', { text: 'Nothing\'s playing' }), 'Movies, shows and music from SignalBox, Plex, Jellyfin, Emby and Navidrome show up here.'));
    return;
  }
  body.dataset.idle = '';
  // Same streams as last time? Only move the bars and times (no redraw, no flicker)
  const sig = ss.map((s) => [s.id, s.state, s.method, s.quality, s.title, s.detail, s.user, s.device, s.canStop ? 1 : 0].join('|')).join('/');
  if (sig === body.dataset.sig && body.querySelector('.np-row')) {
    for (const s of ss) {
      const row = body.querySelector(`.np-row[data-sid="${CSS.escape(String(s.id))}"]`);
      if (!row) continue;
      const pos = shownPosition(s);
      row._dur = s.durationMs;
      const fill = row.querySelector('.trk > i');
      if (fill) fill.style.width = `${s.durationMs ? Math.min(100, (pos / s.durationMs) * 100) : 0}%`;
      row.querySelector('.np-pos').textContent = msClock(pos);
    }
    return;
  }
  body.dataset.sig = sig;
  clear(body, ss.map(streamRow));
  if (!body._ticking) { body._ticking = true; every(1000, () => tickStreams(body)); }
}

function paintDownloadsMini(body, d, pauseBtn) {
  if (d.error) return clear(body, h('p', { class: 'err-line', text: d.error }));
  const [n, u] = fmtSpeed(d.speedBps);
  const paused = d.clients.length > 0 && d.clients.every((c) => c.paused);
  if (pauseBtn && !pauseBtn.disabled) { pauseBtn.dataset.paused = paused ? '1' : '0'; pauseBtn.textContent = paused ? 'Resume all' : 'Pause all'; }
  const errs = (d.errors || []).map((e) => h('p', { class: 'err-line', text: e }));
  const stat = (label, value) => (value == null ? null : h('div', { class: 'dl-stat' }, h('div', { class: 'lbl', text: label }), h('b', { text: value })));
  const head = h('div', { class: 'dl-hero' },
    h('div', { class: 'dl-speed' }, h('span', { class: 'big', text: paused ? 'Paused' : n }), paused ? null : h('span', { class: 'unit', text: u })),
    h('div', { class: 'dl-stats', 'data-part': 'numbers' },
      stat('Left', d.leftBytes ? fmtBytes(d.leftBytes) : d.items.length ? '0 B' : null),
      stat('Time left', d.secondsLeft != null && !paused ? fmtLeft(d.secondsLeft) : null),
      stat('Free disk', d.freeBytes != null ? fmtBytes(d.freeBytes) : null),
      stat('Today', d.today != null ? fmtBytes(d.today) : null),
      stat('This month', d.month != null ? fmtBytes(d.month) : null)));
  const pp = wideOnly(3, postRows(d, 6));
  const ppBox = pp.length ? h('div', { class: 'pp-box', 'data-part': 'unpacking' }, h('p', { class: 'lbl', text: 'Unpacking & moving' }), h('div', { class: 'divided' }, pp)) : null;
  if (!d.items.length) return refill(body, d, errs, head, h('div', { class: `empty${pp.length ? ' dl-none' : ''}`, style: 'padding:14px 0 4px' }, h('b', { text: 'Queue is empty' }), 'Nothing downloading right now.'), ppBox);
  // On a wide card with something unpacking: the queue on the left, unpacking on the right. Otherwise the bars run right across.
  refill(body, d, errs, head, h('div', { class: `dl-cols${ppBox ? ' both' : ''}` }, h('div', { class: 'divided dl-queue' }, h('p', { class: 'lbl dl-queue-lbl', text: 'Downloading' }), wideOnly(3, d.items.slice(0, 6).map((it) => h('a', { class: 'linky dl-item', href: '#/downloads', style: 'display:block;padding:11px 0;color:inherit' },
    h('div', { class: 'row' }, h('span', { class: 'tag', style: `color:${USENET.has(it.client) ? 'var(--amber)' : 'var(--green)'}`, text: USENET.has(it.client) ? 'NZB' : 'TOR' }),
      h('span', { class: 'grow ellipsis', style: 'font-size:14px;color:var(--bright)', text: it.name }),
      h('span', { class: 'mono', style: 'font-size:12px;color:var(--muted);white-space:nowrap', text: it.state === 'downloading' ? `${Math.round(it.percent)}% · ${fmtLeft(it.secondsLeft)}` : it.state })),
    h('div', { style: 'margin-top:8px' }, bar(it.percent, it.state === 'downloading' ? 'var(--cyan)' : 'var(--muted)')))))), ppBox));
}

/** Finished downloads that aren't done yet: SABnzbd unpacking or repairing, qBittorrent moving files,
 *  and Radarr/Sonarr importing them into the library. A bar when there's a percentage, else a moving stripe. */
function postRows(d, max = 20, acts = null) {
  const rows = [...(d.postProcessing || []).map((x) => ({ ...x, imp: false })), ...(d.imports || []).map((x) => ({ ...x, imp: true }))].sort((a, b) => Number(!!b.queueId) - Number(!!a.queueId)).slice(0, max); // the ones that wait for you first
  return rows.map((r) => h('div', { class: `pp-row${acts && r.queueId ? ' fixable' : ''}` },
    h('div', { class: 'row' },
      svcLogo(r.client, SVC_NAME[r.client] || r.client, 20, true),
      h('span', { class: 'grow ellipsis pp-name', title: r.name, text: r.name }),
      h('span', { class: `mono pp-stage${r.problem ? ' amber' : ''}`, text: r.imp ? `${r.by} · ${r.stage}` : r.percent != null ? `${r.stage} · ${r.percent}%` : r.stage }),
      acts && ((r.can || []).includes('stop') || r.queueId) ? acts(r) : null),
    r.problem ? null : r.percent != null ? bar(r.percent, 'var(--violet)') : h('div', { class: 'trk busy', role: 'progressbar', 'aria-label': r.stage }, h('i')),
    r.problem && r.detail ? h('div', { class: 'meta pp-why', text: r.detail }) : null));
}

/** The Downloads page's history: what finished (or failed) in SABnzbd and qBittorrent, newest first. */
function historySection() {
  let status = 'all';
  let offset = 0;
  let seq = 0;
  const list = h('div', { class: 'divided hist-list' });
  const totals = h('span', { class: 'lbl hist-totals' });
  const more = h('button', { class: 'btn', type: 'button', text: 'Show more', hidden: true, style: 'margin:16px auto 0;display:flex', onclick: () => load(false) });
  const btns = [['all', 'All'], ['done', 'Finished'], ['failed', 'Failed']].map(([k, label]) => h('button', { type: 'button', 'aria-pressed': k === status ? 'true' : 'false', 'data-k': k, text: label, onclick: () => {
    status = k;
    btns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === k ? 'true' : 'false'));
    load(true).then(() => swapIn(list));
  } }));
  const sec = h('section', { class: 'card hist', style: 'margin-top:20px', 'aria-label': 'History' },
    h('div', { class: 'card-head' }, h('h2', { text: 'History' }), totals, h('div', { class: 'seg small', role: 'group', 'aria-label': 'Show' }, btns)), list, more);
  load(true);
  every(60000, () => { if (offset <= 30) load(true, true); });
  return sec;

  async function load(reset, quiet) {
    const my = ++seq;
    if (reset && !quiet) clear(list, h('p', { class: 'muted', style: 'padding:12px 0' }, rolling(), ' Loading…'));
    let d;
    try { d = await api(`/downloads/history?${new URLSearchParams({ status, offset: String(reset ? 0 : offset), limit: '30' })}`); } catch (err) { clear(list, h('p', { class: 'err-line', text: err.message })); return; }
    if (my !== seq) return;
    if (!d.configured) { sec.hidden = true; return; }
    totals.textContent = [d.today != null ? `Today ${fmtBytes(d.today)}` : null, d.month != null ? `This month ${fmtBytes(d.month)}` : null].filter(Boolean).join(' · ');
    if (reset) { offset = 0; clear(list, (d.errors || []).map((e) => h('p', { class: 'err-line', text: e }))); }
    if (reset && !d.items.length) list.append(h('p', { class: 'muted', style: 'padding:12px 0', text: status === 'failed' ? 'No failed downloads. Nice.' : 'Nothing has finished yet.' }));
    add(list, d.items.map(histRow));
    offset += d.items.length;
    more.hidden = !d.more;
  }
  function histRow(it) {
    const can = it.can || [];
    const again = can.includes('retry') ? dlBtn('restart', `Download ${it.name} again`, async (e) => { if (await dlAct(it, 'retry', { where: 'history', btn: e.currentTarget })) load(true, true); }) : null;
    const bin = can.includes('remove') ? dlBtn('trash', `Remove ${it.name} from history`, () => removeDownloads([it], { where: 'history', done: () => closeGap(line, () => load(true, true)) })) : null;
    const line = h('div', { class: `hist-row${it.ok ? '' : ' bad'}` },
      h('div', { class: 'row' },
        svcLogo(it.client, SVC_NAME[it.client] || it.client, 20, true),
        h('span', { class: 'grow ellipsis hist-name', title: it.name, text: it.name }),
        it.ok ? null : h('span', { class: 'tag hist-failed', text: 'Failed' }),
        h('span', { class: 'mono hist-size', text: it.sizeBytes ? fmtBytes(it.sizeBytes) : '' }),
        again || bin ? h('span', { class: 'dl-acts' }, again, bin) : null),
      h('div', { class: 'meta' }, [it.finishedAt ? ago(it.finishedAt) : null, it.seconds ? `took ${fmtLeft(it.seconds)}` : null, it.category || null].filter(Boolean).join(' · ')),
      it.message ? h('div', { class: 'meta hist-why', text: it.message }) : null);
    return line;
  }
}

/* ---------- Managing downloads: the small buttons on each row, and the question before removing ---------- */

const dlKey = (it) => `${it.client}:${it.id}`;
const dlBtn = (ic, label, onclick) => h('button', { class: 'dl-btn', type: 'button', 'aria-label': label, title: label.length > 60 ? null : label, onclick }, icon(ic));

/** Do one thing to one download. Says how it went, and gives back whether it worked. */
async function dlAct(it, act, { where = 'queue', files = false, btn = null, quiet = false } = {}) {
  if (btn) btn.disabled = true;
  try {
    const r = await api('/downloads/item', { method: 'POST', body: { client: it.client, id: it.id, act, where, files } });
    if (!quiet) toast(r.message, it.name);
    return r;
  } catch (err) {
    if (quiet) throw err;
    toast('Couldn\'t do that', err.message, 'err');
    return null;
  } finally { if (btn) btn.disabled = false; }
}

/** Asks before removing one download or several. `done` gets the ones that went. */
function removeDownloads(items, { where = 'queue', done = () => {} } = {}) {
  const hist = where === 'history';
  const many = items.length > 1;
  const names = [...new Set(items.map((x) => SVC_NAME[x.client] || x.client))].join(' and ');
  const wanted = items.filter((x) => (x.can || []).includes('replace'));
  const apps = [...new Set(wanted.map((x) => x.by))].join(' and ');
  const rt = items.some((x) => x.client === 'rtorrent');
  const usenet = items.every((x) => USENET.has(x.client));
  let act = 'remove';
  const opt = (value, head, text, on) => h('label', { class: 'del-opt' },
    h('input', { type: 'radio', name: 'dl-what', checked: on, onchange: () => { act = value; } }),
    h('span', { class: 'grow' }, h('b', { text: head }), h('span', { class: 'hint', text })));
  const files = h('input', { type: 'checkbox' });
  const what = hist
    ? (usenet ? 'This only clears it from the list. Finished files stay where they are.' : `This takes it out of ${names}${items[0].client === 'jdownloader' ? '' : ' and stops sharing it'}. The files stay on your disk.`)
    : rt ? `What's already downloaded ${many ? 'by rTorrent ' : ''}stays on the disk, because rTorrent doesn't delete files.` : 'What\'s already downloaded is deleted too.';
  const out = h('div');
  const go = h('button', { class: 'btn danger sure', type: 'submit', text: many ? `Remove ${items.length}` : 'Remove' });
  const close = () => { if (dlg.open) dlg.close(); };
  const f = h('form', { class: 'stack', novalidate: true },
    many ? h('ul', { class: 'dl-names' }, items.slice(0, 8).map((x) => h('li', { class: 'ellipsis', text: x.name })), items.length > 8 ? h('li', { text: `and ${items.length - 8} more` }) : null) : null,
    h('p', { class: 'hint', text: what }),
    wanted.length ? h('div', { class: 'del-opts', role: 'radiogroup', 'aria-label': 'What to do' },
      opt('remove', 'Just remove', `${apps} may download ${many ? 'them' : 'it'} again later, because ${many ? 'they\'re' : 'it\'s'} still wanted there.`, true),
      opt('replace', 'Remove and find another', `${apps} blocks this release and looks for a different one.${wanted.length < items.length ? ' The ones it didn\'t ask for are just removed.' : ''}`, false)) : null,
    hist && items.some((x) => x.files) ? h('label', { class: 'mini-switch' }, files, h('span', { text: 'Delete the downloaded files too' })) : null,
    out, h('div', { class: 'btns' }, go, h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })));
  const dlg = h('dialog', { class: 'sheet del', 'aria-label': many ? `Remove ${items.length} downloads` : `Remove ${items[0].name}` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: hist ? '// Remove from history' : '// Remove from the queue' }), h('h2', { class: 'dl-title', text: many ? `${items.length} downloads` : items[0].name })),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })), f);
  let left = items;
  dlg.addEventListener('close', () => takeAway(dlg));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(go, true, 'Removing…');
    const gone = [];
    const stuck = [];
    let why = '';
    let last = null;
    for (const it of left) {
      try { last = await dlAct(it, act === 'replace' && (it.can || []).includes('replace') ? 'replace' : 'remove', { where, files: files.checked, quiet: true }); gone.push(it); } catch (err) { stuck.push(it); why = err.message; }
    }
    if (gone.length) done(gone);
    if (!stuck.length) { close(); toast(many ? `Removed ${gone.length} ${gone.length === 1 ? 'download' : 'downloads'}` : last.message, many ? (act === 'replace' ? `${apps} will look for others` : '') : items[0].name); return; }
    left = stuck;
    busy(go, false, many ? `Try the other ${stuck.length} again` : 'Try again');
    msg(out, many ? `${stuck.length} of them couldn't be removed. ${why}` : why);
  });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
}

/** Full / 50% / 25% buttons for SABnzbd's speed limit. Hidden until SABnzbd reports its limit. */
function speedLimits() {
  const btns = [[100, 'Full'], [50, '50%'], [25, '25%']].map(([pct, label]) => h('button', { type: 'button', 'aria-pressed': 'false', text: label, onclick: async (e) => {
    const b = e.currentTarget;
    btns.forEach((x) => { x.disabled = true; });
    try {
      const r = await api('/downloads/limit', { method: 'POST', body: { pct } });
      btns.forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      toast(r.message);
    } catch (err) { toast('Couldn\'t change the speed', err.message, 'err'); }
    btns.forEach((x) => { x.disabled = false; });
  } }));
  const el = h('div', { class: 'dl-limit', 'data-part': 'limit', hidden: true }, h('span', { class: 'lbl', text: 'SABnzbd speed' }), h('div', { class: 'seg', role: 'group', 'aria-label': 'Download speed' }, btns));
  return {
    el,
    show(limit) {
      el.hidden = !limit;
      if (!limit || btns.some((x) => x.disabled)) return;
      const cur = limit.pct >= 100 ? 100 : limit.pct <= 25 ? 25 : limit.pct <= 50 ? 50 : 0;
      btns.forEach((x, i) => x.setAttribute('aria-pressed', [100, 50, 25][i] === cur ? 'true' : 'false'));
    },
  };
}

/** The dashboard's Library card: search what you have, or switch to Add new and put it on your Watchlist. */
function libraryCard() {
  const c = S.connected;
  const ids = ['radarr', 'sonarr'].filter((id) => c[id]);
  let mode = 'have';
  let type = 'all';
  let seq = 0;
  let deb;
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Search your library', 'aria-label': 'Search the library', autocomplete: 'off' });
  const out = h('div', { class: 'lib-out' });
  const seg = (list, get, set, label) => {
    const btns = list.map(([k, text]) => h('button', { type: 'button', 'aria-pressed': k === get() ? 'true' : 'false', text, onclick: () => { set(k); btns.forEach((b, i) => b.setAttribute('aria-pressed', list[i][0] === k ? 'true' : 'false')); find(); } }));
    return h('div', { class: 'seg small', role: 'group', 'aria-label': label }, btns);
  };
  const modeSeg = seg([['have', 'In my library'], ['add', 'Add new']], () => mode, (k) => {
    mode = k;
    input.placeholder = k === 'have' ? 'Search your library' : 'Find a movie or show to add';
  }, 'Library or add new');
  const types = [['all', 'All'], c.radarr ? ['movie', 'Movies'] : null, c.sonarr ? ['show', 'Shows'] : null].filter(Boolean);
  // The logo follows All / Movies / Shows: Radarr for movies, Sonarr for shows, both for all
  const logos = h('span', { class: 'head-logos', 'aria-hidden': 'true' });
  const paintLogos = () => {
    const shown = type === 'movie' ? ['radarr'] : type === 'show' ? ['sonarr'] : ids;
    logos.dataset.shows = shown.join(' ');
    clear(logos, logoRow(shown));
  };
  paintLogos();
  const typeSeg = types.length > 2 ? seg(types, () => type, (k) => { type = k; paintLogos(); }, 'Movies, shows or both') : null;
  const sec = h('section', { class: 'card s12 libcard' },
    h('div', { class: 'card-head' }, h('h2', { class: 'with-logos' }, logos, 'Library'), modeSeg),
    h('form', { class: 'toolbar', role: 'search', style: 'margin-bottom:0', onsubmit: (e) => { e.preventDefault(); find(); } }, input, typeSeg),
    out);
  input.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(find, 350); });
  hint();
  return sec;

  function hint() {
    clear(out, h('p', { class: 'muted', style: 'margin-top:12px', text: mode === 'have' ? 'Type a title to jump to it.' : 'Type a title to add a movie or show to your Watchlist.' }));
  }
  async function find() {
    const term = input.value.trim();
    if (term.length < 2) return hint();
    const my = ++seq;
    clear(out, h('p', { class: 'muted', style: 'margin-top:12px' }, rolling(), mode === 'have' ? ' Looking…' : ' Searching…'));
    try {
      if (mode === 'have') {
        const path = type === 'movie' ? 'movies' : type === 'show' ? 'shows' : 'all';
        const d = await api(`/library/${path}?${new URLSearchParams({ q: term, sort: 'title', limit: '12' })}`);
        if (my !== seq) return;
        if (!d.items.length) {
          return clear(out, h('p', { class: 'muted', style: 'margin-top:12px' }, `Nothing in your library matches “${term}”. `,
            h('button', { class: 'linkbtn', type: 'button', text: 'Look for it to add →', onclick: () => modeSeg.querySelectorAll('button')[1].click() })));
        }
        clear(out, h('div', { class: 'row-scroll tight', style: 'margin-top:14px' }, d.items.map((it) => {
          const kind = it.kind || (path === 'movies' ? 'movie' : 'show');
          return pcard(`#/${kind}/${it.id}`, it.poster, it.title, kind === 'show' ? plural(it.episodes, 'episode') : (it.year ? String(it.year) : ''), { pct: it.progress ? it.progress.pct : 0, done: it.progress && it.progress.done });
        })), d.total > d.items.length ? h('a', { class: 'lbl', style: 'display:block;margin-top:8px;color:var(--cyan)', href: `#/library?tab=${type === 'movie' ? 'movies' : type === 'show' ? 'shows' : 'all'}`, text: `All ${d.total} matches in the Library →` }) : null);
        return;
      }
      const d = await api(`/search?term=${encodeURIComponent(term)}&type=${type}`);
      if (my !== seq) return;
      const errs = (d.errors || []).map((e) => h('p', { class: 'err-line', style: 'margin-top:12px', text: e }));
      if (!d.results.length) return clear(out, errs, h('p', { class: 'muted', style: 'margin-top:12px', text: `Nothing found for “${term}”.` }));
      clear(out, errs, h('div', { class: 'row-scroll tight adds', style: 'margin-top:14px' }, d.results.map(addCard)));
    } catch (err) {
      if (my === seq) clear(out, h('p', { class: 'err-line', style: 'margin-top:12px', text: err.message }));
    }
  }
}

/** A dashboard row or tile: a link into the Library when there is one, a plain box otherwise. */
const maybeLink = (href, attrs, ...kids) => (href ? h('a', { ...attrs, class: `${attrs.class || ''} linky`.trim(), href }, ...kids) : h('div', attrs, ...kids));
const listHref = (it) => (it.libraryId ? `#/${it.type === 'movie' ? 'movie' : 'show'}/${it.libraryId}` : '#/list');

/* Tell people when something on their list becomes ready: only after it was actually on its way (not when Radarr or
   Sonarr were just restarting and came back), once per title on this device, and as one toast when several land at once */
const ON_THE_WAY = new Set(['downloading', 'partial', 'unpacking', 'importing', 'queued', 'searching', 'stuck', 'paused']);
function watchReady(items) {
  const first = S.lastStates.size === 0;
  let told = [];
  try { told = JSON.parse(localStorage.getItem('sb.readyTold') || '[]'); } catch { /* start fresh */ }
  const fresh = [];
  for (const it of items) {
    const prev = S.lastStates.get(it.id);
    const key = `${it.type}:${String(it.title).toLowerCase()}:${it.year || ''}`;
    if (!first && ON_THE_WAY.has(prev) && it.progress.state === 'ready' && !told.includes(key) && !fresh.some((x) => x.key === key)) fresh.push({ key, title: it.title });
    S.lastStates.set(it.id, it.progress.state);
  }
  if (!fresh.length) return;
  localStorage.setItem('sb.readyTold', JSON.stringify([...fresh.map((x) => x.key), ...told].slice(0, 200)));
  if (fresh.length === 1) toast(`${fresh[0].title} is ready`, 'Enjoy the show.');
  else toast(`${fresh.length} things on your Watchlist are ready`, fresh.slice(0, 3).map((x) => x.title).join(', ') + (fresh.length > 3 ? '…' : ''));
}

/* ================= Watchlist ================= */

/* Where a list item comes from, when it isn't only SignalBox: small logo chips */
const SOURCE_NAME = { plex: 'Plex watchlist', jellyfin: 'Jellyfin watchlist', seerr: 'Seerr', pulsarr: 'Pulsarr', ombi: 'Ombi', signalbox: 'SignalBox' };
function sourceChips(it) {
  const all = it.sources || (it.source ? [it.source] : []);
  // A request made in SignalBox needs no tag, unless the same title was asked for somewhere else too
  const list = it.members && all.length > 1 ? all : all.filter((x) => x !== 'signalbox');
  if (!list.length) return null;
  const when = (x) => (it.members || []).filter((m) => m.source === x && m.createdAt).map((m) => `${m.who ? `${m.who}, ` : ''}${ago(m.createdAt)}`).join(' · ');
  return h('span', { class: 'src-chips' }, list.map((x) => h('span', { class: 'src-chip', title: `From ${SOURCE_NAME[x] || x}${when(x) ? ` (${when(x)})` : ''}` }, x === 'signalbox' ? h('img', { src: '/logo.svg', alt: '', width: 14, height: 14 }) : svcLogo(x, SOURCE_NAME[x] || x, 14), h('span', { text: x === 'plex' ? 'Plex' : x === 'jellyfin' ? 'Jellyfin' : SOURCE_NAME[x] || x }))));
}

/** Everyone who asked for a title: their pictures, and their names in words */
const faces = (it, size) => h('span', { class: 'faces' }, (it.people || (it.who ? [it.who] : [])).slice(0, 4).map((p) => avatar(p.name, p.color, size, p.avatar, p.avatarBg)));
function askers(it) {
  const names = (it.people || (it.who ? [it.who] : [])).map((p) => p.name);
  if (names.length > 3) return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
}

function listItem(it, { onRemove, showWho, onGet } = {}) {
  const p = it.progress;
  const color = STATE_COLOR[p.state] || 'var(--cyan)';
  const acts = h('div', { class: 'acts' });
  // Only SignalBox's own requests can be removed here; synced ones are removed in their own app
  // (a line on the Requests page can hold several people's)
  const own = it.members ? it.members.filter((m) => !m.synced).map((m) => m.id) : typeof it.id === 'number' ? [it.id] : [];
  if (onRemove && own.length) {
    const rm = h('button', { class: 'btn small ghost', type: 'button', text: own.length > 1 ? 'Remove for everyone' : 'Remove' });
    rm.addEventListener('click', async () => {
      busy(rm, true, 'Removing…');
      try { for (const id of own) await api(`/list/${id}/remove`, { method: 'POST' }); onRemove(); } catch (err) { toast('Couldn\'t remove it', err.message, 'err'); busy(rm, false); }
    });
    acts.append(rm);
  }
  // Seerr couldn't send it on (Requests page, admins)
  const failed = (it.members || []).filter((m) => m.retryId);
  if (onRemove && failed.length) {
    const again = h('button', { class: 'btn small primary', type: 'button', text: 'Try again' });
    again.addEventListener('click', async () => {
      busy(again, true, 'Trying…');
      try {
        for (const m of failed) await api(`/requests/ext/seerr/${m.retryId}/retry`, { method: 'POST' });
        toast(`Trying ${it.title} again`, `Seerr is sending it to ${it.type === 'movie' ? 'Radarr' : 'Sonarr'}. If it fails again, look in Seerr's log for the reason.`);
        onRemove();
      } catch (err) { toast('Couldn\'t try it again', err.message, 'err'); busy(again, false, 'Try again'); }
    });
    acts.append(again);
  }
  // On a watchlist but not in Radarr/Sonarr yet: request it from here
  if (onGet && it.synced && !it.libraryId && it.extId && p.state === 'paused') {
    const get = h('button', { class: 'btn small primary', type: 'button', text: 'Get it' });
    get.addEventListener('click', async () => {
      busy(get, true, 'Adding…');
      try {
        const out = await api('/list', { method: 'POST', body: { type: it.type, extId: it.extId } });
        toast(`Added ${it.title}`, out.request.status === 'pending' ? 'Waiting for the admin\'s OK. You\'ll see it start here.' : 'It\'s on its way. Watch the progress below.');
        onGet();
      } catch (err) { toast('Couldn\'t add it', err.message, 'err'); busy(get, false, 'Get it'); }
    });
    acts.append(get);
  }
  // Not watchable yet: the trailer is the next best thing
  if (p.state !== 'ready') { const tb = trailerBtn(it); if (tb) acts.append(tb); }
  const href = it.libraryId ? listHref(it) : null;
  const chips = sourceChips(it);
  const kind = it.type === 'movie' ? 'Movie' : `Show${it.seasons ? ` · season ${it.seasons.join(', ')}` : ''}`;
  return h('article', { class: `mi ${p.state}` }, href ? h('a', { class: 'linky', href, 'aria-hidden': 'true', tabindex: '-1' }, poster(it.poster, it.title)) : poster(it.poster, it.title),
    h('div', { class: 'grow' },
      h('div', { class: 'top-line' },
        h('h3', { class: 'ellipsis' }, href ? h('a', { class: 'linky', href, text: it.title }) : it.title, it.year ? h('span', { class: 'muted', style: 'font-weight:400', text: ` · ${it.year}` }) : null),
        h('span', { class: 'state', style: `color:${color}`, text: p.label })),
      bar(p.pct, color, true),
      h('p', { class: 'why', text: p.why }),
      showWho && it.who ? h('div', { class: 'row wrap', style: 'margin-top:8px;font-size:13px' }, faces(it, 22), h('span', { class: 'muted', text: `${askers(it)} · ${kind}${it.is4k ? ' · 4K' : ''} · ${ago(it.createdAt)}` }), chips)
        : chips ? h('div', { class: 'row wrap', style: 'margin-top:8px' }, chips) : null,
      acts.childElementCount ? acts : null));
}

function renderList() {
  document.title = 'Watchlist · SignalBox';
  const c = S.connected;
  const main = shell('/list',
    h('div', { class: 'title-row' }, h('h1', { text: 'Watchlist' }), h('span', { class: 'lbl', text: 'Updates live' })));

  if (!c.radarr && !c.sonarr) {
    add(main, h('section', { class: 'card empty' }, h('b', { text: 'Requests aren\'t set up yet' }),
      S.me.role === 'admin' ? h('span', null, 'Connect Radarr or Sonarr in ', h('a', { href: '#/settings/services', text: 'Settings → Services' }), '.') : 'Ask your admin to connect Radarr and Sonarr.'));
    return;
  }

  // Search
  let type = 'all';
  const input = h('input', { class: 'input', type: 'search', id: 'find', placeholder: 'Find a movie or show to add', 'aria-label': 'Find a movie or show', autocomplete: 'off' });
  const segBtns = [['all', 'All'], ['movie', 'Movies'], ['show', 'Shows']].filter(([k]) => k === 'all' || (k === 'movie' ? c.radarr : c.sonarr))
    .map(([k, label]) => h('button', { type: 'button', 'aria-pressed': k === type ? 'true' : 'false', text: label, onclick: (e) => { type = k; segBtns.forEach((b) => b.setAttribute('aria-pressed', b === e.currentTarget ? 'true' : 'false')); find(); } }));
  const results = h('div');
  const searchCard = h('section', { class: 'card', style: 'margin-bottom:24px' },
    h('form', { class: 'searchbar', role: 'search', onsubmit: (e) => { e.preventDefault(); find(); } }, input, segBtns.length > 2 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Type' }, segBtns) : null, h('button', { class: 'btn primary', type: 'submit', text: 'Search' })),
    results);
  const listBox = h('div', { class: 'mylist' });
  const syncNote = h('p', { class: 'muted sync-note', hidden: true });
  const syncErrs = h('div');
  add(main, searchCard, syncNote, syncErrs, listBox);

  let mineIds = new Set();
  let seq = 0;
  let debounce;
  input.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(find, 450); });

  async function find() {
    const term = input.value.trim();
    if (term.length < 2) { clear(results); return; }
    const my = ++seq;
    clear(results, h('p', { class: 'muted', style: 'margin-top:16px' }, rolling(), ' Searching…'));
    let d;
    try { d = await api(`/search?term=${encodeURIComponent(term)}&type=${type}`); } catch (err) { if (my === seq) clear(results, h('p', { class: 'err-line', style: 'margin-top:16px', text: err.message })); return; }
    if (my !== seq) return;
    const errs = (d.errors || []).map((e) => h('p', { class: 'err-line', style: 'margin-top:12px', text: e }));
    if (!d.results.length) return clear(results, errs, h('p', { class: 'muted', style: 'margin-top:16px', text: `Nothing found for “${term}”.` }));
    clear(results, errs, h('div', { class: 'results' }, d.results.map((r) => {
      const key = `${r.type}:${r.extId}`;
      const btn = h('button', { class: 'btn small primary', type: 'button', text: 'Add to Watchlist' });
      if (mineIds.has(key)) { btn.disabled = true; btn.textContent = 'On your Watchlist'; }
      btn.addEventListener('click', async () => {
        busy(btn, true, 'Adding…');
        try {
          const out = await api('/list', { method: 'POST', body: { type: r.type, extId: r.extId } });
          const st = out.request.status;
          toast(out.already ? `${r.title} is already on your Watchlist` : `Added ${r.title}`, st === 'pending' ? 'Waiting for the admin\'s OK. You\'ll see it start here.' : r.hasFile ? 'It\'s in the library, ready when you are.' : st === 'approved' ? 'It\'s on its way. Watch the progress below.' : '');
          busy(btn, false, 'On your Watchlist');
          btn.disabled = true;
          mineIds.add(key);
          loadList();
        } catch (err) {
          toast('Couldn\'t add it', err.message, 'err');
          busy(btn, false, 'Add to Watchlist');
        }
      });
      // Admins can add a show without searching, then pick a season pack by hand from its page
      const quiet = S.me.role === 'admin' && r.type === 'show' && !r.libraryId && !mineIds.has(key)
        ? h('button', { class: 'btn small ghost', type: 'button', text: 'Add without searching', title: 'Sonarr won\'t search yet, so you can pick a season pack under Find releases' })
        : null;
      if (quiet) {
        quiet.addEventListener('click', async () => {
          busy(quiet, true, 'Adding…');
          try {
            const out = await api('/list', { method: 'POST', body: { type: r.type, extId: r.extId, search: false } });
            const lib = out.request.libraryId;
            toast(`Added ${r.title} without searching`, 'Open it and use ⋯ → Find releases to pick a season pack.');
            mineIds.add(key);
            btn.disabled = true; btn.textContent = 'On your Watchlist';
            clear(quiet.parentNode, btn, lib ? h('a', { class: 'btn small', href: `#/show/${lib}`, text: 'Open' }) : null);
            loadList();
          } catch (err) { toast('Couldn\'t add it', err.message, 'err'); busy(quiet, false, 'Add without searching'); }
        });
      }
      return h('div', { class: 'res' }, poster(r.poster, r.title, 'lg'),
        h('div', null, h('div', { class: 't', text: r.title }), h('div', { class: 'd', text: [r.year, r.type === 'movie' ? 'Movie' : `Show${r.seasons ? ` · ${r.seasons} season${r.seasons === 1 ? '' : 's'}` : ''}`].filter(Boolean).join(' · ') }),
          r.libraryId ? h('div', { class: 'd', style: 'color:var(--green)', text: r.type === 'movie' && r.hasFile ? 'In the library' : 'Already being tracked' }) : null),
        h('div', { class: 'res-btns' }, btn, quiet, trailerBtn(r)));
    })));
  }

  async function loadList() {
    let d;
    try { d = await api('/list'); } catch (err) { clear(listBox, h('p', { class: 'err-line', text: err.message })); return; }
    watchReady(d.items);
    // A watchlist title that isn't in Radarr/Sonarr yet can still be added from search
    mineIds = new Set(d.items.filter((x) => !x.synced || x.libraryId).map((x) => `${x.type}:${x.extId}`));
    const linked = d.linked || {};
    const from = [linked.plex ? `Plex watchlist (${linked.plex})` : '', linked.jellyfin ? `Jellyfin watchlist (${linked.jellyfin})` : ''].filter(Boolean);
    syncNote.hidden = !from.length;
    syncNote.textContent = from.length ? `Also showing your ${from.join(' and ')}. Remove those in their own app.` : '';
    clear(syncErrs, (d.errors || []).map((e) => h('p', { class: 'err-line', style: 'margin-bottom:12px', text: e })));
    if (!d.items.length) {
      clear(listBox, h('div', { class: 'card empty' }, h('b', { text: 'Your Watchlist is empty' }), 'Search above for a movie or show. You\'ll see its progress here, and why if it\'s not moving yet.'));
      return;
    }
    clear(listBox, d.items.map((it) => listItem(it, { onRemove: loadList, onGet: loadList })));
  }
  every(3000, loadList);
  if (matchMedia('(min-width: 641px)').matches) input.focus();
}

/* ================= Search everything ================= */

/* One box for everything, like Plex: what you can watch, your music and books, and titles you could add.
   Each part fills in as soon as its own answer comes back. The words stay in the address, so Back returns here. */
function renderSearch(q) {
  document.title = 'Search · SignalBox';
  const c = S.connected;
  const video = c.radarr || c.sonarr;
  const what = [video ? 'movies, shows' : '', c.navidrome ? 'music' : '', c.audiobookshelf ? (S.shelf && S.shelf.hasPodcasts ? 'books, podcasts' : 'books') : ''].filter(Boolean);
  const input = h('input', { class: 'input big-search', type: 'search', id: 'search-all', placeholder: `Search ${what.length ? what.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'everything'}`, 'aria-label': 'Search everything', autocomplete: 'off', value: q.get('q') || '' });
  const out = h('div', { class: 'search-out', 'aria-live': 'polite' });
  const main = shell('/search', h('h1', { class: 'sr', text: 'Search' }), h('form', { class: 'search-top', role: 'search', onsubmit: (e) => { e.preventDefault(); run(); } }, icon('search'), input), out);
  if (!video && !c.navidrome && !c.audiobookshelf) {
    add(main, h('section', { class: 'card empty' }, h('b', { text: 'Nothing to search yet' }), S.me.role === 'admin' ? h('span', null, 'Connect Radarr, Sonarr, Navidrome or Audiobookshelf in ', h('a', { href: '#/settings/services', text: 'Settings → Services' }), '.') : 'Ask your admin to connect a library.'));
    return;
  }
  let seq = 0;
  let deb;
  const hint = () => clear(out, h('p', { class: 'muted', text: 'Type at least two letters. Press / on any page to come back here.' }));
  const section = (title, ...kids) => h('section', { class: 'drow', 'aria-label': title }, h('h2', { class: 'lbl', text: title }), ...kids);
  input.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(run, 300); });
  followRows(out);
  input.focus();
  if (input.value.trim().length >= 2) run(); else hint();

  function run() {
    const term = input.value.trim();
    setHash(term ? `#/search?${new URLSearchParams({ q: term })}` : '#/search');
    if (term.length < 2) { seq++; hint(); return; }
    const my = ++seq;
    // Fixed slots keep the order steady while the answers arrive at different times
    const slots = { cats: h('div'), lib: h('div'), lists: h('div'), music: h('div'), books: h('div'), pods: h('div'), add: h('div') };
    const waiting = h('p', { class: 'muted' }, rolling(), ' Searching…');
    const none = h('p', { class: 'muted', hidden: true, text: `Nothing matches “${term}”.` });
    clear(out, waiting, slots.cats, slots.lib, slots.lists, slots.music, slots.books, slots.pods, slots.add, none);
    let left = 0;
    let found = 0;
    const part = (slot, p, paint) => {
      left++;
      p.then((d) => { if (my === seq) { const el = paint(d); if (el) { found++; clear(slot, el); } } })
        .catch((err) => { if (my === seq) clear(slot, h('p', { class: 'err-line', text: err.message })); })
        .finally(() => { if (my !== seq) return; left--; waiting.hidden = found > 0 || left === 0; none.hidden = left > 0 || found > 0; });
    };
    let libIds = new Set();
    const libP = video ? api(`/library/all?${new URLSearchParams({ q: term, sort: 'title', limit: '24' })}`) : Promise.resolve({ items: [] });
    const libDone = libP.then((d) => { libIds = new Set(d.items.map((it) => `${it.kind}:${it.id}`)); }).catch(() => {});
    if (video) {
      part(slots.cats, api(`/categories?${new URLSearchParams({ q: term })}`), (d) => (d.items.length ? section('Categories', h('div', { class: 'row-scroll' }, d.items.map(categoryCard))) : null));
      part(slots.lib, libP, (d) => (d.items.length ? section(`Movies and shows${d.total > d.items.length ? ` · ${d.total}` : ''}`,
        h('div', { class: 'row-scroll' }, d.items.map((it) => pcard(`#/${it.kind}/${it.id}`, it.poster, it.title,
          it.kind === 'show' ? plural(it.episodes || 0, 'episode') : (it.year ? String(it.year) : 'Movie'), { pct: it.progress ? it.progress.pct : 0, done: it.progress && it.progress.done })))) : null));
    }
    if (video) {
      const hit = (d) => d.items.filter((x) => x.title.toLowerCase().includes(term.toLowerCase()));
      part(slots.lists, Promise.all([c.radarr ? api('/collections') : { items: [] }, api('/playlists')]).then(([a, b]) => [...hit(a).map(collectionTile), ...hit(b).map(playlistCard)]),
        (cards) => (cards.length ? section('Collections and playlists', h('div', { class: 'row-scroll' }, cards)) : null));
    }
    if (c.navidrome) {
      part(slots.music, api(`/music/find?${new URLSearchParams({ q: term })}`), (r) => {
        if (!r.artists.length && !r.albums.length && !r.songs.length) return null;
        return h('div', null,
          r.artists.length ? section('Artists', h('div', { class: 'row-scroll' }, r.artists.map((a) => pcard(`#/music/artist/${a.id}`, a.cover, a.name, plural(a.albums, 'album'), { book: true })))) : null,
          musicShelf('Albums', r.albums),
          r.songs.length ? section('Songs', songList(r.songs.slice(0, 8), { showAlbum: true })) : null);
      });
    }
    if (c.audiobookshelf) {
      part(slots.books, api(`/books/list?${new URLSearchParams({ q: term, sort: 'title', offset: '0', limit: '12' })}`), (d) => (d.items.length ? section('Books',
        h('div', { class: 'row-scroll' }, d.items.map((b) => pcard(`#/book/${b.id}`, b.cover, b.title, b.author, { book: true, pct: b.progress ? b.progress.pct : 0, done: b.progress && b.progress.done })))) : null));
      part(slots.pods, api(`/podcasts?${new URLSearchParams({ q: term })}`), (d) => (d.shows.length || d.recent.length ? h('div', null,
        d.shows.length ? section('Podcasts', h('div', { class: 'row-scroll' }, d.shows.map(showCard))) : null,
        d.recent.length ? section('Podcast episodes', h('div', { class: 'divided' }, d.recent.slice(0, 6).map((e) => epRow(e)))) : null) : null));
    }
    if (video) {
      // Titles you don't have yet. Ones already in the library show up above instead.
      part(slots.add, api(`/search?${new URLSearchParams({ term, type: 'all' })}`).then(async (d) => { await libDone; return d; }), (d) => {
        const fresh = d.results.filter((r) => !r.libraryId || !libIds.has(`${r.type}:${r.libraryId}`)).slice(0, 18);
        if (!fresh.length) return null;
        return section('Add to your Watchlist', h('div', { class: 'row-scroll tight adds' }, fresh.map(addCard)));
      });
    }
  }
}

/** A Trailer button for a title you may not have yet (search results, Watchlist, Requests).
 *  Movies usually bring Radarr's trailer id along; otherwise the server looks one up when it's pressed. */
function trailerBtn(r, cls = 'btn small ghost') {
  if (!r || !r.extId || !['movie', 'show'].includes(r.type)) return null;
  const b = h('button', { class: `${cls} tbtn`, type: 'button', 'aria-label': `Watch the trailer for ${r.title || 'this'}` }, icon('play'), h('span', { text: 'Trailer' }));
  let yt = r.trailer || null;
  b.addEventListener('click', async () => {
    if (!yt) {
      b.disabled = true;
      try {
        const d = await api(`/trailer/${r.type}/${r.extId}${r.tmdbId ? `?tmdb=${r.tmdbId}` : ''}`);
        if (!d.youtube) { toast('No trailer yet', d.why || 'Couldn\'t find one for this title.'); return; }
        yt = d.youtube;
      } catch (err) { toast('Couldn\'t get the trailer', err.message, 'err'); return; } finally { b.disabled = false; }
    }
    youtubeTrailer(yt);
  });
  return b;
}

/** A title from TMDB you could put on your Watchlist (or open, when it's already being tracked) */
function addCard(r) {
  const open = r.libraryId ? `#/${r.type}/${r.libraryId}` : null;
  const btn = open ? h('a', { class: 'btn small', href: open, text: 'Open' }) : h('button', { class: 'btn small primary', type: 'button', text: 'Add to Watchlist' });
  if (!open) {
    btn.addEventListener('click', async () => {
      busy(btn, true, 'Adding…');
      try {
        const r2 = await api('/list', { method: 'POST', body: { type: r.type, extId: r.extId } });
        toast(r2.already ? `${r.title} is already on your Watchlist` : `Added ${r.title}`, r2.request.status === 'pending' ? 'Waiting for the admin\'s OK.' : 'It\'s on its way. Follow it on your Watchlist.');
        busy(btn, false, 'On your Watchlist');
        btn.disabled = true;
      } catch (err) { toast('Couldn\'t add it', err.message, 'err'); busy(btn, false, 'Add to Watchlist'); }
    });
  }
  return h('div', { class: 'res' }, h('a', { class: 'linky', href: titleHref(r), title: `Open ${r.title}` }, poster(r.poster, r.title, 'lg'), h('div', { class: 't ellipsis', text: r.title })),
    h('div', { class: 'd', text: [r.year, r.type === 'movie' ? 'Movie' : 'Show'].filter(Boolean).join(' · ') }), h('div', { class: 'res-btns' }, btn, trailerBtn(r)));
}

/** Where a title's page is: the library's own page once it's in there, else the page for a title you don't have yet */
const titleHref = (r) => (r.libraryId ? `#/${r.type}/${r.libraryId}` : `#/title/${r.type}/${r.extId}`);

/** One title in the Trending row */
function trendTile(r) {
  const t = r.hasFile ? ['In library', 'var(--green)'] : r.libraryId ? ['Tracked', 'var(--amber)'] : r.listed ? ['On Watchlist', 'var(--amber)'] : null;
  return h('a', { class: 'linky', href: titleHref(r), title: `Open ${r.title}` },
    h('div', { class: 'trend-pic' }, poster(r.poster, r.title, 'lg'), t ? h('span', { class: 'trend-tag', style: `color:${t[1]}`, text: t[0] }) : null),
    h('div', { class: 't ellipsis', text: r.title }), h('div', { class: 'd', text: [r.year, r.type === 'movie' ? 'Movie' : 'Show'].filter(Boolean).join(' · ') }));
}

/** A movie or show that isn't in the library: the same page as one that is, with Add to Watchlist where Play would be */
async function renderTitle(kind, extId) {
  const main = loadingPage('/library');
  let m;
  try { m = await api(`/title/${kind}/${extId}`); } catch (err) { failedPage(main, err, '#/', 'Back to Home'); return; }
  if (!main.isConnected) return; // they've gone to another page already
  // It made it into the library: that page has everything (replaced, so Back doesn't come through here again)
  if (m.libraryId) { location.replace(`#/${kind}/${m.libraryId}`); return; }
  document.title = `${m.title} · SignalBox`;
  const addBtn = ibtn('button', m.listed ? 'checked' : 'plus', m.listed ? 'On your Watchlist' : 'Add to Watchlist', { class: 'play words', disabled: m.listed });
  addBtn.addEventListener('click', async () => {
    addBtn.disabled = true;
    try {
      const d = await api('/list', { method: 'POST', body: { type: kind, extId: m.extId } });
      toast(d.already ? `${m.title} is already on your Watchlist` : `Added ${m.title}`, d.request.status === 'pending' ? 'Waiting for the admin\'s OK.' : 'It\'s on its way. Follow it on your Watchlist.');
      if (addBtn.isConnected) renderTitle(kind, extId);
    } catch (err) { toast('Couldn\'t add it', err.message, 'err'); addBtn.disabled = false; }
  });
  const btns = h('div', { class: 'dbtns ibtns' }, addBtn, m.listed ? ibtn('a', 'list', 'Watchlist', { href: '#/list' }) : null);
  clear(main,
    backdrop(m.fanart, m.poster),
    h('a', { class: 'lbl back', href: '#/', text: '← Back', onclick: (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } } }),
    h('section', { class: 'dhero', 'aria-label': m.title },
      h('h1', { text: m.title }),
      facts([m.year, kind === 'movie' ? (m.runtime ? hoursMin(m.runtime * 60) : null) : (m.seasons ? plural(m.seasons, 'season') : null), m.network, m.rating, (m.genres || []).join(', ')]),
      m.overview ? h('p', { class: 'dsum', text: m.overview }) : null,
      h('p', { class: 'muted', text: m.progress ? `${m.progress.label} · ${m.progress.why}` : 'Not in your library yet.' }),
      btns),
    m.cast.length ? h('section', { class: 'drow', 'aria-label': 'Cast' }, h('h2', { class: 'lbl', text: 'Cast' }), h('div', { class: 'row-scroll people' }, m.cast.map(personCard))) : null,
    m.similar.length ? h('section', { class: 'drow', 'aria-label': 'In your library' }, h('h2', { class: 'lbl', text: 'Like this, in your library' }), h('div', { class: 'row-scroll' }, m.similar.map((it) => pcard(`#/${it.kind}/${it.id}`, it.poster, it.title,
      it.kind === 'show' ? `Show · ${plural(it.episodes, 'episode')}` : (it.year ? String(it.year) : ''))))) : null);
  enter(main);
  // The trailer button (and a movie's muted preview), once there's a trailer to show
  const trailer = (yt) => {
    if (!btns.isConnected || !yt) return;
    addBtn.after(ibtn('button', 'trailer', 'Trailer', { onclick: () => youtubeTrailer(yt) }));
    if (kind === 'movie') preview(null, yt);
  };
  if (m.trailer) trailer(m.trailer);
  else api(`/trailer/${kind}/${m.extId}${m.tmdbId ? `?tmdb=${m.tmdbId}` : ''}`).then((d) => trailer(d.youtube)).catch(() => {});
}

/* ================= Requests (admin) ================= */

/** An approved or denied request: who asked, when it was decided, and the reason if there was one */
function decidedRow(it) {
  const ok = it.status === 'approved';
  // Approved ones that Radarr / Sonarr track open their movie or show page (the trailer button stays separate)
  const href = ok && it.libraryId ? listHref(it) : null;
  const label = `Open ${it.title}`;
  return h('div', { class: 'li' }, href ? h('a', { class: 'linky', href, tabindex: '-1', 'aria-hidden': 'true' }, poster(it.poster, it.title)) : poster(it.poster, it.title),
    h(href ? 'a' : 'div', href ? { class: 'grow linky req-open', href, title: label } : { class: 'grow' },
      h('b', { class: 'ellipsis', style: 'display:block', text: `${it.title}${it.year ? ` (${it.year})` : ''}` }),
      h('div', { class: 'row wrap', style: 'margin-top:4px;font-size:13px' }, faces(it, 20),
        h('span', { class: 'muted', text: `${askers(it)} · ${it.type === 'movie' ? 'Movie' : 'Show'} · ${ok ? 'approved' : 'denied'} ${ago(it.decidedAt || it.createdAt)}` }), sourceChips(it)),
      it.note ? h('div', { class: 'meta', style: 'margin-top:4px', text: it.note }) : null),
    ok && it.progress ? h('span', { class: 'chip', style: `color:${STATE_COLOR[it.progress.state] || 'var(--muted)'}`, text: it.progress.label }) : null,
    trailerBtn(it));
}

/** Small tabs in a card's header area: [[value, label]], with an optional count on each */
function segTabs(tabs, first, onChange) {
  let cur = first;
  const counts = {};
  const btns = tabs.map(([v, label]) => {
    counts[v] = h('span', { class: 'n' });
    return h('button', { type: 'button', 'aria-pressed': String(v === cur), 'data-v': v, onclick: () => {
      cur = v;
      btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === cur)));
      onChange(cur);
    } }, h('span', { text: label }), counts[v]);
  });
  return {
    el: h('div', { class: 'seg small counts', role: 'group', 'aria-label': 'Show', style: 'margin-bottom:12px' }, btns),
    value: () => cur,
    count: (v, n) => { counts[v].textContent = n ? String(n) : ''; },
  };
}

function pendingRow(it, after) {
  const out = h('div');
  const approve = h('button', { class: 'btn small good', type: 'button', text: 'Approve' });
  const deny = h('button', { class: 'btn small warn', type: 'button', text: 'Deny' });
  const note = h('input', { class: 'input', placeholder: it.source === 'seerr' ? 'Reason (Seerr doesn\'t keep one)' : 'Reason (optional, they\'ll see it)', 'aria-label': 'Reason for denying', maxlength: 200, style: 'min-height:34px' });
  const confirmDeny = h('button', { class: 'btn small warn', type: 'button', text: 'Deny it' });
  const denyRow = h('div', { class: 'row', hidden: true, style: 'margin-top:8px' }, note, confirmDeny);
  // SignalBox's own requests, or ones waiting in Seerr / Pulsarr (decided there through SignalBox)
  // The same title waiting in several places is one line: one answer goes to all of them, SignalBox's own first
  const asks = [...it.members].sort((a, b) => Number(a.synced) - Number(b.synced));
  const answer = async (what, body) => {
    for (const m of asks) {
      try {
        await api(`${m.synced ? `/requests/ext/${m.decideSource}/${m.decideId}` : `/requests/${m.id}`}/${what}`, { method: 'POST', body });
      } catch (err) { throw asks.length > 1 && m.synced ? new Error(`${m.sourceName}: ${err.message}`) : err; }
    }
  };
  const sentTo = it.sources.length > 1 ? `Approved in ${it.sources.map((x) => SOURCE_NAME[x] || x).join(' and ')}. ${it.type === 'movie' ? 'Radarr' : 'Sonarr'} only adds it once.` : it.synced ? `${it.sourceName} sends it to ${it.type === 'movie' ? 'Radarr' : 'Sonarr'}` : `Sent to ${it.type === 'movie' ? 'Radarr' : 'Sonarr'}`;
  approve.addEventListener('click', async () => {
    busy(approve, true, 'Approving…');
    try { await answer('approve'); toast(`Approved ${it.title}`, sentTo); answeredRow(); } catch (err) { msg(out, err.message); busy(approve, false); }
  });
  deny.addEventListener('click', () => { denyRow.hidden = !denyRow.hidden; if (!denyRow.hidden) note.focus(); });
  confirmDeny.addEventListener('click', async () => {
    busy(confirmDeny, true, 'Denying…');
    try { await answer('deny', { note: note.value }); answeredRow(); } catch (err) { msg(out, err.message); busy(confirmDeny, false); }
  });
  // The last one stays until the list says that everything's done
  const answeredRow = () => { if (line.parentElement && line.parentElement.children.length > 1) closeGap(line, after); else after(); };
  const line = h('div', { class: 'li', style: 'align-items:flex-start' }, poster(it.poster, it.title),
    h('div', { class: 'grow' },
      h('b', { style: 'display:block', text: `${it.title}${it.year ? ` (${it.year})` : ''}` }),
      h('div', { class: 'row wrap', style: 'margin:4px 0 10px;font-size:13px' }, faces(it, 20), h('span', { class: 'muted', text: `${askers(it)} · ${it.type === 'movie' ? 'Movie' : 'Show'}${it.seasons ? ` · season ${it.seasons.join(', ')}` : ''}${it.is4k ? ' · 4K' : ''} · ${ago(it.createdAt)}` }), sourceChips(it)),
      it.error ? h('p', { class: 'err-line', style: 'margin-bottom:8px', text: `Last try: ${it.error}` }) : null,
      h('div', { class: 'btns' }, approve, deny, trailerBtn(it)), denyRow, out));
  return line;
}

function renderRequests(q = new URLSearchParams()) {
  document.title = 'Requests · SignalBox';
  const pendingBox = h('div', { class: 'divided' });
  const allBox = h('div', { class: 'mylist' });
  const errBox = h('div');
  const reported = S.connected.seerr ? problemsCard() : null;
  const main = shell('/requests',
    h('div', { class: 'title-row' }, h('h1', { text: 'Requests' }), h('a', { class: 'btn', href: '#/settings/requests', text: 'Approval rules' })),
    h('section', { class: 'card', style: 'margin-bottom:24px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Waiting for your OK' })), pendingBox),
    reported && reported.el,
    h('h2', { style: 'margin:0 0 14px', text: 'Everyone\'s Watchlists' }), errBox, allBox);
  void main;
  async function load() {
    let d;
    try { d = await api('/requests'); } catch (err) { clear(allBox, h('p', { class: 'err-line', text: err.message })); return; }
    clear(errBox, (d.errors || []).map((e) => h('p', { class: 'err-line', style: 'margin-bottom:12px', text: e })));
    const pending = d.items.filter((x) => x.status === 'pending');
    clear(pendingBox, pending.length ? pending.map((it) => pendingRow(it, load)) : h('div', { class: 'empty' }, h('b', { text: 'All caught up' }), 'When someone adds something that needs your OK, it shows up here.'));
    const rest = d.items.filter((x) => x.status !== 'pending');
    clear(allBox, rest.length ? rest.map((it) => listItem(it, { showWho: true, onRemove: load })) : h('div', { class: 'card empty' }, h('b', { text: 'No requests yet' }), (S.connected.seerr || S.connected.pulsarr || S.connected.ombi) ? 'Everyone\'s Watchlist, and requests from Seerr, Pulsarr and Ombi, show up here with live progress.' : 'What everyone adds shows up here with live progress.'));
  }
  every(5000, load);
  if (reported) {
    every(30000, reported.load);
    if (/^\d{1,10}$/.test(q.get('problem') || '')) { history.replaceState(history.state, '', '#/requests'); problemSheet(q.get('problem'), reported.load); }
  }
}

/* ================= Reported problems (admin): what people say is wrong, from Seerr ================= */

const ABOUT = { video: 'Video', audio: 'Audio', subtitles: 'Subtitles', other: 'Something else' };
/** "Subtitles · Season 4, episode 2" */
const aboutText = (x) => [ABOUT[x.about], x.type === 'show' ? (x.season ? `Season ${x.season}${x.episode ? `, episode ${x.episode}` : ''}` : 'The whole show') : 'Movie'].join(' · ');

function problemsCard() {
  const list = h('div', { class: 'divided' });
  const el = h('section', { class: 'card probs', style: 'margin-bottom:24px', 'aria-label': 'Reported problems', hidden: true });
  const tabs = segTabs([['open', 'Open'], ['resolved', 'Fixed']], 'open', () => load().then(() => swapIn(list)));
  add(el, h('div', { class: 'card-head' }, h('h2', { text: 'Reported problems' }), svcLogo('seerr', 'Seerr', 22, true)), tabs.el, list);
  let used = false;
  const row = (x) => h('button', { class: 'li prob', type: 'button', onclick: () => problemSheet(x.id, load) }, poster(x.poster, x.title),
    h('span', { class: 'grow' },
      h('b', { text: `${x.title}${x.year ? ` (${x.year})` : ''}` }),
      h('span', { class: 'prob-said', text: x.message || 'They didn\'t say more.' }),
      h('span', { class: 'row wrap prob-by' }, faces(x, 20), h('span', { class: 'muted', text: `${x.who.name} · ${aboutText(x)} · ${ago(x.createdAt)}${x.replies ? ` · ${x.replies === 1 ? '1 reply' : `${x.replies} replies`}` : ''}` }))));
  async function load() {
    const which = tabs.value();
    let d;
    try { d = await api(`/problems?show=${which}`); } catch (err) { d = { error: err.message }; }
    if (which !== tabs.value()) return;
    if (d.error) { el.hidden = false; clear(list, h('p', { class: 'err-line', text: d.error })); return; }
    if (which === 'open') tabs.count('open', d.total);
    // Nobody has reported anything: no empty card in the way
    used = used || d.items.length > 0;
    if (!used && which === 'open') {
      try { used = (await api('/problems?show=resolved')).items.length > 0; } catch { /* the next look will do */ }
    }
    el.hidden = !used;
    refill(list, d.items, d.items.length ? d.items.map(row) : h('div', { class: 'empty' }, h('b', { text: which === 'open' ? 'Nothing to fix' : 'Nothing here yet' }), which === 'open' ? 'When someone reports a problem in Seerr, it shows up here.' : 'Problems you mark as fixed show up here.'),
      d.total > d.items.length ? h('p', { class: 'hint', text: `These are the newest ${d.items.length} of ${d.total}. The rest are in Seerr.` }) : null);
  }
  return { el, load };
}

/** One report: everything that was said, an answer, and a way to the movie or show it's about */
function problemSheet(id, changed = () => {}) {
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const title = h('h2', { text: 'Reported problem' });
  const sub = h('p', { class: 'muted', style: 'margin-top:4px' });
  const close = () => { if (dlg.open) dlg.close(); };
  const dlg = h('dialog', { class: 'sheet prob-sheet', 'aria-label': 'Reported problem' },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Reported in Seerr' }), title, sub),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })), body);
  dlg.addEventListener('close', () => takeAway(dlg));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  api(`/problems/${id}`).then(paint, (err) => clear(body, h('p', { class: 'err-line', text: err.message })));

  function paint(x) {
    title.textContent = `${x.title}${x.year ? ` (${x.year})` : ''}`;
    sub.textContent = `${aboutText(x)}${x.open ? '' : ' · Fixed'}`;
    const text = h('textarea', { class: 'input', rows: 3, maxlength: 2000, 'aria-label': 'Your reply', placeholder: `Reply to ${x.who.name}` });
    const send = h('button', { class: 'btn', type: 'button', text: 'Send', disabled: true });
    const mark = h('button', { class: `btn ${x.open ? 'good' : ''}`, type: 'button', text: x.open ? 'Mark as fixed' : 'Open it again' });
    const out = h('div');
    const label = () => { send.disabled = !text.value.trim(); if (x.open) mark.textContent = text.value.trim() ? 'Send and mark as fixed' : 'Mark as fixed'; };
    text.addEventListener('input', label);
    const go = async (btn, data, done) => {
      const other = btn === send ? mark : send;
      busy(btn, true);
      other.disabled = true;
      try {
        const next = await api(`/problems/${x.id}`, { method: 'POST', body: data });
        toast(done, x.title);
        changed();
        if (data.open === false) close(); else paint(next);
      } catch (err) { msg(out, err.message); busy(btn, false); other.disabled = false; label(); }
    };
    send.addEventListener('click', () => go(send, { message: text.value.trim() }, 'Reply sent'));
    mark.addEventListener('click', () => go(mark, { open: !x.open, ...(text.value.trim() ? { message: text.value.trim() } : {}) }, x.open ? 'Marked as fixed' : 'Opened again'));
    clear(body,
      h('div', { class: 'prob-talk' }, x.comments.map((c) => h('div', { class: 'prob-msg' }, h('div', { class: 'prob-who' }, h('b', { text: c.who || 'Someone' }), h('span', { class: 'muted', text: c.at ? ago(c.at) : '' })), h('p', { text: c.message })))),
      x.link ? h('p', { class: 'hint' }, h('a', { href: x.link, onclick: close, text: x.season ? `Open season ${x.season}` : `Open the ${x.type}` }), ' to find another release, search for subtitles or delete the file.') : h('p', { class: 'hint', text: `It isn't in ${x.type === 'movie' ? 'Radarr' : 'Sonarr'} any more.` }),
      text, out, h('div', { class: 'btns' }, mark, send));
  }
}

/* ================= Stuck imports (admin): Radarr's and Sonarr's Manual Import ================= */

/** What Radarr and Sonarr say is wrong with themselves, on the Downloads page. Hidden while they have nothing to say. */
function arrHealthCard(aim) {
  const list = h('div', { class: 'divided' });
  const again = h('button', { class: 'btn small', type: 'button', text: 'Check again' });
  const el = h('section', { class: 'card arr-health', style: 'margin-top:20px', hidden: true, 'aria-label': 'Warnings from Radarr and Sonarr' },
    h('div', { class: 'card-head' }, h('h2', { text: 'Warnings from Radarr and Sonarr' }), again), list);
  let where = {};
  const show = (d) => {
    where = d.links || where;
    el.hidden = !d.items.length;
    refill(list, d.items, d.items.map((x) => {
      const l = where[x.app];
      const open = l && pickUrl(l.local, l.remote);
      return h('div', { class: 'li' }, svcLogo(x.app, x.appName, 30, true),
        h('div', { class: 'grow' }, h('p', { class: x.level === 'bad' ? 'bad' : '', text: x.message }),
          h('div', { class: 'row wrap arr-links' }, x.wiki ? h('a', { href: x.wiki, target: '_blank', rel: 'noopener', text: 'How to fix it ↗' }) : null, open ? h('a', { href: `${open}/system/status`, target: '_blank', rel: 'noopener', text: `Open ${x.appName} ↗` }) : null)));
    }));
    if (aim && d.items.length) { aim = false; jumpTo(el); }
  };
  again.addEventListener('click', async () => {
    busy(again, true, 'Checking…');
    try { const d = await api('/arr/health/check', { method: 'POST' }); show(d); toast(d.items.length ? 'Checked again' : 'All fixed', d.items.length ? 'These are still there.' : 'Radarr and Sonarr have nothing to complain about.'); } catch (err) { toast('Couldn\'t check', err.message, 'err'); }
    busy(again, false);
  });
  return { el, load: async () => { try { show(await api('/arr/health')); } catch { /* it's shown as down already */ } } };
}

/** Fix a stuck import: the files in it, what each one is, and Import. `r`: { client, queueId, name } */
function fixImport(r, changed = () => {}) {
  const app = SVC_NAME[r.client];
  const movie = r.client === 'radarr';
  const thing = movie ? 'movie' : 'episode';
  let job = null;
  let files = [];
  let poll = null;
  const ticked = new Set();
  const title = h('h2', { class: 'dl-title', text: r.name || 'A stuck download' });
  const why = h('div', { class: 'fix-why' });
  const status = h('div', { role: 'status' });
  const list = h('div', { class: 'fix-files' });
  const out = h('div');
  const go = h('button', { class: 'btn primary', type: 'button', onclick: () => run() });
  const giveUp = h('button', { class: 'btn ghost', type: 'button', text: 'Remove it instead', onclick: () => { dropBox.hidden = !dropBox.hidden; } });
  const btns = h('div', { class: 'btns', hidden: true }, go, giveUp);
  const dropBox = h('div', { class: 'stack fix-drop', hidden: true });
  const close = () => { clearInterval(poll); if (dlg.open) dlg.close(); };
  const dlg = h('dialog', { class: 'sheet fix-sheet', 'aria-label': `Stuck in ${app}` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: `// Stuck in ${app}` }), title),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })),
    h('div', { class: 'stack' }, why, status, list, out, btns, dropBox));
  dlg.addEventListener('close', () => { clearInterval(poll); takeAway(dlg); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  open();

  function open() {
    btns.hidden = true;
    clear(list);
    clear(out);
    clear(status, h('p', { class: 'muted' }, rolling(), ` ${app} is looking at the files…`));
    api('/stuck', { method: 'POST', body: { app: r.client, queueId: r.queueId } }).then(take, (err) => { clear(status, h('p', { class: 'err-line', text: err.message })); changed(); });
  }
  function follow() {
    clearInterval(poll);
    poll = setInterval(async () => {
      try { take(await api(`/stuck/job/${job}`)); } catch (err) { if (err.status) { clearInterval(poll); clear(status, h('p', { class: 'err-line', text: err.message })); } }
    }, 1500);
  }
  function take(d) {
    if (!dlg.open) return;
    job = d.job;
    title.textContent = d.title;
    refill(why, d.problem, d.problem.map((p) => h('p', { class: 'fix-reason', text: p })));
    if (d.status === 'reading') { if (!poll) follow(); return; }
    if (d.status === 'importing') {
      clear(status, h('p', { class: 'muted' }, rolling(), ` ${app} is importing…`), h('p', { class: 'hint', text: 'Big files can take a few minutes. You can close this, it carries on.' }));
      btns.hidden = dropBox.hidden = list.hidden = true;
      follow();
      return;
    }
    clearInterval(poll);
    poll = null;
    clear(status);
    list.hidden = false;
    if (d.status === 'done') {
      const n = d.result.imported;
      changed();
      close();
      toast(d.result.left.length ? `Imported ${n} of ${n + d.result.left.length} files` : n === 1 ? 'Imported' : `Imported ${n} files`, d.result.left.length ? `${app} couldn't import ${d.result.left.join(', ')}. The reason is in its log.` : d.title, d.result.left.length ? 'err' : 'ok');
      return;
    }
    btns.hidden = false;
    paintDrop(d);
    if (d.status === 'failed') {
      msg(out, d.error);
      go.hidden = true;
      dropBox.hidden = false;
      add(out, h('button', { class: 'btn small', type: 'button', style: 'margin-top:10px', text: 'Try again', onclick: () => { poll = null; dropBox.hidden = true; open(); } }));
      return;
    }
    if (!files.length) d.files.forEach((f) => { if (f.pick) ticked.add(f.n); });
    files = d.files;
    msg(out, d.error || '');
    go.hidden = !files.length;
    if (!files.length) {
      dropBox.hidden = false;
      giveUp.hidden = true;
      clear(list, h('div', { class: 'empty' }, h('b', { text: 'No video files in it' }), `${app} found nothing here that it could import. It may be packed, or a fake. Looking for another one usually works.`));
      return;
    }
    clear(list, files.map(fileRow));
    label();
  }
  function label() {
    go.disabled = !ticked.size;
    go.textContent = ticked.size > 1 ? `Import ${ticked.size} files` : 'Import';
  }
  /** One file: a tick, what it's called, what it will be, and what the app has against it */
  function fileRow(f) {
    const el = h('div', { class: 'fix-file' });
    const pickBox = h('div', { class: 'fix-pick', hidden: true });
    const paint = () => {
      const tick = h('input', { type: 'checkbox', checked: ticked.has(f.n), disabled: !f.ready, 'aria-label': `Import ${f.name}`, onchange: () => { if (tick.checked) ticked.add(f.n); else ticked.delete(f.n); label(); } });
      const eps = f.episodes;
      const what = !f.target ? null : movie ? `${f.target.title}${f.target.year ? ` (${f.target.year})` : ''}`
        : eps.length ? `${f.target.title} · S${eps[0].season} E${eps.map((e) => e.number).join(', E')}${eps.length === 1 && eps[0].title ? ` · ${eps[0].title}` : ''}` : f.target.title;
      const change = h('button', { class: `btn small${f.ready ? ' ghost' : ' primary'}`, type: 'button', text: f.ready ? 'Change' : `Pick the ${thing}`, 'aria-label': `${f.ready ? 'Change' : 'Pick'} the ${thing} for ${f.name}`, onclick: () => { if (pickBox.hidden) picker(); else pickBox.hidden = true; } });
      clear(el, tick, h('div', { class: 'grow' },
        h('div', { class: 'fix-name', text: f.name }),
        h('div', { class: 'hint', text: [f.quality, f.sizeBytes ? fmtBytes(f.sizeBytes) : null, f.languages.join(', ')].filter(Boolean).join(' · ') }),
        h('div', { class: 'row wrap fix-is' }, h('span', { class: f.ready ? 'fix-target' : 'muted', text: f.ready ? `Goes in as ${what}` : what ? `${what}, but which episode?` : `${app} doesn't know what this is` }), change),
        f.why.length ? h('p', { class: 'rel-why', text: `${app} says: ${f.why.join(' · ')}` }) : null,
        f.ready && f.replaces ? h('p', { class: 'rel-why', text: movie ? 'There\'s already a file for this movie. This one takes its place.' : 'There\'s already a file for that. This one takes its place.' }) : null,
        pickBox));
    };
    const save = async (body) => {
      clear(pickBox, h('p', { class: 'muted' }, rolling(), ` ${app} is checking it…`));
      try {
        const next = await api(`/stuck/job/${job}/file`, { method: 'POST', body: { n: f.n, ...body } });
        f = files[f.n] = next;
        if (f.ready) ticked.add(f.n); else ticked.delete(f.n);
        pickBox.hidden = true;
        paint();
        label();
      } catch (err) { clear(pickBox, h('p', { class: 'err-line', text: err.message })); }
    };
    /** Search the library; `done` gets the one they press */
    function finder(done) {
      const input = h('input', { class: 'input', type: 'search', placeholder: `Search ${app}`, 'aria-label': `Search ${app}`, autocomplete: 'off' });
      const hits = h('div', { class: 'fix-hits' });
      let deb;
      let seq = 0;
      const look = async () => {
        const my = ++seq;
        const term = input.value.trim();
        if (term.length < 2) { clear(hits, h('p', { class: 'hint', text: `Only what's in ${app} already. If it isn't, add it first.` })); return; }
        let d;
        try { d = await api(`/stuck/find/${movie ? 'movie' : 'show'}?${new URLSearchParams({ q: term })}`); } catch (err) { if (my === seq) clear(hits, h('p', { class: 'err-line', text: err.message })); return; }
        if (my !== seq) return;
        clear(hits, d.items.length ? d.items.map((x) => h('button', { class: 'fix-hit', type: 'button', onclick: () => done(x) }, poster(x.poster, x.title), h('span', { text: `${x.title}${x.year ? ` (${x.year})` : ''}` }))) : h('p', { class: 'hint', text: `Nothing like that in ${app}. If it's missing, add it first.` }));
      };
      input.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(look, 250); });
      clear(pickBox, input, hits);
      look();
      input.focus();
    }
    function picker() {
      pickBox.hidden = false;
      if (movie) finder((x) => save({ targetId: x.id }));
      else if (f.target) episodePicker(f.target);
      else finder((x) => episodePicker(x));
    }
    async function episodePicker(show) {
      clear(pickBox, h('p', { class: 'muted' }, rolling(), ' Loading…'));
      let all;
      try { all = (await api(`/stuck/episodes/${show.id}`)).episodes; } catch (err) { clear(pickBox, h('p', { class: 'err-line', text: err.message })); return; }
      const seasons = [...new Set(all.map((e) => e.season))].sort((a, b) => (a || 999) - (b || 999)); // specials last
      const mine = f.target && f.target.id === show.id ? f.episodes : [];
      let season = mine.length ? mine[0].season : seasons.includes(files.map((x) => (x.episodes[0] || {}).season).find((x) => x != null)) ? files.map((x) => (x.episodes[0] || {}).season).find((x) => x != null) : seasons[0];
      const on = new Set(mine.map((e) => e.id));
      const eps = h('div', { class: 'fix-eps' });
      const use = h('button', { class: 'btn small primary', type: 'button', text: 'Use this', onclick: () => save({ targetId: show.id, episodeIds: [...on] }) });
      const draw = () => {
        clear(eps, all.filter((e) => e.season === season).map((e) => h('button', { class: `fix-ep${e.hasFile ? ' has' : ''}`, type: 'button', 'aria-pressed': on.has(e.id) ? 'true' : 'false', onclick: () => { if (on.has(e.id)) on.delete(e.id); else on.add(e.id); draw(); } },
          h('span', { class: 'mono', text: `E${e.number}` }), h('span', { class: 'grow ellipsis', text: e.title || `Episode ${e.number}` }), e.hasFile ? h('span', { class: 'hint', text: 'has a file' }) : null)));
        use.disabled = !on.size;
        use.textContent = on.size > 1 ? `Use these ${on.size}` : 'Use this one';
      };
      clear(pickBox, h('div', { class: 'row wrap' }, h('b', { class: 'grow', text: show.title }), h('button', { class: 'btn small ghost', type: 'button', text: 'Another show', onclick: () => finder((x) => episodePicker(x)) })),
        all.length ? h('select', { class: 'input', 'aria-label': 'Season', onchange: (e) => { season = Number(e.target.value); on.clear(); draw(); } }, seasons.map((n) => h('option', { value: n, selected: n === season, text: n ? `Season ${n}` : 'Specials' }))) : h('p', { class: 'hint', text: 'Sonarr has no episodes for this show.' }),
        eps, h('p', { class: 'hint', text: 'Pick more than one if they\'re all in this file.' }), use);
      draw();
    }
    paint();
    return el;
  }
  async function run() {
    msg(out, '');
    busy(go, true, 'Starting…');
    let d;
    try { d = await api(`/stuck/job/${job}/start`, { method: 'POST', body: { files: [...ticked] } }); } catch (err) { msg(out, err.message); busy(go, false); label(); return; }
    busy(go, false);
    take(d);
  }
  function paintDrop(d) {
    let again = !d.unknown;
    const opt = (value, head, text) => h('label', { class: 'del-opt' }, h('input', { type: 'radio', name: 'fix-drop', checked: value === again, onchange: () => { again = value; } }), h('span', { class: 'grow' }, h('b', { text: head }), h('span', { class: 'hint', text })));
    const sure = h('button', { class: 'btn danger sure', type: 'button', text: 'Remove' });
    const box = h('div');
    sure.addEventListener('click', async () => {
      busy(sure, true, 'Removing…');
      try { const x = await api('/stuck/remove', { method: 'POST', body: { app: r.client, queueId: d.queueId, replace: again } }); changed(); close(); toast(x.message, x.title); } catch (err) { msg(box, err.message); busy(sure, false); }
    });
    clear(dropBox, h('p', { class: 'hint', text: 'The downloaded files are deleted too.' }),
      d.unknown ? null : h('div', { class: 'del-opts', role: 'radiogroup', 'aria-label': 'What to do' },
        opt(true, 'Remove and find another', `${app} blocks this release and looks for a different one.`),
        opt(false, 'Just remove', `${app} may download it again later, because it's still wanted there.`)),
      box, h('div', { class: 'btns' }, sure));
  }
}

/* ================= Downloads (admin) ================= */

function renderDownloads(q = new URLSearchParams()) {
  document.title = 'Downloads · SignalBox';
  const clients = h('div', { class: 'row wrap' });
  const pause = h('button', { class: 'btn', type: 'button', text: 'Pause all' });
  const resume = h('button', { class: 'btn', type: 'button', text: 'Resume all' });
  const list = h('div', { class: 'divided' });
  const ppList = h('div', { class: 'divided' });
  const ppCard = h('section', { class: 'card pp-card', style: 'margin-top:20px', hidden: true, 'aria-label': 'Unpacking and moving' }, h('div', { class: 'card-head' }, h('h2', { text: 'Unpacking & moving' })), ppList);
  // Rows are kept and updated in place, so a button never disappears under your finger while the numbers change
  const rows = new Map();
  const gone = new Map(); // just removed: hidden until the client's own list catches up
  const picked = new Map();
  let picking = false;
  let now = [];
  const selectBtn = h('button', { class: 'btn small', type: 'button', text: 'Select', hidden: true, 'aria-pressed': 'false', onclick: () => setPicking(!picking) });
  const allBtn = h('button', { class: 'btn small', type: 'button', text: 'Select all', onclick: () => {
    const every_ = picked.size < now.length;
    picked.clear();
    if (every_) now.forEach((it) => picked.set(dlKey(it), it));
    paintPicked();
  } });
  const binBtn = h('button', { class: 'btn small danger', type: 'button', onclick: () => { if (picked.size) removeDownloads([...picked.values()], { done: (xs) => { hide(xs); if (!picked.size) setPicking(false); } }); } });
  const pickBar = h('div', { class: 'dl-pick', hidden: true }, allBtn, binBtn);
  const main = shell('/downloads',
    h('div', { class: 'title-row' }, h('h1', { text: 'Downloads' }), h('div', { class: 'btns' }, pause, resume)),
    h('section', { class: 'card' }, h('div', { class: 'card-head dl-head' }, clients, selectBtn), pickBar, list), ppCard);
  const health = arrHealthCard(q.get('show') === 'health');
  add(main, health.el, historySection());
  every(60000, health.load);
  // From the bell or a notification: straight to the one it's about
  const fix = /^(radarr|sonarr)-(\d{1,10})$/.exec(q.get('fix') || '');
  if (fix) { history.replaceState(history.state, '', '#/downloads'); fixImport({ client: fix[1], queueId: Number(fix[2]) }, load); }
  for (const [btn, action] of [[pause, 'pause'], [resume, 'resume']]) {
    btn.addEventListener('click', async () => {
      busy(btn, true);
      try { const r = await api(`/downloads/${action}`, { method: 'POST' }); (r.errors || []).forEach((e) => toast('One client didn\'t answer', e, 'err')); } catch (err) { toast('Couldn\'t change downloads', err.message, 'err'); }
      busy(btn, false);
    });
  }
  every(2000, load);

  async function load() {
    let d;
    try { d = await api('/downloads'); } catch (err) { clear(list, h('p', { class: 'err-line', text: err.message })); return; }
    pause.hidden = resume.hidden = !d.configured;
    if (!d.configured) {
      clear(clients);
      clear(list, h('div', { class: 'empty' }, h('b', { text: 'No download client connected' }), h('span', null, 'Connect SABnzbd, qBittorrent or another one in ', h('a', { href: '#/settings/services', text: 'Settings → Services' }), '.')));
      return;
    }
    clear(clients, d.clients.map((cl) => {
      const [n, u] = fmtSpeed(cl.speedBps);
      return h('span', { class: 'pill' }, svcLogo(cl.client, cl.name, 18), h('span', { class: `dot${cl.paused ? ' off' : ''}` }), `${cl.name} · ${cl.paused ? 'paused' : `${n} ${u}`} · ${cl.count}`);
    }), (d.errors || []).map((e) => h('span', { class: 'err-line', text: e })));
    const stop = (r) => (r.queueId ? h('button', { class: 'btn small primary', type: 'button', text: 'Fix', 'aria-label': `Fix ${r.name}`, onclick: () => fixImport(r, load) }) : h('span', { class: 'dl-acts' }, dlBtn('close', `Stop unpacking ${r.name}`, async (e) => { if (await dlAct(r, 'stop', { where: 'post', btn: e.currentTarget })) load(); })));
    const pp = postRows(d, 20, stop);
    ppCard.hidden = !pp.length;
    refill(ppList, [d.postProcessing, d.imports], pp);
    for (const [k, at] of gone) if (Date.now() - at > 10000) gone.delete(k);
    now = d.items.filter((it) => !gone.has(dlKey(it)));
    for (const k of picked.keys()) { const it = now.find((x) => dlKey(x) === k); if (it) picked.set(k, it); else picked.delete(k); }
    paintList(pp.length);
  }

  function paintList(unpacking = !ppCard.hidden) {
    selectBtn.hidden = !now.length;
    if (!now.length) {
      rows.clear();
      if (picking) setPicking(false);
      return clear(list, h('div', { class: 'empty' }, h('b', { text: 'Queue is empty' }), unpacking ? 'Nothing downloading. Finished ones are being unpacked below.' : 'Nothing downloading right now.'));
    }
    const keep = now.map((it) => {
      const k = dlKey(it);
      const row = rows.get(k) || dlRow();
      rows.set(k, row);
      row.show(it);
      return row.el;
    });
    for (const [k] of rows) if (!now.some((it) => dlKey(it) === k)) rows.delete(k);
    // The rows that are gone close up by themselves, and don't count for the order of the rest
    for (const el of [...list.childNodes]) if (!keep.includes(el) && !(el.dataset && 'leaving' in el.dataset)) { if (el.matches && el.matches('.dl-row')) closeGap(el); else el.remove(); }
    const there = () => [...list.childNodes].filter((el) => !(el.dataset && 'leaving' in el.dataset));
    keep.forEach((el, i) => { const at = there()[i]; if (at !== el) list.insertBefore(el, at || null); });
    paintPicked();
  }
  function hide(items) { for (const it of items) { gone.set(dlKey(it), Date.now()); picked.delete(dlKey(it)); } now = now.filter((it) => !gone.has(dlKey(it))); paintList(); load(); }
  function setPicking(on) {
    picking = on;
    picked.clear();
    selectBtn.textContent = on ? 'Done' : 'Select';
    selectBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    list.classList.toggle('picking', on);
    pickBar.hidden = !on;
    paintPicked();
  }
  function paintPicked() {
    allBtn.textContent = now.length && picked.size === now.length ? 'Select none' : 'Select all';
    binBtn.textContent = picked.size ? `Remove ${picked.size}` : 'Remove';
    binBtn.disabled = !picked.size;
    for (const [k, row] of rows) row.tick.checked = picked.has(k);
  }
  /** One row. show(it) puts the newest numbers in without redrawing the buttons. */
  function dlRow() {
    let it = null;
    const tick = h('input', { type: 'checkbox', class: 'dl-tick', onchange: () => { if (tick.checked) picked.set(dlKey(it), it); else picked.delete(dlKey(it)); paintPicked(); } });
    const top = h('div', { class: 'row dl-top' });
    const line = h('div', { class: 'grow' });
    const state = h('span', { class: 'mono dl-state' });
    const run = async (e, act) => { if (await dlAct(it, act, { btn: e.currentTarget })) load(); };
    const hold = dlBtn('pause', '', (e) => run(e, (it.can || []).includes('resume') ? 'resume' : 'pause'));
    const first = dlBtn('top', '', (e) => run(e, 'top'));
    const bin = dlBtn('trash', '', () => removeDownloads([it], { done: hide }));
    const label = (b, text) => { if (b.title !== text) { b.title = text; b.setAttribute('aria-label', `${text}: ${it.name}`); } };
    const el = h('div', { class: 'dl-row' }, tick, h('div', { class: 'dl-main' }, top, h('div', { class: 'row dl-line' }, line, state, h('span', { class: 'dl-acts' }, hold, first, bin))));
    let held = null;
    const show = (x) => {
      it = x;
      const can = it.can || [];
      tick.setAttribute('aria-label', `Select ${it.name}`);
      hold.hidden = !can.includes('pause') && !can.includes('resume');
      first.hidden = !can.includes('top');
      first.disabled = now[0] === it;
      bin.hidden = !can.includes('remove');
      if (held !== can.includes('resume')) { held = can.includes('resume'); clear(hold, icon(held ? 'play' : 'pause')); }
      label(hold, held ? 'Resume' : 'Pause');
      label(first, 'Move to the top');
      label(bin, 'Remove');
      state.textContent = it.state;
      refill(line, null, bar(it.percent, it.state === 'downloading' ? 'var(--cyan)' : 'var(--muted)'));
      refill(top, null,
        svcLogo(it.client, SVC_NAME[it.client] || it.client, 22, true),
        h('span', { class: 'grow ellipsis dl-name', style: 'color:var(--bright)', title: it.name, text: it.name }),
        h('span', { class: 'mono dl-meta', style: 'color:var(--muted);font-size:13px;white-space:nowrap', text: `${Math.round(it.percent)}% · ${fmtBytes(it.leftBytes)} left${it.secondsLeft != null && it.state === 'downloading' ? ` · ${fmtLeft(it.secondsLeft)}` : ''}` }));
    };
    return { el, tick, show };
  }
}

/* ================= Settings ================= */

const MONO_COLOR = { Library: 'var(--cyan)', Downloads: 'var(--amber)', Watch: 'var(--violet)', Books: 'var(--green)', Requests: 'var(--pink)', Music: 'var(--red)', Photos: 'var(--pink)', Network: 'var(--green)', Monitoring: 'var(--green)', Servers: 'var(--violet)', Home: 'var(--cyan)', Everyday: 'var(--amber)', Files: 'var(--cyan)', Security: 'var(--red)' };
const CATEGORY = { radarr: 'Library', sonarr: 'Library', sabnzbd: 'Downloads', qbittorrent: 'Downloads', jellyfin: 'Watch', plex: 'Watch', audiobookshelf: 'Books', seerr: 'Requests', pulsarr: 'Requests', prowlarr: 'Library', bazarr: 'Library', trailarr: 'Library', emby: 'Watch', tautulli: 'Watch', nzbget: 'Downloads', transmission: 'Downloads', deluge: 'Downloads', lidarr: 'Music', navidrome: 'Music', immich: 'Photos', pihole: 'Network', adguard: 'Network', uptimekuma: 'Monitoring', proxmox: 'Servers', docker: 'Servers', portainer: 'Servers', homeassistant: 'Home', paperless: 'Everyday', speedtest: 'Monitoring' , glances: 'Monitoring', beszel: 'Monitoring', syncthing: 'Files', tdarr: 'Library', nextcloud: 'Files', gluetun: 'Network', scrutiny: 'Monitoring', gatus: 'Monitoring', traefik: 'Network', npm: 'Network', vaultwarden: 'Security', kavita: 'Books', komga: 'Books', grimmory: 'Books', bookorbit: 'Books', calibreweb: 'Books', frigate: 'Home', unifi: 'Network', tailscale: 'Network', unraid: 'Servers', truenas: 'Servers', synology: 'Servers', rtorrent: 'Downloads', dockge: 'Servers', komodo: 'Servers', ntfy: 'Everyday', mealie: 'Everyday', freshrss: 'Everyday', authentik: 'Security', kodi: 'Watch', jellystat: 'Watch', maintainerr: 'Library', storyteller: 'Books', lazylibrarian: 'Books', autobrr: 'Downloads', ombi: 'Requests', jdownloader: 'Downloads', photoprism: 'Photos', filebrowser: 'Files', seafile: 'Files', scrypted: 'Home', technitium: 'Network', opnsense: 'Network', pfsense: 'Network', wgeasy: 'Network', caddy: 'Network', cloudflared: 'Network', pangolin: 'Network', netdata: 'Monitoring', healthchecks: 'Monitoring', authelia: 'Security', pocketid: 'Security', crowdsec: 'Security', tandoor: 'Everyday', karakeep: 'Everyday', linkwarden: 'Everyday', actual: 'Everyday', github: 'Code', gitea: 'Code', forgejo: 'Code', n8n: 'Everyday', gotify: 'Everyday', romm: 'Games', minecraft: 'Games' };

/** A service's logo (downloaded by the server), or its first two letters if there isn't one. */
/* Every service logo sits in a circle in its own colour (picked from the logo; grey when it has none). A new service needs
   a line here, and in ROUND_LOGOS if its logo is already round, so it fills its circle. tests/docs.test.js checks the first. */
const LOGO_COLOR = {
  radarr: '#ffc230', sonarr: '#35c5f4', prowlarr: '#e76f25', bazarr: '#9aa6bd', trailarr: '#f7591e', sabnzbd: '#f7be1e', qbittorrent: '#518dd6',
  nzbget: '#38cd35', transmission: '#c91818', deluge: '#3d7dcf', rtorrent: '#3536c7', jellyfin: '#aa5cc3', plex: '#e5a00d', emby: '#52b54b',
  tautulli: '#d5991a', audiobookshelf: '#c7984b', kavita: '#4bc795', komga: '#1865c7', grimmory: '#818cf9', bookorbit: '#9aa6bd',
  calibreweb: '#4dc7af', lidarr: '#1fc77d', navidrome: '#1d8cf0', seerr: '#b290fa', pulsarr: '#5cc7c3', immich: '#ffbe1f', pihole: '#e0382a',
  adguard: '#6ec778', uptimekuma: '#87e4a8', proxmox: '#e77f1c', docker: '#2496ed', portainer: '#ff81f3', homeassistant: '#1dbef3',
  paperless: '#36c749', glances: '#57cb6a', beszel: '#41c796', syncthing: '#1d9fd3', nextcloud: '#3785ca', tdarr: '#2cecef', speedtest: '#df8e85',
  gluetun: '#1e99fc', scrutiny: '#c74343', gatus: '#29c733', traefik: '#25a6c7', npm: '#f36834', frigate: '#9aa6bd', unifi: '#1864ca',
  tailscale: '#9aa6bd', unraid: '#fa762f', truenas: '#1baae1', synology: '#44aafe', dockge: '#8fcdfb', komodo: '#85c7aa', ntfy: '#57c7b1',
  mealie: '#e78425', freshrss: '#1872c7', authentik: '#fd4b2d', vaultwarden: '#9aa6bd', kodi: '#17b2e7', jellystat: '#5c8bdf', maintainerr: '#f6b240',
  storyteller: '#d24319', lazylibrarian: '#9aa6bd', autobrr: '#5492ce', ombi: '#e48220', jdownloader: '#dcab1a', photoprism: '#bce5fe',
  filebrowser: '#2e7dff', seafile: '#fdba2e', scrypted: '#7547c7', technitium: '#6b9cff', opnsense: '#c74318', pfsense: '#4a76d4', wgeasy: '#c7282c',
  caddy: '#208dc7', cloudflared: '#f48221', pangolin: '#f4651d', netdata: '#18c75d', healthchecks: '#63c767', authelia: '#3c61c7', pocketid: '#9aa6bd',
  crowdsec: '#f8ab1e', tandoor: '#f6c367', karakeep: '#9aa6bd', linkwarden: '#2690c7', actual: '#815bd5', github: '#9aa6bd', gitea: '#7ec734', forgejo: '#d61a1a',
  n8n: '#ed4c73', gotify: '#6dc2e4', romm: '#7b5ac7', minecraft: '#c78f61',
};
const ROUND_LOGOS = new Set(['github', 'sonarr', 'prowlarr', 'bazarr', 'qbittorrent', 'nzbget', 'rtorrent', 'tautulli', 'audiobookshelf', 'kavita', 'komga', 'lidarr', 'navidrome', 'seerr', 'pulsarr', 'syncthing', 'tdarr', 'gatus', 'unifi', 'vaultwarden', 'jellystat', 'maintainerr', 'lazylibrarian', 'ombi', 'photoprism', 'filebrowser', 'wgeasy', 'pocketid', 'actual', 'romm', 'minecraft']);
// Black logos would vanish on a dark circle, so theirs is light
const DARK_LOGOS = new Set(['github', 'tailscale', 'docker', 'frigate', 'scrutiny', 'vaultwarden']);
const letterTile = (id, name, size, labelled) => h('span', { class: 'mono-logo', style: `background:${MONO_COLOR[CATEGORY[id]] || 'var(--cyan)'};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px`, text: name.slice(0, 2),
  ...(labelled ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': 'true' }) });
function svcLogo(id, name, size = 40, labelled = false) {
  if (!S.logos || !CATEGORY[id]) return letterTile(id, name, size, labelled);
  const img = h('img', { src: `/api/logo/${id}.png`, alt: labelled ? name : '', title: labelled ? name : null, decoding: 'async' });
  const ring = h('span', { class: `svc-logo${ROUND_LOGOS.has(id) ? ' round' : ''}${DARK_LOGOS.has(id) ? ' dark' : ''}`, style: `--c:${LOGO_COLOR[id] || '#9aa6bd'}` }, img);
  img.addEventListener('error', () => ring.replaceWith(letterTile(id, name, size, labelled)), { once: true });
  return ring;
}

/* ================= Links: a person's own bookmarks, on the dashboard ================= */

const LINK_TILE = ['#5fd4f4', '#f7a94b', '#a58bfa', '#5ed69a', '#ff8fae', '#ffd04d', '#7fb0ff'];
const linkLetters = (name) => h('span', { class: 'mono-logo', 'aria-hidden': 'true', style: `background:${LINK_TILE[[...name].reduce((a, c) => a + c.codePointAt(0), 0) % LINK_TILE.length]}`, text: [...name.replace(/[^\p{L}\p{N}]/gu, '') || '?'].slice(0, 2).join('') });

/** How an icon should sit in its circle, from the picture itself: { fit, dark, color }, or null when there's nothing in it.
 *  fit: 'fill' = its background goes right up to the circle's edge, 'inside' = the whole icon with room around it. */
function studyIcon(img) {
  const N = 48;
  const w = img.naturalWidth || N;
  const ht = img.naturalHeight || N;
  if (w < 2 && ht < 2) return null;
  const c = h('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true });
  const k = N / Math.max(w, ht);
  g.drawImage(img, (N - w * k) / 2, (N - ht * k) / 2, w * k, ht * k);
  const d = g.getImageData(0, 0, N, N).data;
  const out = [];
  const hues = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  let inside = 0, solid = 0, seen = 0, dim = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    const [r, gr, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
    const far = Math.hypot(x - 23.5, y - 23.5);
    if (far < 22.5) { inside++; if (a > 200) solid++; }
    if (a < 100) continue;
    if (far > 24.5) out.push([r, gr, b]);
    seen++;
    if (0.3 * r + 0.59 * gr + 0.11 * b < 70) dim++;
    const hi = Math.max(r, gr, b), sat = hi - Math.min(r, gr, b);
    if (sat < 40) continue;
    const hue = (hi === r ? (gr - b) / sat + 6 : hi === gr ? (b - r) / sat + 2 : (r - gr) / sat + 4) % 6;
    const bin = hues[Math.min(11, Math.floor(hue * 2))];
    bin[0] += r * sat; bin[1] += gr * sat; bin[2] += b * sat; bin[3] += sat;
  }
  if (seen < N * N * 0.01) return null;
  // The corners a circle cuts off may only be background: all one colour, or already see-through
  const mid = [0, 1, 2].map((n) => out.map((p) => p[n]).sort((a, b) => a - b)[out.length >> 1]);
  const plain = out.filter((p) => Math.abs(p[0] - mid[0]) + Math.abs(p[1] - mid[1]) + Math.abs(p[2] - mid[2]) < 70).length;
  const fill = solid > inside * 0.96 && plain >= out.length * 0.92;
  const top = hues.reduce((a, b) => (b[3] > a[3] ? b : a));
  let color = '#9aa6bd';
  if (top[3] > seen * 3) {
    const rgb = [0, 1, 2].map((n) => top[n] / top[3]);
    const lift = Math.max(1, 200 / Math.max(...rgb)); // a very dark ring would disappear against the card
    color = `rgb(${rgb.map((v) => Math.round(Math.min(255, v * lift))).join(',')})`;
  }
  return { fit: fill ? 'fill' : 'inside', dark: !fill && solid < inside * 0.96 && dim > seen * 0.6, color };
}
const studied = new Map(); // icon address → what studyIcon said, so a redraw doesn't flicker

/** A link's picture: the service's logo, the site's icon in a circle, or its first letters. */
function linkLogo(l) {
  if (l.svc && CATEGORY[l.svc]) return svcLogo(l.svc, l.name);
  const letters = linkLetters(l.name);
  if (!l.picture) return letters;
  const src = `/api/me/links/${l.id}/icon?v=${encodeURIComponent(l.v)}`;
  const img = h('img', { src, alt: '', decoding: 'sync', draggable: 'false' }); // sync: a big one would leave its circle empty for a moment
  const ring = h('span', { class: 'svc-logo link-ic', 'aria-hidden': 'true' }, img);
  const dress = (s) => { ring.style.setProperty('--c', s.color); ring.classList.toggle('fill', s.fit === 'fill'); ring.classList.toggle('dark', s.dark); };
  if (studied.has(src)) { dress(studied.get(src)); return ring; }
  // Letters until it's here: the first time, the server still has to get it from the site
  img.addEventListener('load', () => {
    let s = { fit: 'inside', dark: false, color: '#9aa6bd' };
    try { s = studyIcon(img); } catch { /* some browsers don't let a page look at a picture's colours */ }
    if (!s) return;
    dress(s);
    studied.set(src, s);
    letters.replaceWith(ring);
  }, { once: true });
  return letters;
}

/** Links by group, in the order the groups first come up. The ones without a group are first. */
function linkGroups(links) {
  const by = new Map([['', []]]);
  for (const l of links) { if (!by.has(l.group)) by.set(l.group, []); by.get(l.group).push(l); }
  if (!by.get('').length) by.delete('');
  return [...by];
}

/** The Links card. Everyone has their own. */
function linksCard() {
  const body = h('div', { class: 'links-body' });
  const addBtn = h('button', { class: 'btn small', type: 'button', text: 'Add link', disabled: true });
  const editBtn = h('button', { class: 'btn small ghost', type: 'button', text: 'Edit', hidden: true, 'aria-pressed': 'false' });
  // While the whole layout is being edited, dragging belongs to the cards
  const sec = card('Links', S.dashEdit ? null : h('div', { class: 'btns links-btns' }, editBtn, addBtn), body);
  sec.id = 'links';
  sec.classList.add('s12');
  let data = null;
  let editing = false;
  let dragging = null;

  const show = (d) => { data = d; paint(); };
  const sheet = (l) => linkSheet(l, data, show);
  let saving = Promise.resolve();
  let last = 0;
  /** Shown right away, then saved. One after another, and only the last answer is drawn, so quick taps don't jump back. */
  const arrange = (links, extra = {}) => {
    const n = ++last;
    show({ ...data, links });
    saving = saving.then(async () => {
      try { const d = await api('/me/links/order', { method: 'POST', body: { ids: links.map((x) => x.id), ...extra } }); if (n === last) show(d); } catch (err) { toast('Couldn\'t save the order', err.message, 'err'); if (n === last) sec.load(); }
    });
  };
  const swap = (arr, i, j) => { const a = [...arr]; [a[i], a[j]] = [a[j], a[i]]; return a; };
  const arrow = (text, label, f, off, go) => h('button', { class: 'btn small icon', type: 'button', 'data-f': f, 'aria-label': label, title: label, text, disabled: off, onclick: go });
  /** Drop the one being dragged before or after another, which can be in another group */
  const drop = (l, after) => {
    const it = dragging;
    dragging = null;
    if (!it || it === l) return;
    const rest = data.links.filter((x) => x !== it);
    rest.splice(rest.indexOf(l) + (after ? 1 : 0), 0, { ...it, group: l.group });
    arrange(rest, { id: it.id, group: l.group });
  };

  function tile(l, i, group, g, groups) {
    const words = h('span', { class: 'lk-t' }, h('b', { text: l.name }), h('small', { text: l.note || new URL(l.url).host.replace(/^www\./, '') }));
    if (!editing) return h('a', { class: 'lk', href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.url }, linkLogo(l), words);
    const move = (to) => arrange(groups.flatMap(([, list], n) => (n === g ? swap(list, i, to) : list)));
    const el = h('div', { class: 'lk edit', draggable: 'true' },
      h('button', { class: 'lk-open', type: 'button', 'aria-label': `Edit ${l.name}`, onclick: () => sheet(l) }, linkLogo(l), words),
      h('span', { class: 'lk-move' },
        arrow('←', `Move ${l.name} back`, `b${l.id}`, i === 0, () => move(i - 1)),
        arrow('→', `Move ${l.name} forward`, `f${l.id}`, i === group.length - 1, () => move(i + 1))));
    el.addEventListener('dragstart', (e) => { dragging = l; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.url); el.classList.add('dragging'); });
    el.addEventListener('dragend', () => { dragging = null; el.classList.remove('dragging'); });
    const after = (e) => { const r = el.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };
    const mark = (e) => { el.classList.toggle('to-l', !!e && !after(e)); el.classList.toggle('to-r', !!e && after(e)); };
    el.addEventListener('dragover', (e) => { if (!dragging || dragging === l) return; e.preventDefault(); mark(e); });
    el.addEventListener('dragleave', () => mark(null));
    el.addEventListener('drop', (e) => { e.preventDefault(); mark(null); drop(l, after(e)); });
    return el;
  }

  /** Redraw, with the same arrow still focused (or the other one, at the end of the row). */
  function paint() {
    const at = body.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    draw();
    if (!at) return;
    const b = body.querySelector(`[data-f="${at}"]`);
    if (b) (b.disabled ? b.parentElement.querySelector('[data-f]:not(:disabled)') || b : b).focus();
  }
  function draw() {
    addBtn.disabled = false;
    if (!data.links.length) editing = false;
    editBtn.hidden = !data.links.length;
    editBtn.textContent = editing ? 'Done' : 'Edit';
    editBtn.setAttribute('aria-pressed', String(editing));
    if (!data.links.length) {
      clear(body, h('p', { class: 'muted', text: 'Put the sites you open a lot here. SignalBox gets each one\'s icon for you. Only you see your links.' }));
      return;
    }
    const groups = linkGroups(data.links);
    const named = groups.filter(([n]) => n);
    clear(body, editing ? h('p', { class: 'hint links-hint', text: 'Tap a link to change or remove it. Drag links to move them, or use the arrows.' }) : null,
      groups.map(([name, list], g) => {
        const n = named.findIndex(([x]) => x === name);
        const first = groups.length - named.length;
        const move = (to) => arrange(swap(groups, g, to + first).flatMap(([, x]) => x));
        return h('div', { class: 'lk-group' },
          name ? h('div', { class: 'lk-head' }, h('h3', { class: 'lbl', text: name }),
            editing && named.length > 1 ? [arrow('↑', `Move ${name} up`, `u${list[0].id}`, n === 0, () => move(n - 1)), arrow('↓', `Move ${name} down`, `d${list[0].id}`, n === named.length - 1, () => move(n + 1))] : null) : null,
          h('div', { class: 'lk-grid' }, list.map((l, i) => tile(l, i, list, g, groups))));
      }));
  }

  addBtn.addEventListener('click', () => sheet(null));
  editBtn.addEventListener('click', () => { editing = !editing; paint(); });
  sec.load = async () => {
    try { show(await api('/me/links')); } catch (err) { clear(body, h('p', { class: 'err-line', text: err.message })); }
  };
  return sec;
}

/** Add a link, or change one. `done` gets the new list. */
function linkSheet(l, data, done) {
  const input = (id, props) => h('input', { class: 'input', id: `lk-${id}`, type: 'text', autocomplete: 'off', ...props });
  const url = input('url', { inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', placeholder: 'github.com', value: l ? l.url : '' });
  const name = input('name', { maxlength: '40', placeholder: 'The site\'s address if you leave it empty', value: l ? l.name : '' });
  const note = input('note', { maxlength: '80', placeholder: 'Optional', value: l ? l.note : '' });
  const group = input('group', { maxlength: '30', placeholder: 'Optional, like Homelab or Work', value: l ? l.group : '', list: 'lk-groups' });
  const icon = input('icon', { inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Optional', value: l ? l.icon : '' });
  const groups = h('datalist', { id: 'lk-groups' });
  const known = () => clear(groups, linkGroups(data.links).filter(([n]) => n).map(([n]) => h('option', { value: n })));
  known();
  const field = (el, label, hint) => h('div', null, h('label', { class: 'lbl', for: el.id, text: label }), el, hint ? h('p', { class: 'hint', text: hint }) : null);
  const out = h('div');
  const save = h('button', { class: 'btn primary', type: 'submit', text: l ? 'Save' : 'Add link' });
  const more = l ? null : h('button', { class: 'btn', type: 'button', text: 'Add and do another' });
  const again = l && l.picture && !l.svc ? h('button', { class: 'btn', type: 'button', text: 'Get the icon again' }) : null;
  const del = l ? h('button', { class: 'btn danger', type: 'button', text: 'Remove' }) : null;
  const close = () => { if (dlg.open) dlg.close(); };
  /** Send it, with the button that was pressed showing it's busy. True when it worked. */
  const send = async (btn, path, body) => {
    msg(out, '');
    busy(btn, true);
    try { data = await api(`/me/links${path}`, { method: 'POST', body }); done(data); return true; } catch (err) { msg(out, err.message); return false; } finally { busy(btn, false); }
  };
  const values = () => ({ url: url.value, name: name.value, note: note.value, group: group.value, icon: icon.value });
  const f = h('form', { class: 'stack', novalidate: true },
    field(url, 'Address'), field(name, 'Name'), field(note, 'Note', 'A few words under the name. Without one, it\'s the site\'s address.'), field(group, 'Group'),
    data.links.length && !data.links[0].picture ? null : field(icon, 'Picture address', 'Only if you\'d rather have a different icon than the site\'s own.'),
    groups, out, h('div', { class: 'btns' }, save, more, again, del, h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })));
  const title = l ? `Edit ${l.name}` : 'Add a link';
  const dlg = h('dialog', { class: 'sheet link-sheet', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Links' }), h('h2', { class: 'dl-title', text: title })),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })), f);
  f.addEventListener('submit', async (e) => { e.preventDefault(); if (await send(save, l ? `/${l.id}` : '', values())) close(); });
  if (more) {
    more.addEventListener('click', async () => {
      if (!(await send(more, '', values()))) return;
      msg(out, `Added ${data.links[data.links.length - 1].name}`, 'ok');
      for (const x of [url, name, note, icon]) x.value = ''; // the next one is often in the same group
      known();
      url.focus();
    });
  }
  if (again) again.addEventListener('click', async () => { if (await send(again, `/${l.id}/refresh`)) { close(); toast('Getting the icon again', 'If the site has none, you\'ll see letters.'); } });
  if (del) {
    del.addEventListener('click', async () => {
      if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = 'Press again to remove'; return; }
      if (await send(del, `/${l.id}/delete`)) close();
    });
  }
  dlg.addEventListener('close', () => takeAway(dlg));
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  if (!l) url.focus();
}

function renderSettings(tab, q = new URLSearchParams()) {
  const admin = S.me.role === 'admin';
  const tabs = admin ? [['services', 'Services'], ['people', 'People'], ['requests', 'Requests'], ['playback', 'Video playback'], ['photos', 'Photos'], ['tvs', 'TVs'], ['cache', 'Cached files'], ['backup', 'Backup'], ['account', 'Account']] : [['tvs', 'TVs'], ['account', 'Account']];
  if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
  document.title = `${tabs.find(([k]) => k === tab)[1]} · Settings · SignalBox`;
  const body = h('div');
  const href = (k) => (admin ? `#/settings/${k}` : `#/${k}`);
  const main = shell(admin ? '/settings/services' : '/account',
    h('div', { class: 'title-row' }, h('h1', { text: admin ? 'Settings' : 'Account' }), h('span', { class: 'lbl', text: `SignalBox v${S.version}` })),
    h('div', { class: 'settings' },
      h('nav', { class: 'side', 'aria-label': 'Settings' }, tabs.map(([k, label]) => h('a', { href: href(k), class: k === tab ? 'on' : '', 'aria-current': k === tab ? 'page' : null, text: label }))),
      body));
  void main;
  if (tab === 'services') return settingsServices(body, q);
  if (tab === 'people') return settingsPeople(body);
  if (tab === 'requests') return settingsRequests(body);
  if (tab === 'playback') return settingsPlayback(body);
  if (tab === 'photos') return settingsPhotos(body);
  if (tab === 'tvs') return settingsTvs(body, q);
  if (tab === 'cache') return settingsCache(body);
  if (tab === 'backup') return settingsBackup(body);
  return settingsAccount(body);
}

async function settingsServices(body, q) {
  let d;
  try { d = await api('/settings/services'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
  const welcome = q.get('welcome') === '1';
  const intro = welcome
    ? h('section', { class: 'card', style: 'margin-bottom:20px;border-color:rgba(var(--acc),.4)' }, h('h2', { text: `You're in, ${S.me.displayName}.` }),
      h('p', { class: 'muted', style: 'margin-top:8px' }, 'Connect your services below. Each one is tested before it\'s saved. Radarr and Sonarr are the ones that make requests work; the rest light up the dashboard. Tap ⓘ next to a service to see what it needs, or read the ',
        h('a', { href: 'https://signalbox.site/docs/services/', target: '_blank', rel: 'noopener', text: 'setup guides ↗' }), '.'))
    : null;
  const cats = [...new Set(d.services.map((s) => s.category))];
  const groups = cats.map((cat) => {
    const cards = d.services.filter((s) => s.category === cat).map((s) => ({ s, el: serviceCard(s, q.get('open') === s.id || (welcome && !s.connected && s.id === 'radarr')) }));
    return { cat, cards, el: h('section', { class: 'svc-group', 'aria-label': cat }, h('h2', { class: 'lbl cat', text: cat }), h('div', { class: 'stack' }, cards.map((x) => x.el))) };
  });
  // There are about 90 of them: type a name (or what it's for), or see just the ones you use
  let show = 'all';
  const find = h('input', { class: 'input', type: 'search', placeholder: 'Find a service', 'aria-label': 'Find a service', autocomplete: 'off', spellcheck: false, oninput: () => paint() });
  const segs = [['all', 'All'], ['on', 'Connected'], ['off', 'Not connected']].map(([k, label]) => h('button', { type: 'button', 'data-show': k, 'aria-pressed': String(k === show), onclick: () => { show = k; paint(); } }, h('span', { text: label }), k === 'on' ? h('span', { class: 'n' }) : null));
  const none = h('p', { class: 'muted', role: 'status', hidden: true });
  const paint = () => {
    const words = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let left = 0;
    for (const g of groups) {
      let n = 0;
      for (const { s, el } of g.cards) {
        const text = `${s.name} ${s.id} ${s.does} ${g.cat}`.toLowerCase();
        el.hidden = !(show === 'all' || (show === 'on') === !!s.connected) || !words.every((w) => text.includes(w));
        if (!el.hidden) n++;
      }
      g.el.hidden = !n;
      left += n;
    }
    segs.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.show === show)));
    segs[1].querySelector('.n').textContent = d.services.filter((s) => s.connected).length;
    none.hidden = left > 0;
    none.textContent = words.length ? `No service matches “${find.value.trim()}”.` : show === 'on' ? 'Nothing is connected yet.' : 'Everything is connected.';
  };
  paint();
  clear(body, intro, h('div', { class: 'toolbar svc-find' }, find, h('div', { class: 'seg counts', role: 'group', 'aria-label': 'Which services' }, segs)), none, groups.map((g) => g.el));
  const open = q.get('open') && groups.flatMap((g) => g.cards).find((x) => x.s.id === q.get('open'));
  if (open) requestAnimationFrame(() => open.el.scrollIntoView({ block: 'center' }));
}

/** The button that gets a short code from GitHub, shows it, and waits until it's been typed in there. */
function githubSignIn(done, out) {
  const box = h('div', { class: 'gh-signin' });
  let turn = 0;
  const again = () => {
    const go = h('button', { class: 'btn primary', type: 'button', text: 'Sign in with GitHub' });
    go.addEventListener('click', async () => {
      busy(go, true, 'Getting a code…');
      try { const c = await api('/github/signin', { method: 'POST', body: {} }); clear(out); wait(c); } catch (err) { msg(out, err.message); busy(go, false); }
    });
    clear(box, h('div', { class: 'btns' }, go), h('p', { class: 'hint', text: 'You get a short code to type in on GitHub. SignalBox can then use all the repos you can.' }));
  };
  function wait(c) {
    const mine = ++turn;
    const copy = h('button', { class: 'gh-code mono', type: 'button', title: 'Copy', 'aria-label': `Copy the code ${c.code.split('').join(' ')}`, text: c.code });
    copy.addEventListener('click', async () => { if (await copyText(c.code)) toast(`Copied ${c.code}`); });
    const stop = h('button', { class: 'btn', type: 'button', text: 'Never mind' });
    stop.addEventListener('click', () => { turn++; again(); });
    clear(box, h('p', { class: 'hint', text: '1. Tap the code to copy it.' }), copy, h('p', { class: 'hint', text: '2. Open GitHub, paste it there and press Authorize.' }),
      h('div', { class: 'btns' }, h('a', { class: 'btn primary', href: c.url, target: '_blank', rel: 'noopener noreferrer', text: 'Open GitHub ↗' }), stop), h('p', { class: 'muted', role: 'status' }, rolling(), ' Waiting for GitHub…'));
    const tick = async () => {
      if (mine !== turn || !box.isConnected) return;
      try {
        const r = await api('/github/signin', { method: 'POST', body: { id: c.id } });
        if (mine !== turn) return;
        if (!r.waiting) { turn++; again(); await done(r); return; }
      } catch (err) {
        if (mine !== turn) return;
        if (err.status) { turn++; again(); msg(out, err.message); return; } // without a status it's the network: a phone that was away for a moment
      }
      setTimeout(tick, c.wait);
    };
    setTimeout(tick, c.wait);
  }
  again();
  return box;
}

function serviceCard(s, open) {
  const status = h('span', { class: 'pill' });
  const paint = () => clear(status, h('span', { class: `dot${s.connected ? '' : ' off'}` }), s.connected ? `Connected${s.version ? ` · v${String(s.version).replace(/^v/, '')}` : ''}` : 'Not connected');
  paint();
  const out = h('div');
  const url = h('input', { class: 'input', value: s.url || s.defaultUrl || '', placeholder: s.defaultUrl || `http://192.168.1.20:${s.port}`, autocomplete: 'off', spellcheck: false, 'aria-label': `${s.name} address` });
  const remote = h('input', { class: 'input', value: s.publicUrl || '', placeholder: `https://${s.id}.example.com`, autocomplete: 'off', spellcheck: false, 'aria-label': `${s.name} remote address` });
  const openLinks = h('p', { class: 'hint svc-links' });
  const paintLinks = () => {
    const local = /^https?:\/\//.test(s.url || '') ? s.url : '';
    const away = /^https?:\/\//.test(s.publicUrl || '') ? s.publicUrl : '';
    clear(openLinks, local || away ? ['Open: ', local ? h('a', { href: local, target: '_blank', rel: 'noopener noreferrer', text: 'at home ↗' }) : null, local && away ? ' · ' : null,
      away ? h('a', { href: away, target: '_blank', rel: 'noopener noreferrer', text: 'away ↗' }) : null] : null);
  };
  paintLinks();
  const fields = [h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Address' }), url, h('p', { class: 'hint', text: `Usually port ${s.port}. Use the address SignalBox can reach, like the LAN IP.` })),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Remote address (optional)' }), remote, h('p', { class: 'hint', text: 'Where you open it away from home, like through a reverse proxy. Only used for "Open" links; SignalBox itself always uses the address above.' }))];
  let user, secret;
  if (s.auth === 'none') {
    user = { value: '' };
    secret = { value: '' };
  } else if (s.auth === 'login' && s.noUser) {
    user = { value: '' };
    secret = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: s.hasSecret ? '•••••••• saved' : '', 'aria-label': `${s.name} password` });
    fields.push(h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Password' }), secret));
  } else if (s.auth === 'login') {
    user = h('input', { class: 'input', value: s.username || '', autocomplete: 'off', 'aria-label': `${s.name} ${(s.userLabel || 'username').toLowerCase()}` });
    secret = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: s.hasSecret ? '•••••••• saved' : '', 'aria-label': `${s.name} password` });
    fields.push(h('div', { class: 'form-grid' }, h('label', { class: 'f' }, h('span', { class: 'lbl', text: s.userLabel || 'Username' }), user), h('label', { class: 'f' }, h('span', { class: 'lbl', text: s.passLabel || 'Password' }), secret)));
  } else {
    secret = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: s.hasSecret ? '•••••••• saved (leave blank to keep)' : '', 'aria-label': `${s.name} ${s.keyLabel}`, spellcheck: false });
    fields.push(h('label', { class: 'f' }, h('span', { class: 'lbl', text: s.keyLabel }), secret));
  }
  fields.push(h('p', { class: 'hint', text: s.auth === 'none' ? s.where : `Where to find it: ${s.where}` }));
  // One extra plain setting some services need (like ntfy's topics)
  const xf = (s.fields || []).map((f) => {
    const input = h('input', { class: 'input', value: s[f.id] || '', placeholder: f.placeholder || '', autocomplete: 'off', spellcheck: false, 'aria-label': `${s.name} ${f.label.toLowerCase()}` });
    fields.push(h('label', { class: 'f' }, h('span', { class: 'lbl', text: f.label }), input, f.hint ? h('p', { class: 'hint', text: f.hint }) : null));
    return [f.id, input];
  });
  // Proxmox: an optional user and password for terminals, for Proxmox versions that refuse API tokens there
  let cUser = null;
  let cPass = null;
  if (s.consoleLogin) {
    cUser = h('input', { class: 'input', value: s.consoleUser || '', placeholder: 'root@pam', autocomplete: 'off', spellcheck: false, 'aria-label': `${s.name} console user` });
    cPass = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: s.hasConsolePassword ? '•••••••• saved (leave blank to keep)' : '', 'aria-label': `${s.name} console password` });
    fields.push(h('div', { class: 'form-grid' }, h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Console sign-in (optional)' }), cUser), h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Console password' }), cPass)),
      h('p', { class: 'hint', text: 'Only for the Shell and Terminal buttons. Leave it empty to use the API token; add a Proxmox user (with its realm, like root@pam) if your Proxmox says it doesn\'t let tokens open terminals. If it has two-factor sign-in, the first terminal asks for your code. Clear the user to remove it.' }));
  }
  const extra = () => ({ ...(cUser ? { consoleUser: cUser.value, consolePassword: cPass.value } : {}), ...Object.fromEntries(xf.map(([id, input]) => [id, input.value])) });
  const form = () => ({ ...(s.auth === 'login' ? { url: url.value, username: user.value, password: secret.value, publicUrl: remote.value } : { url: url.value, key: secret.value, publicUrl: remote.value }), ...extra() });
  const testBtn = h('button', { class: 'btn', type: 'button', text: 'Test' });
  const saveBtn = h('button', { class: 'btn primary', type: 'submit', text: s.connected ? 'Save changes' : 'Test and save' });
  const removeBtn = h('button', { class: 'btn warn ghost', type: 'button', text: 'Disconnect', hidden: !s.connected });
  testBtn.addEventListener('click', async () => {
    busy(testBtn, true, 'Testing…');
    try { const r = await api(`/settings/services/${s.id}/test`, { method: 'POST', body: form() }); msg(out, `It answered in ${r.ms} ms${r.version ? ` · ${s.name} ${r.version}` : ''}${r.as ? ` · signed in as ${r.as}` : ''}.${r.note ? ` ${r.note}.` : ''}`, 'ok'); } catch (err) { msg(out, err.message); }
    busy(testBtn, false);
  });
  // GitHub: sign in with a short code. The token's boxes stay, folded away, for who wants to limit it to a few repos.
  const connected = async (r) => {
    Object.assign(s, { connected: true, version: r.version || '', hasSecret: true, url: r.url || url.value, publicUrl: r.publicUrl != null ? r.publicUrl : remote.value });
    remote.value = s.publicUrl || '';
    paintLinks();
    secret.value = '';
    secret.placeholder = '•••••••• saved (leave blank to keep)';
    if (cPass) { s.hasConsolePassword = !!cUser.value.trim(); cPass.value = ''; cPass.placeholder = s.hasConsolePassword ? '•••••••• saved (leave blank to keep)' : ''; }
    paint();
    removeBtn.hidden = false;
    testBtn.hidden = false;
    msg(out, `Connected${r.version ? ` to ${s.name} ${r.version}` : ''}.${r.note ? ` ${r.note}.` : ''}`, 'ok');
    const me = await api('/me'); S.connected = me.connected;
  };
  if (s.tokenUrl) fields.splice(0, fields.length, ...fields.filter((el) => el.contains(secret))); // its address is always the same
  if (s.tokenUrl) fields.unshift(h('p', { class: 'hint' }, h('a', { href: s.tokenUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Make a token on GitHub ↗' }), ' The permissions are filled in. Pick your repos, press Generate token and paste it below.'));
  let folded = null;
  if (s.signIn) {
    folded = h('details', { class: 'gh-token' }, h('summary', { text: 'Use a token instead' }), h('div', { class: 'gh-token-in' }, fields, h('div', { class: 'btns' }, saveBtn)));
    testBtn.hidden = !s.connected;
    fields.splice(0, fields.length, githubSignIn(connected, out), folded);
  }
  const f = h('form', { class: 'body', novalidate: true }, fields, openLinks, out, h('div', { class: 'btns' }, folded ? null : saveBtn, testBtn, removeBtn));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(saveBtn, true, 'Testing…');
    try {
      const r = await api(`/settings/services/${s.id}/save`, { method: 'POST', body: form() });
      await connected(r);
      busy(saveBtn, false, 'Save changes');
    } catch (err) { msg(out, err.message); busy(saveBtn, false); }
  });
  removeBtn.addEventListener('click', async () => {
    if (removeBtn.dataset.sure !== '1') { removeBtn.dataset.sure = '1'; removeBtn.textContent = 'Click again to disconnect'; return; }
    busy(removeBtn, true);
    try {
      await api(`/settings/services/${s.id}/remove`, { method: 'POST' });
      Object.assign(s, { connected: false, version: '', hasSecret: false });
      paint(); secret.value = ''; secret.placeholder = ''; removeBtn.hidden = true; if (folded) testBtn.hidden = true; removeBtn.dataset.sure = '';
      msg(out, `${s.name} disconnected. Its key was deleted from SignalBox.`, 'ok');
      const me = await api('/me'); S.connected = me.connected;
    } catch (err) { msg(out, err.message); }
    busy(removeBtn, false, 'Disconnect');
  });
  // ⓘ: a short "what you need" note and a link to the full setup guide, without opening the card
  const tip = h('span', { class: 'svc-tip', hidden: true, id: `tip-${s.id}` },
    h('span', { class: 'svc-tip-need' }, h('b', { text: 'Needs: ' }), s.auth === 'none' ? 'no key' : s.auth === 'key' ? `${s.keyLabel}${s.optionalKey ? ' (optional)' : ''}` : s.noUser ? 'its password' : `${(s.userLabel || 'username').toLowerCase()} and password${s.optionalLogin ? ' (optional)' : ''}`, ` · usually port ${s.port}`),
    `${s.where}`.replace(/([^.!?)])$/, '$1.'), ' ',
    h('a', { href: `https://signalbox.site/docs/services/${s.id}/`, target: '_blank', rel: 'noopener', text: 'Full setup guide ↗' }));
  const info = h('button', { class: 'svc-info', type: 'button', 'aria-label': `What ${s.name} needs`, 'aria-expanded': 'false', 'aria-controls': tip.id, title: `What ${s.name} needs`, text: 'i' });
  info.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    tip.hidden = !tip.hidden;
    info.setAttribute('aria-expanded', String(!tip.hidden));
  });
  tip.addEventListener('click', (e) => { if (!e.target.closest('a')) e.preventDefault(); });
  const det = h('details', { class: 'svc', open: !!open },
    h('summary', null,
      svcLogo(s.id, s.name),
      h('span', { class: 'grow' }, h('span', { class: 'svc-name' }, h('b', { text: s.name }), info), h('span', { class: 'muted svc-does', text: s.does }), tip),
      status),
    f);
  return det;
}

async function settingsPeople(body) {
  const listBox = h('div', { class: 'divided' });
  const out = h('div');
  const name = h('input', { class: 'input', placeholder: 'Mom', autocomplete: 'off' });
  const user = h('input', { class: 'input', placeholder: 'mom', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const pw = h('input', { class: 'input', type: 'text', autocomplete: 'off', spellcheck: false });
  const role = h('select', { class: 'input' }, h('option', { value: 'member', text: 'Member' }), h('option', { value: 'admin', text: 'Admin' }));
  const auto = h('input', { type: 'checkbox' });
  const gen = h('button', { class: 'btn', type: 'button', text: 'Make one up' });
  gen.addEventListener('click', () => {
    const words = ['amber', 'signal', 'harbor', 'pixel', 'cedar', 'comet', 'river', 'maple', 'orbit', 'tango', 'velvet', 'lantern'];
    const r = new Uint32Array(4); crypto.getRandomValues(r);
    pw.value = `${words[r[0] % words.length]}-${words[r[1] % words.length]}-${words[r[2] % words.length]}-${10 + (r[3] % 90)}`;
  });
  const addBtn = h('button', { class: 'btn primary', type: 'submit', text: 'Add person' });
  const form = h('form', { class: 'stack' },
    h('div', { class: 'form-grid' },
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Name' }), name),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Username' }), user),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Password' }), h('div', { class: 'row' }, pw, gen), h('p', { class: 'hint', text: 'At least 10 characters. Give it to them; they can change it under Account.' })),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Role' }), role, h('p', { class: 'hint', text: 'Members request things and follow them on their own Watchlist. Only admins approve, see downloads and change settings.' }))),
    h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Approve their requests automatically' }), h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Skip your OK for this person.' })), auto),
    out, h('div', { class: 'btns' }, addBtn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(addBtn, true, 'Adding…');
    try {
      const r = await api('/people', { method: 'POST', body: { displayName: name.value, username: user.value.trim(), password: pw.value, role: role.value, autoApprove: auto.checked } });
      msg(out, `Added ${r.person.displayName}. They sign in as “${r.person.username}”.`, 'ok');
      form.reset(); load();
    } catch (err) { msg(out, err.message); }
    busy(addBtn, false, 'Add person');
  });
  clear(body,
    h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'People' }), h('span', { class: 'lbl', text: 'Everyone has their own Watchlist' })), listBox),
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: 'Add someone' })), form));

  async function load() {
    let d;
    try { d = await api('/people'); } catch (err) { return clear(listBox, h('p', { class: 'err-line', text: err.message })); }
    const links = await api('/people/links').catch(() => null);
    clear(listBox, d.people.map((p) => personRow(p, load, links)));
  }
  load();
}

/** Which Plex and Jellyfin watchlist shows on this person's Watchlist. */
function watchlistPickers(p, links, out) {
  if (!links) return null;
  const now = links.people.find((x) => x.id === p.id) || { links: { plex: 'auto', jellyfin: 'auto' } };
  const save = async (what, value) => {
    try { await api(`/people/${p.id}`, { method: 'POST', body: { links: { [what]: value } } }); toast(`Saved ${p.displayName}'s ${what === 'plex' ? 'Plex' : 'Jellyfin'} watchlist`); } catch (err) { msg(out, err.message); }
  };
  const parts = [];
  if (links.plex.pulsarr || links.plex.owner) {
    const auto = `Match by name${now.plexNow ? ` (${now.plexNow})` : ' (no match)'}`;
    const sel = h('select', { class: 'input', 'aria-label': `${p.displayName}'s Plex watchlist` },
      h('option', { value: 'auto', text: auto, selected: now.links.plex === 'auto' }),
      h('option', { value: 'off', text: 'Off', selected: now.links.plex === 'off' }),
      links.plex.owner ? h('option', { value: 'owner', text: 'Plex account of the saved token', selected: now.links.plex === 'owner' }) : null,
      links.plex.users.map((u) => h('option', { value: `p:${u.id}`, text: `${u.name} (Pulsarr)`, selected: now.links.plex === `p:${u.id}` })));
    sel.addEventListener('change', () => save('plex', sel.value));
    parts.push(h('label', { class: 'row', style: 'gap:8px' }, svcLogo('plex', 'Plex', 18), h('span', { class: 'muted', text: 'Plex watchlist' }), sel));
  }
  if (links.jellyfin.plugin) {
    const sel = h('select', { class: 'input', 'aria-label': `${p.displayName}'s Jellyfin watchlist` },
      h('option', { value: 'auto', text: `Match by name${now.jellyfinNow ? ` (${now.jellyfinNow})` : ' (no match)'}`, selected: now.links.jellyfin === 'auto' }),
      h('option', { value: 'off', text: 'Off', selected: now.links.jellyfin === 'off' }),
      links.jellyfin.users.map((u) => h('option', { value: u.id, text: u.name, selected: now.links.jellyfin === u.id })));
    sel.addEventListener('change', () => save('jellyfin', sel.value));
    parts.push(h('label', { class: 'row', style: 'gap:8px' }, svcLogo('jellyfin', 'Jellyfin', 18), h('span', { class: 'muted', text: 'Jellyfin watchlist' }), sel));
  }
  return parts.length ? h('div', { class: 'links-row' }, parts) : null;
}

/** Which Plex and Jellyfin account this person's watch progress is kept in sync with, and how that's going. */
function watchPickers(p, links, out, reload) {
  const w = links && links.watch;
  if (!w || (!w.plex && !w.jellyfin && !w.audiobookshelf)) return null;
  const mine = w.people.find((x) => x.id === p.id);
  if (!mine) return null;
  const NAME = { plex: 'Plex', jellyfin: 'Jellyfin', audiobookshelf: 'Audiobookshelf' };
  const state = h('div', { class: 'hint', role: 'status', style: 'margin:0' });
  const show = (now) => clear(state, now.length ? now.map((s) => h('div', { class: s.error || s.sendError ? 'err-line' : null, text: s.error ? `${NAME[s.server]}: ${s.error}`
    : s.sendError ? `Couldn't send progress to ${NAME[s.server]}: ${s.sendError}`
      : s.at && s.server === 'audiobookshelf' ? `Audiobookshelf (${s.name}): ${plural(s.count, 'book')}${s.episodes ? ` and ${plural(s.episodes, 'podcast episode')}` : ''} with progress, checked ${ago(s.at)}` : s.at ? `${NAME[s.server]}: ${s.count} ${s.count === 1 ? 'title' : 'titles'} matched, checked ${ago(s.at)}` : `${NAME[s.server]}: not checked yet` }))
    : 'Not synced with an account yet.');
  const syncBtn = h('button', { class: 'btn small ghost', type: 'button', text: 'Sync now', 'aria-label': `Sync ${p.displayName}'s watch progress now`, hidden: !mine.now.length });
  const sync = async () => {
    busy(syncBtn, true, 'Syncing…');
    try { const r = await api(`/people/${p.id}/sync`, { method: 'POST', body: {} }); show(r.now); syncBtn.hidden = !r.now.length; } catch (err) { msg(out, err.message); }
    busy(syncBtn, false, 'Sync now');
  };
  syncBtn.addEventListener('click', sync);
  const save = async (link) => {
    try { await api(`/people/${p.id}`, { method: 'POST', body: { links: link } }); toast(`Saved ${p.displayName}'s watch progress`); if (link.watchSend === undefined) await sync(); } catch (err) { msg(out, err.message); }
  };
  const pick = (server, key, choices) => {
    const sel = h('select', { class: 'input', 'aria-label': `${p.displayName}'s ${NAME[server]} ${server === 'audiobookshelf' ? 'progress' : 'watch progress'}` }, choices.map(([v, t]) => h('option', { value: v, text: t, selected: mine[server] === v })));
    sel.addEventListener('change', () => save({ [key]: sel.value }));
    return h('label', { class: 'row', style: 'gap:8px' }, svcLogo(server, NAME[server], 18), h('span', { class: 'muted', text: `${NAME[server]} progress` }), sel);
  };
  // Connecting their own Plex account for them
  const conn = h('div', { class: 'plex-for' });
  let timer = null;
  const post = (what) => api(`/people/${p.id}/plex/${what}`, { method: 'POST', body: {} });
  const idle = () => {
    clearTimeout(timer); timer = null;
    const b = h('button', { class: 'btn small', type: 'button', text: mine.plexName ? 'Disconnect Plex' : 'Connect Plex', 'aria-label': `${mine.plexName ? 'Disconnect' : 'Connect'} ${p.displayName}'s Plex account` });
    b.addEventListener('click', async () => {
      clear(out);
      if (!mine.plexName) return connect(b);
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Press again to disconnect'; return; }
      try { await post('disconnect'); reload(); } catch (err) { msg(out, err.message); }
    });
    clear(conn, h('div', { class: 'row wrap', style: 'margin-top:10px;gap:12px' }, mine.plexName ? h('span', { class: 'muted', style: 'font-size:14px', text: `Plex account: ${mine.plexName}` }) : null, b));
  };
  const connect = async (b) => {
    busy(b, true, 'Starting…');
    let r;
    try { r = await post('start'); } catch (err) { idle(); msg(out, err.message); return; }
    // Not opened by itself: Plex would sign in whoever this browser is already signed in as
    const link = h('input', { class: 'input', type: 'text', readonly: true, value: r.url, 'aria-label': `Plex sign-in link for ${p.displayName}`, onclick: (e) => e.target.select() });
    const copy = h('button', { class: 'btn small', type: 'button', text: 'Copy link', onclick: async () => { if (await copyText(r.url)) toast('Link copied'); else link.select(); } });
    clear(conn, h('p', { class: 'hint', style: 'margin:10px 0 8px', text: `Open this link in a private window and sign in to Plex as ${p.displayName}. In a normal window, Plex may use your own account instead. The link works for 15 minutes.` }),
      h('div', { class: 'row wrap', style: 'gap:8px' }, link, copy, h('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onclick: () => { idle(); post('cancel').catch(() => {}); } })),
      h('p', { class: 'hint', role: 'status', style: 'margin-top:8px', text: 'Waiting for the sign-in…' }));
    const poll = async () => {
      if (!conn.isConnected) return;
      try {
        const c = await post('check');
        if (!timer) return; // cancelled meanwhile
        if (c.waiting) { timer = setTimeout(poll, 2000); return; }
        if (c.linked) toast(`${p.displayName} is connected to Plex as ${c.name}`);
        reload();
      } catch (err) { if (!timer) return; idle(); msg(out, err.message); }
    };
    timer = setTimeout(poll, 2000);
  };
  // Whoever has the saved token's account is covered already
  if (w.plex && (mine.plexName || !mine.now.some((s) => s.server === 'plex'))) idle();
  const auto = (server) => { const s = mine[server] === 'auto' && mine.now.find((x) => x.server === server); return s ? `Automatic (${s.name})` : mine[server] === 'auto' ? server === 'jellyfin' ? 'Automatic (no match)' : 'Automatic (not connected)' : 'Automatic'; };
  const send = h('input', { type: 'checkbox', checked: mine.send, 'aria-label': `Send ${p.displayName}'s SignalBox progress back` });
  send.addEventListener('change', () => save({ watchSend: send.checked }));
  const to = andList([w.plex ? 'Plex' : '', w.jellyfin ? 'Jellyfin' : '', w.audiobookshelf ? 'Audiobookshelf' : ''].filter(Boolean));
  show(mine.now);
  return h('div', { class: 'watch-sync' },
    h('div', { class: 'links-row' },
      w.plex ? pick('plex', 'watchPlex', [['auto', auto('plex')], ['off', 'Off'], ['owner', 'Plex account of the saved token']]) : null,
      w.jellyfin ? pick('jellyfin', 'watchJellyfin', [['auto', auto('jellyfin')], ['off', 'Off'], ...w.users.map((x) => [x.id, x.name])]) : null,
      w.audiobookshelf ? pick('audiobookshelf', 'books', [['auto', auto('audiobookshelf')], ['off', 'Off'], ['owner', 'Audiobookshelf account of the saved key']]) : null),
    w.plex ? conn : null,
    h('label', { class: 'row', style: 'margin-top:10px;font-size:14px;gap:12px' }, h('span', { class: 'switch', style: 'padding:0' }, send), `Send ${w.audiobookshelf ? w.plex || w.jellyfin ? 'what they watch and listen to' : 'what they listen to' : 'what they watch'} in SignalBox back to ${to}`),
    h('div', { class: 'row wrap', style: 'margin-top:8px;gap:12px' }, state, syncBtn));
}

/** Asks before removing someone, because everything of theirs goes too and there's no way back. */
function removePerson(p, done) {
  const out = h('div');
  const go = h('button', { class: 'btn danger', type: 'submit', text: 'Remove for good' });
  const close = () => { if (dlg.open) dlg.close(); };
  const f = h('form', { class: 'stack', novalidate: true },
    h('p', { text: `This deletes ${p.displayName}'s account with their watch progress and history, requests, Watchlist, playlists and settings. Any TVs they linked are unlinked. You can't undo it.` }),
    h('p', { class: 'hint', text: 'Movies and shows they asked for stay in your library. Other apps, like Plex or Seerr, keep what they have.' }),
    out, h('div', { class: 'btns' }, go, h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })));
  const dlg = h('dialog', { class: 'sheet del', 'aria-label': `Remove ${p.displayName}` },
    h('div', { class: 'sheet-head' }, h('h2', { class: 'grow', text: `Remove ${p.displayName}?` }),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })), f);
  dlg.addEventListener('close', () => takeAway(dlg));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(go, true, 'Removing…');
    try { await api(`/people/${p.id}/remove`, { method: 'POST' }); close(); toast(`${p.displayName} was removed`); done(); } catch (err) { busy(go, false, 'Remove for good'); msg(out, err.message); }
  });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
}

function personRow(p, reload, links) {
  const self = p.id === S.me.id;
  const out = h('div');
  const auto = h('input', { type: 'checkbox', checked: p.autoApprove || p.role === 'admin', disabled: p.role === 'admin', 'aria-label': `Approve ${p.displayName}'s requests automatically` });
  auto.addEventListener('change', async () => {
    try { await api(`/people/${p.id}`, { method: 'POST', body: { autoApprove: auto.checked } }); toast(auto.checked ? `${p.displayName}'s requests go straight through now` : `${p.displayName}'s requests wait for your OK now`); } catch (err) { msg(out, err.message); auto.checked = !auto.checked; }
  });
  const role = h('select', { class: 'input', style: 'width:auto;min-height:34px', 'aria-label': `${p.displayName}'s role`, disabled: self },
    h('option', { value: 'member', text: 'Member', selected: p.role === 'member' }), h('option', { value: 'admin', text: 'Admin', selected: p.role === 'admin' }));
  role.addEventListener('change', async () => {
    try { await api(`/people/${p.id}`, { method: 'POST', body: { role: role.value } }); reload(); } catch (err) { msg(out, err.message); }
  });
  const newPw = h('input', { class: 'input', type: 'text', placeholder: 'New password', autocomplete: 'off', style: 'min-height:34px', 'aria-label': `New password for ${p.displayName}` });
  const setPw = h('button', { class: 'btn small', type: 'button', text: 'Set' });
  const pwRow = h('div', { class: 'row', hidden: true, style: 'margin-top:8px' }, newPw, setPw);
  setPw.addEventListener('click', async () => {
    busy(setPw, true);
    try { await api(`/people/${p.id}`, { method: 'POST', body: { password: newPw.value } }); msg(out, `Password changed. ${self ? '' : `${p.displayName} was signed out everywhere.`}`, 'ok'); pwRow.hidden = true; newPw.value = ''; } catch (err) { msg(out, err.message); }
    busy(setPw, false, 'Set');
  });
  const pwBtn = h('button', { class: 'btn small ghost', type: 'button', text: 'Reset password', onclick: () => { pwRow.hidden = !pwRow.hidden; if (!pwRow.hidden) newPw.focus(); } });
  // Their name, and whether they can change it themselves (admins always can)
  const nameIn = h('input', { class: 'input', type: 'text', maxlength: 40, autocomplete: 'off', value: p.displayName, style: 'min-height:34px', 'aria-label': `New name for ${p.displayName}` });
  const nameLock = h('input', { type: 'checkbox', checked: p.nameLocked, 'aria-label': `Stop ${p.displayName} from changing their name` });
  const nameSet = h('button', { class: 'btn small', type: 'submit', text: 'Save' });
  const nameRow = h('form', { hidden: true, style: 'margin-top:8px' }, h('div', { class: 'row' }, nameIn, nameSet),
    p.role === 'admin' ? null : h('label', { class: 'row', style: 'margin-top:10px;font-size:14px;gap:12px' }, h('span', { class: 'switch', style: 'padding:0' }, nameLock), 'Only admins can change this name'));
  nameRow.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(nameSet, true);
    try {
      const r = await api(`/people/${p.id}`, { method: 'POST', body: { displayName: nameIn.value, ...(p.role === 'admin' ? {} : { nameLocked: nameLock.checked }) } });
      if (self) { S.me.displayName = r.person.displayName; showMe(); }
      toast(r.person.displayName !== p.displayName ? `${p.displayName} is now ${r.person.displayName}` : `Saved ${p.displayName}'s name`);
      reload();
    } catch (err) { msg(out, err.message); busy(nameSet, false, 'Save'); }
  });
  const nameBtn = h('button', { class: 'btn small ghost', type: 'button', text: 'Change name', 'aria-label': `Change ${p.displayName}'s name`, onclick: () => { nameRow.hidden = !nameRow.hidden; if (!nameRow.hidden) nameIn.select(); } });
  // Kids' limit: members only. Little kids G / TV-Y7, Kids PG / TV-PG, Teens PG-13 / TV-14. Unrated things are hidden too.
  const limit = p.role === 'admin' ? null : h('select', { class: 'input', style: 'width:auto;min-height:34px', 'aria-label': `What ${p.displayName} can watch` },
    [['', 'Can watch anything'], ['teens', 'Teens: up to PG-13 and TV-14'], ['kids', 'Kids: up to PG and TV-PG'], ['little', 'Little kids: G, TV-Y7 and TV-G']].map(([v, t]) => h('option', { value: v, text: t, selected: (p.limit || '') === v })));
  if (limit) {
    limit.addEventListener('change', async () => {
      try { await api(`/people/${p.id}`, { method: 'POST', body: { limit: limit.value || null } }); toast(limit.value ? `${p.displayName} now sees only what fits that rating` : `${p.displayName} can watch anything now`); p.limit = limit.value || null; } catch (err) { msg(out, err.message); }
    });
  }
  // A PIN for picking their profile on a shared TV; an admin can clear a forgotten one
  const pinIn = h('input', { class: 'input', type: 'text', inputmode: 'numeric', maxlength: 4, placeholder: '4 numbers', autocomplete: 'off', style: 'min-height:34px;width:120px', 'aria-label': `New PIN for ${p.displayName}` });
  const pinSet = h('button', { class: 'btn small', type: 'button', text: 'Set PIN' });
  const pinRow = h('div', { class: 'row', hidden: true, style: 'margin-top:8px' }, pinIn, pinSet);
  pinSet.addEventListener('click', async () => {
    try { await api(`/people/${p.id}`, { method: 'POST', body: { pin: pinIn.value } }); msg(out, `${p.displayName}'s profile asks for that PIN on shared TVs now.`, 'ok'); pinRow.hidden = true; pinIn.value = ''; p.hasPin = true; reload(); } catch (err) { msg(out, err.message); }
  });
  const pinBtn = h('button', { class: 'btn small ghost', type: 'button', text: p.hasPin ? 'Clear PIN' : 'Set a PIN',
    onclick: async () => {
      if (!p.hasPin) { pinRow.hidden = !pinRow.hidden; if (!pinRow.hidden) pinIn.focus(); return; }
      try { await api(`/people/${p.id}`, { method: 'POST', body: { pin: '' } }); toast(`${p.displayName}'s PIN is off`); reload(); } catch (err) { msg(out, err.message); }
    } });
  // For someone who lost their phone and their recovery codes. Your own takes a code, under Account.
  const tfaBtn = p.twoFactor && !self ? h('button', { class: 'btn small ghost', type: 'button', text: 'Turn off two-factor', 'aria-label': `Turn off two-factor sign-in for ${p.displayName}` }) : null;
  if (tfaBtn) tfaBtn.addEventListener('click', async () => {
    if (tfaBtn.dataset.sure !== '1') { tfaBtn.dataset.sure = '1'; tfaBtn.textContent = 'Click again to turn it off'; return; }
    try { await api(`/people/${p.id}`, { method: 'POST', body: { twoFactor: false } }); toast(`${p.displayName} signs in with just a password now`); reload(); } catch (err) { msg(out, err.message); }
  });
  const rm = h('button', { class: 'btn small warn ghost', type: 'button', text: 'Remove', 'aria-label': `Remove ${p.displayName}`, hidden: self, onclick: () => removePerson(p, reload) });
  // Which Plex and Jellyfin accounts are theirs: set once and rarely looked at, so it's folded away unless something's wrong
  function accounts() {
    const lists = watchlistPickers(p, links, out);
    const watch = watchPickers(p, links, out, reload);
    if (!lists && !watch) return null;
    const now = ((links.watch && links.watch.people.find((x) => x.id === p.id)) || { now: [] }).now;
    const wrong = now.some((s) => s.error || s.sendError);
    const say = wrong ? 'Needs a look' : now.length ? 'Synced' : 'Not synced';
    S.openPeople = S.openPeople || new Set();
    const det = h('details', { class: 'fold', open: wrong || S.openPeople.has(p.id) },
      h('summary', null, logoRow(['plex', 'jellyfin', 'audiobookshelf'].filter((x) => S.connected[x])), h('span', { class: 'grow', text: S.connected.audiobookshelf ? andList([S.connected.plex ? 'Plex' : '', S.connected.jellyfin ? 'Jellyfin' : '', 'Audiobookshelf'].filter(Boolean)) : 'Plex and Jellyfin' }), h('span', { class: `lbl${wrong ? ' bad' : ''}`, text: say })), lists, watch);
    det.addEventListener('toggle', () => { if (det.open) S.openPeople.add(p.id); else S.openPeople.delete(p.id); });
    return det;
  }
  return h('div', { class: 'li', style: 'align-items:flex-start;padding:16px 0' }, avatar(p.displayName, p.color, 38, p.avatar, p.avatarBg),
    h('div', { class: 'grow' },
      h('div', { class: 'row wrap' }, h('b', { text: p.displayName }), h('span', { class: 'muted mono', text: `@${p.username}` }), p.role === 'admin' ? h('span', { class: 'tag', style: 'color:var(--cyan)', text: 'Admin' }) : null, self ? h('span', { class: 'tag', style: 'color:var(--muted)', text: 'You' }) : null,
        p.limit ? h('span', { class: 'tag', style: 'color:var(--amber)', text: { teens: 'Teens', kids: 'Kids', little: 'Little kids' }[p.limit] }) : null, p.hasPin ? h('span', { class: 'tag', style: 'color:var(--muted)', text: 'PIN' }) : null,
        p.twoFactor ? h('span', { class: 'tag', style: 'color:var(--green)', text: 'Two-factor' }) : null,
        p.nameLocked && p.role !== 'admin' ? h('span', { class: 'tag', style: 'color:var(--muted)', text: 'Name locked' }) : null),
      h('label', { class: 'row', style: 'margin-top:10px;font-size:14px;gap:12px' }, h('span', { class: 'switch', style: 'padding:0' }, auto), p.role === 'admin' ? 'Admins never need approval' : 'Approve automatically'),
      accounts(),
      limit ? h('label', { class: 'row', style: 'margin-top:10px;font-size:14px;gap:10px' }, h('span', { class: 'muted', style: 'white-space:nowrap', text: 'Can watch' }), limit) : null,
      h('div', { class: 'btns', style: 'margin-top:10px' }, role, nameBtn, pwBtn, pinBtn, tfaBtn, rm), nameRow, pwRow, pinRow, out));
}

async function settingsRequests(body) {
  let d;
  try { d = await api('/settings/requests'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
  const s = d.settings;
  const out = h('div');
  const auto = h('input', { type: 'checkbox', checked: !!s.memberAutoApprove });
  const trend = h('input', { type: 'checkbox', checked: s.discover !== false });
  const sel = (choices, current, label) => h('select', { class: 'input', 'aria-label': label }, choices.map(([v, t]) => h('option', { value: v, text: t, selected: String(v) === String(current) })));
  const blocks = [];
  const picks = {};
  for (const kind of ['movie', 'show']) {
    const o = d.options[kind];
    const app = kind === 'movie' ? 'Radarr' : 'Sonarr';
    if (!o) { blocks.push(h('section', { class: 'card', style: 'margin-top:20px' }, h('h2', { text: kind === 'movie' ? 'Movies' : 'Shows' }), h('p', { class: 'muted', style: 'margin-top:8px', text: `Connect ${app} to request ${kind === 'movie' ? 'movies' : 'shows'}.` }))); continue; }
    if (o.error) { blocks.push(h('section', { class: 'card', style: 'margin-top:20px' }, h('h2', { text: kind === 'movie' ? 'Movies' : 'Shows' }), h('p', { class: 'err-line', style: 'margin-top:8px', text: o.error }))); continue; }
    const prof = sel(o.profiles.map((p) => [p.id, p.name]), s[kind].qualityProfileId ?? (o.profiles[0] && o.profiles[0].id), `${app} quality profile`);
    const folder = sel(o.folders.map((f) => [f.path, `${f.path} · ${fmtBytes(f.freeBytes)} free`]), s[kind].rootFolderPath ?? (o.folders[0] && o.folders[0].path), `${app} folder`);
    picks[kind] = { prof, folder };
    const fields = [h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Quality' }), prof), h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Save to' }), folder)];
    if (kind === 'show') {
      const MON = { all: 'Every season', latestSeason: 'Just the latest season', firstSeason: 'Just the first season', future: 'Only new episodes from now on' };
      picks.show.monitor = sel(d.monitorChoices.map((m) => [m, MON[m] || m]), s.show.monitor, 'Which episodes');
      fields.push(h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Which episodes' }), picks.show.monitor));
    }
    blocks.push(h('section', { class: 'card', style: 'margin-top:20px' }, h('div', { class: 'card-head' }, h('h2', { text: kind === 'movie' ? 'Movies → Radarr' : 'Shows → Sonarr' })), h('div', { class: 'form-grid' }, fields)));
  }
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save' });
  const form = h('form', null,
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: 'Approvals' })),
      h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Approve everyone\'s requests automatically' }),
        h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'When off, members\' requests wait for an admin\'s OK (unless you turned on auto-approve for that person in People). Admins never need approval.' })), auto)),
    h('section', { class: 'card', style: 'margin-top:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Trending' })),
      h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Show a Trending row on the dashboard' }),
        h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Popular movies and shows, here and on the TV apps, even if they aren\'t in your library. Movies come from Radarr. Shows come from Seerr if it\'s connected, or TMDB if you saved a key under Video playback, and otherwise from TVmaze.' })), trend)),
    blocks, h('div', { style: 'margin-top:20px' }, out, h('div', { class: 'btns', style: 'margin-top:10px' }, save)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = { memberAutoApprove: auto.checked, discover: trend.checked };
    for (const kind of ['movie', 'show']) {
      if (!picks[kind]) continue;
      b[kind] = { qualityProfileId: Number(picks[kind].prof.value), rootFolderPath: picks[kind].folder.value };
      if (kind === 'show') b.show.monitor = picks.show.monitor.value;
    }
    busy(save, true, 'Saving…');
    try { await api('/settings/requests', { method: 'POST', body: b }); S.discover = trend.checked; msg(out, 'Saved. New requests use these settings.', 'ok'); } catch (err) { msg(out, err.message); }
    busy(save, false, 'Save');
  });
  clear(body, form);
}

function settingsAccount(body) {
  const out = h('div');
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
  const pw2 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true });
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Change password' });
  const form = h('form', { class: 'stack', style: 'max-width:420px' },
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Current password' }), cur),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'New password' }), pw, h('p', { class: 'hint', text: 'At least 10 characters. Your other devices get signed out.' })),
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'New password again' }), pw2), out, save);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (pw.value !== pw2.value) return msg(out, 'The two new passwords don\'t match');
    busy(save, true, 'Saving…');
    try { await api('/me/password', { method: 'POST', body: { current: cur.value, password: pw.value } }); form.reset(); msg(out, 'Password changed. Other devices were signed out.', 'ok'); } catch (err) { msg(out, err.message); }
    busy(save, false, 'Change password');
  });
  const spots = {};
  const at = (k, el) => { spots[k] = el; return el; };
  const part = (text) => h('h2', { class: 'lbl cat', text });
  clear(body,
    h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'li acct-top' }, avatar(S.me.displayName, S.me.color, 46, S.me.avatar, S.me.avatarBg),
      h('div', { class: 'grow' }, h('b', { style: 'font-size:18px;display:block', text: S.me.displayName }), h('span', { class: 'muted mono', text: `@${S.me.username} · ${S.me.role === 'admin' ? 'Admin' : 'Member'}` })),
      h('button', { class: 'btn', type: 'button', text: 'Sign out', onclick: signOut }))),
    part('You'), nameCard(), at('picture', avatarCard()),
    part('How it looks'), themeCard(), lettersCard(), barCard(), tvRowsCard(),
    part('Watching'), yearCard(), playCard(), at('notifications', pushCard()), plexCard(),
    part('Signing in'), h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Password' })), form),
    twoFactorCard(), pinCard());
  // Links from the getting-started guide land on the card they're about
  const go = (/[?&]go=([a-z]+)/.exec(location.hash) || [])[1];
  if (go && spots[go]) requestAnimationFrame(() => spots[go].scrollIntoView({ block: 'start' }));
}

/** Two-factor sign-in: a code from an authenticator app, asked for after the password. */
function twoFactorCard() {
  const state = h('span', { class: 'lbl' });
  const body = h('div');
  const box = h('section', { class: 'card', id: 'my-tfa' }, h('div', { class: 'card-head' }, h('h2', { text: 'Two-factor sign-in' }), state), body);
  const pwField = () => h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const label = (text, input, hint) => h('label', { class: 'f' }, h('span', { class: 'lbl', text }), input, hint ? h('p', { class: 'hint', text: hint }) : null);
  /** A small form that sends something and shows what went wrong */
  const ask = (fields, action, run, ...more) => {
    const out = h('div');
    const go = h('button', { class: 'btn primary', type: 'submit', text: action });
    const form = h('form', { class: 'stack', style: 'max-width:420px' }, fields, out, h('div', { class: 'btns' }, go, more));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      busy(go, true);
      try { await run(); } catch (err) { msg(out, err.message); busy(go, false, action); }
    });
    return form;
  };
  const cancel = () => h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: load });

  async function load() {
    let d;
    try { d = await api('/me/two-factor'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
    S.me.twoFactor = d.on;
    state.textContent = d.on ? 'On' : 'Off';
    if (d.on) return paintOn(d);
    if (d.locked) return clear(body, h('p', { class: 'muted', text: 'This is a shared demo account, so two-factor sign-in can\'t be turned on.' }));
    clear(body, h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Ask for a code from an app on your phone after your password, so your password alone isn\'t enough to get in. Worth having if you open SignalBox away from home.' }),
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'button', text: 'Turn on', onclick: paintPassword })));
  }

  function paintPassword() {
    const pw = pwField();
    clear(body, ask(label('Your password', pw), 'Next', async () => paintScan(await api('/me/two-factor/start', { method: 'POST', body: { password: pw.value } })), cancel()));
    pw.focus();
  }

  function paintScan(r) {
    const code = h('input', { class: 'input code-input', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7, required: true, placeholder: '000000' });
    const key = r.secret.match(/.{1,4}/g).join(' ');
    // Codes go by the time, so a server whose clock is off would refuse every one of them
    const off = Math.round(Math.abs(Date.now() - r.now) / 1000);
    clear(body,
      off > 45 ? h('div', { class: 'msg err', role: 'alert', style: 'margin-bottom:14px', text: `Your server's clock and this device's are ${off < 120 ? `${off} seconds` : `${Math.round(off / 60)} minutes`} apart. Codes go by the time, so fix that first or they won't work.` }) : null,
      h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Scan this with an authenticator app, like Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden or the iPhone\'s own Passwords app.' }),
      h('div', { class: 'tfa-scan' },
        h('img', { class: 'tfa-qr', src: r.qr, alt: 'QR code for your authenticator app' }),
        h('div', null,
          h('p', { class: 'hint', style: 'margin-top:0', text: 'On the phone that has the app? Open it from here, or copy the key and add it by hand.' }),
          h('p', { class: 'mono tfa-key', text: key }),
          h('div', { class: 'btns' },
            h('a', { class: 'btn small', href: r.url, text: 'Open in my app' }),
            h('button', { class: 'btn small ghost', type: 'button', text: 'Copy key', onclick: async () => { if (await copyText(r.secret)) toast('Key copied'); } })))),
      ask(label('Then type the code it shows', code), 'Turn on', async () => {
        const d = await api('/me/two-factor/finish', { method: 'POST', body: { code: code.value } });
        S.me.twoFactor = true;
        state.textContent = 'On';
        paintCodes(d.recovery, 'Two-factor sign-in is on.');
      }, cancel()));
  }

  function paintCodes(codes, title) {
    const text = `SignalBox recovery codes for ${S.me.username} (${location.host})\nEach one works once.\n\n${codes.join('\n')}\n`;
    const file = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    clear(body, h('div', { class: 'msg ok', role: 'status', style: 'margin-bottom:14px', text: title }),
      h('p', { style: 'margin-bottom:6px' }, h('b', { style: 'color:var(--white)', text: 'Save these recovery codes now.' })),
      h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'If you lose your phone, one of these gets you in instead of a code. Each works once, and they won\'t be shown again. Keep them somewhere that isn\'t your phone.' }),
      h('ul', { class: 'tfa-codes mono' }, codes.map((c) => h('li', { text: c }))),
      h('div', { class: 'btns' },
        h('button', { class: 'btn primary', type: 'button', text: 'I saved them', onclick: () => { URL.revokeObjectURL(file); load(); } }),
        h('button', { class: 'btn', type: 'button', text: 'Copy', onclick: async () => { if (await copyText(text)) toast('Recovery codes copied'); } }),
        h('a', { class: 'btn', href: file, download: 'signalbox-recovery-codes.txt', text: 'Download' })));
  }

  function paintOn(d) {
    const n = d.recoveryLeft;
    const sure = (what, action, run) => {
      const pw = pwField();
      const code = h('input', { class: 'input', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: false, maxlength: 16, required: true });
      clear(body, h('p', { class: 'muted', style: 'margin-bottom:14px', text: what }), ask([label('Your password', pw), label('Code from your app', code, 'Or one of your recovery codes.')], action, () => run({ password: pw.value, code: code.value }), cancel()));
      pw.focus();
    };
    clear(body, h('p', { class: 'muted', text: 'Signing in on a new device asks for a code from your authenticator app. Devices and TVs that are already signed in stay signed in.' }),
      h('p', { class: n > 2 ? 'muted' : 'err-line', style: 'margin:10px 0 14px', text: n ? `${n} recovery ${n === 1 ? 'code' : 'codes'} left.` : 'You have no recovery codes left. Make new ones, or losing your phone could lock you out.' }),
      h('div', { class: 'btns' },
        h('button', { class: 'btn', type: 'button', text: 'New recovery codes', onclick: () => sure('You get 10 new codes, and the old ones stop working.', 'Make new codes', async (b) => paintCodes((await api('/me/two-factor/recovery', { method: 'POST', body: b })).recovery, 'Your old recovery codes don\'t work anymore.')) }),
        h('button', { class: 'btn ghost', type: 'button', text: 'Turn off', onclick: () => sure('After this, your password is all it takes to sign in. New phone? Turn it off here, then on again with the new one.', 'Turn off', async (b) => { await api('/me/two-factor/off', { method: 'POST', body: b }); toast('Two-factor sign-in is off'); await load(); }) })));
  }
  load();
  return box;
}

/** Which buttons sit in the bar along the bottom on a phone, and in what order. Saved as they go. */
function barCard() {
  const label = h('span', { class: 'lbl' });
  const body = h('div');
  const save = (bar) => {
    S.bar = bar;
    S.drawBar();
    paint();
    // Saved one after another, so a slower earlier save can't land on top of a newer one
    S.barSaving = (S.barSaving || Promise.resolve()).then(() => api('/me/bar', { method: 'POST', body: { bar } })).catch((err) => toast('Couldn\'t save your buttons', err.message, 'err'));
  };
  const paint = () => {
    const { main, rest, fits } = planBar(S.barLinks);
    const keys = main.map((x) => BAR_KEY[x]);
    // Picked, but not here right now (say, Music while Navidrome is disconnected): kept for when it's back
    const away = S.bar.filter((k) => !keys.includes(k) && !rest.some((x) => BAR_KEY[x] === k));
    const set = (next, then) => { save([...next.map((x) => BAR_KEY[x]), ...away]); if (then) then(); };
    const focusOn = (href, what) => { const row = body.querySelector(`[data-page="${BAR_KEY[href]}"]`); const b = row && (row.querySelector(`[data-do="${what}"]:not(:disabled)`) || row.querySelector('button:not(:disabled)')); if (b) b.focus(); };
    const swap = (i, d) => { const next = [...main]; [next[i], next[i + d]] = [next[i + d], next[i]]; return next; };
    const row = (href, ...btns) => h('div', { class: 'li bar-row', 'data-page': BAR_KEY[href] }, icon(TAB[href][1]), h('b', { class: 'grow', text: TAB[href][0] }), btns);
    label.textContent = S.bar.length ? 'Your own' : 'Automatic';
    const full = rest.length > 0 && !rest.some((x) => fits([...main, x]));
    clear(body,
      h('p', { class: 'lbl', text: 'In the bar' }),
      h('div', { class: 'bar-list', id: 'bar-in' }, main.map((href, i) => {
        const name = TAB[href][0];
        return row(href,
          h('button', { class: 'btn small icon', type: 'button', 'data-do': 'up', 'aria-label': `Move ${name} up`, title: 'Move up', disabled: i === 0, text: '↑', onclick: () => set(swap(i, -1), () => focusOn(href, 'up')) }),
          h('button', { class: 'btn small icon', type: 'button', 'data-do': 'down', 'aria-label': `Move ${name} down`, title: 'Move down', disabled: i === main.length - 1, text: '↓', onclick: () => set(swap(i, 1), () => focusOn(href, 'down')) }),
          h('button', { class: 'btn small bar-do', type: 'button', 'data-do': 'remove', 'aria-label': `Take ${name} out of the bar`, disabled: main.length === 1, text: 'Remove', onclick: () => set(main.filter((x) => x !== href), () => focusOn(href, 'add')) }));
      })),
      rest.length ? h('p', { class: 'lbl', style: 'margin-top:18px', text: 'Under More' }) : null,
      full ? h('p', { class: 'hint', text: 'The bar is full. Remove a button to make room for another.' }) : null,
      rest.length ? h('div', { class: 'bar-list', id: 'bar-more' }, rest.map((href) => row(href,
        h('button', { class: 'btn small bar-do', type: 'button', 'data-do': 'add', 'aria-label': `Put ${TAB[href][0]} in the bar`, disabled: !fits([...main, href]), text: 'Add', onclick: () => set([...main, href], () => focusOn(href, 'remove')) })))) : null,
      S.bar.length ? h('div', { class: 'btns', style: 'margin-top:14px' }, h('button', { class: 'btn', type: 'button', text: 'Back to automatic', onclick: () => save([]) })) : null);
  };
  paint();
  // Ten rows long and only about phones, so it stays folded until you want it
  const asked = /[?&]bar=1/.test(location.hash);
  const sec = h('details', { class: 'card fold-card', id: 'bar-card', style: 'margin-bottom:20px', open: asked },
    h('summary', { class: 'card-head' }, h('h2', { text: 'Bottom bar on your phone' }), label),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'The buttons along the bottom of the screen on your phone. The top one here is the one on the left.' }), body);
  if (asked) requestAnimationFrame(() => sec.scrollIntoView());
  return sec;
}

/** Which rows are on their Home in the TV apps, and in what order. The TV has the same page under Settings. Saved as they go. */
function tvRowsCard() {
  const label = h('span', { class: 'lbl' });
  const body = h('div');
  let rows = [], custom = false, saving = Promise.resolve(), n = 0;
  const save = (send) => {
    const mine = ++n;
    // One after another, so a slower earlier save can't land on top of a newer one
    saving = saving.then(() => api('/me/tv-rows', { method: 'POST', body: send }))
      .then((d) => { if (mine === n) { rows = d.rows; if (custom !== d.custom || send.reset) { custom = d.custom; paint(); } } })
      .catch((err) => { toast('Couldn\'t save your rows', err.message, 'err'); if (mine === n) load(); });
  };
  const paint = (id, what) => {
    label.textContent = custom ? 'Your own' : 'The usual';
    const only = rows.filter((r) => r.on).length === 1;
    const changed = (r, did) => { custom = true; save({ order: rows.map((x) => x.id), off: rows.filter((x) => !x.on).map((x) => x.id) }); paint(r.id, did); };
    const swap = (i, d) => { const r = rows[i]; [rows[i], rows[i + d]] = [rows[i + d], rows[i]]; changed(r, d < 0 ? 'up' : 'down'); };
    clear(body,
      h('div', { class: 'bar-list' }, rows.map((r, i) => h('div', { class: `li bar-row${r.on ? '' : ' off'}`, 'data-row': r.id }, h('b', { class: 'grow', text: r.name }),
        h('button', { class: 'btn small icon', type: 'button', 'data-do': 'up', 'aria-label': `Move ${r.name} up`, title: 'Move up', disabled: i === 0, text: '↑', onclick: () => swap(i, -1) }),
        h('button', { class: 'btn small icon', type: 'button', 'data-do': 'down', 'aria-label': `Move ${r.name} down`, title: 'Move down', disabled: i === rows.length - 1, text: '↓', onclick: () => swap(i, 1) }),
        h('button', { class: 'btn small bar-do', type: 'button', 'data-do': 'on', 'aria-label': `${r.on ? 'Hide' : 'Show'} ${r.name}`, disabled: r.on && only, text: r.on ? 'Hide' : 'Show', onclick: () => { r.on = !r.on; changed(r, 'on'); } })))),
      custom ? h('div', { class: 'btns', style: 'margin-top:14px' }, h('button', { class: 'btn', type: 'button', text: 'Back to the usual rows', onclick: () => save({ reset: true }) })) : null);
    const line = id && body.querySelector(`[data-row="${id}"]`);
    const b = line && (line.querySelector(`[data-do="${what}"]:not(:disabled)`) || line.querySelector('button:not(:disabled)'));
    if (b) b.focus();
  };
  const load = async () => {
    try { ({ rows, custom } = await api('/me/tv-rows')); paint(); } catch (err) { clear(body, h('p', { class: 'err-line', text: err.message })); }
  };
  load();
  return h('details', { class: 'card fold-card', id: 'tv-rows', style: 'margin-bottom:20px' },
    h('summary', { class: 'card-head' }, h('h2', { text: 'Home on your TV' }), label),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'The rows on Home in the Roku app and the other TV apps, from top to bottom. It\'s the same on every TV you use, and you can change it on the TV too, under Settings.' }), body);
}

/** Connect Plex: they sign in on Plex's own page, and their own watch progress syncs both ways from then on. */
function plexCard() {
  const box = h('section', { class: 'card', id: 'plex-link', style: 'margin-bottom:20px', hidden: true });
  const out = h('div');
  let timer = null;
  const stop = () => { clearTimeout(timer); timer = null; };
  const frame = (label, ...rest) => { box.hidden = false; clear(box, h('div', { class: 'card-head' }, h('h2', { text: 'Your Plex account' }), h('span', { class: 'lbl', text: label })), ...rest, out); };
  const load = async () => {
    try { paint(await api('/me/plex')); } catch { /* no card, then */ }
  };
  const paint = (d) => {
    stop();
    if (!d.available && !d.connected) { box.hidden = true; return; }
    const s = d.sync;
    if (d.connected) {
      const off = h('button', { class: 'btn', type: 'button', text: 'Disconnect Plex' });
      off.addEventListener('click', async () => {
        if (off.dataset.sure !== '1') { off.dataset.sure = '1'; off.textContent = 'Press again to disconnect'; return; }
        try { await api('/me/plex/disconnect', { method: 'POST', body: {} }); clear(out); load(); } catch (err) { msg(out, err.message); }
      });
      const bad = s && (s.error || s.sendError);
      frame('Connected', h('p', { class: 'muted', style: 'margin-bottom:6px', text: `Your watch progress syncs with ${d.name}.` }),
        h('p', { class: bad ? 'err-line' : 'hint', style: 'margin-bottom:14px', role: 'status', text: !s ? 'An admin has turned Plex progress off for you.' : bad || (s.at ? `${s.count} ${s.count === 1 ? 'title' : 'titles'} matched, checked ${ago(s.at)}` : 'Checking Plex for the first time…') }),
        h('div', { class: 'btns' }, bad ? h('button', { class: 'btn primary', type: 'button', text: 'Connect again', onclick: begin }) : null, off));
      if (s && !s.at && !bad) timer = setTimeout(() => { if (box.isConnected) load(); }, 3000);
      return;
    }
    frame(s ? 'Synced' : 'Not connected', h('p', { class: 'muted', style: 'margin-bottom:14px',
      text: s ? 'Your progress already syncs, with the Plex account SignalBox is set up with. If you use a different one, connect it here.' : 'Connect it to pick up here where you left off in Plex, and the other way around. You sign in on Plex\'s own page; SignalBox never sees your password.' }),
    h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'button', text: 'Connect Plex', onclick: begin })));
  };
  const begin = async () => {
    clear(out);
    stop();
    // Opened right on the click, or the browser blocks it
    const win = window.open('', '_blank');
    if (win) win.opener = null;
    let r;
    try { r = await api('/me/plex/start', { method: 'POST', body: {} }); } catch (err) { if (win) win.close(); msg(out, err.message); return; }
    if (win) win.location.replace(r.url);
    frame('Waiting for Plex', h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Sign in on the Plex page that opened, then come back here.' }),
      h('div', { class: 'btns' }, h('a', { class: 'btn', href: r.url, target: '_blank', rel: 'noopener noreferrer', text: 'Open the Plex page' }),
        h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: async () => { stop(); await api('/me/plex/cancel', { method: 'POST', body: {} }).catch(() => {}); load(); } })));
    const poll = async () => {
      if (!box.isConnected) return;
      try {
        const c = await api('/me/plex/check', { method: 'POST', body: {} });
        if (!timer) return; // cancelled meanwhile
        if (c.waiting) { timer = setTimeout(poll, 2000); return; }
        if (c.linked) toast(`Connected to Plex as ${c.name}`);
        load();
      } catch (err) { if (!timer) return; await load(); msg(out, err.message); }
    };
    timer = setTimeout(poll, 2000);
  };
  load();
  return box;
}

/** Their own PIN for picking their profile on a shared TV (so a kid can't watch as a grown-up). */
function pinCard() {
  const out = h('div');
  const has = !!S.me.hasPin;
  const pin = h('input', { class: 'input', type: 'password', inputmode: 'numeric', maxlength: 4, autocomplete: 'off', placeholder: '4 numbers', 'aria-label': 'New PIN' });
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', 'aria-label': 'Your password' });
  const save = h('button', { class: 'btn primary', type: 'submit', text: has ? 'Change PIN' : 'Set PIN' });
  const off = has ? h('button', { class: 'btn ghost', type: 'button', text: 'Turn PIN off' }) : null;
  const send = async (value) => {
    try {
      const r = await api('/me/pin', { method: 'POST', body: { pin: value, password: pw.value } });
      S.me.hasPin = r.hasPin;
      msg(out, r.hasPin ? 'Saved. Shared TVs ask for it when someone picks your profile.' : 'PIN is off.', 'ok');
      setTimeout(() => location.reload(), 900);
    } catch (err) { msg(out, err.message); }
  };
  if (off) off.addEventListener('click', () => send(''));
  const form = h('form', { class: 'stack', style: 'max-width:420px' },
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: has ? 'New PIN' : 'PIN' }), pin),
    has ? h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Your password' }), pw) : null,
    out, h('div', { class: 'btns' }, save, off));
  form.addEventListener('submit', (e) => { e.preventDefault(); send(pin.value); });
  return h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Profile PIN' }), h('span', { class: 'lbl', text: has ? 'On' : 'Off' })),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'On a shared TV, anyone can pick anyone\'s profile. A PIN stops that for yours.' }), form);
}

/* ---------- Notifications with SignalBox closed ---------- */

const pushCan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
/** What this device is called in the list, so people can tell their phone from their laptop */
function deviceName() {
  const ua = navigator.userAgent;
  const what = /iPhone/.test(ua) ? 'iPhone' : isIos() ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : /CrOS/.test(ua) ? 'Chromebook' : 'Computer';
  const app = /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : 'Safari';
  return isIos() && isInstalled() ? what : `${what} · ${app}`;
}
// Who turned it on in this browser, and what the server calls this device: { user, id }
const pushMine = () => { try { return JSON.parse(localStorage.getItem('sb.push')) || null; } catch { return null; } };
/** This device's id when notifications about downloads are on here */
const pushOffline = () => { const p = pushMine(); return p && S.me && p.user === S.me.id && !S.noOfflinePush ? p.id : null; };
const pushKeep = (v) => { try { if (v) localStorage.setItem('sb.push', JSON.stringify(v)); else localStorage.removeItem('sb.push'); } catch { /* private mode */ } };

/** Give the server this browser's current address for notifications, making one if there's none (or it was made for another key). */
async function pushRegister(key) {
  const reg = await navigator.serviceWorker.ready;
  const want = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  const has = sub && sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
  if (sub && has && (has.length !== want.length || has.some((b, i) => b !== want[i]))) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
  const d = await api('/me/push/on', { method: 'POST', body: { subscription: sub.toJSON(), name: deviceName() } });
  pushKeep({ user: S.me.id, id: d.id });
  return d;
}
async function pushDrop() {
  pushKeep(null);
  if (!pushCan()) return;
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch { /* the server stops sending anyway */ }
}
/** Signing out: the server stops sending to this device, and the browser gives up its address too. Never holds up signing out. */
async function pushForget() {
  if (pushMine()) await Promise.race([pushDrop(), new Promise((r) => { setTimeout(r, 2000); })]);
}
/** Each time SignalBox opens: browsers change these addresses now and then, and someone else may have signed in here. */
async function pushSync() {
  const mine = pushMine();
  if (!mine || !pushCan()) return;
  try {
    if (mine.user !== S.me.id || Notification.permission !== 'granted') { await pushDrop(); return; }
    const d = await api('/me/push');
    S.noOfflinePush = !!d.prefs && d.prefs.offline === false;
    if (d.key) await pushRegister(d.key);
  } catch { /* next time */ }
}

function pushCard() {
  const label = h('span', { class: 'lbl' });
  const box = h('div');
  const el = h('section', { class: 'card', id: 'my-push', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Notifications' }), label), box);
  const learn = h('a', { href: 'https://signalbox.site/docs/notifications/', target: '_blank', rel: 'noopener', text: 'How it works' });
  const out = h('div', { role: 'status' });
  const intro = () => h('p', { class: 'muted', style: 'margin-bottom:14px' }, 'Get told on this device when something\'s ready, even with SignalBox closed. ', learn);

  /** Why this device can't, in place of the button. Empty when it can. */
  const cant = () => {
    if (!window.isSecureContext) return h('p', null, 'Notifications need SignalBox opened at an https:// address. ', h('a', { href: 'https://signalbox.site/docs/remote-access/', target: '_blank', rel: 'noopener', text: 'How to set one up' }));
    if (isIos() && !isInstalled()) return h('div', { class: 'push-steps' }, h('p', { text: `On ${/iPhone/.test(navigator.userAgent) ? 'an iPhone' : 'an iPad'}, this works from the Home Screen app:` }),
      h('ol', null, h('li', { text: 'In Safari, tap Share, then Add to Home Screen.' }), h('li', { text: 'If it asks, leave Open as Web App on.' }), h('li', { text: 'Open SignalBox from its new icon, sign in, and come back to this page.' })));
    if (isIos() && !pushCan()) return h('p', { text: 'This icon can\'t get notifications. Take SignalBox off your Home Screen, open it in Safari, and add it again with Share, then Add to Home Screen. It needs iOS 16.4 or newer.' });
    if (!pushCan()) return h('p', { text: 'This browser can\'t get notifications. Private windows usually can\'t either.' });
    if (Notification.permission === 'denied') return h('p', { text: isIos() ? 'Notifications are blocked for SignalBox. Allow them in the iPhone\'s Settings app, under Notifications, then come back here.' : 'Notifications are blocked for this site. Allow them in the browser\'s settings for this address, then reload the page.' });
    return null;
  };

  const paint = (d) => {
    if (d.locked) { label.textContent = ''; clear(box, h('p', { class: 'muted', text: 'This is a shared demo account, so notifications are off.' })); return; }
    const mine = pushMine();
    const here = mine && mine.user === S.me.id && pushCan() && Notification.permission === 'granted' ? d.devices.find((x) => x.id === mine.id) : null;
    const others = d.devices.filter((x) => x !== here);
    label.textContent = here ? 'On' : 'Off here';
    const why = here ? null : cant();
    const act = async (btn, text, fn) => {
      busy(btn, true, text);
      msg(out, '');
      try { await fn(); } catch (err) { msg(out, err.message); busy(btn, false); }
    };
    const on = h('button', { class: 'btn primary', type: 'button', text: 'Turn on for this device' });
    // The browser only asks right after a tap, so that comes before anything else
    on.addEventListener('click', () => act(on, 'Turning on…', async () => {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { paint(d); if (p !== 'denied') msg(out, 'Not turned on. Your browser needs you to allow it.'); return; }
      const next = await pushRegister(d.key);
      paint(next);
      msg(out, 'On. Send yourself a test to see one.', 'ok');
    }));
    const test = h('button', { class: 'btn', type: 'button', text: 'Send a test' });
    test.addEventListener('click', () => act(test, 'Sending…', async () => {
      await api('/me/push/test', { method: 'POST', body: { id: here.id } });
      busy(test, false);
      msg(out, 'Sent. It should show up in a few seconds.', 'ok');
    }));
    const off = h('button', { class: 'btn ghost', type: 'button', text: 'Turn off here' });
    off.addEventListener('click', () => act(off, 'Turning off…', async () => { const next = await api('/me/push/off', { method: 'POST', body: { id: here.id } }); await pushDrop(); paint(next); }));
    const toggles = d.devices.length ? d.kinds.map((k) => {
      const box1 = h('input', { type: 'checkbox', checked: d.prefs[k.id] });
      box1.addEventListener('change', async () => {
        try { d.prefs = (await api('/me/push/prefs', { method: 'POST', body: { [k.id]: box1.checked } })).prefs; S.noOfflinePush = d.prefs.offline === false; msg(out, ''); } catch (err) { box1.checked = !box1.checked; msg(out, err.message); }
      });
      return h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: k.name }), h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: k.hint })), box1);
    }) : null;
    const list = others.length ? h('div', { style: 'margin-top:14px' }, h('span', { class: 'lbl', text: here ? 'Also on' : 'On these devices' }), others.map((x) => {
      const rm = h('button', { class: 'btn small ghost', type: 'button', text: 'Turn off', 'aria-label': `Turn off on ${x.name}` });
      rm.addEventListener('click', () => act(rm, '', async () => paint(await api('/me/push/off', { method: 'POST', body: { id: x.id } }))));
      return h('div', { class: 'li' }, h('div', { class: 'grow' }, h('span', { text: x.name }), h('span', { class: 'muted', style: 'display:block;font-size:13px', text: `Turned on ${ago(x.at)}` })), rm);
    })) : null;
    clear(box, intro(), why, toggles, out, h('div', { class: 'btns', style: 'margin-top:10px' }, here ? [test, off] : why ? null : on), list);
  };
  api('/me/push').then(paint).catch((err) => clear(box, h('p', { class: 'err-line', text: err.message })));
  return el;
}

/** How this person likes playback: skipping intros and credits, the next episode, "Are you still watching?" */
function playCard() {
  const p = S.play || { skipIntro: 'button', skipCredits: 'button', autoplay: true, askAfter: 3 };
  const out = h('div');
  const skipOpts = (v) => [['button', 'Show a Skip button'], ['auto', 'Skip by itself'], ['off', 'Don\'t skip']].map(([k, t]) => h('option', { value: k, text: t, selected: k === v }));
  const intro = h('select', { class: 'input', 'aria-label': 'Intros' }, skipOpts(p.skipIntro));
  const credits = h('select', { class: 'input', 'aria-label': 'Credits' }, skipOpts(p.skipCredits));
  const auto = h('input', { type: 'checkbox', checked: p.autoplay });
  const prev = h('input', { type: 'checkbox', checked: p.previews !== false });
  const theme = h('input', { type: 'checkbox', checked: p.themeMusic !== false });
  const nextBook = h('input', { type: 'checkbox', checked: p.nextBook !== false });
  const ask = h('select', { class: 'input', 'aria-label': 'Ask if you are still watching' }, [[2, 'After 2 episodes'], [3, 'After 3 episodes'], [4, 'After 4 episodes'], [5, 'After 5 episodes'], [8, 'After 8 episodes'], [0, 'Never']].map(([k, t]) => h('option', { value: k, text: t, selected: k === p.askAfter })));
  const saveIt = async () => {
    try { S.play = (await api('/me/play', { method: 'POST', body: { skipIntro: intro.value, skipCredits: credits.value, autoplay: auto.checked, askAfter: Number(ask.value), previews: prev.checked, themeMusic: theme.checked, nextBook: nextBook.checked } })).play; if (!theme.checked) themeStop(); msg(out, 'Saved. Your TVs follow it too.', 'ok'); } catch (err) { msg(out, err.message); }
  };
  [intro, credits, auto, ask, prev, theme, nextBook].forEach((el) => el.addEventListener('change', saveIt));
  return h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Playback' })),
    h('div', { class: 'form-grid' },
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Intros' }), intro),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Credits' }), credits, h('p', { class: 'hint', text: 'For movies and the last episode there is. In a show, Up next appears when the credits start.' }))),
    h('label', { class: 'switch', style: 'margin-top:12px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Play the next episode by itself' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'A short countdown when the credits start, then the next one plays.' })), auto),
    h('label', { class: 'f', style: 'margin-top:12px;max-width:320px' }, h('span', { class: 'lbl', text: 'Ask "Are you still watching?"' }), ask, h('p', { class: 'hint', text: 'Counts episodes that played one after another with no button pressed.' })),
    h('label', { class: 'switch', style: 'margin-top:12px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Play trailers behind movie pages' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Muted, after a few seconds on the page.' })), prev),
    h('label', { class: 'switch', style: 'margin-top:12px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Play theme music on show pages' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Quietly, once, on computers and TVs. Not while your own music or a book is playing.' })), theme),
    S.connected.audiobookshelf ? h('label', { class: 'switch', style: 'margin-top:12px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Play the next book in a series by itself' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'When an audiobook ends. After a podcast episode, the one that came out next plays. On the web there\'s a short countdown first.' })), nextBook) : null,
    out);
}

/** Their new name or picture, in the header and at the top of the Account page. */
function showMe() {
  const me = document.querySelector('header .me');
  if (me) { me.title = `${S.me.displayName} · your account`; me.querySelector('.avatar').replaceWith(avatar(S.me.displayName, S.me.color, 34, S.me.avatar, S.me.avatarBg)); }
  const top = document.querySelector('.acct-top');
  if (top) { top.querySelector('.avatar').replaceWith(avatar(S.me.displayName, S.me.color, 46, S.me.avatar, S.me.avatarBg)); top.querySelector('b').textContent = S.me.displayName; }
}

/* ---------- Year in review: what this person watched in SignalBox in a year (src/year.js) ---------- */

function yearCard() {
  return h('section', { class: 'card', id: 'my-year', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Year in review' })),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Your hours, top shows and top movies, from SignalBox, Plex and Jellyfin. Nobody else can see this page.' }),
    h('a', { class: 'btn', href: '#/year', text: 'See your year' }));
}

/** A line at the top of the dashboard around New Year. The server says when, and whether there's enough to look at. */
async function yearBanner(before) {
  if (![0, 11].includes(new Date().getMonth())) return;
  let d;
  try { d = await api('/me/year/banner'); } catch { return; }
  if (!d.show || !before.isConnected) return;
  const el = h('section', { class: 'card yr-banner', id: 'year-banner', 'aria-label': 'Year in review' },
    h('div', { class: 'grow' }, h('b', { text: `Your ${d.year} in review` }), h('span', { class: 'muted', text: `You watched ${plural(d.hours, 'hour')} of movies and shows. See what you spent them on.` })),
    h('a', { class: 'btn primary small', href: `#/year?year=${d.year}`, text: 'Take a look' }),
    h('button', { class: 'btn small ghost', type: 'button', text: 'Hide', onclick: async () => {
      el.remove();
      try { await api('/me/year/hide', { method: 'POST', body: { year: d.year } }); toast('Hidden', 'Your year is still under Account.'); } catch (err) { toast('Couldn\'t hide it', err.message, 'err'); }
    } }));
  before.before(el);
}

async function renderYear(q) {
  const main = loadingPage('/account');
  document.title = 'Year in review · SignalBox';
  const get = (year) => api(`/me/year${/^\d{4}$/.test(year || '') ? `?year=${year}` : ''}`);
  let d;
  try { d = await get(q.get('year')); } catch (err) { if (main.isConnected) failedPage(main, err, '#/account', 'Back to your account'); return; }
  if (!main.isConnected) return;
  paintYear(main, d);
  // A long history in Plex or Jellyfin takes a while to read. Each of these waits on the server for a few seconds.
  for (let i = 0; d.pending && i < 60; i++) {
    try { d = await get(String(d.year)); } catch { return; }
    if (!main.isConnected) return;
    if (!d.pending) paintYear(main, d);
  }
}
function paintYear(main, d) {
  const tabs = d.years.length > 1 ? h('nav', { class: 'seg small yr-years', 'aria-label': 'Year' }, d.years.map((y) => h('a', { href: `#/year?year=${y}`, 'aria-current': y === d.year ? 'page' : null, text: String(y) }))) : null;
  const month = (m, style) => new Date(d.year, m - 1, 15).toLocaleDateString(undefined, { month: style });
  const time = (sec) => (sec < 36000 ? hoursMin(sec) : `${Math.round(sec / 3600)} h`);
  const howMany = (x) => (x.kind === 'show' ? (x.count ? plural(x.count, 'episode') : null) : x.count > 1 ? `Watched ${x.count} times` : x.count ? null : 'Not finished');
  const top = (title, list) => (list.length ? h('section', { class: 'card', 'aria-label': title }, h('div', { class: 'card-head' }, h('h2', { text: title })),
    h('ol', { class: 'yr-top' }, list.map((x, i) => h('li', null, maybeLink(x.id ? `#/${x.kind}/${x.id}` : null, { class: 'yr-row' },
      h('span', { class: 'yr-n', 'aria-hidden': 'true', text: String(i + 1) }), poster(x.poster, x.title, 'sm'),
      h('span', { class: 'grow' }, h('b', { text: x.title }), h('span', { class: 'meta', text: [x.year, howMany(x), time(x.sec)].filter(Boolean).join(' · ') }))))))) : null);
  const most = Math.max(1, ...d.months.map((x) => x.sec));
  const best = d.months.find((x) => x.sec === most);
  const fact = (label, value, sub) => h('div', { class: 'yr-fact' }, h('span', { class: 'lbl', text: label }), h('b', { text: value }), sub ? h('span', { class: 'meta', text: sub }) : null);
  const added = [d.added.movies ? plural(d.added.movies, 'movie') : '', d.added.shows ? plural(d.added.shows, 'show') : ''].filter(Boolean);
  const bits = [added.length ? fact('Added to the library', added[0], added[1] ? `and ${added[1]}` : '') : null, d.day ? fact('Biggest day', d.day.date, time(d.day.sec)) : null, d.streak ? fact('Longest streak', `${d.streak} days`, 'in a row') : null, d.screen ? fact('Mostly on', d.screen) : null].filter(Boolean);
  const [big, unit] = d.sec < 3600 ? [Math.round(d.sec / 60), 'minute'] : [d.sec < 36000 ? d.hours : Math.round(d.sec / 3600), 'hour'];
  clear(main,
    h('a', { class: 'lbl back', href: '#/account', text: '← Account' }),
    h('section', { class: 'yr-hero' },
      h('p', { class: 'lbl', text: '// Year in review' }),
      h('h1', null, 'Your ', h('span', { class: 'glow', text: String(d.year) }), d.final ? null : ' so far'), tabs),
    d.pending ? h('p', { class: 'muted yr-wait', role: 'status' }, 'Still reading your history from Plex and Jellyfin. This page fills in by itself.') : null,
    !d.plays ? h('section', { class: 'card empty' }, h('b', { text: d.final ? `Nothing counted in ${d.year}` : 'Nothing here yet' }),
      `${d.note ? `${d.note} ` : ''}${d.final ? '' : 'Play a movie or an episode and it\'ll show up here.'}`)
      : [h('section', { class: 'card yr-sum' },
        h('p', { class: 'yr-big' }, h('b', { text: big.toLocaleString() }), h('span', { text: `${unit}${big === 1 ? '' : 's'} watched` })),
        h('div', { class: 'stats' }, statBox(d.movies, d.movies === 1 ? 'movie finished' : 'movies finished'), statBox(d.episodes, d.episodes === 1 ? 'episode finished' : 'episodes finished'), statBox(d.shows, d.shows === 1 ? 'show' : 'shows')),
        d.note ? h('p', { class: 'muted yr-note', text: d.note }) : null),
      h('div', { class: 'yr-cols' }, top('Top shows', d.topShows), top('Top movies', d.topMovies)),
      d.months.length ? h('section', { class: 'card', 'aria-label': 'Month by month' }, h('div', { class: 'card-head' }, h('h2', { text: 'Month by month' }), best ? h('span', { class: 'lbl', text: `Most in ${month(best.month, 'long')}` }) : null),
        h('div', { class: 'week-bars yr-bars', role: 'img', 'aria-label': d.months.map((x) => `${month(x.month, 'long')}: ${time(x.sec)}`).join(', ') },
          d.months.map((x) => h('div', { class: 'wb', title: `${month(x.month, 'long')}: ${time(x.sec)}` }, h('i', { style: `height:${Math.round((x.sec / most) * 100)}%` }), h('span', { text: month(x.month, 'short').slice(0, 3) }))))) : null,
      null],
    bits.length ? h('div', { class: 'yr-facts' }, bits) : null,
    h('p', { class: 'meta yr-foot', text: d.about }));
}

/** Their name, as everyone here sees it. The username they sign in with stays the same. */
function nameCard() {
  const card = (...rest) => h('section', { class: 'card', id: 'my-name', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Name' })), ...rest);
  if (S.me.canRename === false) return card(h('p', { class: 'muted', text: S.me.nameLocked ? 'An admin set your name, so only an admin can change it.' : 'This is a shared demo account, so its name can\'t be changed.' }));
  const out = h('div', { role: 'status' });
  const name = h('input', { class: 'input', type: 'text', maxlength: 40, required: true, autocomplete: 'name', value: S.me.displayName });
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save name' });
  const form = h('form', { class: 'stack', style: 'max-width:420px' },
    h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Your name' }), name, h('p', { class: 'hint', text: `Shown on your profile and next to your requests. You still sign in as “${S.me.username}”.` })),
    out, h('div', { class: 'btns' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(save, true, 'Saving…');
    try {
      S.me.displayName = (await api('/me/name', { method: 'POST', body: { name: name.value } })).displayName;
      name.value = S.me.displayName;
      showMe();
      // The first choice there is the first letter of their name
      const pics = document.getElementById('my-picture');
      if (pics) pics.replaceWith(avatarCard());
      msg(out, 'Saved. Your TVs show it the next time they open.', 'ok');
    } catch (err) { msg(out, err.message); }
    busy(save, false, 'Save name');
  });
  return card(form);
}

/** Their profile picture: shown on the TV's Who's watching screen, the header and requests. */
function avatarCard() {
  const out = h('div');
  const pics = h('div', { class: 'pics' });
  const bgs = h('div', { class: 'pics bgs' });
  const send = async (body) => {
    try {
      const r = await api('/me/avatar', { method: 'POST', body });
      S.me.avatar = r.avatar || null;
      S.me.avatarBg = r.avatarBg || null;
      paint();
      out.textContent = '';
      showMe();
      if (body.avatar) for (const el of [pics.querySelector('[aria-pressed="true"]'), document.querySelector('header .me'), document.querySelector('.acct-top .avatar')]) movePic(el);
    } catch (err) { msg(out, err.message); }
  };
  // The pictures are drawn on the colour picked below, so they show how they'll look
  const paint = () => {
    const bg = S.me.avatarBg || null;
    clear(pics, [
      h('button', { class: 'pic-pick none', type: 'button', 'aria-label': 'Just my first letter', title: 'Just my first letter', 'aria-pressed': String(!S.me.avatar), onclick: () => send({ avatar: '' }) }, avatar(S.me.displayName, S.me.color, 56, null, bg)),
      ...AVATARS.map((id) => h('button', { class: 'pic-pick', type: 'button', 'data-pic': id, 'aria-label': id[0].toUpperCase() + id.slice(1), 'aria-pressed': String(S.me.avatar === id), onclick: () => send({ avatar: id }) }, avatar('', '', 56, id, bg))),
    ]);
    clear(bgs, [
      h('button', { class: 'pic-pick bg-own', type: 'button', 'aria-label': 'Each picture\'s own color', title: 'Each picture\'s own color', 'aria-pressed': String(!bg), onclick: () => send({ bg: '' }) }, h('span', { class: 'bg-dot own' })),
      ...AVATAR_BGS.map(([id, name]) => h('button', { class: 'pic-pick', type: 'button', 'data-bg': id, 'aria-label': `${name} background`, title: name, 'aria-pressed': String(bg === id), onclick: () => send({ bg: id }) }, h('span', { class: 'bg-dot', style: `background:${bgCss(id)}` }))),
    ]);
  };
  paint();
  return h('section', { class: 'card', id: 'my-picture', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Profile picture' })),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Shown when someone picks a profile on a shared TV, and next to your requests. The first one is just the first letter of your name.' }), pics,
    h('div', { class: 'lbl', style: 'margin:18px 0 10px', text: 'Background color' }), bgs, out);
}

/** A row of choices where a tap shows it and saves it, and puts the old one back if saving fails. */
function lookPicks(cls, out, list, cur, set, save) {
  const picks = list.map(([id, ...inside]) => h('button', { class: cls, type: 'button', 'data-pick': id, onclick: async () => {
    const before = cur();
    const show = (v) => { set(v); picks.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pick === v))); };
    show(id);
    try { await save(id); clear(out); } catch (err) { show(before); msg(out, err.message); }
  } }, inside));
  picks.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pick === cur())));
  return picks;
}
const themePicks = (out) => h('div', { class: 'themes' }, lookPicks('theme-pick', out, THEMES.map(([id, name, color]) => [id, h('span', { class: 'theme-dot', style: `color:${color}` }), h('span', { text: name })]),
  () => document.documentElement.dataset.theme || 'cyan', setTheme, (theme) => api('/me/theme', { method: 'POST', body: { theme } })));
const letterPicks = (out) => h('div', { class: 'letters' }, lookPicks('theme-pick letter-pick', out, LETTERS.map(([id, name, about]) => [id, h('span', { class: `sample as-${id}`, 'aria-hidden': 'true', text: 'Now playing' }), h('b', { text: name }), h('small', { class: 'muted', text: about })]),
  () => document.documentElement.dataset.letters, setLetters, (letters) => api('/me/letters', { method: 'POST', body: { letters } })));

function themeCard() {
  const out = h('div');
  return h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Theme' })),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Pick the color SignalBox uses for you. Your TVs follow it too.' }), themePicks(out), out);
}

function lettersCard() {
  const out = h('div');
  return h('section', { class: 'card', id: 'letters-card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Lettering' })),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'How buttons, labels and numbers are written. This is for the web app; your TVs stay as they are.' }), letterPicks(out), out);
}

/* ================= Stage 2: shared bits ================= */

const SVG = 'http://www.w3.org/2000/svg';
const ICON = {
  bell: 'M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.1-1.6-5.6-4.5-6.3V4a1.5 1.5 0 0 0-3 0v.7C7.6 5.4 6 7.9 6 11v5l-2 2v1h16v-1z',
  play: 'M8 5.5v13l11-6.5z', pause: 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z',
  full: 'M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z',
  vol: 'M4 9h4l5-4v14l-5-4H4zM16 8.5a5 5 0 0 1 0 7l-1.4-1.4a3 3 0 0 0 0-4.2zM18.5 6a8.5 8.5 0 0 1 0 12l-1.4-1.4a6.5 6.5 0 0 0 0-9.2z',
  mute: 'M4 9h4l5-4v14l-5-4H4zM16 9.4l1.4-1.4 2.1 2.1 2.1-2.1 1.4 1.4-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1L16 14l2.1-2.1z',
  prevch: 'M6 5h2.5v14H6zM19 5.5v13L9.5 12z', nextch: 'M15.5 5H18v14h-2.5zM5 5.5v13l9.5-6.5z',
  back: 'M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z', fwd: 'M8.6 5.4 10 4l8 8-8 8-1.4-1.4 6.6-6.6z',
  home: 'M12 3 2 11.5h3V20h5.5v-5.5h3V20H19v-8.5h3z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  book: 'M6 2h13v16H7.5a1.5 1.5 0 0 0 0 3H19v1H7.5A3.5 3.5 0 0 1 4 18.5V4a2 2 0 0 1 2-2z',
  list: 'M4 5h2.5v2.5H4zM9 5h11v2.5H9zM4 10.75h2.5v2.5H4zM9 10.75h11v2.5H9zM4 16.5h2.5V19H4zM9 16.5h11V19H9z',
  down: 'M10.75 3h2.5v9.5l3.6-3.6 1.8 1.8L12 17.3l-6.65-6.6 1.8-1.8 3.6 3.6zM4 19h16v2.5H4z',
  pencil: 'M4 16.8V20h3.2L17.6 9.6l-3.2-3.2zM15.6 5.2l3.2 3.2 1.5-1.5a1 1 0 0 0 0-1.4l-1.8-1.8a1 1 0 0 0-1.4 0z',
  gear: 'M4 5.75h9v2.5H4zM17.5 5.75H20v2.5h-2.5zM13.75 3.5h2.5v7h-2.5zM4 15.75h2.5v2.5H4zM11 15.75h9v2.5h-9zM7.75 13.5h2.5v7h-2.5z',
  person: 'M12 3a4.25 4.25 0 1 1 0 8.5A4.25 4.25 0 0 1 12 3zM3.5 21a8.5 8.5 0 0 1 17 0z',
  tv: 'M3 5h18v12H3zM5 7v8h14V7zM8 19h8v2H8z',
  power: 'M10.9 3h2.2v9h-2.2zM7.1 5.4l1.3 1.8a6.3 6.3 0 1 0 7.2 0l1.3-1.8a8.5 8.5 0 1 1-9.8 0z',
  remote: 'M9 2h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm3 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm-2.5 7.5v2h2v-2zm3 0v2h2v-2zm-3 3.5v2h2v-2zm3 0v2h2v-2z',
  rew: 'M11.5 5.5v13L3 12zM20.5 5.5v13L12 12z', ff: 'M12.5 5.5v13L21 12zM3.5 5.5v13L12 12z',
  voldown: 'M4 9h4l5-4v14l-5-4H4zM15.5 11h6v2h-6z', volup: 'M4 9h4l5-4v14l-5-4H4zM15.5 11h2V9h2v2h2v2h-2v2h-2v-2h-2z',
  up: 'M12 8l7 7-1.6 1.6L12 11.2l-5.4 5.4L5 15z', dn: 'M12 16l-7-7 1.6-1.6L12 12.8l5.4-5.4L19 9z',
  moon: 'M12.1 3a9 9 0 1 0 8.9 11.2A7.2 7.2 0 0 1 12.1 3z',
  cast: 'M3 4h18v15h-7v-2h5V6H5v3H3zM3 11a10 10 0 0 1 10 10h-2a8 8 0 0 0-8-8zM3 15a6 6 0 0 1 6 6H7a4 4 0 0 0-4-4zM3 19a2 2 0 0 1 2 2H3z',
  airplay: 'M3 4h18v12h-3.5l-1.6-2H19V6H5v8h2.1l-1.6 2H3zM12 13l6 8H6z',
  heart: 'M12 20.6 4.1 12.9a5.1 5.1 0 0 1 7.2-7.2l.7.7.7-.7a5.1 5.1 0 0 1 7.2 7.2z',
  heartline: 'M12 20.6 4.1 12.9a5.1 5.1 0 0 1 7.2-7.2l.7.7.7-.7a5.1 5.1 0 0 1 7.2 7.2zM12 17.4l6.4-6.2a2.8 2.8 0 0 0-4-4L12 9.7 9.6 7.2a2.8 2.8 0 0 0-4 4z',
  archive: 'M3 4h18v5H3zM4.5 10.5h15V20h-15zM9 12.5v2.2h6v-2.2z', unarchive: 'M3 4h18v5H3zM4.5 10.5h15V20h-15zM12 11.8l-3.4 3.4h2.3v3h2.2v-3h2.3z',
  upload: 'M10.75 17.3V7.8l-3.6 3.6-1.8-1.8L12 3l6.65 6.6-1.8 1.8-3.6-3.6v9.5zM4 19h16v2.5H4z', albumadd: 'M3 5h9.5v2.5h-7v11h11V13H19v8H3zM16 3h2.5v3.5H22V9h-3.5v3.5H16V9h-3.5V6.5H16z',
  photo: 'M3 5h18v14H3zM5 7v10h14V7zM6.5 15.5l3.5-4.5 2.6 3.1 1.9-2.1 3 3.5zM15.5 8a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
  music: 'M9 3h11v12.5a3.5 3.5 0 1 1-2-3.2V7h-7v10.5a3.5 3.5 0 1 1-2-3.2z',
  saved: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 3v14h10V5zM11 7h2v5h2.5L12 15.5 8.5 12H11z',
  plus: 'M10.75 4h2.5v6.75H20v2.5h-6.75V20h-2.5v-6.75H4v-2.5h6.75z',
  search: 'M10.5 3a7.5 7.5 0 0 1 6 12l4.75 4.75-1.75 1.75-4.75-4.75A7.5 7.5 0 1 1 10.5 3zm0 2.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10z',
  check: 'M9.5 16.2 5.3 12l-1.8 1.8 6 6L20.5 8.8 18.7 7z',
  lock: 'M12 2.5a4.75 4.75 0 0 0-4.75 4.75V10H5.5v11.5h13V10h-1.75V7.25A4.75 4.75 0 0 0 12 2.5zm-2.4 7.5V7.25a2.4 2.4 0 0 1 4.8 0V10z',
  trash: 'M9 3h6l1 1.5h4V7H4V4.5h4zM5.5 8.5h13L17.6 21H6.4zM9.25 11v7.5h1.5V11zM13.25 11v7.5h1.5V11z', top: 'M4 3h16v2.5H4zM12 7l6.65 6.6-1.8 1.8-3.6-3.6V21h-2.5v-9.2l-3.6 3.6-1.8-1.8z',
  more: 'M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z',
  playlist: 'M3 5h12v2.3H3zM3 10h12v2.3H3zM3 15h7.5v2.3H3zM16.85 12.5h2.3v3.35h3.35v2.3h-3.35v3.35h-2.3v-3.35H13.5v-2.3h3.35z',
  together: 'M8.5 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM16 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM2 19.5a6.5 6.5 0 0 1 13 0zM16.7 19.5a8 8 0 0 0-2.1-5.6A5.5 5.5 0 0 1 22 19.5z',
  shuffle: 'M16 4.4 20.6 8 16 11.6V9.15h-1.5L8.3 17.2H3v-2.3h4.2L13.4 6.85H16zM3 6.85h5.3l1.9 2.5-1.45 1.85L7.2 9.15H3zM13.4 17.2l-2.1-2.75 1.45-1.85 1.75 2.3H16v-2.45L20.6 16 16 19.65V17.2z',
  restart: 'M12 4a8 8 0 1 1-7.9 9.3h2.05A6 6 0 1 0 7.76 7.76L10.5 10.5H3.5v-7l2.85 2.85A7.96 7.96 0 0 1 12 4z',
  trailer: 'M4 10h16v8.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM3.4 8.6 2.9 6.7a1.5 1.5 0 0 1 1.05-1.84l12.6-3.37a1.5 1.5 0 0 1 1.84 1.06l.5 1.9zM6.6 4.7l3.2 2.9 2.4-.65-3.2-2.9zM12.4 3.15l3.2 2.9 2.4-.65-3.2-2.9z',
  star: 'M12 2.8l2.83 5.74 6.33.92-4.58 4.46 1.08 6.3L12 17.24l-5.66 2.98 1.08-6.3-4.58-4.46 6.33-.92z',
  marked: 'M7 3h10a1.5 1.5 0 0 1 1.5 1.5V21.5L12 17.4 5.5 21.5V4.5A1.5 1.5 0 0 1 7 3z',
  bookmark: 'M7 3h10a1.5 1.5 0 0 1 1.5 1.5V21.5L12 17.4 5.5 21.5V4.5A1.5 1.5 0 0 1 7 3zm.5 2v12.9L12 15l4.5 2.9V5z',
  checked: 'M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 0 1 0-19zm5 6.2-1.4-1.4-5.1 5.1-2.6-2.6L6.5 11.2l4 4z', close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z',
};
function icon(name) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', ICON[name]);
  if (['lock', 'remote', 'trailer', 'checked', 'trash', 'heartline', 'archive', 'unarchive'].includes(name)) p.setAttribute('fill-rule', 'evenodd');
  s.append(p);
  return s;
}

/** A page button like Plex's: just its icon until it's hovered or focused, then its words slide out.
 *  The words are its accessible name too, so screen readers always hear them. */
function ibtn(tag, ic, label, attrs = {}) {
  const b = h(tag, { ...attrs, class: `btn big ib${attrs.class ? ` ${attrs.class}` : ''}`, 'aria-label': label }, icon(ic), h('span', { class: 'bl', 'aria-hidden': 'true', text: label }));
  if (tag === 'button' && !attrs.type) b.type = 'button';
  return b;
}
const clock = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`;
};
const hoursMin = (sec) => { const m = Math.round((sec || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
function setRange(r, pct, buffered) {
  r.style.setProperty('--p', `${Math.max(0, Math.min(100, pct || 0))}%`);
  if (buffered != null) r.style.setProperty('--b', `${Math.max(0, Math.min(100, buffered))}%`);
}
/** What the stats card calls this device (SCREENS in src/stats.js) */
function thisScreen() {
  const ua = navigator.userAgent;
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (isIos()) return 'iPad'; // an iPad says it's a Mac
  return (/Android|Windows|Macintosh|Linux/.exec(ua) || [''])[0].replace('intosh', '');
}
function saveProgress(key, pos, dur, keepalive = false, extra = {}) {
  if (!S.me || !dur) return Promise.resolve();
  return fetch('/api/progress', { method: 'POST', keepalive, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ key, pos, dur, on: thisScreen(), ...extra }) }).catch(() => {});
}
S.cleanup = [];
function onLeave(fn) { S.cleanup.push(fn); }

function pcard(href, src, title, sub, opts = {}) {
  const wrap = h('div', { class: 'pwrap' }, poster(src, title, `lg${opts.book ? ' book' : ''}`, opts.fallback));
  if (opts.pct > 0 && opts.pct < 100) {
    const fill = h('i', { style: `width:${opts.pct}%` });
    catchUp(fill, href, opts.pct);
    wrap.append(h('div', { class: 'pbar' }, fill));
  }
  if (opts.done) wrap.append(h('span', { class: 'seen', 'aria-label': 'Finished', text: '✓' }));
  if (opts.badge) wrap.append(h('span', { class: `ebadge${opts.badgeOk ? ' ok' : ''}`, title: opts.badgeLabel || null, text: opts.badge }));
  const a = h('a', { class: 'pcard', href }, wrap, h('div', { class: 't', text: title }), sub ? h('div', { class: 'd', text: sub }) : null);
  // A round play button over the poster (opts.play = where it goes), next to the card so links don't nest
  if (!opts.play) return a;
  return h('div', { class: 'pcard-x' }, a, h('div', { class: 'pov' }, h('a', { class: 'pplay', href: opts.play, 'aria-label': `Play ${title}`, title: 'Play from where you left off', text: '▶' })));
}

/* ================= Library ================= */

function renderLibrary(q) {
  document.title = 'Library · SignalBox';
  const c = S.connected;
  const tabs = [c.radarr && c.sonarr ? ['all', 'All', ['radarr', 'sonarr']] : null, c.radarr ? ['movies', 'Movies', ['radarr']] : null, c.sonarr ? ['shows', 'Shows', ['sonarr']] : null,
    ['categories', 'Categories', []], c.radarr ? ['collections', 'Collections', []] : null, c.radarr || c.sonarr ? ['playlists', 'Playlists', []] : null].filter((t) => t && (c.radarr || c.sonarr));
  const LISTS = ['categories', 'collections', 'playlists']; // these are lists of lists: no sorting, and nothing missing
  let tab = tabs.some(([k]) => k === q.get('tab')) ? q.get('tab') : (tabs[0] || [])[0];
  let cat = q.get('cat') || ''; // only this category
  let swap = false; // another tab was picked: the new list fades in
  const faded = () => { if (swap) swapIn(grid, showing); swap = false; };
  const h1 = h('h1', { text: 'Library' });
  const main = shell('/library', h('div', { class: 'title-row' }, h1, h('span', { class: 'lbl', id: 'lib-count' })));
  togetherStrip(main);
  if (!tabs.length) {
    add(main, h('section', { class: 'card empty' }, h('b', { text: 'Nothing to show yet' }), S.me.role === 'admin' ? h('span', null, 'Connect Radarr or Sonarr in ', h('a', { href: '#/settings/services', text: 'Settings → Services' }), '.') : 'Ask your admin to connect Radarr and Sonarr.'));
    return;
  }
  const cw = h('section', { class: 'card', style: 'margin-bottom:24px', hidden: true }, h('div', { class: 'card-head' }, h('h2', { text: 'Continue watching' })), h('div', { class: 'row-scroll', id: 'cw' }));
  const forYou = h('section', { class: 'card', style: 'margin-bottom:24px', hidden: true, 'aria-label': 'Picked for you' }, h('div', { class: 'card-head' }, h('h2', { text: 'Picked for you' })), h('div', { class: 'row-scroll picks' }));
  const segBtns = tabs.map(([k, label, ids]) => h('button', { type: 'button', class: 'seg-logo-btn', 'aria-pressed': k === tab ? 'true' : 'false', onclick: () => { swap = tab !== k; tab = k; if (LISTS.includes(k)) cat = ''; segBtns.forEach((b, i) => b.setAttribute('aria-pressed', tabs[i][0] === tab ? 'true' : 'false')); syncUrl(); load(true); } }, ids.length ? h('span', { class: 'seg-logos', 'aria-hidden': 'true' }, logoRow(ids)) : null, h('span', { text: label })));
  let status = ['ondisk', 'partial', 'missing'].includes(q.get('status')) ? q.get('status') : 'ondisk';
  const STATUS_LABEL = { ondisk: 'On disk', partial: 'Partial', missing: 'Missing' };
  const statusBtns = Object.entries(STATUS_LABEL).map(([k, label]) => h('button', { type: 'button', 'aria-pressed': k === status ? 'true' : 'false', 'data-status': k, onclick: () => {
    swap = status !== k;
    status = k;
    statusBtns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.status === k ? 'true' : 'false'));
    syncUrl();
    load(true);
  } }, h('span', { text: label }), h('span', { class: 'n' })));
  const was = (S.back && placeNow().lib) || null; // coming back from a title: the same filter, and as many posters as you'd opened
  const filter = h('input', { class: 'input', type: 'search', placeholder: 'Filter by title', 'aria-label': 'Filter by title', value: was ? was.filter : '' });
  const sort = h('select', { class: 'input', 'aria-label': 'Sort' }, h('option', { value: 'added', text: 'Recently added' }), h('option', { value: 'title', text: 'A–Z' }), h('option', { value: 'size', text: 'Biggest first' }));
  if (q.get('sort') === 'size' || q.get('sort') === 'title') sort.value = q.get('sort');
  const catSel = h('select', { class: 'input lib-cat', 'aria-label': 'Category' }, h('option', { value: '', text: 'All categories' }));
  let cats = [];
  const grid = h('div', { class: 'pgrid' });
  const more = h('button', { class: 'btn', type: 'button', text: 'Show more', hidden: true, style: 'margin:24px auto 0;display:flex' });
  const showing = h('p', { class: 'lbl', id: 'lib-showing', style: 'margin:-6px 0 14px' });
  const counts = h('div', { class: 'seg counts', role: 'group', 'aria-label': 'On disk, partial or missing' }, statusBtns);
  const newList = h('button', { class: 'btn', type: 'button', text: 'New playlist', hidden: true, onclick: async () => { const id = await newPlaylist(); if (id) location.hash = `#/playlist/${id}`; } });
  const cwBox = h('div', null, cw, forYou);
  add(main, cwBox, h('div', { class: 'toolbar lib-tools' }, tabs.length > 1 ? h('div', { class: 'seg libtabs', role: 'group', 'aria-label': 'What to show' }, segBtns) : null, counts, filter, catSel, sort, newList), showing, grid, more);
  const place = placeNow();
  let offset = 0;
  let seq = 0;
  let deb;
  filter.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => load(true), 300); });
  sort.addEventListener('change', () => { syncUrl(); load(true); });
  catSel.addEventListener('change', () => { cat = catSel.value; paintCat(); syncUrl(); load(true); });
  more.addEventListener('click', () => load(false));
  /** The categories to pick from, for the tab they're on. The one they're in stays, even with nothing in it here. */
  let catTab = '';
  async function fillCats() {
    if (catTab === tab) return;
    const mine = catTab = tab;
    try { const d = await api(`/categories?tab=${mine}`); if (mine !== catTab) return; cats = d.items; } catch { catTab = ''; return; }
    clear(catSel, h('option', { value: '', text: 'All categories' }), cats.map((x) => h('option', { value: x.id, text: `${x.title} (${x.count})` })),
      cat && !cats.some((x) => x.id === cat) ? h('option', { value: cat, text: catName || cat.replace(/-/g, ' ') }) : null);
    paintCat();
  }
  let catName = '';
  function paintCat() {
    const x = cats.find((y) => y.id === cat);
    if (x) catName = x.title;
    catSel.value = cat;
    const on = cat && catName && !LISTS.includes(tab);
    h1.textContent = on ? catName : 'Library';
    document.title = `${on ? `${catName} · ` : ''}Library · SignalBox`;
  }
  function syncUrl() { setHash(`#/library?tab=${tab}${LISTS.includes(tab) ? '' : `${status !== 'ondisk' ? `&status=${status}` : ''}${sort.value !== 'added' ? `&sort=${sort.value}` : ''}${cat ? `&cat=${encodeURIComponent(cat)}` : ''}`}`); }
  async function loadLists(my, again = false) {
    const what = tab;
    if (!again) clear(grid, h('p', { class: 'muted' }, rolling(), ' Loading…'));
    more.hidden = true;
    let d;
    try { d = await api(`/${what}`); } catch (err) { if (my === seq) { clear(grid, h('p', { class: 'err-line', text: err.message })); showing.textContent = ''; } return; }
    if (my !== seq) return;
    const term = filter.value.trim().toLowerCase();
    const items = d.items.filter((x) => x.title.toLowerCase().includes(term));
    const countEl = document.getElementById('lib-count');
    if (countEl) countEl.textContent = what === 'categories' ? `${d.items.length} ${d.items.length === 1 ? 'category' : 'categories'}` : plural(d.items.length, what.slice(0, -1));
    showing.textContent = '';
    place.lib = { filter: filter.value, shown: 0 };
    clear(grid, items.length ? items.map(what === 'playlists' ? playlistCard : what === 'categories' ? categoryCard : collectionTile)
      : h('p', { class: 'muted', text: term ? 'Nothing matches that.' : what === 'categories' ? 'No categories yet. They show up once you have movies or shows.' : what === 'playlists' ? 'You don\'t have a playlist yet. Make one here, or use Add to playlist on any movie, show or episode.' : 'No collections yet. When you have two or more movies from the same series, they show up here together.' }));
    faded();
    // A big library's first look at what its shows are about takes a while: show what else turned up
    if (d.loading) setTimeout(() => { if (my === seq && main.isConnected && !document.hidden) loadLists(my, true); }, 4000);
  }
  async function load(reset) {
    const my = ++seq;
    const lists = LISTS.includes(tab);
    counts.hidden = lists; sort.hidden = lists; cwBox.hidden = lists || !!cat; catSel.hidden = lists; newList.hidden = tab !== 'playlists';
    paintCat();
    if (lists) return loadLists(my);
    fillCats();
    if (reset) { offset = 0; clear(grid, h('p', { class: 'muted' }, rolling(), ' Loading…')); }
    let d;
    try { d = await api(`/library/${tab}?${new URLSearchParams({ q: filter.value.trim(), sort: sort.value, offset: String(offset), limit: '60', status, ...(cat ? { cat } : {}) })}`); } catch (err) { clear(grid, h('p', { class: 'err-line', text: err.message })); return; }
    if (my !== seq) return;
    if (reset) clear(grid);
    const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
    const countEl = document.getElementById('lib-count'); // gone if they already left the page
    if (status === 'ondisk' && countEl) countEl.textContent = tab === 'all' ? `${n(d.movies, 'movie')} · ${n(d.shows, 'show')}` : n(d.total, tab === 'movies' ? 'movie' : 'show');
    if (d.counts) statusBtns.forEach((b) => { b.querySelector('.n').textContent = d.counts[b.dataset.status]; b.hidden = b.dataset.status === 'partial' && tab === 'movies'; });
    const empty = { ondisk: `No ${tab === 'all' ? 'movies or shows' : tab} with files yet.`, partial: 'No shows are missing episodes. Everything that has started is complete.', missing: 'Nothing is missing. Everything Radarr and Sonarr track has files.' };
    if (!d.items.length && reset) grid.append(h('p', { class: 'muted', text: filter.value ? 'Nothing matches that.' : cat ? 'Nothing in this category here.' : empty[status] }));
    add(grid, d.items.map(libCard));
    faded();
    offset = d.offset + d.items.length;
    more.hidden = offset >= d.total;
    place.lib = { filter: filter.value, shown: offset };
    showing.textContent = d.total ? `Showing ${offset} of ${d.total}${d.sizeTotal ? ` · ${fmtBytes(d.sizeTotal)} on disk` : ''}` : '';
  }
  load(true).then(async () => { while (was && offset < was.shown && !more.hidden && main.isConnected) { const n = offset; await load(false); if (offset === n) break; } });
  paintContinue(cw);
  paintPicks(forYou);
  /** A poster in the grid: shows get an episode badge (70/110), and seasons and size underneath. */
  function libCard(it) {
    const kind = it.kind || (tab === 'movies' ? 'movie' : 'show');
    if (kind === 'movie') {
      return pcard(`#/movie/${it.id}`, it.poster, it.title, [it.year, it.hasFile === false ? 'Not on disk' : it.size ? fmtBytes(it.size) : null].filter(Boolean).join(' · '),
        { pct: it.progress ? it.progress.pct : 0, done: it.progress && it.progress.done });
    }
    const whole = it.wanted > 0 && it.episodes >= it.wanted;
    return pcard(`#/show/${it.id}`, it.poster, it.title, [it.seasons ? plural(it.seasons, 'season') : it.episodes ? null : 'Not on disk', it.size ? fmtBytes(it.size) : null].filter(Boolean).join(' · '),
      { badge: it.wanted ? `${it.episodes}/${it.wanted}` : it.episodes ? String(it.episodes) : null, badgeOk: whole, badgeLabel: `${it.episodes} of ${it.wanted || it.episodes} episodes on disk` });
  }
}

/** Things they're in the middle of. `only`: 'books' or 'podcasts' instead of movies and shows. */
async function paintContinue(section, only = '') {
  let d;
  try { d = await api('/continue'); } catch { return; }
  const list = section.querySelector('.row-scroll');
  const items = only ? (d.listening.items || []).filter((x) => !!x.podcast === (only === 'podcasts')) : (d.watching.items || []);
  if (!items.length) { section.hidden = true; return; }
  section.hidden = false;
  clear(list, items.map((it) => (only
    ? pcard(`#/book/${it.id}`, it.cover, it.title, `${it.pct}% · ${hoursMin(it.left)} left`, { pct: it.pct, book: true })
    // The card opens the movie or episode's page (like Plex); the play button on the poster picks up where you left off
    : pcard(it.kind === 'episode' ? `#/episode/${it.id}` : `#/movie/${it.id}`, it.poster, it.title, it.kind === 'episode' ? `${it.up ? 'Up next · ' : ''}${it.detail}` : `${hoursMin(it.left)} left`, { pct: it.pct, play: `#/watch/${it.kind}/${it.id}` }))));
}

/* ================= Movie, show and season pages (laid out like Plex, matching the TV app) ================= */

/** What the page says about converting: nothing when the file plays as it is, else a quiet chip that explains itself. */
function playHint(play) {
  if (play && play.container === 'mkv' && browserCaps().mkv === '0') play = { ...play, direct: 'no', reasons: ['This browser can\'t open MKV files', ...play.reasons.filter((r) => !/MKV/i.test(r))] };
  if (!play || play.direct === 'yes') return null;
  const browserSays = play.direct === 'maybe' && play.codecs.length ? document.createElement('video').canPlayType(`video/mp4; codecs="${play.codecs.join(',')}"`) : '';
  if (play.direct === 'maybe' && browserSays) return null; // this browser says it can
  const no = play.direct === 'no' || (play.direct === 'maybe' && play.codecs.length && !browserSays);
  if (S.canConvert) {
    return no
      ? { label: 'Converts while playing', kind: 'maybe', blocked: false, head: 'SignalBox converts this one while you watch', text: 'Your browser can\'t play the file as it is, so the server converts it on the fly. It starts a moment slower, and skipping far ahead takes a second.', reasons: play.reasons }
      : { label: 'May convert', kind: 'maybe', blocked: false, head: 'This might need converting in some browsers', text: 'If your browser can\'t play it as it is, SignalBox converts it automatically.', reasons: play.reasons };
  }
  return no
    ? { label: 'Won\'t play here', kind: 'no', blocked: true, head: 'This browser can\'t play this file as it is', text: 'Converting is turned off on this server. Play it in Jellyfin or Plex.', reasons: play.reasons }
    : { label: 'May not play here', kind: 'maybe', blocked: false, head: 'This file might not play in every browser', text: 'Give it a try. If it doesn\'t play, Jellyfin or Plex will.', reasons: play.reasons };
}

/** File chips: quality, what's inside, subtitles, size, and the converting chip (tap it for the why). */
function fileChips(f) {
  if (!f) return { el: null, blocked: false };
  const hint = playHint(f.play);
  const tipId = `tip-${Math.random().toString(36).slice(2, 8)}`;
  const tip = hint ? h('div', { class: `tipbox ${hint.kind}`, id: tipId, role: 'note', hidden: true },
    h('b', { text: hint.head }), h('span', { text: hint.text }), hint.reasons.length ? h('ul', null, hint.reasons.map((r) => h('li', { text: r }))) : null) : null;
  const chip = hint ? h('button', { type: 'button', class: `chip tip ${hint.kind}`, 'aria-expanded': 'false', 'aria-controls': tipId, title: `${hint.head}. Tap for details.`, onclick: () => {
    tip.hidden = !tip.hidden;
    chip.setAttribute('aria-expanded', tip.hidden ? 'false' : 'true');
  } }, hint.label, h('span', { class: 'i', 'aria-hidden': 'true', text: 'i' })) : null;
  return {
    blocked: !!(hint && hint.blocked),
    el: h('div', { class: 'dchips' },
      h('div', { class: 'chips' },
        f.quality ? h('span', { class: 'chip', text: f.quality }) : null,
        f.play.label ? h('span', { class: 'chip', text: f.play.label }) : null,
        f.subtitles ? h('span', { class: 'chip file-subs', text: subsLabel(f.subtitles) }) : null,
        f.size ? h('span', { class: 'chip', text: fmtBytes(f.size) }) : null,
        chip),
      tip),
  };
}

/** "English / English / English / Danish" → "Subs: ENG, DAN" (each language once, at most three, then "+2"). */
function subsLabel(raw) {
  const langs = [...new Map(String(raw).split('/').map((x) => x.trim()).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
  return `Subs: ${langs.slice(0, 3).join(', ')}${langs.length > 3 ? ` +${langs.length - 3}` : ''}`;
}

/** The big picture behind the top of the page, faded into the background on the left and bottom. */
function backdrop(fanart, fallback, short = false) {
  const src = [fanart, fallback].find((u) => u && SAFE_IMG.test(u));
  const box = h('div', { class: `dback${short ? ' short' : ''}${src && src !== fanart ? ' soft' : ''}`, 'aria-hidden': 'true' });
  if (src) {
    const img = h('img', { src, alt: '' });
    img.addEventListener('load', () => box.classList.add('in'));
    img.addEventListener('error', () => img.remove());
    box.append(img);
  }
  return box;
}

/** The admin's ⋯ menu: things that talk to Radarr/Sonarr. Members never get one. */
function adminMenu(items) {
  if (S.me.role !== 'admin') return null;
  items = items.filter(Boolean);
  if (!items.length) return null;
  const menuId = `menu-${Math.random().toString(36).slice(2, 8)}`;
  const btn = ibtn('button', 'more', 'More', { class: 'more', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': menuId });
  btn.setAttribute('aria-label', 'More actions');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); document.removeEventListener('keydown', esc); };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === 'Escape') { close(); btn.focus(); } };
  const menu = h('div', { class: 'menu', role: 'menu', id: menuId, hidden: true }, items.map((it) => (it.href
    ? h('a', { role: 'menuitem', href: it.href, target: '_blank', rel: 'noopener noreferrer', text: it.label, onclick: close })
    : it.run ? h('button', { role: 'menuitem', type: 'button', text: it.label, onclick: () => { close(); it.run(); } })
    : h('button', { role: 'menuitem', type: 'button', text: it.label, onclick: async (e) => {
      const b = e.currentTarget;
      busy(b, true);
      try { const r = await api(it.post, { method: 'POST', body: {} }); toast(r.message || 'Done', it.sub); close(); } catch (err) { toast('That didn\'t work', err.message, 'err'); } finally { busy(b, false, it.label); }
    } }))));
  btn.addEventListener('click', () => {
    if (!menu.hidden) return close();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', esc);
    const first = menu.querySelector('[role=menuitem]');
    if (first) first.focus();
  });
  onLeave(close);
  const wrap = h('div', { class: 'menu-wrap' }, btn, menu);
  return wrap;
}

const loadingPage = (active) => shell(active, h('p', { class: 'muted' }, rolling(), ' Loading…'));
const failedPage = (main, err, back, backText) => clear(main, h('section', { class: 'card empty' },
  h('b', { text: 'Couldn\'t open this' }), h('span', { class: 'muted', text: err.message }),
  h('div', { class: 'btns', style: 'justify-content:center;margin-top:10px' },
    h('button', { class: 'btn primary', type: 'button', text: 'Try again', onclick: () => route() }),
    h('a', { class: 'btn', href: back, text: backText }))));
const facts = (list) => h('div', { class: 'facts' }, list.filter(Boolean).map((x, i) => [i ? h('span', { class: 'sep', 'aria-hidden': 'true', text: '·' }) : null, x instanceof Node ? x : h('span', { text: String(x) })]));
/** A title's categories, each a link to everything else in it */
const catLinks = (x) => (x.categories && x.categories.length ? h('span', { class: 'catlinks' }, x.categories.map((c, i) => [i ? ', ' : null, h('a', { href: `#/library?cat=${encodeURIComponent(c.id)}`, text: c.title })])) : null);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function face(c) {
  const ph = h('div', { class: 'face', 'aria-hidden': 'true' });
  if (c.photo && SAFE_IMG.test(c.photo)) {
    const img = h('img', { src: c.photo, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => clear(ph, initials(c.name)));
    ph.append(img);
  } else ph.append(initials(c.name));
  return ph;
}
/** Someone in the Cast row: opens the page with everything else they're in */
function personCard(c) {
  return h(c.id ? 'a' : 'div', c.id ? { class: 'person', href: `#/person/${c.id}`, title: `More with ${c.name}` } : { class: 'person' },
    face(c), h('div', { class: 't', text: c.name }), c.role ? h('div', { class: 'd', text: c.role }) : null);
}

/** Someone from the cast: who they are, what they're in that you have, then the movies and shows you don't */
async function renderPerson(id) {
  const main = loadingPage('/library');
  let p;
  try { p = await api(`/person/${id}`); } catch (err) { if (main.isConnected) failedPage(main, err, '#/library', 'Back to Library'); return; }
  if (!main.isConnected) return; // they've gone to another page already
  document.title = `${p.name} · SignalBox`;
  const card = (x) => {
    const badge = x.hasFile ? null : x.libraryId ? 'Tracked' : x.listed ? 'On Watchlist' : null;
    return pcard(titleHref(x), x.poster, x.title, [x.year, x.role].filter(Boolean).join(' · '), { badge });
  };
  const part = (title, list) => (list.length ? h('section', { class: 'drow', 'aria-label': title }, h('h2', { class: 'lbl', text: title }), h('div', { class: 'pgrid' }, list.map(card))) : null);
  const bio = p.bio ? h('p', { class: 'pbio clip', text: p.bio }) : null;
  const more = h('button', { class: 'linkbtn', type: 'button', hidden: true, 'aria-expanded': 'false', text: 'Read more', onclick: () => {
    const open = !bio.classList.toggle('clip');
    more.textContent = open ? 'Show less' : 'Read more';
    more.setAttribute('aria-expanded', String(open));
  } });
  const none = !p.library.length && !p.movies.length && !p.shows.length;
  clear(main,
    h('a', { class: 'lbl back', href: '#/library', text: '← Back', onclick: (e) => { if (history.length > 1) { e.preventDefault(); history.back(); } } }),
    h('section', { class: 'phero', 'aria-label': p.name }, face(p),
      h('div', { class: 'grow' }, h('h1', { text: p.name }), facts(p.facts), bio, more)),
    p.note ? h('p', { class: 'muted', text: p.note }) : null,
    none ? h('p', { class: 'muted', text: 'Nothing else found for them.' }) : null,
    part('In your library', p.library), part('Movies', p.movies), part('Shows', p.shows));
  if (bio) more.hidden = bio.scrollHeight <= bio.clientHeight + 2;
}

/** Add to Watchlist on a movie or show that's in the library, to remember it for later. Pressing it again takes it off. */
function watchlistButton(kind, page) {
  const w = page.watchlist;
  if (!w || !w.extId) return null;
  const other = w.sources.map((x) => (x === 'plex' ? 'Plex' : 'Jellyfin')).join(' and ');
  const holder = h('span', { style: 'display:contents' });
  const paint = (refocus) => {
    const on = !!w.id || w.sources.length > 0;
    const label = w.id ? 'Remove from Watchlist' : on ? `On your ${other} watchlist` : 'Add to Watchlist';
    const b = ibtn('button', on ? 'marked' : 'bookmark', label, { class: on ? 'seen' : '' });
    b.addEventListener('click', async () => {
      if (on && !w.id) { toast(`It's on your ${other} watchlist`, `Take it off in ${other}, and it leaves your Watchlist here too.`); return; }
      b.disabled = true;
      try {
        if (w.id) {
          await api(`/list/${w.id}/remove`, { method: 'POST' });
          w.id = null;
          toast('Removed from your Watchlist', other ? `It's still on your ${other} watchlist, so it keeps showing there.` : page.title);
        } else {
          const d = await api('/list', { method: 'POST', body: { type: kind, extId: w.extId } });
          w.id = d.request.id;
          toast('Added to your Watchlist', page.title);
        }
        paint(true);
        if (w.id) answered(holder.firstChild);
      } catch (err) { toast('Couldn\'t change your Watchlist', err.message, 'err'); b.disabled = false; }
    });
    clear(holder, b);
    if (refocus) b.focus();
  };
  paint();
  return holder;
}

/** Five stars under a movie's or show's buttons. Pressing the one it has takes the rating off again. */
function starRow(kind, page) {
  const note = h('span', { class: 'hint' });
  const btns = [1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: 'star', 'aria-label': plural(n, 'star'), onclick: () => save(n === page.stars ? 0 : n) }, icon('star')));
  const el = h('div', { class: 'stars', role: 'group', 'aria-label': 'Your rating' }, btns, note);
  const paint = () => {
    btns.forEach((b, i) => { b.classList.toggle('on', i < page.stars); b.setAttribute('aria-pressed', i + 1 === page.stars ? 'true' : 'false'); });
    note.textContent = page.stars ? 'Your rating' : 'Rate it';
  };
  let busy_ = false;
  async function save(n) {
    if (busy_) return;
    busy_ = true;
    const was = page.stars;
    page.stars = n;
    paint();
    starsUp(btns, n);
    try {
      const r = await api(`/library/${kind}/${page.id}/rate`, { method: 'POST', body: { stars: n } });
      if (n >= 4 && !was && r.rated === 1) toast('Your first rating', 'Picked for you, in the Library and on your TVs, gets better the more you rate.');
    } catch (err) { page.stars = was; paint(); toast('Couldn\'t save your rating', err.message, 'err'); }
    busy_ = false;
  }
  paint();
  return el;
}

/** "Picked for you" in the Library, from their star ratings. Hidden until they've liked something. */
async function paintPicks(section) {
  let d;
  try { d = await api('/picks'); } catch { return; }
  section.hidden = !d.items.length;
  clear(section.querySelector('.row-scroll'), d.items.map((x) => pcard(`#/${x.kind}/${x.id}`, x.poster, x.title, x.why || [x.year, x.kind === 'show' ? 'Show' : 'Movie'].filter(Boolean).join(' · '))));
}

async function renderMovie(id) {
  const main = loadingPage('/library');
  let m;
  try { m = await api(`/library/movie/${id}`); } catch (err) { failedPage(main, err, '#/library?tab=movies', 'Back to Library'); return; }
  document.title = `${m.title} · SignalBox`;
  const p = m.progress;
  const resume = p && !p.done && p.pos > 30;
  const chips = fileChips(m.file);
  const blocked = chips.blocked || !m.file;
  const markBody = { key: `movie:${m.id}`, pos: (m.runtime || 1) * 60, dur: (m.runtime || 1) * 60 };
  const toggleWatched = async () => {
    try {
      if (p && p.done) await api('/progress/clear', { method: 'POST', body: { key: `movie:${m.id}` } });
      else await api('/progress', { method: 'POST', body: markBody });
      await renderMovie(id);
      if (!(p && p.done)) answered(document.querySelector('.dbtns [aria-label="Mark unwatched"]'));
    } catch (err) { toast('Couldn\'t save that', err.message, 'err'); }
  };
  clear(main,
    backdrop(m.fanart, m.poster),
    h('a', { class: 'lbl back', href: '#/library?tab=movies', text: '← Library' }),
    h('section', { class: 'dhero', 'aria-label': m.title },
      h('h1', { text: m.title }),
      facts([m.year, m.runtime ? hoursMin(m.runtime * 60) : null, m.rating, catLinks(m)]),
      chips.el,
      subtitleChips('movie', m.id),
      m.overview ? h('p', { class: 'dsum', text: m.overview }) : null,
      !m.file ? h('p', { class: 'muted', text: 'There\'s no file for this yet. Once it downloads, it plays here.' }) : null,
      h('div', { class: 'dbtns ibtns' },
        ibtn('a', 'play', resume ? `Resume at ${clock(p.pos)}` : 'Play', { class: `play${blocked ? ' disabled' : ''}`, href: `#/watch/movie/${m.id}`, 'aria-disabled': blocked ? 'true' : null, onclick: blocked ? (e) => e.preventDefault() : null }),
        watchlistButton('movie', m),
        resume ? ibtn('a', 'restart', 'Start over', { href: `#/watch/movie/${m.id}?from=0` }) : null,
        ibtn('button', p && p.done ? 'checked' : 'check', p && p.done ? 'Mark unwatched' : 'Mark watched', { class: p && p.done ? 'seen' : '', onclick: toggleWatched }),
        blocked ? null : togetherButton({ kind: 'movie', id: m.id, title: m.title, at: resume ? p.pos : 0 }),
        m.file ? playlistButton({ kind: 'movie', id: m.id }, m.title) : null,
        m.file ? offlineButton(() => [{ kind: 'movie', id: m.id, title: m.title, sub: m.year ? String(m.year) : '', duration: (m.runtime || 0) * 60, back: `#/movie/${m.id}` }]) : null,
        adminMenu([
          { label: 'Find releases…', run: () => releasePanel({ kind: 'movie', id: m.id, title: m.title, app: 'Radarr', runtime: m.runtime }) },
          { label: 'Search automatically', post: `/library/movie/${m.id}/search`, sub: 'It grabs a better copy if it finds one.' },
          { label: 'Refresh from Radarr', post: `/library/movie/${m.id}/refresh`, sub: 'Reload this page in a minute to see changes.' },
          S.connected.bazarr && m.file ? { label: 'Find subtitles', post: `/subtitles/movie/${m.id}/search`, sub: 'Reload the page to see what it found.' } : null,
          S.connected.trailarr ? { label: 'Get the trailer (Trailarr)', post: `/trailarr/get/movie/${m.id}`, sub: 'Trailarr saves it next to the movie. It shows up here in a minute or two.' } : null,
          { label: 'Delete files…', run: () => deleteFiles({ kind: 'movie', id: m.id, title: m.title, app: 'Radarr', options: [
            m.file ? { what: 'file', head: 'Delete the file, keep the movie', text: 'Frees the space. It stays in Radarr, so Find releases can grab a smaller copy later.', size: m.file.size, unmonitor: true } : null,
            { what: 'all', head: 'Remove the movie and its file', text: 'Gone from Radarr and the library. You can add it again any time.', size: m.file ? m.file.size : 0 },
          ] }) },
          m.admin && (m.admin.open || m.admin.openRemote) ? { label: 'Open in Radarr ↗', href: pickUrl(m.admin.open, m.admin.openRemote) } : null,
        ])),
      starRow('movie', m),
      p && !p.done && p.pos > 0 ? h('div', { class: 'dprog' }, bar(p.pct), h('span', { class: 'hint', text: `${p.pct}% watched · ${hoursMin(p.dur - p.pos)} left` })) : null),
    m.cast && m.cast.length ? h('section', { class: 'drow', 'aria-label': 'Cast' }, h('h2', { class: 'lbl', text: 'Cast' }), h('div', { class: 'row-scroll people' }, m.cast.map(personCard))) : null,
    collectionRow(m.id),
    extrasRow('movie', m.id, main.querySelector('.dbtns')),
    moreLikeThis('movie', m.id));
  enter(main);
}

/** Trailers and extras: files next to the movie or show (Trailers/, Featurettes/, …-trailer.mkv), plus Radarr's
 *  YouTube trailer when there's no trailer file. A Trailer button joins the page's buttons. Hidden when there's nothing. */
function extrasRow(kind, id, btns) {
  const row = h('div', { class: 'row-scroll extras' });
  const sec = h('section', { class: 'drow', 'aria-label': 'Trailers and extras', hidden: true }, h('h2', { class: 'lbl', text: 'Trailers and extras' }), row);
  api(`/library/${kind}/${id}/extras`).then((d) => {
    if (!sec.isConnected) return;
    const buttons = btns || document.querySelector('.dbtns');
    const local = d.items.find((x) => x.type === 'trailer');
    if (buttons && (local || d.youtube)) {
      const tb = local ? ibtn('a', 'trailer', 'Trailer', { href: `#/watch/extra/${local.id}` }) : ibtn('button', 'trailer', 'Trailer', { onclick: () => youtubeTrailer(d.youtube) });
      const menu = buttons.querySelector('.more') ? buttons.querySelector('.more').closest('.dbtns > *') : null;
      if (menu) buttons.insertBefore(tb, menu); else buttons.append(tb);
    }
    if (kind === 'movie') preview(local, d.youtube);
    // A show's trailer can take a few seconds to look up the first time
    if (d.later && !local) {
      api(`/trailer/show/${d.extId}`).then(({ youtube }) => {
        const bs = btns || document.querySelector('.dbtns');
        if (!youtube || !sec.isConnected || !bs) return;
        const more = bs.querySelector('.menu-wrap');
        bs.insertBefore(ibtn('button', 'trailer', 'Trailer', { onclick: () => youtubeTrailer(youtube) }), more);
      }).catch(() => {});
    }
    if (!d.items.length) return;
    clear(row, d.items.map((x) => h('a', { class: 'xcard', href: `#/watch/extra/${x.id}`, 'aria-label': `Play ${x.label}: ${x.title}` },
      h('div', { class: 'xthumb' }, h('img', { src: `/api/play/extra/${x.id}/thumb?t=20`, alt: '', loading: 'lazy', onerror: (e) => { e.currentTarget.remove(); } }), h('span', { class: 'go', text: '▶' })),
      h('b', { class: 'ellipsis', text: x.title }), h('span', { class: 'muted', text: x.season != null ? `${x.label} · Season ${x.season}` : x.label }))));
    sec.hidden = false;
  }).catch(() => {});
  return sec;
}

/** Admin: which trailer a show gets. What TMDB lists comes first, then what YouTube finds, and a link works too.
 *  done: called once something was chosen (the list in Settings takes the show off). */
function trailerPicker(show, done) {
  const out = h('div');
  const list = h('div', { class: 'rel-list' }, h('p', { class: 'muted' }, rolling(), ' Looking for trailers…'));
  const link = h('input', { class: 'input', type: 'text', inputmode: 'url', autocomplete: 'off', spellcheck: false, placeholder: 'https://www.youtube.com/watch?v=…', 'aria-label': 'YouTube link' });
  const use = h('button', { class: 'btn', type: 'submit', text: 'Use this link' });
  const auto = h('button', { class: 'btn small ghost', type: 'button', text: 'Let SignalBox choose' });
  const none = h('button', { class: 'btn small ghost', type: 'button', text: 'No trailer for this show' });
  const close = () => { if (dlg.open) dlg.close(); };
  const send = async (video, btn) => {
    busy(btn, true, 'Saving…');
    try {
      const r = await api(`/trailers/show/${show.id}`, { method: 'POST', body: { video } });
      toast('Saved', r.message);
      close();
      if (done) done(); else if (location.hash.startsWith(`#/show/${show.id}`)) renderShow(show.id);
    } catch (err) { msg(out, err.message); busy(btn, false); }
  };
  auto.addEventListener('click', () => send('auto', auto));
  none.addEventListener('click', () => send('none', none));
  const dlg = h('dialog', { class: 'sheet tr-sheet', 'aria-label': `Choose the trailer for ${show.title}` },
    h('div', { class: 'sheet-head' },
      h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Choose the trailer' }), h('h2', { text: show.title })),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })),
    out, list,
    h('form', { class: 'tr-link', onsubmit: (e) => { e.preventDefault(); if (link.value.trim()) send(link.value.trim(), use); } }, h('label', { class: 'f grow' }, h('span', { class: 'lbl', text: 'Or paste a YouTube link' }), link), use),
    S.connected.trailarr ? h('p', { class: 'hint', text: 'Trailarr deletes the trailer it saved before and downloads the one you choose.' }) : null,
    h('div', { class: 'btns', style: 'margin-top:12px' }, auto, none));
  dlg.addEventListener('close', () => takeAway(dlg));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  api(`/trailers/show/${show.id}`).then((d) => {
    if (!d.videos.length) { clear(list, h('p', { class: 'muted', text: d.searched ? 'Nothing turned up. You can still paste a link.' : 'TMDB lists none for this show. You can still paste a link.' })); return; }
    clear(list, d.videos.map((v) => {
      const mine = d.picked === v.id;
      const b = h('button', { class: 'btn small', type: 'button', text: mine ? 'Chosen' : 'Use', disabled: mine, 'aria-label': `Use ${v.title}` });
      b.addEventListener('click', () => send(v.id, b));
      const length = v.seconds ? `${Math.floor(v.seconds / 60)}:${String(v.seconds % 60).padStart(2, '0')}` : null;
      return h('div', { class: 'rel-row tr-row' },
        h('div', { class: 'grow' }, h('b', { text: v.title }),
          h('span', { class: 'hint', text: [v.from === 'tmdb' ? 'Listed on TMDB for this show' : v.channel, length].filter(Boolean).join(' · ') }),
          v.sure ? null : h('span', { class: 'hint tr-doubt', text: 'Might not be this show\'s trailer' })),
        h('div', { class: 'btns' }, watchLink(v.id, v.title), b));
    }));
  }).catch((err) => clear(list, h('p', { class: 'err-line', text: err.message })));
}
const watchLink = (id, title) => h('a', { class: 'btn small ghost', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Watch ${title || 'it'} on YouTube`, text: 'Watch ↗' });

/** Settings, with Trailarr connected: stop it from guessing show trailers, and go through the ones it already saved */
function showTrailerCare() {
  const box = h('section', { class: 'card', style: 'margin-top:20px', id: 'show-trailers', 'aria-label': 'Show trailers from Trailarr' });
  const out = h('div');
  const sw = h('input', { type: 'checkbox', disabled: true });
  const swHint = h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Trailarr takes the first YouTube result when it searches by itself, and that can be another show or a movie. With this on, SignalBox tells it which video to get. If SignalBox isn\'t sure, the show stays without a trailer until you choose one.' });
  api('/trailers/searching').then((d) => {
    if (!d) return;
    sw.checked = !d.guessing;
    sw.disabled = !d.can;
    if (!d.can) swHint.append(' This needs a trailer profile for shows in Trailarr 0.14 or newer.');
  }).catch((err) => msg(out, err.message));
  sw.addEventListener('change', async () => {
    sw.disabled = true;
    try { await api('/trailers/searching', { method: 'POST', body: { on: !sw.checked } }); msg(out, 'Saved in Trailarr.', 'ok'); } catch (err) { msg(out, err.message); sw.checked = !sw.checked; }
    sw.disabled = false;
  });
  const go = h('button', { class: 'btn', type: 'button', text: 'Check show trailers' });
  const res = h('div', { role: 'status' });
  const paint = (d) => {
    busy(go, d.state === 'running', d.state === 'running' ? 'Checking…' : d.state === 'none' ? 'Check show trailers' : 'Check again');
    if (d.state === 'none') return;
    if (d.state === 'running') { clear(res, h('p', { class: 'hint', text: d.total ? `${d.done} of ${d.total}` : 'Asking Trailarr…' })); return; }
    if (d.state === 'failed') { clear(res, h('p', { class: 'err-line', text: d.why })); return; }
    const some = d.unknown ? ` SignalBox couldn't tell for ${d.unknown}, because Trailarr or YouTube doesn't say which video it is.` : '';
    if (!d.items.length) { clear(res, h('p', { class: 'muted', text: `No wrong trailers found in ${plural(d.total, 'show trailer')}.${some}` })); return; }
    const send = async (x, video) => { await api(`/trailers/show/${x.id}`, { method: 'POST', body: { video } }); d.items = d.items.filter((y) => y !== x); };
    const sure = d.items.filter((x) => x.next);
    const all = sure.length > 1 ? h('button', { class: 'btn small primary', type: 'button', text: `Replace all ${sure.length}` }) : null;
    if (all) all.addEventListener('click', async () => {
      busy(all, true, 'Replacing…');
      let bad = null;
      for (const x of sure) { try { await send(x, 'auto'); } catch (err) { bad = bad || `${x.title}: ${err.message}`; } }
      if (bad) toast('Not all of them worked', bad, 'err'); else toast('Trailarr is getting the right trailers', 'It downloads them one at a time.');
      paint(d);
    });
    const video = (label, v) => h('p', { class: 'hint tr-line' }, h('b', { text: `${label} ` }), v.title ? `${v.title}${v.channel ? ` · ${v.channel}` : ''} ` : 'A YouTube video ', watchLink(v.id, v.title));
    clear(res, h('div', { class: 'tr-top' }, h('p', { class: 'muted', text: `${plural(d.items.length, 'trailer')} out of ${d.total} ${d.items.length === 1 ? 'looks' : 'look'} wrong.${some}` }), all),
      h('div', { class: 'rel-list' }, d.items.map((x) => {
        const act = (text, video, cls = '') => {
          const b = h('button', { class: `btn small ${cls}`, type: 'button', text, 'aria-label': `${text}: ${x.title}` });
          b.addEventListener('click', async () => { busy(b, true); try { await send(x, video); paint(d); } catch (err) { toast('That didn\'t work', err.message, 'err'); busy(b, false); } });
          return b;
        };
        return h('div', { class: 'rel-row tr-row' },
          h('div', { class: 'grow' }, h('b', { text: `${x.title}${x.year && !x.title.includes(String(x.year)) ? ` (${x.year})` : ''}` }), video('Now:', x.now),
            x.next ? video('Instead:', x.next) : h('p', { class: 'hint tr-line', text: 'SignalBox found nothing it\'s sure about.' })),
          h('div', { class: 'btns' }, x.next ? act('Replace', 'auto', 'primary') : null,
            h('button', { class: 'btn small', type: 'button', text: 'Choose…', 'aria-label': `Choose a trailer: ${x.title}`, onclick: () => trailerPicker(x, () => { d.items = d.items.filter((y) => y !== x); paint(d); }) }), act('Keep it', x.now.id, 'ghost')));
      })));
  };
  const poll = async () => {
    if (!box.isConnected) return;
    try { const d = await api('/trailers/check'); paint(d); if (d.state === 'running') setTimeout(poll, 1200); } catch (err) { paint({ state: 'failed', why: err.message }); }
  };
  go.addEventListener('click', async () => {
    try { paint(await api('/trailers/check', { method: 'POST', body: {} })); setTimeout(poll, 600); } catch (err) { msg(out, err.message); }
  });
  setTimeout(poll, 0);
  box.append(h('div', { class: 'card-head' }, h('h2', { text: 'Show trailers from Trailarr' })),
    h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Only get trailers SignalBox is sure about' }), swHint), sw),
    out, h('p', { class: 'muted', style: 'margin-top:16px', text: 'This goes through the trailers Trailarr already saved and lists the ones that look like they\'re for something else. Nothing changes until you say so.' }),
    h('div', { class: 'btns', style: 'margin-top:10px' }, go), res);
  return box;
}

/** After a few seconds on a movie's page (not a show's), the trailer plays muted behind the artwork, like Plex.
 *  A trailer file next to the movie comes first; YouTube's is the fallback. Off in Settings → Playback,
 *  and never when the device asks for less motion. It goes away with the page. */
const PREVIEW_WAIT = 4000;
function preview(local, yt) {
  if ((S.play && S.play.previews === false) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!local && !/^[\w-]{6,20}$/.test(yt || '')) return;
  const box = document.querySelector('.dback');
  if (!box || box.querySelector('.pvw')) return;
  setTimeout(() => {
    if (!box.isConnected || document.hidden) return;
    const show = (el) => { box.append(el); box.classList.add('pv-on'); };
    const tube = () => {
      if (!/^[\w-]{6,20}$/.test(yt || '')) { box.classList.remove('pv-on'); return; }
      const f = h('iframe', { class: 'pvw yt', tabindex: '-1', title: 'Trailer preview', allow: 'autoplay; encrypted-media', referrerpolicy: 'strict-origin-when-cross-origin',
        src: `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&mute=1&controls=0&loop=1&playlist=${yt}&playsinline=1&rel=0&disablekb=1&iv_load_policy=3&modestbranding=1` });
      // YouTube's own title bar shows for a moment at the start, so fade in after it
      f.addEventListener('load', () => setTimeout(() => f.classList.add('in'), 1800));
      show(f);
    };
    if (!local) { tube(); return; }
    const v = h('video', { class: 'pvw', muted: true, autoplay: true, loop: true, playsinline: true, preload: 'auto', tabindex: '-1', src: `/api/stream/extra/${local.id}` });
    v.muted = true;
    v.addEventListener('playing', () => v.classList.add('in'), { once: true });
    v.addEventListener('error', () => { v.remove(); tube(); }, { once: true });
    show(v);
  }, PREVIEW_WAIT);
}

/* A show's theme, quietly, when its page opens. It goes on into its seasons and episodes, and fades out anywhere else.
   Not on phones and tablets: they'd stop whatever else you're listening to. */
const TM = { el: null, show: null, fade: 0 };
/** Another page: does the theme go on there? TM.show stays while you're in the same show, so it plays once per visit. */
function themeFollow() {
  if (TM.show == null) return;
  const path = location.hash.replace(/^#/, '').split('?')[0];
  const m = /^\/show\/(\d+)(\/|$)/.exec(path);
  if (m ? m[1] === TM.show : /^\/episode\/\d+$/.test(path)) return;
  themeStop();
  if (!path.startsWith('/watch/')) TM.show = null; // back from an episode isn't a new visit
}
function themePlay(id) {
  id = String(id);
  if (TM.show === id) return;
  themeStop();
  TM.show = id;
  const busyEl = (x) => !!x.el && !x.el.paused;
  if ((S.play && S.play.themeMusic === false) || matchMedia('(pointer: coarse)').matches || busyEl(MU) || busyEl(A)) return;
  api(`/library/show/${id}/theme`).then(({ url }) => {
    if (!url || TM.show !== id || !/^#\/(show|episode)\//.test(location.hash) || document.hidden || busyEl(MU) || busyEl(A) || document.querySelector('.ytbox')) return;
    themeStop();
    TM.el = new Audio(url);
    TM.el.play().catch(() => {}); // the browser wants a click first (a page opened straight from a bookmark)
  }).catch(() => {});
}
function themeStop() {
  const { el } = TM;
  if (!el) return;
  TM.el = null;
  const t = setInterval(() => {
    if (el.volume > 0.1 && !el.paused) { el.volume -= 0.1; return; }
    clearInterval(t);
    el.pause();
    el.removeAttribute('src');
    el.load();
  }, 50);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) themeStop(); });

/** Radarr's trailer, from YouTube's privacy-friendly player, in a pop-up over the page. */
function youtubeTrailer(ytId) {
  if (!/^[\w-]{6,20}$/.test(ytId || '')) return;
  themeStop();
  const close = () => { box.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'ytbox', role: 'dialog', 'aria-label': 'Trailer', onclick: (e) => { if (e.target === box) close(); } },
    h('div', { class: 'ytframe' },
      h('iframe', { src: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0`, title: 'Trailer', allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' }),
      h('button', { class: 'vbtn ytclose', type: 'button', 'aria-label': 'Close trailer', onclick: close }, icon('back'))));
  document.body.append(box);
  document.addEventListener('keydown', esc);
}

/** "More like this": titles from your own library with the same genres, collection, studio or network. Hidden when there's nothing. */
function moreLikeThis(kind, id) {
  const row = h('div', { class: 'row-scroll' });
  const sec = h('section', { class: 'drow', 'aria-label': 'More like this', hidden: true }, h('h2', { class: 'lbl', text: 'More like this' }), row);
  api(`/library/${kind}/${id}/similar`).then((d) => {
    if (!d.items.length || !sec.isConnected) return;
    clear(row, d.items.map((it) => pcard(`#/${it.kind}/${it.id}`, it.poster, it.title,
      it.kind === 'show' ? `Show · ${plural(it.episodes, 'episode')}` : (it.year ? String(it.year) : ''), { pct: it.progress ? it.progress.pct : 0, done: it.progress && it.progress.done })));
    sec.hidden = false;
  }).catch(() => {});
  return sec;
}

/* ================= Collections and playlists ================= */

/** A title in a list, played as part of that list (`c264` a collection, `p12` a playlist), maybe shuffled */
const inListHref = (list, x, seed) => `#/watch/${x.kind}/${x.id}?${new URLSearchParams({ list, ...(seed ? { seed: String(seed) } : {}), ...(x.again ? { from: '0' } : {}) })}`;

/** Every movie in the series, on the movie's own page. Hidden when it's not part of one. */
function collectionRow(id) {
  const row = h('div', { class: 'row-scroll' });
  const head = h('a', { class: 'lbl' });
  const sec = h('section', { class: 'drow collrow', hidden: true }, h('h2', null, head), row);
  api(`/library/movie/${id}/collection`).then((d) => {
    const c = d.collection;
    if (!c || !sec.isConnected) return;
    head.textContent = `${c.title} ›`;
    head.href = `#/collection/${c.id}`;
    sec.setAttribute('aria-label', c.title);
    clear(row, c.items.map((x) => { const el = collectionCard(x); if (x.id === Number(id)) el.setAttribute('aria-current', 'page'); return el; }));
    sec.hidden = false;
  }).catch(() => {});
  return sec;
}
function collectionCard(x) {
  return pcard(titleHref(x), x.poster, x.title, x.year ? String(x.year) : '', { pct: x.progress ? x.progress.pct : 0, done: x.progress && x.progress.done,
    badge: x.hasFile ? null : x.libraryId ? 'Not on disk' : x.listed ? 'On Watchlist' : 'Not in library' });
}

async function renderCollection(id) {
  const main = loadingPage('/library');
  let c;
  try { c = await api(`/collection/${id}`); } catch (err) { if (main.isConnected) failedPage(main, err, '#/library?tab=collections', 'Back to Collections'); return; }
  if (!main.isConnected) return;
  document.title = `${c.title} · SignalBox`;
  const missing = c.items.length - c.count;
  const list = `c${c.id}`;
  clear(main,
    backdrop(c.fanart, c.poster),
    h('a', { class: 'lbl back', href: '#/library?tab=collections', text: '← Collections' }),
    h('section', { class: 'dhero short', 'aria-label': c.title },
      h('h1', { text: c.title }),
      facts([plural(c.count, 'movie'), hoursMin(c.minutes * 60), missing ? `${missing} you don't have` : null]),
      c.overview ? h('p', { class: 'dsum', text: c.overview }) : null,
      h('div', { class: 'dbtns ibtns' },
        c.play ? ibtn('a', 'play', `${c.play.resume ? 'Resume' : c.play.again ? 'Watch again ·' : 'Play'} ${c.play.label}`, { class: 'play', href: inListHref(list, c.play) }) : null,
        c.shuffle ? ibtn('a', 'shuffle', 'Shuffle', { href: inListHref(list, { ...c.shuffle, again: true }, c.shuffle.seed) }) : null,
        playlistButton({ kind: 'collection', id: c.id }, c.title))),
    h('section', { class: 'drow', 'aria-label': 'Movies' }, h('div', { class: 'pgrid' }, c.items.map(collectionCard))));
  enter(main);
}

/** A whole collection, in the Library and in search */
const collectionTile = (c) => pcard(`#/collection/${c.id}`, c.poster, c.title, `${plural(c.count, 'movie')}${c.years ? ` · ${c.years}` : ''}`, { pct: Math.round((c.watched / c.count) * 100), done: c.watched === c.count });

/** A playlist's picture: up to four posters from it */
function listCover(posters, title, cls = 'lg') {
  const pics = (posters || []).filter((p) => SAFE_IMG.test(p));
  if (pics.length < 4) return poster(pics[0], title, cls);
  return h('div', { class: `poster four ${cls}`, 'aria-hidden': 'true' }, pics.map((src) => h('img', { src, alt: '', loading: 'lazy' })));
}
const playlistCard = (p) => h('a', { class: 'pcard', href: `#/playlist/${p.id}` }, h('div', { class: 'pwrap' }, listCover(p.posters, p.title)), h('div', { class: 't', text: p.title }), h('div', { class: 'd', text: plural(p.count, 'title') }));

const categoryCard = (c) => h('a', { class: 'pcard', href: `#/library?cat=${encodeURIComponent(c.id)}` }, h('div', { class: 'pwrap' }, listCover(c.posters, c.title)), h('div', { class: 't', text: c.title }), h('div', { class: 'd', text: [c.movies ? plural(c.movies, 'movie') : null, c.shows ? plural(c.shows, 'show') : null].filter(Boolean).join(' · ') }));

/** Asks for a name and makes it, with something in it if `what` is given. Gives back its id, or null. */
async function newPlaylist(what = null) {
  const name = await imText('New playlist', 'Name', '', 'Make it', '// Playlists');
  if (!name) return null;
  try { return (await post('/playlists', { name, ...(what || {}) })).id; } catch (err) { toast('Couldn\'t make the playlist', err.message, 'err'); return null; }
}

/** The Add to playlist button on a movie, show, season, episode or collection */
function playlistButton(what, title) {
  return ibtn('button', 'playlist', 'Add to playlist', { 'aria-haspopup': 'dialog', onclick: () => playlistSheet(what, title) });
}
async function playlistSheet(what, title) {
  let items;
  try { items = (await api(`/playlists?${new URLSearchParams(what)}`)).items; } catch (err) { toast('Couldn\'t get your playlists', err.message, 'err'); return; }
  const many = !['movie', 'episode'].includes(what.kind);
  const name = h('input', { class: 'input', maxlength: 60, placeholder: 'Name for a new playlist', 'aria-label': 'Name for a new playlist', autocomplete: 'off' });
  // A tap puts it in or takes it out right away, and the tick shows where it is
  const row = (p) => {
    const count = h('span', { class: 'meta', text: String(p.count) });
    const b = h('button', { type: 'button', 'aria-pressed': String(!!p.has) }, listCover(p.posters, p.title, ''), h('b', { class: 'grow ellipsis', text: p.title }), count, h('span', { class: 'tick' }, icon('check')));
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await post(`/playlists/${p.id}/${p.has ? 'remove' : 'add'}`, what);
        const n = r.added != null ? r.added : r.removed;
        toast(`${p.has ? 'Removed from' : 'Added to'} ${p.title}`, many ? plural(n, 'title') : title);
        p.has = !p.has;
        b.setAttribute('aria-pressed', String(p.has));
        count.textContent = String(r.count);
      } catch (err) { toast('Couldn\'t change that playlist', err.message, 'err'); }
      b.disabled = false;
      b.focus();
    });
    return b;
  };
  const made = await imAsk({ title: `Add ${title} to a playlist`, label: '// Playlists', yes: 'Make a new playlist', no: 'Done', value: () => name.value.trim() || (name.focus(), null),
    body: () => [items.length ? h('div', { class: 'impick plpick' }, items.map(row)) : null, name] });
  if (!made) return;
  try { const r = await post('/playlists', { name: made, ...what }); toast(`Added to ${r.title}`, many ? plural(r.added, 'title') : title); } catch (err) { toast('Couldn\'t make the playlist', err.message, 'err'); }
}

async function renderPlaylist(id) {
  const main = loadingPage('/library');
  const bodyBox = h('section', { class: 'pllist', 'aria-label': 'In this playlist' });
  const head = h('section', { class: 'mhero plhero' });
  const back = h('div');
  const editBtn = h('button', { class: 'btn small ghost', type: 'button', text: 'Edit', 'aria-pressed': 'false', onclick: () => { editing = !editing; paint(); } });
  let d;
  let editing = false;
  let dragging = null;
  let saving = Promise.resolve();
  let last = 0;
  const load = async () => { d = await api(`/playlists/${id}`); };
  try { await load(); } catch (err) { if (main.isConnected) failedPage(main, err, '#/library?tab=playlists', 'Back to Playlists'); return; }
  if (!main.isConnected) return;
  clear(main, back, h('a', { class: 'lbl back', href: '#/library?tab=playlists', text: '← Playlists' }), head, h('div', { class: 'plbar' }, editBtn), bodyBox);
  paint();

  /** Shown right away, then saved. One after another, and only the last answer is drawn, so quick taps don't jump back. */
  function change(items, path, body, what) {
    const n = ++last;
    d = { ...d, items };
    paint();
    saving = saving.then(async () => {
      let bad = null;
      try { await post(`/playlists/${id}/${path}`, body); } catch (err) { bad = err; }
      if (bad) toast(what, bad.message, 'err');
      if (n !== last || !main.isConnected) return;
      try { await load(); if (n === last && main.isConnected) paint(); } catch { /* the next visit gets it */ }
    });
  }
  const arrange = (items) => change(items, 'order', { keys: items.map((x) => x.key) }, 'Couldn\'t save the order');
  const swap = (i, j) => { const a = [...d.items]; [a[i], a[j]] = [a[j], a[i]]; arrange(a); };
  const small = (text, label, f, off, go) => h('button', { class: 'btn small icon', type: 'button', 'data-f': f, 'aria-label': label, title: label, text, disabled: off, onclick: go });

  function line(x, i) {
    const p = x.progress;
    const pic = h('div', { class: 'still', 'aria-hidden': 'true' }, x.still && SAFE_IMG.test(x.still) ? h('img', { src: x.still, alt: '', loading: 'lazy', onerror: (e) => e.currentTarget.remove() }) : h('span', { class: 'ph', text: initials(x.title) }),
      p && !p.done && p.pos > 0 ? h('div', { class: 'pbar' }, h('i', { style: `width:${p.pct}%` })) : null, p && p.done ? h('span', { class: 'seen', text: '✓' }) : null);
    const words = h('div', { class: 'etext' }, h('b', { class: 'etitle', text: x.title }), h('span', { class: 'facts', text: [x.sub, x.runtime ? hoursMin(x.runtime * 60) : null].filter(Boolean).join(' · ') }));
    if (!editing) {
      if (x.gone) return h('div', { class: 'ewrap gone' }, h('div', { class: 'erow off' }, pic, words));
      return h('div', { class: 'ewrap' }, h('a', { class: 'erow', href: `#/${x.kind}/${x.id}` }, pic, words),
        h('a', { class: 'eplay', href: inListHref(`p${d.id}`, { ...x, again: p && p.done }), 'aria-label': `Play ${x.title} from here`, title: 'Play from here', text: '▶' }));
    }
    const el = h('div', { class: `ewrap edit${x.gone ? ' gone' : ''}`, draggable: 'true' }, h('div', { class: 'erow' }, pic, words),
      h('div', { class: 'plmove' }, small('↑', `Move ${x.title} up`, `u${x.key}`, i === 0, () => swap(i, i - 1)), small('↓', `Move ${x.title} down`, `d${x.key}`, i === d.items.length - 1, () => swap(i, i + 1)),
        small('✕', `Remove ${x.title}`, `x${x.key}`, false, () => change(d.items.filter((y) => y !== x), 'remove', { key: x.key }, 'Couldn\'t take that out'))));
    const below = (e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    const mark = (c) => { el.classList.toggle('to-t', c === 't'); el.classList.toggle('to-b', c === 'b'); };
    el.addEventListener('dragstart', (e) => { dragging = x; el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', x.title); });
    el.addEventListener('dragend', () => { dragging = null; el.classList.remove('dragging'); });
    el.addEventListener('dragover', (e) => { if (!dragging || dragging === x) return; e.preventDefault(); mark(below(e) ? 'b' : 't'); });
    el.addEventListener('dragleave', () => mark(null));
    el.addEventListener('drop', (e) => {
      if (!dragging || dragging === x) return;
      e.preventDefault();
      const rest = d.items.filter((y) => y !== dragging);
      rest.splice(rest.indexOf(x) + (below(e) ? 1 : 0), 0, dragging);
      dragging = null;
      arrange(rest);
    });
    return el;
  }

  function paint() {
    const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.f : null;
    const list = `p${d.id}`;
    document.title = `${d.title} · SignalBox`;
    clear(back, backdrop(d.fanart, d.posters[0], true));
    clear(head, listCover(d.posters, d.title), h('div', { class: 'mtext' },
      h('p', { class: 'lbl', text: 'Playlist' }), h('h1', { text: d.title }),
      facts([plural(d.items.length, 'title'), d.minutes ? hoursMin(d.minutes * 60) : null]),
      h('div', { class: 'dbtns ibtns' },
        d.play ? ibtn('a', 'play', d.play.resume ? 'Resume' : d.play.again ? 'Watch again' : 'Play', { class: 'play', href: inListHref(list, d.play), title: d.play.label }) : null,
        d.shuffle ? ibtn('a', 'shuffle', 'Shuffle', { href: inListHref(list, { ...d.shuffle, again: true }, d.shuffle.seed) }) : null,
        ibtn('button', 'pencil', 'Rename', { onclick: async () => {
          const name = await imText('Rename playlist', 'Name', d.title, 'Save', '// Playlists');
          if (!name || name === d.title) return;
          try { d = { ...d, title: (await post(`/playlists/${id}/rename`, { name })).title }; paint(); } catch (err) { toast('Couldn\'t rename it', err.message, 'err'); }
        } }),
        ibtn('button', 'trash', 'Delete playlist', { onclick: async () => {
          if (!await imSure(`Delete ${d.title}?`, 'Only the playlist goes away. The movies and episodes in it stay in the library.', 'Delete playlist', '// Playlists')) return;
          try { await post(`/playlists/${id}/delete`); toast(`Deleted ${d.title}`); location.hash = '#/library?tab=playlists'; } catch (err) { toast('Couldn\'t delete it', err.message, 'err'); }
        } }))));
    if (!d.items.length) editing = false;
    editBtn.hidden = !d.items.length;
    editBtn.textContent = editing ? 'Done' : 'Edit';
    editBtn.setAttribute('aria-pressed', String(editing));
    clear(bodyBox, d.items.length ? d.items.map(line) : h('p', { class: 'muted', text: 'Nothing in here yet. Open a movie, show or episode and press Add to playlist.' }));
    const again = f && bodyBox.querySelector(`[data-f="${f}"]:not(:disabled)`);
    if (again) again.focus();
  }
}

/** The episode to start with: the one in progress or next unwatched, else the very first (watching again). */
function startEpisode(s) {
  const next = s.episodes.find((e) => e.id === s.next);
  if (next) return { ep: next, again: false };
  return s.episodes.length ? { ep: s.episodes[0], again: true } : null;
}
const epLabel = (e) => `S${e.season} · E${e.number}`;

/** Mark watched / unwatched (a movie, an episode, a season or the whole show), then redraw the page in place */
async function markWatched(body, btn, redraw) {
  if (btn) busy(btn, true);
  try {
    const r = await api('/progress/mark', { method: 'POST', body });
    if (r.count > 1) toast(r.watched ? `Marked ${plural(r.count, 'episode')} watched` : `Marked ${plural(r.count, 'episode')} unwatched`);
    const was = btn && btn.getAttribute('aria-label');
    await redraw();
    // The page is new now, so the button that says it's done is too
    if (body.watched && was) answered(document.querySelector(`[aria-label="${was.replace('Mark watched', 'Mark unwatched')}"]`));
  } catch (err) {
    toast('Couldn\'t save that', err.message, 'err');
    if (btn) busy(btn, false);
  }
}

async function renderShow(id) {
  const main = loadingPage('/library');
  let s;
  try { s = await api(`/library/show/${id}`); } catch (err) { failedPage(main, err, '#/library?tab=shows', 'Back to Library'); return; }
  document.title = `${s.title} · SignalBox`;
  if (main.isConnected) themePlay(id);
  const start = startEpisode(s);
  const sp = start && start.ep.progress;
  const resuming = start && !start.again && sp && !sp.done && sp.pos > 30;
  const seasons = s.seasonInfo || s.seasons.map((n) => ({ number: n, episodes: s.episodes.filter((e) => e.season === n).length, watched: 0, poster: s.poster }));
  clear(main,
    backdrop(s.fanart, s.poster),
    h('a', { class: 'lbl back', href: '#/library?tab=shows', text: '← Library' }),
    h('section', { class: 'dhero', 'aria-label': s.title },
      h('h1', { text: s.title }),
      facts([s.year, s.network, s.rating, seasons.length ? plural(seasons.length, 'season') : null, catLinks(s)]),
      subtitleChips('show', s.id),
      s.overview ? h('p', { class: 'dsum', text: s.overview }) : null,
      !start ? h('p', { class: 'muted', text: 'No episodes have downloaded yet. They show up here as soon as they do.' }) : null,
      h('div', { class: 'dbtns ibtns' },
        start ? ibtn('a', 'play', `${resuming ? 'Resume' : start.again ? 'Watch again ·' : 'Play'} ${epLabel(start.ep)}`, { class: 'play', href: `#/watch/episode/${start.ep.id}` }) : null,
        watchlistButton('show', s),
        start && !start.again ? ibtn('a', 'list', `Season ${start.ep.season}`, { href: `#/show/${s.id}/season/${start.ep.season}` }) : null,
        start ? (() => {
          const all = seasons.every((x) => x.watched === x.episodes);
          const b = ibtn('button', all ? 'checked' : 'check', all ? 'Mark unwatched' : 'Mark watched', { class: all ? 'seen' : '', title: all ? 'Forget what you\'ve watched of this show' : 'Mark every episode watched' });
          b.addEventListener('click', () => markWatched({ kind: 'show', id: s.id, watched: !all }, b, () => { const y = window.scrollY; return renderShow(id).then(() => window.scrollTo(0, y)); }));
          return b;
        })() : null,
        start ? playlistButton({ kind: 'show', id: s.id }, s.title) : null,
        adminMenu([
          { label: 'Find releases…', run: () => releasePanel({ kind: 'season', id: s.id, title: s.title, app: 'Sonarr', seasons: showSeasons(s), episodes: (s.admin && s.admin.episodes) || [], season: start ? start.ep.season : null }) },
          { label: 'Search for missing episodes', post: `/library/show/${s.id}/search`, sub: 'New episodes show up here once they download.' },
          S.connected.bazarr && start ? { label: 'Find subtitles', post: `/subtitles/show/${s.id}/search`, sub: 'Bazarr looks for every missing episode subtitle.' } : null,
          S.connected.trailarr ? { label: 'Get the trailer (Trailarr)', post: `/trailarr/get/show/${s.id}`, sub: 'Trailarr saves it next to the show. It shows up here in a minute or two.' } : null,
          { label: 'Choose the trailer…', run: () => trailerPicker(s) },
          { label: 'Refresh from Sonarr', post: `/library/show/${s.id}/refresh`, sub: 'Reload this page in a minute to see changes.' },
          { label: 'Delete files…', run: () => deleteFiles({ kind: 'show', id: s.id, title: s.title, app: 'Sonarr', options: [
            seasons.length ? { what: 'files', head: 'Pick episodes to delete', text: 'Tick the ones you\'re done with. The rest stay.', unmonitor: true } : null,
            ...seasons.map((x) => ({ what: 'season', season: x.number, head: `Delete season ${x.number}`, text: `${plural(x.episodes, 'episode')}. The show stays in Sonarr.`, size: seasonSize(s, x.number), unmonitor: true })),
            { what: 'all', head: 'Remove the whole show and every file', text: 'Gone from Sonarr and the library. You can add it again any time.', size: (s.admin && s.admin.size) || seasons.reduce((a, x) => a + seasonSize(s, x.number), 0) },
          ] }) },
          s.admin && (s.admin.open || s.admin.openRemote) ? { label: 'Open in Sonarr ↗', href: pickUrl(s.admin.open, s.admin.openRemote) } : null,
        ])),
      starRow('show', s),
      resuming ? h('div', { class: 'dprog' }, bar(sp.pct), h('span', { class: 'hint', text: `${epLabel(start.ep)} · ${start.ep.title} · ${hoursMin(sp.dur - sp.pos)} left` })) : null),
    seasons.length ? h('section', { class: 'drow', 'aria-label': 'Seasons' }, h('h2', { class: 'lbl', text: 'Seasons' }),
      h('div', { class: 'row-scroll seasons' }, seasons.map((x) => pcard(`#/show/${s.id}/season/${x.number}`, x.poster, `Season ${x.number}`,
        x.watched && x.watched < x.episodes ? `${x.watched} of ${x.episodes} watched` : plural(x.episodes, 'episode'),
        { pct: x.episodes ? Math.round((x.watched / x.episodes) * 100) : 0, done: x.episodes > 0 && x.watched === x.episodes, fallback: s.poster })))) : null,
    castRows('show', s.id),
    extrasRow('show', s.id, main.querySelector('.dbtns')),
    moreLikeThis('show', s.id));
  enter(main);
}

/** Who's in a show, or in one episode of it (guest stars get a row of their own). It's looked up while the page is
 *  already on screen, since it can come from outside. `crew` is a line on the page for the director and writers. */
function castRows(kind, id, crew = null) {
  const box = h('div', { hidden: true });
  const part = (title, list) => (list.length ? h('section', { class: 'drow', 'aria-label': title }, h('h2', { class: 'lbl', text: title }), h('div', { class: 'row-scroll people' }, list.map(personCard))) : null);
  api(`/library/${kind}/${id}/cast`).then((d) => {
    if (!box.isConnected) return;
    const by = [['Directed by', d.directors], ['Written by', d.writers]].filter(([, l]) => l && l.length).map(([t, l]) => `${t} ${l.join(', ')}`);
    if (crew && by.length) { crew.textContent = by.join(' · '); crew.hidden = false; }
    const guests = d.guests || [];
    if (!guests.length && !d.cast.length) return;
    clear(box, part('Guest stars', guests), part('Cast', d.cast),
      d.credit === 'tvmaze' ? h('p', { class: 'hint' }, 'Cast from ', h('a', { href: 'https://www.tvmaze.com', target: '_blank', rel: 'noopener noreferrer', text: 'TVmaze' })) : null);
    box.hidden = false;
  }).catch(() => {});
  return box;
}

const airDay = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

/** An episode's picture, or its number when there isn't one */
function stillOf(e, cls = 'still') {
  const ph = () => h('span', { class: 'ph', text: `E${e.number}` });
  const box = h('div', { class: cls, 'aria-hidden': 'true' });
  if (e.still && SAFE_IMG.test(e.still)) {
    const img = h('img', { src: e.still, alt: '', loading: 'lazy' });
    img.addEventListener('error', () => { img.remove(); box.prepend(ph()); });
    box.append(img);
  } else box.append(ph());
  const p = e.progress;
  if (p && !p.done && p.pos > 0) box.append(h('div', { class: 'pbar' }, h('i', { style: `width:${p.pct}%` })));
  if (p && p.done) box.append(h('span', { class: 'seen', text: '✓' }));
  return box;
}

/** One episode: its picture and description, who's in it, and the rest of its season */
async function renderEpisode(id) {
  const main = loadingPage('/library');
  let e;
  try { e = await api(`/library/episode/${id}`); } catch (err) { if (main.isConnected) failedPage(main, err, '#/library?tab=shows', 'Back to Library'); return; }
  if (!main.isConnected) return; // they've gone to another page already
  if (TM.show != null && String(e.seriesId) !== TM.show) { themeStop(); TM.show = null; } // an episode of something else
  document.title = `${e.show} · ${epLabel(e)} · ${e.title} · SignalBox`;
  const p = e.progress;
  const done = !!(p && p.done);
  const resume = p && !p.done && p.pos > 30;
  const chips = fileChips(e.file);
  const blocked = chips.blocked;
  const season = `#/show/${e.seriesId}/season/${e.season}`;
  const crew = h('p', { class: 'ecrew muted', hidden: true });
  const play = `#/watch/episode/${e.id}`;
  const step = (x, text, cls) => (x ? h('a', { class: `btn small ${cls}`, href: `#/episode/${x.id}`, title: `${epLabel(x)} · ${x.title}`, text }) : null);
  clear(main,
    backdrop(e.fanart, e.poster),
    h('div', { class: 'enav' }, h('a', { class: 'lbl back', href: season, text: `← Season ${e.season}` }),
      h('nav', { class: 'btns', 'aria-label': 'Other episodes' }, step(e.prev, '‹ Previous', 'eprev'), step(e.next, 'Next ›', 'enext'))),
    h('section', { class: 'dhero epage', 'aria-label': e.title },
      blocked ? stillOf(e, 'still estill') : h('a', { class: 'estill-a', href: play, tabindex: '-1', 'aria-hidden': 'true' }, stillOf(e, 'still estill'), h('span', { class: 'go', text: '▶' })),
      h('div', { class: 'etop' },
        h('div', { class: 'ekick' }, h('a', { href: `#/show/${e.seriesId}`, text: e.show }), h('span', { class: 'lbl', text: `Season ${e.season} · Episode ${e.number}` })),
        h('h1', { text: e.title }),
        facts([e.runtime ? hoursMin(e.runtime * 60) : null, airDay(e.airDate), e.rating, done ? 'Watched' : null]),
        chips.el,
        // The file's own line lists its subtitles already, so this only looks when it doesn't
        e.file && e.file.subtitles ? null : subtitleChips('episode', e.id),
        e.overview ? h('p', { class: 'dsum', text: e.overview }) : null,
        crew,
        h('div', { class: 'dbtns ibtns' },
          ibtn('a', 'play', resume ? `Resume at ${clock(p.pos)}` : done ? 'Watch again' : 'Play', { class: `play${blocked ? ' disabled' : ''}`, href: done ? `${play}?from=0` : play, 'aria-disabled': blocked ? 'true' : null, onclick: blocked ? (ev) => ev.preventDefault() : null }),
          resume ? ibtn('a', 'restart', 'Start over', { href: `${play}?from=0` }) : null,
          (() => {
            const b = ibtn('button', done ? 'checked' : 'check', done ? 'Mark unwatched' : 'Mark watched', { class: done ? 'seen' : '' });
            b.addEventListener('click', () => markWatched({ kind: 'episode', id: e.id, watched: !done }, b, () => { const y = window.scrollY; return renderEpisode(id).then(() => window.scrollTo(0, y)); }));
            return b;
          })(),
          blocked ? null : togetherButton({ kind: 'episode', id: e.id, title: `${e.show}, ${epLabel(e)}`, at: resume ? p.pos : 0 }),
          playlistButton({ kind: 'episode', id: e.id }, `${e.show}, ${epLabel(e)}`),
          offlineButton(() => [epMeta({ id: e.seriesId, title: e.show }, e)]),
          adminMenu([
            { label: 'Find releases…', run: () => releasePanel({ kind: 'season', id: e.seriesId, title: e.show, app: 'Sonarr', seasons: e.admin.seasons, episodes: e.admin.episodes, season: e.season, ep: e.number }) },
            { label: 'Delete file…', run: () => deleteEpisode(e, season) },
            e.admin && (e.admin.open || e.admin.openRemote) ? { label: 'Open in Sonarr ↗', href: pickUrl(e.admin.open, e.admin.openRemote) } : null,
          ])),
        resume ? h('div', { class: 'dprog' }, bar(p.pct), h('span', { class: 'hint', text: `${p.pct}% watched · ${hoursMin(p.dur - p.pos)} left` })) : null)),
    castRows('episode', e.id, crew),
    e.episodes.length > 1 ? h('section', { class: 'drow', 'aria-label': `Season ${e.season}` }, h('h2', { class: 'lbl', text: `Season ${e.season}` }),
      h('div', { class: 'row-scroll extras eprow' }, e.episodes.map((x) => h('a', { class: 'xcard', href: `#/episode/${x.id}`, 'aria-current': x.id === e.id ? 'page' : null },
        stillOf(x, 'still xthumb'), h('b', { class: 'ellipsis', text: x.title }), h('span', { class: 'muted', text: `Episode ${x.number}` }))))) : null);
  enter(main);
  // Start the season row on this episode
  const row = main.querySelector('.eprow');
  const cur = row && row.querySelector('[aria-current]');
  if (cur) {
    requestAnimationFrame(() => {
      const c = cur.getBoundingClientRect(), r = row.getBoundingClientRect();
      row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
    });
  }
}

function episodeRow(e, isNext) {
  const p = e.progress;
  const started = p && !p.done && p.pos > 0;
  const hint = e.file ? playHint(e.file.play) : null;
  const blocked = !!(hint && hint.blocked);
  // The row opens the episode's page, and the round button on the picture plays it (next to the link, so they don't nest)
  const row = h('a', { class: `erow${p && p.done ? ' done' : ''}${blocked ? ' off' : ''}`, 'data-ep': e.number, href: `#/episode/${e.id}`, 'aria-label': `Episode ${e.number}, ${e.title}${p && p.done ? ', watched' : ''}` },
    stillOf(e),
    h('div', { class: 'etext' },
      h('div', { class: 'enum' }, h('span', { text: `Episode ${e.number}` }), isNext ? h('span', { class: 'chip up', text: started ? 'Resume' : 'Up next' }) : null, p && p.done ? h('span', { class: 'chip ok', text: 'Watched' }) : null),
      h('b', { class: 'etitle', text: e.title }),
      facts([e.runtime ? `${e.runtime} min` : null, airDay(e.airDate), started ? `${hoursMin(p.dur - p.pos)} left` : null, hint && !blocked ? hint.label : null]),
      e.overview ? h('p', { class: 'ov', text: e.overview }) : null,
      blocked ? h('p', { class: 'err-line', text: `${hint.head}. ${hint.text}` }) : null));
  return [row, blocked ? null : h('a', { class: 'eplay', href: `#/watch/episode/${e.id}`, 'aria-label': `Play episode ${e.number}, ${e.title}`, title: started ? 'Play from where you left off' : 'Play', text: '▶' })];
}

async function renderSeason(id, n) {
  // Switching seasons reuses the show it just loaded, so the page doesn't flash or jump to the top
  const keep = S.seasonHop && S.seasonHop.id === id && Date.now() - S.seasonHop.at < 60000 ? S.seasonHop : null;
  S.seasonHop = null;
  const main = keep ? shell('/library') : loadingPage('/library');
  let s;
  if (keep) s = keep.show;
  else {
    try { s = await api(`/library/show/${id}`); } catch (err) { failedPage(main, err, '#/library?tab=shows', 'Back to Library'); return; }
  }
  const num = Number(n);
  const eps = s.episodes.filter((e) => e.season === num);
  document.title = `${s.title} · Season ${num} · SignalBox`;
  const head = [
    backdrop(s.fanart, s.poster, true),
    h('a', { class: 'lbl back', href: `#/show/${s.id}`, text: `← ${s.title}` }),
  ];
  if (!eps.length) {
    clear(main, head, h('section', { class: 'card empty' }, h('b', { text: `Season ${num} has nothing to watch yet` }),
      h('span', { class: 'muted', text: 'Episodes show up here as soon as they download.' }),
      h('div', { class: 'btns', style: 'justify-content:center;margin-top:10px' },
        h('a', { class: 'btn primary', href: `#/show/${s.id}`, text: `Back to ${s.title}` }),
        S.me.role === 'admin' ? h('button', { class: 'btn', type: 'button', text: 'Find releases', onclick: () => releasePanel({ kind: 'season', id: s.id, title: s.title, app: 'Sonarr', seasons: showSeasons(s), episodes: (s.admin && s.admin.episodes) || [], season: num }) }) : null)));
    return;
  }
  const watched = eps.filter((e) => e.progress && e.progress.done).length;
  const nextHere = eps.find((e) => e.id === s.next);
  const playFirst = nextHere || eps.find((e) => !(e.progress && e.progress.done)) || eps[0];
  const fp = playFirst.progress;
  clear(main, head,
    h('section', { class: 'dhero short', 'aria-label': `${s.title} season ${num}` },
      h('h1', { text: `Season ${num}` }),
      facts([plural(eps.length, 'episode'), watched ? `${watched} watched` : null]),
      h('div', { class: 'dbtns ibtns' },
        ibtn('a', 'play', `${fp && !fp.done && fp.pos > 30 ? 'Resume' : 'Play'} E${playFirst.number}`, { class: 'play', href: `#/watch/episode/${playFirst.id}` }),
        (() => {
          const all = watched === eps.length;
          const b = ibtn('button', all ? 'checked' : 'check', all ? 'Mark unwatched' : 'Mark season watched', { class: all ? 'seen' : '' });
          b.addEventListener('click', () => markWatched({ kind: 'season', id: s.id, season: num, watched: !all }, b, () => reloadSeason(s.id, num, main)));
          return b;
        })(),
        playlistButton({ kind: 'season', id: s.id, season: num }, `${s.title}, Season ${num}`),
        offlineButton(() => eps.filter((e) => e.file && !(e.progress && e.progress.done)).map((e) => epMeta(s, e)), 'Download season'),
        adminMenu([
          { label: 'Find releases…', run: () => releasePanel({ kind: 'season', id: s.id, title: s.title, app: 'Sonarr', seasons: showSeasons(s), episodes: (s.admin && s.admin.episodes) || [], season: num }) },
          { label: 'Search this season', post: `/library/show/${s.id}/season/${num}/search`, sub: 'Sonarr looks for the missing episodes, or a season pack.' },
          { label: 'Refresh from Sonarr', post: `/library/show/${s.id}/refresh`, sub: 'Reload this page in a minute to see changes.' },
          { label: 'Delete files…', run: () => deleteFiles({ kind: 'show', id: s.id, title: `${s.title} · Season ${num}`, app: 'Sonarr', after: `#/show/${s.id}`, options: [
            { what: 'files', season: num, head: 'Pick episodes to delete', text: 'Tick the ones you\'re done with. The rest stay.', unmonitor: true },
            { what: 'season', season: num, head: `Delete all of season ${num}`, text: `${plural(eps.length, 'episode')}. The show stays in Sonarr, so you can get a smaller copy later.`, size: seasonSize(s, num), unmonitor: true },
            { what: 'all', head: 'Remove the whole show and every file', text: 'Gone from Sonarr and the library. You can add it again any time.', size: (s.admin && s.admin.size) || 0 },
          ] }) },
          s.admin && (s.admin.open || s.admin.openRemote) ? { label: 'Open in Sonarr ↗', href: pickUrl(s.admin.open, s.admin.openRemote) } : null,
        ]))),
    s.seasons.length > 1 ? h('nav', { class: 'seg seasonpick', 'aria-label': 'Seasons' }, s.seasons.map((x) => h('a', {
      href: `#/show/${s.id}/season/${x}`, 'aria-current': x === num ? 'page' : null, text: `Season ${x}`,
      onclick: () => { S.seasonHop = { id: String(s.id), show: s, at: Date.now(), y: window.scrollY, left: main.querySelector('.seasonpick').scrollLeft, swap: x !== num }; },
    }))) : null,
    h('section', { class: 'elist', 'aria-label': 'Episodes' }, eps.map((e) => {
      const row = episodeRow(e, e.id === s.next);
      const done = !!(e.progress && e.progress.done);
      // Watched tick (and the offline download) at the top right of each episode, like Plex's
      const tick = h('button', { class: `vbtn ewatch${done ? ' on' : ''}`, type: 'button', 'aria-pressed': done ? 'true' : 'false', 'aria-label': `${done ? 'Mark unwatched' : 'Mark watched'}: episode ${e.number}`, title: done ? 'Watched. Click to mark unwatched' : 'Mark watched' }, icon('check'));
      tick.addEventListener('click', () => markWatched({ kind: 'episode', id: e.id, watched: !done }, tick, () => reloadSeason(s.id, num, main)));
      return h('div', { class: 'ewrap' }, row, h('div', { class: 'eacts' }, tick, e.file ? offlineButton(() => [epMeta(s, e)], null, true, `Download episode ${e.number}`) : null));
    })));
  // Bazarr: mark episodes that are still missing subtitles
  if (S.connected.bazarr) {
    api(`/subtitles/show/${s.id}`).then((d) => {
      if (!d || !d.episodes) return;
      for (const e of d.episodes.filter((x) => x.season === num && x.missing.length)) {
        const row = main.querySelector(`.erow[data-ep="${e.number}"] .enum`);
        if (row) row.append(h('span', { class: 'chip maybe', title: 'Missing subtitles (Bazarr)', text: `No ${subCodes(e.missing)} subs` }));
      }
    }).catch(() => {});
  }
  // Keep the chosen season in view in the picker (it scrolls sideways on phones), and the page where it was
  const pick = main.querySelector('.seasonpick');
  const cur = pick && pick.querySelector('[aria-current=page]');
  if (pick && cur) {
    if (keep) pick.scrollLeft = keep.left;
    const l = cur.offsetLeft - pick.offsetLeft;
    if (l < pick.scrollLeft || l + cur.offsetWidth > pick.scrollLeft + pick.clientWidth) pick.scrollLeft = l - (pick.clientWidth - cur.offsetWidth) / 2;
  }
  if (keep) window.scrollTo(0, keep.y);
  if (keep && keep.swap) swapIn(...main.querySelectorAll('.elist'));
}

/** Draw the season page again with fresh numbers, keeping the scroll and the season picker where they were */
async function reloadSeason(showId, num, main) {
  const show = await api(`/library/show/${showId}`);
  const pick = main.querySelector('.seasonpick');
  S.seasonHop = { id: String(showId), show, at: Date.now(), y: window.scrollY, left: pick ? pick.scrollLeft : 0 };
  await renderSeason(String(showId), num);
}

/* ================= Delete files (admin): free up disk space ================= */

/** A season's size on disk: Sonarr's own count, else the files of its episodes added up. */
function seasonSize(s, n) {
  const x = s.admin && (s.admin.seasons || []).find((y) => y.number === n);
  if (x && x.size) return x.size;
  return s.episodes.filter((e) => e.season === n && e.file).reduce((a, e) => a + (e.file.size || 0), 0);
}

/** The numbers of the episodes in a file: "E2", or "E1 + E2" when it holds more than one */
const fileEps = (f) => f.episodes.map((e) => `E${e.number}`).join(' + ');

/** The ⋯ menu on an episode's page: delete just this one. Sonarr is asked first, since the file may hold other episodes too. */
async function deleteEpisode(e, after) {
  let f;
  try { f = (await api(`/library/show/${e.seriesId}/files`)).files.find((x) => x.episodes.some((y) => y.id === e.id)); } catch (err) { toast('That didn\'t work', err.message, 'err'); return; }
  if (!f) { toast('That didn\'t work', 'Sonarr has no file for this episode any more.', 'err'); return; }
  const more = f.episodes.length > 1;
  deleteFiles({ kind: 'show', id: e.seriesId, title: `${e.show} · ${epLabel(e)}`, app: 'Sonarr', after, options: [
    { what: 'files', files: [f.id], many: more, head: more ? `Delete ${fileEps(f)}` : 'Delete this episode', size: f.size, unmonitor: true,
      text: more ? `These ${f.episodes.length} episodes are in one file, so they go together.` : 'The show and its other episodes stay.' },
  ] });
}

/** The list under "Pick episodes": one row for each file, by season, with a tick for a whole season. `changed` runs on every tick. */
function filePicker(showId, season, changed) {
  const el = h('div', { class: 'del-files', hidden: true }, h('p', { class: 'hint', text: 'Asking Sonarr what\'s there…' }));
  const picked = new Map();
  api(`/library/show/${showId}/files`).then(({ files }) => {
    // A file that runs over two seasons is listed once, under its first
    const mine = files.filter((f) => season == null || f.episodes.some((e) => e.season === season));
    const seasonFor = (f) => season ?? f.episodes[0].season;
    const nums = [...new Set(mine.map(seasonFor))].sort((a, b) => (a || 1e6) - (b || 1e6)); // specials last
    clear(el, mine.length ? nums.map((n) => {
      const list = mine.filter((f) => seasonFor(f) === n);
      const name = n ? `Season ${n}` : 'Specials';
      const all = h('input', { type: 'checkbox', 'aria-label': `Select all of ${n ? name.toLowerCase() : 'the specials'}` });
      const sync = () => { const c = list.filter((f) => picked.has(f.id)).length; all.checked = c === list.length; all.indeterminate = c > 0 && c < list.length; changed(); };
      const set = (f, on) => { if (on) picked.set(f.id, f); else picked.delete(f.id); };
      const rows = list.map((f) => {
        const box = h('input', { type: 'checkbox', onchange: () => { set(f, box.checked); sync(); } });
        const more = f.episodes.length > 1;
        return [box, h('label', { class: 'del-file' }, box,
          h('span', { class: 'grow' }, h('b', {}, h('span', { class: 'mono', text: more && f.episodes.some((e) => e.season !== n) ? f.episodes.map((e) => epLabel(e)).join(' + ') : fileEps(f) }), ` ${f.episodes.map((e) => e.title).join(' / ')}`),
            more ? h('span', { class: 'hint del-both', text: `${f.episodes.length} episodes in one file, so they go together` }) : null,
            f.quality ? h('span', { class: 'hint', text: f.quality }) : null),
          h('span', { class: 'mono del-size', text: f.size ? fmtBytes(f.size) : '' }))];
      });
      all.addEventListener('change', () => { const on = all.checked; list.forEach((f, i) => { set(f, on); rows[i][0].checked = on; }); sync(); });
      return h('div', { class: 'del-season', role: 'group', 'aria-label': name },
        h('label', { class: 'del-all' }, all, h('span', { class: 'grow', text: name }), h('span', { class: 'hint', text: 'Select all' })), rows.map((r) => r[1]));
    }) : h('p', { class: 'hint', text: 'Sonarr has no files here any more.' }));
  }).catch((err) => { clear(el, h('p', { class: 'err-line', text: err.message })); });
  return { el, picked };
}

/** Pick what to delete, see how much it frees, then confirm with a second button. Nothing is deleted without that. */
function deleteFiles(o) {
  const options = o.options.filter(Boolean);
  let pick = options[0];
  // "Pick episodes" has no files of its own yet: they come from the ticks in its list
  const lists = new Map(options.filter((x) => x.what === 'files' && !x.files).map((x) => [x, filePicker(o.id, x.season ?? null, () => { go.dataset.sure = ''; paint(); })]));
  const out = h('div');
  const keep = h('input', { type: 'checkbox', checked: true });
  const keepText = h('span');
  const keepRow = h('label', { class: 'mini-switch del-keep' }, keep, keepText);
  const go = h('button', { class: 'btn danger', type: 'submit' });
  const close = () => { if (dlg.open) dlg.close(); };
  // Choosing something else asks for the second press again, so "Yes, delete" never lands on what wasn't confirmed
  const radios = options.map((x, i) => [h('label', { class: 'del-opt' },
    h('input', { type: 'radio', name: 'del-what', checked: i === 0, onchange: () => { pick = x; go.dataset.sure = ''; paint(); } }),
    h('span', { class: 'grow' }, h('b', { text: x.head }), h('span', { class: 'hint', text: x.text })),
    h('span', { class: 'mono del-size', text: x.size ? fmtBytes(x.size) : '' })), lists.has(x) ? lists.get(x).el : null]);
  const f = h('form', { class: 'stack', novalidate: true }, h('div', { class: 'del-opts', role: 'radiogroup', 'aria-label': 'What to delete' }, radios), keepRow,
    h('p', { class: 'hint', text: 'Files are deleted from your disks by Radarr or Sonarr. This can\'t be undone.' }), out,
    h('div', { class: 'btns' }, go, h('button', { class: 'btn ghost', type: 'button', text: 'Cancel', onclick: close })));
  const dlg = h('dialog', { class: 'sheet del', 'aria-label': `Delete files for ${o.title}` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: '// Free up space' }), h('h2', { text: o.title })),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })), f);
  dlg.addEventListener('close', () => takeAway(dlg));
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { files } = chosen();
    if (files && !files.length) return;
    if (go.dataset.sure !== '1') { go.dataset.sure = '1'; paint(); return; }
    busy(go, true, 'Deleting…');
    try {
      const r = await api(`/library/${o.kind}/${o.id}/delete`, { method: 'POST', body: { what: pick.what, season: pick.season, files, unmonitor: !!pick.unmonitor && keep.checked, confirm: true } });
      close();
      toast(r.message, r.freed ? `${fmtBytes(r.freed)} freed` : '');
      if (pick.what === 'all') location.hash = o.kind === 'movie' ? '#/library?tab=movies&sort=size' : '#/library?tab=shows&sort=size';
      // Some episodes of this season are still there: stay on the page
      else if (o.after && !(lists.has(pick) && lists.get(pick).el.querySelector('.del-file input:not(:checked)'))) location.hash = o.after;
      else route();
    } catch (err) { msg(out, err.message); go.dataset.sure = ''; busy(go, false); paint(); }
  });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);
  paint();
  /** What the chosen option would delete right now */
  function chosen() {
    if (!lists.has(pick)) return { files: pick.files, size: pick.size, many: pick.many || pick.what === 'season', count: 0 };
    const fs = [...lists.get(pick).picked.values()];
    const count = fs.reduce((a, f) => a + f.episodes.length, 0);
    return { files: fs.map((f) => f.id), size: fs.reduce((a, f) => a + f.size, 0), many: count !== 1, count };
  }
  function paint() {
    const c = chosen();
    for (const [x, l] of lists) l.el.hidden = x !== pick;
    keepRow.hidden = !pick.unmonitor;
    keepText.textContent = `Stop ${o.app} downloading ${c.many ? 'them' : 'it'} again by itself`;
    const none = !!c.files && !c.files.length;
    go.disabled = none;
    const size = `${c.count ? ` ${plural(c.count, 'episode')}` : ''}${c.size ? ` · ${fmtBytes(c.size)}` : ''}`;
    go.textContent = none ? 'Delete' : go.dataset.sure === '1' ? `Yes, delete${size}` : `Delete${size}`;
    go.classList.toggle('sure', go.dataset.sure === '1');
  }
}

/* ================= Find releases (admin): search indexers by hand, grab one ================= */

/** Every season Sonarr knows, with how many episodes are on disk (admins get this from the server). */
const showSeasons = (s) => ((s.admin && s.admin.seasons && s.admin.seasons.length) ? s.admin.seasons : s.seasons.map((n) => ({ number: n, have: 0, want: 0 })));
const ageText = (hours) => { if (hours < 1) return 'just now'; if (hours < 48) return `${Math.round(hours)} h old`; const d = Math.round(hours / 24); return d < 60 ? `${d} days old` : d < 730 ? `${Math.round(d / 30)} months old` : `${Math.round(d / 365)} years old`; };
const QUALITY_BANDS = [['all', 'Any quality'], ['2160', '4K'], ['1080', '1080p'], ['720', '720p'], ['sd', 'SD']];
const SIZE_BANDS = [['0', 'Any size'], ['2', 'Under 2 GB'], ['5', 'Under 5 GB'], ['10', 'Under 10 GB'], ['20', 'Under 20 GB'], ['50', 'Under 50 GB']];

function releasePanel(o) {
  const show = o.kind === 'season';
  const eps = o.episodes || [];
  const P = {
    season: show ? (o.season || (o.seasons.find((x) => x.want > x.have) || o.seasons[0] || {}).number) : null,
    ep: (show && o.ep) || null, mode: 'all', sort: 'best', limit: 40, job: null, poll: null, seq: 0,
  };
  const sub = h('p', { class: 'muted', style: 'margin-top:4px' });
  const status = h('div', { class: 'rel-status', role: 'status' });
  const list = h('div', { class: 'rel-list' });
  const tabsBox = h('div', { class: 'rel-tabs' });
  const epBox = h('div', { class: 'rel-eps' });
  const foot = h('p', { class: 'hint rel-foot' });
  const hideBad = h('input', { type: 'checkbox' });
  const quality = h('select', { class: 'input', 'aria-label': 'Quality' }, QUALITY_BANDS.map(([v, t]) => h('option', { value: v, text: t })));
  const size = h('select', { class: 'input', 'aria-label': 'Size' }, SIZE_BANDS.map(([v, t]) => h('option', { value: v, text: t })));
  const sort = h('select', { class: 'input', 'aria-label': 'Sort' }, [['best', `${o.app}'s best first`], ['size', 'Smallest first'], ['bitrate', 'Lowest bitrate first'], ['age', 'Newest first']].map(([v, t]) => h('option', { value: v, text: t })));
  const again = h('button', { class: 'btn', type: 'button', text: 'Search again', hidden: true, onclick: () => search(true) });
  const picker = show && o.seasons.length ? h('select', { class: 'input', 'aria-label': 'Season', onchange: (e) => { P.season = Number(e.target.value); P.ep = null; search(false); } },
    o.seasons.map((x) => h('option', { value: x.number, selected: x.number === P.season, text: `Season ${x.number}${x.want ? ` · ${x.have} of ${x.want} on disk` : ''}` }))) : null;
  const close = () => { clearInterval(P.poll); if (dlg.open) dlg.close(); };
  const dlg = h('dialog', { class: 'sheet rel', 'aria-label': `Find releases for ${o.title}` },
    h('div', { class: 'sheet-head' },
      h('div', { class: 'grow' }, h('p', { class: 'lbl', text: `// Find releases · ${o.app}` }), h('h2', { text: o.title }), sub),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })),
    h('div', { class: 'toolbar rel-tools' }, picker, quality, size, sort, h('label', { class: 'mini-switch' }, hideBad, h('span', { text: 'Hide rejected' })), again),
    show ? tabsBox : null, show ? epBox : null, status, list, foot);
  dlg.addEventListener('close', () => { clearInterval(P.poll); takeAway(dlg); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  for (const el of [hideBad, quality, size, sort]) el.addEventListener('change', () => { P.limit = 40; paint(); });
  document.body.append(dlg);
  dlg.showModal();
  onLeave(close);

  const seasonEps = () => eps.filter((e) => e.season === P.season);
  const epCount = () => { const x = (o.seasons || []).find((y) => y.number === P.season); return (x && x.want) || seasonEps().filter((e) => e.aired).length || seasonEps().length; };
  /** Minutes of video in one release, for the bitrate estimate: the movie, or the episodes it covers. */
  function minutesIn(r) {
    if (!show) return o.runtime || 0;
    const mine = seasonEps();
    const runs = mine.map((e) => e.runtime).filter(Boolean).sort((a, b) => a - b);
    const per = runs.length ? runs[Math.floor(runs.length / 2)] : 0;
    const n = r.fullSeason ? epCount() : Math.max(1, r.episodes.length);
    return per * n;
  }
  const mbps = (r) => { const m = minutesIn(r); return m ? Math.round((r.size * 8) / (m * 60) / 1e5) / 10 : null; };
  search(false);

  async function search(fresh) {
    clearInterval(P.poll);
    const my = ++P.seq;
    const e = P.ep ? seasonEps().find((x) => x.number === P.ep) : null;
    sub.textContent = show ? (e ? `Season ${P.season} · Episode ${e.number}${e.title ? ` · ${e.title}` : ''}` : `Season ${P.season}`) : 'Movie';
    again.hidden = true;
    P.job = null;
    P.limit = 40;
    clear(list);
    foot.textContent = '';
    paintTabs();
    const body = e ? { kind: 'episode', id: e.id, fresh } : { kind: o.kind, id: o.id, season: P.season, fresh };
    let d;
    try { d = await api('/releases/search', { method: 'POST', body }); } catch (err) { return failed(err.message); }
    if (my !== P.seq) return;
    take(d, my);
    if (d.status === 'searching') {
      P.poll = setInterval(async () => {
        try { const j = await api(`/releases/job/${d.job}`); if (my === P.seq) take(j, my); } catch (err) { clearInterval(P.poll); failed(err.message); }
      }, 1500);
    }
  }
  function failed(text) {
    clear(status, h('p', { class: 'err-line', text }), h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: () => search(true) }));
  }
  function take(d, my) {
    if (my !== P.seq) return;
    P.job = d;
    if (d.status === 'searching') {
      const pct = Math.min(95, Math.round((d.elapsed / d.timeout) * 100));
      clear(status, h('p', null, rolling(), ` Asking your indexers through ${d.app}… ${d.elapsed} s`),
        h('p', { class: 'hint', text: 'This usually takes 10 to 90 seconds. You can leave it open.' }), h('div', { style: 'margin-top:8px' }, bar(pct)));
      return;
    }
    clearInterval(P.poll);
    if (d.status === 'failed') return failed(d.error);
    again.hidden = false;
    // A season search opens on the packs when there are any; one episode shows everything
    if (show && !P.ep) P.mode = d.releases.some((r) => r.fullSeason) ? 'packs' : 'episodes';
    else P.mode = 'all';
    paint();
  }
  /** Season packs · Episodes · All, then a row of episode numbers: pick one to search for just that episode. */
  function paintTabs() {
    if (!show) return;
    const all = (P.job && P.job.status === 'done' && P.job.releases) || [];
    const packs = all.filter((r) => r.fullSeason).length;
    const tab = (k, text) => h('button', { type: 'button', 'aria-pressed': P.mode === k ? 'true' : 'false', text, onclick: () => {
      if (P.ep && k === 'packs') { P.ep = null; return search(false); } // packs only come back from a whole-season search
      P.mode = k; P.limit = 40; paint();
    } });
    clear(tabsBox, h('div', { class: 'seg small', role: 'group', 'aria-label': 'Packs or episodes' },
      tab('packs', `Season packs${P.job && !P.ep ? ` · ${packs}` : ''}`), tab('episodes', `Episodes${P.job ? ` · ${all.length - packs}` : ''}`), tab('all', 'All')));
    const mine = seasonEps();
    if (!mine.length) return clear(epBox);
    const whole = h('button', { type: 'button', class: 'epn whole', 'aria-pressed': !P.ep ? 'true' : 'false', text: 'Whole season', onclick: () => { if (P.ep) { P.ep = null; search(false); } } });
    clear(epBox, h('span', { class: 'lbl', text: 'Search one episode' }), h('div', { class: 'epn-row' }, whole, mine.map((e) => h('button', {
      type: 'button', class: `epn${e.hasFile ? ' has' : e.aired ? ' missing' : ' future'}`, 'aria-pressed': P.ep === e.number ? 'true' : 'false', text: String(e.number),
      title: `${e.title || `Episode ${e.number}`} · ${e.hasFile ? 'on disk' : e.aired ? 'missing' : 'not aired yet'}`,
      'aria-label': `Episode ${e.number}${e.title ? `, ${e.title}` : ''}, ${e.hasFile ? 'on disk' : e.aired ? 'missing' : 'not aired yet'}`,
      onclick: () => { if (P.ep === e.number) return; P.ep = e.number; search(false); },
    }))), h('span', { class: 'hint', style: 'margin:0', text: 'Green: on disk · gold: missing' }));
  }
  function paint() {
    paintTabs();
    if (!P.job || P.job.status !== 'done') return;
    const all = P.job.releases;
    const q = quality.value;
    const maxGb = Number(size.value);
    let rows = all.filter((r) => (q === 'all' ? true : q === 'sd' ? r.resolution > 0 && r.resolution < 720 : r.resolution === Number(q)))
      .filter((r) => !maxGb || r.size <= maxGb * 1e9)
      .filter((r) => !(hideBad.checked && r.rejected));
    if (show && P.mode === 'packs') rows = rows.filter((r) => r.fullSeason);
    if (show && P.mode === 'episodes') rows = rows.filter((r) => !r.fullSeason);
    if (P.sort !== sort.value) P.sort = sort.value;
    if (P.sort !== 'best') {
      const key = { size: (r) => r.size, bitrate: (r) => mbps(r) ?? 1e9, age: (r) => r.ageHours }[P.sort];
      rows = [...rows].sort((a, b) => (a.rejected - b.rejected) || key(a) - key(b) || a.n - b.n);
    }
    const okPacks = all.filter((r) => r.fullSeason && !r.rejected).sort((a, b) => a.size - b.size);
    const smallest = okPacks[0];
    const nPacks = all.filter((r) => r.fullSeason).length;
    const when = P.job.finished && Date.now() - P.job.finished > 30000 ? ` · from ${ago(P.job.finished)}` : '';
    clear(status, h('p', { class: 'muted', text: `${plural(all.length, 'release')}${show && !P.ep ? ` · ${plural(nPacks, 'season pack')}` : ''} · showing ${Math.min(rows.length, P.limit)}${rows.length > P.limit ? ` of ${rows.length}` : ''}${when}` }));
    // How a pack compares with grabbing every episode on its own
    foot.textContent = '';
    if (show && !P.ep && smallest) {
      const singles = all.filter((r) => !r.fullSeason && !r.rejected && r.episodes.length);
      const per = {};
      for (const r of singles) for (const n of r.episodes) per[n] = Math.min(per[n] ?? Infinity, r.size / r.episodes.length);
      const known = Object.values(per);
      if (known.length) foot.textContent = `Every episode one by one ≈ ${fmtBytes((known.reduce((a, b) => a + b, 0) / known.length) * epCount())} · smallest season pack ${fmtBytes(smallest.size)}`;
    }
    if (!all.length) return clear(list, h('div', { class: 'empty' }, h('b', { text: 'Nothing found' }), `Your indexers have nothing for this ${P.ep ? 'episode' : show ? 'season' : 'movie'} right now. Try again later, or check your indexers in ${P.job.app}.`));
    if (!rows.length) {
      const why = show && P.mode === 'packs' && !nPacks ? 'No season packs yet. Look under Episodes, or pick one episode above. Packs usually show up once a season has finished airing.' : 'Change the filters to see more.';
      return clear(list, h('div', { class: 'empty' }, h('b', { text: show && P.mode === 'packs' && !nPacks ? 'No season packs' : 'Nothing matches' }), why));
    }
    clear(list, rows.slice(0, P.limit).map((r) => releaseRow(r, r === smallest)),
      rows.length > P.limit ? h('button', { class: 'btn small', type: 'button', style: 'margin:12px auto 0;display:flex', text: `Show ${Math.min(40, rows.length - P.limit)} more`, onclick: () => { P.limit += 40; paint(); } }) : null);
  }
  function releaseRow(r, isSmallest) {
    const go = h('button', { class: `btn small ${r.rejected ? 'warn' : 'primary'}`, type: 'button', text: r.grabbed ? 'Grabbed' : 'Grab', disabled: !!r.grabbed });
    const confirmBox = h('div', { class: 'rel-confirm', hidden: true });
    go.addEventListener('click', () => {
      clear(confirmBox,
        h('span', { text: r.rejected ? `${P.job.app} turned this one down. Grab it anyway?` : 'Send this to your download client?' }),
        h('button', { class: `btn small ${r.rejected ? 'warn' : 'primary'}`, type: 'button', text: r.rejected ? 'Grab anyway' : 'Yes, grab it', onclick: async (e) => {
          const b = e.currentTarget;
          busy(b, true, 'Grabbing…');
          try {
            const out = await api('/releases/grab', { method: 'POST', body: { job: P.job.job, guid: r.guid, indexerId: r.indexerId } });
            r.grabbed = true;
            toast(out.message, 'It shows in Downloads in a moment.');
            clear(confirmBox, h('span', { class: 'ok-line', text: 'Grabbed. ' }), h('a', { href: '#/downloads', text: 'Open Downloads →', onclick: close }));
            go.textContent = 'Grabbed';
            go.disabled = true;
            go.hidden = false;
          } catch (err) { clear(confirmBox, h('span', { class: 'err-line', text: err.message })); }
        } }),
        h('button', { class: 'btn small ghost', type: 'button', text: 'Cancel', onclick: () => { confirmBox.hidden = true; go.hidden = false; } }));
      confirmBox.hidden = false;
      go.hidden = true;
    });
    const seeds = r.protocol === 'torrent' && r.seeders != null ? `${r.seeders} seeders` : null;
    const rate = mbps(r);
    const n = epCount();
    return h('div', { class: `rel-row${r.rejected ? ' bad' : ''}` },
      h('div', { class: 'grow' },
        h('div', { class: 'rel-title', text: r.title }),
        h('div', { class: 'chips' },
          r.fullSeason ? h('span', { class: 'chip up', text: 'Season pack' }) : null,
          isSmallest ? h('span', { class: 'chip ok', text: 'Smallest pack' }) : null,
          r.quality ? h('span', { class: 'chip', text: r.quality }) : null,
          h('span', { class: 'chip', text: r.fullSeason && n ? `${fmtBytes(r.size)} · ${fmtBytes(r.size / n)}/ep` : fmtBytes(r.size) }),
          rate ? h('span', { class: 'chip', title: 'Estimated from the size and the running time', text: `≈ ${rate} Mbps` }) : null,
          h('span', { class: 'chip', text: ageText(r.ageHours) }),
          h('span', { class: 'chip', style: `color:${r.protocol === 'torrent' ? 'var(--green)' : 'var(--amber)'}`, text: r.protocol === 'torrent' ? 'Torrent' : 'Usenet' }),
          seeds ? h('span', { class: `chip${r.seeders < 5 ? ' no' : ''}`, text: seeds }) : null,
          r.indexer ? h('span', { class: 'chip', text: r.indexer }) : null,
          !r.fullSeason && r.episodes.length ? h('span', { class: 'chip', text: r.episodes.length === 1 ? `E${r.episodes[0]}` : `E${r.episodes[0]}–E${r.episodes.at(-1)}` }) : null),
        r.rejected ? h('p', { class: 'rel-why', text: r.rejections.join(' · ') }) : null,
        confirmBox),
      go);
  }
}

/* ================= Video player ================= */

function browserCaps() {
  const v = document.createElement('video');
  const ok = (t) => (v.canPlayType(t) ? '1' : '0');
  const caps = { hevc: ok('video/mp4; codecs="hvc1.1.6.L120.90"'), ac3: ok('audio/mp4; codecs="ac-3"'), eac3: ok('audio/mp4; codecs="ec-3"') };
  // Safari (and every browser on an iPhone or iPad) can't open MKV files, and plays converted video best as HLS
  if (appleWebKit()) {
    if (!v.canPlayType('video/x-matroska')) caps.mkv = '0';
    if (v.canPlayType('application/vnd.apple.mpegurl')) caps.hls = '1';
  }
  return caps;
}
// What each converted quality needs from the connection (matches the server's MBPS table)
const QUALITY_MBPS = { 2160: 20, 1080: 8, 720: 4, 480: 2 };
function appleWebKit() {
  const ua = navigator.userAgent;
  return /CriOS|FxiOS|EdgiOS/.test(ua) || (/AppleWebKit/.test(ua) && !/Chrome\/|Chromium|Edg\/|Android/.test(ua));
}

/** WebVTT → [{ a, z, text }] (seconds). The server has already cleaned the text. */
function parseVtt(text) {
  const t = (m) => Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
  const re = /(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})/;
  const out = [];
  for (const block of String(text).replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [x, y] = lines[at].split('-->');
    const ma = re.exec(x);
    const mz = re.exec(y || '');
    if (ma && mz) out.push({ a: t(ma), z: t(mz), text: lines.slice(at + 1).join('\n') });
  }
  return out;
}

/** A cue's text as nodes: <i>, <b> and <u> become styled spans, line breaks stay, anything else is plain text. */
function cueNodes(text) {
  const out = [];
  const style = { i: 0, b: 0, u: 0 };
  for (const part of String(text).split(/(<\/?[ibu]>|\n)/i)) {
    if (!part) continue;
    const tag = /^<(\/?)([ibu])>$/i.exec(part);
    if (tag) { style[tag[2].toLowerCase()] += tag[1] ? -1 : 1; continue; }
    if (part === '\n') { out.push(h('br')); continue; }
    out.push(h('span', { class: ['i', 'b', 'u'].filter((k) => style[k] > 0).map((k) => `cue-${k}`).join(' '), text: part }));
  }
  return out;
}

/** Google's Cast library, loaded only in Chrome on a secure (https) page, the only place it works.
 *  Resolves true once a Chromecast can be looked for. */
let castLoading = null;
function castSdk() {
  if (castLoading) return castLoading;
  castLoading = new Promise((resolve) => {
    const ua = navigator.userAgent;
    if (!window.chrome || !window.isSecureContext || /iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(ua)) { resolve(false); return; }
    const timer = setTimeout(() => resolve(false), 15000);
    window.__onGCastApiAvailable = (ok) => {
      clearTimeout(timer);
      if (!ok || !window.cast || !window.cast.framework) { resolve(false); return; }
      try {
        cast.framework.CastContext.getInstance().setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
        resolve(true);
      } catch { resolve(false); }
    };
    const s = document.createElement('script');
    s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
    s.onerror = () => { clearTimeout(timer); resolve(false); };
    document.head.append(s);
  });
  return castLoading;
}

const CAP_SIZES = [60, 80, 100, 125, 150, 200]; // percent

async function renderWatch(kind, id, q) {
  stopAudio(true);
  const here = location.hash;
  const left = () => location.hash !== here; // they went somewhere else while this was loading: don't open the player over it
  let info;
  // Playing from a playlist or a collection: the server says what comes next in it
  const inList = new URLSearchParams([...q].filter(([k]) => k === 'list' || k === 'seed'));
  try { info = await api(`/library/${kind}/${id}${String(inList) ? `?${inList}` : ''}`); } catch (err) { if (!left()) { shell('/library', h('p', { class: 'err-line', text: err.message })); lightsOn(); } return; }
  if (left()) return;
  const isEp = kind === 'episode';
  const isExtra = kind === 'extra';
  const title = isEp ? info.show : isExtra ? info.parent.title : info.title;
  const from = info.from || null;
  const sub = [isEp ? `S${info.season} · E${info.number} · ${info.title}` : isExtra ? `${info.label} · ${info.title}` : (info.year ? String(info.year) : ''), from ? `${from.title}, ${from.n} of ${from.total}` : ''].filter(Boolean).join(' · ');
  const nextHref = (start) => `#/watch/${info.next.kind || 'episode'}/${info.next.id}${from || start ? `?${new URLSearchParams([...(from ? inList : []), ...(start ? [['from', '0']] : [])])}` : ''}`;
  document.title = `${title} · SignalBox`;
  const backHref = from ? `#/${from.kind}/${from.id}` : isEp ? `#/episode/${info.id}` : isExtra ? `#/${info.parent.kind}/${info.parent.id}` : `#/movie/${info.id}`;
  const key = `${kind}:${info.id}`;
  const tgCode = isExtra ? null : q.get('together'); // watching together: src/together.js has the clock
  let tg = null;
  let endTogether = null; // carries on alone
  let priming = false;
  const caps = browserCaps();
  let remote = null; // while this video plays on a Chromecast: { player, ctl, at(), seek(), detach() }

  const video = h('video', { playsinline: true, preload: 'metadata', 'aria-label': title, 'x-webkit-airplay': 'allow' });
  const playBtn = h('button', { class: 'vbtn main', type: 'button', 'aria-label': 'Play' }, icon('play'));
  const seek = h('input', { class: 'range', type: 'range', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Position' });
  const time = h('span', { class: 'vtime', text: '0:00 / 0:00' });
  const muteBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Mute' }, icon('vol'));
  const vol = h('input', { class: 'range vvol', type: 'range', min: 0, max: 100, value: 100, 'aria-label': 'Volume' });
  const speed = h('select', { class: 'input vspeed', style: 'width:auto;min-height:44px;background-color:rgba(10,12,16,.6)', 'aria-label': 'Speed' }, [0.75, 1, 1.25, 1.5, 2].map((v) => h('option', { value: v, text: `${v}×`, selected: v === 1 })));
  const audioSel = h('select', { class: 'input vspeed vq', style: 'width:auto;max-width:220px;min-height:44px;background-color:rgba(10,12,16,.6)', 'aria-label': 'Audio track', hidden: true });
  const qualSel = h('select', { class: 'input vspeed vq', style: 'width:auto;min-height:44px;background-color:rgba(10,12,16,.6)', 'aria-label': 'Quality', hidden: true });
  const capSel = h('select', { class: 'input vspeed vq', style: 'width:auto;max-width:200px;min-height:44px;background-color:rgba(10,12,16,.6)', 'aria-label': 'Subtitles', hidden: true });
  const capBox = h('div', { class: 'vcap', 'aria-live': 'off' });
  const capNoteBox = h('div', { class: 'capnote', role: 'status', hidden: true });
  const capBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Subtitle timing and size', title: 'Subtitle timing and size', 'aria-expanded': 'false', text: 'Aa' });
  const capMenu = h('div', { class: 'menu up capmenu', role: 'group', 'aria-label': 'Subtitle timing and size', hidden: true });
  const capWrap = h('div', { class: 'menu-wrap capwrap', hidden: true }, capBtn, capMenu);
  const fullBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Full screen' }, icon('full'));
  const castBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Cast to a TV', title: 'Cast to a TV', hidden: true }, icon('cast'));
  const airBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'AirPlay', title: 'AirPlay', hidden: true }, icon('airplay'));
  const tvBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Play on a TV', title: 'Play on a TV', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('tv'));
  const tvMenu = h('div', { class: 'menu up', role: 'menu', 'aria-label': 'Play on a TV', hidden: true });
  const tvWrap = h('div', { class: 'menu-wrap', hidden: true }, tvBtn, tvMenu);
  const nextBtn = info.next ? h('a', { class: 'vbtn', href: nextHref(), text: from ? 'Next ›' : 'Next episode ›' }) : null;
  const modeChip = h('span', { class: 'chip', style: 'margin-left:auto' });
  let sleepReady = false; // the button is there before the video is
  const zz = sleepMenu(isExtra ? '' : isEp ? 'episode' : 'movie', () => { if (sleepReady) sleepPicked(); else zz.paint(); });
  const overlay = h('div');
  const mark = h('div', { class: 'vmark', 'aria-hidden': 'true' });
  /** What a press just did, in the middle of the picture for a moment */
  const flash = (what, side = '') => {
    mark.className = `vmark ${side}`;
    clear(mark, /^[+−]/.test(what) ? what : icon(what));
    mark.getAnimations && mark.getAnimations().forEach((a) => a.cancel());
    move(mark, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none', offset: 0.2 }, { opacity: 1, transform: 'none', offset: 0.6 }, { opacity: 0, transform: 'scale(1.12)' }], 560, { easing: 'ease-out' });
  };
  const hop = (by) => { flash(by < 0 ? `−${-by}` : `+${by}`, by < 0 ? 'l' : 'r'); seekTo(now() + by); };
  const root = h('div', { class: 'watch', role: 'region', 'aria-label': 'Video player' }, video, mark,
    h('div', { class: 'vtop' }, h('a', { class: 'vbtn', href: backHref, 'aria-label': 'Back' }, icon('back')), h('div', { style: 'min-width:0' }, h('h1', { class: 'ellipsis', text: title }), h('div', { class: 'sub', text: sub })), modeChip),
    h('div', { class: 'vbar' }, seek,
      h('div', { class: 'vrow' }, playBtn,
        h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Back 10 seconds', text: '−10', onclick: () => hop(-10) }),
        h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Forward 30 seconds', text: '+30', onclick: () => hop(30) }),
        time, h('span', { class: 'grow' }), muteBtn, vol, audioSel, capSel, capWrap, qualSel, tgCode ? null : speed, zz.wrap, nextBtn, tgCode ? null : castBtn, airBtn, tgCode ? null : tvWrap, fullBtn)),
    capBox, capNoteBox, overlay);
  curtain(root);

  const retry = h('button', { class: 'btn primary', type: 'button', text: 'Try again', onclick: () => { if (tg) tg.stop(); renderWatch(kind, id, q); } });
  const showMsg = (heading, text, reasons = [], canRetry = false) => clear(overlay, h('div', { class: 'vmsg' }, h('div', { class: 'card' },
    h('h2', { text: heading }), h('p', { class: 'muted', style: 'margin:10px 0', text }), reasons.length ? h('ul', { class: 'muted', style: 'margin:0 0 14px;padding-left:18px' }, reasons.map((r) => h('li', { text: r }))) : null,
    h('div', { class: 'btns' }, canRetry ? retry : null, h('a', { class: `btn${canRetry ? '' : ' primary'}`, href: backHref, text: 'Go back' })))));

  // Ask the server how to play it: as it is, or converted
  let plan;
  const askPlan = async (extra = {}) => api(`/play/${kind}/${info.id}?${new URLSearchParams({ ...caps, ...extra })}`);
  try { plan = await askPlan(); } catch (err) { return showMsg('This can\'t play yet', err.message, [], true); }
  if (plan.mode === 'none') return showMsg('This file can\'t play', plan.why.join('. '));
  if (plan.mode !== 'direct' && !plan.canConvert) return showMsg('This browser can\'t play this file as it is', 'Converting is turned off on this server, so play it in Jellyfin or Plex instead.', plan.why);
  if (plan.mode !== 'direct' && plan.busy) return showMsg('The server is busy', 'It\'s already converting as many videos as it\'s allowed to. Try again in a few minutes.', plan.why, true);

  // A lower quality picked earlier on this device (say, for watching away from home) sticks
  const savedQ = Number(localStorage.getItem('sb.quality')) || null;
  if (savedQ && plan.canConvert && plan.video && savedQ < plan.video.height - 8) {
    try { plan = await askPlan({ height: savedQ }); } catch { /* keep the first plan */ }
  }
  // AirPlay: the Apple TV fetches the video itself, without this browser's sign-in, so Safari's
  // addresses carry a key for this one video
  const canAir = !!window.WebKitPlaybackTargetAvailabilityEvent;
  let airKey = '';
  if (canAir) { try { airKey = (await api(`/cast/${kind}/${info.id}`, { method: 'POST' })).key; } catch { /* plays here, just not on AirPlay */ } }
  const withKey = (u) => (airKey ? `${u}${u.includes('?') ? '&' : '?'}k=${encodeURIComponent(airKey)}` : u);
  let mode = plan.mode;
  let audioN = plan.audio;
  let height = savedQ && plan.mode !== 'direct' && plan.video && savedQ < plan.video.height - 8 ? savedQ : null;
  let offset = 0; // converted streams start at `offset` seconds into the file
  let pendingSeek = 0;
  const spinner = h('div', { class: 'vwait', hidden: true }, rolling(40), h('span', { text: mode === 'direct' ? 'Loading…' : 'Converting… this takes a few seconds' }));
  let started = false;
  const total = () => plan.duration || (Number.isFinite(video.duration) ? video.duration : 0);
  // Direct play and HLS run on the file's own clock; a converted MP4 stream starts at `offset`
  const native = () => mode === 'direct' || mode === 'hls';
  let moving = null; // on the way to this place: the video isn't there yet
  let loads = 0;
  const now = () => (moving != null ? moving : (native() ? 0 : offset) + (video.currentTime || 0));
  const bufferedEnd = () => (video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0);
  const hlsHeight = () => height || Math.min(720, plan.height || 720); // Auto starts at 720p
  const src = (start) => withKey(mode === 'direct'
    ? `/api/stream/${kind}/${info.id}`
    : mode === 'hls'
      ? (height ? `/api/play/${kind}/${info.id}/hls/index.m3u8?${new URLSearchParams({ audio: String(audioN), height: String(height) })}` : `/api/play/${kind}/${info.id}/hls/master.m3u8?${new URLSearchParams({ audio: String(audioN) })}`)
      : `/api/play/${kind}/${info.id}/stream?${new URLSearchParams({ ...caps, start: String(Math.round(start * 1000) / 1000), audio: String(audioN), mode, ...(height ? { height: String(height) } : {}) })}`);
  function paintMode() {
    const label = mode === 'direct' ? 'Direct play' : mode === 'audio' ? 'Converting audio' : mode === 'hls' ? `Converting · ${height ? `${height}p` : 'Auto'}` : `Converting · ${plan.height || height || plan.maxHeight}p`;
    modeChip.textContent = label;
    modeChip.className = `chip ${mode === 'direct' ? 'ok' : 'maybe'}`;
    modeChip.title = plan.why.join('. ');
  }
  function load(start, autoplay = true) {
    clear(overlay);
    const n = ++loads;
    stopRun();
    paintMode();
    if (native()) { pendingSeek = start; if (!video.src.endsWith(src(0))) video.src = src(0); else video.currentTime = start; }
    else if (mode === 'audio' && start > 0) { loadCopied(start, autoplay, n); return; }
    else { offset = Math.max(0, start); pendingSeek = 0; video.src = src(offset); }
    if (autoplay) video.play().catch(() => {});
  }
  /** With the video copied as it is, a stream can only start on a whole picture (a keyframe), which can be many seconds
   *  before the place asked for. So: ask where that is, start there, and run up to the place itself. */
  async function loadCopied(start, autoplay, n) {
    moving = start;
    pendingSeek = 0;
    spinner.hidden = false;
    video.pause();
    let at = null;
    try { at = (await api(`/play/${kind}/${info.id}/start?t=${start.toFixed(3)}`)).at; } catch { /* carry on without it */ }
    if (n !== loads) return;
    offset = at != null ? at : start;
    video.preload = 'auto';
    video.src = src(at > 0 ? at + 0.02 : offset); // just past it, so rounding can't land on the one before
    runUp(start, autoplay);
  }
  let run = null; // running up to a place: { muted, timer }
  let pace = 1; // the speed to go back to afterwards
  /** Browsers can't skip inside a stream that's still being made, only play it. So this plays it out of sight, silent
   *  and fast, up to the place asked for: a second or so. */
  function runUp(t, autoplay) {
    stopRun();
    moving = t;
    const t0 = Date.now();
    run = { muted: video.muted, timer: setInterval(() => {
      if (video.readyState < 2 && !video.error && Date.now() - t0 < 60000) return;
      const left = t - offset - video.currentTime;
      if (left > 0.05 && !video.ended && !video.error && Date.now() - t0 < 20000) {
        spinner.hidden = false;
        video.playbackRate = left > 1.5 ? 8 : left > 0.4 ? 3 : 1;
        if (video.paused) { video.muted = true; root.classList.add('running'); video.play().catch(() => {}); }
        return;
      }
      if (video.error) autoplay = false;
      video.pause();
      stopRun();
      spinner.hidden = true;
      if (autoplay) video.play().catch(() => {});
    }, 30) };
    S.timers.push(run.timer);
  }
  function stopRun() {
    moving = null;
    if (!run) return;
    clearInterval(run.timer);
    video.muted = run.muted;
    video.playbackRate = pace;
    root.classList.remove('running');
    const r = run;
    setTimeout(() => { if (run === r) { run = null; if (!video.paused) started = true; paintPlay(); } }, 60); // its own play and pause events come in just after this
  }
  function seekTo(t) {
    t = Math.max(0, Math.min(t, (total() || 1) - 1));
    if (tg) { tg.seek(t); return; } // everyone goes there
    jumpTo(t);
  }
  const canSkip = (to) => { for (let i = 0; i < video.seekable.length; i++) if (to >= video.seekable.start(i) && to <= video.seekable.end(i)) return true; return false; };
  function jumpTo(t) {
    if (native()) { video.currentTime = t; return; }
    const to = t - offset;
    const go = !tg && (moving != null || !video.paused || !started);
    if (moving == null && to >= 0 && to <= bufferedEnd() - 0.5 && canSkip(to)) video.currentTime = to; // already have it
    else if (moving == null && video.readyState >= 2 && to > video.currentTime && to < video.currentTime + 12) runUp(t, go);
    else load(t, go);
  }
  const reload = (at) => load(at, !tg && !video.paused); // another track or quality
  function togglePlay() {
    if (started || tg) flash(video.paused ? 'play' : 'pause');
    if (tg) tg.toggle(); else if (video.paused) video.play(); else video.pause();
  }

  // Audio tracks and quality
  if (plan.audioTracks.length > 1) {
    audioSel.hidden = false;
    add(audioSel, plan.audioTracks.map((a) => h('option', { value: a.n, text: a.label, selected: a.n === audioN })));
    audioSel.addEventListener('change', async () => {
      const at = now();
      try { plan = await askPlan({ audio: audioSel.value, ...(height ? { height } : {}) }); } catch (err) { toast('Couldn\'t switch tracks', err.message, 'err'); return; }
      mode = plan.mode; audioN = plan.audio;
      reload(at);
    });
  }
  // Converted for an Apple device, the file's own height is a choice too (the first option is Auto)
  const heights = [2160, 1080, 720, 480].filter((x) => x <= plan.maxHeight && (!plan.video || (plan.mode === 'hls' ? x <= plan.video.height + 8 : x < plan.video.height - 8)));
  if (plan.canConvert && heights.length) {
    qualSel.hidden = false;
    add(qualSel, h('option', { value: '', text: plan.mode === 'hls' ? 'Auto quality' : 'Original quality' }), heights.map((x) => h('option', { value: x, text: `${x}p · ${QUALITY_MBPS[x]} Mbps`, selected: x === height })));
    qualSel.addEventListener('change', async () => {
      const at = now();
      height = Number(qualSel.value) || null;
      if (height) localStorage.setItem('sb.quality', String(height)); else localStorage.removeItem('sb.quality');
      try { plan = await askPlan({ audio: String(audioN), ...(height ? { height } : {}) }); } catch (err) { toast('Couldn\'t change quality', err.message, 'err'); return; }
      mode = plan.mode === 'hls' ? 'hls' : height ? 'full' : plan.mode;
      reload(at);
    });
  }

  // Subtitles: drawn by SignalBox itself (not the browser's <track>), so they stay in step on converted
  // streams that start partway in. The choice is remembered by language on this device.
  // Text ones are drawn as text; picture ones (Blu-ray and DVD rips) are pictures laid over the video.
  let cues = [];
  let capOn = '';
  let pics = null; // the picture track that's on: { track, box, size, dar, since, until, cues, seen, asking, askedAt }
  const tracks = Array.isArray(plan.subtitles) ? plan.subtitles : [];
  const textTracks = tracks.filter((x) => !x.picture); // what a Chromecast can show
  const savedShifts = () => { try { return JSON.parse(localStorage.getItem('sb.capshift')) || {}; } catch { return {}; } };
  let capShift = Number(savedShifts()[key]) || 0; // seconds later (or earlier, below 0) than the file says, for this title
  let capSize = CAP_SIZES.includes(Number(localStorage.getItem('sb.capsize'))) ? Number(localStorage.getItem('sb.capsize')) : 100;
  const paintCap = () => {
    if (pics) { paintPics(); return; }
    const t = now() - capShift;
    const c = capOn ? cues.find((x) => t >= x.a && t <= x.z) : null;
    if ((c && capBox.dataset.at === String(c.a)) || (!c && !capBox.firstChild)) return;
    capBox.dataset.at = c ? String(c.a) : '';
    clear(capBox, c ? h('span', {}, cueNodes(c.text)) : null);
  };
  const picSrc = (name) => `/api/play/${kind}/${info.id}/subs/${pics.track.id}/${name}`;
  /** Which pictures come up around here. The server reads them out of the file as it goes, so this asks again
   *  every few seconds until it has caught up, and later whenever what we have runs out. */
  async function askPics(t) {
    const me = pics;
    if (me.asking || Date.now() - me.askedAt < (me.asked < 6 ? 700 : 2500)) return;
    me.asking = true;
    me.asked += 1;
    me.askedAt = Date.now();
    try {
      const d = await api(`/play/${kind}/${info.id}/subs/${me.track.id}.json?at=${Math.max(0, t).toFixed(1)}`);
      if (pics !== me) return;
      Object.assign(me, { box: d.box, size: d.size, dar: d.dar, since: d.since, until: d.until, cues: d.cues, fails: 0 });
      if (d.until > t) { if (me.told) capNoteBox.hidden = true; } else if (me.asked >= 4 && !me.told) { me.told = true; capNote('Reading the subtitles from the file. They\'ll show in a moment.', 8000); }
    } catch (err) {
      if (pics !== me) return;
      me.fails = (me.fails || 0) + 1;
      if (me.fails === 4) toast('Couldn\'t load those subtitles', err.message, 'err');
      me.askedAt = Date.now() + me.fails * 3000; // ask less often while it isn't working
    } finally { me.asking = false; }
    paintPics();
  }
  function paintPics() {
    const t = now() - capShift;
    if (t < pics.since || t > pics.until - (pics.until < 1e6 ? 60 : 0)) askPics(t);
    let c = null;
    let next = null;
    for (const x of pics.cues) { if (x.s > t) { next = x; break; } if (t < x.e) c = x; }
    if (next && next.s - t < 20) for (const x of next.pics) if (!pics.seen.has(x[4])) { const im = new Image(); im.src = picSrc(x[4]); pics.seen.set(x[4], im); if (pics.seen.size > 12) pics.seen.delete(pics.seen.keys().next().value); }
    const id = c ? String(c.s) : '';
    if (capBox.dataset.at !== id || !!capBox.firstChild !== !!c) {
      capBox.dataset.at = id;
      clear(capBox, c ? c.pics.map((x) => h('img', { src: picSrc(x[4]), alt: '', draggable: 'false' })) : null);
    }
    if (c) placePics(c);
  }
  /** Lays the pictures where the disc had them: over the video's own rectangle, not the black bars of the window */
  function placePics(c) {
    const W = root.clientWidth, H = root.clientHeight;
    const dar = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : pics.dar;
    const vw = Math.min(W, H * dar), vh = vw / dar;
    const [bx, by, bw, bh] = pics.box;
    const cw = vw * bw, ch = vh * bh, left = (W - vw) / 2 + bx * vw, top = (H - vh) / 2 + by * vh;
    const k = capSize / 100;
    const floor = H - (root.classList.contains('idle') ? 8 : Math.max(150, root.querySelector('.vbar').offsetHeight - 10)); // the bar can wrap to two rows
    [...capBox.children].forEach((im, i) => {
      const [x, y, w, hh] = c.pics[i];
      const iw = (w / pics.size.w) * cw * k, ih = (hh / pics.size.h) * ch * k;
      const midX = left + ((x + w / 2) / pics.size.w) * cw;
      const low = y + hh / 2 > pics.size.h / 2; // bigger ones grow up from the bottom, or down from the top
      const y0 = low ? top + ((y + hh) / pics.size.h) * ch - ih : top + (y / pics.size.h) * ch;
      im.style.width = `${iw}px`;
      im.style.height = `${ih}px`;
      im.style.left = `${Math.max(0, Math.min(W - iw, midX - iw / 2))}px`;
      im.style.top = `${Math.max(0, low ? Math.min(y0, floor - ih) : y0)}px`;
    });
  }
  async function pickCaps(id) {
    capOn = id;
    cues = [];
    pics = null;
    clear(capBox);
    capBox.dataset.at = '';
    const tr = tracks.find((x) => x.id === id);
    capBox.classList.toggle('pics', !!(tr && tr.picture));
    capWrap.hidden = !tr;
    if (!tr) closeCapMenu();
    if (tr) localStorage.setItem('sb.captions', tr.language); else localStorage.setItem('sb.captions', 'off');
    if (!tr) return;
    if (tr.picture) { pics = { track: tr, cues: [], since: 0, until: -1, seen: new Map(), asked: 0, askedAt: 0 }; paintPics(); return; }
    try {
      const res = await fetch(`/api/play/${kind}/${info.id}/subs/${tr.id}.vtt`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
      if (capOn === id) { cues = parseVtt(await res.text()); paintCap(); }
    } catch (err) { toast('Couldn\'t load those subtitles', err.message, 'err'); }
  }
  // Timing and size, behind the Aa button (G and H on a keyboard move the timing too)
  let noteT;
  function capNote(text, ms = 1500) {
    capNoteBox.textContent = text;
    capNoteBox.hidden = false;
    clearTimeout(noteT);
    noteT = setTimeout(() => { capNoteBox.hidden = true; }, ms);
  }
  const shiftText = () => (capShift ? `${Math.abs(capShift).toFixed(1)} s ${capShift > 0 ? 'later' : 'earlier'}` : 'As in the file');
  const shiftNow = h('output', { class: 'capval', 'aria-live': 'polite' });
  const sizeNow = h('output', { class: 'capval', 'aria-live': 'polite' });
  const shiftReset = h('button', { class: 'btn small ghost', type: 'button', text: 'Reset', 'aria-label': 'Reset the timing', onclick: () => moveCaps(-capShift) });
  const smaller = h('button', { class: 'vbtn', type: 'button', text: 'A−', 'aria-label': 'Smaller', onclick: () => sizeCaps(-1) });
  const bigger = h('button', { class: 'vbtn', type: 'button', text: 'A+', 'aria-label': 'Bigger', onclick: () => sizeCaps(1) });
  function paintCapMenu() {
    shiftNow.textContent = shiftText();
    shiftReset.hidden = !capShift;
    sizeNow.textContent = `${capSize}%`;
    smaller.disabled = capSize === CAP_SIZES[0];
    bigger.disabled = capSize === CAP_SIZES[CAP_SIZES.length - 1];
    capBox.style.setProperty('--cap', String(capSize / 100));
  }
  function moveCaps(by) {
    capShift = Math.max(-300, Math.min(300, Math.round((capShift + by) * 10) / 10));
    const all = savedShifts();
    delete all[key];
    if (capShift) all[key] = capShift;
    localStorage.setItem('sb.capshift', JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200)))); // the last 200 titles are plenty
    paintCapMenu();
    paintCap();
  }
  function sizeCaps(by) {
    capSize = CAP_SIZES[Math.max(0, Math.min(CAP_SIZES.length - 1, CAP_SIZES.indexOf(capSize) + by))];
    localStorage.setItem('sb.capsize', String(capSize));
    paintCapMenu();
    paintCap();
  }
  const step = (by, label, name) => h('button', { class: 'vbtn', type: 'button', text: label, 'aria-label': name, onclick: () => moveCaps(by) });
  add(capMenu, h('div', { class: 'lbl', text: 'Timing' }),
    h('div', { class: 'caprow' }, step(-0.5, '−0.5', 'Half a second earlier'), step(-0.1, '−0.1', 'A tenth of a second earlier'), step(0.1, '+0.1', 'A tenth of a second later'), step(0.5, '+0.5', 'Half a second later')),
    h('div', { class: 'capline' }, shiftNow, shiftReset),
    h('p', { class: 'hint', text: 'Too late? Press minus. Kept for this title on this device.' }),
    h('div', { class: 'lbl', text: 'Size' }),
    h('div', { class: 'caprow' }, smaller, sizeNow, bigger));
  const capOutside = (e) => { if (!capWrap.contains(e.target)) closeCapMenu(); };
  function closeCapMenu() { capMenu.hidden = true; capBtn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', capOutside, true); }
  capBtn.addEventListener('click', () => {
    if (!capMenu.hidden) { closeCapMenu(); return; }
    capMenu.hidden = false;
    capBtn.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', capOutside, true);
  });
  onLeave(closeCapMenu);
  paintCapMenu();
  if (tracks.length) {
    capSel.hidden = false;
    const want = localStorage.getItem('sb.captions');
    const first = want && want !== 'off' ? (tracks.find((x) => x.language === want && !x.forced) || tracks.find((x) => x.language === want)) : null;
    add(capSel, h('option', { value: '', text: 'Subtitles off' }), tracks.map((x) => h('option', { value: x.id, text: x.label, selected: !!first && x.id === first.id })));
    capSel.addEventListener('change', () => pickCaps(capSel.value));
    if (first) pickCaps(first.id);
    // The browser reports its place only about 4 times a second, which is too coarse for a 0.1 s nudge
    every(100, () => { if (capOn && !remote) paintCap(); });
    video.addEventListener('seeked', paintCap);
  }

  const p = info.progress;
  const startAt = q.get('from') != null ? Number(q.get('from')) : (p && !p.done && p.pos > 30 ? p.pos : 0);
  video.addEventListener('loadedmetadata', () => {
    if (native() && pendingSeek > 0 && pendingSeek < video.duration - 5) { video.currentTime = pendingSeek; pendingSeek = 0; }
    if (!tgCode && moving == null) video.play().catch(() => {}); // autoplay may need a tap
  }, { once: false });
  if (!tgCode) load(startAt, true); // together, the room says where
  if (!tgCode && startAt > 30) {
    const chip = h('div', { class: 'resume-chip' }, h('span', { text: `Resumed at ${clock(startAt)}` }), h('button', { class: 'btn small', type: 'button', text: 'Start over', onclick: () => { seekTo(0); chip.remove(); } }));
    root.append(chip);
    setTimeout(() => chip.remove(), 7000);
  }

  video.addEventListener('error', () => {
    if (!video.getAttribute('src')) return;
    if (mode === 'direct' && plan.canConvert) {
      // The browser said it could, then couldn't: convert instead
      mode = caps.hls === '1' ? 'hls' : 'audio';
      plan.why = ['Your browser stopped on this file, so SignalBox is converting it'];
      toast('Switching to converted playback', 'Your browser couldn\'t play the file as it is.');
      load(now(), !tg);
      return;
    }
    showMsg('This video didn\'t play', mode === 'direct' ? 'Your browser couldn\'t play this file, and converting is turned off.' : 'Converting stopped. The server may be busy, or ffmpeg hit a problem with this file.', plan.why);
  });
  const paintPlay = () => { clear(playBtn, icon(video.paused ? 'play' : 'pause')); playBtn.setAttribute('aria-label', video.paused ? 'Play' : 'Pause'); };
  const checkIn = (keepalive = false) => { if (started && total() && !isExtra) saveProgress(key, now(), total(), keepalive, { mode, paused: video.paused }); };
  video.addEventListener('play', () => { if (run) return; started = true; if (tg && !priming) tg.happened('play'); paintPlay(); poke(); });
  video.addEventListener('pause', () => { if (run) return; if (tg && !priming) tg.happened('pause'); paintPlay(); root.classList.remove('idle'); checkIn(); });
  playBtn.addEventListener('click', togglePlay);
  video.addEventListener('click', togglePlay);
  video.addEventListener('dblclick', () => toggleFull());
  let dragging = false;
  // Preview pictures above the seek bar while dragging (or hovering with a mouse)
  const prevImg = h('img', { alt: '', hidden: true });
  const prevTime = h('span', { class: 'mono' });
  const prev = h('div', { class: 'vprev', hidden: true, 'aria-hidden': 'true' }, prevImg, prevTime);
  seek.after(prev);
  let prevStep = -1;
  let prevTimer = null;
  prevImg.addEventListener('load', () => { prevImg.hidden = false; });
  prevImg.addEventListener('error', () => { prevImg.hidden = true; });
  function preview(frac) {
    const d = total();
    if (!d) return;
    frac = Math.max(0, Math.min(1, frac));
    const t = frac * d;
    prev.hidden = false;
    prevTime.textContent = clock(t);
    const bar = seek.parentElement.getBoundingClientRect();
    const r = seek.getBoundingClientRect();
    const half = (prev.offsetWidth || 160) / 2;
    prev.style.left = `${Math.max(half, Math.min(bar.width - half, r.left - bar.left + frac * r.width))}px`;
    const step = Math.round(t / 10) * 10;
    if (plan.thumbs && step !== prevStep) {
      prevStep = step;
      clearTimeout(prevTimer);
      prevTimer = setTimeout(() => { prevImg.src = `/api/play/${kind}/${info.id}/thumb?t=${step}`; }, 80);
    }
  }
  const hidePreview = () => { prev.hidden = true; clearTimeout(prevTimer); };
  seek.addEventListener('input', () => { dragging = true; const t = (seek.value / 1000) * total(); time.textContent = `${clock(t)} / ${clock(total())}`; setRange(seek, seek.value / 10); preview(seek.value / 1000); });
  seek.addEventListener('change', () => { seekTo((seek.value / 1000) * total()); dragging = false; hidePreview(); });
  seek.addEventListener('mousemove', (e) => { const r = seek.getBoundingClientRect(); preview((e.clientX - r.left) / r.width); });
  seek.addEventListener('mouseleave', () => { if (!dragging) hidePreview(); });
  seek.addEventListener('touchend', () => setTimeout(hidePreview, 300));

  // Never a black screen forever: a spinner while it loads, and after 40 seconds with nothing playing, say what the server said
  root.append(spinner);
  video.addEventListener('waiting', () => { spinner.hidden = false; });
  for (const e of ['playing', 'canplay']) video.addEventListener(e, () => { if (moving == null) spinner.hidden = true; });
  let lastT = -1;
  let stuckSince = Date.now();
  every(5000, async () => {
    if (video.paused || overlay.firstChild) { stuckSince = Date.now(); lastT = video.currentTime; return; }
    if (video.currentTime !== lastT) { lastT = video.currentTime; stuckSince = Date.now(); return; }
    if (Date.now() - stuckSince < 40000) return;
    stuckSince = Infinity; // say it once
    let said = '';
    if (mode !== 'direct') {
      const n = Math.max(0, Math.floor(now() / 6));
      const url = mode === 'hls' ? `/api/play/${kind}/${info.id}/hls/${n}.ts?${new URLSearchParams({ audio: String(audioN), height: String(hlsHeight()) })}` : src(now());
      try {
        const r = await fetch(url, { credentials: 'same-origin' });
        if (r.ok) { said = `The server is sending the video (${r.headers.get('content-type') || 'unknown type'}), but this browser isn't playing it.`; r.body && r.body.cancel && r.body.cancel(); }
        else said = (await r.json().catch(() => ({}))).error || `The server answered ${r.status}.`;
      } catch (err) { said = `Couldn't reach the server: ${err.message}`; }
    }
    spinner.hidden = true;
    showMsg('This video is stuck', said || 'Nothing has played for 40 seconds. The connection may be too slow: try a lower quality.', [`Playing as: ${modeChip.textContent}`], true);
  });
  video.addEventListener('timeupdate', () => {
    const d = total();
    if (!d) return;
    if (!dragging) { seek.value = String(Math.round((now() / d) * 1000)); time.textContent = `${clock(now())} / ${clock(d)}`; }
    const buf = (native() ? 0 : offset) + bufferedEnd();
    setRange(seek, dragging ? seek.value / 10 : (now() / d) * 100, (buf / d) * 100);
    checkMarkers(d);
  });
  vol.addEventListener('input', () => { video.volume = vol.value / 100; video.muted = vol.value === '0'; setRange(vol, Number(vol.value)); });
  setRange(vol, 100);
  muteBtn.addEventListener('click', () => { video.muted = !video.muted; });
  video.addEventListener('volumechange', () => { if (run) return; clear(muteBtn, icon(video.muted ? 'mute' : 'vol')); muteBtn.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute'); });
  speed.addEventListener('change', () => { pace = Number(speed.value); if (!run) video.playbackRate = pace; });
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen && root.requestFullscreen().catch(() => {}));
  fullBtn.addEventListener('click', toggleFull);

  // Hide the controls while watching
  let idleT;
  function poke() { root.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (!video.paused && capMenu.hidden && !zz.open()) root.classList.add('idle'); }, 3000); }
  root.addEventListener('mousemove', poke);
  root.addEventListener('touchstart', poke, { passive: true });
  const keys = (e) => {
    if (e.target.closest && e.target.closest('input,select,textarea')) return;
    if (remote) { // on a Chromecast: the keys work the TV
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); remote.ctl.playOrPause(); }
      else if (e.key === 'ArrowLeft') remote.seek(-10);
      else if (e.key === 'ArrowRight') remote.seek(10);
      return;
    }
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowLeft') hop(-10);
    else if (e.key === 'ArrowRight') hop(10);
    else if (e.key === 'f') toggleFull();
    else if (e.key === 'm') video.muted = !video.muted;
    else if ((e.key === 'g' || e.key === 'h') && capOn && !e.ctrlKey && !e.metaKey && !e.altKey) { moveCaps(e.key === 'g' ? -0.1 : 0.1); capNote(`Subtitles: ${shiftText().toLowerCase()}`); }
    else if (e.key === 'Escape' && !capMenu.hidden) { closeCapMenu(); capBtn.focus(); }
    else if (e.key === 'Escape' && zz.open()) zz.close(true);
    else if (e.key === 'Escape' && !document.fullscreenElement) location.hash = backHref;
    else return;
    poke();
  };
  document.addEventListener('keydown', keys);

  // Skip intro / Skip credits, and Up next when the credits start (or 20 seconds before the end with no credits found)
  let mk = plan.markers || {};
  const prefs = plan.prefs || { skipIntro: 'button', skipCredits: 'button', autoplay: true, askAfter: 3 };
  const skipBtn = h('button', { class: 'vskip', type: 'button', hidden: true });
  root.append(skipBtn);
  let skipTo = null;
  let autoSkipped = false;
  let upShown = false;
  skipBtn.addEventListener('click', () => {
    if (skipTo === 'end') endEarly();
    else if (skipTo != null) seekTo(skipTo);
    skipBtn.hidden = true;
  });
  // The server may still have been looking for the intro and credits when this started: ask again now and then
  let markAt = Date.now();
  let markWait = (plan.markers && !plan.markers.old) || kind === 'extra' ? 0 : 30;
  function askMarkers() {
    if (!markWait || Date.now() - markAt < markWait * 1000) return;
    markAt = Date.now();
    if (markWait < 240) markWait *= 2;
    api(`/play/${kind}/${info.id}/markers`).then((r) => { if (r.markers) mk = r.markers; if ((r.markers && !r.markers.old) || !r.on) markWait = 0; }, () => {});
  }
  function checkMarkers(d) {
    askMarkers();
    const t = now();
    const intro = mk.intro && prefs.skipIntro !== 'off' && t >= mk.intro.start && t < mk.intro.end - 1 ? mk.intro : null;
    const creditsAt = mk.credits ? mk.credits.start : null;
    if (intro && prefs.skipIntro === 'auto' && !autoSkipped) {
      autoSkipped = true;
      seekTo(intro.end);
      toast('Skipped the intro', '', 'ok');
      return;
    }
    // Credits of a movie, or the last episode there is: a button that ends it
    const credits = !info.next && creditsAt != null && prefs.skipCredits !== 'off' && t >= creditsAt && t < d - 3;
    if (credits && prefs.skipCredits === 'auto' && !autoSkipped) { autoSkipped = true; endEarly(); return; }
    skipTo = intro ? intro.end : credits ? 'end' : null;
    if (skipTo != null) {
      const label = intro ? 'Skip intro' : 'Skip credits';
      if (skipBtn.textContent !== label) skipBtn.textContent = label;
      skipBtn.hidden = false;
    } else skipBtn.hidden = true;
    if (info.next && !upShown && !VS.end && started && (creditsAt != null || d > 120) && t >= (creditsAt != null ? creditsAt : d - 20) && t < d - 1) { upShown = true; upNext(false); }
  }

  // In a row with no button pressed: after a few, ask "Are you still watching?" instead of carrying on
  const chain = () => Number(sessionStorage.getItem('sb.chain')) || 0;
  const touched = () => sessionStorage.setItem('sb.chain', '0');
  root.addEventListener('pointerdown', touched);
  root.addEventListener('keydown', touched);
  const stillAsk = () => prefs.askAfter > 0 && chain() >= prefs.askAfter;
  let upTick = null; // counting down to the next one
  let onward = false; // leaving for the next episode, so "after this episode" goes along
  function goNext(auto) {
    onward = true;
    sessionStorage.setItem('sb.chain', String(auto ? chain() + 1 : 0));
    if (tg) { tg.next(info.next.kind || 'episode', info.next.id); return; } // everyone goes along
    location.hash = nextHref();
  }
  function upNext(ended) {
    if (!info.next) return;
    dropCard();
    const nx = info.next;
    if (stillAsk()) {
      // Only at the very end: it waits there, paused, until someone answers
      if (!ended) return;
      const card = h('div', { class: 'upnext still', role: 'dialog', 'aria-label': 'Are you still watching?' },
        h('div', { class: 'lbl', text: 'Are you still watching?' }),
        h('b', { class: 'upt', text: `Up next: ${nx.label || `${info.show}, S${nx.season} · E${nx.number}`}` }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'button', text: 'Keep watching', onclick: () => goNext(false) }), h('a', { class: 'btn ghost', href: backHref, text: 'I\'m done' })));
      root.append(card);
      root.classList.remove('idle');
      card.querySelector('button').focus();
      return;
    }
    let n = prefs.autoplay ? (ended ? 5 : Math.max(5, Math.min(15, Math.round(total() - now())))) : null;
    const count = h('span', { class: 'upcount' });
    const ring = h('div', { class: 'upring', style: n != null ? `--n:${n}s` : '' });
    const card = h('div', { class: 'upnext', role: 'status' },
      h('div', { class: 'upimg' }, nx.still ? h('img', { src: nx.still, alt: '', loading: 'lazy' }) : null, n != null ? ring : null),
      h('div', { class: 'uptext' },
        h('div', { class: 'lbl' }, 'Up next', count),
        h('b', { class: 'upt', text: nx.label || `S${nx.season} · E${nx.number} · ${nx.title}` }),
        h('div', { class: 'btns' }, h('button', { class: 'btn primary', type: 'button', text: 'Play now', onclick: () => goNext(false) }),
          h('button', { class: 'btn ghost', type: 'button', text: ended ? 'Cancel' : 'Watch credits', onclick: () => { dropCard(); if (ended) location.hash = backHref; } }))));
    root.append(card);
    if (n != null) {
      count.textContent = ` in ${n}`;
      ring.classList.add('go');
      upTick = setInterval(() => { n -= 1; count.textContent = ` in ${Math.max(0, n)}`; if (n <= 0) { clearInterval(upTick); upTick = null; goNext(true); } }, 1000);
      S.timers.push(upTick);
    }
  }
  function dropCard() { clearInterval(upTick); upTick = null; root.querySelector('.upnext')?.remove(); }

  // Sleep timer: sleepMenu() has the choices, VS what was picked
  let over = false; // this one has played to its end
  let asleep = false;
  let faded = false;
  let warned = null; // the note a minute before
  const nearEnd = () => { const d = total(); return !!d && now() >= (mk.credits ? mk.credits.start : d - 20); };
  /** In the player itself, because a toast doesn't show in full screen */
  function soon() {
    root.querySelector('.resume-chip')?.remove();
    warned = h('div', { class: 'resume-chip', role: 'status' }, h('span', { text: 'Stopping in a minute' }), h('button', { class: 'btn small', type: 'button', text: '15 more minutes', onclick: () => { VS.at += 15 * 60000; sleepPicked(); } }));
    root.append(warned);
  }
  function sleepPicked() {
    if (warned) warned.remove();
    warned = null;
    if (VS.end && upTick) { if (over) sleepStop(true); else dropCard(); }
    sleepTick();
    poke();
  }
  function sleepTick() {
    zz.paint();
    const left = VS.at ? (VS.at - Date.now()) / 1000 : Infinity;
    if (faded && (left > 8 || video.paused)) { faded = false; video.volume = vol.value / 100; }
    if (left > 60) return;
    const runs = remote ? !remote.player.isPaused : moving == null && !video.paused;
    if (left > 0) {
      if (!warned && (runs || upTick)) { warned = true; soon(); }
      if (left <= 8 && runs && !remote) { faded = true; video.volume = (vol.value / 100) * Math.max(0.05, left / 8); } // iPhones and iPads don't let a page do that
      return;
    }
    if (upTick) sleepStop(over);
    else if (runs) sleepStop(false);
    // It ran out while they had it paused. Still loading, or waiting for the others, isn't that: then it stops once it plays.
    else if (left < -60 || (started && moving == null && !(tg && tg.view() && !tg.view().paused))) { sleepOff(); sleepPicked(); }
  }
  function sleepStop(ended) {
    sleepOff();
    if (warned) warned.remove();
    warned = null;
    dropCard();
    if (tg && endTogether) { tg.leave(); endTogether(); } // the others carry on
    if (remote) { if (!ended) remote.ctl.playOrPause(); toast('Sleep timer', 'Paused on the TV.', 'ok'); sleepTick(); return; }
    video.pause();
    asleep = true;
    upShown = true; // not over this card; it comes back when they keep watching
    root.append(h('div', { class: 'upnext still', role: 'dialog', 'aria-label': 'Sleep timer' },
      h('div', { class: 'lbl', text: 'Sleep timer' }),
      h('b', { class: 'upt', text: ended ? `Stopped after this ${isEp ? 'episode' : 'movie'}` : `Paused at ${clock(now())}` }),
      h('div', { class: 'btns' }, ended && !info.next ? null : h('button', { class: 'btn primary', type: 'button', text: ended ? 'Play the next one' : 'Keep watching', onclick: () => { if (ended) goNext(false); else { dropCard(); video.play().catch(() => {}); } } }),
        h('a', { class: 'btn ghost', href: backHref, text: 'I\'m done' }))));
    root.classList.remove('idle');
    sleepTick();
  }
  video.addEventListener('playing', () => { over = false; if (asleep) { asleep = false; upShown = false; dropCard(); } });
  sleepReady = true;
  S.timers.push(setInterval(sleepTick, 250)); // not every(): that one stops in a tab they're only listening to
  if (nextBtn) nextBtn.addEventListener('click', () => { onward = true; });
  onLeave(() => { if (!onward) VS.end = false; zz.close(); });
  function endEarly() { if (tg) tg.leave(); video.pause(); endOfVideo(); } // without stopping it for the others
  function endOfVideo() {
    if (isExtra) { location.hash = backHref; return; }
    saveProgress(key, total(), total());
    over = true;
    if (VS.end) { sleepStop(true); return; }
    if (info.next) upNext(true); else if (mk.credits && prefs.skipCredits !== 'off' && now() < total() - 3) location.hash = backHref; else root.classList.remove('idle');
  }
  video.addEventListener('ended', () => {
    if (mode !== 'direct' && total() - now() > 5) return; // a converted stream that stopped early isn't the end
    endOfVideo();
  });

  if (tgCode) togetherPlayer();

  // ---------- AirPlay (Safari) ----------
  if (canAir) {
    video.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => { airBtn.hidden = e.availability !== 'available'; });
    airBtn.addEventListener('click', () => video.webkitShowPlaybackTargetPicker());
    video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', () => {
      const on = !!video.webkitCurrentPlaybackTargetIsWireless;
      root.classList.toggle('airplaying', on);
      airBtn.classList.toggle('on', on);
    });
  }

  // ---------- Chromecast (Chrome, on a secure page) ----------
  const castPanel = h('div', { class: 'castpanel', role: 'region', 'aria-label': 'Casting', hidden: true });
  root.append(castPanel);
  const castItem = (contentId) => String(contentId || '').includes(`/${kind}/${info.id}/`) || String(contentId || '').includes(`/${kind}/${info.id}?`);
  async function startCast() {
    const ctx = cast.framework.CastContext.getInstance();
    const session = ctx.getCurrentSession();
    if (!session || remote) return;
    const at = now();
    const name = (session.getCastDevice() && session.getCastDevice().friendlyName) || 'your TV';
    video.pause();
    root.classList.add('casting');
    paintCast(name, null);
    const playing = session.getMediaSession();
    if (!playing || !castItem(playing.media && playing.media.contentId)) {
      try {
        const { key } = await api(`/cast/${kind}/${info.id}`, { method: 'POST' });
        // A Chromecast plays H.264 + AAC in MP4, or what SignalBox converts to HLS
        const cp = await api(`/play/${kind}/${info.id}?${new URLSearchParams({ hevc: '0', ac3: '0', eac3: '0', mkv: '0', hls: '1', audio: String(audioN) })}`);
        if (cp.mode === 'none' || (cp.mode !== 'direct' && !cp.canConvert)) throw new Error('A Chromecast can\'t play this file as it is, and converting is turned off');
        const kq = new URLSearchParams({ k: key });
        const base = location.origin;
        const url = cp.mode === 'direct' ? `${base}/api/stream/${kind}/${info.id}?${kq}` : `${base}/api/play/${kind}/${info.id}/hls/master.m3u8?${new URLSearchParams({ audio: String(cp.audio), k: key })}`;
        const mi = new chrome.cast.media.MediaInfo(url, cp.mode === 'direct' ? 'video/mp4' : 'application/x-mpegurl');
        if (cp.mode !== 'direct') {
          mi.hlsSegmentFormat = chrome.cast.media.HlsSegmentFormat.TS;
          mi.hlsVideoSegmentFormat = chrome.cast.media.HlsVideoSegmentFormat.MPEG2_TS;
        }
        mi.streamType = chrome.cast.media.StreamType.BUFFERED;
        mi.duration = cp.duration || null;
        const md = new chrome.cast.media.GenericMediaMetadata();
        md.title = isEp ? `${info.show} · S${info.season} · E${info.number}` : title;
        md.subtitle = isEp ? info.title : sub;
        const art = info.still || info.fanart || info.poster;
        if (/^https:/.test(art || '')) md.images = [new chrome.cast.Image(art)];
        mi.metadata = md;
        mi.tracks = textTracks.map((t, i) => {
          const tr = new chrome.cast.media.Track(i + 1, chrome.cast.media.TrackType.TEXT);
          tr.trackContentId = `${base}/api/play/${kind}/${info.id}/subs/${t.id}.vtt?${kq}`;
          tr.trackContentType = 'text/vtt';
          tr.subtype = chrome.cast.media.TextTrackType.SUBTITLES;
          tr.name = t.label;
          tr.language = t.language;
          return tr;
        });
        const req = new chrome.cast.media.LoadRequest(mi);
        req.currentTime = at;
        req.autoplay = true;
        const on = textTracks.findIndex((t) => t.id === capOn);
        if (on >= 0) req.activeTrackIds = [on + 1];
        await session.loadMedia(req);
      } catch (err) {
        root.classList.remove('casting');
        castPanel.hidden = true;
        toast('Couldn\'t cast this', (err && (err.message || err.description || err.code)) || 'The TV didn\'t answer', 'err');
        return;
      }
    }
    const player = new cast.framework.RemotePlayer();
    const ctl = new cast.framework.RemotePlayerController(player);
    let last = at;
    let wasPlaying = false;
    const paint = () => {
      if (player.currentTime > 0) last = player.currentTime;
      if (player.playerState && player.playerState !== 'IDLE') wasPlaying = true;
      paintCast(name, player);
      // It played to the end on the TV: the next episode goes to the TV too
      if (wasPlaying && player.playerState === 'IDLE' && total() && last >= total() - 30) {
        wasPlaying = false;
        saveProgress(key, total(), total());
        const last = VS.end;
        if (last) sleepOff();
        if (info.next && prefs.autoplay !== false && !isExtra && !last) location.hash = nextHref(true);
        else location.hash = backHref;
      }
    };
    ctl.addEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, paint);
    remote = {
      player, ctl, at: () => last,
      seek: (d) => { player.currentTime = Math.max(0, Math.min((total() || player.duration || 1) - 1, (player.currentTime || last) + d)); ctl.seek(); },
      detach: () => ctl.removeEventListener(cast.framework.RemotePlayerEventType.ANY_CHANGE, paint),
    };
    paint();
  }
  function stopCastHere() {
    if (!remote) return;
    const t = remote.at();
    remote.detach();
    remote = null;
    root.classList.remove('casting');
    castPanel.hidden = true;
    castBtn.classList.remove('on');
    load(t, false); // back on this screen, paused where the TV was
  }
  function paintCast(name, player) {
    castPanel.hidden = false;
    const t = player ? player.currentTime || 0 : 0;
    const d = total() || (player && player.duration) || 0;
    const paused = player ? player.isPaused : false;
    if (!castPanel.firstChild) {
      const range = h('input', { class: 'range', type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position on the TV' });
      range.addEventListener('change', () => { if (remote && d) { remote.player.currentTime = (Number(range.value) / 1000) * (total() || remote.player.duration); remote.ctl.seek(); } });
      const subsSel = textTracks.length ? h('select', { class: 'input vspeed', style: 'width:auto;max-width:220px;min-height:44px', 'aria-label': 'Subtitles on the TV' }, h('option', { value: '', text: 'Subtitles off' }), textTracks.map((x, i) => h('option', { value: String(i + 1), text: x.label, selected: x.id === capOn }))) : null;
      if (subsSel) subsSel.addEventListener('change', () => {
        const ms = cast.framework.CastContext.getInstance().getCurrentSession()?.getMediaSession();
        if (ms) ms.editTracksInfo(new chrome.cast.media.EditTracksInfoRequest(subsSel.value ? [Number(subsSel.value)] : []), () => {}, () => toast('Couldn\'t change subtitles on the TV', '', 'err'));
      });
      add(castPanel, h('div', { class: 'castcard' },
        h('div', { class: 'lbl castto' }, icon('cast'), h('span', { class: 'castname' })),
        h('b', { class: 'casttitle ellipsis', text: isEp ? `S${info.season} · E${info.number} · ${info.title}` : title }),
        range,
        h('div', { class: 'castrow' },
          h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Back 10 seconds on the TV', text: '−10', onclick: () => remote && remote.seek(-10) }),
          h('button', { class: 'vbtn main castplay', type: 'button', 'aria-label': 'Play or pause on the TV', onclick: () => remote && remote.ctl.playOrPause() }, icon('pause')),
          h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Forward 30 seconds on the TV', text: '+30', onclick: () => remote && remote.seek(30) }),
          h('span', { class: 'vtime casttime' }), h('span', { class: 'grow' }), subsSel,
          h('button', { class: 'btn', type: 'button', text: 'Stop casting', onclick: () => cast.framework.CastContext.getInstance().endCurrentSession(true) }))));
    }
    castPanel.querySelector('.castname').textContent = player ? `Playing on ${name}` : `Starting on ${name}…`;
    castPanel.querySelector('.casttime').textContent = `${clock(t)} / ${clock(d)}`;
    const range = castPanel.querySelector('input[type=range]');
    if (d && document.activeElement !== range) range.value = String(Math.round((t / d) * 1000));
    const pb = castPanel.querySelector('.castplay');
    if (pb.dataset.paused !== String(paused)) { pb.dataset.paused = String(paused); clear(pb, icon(paused ? 'play' : 'pause')); }
  }
  castSdk().then((ok) => {
    if (!ok || !root.isConnected) return;
    const ctx = cast.framework.CastContext.getInstance();
    const T = cast.framework;
    const paintBtn = () => {
      const st = ctx.getCastState();
      castBtn.hidden = st === T.CastState.NO_DEVICES_AVAILABLE;
      castBtn.classList.toggle('on', st === T.CastState.CONNECTED);
    };
    const onSession = (e) => {
      if (e.sessionState === T.SessionState.SESSION_STARTED || e.sessionState === T.SessionState.SESSION_RESUMED) startCast();
      else if (e.sessionState === T.SessionState.SESSION_ENDED) stopCastHere();
    };
    ctx.addEventListener(T.CastContextEventType.CAST_STATE_CHANGED, paintBtn);
    ctx.addEventListener(T.CastContextEventType.SESSION_STATE_CHANGED, onSession);
    castBtn.addEventListener('click', () => { if (ctx.getCurrentSession()) startCast(); else ctx.requestSession().catch(() => {}); });
    paintBtn();
    // Already casting (say, the next episode after one finished on the TV): this one goes to the TV too
    if (ctx.getCurrentSession()) startCast();
    onLeave(() => {
      ctx.removeEventListener(T.CastContextEventType.CAST_STATE_CHANGED, paintBtn);
      ctx.removeEventListener(T.CastContextEventType.SESSION_STATE_CHANGED, onSession);
      if (remote) { saveProgress(key, remote.at(), total(), true, { on: 'Chromecast' }); remote.detach(); remote = null; }
    });
  });

  // ---------- Play on a Roku: SignalBox asks the TV to open it, and it picks up from here ----------
  if (!isExtra) {
    api('/cast/tvs').then((d) => {
      if (!root.isConnected || !d.tvs.length) return;
      tvWrap.hidden = false;
      const close = () => { tvMenu.hidden = true; tvBtn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); };
      const outside = (e) => { if (!tvWrap.contains(e.target)) close(); };
      clear(tvMenu, h('div', { class: 'lbl', style: 'padding:6px 12px', text: 'Play on' }), d.tvs.map((t) => h('button', { role: 'menuitem', type: 'button', onclick: async (e) => {
        const b = e.currentTarget;
        busy(b, true);
        const at = now();
        video.pause();
        try {
          await saveProgress(key, at, total()); // the TV starts where this screen was
          await api(`/cast/tvs/${t.id}/play`, { method: 'POST', body: { kind, id: info.id } });
          close();
          toast(`Playing on ${t.name}`, t.shared ? 'It plays on whichever profile is open on that TV.' : 'It carries on from where you were.');
        } catch (err) { toast(`Couldn't play on ${t.name}`, err.message, 'err'); } finally { b.disabled = false; clear(b, icon('tv'), h('span', { text: t.name })); }
      } }, icon('tv'), h('span', { text: t.name }))));
      tvBtn.addEventListener('click', () => {
        if (!tvMenu.hidden) return close();
        tvMenu.hidden = false;
        tvBtn.setAttribute('aria-expanded', 'true');
        document.addEventListener('click', outside, true);
      });
      onLeave(close);
    }).catch(() => {});
  }

  every(10000, () => {
    if (remote) { if (!remote.player.isPaused && remote.at() > 0) saveProgress(key, remote.at(), total(), false, { mode: 'direct', paused: false, on: 'Chromecast' }); return; }
    if (!video.paused) checkIn();
  });
  onLeave(() => {
    if (!video.ended && !remote) checkIn(true);
    document.removeEventListener('keydown', keys);
    clearTimeout(idleT);
    if (tg) { if (location.hash.includes(`together=${tgCode}`)) tg.stop(); else tg.leave(); } // the next episode keeps the same room
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  });
  window.addEventListener('pagehide', () => checkIn(true), { once: true });
  playBtn.focus();

  // ---------- Watching together: the room's clock runs this video (together.js), and the panel shows who's here ----------
  function togetherPlayer() {
    let loaded = false;
    let friends = [];
    let home = '';
    let open = false;
    let waitText = '';
    const faces = h('span', { class: 'tgfaces' });
    const count = h('span', { class: 'tgcount' });
    const btn = h('button', { class: 'vbtn tgbtn', type: 'button', 'aria-label': 'Watching together', 'aria-expanded': 'false', 'aria-controls': 'tgpanel' }, icon('together'), faces, count);
    const panel = h('aside', { class: 'tgpanel', id: 'tgpanel', 'aria-label': 'Watching together', hidden: true });
    const status = h('div', { class: 'tgwait', role: 'status', hidden: true });
    const tapBox = h('div', { class: 'vmsg tgtap', hidden: true }, h('button', { class: 'btn primary big', type: 'button', text: 'Tap to join in', onclick: () => tg.tapped() }));
    modeChip.before(btn);
    btn.style.marginLeft = 'auto';
    modeChip.style.marginLeft = '0';
    root.append(status, panel, tapBox);
    if (nextBtn) nextBtn.addEventListener('click', (e) => { e.preventDefault(); goNext(false); });
    const setOpen = (on) => { open = on; panel.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) paintPanel(); };
    btn.addEventListener('click', () => setOpen(!open));
    // The first touch anywhere lets a phone play this video with sound when the others press play
    let primed = false;
    root.addEventListener('pointerup', () => { if (primed || !loaded || !video.paused) return; primed = true; priming = true; setTimeout(() => { priming = false; }, 400); const p = video.play(); video.pause(); if (p) p.catch(() => {}); }, true);

    const link = () => `${home || location.origin}/#/together/${tgCode}`;
    async function shareLink() {
      const text = `Watch ${title} with me`;
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'SignalBox', text, url: link() }); } catch { /* closed it again */ } return; }
      if (await copyText(link())) toast('Link copied', 'Send it to whoever you want to watch with.'); else showCopyBox(link());
    }
    let flash = ''; // who just did what, for a few seconds: "Mom paused"
    let flashT = null;
    const paintStatus = () => { status.textContent = [flash, waitText].filter(Boolean).join(' · '); status.hidden = !status.textContent; };
    const stateWord = (p) => (p.state === 'loading' ? 'Loading' : p.state === 'away' ? 'Put the phone away' : p.state === 'ended' ? 'Finished' : 'Ready');
    function paintPanel() {
      const v = tg.view();
      if (!v || !open) return;
      const here = new Set(v.people.map((p) => p.uid));
      const asked = new Set(v.invited.map((x) => x.uid));
      const rest = friends.filter((f) => !here.has(f.id));
      refill(panel, [v.people, v.invited, v.started, v.paused, friends, home],
        h('div', { class: 'tghead' }, h('h2', { text: 'Watching together' }), h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Close', onclick: () => setOpen(false) }, icon('close'))),
        !v.started ? h('div', { class: 'tgstart' },
          h('p', { class: 'muted', text: v.people.length > 1 ? 'Everyone\'s here? It starts for all of you at the same time.' : 'Ask someone below, or send them the link. It starts for everyone when one of you presses play.' }),
          h('button', { class: 'btn primary', type: 'button', text: 'Start', onclick: () => { setOpen(false); tg.toggle(); } })) : null,
        h('ul', { class: 'tgpeople' }, v.people.map((p) => h('li', null, avatar(p.name, p.color, 34, p.avatar, p.avatarBg), h('span', { class: 'grow' }, h('b', { text: p.me ? `${p.name} (you)` : p.name }), h('span', { class: 'muted', text: [p.on, stateWord(p)].filter(Boolean).join(' · ') }))))),
        rest.length ? h('div', null, h('p', { class: 'lbl', text: 'Ask someone' }), h('ul', { class: 'tgpeople' }, rest.map((f) => h('li', null, avatar(f.name, f.color, 34, f.avatar, f.avatarBg), h('b', { class: 'grow', text: f.name }),
          h('button', { class: 'btn small', type: 'button', text: asked.has(f.id) ? 'Asked' : 'Ask', disabled: asked.has(f.id), 'aria-label': `Ask ${f.name}`, onclick: async (e) => { e.currentTarget.disabled = true; try { await tg.invite(f.id); paintPanel(); } catch (err) { toast(`Couldn't ask ${f.name}`, err.message, 'err'); } } }))))) : null,
        h('div', { class: 'tgcode' }, h('p', { class: 'lbl', text: 'Code' }), h('b', { class: 'mono', text: tgCode }), h('button', { class: 'btn small', type: 'button', text: 'Share the link', onclick: shareLink })),
        h('p', { class: 'hint', text: 'They need an account on this SignalBox. Pausing or skipping does it for everyone.' }));
    }
    function paintRoom(v) {
      clear(faces, v.people.slice(0, 4).map((p) => avatar(p.name, p.color, 26, p.avatar, p.avatarBg)));
      count.textContent = v.people.length > 4 ? `+${v.people.length - 4}` : '';
      btn.title = v.people.map((p) => p.name).join(', ');
      waitText = v.waiting.length ? `Waiting for ${v.waiting.length > 2 ? `${v.waiting.length} people` : v.waiting.join(' and ')}…` : v.paused && !v.started && !open ? 'Press play when everyone\'s here' : '';
      paintStatus();
      if (!started && total()) time.textContent = `${clock(v.pos)} / ${clock(total())}`;
      paintPanel();
    }
    tg = watchTogether({
      call: (p, body, keepalive) => api(p, body ? { method: 'POST', body, keepalive } : {}),
      code: tgCode, me: sessionStorage.getItem(`sb.tg.${tgCode}`) || '', screen: thisScreen(),
      video: {
        key, dur: total, now, loaded: () => loaded,
        ready: () => loaded && moving == null && !(pendingSeek > 0 && video.readyState < 1) && !video.seeking && video.readyState >= 3,
        paused: () => moving != null || video.paused, ended: () => video.ended,
        play: () => (moving != null ? null : video.play()), pause: () => { if (moving == null) video.pause(); }, rate: (x) => { pace = x; if (!run) video.playbackRate = x; },
        jump: (t) => { if (loaded) jumpTo(t); else { loaded = true; load(t, false); } },
      },
      on: {
        room: (v) => { sessionStorage.setItem(`sb.tg.${tgCode}`, v.me); paintRoom(v); },
        note: (text) => { flash = text; clearTimeout(flashT); flashT = setTimeout(() => { flash = ''; paintStatus(); }, 3500); paintStatus(); },
        item: (v) => {
          // The others go on to the next one, but this one is to stop after the credits
          if (VS.end && nearEnd()) { tg.leave(); endTogether(); toast('The others went on', 'It stops here after this one.', 'ok'); if (video.paused && !over) video.play().catch(() => {}); return; }
          onward = true;
          location.hash = `#/watch/${v.kind}/${v.id}?together=${tgCode}`;
        },
        tap: (on) => { tapBox.hidden = !on; },
        over: (text) => { toast('Watching together ended', text); endTogether(); if (!loaded) load(startAt, true); },
      },
    });
    endTogether = () => { tg = null; panel.hidden = true; status.hidden = true; btn.hidden = true; tapBox.hidden = true; };
    tg.begin().then((v) => { if (!v.started && v.people.length < 2) setOpen(true); }, (err) => { tg = null; showMsg('You can\'t join this one', err.message); });
    api('/together').then((d) => { friends = d.friends; home = d.home; paintPanel(); }).catch(() => {});
  }
}

/* ================= Sleep timer for videos ================= */

/** { at } = a time of day to stop, { end } = after the one that's playing. The time carries on into the next episode. */
const VS = { at: 0, end: false };
function sleepOff() { VS.at = 0; VS.end = false; }

/** The moon button and its menu. `what`: "episode" or "movie", or nothing for a trailer, which has no "after this one". */
function sleepMenu(what, changed) {
  const left = h('span', { class: 'zzleft' });
  const btn = h('button', { class: 'vbtn zz', type: 'button', title: 'Sleep timer', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('moon'), left);
  const menu = h('div', { class: 'menu up zzmenu', role: 'menu', 'aria-label': 'Sleep timer', hidden: true });
  const wrap = h('div', { class: 'menu-wrap' }, btn, menu);
  const mins = () => Math.max(1, Math.ceil((VS.at - Date.now()) / 60000));
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  function close(back) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); if (back) btn.focus(); }
  const set = (at, end) => { VS.at = at; VS.end = end; close(true); changed(); };
  const line = (text, fn, on = false) => h('button', { role: 'menuitem', type: 'button', onclick: fn }, h('span', { text }), on ? icon('check') : null);
  btn.addEventListener('click', () => {
    if (!menu.hidden) { close(); return; }
    clear(menu, h('div', { class: 'lbl', text: VS.at ? `Stops in ${mins()} min` : 'Sleep timer' }),
      VS.at ? line('15 more minutes', () => set(VS.at + 15 * 60000, false)) : null,
      VS.at || VS.end ? line('Turn it off', () => set(0, false)) : null,
      [15, 30, 45, 60, 90].map((n) => line(`${n} minutes`, () => set(Date.now() + n * 60000, false))),
      what ? line(`After this ${what}`, () => set(0, true), VS.end) : null);
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', outside, true);
  });
  const paint = () => {
    const text = VS.at ? `${mins()} min` : VS.end && what ? 'At the end' : '';
    if (left.textContent !== text) left.textContent = text;
    btn.classList.toggle('on', !!text);
    btn.setAttribute('aria-label', text ? `Sleep timer: ${text}` : 'Sleep timer');
  };
  paint();
  return { wrap, paint, close, open: () => !menu.hidden };
}

/* ================= Watch together ================= */

/** Starting one: who to ask, and from where. Or typing the code somebody else gave you. */
function togetherButton(what) {
  return ibtn('button', 'together', 'Watch together', { 'aria-haspopup': 'dialog', onclick: () => togetherSheet(what) });
}
async function togetherSheet({ kind, id, title, at }) {
  let friends = [];
  try { friends = (await api('/together')).friends; } catch (err) { toast('Couldn\'t open that', err.message, 'err'); return; }
  const pick = new Set();
  const row = (f) => {
    const b = h('button', { type: 'button', 'aria-pressed': 'false' }, avatar(f.name, f.color, 40, f.avatar, f.avatarBg), h('b', { class: 'grow ellipsis', text: f.name }), h('span', { class: 'tick' }, icon('check')));
    b.addEventListener('click', () => { if (pick.has(f.id)) pick.delete(f.id); else pick.add(f.id); b.setAttribute('aria-pressed', String(pick.has(f.id))); });
    return b;
  };
  const from = at > 0 ? [[at, `From ${clock(at)}`], [0, 'From the start']].map(([v, t], i) => h('label', null, h('input', { type: 'radio', name: 'tgfrom', value: v, checked: i === 0 }), h('span', { text: t }))) : null;
  const box = from ? h('div', { class: 'offq' }, from) : null;
  const ok = await imAsk({ title: `Watch ${title} together`, label: '// Watch together', yes: 'Next', value: () => true,
    body: () => [h('p', { class: 'muted', text: 'You and a friend, each on your own screen, in step. When one of you pauses, it pauses for both.' }),
      friends.length ? h('div', { class: 'impick plpick' }, friends.map(row)) : null,
      h('p', { class: 'hint', text: friends.length ? 'They get a notification if they turned those on, and it shows at the top of their SignalBox. You can also send a link in a moment.' : 'You get a link to send them in a moment.' }),
      box, h('p', { class: 'hint' }, 'Did someone give you a code? ', h('a', { href: '#/together', text: 'Join with a code' }))] });
  if (!ok) return;
  const picked = box && box.querySelector('input:checked');
  try {
    const r = await api('/together', { method: 'POST', body: { kind, id, pos: picked ? Number(picked.value) : 0, invite: [...pick] } });
    r.failed.forEach((m) => toast(m, '', 'err'));
    location.hash = `#/watch/${kind}/${id}?together=${r.code}`;
  } catch (err) { toast('Couldn\'t start that', err.message, 'err'); }
}

/** The page a shared link opens, or a box for the code */
async function renderTogether(code) {
  document.title = 'Watch together · SignalBox';
  const main = shell('', h('h1', { text: 'Watch together' }));
  const codeBox = (why) => {
    const input = h('input', { class: 'input mono', maxlength: 7, placeholder: 'ABC-DEF', 'aria-label': 'Code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
    add(main, why ? h('p', { class: 'err-line', text: why }) : null, h('form', { class: 'card tgenter', onsubmit: (e) => {
      e.preventDefault();
      const c = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length === 6) location.hash = `#/together/${c.slice(0, 3)}-${c.slice(3)}`; else input.focus();
    } }, h('p', { class: 'muted', text: 'Type the code from the other screen.' }), h('div', { class: 'btns' }, input, h('button', { class: 'btn primary', type: 'submit', text: 'Find it' }))));
  };
  if (!code) { codeBox(); return; }
  let x;
  try { x = await api(`/together/${code}`); } catch (err) { if (main.isConnected) codeBox(err.message); return; }
  if (!main.isConnected) return;
  add(main, backdrop(x.fanart, x.poster), h('section', { class: 'card tgjoin' }, poster(x.poster, x.title, 'lg'), h('div', { class: 'grow' },
    h('p', { class: 'lbl', text: x.people.length ? `${x.people.join(', ')} ${x.people.length > 1 ? 'are' : 'is'} here` : `Started by ${x.by}` }),
    h('h2', { text: x.title }), x.detail ? h('p', { class: 'muted', text: x.detail }) : null,
    h('div', { class: 'btns', style: 'margin:16px 0' }, h('a', { class: 'btn primary big', href: `#/watch/${x.kind}/${x.id}?together=${x.code}`, text: 'Join' })),
    h('p', { class: 'hint', text: 'Rather watch on your TV? Open SignalBox there: it\'s the first thing on Home.' }))));
}

/** "Mom wants to watch Heat with you", at the top of the Dashboard and the Library */
function togetherStrip(main) {
  const box = h('div', { class: 'tgstrip', role: 'status' });
  main.prepend(box);
  every(15000, async () => {
    try {
      const { rooms } = await api('/together');
      refill(box, rooms, rooms.map((r) => h('a', { class: 'card', href: `#/together/${r.code}` }, icon('together'),
        h('span', { class: 'grow' }, h('b', { text: r.title }), h('span', { class: 'muted', text: [r.kind === 'episode' ? r.detail : '', r.joined ? 'You\'re watching this together' : `${r.who} wants to watch with you`].filter(Boolean).join(' · ') })),
        h('span', { class: 'btn small primary', text: 'Join' }))));
    } catch { /* next time */ }
  });
}

/* ================= Offline: downloads kept on this device ================= */

// What's downloaded is listed in localStorage (sb.offline); the files themselves are in the
// "sb-offline" cache, which the service worker (sw.js) plays from with no connection.
const OFF_CACHE = 'sb-offline';
const OFF = { jobs: new Map(), paint: null };
const offlineCan = () => 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext && typeof TransformStream === 'function';
function offlineList() { try { return JSON.parse(localStorage.getItem('sb.offline')) || []; } catch { return []; } }
function offlineSave(list) { try { localStorage.setItem('sb.offline', JSON.stringify(list)); } catch { /* private mode */ } }
const offBase = (x) => `/offline/${x.kind}-${x.id}`;
const offKey = (x) => `${x.kind}:${x.id}`;
const offPaint = () => { if (OFF.paint) OFF.paint(); document.querySelectorAll('[data-offline]').forEach((b) => b._paint && b._paint()); };
const epMeta = (s, e) => ({ kind: 'episode', id: e.id, title: s.title, sub: `S${e.season} · E${e.number} · ${e.title}`, duration: (e.runtime || 0) * 60, back: `#/show/${s.id}/season/${e.season}`, show: s.id, season: e.season, number: e.number });

/** A Download button for one or more movies/episodes (`items()` gives them when pressed). */
function offlineButton(items, label = 'Download', small = false, aria = null) {
  if (!offlineCan()) return null;
  const b = h('button', { class: small ? 'vbtn edl' : 'btn big ib', type: 'button', 'data-offline': '1', 'aria-label': aria || label });
  const list = () => items();
  let drawn = '';
  b._paint = () => {
    const xs = list();
    const keys = xs.map(offKey);
    const have = offlineList().filter((x) => keys.includes(offKey(x))).length;
    const busyN = keys.filter((k) => OFF.jobs.has(k) && OFF.jobs.get(k).state !== 'failed').length;
    const job = keys.length === 1 ? OFF.jobs.get(keys[0]) : null;
    const text = !xs.length ? 'All downloaded' : busyN ? (job ? offShort(job) : `Downloading ${busyN}…`) : have === xs.length ? 'Downloaded' : job ? 'Didn\'t work' : label;
    const now = `${text}|${have === xs.length}|${job ? job.pct : ''}`;
    if (now === drawn) return; // this runs every second: leave a button alone that someone may be pressing
    drawn = now;
    if (small) { clear(b, icon('saved')); b.title = text; b.classList.toggle('on', have === xs.length && !!xs.length); b.dataset.pct = job ? (job.state === 'failed' ? '!' : `${job.pct}%`) : ''; }
    else { clear(b, icon(have === xs.length && xs.length ? 'saved' : 'down'), h('span', { class: 'bl', 'aria-hidden': 'true', text })); b.setAttribute('aria-label', text === label ? aria || label : text); b.classList.toggle('busy', !!busyN); }
  };
  b.addEventListener('click', (e) => {
    e.preventDefault();
    const xs = list();
    const have = offlineList().map(offKey);
    const todo = xs.filter((x) => !have.includes(offKey(x)) && !OFF.jobs.has(offKey(x)));
    if (!todo.length) { location.hash = '#/offline'; return; }
    offlineDialog(todo);
  });
  b._paint();
  return b;
}

/** "3.2 MB/s" */
const offRate = (bps) => fmtSpeed(bps).join(' ');
/** For the button on a movie or episode: "Converting 34%", "34% · 3.2 MB/s" */
const offShort = (j) => (j.state === 'server' ? (j.pct ? `Converting ${j.pct}%` : j.note) : j.state === 'saving' && j.speed != null ? `${j.pct}% · ${offRate(j.speed)}` : j.state === 'saving' ? `${j.pct}%` : j.state === 'paused' ? `Paused · ${j.pct}%` : j.note);

/** Pick a quality (sizes are estimates), then download one after another. */
function offlineDialog(items) {
  const want = Number(localStorage.getItem('sb.offlineQ')) || 720;
  const secs = items.reduce((a, x) => a + (x.duration || 0), 0);
  const est = (mbps) => (secs ? ` · about ${fmtBytes(((mbps * 1e6 + 160e3) / 8) * secs)}` : '');
  const opts = [[1080, 'Best (1080p)', 8], [720, 'Good (720p)', 4], [480, 'Small (480p)', 2]];
  const radios = opts.map(([v, t, mbps]) => h('label', null, h('input', { type: 'radio', name: 'offq', value: v, checked: v === want }), h('span', { text: `${t}${est(mbps)}` })));
  const go = h('button', { class: 'btn primary', type: 'submit', text: items.length > 1 ? `Download ${items.length}` : 'Download' });
  const form = h('form', { method: 'dialog' },
    h('h2', { text: items.length > 1 ? `Download ${plural(items.length, 'episode')}` : `Download ${items[0].title}` }),
    h('p', { class: 'muted', text: 'For watching with no connection, on this device. Files that don\'t play on phones as they are get converted first, which takes a while on the server.' }),
    h('div', { class: 'offq' }, radios),
    h('p', { class: 'hint', text: offBgCan() ? 'Once it\'s saving to this device, you can leave SignalBox and it goes on by itself. If your server has to convert it first, that has to be done before you leave, or it waits until you\'re back.' : 'Keep this page open while it downloads. If you leave it, the download stops, and goes on when you\'re back.' }),
    S.canConvert && pushCan() ? h('p', { class: 'hint' }, pushOffline() ? 'You can leave while your server converts it. This device gets a notification when it\'s ready to save.' : ['Want to leave while your server converts it? ', h('a', { href: '#/account', text: 'Turn on notifications', onclick: () => dlg.close() }), ' and this device tells you when it\'s ready to save.']) : null,
    h('div', { class: 'btns', style: 'margin-top:16px' }, go, h('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: () => dlg.close() })));
  const dlg = h('dialog', { class: 'sheet', style: 'max-width:480px', 'aria-label': 'Download for offline' }, form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = Number(form.querySelector('input[name=offq]:checked').value) || 720;
    localStorage.setItem('sb.offlineQ', String(q));
    dlg.close();
    for (const x of items) { const j = offNew(x, q); j.again = true; OFF.jobs.set(offKey(x), j); offKeep(j); }
    offPaint();
    offlineRun();
  });
  dlg.addEventListener('close', () => takeAway(dlg));
  document.body.append(dlg);
  dlg.showModal();
}

/* How a download works: the video comes in pieces (16 MB), each kept as soon as it's whole, so one that's cut off
 * goes on from there. What's still to do is in localStorage (sb.offlineJobs) and starts again when SignalBox opens.
 * Android's Chrome can fetch the pieces by itself (Background Fetch), also with SignalBox closed; see sw.js. */
// (when this browser won't store it, it's kept here until SignalBox is closed)
const offStored = () => { if (OFF.kept) return OFF.kept; try { return JSON.parse(localStorage.getItem('sb.offlineJobs')) || []; } catch { return []; } };
const offStore = (jobs) => { try { localStorage.setItem('sb.offlineJobs', JSON.stringify(jobs)); OFF.kept = null; } catch { OFF.kept = jobs; } };
const offKeep = (j) => { const row = { item: j.item, height: j.height, meta: j.meta || null, ...(j.state === 'failed' ? { failed: j.more } : {}) }; const all = offStored(); const i = all.findIndex((r) => offKey(r.item) === offKey(j.item)); if (i >= 0) all[i] = row; else all.push(row); offStore(all); };
const offUnkeep = (j) => offStore(offStored().filter((r) => offKey(r.item) !== offKey(j.item)));
const offForget = (j) => { OFF.jobs.delete(offKey(j.item)); offUnkeep(j); };
const offNew = (item, height, meta = null, failed = '') => ({ item, height, meta, state: failed ? 'failed' : 'waiting', pct: 0, note: failed ? OFF_FAILED : S.offline ? 'Waiting for the connection' : 'Waiting', more: failed, speed: null, ctl: new AbortController() });
const OFF_FAILED = 'This download didn\'t work';
const offBgCan = () => /Android/.test(navigator.userAgent) && 'BackgroundFetchManager' in window;
const offBgId = (j) => `sb-${j.item.kind}-${j.item.id}-${j.meta.run}`; // a stopped one never gets mixed up with a new try
const offFatal = (text) => Object.assign(new Error(text), { fatal: true });
const offLost = (text) => Object.assign(new Error(text), { lost: true });
/** Worth trying again: no connection, or the server is restarting */
const offAgain = (err) => !err.fatal && (err.lost || err.name === 'TypeError' || err.name === 'AbortError' || [408, 429, 502, 503, 504].includes(err.status) || (err.status >= 520 && err.status <= 530)); // the last ones are Cloudflare's

const offName = (x) => `${x.title}${x.kind === 'episode' ? ` · ${x.sub.split(' · ').slice(0, 2).join(' · ')}` : ''}`;
/** This device, so the server knows when nobody wants a conversion anymore */
const offMe = () => {
  if (!OFF.me) {
    try { OFF.me = localStorage.getItem('sb.offlineMe'); } catch { /* private mode */ }
    if (!OFF.me) { OFF.me = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem('sb.offlineMe', OFF.me); } catch { /* until it's closed */ } }
  }
  return OFF.me;
};
/** Ask the server for one (it starts converting if it has to), and to tell this device when it's done. stop: don't tell anymore.
 *  drop: this device doesn't want it at all, so the server can stop converting it. again: try one that failed once more. */
const offAsk = (j, { tell = true, stop = false, drop = false, again = false, keepalive = false } = {}) => {
  const push = tell ? pushOffline() : null;
  return api(`/offline/${j.item.kind}/${j.item.id}`, { method: 'POST', keepalive, body: { height: j.height, me: offMe(), ...(push ? { push, name: offName(j.item) } : {}), ...(stop ? { stop: true } : {}), ...(drop ? { drop: true } : {}), ...(again ? { again: true } : {}) } });
};
// The next ones in line are converted too. This device only wants to hear about those while SignalBox isn't open.
document.addEventListener('visibilitychange', () => {
  if (!S.me || !pushOffline()) return;
  for (const j of OFF.jobs.values()) if (j.asked && j.state === 'waiting') offAsk(j, { stop: !document.hidden, keepalive: true }).catch(() => {});
});

/** Everything kept for one movie or episode (not movie-12's when it's about movie-1) */
async function offClear(x) {
  const cache = await caches.open(OFF_CACHE);
  const base = offBase(x);
  for (const k of await cache.keys()) { const p = new URL(k.url).pathname; if (p.startsWith(`${base}.`) || p.startsWith(`${base}-`)) await cache.delete(k); }
}
/** The numbers of the pieces that are here */
async function offHave(cache, x) {
  const start = `${offBase(x)}.mp4/`;
  const have = new Set();
  for (const k of await cache.keys()) { const p = new URL(k.url).pathname; if (p.startsWith(start) && /^\d+$/.test(p.slice(start.length))) have.add(Number(p.slice(start.length))); }
  return have;
}
const offCount = (m) => Math.ceil(m.size / m.piece);
const offPieceSize = (m, n) => Math.min(m.piece, m.size - n * m.piece);
const offBgSaid = async (cache, x) => { const r = await cache.match(`${offBase(x)}.mp4/bg`); return r ? r.json() : null; };

/** The stored list and the one on screen are the same again (another tab may have changed it) */
function offSync() {
  const rows = offStored();
  for (const r of rows) if (!OFF.jobs.has(offKey(r.item))) OFF.jobs.set(offKey(r.item), offNew(r.item, r.height, r.meta, r.failed));
    else if (!r.failed && OFF.jobs.get(offKey(r.item)).state === 'failed') OFF.jobs.set(offKey(r.item), offNew(r.item, r.height, r.meta)); // tried again in another tab
  for (const [key, j] of [...OFF.jobs]) if (!rows.some((r) => offKey(r.item) === key)) { if (['waiting', 'failed'].includes(j.state)) OFF.jobs.delete(key); else j.ctl.abort(); }
  offPaint();
}
window.addEventListener('storage', (e) => { if (e.key === 'sb.offlineJobs' || e.key === 'sb.offline') { offSync(); if (S.me) offlineRun(); } });

/** After opening SignalBox or signing in: go on with what wasn't finished */
function offlineResume() {
  if (!offlineCan()) return;
  offSweep().catch(() => {});
  if (!offStored().length) { if (navigator.locks) navigator.locks.request('sb-offline', { ifAvailable: true }, (l) => l && offTidy()).catch(() => {}); return; }
  offSync();
  offlineRun();
}
/** Deletes what belongs to no download, like the pieces of one that was stopped while SignalBox was closing */
async function offTidy() {
  if (!(await caches.has(OFF_CACHE))) return;
  const mine = [...offlineList(), ...offStored().map((r) => r.item)].map(offBase);
  const cache = await caches.open(OFF_CACHE);
  for (const k of await cache.keys()) { const m = /^\/offline\/(?:movie|episode)-\d+/.exec(new URL(k.url).pathname); if (m && !mine.includes(m[0])) await cache.delete(k); }
}
/** With no connection: downloads that came in whole in the background are ready to watch */
async function offlineSettle() {
  if (!offlineCan()) return;
  await offSweep();
  offSync();
  const cache = await caches.open(OFF_CACHE);
  for (const j of [...OFF.jobs.values()]) if (j.meta && (await offHave(cache, j.item)).size >= offCount(j.meta)) await offFinish(j, cache);
}

async function offlineStop(j) {
  const idle = ['waiting', 'failed'].includes(j.state);
  offUnkeep(j); // first, so it doesn't start again if SignalBox is closed right now
  j.ctl.abort();
  if (!idle) return; // whoever is working on it cleans up
  offForget(j);
  offPaint();
  await offDrop(j);
}
/** After one that didn't work. It goes on from the pieces that are here. */
function offlineRetry(j) {
  const fresh = offNew(j.item, j.height, j.meta);
  fresh.again = true;
  OFF.jobs.set(offKey(j.item), fresh);
  offKeep(fresh);
  offPaint();
  offlineRun();
}
/** Stops Chrome's own download too, and deletes the pieces */
async function offDrop(j) {
  // The server stops converting it, unless another device wants it too, and sends no notification
  if (!j.meta && S.me) offAsk(j, { stop: true, drop: true, keepalive: true }).catch(() => {});
  if (offBgCan() && j.meta) {
    try { const reg = await navigator.serviceWorker.ready; const bf = await reg.backgroundFetch.get(offBgId(j)); if (bf) await bf.abort(); } catch { /* it had finished */ }
  }
  await offClear(j.item);
}

let offRunning = false;
let offWake = () => {};
async function offlineRun() {
  offWake();
  if (offRunning || S.offline) return;
  offRunning = true;
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* best effort */ }
  const work = async () => {
    offSync(); // another tab may have finished some while this one waited
    await offTidy().catch(() => {});
    const busyNow = new Set();
    while (S.me) {
      const woken = new Promise((r) => { offWake = r; });
      const waiting = [...OFF.jobs.values()].filter((j) => j.state === 'waiting');
      if (!waiting.length && !busyNow.size) break;
      if (!waiting.length) { await Promise.race([woken, ...busyNow]); continue; }
      const job = waiting[0];
      job.state = 'server';
      // The server can already convert the next two, so they're ready sooner, also while the phone is away
      for (const j of waiting.slice(1, 3)) if (!j.asked && !j.meta) { j.asked = true; offAsk(j, { tell: document.hidden }).catch(() => {}); }
      // One at a time; but once Chrome has taken one over, the next can be handed to it as well
      const handed = new Promise((r) => { job.handed = r; });
      const p = offlineOne(job).finally(() => busyNow.delete(p));
      busyNow.add(p);
      await Promise.race([p, handed]);
    }
  };
  // One tab does the work. The others wait here, and take over when it's closed.
  try { await (navigator.locks ? navigator.locks.request('sb-offline', work) : work()); } finally { offRunning = false; }
}

/** One download, until it's done, stopped, or can't be done. A lost connection only makes it wait, anything else is tried a few
 *  more times. One that can't be done stays in the list with the reason: only Stop, Remove and Delete take something away. */
async function offlineOne(job) {
  const x = job.item;
  const cache = await caches.open(OFF_CACHE);
  let tries = 0;
  let odd = 0; // problems other than the connection
  for (;;) {
    const before = job.got || 0;
    try {
      await offTry(job, cache);
      await offFinish(job, cache);
      return;
    } catch (err) {
      const stop = job.ctl.signal.aborted;
      if (!stop && !S.me) { Object.assign(job, { state: 'waiting', note: 'Waiting', more: '', speed: null }); return; } // signed out: goes on after signing in
      if (stop) {
        offForget(job);
        offPaint();
        await offDrop(job);
        return;
      }
      const why = err.name === 'QuotaExceededError' ? 'There\'s not enough room on this device.' : err.message || 'Something went wrong';
      const lost = offAgain(err);
      if ((job.got || 0) > before) { tries = 0; odd = 0; } else if (lost) tries += 1;
      if (!lost && (err.fatal || err.name === 'QuotaExceededError' || err.status === 403 || (odd += 1) > 5)) {
        Object.assign(job, { state: 'failed', note: OFF_FAILED, more: why, speed: null });
        offKeep(job);
        offPaint();
        toast(`Couldn't download ${offName(x)}`, why, 'err');
        return;
      }
      if (lost) Object.assign(job, { state: 'paused', note: `Waiting for the connection${job.pct ? ` · ${job.pct}%` : ''}`, more: 'It goes on by itself', speed: null });
      else Object.assign(job, { state: 'paused', note: 'Trying again in a moment', more: why, speed: null });
      offPaint();
      await offPause(job, Math.min(60000, 1000 * 2 ** Math.min(lost ? tries : odd, 6)));
    }
  }
}
/** Waits, but not once the connection or the person is back, or Stop is pressed */
function offPause(job, ms) {
  return new Promise((r) => {
    const done = () => { clearTimeout(t); window.removeEventListener('online', done); document.removeEventListener('visibilitychange', seen); job.ctl.signal.removeEventListener('abort', done); r(); };
    const seen = () => { if (!document.hidden) done(); };
    const t = setTimeout(done, ms);
    window.addEventListener('online', done);
    document.addEventListener('visibilitychange', seen);
    job.ctl.signal.addEventListener('abort', done);
  });
}

async function offTry(job, cache) {
  const x = job.item;
  const base = offBase(x);
  const set = (state, pct, note, more = '', speed = null) => { Object.assign(job, { state, pct, note, more, speed }); offPaint(); };
  const stopped = () => { if (job.ctl.signal.aborted) throw new Error('Stopped'); };
  // It may have come in whole while SignalBox was closed
  if (job.meta && (await offBackSettled(job, cache)) && (await offHave(cache, x)).size >= offCount(job.meta)) return;
  stopped();
  const ask = async () => { const r = await offAsk(job, { again: !!job.again }); job.again = false; return r; };
  if (!job.meta) set('server', 0, 'Getting it ready');
  let st = await ask();
  while (st.state !== 'ready') {
    stopped();
    if (st.state === 'failed') throw offFatal(st.error || 'Converting didn\'t work');
    const pct = st.pct || 0;
    if (st.state === 'queued') set('server', 0, 'Waiting its turn on the server', st.ahead ? `${plural(st.ahead, 'video')} before it` : '');
    else if (pct >= 99 && !st.speed) set('server', pct, 'Finishing the copy on the server');
    else set('server', pct, `Converting on the server · ${pct}%`, st.speed ? [`${st.speed.toFixed(1)}× speed`, st.left != null ? `${fmtLeft(st.left)} left` : null].filter(Boolean).join(' · ') : '');
    await offPause(job, 3000);
    stopped();
    const push = pushOffline();
    st = await api(`/offline/${x.kind}/${x.id}?${new URLSearchParams({ height: job.height, me: offMe(), ...(push ? { push, name: offName(x) } : {}) })}`);
    // SignalBox restarted and forgot about it: ask again
    if (st.state === 'none') st = await ask();
  }
  if (!job.meta || job.meta.v !== st.v) {
    if (job.meta) await offDrop(job); // the file on the server is another one now
    // Subtitles and a picture come first, so nothing is missing once the last piece is in
    const subs = [];
    let plan = null;
    try { plan = await api(`/play/${x.kind}/${x.id}?${new URLSearchParams(browserCaps())}`); } catch { /* the video still downloads */ }
    for (const t of (plan && plan.subtitles) || []) {
      if (t.picture) continue; // the phone's own player only shows text
      try {
        const r = await fetch(`/api/play/${x.kind}/${x.id}/subs/${t.id}.vtt`, { credentials: 'same-origin' });
        if (!r.ok) continue;
        await cache.put(`${base}-${t.id}.vtt`, new Response(await r.text(), { headers: { 'Content-Type': 'text/vtt; charset=utf-8' } }));
        subs.push({ id: t.id, label: t.label, language: t.language, forced: !!t.forced });
      } catch { /* skip that one */ }
    }
    let picture = false;
    try {
      const at = Math.round(Math.min(300, (st.duration || 600) * 0.1) / 10) * 10;
      const r = await fetch(`/api/play/${x.kind}/${x.id}/thumb?t=${at}`, { credentials: 'same-origin' });
      if (r.ok) { await cache.put(`${base}.jpg`, new Response(await r.blob(), { headers: { 'Content-Type': 'image/jpeg' } })); picture = true; }
    } catch { /* a title card instead */ }
    stopped();
    const end = plan && plan.markers && plan.markers.credits;
    job.meta = { credits: end && end.start > 60 ? end.start : null, run: Date.now().toString(36), v: st.v, size: st.size, piece: st.piece, duration: st.duration || x.duration, subs, picture };
    await cache.put(`${base}.mp4/meta`, new Response(JSON.stringify({ run: job.meta.run, v: st.v, size: st.size, piece: st.piece, title: x.title }), { headers: { 'Content-Type': 'application/json' } }));
    offKeep(job);
  }
  const m = job.meta;
  const have = await offHave(cache, x);
  const need = Array.from({ length: offCount(m) }, (_, n) => n).filter((n) => !have.has(n));
  const todo = need.reduce((a, n) => a + offPieceSize(m, n), 0);
  let bg = offBgCan() && !job.noBg;
  if (navigator.storage && navigator.storage.estimate) {
    const e = await navigator.storage.estimate();
    const free = e.quota ? e.quota - e.usage : Infinity;
    if (free < todo * 1.05) throw offFatal(`Not enough room on this device: it needs ${fmtBytes(todo)} and there's ${fmtBytes(free)} free`);
    if (free < todo * 2.1) bg = false; // Chrome hands the pieces over at the end, and they're there twice for a moment
  }
  // Speed over the last 5 seconds, once a second, so it also drops when the connection stalls
  const url = (n) => `/api/offline/${x.kind}/${x.id}/file?height=${job.height}&v=${m.v}&part=${n}`;
  let got = m.size - todo;
  let live = 0;
  const marks = [{ at: Date.now(), got }];
  const show = () => {
    const now = Date.now();
    const sum = Math.min(m.size, got + live);
    marks.push({ at: now, got: sum });
    while (marks.length > 2 && now - marks[0].at > 5500) marks.shift();
    const speed = Math.max(0, (sum - marks[0].got) / Math.max(0.5, (now - marks[0].at) / 1000));
    const pct = Math.min(100, Math.floor((sum / m.size) * 100));
    job.got = got;
    set('saving', pct, `Saving to this device · ${pct}%`, [offRate(speed), `${fmtBytes(sum)} of ${fmtBytes(m.size)}`, speed > 0 && sum < m.size ? `${fmtLeft((m.size - sum) / speed)} left` : null].filter(Boolean).join(' · '), speed);
  };
  set('saving', Math.floor((got / m.size) * 100), `Saving to this device · ${Math.floor((got / m.size) * 100)}%`);
  const tick = setInterval(show, 1000);
  try {
    if (bg && await offInBackground(job, cache, need, todo, url, (n) => { live = n; })) return;
    stopped();
    for (const n of need) {
      if ((await cache.match(`${base}.mp4/${n}`))) { got += offPieceSize(m, n); continue; }
      const piece = await offPiece(job, url(n), offPieceSize(m, n), (b) => { live = b; });
      await cache.put(`${base}.mp4/${n}`, new Response(piece, { headers: { 'Content-Type': 'video/mp4' } }));
      live = 0;
      got += offPieceSize(m, n);
      job.got = got;
      stopped();
    }
  } finally { clearInterval(tick); }
}

/** One piece. Gives up when nothing arrives for 30 seconds, or right away when the person is back and it had stopped. */
async function offPiece(job, url, size, count) {
  const ctl = new AbortController();
  const end = () => ctl.abort();
  let last = Date.now();
  const seen = () => { if (!document.hidden && Date.now() - last > 4000) end(); };
  const dog = setInterval(() => { if (Date.now() - last > 30000) end(); }, 2000);
  job.ctl.signal.addEventListener('abort', end);
  document.addEventListener('visibilitychange', seen);
  try {
    const res = await fetch(url, { credentials: 'same-origin', signal: ctl.signal });
    if (res.status === 401 || res.status === 409) throw offLost('The server has to be asked again'); // signed out, or another file now
    if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`), { status: res.status });
    const parts = [];
    let got = 0;
    const r = res.body.getReader();
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      last = Date.now();
      parts.push(value);
      got += value.byteLength;
      count(got);
    }
    if (got !== size) throw offLost('The connection was cut off');
    return new Blob(parts);
  } catch (err) {
    count(0);
    if (ctl.signal.aborted) throw offLost('The connection was lost');
    throw err;
  } finally {
    clearInterval(dog);
    job.ctl.signal.removeEventListener('abort', end);
    document.removeEventListener('visibilitychange', seen);
  }
}

/** Lets Android's Chrome fetch the pieces, so it goes on with SignalBox closed. False: do it here instead. */
async function offInBackground(job, cache, need, todo, url, count) {
  const x = job.item;
  let bf;
  try {
    const reg = await navigator.serviceWorker.ready;
    bf = await reg.backgroundFetch.get(offBgId(job));
    if (!bf) {
      await cache.delete(`${offBase(x)}.mp4/bg`);
      bf = await reg.backgroundFetch.fetch(offBgId(job), need.map((n) => new Request(url(n), { credentials: 'same-origin' })), {
        title: offName(x), icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }], downloadTotal: todo,
      });
    }
  } catch { job.noBg = true; return false; } // not allowed by this person, or by this browser
  job.handed();
  const stop = () => { bf.abort().catch(() => {}); };
  job.ctl.signal.addEventListener('abort', stop);
  if (job.ctl.signal.aborted) stop();
  await new Promise((r) => {
    const look = () => { count(bf.downloaded); if (bf.result) { clearInterval(t); bf.removeEventListener('progress', look); r(); } };
    const t = setInterval(look, 1000);
    bf.addEventListener('progress', look);
    look();
  });
  job.ctl.signal.removeEventListener('abort', stop);
  if (job.ctl.signal.aborted) throw new Error('Stopped');
  await offBackSettled(job, cache, true);
  if ((await offHave(cache, x)).size >= offCount(job.meta)) return true;
  job.noBg = true; // what's missing comes the ordinary way
  count(0);
  throw offLost('The download in the background didn\'t finish');
}
/** Waits while sw.js copies what Chrome fetched. True when Chrome isn't busy with this one. Stopped in Android's notification: stopped here too. */
async function offBackSettled(job, cache, ended = false) {
  if (!offBgCan()) return true;
  if (!ended) {
    try { const reg = await navigator.serviceWorker.ready; if (await reg.backgroundFetch.get(offBgId(job))) return false; } catch { return true; }
  }
  const since = Date.now();
  for (;;) {
    const said = await offBgSaid(cache, job.item);
    if (said && said.state === 'aborted') { job.ctl.abort(); throw new Error('Stopped'); }
    if (said && said.state === 'failure') job.noBg = true;
    if (said ? said.state !== 'copying' || Date.now() - said.at > 90000 : !ended || Date.now() - since > 15000) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function offFinish(job, cache) {
  const x = job.item;
  const m = job.meta;
  await cache.delete(`${offBase(x)}.mp4/bg`);
  await cache.delete(`${offBase(x)}.mp4`); // the same one, saved before 0.104.0
  const list = offlineList().filter((y) => offKey(y) !== offKey(x));
  list.unshift({ ...x, height: job.height, size: m.size, duration: m.duration, subs: m.subs, picture: m.picture, ...(m.credits ? { credits: m.credits } : {}), savedAt: Date.now() });
  offlineSave(list);
  offForget(job);
  offPaint();
  toast('Downloaded', `${offName(x)} is ready to watch offline.`);
}

/* Delete after watching: this device's own choice (sb.offlineWatched = '1'), off until someone turns it on. A download is marked
   when it's watched to the end here with that on, and goes when the player closes, or the next time SignalBox opens. */
const offAuto = () => { try { return localStorage.getItem('sb.offlineWatched') === '1'; } catch { return false; } };
// Later than what counts as watched on the server (93%): with no connection, a deleted video can't be had back
const offSeen = (x, pos, dur) => dur > 0 && (pos >= (x.credits || dur * 0.97) || dur - pos < Math.min(90, dur * 0.05));
function offMark(x, pos, dur) {
  const watched = offAuto() && offSeen(x, pos, dur);
  const list = offlineList();
  const row = list.find((y) => offKey(y) === offKey(x));
  if (!row || !!row.watched === watched) return;
  if (watched) row.watched = true; else delete row.watched;
  offlineSave(list);
}
async function offSweep() {
  const gone = offAuto() ? offlineList().filter((x) => x.watched) : [];
  if (!gone.length) return;
  for (const x of gone) await offlineRemove(x);
  offPaint();
  toast('Deleted after watching', gone.length === 1 ? `${offName(gone[0])} is off this device.` : `${gone.length} downloads are off this device.`);
}

async function offlineRemove(x) {
  offlineSave(offlineList().filter((y) => offKey(y) !== offKey(x)));
  await offClear(x);
}

/** Places reached while offline, sent to the server once it's back (newest wins). */
function offlineProgress(key, pos, dur) {
  let q = {};
  try { q = JSON.parse(localStorage.getItem('sb.offlinePos')) || {}; } catch { /* start fresh */ }
  q[key] = { pos, dur, at: Date.now() };
  try { localStorage.setItem('sb.offlinePos', JSON.stringify(q)); } catch { /* full */ }
}
async function offlineSync() {
  let q = {};
  try { q = JSON.parse(localStorage.getItem('sb.offlinePos')) || {}; } catch { return; }
  for (const [key, v] of Object.entries(q)) {
    try { await api('/progress', { method: 'POST', body: { key, pos: v.pos, dur: v.dur, at: v.at, offline: true, on: thisScreen() } }); delete q[key]; } catch { break; }
  }
  try { localStorage.setItem('sb.offlinePos', JSON.stringify(q)); } catch { /* full */ }
}

/** With no connection, only the Offline pages work */
function offlineRoute() {
  const [path] = (location.hash.replace(/^#/, '') || '/').split('?');
  const mm = /^\/offline\/(movie|episode)\/(\d+)$/.exec(path);
  if (mm) return renderOfflineWatch(mm[1], mm[2]);
  if (path !== '/offline') { history.replaceState(null, '', '#/offline'); }
  return renderOffline();
}

function renderOffline() {
  document.title = 'Offline · SignalBox';
  const box = h('div');
  const auto = h('input', { type: 'checkbox', checked: offAuto(), onchange: () => { try { localStorage.setItem('sb.offlineWatched', auto.checked ? '1' : '0'); } catch { /* private mode */ } } });
  const head = [h('div', { class: 'title-row' }, h('h1', { text: 'Offline' }), h('span', { class: 'lbl', id: 'off-space' })),
    offlineCan() ? h('section', { class: 'card offset' }, h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Delete after watching' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'When you\'ve watched a download to the end here, it\'s deleted from this device. The one on your server stays.' })), auto)) : null];
  const main = S.offline
    ? (clear(app, h('header', { class: 'top' }, h('a', { class: 'brand', href: '#/offline', 'aria-label': 'SignalBox' }, logo(), wordmark())), h('main', { class: 'page', id: 'main' }, h('div', { class: 'offbanner' }, icon('saved'), h('span', { text: 'You\'re offline. Your downloads still play.' }), h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: () => location.reload() })), head, box)), app)
    : shell('/offline', head, box);
  const jobRow = (j) => {
    const note = h('div', { class: j.item.kind === 'episode' ? 'hint' : 'muted' });
    const more = h('div', { class: 'hint mono offmore' });
    const track = h('div');
    const row = h('div', { class: 'offjob' },
      h('div', { class: 'grow' }, h('b', { class: 'ellipsis', text: j.item.title }), j.item.kind === 'episode' ? h('div', { class: 'muted ellipsis', text: j.item.sub }) : null, note, more, track),
      j.state === 'failed'
        ? h('div', { class: 'offacts' }, h('button', { class: 'btn small', type: 'button', text: 'Try again', onclick: () => offlineRetry(j) }), h('button', { class: 'btn small ghost', type: 'button', text: 'Remove', onclick: () => offlineStop(j) }))
        : h('button', { class: 'btn small', type: 'button', text: 'Stop', onclick: () => offlineStop(j) }));
    row._show = () => { note.textContent = j.note; more.textContent = j.more || ''; more.hidden = !j.more; more.classList.toggle('mono', j.state === 'saving' || j.state === 'server'); row.classList.toggle('bad', j.state === 'failed'); track.hidden = j.state === 'failed'; clear(track, bar(j.pct)); };
    row._show();
    return row;
  };
  let drawn = '';
  let rows = [];
  const paint = () => {
    if (!box.isConnected) { OFF.paint = null; return; }
    const jobs = [...OFF.jobs.values()];
    const list = offlineList();
    // Same downloads as before: only the numbers change, so Stop and Delete can be pressed while they do
    const now = JSON.stringify([jobs.map((j) => [offKey(j.item), j.state === 'failed']), list.map((x) => [offKey(x), x.savedAt])]);
    if (now === drawn) { for (const r of rows) r._show(); return; }
    if (drawn) space().catch(() => {});
    drawn = now;
    rows = jobs.map(jobRow);
    clear(box,
      jobs.length ? h('section', { class: 'card offjobs', 'aria-label': 'Downloading' }, h('h2', { class: 'lbl', text: 'Downloading' }), rows) : null,
      list.length ? h('section', { class: 'offlist', 'aria-label': 'On this device' }, list.map((x) => {
        const pos = offlinePos(x);
        const pic = h('div', { class: 'still', 'aria-hidden': 'true' }, x.picture ? h('img', { src: `${offBase(x)}.jpg`, alt: '', loading: 'lazy' }) : h('span', { class: 'ph', text: x.title.slice(0, 2) }), h('span', { class: 'go', text: '▶' }),
          pos && x.duration ? h('div', { class: 'pbar' }, h('i', { style: `width:${Math.min(100, (pos / x.duration) * 100)}%` })) : null);
        return h('div', { class: 'offrow' },
          h('a', { class: 'offplay', href: `#/offline/${x.kind}/${x.id}`, 'aria-label': `Play ${x.title}${x.kind === 'episode' ? `, ${x.sub}` : ''}` }, pic,
            h('div', { class: 'etext' }, h('b', { class: 'etitle', text: x.title }), h('div', { class: 'muted', text: x.sub }),
              h('div', { class: 'hint', text: [`${x.height}p`, fmtBytes(x.size), x.subs.length ? `Subtitles: ${x.subs.map((t) => t.label).join(', ')}` : null].filter(Boolean).join(' · ') }))),
          h('button', { class: 'btn small ghost', type: 'button', text: 'Delete', 'aria-label': `Delete ${x.title} ${x.sub} from this device`, onclick: async () => { await offlineRemove(x); paint(); } }));
      })) : (!jobs.length ? h('section', { class: 'card empty' }, h('b', { text: 'Nothing downloaded on this device' }),
        h('span', { class: 'muted', text: offlineCan() ? 'Press Download on a movie or a season to watch it with no connection, on a plane or on the road.' : 'Downloads need SignalBox open over https (and a browser that supports it, like Safari or Chrome).' })) : null));
  };
  const space = async () => {
    const el = document.getElementById('off-space');
    if (!el || !navigator.storage || !navigator.storage.estimate) return;
    const e = await navigator.storage.estimate();
    el.textContent = `${fmtBytes(e.usage || 0)} used${e.quota ? ` · ${fmtBytes(Math.max(0, e.quota - e.usage))} free` : ''}`;
  };
  OFF.paint = paint;
  paint();
  space().catch(() => {});
  if (!S.offline) onLeave(() => { OFF.paint = null; });
  return main;
}

function offlinePos(x) {
  try { const q = JSON.parse(localStorage.getItem('sb.offlinePos')) || {}; const v = q[offKey(x)]; if (v) return v.pos; } catch { /* none */ }
  return x.pos || 0;
}

/** Plays a download with the device's own player (it works in full screen and with the lock screen). */
function renderOfflineWatch(kind, id) {
  const x = offlineList().find((y) => y.kind === kind && String(y.id) === String(id));
  if (!x) { location.hash = '#/offline'; return; }
  document.title = `${x.title} · SignalBox`;
  const base = offBase(x);
  const want = localStorage.getItem('sb.captions');
  const pick = want && want !== 'off' ? (x.subs.find((t) => t.language === want && !t.forced) || x.subs.find((t) => t.language === want)) : null;
  const video = h('video', { controls: true, playsinline: true, preload: 'auto', src: `${base}.mp4`, 'aria-label': x.title },
    x.subs.map((t) => h('track', { kind: 'subtitles', src: `${base}-${t.id}.vtt`, srclang: t.language || 'und', label: t.label, default: pick && t.id === pick.id })));
  const back = S.offline ? '#/offline' : '#/offline';
  const root = h('div', { class: 'watch offwatch', role: 'region', 'aria-label': 'Video player' }, video,
    h('div', { class: 'vtop' }, h('a', { class: 'vbtn', href: back, 'aria-label': 'Back' }, icon('back')), h('div', { style: 'min-width:0' }, h('h1', { class: 'ellipsis', text: x.title }), h('div', { class: 'sub', text: x.sub })),
      h('span', { class: 'chip ok', style: 'margin-left:auto', text: 'Downloaded' })));
  curtain(root);
  // The tap that brings the title back isn't also a press on Back
  root.querySelector('.vbtn').addEventListener('click', (e) => { if (Date.now() - shownAt < 400) e.preventDefault(); });
  // The title goes away along with the device's own controls, which hide by themselves after about 4 seconds.
  // Listening on the way down (capture), because those controls can keep a tap to themselves.
  let idleT, shownAt = 0;
  const poke = () => {
    if (root.classList.contains('idle')) shownAt = Date.now();
    root.classList.remove('idle');
    clearTimeout(idleT);
    idleT = setTimeout(() => { if (!video.paused) root.classList.add('idle'); }, 4000);
  };
  for (const ev of ['mousemove', 'touchstart', 'touchmove', 'keydown', 'focusin']) root.addEventListener(ev, poke, { capture: true, passive: true });
  for (const ev of ['play', 'pause', 'seeked']) video.addEventListener(ev, poke);
  const from = offlinePos(x);
  video.addEventListener('loadedmetadata', () => { if (from > 30 && from < video.duration - 30) video.currentTime = from; video.play().catch(() => {}); }, { once: true });
  const save = () => {
    if (!video.duration) return;
    const key = offKey(x);
    offlineProgress(key, Math.floor(video.currentTime), Math.floor(video.duration));
    offMark(x, video.currentTime, video.duration);
    if (!S.offline) offlineSync();
  };
  const t = setInterval(() => { if (!video.paused) save(); }, 10000);
  video.addEventListener('pause', save);
  video.addEventListener('ended', save);
  const stop = () => { clearInterval(t); clearTimeout(idleT); save(); window.removeEventListener('hashchange', stop); offSweep().catch(() => {}); };
  if (S.offline) window.addEventListener('hashchange', stop);
  else onLeave(stop);
}

/* ================= Music (from Navidrome) ================= */

function musicTabs(active) {
  return h('nav', { class: 'seg', 'aria-label': 'Music' }, [['/music', 'Home'], ['/music/albums', 'Albums'], ['/music/artists', 'Artists']].map(([href, t]) =>
    h('a', { href: `#${href}`, 'aria-current': active === href ? 'page' : null, text: t })));
}
const musicAlbumCard = (a) => pcard(`#/music/album/${a.id}`, a.cover, a.title, [a.artist, a.year].filter(Boolean).join(' · '), { book: true });
const musicShelf = (title, items) => (items && items.length ? h('section', { class: 'drow', 'aria-label': title }, h('h2', { class: 'lbl', text: title }), h('div', { class: 'row-scroll' }, items.map(musicAlbumCard))) : null);

function musicMissing(main) {
  add(main, h('section', { class: 'card empty' }, h('b', { text: 'No music server connected' }),
    S.me.role === 'admin' ? h('span', null, 'Connect Navidrome in ', h('a', { href: '#/settings/services?open=navidrome', text: 'Settings → Services' }), '. It reads the same music folder Plex does.') : 'Ask your admin to connect Navidrome.'));
}

async function renderMusic() {
  document.title = 'Music · SignalBox';
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search artists, albums, songs', 'aria-label': 'Search music' });
  const body = h('div', null, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  if (!S.connected.navidrome) { musicMissing(shell('/music', h('div', { class: 'title-row' }, h('h1', { text: 'Music' })))); return; }
  const main = shell('/music', h('div', { class: 'title-row' }, h('h1', { text: 'Music' })), musicTabs('/music'), h('div', { class: 'toolbar' }, search), body);
  void main;
  let home;
  const paintHome = () => clear(body,
    musicShelf('Recently added', home.newest), musicShelf('Played lately', home.recent), musicShelf('Played most', home.frequent), musicShelf('Something different', home.random),
    !home.newest.length ? h('p', { class: 'muted', text: 'No music yet. Navidrome shows albums once it has scanned your music folder.' }) : null);
  let t = 0;
  // Listening before the page has its albums, so what you type while it loads isn't lost
  search.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const q = search.value.trim();
      if (!q) { if (home) paintHome(); return; }
      let r;
      try { r = await api(`/music/find?${new URLSearchParams({ q })}`); } catch (err) { clear(body, h('p', { class: 'err-line', text: err.message })); return; }
      if (search.value.trim() !== q) return;
      clear(body,
        r.artists.length ? h('section', { class: 'drow', 'aria-label': 'Artists' }, h('h2', { class: 'lbl', text: 'Artists' }), h('div', { class: 'row-scroll' }, r.artists.map((a) => pcard(`#/music/artist/${a.id}`, a.cover, a.name, plural(a.albums, 'album'), { book: true })))) : null,
        musicShelf('Albums', r.albums),
        r.songs.length ? h('section', { class: 'drow', 'aria-label': 'Songs' }, h('h2', { class: 'lbl', text: 'Songs' }), songList(r.songs, { showAlbum: true })) : null,
        !r.artists.length && !r.albums.length && !r.songs.length ? h('p', { class: 'muted', text: 'Nothing matches that.' }) : null);
    }, 250);
  });
  try { home = await api('/music/home'); } catch (err) { if (!search.value.trim()) clear(body, h('p', { class: 'err-line', text: err.message })); return; }
  if (!search.value.trim()) paintHome();
}

async function renderMusicAlbums(q) {
  document.title = 'Albums · SignalBox';
  const sort = h('select', { class: 'input', 'aria-label': 'Sort' }, [['alphabeticalByName', 'A–Z'], ['alphabeticalByArtist', 'By artist'], ['newest', 'Recently added'], ['year', 'Newest first'], ['frequent', 'Played most']].map(([v, t]) => h('option', { value: v, text: t, selected: v === (q.get('sort') || 'alphabeticalByName') })));
  const grid = h('div', { class: 'pgrid books' });
  const more = h('button', { class: 'btn', type: 'button', text: 'Show more', hidden: true, style: 'margin:24px auto 0;display:flex' });
  const main = shell('/music', h('div', { class: 'title-row' }, h('h1', { text: 'Music' })), musicTabs('/music/albums'), h('div', { class: 'toolbar' }, sort), grid, more);
  if (!S.connected.navidrome) { musicMissing(main); return; }
  let offset = 0;
  const load = async (reset) => {
    if (reset) { offset = 0; clear(grid, h('p', { class: 'muted' }, rolling(), ' Loading…')); }
    let d;
    try { d = await api(`/music/albums?${new URLSearchParams({ sort: sort.value, offset: String(offset), size: '60' })}`); } catch (err) { clear(grid, h('p', { class: 'err-line', text: err.message })); return; }
    if (reset) clear(grid);
    add(grid, d.items.map(musicAlbumCard));
    offset += d.items.length;
    more.hidden = !d.more;
  };
  sort.addEventListener('change', () => { setHash(`#/music/albums?sort=${sort.value}`); load(true); });
  more.addEventListener('click', () => load(false));
  load(true);
}

async function renderMusicArtists() {
  document.title = 'Artists · SignalBox';
  const filter = h('input', { class: 'input', type: 'search', placeholder: 'Find an artist', 'aria-label': 'Find an artist' });
  const grid = h('div', { class: 'pgrid books artists' });
  const main = shell('/music', h('div', { class: 'title-row' }, h('h1', { text: 'Music' })), musicTabs('/music/artists'), h('div', { class: 'toolbar' }, filter), grid);
  if (!S.connected.navidrome) { musicMissing(main); return; }
  let d;
  try { d = await api('/music/artists'); } catch (err) { clear(grid, h('p', { class: 'err-line', text: err.message })); return; }
  const paint = () => {
    const f = filter.value.trim().toLowerCase();
    const xs = d.items.filter((a) => !f || a.name.toLowerCase().includes(f));
    clear(grid, xs.map((a) => pcard(`#/music/artist/${a.id}`, a.cover, a.name, plural(a.albums, 'album'), { book: true })), !xs.length ? h('p', { class: 'muted', text: 'No artists match that.' }) : null);
  };
  filter.addEventListener('input', paint);
  paint();
}

async function renderMusicArtist(id) {
  const main = loadingPage('/music');
  let a;
  try { a = await api(`/music/artist/${encodeURIComponent(id)}`); } catch (err) { failedPage(main, err, '#/music/artists', 'Back to Artists'); return; }
  document.title = `${a.name} · SignalBox`;
  const playAll = async (shuffle) => {
    try {
      const all = (await Promise.all(a.albums.map((x) => api(`/music/album/${encodeURIComponent(x.id)}`)))).flatMap((x) => x.songs);
      musicPlay(all, 0, { shuffle });
    } catch (err) { toast('Couldn\'t play that', err.message, 'err'); }
  };
  clear(main,
    h('a', { class: 'lbl back', href: '#/music/artists', text: '← Artists' }),
    h('section', { class: 'mhero', 'aria-label': a.name },
      poster(a.cover, a.name, 'book round'),
      h('div', { class: 'mtext' }, h('div', { class: 'lbl', text: 'Artist' }), h('h1', { text: a.name }), facts([plural(a.albums.length, 'album')]),
        h('div', { class: 'dbtns' },
          h('button', { class: 'btn play big', type: 'button', text: '▶ Play', onclick: () => playAll(false) }),
          h('button', { class: 'btn big', type: 'button', text: '⤮ Shuffle', onclick: () => playAll(true) })))),
    h('section', { class: 'drow', 'aria-label': 'Albums' }, h('h2', { class: 'lbl', text: 'Albums' }), h('div', { class: 'pgrid books' }, a.albums.map((x) => pcard(`#/music/album/${x.id}`, x.cover, x.title, x.year ? String(x.year) : '', { book: true })))));
}

async function renderMusicAlbum(id) {
  const main = loadingPage('/music');
  let al;
  try { al = await api(`/music/album/${encodeURIComponent(id)}`); } catch (err) { failedPage(main, err, '#/music', 'Back to Music'); return; }
  document.title = `${al.title} · SignalBox`;
  clear(main,
    h('a', { class: 'lbl back', href: al.artistId ? `#/music/artist/${al.artistId}` : '#/music', text: `← ${al.artist || 'Music'}` }),
    h('section', { class: 'mhero', 'aria-label': al.title },
      poster(al.cover, al.title, 'book'),
      h('div', { class: 'mtext' }, h('div', { class: 'lbl', text: 'Album' }), h('h1', { text: al.title }),
        al.artistId ? h('a', { class: 'martist', href: `#/music/artist/${al.artistId}`, text: al.artist }) : h('div', { class: 'martist', text: al.artist }),
        facts([al.year, al.genre, plural(al.songs.length, 'song'), al.duration ? hoursMin(al.duration) : null]),
        h('div', { class: 'dbtns' },
          h('button', { class: 'btn play big', type: 'button', text: '▶ Play', onclick: () => musicPlay(al.songs, 0) }),
          h('button', { class: 'btn big', type: 'button', text: '⤮ Shuffle', onclick: () => musicPlay(al.songs, 0, { shuffle: true }) })))),
    h('section', { class: 'card', 'aria-label': 'Songs' }, songList(al.songs)));
}

/** Songs in a list: press one to play from there (the rest of the list follows it). */
function songList(songs, { showAlbum = false } = {}) {
  const multiDisc = new Set(songs.map((s) => s.disc || 1)).size > 1;
  const box = h('ol', { class: 'songs' }, songs.map((s, i) => h('li', null, h('button', { class: `song${MU.cur && MU.cur.id === s.id ? ' on' : ''}`, type: 'button', 'data-song': s.id, onclick: () => musicPlay(songs, i) },
    h('span', { class: 'sn', text: multiDisc ? `${s.disc || 1}-${s.track || i + 1}` : String(s.track || i + 1) }),
    h('span', { class: 'st' }, h('b', { class: 'ellipsis', text: s.title }), showAlbum || (s.artist && songs.some((x) => x.artist !== s.artist)) ? h('span', { class: 'muted ellipsis', text: [s.artist, showAlbum ? s.album : null].filter(Boolean).join(' · ') }) : null),
    h('span', { class: 'sd', text: clock(s.duration) })))));
  return box;
}

/* ---------- The music player: a queue, kept across pages, in the same bar as books ---------- */

const MU = { el: null, queue: [], i: 0, cur: null, told: false };
const AUDIO_TYPE = { mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/mp4', alac: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus', wav: 'audio/wav' };
const playsHere = (suffix) => { const t = AUDIO_TYPE[suffix]; return !!t && !!(MU.el || new Audio()).canPlayType(t); };

function musicPlay(songs, i = 0, { shuffle = false } = {}) {
  if (!songs.length) return;
  if (A.book) stopAudio(false); // one thing plays at a time
  let q = songs.slice();
  if (shuffle) { for (let k = q.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q[k], q[j]] = [q[j], q[k]]; } i = 0; }
  MU.queue = q;
  if (!MU.el) {
    MU.el = new Audio();
    MU.el.preload = 'auto';
    MU.el.addEventListener('ended', () => { musicTell(true); if (MU.i < MU.queue.length - 1) musicLoad(MU.i + 1); else paintMusicBar(); });
    MU.el.addEventListener('timeupdate', () => { paintMusicBar(); if (!MU.told && MU.el.currentTime > Math.min(240, (MU.el.duration || 0) / 2)) musicTell(true); });
    MU.el.addEventListener('play', () => { themeStop(); paintMusicBar(); });
    MU.el.addEventListener('pause', paintMusicBar);
    MU.el.addEventListener('error', () => { if (MU.cur) toast('That song didn\'t play', 'Navidrome didn\'t send the audio. Check that it\'s running.', 'err'); });
  }
  musicLoad(i);
  buildMusicBar();
}

function musicLoad(i) {
  MU.i = i;
  MU.cur = MU.queue[i];
  MU.told = false;
  MU.el.src = `/api/music/stream/${encodeURIComponent(MU.cur.id)}${playsHere(MU.cur.suffix) ? '' : '?f=mp3'}`;
  MU.el.play().catch(() => {});
  api(`/music/played/${encodeURIComponent(MU.cur.id)}`, { method: 'POST', body: { done: false } }).catch(() => {});
  document.querySelectorAll('.song.on').forEach((b) => b.classList.remove('on'));
  document.querySelectorAll(`.song[data-song="${CSS.escape(MU.cur.id)}"]`).forEach((b) => b.classList.add('on'));
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: MU.cur.title, artist: MU.cur.artist, album: MU.cur.album, artwork: MU.cur.cover ? [{ src: MU.cur.cover.replace(/size=\d+/, 'size=600'), sizes: '600x600' }] : [] });
    navigator.mediaSession.setActionHandler('play', () => MU.el.play());
    navigator.mediaSession.setActionHandler('pause', () => MU.el.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => musicPrev());
    navigator.mediaSession.setActionHandler('nexttrack', () => { if (MU.i < MU.queue.length - 1) musicLoad(MU.i + 1); });
    navigator.mediaSession.setActionHandler('seekbackward', null);
    navigator.mediaSession.setActionHandler('seekforward', null);
  }
  if (MU.bar) buildMusicBar();
}
function musicTell(done) {
  if (!MU.cur || MU.told) return;
  MU.told = true;
  api(`/music/played/${encodeURIComponent(MU.cur.id)}`, { method: 'POST', body: { done } }).catch(() => {});
}
function musicPrev() { if (MU.el.currentTime > 4 || MU.i === 0) MU.el.currentTime = 0; else musicLoad(MU.i - 1); }

function buildMusicBar() {
  const box = document.getElementById('player');
  const s = MU.cur;
  const B = MU.bar = {};
  B.play = h('button', { class: 'vbtn main', type: 'button', 'aria-label': 'Pause', onclick: () => (MU.el.paused ? MU.el.play() : MU.el.pause()) }, icon('pause'));
  B.seek = h('input', { class: 'range', type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Position in song' });
  B.time = h('span', { class: 'vtime', style: 'font-size:13px' });
  B.left = h('span', { class: 'vtime extra', style: 'font-size:13px;color:var(--muted)' });
  B.dragging = false;
  B.seek.addEventListener('input', () => { B.dragging = true; setRange(B.seek, B.seek.value / 10); });
  B.seek.addEventListener('change', () => { if (MU.el.duration) MU.el.currentTime = (B.seek.value / 1000) * MU.el.duration; B.dragging = false; });
  clear(box, h('div', { class: 'mini music', role: 'region', 'aria-label': 'Music player' },
    h('a', { class: 'who', href: s.albumId ? `#/music/album/${s.albumId}` : '#/music' }, poster(s.cover, s.album || s.title, 'book'), h('div', { style: 'min-width:0' }, h('div', { class: 'tt ellipsis', text: s.title }), h('div', { class: 'ch ellipsis', text: s.artist }))),
    h('div', { class: 'ctl' },
      h('button', { class: 'vbtn skip', type: 'button', 'aria-label': 'Previous song', onclick: musicPrev }, '⏮'),
      B.play,
      h('button', { class: 'vbtn skip', type: 'button', 'aria-label': 'Next song', disabled: MU.i >= MU.queue.length - 1, onclick: () => musicLoad(MU.i + 1) }, '⏭')),
    h('div', { class: 'seekw' }, B.time, B.seek, B.left),
    h('div', { class: 'ctl' }, h('span', { class: 'vtime extra', style: 'font-size:12px;color:var(--muted)', text: `${MU.i + 1} of ${MU.queue.length}` }),
      h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Close player', onclick: () => stopMusic(false) }, icon('close')))));
  box.hidden = false;
  document.body.classList.add('has-player');
  paintMusicBar();
}

function paintMusicBar() {
  const B = MU.bar;
  if (!B || !MU.cur) return;
  clear(B.play, icon(MU.el.paused ? 'play' : 'pause'));
  B.play.setAttribute('aria-label', MU.el.paused ? 'Play' : 'Pause');
  const d = MU.el.duration || MU.cur.duration || 1;
  const t = MU.el.currentTime || 0;
  if (!B.dragging) { B.seek.value = String(Math.round((t / d) * 1000)); setRange(B.seek, (t / d) * 100); }
  B.time.textContent = clock(t);
  B.left.textContent = `−${clock(Math.max(0, d - t))}`;
}

function stopMusic(keepBar) {
  if (!MU.el || !MU.cur) return;
  if (!MU.el.paused) MU.el.pause();
  if (keepBar) return;
  MU.el.removeAttribute('src');
  MU.el.load();
  MU.cur = null;
  MU.bar = null;
  document.querySelectorAll('.song.on').forEach((b) => b.classList.remove('on'));
  const box = document.getElementById('player');
  box.hidden = true;
  clear(box);
  document.body.classList.remove('has-player');
}

/* ================= Books ================= */

/* Books and podcasts share a page when Audiobookshelf has both. What it has comes with the first answer, and is kept
   so the tabs are there right away the next time. */
function bookTabs(active) {
  const box = h('div');
  const paint = () => clear(box, S.shelf && S.shelf.hasBooks && S.shelf.hasPodcasts ? h('nav', { class: 'seg', 'aria-label': 'Books and podcasts', style: 'margin-bottom:20px' },
    [['/books', 'Books'], ['/podcasts', 'Podcasts']].map(([href, t]) => h('a', { href: `#${href}`, 'aria-current': active === href ? 'page' : null, text: t }))) : null);
  paint();
  return { el: box, got: ({ hasBooks, hasPodcasts }) => { const was = JSON.stringify(S.shelf); S.shelf = { hasBooks, hasPodcasts }; if (JSON.stringify(S.shelf) !== was) paint(); } };
}

function renderBooks(q) {
  document.title = 'Books · SignalBox';
  const tabs = bookTabs('/books');
  const main = shell('/books', h('div', { class: 'title-row' }, h('h1', { text: 'Books' }), h('span', { class: 'lbl', id: 'book-count' })), tabs.el);
  if (!S.connected.audiobookshelf) {
    add(main, h('section', { class: 'card empty' }, h('b', { text: 'No book server connected' }), S.me.role === 'admin' ? h('span', null, 'Connect Audiobookshelf in ', h('a', { href: '#/settings/services?open=audiobookshelf', text: 'Settings → Services' }), '.') : 'Ask your admin to connect Audiobookshelf.'));
    return;
  }
  const cl = h('section', { class: 'card', style: 'margin-bottom:24px', hidden: true }, h('div', { class: 'card-head' }, h('h2', { text: 'Continue listening' })), h('div', { class: 'row-scroll' }));
  const filter = h('input', { class: 'input', type: 'search', placeholder: 'Search books, authors, narrators', 'aria-label': 'Search books', value: q.get('q') || '' });
  const sort = h('select', { class: 'input', 'aria-label': 'Sort' }, h('option', { value: 'added', text: 'Recently added' }), h('option', { value: 'title', text: 'A–Z' }));
  const grid = h('div', { class: 'pgrid books' });
  const more = h('button', { class: 'btn', type: 'button', text: 'Show more', hidden: true, style: 'margin:24px auto 0;display:flex' });
  add(main, cl, h('div', { class: 'toolbar' }, filter, sort), grid, more);
  let offset = 0;
  let seq = 0;
  let deb;
  filter.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => load(true), 350); });
  sort.addEventListener('change', () => load(true));
  more.addEventListener('click', () => load(false));
  async function load(reset) {
    const my = ++seq;
    if (reset) { offset = 0; clear(grid, h('p', { class: 'muted' }, rolling(), ' Loading…')); }
    let d;
    try { d = await api(`/books/list?${new URLSearchParams({ q: filter.value.trim(), sort: sort.value, offset: String(offset), limit: '48' })}`); } catch (err) { clear(grid, h('p', { class: 'err-line', text: err.message })); return; }
    if (my !== seq || !grid.isConnected) return;
    if (d.hasPodcasts && !d.hasBooks) { location.replace('#/podcasts'); return; }
    tabs.got(d);
    if (reset) clear(grid);
    const bc = document.getElementById('book-count');
    if (bc) bc.textContent = d.total ? `${d.total} book${d.total === 1 ? '' : 's'}` : '';
    if (!d.items.length && reset) grid.append(h('p', { class: 'muted', text: d.note || (filter.value ? 'Nothing matches that.' : 'No books yet.') }));
    add(grid, d.items.map((b) => pcard(`#/book/${b.id}`, b.cover, b.title, b.author, { book: true, pct: b.progress ? b.progress.pct : 0, done: b.progress && b.progress.done })));
    offset = d.offset + d.items.length;
    more.hidden = !d.total || offset >= d.total || !!filter.value.trim();
  }
  load(true);
  paintContinue(cl, 'books');
}

/** A description. A long one is folded, with a button to read the rest. */
function foldedText(text) {
  if (!text) return null;
  const about = h('p', { class: 'overview', style: 'white-space:pre-line', text });
  if (text.length <= 700) return about;
  about.classList.add('clamp');
  const more = h('button', { class: 'btn small ghost', type: 'button', text: 'Read more', 'aria-expanded': 'false', onclick: () => { const open = about.classList.toggle('clamp') === false; more.textContent = open ? 'Read less' : 'Read more'; more.setAttribute('aria-expanded', String(open)); } });
  return [about, more];
}

/* ---------- Podcasts. An episode is a book to the player and to the progress, with 'podcast.episode' as its id ---------- */

const epDay = (at) => (at ? new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }) : '');
const showCard = (s) => pcard(`#/podcast/${s.id}`, s.cover, s.title, plural(s.episodes, 'episode'), { book: true });

/** One episode in a list: play, its page, and how far they are. `inShow`: on its podcast's own page, where the cover would only repeat. */
function epRow(e, { inShow = false, changed = null } = {}) {
  let p = e.progress;
  const isOn = () => !!A.book && A.book.id === e.id;
  const play = h('button', { class: 'vbtn', type: 'button', onclick: async () => {
    if (isOn()) { toggleBook(); return; }
    bookAudio(); // made while the finger is down: an iPhone only lets a page play sound it asked for then
    play.disabled = true;
    try { const b = await api(`/books/item/${encodeURIComponent(e.id)}`); playBook(b, startOf(b)); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    play.disabled = false;
    paint();
  } });
  const check = h('button', { class: 'vbtn', type: 'button', onclick: async () => {
    const done = !!(p && p.done);
    check.disabled = true;
    try {
      if (done) { await api('/progress/clear', { method: 'POST', body: { key: `book:${e.id}` } }); p = null; } else {
        if (isOn()) stopAudio(false);
        await api('/progress', { method: 'POST', body: { key: `book:${e.id}`, pos: e.durationSec, dur: e.durationSec, done: true, now: true } });
        p = { done: true, pos: 0, dur: e.durationSec, pct: 0 };
      }
      e.progress = p;
      if (changed) changed();
    } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    check.disabled = false;
    paint();
  } }, icon('check'));
  const meta = h('div', { class: 'meta' });
  const fill = h('div', { class: 'ep-bar' });
  const row = h('div', { class: 'li ep-row' }, play,
    inShow ? null : h('a', { class: 'ep-cover', href: `#/podcast/${e.podcast}`, 'aria-label': e.author }, poster(e.cover, e.author, 'book')),
    h('a', { class: 'grow', href: `#/book/${e.id}` }, h('b', { class: 'ep-t', text: e.title }), meta, inShow && e.about ? h('p', { class: 'ep-about', text: e.about }) : null, fill),
    check);
  let was = '';
  const paint = () => {
    const on = isOn();
    const going = on && !A.el.paused;
    const done = !on && !!(p && p.done);
    const at = on ? A.pos() : p && !p.done ? p.pos : 0;
    const pct = Math.min(100, Math.floor((at / (e.durationSec || 1)) * 100));
    const words = [inShow ? '' : e.author, epDay(e.at), done ? 'Finished' : on || at > 10 ? bookLeft(e, at) : hoursMin(e.durationSec)].filter(Boolean).join(' · ');
    const sig = `${going}|${done}|${on || at > 10 ? pct : -1}|${words}`;
    if (sig === was) return;
    was = sig;
    row.classList.toggle('done', done);
    clear(play, icon(going ? 'pause' : 'play'));
    play.setAttribute('aria-label', `${going ? 'Pause' : at > 10 ? 'Resume' : 'Play'} ${e.title}`);
    check.classList.toggle('on', done);
    check.title = done ? 'Mark as not finished' : 'Mark as finished';
    check.setAttribute('aria-label', `${check.title}: ${e.title}`);
    meta.textContent = words;
    clear(fill, on || at > 10 ? bar(pct, 'var(--amber)') : null);
  };
  paint();
  row.follow = () => { if (A.book || was.startsWith('true')) { if (isOn()) e.progress = p = { pos: A.pos(), dur: e.durationSec, done: A.el.ended, at: Date.now() }; paint(); } };
  return row;
}
/** Keeps the rows of a list in step with the player. */
const followRows = (box) => every(1000, () => box.querySelectorAll('.ep-row').forEach((r) => r.follow()));

function renderPodcasts(q) {
  document.title = 'Podcasts · SignalBox';
  const tabs = bookTabs('/podcasts');
  const count = h('span', { class: 'lbl' });
  const main = shell('/books', h('div', { class: 'title-row' }, h('h1', { text: 'Podcasts' }), count), tabs.el);
  if (!S.connected.audiobookshelf) { location.replace('#/books'); return; }
  const cl = h('section', { class: 'card', style: 'margin-bottom:24px', hidden: true }, h('div', { class: 'card-head' }, h('h2', { text: 'Continue listening' })), h('div', { class: 'row-scroll' }));
  const filter = h('input', { class: 'input', type: 'search', placeholder: 'Search podcasts and episodes', 'aria-label': 'Search podcasts', value: q.get('q') || '' });
  const out = h('div');
  add(main, cl, h('div', { class: 'toolbar' }, filter), out);
  let seq = 0;
  let deb;
  filter.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(load, 350); });
  async function load() {
    const my = ++seq;
    const term = filter.value.trim();
    if (!out.firstChild) out.append(h('p', { class: 'muted' }, rolling(), ' Loading…'));
    let d;
    try { d = await api(`/podcasts?${new URLSearchParams({ q: term })}`); } catch (err) { if (my === seq) clear(out, h('p', { class: 'err-line', text: err.message })); return; }
    if (my !== seq) return;
    tabs.got(d);
    if (!term) count.textContent = d.shows.length ? plural(d.shows.length, 'podcast') : '';
    let n = 8;
    const list = h('div', { class: 'divided' });
    const more = h('button', { class: 'btn small ghost', type: 'button', text: 'Show more', style: 'margin-top:12px', onclick: () => { n += 20; rows(); } });
    const rows = () => { add(list, d.recent.slice(list.children.length, n).map((e) => epRow(e))); more.hidden = n >= d.recent.length; };
    rows();
    clear(out,
      d.recent.length ? h('section', { class: 'card', style: 'margin-bottom:24px' }, h('div', { class: 'card-head' }, h('h2', { text: term ? 'Episodes' : 'New episodes' })), list, more) : null,
      d.shows.length ? h('div', { class: 'pgrid books' }, d.shows.map(showCard)) : null,
      !d.shows.length && !d.recent.length ? h('p', { class: 'muted', text: term ? 'Nothing matches that.' : d.note || 'No podcasts yet. Add one in Audiobookshelf and it shows up here.' }) : null);
  }
  load();
  followRows(out);
  paintContinue(cl, 'podcasts');
}

async function renderPodcast(id) {
  const main = shell('/books', h('p', { class: 'muted' }, rolling(), ' Loading…'));
  let s;
  try { s = await api(`/podcasts/${encodeURIComponent(id)}`); } catch (err) { clear(main, h('p', { class: 'err-line', text: err.message })); return; }
  document.title = `${s.title} · SignalBox`;
  const unheard = (e) => !(e.progress && e.progress.done);
  // Where to go on: the one they're in the middle of, else the newest (or the first, if it's a story in parts)
  const pick = () => {
    const going = s.episodes.filter((e) => e.progress && !e.progress.done && e.progress.pos > 10).sort((a, b) => b.progress.at - a.progress.at)[0];
    if (going) return ['Resume', going];
    const left = s.episodes.filter(unheard);
    return s.serial ? [left.length < s.episodes.length ? 'Play the next one' : 'Play the first one', left[0]] : ['Play the newest', left[left.length - 1]];
  };
  const play = h('button', { class: 'btn primary big', type: 'button', style: 'border-color:var(--amber);color:var(--amber)', onclick: async () => {
    const [, e] = pick();
    if (!e) return;
    bookAudio();
    try { const b = await api(`/books/item/${encodeURIComponent(e.id)}`); playBook(b, startOf(b)); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
  } });
  const which = h('p', { class: 'hint' });
  let drawn = '';
  const paint = () => {
    const [what, e] = pick();
    const sig = `${what}|${e ? e.id : ''}`;
    if (sig === drawn) return;
    drawn = sig;
    play.hidden = !e;
    play.textContent = `▶ ${what}`;
    which.textContent = e ? e.title : s.episodes.length ? 'You\'ve finished every episode.' : '';
  };
  const list = h('div', { class: 'divided' });
  const count = h('span', { class: 'lbl' });
  const filter = h('input', { class: 'input', type: 'search', placeholder: 'Search episodes', 'aria-label': 'Search episodes' });
  const order = h('select', { class: 'input', 'aria-label': 'Order' }, h('option', { value: 'new', text: 'Newest first' }), h('option', { value: 'old', text: 'Oldest first' }));
  order.value = s.serial ? 'old' : 'new';
  const show = h('select', { class: 'input', 'aria-label': 'Which episodes' }, h('option', { value: 'all', text: 'All episodes' }), h('option', { value: 'left', text: 'Not finished' }));
  const more = h('button', { class: 'btn', type: 'button', text: 'Show more', hidden: true, style: 'margin:20px auto 0;display:flex' });
  let found = [];
  const next = () => { const n = list.querySelectorAll('.ep-row').length; add(list, found.slice(n, n + 40).map((e) => epRow(e, { inShow: true, changed: paint }))); more.hidden = n + 40 >= found.length; };
  const fill = () => {
    const term = filter.value.trim().toLowerCase();
    found = s.episodes.filter((e) => (show.value === 'all' || unheard(e)) && (!term || `${e.title}\n${e.about}`.toLowerCase().includes(term)));
    if (order.value === 'new') found.reverse();
    count.textContent = String(found.length);
    clear(list, found.length ? null : h('p', { class: 'muted', style: 'padding:12px 0', text: s.episodes.length ? 'No episodes like that.' : 'No episodes downloaded yet. Audiobookshelf downloads them, and then they show up here.' }));
    next();
  };
  filter.addEventListener('input', fill);
  order.addEventListener('change', fill);
  show.addEventListener('change', fill);
  more.addEventListener('click', next);
  clear(main,
    h('a', { class: 'lbl', href: '#/podcasts', style: 'display:inline-block;margin-bottom:18px;color:var(--cyan)', text: '← Podcasts' }),
    h('div', { class: 'detail' },
      h('div', { class: 'poster-col' }, poster(`${s.cover}&size=l`, s.title, 'lg book')),
      h('div', null,
        h('h1', { text: s.title }),
        h('div', { class: 'meta-line' }, [s.author, plural(s.episodes.length, 'episode'), ...s.genres].filter(Boolean).map((x) => h('span', { text: x }))),
        h('div', { class: 'btns' }, play), which, foldedText(s.description))),
    h('section', { class: 'card', style: 'margin-top:24px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Episodes' }), count),
      s.episodes.length > 1 ? h('div', { class: 'toolbar' }, filter, show, order) : null, list, more));
  fill();
  followRows(list);
  every(1000, paint);
}

async function renderBook(id) {
  const main = shell('/books', h('p', { class: 'muted' }, rolling(), ' Loading…'));
  let b;
  try { b = await api(`/books/item/${encodeURIComponent(id)}`); } catch (err) { clear(main, h('p', { class: 'err-line', text: err.message })); return; }
  document.title = `${b.title} · SignalBox`;
  const isOn = () => !!A.book && A.book.id === b.id;
  let p = b.progress;
  const where = () => (isOn() && !A.el.ended ? A.pos() : p && !p.done ? p.pos : 0);
  const chapList = h('div', { class: 'chapters' }, b.chapters.map((c, i) => h('button', { class: 'chap', type: 'button', 'data-i': String(i), onclick: () => { playBook(b, c.start); paint(); } },
    h('span', { class: 'ellipsis', text: c.title }), h('span', { class: 'mono', text: clock(c.start) }))));
  const play = h('button', { class: 'btn primary big', type: 'button', style: 'border-color:var(--amber);color:var(--amber)', onclick: () => { if (isOn()) { location.hash = '#/playing'; return; } playBook(b, where()); paint(); } });
  const over = h('button', { class: 'btn big', type: 'button', text: 'Start over', onclick: () => { playBook(b, 0); paint(); } });
  const fin = h('button', { class: 'btn big', type: 'button', onclick: async () => {
    const done = !!(p && p.done);
    busy(fin, true, done ? 'Mark as not finished' : 'Mark as finished');
    try {
      if (done) { await api('/progress/clear', { method: 'POST', body: { key: `book:${b.id}` } }); p = null; } else {
        if (isOn()) stopAudio(false);
        await api('/progress', { method: 'POST', body: { key: `book:${b.id}`, pos: b.durationSec, dur: b.durationSec, done: true, now: true } });
        p = { done: true, pos: 0, dur: b.durationSec, pct: 0 };
      }
    } catch (err) { toast('That didn\'t work', err.message, 'err'); }
    busy(fin, false);
    paint();
  } });
  const fill = h('div');
  let last = -2;
  let pct = -1;
  // Follows along while it plays
  const paint = () => {
    const at = where();
    const done = !isOn() && !!(p && p.done);
    play.textContent = isOn() ? 'Open player' : at > 10 ? `▶ Resume at ${clock(at)}` : done ? '▶ Play again' : '▶ Play';
    over.hidden = !(at > 10);
    if (!fin.disabled) fin.textContent = done ? 'Mark as not finished' : 'Mark as finished';
    const now = done ? 101 : Math.floor((at / (b.durationSec || 1)) * 100);
    const words = done ? 'Finished' : isOn() || at > 10 ? `${now}% · ${bookLeft(b, at)}` : '';
    if (words !== pct) { pct = words; clear(fill, words ? h('div', { style: 'max-width:420px;margin-top:16px' }, bar(done ? 100 : now, 'var(--amber)'), h('p', { class: 'hint', text: words })) : null); }
    const i = isOn() || at > 0 ? bookPart(b, at).i : -1;
    if (i !== last) {
      last = i;
      chapList.querySelectorAll('.chap').forEach((el) => el.classList.toggle('on', Number(el.dataset.i) === i));
      const row = chapList.children[i];
      if (row) chapList.scrollTop = row.offsetTop - chapList.offsetTop - chapList.clientHeight / 2 + row.offsetHeight / 2; // the list moves, not the page
    }
  };
  // A long description is folded
  const about = foldedText(b.description);
  const series = h('div');
  clear(main,
    h('a', { class: 'lbl', href: b.podcast ? `#/podcast/${b.podcast}` : '#/books', style: 'display:inline-block;margin-bottom:18px;color:var(--cyan)', text: b.podcast ? `← ${b.author}` : '← Books' }),
    h('div', { class: 'detail' },
      h('div', { class: 'poster-col' }, poster(b.cover ? `${b.cover}&size=l` : '', b.title, 'lg book')),
      h('div', null,
        h('h1', { text: b.title }),
        h('div', { class: 'meta-line' }, [b.author, b.narrator ? `Read by ${b.narrator}` : '', b.podcast ? epDay(b.at) : '', hoursMin(b.durationSec), b.publishedYear].filter(Boolean).map((x) => h('span', { text: x }))),
        b.series ? h('div', { class: 'chips' }, h('span', { class: 'chip', text: b.series })) : null,
        b.hasEbookOnly ? h('div', { class: 'notice' }, h('b', { text: 'This one has no audio' }), h('span', { class: 'muted', text: 'It\'s an ebook. Reading in SignalBox comes later.' })) : h('div', { class: 'btns' }, play, over, fin),
        fill, about,
        b.chapters.length ? h('section', { class: 'card', style: 'margin-top:16px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Chapters' }), h('span', { class: 'lbl', text: `${b.chapters.length}` })), chapList) : null)),
    series);
  if (!b.hasEbookOnly) { paint(); every(1000, paint); }
  if (b.inSeries && b.inSeries.length) {
    api(`/books/item/${encodeURIComponent(b.id)}/series`).then((d) => {
      clear(series, d.series.map((s) => h('section', { class: 'drow', 'aria-label': `More in ${s.name}` }, h('h2', { class: 'lbl', text: s.name }),
        h('div', { class: 'row-scroll' }, s.items.map((x) => {
          const el = pcard(`#/book/${x.id}`, x.cover, x.title, [x.number === null ? '' : `Book ${x.number}`, x.id === b.id ? 'This one' : ''].filter(Boolean).join(' · '), { book: true, pct: x.progress && !x.progress.done ? x.progress.pct : 0, done: x.progress && x.progress.done });
          if (x.id === b.id) el.setAttribute('aria-current', 'true');
          return el;
        })))));
    }).catch(() => { /* the page is fine without it */ });
  }
}

/* ---------- The audio player itself: one <audio>, kept across pages ---------- */

const A = { el: null, book: null, track: 0, saveT: null, want: null, pausedAt: 0, sleep: null, undo: null, ahead: null, next: null, pos: () => 0 };
const SPEEDS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2, 2.5, 3];
const SKIPS = [10, 15, 30, 45, 60];
const bookSkip = () => { try { const v = Number(localStorage.getItem('sb.bookSkip')); return SKIPS.includes(v) ? v : 30; } catch { return 30; } };
const bookSpeed = () => { try { const v = Number(localStorage.getItem('sb.bookSpeed')); return SPEEDS.includes(v) ? v : 1; } catch { return 1; } };
function setBookSpeed(v) {
  try { localStorage.setItem('sb.bookSpeed', String(v)); } catch { /* private mode */ }
  if (A.el) { A.el.defaultPlaybackRate = v; A.el.playbackRate = v; } // the default too: the next file would start at 1× otherwise
  tellPosition();
  paintBook();
}

/** The stretch the progress bar covers: the chapter you're in, or the whole book if it has no chapters. */
function bookPart(book, pos) {
  const i = book.chapters.findLastIndex((c) => pos >= c.start);
  const c = book.chapters[i];
  if (!c) return { i: -1, title: '', start: 0, end: book.durationSec || 1 };
  const next = book.chapters[i + 1];
  return { i, title: c.title, start: c.start, end: Math.max(c.start + 1, next ? next.start : Math.max(c.end, book.durationSec || 0)) };
}
/** What's left of the book, at the speed you listen. */
const bookLeft = (book, pos) => { const v = bookSpeed(); const s = Math.max(0, book.durationSec - pos) / v; return `${s < 60 ? 'under a minute' : hoursMin(s)} left${v === 1 ? '' : ` at ${v}×`}`; };
const saveBook = (extra = {}, keepalive = false) => saveProgress(`book:${A.book.id}`, A.pos(), A.book.durationSec, keepalive, extra);

const bookWord = (b) => (b.podcast ? 'episode' : 'book');

function playBook(book, startSec = 0) {
  if (!book.tracks.length) return;
  stopMusic(false); // one thing plays at a time
  cancelNext();
  A.ahead = null;
  const other = !!A.book && A.book.id !== book.id;
  bookAudio();
  if (other) { if (!A.el.ended) saveBook({ now: true }); A.sleep = null; A.undo = null; }
  A.book = book;
  A.el.defaultPlaybackRate = bookSpeed();
  const i = Math.max(0, book.tracks.findLastIndex((t) => startSec >= t.start));
  loadTrack(i, startSec - book.tracks[i].start, true);
  if (A.sleep && A.sleep.end) A.sleep.end = bookPart(book, startSec).end;
  buildMini();
  if (other && nowp) openPage(); // the whole page is open: show the new book there
  clearInterval(A.saveT);
  A.saveT = setInterval(() => { if (A.book && !A.el.paused) saveBook(); }, 15000);
  if ('mediaSession' in navigator) {
    const on = (what, fn) => { try { navigator.mediaSession.setActionHandler(what, fn); } catch { /* this browser doesn't have it */ } };
    on('play', toggleBook);
    on('pause', () => A.el.pause());
    on('seekbackward', () => seekBook(A.pos() - bookSkip()));
    on('seekforward', () => seekBook(A.pos() + bookSkip()));
    on('previoustrack', null);
    on('nexttrack', null);
    on('seekto', (d) => { if (A.book && d.seekTime != null) seekBook(bookPart(A.book, A.pos()).start + d.seekTime); });
  }
}

/** The one <audio>, made the first time something plays. */
function bookAudio() {
  if (!A.el) {
    A.el = new Audio();
    A.el.preload = 'auto';
    A.el.addEventListener('ended', () => {
      if (!A.book) return;
      if (A.track < A.book.tracks.length - 1) {
        const next = A.book.tracks[A.track + 1].start;
        const stop = A.sleep && A.sleep.end && A.sleep.end <= next + 1; // the chapter to stop after was this file
        if (stop) A.sleep = null;
        loadTrack(A.track + 1, 0, !stop);
        if (stop) saveBook({ now: true });
      } else { const asleep = !!(A.sleep && A.sleep.end); if (asleep) A.sleep = null; saveProgress(`book:${A.book.id}`, A.book.durationSec, A.book.durationSec, false, { now: true }); paintBook(); if (!asleep) bookEnded(); }
    });
    A.el.addEventListener('timeupdate', () => { sleepCheck(); lookAhead(); paintBook(); });
    A.el.addEventListener('play', () => { themeStop(); tellPosition(); paintBook(); });
    A.el.addEventListener('pause', () => { A.pausedAt = Date.now(); paintBook(); if (A.book && !A.el.ended) saveBook({ now: true }); });
    A.el.addEventListener('error', () => { if (A.book) toast(`That ${bookWord(A.book)} didn't play`, 'Audiobookshelf didn\'t send the audio. Check that it\'s running.', 'err'); });
    A.pos = () => (!A.book ? 0 : A.want !== null ? A.want : A.book.tracks[A.track].start + (A.el.currentTime || 0));
    window.addEventListener('pagehide', () => { if (A.book && !A.el.paused) saveBook({ now: true }, true); });
  }
}

/* When a book ends, the next one in its series starts. It's looked up a little before the end, because a phone with
   its screen off only lets the next one start if that happens right away. */
function lookAhead(now = false) {
  if (!A.book || (A.ahead && A.ahead.id === A.book.id) || (!now && (A.want !== null || A.book.durationSec - A.pos() > 120))) return;
  const ahead = A.ahead = { id: A.book.id, book: null };
  ahead.got = api(`/books/item/${encodeURIComponent(ahead.id)}/next`).then((d) => { ahead.book = d.next && d.next.tracks.length ? d.next : null; }, () => { if (A.ahead === ahead) A.ahead = null; });
}
const startOf = (b) => (b.progress && !b.progress.done ? b.progress.pos : 0);
async function bookEnded() {
  const { book } = A;
  lookAhead(true);
  const { ahead } = A;
  if (ahead && !ahead.book) await ahead.got;
  if (!ahead || !ahead.book || A.book !== book || !A.el.ended) return;
  const next = ahead.book;
  A.next = { book: next, until: Date.now() + 10000, timer: setInterval(() => { if (Date.now() >= A.next.until) playNext(); else paintBook(); }, 250) };
  if (document.hidden) playNext(); else paintBook();
}
function cancelNext() { if (A.next) { clearInterval(A.next.timer); A.next = null; } }
function playNext() {
  const { book } = A.next;
  const { sleep } = A; // a timer in minutes keeps running into the next book
  playBook(book, startOf(book));
  A.sleep = sleep;
  paintBook();
}
document.addEventListener('visibilitychange', () => { if (document.hidden && A.next) playNext(); }); // locked during the countdown: timers stop

function toggleBook() {
  if (!A.book) return;
  if (A.next) { playNext(); return; }
  if (A.sleep && A.sleep.at < Date.now() && A.el.paused) A.sleep = null; // it ran out while the book was paused
  if (!A.el.paused) { A.el.pause(); return; }
  const away = A.pausedAt ? (Date.now() - A.pausedAt) / 1000 : 0;
  // A few seconds back after a break, to pick up the thread, but not into the chapter before
  const back = away > 3600 ? 20 : away > 300 ? 10 : away > 30 ? 5 : 0;
  if (back && A.want === null && !A.el.ended) A.el.currentTime = Math.max(0, bookPart(A.book, A.pos()).start - A.book.tracks[A.track].start, A.el.currentTime - back);
  A.el.play().catch(() => {});
  // Paused for a while? You may have listened somewhere else since, so carry on from there
  if (Date.now() - A.pausedAt > 60000) {
    const { book, pausedAt } = A;
    api(`/books/item/${encodeURIComponent(book.id)}`).then(({ progress: p }) => {
      if (A.book !== book || A.pausedAt !== pausedAt || !p || p.done || p.at <= pausedAt + 5000 || Math.abs(p.pos - A.pos()) < 30) return;
      seekBook(p.pos);
      toast('Moved to where you last listened', clock(p.pos));
    }).catch(() => {});
  }
}

function loadTrack(i, offset, autoplay) {
  A.track = i;
  const t = A.book.tracks[i];
  const src = `/api/stream/book/${encodeURIComponent(A.book.id)}/${encodeURIComponent(t.ino)}`;
  const want = A.want = t.start + Math.max(0, offset); // where it is until the file has loaded
  if (!A.el.src.endsWith(src)) A.el.src = src;
  const go = () => {
    if (A.want !== want) return; // another skip came in meanwhile
    A.el.currentTime = Math.max(0, offset);
    A.want = null;
    A.el.playbackRate = bookSpeed();
    if (autoplay) A.el.play().catch(() => {});
    tellPosition();
    paintBook();
  };
  if (A.el.readyState >= 1 && A.el.src.endsWith(src)) go(); else A.el.addEventListener('loadedmetadata', go, { once: true });
}

function seekBook(sec) {
  if (!A.book) return;
  cancelNext();
  sec = Math.max(0, Math.min(A.book.durationSec - 1, sec));
  const was = A.pos();
  if (Math.abs(was - sec) > 90) A.undo = { book: A.book.id, pos: was, until: Date.now() + 20000 }; // the page offers the way back
  if (A.sleep && A.sleep.end) A.sleep.end = bookPart(A.book, sec).end;
  const i = Math.max(0, A.book.tracks.findLastIndex((t) => sec >= t.start));
  if (i === A.track && A.want === null) A.el.currentTime = sec - A.book.tracks[i].start;
  else loadTrack(i, sec - A.book.tracks[i].start, !A.el.paused || A.want !== null);
  tellPosition();
  paintBook();
}
function skipChapter(by) {
  const at = A.pos();
  const { i, start } = bookPart(A.book, at);
  const to = A.book.chapters[by < 0 && at - start > 4 ? i : i + by];
  if (to) seekBook(to.start); else if (by < 0) seekBook(0);
}

/** Lock screen and headphones: which chapter it is, and a bar for that chapter. */
let told = '';
function tellPosition() {
  if (!A.book || !('mediaSession' in navigator)) return;
  const pos = A.pos();
  const part = bookPart(A.book, pos);
  const sig = `${A.book.id}|${part.i}`;
  if (told !== sig) {
    told = sig;
    navigator.mediaSession.metadata = new MediaMetadata({ title: A.book.title, artist: part.title || A.book.author, album: A.book.author, artwork: [{ src: `${A.book.cover}&size=l`, sizes: '900x900' }] });
  }
  try { navigator.mediaSession.setPositionState({ duration: part.end - part.start, position: Math.max(0, Math.min(part.end - part.start, pos - part.start)), playbackRate: A.el.playbackRate || 1 }); } catch { /* older browsers */ }
}

/* Sleep timer: { at } = a time of day to stop, { end } = the end of a chapter */
function setSleep(v) {
  A.el.volume = 1;
  A.sleep = v === 'chapter' ? { v, end: bookPart(A.book, A.pos()).end } : Number(v) ? { v, at: Date.now() + Number(v) * 60000 } : null;
  paintBook();
}
function sleepCheck() {
  const s = A.sleep;
  if (!s || !A.book || A.want !== null || A.el.paused) return;
  const leftSec = s.at ? (s.at - Date.now()) / 1000 : (s.end - 0.3 - A.pos()) / (A.el.playbackRate || 1);
  if (leftSec > 0) { A.el.volume = Math.max(0.05, Math.min(1, leftSec / 8)); return; } // fades out (iPhones and iPads don't let a page do that)
  A.sleep = null;
  A.el.pause();
  A.el.volume = 1;
}

/** A progress bar for the part of the book that's playing. Returns paint(), to call as it plays. */
function bookSeek(time, left) {
  const seek = h('input', { class: 'range amber', type: 'range', min: 0, max: 1, step: 'any', value: 0 });
  let held = null; // the chapter being dragged in stays put, even if the next one starts meanwhile
  const show = (part, pos) => {
    const len = part.end - part.start;
    const at = Math.max(0, Math.min(len, pos - part.start));
    if (!held) { seek.max = String(Math.max(1, Math.round(len))); seek.value = String(at); }
    setRange(seek, (at / len) * 100);
    seek.setAttribute('aria-label', part.i < 0 ? `Position in ${A.book ? bookWord(A.book) : 'book'}` : 'Position in chapter');
    seek.setAttribute('aria-valuetext', `${clock(at)} of ${clock(len)}`);
    time.textContent = clock(at);
    left.textContent = `−${clock(len - at)}`;
  };
  seek.addEventListener('input', () => { if (!A.book) return; held ||= bookPart(A.book, A.pos()); show(held, held.start + Number(seek.value)); });
  seek.addEventListener('change', () => {
    const part = held || (A.book && bookPart(A.book, A.pos()));
    held = null;
    if (part) seekBook(Math.min(part.end - 1, part.start + Number(seek.value)));
  });
  return { el: seek, paint: (part, pos) => { if (!held) show(part, pos); } };
}

const M = {};
let nowp = null; // the full page, while it's open
function buildMini() {
  const box = document.getElementById('player');
  const b = A.book;
  M.play = h('button', { class: 'vbtn main', type: 'button', 'aria-label': 'Pause', onclick: toggleBook }, icon('pause'));
  const time = h('span', { class: 'vtime', style: 'font-size:13px' });
  const left = h('span', { class: 'vtime extra', style: 'font-size:13px;color:var(--muted)' });
  M.seek = bookSeek(time, left);
  M.ch = h('div', { class: 'ch ellipsis' });
  M.whole = h('div', { class: 'whole ellipsis' });
  M.speed = h('button', { class: 'vbtn extra', type: 'button', 'aria-label': 'Speed', onclick: () => setBookSpeed(SPEEDS[(SPEEDS.indexOf(bookSpeed()) + 1) % SPEEDS.length]) });
  clear(box, h('div', { class: 'mini', role: 'region', 'aria-label': b.podcast ? 'Podcast player' : 'Audiobook player' },
    h('a', { class: 'who', href: '#/playing', 'aria-label': `Open the player for ${b.title}` }, poster(b.cover, b.title, 'book'), h('div', { style: 'min-width:0' }, h('div', { class: 'tt ellipsis', text: b.title }), M.ch, M.whole)),
    h('div', { class: 'ctl' },
      h('button', { class: 'vbtn skip', type: 'button', 'aria-label': `Back ${bookSkip()} seconds`, text: `−${bookSkip()}`, onclick: () => seekBook(A.pos() - bookSkip()) }),
      M.play,
      h('button', { class: 'vbtn skip', type: 'button', 'aria-label': `Forward ${bookSkip()} seconds`, text: `+${bookSkip()}`, onclick: () => seekBook(A.pos() + bookSkip()) })),
    h('div', { class: 'seekw' }, time, M.seek.el, left),
    h('div', { class: 'ctl' }, M.speed, h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Close player', onclick: () => { if (A.next) { cancelNext(); paintBook(); } else stopAudio(false); } }, icon('close')))));
  box.hidden = false;
  document.body.classList.add('has-player');
  paintBook();
}

const setPlayIcon = (btn) => {
  const what = A.el.paused ? 'play' : 'pause';
  if (btn.dataset.now === what) return;
  btn.dataset.now = what;
  clear(btn, icon(what));
  btn.setAttribute('aria-label', what === 'play' ? 'Play' : 'Pause');
};
function paintBook() {
  if (!A.book || !M.seek) return;
  const pos = A.pos();
  const part = bookPart(A.book, pos);
  if ('mediaSession' in navigator && told !== `${A.book.id}|${part.i}`) tellPosition();
  setPlayIcon(M.play);
  M.seek.paint(part, pos);
  const soon = A.next && Math.max(1, Math.ceil((A.next.until - Date.now()) / 1000));
  M.ch.textContent = soon ? `Next: ${A.next.book.title}` : part.title || A.book.author || '';
  M.whole.textContent = soon ? `Starts in ${soon} s` : A.el.ended ? 'Finished' : bookLeft(A.book, pos);
  M.speed.textContent = `${bookSpeed()}×`;
  if (nowp) nowp(part, pos);
}

/** The whole page for the book that's playing. Opened from the small player. */
function renderPlaying() {
  if (!A.book) { location.replace('#/books'); return; }
  const b = A.book;
  document.title = `${b.title} · SignalBox`;
  const round = (cls, label, what, fn) => h('button', { class: `vbtn ${cls}`, type: 'button', 'aria-label': label, title: label, onclick: fn }, what);
  const play = round('main', 'Pause', null, toggleBook);
  const time = h('span', { class: 'vtime' });
  const left = h('span', { class: 'vtime' });
  const seek = bookSeek(time, left);
  const chName = h('div', { class: 'np-ch' });
  const whole = h('div', { class: 'np-whole' });
  const track = h('i');
  const many = b.chapters.length > 1;
  const prev = many ? round('step', 'Previous chapter', icon('prevch'), () => skipChapter(-1)) : null;
  const next = many ? round('step', 'Next chapter', icon('nextch'), () => skipChapter(1)) : null;
  const speed = h('select', { class: 'input', 'aria-label': 'Speed', onchange: () => setBookSpeed(Number(speed.value)) }, SPEEDS.map((v) => h('option', { value: String(v), text: `${v}×` })));
  const sleep = h('select', { class: 'input', 'aria-label': 'Sleep timer', onchange: () => setSleep(sleep.value) },
    h('option', { value: '', text: 'Off' }), many ? h('option', { value: 'chapter', text: 'End of chapter' }) : null, [15, 30, 45, 60].map((n) => h('option', { value: String(n), text: `${n} min` })));
  const sleepLbl = h('span', { class: 'lbl', text: 'Sleep timer' });
  const more = h('button', { class: 'btn small', type: 'button', hidden: true, text: '+15 min', 'aria-label': 'Sleep 15 minutes later', onclick: () => { if (A.sleep && A.sleep.at) { A.sleep.at += 15 * 60000; A.el.volume = 1; paintBook(); } } });
  const back = round('skip', '', '', () => seekBook(A.pos() - bookSkip()));
  const fwd = round('skip', '', '', () => seekBook(A.pos() + bookSkip()));
  const skip = h('select', { class: 'input', 'aria-label': 'Skip buttons', onchange: () => { try { localStorage.setItem('sb.bookSkip', skip.value); } catch { /* private mode */ } setSkip(); buildMini(); } }, SKIPS.map((n) => h('option', { value: String(n), text: `${n} s` })));
  const setSkip = () => {
    const n = bookSkip();
    skip.value = String(n);
    for (const [btn, sign, word] of [[back, '−', 'Back'], [fwd, '+', 'Forward']]) { btn.textContent = `${sign}${n}`; btn.title = `${word} ${n} seconds`; btn.setAttribute('aria-label', btn.title); }
  };
  setSkip();
  const undo = h('button', { class: 'btn small', type: 'button', onclick: () => { const u = A.undo; if (u) { seekBook(u.pos); A.undo = null; paintBook(); } } });
  const undoRow = h('div', { class: 'np-undo', hidden: true }, undo);
  const nextWhen = h('span', { class: 'lbl' });
  const nextName = h('b', { class: 'ellipsis' });
  const nextRow = h('div', { class: 'card np-next', role: 'status', hidden: true }, h('div', { class: 'grow' }, nextWhen, nextName),
    h('button', { class: 'btn small primary', type: 'button', text: 'Play now', onclick: () => { if (A.next) playNext(); } }),
    h('button', { class: 'btn small ghost', type: 'button', text: 'Not now', onclick: () => { cancelNext(); paintBook(); } }));
  const rows = b.chapters.map((c) => h('button', { class: 'chap', type: 'button', onclick: () => { seekBook(c.start); if (A.el.paused) toggleBook(); } },
    h('span', { class: 'ellipsis', text: c.title }), h('span', { class: 'mono', text: clock(c.start) })));
  const list = h('div', { class: 'chapters', role: 'tabpanel', 'aria-label': 'Chapters' }, rows);
  // Bookmarks: a name is filled in, and can be changed
  const marks = h('div', { class: 'chapters np-marks', role: 'tabpanel', 'aria-label': 'Bookmarks', hidden: true });
  const markUrl = `/books/item/${encodeURIComponent(b.id)}/bookmarks`;
  const showMarks = ({ items }) => clear(marks, items.map((x) => h('div', { class: 'np-mark' },
    h('button', { class: 'chap', type: 'button', onclick: () => { seekBook(x.time); if (A.el.paused) toggleBook(); } }, h('span', { class: 'ellipsis', text: x.title }), h('span', { class: 'mono', text: clock(x.time) })),
    h('button', { class: 'vbtn', type: 'button', 'aria-label': `Rename ${x.title}`, title: 'Rename', onclick: (e) => renameMark(e.currentTarget.parentNode, x) }, icon('pencil')),
    h('button', { class: 'vbtn', type: 'button', 'aria-label': `Delete ${x.title}`, title: 'Delete', onclick: async () => {
      try { showMarks(await api(`${markUrl}/${Math.floor(x.time)}/remove`, { method: 'POST', body: {} })); } catch (err) { toast('The bookmark is still there', err.message, 'err'); }
    } }, icon('close')))),
  items.length ? null : h('p', { class: 'muted', style: 'padding:10px 12px', text: `No bookmarks in this ${bookWord(b)} yet. The Bookmark button saves the spot you're at.` }));
  const saveMark = async (time, title) => showMarks(await api(markUrl, { method: 'POST', body: { time, title } }));
  const renameMark = (row, x) => {
    const name = h('input', { class: 'input', type: 'text', maxlength: 120, value: x.title, 'aria-label': 'Bookmark name' });
    const f = h('form', { class: 'np-mark' }, name, h('button', { class: 'btn small', type: 'submit', text: 'Save' }));
    f.addEventListener('submit', async (e) => { e.preventDefault(); if (!name.value.trim()) return; try { await saveMark(x.time, name.value); } catch (err) { toast('The name wasn\'t saved', err.message, 'err'); } });
    row.replaceWith(f);
    name.focus();
    name.select();
  };
  const mark = async () => {
    const at = A.pos();
    try { await saveMark(at, `${bookPart(b, at).title || b.title} at ${clock(at)}`); toast('Bookmark added', clock(at)); } catch (err) { toast('The bookmark wasn\'t saved', err.message, 'err'); }
  };
  const loadMarks = () => api(markUrl).then(showMarks).catch((err) => clear(marks, h('p', { class: 'err-line', text: err.message })));
  const tab = (text, el) => h('button', { type: 'button', role: 'tab', text, onclick: () => pickTab(el) });
  const tabs = [rows.length ? [tab('Chapters', list), list] : null, [tab('Bookmarks', marks), marks]].filter(Boolean);
  const pickTab = (el) => {
    for (const [t, x] of tabs) { x.hidden = x !== el; t.classList.toggle('on', x === el); t.setAttribute('aria-selected', String(x === el)); }
    if (el === marks) loadMarks(); else { on = -2; paintBook(); }
  };
  const main = shell('/books', h('div', { class: 'np', role: 'region', 'aria-label': 'Now playing' },
    b.cover ? h('img', { class: 'np-wash', src: b.cover, alt: '', 'aria-hidden': 'true' }) : null,
    h('button', { class: 'btn ghost small np-back', type: 'button', onclick: () => history.back() }, icon('back'), 'Back'),
    h('div', { class: 'np-grid' },
      h('div', { class: 'np-main' },
        h('a', { class: 'np-cover', href: `#/book/${b.id}`, 'aria-label': `About ${b.title}` }, poster(b.cover ? `${b.cover}&size=l` : '', b.title, 'lg book')),
        h('h1', { text: b.title }),
        h('p', { class: 'np-by', text: [b.author, b.narrator ? `Read by ${b.narrator}` : '', b.podcast ? epDay(b.at) : ''].filter(Boolean).join(' · ') }),
        chName,
        h('div', { class: 'np-seek' }, seek.el, h('div', { class: 'np-times' }, time, left)),
        h('div', { class: 'np-ctl' }, prev, back, play, fwd, next),
        nextRow,
        undoRow,
        h('div', { class: 'np-opts' }, h('label', null, h('span', { class: 'lbl', text: 'Speed' }), speed), h('label', null, sleepLbl, sleep), h('label', null, h('span', { class: 'lbl', text: 'Skip' }), skip)),
        h('div', { class: 'btns np-more' }, h('button', { class: 'btn small', type: 'button', onclick: mark }, icon('bookmark'), 'Bookmark'), more),
        h('div', { class: 'np-book' }, h('div', { class: 'np-track' }, track), whole)),
      h('section', { class: 'card np-list' }, h('div', { class: 'np-tabs', role: 'tablist' }, tabs.map(([t]) => t)), list, marks))));
  document.body.classList.add('np-open'); // the small player would only say the same again
  let on = -2;
  nowp = (part, pos) => {
    if (!main.isConnected) return;
    if (A.book !== b && A.book.id !== b.id) return;
    setPlayIcon(play);
    seek.paint(part, pos);
    chName.textContent = part.title;
    chName.hidden = !part.title;
    const pct = b.durationSec ? Math.min(100, (pos / b.durationSec) * 100) : 0;
    track.style.width = `${pct}%`;
    whole.textContent = A.el.ended ? `You've finished this ${bookWord(b)}` : `${Math.floor(pct)}% of the ${bookWord(b)} · ${bookLeft(b, pos)}`;
    if (document.activeElement !== speed) speed.value = String(bookSpeed());
    if (document.activeElement !== sleep || !A.sleep) sleep.value = A.sleep ? A.sleep.v : '';
    sleepLbl.textContent = A.sleep && A.sleep.at ? `Sleep in ${Math.max(1, Math.ceil((A.sleep.at - Date.now()) / 60000))} min` : 'Sleep timer';
    more.hidden = !(A.sleep && A.sleep.at);
    const u = A.undo && A.undo.book === b.id && Date.now() < A.undo.until ? A.undo : null;
    undoRow.hidden = !u;
    if (u) undo.textContent = `Go back to ${clock(u.pos)}`;
    nextRow.hidden = !A.next;
    if (A.next) {
      const t = `Next in ${Math.max(1, Math.ceil((A.next.until - Date.now()) / 1000))} s`;
      if (nextWhen.textContent !== t) nextWhen.textContent = t;
      if (nextName.textContent !== A.next.book.title) nextName.textContent = A.next.book.title;
    }
    if (next) next.disabled = part.i >= b.chapters.length - 1;
    if (part.i === on) return;
    on = part.i;
    rows.forEach((r, i) => { r.classList.toggle('on', i === on); if (i === on) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); });
    // Only the list moves, never the page
    if (rows[on]) list.scrollTop = rows[on].offsetTop - list.offsetTop - list.clientHeight / 2 + rows[on].offsetHeight / 2;
  };
  const keys = (e) => {
    if (e.target.closest('input, select, textarea, button, a') || e.metaKey || e.ctrlKey || e.altKey || !A.book) return;
    if (e.key === ' ') toggleBook(); else if (e.key === 'ArrowLeft') seekBook(A.pos() - bookSkip()); else if (e.key === 'ArrowRight') seekBook(A.pos() + bookSkip()); else if (e.key === 'b') mark(); else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', keys);
  pickTab(tabs[0][1]);
  onLeave(() => { nowp = null; document.body.classList.remove('np-open'); document.removeEventListener('keydown', keys); });
  paintBook();
}

function stopAudio(keepBar) {
  stopMusic(keepBar);
  if (!A.el || !A.book) return;
  if (!A.el.paused) A.el.pause();
  if (keepBar) return;
  cancelNext();
  if (!A.el.ended) saveBook({ now: true });
  clearInterval(A.saveT);
  A.sleep = null;
  A.want = null;
  A.book = null;
  A.el.removeAttribute('src');
  A.el.load();
  const box = document.getElementById('player');
  box.hidden = true;
  clear(box);
  document.body.classList.remove('has-player');
}

/* ================= Photos ================= */

function photoTabs(active) {
  return h('nav', { class: 'seg', 'aria-label': 'Photos' }, [...(S.immich ? [['/immich', 'Immich']] : []), ['/photos', 'Timeline'], ['/photos/albums', 'Albums']].map(([href, t]) =>
    h('a', { href: `#${href}`, 'aria-current': active === href ? 'page' : null, text: t })));
}
const PH_THUMB = (id, size = 's') => `/api/photos/thumb/${id}${size === 'l' ? '?size=l' : ''}`;
const phMonth = (t) => new Date(t).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const phKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const phDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function photosMissing(main) {
  add(main, h('section', { class: 'card empty' }, h('b', { text: 'No photo folders yet' }),
    S.me.role === 'admin' ? h('span', null, 'Add your photo folders in ', h('a', { href: '#/settings/photos', text: 'Settings → Photos' }), '.') : 'Ask your admin to add a photo folder.'));
}

/** One square in a photo grid. `open` gets called with its place in the list. */
function phTile(x, i, open) {
  const img = h('img', { src: PH_THUMB(x.id), alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(h('span', { class: 'phbroken', text: x.name.split('.').pop().toUpperCase() })), { once: true });
  return h('button', { class: `ph${x.v ? ' vid' : ''}`, type: 'button', 'aria-label': `${x.v ? 'Video' : 'Photo'} ${x.name}, ${new Date(x.t).toLocaleDateString()}`, onclick: () => open(i) },
    img, x.v ? h('span', { class: 'phdur', text: x.dur ? `▶ ${phDur(x.dur)}` : '▶' }) : null);
}

function phAlbumCard(href, cover, name, count) {
  return h('a', { class: 'phalb', href },
    h('div', { class: 'phcover' }, cover ? h('img', { src: PH_THUMB(cover), alt: '', loading: 'lazy' }) : h('span', { class: 'phbroken', text: name.slice(0, 1).toUpperCase() })),
    h('b', { text: name }), h('span', { class: 'lbl', text: plural(count, 'item') }));
}

async function renderPhotos(q) {
  document.title = 'Photos · SignalBox';
  const body = h('div', null, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const jump = h('select', { class: 'input', 'aria-label': 'Jump to a month', hidden: true });
  const count = h('span', { class: 'lbl' });
  const main = shell('/photos', h('div', { class: 'title-row' }, h('h1', { text: 'Photos' }), count), h('div', { class: 'phhead' }, photoTabs('/photos'), jump), body);
  let home;
  try { home = await api('/photos/home'); } catch (err) { clear(body, h('p', { class: 'err-line', text: err.message })); return; }
  if (!home.albums.length) { clear(body); photosMissing(main); return; }
  S.phAlbums = home.albums.length;
  if (!home.total) {
    clear(body, h('p', { class: 'muted', text: home.scanning ? `Looking through your folders… ${home.scanning.done.toLocaleString()} found so far.` : 'No photos or videos in your folders yet.' }));
    if (home.scanning) { const t = setTimeout(() => { if (location.hash.startsWith('#/photos')) route(); }, 3000); onLeave(() => clearTimeout(t)); }
    return;
  }
  count.textContent = `${plural(home.total - home.videos, 'photo')}${home.videos ? ` · ${plural(home.videos, 'video')}` : ''}`;
  const years = new Map();
  for (const m of home.months) { const y = m.m.slice(0, 4); if (!years.has(y)) years.set(y, []); years.get(y).push(m); }
  add(jump, h('option', { value: '', text: 'Jump to…' }), [...years].map(([y, ms]) => h('optgroup', { label: y }, ms.map((m) => h('option', { value: m.m, text: `${new Date(`${m.m}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long' })} · ${m.n}` })))));
  jump.hidden = home.months.length < 2;
  jump.addEventListener('change', () => { if (jump.value) location.hash = `#/photos?month=${jump.value}`; });
  if (q.get('month')) jump.value = q.get('month');

  const items = [];
  let offset = 0;
  let total = Infinity;
  let loading = false;
  let lastKey = '';
  let grid = null;
  const list = h('div');
  const more = h('div', { class: 'phmore' });
  clear(body, list, more);
  const open = (i) => photoViewer(items, i, { more: () => (offset < total ? load() : null) });
  async function load() {
    if (loading || offset >= total) return;
    loading = true;
    try {
      const r = await api(`/photos/timeline?${new URLSearchParams({ offset: String(offset), limit: '240', ...(offset === 0 && q.get('month') ? { month: q.get('month') } : {}) })}`);
      if (offset === 0 && r.offset) offset = r.offset;
      total = r.total;
      for (const x of r.items) {
        const k = phKey(x.t);
        if (k !== lastKey) { lastKey = k; grid = h('div', { class: 'phgrid' }); add(list, h('h2', { class: 'phmonth', text: phMonth(x.t) }), grid); }
        grid.append(phTile(x, items.length, open));
        items.push(x);
      }
      offset += r.items.length;
      if (!r.items.length) total = offset;
    } catch (err) { msg(more, err.message); }
    loading = false;
  }
  await load();
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) load(); }, { rootMargin: '1200px' });
  io.observe(more);
  onLeave(() => io.disconnect());
}

async function renderPhotoAlbums() {
  document.title = 'Albums · Photos · SignalBox';
  const body = h('div', null, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const main = shell('/photos', h('div', { class: 'title-row' }, h('h1', { text: 'Photos' })), h('div', { class: 'phhead' }, photoTabs('/photos/albums')), body);
  let home;
  try { home = await api('/photos/home'); } catch (err) { clear(body, h('p', { class: 'err-line', text: err.message })); return; }
  if (!home.albums.length) { clear(body); photosMissing(main); return; }
  S.phAlbums = home.albums.length;
  if (home.albums.length === 1) { location.replace(`#/photos/album/${home.albums[0].id}`); return; }
  clear(body, h('div', { class: 'phalbums' }, home.albums.map((a) => phAlbumCard(`#/photos/album/${a.id}`, a.cover, a.name, a.count))));
}

async function renderPhotoAlbum(id, q) {
  const main = loadingPage('/photos');
  const path = q.get('path') || '';
  let al;
  try { al = await api(`/photos/album/${id}?${new URLSearchParams({ path })}`); } catch (err) { failedPage(main, err, '#/photos/albums', 'Back to albums'); return; }
  document.title = `${al.name} · Photos · SignalBox`;
  const href = (p) => `#/photos/album/${id}${p ? `?${new URLSearchParams({ path: p })}` : ''}`;
  // With one photo folder, the Albums page is this folder, so the trail starts here
  const trail = [S.phAlbums === 1 ? null : { name: 'Albums', href: '#/photos/albums' }, ...al.crumbs.slice(0, -1).map((c) => ({ name: c.name, href: href(c.path) }))].filter(Boolean);
  const crumbs = trail.length ? h('nav', { class: 'crumbs', 'aria-label': 'Folders' }, trail.map((c, k) => [k ? h('span', { 'aria-hidden': 'true', text: ' / ' }) : null, h('a', { href: c.href, text: c.name })])) : null;
  const open = (i, slideshow = false) => photoViewer(al.items, i, { slideshow });
  const pics = al.items.filter((x) => !x.v).length;
  clear(main,
    h('div', { class: 'phhead' }, photoTabs('/photos/albums')),
    crumbs,
    h('div', { class: 'title-row' }, h('h1', { text: al.name }),
      h('span', { class: 'lbl', text: [al.dirs.length ? plural(al.dirs.length, 'album') : '', plural(al.count, 'item')].filter(Boolean).join(' · ') })),
    al.items.length ? h('div', { class: 'btns', style: 'margin:-8px 0 20px' },
      h('button', { class: 'btn primary', type: 'button', text: '▶ Slideshow', disabled: !pics, onclick: () => open(Math.max(0, al.items.findIndex((x) => !x.v)), true) })) : null,
    al.dirs.length ? h('div', { class: 'phalbums', style: al.items.length ? 'margin-bottom:28px' : null }, al.dirs.map((d) => phAlbumCard(href(d.path), d.cover, d.name, d.count))) : null,
    al.items.length ? h('div', { class: 'phgrid' }, al.items.map((x, i) => phTile(x, i, open))) : null,
    !al.items.length && !al.dirs.length ? h('p', { class: 'muted', text: 'Nothing in here.' }) : null);
}

/**
 * The full-screen viewer: arrows (or swipes) move through `items`, Esc closes, Space starts or
 * stops the slideshow, I shows the details. `more()` loads the next page when we reach the end.
 */
const PH_FOLDERS = {
  thumb: (id, size) => PH_THUMB(id, size), video: (x) => `/api/photos/file/${x.id}`, file: (x) => `/api/photos/file/${x.id}?dl=1`,
  info: async (x) => {
    const d = await api(`/photos/info/${x.id}`);
    const row = (k, v) => (v ? h('div', { class: 'phrow' }, h('span', { class: 'lbl', text: k }), h('span', { text: v })) : null);
    return [row(d.dated ? 'Taken' : 'File date', new Date(d.t).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })),
      row('Camera', d.cam), row('Length', d.dur ? phDur(d.dur) : ''), row('File', d.name), row('Size', fmtBytes(d.size)),
      row('Album', [d.album, d.dir].filter(Boolean).join(' / '))];
  },
};
function photoViewer(items, start, { slideshow = false, more = null, src = PH_FOLDERS, closed: onClosed = null, stale = () => {} } = {}) {
  document.querySelector('.phview')?.remove();
  let i = start;
  let playing = false;
  let timer = 0;
  let infoOn = false;
  const stage = h('div', { class: 'phstage' });
  const title = h('b');
  const when = h('span', { class: 'lbl' });
  const info = h('aside', { class: 'phinfo', hidden: true, 'aria-label': 'Details' });
  const btn = (label, ico, fn, extra = {}) => h('button', { class: 'vbtn', type: 'button', 'aria-label': label, title: label, onclick: fn, ...extra }, typeof ico === 'string' && ICON[ico] ? icon(ico) : h('span', { text: ico }));
  const playBtn = btn('Slideshow', '▶', () => toggle());
  const dl = h('a', { class: 'vbtn', 'aria-label': 'Download the original', title: 'Download the original', download: '' }, icon('down'));
  const prev = h('button', { class: 'phnav prev', type: 'button', 'aria-label': 'Previous', onclick: () => go(-1) }, icon('back'));
  const next = h('button', { class: 'phnav next', type: 'button', 'aria-label': 'Next', onclick: () => go(1) }, h('span', { class: 'flip' }, icon('back')));
  const acts = h('div', { class: 'phacts' }); // what can be done with this one (Immich)
  const ctl = {
    refresh: () => paintBits(),
    stale,
    // This one is gone from the list: the next one takes its place
    remove: (x) => { const k = items.indexOf(x); if (k >= 0) items.splice(k, 1); if (!items.length) return close(); if (k >= 0 && k < i) i--; i = Math.min(i, items.length - 1); return show(); },
  };
  const view = h('div', { class: `phview${src.kind ? ` ${src.kind}` : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo viewer', tabindex: '-1' },
    h('div', { class: 'phbar' }, h('div', { class: 'phtitle' }, title, when), acts, h('div', { class: 'phtools' }, playBtn, btn('Details', 'i', () => toggleInfo()), dl, btn('Close', 'close', () => close()))),
    stage, prev, next, info);
  document.body.append(view);
  document.body.classList.add('noscroll');
  history.pushState({ phv: true }, '', location.href);

  const preload = (x) => { if (x && !x.v) { const im = new Image(); im.src = src.thumb(x.id, 'l'); } };
  function paintBits() {
    const x = items[i];
    if (!x) return;
    const when2 = new Date(x.t).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short', ...(src.wall ? utc : {}) });
    title.textContent = x.name || when2;
    when.textContent = x.name ? when2 : '';
    if (src.tools) clear(acts, src.tools(x, ctl));
    if (infoOn) paintInfo();
  }
  function show() {
    const x = items[i];
    clearTimeout(timer);
    paintBits();
    dl.href = src.file(x);
    prev.hidden = i <= 0;
    next.hidden = i >= items.length - 1 && !more;
    let el;
    if (x.v) {
      el = h('video', { src: src.video(x), controls: true, playsinline: true, autoplay: true, poster: src.thumb(x.id, 'l') });
      el.addEventListener('ended', () => { if (playing) go(1); });
      el.addEventListener('error', () => el.replaceWith(h('div', { class: 'phcant' }, h('p', { text: 'This browser can\'t play this video.' }), h('a', { class: 'btn', href: src.file(x), text: 'Download it' }))), { once: true });
    } else {
      el = h('img', { src: src.thumb(x.id, 'l'), alt: x.name || title.textContent, decoding: 'async' });
      el.addEventListener('error', () => el.replaceWith(h('div', { class: 'phcant' }, h('p', { text: 'SignalBox couldn\'t make a preview of this one.' }), h('a', { class: 'btn', href: src.file(x), text: 'Download the original' }))), { once: true });
      if (playing) timer = setTimeout(() => go(1), 5000);
    }
    clear(stage, el);
    preload(items[i + 1]);
    preload(items[i - 1]);
    if (i >= items.length - 3 && more) Promise.resolve(more()).then(() => { next.hidden = i >= items.length - 1 && !more; });
  }
  async function go(d) {
    let j = i + d;
    if (j >= items.length && more) { await more(); }
    if (j < 0 || j >= items.length) { if (playing && d > 0) { j = 0; } else return; }
    i = j;
    show();
  }
  function toggle(on = !playing) {
    playing = on;
    clear(playBtn, h('span', { text: playing ? '❚❚' : '▶' }));
    playBtn.setAttribute('aria-label', playing ? 'Stop the slideshow' : 'Slideshow');
    view.classList.toggle('playing', playing);
    show();
  }
  async function paintInfo() {
    const x = items[i];
    clear(info, h('p', { class: 'muted', text: 'Loading…' }));
    let d;
    try { d = await src.info(x, ctl); } catch (err) { if (items[i] === x) clear(info, h('p', { class: 'err-line', text: err.message })); return; }
    if (items[i] !== x) return;
    clear(info, h('h3', { text: 'Details' }), d);
  }
  function toggleInfo() { infoOn = !infoOn; info.hidden = !infoOn; if (infoOn) paintInfo(); }
  const key = (e) => {
    // A question on top of the picture, or a text being typed, gets the keys first
    if (document.querySelector('dialog[open]')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '')) { if (e.key === 'Escape') { e.preventDefault(); view.focus(); } return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); } else if (e.key === 'Escape') close();
    else if (e.key === ' ' && !(items[i] && items[i].v)) { e.preventDefault(); toggle(); } else if (e.key === 'i' || e.key === 'I') toggleInfo();
  };
  let sx = null;
  let sy = 0;
  stage.addEventListener('touchstart', (e) => { if (e.touches.length === 1) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
    else if (dy > 90) close();
  });
  let closed = false;
  function teardown(leaving = false) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', key);
    window.removeEventListener('popstate', onPop);
    view.remove();
    document.body.classList.remove('noscroll');
    if (!leaving) onClosed?.();
  }
  function close() { if (history.state && history.state.phv) history.back(); else teardown(); }
  const onPop = () => teardown();
  document.addEventListener('keydown', key);
  window.addEventListener('popstate', onPop);
  onLeave(() => teardown(true));
  view.focus();
  if (slideshow) toggle(true); else show();
}

/* ================= Immich: the library, and looking after it ================= */
// Only for the admin who connected Immich (S.immich): it's that person's own library.

const IM_ID = '[0-9a-f-]{36}';
const imThumb = (id, size = 's') => `/api/immich/thumb/${id}${size === 'l' ? '?size=l' : ''}`;
const imSay = (n, v) => `${n.toLocaleString()} ${v ? 'video' : 'photo'}${n === 1 ? '' : 's'}`;
const utc = { timeZone: 'UTC' }; // Immich times are the clock where the photo was taken
const imTitle = (x) => new Date(x.t).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short', ...utc });
const post = (path, body = {}) => api(path, { method: 'POST', body });
/** Long lists of photos go to the server 300 at a time */
async function imEach(ids, fn) {
  let last;
  for (let i = 0; i < ids.length; i += 300) last = await fn(ids.slice(i, i + 300), last);
  return last;
}

function imTabs(active) {
  const tabs = [['/immich', 'Timeline'], ['/immich/favorites', 'Favorites'], ['/immich/albums', 'Albums'], ['/immich/people', 'People'], ['/immich/archive', 'Archive'], ['/immich/trash', 'Trash']];
  if (S.photos) tabs.push(['/photos', 'Folders']);
  return h('nav', { class: 'seg imtabs', 'aria-label': 'Photos' }, tabs.map(([href, t]) => h('a', { href: `#${href}`, 'aria-current': active === href ? 'page' : null, text: t })));
}

/** A small sheet with a question. Resolves with what `value` gives, or null when it's closed. */
function imAsk({ title, label = '// Photos', body, yes, no = 'Cancel', danger = false, value = () => true }) {
  return new Promise((resolve) => {
    let out = null;
    const go = yes ? h('button', { class: `btn ${danger ? 'danger sure' : 'primary'}`, type: 'submit', text: yes }) : null;
    const dlg = h('dialog', { class: 'sheet del', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('div', { class: 'grow' }, h('p', { class: 'lbl', text: label }), h('h2', { text: title })),
        h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: () => dlg.close() })),
      h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); const v = value(); if (v == null || v === '') return; out = v; dlg.close(); } },
        body((v) => { out = v; dlg.close(); }), h('div', { class: 'btns' }, go, h('button', { class: 'btn ghost', type: 'button', text: no, onclick: () => dlg.close() }))));
    dlg.addEventListener('close', () => { takeAway(dlg); resolve(out); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
    dlg.showModal();
    onLeave(() => { if (dlg.open) dlg.close(); });
  });
}
const imSure = (title, text, yes, label) => imAsk({ title, label, yes, danger: true, body: () => h('p', { class: 'muted', text }) });
function imText(title, label, value = '', yes = 'Save', head = undefined) {
  const input = h('input', { class: 'input', value, maxlength: 100, 'aria-label': label, placeholder: label, autocomplete: 'off' });
  return imAsk({ title, label: head, yes, body: () => input, value: () => input.value.trim() });
}

/** Pick one of your albums, or make a new one, and put these photos in it */
async function imAddToAlbum(ids) {
  let list;
  try { list = (await api('/immich/albums')).albums.filter((a) => a.canAdd); } catch (err) { toast('Couldn\'t get your albums', err.message, 'err'); return false; }
  const name = h('input', { class: 'input', maxlength: 100, placeholder: 'Name for a new album', 'aria-label': 'Name for a new album', autocomplete: 'off' });
  const pick = await imAsk({
    title: `Add ${ids.length === 1 ? 'it' : `${ids.length.toLocaleString()} items`} to an album`, yes: 'Make a new album', value: () => (name.value.trim() ? { name: name.value.trim() } : null),
    body: (choose) => [name, list.length ? h('div', { class: 'impick' }, list.map((a) => h('button', { type: 'button', onclick: () => choose(a) },
      h('span', { class: 'pic' }, a.cover ? h('img', { src: imThumb(a.cover), alt: '', loading: 'lazy' }) : null), h('b', { class: 'grow ellipsis', text: a.name }), h('span', { class: 'meta', text: a.count.toLocaleString() })))) : null],
  });
  if (!pick) return false;
  try {
    let id = pick.id;
    let count = 0;
    let already = 0;
    if (!id) id = (await post('/immich/albums', { name: pick.name })).id;
    await imEach(ids, async (part) => { const r = await post(`/immich/album/${id}/add`, { ids: part }); count += r.count; already += r.already; });
    toast(count ? `Added ${count.toLocaleString()} to ${pick.name}` : `Already in ${pick.name}`, count && already ? `${already.toLocaleString()} ${already === 1 ? 'was' : 'were'} there already` : '');
    return true;
  } catch (err) { toast('Couldn\'t add to that album', err.message, 'err'); return false; }
}

async function imDownload(ids) {
  try {
    const url = ids.length === 1 ? `/api/immich/file/${ids[0]}` : (await imEach(ids, (part, last) => post('/immich/zip', { ids: part, ...(last ? { token: last.token } : {}) }))).url;
    const a = h('a', { href: url, download: '' });
    document.body.append(a);
    a.click();
    a.remove();
    if (ids.length > 1) toast(`Downloading ${ids.length.toLocaleString()} items`, 'They come as one zip file');
  } catch (err) { toast('Couldn\'t download those', err.message, 'err'); }
}

const IM_DONE = { favorite: 'Added to favorites', unfavorite: 'Removed from favorites', archive: 'Archived', unarchive: 'Back in the timeline', trash: 'Moved to the trash', restore: 'Restored', delete: 'Deleted for good' };
/** Does one thing to some photos. Resolves true once Immich has done it. */
async function imDo(what, items, { quiet = false } = {}) {
  const mine = items.filter((x) => x.mine !== false);
  if (!mine.length) { toast('Those belong to someone else', 'Only they can change them', 'err'); return false; }
  const n = mine.length;
  const things = n === 1 ? (mine[0].v ? 'this video' : 'this photo') : `${n.toLocaleString()} items`;
  let days = 30;
  if (what === 'trash') {
    const home = await imHome();
    days = home.trashDays;
    if (!home.trash && !(await imSure(`Delete ${things}?`, 'The trash is turned off in Immich, so this can\'t be undone.', 'Delete for good'))) return false;
  }
  if (what === 'delete' && !(await imSure(`Delete ${things} for good?`, 'This removes the original files from Immich. It can\'t be undone.', 'Delete for good'))) return false;
  let did = 0;
  try {
    await imEach(mine.map((x) => x.id), async (ids) => { await post('/immich/do', { do: what, ids, ...(what === 'delete' ? { confirm: true } : {}) }); did += ids.length; });
  } catch (err) {
    toast(did ? `Stopped after ${did.toLocaleString()} of ${n.toLocaleString()}` : 'That didn\'t work', err.message, 'err');
    if (did) route();
    return false;
  }
  for (const x of mine) { if (/favorite$/.test(what)) x.fav = what === 'favorite'; if (/archive$/.test(what)) x.arch = what === 'archive'; }
  if (!quiet) toast(n === 1 ? IM_DONE[what] : `${IM_DONE[what]}: ${n.toLocaleString()} items`, [what === 'trash' && days ? `It stays there for ${days} days` : '', mine.length < items.length ? `${items.length - mine.length} belong to someone else and were left alone` : ''].filter(Boolean).join('. '));
  return true;
}
let imHomeAt = 0;
let imHomeP = null;
function imHome(fresh = false) {
  if (!imHomeP || fresh || Date.now() - imHomeAt > 60000) { imHomeAt = Date.now(); imHomeP = api('/immich/home').catch((err) => { imHomeP = null; throw err; }); }
  return imHomeP;
}

/** What the full-screen viewer needs to know to show and change Immich photos */
function imViewer(items, start, { gone = () => {}, changed = () => {}, view = '', ...opts } = {}) {
  const src = {
    kind: 'im', wall: true, thumb: imThumb, video: (x) => `/api/immich/video/${x.id}`, file: (x) => `/api/immich/file/${x.id}`,
    tools: (x, ctl) => {
      const b = (label, ico, fn, on = false) => h('button', { class: `vbtn${on ? ' on' : ''}`, type: 'button', 'aria-label': label, title: label, onclick: fn }, icon(ico));
      const act = (what, leaves) => async () => { if (!(await imDo(what, [x], { quiet: /favorite$/.test(what) }))) return; if (leaves) { gone([x.id]); ctl.remove(x); } else { changed(x); ctl.refresh(); } };
      if (view === 'trash') return [b('Restore', 'restart', act('restore', true)), b('Delete for good', 'trash', act('delete', true))];
      return [
        x.mine === false ? null : b(x.fav ? 'Remove from favorites' : 'Add to favorites', x.fav ? 'heart' : 'heartline', act(x.fav ? 'unfavorite' : 'favorite', x.fav && view === 'favorites'), x.fav),
        b('Add to an album', 'albumadd', () => imAddToAlbum([x.id])),
        x.mine === false ? null : b(x.arch ? 'Move out of the archive' : 'Archive', x.arch ? 'unarchive' : 'archive', act(x.arch ? 'unarchive' : 'archive', x.arch ? view === 'archive' : !['album', 'favorites', 'person'].includes(view)), x.arch),
        x.mine === false ? null : b('Delete', 'trash', act('trash', true)),
      ];
    },
    info: async (x, ctl) => {
      const d = await api(`/immich/asset/${x.id}`);
      const row = (k, v) => (v ? h('div', { class: 'phrow' }, h('span', { class: 'lbl', text: k }), h('span', null, v)) : null);
      const links = (list, href) => (list.length ? list.map((p, i) => [i ? ', ' : null, h('a', { href: `${href}${p.id}`, text: p.name })]) : null);
      const out = h('div');
      const desc = h('textarea', { class: 'input', rows: 2, maxlength: 2000, placeholder: 'Add a description', 'aria-label': 'Description', disabled: d.mine === false });
      desc.value = d.description;
      const taken = h('input', { class: 'input', type: 'datetime-local', 'aria-label': 'Date taken', value: new Date(d.t).toISOString().slice(0, 16), disabled: d.mine === false });
      const was = taken.value;
      const save = h('button', { class: 'btn small primary', type: 'submit', text: 'Save', hidden: true });
      const dirty = () => { save.hidden = desc.value.trim() === d.description && (taken.value === was || !taken.value); };
      desc.addEventListener('input', dirty);
      taken.addEventListener('input', dirty);
      const form = h('form', { class: 'stack', onsubmit: async (e) => {
        e.preventDefault();
        busy(save, true, 'Saving…');
        try {
          const moved = taken.value && taken.value !== was;
          await post(`/immich/asset/${x.id}`, { ...(desc.value.trim() !== d.description ? { description: desc.value } : {}), ...(moved ? { taken: taken.value } : {}) });
          if (moved) { x.t = Date.parse(`${taken.value}Z`); ctl.stale(); }
          toast('Saved');
          ctl.refresh();
        } catch (err) { msg(out, err.message); busy(save, false, 'Save'); }
      } }, desc, h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Taken' }), taken), out, save);
      return [form,
        row('People', links(d.people, '#/immich/person/')), row('Albums', links(d.albums, '#/immich/album/')), row('Place', d.place),
        row('Camera', d.cam), row('Lens', d.lens), row('Shot', d.shot), row('Length', d.dur ? phDur(d.dur) : ''),
        row('File', d.name), row('Size', [d.size ? fmtBytes(d.size) : '', d.w && d.h ? `${d.w} × ${d.h}` : ''].filter(Boolean).join(' · '))];
    },
  };
  photoViewer(items, start, { ...opts, src });
}

/**
 * A grid of Immich photos that can be picked and changed. `load(offset)` adds the next lot with
 * put(items); months get their own heading unless `flat`. `tools` is where the Select button goes.
 */
function imGrid({ view, flat = false, album = null, tools, next, empty, onCount = () => {} }) {
  const items = [];
  const cells = new Map(); // id → the tile
  const picked = new Set();
  let picking = false;
  let last = -1;
  let grid = null;
  let lastKey = '';
  let stale = false;
  const list = h('div', { class: 'imlist' });
  const more = h('div', { class: 'phmore' });
  const el = h('div', null, list, more);
  const bar = h('div', { class: 'imbar', role: 'toolbar', 'aria-label': 'Selected photos', hidden: true });
  const pickBtn = h('button', { class: 'btn', type: 'button', text: 'Select', onclick: () => setPicking(!picking) });
  tools.append(pickBtn);
  document.body.append(bar);
  onLeave(() => { bar.remove(); document.body.classList.remove('impicking'); });

  const chosen = () => items.filter((x) => picked.has(x.id));
  function setPicking(on) {
    picking = on;
    if (!on) { picked.clear(); last = -1; for (const c of cells.values()) mark(c, false); }
    list.classList.toggle('picking', on);
    document.body.classList.toggle('impicking', on);
    pickBtn.textContent = on ? 'Done' : 'Select';
    paintBar();
  }
  function mark(cell, on) { cell.classList.toggle('picked', on); cell.querySelector('.phck').setAttribute('aria-pressed', String(on)); }
  function pick(x, on, range) {
    if (!picking) setPicking(true);
    const i = items.indexOf(x);
    const from = range && last >= 0 ? Math.min(last, i) : i;
    const to = range && last >= 0 ? Math.max(last, i) : i;
    for (let k = from; k <= to; k++) { if (on) picked.add(items[k].id); else picked.delete(items[k].id); mark(cells.get(items[k].id), on); }
    last = i;
    paintBar();
  }
  function paintBar() {
    bar.hidden = !picking;
    if (!picking) return;
    const sel = chosen();
    const some = sel.length > 0;
    const run = (what, leaves) => async () => { const s = chosen(); if (!(await imDo(what, s))) return; const ids = s.filter((x) => x.mine !== false).map((x) => x.id); if (leaves) remove(ids); else for (const id of ids) paint(id); setPicking(false); };
    const b = (label, ico, fn, cls = '') => h('button', { class: `btn small ${cls}`, type: 'button', disabled: !some, 'aria-label': label, title: label, onclick: fn }, icon(ico), h('span', { text: label }));
    const allFav = some && sel.every((x) => x.fav);
    const acts = view === 'trash' ? [b('Restore', 'restart', run('restore', true)), b('Delete for good', 'trash', run('delete', true), 'danger')] : [
      b(allFav ? 'Unfavorite' : 'Favorite', allFav ? 'heart' : 'heartline', run(allFav ? 'unfavorite' : 'favorite', allFav && view === 'favorites')),
      b('Add to album', 'albumadd', async () => { if (await imAddToAlbum(chosen().map((x) => x.id))) setPicking(false); }),
      album && album.mine ? b('Take out of album', 'close', async () => {
        const ids = chosen().map((x) => x.id);
        try { await imEach(ids, (part) => post(`/immich/album/${album.id}/remove`, { ids: part })); } catch (err) { toast('That didn\'t work', err.message, 'err'); return; }
        toast(`Taken out of ${album.name}`, 'Still in your library');
        remove(ids);
        setPicking(false);
      }) : null,
      album && album.mine && sel.length === 1 ? b('Use as cover', 'photo', async () => { try { await post(`/immich/album/${album.id}`, { cover: chosen()[0].id }); toast('That\'s the album cover now'); setPicking(false); } catch (err) { toast('That didn\'t work', err.message, 'err'); } }) : null,
      view === 'archive' ? b('Unarchive', 'unarchive', run('unarchive', true)) : b('Archive', 'archive', run('archive', !['album', 'favorites', 'person'].includes(view))),
      b('Download', 'down', () => imDownload(chosen().map((x) => x.id))),
      b('Delete', 'trash', run('trash', true), 'danger'),
    ];
    clear(bar, h('b', { class: 'n', 'aria-live': 'polite', text: some ? `${sel.length.toLocaleString()} selected` : 'Tap photos to pick them' }), h('div', { class: 'acts' }, acts), h('button', { class: 'btn small ghost', type: 'button', text: 'Done', onclick: () => setPicking(false) }));
  }

  const open = (x) => imViewer(items, items.indexOf(x), { view, gone: remove, changed: (y) => paint(y.id), closed: () => { if (stale) { stale = false; route(); } }, stale: () => { stale = true; }, more: () => (next && !done ? load() : null) });
  function tile(x) {
    const what = `${x.v ? 'Video' : 'Photo'}, ${imTitle(x)}`;
    const img = h('img', { src: imThumb(x.id), alt: '', loading: 'lazy', decoding: 'async' });
    let tries = 0;
    // Just uploaded: Immich needs a moment to make the small picture
    img.addEventListener('error', () => { tries++; if (tries < 4) setTimeout(() => { img.src = `${imThumb(x.id)}?try=${tries}`; }, tries * 2500); else img.replaceWith(h('span', { class: 'phbroken', text: x.v ? 'VIDEO' : 'PHOTO' })); });
    const cell = h('div', { class: 'phw' },
      h('button', { class: `ph${x.v ? ' vid' : ''}`, type: 'button', 'aria-label': what, onclick: (e) => { if (picking) pick(x, !picked.has(x.id), e.shiftKey); else open(x); } },
        img, h('span', { class: 'phfav', hidden: !x.fav }, icon('heart')), x.v ? h('span', { class: 'phdur', text: x.dur ? `▶ ${phDur(x.dur)}` : '▶' }) : null),
      h('button', { class: 'phck', type: 'button', 'aria-label': `Select ${what}`, 'aria-pressed': 'false', onclick: (e) => pick(x, !picked.has(x.id), e.shiftKey) }, icon('check')));
    cells.set(x.id, cell);
    return cell;
  }
  function paint(id) { const x = items.find((y) => y.id === id); const c = cells.get(id); if (x && c) c.querySelector('.phfav').hidden = !x.fav; }
  function remove(ids) {
    for (const id of ids) {
      const i = items.findIndex((x) => x.id === id);
      if (i >= 0) items.splice(i, 1);
      const c = cells.get(id);
      if (!c) continue;
      const g = c.parentElement;
      c.remove();
      cells.delete(id);
      picked.delete(id);
      if (g && !g.children.length && !flat) { if (g === grid) { grid = null; lastKey = ''; } g.previousElementSibling?.remove(); g.remove(); }
    }
    last = -1;
    onCount(-ids.length);
    if (!items.length && done) showEmpty();
  }
  function put(more2) {
    for (const x of more2) {
      if (cells.has(x.id)) continue;
      const k = flat ? 'all' : new Date(x.t).toISOString().slice(0, 7);
      if (k !== lastKey || !grid) {
        lastKey = k;
        grid = h('div', { class: 'phgrid' });
        const g = grid;
        add(list, flat ? null : h('h2', { class: 'phmonth' }, h('span', { text: new Date(x.t).toLocaleDateString(undefined, { month: 'long', year: 'numeric', ...utc }) }),
          h('button', { class: 'btn small ghost phall', type: 'button', text: 'Select all', onclick: () => {
            const inside = items.filter((y) => cells.get(y.id) && cells.get(y.id).parentElement === g);
            const on = !inside.every((y) => picked.has(y.id));
            for (const y of inside) { if (on) picked.add(y.id); else picked.delete(y.id); mark(cells.get(y.id), on); }
            last = -1;
            paintBar();
          } })), grid);
      }
      items.push(x);
      grid.append(tile(x));
    }
  }
  function showEmpty() { clear(more, h('p', { class: 'muted', text: empty })); pickBtn.hidden = true; if (picking) setPicking(false); }

  let done = false;
  let loading = null;
  /** The next lot; asks again until something came (a month can turn out empty) */
  function load() {
    if (loading || done) return loading || Promise.resolve();
    loading = (async () => {
      try {
        for (let had = items.length; !done && items.length === had;) { const r = await next(); put(r.items); done = r.done; }
        clear(more);
        if (!items.length) showEmpty();
      } catch (err) { done = true; clear(more, h('p', { class: 'err-line', text: err.message })); }
      loading = null;
    })();
    return loading;
  }
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) fill(); }, { rootMargin: '1200px' });
  // Short months may not reach the bottom of the screen: keep going until they do
  async function fill() { let guard = 0; do { await load(); } while (!done && ++guard < 40 && el.isConnected && more.getBoundingClientRect().top < window.innerHeight + 1200); }
  onLeave(() => { io.disconnect(); done = true; });
  return { el, items, start: async () => { await fill(); io.observe(more); }, busy: () => picking };
}

/** Reads a view month by month, newest first */
async function imMonths(query, from = '') {
  const { months } = await api(`/immich/buckets?${query}`);
  let i = from ? Math.max(0, months.findIndex((m) => m.m === from)) : 0;
  return {
    months, total: months.reduce((a, m) => a + m.n, 0),
    next: async () => {
      if (i >= months.length) return { items: [], done: true };
      const r = await api(`/immich/bucket?${query}&b=${encodeURIComponent(months[i].b)}`);
      i++;
      return { items: r.items, done: i >= months.length };
    },
  };
}

function imSearchBox(q = '', by = 'smart') {
  const input = h('input', { class: 'input', type: 'search', value: q, placeholder: 'Search: dog in the snow', 'aria-label': 'Search your photos', enterkeyhint: 'search', autocomplete: 'off' });
  const how = h('select', { class: 'input', 'aria-label': 'Search by' }, [['smart', 'What\'s in it'], ['name', 'File name'], ['description', 'Description']].map(([v, t]) => h('option', { value: v, text: t, selected: v === by })));
  const form = h('form', { class: 'imsearch', role: 'search', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) location.hash = `#/immich/search?${new URLSearchParams({ q: input.value.trim(), by: how.value })}`; } }, input, how);
  how.addEventListener('change', () => { if (input.value.trim()) form.requestSubmit(); });
  return form;
}

/** The page around every Immich view. Returns the places to fill. */
function imPage(active, title, { album = null, search = null } = {}) {
  document.title = `${title} · Photos · SignalBox`;
  const count = h('span', { class: 'lbl' });
  const tools = h('div', { class: 'btns imtools' });
  const body = h('div', null, h('p', { class: 'muted' }, rolling(), ' Loading…'));
  const head = h('h1', { text: title });
  const pickFiles = h('input', { type: 'file', multiple: true, accept: 'image/*,video/*,.heic,.heif,.dng,.raw,.mkv', hidden: true, 'aria-label': 'Photos and videos to upload' });
  pickFiles.addEventListener('change', () => { imUpload([...pickFiles.files], album); pickFiles.value = ''; });
  if (active !== '/immich/trash') tools.append(pickFiles, h('button', { class: 'btn primary', type: 'button', onclick: () => pickFiles.click() }, icon('upload'), 'Upload'));
  const main = shell('/immich', h('div', { class: 'title-row' }, h('div', null, head, count), tools), h('div', { class: 'phhead' }, imTabs(active), search || imSearchBox()), body);
  // Dropping files anywhere on the page uploads them
  if (active !== '/immich/trash') {
    const files = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const over = (e) => { if (files(e)) { e.preventDefault(); document.body.classList.add('imdrop'); } };
    const off = (e) => { if (!e.relatedTarget) document.body.classList.remove('imdrop'); };
    const drop = (e) => { if (!files(e)) return; e.preventDefault(); document.body.classList.remove('imdrop'); imUpload([...e.dataTransfer.files], album); };
    document.addEventListener('dragover', over);
    document.addEventListener('dragleave', off);
    document.addEventListener('drop', drop);
    onLeave(() => { document.removeEventListener('dragover', over); document.removeEventListener('dragleave', off); document.removeEventListener('drop', drop); document.body.classList.remove('imdrop'); });
  }
  return { main, body, count, tools, head, fail: (err) => clear(body, h('p', { class: 'err-line', text: err.message })) };
}

const IM_VIEWS = {
  timeline: ['/immich', 'Photos', 'No photos or videos yet. Upload some, or set up the Immich app on your phone.'],
  favorites: ['/immich/favorites', 'Favorites', 'No favorites yet. Press the heart on a photo you like.'],
  archive: ['/immich/archive', 'Archive', 'Nothing archived. Archived photos leave the timeline but stay in their albums.'],
  trash: ['/immich/trash', 'Trash', 'The trash is empty.'],
};
async function renderImmich(view, q) {
  const [active, title, empty] = IM_VIEWS[view];
  const pg = imPage(active, title);
  let data;
  let home;
  try { [data, home] = await Promise.all([imMonths(`view=${view}`, q.get('month') || ''), imHome()]); } catch (err) { pg.fail(err); return; }
  if (!pg.body.isConnected) return;
  let total = data.total;
  const paintCount = () => { pg.count.textContent = view === 'timeline' && home.photos != null && total === home.photos + home.videos ? [imSay(home.photos), home.videos ? imSay(home.videos, true) : ''].filter(Boolean).join(' · ') : total ? plural(total, 'item').replace(/^\d+/, total.toLocaleString()) : ''; };
  paintCount();
  if (data.months.length > 1 && view === 'timeline') {
    const years = new Map();
    for (const m of data.months) { const y = m.m.slice(0, 4); if (!years.has(y)) years.set(y, []); years.get(y).push(m); }
    const jump = h('select', { class: 'input', 'aria-label': 'Jump to a month' }, h('option', { value: '', text: 'Jump to…' }),
      [...years].map(([y, ms]) => h('optgroup', { label: y }, ms.map((m) => h('option', { value: m.m, text: `${new Date(`${m.m}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long' })} · ${m.n.toLocaleString()}`, selected: m.m === q.get('month') })))));
    jump.addEventListener('change', () => { location.hash = jump.value ? `#/immich?month=${jump.value}` : '#/immich'; });
    pg.tools.prepend(jump);
  }
  if (view === 'trash' && total) {
    add(pg.tools, h('button', { class: 'btn', type: 'button', text: 'Restore all', onclick: async () => { try { const r = await post('/immich/trash/restore'); toast(`Restored ${r.count.toLocaleString()} items`); route(); } catch (err) { toast('That didn\'t work', err.message, 'err'); } } }),
      h('button', { class: 'btn danger', type: 'button', text: 'Empty trash', onclick: async () => {
        if (!(await imSure('Empty the trash?', `This deletes all ${total.toLocaleString()} items in it for good, with their original files.`, 'Delete for good'))) return;
        try { const r = await post('/immich/trash/empty', { confirm: true }); toast(`Deleted ${r.count.toLocaleString()} items`); route(); } catch (err) { toast('That didn\'t work', err.message, 'err'); }
      } }));
  }
  const grid = imGrid({ view, tools: pg.tools, next: data.next, empty, onCount: (d) => { total += d; home = { ...home, photos: null }; paintCount(); } });
  clear(pg.body, view === 'trash' && total ? h('p', { class: 'muted', style: 'margin:0 0 16px', text: home.trash ? `Immich deletes these for good ${home.trashDays} days after they were put here.` : 'The trash is turned off in Immich, so these will be deleted soon.' }) : null, grid.el);
  await grid.start();
}

async function renderImSearch(q) {
  const query = q.get('q') || '';
  const by = q.get('by') || 'smart';
  const pg = imPage('', query ? `“${query}”` : 'Search', { search: imSearchBox(query, by) });
  let page = 1;
  const grid = imGrid({
    view: 'search', flat: true, tools: pg.tools, empty: by === 'smart' ? 'Nothing found. If you just uploaded, Immich may still be looking through your photos.' : 'Nothing found.',
    next: async () => { const r = await api(`/immich/search?${new URLSearchParams({ q: query, by, page: String(page) })}`); page = r.next || page; return { items: r.items, done: !r.next }; },
  });
  clear(pg.body, by === 'smart' ? h('p', { class: 'muted', style: 'margin:0 0 16px', text: 'Best matches first.' }) : null, grid.el);
  await grid.start();
}

async function renderImAlbums() {
  const pg = imPage('/immich/albums', 'Albums');
  pg.tools.prepend(h('button', { class: 'btn', type: 'button', onclick: async () => {
    const name = await imText('New album', 'Album name', '', 'Make album');
    if (!name) return;
    try { location.hash = `#/immich/album/${(await post('/immich/albums', { name })).id}`; } catch (err) { toast('Couldn\'t make that album', err.message, 'err'); }
  } }, icon('plus'), 'New album'));
  let d;
  try { d = await api('/immich/albums'); } catch (err) { pg.fail(err); return; }
  pg.count.textContent = d.albums.length ? plural(d.albums.length, 'album') : '';
  clear(pg.body, d.albums.length ? h('div', { class: 'phalbums' }, d.albums.map((a) => h('a', { class: 'phalb', href: `#/immich/album/${a.id}` },
    h('div', { class: 'phcover' }, a.cover ? h('img', { src: imThumb(a.cover, 'l'), alt: '', loading: 'lazy' }) : h('span', { class: 'phbroken', text: a.name.slice(0, 1).toUpperCase() })),
    h('b', { text: a.name }), h('span', { class: 'lbl', text: `${plural(a.count, 'item')}${a.mine ? '' : ' · shared'}` })))) : h('p', { class: 'muted', text: 'No albums yet. Make one here, or pick some photos and add them to a new one.' }));
}

async function renderImAlbum(id) {
  let al;
  const wait = loadingPage('/immich');
  let data;
  try { al = await api(`/immich/album/${id}`); data = await imMonths(`view=album&id=${id}&order=${al.order}`); } catch (err) { failedPage(wait, err, '#/immich/albums', 'Back to albums'); return; }
  if (!wait.isConnected) return;
  const pg = imPage('/immich/albums', al.name, { album: al.canAdd ? al : null });
  let total = data.total;
  const paintCount = () => { pg.count.textContent = [plural(total, 'item'), al.shared ? 'shared' : ''].filter(Boolean).join(' · '); };
  paintCount();
  const grid = imGrid({ view: 'album', album: al, tools: pg.tools, next: data.next, empty: 'This album is empty. Upload into it, or add photos from the timeline.', onCount: (d) => { total += d; paintCount(); } });
  if (al.mine) {
    add(pg.tools, h('button', { class: 'btn', type: 'button', text: 'Edit', onclick: async () => {
      const name = h('input', { class: 'input', value: al.name, maxlength: 100, 'aria-label': 'Album name' });
      const about = h('textarea', { class: 'input', rows: 3, maxlength: 1000, 'aria-label': 'Description', placeholder: 'Description' });
      about.value = al.description;
      const v = await imAsk({ title: 'Edit album', yes: 'Save', body: () => [name, about], value: () => (name.value.trim() ? { name: name.value.trim(), description: about.value } : null) });
      if (!v) return;
      try { await post(`/immich/album/${id}`, v); route(); } catch (err) { toast('Couldn\'t save that', err.message, 'err'); }
    } }), h('button', { class: 'btn danger', type: 'button', text: 'Delete album', onclick: async () => {
      if (!(await imSure(`Delete “${al.name}”?`, 'Only the album goes away. The photos in it stay in your library.', 'Delete album'))) return;
      try { await post(`/immich/album/${id}/delete`, { confirm: true }); toast(`Deleted ${al.name}`, 'The photos are still in your library'); location.hash = '#/immich/albums'; } catch (err) { toast('Couldn\'t delete that album', err.message, 'err'); }
    } }));
  }
  clear(pg.body, al.description ? h('p', { class: 'muted', style: 'margin:0 0 18px;white-space:pre-line', text: al.description }) : null, grid.el);
  await grid.start();
}

async function renderImPeople() {
  const pg = imPage('/immich/people', 'People');
  let d;
  try { d = await api('/immich/people'); } catch (err) { pg.fail(err); return; }
  pg.count.textContent = d.people.length ? `${d.people.length.toLocaleString()} found` : '';
  clear(pg.body, d.people.length ? h('div', { class: 'impeople' }, d.people.map((p) => h('a', { href: `#/immich/person/${p.id}` },
    h('span', { class: 'face' }, h('img', { src: `/api/immich/face/${p.id}`, alt: '', loading: 'lazy' })), h('b', { class: p.name ? '' : 'muted', text: p.name || 'Add a name' })))) : h('p', { class: 'muted', text: 'Nobody yet. Immich adds people here once it has looked through your photos for faces.' }));
}

async function renderImPerson(id) {
  const wait = loadingPage('/immich');
  let p;
  let data;
  try { [p, data] = await Promise.all([api(`/immich/person/${id}`), imMonths(`view=person&id=${id}`)]); } catch (err) { failedPage(wait, err, '#/immich/people', 'Back to people'); return; }
  if (!wait.isConnected) return;
  const pg = imPage('/immich/people', p.name || 'Who\'s this?');
  let total = data.total;
  const paintCount = () => { pg.count.textContent = plural(total, 'item'); };
  paintCount();
  const grid = imGrid({ view: 'person', tools: pg.tools, next: data.next, empty: 'No photos of this person.', onCount: (d) => { total += d; paintCount(); } });
  add(pg.tools, h('button', { class: 'btn', type: 'button', text: p.name ? 'Change name' : 'Add a name', onclick: async () => {
    const name = await imText(p.name ? 'Change name' : 'Who\'s this?', 'Name', p.name);
    if (!name) return;
    try { await post(`/immich/person/${id}`, { name }); route(); } catch (err) { toast('Couldn\'t save that name', err.message, 'err'); }
  } }));
  clear(pg.body, grid.el);
  await grid.start();
}

/* Uploads carry on while you look around SignalBox; a small panel shows how far they are. */
const UP = { queue: [], on: false, done: 0, dup: 0, bad: [], bytes: 0, sent: 0, el: null, stop: false, albums: new Map() };
function imUpload(files, album = null) {
  files = files.filter((f) => f.size > 0);
  if (!files.length) return;
  if (!UP.on) Object.assign(UP, { queue: [], done: 0, dup: 0, bad: [], bytes: 0, sent: 0, stop: false, albums: new Map() });
  for (const f of files) { UP.queue.push({ f, album }); UP.bytes += f.size; }
  if (!UP.on) runUploads(); else paintUp();
}
function paintUp(file = null) {
  if (!UP.el) { UP.el = h('section', { class: 'imup card', 'aria-label': 'Uploads' }); document.body.append(UP.el); }
  const total = UP.done + UP.dup + UP.bad.length + UP.queue.length;
  const at = UP.done + UP.dup + UP.bad.length;
  const pct = UP.bytes ? Math.min(100, Math.round((UP.sent / UP.bytes) * 100)) : 0;
  const close = () => { UP.el.remove(); UP.el = null; };
  const sum = [UP.done ? `${UP.done.toLocaleString()} added` : '', UP.dup ? `${UP.dup.toLocaleString()} already in Immich` : '', UP.bad.length ? `${UP.bad.length.toLocaleString()} didn't work` : ''].filter(Boolean).join(' · ');
  clear(UP.el,
    h('div', { class: 'row' }, h('b', { class: 'grow', role: 'status', text: UP.on ? `Uploading ${Math.min(at + 1, total).toLocaleString()} of ${total.toLocaleString()}` : UP.stop ? 'Upload stopped' : 'Upload finished' }),
      UP.on ? h('button', { class: 'btn small ghost', type: 'button', text: 'Stop', onclick: () => { UP.stop = true; } }) : h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Close', text: '✕', onclick: close })),
    UP.on ? [h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })), h('p', { class: 'meta ellipsis', text: file ? `${pct}% · ${file.name}` : `${pct}%` })] : h('p', { class: 'meta', text: sum || 'Nothing was uploaded' }),
    UP.bad.length ? h('ul', { class: 'bad' }, UP.bad.slice(-6).map((x) => h('li', null, h('b', { text: x.name }), ` ${x.why}`))) : null);
}
async function runUploads() {
  UP.on = true;
  const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', warn);
  while (UP.queue.length && !UP.stop) {
    const { f, album } = UP.queue[0];
    const base = UP.sent;
    paintUp(f);
    try {
      const r = await sendUpload(f, (n) => { UP.sent = base + n; paintUp(f); });
      if (r.duplicate) UP.dup++; else UP.done++;
      if (album && r.id) UP.albums.set(album.id, [...(UP.albums.get(album.id) || []), r.id]);
    } catch (err) {
      if (!UP.stop) UP.bad.push({ name: f.name, why: err.message });
      if (err.message === 'Signed out') UP.stop = true;
    }
    UP.sent = base + f.size;
    UP.queue.shift();
  }
  for (const [id, ids] of UP.albums) { try { await imEach(ids, (part) => post(`/immich/album/${id}/add`, { ids: part })); } catch (err) { UP.bad.push({ name: 'Album', why: `The files are in your library, but not in the album: ${err.message}` }); } }
  UP.on = false;
  UP.queue = [];
  window.removeEventListener('beforeunload', warn);
  paintUp();
  imHomeP = null;
  // Show the new ones, unless that would interrupt something
  if (UP.done + UP.dup && /^#\/immich(\/album\/|\?|$)/.test(location.hash) && !document.querySelector('.phview, dialog[open], .imlist.picking') && window.scrollY < 200) route();
}
/** One file, in parts; a part that doesn't get through is tried again a few times */
async function sendUpload(f, progress) {
  const u = await post('/immich/upload', { name: f.name, size: f.size, mtime: f.lastModified });
  const quit = () => { if (UP.stop) { post(`/immich/upload/${u.id}/cancel`).catch(() => {}); throw new Error('Stopped'); } };
  for (let at = 0; at < f.size; at += u.part) {
    for (let tries = 0; ; tries++) {
      quit();
      try {
        const res = await fetch(`/api/immich/upload/${u.id}?at=${at}`, { method: 'POST', credentials: 'same-origin', headers: { 'X-SignalBox': '1', 'Content-Type': 'application/octet-stream' }, body: f.slice(at, at + u.part) });
        if (res.ok) break;
        const d = await res.json().catch(() => ({}));
        throw Object.assign(new Error(d.error || `Error ${res.status}`), { final: res.status < 500 && ![400, 409].includes(res.status) });
      } catch (err) {
        if (err.final || tries >= 4) throw new Error(err instanceof TypeError ? 'The connection dropped' : err.message);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** tries));
      }
    }
    progress(Math.min(f.size, at + u.part));
  }
  quit();
  return post(`/immich/upload/${u.id}/finish`);
}

/* ================= Settings → Photos ================= */

async function settingsPhotos(body) {
  let d;
  try { d = await api('/settings/photos'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
  const out = h('div');
  const rows = h('div', { class: 'stack' });
  const rowsData = [];
  const addRow = (f = {}) => {
    const path = h('input', { class: 'input', value: f.path || '', placeholder: '/photos', spellcheck: false, autocomplete: 'off', 'aria-label': 'Folder inside SignalBox' });
    const name = h('input', { class: 'input', value: f.name || '', placeholder: 'Family photos', 'aria-label': 'Album name' });
    const who = h('select', { class: 'input', 'aria-label': 'Who sees it' }, [['everyone', 'Everyone'], ['admins', 'Only admins']].map(([v, t]) => h('option', { value: v, text: t, selected: (f.who || 'everyone') === v })));
    const entry = { path, name, who };
    const row = h('div', { class: 'phset' },
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Folder' }), path),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Name' }), name),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Who sees it' }), who),
      h('button', { class: 'btn ghost', type: 'button', text: 'Remove', onclick: () => { row.remove(); rowsData.splice(rowsData.indexOf(entry), 1); } }),
      f.path ? h('p', { class: `hint${f.ok ? '' : ' err-line'}`, text: f.ok ? `${f.count.toLocaleString()} photos and videos found` : 'SignalBox can\'t see this folder right now.' }) : null);
    rowsData.push(entry);
    rows.append(row);
  };
  d.folders.forEach(addRow);
  if (!d.folders.length) addRow();
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save' });
  const rescan = h('button', { class: 'btn', type: 'button', text: 'Look for new photos', hidden: !d.folders.length });
  const form = h('form', null,
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: 'Photo folders' })),
      h('p', { class: 'muted', text: 'Everyone gets a Photos page with your pictures and videos by date, and each folder as an album. SignalBox only reads the folders; nothing is moved or changed.' }),
      h('p', { class: 'hint', style: 'margin-top:12px', text: 'Give the SignalBox container read-only access in docker-compose.yml, under volumes, then run docker compose up -d:' }),
      h('pre', { class: 'mono', style: 'background:#0c0f14;border:1px solid var(--line);border-radius:6px;padding:12px;overflow:auto;margin:10px 0 0;color:var(--cyan2)', text: '      - /mnt/photos:/photos:ro' }),
      h('div', { style: 'margin-top:18px' }, rows),
      h('div', { class: 'btns', style: 'margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', text: '+ Add a folder', onclick: () => addRow() }))),
    h('div', { style: 'margin-top:20px' }, out, h('div', { class: 'btns', style: 'margin-top:10px' }, save, rescan)));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(save, true, 'Saving…');
    try {
      const r = await api('/settings/photos', { method: 'POST', body: { folders: rowsData.map((x) => ({ path: x.path.value.trim(), name: x.name.value.trim(), who: x.who.value })).filter((x) => x.path) } });
      S.photos = r.folders.length > 0;
      msg(out, r.folders.length ? 'Saved. SignalBox is looking through the folders now; big ones take a few minutes the first time.' : 'Saved.', 'ok');
      rescan.hidden = !r.folders.length;
    } catch (err) { msg(out, err.message); }
    busy(save, false, 'Save');
  });
  rescan.addEventListener('click', async () => {
    busy(rescan, true, 'Looking…');
    try { const r = await api('/settings/photos/rescan', { method: 'POST' }); msg(out, `Done. ${r.folders.reduce((a, f) => a + f.count, 0).toLocaleString()} photos and videos.`, 'ok'); } catch (err) { msg(out, err.message); }
    busy(rescan, false, 'Look for new photos');
  });
  clear(body, form);
}

/* ================= Settings → Video playback ================= */

async function settingsPlayback(body) {
  let d;
  try { d = await api('/settings/playback'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
  const out = h('div');
  const checkOut = h('div', { class: 'stack' });
  const inputs = [];
  const blocks = d.apps.map((a) => h('section', { class: 'card', style: 'margin-top:20px' },
    h('div', { class: 'card-head' }, h('h2', { text: a.kind === 'movie' ? 'Movies (Radarr)' : 'Shows (Sonarr)' })),
    a.error ? h('p', { class: 'err-line', text: a.error }) : null,
    a.folders.length ? h('div', { class: 'stack' }, a.folders.map((f) => {
      const inp = h('input', { class: 'input', value: f.to, placeholder: f.from.startsWith('/') ? `/media${f.from.slice(f.from.lastIndexOf('/'))}` : '/media/movies', spellcheck: false, autocomplete: 'off', 'aria-label': `Where SignalBox sees ${f.from}` });
      inputs.push([f.from, inp]);
      return h('div', { class: 'form-grid' },
        h('label', { class: 'f' }, h('span', { class: 'lbl', text: `${a.app} calls it` }), h('input', { class: 'input', value: f.from, readonly: true, tabindex: -1 })),
        h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'SignalBox finds it at' }), inp));
    })) : (!a.error ? h('p', { class: 'muted', text: `${a.app} has no root folders yet.` }) : null)));
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save and check' });
  const form = h('form', null,
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: 'Your media folders' })),
      h('p', { class: 'muted', text: 'The video player reads your movie and show files straight from disk. Give the SignalBox container read-only access to them, then say where each Radarr/Sonarr folder shows up inside SignalBox.' }),
      h('p', { class: 'hint', style: 'margin-top:12px', text: 'In docker-compose.yml, under volumes, add a line like this one (left side: the folder on your server; right side: where SignalBox sees it), then run docker compose up -d:' }),
      h('pre', { class: 'mono', style: 'background:#0c0f14;border:1px solid var(--line);border-radius:6px;padding:12px;overflow:auto;margin:10px 0 0;color:var(--cyan2)', text: '      - /mnt/media:/media:ro' }),
      h('p', { class: 'hint', style: 'margin-top:10px', text: 'If SignalBox sees the files at the same path Radarr and Sonarr use, you can leave the boxes empty.' })),
    blocks,
    h('div', { style: 'margin-top:20px' }, out, h('div', { class: 'btns', style: 'margin-top:10px' }, save)),
    checkOut);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(save, true, 'Saving…');
    try {
      await api('/settings/playback', { method: 'POST', body: { mappings: inputs.map(([from, inp]) => ({ from, to: inp.value.trim() })) } });
      msg(out, 'Saved.', 'ok');
      busy(save, true, 'Checking…');
      const r = await api('/settings/playback/check', { method: 'POST' });
      clear(checkOut, r.results.map((x) => h('div', { class: `msg ${x.ok ? 'ok' : x.ok === false ? 'err' : ''}`, style: 'margin-top:10px', text: `${x.app}: ${x.message}` })));
    } catch (err) { msg(out, err.message); }
    busy(save, false, 'Save and check');
  });
  clear(body, form, h('div', { id: 'convert-card' }), h('div', { id: 'trailers-card' }));
  settingsConvert(document.getElementById('convert-card'));
  settingsTrailers(document.getElementById('trailers-card'));
}

/** Where trailers come from: Radarr has movie trailers already. Shows need Seerr, or a free TMDB key here. */
/** What the server keeps to save work later, how big it is, and emptying it */
async function settingsCache(body, note) {
  let d;
  try { d = await api('/settings/cache'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
  const out = h('div');
  if (note) msg(out, note, 'ok');
  const done = (r, what) => { const n = r.removed.files; settingsCache(body, n ? `${what}: removed ${n} file${n === 1 ? '' : 's'} (${fmtBytes(r.removed.bytes)}).` : `${what}: nothing to remove.`); };
  const clearBtn = (id, label, what) => {
    const b = h('button', { class: 'btn ghost small', type: 'button', text: label });
    b.addEventListener('click', async () => {
      busy(b, true, 'Emptying…');
      try { done(await api('/settings/cache/clear', { method: 'POST', body: { id } }), what); } catch (err) { msg(out, err.message); busy(b, false, label); }
    });
    return b;
  };
  const rows = d.areas.map((a) => h('div', { class: 'cache-row', 'data-cache': a.id },
    // A full cache is normal (the oldest go first), so the bar stays one colour
    h('div', { class: 'meter' }, h('div', { class: 'row' }, h('span', { class: 'lbl grow', text: a.label }), h('span', { class: 'mono meta', text: `${fmtBytes(a.bytes)} of ${fmtBytes(a.cap)}` })),
      bar(a.cap ? Math.min(100, (a.bytes / a.cap) * 100) : 0, 'var(--cyan)')),
    h('div', { class: 'row', style: 'gap:12px;margin-top:4px;align-items:flex-start' },
      h('p', { class: 'hint grow', style: 'margin:0', text: `${a.files} file${a.files === 1 ? '' : 's'}. ${a.about}` }),
      a.files ? clearBtn(a.id, 'Empty', a.label) : null)));
  const days = h('select', { class: 'input', 'aria-label': 'Remove cached files not used for' }, d.choices.map((x) => h('option', { value: x, selected: x === d.days, text: x ? `${x} days` : 'Never' })));
  days.addEventListener('change', async () => {
    try { await api('/settings/cache', { method: 'POST', body: { days: Number(days.value) } }); msg(out, 'Saved.', 'ok'); } catch (err) { msg(out, err.message); }
  });
  const now = h('button', { class: 'btn primary', type: 'button', text: 'Clean up now' });
  now.addEventListener('click', async () => {
    busy(now, true, 'Cleaning up…');
    try { done(await api('/settings/cache/run', { method: 'POST' }), 'Clean-up'); } catch (err) { msg(out, err.message); busy(now, false, 'Clean up now'); }
  });
  const last = d.last ? `Last clean-up ${ago(d.last.at)}: ${d.last.files ? `removed ${d.last.files} file${d.last.files === 1 ? '' : 's'} (${fmtBytes(d.last.bytes)})` : 'nothing needed removing'}.` : 'No clean-up has run yet. The first one runs a minute after SignalBox starts.';
  clear(body,
    h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Cached files' }), h('span', { class: 'lbl', text: `${fmtBytes(d.total)} in all` })),
      d.disk ? h('p', { class: d.disk.free < 1.5 * 1024 ** 3 ? 'err-line' : 'hint', style: 'margin-bottom:8px', text: `The disk SignalBox is on has ${fmtBytes(d.disk.free)} free of ${fmtBytes(d.disk.total)}.` }) : null,
      h('p', { class: 'muted', text: 'SignalBox keeps some files so it doesn\'t have to make or download them again. Each kind has a size limit, and the oldest go first when it\'s full. Every 6 hours SignalBox also removes half-made files left by a restart and anything nobody has used in a while. Your own media, photos and books are never touched.' }),
      h('div', { class: 'stack', style: 'margin-top:8px' }, rows),
      d.converting ? h('p', { class: 'hint', style: 'margin-top:14px', text: `Videos being converted right now use ${fmtBytes(d.converting)}. That goes away when they stop.` }) : null,
      h('label', { class: 'f', style: 'margin-top:18px;max-width:320px' }, h('span', { class: 'lbl', text: 'Remove cached files not used for' }), days,
        h('p', { class: 'hint', text: 'Fast-forward previews are only removed when their video is gone from your library, or to stay under the limit.' })),
      h('p', { class: 'hint', style: 'margin-top:12px', text: last }),
      h('p', { class: 'hint', text: `The server is using ${fmtBytes(d.memory.rss)} of memory right now.` }),
      out,
      h('div', { class: 'btns', style: 'margin-top:10px' }, now, d.areas.some((a) => a.files) ? clearBtn('all', 'Empty all', 'Every cache') : null)));
}

/* ---------- Backup and restore ---------- */

const andList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const field = (text, input, hint) => h('label', { class: 'f' }, h('span', { class: 'lbl', text }), input, hint ? h('p', { class: 'hint', text: hint }) : null);
const codeField = () => h('input', { class: 'input code-input', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 16, required: true, placeholder: '000000' });
const BACKUP_MAX = 32 * 1024 * 1024;

/** A picked file as base64, and who made it when it's one of SignalBox's own (a copied signalbox.json has no password) */
async function readBackup(file) {
  if (file.size > BACKUP_MAX) throw new Error('That file is too big to be a SignalBox backup');
  let by = null;
  let locked = false;
  try {
    const head = JSON.parse((await file.slice(0, 2048).text()).split('\n')[0]);
    if (head.signalbox === 'backup') { locked = true; by = head.by; }
  } catch { /* the server says what's wrong with it */ }
  const data = await new Promise((yes, no) => {
    const r = new FileReader();
    r.onload = () => yes(String(r.result).replace(/^[^,]*,?/, ''));
    r.onerror = () => no(new Error('That file couldn\'t be read'));
    r.readAsDataURL(file);
  });
  return { data, locked, by };
}

/** Pick a file, see what's in it, then replace everything with it. `first` = a new server, with the setup code instead of an account. */
function restoreForm(box, { first = false, needCode = false, back = null } = {}) {
  const base = first ? '/setup/restore' : '/settings/restore';
  const cancel = (fn, text = 'Cancel') => (fn ? h('button', { class: 'btn ghost', type: 'button', text, onclick: fn }) : null);
  let picked = null;

  function pick() {
    picked = null;
    const setup = first ? h('input', { class: 'input code-input', id: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 9, required: true, placeholder: '0000 0000' }) : null;
    const file = h('input', { class: 'input', type: 'file', id: 'bak-file', required: true });
    const pw = h('input', { class: 'input', type: 'password', id: 'bak-pw', autocomplete: 'off' });
    const hint = h('p', { class: 'hint' });
    const pwRow = h('label', { class: 'f', hidden: true }, h('span', { class: 'lbl', text: 'Password for this backup' }), pw, hint);
    const out = h('div');
    const go = h('button', { class: 'btn primary', type: 'submit', text: 'Next' });
    file.addEventListener('change', async () => {
      clear(out);
      picked = null;
      pwRow.hidden = true;
      const f = file.files[0];
      if (!f) return;
      try {
        const got = await readBackup(f);
        if (file.files[0] !== f) return; // another one was picked meanwhile
        picked = got;
        pwRow.hidden = !got.locked;
        hint.textContent = `The SignalBox password ${got.by ? `${got.by} had` : 'its maker had'} on the day it was made.`;
        if (got.locked) pw.focus();
      } catch (err) { msg(out, err.message); }
    });
    const form = h('form', { class: 'stack', style: 'max-width:420px', novalidate: true },
      first ? h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Setup code' }), setup, h('p', { class: 'hint' }, 'It\'s in the container log. Run ', h('code', { class: 'mono', text: 'docker logs signalbox' }), ' on the server.')) : null,
      field('Backup file', file, 'Its name ends in .sbbackup. A signalbox.json you copied by hand works too.'), pwRow, out, h('div', { class: 'btns' }, go, cancel(back)));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!picked) return msg(out, 'Pick a backup file first');
      busy(go, true, 'Opening…');
      const body = { file: picked.data, filePassword: pw.value, ...(first ? { code: setup.value } : {}) };
      try { confirmIt(body, await api(`${base}/check`, { method: 'POST', body })); } catch (err) { msg(out, err.message); busy(go, false, 'Next'); }
    });
    clear(box, form);
  }

  function confirmIt(sent, r) {
    const c = r.has;
    const { now } = r;
    const row = (what, was, will) => h('tr', null, h('th', { scope: 'row', text: what }), now ? h('td', { text: was }) : null, h('td', { text: will }));
    const pw = h('input', { class: 'input', type: 'password', id: 'bak-me', autocomplete: 'current-password', required: true });
    const code = needCode ? codeField() : null;
    const out = h('div');
    const label = first ? 'Restore' : 'Replace everything';
    const go = h('button', { class: `btn ${first ? 'primary' : 'danger'}`, type: 'submit', text: label });
    const form = h('form', { class: 'stack', novalidate: true },
      h('p', { text: r.at ? `This backup is from ${new Date(r.at).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}${r.app ? `, SignalBox ${r.app}` : ''}.` : 'This is a copied settings file, so it doesn\'t say when it\'s from.' }),
      h('table', { class: 'bak-table' },
        now ? h('thead', null, h('tr', null, h('td'), h('th', { scope: 'col', text: 'Now' }), h('th', { scope: 'col', text: 'Backup' }))) : null,
        h('tbody', null,
          row('People', now && now.people, c.people), row('Services', now && now.services.length, c.services.length),
          row('Requests', now && now.requests, c.requests), row('Linked TVs', now && now.tvs, c.tvs))),
      h('p', { class: 'muted', text: `${first ? 'After this, everyone signs in with the password they had back then' : 'Everything SignalBox knows now is replaced, and everyone has to sign in again with the password they had back then'}. ${c.admins.length === 1 ? 'The admin is' : 'The admins are'} ${andList(c.admins)}. Your movies, shows and other files aren't touched.` }),
      first ? null : h('div', { class: 'stack', style: 'max-width:420px' }, field('Your password now', pw), code ? field('Code from your authenticator app', code, 'A recovery code works too.') : null),
      out, h('div', { class: 'btns' }, go, cancel(pick, 'Back')));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      busy(go, true, 'Restoring…');
      try { await api(base, { method: 'POST', body: { ...sent, ...(first ? {} : { password: pw.value, code: code ? code.value : undefined }) } }); } catch (err) { msg(out, err.message); busy(go, false, label); return; }
      await backAgain();
    });
    clear(box, form);
    if (!first) pw.focus();
  }
  pick();
}

/** SignalBox starts over after a restore. Wait for it, then sign in with an account from the backup. */
async function backAgain() {
  S.me = null;
  stopTimers();
  gate('Starting again…', 'Your backup is restored. SignalBox is loading it now, which takes a few seconds.', h('p', { style: 'text-align:center' }, rolling(40)));
  const until = Date.now() + 60000;
  while (Date.now() < until) {
    await new Promise((r) => { setTimeout(r, 800); });
    try {
      const st = await api('/state');
      // The address may still say #/settings, which the person signing in next might not be able to open
      history.replaceState(null, '', '/');
      if (st.setup) { renderSetup(); toast('The backup didn\'t load', 'SignalBox couldn\'t start with it, so it went back to how it was. Its log says more.', 'err'); return; }
      return renderLogin('Your backup is restored. Sign in with the password you had then.');
    } catch { /* not up yet */ }
  }
  gate('SignalBox isn\'t back yet', 'Your backup is in place, but SignalBox hasn\'t started again. Start its container on the server, then reload this page.', h('button', { class: 'btn primary', type: 'button', text: 'Reload', onclick: () => location.reload() }));
}

function renderSetupRestore() {
  document.title = 'Restore SignalBox';
  const box = h('div');
  restoreForm(box, { first: true, back: renderSetup });
  gate('Restore from a backup', 'Bring your people, services and settings over from another server, or from before you reinstalled.', box);
  document.getElementById('code').focus();
}

async function settingsBackup(body) {
  let d;
  try { d = await api('/settings/backup'); } catch (err) { return clear(body, h('p', { class: 'err-line', text: err.message })); }
  const learn = h('a', { href: 'https://signalbox.site/docs/updates-and-backups/', target: '_blank', rel: 'noopener', text: 'How it works' });
  if (d.locked) return clear(body, h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: 'Backup' })), h('p', { class: 'muted', text: 'This is a shared demo account, so it can\'t make or restore backups.' })));
  const state = h('span', { class: 'lbl' });
  const lastMade = (at) => { state.textContent = at ? `Last one ${ago(at)}` : 'None made yet'; };
  lastMade(d.last);

  const make = h('div');
  const paintMake = () => {
    const pw = h('input', { class: 'input', type: 'password', id: 'make-pw', autocomplete: 'current-password', required: true });
    const code = d.needCode ? codeField() : null;
    const out = h('div');
    const go = h('button', { class: 'btn primary', type: 'submit', text: 'Download backup' });
    const form = h('form', { class: 'stack', style: 'max-width:420px', novalidate: true },
      field('Your password', pw, 'It also locks the file. You\'ll need this same password to restore it, even if you change yours later.'),
      code ? field('Code from your authenticator app', code, 'A recovery code works too.') : null, out, h('div', { class: 'btns' }, go));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      busy(go, true, 'Making it…');
      try {
        const r = await api('/settings/backup', { method: 'POST', body: { password: pw.value, code: code ? code.value : undefined } });
        const a = h('a', { href: r.url, download: r.name, text: 'Download it again' });
        clear(make, h('div', { class: 'msg ok', role: 'status' }, `Backup made (${fmtBytes(r.bytes)}). `, a), h('p', { class: 'hint', style: 'margin-top:10px', text: 'Keep it somewhere other than this server, like your computer or a cloud drive.' }));
        lastMade(r.at);
        a.click();
      } catch (err) { msg(out, err.message); busy(go, false, 'Download backup'); }
    });
    clear(make, form);
  };
  paintMake();

  const restore = h('div');
  const paintRestore = () => clear(restore, h('div', { class: 'btns' }, h('button', { class: 'btn ghost', type: 'button', text: 'Restore a backup', onclick: () => restoreForm(restore, { needCode: d.needCode, back: paintRestore }) })));
  paintRestore();

  clear(body,
    h('section', { class: 'card', id: 'backup-make', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Backup' }), state),
      h('p', { class: 'muted', style: 'margin-bottom:14px' }, 'One file with everything SignalBox remembers: people, services with their keys, settings, requests, playlists, linked TVs and where everyone is in what they\'re watching. Your movies and other media aren\'t in it. ', learn), make),
    h('section', { class: 'card', id: 'backup-restore' }, h('div', { class: 'card-head' }, h('h2', { text: 'Restore' })),
      h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Go back to how SignalBox was when a backup was made. You\'ll see what\'s in the file before anything changes. On a new server, you can also restore from its very first page.' }), restore));
}

async function settingsTrailers(box) {
  let d;
  try { d = await api('/settings/trailers'); } catch (err) { return clear(box, h('p', { class: 'err-line', text: err.message })); }
  const out = h('div');
  const key = h('input', { class: 'input mono', id: 'tmdb-key', type: 'password', autocomplete: 'off', spellcheck: false, placeholder: d.hasKey ? 'Saved. Type a new one to change it' : 'API key or read access token', 'aria-label': 'TMDB key' });
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save' });
  const remove = d.hasKey ? h('button', { class: 'btn ghost', type: 'button', text: 'Remove key' }) : null;
  const send = async (v, btn, label) => {
    busy(btn, true, 'Saving…');
    try { await api('/settings/trailers', { method: 'POST', body: { tmdbKey: v } }); settingsTrailers(box); toast(v ? 'TMDB key saved' : 'TMDB key removed'); } catch (err) { msg(out, err.message); busy(btn, false, label); }
  };
  if (remove) remove.addEventListener('click', () => send('', remove, 'Remove key'));
  // Roku can't play YouTube, so the server fetches those trailers for it
  const fetchIt = h('input', { type: 'checkbox', checked: d.fetch && !d.fetchOff, disabled: d.fetchOff });
  fetchIt.addEventListener('change', async () => {
    try { await api('/settings/trailers', { method: 'POST', body: { fetch: fetchIt.checked } }); msg(out, 'Saved.', 'ok'); } catch (err) { msg(out, err.message); fetchIt.checked = !fetchIt.checked; }
  });
  const form = h('form', { class: 'card', style: 'margin-top:20px', onsubmit: (e) => { e.preventDefault(); if (key.value.trim()) send(key.value.trim(), save, 'Save'); } },
    h('div', { class: 'card-head' }, h('h2', { text: 'Trailers' }), h('span', { class: 'lbl', text: d.hasKey ? 'TMDB key saved' : 'No TMDB key' })),
    h('p', { class: 'muted', text: 'Trailer files next to your movies and shows play everywhere, Roku included. Trailarr saves those for you: connect it under Services. For anything else (search results, requests), movie trailers come from Radarr. Show trailers come from TMDB, through Seerr or with a free key here, and from the network\'s own YouTube channel when TMDB has none.' }),
    h('label', { class: 'f', style: 'margin-top:14px;max-width:520px' }, h('span', { class: 'lbl', text: 'TMDB key (optional)' }), key,
      h('p', { class: 'hint' }, 'Make a free account at themoviedb.org, then copy the API key from ', h('a', { href: 'https://www.themoviedb.org/settings/api', target: '_blank', rel: 'noopener noreferrer', text: 'Settings → API' }), '.')),
    h('label', { class: 'switch', style: 'margin-top:16px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Play YouTube trailers on Roku TVs' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: d.fetchOff ? 'Turned off with SB_YTDLP=off.' : S.connected.trailarr ? 'For titles that aren\'t in Radarr or Sonarr (Trailarr handles those). A Roku can\'t open YouTube, so the server fetches the trailer once (with yt-dlp) and keeps it. Off, the Roku shows a QR code to watch on a phone, and SignalBox doesn\'t search YouTube for show trailers.' : 'A Roku can\'t open YouTube, so the server fetches each trailer once (with yt-dlp) and keeps it. Off, the Roku shows a QR code to watch on a phone, and SignalBox doesn\'t search YouTube for show trailers.' })), fetchIt),
    ytBox(d), out, h('div', { class: 'btns', style: 'margin-top:10px' }, save, remove));
  clear(box, form, S.connected.trailarr ? showTrailerCare() : null);
}

/** How the server's YouTube fetching is doing: the last fetch that worked or didn't (in yt-dlp's own words), and a Test button */
function ytBox(d) {
  const y = d.youtube || {};
  const wrap = h('div', { class: 'ytdiag', style: 'margin-top:14px' });
  if (d.fetchOff || d.fetch === false) return wrap;
  const line = (ok, head, detail) => h('div', { style: 'margin-top:6px' }, h('b', { style: `color:${ok ? 'var(--green)' : 'var(--amber)'}`, text: head }), detail ? h('p', { class: 'hint mono', style: 'margin:4px 0 0;word-break:break-word', text: detail }) : null);
  const showLast = () => {
    const parts = [];
    const ok = y.lastOk;
    const bad = y.lastFail;
    if (bad && (!ok || bad.at > ok.at)) parts.push(line(false, `Last YouTube trailer failed ${ago(bad.at)}: ${bad.why}`, bad.detail ? `yt-dlp said: ${bad.detail}` : ''));
    else if (ok) parts.push(line(true, `Last YouTube trailer fetched ${ago(ok.at)}`));
    return parts;
  };
  const result = h('div', null, showLast());
  const test = h('button', { class: 'btn', type: 'button', text: 'Test YouTube fetching' });
  test.addEventListener('click', async () => {
    busy(test, true, 'Downloading a trailer…');
    try {
      const r = await api('/settings/trailers/test', { method: 'POST', body: {} });
      clear(result, r.ok ? line(true, `Works. yt-dlp ${r.version} downloaded a ${r.format.split(' ').pop()} trailer (${r.mb} MB in ${r.seconds} s) that a TV plays as it is.`) : line(false, r.why, r.detail ? `yt-dlp${r.version ? ` ${r.version}` : ''} said: ${r.detail}` : ''));
    } catch (err) { clear(result, line(false, err.message)); }
    busy(test, false, 'Test YouTube fetching');
  });
  wrap.append(result, h('p', { class: 'hint', style: 'margin:8px 0 0', text: y.cookies ? 'Using the YouTube cookies in youtube-cookies.txt in the config folder.' : 'If YouTube asks the server to prove it isn\'t a bot, put a youtube-cookies.txt file in the config folder (the video playback guide says how).' }), h('div', { class: 'btns', style: 'margin-top:8px' }, test));
  return wrap;
}

async function settingsConvert(box) {
  let d;
  try { d = await api('/settings/convert'); } catch (err) { return clear(box, h('p', { class: 'err-line', text: err.message })); }
  const s = d.settings;
  const t = d.tools;
  const NAME = { software: 'Software (any CPU)', vaapi: 'Intel / AMD graphics (VA-API)', nvenc: 'NVIDIA (NVENC)', qsv: 'Intel Quick Sync (QSV)' };
  const enabled = h('input', { type: 'checkbox', checked: s.enabled });
  const method = h('select', { class: 'input', 'aria-label': 'How to convert video' }, d.methods.map((m) => h('option', { value: m, selected: m === s.method, text: `${NAME[m]}${t.encoders[m] ? '' : ' · not in this ffmpeg'}${m === 'vaapi' && t.encoders.vaapi && !t.dri ? ' · no GPU passed in' : ''}` })));
  const maxH = h('select', { class: 'input', 'aria-label': 'Highest quality when converting' }, d.heights.map((x) => h('option', { value: x, selected: x === s.maxHeight, text: `${x}p` })));
  const maxS = h('select', { class: 'input', 'aria-label': 'Conversions at once' }, [1, 2, 3, 4, 6, 8].map((x) => h('option', { value: x, selected: x === s.maxSessions, text: String(x) })));
  const ahead = h('input', { type: 'checkbox', checked: s.previewsAhead === true });
  const pv = d.previews || {};
  const gb = (mb) => `${Math.round((mb / 1024) * 10) / 10} GB`;
  const sizes = [...new Set([...(pv.sizes || []), s.previewsMB])].sort((a, b) => a - b);
  const maxP = h('select', { class: 'input', 'aria-label': 'Space for fast-forward previews' }, sizes.map((x) => h('option', { value: x, selected: x === s.previewsMB, text: gb(x) })));
  const pvText = pv.on ? `Working through your library: ${pv.checked} of ${pv.total} checked, ${pv.made} made${pv.failed ? `, ${pv.failed} couldn't be made` : ''}.`
    : pv.at ? `Last pass finished ${ago(pv.at)}: ${pv.made} made${pv.failed ? `, ${pv.failed} couldn't be made` : ''}.` : s.previewsAhead ? 'The first pass starts a few minutes after SignalBox starts.' : '';
  const pvFull = pv.full ? ` The previews folder is nearly at its ${Math.round((pv.limit || 0) / 1073741824 * 10) / 10} GB limit, so the pass stopped there; the rest are made the first time each one plays.` : pv.disk ? ' The disk SignalBox is on is almost full, so the pass stopped there.' : '';
  const findMk = h('input', { type: 'checkbox', checked: s.markers !== false });
  const mk = d.markers || {};
  const mkText = `${mk.on ? `Working through your library: ${mk.checked} of ${mk.total} seasons and movies looked at. ` : ''}${mk.files ? `So far: intros in ${mk.intros} and credits in ${mk.credits} of ${mk.files} files.` : 'The first pass starts a few minutes after SignalBox starts.'}`;
  const out = h('div');
  const testBtn = h('button', { class: 'btn', type: 'button', text: 'Test this method' });
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save' });
  testBtn.addEventListener('click', async () => {
    busy(testBtn, true, 'Testing…');
    try { const r = await api('/settings/convert/test', { method: 'POST', body: { method: method.value } }); msg(out, r.message, r.ok ? 'ok' : 'err'); } catch (err) { msg(out, err.message); }
    busy(testBtn, false, 'Test this method');
  });
  const form = h('form', { class: 'card', style: 'margin-top:20px' },
    h('div', { class: 'card-head' }, h('h2', { text: 'Converting' }), h('span', { class: 'lbl', text: t.ffmpeg ? `ffmpeg ${t.ffmpeg}` : 'ffmpeg not found' })),
    h('p', { class: 'muted', style: 'margin-bottom:6px', text: 'When a browser can\'t play a file as it is, SignalBox converts it while it plays. Usually only the audio needs it, which is cheap. Converting the picture is the heavy part; a graphics chip makes it far lighter.' }),
    h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Convert files that won\'t play as they are' })), enabled),
    h('div', { class: 'form-grid' },
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Convert the picture with' }), method, h('p', { class: 'hint', text: 'If the chosen one fails, SignalBox falls back to software.' })),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Highest quality when converting' }), maxH),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Conversions at the same time' }), maxS, h('p', { class: 'hint', text: 'Each person gets one at a time. Software converting of 1080p takes about one CPU core per stream.' }))),
    h('label', { class: 'switch', style: 'margin-top:16px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Make fast-forward previews ahead of time' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: `The little pictures a Roku shows while you fast-forward. Off by default: they're made while something plays for the first time, and show up the next time you play it. Turn this on to make them for the whole library in the background instead. One file at a time, at the lowest CPU priority, and it waits while anyone is watching something converted. ${pvText}${pvFull}` })), ahead),
    h('label', { class: 'f', style: 'margin-top:14px;max-width:320px' }, h('span', { class: 'lbl', text: 'Space for fast-forward previews' }), maxP,
      h('p', { class: 'hint', text: `1 GB is enough for about 100 to 200 movies. When it's full, the ones nobody has used for longest go first.${pv.free == null ? '' : ` The disk SignalBox is on has ${fmtBytes(pv.free)} free.`}` })),
    h('label', { class: 'switch', style: 'margin-top:16px' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Find intros and credits' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: `For Skip intro, Skip credits and Up next. SignalBox listens for the theme song that episodes of a season share, reads chapters named Intro or Credits, and looks for the end credits on screen. Each file is looked at once, in quiet time. ${mkText}` })), findMk),
    d.active.length ? h('div', { style: 'margin-top:14px' }, h('div', { class: 'lbl', style: 'margin-bottom:6px', text: 'Converting right now' }), d.active.map((a) => h('div', { class: 'meta', text: `${a.title || 'Video'} · ${a.mode === 'full' ? `picture + sound (${a.method})` : 'sound only'} · ${ago(a.startedAt)}` }))) : null,
    h('div', { style: 'margin-top:14px' }, out),
    h('div', { class: 'btns', style: 'margin-top:10px' }, save, testBtn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(save, true, 'Saving…');
    try { await api('/settings/convert', { method: 'POST', body: { enabled: enabled.checked, method: method.value, maxHeight: Number(maxH.value), maxSessions: Number(maxS.value), previewsAhead: ahead.checked, previewsMB: Number(maxP.value), markers: findMk.checked } }); msg(out, 'Saved.', 'ok'); const me = await api('/me'); S.canConvert = !!me.canConvert; } catch (err) { msg(out, err.message); }
    busy(save, false, 'Save');
  });
  clear(box, form);
}

/* ================= Settings → TVs ================= */

/* ================= Scan to link: the page a phone opens from the TV's QR code ================= */

function renderLink(q) {
  document.title = 'Link a TV · SignalBox';
  const admin = S.me.role === 'admin';
  const code = (q.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const main = shell('/tvs');
  const box = h('section', { class: 'card linkcard' });
  add(main, box);
  if (code.length === 6) find(code); else manual();

  /** The box for typing the code, for people who didn't scan (or whose code ran out). */
  function manual(problem) {
    const input = h('input', { class: 'input code-input', id: 'link-code', placeholder: 'ABC-123', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'aria-label': 'Code shown on the TV' });
    const out = h('div');
    if (problem) msg(out, problem);
    clear(box, h('p', { class: 'lbl', text: '// Link a TV' }), h('h1', { text: 'Type the code on the TV' }),
      h('p', { class: 'muted', text: 'Open SignalBox on the TV. It shows a QR code and a 6-letter code. Scan the QR code with your phone\'s camera, or type the code here.' }),
      h('form', { class: 'stack', style: 'margin-top:16px', onsubmit: (e) => {
        e.preventDefault();
        const c = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (c.length !== 6) return msg(out, 'The code has 6 letters and numbers, like ABC-123.');
        history.replaceState(null, '', `/link?code=${c.slice(0, 3)}-${c.slice(3)}`);
        find(c);
      } }, input, out, h('button', { class: 'btn primary big', type: 'submit', text: 'Find my TV' })));
    if (matchMedia('(min-width: 641px)').matches) input.focus();
  }

  async function find(c) {
    clear(box, h('p', { class: 'muted' }, rolling(), ' Finding your TV…'));
    let d;
    try { d = await api(`/tvs/pending?code=${encodeURIComponent(c)}`); } catch (err) { return manual(`${err.message}`); }
    const t = d.tv;
    const shared = h('input', { type: 'checkbox' });
    const out = h('div');
    const go = h('button', { class: 'btn play big', type: 'button', text: 'Link' });
    go.addEventListener('click', async () => {
      busy(go, true, 'Linking…');
      try {
        const r = await api('/tvs/link', { method: 'POST', body: { code: c, shared: admin && shared.checked } });
        clear(box, h('div', { class: 'linked' }, h('span', { class: 'ok-big', 'aria-hidden': 'true', text: '✓' }),
          h('h1', { text: 'Linked' }), h('p', { class: 'muted', text: `${r.tv.name} is ready in a few seconds. You can put your phone down.` }),
          h('a', { class: 'btn', href: '/#/', text: 'Open SignalBox' })));
      } catch (err) { msg(out, err.message); busy(go, false, 'Link'); }
    });
    clear(box, h('p', { class: 'lbl', text: `// Code ${t.code}` }),
      h('h1', { class: 'link-tv' }, t.name, t.model ? h('span', { class: 'model', text: ` (${t.model})` }) : null),
      h('p', { class: 'link-ask', text: 'wants to link to SignalBox' }),
      h('p', { class: 'muted', text: admin ? `It will use your profile, ${S.me.displayName}, unless you make it a shared TV.` : `It will use your profile, ${S.me.displayName}: your Watchlist, and where you left off.` }),
      admin ? h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Shared TV' }),
        h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Everyone picks their own profile on it, like a family TV.' })), shared) : null,
      out, go,
      h('p', { class: 'hint', style: 'margin-top:14px', text: 'Not your TV, or not the name you expected? Don\'t link it; close this page.' }));
  }
}

async function settingsTvs(body, q = new URLSearchParams()) {
  const admin = S.me.role === 'admin';
  const out = h('div');
  const code = h('input', { class: 'input code-input', id: 'tv-code', placeholder: 'ABC-123', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, value: q.get('code') || '', 'aria-label': 'Code shown on the TV' });
  const name = h('input', { class: 'input', placeholder: 'Living room', maxlength: 40, autocomplete: 'off', 'aria-label': 'Name for this TV' });
  const shared = h('input', { type: 'checkbox' });
  const go = h('button', { class: 'btn primary', type: 'submit', text: 'Link TV' });
  const listBox = h('div', { class: 'divided' });
  const form = h('form', { class: 'stack' },
    h('div', { class: 'form-grid' },
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Code on the TV' }), code),
      h('label', { class: 'f' }, h('span', { class: 'lbl', text: 'Name (optional)' }), name)),
    admin ? h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Shared TV' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Everyone picks their own profile on it, like a family TV. Leave off for a TV that\'s just yours.' })), shared) : null,
    out, h('div', { class: 'btns' }, go));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    busy(go, true, 'Linking…');
    try {
      const r = await api('/tvs/link', { method: 'POST', body: { code: code.value, name: name.value, shared: admin && shared.checked } });
      msg(out, `Linked “${r.tv.name}”. The TV will be ready in a few seconds.`, 'ok');
      form.reset();
      load();
    } catch (err) { msg(out, err.message); }
    busy(go, false, 'Link TV');
  });
  // Find releases on Shared TVs: anyone in the room can pick a profile that has no PIN, so that's off unless the admin allows it
  const noPin = h('input', { type: 'checkbox' });
  const pinOut = h('div');
  noPin.addEventListener('change', async () => {
    try {
      const r = await api('/tvs/releases-pin', { method: 'POST', body: { noPin: noPin.checked } });
      msg(pinOut, r.releasesNoPin ? 'Admin profiles can find releases on Shared TVs, PIN or not.' : 'On Shared TVs, only admin profiles with a PIN can find releases.', 'ok');
    } catch (err) { msg(pinOut, err.message); noPin.checked = !noPin.checked; }
  });
  const imBox = h('section', { class: 'card', style: 'margin-top:20px', id: 'tv-immich', hidden: true });
  const pinBox = h('section', { class: 'card', style: 'margin-top:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Find releases on TVs' })),
    h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Admins can search for releases and grab one from the TV. On a TV that\'s just yours it always works. On a Shared TV anyone can pick a profile, so by default it only works for admin profiles with a PIN.' }),
    h('label', { class: 'switch' }, h('span', null, h('b', { style: 'color:var(--white)', text: 'Allow on Shared TVs without a PIN' }),
      h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: 'Anyone who picks an admin profile on a Shared TV can then grab releases.' })), noPin),
    pinOut);
  clear(body,
    h('section', { class: 'card', style: 'margin-bottom:20px' }, h('div', { class: 'card-head' }, h('h2', { text: 'Link a TV' })),
      h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Open SignalBox on the TV. It shows a 6-letter code; type it here, or scan the TV\'s QR code with your phone. Codes last 10 minutes.' }), form),
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', { text: admin ? 'All TVs' : 'Your TVs' })), listBox),
    imBox,
    admin ? pinBox : null);
  // The Immich library on TVs: only its owner gets this box, and it's off on every TV until they turn it on
  function paintIm(im) {
    imBox.hidden = !im || !im.tvs.length;
    if (imBox.hidden) return;
    const imOut = h('div');
    clear(imBox, h('div', { class: 'card-head' }, h('h2', { text: 'Your Immich photos on TVs' })),
      h('p', { class: 'muted', style: 'margin-bottom:14px', text: 'Other people use your TVs too, so your Immich library only shows on the ones you pick. TVs can look at it, never change it.' }),
      im.tvs.some((t) => t.shared) ? h('p', { class: 'muted', style: 'margin-bottom:14px' }, im.hasPin ? 'On a Shared TV it only shows on your own profile, after your PIN.' : ['Shared TVs need a PIN on your profile first, because anyone can pick a profile without one. ', h('a', { href: '#/account', text: 'Set a PIN' })]) : null,
      im.tvs.map((t) => {
        const needsPin = t.shared && !im.hasPin;
        const c = h('input', { type: 'checkbox', disabled: needsPin && !t.on });
        c.checked = t.on;
        c.addEventListener('change', async () => {
          try { await api(`/tvs/${t.id}/immich`, { method: 'POST', body: { on: c.checked } }); t.on = c.checked; msg(imOut, c.checked ? `On for ${t.name}. Photos is in its menu the next time SignalBox opens there.` : `Off for ${t.name}.`, 'ok'); }
          catch (err) { msg(imOut, err.message); c.checked = !c.checked; }
        });
        return h('label', { class: 'switch im-tv' }, h('span', null, h('b', { style: 'color:var(--white)', text: t.name }),
          h('span', { class: 'hint', style: 'display:block;margin:2px 0 0', text: !t.shared ? 'Your own TV. Anyone holding the remote can open it.' : needsPin ? 'Shared TV. Needs a PIN on your profile.' : 'Shared TV. Only on your profile, after the PIN.' })), c);
      }), imOut);
  }
  async function load() {
    let d;
    try { d = await api('/tvs'); } catch (err) { return clear(listBox, h('p', { class: 'err-line', text: err.message })); }
    if (admin) noPin.checked = d.releasesNoPin === true;
    paintIm(d.immich);
    if (!d.tvs.length) return clear(listBox, h('div', { class: 'empty' }, h('b', { text: 'No TVs yet' }), 'Linked TVs show up here.'));
    clear(listBox, d.tvs.map((t) => {
      const rm = h('button', { class: 'btn small warn ghost', type: 'button', text: 'Remove' });
      rm.addEventListener('click', async () => {
        if (rm.dataset.sure !== '1') { rm.dataset.sure = '1'; rm.textContent = 'Click again to remove'; return; }
        try { await api(`/tvs/${t.id}/remove`, { method: 'POST' }); load(); } catch (err) { toast('Couldn\'t remove it', err.message, 'err'); }
      });
      const nameRow = h('div', { class: 'row wrap' });
      const showName = () => clear(nameRow, h('b', { class: 'tv-name', text: t.name }), h('span', { class: 'tag', style: `color:${t.shared ? 'var(--amber)' : 'var(--cyan)'}`, text: t.shared ? 'Shared' : 'Personal' }));
      showName();
      const rn = h('button', { class: 'btn small ghost', type: 'button', text: 'Rename' });
      rn.addEventListener('click', () => {
        const input = h('input', { class: 'input tv-rename', type: 'text', maxlength: '40', value: t.name, 'aria-label': 'TV name' });
        const save = h('button', { class: 'btn small', type: 'submit', text: 'Save' });
        const cancel = h('button', { class: 'btn small ghost', type: 'button', text: 'Cancel' });
        const f = h('form', { class: 'row tv-rename-form' }, input, save, cancel);
        cancel.addEventListener('click', () => { showName(); rn.hidden = false; });
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          try { const r = await api(`/tvs/${t.id}/rename`, { method: 'POST', body: { name: input.value } }); t.name = r.tv.name; showName(); rn.hidden = false; toast('Renamed', `It's "${t.name}" now. The TV picks it up next time it opens.`); }
          catch (err) { toast('Couldn\'t rename it', err.message, 'err'); }
        });
        clear(nameRow, f); rn.hidden = true; input.focus(); input.select();
      });
      return h('div', { class: 'li' },
        h('span', { class: 'mono-logo', style: `background:${t.shared ? 'var(--amber)' : 'var(--cyan)'}`, 'aria-hidden': 'true', text: 'TV' }),
        h('div', { class: 'grow' },
          nameRow,
          h('div', { class: 'meta', text: [t.model, admin ? `linked by ${t.owner}` : '', `last seen ${ago(t.lastSeen)}`].filter(Boolean).join(' · ') })),
        rn, rm);
    }));
  }
  load();
  if (!code.value) code.focus();
}

boot().finally(() => window.sbReady());

/* ================= Reader: comics page by page, EPUBs chapter by chapter, PDFs in the browser's viewer ================= */

const READ_PREFS = () => { try { return { size: 20, theme: 'dark', fit: 'height', ...JSON.parse(localStorage.getItem('sb.reader') || '{}') }; } catch { return { size: 20, theme: 'dark', fit: 'height' }; } };
async function renderRead(svcId, id) {
  stopAudio(true);
  const prefs = READ_PREFS();
  const keep = () => { try { localStorage.setItem('sb.reader', JSON.stringify(prefs)); } catch { /* private mode */ } };
  const back = h('a', { class: 'vbtn', href: '#/', 'aria-label': 'Back to the dashboard' }, icon('back'));
  const titleEl = h('h1', { class: 'ellipsis', text: 'Opening…' });
  const subEl = h('div', { class: 'sub ellipsis' });
  const where = h('span', { class: 'mono rd-where', role: 'status' });
  const tools = h('div', { class: 'rd-tools' });
  const body = h('div', { class: 'rd-body', tabindex: '-1' });
  const root = h('div', { class: `reader theme-${prefs.theme}`, role: 'region', 'aria-label': 'Reader' },
    h('div', { class: 'rd-top' }, back, h('div', { class: 'rd-name' }, titleEl, subEl), where, tools), body);
  clear(app, root);
  document.title = 'Reading · SignalBox';
  let d;
  try { d = await api(`/read/open/${svcId}/${encodeURIComponent(id)}`); } catch (err) {
    titleEl.textContent = 'Couldn\'t open that';
    clear(body, h('div', { class: 'rd-msg' }, h('p', { class: 'err-line', text: err.message }), h('a', { class: 'btn', href: '#/', text: 'Back to the dashboard' })));
    return;
  }
  titleEl.textContent = d.title;
  subEl.textContent = [d.sub, d.source].filter(Boolean).join(' · ');
  document.title = `${d.title} · SignalBox`;
  let saveT = null;
  const save = (place, now = false) => {
    clearTimeout(saveT);
    const go = () => fetch(`/api/read/${d.key}/progress`, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify(place) }).catch(() => {});
    if (now) go(); else saveT = setTimeout(go, 1200);
  };
  const themeBtn = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Change the page color', text: 'Aa', onclick: () => {
    const order = ['dark', 'sepia', 'light'];
    prefs.theme = order[(order.indexOf(prefs.theme) + 1) % order.length];
    root.className = `reader theme-${prefs.theme}`;
    keep();
  } });

  if (d.kind === 'pdf') {
    clear(tools, h('a', { class: 'btn small ghost', href: `/api/read/${d.key}/file`, target: '_blank', rel: 'noopener', text: 'Open in a new tab' }));
    clear(body, h('iframe', { class: 'rd-pdf', src: `/api/read/${d.key}/file`, title: d.title }));
    return;
  }

  if (d.kind === 'pages') {
    let n = d.place.page || 0;
    const img = h('img', { class: `rd-page fit-${prefs.fit}`, alt: '' });
    const slider = h('input', { class: 'range', type: 'range', min: 1, max: d.pages, value: n + 1, 'aria-label': 'Page' });
    const prev = h('button', { class: 'rd-tap left', type: 'button', 'aria-label': 'Previous page' });
    const next = h('button', { class: 'rd-tap right', type: 'button', 'aria-label': 'Next page' });
    const fitBtn = h('button', { class: 'vbtn', type: 'button', text: prefs.fit === 'height' ? 'Fit width' : 'Fit height', onclick: () => {
      prefs.fit = prefs.fit === 'height' ? 'width' : 'height';
      img.className = `rd-page fit-${prefs.fit}`;
      fitBtn.textContent = prefs.fit === 'height' ? 'Fit width' : 'Fit height';
      keep();
    } });
    clear(tools, fitBtn);
    const src = (i) => `/api/read/${d.key}/page/${i}`;
    const preload = [];
    const show = (i, saveIt = true) => {
      n = Math.max(0, Math.min(d.pages - 1, i));
      img.src = src(n);
      img.alt = `Page ${n + 1}`;
      slider.value = n + 1;
      setRange(slider, d.pages > 1 ? (n / (d.pages - 1)) * 100 : 100);
      where.textContent = `${n + 1} / ${d.pages}`;
      body.scrollTo(0, 0);
      // The next two pages load in the background, so turning is instant
      preload.length = 0;
      for (const k of [n + 1, n + 2]) if (k < d.pages) { const p = new Image(); p.src = src(k); preload.push(p); }
      if (saveIt) save({ page: n });
      if (n === d.pages - 1 && saveIt) toast('That\'s the last page', d.title);
    };
    prev.onclick = () => show(n - 1);
    next.onclick = () => show(n + 1);
    slider.oninput = () => { where.textContent = `${slider.value} / ${d.pages}`; };
    slider.onchange = () => show(Number(slider.value) - 1);
    img.onerror = () => toast('That page didn\'t load', 'Try again in a moment', 'err');
    clear(body, h('div', { class: 'rd-stage' }, img, prev, next), h('div', { class: 'rd-bar' }, slider));
    show(n, false);
    const keys = (e) => {
      if (e.target.closest && e.target.closest('input, select, textarea')) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); show(n + 1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); show(n - 1); } else if (e.key === 'Escape') location.hash = '#/';
    };
    document.addEventListener('keydown', keys);
    onLeave(() => { document.removeEventListener('keydown', keys); clearTimeout(saveT); save({ page: n }, true); });
    return;
  }

  // An EPUB
  let ch = d.place.ch || 0;
  const article = h('article', { class: 'rd-text', lang: '' });
  const toc = d.toc.length ? h('select', { class: 'input rd-toc', 'aria-label': 'Contents' }, d.toc.map((t, i) => h('option', { value: String(i), text: t.title }))) : null;
  const smaller = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Smaller text', text: 'A−', onclick: () => size(-1) });
  const bigger = h('button', { class: 'vbtn', type: 'button', 'aria-label': 'Bigger text', text: 'A+', onclick: () => size(1) });
  const prevBtn = h('button', { class: 'btn ghost', type: 'button', text: '‹ Previous chapter', onclick: () => load(ch - 1) });
  const nextBtn = h('button', { class: 'btn primary', type: 'button', text: 'Next chapter ›', onclick: () => load(ch + 1) });
  clear(tools, toc, smaller, bigger, themeBtn);
  clear(body, article, h('div', { class: 'rd-nav' }, prevBtn, nextBtn));
  function size(step) {
    prefs.size = Math.max(14, Math.min(32, prefs.size + step * 2));
    article.style.setProperty('--rd-size', `${prefs.size}px`);
    keep();
  }
  size(0);
  const posNow = () => { const max = body.scrollHeight - body.clientHeight; return max > 0 ? Math.round((body.scrollTop / max) * 1000) / 1000 : 0; };
  const label = () => { where.textContent = `${ch + 1} / ${d.chapters} · ${Math.round(posNow() * 100)}%`; };
  let loading = 0;
  async function load(i, pos = 0, at = null) {
    if (i < 0 || i >= d.chapters) return;
    const mine = ++loading;
    let c;
    try { c = await api(`/read/${d.key}/chapter/${i}`); } catch (err) { toast('That chapter didn\'t load', err.message, 'err'); return; }
    if (mine !== loading) return;
    ch = i;
    // Safe already: the server keeps only plain text tags, no attributes but links, ids and pictures
    article.innerHTML = c.html;
    prevBtn.disabled = ch === 0;
    nextBtn.disabled = ch === d.chapters - 1;
    nextBtn.textContent = ch === d.chapters - 1 ? 'The end' : 'Next chapter ›';
    if (toc) { let k = -1; d.toc.forEach((t, j) => { if (t.ch <= ch) k = j; }); if (k >= 0) toc.value = String(k); }
    await new Promise((r) => requestAnimationFrame(r));
    const target = at && article.querySelector(`#${CSS.escape(at)}`);
    if (target) target.scrollIntoView(); else body.scrollTop = pos * Math.max(0, body.scrollHeight - body.clientHeight);
    label();
    save({ ch, pos: posNow() }, true);
    body.focus({ preventScroll: true });
  }
  if (toc) toc.onchange = () => load(d.toc[Number(toc.value)].ch);
  article.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-ch]');
    if (!a) return;
    e.preventDefault();
    const to = Number(a.dataset.ch);
    if (to === ch && a.dataset.at) article.querySelector(`#${CSS.escape(a.dataset.at)}`)?.scrollIntoView();
    else load(to, 0, a.dataset.at || null);
  });
  body.addEventListener('scroll', () => { label(); save({ ch, pos: posNow() }); }, { passive: true });
  const keys = (e) => {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    if (e.key === 'ArrowRight' && body.scrollTop >= body.scrollHeight - body.clientHeight - 2) load(ch + 1);
    else if (e.key === 'ArrowLeft' && body.scrollTop <= 0) load(ch - 1);
    else if (e.key === 'Escape') location.hash = '#/';
  };
  document.addEventListener('keydown', keys);
  onLeave(() => { document.removeEventListener('keydown', keys); clearTimeout(saveT); save({ ch, pos: posNow() }, true); });
  load(ch, d.place.pos || 0);
}
