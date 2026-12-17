// The services added after 0.13 (Prowlarr through Proxmox) against pretend versions of each.
// Run: node --test tests/services.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS, LOGINS, PVE_LOGIN } from './mock.js';
import * as ws from '../src/ws.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-svc-'));
process.env.TZ = 'America/Chicago';
process.env.SB_TERM_KEEPALIVE_MS = '200';

let mocks, server, base, auth;

before(async () => {
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  const store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await mocks.stop();
});

function client() {
  let cookie = '';
  const call = async (path, body) => {
    const h = {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
  call.cookie = () => cookie;
  return call;
}
const admin = client();
const mom = client();

test('setup', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
});

test('Prowlarr and Bazarr are tested before saving', async () => {
  for (const id of ['prowlarr', 'bazarr']) {
    const bad = await admin(`/api/settings/services/${id}/test`, { url: mocks.urls[id], key: 'nope' });
    assert.equal(bad.status, 400, id);
    assert.match(bad.data.error, /refused the API key/);
    const away = await admin(`/api/settings/services/${id}/test`, { url: 'http://127.0.0.1:9', key: 'x' });
    assert.match(away.data.error, /^Can't reach (Prowlarr|Bazarr) at http:\/\/127\.0\.0\.1:9/);
  }
  const radarrAsProwlarr = await admin('/api/settings/services/prowlarr/test', { url: mocks.urls.radarr, key: KEYS.radarr });
  assert.equal(radarrAsProwlarr.status, 400);
  const p = await admin('/api/settings/services/prowlarr/save', { url: mocks.urls.prowlarr, key: KEYS.prowlarr });
  assert.equal(p.status, 200);
  assert.equal(p.data.version, '2.3.0.5236');
  const b = await admin('/api/settings/services/bazarr/save', { url: mocks.urls.bazarr, key: KEYS.bazarr });
  assert.equal(b.status, 200);
  assert.equal(b.data.version, '1.5.3');
});

test('the indexer card: failing indexers, health and today\'s numbers', async () => {
  const r = await admin('/api/indexers');
  assert.equal(r.status, 200);
  assert.equal(r.data.total, 3);
  assert.equal(r.data.enabled, 2);
  assert.deepEqual(r.data.failing.map((x) => x.name), ['TorrentPlace']); // NZBGeek's old failure has expired
  assert.deepEqual(r.data.health.map((x) => x.type), ['warning']); // notices left out
  assert.deepEqual(r.data.today, { queries: 178, grabs: 3, failed: 12 });
  assert.equal(r.data.busiest[0].name, 'NZBGeek');
  assert.equal((await mom('/api/indexers')).status, 403);
});

test('Test all reports which indexers failed and why', async () => {
  const r = await admin('/api/indexers/test', {});
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, false);
  assert.equal(r.data.tested, 2);
  assert.equal(r.data.failed[0].name, 'TorrentPlace');
  assert.match(r.data.failed[0].why, /Unable to connect/);
  assert.equal(r.data.message, '1 of 2 indexers failed');
  assert.equal(mocks.state.prowlarrTests, 1);
  assert.equal((await mom('/api/indexers/test', {})).status, 403);
});

test('subtitles: missing counts for admins, what each title has for everyone', async () => {
  const o = await admin('/api/subtitles/overview');
  assert.equal(o.data.movies, 1);
  assert.equal(o.data.episodes, 1);
  assert.equal(o.data.wanted[0].title, 'Wicked');
  assert.equal(o.data.wanted[0].missing[0].code, 'ES');
  assert.equal(o.data.wanted[1].title, 'The Bear · 4x02');
  assert.equal((await mom('/api/subtitles/overview')).status, 403);

  const pad = await mom('/api/subtitles/movie/2');
  assert.equal(pad.status, 200);
  assert.deepEqual(pad.data.have.map((x) => `${x.code}${x.forced ? ' forced' : ''}`), ['EN', 'EN forced']);
  assert.deepEqual(pad.data.missing, []);
  const wicked = await mom('/api/subtitles/movie/6');
  assert.deepEqual(wicked.data.missing.map((x) => x.code), ['ES']);
  const none = await mom('/api/subtitles/movie/99');
  assert.equal(none.data.unknown, true);

  const bear = await mom('/api/subtitles/show/10');
  assert.equal(bear.data.missingEpisodes, 1);
  assert.deepEqual(bear.data.episodes.find((e) => e.number === 2).missing.map((x) => x.code), ['ES']);
});

test('admins ask Bazarr to find missing subtitles; members can\'t', async () => {
  assert.equal((await mom('/api/subtitles/movie/6/search', {})).status, 403);
  assert.equal((await admin('/api/subtitles/movie/6/search', {})).status, 200);
  assert.equal((await admin('/api/subtitles/show/10/search', {})).status, 200);
  assert.equal((await admin('/api/subtitles/search', {})).status, 200);
  assert.deepEqual(mocks.state.bazarrSearches, [
    ['movies', '6', 'search-missing'], ['series', '10', 'search-missing'],
    ['movies', '', 'search-wanted'], ['series', '', 'search-wanted'],
  ]);
});

test('without Bazarr, title pages just get "not connected"', async () => {
  assert.equal((await admin('/api/settings/services/bazarr/remove', {})).status, 200);
  const r = await mom('/api/subtitles/movie/6');
  assert.deepEqual(r.data, { connected: false });
});

test('Emby: tested before saving, then now playing, recently added and posters', async () => {
  const bad = await admin('/api/settings/services/emby/test', { url: mocks.urls.emby, key: 'nope' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /Emby refused the API key/);
  const jf = await admin('/api/settings/services/emby/test', { url: mocks.urls.jellyfin, key: KEYS.jellyfin });
  assert.equal(jf.status, 400);
  const ok = await admin('/api/settings/services/emby/save', { url: `${mocks.urls.emby}/emby`, key: KEYS.emby }); // with /emby on the end works too
  assert.equal(ok.status, 200);
  assert.equal(ok.data.version, '4.9.1.80');

  const live = await admin('/api/live');
  const s = live.data.playing.sessions.find((x) => x.server === 'emby');
  assert.equal(s.title, 'Severance');
  assert.equal(s.detail, 'S2 · E1 · Hello, Ms. Cobel');
  assert.equal(s.state, 'paused');
  assert.equal(s.method, 'Transcoding');
  assert.equal(s.quality, '720p');
  assert.equal(s.poster, '/api/img/emby?id=512');
  const img = await fetch(`${base}/api/img/emby?id=512`, { headers: { Cookie: (await (async () => { const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username: 'tanner', password: 'correct-horse-battery' }) }); return r.headers.get('set-cookie').split(';')[0]; })()) } });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  const bad2 = await fetch(`${base}/api/img/emby?id=../../x`);
  assert.notEqual(bad2.status, 200);

  const recent = await admin('/api/recent');
  assert.ok(recent.data.items.find((x) => x.title === 'Wicked' && x.poster === '/api/img/emby?id=901'));
});

