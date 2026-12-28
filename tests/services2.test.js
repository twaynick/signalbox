// The services added in 0.28 (the P3 rows of the compatibility sheet) against pretend versions of each.
// Run: node --test tests/services2.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';
import { KEYS2, LOGINS2, CF_ACCOUNT } from './mock2.js';

process.env.SB_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'sb-svc2-'));
process.env.TZ = 'America/Chicago';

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
  return async (path, body) => {
    const h = {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1' });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
const admin = client();
const mom = client();
const v2 = () => mocks.state.v2;
const conn = (id, extra = {}) => ({ url: mocks.urls[id], ...(KEYS2[id] != null ? { key: KEYS2[id] } : {}), ...(LOGINS2[id] || {}), ...extra });
const save = (id, extra) => admin(`/api/settings/services/${id}/save`, conn(id, extra));
const tryIt = (id, extra) => admin(`/api/settings/services/${id}/test`, conn(id, extra));
const titles = (sec) => sec.rows.map((r) => r.title);
const sec = (card, title) => card.sections.find((s) => s.title === title);

test('setup', async () => {
  assert.equal((await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' })).status, 200);
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
  await admin('/api/people', { displayName: 'Mom', username: 'mom', password: 'mom-password-1' });
  await mom('/api/login', { username: 'mom', password: 'mom-password-1' });
});

test('every new service refuses a wrong key or password before saving', async () => {
  const wrongKey = ['jellystat', 'lazylibrarian', 'autobrr', 'ombi', 'photoprism', 'seafile', 'technitium', 'healthchecks', 'crowdsec', 'tandoor', 'karakeep', 'linkwarden', 'gitea', 'forgejo', 'n8n', 'gotify', 'romm', 'pangolin', 'cloudflared'];
  for (const id of wrongKey) {
    const r = await tryIt(id, { key: 'wrong', ...(id === 'pangolin' ? { org: 'home' } : id === 'cloudflared' ? { account: CF_ACCOUNT } : {}) });
    assert.equal(r.status, 400, `${id}: ${JSON.stringify(r.data)}`);
    assert.doesNotMatch(r.data.error, /answered|undefined/, `${id} says it plainly: ${r.data.error}`);
  }
  for (const id of ['kodi', 'storyteller', 'jdownloader', 'filebrowser', 'wgeasy']) {
    const r = await tryIt(id, { password: 'wrong' });
    assert.equal(r.status, 400, `${id}: ${JSON.stringify(r.data)}`);
    assert.match(r.data.error, /accept|refused/, id);
  }
  assert.match((await tryIt('cloudflared', { account: 'nope' })).data.error, /account ID/);
  assert.equal(v2().gotify.messages.length, 0, 'a wrong Gotify token sends nothing');
});

test('Kodi: what\'s playing, pause and stop', async () => {
  assert.equal((await save('kodi')).data.version, '21.2');
  const c = (await admin('/api/lab/kodi')).data;
  const row = c.sections[0].rows[0];
  assert.deepEqual([row.title, row.sub, row.right, row.pct, row.tone], ['Hello, Ms. Cobel', 'Severance · S2 · E1', '21:04 / 50:12', 43, 'ok']);
  assert.deepEqual(row.acts.map((a) => [a.label, a.what, a.id, a.svc]), [['Pause', 'playpause', 1, 'kodi'], ['Stop', 'stop', 1, 'kodi']]);
  assert.equal((await admin('/api/lab/kodi/act', { what: 'playpause', id: 1 })).status, 200);
  assert.equal(v2().kodi.speed, 0);
  assert.equal((await admin('/api/lab/kodi')).data.sections[0].rows[0].acts[0].label, 'Play');
  assert.equal((await admin('/api/lab/kodi/act', { what: 'shutdown', id: 1 })).status, 400, 'only play/pause and stop');
  assert.equal((await mom('/api/lab/kodi/act', { what: 'stop', id: 1 })).status, 403);
  assert.equal((await mom('/api/lab/kodi')).status, 403);
  await admin('/api/lab/kodi/act', { what: 'stop', id: 1 });
  assert.equal(v2().kodi.stops, 1);
  assert.equal((await admin('/api/lab/kodi')).data.sum, 'Idle');
  // What's new in its library is in Recently added
  const items = (await admin('/api/recent')).data.items;
  const flow = items.find((x) => x.title === 'Flow');
  assert.deepEqual([flow.kind, flow.year, flow.detail, flow.poster], ['movie', 2024, '2024', '/api/img/kodi?movie=7']);
  assert.equal(items.find((x) => x.title === 'Silo').detail, 'Season 1');
  assert.equal((await admin('/api/img/kodi?movie=7')).status, 200);
  assert.equal((await admin('/api/img/kodi?movie=8')).status, 404, 'no poster');
  assert.equal((await admin('/api/img/kodi?movie=image%3A%2F%2F%2Fetc%2Fpasswd')).status, 404, 'only ids');
});

test('Jellystat, Maintainerr, Storyteller and RomM cards', async () => {
  for (const id of ['jellystat', 'maintainerr', 'storyteller', 'romm']) assert.equal((await save(id)).status, 200, id);
  const js = (await admin('/api/lab/jellystat')).data;
  assert.deepEqual(js.stats.map((s) => [s.label, s.value]), [['Movies', '812'], ['Shows', '96']]);
  assert.deepEqual(titles(sec(js, 'Watched lately')), ['Severance · S2E1', 'Dune: Part Two']);
  assert.equal(sec(js, 'Most watched shows').rows[0].right, '9 plays');
  const mt = (await admin('/api/lab/maintainerr')).data;
  assert.equal(mt.sum, '2 leaving', 'turned-off rules are left out');
  const next = mt.sections[0].rows;
  assert.equal(next[0].right, 'In 2 days');
  assert.equal(next[0].tone, 'warn');
  assert.equal(next[1].title, 'TMDB 999999', 'titles not in Radarr show their id');
  const st = (await admin('/api/lab/storyteller')).data;
  assert.deepEqual(st.sections[0].rows.map((r) => r.right), ['Synced', 'Processing', 'Not synced']);
  const rm = (await admin('/api/lab/games')).data;
  assert.equal(rm.sum, '1,342 games');
  assert.equal(rm.stats.find((s) => s.label === 'On disk').value, '442 GB');
});

test('LazyLibrarian and autobrr: wanted books, search, latest releases', async () => {
  assert.equal((await save('lazylibrarian')).data.version, 'a1b2c3d4e5f6');
  assert.equal((await save('autobrr')).data.version, '1.62.0');
  const ll = (await admin('/api/lab/lazylibrarian')).data;
  assert.deepEqual(titles(ll.sections[0]), ['The Will of the Many', 'Mistborn']);
  assert.equal(ll.actions[0].svc, 'lazylibrarian');
  assert.match((await admin('/api/lab/lazylibrarian/act', { what: 'search' })).data.message, /searching/);
  assert.equal(v2().ll.searched, 1);
  const ab = (await admin('/api/lab/autobrr')).data;
  assert.equal(ab.sum, '2 filters on');
  assert.deepEqual(ab.sections[0].rows.map((r) => r.tone), ['ok', 'bad']);
  assert.match(ab.sections[0].rows[0].right, /^Grabbed · /);
});

test('Ombi requests join the Requests page, with approve and deny', async () => {
  assert.equal((await save('ombi')).data.version, '4.47.1');
  const r = (await admin('/api/requests')).data;
  assert.deepEqual(r.errors, []);
  const ombi = r.items.filter((x) => x.source === 'ombi');
  assert.deepEqual(ombi.map((x) => [x.title, x.status]).sort(), [['Flow', 'pending'], ['The Bear', 'pending'], ['The Brutalist', 'approved']]);
  const sev = ombi.find((x) => x.title === 'The Bear');
  assert.deepEqual(sev.seasons, [2]);
  assert.equal(sev.decideSource, 'ombitv');
  assert.equal(sev.decideId, 31);
  const dune = ombi.find((x) => x.title === 'Flow');
  assert.equal(dune.poster, 'https://image.tmdb.org/t/p/w500/flow.jpg');
  assert.equal((await mom(`/api/requests/ext/ombi/${dune.decideId}/approve`, {})).status, 403);
  assert.equal((await admin(`/api/requests/ext/ombi/${dune.decideId}/approve`, {})).status, 200);
  assert.equal((await admin('/api/requests/ext/ombitv/31/deny', { note: 'Already have it' })).status, 200);
  assert.deepEqual(v2().ombi.calls.map((c) => [c.kind, c.what, c.method, c.id, c.reason]), [['movie', 'approve', 'POST', 11, undefined], ['tv', 'deny', 'PUT', 31, 'Already have it']]);
  const after = (await admin('/api/requests')).data.items.filter((x) => x.source === 'ombi');
  assert.equal(after.find((x) => x.title === 'The Bear').status, 'denied');
  assert.equal((await admin('/api/requests/ext/ombi/999/approve', {})).status, 502, 'Ombi\'s own error comes through');
});

test('JDownloader: signed and encrypted MyJDownloader calls, joins Downloads, pause and resume', async () => {
  const ok = await save('jdownloader');
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.note, 'Found JDownloader@nas');
  const d = (await admin('/api/downloads')).data;
  const jd = d.clients.find((c) => c.client === 'jdownloader');
  assert.ok(jd, JSON.stringify(d.errors));
  assert.deepEqual(d.items.filter((i) => i.client === 'jdownloader').map((i) => [i.name, i.state, i.percent]), [['Linux.ISO.part1.rar', 'downloading', 60], ['Linux.ISO.part2.rar', 'queued', 0]]);
  assert.equal(jd.speedBps, 4 * 2 ** 20);
  await admin('/api/downloads/pause', {});
  assert.equal(v2().jd.state, 'PAUSE');
  await admin('/api/downloads/resume', {});
  assert.equal(v2().jd.state, 'RUNNING');
  const h = (await admin('/api/downloads/history')).data;
  assert.ok(JSON.stringify(h).includes('Podcast episode 12.mp3'));
});

test('PhotoPrism, FileBrowser and Seafile; FileBrowser signs in once', async () => {
  for (const id of ['photoprism', 'filebrowser', 'seafile']) assert.equal((await save(id)).status, 200, id);
  const pp = (await admin('/api/lab/photoprism')).data;
  assert.equal(pp.sum, '18,450 items');
  assert.equal(pp.stats.find((s) => s.label === 'To review').tone, 'warn');
  const services = await import('../src/services/index.js');
  services.clearAllCaches();
  const before = v2().fbLogins;
  const f1 = (await admin('/api/lab/files')).data;
  await admin('/api/health');
  services.clearAllCaches();
  const logins = v2().fbLogins;
  assert.ok(logins - before <= 1, 'the card and health checks share one sign-in');
  assert.equal(f1.stats.find((s) => s.label === 'FileBrowser · Free').tone, 'bad', '93% full');
  assert.deepEqual(titles(sec(f1, 'Seafile · Recently changed')), ['Documents', 'Taxes']);
  assert.equal(f1.stats.find((s) => s.label === 'Seafile · Quota').value, 'No limit');
});

test('Technitium joins the Ad blocking card and its pause', async () => {
  assert.equal((await save('technitium')).data.version, '13.6');
  const a = (await admin('/api/adblock')).data;
  const tn = a.servers.find((s) => s.id === 'technitium');
  assert.deepEqual([tn.queries, tn.blocked, tn.pct, tn.on], [20000, 3000, 15, true]);
  assert.equal(tn.top[0].domain, 'ads.example.com');
  await admin('/api/adblock', { minutes: 5 });
  assert.ok(v2().technitium.calls.includes('/api/settings/temporaryDisableBlocking?minutes=5'));
  assert.equal((await admin('/api/adblock')).data.servers.find((s) => s.id === 'technitium').on, false);
  await admin('/api/adblock', { minutes: 0 });
  assert.equal((await admin('/api/adblock')).data.servers.find((s) => s.id === 'technitium').on, true);
});

test('OPNsense and pfSense: certificate trusted on first save, gateways and updates', async () => {
  const o = await save('opnsense');
  assert.equal(o.status, 200, JSON.stringify(o.data));
  assert.equal(o.data.version, '25.7.4');
  assert.match(o.data.note, /^Trusted its certificate/);
  const p = await save('pfsense');
  assert.equal(p.data.version, '2.8.0-RELEASE');
  const f = (await admin('/api/lab/firewall')).data;
  assert.deepEqual(f.errors, []);
  assert.deepEqual(sec(f, 'OPNsense · Gateways').rows.map((r) => [r.title, r.right, r.tone]), [['WAN_DHCP', 'Online', 'ok'], ['WAN_LTE', 'Down', 'bad']]);
  assert.equal(f.stats.find((s) => s.label === 'OPNsense · Updates').value, 'Available');
  assert.equal(f.stats.find((s) => s.label === 'pfSense · CPU').value, '7%');
  assert.match(f.sum, /1 need attention · All gateways up/);
});

test('wg-easy, Caddy, Cloudflare Tunnels and Pangolin', async () => {
  for (const [id, extra] of [['wgeasy'], ['caddy'], ['cloudflared', { account: CF_ACCOUNT }], ['pangolin', { org: 'home' }]]) assert.equal((await save(id, extra)).status, 200, id);
  const wg = (await admin('/api/lab/wgeasy')).data;
  assert.equal(wg.sum, '1 connected');
  assert.deepEqual(wg.sections[0].rows.map((r) => r.right), ['Connected', '10 h ago', 'Off']);
  const cd = (await admin('/api/lab/caddy')).data;
  assert.deepEqual(cd.sections[0].rows.map((r) => [r.title, r.sub, r.tone]), [['signalbox.example.com', '192.168.1.20:8484', 'bad'], ['jellyfin.example.com', '192.168.1.20:8096', undefined], ['radarr.example.com', '192.168.1.20:7878', undefined], ['static.example.com', 'Files', undefined]]);
  assert.equal(cd.sum, '4 sites');
  assert.equal(cd.stats[0].value, '4', 'the same number as in the corner');
  assert.equal(cd.links.caddy, null, 'nothing to open for Caddy');
  const t = (await admin('/api/lab/tunnels')).data;
  assert.deepEqual(t.errors, []);
  assert.deepEqual(sec(t, 'Cloudflare Tunnels · Cloudflare Tunnels').rows.map((r) => [r.title, r.right, r.tone]), [['home', 'Healthy', 'ok'], ['cabin', 'Down', 'bad']]);
  assert.deepEqual(sec(t, 'Pangolin · Pangolin sites').rows.map((r) => r.right), ['Online', 'Offline']);
});

test('Caddy refusing says what to check, not that a key is wrong', async () => {
  v2().caddyRefuses = true;
  const r = await tryIt('caddy');
  v2().caddyRefuses = false;
  assert.notEqual(r.status, 200);
  assert.match(r.data.error, /refused SignalBox.*admin 0\.0\.0\.0:2019.*restart Caddy/);
  assert.doesNotMatch(r.data.error, /key|token/);
  assert.equal((await tryIt('caddy')).status, 200);
});

test('Netdata, Healthchecks and CrowdSec', async () => {
  for (const id of ['netdata', 'healthchecks', 'crowdsec']) assert.equal((await save(id)).status, 200, id);
  const nd = (await admin('/api/lab/netdata')).data;
  assert.equal(nd.sum, '2 alerts');
  assert.deepEqual(nd.sections[0].rows.map((r) => r.tone), ['bad', 'warn'], 'critical first');
  const hc = (await admin('/api/lab/healthchecks')).data;
  assert.equal(hc.sum, '1 down');
  assert.deepEqual(titles(hc.sections[0]).slice(0, 2), ['Certificate renew', 'Photos sync']);
  const cs = (await admin('/api/lab/crowdsec')).data;
  assert.equal(cs.sum, '3 blocked');
  assert.deepEqual(titles(cs.sections[0]), ['198.51.100.7']);
});

test('Karakeep, Linkwarden, n8n, Gitea and Forgejo; only http links reach the page', async () => {
  for (const id of ['karakeep', 'linkwarden', 'n8n', 'gitea', 'forgejo']) assert.equal((await save(id)).status, 200, id);
  const b = (await admin('/api/lab/bookmarks')).data;
  const lw = sec(b, 'Linkwarden · Latest saves').rows;
  assert.equal(lw[1].url, '', 'a javascript: link is dropped');
  assert.equal(sec(b, 'Karakeep · Latest saves').rows[0].sub, 'example.com');
  const n = (await admin('/api/lab/n8n')).data;
  assert.equal(n.sum, '1 failed this week', 'older failures left out');
  assert.equal(n.sections[0].rows[0].title, 'RSS to ntfy');
  const code = (await admin('/api/lab/code')).data;
  assert.deepEqual(code.errors, []);
  assert.equal(sec(code, 'Gitea · Pull requests').rows[0].title, 'Bump Caddy');
  assert.equal(code.stats.find((s) => s.label === 'Forgejo · Open issues').value, '1');
});

test('Tandoor joins the Meals card next to Mealie', async () => {
  assert.equal((await save('tandoor')).status, 200);
  const m = (await admin('/api/meals')).data;
  const t = m.meals.filter((x) => x.src === 'tandoor');
  assert.deepEqual(t.map((x) => [x.type, x.title]), [['dinner', 'Chicken tikka masala'], ['lunch', 'Leftovers']]);
  assert.equal(t[0].recipe.time, '45 min');
  assert.equal(t[0].recipe.src, 'tandoor');
  assert.equal((await mom('/api/meals')).status, 403);
});

test('Minecraft: players from the status ping, odd names left out', async () => {
  const s = await admin('/api/settings/services/minecraft/save', { url: mocks.urls.minecraft });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.version, '1.21.4');
  const g = (await admin('/api/lab/games')).data;
  const mc = g.sections.find((x) => x.title.includes('Home server'));
  assert.equal(mc.title, 'Minecraft server · Home server hi');
  assert.deepEqual(titles(mc), ['tanner_t']);
  assert.equal(g.links.minecraft, null);
});

test('Authelia, Pocket ID, Actual Budget and Scrypted: up or down only', async () => {
  for (const id of ['authelia', 'pocketid', 'actual', 'scrypted']) {
    const r = await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id] });
    assert.equal(r.status, 200, `${id}: ${JSON.stringify(r.data)}`);
  }
  assert.equal((await admin('/api/settings/services/actual/test', { url: mocks.urls.actual })).data.version, '25.12.0');
  assert.equal((await admin('/api/settings/services/scrypted/test', { url: mocks.urls.kodi })).status, 400, 'something else is not Scrypted');
});

