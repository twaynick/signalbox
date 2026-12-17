// The services SignalBox can connect to, what each one needs, and where people find it.
// Connection details are entered in Settings → Services and kept in the config volume.

import * as store from '../store.js';
import { trimUrl, UpstreamError } from '../util.js';

export const CATALOG = [
  { id: 'radarr', name: 'Radarr', category: 'Library', port: 7878, auth: 'key', keyLabel: 'API key', where: 'Radarr → Settings → General → Security → API Key', does: 'Movie requests, download progress, release dates' },
  { id: 'sonarr', name: 'Sonarr', category: 'Library', port: 8989, auth: 'key', keyLabel: 'API key', where: 'Sonarr → Settings → General → Security → API Key', does: 'Show requests, episodes ready, airing dates' },
  { id: 'prowlarr', name: 'Prowlarr', category: 'Library', port: 9696, auth: 'key', keyLabel: 'API key', where: 'Prowlarr → Settings → General → Security → API Key', does: 'Indexer health, failing indexers, searches and grabs today' },
  { id: 'bazarr', name: 'Bazarr', category: 'Library', port: 6767, auth: 'key', keyLabel: 'API key', where: 'Bazarr → Settings → General → Security → API Key', does: 'Missing subtitles, subtitles on movie and episode pages, Find subtitles' },
  { id: 'sabnzbd', name: 'SABnzbd', category: 'Downloads', port: 8080, auth: 'key', keyLabel: 'API key', where: 'SABnzbd → Config → General → Security → API Key (not the NZB key)', does: 'Usenet queue, speed, pause and resume' },
  { id: 'qbittorrent', name: 'qBittorrent', category: 'Downloads', port: 8080, auth: 'login', keyLabel: 'Password', where: 'The Web UI username and password (Tools → Options → Web UI). Leave both blank if your SignalBox address is on its bypass list.', does: 'Torrent queue, speed, pause and resume' },
  { id: 'nzbget', name: 'NZBGet', category: 'Downloads', port: 6789, auth: 'login', keyLabel: 'Password', where: 'NZBGet → Settings → Security: ControlUsername and ControlPassword (or the RestrictedUsername and RestrictedPassword pair)', does: 'Usenet queue, speed, unpacking, pause and resume' },
  { id: 'transmission', name: 'Transmission', category: 'Downloads', port: 9091, auth: 'login', keyLabel: 'Password', where: 'Transmission\'s RPC username and password (settings.json rpc-username / rpc-password). Leave both blank if it doesn\'t ask for one.', does: 'Torrent queue, speed, pause and resume' },
  { id: 'deluge', name: 'Deluge', category: 'Downloads', port: 8112, auth: 'login', noUser: true, keyLabel: 'Password', where: 'The Deluge Web UI password (Preferences → Interface → Password). Use the Web UI\'s address, usually port 8112.', does: 'Torrent queue, speed, pause and resume' },
  { id: 'jellyfin', name: 'Jellyfin', category: 'Watch', port: 8096, auth: 'key', keyLabel: 'API key', where: 'Jellyfin → Dashboard → API Keys → +', does: 'Now playing, recently added, posters' },
  { id: 'plex', name: 'Plex', category: 'Watch', port: 32400, auth: 'key', keyLabel: 'Plex token', where: 'Open any item in Plex → ⋯ → Get Info → View XML; the token is the X-Plex-Token at the end of the address', does: 'Now playing, recently added, posters' },
  { id: 'emby', name: 'Emby', category: 'Watch', port: 8096, auth: 'key', keyLabel: 'API key', where: 'Emby → Settings → Advanced → API Keys → New API Key', does: 'Now playing, recently added, posters' },
  { id: 'tautulli', name: 'Tautulli', category: 'Watch', port: 8181, auth: 'key', keyLabel: 'API key', where: 'Tautulli → Settings → Web Interface → API (turn it on, then copy the key)', does: 'Plex plays this week, who watched most, recent history' },
  { id: 'audiobookshelf', name: 'Audiobookshelf', category: 'Books', port: 13378, auth: 'key', keyLabel: 'API token', where: 'Audiobookshelf → Settings → API Keys → Add (or Users → your user → API token on older versions)', does: 'Continue listening, recently added books, covers' },
  { id: 'lidarr', name: 'Lidarr', category: 'Music', port: 8686, auth: 'key', keyLabel: 'API key', where: 'Lidarr → Settings → General → Security → API Key', does: 'Artists and albums, missing albums, new releases, downloads importing' },
  { id: 'navidrome', name: 'Navidrome', category: 'Music', port: 4533, auth: 'login', keyLabel: 'Password', where: 'Your Navidrome username and password (an admin sees everyone\'s Now playing)', does: 'Now playing, newest albums' },
  { id: 'seerr', name: 'Seerr', category: 'Requests', port: 5055, auth: 'key', keyLabel: 'API key', where: 'Seerr (or Overseerr / Jellyseerr) → Settings → General → API Key', does: 'Its requests on the Requests page, approve or decline them there' },
  { id: 'pulsarr', name: 'Pulsarr', category: 'Requests', port: 3003, auth: 'key', keyLabel: 'API key', where: 'Pulsarr → System → API keys → Create key', does: 'Plex watchlists on My list, its requests and approvals on the Requests page' },
  { id: 'immich', name: 'Immich', category: 'Photos', port: 2283, auth: 'key', keyLabel: 'API key', where: 'Immich → your avatar → Account Settings → API Keys → New API Key (as an admin; "All" permissions, or at least server.statistics, server.storage, queue.read, asset.read and asset.view)', does: 'Photos and videos, storage, background jobs, latest uploads' },
  { id: 'pihole', name: 'Pi-hole', category: 'Network', port: 80, auth: 'login', noUser: true, keyLabel: 'Password', where: 'Your Pi-hole web password, or better an app password (Settings → Web interface / API → Configure app password). Pi-hole 6 or newer.', does: 'Queries and ads blocked, pause blocking' },
  { id: 'adguard', name: 'AdGuard Home', category: 'Network', port: 3000, auth: 'login', keyLabel: 'Password', where: 'The username and password you sign in to AdGuard Home with', does: 'Queries and ads blocked, pause blocking' },
  { id: 'uptimekuma', name: 'Uptime Kuma', category: 'Monitoring', port: 3001, auth: 'key', keyLabel: 'API key', where: 'Uptime Kuma → Settings → API Keys → Add API Key', does: 'Which monitors are up or down, response times, 24-hour uptime, certificates about to expire' },
  { id: 'proxmox', name: 'Proxmox VE', category: 'Servers', port: 8006, auth: 'key', keyLabel: 'API token', where: 'Datacenter → Permissions → API Tokens → Add. Paste it as user@realm!tokenname=secret (like root@pam!signalbox=1234abcd-…). It needs the PVEAuditor role to read, plus VM.PowerMgmt to start and stop, and Sys.Console + VM.Console for terminals. Use https://…:8006; a self-signed certificate is trusted the first time you save.', does: 'Node CPU and memory, VMs and containers, start / shut down / reboot, node and container terminals', consoleLogin: true },
  { id: 'docker', name: 'Docker', category: 'Servers', port: 2375, auth: 'none', keyLabel: '', where: 'No key: point SignalBox at a Docker socket proxy (tecnativa/docker-socket-proxy or linuxserver/socket-proxy) with CONTAINERS=1 and VERSION=1, and POST=1 if you want the Start / Stop / Restart buttons. Never expose the raw Docker socket.', does: 'Every container, running or not, health, start / stop / restart' },
  { id: 'portainer', name: 'Portainer', category: 'Servers', port: 9443, auth: 'key', keyLabel: 'Access token', where: 'Portainer → your user (top right) → My account → Access tokens → Add access token', does: 'Containers in every Docker environment, start / stop / restart' },
  { id: 'homeassistant', name: 'Home Assistant', category: 'Home', port: 8123, auth: 'key', keyLabel: 'Long-lived access token', where: 'Home Assistant → your profile (bottom left) → Security → Long-lived access tokens → Create token', does: 'Lights (on, off, dim), locks, garage doors, thermostat, camera snapshots' },
  { id: 'paperless', name: 'Paperless-ngx', category: 'Everyday', port: 8000, auth: 'key', keyLabel: 'API token', where: 'Paperless-ngx → your profile (top right) → My Profile → API Auth Token (generate one)', does: 'Documents, inbox count, latest documents' },
  { id: 'speedtest', name: 'Speedtest Tracker', category: 'Monitoring', port: 8080, auth: 'key', keyLabel: 'API token', where: 'Speedtest Tracker → API Tokens → Create (abilities: Read results, plus Run speedtest for the button). Version 1.0 or newer.', does: 'Latest download, upload and ping, recent tests, run a test' },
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
      ...(c.consoleLogin ? { consoleUser: (s && s.consoleUser) || '', hasConsolePassword: !!(s && s.consolePassword) } : {}),
      hasSecret: !!(s && (s.key || s.password)) || c.auth === 'none',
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
