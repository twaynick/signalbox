// The rows on Home in the TV apps (Roku and the TV web app): each person picks which ones show, and in what order.
// Kept in their own entry in store.users, so it follows them to every TV and goes when they're removed.
//
// "Watch together" isn't one of these: it's only there while somebody is waiting, and then it's always on top.

import * as store from './store.js';
import * as services from './services/index.js';
import * as discover from './discover.js';
import { userById } from './auth.js';
import { UpstreamError } from './util.js';

const connected = (id) => () => !!services.connected()[id];

/** In the usual order. `here`: can it have anything in it on this server? */
const ROWS = [
  { id: 'continue', name: 'Continue watching', here: () => true },
  { id: 'movies', name: 'Recently added movies', here: connected('radarr') },
  { id: 'shows', name: 'Recently added shows', here: connected('sonarr') },
  { id: 'list', name: 'Watchlist', here: () => true },
  { id: 'picked', name: 'Picked for you', here: () => connected('radarr')() || connected('sonarr')() }, // from their star ratings
  { id: 'listening', name: 'Continue listening', here: connected('audiobookshelf') },
  { id: 'trending', name: 'Trending', here: () => discover.enabled() },
  { id: 'music', name: 'Recently added music', here: connected('navidrome') },
];
const USUAL = ROWS.map((r) => r.id);
const known = (list) => Array.isArray(list) && list.length <= 50 && list.every((id) => USUAL.includes(id));

const chosen = (id) => (userById(id) || {}).tvRows || null;

/** Every row in their order. One that came with a later version goes after the row it usually follows. */
function orderOf(id) {
  const order = ((chosen(id) || {}).order || []).filter((x) => USUAL.includes(x));
  if (!order.length) return [...USUAL];
  USUAL.forEach((x, i) => { if (!order.includes(x)) order.splice(i ? order.indexOf(USUAL[i - 1]) + 1 : 0, 0, x); });
  return order;
}

/** The ids to show on their Home, top to bottom. */
export function shown(id) {
  const off = (chosen(id) || {}).off || [];
  return orderOf(id).filter((x) => !off.includes(x));
}

/** For the settings: only rows this server can fill. */
export function get(user) {
  const off = (chosen(user.id) || {}).off || [];
  const rows = orderOf(user.id).map((x) => ROWS.find((r) => r.id === x)).filter((r) => r.here());
  return { rows: rows.map((r) => ({ id: r.id, name: r.name, on: !off.includes(r.id) })), custom: !!chosen(user.id) };
}

/** `order`: the rows from the settings, top to bottom. `off`: which of those are hidden. `reset`: back to the usual rows. */
export function set(user, { order, off, reset } = {}) {
  const u = userById(user.id);
  if (!u) throw new UpstreamError('Sign in again', 401);
  if (reset === true) delete u.tvRows;
  else {
    if (!known(order) || !order.length || !known(off)) throw new UpstreamError('Those rows don\'t look right', 400);
    const sent = [...new Set(order)];
    if (sent.every((x) => off.includes(x))) throw new UpstreamError('Keep at least one row on', 400);
    // Rows that weren't in the settings (Music while Navidrome is disconnected, say) keep their place and stay on or off
    const left = [...sent];
    const all = orderOf(u.id).map((x) => (sent.includes(x) ? left.shift() : x));
    const wasOff = ((u.tvRows || {}).off || []).filter((x) => USUAL.includes(x) && !sent.includes(x));
    u.tvRows = { order: all, off: [...new Set([...wasOff, ...off.filter((x) => sent.includes(x))])] };
  }
  store.save();
  return get(user);
}
