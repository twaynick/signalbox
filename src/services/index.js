// Connecting services: test before saving, save, remove, and a health check for the dashboard.

import * as store from '../store.js';
import { CATALOG, byId, cleanUrl, links, svc } from './catalog.js';
import * as arr from './arr.js';
import * as downloads from './downloads.js';
import * as media from './media.js';
import * as pulsarr from './pulsarr.js';
import * as seerr from './seerr.js';
import * as plexwatch from './plexwatch.js';
import * as synced from '../synced.js';
import * as watch from './watch.js';
import * as prowlarr from './prowlarr.js';
import * as bazarr from './bazarr.js';
import * as tautulli from './tautulli.js';
import * as clients from './clients.js';
import * as lidarr from './lidarr.js';
import * as navidrome from './navidrome.js';
import * as immich from './immich.js';
import * as immichlib from '../immichlib.js';
import * as dns from './dns.js';
import * as uptimekuma from './uptimekuma.js';
import * as proxmox from './proxmox.js';
import * as homeassistant from './homeassistant.js';
import * as containers from './containers.js';
import * as paperless from './paperless.js';
import * as speedtest from './speedtest.js';
import * as hosts from './hosts.js';
import * as syncthing from './syncthing.js';
import * as tdarr from './tdarr.js';
import * as nextcloud from './nextcloud.js';
import * as gluetun from './gluetun.js';
import * as scrutiny from './scrutiny.js';
import * as gatus from './gatus.js';
import * as proxies from './proxies.js';
import * as vaultwarden from './vaultwarden.js';
import * as readers from './readers.js';
import * as frigate from './frigate.js';
import * as unifi from './unifi.js';
import * as nas from './nas.js';
import * as tailscale from './tailscale.js';
import * as stacks from './stacks.js';
import * as ntfy from './ntfy.js';
import * as mealie from './mealie.js';
import * as freshrss from './freshrss.js';
import * as authentik from './authentik.js';
import * as media2 from './media2.js';
import * as arr2 from './arr2.js';
import * as ombi from './ombi.js';
import * as jd from './jdownloader.js';
import * as files from './files.js';
import * as network2 from './network2.js';
import * as monitor2 from './monitor2.js';
import * as everyday2 from './everyday2.js';
import * as github from './github.js';
import * as trailarr from './trailarr.js';
import * as uponly from './uponly.js';
import { cached, UpstreamError } from '../util.js';
import * as library from '../library.js';
import * as recent from '../recent.js';
import * as discover from '../discover.js';
import * as collections from '../collections.js';
import * as books from '../books.js';
import * as themes from '../themes.js';

