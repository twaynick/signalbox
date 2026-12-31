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
  process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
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

test('the music library: albums, artists, songs and their audio, for everyone in the house', async () => {
  const home = (await mom('/api/music/home')).data;
  assert.deepEqual(home.newest.map((x) => x.title).slice(0, 2), ['In Rainbows', 'Punisher']);
  assert.equal(home.newest[0].cover, '/api/music/cover/al-0_0?size=300');
  const artists = (await mom('/api/music/artists')).data.items;
  assert.deepEqual(artists.map((x) => x.name), ['Phoebe Bridgers', 'Radiohead']);
  const rh = (await mom('/api/music/artist/ar-1')).data;
  assert.deepEqual(rh.albums.map((x) => x.title), ['In Rainbows', 'OK Computer'], 'newest first');
  const al = (await mom('/api/music/album/al-2')).data;
  assert.equal(al.title, 'OK Computer');
  assert.deepEqual(al.songs.map((x) => x.track), [1, 2, 3]);
  assert.equal(al.cover, '/api/music/cover/al-2_0?size=600');
  assert.equal((await mom('/api/music/album/nope')).status, 502);
  assert.equal((await mom('/api/music/album/..%2Fx')).status, 404);
  const found = (await mom('/api/music/find?q=punisher')).data;
  assert.equal(found.albums[0].title, 'Punisher');

  const cookie = await (async () => { const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username: 'mom', password: 'mom-password-1' }) }); return r.headers.get('set-cookie').split(';')[0]; })();
  const audio = await fetch(`${base}/api/music/stream/so-al-2-1`, { headers: { Cookie: cookie } });
  assert.equal(audio.status, 200);
  assert.equal(audio.headers.get('content-type'), 'audio/wav');
  assert.ok((await audio.arrayBuffer()).byteLength > 1000);
  assert.equal((await fetch(`${base}/api/music/stream/so-al-2-1`)).status, 401, 'signed in only');
  const cov = await fetch(`${base}/api/music/cover/al-2_0?size=600`, { headers: { Cookie: cookie } });
  assert.equal(cov.status, 200);
  assert.equal(cov.headers.get('content-type'), 'image/png');
  assert.equal((await mom('/api/music/played/so-al-2-1', {})).status, 200);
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

