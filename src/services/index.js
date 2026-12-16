// Connecting services: test before saving, save, remove, and a health check for the dashboard.

import * as store from '../store.js';
import { CATALOG, byId, cleanUrl, links, svc } from './catalog.js';
import * as arr from './arr.js';
import * as downloads from './downloads.js';
import * as media from './media.js';
import { cached, UpstreamError } from '../util.js';
import * as library from '../library.js';
import * as books from '../books.js';

const TESTS = {
  radarr: (c) => arr.test('movie', c),
  sonarr: (c) => arr.test('show', c),
  sabnzbd: downloads.testSab,
  qbittorrent: downloads.testQb,
  jellyfin: media.testJellyfin,
  plex: media.testPlex,
  audiobookshelf: media.testAbs,
};

export function clearAllCaches() {
  arr.clearCaches();
  downloads.clearCaches();
  media.clearCaches();
  library.clearCaches();
  books.clearCaches();
  health.clear();
}

/** The connection the form describes. A blank secret means "keep the one already saved". */
function fromForm(id, body) {
  const def = byId(id);
  if (!def) throw new UpstreamError('Unknown service', 404);
  const saved = store.get().services[id] || {};
  const url = cleanUrl(body.url);
  const sameHost = saved.url === url;
  const conn = { url };
  // Optional: the address that works away from home (through a reverse proxy), for "Open" links only.
  // SignalBox itself never calls it.
  conn.publicUrl = String(body.publicUrl || '').trim() ? cleanUrl(body.publicUrl) : '';
  if (def.auth === 'login') {
    conn.username = String(body.username || '').slice(0, 100);
    conn.password = body.password ? String(body.password).slice(0, 200) : (sameHost ? saved.password || '' : '');
  } else {
    conn.key = body.key ? String(body.key).trim().slice(0, 300) : (sameHost ? saved.key || '' : '');
    if (!conn.key) throw new UpstreamError(`Enter the ${def.keyLabel}`, 400);
  }
  return conn;
}

/** A failed test is a problem with what was typed, not with SignalBox: answer 400 with the reason. */
async function attempt(id, conn) {
  try {
    return await TESTS[id](conn);
  } catch (err) {
    throw new UpstreamError(err.message, 400, err.detail);
  }
}

export async function test(id, body) {
  const conn = fromForm(id, body);
  const t0 = Date.now();
  const out = await attempt(id, conn);
  return { ok: true, ms: Date.now() - t0, ...out };
}

export async function save(id, body) {
  const conn = fromForm(id, body);
  const out = await attempt(id, conn); // never save something that doesn't answer
  store.get().services[id] = { ...conn, enabled: true, version: out.version || '', savedAt: Date.now() };
  store.saveNow();
  clearAllCaches();
  return { ok: true, ...out, url: conn.url, publicUrl: conn.publicUrl || '' };
}

export function remove(id) {
  if (!byId(id)) throw new UpstreamError('Unknown service', 404);
  delete store.get().services[id];
  store.saveNow();
  clearAllCaches();
  return { ok: true };
}

/** Which services are connected (no secrets), for every signed-in person. */
export const connected = () => Object.fromEntries(CATALOG.map((c) => [c.id, !!svc(c.id)]));

export const health = cached(30000, async () => {
  const list = CATALOG.filter((c) => svc(c.id));
  const results = await Promise.all(list.map(async (c) => {
    const t0 = Date.now();
    try {
      await TESTS[c.id](svc(c.id));
      return { id: c.id, name: c.name, category: c.category, up: true, ms: Date.now() - t0, links: links(c.id) };
    } catch (err) {
      return { id: c.id, name: c.name, category: c.category, up: false, ms: Date.now() - t0, error: err.message, links: links(c.id) };
    }
  }));
  return { at: Date.now(), services: results, up: results.filter((r) => r.up).length, total: results.length };
});