const TESTS = {
  radarr: (c) => arr.test('movie', c),
  sonarr: (c) => arr.test('show', c),
  sabnzbd: downloads.testSab,
  qbittorrent: downloads.testQb,
  jellyfin: media.testJellyfin,
  plex: media.testPlex,
  audiobookshelf: media.testAbs,
  seerr: seerr.test,
  pulsarr: pulsarr.test,
  prowlarr: prowlarr.test,
  bazarr: bazarr.test,
  emby: media.testEmby,
  tautulli: tautulli.test,
  nzbget: clients.testNzbget,
  transmission: clients.testTransmission,
  deluge: clients.testDeluge,
  lidarr: lidarr.test,
  navidrome: navidrome.test,
  immich: immich.test,
  pihole: dns.testPihole,
  adguard: dns.testAdguard,
  uptimekuma: uptimekuma.test,
  proxmox: proxmox.test,
  docker: containers.testDocker,
  portainer: containers.testPortainer,
  homeassistant: homeassistant.test,
  paperless: paperless.test,
  speedtest: speedtest.test,
  glances: hosts.testGlances,
  beszel: hosts.testBeszel,
  syncthing: syncthing.test,
  tdarr: tdarr.test,
  nextcloud: nextcloud.test,
  gluetun: gluetun.test,
  scrutiny: scrutiny.test,
  gatus: gatus.test,
  traefik: proxies.testTraefik,
  npm: proxies.testNpm,
  vaultwarden: vaultwarden.test,
  kavita: readers.testKavita,
  komga: readers.testKomga,
  grimmory: readers.testGrimmory,
  bookorbit: readers.testBookorbit,
  calibreweb: readers.testCalibreweb,
  frigate: frigate.test,
  unifi: unifi.test,
  tailscale: tailscale.test,
  unraid: nas.testUnraid,
  truenas: nas.testTruenas,
  synology: nas.testSynology,
  rtorrent: clients.testRtorrent,
  dockge: stacks.testDockge,
  komodo: stacks.testKomodo,
  ntfy: ntfy.test,
  mealie: mealie.test,
  freshrss: freshrss.test,
  authentik: authentik.test,
  kodi: media2.testKodi,
  jellystat: media2.testJellystat,
  maintainerr: media2.testMaintainerr,
  storyteller: media2.testStoryteller,
  romm: media2.testRomm,
  lazylibrarian: arr2.testLazylibrarian,
  autobrr: arr2.testAutobrr,
  ombi: ombi.test,
  jdownloader: jd.test,
  photoprism: files.testPhotoprism,
  filebrowser: files.testFilebrowser,
  seafile: files.testSeafile,
  technitium: dns.testTechnitium,
  opnsense: network2.testOpnsense,
  pfsense: network2.testPfsense,
  wgeasy: network2.testWgeasy,
  caddy: network2.testCaddy,
  cloudflared: network2.testCloudflared,
  pangolin: network2.testPangolin,
  netdata: monitor2.testNetdata,
  healthchecks: monitor2.testHealthchecks,
  crowdsec: monitor2.testCrowdsec,
  karakeep: everyday2.testKarakeep,
  linkwarden: everyday2.testLinkwarden,
  n8n: everyday2.testN8n,
  github: github.test,
  gitea: everyday2.testForge('gitea'),
  forgejo: everyday2.testForge('forgejo'),
  tandoor: everyday2.testTandoor,
  gotify: everyday2.testGotify,
  minecraft: everyday2.testMinecraft,
  trailarr: trailarr.test,
  authelia: uponly.testAuthelia,
  pocketid: uponly.testPocketid,
  actual: uponly.testActual,
  scrypted: uponly.testScrypted,
};

export function clearAllCaches() {
  arr.clearCaches();
  trailarr.clearCaches();
  downloads.clearCaches();
  media.clearCaches();
  recent.clearCaches();
  library.clearCaches();
  collections.clearCaches();
  books.clearCaches();
  themes.clear();
  synced.clearCaches();
  watch.clearCaches();
  discover.clearCaches();
  prowlarr.clearCaches();
  bazarr.clearCaches();
  tautulli.clearCaches();
  lidarr.clearCaches();
  navidrome.clearCaches();
  immich.clearCaches();
  immichlib.clearCaches();
  dns.clearCaches();
  uptimekuma.clearCaches();
  proxmox.clearCaches();
  homeassistant.clearCaches();
  containers.clearCaches();
  paperless.clearCaches();
  speedtest.clearCaches();
  hosts.clearCaches();
  syncthing.clearCaches();
  tdarr.clearCaches();
  nextcloud.clearCaches();
  gluetun.clearCaches();
  scrutiny.clearCaches();
  gatus.clearCaches();
  proxies.clearCaches();
  readers.clearCaches();
  frigate.clearCaches();
  unifi.clearCaches();
  nas.clearCaches();
  tailscale.clearCaches();
  stacks.clearCaches();
  ntfy.clearCaches();
  mealie.clearCaches();
  freshrss.clearCaches();
  authentik.clearCaches();
  media2.clearCaches();
  arr2.clearCaches();
  ombi.clearCaches();
  jd.clearCaches();
  files.clearCaches();
  network2.clearCaches();
  monitor2.clearCaches();
  everyday2.clearCaches();
  github.clearCaches();
  health.clear();
}

