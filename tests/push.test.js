// Notifications on phones and computers: who gets what, when, and that only their device can read it.
// Run: node --test tests/push.test.js

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startMocks, KEYS } from './mock.js';

const dir = mkdtempSync(join(tmpdir(), 'sb-push-'));
process.env.SB_CONFIG_DIR = dir;

let mocks, server, base, auth, store, push, notify, alerts, library, services, arr, pretend;
const got = []; // what the pretend push service was sent: { path, headers, body }
let answer = 201;

before(async () => {
  pretend = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req) parts.push(c);
    got.push({ path: req.url, headers: req.headers, body: Buffer.concat(parts) });
    res.writeHead(typeof answer === 'function' ? answer(req.url) : answer);
    res.end();
  });
  await new Promise((r) => pretend.listen(0, '127.0.0.1', r));
  process.env.SB_PUSH_TEST_ORIGIN = `http://127.0.0.1:${pretend.address().port}`;
  mocks = await startMocks();
  process.env.SB_LOGO_SOURCE = mocks.urls.logos;
  process.env.SB_UPDATE_URL = 'off';
  store = await import('../src/store.js');
  auth = await import('../src/auth.js');
  push = await import('../src/push.js');
  notify = await import('../src/notify.js');
  alerts = await import('../src/alerts.js');
  library = await import('../src/library.js');
  services = await import('../src/services/index.js');
  arr = await import('../src/services/arr.js');
  push._setRetryWait(20);
  const { createServer } = await import('../src/server.js');
  store.load();
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await new Promise((r) => pretend.close(r));
  await mocks.stop();
});

