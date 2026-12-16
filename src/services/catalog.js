// The services SignalBox can connect to, what each one needs, and where people find it.
// Connection details are entered in Settings → Services and kept in the config volume.

import * as store from '../store.js';
import { trimUrl, UpstreamError } from '../util.js';

export const CATALOG = [
  { id: 'radarr', name: 'Radarr', category: 'Library', port: 7878, auth: 'key', keyLabel: 'API key', where: 'Radarr → Settings → General → Security → API Key', does: 'Movie requests, download progress, release dates' },
  { id: 'sonarr', name: 'Sonarr', category: 'Library', port: 8989, auth: 'key', keyLabel: 'API key', where: 'Sonarr → Settings → General → Security → API Key', does: 'Show requests, episodes ready, airing dates' },
  { id: 'sabnzbd', name: 'SABnzbd', category: 'Downloads', port: 8080, auth: 'key', keyLabel: 'API key', where: 'SABnzbd → Config → General → Security → API Key (not the NZB key)', does: 'Usenet queue, speed, pause and resume' },
  { id: 'qbittorrent', name: 'qBittorrent', category: 'Downloads', port: 8080, auth: 'login', keyLabel: 'Password', where: 'The Web UI username and password (Tools → Options → Web UI). Leave both blank if your SignalBox address is on its bypass list.', does: 'Torrent queue, speed, pause and resume' },
  { id: 'jellyfin', name: 'Jellyfin', category: 'Watch', port: 8096, auth: 'key', keyLabel: 'API key', where: 'Jellyfin → Dashboard → API Keys → +', does: 'Now playing, recently added, posters' },
  { id: 'plex', name: 'Plex', category: 'Watch', port: 32400, auth: 'key', keyLabel: 'Plex token', where: 'Open any item in Plex → ⋯ → Get Info → View XML; the token is the X-Plex-Token at the end of the address', does: 'Now playing, recently added, posters' },
  { id: 'audiobookshelf', name: 'Audiobookshelf', category: 'Books', port: 13378, auth: 'key', keyLabel: 'API token', where: 'Audiobookshelf → Settings → API Keys → Add (or Users → your user → API token on older versions)', does: 'Continue listening, recently added books, covers' },
];

export const byId = (id) => CATALOG.find((c) => c.id === id) || null;

/** The saved connection for a service, or null when it isn't set up (or is switched off). */
export function svc(id) {
  const s = store.get().services[id];
  return s && s.url && s.enabled !== false ? s : null;
}

export function need(id) {
  const s = svc(id);
  if (!s) throw new UpstreamError(`${byId(id).name} isn't connected yet. An admin can add it in Settings → Services.`, 400);
  return s;
}

/** What the browser may see: never the key or password, only whether one is saved. */
export function listForAdmin() {
  const saved = store.get().services;
  return CATALOG.map((c) => {
    const s = saved[c.id];
    return {
      ...c,
      connected: !!(s && s.url),
      enabled: !!(s && s.url && s.enabled !== false),
      url: (s && s.url) || '',
      publicUrl: (s && s.publicUrl) || '',
      username: (s && s.username) || '',
      hasSecret: !!(s && (s.key || s.password)),
      version: (s && s.version) || '',
    };
  });
}

export function cleanUrl(u) {
  let url = String(u || '').trim();
  if (!url) throw new UpstreamError('Enter the address, like http://192.168.1.20:7878', 400);
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  let parsed;
  try { parsed = new URL(url); } catch { throw new UpstreamError('That address doesn\'t look right', 400); }
  if (parsed.username || parsed.password) throw new UpstreamError('Put the username and password in their own boxes, not in the address', 400);
  if (parsed.search || parsed.hash) throw new UpstreamError('Leave anything after ? or # off the address', 400);
  return trimUrl(`${parsed.protocol}//${parsed.host}${parsed.pathname}`);
}

/** Where a person opens a service's own page: its home address, and the one that works away from home (optional). */
export function links(id) {
  const s = svc(id);
  if (!s) return null;
  const web = (u) => (u && /^https?:\/\//.test(u) ? u.replace(/\/+$/, '') : '');
  return { local: web(s.url), remote: web(s.publicUrl) };
}