/** The connection the form describes. A blank secret means "keep the one already saved". */
function fromForm(id, body) {
  const def = byId(id);
  if (!def) throw new UpstreamError('Unknown service', 404);
  const saved = store.get().services[id] || {};
  const url = cleanUrl(String(body.url || '').trim() || def.defaultUrl || '');
  const sameHost = saved.url === url;
  const conn = { url };
  // Optional: the address that works away from home (through a reverse proxy), for "Open" links only.
  // SignalBox itself never calls it.
  conn.publicUrl = String(body.publicUrl || '').trim() ? cleanUrl(body.publicUrl) : '';
  if (def.auth === 'login') {
    conn.username = String(body.username || '').slice(0, 100);
    conn.password = body.password ? String(body.password).slice(0, 200) : (sameHost ? saved.password || '' : '');
  } else if (def.auth === 'none') {
    // Nothing to keep secret (a Docker socket proxy has no key)
  } else {
    conn.key = body.key ? String(body.key).trim().slice(0, 300) : (sameHost ? saved.key || '' : '');
    if (!conn.key && !def.optionalKey) throw new UpstreamError(`Enter the ${def.keyLabel}`, 400);
  }
  for (const f of def.fields || []) {
    // Extra plain settings a service needs, like ntfy's topics (never a secret)
    const v = String(body[f.id] || '').trim().slice(0, 500);
    if (v && f.pattern && !new RegExp(f.pattern).test(v)) throw new UpstreamError(f.bad || `Check the ${f.label.toLowerCase()}`, 400);
    if (v) conn[f.id] = v;
  }
  if (def.consoleLogin) {
    // Optional: a Proxmox user and password, used only to open terminals (see proxmox.js)
    const user = String(body.consoleUser || '').trim().slice(0, 100);
    if (user) {
      if (!/^[^\s@:]+@[^\s@:]+$/.test(user)) throw new UpstreamError('Enter the console user with its realm, like root@pam', 400);
      conn.consoleUser = user;
      conn.consolePassword = body.consolePassword ? String(body.consolePassword).slice(0, 200) : (sameHost && saved.consoleUser === user ? saved.consolePassword || '' : '');
      if (!conn.consolePassword) throw new UpstreamError(`Enter the password for ${user}`, 400);
    }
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
  const { pin, ...out } = await attempt(id, conn);
  return { ok: true, ms: Date.now() - t0, ...out };
}

export async function save(id, body, user = null) {
  // An Immich key opens one person's own photos, so the library belongs to whoever typed the key in.
  // Saving other changes (its address, say) without typing the key again doesn't move it to someone else.
  const ownerId = id === 'immich' ? (body.key && user ? user.id : immichlib.ownerId(store.get().services.immich)) : null;
  const conn = fromForm(id, body);
  const { pin, ...out } = await attempt(id, conn); // never save something that doesn't answer
  // A self-signed certificate seen while testing is remembered, and from then on it's the only one accepted
  store.get().services[id] = { ...conn, ...(pin ? { pin: { pem: pin.pem, fingerprint: pin.fingerprint } } : {}), ...(ownerId != null ? { ownerId } : {}), enabled: true, version: out.version || '', savedAt: Date.now() };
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
      const r = await TESTS[c.id](svc(c.id));
      return { id: c.id, name: c.name, category: c.category, up: true, ms: Date.now() - t0, version: (r && r.version) || '', links: links(c.id) };
    } catch (err) {
      return { id: c.id, name: c.name, category: c.category, up: false, ms: Date.now() - t0, error: err.message, links: links(c.id) };
    }
  }));
  return { at: Date.now(), services: results, up: results.filter((r) => r.up).length, total: results.length };
});
