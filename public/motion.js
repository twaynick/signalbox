// The small movements shared by the web app and the TV web app: short, and only as an answer to something you did.
// Old TVs load this too (Chromium 66), so: no optional chaining, and everything still works when animate() is missing.

const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => calm.matches;
const EASE = 'cubic-bezier(.2,.8,.2,1)';

/** Animates and leaves nothing behind. Null when there's nothing to see, or the device asks for less motion. */
export function move(el, frames, ms, opts = {}) {
  if (!el || !el.isConnected || !el.animate || still()) return null;
  return el.animate(frames, { duration: ms, easing: EASE, ...opts });
}

/** Takes something off the page after it has moved out. It can't be pressed or found while it's leaving. */
export function leave(el, frames, ms) {
  const a = move(el, frames, ms, { fill: 'forwards' });
  if (!a) { el.remove(); return; }
  el.style.pointerEvents = 'none';
  el.setAttribute('aria-hidden', 'true');
  let gone = false;
  const done = () => { if (!gone) { gone = true; el.remove(); } };
  a.onfinish = done;
  setTimeout(done, ms + 80); // a page in the background doesn't finish its animations
}

const shown = new Set(); // pictures that were on the page before: those are there at once
/** A picture fades up when it has loaded, instead of popping in. Its markup stays the same (refill() in app.js compares that). */
export function fadeIn(img) {
  const src = img.getAttribute('src');
  if (shown.has(src) || still()) return img;
  img.addEventListener('load', () => {
    img.classList.remove('coming');
    if (shown.size > 4000) shown.clear();
    shown.add(src);
    // One the browser already had arrives in no time, and fading it would only slow the page down
    const t = performance.getEntriesByName(img.currentSrc || img.src, 'resource').pop();
    if (!t || t.duration > 40) move(img, [{ opacity: 0 }, { opacity: 1 }], 300, { easing: 'ease-out' });
  }, { once: true });
  img.addEventListener('error', () => img.classList.remove('coming'), { once: true });
  Promise.resolve().then(() => { if (!img.complete) img.classList.add('coming'); });
  return img;
}

/** Where the artwork is on a movie's or show's page: a poster grows into it, and comes back out of it. */
function toArtwork(r) {
  const W = window.innerWidth; const H = window.innerHeight;
  const wide = W > 700;
  const k = Math.max(1.3, (wide ? W * 0.34 : W * 0.86) / r.width);
  const x = (wide ? W * 0.66 : W * 0.5) - (r.left + r.width / 2);
  const y = H * (wide ? 0.42 : 0.34) - (r.top + r.height / 2);
  return `translate(${x}px, ${y}px) scale(${k})`;
}
const onScreen = (r) => r.width > 20 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
function ghost(src, r, radius) {
  document.querySelectorAll('.flying-cover').forEach((g) => g.remove());
  const g = document.createElement('img');
  g.className = 'flying-cover';
  g.alt = '';
  g.setAttribute('aria-hidden', 'true');
  g.src = src;
  g.style.cssText = `position:fixed;z-index:60;pointer-events:none;object-fit:cover;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${radius || '10px'}`;
  document.body.append(g);
  return g;
}
/** What was pressed, kept before the page changes: { src, r, radius } or null */
export function posterOf(el) {
  const img = el && el.querySelector('img');
  if (!img || !img.complete || !img.naturalWidth || still() || !img.animate) return null;
  const r = img.getBoundingClientRect();
  return onScreen(r) ? { src: img.currentSrc || img.src, r, radius: getComputedStyle(img.parentNode).borderRadius } : null;
}
export function growPoster(p) {
  if (!p) return;
  leave(ghost(p.src, p.r, p.radius), [{ transform: 'none', opacity: 1 }, { opacity: 0.75, offset: 0.45 }, { transform: toArtwork(p.r), opacity: 0 }], 380);
}
export function returnPoster(el) {
  const p = posterOf(el);
  if (!p) return;
  leave(ghost(p.src, p.r, p.radius), [{ transform: toArtwork(p.r), opacity: 0 }, { opacity: 0.8, offset: 0.55 }, { transform: 'none', opacity: 1 }], 320);
}

const bars = new Map(); // what was last seen of each title
/** A progress bar goes from where it was to where it is now, once. `key` says whose it is. */
export function catchUp(bar, key, pct) {
  const was = bars.get(key);
  if (bars.size > 3000) bars.clear();
  bars.set(key, pct);
  if (was == null || !(pct > was + 0.5)) return;
  requestAnimationFrame(() => move(bar, [{ transform: `scaleX(${was / pct})` }, { transform: 'none' }], 700, { delay: 250, fill: 'backwards' }));
}