function client() {
  let cookie = '';
  return async (path, body) => {
    const h = {};
    if (cookie) h.Cookie = cookie;
    if (body !== undefined) Object.assign(h, { 'Content-Type': 'application/json', 'X-SignalBox': '1', Origin: base });
    const res = await fetch(base + path, { method: body !== undefined ? 'POST' : 'GET', headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}

/** A browser: its keys, its address, and reading what arrives the way a phone does. */
function device(name, known) {
  const ecdh = createECDH('prime256v1');
  if (known) ecdh.setPrivateKey(Buffer.from(known.key, 'base64url')); else ecdh.generateKeys();
  const pub = ecdh.getPublicKey();
  const secret = known ? Buffer.from(known.auth, 'base64url') : randomBytes(16);
  return {
    path: `/send/${name}`,
    get sub() { return { endpoint: `${process.env.SB_PUSH_TEST_ORIGIN}/send/${name}`, keys: { p256dh: pub.toString('base64url'), auth: secret.toString('base64url') } }; },
    plain(b) {
      const salt = b.subarray(0, 16);
      const theirs = b.subarray(21, 21 + b[20]);
      const ikm = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(theirs), secret, Buffer.concat([Buffer.from('WebPush: info\0'), pub, theirs]), 32));
      const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
      const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
      const data = b.subarray(21 + b[20]);
      const d = createDecipheriv('aes-128-gcm', cek, nonce);
      d.setAuthTag(data.subarray(-16));
      const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
      assert.equal(plain.at(-1), 2, 'marked as the last record');
      return plain.subarray(0, -1).toString();
    },
    read(b) { return JSON.parse(this.plain(b)); },
    /** Everything sent to this device since the last look */
    inbox() {
      const mine = got.filter((x) => x.path === this.path);
      for (const x of mine) got.splice(got.indexOf(x), 1);
      return mine.map((x) => this.read(x.body).notification);
    },
  };
}
const settle = () => new Promise((r) => { setTimeout(r, 120); });
const admin = client();
const mom = client();
const jake = client();
const phones = { admin: device('admin'), mom: device('mom'), jake: device('jake') };
const people = {};
const fresh = () => { services.clearAllCaches(); library.clearCaches(); arr.clearCaches(); };
const look = async (now) => { fresh(); await notify.check(now); await settle(); };
const userOf = (name) => store.get().users.find((u) => u.username === name);

test('the pretend phone reads the example in RFC 8291, so what it can read is what a real one can', () => {
  const d = device('rfc', { key: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94', auth: 'BTBZMqHH6r4Tts7J_aSIgg' });
  const b = Buffer.from('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'base64url');
  assert.equal(d.plain(b), 'When I grow up, I want to be a watermelon');
  assert.equal(d.plain(push.encrypt('Hello', d.sub.keys.p256dh, d.sub.keys.auth)), 'Hello');
});

test('setup', async () => {
  await admin('/api/setup', { code: auth.setupCode(), username: 'tanner', password: 'correct-horse-battery', displayName: 'Tanner' });
  for (const [who, name, extra] of [[mom, 'mom', {}], [jake, 'jake', { autoApprove: true }]]) {
    people[name] = (await admin('/api/people', { username: name, displayName: name[0].toUpperCase() + name.slice(1), password: `${name}-password-1`, ...extra })).data.person;
    await who('/api/login', { username: name, password: `${name}-password-1` });
  }
  for (const id of ['radarr', 'sonarr']) assert.equal((await admin(`/api/settings/services/${id}/save`, { url: mocks.urls[id], key: KEYS[id] })).status, 200);
});

test('nobody gets anything until they turn it on', async () => {
  const s = (await mom('/api/me/push')).data;
  assert.deepEqual(s.devices, []);
  assert.deepEqual(s.kinds.map((k) => k.id), ['ready', 'episodes', 'together', 'offline', 'answers'], 'members only see what is theirs');
  assert.deepEqual((await admin('/api/me/push')).data.kinds.map((k) => k.id), ['ready', 'episodes', 'together', 'offline', 'zip', 'requests', 'alerts']);
  assert.equal(Buffer.from(s.key, 'base64url').length, 65);
  assert.equal((await mom('/api/list', { type: 'movie', extId: 693134 })).data.request.status, 'pending');
  await look();
  assert.equal(got.length, 0);
});

test('turning it on, and only for the browsers\' own notification services', async () => {
  for (const endpoint of ['http://192.168.1.1/x', 'https://192.168.1.1/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'file:///etc/passwd', 5]) {
    assert.equal((await mom('/api/me/push/on', { subscription: { ...phones.mom.sub, endpoint } })).status, 400, String(endpoint));
  }
  assert.equal((await mom('/api/me/push/on', { subscription: { ...phones.mom.sub, keys: { p256dh: 'AAAA', auth: 'AAAA' } } })).status, 400);
  assert.equal((await mom('/api/me/push/on', { subscription: { ...phones.mom.sub, keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: phones.mom.sub.keys.auth } } })).status, 400, 'not a point on the curve');
  for (const [who, name] of [[admin, 'admin'], [mom, 'mom'], [jake, 'jake']]) {
    const r = await who('/api/me/push/on', { subscription: phones[name].sub, name: `${name} phone` });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.devices.map((d) => d.name), [`${name} phone`]);
    assert.ok(!JSON.stringify(r.data).includes('/send/'), 'the address stays on the server');
    phones[name].id = r.data.id;
  }
  assert.equal((await fetch(`${base}/api/me/push`)).status, 401);
});

test('a test one arrives, signed and encrypted the way push services want', async () => {
  assert.equal((await mom('/api/me/push/test', { id: phones.mom.id })).status, 200);
  const m = got.find((x) => x.path === phones.mom.path);
  assert.equal(m.headers['content-encoding'], 'aes128gcm');
  assert.ok(Number(m.headers.ttl) > 0);
  assert.match(m.headers.topic, /^[\w-]{1,32}$/);
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(m.headers.authorization);
  assert.equal(k, (await mom('/api/me/push')).data.key);
  const [head, claims, sig] = t.split('.');
  const pub = Buffer.from(k, 'base64url');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  const c = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.equal(c.aud, process.env.SB_PUSH_TEST_ORIGIN);
  assert.ok(c.exp - Date.now() / 1000 < 86400, 'Apple turns down more than a day');
  assert.match(c.sub, /^https:/);
  const n = phones.mom.read(m.body);
  assert.equal(n.web_push, 8030, 'Safari shows it by itself');
  assert.equal(n.notification.title, 'Notifications are working');
  assert.equal(n.notification.navigate, `${base}/#/account`);
  got.length = 0;
  assert.equal((await jake('/api/me/push/test', { id: phones.mom.id })).status, 404, 'not to somebody else\'s phone');
});

test('requests go to admins, and the answer to whoever asked', async () => {
  const r = (await mom('/api/list', { type: 'movie', extId: 1064213 })).data.request;
  assert.equal(r.status, 'pending');
  await settle();
  const [n, ...more] = phones.admin.inbox();
  assert.equal(n.title, `Mom asked for ${r.title}`);
  assert.equal(n.navigate, `${base}/#/requests`);
  assert.equal(more.length + phones.mom.inbox().length + phones.jake.inbox().length, 0);
  await admin(`/api/requests/${r.id}/deny`, { note: 'Too scary' });
  await settle();
  assert.deepEqual(phones.mom.inbox().map((x) => [x.title, x.body]), [[`${r.title} wasn't approved`, 'The admin said: Too scary']]);
  const waiting = store.get().requests.find((x) => x.extId === 693134);
  await admin(`/api/requests/${waiting.id}/approve`, {});
  await settle();
  assert.deepEqual(phones.mom.inbox().map((x) => x.title), [`${waiting.title} was approved`]);
  assert.equal(phones.admin.inbox().length, 0, 'the admin did it, so they know');
});

test('a movie: once, when it lands, and only for the person whose Watchlist it is on', async () => {
  await look(); // learns how things are
  assert.equal(got.length, 0, 'nothing that was there before is news');
  const req = store.get().requests.find((x) => x.extId === 693134);
  const movie = mocks.state.movies.find((m) => m.id === req.libraryId);
  movie.hasFile = true;
  await look();
  assert.deepEqual(phones.mom.inbox().map((x) => [x.title, x.navigate]), [[`${req.title} is ready`, `${base}/#/movie/${req.libraryId}`]]);
  assert.equal(got.length, 0, 'nobody else hears about it');
  movie.hasFile = false; // a better copy on its way
  await look();
  movie.hasFile = true;
  await look();
  assert.equal(got.length, 0, 'not told twice');
});

test('a show: ready once, then its new episodes, and a season is one notification', async () => {
  const req = (await jake('/api/list', { type: 'show', extId: 397424 })).data.request;
  const show = mocks.state.series.find((s) => s.id === req.libraryId);
  await look();
  const count = (n) => { show.statistics = { ...show.statistics, episodeFileCount: n }; };
  const queue = (on) => { mocks.state.seriesQueue = on ? [{ ...(mocks.state.seriesQueue[0] || {}), id: 990, seriesId: show.id, title: 'x', size: 100, sizeleft: 50, status: 'downloading', trackedDownloadState: 'downloading' }] : []; };
  const keep = mocks.state.seriesQueue;
  got.length = 0;
  queue(true);
  count(2);
  const t = Date.now();
  await look(t);
  count(5);
  await look(t + 60000);
  assert.equal(got.length, 0, 'still coming in');
  queue(false);
  await look(t + 120000);
  assert.deepEqual(phones.jake.inbox().map((x) => [x.title, x.body]), [[`${req.title} is ready`, '5 episodes to watch.']]);
  count(6);
  await look(t + 180000);
  assert.deepEqual(phones.jake.inbox().map((x) => x.title), [`New episode of ${req.title}`]);
  count(3); // some were deleted
  await look(t + 240000);
  count(6);
  await look(t + 300000);
  assert.equal(got.length, 0, 'files coming back within the hour are not new');
  count(3);
  await look(t + 360000);
  await look(t + 360000 + 61 * 60000);
  count(5);
  await look(t + 360000 + 63 * 60000);
  assert.deepEqual(phones.jake.inbox().map((x) => x.title), [`2 new episodes of ${req.title}`]);
  mocks.state.seriesQueue = keep;
});

test('people choose what they hear about, and can\'t choose what isn\'t theirs', async () => {
  const p = (await jake('/api/me/push/prefs', { episodes: false, alerts: true })).data.prefs;
  assert.deepEqual(p, { ready: true, episodes: false, together: true, offline: true, answers: true });
  const req = store.get().requests.find((x) => x.extId === 397424);
  mocks.state.series.find((s) => s.id === req.libraryId).statistics.episodeFileCount = 7;
  await look(Date.now() + 5 * 3600000);
  assert.equal(got.length, 0);
});

test('admins hear about a service going down and coming back, with no ntfy', async () => {
  alerts.reset();
  const tick = async () => { fresh(); const r = await alerts.check(); await settle(); return r; };
  await tick();
  const url = store.get().services.radarr.url;
  store.get().services.radarr.url = 'http://127.0.0.1:1';
  await tick();
  assert.equal(got.length, 0, 'one miss is only a blip');
  assert.deepEqual(await tick(), ['Radarr is down']);
  assert.deepEqual(phones.admin.inbox().map((x) => x.title), ['Radarr is down']);
  store.get().services.radarr.url = url;
  await tick();
  assert.deepEqual(phones.admin.inbox().map((x) => x.title), ['Radarr is back up']);
  assert.equal(got.length, 0, 'members never get these');
});

test('admins hear about requests waiting in Seerr, once, and not about the ones that were there already', async () => {
  const tick = async () => { fresh(); (await import('../src/synced.js')).clearCaches(); const r = await alerts.check(); await settle(); return r; };
  assert.equal((await admin('/api/settings/services/seerr/save', { url: mocks.urls.seerr, key: KEYS.seerr })).status, 200);
  alerts.reset();
  await tick();
  phones.admin.inbox();
  const ask = (id) => ({ id, status: 1, type: 'movie', createdAt: new Date().toISOString(), media: { mediaType: 'movie', tmdbId: 426063 }, requestedBy: { id: 3, displayName: 'Mom' }, seasons: [] });
  const url = store.get().services.seerr.url;
  store.get().services.seerr.url = 'http://127.0.0.1:1';
  await tick();
  store.get().services.seerr.url = url;
  assert.deepEqual(await tick(), [], 'Seerr being away for a moment makes nothing new');
  mocks.state.seerrRequests.push(ask(78));
  assert.deepEqual(await tick(), ['Mom asked for Nosferatu']);
  assert.deepEqual(phones.admin.inbox().map((x) => x.title), ['Mom asked for Nosferatu']);
  assert.deepEqual(await tick(), []);
  mocks.state.seerrRequests.push(ask(79), ask(80), ask(81), ask(82));
  assert.deepEqual(await tick(), ['4 new requests in Seerr']);
  mocks.state.seerrRequests.splice(-5);
  await admin('/api/settings/services/seerr/remove', {});
  phones.admin.inbox();
  got.length = 0;
});

test('a device that is gone is forgotten, and a hiccup is tried once more', async () => {
  let n = 0;
  answer = () => (n++ ? 201 : 503);
  assert.equal(await push.notify(userOf('jake').id, 'ready', { title: 'Hi', body: '' }), 1);
  assert.equal(n, 2);
  answer = 410;
  await push.notify(userOf('jake').id, 'ready', { title: 'Hi', body: '' });
  assert.deepEqual((await jake('/api/me/push')).data.devices, []);
  answer = 201;
  got.length = 0;
});

test('signing out, a new password or another person on that device stops them', async () => {
  const on = (who, d) => who('/api/me/push/on', { subscription: d.sub, name: 'x' });
  await on(jake, phones.jake);
  await on(mom, phones.jake); // Mom turns it on in Jake's browser
  assert.deepEqual((await jake('/api/me/push')).data.devices, []);
  assert.equal((await mom('/api/me/push')).data.devices.length, 2);
  await admin(`/api/people/${userOf('mom').id}`, { password: 'another-password-1' });
  assert.deepEqual(userOf('mom').push.devices, []);
  await on(jake, phones.jake);
  await jake('/api/logout', {});
  assert.deepEqual(userOf('jake').push.devices, []);
  assert.equal(await push.notify(userOf('jake').id, 'ready', { title: 'Hi', body: '' }), 0);
});

test('a download that\'s converted tells only the device that wants it, unless that one is looking already', async () => {
  await jake('/api/login', { username: 'jake', password: 'jake-password-1' });
  await admin('/api/me/push/on', { subscription: phones.admin.sub, name: 'phone' });
  const tablet = device('tablet');
  const id = (await admin('/api/me/push/on', { subscription: tablet.sub, name: 'tablet' })).data.id;
  phones.admin.inbox();
  tablet.inbox();
  assert.equal(await push.notify(userOf('tanner').id, 'offline', { title: 'Wicked is ready to save', body: 'x', page: '#/offline' }, id), 1);
  assert.equal(phones.admin.inbox().length, 0);
  assert.match(tablet.inbox()[0].navigate, /#\/offline$/);
  await admin('/api/me/push/prefs', { offline: false });
  assert.equal(await push.notify(userOf('tanner').id, 'offline', { title: 'x', body: '' }, id), 0);
  await admin('/api/me/push/prefs', { offline: true });
});

test('a shared demo account can\'t turn it on', async () => {
  process.env.SB_LOCKED_USERS = 'jake';
  await jake('/api/login', { username: 'jake', password: 'jake-password-1' });
  assert.equal((await jake('/api/me/push')).data.locked, true);
  assert.equal((await jake('/api/me/push/on', { subscription: phones.jake.sub })).status, 403);
  delete process.env.SB_LOCKED_USERS;
});

test('the page can be installed on a phone', async () => {
  const r = await fetch(`${base}/app.webmanifest`);
  assert.match(r.headers.get('content-type'), /manifest\+json/);
  const m = await r.json();
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) assert.equal((await fetch(base + i.src)).headers.get('content-type'), 'image/png');
  store.saveNow();
  assert.ok(JSON.parse(readFileSync(join(dir, 'signalbox.json'), 'utf8')).push.d, 'the key survives a restart');
});
