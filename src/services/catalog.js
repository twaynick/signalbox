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
  { id: 'rtorrent', name: 'rTorrent', logo: 'rutorrent', category: 'Downloads', port: 8000, auth: 'login', keyLabel: 'Password', optionalLogin: true, where: 'The address of rTorrent\'s XML-RPC endpoint, usually …/RPC2 on the web server in front of it (ruTorrent setups have one). Add the username and password if that web server asks for one.', does: 'Torrent queue, speed, pause and resume' },
  { id: 'jellyfin', name: 'Jellyfin', category: 'Watch', port: 8096, auth: 'key', keyLabel: 'API key', where: 'Jellyfin → Dashboard → API Keys → +', does: 'Now playing, recently added, posters' },
  { id: 'plex', name: 'Plex', category: 'Watch', port: 32400, auth: 'key', keyLabel: 'Plex token', where: 'Open any item in Plex → ⋯ → Get Info → View XML; the token is the X-Plex-Token at the end of the address', does: 'Now playing, recently added, posters' },
  { id: 'emby', name: 'Emby', category: 'Watch', port: 8096, auth: 'key', keyLabel: 'API key', where: 'Emby → Settings → Advanced → API Keys → New API Key', does: 'Now playing, recently added, posters' },
  { id: 'tautulli', name: 'Tautulli', category: 'Watch', port: 8181, auth: 'key', keyLabel: 'API key', where: 'Tautulli → Settings → Web Interface → API (turn it on, then copy the key)', does: 'Plex plays this week, who watched most, recent history' },
  { id: 'audiobookshelf', name: 'Audiobookshelf', category: 'Books', port: 13378, auth: 'key', keyLabel: 'API token', where: 'Audiobookshelf → Settings → API Keys → Add (or Users → your user → API token on older versions)', does: 'Continue listening, recently added books, covers' },
  { id: 'kavita', name: 'Kavita', category: 'Books', port: 5000, auth: 'key', keyLabel: 'API key', where: 'Kavita → your user (top right) → User settings → API Key (older versions) or Auth Keys. An admin\'s key also shows library totals.', does: 'Continue reading, recently added series, library totals' },
  { id: 'komga', name: 'Komga', category: 'Books', port: 25600, auth: 'key', keyLabel: 'API key', where: 'Komga → your account (top right) → API Keys → Generate. Komga 1.13 or newer.', does: 'Continue reading, recently added series, library totals' },
  { id: 'grimmory', name: 'Grimmory (BookLore)', logo: 'booklore', category: 'Books', port: 6060, auth: 'login', keyLabel: 'Password', where: 'The username and password you sign in to Grimmory (or BookLore) with. Accounts that sign in only through OIDC can\'t be used; make a local user.', does: 'Continue reading, recently added books, library size' },
  { id: 'bookorbit', name: 'BookOrbit', category: 'Books', port: 3000, auth: 'key', keyLabel: 'API key', where: 'BookOrbit → Settings → You → API keys → Create (Read access is enough). It starts with bok_.', does: 'Continue reading and listening, recently added, library totals' },
  { id: 'calibreweb', name: 'Calibre-Web', logo: 'calibre-web', category: 'Books', port: 8083, auth: 'login', keyLabel: 'Password', optionalLogin: true, where: 'The username and password you sign in to Calibre-Web with (Calibre-Web Automated works too). Leave both empty if anonymous browsing is on.', does: 'Recently added books, library totals' },
  { id: 'lidarr', name: 'Lidarr', category: 'Music', port: 8686, auth: 'key', keyLabel: 'API key', where: 'Lidarr → Settings → General → Security → API Key', does: 'Artists and albums, missing albums, new releases, downloads importing' },
  { id: 'navidrome', name: 'Navidrome', category: 'Music', port: 4533, auth: 'login', keyLabel: 'Password', where: 'Your Navidrome username and password (an admin sees everyone\'s Now playing)', does: 'Now playing, newest albums' },
  { id: 'seerr', name: 'Seerr', category: 'Requests', port: 5055, auth: 'key', keyLabel: 'API key', where: 'Seerr (or Overseerr / Jellyseerr) → Settings → General → API Key', does: 'Its requests on the Requests page, approve or decline them there' },
  { id: 'pulsarr', name: 'Pulsarr', category: 'Requests', port: 3003, auth: 'key', keyLabel: 'API key', where: 'Pulsarr → System → API keys → Create key', does: 'Plex watchlists on My list, its requests and approvals on the Requests page' },
  { id: 'immich', name: 'Immich', category: 'Photos', port: 2283, auth: 'key', keyLabel: 'API key', where: 'Immich → your avatar → Account Settings → API Keys → New API Key (as an admin; "All" permissions, or at least server.statistics, server.storage, queue.read, asset.read and asset.view)', does: 'Photos and videos, storage, background jobs, latest uploads' },
  { id: 'pihole', logo: 'pi-hole', name: 'Pi-hole', category: 'Network', port: 80, auth: 'login', noUser: true, keyLabel: 'Password', where: 'Your Pi-hole web password, or better an app password (Settings → Web interface / API → Configure app password). Pi-hole 6 or newer.', does: 'Queries and ads blocked, pause blocking' },
  { id: 'adguard', logo: 'adguard-home', name: 'AdGuard Home', category: 'Network', port: 3000, auth: 'login', keyLabel: 'Password', where: 'The username and password you sign in to AdGuard Home with', does: 'Queries and ads blocked, pause blocking' },
  { id: 'uptimekuma', logo: 'uptime-kuma', name: 'Uptime Kuma', category: 'Monitoring', port: 3001, auth: 'key', keyLabel: 'API key', where: 'Uptime Kuma → Settings → API Keys → Add API Key', does: 'Which monitors are up or down, response times, 24-hour uptime, certificates about to expire' },
  { id: 'proxmox', name: 'Proxmox VE', category: 'Servers', port: 8006, auth: 'key', keyLabel: 'API token', where: 'Datacenter → Permissions → API Tokens → Add. Paste it as user@realm!tokenname=secret (like root@pam!signalbox=1234abcd-…). It needs the PVEAuditor role to read, plus VM.PowerMgmt to start and stop, and Sys.Console + VM.Console for terminals. Use https://…:8006; a self-signed certificate is trusted the first time you save.', does: 'Node CPU and memory, VMs and containers, start / shut down / reboot, node and container terminals', consoleLogin: true },
  { id: 'docker', name: 'Docker', category: 'Servers', port: 2375, auth: 'none', keyLabel: '', where: 'No key: point SignalBox at a Docker socket proxy (tecnativa/docker-socket-proxy or linuxserver/socket-proxy) with CONTAINERS=1 and VERSION=1, plus ALLOW_START=1, ALLOW_STOP=1 and ALLOW_RESTARTS=1 if you want the Start / Stop / Restart buttons. Never expose the raw Docker socket.', does: 'Every container, running or not, health, start / stop / restart' },
  { id: 'portainer', name: 'Portainer', category: 'Servers', port: 9443, auth: 'key', keyLabel: 'Access token', where: 'Portainer → your user (top right) → My account → Access tokens → Add access token', does: 'Containers in every Docker environment, start / stop / restart' },
  { id: 'homeassistant', logo: 'home-assistant', name: 'Home Assistant', category: 'Home', port: 8123, auth: 'key', keyLabel: 'Long-lived access token', where: 'Home Assistant → your profile (bottom left) → Security → Long-lived access tokens → Create token', does: 'Lights (on, off, dim), locks, garage doors, thermostat, camera snapshots' },
  { id: 'paperless', name: 'Paperless-ngx', category: 'Everyday', port: 8000, auth: 'key', keyLabel: 'API token', where: 'Paperless-ngx → your profile (top right) → My Profile → API Auth Token (generate one)', does: 'Documents, inbox count, latest documents' },
  { id: 'glances', name: 'Glances', category: 'Monitoring', port: 61208, auth: 'login', keyLabel: 'Password', optionalLogin: true, where: 'Run Glances in web server mode (glances -w, or the nicolargo/glances image with GLANCES_OPT=-w). Leave username and password empty unless you started it with --password (the username is then "glances"). Glances 4 or newer.', does: 'CPU, memory, disks, load, uptime and temperature of that machine' },
  { id: 'beszel', name: 'Beszel', category: 'Monitoring', port: 8090, auth: 'login', keyLabel: 'Password', userLabel: 'Email', where: 'The email and password you sign in to Beszel with. A separate read-only Beszel user works too; it sees the systems shared with it.', does: 'Every system Beszel watches: up or down, CPU, memory, disk, load, temperature, pending updates' },
  { id: 'syncthing', name: 'Syncthing', category: 'Files', port: 8384, auth: 'key', keyLabel: 'API key', where: 'Syncthing web GUI → Actions → Settings → General → API Key', does: 'Folders in sync or not, connected devices, rescan all' },
  { id: 'nextcloud', name: 'Nextcloud', category: 'Files', port: 443, auth: 'login', keyLabel: 'App password', where: 'An admin user and an app password: Nextcloud → Personal settings → Security → Devices & sessions → Create new app password. Uses the built-in Server info app.', does: 'Version, free space, users, files, shares, active users, app updates' },
  { id: 'tdarr', name: 'Tdarr', category: 'Library', port: 8265, auth: 'key', keyLabel: 'API key', optionalKey: true, where: 'The Tdarr server address (usually port 8265). An API key is only needed if Tdarr\'s authentication is turned on (Tdarr → Tools → API keys); otherwise leave it empty.', does: 'Transcode and health-check queues, done, failed, space saved, what each node is working on' },
  { id: 'speedtest', logo: 'speedtest-tracker', name: 'Speedtest Tracker', category: 'Monitoring', port: 8080, auth: 'key', keyLabel: 'API token', where: 'Speedtest Tracker → API Tokens → Create (abilities: Read results, plus Run speedtest for the button). Version 1.0 or newer.', does: 'Latest download, upload and ping, recent tests, run a test' },
  { id: 'gluetun', name: 'Gluetun', category: 'Network', port: 8000, auth: 'key', keyLabel: 'API key', optionalKey: true, where: 'Gluetun\'s control server (port 8000). Give SignalBox a role with an API key: set HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE to {"auth":"apikey","apikey":"…"} (make a key with: docker run --rm qmcgaw/gluetun genkey), or add a role for GET /v1/vpn/status, /v1/publicip/ip, /v1/portforward and /v1/dns/status in its config.toml.', does: 'VPN connected or not, public IP and country, forwarded port' },
  { id: 'scrutiny', name: 'Scrutiny', category: 'Monitoring', port: 8080, auth: 'none', keyLabel: '', where: 'No key: just the address of the Scrutiny web app (usually port 8080). Its collectors on each machine keep sending the drive data.', does: 'Every drive: SMART passed or failed, temperature, age, capacity' },
  { id: 'gatus', name: 'Gatus', category: 'Monitoring', port: 8080, auth: 'login', keyLabel: 'Password', optionalLogin: true, where: 'Just the address of Gatus (usually port 8080). Leave username and password empty unless you turned on security.basic in its config; then use that username and the password (not the bcrypt hash).', does: 'Every endpoint up or down, response time, 24-hour uptime' },
  { id: 'traefik', name: 'Traefik', category: 'Network', port: 8080, auth: 'login', keyLabel: 'Password', optionalLogin: true, where: 'The address of Traefik\'s API (the dashboard, usually port 8080 with api.insecure=true, or your dashboard router). Leave username and password empty unless it\'s behind basic auth.', does: 'Routers and their domains, which ones have errors, services that are down' },
  { id: 'npm', name: 'Nginx Proxy Manager', logo: 'nginx-proxy-manager', category: 'Network', port: 81, auth: 'login', keyLabel: 'Password', userLabel: 'Email', where: 'The email and password you sign in to Nginx Proxy Manager with (the admin UI, usually port 81). A separate user works too if it can see all hosts. Accounts with two-factor sign-in can\'t be used.', does: 'Proxy hosts, which are offline or broken, certificates about to expire' },
  { id: 'frigate', name: 'Frigate', category: 'Home', port: 8971, auth: 'login', keyLabel: 'Password', optionalLogin: true, where: 'Use https://…:8971 with a Frigate username and password (a viewer account is enough); its self-signed certificate is trusted the first time you save. Or use the internal port 5000 and leave both empty, but only if that port isn\'t reachable from outside your network.', does: 'Each camera\'s latest snapshot, recent detections, detector speed, recording storage' },
  { id: 'unifi', name: 'UniFi Network', category: 'Network', port: 443, auth: 'key', keyLabel: 'API key', where: 'UniFi Network → Settings → Control Plane → Integrations → Create API key (Network 9.0 or newer). Use the console\'s https:// address, like https://192.168.1.1; its self-signed certificate is trusted the first time you save.', does: 'Gateways, switches and access points online or not, firmware updates, how many clients are on' },
  { id: 'tailscale', name: 'Tailscale', category: 'Network', port: 443, auth: 'key', keyLabel: 'OAuth client secret or API token', defaultUrl: 'https://api.tailscale.com', openUrl: 'https://login.tailscale.com/admin/machines', where: 'Tailscale admin console → Settings → Trust credentials (OAuth clients) → Generate, with the Devices → Core → Read scope. Paste the client secret (tskey-client-…); it doesn\'t expire. An API access token (tskey-api-…) works too but expires within 90 days. Leave the address as it is.', does: 'Every machine on your tailnet: online or not, its Tailscale IP, updates waiting, keys about to expire' },
  { id: 'unraid', name: 'Unraid', category: 'Servers', port: 443, auth: 'key', keyLabel: 'API key', where: 'Unraid → Settings → Management Access → API Keys → Create (the Viewer role is enough). Unraid 7.2 or newer, or the Unraid Connect plugin on older versions. Use the address you open Unraid at; a self-signed certificate is trusted the first time you save.', does: 'Array state and space, disks with errors or running hot, parity checks, containers and VMs running, unread alerts' },
  { id: 'truenas', name: 'TrueNAS', category: 'Servers', port: 443, auth: 'key', keyLabel: 'API key', where: 'TrueNAS → your user (top right) → My API Keys → Add (or Credentials → Users → API keys). Use the https:// address: TrueNAS switches off a key that\'s ever sent over plain http. A self-signed certificate is trusted the first time you save.', does: 'Pools healthy or not, space, scrubs and resilvers, apps and VMs running, active alerts' },
  { id: 'synology', name: 'Synology', logo: 'synology-dsm', category: 'Servers', port: 5001, auth: 'login', keyLabel: 'Password', where: 'A DSM administrator\'s username and password (make a separate one for SignalBox if you like). Accounts with two-step sign-in can\'t be used. Use https://…:5001; its self-signed certificate is trusted the first time you save.', does: 'Volumes healthy or not and their space, drives and their SMART status and temperature, containers running' },
  { id: 'dockge', name: 'Dockge', category: 'Servers', port: 5001, auth: 'login', keyLabel: 'Password', where: 'The username and password you sign in to Dockge with. Accounts with two-factor sign-in can\'t be used.', does: 'Every compose stack, running or not, Start / Stop / Restart' },
  { id: 'komodo', name: 'Komodo', category: 'Servers', port: 9120, auth: 'login', keyLabel: 'API secret', userLabel: 'API key', passLabel: 'API secret', where: 'Komodo → Settings → Profile → API Keys → New API Key. Paste the key and the secret (the secret is only shown once). Use the address of Komodo Core, usually port 9120.', does: 'Every stack on every server, running, stopped or unhealthy, Start / Stop / Restart' },
  { id: 'ntfy', name: 'ntfy', category: 'Everyday', port: 80, auth: 'key', keyLabel: 'Access token', optionalKey: true, fields: [{ id: 'topics', label: 'Topics to show', placeholder: 'backups, homelab', hint: 'The topics to show on the dashboard, separated by commas.', pattern: '^[-_A-Za-z0-9,\\s]+$', bad: 'Topic names can only have letters, numbers, - and _ (separate them with commas)' }, { id: 'alertTopic', label: 'Send SignalBox alerts to (optional)', placeholder: 'signalbox', hint: 'A topic for SignalBox\'s own alerts: a service going down or coming back, and requests waiting for approval. Subscribe to it in the ntfy app. Leave it empty for none.', pattern: '^[-_A-Za-z0-9]{1,64}$', bad: 'The alert topic can only have letters, numbers, - and _' }], where: 'An access token is only needed if your topics need a sign-in: ntfy web app → Account → Access tokens → Create access token (tk_…). Leave it empty for open topics.', does: 'The latest notifications on your topics, and SignalBox\'s own alerts sent to your phone' },
  { id: 'mealie', name: 'Mealie', category: 'Everyday', port: 9000, auth: 'key', keyLabel: 'API token', where: 'Mealie → your profile (bottom left) → API Tokens → Generate', does: 'This week\'s meal plan, newest recipes, how many recipes you have' },
  { id: 'freshrss', name: 'FreshRSS', category: 'Everyday', port: 80, auth: 'login', keyLabel: 'API password', passLabel: 'API password', where: 'Turn on Administration → Authentication → Allow API access, then set an API password under Profile → API management. Use your FreshRSS username and that API password (not your normal one).', does: 'Unread count, the newest unread articles' },
  { id: 'authentik', name: 'authentik', category: 'Security', port: 9000, auth: 'key', keyLabel: 'API token', where: 'authentik Admin interface → Directory → Tokens and App passwords → Create, intent API Token, for an admin user. Untick "Expiring" so it doesn\'t stop working.', does: 'Recent sign-ins, failed sign-ins in the last day, users and apps, updates' },
  { id: 'vaultwarden', name: 'Vaultwarden', category: 'Security', port: 80, auth: 'none', keyLabel: '', where: 'No key: just Vaultwarden\'s address. SignalBox only checks that it answers and which version it runs; it never sees your vault.', does: 'Up or down, and its version' },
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
      ...Object.fromEntries((c.fields || []).map((f) => [f.id, (s && s[f.id]) || ''])),
      ...(c.consoleLogin ? { consoleUser: (s && s.consoleUser) || '', hasConsolePassword: !!(s && s.consolePassword) } : {}),
      hasSecret: !!(s && (s.key || s.password)) || c.auth === 'none' || (!!(s && s.url) && !!(c.optionalKey || c.optionalLogin)),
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
  // A cloud API (Tailscale) has no page of its own: open its admin console instead
  const open = byId(id).openUrl;
  if (open) return { local: open, remote: '' };
  return { local: web(s.url), remote: web(s.publicUrl) };
}