/** A button that has just done its job: the new icon draws itself from left to right and the button gives a little */
export function answered(btn) {
  if (!btn) return;
  move(btn, [{ transform: 'none' }, { transform: 'scale(.9)' }, { transform: 'scale(1.07)' }, { transform: 'none' }], 320);
  move(btn.querySelector('svg'), [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 300, { delay: 60, fill: 'backwards' });
}
/** Stars light up one after another */
export function starsUp(stars, n) {
  stars.slice(0, n).forEach((s, i) => move(s.querySelector('svg') || s, [{ transform: 'scale(.5)', opacity: 0.3 }, { transform: 'scale(1.2)', opacity: 1 }, { transform: 'none', opacity: 1 }], 240, { delay: i * 50, fill: 'backwards' }));
}

/** Where a tab is inside its row of tabs, also when the row has been scrolled sideways or the page is scaled (TVs) */
export function spot(group, el) {
  const g = group.getBoundingClientRect(); const r = el.getBoundingClientRect();
  const k = g.width / group.offsetWidth || 1;
  return { left: (r.left - g.left) / k - group.clientLeft + group.scrollLeft, width: r.width / k };
}
/** The highlight glides from the tab that had it (`from`, a spot()) to the one that has it now. It lies behind the words. */
export function slideTo(group, to, from) {
  const had = group._slide;
  if (had) { from = had.at(); had.end(); }
  if (still() || !to.animate || !to.offsetWidth) return;
  const at = spot(group, to);
  if (Math.abs(at.left - from.left) < 1) return;
  const cs = getComputedStyle(to);
  const pill = document.createElement('i');
  pill.className = 'tab-slide';
  pill.setAttribute('aria-hidden', 'true');
  pill.style.cssText = `position:absolute;z-index:-1;pointer-events:none;box-sizing:border-box;left:${at.left}px;width:${at.width}px;height:${to.offsetHeight}px;border-radius:${cs.borderTopLeftRadius}`;
  pill.style.backgroundColor = cs.backgroundColor;
  pill.style.backgroundImage = cs.backgroundImage;
  pill.style.boxShadow = cs.boxShadow;
  const was = [group.style.position, group.style.zIndex];
  if (getComputedStyle(group).position === 'static') group.style.position = 'relative';
  if (getComputedStyle(group).zIndex === 'auto') group.style.zIndex = '0'; // so "behind the words" isn't behind the whole row
  const g = group.getBoundingClientRect();
  pill.style.top = `${(to.getBoundingClientRect().top - g.top) / (g.width / group.offsetWidth || 1) - group.clientTop}px`;
  to.classList.add('sliding');
  group.prepend(pill);
  const a = pill.animate([{ left: `${from.left}px`, width: `${from.width}px` }, { left: `${at.left}px`, width: `${at.width}px` }], { duration: 260, easing: EASE });
  const me = {
    at: () => spot(group, pill),
    end: () => { if (group._slide !== me) return; group._slide = null; clearTimeout(me.t); a.onfinish = null; pill.remove(); to.classList.remove('sliding'); [group.style.position, group.style.zIndex] = was; },
  };
  me.t = setTimeout(() => me.end(), 340);
  a.onfinish = () => me.end();
  group._slide = me;
}

/** A line that's going away fades out, and the ones below it close the gap. Then `done`, once. */
export function closeGap(el, done = () => {}) {
  const r = el.isConnected && el.getBoundingClientRect();
  if (!r || still() || !el.animate || !r.height || r.bottom < 0 || r.top > window.innerHeight) { el.remove(); done(); return; }
  const cs = getComputedStyle(el);
  const full = { height: `${r.height}px`, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom, borderTopWidth: cs.borderTopWidth, borderBottomWidth: cs.borderBottomWidth };
  const none = {};
  for (const k of Object.keys(full)) none[k] = '0px';
  el.style.overflow = 'hidden';
  el.style.minHeight = '0';
  el.dataset.leaving = '';
  const a = move(el, [{ ...full, opacity: 1, transform: 'none' }, { ...full, opacity: 0, transform: 'translateX(16px)', offset: 0.4 }, { ...none, opacity: 0, transform: 'translateX(16px)' }], 400, { fill: 'forwards', easing: 'linear' });
  el.style.pointerEvents = 'none';
  el.setAttribute('aria-hidden', 'true');
  let gone = false;
  const end = () => { if (!gone) { gone = true; el.remove(); done(); } };
  a.onfinish = end;
  setTimeout(end, 480);
}

/** Does `fn`, which makes `el` taller or shorter, and lets it grow or shrink to its new height, with the rest of the page along */
export function grow(el, fn) {
  const had = el._grow;
  const from = el.getBoundingClientRect().height;
  if (had) had();
  fn();
  const to = el.getBoundingClientRect().height;
  if (Math.abs(to - from) < 2 || still() || !el.animate) return;
  const was = [el.style.overflow, el.style.maxHeight];
  // `clip` lets shadows out at the sides. A browser that doesn't know it gets `hidden`.
  el.style.overflow = 'hidden';
  el.style.overflow = 'visible clip';
  el.style.maxHeight = 'none';
  const a = move(el, [{ height: `${from}px` }, { height: `${to}px` }], 280);
  const end = () => { if (el._grow !== end) return; el._grow = null; clearTimeout(t); if (a) a.cancel(); [el.style.overflow, el.style.maxHeight] = was; };
  const t = setTimeout(end, 360);
  el._grow = end;
  if (a) a.onfinish = end;
}
/** The same for a <details>: it stays open until it has finished closing */
export function growDetails(det) {
  if (still() || !det.animate) return false;
  if (det._grow) det._grow();
  const open = !det.open;
  if (open) { grow(det, () => { det.open = true; }); return true; }
  det.open = false;
  const to = det.getBoundingClientRect().height;
  det.open = true;
  const from = det.getBoundingClientRect().height;
  const was = det.style.overflow;
  det.style.overflow = 'hidden';
  det.style.overflow = 'visible clip';
  det.classList.add('closing');
  const a = move(det, [{ height: `${from}px` }, { height: `${to}px` }], 240, { fill: 'forwards' });
  if (!a) { det.open = false; det.style.overflow = was; det.classList.remove('closing'); return true; }
  const end = () => { if (det._grow !== end) return; det._grow = null; clearTimeout(t); det.open = false; a.cancel(); det.style.overflow = was; det.classList.remove('closing'); };
  const t = setTimeout(end, 320);
  det._grow = end;
  a.onfinish = end;
  return true;
}

/** A cover travels from where it was (`p`, a posterOf()) to its place on the page that has just been drawn */
export function carry(p, el) {
  if (!p || !el || still() || !el.animate) return;
  const to = el.getBoundingClientRect();
  if (!onScreen(to)) return;
  const k = p.r.width / to.width;
  const radius = getComputedStyle(el).borderTopLeftRadius;
  const g = ghost(p.src, to, radius);
  g.style.transformOrigin = '0 0';
  el.style.visibility = 'hidden';
  const a = g.animate([{ transform: `translate(${p.r.left - to.left}px, ${p.r.top - to.top}px) scale(${k})`, borderRadius: `${(parseFloat(p.radius) || 0) / k}px` }, { transform: 'none', borderRadius: radius }], { duration: 340, easing: EASE });
  let gone = false;
  const end = () => { if (!gone) { gone = true; el.style.visibility = ''; g.remove(); } };
  // The bigger picture may still be loading: the one that travelled stays until it's there
  const landed = () => { const img = el.querySelector('img'); if (!img || img.complete) end(); else { img.addEventListener('load', end, { once: true }); img.addEventListener('error', end, { once: true }); setTimeout(end, 1500); } };
  a.onfinish = landed;
  setTimeout(landed, 420);
}

/** A light or plug that has just changed: its switch slides over, and the color spreads out from it and settles into the edge */
export function glow(tile, sw, on) {
  if (still() || !tile.animate) return;
  const knob = sw.firstElementChild;
  const [now, bg, dot] = [getComputedStyle(tile).boxShadow, getComputedStyle(sw).backgroundColor, getComputedStyle(knob).backgroundColor];
  const btn = sw.closest('button');
  // What it looked like a moment ago, read from the same styles. These two have a transition, which would answer halfway.
  sw.style.transition = knob.style.transition = 'none';
  const left = getComputedStyle(knob).left;
  tile.classList.toggle('on', !on); btn.setAttribute('aria-pressed', String(!on));
  const [was, bg0, dot0, left0] = [getComputedStyle(tile).boxShadow, getComputedStyle(sw).backgroundColor, getComputedStyle(knob).backgroundColor, getComputedStyle(knob).left];
  tile.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on));
  void getComputedStyle(knob).left;
  sw.style.transition = knob.style.transition = '';
  move(tile, [{ boxShadow: was }, { boxShadow: now }], on ? 420 : 260);
  move(sw, [{ backgroundColor: bg0 }, { backgroundColor: bg }], 220);
  move(knob, [{ left: left0, backgroundColor: dot0 }, { left, backgroundColor: dot }], 220);
  if (!on) return;
  const t = tile.getBoundingClientRect(); const s = sw.getBoundingClientRect();
  const at = `${s.left + s.width / 2 - t.left}px ${s.top + s.height / 2 - t.top}px`;
  const w = document.createElement('i');
  w.className = 'ha-wash';
  w.setAttribute('aria-hidden', 'true');
  w.style.setProperty('--at', at);
  tile.append(w);
  leave(w, [{ clipPath: `circle(8px at ${at})`, opacity: 1 }, { clipPath: `circle(${Math.ceil(t.width + t.height)}px at ${at})`, opacity: 0.9, offset: 0.5 }, { clipPath: `circle(${Math.ceil(t.width + t.height)}px at ${at})`, opacity: 0 }], 700);
}

/** One short swing, for something new */
export function ring(bell, count) {
  const svg = bell.querySelector('svg');
  if (svg) svg.style.transformOrigin = '50% 12%';
  move(svg, [{ transform: 'none' }, { transform: 'rotate(14deg)' }, { transform: 'rotate(-11deg)' }, { transform: 'rotate(6deg)' }, { transform: 'none' }], 620, { easing: 'ease-in-out' });
  move(count, [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1.18)' }, { opacity: 1, transform: 'none' }], 280);
}