test('Tautulli: plays this week, top watchers, most watched and recent history (admins only)', async () => {
  const bad = await admin('/api/settings/services/tautulli/test', { url: mocks.urls.tautulli, key: 'nope' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /Tautulli refused the API key/);
  const notIt = await admin('/api/settings/services/tautulli/test', { url: mocks.urls.radarr, key: 'x' });
  assert.equal(notIt.status, 400);
  const ok = await admin('/api/settings/services/tautulli/save', { url: mocks.urls.tautulli, key: KEYS.tautulli });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.version, '2.16.0');

  const w = await admin('/api/stats/week');
  assert.equal(w.status, 200);
  assert.equal(w.data.plays, 14);
  assert.equal(w.data.perDay.length, 7);
  assert.deepEqual(w.data.users.map((u) => [u.name, u.plays, u.hours]), [['Tanner', 8, 8.5], ['Mom', 6, 5]]);
  assert.equal(w.data.topMovie.title, 'Paddington in Peru');
  assert.equal(w.data.topShow.title, 'Severance');
  assert.equal(w.data.recent[0].title, 'Paddington in Peru (2024)');
  assert.equal(w.data.recent[1].title, "Severance · Woe's Hollow");
  assert.equal((await mom('/api/stats/week')).status, 403);
});

test('NZBGet, Transmission and Deluge: wrong passwords are caught before saving', async () => {
  for (const id of ['nzbget', 'transmission', 'deluge']) {
    const bad = await admin(`/api/settings/services/${id}/test`, { url: mocks.urls[id], username: LOGINS[id].username, password: 'wrong' });
    assert.equal(bad.status, 400, id);
    assert.match(bad.data.error, /didn't accept that (username and )?password/, id);
    const away = await admin(`/api/settings/services/${id}/test`, { url: 'http://127.0.0.1:9', username: 'x', password: 'y' });
    assert.equal(away.status, 400, id);
    assert.match(away.data.error, /unreachable/, id);
  }
  const nzb = await admin('/api/settings/services/nzbget/save', { url: mocks.urls.nzbget, ...LOGINS.nzbget });
  assert.equal(nzb.data.version, '25.4');
  const tr = await admin('/api/settings/services/transmission/save', { url: mocks.urls.transmission, ...LOGINS.transmission });
  assert.equal(tr.data.version, '4.0.6');
  const de = await admin('/api/settings/services/deluge/save', { url: mocks.urls.deluge, password: LOGINS.deluge.password });
  assert.equal(de.data.version, '2.1.1');
  const listed = JSON.stringify((await admin('/api/settings/services')).data);
  for (const id of ['nzbget', 'transmission', 'deluge']) assert.ok(!listed.includes(LOGINS[id].password), `leaked ${id} password`);
  const asTr = await admin('/api/settings/services/transmission/test', { url: mocks.urls.radarr });
  assert.equal(asTr.status, 400);
});

test('their downloads join the queue, with unpacking, free space, data used and history', async () => {
  const d = (await admin('/api/downloads')).data;
  assert.deepEqual(d.errors, []);
  const names = d.items.map((x) => `${x.client}:${x.name}`);
  assert.ok(names.includes('nzbget:The.Bear.S04E02.1080p.WEB.h264'));
  assert.ok(names.includes('transmission:Linux.Mint.22.iso'));
  assert.ok(names.includes('deluge:Ubuntu 24.04 Desktop'));
  assert.ok(!names.some((n) => /Big.Buck|Sintel/.test(n)), 'finished torrents are left out');
  const bear = d.items.find((x) => x.client === 'nzbget');
  assert.equal(bear.percent, 50);
  assert.equal(bear.state, 'downloading');
  assert.equal(d.items.find((x) => x.client === 'transmission').percent, 42);
  assert.equal(d.items.find((x) => x.client === 'deluge').percent, 71.5);
  assert.equal(d.speedBps, 12.5 * 1048576 + 3.2e6 + 1.1e6);
  assert.equal(d.today, 9000 * 1048576);
  assert.ok(d.freeBytes > 0);
  const pp = d.postProcessing.find((x) => x.client === 'nzbget');
  assert.equal(pp.stage, 'Unpacking');
  assert.equal(pp.percent, 45);

  const h = (await admin('/api/downloads/history')).data;
  const hn = h.items.map((x) => x.name);
  assert.ok(hn.includes('Severance.S02E09.1080p.WEB') && hn.includes('Big.Buck.Bunny.2008.1080p') && hn.includes('Sintel.2010.720p'));
  const failed = (await admin('/api/downloads/history?status=failed')).data.items;
  assert.deepEqual(failed.map((x) => x.name), ['Broken.Upload.2024']);
});

test('pause and resume reach NZBGet, Transmission and Deluge', async () => {
  assert.equal((await admin('/api/downloads/pause', {})).status, 200);
  assert.equal((await admin('/api/downloads/resume', {})).status, 200);
  assert.deepEqual(mocks.state.clientPauses.sort(), ['deluge:core.pause_torrents:2', 'deluge:core.resume_torrents:2', 'nzbget:pause', 'nzbget:resume', 'transmission:torrent-start', 'transmission:torrent-stop']);
  assert.equal((await mom('/api/downloads/pause', {})).status, 403);
});

test('Lidarr: the Music card, imports, and searching for missing albums', async () => {
  const bad = await admin('/api/settings/services/lidarr/test', { url: mocks.urls.lidarr, key: 'nope' });
  assert.equal(bad.status, 400);
  const asLidarr = await admin('/api/settings/services/lidarr/test', { url: mocks.urls.radarr, key: KEYS.radarr });
  assert.equal(asLidarr.status, 400);
  const ok = await admin('/api/settings/services/lidarr/save', { url: mocks.urls.lidarr, key: KEYS.lidarr });
  assert.equal(ok.data.version, '2.13.3.4711');
  const m = (await admin('/api/music')).data;
  assert.equal(m.lidarr.artists, 2);
  assert.equal(m.lidarr.albums, 12);
  assert.equal(m.lidarr.tracks, 128);
  assert.equal(m.lidarr.tracksTotal, 140);
  assert.equal(m.lidarr.missing, 2);
  assert.equal(m.lidarr.missingList[0].title, 'Hail to the Thief');
  assert.equal(m.lidarr.upcoming[0].title, 'Kid A Mnesia Live');
  assert.deepEqual(m.lidarr.downloading.map((x) => x.title), ['Radiohead – In Rainbows']);
  assert.equal(m.navidrome, null);
  const d = (await admin('/api/downloads')).data;
  assert.deepEqual(d.imports.filter((x) => x.client === 'lidarr').map((x) => [x.name, x.stage]), [['Radiohead - In Rainbows (2007) [FLAC]', 'Importing']]);
  assert.equal((await admin('/api/music/search', {})).status, 200);
  assert.ok(mocks.state.commands.some((c) => c.app === 'lidarr' && c.name === 'MissingAlbumSearch'));
  assert.equal((await mom('/api/music')).status, 403);
  assert.equal((await mom('/api/music/search', {})).status, 403);
});

test('Navidrome: signed token auth, now playing and newest albums with covers', async () => {
  const bad = await admin('/api/settings/services/navidrome/test', { url: mocks.urls.navidrome, username: 'tanner', password: 'wrong' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /didn't accept/);
  const ok = await admin('/api/settings/services/navidrome/save', { url: mocks.urls.navidrome, ...LOGINS.navidrome });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.version, '0.58.0 (abc)');
  const s = (await admin('/api/live')).data.playing.sessions.find((x) => x.server === 'navidrome');
  assert.equal(s.title, 'Weird Fishes/Arpeggi');
  assert.equal(s.detail, 'Radiohead · In Rainbows');
  assert.equal(s.user, 'jake');
  assert.equal(s.quality, 'FLAC 920 kbps');
  assert.equal(s.positionMs, 120000);
  assert.equal(s.poster, '/api/img/navidrome?id=al-inrainbows_0');
  const m = (await admin('/api/music')).data;
  assert.equal(m.navidrome.albums[0].title, 'In Rainbows');
  assert.equal(m.navidrome.albums[0].poster, '/api/img/navidrome?id=al-0_0');
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username: 'tanner', password: 'correct-horse-battery' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const img = await fetch(`${base}/api/img/navidrome?id=al-0_0`, { headers: { Cookie: cookie } });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.notEqual((await fetch(`${base}/api/img/navidrome?id=..%2Fx`, { headers: { Cookie: cookie } })).status, 200);
});

test('Proxmox: a self-signed certificate is trusted on first save, then only that one', async () => {
  const bad = await admin('/api/settings/services/proxmox/test', { url: mocks.urls.proxmox, key: 'not-a-token' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /user@realm!tokenname=secret/);
  const wrong = await admin('/api/settings/services/proxmox/test', { url: mocks.urls.proxmox, key: 'root@pam!signalbox=wrong' });
  assert.equal(wrong.status, 400);
  const ok = await admin('/api/settings/services/proxmox/save', { url: mocks.urls.proxmox, key: KEYS.proxmox });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.version, '9.1.2');
  const store = await import('../src/store.js');
  if (mocks.urls.proxmox.startsWith('https:')) {
    assert.match(ok.data.note, /^Trusted its certificate \(SHA-256 [0-9A-F:]+…\)$/);
    assert.match(store.get().services.proxmox.pin.fingerprint, /^[0-9A-F:]{95}$/);
    assert.ok(!JSON.stringify((await admin('/api/settings/services')).data).includes('BEGIN CERTIFICATE'));
  }
  const s = (await admin('/api/servers')).data;
  assert.equal(s.nodes[0].name, 'pve');
  assert.equal(s.nodes[0].cpuPct, 18);
  assert.equal(s.nodes[0].memPct, 64.1);
  assert.deepEqual(s.guests.map((g) => [g.name, g.kind, g.status]), [['homeassistant', 'VM', 'running'], ['signalbox', 'LXC', 'running'], ['old-test', 'LXC', 'stopped']]);
  assert.equal(s.running, 2);
  assert.equal(s.web.local, mocks.urls.proxmox, 'Console buttons open Proxmox itself');
  assert.equal((await admin('/api/servers/pve/lxc/111/start', {})).data.message, 'Starting old-test');
  assert.equal((await admin('/api/servers/pve/qemu/9000/start', {})).status, 404, 'templates are not listed, so not started');
  assert.equal((await admin('/api/servers/pve/qemu/100/destroy', {})).status, 404);
  assert.equal((await mom('/api/servers/pve/lxc/111/start', {})).status, 403);
  assert.equal((await mom('/api/servers')).status, 403);
  assert.deepEqual(mocks.state.proxmoxActions, ['lxc/111/start']);

  if (mocks.urls.proxmox.startsWith('https:')) {
    // Someone swaps the certificate: SignalBox refuses before sending the token
    const pin = store.get().services.proxmox.pin;
    store.get().services.proxmox.pin = { ...pin, fingerprint: pin.fingerprint.replace(/^../, pin.fingerprint.startsWith('00') ? '11' : '00') };
    (await import('../src/services/proxmox.js')).clearCaches();
    const r = (await admin('/api/servers')).data;
    assert.match(r.error, /certificate isn't the one SignalBox trusted/);
    store.get().services.proxmox.pin = pin;
    (await import('../src/services/proxmox.js')).clearCaches();
  }
});

test('Uptime Kuma: monitors from /metrics, down first, groups left out', async () => {
  const bad = await admin('/api/settings/services/uptimekuma/test', { url: mocks.urls.uptimekuma, key: 'nope' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /refused the API key/);
  const ok = await admin('/api/settings/services/uptimekuma/save', { url: mocks.urls.uptimekuma, key: KEYS.uptimekuma });
  assert.equal(ok.data.version, '2.0.2');
  const u = (await admin('/api/uptime')).data;
  assert.deepEqual(u.monitors.map((m) => [m.name, m.status]), [['NAS', 'down'], ['Backups', 'pending'], ['Home Assistant', 'up'], ['Plex', 'up']]);
  assert.equal(u.monitors.find((m) => m.name === 'Plex').uptime24h, 99.98);
  assert.equal(u.monitors.find((m) => m.name === 'Plex').ms, 42);
  assert.equal(u.monitors.find((m) => m.name === 'NAS').ms, null);
  assert.deepEqual([u.up, u.down, u.total], [2, 1, 4]);
  assert.deepEqual(u.certsSoon, [{ name: 'Home Assistant', days: 9 }]);
  assert.equal((await mom('/api/uptime')).status, 403);
});

test('Pi-hole and AdGuard Home: totals together, one session reused, pause and resume both', async () => {
  const badPh = await admin('/api/settings/services/pihole/test', { url: mocks.urls.pihole, password: 'nope' });
  assert.match(badPh.data.error, /Pi-hole didn't accept that password/);
  const badAg = await admin('/api/settings/services/adguard/test', { url: mocks.urls.adguard, username: 'admin', password: 'nope' });
  assert.match(badAg.data.error, /AdGuard Home didn't accept/);
  assert.equal((await admin('/api/settings/services/pihole/save', { url: mocks.urls.pihole, password: LOGINS.pihole.password })).data.version, '6.2.1');
  assert.equal((await admin('/api/settings/services/adguard/save', { url: mocks.urls.adguard, ...LOGINS.adguard })).data.version, '0.107.62');
  const before = mocks.state.piholeLogins;
  const a = (await admin('/api/adblock')).data;
  assert.deepEqual(a.errors, []);
  assert.equal(a.queries, 52210);
  assert.equal(a.blocked, 10620);
  assert.equal(a.pct, 20.3);
  assert.deepEqual(a.servers.map((x) => [x.name, x.on, x.pct]), [['Pi-hole', true, 22.7], ['AdGuard Home', true, 12.5]]);
  assert.equal(a.servers[1].top[0].domain, 'ads.example-tracker.com');
  assert.equal((await admin('/api/adblock', { minutes: 5 })).data.message, 'Ad blocking paused for 5 min');
  const paused = (await admin('/api/adblock')).data;
  assert.deepEqual(paused.servers.map((x) => [x.on, x.resumeIn]), [[false, 300], [false, 300]]);
  assert.equal((await admin('/api/adblock', { minutes: 0 })).data.message, 'Ad blocking is back on');
  assert.equal((await admin('/api/adblock', { minutes: 999 })).status, 400);
  assert.equal((await mom('/api/adblock', { minutes: 5 })).status, 403);
  assert.deepEqual([...mocks.state.blockingCalls].sort(), ['adguard:false:300000', 'adguard:true:', 'pihole:false:300', 'pihole:true:null']);
  assert.equal(mocks.state.piholeLogins - before, 1, 'signed in once, then reused the session');
});

test('Immich: library, storage, jobs and latest uploads with thumbnails', async () => {
  const bad = await admin('/api/settings/services/immich/test', { url: mocks.urls.immich, key: 'nope' });
  assert.match(bad.data.error, /Immich refused that API key/);
  assert.equal((await admin('/api/settings/services/immich/save', { url: mocks.urls.immich, key: KEYS.immich })).data.version, '2.4.1');
  const p = (await admin('/api/photos')).data;
  assert.equal(p.photos, 48213);
  assert.equal(p.videos, 1920);
  assert.equal(p.disk.pct, 35);
  assert.deepEqual(p.jobs.busy.map((j) => [j.label, j.active, j.waiting]), [['Thumbnails', 2, 140]]);
  assert.equal(p.jobs.failed, 3);
  assert.equal(p.users[0].name, 'Tanner');
  assert.equal(p.recent.length, 8);
  assert.equal(p.recent[2].video, true);
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username: 'tanner', password: 'correct-horse-battery' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const img = await fetch(`${base}${p.recent[0].thumb}`, { headers: { Cookie: cookie } });
  assert.equal(img.status, 200);
  assert.notEqual((await fetch(`${base}/api/img/immich?id=../../server/statistics`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await mom('/api/photos')).status, 403);
});

test('Docker (socket proxy, no key) and Portainer: containers, unhealthy ones first, start/stop/restart', async () => {
  const ok = await admin('/api/settings/services/docker/save', { url: mocks.urls.docker });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.version, '28.3.2');
  const listed = (await admin('/api/settings/services')).data.services.find((x) => x.id === 'docker');
  assert.equal(listed.auth, 'none');
  assert.equal((await admin('/api/settings/services/portainer/test', { url: mocks.urls.portainer, key: 'nope' })).data.error, 'Portainer refused that access token');
  assert.equal((await admin('/api/settings/services/portainer/save', { url: mocks.urls.portainer, key: KEYS.portainer })).data.version, '2.33.1');
  const c = (await admin('/api/containers')).data;
  assert.deepEqual(c.errors, []);
  assert.deepEqual(c.hosts.map((x) => x.name), ['Docker', 'nas'], 'Kubernetes environments left out');
  assert.deepEqual(c.hosts[0].containers.map((x) => [x.name, x.state, x.health]), [['sonarr', 'running', 'unhealthy'], ['old-backup', 'exited', null], ['signalbox', 'running', 'healthy']]);
  assert.deepEqual([c.running, c.total, c.unhealthy], [3, 4, 1]);
  const b = c.hosts[0].containers.find((x) => x.name === 'old-backup');
  assert.equal((await admin(`/api/containers/docker/${b.id}/start`, {})).data.message, 'Starting old-backup');
  const im = c.hosts[1].containers[0];
  assert.equal((await admin(`/api/containers/portainer-2/${im.id}/restart`, {})).data.message, 'Restarting immich_server');
  assert.equal((await admin(`/api/containers/docker/${'f'.repeat(64)}/stop`, {})).status, 404);
  assert.equal((await mom(`/api/containers/docker/${b.id}/stop`, {})).status, 403);
  assert.deepEqual(mocks.state.containerActions, ['docker:c:start', 'portainer2:d:restart']);
});

test('Home Assistant: lights, locks, garage, thermostat, cameras, and only those actions', async () => {
  assert.match((await admin('/api/settings/services/homeassistant/test', { url: mocks.urls.homeassistant, key: 'nope' })).data.error, /refused that token/);
  assert.equal((await admin('/api/settings/services/homeassistant/save', { url: mocks.urls.homeassistant, key: KEYS.homeassistant })).data.version, '2026.12.2');
  const d = (await admin('/api/home')).data;
  assert.deepEqual(d.lights.map((l) => [l.name, l.on, l.dimmable, l.percent]), [['Kitchen', true, true, 75], ['Porch', false, false, null]]);
  assert.deepEqual(d.locks.map((l) => l.state), ['locked']);
  assert.deepEqual(d.garages.map((g) => g.name), ['Garage door'], 'blinds are not garage doors');
  assert.equal(d.climate[0].target, 70);
  assert.equal(d.cameras[0].image, '/api/img/homeassistant?entity=camera.driveway');
  const act = (b) => admin('/api/home/action', b);
  assert.equal((await act({ action: 'light.dim', entity: 'light.kitchen', value: 40 })).status, 200);
  assert.equal((await act({ action: 'lock.unlock', entity: 'lock.front_door' })).status, 200);
  assert.equal((await act({ action: 'cover.open', entity: 'cover.garage_door' })).status, 200);
  assert.equal((await act({ action: 'climate.temp', entity: 'climate.hallway', value: 72 })).status, 200);
  assert.equal((await act({ action: 'lights.off' })).status, 200);
  assert.equal((await act({ action: 'cover.open', entity: 'cover.blinds' })).status, 404, 'only listed things');
  assert.equal((await act({ action: 'climate.temp', entity: 'climate.hallway', value: 120 })).status, 400);
  assert.equal((await act({ action: 'script.turn_on', entity: 'script.anything' })).status, 400);
  assert.equal((await mom('/api/home/action', { action: 'lock.unlock', entity: 'lock.front_door' })).status, 403);
  assert.deepEqual(mocks.state.haCalls, [
    'light.turn_on {"entity_id":"light.kitchen","brightness_pct":40}', 'lock.unlock {"entity_id":"lock.front_door"}',
    'cover.open_cover {"entity_id":"cover.garage_door"}', 'climate.set_temperature {"entity_id":"climate.hallway","temperature":72}', 'light.turn_off {"entity_id":["light.kitchen"]}',
  ]);
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username: 'tanner', password: 'correct-horse-battery' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${base}/api/img/homeassistant?entity=camera.driveway`, { headers: { Cookie: cookie } })).status, 200);
  assert.notEqual((await fetch(`${base}/api/img/homeassistant?entity=camera.nope`, { headers: { Cookie: cookie } })).status, 200);
});

test('Paperless-ngx: totals, inbox and latest with thumbnails', async () => {
  assert.match((await admin('/api/settings/services/paperless/test', { url: mocks.urls.paperless, key: 'nope' })).data.error, /refused that token/);
  assert.equal((await admin('/api/settings/services/paperless/save', { url: mocks.urls.paperless, key: KEYS.paperless })).data.version, '2.20.3');
  const d = (await admin('/api/documents')).data;
  assert.deepEqual([d.total, d.inbox, d.correspondents], [1342, 2, 57]);
  assert.deepEqual(d.inboxList.map((x) => [x.title, x.correspondent]), [['Electric bill December', 'Power Co'], ['Car insurance renewal', 'Insurer']]);
  assert.equal(d.latest.length, 3);
  assert.equal(d.latest[0].thumb, '/api/img/paperless?id=31');
  assert.equal((await mom('/api/documents')).status, 403);
});

test('Speedtest Tracker: latest result in Mbps, recent tests, and running one', async () => {
  assert.match((await admin('/api/settings/services/speedtest/test', { url: mocks.urls.speedtest, key: 'nope' })).data.error, /refused that token/);
  assert.equal((await admin('/api/settings/services/speedtest/save', { url: mocks.urls.speedtest, key: KEYS.speedtest })).status, 200);
  const d = (await admin('/api/speed')).data;
  assert.deepEqual([d.latest.down, d.latest.up, d.latest.ping], [900, 40, 12.4]);
  assert.equal(d.latest.isp, 'Fiber Co');
  assert.equal(d.recent.length, 5);
  assert.equal(d.avgDown, 820);
  assert.equal((await admin('/api/speed/run', {})).data.message, 'Speed test started');
  assert.equal(mocks.state.speedRuns, 1);
  assert.equal((await mom('/api/speed/run', {})).status, 403);
});

// Terminals: a one-time ticket, then a WebSocket that SignalBox relays to Proxmox's termproxy
const signIn = async (username, password) => (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username, password }) })).headers.get('set-cookie').split(';')[0];
const until = async (fn, what, ms = 4000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 20)); } };
async function terminal(ticket, { cookie, origin = base } = {}) {
  const c = await ws.connect(`${base.replace(/^http/, 'ws')}/api/term/ws?ticket=${encodeURIComponent(ticket)}`, { headers: { Cookie: cookie, ...(origin ? { Origin: origin } : {}) } });
  const t = { c, notes: [], screen: '', closed: false };
  c.on('message', (d, bin) => { if (bin) t.screen += d.toString('utf8'); else t.notes.push(JSON.parse(d)); });
  c.on('close', () => { t.closed = true; });
  return t;
}
const refused = async (p) => { try { const t = await p; t.c.close(); return 'opened'; } catch (err) { return err.status; } };

test('Terminals: only admins, a fresh single-use ticket, this site and this session', async () => {
  const cookie = admin.cookie();
  const momCookie = mom.cookie();
  const other = await signIn('tanner', 'correct-horse-battery'); // the same admin, signed in somewhere else
  assert.equal((await mom('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 })).status, 403);
  assert.equal((await admin('/api/term/open', { node: 'pve', type: 'qemu', vmid: 100 })).status, 400, 'VMs keep Proxmox\'s own console');
  assert.equal((await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 'x; rm' })).status, 400);
  const stopped = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 112 });
  assert.equal(stopped.status, 404);
  const open = () => admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  const r = await open();
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.title, 'signalbox (110)');
  assert.match(r.data.ticket, /^[\w-]{32}$/);
  // No Origin, another site, someone else's session, a made-up ticket: all refused before connecting
  assert.equal(await refused(terminal(r.data.ticket, { cookie, origin: null })), 403);
  const r2 = await open();
  assert.equal(await refused(terminal(r2.data.ticket, { cookie, origin: 'https://evil.example' })), 403);
  const r3 = await open();
  assert.equal(await refused(terminal(r3.data.ticket, { cookie: momCookie })), 403);
  assert.equal(await refused(terminal(r3.data.ticket, { cookie })), 403, 'a ticket works once, even after a refusal');
  const r4 = await open();
  assert.equal(await refused(terminal(r4.data.ticket, { cookie: other })), 403, 'only from the session that asked');
  assert.equal(await refused(terminal(r4.data.ticket, { cookie: 'sb_session=nope' })), 403);
  assert.equal(await refused(terminal('made-up-ticket-made-up-ticket-xx', { cookie })), 403);
  // Plain HTTP to the WebSocket address is not a way in either
  assert.equal((await fetch(`${base}/api/term/ws?ticket=x`, { headers: { Cookie: cookie } })).status, 404);
  assert.equal(mocks.state.termOpen, 0, 'Proxmox was never asked');
});

test('Terminals: typing and resizing reach the container, output comes back', async () => {
  const cookie = admin.cookie();
  const r = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  const t = await terminal(r.data.ticket, { cookie });
  await until(() => t.notes.some((n) => n.t === 'ready'), 'ready');
  assert.equal(t.notes[0].t, 'status');
  await until(() => t.screen.includes('root@signalbox:~# '), 'the prompt');
  assert.ok(!t.screen.startsWith('OK'), 'Proxmox\'s OK is not shown');
  t.c.send('r100x30');
  t.c.send('r9999x1;'); // ignored
  t.c.send('ils\r');
  await until(() => t.screen.includes('notes.txt'), 'ls output');
  t.c.send('iécho ✓\r'); // byte length, not characters, goes to Proxmox
  await until(() => mocks.state.termLines.length === 2, 'second line');
  t.c.send(Buffer.from('ibinary is ignored\r'));
  t.c.send('i' + 'x'.repeat(70 * 1024)); // too big at once: ignored
  t.c.send('hello'); // unknown: ignored
  t.c.send('ipwd\r');
  await until(() => mocks.state.termLines.length === 3, 'third line');
  assert.deepEqual(mocks.state.termLines, ['ls', 'écho ✓', 'pwd']);
  assert.deepEqual(mocks.state.termSizes, ['100x30']);
  assert.equal(mocks.state.termOpen, 1);
  t.c.close();
  await until(() => mocks.state.termOpen === 0, 'Proxmox side closed');
  // The node shell works the same way
  const n = await admin('/api/term/open', { node: 'pve', type: 'node' });
  assert.equal(n.data.title, 'pve shell');
  const t2 = await terminal(n.data.ticket, { cookie });
  await until(() => t2.screen.includes('root@pve:~# '), 'node prompt');
  t2.c.close();
  await until(() => mocks.state.termOpen === 0, 'closed');
});

test('Terminals: a Proxmox that refuses tokens explains the console sign-in, which then works', async () => {
  const cookie = admin.cookie();
  mocks.state.pveTokenTerminals = false;
  const r = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  const t = await terminal(r.data.ticket, { cookie });
  await until(() => t.closed, 'closed');
  assert.match(t.notes.at(-1).text, /doesn't let API tokens open terminals\. Add a console sign-in/);
  // Add the console sign-in (checked before saving), and leave the token as it is
  const save = (extra) => admin('/api/settings/services/proxmox/save', { url: mocks.urls.proxmox, key: '', ...extra });
  assert.match((await save({ consoleUser: 'root', consolePassword: 'x' })).data.error, /with its realm/);
  assert.match((await save({ consoleUser: PVE_LOGIN.user, consolePassword: 'wrong' })).data.error, /refused the console sign-in for root@pam/);
  const ok = await save({ consoleUser: PVE_LOGIN.user, consolePassword: PVE_LOGIN.password });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.match(ok.data.note, /Console sign-in works for root@pam/);
  assert.equal((await save({ consoleUser: PVE_LOGIN.user })).status, 200, 'a blank password keeps the saved one');
  const listed = (await admin('/api/settings/services')).data.services.find((x) => x.id === 'proxmox');
  assert.equal(listed.consoleUser, 'root@pam');
  assert.equal(listed.hasConsolePassword, true);
  assert.ok(!JSON.stringify(listed).includes(PVE_LOGIN.password));
  const r2 = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  const t2 = await terminal(r2.data.ticket, { cookie });
  await until(() => t2.screen.includes('root@signalbox:~# '), 'prompt with the console sign-in');
  t2.c.close();
  await until(() => mocks.state.termOpen === 0, 'closed');
  // Taking the console user away goes back to the token
  assert.equal((await save({ consoleUser: '' })).status, 200);
  assert.equal((await admin('/api/settings/services')).data.services.find((x) => x.id === 'proxmox').hasConsolePassword, false);
  mocks.state.pveTokenTerminals = true;
});

test('Terminals: at most four open at once per person', async () => {
  const cookie = admin.cookie();
  const ts = [];
  for (let i = 0; i < 4; i++) {
    const r = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
    const t = await terminal(r.data.ticket, { cookie });
    await until(() => t.notes.some((n) => n.t === 'ready'), 'ready');
    ts.push(t);
  }
  const fifth = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  assert.equal(fifth.status, 429);
  ts.forEach((t) => t.c.close());
  await until(() => mocks.state.termOpen === 0, 'all closed');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 })).status, 200);
});

test('Terminals: signing out closes them', async () => {
  const cookie = await signIn('tanner', 'correct-horse-battery');
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1', Cookie: cookie }, body: JSON.stringify(body) }).then((r) => r.json());
  const r = await post('/api/term/open', { node: 'pve', type: 'node' });
  const t = await terminal(r.ticket, { cookie });
  await until(() => t.notes.some((n) => n.t === 'ready'), 'ready');
  await post('/api/logout', {});
  await until(() => t.closed, 'closed after signing out');
  assert.match(t.notes.at(-1).text, /signed out/);
  await until(() => mocks.state.termOpen === 0, 'Proxmox side closed');
});
