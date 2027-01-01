// Runs SignalBox against the pretend services, already set up with people and requests.
// Used by the browser tests; handy for trying the UI too:  node tests/dev.js [--blank]
// Prints one JSON line with the address when it's ready.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMocks, addStuck, addWatch, KEYS, QB, LOGINS } from './mock.js';
import { KEYS2, LOGINS2, CF_ACCOUNT } from './mock2.js';
import { git, startGithub, TOKEN } from './mock-github.js';
import { makeMediaRoot, hasFfmpeg, MOVIE_FILES } from './media.js';
import { makeDemoPhotos } from './photofix.js';

const blank = process.argv.includes('--blank');
process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-dev-'));
const port = Number(process.env.PORT) || 0;

const media = hasFfmpeg() ? makeMediaRoot() : null;
// YouTube trailers for the TVs come from a pretend yt-dlp that hands back one of the test videos
if (media && !process.env.SB_YTDLP) {
  process.env.SB_YTDLP = fileURLToPath(new URL('./fake-ytdlp.mjs', import.meta.url));
  process.env.SB_FAKE_YT_SRC = join(media.root, dirname(MOVIE_FILES[2]).replace(/^\/data\//, ''), 'Trailers', 'Official Trailer.mp4');
}
// Theme music for both shows, long enough to walk around in
if (media && process.env.SB_MOCK_THEMES === '1') {
  for (const show of ['The Bear', 'Severance']) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=80', join(media.tv, show, 'theme.mp3')]);
}
const mocks = await startMocks({ media, art: process.env.SB_MOCK_ART === '1' });
if (process.env.SB_PODCASTS === '1') mocks.state.pods = true; // Audiobookshelf has podcasts too
// Severance S2 E3 and E4 in one file, for deleting files
if (process.env.SB_MOCK_DOUBLE === '1') {
  mocks.state.episodes.find((e) => e.id === 404).episodeFileId = 4003;
  mocks.state.episodeFiles = mocks.state.episodeFiles.filter((f) => f.id !== 4004);
}
if (process.env.SB_MOCK_THEMES === '1') mocks.state.series.find((s) => s.title === 'Severance').path = '/data/tv/Severance';
// Copies of two repos on the "server": one behind GitHub with changed files, one with a commit to push
const hub = blank ? null : await startGithub();
if (hub) {
  process.env.SB_GITHUB_GIT = hub.git;
  process.env.SB_GITHUB_CLIENT_ID ||= 'test-client';
  process.env.SB_REPOS_DIR = mkdtempSync(join(tmpdir(), 'sb-repos-'));
  const at = (...p) => join(process.env.SB_REPOS_DIR, ...p);
  for (const r of ['homelab', 'dotfiles']) { git(at(), 'clone', '-q', join(hub.root, `tanner/${r}.git`)); git(at(r), 'remote', 'set-url', 'origin', `git@github.com:tanner/${r}.git`); }
  hub.commit('tanner/homelab', { 'compose/plex.yml': 'services: {}\n' }, 'Add Plex');
  hub.commit('tanner/homelab', { 'compose/immich.yml': 'services: {}\n' }, 'Move Immich to its own file');
  git(at('homelab'), 'fetch', '-q', join(hub.root, 'tanner/homelab.git'), 'main:refs/remotes/origin/main');
  writeFileSync(at('homelab', 'compose/caddy.yml'), 'services: { caddy: {} }\n');
  writeFileSync(at('homelab', '.env'), 'PASSWORD=x\n');
  writeFileSync(at('dotfiles', '.bashrc'), 'alias ll="ls -l"\n');
  git(at('dotfiles'), 'add', '-A');
  git(at('dotfiles'), 'commit', '-qm', 'Add an ls shortcut');
}
if (process.env.SB_MOCK_WRONG_TRAILER === '1') {
  const had = (media_id, path, youtube_id, file_exists = 1) => mocks.state.trailarr.files.push({ media_id, path, youtube_id, file_exists, size: 42e6, duration: 141, resolution: 1080, youtube_channel: 'Some Channel', video_type: 'trailer', season_number: null });
  had(2, '/data/tv/The Bear/The Bear (2022)-trailer.mkv', 'wrongMovie0', 0); // deleted long ago
  had(2, '/data/tv/The Bear/The Bear (2022)-trailer.mkv', 'wrongMovie1');
  had(1, '/data/movies/Paddington in Peru (2024)/Paddington in Peru (2024)-trailer.mkv', 'wrongMovie2');
  had(3, '/data/movies/Wicked (2024)/Wicked (2024)-trailer.mkv', 'wrongMovie3');
  if (process.env.SB_MOCK_OWN_TRAILER === '1') had(2, '/data/tv/The Bear/Trailers/From the DVD.mkv', 'unknown0000');
}
process.env.SB_LOGO_SOURCE ||= mocks.urls.logos;
process.env.SB_UPDATE_URL ||= `${mocks.urls.github}/tags`;
if (process.env.SB_MOCK_PVE2) mocks.state.pveOther = process.env.SB_MOCK_PVE2; // a second Proxmox node, online or offline
// A request Seerr couldn't send on, a stopped VPN and a Tailscale key that ran out (tests/ui_alerts.py)
// Music on Plex and Jellyfin in Now playing
if (process.env.SB_MOCK_MUSIC === '1') mocks.state.music = true;
if (process.env.SB_MOCK_TROUBLE === '1') {
  mocks.state.seerrRequests.push({ id: 77, status: 4, type: 'movie', createdAt: new Date(Date.now() - 3600e3).toISOString(), media: { mediaType: 'movie', tmdbId: 999001 }, requestedBy: { id: 3, displayName: 'Mom' }, seasons: [] });
  mocks.state.seerrTitles['movie:999001'] = { title: 'The Lost Reel', releaseDate: '2024-01-01' };
  mocks.state.vpn = 'stopped';
  mocks.state.oldKey = true;
}
if (process.env.SB_MOCK_STUCK === '1') { addStuck(mocks.state); mocks.state.manualDelay = 400; } // stuck imports, warnings and reported problems (tests/ui_imports.py)
if (process.env.SB_MOCK_WATCH === '1') addWatch(mocks.state); // progress in Plex and Jellyfin, for pictures
// Something for the alerts bell: a newer version on "GitHub" and a library disk that's getting full
{
  const v = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version.split('.').map(Number);
  mocks.state.tags = [{ name: `v${v[0]}.${v[1] + 1}.0` }, { name: `v${v.join('.')}` }];
  mocks.state.disk = { free: 500e9, total: 8e12 };
}
process.env.SB_WIKIDATA_URL ||= mocks.urls.wikidata;
process.env.SB_PLEX_TV ||= mocks.urls.plexTv;
process.env.SB_PLEX_DISCOVER ||= mocks.urls.plexDiscover;
const store = await import('../src/store.js');
const auth = await import('../src/auth.js');
const { createServer } = await import('../src/server.js');
store.load();
const server = createServer();
server.keepAliveTimeout = 60000; // making the photos below can take longer than the usual 5 seconds, and the next call would hit a closed line
await new Promise((r) => server.listen(port, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const jar = {};
async function call(who, path, body) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json', 'X-SignalBox': '1' } : {}), ...(jar[who] ? { Cookie: jar[who] } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) jar[who] = set.split(';')[0];
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.error}`);
  return data;
}

const code = auth.setupCode();
if (!blank) {
  await call('admin', '/api/setup', { code, username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  const conns = {
    radarr: { url: mocks.urls.radarr, key: KEYS.radarr }, sonarr: { url: mocks.urls.sonarr, key: KEYS.sonarr },
    sabnzbd: { url: mocks.urls.sabnzbd, key: KEYS.sabnzbd }, qbittorrent: { url: mocks.urls.qbittorrent, username: QB.username, password: QB.password },
    jellyfin: { url: mocks.urls.jellyfin, key: KEYS.jellyfin }, plex: { url: mocks.urls.plex, key: KEYS.plex },
    audiobookshelf: { url: mocks.urls.audiobookshelf, key: KEYS.audiobookshelf },
    seerr: { url: mocks.urls.seerr, key: KEYS.seerr }, pulsarr: { url: mocks.urls.pulsarr, key: KEYS.pulsarr },
    prowlarr: { url: mocks.urls.prowlarr, key: KEYS.prowlarr }, bazarr: { url: mocks.urls.bazarr, key: KEYS.bazarr }, trailarr: { url: mocks.urls.trailarr, key: KEYS.trailarr },
    emby: { url: mocks.urls.emby, key: KEYS.emby }, tautulli: { url: mocks.urls.tautulli, key: KEYS.tautulli },
    nzbget: { url: mocks.urls.nzbget, ...LOGINS.nzbget }, transmission: { url: mocks.urls.transmission, ...LOGINS.transmission }, deluge: { url: mocks.urls.deluge, ...LOGINS.deluge },
    lidarr: { url: mocks.urls.lidarr, key: KEYS.lidarr }, navidrome: { url: mocks.urls.navidrome, ...LOGINS.navidrome },
    proxmox: { url: mocks.urls.proxmox, key: KEYS.proxmox }, uptimekuma: { url: mocks.urls.uptimekuma, key: KEYS.uptimekuma },
    pihole: { url: mocks.urls.pihole, ...LOGINS.pihole }, adguard: { url: mocks.urls.adguard, ...LOGINS.adguard }, immich: { url: mocks.urls.immich, key: KEYS.immich },
    docker: { url: mocks.urls.docker }, portainer: { url: mocks.urls.portainer, key: KEYS.portainer }, homeassistant: { url: mocks.urls.homeassistant, key: KEYS.homeassistant },
    paperless: { url: mocks.urls.paperless, key: KEYS.paperless }, speedtest: { url: mocks.urls.speedtest, key: KEYS.speedtest },
    glances: { url: mocks.urls.glances }, beszel: { url: mocks.urls.beszel, ...LOGINS.beszel }, syncthing: { url: mocks.urls.syncthing, key: KEYS.syncthing },
    tdarr: { url: mocks.urls.tdarr, key: KEYS.tdarr }, nextcloud: { url: mocks.urls.nextcloud, ...LOGINS.nextcloud },
    gluetun: { url: mocks.urls.gluetun, key: KEYS.gluetun }, scrutiny: { url: mocks.urls.scrutiny }, gatus: { url: mocks.urls.gatus, ...LOGINS.gatus },
    traefik: { url: mocks.urls.traefik }, npm: { url: mocks.urls.npm, ...LOGINS.npm }, vaultwarden: { url: mocks.urls.vaultwarden },
    kavita: { url: mocks.urls.kavita, key: KEYS.kavita }, komga: { url: mocks.urls.komga, key: KEYS.komga }, grimmory: { url: mocks.urls.grimmory, ...LOGINS.grimmory }, bookorbit: { url: mocks.urls.bookorbit, key: KEYS.bookorbit },
    calibreweb: { url: mocks.urls.calibreweb, ...LOGINS.calibreweb }, frigate: { url: mocks.urls.frigate, ...LOGINS.frigate }, unifi: { url: mocks.urls.unifi, key: KEYS.unifi },
    unraid: { url: mocks.urls.unraid, key: KEYS.unraid }, truenas: { url: mocks.urls.truenas, key: KEYS.truenas }, tailscale: { url: mocks.urls.tailscale, key: KEYS.tailscale },
    synology: { url: mocks.urls.synology, ...LOGINS.synology }, rtorrent: { url: `${mocks.urls.rtorrent}/RPC2`, ...LOGINS.rtorrent }, dockge: { url: mocks.urls.dockge, ...LOGINS.dockge }, komodo: { url: mocks.urls.komodo, ...LOGINS.komodo },
    ntfy: { url: mocks.urls.ntfy, key: KEYS.ntfy, topics: 'backups, alerts, private' }, mealie: { url: mocks.urls.mealie, key: KEYS.mealie }, freshrss: { url: mocks.urls.freshrss, ...LOGINS.freshrss }, authentik: { url: mocks.urls.authentik, key: KEYS.authentik },
  };
  if (process.env.SB_MOCK_SIGNIN !== '1') conns.github = { url: hub.api, key: TOKEN }; else process.env.SB_GITHUB_API = hub.api;
  // The 0.28 services
  for (const id of ['kodi', 'jellystat', 'maintainerr', 'storyteller', 'lazylibrarian', 'autobrr', 'ombi', 'jdownloader', 'photoprism', 'filebrowser', 'seafile', 'scrypted', 'technitium', 'opnsense', 'pfsense', 'wgeasy', 'caddy', 'cloudflared', 'pangolin', 'netdata', 'healthchecks', 'authelia', 'pocketid', 'crowdsec', 'tandoor', 'karakeep', 'linkwarden', 'actual', 'gitea', 'forgejo', 'n8n', 'gotify', 'romm', 'minecraft']) {
    conns[id] = { url: mocks.urls[id], ...(KEYS2[id] != null ? { key: KEYS2[id] } : {}), ...(LOGINS2[id] || {}), ...(id === 'cloudflared' ? { account: CF_ACCOUNT } : id === 'pangolin' ? { org: 'home' } : {}) };
  }
  // SB_KEEP=radarr,plex: only these services
  const keep = process.env.SB_KEEP && process.env.SB_KEEP.split(',');
  if (keep) for (const id of Object.keys(conns)) if (!keep.includes(id)) delete conns[id];
  for (const [id, b] of Object.entries(conns)) await call('admin', `/api/settings/services/${id}/save`, b);
  await call('admin', '/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await call('admin', '/api/people', { displayName: 'Jake', username: 'jake', password: 'jake-password-1', autoApprove: true });
  await call('mom', '/api/login', { username: 'mom', password: 'mom-password-1' });
  for (const [type, extId] of [['movie', 974576], ['show', 422598], ['movie', 426063], ['movie', 900001], ['movie', 516729]]) await call('mom', '/api/list', { type, extId });
  await call('mom', '/api/list', { type: 'movie', extId: 693134 }); // waits for approval
  await call('mom', '/api/list', { type: 'show', extId: 397424 }); // waits for approval
  await call('admin', '/api/list', { type: 'show', extId: 371980 });
  await call('admin', '/api/list', { type: 'movie', extId: 974576 });
  if (media) {
    await call('admin', '/api/settings/playback', { mappings: [{ from: '/data/movies', to: media.movies }, { from: '/data/tv', to: media.tv }] });
    const pics = join(media.root, 'photos');
    if (!existsSync(join(pics, 'Garden'))) makeDemoPhotos(pics);
    await call('admin', '/api/settings/photos', { folders: [{ path: pics, name: 'Family photos' }] });
    // Somebody's been watching and listening
    await call('mom', '/api/progress', { key: 'movie:2', pos: 2500, dur: 6360 });
    await call('mom', '/api/progress', { key: 'episode:301', pos: 1910, dur: 1920 });
    await call('mom', '/api/progress', { key: 'book:li_2', pos: 20, dur: 60 });
    await call('admin', '/api/progress', { key: 'episode:402', pos: 1200, dur: 3000 });
    await call('admin', '/api/progress', { key: 'book:li_1', pos: 25, dur: 60 });
  }
}

// A few weeks of plays for the SignalBox stats card: [days ago, person, what, minutes, screen]
if (!blank) {
  const names = { 'movie:6': ['Wicked', 2024], 'movie:2': ['Paddington in Peru', 2024], 'episode:301': ['The Bear', 'S4 · E1 · Groundhog Day', 10], 'episode:302': ['The Bear', 'S4 · E2 · Worms', 10], 'episode:401': ['Severance', 'S2 · E1 · Hello, Ms. Cobel', 11], 'episode:402': ['Severance', 'S2 · E2 · Goodbye, Mrs. Selvig', 11] };
  const seen = [[0, 1, 'episode:402', 49, 'Living room TV'], [0, 2, 'movie:2', 104, 'iPad'], [1, 2, 'episode:302', 31, 'iPhone'], [1, 1, 'episode:401', 50, 'Living room TV'], [2, 3, 'movie:6', 166, 'Bedroom Roku'],
    [3, 2, 'episode:301', 32, 'iPhone'], [3, 1, 'episode:301', 32, 'Living room TV'], [3, 3, 'episode:301', 30, 'Windows'], [5, 1, 'movie:6', 160, 'Living room TV'], [6, 2, 'movie:2', 88, 'iPad'],
    [9, 1, 'movie:2', 106, 'Living room TV'], [12, 2, 'episode:401', 50, 'iPad'], [12, 3, 'episode:401', 48, 'Bedroom Roku'], [20, 1, 'movie:6', 166, 'Living room TV'], [45, 2, 'movie:2', 100, 'iPad'], [80, 1, 'movie:6', 166, 'Mac']];
  store.get().plays = seen.map(([ago, u, key, min, on]) => {
    const [title, more, show] = names[key];
    const end = Date.now() - ago * 86400e3 - 60e3;
    return { u, key, at: end - 1000, end, sec: min * 60, pos: min * 60, done: true, on, title, ...(show ? { show, sub: more } : { year: more }) };
  }).reverse();
  // SB_MOCK_YEAR=1: most of a year of evenings for Tanner, for the year in review
  if (process.env.SB_MOCK_YEAR === '1') {
    const more = [];
    for (let ago = 350; ago > 82; ago -= 1 + (ago % 4)) {
      const key = ['episode:301', 'episode:401', 'episode:302', 'movie:6', 'episode:402', 'movie:2'][(ago * 7) % 6];
      const [title, extra, show] = names[key];
      const min = show ? 50 : 130;
      const end = Date.now() - ago * 86400e3 - 60e3;
      more.push({ u: 1, key, at: end - 1000, end, sec: min * 60, pos: min * 60, done: ago % 5 > 0, on: ago % 3 ? 'Living room TV' : 'iPad', title, ...(show ? { show, sub: extra } : { year: extra }) });
    }
    store.get().plays.unshift(...more);
    store.get().added = [105, 402431, 516729].map((extId) => ({ u: 1, type: 'movie', extId, at: Date.now() - 1000 }));
  }
  store.get().playsSince = store.get().plays[0].at;
  // The questions on a first sign-in are answered already, unless a test is about them
  if (process.env.SB_WELCOME !== '1') for (const u of store.get().users) delete u.greet;
  // One tab with every card on it, so a test finds its card without looking for the tab. SB_TABS=1: the tabs people get
  if (process.env.SB_TABS !== '1') auth.setDashboard(store.get().users[0], { tabs: [{ id: 'all', name: 'Everything', cards: [] }] });
  store.saveNow();
}

console.log(JSON.stringify({ base, code, hub: hub && hub.git, repos: process.env.SB_REPOS_DIR, mocks: mocks.urls, media: media && media.root }));
process.on('SIGTERM', async () => { server.close(); await mocks.stop(); process.exit(0); });