test('Proxmox: new containers and VMs, checked against what Proxmox lists, made as a job', async () => {
  const wait = async (id) => {
    for (let i = 0; i < 100; i++) {
      const j = (await admin(`/api/servers/jobs/${id}`)).data;
      if (j.state !== 'running') return j;
      await new Promise((r) => { setTimeout(r, 100); });
    }
    throw new Error('job never finished');
  };
  assert.equal((await mom('/api/servers/new')).status, 403);
  assert.equal((await mom('/api/servers/new', { type: 'lxc' })).status, 403);
  const o = (await admin('/api/servers/new')).data;
  assert.equal(o.node, 'pve');
  assert.equal(o.nextId, 101);
  assert.deepEqual(o.bridges, ['vmbr0', 'vmbr1']);
  assert.deepEqual(o.storages.rootdir.map((x) => x.id), ['local-lvm']);
  assert.deepEqual(o.storages.vztmpl.map((x) => x.id), ['local']);
  assert.deepEqual(o.templates.map((x) => x.name), ['debian-12-standard 12.7-1']);
  assert.deepEqual(o.downloads.map((x) => x.name), ['Alpine Linux 3.22', 'Ubuntu 24.04 Noble (standard)'], 'only plain OS templates not already downloaded');
  assert.deepEqual(o.clones, [{ vmid: 9000, name: 'debian-template' }]);
  assert.equal(o.isos.length, 2);

  const lxc = { type: 'lxc', node: 'pve', vmid: 120, name: 'media-box', template: 'local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst', storage: 'local-lvm', disk: 8, cores: 2, memory: 2048, swap: 512, bridge: 'vmbr0', ip: 'dhcp', password: 'hunter22', nesting: true, start: true, onboot: true };
  // Checked before anything reaches Proxmox
  for (const [bad, why] of [
    [{ vmid: 110 }, /ID 110 is taken. 101 is free/],
    [{ name: 'bad name!' }, /letters, numbers and dashes/],
    [{ storage: 'local' }, /storage that can hold container disks/],
    [{ template: 'local:vztmpl/../../etc/passwd' }, /Pick a template/],
    [{ bridge: 'vmbr9' }, /bridge Proxmox listed/],
    [{ ip: '10.0.0.5' }, /prefix/],
    [{ ip: '10.0.0.5/24', gw: 'router' }, /gateway/],
    [{ password: '', sshKeys: '' }, /root password or add an SSH key/],
    [{ password: '', sshKeys: 'not a key' }, /public SSH keys/],
    [{ cores: 0 }, /CPU cores/],
    [{ download: 'evil.tar.gz' }, /doesn't offer that template/],
  ]) {
    const r = await admin('/api/servers/new', { ...lxc, ...bad });
    assert.equal(r.status >= 400 && r.status < 500, true, JSON.stringify(bad));
    assert.match(r.data.error, why);
  }
  assert.equal(mocks.state.pveMade.length, 0);

  // A container from a downloaded template, with a static address, a key and nesting, started after
  const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq0m8Wq2p6J9d0n4y0bq1x8t6hJ7y8m2b0V7j3w5c0z tanner@laptop';
  const r = await admin('/api/servers/new', { ...lxc, ip: '192.168.1.50/24', gw: '192.168.1.1', vlan: 20, sshKeys: key });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.steps.map((x) => x.text), ['Make container media-box (120) from debian-12-standard 12.7-1', 'Start media-box']);
  const j = await wait(r.data.id);
  assert.equal(j.state, 'done', j.error);
  assert.deepEqual(j.steps.map((x) => x.state), ['ok', 'ok']);
  const made = mocks.state.pveMade[0];
  assert.equal(made.kind, 'lxc');
  assert.deepEqual({ ...made.params }, {
    vmid: '120', hostname: 'media-box', ostemplate: 'local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst', rootfs: 'local-lvm:8', cores: '2', memory: '2048', swap: '512',
    net0: 'name=eth0,bridge=vmbr0,tag=20,ip=192.168.1.50/24,gw=192.168.1.1,firewall=1', onboot: '1', unprivileged: '1', features: 'nesting=1', password: 'hunter22', 'ssh-public-keys': `${key}\n`, description: 'Made with SignalBox',
  });
  assert.ok(mocks.state.proxmoxActions.includes('lxc/120/start'));
  const listed = (await admin('/api/servers')).data.guests.find((g) => g.vmid === 120);
  assert.equal(listed && listed.status, 'running', 'the card shows it right away');

  // Download a template first; an older Proxmox refuses features for tokens, so it's made without and says so
  mocks.state.pveNoFeatures = true;
  const d = await admin('/api/servers/new', { ...lxc, vmid: 121, name: 'alpine', template: '', download: 'alpine-3.22-default_20250617_amd64.tar.xz', templateStorage: 'local', start: false });
  assert.equal(d.status, 200, JSON.stringify(d.data));
  const dj = await wait(d.data.id);
  mocks.state.pveNoFeatures = false;
  assert.equal(dj.state, 'done', dj.error);
  assert.equal(dj.steps[0].text, 'Download alpine-3.22-default 20250617 to local');
  assert.match(dj.notes[0], /nesting/);
  const dl = mocks.state.pveMade.find((m) => m.kind === 'download');
  assert.deepEqual({ ...dl.params }, { storage: 'local', template: 'alpine-3.22-default_20250617_amd64.tar.xz' });
  const alp = mocks.state.pveMade.filter((m) => m.kind === 'lxc').at(-1).params;
  assert.equal(alp.ostemplate, 'local:vztmpl/alpine-3.22-default_20250617_amd64.tar.xz');
  assert.equal(alp.features, undefined);
  assert.ok(!mocks.state.proxmoxActions.includes('lxc/121/start'));

  // A Windows VM gets UEFI, a TPM and a SATA disk; a Linux one VirtIO and the guest agent
  const vm = { type: 'qemu', node: 'pve', vmid: 130, name: 'win11', storage: 'local-lvm', disk: 64, cores: 4, memory: 8192, bridge: 'vmbr1', os: 'windows', iso: 'local:iso/Win11_24H2_English_x64.iso', start: false };
  assert.match((await admin('/api/servers/new', { ...vm, storage: 'local' })).data.error, /hold VM disks/);
  assert.match((await admin('/api/servers/new', { ...vm, iso: 'local:iso/nope.iso' })).data.error, /ISO Proxmox listed/);
  const w = await wait((await admin('/api/servers/new', vm)).data.id);
  assert.equal(w.state, 'done', w.error);
  const wp = mocks.state.pveMade.filter((m) => m.kind === 'qemu').at(-1).params;
  assert.equal(wp.bios, 'ovmf');
  assert.equal(wp.ostype, 'win11');
  assert.equal(wp.sata0, 'local-lvm:64,discard=on');
  assert.equal(wp.tpmstate0, 'local-lvm:1,version=v2.0');
  assert.equal(wp.ide2, 'local:iso/Win11_24H2_English_x64.iso,media=cdrom');
  assert.equal(wp.net0, 'e1000e,bridge=vmbr1,firewall=1');
  assert.equal(wp.cpu, 'x86-64-v2-AES');
  const l = await wait((await admin('/api/servers/new', { ...vm, vmid: 131, name: 'ubuntu', os: 'linux', iso: 'local:iso/ubuntu-24.04.1-live-server-amd64.iso', disk: 32 })).data.id);
  assert.equal(l.state, 'done', l.error);
  const lp = mocks.state.pveMade.filter((m) => m.kind === 'qemu').at(-1).params;
  assert.equal(lp.scsi0, 'local-lvm:32,iothread=1,discard=on');
  assert.equal(lp.agent, 'enabled=1');
  assert.equal(lp.ostype, 'l26');

  // Cloning a template: a full copy, then its cores and memory
  const c = await wait((await admin('/api/servers/new', { ...vm, vmid: 140, name: 'from-template', clone: 9000, cores: 2, memory: 4096, os: 'linux', start: true })).data.id);
  assert.equal(c.state, 'done', c.error);
  assert.deepEqual(c.steps.map((x) => x.text), ['Copy debian-template as from-template (140)', 'Set 2 cores and 4096 MB', 'Start from-template']);
  const cl = mocks.state.pveMade.find((m) => m.kind === 'clone');
  assert.equal(cl.from, 9000);
  assert.deepEqual({ ...cl.params }, { newid: '140', name: 'from-template', full: '1', storage: 'local-lvm', description: 'Made with SignalBox' });
  assert.deepEqual({ ...mocks.state.pveMade.find((m) => m.kind === 'config').params }, { cores: '2', memory: '4096', onboot: '0', net0: 'virtio,bridge=vmbr1,firewall=1' });

  // Proxmox's own reasons come through in plain words
  mocks.state.pveDeny = true;
  const no = await wait((await admin('/api/servers/new', { ...lxc, vmid: 150, name: 'denied' })).data.id);
  mocks.state.pveDeny = false;
  assert.equal(no.state, 'failed');
  assert.match(no.error, /didn't let the API token make the container \(it needs VM\.Allocate on \/vms\/150\)/);
  assert.deepEqual(no.steps.map((x) => x.state), ['fail', 'wait']);
  mocks.state.pveFailTask = true;
  const full = await wait((await admin('/api/servers/new', { ...lxc, vmid: 151, name: 'full' })).data.id);
  assert.equal(full.state, 'failed');
  assert.match(full.error, /couldn't make the container: unable to create CT 120 - no space left on device/);
  assert.ok(!JSON.stringify(full).includes('hunter22'), 'the password never comes back');
  assert.equal((await admin('/api/servers/jobs/nope-nope-no')).status, 404);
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
  assert.equal((await admin('/api/settings/services/immich/save', { url: mocks.urls.immich, key: KEYS.immich })).data.version, '4.0.1');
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
  assert.deepEqual(d.fans.map((f) => [f.name, f.on, f.percent]), [['Living Room Fan', true, 50]]);
  assert.deepEqual(d.doors.map((x) => [x.name, x.open]), [['Back door', true], ['Office window', false]]);
  assert.equal(d.doorsOpen, 1);
  assert.deepEqual(d.safety.map((x) => [x.name, x.alert]), [['Hall smoke', false]]);
  // Malfunction / trouble sensors aren't listed one by one: only the ones reporting a problem, plus a count
  assert.deepEqual(d.issues.map((x) => x.name), ['Garage Door Trouble']);
  assert.equal(d.issueCount, 1);
  assert.deepEqual(d.lowBatteries, [{ id: 'sensor.porch_sensor_battery', name: 'Porch sensor', percent: 12 }]);
  assert.deepEqual(d.climate[0].modes, ['off', 'heat', 'cool', 'heat_cool']);
  const log = (await admin('/api/home/activity')).data;
  assert.deepEqual(log.items.map((x) => x.text), ['Back door was opened', 'Front door was locked', 'Office window closed', 'Office window opened'], 'newest first, only things on the card');
  const act = (b) => admin('/api/home/action', b);
  assert.equal((await act({ action: 'light.dim', entity: 'light.kitchen', value: 40 })).status, 200);
  assert.equal((await act({ action: 'lock.unlock', entity: 'lock.front_door' })).status, 200);
  assert.equal((await act({ action: 'cover.open', entity: 'cover.garage_door' })).status, 200);
  assert.equal((await act({ action: 'climate.temp', entity: 'climate.hallway', value: 72 })).status, 200);
  assert.equal((await act({ action: 'lights.off' })).status, 200);
  assert.equal((await act({ action: 'fan.toggle', entity: 'fan.living_room' })).status, 200);
  assert.equal((await act({ action: 'climate.mode', entity: 'climate.hallway', value: 'cool' })).status, 200);
  assert.equal((await act({ action: 'climate.mode', entity: 'climate.hallway', value: 'dry' })).status, 400);
  assert.equal((await act({ action: 'cover.open', entity: 'cover.blinds' })).status, 404, 'only listed things');
  assert.equal((await act({ action: 'climate.temp', entity: 'climate.hallway', value: 120 })).status, 400);
  assert.equal((await act({ action: 'script.turn_on', entity: 'script.anything' })).status, 400);
  assert.equal((await mom('/api/home/action', { action: 'lock.unlock', entity: 'lock.front_door' })).status, 403);
  assert.deepEqual(mocks.state.haCalls, [
    'light.turn_on {"entity_id":"light.kitchen","brightness_pct":40}', 'lock.unlock {"entity_id":"lock.front_door"}',
    'cover.open_cover {"entity_id":"cover.garage_door"}', 'climate.set_temperature {"entity_id":"climate.hallway","temperature":72}', 'light.turn_off {"entity_id":["light.kitchen"]}',
    'fan.toggle {"entity_id":"fan.living_room"}', 'climate.set_hvac_mode {"entity_id":"climate.hallway","hvac_mode":"cool"}',
  ]);
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SignalBox': '1' }, body: JSON.stringify({ username: 'tanner', password: 'correct-horse-battery' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${base}/api/img/homeassistant?entity=camera.driveway`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${base}/api/img/homeassistant?entity=media_player.living_room_tv`, { headers: { Cookie: cookie } })).status, 200);
  assert.equal((await fetch(`${base}/api/img/homeassistant?entity=media_player.bedroom_tv`, { headers: { Cookie: cookie } })).status, 404);
  assert.notEqual((await fetch(`${base}/api/img/homeassistant?entity=camera.nope`, { headers: { Cookie: cookie } })).status, 200);
});

test('Home Assistant: TVs with a remote, plugs, blinds, temperatures, and picking what shows', async () => {
  const homeassistant = await import('../src/services/homeassistant.js');
  const fresh = async () => { homeassistant.clearCaches(); return (await admin('/api/home')).data; };
  const act = (b, who = admin) => who('/api/home/action', b);
  mocks.state.haCalls.length = 0;
  let d = await fresh();
  // The phone is a player too, but only there to pick
  assert.deepEqual(d.tvs.map((t) => [t.name, t.kind, t.state, t.app, t.brand]), [['Bedroom TV', 'tv', 'off', null, 'roku'], ['Living Room TV', 'tv', 'playing', 'SignalBox', 'roku'],
    ['Den Dot', 'speaker', 'idle', null, null], ['Everywhere', 'speaker', 'idle', null, null], ['Kitchen Echo', 'speaker', 'idle', null, null], ['Kitchen speaker', 'speaker', 'playing', null, null]]);
  assert.ok(!('remoteId' in d.tvs[0]) && !JSON.stringify(d).includes('mock-picture-token'));
  assert.deepEqual(d.tvs[1].can, { on: true, off: true, slide: false, step: true, mute: true, prev: true, next: true, play: true });
  assert.equal(d.tvs[5].percent, 35);
  assert.deepEqual(d.switches.map((x) => [x.name, x.on]), [['Christmas tree', false], ['Coffee maker', true]], 'not a camera\'s settings, not helpers');
  assert.deepEqual(d.blinds.map((x) => [x.name, x.percent, x.stops, x.slides, x.ask]), [['Blinds', 60, true, true, false], ['Side door', null, false, false, true]]);
  assert.deepEqual(d.sensors, [{ id: 'sensor.bedroom_temperature', name: 'Bedroom', temp: 70.6, humidity: 45 }], 'one line per room, and no server parts');

  const tv = 'media_player.living_room_tv';
  for (const b of [{ action: 'tv.key', value: 'ok' }, { action: 'tv.key', value: 'menu' }, { action: 'tv.text', value: 'the bear' }, { action: 'tv.louder' }, { action: 'tv.mute' }, { action: 'tv.app', value: 'Netflix' }, { action: 'tv.play' }, { action: 'tv.off' }]) {
    assert.equal((await act({ entity: tv, ...b })).status, 200, b.action);
  }
  assert.equal((await act({ action: 'tv.key', entity: 'media_player.bedroom_tv', value: 'home' })).status, 200);
  assert.equal((await act({ action: 'tv.volume', entity: 'media_player.kitchen_speaker', value: 50 })).status, 200);
  assert.equal((await act({ action: 'switch.toggle', entity: 'switch.coffee_maker' })).status, 200);
  assert.equal((await act({ action: 'blind.position', entity: 'cover.blinds', value: 20 })).status, 200);
  assert.equal((await act({ action: 'blind.stop', entity: 'cover.blinds' })).status, 200);
  const nope = [[{ action: 'tv.key', entity: tv, value: 'constructor' }, 400], [{ action: 'tv.key', entity: tv, value: 'poweroff' }, 400], [{ action: 'tv.app', entity: tv, value: 'Nope' }, 400], [{ action: 'tv.text', entity: tv, value: 'a\nb' }, 400],
    [{ action: 'tv.volume', entity: tv, value: 50 }, 400], [{ action: 'tv.key', entity: 'media_player.kitchen_speaker', value: 'ok' }, 400], [{ action: 'tv.volume', entity: 'media_player.kitchen_speaker', value: 101 }, 400],
    [{ action: 'tv.explode', entity: tv }, 400], [{ action: 'tv.off', entity: 'media_player.nope' }, 404], [{ action: 'blind.open', entity: 'cover.garage_door' }, 404], [{ action: 'blind.stop', entity: 'cover.side_door' }, 400], [{ action: 'switch.toggle', entity: 'light.kitchen' }, 404]];
  for (const [b, status] of nope) assert.equal((await act(b)).status, status, JSON.stringify(b));
  assert.equal((await act({ action: 'tv.off', entity: tv }, mom)).status, 403);
  const key = (id, k) => `remote.send_command {"entity_id":"${id}","command":["${k}"]}`;
  assert.deepEqual(mocks.state.haCalls, [key('remote.living_room_tv', 'select'), key('remote.living_room_tv', 'info'), key('remote.living_room_tv', 'Lit_the bear'),
    `media_player.volume_up {"entity_id":"${tv}"}`, `media_player.volume_mute {"entity_id":"${tv}","is_volume_muted":true}`, `media_player.select_source {"entity_id":"${tv}","source":"Netflix"}`,
    `media_player.media_play_pause {"entity_id":"${tv}"}`, `media_player.turn_off {"entity_id":"${tv}"}`, key('remote.bedroom_roku', 'home'), 'media_player.volume_set {"entity_id":"media_player.kitchen_speaker","volume_level":0.5}',
    'switch.toggle {"entity_id":"switch.coffee_maker"}', 'cover.set_cover_position {"entity_id":"cover.blinds","position":20}', 'cover.stop_cover {"entity_id":"cover.blinds"}']);

  // Picking and ordering, for this person only
  const kinds = (r) => Object.fromEntries(r.kinds.map((k) => [k.kind, k.items.map((x) => [x.id, x.on])]));
  let k = kinds((await admin('/api/home/devices')).data);
  assert.deepEqual(k.switches, [['switch.christmas_tree', true], ['switch.coffee_maker', true], ['switch.driveway_motion_detection', false], ['input_boolean.guest_mode', false], ['switch.office_echo_do_not_disturb', false], ['switch.rosie_child_lock', false]]);
  assert.ok(!k.alarms && !k.safety, 'the alarm and smoke sensors can\'t be switched off');
  assert.equal((await mom('/api/home/devices')).status, 403);
  assert.equal((await admin('/api/home/devices', { hide: ['nonsense'] })).status, 400);
  k = kinds((await admin('/api/home/devices', { hide: ['switch.christmas_tree', 'light.porch', 'binary_sensor.back_door'], show: ['input_boolean.guest_mode'], order: ['input_boolean.guest_mode', 'switch.coffee_maker', 'media_player.kitchen_speaker'] })).data);
  assert.deepEqual(k.switches[0], ['input_boolean.guest_mode', true]);
  d = await fresh();
  assert.deepEqual(d.switches.map((x) => x.name), ['Guest mode', 'Coffee maker']);
  assert.equal(d.tvs[0].name, 'Kitchen speaker');
  assert.deepEqual([d.lights.map((x) => x.name), d.doors.map((x) => x.name), d.doorsOpen], [['Kitchen'], ['Office window'], 0]);
  assert.equal((await act({ action: 'switch.toggle', entity: 'input_boolean.guest_mode' })).status, 200);
  assert.match(mocks.state.haCalls.at(-1), /^input_boolean\.toggle /);
  await admin('/api/home/devices', { reset: true });

  // Without the WebSocket: Rokus still get their remote when the names match, and only real plugs show by themselves
  mocks.state.haNoSocket = true;
  try {
    d = await fresh();
    assert.deepEqual(d.tvs.map((t) => t.brand), [null, 'roku', null, null, null]);
    assert.deepEqual(d.echos, []);
    assert.deepEqual(d.switches.map((x) => x.name), ['Coffee maker']);
    assert.deepEqual(d.sensors.map((x) => x.name), ['Bedroom']);
  } finally { mocks.state.haNoSocket = false; homeassistant.clearCaches(); }
});

test('Home Assistant: scenes, scripts, light colors and a vacuum', async () => {
  const homeassistant = await import('../src/services/homeassistant.js');
  const fresh = async () => { homeassistant.clearCaches(); return (await admin('/api/home')).data; };
  const act = (action, entity, value, who = admin) => who('/api/home/action', { action, entity, ...(value === undefined ? {} : { value }) });
  const set = (id, attributes, state) => fetch(`${mocks.urls.homeassistant}/__set`, { method: 'POST', headers: { Authorization: `Bearer ${KEYS.homeassistant}` }, body: JSON.stringify({ id, attributes, state }) });
  await set('light.kitchen', { color_mode: 'color_temp' }, 'on');
  let d = await fresh();
  assert.deepEqual(d.scenes.map((x) => [x.name, x.ask]), [['Bright', false], ['Movie night', false]], 'also one that was never used, not one that\'s gone');
  assert.deepEqual(d.scripts, [{ id: 'script.good_night', name: 'Good night', ask: false, on: false }, { id: 'script.open_garage', name: 'Open the garage', ask: true, on: false }], 'a hidden one is only there to pick');
  const [kitchen, porch] = d.lights;
  assert.deepEqual([kitchen.color, kitchen.whites, kitchen.kelvin, kitchen.hs], [true, { min: 2200, max: 6500 }, 2700, null]);
  assert.deepEqual([porch.color, porch.whites, porch.kelvin, porch.hs, porch.rgb], [false, null, null, null, null]);
  assert.deepEqual(d.vacuums, [{ id: 'vacuum.rosie', name: 'Rosie', state: 'docked', battery: 86, can: { start: true, pause: true, stop: true, dock: true, find: true }, speeds: ['quiet', 'standard', 'max'], speed: 'standard' }]);
  assert.ok(!d.switches.some((x) => /Rosie/.test(x.name)), 'not a vacuum\'s own settings');
  mocks.state.haCalls.length = 0;
  for (const a of [['scene.run', 'scene.movie_night'], ['script.run', 'script.good_night'], ['script.stop', 'script.good_night'], ['light.color', 'light.kitchen', [230, 100]], ['light.white', 'light.kitchen', 4000],
    ['vacuum.start', 'vacuum.rosie'], ['vacuum.pause', 'vacuum.rosie'], ['vacuum.dock', 'vacuum.rosie'], ['vacuum.speed', 'vacuum.rosie', 'max']]) assert.equal((await act(...a)).status, 200, a.join());
  assert.deepEqual(mocks.state.haCalls, ['scene.turn_on {"entity_id":"scene.movie_night"}', 'script.turn_on {"entity_id":"script.good_night"}', 'script.turn_off {"entity_id":"script.good_night"}',
    'light.turn_on {"entity_id":"light.kitchen","hs_color":[230,100]}', 'light.turn_on {"entity_id":"light.kitchen","color_temp_kelvin":4000}', 'vacuum.start {"entity_id":"vacuum.rosie"}', 'vacuum.pause {"entity_id":"vacuum.rosie"}',
    'vacuum.return_to_base {"entity_id":"vacuum.rosie"}', 'vacuum.set_fan_speed {"entity_id":"vacuum.rosie","fan_speed":"max"}']);
  for (const [a, status] of [[['scene.run', 'script.good_night'], 404], [['scene.run', 'scene.gone'], 404], [['script.run', 'script.nope'], 404], [['light.color', 'light.porch', [1, 1]], 400], [['light.white', 'light.porch', 3000], 400],
    [['light.color', 'light.kitchen', [361, 1]], 400], [['light.color', 'light.kitchen', 'red'], 400], [['light.color', 'light.kitchen', [1, '2']], 400], [['light.white', 'light.kitchen', 1000], 400], [['light.white', 'light.kitchen'], 400],
    [['vacuum.constructor', 'vacuum.rosie'], 400], [['vacuum.speed', 'vacuum.rosie', 'turbo'], 400]]) assert.equal((await act(...a)).status, status, a.join());
  assert.equal((await act('scene.run', 'scene.movie_night', undefined, mom)).status, 403);
  await set('vacuum.rosie', { supported_features: 8192 });
  homeassistant.clearCaches();
  for (const what of ['find', 'pause', 'dock', 'speed']) assert.equal((await act(`vacuum.${what}`, 'vacuum.rosie', 'max')).status, 400, what);
  // A bulb with colors but no whites of its own: Home Assistant mixes them
  await set('light.kitchen', { supported_color_modes: ['rgb'], color_mode: 'rgb', hs_color: [10, 80], rgb_color: [255, 80, 51] });
  d = await fresh();
  assert.deepEqual([d.lights[0].color, d.lights[0].whites, d.lights[0].kelvin, d.lights[0].hs], [true, { min: 2000, max: 6500 }, null, [10, 80]]);
  // Only warm to cool, and numbers Home Assistant hasn't got yet
  await set('light.kitchen', { supported_color_modes: ['color_temp'], color_mode: null, hs_color: null, rgb_color: null });
  d = await fresh();
  assert.deepEqual([d.lights[0].color, d.lights[0].whites, d.lights[0].kelvin, d.lights[0].hs, d.lights[0].rgb], [false, { min: 2200, max: 6500 }, null, null, null]);
  assert.equal((await act('light.color', 'light.kitchen', [1, 1])).status, 400);
  const k = Object.fromEntries((await admin('/api/home/devices')).data.kinds.map((x) => [x.kind, x.items.map((i) => [i.name, i.on])]));
  assert.deepEqual([k.scripts, k.vacuums], [[['Good night', true], ['Helper', false], ['Open the garage', true]], [['Rosie', true]]]);
  homeassistant.clearCaches();
});

test('Home Assistant: commands for an Echo, through either Alexa integration, and each person\'s own list', async () => {
  const homeassistant = await import('../src/services/homeassistant.js');
  homeassistant.clearCaches();
  const d = (await admin('/api/home')).data;
  assert.deepEqual(d.echos, [{ id: 'media_player.den_dot', name: 'Den Dot' }, { id: 'media_player.kitchen_echo', name: 'Kitchen Echo' }, { id: 'notify.office_echo_speak', name: 'Office Echo' }], 'not the phone app or a speaker group');
  assert.equal(d.alexa.commands.length, 2);
  assert.deepEqual(d.routines, [{ id: 'button.me_example_com_lights_off_at_sunrise', name: 'Lights off at sunrise' }, { id: 'button.me_example_com_movie_time', name: 'Movie time' }], 'no email address, no restart buttons');
  assert.equal((await admin('/api/home/action', { action: 'routine.run', entity: 'button.me_example_com_movie_time' })).status, 200);
  assert.equal((await admin('/api/home/action', { action: 'routine.run', entity: 'button.kitchen_echo_restart' })).status, 404);
  assert.deepEqual(mocks.state.haCalls.at(-1), 'button.press {"entity_id":"button.me_example_com_movie_time"}');
  mocks.state.haCalls.length = 0;
  const say = (entity, value, who = admin) => who('/api/home/action', { action: 'echo.say', entity, value });
  for (const e of d.echos) assert.equal((await say(e.id, ' Turn off all my lights ')).status, 200);
  assert.deepEqual(mocks.state.haCalls, ['media_player.play_media {"entity_id":"media_player.den_dot","media_content_type":"custom","media_content_id":"Turn off all my lights"}',
    'alexa_devices.send_text_command {"device_id":"dev-echo1","text_command":"Turn off all my lights"}', 'alexa_devices.send_text_command {"device_id":"dev-echo2","text_command":"Turn off all my lights"}']);
  for (const v of ['', '  ', 'a\nb', 'x'.repeat(201), 5, undefined]) assert.equal((await say('media_player.kitchen_echo', v)).status, 400);
  assert.equal((await say('media_player.kitchen_speaker', 'hi')).status, 404, 'only an Echo');
  assert.equal((await say('media_player.kitchen_echo', 'hi', mom)).status, 403);
  mocks.state.haAlexaDown = true;
  try { assert.match((await say('media_player.kitchen_echo', 'hi')).data.error, /Alexa didn't take that/); } finally { mocks.state.haAlexaDown = false; }
  const save = (b, who = admin) => who('/api/home/alexa', b);
  assert.deepEqual((await save({ commands: [{ say: ' Good night ', echo: 'media_player.kitchen_echo', junk: 1 }], echo: 'notify.office_echo_speak' })).data, { commands: [{ say: 'Good night', echo: 'media_player.kitchen_echo' }], echo: 'notify.office_echo_speak' });
  assert.deepEqual((await save({ commands: [] })).data, { commands: [], echo: 'notify.office_echo_speak' }, 'none is fine too, and the Echo stays picked');
  for (const b of [{ commands: 'x' }, { commands: [{ say: '' }] }, { commands: [null] }, { commands: [{ say: 'hi', echo: '<b>' }] }, { echo: 'x' }, { commands: Array(31).fill({ say: 'hi' }) }]) assert.equal((await save(b)).status, 400, JSON.stringify(b));
  assert.equal((await save({ commands: [] }, mom)).status, 403);
  homeassistant.clearCaches();
});

test('Home Assistant: the camera that looks at a TV is remembered for each person', async () => {
  const save = (b, who = admin) => who('/api/home/tv-camera', b);
  const tv = 'media_player.living_room_tv';
  assert.deepEqual((await admin('/api/home')).data.tvCameras, {});
  assert.deepEqual((await save({ tv, camera: 'camera.living_room', zoom: [40.4, 61] })).data, { [tv]: { camera: 'camera.living_room', zoom: [40, 61] } });
  await admin('/api/home/devices', { hide: ['camera.living_room'] });
  const d = (await admin('/api/home')).data;
  assert.equal(d.tvCameras[tv].camera, 'camera.living_room');
  assert.ok(!d.cameras.some((c) => c.id === 'camera.living_room') && d.allCameras.some((c) => c.id === 'camera.living_room'), 'a camera that isn\'t on the card can still be picked');
  await admin('/api/home/devices', { reset: true });
  for (const [size, asked] of [['small', '?width=640&height=360'], ['medium', '?width=1280&height=720'], ['', ''], ['constructor', '']]) {
    const res = await fetch(`${base}/api/img/homeassistant?entity=camera.living_room&size=${size}`, { headers: { Cookie: admin.cookie() } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'private, max-age=60');
    await res.arrayBuffer();
    assert.equal(mocks.state.haCamSize, asked);
  }
  for (const b of [{ tv, camera: 'light.kitchen' }, { tv: 'camera.driveway', camera: 'camera.driveway' }, { camera: 'camera.driveway' }, { tv }, { tv, camera: 'camera.driveway', zoom: [1] }, { tv, camera: 'camera.driveway', zoom: [1, 101] }, { tv, camera: 'camera.driveway', zoom: 'x' }]) assert.equal((await save(b)).status, 400, JSON.stringify(b));
  assert.equal((await save({ tv, camera: null }, mom)).status, 403);
  assert.deepEqual((await save({ tv, camera: null })).data, {});
});

test('Home Assistant alarm: arm, disarm, codes, and the code never reaches the log', async () => {
  const homeassistant = await import('../src/services/homeassistant.js');
  const set = (b) => fetch(`${mocks.urls.homeassistant}/__set`, { method: 'POST', headers: { Authorization: `Bearer ${KEYS.homeassistant}` }, body: JSON.stringify({ id: 'alarm_control_panel.house', ...b }) });
  const act = (action, code, who = admin) => who('/api/home/action', { action, entity: 'alarm_control_panel.house', ...(code === undefined ? {} : { code }) });
  // SignalBox remembers Home Assistant's answers for 3 s
  const fresh = async () => { homeassistant.clearCaches(); return (await admin('/api/home')).data; };
  const logged = [];
  const real = console.error;
  console.error = (...a) => { logged.push(a.join(' ')); };
  try {
    mocks.state.haCalls.length = 0;
    mocks.state.haArmMs = 60;
    assert.deepEqual((await fresh()).alarms, [{ id: 'alarm_control_panel.house', name: 'Alarm', state: 'disarmed', home: true, away: true, code: 'number', codeToArm: false }]);
    assert.equal((await act('alarm.arm_away', undefined, mom)).status, 403, 'admins only, like unlocking the door');
    assert.equal((await act('alarm.arm_away')).status, 200);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await fresh()).alarms[0].state, 'armed_away');
    const none = await act('alarm.disarm');
    assert.equal(none.status, 400);
    assert.equal(none.data.needsCode, true);
    const wrong = await act('alarm.disarm', '9753');
    assert.equal(wrong.status, 422);
    assert.match(wrong.data.error, /Check the code/);
    assert.equal(wrong.data.needsCode, true);
    assert.equal((await fresh()).alarms[0].state, 'armed_away');
    assert.equal((await act('alarm.disarm', 9753)).status, 400, 'a code is text');
    assert.equal((await act('alarm.disarm', 'x'.repeat(40))).status, 400);
    assert.equal((await act('alarm.disarm', '1234')).status, 200);
    assert.equal((await fresh()).alarms[0].state, 'disarmed');
    assert.equal((await act('alarm.trigger')).status, 400, 'nothing here can set it off');
    // A panel that wants a code to arm too, and one that can't arm home
    await set({ attributes: { code_arm_required: true, supported_features: 2 } });
    assert.deepEqual((({ home, away, codeToArm }) => ({ home, away, codeToArm }))((await fresh()).alarms[0]), { home: false, away: true, codeToArm: true });
    assert.equal((await act('alarm.arm_home', '1234')).status, 400);
    assert.equal((await act('alarm.arm_away')).data.needsCode, true);
    // One that never said it wants a code, but does: the card is told to ask
    await set({ attributes: { code_format: null, supported_features: 3 } });
    await fresh();
    assert.equal((await act('alarm.arm_home')).data.needsCode, true);
    await set({ state: 'triggered' });
    assert.equal((await fresh()).alerts, 1, 'not "All systems normal" while it goes off');
    await set({ state: 'unavailable' });
    assert.equal((await fresh()).alarms[0].state, 'unavailable', 'still on the card when it can\'t be reached');
    assert.deepEqual(mocks.state.haCalls, [
      'alarm_control_panel.alarm_arm_away {"entity_id":"alarm_control_panel.house"}', 'alarm_control_panel.alarm_disarm {"entity_id":"alarm_control_panel.house","code":"9753"}',
      'alarm_control_panel.alarm_disarm {"entity_id":"alarm_control_panel.house","code":"1234"}', 'alarm_control_panel.alarm_arm_home {"entity_id":"alarm_control_panel.house"}',
    ]);
    assert.ok(logged.some((x) => /didn't accept/.test(x)), 'the failure is logged');
    assert.ok(!logged.some((x) => /9753|1234/.test(x)), 'the code is not');
  } finally {
    console.error = real;
    await set({ state: 'disarmed', attributes: { code_format: 'number', code_arm_required: false, supported_features: 3 } });
    homeassistant.clearCaches();
  }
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
  assert.equal((await admin('/api/term/open', { node: 'pve', type: 'qemu', vmid: 9000 })).status, 404, 'templates have no screen');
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

test('Terminals: a console user with two-factor sign-in is asked for the code once', async () => {
  const cookie = admin.cookie();
  mocks.state.pveTokenTerminals = false;
  mocks.state.pveTfa = true;
  const save = (extra) => admin('/api/settings/services/proxmox/save', { url: mocks.urls.proxmox, key: '', ...extra });
  const ok = await save({ consoleUser: PVE_LOGIN.user, consolePassword: PVE_LOGIN.password });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.match(ok.data.note, /two-factor sign-in, so the first terminal asks for a code/);
  const ask = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  assert.equal(ask.status, 428);
  assert.equal(ask.data.needTfa, true);
  const wrong = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110, tfa: '000000' });
  assert.equal(wrong.status, 428);
  assert.match(wrong.data.error, /didn't accept that code/);
  // A wrong code starts over, so the right one needs a fresh half ticket: the server gets it itself
  const r = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110, tfa: '123 456' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const t = await terminal(r.data.ticket, { cookie });
  await until(() => t.screen.includes('root@signalbox:~# '), 'prompt after the two-factor code');
  t.c.close();
  // The next one doesn't ask again
  const again = await admin('/api/term/open', { node: 'pve', type: 'lxc', vmid: 110 });
  assert.equal(again.status, 200);
  const t2 = await terminal(again.data.ticket, { cookie });
  await until(() => t2.notes.some((n) => n.t === 'ready'), 'ready');
  t2.c.close();
  await until(() => mocks.state.termOpen === 0, 'closed');
  assert.equal((await save({ consoleUser: '' })).status, 200);
  mocks.state.pveTfa = false;
  mocks.state.pveTokenTerminals = true;
});

test('Screens: a VM\'s VNC goes both ways, with a password made for that connection only', async () => {
  const cookie = admin.cookie();
  assert.equal((await mom('/api/term/open', { node: 'pve', type: 'qemu', vmid: 100 })).status, 403);
  const see = async () => {
    const r = await admin('/api/term/open', { node: 'pve', type: 'qemu', vmid: 100 });
    assert.deepEqual([r.data.title, r.data.screen], ['homeassistant (100)', true]);
    const t = await terminal(r.data.ticket, { cookie });
    await until(() => t.notes.some((n) => n.t === 'ready'), 'ready');
    await until(() => t.screen.startsWith('RFB 003.008'), 'VNC');
    return t;
  };
  const t = await see();
  assert.match(t.notes.at(-1).password, /^pw/);
  t.c.send('text is ignored');
  t.c.send(Buffer.from('RFB 003.008\n'));
  await until(() => t.screen.length === 14, 'its answer');
  t.c.close();
  await until(() => !mocks.state.vnc.open, 'Proxmox side closed');
  // An older Proxmox takes the ticket as the password. Only the 8 characters VNC uses leave SignalBox
  mocks.state.pveOldVnc = true;
  const t2 = await see();
  assert.equal(t2.notes.at(-1).password.length, 8);
  t2.c.close();
  delete mocks.state.pveOldVnc;
  // A VM that uses a serial port as its display is a terminal
  mocks.state.pveCfg[100] = { vga: 'serial0' };
  const r = await admin('/api/term/open', { node: 'pve', type: 'qemu', vmid: 100 });
  assert.equal(r.data.screen, false);
  const t3 = await terminal(r.data.ticket, { cookie });
  await until(() => t3.screen.includes('Welcome'), 'a terminal');
  t3.c.close();
  delete mocks.state.pveCfg[100];
  await until(() => mocks.state.termOpen === 0, 'closed');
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

test('Glances and Beszel: one Hosts list, down machines first, the same machine only once', async () => {
  const g = await admin('/api/settings/services/glances/save', { url: mocks.urls.glances, username: '', password: '' });
  assert.equal(g.status, 200, JSON.stringify(g.data));
  assert.equal(g.data.version, 'API 4');
  assert.equal(g.data.as, 'pve');
  assert.match((await admin('/api/settings/services/glances/test', { url: mocks.urls.speedtest, username: '', password: '' })).data.error, /doesn't look like Glances|refused/);
  assert.match((await admin('/api/settings/services/beszel/test', { url: mocks.urls.beszel, ...LOGINS.beszel, password: 'nope' })).data.error, /refused that email and password/);
  const b = await admin('/api/settings/services/beszel/save', { url: mocks.urls.beszel, ...LOGINS.beszel });
  assert.equal(b.status, 200, JSON.stringify(b.data));
  assert.match(b.data.note, /Sees 3 systems/);
  const d = (await admin('/api/hosts')).data;
  assert.deepEqual(d.hosts.map((x) => [x.name, x.source, x.up]), [['pi-garage', 'beszel', false], ['nas', 'beszel', true], ['pve', 'beszel', true]], 'pve from Glances is the same machine as pve in Beszel');
  assert.equal(d.down, 1);
  const nas = d.hosts.find((x) => x.name === 'nas');
  assert.deepEqual([nas.cpu, nas.mem, nas.disk, nas.temp, nas.updates, nas.failedServices], [8.2, 44.1, 81.5, 41, 12, 1]);
  // Without Beszel, Glances' own entry shows with its disks
  const store = await import('../src/store.js');
  const saved = store.get().services.beszel;
  delete store.get().services.beszel;
  (await import('../src/services/hosts.js')).clearCaches();
  const only = (await admin('/api/hosts')).data.hosts;
  assert.equal(only.length, 1);
  assert.deepEqual([only[0].name, only[0].cpu, only[0].mem, only[0].uptime, only[0].temp, only[0].cores], ['pve', 23.4, 61.2, 14 * 86400 + 3 * 3600 + 12 * 60 + 45, 54, 12]);
  assert.deepEqual(only[0].disks.map((x) => x.name), ['/', '/tank'], 'small and system mounts are left out');
  store.get().services.beszel = saved;
  (await import('../src/services/hosts.js')).clearCaches();
  assert.equal((await mom('/api/hosts')).status, 403);
});

test('Syncthing: folders with progress and errors, devices, rescan', async () => {
  assert.match((await admin('/api/settings/services/syncthing/test', { url: mocks.urls.syncthing, key: 'nope' })).data.error, /refused the API key/);
  assert.equal((await admin('/api/settings/services/syncthing/save', { url: mocks.urls.syncthing, key: KEYS.syncthing })).data.version, '1.29.2');
  const d = (await admin('/api/sync')).data;
  assert.deepEqual(d.folders.map((f) => [f.label, f.state, f.pct]), [['Documents', 'error', 100], ['Old backups', 'paused', 100], ['Phone photos', 'syncing', 75]]);
  assert.deepEqual(d.devices.map((x) => [x.name, x.connected]), [['Pixel', true], ['Laptop', false]]);
  assert.deepEqual([d.problems, d.online], [1, 1]);
  assert.equal((await admin('/api/sync/rescan', {})).data.message, 'Syncthing is rescanning every folder');
  assert.equal(mocks.state.syncScans, 1);
  assert.equal((await mom('/api/sync/rescan', {})).status, 403);
});

test('Tdarr: queues, done, failed, saved space and workers', async () => {
  assert.match((await admin('/api/settings/services/tdarr/test', { url: mocks.urls.tdarr, key: '' })).data.error, /refused the API key/);
  const ok = await admin('/api/settings/services/tdarr/save', { url: mocks.urls.tdarr, key: KEYS.tdarr });
  assert.equal(ok.data.version, '2.45.01');
  const d = (await admin('/api/tdarr')).data;
  assert.deepEqual([d.queue, d.done, d.failed, d.savedBytes], [52, 6820, 9, 812.4e9]);
  assert.deepEqual(d.working.map((w) => [w.file, w.pct]), [['The.Bear.S04E01.mkv', 63.2], ['Dune.2021.mkv', 12.5]]);
  assert.equal((await mom('/api/tdarr')).status, 403);
});

test('Nextcloud: an admin app password, server info', async () => {
  assert.match((await admin('/api/settings/services/nextcloud/test', { url: mocks.urls.nextcloud, username: 'admin', password: 'wrong' })).data.error, /refused that username and app password/);
  assert.equal((await admin('/api/settings/services/nextcloud/save', { url: mocks.urls.nextcloud, ...LOGINS.nextcloud })).data.version, '31.0.4.1');
  const d = (await admin('/api/nextcloud')).data;
  assert.deepEqual([d.users, d.files, d.shares, d.freeBytes, d.appUpdates, d.active.day], [4, 183422, 37, 1.9e12, 2, 3]);
  assert.deepEqual(d.appUpdateNames, ['calendar', 'deck']);
  assert.ok(!JSON.stringify((await admin('/api/settings/services')).data).includes(LOGINS.nextcloud.password));
});

test('Gluetun: VPN status, public IP and forwarded port with an API key; routes the role leaves out are skipped', async () => {
  assert.match((await admin('/api/settings/services/gluetun/test', { url: mocks.urls.gluetun })).data.error, /wants a sign-in/);
  assert.match((await admin('/api/settings/services/gluetun/test', { url: mocks.urls.gluetun, key: 'wrong' })).data.error, /refused the API key/);
  const ok = await admin('/api/settings/services/gluetun/save', { url: mocks.urls.gluetun, key: KEYS.gluetun });
  assert.equal(ok.status, 200);
  const d = (await admin('/api/vpn')).data;
  assert.deepEqual([d.up, d.status, d.ip, d.country, d.city, d.port, d.dns], [true, 'running', '185.65.134.77', 'Switzerland', 'Zurich', 51413, '']);
  assert.equal((await mom('/api/vpn')).status, 403);
  assert.ok(!JSON.stringify((await admin('/api/settings/services')).data).includes(KEYS.gluetun));
});

test('Scrutiny: every drive, failed first, archived ones left out', async () => {
  const ok = await admin('/api/settings/services/scrutiny/save', { url: mocks.urls.scrutiny });
  assert.equal(ok.status, 200);
  const d = (await admin('/api/drives')).data;
  assert.deepEqual(d.drives.map((x) => [x.name, x.status]), [['Old parity', 'failed'], ['sdb', 'warn'], ['nvme0', 'passed'], ['sda', 'passed']]);
  assert.deepEqual([d.failed, d.warn, d.hottest], [1, 1, 46]);
  const sda = d.drives.find((x) => x.name === 'sda');
  assert.deepEqual([sda.device, sda.model, sda.bytes, sda.temp, sda.hours, sda.host], ['/dev/sda', 'ST8000VN004', 8e12, 34, 21880, 'pve']);
  assert.equal((await admin('/api/settings/services/scrutiny/test', { url: mocks.urls.vaultwarden })).data.error, 'That doesn\'t look like Scrutiny (use the address of its web app, usually port 8080)');
});

test('Gatus: endpoints join the Uptime card next to Uptime Kuma, with basic auth', async () => {
  assert.match((await admin('/api/settings/services/gatus/test', { url: mocks.urls.gatus })).data.error, /asks for a sign-in/);
  assert.match((await admin('/api/settings/services/gatus/test', { url: mocks.urls.gatus, username: 'gatus', password: 'nope' })).data.error, /refused that username and password/);
  assert.equal((await admin('/api/settings/services/gatus/save', { url: mocks.urls.gatus, ...LOGINS.gatus })).status, 200);
  const u = (await admin('/api/uptime')).data;
  const g = u.monitors.filter((m) => m.source === 'gatus');
  assert.deepEqual(g.map((m) => [m.name, m.status, m.uptime24h]), [['public / Website', 'down', 97.12], ['home / Home Assistant', 'up', 100], ['Router', 'up', 100]]);
  assert.equal(g[0].error, 'context deadline exceeded');
  assert.equal(g[1].ms, 38);
  assert.equal(u.monitors.filter((m) => m.source === 'uptimekuma').length, 4, 'Uptime Kuma is still there');
  assert.deepEqual([u.down, u.total], [2, 7]);
  assert.equal(u.monitors[0].status, 'down');
});

test('Traefik and Nginx Proxy Manager: one Reverse proxy list, broken first, certificates expiring', async () => {
  const t = await admin('/api/settings/services/traefik/save', { url: mocks.urls.traefik });
  assert.equal(t.data.version, '3.5.2');
  assert.match((await admin('/api/settings/services/npm/test', { url: mocks.urls.npm, username: 'admin@example.com', password: 'wrong' })).data.error, /refused that email and password/);
  const n = await admin('/api/settings/services/npm/save', { url: mocks.urls.npm, ...LOGINS.npm });
  assert.equal(n.data.version, '2.13.4');
  const logins = mocks.state.npmLogins;
  const d = (await admin('/api/proxies')).data;
  assert.deepEqual(d.sites.map((x) => [x.source, x.name, x.status]), [
    ['traefik', 'grafana', 'error'], ['npm', 'photos.example.com', 'error'], ['traefik', 'wiki', 'error'],
    ['npm', 'sonarr.example.com', 'warn'],
    ['traefik', 'jellyfin', 'ok'], ['npm', 'old.example.com', 'off'],
  ]);
  const g = d.sites.find((x) => x.name === 'grafana');
  assert.deepEqual(g.domains, ['grafana.example.com', 'stats.example.com']);
  assert.match(g.note, /does not exist/);
  assert.equal(d.sites.find((x) => x.name === 'wiki').note, '1 of 1 servers down');
  assert.equal(d.sites.find((x) => x.name === 'photos.example.com').note, 'nginx: [emerg] host not found in upstream "immich"');
  assert.equal(d.sites.find((x) => x.name === 'jellyfin').target, 'http://172.18.0.5:8096');
  assert.equal(d.sites.find((x) => x.name === 'sonarr.example.com').target, 'http://192.168.1.20:8989');
  assert.ok(!d.sites.some((x) => x.name === 'api'), 'Traefik\'s own routers are left out');
  assert.deepEqual(d.certsSoon.map((x) => x.name), ['sonarr.example.com']);
  assert.ok([5, 6].includes(d.certsSoon[0].days));
  assert.deepEqual([d.problems, d.warnings], [3, 1]);
  // The NPM token is reused, not a new sign-in each time
  (await import('../src/services/proxies.js')).overview.clear();
  await admin('/api/proxies');
  assert.equal(mocks.state.npmLogins, logins + 1);
  assert.ok(!JSON.stringify((await admin('/api/settings/services')).data).includes(LOGINS.npm.password));
  assert.equal((await mom('/api/proxies')).status, 403);
});

test('Vaultwarden: up or down and its version on the Services card, nothing else', async () => {
  assert.equal((await admin('/api/settings/services/vaultwarden/save', { url: mocks.urls.vaultwarden })).data.version, '1.35.1');
  const h = (await admin('/api/health')).data;
  const v = h.services.find((x) => x.id === 'vaultwarden');
  assert.deepEqual([v.up, v.version, v.category], [true, '1.35.1', 'Security']);
});

test('Readers: Kavita, Komga, Grimmory and BookOrbit on one Reading card, covers through SignalBox', async () => {
  assert.match((await admin('/api/settings/services/kavita/test', { url: mocks.urls.kavita, key: 'nope' })).data.error, /Kavita refused the API key/);
  assert.equal((await admin('/api/settings/services/kavita/save', { url: mocks.urls.kavita, key: KEYS.kavita })).data.version, '0.8.8.3');
  assert.match((await admin('/api/settings/services/komga/test', { url: mocks.urls.komga, key: 'nope' })).data.error, /Komga refused the API key/);
  assert.equal((await admin('/api/settings/services/komga/save', { url: mocks.urls.komga, key: KEYS.komga })).data.version, '1.23.4');
  assert.match((await admin('/api/settings/services/grimmory/test', { url: mocks.urls.grimmory, username: 'tanner', password: 'nope' })).data.error, /refused that username and password/);
  assert.equal((await admin('/api/settings/services/grimmory/save', { url: mocks.urls.grimmory, ...LOGINS.grimmory })).data.version, 'v2.3.1');
  assert.match((await admin('/api/settings/services/bookorbit/test', { url: mocks.urls.bookorbit, key: 'bok_nope' })).data.error, /BookOrbit refused the API key/);
  assert.equal((await admin('/api/settings/services/bookorbit/save', { url: mocks.urls.bookorbit, key: KEYS.bookorbit })).status, 200);

  const logins = mocks.state.kavitaLogins;
  const d = (await admin('/api/reading')).data;
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.sources.map((x) => x.id), ['kavita', 'komga', 'grimmory', 'bookorbit']);
  const by = Object.fromEntries(d.sources.map((x) => [x.id, x]));
  assert.deepEqual(by.kavita.totals, { books: 5420, series: 212, bytes: 182e9 });
  assert.deepEqual(by.kavita.reading.map((x) => [x.title, x.pct, x.path]), [['Frieren', 45, '/library/1/series/7'], ['Dune', 50, '/library/2/series/9']]);
  assert.deepEqual(by.kavita.recent.map((x) => x.title), ['Dandadan', 'Frieren']);
  assert.equal(by.kavita.links.local, mocks.urls.kavita);
  assert.deepEqual(by.komga.totals, { books: 1311, series: 88, bytes: null });
  assert.deepEqual(by.komga.reading.map((x) => [x.title, x.sub, x.pct, x.path]), [['Chapter Fifty-Eight', 'Saga', 25, '/book/0B7K']]);
  assert.deepEqual(by.komga.recent.map((x) => [x.title, x.sub, x.path]), [['Monstress', '9 books', '/series/0S1A']]);
  assert.deepEqual(by.grimmory.totals.books, 2140);
  assert.deepEqual(by.grimmory.reading.map((x) => [x.title, x.sub, x.pct]), [['Project Hail Mary', 'Andy Weir', 63]]);
  assert.deepEqual(by.bookorbit.totals, { books: 934, series: 77, bytes: 41e9 });
  assert.deepEqual(by.bookorbit.reading.map((x) => [x.title, x.pct]), [['Piranesi', 40], ['Dungeon Crawler Carl', 85]], 'reading and listening together, once each');
  assert.equal(by.bookorbit.recent[0].cover, null, 'no cover: no picture to ask for');
  assert.equal(mocks.state.kavitaLogins, logins + 1, 'one Kavita sign-in for the whole card');

  for (const src of d.sources) {
    const withCover = [...src.reading, ...src.recent].find((x) => x.cover);
    const res = await fetch(base + withCover.cover, { headers: { Cookie: admin.cookie() } });
    assert.equal(res.status, 200, `${src.id} cover`);
    assert.match(res.headers.get('content-type'), /^image\//);
  }
  for (const bad of ['svc=kavita&id=../../x', 'svc=nope&id=1', 'svc=komga&id=x1']) {
    assert.equal((await fetch(`${base}/api/img/reader?${bad}`, { headers: { Cookie: admin.cookie() } })).status, 404, bad);
  }
  assert.equal((await mom('/api/reading')).status, 403);
  const settings = JSON.stringify((await admin('/api/settings/services')).data);
  for (const secret of [KEYS.kavita, KEYS.komga, KEYS.bookorbit, LOGINS.grimmory.password]) assert.ok(!settings.includes(secret));
});

test('Calibre-Web joins the Reading card through its OPDS feed, with basic auth', async () => {
  assert.match((await admin('/api/settings/services/calibreweb/test', { url: mocks.urls.calibreweb, username: 'tanner', password: 'nope' })).data.error, /refused that username and password/);
  assert.match((await admin('/api/settings/services/calibreweb/test', { url: mocks.urls.calibreweb })).data.error, /wants a sign-in/);
  const ok = await admin('/api/settings/services/calibreweb/save', { url: mocks.urls.calibreweb, ...LOGINS.calibreweb });
  assert.equal(ok.data.note, '1,342 books');
  const d = (await admin('/api/reading')).data;
  const cw = d.sources.find((x) => x.id === 'calibreweb');
  assert.deepEqual(cw.totals, { books: 1342, series: 140, bytes: null });
  assert.deepEqual(cw.recent.map((x) => [x.title, x.sub, x.path]), [['Project Hail Mary', 'Andy Weir', '/book/41'], ['Piranesi & Other Stories', 'Susanna Clarke', '/book/40']]);
  const res = await fetch(base + cw.recent[0].cover, { headers: { Cookie: admin.cookie() } });
  assert.equal(res.status, 200);
  assert.equal((await fetch(`${base}/api/img/reader?svc=calibreweb&id=1/../2`, { headers: { Cookie: admin.cookie() } })).status, 404);
});

test('Frigate: signs in on 8971, pins its certificate, cameras, detections and storage; pictures only for admins', async () => {
  assert.match((await admin('/api/settings/services/frigate/test', { url: mocks.urls.frigate })).data.error, /wants a sign-in/);
  assert.match((await admin('/api/settings/services/frigate/test', { url: mocks.urls.frigate, username: 'tanner', password: 'nope' })).data.error, /refused that username and password/);
  const ok = await admin('/api/settings/services/frigate/save', { url: mocks.urls.frigate, ...LOGINS.frigate });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.version, '0.16.2');
  assert.match(ok.data.note, /^Trusted its certificate .*\. 3 cameras$/);
  const before = mocks.state.frigateLogins;
  const d = (await admin('/api/cameras')).data;
  assert.deepEqual(d.cameras.map((c) => [c.name, c.label, c.online]), [['driveway', 'Driveway', true], ['front_door', 'Front door', true], ['garage', 'Garage', false]]);
  assert.equal(d.online, 2);
  assert.deepEqual(d.detectors, [{ name: 'coral', ms: 8.7 }]);
  assert.equal(d.storage.path, '/media/frigate/recordings');
  assert.equal(d.storage.pct, 63);
  assert.equal(d.update, '0.16.3');
  assert.deepEqual(d.events.map((e) => [e.label, e.sub, e.camera, e.score, e.live]), [['Person', 'Tanner', 'Front door', 88, true], ['Car', '', 'Driveway', 81, false]], 'odd ids are dropped');
  assert.equal(mocks.state.frigateLogins, before + 1, 'one sign-in shared');
  for (const src of ['/api/img/frigate?cam=front_door&t=1', d.events[0].thumb]) {
    const res = await fetch(base + src, { headers: { Cookie: admin.cookie() } });
    assert.equal(res.status, 200, src);
    assert.match(res.headers.get('content-type'), /^image\//);
    assert.equal((await fetch(base + src, { headers: { Cookie: mom.cookie() } })).status, 403, 'not for non-admins');
  }
  for (const bad of ['cam=../config', 'event=../../x', 'cam=']) assert.equal((await fetch(`${base}/api/img/frigate?${bad}`, { headers: { Cookie: admin.cookie() } })).status, 404, bad);
  assert.equal((await mom('/api/cameras')).status, 403);
  assert.ok(!JSON.stringify((await admin('/api/settings/services')).data).includes(LOGINS.frigate.password));
});

test('UniFi: finds the Integration API under /proxy/network, devices and clients per site', async () => {
  assert.match((await admin('/api/settings/services/unifi/test', { url: mocks.urls.unifi, key: 'nope' })).data.error, /UniFi refused the API key/);
  const ok = await admin('/api/settings/services/unifi/save', { url: mocks.urls.unifi, key: KEYS.unifi });
  assert.equal(ok.data.version, '10.0.160');
  assert.match(ok.data.note, /1 site$/);
  const d = (await admin('/api/network')).data;
  assert.deepEqual([d.devices, d.online, d.offline, d.clients], [4, 3, 1, 5]);
  assert.deepEqual(d.sites[0].clients, { total: 5, wired: 2, wireless: 2, vpn: 1 });
  assert.deepEqual(d.sites[0].devices.map((x) => [x.name, x.state, x.update]), [['Garage AP', 'Offline', false], ['Gateway', 'Online', false], ['Living Room AP', 'Online', false], ['Office Switch', 'Online', true]]);
  assert.equal((await mom('/api/network')).status, 403);
});

test('Unraid and TrueNAS: one Storage servers card; TrueNAS over JSON-RPC, older TrueNAS over REST, https only', async () => {
  assert.match((await admin('/api/settings/services/unraid/test', { url: mocks.urls.unraid, key: 'nope' })).data.error, /Unraid refused the API key/);
  const u = await admin('/api/settings/services/unraid/save', { url: mocks.urls.unraid, key: KEYS.unraid });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  assert.equal(u.data.version, '7.1.4', 'falls back to the older version field');
  assert.match((await admin('/api/settings/services/truenas/test', { url: mocks.urls.truenas.replace('https:', 'http:'), key: KEYS.truenas })).data.error, /Use the https:\/\/ address/);
  assert.match((await admin('/api/settings/services/truenas/test', { url: mocks.urls.truenas, key: 'nope' })).data.error, /TrueNAS refused the API key/);
  const old = await admin('/api/settings/services/truenas/test', { url: mocks.urls.truenasold, key: KEYS.truenas });
  assert.equal(old.data.version, '24.10.2', JSON.stringify(old.data));
  const t = await admin('/api/settings/services/truenas/save', { url: mocks.urls.truenas, key: KEYS.truenas });
  assert.equal(t.status, 200, JSON.stringify(t.data));
  assert.equal(t.data.version, '25.10.1');
  assert.match(t.data.note, /^Trusted its certificate .*\. 2 pools$/);
  const d = (await admin('/api/nas')).data;
  assert.deepEqual(d.errors, []);
  const [un, tn] = ['unraid', 'truenas'].map((id) => d.servers.find((x) => x.id === id));
  assert.deepEqual([un.hostname, un.state, un.ok], ['tower', 'Started', true]);
  assert.ok(un.uptime > 863000 && un.uptime < 865000);
  assert.deepEqual(un.disks.map((k) => [k.name, k.ok, k.status]), [['parity', true, 'OK'], ['disk1', true, 'OK'], ['disk2', true, 'OK'], ['disk3', false, 'Disabled'], ['cache', true, 'OK']], 'empty slots left out');
  assert.equal(un.pools[0].sizeBytes, 24000000000 * 1024);
  assert.deepEqual(un.pools[0].scan, { label: 'Parity check', pct: 42 });
  assert.deepEqual(un.apps, { running: 2, total: 3, label: 'containers' });
  assert.deepEqual(un.vms, { running: 1, total: 2 });
  assert.deepEqual([un.alerts.warning, un.alerts.critical], [1, 0]);
  assert.deepEqual([tn.hostname, tn.version, tn.state, tn.ok, tn.uptime], ['truenas', '25.10.1', 'Needs attention', false, 432001]);
  assert.deepEqual(tn.pools.map((p) => [p.name, p.ok, p.status, p.scan]), [['tank', true, 'Online', { label: 'Scrub', pct: 63 }], ['fast', false, 'Degraded', null]]);
  assert.deepEqual(tn.alerts, { warning: 0, critical: 1, list: ['Pool fast state is DEGRADED: One or more devices has been removed.'] });
  assert.deepEqual(tn.apps, { running: 1, total: 2, label: 'apps' });
  assert.ok(mocks.state.truenasCalls.includes('auth.login_with_api_key'));
  assert.equal((await mom('/api/nas')).status, 403);
});

test('Tailscale: an OAuth client secret gets a short token; machines, approvals, expiring keys, updates', async () => {
  const svcs = (await admin('/api/settings/services')).data.services;
  assert.equal(svcs.find((x) => x.id === 'tailscale').defaultUrl, 'https://api.tailscale.com');
  assert.match((await admin('/api/settings/services/tailscale/test', { url: mocks.urls.tailscale, key: 'tskey-client-nope-x' })).data.error, /refused that OAuth client secret/);
  assert.match((await admin('/api/settings/services/tailscale/test', { url: mocks.urls.tailscale, key: 'tskey-api-old' })).data.error, /refused the access token/);
  const ok = await admin('/api/settings/services/tailscale/save', { url: mocks.urls.tailscale, key: KEYS.tailscale });
  assert.equal(ok.data.note, '3 machines');
  const tokens = mocks.state.tailscaleTokens;
  const d = (await admin('/api/tailnet')).data;
  assert.deepEqual(d.devices.map((x) => [x.name, x.online, x.ip]), [['new-laptop', true, '100.64.0.3'], ['pve', true, '100.64.0.1'], ['iphone', false, '100.64.0.2']]);
  assert.deepEqual([d.online, d.updates, d.expiring, d.waiting], [2, 1, 1, 1]);
  assert.equal(d.expired, 0);
  assert.equal(d.devices.find((x) => x.name === 'pve').expires, null, 'key expiry off');
  assert.equal(mocks.state.tailscaleTokens, tokens + 1);
  mocks.state.oldKey = true;
  (await import('../src/services/index.js')).clearAllCaches();
  const old = (await admin('/api/tailnet')).data;
  delete mocks.state.oldKey;
  (await import('../src/services/index.js')).clearAllCaches();
  assert.deepEqual([old.expiring, old.expired], [1, 1], 'a key that ran out isn\'t "expiring soon"');
  const h = (await admin('/api/health')).data.services.find((x) => x.id === 'tailscale');
  assert.equal(h.links.local, 'https://login.tailscale.com/admin/machines', 'opens the admin console, not the API');
  assert.equal((await mom('/api/tailnet')).status, 403);
});

test('Synology: signs in by POST (nothing in the address), pins its certificate, volumes and drives on Storage servers', async () => {
  assert.match((await admin('/api/settings/services/synology/test', { url: mocks.urls.synology, username: 'signalbox', password: 'nope' })).data.error, /refused that username and password/);
  assert.match((await admin('/api/settings/services/synology/test', { url: mocks.urls.synology, username: 'twofa', password: 'x' })).data.error, /two-step sign-in/);
  const ok = await admin('/api/settings/services/synology/save', { url: mocks.urls.synology, ...LOGINS.synology });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.version, '7.2.2-72806 Update 4');
  assert.match(ok.data.note, /^Trusted its certificate .*\. DS923\+$/);
  const d = (await admin('/api/nas')).data;
  const sy = d.servers.find((x) => x.id === 'synology');
  assert.deepEqual([sy.state, sy.ok, sy.uptime], ['Needs attention', false, 250 * 3600 + 605]);
  assert.deepEqual(sy.pools.map((p) => [p.name, p.ok, p.status]), [['Volume 1', true, 'Normal'], ['Volume 2', false, 'Degraded']]);
  assert.deepEqual(sy.disks.map((k) => [k.name, k.ok, k.status]), [['Drive 1', true, 'OK'], ['Drive 2', true, 'OK'], ['Drive 3', false, 'Crashed']]);
  assert.deepEqual(sy.apps, { running: 1, total: 2, label: 'containers' });
  const logins = mocks.state.synoLogins;
  (await import('../src/services/nas.js')).clearCaches();
  await admin('/api/nas');
  await admin('/api/nas');
  assert.ok(mocks.state.synoLogins - logins <= 1, 'the session is reused');
  assert.deepEqual(mocks.state.synoQueryStrings, [], 'no password or session id in any address');
});

test('rTorrent: XML-RPC with basic auth, in the Downloads list, pause and resume', async () => {
  assert.match((await admin('/api/settings/services/rtorrent/test', { url: `${mocks.urls.rtorrent}/RPC2`, username: 'rt', password: 'nope' })).data.error, /refused that username and password/);
  assert.match((await admin('/api/settings/services/rtorrent/test', { url: `${mocks.urls.rtorrent}/nothing`, ...LOGINS.rtorrent })).data.error, /RPC2/);
  assert.equal((await admin('/api/settings/services/rtorrent/save', { url: mocks.urls.rtorrent, ...LOGINS.rtorrent })).data.version, '0.9.8', '/RPC2 is added when left off');
  const dl = (await admin('/api/downloads')).data;
  assert.ok(dl.clients.find((c) => c.client === 'rtorrent'), JSON.stringify(dl).slice(0, 300));
  assert.deepEqual(dl.items.filter((x) => x.client === 'rtorrent').map((x) => [x.name, x.percent, x.state, x.speedBps]), [['Debian 13 DVD', 25, 'downloading', 2500000]]);
  await admin('/api/downloads/pause', {});
  assert.deepEqual(mocks.state.rtPauses, ['pause']);
  await admin('/api/downloads/resume', {});
  assert.deepEqual(mocks.state.rtPauses, ['pause', 'resume']);
  const hist = (await admin('/api/downloads/history?status=all')).data;
  const done = hist.items.find((x) => x.client === 'rtorrent');
  assert.deepEqual([done.name, done.status, done.category, done.seconds], ['Big Buck Bunny 4K', 'Seeding', 'movies', 3600]);
});

test('Dockge and Komodo: one Stacks card, Start / Stop / Restart only on listed stacks', async () => {
  assert.match((await admin('/api/settings/services/dockge/test', { url: mocks.urls.dockge, username: 'admin', password: 'nope' })).data.error, /Dockge refused that username and password/);
  const dg = await admin('/api/settings/services/dockge/save', { url: mocks.urls.dockge, ...LOGINS.dockge });
  assert.equal(dg.status, 200, JSON.stringify(dg.data));
  assert.equal(dg.data.note, '3 stacks');
  assert.match((await admin('/api/settings/services/komodo/test', { url: mocks.urls.komodo, username: LOGINS.komodo.username, password: 'nope' })).data.error, /Komodo refused that API key and secret/);
  const km = await admin('/api/settings/services/komodo/save', { url: mocks.urls.komodo, ...LOGINS.komodo });
  assert.deepEqual([km.data.version, km.data.note], ['1.19.5', '3 stacks']);
  const d = (await admin('/api/stacks')).data;
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.sources.map((x) => x.id), ['dockge', 'komodo']);
  assert.deepEqual(d.sources[0].stacks.map((x) => [x.name, x.state]), [['immich', 'running'], ['nextcloud', 'stopped'], ['draft', 'draft']]);
  assert.deepEqual(d.sources[1].stacks.map((x) => [x.name, x.state, x.server]), [['monitoring', 'unhealthy', 'pve-docker'], ['arr-stack', 'running', 'pve-docker'], ['games', 'stopped', 'old-box']]);
  assert.deepEqual([d.running, d.total], [2, 6]);
  assert.equal((await admin('/api/stacks/dockge/nextcloud/start', {})).data.message, 'Starting nextcloud');
  assert.equal((await admin('/api/stacks/komodo/6650a1b2c3d4e5f6a7b8c9d1/restart', {})).data.message, 'Restarting monitoring');
  assert.equal((await admin('/api/stacks/dockge/unknown/stop', {})).status, 404);
  assert.equal((await mom('/api/stacks/dockge/immich/stop', {})).status, 403);
  assert.deepEqual(mocks.state.stackActions, ['dockge:startStack:nextcloud', 'komodo:RestartStack:6650a1b2c3d4e5f6a7b8c9d1']);
  assert.ok(mocks.state.dockgePongs >= 1, 'answers Engine.IO pings');
  assert.ok(!JSON.stringify((await admin('/api/settings/services')).data).includes(LOGINS.komodo.password));
});

test('ntfy, Mealie, FreshRSS and authentik', async () => {
  // ntfy: topics are a plain setting, checked; a private topic needs the token
  assert.match((await admin('/api/settings/services/ntfy/test', { url: mocks.urls.ntfy, topics: 'a/b' })).data.error, /Topic names/);
  assert.match((await admin('/api/settings/services/ntfy/test', { url: mocks.urls.ntfy, topics: 'private' })).data.error, /wants a sign-in/);
  const nt = await admin('/api/settings/services/ntfy/save', { url: mocks.urls.ntfy, key: KEYS.ntfy, topics: 'backups, alerts, private' });
  assert.equal(nt.data.note, 'Reading 3 topics');
  assert.equal((await admin('/api/settings/services')).data.services.find((x) => x.id === 'ntfy').topics, 'backups, alerts, private');
  const n = (await admin('/api/notifications')).data;
  assert.deepEqual(n.messages.map((m) => [m.topic, m.title, m.priority]), [['backups', 'Backup failed', 5], ['alerts', '', 4], ['backups', 'Backup done', 3]], 'keepalives left out');
  assert.equal(n.messages[2].click, 'https://example.com/report');
  assert.deepEqual([n.healthy, n.total], [true, 48213]);

  assert.match((await admin('/api/settings/services/mealie/test', { url: mocks.urls.mealie, key: 'nope' })).data.error, /Mealie refused/);
  const me = await admin('/api/settings/services/mealie/save', { url: mocks.urls.mealie, key: KEYS.mealie });
  assert.deepEqual([me.data.version, me.data.as], ['3.5.0', 'Tanner']);
  const m = (await admin('/api/meals')).data;
  assert.equal(m.recipes, 214);
  assert.deepEqual(m.meals.map((x) => [x.type, x.title, x.recipe && x.recipe.path]), [['breakfast', 'Leftover pancakes', null], ['dinner', 'Chicken Tikka Masala', '/g/home/r/chicken-tikka-masala'], ['dinner', 'Smash Burgers', '/g/home/r/smash-burgers']]);
  assert.equal(m.recent[0].name, 'Sourdough Focaccia');
  const img = await fetch(base + m.recent[0].image, { headers: { Cookie: admin.cookie() } });
  assert.equal(img.status, 200);
  assert.equal((await fetch(`${base}/api/img/mealie?id=../x`, { headers: { Cookie: admin.cookie() } })).status, 404);

  assert.match((await admin('/api/settings/services/freshrss/test', { url: mocks.urls.freshrss, username: 'tanner', password: 'nope' })).data.error, /API password/);
  assert.equal((await admin('/api/settings/services/freshrss/save', { url: mocks.urls.freshrss, ...LOGINS.freshrss })).data.note, '142 unread');
  const before = mocks.state.freshrssLogins;
  const f = (await admin('/api/news')).data;
  assert.deepEqual([f.unread, f.feedsWithUnread], [142, 2]);
  assert.deepEqual(f.items.map((x) => [x.title, x.feed, x.url]), [['Proxmox VE 9.2 released', 'Proxmox news', 'https://example.com/pve92'], ['Self-hosting tips & tricks', 'selfh.st', '']], 'only http(s) links');
  assert.equal(mocks.state.freshrssLogins, before + 1);

  assert.match((await admin('/api/settings/services/authentik/test', { url: mocks.urls.authentik, key: 'nope' })).data.error, /authentik refused that token/);
  assert.equal((await admin('/api/settings/services/authentik/save', { url: mocks.urls.authentik, key: KEYS.authentik })).data.version, '2025.10.2');
  const a = (await admin('/api/identity')).data;
  assert.deepEqual([a.users, a.apps, a.failed, a.update], [6, 11, 1, '2025.12.1']);
  assert.deepEqual(a.failedRecent.map((e) => [e.user, e.ip]), [['admin', '203.0.113.9']]);
  assert.deepEqual(a.logins.map((e) => e.user), ['tanner', 'mom']);
  for (const p of ['/api/notifications', '/api/meals', '/api/news', '/api/identity']) assert.equal((await mom(p)).status, 403, p);
});

test('Alerts to ntfy: a test alert on save, a service down twice in a row, back up, a new request waiting', async () => {
  const store = await import('../src/store.js');
  const alerts = await import('../src/alerts.js');
  const services = await import('../src/services/index.js');
  assert.match((await admin('/api/settings/services/ntfy/test', { url: mocks.urls.ntfy, key: KEYS.ntfy, topics: 'backups', alertTopic: 'bad topic!' })).data.error, /alert topic/);
  mocks.state.monitors = { NAS: 1 };
  const ok = await admin('/api/settings/services/ntfy/save', { url: mocks.urls.ntfy, key: KEYS.ntfy, topics: 'backups, alerts, private', alertTopic: 'signalbox' });
  assert.match(ok.data.note, /Sent a test alert to signalbox/);
  assert.deepEqual(mocks.state.ntfySent.map((m) => [m.topic, m.title]), [['signalbox', 'SignalBox is connected']]);
  mocks.state.ntfySent.length = 0;
  alerts.reset();
  const tick = async () => { services.clearAllCaches(); return alerts.check(); };
  assert.deepEqual(await tick(), [], 'the first round only learns what is normal');
  assert.deepEqual(mocks.state.ntfySent, [], 'health checks never send the test alert');
  const vw = store.get().services.vaultwarden;
  const url = vw.url;
  vw.url = 'http://127.0.0.1:1';
  assert.deepEqual(await tick(), [], 'one failed check is not enough');
  assert.deepEqual(await tick(), ['Vaultwarden is down']);
  assert.deepEqual(await tick(), [], 'said once');
  vw.url = url;
  assert.deepEqual(await tick(), ['Vaultwarden is back up']);
  store.get().requests.push({ id: 'alert-test', status: 'pending' });
  try { assert.deepEqual(await tick(), ['A request is waiting']); } finally { store.get().requests = store.get().requests.filter((r) => r.id !== 'alert-test'); }
  const down = mocks.state.ntfySent.find((m) => m.title === 'Vaultwarden is down');
  assert.deepEqual([down.priority, down.click], [4, 'http://127.0.0.1:1'], 'links to the service');
  assert.equal((await admin('/api/settings/services')).data.services.find((x) => x.id === 'ntfy').alertTopic, 'signalbox');
});

test('The bell: a service down, a disk almost full, a new version, only for admins, and "seen" clears the count', async () => {
  const store = await import('../src/store.js');
  const alerts = await import('../src/alerts.js');
  const services = await import('../src/services/index.js');
  assert.equal(alerts.newer('0.36.0', '0.37.0'), true);
  assert.equal(alerts.newer('0.36.0', '0.36.0'), false);
  assert.equal(alerts.newer('0.36.1', '0.36.0'), false);
  assert.equal(alerts.newer('0.9.0', '0.10.0'), true, 'numbers, not text');
  const vw = store.get().services.vaultwarden;
  const url = vw.url;
  const fresh = () => { services.clearAllCaches(); alerts.reset(); };
  try {
    fresh();
    let r = (await admin('/api/alerts')).data;
    assert.deepEqual(r.alerts.map((a) => a.key), [], 'all fine to start with');
    // A service down, a full disk and a newer tag on GitHub
    vw.url = 'http://127.0.0.1:1';
    mocks.state.tags = [{ name: 'v0.36.0' }, { name: 'v99.2.0' }, { name: 'nightly' }, { name: 'v99.0.4' }];
    mocks.state.disk = { free: 60e9, total: 8e12 };
    fresh();
    r = (await admin('/api/alerts')).data;
    const keys = r.alerts.map((a) => a.key);
    for (const k of ['down:vaultwarden', 'disk:/data/movies', 'disk:/data/tv', 'update:99.2.0']) assert.ok(keys.includes(k), k);
    assert.equal(r.alerts[0].level, 'bad', 'worst first');
    const disk = r.alerts.find((a) => a.key === 'disk:/data/movies');
    assert.equal(disk.level, 'bad');
    assert.match(disk.detail, /60 GB free of 8\.0 TB \(from Radarr\)/);
    assert.match(r.alerts.find((a) => a.kind === 'update').title, /SignalBox 99\.2\.0 is out/);
    assert.equal(r.unseen, r.alerts.length);
    assert.ok(r.alerts.every((a) => a.new));
    assert.equal((await mom('/api/alerts')).status, 403);
    assert.equal((await mom('/api/alerts/seen', { keys: keys })).status, 403);
    assert.equal((await admin('/api/alerts/seen', { keys })).status, 200);
    r = (await admin('/api/alerts')).data;
    assert.equal(r.unseen, 0, 'seen clears the count');
    assert.equal(r.alerts.length, keys.length, 'but the list stays until each is fixed');
    // Something new shows up again
    vw.url = url;
    mocks.state.disk = { free: 2e12, total: 8e12 };
    fresh();
    r = (await admin('/api/alerts')).data;
    assert.ok(!r.alerts.some((a) => a.key.startsWith('disk:') || a.key === 'down:vaultwarden'), 'fixed things drop off');
    // Under ten percent free is a warning
    mocks.state.disk = { free: 500e9, total: 8e12 };
    fresh();
    assert.equal((await admin('/api/alerts')).data.alerts.find((a) => a.key === 'disk:/data/movies').level, 'warn');
    // The ntfy alerts carry the disk and the new version too, once each
    fresh();
    const tick = async () => { services.clearAllCaches(); return alerts.check(); };
    mocks.state.ntfySent.length = 0;
    assert.deepEqual(await tick(), []);
    const sent = await tick();
    assert.ok(sent.includes('Disk almost full: /data/movies') && sent.includes('SignalBox 99.2.0 is out'), sent.join(', '));
    assert.ok(!(await tick()).some((t) => /Disk|SignalBox/.test(t)), 'said once');
    process.env.SB_UPDATE_URL = 'off';
    fresh();
    assert.ok(!(await admin('/api/alerts')).data.alerts.some((a) => a.kind === 'update'), 'SB_UPDATE_URL=off');
  } finally {
    vw.url = url;
    delete mocks.state.disk;
    delete mocks.state.tags;
    process.env.SB_UPDATE_URL = `${mocks.urls.github}/tags`;
    alerts.reset();
  }
});

test('Proxmox: snapshots, backups, settings, moving and tasks of one machine, and a node\'s own page', async () => {
  const { state } = mocks;
  const { clearCaches } = await import('../src/services/proxmox.js');
  const ct = '/api/servers/pve/lxc/110';
  const vm = '/api/servers/pve/qemu/100';
  const last = () => state.pveDid.at(-1);
  state.pveOther = 'online';
  clearCaches();
  try {
    // Members see and do none of it
    for (const u of [ct, `${ct}/snapshots`, `${ct}/backups`, `${ct}/chart`, `${ct}/tasks`, '/api/servers/node/pve', '/api/servers/task?node=pve&upid=UPID:x']) assert.equal((await mom(u)).status, 403, u);
    for (const u of [`${ct}/snapshots`, `${ct}/backups`, `${ct}/backups/restore`, `${ct}/config`, `${ct}/grow`, `${ct}/move`, `${ct}/stop`, '/api/servers/node/pve/reboot']) assert.equal((await mom(u, {})).status, 403, u);
    assert.equal(state.pveDid.length, 0);

    const g = (await admin(ct)).data;
    assert.deepEqual([g.name, g.cores, g.memoryMb, g.onboot, g.canSnapshot, g.moveTo, g.ips], ['signalbox', 4, 8192, true, true, ['pve2'], ['192.168.1.60']]);
    assert.deepEqual(g.disks.map((d) => [d.id, d.storage, d.size, d.at, d.bind]), [['rootfs', 'local-lvm', '16G', '/', false], ['mp0', '', '', '/media', true]]);
    const v = (await admin(vm)).data;
    assert.deepEqual([v.cores, v.sockets, v.memoryMb, v.ips, v.disks.map((d) => d.id)], [2, 2, 4096, ['192.168.1.61'], ['scsi0']], 'the CD drive isn\'t a disk');
    assert.equal((await admin('/api/servers/pve/lxc/999')).status, 404);

    // Settings: only what changed is sent, and a VM's cores are per socket
    assert.equal((await admin(`${ct}/config`, { cores: 4, memoryMb: 8192, onboot: true })).data.message, 'Nothing changed');
    assert.equal((await admin(`${ct}/config`, { cores: 4, memoryMb: 4096, onboot: false })).data.restart, false);
    assert.deepEqual(last(), ['config', 110, { memory: '4096', onboot: '0' }]);
    assert.equal((await admin(`${vm}/config`, { cores: 3 })).status, 400);
    assert.equal((await admin(`${vm}/config`, { cores: 4 })).data.restart, true);
    assert.equal(state.pveMade.at(-1).params.cores, '2');
    assert.equal((await admin(`${ct}/config`, { memoryMb: 1.5 })).status, 400);

    // Disks only grow, and a mounted folder can't
    assert.equal((await admin(`${ct}/grow`, { disk: 'rootfs', addGb: 8 })).status, 200);
    assert.deepEqual(last(), ['resize', 110, { disk: 'rootfs', size: '+8G' }]);
    for (const b of [{ disk: 'mp0', addGb: 8 }, { disk: 'rootfs', addGb: -8 }, { disk: 'nope', addGb: 8 }]) assert.equal((await admin(`${ct}/grow`, b)).status, 400);

    // Moving
    assert.equal((await admin(`${ct}/move`, { to: 'pve' })).status, 400);
    assert.equal((await admin(`${ct}/move`, { to: 'pve2' })).status, 200);
    assert.deepEqual(last(), ['migrate', 110, { target: 'pve2', restart: '1' }]);
    await admin(`${vm}/move`, { to: 'pve2' });
    assert.deepEqual(last(), ['migrate', 100, { target: 'pve2', online: '1', 'with-local-disks': '1' }]);

    // Snapshots
    assert.equal((await admin(`${ct}/snapshots`, { name: '../x' })).status, 400);
    assert.equal((await admin(`${ct}/snapshots`, { name: 'current' })).status, 400);
    const taken = (await admin(`${ct}/snapshots`, { name: 'before-update', note: 'Two\nlines', memory: true })).data;
    assert.match(taken.task.upid, /^UPID:pve:/);
    assert.deepEqual(last(), ['snapshot', 110, { snapname: 'before-update', description: 'Two lines' }], 'memory is for VMs only');
    assert.deepEqual((await admin(`${ct}/snapshots`)).data.items.map((s) => [s.name, s.note, s.latest]), [['before-update', 'Two lines', true]]);
    await admin(`${ct}/snapshots/before-update/rollback`, {});
    assert.deepEqual(last(), ['rollback', 110, 'before-update', { start: '1' }], 'it was running, so it runs again');
    assert.equal((await admin(`${ct}/snapshots/nope/rollback`, {})).status, 404);
    await admin(`${ct}/snapshots/before-update/delete`, {});
    assert.equal((await admin(`${ct}/snapshots`)).data.items.length, 0);

    // Backups: list, make one and watch it, restore, delete
    const b = (await admin(`${ct}/backups`)).data;
    assert.deepEqual([b.stores.map((s) => s.id), b.scheduled, b.items.length], [['local'], true, 2]);
    assert.equal((await admin('/api/servers/pve/lxc/111/backups')).data.scheduled, false);
    assert.equal((await admin(`${ct}/backups`, { storage: 'local-lvm' })).status, 400, 'that one can\'t hold backups');
    const made = (await admin(`${ct}/backups`, { storage: 'local', mode: 'nonsense' })).data;
    assert.deepEqual([last()[1].vmid, last()[1].mode, last()[1].remove], ['110', 'snapshot', '0']);
    const look = async (t) => (await admin(`/api/servers/task?${new URLSearchParams(t)}`)).data;
    assert.deepEqual([(await look(made.task)).pct, (await look(made.task)).state, (await look(made.task)).state], [42, 'running', 'ok']);
    const [, old] = b.items;
    assert.equal(old.protected, true);
    assert.equal((await admin(`${ct}/backups/delete`, { volid: old.volid })).status, 409);
    assert.equal((await admin(`${ct}/backups/delete`, { volid: 'local:iso/ubuntu-24.04.1-live-server-amd64.iso' })).status, 404, 'only its own backups');
    const copy = (await admin(`${ct}/backups/restore`, { volid: old.volid })).data;
    assert.notEqual(copy.vmid, 110);
    assert.deepEqual(last(), ['restore', 'lxc', { vmid: String(copy.vmid), unique: '1', ostemplate: old.volid, restore: '1', storage: 'local-lvm' }]);
    assert.equal((await admin(`${ct}/backups/restore`, { volid: old.volid, over: true })).status, 409, 'never over a running one');
    assert.equal((await admin(`${ct}/stop`, {})).data.message, 'Force stopping signalbox');
    assert.equal((await admin(`${ct}/backups/restore`, { volid: old.volid, over: true })).data.vmid, 110);
    assert.equal(last()[2].force, '1');
    await admin(`${ct}/start`, {});
    await admin(`${ct}/backups/delete`, { volid: b.items[0].volid });
    assert.deepEqual(last(), ['delbackup', b.items[0].volid]);

    // Charts and tasks
    const c = (await admin(`${ct}/chart?frame=day`)).data;
    assert.ok(c.points.length <= 90 && c.points.some((x) => x.cpu === null) && c.points.at(-1).mem > 1e8);
    assert.equal((await admin(`${ct}/chart?frame=century`)).status, 400);
    assert.ok((await admin('/api/servers/node/pve/chart')).data.points.at(-1).mem > 1e8);
    assert.deepEqual((await admin(`${vm}/tasks`)).data.items.map((t) => [t.title, t.about, t.state]), [['Start', 'homeassistant (100)', 'ok'], ['Backup', 'homeassistant (100)', 'failed']]);
    const bad = (await admin('/api/servers/node/pve/tasks?failed=1')).data.items;
    assert.equal(bad.length, 1);
    assert.match((await look(bad[0])).error, /no space left on device/);
    assert.equal((await admin('/api/servers/task?node=pve&upid=UPID:../../x')).status, 400);

    // The node
    const n = (await admin('/api/servers/node/pve')).data;
    assert.deepEqual([n.version, n.updates.length, n.storages.map((s) => s.id)], ['9.1.2', 2, ['local', 'local-lvm']]);
    await admin('/api/servers/node/pve/reboot', {});
    assert.deepEqual(last(), ['node', { command: 'reboot' }]);
    assert.equal((await admin('/api/servers/node/pve/wake', {})).status, 409);
    state.pveOther = 'offline';
    clearCaches();
    assert.equal((await admin('/api/servers/node/pve2')).data.online, false);
    await admin('/api/servers/node/pve2/wake', {});
    assert.deepEqual(last(), ['wake', 'pve2']);
    assert.equal((await admin('/api/servers/node/pve2/reboot', {})).status, 409);
  } finally { delete state.pveOther; clearCaches(); }
});

test('Alerts: a failed Proxmox backup once, not one that worked since, and Proxmox storage that\'s almost full', async () => {
  const alerts = await import('../src/alerts.js');
  const services = await import('../src/services/index.js');
  const { state } = mocks;
  const tick = async () => { services.clearAllCaches(); return alerts.check(); };
  const now = Math.floor(Date.now() / 1000);
  const old = { type: 'vzdump', id: '100', upid: 'UPID:pve:1:1:1:vzdump:100:root@pam:', status: 'job errors', starttime: now - 900, endtime: now - 800 };
  const fresh = { type: 'vzdump', id: '110', upid: 'UPID:pve:2:1:1:vzdump:110:root@pam:', status: 'job errors', starttime: now - 60, endtime: now - 30 };
  try {
    state.pveTasks = [old];
    alerts.reset();
    assert.deepEqual([await tick(), await tick()], [[], []], 'failed before SignalBox started, and a closed console is never news');
    state.pveTasks = [old, fresh];
    assert.deepEqual([await tick(), await tick()], [['Backup failed: signalbox (110)'], []]);
    services.clearAllCaches();
    state.pveTasks = [old, fresh, { ...fresh, upid: 'UPID:pve:3:1:1:vzdump:110:root@pam:', status: 'OK', starttime: now - 10, endtime: now - 5 }];
    await tick();
    assert.deepEqual((await admin('/api/alerts')).data.alerts.filter((a) => a.kind === 'task').map((a) => a.title), ['Backup failed: homeassistant (100)']);
    state.pveFull = 96e9;
    assert.deepEqual(await tick(), ['Proxmox storage almost full: local on pve']);
    assert.deepEqual(await tick(), []);
  } finally { delete state.pveTasks; delete state.pveFull; alerts.reset(); services.clearAllCaches(); }
});

test('Alerts from inside the services: the VPN, a monitor, a Proxmox node, smoke, the alarm and a stuck import', async () => {
  const alerts = await import('../src/alerts.js');
  const services = await import('../src/services/index.js');
  const { state } = mocks;
  const tick = async () => { services.clearAllCaches(); return alerts.check(); };
  const bell = async () => { services.clearAllCaches(); alerts.reset(); return (await admin('/api/alerts')).data.alerts; };
  const ha = (id, st) => fetch(`${mocks.urls.homeassistant}/__set`, { method: 'POST', headers: { Authorization: `Bearer ${KEYS.homeassistant}` }, body: JSON.stringify({ id, state: st }) });
  const connected = (await admin('/api/settings/services')).data.services.filter((x) => x.connected !== false).map((x) => x.id);
  for (const id of ['gluetun', 'uptimekuma', 'proxmox', 'homeassistant', 'ntfy']) assert.ok(connected.includes(id), id);
  const queue = state.movieQueue;
  try {
    state.monitors = { NAS: 1 };
    state.pveOther = 'online';
    alerts.reset();
    assert.deepEqual(await tick(), []);
    assert.deepEqual(await tick(), []);

    // The VPN stops while Gluetun itself keeps answering
    state.vpn = 'stopped';
    assert.deepEqual(await tick(), [], 'a reconnect is not news');
    assert.deepEqual(await tick(), ['The VPN isn\'t connected']);
    assert.deepEqual(await tick(), [], 'said once');
    delete state.vpn;
    assert.deepEqual(await tick(), ['The VPN is connected again']);

    // A monitor, and a Proxmox node
    state.monitors.NAS = 0;
    state.pveOther = 'offline';
    await tick();
    assert.deepEqual((await tick()).sort(), ['NAS is down', 'pve2 is offline']);
    state.monitors.NAS = 2; // Uptime Kuma is trying again: that isn't "back up"
    assert.deepEqual(await tick(), []);
    state.monitors.NAS = 1;
    state.pveOther = 'online';
    assert.deepEqual((await tick()).sort(), ['NAS is back up', 'pve2 is online again']);

    // Uptime Kuma sees Home Assistant down, and SignalBox does too: one alert, not two
    const store = await import('../src/store.js');
    const conn = store.get().services.homeassistant;
    const url = conn.url;
    conn.url = 'http://127.0.0.1:1';
    state.monitors['Home Assistant'] = 0;
    try {
      const said = [...await tick(), ...await tick(), ...await tick(), ...await tick()];
      assert.deepEqual(said, ['Home Assistant is down']);
    } finally { conn.url = url; state.monitors['Home Assistant'] = 1; }
    await tick();

    // Smoke doesn't wait for a second look, and a sensor that goes quiet isn't called fixed
    await ha('binary_sensor.smoke_hall', 'on');
    assert.deepEqual(await tick(), ['Smoke: Hall smoke']);
    assert.equal(state.ntfySent.at(-1).priority, 5);
    assert.equal((await bell())[0].key, 'danger:binary_sensor.smoke_hall', 'first in the bell');
    await ha('binary_sensor.smoke_hall', 'unavailable');
    alerts.reset();
    await ha('binary_sensor.smoke_hall', 'on');
    await tick();
    await ha('binary_sensor.smoke_hall', 'unavailable');
    assert.deepEqual(await tick(), []);
    await ha('binary_sensor.smoke_hall', 'off');
    await ha('alarm_control_panel.house', 'triggered');
    assert.deepEqual(await tick(), ['Alarm is going off']);
    await ha('alarm_control_panel.house', 'disarmed');
    await tick();

    // An import that stays stuck is said once, and a pile of them is one message
    const stuck = (n) => ({ id: 700 + n, movieId: 1, title: `Stuck.Movie.${n}`, size: 1, sizeleft: 0, status: 'completed', trackedDownloadState: 'importBlocked', trackedDownloadStatus: 'warning', statusMessages: [{ messages: ['Not an upgrade'] }] });
    state.movieQueue = [stuck(1)];
    assert.deepEqual([await tick(), await tick(), await tick(), await tick()], [[], [], ['Stuck in Radarr: Stuck.Movie.1'], []]);
    state.movieQueue = [1, 2, 3, 4, 5].map(stuck);
    assert.deepEqual([await tick(), await tick(), await tick()], [[], [], ['4 downloads are stuck']]);
    alerts.reset();
    assert.deepEqual([await tick(), await tick(), await tick()], [[], [], []], 'a restart doesn\'t send them again');
  } finally {
    state.monitors = undefined; delete state.pveOther; delete state.vpn; state.movieQueue = queue;
    await ha('binary_sensor.smoke_hall', 'off'); await ha('alarm_control_panel.house', 'disarmed');
    alerts.reset();
  }
});