test('Gotify: a test message on save, then SignalBox\'s alerts', async () => {
  const s = await save('gotify');
  assert.equal(s.data.note, 'Sent a test message');
  assert.deepEqual(v2().gotify.messages.map((m) => m.title), ['SignalBox is connected']);
  const store = await import('../src/store.js');
  const alerts = await import('../src/alerts.js');
  const services = await import('../src/services/index.js');
  alerts.reset();
  const tick = async () => { services.clearAllCaches(); return alerts.check(); };
  await tick();
  assert.equal(v2().gotify.messages.length, 1, 'health checks never send the test message');
  const a = store.get().services.authelia;
  const url = a.url;
  a.url = 'http://127.0.0.1:1';
  await tick();
  assert.deepEqual(await tick(), ['Authelia is down']);
  a.url = url;
  assert.deepEqual(await tick(), ['Authelia is back up']);
  const down = v2().gotify.messages.find((m) => m.title === 'Authelia is down');
  assert.equal(down.priority, 4);
  assert.equal(down.extras['client::notification'].click.url, 'http://127.0.0.1:1');
});

test('the services list and health checks know them all', async () => {
  const list = (await admin('/api/settings/services')).data.services;
  const ids = ['kodi', 'jellystat', 'maintainerr', 'storyteller', 'lazylibrarian', 'autobrr', 'ombi', 'jdownloader', 'photoprism', 'filebrowser', 'seafile', 'scrypted', 'technitium', 'opnsense', 'pfsense', 'wgeasy', 'caddy', 'cloudflared', 'pangolin', 'netdata', 'healthchecks', 'authelia', 'pocketid', 'crowdsec', 'tandoor', 'karakeep', 'linkwarden', 'actual', 'gitea', 'forgejo', 'n8n', 'gotify', 'romm', 'minecraft'];
  for (const id of ids) assert.ok(list.find((x) => x.id === id && x.connected !== false), id);
  const h = (await admin('/api/health')).data;
  const down = (h.services || []).filter((x) => ids.includes(x.id) && !x.up);
  assert.deepEqual(down.map((x) => `${x.id}: ${x.error}`), []);
  assert.ok(!JSON.stringify(list).includes(LOGINS2.jdownloader.password), 'passwords never come back');
});
